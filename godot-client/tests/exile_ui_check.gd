extends SceneTree
## 流亡豁免 UI 回归检查
##
## 背景：网页版 index.html 的 renderActions() 曾有一个同源缺陷 ——
##   规则层（engine.js adjOk）与 AI 层（isExile）都允许流亡势力无视接壤进攻，
##   唯独人类 UI 层漏了豁免：owned 为空 → adj 为空 → exp_opts 为空 →
##   界面上连「扩张」按钮都不生成，「出局保护 1 回合」形同虚设。
##   本测试确保 Godot 客户端不重蹈此覆辙。
##
## 运行：godot --headless --path . --script tests/exile_ui_check.gd
## 退出码：0 = 全绿

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var scene: PackedScene = load("res://scenes/main.tscn")
	var main: Node = scene.instantiate()
	root.add_child(main)
	await process_frame
	await process_frame

	# ── 场景 A：流亡（一城不占）—— 应当仍可「扩张」且目标不受接壤限制 ──
	main.state = {
		"yourFaction": "civilian",
		"factions": { "civilian": { "name": "平民", "alive": true, "ap": 3 } },
		"sites": [
			{ "id": "north_fort", "name": "北关", "owner": "bandit", "defense": 10, "adj": [] },
			{ "id": "east_march", "name": "东郡", "owner": "", "defense": 5, "adj": [] },
		],
	}
	main.my_acts = []
	main.render_actions()

	var a_has_expand: bool = _has_button(main.ui.act_box, "扩张")
	var a_opt_count: int = _option_item_count(main.ui.act_box)
	var a_has_tip: bool = _has_text(main.ui.act_box, "流亡之师")
	_check("A1 流亡时仍生成「扩张」按钮", a_has_expand)
	_check("A2 流亡时两座城都可选（不受接壤限制）", a_opt_count == 2)
	_check("A3 流亡提示条已显示", a_has_tip)

	# ── 场景 B：有城且接壤 —— 回归：正常路径不受影响 ──
	main.state = {
		"yourFaction": "civilian",
		"factions": { "civilian": { "name": "平民", "alive": true, "ap": 3 } },
		"sites": [
			{ "id": "home", "name": "本城", "owner": "civilian", "defense": 10, "adj": ["near"] },
			{ "id": "near", "name": "邻城", "owner": "bandit", "defense": 5, "adj": ["home"] },
			{ "id": "far", "name": "远城", "owner": "bandit", "defense": 5, "adj": [] },
		],
	}
	main.my_acts = []
	main.render_actions()
	var b_has_expand: bool = _has_button(main.ui.act_box, "扩张")
	var b_opt_count: int = _option_item_count(main.ui.act_box)
	_check("B1 有城时仍有「扩张」按钮", b_has_expand)
	_check("B2 有城时只可选接壤的 1 座（不因修复而放宽）", b_opt_count == 1)
	_check("B3 有城时不显示流亡提示", not _has_text(main.ui.act_box, "流亡之师"))

	# ── 场景 C：已出局 —— 不应生成任何行动 ──
	main.state = {
		"yourFaction": "civilian",
		"factions": { "civilian": { "name": "平民", "alive": false, "ap": 3 } },
		"sites": [{ "id": "north_fort", "name": "北关", "owner": "bandit", "defense": 10, "adj": [] }],
	}
	main.my_acts = []
	main.render_actions()
	_check("C1 已出局时不生成行动按钮", not _has_button(main.ui.act_box, "扩张"))

	print("")
	if _fail == 0:
		print("✅ 流亡豁免 UI 检查全部通过（7 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1


func _has_button(node: Node, text: String) -> bool:
	for c in node.get_children():
		if c is Button and (c as Button).text == text:
			return true
		if _has_button(c, text):
			return true
	return false


func _has_text(node: Node, needle: String) -> bool:
	for c in node.get_children():
		if c is Label and (c as Label).text.contains(needle):
			return true
		if _has_text(c, needle):
			return true
	return false


## 取第一个 OptionButton 的选项数（本场景中就是扩张目标下拉）
func _option_item_count(node: Node) -> int:
	for c in node.get_children():
		if c is OptionButton:
			return (c as OptionButton).item_count
		var n: int = _option_item_count(c)
		if n > 0:
			return n
	return 0
