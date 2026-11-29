"""Provider HTTP transports. No provider error body is retained."""

from dataclasses import dataclass
import json
import os
import re
import socket
from time import perf_counter
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ENDPOINTS = {
    "groq": ("GROQ_API_KEY", "https://api.groq.com/openai/v1/chat/completions"),
    "cerebras": ("CEREBRAS_API_KEY", "https://api.cerebras.ai/v1/chat/completions"),
    "gemini": ("GEMINI_API_KEY", "https://generativelanguage.googleapis.com/v1beta/models/"),
    "ollama": ("", "http://127.0.0.1:11434/v1/chat/completions"),
}
MAX_RESPONSE = 128_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


@dataclass(frozen=True)
class Reply:
    source: str
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: float


class ProviderFailure(Exception):
    def __init__(self, code, retry=False, retry_after=0):
        super().__init__(code)
        self.code = code
        self.retry = retry
        self.retry_after = retry_after


def token(value):
    return value if type(value) is int and value >= 0 else None


def provider_request(provider, model, prompt, *, opener=None, clock=perf_counter):
    env, endpoint = ENDPOINTS[provider]
    key = os.getenv(env) if env else None
    if env and not key:
        raise ProviderFailure("missing_credentials")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}", model):
        raise ProviderFailure("invalid_model_identifier")
    headers = {"Content-Type": "application/json"}
    if provider == "gemini":
        headers["x-goog-api-key"] = key
        endpoint += quote(model, safe="") + ":generateContent"
        data = {"contents": [{"parts": [{"text": prompt}]}]}
    else:
        if provider == "ollama":
            endpoint = os.getenv("OLLAMA_CHAT_URL", endpoint)
            try:
                url = urlsplit(endpoint)
                local = (url.scheme in {"http", "https"} and url.hostname in {"127.0.0.1", "localhost", "::1"}
                         and not url.username and not url.password)
            except ValueError:
                local = False
            if not local:
                raise ProviderFailure("nonlocal_ollama_endpoint")
        else:
            headers["Authorization"] = f"Bearer {key}"
        data = {"model": model, "messages": [{"role": "user", "content": prompt}]}
    request = Request(endpoint, json.dumps(data).encode(), headers, method="POST")
    invoke = opener or build_opener(NoRedirect()).open
    before = clock()
    try:
        with invoke(request, timeout=45) as response:
            raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise ProviderFailure("response_too_large")
        payload = json.loads(raw)
        if provider == "gemini":
            parts = payload["candidates"][0]["content"]["parts"]
            source = "".join(item["text"] for item in parts if not item.get("thought"))
            usage = payload.get("usageMetadata") or {}
            counts = token(usage.get("promptTokenCount")), token(usage.get("candidatesTokenCount"))
        else:
            source = payload["choices"][0]["message"]["content"]
            usage = payload.get("usage") or {}
            counts = token(usage.get("prompt_tokens")), token(usage.get("completion_tokens"))
        if not isinstance(source, str):
            raise ProviderFailure("invalid_response")
        return Reply(source, *counts, (clock() - before) * 1000)
    except HTTPError as error:
        status = error.code
        try:
            delay = max(0, min(120, int(error.headers.get("Retry-After", "0"))))
        except (AttributeError, ValueError):
            delay = 0
        error.close()
        if status == 429:
            raise ProviderFailure("rate_limit", True, delay) from None
        if 500 <= status < 600:
            raise ProviderFailure("provider_unavailable", True, delay) from None
        raise ProviderFailure("provider_http_error") from None
    except (TimeoutError, socket.timeout, URLError):
        raise ProviderFailure("transport_error", True) from None
    except (KeyError, IndexError, ValueError, TypeError, AttributeError):
        raise ProviderFailure("invalid_response") from None
