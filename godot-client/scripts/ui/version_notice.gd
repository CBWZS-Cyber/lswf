extends Control
## 乱世五方 · 版本提示弹层（**启动时**，有新版或版本不兼容才出现）
##
## 为什么要有它：以前"有新版"只在开始界面底部挂一行小字，玩家基本看不见；
## "跟服务端不兼容"更是要等进了房间才在顶栏闪一下 —— 那时人已经选好势力了。
## 现在启动探测一有结论就先说清楚：**什么问题、要不要紧、点哪里更新、不更新怎么玩**。
##
## 🔴 铁律：**永不阻塞**。任何分支都必须留一条"先玩着"的退路
##    （稍后再玩 / 先玩离线 / 后台继续），绝不把玩家挡在游戏外面。

signal dismissed(go_offline: bool)   # 玩家选择先玩着；go_offline = 顺手切到离线模式
signal download_requested()          # 自动更新可用，玩家点了「立即下载」
signal retry_requested()             # 下载失败后玩家点了「重试」
signal apply_requested()             # 更新包已就绪，玩家点了「现在重启」

const Kit := preload("res://scripts/ui/ui_kit.gd")

const CARD_W: float = 440.0
const MAX_NOTES: int = 5
const BTN_W: float = 152.0

var _card: PanelContainer
var _head: Label
var _detail: Label
var _notes_title: Label
var _notes_box: VBoxContainer
var _status: Label
var _bar: ProgressBar
var _row: HBoxContainer
var _can_auto: bool = false
var _url: String = ""


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	visible = false
	mouse_filter = Control.MOUSE_FILTER_STOP   # 挡住下层
	_build()


func _build() -> void:
	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.45)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)

	_card = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	_card.custom_minimum_size = Vector2(CARD_W, 0)
	center.add_child(_card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_3)
	_card.add_child(v)

	_head = Kit.make_title("", Kit.FS_TITLE)
	v.add_child(_head)

	var rule := HBoxContainer.new()
	rule.alignment = BoxContainer.ALIGNMENT_CENTER
	var bar_line := ColorRect.new()
	bar_line.color = Color(Kit.BTN_PRIMARY)
	bar_line.custom_minimum_size = Vector2(48, 4)
	rule.add_child(bar_line)
	v.add_child(rule)

	_detail = Kit.make_center_hint("", Kit.FS_BODY, Kit.INK2)
	v.add_child(_detail)

	_notes_title = Kit.make_center_hint("本次更新", Kit.FS_CAPTION, Kit.INK3)
	v.add_child(_notes_title)

	_notes_box = VBoxContainer.new()
	_notes_box.add_theme_constant_override("separation", Kit.SP_1)
	v.add_child(_notes_box)

	_status = Kit.make_center_hint("", Kit.FS_CAPTION, Kit.WARN)
	_status.visible = false
	v.add_child(_status)

	_bar = ProgressBar.new()
	_bar.show_percentage = false
	_bar.custom_minimum_size = Vector2(0, 6)
	_bar.visible = false
	v.add_child(_bar)

	_row = HBoxContainer.new()
	_row.add_theme_constant_override("separation", Kit.SP_3)
	v.add_child(_row)


## 弹出提示。`can_auto` = 本机能否自动更新（**只有独立桌面版**可以；
## 编辑器里跑不该往开发目录写东西，网页版刷新即最新）。
func show_notice(state: Dictionary, can_auto: bool) -> void:
	_can_auto = can_auto
	_url = str(state.get("url", ""))
	_head.text = str(state.get("headline", ""))
	_detail.text = str(state.get("detail", ""))
	_fill_notes(state.get("notes", []))
	var size_text: String = str(state.get("size_text", ""))
	if size_text != "" and _notes_title.visible:
		_notes_title.text = "本次更新 · 下载 %s" % size_text
	_status.visible = false
	_bar.visible = false
	_row.visible = true
	visible = true
	_set_buttons(_initial_buttons(state))


## 下载中：进度可见，但按钮换成"后台继续"—— 下载不该把人钉在弹窗上
func set_progress(ratio: float, text: String) -> void:
	_status.visible = true
	_status.text = text
	_bar.visible = true
	_bar.value = clampf(ratio, 0.0, 1.0) * 100.0
	_set_buttons([{ "text": "后台继续（先玩）", "cb": _on_dismiss, "primary": false }])


func set_ready(version: String) -> void:
	_bar.visible = false
	_status.visible = true
	_status.text = "v%s 已下载完成 —— 重启后生效" % version
	_set_buttons([
		{ "text": "稍后重启", "cb": _on_dismiss, "primary": false },
		{ "text": "现在重启", "cb": _on_apply, "primary": true },
	])


func set_failed(reason: String) -> void:
	_bar.visible = false
	_status.visible = true
	_status.text = "更新没成功（%s）· 不影响游戏" % reason
	_set_buttons([
		{ "text": "先玩着", "cb": _on_dismiss, "primary": false },
		{ "text": "重试", "cb": _on_retry, "primary": true },
	])


func close() -> void:
	visible = false


## 按钮方案：**至少留一条"先玩着"的退路**，主行动指向"去更新"。
##   ⚠️ 没有比本机更新的版本可下时，**绝不摆"立即下载"** —— 点下去要么原地打转，
##      要么（当本机比清单新时）把新版本**降级回旧的**。
func _initial_buttons(state: Dictionary) -> Array:
	var level: String = str(state.get("level", ""))
	var has_new: bool = bool(state.get("has_update", false)) and _url != ""
	if not has_new:
		return [{ "text": "知道了", "cb": _on_dismiss, "primary": true }]
	var dl: String = "立即下载" if _can_auto else "打开下载链接"
	if level == "error" or level == "warn":
		return [
			{ "text": "先玩离线", "cb": _on_offline, "primary": false },
			{ "text": dl, "cb": _on_download, "primary": true },
		]
	return [
		{ "text": "稍后再玩", "cb": _on_dismiss, "primary": false },
		{ "text": dl, "cb": _on_download, "primary": true },
	]


func _fill_notes(notes: Variant) -> void:
	for c in _notes_box.get_children():
		c.queue_free()
	var arr: Array = []
	if typeof(notes) == TYPE_ARRAY:
		arr = notes as Array
	elif typeof(notes) == TYPE_PACKED_STRING_ARRAY:
		arr = Array(notes as PackedStringArray)
	for i in range(mini(arr.size(), MAX_NOTES)):
		# 列表**左对齐**才便于扫读 —— 居中会让长短不一的条目参差不齐，看着像散开的几行字
		var l: Label = Kit.make_label("· %s" % str(arr[i]), Kit.FS_CAPTION, false, Kit.INK2)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART   # 长条目折行，不撑破卡片
		_notes_box.add_child(l)
	_notes_title.visible = arr.size() > 0


func _set_buttons(spec: Array) -> void:
	for c in _row.get_children():
		c.queue_free()
	for item in spec:
		var d: Dictionary = item as Dictionary
		var primary: bool = bool(d.get("primary", false))
		var cb: Callable = d["cb"]
		var b: Button = Kit.make_cta_btn(str(d["text"]), cb, Kit.BTN_PRIMARY) if primary \
			else Kit.make_btn_ghost(str(d["text"]), cb)
		b.custom_minimum_size = Vector2(BTN_W, 42)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_row.add_child(b)


func _on_dismiss() -> void:
	close()
	dismissed.emit(false)


## 「先玩离线」：关掉弹层并顺手把模式切到离线 —— 版本不兼容时最省事的退路
func _on_offline() -> void:
	close()
	dismissed.emit(true)


func _on_download() -> void:
	# 本机不能自动更新 → 把下载链接交给系统浏览器，别假装能自更新
	if not _can_auto:
		if _url != "":
			OS.shell_open(_url)
		_on_dismiss()
		return
	download_requested.emit()


func _on_retry() -> void:
	retry_requested.emit()


func _on_apply() -> void:
	apply_requested.emit()
