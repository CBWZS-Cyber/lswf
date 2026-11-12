extends RefCounted
## 「麾下将领」面板（指挥官系统）—— 仿《钢铁雄心 4》的将领栏。
##
## 【数据来源】全部取自快照：commanders[fac] / commanderTraits / commandersEnabled / cmdUsed。
##   本文件**不写死任何将领名与数值** —— 引擎改一名一值，界面自动跟上；前端自带一份
##   将领表正是"界面骗人"的来源（与网页版 renderCommanders 同一条纪律）。
##
## 【摆放理由】钉在左列、地图与行动台之间：将领是"我的兵"，与"这回合做什么"同属一件事。
##
## 【为什么是「单行」而不是【标题 + 两张大卡】】初版是标题一行、两张大卡一行（面板高 176px），
##   实测直接把**行动台挤出了窗口**（1440×900 下 y=858 起，行动台完全不显示）。
##   改成「标题与卡并排、卡内压到两行文字」后面板仅约 105px，才放得下。
##   教训：这个界面是**已经排满**的，任何新面板都要按"像素预算"来做，不能先写完再看。
##
## 【零耗动作】调遣（appoint）与技能点（skillup）都是 **0 行动点**（engine.js 的 ACTION_COST
##   写了显式 0，不能用 `|| 1` 兜底）。调遣每方每回合限 1 次（cmdUsed）；技能点由"未分配
##   点数"天然约束 —— 故两者都随本回合行动一起提交，但**不占**行动点。
##
## 入口：render(ui, state, acts, cb)
##   · acts —— 本回合已排的行动（引用类型，本模块只读）
##   · cb   —— { "add": Callable(Dictionary), "remove": Callable(int),
##               "open_pic": Callable(String) }

const Kit := preload("res://scripts/ui/ui_kit.gd")
const M := preload("res://scripts/ui/game_model.gd")
const CmdModal := preload("res://scripts/ui/cmd_modal.gd")

const PIC_W: int = 64
const PIC_H: int = 85
const CARD_MIN_W: int = 336
const STAT_CN: Dictionary = {"atk": "攻", "def": "防", "plan": "计", "log": "后"}


static func render(ui: Dictionary, state: Dictionary, acts: Array, cb: Dictionary) -> void:
	var panel: Control = ui.cmd_panel
	var box: Node = ui.cmd_box
	Kit.clear(box)

	# 引擎关闭指挥官（LSWF_NO_COMMANDER=1）时整块（含标题）不出现 —— 不留空壳
	var enabled: bool = state.get("commandersEnabled", false) == true
	panel.visible = enabled
	if not enabled:
		return

	var note: Label = ui.cmd_note
	var my: String = M.my_faction(state)
	if my == "":
		note.text = "旁观 · 将帅调度尽收眼底"
		return
	var fc: Dictionary = M.my_fc(state)
	if fc.get("alive", true) == false:
		note.text = "你已出局，将帅尽散"
		return

	var cmds: Array = (state.get("commanders", {}) as Dictionary).get(my, []) as Array
	if cmds.is_empty():
		note.text = "麾下暂无将领"
		return

	# 调遣是否已用：服务端 cmdUsed 或本回合已排入（提交前先自查，免得排了两条只生效一条）
	var used: bool = Kit.to_int((state.get("cmdUsed", {}) as Dictionary).get(my)) > 0
	var queued: bool = false
	for a: Variant in acts:
		if Kit.to_str((a as Dictionary).get("type")) == "appoint":
			queued = true
	note.text = "本回合调遣已用" if used else ("已排入调遣" if queued else "每回合限 1 次，不耗行动点")

	# 可派往的城：**只列自己名下**的城（引擎只认 s.owner === fac，附庸之地不算）
	var owned: Array = []
	for s: Variant in state.get("sites", []) as Array:
		if Kit.to_str((s as Dictionary).get("owner")) == my:
			owned.append(s)

	for c: Variant in cmds:
		box.add_child(_card(ui, state, c as Dictionary, my, owned, used or queued, acts, cb))


## 一张将领卡（紧凑两行）：立绘 + 名号/等级 + 四维（可点拨）+ 特质 + 驻扎 + 调遣操作
static func _card(ui: Dictionary, state: Dictionary, c: Dictionary, fac: String,
		owned: Array, locked: bool, acts: Array, cb: Dictionary) -> Control:
	var dead: bool = c.get("alive", true) == false
	var hurt: int = Kit.to_int(c.get("wounded"))

	var root := HBoxContainer.new()
	root.add_theme_constant_override("separation", Kit.SP_2)
	root.custom_minimum_size = Vector2(CARD_MIN_W, 0)
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL

	root.add_child(_portrait(c, fac, dead, cb))

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 0)
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.add_child(v)

	# 第一行：名号 + 称号 + 将衔 + 等级/经验
	var l1 := HBoxContainer.new()
	l1.add_theme_constant_override("separation", Kit.SP_2)
	l1.add_child(Kit.make_label(Kit.to_str(c.get("name")), Kit.FS_BODY, true, Kit.faction_color(fac)))
	var sub: Array[String] = []
	if Kit.to_str(c.get("title")) != "":
		sub.append(Kit.to_str(c.get("title")))
	sub.append("元帅·2城" if Kit.to_str(c.get("rank")) == "marshal" else "统领·1城")
	sub.append("Lv%d %d/%d" % [Kit.to_int(c.get("level")), Kit.to_int(c.get("exp")), Kit.to_int(c.get("expNeed"))])
	var sp: int = Kit.to_int(c.get("skillPoints"))
	if sp > 0:
		sub.append("未分配 %d 点" % sp)
	var l1b: Label = Kit.make_label(" · ".join(sub), Kit.FS_MICRO, false, Kit.INK2)
	l1b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l1.add_child(l1b)
	v.add_child(l1)

	# 第二行：四维（+ 可点拨）+ 特质 + 驻扎 + 调遣操作 —— 流式，窄了就自动折行
	v.add_child(_line2(ui, state, c, fac, owned, locked, dead, hurt, sp, acts, cb))
	return root


## 第二行：属性 / 特质 / 驻扎 / 操作 全部塞进一个流式容器，宽度不够时自动换行（不裁切）
static func _line2(ui: Dictionary, state: Dictionary, c: Dictionary, fac: String, owned: Array,
		locked: bool, dead: bool, hurt: int, sp: int, acts: Array, cb: Dictionary) -> Control:
	var row := HFlowContainer.new()
	row.add_theme_constant_override("h_separation", Kit.SP_3)
	row.add_theme_constant_override("v_separation", 2)

	# 已排入但尚未提交的分配也要计入 —— 否则玩家能排入超过剩余点数的分配，
	#   提交后引擎只认前几条、其余被拒（白排一场）。
	var q: Dictionary = {}
	for a: Variant in acts:
		var d: Dictionary = a as Dictionary
		if Kit.to_str(d.get("type")) == "skillup" and Kit.to_str(d.get("commander")) == Kit.to_str(c.get("id")):
			var k: String = Kit.to_str(d.get("stat"))
			q[k] = Kit.to_int(q.get(k)) + 1
	var q_total: int = 0
	for k: Variant in q.keys():
		q_total += Kit.to_int(q[k])
	var cap: int = Kit.to_int(c.get("statCap"))
	if cap <= 0:
		cap = 7

	for k: String in ["atk", "def", "plan", "log"]:
		var cell := HBoxContainer.new()
		cell.add_theme_constant_override("separation", 2)
		cell.add_child(Kit.make_label("%s %d" % [STAT_CN[k], Kit.to_int(c.get(k))], Kit.FS_MICRO, true))
		if sp > 0:
			var cur: int = Kit.to_int(c.get(k)) + Kit.to_int(q.get(k))
			var plus := Kit.make_btn("+", func() -> void: cb["add"].call(
				{"type": "skillup", "commander": Kit.to_str(c.get("id")), "stat": k}), "#efe9da")
			plus.add_theme_font_size_override("font_size", 11)
			plus.custom_minimum_size = Vector2(22, 20)
			plus.add_theme_color_override("font_color", Color(Kit.INK))
			plus.tooltip_text = "消耗 1 技能点：%s %d → %d" % [STAT_CN[k], Kit.to_int(c.get(k)), Kit.to_int(c.get(k)) + 1]
			plus.disabled = dead or q_total >= sp or cur >= cap
			cell.add_child(plus)
		row.add_child(cell)

	# 特质（中文名由快照的 commanderTraits 给，前端不写死）
	var traits: Dictionary = state.get("commanderTraits", {}) as Dictionary
	var tn: Array[String] = []
	for t: Variant in c.get("traits", []) as Array:
		var key: String = Kit.to_str(t)
		var d2: Dictionary = traits.get(key, {}) as Dictionary
		tn.append(Kit.to_str(d2.get("name", key)) if not d2.is_empty() else key)
	row.add_child(Kit.make_label("特质：" + ("、".join(tn) if not tn.is_empty() else "无"),
		Kit.FS_MICRO, false, Kit.INK2))

	# 驻扎 / 伤情（伤情与阵亡用告警色 —— 一眼看出"这员将本轮不能动"）
	var where: Array[String] = []
	for s: Variant in c.get("sites", []) as Array:
		where.append(M.site_name(state, Kit.to_str(s)))
	var where_txt: String = "、".join(where) if not where.is_empty() else "待命"
	if dead:
		row.add_child(Kit.make_label("已阵亡", Kit.FS_MICRO, true, Kit.DANGER))
	elif hurt > 0:
		row.add_child(Kit.make_label("驻扎：%s（负伤 %d 回合）" % [where_txt, hurt], Kit.FS_MICRO, true, Kit.DANGER))
	else:
		row.add_child(Kit.make_label("驻扎：" + where_txt, Kit.FS_MICRO, false, Kit.INK2))

	# 操作：按钮恒在左、其选项下拉恒在右（与网页版 grp() 同规范）
	#   ⚠️ 按钮与下拉必须**包在同一个 HBox 里**再加进流式容器：否则 HFlowContainer 会
	#      在换行时把两者拆到不同行（实测：「调遣驻防」留在上一行、它的城池下拉掉到下一行），
	#      玩家根本看不出这个下拉属于哪个按钮 —— 这正是本项目明令禁止的那类布局。
	var can: bool = not dead and not hurt and not locked
	if not owned.is_empty():
		var sel := Kit.make_option(112, Kit.FS_MICRO)
		for s: Variant in owned:
			var site: Dictionary = s as Dictionary
			sel.add_item(Kit.to_str(site.get("name")))
			sel.set_item_metadata(sel.item_count - 1, Kit.to_str(site.get("id")))
		var b := Kit.make_btn("调遣驻防", func() -> void: cb["add"].call({
			"type": "appoint", "commander": Kit.to_str(c.get("id")), "site": _sel_id(sel)}), Kit.BTN_SECOND)
		b.add_theme_font_size_override("font_size", Kit.FS_MICRO)
		b.disabled = not can
		var pair := HBoxContainer.new()
		pair.add_theme_constant_override("separation", Kit.SP_1)
		pair.add_child(b)
		pair.add_child(sel)
		row.add_child(pair)
	var back := Kit.make_btn_ghost("召回待命", func() -> void: cb["add"].call(
		{"type": "appoint", "commander": Kit.to_str(c.get("id")), "site": ""}))
	back.add_theme_font_size_override("font_size", Kit.FS_MICRO)
	back.disabled = not can or (c.get("sites", []) as Array).is_empty()
	row.add_child(back)
	if not can and not dead and not hurt:
		row.add_child(Kit.make_label("本回合已调遣", Kit.FS_MICRO, false, Kit.INK3))
	return row


## 立绘（带外框）。点一下开大图；图缺失时降级为姓氏方块，绝不留破图。
static func _portrait(c: Dictionary, fac: String, dead: bool, cb: Dictionary) -> Control:
	var frame := PanelContainer.new()
	frame.custom_minimum_size = Vector2(PIC_W, PIC_H)
	var sb: StyleBoxFlat = Kit.stylebox(Kit.PAPER_2, Kit.faction_color(fac), Kit.R_CARD, 2)
	sb.set_content_margin_all(2)
	frame.add_theme_stylebox_override("panel", sb)

	var tex: Texture2D = CmdModal.load_pic(Kit.to_str(c.get("id")))
	if tex == null:
		# 缺图降级：姓氏首字 + 提示。图片是资源、不是依赖 —— 源码包不带 assets/ 也不该丑。
		var ph: Label = Kit.make_label(Kit.to_str(c.get("name")).substr(0, 1), 26, true, Kit.INK3)
		ph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		ph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		ph.tooltip_text = "形象缺失（res://assets/generals/%s.jpg）" % Kit.to_str(c.get("id"))
		frame.add_child(ph)
		return frame

	var tr := TextureRect.new()
	tr.texture = tex
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	tr.custom_minimum_size = Vector2(PIC_W, PIC_H)
	tr.tooltip_text = "点击查看立绘"
	if dead:
		tr.modulate = Color(1, 1, 1, 0.45)      # 阵亡：压暗，一眼可辨
	else:
		tr.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		tr.gui_input.connect(func(e: InputEvent) -> void:
			if e is InputEventMouseButton and e.pressed and (e as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
				cb["open_pic"].call(Kit.to_str(c.get("id"))))
	frame.add_child(tr)
	return frame


static func _sel_id(ob: OptionButton) -> String:
	if ob.item_count == 0:
		return ""
	return Kit.to_str(ob.get_item_metadata(ob.selected))
