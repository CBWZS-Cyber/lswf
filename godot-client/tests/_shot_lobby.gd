extends SceneTree
## 临时截图工具：把 main.tscn（点「联机模式」后进入的界面）渲染成 PNG。
## 同时裁出卡片区域存 1:1 小图 —— 整屏图被缩放后看不清字号粗细。
## 运行（**不要加 --headless**，headless 无渲染上下文）：
##   godot --path . --script tests/_shot_lobby.gd

const OUT := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_lobby_shot.png"
const OUT_CARD := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_lobby_card.png"
const OUT_GAME := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_game_shot.png"
const OUT_PICK := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_pick_shot.png"
const OUT_WISH := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_wish_shot.png"
const OUT_PICK_ONLINE := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_pick_online.png"
const OUT_MENU := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_menu_shot.png"
const OUT_MENU_SUB := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_menu_sub_shot.png"
const OUT_SETTINGS := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_settings_shot.png"
const OUT_MODE := "C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/_mode_shot.png"
## 卡片所在区域（1440x900 视口下的经验值）
const CARD_RECT := Rect2i(280, 215, 880, 530)


func _initialize() -> void:
	_run()


func _run() -> void:
	var args: PackedStringArray = OS.get_cmdline_user_args()
	# `-- menu`：开始界面（另一个场景，与 main.tscn 无关）；加 `menusub` 则切到离线子菜单
	if args.has("menu") or args.has("menusub"):
		var mn: Node = (load("res://scenes/start_menu.tscn") as PackedScene).instantiate()
		root.add_child(mn)
		# ⚠️ 必须等两帧再调场景方法 —— `--script` 下首次 add_child 不会同步触发 `_ready`，
		#    此时 `_main_card` 还是 null，`_show_offline()` 会打在空对象上。
		for i in 4:
			await process_frame
		if args.has("menusub"):
			mn.call("_show_offline")
		var out_path: String = OUT_MENU_SUB if args.has("menusub") else OUT_MENU
		for i in 6:
			await process_frame
		var mi: Image = root.get_texture().get_image()
		print("menu -> %s (err=%d)" % [out_path, mi.save_png(out_path)])
		quit(0)
		return
	# `-- pick`：离线模式下的选势力界面。
	# ⚠️ `--script` 模式下不能写全局名 `Session`（编译期 autoload 未注册），从 root 子节点按名字找。
	if args.has("pick"):
		for c in root.get_children():
			if String(c.name) == "Session":
				c.call("set_offline")
	var scene: PackedScene = load("res://scenes/main.tscn")
	var main: Node = scene.instantiate()
	root.add_child(main)
	await process_frame

	if args.has("pick"):
		main.net.pick_faction("civilian")   # 造出「已选中」态，好看清选中样式
		for i in 6:
			await process_frame
		var pi: Image = root.get_texture().get_image()
		print("pick -> %s (err=%d)" % [OUT_PICK, pi.save_png(OUT_PICK)])
		quit(0)
		return

	# `-- pickonline`：**联机**模式下的选势力界面（检查"房内仅你一人"的提示文案）
	if args.has("pickonline"):
		var mo: Node = main
		mo.state = _fake_state()
		mo.state["started"] = false
		mo.state["status"] = "LOBBY"
		mo.state["humans"] = 1
		mo.render()
		for i in 6:
			await process_frame
		var oi: Image = root.get_texture().get_image()
		print("pickonline -> %s (err=%d)" % [OUT_PICK_ONLINE, oi.save_png(OUT_PICK_ONLINE)])
		quit(0)
		return

	# `-- settings`：对局中打开「设置」弹层（检查浮层观感）
	if args.has("settings"):
		var ms: Node = main
		ms.state = _fake_state()
		ms.my_acts = []
		ms.render()
		await process_frame
		ms.call("_open_settings")
		for i in 6:
			await process_frame
		var si: Image = root.get_texture().get_image()
		print("settings -> %s (err=%d)" % [OUT_SETTINGS, si.save_png(OUT_SETTINGS)])
		quit(0)
		return

	# `-- mode`：单人房的「怎么玩」选择弹层（检查三个选项的观感）
	if args.has("mode"):
		var mm: Node = main
		mm.state = _fake_state()
		mm.state["started"] = false
		mm.state["status"] = "LOBBY"
		mm.state["humans"] = 1
		mm.render()
		await process_frame
		mm.call("_on_start_pressed")
		for i in 6:
			await process_frame
		var mi2: Image = root.get_texture().get_image()
		print("mode -> %s (err=%d)" % [OUT_MODE, mi2.save_png(OUT_MODE)])
		quit(0)
		return

	# 带 `-- game` 参数时改渲染对局中界面（用于检查字体/配色改动的连带影响）
	if OS.get_cmdline_user_args().has("game"):
		main.state = _fake_state()
		main.my_acts = []
		main.render()
		# `-- wish`：额外展开许愿条（用于检查多行输入框的统一样式）
		var want_wish: bool = OS.get_cmdline_user_args().has("wish")
		if want_wish:
			main._toggle_wish()
		for i in 6:
			await process_frame
		# 诊断用：地图容器与画布实际尺寸（判断缩放是否算足）
		if main.ui.has("map_hold"):
			print("map_hold=", main.ui.map_hold.size, " map_area=", main.ui.map_area.size,
				" scale=", main._map_scale)
		var gi: Image = root.get_texture().get_image()
		print("game -> %s (err=%d)" % [OUT_GAME, gi.save_png(OUT_GAME)])
		if want_wish:
			# 许愿条在页面最底部 —— 从整图底部往上裁一段
			var h: int = gi.get_height()
			var rect := Rect2i(0, maxi(0, h - 230), gi.get_width(), mini(230, h))
			var wi: Image = gi.get_region(rect)
			print("wish -> %s (err=%d, %dx%d)" % [OUT_WISH, wi.save_png(OUT_WISH),
				wi.get_width(), wi.get_height()])
		quit(0)
		return

	for i in 6:
		await process_frame
	var img: Image = root.get_texture().get_image()
	print("shot -> %s (err=%d, %dx%d)" % [OUT, img.save_png(OUT), img.get_width(), img.get_height()])
	var crop: Image = img.get_region(CARD_RECT)
	print("card -> %s (err=%d, %dx%d)" % [OUT_CARD, crop.save_png(OUT_CARD),
		crop.get_width(), crop.get_height()])
	quit(0)


## 假快照：够渲染出对局界面即可（形状照 tests/again_ui_check.gd 的 _mk）
func _fake_state() -> Dictionary:
	return {
		"started": true,
		"status": "PLAYING",
		"isHost": true,
		"winner": "",
		"winReason": "",
		"yourFaction": "civilian",
		"roomId": "SHOT1",
		"round": 3,
		"factions": {
			"civilian": { "name": "平民", "alive": true, "controller": "human", "ap": 3 },
			"bandit": { "name": "土匪", "alive": true, "controller": "ai" },
			"esper": { "name": "异能者", "alive": true, "controller": "ai" },
			"merchant": { "name": "商盟", "alive": true, "controller": "ai" },
			"royalist": { "name": "保皇党", "alive": true, "controller": "ai" },
		},
		"sites": [
			{ "id": "north_fort", "name": "北关", "owner": "civilian", "defense": 20, "x": 120, "y": 90, "adj": ["east_march"] },
			{ "id": "east_march", "name": "东郡", "owner": "bandit", "defense": 10, "x": 480, "y": 120, "adj": ["north_fort"] },
			{ "id": "south_ford", "name": "南渡", "owner": "", "defense": 8, "x": 300, "y": 230 },
			{ "id": "west_pass", "name": "西关", "owner": "esper", "defense": 14, "x": 95, "y": 330 },
			{ "id": "jade_spring", "name": "玉泉", "owner": "merchant", "defense": 12, "x": 515, "y": 375, "secret": true },
			{ "id": "wild_field", "name": "荒野", "owner": "", "defense": 6, "x": 205, "y": 400 },
			{ "id": "old_capital", "name": "旧都", "owner": "royalist", "defense": 30, "x": 400, "y": 300 },
			{ "id": "trade_port", "name": "商港", "owner": "merchant", "defense": 11, "x": 555, "y": 235 },
		],
	}
