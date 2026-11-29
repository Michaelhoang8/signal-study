import { fft } from '../core.js';

export function spectrogram(samples, rate, size = 512, hop = 128) {
  if (
    !(samples instanceof Float32Array) ||
    samples.length < size ||
    samples.length > 1920000 ||
    !Number.isInteger(rate) ||
    rate < 8000 ||
    rate > 96000 ||
    size !== 512 ||
    hop !== 128
  )
    throw Error('Unsupported bounded spectrogram parameters.');
  const frames = 1 + Math.floor((samples.length - size) / hop),
    bins = size / 2 + 1;
  const values = new Float32Array(frames * bins);
  const window = Float64Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  for (let frame = 0; frame < frames; frame++) {
    const segment = Float64Array.from(window, (weight, i) => samples[frame * hop + i] * weight);
    const transformed = fft(segment);
    for (let bin = 0; bin < bins; bin++) {
      const amplitude =
        (Math.hypot(transformed.real[bin], transformed.imaginary[bin]) / (size * 0.5)) *
        (bin === 0 || bin === bins - 1 ? 1 : 2);
      values[frame * bins + bin] = 20 * Math.log10(Math.max(amplitude, 1e-9));
    }
  }
  return { frames, bins, size, hop, rate, values, firstCenterSeconds: size / (2 * rate) };
}

export function minMaxBuckets(samples, buckets) {
  if (
    !(samples instanceof Float32Array) ||
    !samples.length ||
    !Number.isInteger(buckets) ||
    buckets < 1 ||
    buckets > 4000
  )
    throw Error('Invalid waveform bucket count.');
  const count = Math.min(samples.length, buckets),
    lows = new Float32Array(count),
    highs = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * samples.length) / count),
      end = Math.floor(((i + 1) * samples.length) / count);
    let low = samples[start],
      high = low;
    for (let j = start + 1; j < end; j++) {
      low = Math.min(low, samples[j]);
      high = Math.max(high, samples[j]);
    }
    lows[i] = low;
    highs[i] = high;
  }
  return { lows, highs };
}
