class_name RuleData
extends RefCounted
## 规则数据的唯一读取入口。
##
## 数据来源：`res://data/rulebook.json`，由 `tools/extract_rulebook.js` **从 engine.js 自动抽取**。
## 因此服务端（JS）与离线引擎（GDScript）两侧的数值构造上一致 —— 不需要人工同步。
## 要改数值请改 engine.js，然后重跑抽取脚本。
##
## 本类只做「读 + 校验」，不含任何规则逻辑。规则逻辑在后续的 game_state / actions / production 里。
## 用法：
##   if not RuleData.load_book():
##       return
##   var civ: Dictionary = RuleData.faction("civilian")

const RULEBOOK_PATH: String = "res://data/rulebook.json"

## 产出/资源字段的白名单，用于校验 rulebook.json 没写错字段名。
const RESOURCE_KEYS: PackedStringArray = [
	"pop", "food", "weapon", "gold", "prestige", "spirit", "silver",
]

## 刻意保留的不对称邻接，键为「持有该邻接的一方|缺失反向回指的一方」。
## 邻接本应严格对称，但下面两处修掉会显著改变平衡（实测单条影响可达 ±15 个百分点），
## 属于「规则作者的取舍」而非笔误，故列入白名单；白名单之外的不对称一律报错。
## 定位工具：lswf/_review/bisect_adj.js
const KNOWN_ASYMMETRIC: PackedStringArray = [
	"east_march|mist_valley",
	"jade_spring|wild_field",
]

static var _loaded: bool = false
static var _book: Dictionary = {}
static var _faction_keys: PackedStringArray = PackedStringArray()
static var _factions: Dictionary = {}
static var _sites: Array[Dictionary] = []
static var _site_index: Dictionary = {}
static var _events: Array[Dictionary] = []
static var _action_cost: Dictionary = {}
static var _initial: Dictionary = {}


## 加载数据文件。成功返回 true；失败会 push_error 并返回 false。
static func load_book() -> bool:
	if _loaded:
		return true

	var file: FileAccess = FileAccess.open(RULEBOOK_PATH, FileAccess.READ)
	if file == null:
		push_error("RuleData: 打不开 %s（错误码 %d）" % [RULEBOOK_PATH, FileAccess.get_open_error()])
		return false
	var text: String = file.get_as_text()
	file.close()

	var parsed: Variant = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("RuleData: %s 不是合法的 JSON 对象" % RULEBOOK_PATH)
		return false
	_book = parsed as Dictionary

	for key: Variant in _book.get("factionKeys", []):
		_faction_keys.append(String(key))
	_factions = _book.get("factions", {}) as Dictionary
	for entry: Variant in _book.get("sites", []) as Array:
		var site: Dictionary = entry as Dictionary
		_sites.append(site)
		_site_index[String(site.get("id", ""))] = site
	for entry2: Variant in _book.get("events", []) as Array:
		_events.append(entry2 as Dictionary)
	_action_cost = _book.get("actionCost", {}) as Dictionary
	_initial = _book.get("initialSites", {}) as Dictionary

	_loaded = true
	return true


static func is_loaded() -> bool:
	return _loaded


## 势力键顺序（决定每回合行动顺序，与 engine.js 的 FKEYS 一致）
static func faction_keys() -> PackedStringArray:
	return _faction_keys


## 某势力的初始数据（含 name / 各项资源 / ap）
static func faction(key: String) -> Dictionary:
	return _factions.get(key, {}) as Dictionary


## 全部据点定义（静态数据，不含 owner 等运行时字段）
static func sites() -> Array[Dictionary]:
	return _sites


## 按 id 取据点定义；找不到返回空字典
static func site(id: String) -> Dictionary:
	return _site_index.get(id, {}) as Dictionary


static func site_count() -> int:
	return _sites.size()


## 事件定义：[{text, res, v}]，效果已由抽取脚本反解为「资源名 + 增量」
static func events() -> Array[Dictionary]:
	return _events


## 行动点价目表（动作类型 -> 耗费）。唯一来源是 engine.js 的 ACTION_COST。
static func action_cost_table() -> Dictionary:
	return _action_cost


## 某动作类型消耗的行动点；未列出的动作按 1 点计（与 engine.js 的 actionCost() 同规则）。
static func cost_of(action_type: String) -> int:
	return int(_action_cost.get(action_type, 1))


## 某据点的开局归属：{owner: String|null, settled: int, settledBase: int}。
## 由抽取脚本跑一遍 engine.js 的 createGame() 后读出，故与引擎构造上一致。
static func initial_site(id: String) -> Dictionary:
	return _initial.get(id, {}) as Dictionary


## 全部据点的开局布局（id -> 上者同构的字典）
static func initial_sites() -> Dictionary:
	return _initial


## 数据自检：返回问题列表，空数组表示一切正常。
## 与 engine.js 无关，纯粹校验 rulebook.json 自身是否自洽（改数据后跑一次即可发现笔误）。
static func self_check() -> PackedStringArray:
	var problems: PackedStringArray = PackedStringArray()
	if not _loaded:
		problems.append("尚未加载数据文件")
		return problems

	if _faction_keys.size() != 5:
		problems.append("势力数应为 5，实际 %d" % _faction_keys.size())
	if _sites.size() != 16:
		problems.append("据点数应为 16，实际 %d" % _sites.size())
	if _events.size() != 6:
		problems.append("事件数应为 6，实际 %d" % _events.size())
	if _action_cost.is_empty():
		problems.append("行动点价目表为空（抽取脚本与 engine.js 可能已脱节）")
	for t: Variant in _action_cost.keys():
		if int(_action_cost[t]) <= 0:
			problems.append("价目表中「%s」的耗费不是正整数" % String(t))
	if _initial.size() != _sites.size():
		problems.append("开局布局覆盖 %d 处据点，应为 %d 处" % [_initial.size(), _sites.size()])
	var owner_tally: Dictionary = {}
	for oid: Variant in _initial.keys():
		var oid_s: String = String(oid)
		if not _site_index.has(oid_s):
			problems.append("开局布局里出现了不存在的据点 %s" % oid_s)
		var own_val: Variant = (_initial[oid] as Dictionary).get("owner", null)
		if own_val != null:
			owner_tally[String(own_val)] = int(owner_tally.get(String(own_val), 0)) + 1
	for fk: String in _faction_keys:
		if int(owner_tally.get(fk, 0)) <= 0:
			problems.append("势力 %s 开局没有任何据点" % fk)

	for key: String in _faction_keys:
		var f: Dictionary = faction(key)
		if f.is_empty():
			problems.append("势力 %s 在 factions 里没有定义" % key)
			continue
		for field: String in ["name", "pop", "food", "weapon", "gold", "prestige", "ap"]:
			if not f.has(field):
				problems.append("势力 %s 缺少字段 %s" % [key, field])

	var seen_ids: Dictionary = {}
	for s: Dictionary in _sites:
		var id: String = String(s.get("id", ""))
		if id.is_empty():
			problems.append("存在没有 id 的据点")
			continue
		if seen_ids.has(id):
			problems.append("据点 id 重复：%s" % id)
		seen_ids[id] = true
		if not s.has("x") or not s.has("y"):
			problems.append("据点 %s 缺坐标" % id)
		if int(s.get("defense", 0)) <= 0:
			problems.append("据点 %s 防御值非正" % id)
		for res_key: String in (s.get("output", {}) as Dictionary).keys():
			if not RESOURCE_KEYS.has(res_key):
				problems.append("据点 %s 的产出字段 %s 不在白名单内" % [id, res_key])

	# 邻接必须对称（地图连通性错误最难在运行时发现）；白名单内的刻意例外不算错。
	for s2: Dictionary in _sites:
		var id2: String = String(s2.get("id", ""))
		for adj_id: Variant in s2.get("adj", []) as Array:
			var other: String = String(adj_id)
			if not _site_index.has(other):
				problems.append("据点 %s 的邻接 %s 不存在" % [id2, other])
				continue
			var back: Array = site(other).get("adj", []) as Array
			if not back.has(id2):
				if not KNOWN_ASYMMETRIC.has("%s|%s" % [id2, other]):
					problems.append("邻接不对称：%s → %s 但 %s 未回指（不在已知白名单内）" % [id2, other, other])

	for e: Dictionary in _events:
		if not RESOURCE_KEYS.has(String(e.get("res", ""))):
			problems.append("事件「%s」的效果字段异常" % String(e.get("text", "")))

	return problems
