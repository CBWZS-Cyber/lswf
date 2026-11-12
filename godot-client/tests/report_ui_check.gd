extends SceneTree
## 回合战报条（地图下方那条摘要）回归。
##
## 背景（2026-11-12）：服务端 engine.buildReport 从 1.3.10 起就在快照里下发 `report`
##   （{round, lines:[{kind,text}]}，最多 8 条），Godot 端此前完全不认这个字段 ——
##   网页版地图下方一直有这条摘要，桌面版只有右栏 40 行原始流水。
##
## 本测试锁住：
##   ① 有 report 时显示，标题为「第 N 回合」，条目带 kind 图标；
##   ② report 为 null / 缺失 / lines 为空时**整条隐藏**（不占版面、不留空框）；
##   ③ 未知 kind 不崩、仍显示原文（引擎将来加新分类时前端不至于白屏）。
##
## 运行：godot --headless --path . --script tests/report_ui_check.gd
## 退出码：0 = 全绿

const ReportView := preload("res://scripts/ui/view_report.gd")

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var box := PanelContainer.new()
	root.add_child(box)
	var ui := { "report_box": box }

	# ── A：正常战报 ──
	ReportView.render(ui, {
		"round": 12,
		"report": {
			"round": 12,
			"lines": [
				{ "kind": "win", "text": "平民 胜利：以德服人" },
				{ "kind": "elim", "text": "土匪 势力消散" },
				{ "kind": "capture", "text": "平民 攻占 洛阳" },
				{ "kind": "fail", "text": "商盟 攻城失利" },
				{ "kind": "exile", "text": "异能者 流亡" },
				{ "kind": "wish", "text": "【天命公断】风调雨顺" },
			],
		},
	})
	_check("A1 有战报时整条可见", box.visible)
	var txt: String = _all_text(box)
	_check("A2 标题含「第 12 回合」", "第 12 回合" in txt, txt.substr(0, 40))
	_check("A3 六条全部渲染", txt.count("\n") >= 0 and _labels(box).size() == 7, "标签数=%d" % _labels(box).size())
	_check("A4 胜负用 ★", "★" in txt)
	_check("A5 覆灭用 ☠", "☠" in txt)
	_check("A6 攻占用 ⚑", "⚑" in txt)
	_check("A7 天命用 ☯", "☯" in txt)

	# ── B：report 为 null ──
	ReportView.render(ui, { "round": 3, "report": null })
	_check("B1 report=null 时隐藏", not box.visible)

	# ── C：字段缺失 ──
	ReportView.render(ui, { "round": 3 })
	_check("C1 字段缺失时隐藏", not box.visible)

	# ── D：lines 为空 ──
	ReportView.render(ui, { "round": 3, "report": { "round": 3, "lines": [] } })
	_check("D1 lines 为空时隐藏", not box.visible)

	# ── E：未知 kind 不崩 ──
	ReportView.render(ui, {
		"round": 5,
		"report": { "round": 5, "lines": [{ "kind": "brand_new_kind", "text": "未来的新分类" }] },
	})
	_check("E1 未知 kind 仍显示", box.visible)
	_check("E2 未知 kind 保留原文", "未来的新分类" in _all_text(box))
	_check("E3 未知 kind 给通用图标", "·" in _all_text(box))

	# ── F：空文本条目被跳过（引擎截断后可能出现） ──
	ReportView.render(ui, {
		"round": 6,
		"report": { "round": 6, "lines": [{ "kind": "win", "text": "" }, { "kind": "fail", "text": "有内容" }] },
	})
	_check("F1 空文本条目被跳过", _labels(box).size() == 2, "标签数=%d" % _labels(box).size())

	print("")
	if _fail > 0:
		print("❌ 回合战报条检查失败 %d 项" % _fail)
		quit(1)
	else:
		print("✅ 回合战报条检查全部通过")
		quit(0)


func _labels(node: Node) -> Array:
	var out: Array = []
	for c in node.get_children():
		if c is Label:
			out.append(c)
		elif c.get_child_count() > 0:
			out.append_array(_labels(c))
	return out


func _all_text(node: Node) -> String:
	var parts: Array = []
	for l in _labels(node):
		parts.append((l as Label).text)
	return " ".join(parts)


func _check(name: String, cond: bool, extra: String = "") -> void:
	if cond:
		print("  ✓ " + name + ("" if extra == "" else "（%s）" % extra))
	else:
		_fail += 1
		print("  ✗ " + name + ("" if extra == "" else "（%s）" % extra))
