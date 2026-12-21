#!/usr/bin/env python3
"""Fetch extra market datasets into data/extra.json.

All sources keyless / public:
  - Eastmoney push2 clist : A-share & US movers (top gainers / losers / market cap)
  - FRED                  : US Treasury curve snapshots (today/week/month ago),
                            IG & HY OAS, central-bank policy-rate proxies
  - China CGB curve snapshots are written by the iFinD automation step
    (this script preserves whatever is already in extra.json for those keys).

Run:  python3 scripts/fetch_extra.py
"""
import csv
import io
import json
import os
import subprocess
import sys
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "extra.json")
TZ = timezone(timedelta(hours=8))

STATUS = {"ok": [], "failed": []}


def now_cn():
    return datetime.now(TZ)


def get(url, timeout=25, headers=None):
    cmd = ["curl", "-sS", "-L", "--http1.1", "-m", str(timeout)]
    for k, v in (headers or {}).items():
        cmd += ["-H", f"{k}: {v}"]
    cmd.append(url)
    for attempt in range(3):
        try:
            r = subprocess.run(cmd, capture_output=True, timeout=timeout + 4)
            if r.returncode == 0 and r.stdout:
                txt = r.stdout.decode("utf-8", "replace")
                if not txt.lstrip().startswith("<") and txt.strip():
                    return txt
        except Exception:
            pass
        if attempt < 2:
            time.sleep(1.5 * (attempt + 1))
    return None


def get_json(url, **kw):
    txt = get(url, **kw)
    if not txt:
        return None
    try:
        return json.loads(txt)
    except Exception:
        return None


def mark(name, ok):
    STATUS["ok" if ok else "failed"].append(name)


def preserve(key, fresh, prev):
    if fresh:
        return fresh
    old = (prev or {}).get(key)
    if old:
        if isinstance(old, dict):
            old = dict(old)
            old["stale"] = True
        print(f"  [preserve] {key}", file=sys.stderr)
    return old


# ------------------------------------------------------------ Eastmoney movers
EM_HEADERS = {"Referer": "https://quote.eastmoney.com/"}
# push2.eastmoney.com can be reset by the network layer; sibling hosts serve
# the same clist API. Try each until one returns a payload.
EM_HOSTS = ["push2.eastmoney.com", "push2test.eastmoney.com", "push2highdec.eastmoney.com"]
# m:0+t:6 SZ main, m:0+t:80 ChiNext, m:1+t:2 SH main, m:1+t:23 STAR
EM_A_MARKET = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
EM_US_MARKET = "m:105,m:106,m:107"  # NASDAQ, NYSE, AMEX
EM_FIELDS = "f2,f3,f12,f14,f20,f21"

# Bilingual names for widely-held companies; others fall back to Eastmoney's name.
US_NAMES = {
    "AAPL": "Apple", "MSFT": "Microsoft", "NVDA": "NVIDIA", "GOOGL": "Alphabet A",
    "GOOG": "Alphabet C", "AMZN": "Amazon", "META": "Meta Platforms", "TSM": "TSMC",
    "AVGO": "Broadcom", "SPCX": "SpaceX", "BRK.B": "Berkshire Hathaway",
    "LLY": "Eli Lilly", "JPM": "JPMorgan Chase", "V": "Visa", "UNH": "UnitedHealth",
    "XOM": "Exxon Mobil", "COST": "Costco", "MA": "Mastercard", "HD": "Home Depot",
    "PG": "Procter & Gamble", "JNJ": "Johnson & Johnson", "ORCL": "Oracle",
    "NFLX": "Netflix", "AMD": "AMD", "BAC": "Bank of America", "KO": "Coca-Cola",
    "PEP": "PepsiCo", "TMO": "Thermo Fisher", "MCD": "McDonald's", "CSCO": "Cisco",
    "ABT": "Abbott", "WMT": "Walmart", "DIS": "Disney", "CRM": "Salesforce",
    "ADBE": "Adobe", "INTC": "Intel", "QCOM": "Qualcomm", "TXN": "Texas Instruments",
}
CN_NAMES = {
    "601398": "ICBC", "601939": "China Construction Bank", "601288": "Agricultural Bank of China",
    "600941": "China Mobile", "601988": "Bank of China", "601857": "PetroChina",
    "600519": "Kweichow Moutai", "600938": "CNOOC", "601088": "China Shenhua",
    "688825": "ChangXin Memory", "601318": "Ping An Insurance", "600036": "China Merchants Bank",
    "000858": "Wuliangye", "300750": "CATL", "002594": "BYD",
}


def bilingual(code, name, us):
    table = US_NAMES if us else CN_NAMES
    en = table.get(code, name)
    zh = name if name else code
    # If Eastmoney returned an English name (common for US small caps), keep it for both.
    if us and not any('\u4e00' <= ch <= '\u9fff' for ch in name):
        zh = en
    return en, zh


def em_board(market, order_field, count, ascending=False, us=False):
    """order_field: f3 = change%, f20 = market cap. po: 1 desc, 0 asc."""
    po = 0 if ascending else 1
    path = ("/api/qt/clist/get?"
            "pn=1&pz={pz}&po={po}&np=1&fltt=2&invt=2&fid={fid}"
            "&fs={fs}&fields={fields}").format(
                pz=count, po=po, fid=order_field, fs=market, fields=EM_FIELDS)
    d = None
    for host in EM_HOSTS:
        d = get_json("https://" + host + path, headers=EM_HEADERS)
        try:
            if d["data"]["diff"]:
                break
        except (TypeError, KeyError):
            pass
    rows = []
    try:
        diff = d["data"]["diff"]
    except (TypeError, KeyError):
        return rows
    for x in diff:
        price = x.get("f2")
        pct = x.get("f3")
        cap = x.get("f20")
        # Skip halted / no-price / no-cap listings and obvious noise (warrants, rights)
        if not isinstance(price, (int, float)) or not isinstance(pct, (int, float)):
            continue
        if not isinstance(cap, (int, float)) or cap <= 0:
            continue
        name = str(x.get("f14", ""))
        low = name.lower()
        if any(k in low for k in (" wt", " rt", "权证", "优先股")):
            continue
        code = str(x.get("f12", ""))
        name_en, name_zh = bilingual(code, name, us)
        rows.append({
            "code": code,
            "name": name,          # raw Eastmoney name (kept for compatibility)
            "name_en": name_en,
            "name_zh": name_zh,
            "price": round(float(price), 4),
            "change_pct": round(float(pct), 2),
            "mktcap": cap,  # CNY for A-shares (yuan), USD for US shares
        })
    return rows


def fetch_movers():
    out = {}
    jobs = {
        "cn_gainers": (EM_A_MARKET, "f3", 10, False),
        "cn_losers": (EM_A_MARKET, "f3", 5, True),
        "cn_largecap": (EM_A_MARKET, "f20", 10, False),
        "us_gainers": (EM_US_MARKET, "f3", 10, False),
        "us_losers": (EM_US_MARKET, "f3", 5, True),
        "us_largecap": (EM_US_MARKET, "f20", 10, False),
    }
    for key, (mkt, fid, n, asc) in jobs.items():
        us = key.startswith("us_")
        rows = em_board(mkt, fid, n + 12, asc, us=us)  # over-fetch to allow filtering
        rows = rows[:n]
        out[key] = rows
        mark("EM:" + key, bool(rows))
    out["asof"] = now_cn().strftime("%Y-%m-%d %H:%M")
    return out


# ------------------------------------------------------------------- FRED
def fred_series(series_id, start_date):
    url = ("https://fred.stlouisfed.org/graph/fredgraph.csv?id="
           + urllib.parse.quote(series_id)
           + "&cosd=" + start_date)
    txt = get(url, timeout=30)
    if not txt or not txt.lstrip().startswith("observation_date"):
        return []
    rows = []
    for r in csv.DictReader(io.StringIO(txt)):
        raw = r.get(series_id) or r.get("\ufeff" + series_id)
        if raw in (None, "", ".", "NA"):
            continue
        try:
            rows.append({"d": r.get("observation_date"), "v": float(raw)})
        except (TypeError, ValueError):
            continue
    return rows


def snapshot_3(series_rows):
    """Return latest / ~1 week ago / ~1 month ago points from a daily series."""
    if not series_rows:
        return None
    pts = [r for r in series_rows if r.get("d") and r.get("v") is not None]
    if not pts:
        return None

    def nearest(days_ago):
        if not pts:
            return None
        target = now_cn().date() - timedelta(days=days_ago)
        best = min(pts, key=lambda r: abs((datetime.strptime(r["d"], "%Y-%m-%d").date() - target).days))
        return {"date": best["d"], "value": round(best["v"], 4)}

    return {"today": nearest(0), "week": nearest(7), "month": nearest(30),
            "asof": pts[-1]["d"]}


US_TENORS = [("DGS1MO", "1M"), ("DGS3MO", "3M"), ("DGS6MO", "6M"), ("DGS1", "1Y"),
             ("DGS2", "2Y"), ("DGS3", "3Y"), ("DGS5", "5Y"), ("DGS7", "7Y"),
             ("DGS10", "10Y"), ("DGS20", "20Y"), ("DGS30", "30Y")]


def fetch_us_curve_snapshots():
    start = (now_cn() - timedelta(days=45)).strftime("%Y-%m-%d")
    out = []
    for sid, tenor in US_TENORS:
        s = fred_series(sid, start)
        snap = snapshot_3(s)
        if snap:
            snap["tenor"] = tenor
            out.append(snap)
        mark("FRED:" + sid, bool(snap))
    # Return None when nothing was fetched: an empty-points dict is truthy and
    # would make preserve() treat it as fresh data, wiping the last good curve.
    if not out:
        return None
    return {"points": out, "source": "FRED H.15 constant maturity",
            "source_zh": "FRED H.15 固定期限", "asof": now_cn().strftime("%Y-%m-%d")}


def fetch_oas():
    start = (now_cn() - timedelta(days=45)).strftime("%Y-%m-%d")
    out = {}
    for key, sid, en, zh in [
        ("ig", "BAMLC0A0CM", "US IG OAS", "美国投资级 OAS"),
        ("hy", "BAMLH0A0HYM2", "US HY OAS", "美国高收益 OAS"),
        ("ccc", "BAMLH0A3HYC", "US CCC OAS", "美国 CCC 级 OAS"),
    ]:
        s = fred_series(sid, start)
        snap = snapshot_3(s)
        hist = [{"d": r["d"], "v": round(r["v"], 3)} for r in s[-30:]]
        if snap:
            out[key] = {"id": sid, "name_en": en, "name_zh": zh,
                        "today": snap["today"], "week": snap["week"], "month": snap["month"],
                        "history": hist, "unit": "%"}
        mark("FRED:" + sid, bool(snap))
    return out


# OECD short-term interest rate ~ policy-rate proxy, monthly, five central banks
CB_SERIES = [
    ("IR3TIB01USM156N", "Fed / US", "美联储 / 美国", "#1f6f8b"),
    ("IR3TIB01EZM156N", "ECB / Euro area", "欧洲央行 / 欧元区", "#c0392b"),
    ("IR3TIB01GBM156N", "BoE / UK", "英国央行 / 英国", "#8e44ad"),
    ("IR3TIB01JPM156N", "BoJ / Japan", "日本央行 / 日本", "#16a085"),
    ("IR3TIB01CNM156N", "PBOC / China", "中国央行 / 中国", "#d68910"),
]


def fetch_central_banks():
    start = (now_cn() - timedelta(days=760)).strftime("%Y-%m-%d")
    out = []
    for sid, en, zh, color in CB_SERIES:
        s = fred_series(sid, start)
        pts = [{"d": r["d"], "v": round(r["v"], 3)} for r in s]
        out.append({"id": sid, "name_en": en, "name_zh": zh,
                    "color": color, "points": pts,
                    "latest": pts[-1] if pts else None})
        mark("FRED:" + sid, bool(pts))
    return {"series": out, "source": "OECD short-term rate via FRED (monthly)",
            "source_zh": "OECD 短期利率（经 FRED，月度）"}


# ---------------------------------------------------------------------- main
def main():
    print("Fetching extra market data ...")
    prev = {}
    if os.path.exists(OUT):
        try:
            with open(OUT, "r", encoding="utf-8") as f:
                prev = json.load(f)
        except Exception:
            prev = {}

    payload = {"generated_at": now_cn().isoformat(timespec="seconds")}

    print("  - Eastmoney movers")
    payload["movers"] = preserve("movers", fetch_movers(), prev)

    print("  - US curve snapshots")
    payload["us_curve_3t"] = preserve("us_curve_3t", fetch_us_curve_snapshots(), prev)

    print("  - Credit OAS")
    payload["oas"] = preserve("oas", fetch_oas(), prev)

    print("  - Central bank rates")
    payload["central_banks"] = preserve("central_banks", fetch_central_banks(), prev)

    # China CGB 3-time snapshot: written by iFinD automation; preserve existing.
    cn = (prev or {}).get("cn_curve_3t")
    payload["cn_curve_3t"] = cn or None

    payload["status"] = STATUS
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"\nWrote {OUT}")
    print(f"  ok={len(STATUS['ok'])} failed={len(STATUS['failed'])}")
    if STATUS["failed"]:
        print("  failed: " + ", ".join(STATUS["failed"]))


if __name__ == "__main__":
    main()
