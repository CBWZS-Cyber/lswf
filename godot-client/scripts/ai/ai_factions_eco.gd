extends RefCounted
## 以经济与内政为主线的两方 AI（商盟 / 保皇党），以及通用兜底策略。
## 对应 engine.js 的 aiActions 后半段。
##
## 三方共用一个入口 decide_late()，由 ai_factions.decide() 在非平民/土匪/异能者时调用。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const AiCore := preload("res://scripts/ai/ai_core.gd")

## 商盟：可收买的城防上限，以及银票/金的门槛
const BRIBE_DEF_CAP: int = 190
const BRIBE_SILVER_MIN: float = 2.0
const BRIBE_GOLD_MIN: float = 10.0
## 商盟：兵备达标线（达到后不再练兵，转而攒金）
const MERCHANT_WEAPON_TARGET: float = 480.0
const MERCHANT_HIRE_GOLD: float = 50.0
const MERCHANT_POP_TARGET: float = 260.0
## 保皇党：诏令门槛
const DECREE_DEF_CAP: int = 170
const DECREE_GOLD: float = 35.0
const DECREE_TOTAL_CAP: int = 3
## 通用：攒武门槛（土匪更高）
const GENERIC_WEAPON_HIGH: float = 120.0
const GENERIC_WEAPON_LOW: float = 70.0
const GENERIC_POP_TARGET: float = 150.0


static func decide_late(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	match fac:
		"merchant":
			return _merchant(st, fac, f, ctx, ap_in)
		"royalist":
			return _royalist(st, fac, f, ctx, ap_in)
		_:
			return _generic(st, fac, f, ctx, ap_in)


## 商盟：优先"收买"相邻低防之地（银票 + 金），其次挥金扩张；兵备不足时以金养兵
static func _merchant(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var my_ids: Array[String] = _to_ids(ctx.get("my_sites", []))
	var is_exile: bool = ctx.get("is_exile", false) == true

	# 收买目标需要「实际相邻」—— 注意流亡时 my_sites 为空，故无可收买目标；
	#   这与 engine.js 的 s.adj.some(...) 行为一致，不是 bug。
	var cands: Array[Dictionary] = []
	if float(f.get("silver", 0.0)) >= BRIBE_SILVER_MIN and float(f.get("gold", 0.0)) >= BRIBE_GOLD_MIN:
		for s: Dictionary in st.get("sites", []) as Array:
			if RuleUtil.is_owner(s, fac):
				continue
			if GameStateScript.site_def(s) > BRIBE_DEF_CAP:
				continue
			if not AiCore.attackable(st, fac, is_exile, s):
				continue
			if not RuleUtil.adjacent_to(s, my_ids):
				continue
			cands.append(s)

	var target: Dictionary = AiCore.best_by_score(st, cands)
	if not target.is_empty() and ap >= 2:
		acts.append({"type": "bribe", "site": String(target.get("id", ""))})
		ap -= 2
	else:
		var t: Dictionary = AiCore.pick_attack(st, fac, ctx)
		if not t.is_empty() and ap >= 2:
			acts.append({"type": "expand", "site": String(t.get("id", ""))})
			ap -= 2

	# 以金养兵：金有余且兵备未达标时持续雇佣兵
	if ap >= 1 and float(f.get("gold", 0.0)) >= MERCHANT_HIRE_GOLD \
			and float(f.get("weapon", 0.0)) < MERCHANT_WEAPON_TARGET:
		acts.append({"type": "hire"})
		ap -= 1

	# 【攒金】兵备达标后不再练兵（练兵 -10 金/次，正是商盟够不着「金≥430」门槛的直接原因）
	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.35:
			acts.append({"type": "produce"})
		elif float(f.get("weapon", 0.0)) < MERCHANT_WEAPON_TARGET:
			acts.append({"type": "train"})
		elif float(f.get("pop", 0.0)) < MERCHANT_POP_TARGET:
			acts.append({"type": "recruit"})
		else:
			var w: String = AiCore.pick_my_weakest(st, fac)
			if w != "":
				acts.append({"type": "defend", "site": w})
			else:
				acts.append({"type": "produce"})
		ap -= 1
	return acts


## 保皇党：能诏令就诏令（法统招抚无主地），否则武力扩张；余力练兵
static func _royalist(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var round_no: int = int(st.get("round", 0))
	var decree_left: int = DECREE_TOTAL_CAP - int(st.get("decreeTotal", 0))
	var decree_used_this_round: bool = int(st.get("decreeUsed", -1)) == round_no

	var neutrals: Array[Dictionary] = _to_sites(ctx.get("neutral_adj", []))
	var dec_cands: Array[Dictionary] = []
	for s: Dictionary in neutrals:
		if GameStateScript.site_def(s) <= DECREE_DEF_CAP:
			dec_cands.append(s)
	var dec: Dictionary = AiCore.best_by_score(st, dec_cands)

	if not dec.is_empty() and ap >= 2 and float(f.get("gold", 0.0)) >= DECREE_GOLD \
			and not decree_used_this_round and decree_left > 0:
		acts.append({"type": "decree", "site": String(dec.get("id", ""))})
		ap -= 2
		st["decreeUsed"] = round_no
	else:
		var t: Dictionary = AiCore.pick_attack(st, fac, ctx)
		if not t.is_empty() and ap >= 2:
			acts.append({"type": "expand", "site": String(t.get("id", ""))})
			ap -= 2

	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.15:
			acts.append({"type": "produce"})
		else:
			acts.append({"type": "train"})
		ap -= 1
	return acts


## 通用兜底（含未知势力 key）：先攒够基础武力，再扩张，其余补员练兵
static func _generic(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var weapon_target: float = GENERIC_WEAPON_HIGH if fac == "bandit" else GENERIC_WEAPON_LOW

	if float(f.get("weapon", 0.0)) < weapon_target and ap >= 1:
		acts.append({"type": "train"})
		ap -= 1

	var neutrals: Array[Dictionary] = _to_sites(ctx.get("neutral_adj", []))
	var enemies: Array[Dictionary] = _to_sites(ctx.get("enemy_adj", []))
	var target: Dictionary = {}
	if not neutrals.is_empty():
		target = AiCore.cheapest_by_def(neutrals)
	elif not enemies.is_empty():
		target = AiCore.cheapest_by_def(enemies)
	if not target.is_empty() and ap >= 2:
		acts.append({"type": "expand", "site": String(target.get("id", ""))})
		ap -= 2

	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.15:
			acts.append({"type": "produce"})
		elif float(f.get("pop", 0.0)) < GENERIC_POP_TARGET:
			acts.append({"type": "recruit"})
		else:
			acts.append({"type": "train"})
		ap -= 1
	return acts


# ─────────────────────────── 小工具 ───────────────────────────


static func _to_ids(arr: Variant) -> Array[String]:
	var out: Array[String] = []
	if typeof(arr) != TYPE_ARRAY:
		return out
	for v: Variant in arr as Array:
		out.append(String(v))
	return out


static func _to_sites(arr: Variant) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	if typeof(arr) != TYPE_ARRAY:
		return out
	for v: Variant in arr as Array:
		if typeof(v) == TYPE_DICTIONARY:
			out.append(v as Dictionary)
	return out
