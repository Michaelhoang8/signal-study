import fs from 'node:fs';
import crypto from 'node:crypto';
import { createProcessor, defaults, decodeWav, encodeWav, metrics } from '../web/dsp.js';

const root = new URL('../', import.meta.url);
const provenance = JSON.parse(fs.readFileSync(new URL('media/provenance.json', root)));
const wasm = fs.readFileSync(new URL('web/dsp.wasm', root));
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const files = [];
fs.mkdirSync(new URL('media/processed/', root), { recursive: true });
for (const take of provenance.takes) {
  const bytes = fs.readFileSync(new URL(take.wav, root));
  if (digest(bytes) !== take.wav_sha256) throw Error('Source checksum mismatch.');
  const input = decodeWav(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
  const processor = await createProcessor(wasm, defaults);
  const samples = new Float32Array(input.samples.length);
  for (let offset = 0; offset < samples.length; offset += 128) {
    const result = processor.process(
      input.samples.subarray(offset, Math.min(offset + 128, samples.length)),
    );
    samples.set(result.output, offset);
  }
  const audio = encodeWav(samples, input.rate),
    file = `media/processed/${take.id}.wav`;
  fs.writeFileSync(new URL(file, root), new Uint8Array(audio));
  files.push({
    file,
    source: take.wav,
    source_sha256: take.wav_sha256,
    sha256: digest(new Uint8Array(audio)),
    frames: samples.length,
    metrics: metrics(processor.snapshot()),
  });
}
fs.writeFileSync(
  new URL('media/processed/manifest.json', root),
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      wasm_sha256: digest(wasm),
      config: defaults,
      block: 128,
      license: 'CC BY 4.0, derived from credited LibriSpeech recordings',
      transformation:
        'Actual compiled C++ WebAssembly chain; PCM16 quantization. No normalization, playback gain, cropping or added noise.',
      files,
    },
    null,
    2,
  ) + '\n',
);
console.log(`Rendered ${files.length} actual processed WAV examples.`);
