"""Run from the repository root with the existing admin dependencies and Playwright."""
import json
import os
from pathlib import Path
from subprocess import check_output

from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parent
modules = Path(os.environ.get("NODE_PATH", "apps/admin/node_modules")).resolve()
script = check_output([modules / "esbuild/bin/esbuild", base / "interactive.check.tsx",
                       "--bundle", "--platform=browser", "--jsx=automatic"], text=True)
view = json.loads(check_output(["node", "--input-type=module", "-e",
    "import {screen,sample} from './calendar.mts';console.log(JSON.stringify(screen(sample())))"],
    cwd=base, text=True))
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
    try:
        for width in (390, 1200):
            page = browser.new_page(viewport={"width": width, "height": 850}, offline=True)
            page.set_default_timeout(3000)
            page.set_content('<div id="root"></div>')
            page.add_script_tag(content=script)
            page.evaluate("data => window.showCalendar(data)", view)
            record = page.locator('a[href$="/record/r1"]')
            record.wait_for()
            assert page.locator('a[href$="/record/r2"],a[href$="/record/r3"]').count() == 0
            field = page.locator('input').first
            field.fill("unmatched")
            record.wait_for(state="detached")
            field.fill("s1")
            record.focus()
            page.keyboard.press("Enter")
            record.wait_for(state="detached")
            page.evaluate("window.showCalendar(null)")
            page.get_by_text("Calendar unavailable").wait_for()
            assert 's1' not in page.locator('body').inner_text()
            page.close()
            print("Offline native calendar passed at", width)
    finally:
        browser.close()
