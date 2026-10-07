extends RefCounted
## 回合开销与持续状态（对应 engine.js 的 productionAndEvents 中段）。
##   附庸纳贡 → 驻防开销 → 耗粮（人口饿死） → 天道诅咒 → 傀儡纳贡
##
## 顺序不可调换：驻防开销在耗粮之前结算，故"地盘多"先吃掉粮、再算人口口粮，
## 直接决定了"广占 vs 精耕"的取舍曲线（这是原设计的核心张力之一）。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

## 附庸每回合向宗主纳贡
const VASSAL_TRIBUTE: float = 10.0
## 驻防开销：前 2 块地豁免，超出部分每块 粮 8 / 金 6
const UPKEEP_FREE_SITES: int = 2
const UPKEEP_FOOD_PER_SITE: float = 8.0
const UPKEEP_GOLD_PER_SITE: float = 6.0
## 耗粮：每点人口吃 0.1 粮；断粮则按缺口的一半饿死人口
const FOOD_PER_POP: float = 0.1
const STARVE_DIVISOR: float = 2.0
## 天道诅咒每回合：人口 -25、武力 -10
const CURSE_POP_LOSS: float = 25.0
const CURSE_WEAPON_LOSS: float = 10.0
## 傀儡纳贡：最多 15 金 / 20 粮，且不超过其存量 15%
const PUPPET_GOLD_CAP: float = 15.0
const PUPPET_FOOD_CAP: float = 20.0
const PUPPET_RATE: float = 0.15


## 结算基础开销与持续状态（**不含傀儡纳贡**——它在事件之后结算，见 puppet_tribute()）。返回战报行。
static func settle(st: Dictionary) -> Array[String]:
	var lines: Array[String] = []
	_vassal_tribute(st)
	_upkeep(st)
	_starvation(st)
	_curses(st, lines)
	return lines


## 附庸纳贡：附庸有余粮余财才纳（不足则少纳或不纳）
static func _vassal_tribute(st: Dictionary) -> void:
	var vassal: Dictionary = st.get("vassal", {}) as Dictionary
	for v: Variant in vassal.keys():
		var lord: String = String(vassal[v])
		var vf: Dictionary = GameStateScript.faction(st, String(v))
		var lf: Dictionary = GameStateScript.faction(st, lord)
		if vf.is_empty() or lf.is_empty():
			continue
		if float(vf.get("gold", 0.0)) >= VASSAL_TRIBUTE:
			vf["gold"] = float(vf.get("gold", 0.0)) - VASSAL_TRIBUTE
			lf["gold"] = float(lf.get("gold", 0.0)) + VASSAL_TRIBUTE
		if float(vf.get("food", 0.0)) >= VASSAL_TRIBUTE:
			vf["food"] = float(vf.get("food", 0.0)) - VASSAL_TRIBUTE
			lf["food"] = float(lf.get("food", 0.0)) + VASSAL_TRIBUTE


## 【驻防开销】地盘越多守土越贵：前 2 块豁免，超出部分每块 粮 8 / 金 6。
##   粮扣到只剩 5 为止（保底不饿死），金扣到 0 为止。明细写入 st.upkeep 供 UI 展示。
static func _upkeep(st: Dictionary) -> void:
	var details: Dictionary = {}
	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.is_empty() or f.get("alive", true) == false:
			continue
		var n: int = RuleUtil.count_owned(st, key, false)
		if n <= UPKEEP_FREE_SITES:
			continue
		var bill: int = n - UPKEEP_FREE_SITES
		var food_due: float = float(bill) * UPKEEP_FOOD_PER_SITE
		var gold_due: float = float(bill) * UPKEEP_GOLD_PER_SITE
		var food_paid: float = minf(food_due, maxf(0.0, float(f.get("food", 0.0)) - 5.0))
		var gold_paid: float = minf(gold_due, maxf(0.0, float(f.get("gold", 0.0))))
		f["food"] = float(f.get("food", 0.0)) - food_paid
		f["gold"] = float(f.get("gold", 0.0)) - gold_paid
		details[key] = "粮-%d 金-%d" % [roundi(food_paid), roundi(gold_paid)]
	st["upkeep"] = details


## 耗粮：断粮则按缺口的一半饿死人口
static func _starvation(st: Dictionary) -> void:
	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.is_empty():
			continue
		var eat: float = float(f.get("pop", 0.0)) * FOOD_PER_POP
		var food: float = float(f.get("food", 0.0)) - eat
		if food < 0.0:
			var loss: float = ceil(-food / STARVE_DIVISOR)
			f["pop"] = maxf(0.0, float(f.get("pop", 0.0)) - loss)
			food = 0.0
		f["food"] = food


## 天道诅咒：每回合折损，到期自动解除；已出局者的诅咒直接清掉
static func _curses(st: Dictionary, lines: Array[String]) -> void:
	var curses: Dictionary = st.get("curses", {}) as Dictionary
	for key: Variant in curses.keys().duplicate():
		var k: String = String(key)
		var c: Dictionary = curses[k] as Dictionary
		var f: Dictionary = GameStateScript.faction(st, k)
		if f.is_empty() or f.get("alive", true) == false:
			curses.erase(k)
			continue
		f["pop"] = maxf(0.0, float(f.get("pop", 0.0)) - CURSE_POP_LOSS)
		f["weapon"] = maxf(0.0, float(f.get("weapon", 0.0)) - CURSE_WEAPON_LOSS)
		var turns: int = int(c.get("turns", 0))
		lines.append("[天道诅咒] %s遭天谴缠身（人口 -%d、武 -%d），尚余 %d 回合" % [
			String(f.get("name", k)), int(CURSE_POP_LOSS), int(CURSE_WEAPON_LOSS), turns - 1])
		c["turns"] = turns - 1
		if turns - 1 <= 0:
			curses.erase(k)


## 傀儡纳贡：被夺舍者每回合向控制者进贡（上限 15 金 / 20 粮，且不超过存量 15%）。
##   **必须在随机事件之后调用** —— engine.js 里它在事件之后，而事件会改变金粮，
##   顺序颠倒会让纳贡基数与引擎不一致。
static func puppet_tribute(st: Dictionary) -> Array[String]:
	var lines: Array[String] = []
	var puppets: Dictionary = st.get("puppets", {}) as Dictionary
	for key: Variant in puppets.keys():
		var k: String = String(key)
		var p: Dictionary = puppets[k] as Dictionary
		var pf: Dictionary = GameStateScript.faction(st, k)
		var cf: Dictionary = GameStateScript.faction(st, String(p.get("by", "")))
		if pf.is_empty() or cf.is_empty() or pf.get("alive", true) == false:
			continue
		var tg: float = minf(PUPPET_GOLD_CAP, floor(float(pf.get("gold", 0.0)) * PUPPET_RATE))
		var tf: float = minf(PUPPET_FOOD_CAP, floor(float(pf.get("food", 0.0)) * PUPPET_RATE))
		pf["gold"] = float(pf.get("gold", 0.0)) - tg
		cf["gold"] = float(cf.get("gold", 0.0)) + tg
		pf["food"] = float(pf.get("food", 0.0)) - tf
		cf["food"] = float(cf.get("food", 0.0)) + tf
		lines.append("[傀儡] %s向%s纳贡（金-%d 粮-%d），为其所制" % [
			String(pf.get("name", k)), String(cf.get("name", "")), int(tg), int(tf)])
	return lines
