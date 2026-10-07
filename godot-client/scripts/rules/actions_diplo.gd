extends RefCounted
## 外交命令（对应 engine.js 的 handleDiplo）。
##   befriend 示好 / propose 结盟 / sow 离间 / menace 威慑 / break 毁盟或宣战
##   vassalize 令其称臣 / submit 向他人称臣 / trade 贸易
##
## 与 engine.js 一致的两个要点：
## 1) 无论命令是否生效，**都扣 1 点行动点**（engine.js 在调用处 `ap -= 1`，不看返回值）；
## 2) target 缺失或指向自己时直接返回，但仍扣点。
##
## 【已知】外交全套在 AI 自走局里使用率为 0（AI 只在"被夺舍"分支调过一次），
##   且胜利条件明确"附庸地盘不计入宗主"——所以外交目前基本不影响胜负。
##   是否把它接进胜利条件由规则作者定（见 _review 机制评审）。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

## 缔盟基础成功率 = ALLY_BASE + 关系/ALLY_REL_DIVISOR
const ALLY_BASE: float = 0.4
const ALLY_REL_DIVISOR: float = 200.0
const ALLY_REL_SET: int = 60
const ALLY_FAIL_REL: int = 5

## 称臣成功率
const VASSALIZE_BASE: float = 0.5
const VASSALIZE_REL_THRESHOLD: int = 30
const VASSALIZE_PRESTIGE_GAIN: int = 10
const VASSALIZE_FAIL_REL: int = 5
const SUBMIT_CHANCE: float = 0.7

## 撕毁盟约的代价
const BREAK_REL_SET: int = -80
const PACT_BREAK_PRESTIGE_LOSS: int = 30
const PACT_BREAK_VICTIM_PRESTIGE: int = 10
const PACT_BREAK_WORLD_REL: int = -35
const PACT_BREAK_WORLD_WEAPON: int = 10
const BREAK_ALLY_PRESTIGE_LOSS: int = 10

## 商盟的贸易汇率优待
const MERCHANT_TRADE_RATE: float = 0.8
const DEFAULT_TRADE_RATE: float = 1.0


## 执行一条外交命令；返回 RuleUtil.result(lines, 1)。
static func diplo(st: Dictionary, fac: String, act: Dictionary) -> Dictionary:
	var lines: Array[String] = []
	var target: String = String(act.get("target", ""))
	if target == "" or target == fac:
		return RuleUtil.result(lines, 1)

	var f: Dictionary = GameStateScript.faction(st, fac)
	var t: Dictionary = GameStateScript.faction(st, target)
	var fname: String = String(f.get("name", fac))
	var tname: String = String(t.get("name", target))
	var cmd: String = String(act.get("cmd", ""))

	match cmd:
		"befriend":
			RuleUtil.add_rel(st, fac, target, 15)
			lines.append("%s向%s示好（关系%d）" % [fname, tname, RuleUtil.rel_of(st, fac, target)])
		"propose":
			var r: int = RuleUtil.rel_of(st, fac, target)
			if randf() < ALLY_BASE + float(r) / ALLY_REL_DIVISOR:
				RuleUtil.set_rel(st, fac, target, ALLY_REL_SET)
				(st.get("allies", {}) as Dictionary)[RuleUtil.pair(fac, target)] = true
				lines.append("%s与%s结盟！" % [fname, tname])
			else:
				RuleUtil.add_rel(st, fac, target, ALLY_FAIL_REL)
				lines.append("%s提议结盟被拒（关系%d）" % [fname, tname, RuleUtil.rel_of(st, fac, target)])
		"sow":
			_sow(st, fac, target, lines, fname)
		"menace":
			RuleUtil.add_rel(st, fac, target, -10)
			lines.append("%s威慑%s（关系%d）" % [fname, tname, RuleUtil.rel_of(st, fac, target)])
		"break":
			_break(st, fac, target, lines, fname, tname)
		"vassalize":
			_vassalize(st, fac, target, lines, fname, tname)
		"submit":
			if randf() < SUBMIT_CHANCE:
				(st.get("vassal", {}) as Dictionary)[fac] = target
				lines.append("%s向%s称臣（求庇护）" % [fname, tname])
			else:
				lines.append("%s称臣被拒" % fname)
		"trade":
			_trade(st, fac, target, act, lines, fname, tname)

	return RuleUtil.result(lines, 1)


## 离间：让 target 与其他各方的关系一并恶化
static func _sow(st: Dictionary, fac: String, target: String, lines: Array[String], fname: String) -> void:
	var keys: PackedStringArray = RuleDataScript.faction_keys()
	var others: Array[String] = []
	for k: String in keys:
		if k != fac:
			others.append(k)
	var main: String = target if others.has(target) else (others[0] if others.size() > 0 else "")
	if main == "":
		return
	for k: String in others:
		if k != main:
			RuleUtil.add_rel(st, main, k, -15)
	lines.append("%s离间%s与其他势力（关系恶化）" % [fname, String(GameStateScript.faction(st, main).get("name", main))])


## 毁盟或宣战；若背弃【永好之约】则遭天下共讨
static func _break(st: Dictionary, fac: String, target: String, lines: Array[String],
		fname: String, tname: String) -> void:
	var allies: Dictionary = st.get("allies", {}) as Dictionary
	var pacts: Dictionary = st.get("pacts", {}) as Dictionary
	var key: String = RuleUtil.pair(fac, target)
	var was_ally: bool = allies.get(key, false) == true
	var had_pact: bool = pacts.has(key)

	RuleUtil.set_rel(st, fac, target, BREAK_REL_SET)
	allies[key] = false

	if had_pact:
		pacts.erase(key)
		var f: Dictionary = GameStateScript.faction(st, fac)
		f["prestige"] = float(f.get("prestige", 0.0)) - float(PACT_BREAK_PRESTIGE_LOSS)
		var t: Dictionary = GameStateScript.faction(st, target)
		t["prestige"] = float(t.get("prestige", 0.0)) + float(PACT_BREAK_VICTIM_PRESTIGE)
		for k: String in RuleDataScript.faction_keys():
			if k == fac or k == target:
				continue
			var kf: Dictionary = GameStateScript.faction(st, k)
			if kf.get("alive", true) == false:
				continue
			RuleUtil.add_rel(st, k, fac, PACT_BREAK_WORLD_REL)
			kf["weapon"] = float(kf.get("weapon", 0.0)) + float(PACT_BREAK_WORLD_WEAPON)
		lines.append("【天下共讨】%s撕毁与%s的【永好之约】！背信弃义，声望 -%d；其余势力义愤填膺，纷起共讨（对%s关系 %d，各自备战）。" % [
			fname, tname, PACT_BREAK_PRESTIGE_LOSS, fname, PACT_BREAK_WORLD_REL])
	elif was_ally:
		var f2: Dictionary = GameStateScript.faction(st, fac)
		f2["prestige"] = float(f2.get("prestige", 0.0)) - float(BREAK_ALLY_PRESTIGE_LOSS)
		lines.append("%s与%s破盟宣战" % [fname, tname])
	else:
		lines.append("%s与%s宣战" % [fname, tname])


## 令其称臣：关系够好或己方地盘更多时才有戏
static func _vassalize(st: Dictionary, fac: String, target: String, lines: Array[String],
		fname: String, tname: String) -> void:
	var r: int = RuleUtil.rel_of(st, fac, target)
	var ok: bool = r >= VASSALIZE_REL_THRESHOLD \
		or RuleUtil.count_owned(st, fac, true) > RuleUtil.count_owned(st, target, true)
	if ok and randf() < VASSALIZE_BASE + float(r) / ALLY_REL_DIVISOR:
		(st.get("vassal", {}) as Dictionary)[target] = fac
		var f: Dictionary = GameStateScript.faction(st, fac)
		f["prestige"] = float(f.get("prestige", 0.0)) + float(VASSALIZE_PRESTIGE_GAIN)
		lines.append("%s向%s称臣（成附庸）" % [tname, fname])
	else:
		RuleUtil.add_rel(st, fac, target, VASSALIZE_FAIL_REL)
		lines.append("%s令%s称臣失败" % [fname, tname])


## 贸易：关系非负时互换成资源；商盟汇率更优
static func _trade(st: Dictionary, fac: String, target: String, act: Dictionary,
		lines: Array[String], fname: String, tname: String) -> void:
	if RuleUtil.rel_of(st, fac, target) < 0:
		return
	var give_v: Variant = act.get("give", null)
	var get_v: Variant = act.get("get", null)
	if typeof(give_v) != TYPE_DICTIONARY or typeof(get_v) != TYPE_DICTIONARY:
		return
	var give: Dictionary = give_v as Dictionary
	var get: Dictionary = get_v as Dictionary
	var rate: float = MERCHANT_TRADE_RATE if fac == "merchant" else DEFAULT_TRADE_RATE
	var f: Dictionary = GameStateScript.faction(st, fac)
	var t: Dictionary = GameStateScript.faction(st, target)

	# 先付出（按汇率折算，不足则该项不执行）
	for k: Variant in give.keys():
		var key: String = String(k)
		var amt: float = maxf(0.0, floor(float(give[k]) * rate))
		if amt > 0.0 and float(f.get(key, 0.0)) >= amt:
			f[key] = float(f.get(key, 0.0)) - amt
			t[key] = float(t.get(key, 0.0)) + amt
	# 再收取（按原值；对方不足则该项不执行）
	for k2: Variant in get.keys():
		var key2: String = String(k2)
		var amt2: float = float(get[k2])
		if amt2 > 0.0 and float(t.get(key2, 0.0)) >= amt2:
			t[key2] = float(t.get(key2, 0.0)) - amt2
			f[key2] = float(f.get(key2, 0.0)) + amt2
	var tail: String = "（商盟汇率优）" if fac == "merchant" else ""
	lines.append("%s与%s贸易%s" % [fname, tname, tail])
