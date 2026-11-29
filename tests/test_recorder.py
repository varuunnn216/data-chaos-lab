from email.message import Message
from io import BytesIO
from urllib.error import HTTPError

import pytest

from recorder.provider import ProviderFailure, Reply, provider_request
from recorder.record import BudgetReached, capture


@pytest.mark.parametrize("status, reason", [(429, "rate_limit"), (503, "provider_unavailable")])
def test_provider_error_is_classified_without_body(monkeypatch, status, reason):
    monkeypatch.setenv("GROQ_API_KEY", "test-placeholder")
    headers = Message()
    headers["Retry-After"] = "4"

    def transport(request, timeout):
        assert request.get_method() == "POST"
        raise HTTPError(request.full_url, status, "raw provider response", headers, BytesIO(b"private details"))

    with pytest.raises(ProviderFailure) as error:
        provider_request("groq", "example-model", "synthetic only", opener=transport)
    assert error.value.code == reason
    assert error.value.retry and error.value.retry_after == 4
    assert "raw provider" not in str(error.value)


def test_retry_and_repair_without_running_code():
    responses = iter([
        ProviderFailure("rate_limit", True, 2),
        ProviderFailure("provider_unavailable", True),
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
    assert delays == [2, 2]
    assert prompts[0] == prompts[1] == prompts[2]
    assert "AST validation" in prompts[3]
    assert [entry.get("failureClass") for entry in result["attempts"]] == [
        "infrastructure", "infrastructure", "agent", None,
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
    monkeypatch.setenv("GROQ_API_KEY", fake)
    body = {"error": {"type": "invalid_request_error", "code": "model_permission_blocked_project",
                      "message": "Check " + fake + " and " + "gs" + "k_" + "X" * 35}}

    def transport(request, timeout):
        raise HTTPError(request.full_url, 403, "raw reason", Message(), BytesIO(json.dumps(body).encode()))

    with pytest.raises(ProviderFailure) as error:
        provider_request("groq", "example-model", "synthetic text", opener=transport)
    assert error.value.diagnostics == {
        "httpStatus": 403, "providerErrorType": "invalid_request_error",
        "providerErrorCode": "model_permission_blocked_project", "providerErrorMessage": "Check [REDACTED] and [REDACTED]",
    }


def test_groq_smoke_sends_only_model_and_user_message(monkeypatch):
    import json

    monkeypatch.setenv("GROQ_API_KEY", "mock-credential")

    def transport(request, timeout):
        assert request.full_url == "https://api.groq.com/openai/v1/chat/completions"
        assert json.loads(request.data) == {
            "model": "openai/gpt-oss-20b",
            "messages": [{"role": "user", "content": "Reply with OK."}],
        }
        return BytesIO(b'{"choices":[{"message":{"content":"OK"}}]}')

    assert provider_request("groq", "openai/gpt-oss-20b", "Reply with OK.", opener=transport).source == "OK"
