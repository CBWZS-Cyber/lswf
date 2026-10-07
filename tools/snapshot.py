#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打「改版前存档」包 —— 与 release.js 的对外源码包不同：**含 tests/ 与 docs/**，用于整树回滚。

用法：
    python tools/snapshot.py 改UI前
输出：
    ~/cbw/乱世/乱世五方-v{版本}-{标签}存档.zip

为什么用 Python 而不是 release.js：
  release.js 是**对外交付口径**（白名单 11 项、刻意排除 tests/），改版存档要的是
  「出了事能整棵还原」，所以含测试与设计文档；且本机 PowerShell 常静默吞输出，
  zipfile 更可靠。
"""

import json
import os
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(os.path.expanduser("~")) / "cbw" / "乱世"

# 递归排除：派生物 / 缓存 / 依赖 / 历史归档
EXCLUDE_DIRS = {"node_modules", ".godot", "web", "_build", "_release", "_releases",
                "__pycache__", ".git", ".import"}
# 其余（含 tests/ docs/ _review/ 之外的探针）一并收进，保证可回滚
KEEP_ALL_ELSE = True


def main() -> int:
    label = sys.argv[1] if len(sys.argv) > 1 else "存档"
    ver = json.loads((ROOT / "package.json").read_text(encoding="utf-8")).get("version", "0.0.0")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = OUT_DIR / f"乱世五方-v{ver}-{label}存档.zip"

    files = 0
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for dirpath, dirnames, filenames in os.walk(ROOT):
            dirnames[:] = [d for d in dirnames if d not in EXCLUDE_DIRS]
            for name in filenames:
                p = Path(dirpath) / name
                if p.resolve() == zip_path.resolve():
                    continue
                zf.write(p, Path("乱世五方") / p.relative_to(ROOT))
                files += 1

    if files == 0:
        print("✗ 一个文件都没打进 —— 打包逻辑有问题，中止", file=sys.stderr)
        return 1

    size_mb = zip_path.stat().st_size / 1024 / 1024
    print(f"✓ 存档：{zip_path}")
    print(f"  {files} 个文件 / {size_mb:.2f} MB / 版本 v{ver}")
    print(f"  还原：解压后把 乱世五方/ 覆盖回 {ROOT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
