// Ruining a recording, and measuring how well it was fixed.

export const RATE = 16000;
export const TAPES = [
  { id: "3000-15664-0002", name: "The whistle", trouble: "Something in the room was whistling the whole time.", tones: [[1240, 0.24]], rumble: 0, hiss: 0, words: "Perhaps the profession of doing good may be full, but everybody should be kind at least to himself." },
  { id: "5694-64038-0002", name: "The hum", trouble: "The recorder was plugged in badly, and trucks went by outside.", tones: [[60, 0.26]], rumble: 0.24, hiss: 0, words: "We passed around Atlanta, crossed the Chattahoochee, and traveled back over the same route on which we had made the arduous campaign under Joe Johnston." },
  { id: "7850-286674-0000", name: "The mess", trouble: "Two whistles and a hum, all at once.", tones: [[60, 0.16], [617, 0.13], [1735, 0.17]], rumble: 0, hiss: 0, words: "A person would think that after a family had lived so long in a place, all the neighbors would be fond of them. Yet it is not so." },
  { id: "84-121550-0000", name: "The hiss", trouble: "The tape itself is worn out, and it hisses at every pitch.", tones: [], rumble: 0, hiss: 0.075, words: "But with full ravishment the hours of prime, singing, received they in the midst of leaves, that ever bore a burden to their rhymes." },
];
export const VOICE = 0.55; // the voice is turned down a little to leave room for the noise
export const NOTHING = { low: 0, cuts: [0, 0, 0] };
export const SAVED = { gone: 0.95, kept: 0.9 };

/** The noise laid over a tape. Made the same way every time. */
export function noise(tape, length) {
  const out = new Float32Array(length);
  let seed = 20260101,
    slow = 0,
    slower = 0;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648) - 1;
  for (let i = 0; i < length; i++) {
    let v = 0;
    for (const [hz, loud] of tape.tones) v += loud * Math.sin((2 * Math.PI * hz * i) / RATE);
    if (tape.hiss) v += tape.hiss * random();
    if (tape.rumble) {
      slow += 0.012 * (random() - slow);
      slower += 0.012 * (slow - slower);
      v += tape.rumble * 11 * slower;
    }
    out[i] = v;
  }
  return out;
}

export const quieter = (voice) => voice.map((v) => v * VOICE);
export const mix = (a, b) => a.map((v, i) => Math.max(-1, Math.min(1, v + b[i])));
export const power = (list) => list.reduce((sum, v) => sum + v * v, 0) / list.length;

const FLAT = { rate: RATE, threshold_db: 0, ratio: 1, attack_ms: 8, release_ms: 180, makeup_db: 0, ceiling: 1 };

/** Run a sound through the filters. The C++ core does one low cut and one narrow cut, so three narrow cuts take three trips. */
export async function clean(samples, set, wasm, createProcessor) {
  let sound = samples;
  for (let trip = 0; trip < 3; trip++) {
    const highpass = trip ? 0 : set.low,
      notch = set.cuts[trip];
    if (!highpass && !notch) continue;
    const box = await createProcessor(wasm, { ...FLAT, highpass, notch }),
      out = new Float32Array(sound.length);
    for (let i = 0; i < sound.length; i += 4096) out.set(box.process(sound.subarray(i, i + 4096)).output, i);
    sound = out;
  }
  return sound;
}

/** How much noise went away, and how much of the voice is still there. */
export async function score(voice, bad, set, wasm, createProcessor) {
  const [v, b] = await Promise.all([voice, bad].map((s) => clean(s, set, wasm, createProcessor)));
  const gone = Math.max(0, 1 - power(b) / power(bad)),
    kept = Math.min(1, power(v) / power(voice));
  return { gone, kept, saved: gone >= SAVED.gone && kept >= SAVED.kept };
}

/** How loud each pitch is in one short slice. Bin k is k * RATE / size Hz. */
export function loudness(samples, start, size) {
  const re = new Float64Array(size),
    im = new Float64Array(size);
  for (let i = 0, j = 0; i < size; i++) {
    re[j] = samples[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    let bit = size >> 1;
    while (j & bit) (j ^= bit), (bit >>= 1);
    j |= bit;
  }
  for (let span = 2; span <= size; span *= 2)
    for (let k = 0; k < span / 2; k++) {
      const c = Math.cos((-2 * Math.PI * k) / span),
        s = Math.sin((-2 * Math.PI * k) / span);
      for (let a = k; a < size; a += span) {
        const b = a + span / 2,
          x = re[b] * c - im[b] * s,
          y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  return re.slice(0, size / 2).map((v, k) => Math.hypot(v, im[k]) / (size / 4));
}

/** Steady notes on a tape: pitches much louder than their neighbours, averaged over the whole thing. */
export function steady(samples) {
  const size = 8192,
    total = new Float64Array(size / 2);
  for (let start = 0; start + size <= samples.length; start += size / 2) {
    const part = loudness(samples, start, size);
    for (let k = 0; k < size / 2; k++) total[k] += part[k];
  }
  const found = [];
  for (let k = 15; k < 1030; k++) {
    if (total[k] <= total[k - 1] || total[k] < total[k + 1]) continue;
    const near = [];
    for (let j = k - 14; j <= k + 14; j++) if (Math.abs(j - k) > 3 && j > 0) near.push(total[j]);
    near.sort((a, b) => a - b);
    if (total[k] < near[near.length >> 1] * 14) continue;
    const [a, b, c] = [total[k - 1], total[k], total[k + 1]].map(Math.log);
    found.push(((k + (a - c) / (2 * (a - 2 * b + c))) * RATE) / size);
  }
  return found;
}
