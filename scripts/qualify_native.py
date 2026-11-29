"""Generated-signal response, actual native parser failures and measured call timings."""

import hashlib
import json
import math
import os
import platform
import statistics
import struct
import subprocess
import wave
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "runtime/native-checks"
CLI = ROOT / "runtime/build" / ("signal-cli.exe" if os.name == "nt" else "signal-cli")


def invoke(path, name, parameters, block=128, expected=0):
    output, gain, report = [
        WORK / (name + suffix) for suffix in [".f32", "-gain.f32", ".json"]
    ]
    result = subprocess.run(
        [
            str(CLI),
            str(path),
            str(output),
            str(gain),
            str(report),
            str(block),
            *map(str, parameters),
        ],
        capture_output=True,
        text=True,
    )
    assert result.returncode == expected, (name, result.returncode, result.stderr)
    if expected:
        assert result.stderr.strip()
        return result.stderr.strip()
    return np.fromfile(output, dtype="<f4"), json.loads(report.read_text())


def save_wav(path, samples):
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        output.writeframes(
            np.round(np.clip(samples * 32768, -32768, 32767)).astype("<i2").tobytes()
        )


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    first = ROOT / "media/5694-64038-0002.wav"
    original = first.read_bytes()
    failures = []
    mutations = {
        "truncated": lambda value: value.__delitem__(slice(-1, None)),
        "bad_riff_size": lambda value: struct.pack_into("<I", value, 4, 0xFFFFFFFF),
        "stereo": lambda value: struct.pack_into("<H", value, 22, 2),
        "wrong_byte_rate": lambda value: struct.pack_into("<I", value, 28, 1),
        "oversized_data": lambda value: struct.pack_into("<I", value, 40, 0xFFFFFFFF),
        "empty_data": lambda value: struct.pack_into("<I", value, 40, 0),
    }
    defaults = [80, 60, -24, 4, 8, 180, 6, 0.98]
    for name, mutate in mutations.items():
        value = bytearray(original)
        mutate(value)
        path = WORK / (name + ".wav")
        path.write_bytes(value)
        failures.append(
            {"case": name, "error": invoke(path, name, defaults, expected=1)}
        )
    failures.append(
        {
            "case": "invalid_block",
            "error": invoke(first, "invalid-block", defaults, block=0, expected=1),
        }
    )
    failures.append(
        {
            "case": "invalid_parameter",
            "error": invoke(
                first, "invalid-ratio", [80, 60, -24, 0, 8, 180, 6, 0.98], expected=1
            ),
        }
    )

    # Quantized tones are generated engineering fixtures, not corpus recordings.
    responses = []
    for frequency in [60, 80, 250, 1000, 4000]:
        time = np.arange(48000) / 16000
        source = 0.5 * np.sin(2 * np.pi * frequency * time)
        path = WORK / f"tone-{frequency}.wav"
        save_wav(path, source)
        output, report = invoke(path, f"tone-{frequency}", [80, 60, 0, 1, 8, 180, 0, 1])
        sample = (
            np.frombuffer(path.read_bytes()[44:], dtype="<i2").astype(float) / 32768
        )
        # Last full second: integer-cycle demodulation excludes transient start.
        carrier = np.exp(-2j * np.pi * frequency * np.arange(16000) / 16000)
        measured = abs(
            np.dot(output[-16000:], carrier) / np.dot(sample[-16000:], carrier)
        )
        z = np.exp(-2j * np.pi * frequency / 16000)
        expected = 1
        for section in [report["highpass_sos"], report["notch_sos"]]:
            b0, b1, b2, _, a1, a2 = section
            expected *= abs((b0 + b1 * z + b2 * z**2) / (1 + a1 * z + a2 * z**2))
        assert abs(measured - expected) < 2e-5, (frequency, measured, expected)
        responses.append(
            {
                "generated_tone_hz": frequency,
                "measured_amplitude_ratio": float(measured),
                "transfer_function_ratio": expected,
                "absolute_error": abs(float(measured) - expected),
            }
        )
    impulse = np.zeros(16000)
    impulse[0] = 0.5
    path = WORK / "impulse.wav"
    save_wav(path, impulse)
    output, _ = invoke(path, "impulse", [80, 60, 0, 1, 8, 180, 0, 1])
    assert np.max(np.abs(output[-1000:])) < 1e-6

    samples = []
    runs = []
    for repetition in range(12):
        _, report = invoke(first, f"timing-{repetition}", defaults)
        # Exclude the shorter final block and record cold first separately.
        measured = report["block_microseconds"][:-1]
        runs.append(
            {
                "run": repetition,
                "first_call_us": measured[0],
                "median_call_us": statistics.median(measured),
                "calls": len(measured),
            }
        )
        samples.extend(measured)
    ordered = sorted(samples)
    test_binary = (
        ROOT / "runtime/build" / ("test-dsp.exe" if os.name == "nt" else "test-dsp")
    )
    native_tests = json.loads(subprocess.check_output([str(test_binary)], text=True))
    result = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "passed": True,
        "host": {"platform": platform.platform(), "processor": platform.processor()},
        "native_tests": native_tests,
        "actual_cli_failure_cases": failures,
        "generated_response_cases": responses,
        "impulse_tail_absolute_maximum": float(np.max(np.abs(output[-1000:]))),
        "timing": {
            "source": first.name,
            "block_samples": 128,
            "block_audio_ms": 8,
            "calls": len(samples),
            "median_us": statistics.median(samples),
            "p99_us": ordered[math.ceil(0.99 * len(ordered)) - 1],
            "maximum_us": max(samples),
            "runs": runs,
            "scope": "Actual steady_clock wall duration surrounding the C++ process call on this host,12 independent CLI executions; short terminal blocks excluded. Includes scheduler noise. Host caches may be warm; no embedded/real-time deadline guarantee.",
        },
        "build_sha256": hashlib.sha256(
            (ROOT / "evidence/build.json").read_bytes()
        ).hexdigest(),
        "limits": "Generated impulse/tones are deterministic fixtures, separate from licensed speech. No C++ new/new[] assertion does not instrument all allocations inside platform libraries.",
    }
    (ROOT / "evidence/native-qualification.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(
        json.dumps(
            {
                "response_cases": len(responses),
                "failure_cases": len(failures),
                "timing_calls": len(samples),
                "median_us": statistics.median(samples),
                "p99_us": result["timing"]["p99_us"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
