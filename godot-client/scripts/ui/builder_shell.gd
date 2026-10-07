## 三个「外壳」界面的构建（从 main.gd 抽出）：顶栏 / 联机大厅 / 选势力。
##
##   header(ui, cb)                  cb = { "back": Callable }
##   lobby(ui, cb, server_url)       cb = { "create": Callable, "join": Callable }
##   pick(ui)                        无回调 —— 卡片内容由 PickView 按 state 渲染
##
## 控件句柄一律写进 ui 字典（既有契约，各 view_*.gd 与 tests/ 都按这些键名取）。

const Kit := preload("res://scripts/ui/ui_kit.gd")
const LobbyView := preload("res://scripts/ui/view_lobby.gd")


## 顶栏：**左上角设置键** + 标题 + 房间/势力/连接/回合 四个状态标签 + 右端「返回主界面」
##
## 设置键**常驻**（开局后也在）—— 开局后右端那个「返回主界面」会隐藏（防误点弃局），
## 于是玩家在局内就没有任何退出入口了（用户反馈）。统一收进设置弹层解决。
static func header(ui: Dictionary, cb: Dictionary) -> Control:
	var p := Kit.make_panel("#3a342b", "#3a342b", 10)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 14)
	p.add_child(row)

	ui.settings_btn = Kit.make_btn_ghost("⚙ 设置", cb["settings"], "#f3ead6")
	row.add_child(ui.settings_btn)

	row.add_child(Kit.make_label("乱世五方 · Godot 客户端", Kit.FS_TITLE, true, "#f3ead6"))

	ui.room_lbl = Kit.make_label("房间：—", Kit.FS_BODY, false, "#f3ead6")
	row.add_child(ui.room_lbl)

	ui.fac_lbl = Kit.make_label("势力：未选", Kit.FS_BODY, false, "#f3ead6")
	row.add_child(ui.fac_lbl)

	ui.conn_lbl = Kit.make_label("未连接", Kit.FS_BODY, false, "#e8c9a0")
	row.add_child(ui.conn_lbl)

	ui.round_lbl = Kit.make_label("", Kit.FS_BODY, true, "#ffd76a")
	row.add_child(ui.round_lbl)

	# 客户端 ↔ 服务端 版号不一致时的短警示（完整说明放 tooltip）—— 只提示，不拦人
	ui.ver_lbl = Kit.make_label("", Kit.FS_CAPTION, true, Kit.WARN)
	ui.ver_lbl.visible = false
	row.add_child(ui.ver_lbl)

	# 右端：返回主界面（未开局时显示；已经打起来了就不给"一键退出"）
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(spacer)
	ui.back_btn = Kit.make_btn_ghost("← 返回主界面", cb["back"], "#f3ead6")
	row.add_child(ui.back_btn)

	return p


## 联机大厅：居中卡片（服务器地址已锁死为常量，玩家无需也不能改）
static func lobby(ui: Dictionary, cb: Dictionary, server_url: String) -> Control:
	var parts: Dictionary = LobbyView.build(server_url, cb["create"], cb["join"])
	ui.lobby = parts["root"]
	ui.name_edit = parts["name_edit"]
	ui.code_edit = parts["code_edit"]
	# 一改内容就清掉红框，避免"改完了还一直红着"
	(ui.code_edit as LineEdit).text_changed.connect(func(_t: String) -> void:
		Kit.set_field_error(ui.code_edit, false))
	return parts["root"]


## 局内设置弹层（全屏覆盖，默认隐藏；main 持句柄做显隐）。
##   cb = { "open": 无, "close": Callable, "back": Callable, "quit": Callable }
##
## ⚠️ 联机回合制**不能暂停** —— 打开设置只是浮层，其他玩家照常等待/行动。
##    所以文案不写"暂停"，退出类动作都要二次确认（点一次只"上膛"，与「清空」同一套）。
## 层级：继续游戏＝主行动（印章红，安全）；返回主界面 / 退出游戏＝幽灵（破坏性）。
static func settings(ui: Dictionary, cb: Dictionary) -> Control:
	var layer := Control.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.visible = false
	layer.mouse_filter = Control.MOUSE_FILTER_STOP   # 挡住下层，免得点穿到地图/行动台
	ui.settings_layer = layer

	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.45)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(center)

	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	card.custom_minimum_size = Vector2(340, 0)
	center.add_child(card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_3)
	card.add_child(v)

	v.add_child(Kit.make_title("设置", Kit.FS_DISPLAY))
	var rule := HBoxContainer.new()
	rule.alignment = BoxContainer.ALIGNMENT_CENTER
	var bar := ColorRect.new()
	bar.color = Color(Kit.BTN_PRIMARY)
	bar.custom_minimum_size = Vector2(48, 4)
	rule.add_child(bar)
	v.add_child(rule)

	ui.settings_info = Kit.make_center_hint("", Kit.FS_CAPTION, Kit.INK3)
	v.add_child(ui.settings_info)

	var g1 := Control.new()
	g1.custom_minimum_size = Vector2(0, Kit.SP_2)
	v.add_child(g1)

	# 返回主界面（已开局时会二次确认）
	ui.settings_back_btn = Kit.make_btn_ghost("返回主界面", cb["back"])
	ui.settings_back_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.settings_back_btn.custom_minimum_size = Vector2(0, 42)
	v.add_child(ui.settings_back_btn)

	# 退出游戏（已开局时会二次确认）
	ui.settings_quit_btn = Kit.make_btn_ghost("退出游戏", cb["quit"])
	ui.settings_quit_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.settings_quit_btn.custom_minimum_size = Vector2(0, 42)
	v.add_child(ui.settings_quit_btn)

	# 继续游戏（安全动作，放最下、给最重的色）
	var close: Button = Kit.make_cta_btn("继续游戏", cb["close"], Kit.BTN_PRIMARY)
	close.custom_minimum_size = Vector2(0, 42)
	v.add_child(close)
	return layer


## 选势力：标题 + 状态提示 + **邀请入口（右端）** + 五张卡（横向一排）+ 右对齐的「开始游戏」
##   cb = { "invite": Callable } —— 复制邀请链接；显隐由 main 按 state 控制（离线没有房间码）
static func pick(ui: Dictionary, cb: Dictionary) -> Control:
	var p := Kit.make_panel()
	ui.pick_panel = p
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_3)
	p.add_child(v)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_3)
	head.add_child(Kit.make_label("选择你要执掌的势力", Kit.FS_TITLE, true))
	ui.pick_hint = Kit.make_label("", Kit.FS_CAPTION, false, Kit.INK3)
	ui.pick_hint.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	head.add_child(ui.pick_hint)
	# 右端：邀请入口。**等待开局时最需要它**（这时才拉得到人）；
	#   用 ghost（描边）而非实心 —— 它是有用的辅助动作，但不该跟「开始游戏」抢注意力。
	var gap := Control.new()
	gap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(gap)
	ui.invite_btn = Kit.make_btn_ghost("复制邀请链接", cb["invite"])
	ui.invite_btn.visible = false
	head.add_child(ui.invite_btn)
	v.add_child(head)

	# 用 HBox + 每张卡 EXPAND_FILL —— GridContainer 的**列宽由各列内容决定**，
	# 结果五张卡宽窄不一（「取消选择」比「选择」宽，带精神/银票的又更宽）。
	var g := HBoxContainer.new()
	g.add_theme_constant_override("separation", Kit.SP_3)
	g.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.pick_grid = g
	v.add_child(g)

	# 开始按钮靠右（主行动按钮撑满整行太霸道，这里右对齐更稳）
	ui.host_row = HBoxContainer.new()
	ui.host_row.add_theme_constant_override("separation", Kit.SP_2)
	ui.host_row.alignment = BoxContainer.ALIGNMENT_END
	v.add_child(ui.host_row)
	return p


## 单人房的「怎么玩」选择弹层（点「开始游戏」且房内只有自己时弹出）。
##   cb = { "online": Callable, "offline": Callable, "cancel": Callable }
##
## 为什么要有这一步：**单人也能联网玩**。联网时许愿走服务端的 DeepSeek（智能裁决），
##   离线只有本地关键词规则（基础）。两者体验差别很大 —— 所以交给玩家自己选，不替他决定。
##   （曾经的实现是"单人房直接自动转单机"，那会在玩家不知情时把智能许愿降级成基础许愿。）
static func mode_choice(ui: Dictionary, cb: Dictionary) -> Control:
	var layer := Control.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.visible = false
	layer.mouse_filter = Control.MOUSE_FILTER_STOP   # 挡住下层
	ui.mode_layer = layer

	var mask := ColorRect.new()
	mask.color = Color(Kit.INK, 0.45)
	mask.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(mask)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(center)

	var card: PanelContainer = Kit.make_card(Kit.CARD, Kit.LINE_2, Kit.R_CARD, Kit.SP_6, Kit.SP_6)
	card.custom_minimum_size = Vector2(400, 0)
	center.add_child(card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", Kit.SP_4)   # **组间**间距（组内另算，见下）
	card.add_child(v)

	# 标题块：标题 + 印章横线 + 副题，组内紧凑
	var head := VBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_2)
	head.add_child(Kit.make_title("检测到房间里只有你一个人", Kit.FS_DISPLAY))
	var rule := HBoxContainer.new()
	rule.alignment = BoxContainer.ALIGNMENT_CENTER
	var bar := ColorRect.new()
	bar.color = Color(Kit.BTN_PRIMARY)
	bar.custom_minimum_size = Vector2(48, 4)
	rule.add_child(bar)
	head.add_child(rule)
	head.add_child(Kit.make_center_hint("接下来怎么走？", Kit.FS_BODY, Kit.INK2))
	v.add_child(head)

	# 三个选项。每组 = 「按钮 + 紧贴其下的说明」——
	#   说明必须**明显归属于上方按钮**，所以组内 4px、组间靠外层 16px 拉开。
	#   （早先全用同一档 12px，结果"留在房间…"看着像在描述下一个按钮。）
	#   ① 继续等待（幽灵）：留在房间等朋友 —— 既不开局，也不断开
	var wait_btn: Button = Kit.make_btn_ghost("继续等待", cb["wait"])
	wait_btn.custom_minimum_size = Vector2(0, 40)
	v.add_child(_option(wait_btn, "留在房间，等朋友进来"))

	#   ② 离线模式（次要）：本地引擎 + 关键词规则
	var off_btn: Button = Kit.make_btn("离线模式", cb["offline"], Kit.BTN_BG, Kit.FS_TITLE, 28, 8, 1)
	off_btn.custom_minimum_size = Vector2(0, 42)
	v.add_child(_option(off_btn, "本地引擎，许愿用内置关键词规则（基础许愿）"))

	#   ③ 联网模式（主行动，按惯例放最下）：单人 + 4 AI，许愿走服务端 DeepSeek
	var on_btn: Button = Kit.make_cta_btn("联网模式", cb["online"], Kit.BTN_PRIMARY)
	on_btn.custom_minimum_size = Vector2(0, 44)
	v.add_child(_option(on_btn, "许愿走「天道」—— 由 AI 读懂愿望本意（智能许愿）"))
	return layer


## 选项组：按钮 + 紧贴其下的一行说明（组内 4px；与相邻组的距离由外层 separation 决定）
static func _option(btn: Button, hint: String) -> VBoxContainer:
	var g := VBoxContainer.new()
	g.add_theme_constant_override("separation", Kit.SP_1)
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	g.add_child(btn)
	g.add_child(Kit.make_center_hint(hint, Kit.FS_CAPTION, Kit.INK3))
	return g
