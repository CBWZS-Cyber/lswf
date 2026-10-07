extends RefCounted
## 通用 UI 小工具：颜色、字体、面板与按钮工厂。
##
## 从 main.gd 拆出 —— 它们是**无状态纯函数**，被所有视图模块（地图/势力/战报/行动/许愿）复用。
## 全部为 static，调用方 `const Kit := preload(...)` 后直接用，无需实例。
##
## 【命名约定】函数名带尾下划线的（如 make_label）用于避开与 Godot 内置标识符重名的风险；
##   颜色常量集中在此，main.gd 以 `const INK := Kit.INK` 方式引用，保证单一来源。

const INK: String = "#2c2a26"
const INK2: String = "#5f5e5a"
const PAPER: String = "#f3f1ea"
const FIELD_INK: String = "#3a342b"
const BTN_BG: String = "#6b5d3e"
const BTN_DISABLED: String = "#b9b2a3"
const PANEL_BG: String = "#ffffff"
const PANEL_BORDER: String = "#c9c2b2"

## 设计 token 集中在 ui_tokens.gd（规范见 docs/UI设计方案.html）。此处再导出一次，
## 调用方仍可写 `Kit.INK3` / `Kit.FS_BODY`，不必每个视图都 preload 一遍 token。
const Tok := preload("res://scripts/ui/ui_tokens.gd")
const INK3: String = Tok.INK3
const PAPER_2: String = Tok.PAPER_2
const CARD: String = Tok.CARD
const LINE: String = Tok.LINE
const LINE_2: String = Tok.LINE_2
const BTN_PRIMARY: String = Tok.BTN_PRIMARY
const BTN_SECOND: String = Tok.BTN_SECOND
const GAIN: String = Tok.GAIN
const LOSS: String = Tok.LOSS
const WARN: String = Tok.WARN
const DANGER: String = Tok.DANGER
const FS_MICRO: int = Tok.FS_MICRO
const FS_CAPTION: int = Tok.FS_CAPTION
const FS_BODY: int = Tok.FS_BODY
const FS_TITLE: int = Tok.FS_TITLE
const FS_DISPLAY: int = Tok.FS_DISPLAY
const SP_1: int = Tok.SP_1
const SP_2: int = Tok.SP_2
const SP_3: int = Tok.SP_3
const SP_4: int = Tok.SP_4
const SP_6: int = Tok.SP_6
const SP_8: int = Tok.SP_8
const R_CTL: int = Tok.R_CTL
const R_PANEL: int = Tok.R_PANEL
const R_CARD: int = Tok.R_CARD

## 势力显示名（视图层用；规则层请用 RuleData.faction(key).name）
const FNAME: Dictionary = {
	"civilian": "平民", "bandit": "土匪", "esper": "异能者",
	"merchant": "商盟", "royalist": "保皇党",
}

## 五方键的显示顺序（也是引擎的回合行动顺序，与 engine.js 的 FKEYS 一致）
const FKEYS: Array = ["civilian", "bandit", "esper", "merchant", "royalist"]

## 势力配色：**兼作正文/小字色**，故已按 WCAG AA 调深（见 tools/contrast_check.js）
##   平民 #2e8b57(4.25:1 不达标) → #1f6b42(6.48:1)；商盟 #ba7517(3.72:1) → #8a5510(6.20:1)
const FCOLOR: Dictionary = {
	"civilian": "#1f6b42", "bandit": "#c0392b", "esper": "#8e44ad",
	"merchant": "#8a5510", "royalist": "#4a6fb0",
}

## 无主据点的颜色
const NEUTRAL_COLOR: String = "#999999"


## 势力显示名；空字符串（无主）返回"无主"
static func faction_name(key: String) -> String:
	if key == "":
		return "无主"
	return String(FNAME.get(key, "无主"))


## 势力标识色；空字符串（无主）返回中性色
static func faction_color(key: String) -> String:
	if key == "":
		return NEUTRAL_COLOR
	return String(FCOLOR.get(key, NEUTRAL_COLOR))


## 安全取整（null → 0）。用于读取快照里可能为 null 的数值字段。
static func to_int(v: Variant) -> int:
	if v == null:
		return 0
	return int(v)


## 安全取浮点（null → 0.0）
static func to_float(v: Variant) -> float:
	if v == null:
		return 0.0
	return float(v)


## 安全取字符串（null → ""）。
## ⚠ 不要写 String(null)：GDScript 里那不是合法构造，会报
##   "Nonexistent 'String' constructor" 并返回默认值，让调用方拿到错误结果。
static func to_str(v: Variant) -> String:
	if v == null:
		return ""
	return str(v)


## 清空容器内所有子节点（含 queue_free）
static func clear(n: Node) -> void:
	for c: Node in n.get_children():
		n.remove_child(c)
		c.queue_free()


static func make_label(text: String, size: int = 13, bold: bool = false, color: String = INK) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", Color(color))
	if bold:
		# 粗体用**同色描边**实现。⚠️ 描边别超过 1px：本项目没有粗体字体资源，
		#   描边一大，12~16px 的角色字就会糊成一坨。（原实现用 font_shadow_color，
		#   阴影自带偏移 → 小字号直接"重影"。）
		l.add_theme_color_override("font_outline_color", Color(color))
		l.add_theme_constant_override("outline_size", 1)
	l.autowrap_mode = TextServer.AUTOWRAP_OFF
	return l


## 带底色的小字段标签（用于"人口／粮／武"这类数值块）
static func make_field(text: String, size: int = 13, bold: bool = false) -> Label:
	var l := make_label(text, size, bold)
	l.add_theme_color_override("font_color", Color(FIELD_INK))
	return l


static func stylebox(bg: String, border: String, radius: int, bw: int) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(bg)
	sb.border_color = Color(border)
	sb.set_border_width_all(bw)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 10
	sb.content_margin_right = 10
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	return sb


static func make_panel(bg: String = PANEL_BG, border: String = PANEL_BORDER,
		radius: int = 10, bw: int = 1) -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", stylebox(bg, border, radius, bw))
	return p


## 左色条面板 —— 需要用**颜色标识归属**的卡片（势力卡/选势力卡）用它：
##   左侧一道 5~7px 的色条比整圈描边更醒目，也不会把卡面切得七零八落。
static func make_panel_accent(bg: String, accent: String, radius: int = R_PANEL,
		bar: int = 5, bw: int = 2) -> PanelContainer:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(bg)
	sb.border_color = Color(accent)
	sb.set_border_width_all(bw)
	sb.border_width_left = bar
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 10
	sb.content_margin_bottom = 10
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", sb)
	return p


static func btn_stylebox(bg: String, pad_x: int = 10, pad_y: int = 5,
		bw: int = 0) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(bg)
	sb.set_corner_radius_all(R_CTL)
	if bw > 0:
		sb.border_color = Color(darken(bg, 0.25))
		sb.set_border_width_all(bw)
	# 触控模式把热区撑到 ≥44px（Android 竖屏；桌面不需要）
	var px: int = pad_x + (10 if Tok.TOUCH_BIG else 0)
	var py: int = pad_y + (8 if Tok.TOUCH_BIG else 0)
	sb.content_margin_left = px
	sb.content_margin_right = px
	sb.content_margin_top = py
	sb.content_margin_bottom = py
	return sb


## 键盘焦点环：2px 主题色描边 + 3px 外扩（外扩不挤压布局，键盘用户才看得见焦点）
static func focus_stylebox() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.draw_center = false
	sb.border_color = Color(BTN_PRIMARY)
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(R_CTL + 3)
	sb.set_expand_margin_all(3)
	return sb


## 破坏性 / 次级动作按钮：描边幽灵样式（视觉权重低，不与主行动抢注意力）。
## 规范：破坏性操作（如「清空」）一律用它 + 二次确认，不用实心按钮。
static func make_btn_ghost(text: String, cb: Callable, ink: String = INK2) -> Button:
	var b := Button.new()
	b.text = text
	b.add_theme_font_size_override("font_size", FS_BODY)
	b.add_theme_stylebox_override("normal", ghost_stylebox(ink, 1))
	b.add_theme_stylebox_override("hover", ghost_stylebox(ink, 2))
	b.add_theme_stylebox_override("pressed", ghost_stylebox(ink, 2))
	b.add_theme_stylebox_override("focus", focus_stylebox())
	b.add_theme_color_override("font_color", Color(ink))
	b.pressed.connect(cb)
	return b


static func ghost_stylebox(ink: String, bw: int) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	var border := Color(ink)
	border.a = 0.6
	sb.bg_color = Color(1, 1, 1, 0.0)
	sb.border_color = border
	sb.set_border_width_all(bw)
	sb.set_corner_radius_all(R_CTL)
	var px: int = 16 + (10 if Tok.TOUCH_BIG else 0)
	# ⚠️ 纵向内边距必须与 btn_stylebox 的 5 一致 —— 原为 8，导致幽灵按钮比实心按钮
	#    **高 6px**：并排时（「清空」vs「提交」）底部不齐，五张势力卡的按钮也不在同一水平线。
	#    （实测抓出：tests/pick_ui_check.gd 的 B11）
	var py: int = 5 + (8 if Tok.TOUCH_BIG else 0)
	sb.content_margin_left = px
	sb.content_margin_right = px
	sb.content_margin_top = py
	sb.content_margin_bottom = py
	return sb


static func darken(hex: String, amount: float) -> String:
	return Color(hex).darkened(amount).to_html(false)


static func make_btn(text: String, cb: Callable, bg: String = BTN_BG,
		font_size: int = FS_BODY, pad_x: int = 10, pad_y: int = 5, bw: int = 0) -> Button:
	var b := Button.new()
	b.text = text
	b.add_theme_font_size_override("font_size", font_size)
	b.add_theme_stylebox_override("normal", btn_stylebox(bg, pad_x, pad_y, bw))
	b.add_theme_stylebox_override("hover", btn_stylebox(darken(bg, 0.12), pad_x, pad_y, bw))
	b.add_theme_stylebox_override("pressed", btn_stylebox(darken(bg, 0.22), pad_x, pad_y, bw))
	b.add_theme_stylebox_override("disabled", btn_stylebox(BTN_DISABLED, pad_x, pad_y, bw))
	b.add_theme_stylebox_override("focus", focus_stylebox())
	b.add_theme_color_override("font_color", Color("#ffffff"))
	b.add_theme_color_override("font_disabled_color", Color("#efeee9"))
	b.pressed.connect(cb)
	return b


## 主行动按钮（大厅用）：字号更大、内边距更宽、1px 描边、横向撑满所在栏。
static func make_cta_btn(text: String, cb: Callable, bg: String = BTN_BG) -> Button:
	var b := make_btn(text, cb, bg, FS_TITLE, 22, 9, 1)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return b


## 带柔和投影的卡片面板 —— 比 make_panel「厚」：更大圆角、更大内边距、投影。
## 用于大厅这类需要视觉焦点的居中卡片（make_panel 保持原样，不要改它，其他视图在用）。
static func make_card(bg: String = PANEL_BG, border: String = PANEL_BORDER,
		radius: int = 14, pad_h: int = 28, pad_v: int = 24) -> PanelContainer:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(bg)
	sb.border_color = Color(border)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(radius)
	sb.shadow_color = Color(0.0, 0.0, 0.0, 0.13)
	sb.shadow_size = 10
	sb.shadow_offset = Vector2(0, 4)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", sb)
	return p


## 1px 水平分隔线（放进 VBoxContainer 会自动撑满宽度）
static func hline(color: String = LINE) -> ColorRect:
	var r := ColorRect.new()
	r.color = Color(color)
	r.custom_minimum_size = Vector2(0, 1)
	return r


## 1px 垂直分隔线（放进 HBoxContainer）
static func vline(color: String = LINE) -> ColorRect:
	var r := ColorRect.new()
	r.color = Color(color)
	r.custom_minimum_size = Vector2(1, 0)
	return r


## 居中的标题标签（在 VBox 里默认横向撑满，故设置对齐即可居中）
static func make_title(text: String, size: int = FS_DISPLAY, color: String = INK) -> Label:
	var l := make_label(text, size, true, color)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	return l


## 居中的说明文字
static func make_center_hint(text: String, size: int = FS_BODY, color: String = INK2) -> Label:
	var l := make_label(text, size, false, color)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	return l


## 输入框样式：浅底 + 圆角；聚焦换主题色描边；err=true 红框（配合 set_field_error）
static func field_stylebox(err: bool, focused: bool = false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color("#ffffff" if focused else "#fbfaf6")
	sb.border_color = Color(DANGER if err else (BTN_BG if focused else LINE_2))
	sb.set_border_width_all(2 if (focused or err) else 1)
	sb.set_corner_radius_all(8)
	sb.content_margin_left = 10
	sb.content_margin_right = 10
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	return sb


static func make_line_edit(placeholder: String, width: int = 220, font_size: int = FS_BODY) -> LineEdit:
	var e := LineEdit.new()
	e.placeholder_text = placeholder
	e.custom_minimum_size = Vector2(width, 38)
	e.add_theme_font_size_override("font_size", font_size)
	e.add_theme_stylebox_override("normal", field_stylebox(false))
	e.add_theme_stylebox_override("focus", field_stylebox(false, true))
	e.add_theme_color_override("font_color", Color(INK))
	# 占位字用 INK3：原来的 #a9a396 只有 2.40:1，等于看不见
	e.add_theme_color_override("font_placeholder_color", Color(INK3))
	return e


## 标红 / 取消标红一个输入框（如「房间码为空」）。校验通过后记得再调一次 err=false。
static func set_field_error(e: LineEdit, err: bool) -> void:
	e.add_theme_stylebox_override("normal", field_stylebox(err))
	e.add_theme_stylebox_override("focus", field_stylebox(err, true))


## 多行输入框（许愿用）。TextEdit 的默认样式是系统灰底灰边，与整站风格不符 ——
## 这里复用 field_stylebox，与 make_line_edit 完全同一套字段样式（含聚焦态的 brass 描边）。
static func make_text_edit(placeholder: String, height: int = 56,
		font_size: int = FS_BODY) -> TextEdit:
	var e := TextEdit.new()
	e.placeholder_text = placeholder
	e.custom_minimum_size = Vector2(0, height)
	e.add_theme_font_size_override("font_size", font_size)
	e.add_theme_stylebox_override("normal", field_stylebox(false))
	e.add_theme_stylebox_override("focus", field_stylebox(false, true))
	e.add_theme_stylebox_override("read_only", field_stylebox(false))
	e.add_theme_color_override("font_color", Color(INK))
	e.add_theme_color_override("font_placeholder_color", Color(INK3))
	e.add_theme_color_override("font_readonly_color", Color(INK3))
	e.add_theme_color_override("caret_color", Color(BTN_BG))
	e.add_theme_color_override("selection_color", Color(BTN_BG, 0.22))
	e.add_theme_constant_override("line_spacing", 4)
	# 长愿望要自动折行，否则只能横向拖
	e.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	return e


## 下拉选择框（OptionButton）的统一样式 —— 再也不用 Godot 默认的灰框。
## 与 brass 按钮**同色系、不同形态**：白底 + 1px brass 描边 + 深墨字，靠「描边 vs 实心」
## 区分「选值」与「动作」。一行里并排两三个下拉时，也不会和实心按钮糊成一片褐色块。
##   · hover 底色转 PAPER_2、按下时描边换印章红 —— 三态反馈与 make_btn 一套逻辑
##   · `modulate_arrow=true` 让箭头跟随 font_color（默认箭头是写死的灰，不跟主题走）
static func make_option(min_width: int = 0, font_size: int = FS_BODY) -> OptionButton:
	var ob := OptionButton.new()
	ob.custom_minimum_size = Vector2(min_width, 0)
	ob.add_theme_font_size_override("font_size", font_size)
	ob.add_theme_stylebox_override("normal", select_stylebox(CARD, BTN_BG, 1))
	ob.add_theme_stylebox_override("hover", select_stylebox(PAPER_2, BTN_BG, 1))
	ob.add_theme_stylebox_override("pressed", select_stylebox(PAPER_2, BTN_PRIMARY, 2))
	ob.add_theme_stylebox_override("focus", focus_stylebox())
	ob.add_theme_stylebox_override("disabled", select_stylebox(PAPER_2, BTN_DISABLED, 1))
	ob.add_theme_color_override("font_color", Color(INK))
	ob.add_theme_color_override("font_hover_color", Color(INK))
	ob.add_theme_color_override("font_pressed_color", Color(INK))
	ob.add_theme_color_override("font_focus_color", Color(INK))
	ob.add_theme_color_override("font_disabled_color", Color(INK3))
	ob.add_theme_constant_override("arrow_margin", 8)
	ob.add_theme_constant_override("modulate_arrow", 1)   # 箭头跟随 font_color
	style_popup(ob.get_popup())
	return ob


## 下拉框底：与 btn_stylebox 同一套内边距规则（触控模式同步放大热区）
static func select_stylebox(bg: String, border: String, bw: int) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(bg)
	sb.border_color = Color(border)
	sb.set_border_width_all(bw)
	sb.set_corner_radius_all(R_CTL)
	sb.content_margin_left = 10 + (10 if Tok.TOUCH_BIG else 0)
	sb.content_margin_right = 30                                  # 右侧给箭头留位
	var py: int = 5 + (8 if Tok.TOUCH_BIG else 0)
	sb.content_margin_top = py
	sb.content_margin_bottom = py
	return sb


## 展开后的选项菜单：白底圆角 + 描边（默认是系统灰底，与整站风格不符）
static func style_popup(pm: PopupMenu) -> void:
	var panel := StyleBoxFlat.new()
	panel.bg_color = Color(CARD)
	panel.border_color = Color(LINE_2)
	panel.set_border_width_all(1)
	panel.set_corner_radius_all(R_PANEL)
	panel.content_margin_left = 6
	panel.content_margin_right = 6
	panel.content_margin_top = 6
	panel.content_margin_bottom = 6
	pm.add_theme_stylebox_override("panel", panel)

	var hover := StyleBoxFlat.new()
	hover.bg_color = Color(PAPER)
	hover.set_corner_radius_all(R_CTL)
	pm.add_theme_stylebox_override("hover", hover)

	pm.add_theme_color_override("font_color", Color(INK))
	pm.add_theme_color_override("font_hover_color", Color(BTN_PRIMARY))
	pm.add_theme_color_override("font_separator_color", Color(INK3))
	pm.add_theme_font_size_override("font_size", FS_BODY)
	pm.add_theme_constant_override("v_separation", SP_1)
	pm.add_theme_constant_override("item_start_padding", 8)


## CJK 字数（许愿限 50 字用）。按 Unicode 码点计，避免把一个汉字算成多字节。
static func cjk_len(s: String) -> int:
	return s.length()


## 把 box 所在的 ScrollContainer 滚到底部。
## 【用途】战报日志按**正序**渲染（旧的在前、最新一条在最下面）—— 内容一多，
##   最新那条会落到可视区外，玩家得手动往下拉。这里在每次重绘后把滚动条推到底。
## 【为什么 set_deferred】子节点是刚 add_child 的，容器要到下一帧才重算高度；
##   同一帧里直接设 scroll_vertical 会被当作"超出最大值"而失效。
static func scroll_to_bottom(box: Node) -> void:
	if box == null:
		return
	var p: Node = box.get_parent()
	if p is ScrollContainer:
		(p as ScrollContainer).set_deferred("scroll_vertical", 1 << 30)
