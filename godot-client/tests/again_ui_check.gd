extends SceneTree
## 「再来一局」回归检查
##
## 背景：网页版 index.html 在 status==='OVER' 且 state.isHost 时显示「再来一局」，
##       发 {t:"again"} 让服务端保留房间与势力重开一局。
##       Godot 桌面端原先**完全没有这个功能**（协议缺口），本测试锁定补齐后的行为。
##
## 运行：godot --headless --path . --script tests/again_ui_check.gd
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

	# ── A. 对局进行中 —— 不该出现 ──
	main.state = _mk("PLAYING", false, "")
	main.render()
	_check("A1 对局进行中不显示「再来一局」", main.ui.again_row.visible == false)

	# ── B. 已结束 + 我是房主 —— 应该出现 ──
	main.state = _mk("OVER", true, "civilian")
	main.render()
	_check("B1 结束后房主可见「再来一局」", main.ui.again_row.visible == true)
	_check("B2 胜利文案已渲染", main.ui.win_lbl.text.begins_with("★"))

	# ── C. 已结束但我是加入者 —— 不该出现（只有房主能重开）──
	main.state = _mk("OVER", false, "civilian")
	main.render()
	_check("C1 结束后非房主不可见", main.ui.again_row.visible == false)

	# ── D. 契约检查：main.gd 在联机/离线间切换，两端会话都必须实现 request_again ──
	var net_script: Variant = load("res://scripts/net_client.gd")
	var off_script: Variant = load("res://scripts/offline_session.gd")
	var net_has: bool = net_script != null and net_script.new().has_method("request_again")
	var off_has: bool = off_script != null and off_script.new().has_method("request_again")
	_check("D1 NetClient 实现 request_again", net_has)
	_check("D2 OfflineSession 实现 request_again（契约一致）", off_has)

	print("")
	if _fail == 0:
		print("✅ 「再来一局」检查全部通过（6 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


func _mk(status: String, is_host: bool, winner: String) -> Dictionary:
	# 注意：必须给 started=true —— render() 在 _apply_visibility() 判定 game_root 不可见时
	# 会提前 return（转去渲染 lobby/pick），导致后半段（胜利文案 + 再来一局）根本不执行。
	return {
		"started": true,
		"status": status,
		"isHost": is_host,
		"winner": winner,
		"winReason": "测试用",
		"yourFaction": "bandit",
		"roomId": "TEST1",
		"round": 20,
		"factions": {
			"civilian": { "name": "平民", "alive": true, "controller": "ai" },
			"bandit": { "name": "土匪", "alive": true, "controller": "human", "ap": 3 },
		},
		"sites": [],
	}


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1
