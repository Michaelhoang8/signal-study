const $ = (id) => document.getElementById(id),
  bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
  LOW = 40,
  HIGH = 8000,
  HATS = ["#c4441c", "#146b6b", "#ec7a1c", "#4a2410"],
  KNIVES = [
    ["low", "Low cut", "Cuts everything below"],
    [0, "Knife 1", "Cuts one thin line"],
    [1, "Knife 2", "Cuts one thin line"],
    [2, "Knife 3", "Cuts one thin line"],
  ];
const wasm = bytes(CORE).buffer,
  tapes = [];
let now = 0,
  sets = TAPES.map(() => ({ low: 0, cuts: [0, 0, 0] })),
  saved = TAPES.map(() => false),
  fixed,
  got,
  ticket = 0,
  player,
  playing = null,
  began = 0,
  holding = null;

const hz = (v) => (v ? `${Math.round(v).toLocaleString("en-US")} Hz` : "Off"),
  up = (v, h) => h * (1 - Math.log(v / LOW) / Math.log(HIGH / LOW)),
  down = (y, h) => LOW * (HIGH / LOW) ** (1 - y / h);
// Each slider runs from "off" at 0, then 20 to 2,000 Hz, closer together at the bottom.
const toHz = (s) => (s < 1 ? 0 : 20 * 100 ** ((s - 1) / 999)),
  toSlide = (v) => (v ? 1 + (999 * Math.log(v / 20)) / Math.log(100) : 0);

function cassette(tape, i) {
  const c = HATS[i];
  return `<svg viewBox="0 0 300 190" aria-hidden="true"><rect width="300" height="190" rx="13" fill="#2b1509"/><rect x="16" y="14" width="268" height="124" rx="6" fill="#fff3d6"/><rect x="16" y="60" width="268" height="60" fill="${c}"/><rect x="16" y="70" width="268" height="7" fill="#fff3d6" opacity=".55"/><rect x="16" y="103" width="268" height="7" fill="#fff3d6" opacity=".55"/><rect x="82" y="66" width="136" height="48" rx="24" fill="#2b1509"/>${[108, 192].map((x) => `<g class="reel" data-x="${x}"><circle cx="${x}" cy="90" r="17" fill="#fff3d6"/>${[0, 60, 120].map((a) => `<rect x="${x - 2.5}" y="74" width="5" height="32" fill="#2b1509" transform="rotate(${a} ${x} 90)"/>`).join("")}<circle cx="${x}" cy="90" r="7" fill="#2b1509"/></g>`).join("")}<text x="29" y="46" font-family="Show" font-size="26" fill="#4a2410">${tape.name}</text>${saved[i] ? `<g transform="rotate(-9 240 38)"><rect x="196" y="22" width="86" height="32" rx="5" fill="#146b6b"/><text x="239" y="45" text-anchor="middle" font-family="Text" font-weight="800" font-size="20" fill="#fff">Saved</text></g>` : ""}<path d="M62 190l12-36h152l12 36z" fill="#4a2f1f"/><circle cx="100" cy="174" r="6" fill="#120802"/><circle cx="200" cy="174" r="6" fill="#120802"/></svg>`;
}
function shelf() {
  $("shelf").innerHTML = TAPES.map((t, i) => `<button data-i="${i}" aria-pressed="${i === now}" aria-label="${t.name}${saved[i] ? ", saved" : ""}">${cassette(t, i)}</button>`).join("");
  for (const b of $("shelf").children) b.onclick = () => ((now = +b.dataset.i), stop(), show(), $("shelf").children[now].focus({ preventScroll: true }));
}

const value = (k) => (k === "low" ? sets[now].low : sets[now].cuts[k]);
function put(k, v, snap = false) {
  v = v && Math.max(20, Math.min(2000, v));
  if (snap && k !== "low" && v) {
    const near = tapes[now].lines.find((line) => Math.abs(Math.log(line / v)) < 0.045);
    if (near) v = near;
  }
  if (k === "low") sets[now].low = Math.round(v);
  else sets[now].cuts[k] = Math.round(v * 2) / 2;
}
function build() {
  $("tools").innerHTML =
    KNIVES.map(([k, name, does], i) => {
      return `<div class="tool" data-k="${k}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#dfc797"/>${Array.from({ length: 11 }, (_, j) => `<path d="M60 7v8" stroke="#4a2410" stroke-width="3" transform="rotate(${-135 + j * 27} 60 60)"/>`).join("")}<circle cx="60" cy="60" r="40" fill="${HATS[i]}"/><circle cx="60" cy="60" r="30" fill="#fff3d6" opacity=".18"/><path class="mark" d="M60 24v20" stroke="#fff" stroke-width="7" stroke-linecap="round"/></svg><b>${name}</b><span>${does}</span><input type="range" min="0" max="1000" step="1" aria-label="${name}"><output></output><div class="fine"><button aria-label="${name}: a little lower">−</button><button aria-label="${name}: a little higher">+</button></div></div>`;
    }).join("") + `<div class="needles" id="needles"></div>`;
  for (const box of $("tools").querySelectorAll(".tool")) {
    const k = box.dataset.k === "low" ? "low" : +box.dataset.k,
      [less, more] = box.querySelectorAll("button");
    box.querySelector("input").oninput = (e) => (put(k, toHz(+e.target.value), true), fix());
    less.onclick = () => (put(k, value(k) <= 20 ? 0 : value(k) - Math.max(1, value(k) * 0.004)), fix());
    more.onclick = () => (put(k, value(k) ? value(k) + Math.max(1, value(k) * 0.004) : 20), fix());
  }
}
function needle(name, v, goal, id) {
  const a = -44 + v * 88,
    rad = ((-44 + goal * 88) * Math.PI) / 180;
  return `<svg viewBox="0 0 240 112" role="img" aria-label="${name}: ${Math.floor(v * 100)} percent"><rect width="240" height="112" rx="9" fill="#4a2410"/><path d="M43 78A110 110 0 0 1 197 78" fill="none" stroke="#fff3d6" stroke-width="5"/><path d="M${120 + 110 * Math.sin(rad)} ${157 - 110 * Math.cos(rad)}A110 110 0 0 1 197 78" fill="none" stroke="#38b6a4" stroke-width="13"/><path d="M120 157V38" stroke="#ff9a3d" stroke-width="5" transform="rotate(${a} 120 157)"/><rect y="86" width="240" height="26" fill="#4a2410"/><text x="14" y="104" font-family="Text" font-weight="700" font-size="17" fill="#fff3d6">${name}</text><text x="226" y="104" text-anchor="end" font-family="Text" font-weight="800" font-size="18" fill="#fff3d6">${Math.floor(v * 100)}%</text></svg>`;
}
async function fix() {
  const mineNow = ++ticket,
    tape = tapes[now],
    set = sets[now],
    was = playing;
  controls();
  const [sound, result] = [await clean(tape.bad, set, wasm, createProcessor), await score(tape.voice, tape.noise, set, wasm, createProcessor)];
  if (mineNow !== ticket) return;
  fixed = sound;
  got = result;
  tape.after = picture(sound);
  if (got.saved && !saved[now]) (saved[now] = true), shelf();
  if (was === "mine") play("mine", player.currentTime - began);
  controls();
}
function controls() {
  const set = sets[now],
    tape = TAPES[now];
  for (const box of $("tools").querySelectorAll(".tool")) {
    const k = box.dataset.k === "low" ? "low" : +box.dataset.k,
      s = toSlide(value(k));
    if (document.activeElement !== box.querySelector("input") || Math.abs(toHz(+box.querySelector("input").value) - value(k)) > 1) box.querySelector("input").value = s;
    box.querySelector("output").textContent = hz(value(k));
    box.querySelector(".mark").setAttribute("transform", `rotate(${-135 + (s / 1000) * 270} 60 60)`);
  }
  if (got) {
    $("needles").innerHTML = needle("Noise gone", got.gone, SAVED.gone) + needle("Voice kept", got.kept, SAVED.kept);
    const idle = !set.low && !set.cuts.some(Boolean);
    $("word").innerHTML = got.saved
      ? `“${tape.words}”`
      : idle
        ? "What are they saying?<small>Get both needles into the green to find out.</small>"
        : tape.hiss
          ? "This one won’t come clean.<small>A hiss is at every pitch, so whatever cuts it cuts the voice too. Knowing when to stop is part of the job.</small>"
          : got.kept < SAVED.kept
            ? "Too much. The voice is going too.<small>Cut less, or move a knife away from the voice.</small>"
            : got.gone < 0.5
              ? "The noise is still there.<small>Look for a straight line that never stops.</small>"
              : "Closer. There’s still some left.<small>Is there another line, or a glow along the bottom?</small>";
  }
  for (const id of ["bad", "mine"]) $(id).setAttribute("aria-pressed", playing === id);
  draw();
}

/* The picture: how loud each pitch is over time, on a scale where every octave is the same height. */
const PAPER = [[74, 36, 16], [120, 52, 18], [196, 68, 28], [236, 122, 28], [250, 190, 70], [255, 243, 214]];
function picture(samples) {
  const size = 2048,
    wide = 420,
    high = 200,
    sheet = document.createElement("canvas"),
    rows = Array.from({ length: high }, (_, y) => (down(y + 0.5, high) * size) / RATE);
  sheet.width = wide;
  sheet.height = high;
  const pen = sheet.getContext("2d"),
    image = pen.createImageData(wide, high);
  for (let x = 0; x < wide; x++) {
    const loud = loudness(samples, Math.floor((x / (wide - 1)) * (samples.length - size)), size);
    for (let y = 0; y < high; y++) {
      const top = rows[Math.max(0, y - 1)],
        low = rows[Math.min(high - 1, y + 1)];
      let v = 0;
      for (let k = Math.max(1, Math.floor(low)); k <= Math.min(size / 2 - 1, Math.ceil(top)); k++) v = Math.max(v, loud[k]);
      const t = Math.max(0, Math.min(0.999, (20 * Math.log10(v + 1e-9) + 74) / 60)) * (PAPER.length - 1),
        i = Math.floor(t),
        f = t - i,
        at = (y * wide + x) * 4;
      for (let c = 0; c < 3; c++) image.data[at + c] = PAPER[i][c] + (PAPER[i + 1][c] - PAPER[i][c]) * f;
      image.data[at + 3] = 255;
    }
  }
  pen.putImageData(image, 0, 0);
  return sheet;
}
function draw() {
  const canvas = $("picture"),
    dpr = Math.min(2, devicePixelRatio || 1),
    w = canvas.clientWidth,
    h = canvas.clientHeight,
    tape = tapes[now];
  if (!tape) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) (canvas.width = Math.round(w * dpr)), (canvas.height = Math.round(h * dpr));
  const pen = canvas.getContext("2d");
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.drawImage(playing === "bad" ? tape.before : (tape.after ?? tape.before), 0, 0, w, h);
  pen.font = "650 15px Text";
  const label = (text, x, y, back, ink = "#fff") => {
    const wide = pen.measureText(text).width + 14;
    pen.fillStyle = back;
    pen.fillRect(x, y - 12, wide, 24);
    pen.fillStyle = ink;
    pen.fillText(text, x + 7, y + 5);
    return wide;
  };
  for (const v of [100, 500, 2000]) label(`${v.toLocaleString("en-US")} Hz`, 0, up(v, h), "#4a2410cc", "#fff3d6");
  const set = sets[now];
  if (set.low) {
    const y = up(Math.max(LOW, set.low), h);
    pen.fillStyle = "#4a2410aa";
    pen.fillRect(0, y, w, h - y);
    pen.fillStyle = HATS[0];
    pen.fillRect(0, y - 2, w, 4);
    label("Low cut", w - 78, Math.min(h - 14, y), HATS[0]);
  }
  set.cuts.forEach((v, i) => {
    if (!v) return;
    const y = up(Math.max(LOW, v), h);
    pen.fillStyle = "#fff";
    pen.fillRect(0, y - 2.5, w, 5);
    pen.fillStyle = HATS[i + 1];
    pen.fillRect(0, y - 1.5, w, 3);
    label(`Knife ${i + 1}`, w - 160 - i * 4, y, HATS[i + 1]);
  });
  if (playing) {
    const x = ((player.currentTime - began) / (tape.bad.length / RATE)) * w;
    pen.fillStyle = "#fff";
    pen.fillRect(x - 1.5, 0, 3, h);
  }
  canvas.setAttribute("aria-label", `Sound picture of ${TAPES[now].name.toLowerCase()}. Steady lines at ${tape.lines.length ? tape.lines.map((v) => hz(v)).join(", ") : "no pitch"}.`);
}
$("picture").onpointerdown = (e) => {
  const h = $("picture").clientHeight,
    y = e.clientY - $("picture").getBoundingClientRect().top,
    all = ["low", 0, 1, 2],
    near = all.filter((k) => value(k)).sort((a, b) => Math.abs(up(value(a), h) - y) - Math.abs(up(value(b), h) - y))[0];
  holding = near !== undefined && Math.abs(up(value(near), h) - y) < 24 ? near : (all.find((k) => k !== "low" && !value(k)) ?? near);
  $("picture").setPointerCapture(e.pointerId);
  $("picture").onpointermove(e);
};
$("picture").onpointermove = (e) => {
  if (holding === null) return;
  put(holding, down(e.clientY - $("picture").getBoundingClientRect().top, $("picture").clientHeight), true);
  fix();
};
$("picture").onpointerup = $("picture").onpointercancel = () => (holding = null);

let node = null;
function stop() {
  node?.stop();
  node = null;
  playing = null;
}
async function play(which, from = 0) {
  stop();
  player ??= new AudioContext();
  await player.resume();
  const sound = which === "bad" ? tapes[now].bad : fixed,
    buffer = player.createBuffer(1, sound.length, RATE),
    volume = player.createGain();
  buffer.copyToChannel(sound, 0);
  volume.gain.value = which === "bad" ? 0.4 : 0.9;
  const mine = (node = player.createBufferSource());
  mine.buffer = buffer;
  mine.connect(volume).connect(player.destination);
  mine.start(0, from);
  mine.onended = () => node === mine && (stop(), controls());
  playing = which;
  began = player.currentTime - from;
  controls();
  spin();
}
function spin() {
  if (!playing) return;
  const a = (player.currentTime - began) * 150;
  for (const reel of $("shelf").children[now].querySelectorAll(".reel")) reel.setAttribute("transform", `rotate(${-a} ${reel.dataset.x} 90)`);
  draw();
  requestAnimationFrame(spin);
}
$("bad").onclick = () => play("bad");
$("mine").onclick = () => play("mine");
$("stop").onclick = () => (stop(), controls());

function show() {
  shelf();
  $("name").textContent = TAPES[now].name;
  $("trouble").textContent = TAPES[now].trouble;
  got = null;
  $("word").textContent = "";
  fix();
}
addEventListener("resize", draw);
(async () => {
  const reader = new OfflineAudioContext(1, 1, RATE);
  for (const tape of TAPES) {
    const voice = quieter((await reader.decodeAudioData(bytes(SOUNDS[tape.id]).buffer)).getChannelData(0)),
      bad = noise(tape, voice.length),
      both = mix(voice, bad);
    tapes.push({ voice, noise: bad, bad: both, lines: steady(both), before: picture(both) });
    if (tapes.length === 1) await document.fonts.ready, build(), show();
  }
  document.body.dataset.ready = "yes";
})();
