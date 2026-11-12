## 对局界面的**结构与构建**（从 main.gd 抽出）—— 只搭积木，不含业务逻辑。
##
## static 方法访问不到 main 的实例成员，所以一律靠参数传入：
##   build(ui, ctx)  ctx = { "narrow": bool, "on_map_resized": Callable,
##                           "submit": Callable, "clear": Callable,
##                           "wish": Callable, "toggle_wish": Callable,
##                           "again": Callable, "log_zoom": Callable }
## 控件句柄仍写进 ui 字典 —— 那是**既有契约**：各 view_*.gd、tests/ 都依赖这些键名，
## 键名一旦改名，测试与视图会一起静默失效。

const Kit := preload("res://scripts/ui/ui_kit.gd")
const MapView := preload("res://scripts/ui/view_map.gd")

## 许愿字数上限 —— 与 engine.js 的 WISH_TEXT_MAX、rules/wish.gd、网页版同一口径。
##   ⚠️ 只做「提示 + 拦提交」，**绝不设 TextEdit.max_length**：硬截断会在
##      拼音输入法组合期间直接把拼音拦住，表现就是"最后几个字打不出来"。
const WISH_MAX: int = 50


static func build(ui: Dictionary, ctx: Dictionary) -> Control:
	var narrow: bool = ctx["narrow"]
	# 整块对局视图放进 ScrollContainer：窗口不够高时也能滚到许愿区与战报区，
	# 不会出现「下方内容被挤出窗口、玩家够不着」的情况。
	var sc := ScrollContainer.new()
	sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	ui.game_root = sc

	var wrap := VBoxContainer.new()
	wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	# ⚠️ 纵向 expand 不能省：外层是 ScrollContainer，它只按**最小尺寸**放子节点；
	#    少了这一行，整块内容会缩在顶部、下半屏全空（实测踩过）。
	wrap.size_flags_vertical = Control.SIZE_EXPAND_FILL
	wrap.add_theme_constant_override("separation", Kit.SP_3)
	ui.game_view = wrap
	sc.add_child(wrap)

	ui.win_lbl = Kit.make_label("", 20, true, "#b8860b")
	ui.win_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	ui.win_lbl.visible = false
	wrap.add_child(ui.win_lbl)

	# 「再来一局」—— 仅房主可见（对齐网页版：status=OVER 且 isHost 时可发起）
	ui.again_row = HBoxContainer.new()
	ui.again_row.alignment = BoxContainer.ALIGNMENT_CENTER
	ui.again_row.visible = false
	ui.again_btn = Kit.make_btn("再来一局", ctx["again"])
	ui.again_btn.add_theme_font_size_override("font_size", 16)
	ui.again_row.add_child(ui.again_btn)
	wrap.add_child(ui.again_row)

	# 窄屏竖排（地图在上、信息栏在下），宽屏并排 —— BoxContainer 是两者的共同基类
	var row: BoxContainer = VBoxContainer.new() if narrow else HBoxContainer.new()
	row.add_theme_constant_override("separation", Kit.SP_3)
	row.size_flags_vertical = Control.SIZE_EXPAND_FILL
	wrap.add_child(row)

	# ── 主区：左列（主舞台）｜右栏（信息）—— 规范见 docs/UI设计方案.html 4.1 ──
	# 左列＝地图（自适应撑满）+ 行动台（紧贴地图下方）
	var lcol := VBoxContainer.new()
	lcol.add_theme_constant_override("separation", Kit.SP_3)
	lcol.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lcol.size_flags_vertical = Control.SIZE_EXPAND_FILL
	row.add_child(lcol)

	var mp := Kit.make_panel()
	mp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mp.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var mv := VBoxContainer.new()
	mv.add_theme_constant_override("separation", Kit.SP_2)
	mp.add_child(mv)
	mv.add_child(Kit.make_label("乱世版图", Kit.FS_TITLE, true))
	# 地图容器：居中 + 裁剪。**地图会按这里的可用尺寸等比缩放重绘**（见 main._refit_map）——
	# 原先地图固定 620×460 画布，面板再大也只有一小块图，观感上"地图被做小了"。
	var map_hold := CenterContainer.new()
	map_hold.size_flags_vertical = Control.SIZE_EXPAND_FILL
	map_hold.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	map_hold.clip_contents = true
	# 【像素预算】300 → 210：加入「麾下将领」面板后总高超出视口，行动台被挤出窗口。
	#   地图是**等比自适应**的（见 main._refit_map），放宽下限只会让它在小窗口下多缩一点，
	#   而行动台被挤出去是"够不着"—— 前者是观感，后者是可用性，故让地图退一步。
	map_hold.custom_minimum_size = Vector2(0, 210)
	# ⚠️ Godot 4 里控件的尺寸信号是 `resized`（`size_changed` 是 Godot 3 的名字；
	#    只有 `Window` 还叫 size_changed）。写错会让本函数整个中断。
	map_hold.resized.connect(ctx["on_map_resized"])
	ui.map_hold = map_hold
	mv.add_child(map_hold)
	var area := Control.new()
	area.custom_minimum_size = MapView.DESIGN
	ui.map_area = area
	map_hold.add_child(area)
	lcol.add_child(mp)

	# 【回合战报】紧贴地图下方的一条摘要。
	#   来源是引擎的 buildReport（engine.js）：从本回合新增日志里按「胜负/覆灭/攻占/失利/流亡/天命」
	#   筛出 3~8 条，随快照的 `report` 字段下发。
	#   与右栏「战报日志」是互补关系：那边是全量流水（最近 40 行），这边只答"这回合最大的几件事"。
	#   无战报时整条隐藏（visible=false），不占版面 —— 旧服务端不下发该字段时也不会留白条。
	ui.report_box = Kit.make_panel()
	ui.report_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.report_box.visible = false
	lcol.add_child(ui.report_box)

	# 右栏＝信息栏：**固定宽度**，避免每回合数字变化把布局推来推去
	var rcol := VBoxContainer.new()
	rcol.add_theme_constant_override("separation", Kit.SP_3)
	rcol.custom_minimum_size = Vector2(0 if narrow else 340, 0)
	rcol.size_flags_vertical = Control.SIZE_EXPAND_FILL
	row.add_child(rcol)

	# ① 天道天命：钉在信息栏**最上** —— 它是"这几回合该干什么 / 为什么许不了愿"的唯一常驻出处。
	#    原先只在战报里推一行，滚几回合就被刷走（玩家因此完全不知道天命这回事）。
	var mpan := Kit.make_panel()
	mpan.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	# ⚠️ 变量名不能叫 mv —— 上面地图面板已经用了 mv（同一作用域重名 = Parse error）
	var mvbox := VBoxContainer.new()
	mvbox.add_theme_constant_override("separation", Kit.SP_1)
	mpan.add_child(mvbox)
	mvbox.add_child(Kit.make_label("天道天命", 15, true))
	var mbox := VBoxContainer.new()
	mbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mbox.add_theme_constant_override("separation", Kit.SP_1)
	ui.mandate_box = mbox
	mvbox.add_child(mbox)
	rcol.add_child(mpan)

	var fp := Kit.make_panel()
	fp.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var fv := VBoxContainer.new()
	fv.add_theme_constant_override("separation", Kit.SP_2)
	fp.add_child(fv)
	fv.add_child(Kit.make_label("五方势力", Kit.FS_TITLE, true))
	# 五张卡在窄栏里可能超出高度 —— 装进 ScrollContainer，不然会画到面板外面去
	var fscroll := ScrollContainer.new()
	fscroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	fscroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	fv.add_child(fscroll)
	var fg := GridContainer.new()
	fg.columns = 1
	fg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	fg.add_theme_constant_override("v_separation", Kit.SP_1)
	ui.fac_grid = fg
	fscroll.add_child(fg)
	rcol.add_child(fp)

	# ② 五方好感度矩阵：与网页版同款。原先 Godot 端只在规则层用 rel，界面完全不显示 ——
	#    外交（结盟/称臣/离间/宣战）全靠它做判断，看不到就等于盲选。
	var rp := Kit.make_panel()
	rp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var rv := VBoxContainer.new()
	rv.add_theme_constant_override("separation", Kit.SP_1)
	rp.add_child(rv)
	rv.add_child(Kit.make_label("五方好感度", 15, true))
	var rbox := VBoxContainer.new()
	rbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rbox.add_theme_constant_override("separation", Kit.SP_1)
	ui.rel_box = rbox
	rv.add_child(rbox)
	rcol.add_child(rp)

	# ③ 麾下将领（指挥官系统）：夹在地图与行动台之间 —— 将领是"我的兵"，与"这回合做什么"
	#    同属一件事；右列已被天命/五方/好感/战报占满。引擎关闭指挥官时整块隐藏（见 view_commanders）。
	lcol.add_child(commander_bar(ui, ctx))

	# ③ 行动台：挂在左列、紧贴地图下方 —— 玩家不必在地图与页面底部之间来回扫视
	lcol.add_child(action_bar(ui, ctx))

	# 底部：许愿（整宽 + **默认收起**；开局只有 1 次机会，不值得常驻一整块高度）
	wrap.add_child(wish_bar(ui, ctx))

	# 战报（挂在右列，纵向撑满剩余空间）
	var lp := Kit.make_panel()
	lp.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var lv := VBoxContainer.new()
	lp.add_child(lv)
	# 「放大」：右栏这点宽度看不全长句（天命垂示 / 多因素结算），点开铺成整屏
	var lhead := HBoxContainer.new()
	lhead.add_theme_constant_override("separation", Kit.SP_2)
	var ltitle: Label = Kit.make_label("战报日志", 15, true)
	ltitle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lhead.add_child(ltitle)
	lhead.add_child(Kit.make_btn_ghost("放大", ctx["log_zoom"]))
	lv.add_child(lhead)
	var lscroll := ScrollContainer.new()
	lscroll.custom_minimum_size = Vector2(0, 110)
	lscroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lscroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	lv.add_child(lscroll)
	var lb := VBoxContainer.new()
	lb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.log_box = lb
	lscroll.add_child(lb)
	rcol.add_child(lp)

	return sc


## ② 行动台：标题 + 行动点 → 动作按钮 → 提交/清空/提示。
## 规范：主行动（提交）用印章红；**破坏性动作（清空）用描边幽灵样式 + 二次确认**。
static func action_bar(ui: Dictionary, cb: Dictionary) -> Control:
	var ap := Kit.make_panel()
	ap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var av := VBoxContainer.new()
	av.add_theme_constant_override("separation", Kit.SP_2)
	ap.add_child(av)

	var ah := HBoxContainer.new()
	ah.add_theme_constant_override("separation", Kit.SP_3)
	ah.add_child(Kit.make_label("你的行动", Kit.FS_TITLE, true))
	ui.ap_lbl = Kit.make_label("剩余行动点：—", Kit.FS_BODY, true, Kit.WARN)
	ah.add_child(ui.ap_lbl)
	av.add_child(ah)

	# 动作区用**可换行的流式布局**：分组工具条在宽屏并排、窄屏自动折行。
	# 比原来「每组固定占一行」省下约 3 行高度 —— 这些高度全部让给地图。
	ui.act_box = HFlowContainer.new()
	ui.act_box.add_theme_constant_override("h_separation", Kit.SP_4)
	ui.act_box.add_theme_constant_override("v_separation", Kit.SP_2)
	av.add_child(ui.act_box)

	ui.chip_row = HBoxContainer.new()
	ui.chip_row.add_theme_constant_override("separation", Kit.SP_1)
	av.add_child(ui.chip_row)

	var sh := HBoxContainer.new()
	sh.add_theme_constant_override("separation", Kit.SP_2)
	ui.submit_btn = Kit.make_btn("提交本回合行动", cb["submit"], Kit.BTN_PRIMARY)
	sh.add_child(ui.submit_btn)
	sh.add_child(Kit.make_btn_ghost("清空", cb["clear"]))
	ui.hint_lbl = Kit.make_label("", Kit.FS_CAPTION, false, Kit.INK2)
	sh.add_child(ui.hint_lbl)
	av.add_child(sh)
	return ap


## 许愿条：整宽 + **默认收起**（开局只有 1 次机会，常驻会白占一块高度）。
## 收起只作用于 ui.wish_body；输入框/已许愿提示仍由 WishView 按 state 控制。
static func wish_bar(ui: Dictionary, cb: Dictionary) -> Control:
	var wp := Kit.make_panel()
	ui.wish_panel = wp
	var wv := VBoxContainer.new()
	wv.add_theme_constant_override("separation", Kit.SP_2)
	wp.add_child(wv)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", Kit.SP_3)
	head.add_child(Kit.make_label("许愿 · 天道公断", Kit.FS_TITLE, true))
	ui.wish_toggle = Kit.make_btn_ghost("展开", cb["toggle_wish"])
	head.add_child(ui.wish_toggle)
	wv.add_child(head)

	var body := VBoxContainer.new()
	body.add_theme_constant_override("separation", Kit.SP_2)
	body.visible = false
	ui.wish_body = body
	wv.add_child(body)

	var wtip := Kit.make_label(
		"50 字以内，可天马行空。天道会读懂愿望本意给贴合语义的结果；过于狂悖者势力并入当世最强。",
		Kit.FS_CAPTION, false, Kit.INK3)
	wtip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body.add_child(wtip)

	# 输入框常驻在 body 内（避免每次状态广播清空玩家已输入的内容）
	var wbox := VBoxContainer.new()
	wbox.add_theme_constant_override("separation", Kit.SP_2)
	ui.wish_input_box = wbox
	body.add_child(wbox)

	var wte := Kit.make_text_edit("例如：愿与土匪永以为好，世代不相犯", 56)
	ui.wish_edit = wte
	wbox.add_child(wte)

	var wh := HBoxContainer.new()
	wh.add_theme_constant_override("separation", Kit.SP_2)
	var wgo := Kit.make_btn("向天道许愿", cb["wish"], Kit.BTN_SECOND)
	ui.wish_go = wgo
	wh.add_child(wgo)
	ui.wish_cnt = Kit.make_label("0 / %d" % WISH_MAX, Kit.FS_CAPTION, false, Kit.INK2)
	wh.add_child(ui.wish_cnt)
	wbox.add_child(wh)
	# 字数**实时**反馈（按码点计）：超长即标红 + 禁用「向天道许愿」——
	#   不让玩家"写完点提交才被告知超长"（那样整句白写、体验最差）。
	wte.text_changed.connect(func() -> void: refresh_wish_count(ui))

	ui.wish_used_lbl = Kit.make_label("本次许愿机会已用完 —— 完成「天命」可再得一次。",
		Kit.FS_CAPTION, false, Kit.INK2)
	body.add_child(ui.wish_used_lbl)
	return wp


## 刷新许愿字数：超长标红 + 禁用提交。
##   Godot 的 String.length() 即 **Unicode 码点**数，与网页版 [...value].length 同口径。
static func refresh_wish_count(ui: Dictionary) -> void:
	var edit: TextEdit = ui.wish_edit
	var cnt: Label = ui.wish_cnt
	if not is_instance_valid(edit) or not is_instance_valid(cnt):
		return
	var n: int = edit.text.length()
	var over: bool = n > WISH_MAX
	cnt.text = "%d / %d%s" % [n, WISH_MAX, "（超出，请删减）" if over else ""]
	cnt.add_theme_color_override("font_color", Color(Kit.DANGER) if over else Color(Kit.INK2))
	if is_instance_valid(ui.get("wish_go")):
		(ui.wish_go as Button).disabled = over


## ④ 麾下将领：只搭壳（标题 + 说明 + 容器），内容由 view_commanders.gd 按 state 画。
## 【为什么是「壳」】将领数据全在快照里、且会随回合变 —— 交给视图渲染；
##   这里只保证「引擎关闭指挥官（commandersEnabled=false）时整块（含标题）不出现」。
## 【为什么标题与卡**并排**】初版是标题独占一行、两张大卡另起一行，面板高 176px ——
##   实测把行动台整个挤出了窗口。并排后高度降到约 105px，这是"像素预算"下的唯一活路。
static func commander_bar(ui: Dictionary, ctx: Dictionary) -> Control:
	var panel := Kit.make_panel()
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.cmd_panel = panel

	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", Kit.SP_3)
	panel.add_child(h)

	var head := VBoxContainer.new()
	head.add_theme_constant_override("separation", 0)
	head.custom_minimum_size = Vector2(176, 0)
	head.add_child(Kit.make_label("麾下将领", 15, true))
	ui.cmd_note = Kit.make_label("", Kit.FS_MICRO, false, Kit.INK3)
	(ui.cmd_note as Label).autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	head.add_child(ui.cmd_note)
	h.add_child(head)

	# 两张将领卡并排（窄屏自动折行）—— 流式布局，不写死列数
	var box := HFlowContainer.new()
	box.add_theme_constant_override("h_separation", Kit.SP_4)
	box.add_theme_constant_override("v_separation", Kit.SP_2)
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ui.cmd_box = box
	h.add_child(box)
	return panel
