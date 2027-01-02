"""Thin wrapper around the Claude API with built-in cost tracking."""
from __future__ import annotations

import json
import logging
import os
import threading
from contextlib import contextmanager
from dataclasses import dataclass, field

import anthropic

# Seconds to wait for one AI reply in background runs (env AI_TIMEOUT_SECONDS), and for interactive clicks
# (env AI_INTERACTIVE_TIMEOUT_SECONDS) so non-streaming requests finish before Vercel/Cloudflare proxies time out.
AI_TIMEOUT_SECONDS = float(os.getenv("AI_TIMEOUT_SECONDS", "180") or 180)
AI_INTERACTIVE_TIMEOUT_SECONDS = float(os.getenv("AI_INTERACTIVE_TIMEOUT_SECONDS", "85") or 85)
AI_STREAM_TIMEOUT_SECONDS = float(os.getenv("AI_STREAM_TIMEOUT_SECONDS", "110") or 110)

log = logging.getLogger(__name__)

# At most this many AI calls for people's clicks run at once (env AI_MAX_CONCURRENT); more wait in line up to
# AI_QUEUE_WAIT_SECONDS, then get BUSY_MSG (the route gives the sparks back). Keeps logins and pages answering
# when many people write resumes at the same moment. Background runs (daily run, cron, "Run now") don't queue
# here: they have their own worker limits.
AI_MAX_CONCURRENT = max(1, int(os.getenv("AI_MAX_CONCURRENT", "12") or 12))
AI_QUEUE_WAIT_SECONDS = float(os.getenv("AI_QUEUE_WAIT_SECONDS", "45") or 45)
BACKGROUND_THREADS = ("daily-", "cron-", "user-run")
_SLOTS = threading.BoundedSemaphore(AI_MAX_CONCURRENT)


def is_background_thread() -> bool:
    """True when running inside a background job-search/cron worker rather than an interactive HTTP request."""
    return threading.current_thread().name.startswith(BACKGROUND_THREADS)


def call_timeout(*, streaming: bool = False) -> float:
    """Timeout in seconds for a single AI provider call."""
    if is_background_thread():
        return AI_TIMEOUT_SECONDS
    if streaming:
        return AI_STREAM_TIMEOUT_SECONDS
    return AI_INTERACTIVE_TIMEOUT_SECONDS


@contextmanager
def ai_turn():
    """Around every call to an AI provider. The database connection goes back to the pool while the reply is
    awaited (when it holds no unsaved writes; agent/pg.py), and calls for people's clicks take a slot."""
    from . import pg

    pg.park_current()
    if threading.current_thread().name.startswith(BACKGROUND_THREADS):
        yield
        return
    if not _SLOTS.acquire(timeout=AI_QUEUE_WAIT_SECONDS):
        log.warning("AI queue full: %s calls running, waited %ss", AI_MAX_CONCURRENT, AI_QUEUE_WAIT_SECONDS)
        raise LLMError(BUSY_MSG)
    try:
        yield
    finally:
        _SLOTS.release()

# USD per 1M tokens: (input, output, cache read). Cache writes (5-minute cache) cost 1.25x input.
# Opus/Sonnet cache-read prices are Anthropic's published rates; Haiku's is assumed at 0.1x input.
PRICES = {
    "claude-opus-5-5": (4.00, 20.00, 0.20),
    "claude-sonnet-5-5": (2.00, 10.00, 0.10),
    "claude-haiku-5-5": (0.10, 0.50, 0.01),
}
USD_TO_INR = 94  # rough rupee figure next to dollar costs (Nov 2026: ~93-94); update now and then

# Models that support the server-side refusal fallback (safety net, no extra cost
# unless it actually triggers).
FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5"}


class LLMError(Exception):
    pass


# Live progress for one request, kept per thread. A streaming route sets listen(fn); code deep inside the work
# calls emit(event) and the route sends it on to the browser. stream_text(fn) makes the next Claude calls in
# this thread stream their text to fn as it is written. Nothing is sent or streamed when no one listens.
_live = threading.local()


@contextmanager
def listen(fn):
    prev = getattr(_live, "listen", None)
    _live.listen = fn
    try:
        yield
    finally:
        _live.listen = prev


def listening() -> bool:
    return getattr(_live, "listen", None) is not None


def emit(event: dict) -> None:
    fn = getattr(_live, "listen", None)
    if fn is None:
        return
    try:
        fn(event)
    except Exception:  # progress must never break the work itself
        log.exception("live progress event failed")


@contextmanager
def stream_text(fn):
    prev = getattr(_live, "text", None)
    _live.text = fn
    try:
        yield
    finally:
        _live.text = prev


NO_KEY_MSG = "AI isn't set up on this site yet."

# What users see when an AI call fails. Never the provider's own error text (status codes, model names, raw
# output): the admin gets those under Admin -> Errors instead.
BUSY_MSG = "Our AI is handling heavy load right now. Please try again in a minute."
DOWN_MSG = "We couldn't reach our AI service just now. Please try again in a few minutes."
FAILED_MSG = ("The AI couldn't finish this one. Please try again. "
              "If it keeps happening, contact support from the Contact page.")
DECLINED_MSG = "The AI couldn't write this one. Please try again, or edit the text a little and retry."


def failed(place: str, exc: BaseException | None = None, *, message: str = "") -> LLMError:
    """An AI failure the admin should know about (not just a busy moment): record it, give the user FAILED_MSG."""
    from . import errors  # Admin -> Errors (and an email for a new kind of error)
    errors.record("ai", place, exc, kind="AIError", message=message)
    return LLMError(FAILED_MSG)


def verify_api_key(api_key: str) -> None:
    """Check a key with a free call (listing models costs no tokens). Raises LLMError if bad."""
    try:
        anthropic.Anthropic(api_key=api_key, max_retries=1, timeout=15).models.list(limit=1)
    except anthropic.AuthenticationError as e:
        raise LLMError("This Claude API key is not valid.") from e
    except anthropic.PermissionDeniedError as e:
        raise LLMError("This Claude API key does not have permission to use the API.") from e
    except anthropic.APIConnectionError as e:
        raise LLMError("Could not reach the Claude API to check the key. Try again.") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"Claude API error while checking the key ({e.status_code}).") from e


@dataclass
class CostTracker:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read: int = 0
    cache_write: int = 0
    usd: float = 0.0
    by_model: dict = field(default_factory=dict)

    def add(self, model: str, usage) -> None:
        inp = getattr(usage, "input_tokens", 0) or 0
        out = getattr(usage, "output_tokens", 0) or 0
        cr = getattr(usage, "cache_read_input_tokens", 0) or 0
        cw = getattr(usage, "cache_creation_input_tokens", 0) or 0
        # An unknown model is priced like the most expensive one, so costs are never under-reported.
        pin, pout, pcache = PRICES.get(model, PRICES["claude-opus-5-5"])
        cost = (inp * pin + out * pout + cr * pcache + cw * pin * 1.25) / 1_000_000
        self.calls += 1
        self.input_tokens += inp
        self.output_tokens += out
        self.cache_read += cr
        self.cache_write += cw
        self.usd += cost
        self.by_model[model] = self.by_model.get(model, 0.0) + cost

    free_calls: int = 0

    def add_free(self, input_tokens: int, output_tokens: int) -> None:
        """Gemini calls: tokens are counted, but the price is not known here (free tier = $0,
        a paid key is billed by Google), so the cost is reported as not tracked."""
        self.calls += 1
        self.free_calls += 1
        self.input_tokens += input_tokens
        self.output_tokens += output_tokens

    def summary(self) -> str:
        if not self.calls:
            return "AI cost: $0.00 (no AI calls)"
        if self.free_calls == self.calls:
            return (
                f"AI cost: not tracked for Gemini ($0 on the free tier; a paid key is billed by Google) | "
                f"{self.calls} calls | in {self.input_tokens:,} / out {self.output_tokens:,} tokens"
            )
        return (
            f"AI cost: ${self.usd:.4f} (about Rs {self.usd * USD_TO_INR:.2f} at Rs {USD_TO_INR}/$) | {self.calls} calls | "
            f"in {self.input_tokens:,} / out {self.output_tokens:,} tokens | "
            f"cache read {self.cache_read:,}"
        )


class Claude:
    def __init__(self, api_key: str | None) -> None:
        # Each user brings their own key. The SDK would only notice a missing key on the
        # first request, so check up front.
        if not api_key:
            raise LLMError(NO_KEY_MSG)
        # A bounded wait (SDK default is 10 minutes): a stuck call must not hold the request's database
        # connection for that long. Long documents finish well inside this.
        self.client = anthropic.Anthropic(api_key=api_key, timeout=AI_TIMEOUT_SECONDS, max_retries=2)
        self.cost = CostTracker()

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
        """Send one request. Returns text, or a dict when `schema` is given."""
        eff = (effort or "low").strip().lower()
        # Haiku adaptive thinking consumes 4k-16k silent tokens on structured JSON / medium+ effort,
        # freezing streams for ~60s and hitting max_tokens. Disable thinking for effort="none" or Haiku medium+.
        # Also for small answers (2027-01-02, real run): the thinking counts in max_tokens, so at 1500 nothing was left for the About text.
        disable_thinking = eff in ("none", "off") or ("haiku" in model and (eff != "low" or max_tokens < 4000))
        output_config: dict = {}
        if not disable_thinking:
            output_config["effort"] = eff
        if schema:
            output_config["format"] = {"type": "json_schema", "schema": schema}

        kwargs: dict = dict(
            model=model,
            max_tokens=max_tokens,
            # System prompt (resume + rules) is identical across calls -> cache it.
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": user}],
        )
        if disable_thinking:
            kwargs["thinking"] = {"type": "disabled"}
        if output_config:
            kwargs["output_config"] = output_config

        on_text = getattr(_live, "text", None)
        client = self.client
        if not is_background_thread() and hasattr(client, "with_options"):
            client = client.with_options(timeout=call_timeout(streaming=on_text is not None), max_retries=0)
        try:
            with ai_turn():
                if on_text is not None:
                    resp = self._stream(client, model, kwargs, on_text)
                elif model in FALLBACK_MODELS:
                    resp = client.beta.messages.create(
                        betas=["server-side-fallback-2026-07-01"], fallbacks="default", **kwargs
                    )
                else:
                    resp = client.messages.create(**kwargs)
        except anthropic.AuthenticationError as e:
            from . import errors  # the admin sees it under Admin -> Errors and gets an email (once a day)
            errors.record("ai", "platform AI key rejected (Claude)", e, kind="AIKeyRejected",
                          message="The Claude key in Admin -> AI & Job sources was rejected. Replace it.")
            raise LLMError("The AI service isn't working right now (its key was rejected). The site admin has been told; please try again later.") from e
        except anthropic.NotFoundError as e:
            raise failed("Claude model not found", e, message=f"The model '{model}' was not found. "
                         "Pick another under Admin -> AI & Job sources.") from e
        except anthropic.RateLimitError as e:
            raise LLMError(BUSY_MSG) from e
        except anthropic.APIConnectionError as e:  # includes timeouts
            raise LLMError(DOWN_MSG) from e
        except anthropic.APIStatusError as e:
            if e.status_code in (429, 529) or e.status_code >= 500:  # overloaded / provider outage
                raise LLMError(BUSY_MSG) from e
            raise failed("Claude API error", e, message=f"Claude API error {e.status_code}: {e.message}") from e

        self.cost.add(resp.model, resp.usage)

        if resp.stop_reason == "refusal":
            raise LLMError(DECLINED_MSG)
        if resp.stop_reason == "max_tokens":
            raise failed("Claude answer cut off", message=f"Response hit max_tokens={max_tokens} ({model}).")

        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        if schema:
            try:
                return json.loads(text)
            except json.JSONDecodeError as e:
                raise failed("Claude answer not JSON", e, message=f"Could not parse JSON from {model}: {text[:200]}") from e
        return text

    def _stream(self, client, model: str, kwargs: dict, on_text):
        """Same request as ask(), streamed: each piece of text goes to on_text as it arrives. Returns the final
        message, so the caller treats it exactly like a normal reply."""
        ctx = None
        if model in FALLBACK_MODELS:
            try:
                ctx = client.beta.messages.stream(betas=["server-side-fallback-2026-07-01"], fallbacks="default", **kwargs)
            except (TypeError, anthropic.BadRequestError):  # SDK/model without beta fallback on streams: use standard stream
                ctx = None
        if ctx is None:
            ctx = client.messages.stream(**kwargs)
        with ctx as stream:
            for piece in stream.text_stream:
                try:
                    on_text(piece)
                except Exception:
                    log.exception("live text listener failed")
            return stream.get_final_message()
