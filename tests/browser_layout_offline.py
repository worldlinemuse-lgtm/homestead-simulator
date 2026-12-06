#!/usr/bin/env python3
"""Exercise saved-layout persistence through the Homestead UI with no network."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = {"desktop": (1280, 800), "mobile": (393, 851)}


def verify(browser, origin, kind):
    width, height = VIEWPORTS[kind]
    with browser.new_context(
        viewport={"width": width, "height": height},
        has_touch=kind == "mobile",
        is_mobile=kind == "mobile",
    ) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin, wait_until="load")
        page.wait_for_function(
            "Boolean(navigator.serviceWorker.controller && window.HomesteadApp?.editList()?.length)",
            timeout=45_000,
        )
        # Seed a real editor object; exercise Save and Load via the visible controls.
        placed = page.evaluate("""() => {
            const app=window.HomesteadApp;
            const ids=new Set(app.editList().map(object=>object.id));
            app.editAdd("planter");
            const {id,type,x,z,angle}=app.editList().find(object=>!ids.has(object.id));
            return {id,type,x,z,angle};
        }""")
        page.locator("#utilitiesBtn").click()
        page.locator("#utilityLayoutShortcut").click()
        page.get_by_role("button", name="Save layout", exact=True).click()
        expect(page.locator("#editStatus")).to_have_text("Layout saved on this device")

        context.set_offline(True)
        with page.expect_response(
            lambda response: response.url == origin + "src/visual-layout-storage.mjs",
            timeout=30_000,
        ) as cached_module:
            navigation = page.reload(wait_until="load", timeout=30_000)
        assert navigation and navigation.ok and navigation.from_service_worker, kind
        assert cached_module.value.ok and cached_module.value.from_service_worker, kind
        page.wait_for_function(
            "Boolean(window.HomesteadApp?.editList()?.length)", timeout=30_000
        )
        assert not page.evaluate(
            "id => window.HomesteadApp.editList().some(object=>object.id===id)",
            placed["id"],
        ), "The new scene must not already contain the saved prop"
        page.locator("#utilitiesBtn").click()
        page.locator("#utilityLayoutShortcut").click()
        page.get_by_role("button", name="Load layout", exact=True).click()
        expect(page.locator("#editStatus")).to_have_text("Saved layout restored")
        restored = page.evaluate(
            """id => {
                const found=window.HomesteadApp.editList().find(object=>object.id===id);
                if (!found) return null;
                const {type,x,z,angle}=found;
                return {id,type,x,z,angle};
            }""",
            placed["id"],
        )
        assert restored == placed, (kind, placed, restored)
        # A schema-valid but physically impossible prop must reject the entire restore.
        before = page.evaluate("""() => window.HomesteadApp.editList().map(
            ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""")
        page.evaluate("""() => {
            const key = "homestead.visual-layout.v1";
            const saved = JSON.parse(localStorage.getItem(key));
            const ids = new Set(saved.layout.props.map(p => p.id));
            let serial = 999999999;
            while (ids.has("prop-" + serial)) serial--;
            saved.layout.props.push({
                id: "prop-" + serial, type: "planter", x: 999, z: 999, angle: 0
            });
            localStorage.setItem(key, JSON.stringify(saved));
        }""")
        page.get_by_role("button", name="Load layout", exact=True).click()
        expect(page.locator("#editStatus")).to_contain_text("Saved layout collides or exceeds terrain")
        after = page.evaluate("""() => window.HomesteadApp.editList().map(
            ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""")
        assert after == before, (kind, before, after)
        print(f"PASS: {kind} rejected impossible saved layout without changing geometry")
        # A portable file round trip works offline and leaves the saved slot alone.
        with page.expect_download() as outgoing:
            page.get_by_role("button", name="Download layout file", exact=True).click()
        download = outgoing.value
        assert download.suggested_filename == "homestead-layout.json", kind
        page.get_by_role("button", name="Undo", exact=True).click()
        assert not page.evaluate(
            "id => window.HomesteadApp.editList().some(object=>object.id===id)", placed["id"]
        ), "Undo after the failed restore must remove the valid restored prop"
        with page.expect_file_chooser() as incoming:
            page.get_by_role("button", name="Open layout file", exact=True).click()
        incoming.value.set_files({
            "name": download.suggested_filename,
            "mimeType": "application/json",
            "buffer": download.path().read_bytes(),
        })
        expect(page.locator("#editStatus")).to_have_text("Layout file opened. Undo to go back.")
        imported = page.evaluate("""() => window.HomesteadApp.editList().map(
            ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""")
        assert imported == before, (kind, before, imported)
        # Each rejected import must preserve the entire scene, saved slot and undo.
        valid_bytes = download.path().read_bytes()
        impossible = json.loads(valid_bytes)
        prop = next(p for p in impossible["layout"]["props"] if p["id"] == placed["id"])
        prop["x"], prop["z"] = 999, 999
        collision = json.loads(valid_bytes)
        original = next(p for p in collision["layout"]["props"] if p["id"] == placed["id"])
        ids = {p["id"] for p in collision["layout"]["props"]}
        serial = 999999999
        while f"prop-{serial}" in ids:
            serial -= 1
        collision["layout"]["props"].append(dict(original, id=f"prop-{serial}"))
        for label, payload, message in (
            ("malformed JSON", b'{"version":', "Unexpected"),
            ("overlapping props", json.dumps(collision).encode(), "Saved layout collides or exceeds terrain"),
            ("impossible geometry", json.dumps(impossible).encode(), "Saved layout collides or exceeds terrain"),
        ):
            saved_before = page.evaluate('localStorage.getItem("homestead.visual-layout.v1")')
            with page.expect_file_chooser() as rejected:
                page.get_by_role("button", name="Open layout file", exact=True).click()
            rejected.value.set_files({
                "name": download.suggested_filename,
                "mimeType": "application/json",
                "buffer": payload,
            })
            expect(page.locator("#editStatus")).to_contain_text(message)
            assert page.evaluate("""() => window.HomesteadApp.editList().map(
                ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""") == imported, (kind, label)
            assert page.evaluate('localStorage.getItem("homestead.visual-layout.v1")') == saved_before, (kind, label)
            page.get_by_role("button", name="Undo", exact=True).click()
            assert not page.evaluate(
                "id => window.HomesteadApp.editList().some(object=>object.id===id)", placed["id"]
            ), (kind, label, "rejection changed undo")
            with page.expect_file_chooser() as recovered:
                page.get_by_role("button", name="Open layout file", exact=True).click()
            recovered.value.set_files({
                "name": download.suggested_filename,
                "mimeType": "application/json",
                "buffer": valid_bytes,
            })
            expect(page.locator("#editStatus")).to_have_text("Layout file opened. Undo to go back.")
            assert page.evaluate("""() => window.HomesteadApp.editList().map(
                ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""") == imported, (kind, label)
            assert page.evaluate('localStorage.getItem("homestead.visual-layout.v1")') == saved_before, (kind, label)
            print(f"PASS: {kind} rejected {label}, preserved geometry, save and undo, and recovered")
        # Reject a wrong-version file through the real chooser while a valid undo exists.
        saved_slot = page.evaluate('localStorage.getItem("homestead.visual-layout.v1")')
        with page.expect_file_chooser() as rejected:
            page.get_by_role("button", name="Open layout file", exact=True).click()
        rejected.value.set_files({
            "name": download.suggested_filename,
            "mimeType": "application/json",
            "buffer": b'{"version":2,"layout":{}}',
        })
        expect(page.locator("#editStatus")).to_contain_text("Unsupported layout version")
        assert page.evaluate("""() => window.HomesteadApp.editList().map(
            ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""") == imported, kind
        assert page.evaluate('localStorage.getItem("homestead.visual-layout.v1")') == saved_slot, kind
        # The next Undo must still undo the successful import, not the rejection.
        page.get_by_role("button", name="Undo", exact=True).click()
        assert not page.evaluate(
            "id => window.HomesteadApp.editList().some(object=>object.id===id)", placed["id"]
        ), "Rejected file must not consume or insert an undo step"
        # Reopen with the same filename on the same page.
        with page.expect_file_chooser() as recovered:
            page.get_by_role("button", name="Open layout file", exact=True).click()
        recovered.value.set_files({
            "name": download.suggested_filename,
            "mimeType": "application/json",
            "buffer": download.path().read_bytes(),
        })
        expect(page.locator("#editStatus")).to_have_text("Layout file opened. Undo to go back.")
        assert page.evaluate("""() => window.HomesteadApp.editList().map(
            ({id,type,x,z,angle}) => ({id,type,x,z,angle}))""") == imported, kind
        assert page.evaluate('localStorage.getItem("homestead.visual-layout.v1")') == saved_slot, kind
        print(f"PASS: {kind} rejected wrong-version file, preserved undo and save, and reopened valid file")
        page.get_by_role("button", name="Load layout", exact=True).click()
        expect(page.locator("#editStatus")).to_contain_text("Saved layout collides or exceeds terrain")
        page.get_by_role("button", name="Undo", exact=True).click()
        assert not page.evaluate(
            "id => window.HomesteadApp.editList().some(object=>object.id===id)", placed["id"]
        ), "Opening a layout file must create one undo step"
        print(f"PASS: {kind} downloaded and reopened a layout file offline, preserving undo and local save")
        assert not errors, (kind, errors)
        print(f"PASS: {kind} restored object identity, position and heading offline")


def main():
    kind = os.environ.get("HOMESTEAD_BROWSER_VIEWPORT", "both")
    modes = tuple(VIEWPORTS) if kind == "both" else (kind,)
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        serving = Thread(target=server.serve_forever, daemon=True)
        serving.start()
        try:
            origin = f"http://127.0.0.1:{server.server_port}/"
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(
                    headless=True,
                    executable_path=os.environ.get("HOMESTEAD_CHROMIUM_EXECUTABLE"),
                    args=["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"],
                )
                for mode in modes:
                    verify(browser, origin, mode)
                browser.close()
        finally:
            server.shutdown()
            serving.join()


if __name__ == "__main__":
    main()
