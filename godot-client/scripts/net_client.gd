extends Node
## 乱世五方 · Godot 客户端网络层
##
## 连的是同学的 Node 权威服务端（server.js）：同一个端口上既做 HTTP 静态托管，也做 WebSocket 房间。
## 协议是「裸 JSON」，上行 7 种意图 / 下行 1 种全量状态快照。
##
## ⚠ 必须用裸 WebSocketPeer，不能用 WebSocketMultiplayerPeer。
##   后者是给「Godot 对 Godot」用的：它会先发 Godot 自己的握手与 RPC 协议，
##   普通 WebSocket 服务端（例如 Node 的 ws 库）收到的是无法识别的字节。
##
## 客户端是无状态的：服务端每回合广播全量快照，本层只负责「收发 + 解析 + 抛信号」，
## 不做任何规则计算。所有规则真值都在服务端的 engine.js 里。

signal connected_ok
signal disconnected(reason: String)
signal server_error(text: String)
signal created(room_id: String, player_id: String)
signal joined(room_id: String, player_id: String)
signal state_received(state: Dictionary)

const _RECONNECT_PROBE_SEC := 5.0

var url := "ws://39.105.223.8:3000/"
var room_id := ""
var player_id := ""
var my_faction := ""
var last_state: Dictionary = {}

var _peer: WebSocketPeer = null
var _opened := false


func connect_to_server(u: String) -> void:
	close()
	url = u
	_opened = false
	var p := WebSocketPeer.new()
	var err := p.connect_to_url(url)
	if err != OK:
		disconnected.emit("无法发起连接（错误码 %d）：%s" % [err, url])
		return
	_peer = p


func close() -> void:
	if _peer != null:
		_peer.close()
	_peer = null
	_opened = false


func is_open() -> bool:
	return _opened


func _process(_delta: float) -> void:
	if _peer == null:
		return
	_peer.poll()
	match _peer.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if not _opened:
				_opened = true
				connected_ok.emit()
			while _peer.get_available_packet_count() > 0:
				_handle(_peer.get_packet().get_string_from_utf8())
		WebSocketPeer.STATE_CLOSED:
			var why := "连接已关闭（code %d）" % _peer.get_close_code()
			_peer = null
			if _opened:
				_opened = false
				disconnected.emit(why)
		_:
			pass


func _handle(raw: String) -> void:
	var parsed: Variant = JSON.parse_string(raw)
	if typeof(parsed) != TYPE_DICTIONARY:
		server_error.emit("收到无法解析的消息：%s" % raw.substr(0, 120))
		return
	var m: Dictionary = parsed
	var t := str(m.get("t", ""))
	if t == "created" or t == "joined":
		room_id = str(m.get("roomId", ""))
		player_id = str(m.get("playerId", ""))
		if t == "created":
			created.emit(room_id, player_id)
		else:
			joined.emit(room_id, player_id)
	elif t == "error":
		server_error.emit(str(m.get("text", "服务端返回未知错误")))
	elif t == "state":
		last_state = m
		my_faction = str(m.get("yourFaction", "")) if m.get("yourFaction") != null else ""
		state_received.emit(m)


func send_msg(o: Dictionary) -> bool:
	if _peer == null or _peer.get_ready_state() != WebSocketPeer.STATE_OPEN:
		return false
	_peer.send_text(JSON.stringify(o))
	return true


func create_room(player_name: String) -> void:
	send_msg({"t": "create", "name": player_name})


func join_room(code: String, player_name: String) -> void:
	send_msg({"t": "join", "roomId": code.strip_edges().to_upper(), "name": player_name})


func pick_faction(f: String) -> void:
	send_msg({"t": "pick", "faction": f})


func unpick_faction(f: String) -> void:
	send_msg({"t": "unpick", "faction": f})


func start_game() -> void:
	send_msg({"t": "start"})


func submit_actions(actions: Array) -> void:
	send_msg({"t": "action", "actions": actions})


func send_wish(text: String) -> void:
	send_msg({"t": "wish", "text": text})


## 请求再来一局（服务端只认房主发起的 again）—— 保留房间与各方势力，重开一局。
## 与网页版 index.html 的 `sendMsg({t:'again'})` 同一协议。
func request_again() -> void:
	send_msg({"t": "again"})


## 调整对手强度：easy=乡勇 / normal=标准 / fierce=凶悍。
## 与网页版 index.html 的 `sendMsg({t:'ailevel', level})` 同一协议（见 server.js 的 ailevel 分支）。
## 服务端会校验「只有房主能改」+「开局后不能改」，不满足时回 error 文本；
## 改成功会广播新快照，之后 `aiLevel` / `aiLevelName` 字段即生效。
func set_ai_level(level: String) -> void:
	send_msg({"t": "ailevel", "level": level})
