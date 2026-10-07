extends SceneTree
## 天道天命 / 五方好感度 / 战报放大 / 归属者命名 —— 四项新增 UI 的回归检查
##
## 背景（2026-10-06）：这四项此前在 Godot 桌面端**完全缺失**——
##   ① 天命只在战报里推一行，滚几回合就被刷走（玩家不知道这局该干什么、为何许不了愿）；
##   ② 好感度矩阵只在网页版有，Godot 端只在规则层读 rel、没画出来（外交等于盲选）；
##   ③ 右栏战报栏太窄，长句看不全，且没有放大的去处；
##   ④ 两个客户端昵称框都预填「玩家」，同桌多个真人时分不清谁是谁。
##
## 运行：godot --headless --path . --script tests/mandate_rel_check.gd
## 退出码：0 = 全绿

const MandateView := preload("res://scripts/ui/view_mandate.gd")
const RelView := preload("res://scripts/ui/view_rel.gd")
const FactionsView := preload("res://scripts/ui/view_factions.gd")

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var scene: PackedScene = load("res://scenes/main.tscn")
	var main: Node = scene.instantiate()
	root.add_child(main)
	await process_frame
	await process_frame

	# ══ A. 天命面板 ══
	main.state = _mk("hold", 20)
	main.render()
	_check("A1 有天命时面板已渲染（任务行 + 提示行）", main.ui.mandate_box.get_child_count() == 2)

	main.state = _mk("", 20)          # mandates[bandit] = null
	main.render()
	_check("A2 无天命时给出候示文案", main.ui.mandate_box.get_child_count() == 1)

	main.state = _mk("hold", 20)
	main.state["yourFaction"] = ""
	main.render()
	_check("A3 未选势力时不崩且给提示", main.ui.mandate_box.get_child_count() == 1)

	# 文案口径必须与 engine.js 的 mandateText() 一致（三处同改：engine.js / mandate.gd / 本视图）
	_check("A4 seize 口径", MandateView.text_of(10, { "kind": "seize", "need": 2, "deadline": 14 })
		== "4 回合内再取 2 处据点")
	_check("A5 hold 口径", MandateView.text_of(10, { "kind": "hold", "deadline": 13 })
		== "3 回合内不失一处疆土")
	_check("A6 resource 口径", MandateView.text_of(10, { "kind": "resource", "key": "gold", "need": 430 })
		== "使金达到 430")
	_check("A7 secret 口径", MandateView.text_of(10, { "kind": "secret", "need": 3 })
		== "占据 3 处秘境灵脉")
	# 剩余回合下限为 1（与引擎 Math.max(1, …) 同口径，不出现 0 或负数）
	_check("A8 逾期也不显示 0 回合", MandateView.text_of(99, { "kind": "hold", "deadline": 5 })
		== "1 回合内不失一处疆土")

	# ══ B. 五方好感度矩阵 ══
	main.state = _mk("hold", 20)
	main.render()
	# 1 表头 + 5 数据行 + 1 摘要
	_check("B1 矩阵结构 = 表头 + 5 行 + 摘要", main.ui.rel_box.get_child_count() == 7)

	# 阈值必须与网页版 relClass() 逐条对齐
	_check("B2 +60 为盟友", String(RelView.style_of(60)["word"]) == "盟友")
	_check("B3 +20 为友好", String(RelView.style_of(20)["word"]) == "友好")
	_check("B4 -19 为中立（含 0）", String(RelView.style_of(-19)["word"]) == "中立"
		and String(RelView.style_of(0)["word"]) == "中立")
	_check("B5 -59 为冷淡", String(RelView.style_of(-59)["word"]) == "冷淡")
	_check("B6 -60 为仇敌（边界归仇敌）", String(RelView.style_of(-60)["word"]) == "仇敌"
		and String(RelView.style_of(-100)["word"]) == "仇敌")

	# ══ C. 战报放大弹层 ══
	_check("C1 初始未打开", main.ui.log_modal_layer.visible == false)
	main._open_log_modal()
	_check("C2 打开后可见", main.ui.log_modal_layer.visible == true)
	_check("C3 内容行数与快照 log 一致", main.ui.log_modal_box.get_child_count() == 3)
	main._close_log_modal()
	_check("C4 关闭后不可见", main.ui.log_modal_layer.visible == false)

	# 空战报也要给文案而不是空白板（与 view_log.gd 同规矩）
	var empty: Dictionary = _mk("hold", 20)
	empty["log"] = []
	main.state = empty
	main.render()
	main._open_log_modal()
	_check("C5 空战报给占位文案", main.ui.log_modal_box.get_child_count() == 1)
	main._close_log_modal()

	# ══ D. 归属者命名（未取名兜底 / AI 编号）══
	_check("D1 人类用服务端兜底名",
		FactionsView._holder_text("bandit", { "controller": "human", "humanName": "玩家2号" }, "bandit", {})
		== "玩家2号（你）")
	_check("D2 本方额外标「你」",
		FactionsView._holder_text("civilian", { "controller": "human", "humanName": "曹博文" }, "bandit", {})
		== "曹博文")
	_check("D3 AI 用固定编号",
		FactionsView._holder_text("civilian", { "controller": "ai" }, "bandit", { "civilian": 1 })
		== "AI 1号")
	_check("D4 humanName 缺失时降级为「玩家」",
		FactionsView._holder_text("civilian", { "controller": "human" }, "", {})
		== "玩家")

	print("")
	if _fail == 0:
		print("✅ 天命 / 好感度 / 战报放大 / 归属者 —— 全部通过（18 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


## 最小可用快照：字段口径同 server.js 的 snapshot()。
## ⚠️ started 必须为 true —— render() 在 game_root 不可见时会提前 return，后半段根本不执行。
func _mk(mandate_kind: String, round_no: int) -> Dictionary:
	var keys: Array = ["civilian", "bandit", "esper", "merchant", "royalist"]
	var fcs: Dictionary = {}
	for k: Variant in keys:
		var key: String = String(k)
		fcs[key] = {
			"name": key, "alive": true,
			"controller": "human" if key == "bandit" else "ai",
			"humanName": "玩家1号" if key == "bandit" else null,
			"pop": 100, "food": 100, "weapon": 100, "gold": 100, "prestige": 50, "ap": 3,
		}
	# 对称矩阵：与 merchant 的关系 -60（仇敌），其余 +40（友好）—— 覆盖两个色阶分支
	var rel: Dictionary = {}
	for a: Variant in keys:
		var row: Dictionary = {}
		for b: Variant in keys:
			row[String(b)] = -60 if (String(a) == "merchant" or String(b) == "merchant") else 40
		rel[String(a)] = row
	var mandates: Dictionary = {}
	mandates["bandit"] = null
	if mandate_kind != "":
		mandates["bandit"] = { "kind": mandate_kind, "base": 0, "need": 2, "deadline": round_no + 3 }
	return {
		"started": true, "status": "PLAYING", "isHost": true, "winner": "", "winReason": "",
		"yourFaction": "bandit", "roomId": "TEST1", "round": round_no,
		"factions": fcs,
		"sites": [],
		"rel": rel,
		"vassal": {}, "curses": {}, "puppets": {}, "bans": {}, "pacts": {}, "allies": {},
		"mandates": mandates,
		"log": ["第 1 回合：征粮", "第 2 回合：练兵", "第 3 回合：巡防"],
	}


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1
