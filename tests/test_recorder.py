from email.message import Message
from io import BytesIO
from urllib.error import HTTPError

import pytest

from recorder.provider import ProviderFailure, Reply, provider_request
from recorder.record import BudgetReached, capture


@pytest.mark.parametrize("status, reason", [(429, "rate_limit"), (503, "provider_unavailable")])
def test_provider_error_is_classified_without_body(monkeypatch, status, reason):
    monkeypatch.setenv("CEREBRAS_API_KEY", "test-placeholder")
    headers = Message()
    headers["Retry-After"] = "4"

    def transport(request, timeout):
        assert request.get_method() == "POST"
        raise HTTPError(request.full_url, status, "raw provider response", headers, BytesIO(b"private details"))

    with pytest.raises(ProviderFailure) as error:
        provider_request("cerebras", "example-model", "synthetic only", opener=transport)
    assert error.value.code == reason
    assert error.value.retry and error.value.retry_after == 4
    assert "raw provider" not in str(error.value)


def test_retry_and_repair_without_running_code():
    responses = iter([
        ProviderFailure("provider_unavailable", True, 2),
        Reply("import os\ndef clean(df): return df", 10, 10, 7),
        Reply("def clean(df):\n    while True:\n        pass\n    return df", 11, 12, 8),
    ])
    prompts, delays = [], []

    def request(provider, model, prompt):
        prompts.append(prompt)
        response = next(responses)
        if isinstance(response, Exception):
            raise response
        return response

    result = capture("groq", "example-model", "Corrupted synthetic sample.", request, wait=delays.append)
    assert result["status"] == "clean"
    assert "while True" in result["code"]
    assert delays == [30]
    assert prompts[0] == prompts[1]
    assert "AST validation" in prompts[2]
    assert [entry.get("failureClass") for entry in result["attempts"]] == [
        "infrastructure", "agent", None,
    ]


def test_no_code_is_saved_for_rejected_generations(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "sensitive-test-marker")
    result = capture("gemini", "example-model", "Synthetic sample.", lambda *_: Reply(
        'def clean(df): return "sensitive-test-marker"', None, None, 1,
    ))
    assert result["status"] == "failed"
    assert result["code"] is None
    assert "sensitive-test-marker" not in str(result)


def test_budget_pause_preserves_validation_failure_for_resume():
    responses = iter([Reply("not valid", 1, 1, 1), BudgetReached()])

    def request(*_):
        response = next(responses)
        if isinstance(response, Exception):
            raise response
        return response

    paused = capture("groq", "example-model", "Sample.", request)
    assert paused["status"] == "paused_budget" and paused["repairRound"] == 1

    def repaired(provider, model, prompt):
        assert "AST validation" in prompt
        return Reply("def clean(df): return df", 2, 2, 2)

    finish = capture("groq", "example-model", "Sample.", repaired, previous=paused)
    assert finish["status"] == "clean"
    assert len(finish["attempts"]) == 2


def test_http_diagnostics_keep_status_and_redact_keys(monkeypatch):
    import json

    fake = "replacement-synthetic-credential"
    monkeypatch.setenv("CEREBRAS_API_KEY", fake)
    body = {"error": {"type": "invalid_request_error", "code": "model_permission_blocked_project",
                      "message": "Check " + fake + " and " + "gs" + "k_" + "X" * 35}}

    def transport(request, timeout):
        raise HTTPError(request.full_url, 403, "raw reason", Message(), BytesIO(json.dumps(body).encode()))

    with pytest.raises(ProviderFailure) as error:
        provider_request("cerebras", "example-model", "synthetic text", opener=transport)
    assert error.value.diagnostics["httpStatus"] == 403
    assert error.value.diagnostics["providerErrorType"] == "invalid_request_error"
    assert error.value.diagnostics["providerErrorCode"] == "model_permission_blocked_project"
    assert error.value.diagnostics["providerErrorMessage"] == "Check [REDACTED] and [REDACTED]"
    snippet = error.value.diagnostics["responseSnippet"]
    assert isinstance(snippet, str) and len(snippet) <= 300
    assert fake not in snippet and "gsk_" not in snippet


def test_http_diagnostics_captures_sanitized_non_json_snippet(monkeypatch):
    fake = "replacement-synthetic-credential"
    monkeypatch.setenv("CEREBRAS_API_KEY", fake)
    headers = Message()
    headers["X-Secret-Header"] = "should-never-appear"
    html_body = (
        f"<html><body>403 Forbidden key={fake} token=gs" + "k_" + "Y" * 32
        + " " + ("blocked " * 80) + "</body></html>"
    )

    def transport(request, timeout):
        raise HTTPError(request.full_url, 403, "Forbidden", headers, BytesIO(html_body.encode()))

    with pytest.raises(ProviderFailure) as error:
        provider_request("cerebras", "example-model", "synthetic text", opener=transport)
    diag = error.value.diagnostics
    assert diag["httpStatus"] == 403
    assert diag["providerErrorType"] is None
    assert diag["providerErrorCode"] is None
    assert diag["providerErrorMessage"] is None
    snippet = diag["responseSnippet"]
    assert isinstance(snippet, str) and 0 < len(snippet) <= 300
    assert "403 Forbidden" in snippet
    assert fake not in snippet and "gsk_" not in snippet
    assert "should-never-appear" not in snippet


def test_groq_sdk_success_sends_model_and_user_message(monkeypatch):
    from types import SimpleNamespace

    monkeypatch.setenv("GROQ_API_KEY", "mock-credential")
    captured = {}

    class FakeCompletions:
        def create(self, **kwargs):
            captured.update(kwargs)
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="OK"))],
                usage=SimpleNamespace(prompt_tokens=12, completion_tokens=3),
            )

    def factory(*, api_key, timeout, max_retries):
        captured["api_key"] = api_key
        captured["timeout"] = timeout
        captured["max_retries"] = max_retries
        return SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))

    reply = provider_request("groq", "openai/gpt-oss-20b", "Reply with OK.", groq_client_factory=factory)
    assert reply.source == "OK"
    assert reply.input_tokens == 12 and reply.output_tokens == 3
    assert captured["max_retries"] == 0
    assert captured["model"] == "openai/gpt-oss-20b"
    assert captured["messages"] == [{"role": "user", "content": "Reply with OK."}]
    assert captured["max_completion_tokens"] == 6000
    assert captured["reasoning_effort"] == "low"


def test_groq_sdk_error_captures_sanitized_snippet_without_headers(monkeypatch):
    from types import SimpleNamespace
    import groq
    import httpx

    fake = "replacement-synthetic-credential"
    monkeypatch.setenv("GROQ_API_KEY", fake)
    raw_body = (
        f"<html>403 Blocked {fake} gs" + "k_" + "Z" * 30 + " " + ("edge " * 90) + "</html>"
    ).encode()
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    resp = httpx.Response(403, request=req, content=raw_body, headers={"X-Leak-Header": "never-log"})

    class FailingCompletions:
        def create(self, **kwargs):
            raise groq.PermissionDeniedError("Forbidden", response=resp, body=None)

    def factory(**kwargs):
        return SimpleNamespace(chat=SimpleNamespace(completions=FailingCompletions()))

    with pytest.raises(ProviderFailure) as error:
        provider_request("groq", "openai/gpt-oss-20b", "Reply with OK.", groq_client_factory=factory)
    assert error.value.code == "provider_http_error"
    diag = error.value.diagnostics
    assert diag["httpStatus"] == 403
    assert isinstance(diag["responseSnippet"], str) and 0 < len(diag["responseSnippet"]) <= 300
    assert "403 Blocked" in diag["responseSnippet"]
    assert fake not in diag["responseSnippet"]
    assert "gsk_" not in diag["responseSnippet"]
    assert "never-log" not in diag["responseSnippet"]


def test_tpm_pacing_waits_for_window_refill(tmp_path):
    from datetime import datetime, timedelta, timezone
    from recorder.record import RequestBudget

    state_file = tmp_path / "budget.json"
    clock = [datetime(2026, 11, 30, 12, 0, 0, tzinfo=timezone.utc)]
    waits = []

    def fake_wait(seconds):
        waits.append(seconds)
        clock[0] = clock[0] + timedelta(seconds=seconds)

    def fake_transport(provider, model, prompt, **kwargs):
        return Reply("def clean(df): return df", 2500, 2000, 10.0)

    budget = RequestBudget(
        state_file, daily=18, rpm=30, rpd=10, provider="groq",
        tpm=8000, max_completion_tokens=6000,
        wait=fake_wait, now_fn=lambda: clock[0], transport=fake_transport,
    )
    budget.request("groq", "openai/gpt-oss-20b", "x" * 7000)
    # Second request 5s later: 4500 used + 8000 expected > 8000 TPM -> must wait for window refill
    clock[0] = clock[0] + timedelta(seconds=5)
    budget.request("groq", "openai/gpt-oss-20b", "x" * 7000)
    assert any(w >= 55.0 for w in waits)


def test_two_consecutive_503_stops_provider_for_day(tmp_path):
    from datetime import datetime, timezone
    import json
    from recorder.record import RequestBudget

    state_file = tmp_path / "budget.json"
    now = datetime(2026, 11, 30, 12, 0, 0, tzinfo=timezone.utc)

    def failing_transport(*args, **kwargs):
        raise ProviderFailure("provider_unavailable", True, 0, {"httpStatus": 503})

    budget = RequestBudget(
        state_file, daily=18, rpm=60, rpd=5, provider="gemini",
        wait=lambda _: None, now_fn=lambda: now, transport=failing_transport,
    )
    with pytest.raises(ProviderFailure) as first:
        budget.request("gemini", "gemini-3.1-flash-lite", "sample")
    assert first.value.retry is True
    with pytest.raises(ProviderFailure) as second:
        budget.request("gemini", "gemini-3.1-flash-lite", "sample")
    assert second.value.retry is False
    saved = json.loads(state_file.read_text())
    assert "gemini" in saved["stopped"]
    assert saved["counts"]["gemini"] == 2
    with pytest.raises(BudgetReached):
        budget.request("gemini", "gemini-3.1-flash-lite", "sample")
