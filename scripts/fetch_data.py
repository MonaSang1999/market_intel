#!/usr/bin/env python3
"""Fetch public market & macro data into data/latest.json.

Sources (all keyless / public):
  - Eastmoney push2   : global indices, commodities, FX, dollar index
  - FRED (St. Louis Fed): Treasury yields, VIX, credit spreads, US macro, history
  - Frankfurter (ECB) : FX cross rates
  - World Bank API    : regional GDP growth & inflation
"""

import csv
import io
import json
import os
import subprocess
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "latest.json")
UA = None  # FRED hangs on browser UAs; use curl default unless a source needs one
TZ = timezone(timedelta(hours=8))

STATUS = {"ok": [], "failed": []}


def now_cn():
    return datetime.now(TZ)


def get(url, timeout=18, headers=None):
    """Fetch via curl with HTTP/1.1 - avoids the HTTP/2 stream errors from FRED."""
    cmd = ["curl", "-sS", "-L", "--http1.1", "-m", str(timeout)]
    if UA:
        cmd += ["-A", UA]
    for k, v in (headers or {}).items():
        cmd += ["-H", f"{k}: {v}"]
    cmd.append(url)
    for attempt in range(3):
        try:
            r = subprocess.run(cmd, capture_output=True, timeout=timeout + 4)
            if r.returncode == 0 and r.stdout:
                txt = r.stdout.decode("utf-8", "replace")
                if not txt.lstrip().startswith("<html") and not txt.lstrip().startswith("<!DOCTYPE"):
                    return txt
        except Exception:
            pass
        if attempt < 2:
            time.sleep(1.2 * (attempt + 1))
    print(f"  [warn] fetch failed {url[:90]}", file=sys.stderr)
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


def load_previous():
    try:
        with open(OUT, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def preserve(key, fresh, prev, id_key="id"):
    """Keep the last good snapshot when a source is temporarily unavailable."""
    if fresh:
        return fresh
    old = (prev or {}).get(key) or []
    if old:
        for row in old:
            row["stale"] = True
        print(f"  [preserve] {key}: kept {len(old)} previous rows", file=sys.stderr)
    return old


# ---------------------------------------------------------------- Eastmoney
EM_INDEX_SECIDS = [
    "100.DJIA", "100.NDX", "100.SPX", "100.N225", "100.HSI",
    "100.FTSE", "100.GDAXI", "1.000001", "0.399001", "0.399006",
]
EM_ASSET_SECIDS = ["101.GC00Y", "102.CL00Y", "133.USDCNH", "100.UDI"]
# Fund/ETF: China-listed ETFs (all liquid) + the US ETFs Eastmoney exposes.
EM_ETF_SECIDS = [
    "1.510300", "1.510050", "0.159915", "1.511010", "1.518880",  # China
    "105.QQQ", "105.TLT",                                          # US
]

EM_NAMES = {
    "DJIA": ("Dow Jones Industrial Average", "道琼斯工业平均指数", "us"),
    "NDX": ("Nasdaq 100", "纳斯达克100指数", "us"),
    "SPX": ("S&P 500", "标普500指数", "us"),
    "N225": ("Nikkei 225", "日经225指数", "asia"),
    "HSI": ("Hang Seng Index", "恒生指数", "asia"),
    "FTSE": ("FTSE 100", "英国富时100指数", "europe"),
    "GDAXI": ("DAX 40", "德国DAX指数", "europe"),
    "000001": ("Shanghai Composite", "上证指数", "asia"),
    "399001": ("Shenzhen Component", "深证成指", "asia"),
    "399006": ("ChiNext", "创业板指", "asia"),
    "GC00Y": ("COMEX Gold", "COMEX黄金", "commodity"),
    "CL00Y": ("NYMEX WTI Crude", "WTI原油", "commodity"),
    "USDCNH": ("USD / offshore CNY", "美元兑离岸人民币", "fx"),
    "UDI": ("US Dollar Index", "美元指数", "fx"),
    "510300": ("CSI 300 ETF (China)", "沪深300ETF", "etf"),
    "510050": ("SSE 50 ETF (China)", "上证50ETF", "etf"),
    "159915": ("ChiNext ETF (China)", "创业板ETF", "etf"),
    "511010": ("CGB ETF (China)", "国债ETF", "etf"),
    "518880": ("Gold ETF (China)", "黄金ETF", "etf"),
    "QQQ": ("Invesco QQQ Trust", "纳斯达克100ETF（美国）", "etf"),
    "TLT": ("iShares 20+Y Treasury", "美国20年期国债ETF", "etf"),
}

# Alternative assets from keyless public endpoints.
ALT_COINS = [("BTC", "Bitcoin", "比特币"), ("ETH", "Ethereum", "以太坊")]
# Extra monthly macro series that are genuinely current (not 2025 placeholders).
COUNTRY_MONTHLY = {
    "USA": [("CPI_YOY", "CPI YoY", "CPI同比"), ("PCE_YOY", "PCE YoY", "PCE同比"),
            ("PAYEMS", "Nonfarm payrolls (m/m)", "非农就业（月度变化）"),
            ("UNRATE", "Unemployment rate", "失业率"),
            ("GFDEGDQ188S", "Debt / GDP", "债务占GDP比重")],
    "EAQ": [("EZ_HICP_YOY", "Euro area HICP YoY", "欧元区HICP同比")],
    "JPN": [("JP_UNRATE", "Japan unemployment", "日本失业率")],
    "CHN": [],
}


# push2.eastmoney.com can be reset by the network layer; sibling hosts serve
# the same API. Try each until one returns a payload.
EM_HOSTS = ["push2.eastmoney.com", "push2test.eastmoney.com", "push2highdec.eastmoney.com"]


def fetch_eastmoney(secids):
    path = ("/api/qt/ulist.np/get?fltt=2&secids="
            + ",".join(secids)
            + "&fields=f1,f2,f3,f4,f12,f13,f14")
    data = None
    for host in EM_HOSTS:
        data = get_json("https://" + host + path,
                        headers={"Referer": "https://quote.eastmoney.com/", "User-Agent": "Mozilla/5.0"})
        if data and data.get("data") and data["data"].get("diff"):
            break
    if not data or not data.get("data") or not data["data"].get("diff"):
        return []
    out = []
    for d in data["data"]["diff"]:
        code = str(d.get("f12", ""))
        price, pct, chg = d.get("f2"), d.get("f3"), d.get("f4")
        if not isinstance(price, (int, float)):
            continue
        en, zh, region = EM_NAMES.get(code, (d.get("f14", code), d.get("f14", code), "other"))
        out.append({
            "id": code,
            "name_en": en,
            "name_zh": zh,
            "region": region,
            "price": price,
            "change": chg if isinstance(chg, (int, float)) else None,
            "change_pct": pct if isinstance(pct, (int, float)) else None,
            "asof": now_cn().strftime("%Y-%m-%d %H:%M"),
        })
    return out


# --------------------------------------------------------------- crypto (Coinbase)
def fetch_crypto():
    """FRED H.45 is the primary source: keyless, reliable and includes history.
    Coinbase is used only as a live supplement when reachable."""
    out = []
    fred_ids = {"BTC": "CBBTCUSD", "ETH": "CBETHUSD"}
    for cid, en, zh in ALT_COINS:
        s = fetch_fred(fred_ids[cid])
        if s:
            hist = s[-30:]
            out.append({"id": cid + "-USD", "name_en": en + " / USD", "name_zh": zh + "兑美元",
                        "price": round(s[-1]["v"], 2), "date": s[-1]["d"],
                        "asof": s[-1]["d"], "history": hist})
            mark("FRED:" + fred_ids[cid], True)
        else:
            # Live fallback from Coinbase if FRED is unavailable.
            d = get_json("https://api.coinbase.com/v2/prices/" + cid + "-USD/spot", timeout=15)
            try:
                v = round(float(d["data"]["amount"]), 2)
                out.append({"id": cid + "-USD", "name_en": en + " / USD", "name_zh": zh + "兑美元",
                            "price": v, "asof": now_cn().strftime("%Y-%m-%d %H:%M")})
                mark("Coinbase:" + cid, True)
            except (TypeError, KeyError, ValueError):
                mark("FRED:" + fred_ids[cid], False)
    return out


# ---------------------------------------------------- extra monthly macro by country
def fetch_country_monthly(fred_by_id):
    """Current monthly macro where a genuinely up-to-date public series exists."""
    out = {}
    # US: reuse the already-fetched FRED points.
    for code, specs in COUNTRY_MONTHLY.items():
        rows = []
        for sid, en, zh in specs:
            x = fred_by_id.get(sid)
            if not x:
                continue
            if sid == "PAYEMS":
                v = x.get("change")
                shown = sign_text(v, 0) + "k" if v is not None else None
                hist = x.get("history") or []
                rows.append({"id": sid, "name_en": en, "name_zh": zh,
                             "value": v, "shown": shown, "date": x.get("date"), "unit": "k"})
            else:
                rows.append({"id": sid, "name_en": en, "name_zh": zh,
                             "value": x.get("value"), "shown": str(round(x.get("value"), 2)) + "%",
                             "date": x.get("date"), "unit": "%"})
        out[code] = rows
    # Euro area HICP year-over-year from the index level.
    ezip = fetch_fred("CP0000EZ19M086NEST", (now_cn() - timedelta(days=800)).strftime("%Y-%m-%d"))
    if len(ezip) >= 13:
        yoy = round((ezip[-1]["v"] / ezip[-13]["v"] - 1) * 100, 2)
        mark("FRED:CP0000EZ19M086NEST", True)
        out.setdefault("EAQ", []).insert(0, {
            "id": "EZ_HICP_YOY", "name_en": "Euro area HICP YoY", "name_zh": "欧元区HICP同比",
            "value": yoy, "shown": str(yoy) + "%", "date": ezip[-1]["d"], "unit": "%"})
    else:
        mark("FRED:CP0000EZ19M086NEST", False)
    # Japan unemployment rate (current, in percent).
    jpun = fred_point("LRHUTTTTJPM156S")
    if jpun:
        jpun.update({"name_en": "Japan unemployment", "name_zh": "日本失业率"})
        out.setdefault("JPN", []).insert(0, {
            "id": "JP_UNRATE", "name_en": "Japan unemployment", "name_zh": "日本失业率",
            "value": jpun["value"], "shown": str(jpun["value"]) + "%",
            "date": jpun["date"], "unit": "%"})
    return out


def sign_text(v, dp):
    return ("+" if v > 0 else "") + str(round(v, dp))


# ---------------------------------------------------------------------- FRED
def fetch_fred(series_id, start_date=None):
    if start_date is None:
        start_date = (now_cn() - timedelta(days=150)).strftime("%Y-%m-%d")
    url = ("https://fred.stlouisfed.org/graph/fredgraph.csv?id="
           + urllib.parse.quote(series_id)
           + "&cosd=" + start_date)
    txt = get(url, timeout=30)
    if not txt or not txt.lstrip().startswith("observation_date"):
        return []
    rows = []
    for r in csv.DictReader(io.StringIO(txt)):
        key = "observation_date"
        raw = r.get(series_id) or r.get("\ufeff" + series_id)
        if raw in (None, "", ".", "NA"):
            continue
        try:
            rows.append({"d": r.get(key), "v": float(raw)})
        except (TypeError, ValueError):
            continue
    return rows


def fred_point(series_id, start_date=None):
    s = fetch_fred(series_id, start_date)
    if not s:
        mark("FRED:" + series_id, False)
        return None
    mark("FRED:" + series_id, True)
    prev = s[-2]["v"] if len(s) > 1 else None
    return {
        "id": series_id,
        "value": s[-1]["v"],
        "date": s[-1]["d"],
        "prev": prev,
        "change": round(s[-1]["v"] - prev, 4) if prev is not None else None,
        "history": s[-30:],
    }


FRED_SERIES = [
    ("DGS2", "2Y Treasury Yield", "2年期美债收益率", "rates"),
    ("DGS10", "10Y Treasury Yield", "10年期美债收益率", "rates"),
    ("DFEDTARU", "Fed Funds Target", "联邦基金目标利率", "rates"),
    ("VIXCLS", "VIX Volatility Index", "VIX波动率指数", "volatility"),
    ("BAMLC0A0CM", "IG Credit Spread", "投资级信用利差", "credit"),
    ("BAMLH0A0HYM2", "HY Credit Spread", "高收益信用利差", "credit"),
    ("DTWEXBGS", "Dollar Broad Index", "美元广义指数", "fx"),
    ("UNRATE", "US Unemployment", "美国失业率", "macro"),
    ("PAYEMS", "US Nonfarm Payrolls", "美国非农就业人数", "macro"),
    ("PCEPI", "US PCE Price Index", "美国PCE价格指数", "macro"),
    ("GFDEGDQ188S", "US Debt / GDP", "美国债务占GDP比重", "macro"),
    ("DCOILWTICO", "WTI Crude (spot)", "WTI原油现货", "commodity"),
    ("DCOILBRENTEU", "Brent Crude", "布伦特原油", "commodity"),
    ("SP500", "S&P 500 (FRED)", "标普500（FRED）", "equity"),
    ("NASDAQCOM", "Nasdaq Composite", "纳斯达克综合指数", "equity"),
    ("DJIA", "Dow Jones (FRED)", "道琼斯（FRED）", "equity"),
    ("NIKKEI225", "Nikkei 225 (FRED)", "日经225（FRED）", "equity"),
]


def fetch_fred_all():
    # FRED throttles concurrent requests from the same IP - fetch serially.
    out = []
    for sid, en, zh, cat in FRED_SERIES:
        p = fred_point(sid)
        if p:
            p.update({"name_en": en, "name_zh": zh, "category": cat})
            out.append(p)
    # 10Y - 2Y curve
    by = {x["id"]: x for x in out}
    if "DGS10" in by and "DGS2" in by:
        v = round(by["DGS10"]["value"] - by["DGS2"]["value"], 3)
        out.append({
            "id": "T10Y2Y", "name_en": "10Y-2Y Curve", "name_zh": "10年-2年期限利差",
            "category": "rates", "value": v, "date": by["DGS10"]["date"],
            "prev": None, "change": None, "history": [], "computed": True,
        })
    # CPI year-over-year from the index level
    cpi = fetch_fred("CPIAUCSL", (now_cn() - timedelta(days=800)).strftime("%Y-%m-%d"))
    if len(cpi) >= 13:
        yoy = round((cpi[-1]["v"] / cpi[-13]["v"] - 1) * 100, 2)
        mark("FRED:CPIAUCSL", True)
        out.append({
            "id": "CPI_YOY", "name_en": "US CPI YoY", "name_zh": "美国CPI同比",
            "category": "macro", "value": yoy, "date": cpi[-1]["d"],
            "prev": None, "change": None, "history": [], "computed": True,
        })
    else:
        mark("FRED:CPIAUCSL", False)
    # PCE year-over-year from the index level
    pce = fetch_fred("PCEPI", (now_cn() - timedelta(days=800)).strftime("%Y-%m-%d"))
    if len(pce) >= 13:
        yoy = round((pce[-1]["v"] / pce[-13]["v"] - 1) * 100, 2)
        mark("FRED:PCEPI", True)
        out.append({
            "id": "PCE_YOY", "name_en": "US PCE YoY", "name_zh": "美国PCE同比",
            "category": "macro", "value": yoy, "date": pce[-1]["d"],
            "prev": None, "change": None, "history": [], "computed": True,
        })
    else:
        mark("FRED:PCEPI", False)
    # Nonfarm payrolls: monthly change in thousands
    nfp = next((x for x in out if x["id"] == "PAYEMS"), None)
    if nfp and nfp.get("change") is not None:
        nfp["name_en"] = "US Nonfarm Payrolls (monthly change)"
        nfp["name_zh"] = "美国非农就业（月度变化）"
        nfp["unit"] = "thousand"
    return out


# ---------------------------------------------------------------- Yield curves
# US Treasury par yield curve: full set of constant-maturity tenors from FRED.
US_CURVE = [
    ("DGS1MO", "1M"), ("DGS3MO", "3M"), ("DGS6MO", "6M"), ("DGS1", "1Y"),
    ("DGS2", "2Y"), ("DGS3", "3Y"), ("DGS5", "5Y"), ("DGS7", "7Y"),
    ("DGS10", "10Y"), ("DGS20", "20Y"), ("DGS30", "30Y"),
]

# Other economies: only sparse public keyless tenor points are reliably available.
# These are OECD long-term government bond yields (monthly) hosted on FRED.
# We label the coverage honestly rather than fabricate intermediate tenors.
OTHER_CURVE = {
    "CHN": [("IRLTLT01CNM156N", "10Y", "OECD long-term govt bond yield (monthly)")],
    "EAQ": [("IRLTLT01DEM156N", "10Y", "Germany 10Y govt bond yield (OECD, monthly)"),
            ("IRLTLT01EZM156N", "10Y", "Euro area long-term govt bond yield (OECD, monthly)")],
    "JPN": [("IRLTLT01JPM156N", "10Y", "Japan long-term govt bond yield (OECD, monthly)")],
}


def fetch_yield_curves(fred_by_id):
    """Build a yield-curve object per economy from real public data."""
    out = {}
    start = (now_cn() - timedelta(days=60)).strftime("%Y-%m-%d")

    # --- United States: full 11-tenor curve, reuse points already fetched ---
    us_points = []
    for sid, tenor in US_CURVE:
        p = fred_by_id.get(sid)
        if not p or p.get("value") is None:
            # try a fresh fetch if it was missing from the main series
            s = fetch_fred(sid, start)
            if s:
                p = {"value": s[-1]["v"], "date": s[-1]["d"]}
            else:
                p = None
        if p:
            us_points.append({"tenor": tenor, "value": round(float(p["value"]), 3),
                              "date": p.get("date", "")})
    if us_points:
        d0 = us_points[-1].get("date", "")
        out["USA"] = {
            "name_en": "US Treasury yield curve", "name_zh": "美国国债收益率曲线",
            "source": "FRED · H.15 constant maturity", "source_zh": "FRED · H.15 固定期限",
            "date": d0, "coverage": "full", "points": us_points,
        }

    # --- Other economies: sparse real anchors ---
    for code, series_list in OTHER_CURVE.items():
        pts = []
        seen = set()
        asof = ""
        for sid, tenor, label in series_list:
            s = fetch_fred(sid, (now_cn() - timedelta(days=400)).strftime("%Y-%m-%d"))
            if s and tenor not in seen:
                seen.add(tenor)
                asof = s[-1]["d"]
                pts.append({"tenor": tenor, "value": round(s[-1]["v"], 3),
                            "date": s[-1]["d"], "note": label})
        if pts:
            names = {"CHN": ("China government bond yield", "中国国债收益率"),
                     "EAQ": ("Euro area / Germany bond yield", "欧元区／德国国债收益率"),
                     "JPN": ("Japan government bond yield", "日本国债收益率")}
            out[code] = {
                "name_en": names[code][0], "name_zh": names[code][1],
                "source": "OECD via FRED (monthly)", "source_zh": "OECD 经 FRED（月度）",
                "date": asof, "coverage": "limited", "points": pts,
            }
        else:
            out[code] = {"coverage": "none", "points": []}
    return out


# ---------------------------------------------------------------- Frankfurter
FX_LABELS = {
    "EUR": ("EUR / USD", "欧元兑美元"),
    "JPY": ("USD / JPY", "美元兑日元"),
    "GBP": ("GBP / USD", "英镑兑美元"),
    "CNY": ("USD / CNY", "美元兑人民币"),
    "AUD": ("AUD / USD", "澳元兑美元"),
}
INVERTED = ("EUR", "GBP", "AUD")  # quoted as USD per unit -> invert


def _conv(k, v):
    return round(1 / v, 4) if k in INVERTED else round(v, 4)


def fetch_fx():
    syms = ",".join(FX_LABELS)
    latest = get_json("https://api.frankfurter.dev/v1/latest?base=USD&symbols=" + syms)
    start = (now_cn() - timedelta(days=14)).strftime("%Y-%m-%d")
    series = get_json("https://api.frankfurter.dev/v1/" + start + "..?base=USD&symbols=" + syms)
    if not latest or not latest.get("rates"):
        mark("Frankfurter", False)
        return []
    mark("Frankfurter", bool(series and series.get("rates")))
    out = []
    for k, v in latest["rates"].items():
        en, zh = FX_LABELS.get(k, (f"USD / {k}", f"美元兑{k}"))
        hist = []
        if series and series.get("rates"):
            for date, rates in sorted(series["rates"].items()):
                if k in rates:
                    hist.append({"d": date, "v": _conv(k, rates[k])})
        value = _conv(k, v)
        chg1, chg5 = None, None
        if len(hist) >= 2:
            chg1 = round((value / hist[-2]["v"] - 1) * 100, 3)
        if len(hist) >= 6:
            chg5 = round((value / hist[-6]["v"] - 1) * 100, 3)
        out.append({
            "id": k, "name_en": en, "name_zh": zh,
            "value": value, "date": latest.get("date", ""), "base": "USD",
            "change_pct_1d": chg1, "change_pct_5d": chg5, "history": hist,
        })
    return out


# ---------------------------------------------------------------- World Bank
WB_COUNTRIES = [("USA", "United States", "美国"), ("CHN", "China", "中国"),
                ("EMU", "Euro area", "欧元区"), ("JPN", "Japan", "日本")]
WB_INDICATORS = [("NY.GDP.MKTP.KD.ZG", "GDP growth", "GDP增速", "%"),
                 ("FP.CPI.TOTL.ZG", "Inflation CPI", "CPI通胀", "%"),
                 ("SL.UEM.TOTL.ZS", "Unemployment", "失业率", "%")]


def fetch_worldbank():
    out = []
    for code, en, zh in WB_COUNTRIES:
        row = {"code": code, "name_en": en, "name_zh": zh, "metrics": []}
        for ind, ien, izh, unit in WB_INDICATORS:
            url = ("https://api.worldbank.org/v2/country/" + code + "/indicator/" + ind
                   + "?format=json&per_page=8&date=2018:2026")
            d = get_json(url)
            vals = []
            if d and isinstance(d, list) and len(d) > 1 and isinstance(d[1], list):
                for r in d[1]:
                    if r.get("value") is not None:
                        vals.append({"year": r.get("date"), "value": round(r["value"], 2)})
                # World Bank returns newest first.
                vals.sort(key=lambda x: x["year"], reverse=True)
                mark(f"WB:{code}:{ind}", True)
            else:
                mark(f"WB:{code}:{ind}", False)
            row["metrics"].append({
                "id": ind, "name_en": ien, "name_zh": izh, "unit": unit,
                "latest": vals[0] if vals else None,
                "history": vals[:5],
            })
        out.append(row)
    return out


# ------------------------------------------------------------------- IMF WEO
IMF_COUNTRIES = [("USA", "United States", "美国"), ("CHN", "China", "中国"),
                 ("EAQ", "Euro area", "欧元区"), ("JPN", "Japan", "日本")]
IMF_INDICATORS = [("GGXWDG_NGDP", "debt_gdp", "Debt / GDP", "政府债务/GDP", "%"),
                  ("PCPIPCH", "inflation", "Inflation", "通胀", "%"),
                  ("LUR", "unemployment", "Unemployment", "失业率", "%"),
                  ("NGDP_RPCH", "gdp_growth", "GDP growth", "GDP增速", "%")]


def fetch_imf():
    """IMF WEO public DataMapper — use the latest published year, not a hard-coded 2025."""
    max_year = now_cn().year  # 2026: latest published estimate in the current WEO vintage
    out = []
    for code, en, zh in IMF_COUNTRIES:
        row = {"code": code, "name_en": en, "name_zh": zh, "year": max_year, "metrics": {}}
        for ind, key, ien, izh, unit in IMF_INDICATORS:
            url = ("https://www.imf.org/external/datamapper/api/v1/"
                   + ind + "/" + code)
            d = get_json(url, timeout=25)
            vals = {}
            if d and isinstance(d.get("values"), dict):
                vals = d["values"].get(ind, {}).get(code, {}) or {}
            years = sorted([y for y in vals if y.isdigit() and int(y) <= max_year
                            and vals[y] is not None])
            good = years[-1] if years else None
            hist = [{"year": y, "value": round(vals[y], 2)} for y in years[-5:]]
            row["metrics"][key] = {
                "name_en": ien, "name_zh": izh, "unit": unit,
                "value": round(vals[good], 2) if good else None,
                "year": good,
                "history": hist,
            }
            mark(f"IMF:{code}:{ind}", good is not None)
        out.append(row)
    return out


# ---------------------------------------------------------------------- main
def main():
    print("Fetching public market data ...")
    prev = load_previous()
    payload = {
        "generated_at": now_cn().isoformat(timespec="seconds"),
        "timezone": "Asia/Shanghai",
        "sources": [
            {"name": "Eastmoney", "url": "https://quote.eastmoney.com/", "en": "Global indices, commodities, FX"},
            {"name": "FRED", "url": "https://fred.stlouisfed.org/", "en": "Rates, VIX, credit, US macro"},
            {"name": "Frankfurter / ECB", "url": "https://frankfurter.dev/", "en": "FX cross rates"},
            {"name": "World Bank", "url": "https://worldbank.org/", "en": "Regional macro indicators"},
            {"name": "IMF WEO", "url": "https://www.imf.org/external/datamapper/", "en": "Latest debt, inflation, unemployment by country"},
            {"name": "FRED H.45", "url": "https://fred.stlouisfed.org/", "en": "Bitcoin and ether reference prices"},
        ],
    }

    print("  - Eastmoney quotes")
    idx = fetch_eastmoney(EM_INDEX_SECIDS)
    assets = fetch_eastmoney(EM_ASSET_SECIDS)
    etfs = fetch_eastmoney(EM_ETF_SECIDS)
    mark("Eastmoney:indices", bool(idx))
    mark("Eastmoney:assets", bool(assets))
    mark("Eastmoney:etfs", bool(etfs))
    payload["indices"] = idx
    payload["assets"] = assets
    payload["etfs"] = etfs

    print("  - FRED series")
    payload["fred"] = fetch_fred_all()

    print("  - FX cross rates")
    payload["fx"] = fetch_fx()

    print("  - Coinbase crypto")
    payload["crypto"] = fetch_crypto()

    print("  - World Bank macro")
    payload["regions"] = fetch_worldbank()

    print("  - IMF WEO macro")
    payload["imf"] = fetch_imf()

    print("  - country monthly macro")
    fred_by = {x["id"]: x for x in payload["fred"]}
    payload["country_monthly"] = fetch_country_monthly(fred_by)

    print("  - yield curves")
    payload["yield_curves"] = fetch_yield_curves(fred_by)

    # Keep the last good snapshot for any feed that is temporarily down.
    for key in ("indices", "assets", "etfs", "crypto", "fred", "fx", "regions", "imf"):
        payload[key] = preserve(key, payload.get(key), prev)
    # Yield curves is a dict: keep previous country curves that came back empty.
    yc = payload.get("yield_curves") or {}
    old_yc = (prev or {}).get("yield_curves") or {}
    for ccode, curve in old_yc.items():
        if not (yc.get(ccode) or {}).get("points"):
            yc[ccode] = curve
    payload["yield_curves"] = yc
    # Crypto is a small list: restore individual coins missing from this run.
    old_crypto = {x.get("id"): x for x in ((prev or {}).get("crypto") or [])}
    new_ids = {x.get("id") for x in payload["crypto"]}
    for cid, old in old_crypto.items():
        if cid not in new_ids:
            old = dict(old); old["stale"] = True
            payload["crypto"].append(old)

    payload["status"] = STATUS
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(f"\nWrote {OUT}")
    print(f"  indices={len(idx)} assets={len(assets)} etfs={len(etfs)} crypto={len(payload['crypto'])} "
          f"fred={len(payload['fred'])} fx={len(payload['fx'])} regions={len(payload['regions'])}")
    print(f"  ok={len(STATUS['ok'])} failed={len(STATUS['failed'])}")
    if STATUS["failed"]:
        print("  failed sources: " + ", ".join(STATUS["failed"]))


if __name__ == "__main__":
    main()
