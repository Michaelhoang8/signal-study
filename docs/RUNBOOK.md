# Runbook

## Explore the checked-in build

Run `python run.py --port 8902` and open the loopback URL. The primary app requires no native compilation or scientific packages. It processes the first complete licensed utterance on load without playing sound. Select Input/Output spectra, inspect a time/frequency bin, change processing parameters, and explicitly process again. Edited settings immediately disable stale output playback/downloads.

To inspect cancellation, choose block length 1, start processing, then Cancel. This performs real one-sample calls with frequent worker yields; it is not an artificial failure mode. Reset and process again to recover. Listening requires an explicit click and applies −12 dB playback gain. Exports retain the qualified signal without that listening gain.

The original FFT experiment is at `/legacy`; its signal-generation/FFT/import/export logic remains intact. The original guide is [LEGACY.md](LEGACY.md).

## Build the shared core

Python 3.13+, Node 22+ and a C++17 compiler are used for qualification. Install the pinned numerical dependencies into an optional virtual environment. The SDK downloader supports x86_64 Linux/Windows and verifies the full release digest before extraction into ignored `.runtime`.

```sh
python -m venv .venv
# Activate the environment, or use its Python executable explicitly.
python -m pip install -r requirements-verification.txt
python scripts/fetch_toolchain.py
python scripts/build.py --cxx g++
```

On Windows, pass a suitable clang++/MinGW executable through `--cxx`; the retained local build used LLVM-MinGW clang 23.1.6. Native MSVC builds are not claimed. WASI SDK34 uses its own compiler for the same core. `--wasi-sdk` can identify an already downloaded reviewed distribution. Nothing is globally installed by these scripts.

## Qualify

```sh
runtime/build/test-dsp
node --test
npm run check
python -m unittest discover -s tests -v
node scripts/render_examples.mjs
python scripts/verify_dsp.py
python scripts/qualify_native.py
```

The Windows native executable has an `.exe` suffix. Regenerate the four processed examples after rebuilding the WASM, before the independent verifier checks their core binding and exact PCM samples. The verifier also compares all recordings/presets and complete-record partition invariance. Native qualification runs generated tone/impulse checks, malformed-file/parameter failures and measured call timings. It preserves failed assertions rather than widening tolerances automatically. Rebuilding `web/dsp.wasm` requires fresh matching numerical qualification before the browser accepts it.

Source rehydration is optional because the selected originals and decoded WAVs are committed. To reproduce extraction, obtain the exact archive linked in `media/provenance.json`, then run `python scripts/prepare_media.py /path/to/dev-clean-2.tar.gz`. The script verifies the archive SHA, selects explicit members and calls FFmpeg for lossless decode; no microphone/network capture is involved.

## CI and failures

Core JavaScript/HTTP checks run on Linux and Windows. A Linux job downloads the pinned SDK, builds native/WASM, executes the native tests, and reruns independent qualification. A separate Chromium job pins Playwright 1.58 and Ubuntu24.04, saves actual input/output/report downloads and screenshots, and records WebM. Local interactive UI review uses a browser; no local automated-browser execution is claimed.

| Condition | Response |
| --- | --- |
| Source or core hash mismatch | Fail closed; restore qualified bytes or rebuild and requalify the complete set |
| Invalid parameter/block/sample | No new core state or output; correct the input |
| Cancel or edit during processing | Terminate the owned worker; disable output until a new run completes |
| Out-of-range ceiling request | Reject; no silent configuration coercion |
| Native CLI nonzero exit | Treat its output set as incomplete; inspect stderr and rerun into a clean destination |
| Browser audio unavailable | Analysis and exports remain independent of playback |
| Different platform arithmetic | Inspect complete independent discrepancies against the documented bounds; retain honest failure evidence |

The scripts operate only on local files and owned loopback processes. There are no accounts, API keys, paid services, hardware routing changes or production targets.
