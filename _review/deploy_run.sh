#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════
# 乱世五方 · 受控发版脚本    （root:root 755 —— 调用者【不可写】）
#
# 为什么存在
#   原先同学发版走的是： sudo bash /home/mate/deploy/apply.sh
#   但 apply.sh 就在同学自己家目录、而且是他自己的文件（可写）。
#   他改一行 → 下一次 sudo 执行的就是任意 root 命令。
#   ⇒ "能发版"和"能拿 root"被绑成了同一件事。
#
#   本脚本把「发版」固化成**一个不可篡改、只做这一件事**的入口。
#   sudoers 只授权这一条命令（/etc/sudoers.d/mate-lswf-deploy），
#   于是同学拿到的是「发版能力」，而不是「root 能力」。
#
# 用法（同学侧）
#   sudo /usr/local/bin/lswf-deploy --status     # 【只读】发版前先跑这个，看现状
#   sudo /usr/local/bin/lswf-deploy --check      # 【只读】校验包，不做任何改动
#   sudo /usr/local/bin/lswf-deploy              # 部署默认包
#   sudo /usr/local/bin/lswf-deploy <包路径>     # 部署指定包（须在 /home/mate/deploy 下）
# ══════════════════════════════════════════════════════════════════════════
set -euo pipefail

DST=/opt/lswf
DEFPKG=/home/mate/deploy/deploy.tar.gz
KEEP_BAK=7

MODE=deploy
PKG="$DEFPKG"
case "${1:-}" in
  --check)  MODE=check; [ -n "${2:-}" ] && PKG="$2" ;;
  --status) MODE=status ;;
  "")       ;;
  *)        PKG="$1" ;;
esac

# ── 0. --status：只读自查。不碰任何东西，也不需要包已存在 ────────────────
#     这一支存在的理由：让「发版前的确认」变成一条命令，
#     调用者（人或 AI）不需要理解脚本内部，照抄即可。
if [ "$MODE" = status ]; then
  echo "═══ 乱世五方 · 发版前状态自查 ═══"
  echo
  echo "服务状态    $(systemctl is-active lswf 2>/dev/null)"
  echo "线上版本    $(curl -s --noproxy '*' --max-time 5 http://127.0.0.1:3000/ 2>/dev/null | grep -o 'v[0-9]\+\.[0-9]\+\.[0-9]\+' | head -1)"
  echo "磁盘可用    $(df -h /opt 2>/dev/null | awk 'NR==2{print $4"（共 "$2"）"}')"
  echo
  if [ -f "$DEFPKG" ]; then
    echo "待发包      $DEFPKG"
    echo "            大小 $(du -h "$DEFPKG" | cut -f1) · 修改时间 $(date -r "$DEFPKG" '+%F %T')"
  else
    echo "待发包      未找到（$DEFPKG）"
    echo "            → 请先把包上传到这个路径再发版"
  fi
  echo
  echo "最近回滚点："
  if [ -n "$(ls -1d /opt/lswf.bak.* 2>/dev/null)" ]; then
    ls -1dt /opt/lswf.bak.* 2>/dev/null | head -5 | sed 's/^/    /'
  else
    echo "    （无）"
  fi
  echo
  echo "下一步："
  echo "    sudo /usr/local/bin/lswf-deploy --check   # ① 先校验包（只读）"
  echo "    sudo /usr/local/bin/lswf-deploy           # ② 再发版"
  echo "（--status 未做任何改动）"
  exit 0
fi

# ── 1. 包路径约束：必须在同学的 deploy 目录下、且是 .tar.gz ──────────────
case "$PKG" in
  /home/mate/deploy/*.tar.gz) ;;
  *) echo "✗ 包路径必须是 /home/mate/deploy/<名字>.tar.gz（收到：$PKG）"; exit 2 ;;
esac
case "$PKG" in
  *..*) echo "✗ 路径不允许包含 .."; exit 2 ;;
esac
[ -f "$PKG" ] || { echo "✗ 找不到包：$PKG"; exit 2; }

# ── 2. 先解到独立暂存区，完全不碰生产 ────────────────────────────────────
STAGE=$(mktemp -d /tmp/lswf-deploy.XXXXXX)
trap 'rm -rf "$STAGE"' EXIT
tar xzf "$PKG" -C "$STAGE" --no-same-owner --no-same-permissions

# ── 3. 拒绝符号链接 ──────────────────────────────────────────────────────
#    🔴 不是洁癖：老流程是 tar 解包 + `chown -R`，
#       包里放一个指向 /etc/passwd 的软链，chown -R 就会去改它的属主。
if find "$STAGE" -type l | grep -q .; then
  echo "✗ 包内含符号链接，已拒绝："
  find "$STAGE" -type l | sed 's/^/    /'
  exit 2
fi

# ── 4. 条目白名单 ────────────────────────────────────────────────────────
#   ⚠️ llm.json 仍留在下面的 case 里**只是为了走到内容闸门、拿到那条可读的报错**
#      （闸门已把它列为硬禁：带进包 ⇒ 直接拒绝）。第 7 步另有 --exclude 兜底。
BAD=0
while IFS= read -r p; do
  case "$p" in
    server.js|engine.js|llm.js|llm.json|package.json|package-lock.json) ;;
    public/*) ;;
    *) echo "  ⚠ 非白名单条目：$p"; BAD=1 ;;
  esac
done < <(cd "$STAGE" && find . -mindepth 1 ! -type d | sed 's|^\./||')
[ "$BAD" = 0 ] || { echo "✗ 包内含白名单外的文件，已拒绝"; exit 2; }

# ── 5. 必需文件 ──────────────────────────────────────────────────────────
for f in server.js engine.js package.json; do
  [ -f "$STAGE/$f" ] || { echo "✗ 包缺少必需文件：$f"; exit 2; }
done

# ── 5.5 内容闸门（2026-10-05）：只看"格式"不够，还要看"内容新旧" ──────────
#   ⚠️ 闸门工具在 /usr/local/lib/ 且 root:root 755 —— 调用者【不可写】，
#      否则把闸门改掉就等于没有闸门。
#   拦的典型情况：在**旧副本**上改了就发版 ⇒ 缺最新功能标记 ⇒ 拒绝（线上不动）。
echo
if ! /usr/local/lib/lswf_pkg_guard.sh --stage "$STAGE" --live "$DST"; then
  echo
  echo "✗ 内容闸门未通过 —— 已中止，**线上未做任何改动**"
  exit 1
fi

echo "包校验通过：$PKG"
echo "  大小 $(du -sh "$STAGE" | cut -f1) · 文件 $(find "$STAGE" ! -type d | wc -l) 个 · 无软链 · 无越界条目"

if [ "$MODE" = check ]; then
  echo "（--check 模式：未做任何改动）"
  exit 0
fi

# ── 6. 备份 ──────────────────────────────────────────────────────────────
TS=$(date +%Y%m%d-%H%M%S)
BAK="${DST}.bak.${TS}"
cp -a "$DST" "$BAK"
echo "已备份 → $BAK"

# ── 7. 覆盖 ──────────────────────────────────────────────────────────────
#   ⚠️ 双保险（2026-10-05）：闸门已把 llm.json 列为**硬禁**（带进包直接拒绝）。
#      这里再加 --exclude 兜底 —— 就算将来闸门规则被放宽或绕过，**线上凭据永远不会被包覆盖**。
#   🔴 2026-10-19：**去掉 version.json 的 exclude**。闸门现在要求包内必须带它、且 latest
#      必须等于包版本才放行 ⇒ 落地是安全的；而且这是让玩家收到更新的唯一途径
#      （原先 exclude 掉 = 清单永远不会更新 = 客户端永远检测不到新版）。
LLM_SHA_BEFORE=$(sha256sum "$DST/llm.json" 2>/dev/null | awk '{print $1}' || true)
tar xzf "$PKG" -C "$DST" --no-same-owner --no-same-permissions \
  --exclude='llm.json' --exclude='./llm.json'
chown -R svc-lswf:svc-lswf "$DST"
LLM_SHA_AFTER=$(sha256sum "$DST/llm.json" 2>/dev/null | awk '{print $1}' || true)
if [ -n "$LLM_SHA_BEFORE" ] && [ "$LLM_SHA_BEFORE" = "$LLM_SHA_AFTER" ]; then
  echo "✓ 线上凭据文件未被改动（llm.json sha256 未变）"
elif [ -n "$LLM_SHA_BEFORE" ]; then
  echo "⚠ llm.json 发生变化（${LLM_SHA_BEFORE:0:16} → ${LLM_SHA_AFTER:0:16}）—— 已从回滚点 $BAK 还原"
  cp -a "$BAK/llm.json" "$DST/llm.json" && chown svc-lswf:svc-lswf "$DST/llm.json"
fi

# ── 8. 重启 + 健康检查（失败自动回滚）──────────────────────────────────
systemctl restart lswf
sleep 3
if ! systemctl is-active --quiet lswf; then
  echo "✗ lswf 启动失败 —— 自动回滚到 $BAK"
  cp -a "$BAK"/. "$DST"/
  chown -R svc-lswf:svc-lswf "$DST"
  systemctl restart lswf
  sleep 2
  systemctl is-active --quiet lswf && echo "✓ 已回滚，服务恢复" || echo "✗ 回滚后仍未启动，请人工介入"
  exit 1
fi

# ── 9. 只保留最近 KEEP_BAK 个备份 ───────────────────────────────────────
ls -1dt "${DST}".bak.* 2>/dev/null | tail -n +$((KEEP_BAK + 1)) | while read -r d; do
  rm -rf "$d" && echo "  清理旧备份：$d"
done

echo
echo "✅ 发版完成"
echo "   服务：$(systemctl is-active lswf)   保留备份：$(ls -1d ${DST}.bak.* 2>/dev/null | wc -l) 个"
echo "   线上版本：$(curl -s --noproxy '*' --max-time 5 http://127.0.0.1:3000/ 2>/dev/null | grep -o 'v[0-9]\+\.[0-9]\+\.[0-9]\+' | head -1)"

# ── 10. 刷新「官方基准源码包」（供下次改代码前取用）─────────────────────────
#   为什么放在发版**之后**：上线成功 = 这份代码就是当前官方版本 ⇒ 立刻把它固化成基准，
#   同学下次改代码就会从它开始，不会"在旧副本上改"。
#   ⚠️ best-effort：这里失败**不影响本次发版**（发版已经完成），只提示人工补跑。
if [ -x /usr/local/lib/lswf-archive-deploy.sh ]; then
  /usr/local/lib/lswf-archive-deploy.sh "发版" "$PKG" \
    || echo "  ⚠ 源码快照留存失败（不影响本次发版）—— 可人工补跑：sudo /usr/local/lib/lswf-archive-deploy.sh 发版"
fi
