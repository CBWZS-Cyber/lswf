extends RefCounted
## 回合结算的编排（对应 engine.js 的 resolveRound）。
##
## 执行顺序严格照搬引擎 —— **顺序本身就是规则的一部分**：
##   回合数 +1 → 记分隔日志 → 五方依次执行动作 → 产出与声望 → 开销与持续状态
##   → 随机事件 → 保皇党忠臣 → 傀儡纳贡 → 守土自固 → 胜负判定 → 淘汰判定
##
## 【顺序敏感点】
##   · 傀儡纳贡必须在随机事件之后（事件会改变金粮，纳贡基数依赖它）
##   · 守土自固必须最后（它要重置 defBonus 并推进 settled/siege）
##   · 胜负判定在产出之后（否则本回合的产出不计入条件）

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const Actions := preload("res://scripts/rules/actions.gd")
const Production := preload("res://scripts/rules/production.gd")
const Upkeep := preload("res://scripts/rules/upkeep.gd")
const Events := preload("res://scripts/rules/events.gd")
const DefenseSettle := preload("res://scripts/rules/defense_settle.gd")
const Victory := preload("res://scripts/rules/victory.gd")
const MandateScript := preload("res://scripts/rules/mandate.gd")


## 结算一回合。actions_by_faction: {faction_key: Array[action]}，缺省视为该方无所作为。
static func resolve(st: Dictionary, actions_by_faction: Dictionary = {}) -> Dictionary:
	st["round"] = int(st.get("round", 0)) + 1
	var log: Array = st.get("log", []) as Array
	log.append("===== 第%d回合 =====" % int(st["round"]))

	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.get("alive", true) == false or float(f.get("pop", 0.0)) <= 0.0:
			continue
		_append(log, Actions.apply(st, key, _actions_of(actions_by_faction, key)))

	_append(log, Production.collect(st))
	_append(log, Upkeep.settle(st))
	_append(log, Events.roll(st))
	_append(log, Events.roll_royalist_loyalists(st))
	_append(log, Upkeep.puppet_tribute(st))
	DefenseSettle.settle(st)

	# 【天道任务】发放 / 达成 / 过期。位置与 engine.js 的 tickMandates 一致
	#   （在产出与守土之后、胜负判定之前 —— 本回合完成的天命当回合即生效）。
	_append(log, MandateScript.tick(st))

	var v: Dictionary = Victory.check_victory(st)
	if not v.is_empty():
		var w: String = String(v.get("winner", ""))
		st["status"] = GameStateScript.STATUS_OVER
		st["winner"] = w
		st["winReason"] = String(v.get("reason", ""))
		log.append("★ %s 胜利：%s" % [String(GameStateScript.faction(st, w).get("name", w)), st["winReason"]])
	else:
		Victory.check_elimination(st)

	return st


## 测试/离线会话的便捷入口：从 LOBBY 状态开打
static func start(st: Dictionary) -> Dictionary:
	st["status"] = GameStateScript.STATUS_PLAYING
	st["round"] = 0
	return st


static func _actions_of(by_faction: Dictionary, key: String) -> Array:
	var v: Variant = by_faction.get(key, [])
	if typeof(v) != TYPE_ARRAY:
		return []
	return v as Array


static func _append(log: Array, lines: Array) -> void:
	for l: Variant in lines:
		log.append(String(l))
