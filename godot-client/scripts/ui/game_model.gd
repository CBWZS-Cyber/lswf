## 对局数据的**只读查询**（从 main.gd 抽出）—— 纯函数：只读 state / acts，无副作用。
##
## 为什么保留在 main 的同名转发：调用点（网络回调、渲染、动作处理）遍布 main，
##   改名会牵动几十处；转发一层只多 2 行，却让改动面收敛到"零"。这与
##   `_owner_text` 当初迁进 ui_kit 时的处理一致（见 main.gd 的注释）。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 消耗 2 点行动点的动作类型（其余 1 点）
const COST2: Array = ["expand", "cast", "bribe", "settle", "raid", "decree"]


## 我执掌的势力 key（旁观时为空串）
static func my_faction(state: Dictionary) -> String:
	return Kit.to_str(state.get("yourFaction"))


## 我这一方的完整数据块（旁观时为空字典）
static func my_fc(state: Dictionary) -> Dictionary:
	var fcs: Dictionary = state.get("factions", {})
	return fcs.get(my_faction(state), {})


## 本回合行动点上限（缺省 3）
static func my_ap(state: Dictionary) -> int:
	var fc := my_fc(state)
	if fc.has("ap"):
		return Kit.to_int(fc.get("ap"))
	return 3


static func cost(a: Dictionary) -> int:
	return 2 if COST2.has(Kit.to_str(a.get("type"))) else 1


## 已排行动累计消耗
static func used(acts: Array) -> int:
	var u := 0
	for a in acts:
		u += cost(a)
	return u


## 城池 id → 名字（找不到就原样返回 id，便于排查）
static func site_name(state: Dictionary, id: String) -> String:
	for s in state.get("sites", []):
		if Kit.to_str(s.get("id")) == id:
			return Kit.to_str(s.get("name"))
	return id
