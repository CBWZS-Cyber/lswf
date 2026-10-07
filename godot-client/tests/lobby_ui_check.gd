extends SceneTree
## 联机大厅 UI 回归检查
##
## 背景（2026-10-03 用户反馈）：
##   ① 点「联机模式」后的大厅界面通栏贴左、观感差 → 改为**居中卡片**；
##   ② 服务器地址已锁定（main.gd 的 SERVER_URL 常量），再让玩家填 = 徒增误操作，
##      故移除地址输入框与「连接」按钮 —— `_ensure_connected()` 本就会在点
##      「创建房间 / 加入」时自动连接，那个按钮本来就是冗余的。
##
## 运行：godot --headless --path . --script tests/lobby_ui_check.gd
## 退出码：0 = 全绿

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var scene: PackedScene = load("res://scenes/main.tscn")
	var main: Node = scene.instantiate()
	root.add_child(main)
	await process_frame
	# ⚠️ headless 下根视口被钳在 64×64 且 `root.size` **设不动**（写了也会被重置），
	#    整棵树因此塌成最小尺寸 —— 那样「是否居中」根本测不出来（拿 64 当屏宽，必然假失败）。
	#    这里手动把 main 撑到真实尺寸，让布局按 1440 宽重算，坐标断言才有意义。
	#    （项目已关 stretch，视口 = 窗口像素，所以 1440 就是 1080p 下的实际可用宽度。）
	(main as Control).size = Vector2(1440, 900)
	await process_frame
	await process_frame

	var lobby: Control = main.ui.lobby

	# ── A：大厅为居中卡片，且服务器地址不可编辑 ──
	_check("A1 大厅为居中卡片（SIZE_SHRINK_CENTER）",
		lobby.size_flags_horizontal == Control.SIZE_SHRINK_CENTER)
	# 光看 flag 不够 —— 实测坐标：卡片中心应落在容器中线上（左右边距对称，误差 2px 内）
	var vw: float = (main as Control).size.x
	var card_cx: float = lobby.global_position.x + lobby.size.x * 0.5
	_check("A2 实测居中（卡片中心 %.0f / 中线 %.0f，宽 %.0f）" % [card_cx, vw * 0.5, lobby.size.x],
		vw > 100.0 and absf(card_cx - vw * 0.5) < 2.0)
	_check("A3 大厅内已无服务器地址输入框（不可编辑）", _edit_count_with(lobby, "ws://") == 0)
	_check("A4 昵称与房间码输入框仍在（2 个 LineEdit）", _edit_total(lobby) == 2)
	_check("A5 已无「连接」按钮（改为点创建/加入时自动连接）", not _has_button(lobby, "连接"))
	_check("A6 有只读提示「已锁定服务器」", _has_text(lobby, "已锁定服务器"))

	# ── B：常量确实指向自有云服务器（改服只改这一处）──
	var consts: Dictionary = (main.get_script() as GDScript).get_script_constant_map()
	var url: String = str(consts.get("SERVER_URL", ""))
	_check("B1 SERVER_URL 指向 39.105.223.8:3000（实际 %s）" % url,
		url.contains("39.105.223.8") and url.contains("3000"))

	print("")
	if _fail == 0:
		print("✅ 联机大厅 UI 检查全部通过（7 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1


## 文本含 needle 的输入框个数（确认地址框已被移除）
func _edit_count_with(node: Node, needle: String) -> int:
	var n := 0
	for c in node.get_children():
		if c is LineEdit and (c as LineEdit).text.contains(needle):
			n += 1
		n += _edit_count_with(c, needle)
	return n


func _edit_total(node: Node) -> int:
	var n := 0
	for c in node.get_children():
		if c is LineEdit:
			n += 1
		n += _edit_total(c)
	return n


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
