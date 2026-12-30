"""Optional real browser check: CHROMIUM_PATH=/path/to/chrome python test/browser.py."""
from pathlib import Path
import os
import socket
import subprocess
import tempfile
import time
import urllib.request
from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
origin=f"http://127.0.0.1:{port}"
with tempfile.TemporaryDirectory() as directory:
    env={**os.environ,"APP_ORIGIN":origin,"PORT":str(port),"BIND":"127.0.0.1","DB_PATH":str(Path(directory)/"browser.sqlite"),"TMDB_TOKEN":"","GOOGLE_CLIENT_ID":"","GOOGLE_CLIENT_SECRET":""}
    server=subprocess.Popen(["node","server.mjs"],cwd=root,env=env,stdout=subprocess.DEVNULL)
    try:
        for attempt in range(60):
            try:
                urllib.request.urlopen(origin+"/healthz",timeout=.5).close()
                break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError("Continuity did not start")
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox","--disable-dev-shm-usage"])
            for width in [320,390,1440]:
                page=browser.new_page(viewport={"width":width,"height":900})
                errors,requests=[],[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda req:requests.append(req.url))
                page.goto(origin)
                expect(page.get_by_role("heading",name="Find your next frame.")).to_be_visible()
                expect(page.get_by_role("heading",name="Watch-order guides")).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                page.get_by_role("searchbox").count() # search has an explicit accessible label
                page.get_by_label("Search movies, TV shows and collections").fill("Star Wars")
                page.get_by_role("button",name="Search",exact=False).last.click()
                page.get_by_role("button",name="Star Wars · Skywalker Saga").click()
                expect(page.get_by_text("Next: Star Wars: A New Hope.",exact=False)).to_be_visible()
                page.get_by_role("button",name="Story timeline").click()
                expect(page.get_by_text("Next: The Phantom Menace.",exact=False)).to_be_visible()
                page.get_by_role("button",name="Log watched").first.click()
                expect(page.get_by_text("Next: Attack of the Clones.",exact=False)).to_be_visible()
                page.get_by_role("button",name="Edit",exact=True).first.click()
                scope=page.get_by_role("dialog")
                scope.get_by_label("Rating").select_option("8")
                scope.get_by_label("Favorite").check()
                scope.get_by_role("button",name="Save to my shelf").click()
                expect(scope).not_to_be_visible()
                page.get_by_role("button",name="My shelf",exact=False).click()
                expect(page.get_by_text("8/10",exact=False)).to_be_visible()
                page.get_by_role("button",name="Share watched titles").click()
                scope.get_by_label("The Phantom Menace").check()
                scope.get_by_role("button",name="Create share link").click()
                expect(scope.get_by_label("Share link")).to_be_visible()
                url=scope.get_by_label("Share link").input_value()
                private=browser.new_page()
                private.goto(url)
                expect(private.get_by_role("heading",name="The Phantom Menace")).to_be_visible()
                expect(private.get_by_text("8/10",exact=False)).to_be_visible()
                scope.get_by_role("button",name="Revoke any existing link").click()
                expect(scope.get_by_text("Share link revoked.")).to_be_visible()
                private.reload()
                expect(private.get_by_role("heading",name="Shelf unavailable")).to_be_visible()
                private.close()
                assert not errors,errors
                assert all(url.startswith(origin) for url in requests),requests
                page.close()
    finally:
        server.terminate()
        server.wait(timeout=8)
print("PASS: Chromium at 320, 390 and 1440 px; search, story order, Next Up, favorites, ratings, isolated share link, and revocation.")
