#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
给「线上版 engine.js」打最小补丁：加上 clampWishText（愿望文本码点安全截断）并导出。

【为什么不能用本地 engine.js 覆盖线上】
  2026-10-07 实测：线上 /opt/lswf/engine.js（mtime 2026-10-05 15:20，115201 B）
  与本地工作区 engine.js（112153 B）**内容已分叉** —— 线上那份含另一条线的
  巡防重做（+25/+32 戒备延续）、收买阈值重校（baseDef≤200/siteDef≤340）、
  附庸纳贡 16、AI 巡防配额、商盟 AI 收买三重节制 等改动。
  直接用本地文件覆盖 = **把这些成果全部回退**（历史上已发生过同类事故）。

  所以本脚本以**线上文件为基线**，只做加法的三处改动：
    ① 在 resolveWishByGMCore 之前插入 WISH_TEXT_MAX + clampWishText 定义
    ② 把该函数里的 `.slice(0, 50)` 换成 clampWishText(text)
    ③ 在 module.exports 里补出 clampWishText / WISH_TEXT_MAX

用法：
  scp zhanqi-cloud:/opt/lswf/engine.js /tmp/live_engine.js
  python patch_live_engine.py /tmp/live_engine.js /tmp/engine_patched.js
  # 校验：node --check /tmp/engine_patched.js && diff /tmp/live_engine.js /tmp/engine_patched.js
"""
import sys

FUNC_BLOCK = """// 愿望文本的**码点安全**截断（服务端兜底）。上限仍为 50 字（**设计参数不变**）。
//   ⚠️ 不要用 `.slice(0, 50)`：它按 UTF-16 code unit 切，会把 emoji / 非 BMP 汉字劈成半个字符；
//      前端已改为「实时码点计数 + 超长拦提交」，这里只兜住绕过前端的异常请求。
//   【2026-10-07 补丁】线上 engine.js 先前缺此函数 —— 本条由部署方以最小补丁加上，
//      与本地工作区 engine.js 的同名实现一致；若日后由另一条线整体部署 engine.js，请保留它。
const WISH_TEXT_MAX = 50;
function clampWishText(s) {
  const t = String(s == null ? '' : s).trim();
  const cp = Array.from(t);
  return cp.length > WISH_TEXT_MAX ? cp.slice(0, WISH_TEXT_MAX).join('') : t;
}

"""

ANCHOR_FN = "function resolveWishByGMCore(g, fac, text) {"
OLD_SLICE = "const raw = (text || '').trim().slice(0, 50);"
NEW_SLICE = "const raw = clampWishText(text);   // 【补丁】原为 .slice(0,50)，按 UTF-16 切会劈坏 emoji"
ANCHOR_EXPORT = "  isAbusive, isStrictAbuse, ABUSE_STRICT_RE, FAVOR_STRICT,\n};"
NEW_EXPORT = ("  isAbusive, isStrictAbuse, ABUSE_STRICT_RE, FAVOR_STRICT,\n"
              "  // 愿望文本的码点安全截断（服务端共用，避免各写一套）【2026-10-07 补丁】\n"
              "  clampWishText, WISH_TEXT_MAX,\n};")


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else "/tmp/live_engine.js"
    dst = sys.argv[2] if len(sys.argv) > 2 else "/tmp/engine_patched.js"
    t = open(src, encoding="utf-8").read()

    # 幂等：已打过补丁就直接退出成功
    if "function clampWishText" in t:
        print("已含 clampWishText，无需重复打补丁")
        open(dst, "w", encoding="utf-8", newline="").write(t)
        return 0

    for name, needle in (("resolveWishByGMCore 锚点", ANCHOR_FN),
                         ("slice 行", OLD_SLICE),
                         ("导出锚点", ANCHOR_EXPORT)):
        n = t.count(needle)
        if n != 1:
            print(f"✗ 锚点「{name}」命中 {n} 次（应为 1）—— 中止，不改文件", file=sys.stderr)
            return 1

    t = t.replace(ANCHOR_FN, FUNC_BLOCK + ANCHOR_FN, 1)
    t = t.replace(OLD_SLICE, NEW_SLICE, 1)
    t = t.replace(ANCHOR_EXPORT, NEW_EXPORT, 1)

    open(dst, "w", encoding="utf-8", newline="").write(t)
    print(f"✓ 已生成 {dst}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
