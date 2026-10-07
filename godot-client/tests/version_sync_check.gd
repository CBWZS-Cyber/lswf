extends SceneTree
## 版本同步回归：客户端 ↔ 服务端 的版号 / 协议号判定是否可靠。
##
## 最要紧的是 E 段 —— **跨语言一致性**：客户端的 LOCAL_PROTOCOL 必须严格等于
## server.js 里的 `const PROTOCOL`。两边一旦漂移，联机就会以诡异方式失败（消息对不上），
## 而那种 bug 极难从现象倒推。所以在这里用「读源码比对」把它钉死。
##
## 运行：godot --headless --path . --script tests/version_sync_check.gd

const VC := preload("res://scripts/version_check.gd")

var _fail: int = 0
var _count: int = 0


func _initialize() -> void:
	_run()


func _run() -> void:
	# ── A：老服务端不带字段 → 一律视为兼容，不打扰玩家 ──
	var r: Dictionary = VC.check_server("", null)
	_check("A1 老服务端（无版本字段）→ 静默放行", r["level"] == "ok" and str(r["text"]) == "")

	# ── B：协议号不同 = 消息格式不兼容 → 唯一"严重"级别 ──
	r = VC.check_server("1.2.0", VC.LOCAL_PROTOCOL + 99)
	_check("B1 协议号不同 → error", str(r["level"]) == "error")
	_check("B2 提示含客户端版本", str(r["text"]).contains(VC.current_version_static()))
	_check("B3 提示含服务端版本", str(r["text"]).contains("1.2.0"))

	# ── C：协议兼容、仅版本号不同 → 提示但不影响游玩 ──
	r = VC.check_server("1.0.0", VC.LOCAL_PROTOCOL)
	_check("C1 仅版本号不同 → warn（可继续玩）", str(r["level"]) == "warn")

	# ── D：完全一致 → 无提示 ──
	r = VC.check_server(VC.current_version_static(), VC.LOCAL_PROTOCOL)
	_check("D1 版本与协议都一致 → 无提示", str(r["level"]) == "ok" and str(r["text"]) == "")

	# ── E：跨语言一致性（客户端常量 vs server.js 源码）──
	var sp: int = _int_in_file("res://../server.js", "const\\s+PROTOCOL\\s*=\\s*(\\d+)")
	_check("E1 客户端 LOCAL_PROTOCOL(%d) == server.js PROTOCOL(%d)" % [VC.LOCAL_PROTOCOL, sp],
		sp == VC.LOCAL_PROTOCOL)

	# ── F：服务端版本号的唯一来源是 package.json ──
	var pkg: String = _str_in_file("res://../package.json", "\"version\"\\s*:\\s*\"([\\d.]+)\"")
	_check("F1 package.json 版本号可读（= %s）" % pkg, pkg != "" and pkg.count(".") == 2)
	# 客户端 project.godot 的版本应与之一致（发版脚本也做同一校验，此处双保险）
	_check("F2 客户端版本 == package.json 版本（%s）" % pkg, VC.current_version_static() == pkg)

	print("")
	if _fail == 0:
		print("✅ 版本同步检查全部通过（%d 项）" % _count)
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


## 读 godot-client 之外的仓库文件（server.js / package.json）—— 只在开发环境有意义，
##   故用 res://../ 相对仓库根，导出后的包里读不到也不影响游戏。
func _read_outside(rel: String) -> String:
	var f := FileAccess.open(rel, FileAccess.READ)
	return f.get_as_text() if f != null else ""


func _int_in_file(rel: String, pattern: String) -> int:
	var m := _match(rel, pattern)
	return int(m) if m != "" else -1


func _str_in_file(rel: String, pattern: String) -> String:
	return _match(rel, pattern)


func _match(rel: String, pattern: String) -> String:
	var text: String = _read_outside(rel)
	if text == "":
		return ""
	var re := RegEx.new()
	if re.compile(pattern) != OK:
		return ""
	var m := re.search(text)
	return m.get_string(1) if m != null else ""


func _check(name: String, ok: bool) -> void:
	_count += 1
	if ok:
		print("  ✓ %s" % name)
	else:
		_fail += 1
		print("  ✗ %s" % name)
