extends Node
## 版本校验自检 —— 以「正常运行项目」方式跑：
##   godot --headless --path . res://tests/version_check_selftest.tscn
##
## 为什么不用 --script：那种启动方式下引擎初始化不完整（TLS / autoload 都起不来），
## 会得出「连不上」的假结论 —— 本项目已因此误判过一次。

const VersionCheckScript := preload("res://scripts/version_check.gd")

var _finished: bool = false


func _ready() -> void:
	print("[自检] 1) 本机版本 = ",
		ProjectSettings.get_setting("application/config/version", "（未设置）"))

	# ── 版本比较单测（纯逻辑，不联网）──
	var cases: Array = [
		["1.0.1", "1.0.0", 1],
		["1.0.0", "1.0.1", -1],
		["1.0.1", "1.0.1", 0],
		["1.10.0", "1.9.9", 1],
		["2.0.0", "10.0.0", -1],
		["1.0.1", "1.0", 1],
		["1.0", "1.0.0", 0],
		["1.0.1", "abc", 1],
	]
	var bad: int = 0
	for c in cases:
		var pair: Array = c
		var got: int = VersionCheckScript.compare_versions(str(pair[0]), str(pair[1]))
		var want: int = int(pair[2])
		var ok: bool = got == want
		if not ok:
			bad += 1
		print("    %s %s vs %s → %d（期望 %d）"
			% ["✓" if ok else "✗", pair[0], pair[1], got, want])
	print("[自检] 2) 版本比较：%d/%d 通过" % [cases.size() - bad, cases.size()])

	# ── 联网实测（可用环境变量 VERSION_CHECK_URL 覆盖，默认走本地服务端联调）──
	var base_url: String = OS.get_environment("VERSION_CHECK_URL")
	if base_url == "":
		base_url = "http://127.0.0.1:3000/download/version.json"
	print("[自检] 3) 联网校验目标 = %s" % base_url)
	var checker: Node = VersionCheckScript.new()
	add_child(checker)
	checker.finished.connect(_on_checked)
	checker.check(base_url)

	var guard := Timer.new()
	guard.one_shot = true
	guard.wait_time = 12.0
	guard.timeout.connect(func() -> void:
		if not _finished:
			print("[自检] 联网校验超时（12s）—— 注意：这不该阻塞游戏")
			get_tree().quit(2))
	add_child(guard)
	guard.start()


func _on_checked(res: Dictionary) -> void:
	_finished = true
	print("[自检] 3) 联网校验：")
	print("    ok=%s  has_update=%s  current=%s  latest=%s" % [
		res.get("ok"), res.get("has_update"), res.get("current"), res.get("latest")])
	if bool(res.get("ok", false)):
		print("    notes = ", res.get("notes"))
		print("    下载链接长度 = %d" % str(res.get("url", "")).length())
	else:
		print("    失败原因 = %s" % res.get("reason", ""))
		print("    ⚠️ 失败也必须放行 —— 这是设计（见 version_check.gd 顶部铁律）")
	print("[自检] 结束")
	get_tree().quit(0)
