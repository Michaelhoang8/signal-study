import { decodeWav, encodeWav, defaults, configOrder } from './dsp.js';
import { minMaxBuckets } from './analysis.js';

const $ = (id) => document.getElementById(id);
const form = $('settings');
let provenance,
  build,
  qualification,
  wasm,
  wasmHash,
  source = null,
  result = null;
let sourceRevision = 0,
  runRevision = 0,
  worker = null,
  audioContext = null,
  audioNode = null;
let playbackRevision = 0;
let spectrumMode = 'output',
  frequencyBin = 32,
  textures = {};
const urls = new Set();
const format = (value, places = 2) =>
  Number(value).toLocaleString(undefined, { maximumFractionDigits: places });
const db = (value) => `${(20 * Math.log10(Math.max(value, 1e-9))).toFixed(1)} dB`;
// The transcripts come in capitals.
const sentence = (text) => {
  const low = text.toLowerCase();
  return low[0].toUpperCase() + low.slice(1).replace(/\b(atlanta|chattahoochee|joe|johnston)\b/g, (word) => word[0].toUpperCase() + word.slice(1));
};
const firstWords = (take) => `“${sentence(take.transcript).split(' ').slice(0, 5).join(' ')}…”`;
const sha = async (bytes) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
async function fetchData(path, json = true) {
  const response = await fetch(path);
  if (!response.ok) throw Error(`Cannot load ${path}: HTTP ${response.status}`);
  return json ? response.json() : response.arrayBuffer();
}
function stopAudio() {
  playbackRevision++;
  if (audioNode) {
    audioNode.stop();
    audioNode.disconnect();
    audioNode = null;
  }
  $('stop-audio').disabled = true;
}
function invalidate(message) {
  runRevision++;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  stopAudio();
  result = null;
  textures = {};
  $('run').disabled = !source;
  $('cancel').disabled = true;
  $('listen-output').disabled = true;
  $('download-output').disabled = true;
  $('download-report').disabled = true;
  $('progress').value = 0;
  for (const id of ['output-rms', 'output-peak', 'clamped']) $(id).textContent = '—';
  $('status').textContent = message;
  $('machine-state').textContent = 'Settings changed';
  document.body.dataset.state = 'unprocessed';
  redraw();
}
function configuration() {
  return Object.fromEntries(
    configOrder.map((name) => [
      name,
      name === 'rate' ? source.audio.rate : Number(form.elements.namedItem(name).value),
    ]),
  );
}
async function chooseTake(take) {
  const ticket = ++sourceRevision;
  source = null;
  invalidate('Loading the recording.');
  $('listen-input').disabled = true;
  $('download-input').setAttribute('aria-disabled', 'true');
  for (const button of $('takes').children)
    button.setAttribute('aria-pressed', String(button.dataset.id === take.id));
  try {
    const bytes = await fetchData('/' + take.wav, false);
    const digest = await sha(bytes);
    if (ticket !== sourceRevision) return;
    if (digest !== take.wav_sha256)
      throw Error('Source WAV digest differs from the published manifest.');
    const audio = decodeWav(bytes);
    if (audio.rate !== take.sample_rate || audio.samples.length !== take.frames)
      throw Error('Source audio shape differs from manifest.');
    source = { take, audio, sha256: digest };
    $('take-id').textContent = firstWords(take);
    $('take-meta').textContent =
      `${take.duration_seconds.toFixed(1)} seconds, ${format(take.frames, 0)} samples`;
    $('transcript').textContent = `${sentence(take.transcript)}.`;
    $('source-hash').textContent = `File fingerprint: ${digest}`;
    $('download-input').href = '/' + take.wav;
    $('download-input').download = take.id + '-input.wav';
    $('download-input').setAttribute('aria-disabled', 'false');
    $('listen-input').disabled = false;
    $('run').disabled = false;
    $('time-axis').replaceChildren(
      ...Array.from({ length: 5 }, (_, i) =>
        element('span', `${((take.duration_seconds * i) / 4).toFixed(2)} s`),
      ),
    );
    let energy = 0;
    for (const sample of audio.samples) energy += sample * sample;
    $('input-rms').textContent = db(Math.sqrt(energy / audio.samples.length));
    $('cursor').value = 500;
    redraw();
    processAudio();
  } catch (error) {
    if (ticket === sourceRevision) invalidate(error.message);
  }
}
function processAudio() {
  if (!source || !form.reportValidity()) return;
  const config = configuration(),
    block = Number(form.elements.namedItem('block').value);
  invalidate('Working.');
  const ticket = runRevision;
  const selectedSource = source;
  worker = new Worker('/web/worker.js', { type: 'module' });
  const owned = worker;
  $('run').disabled = true;
  $('cancel').disabled = false;
  $('machine-state').textContent = 'Working';
  document.body.dataset.state = 'processing';
  owned.onmessage = async ({ data }) => {
    if (ticket !== runRevision || owned !== worker) return;
    if (data.type === 'progress') {
      $('progress').value = data.fraction;
      $('status').textContent = `${Math.round(data.fraction * 100)}%`;
      return;
    }
    if (data.type === 'error') {
      invalidate(data.message);
      return;
    }
    if (data.type !== 'complete') return;
    try {
      const wav = encodeWav(data.output, config.rate);
      const outputSha = await sha(wav);
      if (ticket !== runRevision || owned !== worker) return;
      owned.terminate();
      worker = null;
      result = { ...data, config, block, wav, outputSha, source: selectedSource.take };
      $('progress').value = 1;
      $('run').disabled = false;
      $('cancel').disabled = true;
      $('listen-output').disabled = false;
      $('download-output').disabled = false;
      $('download-report').disabled = false;
      $('output-rms').textContent = db(data.metrics.output_rms);
      $('output-peak').textContent = db(data.metrics.output_peak);
      $('clamped').textContent = format(data.metrics.clamped, 0);
      $('gain-summary').textContent =
        `At most ${(-20 * Math.log10(Math.max(data.metrics.minimum_gain, 1e-9))).toFixed(1)} dB`;
      $('status').textContent =
        `${format(data.metrics.frames, 0)} samples done in ${data.timing.processMilliseconds.toFixed(0)} thousandths of a second.`;
      $('machine-state').textContent = 'Done';
      document.body.dataset.state = 'complete';
      redraw();
    } catch (error) {
      if (ticket === runRevision) invalidate(error.message);
    }
  };
  owned.onerror = (event) => {
    if (ticket === runRevision && owned === worker) invalidate(event.message || 'Worker failed.');
  };
  owned.postMessage({ samples: selectedSource.audio.samples, config, block, wasm });
}

function canvas(id) {
  const node = $(id),
    rect = node.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  node.width = Math.max(1, Math.floor(rect.width * ratio));
  node.height = Math.max(1, Math.floor(rect.height * ratio));
  const context = node.getContext('2d');
  context.scale(ratio, ratio);
  return { context, width: rect.width, height: rect.height };
}
function background(context, width, height, horizontal = true) {
  context.fillStyle = '#4a2410';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#7a4a28';
  context.lineWidth = 0.6;
  for (let i = 0; i <= 8; i++) {
    const x = (width * i) / 8;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  if (horizontal)
    for (let i = 1; i < 4; i++) {
      const y = (height * i) / 4;
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
}
function cursorFraction() {
  return Number($('cursor').value) / 1000;
}
function cursorLine(context, width, height) {
  context.strokeStyle = '#ffffff';
  context.lineWidth = 1;
  context.setLineDash([3, 3]);
  context.beginPath();
  context.moveTo(cursorFraction() * width, 0);
  context.lineTo(cursorFraction() * width, height);
  context.stroke();
  context.setLineDash([]);
}
function drawWave() {
  const { context, width, height } = canvas('waveform');
  background(context, width, height);
  if (!source) return;
  for (const [samples, color] of [
    [source.audio.samples, '#38b6a4'],
    [result?.output, '#f59a3c'],
  ]) {
    if (!samples) continue;
    const buckets = minMaxBuckets(samples, Math.max(1, Math.min(4000, Math.floor(width))));
    context.strokeStyle = color;
    context.lineWidth = 1;
    context.beginPath();
    for (let i = 0; i < buckets.lows.length; i++) {
      const x = (i * width) / buckets.lows.length;
      context.moveTo(x, height * (0.5 - buckets.highs[i] * 0.45));
      context.lineTo(x, height * (0.5 - buckets.lows[i] * 0.45));
    }
    context.stroke();
  }
  cursorLine(context, width, height);
}
function color(value) {
  const palette = [
    [74, 36, 16],
    [96, 44, 17],
    [140, 56, 20],
    [196, 68, 28],
    [236, 122, 28],
    [250, 190, 70],
    [255, 243, 214],
  ];
  const normalized = Math.max(0, Math.min(1, (value + 90) / 90)) * (palette.length - 1);
  const left = Math.floor(normalized),
    right = Math.min(palette.length - 1, left + 1),
    ratio = normalized - left;
  return palette[left].map((channel, i) =>
    Math.round(channel * (1 - ratio) + palette[right][i] * ratio),
  );
}
function texture(spectrum) {
  const offscreen = document.createElement('canvas');
  offscreen.width = spectrum.frames;
  offscreen.height = spectrum.bins;
  const context = offscreen.getContext('2d'),
    pixels = context.createImageData(spectrum.frames, spectrum.bins);
  for (let frame = 0; frame < spectrum.frames; frame++)
    for (let bin = 0; bin < spectrum.bins; bin++) {
      const index = ((spectrum.bins - 1 - bin) * spectrum.frames + frame) * 4;
      pixels.data.set(color(spectrum.values[frame * spectrum.bins + bin]), index);
      pixels.data[index + 3] = 255;
    }
  context.putImageData(pixels, 0, 0);
  return offscreen;
}
function drawSpectrum() {
  const { context, width, height } = canvas('spectrogram');
  background(context, width, height, false);
  if (!result) {
    context.fillStyle = '#fff3d6';
    context.font = '14px Text';
    context.textAlign = 'center';
    context.fillText(
      worker ? 'Working…' : 'Run it to see the picture',
      width / 2,
      height / 2,
    );
    $('spectrum-value').textContent = '';
    return;
  }
  const spectrum = spectrumMode === 'input' ? result.inputSpectrum : result.outputSpectrum;
  if (!textures[spectrumMode]) textures[spectrumMode] = texture(spectrum);
  const left = ((spectrum.size - spectrum.hop) / 2 / source.audio.samples.length) * width;
  const span = ((spectrum.frames * spectrum.hop) / source.audio.samples.length) * width;
  context.imageSmoothingEnabled = false;
  context.drawImage(textures[spectrumMode], left, 0, span, height);
  cursorLine(context, width, height);
  const y = height * (1 - frequencyBin / (spectrum.bins - 1));
  context.strokeStyle = '#ffffff88';
  context.beginPath();
  context.moveTo(0, y);
  context.lineTo(width, y);
  context.stroke();
  const sample = cursorFraction() * (source.audio.samples.length - 1);
  const rawFrame = (sample - spectrum.size / 2) / spectrum.hop;
  if (rawFrame < -0.5 || rawFrame > spectrum.frames - 0.5) {
    $('spectrum-value').textContent = 'Too close to the edge to measure';
  } else {
    const frame = Math.max(0, Math.min(spectrum.frames - 1, Math.round(rawFrame)));
    const value = spectrum.values[frame * spectrum.bins + frequencyBin];
    $('spectrum-value').textContent =
      `${format((frequencyBin * spectrum.rate) / spectrum.size, 2)} Hz, ${value.toFixed(0)} dB`;
  }
}
function drawGain() {
  const { context, width, height } = canvas('gain');
  background(context, width, height);
  if (!result) return;
  const buckets = minMaxBuckets(result.gains, Math.max(1, Math.min(4000, Math.floor(width))));
  context.strokeStyle = '#fabe46';
  context.lineWidth = 1.5;
  context.beginPath();
  for (let i = 0; i < buckets.lows.length; i++) {
    const reduction = -20 * Math.log10(Math.max(buckets.lows[i], 1e-9));
    const x = (i * width) / buckets.lows.length,
      y = 4 + (Math.min(36, reduction) / 36) * (height - 8);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  cursorLine(context, width, height);
  context.fillStyle = '#fff3d6';
  context.font = '12px Text';
  context.fillText('0 dB', 6, 14);
  context.fillText('−36', 6, height - 6);
}
function redraw() {
  drawWave();
  drawSpectrum();
  drawGain();
  $('cursor-value').textContent = source
    ? `${((cursorFraction() * (source.audio.samples.length - 1)) / source.audio.rate).toFixed(3)} s`
    : '0.000 s';
}
async function listen(output) {
  const selected = source;
  const qualified = result;
  if (!selected || (output && !qualified)) return;
  stopAudio();
  const playbackTicket = playbackRevision;
  const revision = runRevision;
  try {
    audioContext ||= new AudioContext();
    await audioContext.resume();
    if (
      playbackTicket !== playbackRevision ||
      revision !== runRevision ||
      selected !== source ||
      (output && qualified !== result)
    )
      return;
    const samples = output ? qualified.output : selected.audio.samples;
    const buffer = audioContext.createBuffer(1, samples.length, selected.audio.rate);
    buffer.copyToChannel(samples, 0);
    const node = audioContext.createBufferSource(),
      volume = audioContext.createGain();
    node.buffer = buffer;
    volume.gain.value = Math.pow(10, -12 / 20);
    node.connect(volume).connect(audioContext.destination);
    audioNode = node;
    node.onended = () => {
      volume.disconnect();
      if (audioNode === node) {
        audioNode = null;
        $('stop-audio').disabled = true;
      }
    };
    node.start();
    $('stop-audio').disabled = false;
  } catch (error) {
    $('status').textContent = `It won’t play: ${error.message}`;
  }
}
function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  urls.add(url);
  const link = element('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    urls.delete(url);
  }, 30000);
}
function report() {
  if (!result) return null;
  return {
    format: 'signal-study/qualified-audio-v2',
    source: result.source.id,
    source_sha256: result.source.wav_sha256,
    wasm_sha256: wasmHash,
    output_wav_sha256: result.outputSha,
    config: result.config,
    block: result.block,
    metrics: result.metrics,
    browser_timing: result.timing,
    spectrum: {
      size: 512,
      hop: 128,
      window: 'periodic Hann',
      coherentGain: 0.5,
      units: 'one-sided amplitude dBFS, not PSD',
      boundary: 'Complete windows only; frame-center inspection, no padding.',
    },
    encoding:
      'Mono PCM16, round-half-away from zero, signed endpoint clamp. No output normalization or playback gain is baked into exported WAV.',
    limits:
      'No clinical, subjective quality, physical-device or real-time deadline claim. Browser timings include adapter overhead; total includes worker yields.',
  };
}
form.onsubmit = (event) => {
  event.preventDefault();
  processAudio();
};
form.oninput = () => invalidate('Settings changed. Run it again.');
$('reset').onclick = () => {
  form.reset();
  invalidate('Back to the usual settings. Run it again.');
};
$('cancel').onclick = () => {
  invalidate('Stopped.');
  document.body.dataset.state = 'cancelled';
};
$('cursor').oninput = redraw;
$('spectrogram').onclick = (event) => {
  const box = event.currentTarget.getBoundingClientRect();
  $('cursor').value = Math.max(
    0,
    Math.min(1000, Math.round(((event.clientX - box.left) / box.width) * 1000)),
  );
  frequencyBin = Math.max(
    0,
    Math.min(256, Math.round((1 - (event.clientY - box.top) / box.height) * 256)),
  );
  redraw();
};
document.querySelectorAll('[data-spectrum]').forEach((button) => {
  button.onclick = () => {
    spectrumMode = button.dataset.spectrum;
    document
      .querySelectorAll('[data-spectrum]')
      .forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    drawSpectrum();
  };
});
$('listen-input').onclick = () => listen(false);
$('listen-output').onclick = () => listen(true);
$('stop-audio').onclick = stopAudio;
$('download-output').onclick = () => {
  if (result) download(result.wav, result.source.id + '-processed.wav', 'audio/wav');
};
$('download-report').onclick = () => {
  if (result)
    download(
      JSON.stringify(report(), null, 2) + '\n',
      'signal-study-report.json',
      'application/json',
    );
};
$('close-evidence').onclick = () => $('evidence-dialog').close();
$('show-evidence').onclick = () => {
  const list = element('dl');
  for (const [key, value] of [
    ['Recordings and settings checked', qualification?.corpus_cases.length ?? '—'],
    ['Samples compared, one by one', format(qualification?.compared_samples ?? 0, 0)],
    ['Same result in different-sized pieces', qualification?.block_partition_checks.length ?? '—'],
    ['Memory it can use', '256 KB, never more'],
    [
      'One piece of sound lasts',
      result ? `${((result.block / result.config.rate) * 1000).toFixed(2)} ms` : '—',
    ],
    ['Usual time to work on it', result ? `${result.timing.medianMilliseconds.toFixed(4)} ms` : '—'],
    ['Slowest 1 in 100', result ? `${result.timing.p99Milliseconds.toFixed(4)} ms` : '—'],
  ])
    list.append(element('dt', key), element('dd', String(value)));
  $('qualification').replaceChildren(
    list,
    element(
      'p',
      'A separate program in Python, sharing no code with this one, worked out every sample again. Both gave the same answer.',
    ),
  );
  $('wasm-hash').textContent = `Program fingerprint: ${wasmHash ?? 'loading'}`;
  $('evidence-dialog').showModal();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopAudio();
});
window.addEventListener('pagehide', () => {
  stopAudio();
  worker?.terminate();
  for (const url of urls) URL.revokeObjectURL(url);
});
new ResizeObserver(redraw).observe($('waveform'));

try {
  [provenance, build, qualification, wasm] = await Promise.all([
    fetchData('/media/provenance.json'),
    fetchData('/evidence/build.json'),
    fetchData('/evidence/independent-reconciliation.json'),
    fetchData('/web/dsp.wasm', false),
  ]);
  wasmHash = await sha(wasm);
  if (wasmHash !== build.wasm_sha256) throw Error('WASM digest differs from its build record.');
  if (!qualification.passed || qualification.wasm_sha256 !== wasmHash)
    throw Error('Independent qualification does not match this WASM build.');
  $('takes').replaceChildren(
    ...provenance.takes.map((take) => {
      const button = element('button');
      button.dataset.id = take.id;
      button.append(
        element('strong', firstWords(take)),
        element(
          'span',
          `${take.duration_seconds.toFixed(1)} seconds`,
        ),
      );
      button.onclick = () => chooseTake(take);
      return button;
    }),
  );
  await chooseTake(provenance.takes[0]);
  await document.fonts.ready;
  redraw();
  document.body.dataset.ready = 'true';
} catch (error) {
  invalidate(error.message);
  document.body.dataset.ready = 'false';
}
