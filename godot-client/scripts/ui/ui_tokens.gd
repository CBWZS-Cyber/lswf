extends RefCounted
## 设计 token —— **唯一来源**。规范与依据见 `docs/UI设计方案.html`。
##
## 【为何单独一个文件】项目硬约束是「单文件 ≤200 行」，ui_kit.gd 已经不短；
##   把 token 抽出来既守住约束，也避免"改一个色值要翻遍七个视图"。
##
## 【三条铁律】
##   1. 改任何颜色前先跑 `tools/contrast_check.js` —— 正文色对比度必须 ≥ 4.5:1（WCAG AA）。
##      曾经的坑：#8d8878 只有 3.54:1、#a9a396 只有 2.40:1，正文根本读不清。
##   2. 字号只用下面 5 档；**不要再写 13 / 15 / 16 这类"差 1px"的字号**（肉眼只觉乱）。
##   3. 间距走 4pt 栅格；圆角只用 3 档。

# ── 中性 ──
const INK: String = "#2c2a26"
const INK2: String = "#5f5e5a"
## 提示 / 占位字（AA 5.40:1）
const INK3: String = "#6f6a5c"
const PAPER: String = "#f3f1ea"
const PAPER_2: String = "#faf8f2"
const CARD: String = "#ffffff"
## 内部分隔线（描边管轮廓、分隔线管层次，故比 PANEL_BORDER 浅一档）
const LINE: String = "#e3ded1"
const LINE_2: String = "#d8d2c2"
const FIELD_INK: String = "#3a342b"

# ── 品牌 / 行动 ──
## 竹简褐：游戏内动作按钮统一用它（不要每类动作一个颜色）
const BTN_BG: String = "#6b5d3e"
## 印章绛红：一屏最多一个主行动
const BTN_PRIMARY: String = "#8c3b2b"
## 墨绿：次行动
const BTN_SECOND: String = "#37655a"
const BTN_DISABLED: String = "#b9b2a3"

# ── 语义色（涨红跌绿，中国习惯）──
const GAIN: String = "#b8342a"
const LOSS: String = "#1f7a4d"
const WARN: String = "#8a6a12"
const DANGER: String = "#a02f22"

# ── 字阶（5 档，相邻至少差 2px）──
const FS_MICRO: int = 11
const FS_CAPTION: int = 12
const FS_BODY: int = 14
const FS_TITLE: int = 17
const FS_DISPLAY: int = 26

# ── 间距（4pt 栅格）──
const SP_1: int = 4
const SP_2: int = 8
const SP_3: int = 12
const SP_4: int = 16
const SP_6: int = 24
const SP_8: int = 32

# ── 圆角：控件 / 面板 / 卡片 ──
const R_CTL: int = 6
const R_PANEL: int = 10
const R_CARD: int = 16

## 触控模式（手机竖屏）：按钮热区放大到 ≥44px。由 main.gd 的窄屏分支置位。
static var TOUCH_BIG: bool = false
