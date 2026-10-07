extends RefCounted
## 势力专属与"非战斗占地"类动作（对应 engine.js 的 applyActions 中同名分支）：
##   bribe 收买（通用，需银票+金） / decree 诏令（保皇党） / settle 安民屯垦（平民） / raid 劫掠（土匪）
##
## 与 expand 的差别：这几个动作都**不掷骰**（除 raid 遭遇守军时），拿地是"付费直达"，
## 因此门槛都写成"城防上限 + 资源下限"的形式（与 engine.js 一致，改动即改平衡）。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 收买上限：城防超过此值则收买不动
const BRIBE_DEF_CAP: int = 190
const BRIBE_SILVER_COST: int = 2
const BRIBE_GOLD_COST: int = 10
const BRIBE_REL_PENALTY: int = 40

## 诏令：全局至多招抚 3 城（法统不能滥施）
const DECREE_DEF_CAP: int = 170
const DECREE_GOLD_COST: int = 35
const DECREE_TOTAL_CAP: int = 3
const DECREE_PRESTIGE_GAIN: int = 2

## 安民屯垦：成本固定（人口 70 / 粮 35），可安无主地，也可招抚城防 ≤45 的弱城
const SETTLE_DEF_CAP: int = 200
const SETTLE_POP_COST: int = 70
const SETTLE_FOOD_COST: int = 35
const SETTLE_REL_PENALTY: int = 25

## 劫掠：需武力 ≥10；遇敌地需破防（战力 + 围城×8 vs 城防）
const RAID_MIN_WEAPON: int = 10
const RAID_SIEGE_ATK_PER_LAYER: int = 8
const RAID_WEAPON_COST: int = 15
const RAID_FAIL_WEAPON_LOSS: int = 5
const RAID_FAIL_POP_LOSS: int = 20
const RAID_REL_PENALTY: int = 35
const RAID_PRESTIGE_COST: int = 5
const RAID_LOOT_MAX: int = 32
const RAID_LOOT_BASE: int = 8


## 收买：银票 -2、金 -10，直接把相邻低防之地收归己有（守军叛变归附）
static func bribe(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var lines: Array[String] = []
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty():
		return RuleUtil.result_lines(lines)
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = _fname(f, fac)
	var sname: String = _sname(s)
	var owns: Array[String] = RuleUtil.owned_ids(st, fac)
	var exile: bool = owns.is_empty()

	if not (exile or RuleUtil.adjacent_to(s, owns)):
		return RuleUtil.result_lines(["%s收买%s失败：不相邻" % [fname, sname]])
	if GameStateScript.site_def(s) > BRIBE_DEF_CAP:
		return RuleUtil.result_lines(["%s收买%s失败：防御过高(>%d)" % [fname, sname, BRIBE_DEF_CAP]])

	var owner: String = _owner_of(s)
	var is_foreign: bool = owner != "" and owner != fac
	if is_foreign and RuleUtil.has_pact(st, fac, owner):
		return RuleUtil.result_lines(["%s欲收买%s，然与%s有【永好之约】，天道不许，作罢" % [fname, sname, _other_name(st, owner)]])
	if is_foreign and not exile and RuleUtil.just_captured(st, s):
		return RuleUtil.result_lines(["%s欲收买%s，然其新附未稳、天道不许速夺" % [fname, sname]])

	if float(f.get("silver", 0.0)) < float(BRIBE_SILVER_COST) or float(f.get("gold", 0.0)) < float(BRIBE_GOLD_COST):
		return RuleUtil.result_lines(["%s收买%s失败：银票/金不足" % [fname, sname]])

	f["silver"] = float(f.get("silver", 0.0)) - float(BRIBE_SILVER_COST)
	f["gold"] = float(f.get("gold", 0.0)) - float(BRIBE_GOLD_COST)
	if is_foreign:
		RuleUtil.add_rel(st, fac, owner, -BRIBE_REL_PENALTY)
	RuleUtil.capture(st, s, fac)
	if fac == "royalist":
		f["prestige"] = float(f.get("prestige", 0.0)) + 2.0
	lines.append("%s收买%s，守军叛变归附（银票-%d 金-%d）" % [fname, sname, BRIBE_SILVER_COST, BRIBE_GOLD_COST])
	return RuleUtil.result(lines, 2)


## 诏令：【保皇党专属】金 -35，以法统招抚相邻无主之地（全局至多 3 城）
static func decree(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = _fname(f, fac)
	# 【保皇党专属】engine.js 原先无势力校验：任何势力都能下诏，而 +2 声望恒加给保皇党
	#   （等于替对手刷分），全局 3 次额度也会被任一方耗光。
	if fac != "royalist":
		return RuleUtil.result_lines(["%s非法统所系，诏令无人听命" % fname])

	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty():
		return RuleUtil.result_lines([])
	var sname: String = _sname(s)
	var owns: Array[String] = RuleUtil.owned_ids(st, fac)
	if not (owns.is_empty() or RuleUtil.adjacent_to(s, owns)):
		return RuleUtil.result_lines(["%s诏令%s失败：不相邻" % [fname, sname]])
	if _owner_of(s) != "":
		return RuleUtil.result_lines(["%s诏令%s失败：非空城不纳（仅号召无主）" % [fname, sname]])
	if GameStateScript.site_def(s) > DECREE_DEF_CAP:
		return RuleUtil.result_lines(["%s诏令%s失败：城防过高(>%d)" % [fname, sname, DECREE_DEF_CAP]])
	if float(f.get("gold", 0.0)) < float(DECREE_GOLD_COST):
		return RuleUtil.result_lines(["%s诏令%s失败：犒赏不足(需金%d)" % [fname, sname, DECREE_GOLD_COST]])

	var used: int = int(st.get("decreeTotal", 0))
	if used >= DECREE_TOTAL_CAP:
		return RuleUtil.result_lines(["%s欲再下诏%s，然法统威严已竭（一场至多招抚%d城），只能以兵戈取之" % [fname, sname, DECREE_TOTAL_CAP]])

	f["gold"] = float(f.get("gold", 0.0)) - float(DECREE_GOLD_COST)
	st["decreeTotal"] = used + 1
	RuleUtil.capture(st, s, fac)
	f["prestige"] = float(f.get("prestige", 0.0)) + float(DECREE_PRESTIGE_GAIN)
	var left: int = DECREE_TOTAL_CAP - (used + 1)
	return RuleUtil.result(["%s下诏%s，守民归附（法统+%d声望 金-%d，尚可招抚%d城）" % [
		fname, sname, DECREE_PRESTIGE_GAIN, DECREE_GOLD_COST, left]], 2)


## 安民屯垦：【平民专属】人口 -70、粮 -35，安无主之地或招抚城防 ≤200 的弱城
static func settle(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	if fac != "civilian":
		return RuleUtil.result_lines([])
	var lines: Array[String] = []
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty():
		return RuleUtil.result_lines(lines)
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = _fname(f, fac)
	var sname: String = _sname(s)
	var owns: Array[String] = RuleUtil.owned_ids(st, fac)
	var exile: bool = owns.is_empty()

	if not (exile or RuleUtil.adjacent_to(s, owns)):
		return RuleUtil.result_lines(["%s安民%s失败：不相邻" % [fname, sname]])

	var owner: String = _owner_of(s)
	if owner == fac:
		return RuleUtil.result_lines(["%s已治%s" % [fname, sname]])
	var is_foreign: bool = owner != ""
	if is_foreign and GameStateScript.site_def(s) > SETTLE_DEF_CAP:
		return RuleUtil.result_lines(["%s安民%s失败：其地城防稳固(>%d)，民心未附" % [fname, sname, SETTLE_DEF_CAP]])
	if is_foreign and RuleUtil.has_pact(st, fac, owner):
		return RuleUtil.result_lines(["%s欲安%s，然与%s有【永好之约】在身，天道不许背约" % [fname, sname, _other_name(st, owner)]])
	if is_foreign and not exile and RuleUtil.just_captured(st, s):
		return RuleUtil.result_lines(["%s欲安%s，然其新附未稳、天道不许速夺" % [fname, sname]])
	if float(f.get("pop", 0.0)) < float(SETTLE_POP_COST) or float(f.get("food", 0.0)) < float(SETTLE_FOOD_COST):
		return RuleUtil.result_lines(["%s安民%s失败：人口或粮不足（需人口%d粮%d）" % [
			fname, sname, SETTLE_POP_COST, SETTLE_FOOD_COST]])

	f["pop"] = float(f.get("pop", 0.0)) - float(SETTLE_POP_COST)
	f["food"] = float(f.get("food", 0.0)) - float(SETTLE_FOOD_COST)
	if is_foreign:
		RuleUtil.add_rel(st, fac, owner, -SETTLE_REL_PENALTY)
	RuleUtil.capture(st, s, fac)
	lines.append("%s迁民安%s（人口-%d 粮-%d），%s" % [fname, sname, SETTLE_POP_COST, SETTLE_FOOD_COST,
		"守军感其仁德而倒戈" if is_foreign else "流民感其德而附"])
	return RuleUtil.result(lines, 2)


## 劫掠：【土匪专属】武 -15（受阻则武 -5、人口 -20），夺相邻之地并掳金
static func raid(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	if fac != "bandit":
		return RuleUtil.result_lines([])
	var lines: Array[String] = []
	var s: Dictionary = GameStateScript.site(st, String(act.get("site", "")))
	if s.is_empty():
		return RuleUtil.result_lines(lines)
	var f: Dictionary = GameStateScript.faction(st, fac)
	var fname: String = _fname(f, fac)
	var sname: String = _sname(s)
	var owns: Array[String] = RuleUtil.owned_ids(st, fac)
	var exile: bool = owns.is_empty()

	if not (exile or RuleUtil.adjacent_to(s, owns)):
		return RuleUtil.result_lines(["%s劫掠%s失败：不相邻" % [fname, sname]])
	var owner: String = _owner_of(s)
	var is_foreign: bool = owner != "" and owner != fac
	if is_foreign and RuleUtil.has_pact(st, fac, owner):
		return RuleUtil.result_lines(["%s欲劫%s，然有【永好之约】在身，天道不许" % [fname, sname]])
	if float(f.get("weapon", 0.0)) < float(RAID_MIN_WEAPON):
		return RuleUtil.result_lines(["%s劫掠%s失败：武力不足(需%d)" % [fname, sname, RAID_MIN_WEAPON]])
	if is_foreign and not exile and RuleUtil.just_captured(st, s):
		return RuleUtil.result_lines(["%s欲劫%s，然其新附未稳、天道不许速夺" % [fname, sname]])

	# 遇敌地需破防（注意：劫掠的围城系数是 8，与 expand 的 20 不同 —— 这是原设计的差异）
	if is_foreign:
		var siege: int = int(s.get("siege", 0))
		var atk: int = int(float(f.get("weapon", 0.0))) + siege * RAID_SIEGE_ATK_PER_LAYER + RuleUtil.rand6()
		var def: int = GameStateScript.site_def(s) + RuleUtil.rand6()
		if atk <= def:
			s["siege"] = siege + 1
			s["siegeAt"] = int(st.get("round", 0))
			s["defPerm"] = int(s.get("defPerm", 0)) - 5
			f["weapon"] = float(f.get("weapon", 0.0)) - float(RAID_FAIL_WEAPON_LOSS)
			f["pop"] = float(f.get("pop", 0.0)) - float(RAID_FAIL_POP_LOSS)
			lines.append("%s劫掠%s受阻（攻%d<守%d），折兵%d、声望蒙尘；其地已感匪患（再攻+%d）" % [
				fname, sname, atk, def, RAID_FAIL_POP_LOSS, int(s.get("siege", 0)) * 20])
			return RuleUtil.result(lines, 2)

	# 破城：掳掠府库（所得取决于该地富庶程度）
	f["weapon"] = float(f.get("weapon", 0.0)) - float(RAID_WEAPON_COST)
	var out: Dictionary = s.get("output", {}) as Dictionary
	var rich: float = float(out.get("gold", 0)) + float(out.get("food", 0))
	var loot: int = mini(RAID_LOOT_MAX, RAID_LOOT_BASE + int(floor(rich * 0.5)) + (randi() % 7))
	f["gold"] = float(f.get("gold", 0.0)) + float(loot)
	if is_foreign:
		RuleUtil.add_rel(st, fac, owner, -RAID_REL_PENALTY)
	RuleUtil.capture(st, s, fac)
	s["siege"] = 0
	f["prestige"] = maxf(-100.0, float(f.get("prestige", 0.0)) - float(RAID_PRESTIGE_COST))
	lines.append("%s匪众劫掠%s，守土易主（武-%d 声望-%d，掳金+%d）" % [
		fname, sname, RAID_WEAPON_COST, RAID_PRESTIGE_COST, loot])
	return RuleUtil.result(lines, 2)


# ─────────────────────────── 辅助 ───────────────────────────


static func _fname(f: Dictionary, fac: String) -> String:
	return String(f.get("name", fac))


static func _sname(s: Dictionary) -> String:
	return String(s.get("name", ""))


static func _owner_of(s: Dictionary) -> String:
	var o: Variant = s.get("owner", null)
	return "" if o == null else String(o)


static func _other_name(st: Dictionary, key: String) -> String:
	return String(GameStateScript.faction(st, key).get("name", key))
