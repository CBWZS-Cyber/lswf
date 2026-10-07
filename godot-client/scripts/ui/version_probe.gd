extends Node
## 乱世五方 · 启动版本探测（**游戏一打开就跑一次**）
##
## 把"有没有新版可下"和"我这版跟服务端兼容吗"两件事**一次问清**，产出统一结论，
## 交给版本闸门去呈现 —— 免得两处各查各的、还互相不知道（旧实现就是这样：
## 更新清单只有桌面版启动时查，协议比对要等玩家进了房间才做）。
##
## 🔴 铁律一：**绝不阻塞**。任一请求失败都只是"这次没查到"，绝不挡玩家进游戏。
## 🔴 铁律二：只读 1 KB 清单 + 几十字节的探针，**绝不下载安装包**。
## 🔴 铁律三：两个请求**串行**发（同一个 HTTPRequest 不能并发），每条各带超时。

signal probed(state: Dictionary)

const VersionCheck := preload("res://scripts/version_check.gd")

const MANIFEST_URL: String = "http://39.105.223.8:3000/download/version.json"
const API_URL: String = "http://39.105.223.8:3000/api/version"
const TIMEOUT_SEC: float = 6.0

## 结论里 level 的三种取值（与 version_check.check_server 一致）
##   ok    = 无需打扰玩家
##   warn  = 有新版本可下（能玩，但建议更新）
##   error = **协议不兼容**，更新前连不上服务端（仍可玩离线）
var _http: HTTPRequest
var _timer: Timer
var _state: Dictionary = {}
var _stage: int = 0
var _manifest_url: String = ""
var _api_url: String = ""


func _ready() -> void:
	_http = HTTPRequest.new()
	_http.timeout = TIMEOUT_SEC
	add_child(_http)
	_http.request_completed.connect(_on_replied)

	_timer = Timer.new()
	_timer.one_shot = true
	_timer.wait_time = TIMEOUT_SEC + 2.0
	_timer.timeout.connect(_on_timeout)
	add_child(_timer)


## 本机版本：唯一来源是 project.godot 的 application/config/version
func current_version() -> String:
	return VersionCheck.current_version_static()


## 开跑。两个 url 可覆盖（自检脚本指向本地假服务端）。传空串 = 跳过该步。
func run(manifest_url: String = MANIFEST_URL, api_url: String = API_URL) -> void:
	_state = _blank()
	_manifest_url = manifest_url
	_api_url = api_url
	_stage = 0
	if _manifest_url == "":
		_next_stage()
		return
	_fetch(_manifest_url)


func _blank() -> Dictionary:
	return {
		"client": current_version(),
		# —— 来自 /download/version.json ——
		"has_update": false, "latest": "", "url": "", "size_text": "",
		"released_at": "", "notes": PackedStringArray(),
		# —— 来自 /api/version ——
		"server_ok": false, "server_version": "", "server_protocol": null,
		# —— 合并结论 ——
		"level": "ok", "text": "",
	}


func _fetch(url: String) -> void:
	_timer.start()
	var err: int = _http.request(url)
	if err != OK:
		_next_stage()


func _on_timeout() -> void:
	_next_stage()


func _on_replied(result: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
	_timer.stop()
	var text: String = ""
	if result == HTTPRequest.RESULT_SUCCESS and code == 200:
		text = body.get_string_from_utf8()
	_next_stage(text)


## 依次推进：清单 → 服务端 API → 出结论
func _next_stage(raw: String = "") -> void:
	_http.cancel_request()
	if _stage == 0:
		_absorb_manifest(raw)
		_stage = 1
		if _api_url == "":
			_finish()
			return
		_fetch(_api_url)
		return
	if _stage == 1:
		_absorb_api(raw)
		_finish()
		return


func _absorb_manifest(raw: String) -> void:
	if raw == "":
		return
	var data: Variant = JSON.parse_string(raw)
	if typeof(data) != TYPE_DICTIONARY:
		return
	var d: Dictionary = data as Dictionary
	_state["latest"] = str(d.get("latest", ""))
	_state["released_at"] = str(d.get("releasedAt", ""))
	_state["size_text"] = str(d.get("sizeWin64", ""))
	var downloads: Variant = d.get("downloads", {})
	if typeof(downloads) == TYPE_DICTIONARY:
		_state["url"] = str((downloads as Dictionary).get("win64", ""))
	var notes: PackedStringArray = PackedStringArray()
	var raw_notes: Variant = d.get("notes", [])
	if typeof(raw_notes) == TYPE_ARRAY:
		for item in (raw_notes as Array):
			notes.append(str(item))
	_state["notes"] = notes
	var cur: String = str(_state["client"])
	var latest: String = str(_state["latest"])
	_state["has_update"] = latest != "" and VersionCheck.compare_versions(latest, cur) > 0


func _absorb_api(raw: String) -> void:
	if raw == "":
		return
	var data: Variant = JSON.parse_string(raw)
	if typeof(data) != TYPE_DICTIONARY:
		return
	var d: Dictionary = data as Dictionary
	_state["server_ok"] = true
	_state["server_version"] = str(d.get("version", ""))
	_state["server_protocol"] = d.get("protocol", null)


## 出结论。优先级：**协议不兼容 > 有新版本 > 无事**。
##   ⚠️ 顺序很重要：连不上服务端比"有个新版可以下"严重得多，不能只报后者。
func _finish() -> void:
	var cur: String = str(_state["client"])
	var srv: String = str(_state["server_version"])
	var proto: Variant = _state["server_protocol"]

	# 先让 version_check 判协议（老服务端不带字段 → 一律放行，绝不拦人）
	var res: Dictionary = VersionCheck.check_server(
		srv if _state["server_ok"] else "", proto)
	_state["level"] = str(res.get("level", "ok"))
	_state["text"] = str(res.get("text", ""))

	# 清单里是否有**比本机更新**的版本 —— 决定"要不要给下载引导"
	var has_new: bool = bool(_state["has_update"]) and str(_state["latest"]) != ""
	var tail: String = ""
	match str(_state["level"]):
		"error":
			_state["headline"] = "客户端版本过旧，无法联机"
			tail = "更新后即可联机；也可以先玩离线模式。"
			if not has_new:
				tail = "新的客户端还没发布，可先玩离线模式，或稍后再试。"
			_state["detail"] = "你的客户端 v%s，服务端 v%s，消息格式已不兼容。\n%s" % [cur, srv, tail]
		"warn":
			# 版本号不同有**两个方向**，说错方向比不说更糟：
			#   客户端旧 → 玩家该去更新（给引导）；
			#   客户端反而新 → 服务端还没跟上，**不关玩家的事**（静默，别制造焦虑）。
			if has_new:
				_state["headline"] = "客户端版本较旧"
				_state["detail"] = "客户端 v%s ↔ 服务端 v%s。\n更新到 v%s 即可对齐。" % [cur, srv, str(_state["latest"])]
			else:
				_state["level"] = "ok"
				_state["headline"] = ""
				_state["detail"] = ""
		_:
			if has_new:
				_state["level"] = "update"
				_state["headline"] = "发现新版本 v%s" % str(_state["latest"])
				_state["detail"] = "你当前是 v%s。" % cur
			else:
				_state["headline"] = ""
				_state["detail"] = ""
	probed.emit(_state)
