"""Stage verified runtime files for the static web build."""

from hashlib import sha256
import json
from pathlib import Path
import shutil
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "spike"))
from fetch_runtime import DEST, main

WEB = ROOT / "web" / "public"
manifest_file = ROOT / "spike" / "runtime-lock.json"
manifest = json.loads(manifest_file.read_text())
if not all((DEST / name).is_file() for name in manifest):
    main()

runtime = WEB / "runtime" / "0.29.4"
runtime.mkdir(parents=True, exist_ok=True)
for name, reference in manifest.items():
    source = DEST / name
    if sha256(source.read_bytes()).hexdigest() != reference["sha256"]:
        raise ValueError(f"Pinned asset failed verification: {name}")
    shutil.copyfile(source, runtime / name)
shutil.copyfile(manifest_file, runtime / "manifest.json")

engine = WEB / "engine" / "chaoslab"
engine.mkdir(parents=True, exist_ok=True)
for source in (ROOT / "python" / "chaoslab").glob("*.py"):
    shutil.copyfile(source, engine / source.name)
shutil.copytree(WEB / "notices", runtime / "notices", dirs_exist_ok=True)
