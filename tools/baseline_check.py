#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""线上基线比对 —— 同学一发版就这么用（用户 2026-10-15 指定的流程）。

流程（约定）：
    同学发版  →  ① 把线上源码拉下来（本脚本）
              →  ② 与本地工作副本逐文件比对（本脚本）
              →  ③ 在**新基线**上继续干活（本地改动若与新版冲突，先看清再动）

为什么必须这么做：本地副本会落后线上（已踩过两次）。同学在 v1.3.8 里已经把
我此前的许愿改动**全部合并**了 —— 若还照本地 v1.3.3 改，就是往旧版本上叠补丁。

用法：
    python tools/baseline_check.py             # 只比对，不写任何东西（默认）
    python tools/baseline_check.py --pull      # 比对 + 把线上文件存到 _baseline/<版本>/
    python tools/baseline_check.py --sync      # 比对 + 用线上版覆盖本地（先自动备份到 _baseline/prev/）

退出码：0 = 本地与线上一致｜10 = 有差异（正常，通常是本地有自己的改动）｜2 = 出错

⚠️ 只读为主：默认不动本地任何文件。--sync 会覆盖本地，故先自动备份。
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # lswf/
BASELINE_DIR = os.path.join(ROOT, "_baseline")
STATE = os.path.join(BASELINE_DIR, "state.json")

HOST = os.environ.get("LSWF_HOST", "root@39.105.223.8")
REMOTE = os.environ.get("LSWF_REMOTE", "/opt/lswf")

# 参与比对的「部署文件」：这几份才是线上跑的东西
FILES = ["engine.js", "server.js", "llm.js", "package.json"]


def md5_of(path: str) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for blk in iter(lambda: f.read(1 << 16), b""):
            h.update(blk)
    return h.hexdigest()


KEY_FILE = os.environ.get("LSWF_KEY", os.path.expanduser("~/.ssh/zhanqi_cloud_ed25519"))

SSH_BASE = [
    "-i", KEY_FILE,
    "-o", "StrictHostKeyChecking=no",
    "-o", "UserKnownHostsFile=/dev/null",
    "-o", "IdentitiesOnly=yes",
    "-o", "NumberOfPasswordPrompts=1",   # 🔴 禁交互：否则密钥不被接受时会静默挂起等输入
    "-o", "ConnectTimeout=20",
]


def _msys(p: str) -> str:
    """Windows 盘符路径 → MSYS 形式（C:/x → /c/x）。仅用于需要 POSIX 路径的场合。"""
    if os.name == "nt" and len(p) > 2 and p[1] == ":":
        return "/" + p[0].lower() + p[2:]
    return p


def run_ssh(cmd: str) -> str:
    """直接调 ssh —— **不走 skill 的 ssh_exec.sh**。

    踩过的坑：脚本里 `subprocess.run(["bash", script, ...])` 里的 `bash` 会解析到
    **WSL 的 bash**（本机装了 WSL），它不认 `/c/...` 也不认 `C:/...`，一路
    "No such file or directory"。ssh/scp 本身是 Windows 可执行、路径两种写法都吃，
    所以直接调它们最稳，也少一层依赖。
    """
    p = subprocess.run(["ssh"] + SSH_BASE + [HOST, cmd],
                       capture_output=True, text=True, timeout=120)
    if p.returncode != 0:
        raise RuntimeError("ssh 失败：%s" % (p.stderr.strip() or p.stdout.strip()))
    return p.stdout


def scp_down(remote_path: str, dst: str) -> None:
    p = subprocess.run(["scp"] + SSH_BASE + ["%s:%s" % (HOST, remote_path), dst],
                       capture_output=True, text=True, timeout=300)
    if p.returncode != 0:
        raise RuntimeError("scp 失败：%s" % p.stderr.strip())


def remote_state() -> tuple[str, dict, dict]:
    """返回 (线上版本, {文件: md5}, {文件: 字节数})"""
    out = run_ssh(
        "cd %s && grep -o '\"version\": *\"[^\"]*\"' package.json | head -1 && "
        "md5sum %s && stat -c '%%s %%n' %s" % (REMOTE, " ".join(FILES), " ".join(FILES))
    )
    lines = [l.strip() for l in out.splitlines() if l.strip()]
    ver = ""
    md5s: dict[str, str] = {}
    sizes: dict[str, int] = {}
    for l in lines:
        if l.startswith('"version"'):
            ver = l.split('"')[-2]
        elif "  " in l and len(l.split()[0]) == 32:
            h, name = l.split()[0], l.split()[-1]
            md5s[os.path.basename(name)] = h
        elif l.split()[0].isdigit():
            size, name = l.split()[0], l.split()[-1]
            sizes[os.path.basename(name)] = int(size)
    return ver, md5s, sizes


def load_state() -> dict:
    if os.path.exists(STATE):
        try:
            return json.load(open(STATE, encoding="utf-8"))
        except Exception:
            pass
    return {}


def save_state(d: dict) -> None:
    os.makedirs(BASELINE_DIR, exist_ok=True)
    json.dump(d, open(STATE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


def main() -> int:
    pull = "--pull" in sys.argv or "--sync" in sys.argv
    sync = "--sync" in sys.argv
    if sync and "--yes" not in sys.argv:
        print("--sync 会用线上版覆盖本地。确认请加 --yes（会先备份到 _baseline/prev/）。")
        return 2

    print("════ 线上基线比对 ════")
    print("  线上：%s:%s" % (HOST, REMOTE))
    try:
        ver, rmd5, rsize = remote_state()
    except Exception as e:
        print("✗ 取线上状态失败：%s" % e)
        return 2
    print("  线上版本：v%s" % ver)

    st = load_state()
    prev_ver = st.get("upstreamVersion", "")
    if prev_ver and prev_ver != ver:
        print()
        print("  🔔🔔 同学发版了：v%s → v%s" % (prev_ver, ver))
        print("      → 先按下面结果把本地对齐到新基线，再动手改任何东西。")
    elif not prev_ver:
        print("  （首次记录基线）")

    if pull:
        dst_dir = os.path.join(BASELINE_DIR, "v" + ver)
        os.makedirs(dst_dir, exist_ok=True)
        for f in FILES:
            scp_down("%s/%s" % (REMOTE, f), os.path.join(dst_dir, f))
        print("  已存线上文件 → _baseline/v%s/" % ver)

    print()
    print("  文件              线上md5   本地md5   结论")
    print("  " + "-" * 62)
    differ = []
    for f in FILES:
        lp = os.path.join(ROOT, f)
        if not os.path.exists(lp):
            print("  %-16s  %s   ——        本地缺失 ⚠️" % (f, rmd5.get(f, "?")[:8]))
            differ.append(f)
            continue
        lmd5 = md5_of(lp)
        same = lmd5 == rmd5.get(f)
        note = "一致" if same else "**本地已改**"
        if not same:
            differ.append(f)
        print("  %-16s  %s  %s  %s (%d B / 线上 %d B)" % (
            f, rmd5.get(f, "?")[:8], lmd5[:8], note,
            os.path.getsize(lp), rsize.get(f, 0)))

    # public/index.html 单独列（它在 public/ 下）
    idx_local = os.path.join(ROOT, "public", "index.html")
    idx_remote_md5 = run_ssh("md5sum %s/public/index.html" % REMOTE).split()[0]
    if os.path.exists(idx_local):
        lm = md5_of(idx_local)
        same = lm == idx_remote_md5
        if not same:
            differ.append("public/index.html")
        print("  %-16s  %s  %s  %s" % ("public/index.html", idx_remote_md5[:8], lm[:8],
                                       "一致" if same else "**本地已改**"))

    if sync:
        prev = os.path.join(BASELINE_DIR, "prev")
        os.makedirs(prev, exist_ok=True)
        for f in FILES + ["public/index.html"]:
            src = os.path.join(ROOT, f)
            if os.path.exists(src):
                shutil.copy2(src, os.path.join(prev, f.replace("/", "__")))
        for f in FILES:
            scp_down("%s/%s" % (REMOTE, f), os.path.join(ROOT, f))
        scp_down("%s/public/index.html" % REMOTE, idx_local)
        print("\n  已用线上版覆盖本地（原文件备份在 _baseline/prev/）")

    save_state({
        "upstreamVersion": ver,
        "upstreamMd5": rmd5,
        "checkedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
    })

    print()
    if differ:
        print("  结果：%d 个文件与线上不同 → %s" % (len(differ), "、".join(differ)))
        print("        预期之中（那是你/我的改动）就继续；意外之处先看清再动。")
        return 10
    print("  结果：本地与线上**完全一致**（可以直接在此基础上发版）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
