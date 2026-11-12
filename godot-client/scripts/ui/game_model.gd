## 对局数据的**只读查询**（从 main.gd 抽出）—— 纯函数：只读 state / acts，无副作用。
##
## 为什么保留在 main 的同名转发：调用点（网络回调、渲染、动作处理）遍布 main，
##   改名会牵动几十处；转发一层只多 2 行，却让改动面收敛到"零"。这与
##   `_owner_text` 当初迁进 ui_kit 时的处理一致（见 main.gd 的注释）。

const Kit := preload("res://scripts/ui/ui_kit.gd")

## 消耗 2 点行动点的动作类型（其余 1 点）
const COST2: Array = ["expand", "cast", "bribe", "settle", "raid", "decree"]

## **0 耗**动作：指挥官系统的「调遣」（appoint）与「技能点分配」（skillup）。
##   ⚠️ 必须与 engine.js 的 ACTION_COST 同口径（那里写了**显式 0**）。少了这一条，
##      客户端会把免费动作按默认值算成 1 点：行动点显示虚高，更糟的是免费动作会把
##      "已用点数"顶到上限、导致**整回合行动被拦下提交**（服务端其实允许）。
const FREE: Array = ["appoint", "skillup"]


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
	var t := Kit.to_str(a.get("type"))
	if FREE.has(t):
		return 0
	return 2 if COST2.has(t) else 1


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
