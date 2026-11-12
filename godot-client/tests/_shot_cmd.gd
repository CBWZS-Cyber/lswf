extends SceneTree
## 临时截图工具：把「麾下将领」面板渲染成 PNG（走**真实链路**：连本地服务端 → 真快照 → 真渲染）。
##
## 为什么不用假 state：将领数据（含立绘 id、职衔、特质名）全由服务端下发，
##   假数据只能证明"我没写错字段名"，证明不了这条链路是通的。
##
## 运行（**不要加 --headless**，headless 无渲染上下文）：
##   godot --windowed --resolution 1440x900 --path . --script tests/_shot_cmd.gd
## 前置：本地服务端在跑（cd lswf && node server.js）

const OUT_FULL := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_cmd_full.png"
const OUT_PANEL := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_cmd_panel.png"
const OUT_MODAL := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_cmd_modal.png"
const SERVER := "ws://127.0.0.1:3000"

var main: Node = null
var deadline := 0.0


func _initialize() -> void:
	var scene: PackedScene = load("res://scenes/main.tscn")
	main = scene.instantiate()
	root.add_child(main)
	_go()


func _go() -> void:
	# ⚠️ `--script` 下首次 add_child 不会同步触发 _ready，等两帧再碰成员
	for i in 4:
		await process_frame
	deadline = Time.get_ticks_msec() + 15000

	main.net.connect_to_server(SERVER)
	# ⚠️ 必须等连接真正 open 再发意图：connect_to_url 是异步的，
	#    紧跟着 create_room 会因为 peer 尚未 open 而被 send_msg 静默丢弃。
	while not main.net.is_open() and Time.get_ticks_msec() < deadline:
		await process_frame
	if not main.net.is_open():
		print("✗ 连不上 %s —— 本地服务端没起来？（cd lswf && node server.js）" % SERVER)
		quit(2)
		return

	main.net.create_room("截图")
	while main.net.room_id == "" and Time.get_ticks_msec() < deadline:
		await process_frame
	print("房间 %s" % main.net.room_id)
	main.net.pick_faction("civilian")
	main.net.start_game()

	# 等到拿到 started 快照
	while Time.get_ticks_msec() < deadline:
		await process_frame
		if main.state.get("started", false) == true:
			break
	if main.state.get("started", false) != true:
		print("✗ 未取到开局快照")
		quit(2)
		return

	for i in 12:
		await process_frame

	# 整屏
	var full: Image = root.get_texture().get_image()
	print("full -> %s (err=%d, %dx%d)" % [OUT_FULL, full.save_png(OUT_FULL),
		full.get_width(), full.get_height()])

	# 将领面板 1:1 裁剪（整屏缩放后看不清字，故按控件真实位置裁）
	var panel: Control = main.ui.cmd_panel
	var r: Rect2 = panel.get_global_rect()
	print("面板位置 %s  尺寸 %s" % [str(r.position), str(r.size)])
	var crop := Rect2i(int(r.position.x) - 6, int(r.position.y) - 6,
		int(r.size.x) + 12, int(r.size.y) + 12)
	crop = crop.intersection(Rect2i(0, 0, full.get_width(), full.get_height()))
	var pi: Image = full.get_region(crop)
	print("panel -> %s (err=%d, %dx%d)" % [OUT_PANEL, pi.save_png(OUT_PANEL),
		pi.get_width(), pi.get_height()])

	# 立绘放大弹层
	var first_id := ""
	var cmds: Array = (main.state.get("commanders", {}) as Dictionary).get("civilian", []) as Array
	if not cmds.is_empty():
		first_id = str((cmds[0] as Dictionary).get("id"))
	if first_id != "":
		main.call("_open_cmd_pic", first_id)
		for i in 8:
			await process_frame
		var mi: Image = root.get_texture().get_image()
		print("modal -> %s (err=%d, %dx%d)" % [OUT_MODAL, mi.save_png(OUT_MODAL),
			mi.get_width(), mi.get_height()])
	quit(0)
