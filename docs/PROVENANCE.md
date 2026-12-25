# Sources and licenses

The source audio is four complete utterances from [Mini LibriSpeech, OpenSLR31](https://www.openslr.org/31/), explicitly licensed CC BY 4.0. It is a regression-testing subset of [LibriSpeech](https://www.openslr.org/12/), prepared by Vassil Panayotov with assistance from Daniel Povey from LibriVox audiobook readings. Associated paper: Panayotov, Chen, Povey and Khudanpur, ICASSP 2015. Source speaker/utterance IDs identify corpus records; no voice identity inference is performed.

The official `dev-clean-2.tar.gz` archive was downloaded on 2026-11-29. Its 126,046,265 bytes match publisher MD5 `6d7ab67ac6a1d2c993d050e16d61080d`; retained SHA-256 is `176ec501490eced2d6c1f89f4f0ddc7dfe799e649e5322f8ba49fe3ff50c8012`. It is cached outside this repository and not committed. The extraction script requires that SHA before reading named members, and never extracts arbitrary archive paths.

Selection took the first complete 6–15 second utterance encountered for each of four distinct source speaker IDs in archive order. Original FLAC bytes and each selected transcript line are committed under `media/source`. Decoded WAVs retain every sample, channel and sample rate. There is no cropping, normalization, resampling or added noise. [Machine-readable provenance](../media/provenance.json) retains archive member names, exact transformations and source/PCM/WAV hashes. Processed examples are explicitly derived audio with their configuration/core/source/output hashes in [their manifest](../media/processed/manifest.json), under the same CC BY attribution.

Original project code is MIT licensed. The committed WASM contains linked WASI SDK34 libc/libm and LLVM runtime code. The exact pinned SDK asset SHA-256 values are in `scripts/fetch_toolchain.py`; the build record identifies compiler versions and flags. [Third-party notices](../third_party/sources.json) preserve upstream licenses at the SDK's pinned wasi-libc commit `2e6fb9d8ee0cdf9e431fbcabe8af3115de000a13` and LLVM commit `895aa2c896ada719451be2e3673c83da8ddf1141`. Native executables and SDK archives are ignored build artifacts.

Shrikhand and Outfit come from [Fontsource](https://fontsource.org) under the SIL Open Font License. Their licences are beside them in `tapes/page/`.

Generated tones/impulse are labeled verification fixtures and are never described as publisher recordings. Native timing is measured host evidence, not a production-device benchmark.
