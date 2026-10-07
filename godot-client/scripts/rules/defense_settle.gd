extends RefCounted
## 【守土自固】防御的长期成长与围城之势的消退（对应 engine.js 的 productionAndEvents 末段）。
##
## 这是每回合**最后**执行的步骤，因为它要重置临时加成：
##   1) defBonus 归零（巡防/慑魂这类当回合加成都是一次性的，在此清掉）
##   2) settled 按"已占有回合数"重算（新占 +12 立寨红利，之后每回合 +5，封顶 +25）
##   3) 商盟额外 +12（商道守御）
##   4) 围城之势：只在本回合**没有**再被围攻时才消退
##      —— engine.js 原先无条件 -1，而 applyActions 里每次攻城失败 +1，
##         同回合先加后减、自我抵消，【围攻累积】机制等于不存在。此处已修正。

const RuleUtil := preload("res://scripts/rules/rule_util.gd")

## 新占之地当回合的"立寨设防"红利
const FREE_SETTLE_BONUS: int = 12
## 每多占一回合的防御成长
const SETTLE_GROWTH_PER_ROUND: int = 5
## 守土自固的成长上限（不含 settledBase 本据根基）
const SETTLE_CAP: int = 25
## 【商道守御】商盟以重金筑城，城防天然高出一筹
const MERCHANT_DEF_BONUS: int = 12


static func settle(st: Dictionary) -> void:
	var round_no: int = int(st.get("round", 0))
	for s: Dictionary in st.get("sites", []) as Array:
		s["defBonus"] = 0                              # 临时加成一律作废

		var owner_v: Variant = s.get("owner", null)
		if owner_v == null:
			s["siege"] = 0
			s["settled"] = 0
			continue

		# ⚠ 不要在此"初始化" inst。
		#   engine.js 的对应代码是 `if (s.inst == null) s.inst = g.round`，而 createGame() 给的是
		#   inst = -1（**不是 null**），所以那个分支在引擎里**永远不触发** —— inst 始终是
		#   「从未易主 = -1」。一旦这里真的把它设成本回合，just_captured(s) 就会恒为真，
		#   所有敌城都被判为"新附未稳、不可攻"，AI 将永不出兵（实测：AI 自走胜率被彻底带偏）。
		var held: int = round_no - int(s.get("inst", -1))
		var by_time: int = FREE_SETTLE_BONUS if held <= 0 \
			else mini(SETTLE_CAP, FREE_SETTLE_BONUS + held * SETTLE_GROWTH_PER_ROUND)
		# 【旧据·根基】本据的 settledBase 不因回合推进而抹去，取二者较大值
		s["settled"] = maxi(by_time, int(s.get("settledBase", 0)))
		if String(owner_v) == "merchant":
			s["settled"] = int(s["settled"]) + MERCHANT_DEF_BONUS

		# 围城之势渐解 —— 但本回合刚被围攻过则不减（否则 +1/-1 抵消，机制形同不存在）
		if int(s.get("siege", 0)) > 0 and int(s.get("siegeAt", -1)) != round_no:
			s["siege"] = int(s.get("siege", 0)) - 1
