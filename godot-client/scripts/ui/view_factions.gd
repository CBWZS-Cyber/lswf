extends RefCounted
## 五方势力面板：每个势力一张卡，列资源、状态徽章（附庸/傀儡/天谴/夺舍/玩家/AI/已提交）。
##
## 从 main.gd 拆出（原文件 903 行）。只读 + 无回调。
##
## 【显示口径】本面板读的是**快照**（server.js 的 snapshot() 或 OfflineSession 的同形输出），
##   不是直接读引擎状态 —— 这样联机与离线共用同一套渲染，不会两边显示不一致。

const Kit := preload("res://scripts/ui/ui_kit.gd")

const CARD_BG := "#ffffff"
const DEAD_ALPHA := 0.5


static func render(ui: Dictionary, state: Dictionary) -> void:
	var grid: Node = ui.fac_grid
	Kit.clear(grid)
	var fcs: Dictionary = state.get("factions", {}) as Dictionary
	var vassal: Dictionary = state.get("vassal", {}) as Dictionary
	var curses: Dictionary = state.get("curses", {}) as Dictionary
	var puppets: Dictionary = state.get("puppets", {}) as Dictionary
	var bans: Dictionary = state.get("bans", {}) as Dictionary
	var my: String = Kit.to_str(state.get("yourFaction"))

	# AI 编号：按 FKEYS 的固定顺序数「非人类方」——
	#   顺序稳定，编号才不会每回合乱跳（用字典遍历顺序会飘）。
	var ai_no: Dictionary = {}
	var n: int = 0
	for f: Variant in Kit.FKEYS:
		var k: String = String(f)
		if String((fcs.get(k, {}) as Dictionary).get("controller", "")) != "human":
			n += 1
			ai_no[k] = n

	for f: Variant in Kit.FKEYS:
		var key: String = String(f)
		grid.add_child(_faction_card(key, fcs, vassal, curses, puppets, bans, my, ai_no))


## 归属者一行：人类 → 昵称（未取名时服务端已兜底成「玩家N号」）；AI → 「AI N号」。
##   本方额外标「（你）」。原先这里只有一行写死的「玩家 / AI」徽章 ——
##   同局有两个以上真人时完全分不清谁是谁。
static func _holder_text(key: String, fc: Dictionary, my: String, ai_no: Dictionary) -> String:
	var tag: String
	if String(fc.get("controller", "")) == "human":
		var nm: String = Kit.to_str(fc.get("humanName"))
		tag = nm if nm != "" else "玩家"
	elif ai_no.has(key):
		tag = "AI %d号" % int(ai_no[key])
	else:
		tag = "AI"
	if my != "" and key == my:
		tag += "（你）"
	return tag


static func _faction_card(key: String, fcs: Dictionary, vassal: Dictionary,
		curses: Dictionary, puppets: Dictionary, bans: Dictionary,
		my: String = "", ai_no: Dictionary = {}) -> PanelContainer:
	var fc: Dictionary = fcs.get(key, {}) as Dictionary
	var dead: bool = fc.get("alive", true) == false
	var color: String = Kit.faction_color(key)

	var card := Kit.make_panel(CARD_BG, color, 8, 2)
	card.modulate = Color(1, 1, 1, DEAD_ALPHA) if dead else Color(1, 1, 1, 1)

	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 2)
	card.add_child(box)

	var head: String = "势力 %s" % Kit.to_str(fc.get("name", Kit.FNAME.get(key, key)))
	if dead:
		head += "（已出局）"
	box.add_child(Kit.make_label(head, Kit.FS_BODY, true, color))
	box.add_child(Kit.make_label(_holder_text(key, fc, my, ai_no), Kit.FS_CAPTION, true, Kit.INK2))

	# 资源读数：去掉「｜」分隔（竖线会把一行数字糊成一段），改用等距排布
	var stats: HBoxContainer = HBoxContainer.new()
	stats.add_theme_constant_override("separation", Kit.SP_3)
	var pairs: Array = [["人口", "pop"], ["粮", "food"], ["武", "weapon"], ["金", "gold"]]
	for item: Variant in pairs:
		var p: Array = item as Array
		stats.add_child(Kit.make_label(
			"%s %d" % [String(p[0]), Kit.to_int(fc.get(p[1]))],
			Kit.FS_CAPTION, false, Kit.INK2))
	box.add_child(stats)

	var extra: Array = ["声望 %d" % Kit.to_int(fc.get("prestige"))]
	if fc.get("spirit") != null:
		extra.append("精神 %d/%d" % [Kit.to_int(fc.get("spirit")), Kit.to_int(fc.get("spiritMax"))])
	if fc.get("silver") != null:
		extra.append("银票 %d/%d" % [Kit.to_int(fc.get("silver")), Kit.to_int(fc.get("silverMax"))])
	box.add_child(Kit.make_label("　".join(extra), Kit.FS_CAPTION, false, Kit.INK2))

	# 徽章可能全空（无附庸/无天谴/未提交）—— 空标签会白占一行高度，故按需添加
	var bt: String = _badges(key, fc, fcs, vassal, curses, puppets, bans)
	if bt != "":
		box.add_child(Kit.make_label(bt, Kit.FS_MICRO, false, Kit.INK3))
	return card


## 状态徽章：附庸关系 / 傀儡 / 天谴 / 夺舍 / 玩家或 AI / 是否已提交
static func _badges(key: String, fc: Dictionary, _fcs: Dictionary, vassal: Dictionary,
		curses: Dictionary, puppets: Dictionary, bans: Dictionary) -> String:
	var badges: Array = []
	if vassal.get(key) != null:
		badges.append("附庸于" + Kit.faction_name(Kit.to_str(vassal.get(key))))
	for other: Variant in Kit.FKEYS:
		var o: String = String(other)
		if o == key:
			continue
		if Kit.to_str(vassal.get(o)) == key:
			badges.append(Kit.faction_name(o) + "称臣")
		var pup: Variant = puppets.get(o)
		if pup != null and Kit.to_str((pup as Dictionary).get("by")) == key:
			badges.append(Kit.faction_name(o) + "已为傀儡")
	var curse: Variant = curses.get(key)
	if curse != null:
		badges.append("天谴 %d 回合" % Kit.to_int((curse as Dictionary).get("turns")))
	var ban: Variant = bans.get(key)
	if ban != null:
		badges.append("被%s夺舍" % Kit.faction_name(Kit.to_str((ban as Dictionary).get("by"))))
	# 「玩家 / AI」徽章已删 —— 归属者现在直接写在卡头（含昵称或 AI 编号），再列一次是重复
	if fc.get("submitted", false) == true:
		badges.append("已提交")
	return "　".join(badges)
