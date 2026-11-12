## 行动台（对局界面左下的动作选择区）—— 从 main.gd 抽出。
##
## 抽出的动机只是「让 main 回到编排职责」。抽出时**行为、按钮、文案、布局一律照搬**；
##   2026-10-07 按用户要求改了**一处布局**（见下），`tests/exile_ui_check.gd` 的 7 项断言仍是回归网。
##
## 🔴 【布局铁律】每个动作 = 「[按钮][它的选项下拉…]」，**按钮恒在左、下拉恒在右**，
##   与网页版 index.html 的 `grp()`（`wrap.appendChild(b)` 先于 selList）同一条规范。
##   早先这里下拉在按钮左边，玩家读不出来"这个选项属于哪个按钮"—— 2026-10-07 统一。
##
## 入口：`render(ui, state, acts, cb)`
##   · acts —— 本回合已排的行动（Array，引用类型；本模块**只读**它）
##   · cb   —— { "add": Callable(Dictionary), "remove": Callable(int) }
##             （增删都要回 main，因为 main 持状态并负责重绘 + 提示文案）

const Kit := preload("res://scripts/ui/ui_kit.gd")
const M := preload("res://scripts/ui/game_model.gd")

## 流亡提示条的字色（比 DANGER 更"告急"，且不与印章红按钮抢眼）
const EXILE_INK: String = "#9a3b1e"


static func render(ui: Dictionary, state: Dictionary, acts: Array, cb: Dictionary) -> void:
	Kit.clear(ui.act_box)
	Kit.clear(ui.chip_row)
	var my := M.my_faction(state)
	if my == "":
		ui.ap_lbl.text = "剩余行动点：—"
		ui.hint_lbl.text = "你尚未执掌势力，仅可旁观"
		ui.submit_btn.disabled = true
		return
	var fc := M.my_fc(state)
	if fc.get("alive", true) == false:
		ui.ap_lbl.text = "剩余行动点：—"
		ui.hint_lbl.text = "你的势力已出局，仅可旁观"
		ui.submit_btn.disabled = true
		return

	var ap := M.my_ap(state)
	var used := M.used(acts)
	ui.ap_lbl.text = "剩余行动点：%d / %d" % [ap - used, ap]

	var sites: Array = state.get("sites", [])
	var owned: Array = []
	var owned_ids: Array = []
	for s in sites:
		if Kit.to_str(s.get("owner")) == my:
			owned.append(s)
			owned_ids.append(Kit.to_str(s.get("id")))
	# 【流亡之师】无立锥之地者不受相邻限制 —— 与引擎 adjOk()、AI is_exile 口径完全一致。
	#   原先此处缺此豁免：owned 为空 → adj 为空 → exp_opts 为空 → 界面上连「扩张」按钮都不生成，
	#   「出局保护 1 回合」形同虚设。（网页版 index.html 已修，此为其同源缺陷）
	var is_exile: bool = owned_ids.is_empty()
	var adj := {}
	for s in sites:
		if owned_ids.has(Kit.to_str(s.get("id"))):
			for a in s.get("adj", []):
				adj[Kit.to_str(a)] = true
	var exp_opts: Array = []
	for s in sites:
		if (is_exile or adj.has(Kit.to_str(s.get("id")))) and Kit.to_str(s.get("owner")) != my:
			exp_opts.append(s)

	if is_exile:
		var tip := Kit.make_label(
			"【流亡之师】已无立锥之地 —— 本回合可无视接壤，直取任意城池复国；若再失一回合仍无地，即真正出局。",
			Kit.FS_CAPTION, false, EXILE_INK)
		# 撑满整行：动作区是流式布局，不撑满会被塞进某一行的空隙里
		tip.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		ui.act_box.add_child(tip)

	var add_cb: Callable = cb["add"]
	var rm_cb: Callable = cb["remove"]

	var row0 := act_row("常规")
	row0.add_child(Kit.make_btn("征粮", func() -> void: add_cb.call({"type": "produce"})))
	row0.add_child(Kit.make_btn("募兵", func() -> void: add_cb.call({"type": "recruit"})))
	row0.add_child(Kit.make_btn("练兵", func() -> void: add_cb.call({"type": "train"})))
	ui.act_box.add_child(row0)

	if owned.size() > 0:
		var r := act_row("城防")
		var s_def := site_option(owned)
		r.add_child(Kit.make_btn("巡防 +10", func() -> void:
			add_cb.call({"type": "defend", "site": sel_id(s_def)})))
		r.add_child(s_def)
		var s_bld := site_option(owned)
		r.add_child(Kit.make_btn("建设 +10 产出", func() -> void:
			add_cb.call({"type": "build", "site": sel_id(s_bld)})))
		r.add_child(s_bld)
		ui.act_box.add_child(r)

	if exp_opts.size() > 0:
		var r2 := act_row("扩张")
		var s_exp := site_option(exp_opts)
		r2.add_child(Kit.make_btn("扩张", func() -> void:
			add_cb.call({"type": "expand", "site": sel_id(s_exp)})))
		r2.add_child(s_exp)
		# 安民 / 劫掠各有**自己的**城池下拉（原先与「扩张」共用同一个）：
		#   ① 与网页版 `grp()` 的「每个按钮配自己的选项」对齐；② 玩家可以一次扩张甲城、
		#   又劫掠乙城，不必被迫二选一。
		if my == "civilian":
			var s_set := site_option(exp_opts)
			r2.add_child(Kit.make_btn("安民(人口70粮35)", func() -> void:
				add_cb.call({"type": "settle", "site": sel_id(s_set)})))
			r2.add_child(s_set)
		if my == "bandit":
			var s_raid := site_option(exp_opts)
			r2.add_child(Kit.make_btn("劫掠(武15声望5)", func() -> void:
				add_cb.call({"type": "raid", "site": sel_id(s_raid)})))
			r2.add_child(s_raid)
		ui.act_box.add_child(r2)

	if my == "esper":
		var r3 := act_row("异能")
		var spells := Kit.make_option(132)
		spells.add_item("落雷 +30 进攻", 0)
		spells.add_item("慑魂 -20 防御", 1)
		var s_cast := site_option(sites)
		r3.add_child(Kit.make_btn("施术", func() -> void:
			add_cb.call({
				"type": "cast",
				"spell": "thunder" if spells.selected == 0 else "terror",
				"site": sel_id(s_cast),
			})))
		r3.add_child(spells)
		r3.add_child(s_cast)
		ui.act_box.add_child(r3)

	if my == "merchant":
		var r4 := act_row("商盟")
		r4.add_child(Kit.make_btn("雇佣兵(金50)", func() -> void: add_cb.call({"type": "hire"})))
		var free_opts: Array = []
		for s in exp_opts:
			if Kit.to_str(s.get("owner")) == "":
				free_opts.append(s)
		if free_opts.size() > 0:
			var s_bribe := site_option(free_opts)
			r4.add_child(Kit.make_btn("收买(银票2金10)", func() -> void:
				add_cb.call({"type": "bribe", "site": sel_id(s_bribe)})))
			r4.add_child(s_bribe)
		ui.act_box.add_child(r4)

	if my == "royalist":
		var free_neutral: Array = []
		for s in exp_opts:
			if Kit.to_str(s.get("owner")) == "":
				free_neutral.append(s)
		if free_neutral.size() > 0:
			var r5 := act_row("诏令")
			var s_dec := site_option(free_neutral)
			r5.add_child(Kit.make_btn("诏令(金35)", func() -> void:
				add_cb.call({"type": "decree", "site": sel_id(s_dec)})))
			r5.add_child(s_dec)
			ui.act_box.add_child(r5)

	var r6 := act_row("外交")
	var cmds := Kit.make_option(134)
	var CMD := [["befriend", "示好"], ["propose", "提议结盟"], ["sow", "离间"], ["menace", "威慑"],
		["break", "破盟宣战"], ["vassalize", "令称臣"], ["submit", "称臣"], ["trade", "贸易"]]
	for c in CMD:
		cmds.add_item(c[1])
	var tgs := Kit.make_option(96)
	for f in Kit.FKEYS:
		if f != my:
			tgs.add_item(Kit.FNAME[f])
	r6.add_child(Kit.make_btn("外交", func() -> void:
		add_cb.call({
			"type": "diplo", "cmd": CMD[cmds.selected][0],
			"target": Kit.FKEYS.filter(func(x): return x != my)[tgs.selected],
		})))
	r6.add_child(cmds)
	r6.add_child(tgs)
	ui.act_box.add_child(r6)

	for a in acts:
		var chip := Kit.make_btn("%s ✕" % act_label(state, a), func() -> void: pass, "#efe9da")
		chip.add_theme_color_override("font_color", Color("#3a342b"))
		var idx := acts.find(a)
		chip.pressed.connect(func() -> void: rm_cb.call(idx))
		ui.chip_row.add_child(chip)

	var submitted: bool = fc.get("submitted", false) == true
	var over := used > ap
	ui.submit_btn.disabled = submitted or over or acts.is_empty() \
		or str(state.get("status", "")) != "PLAYING"
	if submitted:
		ui.hint_lbl.text = "已提交，等待其他玩家…"
	elif over:
		ui.hint_lbl.text = "行动点超限！已用 %d / 上限 %d" % [used, ap]
	elif acts.is_empty():
		ui.hint_lbl.text = "请先添加行动（上限 %d 点）" % ap
	else:
		ui.hint_lbl.text = "已用 %d / %d 点，可提交" % [used, ap]


## 一行动作 = 左侧固定宽度的分组标签 + 右侧按钮/选择器。
## 加分组轴之后各行左边对齐，不再因为选项文本长短而参差。
static func act_row(caption: String) -> HBoxContainer:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", Kit.SP_2)
	var cap := Kit.make_label(caption, Kit.FS_CAPTION, false, Kit.INK3)
	cap.custom_minimum_size = Vector2(52, 0)
	cap.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	h.add_child(cap)
	return h


static func sel_id(ob: OptionButton) -> String:
	if ob.item_count == 0:
		return ""
	return Kit.to_str(ob.get_item_metadata(ob.selected))


## 城池下拉（城防 / 扩张 / 收买 / 诏令 / 施术 共用）。宽度统一，一行里多个也不会参差。
static func site_option(list: Array) -> OptionButton:
	var ob := Kit.make_option(158)
	for s in list:
		var site: Dictionary = s
		ob.add_item("%s（防%d·%s）" % [
			Kit.to_str(site.get("name")), Kit.to_int(site.get("defense")),
			Kit.faction_name(Kit.to_str(site.get("owner")))])
		ob.set_item_metadata(ob.item_count - 1, Kit.to_str(site.get("id")))
	return ob


## 已排行动的显示名（带城池/目标名）
static func act_label(state: Dictionary, a: Dictionary) -> String:
	var t := Kit.to_str(a.get("type"))
	match t:
		"produce": return "征粮"
		"recruit": return "募兵"
		"train": return "练兵"
		"hire": return "雇佣兵"
		"defend": return "巡防" + M.site_name(state, Kit.to_str(a.get("site")))
		"build": return "建设" + M.site_name(state, Kit.to_str(a.get("site")))
		"expand": return "扩张" + M.site_name(state, Kit.to_str(a.get("site")))
		"bribe": return "收买" + M.site_name(state, Kit.to_str(a.get("site")))
		"decree": return "诏令" + M.site_name(state, Kit.to_str(a.get("site")))
		"settle": return "安民" + M.site_name(state, Kit.to_str(a.get("site")))
		"raid": return "劫掠" + M.site_name(state, Kit.to_str(a.get("site")))
		"cast": return "施术[%s]%s" % [
			"落雷" if Kit.to_str(a.get("spell")) == "thunder" else "慑魂",
			M.site_name(state, Kit.to_str(a.get("site")))]
		"diplo": return "外交·%s" % Kit.FNAME.get(Kit.to_str(a.get("target")), "")
		# 【0 耗动作】调遣与技能点：不占行动点，但同样排进 myActs 随回合提交
		"appoint":
			var sid := Kit.to_str(a.get("site"))
			return "调遣%s→%s" % [cmd_name(state, Kit.to_str(a.get("commander"))),
				M.site_name(state, sid) if sid != "" else "回都待命"]
		"skillup":
			var cn: Dictionary = {"atk": "攻", "def": "防", "plan": "计", "log": "后"}
			return "点拨%s·%s" % [cmd_name(state, Kit.to_str(a.get("commander"))),
				Kit.to_str(cn.get(Kit.to_str(a.get("stat")), "?"))]
	return t


## 将领 id → 姓名（从快照查；查不到就原样返回 id，便于排查）
static func cmd_name(state: Dictionary, cmd_id: String) -> String:
	var all: Dictionary = state.get("commanders", {}) as Dictionary
	for k: Variant in all.keys():
		for c: Variant in all[k] as Array:
			var d: Dictionary = c as Dictionary
			if Kit.to_str(d.get("id")) == cmd_id:
				return Kit.to_str(d.get("name"))
	return cmd_id
