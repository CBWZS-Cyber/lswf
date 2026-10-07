extends RefCounted
## 「战报日志」放大弹层：把右栏那条窄窄的战报栏铺成整屏，字号提到正文级。
##
## 【为什么需要】右栏固定 340px、小字，长句（天命垂示、多因素结算）挤在里面看不全；
##   玩家想回头看"上回合到底发生了什么"时没有别的去处。
##
## 【内容口径】与 view_log.gd 完全一致：**正序（最新在最下）**、只显示快照携带的最近 40 行。
##   引擎侧的完整历史不在快照里（避免每回合广播整局），所以弹层也无法显示得更多 ——
##   底部那行说明就是给玩家交代这件事，免得他以为是弹层做少了。

const Kit := preload("res://scripts/ui/ui_kit.gd")

const LINE_FONT_SIZE: int = Kit.FS_BODY
const MAX_SHOWN: int = 40


## 构建全屏弹层（默认隐藏），挂在 ui.log_modal_layer 上。cb 需提供 "close"。
static func build(ui: Dictionary, cb: Dictionary) -> Control:
	var layer := Control.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.visible = false
	layer.mouse_filter = Control.MOUSE_FILTER_STOP   # 挡住下层，防误点
	ui.log_modal_layer = layer

	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.45)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(center)

	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	card.custom_minimum_size = Vector2(760, 540)
	center.add_child(card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_3)
	card.add_child(v)

	# 标题行：「关闭」靠右 —— 与设置弹层同一种收口方式
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_3)
	var title: Label = Kit.make_label("战报日志", Kit.FS_TITLE, true)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(title)
	head.add_child(Kit.make_btn_ghost("关闭", cb["close"]))
	v.add_child(head)
	v.add_child(Kit.hline())

	var scroll := ScrollContainer.new()
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.add_child(scroll)

	var box := VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", Kit.SP_1)
	ui.log_modal_box = box
	scroll.add_child(box)

	v.add_child(Kit.make_label(
		"仅显示最近 %d 条 —— 更早的战报由服务端保留，不再回传。" % MAX_SHOWN,
		Kit.FS_CAPTION, false, Kit.INK3))
	return layer


## 用当前快照重画内容（弹层开着时每回合也要跟着刷）
static func refresh(ui: Dictionary, state: Dictionary) -> void:
	if not ui.has("log_modal_box"):
		return
	var box: Node = ui.log_modal_box
	Kit.clear(box)
	var lines: Array = state.get("log", []) as Array
	if lines.is_empty():
		box.add_child(Kit.make_label("暂无战报。", LINE_FONT_SIZE, false, Kit.INK3))
		return
	# 最新在下（与 view_log.gd 同口径）：正序画 + 自动滚到底，开弹层即见最新一条
	for i: int in range(lines.size()):
		var l: Label = Kit.make_label(Kit.to_str(lines[i]), LINE_FONT_SIZE)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		box.add_child(l)
	Kit.scroll_to_bottom(box)


static func open(ui: Dictionary, state: Dictionary) -> void:
	if not ui.has("log_modal_layer"):
		return
	refresh(ui, state)
	(ui.log_modal_layer as Control).visible = true


static func close(ui: Dictionary) -> void:
	if ui.has("log_modal_layer"):
		(ui.log_modal_layer as Control).visible = false


static func is_open(ui: Dictionary) -> bool:
	return ui.has("log_modal_layer") and (ui.log_modal_layer as Control).visible
