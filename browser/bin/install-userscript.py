#!/usr/bin/env python3
"""Install or sync a local .user.js into the running Tampermonkey instance."""

from __future__ import annotations

import argparse
import http.server
import json
import socketserver
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from cdp import CdpSession, connect_page, create_page, list_targets, version  # noqa: E402

TM_ID = "dhdgffkkebhmkfjojejmpbldmpobfkfo"
TM_OPTIONS = f"chrome-extension://{TM_ID}/options.html"


def wait_for_tampermonkey(port: int, timeout: float = 90.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            version(port)
            if any(TM_ID in t.get("url", "") for t in list_targets(port)):
                return
        except Exception:
            pass
        time.sleep(0.5)
    raise TimeoutError("Tampermonkey did not become ready")


def enable_user_scripts(port: int) -> None:
    target = create_page(f"chrome://extensions/?id={TM_ID}", port=port)
    time.sleep(1.5)
    session = CdpSession(target["webSocketDebuggerUrl"])
    try:
        session.call("Runtime.enable")
        result = session.evaluate(
            r"""
(() => {
  function deepQuery(selector, root = document) {
    const direct = root.querySelector(selector);
    if (direct) return direct;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const found = deepQuery(selector, el.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  }
  const row = deepQuery("#allow-user-scripts");
  if (!row) return { ok: false, reason: "toggle missing" };
  const toggle = deepQuery("cr-toggle", row) || (row.shadowRoot && row.shadowRoot.querySelector("cr-toggle"));
  const before = !!(row.checked || (toggle && toggle.checked));
  if (!before) {
    if (toggle) toggle.click();
    else row.click();
  }
  return { ok: !!(row.checked || (toggle && toggle.checked)), before };
})()
"""
        )
        print("Allow User Scripts:", result)
        if not result or not result.get("ok"):
            raise RuntimeError(f"Could not enable Allow User Scripts: {result}")
    finally:
        session.close()


def start_server(directory: Path, port: int) -> socketserver.TCPServer:
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, format, *args):  # noqa: A003
            return

    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", port), QuietHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def open_dashboard(port: int) -> CdpSession:
    existing = [
        t
        for t in list_targets(port)
        if t.get("type") == "page" and f"{TM_ID}/options.html" in t.get("url", "")
    ]
    if existing:
        target = existing[0]
        session = CdpSession(target["webSocketDebuggerUrl"])
        session.call("Page.enable")
        session.call("Page.navigate", {"url": f"{TM_OPTIONS}#nav=scripts"})
        time.sleep(1.5)
        return session

    target = create_page(f"{TM_OPTIONS}#nav=scripts", port=port)
    time.sleep(1.5)
    session = CdpSession(target["webSocketDebuggerUrl"])
    session.call("Page.enable")
    return session


def script_listed(session: CdpSession, script_name: str) -> bool:
    text = session.evaluate("document.body.innerText") or ""
    return script_name in text


def sync_via_editor(session: CdpSession, script_name: str, source: str) -> None:
    opened = session.evaluate(
        """
(() => {
  const name = %s;
  const row = [...document.querySelectorAll('tr.scripttr')].find((tr) => tr.innerText.includes(name));
  if (!row) return { ok: false, reason: 'row missing' };
  const edit = row.querySelector('i.fa-edit');
  if (!edit) return { ok: false, reason: 'edit missing' };
  edit.click();
  return { ok: true };
})()
"""
        % json.dumps(script_name)
    )
    if not opened or not opened.get("ok"):
        raise RuntimeError(f"Could not open editor: {opened}")
    time.sleep(1.5)

    updated = session.evaluate(
        """
(() => {
  const source = %s;
  const editors = [...document.querySelectorAll('.CodeMirror')]
    .map((el) => el.CodeMirror)
    .filter(Boolean);
  const cm = editors.find((editor) => editor.getValue().includes('==UserScript==')) || editors[0];
  if (!cm) return { ok: false, reason: 'CodeMirror missing' };
  cm.focus();
  cm.setValue(source);
  return { ok: true, len: cm.getValue().length, sample: cm.getValue().split('\\n').slice(0, 8) };
})()
"""
        % json.dumps(source)
    )
    print("Editor update:", updated)
    if not updated or not updated.get("ok"):
        raise RuntimeError(f"Could not update editor: {updated}")

    saved = session.evaluate(
        r"""
(() => {
  const labels = [...document.querySelectorAll('label')].filter((el) => el.innerText.trim() === 'File');
  if (!labels.length) return { ok: false, reason: 'file menu missing' };
  labels[0].click();

  // Wait a tick for the submenu to render, then click Save.
  const save = [...document.querySelectorAll('tr.entry, td.label, div, span')].find((el) => {
    const text = (el.innerText || '').trim();
    return text === 'Save' || text.startsWith('Save\n') || text.startsWith('SaveCtrl');
  });
  if (!save) return { ok: false, reason: 'save missing' };
  save.click();
  return { ok: true, via: 'menu', text: save.innerText.trim().slice(0, 40) };
})()
"""
    )
    print("Editor save:", saved)
    if not saved or not saved.get("ok"):
        raise RuntimeError(f"Could not save script: {saved}")
    time.sleep(1.0)

    # Close editor back to script list to avoid leaving dirty editor tabs around.
    session.call("Page.navigate", {"url": f"{TM_OPTIONS}#nav=scripts"})
    time.sleep(1.0)


def install_via_url(script_path: Path, http_port: int, cdp_port: int) -> None:
    url = f"http://127.0.0.1:{http_port}/{script_path.name}"
    session, _page = connect_page(port=cdp_port)
    try:
        session.call("Page.enable")
        session.call("Page.navigate", {"url": url})
    finally:
        session.close()

    ask = None
    deadline = time.time() + 20
    while time.time() < deadline:
        for target in list_targets(cdp_port):
            if (
                target.get("type") == "page"
                and "ask.html" in target.get("url", "")
                and TM_ID in target.get("url", "")
            ):
                ask = target
                break
        if ask:
            break
        time.sleep(0.3)
    if not ask:
        raise RuntimeError("Tampermonkey install confirmation did not open")

    session = CdpSession(ask["webSocketDebuggerUrl"])
    try:
        clicked = session.evaluate(
            """
(() => {
  const btn = [...document.querySelectorAll('input.button.install')]
    .find((b) => /^(install|reinstall|update)$/i.test((b.value || '').trim()));
  if (!btn) return { ok: false };
  btn.click();
  return { ok: true, value: btn.value };
})()
"""
        )
        print("Install click:", clicked)
        if not clicked or not clicked.get("ok"):
            raise RuntimeError("Install button not found")
    finally:
        session.close()
    time.sleep(1.5)


def verify_dashboard(cdp_port: int, script_name: str) -> None:
    session = open_dashboard(cdp_port)
    try:
        # Give the scripts list a moment after editor save.
        time.sleep(0.5)
        session.call("Page.navigate", {"url": f"{TM_OPTIONS}#nav=scripts"})
        time.sleep(1.0)
        text = session.evaluate("document.body.innerText") or ""
    finally:
        session.close()
    if script_name not in text:
        raise RuntimeError(f"Script {script_name!r} not listed in Tampermonkey dashboard")
    if "Please enable the `Allow User Scripts`" in text:
        raise RuntimeError("Allow User Scripts is still required")
    print("Dashboard OK:\n", "\n".join(text.splitlines()[:20]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--script",
        default=str(ROOT / "scripts" / "GuruShots_Challenge_Times.user.js"),
        help="Path to the .user.js file",
    )
    parser.add_argument("--script-name", default="GuruShots Challenge Times")
    parser.add_argument("--http-port", type=int, default=18765)
    parser.add_argument("--cdp-port", type=int, default=9222)
    parser.add_argument("--skip-enable-user-scripts", action="store_true")
    args = parser.parse_args()

    script_path = Path(args.script).resolve()
    if not script_path.exists():
        raise SystemExit(f"Missing script: {script_path}")
    source = script_path.read_text()

    wait_for_tampermonkey(args.cdp_port)
    if not args.skip_enable_user_scripts:
        enable_user_scripts(args.cdp_port)

    session = open_dashboard(args.cdp_port)
    try:
        # Prefer syncing an already-installed script, including the previous name
        # after a rename, so we update in place instead of creating a duplicate.
        existing_name = None
        for candidate in (args.script_name, "GuruShots End Dates"):
            if script_listed(session, candidate):
                existing_name = candidate
                break

        if existing_name:
            print(f"Syncing existing script via editor: {existing_name}")
            sync_via_editor(session, existing_name, source)
        else:
            print(f"Installing new script via URL: {script_path.name}")
            session.close()
            session = None
            httpd = start_server(script_path.parent, args.http_port)
            try:
                install_via_url(script_path, args.http_port, args.cdp_port)
            finally:
                httpd.shutdown()
                httpd.server_close()
    finally:
        if session is not None:
            session.close()

    verify_dashboard(args.cdp_port, args.script_name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
