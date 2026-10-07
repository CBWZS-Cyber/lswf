extends RefCounted
## 联机大厅（点「联机模式」后进入的界面）。
##
## 从 main.gd 拆出，并把原来的「通栏单行堆叠」重做成**居中卡片**：
##   标题块 → 分隔线 → 左右两栏（创建房间 / 加入房间）→ 分隔线
##   → 规则摘要（按势力分行的浅底小表）→ 已锁定服务器小字
##
## 【为什么不给玩家填服务器地址】官方地址已锁定在 main.gd 的 SERVER_URL 常量里，
##   再让人填只会徒增误操作 —— 这里只做只读展示。
##
## 返回 `{ "root", "name_edit", "code_edit" }`，由 main.gd 挂进场景树并接按钮回调
##   （本模块**不持有** main 的引用，保持无状态、可单独渲染验证）。

const Kit := preload("res://scripts/ui/ui_kit.gd")

const CARD_W := 760               # 卡片内容宽度（同时决定规则表的折行宽度）
const ACCENT_CREATE := "#8c3b2b"  # 主行动：绛红（印章色）
const ACCENT_JOIN := "#37655a"    # 次行动：墨绿
const HINT_BG := "#faf9f4"
const HINT_BORDER := "#e6e1d6"

## 胜利条件（按势力分行 —— 比原来一大段灰字好读得多）
const RULES: Array = [
	["civilian", "占 ≥4 城 · 声望 ≥85"],
	["bandit", "占 ≥4 城 · 金 ≥345 · 武 ≥200"],
	["esper", "据 ≥3 秘境 · 精神上限 ≥150"],
	["merchant", "占 ≥4 城（含商港）· 金 ≥430 · 武 ≥480 · 银票 ≥18"],
	["royalist", "占 ≥4 城（含旧都）· 声望 ≥50"],
]


static func build(server_url: String, on_create: Callable, on_join: Callable) -> Dictionary:
	var card: PanelContainer = Kit.make_card()
	card.size_flags_horizontal = Control.SIZE_SHRINK_CENTER

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 14)
	v.custom_minimum_size = Vector2(CARD_W, 0)
	card.add_child(v)

	# ── 标题块 ──
	var head := VBoxContainer.new()
	head.add_theme_constant_override("separation", 7)
	head.add_child(Kit.make_title("联机对局", 26))
	head.add_child(_accent_bar())
	head.add_child(Kit.make_center_hint("创建房间当房主，或输入房间码加入同学的房间"))
	v.add_child(head)
	v.add_child(Kit.hline())

	# ── 左右两栏：创建 / 加入 ──
	# 【命名提示·2026-10-07】原先这里 `name_edit.text = "玩家"` **预填**了「玩家」——
	#   于是所有人默认同名，玩家根本意识不到"名字要自己填"，进局后满桌都是「玩家」。
	#   改为留空 + 输入框下一行小字说明；服务端对空/「玩家」/「房主」一律按加入顺序发号。
	var name_edit: LineEdit = Kit.make_line_edit("输入昵称，如 李想", 300)
	var name_box := VBoxContainer.new()
	name_box.add_theme_constant_override("separation", Kit.SP_1)
	name_box.add_child(name_edit)
	name_box.add_child(Kit.make_label("建议填一个（留空则显示为「玩家N号」）",
		Kit.FS_MICRO, false, Kit.INK3))
	var code_edit: LineEdit = Kit.make_line_edit("ABCDE", 160, 18)
	code_edit.alignment = HORIZONTAL_ALIGNMENT_CENTER
	code_edit.max_length = 8

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 22)
	row.add_child(_column("创建房间", "设好昵称后开房，把房间码发给同学",
		name_box, Kit.make_cta_btn("创建房间", on_create, ACCENT_CREATE)))
	row.add_child(Kit.vline())
	row.add_child(_column("加入房间", "输入房主给的房间码（昵称同样在左侧填写）",
		code_edit, Kit.make_cta_btn("加入", on_join, ACCENT_JOIN)))
	v.add_child(row)

	# ── 规则摘要 + 服务器只读提示 ──
	v.add_child(Kit.hline())
	v.add_child(_rules_card())
	v.add_child(Kit.make_center_hint(
		"已锁定服务器：%s（自动连接，无需填写）" % _pretty(server_url), 11, "#8d8878"))

	return {"root": card, "name_edit": name_edit, "code_edit": code_edit}


## 印章色短横线（标题下的点缀，居中）
static func _accent_bar() -> ColorRect:
	var r := ColorRect.new()
	r.color = Color(ACCENT_CREATE)
	r.custom_minimum_size = Vector2(56, 3)
	r.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	return r


## 一栏：小标题 + 说明 + 输入框 + 撑满宽度的按钮
static func _column(title: String, hint: String, field: Control, btn: Button) -> VBoxContainer:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 7)
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.add_child(Kit.make_label(title, 16, true))
	v.add_child(Kit.make_label(hint, 11, false, Kit.INK2))
	v.add_child(field)
	v.add_child(btn)
	return v


## 规则摘要：浅底小卡 + 分势力两列表（势力名用势力色）
static func _rules_card() -> PanelContainer:
	var p := Kit.make_panel(HINT_BG, HINT_BORDER, 10, 1)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 7)
	p.add_child(v)

	v.add_child(Kit.make_label("规则摘要 · 任一方达成即胜 · 每方每回合 3 行动点", 12, false, Kit.INK))
	var g := GridContainer.new()
	g.columns = 2
	g.add_theme_constant_override("h_separation", 14)
	g.add_theme_constant_override("v_separation", 4)
	for item: Variant in RULES:
		var row: Array = item as Array
		var key: String = String(row[0])
		g.add_child(Kit.make_label(String(Kit.FNAME.get(key, key)), 12, true,
			Kit.faction_color(key)))
		g.add_child(Kit.make_label(String(row[1]), 12, false, Kit.INK2))
	v.add_child(g)
	return p


## "ws://39.105.223.8:3000/" → "39.105.223.8:3000"（别把协议前缀糊给玩家看）
static func _pretty(url: String) -> String:
	return url.replace("ws://", "").replace("wss://", "").trim_suffix("/")
