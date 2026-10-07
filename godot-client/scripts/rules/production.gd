extends RefCounted
## 回合产出与各方声望（对应 engine.js 的 productionAndEvents 前半段）。
##
## 结算顺序是规则的一部分，不可随意调换：
##   据点产出 → 商盟垄断加成 → 银票恢复 → 平民治理声望 → 商盟财势声望
##   → 土匪凶名 → 保皇党法统声望 → 声望自然衰减 → 异能者修行
##
## 注意「声望自然衰减」放在各方式声望**之后**：先加后减，故高声望势力净收益被压缩，
## 这是"声望趋于与当期经营强度相称的均衡值"这一设计的实现方式。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

## 商盟垄断：有金产的据点额外 +50% 金
const MERCHANT_GOLD_MONOPOLY: float = 0.5
## 商盟银票恢复：每个金产点 +6，下限 +4
const MERCHANT_SILVER_PER_GOLD_SITE: int = 6
const MERCHANT_SILVER_MIN: int = 4
## 商盟财势声望：每 80 金 +1，封顶 +5/回合
const MERCHANT_PRESTIGE_PER_GOLD: int = 80
const MERCHANT_PRESTIGE_CAP: int = 5
## 平民治理声望：前 2 城每城 +1.8，之后每城 +0.9
const CIVILIAN_PRESTIGE_PER_SITE: float = 1.8
const CIVILIAN_PRESTIGE_SOFT_CAP: int = 2
## 土匪凶名：每城 +1
const BANDIT_PRESTIGE_PER_SITE: float = 1.0
## 保皇党法统：每 2 座"已巩固"之城 +1
const ROYALIST_SITES_PER_PRESTIGE: int = 2
## 声望自然衰减：每 20 点声望每回合流失 1 点（至少 1）
const PRESTIGE_DECAY_DIVISOR: int = 20
## 异能者修行：每处秘境 +2 精神上限；占地 >4 时增益减半
const ESPER_SPIRIT_PER_SECRET: int = 2
const ESPER_DISTURBANCE_LAND: int = 4
const ESPER_DISTURBANCE_FACTOR: float = 0.5


## 据点产出 + 各方声望。返回战报行。
static func collect(st: Dictionary) -> Array[String]:
	var lines: Array[String] = []
	_collect_site_output(st)
	_merchant_bonus(st)
	_civilian_prestige(st)
	_merchant_prestige(st)
	_bandit_prestige(st)
	_royalist_prestige(st)
	_decay_prestige(st)
	_esper_cultivation(st, lines)
	return lines


## 据点产出：按 output 逐字段累加给归属方。
##   prestige 直接加；spirit 受 spiritMax 上限约束；其余（food/gold/weapon/pop）直接加。
static func _collect_site_output(st: Dictionary) -> void:
	for s: Dictionary in st.get("sites", []) as Array:
		var owner_v: Variant = s.get("owner", null)
		if owner_v == null:
			continue
		var f: Dictionary = GameStateScript.faction(st, String(owner_v))
		if f.is_empty():
			continue
		var out: Dictionary = s.get("output", {}) as Dictionary
		for k: Variant in out.keys():
			var key: String = String(k)
			var amount: float = float(out[k])
			if key == "prestige":
				f["prestige"] = float(f.get("prestige", 0.0)) + amount
			elif key == "spirit":
				if f.get("spiritMax", null) != null:
					f["spirit"] = minf(float(f.get("spiritMax", 0.0)), float(f.get("spirit", 0.0)) + amount)
			else:
				if f.has(key):
					f[key] = float(f.get(key, 0.0)) + amount


## 商盟垄断：有金产的据点额外 +50% 金；并按金产点数恢复银票
static func _merchant_bonus(st: Dictionary) -> void:
	var m: Dictionary = GameStateScript.faction(st, "merchant")
	if m.is_empty():
		return
	var gold_sites: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if not RuleUtil.is_owner(s, "merchant"):
			continue
		var out: Dictionary = s.get("output", {}) as Dictionary
		var g: float = float(out.get("gold", 0.0))
		if g > 0.0:
			m["gold"] = float(m.get("gold", 0.0)) + floor(g * MERCHANT_GOLD_MONOPOLY)
			gold_sites += 1
	if m.get("silverMax", null) != null:
		var gain: float = maxf(float(MERCHANT_SILVER_MIN), float(gold_sites * MERCHANT_SILVER_PER_GOLD_SITE))
		m["silver"] = minf(float(m.get("silverMax", 0.0)), float(m.get("silver", 0.0)) + gain)


## 平民治理声望：幅员越广越得民心，但须"已巩固"之地（入驻满一回合）方能化育
static func _civilian_prestige(st: Dictionary) -> void:
	var c: Dictionary = GameStateScript.faction(st, "civilian")
	if c.is_empty():
		return
	var consolidated: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if not RuleUtil.is_owner(s, "civilian"):
			continue
		if _round(st) - int(s.get("inst", -1)) >= 1:
			consolidated += 1
	var gain: float = 0.0
	if consolidated <= CIVILIAN_PRESTIGE_SOFT_CAP:
		gain = float(consolidated)
	else:
		gain = float(CIVILIAN_PRESTIGE_SOFT_CAP) + float(consolidated - CIVILIAN_PRESTIGE_SOFT_CAP) * 0.5
	c["prestige"] = float(c.get("prestige", 0.0)) + gain * CIVILIAN_PRESTIGE_PER_SITE


## 商盟财势声望：金越多越有话语权（边际递减，封顶 +5/回合）
static func _merchant_prestige(st: Dictionary) -> void:
	var m: Dictionary = GameStateScript.faction(st, "merchant")
	if m.is_empty():
		return
	var gain: int = mini(MERCHANT_PRESTIGE_CAP, int(floor(float(m.get("gold", 0.0)) / float(MERCHANT_PRESTIGE_PER_GOLD))))
	m["prestige"] = float(m.get("prestige", 0.0)) + float(gain)


## 土匪凶名：地盘越多越令人畏惧（走武力路线，声望上限低）
static func _bandit_prestige(st: Dictionary) -> void:
	var b: Dictionary = GameStateScript.faction(st, "bandit")
	if b.is_empty():
		return
	var n: int = RuleUtil.count_owned(st, "bandit", false)
	b["prestige"] = float(b.get("prestige", 0.0)) + float(n) * BANDIT_PRESTIGE_PER_SITE


## 保皇党法统声望：需"已巩固"之城方能生法统，每 2 城 +1（重质不重量）
static func _royalist_prestige(st: Dictionary) -> void:
	var r: Dictionary = GameStateScript.faction(st, "royalist")
	if r.is_empty():
		return
	var consolidated: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if not RuleUtil.is_owner(s, "royalist"):
			continue
		# ⚠ 同样不要"初始化" inst：engine.js 的 `if (s.inst == null)` 因 createGame 给的是 -1
		#   而永不触发（详见 defense_settle.gd 的说明）。inst = -1 表示"从未易主"，
		#   此时 round - (-1) = round + 1 ≥ 1，本据自第一回合起即算"已巩固"。
		if _round(st) - int(s.get("inst", -1)) >= 1:
			consolidated += 1
	r["prestige"] = float(r.get("prestige", 0.0)) + float(consolidated / ROYALIST_SITES_PER_PRESTIGE)


## 【民心无常】声望自然衰减：衰减量 = max(1, floor(声望/20))，下限归 0
static func _decay_prestige(st: Dictionary) -> void:
	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.is_empty() or f.get("alive", true) == false:
			continue
		var p: float = float(f.get("prestige", 0.0))
		if p > 0.0:
			f["prestige"] = maxf(0.0, p - float(maxi(1, int(floor(p / float(PRESTIGE_DECAY_DIVISOR))))))


## 异能者修行：每据一处秘境，精神上限 +2；占地 >4 时增益减半（树大招风）
static func _esper_cultivation(st: Dictionary, lines: Array[String]) -> void:
	var e: Dictionary = GameStateScript.faction(st, "esper")
	if e.is_empty() or e.get("spiritMax", null) == null:
		return
	var secrets: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if s.get("secret", false) == true and RuleUtil.is_owner(s, "esper"):
			secrets += 1
	if secrets > 0:
		var gain: float = float(secrets * ESPER_SPIRIT_PER_SECRET)
		if RuleUtil.count_owned(st, "esper", false) > ESPER_DISTURBANCE_LAND:
			gain *= ESPER_DISTURBANCE_FACTOR
		var real: int = maxi(1, roundi(gain))
		e["spiritMax"] = float(e.get("spiritMax", 0.0)) + float(real)
		lines.append("[异能者] 据灵脉%d处，静修精进：精神上限 +%d" % [secrets, real])
	# engine.js 的 productionAndEvents 末段另有一次**无条件**「精神恢复」；
	#   它与此处之间不存在任何会改动 spirit 的步骤（声望/开销/耗粮/诅咒/事件都不碰 spirit），
	#   故合并为一次，结果等价。
	e["spirit"] = float(e.get("spiritMax", 0.0))


static func _round(st: Dictionary) -> int:
	return int(st.get("round", 0))
