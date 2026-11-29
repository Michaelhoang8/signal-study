# Conversational walkthrough

“I built a streaming DSP core in C++ and compiled that same implementation for a native command-line tool and a browser workbench. I used real licensed speech, then checked the processed samples against an independent SciPy/Python calculation. The interface shows the full waveform, a time-frequency view and the actual gain reduction, so I can inspect what each processing setting changes.”

1. Show the first complete 8.77-second source utterance and its publisher/hash record. It is real read speech; the generated tones used for verification are separate fixtures.
2. Compare input/output spectrograms and waveform peaks. Explain that the high-pass/notch filters and compressor have specific mathematical effects, not a general “AI enhancement” claim.
3. Change ratio/makeup/ceiling. Before a new run, the prior output is invalidated. A high-makeup, low-ceiling run visibly counts clamped samples; clipping is a distortion tradeoff, not a hidden improvement.
4. Choose one-sample blocks and cancel. Explain how the worker is terminated and older results cannot become downloadable after a newer edit.
5. Open Qualification and show the independent report: 12 real-audio cases, 1,575,840 sample positions and exact complete-record block partition checks. Show native timing separately from browser time.

**What makes the implementation streaming?** Filter memories, compressor envelope and counters persist between bounded calls. Changing the partition should not change the signal. A reset starts a new stream; a validated snapshot resumes the same configuration.

**Did you implement real-time audio on hardware?** No. The native core is allocation-free in its own processing source and has measured host call times. The browser intentionally allocates/copies and yields. I did not test a hearing device, low-power target, deadline scheduler or clinical benefit.

**How is the compressor defined?** A smoothed peak envelope with separate attack/release time constants, a hard-knee ratio above a linear threshold, makeup gain and an explicitly counted sample clamp. It is not RMS loudness measurement or true-peak limiting.

**Why do input/output and native/browser agree?** Both execution environments compile the same C++ state machine. The independent oracle uses a different filter implementation and separately written envelope recurrence. I also check source hashes, buffer bounds, invalid-block atomicity and a configuration-edit race across asynchronous compilation.

**What are the spectrogram units?** One-sided amplitude in dBFS using a periodic Hann window and coherent-gain correction. It is not power density. DC/Nyquist are not doubled, and complete windows have explicit center times.

**How does this relate to the role?** The Sonova posting emphasizes C/C++ DSP implementation, verification and tooling, which the project demonstrates locally. MATLAB/Simulink, ultra-low-power deployment and hearing-device validation remain outside its scope.

Describe the work you have personally reviewed and can explain, including assistance and limitations. Do not present this as employer work or claim to have recorded the original audiobook voices.
