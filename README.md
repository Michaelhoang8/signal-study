# Signal Study

A C++ streaming-audio processor with a native CLI and the **same core compiled to WebAssembly**. Inspect real speech through full-record waveforms, amplitude spectrograms and gain-reduction traces. The dark graphite/coral interface uses locally bundled Barlow typography.

![Actual running DSP workbench](docs/screenshots/workbench.jpg)

## Run

```sh
python run.py --port 8902
```

Open <http://127.0.0.1:8902>. Python serves an explicit local asset list; the checked-in WASM runs processing in a browser worker. No native compilation, paid API, microphone access or account is needed. Audio plays only after an explicit click. The original FFT/synthetic-signal instrument remains at **/legacy**, with its logic and ten tests preserved.

## Inspect and hear the results

| Input/output spectrum | Actual sample clamp |
| --- | --- |
| ![Actual input spectrum](docs/screenshots/input-spectrum.jpg) | ![Measured clamp count](docs/screenshots/sample-clamp.jpg) |

[Qualification](docs/screenshots/qualification.jpg) · [Cancellation](docs/screenshots/cancelled.jpg) · [Mobile](docs/screenshots/mobile.jpg) · [Retained FFT lab](docs/screenshots/legacy.jpg). Screenshots come from the running app, not generated mockups.

[Watch the actual workflow recording](docs/recordings/workflow.webm). This unedited automated Chromium demonstration comes from the [successful CI run](https://github.com/Michaelhoang8/signal-study/actions/runs/46306505324), including real processing, downloads, cancellation and responsive checks. [Capture provenance](evidence/recording.json) · [15 executed browser checks](evidence/browser-ci.json). No narration or listening assessment was added.

- Four complete, licensed **Mini LibriSpeech** utterances: 525,280 samples / 32.83 seconds, mono 16 kHz PCM16.
- Stateful high-pass and notch filters, a defined peak-envelope compressor, makeup gain and counted sample clamp.
- Source/configuration/WASM/output hashes in actual downloadable reports; stale results cannot be played or exported after edits/cancellation.
- Full waveform extrema, complete-window Hann spectrograms, time/frequency inspection and compressor gain reduction.
- Independent numerical comparison, real malformed-file failures, state continuation and measured native call timing.

| Complete source utterance | Original audio | Actual default processed output |
| --- | --- | --- |
| 5694-64038-0002 / 8.770 s | [Input WAV](media/5694-64038-0002.wav) | [Output WAV](media/processed/5694-64038-0002.wav) |
| 3000-15664-0002 / 7.170 s | [Input WAV](media/3000-15664-0002.wav) | [Output WAV](media/processed/3000-15664-0002.wav) |
| 7850-286674-0000 / 8.455 s | [Input WAV](media/7850-286674-0000.wav) | [Output WAV](media/processed/7850-286674-0000.wav) |
| 84-121550-0000 / 8.435 s | [Input WAV](media/84-121550-0000.wav) | [Output WAV](media/processed/84-121550-0000.wav) |

The output links are actual compiled-core transformations, not a claim of better sound. [Output configuration and hashes](media/processed/manifest.json). Optional in-app playback applies a separate −12 dB gain; downloads contain the qualified signal without that gain or normalization.

## Measured qualification

| Check | Retained local result |
| --- | --- |
| Independent SciPy/Python versus native/WASM | 12 real-recording/preset cases; 1,575,840 sample positions; maximum float32 discrepancy **0** |
| Full-record partition invariance | 6 native/WASM checks: blocks 1, 257 and 4,096 exactly match 128 |
| Native core boundaries | 16,455 assertions covering invalid-block/config atomicity, snapshot resume, frame bounds, float-safe ceiling, reset and in-place bypass |
| JavaScript/WASM checks | 18 tests, including 10 retained FFT tests, zero imports/fixed memory, async configuration ownership and WAV/spectral conventions |
| Actual CLI failure cases | 8 malformed-file/parameter cases reject with nonzero exit |
| Generated transfer-function checks | 5 settled tone responses and an impulse-tail check; explicitly separate from corpus audio |
| Native process-call timing | 13,152 measured 128-sample calls; median **2.5 µs**, p99 **3.9 µs** on the recorded Windows host |

Native timing uses an AMD Ryzen 5 7600X host and LLVM-MinGW clang 23.1.6. Short terminal blocks are excluded; the measurement includes scheduler noise and may use warm caches. It does **not** establish embedded power consumption or a real-time deadline. The browser allocates/copies and deliberately yields between batches. WASM memory is fixed at **256 KiB** and the compiled module has **zero host imports**.

[Independent reconciliation](evidence/independent-reconciliation.json) · [Native qualification](evidence/native-qualification.json) · [Peer review](evidence/independent-review.json) · [Build record](evidence/build.json). The independent verifier imports no application helper; tolerances remain explicit even though the retained run observed exact float32 agreement.

## Build and verify

```sh
python -m pip install -r requirements-verification.txt
python scripts/fetch_toolchain.py
python scripts/build.py --cxx g++
runtime/build/test-dsp
node --test
npm run check
python -m unittest discover -s tests -v
node scripts/render_examples.mjs
python scripts/verify_dsp.py
python scripts/qualify_native.py
```

On Windows, pass a suitable clang++/MinGW executable and use `runtime/build/test-dsp.exe`. The pinned SDK is installed only into ignored `.runtime`; core processing uses one readable C++ implementation, not a JavaScript reimplementation. [Full runbook](docs/RUNBOOK.md).

CI is configured for Linux/Windows JavaScript and HTTP checks, a fresh Linux native/WASM build and independent qualification, and Chromium execution with actual downloads/screenshots/WebM recording using Playwright 1.58 on Ubuntu 24.04. Local CUA review and hosted CI execution are distinct evidence sources.

The [actual browser review](evidence/browser-review.json) covers desktop/mobile layout, source selection, spectrum inspection, clipping, cancellation and downloads. The downloaded WAV exactly matches the independently checked default output. Browser timer quantization produces a median of 0 ms for short calls; this does not mean processing is instantaneous. No subjective listening assessment or local video recording is claimed.

## Method, role reference and limits

The live [Sonova Embedded Software Developer DSP Applications role, Kitchener hybrid](https://jobs.sonova.com/job/Kitchener-%28ON%29-Embedded-Software-Developer-DSP-Applications-%28Hybrid%29-ON/1456633233/jobs.sonova.com), listed November 11, 2026 and verified November 29, informed the C/C++ DSP implementation, verification and tooling focus. It asks at least three years of relevant professional/postgraduate experience and is a stretch reference. [Exact source mapping](docs/job-source.json).

This is an offline engineering study. It does not claim clinical benefit, hearing-device deployment, subjective speech enhancement, MATLAB/Simulink execution, true-peak limiting or formal timing guarantees. The compressor follows a defined peak envelope; the spectrogram reports one-sided **amplitude**, not PSD. [Mathematics and conventions](docs/METHOD.md) · [Architecture and trust boundaries](docs/ARCHITECTURE.md) · [Interview walkthrough](docs/INTERVIEW.md).

Original code is [MIT](LICENSE). Speech and derived recordings retain [CC BY 4.0](media/CC-BY-4.0.txt), attributed to LibriSpeech's creators and LibriVox. [Original FLAC/transcript and transformation provenance](media/provenance.json), [linked-runtime notices](third_party/sources.json), [font licenses](web/fonts/sources.json), and [complete provenance](docs/PROVENANCE.md) are included. Existing repository history is preserved; it has not been backdated.
