extends Node
## 网络能力探针 —— 判断「房主当服务器」方案在本引擎/本机是否成立。
## 纯查询，不改动任何东西。


func _ready() -> void:
	print("=== 一、引擎是否具备「做服务端」的类 ===")
	for cls in ["WebSocketPeer", "TCPServer", "UPNP", "UPNPDevice", "PacketPeerUDP"]:
		print("  %-16s 存在 = %s" % [cls, ClassDB.class_exists(cls)])

	print()
	print("=== 二、关键方法是否存在 ===")
	var checks: Array = [
		["WebSocketPeer", "accept_stream"],       # 服务端：把 TCP 流升级为 WS
		["WebSocketPeer", "create_client"],       # 客户端
		["WebSocketPeer", "get_connected_host"],
		["UPNP", "discover"],
		["UPNP", "add_port_mapping"],
		["UPNP", "query_external_address"],
	]
	for c in checks:
		var p: Array = c
		print("  %s.%-22s = %s" % [
			p[0], p[1], ClassDB.class_has_method(str(p[0]), str(p[1]))])

	print()
	print("=== 三、本机能否自动打洞（UPNP，决定公网可达性）===")
	var upnp: UPNP = UPNP.new()
	var err: int = upnp.discover(3000, 2)
	print("  discover() 返回 = %d（0 = OK）" % err)
	print("  发现网关设备数 = %d" % upnp.get_device_count())
	if err == OK and upnp.get_device_count() > 0:
		var dev: Object = upnp.get_device(0)
		print("  实现类 = %s" % dev.get_class())
		for m in ["get_friendly_name", "get_gateway", "get_external_ip", "is_valid_gateway"]:
			print("    有 %-18s = %s" % [m, dev.has_method(m)])
		print("  → 路由器支持 UPNP，具备自动端口映射的前提")
		print("  ⚠️ 不在此调用 add_port_mapping —— 那会真的改路由器配置（需用户同意）")
		print("  ⚠️ 也不调 query_external_address —— 实测会挂起（要等网关响应）")
	else:
		print("  → 本机/本路由器不支持或未开启 UPNP：无法自动打洞")

	print()
	print("=== 四、本机内网地址（局域网直连用）===")
	for ip in IP.get_local_addresses():
		if not ip.contains(":") and not ip.begins_with("127."):
			print("  %s" % ip)

	get_tree().quit(0)
