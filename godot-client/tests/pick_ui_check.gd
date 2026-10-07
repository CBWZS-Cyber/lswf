extends SceneTree
## 选势力界面 + 离线模式流程回归
##
## 背景（2026-10-03 用户反馈）：
##   ① 选势力界面**缺「返回主界面」按钮**；
##   ② **单机模式仍然进入联机大厅**（房间码 / 服务器地址）——
##      根因：可见性只看 `roomId`，而离线模式永远拿不到 roomId；
##   ③ 选势力卡片资源用「｜」连成一长串，扫读困难。
##
## 运行：godot --headless --path . --script tests/pick_ui_check.gd
## 退出码：0 = 全绿

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	# ── A：在线模式 —— 没房间时显示大厅，返回按钮在位 ──
	_session().call("set_online")
	var m1: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(m1)
	await process_frame
	await process_frame
	_check("A1 在线·无房间时显示联机大厅", m1.ui.lobby_box.visible)
	_check("A2 顶栏有「返回主界面」按钮", _has_btn(m1.ui.back_btn, "返回主界面"))
	_check("A3 未开局时返回按钮可见", m1.ui.back_btn.visible)
	m1.queue_free()
	await process_frame

	# ── B：离线模式 —— 跳过大厅，直接进选势力（本次修复的核心）──
	_session().call("set_offline")
	var m2: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(m2)
	await process_frame
	# ⚠️ headless 下根视口被钳在 64×64（`root.size` 设不动）→ 布局会塌成最小尺寸，
	#    坐标类断言全部失真。手动给 main 真实尺寸，让布局按 1440 宽重算。
	(m2 as Control).size = Vector2(1440, 900)
	await process_frame
	await process_frame
	_check("B1 离线模式：**不显示**联机大厅", not m2.ui.lobby_box.visible)
	_check("B2 离线模式：直接显示选势力", m2.ui.pick_panel.visible)
	_check("B3 五张势力卡都在", m2.ui.pick_grid.get_child_count() == 5)
	_check("B4 卡片资源不再用「｜」串成一长条", not _has_label(m2.ui.pick_grid, "｜"))
	_check("B5 每张未占卡都有「选择」按钮", _count_btn(m2.ui.pick_grid, "选择") == 5)
	_check("B6 离线即房主：有「开始游戏」", _has_btn_in(m2.ui.host_row, "开始游戏"))

	# 选中一方后：提示更新 + 该卡变「取消选择」
	m2.net.pick_faction("civilian")
	await process_frame
	_check("B7 选中后提示文案更新",
		_has_label(m2.ui.pick_panel, "已选：平民") or _has_label(m2.ui.pick_panel, "已选：%s" % "平民"))
	_check("B8 选中卡变为「取消选择」", _has_btn_in(m2.ui.pick_grid, "取消选择"))

	# ── B9–B11：五张卡等宽、等高、按钮同高（2026-10-04 用户反馈"高矮不齐"）──
	#   根因三条：① GridContainer 的列宽由各列内容决定（「取消选择」比「选择」宽、
	#             带精神/银票的又更宽）→ 已改 HBox + 每卡 EXPAND_FILL；
	#             ② 精神/银票是**可选行**，只有异能者、商盟有 → 差出一行，已改为总是占位；
	#             ③ 选中态粗体（同色描边）比常规字高约 2px → 已给状态行定高。
	var cards: Array = m2.ui.pick_grid.get_children()
	var w0: float = (cards[0] as Control).size.x
	var h0: float = (cards[0] as Control).size.y
	var same_w := true
	var same_h := true
	var btn_ys: Array = []
	for c in cards:
		var cc: Control = c
		if absf(cc.size.x - w0) > 1.0:
			same_w = false
		if absf(cc.size.y - h0) > 1.0:
			same_h = false
		var b: Button = _find_btn(cc, "选择")
		if b == null:
			b = _find_btn(cc, "取消选择")
		if b != null:
			btn_ys.append(b.global_position.y)
	_check("B9 五张卡**等宽**（实测 %.0f px）" % w0, same_w and w0 > 100.0)
	_check("B10 五张卡**等高**（实测 %.0f px）" % h0, same_h and h0 > 100.0)
	var y0: float = float(btn_ys[0]) if not btn_ys.is_empty() else 0.0
	var same_y := true
	for y in btn_ys:
		if absf(float(y) - y0) > 1.0:
			same_y = false
	_check("B11 五张卡的按钮**同一水平线**（y=%.0f，共 %d 个）" % [y0, btn_ys.size()],
		not btn_ys.is_empty() and same_y)
	# B12 离线没有房间码 → 不该出现邀请入口
	_check("B12 离线模式：不显示邀请按钮（没有房间码可邀）", not m2.ui.invite_btn.visible)
	m2.queue_free()
	await process_frame

	# ── C：邀请链接（2026-10-04 用户反馈「联机大厅里没有分享链接」）──
	#   网页版早就有这个能力（`showInvite()` 生成 `?room=` 链接并支持自动加入），
	#   **只有 Godot 客户端缺** → 现补在「选势力」界面右端（等待开局时最需要拉人）。
	var m3: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(m3)
	await process_frame
	(m3 as Control).size = Vector2(1440, 900)
	m3.state = {
		"roomId": "ABCDE", "started": false, "isHost": true,
		"yourFaction": "", "factions": {}, "sites": [],
	}
	m3.call("render")
	await process_frame
	_check("C1 联机开房后出现「复制邀请链接」按钮", m3.ui.invite_btn.visible)
	_check("C2 按钮文案含「邀请」", String(m3.ui.invite_btn.text).contains("邀请"))
	var url: String = str(m3.call("_invite_url"))
	_check("C3 链接格式与网页版同口径（%s）" % url,
		url.begins_with("http") and url.contains("/?room=ABCDE") and not url.contains("ws://"))
	_check("C4 提示里带完整链接", String(m3.ui.invite_btn.tooltip_text).contains("?room=ABCDE"))
	m3.ui.invite_btn.pressed.emit()
	await process_frame
	_check("C5 点击后按钮回执「已复制」", String(m3.ui.invite_btn.text).contains("已复制"))
	m3.state["started"] = true
	m3.call("render")
	_check("C6 开局后邀请入口自动收起", not m3.ui.invite_btn.visible)
	m3.queue_free()
	_session().call("set_online")

	print("")
	if _fail == 0:
		print("✅ 选势力 / 离线流程 / 邀请链接检查全部通过（18 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


## 取 autoload「Session」。
## ⚠️ `--script` 模式下**不能用全局名**（脚本编译时 autoload 尚未注册，报 Identifier not found），
##    也**不能用绝对路径** `get_node("/root/Session")`（此时场景树还没激活）。
##    唯一可行：从 root 的子节点里按名字找。
func _session() -> Node:
	for c in root.get_children():
		if String(c.name) == "Session":
			return c
	return null


## 在子树里找文本匹配的 Button 并返回它（找不到返回 null）—— 用于比对按钮的屏幕 y
func _find_btn(node: Node, text: String) -> Button:
	for c in node.get_children():
		if c is Button and (c as Button).text == text:
			return c as Button
		var r: Button = _find_btn(c, text)
		if r != null:
			return r
	return null


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ ", name)
	else:
		print("  ✗ ", name)
		_fail += 1


## 单个按钮的文本是否包含 needle
func _has_btn(b: Node, needle: String) -> bool:
	return b is Button and (b as Button).text.contains(needle)


## 子树里是否有按钮文本包含 needle
func _has_btn_in(n: Node, needle: String) -> bool:
	for c in n.get_children():
		if _has_btn(c, needle) or _has_btn_in(c, needle):
			return true
	return false


## 子树里文本含 needle 的按钮个数
func _count_btn(n: Node, needle: String) -> int:
	var k := 0
	for c in n.get_children():
		if _has_btn(c, needle):
			k += 1
		k += _count_btn(c, needle)
	return k


func _has_label(n: Node, needle: String) -> bool:
	for c in n.get_children():
		if c is Label and (c as Label).text.contains(needle):
			return true
		if _has_label(c, needle):
			return true
	return false
