"""Hash actual retained screenshots and source files after parent CUA capture."""

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
TEXT = {
    ".py",
    ".cpp",
    ".hpp",
    ".js",
    ".mjs",
    ".json",
    ".md",
    ".html",
    ".css",
    ".yml",
    ".txt",
    ".svg",
}


def write(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8", newline="\n")


def main():
    descriptions = {
        "workbench.jpg": "Actual completed licensed-speech processing, full input/output waveform, output spectrogram and compressor gain trace.",
        "input-spectrum.jpg": "Actual input spectrum with complete-window time/frequency inspection.",
        "sample-clamp.jpg": "Actual high-makeup/low-ceiling run with a positive sample-clamp count.",
        "cancelled.jpg": "Actual one-sample-block worker cancellation, with processed playback/export disabled.",
        "qualification.jpg": "Actual qualification dialog showing corpus comparisons, fixed WASM memory and measured browser timings.",
        "mobile.jpg": "Actual narrow-viewport workbench, using bundled Barlow and dark instrument surfaces.",
        "legacy.jpg": "Preserved original FFT instrument using dark surfaces and bundled custom typography.",
    }
    screenshots = []
    for name, description in descriptions.items():
        path = ROOT / "docs/screenshots" / name
        with Image.open(path) as picture:
            width, height = picture.size
            assert picture.format == "JPEG"
        screenshots.append(
            {
                "file": path.relative_to(ROOT).as_posix(),
                "width": width,
                "height": height,
                "bytes": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "description": description,
            }
        )
    write(
        ROOT / "evidence/screenshots.json",
        {
            "recorded_at": datetime.now(timezone.utc).isoformat(),
            "capture": "Actual running loopback app captured through parent-agent CUA browser controls; original JPEG bytes, not mockups.",
            "screenshots": screenshots,
        },
    )
    inventory = []
    paths = [
        ROOT / name
        for name in [
            "README.md",
            "LICENSE",
            ".gitattributes",
            ".gitignore",
            ".prettierrc.json",
            "package.json",
            "requirements-verification.txt",
            "run.py",
            "index.html",
            "style.css",
            "app.js",
            "core.js",
        ]
    ]
    for name in [
        "cpp",
        "docs",
        "evidence",
        "media",
        "scripts",
        "tests",
        "third_party",
        "web",
        ".github",
    ]:
        paths.extend((ROOT / name).rglob("*"))
    for path in sorted(set(paths)):
        relative = path.relative_to(ROOT).as_posix()
        if (
            not path.is_file()
            or "__pycache__" in path.parts
            or relative == "evidence/inventory.json"
        ):
            continue
        raw = path.read_bytes()
        publisher_bytes = (
            relative.startswith(("media/source/", "third_party/", "web/fonts/OFL-"))
            or relative == "media/CC-BY-4.0.txt"
        )
        is_text = not publisher_bytes and (
            path.suffix in TEXT
            or path.name in {"LICENSE", ".gitattributes", ".gitignore"}
        )
        data = raw.replace(b"\r\n", b"\n") if is_text else raw
        inventory.append(
            {
                "file": relative,
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "hash_mode": "canonical-lf" if is_text else "exact-bytes",
            }
        )
    write(
        ROOT / "evidence/inventory.json",
        {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "scope": "Retained source, licensed media/fonts/notices, compiled WASM, docs and evidence; excludes this inventory and ignored SDK/native/runtime caches. Text uses canonical LF except exact publisher sources/licenses.",
            "files": inventory,
        },
    )
    print(
        f"Recorded {len(screenshots)} actual screenshots and {len(inventory)} file hashes."
    )


if __name__ == "__main__":
    main()
