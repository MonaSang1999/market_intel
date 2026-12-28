#!/usr/bin/env python3
"""Build the cross-market sector snapshot used by the Market Board.

China: read data/sectors_cn.json, refreshed by the daily WorkBuddy automation
       through iFinD (the official SW feed is not stable enough to script).
US:     fetch public Eastmoney daily bars for liquid GICS-sector and technology
       ETFs. These are explicitly ETF proxies, not official S&P sector indices.

US amount is the daily traded value reported by Eastmoney (USD), converted to
CNY 100 million with the latest USD/CNY in data/latest.json. 5D/20D are close
returns over the previous 5/20 trading sessions. Missing values stay null.

Run: python3 scripts/fetch_sectors.py
"""
import json
import os
import subprocess
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "sectors.json")
TZ = timezone(timedelta(hours=8))
HOSTS = ["push2his.eastmoney.com", "push2test.eastmoney.com", "push2highdec.eastmoney.com"]

# Liquid, publicly quoted sector / technology ETF proxies.
US_SECTORS = [
    ("XLC", "107", "Communication services", "通信服务"),
    ("XLK", "107", "Information technology", "信息技术"),
    ("IGV", "107", "Software", "软件"),
    ("SOXX", "105", "Semiconductors", "半导体"),
    ("AIQ", "105", "Artificial intelligence & big data", "人工智能与大数据"),
    ("XLY", "107", "Consumer discretionary", "可选消费"),
    ("XLP", "107", "Consumer staples", "必需消费"),
    ("XLE", "107", "Energy", "能源"),
    ("XLF", "107", "Financials", "金融"),
    ("XLV", "107", "Health care", "医疗保健"),
    ("XLI", "107", "Industrials", "工业"),
    ("XLB", "107", "Materials", "原材料"),
    ("XLRE", "107", "Real estate", "房地产"),
    ("XLU", "107", "Utilities", "公用事业"),
]


def load(name, default=None):
    path = os.path.join(DATA, name)
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(name, value):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)


def fetch_bars(code, market, limit=22):
    path = ("/api/qt/stock/kline/get?secid=" + market + "." + code +
            "&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57"
            "&klt=101&fqt=1&end=20500101&lmt=" + str(limit))
    for host in HOSTS:
        try:
            r = subprocess.run(["curl", "-sS", "-m", "18", "https://" + host + path,
                                "-H", "Referer: https://quote.eastmoney.com/"],
                               capture_output=True, timeout=22)
            if r.returncode != 0 or not r.stdout:
                continue
            payload = json.loads(r.stdout.decode("utf-8", "replace"))
            data = payload.get("data") or {}
            bars = []
            for line in data.get("klines") or []:
                p = line.split(",")
                if len(p) < 7:
                    continue
                bars.append({"date": p[0], "close": float(p[2]),
                             "amount_usd": float(p[6])})
            if bars:
                return bars
        except Exception:
            pass
        time.sleep(0.4)
    return []


def usd_cny(latest):
    # latest.json stores USD/CNY under fx id CNY with base USD.
    for row in latest.get("fx") or []:
        if row.get("id") == "CNY" and row.get("base") == "USD" and row.get("value"):
            return float(row["value"]), row.get("date")
    # Public ECB reference-rate fallback; never invent a conversion rate.
    try:
        r = subprocess.run(["curl", "-sS", "-m", "15",
                            "https://api.frankfurter.app/latest?from=USD&to=CNY"],
                           capture_output=True, timeout=18)
        data = json.loads(r.stdout.decode("utf-8", "replace"))
        rate = (data.get("rates") or {}).get("CNY")
        if rate:
            return float(rate), data.get("date")
    except Exception:
        pass
    return None, None


def main():
    latest = load("latest.json", {}) or {}
    cn = load("sectors_cn.json", {}) or {}
    previous = load("sectors.json", {}) or {}
    previous_rows = {}
    for g in (previous.get("us") or {}).get("groups") or []:
        for row in g.get("rows") or []:
            previous_rows[row.get("code")] = row
    fx, fx_date = usd_cny(latest)
    rows, failures, retained = [], [], []
    dates = []
    for code, market, en, zh in US_SECTORS:
        bars = fetch_bars(code, market)
        if len(bars) < 22:
            failures.append(code)
            old = previous_rows.get(code)
            if old and previous.get("us", {}).get("asof"):
                rows.append(old)
                retained.append(code)
            continue
        last, prev1, prev5, prev20 = bars[-1], bars[-2], bars[-6], bars[-21]
        dates.append(last["date"])
        rows.append({
            "en": en, "zh": zh, "code": code,
            "value": round(last["close"], 3),
            "chg": round((last["close"] / prev1["close"] - 1) * 100, 3),
            "turnover": round(last["amount_usd"] * fx / 1e8, 2) if fx else None,
            "chg5d": round((last["close"] / prev5["close"] - 1) * 100, 2),
            "chg20d": round((last["close"] / prev20["close"] - 1) * 100, 2),
        })

    fx_text = f"{fx:.4f}" + (f" ({fx_date})" if fx_date else "") if fx else "unavailable"
    us = {
        "asof": max(dates) if dates else None,
        "source_en": "Eastmoney daily bars · US sector / technology ETF proxies",
        "source_zh": "东方财富日线 · 美国行业/科技 ETF 代理",
        "note_en": "ETF proxies, not official S&P GICS sector indices. Last price is USD; turnover is ETF traded value converted to CNY 100 million at USD/CNY " + fx_text + ". Software, semiconductors and AI overlap with the technology sector.",
        "note_zh": "使用 ETF 代理，不是标普官方 GICS 行业指数。最新价为美元；成交额为 ETF 当日成交金额按美元兑人民币 " + fx_text + " 折算为亿元；汇率缺失时成交额留空。软件、半导体和 AI 与信息技术行业重叠，不可加总。",
        "fx_usd_cny": fx,
        "fx_asof": fx_date,
        "failed": failures,
        "retained_previous": retained,
        "groups": [{"en": "United States · GICS sectors & technology ETFs", "zh": "美国 · GICS 行业与科技 ETF", "rows": rows}],
    }
    if retained:
        us["note_en"] += " Previous values retained for: " + ", ".join(retained) + "."
        us["note_zh"] += " 以下标的本次保留上次值：" + "、".join(retained) + "。"
    result = {
        "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
        "china": cn,
        "us": us,
    }
    save("sectors.json", result)
    print("Wrote data/sectors.json")
    print("China rows:", sum(len(g.get("rows") or []) for g in cn.get("groups") or []), "asof", cn.get("asof"))
    print("US rows:", len(rows), "asof", us.get("asof"), "failed", failures)


if __name__ == "__main__":
    main()
