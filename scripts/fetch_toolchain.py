"""Download/extract only the checksum-pinned WASI SDK 34 for this host."""

import hashlib
import os
import platform
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {
    "windows": "cccb5c323a9b34f0349a9b09e8804a0a7632c68c3310f4b5f437ed57d7e71d8f",
    "linux": "b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4",
}


def main():
    system = "windows" if os.name == "nt" else platform.system().lower()
    if system not in ASSETS or platform.machine().lower() not in {"amd64", "x86_64"}:
        raise SystemExit(
            "Pinned installer supports x86_64 Windows/Linux; supply your own reviewed SDK elsewhere."
        )
    folder = ROOT / ".runtime"
    folder.mkdir(exist_ok=True)
    name = f"wasi-sdk-34.0-x86_64-{system}"
    archive = folder / (name + ".tar.gz")
    url = f"https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/{name}.tar.gz"
    if not archive.exists():
        temporary = archive.with_suffix(".partial")
        request = urllib.request.Request(
            url, headers={"User-Agent": "SignalStudyBuild/1.0"}
        )
        with urllib.request.urlopen(request, timeout=90) as response, temporary.open(
            "wb"
        ) as target:
            while chunk := response.read(1024 * 1024):
                target.write(chunk)
        with temporary.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != ASSETS[system]:
            raise SystemExit(
                "Toolchain checksum mismatch; untrusted archive not extracted."
            )
        temporary.replace(archive)
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != ASSETS[system]:
            raise SystemExit("Cached toolchain checksum mismatch.")
    with tarfile.open(archive, "r:gz") as bundle:
        bundle.extractall(folder, filter="data")
    print(folder / name)


if __name__ == "__main__":
    main()
