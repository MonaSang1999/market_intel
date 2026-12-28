#!/usr/bin/env python3
"""Regenerate data/embedded.js from the JSON data files.

embedded.js mirrors the JSON payloads so the static site also works from
file:// where fetch(data/*.json) is blocked by the browser. Keep all keys in
sync with what app.js / board.js request via fetchJSON / getFile.

Run: python3 scripts/build_embedded.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "embedded.js")
FILES = ["latest", "board", "brief", "commentary", "extra", "returns", "sectors"]

payload = []
for key in FILES:
    path = os.path.join(DATA, key + ".json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            payload.append((key, json.load(f)))
    else:
        print(f"  [warn] missing {key}.json")

lines = ["window.__MI_EMBEDDED__ = {"]
for i, (key, val) in enumerate(payload):
    comma = "," if i < len(payload) - 1 else ""
    lines.append("  " + json.dumps(key) + ": " +
                 json.dumps(val, ensure_ascii=False, separators=(",", ":")) + comma)
lines.append("};")
with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
print(f"Wrote {OUT} with keys: {[k for k, _ in payload]}")
