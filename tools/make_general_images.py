#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""将领形象：从母版派生 Web / Godot 两套资源。

母版（唯一真源）：lswf/assets/generals/<id>.jpg  1728×2304（3:4 竖构图）
派生 1（网页放大图）：lswf/public/generals/<id>.jpg            864×1152
派生 2（网页卡片图）：lswf/public/generals/thumbs/<id>.jpg     216×288
派生 3（Godot 客户端）：lswf/godot-client/assets/generals/<id>.jpg  864×1152

为什么母版与派生物分开：豆包出的是 2K 原图（每张约 800KB，10 张 7.7MB），
直接进网页会让首屏多拉 7.7MB。母版留档用于以后重出 / 换尺寸，派生物只做展示。

用法：python tools/make_general_images.py
"""
from __future__ import annotations

import glob
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MASTER_DIR = os.path.join(ROOT, "assets", "generals")
WEB_DIR = os.path.join(ROOT, "public", "generals")
WEB_THUMB_DIR = os.path.join(WEB_DIR, "thumbs")
GODOT_DIR = os.path.join(ROOT, "godot-client", "assets", "generals")

FULL_SIZE = (864, 1152)   # 母版的一半（1728/2 × 2304/2），2:1 下采样画质最好
THUMB_SIZE = (216, 288)   # 卡片 64×85 CSS 像素 → 3× 于常见 DPR，足够锐利
FULL_Q = 84
THUMB_Q = 80


def save(im: Image.Image, dst: str, quality: int) -> int:
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
    return os.path.getsize(dst)


def main() -> int:
    masters = sorted(glob.glob(os.path.join(MASTER_DIR, "*.jpg")))
    if not masters:
        print("母版目录为空：%s" % MASTER_DIR, file=sys.stderr)
        return 1

    total_w = total_t = total_g = 0
    for src in masters:
        gid = os.path.splitext(os.path.basename(src))[0]
        im = Image.open(src).convert("RGB")
        if im.size != (1728, 2304):
            print("  注意 %s 尺寸为 %s，非母版标准 1728×2304" % (gid, im.size))

        full = im.resize(FULL_SIZE, Image.LANCZOS)
        thumb = im.resize(THUMB_SIZE, Image.LANCZOS)

        nw = save(full, os.path.join(WEB_DIR, gid + ".jpg"), FULL_Q)
        nt = save(thumb, os.path.join(WEB_THUMB_DIR, gid + ".jpg"), THUMB_Q)
        ng = save(full, os.path.join(GODOT_DIR, gid + ".jpg"), FULL_Q)
        total_w += nw
        total_t += nt
        total_g += ng
        print("  %-14s 放大图 %5.1fKB  卡片图 %5.1fKB" % (gid, nw / 1024, nt / 1024))

    n = len(masters)
    print()
    print("共 %d 位将领" % n)
    print("  网页放大图合计 %.1f MB" % (total_w / 1048576))
    print("  网页卡片图合计 %.0f KB（首屏只加载这一套）" % (total_t / 1024))
    print("  Godot 资源合计 %.1f MB" % (total_g / 1048576))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
