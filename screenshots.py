# -*- coding: utf-8 -*-
"""Take the screenshots of every page in Korean and Chinese (1440x900, 2x) and check them for errors.

Usage:  .venv/Scripts/python screenshots.py [beginning of a file name ...]                     local version, starts the server if needed
        .venv/Scripts/python screenshots.py --url https://user.github.io/repository/      public web version; also phone width (390 px)
needs: pip install playwright. Uses the installed Edge on Windows, Chrome elsewhere. Every shot opens in a fresh private context.
Exit code 1 if a page logs a console error, a request fails, the page overflows, or it contains text of the other language.
"""
import asyncio, re, subprocess, sys, time, urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent
ARGS = sys.argv[1:]
PUBLIC = ARGS[ARGS.index("--url") + 1].rstrip("/") + "/" if "--url" in ARGS else None      # static version in docs/, no server
if PUBLIC: del ARGS[ARGS.index("--url"):ARGS.index("--url") + 2]
BASE = "http://127.0.0.1:8000"
PAGE = PUBLIC or BASE + "/static/index.html"
JS = """const $=s=>document.querySelector(s), set=(s,v)=>{const e=$(s);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},
 until=async f=>{for(let i=0;i<1500;i++){if(f())return;await new Promise(r=>setTimeout(r,100))} throw new Error('timeout: '+f)}, sleep=ms=>new Promise(r=>setTimeout(r,ms));"""
SOLVE = "$('#solve-run').click(); await until(()=>$('#p-solve').dataset.solved);"
RUN20 = "$('#run20').click(); await until(()=>$('#groups20').dataset.done==='1');"
# (file name, page hash, actions, options)
SHOTS = [
    ("01-overview", "overview", "", {}),
    ("02-solve-before", "solve", "", {}),
    ("03-solve-after-strict", "solve", SOLVE, {}),
    ("04-solve-after-nearest", "solve", "[...document.querySelectorAll('[data-v=nearest]')][0].click();" + SOLVE, {}),
    ("05-map-playing", "map?src=case&rule=strict&step=ref4&t=690", "set('#speed','10'); $('#play').click(); await until(()=>$('#clock').textContent>='12:05');", {"tiles": True}),
    ("06-map-robot", "map?src=case&rule=strict&step=ref4&t=600&robot=12", "", {"tiles": True}),
    ("07-map-split-order", "map?src=group&group=15&arm=split&t=640", "set('#pick-split','138');", {"tiles": True}),
    ("08-map-van-filter", "map?src=group&group=15&arm=split&t=640", "for(const i of [1,2,3,5,6]){document.querySelectorAll('input[type=checkbox]')[i].click(); await sleep(50)}", {"tiles": True}),
    ("09-phases", "phases", "", {}),
    ("10-exact", "exact", "", {}),
    ("11-split-table14", "split", "", {"tiles": True}),
    ("12-split-recomputed", "split?group=13", "$('#pair-run').click(); await until(()=>$('#pair').dataset.live==='strict-13'); $('#pair').scrollIntoView(); scrollBy(0,-60);", {"tiles": True}),
    ("13-sync-timeline", "sync", "", {}),
    ("14-sync-fixed-vs-gather", "sync", "set('#pol-a','fixed'); set('#sy-group','13');", {}),
    ("15-sync-20groups-done", "sync", RUN20, {}),
    ("16-sync-20groups-table", "sync", RUN20 + "$('#groups20 [data-v=table]').click();", {"full": True}),
    ("17-sync-changed-settings", "sync", "set('#cv','20'); set('#w4','3');" + RUN20, {}),
    ("18-verify-passed", "verify", "$('#verify-run').click(); await until(()=>$('#p-verify').dataset.verified); if($('#p-verify').dataset.verified!=='1') throw new Error('verification failed');", {}),
    ("19-verify-limits", "verify", "scrollTo(0,1e6);", {}),
    ("20-solve-saved-result", "solve", SOLVE, {"offline": True}),
]
if PUBLIC:                                                          # nothing is solved on the public page: stored answers are loaded instead
    SHOTS = [s for s in SHOTS if not s[0].startswith(("12", "20"))] + [
        ("12-split-nearest", "split?group=13", "$('#p-split [data-v=nearest]').click(); await until(()=>$('#pair').dataset.live==='nearest-13'); $('#pair').scrollIntoView(); scrollBy(0,-60);", {"tiles": True}),
        ("20-solve-other-set", "solve", "set('#sizes','6'); set('#seed','1');" + SOLVE, {})]
    PHONE = [(f"{i}-{name}", page, action, {"phone": True, "full": True, "tiles": page in ("map", "split")}) for i, (name, page, action) in enumerate([
        ("overview", "overview", ""), ("solve", "solve", SOLVE), ("map", "map", "$('#play').click(); await sleep(2500); $('#play').click();"), ("phases", "phases", ""), ("exact", "exact", ""),
        ("split", "split", "await until(()=>$('#pair').dataset.live);"), ("sync", "sync", RUN20), ("verify", "verify", SHOTS[[s[0][:2] for s in SHOTS].index("18")][2])], 1)]


def up():
    try:
        return urllib.request.urlopen(BASE + "/api/health", timeout=2).status == 200
    except OSError:
        return False


async def shoot(browser, gate, lang, name, page_hash, action, opt, problems):
    async with gate:
        phone = opt.get("phone"); width = 390 if phone else 1440
        ctx = await browser.new_context(viewport={"width": width, "height": 844 if phone else 900}, device_scale_factor=2, is_mobile=bool(phone), has_touch=bool(phone))
        await ctx.add_init_script(f"localStorage.setItem('lang','{lang}')")
        if opt.get("offline"): await ctx.route("**/api/**", lambda r: r.abort())
        page = await ctx.new_page(); bad = lambda text: problems.append(f"{lang}/{name}: {text}")
        page.on("console", lambda m: m.type in ("error", "warning") and not opt.get("offline") and bad(m.text[:200])); page.on("pageerror", lambda e: bad(str(e)[:200]))
        page.on("response", lambda r: r.status >= 400 and bad(f"{r.status} {r.url}")); page.on("requestfailed", lambda r: not opt.get("offline") and "tile.openstreetmap" not in r.url and bad(f"failed: {r.url}"))
        try:
            await page.goto(f"{PAGE}#{page_hash}")
            await page.wait_for_function("document.getElementById('page').dataset.ready", timeout=30000)
            if action: await page.evaluate("async()=>{" + JS + action + "}")
            if opt.get("tiles"):
                try: await page.wait_for_function("[...document.querySelectorAll('img.leaflet-tile')].length>0 && [...document.querySelectorAll('img.leaflet-tile')].every(i=>i.classList.contains('leaflet-tile-loaded'))", timeout=15000)
                except Exception: print(f"{lang}/{name}: some map tiles did not load")
            if opt.get("full"): await page.set_viewport_size({"width": width, "height": await page.evaluate("document.documentElement.scrollHeight")})
            await page.wait_for_timeout(400)
            text = await page.inner_text("#page") + await page.inner_text("#nav")
            text += " ".join(await page.evaluate("[...document.querySelectorAll('#page svg text')].map(e=>e.textContent)"))
            other = re.findall(r"[\uac00-\ud7a3]{2,}", text) if lang == "zh" else re.findall(r"[\u4e00-\u9fff]{2,}", text)
            if other: bad(f"text of the other language: {other[:5]}")
            if re.search(r"undefined|NaN|\bAI\b|Claude", text): bad("undefined, NaN or a forbidden word on the page")
            wide = await page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
            if wide > 0: bad(f"page is {wide}px too wide")
            out = await page.evaluate("[...document.querySelectorAll('.box table,.box svg,.box select,.box button')].filter(e=>e.offsetParent&&!e.closest('.scroll,.leaflet-container')&&e.getBoundingClientRect().right>e.closest('.box').getBoundingClientRect().right-6).map(e=>e.closest('.box').innerText.slice(0,24))")
            if out and not phone: bad(f"content sticks out of its box: {out}")
            f = ROOT / "screenshots" / (f"phone-{lang}" if phone else lang) / f"{name}.png"; f.parent.mkdir(parents=True, exist_ok=True); await page.screenshot(path=f)
        except Exception as e:
            bad(f"{type(e).__name__}: {str(e)[:300]}")
        await ctx.close()


async def main():
    only, server, problems = ARGS, None, []
    if not PUBLIC and not up():
        server = subprocess.Popen([sys.executable, str(ROOT / "server/run.py"), "--no-browser"])
        for _ in range(60):
            if up(): break
            time.sleep(0.5)
    try:
        async with async_playwright() as p:
            browser, gate = await p.chromium.launch(channel="msedge" if sys.platform == "win32" else "chrome"), asyncio.Semaphore(4)
            jobs = [(lang, *s) for lang in ("ko", "zh") for s in SHOTS + (PHONE if PUBLIC else []) if not only or s[0].startswith(tuple(only))]
            await asyncio.gather(*[shoot(browser, gate, *j, problems) for j in jobs]); await browser.close()
    finally:
        if server: server.terminate()
    print(f"{len(jobs)} screenshots in {ROOT / 'screenshots'}"); print("\n".join(problems) if problems else "No problems found."); return bool(problems)

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
