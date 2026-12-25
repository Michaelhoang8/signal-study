# Save the tapes

Four real voices, each buried under a noise. Listen, find the noise in the picture, and cut it out without losing the person.

![Dragging three knives onto the straight lines in a sound picture until the voice comes clean](docs/images/tapes.webp)

**Try it:** download [`tapes/index.html`](tapes/index.html) and open it. It’s one file, works offline, and plays sound when you press play.

A voice makes smudges that come and go. A whistle never stops, so it draws a straight line, and that gives it away. Three of the tapes can be saved. The fourth can’t, and working out why is part of it.

All the cutting is done by a small C++ program running inside the page.

## The full app

The same C++ program, with every setting. It cuts out low rumble and hum, evens out the loudness, and shows you the sound before and after.

![The audio app, showing the loudness and pitch of a recording before and after](docs/images/app.webp)

```sh
python run.py --port 8902
```

Open http://127.0.0.1:8902. You only need Python: the C++ part is already compiled for the browser (WebAssembly).

- **It’s checked sample by sample.** A separate Python program that shares no code with it worked out 1,575,840 samples again. Every one matched.
- **It works on live sound in small pieces.** Feed it 1 sample at a time or 4,096, and the result is exactly the same.
- **It’s small and closed.** It can only use 256 KB of memory, and it can’t call anything outside itself.
- **You can’t save an old result by mistake.** Change a setting and the last result is gone until you run it again.

<details>
<summary><b>Good to know</b></summary>

- The voices are real people reading books out loud. On the tapes page, the noise was added on purpose.
- “Noise gone” and “voice kept” are measured by running each one through your settings on its own. That’s only possible because we know what the clean tape sounded like.
- Matching numbers mean the maths is right. They don’t say whether it sounds nice.
- More: [how the filters work](docs/METHOD.md), [how it’s built](docs/ARCHITECTURE.md), [how to rebuild it](docs/RUNBOOK.md), [where the voices come from](docs/PROVENANCE.md). The first version, a pitch finder for made-up sounds, is at `/legacy`.

</details>

## Building and checking it

```sh
node --test
python -m unittest discover -s tests

python -m pip install -r requirements-verification.txt
python scripts/fetch_toolchain.py
python scripts/build.py
python scripts/verify_dsp.py
```

The first two need nothing installed. The rest downloads a pinned compiler, builds the C++ for your computer and for the browser, and does the sample-by-sample check.

## Credit

Voices: [Mini LibriSpeech](https://www.openslr.org/31/), prepared by Vassil Panayotov with Daniel Povey from [LibriVox](https://librivox.org) readings, [CC BY 4.0](media/CC-BY-4.0.txt).

Code: [MIT](LICENSE). Fonts: Shrikhand and Outfit, under the SIL Open Font License.
