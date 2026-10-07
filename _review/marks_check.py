#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""发版后巡检：确认线上 server.js 仍带全部安全/联机修复标记。
（用 Python 而非 shell grep —— 标记里既有单引号又有双引号，shell 引号层级必踩坑。）

用法：python _review/marks_check.py <server.js 路径>
"""
import sys

MARKS = [
    ("A 路径穿越防护",      "path.normalize(path.join(PUBLIC"),
    ("F maxPayload",        "maxPayload: WS_MAX_PAYLOAD"),
    ("F ws error 监听",     "ws.on('error'"),
    ("F 进程级兜底",        "uncaughtException"),
    ("空闲/孤儿房间回收",   "function reapIdleRooms"),
    ("版本探针路由",        "p === '/api/version'"),
    ("版本号来源",          "SERVER_VERSION"),
    ("联机重连归位(humans)", "humans"),
    ("本版新增 registerName", "function registerName"),
    ("本版新增 玩家N号",     "'号'"),
]

path = sys.argv[1] if len(sys.argv) > 1 else "server.js"
src = open(path, encoding="utf-8").read()

miss = []
for label, m in MARKS:
    n = src.count(m)
    print(f"{n:>3}  {label:<22} {m}")
    if n == 0:
        miss.append(label)

print()
if miss:
    print("❌ 缺失标记：" + "、".join(miss))
    sys.exit(1)
print("✅ 全部标记在位（%d 项）" % len(MARKS))
