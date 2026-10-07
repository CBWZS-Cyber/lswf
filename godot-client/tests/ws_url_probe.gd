extends SceneTree
## 探针：Godot 的 WebSocketPeer 到底接受哪些形式的地址。
## 验证用户的疑问——把网页链接（https://...?room=XXX）直接粘进客户端的"服务端地址"能不能连。
## 跑法： godot --headless --path . --script res://tests/ws_url_probe.gd

func _probe(url: String) -> void:
	var p := WebSocketPeer.new()
	var err := p.connect_to_url(url)
	print("  connect_to_url(\"%s\")" % url)
	print("    -> 返回 %d（%s）" % [err, error_string(err)])
	if err != OK:
		return
	var t := 0.0
	while t < 6.0:
		OS.delay_msec(100)
		t += 0.1
		p.poll()
		var st := p.get_ready_state()
		if st == WebSocketPeer.STATE_OPEN:
			print("    ✓ 连上了（%.1f 秒）" % t)
			p.close()
			return
		if st == WebSocketPeer.STATE_CLOSED:
			print("    ✗ 连接被关闭（close code=%d）" % p.get_close_code())
			return
	print("    ✗ 6 秒内没连上（超时/不可达）")


func _init() -> void:
	print("=== 1. https:// 网页链接（同学发的那种）===")
	_probe("https://triple-rivals.app.workbuddy.host/")

	print("\n=== 2. 正确写法：wss:// ===")
	_probe("wss://triple-rivals.app.workbuddy.host/")

	print("\n=== 3. wss:// 后面跟 ?room= 参数 ===")
	_probe("wss://triple-rivals.app.workbuddy.host/?room=L3CCN")

	print("\n=== 4. 本地 ws://127.0.0.1:3000（客户端默认值）===")
	_probe("ws://127.0.0.1:3000")

	quit()
