extends SceneTree
## 与对手强度（aiLevel）相关的选势力界面回归。
##
## 背景（2026-11-12）：服务端从 1.3.10 起就在快照里下发 aiLevel / aiLevelName / aiLevels，
##   但 Godot 端一直没接 —— 数据下发了一整年（网页版早就用上了），桌面版把三个字段直接丢掉。
##   本测试锁住三件事：
##     ① 房主能看到并点三档（乡勇 / 标准 / 凶悍）+「开始游戏」仍在原位；
##     ② 非房主只能看到当前档，**不能**出现可点的强度按钮（服务端也会拒，但界面不该骗人）；
##     ③ 离线对局（本地引擎无难度分档）明确显示「离线固定」，且**不**给按钮。
##
## 运行：godot --headless --path . --script tests/ailevel_ui_check.gd
## 退出码：0 = 全绿

const PickView := preload("res://scripts/ui/view_pick.gd")

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var host := HBoxContainer.new()
	var grid := HBoxContainer.new()
	root.add_child(host)
	root.add_child(grid)
	var ui := { "pick_grid": grid, "host_row": host }

	# ── A：房主 + 服务端下发三档 ──
	#   注意必须传**有效**的 on_ailevel：view_pick 用 `on_ailevel.is_valid()` 判断是否渲染选择器
	#   （漏接线时宁可不显示，也不给一排点了没反应的按钮）。传空 Callable 会走到只读分支。
	var noop := func(_lv: String) -> void: pass
	var st_host: Dictionary = {
		"factions": {}, "yourFaction": "civilian", "isHost": true,
		"aiLevel": "normal", "aiLevelName": "标准",
		"aiLevels": [
			{ "key": "easy", "name": "乡勇" },
			{ "key": "normal", "name": "标准" },
			{ "key": "fierce", "name": "凶悍" },
		],
	}
	PickView.render(ui, st_host, Callable(), Callable(), Callable(), noop)
	var btns: Array = _btn_texts(host)
	_check("A1 房主看到三档按钮", _has(btns, "乡勇") and _has(btns, "标准") and _has(btns, "凶悍"))
	_check("A2 房主仍有「开始游戏」", _has(btns, "开始游戏"))
	_check("A3 无重复按钮（三档各一个）", btns.size() == 4, str(btns))
	_check("A4 有「对手强度」标签", _has_label(host, "对手强度"))

	# ── B：非房主 ──
	var st_guest: Dictionary = st_host.duplicate(true)
	st_guest["isHost"] = false
	PickView.render(ui, st_guest, Callable(), Callable(), Callable(), noop)
	var btns2: Array = _btn_texts(host)
	_check("B1 非房主看不到强度按钮", not (_has(btns2, "乡勇") or _has(btns2, "凶悍")))
	_check("B2 非房主看不到「开始游戏」", not _has(btns2, "开始游戏"))
	_check("B3 非房主看得到当前档文字", _has_label(host, "对手强度：标准"))
	_check("B4 非房主有等待提示", _has_label(host, "等待房主开始"))

	# ── C：离线对局（aiLevels 为空） ──
	var st_off: Dictionary = {
		"factions": {}, "yourFaction": "civilian", "isHost": true,
		"aiLevel": "normal", "aiLevelName": "标准", "aiLevels": [],
	}
	PickView.render(ui, st_off, Callable(), Callable(), Callable(), noop)
	var btns3: Array = _btn_texts(host)
	_check("C1 离线不给强度按钮", not (_has(btns3, "乡勇") or _has(btns3, "凶悍")))
	_check("C2 离线明示「离线固定」", _has_label(host, "离线固定"))
	_check("C3 离线仍能开始游戏", _has(btns3, "开始游戏"))

	# ── D：回调真的被调用（点「凶悍」应把 fierce 传回 main） ──
	var picked := { "v": "" }
	PickView.render(ui, st_host, Callable(), Callable(), Callable(),
		func(lv: String) -> void: picked["v"] = lv)
	var fierce_btn: Button = null
	for c in host.get_children():
		if c is Button and (c as Button).text == "凶悍":
			fierce_btn = c
	_check("D1 找到「凶悍」按钮", fierce_btn != null)
	if fierce_btn != null:
		fierce_btn.pressed.emit()
		_check("D2 点击回传 fierce", String(picked["v"]) == "fierce", String(picked["v"]))
	else:
		_fail += 1
		print("  ✗ D2 跳过（按钮不存在）")

	print("")
	if _fail > 0:
		print("❌ 对手强度界面检查失败 %d 项" % _fail)
		quit(1)
	else:
		print("✅ 对手强度界面检查全部通过")
		quit(0)


func _btn_texts(node: Node) -> Array:
	var out: Array = []
	for c in node.get_children():
		if c is Button:
			out.append((c as Button).text)
	return out


func _has(arr: Array, s: String) -> bool:
	return arr.has(s)


func _has_label(node: Node, fragment: String) -> bool:
	for c in node.get_children():
		if c is Label and fragment in (c as Label).text:
			return true
	return false


func _check(name: String, cond: bool, extra: String = "") -> void:
	if cond:
		print("  ✓ " + name + ("" if extra == "" else "（%s）" % extra))
	else:
		_fail += 1
		print("  ✗ " + name + ("" if extra == "" else "（%s）" % extra))
