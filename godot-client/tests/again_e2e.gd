extends SceneTree
## 端到端：「再来一局」请求真的能送达服务端并被按规则受理
##
## 服务端对 again 有两条前置条件：① 必须是房主；② room.game.status 必须已是 OVER
##（防止中途误触把战局刷掉）。
## 本测试用 **「对局进行中发 again → 服务端应回『本局尚未结束』」** 来证明：
##   Godot 的 request_again() → 服务端收到 → 按规则受理，整条链路通畅。
##（真打到 OVER 再重开需要完整 20 回合，不适合做单测；这里验证的是**链路**而非 20 回合的耐心。）
##
## 运行：godot --headless --path . --script tests/again_e2e.gd  （需要线上服务端在跑）
## 退出码：0 = 通过

const NetScript := preload("res://scripts/net_client.gd")
const SERVER := "ws://39.105.223.8:3000"

var net: Node = null
var room := ""
var start_sent := false
var again_sent := false
var got_reject := false


func _initialize() -> void:
	net = NetScript.new()
	root.add_child(net)
	net.connected_ok.connect(_on_connected)
	net.created.connect(_on_created)
	net.server_error.connect(_on_error)
	net.state_received.connect(_on_state)
	print("[E2E] 连接 %s" % SERVER)
	net.connect_to_server(SERVER)
	call_deferred("_arm_timer")


func _arm_timer() -> void:
	var t := Timer.new()
	t.wait_time = 14.0
	t.one_shot = true
	t.timeout.connect(_finish)
	root.add_child(t)
	t.start()


func _on_connected() -> void:
	net.create_room("E2E房主")


func _on_created(room_id: String, player_id: String) -> void:
	room = room_id
	print("[E2E] 建房成功 room=%s playerId=%s" % [room_id, player_id])
	net.pick_faction("civilian")
	print("[E2E] 已选势力 civilian")


func _on_state(s: Dictionary) -> void:
	var status := str(s.get("status", ""))
	var mine := str(s.get("yourFaction", ""))

	if not start_sent and mine == "civilian" and status != "PLAYING":
		start_sent = true
		print("[E2E] 开局（status=%s）" % status)
		net.start_game()
		return

	if start_sent and not again_sent and status == "PLAYING":
		again_sent = true
		print("[E2E] 对局进行中 → 发送 {t:\"again\"}（预期被拒）")
		net.request_again()


func _on_error(text: String) -> void:
	print("[E2E] 服务端返回：%s" % text)
	if text.contains("尚未结束"):
		got_reject = true


func _finish() -> void:
	print("")
	print("──────── 结果 ────────")
	print("  开局已发出      : %s" % str(start_sent))
	print("  已发出 again    : %s" % str(again_sent))
	print("  收到预期拒绝    : %s" % str(got_reject))
	if again_sent and got_reject:
		print("✅ 通过：Godot 的 request_again() 已送达服务端，且服务端按规则受理")
		quit(0)
	else:
		print("❌ 失败：again 未送达，或服务端未按预期回应")
		quit(1)
