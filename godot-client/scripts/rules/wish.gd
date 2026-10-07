extends RefCounted
## 天道公断（离线版）：把 engine.js 的 resolveWishByGM 原样移植到 GDScript。
##
## 作用：让 Godot **离线对局**也能真正"许愿并实现"——此前离线 send_wish 是个桩，
##   玩家提交愿望后只弹一条"暂不支持"，表现就是"愿望无法实现"这个 bug。
##
## 移植原则：
##   - 语义与 engine.js 逐条对齐（滥用→并入最强、夺舍、超现实近似、换算、盟约、臣服、
##     威慑、离间、诅咒、民生、财货、军备、声望、修为、筑城、拓土、天象、复合/诗意兜底）。
##   - 所有规则真值复用本工程已有的 GameState / RuleData / Victory，不另起一套数值。
##   - 用 GDScript 的 RegEx 复刻语义正则；中文数字解析 _cn_num 一并移植。
##
## 调用方（offline_session.send_wish）负责：置 wishUsed、写"【许愿】"日志行、把本模块的
##   返回 lines 落进日志、做胜负/淘汰检查、再 broadcast()。

const GameStateScript := preload("res://scripts/rules/game_state.gd")
const RuleDataScript := preload("res://scripts/rules/rule_data.gd")
const VictoryScript := preload("res://scripts/rules/victory.gd")
const MandateScript := preload("res://scripts/rules/mandate.gd")

## 势力名 → key（含别称），顺序与 engine.js 的 FAC_ALIAS 一致
const FAC_ALIAS: Array = [
	["civilian", ["平民", "百姓", "黎民", "苍生", "万民", "农民", "流民", "民"]],
	["bandit", ["土匪", "贼", "山贼", "绿林", "强盗", "匪"]],
	["esper", ["异能者", "异人", "术士", "方士", "修士", "真人", "仙"]],
	["merchant", ["商盟", "商贾", "商人", "财阀", "富商", "商"]],
	["royalist", ["保皇党", "保皇", "王师", "皇室", "正统", "朝廷", "皇"]],
]
const FAC_NAME: Dictionary = {
	"civilian": "平民", "bandit": "土匪", "esper": "异能者",
	"merchant": "商盟", "royalist": "保皇党",
}

## 资源词表（换算型愿望抽取用）
const RES_WORDS: Array = [
	["pop", ["人口", "百姓", "民众", "人丁", "万民", "黎民", "生民", "民", "人"]],
	["food", ["粮食", "粮", "食", "粟", "谷"]],
	["gold", ["金钱", "金", "钱", "财", "银", "宝"]],
	["weapon", ["武力", "武备", "兵器", "战力", "武", "兵", "军"]],
	["prestige", ["声望", "威望", "民心", "名望", "声威"]],
	["spirit", ["精神", "灵力", "法力", "修为"]],
]
const RES_LABEL: Dictionary = {
	"pop": "人口", "food": "粮", "gold": "金", "weapon": "武", "prestige": "声望", "spirit": "精神",
}

## 代价/献祭资源词表
const COST_RES: Array = [
	["pop", ["人口", "百姓", "民众", "万民", "臣民", "生灵", "子民", "人丁"]],
	["food", ["粮草", "存粮", "粮食", "军粮", "粮"]],
	["gold", ["家财", "财富", "金银", "钱财", "财货", "金", "财", "钱"]],
	["weapon", ["甲兵", "兵马", "兵器", "武备", "武", "兵", "军"]],
	["prestige", ["声望", "威名", "名望", "民心"]],
	["spirit", ["精神", "灵力", "法力", "修为", "神魂", "元神"]],
]

## 滥用检测：妄图一举定乾坤。与 engine.js 的 ABUSE_RE 同式。
const ABUSE_RE: String = "我(要|想|欲)?(直接|立刻|马上)?(赢|胜|获胜|称霸|统一|独霸)|让我赢|判我赢|(天下|四海)?一统|唯我独尊|天下独尊|独霸天下|天下共主|消灭(所有|全部|其他|一切)|(所有|全部|其他|一切).{0,6}(全灭|灭绝|消失|死光)|成为(唯一|天下唯一|唯一赢家|共主)"


## 「半狂」词：比 ABUSE_RE 低一档（妄自尊大、但未直言夺天下）。
##   仅当「天心不悦」（满意度 < FAVOR_STRICT）时才算狂悖 —— 与 engine.js 的 ABUSE_STRICT_RE 同式。
const ABUSE_STRICT_RE: String = "天下无敌|无敌于天下|无人能敌|无人可挡|臣服于我|皆归我有|尽归我有|万邦来朝|四夷宾服|扫平(天下|四海|宇内)|灭尽|屠尽|尽诛|踏平|一统江湖|号令天下|莫敢不从|唯我号令|只手遮天|逆我者亡"


## 统一的狂悖判定。f 传 null 时只用基础式（供 UI 预检 —— 预检不应用严格档，
##   因为它只是"弹窗提醒"而非裁决，最终判定仍在 resolve()）。
static func is_abusive_for(f: Variant, text: String) -> bool:
	var raw: String = str(text).strip_edges().substr(0, 50)
	if raw == "":
		return false
	if _re_match(ABUSE_RE, raw):
		return true
	if f != null and MandateScript.favor_of(f as Dictionary) < GameStateScript.FAVOR_STRICT:
		return _re_match(ABUSE_STRICT_RE, raw)
	return false


## 是否"因天心不悦才判狂悖"（日志要说明原因，让玩家理解自己为何被罚）
static func is_strict_abuse(f: Dictionary, text: String) -> bool:
	var raw: String = str(text).strip_edges().substr(0, 50)
	return raw != "" and not _re_match(ABUSE_RE, raw) \
		and MandateScript.favor_of(f) < GameStateScript.FAVOR_STRICT \
		and _re_match(ABUSE_STRICT_RE, raw)


## 提交前预检：这个愿望是否会被判「狂悖」（势力当场溃散、并入当世最强）。
##
## ⚠️ 这**不是裁决** —— 最终判定仍在服务端（联机）或 resolve()（离线）。
##   UI 只是拿它弹一次「你确定吗」：狂悖的代价是灭国，而玩家常常只是手快或随手一试。
##   即使预检漏报（两侧正则万一不同步），也只是退回原行为，不会更糟。
##   与 engine.js 的 ABUSE_RE 同式 —— **两侧必须同改**。
static func is_abusive(text: String) -> bool:
	return is_abusive_for(null, text)


# ─────────────────────────── 入口 ───────────────────────────

## 许愿入口：落地后消耗天神满意度（天心易厌）。
##   用 wrapper 而非在每个 return 点手写 —— 该函数内部 return 点极多，手写必漏。
static func resolve(g: Dictionary, fac: String, text: String) -> Dictionary:
	var res: Dictionary = _resolve_core(g, fac, text)
	MandateScript.spend_favor(GameStateScript.faction(g, fac))
	return res


static func _resolve_core(g: Dictionary, fac: String, text: String) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var raw: String = (text if text != null else "").strip_edges().substr(0, 50)
	var name: String = String(f.get("name", fac))
	var lines: Array = []

	# —— 唯一衡量标准：天道（GM）判定是否合天理 ——
	if is_abusive_for(f, raw):
		# 天心不悦时，"半狂"之言亦作狂悖 —— 日志明示原因，让玩家理解为何被罚（而非觉得系统乱判）
		if is_strict_abuse(f, raw):
			lines.append("【天道公断】%s妄言「%s」—— 然天心已倦（满意度 %d），此语近于狂悖，不合天理！"
				% [name, raw, int(round(MandateScript.favor_of(f)))])
		else:
			lines.append("【天道公断】%s妄言「%s」，妄图一举定乾坤，过于狂悖，不合天理！" % [name, raw if raw != "" else "（无言）"])
		for l in _merge_faction(g, fac):
			lines.append(l)
		return {"reasonable": false, "lines": lines, "type": "abuse"}

	var tgt: String = _detect_target(raw, fac)
	var owned_ids: PackedStringArray = _owned_ids(g, fac)

	# ===== 先解析"代价/献祭"，再看超现实/隐喻诉求 =====
	var cost: Dictionary = _parse_cost(raw)
	# 【天神满意度】实现力度的基底：天心悦则愿成，天心倦则愿薄
	var mult: float = MandateScript.favor_mult(f)
	if not cost.is_empty():
		var c: Dictionary = _apply_cost(g, fac, cost, lines)
		if c.get("ok", false) == true:
			mult *= float(c.get("mult", 1.0))
			MandateScript.gain_favor(f, GameStateScript.FAVOR_SACRIFICE)   # 献祭换天心

	# ===== 夺舍 / 傀儡化 =====
	var possess_re: String = "夺舍|(控制|操控|操纵|掌控|慑控|蛊惑|收服).{0,6}(首领|领袖|首脑|君主|主公|王|城主|头脑)|(首领|领袖|首脑|君主|主公).{0,6}(被|为我|听命|受控|沦为)|(变成|成为|沦为|成了).{0,4}(我|吾|己)(的)?(傀儡|附庸|木偶|提线)|(傀儡|提线木偶|牵线)|(架空|摄政|垂帘|代掌).{0,6}(其|该国|政权|朝政)"
	if _re_match(possess_re, raw):
		var real_tgt: String = tgt
		if real_tgt == "":
			f["prestige"] = float(f.get("prestige", 0.0)) + roundi(10 * mult)
			lines.append("【天道权衡】%s欲夺舍他人首领、令其俯首——然未言明所向，天道暂记此念：声望 +%d。" % [name, roundi(10 * mult)])
			return {"reasonable": true, "lines": lines, "type": "possess_void"}
		var tf: Dictionary = GameStateScript.faction(g, real_tgt)
		var my_power: float = float(owned_ids.size()) + float(f.get("weapon", 0.0)) / 50.0 + (1.5 if not cost.is_empty() else 0.0)
		var their_power: float = float(_owned_ids(g, real_tgt).size()) + float(tf.get("weapon", 0.0)) / 60.0
		var can_full: bool = float(tf.get("pop", 0.0)) > 0.0 and (my_power >= their_power or not cost.is_empty())
		if not can_full:
			tf["weapon"] = maxf(0.0, float(tf.get("weapon", 0.0)) - roundi(30 * mult))
			_add_rel(g["rel"], fac, real_tgt, -40)
			for k in _alive_others(g, fac):
				if k != real_tgt:
					_add_rel(g["rel"], k, fac, -20)
			lines.append("【天道权衡】%s欲夺舍%s首领——然其势未衰，天道不许强夺，退而【慑其心魄】：%s武 -%d、与你降为死敌（关系 -40）；然你夺舍之念震动天下，诸方皆生忌惮（对他方关系 -20）。" % [
				name, String(tf.get("name", real_tgt)), String(tf.get("name", real_tgt)), roundi(30 * mult)])
			return {"reasonable": true, "lines": lines, "type": "possess_fail"}
		# 成功夺舍
		g["bans"][real_tgt] = {"allowed": ["build", "diplo"], "by": fac, "since": int(g.get("round", 0)), "note": "首领被夺舍，唯余建设与外交之权"}
		g["puppets"][real_tgt] = {"by": fac, "since": int(g.get("round", 0))}
		if g["vassal"].has(real_tgt):
			g["vassal"].erase(real_tgt)
		_set_rel(g["rel"], fac, real_tgt, -100)
		f["prestige"] = float(f.get("prestige", 0.0)) + roundi(15 * mult)
		tf["prestige"] = maxf(0.0, float(tf.get("prestige", 0.0)) - roundi(15 * mult))
		for k in _alive_others(g, fac):
			if k != real_tgt:
				_add_rel(g["rel"], k, fac, -18)
		lines.append("【天道垂危】%s施展夺舍之术，%s首领神魂易主，自此%s【唯能建设与外交】，不得募兵、练兵、扩张、施术——政权犹在，然其行皆由%s暗中操控。" % [
			name, String(tf.get("name", real_tgt)), String(tf.get("name", real_tgt)), name])
		lines.append("　▸ %s每回合向%s纳贡（金、粮各约15%%）；其首领心怀怨毒（关系 -100）。" % [String(tf.get("name", real_tgt)), name])
		lines.append("　▸ 然夺舍之术骇人听闻，天下群雄皆生忌惮，对%s关系 -18。" % name)
		return {"reasonable": true, "lines": lines, "type": "possess"}

	# ===== 超现实 / 隐喻诉求 =====
	var surreal_re: String = "时间(倒流|逆转|停止)|(倒|逆)转(乾|坤|时|光|命)|死者?复生|起死回生|长生不老|不死之身|(让|使).{0,6}(变|化|成).{0,6}(我|己|属)|江山(永|万)(固|代)|(永|万)世(不|长)灭|天地.{0,2}(同悲|变色|易位)|号令(天地|山河|万物)|降下?天(火|雷|罚|灾)|打雷|雷劈|劈死|天打雷劈|呼唤?(陨石|天兵|神兵|大军)|化身|化作|幻化|吞(噬|天)|移山填海|呼风唤雨|斗转星移"
	if _re_match(surreal_re, raw):
		var mighty: bool = _re_match("天(火|雷|罚|灾)|陨石|神兵|天兵|大军|号令|威", raw)
		var reborn: bool = _re_match("复生|起死回生|长生|不死", raw)
		var shift: bool = _re_match("易位|乾坤|倒流|逆转|变(色|天)|天地.{0,2}(同悲|变色)|移星换斗", raw)
		var desc: String
		if reborn:
			f["pop"] = float(f.get("pop", 0.0)) + roundi(80 * mult)
			f["food"] = float(f.get("food", 0.0)) + roundi(50 * mult)
			f["weapon"] = float(f.get("weapon", 0.0)) + roundi(30 * mult)
			desc = "虽不能逆生死，然天道悯其求存之志：人口 +%d、粮 +%d、武 +%d（生生不息）" % [roundi(80 * mult), roundi(50 * mult), roundi(30 * mult)]
		elif mighty:
			var vv: int = roundi(90 * mult)
			f["weapon"] = float(f.get("weapon", 0.0)) + vv
			for k in _alive_others(g, fac):
				_add_rel(g["rel"], k, fac, -30)
				var kf: Dictionary = GameStateScript.faction(g, k)
				kf["weapon"] = maxf(0.0, float(kf.get("weapon", 0.0)) - roundi(15 * mult))
			desc = "天兵不可召，然天道假其威势：武 +%d，诸方震慑（关系 -30、其武 -%d）" % [vv, roundi(15 * mult)]
		elif shift:
			for k in _alive_others(g, fac):
				_add_rel(g["rel"], k, fac, -25)
			var others: Array = _alive_others(g, fac)
			if others.size() >= 2:
				_add_rel(g["rel"], String(others[0]), String(others[1]), -50)
			f["prestige"] = float(f.get("prestige", 0.0)) + roundi(18 * mult)
			desc = "乾坤难移，然天道应其气机：天下格局为之动荡，诸方离心、彼此倾轧，%s声望 +%d" % [name, roundi(18 * mult)]
		else:
			var vv: int = roundi(70 * mult)
			f["prestige"] = float(f.get("prestige", 0.0)) + roundi(15 * mult)
			f["gold"] = float(f.get("gold", 0.0)) + vv
			desc = "天命不可强求，然天道记其宏愿：声望 +%d、金 +%d" % [roundi(15 * mult), vv]
		lines.append("【天道权衡】%s许愿「%s」——此乃超脱天理之念，天道不可全允，然取其可行之义而应之：%s。" % [name, raw, desc])
		return {"reasonable": true, "lines": lines, "type": "surreal"}

	# ===== 语义分层 =====

	# 0) 换算型愿望（优先级最高）
	var conv: Dictionary = _parse_conversion(raw)
	if not conv.is_empty():
		var ok: bool = _apply_conversion(g, fac, conv, lines)
		return {"reasonable": true, "lines": lines, "type": "convert", "fulfilled": ok}

	# 1) 盟约 / 永好
	if _re_match("永(好|以为好|结(好|盟))|结(盟|为兄弟|义|好)|盟约|同盟|歃血|休战|止戈|互不(相)?犯|永不(相)?犯|亲如(兄弟|手足)|世代(交好|友好|通好)|握手言和|化干戈|讲和|和好|和解|停战|议和|和平", raw):
		if tgt != "":
			_make_pact(g, fac, tgt, lines)
			if _re_match("助我|共(御|抗)|并肩|同气连枝|互助", raw):
				f["prestige"] = float(f.get("prestige", 0.0)) + 8
				lines.append("【天道垂怜】%s得义助之望，声望 +8。" % name)
			return {"reasonable": true, "lines": lines, "type": "pact"}
		var others: Array = _alive_others(g, fac)
		if others.size() > 0:
			for k in others:
				_make_pact(g, fac, String(k), lines)
			f["prestige"] = float(f.get("prestige", 0.0)) + 12
			lines.append("【天道垂怜】%s共襄永好，声望 +12。" % name)
			return {"reasonable": true, "lines": lines, "type": "pact_all"}

	# 2) 臣服 / 归附
	if _re_match("称臣|归附|俯首|臣服|效忠|归顺|听命|听我|归我|臣属|(为我|向我|听我)(所用|驱策|差遣|卖命)|纳(贡|降|款)|听从", raw):
		if tgt != "":
			g["vassal"][tgt] = fac
			_set_rel(g["rel"], fac, tgt, maxi(60, int(g["rel"][fac].get(tgt, 0))))
			f["prestige"] = float(f.get("prestige", 0.0)) + 10
			lines.append("【天道垂怜】天命所归：%s俯首向%s称臣，成其附庸（声望 +10）。" % [FAC_NAME.get(tgt, tgt), name])
			return {"reasonable": true, "lines": lines, "type": "vassalize"}
		var weaker: Array = []
		for k in RuleDataScript.faction_keys():
			if k == fac or not _is_alive(g, k):
				continue
			if _owned_ids(g, k).size() < int(owned_ids.size()) and _owned_ids(g, k).size() <= 2:
				weaker.append(k)
		if weaker.size() > 0:
			for k in weaker:
				g["vassal"][k] = fac
				_set_rel(g["rel"], fac, String(k), maxi(60, int(g["rel"][fac].get(String(k), 0))))
			f["prestige"] = float(f.get("prestige", 0.0)) + 10 + weaker.size() * 4
			lines.append("【天道垂怜】四方来朝：%s俯首称臣（声望 +%d）。" % [_join_names(weaker), 10 + weaker.size() * 4])
			return {"reasonable": true, "lines": lines, "type": "vassalize_all"}
		f["prestige"] = float(f.get("prestige", 0.0)) + 12
		lines.append("【天道垂怜】天命所钟：%s威加海内，声望 +12。" % name)
		return {"reasonable": true, "lines": lines, "type": "vassalize_aura"}

	# 3) 威慑 / 震慑
	if _re_match("威慑|震慑|畏服|忌惮|(不敢|怯)(来)?(犯|战|攻)|闻风(丧胆|而逃)|不战而屈|别打我|别来打我|不敢惹|怕我|别惹|不敢动我", raw):
		var targets: Array = []
		if tgt != "":
			targets.append(tgt)
		else:
			targets = _alive_others(g, fac)
		for k in targets:
			_add_rel(g["rel"], String(k), fac, -30)
			var kf: Dictionary = GameStateScript.faction(g, String(k))
			kf["weapon"] = maxf(0.0, float(kf.get("weapon", 0.0)) - 20.0)
		f["weapon"] = float(f.get("weapon", 0.0)) + 30.0
		f["prestige"] = float(f.get("prestige", 0.0)) + 10.0
		lines.append("【天道垂怜】天威浩荡：%s闻名胆寒（关系 -30、武 -20），%s武 +30 声望 +10。" % [_join_names(targets), name])
		return {"reasonable": true, "lines": lines, "type": "menace"}

	# 4) 离间 / 反目
	if _re_match("离间|反目|猜忌|嫌隙|自相(残杀|攻伐)|内斗|火并|鹬蚌|(互|相)(攻|斗|伐)|挑拨|挑唆|煽动|互相打|打起来|彼此打", raw):
		var pair_of: Array = []
		var all_hits: Array = _detect_all(raw, fac)
		if all_hits.size() >= 2:
			pair_of = [all_hits[0], all_hits[1]]
		else:
			var others: Array = _alive_others(g, fac)
			if others.size() >= 2:
				pair_of = [others[0], others[1]]
		if pair_of.size() == 2:
			_add_rel(g["rel"], String(pair_of[0]), String(pair_of[1]), -60)
			g["allies"][_pair(String(pair_of[0]), String(pair_of[1]))] = false
			f["prestige"] = float(f.get("prestige", 0.0)) + 6.0
			lines.append("【天道垂怜】流言如刃：%s与%s反目成仇（彼此关系 -60，盟约破裂），%s渔翁得利（声望 +6）。" % [
				FAC_NAME.get(pair_of[0], pair_of[0]), FAC_NAME.get(pair_of[1], pair_of[1]), name])
			return {"reasonable": true, "lines": lines, "type": "sow"}

	# 5) 诅咒 / 天谴
	if _re_match("诅咒|天谴|降(灾|罚|祸)|惩(罚|戒)|折(寿|损)|报应|(必|定).{0,4}(遭|受).{0,3}(殃|罚|报)", raw):
		if tgt != "":
			var tf: Dictionary = GameStateScript.faction(g, tgt)
			tf["pop"] = maxf(0.0, float(tf.get("pop", 0.0)) - 60.0)
			tf["weapon"] = maxf(0.0, float(tf.get("weapon", 0.0)) - 30.0)
			g["curses"][tgt] = {"turns": 3, "by": fac}
			_add_rel(g["rel"], fac, tgt, -40)
			lines.append("【天道垂怜】%s祷天降罚：%s遭天谴（人口 -60、武 -30），且未来3回合每回合折损（诅咒缠身）。" % [name, FAC_NAME.get(tgt, tgt)])
			return {"reasonable": true, "lines": lines, "type": "curse"}
		for k in _alive_others(g, fac):
			var kf: Dictionary = GameStateScript.faction(g, String(k))
			kf["pop"] = maxf(0.0, float(kf.get("pop", 0.0)) - 20.0)
			g["curses"][k] = {"turns": 2, "by": fac}
		lines.append("【天道垂怜】苍天变色：%s之祷令诸敌皆沾晦气（各人口 -20，2回合折损）。" % name)
		return {"reasonable": true, "lines": lines, "type": "curse_all"}

	# 6) 拓土 / 夺城
	if _re_match("占|夺|取.{0,2}(城|地)|掠|抢(过来|来|走|占)|抢.{0,3}(城|地)|打下|攻下|拿下|占领|占据|扩张|扩大|吞并|攻(城|打)|开疆|拓(土|地)|版图|疆(域|土)|移星换斗", raw):
		# 【流亡之师】与 engine.js 的 adjOk() 同口径：已无立锥之地者不受「须与己地相邻」之限。
		#   缺这一条时 owned_ids 为空 → 相邻判定恒假 → 流亡者许愿夺城 100% 失败。
		var exile: bool = owned_ids.is_empty()
		# 【灵脉之愿】愿望明指灵脉/秘境时，秘境不受「防御 ≤170」的门槛限制 ——
		#   秘境多为险要（防御偏高），原门槛常把它整个挡在候选之外，使异能者的胜线在许愿里摸不到。
		var want_secret: bool = _re_match("灵脉|道场|秘境|灵穴|洞天|龙脉|灵枢", raw)
		var cand: Array = []
		for s in g.get("sites", []):
			# ⚠️ owner 为 null（无主地）时必须先判 null：GD 里 String(null) 会抛
			#   「Invalid call 'String' constructor」，整个夺城分支当场中断 ——
			#   这是离线版许愿夺城一直不生效的根因（字典里键存在但值为 null，
			#   所以 get("owner", "") 的默认值 "" 根本不生效）。
			var so: Variant = s.get("owner", null)
			if so != null and String(so) == fac:
				continue
			if not exile and not _adj_has_any(s, owned_ids):
				continue
			if tgt != "" and so != null and String(so) != tgt:
				continue
			if want_secret and s.get("secret", false) == true:
				cand.append(s)
				continue
			if so == null or GameStateScript.site_def(s) <= 170:
				cand.append(s)
		if cand.size() > 0:
			var best_s: Dictionary = cand[0]
			var secret_pick: Dictionary = {}
			for s2 in cand:
				if s2.get("secret", false) == true:
					secret_pick = s2
					break
			if want_secret and not secret_pick.is_empty():
				best_s = secret_pick
			else:
				for s in cand:
					if GameStateScript.site_def(s) < GameStateScript.site_def(best_s):
						best_s = s
			var prev_raw: Variant = best_s.get("owner", null)
			var prev_owner: String = "" if prev_raw == null else String(prev_raw)
			if prev_owner != "":
				_add_rel(g["rel"], fac, prev_owner, -40)
			_capture(g, best_s, fac)
			if fac == "royalist":
				f["prestige"] = float(f.get("prestige", 0.0)) + 2.0
			var note: String = ""
			if tgt != "" and prev_owner != tgt:
				note = "（所求之地不可及，天道就近赐之）"
			lines.append("【天道垂怜】开疆拓土%s：%s占得%s。" % [note, name, String(best_s.get("name", best_s.get("id", "")))])
		else:
			var gp6: int = roundi(40.0 * mult)
			var gg: int = roundi(40.0 * mult)
			f["pop"] = float(f.get("pop", 0.0)) + float(gp6)
			f["gold"] = float(f.get("gold", 0.0)) + float(gg)
			lines.append("【天道垂怜】天命拓疆：%s人口 +%d、金 +%d。" % [name, gp6, gg])
		return {"reasonable": true, "lines": lines, "type": "seize"}

	# 7) 筑城 / 固守
	if _re_match("城|防|守|固|坚|壁垒|墙壁|城壁|墙|汤池|无虞|unbreak|不破", raw):
		var mine: Array = GameStateScript.sites_of(g, fac)
		if mine.size() > 0:
			var gp5: int = roundi(30.0 * mult)
			for s in mine:
				s["defPerm"] = int(s.get("defPerm", 0)) + gp5
			lines.append("【天道垂怜】金城汤池：%s全部领地防御 +%d。" % [name, gp5])
		else:
			var gw3: int = roundi(40.0 * mult)
			var gf3: int = roundi(40.0 * mult)
			f["weapon"] = float(f.get("weapon", 0.0)) + float(gw3)
			f["food"] = float(f.get("food", 0.0)) + float(gf3)
			lines.append("【天道垂怜】天命护佑：%s武 +%d、粮 +%d。" % [name, gw3, gf3])
		return {"reasonable": true, "lines": lines, "type": "fort"}

	# 8) 民生 / 丰饶
	if _re_match("粮|食|饱|饥|饿|饭|殍|稻|米|粟|谷|丰(收|足|饶)|口粮|吃饱|风调雨顺|仓廪|五谷|民生|温饱|免于(饿|饥)", raw):
		var poor: bool = _re_match("苍生|百姓|黎民|天下|万民|众生", raw)
		if poor:
			var gf: int = roundi(90.0 * mult)
			var gp: int = roundi(40.0 * mult)
			var gr: int = roundi(15.0 * mult)
			f["food"] = float(f.get("food", 0.0)) + float(gf)
			f["pop"] = float(f.get("pop", 0.0)) + float(gp)
			f["prestige"] = float(f.get("prestige", 0.0)) + float(gr)
			lines.append("【天道垂怜】风调雨顺、泽被苍生：%s粮 +%d、人口 +%d、声望 +%d。" % [name, gf, gp, gr])
		else:
			var gf2: int = roundi(140.0 * mult)
			f["food"] = float(f.get("food", 0.0)) + float(gf2)
			lines.append("【天道垂怜】五谷丰登：%s粮 +%d。" % [name, gf2])
		return {"reasonable": true, "lines": lines, "type": "food"}

	# 9) 财货 / 富庶
	#   【天神满意度】固定收益同样受天心左右（原本写死 200/150、完全绕过倍率 —— 商盟靠它买赢）。
	#   商盟专属略优这一势力特色保留；与 engine.js 的 GOLD_WISH=100（商盟 4/3 倍）同口径。
	if _re_match("金|钱|财|富|银|宝|商路|贸易|一本万利|富可敌国|金银", raw):
		var rate: int = roundi((133.0 if fac == "merchant" else 100.0) * mult)
		f["gold"] = float(f.get("gold", 0.0)) + float(rate)
		if fac == "merchant" and f.get("silver", null) != null:
			var sm: float = float(f.get("silverMax", 0.0))
			var sv: int = roundi(4.0 * mult)
			f["silver"] = mini(float(f.get("silver", 0.0)) + float(sv), sm)
			lines.append("【天道垂怜】财源广进：%s金 +%d，银票 +%d。" % [name, rate, sv])
		else:
			lines.append("【天道垂怜】财源广进：%s金 +%d。" % [name, rate])
		return {"reasonable": true, "lines": lines, "type": "gold"}

	# 10) 军备 / 兵威
	if _re_match("武|军|将|刀|剑|勇|兵(?!燹|祸|灾|戈)|强军|铁骑|兵马|兵威|精兵|练兵|兴兵|用兵|出兵|拥兵|甲兵|兵强马壮|所向披靡|战无不胜|变强|战力", raw):
		var gw: int = roundi(80.0 * mult)
		var gp2: int = roundi(30.0 * mult)
		f["weapon"] = float(f.get("weapon", 0.0)) + float(gw)
		f["pop"] = float(f.get("pop", 0.0)) + float(gp2)
		lines.append("【天道垂怜】兵威大振：%s武 +%d、人口 +%d。" % [name, gw, gp2])
		return {"reasonable": true, "lines": lines, "type": "arms"}

	# 11) 声望 / 民心
	if _re_match("声|威名|民(心|望)|归心|王师|法统|正(统|朔)|帝|天(命|子)|名(望|声)|四(海|方)宾服|人心所向|支持|拥护|拥戴|爱戴|敬服|服我", raw):
		var gp3: int = roundi(20.0 * mult)
		f["prestige"] = float(f.get("prestige", 0.0)) + float(gp3)
		lines.append("【天道垂怜】人心所向：%s声望 +%d。" % [name, gp3])
		return {"reasonable": true, "lines": lines, "type": "prestige"}

	# 12) 修为 / 神通
	if _re_match("精|灵|魂|神通|道行|秘|仙|术|法|修(为|行)|羽化|通玄|打坐|悟道", raw) and not _re_match("生灵", raw):
		if f.get("spiritMax", null) != null:
			var gs: int = roundi(40.0 * mult)
			f["spiritMax"] = float(f.get("spiritMax", 0.0)) + float(gs)
			f["spirit"] = f["spiritMax"]
			lines.append("【天道垂怜】灵台洞开：%s精神上限 +%d。" % [name, gs])
		else:
			var gw2: int = roundi(30.0 * mult)
			var gp4: int = roundi(12.0 * mult)
			f["weapon"] = float(f.get("weapon", 0.0)) + float(gw2)
			f["prestige"] = float(f.get("prestige", 0.0)) + float(gp4)
			lines.append("【天道垂怜】道行精进：%s武 +%d、声望 +%d。" % [name, gw2, gp4])
		return {"reasonable": true, "lines": lines, "type": "spirit"}

	# 13) 天象 / 预言
	if _re_match("天|星|月|日|云|雨|风|雷|雪|兆|卦|卜|象|命数|气运", raw):
		var bad: bool = _re_match("凶|灾|难|劫|祸|败|衰", raw)
		if bad:
			var gp7: int = roundi(30.0 * mult)
			var gr2: int = roundi(6.0 * mult)
			f["pop"] = float(f.get("pop", 0.0)) + float(gp7)
			f["prestige"] = float(f.get("prestige", 0.0)) + float(gr2)
			lines.append("【天道垂怜】星象示警而%s独避：人口 +%d、声望 +%d。" % [name, gp7, gr2])
		else:
			var boons: Array = [["粮", 70], ["金", 70], ["武", 50], ["声望", 15]]
			var b: Array = boons[randi() % boons.size()]
			var bk: String = b[0]
			var bv: int = roundi(float(b[1]) * mult)
			if bk == "粮":
				f["food"] = float(f.get("food", 0.0)) + float(bv)
			elif bk == "金":
				f["gold"] = float(f.get("gold", 0.0)) + float(bv)
			elif bk == "武":
				f["weapon"] = float(f.get("weapon", 0.0)) + float(bv)
			else:
				f["prestige"] = float(f.get("prestige", 0.0)) + float(bv)
			lines.append("【天道垂怜】天象垂吉：%s%s +%d。" % [name, bk, bv])
		return {"reasonable": true, "lines": lines, "type": "omen"}

	# 14) 无法归类 → 复合原语；仍无可取则诗意裁决
	var prim: Array = _collect_primitives(g, fac, raw, lines, mult)
	if prim.size() >= 2:
		var prim_str: String = ""
		var first := true
		for p in prim:
			if not first:
				prim_str += "、"
			first = false
			prim_str += String(p)
		lines.append("【天道垂怜】%s许愿「%s」，天道察其多重祈愿，一并应之：%s。" % [name, raw if raw != "" else "（心念所向）", prim_str])
		return {"reasonable": true, "lines": lines, "type": "compound"}
	_poetic_verdict(g, fac, raw if raw != "" else "（心念所向）", lines, mult)
	return {"reasonable": true, "lines": lines, "type": "poetic"}


# ─────────────────────────── 关系 / 工具 ───────────────────────────

static func _add_rel(rel: Dictionary, a: String, b: String, d: int) -> void:
	var ra: Dictionary = rel.get(a, {}) as Dictionary
	var cur: int = int(ra.get(b, 0))
	var nv: int = clampi(cur + d, -100, 100)
	ra[b] = nv
	var rb: Dictionary = rel.get(b, {}) as Dictionary
	rb[a] = nv


static func _set_rel(rel: Dictionary, a: String, b: String, v: int) -> void:
	var ra: Dictionary = rel.get(a, {}) as Dictionary
	ra[b] = v
	var rb: Dictionary = rel.get(b, {}) as Dictionary
	rb[a] = v


static func _pair(a: String, b: String) -> String:
	if a < b:
		return a + "|" + b
	return b + "|" + a


static func _is_alive(g: Dictionary, key: String) -> bool:
	var f: Dictionary = GameStateScript.faction(g, key)
	return not f.is_empty() and f.get("alive", true) != false


static func _alive_others(g: Dictionary, self_key: String) -> Array:
	var out: Array = []
	for k in RuleDataScript.faction_keys():
		if k == self_key:
			continue
		if _is_alive(g, k):
			out.append(k)
	return out


static func _owned_ids(g: Dictionary, key: String) -> PackedStringArray:
	var out: PackedStringArray = PackedStringArray()
	for s in g.get("sites", []):
		var owner = s.get("owner", null)
		if owner != null and String(owner) == key:
			out.append(String(s.get("id", "")))
	var vassal: Dictionary = g.get("vassal", {})
	for vk in vassal.keys():
		if String(vassal[vk]) == key:
			for s in g.get("sites", []):
				var o2 = s.get("owner", null)
				if o2 != null and String(o2) == String(vk):
					out.append(String(s.get("id", "")))
	return out


static func _adj_has_any(s: Dictionary, ids: PackedStringArray) -> bool:
	for id in s.get("adj", []):
		if ids.has(String(id)):
			return true
	return false


static func _join_names(keys: Array) -> String:
	var out: String = ""
	var first := true
	for k in keys:
		if not first:
			out += "、"
		first = false
		out += FAC_NAME.get(String(k), String(k))
	return out


# ─────────────────────────── 势力识别 ───────────────────────────

static func _detect_target(raw: String, self_key: String) -> String:
	for entry in FAC_ALIAS:
		var k: String = String(entry[0])
		if k == self_key:
			continue
		for a in entry[1]:
			if raw.contains(String(a)):
				return k
	return ""


static func _detect_all(raw: String, self_key: String) -> Array:
	var hits: Array = []
	for entry in FAC_ALIAS:
		var k: String = String(entry[0])
		if k == self_key:
			continue
		for a in entry[1]:
			if raw.contains(String(a)) and not hits.has(k):
				hits.append(k)
	return hits


# ─────────────────────────── 联盟 / 夺城 / 并入 ───────────────────────────

static func _make_pact(g: Dictionary, a: String, b: String, lines: Array) -> void:
	_set_rel(g["rel"], a, b, 100)
	g["allies"][_pair(a, b)] = true
	g["pacts"][_pair(a, b)] = {"rel": 100, "ever": true, "since": int(g.get("round", 0))}
	lines.append("【天道作证】%s与%s缔结【永好之约】：两情相洽至满（关系100），立誓永不相犯。" % [FAC_NAME.get(a, a), FAC_NAME.get(b, b)])
	lines.append("　▸ 若有一方撕毁此约，将遭天下群起而攻（被撕约者可联合余众共讨，撕毁者声望暴跌）。")


static func _capture(g: Dictionary, s: Dictionary, fac: String) -> void:
	var cur: Variant = s.get("owner", null)
	if cur == null or String(cur) != fac:
		s["inst"] = int(g.get("round", 0))
		s["settledBase"] = 0
		s["settled"] = 0
		s["siege"] = 0
	s["owner"] = fac


static func _merge_faction(g: Dictionary, fac: String) -> Array:
	var lines: Array = []
	var tf: Dictionary = GameStateScript.faction(g, fac)
	var best: String = ""
	var best_score: float = -1.0
	for k in RuleDataScript.faction_keys():
		if k == fac:
			continue
		var fk: Dictionary = GameStateScript.faction(g, k)
		if float(fk.get("pop", 0.0)) <= 0.0:
			continue
		var sc: float = float(fk.get("pop", 0.0)) + float(fk.get("weapon", 0.0)) + float(fk.get("gold", 0.0)) + float(_owned_ids(g, k).size()) * 20.0
		if sc > best_score:
			best_score = sc
			best = k
	if best == "":
		tf["pop"] = 0.0
		lines.append("【天命公断】%s许愿不合天理，但天下已无主可并，势力消散" % String(tf.get("name", fac)))
		return lines
	for s in g.get("sites", []):
		var so = s.get("owner", null)
		if so != null and String(so) == fac:
			s["owner"] = best
	var bf: Dictionary = GameStateScript.faction(g, best)
	var add_weapon: int = int(floor(float(tf.get("weapon", 0.0)) * 0.5))
	bf["pop"] = float(bf.get("pop", 0.0)) + float(tf.get("pop", 0.0))
	bf["gold"] = float(bf.get("gold", 0.0)) + float(tf.get("gold", 0.0))
	bf["food"] = float(bf.get("food", 0.0)) + float(tf.get("food", 0.0))
	bf["weapon"] = float(bf.get("weapon", 0.0)) + float(add_weapon)
	lines.append("【天命公断】%s许愿过于狂悖，势力并入最强之%s！（人口+%d 金+%d 粮+%d 武+%d）" % [
		String(tf.get("name", fac)), String(bf.get("name", best)),
		int(tf.get("pop", 0.0)), int(tf.get("gold", 0.0)), int(tf.get("food", 0.0)), add_weapon])
	tf["pop"] = 0.0
	return lines


# ─────────────────────────── 代价 / 换算 ───────────────────────────

static func _parse_cost(raw: String) -> Dictionary:
	if not _re_match("(献祭?|牺牲|以.{0,8}为(代价|祭|质)|折|耗|弃|舍|赌上|押上)", raw):
		return {}
	var idx: int = _re_start("献祭?|牺牲|以|折|耗|弃|舍|赌上|押上", raw)
	if idx < 0:
		return {}
	var scope: String = raw.substr(idx)
	var best: String = ""
	var best_len: int = 0
	for entry in COST_RES:
		var res: String = String(entry[0])
		for w in entry[1]:
			var p: int = scope.find(String(w))
			if p >= 0 and String(w).length() > best_len:
				best = res
				best_len = String(w).length()
	if best == "":
		return {}
	var frac: float = 0.3
	if _re_match("全部|所有|尽|皆|一切", raw):
		frac = 1.0
	elif _re_match("半|一半|半数|五成", raw):
		frac = 0.5
	return {"res": best, "frac": frac}


static func _apply_cost(g: Dictionary, fac: String, cost: Dictionary, lines: Array) -> Dictionary:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var LBL: Dictionary = {"pop": "人口", "food": "粮", "gold": "金", "weapon": "武", "prestige": "声望", "spirit": "精神"}
	if cost.get("res", "") == "spirit":
		if f.get("spiritMax", null) == null:
			return {"ok": false}
		var amt: int = int(floor(float(f.get("spiritMax", 0.0)) * float(cost.get("frac", 0.0))))
		if amt <= 0:
			return {"ok": false}
		f["spiritMax"] = float(f.get("spiritMax", 0.0)) - float(amt)
		f["spirit"] = f["spiritMax"]
		lines.append("【天道明鉴】%s以%s %d（约%d%%）为祭，天道感其诚。" % [String(f.get("name", fac)), LBL.get("spirit", "精神"), amt, roundi(float(cost.get("frac", 0.0)) * 100.0)])
		return {"ok": true, "mult": 1.0 + float(cost.get("frac", 0.0)) * 1.6}
	var amount: int = int(floor(float(f.get(cost.get("res", ""), 0.0)) * float(cost.get("frac", 0.0))))
	if amount <= 0:
		return {"ok": false}
	if cost.get("res", "") == "pop":
		amount = mini(amount, maxi(0, int(f.get("pop", 0.0)) - 1))
	f[cost.get("res", "")] = float(f.get(cost.get("res", ""), 0.0)) - float(amount)
	lines.append("【天道明鉴】%s以%s %d（约%d%%）为祭，天道感其诚。" % [String(f.get("name", fac)), LBL.get(cost.get("res", ""), ""), amount, roundi(float(cost.get("frac", 0.0)) * 100.0)])
	return {"ok": true, "mult": 1.0 + float(cost.get("frac", 0.0)) * 1.6}


static func _parse_conversion(raw: String) -> Dictionary:
	if not _re_match("(每|按照|按|以).{0,12}(加|增|得|换|为|化|变|作)", raw):
		return {}
	var idx: int = _re_start("每|按|以", raw)
	if idx < 0:
		return {}
	var head: String = raw.substr(idx)
	var num_pat: String = "(\\d+|[零一二两三四五六七八九十百千万]+)"
	var pat: String = num_pat + "[个点]?\\s*[，,]?\\s*([\\x{4e00}-\\x{9fa5}]{0,2})"
	var ms: Array = _re_search_all(pat, head)
	var found: Array = []
	for m in ms:
		var mm: RegExMatch = m
		var num_str: String = mm.get_string(1)
		var num: int = _cn_num(num_str)
		if num <= 0:
			continue
		var adj: String = mm.get_string(2)
		var res: String = _res_near(adj)
		if res == "":
			continue
		found.append({"num": num, "res": res})
		if found.size() >= 2:
			break
	if found.size() < 2:
		return {}
	var base: int = int(found[0]["num"])
	var base_res: String = String(found[0]["res"])
	var rate: int = int(found[1]["num"])
	var out_res: String = String(found[1]["res"])
	if base <= 0 or rate <= 0 or base_res == out_res:
		return {}
	return {"base": base, "baseRes": base_res, "rate": rate, "outRes": out_res}


static func _apply_conversion(g: Dictionary, fac: String, conv: Dictionary, lines: Array) -> bool:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var cur: Variant = _base_value(g, fac, String(conv.get("baseRes", "")))
	if cur == null:
		lines.append("【天道垂怜】%s之愿涉「%s」，然其势无此凭依，天道未允。" % [String(f.get("name", fac)), RES_LABEL.get(conv.get("baseRes", ""), conv.get("baseRes", ""))])
		return false
	var cur_n: int = int(cur)
	var times: int = cur_n / int(conv.get("base", 1))
	var gain: int = times * int(conv.get("rate", 0))
	if times <= 0 or gain <= 0:
		lines.append("【天道垂怜】%s之愿「每%d%s换%d%s」暂无可换之资，天道记下此愿，来日方长。" % [
			String(f.get("name", fac)), int(conv.get("base", 1)), RES_LABEL.get(conv.get("baseRes", ""), ""),
			int(conv.get("rate", 0)), RES_LABEL.get(conv.get("outRes", ""), "")])
		return false
	_add_res(f, String(conv.get("outRes", "")), gain)
	lines.append("【天道垂怜】%s许下换算之愿：每 %d %s 得 %d %s。" % [
		String(f.get("name", fac)), int(conv.get("base", 1)), RES_LABEL.get(conv.get("baseRes", ""), ""),
		int(conv.get("rate", 0)), RES_LABEL.get(conv.get("outRes", ""), "")])
	lines.append("　▸ 以现下 %s %d 计，共得 %d 份 → %s +%d。" % [
		RES_LABEL.get(conv.get("baseRes", ""), ""), cur_n, times,
		RES_LABEL.get(conv.get("outRes", ""), ""), gain])
	return true


static func _res_near(text: String) -> String:
	var best: String = ""
	var best_len: int = 0
	for entry in RES_WORDS:
		var res: String = String(entry[0])
		for w in entry[1]:
			if text.contains(String(w)) and String(w).length() > best_len:
				best = res
				best_len = String(w).length()
	return best


static func _cn_num(s: String) -> int:
	if s.is_valid_int():
		return s.to_int()
	var map: Dictionary = {
		"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5,
		"六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "百": 100, "千": 1000, "万": 10000,
	}
	if s.length() == 1:
		return int(map.get(s, -1))
	var val: int = 0
	var cur: int = 0
	for ch in s:
		var n: int = int(map.get(String(ch), -1))
		if n < 0:
			return -1
		if n >= 10:
			cur = (cur if cur != 0 else 1) * n
			val += cur
			cur = 0
		else:
			cur = n
	return val + cur


static func _base_value(g: Dictionary, fac: String, res: String) -> Variant:
	var f: Dictionary = GameStateScript.faction(g, fac)
	match res:
		"pop":
			return float(f.get("pop", 0.0))
		"food":
			return float(f.get("food", 0.0))
		"gold":
			return float(f.get("gold", 0.0))
		"weapon":
			return float(f.get("weapon", 0.0))
		"prestige":
			return float(f.get("prestige", 0.0))
		"spirit":
			if f.get("spiritMax", null) != null:
				return float(f.get("spirit", 0.0))
			return null
	return null


static func _add_res(f: Dictionary, res: String, v: int) -> void:
	match res:
		"pop":
			f["pop"] = float(f.get("pop", 0.0)) + float(v)
		"food":
			f["food"] = float(f.get("food", 0.0)) + float(v)
		"gold":
			f["gold"] = float(f.get("gold", 0.0)) + float(v)
		"weapon":
			f["weapon"] = float(f.get("weapon", 0.0)) + float(v)
		"prestige":
			f["prestige"] = float(f.get("prestige", 0.0)) + float(v)
		"spirit":
			if f.get("spiritMax", null) != null:
				f["spiritMax"] = float(f.get("spiritMax", 0.0)) + float(v)
				f["spirit"] = f["spiritMax"]
			else:
				f["weapon"] = float(f.get("weapon", 0.0)) + float(v)


# ─────────────────────────── 复合 / 诗意裁决 ───────────────────────────

static func _collect_primitives(g: Dictionary, fac: String, raw: String, lines: Array, mult: float) -> Array:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var hits: Array = []
	if _re_match("粮|食|饱|丰|五谷|仓廪", raw):
		var v: int = roundi(60 * mult)
		f["food"] = float(f.get("food", 0.0)) + float(v)
		hits.append("粮 +%d" % v)
	if _re_match("金|钱|财|富|银|宝", raw):
		var v: int = roundi(60 * mult)
		f["gold"] = float(f.get("gold", 0.0)) + float(v)
		hits.append("金 +%d" % v)
	if _re_match("兵|武|军|将|甲|勇|铁骑", raw):
		var v: int = roundi(45 * mult)
		f["weapon"] = float(f.get("weapon", 0.0)) + float(v)
		hits.append("武 +%d" % v)
	if _re_match("声|威|民心|归心|望|法统|正统", raw):
		var v: int = roundi(12 * mult)
		f["prestige"] = float(f.get("prestige", 0.0)) + float(v)
		hits.append("声望 +%d" % v)
	if _re_match("精|灵|魂|神通|道行|仙|术", raw) and f.get("spiritMax", null) != null:
		var v: int = roundi(6 * mult)
		f["spiritMax"] = float(f.get("spiritMax", 0.0)) + float(v)
		f["spirit"] = f["spiritMax"]
		hits.append("精神上限 +%d" % v)
	return hits


static func _poetic_verdict(g: Dictionary, fac: String, raw: String, lines: Array, mult: float) -> void:
	var f: Dictionary = GameStateScript.faction(g, fac)
	var spirit: bool = _re_match("仁|善|悯|怜|苍生|天下|万民|安|宁|和|太平", raw)
	var aggressive: bool = _re_match("征|伐|战|霸|雄|吞|铁血|杀|灭|扫|吞并|开疆", raw)
	var cunning: bool = _re_match("谋|计|诡|诈|棋|局|饵|棋|策|洞察|先知", raw)
	var mystic: bool = _re_match("仙|道|神|灵|玄|虚|冥|梦|魂|气运|天命|轮回|星|月|时", raw)
	var guard: bool = _re_match("守|护|固|安|庇|佑|万全|不破|安然", raw)

	var opts: PackedStringArray = PackedStringArray()
	if spirit:
		opts.append("spirit")
	if aggressive:
		opts.append("aggressive")
	if cunning:
		opts.append("cunning")
	if mystic:
		opts.append("mystic")
	if guard:
		opts.append("guard")

	if opts.is_empty():
		var arr: PackedStringArray = PackedStringArray(["粮", "金", "武", "声望"])
		var pick: String = arr[randi() % arr.size()]
		match pick:
			"粮":
				var v: int = roundi(55 * mult)
				f["food"] = float(f.get("food", 0.0)) + float(v)
				lines.append("天道酌情垂怜：粮 +%d" % v)
			"金":
				var v: int = roundi(55 * mult)
				f["gold"] = float(f.get("gold", 0.0)) + float(v)
				lines.append("天道酌情垂怜：金 +%d" % v)
			"武":
				var v: int = roundi(55 * mult)
				f["weapon"] = float(f.get("weapon", 0.0)) + float(v)
				lines.append("天道酌情垂怜：武 +%d" % v)
			"声望":
				var v: int = roundi(15 * mult)
				f["prestige"] = float(f.get("prestige", 0.0)) + float(v)
				lines.append("天道酌情垂怜：声望 +%d" % v)
		return

	var pick: String = opts[randi() % opts.size()]
	match pick:
		"spirit":
			var v: int = roundi(45 * mult)
			f["food"] = float(f.get("food", 0.0)) + float(v)
			f["pop"] = float(f.get("pop", 0.0)) + float(roundi(25 * mult))
			f["prestige"] = float(f.get("prestige", 0.0)) + float(roundi(12 * mult))
			lines.append("天道感其仁心：泽被苍生，粮 +%d、人口 +%d、声望 +%d" % [v, roundi(25 * mult), roundi(12 * mult)])
		"aggressive":
			var v: int = roundi(60 * mult)
			f["weapon"] = float(f.get("weapon", 0.0)) + float(v)
			for k in _alive_others(g, fac):
				_add_rel(g["rel"], k, fac, -20)
			lines.append("天道顺其锋芒：兵势大盛，武 +%d，诸方忌惮（关系 -20）" % v)
		"cunning":
			for k in _alive_others(g, fac):
				_add_rel(g["rel"], k, fac, -12)
			var cand: Array = _alive_others(g, fac)
			if cand.size() >= 2:
				_add_rel(g["rel"], String(cand[0]), String(cand[1]), -45)
			var v: int = roundi(50 * mult)
			f["gold"] = float(f.get("gold", 0.0)) + float(v)
			lines.append("天道从其机谋：运筹帷幄，金 +%d，令诸方彼此猜忌" % v)
		"mystic":
			if f.get("spiritMax", null) != null:
				var v: int = roundi(8 * mult)
				f["spiritMax"] = float(f.get("spiritMax", 0.0)) + float(v)
				f["spirit"] = f["spiritMax"]
				lines.append("天道通其玄机：灵台大开，精神上限 +%d" % v)
			else:
				var v: int = roundi(45 * mult)
				f["weapon"] = float(f.get("weapon", 0.0)) + float(v)
				f["prestige"] = float(f.get("prestige", 0.0)) + float(roundi(15 * mult))
				lines.append("天道鉴其志：气运加身，武 +%d、声望 +%d" % [v, roundi(15 * mult)])
		"guard":
			var mine: Array = GameStateScript.sites_of(g, fac)
			if mine.size() > 0:
				for s in mine:
					s["defPerm"] = int(s.get("defPerm", 0)) + roundi(25 * mult)
				f["pop"] = float(f.get("pop", 0.0)) + float(roundi(20 * mult))
				lines.append("天道佑其安泰：诸城永固，全部领地防御 +%d、人口 +%d" % [roundi(25 * mult), roundi(20 * mult)])
			else:
				f["pop"] = float(f.get("pop", 0.0)) + float(roundi(20 * mult))
				lines.append("天道佑其身：人口 +%d" % roundi(20 * mult))


# ─────────────────────────── 正则助手 ───────────────────────────

static func _re_match(pattern: String, text: String) -> bool:
	var re := RegEx.new()
	if re.compile(pattern) != OK:
		push_error("wish regex 编译失败: " + pattern)
		return false
	return re.search(text) != null


static func _re_start(pattern: String, text: String) -> int:
	var re := RegEx.new()
	if re.compile(pattern) != OK:
		return -1
	var m: RegExMatch = re.search(text)
	return m.get_start() if m != null else -1


static func _re_search_all(pattern: String, text: String) -> Array:
	var re := RegEx.new()
	if re.compile(pattern) != OK:
		return []
	return re.search_all(text)
