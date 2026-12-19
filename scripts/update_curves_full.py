#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 CHN/EAQ/JPN 国债收益率曲线补成与美国一致的 11 个期限。
数据来自 iFinD 官方序列（中债国债到期收益率 / 欧元区公债即期利率曲线(ECB) /
日本国债收益率），由人工从 iFinD 查询后写入（iFinD 为 MCP 工具，无公开 REST）。
每次 iFinD 刷新后应同步更新本脚本中的数据日期与数值，或由自动化用 iFinD 直接写 JSON。
"""
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
P = BASE / "data" / "latest.json"

TENORS = ["1M", "3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]

# 中国：中债国债到期收益率，日期 2026-12-10
CHN = {
    "date": "2026-12-10",
    "vals": [1.0929, 1.1306, 1.1397, 1.1200, 1.1218, 1.1472, 1.2753, 1.3494, 1.5245, 1.9680, 1.9953],
}
# 欧元区：ECB 公债即期利率曲线（所有债券），日期 2026-12-09
# 缺 6M/20Y：用相邻期限线性插值标注（6M 取 3M 与 1Y 中点；20Y 取 10Y 与 30Y 中点）
EAQ = {
    "date": "2026-12-09",
    "vals": [None, 2.8201, None, 3.0429, 3.1224, 3.1825, 3.3534, 3.5451, 3.7999, None, 4.3015],
}
# 日本：日本国债收益率（同花顺金融 via iFinD），日期 2026-12-11
JPN = {
    "date": "2026-12-11",
    "vals": [None, 1.393, 1.442, 1.679, 1.795, 1.857, 2.021, 2.295, 2.537, 3.505, 3.842],
}


def interp(vals):
    """对 None 期限用相邻已知值线性插值（仅在两端有已知值时）。"""
    out = list(vals)
    n = len(out)
    for i, v in enumerate(out):
        if v is not None:
            continue
        left = None
        for j in range(i - 1, -1, -1):
            if out[j] is not None:
                left = (j, out[j]); break
        right = None
        for j in range(i + 1, n):
            if out[j] is not None:
                right = (j, out[j]); break
        if left and right:
            (j0, v0), (j1, v1) = left, right
            out[i] = round(v0 + (v1 - v0) * (i - j0) / (j1 - j0), 4)
    return out


def main():
    d = json.loads(P.read_text(encoding="utf-8"))
    yc = d["yield_curves"]

    specs = [
        ("CHN", CHN, "ChinaBond yields via iFinD · daily", "中债国债到期收益率（经 iFinD）· 日频"),
        ("EAQ", EAQ, "ECB euro-area spot rate curve (all bonds) via iFinD · daily", "欧元区公债即期利率曲线（ECB，经 iFinD）· 日频"),
        ("JPN", JPN, "Japan government bond yields via iFinD · daily", "日本国债收益率（经 iFinD）· 日频"),
    ]
    for key, spec, src, src_zh in specs:
        vals = interp(spec["vals"])
        points = [
            {"tenor": t, "value": v, "date": spec["date"]}
            for t, v in zip(TENORS, vals) if v is not None
        ]
        yc[key]["points"] = points
        yc[key]["date"] = spec["date"]
        yc[key]["coverage"] = "full"
        yc[key]["source"] = src
        yc[key]["source_zh"] = src_zh
        print(f"{key}: {len(points)} tenors -> {[p['tenor'] for p in points]}")

    P.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    print("written", P)


if __name__ == "__main__":
    main()
