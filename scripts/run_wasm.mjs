import fs from 'node:fs';
import { createProcessor, defaults, decodeWav, metrics } from '../web/dsp.js';

const [input, output, gains, report, blockText = '128', configText] = process.argv.slice(2);
if (!input || !output || !gains || !report)
  throw Error('Use input.wav output.f32 gains.f32 report.json [block] [configuration JSON].');
const block = Number(blockText);
if (!Number.isInteger(block) || block < 1 || block > 4096) throw Error('Invalid block size.');
const wav = fs.readFileSync(input);
const audio = decodeWav(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength));
const config = configText ? JSON.parse(configText) : { ...defaults, rate: audio.rate };
if (config.rate !== audio.rate) throw Error('Sample rate mismatch.');
const processor = await createProcessor(
  fs.readFileSync(new URL('../web/dsp.wasm', import.meta.url)),
  config,
);
const samples = new Float32Array(audio.samples.length),
  reductions = new Float32Array(samples.length);
for (let offset = 0; offset < samples.length; offset += block) {
  const result = processor.process(
    audio.samples.subarray(offset, Math.min(offset + block, samples.length)),
  );
  samples.set(result.output, offset);
  reductions.set(result.gains, offset);
}
fs.writeFileSync(output, new Uint8Array(samples.buffer));
fs.writeFileSync(gains, new Uint8Array(reductions.buffer));
fs.writeFileSync(
  report,
  JSON.stringify(
    {
      ...metrics(processor.snapshot()),
      rate: audio.rate,
      block,
      wasm_imports: 0,
      memory_bytes: processor.api.memory.buffer.byteLength,
    },
    null,
    2,
  ) + '\n',
);
