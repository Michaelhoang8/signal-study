"""Build one C++ core as native executables and fixed-memory WebAssembly."""

import argparse
import hashlib
import json
import os
import platform
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cxx", default=os.environ.get("CXX", "c++"))
    parser.add_argument(
        "--wasi-sdk", type=Path, default=os.environ.get("WASI_SDK_PATH")
    )
    args = parser.parse_args()
    system = "windows" if os.name == "nt" else platform.system().lower()
    sdk = args.wasi_sdk or ROOT / f".runtime/wasi-sdk-34.0-x86_64-{system}"
    suffix = ".exe" if os.name == "nt" else ""
    wasm_cxx = sdk / "bin" / ("clang++" + suffix)
    if not wasm_cxx.exists():
        raise SystemExit("Set --wasi-sdk to the pinned WASI SDK 34 distribution.")
    build = ROOT / "runtime/build"
    build.mkdir(parents=True, exist_ok=True)
    public = ROOT / "web"
    public.mkdir(exist_ok=True)
    common = [
        "-std=c++17",
        "-O3",
        "-ffp-contract=off",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-Icpp",
    ]
    commands = []
    for source, target in [
        ("cpp/cli.cpp", "signal-cli"),
        ("cpp/test_dsp.cpp", "test-dsp"),
    ]:
        command = [
            args.cxx,
            *common,
            "cpp/dsp.cpp",
            source,
            "-o",
            str(build / (target + suffix)),
        ]
        if os.name == "nt":
            command += ["-static"]
        subprocess.run(command, cwd=ROOT, check=True)
        commands.append(command)
    command = [
        str(wasm_cxx),
        *common,
        "-fno-exceptions",
        "-fno-rtti",
        "-nostartfiles",
        "cpp/dsp.cpp",
        "cpp/wasm.cpp",
        "-Wl,--no-entry",
        "-Wl,--initial-memory=262144",
        "-Wl,--max-memory=262144",
        "-Wl,-z,stack-size=65536",
        *[
            "-Wl,--export=" + name
            for name in [
                "ss_configure",
                "ss_reset",
                "ss_input",
                "ss_output",
                "ss_gain",
                "ss_process",
                "ss_snapshot",
                "ss_restore",
            ]
        ],
        "-o",
        str(public / "dsp.wasm"),
    ]
    subprocess.run(command, cwd=ROOT, check=True)
    commands.append(command)
    report = {
        "built_at": datetime.now(timezone.utc).isoformat(),
        "host": platform.platform(),
        "native_compiler": subprocess.check_output(
            [args.cxx, "--version"], text=True
        ).strip(),
        "wasm_compiler": subprocess.check_output(
            [str(wasm_cxx), "--version"], text=True
        ).strip(),
        "commands": [
            [part.replace(str(ROOT), "<repo>") for part in command]
            for command in commands
        ],
        "source_sha256": {
            path.relative_to(ROOT)
            .as_posix(): hashlib.sha256(path.read_bytes())
            .hexdigest()
            for path in sorted((ROOT / "cpp").glob("*"))
        },
        "wasm_sha256": hashlib.sha256((public / "dsp.wasm").read_bytes()).hexdigest(),
        "wasm_bytes": (public / "dsp.wasm").stat().st_size,
        "memory_bytes": 262144,
        "scope": "No fast-math or fused contraction; fixed WASM memory; libc/libm linked from pinned SDK, with imports checked separately.",
    }
    (ROOT / "evidence/build.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(
        json.dumps(
            {"wasm_bytes": report["wasm_bytes"], "sha256": report["wasm_sha256"]},
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
