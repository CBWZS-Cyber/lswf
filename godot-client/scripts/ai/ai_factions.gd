extends RefCounted
## 五方 AI 的决策入口与三个"以占地为主线"的势力（平民 / 土匪 / 异能者）。
## 对应 engine.js 的 aiActions（另两方与通用兜底在 ai_factions_eco.gd）。
##
## 【设计约束】AI 只产出"动作列表"，不直接改状态 —— 结算交给 Actions.apply()，
## 因此 AI 的策略可以单独测（给定状态 → 断言动作序列）。
##
## 【已知】AI 从不用 cast / diplo（300 局实测使用次数为 0），
##   故异能者的法术人设、以及整套外交机制在 AI 自走局里并不存在。是否补上由规则作者定。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const AiCore := preload("res://scripts/ai/ai_core.gd")
const AiEco := preload("res://scripts/ai/ai_factions_eco.gd")

## 异能者要据满几处秘境才转守
const ESPER_SECRET_GOAL: int = 3
## 平民安民的门槛
const CIVILIAN_POP_RESERVE: float = 180.0
const CIVILIAN_SETTLE_POP_COST: float = 70.0
const CIVILIAN_SETTLE_FOOD_COST: float = 75.0
const CIVILIAN_MAX_SITES: int = 6
const CIVILIAN_SETTLE_DEF_CAP: int = 200
## 土匪劫掠的最低武力
const BANDIT_RAID_MIN_WEAPON: float = 10.0
const BANDIT_WEAPON_TARGET: float = 220.0


## 主入口：返回该势力本回合的动作列表
static func decide(st: Dictionary, fac: String) -> Array:
	var f: Dictionary = GameStateScript.faction(st, fac)
	if f.is_empty():
		return []
	var ap: int = int(f.get("ap", 3))

	# 【夺舍/傀儡】行动封禁：只允许白名单内的动作（build / diplo）
	var bans: Dictionary = st.get("bans", {}) as Dictionary
	if bans.has(fac):
		var ban: Dictionary = bans[fac] as Dictionary
		var allowed_v: Variant = ban.get("allowed", null)
		if typeof(allowed_v) == TYPE_ARRAY:
			return _banned_plan(st, fac, allowed_v as Array, ap)

	var ctx: Dictionary = AiCore.context(st, fac)
	match fac:
		"civilian":
			return _civilian(st, fac, f, ctx, ap)
		"bandit":
			return _bandit(st, fac, f, ctx, ap)
		"esper":
			return _esper(st, fac, f, ctx, ap)
		_:
			return AiEco.decide_late(st, fac, f, ctx, ap)


## 被夺舍/傀儡化：只能建设与外交（与 engine.js 一致，最多 3 个动作）
static func _banned_plan(st: Dictionary, fac: String, allowed: Array, ap: int) -> Array:
	var acts: Array = []
	if allowed.has("build"):
		var mine: Array[String] = RuleUtil.owned_ids(st, fac, false)
		var i: int = 0
		while i < ap and i < mine.size():
			acts.append({"type": "build", "site": mine[i]})
			i += 1
	if allowed.has("diplo"):
		var target: String = ""
		for k: String in RuleDataScript.faction_keys():
			if k == fac:
				continue
			if GameStateScript.faction(st, k).get("alive", true) == false:
				continue
			target = k
			break
		if target != "":
			acts.append({"type": "diplo", "cmd": "befriend", "target": target})
	if acts.size() > 3:
		return acts.slice(0, 3)
	return acts


## 平民：安民屯垦抢无主地 / 招抚低防弱城（比硬打划算），攒声望走"以德服人"
static func _civilian(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var my_sites: Array = ctx.get("my_sites", []) as Array
	var can_settle: bool = (float(f.get("pop", 0.0)) - CIVILIAN_SETTLE_POP_COST >= CIVILIAN_POP_RESERVE) \
		and float(f.get("food", 0.0)) >= CIVILIAN_SETTLE_FOOD_COST \
		and my_sites.size() < CIVILIAN_MAX_SITES

	var cands: Array[Dictionary] = []
	for s: Dictionary in ctx.get("neutral_adj", []) as Array:
		cands.append(s)
	for s2: Dictionary in ctx.get("enemy_adj", []) as Array:
		if GameStateScript.site_def(s2) <= CIVILIAN_SETTLE_DEF_CAP:
			cands.append(s2)
	var target: Dictionary = AiCore.best_by_score(st, cands)

	if not target.is_empty() and ap >= 2 and can_settle:
		acts.append({"type": "settle", "site": String(target.get("id", ""))})
		ap -= 2
	else:
		var t: Dictionary = AiCore.pick_attack(st, fac, ctx)
		if not t.is_empty() and ap >= 2:
			acts.append({"type": "expand", "site": String(t.get("id", ""))})
			ap -= 2

	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.18:
			acts.append({"type": "produce"})
		elif float(f.get("pop", 0.0)) < 300.0:
			acts.append({"type": "recruit"})
		else:
			acts.append({"type": "train"})
		ap -= 1
	return acts


## 土匪：劫掠占地（只掠他人之地），无主可掠则转攻最弱之敌，再攒钱粮兵马立山头
static func _bandit(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var neutrals: Array[Dictionary] = _to_sites(ctx.get("neutral_adj", []))
	var enemies: Array[Dictionary] = _to_sites(ctx.get("enemy_adj", []))
	var raid_neutral: Dictionary = AiCore.best_by_score(st, neutrals)
	var raid_enemy: Dictionary = _best_raid_enemy(st, fac, enemies)
	var target: Dictionary = raid_neutral if not raid_neutral.is_empty() else raid_enemy

	if not target.is_empty() and ap >= 2 and float(f.get("weapon", 0.0)) >= BANDIT_RAID_MIN_WEAPON:
		acts.append({"type": "raid", "site": String(target.get("id", ""))})
		ap -= 2
	else:
		var t: Dictionary = AiCore.pick_attack(st, fac, ctx)
		if not t.is_empty() and ap >= 2:
			acts.append({"type": "expand", "site": String(t.get("id", ""))})
			ap -= 2

	# 立山头需 金≥345 且 武≥200 —— 故须兼顾劫掠敛财与练兵壮武
	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.15:
			acts.append({"type": "produce"})
		elif float(f.get("weapon", 0.0)) < BANDIT_WEAPON_TARGET:
			acts.append({"type": "train"})
		else:
			acts.append({"type": "produce"})
		ap -= 1
	return acts


## 异能者：优先夺秘境；据满 3 脉后转守静修（不再贪占）
static func _esper(st: Dictionary, fac: String, f: Dictionary, ctx: Dictionary, ap_in: int) -> Array:
	var acts: Array = []
	var ap: int = ap_in
	var my_sites: Array = ctx.get("my_sites", []) as Array

	var held: int = _secrets_held(st, fac)
	var want_more: bool = held < ESPER_SECRET_GOAL
	var cur_secret: Array[Dictionary] = _adjacent_secrets(st, my_sites)

	# 1) 相邻的秘境（无主优先）→ 直接占
	var direct: Dictionary = _cheapest_neutral_secret(cur_secret)
	if want_more and not direct.is_empty() and ap >= 2:
		acts.append({"type": "expand", "site": String(direct.get("id", ""))})
		ap -= 2
	elif want_more:
		# 2) 相邻秘境已被他人占据 → 集中兵力强夺（这是异能者唯一的扩张理由）
		var enemy_secret: Dictionary = _first_enemy_secret(cur_secret, fac)
		if not enemy_secret.is_empty() and ap >= 2:
			acts.append({"type": "expand", "site": String(enemy_secret.get("id", ""))})
			ap -= 2
		else:
			# 3) 否则先打通往秘境的门户（相邻的无主低防地）
			var gate: Dictionary = AiCore.cheapest_by_def(_to_sites(ctx.get("neutral_adj", [])))
			if not gate.is_empty() and ap >= 2:
				acts.append({"type": "expand", "site": String(gate.get("id", ""))})
				ap -= 2
			else:
				var t: Dictionary = AiCore.pick_attack(st, fac, ctx)
				if not t.is_empty() and ap >= 2:
					acts.append({"type": "expand", "site": String(t.get("id", ""))})
					ap -= 2

	# 据满 3 脉后：不事扩张，余力用于练兵自保（守脉才是证道之本）
	while ap >= 1:
		if float(f.get("food", 0.0)) < float(f.get("pop", 0.0)) * 0.25:
			acts.append({"type": "produce"})
		elif float(f.get("weapon", 0.0)) < 320.0:
			acts.append({"type": "train"})
		else:
			var w: String = AiCore.pick_my_weakest(st, fac)
			if w != "":
				acts.append({"type": "defend", "site": w})
			else:
				acts.append({"type": "train"})
		ap -= 1
	return acts


# ─────────────────────────── 小工具 ───────────────────────────


static func _secrets_held(st: Dictionary, fac: String) -> int:
	var n: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if s.get("secret", false) == true and RuleUtil.is_owner(s, fac):
			n += 1
	return n


## 相邻的、尚未归本方的秘境
static func _adjacent_secrets(st: Dictionary, my_sites: Array) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var owned: Array[String] = []
	for v: Variant in my_sites:
		owned.append(String(v))
	for s: Dictionary in st.get("sites", []) as Array:
		if s.get("secret", false) != true:
			continue
		if RuleUtil.is_owner(s, "esper"):
			continue
		var o: Variant = s.get("owner", null)
		if o == null or String(o) != "esper":
			if RuleUtil.adjacent_to(s, owned):
				out.append(s)
	return out


## 秘境中防御最低的无主者
static func _cheapest_neutral_secret(cands: Array[Dictionary]) -> Dictionary:
	var neutrals: Array[Dictionary] = []
	for s: Dictionary in cands:
		if s.get("owner", null) == null:
			neutrals.append(s)
	return AiCore.cheapest_by_def(neutrals)


static func _first_enemy_secret(cands: Array[Dictionary], fac: String) -> Dictionary:
	for s: Dictionary in cands:
		var o: Variant = s.get("owner", null)
		if o != null and String(o) != fac:
			return s
	return {}


## 劫掠目标（敌地）：按"战力 + 围城×8 − 城防"的余量降序，余量最大者最易得手
static func _best_raid_enemy(st: Dictionary, fac: String, enemies: Array[Dictionary]) -> Dictionary:
	var filtered: Array[Dictionary] = []
	for s: Dictionary in enemies:
		var o: Variant = s.get("owner", null)
		if o == null or String(o) != fac:
			filtered.append(s)
	if filtered.is_empty():
		return {}
	var weapon: float = float(GameStateScript.faction(st, fac).get("weapon", 0.0))
	filtered.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ma: float = weapon + float(int(a.get("siege", 0)) * AiCore.SIEGE_EVAL_PER_LAYER) - float(GameStateScript.site_def(a))
		var mb: float = weapon + float(int(b.get("siege", 0)) * AiCore.SIEGE_EVAL_PER_LAYER) - float(GameStateScript.site_def(b))
		return ma > mb)
	return filtered[0]


static func _to_sites(arr: Variant) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	if typeof(arr) != TYPE_ARRAY:
		return out
	for v: Variant in arr as Array:
		if typeof(v) == TYPE_DICTIONARY:
			out.append(v as Dictionary)
	return out
