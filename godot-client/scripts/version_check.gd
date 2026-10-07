extends Node
## 乱世五方 · 版本校验器
##
## 只在「进入联机模式」时触发：拉一次 version.json（约 1 KB）比对版本号。
##
## 🔴 铁律 —— 校验失败必须放行：
##   网络不通 / 服务器挂了 / 超时 / JSON 坏了，一律 ok=false 并放行，
##   **绝不允许因为"检查更新失败"挡住玩家进游戏**。
##
## 🔴 成本铁律 —— 只读 1 KB 清单，**绝不下载安装包**（36 MB）。
##   检查更新的流量必须比下载小四个数量级，否则每次开游戏都在烧流量费。

signal finished(result: Dictionary)
## result = {
##   "ok": bool,                   # 是否成功拿到清单
##   "has_update": bool,           # 是否有新版
##   "current": String,            # 本机版本
##   "latest": String,             # 远端版本（失败时为空）
##   "url": String,                # 下载地址（失败时为空）
##   "notes": PackedStringArray,   # 更新说明（取自 CHANGELOG 摘要）
##   "reason": String,             # 失败原因（ok=false 时有值）
## }

const CHECK_URL: String = "http://39.105.223.8:3000/download/version.json"
const TIMEOUT_SEC: float = 6.0
## 本机协议号 —— **必须与 server.js 的 PROTOCOL 一致**（改动消息格式时两边同时 +1）
const LOCAL_PROTOCOL: int = 1

var _http: HTTPRequest
var _timer: Timer
var _done: bool = false


func _ready() -> void:
	_http = HTTPRequest.new()
	_http.timeout = TIMEOUT_SEC
	add_child(_http)
	_http.request_completed.connect(_on_completed)

	_timer = Timer.new()
	_timer.one_shot = true
	_timer.wait_time = TIMEOUT_SEC + 2.0
	_timer.timeout.connect(_on_timeout)
	add_child(_timer)


## 本机版本：唯一来源是 project.godot 的 application/config/version
func current_version() -> String:
	return current_version_static()


## 静态版 —— 供下面的 `check_server()` 这类静态判定函数调用
static func current_version_static() -> String:
	return str(ProjectSettings.get_setting("application/config/version", "0.0.0"))


## 比对「本机」与「服务端」的版号，产出给玩家看的结论。
## 返回 { "level": "ok" | "warn" | "error", "text": String }
##
## 🔴 老服务端不带这些字段（null/空）→ 一律视为兼容，**绝不因此拦住玩家**。
static func check_server(server_version: String, server_protocol: Variant) -> Dictionary:
	if server_version == "" and server_protocol == null:
		return { "level": "ok", "text": "" }
	var cur: String = current_version_static()
	# 协议号不同 = 消息格式不兼容 —— 这是唯一"严重"的情况
	if server_protocol != null and int(server_protocol) != LOCAL_PROTOCOL:
		return { "level": "error",
			"text": "协议不匹配：客户端 v%s ↔ 服务端 v%s，请更新客户端" % [cur, server_version] }
	# 版本号不同（但协议兼容）→ 提示一句，不影响游玩
	if server_version != "" and server_version != cur:
		return { "level": "warn",
			"text": "版本不一致：客户端 v%s ↔ 服务端 v%s" % [cur, server_version] }
	return { "level": "ok", "text": "" }


## url 可覆盖，便于本地联调（默认线上清单）
func check(url: String = CHECK_URL) -> void:
	_done = false
	_timer.start()
	var err: int = _http.request(url)
	if err != OK:
		_finish_fail("无法发起请求（错误码 %d）" % err)


func _on_timeout() -> void:
	_finish_fail("请求超时")


func _on_completed(result: int, code: int, _headers: PackedStringArray,
		body: PackedByteArray) -> void:
	if _done:
		return
	if result != HTTPRequest.RESULT_SUCCESS:
		_finish_fail("网络不可达（result=%d）" % result)
		return
	if code != 200:
		_finish_fail("服务器返回 %d" % code)
		return
	var data: Variant = JSON.parse_string(body.get_string_from_utf8())
	if typeof(data) != TYPE_DICTIONARY:
		_finish_fail("清单格式无法解析")
		return
	_finish_ok(data as Dictionary)


func _finish_ok(data: Dictionary) -> void:
	var cur: String = current_version()
	var latest: String = str(data.get("latest", ""))
	var notes: PackedStringArray = PackedStringArray()
	var raw_notes: Variant = data.get("notes", [])
	if typeof(raw_notes) == TYPE_ARRAY:
		for item in (raw_notes as Array):
			notes.append(str(item))

	var url: String = ""
	var downloads: Variant = data.get("downloads", {})
	if typeof(downloads) == TYPE_DICTIONARY:
		url = str((downloads as Dictionary).get("win64", ""))

	_finish({
		"ok": true,
		"has_update": latest != "" and compare_versions(latest, cur) > 0,
		"current": cur,
		"latest": latest,
		"url": url,
		"notes": notes,
		"reason": "",
	})


func _finish_fail(reason: String) -> void:
	_finish({
		"ok": false,
		"has_update": false,
		"current": current_version(),
		"latest": "",
		"url": "",
		"notes": PackedStringArray(),
		"reason": reason,
	})


func _finish(res: Dictionary) -> void:
	if _done:
		return
	_done = true
	_timer.stop()
	finished.emit(res)


## 语义化版本比较：a > b → 1；a == b → 0；a < b → -1
## 非数字段按 0 处理（如 "1.0.1-beta" 的 "1-beta" 段 → 0）
static func compare_versions(a: String, b: String) -> int:
	var pa: PackedStringArray = a.split(".")
	var pb: PackedStringArray = b.split(".")
	var n: int = max(pa.size(), pb.size())
	for i in range(n):
		var na: int = _seg(pa, i)
		var nb: int = _seg(pb, i)
		if na != nb:
			return 1 if na > nb else -1
	return 0


static func _seg(parts: PackedStringArray, i: int) -> int:
	if i >= parts.size():
		return 0
	var s: String = parts[i].strip_edges()
	return s.to_int() if s.is_valid_int() else 0
