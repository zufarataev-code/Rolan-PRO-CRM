#!/usr/bin/env python3
"""Full-page screenshots of the five project-page mockups. Preview only."""
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path("/opt/cursor/artifacts")
OUT.mkdir(parents=True, exist_ok=True)
PORT = 8765
OPTIONS = [
    "option-1-wizard",
    "option-2-tabs",
    "option-3-columns",
    "option-4-timeline",
    "option-5-dashboard",
]
VIEWS = [("desktop", 1440, 900), ("mobile", 390, 844)]


def wait_http(url, tries=40):
    for _ in range(tries):
        try:
            urllib.request.urlopen(url, timeout=1)
            return
        except Exception:
            time.sleep(0.15)
    raise SystemExit(f"no response from {url}")


def main():
    server = subprocess.Popen(
        ["python3", "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_http(f"http://127.0.0.1:{PORT}/docs/project-page-mockups/index.html")
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            for name in OPTIONS:
                for label, width, height in VIEWS:
                    page.set_viewport_size({"width": width, "height": height})
                    page.goto(
                        f"http://127.0.0.1:{PORT}/docs/project-page-mockups/{name}.html",
                        wait_until="networkidle",
                    )
                    page.wait_for_timeout(500)
                    dest = OUT / f"project_mockup_{name}_{label}_{width}.png"
                    page.screenshot(path=str(dest), full_page=True)
                    print(dest, dest.stat().st_size)
            browser.close()
    finally:
        server.terminate()


if __name__ == "__main__":
    main()
