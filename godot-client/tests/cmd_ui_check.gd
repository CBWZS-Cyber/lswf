extends SceneTree
## 指挥官「麾下将领」界面 + 立绘资源验证（真实快照驱动，非手抄假数据）
##
## 为什么连真服务端取快照：将领字段（commanders / commanderTraits / cmdUsed）全由服务端下发，
##   手抄一份假 state 只会测出"我抄得对不对"，测不出协议是否对得上。
##   本测试走完整链路：建房 → 选势力 → 开局 → 拿真快照 → 真建 UI → 断言。
##
## 前置：本地服务端在跑（cd lswf && node server.js）
## 运行：godot --headless --path . --script tests/cmd_ui_check.gd
## 退出码：0 = 全通过

const GameBuild := preload("res://scripts/ui/builder_game.gd")
const CmdView := preload("res://scripts/ui/view_commanders.gd")
const CmdModal := preload("res://scripts/ui/cmd_modal.gd")
const M := preload("res://scripts/ui/game_model.gd")
const NetScript := preload("res://scripts/net_client.gd")

const SERVER := "ws://127.0.0.1:3000"
## 十位将领的 id —— 与 engine.js 的 COMMANDERS 同表，也是 res://assets/generals/ 的文件名
const CMD_IDS: PackedStringArray = [
	"chen_sheng", "mo_di", "huang_chao", "shi_qian", "zhang_jiao",
	"zuo_ci", "tao_zhu", "bai_gui", "yue_fei", "xun_yu",
]

var net: Node = null
var ui: Dictionary = {}
var host: Control = null
var started := false
var fails: Array[String] = []
var n_pass := 0


func _initialize() -> void:
	net = NetScript.new()
	root.add_child(net)
	net.connected_ok.connect(func() -> void: net.create_room("将领UI测试"))
	net.created.connect(func(_r: String, _p: String) -> void:
		net.pick_faction("civilian")
		net.send_msg({"t": "start"}))
	net.server_error.connect(func(t: String) -> void: print("  [服务端] " + t))
	net.state_received.connect(_on_state)
	print("[cmd-ui] 连接 %s" % SERVER)
	net.connect_to_server(SERVER)
	# 超时兜底：服务端没起来时给出可读结论，而不是静默挂死。
	#   ⚠️ 必须用 autostart：在 SceneTree._initialize 里 add_child 的节点尚未
	#   "进入场景树"，此刻调 start() 会报 "not inside the scene tree" 而静默失效。
	var t := Timer.new()
	t.wait_time = 20.0
	t.one_shot = true
	t.autostart = true
	t.timeout.connect(func() -> void:
		print("  ✗ 取快照超时 —— 本地服务端没起来？（cd lswf && node server.js）")
		quit(2))
	root.add_child(t)


func _chk(name: String, ok: bool, detail: String = "") -> void:
	if ok:
		n_pass += 1
		print("  ✓ " + name)
	else:
		fails.append(name)
		print("  ✗ " + name + ("  [" + detail + "]" if detail != "" else ""))


func _on_state(s: Dictionary) -> void:
	if started or s.get("started", false) != true:
		return
	started = true
	print("\n── 快照 ──")
	print("  房间 %s ｜ 我=%s ｜ commandersEnabled=%s" % [
		str(s.get("roomId")), str(s.get("yourFaction")), str(s.get("commandersEnabled"))])
	var my: String = str(s.get("yourFaction"))
	var cmds: Array = (s.get("commanders", {}) as Dictionary).get(my, []) as Array
	print("  我方将领：" + ", ".join(cmds.map(func(c: Variant) -> String: return str((c as Dictionary).get("id")))))

	print("\n── 1. 立绘资源 ──")
	for id: String in CMD_IDS:
		var tex: Texture2D = CmdModal.load_pic(id)
		_chk("立绘可加载 res://assets/generals/%s.jpg" % id, tex != null,
			"null" if tex == null else "%dx%d" % [tex.get_width(), tex.get_height()])
	var probe: Texture2D = CmdModal.load_pic(CMD_IDS[0])
	if probe != null:
		_chk("立绘尺寸为派生的 864×1152", probe.get_width() == 864 and probe.get_height() == 1152,
			"%dx%d" % [probe.get_width(), probe.get_height()])

	print("\n── 2. 建对局界面 ──")
	ui.clear()
	host = Control.new()
	host.size = Vector2(1440, 900)
	root.add_child(host)
	var noop := func() -> void: pass
	var built: Control = GameBuild.build(ui, {
		"narrow": false,
		"on_map_resized": noop,
		"submit": noop, "clear": noop, "wish": noop,
		"toggle_wish": noop, "again": noop, "log_zoom": noop,
		"open_pic": func(_id: String) -> void: pass,
	})
	host.add_child(built)
	_chk("对局界面构建成功（含将领面板容器）", ui.has("cmd_panel") and ui.has("cmd_box"))

	# 等两帧让容器完成**真实排版** —— 下面的高度预算必须量实际高度，
	#   而 get_combined_minimum_size() 给的是"最窄宽度下换行"的最坏情况（实测 282px），
	#   与实际窗口下的 105px 不是一回事，拿它当预算会假失败。
	await process_frame
	await process_frame

	print("\n── 3. 将领面板渲染 ──")
	var cb := {
		"add": func(_a: Dictionary) -> void: pass,
		"remove": func(_i: int) -> void: pass,
		"open_pic": func(_id: String) -> void: pass,
	}
	CmdView.render(ui, s, [], cb)
	var panel: Control = ui.cmd_panel
	_chk("commandersEnabled=true → 面板可见", panel.visible)
	var box: Node = ui.cmd_box
	_chk("渲染出 2 张将领卡", box.get_child_count() == 2, "实际 %d" % box.get_child_count())

	var pics := 0
	var named := 0
	for card: Node in box.get_children():
		for node: Node in _walk(card):
			if node is TextureRect and (node as TextureRect).texture != null:
				var tr := node as TextureRect
				if tr.texture.get_width() == 864:
					pics += 1
			if node is Label:
				var txt := (node as Label).text
				if txt == str((cmds[0] as Dictionary).get("name")) or (cmds.size() > 1 and txt == str((cmds[1] as Dictionary).get("name"))):
					named += 1
	_chk("两张卡各有一张立绘（TextureRect 且纹理已加载）", pics == 2, "实际 %d" % pics)
	_chk("将领姓名已渲染", named >= 2, "实际 %d" % named)

	# 【像素预算 · 结构断言】
	#   真实像素预算已在**带窗口**的渲染里量过：1440×900 下将领面板高 105px、
	#   地图 + 将领面板 + 行动台全部落在视口内（初版 176px 时行动台被整个挤出窗口）。
	#   无头模式下 root 视口是 64×64，按视口断言毫无意义 —— 这里改断言**结构**：
	#   每张卡必须是"紧凑两行"（第一行名号/等级，第二行属性/特质/驻扎/操作），
	#   行数一旦回退成多行，高度就会重新失控，这条能拦住。
	var rows_ok := true
	for card: Node in box.get_children():
		if not (card is HBoxContainer):
			rows_ok = false
			continue
		for sub: Node in card.get_children():
			if sub is VBoxContainer and (sub as VBoxContainer).get_child_count() != 2:
				rows_ok = false
	_chk("每张将领卡为紧凑两行布局（高度预算的结构保障）", rows_ok)

	# 四维与等级文本（抽查整块）
	#   ⚠️ 断言"信息存在"，**不是**"某个标签以 Lv 开头" —— 紧凑布局把称号/将衔/等级并进了
	#   同一个标签（"首义之帅 · 统领·1城 · Lv1 0/100"），按前缀断言会因排版调整而假失败。
	var has_lv := false
	var has_stat := false
	var lv_re := RegEx.new()
	lv_re.compile("Lv\\d+ ?\\d+/\\d+")
	for node: Node in _walk(box):
		if node is Label:
			var t := (node as Label).text
			if lv_re.search(t) != null: has_lv = true
			if t.begins_with("攻 "): has_stat = true
	_chk("显示等级/经验（Lv…）", has_lv)
	_chk("显示四维（攻 …）", has_stat)

	print("\n── 4. 立绘放大弹层 ──")
	var layer: Control = CmdModal.build(ui, {"close": func() -> void: pass})
	host.add_child(layer)
	_chk("弹层初始隐藏", not CmdModal.is_open(ui))
	CmdModal.open(ui, s, str((cmds[0] as Dictionary).get("id")))
	_chk("打开后可见", CmdModal.is_open(ui))
	var tr2: TextureRect = ui.cmd_modal_pic
	_chk("放大图纹理已加载", tr2.texture != null)
	_chk("放大图用于 360×480 展示", tr2.custom_minimum_size == Vector2(360, 480))
	var info: Label = ui.cmd_modal_info
	_chk("弹层信息含职衔与特质", info.text.contains("特质：") and info.text.contains("驻扎："), info.text.substr(0, 40))
	CmdModal.close(ui)
	_chk("关闭后隐藏", not CmdModal.is_open(ui))

	print("\n── 5. 关闭指挥官时应整块隐藏 ──")
	var off: Dictionary = s.duplicate(true)
	off["commandersEnabled"] = false
	CmdView.render(ui, off, [], cb)
	_chk("commandersEnabled=false → 面板隐藏", not (ui.cmd_panel as Control).visible)
	CmdView.render(ui, s, [], cb)
	_chk("恢复 true → 面板复现", (ui.cmd_panel as Control).visible)

	print("\n── 6. 0 耗动作口径（与服务端 ACTION_COST 对齐）──")
	_chk("调遣 appoint 计 0 行动点", M.cost({"type": "appoint"}) == 0, str(M.cost({"type": "appoint"})))
	_chk("技能点 skillup 计 0 行动点", M.cost({"type": "skillup"}) == 0, str(M.cost({"type": "skillup"})))
	_chk("扩张 expand 仍计 2 点", M.cost({"type": "expand"}) == 2)
	_chk("练兵 train 仍计 1 点", M.cost({"type": "train"}) == 1)
	_chk("调遣不占行动点（used 只算常规动作）",
		M.used([{"type": "appoint"}, {"type": "skillup"}, {"type": "train"}]) == 1)

	print("\n" + "=".repeat(56))
	print("将领界面验证：通过 %d / 失败 %d" % [n_pass, fails.size()])
	for f: String in fails:
		print("  ✗ " + f)
	quit(0 if fails.is_empty() else 1)


## 递归收集节点（用 get_children 遍历，避免依赖场景树布局）
func _walk(n: Node) -> Array[Node]:
	var out: Array[Node] = []
	var stack: Array[Node] = [n]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		out.append(cur)
		for c: Node in cur.get_children():
			stack.append(c)
	return out
