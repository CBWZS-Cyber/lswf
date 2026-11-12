extends RefCounted
## 将领立绘放大弹层 —— 与 log_modal.gd 同一套结构（全屏遮罩 + 居中卡片 + 右上「关闭」收口）。
##
## 【为什么要有】将领卡上的头像只有 96×128，看个大概；立绘是这批图的价值所在
##   （写实厚涂的国风胸像），值得点开看大图。
##
## 【数据口径】职衔名 / 特质说明全部取自快照（commanders / commanderTraits），
##   本文件**不写死任何将领数据** —— 引擎改一名一值，这里自动跟上。

const Kit := preload("res://scripts/ui/ui_kit.gd")
const M := preload("res://scripts/ui/game_model.gd")

const PIC_W: int = 360
const PIC_H: int = 480

const STAT_CN: Dictionary = {"atk": "攻", "def": "防", "plan": "计", "log": "后"}


## 构建全屏弹层（默认隐藏），挂到 ui.cmd_modal_layer。cb 需提供 "close"。
static func build(ui: Dictionary, cb: Dictionary) -> Control:
	var layer := Control.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.visible = false
	layer.mouse_filter = Control.MOUSE_FILTER_STOP    # 挡住下层，防误点
	ui.cmd_modal_layer = layer

	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.55)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(center)

	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	center.add_child(card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_3)
	card.add_child(v)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_3)
	ui.cmd_modal_title = Kit.make_label("", Kit.FS_TITLE, true)
	(ui.cmd_modal_title as Label).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(ui.cmd_modal_title)
	head.add_child(Kit.make_btn_ghost("关闭", cb["close"]))
	v.add_child(head)
	v.add_child(Kit.hline())

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", Kit.SP_6)
	v.add_child(row)

	var frame := PanelContainer.new()
	frame.custom_minimum_size = Vector2(PIC_W, PIC_H)
	var sb := Kit.stylebox(Kit.PAPER_2, Kit.PANEL_BORDER, Kit.R_CARD, 2)
	sb.set_content_margin_all(3)
	frame.add_theme_stylebox_override("panel", sb)
	row.add_child(frame)

	ui.cmd_modal_pic = TextureRect.new()
	(ui.cmd_modal_pic as TextureRect).expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	(ui.cmd_modal_pic as TextureRect).stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	(ui.cmd_modal_pic as TextureRect).custom_minimum_size = Vector2(PIC_W, PIC_H)
	frame.add_child(ui.cmd_modal_pic)

	ui.cmd_modal_info = Kit.make_label("", Kit.FS_BODY)
	(ui.cmd_modal_info as Label).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	(ui.cmd_modal_info as Label).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	(ui.cmd_modal_info as Label).autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	(ui.cmd_modal_info as Label).custom_minimum_size = Vector2(300, 0)
	row.add_child(ui.cmd_modal_info)
	return layer


## 打开某位将领的立绘。cmd_id 在五方中查找 —— 面板只给本方，但"四方将帅"点开看别人也合理。
static func open(ui: Dictionary, state: Dictionary, cmd_id: String) -> void:
	if not ui.has("cmd_modal_layer"):
		return
	var found: Dictionary = _find(state, cmd_id)
	if found.is_empty():
		return
	var c: Dictionary = found["cmd"]
	var fac: String = found["fac"]

	(ui.cmd_modal_title as Label).text = "%s · %s（%s）" % [
		Kit.to_str(c.get("name")), Kit.to_str(c.get("title")), Kit.faction_name(fac)]
	(ui.cmd_modal_title as Label).add_theme_color_override("font_color", Color(Kit.faction_color(fac)))

	var pic: TextureRect = ui.cmd_modal_pic
	pic.texture = load_pic(cmd_id)
	pic.visible = pic.texture != null      # 图缺失时只留文字，不留破图

	(ui.cmd_modal_info as Label).text = _info_text(state, c, fac)
	(ui.cmd_modal_layer as Control).visible = true


static func close(ui: Dictionary) -> void:
	if ui.has("cmd_modal_layer"):
		(ui.cmd_modal_layer as Control).visible = false


static func is_open(ui: Dictionary) -> bool:
	return ui.has("cmd_modal_layer") and (ui.cmd_modal_layer as Control).visible


## 立绘加载（带缓存）。走 res:// 的导入纹理；未导入 / 缺图时返回 null，由调用方降级。
static func load_pic(cmd_id: String) -> Texture2D:
	if _cache.has(cmd_id):
		return _cache[cmd_id]
	var p := "res://assets/generals/%s.jpg" % cmd_id
	var tex: Texture2D = null
	if ResourceLoader.exists(p):
		var r: Resource = load(p)
		if r is Texture2D:
			tex = r
	_cache[cmd_id] = tex
	return tex


static var _cache: Dictionary = {}


static func _find(state: Dictionary, cmd_id: String) -> Dictionary:
	var all: Dictionary = state.get("commanders", {}) as Dictionary
	for k: Variant in all.keys():
		var fac: String = Kit.to_str(k)
		for c: Variant in all[k] as Array:
			if Kit.to_str((c as Dictionary).get("id")) == cmd_id:
				return {"cmd": c as Dictionary, "fac": fac}
	return {}


static func _info_text(state: Dictionary, c: Dictionary, fac: String) -> String:
	var traits: Dictionary = state.get("commanderTraits", {}) as Dictionary
	var rank_txt: String = "元帅 · 可镇 2 城" if Kit.to_str(c.get("rank")) == "marshal" else "统领 · 可镇 1 城"
	var lines: Array[String] = []
	lines.append("%s　%s" % [Kit.faction_name(fac), rank_txt])
	lines.append("Lv%d · 经验 %d/%d%s" % [
		Kit.to_int(c.get("level")), Kit.to_int(c.get("exp")), Kit.to_int(c.get("expNeed")),
		("　未分配 %d 点" % Kit.to_int(c.get("skillPoints"))) if Kit.to_int(c.get("skillPoints")) > 0 else ""])
	var stats: Array[String] = []
	for k: String in ["atk", "def", "plan", "log"]:
		stats.append("%s %d" % [STAT_CN[k], Kit.to_int(c.get(k))])
	lines.append("　".join(stats))
	if Kit.to_int(c.get("planningCap")) > 0:
		lines.append("计划值 %d/%d" % [Kit.to_int(c.get("planning")), Kit.to_int(c.get("planningCap"))])

	var tn: Array[String] = []
	for t: Variant in (c.get("traits", []) as Array):
		var key: String = Kit.to_str(t)
		var d: Dictionary = traits.get(key, {}) as Dictionary
		tn.append("%s（%s）" % [Kit.to_str(d.get("name", key)), Kit.to_str(d.get("desc"))] if not d.is_empty() else key)
	lines.append("特质：" + ("、".join(tn) if not tn.is_empty() else "（无）"))

	var where: Array[String] = []
	for s: Variant in (c.get("sites", []) as Array):
		where.append(M.site_name(state, Kit.to_str(s)))
	lines.append("驻扎：" + ("、".join(where) if not where.is_empty() else "（待命）")
		+ (("　负伤休整 %d 回合" % Kit.to_int(c.get("wounded"))) if Kit.to_int(c.get("wounded")) > 0 else ""))
	if c.get("alive", true) == false:
		lines.append("已阵亡")
	return "\n".join(lines)
