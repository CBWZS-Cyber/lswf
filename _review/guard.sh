#!/usr/bin/env bash
# lswf_pkg_guard.sh —— 乱世五方「发布包内容闸门」（只读，不碰生产）
# =============================================================================
# 为什么需要它（2026-10-05 两次事故，根因相同）：
#   `lswf-deploy` 原有的校验（路径 / 软链 / 条目白名单 / 必需文件）**只看格式，不看内容新旧**，
#   而同一个 server.js 存在**两条分叉副本**（同学加联机修复、曹博文加安全加固，版本号都是 1.3.0）
#   ⇒ **版本号相同 ≠ 内容相同**。于是下面两类"过期程序"都能通过：
#     ① 15:30 覆盖：同学包里的 server.js **不含** A（路径穿越）/ F（ws 加固）/ 空闲回收
#        ⇒ 安全修复被整体回退，漏洞直接暴露公网；
#     ② 过期更新清单：包里的 public/download/version.json 还是 1.2.2，指向的 zip 已被删
#        ⇒ 旧版玩家点「下载更新」直接 404。
#   🔴 2026-10-19 规则反转：version.json 由「禁止带」改为「必须带，且 latest 必须 == 包版本」。
#      原因：「由发布流程单独发布」在实践中等于**永远没人发布** —— 1.3.4~1.3.10 七版过去，
#      线上清单一直停在 1.3.3，客户端 has_update 永远 false（真实事故）。
#      校验从「怕旧清单覆盖」变成「旧清单本身就过不了闸门」（latest≠版本号 ⇒ 拒绝）。
#   本脚本补齐"内容新旧"这一层：**版本降级 / 必需特征标记 / 禁止清单级条目**。
#
# 典型拦截场景（用户 2026-10-05 点名问的）：
#   **"同学忘记把最新版同步到自己电脑，就在旧副本上改改然后发版"** ——
#   他改出来的包必然**缺最新版本才有的特征** ⇒ 命中 ④ 的标记检查 ⇒ 拒绝，且线上不动。
#
# 用法：
#   lswf_pkg_guard.sh <包.tar.gz> [--live /opt/lswf]
#   lswf_pkg_guard.sh --stage <已解好的目录> [--live /opt/lswf]   # 给 lswf-deploy 调用（不重复解包）
#   lswf_pkg_guard.sh --selftest                                  # 以线上状态自测（应通过）
#
# 退出码：0 通过（可发）｜1 拒绝（不可发）｜2 用法/环境错
# 依赖：tar, node。**全程只读**（只在自己建的 mktemp 里解包；用 --stage 时绝不改动那个目录）。
# =============================================================================
set -uo pipefail

LIVE=/opt/lswf
PKG=""
STAGE_GIVEN=""
SELFTEST=0

while [ $# -gt 0 ]; do
  case "$1" in
    --live)     LIVE="${2:-}";       shift 2 ;;
    --stage)    STAGE_GIVEN="${2:-}"; shift 2 ;;
    --selftest) SELFTEST=1;          shift ;;
    -*)         echo "未知参数: $1" >&2; exit 2 ;;
    *)          PKG="$1";            shift ;;
  esac
done

# ── 必需特征标记（与 sec_audit.sh 第 10 节同源；**改一处要同步改另一处**）────────
# 每行：<标签>|<必须在 server.js 里出现的固定串>
# 全部串都**已在 2026-10-05 的线上 server.js 里验证存在**（不存在的不许放进来，
# 否则会误伤正常包）。新增重要功能/修复时，**这里与 sec_audit.sh 第 10 节都要加**。
MARKERS=(
  "A 路径穿越防护（normalize 后必须仍在 PUBLIC 之内）|path.normalize(path.join(PUBLIC"
  "F 单条 ws 消息上限 maxPayload|maxPayload: WS_MAX_PAYLOAD"
  "F 每条连接 error 监听|ws.on('error'"
  "F 进程级兜底 uncaughtException|uncaughtException"
  "空闲/孤儿房间回收|function reapIdleRooms"
  "版本探针路由 /api/version|p === '/api/version'"
  "版本号来源 package.json|SERVER_VERSION"
  "联机「重连归位 / humans 计数」（同学那条线的功能）|humans"
)

# ── 禁止进包的条目 ───────────────────────────────────────────────────────────
FORBIDDEN_HARD=(
  "llm.json|服务器凭据文件（**明文密钥，绝不入包**）。线上那份由服务器自己保管（网关模式、不含密钥）；包里的旧副本一旦落地，会把配置改旧、并让密钥多一份副本 —— 从包里删掉它再发，不用你带"
)
# 🔴 2026-10-19 用户新规：`public/download/version.json` **不再是禁止项，而是必需项**。
#   旧规则「它由发布流程单独发布」在实践中变成了「永远没人发布」——
#   同学的 lswf-deploy 只发服务端，1.3.4~1.3.10 七版过去，线上清单一直停在 1.3.3，
#   客户端（只读这份清单判断 has_update）因此**半年收不到更新**。
#   新规则见第 ⑤ 节：包内必须带 version.json，且 latest 必须 == package.json 的 version。
# 2026-10-05：llm.json 已从此处**升到 FORBIDDEN_HARD**（口径统一），本数组当前为空。
FORBIDDEN_WARN=(
)

FAILS=0; WARNS=0
fail() { FAILS=$((FAILS+1)); printf '  🔴 %s\n' "$1"; }
warn() { WARNS=$((WARNS+1)); printf '  🟡 %s\n' "$1"; }
ok()   { printf '  ✅ %s\n' "$1"; }

STAGE_OWNED=0
cleanup() { [ "$STAGE_OWNED" = 1 ] && [ -n "${STAGE:-}" ] && rm -rf "$STAGE"; }
trap cleanup EXIT

jget() { # jget <json文件> <点路径>
  node -e '
    const fs=require("fs");
    try{
      let o=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
      for(const k of process.argv[2].split(".")) o=(o==null?undefined:o[k]);
      process.stdout.write(o==null?"":String(o));
    }catch(e){}
  ' "$1" "$2" 2>/dev/null
}

ver_lt() { # a<b → 0
  [ "$1" = "$2" ] && return 1
  [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$1" ] && return 0
  return 1
}

echo "════ 乱世五方 · 发布包内容闸门 ════"

if [ "$SELFTEST" = 1 ]; then
  echo "（--selftest：用线上文件组一个「应当通过」的包自测）"
  STAGE="$(mktemp -d)"; STAGE_OWNED=1
  mkdir -p "$STAGE/public/download"
  for f in server.js engine.js llm.js package.json public/download/index.html public/download/version.json public/index.html; do
    [ -f "$LIVE/$f" ] && cp -a "$LIVE/$f" "$STAGE/$f"
  done
  echo "对照线上：$LIVE"
elif [ -n "$STAGE_GIVEN" ]; then
  [ -d "$STAGE_GIVEN" ] || { echo "✗ --stage 目录不存在：$STAGE_GIVEN" >&2; exit 2; }
  STAGE="$STAGE_GIVEN"
  echo "包暂存区：$STAGE（调用方提供，本脚本不会改动它）"
  echo "对照线上：$LIVE"
else
  [ -n "$PKG" ] || { echo "用法：$0 <包.tar.gz> [--live DIR] ｜ $0 --stage <目录> ｜ $0 --selftest" >&2; exit 2; }
  case "$PKG" in *..*) echo "✗ 包路径不允许包含 .." >&2; exit 2 ;; esac
  [ -f "$PKG" ] || { echo "✗ 找不到包：$PKG" >&2; exit 2; }
  echo "包：$PKG（$(du -h "$PKG" | cut -f1)）"
  echo "对照线上：$LIVE"
  STAGE="$(mktemp -d)"; STAGE_OWNED=1
  tar xzf "$PKG" -C "$STAGE" --no-same-owner --no-same-permissions 2>/dev/null \
    || { echo "✗ 解包失败（不是合法 tar.gz？）" >&2; exit 2; }
fi

echo
echo "── ① 条目白名单与禁止项 ──"
ALLOW_RE='^(server\.js|engine\.js|llm\.js|llm\.json|package\.json|package-lock\.json|public/.+)$'
while IFS= read -r p; do
  printf '%s' "$p" | grep -qE "$ALLOW_RE" || fail "非白名单条目：$p"
  for ent in "${FORBIDDEN_HARD[@]}"; do
    rx="${ent%%|*}"; why="${ent#*|}"
    printf '%s' "$p" | grep -qE "^${rx}$" && fail "禁止进包：$p —— $why"
  done
  if [ ${#FORBIDDEN_WARN[@]} -gt 0 ]; then
    for ent in "${FORBIDDEN_WARN[@]}"; do
      rx="${ent%%|*}"; why="${ent#*|}"
      printf '%s' "$p" | grep -qE "^${rx}$" && warn "包里带了 $p —— $why"
    done
  fi
done < <(cd "$STAGE" && find . -mindepth 1 ! -type d | sed 's|^\./||' | sort)
[ "$FAILS" = 0 ] && ok "条目清单干净（无白名单外、无禁止项）"

echo
echo "── ② 必需文件 ──"
for f in server.js engine.js package.json; do
  [ -f "$STAGE/$f" ] && ok "有 $f" || fail "缺少必需文件：$f"
done

echo
echo "── ③ 版本降级闸门（包版本 vs 线上版本）──"
PV="$(jget "$STAGE/package.json" version)"
LV="$(jget "$LIVE/package.json" version)"
echo "     包内版本=$PV  线上版本=$LV"
if [ -z "$PV" ]; then
  fail "读不到包内 package.json 的 version —— 无法判断新旧，拒绝"
elif [ -z "$LV" ]; then
  warn "读不到线上版本（$LIVE/package.json？）—— 跳过比较"
elif ver_lt "$PV" "$LV"; then
  fail "版本降级：包是 $PV，线上已是 $LV —— 这是拿旧程序覆盖线上，拒绝"
elif [ "$PV" = "$LV" ]; then
  warn "同版本重发（$PV）—— **版本号相同 ≠ 内容相同**，是否把已知功能改没了，靠 ④ 判断"
else
  ok "版本前进：$LV → $PV"
fi

echo
echo "── ④ 必需特征标记（**在旧副本上改 ⇒ 必然缺标记 ⇒ 被拒**）──"
if [ -f "$STAGE/server.js" ]; then
  MISSING=0
  for ent in "${MARKERS[@]}"; do
    label="${ent%%|*}"; pat="${ent#*|}"
    if grep -qF -- "$pat" "$STAGE/server.js"; then
      ok "$label"
    else
      MISSING=$((MISSING+1))
      fail "缺少特征：$label   ← 这个包**不含该功能**（很可能是在旧副本上改的）。串：$pat"
    fi
  done
  [ "$MISSING" -gt 0 ] && echo "     ↳ 修法：先取最新基准源码（README 的「先取基准」），把改动搬过去再发包。"
else
  fail "没有 server.js，跳过标记检查（已在 ② 报过）"
fi

echo
echo "── ⑤ 更新清单（🔴 2026-10-19 起：不改清单 = 不准发版）──"
# 为什么要硬拦：客户端 version_check.gd 只读这份清单判 has_update = latest > current。
# 清单不动 ⇒ 版本号涨到天上去，玩家也永远收不到更新（1.3.4~1.3.10 真实事故）。
MANI="$STAGE/public/download/version.json"
if [ ! -f "$MANI" ]; then
  fail "包内缺少 public/download/version.json —— 清单不更新，玩家永远检测不到新版本"
  echo "     ↳ 修法：sudo lswf-manifest $PV ./public/download/version.json，重新打包再发"
else
  ML="$(jget "$MANI" latest)"
  if [ -z "$ML" ]; then
    fail "version.json 读不到 latest 字段"
  elif [ "$ML" != "$PV" ]; then
    fail "version.json 的 latest=$ML ≠ 包版本 $PV —— 玩家看到的仍是旧版本号，检测不到更新"
    echo "     ↳ 修法：sudo lswf-manifest $PV ./public/download/version.json"
  else
    ok "清单 latest 与包版本一致（$PV）"
  fi

  RD="$(jget "$MANI" releasedAt)"
  if [ -z "$RD" ]; then
    warn "version.json 缺 releasedAt（客户端不读它，但人工排查要用）"
  elif [ "${RD:0:4}" -lt "$(date +%Y)" ] 2>/dev/null; then
    warn "releasedAt=$RD 明显偏旧 —— 确认不是忘了改日期"
  else
    ok "releasedAt=$RD"
  fi

  DL="$(jget "$MANI" downloads.win64)"
  if [ -z "$DL" ]; then
    fail "version.json 没有 downloads.win64 —— 玩家点了更新却没地方下"
  else
    case "$DL" in
      *"v$PV"*) ok "下载链接指向本版本安装包" ;;
      *) warn "下载链接不是本版本（$(printf '%s' "$DL" | grep -oE 'lswf-desktop-v[0-9.]+' || echo '无法识别')）"\
              "—— 玩家会下到旧安装包；本版若没出桌面包，请先出包再发" ;;
    esac
  fi

  N_CNT="$(node -e '
    try{const m=require(process.argv[1]);const n=Array.isArray(m.notes)?m.notes.filter(s=>String(s).trim()).length:0;process.stdout.write(String(n));}catch(e){}' "$MANI" 2>/dev/null)"
  if [ "${N_CNT:-0}" -ge 1 ]; then
    ok "更新说明 $N_CNT 条"
  else
    warn "notes 为空 —— 客户端更新弹窗会没有说明（玩家不知道更新了什么）"
  fi
fi

echo
if [ "$FAILS" = 0 ]; then
  echo "✅ 结论：允许发版（警告 $WARNS 条）"
  exit 0
else
  echo "🔴 结论：**拒绝发版**（$FAILS 条硬伤，$WARNS 条警告）"
  echo "   线上**未做任何改动**。"
  echo "   最常见原因：**你是在旧副本上改的** —— 按 README「先取基准」取最新源码，把改动搬过去再发包。"
  exit 1
fi
