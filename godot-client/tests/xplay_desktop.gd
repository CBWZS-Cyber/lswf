extends SceneTree
## 跨端联机验证（桌面端 / Godot）
##
## 验证目标：Godot 桌面客户端能否加入 **JS 网页端** 创建的房间，并正常收到状态同步。
## 背景：两端共用同一个 WebSocket 服务端，协议都是 {t:"create"/"join"/"pick"/...}，
##       本测试用来确认"协议一致"真的能落到"实际能联机"。
##
## 运行（先让网页端建房并把房间号写进文件）：
##   XPLAY_ROOM=<房间号> godot --headless --path . --script tests/xplay_desktop.gd
## 退出码：0 = 通过

const NetScript := preload("res://scripts/net_client.gd")
const SERVER := "ws://39.105.223.8:3000"

var net: Node = null
var my_faction := "bandit"
var got_state := 0
var joined_room := ""
var connect_failed := false


func _initialize() -> void:
	var room := OS.get_environment("XPLAY_ROOM")
	if room == "":
		print("✗ 未设置环境变量 XPLAY_ROOM（应先让网页端建房并导出房间号）")
		quit(2)
		return

	net = NetScript.new()
	root.add_child(net)
	net.connected_ok.connect(_on_connected)
	net.disconnected.connect(_on_disconnected)
	net.server_error.connect(_on_server_error)
	net.joined.connect(_on_joined)
	net.state_received.connect(_on_state)

	print("[桌面端] 连接 %s" % SERVER)
	net.connect_to_server(SERVER)

	# 延迟一帧再装收尾定时器 —— _initialize() 阶段场景树尚未就绪，
	# 直接 root.add_child(Timer) 会报 "Timer was not added to the SceneTree"。
	call_deferred("_arm_timer")


func _arm_timer() -> void:
	var t := Timer.new()
	t.wait_time = 16.0
	t.one_shot = true
	t.timeout.connect(_finish)
	root.add_child(t)
	t.start()
	print("[桌面端] 收尾定时器已就绪（16 秒后判定）")


func _on_connected() -> void:
	var room := OS.get_environment("XPLAY_ROOM")
	print("[桌面端] 已连接，申请加入房间 %s" % room)
	net.join_room(room, "桌面玩家")


func _on_disconnected(reason: String) -> void:
	print("[桌面端] 连接断开：%s" % reason)


func _on_server_error(text: String) -> void:
	connect_failed = true
	print("[桌面端] 服务端错误：%s" % text)


func _on_joined(room_id: String, player_id: String) -> void:
	joined_room = room_id
	print("[桌面端] 加入成功 room=%s playerId=%s" % [room_id, player_id])
	net.pick_faction(my_faction)
	print("[桌面端] 已选势力：%s" % my_faction)


func _on_state(s: Dictionary) -> void:
	got_state += 1
	var fcs: Dictionary = s.get("factions", {})
	var humans: Array = []
	for k in fcs.keys():
		var fc: Dictionary = fcs[k]
		if str(fc.get("controller", "")) == "human":
			humans.append(k)
	var sites: Array = s.get("sites", [])
	print("[桌面端] state #%d | 回合=%s | yourFaction=%s | 人类势力=[%s] | sites=%d" % [
		got_state, str(s.get("round")), str(s.get("yourFaction")), ",".join(humans), sites.size()])


func _finish() -> void:
	print("")
	print("──────── 结果 ────────")
	print("  是否加入房间 : %s" % ("是 → " + joined_room if joined_room != "" else "否"))
	print("  收到 state 次数 : %d" % got_state)
	var ok_join: bool = joined_room != ""
	var ok_state: bool = got_state > 0
	if ok_join and ok_state and not connect_failed:
		print("✅ 通过：Godot 桌面端成功加入【JS 网页端创建的房间】，并收到状态同步")
		quit(0)
	else:
		print("❌ 失败：joined=%s / state=%d / server_error=%s" % [
			str(ok_join), got_state, str(connect_failed)])
		quit(1)
