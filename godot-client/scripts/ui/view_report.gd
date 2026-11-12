extends RefCounted
## 回合战报条：地图正下方那条「本回合最大的几件事」。
##
## 数据来源是**引擎**（engine.js 的 buildReport，见 server.js `report: g.lastReport`）：
##   `state.report = { round: int, lines: [{ kind, text }] }`，最多 8 条。
##   引擎刻意不做结构化解析 —— 日志本身就是人话，前端只负责按 kind 上色配图标，
##   文案一律照抄，免得两边说法不一致（这条纪律与网页版 renderReport() 一致）。
##
## 与 view_log 的分工：view_log 是右栏全量流水（最近 40 行），本视图只做摘要。
##   `report` 缺失或为空时整条隐藏 —— 离线引擎（scripts/rules/）尚未生成该结构，
##   旧服务端也不下发，两种情况都该安静地不占版面。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## kind → [图标, 颜色]。图标与网页版 ICON 表逐字一致，玩家两边看到的是同一套符号。
const KIND: Dictionary = {
	"win":     ["★", "#b8860b"],   # 胜负已分
	"elim":    ["☠", "#8b3a3a"],   # 势力覆灭
	"capture": ["⚑", "#2e8b57"],   # 攻占领地
	"fail":    ["✕", "#77706a"],   # 行动失利
	"exile":   ["⚠", "#ba7517"],   # 流亡 / 警告
	"wish":    ["☯", "#8e44ad"],   # 天命公断
}


static func render(ui: Dictionary, state: Dictionary) -> void:
	var box: Variant = ui.get("report_box")
	if box == null or not is_instance_valid(box):
		return
	var node: Control = box as Control

	var raw: Variant = state.get("report")
	if typeof(raw) != TYPE_DICTIONARY:
		node.visible = false
		return
	var r: Dictionary = raw
	var lines: Array = r.get("lines", []) as Array
	if lines.is_empty():
		node.visible = false          # 没内容就不占版面，别留一条空框
		return

	node.visible = true
	Kit.clear(node)

	# 横向流式：窗口窄了自动折行，条目之间不会互相挤压
	var flow := HFlowContainer.new()
	flow.add_theme_constant_override("h_separation", Kit.SP_3)
	flow.add_theme_constant_override("v_separation", 2)
	node.add_child(flow)

	var rnd: int = Kit.to_int(r.get("round", state.get("round", 0)))
	flow.add_child(Kit.make_label("第 %d 回合" % rnd, Kit.FS_CAPTION, true, Kit.INK2))

	for item: Variant in lines:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var d: Dictionary = item as Dictionary
		var kind: String = Kit.to_str(d.get("kind", ""))
		var text: String = Kit.to_str(d.get("text", ""))
		if text == "":
			continue
		var spec: Array = KIND.get(kind, ["·", Kit.INK2]) as Array
		var icon: String = String(spec[0])
		var col: String = String(spec[1])
		flow.add_child(Kit.make_label("%s %s" % [icon, text], Kit.FS_CAPTION, false, col))
