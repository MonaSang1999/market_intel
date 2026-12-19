#!/usr/bin/env python3
"""Retry only the instruments that failed in fetch_returns.py, with heavier retries."""
import json
import os
import subprocess
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "returns.json")
TZ = timezone(timedelta(hours=8))
HOSTS = ["push2test.eastmoney.com", "push2highdec.eastmoney.com",
         "push2his.eastmoney.com", "48.push2his.eastmoney.com",
         "33.push2his.eastmoney.com", "63.push2his.eastmoney.com"]

INDEX_SECID = {"000001.SH": "1.000001", "TOPIX.T": None, "NIFTY.GI": None}

# Known-good secid overrides for stocks that the prefix probe missed.
STOCK_SECID = {
    "300577": "0.300577", "301222": "0.301222",
    "601988": "1.601988", "601857": "1.601857",
    "TOPP": "105.TOPP", "NACB": "105.NACB",
    "MSFT": "105.MSFT", "TSM": "105.TSM",
}


def kline(secid, tries=20):
    for i in range(tries):
        host = HOSTS[i % len(HOSTS)]
        url = (f"https://{host}/api/qt/stock/kline/get?"
               f"secid={secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56"
               "&klt=101&fqt=1&end=20500101&lmt=30")
        try:
            r = subprocess.run(["curl", "-sS", "-m", "20", url, "-H",
                                "Referer: https://quote.eastmoney.com/"],
                               capture_output=True, timeout=24)
            if r.returncode == 0 and r.stdout:
                d = json.loads(r.stdout.decode("utf-8", "replace"))
                data = d.get("data")
                if data and data.get("klines"):
                    closes, last = [], ""
                    for line in data["klines"]:
                        p = line.split(",")
                        try:
                            closes.append(float(p[2])); last = p[0]
                        except (ValueError, IndexError):
                            pass
                    return closes, last
        except Exception:
            pass
        time.sleep(1.0)
    return None, None


def rets(closes):
    if not closes or len(closes) < 21:
        return None, None
    c = closes[-1]
    return round((c / closes[-6] - 1) * 100, 2), round((c / closes[-21] - 1) * 100, 2)


def main():
    payload = json.load(open(OUT, encoding="utf-8"))
    data = payload["data"]
    targets = [k for k, v in data.items() if v.get("chg5d") is None
               and k not in ("TOPIX.T", "NIFTY.GI")]
    print("retry targets:", targets)
    fixed, still = [], []
    for code in targets:
        if code in INDEX_SECID and INDEX_SECID[code] is None:
            continue
        sid = INDEX_SECID.get(code) or STOCK_SECID.get(code)
        if not sid:
            still.append(code); continue
        closes, last = kline(sid)
        if closes:
            r5, r20 = rets(closes)
            data[code] = {"chg5d": r5, "chg20d": r20, "secid": sid, "asof": last}
            fixed.append(code)
            print(f"  FIXED {code:12s} {sid:12s} 5d={r5} 20d={r20}")
        else:
            still.append(code)
            print(f"  STILL FAIL {code} {sid}")
    payload["data"] = data
    payload["asof"] = datetime.now(TZ).strftime("%Y-%m-%d %H:%M")
    payload["failed"] = still + ["TOPIX.T", "NIFTY.GI"]
    json.dump(payload, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    ok = sum(1 for v in data.values() if v.get("chg5d") is not None)
    print(f"\nWrote {OUT}: {ok}/{len(data)} ok; still missing: {still}")


if __name__ == "__main__":
    main()
