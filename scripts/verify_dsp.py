"""Independent SciPy filtering + Python envelope recurrence and native/WASM parity.

No application/helper modules are imported. Generated signal fixtures are labeled
separately from the four original licensed recordings.
"""

import hashlib
import json
import math
import os
import platform
import subprocess
import sys
import wave
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy.signal import sosfilt

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "runtime/qualification"
CLI = ROOT / "runtime/build" / ("signal-cli.exe" if os.name == "nt" else "signal-cli")
CONFIGS = {
    "speech": [80, 60, -24, 4, 8, 180, 6, 0.98],
    "bypass": [0, 0, 0, 1, 8, 180, 0, 1],
    "clamp_stress": [120, 50, 0, 1, 1, 5, 18, 0.4],
}
KEYS = [
    "highpass",
    "notch",
    "threshold_db",
    "ratio",
    "attack_ms",
    "release_ms",
    "makeup_db",
    "ceiling",
]


def read(path):
    with wave.open(str(path)) as stream:
        assert (stream.getnchannels(), stream.getsampwidth()) == (1, 2)
        rate = stream.getframerate()
        values = (
            np.frombuffer(stream.readframes(stream.getnframes()), dtype="<i2").astype(
                np.float64
            )
            / 32768
        )
    return rate, values


def reference(values, rate, settings):
    hp, notch, threshold_db, ratio, attack, release, makeup_db, ceiling = settings
    sections = []
    for frequency, kind in [(hp, "hp"), (notch, "notch")]:
        if frequency == 0:
            sections.append([1, 0, 0, 1, 0, 0])
            continue
        omega = 2 * np.pi * frequency / rate
        cosine = np.cos(omega)
        alpha = np.sin(omega) / (2 * (20 if kind == "notch" else np.sqrt(0.5)))
        if kind == "notch":
            numerator = np.array([1, -2 * cosine, 1])
        else:
            numerator = np.array([(1 + cosine) / 2, -(1 + cosine), (1 + cosine) / 2])
        sections.append(
            [
                *(numerator / (1 + alpha)),
                1,
                -2 * cosine / (1 + alpha),
                (1 - alpha) / (1 + alpha),
            ]
        )
    filtered = sosfilt(np.asarray(sections), values)
    threshold = 10 ** (threshold_db / 20)
    makeup = 10 ** (makeup_db / 20)
    attack_c = math.exp(-1 / (rate * attack / 1000))
    release_c = math.exp(-1 / (rate * release / 1000))
    envelope = 0
    output = np.empty(len(values), dtype=np.float32)
    gains = np.empty(len(values), dtype=np.float32)
    minimum_gain, clamped = 1, 0
    effective_ceiling = np.float32(ceiling)
    if float(effective_ceiling) > ceiling:
        effective_ceiling = np.nextafter(effective_ceiling, np.float32(0))
    for index, value in enumerate(filtered):
        magnitude = abs(value)
        coefficient = attack_c if magnitude > envelope else release_c
        envelope = magnitude + coefficient * (envelope - magnitude)
        gain = (envelope / threshold) ** (1 / ratio - 1) if envelope > threshold else 1
        minimum_gain = min(minimum_gain, gain)
        result = value * gain * makeup
        if abs(result) > effective_ceiling:
            clamped += 1
            result = math.copysign(effective_ceiling, result)
        output[index], gains[index] = result, gain
    summary = {
        "frames": len(values),
        "clamped": clamped,
        "input_peak": float(np.max(np.abs(values))),
        "output_peak": float(np.max(np.abs(output))),
        "input_rms": float(np.sqrt(np.mean(values**2))),
        "output_rms": float(np.sqrt(np.mean(output.astype(np.float64) ** 2))),
        "minimum_gain": minimum_gain,
    }
    return output, gains, summary, sections


def invoke(kind, wav, label, settings, block=128):
    prefix = WORK / f"{label}-{kind}-{block}"
    output, gain, report = [
        Path(str(prefix) + suffix) for suffix in [".f32", "-gain.f32", ".json"]
    ]
    rate, _ = read(wav)
    if kind == "native":
        command = [
            str(CLI),
            str(wav),
            str(output),
            str(gain),
            str(report),
            str(block),
            *map(str, settings),
        ]
    else:
        config = {"rate": rate, **dict(zip(KEYS, settings))}
        command = [
            "node",
            "scripts/run_wasm.mjs",
            str(wav),
            str(output),
            str(gain),
            str(report),
            str(block),
            json.dumps(config),
        ]
    subprocess.run(command, cwd=ROOT, check=True, capture_output=True)
    return (
        np.fromfile(output, dtype="<f4"),
        np.fromfile(gain, dtype="<f4"),
        json.loads(report.read_text()),
    )


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    provenance = json.loads((ROOT / "media/provenance.json").read_text())
    processed_manifest = json.loads(
        (ROOT / "media/processed/manifest.json").read_text()
    )
    assert (
        processed_manifest["wasm_sha256"]
        == hashlib.sha256((ROOT / "web/dsp.wasm").read_bytes()).hexdigest()
    )
    cases, compared_samples = [], 0
    for take in provenance["takes"]:
        wav = ROOT / take["wav"]
        assert hashlib.sha256(wav.read_bytes()).hexdigest() == take["wav_sha256"]
        original = ROOT / take["source_flac"]
        assert (
            hashlib.sha256(original.read_bytes()).hexdigest() == take["source_sha256"]
        )
        rate, values = read(wav)
        assert len(values) == take["frames"] and rate == take["sample_rate"]
        for name, settings in CONFIGS.items():
            label = take["id"] + "-" + name
            expected, expected_gain, expected_metrics, sections = reference(
                values, rate, settings
            )
            native, native_gain, native_metrics = invoke("native", wav, label, settings)
            wasm, wasm_gain, wasm_metrics = invoke("wasm", wav, label, settings)
            errors = {
                "native_vs_reference": float(np.max(np.abs(native - expected))),
                "wasm_vs_native": float(np.max(np.abs(wasm - native))),
                "gain_vs_reference": float(np.max(np.abs(native_gain - expected_gain))),
                "wasm_gain_vs_native": float(np.max(np.abs(wasm_gain - native_gain))),
            }
            assert max(errors.values()) <= 2e-7, (label, errors)
            assert float(np.max(np.abs(native))) <= settings[-1]
            for actual in [native_metrics, wasm_metrics]:
                assert actual["frames"] == expected_metrics["frames"]
                assert actual["clamped"] == expected_metrics["clamped"]
                for key in [
                    "input_peak",
                    "output_peak",
                    "input_rms",
                    "output_rms",
                    "minimum_gain",
                ]:
                    assert abs(actual[key] - expected_metrics[key]) < 2e-9, (label, key)
            np.testing.assert_allclose(
                [native_metrics["highpass_sos"], native_metrics["notch_sos"]],
                sections,
                rtol=1e-13,
                atol=1e-13,
            )
            if name == "bypass":
                np.testing.assert_array_equal(native, values.astype(np.float32))
            if name == "speech":
                retained = next(
                    item
                    for item in processed_manifest["files"]
                    if item["source"] == take["wav"]
                )
                assert retained["source_sha256"] == take["wav_sha256"]
                processed_path = ROOT / retained["file"]
                assert (
                    hashlib.sha256(processed_path.read_bytes()).hexdigest()
                    == retained["sha256"]
                )
                output_rate, retained_samples = read(processed_path)
                scaled = expected.astype(np.float64) * 32768
                quantized = (
                    np.clip(
                        np.sign(scaled) * np.floor(np.abs(scaled) + 0.5), -32768, 32767
                    )
                    / 32768
                )
                assert output_rate == rate
                np.testing.assert_array_equal(retained_samples, quantized)
            cases.append(
                {
                    "take": take["id"],
                    "preset": name,
                    "frames": len(values),
                    "errors": errors,
                    "clamped": native_metrics["clamped"],
                    "output_rms": native_metrics["output_rms"],
                }
            )
            compared_samples += len(values)
    first = provenance["takes"][0]
    wav = ROOT / first["wav"]
    partitions = []
    for kind in ["native", "wasm"]:
        reference_output, reference_gain, reference_metrics = invoke(
            kind, wav, "partition", CONFIGS["speech"]
        )
        for block in [1, 257, 4096]:
            output, gain, metrics = invoke(
                kind, wav, "partition", CONFIGS["speech"], block
            )
            np.testing.assert_array_equal(output, reference_output)
            np.testing.assert_array_equal(gain, reference_gain)
            for key in [
                "frames",
                "clamped",
                "input_peak",
                "output_peak",
                "input_rms",
                "output_rms",
                "minimum_gain",
            ]:
                assert metrics[key] == reference_metrics[key]
            partitions.append(
                {"engine": kind, "block": block, "exact_output_gain_and_metrics": True}
            )
    report = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "wasm_sha256": hashlib.sha256((ROOT / "web/dsp.wasm").read_bytes()).hexdigest(),
        "passed": True,
        "independence": "SciPy SOS filtering and independently written NumPy/Python coefficient/envelope recurrence. No project modules imported.",
        "compared_samples": compared_samples,
        "retained_processed_wavs_independently_checked": 4,
        "corpus_cases": cases,
        "block_partition_checks": partitions,
        "sample_tolerance": 2e-7,
        "metric_tolerance": 2e-9,
        "environment": {"python": sys.version, "platform": platform.platform()},
        "limits": "Offline sampled audio and host execution, not listening quality, real-time deadlines, clinical benefit or embedded hardware qualification.",
    }
    (ROOT / "evidence/independent-reconciliation.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(
        json.dumps(
            {
                "cases": len(cases),
                "compared_samples": compared_samples,
                "partition_checks": len(partitions),
                "max_error": max(max(item["errors"].values()) for item in cases),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
