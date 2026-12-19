#!/usr/bin/env python3
"""Fetch official central-bank POLICY rates from the BIS CBPOL dataset.

Replaces the stale OECD 3-month interbank "proxy" series in extra.json's
central_banks block. BIS CBPOL is the same official-policy-rate dataset used
by MacroMicro-style "developed countries interest rates" charts, and all five
series are current (through the latest month).

API: BIS SDMX RESTful v2
  https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/{key}?format=csvfile
  key: M.US (Fed target midpoint), M.GB (BoE official bank rate),
       M.XM (ECB deposit facility), M.JP (BoJ), M.CN (PBOC)

Monthly, end-of-period, percent per annum. We keep the last 24 months so the
chart shows a rolling two-year window with aligned x-axis dates.

Run: python3 scripts/fetch_policy_rates.py
"""
import csv
import io
import json
import os
import subprocess
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTRA = os.path.join(ROOT, "data", "extra.json")
TZ = timezone(timedelta(hours=8))
API = "https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/{key}?format=csvfile"

# Verified mapping (BIS CBPOL):
#   M.US = Fed target midpoint, M.XM = ECB deposit facility,
#   M.GB = BoE official bank rate, M.JP = BoJ, M.CN = PBOC
SERIES = [
    ("M.US", "Fed / US", "美联储 / 美国", "#1f6f8b"),
    ("M.XM", "ECB / Euro area", "欧洲央行 / 欧元区", "#c0392b"),
    ("M.GB", "BoE / UK", "英国央行 / 英国", "#8e44ad"),
    ("M.JP", "BoJ / Japan", "日本央行 / 日本", "#16a085"),
    ("M.CN", "PBOC / China", "中国央行 / 中国", "#d68910"),
]

MONTHS = 24


def fetch(key, tries=4):
    url = API.format(key=key)
    for i in range(tries):
        try:
            r = subprocess.run(["curl", "-sS", "-L", "-m", "30", url],
                               capture_output=True, timeout=34)
            if r.returncode == 0 and r.stdout:
                txt = r.stdout.decode("utf-8", "replace")
                if txt.lstrip().startswith("FREQ,"):
                    return txt
        except Exception:
            pass
        time.sleep(1.5 * (i + 1))
    return None


def parse(txt):
    rows = []
    for r in csv.DictReader(io.StringIO(txt)):
        tp = (r.get("TIME_PERIOD") or "").strip()
        ov = (r.get("OBS_VALUE") or "").strip()
        if not tp or not ov or ov in ("NA", "."):
            continue
        if len(tp) != 7 or tp[4] != "-":  # monthly YYYY-MM
            continue
        try:
            rows.append({"d": tp, "v": round(float(ov), 4)})
        except ValueError:
            pass
    rows.sort(key=lambda x: x["d"])
    return rows


def main():
    print("Fetching official policy rates from BIS CBPOL ...")
    series_out = []
    failed = []
    for key, en, zh, color in SERIES:
        txt = fetch(key)
        rows = parse(txt) if txt else []
        if not rows:
            failed.append(en)
            print(f"  [WARN] no data for {en} ({key})")
            continue
        pts = rows[-MONTHS:]
        latest = pts[-1]
        series_out.append({
            "id": key, "name_en": en, "name_zh": zh, "color": color,
            "points": pts, "latest": latest,
        })
        print(f"  {en:18s} {key}  n={len(pts):2d}  {pts[0]['d']}:{pts[0]['v']} -> {latest['d']}:{latest['v']}")

    if len(series_out) < 5:
        print("Too few series fetched; aborting to avoid overwriting good data.")
        raise SystemExit(1)

    payload = json.load(open(EXTRA, encoding="utf-8"))
    payload["central_banks"] = {
        "series": series_out,
        "source": "BIS Central bank policy rates (CBPOL), monthly",
        "source_zh": "国际清算银行 央行政策利率（CBPOL），月度",
        "method": "official",
        "asof": datetime.now(TZ).strftime("%Y-%m-%d"),
    }
    with open(EXTRA, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"\nWrote {EXTRA} central_banks with {len(series_out)} official policy-rate series")


if __name__ == "__main__":
    main()
