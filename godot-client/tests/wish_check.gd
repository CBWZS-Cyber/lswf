extends Node
## 许愿·正则版 —— 跨实现一致性检查（Godot 侧）
##
## 读**与 JS 侧同一份**语料 data/wish_corpus.json，跑本工程的 Wish.resolve，
## 按 `WD<TAB>fac<TAB>text<TAB>type` 逐行输出，由外层脚本与 JS 侧结果比对。
##
## 为什么要跨实现比对：wish.gd 是 engine.js 的移植，两边分叉会让
## 「联机兜底」与「离线对局」对同一个愿望给出不同结果 —— 这是最难被发现的一类缺陷。

const WishScript := preload("res://scripts/rules/wish.gd")
const GameStateScript := preload("res://scripts/rules/game_state.gd")

const CORPUS_PATH: String = "res://data/wish_corpus.json"


func _ready() -> void:
	if not FileAccess.file_exists(CORPUS_PATH):
		push_error("读不到 %s（请先跑 tools/make_wish_corpus.py）" % CORPUS_PATH)
		get_tree().quit(1)
		return
	var raw: String = FileAccess.get_file_as_string(CORPUS_PATH)
	var parsed: Variant = JSON.parse_string(raw)
	if typeof(parsed) != TYPE_ARRAY:
		push_error("语料 JSON 解析失败")
		get_tree().quit(1)
		return

	var n: int = 0
	for item: Variant in parsed as Array:
		var d: Dictionary = item as Dictionary
		var st: Dictionary = GameStateScript.create()
		st["status"] = GameStateScript.STATUS_PLAYING
		var res: Dictionary = WishScript.resolve(st, String(d.get("fac", "")), String(d.get("text", "")))
		print("WD\t%s\t%s\t%s" % [String(d.get("fac", "")), String(d.get("text", "")), String(res.get("type", ""))])
		n += 1
	print("[wish-check] 已跑 %d 条" % n)

	# ── 专项：流亡（无城）者许愿夺城，必须真能拿到城 ──
	#   规则本体 adjOk() 给了流亡者「可直取天下任一城」的豁免，许愿层若没有同款豁免，
	#   流亡者（owned 为空 → 相邻判定恒假）许愿夺城会 100% 失败，与规则自相矛盾。
	var st2: Dictionary = GameStateScript.create()
	st2["status"] = GameStateScript.STATUS_PLAYING
	for s2: Variant in st2.get("sites", []) as Array:
		var d2: Dictionary = s2 as Dictionary
		var o2: Variant = d2.get("owner", null)
		if o2 != null and String(o2) == "civilian":
			d2["owner"] = null
	var before: int = GameStateScript.owned_count(st2, "civilian")
	var res2: Dictionary = WishScript.resolve(st2, "civilian", "愿夺回一城以图恢复")
	var after: int = GameStateScript.owned_count(st2, "civilian")
	var ok: bool = after > before
	print("[wish-check] 流亡夺城：占城 %d → %d，归类 %s  %s" % [before, after, String(res2.get("type", "")), "通过" if ok else "失败"])
	if not ok:
		get_tree().quit(1)
		return
	get_tree().quit(0)
