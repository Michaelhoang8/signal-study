import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createProcessor, defaults, decodeWav, encodeWav, metrics } from '../web/dsp.js';
import { spectrogram, minMaxBuckets } from '../web/analysis.js';

const wasm = fs.readFileSync(new URL('../web/dsp.wasm', import.meta.url));
const toBuffer = (bytes) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const makeSignal = (count = 4096) =>
  Float32Array.from(
    { length: count },
    (_, i) => 0.6 * Math.sin(i * 0.13) + 0.35 * Math.sin(i * 0.024),
  );

test('WASM has no host imports and refuses linear memory growth', async () => {
  const module = await WebAssembly.compile(wasm);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const processor = await createProcessor(wasm);
  assert.equal(processor.api.memory.buffer.byteLength, 262144);
  assert.throws(() => processor.api.memory.grow(1), RangeError);
  const config = { ...defaults };
  const pending = createProcessor(wasm, config);
  config.ratio = 12;
  const original = await pending;
  assert.equal(
    original.snapshot()[5],
    4,
    'Async compilation must preserve invocation-time configuration.',
  );
});

test('WASM block partitioning and snapshot restore preserve every output sample', async () => {
  const input = makeSignal();
  const whole = await createProcessor(wasm),
    split = await createProcessor(wasm);
  const expected = whole.process(input),
    output = new Float32Array(input.length),
    gains = new Float32Array(input.length);
  let at = 0,
    random = 31;
  while (at < input.length) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const count = Math.min(input.length - at, 1 + (random % 257));
    const actual = split.process(input.subarray(at, at + count));
    output.set(actual.output, at);
    gains.set(actual.gains, at);
    at += count;
  }
  assert.deepEqual(output, expected.output);
  assert.deepEqual(gains, expected.gains);
  assert.deepEqual(split.snapshot(), whole.snapshot());
  split.reset();
  const head = split.process(input.subarray(0, 173));
  const saved = split.snapshot(),
    fresh = await createProcessor(wasm);
  fresh.restore(saved);
  const tail = fresh.process(input.subarray(173));
  assert.deepEqual(Float32Array.from([...head.output, ...tail.output]), expected.output);
  assert.deepEqual(fresh.snapshot(), whole.snapshot());
});

test('bad samples, configuration and state reject atomically, with strict numeric types', async () => {
  for (const config of [
    { ...defaults, ratio: true },
    { ...defaults, rate: '16000' },
    { ...defaults, extra: 1 },
    { ...defaults, attack_ms: 0 },
  ])
    await assert.rejects(createProcessor(wasm, config), /configuration/);
  const processor = await createProcessor(wasm);
  processor.process(makeSignal(173));
  const saved = processor.snapshot();
  for (const input of [
    new Float32Array(),
    new Float32Array(4097),
    Float32Array.of(0, Infinity),
    Float32Array.of(0, NaN),
    Float32Array.of(1.01),
  ]) {
    assert.throws(() => processor.process(input));
    assert.deepEqual(processor.snapshot(), saved);
  }
  for (const index of [0, 1, 10, 15, 21]) {
    const invalid = saved.slice();
    invalid[index] = Infinity;
    assert.throws(() => processor.restore(invalid));
    assert.deepEqual(processor.snapshot(), saved);
  }
});

test('ceiling is respected after float32 rounding and gain/clamp counters agree', async () => {
  const processor = await createProcessor(wasm, {
    ...defaults,
    highpass: 0,
    notch: 0,
    threshold_db: 0,
    ratio: 1,
    makeup_db: 18,
    ceiling: 0.4,
  });
  const processed = processor.process(
    Float32Array.from({ length: 1000 }, (_, i) => (i % 2 ? 1 : -1)),
  );
  assert.ok(processed.output.every((value) => Math.abs(value) <= 0.4));
  assert.ok(processed.gains.every((value) => value === 1));
  assert.equal(metrics(processor.snapshot()).clamped, 1000);
});

test('licensed PCM sources match manifest hashes and WAV exports preserve input samples', () => {
  const provenance = JSON.parse(
    fs.readFileSync(new URL('../media/provenance.json', import.meta.url)),
  );
  for (const take of provenance.takes) {
    const bytes = fs.readFileSync(new URL('../' + take.wav, import.meta.url));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), take.wav_sha256);
    const decoded = decodeWav(toBuffer(bytes));
    assert.equal(decoded.rate, 16000);
    assert.equal(decoded.samples.length, take.frames);
    assert.deepEqual(decodeWav(encodeWav(decoded.samples, decoded.rate)).samples, decoded.samples);
  }
  const values = Float32Array.of(-1, -0.5, -0.5 / 32768, 0.5 / 32768, 0.5, 1);
  assert.deepEqual(
    [...decodeWav(encodeWav(values, 16000)).samples],
    [-1, -0.5, -1 / 32768, 1 / 32768, 0.5, 32767 / 32768],
  );
});

test('WAV parsing rejects inconsistent envelope, format, data bounds and trailing fragments', () => {
  const good = encodeWav(Float32Array.of(0, 0.25), 16000);
  for (const mutate of [
    (view) => view.setUint32(4, 1, true),
    (view) => view.setUint16(22, 2, true),
    (view) => view.setUint16(34, 32, true),
    (view) => view.setUint32(28, 1, true),
    (view) => view.setUint32(40, 0xffffffff, true),
  ]) {
    const copy = good.slice(0);
    mutate(new DataView(copy));
    assert.throws(() => decodeWav(copy));
  }
  assert.throws(() => decodeWav(good.slice(0, -1)));
  assert.throws(() => encodeWav(Float32Array.of(Infinity), 16000));
});

test('Hann spectrogram preserves bin-centered amplitude including DC and Nyquist conventions', () => {
  const sine = Float32Array.from(
    { length: 1024 },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 16000),
  );
  const spectrum = spectrogram(sine, 16000);
  assert.equal(spectrum.frames, 5);
  assert.equal(spectrum.bins, 257);
  assert.equal(spectrum.firstCenterSeconds, 0.016);
  for (let frame = 0; frame < 5; frame++)
    assert.ok(Math.abs(spectrum.values[frame * 257 + 32] - 20 * Math.log10(0.5)) < 2e-6);
  const dc = spectrogram(new Float32Array(512).fill(0.25), 16000);
  const nyquist = spectrogram(
    Float32Array.from({ length: 512 }, (_, i) => (i % 2 ? -0.25 : 0.25)),
    16000,
  );
  assert.ok(Math.abs(dc.values[0] - 20 * Math.log10(0.25)) < 2e-6);
  assert.ok(Math.abs(nyquist.values[256] - 20 * Math.log10(0.25)) < 2e-6);
  assert.equal(spectrogram(new Float32Array(600), 16000).frames, 1);
  assert.throws(() => spectrogram(new Float32Array(511), 16000));
});

test('waveform min/max buckets conserve extrema across uneven bucket boundaries', () => {
  const input = Float32Array.of(0, -0.2, 0.9, -1, 0.1, 0.4, 0.8);
  const actual = minMaxBuckets(input, 3);
  assert.deepEqual([...actual.lows], [input[1], input[3], input[4]]);
  assert.deepEqual([...actual.highs], [input[0], input[2], input[6]]);
});
