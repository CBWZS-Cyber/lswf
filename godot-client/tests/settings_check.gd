extends SceneTree
## 局内设置弹层回归（2026-10-04 用户反馈「开始游戏后没有退出选项」）
##
## 背景：顶栏右端的「← 返回主界面」在**开局后会隐藏**（防止误点弃局），
##   结果局内一个退出入口都没有。解决：左上角常驻 ⚙ 设置，退出类动作收进弹层 + 二次确认。
##
## ⚠️ 二次确认的**第二次**点击会真的换场景 / 退出程序，测试里绝不触发：
##   只断言"第一次点只上膛"（按钮改文案 + 标记置位）。
##
## 运行：godot --headless --path . --script tests/settings_check.gd

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	_session().call("set_online")
	var m: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(m)
	await process_frame
	await process_frame

	# ── A：入口与基本显隐 ──
	_check("A1 顶栏有「⚙ 设置」按钮", String(m.ui.settings_btn.text).contains("设置"))
	_check("A2 设置层默认隐藏", not m.ui.settings_layer.visible)

	m._open_settings()
	await process_frame
	_check("A3 打开后可见", m.ui.settings_layer.visible)
	_check("A4 信息行含模式与房间（%s）" % m.ui.settings_info.text,
		String(m.ui.settings_info.text).contains("房间"))
	_check("A5 三个按钮齐全（继续 / 返回 / 退出）",
		_has_btn(m.ui.settings_layer, "继续游戏")
		and _has_btn(m.ui.settings_layer, "返回主界面")
		and _has_btn(m.ui.settings_layer, "退出游戏"))
	_check("A6 覆盖层会挡住下层点击（mouse_filter=STOP）",
		m.ui.settings_layer.mouse_filter == Control.MOUSE_FILTER_STOP)

	m._close_settings()
	await process_frame
	_check("A7 关闭后隐藏", not m.ui.settings_layer.visible)

	# ── B：ESC 开关 ──
	var ev := InputEventKey.new()
	ev.keycode = KEY_ESCAPE
	ev.pressed = true
	m._unhandled_input(ev)
	await process_frame
	_check("B1 ESC 可打开设置", m.ui.settings_layer.visible)
	m._unhandled_input(ev)
	await process_frame
	_check("B2 再按 ESC 关闭设置", not m.ui.settings_layer.visible)

	# ── C：局中的二次确认（**只点第一次**）──
	m.state = { "started": true, "status": "PLAYING", "yourFaction": "bandit", "roomId": "T1" }
	m._open_settings()
	m._do_back_armed()
	_check("C1 局中「返回主界面」第一次点只上膛：按钮改文案",
		String(m.ui.settings_back_btn.text).contains("确认"))
	_check("C2 上膛标记已置位", m._back_armed == true)

	m._open_settings()
	m._do_quit_armed()
	_check("C3 局中「退出游戏」第一次点只上膛",
		String(m.ui.settings_quit_btn.text).contains("确认"))

	m._close_settings()
	_check("C4 关闭设置会复位标记", m._back_armed == false and m._quit_armed == false)
	_check("C5 复位后按钮文案恢复",
		String(m.ui.settings_back_btn.text) == "返回主界面"
		and String(m.ui.settings_quit_btn.text) == "退出游戏")

	_session().call("set_online")
	print("")
	if _fail == 0:
		print("✅ 局内设置弹层检查全部通过（13 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


func _has_btn(node: Node, text: String) -> bool:
	for c in node.get_children():
		if c is Button and (c as Button).text == text:
			return true
		if _has_btn(c, text):
			return true
	return false


## 取 autoload「Session」（`--script` 下不能用全局名，只能按名字找）
func _session() -> Node:
	for c in root.get_children():
		if String(c.name) == "Session":
			return c
	return null


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ " + name)
	else:
		print("  ✗ " + name)
		_fail += 1
