extends RefCounted
## 规则引擎的共用小工具。
##
## 这些函数被多个 action 文件复用（capture 被 expand/bribe/raid/settle/decree 都要用），
## 因此独立成文件，避免在每个 action 文件里各抄一遍而产生分叉。
##
## 与 engine.js 的对应关系逐函数注明；行为必须一致，回归测试逐条对照。

const GameStateScript := preload("res://scripts/rules/game_state.gd")


## 掷 1d6（对应 engine.js 的 rand6）
static func rand6() -> int:
	return 1 + randi() % 6


## 无序对键 'a|b'（对应 engine.js 的 pair）—— 用于盟友/盟约这类无向关系
static func pair(a: String, b: String) -> String:
	if a < b:
		return "%s|%s" % [a, b]
	return "%s|%s" % [b, a]


## 设定双向关系值（对应 engine.js 的 setRel）
static func set_rel(st: Dictionary, a: String, b: String, v: int) -> void:
	var rel: Dictionary = st.get("rel", {}) as Dictionary
	if not (rel.has(a) and rel.has(b)):
		return
	(rel[a] as Dictionary)[b] = v
	(rel[b] as Dictionary)[a] = v


## 增减双向关系值并钳制到 [-100, 100]（对应 engine.js 的 addRel）
static func add_rel(st: Dictionary, a: String, b: String, d: int) -> void:
	var rel: Dictionary = st.get("rel", {}) as Dictionary
	if not (rel.has(a) and rel.has(b)):
		return
	var row_a: Dictionary = rel[a] as Dictionary
	var cur: int = clampi(int(row_a.get(b, 0)) + d, -100, 100)
	row_a[b] = cur
	(rel[b] as Dictionary)[a] = cur


## 读取双向关系值
static func rel_of(st: Dictionary, a: String, b: String) -> int:
	var rel: Dictionary = st.get("rel", {}) as Dictionary
	if not rel.has(a):
		return 0
	return int((rel[a] as Dictionary).get(b, 0))


## 两方之间是否有【永好之约】（盟约期间不得互相开战，撕毁者遭天下共讨）
static func has_pact(st: Dictionary, a: String, b: String) -> bool:
	var pacts: Dictionary = st.get("pacts", {}) as Dictionary
	return pacts.has(pair(a, b))


## 目标据点是否与给定的一组据点相邻（对应 engine.js 的 `s.adj.some(id => owns.includes(id))`）。
## 这是"扩张可行性"的基本判定，被 actions_expand / actions_special / AI 共用，故放在此处。
static func adjacent_to(s: Dictionary, ids: Array[String]) -> bool:
	for a: Variant in s.get("adj", []) as Array:
		if ids.has(String(a)):
			return true
	return false


## 该势力实际控制的据点 id（对应 engine.js 的 ownedSites）
## include_vassal=true 时，附庸的领地也计入（用于"是否有立锥之地"这类判定）
static func owned_ids(st: Dictionary, fac: String, include_vassal: bool = true) -> Array[String]:
	var ids: Array[String] = []
	for s: Dictionary in st.get("sites", []) as Array:
		if is_owner(s, fac):
			ids.append(String(s.get("id", "")))
	if include_vassal:
		var vassal: Dictionary = st.get("vassal", {}) as Dictionary
		for v: Variant in vassal.keys():
			if String(vassal[v]) != fac:
				continue
			for s2: Dictionary in st.get("sites", []) as Array:
				if is_owner(s2, String(v)):
					ids.append(String(s2.get("id", "")))
	return ids


static func count_owned(st: Dictionary, fac: String, include_vassal: bool = true) -> int:
	return owned_ids(st, fac, include_vassal).size()


## 该地是否处于"新占保护期"（对应 engine.js 的 justCaptured）
static func just_captured(st: Dictionary, s: Dictionary) -> bool:
	return int(s.get("inst", -1)) == int(st.get("round", 0))


## 占地统一入口（对应 engine.js 的 capture）。
##   易主时：旧日本据根基尽失（settledBase / settled 归零）、围城之势清零、记录入驻回合。
##   【已知取舍】这里是"地图防御正反馈塌陷"的根因（易主后防御从 460 掉到 152 且不可恢复）——
##   engine.js 也是这个行为，为保持两侧一致故照搬；是否改为"衰减而非归零"由规则作者定。
static func capture(st: Dictionary, s: Dictionary, fac: String) -> void:
	if not is_owner(s, fac):
		s["inst"] = int(st.get("round", 0))
		s["settledBase"] = 0
		s["settled"] = 0
		s["siege"] = 0
	s["owner"] = fac


## 把战报行与"实际消耗的行动点"打包返回。
## GDScript 的 int 是值类型，无法像 JS 那样在闭包里 `ap -= 1`，
## 故由每个动作函数自行申报消耗，调度器统一扣减。
static func result(lines: Array[String], ap_cost: int) -> Dictionary:
	return {"lines": lines, "ap_cost": ap_cost}


## 空结果（动作未成立：不扣点、不产出行或仅产出行）
static func result_lines(lines: Array[String]) -> Dictionary:
	return {"lines": lines, "ap_cost": 0}


## 该据点是否属于某势力（owner 为 null 表示无主）
static func is_owner(s: Dictionary, fac: String) -> bool:
	var o: Variant = s.get("owner", null)
	return o != null and String(o) == fac
