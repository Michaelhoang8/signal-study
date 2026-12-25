"""CI-only actual Chromium regression/capture; local UI review uses a browser."""

import hashlib
import json
import subprocess
import sys
import time
import urllib.request
import wave
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "runtime/browser"
URL = "http://127.0.0.1:8878"


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    server = subprocess.Popen(
        [sys.executable, "run.py", "--port", "8878"],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    errors, checks = [], []
    try:
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("Preview exited early.")
            try:
                with urllib.request.urlopen(URL, timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Preview did not start.")
        with sync_playwright() as api:
            browser = api.chromium.launch()
            context = browser.new_context(
                viewport={"width": 1440, "height": 1000},
                record_video_dir=str(OUTPUT / "video"),
                record_video_size={"width": 1440, "height": 1000},
            )
            page = context.new_page()
            page.set_default_timeout(20000)
            page.on("pageerror", lambda error: errors.append(str(error)))

            def verify_plot_layout():
                rectangles = page.evaluate("""() => {
                    const box = selector => {
                        const r = document.querySelector(selector).getBoundingClientRect();
                        return {top:r.top, bottom:r.bottom, height:r.height};
                    };
                    return {track:box('.spectrogram-wrap'), canvas:box('#spectrogram'),
                        cursor:box('.cursor-row'), gain:box('.gain-wrap')};
                }""")
                assert rectangles["canvas"]["height"] > 0, rectangles
                assert rectangles["canvas"]["bottom"] <= rectangles["track"]["bottom"] + 1, rectangles
                assert rectangles["canvas"]["bottom"] <= rectangles["cursor"]["top"], rectangles
                assert rectangles["cursor"]["bottom"] <= rectangles["gain"]["top"], rectangles

            page.goto(URL)
            expect(page.locator("body")).to_have_attribute("data-state", "complete")
            expect(page.locator("#take-id")).to_contain_text("We passed around Atlanta")
            expect(page.locator("#status")).to_contain_text("140,320 samples done")
            expect(page.locator("#clamped")).to_have_text("0")
            verify_plot_layout()
            checks.append("spectrogram_does_not_overlap_time_cursor_or_gain")
            assert "Text" in page.locator("body").evaluate(
                "node => getComputedStyle(node).fontFamily"
            )
            assert (
                page.locator("body").evaluate(
                    "node => getComputedStyle(node).colorScheme"
                )
                == "light"
            )
            page.screenshot(path=str(OUTPUT / "workbench.png"), full_page=True)
            checks.append(
                "actual_licensed_audio_processed_by_compiled_core_custom_font"
            )

            page.locator("[data-spectrum=input]").click()
            expect(page.locator("[data-spectrum=input]")).to_have_attribute(
                "aria-pressed", "true"
            )
            page.locator("#cursor").press("Home")
            for _ in range(3):
                page.locator("#cursor").press("ArrowRight")
            expect(page.locator("#cursor-value")).to_contain_text("0.026")
            expect(page.locator("#spectrum-value")).to_contain_text("Hz")
            checks.append("actual_input_spectrum_and_frame_cursor")

            with page.expect_download() as event:
                page.locator("#download-input").click()
            input_path = OUTPUT / "input.wav"
            event.value.save_as(input_path)
            with page.expect_download() as event:
                page.locator("#download-output").click()
            output_path = OUTPUT / "output.wav"
            event.value.save_as(output_path)
            with page.expect_download() as event:
                page.locator("#download-report").click()
            report_path = OUTPUT / "report.json"
            event.value.save_as(report_path)
            report = json.loads(report_path.read_text())
            assert (
                hashlib.sha256(input_path.read_bytes()).hexdigest()
                == report["source_sha256"]
            )
            assert (
                hashlib.sha256(output_path.read_bytes()).hexdigest()
                == report["output_wav_sha256"]
            )
            assert report["metrics"]["frames"] == 140320
            with wave.open(str(output_path)) as stream:
                assert (
                    stream.getnchannels(),
                    stream.getsampwidth(),
                    stream.getframerate(),
                    stream.getnframes(),
                ) == (1, 2, 16000, 140320)
            checks.append(
                "actual_input_output_and_report_downloads_hash_and_pcm_shape_match"
            )

            page.locator("[name=makeup_db]").fill("18")
            expect(page.locator("#download-output")).to_be_disabled()
            expect(page.locator("#listen-output")).to_be_disabled()
            page.locator("[name=ratio]").fill("1")
            page.locator("[name=threshold_db]").fill("0")
            page.locator("[name=ceiling]").fill("0.4")
            page.locator("#run").click()
            expect(page.locator("body")).to_have_attribute("data-state", "complete")
            assert int(page.locator("#clamped").inner_text().replace(",", "")) > 0
            page.screenshot(path=str(OUTPUT / "sample-clamp.png"), full_page=True)
            checks.append(
                "parameter_edits_invalidate_output_then_actual_clamp_count_is_positive"
            )

            page.locator("[name=block]").select_option("1")
            page.locator("#run").click()
            expect(page.locator("#cancel")).to_be_enabled()
            page.locator("#cancel").click()
            expect(page.locator("body")).to_have_attribute("data-state", "cancelled")
            expect(page.locator("#download-report")).to_be_disabled()
            expect(page.locator("#download-output")).to_be_disabled()
            page.wait_for_timeout(200)
            expect(page.locator("body")).to_have_attribute("data-state", "cancelled")
            page.screenshot(path=str(OUTPUT / "cancelled.png"), full_page=True)
            checks.append("real_worker_cancel_cannot_publish_or_export_stale_output")

            page.locator("#reset").click()
            page.locator("#run").click()
            expect(page.locator("body")).to_have_attribute("data-state", "complete")
            page.locator("#show-evidence").click()
            expect(page.locator("#qualification")).to_contain_text("1,575,840")
            page.screenshot(path=str(OUTPUT / "qualification.png"), full_page=True)
            page.locator("#close-evidence").click()
            checks.append("reset_and_reprocess_recover_and_show_actual_qualification")

            page.locator("#takes button").nth(1).click()
            page.locator("#takes button").nth(3).click()
            expect(page.locator("#take-id")).to_contain_text("But with full ravishment")
            expect(page.locator("body")).to_have_attribute("data-state", "complete")
            expect(page.locator("#status")).to_contain_text("134,960 samples done")
            checks.append("newest_source_selection_owns_result")

            for width in [390, 768, 1440]:
                page.set_viewport_size({"width": width, "height": 900})
                dimension = page.evaluate(
                    "({viewport:innerWidth,document:document.documentElement.scrollWidth})"
                )
                assert dimension["document"] <= dimension["viewport"], (
                    width,
                    dimension,
                )
                checks.append(f"{width}px_no_document_overflow")
                verify_plot_layout()
                checks.append(f"{width}px_spectrogram_track_contains_canvas")
                if width == 390:
                    page.screenshot(path=str(OUTPUT / "mobile.png"), full_page=True)
            page.goto(URL + "/legacy")
            assert "Text" in page.locator("body").evaluate(
                "node => getComputedStyle(node).fontFamily"
            )
            assert (
                page.locator("body").evaluate(
                    "node => getComputedStyle(node).colorScheme"
                )
                == "light"
            )
            checks.append("first_version_still_opens")
            page.goto(URL + "/tapes/")
            expect(page.locator("body")).to_have_attribute("data-ready", "yes")
            slider = page.get_by_label("Knife 1", exact=True)
            slider.fill("896")
            expect(page.locator("#word")).to_contain_text("Perhaps the profession")
            page.screenshot(path=str(OUTPUT / "tapes.png"), full_page=True)
            checks.append("a_ruined_tape_can_be_saved")
            assert not errors, errors
            context.close()
            browser.close()
        result = {
            "verified_at": datetime.now(timezone.utc).isoformat(),
            "passed": True,
            "checks": checks,
            "page_errors": errors,
            "scope": "Actual Chromium execution and viewport emulation; no microphone or automatic audio playback; real PCM/report downloads. Not physical-device or subjective listening verification.",
        }
        (OUTPUT / "results.json").write_text(
            json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n"
        )
        print(json.dumps(result, indent=2))
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
