"""Extract four complete licensed utterances from the checksum-pinned archive."""

import argparse
import hashlib
import json
import subprocess
import tarfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE_SHA = "176ec501490eced2d6c1f89f4f0ddc7dfe799e649e5322f8ba49fe3ff50c8012"
IDS = ["5694-64038-0002", "3000-15664-0002", "7850-286674-0000", "84-121550-0000"]


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prepare(archive):
    assert (
        sha(archive) == ARCHIVE_SHA
    ), "Archive differs from pinned publisher download."
    raw = ROOT / "media/source"
    raw.mkdir(parents=True, exist_ok=True)
    entries = []
    with tarfile.open(archive, "r:gz") as tar:
        for identifier in IDS:
            speaker, chapter, _ = identifier.split("-")
            prefix = f"LibriSpeech/dev-clean-2/{speaker}/{chapter}/"
            original = prefix + identifier + ".flac"
            transcript = prefix + f"{speaker}-{chapter}.trans.txt"
            flac = raw / (identifier + ".flac")
            flac.write_bytes(tar.extractfile(original).read())
            lines = tar.extractfile(transcript).read().decode("utf-8").splitlines()
            line = next(line for line in lines if line.startswith(identifier + " "))
            (raw / (identifier + ".txt")).write_text(
                line + "\n", encoding="utf-8", newline="\n"
            )
            output = ROOT / "media" / (identifier + ".wav")
            command = [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(flac),
                "-map_metadata",
                "-1",
                "-c:a",
                "pcm_s16le",
                "-fflags",
                "+bitexact",
                "-flags:a",
                "+bitexact",
                str(output),
            ]
            subprocess.run(command, check=True)
            with wave.open(str(output)) as audio:
                assert (
                    audio.getnchannels(),
                    audio.getsampwidth(),
                    audio.getframerate(),
                ) == (1, 2, 16000)
                frames = audio.getnframes()
                pcm = audio.readframes(frames)
            entries.append(
                {
                    "id": identifier,
                    "archive_member": original,
                    "transcript_member": transcript,
                    "transcript": line.split(" ", 1)[1],
                    "source_flac": flac.relative_to(ROOT).as_posix(),
                    "source_sha256": sha(flac),
                    "wav": output.relative_to(ROOT).as_posix(),
                    "wav_sha256": sha(output),
                    "pcm_sha256": hashlib.sha256(pcm).hexdigest(),
                    "frames": frames,
                    "sample_rate": 16000,
                    "duration_seconds": frames / 16000,
                    "transformation": "Lossless FLAC decode to mono PCM16 WAV; complete utterance, no cropping, normalization, resampling or added noise.",
                    "command": [part.replace(str(ROOT), "<repo>") for part in command],
                }
            )
    report = {
        "publisher": "https://www.openslr.org/31/",
        "parent_corpus": "https://www.openslr.org/12/",
        "archive_url": "https://openslr.trmal.net/resources/31/dev-clean-2.tar.gz",
        "archive_bytes": archive.stat().st_size,
        "archive_sha256": ARCHIVE_SHA,
        "publisher_md5": "6d7ab67ac6a1d2c993d050e16d61080d",
        "retrieved_on": "2026-11-29",
        "license": "CC BY 4.0",
        "attribution": "LibriSpeech, prepared by Vassil Panayotov with assistance from Daniel Povey; read-audiobook source from LibriVox. Paper: Panayotov, Chen, Povey and Khudanpur, ICASSP 2015. Mini LibriSpeech is the OpenSLR regression-testing subset.",
        "selection": "First complete 6–15 second utterance encountered for each of four different corpus speaker IDs in archive order. IDs are source provenance, not a voice-identity classification task.",
        "takes": entries,
    }
    (ROOT / "media/provenance.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(
        json.dumps(
            {"takes": len(entries), "frames": sum(e["frames"] for e in entries)},
            indent=2,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    prepare(parser.parse_args().archive)
