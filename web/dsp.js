export const configOrder = [
  'rate',
  'highpass',
  'notch',
  'threshold_db',
  'ratio',
  'attack_ms',
  'release_ms',
  'makeup_db',
  'ceiling',
];
export const defaults = Object.freeze({
  rate: 16000,
  highpass: 80,
  notch: 60,
  threshold_db: -24,
  ratio: 4,
  attack_ms: 8,
  release_ms: 180,
  makeup_db: 6,
  ceiling: 0.98,
});

export function decodeWav(buffer) {
  if (
    !(buffer instanceof ArrayBuffer) ||
    buffer.byteLength < 44 ||
    buffer.byteLength > 8 * 1024 * 1024
  )
    throw Error('WAV size outside bounds.');
  const view = new DataView(buffer);
  const text = (position, count) => String.fromCharCode(...new Uint8Array(buffer, position, count));
  if (
    text(0, 4) !== 'RIFF' ||
    text(8, 4) !== 'WAVE' ||
    view.getUint32(4, true) !== buffer.byteLength - 8
  )
    throw Error('Invalid RIFF envelope.');
  let rate = null,
    data = null;
  for (let offset = 12; offset < buffer.byteLength; ) {
    if (buffer.byteLength - offset < 8) throw Error('Truncated chunk header.');
    const size = view.getUint32(offset + 4, true),
      start = offset + 8;
    if (size + (size & 1) > buffer.byteLength - start) throw Error('Truncated chunk body/padding.');
    const type = text(offset, 4);
    if (type === 'fmt ') {
      if (
        rate !== null ||
        size !== 16 ||
        view.getUint16(start, true) !== 1 ||
        view.getUint16(start + 2, true) !== 1 ||
        view.getUint16(start + 12, true) !== 2 ||
        view.getUint16(start + 14, true) !== 16
      )
        throw Error('Require one mono PCM16 format chunk.');
      rate = view.getUint32(start + 4, true);
      if (rate < 8000 || rate > 96000 || view.getUint32(start + 8, true) !== rate * 2)
        throw Error('Invalid PCM sample rate/byte rate.');
    } else if (type === 'data') {
      if (data !== null || !size || size % 2 || size / 2 > 1920000)
        throw Error('Require one bounded nonempty PCM data chunk.');
      data = { start, size };
    }
    offset = start + size + (size & 1);
  }
  if (rate === null || data === null) throw Error('Missing PCM format/data.');
  const samples = new Float32Array(data.size / 2);
  for (let i = 0; i < samples.length; i++)
    samples[i] = view.getInt16(data.start + 2 * i, true) / 32768;
  return { rate, samples };
}

export function encodeWav(samples, rate) {
  if (
    !(samples instanceof Float32Array) ||
    !samples.length ||
    samples.length > 1920000 ||
    !Number.isInteger(rate) ||
    rate < 8000 ||
    rate > 96000
  )
    throw Error('Invalid WAV parameters.');
  const buffer = new ArrayBuffer(44 + samples.length * 2),
    view = new DataView(buffer);
  const text = (position, value) =>
    [...value].forEach((letter, i) => view.setUint8(position + i, letter.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i];
    if (!Number.isFinite(value) || Math.abs(value) > 1)
      throw Error('WAV sample outside unit interval.');
    const scaled = value * 32768;
    const rounded = Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5);
    view.setInt16(44 + 2 * i, Math.min(32767, Math.max(-32768, rounded)), true);
  }
  return buffer;
}

export async function createProcessor(bytes, config = defaults) {
  // Take ownership before the first async boundary; callers may edit their form
  // object while compilation is in flight.
  const selected = { ...config };
  if (
    Object.keys(selected).sort().join() !== [...configOrder].sort().join() ||
    configOrder.some((key) => typeof selected[key] !== 'number' || !Number.isFinite(selected[key]))
  )
    throw Error('Invalid DSP configuration.');
  const values = configOrder.map((key) => selected[key]);
  const module = await WebAssembly.compile(bytes);
  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected WASM host imports.');
  const instance = await WebAssembly.instantiate(module),
    api = instance.exports;
  if (api.memory.buffer.byteLength !== 262144) throw Error('Unexpected WASM memory size.');
  if (api.ss_configure(...values) !== 1) throw Error('Invalid DSP configuration.');
  const input = new Float32Array(api.memory.buffer, api.ss_input(), 4096);
  const output = new Float32Array(api.memory.buffer, api.ss_output(), 4096);
  const gains = new Float32Array(api.memory.buffer, api.ss_gain(), 4096);
  return {
    api,
    process(samples) {
      if (!(samples instanceof Float32Array) || !samples.length || samples.length > 4096)
        throw Error('Use 1–4096 float32 samples per block.');
      input.set(samples);
      if (api.ss_process(samples.length) !== 1)
        throw Error('DSP rejected the block without changing state.');
      return { output: output.slice(0, samples.length), gains: gains.slice(0, samples.length) };
    },
    snapshot() {
      return new Float64Array(api.memory.buffer, api.ss_snapshot(), 22).slice();
    },
    restore(values) {
      if (!(values instanceof Float64Array) || values.length !== 22)
        throw Error('Invalid snapshot shape.');
      new Float64Array(api.memory.buffer, api.ss_snapshot(), 22).set(values);
      if (api.ss_restore() !== 1) throw Error('Snapshot rejected without changing state.');
    },
    reset() {
      api.ss_reset();
    },
  };
}

export function metrics(snapshot) {
  const frames = snapshot[15];
  return {
    frames,
    clamped: snapshot[16],
    input_peak: snapshot[19],
    output_peak: snapshot[20],
    input_rms: frames ? Math.sqrt(snapshot[17] / frames) : 0,
    output_rms: frames ? Math.sqrt(snapshot[18] / frames) : 0,
    minimum_gain: snapshot[21],
  };
}
