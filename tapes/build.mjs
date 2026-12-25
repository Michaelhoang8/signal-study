// Pack the page, the four voices and the C++ core into one file that opens anywhere. node tapes/build.mjs
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TAPES } from "./tape.js";

const at = (name) => new URL(name, import.meta.url),
  text = (name) => readFileSync(at(name), "utf8"),
  packed = (name) => readFileSync(at(name)).toString("base64");

export function page() {
  const code = [text("../web/dsp.js"), text("tape.js"), text("page/page.js")].join("\n").replace(/^export /gm, "");
  const parts = {
    "@@SHOW@@": packed("page/Shrikhand.woff2"),
    "@@TEXT@@": packed("page/Outfit.woff2"),
    "@@SOUNDS@@": JSON.stringify(Object.fromEntries(TAPES.map((t) => [t.id, packed(`../media/source/${t.id}.flac`)]))),
    "@@WASM@@": packed("../web/dsp.wasm"),
    "@@CODE@@": code,
  };
  return Object.entries(parts).reduce((out, [key, value]) => out.replace(key, () => value), text("page/source.html"));
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) writeFileSync(at("index.html"), page());
