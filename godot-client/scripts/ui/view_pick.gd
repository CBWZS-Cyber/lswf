extends RefCounted
## 选势力界面：五张势力卡。
##
## 从 main.gd 拆出并重做（原先是「一行 `人口 0 ｜ 粮 0 ｜ …` 的长串 + 卡片没有选中态」）：
##   每卡 = **左色条（势力色）** + 势力名 + **两列对齐资源表**（标签灰、数值粗）+ 身份徽章 + 按钮；
##   选中卡用淡底 + 更粗的左色条标出，一眼看出"我执掌哪一方"。
##
## 与 view_map / view_log 同样的约定：**只画，不做动作** —— 动作通过回调传回 main。
## ⚠️ `humanName` 非空表示已被别人选走，这种卡不给按钮。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 资源字段（顺序即显示顺序）
const STATS: Array = [
	["人口", "pop"], ["粮", "food"], ["武", "weapon"],
	["金", "gold"], ["声望", "prestige"],
]


static func render(ui: Dictionary, state: Dictionary,
		on_pick: Callable, on_unpick: Callable, on_start: Callable) -> void:
	var grid: Node = ui.pick_grid
	Kit.clear(grid)
	var fcs: Dictionary = state.get("factions", {}) as Dictionary
	var my: String = Kit.to_str(state.get("yourFaction"))
	# AI 编号：与对局内 view_factions 同一套算法（按 FKEYS 固定顺序数「非人类方」）——
	#   原先本页写死「AI 托管」，同一个 AI 在选人页没编号、进对局后才有，两边对不上。
	var ai_no: Dictionary = {}
	var n: int = 0
	for f: Variant in Kit.FKEYS:
		var k: String = String(f)
		if String((fcs.get(k, {}) as Dictionary).get("controller", "")) != "human":
			n += 1
			ai_no[k] = n
	for f: Variant in Kit.FKEYS:
		var key: String = String(f)
		grid.add_child(_card(key, fcs.get(key, {}) as Dictionary, my, ai_no, on_pick, on_unpick))

	# 底部动作区：房主（离线时就是自己）给「开始游戏」，其余给等待提示
	var host: Node = ui.host_row
	Kit.clear(host)
	if state.get("isHost", false) == true:
		# 不用 make_cta_btn：那个会横向撑满，一屏一条红色长条太霸道
		var start: Button = Kit.make_btn("开始游戏", on_start, Kit.BTN_PRIMARY, Kit.FS_TITLE, 28, 10, 1)
		start.custom_minimum_size = Vector2(200, 0)
		host.add_child(start)
	else:
		host.add_child(Kit.make_label("等待房主开始…", Kit.FS_BODY, false, Kit.INK3))


static func _card(key: String, fc: Dictionary, my: String, ai_no: Dictionary,
		on_pick: Callable, on_unpick: Callable) -> PanelContainer:
	var color: String = Kit.faction_color(key)
	var mine: bool = my == key
	var taken: String = Kit.to_str(fc.get("humanName"))

	var card: PanelContainer = Kit.make_panel_accent(
		Kit.PAPER_2 if mine else Kit.CARD, color, Kit.R_PANEL, 7 if mine else 5, 3 if mine else 2)
	# 五张卡**等宽等高**：横向 EXPAND 让 HBox 等分宽度，纵向 EXPAND 让同排卡片拉到一致高度。
	card.custom_minimum_size = Vector2(150, 0)
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.size_flags_vertical = Control.SIZE_EXPAND_FILL

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_2)
	card.add_child(v)

	v.add_child(Kit.make_label(Kit.to_str(fc.get("name", Kit.FNAME.get(key, key))),
		Kit.FS_TITLE, true, color))

	# 两列资源表：标签灰、数值粗 —— 比「人口 0 ｜ 粮 0 ｜ 武 0」好扫读得多
	var g := GridContainer.new()
	g.columns = 2
	g.add_theme_constant_override("h_separation", Kit.SP_3)
	g.add_theme_constant_override("v_separation", 1)
	for item: Variant in STATS:
		var p: Array = item as Array
		g.add_child(Kit.make_label(String(p[0]), Kit.FS_CAPTION, false, Kit.INK3))
		g.add_child(Kit.make_label(str(Kit.to_int(fc.get(p[1]))), Kit.FS_CAPTION, true, Kit.INK))
	v.add_child(g)

	# 精神 / 银票是**可选行**（只有异能者、商盟有）—— 但每张卡都必须占这一行，
	# 否则"有该行"和"没该行"的卡立刻差出一行高度，五张卡就参差了。
	var extra: Array = []
	if fc.get("spirit") != null:
		extra.append("精神 %d/%d" % [Kit.to_int(fc.get("spirit")), Kit.to_int(fc.get("spiritMax"))])
	if fc.get("silver") != null:
		extra.append("银票 %d/%d" % [Kit.to_int(fc.get("silver")), Kit.to_int(fc.get("silverMax"))])
	var extra_lbl: Label = Kit.make_label("　".join(extra) if not extra.is_empty() else " ",
		Kit.FS_CAPTION, false, Kit.INK2)
	extra_lbl.custom_minimum_size = Vector2(0, 18)
	v.add_child(extra_lbl)

	# 状态行定高：选中态用粗体（同色描边实现）会比常规字高约 2px，不定高同样会撑歪卡片
	var st: Label = Kit.make_label(_status(my, key, taken, ai_no), Kit.FS_CAPTION, mine,
		color if mine else Kit.INK3)
	st.custom_minimum_size = Vector2(0, 20)
	v.add_child(st)

	# 吃掉剩余空间，把按钮压到卡片底部 —— 五张卡的按钮才会落在同一水平线上
	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.add_child(spacer)

	# 已被别人选走 → 不给按钮（避免点了没反应）
	if taken == "" or mine:
		var btn: Button = Kit.make_btn_ghost("取消选择", func() -> void: on_unpick.call(key)) if mine \
			else Kit.make_btn("选择", func() -> void: on_pick.call(key))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		v.add_child(btn)
	return card


static func _status(my: String, key: String, taken: String, ai_no: Dictionary) -> String:
	if my == key:
		return "✓ 你执掌"
	if taken != "":
		return "玩家：" + taken
	# AI 也要报编号（与对局内 view_factions 的「AI N号」一致）—— 否则同局几个 AI 全叫「AI 托管」，分不清
	return ("AI %d号 · 托管" % int(ai_no[key])) if ai_no.has(key) else "AI 托管"
