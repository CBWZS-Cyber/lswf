# -*- coding: utf-8 -*-
"""只读预演：战棋工程若此刻 git add -A 会入库什么（不真的执行 add）"""
import subprocess, os, sys

ROOT = r"C:\Users\Caobo\WorkBuddy\2026-08-27-18-06-41\godot-chess-tactics"

def git(*a):
    return subprocess.run(["git", *a], cwd=ROOT, capture_output=True).stdout.decode("utf-8", "replace")

# git status -z：NUL 分隔，每项 "XY path"
raw = subprocess.run(["git", "status", "--porcelain", "-z"], cwd=ROOT, capture_output=True).stdout
items = [x for x in raw.split(b"\0") if x]
changed, untracked = [], []
i = 0
while i < len(items):
    it = items[i].decode("utf-8", "replace")
    st, path = it[:2], it[3:]
    if st.strip() == "??":
        untracked.append(path)
    else:
        changed.append((st.strip(), path))
    i += 1

print("=== 改动 (M/D) ===")
for st, p in changed:
    print("  %-2s %s" % (st, p))
print("  小计 %d 项" % len(changed))

print("\n=== 未跟踪（将被 add -A 收进来）===")
rows = []
SKIP_DIRS = {".git", ".godot"}
for p in untracked:
    full = os.path.join(ROOT, p.replace("/", os.sep))
    if os.path.isdir(full):
        for dp, dn, fn in os.walk(full):
            dn[:] = [d for d in dn if d not in SKIP_DIRS]
            for f in fn:
                fp = os.path.join(dp, f)
                try:
                    rows.append((os.path.getsize(fp), os.path.relpath(fp, ROOT)))
                except OSError:
                    pass
    elif os.path.isfile(full):
        try:
            rows.append((os.path.getsize(full), p))
        except OSError:
            pass

rows.sort(reverse=True)
total = sum(r[0] for r in rows)
print("  展开后文件数 %d，合计 %.1f MB" % (len(rows), total / 1048576))

print("\n=== 最大的 20 个 ===")
for s, p in rows[:20]:
    print("  %8.2f MB  %s" % (s / 1048576, p))

VID = {".mp4", ".ogv", ".webm", ".avi", ".mov", ".mkv", ".flv", ".wav"}
IMG = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".psd", ".blend"}
BIG = [r for r in rows if r[0] > 50 * 1024 * 1024]
VIDEO = [r for r in rows if os.path.splitext(r[1])[1].lower() in VID]
IMG_ = [r for r in rows if os.path.splitext(r[1])[1].lower() in IMG]

print("\n=== 风险项 ===")
print("  >50MB（Gitee 单文件上限，必被拒）: %d 个" % len(BIG))
for s, p in BIG[:10]:
    print("      %8.1f MB  %s" % (s / 1048576, p))
print("  视频/音频 : %d 个，%.1f MB" % (len(VIDEO), sum(r[0] for r in VIDEO) / 1048576))
for s, p in VIDEO[:10]:
    print("      %8.2f MB  %s" % (s / 1048576, p))
print("  图片      : %d 个，%.1f MB" % (len(IMG_), sum(r[0] for r in IMG_) / 1048576))
for s, p in IMG_[:10]:
    print("      %8.2f MB  %s" % (s / 1048576, p))

print("\n=== 已跟踪文件里的可疑项（日志/构建产物）===")
tf = [x for x in git("ls-files").split("\n") if x]
sus = [x for x in tf if any(k in x.lower() for k in (".log", "/logs/", "build/", ".exe", "_backup"))]
for p in sus[:15]:
    print("  " + p)
print("  （已跟踪总数 %d，可疑 %d）" % (len(tf), len(sus)))
