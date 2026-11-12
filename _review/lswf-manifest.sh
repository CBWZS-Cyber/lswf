#!/usr/bin/env bash
# lswf-manifest —— 生成/更新「更新清单」public/download/version.json
# =============================================================================
# 背景（2026-10-19）：`lswf-deploy` 的内容闸门现在要求
#   ① 包内必须带 public/download/version.json
#   ② 其中 latest 必须 == 包内 package.json 的 version
# 否则**拒绝发版**。
#
# 为什么：客户端（version_check.gd）只读这份清单判断 has_update = latest > 当前版本。
#   清单不更新 ⇒ 版本号涨到天上去，玩家也永远收不到更新。
#   真实事故：1.3.4 ~ 1.3.10 共七版，线上清单一直停在 1.3.3。
#
# 用法：
#   lswf-manifest <版本号> [输出路径]
#   lswf-manifest 1.3.11 ./public/download/version.json
#
# 行为：以**线上现有清单**为模板（保留 downloads / sizeWin64），
#       只改 latest 与 releasedAt，并把 notes 清空（请自己补）。
# =============================================================================
set -euo pipefail

VER="${1:-}"
OUT="${2:-./public/download/version.json}"
SRC=/opt/lswf/public/download/version.json

if [ -z "$VER" ]; then
  echo "用法：lswf-manifest <版本号> [输出路径]" >&2
  exit 2
fi
case "$VER" in
  [0-9]*.[0-9]*.[0-9]*) : ;;
  *) echo "✗ 版本号格式不对：$VER（要 x.y.z）" >&2; exit 2 ;;
esac
[ -f "$SRC" ] || { echo "✗ 找不到线上清单模板：$SRC" >&2; exit 2; }

mkdir -p "$(dirname "$OUT")"
SRC="$SRC" OUT="$OUT" VER="$VER" node -e '
const fs = require("fs");
const src = process.env.SRC, out = process.env.OUT, ver = process.env.VER;
const m = JSON.parse(fs.readFileSync(src, "utf8"));
m.latest = ver;
const d = new Date(), p = n => String(n).padStart(2, "0");
m.releasedAt = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
m.notes = [];
fs.writeFileSync(out, JSON.stringify(m, null, 2) + "\n", "utf8");
'

echo "✓ 已生成 $OUT"
echo "   latest     = $VER"
echo "   releasedAt = $(date +%F)"
echo "   downloads  = 沿用线上模板"
echo
echo "⚠️ 两件必须自己补："
echo "   1) notes 已清空 —— 补本次更新说明（JSON 数组，每条单行）"
echo "   2) 确认 downloads.win64 指向的是 v$VER 的安装包，否则玩家会下到旧包"
