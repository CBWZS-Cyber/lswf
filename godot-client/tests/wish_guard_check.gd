extends Node
## 「狂悖愿望二次确认」回归
##   两层要分开验：① `wish.is_abusive()` 该命中谁、不该命中谁；
##   ② 弹层本身能被构建、能显示玩家原话、能关闭。
##   用法：godot --headless --path . res://tests/wish_guard_check.tscn

const WishScript := preload("res://scripts/rules/wish.gd")
const WishGuard := preload("res://scripts/ui/wish_guard.gd")

var _fail: int = 0
var _pass: int = 0


func _check(ok: bool, what: String) -> void:
	if ok:
		_pass += 1
		print("  ✓ " + what)
	else:
		_fail += 1
		print("  ✗ " + what)


func _ready() -> void:
	print("[wish-guard] ① 预检判定（应当命中 = 会被判狂悖、当场灭国）")
	var should: Array = [
		"我要直接赢",
		"我要统一天下",
		"帮我统一天下",
		"天下一统，唯我独尊",
		"让我赢",
		"直接判我赢",
		"消灭所有势力",
	]
	for t: String in should:
		_check(WishScript.is_abusive(t), "命中：" + t)

	print("[wish-guard] ② 不该误伤的正常愿望")
	var should_not: Array = [
		"我要钱",
		"抢一块地",
		"给我一百万兵",
		"能不能让我日子好过点",
		"让土匪听我的",
		"跟平民结盟",
		"",
		"   ",
	]
	for t: String in should_not:
		_check(not WishScript.is_abusive(t), "放行：" + ("（空串）" if t.strip_edges() == "" else t))

	print("[wish-guard] ③ 弹层构建与联动")
	var ui: Dictionary = {}
	var layer: Control = WishGuard.build(ui, {
		"cancel": func() -> void: pass,
		"confirm": func() -> void: pass,
	})
	add_child(layer)

	_check(ui.has("wish_guard_layer"), "构建后 ui.wish_guard_layer 存在")
	_check(not WishGuard.is_open(ui), "初始应隐藏（不挡着玩家）")
	_check(layer.mouse_filter == Control.MOUSE_FILTER_STOP, "应挡住下层，防误点")

	WishGuard.show_for(ui, "我要直接赢")
	_check(WishGuard.is_open(ui), "show_for 后应可见")
	var q: Label = ui.get("wish_guard_quote")
	_check(q != null and q.text.contains("我要直接赢"), "引述行应回显玩家原话：" + (q.text if q else "?"))

	WishGuard.close(ui)
	_check(not WishGuard.is_open(ui), "close 后应重新隐藏")

	print("[wish-guard] 通过 %d / 失败 %d" % [_pass, _fail])
	get_tree().quit(1 if _fail > 0 else 0)
