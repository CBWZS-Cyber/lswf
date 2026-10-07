extends RefCounted
## 胜负判定与淘汰（对应 engine.js 的 checkVictory / checkElimination）。
##
## 五方非对称胜利条件（门槛数值取自 rulebook 未存的引擎常量，此处写死并注明来源；
## 改门槛请改 engine.js 后同步此处，并重跑平衡对照）。
##
## 【实测要点】400 局里约 73% 由条件胜利触发、27% 落到 20 回合终裁。
##   但商盟的"财可通神"条件达成率仅 0.3%（其胜场 99% 靠终裁）——
##   门槛 430 是商盟 20 回合均值（约 284）的 1.5 倍，其他四方都在 1.0~1.1 倍。
##   是否下调由规则作者定（见 lswf/_review/机制评审.md）。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

## 平民：占 ≥4 城 + 声望 ≥85
const CIVILIAN_LAND: int = 4
const CIVILIAN_PRESTIGE: int = 85
## 土匪：占 ≥4 城 + 金 ≥345 + 武 ≥200
const BANDIT_LAND: int = 4
const BANDIT_GOLD: int = 345
const BANDIT_WEAPON: int = 200
## 异能者：秘境 ≥3 + 精神上限 ≥150
const ESPER_SECRETS: int = 3
const ESPER_SPIRIT_MAX: int = 150
## 商盟：占 ≥4 城（含商港）+ 金 ≥430 + 武 ≥480 + 银票 ≥18
const MERCHANT_LAND: int = 4
const MERCHANT_GOLD: int = 430
const MERCHANT_WEAPON: int = 480
const MERCHANT_SILVER: int = 18
const PORT_ID: String = "port"
## 保皇党：占 ≥4 城（含旧都）+ 声望 ≥50
const ROYALIST_LAND: int = 4
const ROYALIST_PRESTIGE: int = 50
const OLD_CAPITAL_ID: String = "old_capital"

## 流亡缓冲：连续无地几回合才真正出局
const EXILE_TURNS_LIMIT: int = 2
## 逼和终裁的回合数
const FINAL_ROUND: int = 20
## 终裁综合评分权重：地盘 > 兵力 > 民心 > 人口；金钱仅在转化为兵力后才计分
const SCORE_LAND: float = 90.0
const SCORE_WEAPON: float = 1.6
const SCORE_PRESTIGE: float = 1.5
const SCORE_POP: float = 0.6
const SCORE_GOLD: float = 0.2
const SCORE_GOLD_CAP: float = 200.0


## 检查是否有人达成胜利条件。返回 {} 或 {"winner": key, "reason": str}
static func check_victory(st: Dictionary) -> Dictionary:
	var c: Dictionary = GameStateScript.faction(st, "civilian")
	var b: Dictionary = GameStateScript.faction(st, "bandit")
	var e: Dictionary = GameStateScript.faction(st, "esper")
	var m: Dictionary = GameStateScript.faction(st, "merchant")
	var r: Dictionary = GameStateScript.faction(st, "royalist")

	# 胜利一律只认【自有地盘】：附庸是盟友，其地盘不计入宗主统治
	if _pop(c) > 0.0 and RuleUtil.count_owned(st, "civilian", false) >= CIVILIAN_LAND \
			and _prestige(c) >= float(CIVILIAN_PRESTIGE):
		return _win("civilian", "占≥%d据点且声望≥%d（以德服人）" % [CIVILIAN_LAND, CIVILIAN_PRESTIGE])

	if _pop(b) > 0.0 and RuleUtil.count_owned(st, "bandit", false) >= BANDIT_LAND \
			and float(b.get("gold", 0.0)) >= float(BANDIT_GOLD) and float(b.get("weapon", 0.0)) >= float(BANDIT_WEAPON):
		return _win("bandit", "占≥%d据点且金≥%d武≥%d（立山头）" % [BANDIT_LAND, BANDIT_GOLD, BANDIT_WEAPON])

	var secrets: int = _secrets_owned(st)
	if _pop(e) > 0.0 and secrets >= ESPER_SECRETS and float(e.get("spiritMax", 0.0)) >= float(ESPER_SPIRIT_MAX):
		return _win("esper", "据%d处灵脉且修行圆满(精神上限≥%d)" % [secrets, ESPER_SPIRIT_MAX])

	if _pop(m) > 0.0 and RuleUtil.count_owned(st, "merchant", false) >= MERCHANT_LAND \
			and _owner_of(st, PORT_ID) == "merchant" \
			and float(m.get("gold", 0.0)) >= float(MERCHANT_GOLD) \
			and float(m.get("weapon", 0.0)) >= float(MERCHANT_WEAPON) \
			and float(m.get("silver", 0.0)) >= float(MERCHANT_SILVER):
		return _win("merchant", "占≥%d据点(含商港)且金≥%d武≥%d银票≥%d（财可通神）" % [
			MERCHANT_LAND, MERCHANT_GOLD, MERCHANT_WEAPON, MERCHANT_SILVER])

	if _pop(r) > 0.0 and RuleUtil.count_owned(st, "royalist", false) >= ROYALIST_LAND \
			and _owner_of(st, OLD_CAPITAL_ID) == "royalist" \
			and _prestige(r) >= float(ROYALIST_PRESTIGE):
		return _win("royalist", "占≥%d据点(含旧都)且声望≥%d（克复正统）" % [ROYALIST_LAND, ROYALIST_PRESTIGE])

	return {}


## 淘汰判定：人口耗尽 → 出局；失尽疆土 → 流亡缓冲 2 回合。
## 顺带判定"独霸天下"与"20 回合终裁"。返回本回合新出局的势力 key 列表。
static func check_elimination(st: Dictionary) -> Array[String]:
	var newly: Array[String] = []
	var log: Array = st.get("log", []) as Array
	var round_no: int = int(st.get("round", 0))

	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.is_empty() or f.get("alive", true) == false:
			continue
		if float(f.get("pop", 0.0)) <= 0.0:
			_eliminate(st, f, key, "人口耗尽", round_no)
			newly.append(key)
			log.append("☠ %s 人口耗尽，就此出局！" % String(f.get("name", key)))
			continue
		if RuleUtil.count_owned(st, key, true) == 0:
			var ex: int = int(f.get("exileTurns", 0)) + 1
			f["exileTurns"] = ex
			if ex >= EXILE_TURNS_LIMIT:
				_eliminate(st, f, key, "流亡二载，无地可依", round_no)
				newly.append(key)
				log.append("☠ %s 流亡二载仍无立锥之地，就此出局！" % String(f.get("name", key)))
			else:
				log.append("⚠ %s 尽失疆土，流亡在外（尚有 1 回合回旋余地，若夺回一城即可延续）" % String(f.get("name", key)))
		else:
			f["exileTurns"] = 0

	var survivors: Array[String] = []
	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(st, key)
		if f.get("alive", true) == false:
			continue
		if RuleUtil.count_owned(st, key, true) > 0:
			survivors.append(key)

	if survivors.size() == 1:
		st["status"] = GameStateScript.STATUS_OVER
		st["winner"] = survivors[0]
		st["winReason"] = "其余势力尽数出局，独霸天下"
		log.append("★ %s 胜利：%s" % [String(GameStateScript.faction(st, survivors[0]).get("name", survivors[0])), st["winReason"]])
	elif survivors.size() >= 2 and round_no >= FINAL_ROUND:
		_final_arbitration(st, survivors, log)

	return newly


## 20 回合终裁：天道按综合实力评定霸主（防盟约锁死战局）
static func _final_arbitration(st: Dictionary, survivors: Array[String], log: Array) -> void:
	var best: String = ""
	var best_score: float = -1.0
	for key: String in survivors:
		var f: Dictionary = GameStateScript.faction(st, key)
		var score: float = float(RuleUtil.count_owned(st, key, false)) * SCORE_LAND \
			+ float(f.get("weapon", 0.0)) * SCORE_WEAPON \
			+ float(f.get("prestige", 0.0)) * SCORE_PRESTIGE \
			+ float(f.get("pop", 0.0)) * SCORE_POP \
			+ minf(float(f.get("gold", 0.0)), SCORE_GOLD_CAP) * SCORE_GOLD
		if score > best_score:
			best_score = score
			best = key
	st["status"] = GameStateScript.STATUS_OVER
	st["winner"] = best
	st["winReason"] = "乱世%d回合未定，天道观其综合实力，钦定霸业所归" % FINAL_ROUND
	log.append("★ 天下纷争%d回合未决，天道终裁：%s气运最盛，承天命而王（实力评分%d）！" % [
		FINAL_ROUND, String(GameStateScript.faction(st, best).get("name", best)), roundi(best_score)])


static func _eliminate(st: Dictionary, f: Dictionary, key: String, reason: String, round_no: int) -> void:
	f["alive"] = false
	f["eliminatedAt"] = round_no
	f["eliminatedReason"] = reason


static func _win(key: String, reason: String) -> Dictionary:
	return {"winner": key, "reason": reason}


static func _pop(f: Dictionary) -> float:
	return float(f.get("pop", 0.0))


static func _prestige(f: Dictionary) -> float:
	return float(f.get("prestige", 0.0))


static func _secrets_owned(st: Dictionary) -> int:
	var n: int = 0
	for s: Dictionary in st.get("sites", []) as Array:
		if s.get("secret", false) == true and RuleUtil.is_owner(s, "esper"):
			n += 1
	return n


static func _owner_of(st: Dictionary, site_id: String) -> String:
	var s: Dictionary = GameStateScript.site(st, site_id)
	var o: Variant = s.get("owner", null)
	return "" if o == null else String(o)
