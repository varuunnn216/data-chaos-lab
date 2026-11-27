"""Stage the unmodified Pyodide distribution files used by this spike."""

from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen

VERSION = "0.29.4"
BASE = f"https://cdn.jsdelivr.net/pyodide/v{VERSION}/full/"
DEST = Path(__file__).parent / "assets"
LOCK = Path(__file__).with_name("runtime-lock.json")


def get(name):
    with urlopen(BASE + name, timeout=45) as response:
        return response.read()


def main():
    DEST.mkdir(exist_ok=True)
    lock_bytes = get("pyodide-lock.json")
    lock = json.loads(lock_bytes)
    staged = {"pyodide-lock.json": lock_bytes}
    for name in ("pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip"):
        staged[name] = get(name)
    packages = lock["packages"]

    def add_package(key):
        package = packages[key]
        for dependency in package["depends"]:
            add_package(dependency)
        filename = package["file_name"]
        if filename not in staged:
            value = get(filename)
            if sha256(value).hexdigest() != package["sha256"]:
                raise RuntimeError(f"Artifact checksum mismatch: {filename}")
            staged[filename] = value

    add_package("pandas")
    manifest = {name: {"bytes": len(content), "sha256": sha256(content).hexdigest()}
                for name, content in staged.items()}
    if manifest != json.loads(LOCK.read_text()):
        raise RuntimeError("Pinned runtime manifest mismatch")
    for name, content in staged.items():
        (DEST / name).write_bytes(content)
    (DEST / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps({name: item["bytes"] for name, item in manifest.items()}, indent=2))


if __name__ == "__main__":
    main()
