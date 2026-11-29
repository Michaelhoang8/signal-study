# DSP method and measurement conventions

The same `cpp/dsp.cpp` implements native and WebAssembly processing. Samples enter as normalized float32 values in [−1,1]; filter state and arithmetic use double precision; output and per-sample gain are rounded to float32. Compiler flags disable fused contraction and do not enable fast-math. The WASM module links its pinned SDK's libc/libm and has no host imports.

## Chain

1. Optional second-order high-pass, Q = √0.5.
2. Optional second-order notch, Q = 20.
3. Peak-envelope downward compression, with separate attack/release constants.
4. Fixed makeup gain and an explicitly counted sample clamp.

Filters use the [W3C Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) coefficient equations, normalized by a0 and evaluated in transposed direct form II. A zero cutoff bypasses a section. This is causal IIR processing with phase/group-delay effects; “no lookahead” does not mean zero phase delay.

For filtered magnitude `m`, envelope `e` and coefficient `a`, each sample updates `e = m + a(e − m)`. Choose attack when `m > e`, otherwise release. Each coefficient is `exp(−1/(sample_rate × milliseconds/1000))`, so the parameter describes a one-pole time constant, not a guarantee about audible attack timing. The detector follows absolute sample amplitude, not RMS or perceptual loudness.

The linear threshold is `10^(threshold_dB/20)`. Above threshold, gain is `(e/threshold)^(1/ratio − 1)`; otherwise it is one. Makeup is `10^(makeup_dB/20)`. This is a hard-knee envelope compressor with no lookahead, multiband processing or noise-reduction model. An attack transient can exceed the envelope's target; the final clamp explicitly counts affected samples.

The effective ceiling is the greatest representable float32 value no greater than the requested ceiling. This prevents float32 rounding from exceeding a nonrepresentable requested ceiling such as 0.4 or 0.98. It is a **sample** bound, not a true-peak/inter-sample bound. The clamp can create distortion; no hearing benefit or subjective enhancement is claimed.

## Stream contract

A successful configuration resets state. An invalid configuration leaves it untouched. Each call accepts 1–4,096 samples. The processor checks the full block before mutating state or output; nonfinite/out-of-range samples and total-frame overflow reject atomically. One run is bounded to 1,920,000 frames. The core owns no heap buffers, locks, I/O or threads. The browser adapter allocates/copies arrays and intentionally yields; it is not an AudioWorklet or real-time streaming engine.

Snapshots have a version marker, the exact nine configuration values, four filter-state values, the envelope, and counters/metrics. A restore requires matching configuration and finite bounded state. These are numerical continuation records within a trusted single-owner process, not signed checkpoints or a general persistence API. Random block partitioning and a fresh processor restored after sample 173 reproduce the same output and final metrics. Native callers must respect buffer sizes and the documented non-overlap rule; exact input/output in-place processing is supported.

## Charts and audio

The waveform covers the complete source and processed record using min/max buckets, with a common ±1 scale. The gain strip shows the greatest compressor reduction within each display bucket; makeup is excluded and the chart clips its display at 36 dB reduction.

The spectrogram uses a 512-sample periodic Hann window, 128-sample hop and complete windows only. At 16 kHz this is 31.25 Hz bin spacing and 8 ms between frame centers. The first center is 16 ms; edge regions without a full window remain unmeasured. No zero padding, detrending or resampling is applied. One-sided amplitude is `|FFT(xw)| / (N × 0.5)`, doubled for interior bins but not DC or Nyquist. Values use `20 log10(amplitude)` relative to full-scale amplitude one, with a −180 dB numerical floor and −90 to 0 dB display range. This is amplitude, **not PSD**. Coherent-gain correction does not remove leakage or scalloping.

PCM16 exports use round-half-away from zero and signed endpoint clamping. No normalization, fades or playback gain are baked into exports. Optional browser listening applies a separate −12 dB gain, only after an explicit button press. It stops when the source/parameters change, when the page is hidden, or when Stop is pressed. There is no microphone capture or automatic playback.

## Evidence boundaries

The independent verifier uses SciPy SOS filtering and a separately written Python envelope recurrence. Twelve cases cover four licensed recordings and three presets, comparing 1,575,840 sample positions. Six complete-record partition checks compare blocks of 1, 257 and 4,096 against 128 for both native and WASM engines. Stored numerical tolerances are 2e−7 per sample/gain and 2e−9 for summary metrics; the retained local run observed zero float32 discrepancy.

Generated tones and impulse fixtures are separate from real speech provenance. Five tone-response checks compare settled demodulated amplitude against the reported filter transfer function; those coefficients are independently checked against the cookbook recurrence. Native timings measure only the process call with `steady_clock`, excluding the shorter terminal block. Scheduler noise, host caches and platform libraries affect these measurements. The native C++ new/new[] guard covers those allocation operators, not every possible allocation inside system libraries. Nothing here establishes physical-device power, formal deadlines, listening quality or clinical safety.
