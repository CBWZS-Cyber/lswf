extends RefCounted
## 天道任务（「天命」）、许愿额度、天神满意度 —— 对应 engine.js 的同名函数。
##
## 【为什么单独一个文件】它是"天道"这一整套机制（任务 / 额度 / 满意度），
##   与许愿文本解析（wish.gd）、回合编排（round.gd）都不同 —— 一个文件一件事。
##
## 【两侧同改】本文件是 engine.js 的逐条移植，**改一侧必须改另一侧**：
##   engine.js → rollMandate / mandateText / mandateDone / tickMandates /
##                consumeWish / refundWish / favorOf / favorMult / spendFavor / gainFavor

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 两个天命之间的间隔回合（防连刷）
const MANDATE_GAP: int = 3

const RES_NAME: Dictionary = {
	"pop": "人口", "food": "粮", "weapon": "武",
	"gold": "金", "prestige": "声望", "spiritMax": "精神上限",
}

# ─────────────────────── 天神满意度 ───────────────────────

static func favor_of(f: Dictionary) -> float:
	var v: Variant = f.get("favor", null)
	var x: float = GameStateScript.FAVOR_INIT if v == null else float(v)
	return clampf(x, 0.0, GameStateScript.FAVOR_MAX)


## 实现力度倍率：0.2（天心倦怠）～ 1.0（天心大悦）；开局中性 50 → 0.6
static func favor_mult(f: Dictionary) -> float:
	return 0.2 + 0.8 * (favor_of(f) / GameStateScript.FAVOR_MAX)


static func spend_favor(f: Dictionary) -> void:
	f["favor"] = maxf(0.0, favor_of(f) - GameStateScript.FAVOR_COST)


static func gain_favor(f: Dictionary, n: float) -> void:
	f["favor"] = minf(GameStateScript.FAVOR_MAX, favor_of(f) + n)


# ─────────────────────── 许愿额度 ───────────────────────

static func consume_wish(f: Dictionary) -> bool:
	if not f.has("wishQuota") or f["wishQuota"] == null:
		f["wishQuota"] = 1
	var q: int = int(f["wishQuota"])
	if q <= 0:
		return false
	f["wishQuota"] = q - 1
	f["wishUsed"] = (q - 1) <= 0
	return true


static func refund_wish(f: Dictionary) -> void:
	f["wishQuota"] = int(f.get("wishQuota", 0)) + 1
	f["wishUsed"] = false


# ─────────────────────── 天命 ───────────────────────

## 各势力的"本命资源"：天命优先考较其立身之本
static func _res_key(fac: String) -> String:
	match fac:
		"merchant": return "gold"
		"royalist": return "prestige"
		"esper": return "spiritMax"
		"civilian": return "pop"
		_: return "weapon"


static func roll(g: Dictionary, fac: String) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var own: int = RuleUtil.count_owned(g, fac, false)
	var n: int = int((g.get("mandateCount", {}) as Dictionary).get(fac, 0))
	var span: int = 3 + mini(3, n)
	var key: String = _res_key(fac)
	var r: int = int(g.get("round", 0))
	var kinds: Array = [
		{ "kind": "seize", "base": own, "need": 1 + (1 if n >= 2 else 0), "deadline": r + span },
		{ "kind": "hold", "base": own, "deadline": r + span },
		{ "kind": "resource", "key": key,
			"need": int(round(float(f.get(key, 0.0)) * (0.25 + n * 0.1))) + 20, "deadline": r + span },
	]
	if fac == "esper" or _secret_count(g, fac) >= 1:
		kinds.append({ "kind": "secret", "base": _secret_count(g, fac),
			"need": 1 + (1 if n >= 2 else 0), "deadline": r + span })
	return kinds[randi() % kinds.size()]


static func text(g: Dictionary, m: Dictionary) -> String:
	var left: int = maxi(1, int(m.get("deadline", 0)) - int(g.get("round", 0)))
	match String(m.get("kind", "")):
		"seize":
			return "%d 回合内再取 %d 处据点" % [left, int(m.get("need", 1))]
		"hold":
			return "%d 回合内不失一处疆土" % left
		"resource":
			var k: String = String(m.get("key", ""))
			return "使%s达到 %d" % [String(RES_NAME.get(k, k)), int(m.get("need", 0))]
		"secret":
			return "占据 %d 处秘境灵脉" % int(m.get("need", 1))
	return "循天道而行"


static func done(g: Dictionary, fac: String, m: Dictionary) -> bool:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var own: int = RuleUtil.count_owned(g, fac, false)
	match String(m.get("kind", "")):
		"seize":
			return own >= int(m.get("base", 0)) + int(m.get("need", 1))
		"hold":
			return int(g.get("round", 0)) >= int(m.get("deadline", 0)) and own >= int(m.get("base", 0))
		"resource":
			var k: String = String(m.get("key", ""))
			return float(f.get(k, 0.0)) >= float(m.get("need", 0))
		"secret":
			return _secret_count(g, fac) >= int(m.get("base", 0)) + int(m.get("need", 1))
	return false


## 每回合检查：发放新天命 / 判定达成 / 到期未践。返回战报行。
##   ⚠️ 达成后必须 continue —— 否则同一 tick 内又发又判。
static func tick(g: Dictionary) -> Array:
	var lines: Array = []
	var ms: Dictionary = g.get("mandates", {}) as Dictionary
	var at: Dictionary = g.get("mandateAt", {}) as Dictionary
	var cnt: Dictionary = g.get("mandateCount", {}) as Dictionary
	var r: int = int(g.get("round", 0))

	for key: String in RuleDataScript.faction_keys():
		var f: Dictionary = GameStateScript.faction(g, key)
		if f.get("alive", true) == false or float(f.get("pop", 0.0)) <= 0.0:
			ms[key] = null
			continue
		if not at.has(key) or at[key] == null:
			at[key] = 1
		if not cnt.has(key) or cnt[key] == null:
			cnt[key] = 0

		var m: Variant = ms.get(key, null)
		if m == null:
			if r >= int(at[key]):
				var nm: Dictionary = roll(g, key)
				ms[key] = nm
				lines.append("【天命】%s得天道垂示：%s。（限期之内践行，则再获一次许愿之机）"
					% [String(f.get("name", key)), text(g, nm)])
			continue

		var md: Dictionary = m as Dictionary
		if done(g, key, md):
			f["wishQuota"] = int(f.get("wishQuota", 0)) + 1
			f["wishUsed"] = false
			gain_favor(f, GameStateScript.FAVOR_MANDATE)
			lines.append("【天命已成】%s践天道之托，天心大悦 —— 再赐一次许愿之机（现共 %d 次），天心满意度 %d。"
				% [String(f.get("name", key)), int(f["wishQuota"]), int(round(favor_of(f)))])
			ms[key] = null
			cnt[key] = int(cnt[key]) + 1
			at[key] = r + MANDATE_GAP
			continue

		if r >= int(md.get("deadline", 0)):
			f["prestige"] = maxf(0.0, float(f.get("prestige", 0.0)) - 5.0)
			lines.append("【天命未践】%s未践天道所托，天心微愠（声望 -5）。" % String(f.get("name", key)))
			ms[key] = null
			at[key] = r + MANDATE_GAP

	return lines


static func _secret_count(g: Dictionary, fac: String) -> int:
	var n: int = 0
	for s: Dictionary in g.get("sites", []) as Array:
		if s.get("secret", false) != true:
			continue
		var o: Variant = s.get("owner", null)
		if o != null and String(o) == fac:
			n += 1
	return n
