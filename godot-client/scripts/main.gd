extends Control
## 乱世五方 · Godot 客户端壳
##
## 职责边界（很重要）：
##   本客户端**不含任何规则逻辑**。所有结算都在同学的 Node 服务端 engine.js 里做，
##   服务端每回合广播一份全量状态快照（t:"state"），本端只做「解析 → 重画界面 → 发意图」。
##   这是这套架构最大的好处：客户端天然无状态，不需要 diff、预测、回滚。
##
## 界面全部用代码构建，.tscn 里只有一个 Control 根节点 —— 便于阅读、修改与 diff。

const Kit := preload("res://scripts/ui/ui_kit.gd")
const MapView := preload("res://scripts/ui/view_map.gd")
const FactionView := preload("res://scripts/ui/view_factions.gd")
const WishView := preload("res://scripts/ui/view_wish.gd")
const WishGuard := preload("res://scripts/ui/wish_guard.gd")
const WishScript := preload("res://scripts/rules/wish.gd")
const LogView := preload("res://scripts/ui/view_log.gd")
const ReportView := preload("res://scripts/ui/view_report.gd")
const MandateView := preload("res://scripts/ui/view_mandate.gd")
const LogModal := preload("res://scripts/ui/log_modal.gd")
const CmdView := preload("res://scripts/ui/view_commanders.gd")
const CmdModal := preload("res://scripts/ui/cmd_modal.gd")
const RelView := preload("res://scripts/ui/view_rel.gd")
const LobbyView := preload("res://scripts/ui/view_lobby.gd")
const PickView := preload("res://scripts/ui/view_pick.gd")
const ActionsView := preload("res://scripts/ui/view_actions.gd")
const GameBuild := preload("res://scripts/ui/builder_game.gd")
const ShellBuild := preload("res://scripts/ui/builder_shell.gd")
const ScreenUtil := preload("res://scripts/ui/screen_util.gd")
const M := preload("res://scripts/ui/game_model.gd")
const NetClient := preload("res://scripts/net_client.gd")
const OfflineSession := preload("res://scripts/offline_session.gd")
const VersionCheck := preload("res://scripts/version_check.gd")

const FNAME := Kit.FNAME

const PAPER := Kit.PAPER
## 官方联机服务器地址 —— **已锁定，玩家无需也无法修改**；要换服只改这一处。
##   本机联调时临时改成 ws://127.0.0.1:3000；旧域名 wss://triple-rivals.app.workbuddy.host/ 已弃用。
const SERVER_URL: String = "ws://39.105.223.8:3000/"
## 窄屏阈值与拉伸策略见 ui/screen_util.gd（main 与 start_menu 共用同一份判定）
## 主菜单场景（顶栏「← 返回主界面」用）
const MENU_SCENE: String = "res://scenes/start_menu.tscn"

var net: Node
var _pending: String = ""        # 待兑现的联机动作："" / "create" / "join"
var _pending_code: String = ""   # "join" 时暂存的房间码
var state: Dictionary = {}
var my_acts: Array = []
var last_elim_sig := ""
var _narrow: bool = false        # 当前是否窄屏布局
var _map_scale: float = 1.0      # 地图等比缩放系数（按可用版面算，见 _refit_map）
var _clear_armed: bool = false   # 「清空」二次确认：第一次点只"上膛"
var _back_armed: bool = false    # 设置里「返回主界面」的二次确认
var _quit_armed: bool = false    # 设置里「退出游戏」的二次确认
var _ver_checked: bool = false               # 客户端↔服务端版号只比对一次（进房拿到 serverVersion 后）

var ui := {}


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	# 窄屏判定与拉伸策略都要在建界面**之前**做 —— 按钮的触控热区是在样式生成时读 TOUCH_BIG 的
	_narrow = ScreenUtil.is_narrow(get_window())
	ScreenUtil.apply_stretch(get_window(), _narrow)
	Kit.Tok.TOUCH_BIG = _narrow
	get_window().size_changed.connect(_on_viewport_resized)
	# 联机 → 连同学的 Node 权威服务端；离线 → 用本地 GDScript 规则引擎。
	#   两者实现完全相同的信号与方法契约，所以本文件其余部分一行都不用改 ——
	#   这正是"权威服务器 + 无状态客户端"架构的直接收益。
	net = _make_session(Session.is_offline())
	_build_ui()
	_apply_visibility()
	# 离线模式没有"建房/加入房间"这一步 —— 直接开一局本地对局并进选势力。
	#   否则玩家在单机模式下会看到联机大厅（房间码 / 服务器地址），这是行为缺陷。
	if Session.is_offline():
		net.create_room(_player_name())


## 创建并装配一个会话（联机 NetClient / 离线 OfflineSession）。
## 两者信号与方法契约完全相同，因此**装配只写这一处** ——
## 「联机房里只有自己一人 → 转单机」也要经这里换实例。
func _make_session(offline: bool) -> Node:
	var s: Node = OfflineSession.new() if offline else NetClient.new()
	s.name = "NetClient"
	add_child(s)
	s.connected_ok.connect(_on_connected)
	s.disconnected.connect(_on_disconnected)
	s.server_error.connect(_on_server_error)
	s.created.connect(_on_room)
	s.joined.connect(_on_room)
	s.state_received.connect(_on_state)
	return s


# ─────────────────────────────────────────────
# 界面构建
# ─────────────────────────────────────────────
func _build_ui() -> void:
	var root_bg := ColorRect.new()
	root_bg.color = Color(PAPER)
	root_bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root_bg)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 12)
	margin.add_theme_constant_override("margin_bottom", 12)
	add_child(margin)

	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 10)
	margin.add_child(col)

	col.add_child(_build_header())
	# 大厅：包一层会撑满剩余空间的 CenterContainer —— 卡片便落在整页正中，
	# 而不是贴在左上角（原先通栏贴左，观感差）。对局开始后随大厅一起隐藏。
	var lobby_center := CenterContainer.new()
	lobby_center.size_flags_vertical = Control.SIZE_EXPAND_FILL
	lobby_center.add_child(_build_lobby())
	ui.lobby_box = lobby_center
	col.add_child(lobby_center)
	# 选势力同样居中（内容是一横排卡片，靠顶会显得头重脚轻）
	var pick_center := CenterContainer.new()
	pick_center.size_flags_vertical = Control.SIZE_EXPAND_FILL
	pick_center.add_child(_build_pick())
	ui.pick_box = pick_center
	col.add_child(pick_center)
	col.add_child(_build_game())

	# 设置弹层：全屏覆盖，挂在最后（盖住一切），默认隐藏
	#   —— 开局后顶栏的「返回主界面」会隐藏，局内的退出入口统一收在这里（左上角 ⚙）
	add_child(_build_settings())
	# 单人房的「怎么玩」选择弹层（点「开始游戏」且房内只有自己时弹出）
	add_child(_build_mode_choice())
	# 狂悖愿望的二次确认弹层（提交前预检命中时弹出，防止手快打错字被灭国）
	add_child(WishGuard.build(ui, {"cancel": _cancel_abusive_wish, "confirm": _confirm_abusive_wish}))
	# 战报放大弹层（右栏「放大」按钮打开）
	add_child(LogModal.build(ui, {"close": _close_log_modal}))
	# 将领立绘放大弹层（点将领卡上的头像打开）
	add_child(CmdModal.build(ui, {"close": _close_cmd_pic}))


## 顶栏 / 联机大厅 / 选势力 —— 实现见 ui/builder_shell.gd
func _build_header() -> Control:
	return ShellBuild.header(ui, {"back": _do_back_to_menu, "settings": _open_settings})


func _build_lobby() -> Control:
	return ShellBuild.lobby(ui, {"create": _do_create, "join": _do_join}, SERVER_URL)


func _build_pick() -> Control:
	return ShellBuild.pick(ui, {"invite": _do_copy_invite})
func _build_game() -> Control:
	return GameBuild.build(ui, {
		"narrow": _narrow,
		"on_map_resized": _on_map_resized,
		"submit": _do_submit,
		"clear": _do_clear,
		"wish": _do_wish,
		"toggle_wish": _toggle_wish,
		"again": _do_again,
		# 战报「放大」：铺成全屏弹层（右栏 340px 看不全长句）
		"log_zoom": _open_log_modal,
		# 将领立绘：点将领卡上的头像开大图（卡片上只有 96×128，看不清立绘）
		"open_pic": _open_cmd_pic,
	})


func _build_mode_choice() -> Control:
	return ShellBuild.mode_choice(ui, {
		"wait": _keep_waiting,
		"offline": _choose_offline,
		"online": _choose_online,
	})
## 局内设置弹层（左上角 ⚙ 打开）—— 构建见 ui/builder_shell.gd 的 settings()
func _build_settings() -> Control:
	return ShellBuild.settings(ui, {
		"close": _close_settings,
		"back": _do_back_armed,
		"quit": _do_quit_armed,
	})


func _open_settings() -> void:
	ui.settings_layer.visible = true
	ui.settings_info.text = "%s　·　房间 %s\n客户端 v%s　·　服务端 v%s" % [
		Session.mode_text(), Kit.to_str(state.get("roomId", "—")),
		VersionCheck.current_version_static(), Kit.to_str(state.get("serverVersion", "—"))]


func _close_settings() -> void:
	ui.settings_layer.visible = false
	_reset_settings_btns()


func _reset_settings_btns() -> void:
	_back_armed = false
	_quit_armed = false
	if ui.has("settings_back_btn"):
		ui.settings_back_btn.text = "返回主界面"
		ui.settings_quit_btn.text = "退出游戏"


## 设置里的「返回主界面」：**已在局中要二次确认**（点一次只"上膛"，与「清空」同一套）——
##   它紧挨着「继续游戏」，误点一次就丢掉整局。
func _do_back_armed() -> void:
	if _back_armed or not bool(state.get("started", false)):
		_do_back_to_menu()
		return
	_back_armed = true
	ui.settings_back_btn.text = "再点一次确认返回"
	get_tree().create_timer(3.0).timeout.connect(func() -> void:
		_back_armed = false
		if is_instance_valid(ui.get("settings_back_btn")):
			ui.settings_back_btn.text = "返回主界面")


## 设置里的「退出游戏」：同样二次确认（局中误点 = 直接退出整个程序）
func _do_quit_armed() -> void:
	if _quit_armed or not bool(state.get("started", false)):
		get_tree().quit()
		return
	_quit_armed = true
	ui.settings_quit_btn.text = "再点一次确认退出"
	get_tree().create_timer(3.0).timeout.connect(func() -> void:
		_quit_armed = false
		if is_instance_valid(ui.get("settings_quit_btn")):
			ui.settings_quit_btn.text = "退出游戏")


## ESC 开 / 关设置。⚠️ 回合制**不暂停** —— 联机时其他玩家照常在等你，浮层只是浮层。
func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo
			and event.keycode == KEY_ESCAPE):
		return
	# 狂悖确认弹层在最上层：ESC = 「再想想」（不提交，保留输入）
	if WishGuard.is_open(ui):
		_cancel_abusive_wish()
		return
	# 战报放大弹层：ESC 只该关它，不该顺手把设置也开了
	if LogModal.is_open(ui):
		_close_log_modal()
		return
	# 将领立绘弹层：同上
	if CmdModal.is_open(ui):
		_close_cmd_pic()
		return
	# 模式选择弹层：ESC 只该关它，不该顺手把设置也开了
	if ui.has("mode_layer") and ui.mode_layer.visible:
		_keep_waiting()
		return
	if ui.has("settings_layer"):
		if ui.settings_layer.visible:
			_close_settings()
		else:
			_open_settings()


func _do_back_to_menu() -> void:
	if net != null and is_instance_valid(net):
		net.close()
	get_tree().change_scene_to_file(MENU_SCENE)


func _toggle_wish() -> void:
	var body: Control = ui.wish_body
	body.visible = not body.visible
	ui.wish_toggle.text = "收起" if body.visible else "展开"


## 按地图容器的可用尺寸算缩放系数；返回 true 表示系数变了（需要重绘地图）。
func _refit_map() -> bool:
	var hold: Control = ui.get("map_hold")
	if hold == null or not is_instance_valid(hold):
		return false
	var avail: Vector2 = hold.size
	if avail.x < 8.0 or avail.y < 8.0:
		return false
	var s: float = minf(avail.x / MapView.DESIGN.x, avail.y / MapView.DESIGN.y)
	var ns: float = clampf(s, 0.55, 3.0)
	if absf(ns - _map_scale) < 0.01:
		return false
	_map_scale = ns
	return true


func _on_map_resized() -> void:
	if _refit_map() and not state.is_empty():
		MapView.render(ui, state, _map_scale)


## 窄屏判定 / 拉伸策略已移到 ui/screen_util.gd —— 开始界面也要用同一份（两个独立场景）


func _on_viewport_resized() -> void:
	var n: bool = ScreenUtil.is_narrow(get_window())
	if n == _narrow:
		return
	_narrow = n
	ScreenUtil.apply_stretch(get_window(), n)
	Kit.Tok.TOUCH_BIG = n
	_rebuild_ui()


## 拉伸策略见 ui/screen_util.gd：
##   桌面 = canvas_items + keep（等比放大，**全屏时字跟着变大**）；
##   窄屏 = 切 EXPAND（否则 keep 会把 1440×900 整块缩小加黑边、永不重排）。
## ⚠️ 历史误判：2026-10-03 曾为"治糊"把 stretch 关掉（1:1 像素），真实代价是
##   字永不放大、高分辨率全屏时小到伤眼。2026-10-04 已纠正 —— 别退回去。


## 跨断点时整棵重建界面。安全性来自架构本身：界面全部由代码构建、
##   所有状态都在 main.state / my_acts 里，不依赖控件自己的成员 —— 重建不丢数据。
func _rebuild_ui() -> void:
	for c: Node in get_children():
		remove_child(c)
		c.queue_free()
	ui = {}
	_build_ui()
	_apply_visibility()
	if not state.is_empty():
		render()


# ─────────────────────────────────────────────
# 网络事件
# ─────────────────────────────────────────────
func _player_name() -> String:
	var n: String = ui.name_edit.text.strip_edges()
	return n if n != "" else "玩家"


## 未连接则先自动连接、连上后自动兑现 —— 玩家只需输房间码即可入局
func _ensure_connected(action: String, code: String = "") -> void:
	if net.is_open():
		if action == "join":
			net.join_room(code, _player_name())
		else:
			net.create_room(_player_name())
		return
	_pending = action
	_pending_code = code
	ui.conn_lbl.text = "正在连接服务器…"
	net.connect_to_server(SERVER_URL)


func _do_create() -> void:
	_ensure_connected("create")


func _do_join() -> void:
	var code: String = ui.code_edit.text.strip_edges()
	if code == "":
		Kit.set_field_error(ui.code_edit, true)
		ui.conn_lbl.text = "请输入房间码"
		return
	Kit.set_field_error(ui.code_edit, false)
	_ensure_connected("join", code)


func _on_connected() -> void:
	if not Session.is_offline():
		ui.conn_lbl.text = "已连接"
	_refresh_conn_lbl()
	# 兑现排队中的动作（玩家点了「加入/创建」时还没连上）
	if _pending == "":
		return
	var action: String = _pending
	var code: String = _pending_code
	_pending = ""
	_pending_code = ""
	if action == "join":
		net.join_room(code, _player_name())
	else:
		net.create_room(_player_name())


func _on_disconnected(reason: String) -> void:
	ui.conn_lbl.text = "断开：%s" % reason
	state = {}
	_apply_visibility()


func _on_server_error(text: String) -> void:
	ui.conn_lbl.text = "服务端：%s" % text


func _on_room(room_id: String, _player_id: String) -> void:
	ui.room_lbl.text = "房间：%s" % room_id
	ui.code_edit.text = room_id


func _on_state(s: Dictionary) -> void:
	state = s
	if not _ver_checked:
		_ver_checked = true
		_check_server_version(s)
	render()


## 客户端 ↔ 服务端 版号比对（服务端版本随 state 下发，故进房后才能做，只做一次）。
##   **不拦人** —— 顶栏给个短警示即可；真正的更新由启动时的自动更新负责。
func _check_server_version(s: Dictionary) -> void:
	var res: Dictionary = VersionCheck.check_server(
		Kit.to_str(s.get("serverVersion")), s.get("protocol"))
	var text: String = str(res.get("text", ""))
	ui.ver_lbl.visible = text != ""
	if text != "":
		ui.ver_lbl.text = "⚠ 协议不匹配" if str(res.get("level", "")) == "error" else "⚠ 版本不一致"
		ui.ver_lbl.tooltip_text = text


## 邀请链接：指向**网页版** —— 朋友点开就用浏览器加入，**无需下载客户端**。
##   格式与网页版 `showInvite()` 生成的**完全一致**：`<http 地址>/?room=<房间码>`。
##   （桌面版玩家点这个链接进的是网页版，但两端协议一致，照样同桌。）
func _invite_url() -> String:
	var room: String = Kit.to_str(state.get("roomId"))
	var web: String = SERVER_URL.trim_suffix("/").replace("ws://", "http://").replace("wss://", "https://")
	return "%s/?room=%s" % [web, room]


## 邀请入口显隐：只有**联机开房且未开局**时才有意义
##   —— 离线模式 roomId 是 `LOCAL`，没有可邀请的房间。
func _refresh_invite() -> void:
	var btn: Button = ui.get("invite_btn") as Button
	if btn == null:
		return
	var room: String = Kit.to_str(state.get("roomId"))
	var online: bool = room != "" and room != "LOCAL" and not bool(state.get("started", false))
	btn.visible = online
	if online:
		btn.text = "复制邀请链接"
		btn.tooltip_text = "发给朋友，他点开就用浏览器加入，无需下载客户端\n%s" % _invite_url()


## 复制邀请链接，并给按钮一次「已复制」回执（1.6 秒后还原）
func _do_copy_invite() -> void:
	var btn: Button = ui.get("invite_btn") as Button
	if btn == null or not btn.visible:
		return
	DisplayServer.clipboard_set(_invite_url())
	btn.text = "✓ 已复制"
	btn.disabled = true
	await get_tree().create_timer(1.6).timeout
	# 这 1.6 秒里可能发生窄屏重排（界面重建）→ 旧按钮已释放，必须确认它还是当前那个再写
	if is_instance_valid(btn) and ui.get("invite_btn") == btn:
		btn.disabled = false
		btn.text = "复制邀请链接"


# ─────────────────────────────────────────────
# 渲染
# ─────────────────────────────────────────────
func _apply_visibility() -> void:
	var has_room := str(state.get("roomId", "")) != ""
	var started: bool = state.get("started", false) == true and str(state.get("status", "")) != "LOBBY"
	# 离线模式没有"房间"这一步：直接进选势力。
	#   （修的就是「单机模式还是会进那个房间界面」——离线永远拿不到 roomId。）
	var picking: bool = has_room or Session.is_offline()
	ui.lobby.visible = not picking
	ui.lobby_box.visible = not picking
	ui.pick_panel.visible = picking and not started
	ui.pick_box.visible = picking and not started
	ui.game_root.visible = started
	# 已开局就不给"一键退出"（避免误点丢掉整局）
	ui.back_btn.visible = not started


func render() -> void:
	ui.room_lbl.text = "房间：%s" % Kit.to_str(state.get("roomId", "—"))
	var my := Kit.to_str(state.get("yourFaction"))
	ui.fac_lbl.text = "势力：%s" % (FNAME.get(my, "未选") if my != "" else "未选")
	ui.round_lbl.text = "" if not state.get("started", false) else "第 %d 回合" % Kit.to_int(state.get("round"))
	_refresh_conn_lbl()
	_refresh_invite()

	_apply_visibility()

	if not ui.game_root.visible:
		_render_pick()
		return

	render_map()
	render_factions()
	render_actions()
	render_wish()
	render_log()
	# 回合战报条（地图下方）：引擎提炼的摘要，与右栏全量日志互补
	render_report()
	# 天道天命：钉在信息栏顶部（数据早就随快照下发，原先 UI 完全没显示）
	MandateView.render(ui, state)
	# 五方好感度矩阵：网页版一直有，Godot 端此前只在规则层用 rel、没画出来
	RelView.render(ui, state)
	# 麾下将领（指挥官系统）：立绘 + 等级/四维/特质/驻扎 + 调遣与技能点分配（均为 0 耗动作）
	render_commanders()
	# 战报弹层开着时同步刷新 —— 否则它会停在打开那一刻的内容
	if LogModal.is_open(ui):
		LogModal.refresh(ui, state)

	var over: bool = str(state.get("status", "")) == "OVER"
	ui.win_lbl.visible = over
	# 再来一局：只有房主能发起（与网页版 index.html 的 state.isHost 判断一致）
	var is_host: bool = state.get("isHost", false) == true
	ui.again_row.visible = over and is_host
	if over:
		var w := Kit.to_str(state.get("winner"))
		ui.win_lbl.text = "★ %s 胜利！（%s）" % [FNAME.get(w, w), Kit.to_str(state.get("winReason"))]
	else:
		# 新一局开始：把按钮恢复可点（上一局点过会置灰）
		ui.again_btn.disabled = false
		ui.again_btn.text = "再来一局"


func _render_pick() -> void:
	PickView.render(ui, state,
		func(f: String) -> void: net.pick_faction(f),
		func(f: String) -> void: net.unpick_faction(f),
		func() -> void: _on_start_pressed(),
		func(lv: String) -> void: _on_ai_level(lv))
	var my: String = Kit.to_str(state.get("yourFaction"))
	var hint: String = "点卡片选择 · 其余四方由 AI 托管" if my == "" \
		else "已选：%s · 点其它卡片可切换" % Kit.to_str(FNAME.get(my, my))
	if not Session.is_offline() and _human_count() <= 1:
		hint += "　｜　房内仅你一人 —— 开始时可选「联网模式（智能许愿）」或「离线模式」"
	ui.pick_hint.text = hint


## 房主点「对手强度」三档。服务端会校验权限与开局状态
##   （非房主 / 已开局都回 error 文本，走 server_error 信号显示），成功后广播新快照。
func _on_ai_level(level: String) -> void:
	net.set_ai_level(level)


## 点「开始游戏」。
##   · 离线模式 → 直接开局（本来就只有一个玩法）
##   · 联网且房内 ≥2 人 → 直接开局
##   · 联网且房内只有自己 → **弹层让玩家自己选**「联网模式（智能许愿）」还是「离线模式（基础许愿）」
##     （早期版本在这里"自动转单机"，会在玩家不知情的情况下把智能许愿降级成基础许愿。）
## 人数依据服务端下发的 `humans`，**不是**数 humanName ——
##   别人进了房但还没选势力时 humanName 全空，数出来会误判成"就我一个"。
func _on_start_pressed() -> void:
	if not Session.is_offline() and _human_count() <= 1:
		ui.mode_layer.visible = true
		return
	net.start_game()


## 弹层选「联网模式」：保持连接，单人 + 4 AI，许愿走服务端 DeepSeek
func _choose_online() -> void:
	ui.mode_layer.visible = false
	net.start_game()


## 弹层选「离线模式」：断开连接换本地引擎（许愿退回关键词规则）
func _choose_offline() -> void:
	ui.mode_layer.visible = false
	_switch_to_solo()


## 「继续等待」：只关弹层 —— 房间、连接、已选势力全都不动，留在原地等人
func _keep_waiting() -> void:
	ui.mode_layer.visible = false


## 房间内人类玩家数（含自己）。服务端若未下发 `humans`（老版本），退化为"已被人类选走的势力数"。
func _human_count() -> int:
	if state.has("humans"):
		return Kit.to_int(state.get("humans"))
	var n := 0
	var fcs: Dictionary = state.get("factions", {}) as Dictionary
	for k in Kit.FKEYS:
		if Kit.to_str((fcs.get(k, {}) as Dictionary).get("humanName")) != "":
			n += 1
	return n


## 顶栏模式标签 —— 三者真正的区别在于**许愿走哪条路**：
##   离线         → 单人模式（基础许愿）   本地关键词规则
##   联网·仅自己  → 单人模式（智能许愿）   服务端 DeepSeek 裁决
##   联网·多人    → 联机对局（N 人）
func _refresh_conn_lbl() -> void:
	if Session.is_offline():
		ui.conn_lbl.text = "单人模式（基础许愿）"
		return
	if state.is_empty():
		return
	var n: int = _human_count()
	ui.conn_lbl.text = "单人模式（智能许愿）" if n <= 1 else "联机对局（%d 人）" % n


## 联机 → 单机（玩家在弹层里选了「离线模式」）：
## 断开连接（服务端见房间无人即自动回收，无需新增协议）→ 换本地引擎重开一局 →
## 沿用刚选的势力 → 直接开局（他本来就是点的「开始游戏」）。
func _switch_to_solo() -> void:
	var keep: String = Kit.to_str(state.get("yourFaction"))
	var old: Node = net
	net = null
	old.close()                       # NetClient.close() 不发 disconnected，无需额外屏蔽
	remove_child(old)
	old.queue_free()
	Session.set_offline()
	state = {}
	net = _make_session(true)
	net.create_room(_player_name())   # 离线是同步的：当场 emit created + 首帧快照
	if keep != "":
		net.pick_faction(keep)
	net.start_game()


## 地图卡片的"占据"文字（实现已移到 ui_kit，此处保留名字以便调用点不变）
func _owner_text(owner: String) -> String:
	return Kit.faction_name(owner)


## 地图渲染 —— 实现见 ui/view_map.gd（只读 state，无回调）
func render_map() -> void:
	_refit_map()
	MapView.render(ui, state, _map_scale)


func render_factions() -> void:
	FactionView.render(ui, state)


func _my_faction() -> String:
	return M.my_faction(state)


func _my_fc() -> Dictionary:
	return M.my_fc(state)


func _my_ap() -> int:
	return M.my_ap(state)


func _cost(a: Dictionary) -> int:
	return M.cost(a)


## 本回合已排行动的行动点合计
func _used() -> int:
	return M.used(my_acts)


## 行动台渲染 —— 实现见 ui/view_actions.gd（纯 UI；增删行动仍回调本类）
func render_actions() -> void:
	ActionsView.render(ui, state, my_acts, {
		"add": func(a: Dictionary) -> void: _add_act(a),
		"remove": func(i: int) -> void: _remove_act(i),
	})


func _add_act(a: Dictionary) -> void:
	var ap := _my_ap()
	if _used() + _cost(a) > ap:
		ui.hint_lbl.text = "行动点不够：上限 %d 点，已用 %d 点" % [ap, _used()]
		return
	my_acts.append(a)
	render_actions()
	render_commanders()      # 将领面板与行动台共用 my_acts：只刷一边会让"本回合已调遣"慢一拍


func _remove_act(idx: int) -> void:
	if idx >= 0 and idx < my_acts.size():
		my_acts.remove_at(idx)
	render_actions()
	render_commanders()


func _do_submit() -> void:
	net.submit_actions(my_acts)
	my_acts = []


## 清空本回合行动 —— **破坏性动作要二次确认**（第一次点只"上膛"，3 秒内再点才真清）
##   理由：它紧挨着「提交」，误点一次就把整回合排的行动全丢了。
func _do_clear() -> void:
	if not _clear_armed and not my_acts.is_empty():
		_clear_armed = true
		ui.hint_lbl.text = "再点一次「清空」确认（3 秒内）"
		get_tree().create_timer(3.0).timeout.connect(func() -> void:
			_clear_armed = false
			if is_instance_valid(ui.get("hint_lbl")):
				ui.hint_lbl.text = "")
		return
	_clear_armed = false
	my_acts = []
	render_actions()


## 再来一局：发 {t:"again"} → 服务端重置本房间并广播新一局；
## 离线模式则由 OfflineSession.request_again() 直接用同一势力重开。
## 按钮先置灰防连点，4 秒后恢复（与网页版 index.html 的行为一致）。
func _do_again() -> void:
	ui.again_btn.disabled = true
	ui.again_btn.text = "正在重开…"
	net.request_again()
	await get_tree().create_timer(4.0).timeout
	if is_instance_valid(ui.again_btn):
		ui.again_btn.disabled = false
		ui.again_btn.text = "再来一局"


func render_wish() -> void:
	WishView.render(ui, state)


## 待确认的愿望（预检命中后暂存，等玩家在弹层里表态）
var _pending_wish: String = ""


func _do_wish() -> void:
	var txt: String = ui.wish_edit.text.strip_edges()
	if txt == "":
		ui.conn_lbl.text = "请写下你的愿望"
		return
	if txt.length() > GameBuild.WISH_MAX:
		ui.conn_lbl.text = "愿望超过 %d 字，请删减后再许" % GameBuild.WISH_MAX
		return
	# 狂悖预检：先问一句，别让玩家手快打错字就当场灭国。
	#   预检只是提醒 —— 最终判定仍在服务端（联机）/ wish.resolve()（离线）。
	if WishScript.is_abusive(txt):
		_pending_wish = txt
		WishGuard.show_for(ui, txt)
		return
	net.send_wish(txt)


## 弹层选「执意许愿」：真的提交（后果自负）
func _confirm_abusive_wish() -> void:
	WishGuard.close(ui)
	var t: String = _pending_wish
	_pending_wish = ""
	if t != "":
		net.send_wish(t)


## 弹层选「再想想」/ 按 ESC：不提交，**输入框内容原样保留**，玩家可改完再许
func _cancel_abusive_wish() -> void:
	WishGuard.close(ui)
	_pending_wish = ""
	ui.conn_lbl.text = "已保留心愿，可修改后再许"


## 战报渲染 —— 实现见 ui/view_log.gd
func render_log() -> void:
	LogView.render(ui, state)


## 回合战报条渲染 —— 实现见 ui/view_report.gd
##   数据是引擎 buildReport 的产物（快照 `report` 字段），不是本地从 log 里猜的。
##   缺字段 / 空数组时 view_report 会把整条隐藏，所以旧服务端与离线模式都不会出空框。
func render_report() -> void:
	ReportView.render(ui, state)


## 麾下将领渲染 —— 实现见 ui/view_commanders.gd
func render_commanders() -> void:
	CmdView.render(ui, state, my_acts, {
		"add": func(a: Dictionary) -> void: _add_act(a),
		"remove": func(i: int) -> void: _remove_act(i),
		"open_pic": _open_cmd_pic,
	})


## 战报「放大」：铺成整屏弹层（右栏 340px 看不全长句，如天命垂示与多因素结算）
func _open_log_modal() -> void:
	LogModal.open(ui, state)


func _close_log_modal() -> void:
	LogModal.close(ui)


## 将领立绘放大（点将领卡上的头像）—— 相机位只有 96×128，看不清写实厚涂的立绘
func _open_cmd_pic(cmd_id: String) -> void:
	CmdModal.open(ui, state, cmd_id)


func _close_cmd_pic() -> void:
	CmdModal.close(ui)
