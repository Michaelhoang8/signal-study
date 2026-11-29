import { createProcessor, metrics } from './dsp.js';
import { spectrogram } from './analysis.js';

self.onmessage = async ({ data }) => {
  try {
    const { samples, config, block, wasm } = data;
    if (!(samples instanceof Float32Array) || !Number.isInteger(block) || block < 1 || block > 4096)
      throw Error('Invalid worker input.');
    const processor = await createProcessor(wasm, config);
    const output = new Float32Array(samples.length),
      gains = new Float32Array(samples.length);
    const timings = [],
      started = performance.now();
    for (let offset = 0; offset < samples.length; offset += block) {
      const before = performance.now();
      const result = processor.process(
        samples.subarray(offset, Math.min(offset + block, samples.length)),
      );
      timings.push(performance.now() - before);
      output.set(result.output, offset);
      gains.set(result.gains, offset);
      if (offset % (block * 24) === 0) {
        self.postMessage({
          type: 'progress',
          fraction: (offset + result.output.length) / samples.length,
          stage: 'Processing',
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    const processMilliseconds = performance.now() - started;
    self.postMessage({ type: 'progress', fraction: 1, stage: 'Measuring spectra' });
    const inputSpectrum = spectrogram(samples, config.rate),
      outputSpectrum = spectrogram(output, config.rate);
    const sorted = [...timings].sort((a, b) => a - b);
    self.postMessage(
      {
        type: 'complete',
        output,
        gains,
        inputSpectrum,
        outputSpectrum,
        metrics: metrics(processor.snapshot()),
        timing: {
          processMilliseconds,
          calls: timings.length,
          medianMilliseconds: sorted[Math.floor(sorted.length / 2)],
          p99Milliseconds: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.99) - 1)],
        },
      },
      [output.buffer, gains.buffer, inputSpectrum.values.buffer, outputSpectrum.values.buffer],
    );
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
