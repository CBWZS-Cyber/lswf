extends RefCounted
## 随机事件（对应 engine.js 的 productionAndEvents 后段的「每势力事件」与「保皇党忠臣」）。
##
## 事件效果**不是手抄的**：rulebook.json 里的 events 由 tools/extract_rulebook.js
## 用"拿沙包跑一遍 engine.js 的 apply 闭包、看哪个字段变了"反解而来，故与引擎一致。
##
## 【已知】事件幅度（粮 ±20~25、金 +20、人口 ±15~30、声望 +3）相对基础产能属噪声级，
##   实测 300 局对胜负分布几乎无影响 —— 这是原设计"靠决策而非运气"的体现。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

## 保皇党忠臣来投的概率与人口增益
const ROYALIST_LOYALIST_CHANCE: float = 0.3
const ROYALIST_LOYALIST_POP: float = 20.0


## 掷本回合的事件。返回战报行。
static func roll(st: Dictionary) -> Array[String]:
	var lines: Array[String] = []
	var events: Array[Dictionary] = RuleDataScript.events()
	if events.is_empty():
		return lines

	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.is_empty() or float(f.get("pop", 0.0)) <= 0.0:
			continue
		# engine.js 用 EVENTS[rand6() - 1]，即每方独立掷一次
		var ev: Dictionary = events[RuleUtil.rand6() - 1]
		_apply(st, f, ev)
		lines.append("[%s] %s" % [String(f.get("name", key)), String(ev.get("text", ""))])
	return lines


## 忠臣来投：保皇党专属的每回合小概率补员（engine.js 在事件循环之后单独掷一次）
static func roll_royalist_loyalists(st: Dictionary) -> Array[String]:
	var lines: Array[String] = []
	var r: Dictionary = GameStateScript.faction(st, "royalist")
	if r.is_empty() or float(r.get("pop", 0.0)) <= 0.0:
		return lines
	if randf() < ROYALIST_LOYALIST_CHANCE:
		r["pop"] = float(r.get("pop", 0.0)) + ROYALIST_LOYALIST_POP
		lines.append("[保皇党] 忠臣来投：人口 +%d" % int(ROYALIST_LOYALIST_POP))
	return lines


## 应用一条事件效果（res 字段为目标资源名，v 为增量）
static func _apply(st: Dictionary, f: Dictionary, ev: Dictionary) -> void:
	var res: String = String(ev.get("res", ""))
	var v: float = float(ev.get("v", 0.0))
	if res == "" or not f.has(res) or f.get(res) == null:
		return
	f[res] = float(f.get(res, 0.0)) + v
