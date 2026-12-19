#!/usr/bin/env python3
"""Fetch 5-day / 20-day price returns for every equity instrument on the board.

Source: Eastmoney historical K-line endpoint (keyless / public).
  - Index secids are a verified fixed mapping (see INDEX_SECID).
  - Individual stocks (A-share & US) get their secid resolved by probing the
    market prefixes until one returns a valid K-line series.

Return convention:
  chg5d  = (last close / close 5 trading days ago  - 1) * 100
  chg20d = (last close / close 20 trading days ago - 1) * 100
A dash (null) is written when fewer than 21 closes are available; nothing is
estimated. Output: data/returns.json

Run:  python3 scripts/fetch_returns.py
"""
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "returns.json")
BOARD = os.path.join(ROOT, "data", "board.json")
EXTRA = os.path.join(ROOT, "data", "extra.json")
TZ = timezone(timedelta(hours=8))
EM_HEADERS = {"Referer": "https://quote.eastmoney.com/"}
# push2his.eastmoney.com can be reset by the network layer; sibling hosts
# serve the same K-line API. Remember the working host to avoid retrying a dead one.
EM_KLINE_HOSTS = ["push2his.eastmoney.com", "push2test.eastmoney.com", "push2highdec.eastmoney.com"]
_WORKING_KLINE_HOST = None

# Verified against the Eastmoney K-line endpoint on 2026-12-11.
# None => no K-line series available on Eastmoney (show an en dash in UI).
INDEX_SECID = {
    "SPX.GI": "100.SPX", "NDX.GI": "100.NDX", "DJI.GI": "100.DJIA",
    "GDAXI.GI": "100.GDAXI", "FCHI.GI": "100.FCHI", "FTSE.GI": "100.FTSE",
    "N225.GI": "100.N225", "TOPIX.T": None,
    "KS11.GI": "100.KS11", "NIFTY.GI": None,
    "000001.SH": "1.000001", "000300.SH": "1.000300", "000905.SH": "1.000905",
    "000852.SH": "1.000852", "932000.CSI": "2.932000",
    "399006.SZ": "0.399006", "000688.SH": "1.000688",
    "HSI.HK": "100.HSI", "HSTECH.HK": "124.HSTECH", "HSCE.HK": "100.HSCEI",
}


def now_cn():
    return datetime.now(TZ)


def kline(secid, lmt=30, tries=10):
    """Return list of closes (oldest->newest) + last date, or (None, None)."""
    global _WORKING_KLINE_HOST
    path = ("/api/qt/stock/kline/get?"
            f"secid={secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56"
            f"&klt=101&fqt=1&end=20500101&lmt={lmt}")
    hosts = ([_WORKING_KLINE_HOST] if _WORKING_KLINE_HOST else EM_KLINE_HOSTS)
    for host in hosts:
        url = "https://" + host + path
        for _ in range(tries if _WORKING_KLINE_HOST else 2):
            try:
                r = subprocess.run(["curl", "-sS", "-m", "20", url, "-H",
                                    "Referer: https://quote.eastmoney.com/"],
                                   capture_output=True, timeout=24)
                if r.returncode == 0 and r.stdout:
                    d = json.loads(r.stdout.decode("utf-8", "replace"))
                    data = d.get("data")
                    if data and data.get("klines"):
                        _WORKING_KLINE_HOST = host
                        closes, last_date = [], ""
                        for line in data["klines"]:
                            parts = line.split(",")
                            try:
                                closes.append(float(parts[2]))
                                last_date = parts[0]
                            except (ValueError, IndexError):
                                pass
                        return closes, last_date
            except Exception:
                pass
            time.sleep(1.2)
    return None, None


def returns_from_closes(closes):
    if not closes or len(closes) < 21:
        return None, None
    c = closes[-1]
    r5 = (c / closes[-6] - 1) * 100 if len(closes) >= 6 else None
    r20 = (c / closes[-21] - 1) * 100 if len(closes) >= 21 else None
    return (round(r5, 2) if r5 is not None else None,
            round(r20, 2) if r20 is not None else None)


def resolve_stock_secid(code, us):
    """Probe market prefixes to find the secid that yields a K-line series."""
    if us:
        candidates = ["105." + code, "106." + code, "107." + code]
    else:
        c = str(code)
        # SH: 6xx/9xx/688; SZ: 0xx/3xx; BSE: 8xx/4xx -> 0.
        mkt = "1" if c[:1] in ("6", "9") else "0"
        candidates = [mkt + "." + c, ("1" if mkt == "0" else "0") + "." + c]
    for sid in candidates:
        closes, last_date = kline(sid, tries=6)
        if closes and len(closes) >= 21:
            return sid, closes, last_date
    return None, None, None


def collect():
    data = {}
    failed = []

    # --- indices from board.json ---
    board = json.load(open(BOARD, encoding="utf-8"))
    for sec in ("global_equities", "china_equities"):
        for group in (board.get(sec) or {}).get("groups") or []:
            for row in group.get("rows") or []:
                code = row.get("code")
                if not code or code in data:
                    continue
                sid = INDEX_SECID.get(code, "__missing__")
                if sid is None:             # verified unavailable
                    data[code] = {"chg5d": None, "chg20d": None, "secid": None, "asof": None}
                    continue
                if sid == "__missing__":    # unknown code -> probe as index guess
                    failed.append("INDEX:" + code)
                    data[code] = {"chg5d": None, "chg20d": None, "secid": None, "asof": None}
                    continue
                closes, last_date = kline(sid)
                if closes:
                    r5, r20 = returns_from_closes(closes)
                    data[code] = {"chg5d": r5, "chg20d": r20,
                                  "secid": sid, "asof": last_date}
                    if r5 is None:
                        failed.append("IDX-SHORT:" + code)
                else:
                    data[code] = {"chg5d": None, "chg20d": None, "secid": sid, "asof": None}
                    failed.append("IDX:" + code)
                print(f"  index {code:12s} sid={sid:12s} 5d={data[code]['chg5d']} 20d={data[code]['chg20d']}")

    # --- individual stocks from extra.json movers ---
    extra = json.load(open(EXTRA, encoding="utf-8"))
    movers = (extra or {}).get("movers") or {}
    seen = set()
    for key in ("cn_gainers", "cn_losers", "cn_largecap", "us_gainers", "us_losers", "us_largecap"):
        us = key.startswith("us_")
        for row in movers.get(key) or []:
            code = str(row.get("code", ""))
            if not code or code in seen:
                continue
            seen.add(code)
            sid, closes, last_date = resolve_stock_secid(code, us)
            if closes:
                r5, r20 = returns_from_closes(closes)
                data[code] = {"chg5d": r5, "chg20d": r20,
                              "secid": sid, "asof": last_date}
                if r5 is None:
                    failed.append("STK-SHORT:" + code)
            else:
                data[code] = {"chg5d": None, "chg20d": None, "secid": None, "asof": None}
                failed.append("STK:" + code)
            print(f"  stock {code:10s} sid={str(sid):12s} 5d={data[code]['chg5d']} 20d={data[code]['chg20d']}")

    payload = {
        "asof": now_cn().strftime("%Y-%m-%d %H:%M"),
        "source_en": "Eastmoney historical K-line (5d/20d close-to-close)",
        "source_zh": "东方财富历史K线（5日/20日收盘价对比）",
        "data": data,
        "failed": failed,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    ok5 = sum(1 for v in data.values() if v.get("chg5d") is not None)
    print(f"\nWrote {OUT}: {ok5}/{len(data)} instruments have 5D/20D returns")
    if failed:
        print("  no data: " + ", ".join(failed))


if __name__ == "__main__":
    collect()
