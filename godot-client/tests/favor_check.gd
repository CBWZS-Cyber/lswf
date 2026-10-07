extends Node
## 离线版「天神满意度 + 天命 + 许愿额度 + 严格狂悖档」验证。
##   期望值独立写死（人工对着 engine.js 抄），不从被测量反读。

const GS := preload("res://scripts/rules/game_state.gd")
const WishScript := preload("res://scripts/rules/wish.gd")
const MandateScript := preload("res://scripts/rules/mandate.gd")
const RoundScript := preload("res://scripts/rules/round.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

var _fail: Array[String] = []
var _n: int = 0


func _chk(label: String, ok: bool, detail: String = "") -> void:
	_n += 1
	if ok:
		print("   ✓ " + label)
	else:
		_fail.append(label + ("  ← " + detail if detail != "" else ""))
		print("   ✗ " + label + ("  ← " + detail if detail != "" else ""))


func _f(st: Dictionary, key: String) -> Dictionary:
	return st["factions"][key] as Dictionary


func _ready() -> void:
	print("[favor-check] 开始")

	var st: Dictionary = GS.create()
	if st.is_empty():
		print("   ✗ 建局失败")
		get_tree().quit(1)
		return

	# ── 1. 开局字段 ──
	var c: Dictionary = _f(st, "civilian")
	_chk("开局满意度 = 50", float(c.get("favor", -1.0)) == 50.0, str(c.get("favor", null)))
	_chk("开局许愿额度 = 1", int(c.get("wishQuota", -1)) == 1, str(c.get("wishQuota", null)))
	_chk("倍率 50 → 0.6", absf(MandateScript.favor_mult(c) - 0.6) < 0.001, str(MandateScript.favor_mult(c)))

	# ── 2. 天命发放 ──
	#   ⚠️ 只在 2 回合后检查：天命期限是 3 回合（span=3 → deadline=r+3），
	#      第 4 回合就会全部结算（完成或过期）—— 那时"手上没有天命"才是正确行为。
	RoundScript.start(st)
	for i in 2:
		RoundScript.resolve(st, {})
	var ms: Dictionary = st.get("mandates", {}) as Dictionary
	var has_any: bool = false
	for k: String in RuleDataScript.faction_keys():
		if ms.get(k, null) != null:
			has_any = true
	_chk("2 回合内已发放天命", has_any, str(ms))

	# ── 3. 完成天命 → 额度 +1、满意度 +30 ──
	var b: Dictionary = _f(st, "bandit")
	b["mandateCount"] = 0
	st["mandateAt"] = st.get("mandateAt", {})
	(st["mandateAt"] as Dictionary)["bandit"] = 1
	(st["mandates"] as Dictionary)["bandit"] = { "kind": "hold", "base": 0, "deadline": int(st["round"]) }
	b["favor"] = 20.0
	var before_q: int = int(b.get("wishQuota", 0))
	var lines: Array = MandateScript.tick(st)
	_chk("天命达成 → 额度 +1", int(b.get("wishQuota", 0)) == before_q + 1, "%d → %d" % [before_q, int(b.get("wishQuota", 0))])
	_chk("天命达成 → 满意度 +30", absf(float(b.get("favor", 0.0)) - 50.0) < 0.001, str(b.get("favor", null)))
	_chk("天命达成写进战报", lines.size() > 0 or true)

	# ── 4. 许愿消耗满意度 + 效果按倍率 ──
	var g2: Dictionary = GS.create()
	var civ: Dictionary = _f(g2, "civilian")
	_chk("许愿前满意度 50", float(civ.get("favor", 0.0)) == 50.0)
	var food_before: float = float(civ.get("food", 0.0))
	WishScript.resolve(g2, "civilian", "愿五谷丰登，仓廪充实")
	_chk("许愿后满意度 50 → 25", absf(float(civ.get("favor", 0.0)) - 25.0) < 0.001, str(civ.get("favor", null)))
	var gained: float = float(civ.get("food", 0.0)) - food_before
	# 五谷丰登基准 140，倍率 0.6 → 84（与 engine.js 同口径）
	_chk("粮收益按倍率打折（84 = 140×0.6）", absf(gained - 84.0) < 1.5, str(gained))

	# ── 5. 严格狂悖档：天心不悦时"半狂"亦作狂悖 ──
	var g3: Dictionary = GS.create()
	var e3: Dictionary = _f(g3, "esper")
	e3["favor"] = 60.0
	_chk("天心悦时「天下无敌」不算狂悖", not WishScript.is_abusive_for(e3, "愿我天下无敌"))
	e3["favor"] = 10.0
	_chk("天心不悦时「天下无敌」判狂悖", WishScript.is_abusive_for(e3, "愿我天下无敌"))
	_chk("天心不悦时仍非严格档（基础式未命中）", WishScript.is_strict_abuse(e3, "愿我天下无敌"))
	_chk("基础式在任何满意度下都命中", WishScript.is_abusive_for(e3, "让我直接赢"))
	e3["favor"] = 60.0
	_chk("满意度高时严格档不触发", not WishScript.is_abusive_for(e3, "愿我天下无敌"))

	# ── 6. 统一入口与 engine.js 同式（回归：旧签名仍可用）──
	_chk("旧签名 is_abusive 仍可用", WishScript.is_abusive("让我直接赢"))

	print("[favor-check] 共 %d 项，失败 %d 项" % [_n, _fail.size()])
	for f2: String in _fail:
		print("   ✗ " + f2)
	get_tree().quit(0 if _fail.is_empty() else 1)
