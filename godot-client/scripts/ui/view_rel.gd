extends RefCounted
## 五方好感度矩阵 —— 与网页版 index.html 的 renderRel() 同口径。
##
## 【为什么需要】好感度是外交（结盟 / 称臣 / 离间 / 威慑 / 宣战）唯一的量化依据。
##   原先 Godot 端只在规则层（wish.gd / rule_util.gd）读它，界面上完全不显示 ——
##   玩家做外交决策时等于盲选；而网页版一直有这块，两端不一致。
##
## 【数据源】快照顶层 `rel`：`rel[a][b]` ∈ [-100, 100]，由引擎 setRel/addRel 唯一写入、天然对称。
##   展示取 (a→b) 自身值；若某次改动引入不对称，此处**不静默抹平**（与网页版同一口径）。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 色阶：背景 / 文字。与网页版 CSS 的 .rel-ally/.rel-warm/.rel-neutral/.rel-cold 完全同值，
##   保证两端观感一致（文字色为深色落浅底，见网页版 rel-cell 一族）。
const STYLES: Array = [
	{"bg": "#d9efdc", "fg": "#1f6b3a", "word": "盟友"},
	{"bg": "#eaf4e2", "fg": "#4a7a33", "word": "友好"},
	{"bg": "#f2efe6", "fg": "#6f695c", "word": "中立"},
	{"bg": "#fbe9e3", "fg": "#a8562f", "word": "冷淡"},
]
const STYLE_WORST: Dictionary = {"bg": "#f6d8d4", "fg": "#a02a22", "word": "仇敌"}
const STYLE_SELF: Dictionary = {"bg": "#e6e2d6", "fg": "#a9a49a", "word": ""}
const STYLE_HEAD: Dictionary = {"bg": "#ffffff", "fg": "#2c2a26", "word": ""}
const STYLE_ROWHEAD: Dictionary = {"bg": "#f7f4ec", "fg": "#2c2a26", "word": ""}

const CELL_GAP: int = 2


## 阈值与网页版 relClass()/relWord() 完全一致
static func style_of(v: int) -> Dictionary:
	if v >= 60:
		return STYLES[0]
	if v >= 20:
		return STYLES[1]
	if v > -20:
		return STYLES[2]
	if v > -60:
		return STYLES[3]
	return STYLE_WORST


## 势力名首字（右栏只有 340px，全名放不下；行头用全名、表头用首字）
static func _short(key: String) -> String:
	return Kit.to_str(Kit.FNAME.get(key, key)).substr(0, 1)


static func _num(v: int) -> String:
	return ("+" if v > 0 else "") + str(v)


## 一格：带底色的小方块。size_flags_horizontal = EXPAND_FILL 保证**同一排等宽**。
static func _cell(text: String, st: Dictionary, bold: bool = false) -> Control:
	var p := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(String(st["bg"]))
	sb.set_corner_radius_all(5)
	sb.content_margin_left = 2
	sb.content_margin_right = 2
	sb.content_margin_top = 3
	sb.content_margin_bottom = 3
	p.add_theme_stylebox_override("panel", sb)
	p.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var l: Label = Kit.make_label(text, Kit.FS_MICRO, bold, String(st["fg"]))
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	p.add_child(l)
	return p


static func render(ui: Dictionary, state: Dictionary) -> void:
	var box: Node = ui.rel_box
	Kit.clear(box)
	var rel: Dictionary = state.get("rel", {}) as Dictionary
	var me: String = Kit.to_str(state.get("yourFaction"))

	box.add_child(_head_row(me))
	for a: Variant in Kit.FKEYS:
		box.add_child(_data_row(String(a), rel, me))
	box.add_child(_summary(rel, me))


static func _head_row(me: String) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", CELL_GAP)
	row.add_child(_cell("＼", STYLE_SELF))
	for f: Variant in Kit.FKEYS:
		var k: String = String(f)
		row.add_child(_cell(_short(k) + ("★" if k == me else ""),
			{"bg": "#ffffff", "fg": Kit.faction_color(k), "word": ""}, true))
	return row


static func _data_row(a: String, rel: Dictionary, me: String) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", CELL_GAP)
	row.add_child(_cell(Kit.to_str(Kit.FNAME.get(a, a)),
		{"bg": "#f7f4ec", "fg": Kit.faction_color(a), "word": ""}, true))
	var ra: Dictionary = rel.get(a, {}) as Dictionary
	for b: Variant in Kit.FKEYS:
		var k: String = String(b)
		if k == a:
			row.add_child(_cell("—", STYLE_SELF))
			continue
		row.add_child(_cell(_num(Kit.to_int(ra.get(k))), style_of(Kit.to_int(ra.get(k)))))
	return row


## 我方最亲近 / 最敌视 —— 与网页版 relTips 同口径（只取本方那一行）
static func _summary(rel: Dictionary, me: String) -> Control:
	var l: Label = Kit.make_label("", Kit.FS_CAPTION, false, Kit.INK2)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	if me == "":
		l.text = "选择势力后，这里会显示你与四方的好感摘要。"
		return l
	var rm: Dictionary = rel.get(me, {}) as Dictionary
	var best_k: String = ""
	var worst_k: String = ""
	var best_v: int = -999
	var worst_v: int = 999
	for f: Variant in Kit.FKEYS:
		var k: String = String(f)
		if k == me:
			continue
		var v: int = Kit.to_int(rm.get(k))
		if v > best_v:
			best_v = v
			best_k = k
		if v < worst_v:
			worst_v = v
			worst_k = k
	if best_k == "":
		l.text = "暂无外交关系。"
		return l
	l.text = "最亲近 %s（%s %s）· 最敌视 %s（%s %s）" % [
		Kit.to_str(Kit.FNAME.get(best_k, best_k)), _num(best_v), String(style_of(best_v)["word"]),
		Kit.to_str(Kit.FNAME.get(worst_k, worst_k)), _num(worst_v), String(style_of(worst_v)["word"])]
	return l
