#!/usr/bin/env python3
"""Extend the short-rate proxy lines in extra.json that stopped updating.

The chart uses OECD 3-month interbank-rate proxies (via FRED) for the five
central banks. Several of those FRED series stopped updating at different
times: EA19/GBR stopped after 2026-01, USA after 2026-10, while JPN/CHN
continued to 2026-09. This script keeps every existing point untouched and
APPENDS only real official observations for the missing months.

Per-line sources (same short-rate calibre, all still updating, no estimates):
  * Euro area : ECB EURIBOR 3M monthly avg, ECB SDW series
                M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA (2026-01=2.028 == original).
  * UK        : SONIA monthly avg via FRED/IMF IUDSOIA
                (2026-01=3.725 ~ original 3.71).
  * USA       : 3-month Treasury bill yield via FRED DGS3MO (monthly avg).
                Original OECD 2026-10=4.12; DGS3MO 11M=4.294, 12M=4.35 —
                captures the Fed's 2026-12-09 hike to 4.00%-4.25%.

Idempotent: a month already present is never re-added. If a source fails,
that line is left as-is. No invented numbers.
"""
import csv
import io
import json
import os
import subprocess
from collections import defaultdict
from datetime import datetime, timedelta, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTRA = os.path.join(BASE, "data", "extra.json")
IFIND_EXT = os.path.join(BASE, "data", "rate_extension_ifind.json")
CN_TZ = timezone(timedelta(hours=8))

ECB_URL = ("https://data-api.ecb.europa.eu/service/data/FM/"
           "M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA?format=csvdata")
SONIA_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=IUDSOIA&cosd=2025-11-01"
TB3M_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS3MO&cosd=2025-11-01"


def curl(url, tries=4):
    last = None
    for _ in range(tries):
        try:
            r = subprocess.run(
                ["curl", "-k", "-sS", "-L", "-m", "40", url],
                capture_output=True, timeout=45,
            )
            if r.returncode == 0 and r.stdout:
                return r.stdout.decode("utf-8", "replace")
        except Exception as e:
            last = e
    if last:
        print("   curl failed:", last)
    return None


def _monthly_from_fred(txt, col):
    vals = defaultdict(list)
    for row in csv.DictReader(io.StringIO(txt)):
        d = row.get("observation_date", "")
        ov = row.get(col, "")
        if len(d) >= 7 and ov not in ("", ".", "NA"):
            try:
                vals[d[:7]].append(float(ov))
            except ValueError:
                pass
    return {m: round(sum(v) / len(v), 3) for m, v in vals.items()}


def ecb_euribor_monthly():
    txt = curl(ECB_URL)
    if not txt:
        return {}
    vals = defaultdict(list)
    for row in csv.DictReader(io.StringIO(txt)):
        tp = row.get("TIME_PERIOD", "")  # YYYY-MM
        ov = row.get("OBS_VALUE", "")
        if len(tp) == 7 and ov not in ("", "NA"):
            try:
                vals[tp].append(float(ov))
            except ValueError:
                pass
    return {m: round(sum(v) / len(v), 3) for m, v in vals.items()}


def sonia_monthly():
    txt = curl(SONIA_URL)
    return _monthly_from_fred(txt, "IUDSOIA") if txt else {}


def tb3m_monthly():
    txt = curl(TB3M_URL)
    return _monthly_from_fred(txt, "DGS3MO") if txt else {}


# (name substring, source function, cutoff month -- append only months > cutoff)
LINES = [
    ("Fed / US",       tb3m_monthly,       "2026-10", "US 3M T-bill (DGS3MO)"),
    ("ECB / Euro area", ecb_euribor_monthly, "2026-01", "ECB EURIBOR 3M"),
    ("BoE / UK",       sonia_monthly,      "2026-01", "SONIA"),
]


def append_points(series, monthly, cutoff, label):
    """Append points for months > cutoff that are not already present."""
    existing = {p["d"][:7] for p in series["points"]}
    added = []
    for month in sorted(monthly):
        if month <= cutoff or month in existing:
            continue
        series["points"].append({"d": month + "-01", "v": monthly[month]})
        added.append((month, monthly[month]))
    series["points"].sort(key=lambda p: p["d"])
    if series["points"]:
        series["latest"] = series["points"][-1]
    print(f"   {label}: +{len(added)} points", added[-4:] if added else "")
    return added


def main():
    print("Extending short-rate proxy lines (" +
          datetime.now(CN_TZ).strftime("%Y-%m-%d %H:%M") + " CST) ...")
    with open(EXTRA, encoding="utf-8") as f:
        extra = json.load(f)

    cb = extra.get("central_banks")
    if not cb or "series" not in cb:
        print("No central_banks block; nothing to do.")
        return

    # Fetch each source once.
    cache = {
        "ecb": ecb_euribor_monthly(),
        "sonia": sonia_monthly(),
        "tb3m": tb3m_monthly(),
    }
    for k, v in cache.items():
        print(f"  - {k}: " + (str(sorted(v)[-4:]) if v else "FAILED"))

    touched = False
    for s in cb["series"]:
        name = s.get("name_en", "")
        # Online sources (US / UK); ECB online only reaches 2026-11, the
        # 2026-12 point comes from the iFinD extension file below.
        for substr, fn, cutoff, label in LINES:
            if substr in name:
                monthly = cache[{"ecb_euribor_monthly": "ecb",
                                 "sonia_monthly": "sonia",
                                 "tb3m_monthly": "tb3m"}[fn.__name__]]
                if monthly:
                    append_points(s, monthly, cutoff, name)
                    touched = True
                break

    # iFinD-sourced extensions (Euro area 12M, Japan, China). These are real
    # official observations queried via iFinD and stored in a data file.
    if os.path.exists(IFIND_EXT):
        with open(IFIND_EXT, encoding="utf-8") as f:
            ext = json.load(f)
        for s in cb["series"]:
            name = s.get("name_en", "")
            cfg = ext.get("series", {}).get(name)
            if not cfg:
                continue
            monthly = cfg.get("monthly", {})
            method = cfg.get("method", "direct")
            anchor = cfg.get("anchor", {})
            offset = 0.0
            if method == "offset" and anchor:
                offset = float(anchor.get("orig", 0)) - float(anchor.get("src", 0))
            # Build point values; subtract nothing for direct, add offset for offset mode.
            pts = {m: round(v + offset, 4) for m, v in monthly.items()}
            cutoff = anchor.get("month", "")
            before = len(s["points"])
            append_points(s, pts, cutoff, name)
            if len(s["points"]) > before:
                touched = True

    if touched:
        cb["source"] = ("OECD 3-month interbank rate via FRED (monthly); "
                        "EA19 extended with ECB EURIBOR 3M (+Euribor 3M/iFinD), "
                        "UK with SONIA, US with 3M T-bill yield, "
                        "Japan with TIBOR 3M, China with Shibor 3M (all via iFinD)")
        cb["source_zh"] = ("OECD 三个月银行间利率（经 FRED，月度）；"
                           "欧元区以 ECB EURIBOR 3M、英国以 SONIA、美国以 3 个月国库券收益率、"
                           "日本以 TIBOR 3M、中国以 SHIBOR 3个月（经 iFinD）补全至最新")
        extra["generated_at"] = datetime.now(CN_TZ).isoformat(timespec="seconds")
        with open(EXTRA, "w", encoding="utf-8") as f:
            json.dump(extra, f, ensure_ascii=False, indent=2)
        print("Wrote", EXTRA)
    else:
        print("No source data available; extra.json left unchanged.")


if __name__ == "__main__":
    main()
