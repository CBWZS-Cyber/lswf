extends RefCounted
## 「天道天命」面板：常驻显示**本方**当前的天命任务与剩余回合。
##
## 【为什么需要】天命达成 → 再获一次许愿机会（天心满意度亦回升）；到期未践 → 声望 -5。
##   原先只在战报里推一行「【天命】…得天道垂示：…」，滚几回合就被刷走 ——
##   玩家既不知道自己这局该干什么，也解释不了"为什么我不能许愿了"。
##
## 【数据来源】快照顶层 `mandates[fac] = {kind, base, need, deadline, key?} | null` 与 `round`
##   （server.js 的 snapshot() 与 OfflineSession 同形下发），均已存在、无需改协议。
##   ⚠️ 文本口径必须与 engine.js 的 mandateText() 及 rules/mandate.gd 的 text() 一致；
##      三处任一改动都要同步另外两处，否则就是"界面骗人"。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 天命所考较的资源名 —— 与 engine.js 的 MANDATE_RES_NAME 同表
const RES_NAME: Dictionary = {
	"pop": "人口", "food": "粮", "weapon": "武",
	"gold": "金", "prestige": "声望", "spiritMax": "精神上限",
}


## 把一条天命渲染成人类可读的一句话（与引擎 mandateText 同口径）
static func text_of(round_no: int, m: Dictionary) -> String:
	var left: int = maxi(1, Kit.to_int(m.get("deadline")) - round_no)
	match String(m.get("kind", "")):
		"seize":
			return "%d 回合内再取 %d 处据点" % [left, Kit.to_int(m.get("need"))]
		"hold":
			return "%d 回合内不失一处疆土" % left
		"resource":
			var k: String = String(m.get("key", ""))
			return "使%s达到 %d" % [String(RES_NAME.get(k, k)), Kit.to_int(m.get("need"))]
		"secret":
			return "占据 %d 处秘境灵脉" % Kit.to_int(m.get("need"))
	return "循天道而行"


## 画进 ui.mandate_box。只渲染本方 —— 五方全列会把 340px 的信息栏挤爆，
## 其他家的动向由战报承担（那边本来就会推「【天命已成】/【天命未践】」）。
static func render(ui: Dictionary, state: Dictionary) -> void:
	var box: Node = ui.mandate_box
	Kit.clear(box)
	var my: String = Kit.to_str(state.get("yourFaction"))
	if my == "":
		box.add_child(Kit.make_label("择一方势力后，天心自会垂示。", Kit.FS_CAPTION, false, Kit.INK3))
		return

	var ms: Dictionary = state.get("mandates", {}) as Dictionary
	var raw: Variant = ms.get(my, null)
	if raw == null:
		box.add_child(Kit.make_label("天心未定 · 静候下一次垂示。", Kit.FS_CAPTION, false, Kit.INK3))
		return

	var m: Dictionary = raw as Dictionary
	var rn: int = Kit.to_int(state.get("round"))
	var left: int = maxi(1, Kit.to_int(m.get("deadline")) - rn)

	# 任务正文：用本方势力色，粗体、可换行（长句不裁切）
	var head: Label = Kit.make_label(text_of(rn, m), Kit.FS_BODY, true, Kit.faction_color(my))
	head.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(head)

	# 第二行：把"还剩几回合"和"代价/收益"一次说清
	var sub: Label = Kit.make_label(
		"还剩 %d 回合 · 践约可再许愿一次，逾期声望 -5" % left,
		Kit.FS_CAPTION, false, Kit.INK2)
	sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(sub)
