import pytest

from recorder.credentials import load_keys


def test_private_credentials_are_parsed_without_expansion(tmp_path):
    path = tmp_path / "credentials"
    path.write_text('export GROQ_API_KEY="mock-groq"\nGEMINI_API_KEY=mock.gemini # comment\n')
    path.chmod(0o600)
    assert load_keys(path) == {"GROQ_API_KEY": "mock-groq", "GEMINI_API_KEY": "mock.gemini"}


@pytest.mark.parametrize("body, mode", [
    ("GROQ_API_KEY=placeholder", 0o644),
    ("GROQ_API_KEY=$(touch sentinel)", 0o600),
    ("GROQ_API_KEY=one\nGROQ_API_KEY=two", 0o600),
])
def test_invalid_credentials_have_a_redacted_error(tmp_path, body, mode):
    path = tmp_path / "credentials"
    path.write_text(body)
    path.chmod(mode)
    with pytest.raises(ValueError, match=r"^Could not load the private provider credential file\.$"):
        load_keys(path)
