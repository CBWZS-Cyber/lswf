extends SceneTree
## 探针：定位 "SSL module failed to initialize" 的根因。
## 检查系统 CA 证书是否可读 + HTTP 层（共用同一套 mbedTLS）能否建立 TLS。

func _init() -> void:
	var v: Dictionary = Engine.get_version_info()
	print("Godot %s (%s)" % [v.get("string", "?"), v.get("build", "?")])

	var certs: String = OS.get_system_ca_certificates()
	print("系统 CA 证书包长度 = %d 字节" % certs.length())
	if certs.length() > 0:
		print("  开头 80 字符：", certs.substr(0, 80).replace("\n", " | "))

	print("\n--- HTTP 层 TLS 测试（与 WebSocket 共用 mbedTLS）---")
	var hc := HTTPClient.new()
	var err := hc.connect_to_host("triple-rivals.app.workbuddy.host", 443, TLSOptions.client())
	print("  connect_to_host -> err=%d (%s)" % [err, error_string(err)])
	var t := 0.0
	var done := false
	while t < 8.0 and not done:
		OS.delay_msec(100)
		t += 0.1
		hc.poll()
		match hc.get_status():
			HTTPClient.STATUS_CONNECTED:
				print("  ✓ TLS 连接成功（%.1f 秒）" % t)
				done = true
			HTTPClient.STATUS_CANT_CONNECT:
				print("  ✗ 无法连接"); done = true
			HTTPClient.STATUS_CONNECTION_ERROR:
				print("  ✗ 连接错误（TLS 握手失败）"); done = true
			HTTPClient.STATUS_RESOLVING:
				pass
			_:
				pass
	if not done:
		print("  ✗ 8 秒超时（status=%d）" % hc.get_status())

	print("\n--- 对照：client_unsafe（不验证证书）---")
	var hc2 := HTTPClient.new()
	var err2 := hc2.connect_to_host("triple-rivals.app.workbuddy.host", 443, TLSOptions.client_unsafe())
	print("  connect_to_host(unsafe) -> err=%d (%s)" % [err2, error_string(err2)])
	var t2 := 0.0
	var done2 := false
	while t2 < 8.0 and not done2:
		OS.delay_msec(100)
		t2 += 0.1
		hc2.poll()
		match hc2.get_status():
			HTTPClient.STATUS_CONNECTED:
				print("  ✓ 连上了（%.1f 秒）→ 问题出在「证书验证链」，不是 mbedTLS 本身" % t2)
				done2 = true
			HTTPClient.STATUS_CANT_CONNECT:
				print("  ✗ 无法连接")
				done2 = true
			HTTPClient.STATUS_CONNECTION_ERROR:
				print("  ✗ 连接错误 → mbedTLS 的整体初始化就没起来")
				done2 = true
			_:
				pass
	if not done2:
		print("  ✗ 超时（status=%d）" % hc2.get_status())

	print("\n--- 对照：内置证书包设置 ---")
	print("  network/tls/certificate_bundle_override = ",
		ProjectSettings.get_setting("network/tls/certificate_bundle_override", "(未设置)"))
	quit()
