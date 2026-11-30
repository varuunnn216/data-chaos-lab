"""Provider transports with bounded, redacted error diagnostics."""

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
DISABLED_PROVIDERS = frozenset({"ollama"})
DEFAULT_GROQ_MAX_COMPLETION_TOKENS = 6000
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
    def __init__(self, code, retry=False, retry_after=0, diagnostics=None):
        super().__init__(code)
        self.code = code
        self.retry = retry
        self.retry_after = retry_after
        self.diagnostics = diagnostics or {}


def redact(text, keys, *, identifier=False):
    if not isinstance(text, str):
        return None
    for key in sorted(filter(None, keys), key=len, reverse=True):
        text = text.replace(key, "[REDACTED]")
    text = re.sub(
        r"(?i)\b(?:bearer|authorization|x-goog-api-key|api[_ -]?key|token|secret)\s*[:=]?\s*"
        r"(?:(?:bearer|basic)\s+)?[A-Za-z0-9_.%+/=-]{8,}",
        "[REDACTED]",
        text,
    )
    text = re.sub(r"(?:\bgsk_|\bcsk-|\bsk-|\bAIza|\bAQ\.)[A-Za-z0-9_-]+", "[REDACTED]", text)
    if not identifier or not re.fullmatch(r"[a-z]+(?:_[a-z]+)+", text):
        text = re.sub(r"(?<![\w])[A-Za-z0-9_.%+/-]{28,}(?![\w])", "[REDACTED]", text)
    return " ".join(text.split())[:350]


def sanitize_snippet(raw, keys, *, limit=300):
    if isinstance(raw, bytes):
        text = raw.decode("utf-8", errors="replace")
    elif isinstance(raw, str):
        text = raw
    else:
        return None
    cleaned = redact(text, keys)
    if not cleaned:
        return None
    return cleaned[:limit]


def body_diagnostics(status, raw, keys):
    keys = tuple(keys)
    diagnostics = {
        "httpStatus": status,
        "providerErrorType": None,
        "providerErrorCode": None,
        "providerErrorMessage": None,
        "responseSnippet": sanitize_snippet(raw, keys),
    }
    if isinstance(raw, str):
        raw_bytes = raw.encode("utf-8", errors="replace")
    elif isinstance(raw, bytes):
        raw_bytes = raw
    else:
        return diagnostics
    if len(raw_bytes) > 8192:
        return diagnostics
    try:
        body = json.loads(raw_bytes)
        info = body.get("error")
        if isinstance(info, dict):
            diagnostics["providerErrorType"] = redact(info.get("type") or info.get("status"), keys, identifier=True)
            value = info.get("code")
            diagnostics["providerErrorCode"] = value if type(value) is int else redact(value, keys, identifier=True)
            diagnostics["providerErrorMessage"] = redact(info.get("message"), keys)
    except (AttributeError, OSError, ValueError):
        pass
    return diagnostics


def http_diagnostics(error, keys):
    try:
        raw = error.read(8193)
    except (AttributeError, OSError, ValueError):
        raw = None
    return body_diagnostics(error.code, raw, keys)


def _retry_after(headers):
    try:
        return max(0, min(120, int(headers.get("Retry-After", "0"))))
    except (AttributeError, ValueError, TypeError):
        return 0


def _raise_http_failure(status, delay, diagnostics):
    if status == 429:
        raise ProviderFailure("rate_limit", True, delay, diagnostics) from None
    if 500 <= status < 600:
        raise ProviderFailure("provider_unavailable", True, delay, diagnostics) from None
    raise ProviderFailure("provider_http_error", retry_after=delay, diagnostics=diagnostics) from None


def _groq_sdk_request(
    model,
    prompt,
    key,
    *,
    client_factory=None,
    clock=perf_counter,
    max_completion_tokens=DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
    reasoning_effort=None,
):
    import groq

    factory = client_factory or groq.Groq
    keys = tuple(os.getenv(name) for name, _ in ENDPOINTS.values() if name)
    params = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_completion_tokens": max_completion_tokens,
    }
    effort = reasoning_effort if reasoning_effort is not None else ("low" if "gpt-oss" in model else None)
    if effort:
        params["reasoning_effort"] = effort
    before = clock()
    try:
        client = factory(api_key=key, timeout=45.0, max_retries=0)
        completion = client.chat.completions.create(**params)
        source = completion.choices[0].message.content
        usage = getattr(completion, "usage", None)
        counts = token(getattr(usage, "prompt_tokens", None)), token(getattr(usage, "completion_tokens", None))
        if not isinstance(source, str):
            raise ProviderFailure("invalid_response")
        return Reply(source, *counts, (clock() - before) * 1000)
    except groq.APIStatusError as error:
        status = getattr(error, "status_code", None)
        response = getattr(error, "response", None)
        delay = _retry_after(getattr(response, "headers", None))
        raw = None
        if response is not None:
            try:
                raw = response.content[:8193]
            except (AttributeError, OSError, ValueError):
                raw = getattr(response, "text", None)
        if raw is None and getattr(error, "body", None) is not None:
            raw = json.dumps(error.body) if isinstance(error.body, (dict, list)) else str(error.body)
        diagnostics = body_diagnostics(status, raw, keys)
        _raise_http_failure(status or 0, delay, diagnostics)
    except (groq.APITimeoutError, groq.APIConnectionError):
        raise ProviderFailure("transport_error", True) from None
    except ProviderFailure:
        raise
    except (KeyError, IndexError, ValueError, TypeError, AttributeError):
        raise ProviderFailure("invalid_response") from None


def token(value):
    return value if type(value) is int and value >= 0 else None


def provider_request(
    provider,
    model,
    prompt,
    *,
    opener=None,
    clock=perf_counter,
    groq_client_factory=None,
    max_completion_tokens=DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
    reasoning_effort=None,
):
    env, endpoint = ENDPOINTS[provider]
    key = os.getenv(env) if env else None
    if env and not key:
        raise ProviderFailure("missing_credentials")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}", model):
        raise ProviderFailure("invalid_model_identifier")
    if provider == "groq":
        return _groq_sdk_request(
            model,
            prompt,
            key,
            client_factory=groq_client_factory,
            clock=clock,
            max_completion_tokens=max_completion_tokens,
            reasoning_effort=reasoning_effort,
        )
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
        delay = _retry_after(error.headers)
        try:
            diagnostics = http_diagnostics(error, (os.getenv(name) for name, _ in ENDPOINTS.values() if name))
        finally:
            error.close()
        _raise_http_failure(status, delay, diagnostics)
    except (TimeoutError, socket.timeout, URLError):
        raise ProviderFailure("transport_error", True) from None
    except (KeyError, IndexError, ValueError, TypeError, AttributeError):
        raise ProviderFailure("invalid_response") from None
