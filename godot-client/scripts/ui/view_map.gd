extends RefCounted
## 地图视图：把 16 个据点按真实 x/y 画在「乱世版图」面板上，边框按占有方上色。
##
## 从 main.gd 拆出（原文件 903 行）。这一块是**只读 + 无回调**的，拆分风险最低：
##   输入只有 ui（节点引用）与 state（快照），输出只有界面变化。
##
## 坐标来源：rulebook.json 里各据点的 x/y（620×460 画布），卡片按中心对齐。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 设计画布（rulebook.json 里各据点 x/y 就是按这个尺寸给的）
const DESIGN := Vector2(620, 460)
const CARD_SIZE := Vector2(96, 54)
const CARD_HALF := Vector2(48, 27)
## 有主 / 无主 两种卡面底色
const CARD_BG_OWNED := "#ffffff"
const CARD_BG_NEUTRAL := "#f7f4ec"


## [param s] 缩放系数：按可用版面等比放大/缩小整张地图。
## ⚠️ 这里**重算尺寸与字号**而不是设 `Control.scale` —— 后者是位图式变换，
##   放大地图会把字拉糊；重算才保证文字始终按真实字号锐利渲染。
static func render(ui: Dictionary, state: Dictionary, s: float = 1.0) -> void:
	var area: Control = ui.map_area
	Kit.clear(area)
	var scale: float = maxf(s, 0.3)
	area.custom_minimum_size = DESIGN * scale
	var card_size: Vector2 = CARD_SIZE * scale
	var name_fs: int = maxi(int(round(12.0 * scale)), 10)
	var sub_fs: int = maxi(int(round(10.0 * scale)), 9)

	for item: Variant in state.get("sites", []) as Array:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var site: Dictionary = item as Dictionary
		var owner: String = Kit.to_str(site.get("owner"))
		var col: String = Kit.faction_color(owner)
		var card := Kit.make_panel(CARD_BG_OWNED if owner != "" else CARD_BG_NEUTRAL, col, 8, 2)
		card.custom_minimum_size = card_size
		card.size = card_size
		card.tooltip_text = "%s ｜ 占据：%s ｜ 防御：%d ｜ %s" % [
			Kit.to_str(site.get("name")), Kit.faction_name(owner),
			Kit.to_int(site.get("defense")), Kit.to_str(site.get("role"))]

		var box := VBoxContainer.new()
		box.add_theme_constant_override("separation", 0)
		card.add_child(box)

		var secret_mark: String = "秘" if site.get("secret", false) == true else ""
		box.add_child(Kit.make_label("%s%s" % [Kit.to_str(site.get("name")), secret_mark],
			name_fs, true))
		box.add_child(Kit.make_label(Kit.faction_name(owner), sub_fs, false, Kit.INK2))
		box.add_child(Kit.make_label("防御 %d" % Kit.to_int(site.get("defense")),
			sub_fs, false, Kit.INK2))

		# 快照下发的 defense 来自引擎的 siteDef()（含本据根基与永久偏移），是战斗真值 ——
		# 旧版 server.js 少算了 settled，曾让旧都显示 320 而实际按 460 结算。
		card.position = Vector2(Kit.to_float(site.get("x")) * scale - card_size.x * 0.5,
			Kit.to_float(site.get("y")) * scale - card_size.y * 0.5)
		area.add_child(card)
