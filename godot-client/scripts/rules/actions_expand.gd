extends RefCounted
## 扩张（expand）—— 本作最核心的动作，也是唯一"攻防结算"所在。
##
## 对应 engine.js 的 applyActions 中 `a.type === 'expand'` 分支。
## 结算顺序（顺序本身是规则的一部分，改动会静默改平衡）：
##   1) 不相邻 / 有永好盟约 / 目标新附未稳  → 拒绝，**不扣行动点**
##   2) 通过前置校验 → 先扣 2 点（此后无论成败都不退）
##   3) 已占之地 → 只出日志
##   4) 无主且 siteDef ≤ 150 → 兵不血刃（无战斗）
##   5) 其余 → 战斗：atk = 武力 + 落雷 + 围城×20 + 1d6；def = siteDef + 民心壁垒 + 护脉大阵 + 1d6
##      atk > def 则破城；否则累积围城之势 + 永久磨损守备

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 无主地的"兵不血刃"防御上限：siteDef ≤ 此值则可直接占领
const FREE_TAKE_DEF_CAP: int = 150
## 【民心壁垒】攻平民之地，守备额外 +25（且攻下后攻方声望 -8）
const CIVILIAN_BULWARK: int = 25
## 【护脉大阵】异能者在自家秘境中的守备额外 +45
const ESPER_SECRET_WARD: int = 45
## 【围攻累积】每层围城之势给攻方的加成
const SIEGE_ATK_PER_LAYER: int = 20
## 攻城失败的代价：人口 -30、守方防御永久 -5
const FAIL_POP_LOSS: int = 30
const FAIL_DEF_WEAR: int = 5
## 攻下平民之地，攻方声望损失
const CIVILIAN_PRESTIGE_PENALTY: int = 8
## 异能者占下秘境，精神上限增益
const ESPER_SECRET_GAIN: int = 6


static func expand(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var lines: Array[String] = []
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty():
		return RuleUtil.result_lines(lines)

	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = String(f.get("name", fac))
	var sname: String = String(s.get("name", ""))
	var owns: Array[String] = RuleUtil.owned_ids(st, fac)
	var exile: bool = owns.is_empty()          # 【流亡之师】无立锥之地者不受相邻限制

	if not (exile or RuleUtil.adjacent_to(s, owns)):
		lines.append("%s扩张%s失败：不相邻" % [fname, sname])
		return RuleUtil.result_lines(lines)

	var owner_v: Variant = s.get("owner", null)
	var owner: String = "" if owner_v == null else String(owner_v)
	var is_foreign: bool = owner != "" and owner != fac

	# 【永好之约】盟约在身，天道不许背约
	if is_foreign and RuleUtil.has_pact(st, fac, owner):
		lines.append("%s欲攻%s，然与%s有【永好之约】在身，天道不许背约，出兵作罢" % [
			fname, sname, String(GameStateScript.faction(st, owner).get("name", owner))])
		return RuleUtil.result_lines(lines)

	# 【新附未稳】本回合刚易主之地，天道不许他人当回合速夺（流亡之师不受此限）
	if is_foreign and not exile and RuleUtil.just_captured(st, s):
		lines.append("%s欲攻%s，然其新附未稳、天道不许速夺，暂且按兵" % [fname, sname])
		return RuleUtil.result_lines(lines)

	# 前置校验通过 → 先扣 2 点
	if owner == fac:
		lines.append("%s已占%s" % [fname, sname])
		return RuleUtil.result(lines, 2)

	if owner == "" and GameStateScript.site_def(s) <= FREE_TAKE_DEF_CAP:
		RuleUtil.capture(st, s, fac)
		if fac == "royalist":
			f["prestige"] = float(f.get("prestige", 0.0)) + 2.0
		lines.append("%s兵不血刃占领%s" % [fname, sname])
		return RuleUtil.result(lines, 2)

	# ── 战斗结算 ──
	var thunder_map: Dictionary = st.get("thunder", {}) as Dictionary
	var thunder: int = int(thunder_map.get(fac, 0))
	var siege: int = int(s.get("siege", 0))

	var civil_bulwark: int = CIVILIAN_BULWARK if owner == "civilian" else 0
	var esper_ward: int = ESPER_SECRET_WARD if (owner == "esper" and s.get("secret", false) == true) else 0

	var atk: int = int(float(f.get("weapon", 0.0))) + thunder + siege * SIEGE_ATK_PER_LAYER + RuleUtil.rand6()
	var def: int = GameStateScript.site_def(s) + civil_bulwark + esper_ward + RuleUtil.rand6()

	if atk > def:
		var was_civilian: bool = owner == "civilian"
		RuleUtil.capture(st, s, fac)
		s["siege"] = 0
		if fac == "royalist":
			f["prestige"] = float(f.get("prestige", 0.0)) + 2.0
		if was_civilian:
			f["prestige"] = maxf(-100.0, float(f.get("prestige", 0.0)) - float(CIVILIAN_PRESTIGE_PENALTY))
		# 异能者夺得秘境：精神上限 +6（夺脉增益）
		if s.get("secret", false) == true and fac == "esper":
			var emax: float = float(f.get("spiritMax", 0.0)) + float(ESPER_SECRET_GAIN)
			f["spiritMax"] = emax
			f["spirit"] = minf(emax, float(f.get("spirit", 0.0)) + float(ESPER_SECRET_GAIN))
			lines.append("%s占秘境%s，精神上限 +%d" % [fname, sname, ESPER_SECRET_GAIN])
		var tail: String = "，然残民以逞，声望 -8" if was_civilian else ""
		lines.append("%s攻占%s（攻%d>守%d）%s" % [fname, sname, atk, def, tail])
	else:
		s["siege"] = siege + 1
		s["siegeAt"] = int(st.get("round", 0))
		s["defPerm"] = int(s.get("defPerm", 0)) - FAIL_DEF_WEAR
		f["pop"] = float(f.get("pop", 0.0)) - float(FAIL_POP_LOSS)
		lines.append("%s攻%s失利（攻%d<守%d），守方防御 -%d（永久），损失人口%d；围城之势已成（再攻 +%d）" % [
			fname, sname, atk, def, FAIL_DEF_WEAR, FAIL_POP_LOSS, int(s.get("siege", 0)) * SIEGE_ATK_PER_LAYER])

	# 落雷只在本回合有效，用完清零（无论成败）
	thunder_map[fac] = 0
	return RuleUtil.result(lines, 2)


## 目标据点是否与己方领地相邻（实现在 rule_util，供 expand / special / AI 共用）
