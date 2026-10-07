extends RefCounted
## 「狂悖愿望」二次确认弹层
##
## 动机：狂悖的代价是**势力当场溃散、并入当世最强**（灭国），而玩家常常只是手快、
##   或想试试天道的边界。判死应当是玩家「执意要」的结果，而不是他打字的运气。
##
## 边界：判定权威仍在服务端（联机）/ wish.resolve()（离线），本层只做**提交前预检提醒**。
##   预检漏报时（两侧正则万一分叉）只是退回原行为，不会更糟。
##
## 按钮层级：安全项「再想想」用印章红 CTA、放**上**；破坏性项「执意许愿」用幽灵、放**下**。
##   视觉重量引导玩家选安全项，破坏性选项必须主动去点。

const Kit := preload("res://scripts/ui/ui_kit.gd")


## 构建全屏确认层（默认隐藏），挂在 ui.wish_guard_layer 上
static func build(ui: Dictionary, cb: Dictionary) -> Control:
	var layer := Control.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.visible = false
	layer.mouse_filter = Control.MOUSE_FILTER_STOP   # 挡住下层，防误点
	ui.wish_guard_layer = layer

	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.45)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(center)

	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	card.custom_minimum_size = Vector2(440, 0)
	center.add_child(card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_4)
	card.add_child(v)

	# 标题块：标题 + 警示横线
	var head := VBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_2)
	head.add_child(Kit.make_title("天道蹙眉", Kit.FS_DISPLAY))
	var rule := HBoxContainer.new()
	rule.alignment = BoxContainer.ALIGNMENT_CENTER
	var bar := ColorRect.new()
	bar.color = Color(Kit.DANGER)
	bar.custom_minimum_size = Vector2(48, 4)
	rule.add_child(bar)
	head.add_child(rule)
	v.add_child(head)

	# 引述玩家的原话（让玩家确认自己写的是什么）
	ui.wish_guard_quote = Kit.make_center_hint("", Kit.FS_BODY, Kit.INK)
	(ui.wish_guard_quote as Label).autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(ui.wish_guard_quote)

	var warn := Kit.make_center_hint("此愿妄图一举定乾坤，不合天理。\n若执意提交，你的势力将当场溃散，尽数并入当世最强。", Kit.FS_BODY, Kit.INK2)
	warn.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(warn)

	# ① 安全项（主行动）：关闭弹层，**输入框内容原样保留**，可改完再许
	var back_btn: Button = Kit.make_cta_btn("再想想", cb["cancel"], Kit.BTN_PRIMARY)
	back_btn.custom_minimum_size = Vector2(0, 44)
	v.add_child(back_btn)
	var hint := Kit.make_center_hint("保留心愿，可修改后再许", Kit.FS_CAPTION, Kit.INK3)
	v.add_child(hint)

	# ② 破坏性项（幽灵，需主动点）：真的提交，交由天道裁决
	var go_btn: Button = Kit.make_btn_ghost("执意许愿（后果自负）", cb["confirm"], Kit.DANGER)
	go_btn.custom_minimum_size = Vector2(0, 40)
	v.add_child(go_btn)
	return layer


## 显示弹层并把玩家原话填进引述行
static func show_for(ui: Dictionary, text: String) -> void:
	if not ui.has("wish_guard_layer"):
		return
	var q: Variant = ui.get("wish_guard_quote")
	if q != null and is_instance_valid(q):
		(q as Label).text = "「%s」" % text
	(ui.wish_guard_layer as Control).visible = true


static func close(ui: Dictionary) -> void:
	if ui.has("wish_guard_layer"):
		(ui.wish_guard_layer as Control).visible = false


static func is_open(ui: Dictionary) -> bool:
	return ui.has("wish_guard_layer") and (ui.wish_guard_layer as Control).visible
