extends RefCounted
## 动作调度器：把某势力一回合的动作列表逐条落账。
## 对应 engine.js 的 applyActions()，**结算顺序本身是规则的一部分**：
##   1) 【夺舍/傀儡】行动封禁过滤（只留白名单内的动作）
##   2) 施术预处理（先把本回合增益装上，并扣 2 点）—— 必须早于 expand，否则落雷不生效
##   3) AP 循环：逐条分发；AP 不足则该条跳过（**不消耗、也不执行**）
##   4) 回合末：落雷增益清零
##
## 行动点的扣减由各动作函数申报（见 RuleUtil.result），调度器统一扣 ——
## GDScript 的 int 是值类型，无法像 JS 那样在闭包里做 `ap -= 1`。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const Economy := preload("res://scripts/rules/actions_economy.gd")
const Expand := preload("res://scripts/rules/actions_expand.gd")
const Special := preload("res://scripts/rules/actions_special.gd")
const Diplo := preload("res://scripts/rules/actions_diplo.gd")

## 落雷：耗精神 4，本回合进攻 +30
const THUNDER_SPIRIT_COST: int = 4
const THUNDER_BONUS: int = 30
## 慑魂：耗精神 5，目标地块防御 -20（临时）
const TERROR_SPIRIT_COST: int = 5
const TERROR_DEF_DOWN: int = 20
## 施术消耗的行动点
const CAST_AP_COST: int = 2

## 动作类型 -> 中文名（封禁战报用）
const ACTION_LABEL: Dictionary = {
	"produce": "征粮", "recruit": "募兵", "train": "练兵", "hire": "雇佣兵",
	"defend": "巡防", "build": "建设", "expand": "扩张", "bribe": "收买",
	"decree": "诏令", "cast": "施术", "settle": "安民", "raid": "劫掠", "diplo": "外交",
}


## 应用一势力的动作列表，返回战报行（与 engine.js 的 applyActions 同）。
static func apply(st: Dictionary, fac: String, actions: Array) -> Array[String]:
	var lines: Array[String] = []
	var f: Dictionary = GameStateScript.faction(st, fac)
	if f.is_empty():
		return lines
	var ap: int = int(f.get("ap", 3))

	var filtered: Array = _filter_banned(st, fac, actions, lines)
	ap = _prepare_cast(st, fac, filtered, lines, ap)

	for item: Variant in filtered:
		if ap <= 0:
			break
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var act: Dictionary = item as Dictionary
		var act_type: String = String(act.get("type", ""))
		if act_type == "cast":
			continue                                   # 已在预处理中结算
		if RuleDataScript.cost_of(act_type) > ap:
			continue
		var r: Dictionary = dispatch(st, fac, act, act_type)
		ap -= int(r.get("ap_cost", 0))
		for l: Variant in r.get("lines", []) as Array:
			lines.append(String(l))

	# 回合末落雷清零（无论本回合是否用过）
	(st.get("thunder", {}) as Dictionary)[fac] = 0
	return lines


## 按动作类型分发到具体实现。未知类型返回空结果（不扣点）。
static func dispatch(st: Dictionary, fac: String, act: Dictionary, act_type: String) -> Dictionary:
	match act_type:
		"produce":
			return Economy.produce(st, fac, act)
		"recruit":
			return Economy.recruit(st, fac, act)
		"train":
			return Economy.train(st, fac, act)
		"hire":
			return Economy.hire(st, fac, act)
		"defend":
			return Economy.defend(st, fac, act)
		"build":
			return Economy.build(st, fac, act)
		"expand":
			return Expand.expand(st, fac, act)
		"bribe":
			return Special.bribe(st, fac, act)
		"decree":
			return Special.decree(st, fac, act)
		"settle":
			return Special.settle(st, fac, act)
		"raid":
			return Special.raid(st, fac, act)
		"diplo":
			return Diplo.diplo(st, fac, act)
	return RuleUtil.result_lines([])


## 【夺舍/傀儡】行动封禁：只保留白名单内的动作，其余丢弃并出警告
static func _filter_banned(st: Dictionary, fac: String, actions: Array, lines: Array[String]) -> Array:
	var bans: Dictionary = st.get("bans", {}) as Dictionary
	if not bans.has(fac):
		return actions
	var ban: Dictionary = bans[fac] as Dictionary
	var allowed_v: Variant = ban.get("allowed", null)
	if typeof(allowed_v) != TYPE_ARRAY:
		return actions
	var allowed: Array = allowed_v as Array

	var out: Array = []
	var blocked_labels: Array[String] = []
	for item: Variant in actions:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var act_type: String = String((item as Dictionary).get("type", ""))
		if allowed.has(act_type):
			out.append(item)
		else:
			var label: String = String(ACTION_LABEL.get(act_type, act_type))
			if not blocked_labels.has(label):
				blocked_labels.append(label)

	if blocked_labels.size() > 0:
		var f: Dictionary = GameStateScript.faction(st, fac)
		var by_key: String = String(ban.get("by", ""))
		var by_name: String = "他人"
		if by_key != "":
			by_name = String(GameStateScript.faction(st, by_key).get("name", by_key))
		var allow_names: Array[String] = []
		for a: Variant in allowed:
			allow_names.append(String(ACTION_LABEL.get(String(a), String(a))))
		lines.append("%s首领已被%s夺舍操控，唯余【%s】之权，%s等事皆不得自主" % [
			String(f.get("name", fac)), by_name, "、".join(allow_names), "、".join(blocked_labels)])
	return out


## 施术预处理：装上本回合增益并扣 2 点。
##   【必须在此扣点】engine.js 原先该循环只设增益不扣点，而主循环又没有 cast 分支，
##   于是「施术 + 征粮 + 募兵」（价目 2+1+1=4）能塞进 3 点预算里全部生效 = 白拿一个 2AP 法术。
static func _prepare_cast(st: Dictionary, fac: String, actions: Array,
		lines: Array[String], ap: int) -> int:
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = String(f.get("name", fac))
	for item: Variant in actions:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var act: Dictionary = item as Dictionary
		if String(act.get("type", "")) != "cast":
			continue
		if fac != "esper":
			lines.append("%s非异能者，无从施术" % fname)
			continue
		if ap < CAST_AP_COST:
			continue                                   # 行动点不足，法术不生效
		var spell: String = String(act.get("spell", ""))
		var spirit: float = float(f.get("spirit", 0.0))
		if spell == "thunder" and spirit >= float(THUNDER_SPIRIT_COST):
			f["spirit"] = spirit - float(THUNDER_SPIRIT_COST)
			(st.get("thunder", {}) as Dictionary)[fac] = THUNDER_BONUS
			ap -= CAST_AP_COST
			lines.append("%s施[落雷]，本回合进攻 +%d" % [fname, THUNDER_BONUS])
		elif spell == "terror" and spirit >= float(TERROR_SPIRIT_COST) and act.has("site"):
			var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
			if not s.is_empty():
				f["spirit"] = spirit - float(TERROR_SPIRIT_COST)
				s["defBonus"] = int(s.get("defBonus", 0)) - TERROR_DEF_DOWN
				ap -= CAST_AP_COST
				lines.append("%s施[慑魂]于%s，防御 -%d" % [fname, String(s.get("name", "")), TERROR_DEF_DOWN])
	return ap


## 让某势力按动作列表行动（供离线会话/AI 使用）
static func apply_actions(st: Dictionary, fac: String, actions: Array) -> Array[String]:
	return apply(st, fac, actions)
