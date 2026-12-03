#!/usr/bin/env python3
"""Small Chrome DevTools Protocol helpers for browser automation."""

from __future__ import annotations

import json
import time
import urllib.request
from typing import Any

import websocket


DEFAULT_PORT = 9222


def _http_json(url: str) -> Any:
    with urllib.request.urlopen(url, timeout=10) as resp:
        return json.load(resp)


def version(port: int = DEFAULT_PORT) -> dict[str, Any]:
    return _http_json(f"http://127.0.0.1:{port}/json/version")


def list_targets(port: int = DEFAULT_PORT) -> list[dict[str, Any]]:
    return _http_json(f"http://127.0.0.1:{port}/json/list")


class CdpSession:
    def __init__(self, ws_url: str) -> None:
        self._ws = websocket.create_connection(ws_url, enable_multithread=True)
        self._id = 0

    def close(self) -> None:
        self._ws.close()

    def call(self, method: str, params: dict[str, Any] | None = None, timeout: float = 20.0) -> Any:
        self._id += 1
        msg_id = self._id
        payload: dict[str, Any] = {"id": msg_id, "method": method}
        if params is not None:
            payload["params"] = params
        self._ws.send(json.dumps(payload))
        deadline = time.time() + timeout
        while time.time() < deadline:
            self._ws.settimeout(max(0.1, deadline - time.time()))
            try:
                raw = self._ws.recv()
            except Exception:
                continue
            data = json.loads(raw)
            if data.get("id") == msg_id:
                if "error" in data:
                    raise RuntimeError(f"{method} failed: {data['error']}")
                return data.get("result")
        raise TimeoutError(method)

    def evaluate(self, expression: str, return_by_value: bool = True) -> Any:
        result = self.call(
            "Runtime.evaluate",
            {"expression": expression, "returnByValue": return_by_value},
        )
        if result.get("exceptionDetails"):
            raise RuntimeError(result["exceptionDetails"])
        return result.get("result", {}).get("value")


def connect_page(url_substr: str | None = None, port: int = DEFAULT_PORT) -> tuple[CdpSession, dict[str, Any]]:
    targets = list_targets(port)
    pages = [t for t in targets if t.get("type") == "page"]
    if url_substr:
        pages = [t for t in pages if url_substr in t.get("url", "")] or pages
    if not pages:
        raise RuntimeError("No page targets available")
    page = pages[0]
    return CdpSession(page["webSocketDebuggerUrl"]), page


def create_page(url: str, port: int = DEFAULT_PORT) -> dict[str, Any]:
    browser_ws = version(port)["webSocketDebuggerUrl"]
    session = CdpSession(browser_ws)
    try:
        result = session.call("Target.createTarget", {"url": url})
    finally:
        session.close()
    target_id = result["targetId"]
    deadline = time.time() + 10
    while time.time() < deadline:
        for target in list_targets(port):
            if target.get("id") == target_id:
                return target
        time.sleep(0.2)
    raise TimeoutError(f"Target {target_id} did not appear")
