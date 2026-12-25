import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { page } from '../tapes/build.mjs';
import { TAPES, clean, loudness, mix, noise, power, quieter, score, steady } from '../tapes/tape.js';
import { createProcessor, decodeWav } from '../web/dsp.js';

const file = (name) => {
  const b = readFileSync(new URL('../' + name, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const wasm = file('web/dsp.wasm');
const load = (tape) => {
  const voice = quieter(decodeWav(file(`media/${tape.id}.wav`)).samples),
    bad = noise(tape, voice.length);
  return { voice, bad, both: mix(voice, bad) };
};
const set = (low, ...cuts) => ({ low, cuts: [0, 1, 2].map((i) => cuts[i] ?? 0) });

test('the page finds every whistle and hum, and nothing else', () => {
  for (const tape of TAPES) {
    const found = steady(load(tape).both);
    assert.equal(found.length, tape.tones.length, tape.name);
    tape.tones.forEach(([hz], i) => assert.ok(Math.abs(found[i] - hz) < 0.5, `${tape.name}: ${found[i]}`));
  }
});

test('three tapes can be saved', async () => {
  for (const [i, settings] of [[0, set(0, 1240)], [1, set(100, 60)], [2, set(0, 60, 617, 1735)]]) {
    const { voice, bad } = load(TAPES[i]),
      start = await score(voice, bad, set(0), wasm, createProcessor),
      end = await score(voice, bad, settings, wasm, createProcessor);
    assert.equal(start.saved, false);
    assert.ok(end.saved, `${TAPES[i].name} ${JSON.stringify(end)}`);
  }
});

test('the hum needs both tools', async () => {
  const { voice, bad } = load(TAPES[1]);
  for (const low of [0, 60, 80, 100, 120, 160, 220]) assert.equal((await score(voice, bad, set(low), wasm, createProcessor)).saved, false, `low cut at ${low}`);
  assert.equal((await score(voice, bad, set(0, 60), wasm, createProcessor)).saved, false);
});

test('the hiss gets nowhere near saved, wherever you cut', async () => {
  const { voice, bad } = load(TAPES[3]);
  let best = 0;
  for (const low of [0, 60, 100, 160, 250, 400, 700, 1200, 2000])
    for (const cuts of [[0], [300, 600, 1200], [500, 1000, 1900]]) {
      const got = await score(voice, bad, set(low, ...cuts), wasm, createProcessor);
      if (got.kept >= 0.9) best = Math.max(best, got.gone);
    }
  assert.ok(best < 0.1, `best ${best}`);
});

test('a narrow cut matches the textbook formula', async () => {
  // Away from the cut, a notch with Q 20 lets through |f0^2 - f^2| / sqrt((f0^2 - f^2)^2 + (f f0 / Q)^2), on a warped scale.
  const warp = (hz) => Math.tan((Math.PI * hz) / 16000);
  for (const hz of [900, 980, 1000, 1010, 1100]) {
    const tone = Float32Array.from({ length: 32000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / 16000)),
      out = await clean(tone, set(0, 1000), wasm, createProcessor),
      real = Math.sqrt(power(out.subarray(16000)) / power(tone.subarray(16000))),
      a = warp(1000),
      b = warp(hz),
      expected = Math.abs(a * a - b * b) / Math.hypot(a * a - b * b, (a * b) / 20);
    assert.ok(Math.abs(real - expected) < 0.002, `${hz}: ${real} ${expected}`);
  }
});

test('loudness puts a tone at its own height', () => {
  const tone = Float32Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 1000 * i) / 16000)),
    all = loudness(tone, 0, 2048);
  assert.equal(all.indexOf(Math.max(...all)), 128);
  assert.ok(Math.abs(all[128] - 0.3) < 0.001);
});

test('the committed page is current', () => {
  assert.equal(readFileSync(new URL('../tapes/index.html', import.meta.url), 'utf8'), page());
});
