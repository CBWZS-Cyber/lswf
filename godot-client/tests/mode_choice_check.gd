extends SceneTree
## 单人房的「怎么玩」选择回归（2026-10-04）
##
## 背景：**单人也能联网玩** —— 联网时许愿走服务端的 DeepSeek（智能许愿），
##   离线只有本地关键词规则（基础许愿）。两者差别很大，所以交给玩家自己选。
##   早期实现是「房内只有自己 → 自动转单机」，那会在玩家**不知情**的情况下把智能许愿降级。
##
## 运行：godot --headless --path . --script tests/mode_choice_check.gd
## 退出码：0 = 全绿

const NET_SCRIPT := "net_client.gd"
const OFF_SCRIPT := "offline_session.gd"

var _fail: int = 0
var _count: int = 0


func _initialize() -> void:
	_run()


func _run() -> void:
	# ── A：联网·房内仅自己 → 点「开始游戏」应**弹层**，而不是自动转单机 ──
	_session().call("set_online")
	var m: Node = _spawn()
	await _settle()
	m.state = _mk(1, "bandit")
	m.call("render")
	await process_frame
	m.call("_on_start_pressed")
	await process_frame
	_check("A1 联网单人点开始 → 弹出模式选择", m.ui.mode_layer.visible)
	_check("A2 没有擅自转单机（Session 仍是 online）", not bool(_session().call("is_offline")))
	_check("A3 连接没被断（会话仍是 NetClient）", _kind(m.net) == NET_SCRIPT)
	_check("A4 选项①「继续等待」", _has_btn(m.ui.mode_layer, "继续等待"))
	_check("A5 选项②「离线模式」（含基础许愿说明）", _has_btn(m.ui.mode_layer, "离线模式"))
	_check("A6 选项③「联网模式」（含智能许愿说明）", _has_btn(m.ui.mode_layer, "联网模式"))
	_check("A7 弹层说明了两种许愿的差别",
		_has_label(m.ui.mode_layer, "智能许愿") and _has_label(m.ui.mode_layer, "基础许愿"))

	# ── B：选「继续等待」→ 只关弹层，房间与连接都不动 ──
	m.call("_keep_waiting")
	await process_frame
	_check("B1 继续等待：关掉弹层但仍在房内、未断开",
		not m.ui.mode_layer.visible and not bool(_session().call("is_offline"))
			and _kind(m.net) == NET_SCRIPT)

	# ── C：选「离线模式」→ 断开连接、换本地引擎、沿用已选势力、直接开局 ──
	m.state = _mk(1, "royalist")
	m.call("render")
	m.call("_on_start_pressed")
	await process_frame
	m.call("_choose_offline")
	await process_frame
	_check("C1 选离线模式 → Session 转为 offline", bool(_session().call("is_offline")))
	_check("C2 会话换成 OfflineSession", _kind(m.net) == OFF_SCRIPT)
	_check("C3 沿用刚选的势力（royalist）", str(m.state.get("yourFaction")) == "royalist")
	_check("C4 直接开局（started）", m.state.get("started", false) == true)
	m.queue_free()
	await process_frame

	# ── D：顶栏模式标签三态 —— 区别就在于**许愿走哪条路** ──
	_session().call("set_offline")
	var d1: Node = _spawn()
	await _settle()
	d1.state = _mk(1, "bandit")
	d1.call("render")
	await process_frame
	_check("D1 离线 → 「单人模式（基础许愿）」（实际：%s）" % d1.ui.conn_lbl.text,
		str(d1.ui.conn_lbl.text) == "单人模式（基础许愿）")
	d1.queue_free()
	await process_frame

	_session().call("set_online")
	var d2: Node = _spawn()
	await _settle()
	d2.state = _mk(1, "bandit")
	d2.call("render")
	await process_frame
	_check("D2 联网·仅自己 → 「单人模式（智能许愿）」（实际：%s）" % d2.ui.conn_lbl.text,
		str(d2.ui.conn_lbl.text) == "单人模式（智能许愿）")
	d2.state = _mk(2, "bandit")
	d2.call("render")
	_check("D3 联网·2 人 → 「联机对局（2 人）」（实际：%s）" % d2.ui.conn_lbl.text,
		str(d2.ui.conn_lbl.text) == "联机对局（2 人）")

	# ── E：联网·多人 → 点开始**不弹层**，直接开局 ──
	d2.call("_on_start_pressed")
	await process_frame
	_check("E1 联网多人点开始 → 不弹层，直接开局", not d2.ui.mode_layer.visible)
	d2.queue_free()
	_session().call("set_online")

	print("")
	if _fail == 0:
		print("✅ 单人房模式选择检查全部通过（%d 项）" % _count)
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


## 假快照。`humans` = 房内人类玩家数（服务端下发）
func _mk(humans: int, my: String) -> Dictionary:
	var fcs := {}
	for k: String in ["civilian", "bandit", "esper", "merchant", "royalist"]:
		fcs[k] = { "name": k, "pop": 100, "food": 100, "weapon": 100, "gold": 100,
			"prestige": 50, "ap": 3, "alive": true, "controller": "ai", "humanName": null }
	return {
		"roomId": "TEST1", "humans": humans, "started": false, "isHost": true,
		"yourFaction": my, "factions": fcs, "sites": [], "status": "LOBBY",
		"serverVersion": "1.2.1", "protocol": 1,
	}


func _spawn() -> Node:
	var n: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(n)
	return n


## ⚠️ `--script` 模式下 add_child **不会同步触发 `_ready`** —— 必须等两帧，
##    否则 `main.ui` 还是空字典、`main.net` 还是 null（这个坑踩过多次）。
func _settle() -> void:
	await process_frame
	await process_frame


func _kind(n: Node) -> String:
	if n == null:
		return "null"
	var s: Script = n.get_script() as Script
	return s.resource_path.get_file() if s != null else "?"


## 取 autoload「Session」：`--script` 下不能用全局名，也不能用绝对路径，只能按名字找
func _session() -> Node:
	for c in root.get_children():
		if String(c.name) == "Session":
			return c
	return null


func _has_btn(n: Node, needle: String) -> bool:
	for c in n.get_children():
		if c is Button and (c as Button).text.contains(needle):
			return true
		if _has_btn(c, needle):
			return true
	return false


func _has_label(n: Node, needle: String) -> bool:
	for c in n.get_children():
		if c is Label and (c as Label).text.contains(needle):
			return true
		if _has_label(c, needle):
			return true
	return false


func _check(name: String, ok: bool) -> void:
	_count += 1
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1
