"""Google Gemini provider (free tier friendly).

Same interface as llm.Claude: ask(model=, system=, user=, effort=, max_tokens=, schema=) and .cost.
Free-tier notes:
- Requests per minute are low, so calls are spaced out and a 429 is retried after a pause.
- Google may use free-tier prompts to improve its products (shown to users in Settings).
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time

from google import genai
from google.genai import errors, types

from . import llm
from .llm import CostTracker, LLMError

log = logging.getLogger(__name__)

NO_KEY_MSG = "AI isn't set up on this site yet."

MIN_SECONDS_BETWEEN_CALLS = 4.5  # ~13 requests/minute, under typical free-tier limits
RATE_LIMIT_RETRIES = 2
RATE_LIMIT_WAIT = 25

_SKIP_WORDS = ("preview", "exp", "tts", "image", "live", "audio", "embedding", "thinking", "native", "robotics")
_VERSION_RE = re.compile(r"gemini-(\d+(?:\.\d+)?)-(flash-lite|flash|pro)\b")


def _key_error(e: errors.APIError) -> LLMError:
    if e.code in (400, 401, 403) and "api key" in (e.message or "").lower():
        return LLMError("This Gemini API key is not valid.")
    if e.code == 403:
        return LLMError("This Gemini API key does not have access to the Gemini API.")
    if e.code == 429:
        return LLMError("Gemini free limit reached. Wait a minute (or until tomorrow for the daily limit) and try again.")
    if e.code == 404:
        return LLMError("This Gemini model is not available for this key.")
    return LLMError(f"Gemini API error {e.code}: {e.message}")


def list_models(api_key: str) -> list[str]:
    """Text models this key can use, e.g. ['gemini-3.6-flash', ...]. Free call; also validates the key."""
    try:
        client = genai.Client(api_key=api_key)
        names = []
        for m in client.models.list():
            actions = m.supported_actions or []
            name = (m.name or "").removeprefix("models/")
            if "generateContent" in actions and name.startswith("gemini"):
                names.append(name)
        return sorted(set(names))
    except errors.APIError as e:
        raise _key_error(e) from e
    except Exception as e:  # network problems etc.
        raise LLMError(f"Could not reach the Gemini API: {e}") from e


def pick_model(available: list[str], purpose: str) -> str | None:
    """Newest stable Flash-Lite for scoring (highest free quota), newest stable Flash for writing."""
    want = "flash-lite" if purpose == "scoring" else "flash"
    ranked: list[tuple[float, str]] = []
    for name in available:
        if any(w in name for w in _SKIP_WORDS):
            continue
        m = _VERSION_RE.search(name)
        if m and m.group(2) == want:
            ranked.append((float(m.group(1)), name))
    if not ranked and purpose == "scoring":
        return pick_model(available, "writing")
    if not ranked:
        flash = [n for n in available if "flash" in n and not any(w in n for w in _SKIP_WORDS)]
        return flash[-1] if flash else (available[-1] if available else None)
    return max(ranked)[1]


class Gemini:
    _lock = threading.Lock()
    _last_call = 0.0

    def __init__(self, api_key: str | None) -> None:
        if not api_key:
            raise LLMError(NO_KEY_MSG)
        # Bounded wait (milliseconds here): interactive HTTP calls stay under upstream proxy timeouts.
        self.client = genai.Client(api_key=api_key,
                                   http_options=genai.types.HttpOptions(timeout=int(llm.call_timeout() * 1000)))
        self.cost = CostTracker()
        self.free_tier = True

    def _pace(self) -> None:
        with Gemini._lock:
            wait = MIN_SECONDS_BETWEEN_CALLS - (time.monotonic() - Gemini._last_call)
            if wait > 0:
                time.sleep(wait)
            Gemini._last_call = time.monotonic()

    def ask(
        self,
        *,
        model: str,
        system: str,
        user: str,
        effort: str = "low",
        max_tokens: int = 8000,
        schema: dict | None = None,
    ) -> str | dict:
        config = types.GenerateContentConfig(
            system_instruction=system,
            max_output_tokens=max_tokens,
            response_mime_type="application/json" if schema else None,
            response_json_schema=schema,
        )

        resp = None
        max_429_retries = RATE_LIMIT_RETRIES if llm.is_background_thread() else 1
        wait_429 = RATE_LIMIT_WAIT if llm.is_background_thread() else min(RATE_LIMIT_WAIT, 8)
        for attempt in range(max_429_retries + 1):
            try:
                with llm.ai_turn():  # the database connection waits in the pool, not with us
                    self._pace()
                    resp = self.client.models.generate_content(model=model, contents=user, config=config)
                break
            except errors.APIError as e:
                if e.code == 429 and attempt < max_429_retries:
                    log.info("Gemini rate limited, waiting %ss", wait_429)
                    time.sleep(wait_429)
                    continue
                err = _key_error(e)
                if "not valid" in str(err) or "does not have access" in str(err):
                    from . import errors as app_errors  # tell the admin (Admin -> Errors, email once a day)
                    app_errors.record("ai", "platform AI key rejected (Gemini)", e, kind="AIKeyRejected",
                                  message="The Gemini key in Admin -> AI & Job sources was rejected. Replace it.")
                    raise LLMError("The AI service isn't working right now (its key was rejected). The site admin "
                                   "has been told; please try again later.") from e
                if e.code == 429 or (e.code or 0) >= 500:  # still limited after retrying / provider outage
                    raise LLMError(llm.BUSY_MSG) from e
                raise llm.failed("Gemini API error", e, message=str(err)) from e
            except Exception as e:
                raise LLMError(llm.DOWN_MSG) from e

        usage = resp.usage_metadata
        self.cost.add_free(
            input_tokens=(usage.prompt_token_count or 0) if usage else 0,
            output_tokens=((usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0)) if usage else 0,
        )

        finish = resp.candidates[0].finish_reason if resp.candidates else None
        finish_name = getattr(finish, "name", str(finish))
        if finish_name == "MAX_TOKENS":
            raise llm.failed("Gemini answer cut off", message=f"Response hit max_tokens={max_tokens} ({model}).")
        if finish_name in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION"):
            raise LLMError(llm.DECLINED_MSG)

        text = (resp.text or "").strip()
        if not text:
            raise LLMError(llm.BUSY_MSG)  # usually a passing hiccup on Gemini's side
        if schema:
            try:
                return json.loads(text)
            except json.JSONDecodeError as e:
                raise llm.failed("Gemini answer not JSON", e, message=f"Could not parse JSON from {model}: {text[:200]}") from e
        return text
