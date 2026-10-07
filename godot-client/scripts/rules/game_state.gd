class_name GameState
extends RefCounted
## 一局对局的运行时状态。
##
## 数据契约与 `server.js` 的 `snapshot()` **同形**（字段名一致）—— 这样离线模式的 UI
## 可以直接复用联机模式的渲染逻辑，不必维护两套。
##
## 与 `engine.js` 的 `createGame()` 逐字段对应；**开局布局来自 rulebook.json**
## （由 tools/extract_rulebook.js 跑一遍 createGame() 后读出，不手抄），
## 因此两侧在构造上一致，而不是靠人记得同步。
##
## 用法：
##   var st: Dictionary = GameState.create()
##   GameState.faction(st, "civilian")["gold"]      # -> 80
##   GameState.site_def(GameState.site(st, "old_capital"))   # -> 460

## 用 preload 而非 class_name 引用规则数据 —— class_name 的全局注册依赖编辑器扫描，
## 无头运行时新文件可能尚未注册（实测报「Identifier "RuleData" not declared in the current scope」）。
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")

const STATUS_LOBBY: String = "LOBBY"
const STATUS_PLAYING: String = "PLAYING"
const STATUS_OVER: String = "OVER"

## 【天神满意度】常量（与 engine.js 同名同值 —— 两侧必须同改）
##   决定愿望的实现力度；许愿消耗、天命与献祭回升。⚠️ 与胜利条件无关。
const FAVOR_INIT: float = 50.0
const FAVOR_MAX: float = 100.0
const FAVOR_COST: float = 25.0
const FAVOR_MANDATE: float = 30.0
const FAVOR_SACRIFICE: float = 20.0
const FAVOR_STRICT: float = 30.0   # 满意度低于此值 → 天心不悦，狂悖判定收紧

## 资源字段名（用于统一遍历与快照，避免各处手写字符串）
const RESOURCE_FIELDS: PackedStringArray = [
	"pop", "food", "weapon", "gold", "prestige", "spirit", "silver",
]


## 建局。返回与 snapshot() 同形的状态字典；规则数据加载失败时返回空字典。
static func create() -> Dictionary:
	if not RuleDataScript.load_book():
		push_error("GameState.create(): 规则数据加载失败，无法建局")
		return {}

	var keys: PackedStringArray = RuleDataScript.faction_keys()
	var factions: Dictionary = {}
	for key: String in keys:
		# 深拷贝：RuleDataScript.faction() 返回的是静态数据，直接引用会让「本局的改动」
		# 永久写进规则数据、污染之后每一局（engine.js 的 SITES.output 曾犯此错）。
		var f: Dictionary = RuleDataScript.faction(key).duplicate(true)
		# 资源统一为 float：耗粮是 pop*0.1、劫掠收益含小数，与整型混算会静默截断。
		for res: String in RESOURCE_FIELDS:
			if f.has(res) and f[res] != null:
				f[res] = float(f[res])
		f["wishUsed"] = false
		# 【许愿额度】开局 1 次，完成「天命」可 +1（对应 engine.js 的 f.wishQuota）
		f["wishQuota"] = 1
		# 【天神满意度】决定愿望的实现力度（对应 engine.js 的 f.favor）
		f["favor"] = FAVOR_INIT
		f["alive"] = true
		factions[key] = f

	var sites: Array[Dictionary] = []
	for def: Dictionary in RuleDataScript.sites():
		sites.append(_make_site(def))

	var empty_log: Array[String] = []

	return {
		"round": 0,
		"status": STATUS_LOBBY,
		"factions": factions,
		"sites": sites,
		"rel": _make_rel(keys),
		"thunder": _make_thunder(keys),
		# 【法统不能滥施】诏令每局全局至多招抚 3 城（对应 engine.js 的 g._decreeTotal）
		"decreeTotal": 0,
		# AI 的"本回合已下过诏"标记（对应 engine.js 的 g._decreeUsed），-1 = 未用
		"decreeUsed": -1,
		# 上回合各方的驻防开销明细（势力 -> "粮-x 金-y"），供 UI 展示
		"upkeep": {},
		"allies": {},
		"vassal": {},
		"pacts": {},
		"curses": {},
		"bans": {},
		"puppets": {},
		"log": empty_log,
		"winner": null,
		"winReason": "",
		# 【天道任务】各方当前持有的天命 / 下次可发回合 / 已完成个数（对应 engine.js 的同名字段）
		"mandates": {},
		"mandateAt": {},
		"mandateCount": {},
	}


## 由静态定义构造一个运行时据点。owner / settled 取自抽取出的开局布局。
static func _make_site(def: Dictionary) -> Dictionary:
	# 深拷贝（含 output）：据点产出会被 build 动作原地改写，浅拷贝即跨局污染。
	var s: Dictionary = def.duplicate(true)
	var id: String = String(s.get("id", ""))
	var init: Dictionary = RuleDataScript.initial_site(id)
	var own: Variant = init.get("owner", null)

	s["owner"] = null if own == null else String(own)
	s["baseDef"] = int(s.get("defense", 0))
	s["defBonus"] = 0          # 临时加成（巡防/慑魂），每回合清零
	s["defPerm"] = 0           # 永久偏移：攻城磨损为负、许愿「金城汤池」等加固为正
	s["settled"] = int(init.get("settled", 0))
	s["settledBase"] = int(init.get("settledBase", 0))
	s["inst"] = -1             # 最近一次易主的回合（-1 = 从未易主）
	s["siege"] = 0             # 围城之势层数
	s["siegeAt"] = -1          # 最近一次被围攻的回合（决定 siege 何时衰减）
	return s


## 落雷（施术）的当回合进攻加成：势力 -> 加成值，回合末清零。
## 放在状态顶层而非 factions 里 —— 它是引擎内部临时量，不该随 snapshot 广播给客户端。
static func _make_thunder(keys: PackedStringArray) -> Dictionary:
	var t: Dictionary = {}
	for k: String in keys:
		t[k] = 0
	return t


## 5×5 关系矩阵，初值全 0（与 engine.js 的 rel0() 一致）
static func _make_rel(keys: PackedStringArray) -> Dictionary:
	var rel: Dictionary = {}
	for a: String in keys:
		var row: Dictionary = {}
		for b: String in keys:
			row[b] = 0
		rel[a] = row
	return rel


# ─────────────────────────── 访问器 ───────────────────────────


static func faction(st: Dictionary, key: String) -> Dictionary:
	var fs_map: Dictionary = st.get("factions", {}) as Dictionary
	return fs_map.get(key, {}) as Dictionary


static func site(st: Dictionary, id: String) -> Dictionary:
	for s: Dictionary in st.get("sites", []) as Array:
		if String(s.get("id", "")) == id:
			return s
	return {}


static func has_site(st: Dictionary, id: String) -> bool:
	return not site(st, id).is_empty()


## 某势力当前占有的据点（按引擎语义：附庸地不计入，留给 P4 处理宗主/附庸时再细化）
static func sites_of(st: Dictionary, key: String) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for s: Dictionary in st.get("sites", []) as Array:
		var o: Variant = s.get("owner", null)
		if o != null and String(o) == key:
			out.append(s)
	return out


static func owned_count(st: Dictionary, key: String) -> int:
	return sites_of(st, key).size()


## 无主据点（含开局即无主与后来被打空的）
static func neutral_sites(st: Dictionary) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for s: Dictionary in st.get("sites", []) as Array:
		if s.get("owner", null) == null:
			out.append(s)
	return out


## 地块有效防御 = 基础 + 临时(defBonus) + 守土自固(settled) + 永久偏移(defPerm)。
## 与 engine.js 的 siteDef() 同式 —— 这是**战斗判定与界面显示的唯一真值**。
## （旧版 server.js 只算 baseDef + defBonus，导致旧都显示 320、实际按 460 结算。）
static func site_def(s: Dictionary) -> int:
	return int(s.get("baseDef", 0)) + int(s.get("defBonus", 0)) \
		+ int(s.get("settled", 0)) + int(s.get("defPerm", 0))


## 某动作消耗的行动点（唯一来源：engine.js 的 ACTION_COST）
static func action_cost(action_type: String) -> int:
	return RuleDataScript.cost_of(action_type)


static func is_playing(st: Dictionary) -> bool:
	return String(st.get("status", "")) == STATUS_PLAYING


## 势力是否已出局
static func is_alive(st: Dictionary, key: String) -> bool:
	return faction(st, key).get("alive", true) != false


## 秘境（异能者胜利条件所系）
static func secret_sites() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for def: Dictionary in RuleDataScript.sites():
		if def.get("secret", false) == true:
			out.append(def)
	return out
