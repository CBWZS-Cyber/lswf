extends RefCounted
## 经济与内政类动作（对应 engine.js 的 applyActions 中同名分支）：
##   produce 征粮 / recruit 募兵 / train 练兵 / hire 雇佣兵 / defend 巡防 / build 建设
##
## 约定：每个动作返回 `RuleUtil.result(lines, ap_cost)`。
##   动作未成立时 `ap_cost = 0` —— **不白扣行动点**（与 engine.js 的 `continue` 语义一致）。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 练兵的成本产出比（供报告/UI 引用，避免各处硬编码 4.5）
const TRAIN_WEAPON_PER_GOLD: float = 4.5
## 雇佣兵的成本产出比（商盟专属）
const HIRE_WEAPON_PER_GOLD: float = 1.0


## 征粮：粮 +20
static func produce(st: Dictionary, fac: String, _act: Dictionary) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(st, fac)
	f["food"] = float(f.get("food", 0.0)) + 20.0
	return RuleUtil.result([], 1)


## 募兵：人口 +30、粮 -15
static func recruit(st: Dictionary, fac: String, _act: Dictionary) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(st, fac)
	f["pop"] = float(f.get("pop", 0.0)) + 30.0
	f["food"] = float(f.get("food", 0.0)) - 15.0
	return RuleUtil.result([], 1)


## 练兵：武 +45、金 -10（4.5 武/金，全场效率最高的军备手段）
static func train(st: Dictionary, fac: String, _act: Dictionary) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(st, fac)
	f["weapon"] = float(f.get("weapon", 0.0)) + 45.0
	f["gold"] = float(f.get("gold", 0.0)) - 10.0
	return RuleUtil.result([], 1)


## 雇佣兵：【商盟专属】金 -50、武 +50。
##   engine.js 原先无势力校验，任何势力都能雇（保皇党 AI 还专门雇 = 白烧金）。
##   1.0 武/金 对比练兵的 4.5 武/金，故只有"金极充裕、AP 才是瓶颈"的商盟用它才理性。
static func hire(st: Dictionary, fac: String, _act: Dictionary) -> Dictionary:
	var lines: Array[String] = []
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = String(f.get("name", fac))
	if fac != "merchant":
		lines.append("%s非商盟，无从雇佣兵" % fname)
		return RuleUtil.result_lines(lines)
	if float(f.get("gold", 0.0)) >= 50.0:
		f["gold"] = float(f.get("gold", 0.0)) - 50.0
		f["weapon"] = float(f.get("weapon", 0.0)) + 50.0
		lines.append("%s雇佣兵（武+50，金-50）" % fname)
		return RuleUtil.result(lines, 1)
	lines.append("%s雇佣兵失败：金不足" % fname)
	return RuleUtil.result_lines(lines)


## 巡防：己方地块的临时防御 +10（defBonus 每回合清零，故只是当回合的加固）
static func defend(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty() or not RuleUtil.is_owner(s, fac):
		return RuleUtil.result_lines([])
	s["defBonus"] = int(s.get("defBonus", 0)) + 10
	var lines: Array[String] = ["%s巡防%s，防御 +10" % [_fname(st, fac), String(s.get("name", ""))]]
	return RuleUtil.result(lines, 1)


## 建设：己方地块产出 +10（按 粮 → 金 → 武 的顺序取第一个存在的）
static func build(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty() or not RuleUtil.is_owner(s, fac):
		return RuleUtil.result_lines([])
	var out: Dictionary = s.get("output", {}) as Dictionary
	if out.has("food"):
		out["food"] = int(out["food"]) + 10
	elif out.has("gold"):
		out["gold"] = int(out["gold"]) + 10
	elif out.has("weapon"):
		out["weapon"] = int(out["weapon"]) + 10
	var lines: Array[String] = ["%s建设%s，产出 +10" % [_fname(st, fac), String(s.get("name", ""))]]
	return RuleUtil.result(lines, 1)


## 本势力的显示名
static func _fname(st: Dictionary, fac: String) -> String:
	return String(GameStateScript.faction(st, fac).get("name", fac))
