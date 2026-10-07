extends Node
## 以「正常运行项目」的方式做 TLS 自检 —— 最贴近在编辑器里点三角符号运行的场景。
## 跑法： godot --path <项目> res://tests/tls_selftest.tscn

func _ready() -> void:
	print("[自检] 以主场景方式启动，测试 TLS …")
	var host := "triple-rivals.app.workbuddy.host"
	var hc := HTTPClient.new()
	var err := hc.connect_to_host(host, 443, TLSOptions.client())
	print("  connect_to_host -> err=%d (%s)" % [err, error_string(err)])

	var t := 0.0
	var done := false
	while t < 8.0 and not done:
		await get_tree().create_timer(0.1).timeout
		t += 0.1
		hc.poll()
		match hc.get_status():
			HTTPClient.STATUS_CONNECTED:
				print("  ✓ TLS 成功（%.1f 秒）→ 说明失败只出在 --script 模式，编辑器里运行没问题" % t)
				done = true
			HTTPClient.STATUS_CANT_CONNECT:
				print("  ✗ 无法连接")
				done = true
			HTTPClient.STATUS_CONNECTION_ERROR:
				print("  ✗ 连接错误（TLS 起不来）")
				done = true
			_:
				pass
	if not done:
		print("  ✗ 超时（status=%d）" % hc.get_status())

	print("[自检] 结束")
	get_tree().quit()
