"""Thin wrapper around the Claude API with built-in cost tracking."""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field

import anthropic

log = logging.getLogger(__name__)

# USD per 1M tokens: (input, output). Cache reads cost 0.1x input, cache writes 1.25x.
PRICES = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

# Models that support the server-side refusal fallback (safety net, no extra cost
# unless it actually triggers).
FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5"}


class LLMError(Exception):
    pass


NO_KEY_MSG = "Claude API key not set. Add it in Settings -> API keys to enable AI."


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
        pin, pout = PRICES.get(model, PRICES["claude-opus-5-5"])
        cost = (inp * pin + out * pout + cr * pin * 0.1 + cw * pin * 1.25) / 1_000_000
        self.calls += 1
        self.input_tokens += inp
        self.output_tokens += out
        self.cache_read += cr
        self.cache_write += cw
        self.usd += cost
        self.by_model[model] = self.by_model.get(model, 0.0) + cost

    free_calls: int = 0

    def add_free(self, input_tokens: int, output_tokens: int) -> None:
        """Calls on a free tier: count tokens, cost stays $0."""
        self.calls += 1
        self.free_calls += 1
        self.input_tokens += input_tokens
        self.output_tokens += output_tokens

    def summary(self) -> str:
        if not self.calls:
            return "AI cost: $0.00 (no AI calls)"
        if self.free_calls == self.calls:
            return (
                f"AI cost: $0.00 (Gemini free tier) | {self.calls} calls | "
                f"in {self.input_tokens:,} / out {self.output_tokens:,} tokens"
            )
        return (
            f"AI cost: ${self.usd:.4f}  (~Rs {self.usd * 85:.2f}) | {self.calls} calls | "
            f"in {self.input_tokens:,} / out {self.output_tokens:,} tokens | "
            f"cache read {self.cache_read:,}"
        )


class Claude:
    def __init__(self, api_key: str | None) -> None:
        # Each user brings their own key. The SDK would only notice a missing key on the
        # first request, so check up front.
        if not api_key:
            raise LLMError(NO_KEY_MSG)
        self.client = anthropic.Anthropic(api_key=api_key)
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
        output_config: dict = {"effort": effort}
        if schema:
            output_config["format"] = {"type": "json_schema", "schema": schema}

        kwargs = dict(
            model=model,
            max_tokens=max_tokens,
            # System prompt (resume + rules) is identical across calls -> cache it.
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": user}],
            output_config=output_config,
        )

        try:
            if model in FALLBACK_MODELS:
                resp = self.client.beta.messages.create(
                    betas=["server-side-fallback-2026-07-01"], fallbacks="default", **kwargs
                )
            else:
                resp = self.client.messages.create(**kwargs)
        except anthropic.AuthenticationError as e:
            raise LLMError("Your Claude API key was rejected. Update it in Settings.") from e
        except anthropic.NotFoundError as e:
            raise LLMError(f"Model '{model}' not found. Check ai.*_model in config.yaml.") from e
        except anthropic.RateLimitError as e:
            raise LLMError("Rate limited by the API. Try again in a minute.") from e
        except anthropic.APIConnectionError as e:
            raise LLMError("Network error while calling Claude.") from e
        except anthropic.APIStatusError as e:
            raise LLMError(f"Claude API error {e.status_code}: {e.message}") from e

        self.cost.add(resp.model, resp.usage)

        if resp.stop_reason == "refusal":
            raise LLMError("Claude declined this request.")
        if resp.stop_reason == "max_tokens":
            raise LLMError("Response was cut off (max_tokens). Increase max_tokens.")

        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        if schema:
            try:
                return json.loads(text)
            except json.JSONDecodeError as e:
                raise LLMError(f"Could not parse JSON from model: {text[:200]}") from e
        return text
