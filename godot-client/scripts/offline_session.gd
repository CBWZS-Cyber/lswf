extends Node
## 离线对局的"本地服务端"。
##
## 它实现与 NetClient **完全相同的方法与信号契约**，因此 main.gd 无需知道自己连的是
## 真服务端还是本地引擎 —— 这正是"权威服务器 + 无状态客户端"这套架构的收益：
## 把权威源从 Node 换成 GDScript 引擎，客户端一行都不用改（只换一个实例）。
##
## 规则真值来自 scripts/rules/ 下的 GDScript 引擎。该引擎已用 300 局全 AI 自走与
## engine.js 做过分布对照，各势力胜率偏差 ≤1pt（见 tests/sim_check.gd）。
##
## 【离线版许愿已实现】send_wish 现在调用 scripts/rules/wish.gd 的 resolveWishByGM 移植版，
##   在本地直接做"天道公断"并改状态、落日志、跑胜负/淘汰，再 broadcast()——与联机版表现一致。

signal connected_ok
signal disconnected(reason: String)
signal server_error(text: String)
signal created(room_id: String, player_id: String)
signal joined(room_id: String, player_id: String)
signal state_received(state: Dictionary)

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RoundScript := preload("res://scripts/rules/round.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const WishScript := preload("res://scripts/rules/wish.gd")
const MandateScript := preload("res://scripts/rules/mandate.gd")
const VictoryScript := preload("res://scripts/rules/victory.gd")
const AiFactions := preload("res://scripts/ai/ai_factions.gd")

const ROOM_ID: String = "LOCAL"
const PLAYER_ID: String = "local-player"
const LOG_TAIL: int = 40

var url := "(离线对局)"
var room_id := ROOM_ID
var player_id := PLAYER_ID
var my_faction := ""
var last_state: Dictionary = {}

var _game: Dictionary = {}
var _player_name := "玩家"
var _started := false


func _ready() -> void:
	# 与 NetClient 一致：连接成功要发 connected_ok。离线是"立即连上"，
	# 但必须延后一帧 —— 调用方在 _ready 里才接信号。
	_emit_connected.call_deferred()


func _emit_connected() -> void:
	connected_ok.emit()


func is_open() -> bool:
	return true


func connect_to_server(_u: String) -> void:
	# 离线模式忽略地址；但要保证信号已发过（幂等）
	if not _started and _game.is_empty():
		_emit_connected()


func close() -> void:
	_game = {}
	_started = false
	my_faction = ""
	last_state = {}


func create_room(player_name: String) -> void:
	_player_name = player_name if player_name != "" else "玩家"
	_game = GameStateScript.create()
	if _game.is_empty():
		server_error.emit("本地规则数据加载失败（data/rulebook.json 是否可用？）")
		return
	_started = false
	my_faction = ""
	created.emit(room_id, player_id)
	broadcast()


func join_room(_code: String, player_name: String) -> void:
	# 离线无"别人的房间"，加入即建房
	create_room(player_name)
	joined.emit(room_id, player_id)


func pick_faction(f: String) -> void:
	if _game.is_empty() or _started:
		return
	if not RuleDataScript.faction_keys().has(f):
		return
	my_faction = f
	broadcast()


func unpick_faction(f: String) -> void:
	if _game.is_empty() or _started:
		return
	if my_faction == f:
		my_faction = ""
	broadcast()


func start_game() -> void:
	if _game.is_empty() or _started:
		return
	if my_faction == "":
		server_error.emit("请先选择你要执掌的势力")
		return
	_started = true
	RoundScript.start(_game)
	broadcast()


## 玩家提交动作：本地立刻用 AI 补全其余各方并结算（等价于服务端「全员提交后 doResolve」）
func submit_actions(actions: Array) -> void:
	if not _started:
		return
	if String(_game.get("status", "")) != GameStateScript.STATUS_PLAYING:
		server_error.emit("对局已结束")
		return
	var by_faction: Dictionary = {}
	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(_game, key)
		if f.get("alive", true) == false or float(f.get("pop", 0.0)) <= 0.0:
			by_faction[key] = []
			continue
		if key == my_faction:
			by_faction[key] = actions
		else:
			by_faction[key] = AiFactions.decide(_game, key)
	RoundScript.resolve(_game, by_faction)
	broadcast()


## 玩家提交愿望：本地直接做"天道公断"（移植自 engine.js 的 resolveWishByGM）。
## 等价于联机模式「服务端 gmWish」——改状态、落日志、跑胜负/淘汰，再广播。
func send_wish(text: String) -> void:
	if not _started:
		server_error.emit("对局尚未开始，无法许愿")
		return
	if String(_game.get("status", "")) != GameStateScript.STATUS_PLAYING:
		server_error.emit("对局已结束，无法许愿")
		return
	var f: Dictionary = GameStateScript.faction(_game, my_faction)
	if f.is_empty() or f.get("alive", true) == false:
		server_error.emit("你已出局，无法许愿")
		return
	# 【许愿额度】开局 1 次，完成「天命」可 +1（与 engine.js 的 consumeWish 同口径）
	if not MandateScript.consume_wish(f):
		server_error.emit("许愿之机已尽 —— 完成「天命」可再得一次")
		return

	var raw: String = text.strip_edges().substr(0, 50)

	var log: Array = _game.get("log", []) as Array
	log.append("【许愿】%s向天道祈愿：%s" % [String(f.get("name", my_faction)), raw if raw != "" else "（心念）"])

	# 天道公断（解析失败兜底：绝不让"提交后毫无反馈"重演）
	var res: Dictionary = WishScript.resolve(_game, my_faction, raw)
	if res.is_empty():
		MandateScript.refund_wish(f)
		log.append("【天道蹙眉】%s之愿「%s」天道一时未能参透，许愿之机已归还，可再祈一次。" % [String(f.get("name", my_faction)), raw])
		broadcast()
		return

	for l in res.get("lines", []):
		log.append(String(l))

	if res.get("reasonable", true) == false:
		f["alive"] = false
		f["eliminatedAt"] = int(_game.get("round", 0))
		f["eliminatedReason"] = "许愿狂悖，势力并入最强"

	# 胜负 / 淘汰检查（与联机 finishWish 一致）
	var v: Dictionary = VictoryScript.check_victory(_game)
	if not v.is_empty():
		_game["status"] = GameStateScript.STATUS_OVER
		_game["winner"] = v.get("winner", "")
		_game["winReason"] = v.get("reason", "")
		log.append("★ %s 胜利：%s" % [String(GameStateScript.faction(_game, String(v.get("winner", ""))).get("name", v.get("winner", ""))), v.get("reason", "")])
	else:
		VictoryScript.check_elimination(_game)

	broadcast()


## 供测试直接跑一局的入口（不进 UI）
## 再来一局（离线模式：保留所选势力，重开一局）
## 语义对齐服务端的 {t:"again"} —— 契约必须与 net_client.gd 一致（main.gd 依赖它切换联机/离线）。
func request_again() -> void:
	if _game.is_empty():
		return
	var keep := my_faction
	create_room(_player_name)
	if keep != "":
		pick_faction(keep)
		start_game()


## 对手强度：离线模式的契约占位。
##   本地规则引擎（scripts/rules/）尚未实现三档难度，全部对局恒按「标准」跑 ——
##   所以这里**收下请求但不改状态**，快照里 `aiLevels` 下发空数组，
##   UI 据此隐藏选择器、只显示一行「离线固定」。宁可明说，也不给一个点了没用的按钮。
func set_ai_level(_level: String) -> void:
	pass


func run_ai_only_round() -> Dictionary:
	if _game.is_empty():
		_game = GameStateScript.create()
		RoundScript.start(_game)
	var by_faction: Dictionary = {}
	for key: String in RuleDataScript.faction_keys():
		by_faction[key] = AiFactions.decide(_game, key)
	RoundScript.resolve(_game, by_faction)
	return _game


func broadcast() -> void:
	var snap: Dictionary = _snapshot()
	last_state = snap
	state_received.emit(snap)


## 输出与 server.js 的 snapshot() **同形**的快照（字段名一致），
## 因此 main.gd 的渲染代码对两种模式通用。
func _snapshot() -> Dictionary:
	var factions: Dictionary = {}
	for key: String in RuleDataScript.faction_keys():
		factions[key] = _faction_view(key)

	var sites: Array = []
	for s: Dictionary in _game.get("sites", []) as Array:
		sites.append({
			"id": s.get("id", ""),
			"name": s.get("name", ""),
			"owner": s.get("owner", null),
			"defense": GameStateScript.site_def(s),
			"x": s.get("x", 0),
			"y": s.get("y", 0),
			"secret": s.get("secret", false) == true,
			"adj": s.get("adj", []),
			"output": s.get("output", {}),
			"role": s.get("role", ""),
		})

	var log: Array = _game.get("log", []) as Array
	var tail: Array = log.slice(maxi(0, log.size() - LOG_TAIL))

	return {
		"t": "state",
		"roomId": room_id,
		"started": _started,
		"round": int(_game.get("round", 0)),
		"status": _game.get("status", GameStateScript.STATUS_LOBBY),
		"winner": _game.get("winner", null),
		"winReason": _game.get("winReason", ""),
		"yourFaction": my_faction if my_faction != "" else null,
		"isHost": true,
		"factions": factions,
		"sites": sites,
		"rel": _game.get("rel", {}),
		"allies": _game.get("allies", {}),
		"vassal": _game.get("vassal", {}),
		"pacts": _game.get("pacts", {}),
		"curses": _game.get("curses", {}),
		"bans": _game.get("bans", {}),
		"puppets": _game.get("puppets", {}),
		# 【天命】各方当前持有的天道任务（与联机服务端下发同形，UI 可直接渲染）
		"mandates": _game.get("mandates", {}),
		"eliminatedThisTurn": [],
		# 【对手强度】离线引擎无难度分档，恒 standard；aiLevels 空数组 = UI 隐藏选择器
		"aiLevel": "normal",
		"aiLevelName": "标准",
		"aiLevels": [],
		# 【回合战报】离线引擎未生成 buildReport 结构，null 时 UI 自动隐藏战报条
		"report": null,
		"log": tail,
	}


func _faction_view(key: String) -> Dictionary:
	var s: Dictionary = GameStateScript.faction(_game, key)
	var is_mine: bool = key == my_faction
	return {
		"name": s.get("name", key),
		"pop": roundi(float(s.get("pop", 0.0))),
		"food": roundi(float(s.get("food", 0.0))),
		"weapon": roundi(float(s.get("weapon", 0.0))),
		"gold": roundi(float(s.get("gold", 0.0))),
		"prestige": roundi(float(s.get("prestige", 0.0))),
		"spirit": _round_or_null(s.get("spirit")),
		"spiritMax": _int_or_null(s.get("spiritMax")),
		"silver": _round_or_null(s.get("silver")),
		"silverMax": _int_or_null(s.get("silverMax")),
		"controller": "human" if is_mine else "ai",
		"humanName": _player_name if is_mine else null,
		"ap": int(s.get("ap", 3)),
		"submitted": false,
		"wishUsed": s.get("wishUsed", false) == true,
		"wishQuota": int(s.get("wishQuota", 1)),
		"favor": roundi(MandateScript.favor_of(s)),
		"alive": s.get("alive", true) != false,
		"eliminatedAt": s.get("eliminatedAt", null),
		"eliminatedReason": s.get("eliminatedReason", null),
	}


# ⚠ 不要写 int(null) / round(null)：GDScript 里 int(null)、String(null) 都不是合法构造，
#   会报 "Nonexistent constructor" 并返回默认值。必须先判 null。
func _round_or_null(v: Variant) -> Variant:
	if v == null:
		return null
	return roundi(float(v))


func _int_or_null(v: Variant) -> Variant:
	if v == null:
		return null
	return int(v)
