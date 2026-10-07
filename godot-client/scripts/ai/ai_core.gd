extends RefCounted
## AI 的公共评估层（对应 engine.js 的 aiActions 前半段）。
##
## 设计：不做闭包捕获，改成"先建上下文、再无状态求值"的纯函数 ——
## GDScript 的 lambda 虽然能捕获，但把 6 个闭包在五个势力分支间传递会很难读，
## 且不利于单元测试。此处用显式 ctx 字典代替。
##
## 【关键判据】can_take 用的是"战力 + 围城加成 ≥ 城防 - 2"：
##   AI 不该只挑"稳赢"的软柿子 —— 只要能靠围城慢慢磨下来就该动手，
##   否则会永远困在死锁里等别人先动。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 秘境在评分中的额外权重（凡天下英雄皆觊觎灵脉）
const SECRET_SCORE_BONUS: float = 45.0
## 防御在评分中的惩罚系数（略偏好低防目标）
const DEF_SCORE_PENALTY: float = 0.2
## 声望产出在评分中的倍率
const PRESTIGE_SCORE_MULT: int = 3
## 攻城评估的容差（围城系数与 actions_special 的劫掠一致，取 8）
const SIEGE_EVAL_PER_LAYER: int = 8
const CAN_TAKE_TOLERANCE: int = 2
## 巡防选点时，对秘境的额外保护权重（秘境更值得守）
const SECRET_DEFEND_WEIGHT: int = 60


## 预计算本回合的决策上下文。
## 返回 { my_sites: Array[String], is_exile: bool, neutral_adj: Array[Dictionary], enemy_adj: Array[Dictionary] }
static func context(st: Dictionary, fac: String) -> Dictionary:
	# 只认自有地：附庸地不算自己的扩张跳板（与 engine.js 的 ownedSites(g, fac, false) 一致）
	var my_sites: Array[String] = RuleUtil.owned_ids(st, fac, false)
	var is_exile: bool = my_sites.is_empty()

	var neutral_adj: Array[Dictionary] = []
	var enemy_adj: Array[Dictionary] = []
	for s: Dictionary in st.get("sites", []) as Array:
		var owner_v: Variant = s.get("owner", null)
		var adjacent: bool = is_exile or RuleUtil.adjacent_to(s, my_sites)
		if not adjacent:
			continue
		if owner_v == null:
			neutral_adj.append(s)
		elif String(owner_v) != fac and attackable(st, fac, is_exile, s):
			enemy_adj.append(s)

	return {
		"my_sites": my_sites,
		"is_exile": is_exile,
		"neutral_adj": neutral_adj,
		"enemy_adj": enemy_adj,
	}


## 是否可攻：排除"本回合刚易主"的地（新附未稳，攻之必败，徒耗军力）。
## 但【流亡之师】走投无路，不受此限。
static func attackable(st: Dictionary, fac: String, is_exile: bool, s: Dictionary) -> bool:
	if is_exile:
		return true
	var owner_v: Variant = s.get("owner", null)
	if owner_v == null or String(owner_v) == fac:
		return true
	return not RuleUtil.just_captured(st, s)


## 地块价值：产出越高越优先（声望产出按 3 倍计），秘境额外 +45，再减去防御的轻微惩罚。
static func score_site(st: Dictionary, s: Dictionary) -> float:
	var v: float = 0.0
	var out: Dictionary = s.get("output", {}) as Dictionary
	for k: Variant in out.keys():
		var mult: int = PRESTIGE_SCORE_MULT if String(k) == "prestige" else 1
		v += float(out[k]) * float(mult)
	if s.get("secret", false) == true:
		v += SECRET_SCORE_BONUS
	return v - float(GameStateScript.site_def(s)) * DEF_SCORE_PENALTY


## 能否攻破（含围城累积）
static func can_take(st: Dictionary, fac: String, s: Dictionary) -> bool:
	var w: float = float(GameStateScript.faction(st, fac).get("weapon", 0.0))
	var siege: int = int(s.get("siege", 0))
	return (w + float(siege * SIEGE_EVAL_PER_LAYER)) >= float(GameStateScript.site_def(s) - CAN_TAKE_TOLERANCE)


## 选一个扩张目标：优先"能打下且产出高"的；都打不下就选最容易磨的（防御最低）。
## 无候选时返回空字典。
static func pick_attack(st: Dictionary, fac: String, ctx: Dictionary) -> Dictionary:
	var cands: Array[Dictionary] = []
	for s: Dictionary in ctx.get("neutral_adj", []) as Array:
		cands.append(s)
	for s2: Dictionary in ctx.get("enemy_adj", []) as Array:
		cands.append(s2)
	var filtered: Array[Dictionary] = []
	for c: Dictionary in cands:
		var owner_v: Variant = c.get("owner", null)
		if owner_v == null or String(owner_v) != fac:
			filtered.append(c)
	if filtered.is_empty():
		return {}

	var takeable: Array[Dictionary] = []
	for c2: Dictionary in filtered:
		if can_take(st, fac, c2):
			takeable.append(c2)
	if not takeable.is_empty():
		takeable.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
			return score_site(st, a) > score_site(st, b))
		return takeable[0]

	filtered.sort_custom(func(a2: Dictionary, b2: Dictionary) -> bool:
		return GameStateScript.site_def(a2) < GameStateScript.site_def(b2))
	return filtered[0]


## 自方最脆弱之地（优先保护秘境，其次城防最低者）—— 用于巡防加固。无地时返回 ""。
static func pick_my_weakest(st: Dictionary, fac: String) -> String:
	var mine: Array[Dictionary] = []
	for s: Dictionary in st.get("sites", []) as Array:
		if RuleUtil.is_owner(s, fac):
			mine.append(s)
	if mine.is_empty():
		return ""
	mine.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var wa: int = GameStateScript.site_def(a) - (SECRET_DEFEND_WEIGHT if a.get("secret", false) == true else 0)
		var wb: int = GameStateScript.site_def(b) - (SECRET_DEFEND_WEIGHT if b.get("secret", false) == true else 0)
		return wa < wb)
	return String(mine[0].get("id", ""))


## 按类降序排序（就地），返回第一个元素；空数组返回空字典。
static func best_by_score(st: Dictionary, arr: Array[Dictionary]) -> Dictionary:
	if arr.is_empty():
		return {}
	arr.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return score_site(st, a) > score_site(st, b))
	return arr[0]


## 按基础防御升序排序（就地），返回第一个元素；空数组返回空字典。
static func cheapest_by_def(arr: Array[Dictionary]) -> Dictionary:
	if arr.is_empty():
		return {}
	arr.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return int(a.get("baseDef", 0)) < int(b.get("baseDef", 0)))
	return arr[0]
