extends Control
## 乱世五方 · 开始界面
##
## 视觉：**并入游戏内的设计系统**（ui_tokens / ui_kit）——
##   纸色底 + 白卡投影 + 墨色品牌标题 + 印章红主按钮，与大厅/选势力/对局完全同一套语言。
##
##   此前沿用战棋工程的「深蓝灰底 + 金色按钮」，与游戏内是两套语言；且标题用
##   `font_shadow_color` 偏移模拟粗体（会带毛边）。2026-10-04 重做。
##
## 入口：联机模式 / 离线模式 / 退出。
##   联机模式 → 连自有云服务端（大厅建房/加入），点之前先过版本闸门
##   离线模式 → 本地规则引擎，1 人 + 4 AI 单机对局
##
## 布局：容器自适应（CenterContainer 居中），**不再手写 1280×720 基准缩放** ——
##   项目已关 stretch 走 1:1 像素，手写缩放那套是历史遗留。

const Kit := preload("res://scripts/ui/ui_kit.gd")
const NEXT_SCENE := "res://scenes/main.tscn"
const VersionGateScript := preload("res://scripts/ui/version_gate.gd")
const ScreenUtil := preload("res://scripts/ui/screen_util.gd")

## 卡片宽度：桌面 480 才压得住版面；窄屏时被窗口自然压缩
const CARD_W: int = 480
## 品牌标题专用字号（logotype）—— 不参与正文的 5 档字阶
const FS_LOGO: int = 48
## 三个入口按钮统一高度（否则幽灵样式会比实心矮一截）
const BTN_H: int = 46

var _main_card: Control
var _sub_card: Control
var _gate: Control


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_apply_stretch()
	get_window().size_changed.connect(_apply_stretch)
	# 边栏是自绘的，窗口尺寸变了要重画
	resized.connect(queue_redraw)

	var bg := ColorRect.new()
	bg.color = Color(Kit.PAPER)
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	# ⚠️ 底色是全屏子节点，默认会盖住父节点 `_draw` 画的边栏 —— 必须让它退到父节点之后
	bg.show_behind_parent = true
	add_child(bg)

	# 一块居中区域：主菜单与离线子菜单**共用同一位置**（切换时不会跳）
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)

	_main_card = _build_main()
	center.add_child(_main_card)
	_sub_card = _build_offline()
	_sub_card.visible = false
	center.add_child(_sub_card)

	# 版本闸门：**一打开就探测**（后台跑，不阻塞任何操作）。
	#   有新版 / 版本不兼容 → 弹层说清楚，并给下载引导；没结论就静默。
	_gate = VersionGateScript.new()
	add_child(_gate)
	# 玩家在版本弹层里点「先玩离线」→ 直接把离线子菜单摆到他面前
	_gate.notice_closed.connect(func(go_offline: bool) -> void:
		if go_offline:
			_show_offline())
	_gate.run()


# ─────────────────────────────────────────────
# 两张卡片
# ─────────────────────────────────────────────
func _build_main() -> Control:
	var p: Dictionary = _panel("乱世五方", FS_LOGO, "五方争雄 · 回合制策略 · 可跨端联机")
	var btns: VBoxContainer = p["btns"]
	# 按钮按「后果」分级：联机＝主行动（印章红）；离线＝常规（brass）；退出＝幽灵（低权重）
	btns.add_child(_entry_btn("联网模式", func() -> void: _goto(true), Kit.BTN_PRIMARY))
	btns.add_child(_entry_btn("离线模式", _show_offline, Kit.BTN_BG))
	btns.add_child(_entry_btn("退出", func() -> void: get_tree().quit(), ""))
	# 版本 / F11 提示不放在卡里 —— 挪到左下角当"落款"，卡片才清爽（见 _draw）
	return p["card"] as Control


func _build_offline() -> Control:
	var p: Dictionary = _panel("离线模式", Kit.FS_DISPLAY,
		"本地规则引擎 · 1 人 + 4 AI 单机对局\n无需联网；许愿用内置关键词规则（基础许愿）")
	var btns: VBoxContainer = p["btns"]
	btns.add_child(_entry_btn("开始单机对局", func() -> void: _goto(false), Kit.BTN_PRIMARY))
	btns.add_child(_entry_btn("返回", _show_main, ""))
	return p["card"]


## 卡片骨架：标题块（标题 + 印章横线 + 副标题）→ 按钮区。
## 返回 { card, btns } —— 调用方往 btns 里塞按钮。
## 层次靠**间距差**拉开：块间 16px、块内 8px、按钮之间 12px，
##   全都用同一档间距会让标题糊进按钮里（第一版就是这样，看着"挤"）。
func _panel(title: String, title_size: int, sub: String) -> Dictionary:
	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_8, Kit.SP_8)
	card.custom_minimum_size = Vector2(CARD_W, 0)

	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", Kit.SP_4)
	card.add_child(col)

	var head := VBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_2)
	head.add_child(Kit.make_title(title, title_size))
	head.add_child(_seal_rule())
	head.add_child(Kit.make_center_hint(sub, Kit.FS_TITLE, Kit.INK3))
	col.add_child(head)

	var btns := VBoxContainer.new()
	btns.add_theme_constant_override("separation", Kit.SP_3)
	col.add_child(btns)
	return { "card": card, "btns": btns, "col": col }


func _show_offline() -> void:
	_main_card.visible = false
	_sub_card.visible = true


func _show_main() -> void:
	_sub_card.visible = false
	_main_card.visible = true


# ─────────────────────────────────────────────
# 组件
# ─────────────────────────────────────────────
## 印章红短横线：品牌标题下的"落款"装饰（大厅用同款）
func _seal_rule() -> Control:
	var h := HBoxContainer.new()
	h.alignment = BoxContainer.ALIGNMENT_CENTER
	var bar := ColorRect.new()
	bar.color = Color(Kit.BTN_PRIMARY)
	bar.custom_minimum_size = Vector2(56, 4)
	h.add_child(bar)
	return h


## 入口按钮。bg 为空 → 幽灵样式（低权重，用于「退出 / 返回」这类不该抢注意力的动作）。
## 三者统一高度，否则幽灵按钮会比实心矮一截，三个按钮就不齐了。
func _entry_btn(text: String, cb: Callable, bg: String) -> Button:
	var b: Button = Kit.make_btn_ghost(text, cb) if bg == "" \
		else Kit.make_cta_btn(text, cb, bg)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.custom_minimum_size = Vector2(0, BTN_H)
	return b


## 拉伸策略（与 main 共用 screen_util）：桌面 keep ＝等比放大（全屏时字跟着变大）；
## 窄屏 EXPAND ＝重排（否则 keep 会把 1440×900 整块缩小加黑边）。
func _apply_stretch() -> void:
	ScreenUtil.apply_stretch(get_window(), ScreenUtil.is_narrow(get_window()))


# ─────────────────────────────────────────────
# 外框装饰（自绘）
# ─────────────────────────────────────────────
## 中央一张卡、四周大片留白 → 不"收边"会显得空得没有道理（用户反馈）。
## 这里按中式卷轴/画框的边栏做法收住版面：
##   ① 一圈双线边框（外深内浅，像古籍的边栏线）
##   ② 四角 brass 护角（比边框粗，定住四个角）
##   ③ 右下角一枚印章红落款（2×2 "乱世五方"）
## 为什么自绘而不拼节点：这些线不交互、不参与布局，`_draw` 更省，且天然随窗口自适应。
## 左下角落款文案。这些字是 `_draw` 画的、不是 Label —— 抽成常量/函数，
## 好让回归断言还能检查到它们（"是否真的画出来"靠渲染截图人工确认）。
const CORNER_HINT: String = "按 F11 切换全屏"


func version_text() -> String:
	return "乱世五方 v%s" % str(ProjectSettings.get_setting("application/config/version", ""))


func _draw() -> void:
	var sz: Vector2 = size
	if sz.x < 560.0 or sz.y < 420.0:
		return                                  # 窗口太小就不画，免得糊成一团

	var m1: float = 24.0
	var m2: float = 29.0
	draw_rect(Rect2(m1, m1, sz.x - 2.0 * m1, sz.y - 2.0 * m1), Color(Kit.INK, 0.26), false, 1.0)
	draw_rect(Rect2(m2, m2, sz.x - 2.0 * m2, sz.y - 2.0 * m2), Color(Kit.INK, 0.13), false, 1.0)

	# 四角护角：从角点沿两条边各引一段 brass 粗线
	var brass := Color(Kit.BTN_BG)
	var arm: float = 28.0
	var th: float = 3.0
	var corners: Array[Vector2] = [
		Vector2(m1, m1), Vector2(sz.x - m1, m1),
		Vector2(m1, sz.y - m1), Vector2(sz.x - m1, sz.y - m1),
	]
	for p: Vector2 in corners:
		var dx: float = 1.0 if p.x < sz.x * 0.5 else -1.0
		var dy: float = 1.0 if p.y < sz.y * 0.5 else -1.0
		draw_line(p, p + Vector2(arm * dx, 0.0), brass, th)
		draw_line(p, p + Vector2(0.0, arm * dy), brass, th)

	# 右下角落款印章
	var seal: float = 56.0
	var sp := Vector2(sz.x - m1 - 26.0 - seal, sz.y - m1 - 26.0 - seal)
	draw_rect(Rect2(sp, Vector2(seal, seal)), Color(Kit.BTN_PRIMARY), true)
	draw_rect(Rect2(sp + Vector2(3.0, 3.0), Vector2(seal - 6.0, seal - 6.0)),
		Color(Kit.PAPER, 0.5), false, 1.0)
	var f: Font = ThemeDB.fallback_font
	var fs: int = 16
	var ink := Color(Kit.PAPER)
	draw_string(f, sp + Vector2(0.0, 24.0), "乱世", HORIZONTAL_ALIGNMENT_CENTER, seal, fs, ink)
	draw_string(f, sp + Vector2(0.0, 44.0), "五方", HORIZONTAL_ALIGNMENT_CENTER, seal, fs, ink)

	# 左下角"落款"：版本号 + 全屏提示（比放卡片里更像古籍的边注，也让卡片保持清爽）
	draw_string(f, Vector2(m1 + 26.0, sz.y - m1 - 30.0), version_text(),
		HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Color(Kit.INK3))
	draw_string(f, Vector2(m1 + 26.0, sz.y - m1 - 14.0), CORNER_HINT,
		HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color(Kit.INK3, 0.75))


func _goto(online: bool) -> void:
	if online:
		Session.set_online()
	else:
		Session.set_offline()
	get_tree().change_scene_to_file(NEXT_SCENE)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_F11:
		var w := get_window()
		w.mode = Window.MODE_WINDOWED if w.mode == Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN
