"""Read a private environment file without executing shell code."""

import os
from pathlib import Path
import re
import shlex
import stat

KEY_NAMES = {"GROQ_API_KEY", "GEMINI_API_KEY", "CEREBRAS_API_KEY"}


def load_keys(path: Path):
    values = {}
    try:
        descriptor = os.open(path.expanduser(), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(descriptor, encoding="utf-8") as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600 or info.st_uid != os.getuid():
                raise ValueError("Credential file must be owned by this user and have mode 600.")
            content = stream.read(16_385)
        if len(content) > 16_384:
            raise ValueError("Credential file exceeds its size limit.")
        for line in content.splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            match = re.fullmatch(r"(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.+)", line)
            if not match or match[1] not in KEY_NAMES or match[1] in values:
                raise ValueError("Credential file must contain unique provider key assignments.")
            tokens = shlex.split(match[2], comments=True)
            if len(tokens) != 1 or not re.fullmatch(r"[A-Za-z0-9_.-]+", tokens[0]):
                raise ValueError("Invalid credential file assignment.")
            values[match[1]] = tokens[0]
    except (OSError, UnicodeError, ValueError):
        raise ValueError("Could not load the private provider credential file.") from None
    return values
