#!/usr/bin/env python3
"""通过方糖 Connect / Server酱 Turbo 推送微信通知。

SendKey 从 config/notify.json 读取（该文件已加入 .gitignore），
避免在自动化任务配置或对话中明文暴露密钥。

用法:
    python3 scripts/notify_wechat.py --title "标题" --desp "正文(markdown)"
    python3 scripts/notify_wechat.py --title "标题" --file /path/to/body.md
    echo "正文" | python3 scripts/notify_wechat.py --title "标题"

退出码: 0=推送成功, 1=失败。
"""
import argparse
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(ROOT, "config", "notify.json")


def load_sendkey():
    with open(CONFIG, encoding="utf-8") as f:
        cfg = json.load(f)
    key = (cfg.get("sendkey") or "").strip()
    if not key:
        raise RuntimeError("config/notify.json 中 sendkey 为空")
    return key


def send(title, desp, sendkey):
    url = "https://sctapi.ftqq.com/{}.send".format(sendkey)
    data = urllib.parse.urlencode({"title": title, "desp": desp}).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = resp.read().decode("utf-8", "replace")
    result = json.loads(body)
    # 只回显状态，绝不回显 SendKey 本身
    if result.get("code") == 0:
        print("微信推送成功: pushid={} channel={}".format(
            result.get("data", {}).get("pushid", "-"),
            result.get("data", {}).get("channel", "-")))
        return True
    print("微信推送失败: code={} error={}".format(
        result.get("code"), result.get("message") or result.get("data", {}).get("error")),
        file=sys.stderr)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--title", required=True, help="通知标题")
    ap.add_argument("--desp", help="正文，支持 markdown")
    ap.add_argument("--file", help="从文件读取正文（优先于 --desp）")
    ap.add_argument("--key", help="直接指定 SendKey（一般不用；默认读本地配置）")
    args = ap.parse_args()

    if args.file:
        with open(args.file, encoding="utf-8") as f:
            desp = f.read()
    elif args.desp is not None:
        desp = args.desp
    elif not sys.stdin.isatty():
        desp = sys.stdin.read()
    else:
        print("错误: 未提供正文（用 --desp / --file / stdin）", file=sys.stderr)
        return 1

    try:
        key = args.key or load_sendkey()
        ok = send(args.title, desp, key)
    except Exception as e:
        # 异常信息里可能带 URL（含 key），做一次脱敏
        msg = str(e).replace(key if "key" in dir() else "\0", "<redacted>")
        print("微信推送异常: {}".format(msg), file=sys.stderr)
        return 1
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
