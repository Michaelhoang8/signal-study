# Architecture and trust boundaries

`Pinned FLAC + transcript → lossless PCM16 source → bounded WAV decode → C++ stateful processor → float32 output/gain → spectrogram + PCM16 export`

The browser loads a checked-in WASM build, verifies its SHA-256 against the build record, and requires a matching successful independent-qualification report. Source WAVs are checked against their source manifest before decode. Local manifests are trusted repository content; they are not signatures against a repository owner who can rewrite them.

`cpp/dsp.hpp` and `cpp/dsp.cpp` implement the chain, state, bounds and metrics. `cpp/cli.cpp` adds a strict bounded mono PCM16 RIFF reader and raw float32/report outputs. `cpp/wasm.cpp` exposes fixed separate input/output/gain buffers, configuration, reset and snapshot operations. WASM linear memory is fixed at 256 KiB, with no imports or memory growth. `web/dsp.js` takes a configuration snapshot before asynchronous compilation so later caller edits cannot change the requested run.

`web/worker.js` runs the compiled core in bounded blocks and computes complete-window spectra using the retained FFT implementation. `web/studio.js` keeps source-selection and run revisions. Parameter/source edits terminate the owned worker, invalidate output, and disable its playback/exports. A result is published only if its run still owns the current state after the output digest finishes. Cancellation never publishes partial or stale output. Playback has a separate revision guard, so delayed audio-context resumption cannot start an obsolete selection.

The core is single-owner, not thread-safe or a distributed service. Native buffer lengths/ownership remain caller obligations. Invalid blocks/configurations are rejected before state mutation; malformed snapshots are similarly atomic. A snapshot validates shape/ranges/configuration, not the historical authenticity of its state. File outputs from the CLI are diagnostic artifacts; a nonzero exit does not constitute a completed artifact set. The browser's completed result is bound to an exact source/configuration/WASM/output tuple.

The Python server binds only 127.0.0.1, validates loopback Host ports, and serves an explicit asset list. It exposes no filesystem traversal, upload, command execution, native binary or general API. CSP permits same-origin workers/fetches and WASM compilation for the new workbench; the original FFT route keeps its no-connect policy. The legacy logic remains in `core.js` and `app.js`.

Scope excludes authentication, internet deployment, microphone ingestion, proprietary media, hearing-device integration, model-based speech enhancement, formal scheduling and energy measurement. The four utterances and generated verification fixtures are the only bundled signal inputs.
