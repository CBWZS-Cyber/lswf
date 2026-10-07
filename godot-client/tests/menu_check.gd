extends SceneTree
## 开始界面回归检查（2026-10-04 整页重做后）
##
## 重做要点：并入设计系统（纸色底 + 白卡投影 + 墨色品牌标题 + 印章红主按钮），
##   替掉原先「战棋那套深蓝灰 + 金色」（两套视觉语言割裂）。
## 这里只锁**结构与配色**，视觉好坏靠渲染截图人工看。
##
## 运行：godot --headless --path . --script tests/menu_check.gd
## 退出码：0 = 全绿

var _fail := 0


func _initialize() -> void:
	_run()


func _run() -> void:
	var menu: Node = (load("res://scenes/start_menu.tscn") as PackedScene).instantiate()
	root.add_child(menu)
	await process_frame
	await process_frame

	# ── A：主菜单 ──
	_check("A1 主菜单可见", menu._main_card.visible)
	_check("A2 离线子菜单默认隐藏", not menu._sub_card.visible)
	_check("A3 三个入口按钮齐全（联机/离线/退出）",
		_count_btn(menu, "联网模式") == 1 and _count_btn(menu, "离线模式") == 1
		and _count_btn(menu, "退出") == 1)
	# 版本号 / F11 提示现画在**左下角边栏**上（`_draw` 输出，不是 Label）—— 故断言其文案来源
	_check("A4 落款含版本号（%s）" % menu.version_text(), menu.version_text().contains("v"))
	_check("A5 落款含 F11 全屏提示", menu.CORNER_HINT.contains("F11"))

	# ── B：离线子菜单切换 ──
	menu._show_offline()
	await process_frame
	_check("B1 切到离线子菜单后主卡隐藏", not menu._main_card.visible)
	_check("B2 离线子菜单可见", menu._sub_card.visible)
	_check("B3 子菜单有「开始单机对局」", _count_btn(menu, "开始单机对局") == 1)
	_check("B4 子菜单有「返回」", _count_btn(menu, "返回") == 1)
	menu._show_main()
	await process_frame
	_check("B5 返回后主卡恢复、子卡隐藏",
		menu._main_card.visible and not menu._sub_card.visible)

	# ── C：配色已并入设计系统（不再是战棋的深蓝灰）──
	var bg: ColorRect = menu.get_child(0) as ColorRect   # _ready 里第一个 add_child 就是底色
	_check("C1 底色＝纸色 #f3f1ea（旧版是深蓝灰 #1a2035）",
		bg.color.is_equal_approx(Color("#f3f1ea")))

	print("")
	if _fail == 0:
		print("✅ 开始界面检查全部通过（11 项）")
	else:
		print("❌ 失败 %d 项" % _fail)
	quit(0 if _fail == 0 else 1)


func _count_btn(node: Node, text: String) -> int:
	var n := 0
	for c in node.get_children():
		if c is Button and (c as Button).text == text:
			n += 1
		n += _count_btn(c, text)
	return n


func _check(name: String, ok: bool) -> void:
	if ok:
		print("  ✓ " + name)
	else:
		print("  ✗ " + name)
		_fail += 1
