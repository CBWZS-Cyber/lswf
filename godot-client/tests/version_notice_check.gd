extends SceneTree
## 乱世五方 · 版本提示链路自检
##
## 覆盖四段：**探测结论**（四种 level 的判定与优先级）/ **弹层呈现**（按钮按等级分流）/
## **状态切换**（下载中 → 就绪 → 失败）/ **信号**（先玩离线 vs 稍后）。
##
## 🔴 不出网：探测部分直接喂假 JSON 调 `_absorb_manifest` / `_absorb_api` / `_finish`，
##    自检必须在没网、服务器挂掉时也能跑。

const ProbeScript := preload("res://scripts/ui/version_probe.gd")
const NoticeScript := preload("res://scripts/ui/version_notice.gd")
const VersionCheck := preload("res://scripts/version_check.gd")

# 假清单：latest 动态取「当前版本 + 1」—— 发版后自动跟随，不必每版来手改这里。
# （2026-10-06 踩过：写死 latest=1.2.9，本机升到 1.3.1 后它反而更旧，A/B/D 段连环挂）
var _mnew: String = ""
var _newver: String = ""
const MANIFEST_OLD: String = '{"latest":"0.0.1","downloads":{"win64":"https://example.com/old.zip"},"notes":[]}'

var _pass: int = 0
var _fail: int = 0
var _notice: Control


func _initialize() -> void:
	_run()


func _run() -> void:
	_newver = _bump(VersionCheck.current_version_static())
	_mnew = '{"latest":"%s","releasedAt":"2026-10-04","downloads":{"win64":"https://example.com/lswf.zip"},"sizeWin64":"36.4 MB","notes":["修复了许愿夺城在流亡状态下的失效","新增了开局模式选择弹层"]}' % _newver
	await process_frame
	_test_probe()
	await _test_notice()
	print("")
	if _fail == 0:
		print("✅ 版本提示检查全部通过（%d 项）" % _pass)
	else:
		print("❌ 版本提示检查有 %d 项未通过" % _fail)
	quit(0 if _fail == 0 else 1)


# ─────────────────────────────────────────────
# A. 探测结论
# ─────────────────────────────────────────────
func _test_probe() -> void:
	var cur: String = VersionCheck.current_version_static()
	var same_api: String = '{"name":"乱世五方","version":"%s","protocol":1}' % cur

	# A1/A2：清单有新版、服务端就是当前版本 → 报"发现新版本"
	var s1: Dictionary = _probe(_mnew, same_api)
	_check("A1 有新版本 → level=update", str(s1["level"]) == "update")
	_check("A2 标题带新版号", str(s1["headline"]).contains(_newver))
	_check("A3 更新说明被解析（2 条）", (s1["notes"] as PackedStringArray).size() == 2)
	_check("A4 下载地址取到 win64 那条", str(s1["url"]).contains("lswf.zip"))

	# A5：清单没新版、服务端版本一致 → 静默
	var s2: Dictionary = _probe(MANIFEST_OLD, same_api)
	_check("A5 一切正常 → level=ok（静默）", str(s2["level"]) == "ok")

	# A6：协议号不同 → 最严重（更新前连不上服务端）
	var s3: Dictionary = _probe(_mnew, '{"version":"%s","protocol":99}' % cur)
	_check("A6 协议不匹配 → level=error", str(s3["level"]) == "error")
	_check("A7 error 文案点明「先玩离线」这条退路", str(s3["detail"]).contains("离线"))

	# A8：版本号不同，但客户端**不比服务端旧**、也没有新版可下 → 静默
	#     （服务端还没跟上而已，不该玩家操心，更不该制造焦虑）
	var s4: Dictionary = _probe(MANIFEST_OLD, '{"version":"0.0.1","protocol":1}')
	_check("A8 客户端不旧 → level=ok（静默）", str(s4["level"]) == "ok")

	# A9：客户端确实旧（清单里有新版）+ 服务端版本号也不同 → 温和提示并指出更新目标
	var s4b: Dictionary = _probe(_mnew, '{"version":"0.0.1","protocol":1}')
	_check("A9 客户端较旧 → level=warn 且点明更新目标",
		str(s4b["level"]) == "warn" and str(s4b["detail"]).contains("更新到"))

	# A10：服务端探测失败，但清单说有新版本 → **不能漏报**
	var s5: Dictionary = _probe(_mnew, "")
	_check("A10 服务端查不到仍报新版本", str(s5["level"]) == "update")

	# A11：两个都失败 → 必须放行（铁律：绝不因检查失败挡住玩家）
	var s6: Dictionary = _probe("", "")
	_check("A11 全查不到 → level=ok（放行）", str(s6["level"]) == "ok")


# ─────────────────────────────────────────────
# B/C/D. 弹层呈现与状态切换
# ─────────────────────────────────────────────
func _test_notice() -> void:
	_notice = NoticeScript.new()
	root.add_child(_notice)
	await process_frame
	_check("B1 初始不显示（没结论就不打扰）", not _notice.visible)

	# B2：有新版 + 可自动更新 → 稍后再玩 / 立即下载
	var s: Dictionary = _probe(_mnew, "")
	_notice.show_notice(s, true)
	await process_frame
	_check("B2 有新版才弹出", _notice.visible)
	_check("B3 主按钮是「立即下载」", _has_btn(_notice, "立即下载"))
	_check("B4 留了「稍后再玩」的退路", _has_btn(_notice, "稍后再玩"))
	_check("B5 更新说明显示出来了", _has_label(_notice, "许愿夺城"))

	# B6：不能自动更新（编辑器 / 网页）→ 按钮改为"打开下载链接"，不假装能自更新
	_notice.show_notice(s, false)
	await process_frame
	_check("B6 不能自更新 → 「打开下载链接」", _has_btn(_notice, "打开下载链接"))

	# B7：协议不匹配 → 退路变成"先玩离线"
	var se: Dictionary = _probe(_mnew, '{"version":"0.0.1","protocol":99}')
	_notice.show_notice(se, true)
	await process_frame
	_check("B7 协议不匹配 → 「先玩离线」", _has_btn(_notice, "先玩离线"))

	# B8：清单没给下载地址 → 只告知，不留假按钮
	var s0: Dictionary = _probe("", "")
	_notice.show_notice(s0, true)
	await process_frame
	_check("B8 没有下载地址 → 只给「知道了」",
		_has_btn(_notice, "知道了") and not _has_btn(_notice, "立即下载"))

	# B9：下载中 —— 按钮让位，玩家不必被钉在弹窗上
	_notice.set_progress(0.42, "正在下载（15.2 / 36.4 MB）")
	await process_frame
	_check("B9 下载中 → 「后台继续（先玩）」", _has_btn(_notice, "后台继续（先玩）"))

	# B10：就绪 → 主按钮变"现在重启"
	_notice.set_ready(_newver)
	await process_frame
	_check("B10 就绪 → 「现在重启」", _has_btn(_notice, "现在重启"))
	_check("B11 就绪文案带版本号", _has_label(_notice, _newver))

	# B12：失败 → 可重试，且明说"不影响游戏"
	_notice.show_notice(s, true)
	_notice.set_failed("下载中断")
	await process_frame
	_check("B12 失败 → 「重试」且不吓人",
		_has_btn(_notice, "重试") and _has_label(_notice, "不影响游戏"))

	# B13：**没有比本机更新的版本可下时，绝不摆「立即下载」** ——
	#      点了要么原地打转，要么（本机比清单新时）把新版本降级回旧的
	var sold: Dictionary = _probe(MANIFEST_OLD, '{"version":"0.0.1","protocol":1}')
	sold["level"] = "update"
	sold["headline"] = "发现新版本"
	_notice.show_notice(sold, true)
	await process_frame
	_check("B13 无可下载的新版本 → 不摆「立即下载」",
		not _has_btn(_notice, "立即下载") and _has_btn(_notice, "知道了"))

	# D1/D2：两条退路发出的信号不一样 —— 决定要不要顺手切离线
	var got: Array = []
	_notice.dismissed.connect(func(go_offline: bool) -> void: got.append(go_offline))
	_notice.show_notice(se, true)
	await process_frame
	_click(_notice, "先玩离线")
	await process_frame
	_check("D1 「先玩离线」→ dismissed(true)", got.size() == 1 and got[0] == true)
	_notice.show_notice(s, true)
	await process_frame
	_click(_notice, "稍后再玩")
	await process_frame
	_check("D2 「稍后再玩」→ dismissed(false)，不动模式",
		got.size() == 2 and got[1] == false)
	_check("D3 关闭后弹层收起", not _notice.visible)


# ─────────────────────────────────────────────
# 工具
# ─────────────────────────────────────────────
## 生成一个比当前版本更高的假版本号（末位 +1）——保证「清单里有新版」这个前提永远成立
func _bump(v: String) -> String:
	var p: PackedStringArray = v.split(".")
	if p.size() == 3:
		return "%s.%s.%d" % [p[0], p[1], int(p[2]) + 1]
	return v


## 喂假清单与假 API，直接走完探测（不出网）
func _probe(manifest_raw: String, api_raw: String) -> Dictionary:
	var p: Node = ProbeScript.new()
	root.add_child(p)
	p._state = p._blank()
	p._absorb_manifest(manifest_raw)
	p._absorb_api(api_raw)
	p._finish()
	var st: Dictionary = (p._state as Dictionary).duplicate()
	p.queue_free()
	return st


func _btns(node: Node) -> Array:
	var out: Array = []
	for c in node.get_children():
		if c is Button:
			out.append(c)
		out.append_array(_btns(c))
	return out


func _labels(node: Node) -> Array:
	var out: Array = []
	for c in node.get_children():
		if c is Label:
			out.append(str(c.text))
		out.append_array(_labels(c))
	return out


func _has_btn(node: Node, text: String) -> bool:
	for b in _btns(node):
		if str(b.text) == text:
			return true
	return false


func _has_label(node: Node, part: String) -> bool:
	for t in _labels(node):
		if t.contains(part):
			return true
	return false


func _click(node: Node, text: String) -> void:
	for b in _btns(node):
		if str(b.text) == text:
			(b as Button).pressed.emit()
			return


func _check(name: String, ok: bool) -> void:
	if ok:
		_pass += 1
		print("  ✓ %s" % name)
	else:
		_fail += 1
		print("  ✗ %s" % name)
