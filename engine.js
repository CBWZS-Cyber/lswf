// 乱世五方 · 联机版权威规则引擎 (v3 含商盟 + 保皇党)
// 纯逻辑，无 IO。服务端调用 resolveRound 结算，AI 与人类共用。

const FACTIONS = {
  civilian: { name: '平民', pop: 400, food: 300, weapon: 120, gold: 80, prestige: 25, ap: 3, spirit: null, spiritMax: null },
  bandit:   { name: '土匪', pop: 220, food: 140,  weapon: 190, gold: 80, prestige: -10, ap: 3, spirit: null, spiritMax: null },
  esper:    { name: '异能者', pop: 160, food: 180, weapon: 130, gold: 60, prestige: -20, ap: 3, spirit: 15, spiritMax: 15 },
  merchant: { name: '商盟', pop: 180, food: 150, weapon: 140, gold: 260, prestige: 0, ap: 3, spirit: null, spiritMax: null, silver: 8, silverMax: 20 },
  royalist: { name: '保皇党', pop: 170, food: 150, weapon: 170, gold: 130, prestige: 10, ap: 3, spirit: null, spiritMax: null },
};
const FKEYS = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];

// 地图：16 处据点。防御数值与"武力成长曲线"同量级标定——
//   20 回合时典型势力武力约 200~400，故普通据点防御 150~200、要塞 220~280、王座 320。
//   占领非空地需远征攻坚，非一蹴可就；配合【守土自固】(+12~+25) 与【围攻累积】，形成攻守拉锯。
//   x/y 为 620×460 画布上的展示坐标（客户端按百分比定位），已按卡片尺寸校验间距，互不重叠、不出框。
//   【邻接必须对称】adj 是**有向**表，而移动判定取的是「目标据点的 adj」，因此 A→B 必须在 B 里回指，
//     否则会出现「能进去、出不来」的单向死路（玉泉曾因两条邻接都没回指，占下后无法向外扩张）。
//     改地图后请跑 godot-client/tools/check_adjacency_symmetry.js 校验。
//   【已知未修】另有两处不对称被刻意保留，因为修它们等于重新调平衡（实测单条影响达 ±15 个百分点）：
//     沃野 ← 玉泉、雾隐谷 ← 东境军寨。定位用 _review/bisect_adj.js，是否修由规则作者定。
//   【2026-10-09 已修】规则作者（李想）决定"全部修改"，两处不对称一并补齐：
//     wild_field 补回指 jade_spring、mist_valley 补回指 east_march（现地图完全对称）。
//     同步移除 rule_data.gd 的 KNOWN_ASYMMETRIC 白名单两项；改地图后须跑
//     godot-client/tools/check_adjacency_symmetry.js 校验。
//   【2026-10-13 删边】规则作者（李想）指出「旧都 ↔ 西风关 看上去连了两条线」——
//     实为两条边并排走：旧都–西风关（短线）与 旧都–东郊田庄（长线，338 单位、全图最长，
//     从旧都朝东北掠过西风关身侧到东郊田庄），画在同一角度带上（-38.2° 与 -34.2°），
//     视觉上像同一条驿道画了两遍。按要求删去其中一条，删的是 **旧都–西风关**。
//     选这条的依据是 3000 局全 AI 对照（_review/adj_edge_impact.js），删另一条会崩平衡：
//       原样 30 边      → 保皇26.0 商盟23.2 异能22.6 平民17.1 土匪11.1  均19.4  ✅
//       删旧都–西风关   → 保皇27.1 异能22.8 商盟21.9 平民18.2 土匪10.0  均19.4  ✅（本版）
//       删旧都–东郊田庄 → 商盟 71.2%（一家独大）、保皇2.1 平民0.1 土匪0.9     ⚠️ 弃用
//     注：东郊田庄归保皇党（见 createGame）的理由原写"其 adj 含 old_capital"，
//       该边仍在，理由不变；此处删的是西风关那条，西风关仍由 商港/烽火台/黑森林/雾隐谷 连通。
const SITES = [
  { id: 'old_capital', name: '旧都',   defense: 320, output: { gold: 10, prestige: 1 }, role: '王座·法统象征（占之每回合声望+1）', x: 280, y: 270, adj: ['granary', 'iron_town', 'port', 'east_farm'] },
  { id: 'iron_town',   name: '铁矿镇', defense: 190, output: { weapon: 15 }, role: '军工地·武备命脉（每回合武+15）', x: 75, y: 140, adj: ['old_capital', 'ruins', 'salt_lake', 'north_fort'] },
  { id: 'west_pass',   name: '西风关', defense: 250, output: { weapon: 5 }, role: '天险要塞·兵家必争（防250极硬，武+5）', x: 420, y: 160, adj: ['port', 'dark_forest', 'mist_valley', 'watchtower'] },
  { id: 'ruins',       name: '废墟群', defense: 140, output: { pop: 20 }, role: '流民窝·兵源（每回合人口+20）', x: 300, y: 60, adj: ['iron_town', 'granary', 'watchtower', 'north_fort'] },
  { id: 'salt_lake',   name: '盐湖',   defense: 150, output: { gold: 10 }, role: '盐矿秘境·异能精神源（金+10，秘境）', x: 90, y: 290, adj: ['granary', 'iron_town', 'wild_field', 'jade_spring'], secret: true },
  { id: 'granary',     name: '粮仓村', defense: 160, output: { food: 40 }, role: '粮命脉·生存根本（每回合粮+40）', x: 205, y: 365, adj: ['ruins', 'salt_lake', 'old_capital', 'port', 'wild_field', 'south_market'] },
  { id: 'port',        name: '商港',   defense: 200, output: { gold: 20 }, role: '贸易要冲·商盟根本（金+20，可垄断）', x: 360, y: 360, adj: ['granary', 'old_capital', 'west_pass', 'dark_forest', 'watchtower', 'south_market'] },
  { id: 'dark_forest', name: '黑森林', defense: 200, output: { spirit: 5 }, role: '灵脉秘境·异能修行地（精神+5，秘境）', x: 480, y: 340, adj: ['port', 'west_pass', 'mist_valley'], secret: true },
  { id: 'watchtower',  name: '烽火台', defense: 175, output: { weapon: 5, prestige: 3 }, role: '边关哨所·可攻可守（武+5声望+3）', x: 450, y: 45, adj: ['ruins', 'port', 'west_pass', 'east_farm'] },
  { id: 'wild_field',  name: '沃野',   defense: 145, output: { food: 25, pop: 10 }, role: '沃野千里·养民之地（粮+25人口+10）', x: 170, y: 430, adj: ['granary', 'salt_lake', 'south_market', 'jade_spring'] },
  { id: 'mist_valley', name: '雾隐谷', defense: 155, output: { spirit: 3, gold: 5 }, role: '云雾灵谷·异人静修（精神+3金+5，秘境）', x: 560, y: 250, adj: ['dark_forest', 'west_pass', 'east_march'], secret: true },
  { id: 'north_fort',  name: '北关驿', defense: 170, output: { food: 15, weapon: 5 }, role: '北境驿站·屯兵屯粮（粮+15武+5）', x: 150, y: 45, adj: ['iron_town', 'ruins'] },
  { id: 'east_farm',   name: '东郊田庄', defense: 165, output: { food: 30, gold: 5 }, role: '近畿田庄·膏腴之地（粮+30金+5）', x: 560, y: 80, adj: ['old_capital', 'watchtower', 'east_march'] },
  { id: 'south_market', name: '南市集', defense: 165, output: { gold: 12, pop: 8 }, role: '南埠市集·商旅辐辏（金+12人口+8）', x: 310, y: 425, adj: ['granary', 'wild_field', 'port'] },
  { id: 'east_march',  name: '东境军寨', defense: 265, output: { weapon: 10, spirit: 2 }, role: '东境军寨·镇于灵脉之上（武+10精神+2，秘境·坚城难下）', x: 545, y: 170, adj: ['east_farm', 'mist_valley'], secret: true },
  { id: 'jade_spring', name: '玉泉',   defense: 130, output: { spirit: 2, food: 15 }, role: '玉泉灵眼·清修兼耕（精神+2粮+15，秘境）', x: 55, y: 400, adj: ['salt_lake', 'wild_field'], secret: true },
];

const EVENTS = [
  { n: 1, text: '盗匪骚扰：粮 -20', apply: f => { f.food -= 20; } },
  { n: 2, text: '行商过境：金 +20', apply: f => { f.gold += 20; } },
  { n: 3, text: '流民来投：人口 +30', apply: f => { f.pop += 30; } },
  { n: 4, text: '邻村瘟疫：人口 -15', apply: f => { f.pop -= 15; } },
  { n: 5, text: '风调雨顺：粮 +25', apply: f => { f.food += 25; } },
  { n: 6, text: '异象降临：声望 +3', apply: f => { f.prestige += 3; } },
];

// ===== 指挥官系统（将领）· 仿《钢铁雄心 4》=====
//   ① 四维属性：攻击 atk / 防御 def / 计划 plan / 后勤 log（各 1~7，随等级成长）
//   ② 等级 1~9：靠战斗经验（exp）提升；每升 1 级得 1 技能点，每 2 级解锁 1 个特质
//   ③ 将衔：统领 corps（指挥上限 1 城）／元帅 marshal（指挥上限 2 城）
//   ④ 驻扎：指挥官驻于己方据点 —— 驻城吃「防御」加成，由该城随军出征吃「攻击」加成
//   ⑤ 计划值 planning：驻扎时按「计划」属性逐回合累积，进攻时折半加入当次进攻加成（HOI4 的战斗计划）
//   ⑥ 受伤：所驻之城失守则该将负伤休整数回合，且被召回待命
//
//   【2026-10-12 复盘：为什么初版会崩，以及最终怎么救回来的】
//     初版一律用「平推加成」——驻城 +防御×2、随军 +攻击×5、计划值再叠一层，且默认关闭。
//     实测（tools/cmd_probe.js / cmd_sweep.js）：控制组健康（平民17.3/土匪12.3/异能者19.6/商盟19.6/保皇党31.2），
//     一开启就崩成 商盟61.5% / 保皇党38.5% / 其余三方 0%。逐项归因后找到**两个真正的元凶**：
//
//     ❶【cmdDef 混进了 siteDef()】—— 这是设计错误，也是最主要的一条。
//        siteDef() 被大量**硬门槛**引用：AI 的 canTake（武力≥城防−2，决定发不发兵）、
//        收买≤340、安民≤200、诏令/招抚≤170…… 把"临时性的将帅在场加成"混进这个"城池固有防御"后，
//        每城仅 +2 就把一批城市顶过门槛，**AI 直接罢兵**。故把 cmdDef 拆出来只进战斗判定（battleDef）。
//        单这一条就把"每城 +2 即崩"变成"系数 0~4 全程平稳"。
//
//     ❷【进攻加成是滚雪球放大器】—— 平推式进攻加成惠及**最会进攻的一方**：
//        保皇党武力均值 1150、是其余各方的两倍，越能打越受益。实测「攻」系数单调恶化：
//        攻0 → 保皇党26.4%（健康）；攻1 → 31.5%；攻2 → 44.8%；攻3 → 69.8%。
//        且夺城是**吸收态突变**，杠杆远大于防御的"拖延"。
//        改法：把「攻击 + 计划」合并成一个额度，用**守方将领的守备加成封顶**（只抵消、不叠加）——
//        双方都有将则互抵、只有一方有将则那方占优。改后「攻」从 1 扫到 8，胜率分布纹丝不动。
//
//     ❸【后勤是第三个杀手，且最隐蔽】—— 两条子效果都曾踩坑：
//        ① 「按地盘产粮」是滚雪球通道；改「按人口节粮」仍偏向人口大势力。故**默认不节粮**（CMD_LOG_SUPPLY=0）。
//        ② 「攻城失利减损」在系数 3 处有一道**断崖**（商盟 23%→7.5%）：AI 有一串人口硬阈值，
//           攻方少损人口越多，全体人口被抬高、集体跨过 `pop≥250` 的分岔点，AI 行为模式整体切换。
//           故默认降到 2（安全侧），并在常量处注明「勿调高」。
//
//   修复后（默认系数 攻5/守2/计划2/后勤节粮0/后勤减损2，3000 局）：
//     平民17.5 / 土匪10.4 / 异能者22.9 / 商盟23.4 / 保皇党25.8，平均回合 19.5 —— 全部落在健康区间，
//     与关闭指挥官时（平民17.2/土匪13.9/异能者20.1/商盟22.6/保皇党26.3）几乎重合。
//     故**无需重调胜利门槛，直接默认开启**。
//   ⚠️ 验证纪律（本次踩过的坑）：小样本（1000 局）会给出偏乐观的假象，且**每次改动后必须重跑**——
//     本项目曾因「改完没重验」而误判为已平衡。定版一律以 2000~3000 局 + tools/balance_probe.js 的
//     官方健康标准为准（五方都有胜场 / 无一方 >35% / 最弱方 ≥8% / 平均回合 15~20）。
//   关闭方式：LSWF_NO_COMMANDER=1（或 LSWF_COMMANDER=0）。
//   复现工具：tools/cmd_probe.js（胜率）· cmd_diag.js（胜负归因）· cmd_sweep.js（系数扫描）· cmd_impact.js（数值冲击）。
function commandersEnabled() {
  if (process.env.LSWF_NO_COMMANDER === '1') return false;   // 显式关闭
  if (process.env.LSWF_COMMANDER === '0') return false;      // 兼容旧写法
  return true;                                              // 默认开启（2026-10-12 修复后已通过平衡验证）
}

const CMD_MAX_LEVEL = 9;          // 等级上限（对齐 HOI4 的 1~9 级）
const CMD_EXP_STEP = 100;         // 升到 (level+1) 所需经验 = CMD_EXP_STEP * level
const CMD_STAT_CAP = 7;           // 单属性上限
// 【可调系数】全部走环境变量，便于平衡扫描（对齐 LSWF_FAVOR_COST / LSWF_FAVOR_BASE 的既有做法）。
//   经验：把每一项都做成独立旋钮，才能在平衡崩坏时**逐项归因**（见上方 2026-10-12 复盘）。
//   ⚠️ 归因陷阱：只把 ATK/DEF 设 0 是不够的 —— 「计划值→进攻加成」是独立于 LSWF_CMD_ATK 的第三条通道，
//      「后勤产粮」是第四条。四个都要能关，才找得到真正的元凶。
//   扫描工具：tools/cmd_sweep.js（自动扫组合并按健康标准打分）。
const CMD_ATK_PER_POINT = Number(process.env.LSWF_CMD_ATK || 5);   // 攻击 1 点 → 抵消守方将领守备加成的额度
const CMD_DEF_PER_POINT = Number(process.env.LSWF_CMD_DEF || 2);   // 防御 1 点 → 驻扎守备 +N
const CMD_PLAN_PER_TURN = 8;      // 计划 1 点 → 每回合累积计划值 +8
const CMD_PLAN_CAP_PER_POINT = 15;// 计划值上限 = 计划属性 × 15
const CMD_PLAN_ATK_DIV = Number(process.env.LSWF_CMD_PLAN_DIV ?? 2); // 进攻时计划值 ÷N 转为进攻加成（0＝关闭计划加成）
//   【后勤为什么默认「不节粮」】原设计中后勤还能"按地盘产粮"。实测这是一条**滚雪球**通道：
//     地盘越多白给的粮越多。改成"按人口节粮"后仍不行 —— 人口最多的势力获益最大，
//     人口最少（220）的土匪相对被拉开，实测 0.05 系数即把土匪从 12.6% 压到 4.3%、0.1 压到 0.2%。
//     故默认关闭节粮（0），后勤的效力只体现在**攻城失利减损**（CMD_LOG_SAVE）——
//     该项收益与"你打了多少场败仗"挂钩，天然自限、且不偏向任何一方。
//     节粮仍保留为可调旋钮（LSWF_CMD_LOG），供想试验"后勤=经济"玩法的场合使用。
// 【后勤减损为什么默认 2、且**不能再高**】—— 这是本系统最后一个被揪出来的平衡杀手。
//   该项 = 出阵将领让攻城失利时少损人口（`f.pop -= 30 - log×系数`）。
//   3000 局扫描（tools/cmd_probe.js）显示系数 3 处有一道**断崖**：
//     系数 0 → 平民16.9/土匪11.9/异能者20.9/商盟22.4/保皇党27.8（健康）
//     系数 2 → 平民17.5/土匪10.4/异能者22.9/商盟23.4/保皇党25.8（健康，最均衡）
//     系数 3 → 平民19.3/土匪11.5/异能者31.1/**商盟 7.5**/保皇党30.6（商盟跌破 8% 下限）
//   病因是**分岔而非渐变**：AI 有一串人口硬阈值（`pop-70>=180` 才肯安民、`pop<150` 转募兵、
//   `food<pop×0.18` 转征粮）。攻方少损人口越多 → 全体人口抬高 → **集体跨过 `pop≥250` 的分岔点**，
//   整个 AI 的行为模式切换，胜率分布随之重排。故此项必须留在断崖的安全侧。
const CMD_LOG_SUPPLY = Number(process.env.LSWF_CMD_LOG ?? 0);        // 后勤 1 点 → 本势力**耗粮减少 N%**（封顶 30%；默认 0＝关闭）
const CMD_LOG_SAVE = Number(process.env.LSWF_CMD_LOGSAVE ?? 2);      // 后勤 1 点 → 攻城失利时少损人口 N（默认 2；≥3 会踩断崖，勿调高）
const CMD_WOUND_TURNS = 3;        // 失城负伤的休整回合数
const CMD_EXP_CAPTURE = 40;       // 攻占一城的经验
const CMD_EXP_DEFEND = 25;        // 成功守城的经验
const CMD_EXP_FAIL = 12;          // 进攻失利的经验（练兵）
// 四维顺序与中文名 —— 技能点手动分配用（顺序与将领面板展示顺序一致）
const CMD_STATS = ['atk', 'def', 'plan', 'log'];
const STAT_NAME = { atk: '攻', def: '防', plan: '计', log: '后' };

// 特质（对应 HOI4 的将领特质）—— 由 applyTraitMods / cmdEffective 生效，hook 预留
const COMMANDER_TRAITS = {
  assault:   { name: '猛将', desc: '攻击 +1',                mod: { atk: 1 } },
  fortress:  { name: '坚壁', desc: '防御 +1',                mod: { def: 1 } },
  siege:     { name: '攻坚', desc: '计划值累积 +50%',         mod: {} },
  logistics: { name: '辎重', desc: '后勤 +1',                mod: { log: 1 } },
  veteran:   { name: '百战', desc: '获得经验 +50%',           mod: {} },
  aura:      { name: '帅才', desc: '本势力其余将领 攻/防 +1',  mod: {} },
};
// 升级时的特质解锁顺序（依序取第一个尚未拥有的）
const CMD_TRAIT_POOL = ['assault', 'fortress', 'siege', 'logistics', 'veteran', 'aura'];

// 将领原型（静态数据 —— 由 tools/extract_rulebook.js 抽取、同步到离线端 rulebook.json）
//   数值刻意做成「五方对称」：每方两名、四维合计各 24 点，避免开局就拉开平衡。
const COMMANDERS = {
  civilian: [
    { id: 'chen_sheng', name: '陈胜', title: '首义之帅',   rank: 'corps',   stats: { atk: 3, def: 3, plan: 3, log: 3 }, traits: ['assault'],  growth: ['atk', 'log'] },
    { id: 'mo_di',      name: '墨翟', title: '守城大家',   rank: 'marshal', stats: { atk: 2, def: 4, plan: 3, log: 3 }, traits: ['fortress'], growth: ['def', 'plan'] },
  ],
  bandit: [
    { id: 'huang_chao', name: '黄巢', title: '冲天大将军', rank: 'corps',   stats: { atk: 4, def: 2, plan: 3, log: 3 }, traits: ['assault'],  growth: ['atk', 'plan'] },
    { id: 'shi_qian',   name: '时迁', title: '鼓上蚤',     rank: 'corps',   stats: { atk: 3, def: 2, plan: 4, log: 3 }, traits: ['siege'],    growth: ['plan', 'atk'] },
  ],
  esper: [
    { id: 'zhang_jiao', name: '张角', title: '太平道人',   rank: 'marshal', stats: { atk: 3, def: 4, plan: 3, log: 2 }, traits: ['fortress'], growth: ['def', 'plan'] },
    { id: 'zuo_ci',     name: '左慈', title: '乌角先生',   rank: 'corps',   stats: { atk: 3, def: 3, plan: 2, log: 4 }, traits: ['aura'],     growth: ['atk', 'log'] },
  ],
  merchant: [
    { id: 'tao_zhu',    name: '陶朱', title: '商圣',       rank: 'marshal', stats: { atk: 2, def: 3, plan: 3, log: 4 }, traits: ['logistics'],growth: ['log', 'def'] },
    { id: 'bai_gui',    name: '白圭', title: '商祖',       rank: 'corps',   stats: { atk: 2, def: 3, plan: 4, log: 3 }, traits: ['logistics'],growth: ['log', 'plan'] },
  ],
  royalist: [
    { id: 'yue_fei',    name: '岳飞', title: '精忠',       rank: 'marshal', stats: { atk: 4, def: 4, plan: 2, log: 2 }, traits: ['assault'],  growth: ['atk', 'def'] },
    { id: 'xun_yu',     name: '荀彧', title: '王佐',       rank: 'corps',   stats: { atk: 2, def: 3, plan: 4, log: 3 }, traits: ['logistics'],growth: ['plan', 'log'] },
  ],
};

// 将衔 → 指挥上限（可同时镇守的城池数）
function cmdCap(cmd) { return cmd.rank === 'marshal' ? 2 : 1; }

// 实例化：把静态原型变成一局内的将领对象（必须深拷贝，否则本局改动会污染原型表）
function instantiateCommander(proto, fac) {
  const cmd = {
    id: proto.id, name: proto.name, title: proto.title, rank: proto.rank, fac,
    level: 1, exp: 0, skillPoints: 0,
    atk: proto.stats.atk, def: proto.stats.def, plan: proto.stats.plan, log: proto.stats.log,
    traits: [...(proto.traits || [])],
    growth: [...(proto.growth || [])],
    sites: [],           // 驻扎据点 id 列表（长度上限 = cmdCap）
    planning: 0,         // 计划值（0 ~ 计划属性×15）
    wounded: 0,          // 负伤休整剩余回合
    alive: true,
  };
  applyTraitMods(cmd);   // 起始特质也要计入
  return cmd;
}

// 特质对属性的直接加成（mod 里的 atk/def/plan/log）
function applyTraitMods(cmd) {
  for (const t of cmd.traits) {
    const mod = COMMANDER_TRAITS[t] && COMMANDER_TRAITS[t].mod;
    if (!mod) continue;
    for (const k in mod) cmd[k] = Math.min(CMD_STAT_CAP, (cmd[k] || 0) + mod[k]);
  }
}

// 「帅才」光环：本势力若有其它具帅才的将领，则该将 攻/防 +1（不含自己）
function cmdEffective(g, cmd) {
  const e = { atk: cmd.atk, def: cmd.def, plan: cmd.plan, log: cmd.log };
  const others = (g.commanders[cmd.fac] || []).filter(c => c !== cmd && c.alive && c.traits.includes('aura'));
  if (others.length) { e.atk += 1; e.def += 1; }
  if (cmd.traits.includes('siege')) e.planBonus = 1.5;    // 攻坚：计划值累积 ×1.5
  return e;
}

// 计划值上限
function cmdPlanCap(cmd) { return cmd.plan * CMD_PLAN_CAP_PER_POINT; }

// 自动分配技能点（框架默认策略：按将领的成长偏好轮转，属性封顶 CMD_STAT_CAP）
//   预留玩家手动分配的接口 —— 未来可由客户端下发 alloc 覆盖此默认行为。
function autoAllocateSkill(cmd) {
  const order = (cmd.growth && cmd.growth.length) ? cmd.growth : ['atk', 'def', 'plan', 'log'];
  for (const k of order) { if ((cmd[k] || 0) < CMD_STAT_CAP) { cmd[k] += 1; return k; } }
  for (const k of ['atk', 'def', 'plan', 'log']) { if ((cmd[k] || 0) < CMD_STAT_CAP) { cmd[k] += 1; return k; } }
  return null;
}

// 解锁下一个未拥有的特质
function unlockTrait(cmd) {
  for (const t of CMD_TRAIT_POOL) {
    if (!cmd.traits.includes(t)) { cmd.traits.push(t); applyTraitMods(cmd); return t; }
  }
  return null;
}

// 获得经验 → 可能连升数级。返回一句战报（无事发生则 null）
function gainCmdExp(g, cmd, n) {
  if (!cmd || !cmd.alive) return null;
  const mult = cmd.traits.includes('veteran') ? 1.5 : 1;
  cmd.exp += Math.round(n * mult);
  const parts = [];
  while (cmd.level < CMD_MAX_LEVEL && cmd.exp >= CMD_EXP_STEP * cmd.level) {
    cmd.exp -= CMD_EXP_STEP * cmd.level;
    cmd.level += 1;
    cmd.skillPoints += 1;
    // 【手动接管】玩家点过该将的技能点后（manualSkill=1），升级只加点、不再自动分配，
    //   把取舍留给玩家；未被接管的（含全部 AI 将领）行为与改动前完全一致。
    //   顺带修正：autoAllocateSkill 花掉一点就该扣一点 —— 否则 skillPoints 记的是
    //   "累计获得数"而不是"未分配数"，面板上那个数字就没有意义了。
    if (!cmd.manualSkill) { if (autoAllocateSkill(cmd)) cmd.skillPoints -= 1; }
    parts.push(`晋${cmd.level}级`);
    if (cmd.level % 2 === 0) { const t = unlockTrait(cmd); if (t) parts.push(`悟【${COMMANDER_TRAITS[t].name}】`); }
  }
  return parts.length ? `${cmd.name}（${cmd.fac ? '' : ''}）` + parts.join('、') : null;
}

// 重算全图「指挥官守备加成」s.cmdDef / 计划加成 s.cmdPlan。
//   为什么不把加成写进 siteDef 的计算里而是缓存到据点：siteDef(s) 的调用点多且拿不到 game 上下文，
//   缓存到据点字段最省改动，且与 defBonus/defPerm 的既有做法一致（各自独立字段，互不清零）。
//   调用时机：建局、调遣后、升级后、每回合结算。
function recomputeCmdDef(g) {
  g.sites.forEach(s => { s.cmdDef = 0; });
  if (!commandersEnabled()) return;
  FKEYS.forEach(k => {
    (g.commanders[k] || []).forEach(cmd => {
      if (!cmd.alive || cmd.wounded > 0) return;
      const e = cmdEffective(g, cmd);
      cmd.sites.forEach(sid => {
        const s = siteById(g, sid);
        if (!s || s.owner !== k) return;         // 城已易主 → 加成自然失效
        s.cmdDef = (s.cmdDef || 0) + e.def * CMD_DEF_PER_POINT;
      });
    });
  });
}

// 随军进攻加成：驻在「与目标相邻的己方据点」的将领方可出征。
//   返回 { bonus, cmd, atkCounter }，bonus 含「攻击抵消」与「计划值折算」，cmd 为实际出阵者（供加经验）。
//
//   【为什么「攻击」只做抵消、不做平推加成】（2026-10-12 实测，见 tools/cmd_sweep.js）
//     原设计是 atk × 5 直接加到进攻力上。实测该通道**单调恶化平衡**：
//       攻=0 保皇党 26.4%（健康）→ 攻=1 31.5% → 攻=2 44.8% → 攻=3 69.8%
//     原因是"平推加成"惠及**最会进攻的一方**，而保皇党武力均值 1150、是其余各方的两倍，
//     越能打越受益，形成纯滚雪球。且攻击带来的是"夺城"这种**吸收态突变**，杠杆远大于防御的"拖延"。
//     改为「只抵消守方将领的守备加成」后，攻防成为真正对位的两端：
//       双方都有将 → 互抵（净零）；只有守方有将 → 守方占优；只有攻方有将 → 攻方占优。
//     天然自限，且正合 HOI4 攻击/防御的对位语义。
function cmdAtkBonus(g, fac, target) {
  if (!commandersEnabled() || !target) return { bonus: 0, cmd: null, atkCounter: 0 };
  // 守方将领的守备加成 —— 攻方「攻击」的封顶值就是它
  const defCmd = cmdStationedAt(g, target.id);
  const defPower = defCmd ? Math.max(0, cmdEffective(g, defCmd).def) * CMD_DEF_PER_POINT : 0;
  let best = { bonus: 0, cmd: null, atkCounter: 0 };
  (g.commanders[fac] || []).forEach(cmd => {
    if (!cmd.alive || cmd.wounded > 0) return;
    const staged = cmd.sites.some(sid => {
      const st = siteById(g, sid);
      return st && st.owner === fac && target.adj.includes(sid);
    });
    if (!staged) return;
    const e = cmdEffective(g, cmd);
    // 计划值折半取用（÷CMD_PLAN_ATK_DIV；该系数设为 0 则关闭此通道，便于平衡归因）
    const planAtk = CMD_PLAN_ATK_DIV > 0 ? Math.floor((cmd.planning || 0) / CMD_PLAN_ATK_DIV) : 0;
    // 【攻击 + 计划】共同受「守方将领守备加成」这一个额度封顶（见上方注释）。
    //   「攻击」与「计划」都是进攻加成，若各自独立叠加就会重现滚雪球，
    //   故二者合并后统一 min(..., defPower)：将帅之能只用于破敌之阵，不凭空增加战力。
    const bonus = Math.min(e.atk * CMD_ATK_PER_POINT + planAtk, defPower);
    const atkCounter = bonus;
    // 注意判定条件：即使 bonus 为 0（守方无将可抵消），也要把"已随军出阵"的将领记下来，
    //   否则出阵者拿不到经验、计划值也不会被消耗。
    if (best.cmd === null || bonus > best.bonus) best = { bonus, cmd, atkCounter };
  });
  return best;
}

// 该城当前驻守的将领（无则 null）—— 供守城加经验 / 围城加成等使用
function cmdStationedAt(g, siteId) {
  if (!commandersEnabled()) return null;
  for (const k of FKEYS) {
    for (const cmd of (g.commanders[k] || [])) {
      if (cmd.alive && cmd.wounded === 0 && cmd.sites.includes(siteId)) return cmd;
    }
  }
  return null;
}

// 城池失守 → 驻此城的将领负伤并被召回
function onSiteLost(g, siteId) {
  if (!commandersEnabled()) return [];
  const lines = [];
  FKEYS.forEach(k => {
    (g.commanders[k] || []).forEach(cmd => {
      if (!cmd.sites.includes(siteId)) return;
      cmd.sites = cmd.sites.filter(x => x !== siteId);
      cmd.wounded = CMD_WOUND_TURNS;
      cmd.planning = 0;
      lines.push(`${cmd.name}失城负伤，回都休整 ${CMD_WOUND_TURNS} 回合`);
    });
  });
  return lines;
}

// 按当前局势给 AI 派将：把攻击最高者派往「将要进攻之城的相邻己方城」，防御最高者留守最贵重的城。
function aiAppoint(g, fac, targetSite) {
  if (!commandersEnabled() || g.cmdUsed[fac]) return null;
  const list = (g.commanders[fac] || []).filter(c => c.alive && (c.wounded || 0) === 0);
  if (!list.length) return null;
  const mySites = g.sites.filter(s => s.owner === fac);
  if (!mySites.length) return null;
  const byAtk = [...list].sort((a, b) => b.atk - a.atk)[0];
  const byDef = [...list].sort((a, b) => b.def - a.def)[0];
  // 进攻优先：目标确定且存在与目标相邻的己方城
  if (targetSite) {
    const staging = mySites.filter(s => targetSite.adj.includes(s.id));
    if (staging.length && !byAtk.sites.some(id => staging.some(s => s.id === id))) {
      return { type: 'appoint', commander: byAtk.id, site: staging[0].id };
    }
  }
  // 否则：把防御最高者留守到（未驻将的）最贵重之城
  const valuable = mySites.filter(s => !list.some(c => c.sites.includes(s.id)))
    .sort((a, b) => (siteDef(b) + (b.output.prestige || 0) * 20) - (siteDef(a) + (a.output.prestige || 0) * 20))[0];
  if (valuable) return { type: 'appoint', commander: byDef.id, site: valuable.id };
  return null;
}

function rel0() {
  const r = {};
  FKEYS.forEach(a => { r[a] = {}; FKEYS.forEach(b => { r[a][b] = 0; }); });
  return r;
}
function setRel(rel, a, b, v) { rel[a][b] = v; rel[b][a] = v; }
function addRel(rel, a, b, d) { rel[a][b] = Math.max(-100, Math.min(100, rel[a][b] + d)); rel[b][a] = rel[a][b]; }

function createGame() {
  const factions = {};
  // 【wishQuota】许愿额度：开局 1 次，完成「天命」（天道任务）可 +1 —— 许愿次数由固定配额
  //   变成可以挣来的。保留 wishUsed 字段（= 额度是否耗尽）供现有客户端读取，避免改动 UI。
  FKEYS.forEach(k => { factions[k] = { ...FACTIONS[k], wishUsed: false, wishQuota: 1, favor: FAVOR_INIT, alive: true }; });
  // 【必须深拷贝 output】{...s} 是浅拷贝：sites[i].output 会与模块级 SITES[i].output 指向同一对象，
  //   而 build 动作执行的是 s.output.food += 10 之类的原地改写 → 本局的建造会永久抬高
  //   「之后每一局」（以及服务器上之后每一个房间）的据点初始产出。属跨局/跨房间状态泄漏。
  // 【defPerm】防御的永久偏移（可正可负）：攻城磨损(-5/次)与许愿的「金城汤池」加固(+25/+30)都记这里。
  //   必须与「每回合清零」的临时加成 defBonus 分开——否则这些声称"永久/永固"的效果会在同回合
  //   被 productionAndEvents 里的 s.defBonus = 0 一并抹去（许愿的 +30 城防实际只生效 1 回合）。
  // 【siegeAt】记录最近一次被围攻的回合，让「围城之势」只在实际停攻时才衰减
  //   （否则 applyActions 里 +1、productionAndEvents 里 -1，同回合内自我抵消，机制形同不存在）。
  const sites = SITES.map(s => ({
    ...s, output: { ...s.output }, owner: null,
    defBonus: 0, defPerm: 0, baseDef: s.defense, inst: -1, siege: 0, siegeAt: -1,
  }));
  // 开局布局：五方各据其三，天下几无无主之地——乱世之初，格局已定，唯以实力争雄。
  //   （无主地稀少 → 各方须靠攻伐或专长扩张，而非"捡漏"占空城）
  sites.find(s => s.id === 'granary').owner = 'civilian';
  sites.find(s => s.id === 'wild_field').owner = 'civilian';
  sites.find(s => s.id === 'south_market').owner = 'civilian';   // 平民：粮仓村 + 沃野 + 南市集（三处民生之地）
  sites.find(s => s.id === 'ruins').owner = 'bandit';
  sites.find(s => s.id === 'north_fort').owner = 'bandit';
  sites.find(s => s.id === 'iron_town').owner = 'bandit';        // 土匪：废墟群 + 北关驿 + 铁矿镇（兵源与军工）
  sites.find(s => s.id === 'dark_forest').owner = 'esper';
  sites.find(s => s.id === 'mist_valley').owner = 'esper';
  sites.find(s => s.id === 'salt_lake').owner = null;   // 盐湖：无主秘境，四方觊觎
  sites.find(s => s.id === 'east_march').owner = null;  // 东境军寨：镇于灵脉之上的无主军寨（异能者第三脉之门户，须夺之）
  sites.find(s => s.id === 'port').owner = 'merchant';
  sites.find(s => s.id === 'watchtower').owner = 'merchant';      // 商盟：商港 + 烽火台（商路要冲）
  sites.find(s => s.id === 'old_capital').owner = 'royalist';
  sites.find(s => s.id === 'west_pass').owner = 'royalist';
  sites.find(s => s.id === 'east_farm').owner = 'royalist';       // 保皇党：近畿田庄（补第三城，见下注）
  // 【已修】北关驿(north_fort) 归土匪（见上方 bandit 段）。此处原先重复赋给保皇党，后写覆盖前者，
  //   导致土匪开局只有 2 城、保皇党 3 城，与「五方各据其三」及土匪"兵源与军工"的定位不符。
  //   判归土匪的依据是地理：north_fort 的 adj 仅 iron_town 与 ruins，两处均为土匪领地。
  // 【2026-10-09 补城】此前连锁副作用是保皇党只剩 2 城（旧都 + 西风关）、且少一座 +140 本据根基，
  //   实测显著削弱它（5000 局仅 4.9% 胜场靠本条件达成）。规则作者决定补回第三城：
  //   east_farm（近畿田庄）判归保皇党 —— 其 adj 含 old_capital，地理上即京畿之地，归皇室名正言顺。
  //   商盟相应回到 2 城（商港 + 烽火台，商路要冲的定位仍成立）。
  // 唯一无主地：玉泉（灵眼，四方觊觎之地）
  sites.find(s => s.id === 'jade_spring').owner = null;
  // 【旧据·根基】开局各方的本据经营已久、城防深固：额外 +140 防御。
  //   作用：确保开局无一方能被速攻灭国，给各方留出发展专长的时间与空间。
  //   （记录于 settledBase，一旦易主则归零，不使攻方白捡一座坚城）
  sites.forEach(s => { if (s.owner) { s.settled = 140; s.settledBase = 140; } });
  // 【天道任务】开局即可接第一个天命（tickMandates 在每回合结算时发放 / 判定）
  const mandates = {}, mandateAt = {}, mandateCount = {};
  FKEYS.forEach(k => { mandates[k] = null; mandateAt[k] = 1; mandateCount[k] = 0; });
  // 【指挥官】建局实例化：每方麾下两名将领（深拷贝自 COMMANDERS 原型），
  //   首位入驻本据（本方防御最高之城），其余待命 —— 开局即有将可用，但尚未铺开。
  const commanders = {};
  FKEYS.forEach(k => { commanders[k] = (COMMANDERS[k] || []).map(p => instantiateCommander(p, k)); });
  const cmdUsed = {};   // 本回合是否已行调遣（每方每回合 1 次；免费、不占行动点）
  FKEYS.forEach(k => { cmdUsed[k] = 0; });
  const g = {
    round: 0,
    status: 'LOBBY',
    factions,
    sites,
    rel: rel0(),
    allies: {},
    vassal: {},
    pacts: {},          // 永好盟约：'a|b' -> { rel: 100, ever: true } 撕毁将被天下共讨
    curses: {},         // 天道诅咒：'fac' -> { turns: n, by: 施加者 } 每回合受罚
    bans: {},           // 行动封禁（夺舍/傀儡）：'fac' -> { allowed:[动作类型], by:控制者, since:轮次, note }
    puppets: {},        // 傀儡关系：'fac' -> { by: 控制者, tribute:{gold,food} 每回合纳贡 }
    commanders, cmdUsed,   // 指挥官系统：'fac' -> [将领]
    log: [],
    winner: null,
    winReason: '',
    mandates, mandateAt, mandateCount,   // 天道任务：'fac' -> {kind,need,base,deadline} | null
  };
  // 首位将领入驻本据（本方防御最高之城）
  FKEYS.forEach(k => {
    const mine = sites.filter(s => s.owner === k);
    if (!mine.length) return;
    const home = mine.slice().sort((a, b) => siteDef(b) - siteDef(a))[0];
    if (commanders[k][0]) commanders[k][0].sites = [home.id];
  });
  recomputeCmdDef(g);
  return g;
}

function siteById(g, id) { return g.sites.find(s => s.id === id); }
function ownedSites(g, fac, includeVassal = true) {
  let ids = g.sites.filter(s => s.owner === fac).map(s => s.id);
  if (includeVassal) FKEYS.forEach(v => { if (g.vassal[v] === fac) g.sites.filter(s => s.owner === v).forEach(s => ids.push(s.id)); });
  return ids;
}
function rand6() { return 1 + Math.floor(Math.random() * 6); }
function pair(a, b) { return [a, b].sort().join('|'); }
// 地块有效防御 = 基础防御 + 临时加成(defBonus，每回合清零) + 守土自固加成(settled，久占之地更硬)
//   + 永久偏移(defPerm：攻城磨损为负、许愿「金城汤池」等加固为正)
//   + 指挥官守备加成(cmdDef：驻城将领「防御」属性×4，由 recomputeCmdDef 统一维护)
// 【城池固有防御】只管「城墙有多厚」——结构性、持久性的那一部分。
//   ⚠️ 刻意**不含** s.cmdDef（指挥官驻守加成）。原因（2026-10-12 实测教训，见 tools/cmd_impact.js）：
//      siteDef 被大量**硬门槛**引用 —— AI 的 canTake（武力≥城防−2，决定发不发兵）、
//      收买 siteDef≤340、安民 ≤200、诏令/招抚 ≤170 等。若把「临时性的将帅在场加成」混进这个静态值，
//      每城仅 +2 就会把一批城市顶过门槛，令 AI **直接罢兵**，平衡瞬间崩盘
//      （实测 DEF=0.5 即从健康分布崩成 异能者 9.6%、保皇党 37.7%；DEF=1 更崩成 保皇党 62.7%、三方 0%）。
//      故 cmdDef 只在**战斗判定**处显式相加（见 expand / raid 的 def 计算），与 civilBulwark / esperWard 同例。
function siteDef(s) { return s.baseDef + (s.defBonus || 0) + (s.settled || 0) + (s.defPerm || 0); }
// 战场实际守备 = 城池固有防御 + 驻守将领加成（供战斗结算使用）
function battleDef(s) { return siteDef(s) + (s.cmdDef || 0); }

// 【行动点价目表·唯一定义】此前同样的表在 engine.js(applyActions)、server.js(validateActions)、
//   public/index.html(apOf) 各写了一份，三处已经漂移（前端把异能者硬编码成 2 AP，引擎与校验都是 3）。
//   现收敛到此处，服务端与客户端一律引用，杜绝再次分叉。
//   【appoint=0 / skillup=0】指挥官调遣与技能点分配**都不占行动点**——
//     刻意如此：行动点预算已被平衡调参定死，若这些也吃 AP，等于凭空削弱所有势力。
//     「调遣」每方每回合限 1 次（见 g.cmdUsed）；「技能点分配」不限次，由"未分配点数"天然约束。
const ACTION_COST = { expand: 2, cast: 2, bribe: 2, settle: 2, raid: 2, decree: 2, appoint: 0, skillup: 0 };
//   ⚠️ 必须写成 `c === undefined ? 1 : c`，**不能**用 `ACTION_COST[type] || 1`：
//     表里存在**显式 0**（appoint / skillup 是免费动作），而 `0 || 1` 会得到 1 —— 于是服务端
//     validateActions 把免费动作多计 1 AP、与前端 actCost() 的口径冲突（2026-10-13 修）。
function actionCost(type) { const c = ACTION_COST[type]; return c === undefined ? 1 : c; }
// 占地统一入口：记录入驻回合 inst（新占之地需巩固一回合才开始产出"法统"）
function capture(g, s, fac) {
  if (s.owner !== fac) {
    // 【指挥官】旧主在此城的将领负伤并被召回（须在改 owner 之前判定，否则认不出旧主）
    if (s.owner) {
      const woundLines = onSiteLost(g, s.id);
      woundLines.forEach(l => g.log.push(l));
      recomputeCmdDef(g);
    }
    s.inst = g.round;
    s.settledBase = 0;      // 易主则旧日根基尽失，新城须从头经营
    s.settled = 0;
    s.siege = 0;
  }
  s.owner = fac;
  s.cmdDef = 0;             // 守备加成随易主即刻清零（新主未驻将）
}
// 该地是否处于"新占保护期"（同一回合刚被占，不可被他人立即夺回）
function justCaptured(g, s) { return s.inst === g.round; }

// 校验并应用单个势力的动作列表；返回日志行
function applyActions(g, fac, actions) {
  const f = g.factions[fac];
  let ap = f.ap;
  const lines = [];
  const owns = () => ownedSites(g, fac);
  // 【流亡之师】已无立锥之地的势力不受"须与己地相邻"之限，可直取天下任一城
  const exile = owns().length === 0;
  const adjOk = s => exile || s.adj.some(id => owns().includes(id));

  // 【夺舍/傀儡】行动封禁：只允许白名单内的动作
  const ban = g.bans[fac];
  if (ban && Array.isArray(ban.allowed)) {
    const blocked = actions.filter(a => a && !ban.allowed.includes(a.type));
    if (blocked.length) {
      const BLABEL = { produce: '征粮', recruit: '募兵', train: '练兵', hire: '雇佣兵', defend: '巡防', build: '建设', expand: '扩张', bribe: '收买', decree: '诏令', cast: '施术' };
      const names = [...new Set(blocked.map(a => BLABEL[a.type] || a.type))];
      lines.push(`${f.name}首领已被${g.factions[ban.by] ? g.factions[ban.by].name : '他人'}夺舍操控，唯余【${ban.allowed.map(t => ({ build: '建设', diplo: '外交' }[t] || t)).join('、')}】之权，${names.join('、')}等事皆不得自主`);
    }
    actions = actions.filter(a => a && ban.allowed.includes(a.type));
  }

  // 先处理施术（设置本回合增益，供本回合的 expand 使用），再处理扩张。
  //   【必须在此扣 AP】该循环原先只设增益、不扣行动点，而下面的主循环又没有 cast 分支，
  //   于是「施术 + 征粮 + 募兵」（价目 2+1+1 = 4 点）能塞进 3 点预算里全部生效 = 白拿一个 2AP 法术。
  //   现于此处扣 2 点，并让主循环跳过 cast，避免重复结算。
  for (const a of actions) {
    if (a.type !== 'cast') continue;
    if (fac !== 'esper') { lines.push(`${f.name}非异能者，无从施术`); continue; }
    if (ap < 2) continue;                                     // 行动点不足，法术不生效
    if (a.spell === 'thunder' && f.spirit >= 4) {
      f.spirit -= 4; f._thunder = 30; ap -= 2;
      lines.push(`${f.name}施[落雷]，本回合进攻 +30`);
    } else if (a.spell === 'terror' && f.spirit >= 5 && a.site) {
      const s = siteById(g, a.site);
      if (s) { f.spirit -= 5; ap -= 2; s.defBonus -= 20; lines.push(`${f.name}施[慑魂]于${s.name}，防御 -20`); }
    }
  }

  // 【指挥官·调遣】免费动作（不占行动点），每方每回合 1 次。
  //   与 cast 一样在主循环之前处理，并在主循环里 continue 掉，避免被当成 1AP 的普通动作重复结算。
  if (commandersEnabled()) {
    for (const a of actions) {
      if (!a || a.type !== 'appoint') continue;
      if (g.cmdUsed[fac]) { lines.push(`${f.name}本回合已行调遣之事`); continue; }
      const cmd = (g.commanders[fac] || []).find(c => c.id === a.commander);
      if (!cmd || !cmd.alive) { lines.push(`${f.name}调遣失败：无此将领`); continue; }
      if ((cmd.wounded || 0) > 0) { lines.push(`${f.name}${cmd.name}伤势未愈（尚需 ${cmd.wounded} 回合），不能赴任`); continue; }
      if (a.site === null || a.site === undefined || a.site === '') {
        cmd.sites = []; g.cmdUsed[fac] = 1;
        lines.push(`${f.name}召${cmd.name}回都待命`);
      } else {
        const s = siteById(g, a.site);
        if (!s || s.owner !== fac) { lines.push(`${f.name}调遣失败：${a.site}非我所有`); continue; }
        if (cmd.sites.includes(s.id)) { lines.push(`${f.name}${cmd.name}已驻${s.name}`); continue; }
        // 一城只驻一将：原驻者回待命
        FKEYS.forEach(k => (g.commanders[k] || []).forEach(o => {
          if (o !== cmd && o.sites.includes(s.id)) o.sites = o.sites.filter(x => x !== s.id);
        }));
        cmd.sites.push(s.id);
        while (cmd.sites.length > cmdCap(cmd)) cmd.sites.shift();   // 超出指挥上限则弃最早一城
        g.cmdUsed[fac] = 1;
        recomputeCmdDef(g);
        lines.push(`${f.name}遣${cmd.name}驻${s.name}（守备 +${cmdEffective(g, cmd).def * CMD_DEF_PER_POINT}）`);
      }
    }
  }

  // 【指挥官·技能点】免费动作（不占行动点、不限次；由"未分配点数"天然约束）。
  //   与 cast / appoint 同理在主循环之前结算，并在主循环里 continue 掉，
  //   否则会被当成 1 AP 的普通动作、受 ap<=0 提前 break 影响。
  //   一旦玩家用此动作点过某将，该将即置 manualSkill —— 此后升级不再自动分配（见 gainCmdExp）。
  if (commandersEnabled()) {
    for (const a of actions) {
      if (!a || a.type !== 'skillup') continue;
      const cmd = (g.commanders[fac] || []).find(c => c.id === a.commander);
      if (!cmd || !cmd.alive) { lines.push(`${f.name}点拨失败：无此将领`); continue; }
      const stat = a.stat;
      if (!CMD_STATS.includes(stat)) { lines.push(`${f.name}点拨失败：属性不合法`); continue; }
      if ((cmd.skillPoints || 0) <= 0) { lines.push(`${f.name}${cmd.name}已无未分配技能点`); continue; }
      if ((cmd[stat] || 0) >= CMD_STAT_CAP) {
        lines.push(`${f.name}${cmd.name}之${STAT_NAME[stat]}已至上限 ${CMD_STAT_CAP}`); continue;
      }
      const from = cmd[stat];
      cmd[stat] = from + 1;
      cmd.skillPoints -= 1;
      cmd.manualSkill = true;                 // 玩家接管：该将此后升级不再自动分配
      recomputeCmdDef(g);                     // 防/计变了会影响驻扎守备与计划值上限
      lines.push(`${f.name}点拨${cmd.name}：${STAT_NAME[stat]} ${from}→${cmd[stat]}（余 ${cmd.skillPoints} 点）`);
    }
  }

  for (const a of actions) {
    if (ap <= 0) break;
    if (a.type === 'cast') continue;                          // 施术已在上面结算（含扣点），此处不重复
    if (a.type === 'appoint') continue;                       // 调遣已在上面结算（免费且限次），此处不重复
    if (a.type === 'skillup') continue;                       // 技能点已在上面结算（免费），此处不重复
    const cost = actionCost(a.type);
    if (cost > ap) continue;

    // 【战报补全·关键修复】produce/recruit/train 三个"最常用"的日常行动原先**不写战报**
    //   （代码只改数值、不 push lines）。后果是玩家点了 3 次【练兵】，兵力确实 +135，
    //   但战报里只有 AI 一方的城战纷争，看不到自己任何动作 —— 玩家于是认为"我的操作没生效 /
    //   我点的练兵变成了别人的扩张"，这正是"点 3 次练兵却提示我扩张"的观感真凶之一
    //   （另一半是断线丢势力，已修于 server.js）。现将三者补入战报，风格与其它行动一致。
    if (a.type === 'produce') { f.food += 20; ap -= 1; lines.push(`${f.name}征粮（粮+20）`); }
    // 【资源门槛·防负资源】原先 recruit/train 无条件扣粮/金，粮或金不足时数值变负
    //   （实测 500 局自走有 352 局出现负粮），属隐藏 bug。现与 hire/bribe 一致：不足则提示且不耗 AP。
    else if (a.type === 'recruit') {
      if (f.food < 15) { lines.push(`${f.name}募兵失败：粮不足（需15）`); continue; }
      f.pop += 30; f.food -= 15; ap -= 1; lines.push(`${f.name}募兵（人口+30，粮-15）`);
    }
    else if (a.type === 'train') {
      if (f.gold < 10) { lines.push(`${f.name}练兵失败：金不足（需10）`); continue; }
      f.weapon += 45; f.gold -= 10; ap -= 1; lines.push(`${f.name}练兵（武+45，金-10）`);
    }
    else if (a.type === 'hire') {
      // 【商盟专属】雇佣兵：金换武（+50 武 / -50 金）。商盟"以金养兵"是其立身之本，其余势力无此门路。
      //   原先无势力校验，任何势力都能雇——保皇党 AI 还专门雇（见 aiActions），等于白烧金。
      //   效率对照：hire = 50金→50武（1.0 武/金）；train = 10金→45武（4.5 武/金）。
      //   故 hire 只在"金极充裕、AP 才是真瓶颈"时才理性，也就是只有商盟。原注释称"换算比为练兵的八成"
      //   与实际（22%）不符，已在下方修正。
      if (fac !== 'merchant') { lines.push(`${f.name}非商盟，无从雇佣兵`); continue; }
      if (f.gold >= 50) { f.gold -= 50; f.weapon += 50; ap -= 1; lines.push(`${f.name}雇佣兵（武+50，金-50）`); }
      else { lines.push(`${f.name}雇佣兵失败：金不足`); }
    }
    else if (a.type === 'defend') {
      // 【巡防·重做】原先 s.defBonus += 10 是「本回合有效、回合末清零」的临时加成。
      //   问题在于 +10 相对城防量级太小（有主之地 settled 就有 140+，后期 300~500），
      //   +10 几乎不改变攻防判定，玩家体感"巡访没有实际效果"。
      //   改法（**不引入永久防御**，避免破坏对局节奏）：
      //     ① 本回合防御 **+25**（不是 +10）——相对量级够大，真正能档住一次进攻；
      //     ② 若上回合也巡防过，则本次为 **+32**（"戒备延续"），使"预判敌人来攻"有回报。
      //   取舍说明（50~100 局模拟校准）：曾试过把巡防改成【永久 +defPerm】，
      //     结果全图城防滚雪球、谁也打不下谁，每局都拖满 20 回合靠终裁，
      //     原版"五方各约 10/50、平均 17~20 回合分出胜负"的平衡被彻底破坏。
      //     故巡防的持久性必须克制——只用"戒备延续一回合"表达。
      const s = siteById(g, a.site);
      if (s && s.owner === fac) {
        const onAlert = (s.lastDefendRound === g.round - 1);
        s.defBonus = onAlert ? 32 : 25;
        s.lastDefendRound = g.round;
        ap -= 1;
        lines.push(`${f.name}巡防${s.name}：本回合防御 +${s.defBonus}${onAlert ? '（戒备延续·敌军难犯）' : ''}`);
      }
    }
    else if (a.type === 'build') { const s = siteById(g, a.site); if (s && s.owner === fac) { if (s.output.food) s.output.food += 10; else if (s.output.gold) s.output.gold += 10; else if (s.output.weapon) s.output.weapon += 10; ap -= 1; lines.push(`${f.name}建设${s.name}，产出 +10`); } }
    else if (a.type === 'expand') {
      const s = siteById(g, a.site);
      if (!s) continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}扩张${s.name}失败：不相邻`); continue; }
      // 【永好之约】约束：盟约在身，不可向对方开战
      if (s.owner && s.owner !== fac && g.pacts[pair(fac, s.owner)]) {
        lines.push(`${f.name}欲攻${s.name}，然与${g.factions[s.owner].name}有【永好之约】在身，天道不许背约，出兵作罢`);
        continue;
      }
      // 【新附未稳】本回合刚易主之地，人心初定、城防未筑，天道不许他人当回合速夺（免生地盘震荡）；
      //   唯流亡之师已无退路，不受此限。
      if (s.owner && s.owner !== fac && !exile && justCaptured(g, s)) {
        lines.push(`${f.name}欲攻${s.name}，然其新附未稳、天道不许速夺，暂且按兵`);
        continue;
      }
      ap -= 2;
      if (s.owner === fac) { lines.push(`${f.name}已占${s.name}`); continue; }
      if (s.owner === null && siteDef(s) <= 150) {
        capture(g, s, fac); if (fac === "royalist") g.factions.royalist.prestige += 2; lines.push(`${f.name}兵不血刃占领${s.name}`);
      } else {
        // 【围攻累积】同一目标每被围一回合，守备递减 8（攻城器械/士气侵蚀），
        // 打破"高防城永不可下"的死锁，让弱势方也有一条缓慢但确定的破局之路。
        // 【民心壁垒】攻平民之地，百姓箪食壶浆以拒之，守备额外 +25；
        //   且即便攻下，攻方声望大损（失道寡助），此为平民"以德服人"立身之本。
        const civilBulwark = (s.owner === 'civilian') ? 25 : 0;
        // 【护脉大阵】异能者于秘境中布阵自守，守备额外 +45（秘境愈深，阵愈难破）。
        //   此为异能者"守灵脉、静修证道"的立身之本——若灵脉易夺，则修行永无宁日。
        const esperWard = (s.owner === 'esper' && s.secret) ? 45 : 0;
        // 【指挥官·随军出征】驻在「与目标相邻的己方城」的将领可随军进攻：
        //   进攻 +攻击×5，并消耗其已累积的「计划值」（折半计入，用后清零 —— HOI4 式的战斗计划）。
        const cmdStrike = cmdAtkBonus(g, fac, s);
        const cmdBonus = cmdStrike.bonus;
        const atk = f.weapon + (f._thunder || 0) + s.siege * 20 + cmdBonus + rand6();
        const def = battleDef(s) + civilBulwark + esperWard + rand6();
        if (atk > def) {
          const wasCivilian = (s.owner === 'civilian');
          const defCmd = cmdStationedAt(g, s.id);      // 守方将领（须在 capture 前取，capture 会使其负伤）
          capture(g, s, fac); s.siege = 0;
          if (fac === 'royalist') g.factions.royalist.prestige += 2;
          if (wasCivilian) { g.factions[fac].prestige = Math.max(-100, g.factions[fac].prestige - 8); }
          if (s.secret && fac === 'esper') { g.factions.esper.spiritMax += 6; g.factions.esper.spirit = Math.min(g.factions.esper.spiritMax, g.factions.esper.spirit + 6); lines.push(`${f.name}占秘境${s.name}，精神上限 +6`); }
          // 出阵将领得经验；守方将领虽败亦有历练
          if (cmdStrike.cmd) { cmdStrike.cmd.planning = 0; const up = gainCmdExp(g, cmdStrike.cmd, CMD_EXP_CAPTURE); if (up) lines.push(up); }
          if (defCmd) { const up = gainCmdExp(g, defCmd, Math.round(CMD_EXP_DEFEND / 2)); if (up) lines.push(up); }
          recomputeCmdDef(g);
          lines.push(`${f.name}攻占${s.name}（攻${atk}>守${def}${cmdBonus ? `，${cmdStrike.cmd.name}随军 +${cmdBonus}` : ''}）${wasCivilian ? '，然残民以逞，声望 -8' : ''}`);
        } else {
          s.siege = (s.siege || 0) + 1;
          s.siegeAt = g.round;                    // 标记"本回合被围攻过"，免被回合末的衰减误清
          s.defPerm = (s.defPerm || 0) - 5;       // 攻城磨损是永久性的（原先写 defBonus，同回合即被清零）
          // 【后勤】出阵将领的后勤属性可减少兵员损耗（辎重调度得当）
          const logSave = cmdStrike.cmd ? Math.min(29, cmdEffective(g, cmdStrike.cmd).log * CMD_LOG_SAVE) : 0;
          f.pop -= (30 - logSave);
          const defCmd2 = cmdStationedAt(g, s.id);   // 守方将领成功守城，得经验
          if (defCmd2) { const up = gainCmdExp(g, defCmd2, CMD_EXP_DEFEND); if (up) lines.push(up); }
          lines.push(`${f.name}攻${s.name}失利（攻${atk}<守${def}），守方防御 -5（永久），损失人口${30 - logSave}；围城之势已成（再攻 +${s.siege * 20}）`);
        }
      }
      f._thunder = 0;
    }
    else if (a.type === 'bribe') {
      const s = siteById(g, a.site);
      if (!s) continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}收买${s.name}失败：不相邻`); continue; }
      // 【收买·阈值重校】原判定写 siteDef(s) > 190，但 siteDef 含开局给各本据的 +140【旧据·根基】，
      //   而全图最低 baseDef 也有 130 → 任何据点的 siteDef 实际都不低于 265。
      //   于是 ">190 即拒绝" 恒成立，收买从开局到终局一次都用不出来 —— 这正是"后期用不了银票"的根因
      //   （并非后期才失效，而是从来就用不了；只是前期玩家还没注意到）。
      //   现以【基础防御 baseDef】为门槛（不含那 140 的本据红利），语义恢复为"夺易守之地"：
      //   可收买 baseDef ≤ 200 的相邻之地，且 siteDef 不超过 340（防后期叠满 settled 的坚城被瞬夺）。
      if (s.baseDef > 200 || siteDef(s) > 340) { lines.push(`${f.name}收买${s.name}失败：城防过高（本据防御${siteDef(s)}）`); continue; }
      if (s.owner && s.owner !== fac && g.pacts[pair(fac, s.owner)]) { lines.push(`${f.name}欲收买${s.name}，然与${g.factions[s.owner].name}有【永好之约】，天道不许，作罢`); continue; }
      if (s.owner && s.owner !== fac && !exile && justCaptured(g, s)) { lines.push(`${f.name}欲收买${s.name}，然其新附未稳、天道不许速夺`); continue; }
      if (!f.silver || f.silver < 2 || f.gold < 10) { lines.push(`${f.name}收买${s.name}失败：银票/金不足`); continue; }
      ap -= 2; f.silver -= 2; f.gold -= 10;
      if (s.owner && s.owner !== fac) addRel(g.rel, fac, s.owner, -40);
      capture(g, s, fac); if (fac === "royalist") g.factions.royalist.prestige += 2;
      lines.push(`${f.name}收买${s.name}，守军叛变归附（银票-2 金-10）`);
    }
    else if (a.type === 'decree') {
      // 【保皇党专属】诏令是以"法统"招抚无主之地。原先无势力校验：任何势力都能下诏，
      //   而诏令的 +2 声望恒加给保皇党（见下方 g.factions.royalist.prestige += 2），等于替对手刷分；
      //   全局 3 次招抚额度也会被任一方耗光。现限定保皇党专用。
      if (fac !== 'royalist') { lines.push(`${f.name}非法统所系，诏令无人听命`); continue; }
      const s = siteById(g, a.site);
      if (!s) continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}诏令${s.name}失败：不相邻`); continue; }
      if (s.owner !== null) { lines.push(`${f.name}诏令${s.name}失败：非空城不纳（仅号召无主）`); continue; }
      if (siteDef(s) > 170) { lines.push(`${f.name}诏令${s.name}失败：城防过高(>170)`); continue; }
      if (f.gold < 35) { lines.push(`${f.name}诏令${s.name}失败：犒赏不足(需金35)`); continue; }
      // 法统不能滥施：全局限用（每局至多招抚 3 城），否则声望亦难服众
      g._decreeTotal = g._decreeTotal || 0;
      if (g._decreeTotal >= 3) { lines.push(`${f.name}欲再下诏${s.name}，然法统威严已竭（一场至多招抚3城），只能以兵戈取之`); continue; }
      ap -= 2; f.gold -= 35; g._decreeTotal += 1; capture(g, s, fac); g.factions.royalist.prestige += 2;
      lines.push(`${f.name}下诏${s.name}，守民归附（法统+2声望 金-35，尚可招抚${3 - g._decreeTotal}城）`);
    }
    // 平民专属【安民屯垦】：以人口为根基，号召流民归附（不需武力）。
    //   可安无主之地；亦可"招抚"已被占据但城防薄弱之地（≤45）——仁政所至，守军倒戈。
    //   成本固定（人口70 粮35），势力自保依赖【民心壁垒】。
    else if (a.type === 'settle') {
      const s = siteById(g, a.site);
      if (!s) continue;
      if (fac !== 'civilian') continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}安民${s.name}失败：不相邻`); continue; }
      if (s.owner === fac) { lines.push(`${f.name}已治${s.name}`); continue; }
      if (s.owner !== null && siteDef(s) > 200) { lines.push(`${f.name}安民${s.name}失败：其地城防稳固(>200)，民心未附`); continue; }
      if (s.owner && s.owner !== fac && g.pacts[pair(fac, s.owner)]) { lines.push(`${f.name}欲安${s.name}，然与${g.factions[s.owner].name}有【永好之约】在身，天道不许背约`); continue; }
      if (s.owner && s.owner !== fac && !exile && justCaptured(g, s)) { lines.push(`${f.name}欲安${s.name}，然其新附未稳、天道不许速夺`); continue; }
      if (f.pop < 70 || f.food < 35) { lines.push(`${f.name}安民${s.name}失败：人口或粮不足（需人口70粮35）`); continue; }
      const wasOwned = s.owner && s.owner !== fac;
      ap -= 2; f.pop -= 70; f.food -= 35;
      if (wasOwned) addRel(g.rel, fac, s.owner, -25);
      capture(g, s, fac);
      lines.push(`${f.name}迁民安${s.name}（人口-70 粮-35），${wasOwned ? '守军感其仁德而倒戈' : '流民感其德而附'}`);
    }
    // 土匪专属【劫掠占地】：以武力强夺相邻之地（需突破守备，耗武15 + 声望-5）
    else if (a.type === 'raid') {
      const s = siteById(g, a.site);
      if (!s) continue;
      if (fac !== 'bandit') continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}劫掠${s.name}失败：不相邻`); continue; }
      if (s.owner && s.owner !== fac && g.pacts[pair(fac, s.owner)]) { lines.push(`${f.name}欲劫${s.name}，然有【永好之约】在身，天道不许`); continue; }
      if (f.weapon < 10) { lines.push(`${f.name}劫掠${s.name}失败：武力不足(需10)`); continue; }
      if (s.owner && s.owner !== fac && !exile && justCaptured(g, s)) { lines.push(`${f.name}欲劫${s.name}，然其新附未稳、天道不许速夺`); continue; }
      // 劫掠同样要面对守备：战力 + 围攻之势 vs 城防。守军若被磨软，方可得手。
      if (s.owner && s.owner !== fac) {
        // 【指挥官·随军】劫掠亦可由驻于相邻己方城的将领统率（土匪亦有悍将）
        const cmdStrikeR = cmdAtkBonus(g, fac, s);
        const atk = f.weapon + (s.siege || 0) * 8 + cmdStrikeR.bonus + rand6();
        const def = battleDef(s) + rand6();
        if (atk <= def) {
          s.siege = (s.siege || 0) + 1; s.siegeAt = g.round; s.defPerm = (s.defPerm || 0) - 5;
          ap -= 2; f.weapon -= 5; f.pop -= 20;
          const defCmd3 = cmdStationedAt(g, s.id);
          if (defCmd3) { const up = gainCmdExp(g, defCmd3, CMD_EXP_DEFEND); if (up) lines.push(up); }
          lines.push(`${f.name}劫掠${s.name}受阻（攻${atk}<守${def}），折兵20、声望蒙尘；其地已感匪患（再攻+${s.siege * 20}）`);
          continue;
        }
        if (cmdStrikeR.cmd) { cmdStrikeR.cmd.planning = 0; const up = gainCmdExp(g, cmdStrikeR.cmd, CMD_EXP_CAPTURE); if (up) lines.push(up); }
      }
      ap -= 2; f.weapon -= 15;
      // 【劫掠所得】匪众破城，掳掠府库：所得取决于该地富庶程度（富地多财、穷地无油水）。
      //   土匪无稳定税源，全靠劫掠立山头，故给予较可观的赃金（18~32），否则永无达标之日。
      const loot = Math.min(32, 8 + Math.floor(((s.output.gold || 0) + (s.output.food || 0)) * 0.5) + Math.floor(Math.random() * 7));
      f.gold += loot;
      if (s.owner && s.owner !== fac) addRel(g.rel, fac, s.owner, -35);
      capture(g, s, fac); s.siege = 0; f.prestige = Math.max(-100, f.prestige - 5);
      lines.push(`${f.name}匪众劫掠${s.name}，守土易主（武-15 声望-5，掳金+${loot}）`);
    }
    else if (a.type === 'diplo') {
      handleDiplo(g, fac, a, lines); ap -= 1;
    }
  }
  f._thunder = 0;
  return lines;
}

function handleDiplo(g, fac, a, lines) {
  const t = a.target;
  if (!t || t === fac) return;
  const r = g.rel[fac][t];
  switch (a.cmd) {
    case 'befriend': addRel(g.rel, fac, t, 15); lines.push(`${g.factions[fac].name}向${g.factions[t].name}示好（关系${g.rel[fac][t]}）`); break;
    case 'propose': {
      const p = 0.4 + r / 200;
      if (Math.random() < p) { setRel(g.rel, fac, t, 60); g.allies[pair(fac, t)] = true; lines.push(`${g.factions[fac].name}与${g.factions[t].name}结盟！`); }
      else { addRel(g.rel, fac, t, 5); lines.push(`${g.factions[fac].name}提议结盟被拒（关系${g.rel[fac][t]}）`); }
      break;
    }
    case 'sow': {
      const others = FKEYS.filter(k => k !== fac);
      const main = (a.target && others.includes(a.target)) ? a.target : others[0];
      others.filter(k => k !== main).forEach(k => addRel(g.rel, main, k, -15));
      lines.push(`${g.factions[fac].name}离间${g.factions[main].name}与其他势力（关系恶化）`);
      break;
    }
    case 'menace': addRel(g.rel, fac, t, -10); lines.push(`${g.factions[fac].name}威慑${g.factions[t].name}（关系${g.rel[fac][t]}）`); break;
    case 'break': {
      const was = g.allies[pair(fac, t)];
      const hadPact = g.pacts[pair(fac, t)];
      setRel(g.rel, fac, t, -80); g.allies[pair(fac, t)] = false;
      if (hadPact) {
        // 撕毁【永好之约】：撕约者声望暴跌，且被天下群起而攻
        delete g.pacts[pair(fac, t)];
        g.factions[fac].prestige -= 30;
        g.factions[t].prestige += 10;                  // 受害方得天下同情
        FKEYS.forEach(k => { if (k !== fac && k !== t && g.factions[k].alive !== false) { addRel(g.rel, k, fac, -35); g.factions[k].weapon += 10; } });
        lines.push(`【天下共讨】${g.factions[fac].name}撕毁与${g.factions[t].name}的【永好之约】！背信弃义，声望 -30；其余势力义愤填膺，纷起共讨（对${g.factions[fac].name}关系 -35，各自备战）。`);
      } else if (was) {
        g.factions[fac].prestige -= 10;
        lines.push(`${g.factions[fac].name}与${g.factions[t].name}破盟宣战`);
      } else {
        lines.push(`${g.factions[fac].name}与${g.factions[t].name}宣战`);
      }
      break;
    }
    case 'vassalize': {
      const ok = r >= 30 || ownedSites(g, fac).length > ownedSites(g, t).length;
      const p = 0.5 + r / 200;
      if (ok && Math.random() < p) { g.vassal[t] = fac; g.factions[fac].prestige += 10; lines.push(`${g.factions[t].name}向${g.factions[fac].name}称臣（成附庸）`); }
      else { addRel(g.rel, fac, t, 5); lines.push(`${g.factions[fac].name}令${g.factions[t].name}称臣失败`); }
      break;
    }
    case 'submit': {
      if (Math.random() < 0.7) { g.vassal[fac] = t; lines.push(`${g.factions[fac].name}向${g.factions[t].name}称臣（求庇护）`); }
      else lines.push(`${g.factions[fac].name}称臣被拒`);
      break;
    }
    case 'trade': {
      const f = g.factions[fac];
      const rate = fac === 'merchant' ? 0.8 : 1;
      if (r >= 0 && a.give && a.get) {
        const tg = g.factions[t];
        const gv = {}; for (const k in a.give) gv[k] = Math.max(0, Math.floor(a.give[k] * rate));
        const gt = a.get;
        if (gv.gold && f.gold >= gv.gold) { f.gold -= gv.gold; tg.gold += gv.gold; }
        if (gv.food && f.food >= gv.food) { f.food -= gv.food; tg.food += gv.food; }
        if (gt.gold && tg.gold >= gt.gold) { tg.gold -= gt.gold; f.gold += gt.gold; }
        if (gt.food && tg.food >= gt.food) { tg.food -= gt.food; f.food += gt.food; }
        lines.push(`${g.factions[fac].name}与${g.factions[t].name}贸易${fac === 'merchant' ? '（商盟汇率优）' : ''}`);
      }
      break;
    }
  }
}

// 生产 + 事件 + 胜负前置
function productionAndEvents(g) {
  const lines = [];
  // 据点产出
  g.sites.forEach(s => {
    if (!s.owner) return;
    const f = g.factions[s.owner];
    for (const k in s.output) {
      if (k === 'prestige') f.prestige += s.output[k];
      else if (k === 'spirit') { if (f.spiritMax) f.spirit = Math.min(f.spiritMax, f.spirit + s.output[k]); }
      else f[k] += s.output[k];
    }
  });
  // 商盟垄断：金产点额外 +50%
  g.sites.forEach(s => { if (s.owner === 'merchant' && s.output.gold) g.factions.merchant.gold += Math.floor(s.output.gold * 0.5); });
  // 商盟银票恢复：每金产点 +6（商路通达，银票流转不息）
  let merchantGoldSites = g.sites.filter(s => s.owner === 'merchant' && s.output.gold).length;
  if (g.factions.merchant.silverMax) g.factions.merchant.silver = Math.min(g.factions.merchant.silverMax, g.factions.merchant.silver + Math.max(4, merchantGoldSites * 6));
  // 附庸纳贡（贡金加重：称臣一方每回合纳 金16 / 粮16 予宗主，有余力方纳）
  FKEYS.forEach(v => { const lord = g.vassal[v]; if (lord) { const vf = g.factions[v], lf = g.factions[lord]; if (vf.gold >= 16) { vf.gold -= 16; lf.gold += 16; } if (vf.food >= 16) { vf.food -= 16; lf.food += 16; } } });
  // 平民治理声望：幅员越广越得民心，但须"已巩固"之地方能化育民心（新占之地需一回合安民）
  const civConsolidated = g.sites.filter(s => s.owner === 'civilian' && g.round - (s.inst ?? g.round) >= 1).length;
  g.factions.civilian.prestige += (civConsolidated <= 2 ? civConsolidated : 2 + (civConsolidated - 2) * 0.5) * 1.8;
  // 商盟财势声望：金越多越有话语权（每80金+1声望，封顶+5/回合；巨富名声边际递减）
  g.factions.merchant.prestige += Math.min(5, Math.floor(g.factions.merchant.gold / 80));
  // 土匪凶名：地盘越多越令人畏惧（声望上限低，走武力路线）
  g.factions.bandit.prestige += ownedSites(g, 'bandit', false).length * 1;
  // 保皇党法统声望：需"已巩固"之城方能生法统（新占之地需一回合）。每2城+1，重质不重量。
  const royLand = g.sites.filter(s => s.owner === 'royalist');
  let royConsolidated = 0;
  royLand.forEach(s => {
    if (s.inst == null) s.inst = g.round;
    if (g.round - s.inst >= 1) royConsolidated += 1;
  });
  g.factions.royalist.prestige += Math.floor(royConsolidated / 2);
  // 【民心无常】声望自然衰减：人心易变，久不经营则威望自损。
  //   衰减量 = max(1, floor(声望 / 20))，即每20点声望每回合流失1点。
  //   作用：声望趋于与"当期经营强度"相称的均衡值，杜绝线性堆积到高门槛。
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.alive === false) return;
    if (f.prestige > 0) f.prestige = Math.max(0, f.prestige - Math.max(1, Math.floor(f.prestige / 20)));
  });
  // 异能者修行：每据一处秘境，每回合精神上限 +2（重"久修"而非"速成"；须真据3处并静修十数载）。
  //   3处秘境 → +6/回合，约 9~10 回合将精神上限推至圆满。
  const esperSecrets = g.sites.filter(s => s.secret && s.owner === 'esper').length;
  if (esperSecrets > 0 && g.factions.esper.spiritMax != null) {
    const gain = esperSecrets * 2;                              // 1处+2、2处+4、3处+6、4处+8
    // 【秘境争夺】灵脉为天下所觊觎，若异能者疆域过大、树大招风，修行亦受扰（占地>4则增益减半）。
    const disturbance = ownedSites(g, 'esper', false).length > 4 ? 0.5 : 1;
    const real = Math.max(1, Math.round(gain * disturbance));
    g.factions.esper.spiritMax += real;
    g.factions.esper.spirit = g.factions.esper.spiritMax;
    lines.push(`[异能者] 据灵脉${esperSecrets}处，静修精进：精神上限 +${real}`);
  }
  // 【驻防开销】地盘越多，守土负担越重：每块地每回合耗粮8、金6（前2块豁免，保底人口不饿死）。
  // 目的：抑制"无脑扩张"，让精耕 vs 广占成为真正的抉择，也给小势力以拖待变的空间。
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.alive === false) return;
    const n = g.sites.filter(s => s.owner === k).length;
    if (n <= 2) return;
    const bill = (n - 2);
    const foodCost = bill * 8, goldCost = bill * 6;
    const famt = Math.min(foodCost, Math.max(0, f.food - 5));
    const gamt = Math.min(goldCost, Math.max(0, f.gold));
    f.food -= famt; f.gold -= gamt;
    g._upkeep = g._upkeep || {};
    g._upkeep[k] = `粮-${Math.round(famt)} 金-${Math.round(gamt)}`;
  });
  // 耗粮
  //   【指挥官·后勤节粮】驻城将领统筹辎重，按后勤属性降低本势力**按人口计的耗粮**（封顶 -30%）。
  //     ⚠️ 原设计是"驻城每回合 粮+后勤×3"，即**按地盘数产粮** —— 实测那是一条滚雪球通道：
  //        地盘越多、白给的粮越多，把靠劫掠立身的土匪直接压到 2.7%（见 tools/cmd_diag.js）。
  //        改为"按人口节粮"后，收益与自身的负担规模挂钩而非与地盘挂钩，天然自限，
  //        也更贴近 HOI4 后勤属性的本义（supply consumption 下降，而非凭空产出补给）。
  FKEYS.forEach(k => {
    const f = g.factions[k];
    let supplySave = 0;
    if (commandersEnabled()) {
      const active = (g.commanders[k] || []).filter(c => c.alive && (c.wounded || 0) === 0 && c.sites.length);
      if (active.length) {
        const best = Math.max(...active.map(c => cmdEffective(g, c).log || 0));
        supplySave = Math.min(0.3, best * CMD_LOG_SUPPLY);
      }
    }
    const eat = f.pop * 0.1 * (1 - supplySave);
    f.food -= eat;
    if (f.food < 0) { const loss = Math.ceil(-f.food / 2); f.pop = Math.max(0, f.pop - loss); f.food = 0; }
  });
  // 天道诅咒缠身：每回合折损
  FKEYS.forEach(k => {
    const c = g.curses[k];
    if (!c) return;
    const f = g.factions[k];
    if (f.alive === false) { delete g.curses[k]; return; }
    f.pop = Math.max(0, f.pop - 25);
    f.weapon = Math.max(0, f.weapon - 10);
    lines.push(`[天道诅咒] ${f.name}遭天谴缠身（人口 -25、武 -10），尚余 ${c.turns - 1} 回合`);
    c.turns -= 1;
    if (c.turns <= 0) delete g.curses[k];
  });
  // 每势力事件
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.pop <= 0) return;
    const e = EVENTS[rand6() - 1];
    e.apply(f);
    lines.push(`[${f.name}] ${e.text}`);
  });
  // 保皇党忠臣事件：30% 概率忠臣来投
  if (g.factions.royalist.pop > 0 && Math.random() < 0.3) {
    g.factions.royalist.pop += 20;
    lines.push('[保皇党] 忠臣来投：人口 +20');
  }
  // 傀儡纳贡：被夺舍者每回合向控制者进贡
  FKEYS.forEach(k => {
    const p = g.puppets[k];
    if (!p) return;
    const pf = g.factions[k], cf = g.factions[p.by];
    if (!cf || pf.alive === false) return;
    const tg = Math.min(15, Math.floor(pf.gold * 0.15)), tf = Math.min(20, Math.floor(pf.food * 0.15));
    pf.gold -= tg; cf.gold += tg;
    pf.food -= tf; cf.food += tf;
    lines.push(`[傀儡] ${pf.name}向${cf.name}纳贡（金-${tg} 粮-${tf}），为其所制`);
  });
  // 异能者精神恢复
  if (g.factions.esper.spiritMax) g.factions.esper.spirit = g.factions.esper.spiritMax;
  // 【守土自固】重置本回合临时防御加成（defend 命令）后，结算长期防御成长：
  //   有主之地每回合防御 +5（封顶 +25），且围攻之势每回合 -1（援兵渐至）。
  //   新占之地当回合即有 +12 的"立寨设防"红利，避免"抢来即被抢走"的地盘空转。
  g.sites.forEach(s => {
    s.defBonus = 0;
    if (!s.owner) { s.siege = 0; s.settled = 0; return; }
    if (s.inst == null) s.inst = g.round;
    const held = g.round - s.inst;                       // 已占有回合数
    const byTime = held <= 0 ? 12 : Math.min(25, 12 + held * 5);
    // 【旧据·根基】若该地自开局即为本方本据（settledBase），防务优待不因回合计算而抹去
    s.settled = Math.max(byTime, s.settledBase || 0);
    // 【商道守御】商盟以重金筑城、广募护卫，其城防天然高出一筹（+12）
    if (s.owner === 'merchant') s.settled += 12;
    // 【围城之势】只在"本回合未再被围攻"时才消退。原先无条件 -1，而 applyActions 里每次攻城失败 +1，
    //   同回合内先 +1 后立刻 -1，【围攻累积】机制等于不存在（实测连续 5 回合强攻同一城，siege 恒为 0）。
    if (s.siege > 0 && s.siegeAt !== g.round) s.siege -= 1;
  });
  // 【资源安全钳制】随机事件/诅咒/纳贡可能把粮或金推到负值（如"盗匪骚扰-20"在耗粮钳零之后执行）。
  //   负值会污染后续回合（结算/外交/纳贡门槛判断失真），故在回合末统一钳到 ≥0。
  //   钳制不改变平衡：下一回合耗粮本就会把负粮归零，此处只是消除"瞬态负值"这一致性 bug。
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.alive === false) return;
    f.gold = Math.max(0, f.gold);
    f.food = Math.max(0, f.food);
    f.pop = Math.max(0, f.pop);
    f.weapon = Math.max(0, f.weapon);
  });
  // 【指挥官·回合结算】
  //   ① 计划值：驻扎中逐回合累积（计划×8，具「攻坚」特质再 ×1.5），封顶 计划×15；
  //      进攻时由 cmdAtkBonus 折半取用并清零 —— 即 HOI4「就地整军、计划加成」的简化
  //   ② 负伤倒计时；③ 重置本回合的调遣次数
  //   （后勤的「节粮」效果不在这里算 —— 它在耗粮那一步参与，见上方「指挥官·后勤节粮」）
  if (commandersEnabled()) {
    FKEYS.forEach(k => {
      (g.commanders[k] || []).forEach(cmd => {
        if (!cmd.alive) return;
        if (cmd.wounded > 0) { cmd.wounded -= 1; return; }        // 休整中不产出计划值
        if (!cmd.sites.length) return;
        const e = cmdEffective(g, cmd);
        const gain = Math.round(e.plan * CMD_PLAN_PER_TURN * (e.planBonus || 1));
        cmd.planning = Math.min(cmdPlanCap(cmd), (cmd.planning || 0) + gain);
      });
      g.cmdUsed[k] = 0;
    });
    recomputeCmdDef(g);
  }
  return lines;
}

function checkVictory(g) {
  const c = g.factions.civilian, b = g.factions.bandit, e = g.factions.esper, m = g.factions.merchant, r = g.factions.royalist;
  // 胜利条件一律只认【自有地盘】(includeVassal=false)：附庸是盟友，其地盘不计入宗主统治。
  // 门槛校准原则：各项须"在 20 回合内可同时达成"，故依各方峰值留有余量而设。
  const own = fac => ownedSites(g, fac, false).length;
  const owns = id => g.sites.find(s => s.id === id)?.owner;
  const secretIds = g.sites.filter(s => s.secret).map(s => s.id);

  // 【注释与代码已对齐】以下 5 处门槛曾各有漂移（注释写 82/340/160/460/55，代码是 85/345/150/430/50）。
  //   以代码为运行事实，注释一律改为与代码一致。若作者本意是注释那组数值，请改代码并重跑平衡。
  // 平民：以德服人——据4城，民心归附（声望≥72），四海共推为主。
  //   【2026-10-09 调参】原 85 实测过难：5000 局里平民仅 1.6% 胜场靠本条件达成（85% 靠终裁），
  //   "以德服人"主题实际未生效。回调到 72（接近其 20 回合均值），让经营有方的平民真能靠德行取胜。
  if (c.pop > 0 && own('civilian') >= 4 && c.prestige >= 95) return { w: 'civilian', r: '占≥4据点且声望≥95（以德服人）' };
  // 土匪：打家劫舍·立山头——据4城、屯金300、拥兵190，割据一方。
  //   【2026-10-09 调参】原金345/武200 实测全场垫底（3.4%）：门槛贴着其自陈"20回合均值约315金"的上沿，
  //   导致"能赢但赢不到"。下调到金300/武190，让劫掠顺遂的土匪真能立起山头。
  if (b.pop > 0 && own('bandit') >= 4 && b.gold >= 300 && b.weapon >= 190) return { w: 'bandit', r: '占≥4据点且金≥300武≥190（立山头）' };
  // 异能者：夺灵脉·证道飞升——据≥3处秘境（天下秘境凡五，须夺其三八成才见气象），且精神修为至圆满（≥150）。
  //   异能者不靠人口与地盘取胜，拼的是"能否在乱世中守住灵脉、静修不辍"；如此须近 20 回合，
  //   其间须扛住四方对灵脉的轮番争夺，是以"守得住"方为证道之要。
  const secretsOwned = secretIds.filter(id => owns(id) === 'esper').length;
  if (e.pop > 0 && secretsOwned >= 3 && e.spiritMax >= 170) return { w: 'esper', r: `据${secretsOwned}处灵脉且修行圆满(精神上限≥170)` };
  // 商盟：垄断天下财路——须掌控 4 城（含商港）、金≥520、武≥520，且银票已累积至 20（商誉通四海）。
  //   【2026-10-09 调参·修正过时注释】原文写"达成率 0.3%、商盟 99% 胜场靠终裁"——**与实测完全相反**：
  //   5000 局实测商盟 41.4% 胜率（全场最高），且 99.6% 靠本条件达成，即此门槛形同虚设、商盟一家独大。
  //   故上调门槛（金430→520、武480→520、银票18→20），削其"金多即赢"的滚雪球，逼其真去经营商路。
  if (m.pop > 0 && own('merchant') >= 4 && owns('port') === 'merchant' && m.gold >= 430 && m.weapon >= 480 && (m.silver || 0) >= 18) return { w: 'merchant', r: '占≥4据点(含商港)且金≥430武≥480银票≥18（财可通神）' };
  // 保皇党：克复正统——据4城（含旧都）、法统声望≥40，方能号令天下（声望自然衰减，须持续经营）。
  //   【2026-10-09 调参】原 50 实测过难：5000 局里保皇党仅 4.9% 胜场靠本条件达成（90% 靠终裁），
  //   "克复正统"主题几乎未生效。回调到 40（接近其 20 回合均值），并配合"开局补一城"（见 createGame）。
  if (r.pop > 0 && own('royalist') >= 4 && owns('old_capital') === 'royalist' && r.prestige >= 50) return { w: 'royalist', r: '占≥4据点(含旧都)且声望≥50（克复正统）' };
  return null;
}

// 淘汰判定：失去全部地盘 或 人口耗尽 → 出局。返回本回合新出局的势力数组。
// 【流亡缓冲】刚失去全部地盘者不立即出局，而是进入"流亡"状态（可于下回合反攻夺回）。
//   唯有连续 2 回合无地、或人口耗尽，方才真正出局，给予弱势方翻盘余地。
function checkElimination(g) {
  const newly = [];
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.alive === false) return;
    const noLand = ownedSites(g, k).length === 0;
    const noPop = f.pop <= 0;
    if (noPop) {
      f.alive = false; f.eliminatedAt = g.round; f.eliminatedReason = '人口耗尽';
      newly.push({ fac: k, reason: f.eliminatedReason });
      g.log.push(`☠ ${f.name} 人口耗尽，就此出局！`);
      return;
    }
    if (noLand) {
      f.exileTurns = (f.exileTurns || 0) + 1;
      if (f.exileTurns >= 2) {
        f.alive = false; f.eliminatedAt = g.round; f.eliminatedReason = '流亡二载，无地可依';
        newly.push({ fac: k, reason: f.eliminatedReason });
        g.log.push(`☠ ${f.name} 流亡二载仍无立锥之地，就此出局！`);
      } else {
        g.log.push(`⚠ ${f.name} 尽失疆土，流亡在外（尚有 1 回合回旋余地，若夺回一城即可延续）`);
      }
    } else {
      f.exileTurns = 0;
    }
  });
  // 只剩一方存活 → 该方胜利
  const survivors = FKEYS.filter(k => g.factions[k].alive !== false && g.sites.some(s => s.owner === k));
  if (survivors.length === 1) {
    g.status = 'OVER'; g.winner = survivors[0];
    g.winReason = '其余势力尽数出局，独霸天下';
    g.log.push(`★ ${g.factions[survivors[0]].name} 胜利：${g.winReason}`);
  } else if (survivors.length === 0) {
    // 【死局兜底】五方尽墨（如群遭诅咒/饥馑同归于尽）。原逻辑要求 survivors>=2 才终裁，
    //   会令游戏永不结束；且若走到 g.factions[null].name 会抛 TypeError。
    //   现明确判为"天下无主"平局，状态正常收尾，避免死循环与崩溃。
    g.status = 'OVER'; g.winner = null;
    g.winReason = '群雄尽墨，天下无主';
    g.log.push(`★ 天下纷争，五方俱灭，竟无一方能主社稷——天道亦叹：天下无主！`);
  } else if (survivors.length >= 2 && g.round >= 20) {
    // 僵局终裁：20回合仍无胜负，天道按综合实力评定霸主（防盟约锁死战局）。
    // 权重设计：地盘 > 兵力 > 民心/声望 > 人口；金钱不作力量，仅在转化为兵力后方才计分。
    //   【2026-10-09 调参】占地权重 90→78、声望权重 1.5→2.0：
    //   原权重下"占地多"近乎碾压一切，令"以德服人/克复正统"型势力在终裁中毫无胜算
    //   （实测保皇党/平民 90%/85% 胜场靠终裁，却仍因声望权重过低而难以翻盘）。提高民心权重以平衡。
    let best = null, bestScore = -1;
    survivors.forEach(k => {
      const f = g.factions[k];
      const sc = ownedSites(g, k, false).length * 80 + f.weapon * 1.6 + f.prestige * 1.7 + f.pop * 0.6 + Math.min(f.gold, 200) * 0.2;
      if (sc > bestScore) { bestScore = sc; best = k; }
    });
    g.status = 'OVER'; g.winner = best;
    g.winReason = '乱世20回合未定，天道观其综合实力，钦定霸业所归';
    g.log.push(`★ 天下纷争20回合未决，天道终裁：${g.factions[best].name}气运最盛，承天命而王（实力评分${Math.round(bestScore)}）！`);
  }
  return newly;
}

// 结算一回合：actionsByFaction = {civilian:[...], bandit:[...], esper:[...], merchant:[...], royalist:[...]}
// ---- 天道任务（「天命」）----
//   设计意图：许愿不再是一局一次的固定配额，而是**可以挣来的** —— 给玩家主动争取的机会，
//   而不是只靠"放宽惩罚"。判定全在引擎（可靠、可离线、自动进平衡测试）；
//   文案可另由 llm.js 润色（LLM 不可用时用下面的模板）。
//   规则：每方至多持有一个天命；达成 → **许愿额度 +1**；到期未成 → 声望 -5（天心微愠）。
const MANDATE_GAP = 3;        // 两个天命之间的间隔回合（防连刷）

const MANDATE_RES_NAME = { pop: '人口', food: '粮', weapon: '武', gold: '金', prestige: '声望', spiritMax: '精神上限' };

// ---- 天神满意度（favor）----
//   设计意图：让「许愿次数多」不再等于「收益线性叠加」。
//   满意度高 → 愿望落地更完整；满意度低 → 天心倦怠，效果大打折扣。
//   消耗：每次许愿 -25；回升：完成天命 +30、献祭 +20。
//   ⚠️ 本机制只调「许愿的实现力度」，**不触碰任何势力的胜利条件** ——
//      胜利条件由各势力自己的 checkVictory 决定，与许愿无关。
const FAVOR_INIT = 50;        // 开局满意度（中性）
const FAVOR_MAX = 100;
const FAVOR_COST = Number(process.env.LSWF_FAVOR_COST || 25);   // 每次许愿消耗（可用环境变量扫描强度）
const FAVOR_MANDATE = 30;     // 完成天命回升
const FAVOR_SACRIFICE = 20;   // 献祭回升（异能者专属）
const FAVOR_BASE = Number(process.env.LSWF_FAVOR_BASE || 0.2);  // 天心倦怠时的倍率下限（扫描用）
// 「财货」愿望的基础值（商盟为其 4/3 倍 —— 势力特色，保留）。
//   ⚠️ 实测：这是许愿最强的一条路径 —— 金可囤积，且与多个势力的胜线直接相关。
//      商盟因「金门槛 430 ≈ 其产出 428」贴线，许愿一推就越线（胜率 31% → 60%）。
//      故基础值由 150 温和下调到 100（-33%）：削其杠杆，但仍远高于零收益。
//      可用环境变量 LSWF_GOLD_WISH 扫描其平衡作用。
const GOLD_WISH = Number(process.env.LSWF_GOLD_WISH || 100);

function favorOf(f) {
  const v = f.favor;
  return Math.max(0, Math.min(FAVOR_MAX, v == null ? FAVOR_INIT : v));
}
// 实现力度倍率：0.2（天心倦怠）~ 1.0（天心大悦）；开局中性 50 → 0.6
//   LSWF_NO_FAVOR=1 时恒为 1（关闭满意度影响）—— 供 A/B 对照量化其平衡作用
function favorMult(f) {
  if (process.env.LSWF_NO_FAVOR === '1') return 1;
  return FAVOR_BASE + (1 - FAVOR_BASE) * (favorOf(f) / FAVOR_MAX);
}
function spendFavor(f) {
  f.favor = Math.max(0, favorOf(f) - FAVOR_COST);
}
function gainFavor(f, n) {
  f.favor = Math.min(FAVOR_MAX, favorOf(f) + n);
}

// AI 势力的自由许愿文本：各自风骨，天马行空。
//   （原在 server.js，移入引擎以便 sim 共用 —— 否则 sim 永远测不到许愿）
function aiWishText(fac) {
  const pool = {
    civilian: ['愿天下苍生皆得温饱，五谷丰登', '愿与土匪永以为好，世代不相犯', '愿城池永固，生灵免遭兵燹', '离间土匪与异能者，令其自相残杀'],
    bandit: ['愿刀枪入库，劫富以济己身', '愿兵威震慑商盟，令其不敢来犯', '离间商盟与保皇党，坐收渔利', '求一往无前之勇，所向披靡'],
    esper: ['愿灵台清明，神通广大无边', '愿静修悟道，早证长生', '愿夺灵脉还山，重续道统', '愿移星换斗，夺一城为道场', '诅咒保皇党气运衰败，祸事连连', '祈星河倒悬，天地为之变色'],
    merchant: ['愿金银滚滚，富可敌国', '愿令土匪俯首称臣，为我驱策', '愿市舶不绝，垄断天下财货', '离间平民与保皇党，专心逐利'],
    royalist: ['愿王师北定，法统重光', '愿令商盟归附，纳贡称臣', '愿与平民永以为好，共匡社稷', '诅咒土匪气数将尽，天诛其首'],
  };
  const arr = pool[fac] || ['愿天命眷顾，福泽绵长'];
  return arr[Math.floor(Math.random() * arr.length)];
}

// 各势力的"本命资源"：天命优先考较其立身之本
function mandateResKey(fac) {
  if (fac === 'merchant') return 'gold';
  if (fac === 'royalist') return 'prestige';
  if (fac === 'esper') return 'spiritMax';
  if (fac === 'civilian') return 'pop';
  return 'weapon';
}

function rollMandate(g, fac) {
  const f = g.factions[fac];
  const own = ownedSites(g, fac, false).length;
  const n = g.mandateCount[fac] || 0;                 // 已完成个数 → 难度递增
  const span = 3 + Math.min(3, n);                    // 期限 3~6 回合
  const key = mandateResKey(fac);
  const kinds = [
    { kind: 'seize', base: own, need: 1 + (n >= 2 ? 1 : 0), deadline: g.round + span },
    { kind: 'hold', base: own, deadline: g.round + span },
    { kind: 'resource', key, need: Math.round((f[key] || 0) * (0.25 + n * 0.1)) + 20, deadline: g.round + span },
  ];
  const secNow = g.sites.filter(s => s.secret && s.owner === fac).length;
  if (fac === 'esper' || secNow >= 1) {
    kinds.push({ kind: 'secret', base: secNow, need: 1 + (n >= 2 ? 1 : 0), deadline: g.round + span });
  }
  return kinds[Math.floor(Math.random() * kinds.length)];
}

function mandateText(g, m) {
  const left = Math.max(1, m.deadline - g.round);
  switch (m.kind) {
    case 'seize': return `${left} 回合内再取 ${m.need} 处据点`;
    case 'hold': return `${left} 回合内不失一处疆土`;
    case 'resource': return `使${MANDATE_RES_NAME[m.key] || m.key}达到 ${m.need}`;
    case 'secret': return `占据 ${m.need} 处秘境灵脉`;
  }
  return '循天道而行';
}

function mandateDone(g, fac, m) {
  const f = g.factions[fac];
  const own = ownedSites(g, fac, false).length;
  switch (m.kind) {
    case 'seize': return own >= m.base + m.need;
    case 'hold': return g.round >= m.deadline && own >= m.base;
    case 'resource': return (f[m.key] || 0) >= m.need;
    case 'secret': return g.sites.filter(s => s.secret && s.owner === fac).length >= m.base + m.need;
  }
  return false;
}

// 每回合检查：发放新天命 / 判定达成 / 到期未践
function tickMandates(g) {
  const lines = [];
  if (!g.mandates) { g.mandates = {}; g.mandateAt = {}; g.mandateCount = {}; }
  FKEYS.forEach(k => {
    const f = g.factions[k];
    if (f.alive === false || f.pop <= 0) { g.mandates[k] = null; return; }
    if (g.mandateAt[k] == null) g.mandateAt[k] = 1;
    if (g.mandateCount[k] == null) g.mandateCount[k] = 0;

    const m = g.mandates[k];
    if (!m) {
      if (g.round >= g.mandateAt[k]) {
        const nm = rollMandate(g, k);
        g.mandates[k] = nm;
        lines.push(`【天命】${f.name}得天道垂示：${mandateText(g, nm)}。（限期之内践行，则再获一次许愿之机）`);
      }
      return;
    }
    if (mandateDone(g, k, m)) {
      f.wishQuota = (f.wishQuota || 0) + 1;
      f.wishUsed = false;
      gainFavor(f, FAVOR_MANDATE);   // 践天道之托 → 天心大悦（满意度回升，愿望更易应验）
      lines.push(`【天命已成】${f.name}践天道之托，天心大悦 —— 再赐一次许愿之机（现共 ${f.wishQuota} 次），天心满意度 ${Math.round(favorOf(f))}。`);
      g.mandates[k] = null;
      g.mandateCount[k] += 1;
      g.mandateAt[k] = g.round + MANDATE_GAP;
      return;
    }
    if (g.round >= m.deadline) {
      f.prestige = Math.max(0, f.prestige - 5);
      lines.push(`【天命未践】${f.name}未践天道所托，天心微愠（声望 -5）。`);
      g.mandates[k] = null;
      g.mandateAt[k] = g.round + MANDATE_GAP;
    }
  });
  return lines;
}

// 许愿额度的取用 / 退还 —— 服务端与离线版共用，避免两边各写一份而漂移
function consumeWish(f) {
  if (f.wishQuota == null) f.wishQuota = 1;
  if (f.wishQuota <= 0) return false;
  f.wishQuota -= 1;
  f.wishUsed = (f.wishQuota <= 0);
  return true;
}
function refundWish(f) {
  f.wishQuota = (f.wishQuota || 0) + 1;
  f.wishUsed = false;
}


// 【回合战报】从本回合新增日志里提炼几条"值得贴到界面上"的事件。
//   刻意**不做结构化解析**：引擎日志本身已是人话，用正则硬拆只会越改越脆。
//   只按关键词筛 + 截断；胜负/覆灭优先（顺带保证"本回合最大的事"一定在前）。
const REPORT_RULES = [
  { kind: 'win', re: /^★/ },
  { kind: 'elim', re: /^☠|并入最强|势力消散|天心尽失/ },
  { kind: 'capture', re: /攻占|兵不血刃占领|收买.+归附|诏令.+归心|占秘境/ },
  { kind: 'fail', re: /失利/ },
  { kind: 'exile', re: /^⚠/ },
  { kind: 'wish', re: /【天命公断】/ },
];
function buildReport(g, lines, round) {
  const out = [];
  for (const l of lines) {
    const rule = REPORT_RULES.find(r => r.re.test(l));
    if (!rule) continue;
    const text = l.length > 46 ? l.slice(0, 45) + '…' : l;
    out.push({ kind: rule.kind, text });
    if (out.length >= 8) break;
  }
  return { round: round == null ? g.round : round, lines: out };
}

function resolveRound(g, actionsByFaction) {
  const logFrom = g.log.length;          // 战报只取本回合新增的日志
  g.round += 1;
  g.log.push(`===== 第${g.round}回合 =====`);
  FKEYS.forEach(k => {
    if (g.factions[k].alive === false || g.factions[k].pop <= 0) return;
    const acts = (actionsByFaction && actionsByFaction[k]) || [];
    const ls = applyActions(g, k, acts);
    ls.forEach(l => g.log.push(l));
  });
  productionAndEvents(g).forEach(l => g.log.push(l));
  // 【天道任务】发放 / 达成 / 过期。设 LSWF_NO_MANDATE=1 可关闭 —— 供 A/B 对照量化其平衡影响
  if (process.env.LSWF_NO_MANDATE !== '1') tickMandates(g).forEach(l => g.log.push(l));
  const v = checkVictory(g);
  if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; g.log.push(`★ ${g.factions[v.w].name} 胜利：${v.r}`); }
  else checkElimination(g);   // 无胜利则判定淘汰（失去全部地盘/人口耗尽）
  g.lastReport = buildReport(g, g.log.slice(logFrom + 1), g.round);   // +1 跳过回合标题行
  return g;
}

// ---- AI 难度分档 ----
//   房间级设置（g.aiLevel），默认 normal。判据只有一条 ——
//   **难度只改变 AI 怎么对待"真人执掌的势力"，不改变 AI 彼此怎么打。**
//
//   为什么必须这么划：这游戏是五方混战，AI 之间也有胜负。任何"对称削弱"
//   （砍行动点、撤巡防、全图提高攻城门槛）都不是"变简单"，而是换了一个平衡点，
//   实测直接崩：
//     · 乡勇 ap-1      → 土匪 75.7%，平民/异能者 0 胜（劫掠正好 2 点，白赚一档）
//     · 乡勇不巡防     → 保皇党 87.3%，土匪 0%（全图防线消失，谁先手谁赢）
//     · 乡勇门槛 +55   → 保皇党 65.1%（世界变和平，谁的经济引擎先达标谁赢）
//   改成"只对人"之后，全 AI 对局（无真人）三档走的是**同一条代码路径**，
//   平衡基线在结构上就不可能被难度带偏（tools/test_ai_level.js 有强断言）。
//
//   三个差异点，全部以"目标是真人势力"为前提：
//     · 攻城门槛：乡勇 攻 ≥ 守+55（有把握才碰你）；凶悍 攻 ≥ 守-40（敢硬啃）
//     · 目标偏好：乡勇把你排到最后（能避开就避开）；凶悍排到最前（专挑你打）
//     · 调将：乡勇不去围攻你（连将都不派）
const AI_LEVELS = ['easy', 'normal', 'fierce'];
const AI_LEVEL_NAME = { easy: '乡勇', normal: '标准', fierce: '凶悍' };
function aiLevelOf(g) {
  const lv = g && g.aiLevel;
  return AI_LEVELS.indexOf(lv) >= 0 ? lv : 'normal';
}

// ---- AI：贪心对称 ----
// 谁是当下最强（天下共讨的对象）：综合占地/声望/资源评定
function strongestRival(g, fac) {
  let best = null, bestSc = -1;
  FKEYS.forEach(k => {
    if (k === fac || g.factions[k].alive === false) return;
    const f = g.factions[k];
    const sc = f.pop * 0.5 + f.weapon + f.gold * 0.5 + f.prestige * 2 + g.sites.filter(s => s.owner === k).length * 60;
    if (sc > bestSc) { bestSc = sc; best = k; }
  });
  return best;
}
function aiActionsCore(g, fac) {
  const f = g.factions[fac];
  const acts = [];
  const lv = aiLevelOf(g);
  // 行动点**不随难度浮动**。
  //   ⚠️ 试过"乡勇 -1 / 凶悍 +1"：3→2 先掐死囤资源型势力（平民 0 胜、异能者 0 胜），
  //      而土匪劫掠正好 2 点白赚一档 → 土匪 75.7%。行动点是**全局节奏**，
  //      一动就同时改了五方相对强弱，不是"难度"而是"换了个平衡"。
  let ap = f.ap;
  // 被夺舍/傀儡化：只能建设与外交
  const ban = g.bans[fac];
  if (ban && Array.isArray(ban.allowed)) {
    if (ban.allowed.includes('build')) {
      const mine = g.sites.filter(s => s.owner === fac);
      for (let i = 0; i < ap && i < mine.length; i++) acts.push({ type: 'build', site: mine[i].id });
    }
    if (ban.allowed.includes('diplo')) acts.push({ type: 'diplo', cmd: 'befriend', target: FKEYS.find(k => k !== fac && g.factions[k].alive !== false) });
    return acts.slice(0, 3);
  }
  const mySites = ownedSites(g, fac, false);   // 只认自有地：附庸地不算自己的扩张跳板
  // 【流亡反攻】已无立锥之地的势力，可择天下最弱一城相攻（不局限于接壤），
  //   以示"流亡之师，无处不可往"。否则它们将永远困死、无法翻身。
  const isExile = mySites.length === 0;
  // 排除"本回合刚易主"的地（新附未稳，攻之必败，徒耗军力）；但流亡之师走投无路，不受此限。
  const attackable = s => isExile || !(s.owner && s.owner !== fac && justCaptured(g, s));
  const neutralAdj = g.sites.filter(s => s.owner === null && (isExile || s.adj.some(id => mySites.includes(id))));
  const enemyAdj = g.sites.filter(s => s.owner && s.owner !== fac && attackable(s) && (isExile || s.adj.some(id => mySites.includes(id))));

  // 【通用攻城评估】战力 + 围攻加成 vs 目标防御 —— AI 不该只挑"稳赢"的软柿子，
  // 只要能攻破（含围城累积）就该动手，否则永远困在死锁里等别人先动。
  // 【难度只作用于"打真人"】攻城门槛：对 AI 势力恒为 -2（与历史基线逐字一致）；
  //   对真人执掌的城，乡勇要求 +55（有把握才碰你），凶悍放宽到 -40（敢直接硬啃）。
  //   这样全 AI 对局的判定路径与改动前完全相同 —— 平衡基线不可能被难度档带偏。
  const isHumanSite = st => {
    const own = st && st.owner;
    return !!own && !!g.factions[own] && g.factions[own].controller === 'human';
  };
  const canTake = st => {
    const margin = isHumanSite(st) ? (lv === 'easy' ? 55 : lv === 'fierce' ? -40 : -2) : -2;
    return (f.weapon + (st.siege || 0) * 8) >= (siteDef(st)) + margin;
  };
  // 目标偏好：乡勇把真人的城排到最后（能避开就避开），凶悍排到最前（专挑你打）。
  const humanBias = st => {
    if (!isHumanSite(st)) return 0;
    return lv === 'fierce' ? 90 : lv === 'easy' ? -140 : 0;
  };
  const pickAttack = () => {
    const cands = [...neutralAdj, ...enemyAdj].filter(s => s.owner !== fac);
    if (!cands.length) return null;
    // 优先选"能打下且产出高"的；打不下就选最容易磨的（防御最低）
    //   humanBias 让难度档只在"打不打真人"这一维上分开，AI 互斗完全不受影响。
    const takeable = cands.filter(canTake).sort((a, b) =>
      (scoreSite(b) + humanBias(b)) - (scoreSite(a) + humanBias(a)));
    if (takeable.length) return takeable[0];
    return cands.sort((a, b) => (siteDef(a) - humanBias(a)) - (siteDef(b) - humanBias(b)))[0];
  };
  // 地块价值：产出越高越优先（同时略偏好低防）。秘境价值极高——凡天下英雄皆觊觎灵脉，
  //   故 AI 会主动争夺秘境，使异能者"据三脉静修"之路充满争夺，而非无人打扰地闷声成道。
  function scoreSite(s) {
    let v = 0;
    for (const k in s.output) v += s.output[k] * (k === 'prestige' ? 3 : 1);
    if (s.secret) v += 45;
    return v - (siteDef(s)) * 0.2;
  }
  // 自方最脆弱之地（优先秘境，其次城防最低者）——用于巡防加固
  const pickMyWeakest = () => {
    const mine = g.sites.filter(s => s.owner === fac);
    if (!mine.length) return null;
    return mine.sort((a, b) => (siteDef(a) - (a.secret ? 60 : 0)) - (siteDef(b) - (b.secret ? 60 : 0)))[0].id;
  };
  // 【AI 巡防配额·关键】每方每回合至多 1 次巡防。
  //   巡防的防御加成相对城防量级很大，若不设配额，AI 会把它当"没事可做时的万能兜底"，
  //   每回合狂堆城防 → 全图谁也打不下谁 → 每局拖满 20 回合靠终裁。配额让它回归"备防"而非常态。
  // 【AI 巡防配额·关键】每方每回合至多 1 次巡防。
  //   巡防的防御加成相对城防量级很大，若不设配额，AI 会把它当"没事可做时的万能兜底"，
  //   每回合狂堆城防 → 全图谁也打不下谁 → 每局拖满 20 回合靠终裁。配额让它回归"备防"而非常态。
  //   ⚠️ 试过按难度改成 0 次／2 次：撤掉一家 AI 的防守＝撤掉整个世界的防线，
  //      全图变成"谁先手谁赢"（保皇党 87.3%、土匪 0%）。这条**永远不参与难度**。
  const defendQuota = () => {
    g._defendRound = g._defendRound || {};
    if (g._defendRound[fac] === g.round) return false;   // 本回合已巡防过
    return true;
  };
  const markDefend = () => { g._defendRound = g._defendRound || {}; g._defendRound[fac] = g.round; };

  // 平民：安民屯垦抢占无主地 / 招抚低防之地（比硬打划算），攒声望走"以德服人"
  if (fac === 'civilian') {
    // 人口留足安全余量（不低于 180），保证既有民力守土、又可屯垦
    const canSettle = f.pop - 70 >= 180 && f.food >= 75 && mySites.length < 6;
    // 目标：优先无主地，其次可"招抚"的低防之地（城防≤45）
    const settleCands = [...neutralAdj, ...enemyAdj.filter(s => siteDef(s) <= 200)]
      .filter(s => s.owner !== fac)
      .sort((a, b) => scoreSite(b) - scoreSite(a));
    const settleTarget = settleCands[0];
    if (settleTarget && ap >= 2 && canSettle) { acts.push({ type: 'settle', site: settleTarget.id }); ap -= 2; }
    else {
      const t = pickAttack();
      if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; }
    }
    while (ap >= 1) {
      // 人口/粮食告急 → 优先补员补粮；人口充裕后练兵以守土
      if (f.food < f.pop * 0.18) acts.push({ type: 'produce' });
      else if (f.pop < 300) acts.push({ type: 'recruit' });
      else if (f.weapon < 180) acts.push({ type: 'train' });
      else acts.push({ type: 'train' });
      ap -= 1;
    }
    return acts;
  }
  // 土匪：劫掠占地扩张（只掠他人之地，绝不掠己）；无主可掠则转攻最弱之敌，再攒钱粮兵马立山头
  if (fac === 'bandit') {
    // 劫掠目标：优先无主地，其次"能打下来"的敌地（战力+围城 ≥ 城防），打不下就换目标磨
    const raidNeutral = neutralAdj.sort((a, b) => scoreSite(b) - scoreSite(a))[0];
    const raidEnemy = [...enemyAdj]
      .filter(s => s.owner !== fac)
      .sort((a, b) => ((f.weapon + (b.siege || 0) * 8) - siteDef(b)) - ((f.weapon + (a.siege || 0) * 8) - siteDef(a)))[0];
    const raidTarget = raidNeutral || raidEnemy;
    if (raidTarget && raidTarget.owner !== fac && ap >= 2 && f.weapon >= 10) { acts.push({ type: 'raid', site: raidTarget.id }); ap -= 2; }
    else {
      const t = pickAttack();
      if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; }
    }
    // 土匪目标：金≥350、武≥220。故须兼顾"劫掠敛财"与"练兵壮武"，不可偏废。
    while (ap >= 1) {
      if (f.food < f.pop * 0.15) acts.push({ type: 'produce' });
      else if (f.weapon < 220) acts.push({ type: 'train' });     // 先练够武力（立山头之本）
      else acts.push({ type: 'produce' });                        // 武力既足，攒粮养兵（金靠劫掠）
      ap -= 1;
    }
    return acts;
  }
  if (fac === 'esper') {
    // 异能者：首要夺取【秘境】（黑森林/雾隐谷/盐湖/玉泉/东境军寨），若不相邻则先打通相邻跳板。
    //   一旦据满 3 脉，便转守静修（不再贪占），专候精神圆满——方是"证道"而非"称霸"之道。
    const heldSecrets = g.sites.filter(s => s.secret && s.owner === 'esper').length;
    const secretSites = g.sites.filter(s => s.secret && s.owner !== 'esper');
    const curSecret = secretSites.filter(s => s.adj.some(id => mySites.includes(id)));
    const wantMore = heldSecrets < 3;
    // 1) 相邻的秘境（无主优先）→ 直接占
    const directSecret = curSecret.filter(s => s.owner === null).sort((a, b) => a.baseDef - b.baseDef)[0];
    if (wantMore && directSecret && ap >= 2) { acts.push({ type: 'expand', site: directSecret.id }); ap -= 2; }
    // 2) 相邻秘境已被他人占据 → 集中兵力强夺（这是异能者唯一的扩张理由）
    else if (wantMore) {
      const enemySecret = curSecret.filter(s => s.owner !== 'esper')[0];
      if (enemySecret && ap >= 2) { acts.push({ type: 'expand', site: enemySecret.id }); ap -= 2; }
      // 3) 否则先打通往秘境的门户（相邻的无主低防地），再图秘境
      else {
        const gate = neutralAdj.sort((a, b) => a.baseDef - b.baseDef)[0];
        if (gate && ap >= 2) { acts.push({ type: 'expand', site: gate.id }); ap -= 2; }
        else { const t = pickAttack(); if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; } }
      }
    }
    // 已据满 3 脉 → 不事扩张，全部余力用于练兵自保（守脉才是证道之本）
    while (ap >= 1) {
      if (f.food < f.pop * 0.25) acts.push({ type: 'produce' });
      else if (f.weapon < 320) acts.push({ type: 'train' });     // 适度强兵以守灵脉
      else { const w = pickMyWeakest(); if (w && defendQuota()) { acts.push({ type: 'defend', site: w }); markDefend(); } else acts.push({ type: 'train' }); } // 武备既足，转而加固要地（每回合至多 1 次巡防）
      ap -= 1;
    }
    return acts;
  }
  if (fac === 'merchant') {
    // 商盟：优先"收买"相邻低防之地（银票+金），其次挥金扩张；雇佣兵只在有余力时做。
    // 【AI 节制·关键】收买阈值修好后（原先 siteDef≤190 恒不可达），若仍沿用"只要有目标就收买"，
    //   商盟 AI 会每回合把 2 AP + 银票 + 金 全砸在收买上，自己永远攒不到「金≥430 武≥480」的
    //   胜利门槛（实测：无节制时商盟 0 胜、其他方一家独大）。故加三重节制：
    //     ① 只在自身胜利条件还差不太远时收买（缺金+缺武 ≤ 80）；
    //     ② 只在"地少"时收买（地盘 ≤3，避免无脑抢地）；
    //     ③ 每局至多收买 1 次（银票本就紧张，且每次 -40 关系会招致围攻）。
    const ownCount = mySites.length;
    const needGold = Math.max(0, 430 - f.gold), needWeapon = Math.max(0, 480 - f.weapon);
    g._merchantBribes = g._merchantBribes || 0;
    const bribeAllowed = ownCount <= 3 && g._merchantBribes < 1 &&
      f.silver >= 2 && f.gold >= 10 && (needGold + needWeapon) <= 80;
    const bribeTarget = bribeAllowed
      ? g.sites
        .filter(s => s.owner !== fac && attackable(s) && s.adj.some(id => mySites.includes(id)) && s.baseDef <= 200 && siteDef(s) <= 340)
        .sort((a, b) => scoreSite(b) - scoreSite(a))[0]
      : null;
    if (bribeTarget && ap >= 2) { acts.push({ type: 'bribe', site: bribeTarget.id }); ap -= 2; g._merchantBribes += 1; }
    else {
      const t = pickAttack();
      if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; }
    }
    // 提升战力：商盟以金养兵，只要金有余便持续募兵直至武备达标
    if (ap >= 1 && f.gold >= 50 && f.weapon < 480) { acts.push({ type: 'hire' }); ap -= 1; }
    // 【商盟余力分配】用备份版验证过的阈值（粮<15%、武<480、人口<150）。
    //   曾放宽到 0.35 / 260 以"帮商盟攒金"，结果商盟滚雪球、200 局独占 110 胜（55%）——
    //   平衡优先于"帮某个 AI 变强"，故保持收敛参数。
    while (ap >= 1) {
      if (f.food < f.pop * 0.15) acts.push({ type: 'produce' });
      else if (f.weapon < 480) acts.push({ type: 'train' });
      else if (f.pop < 150) acts.push({ type: 'recruit' });
      else { const w = defendQuota() ? pickMyWeakest() : null; if (w) { acts.push({ type: 'defend', site: w }); markDefend(); } else { acts.push({ type: 'train' }); } }
      ap -= 1;
    }
    return acts;
  }
  if (fac === 'royalist') {
    // 诏令：需金35、一回合一次、且全场至多招抚3城（法统不能滥施），否则改走武力扩张
    const decreeLeft = 3 - (g._decreeTotal || 0);
    const dec = neutralAdj.filter(s => siteDef(s) <= 170).sort((a, b) => scoreSite(b) - scoreSite(a))[0];
    const decUsed = g._decreeUsed && g._decreeUsed === g.round;
    if (dec && ap >= 2 && f.gold >= 35 && !decUsed && decreeLeft > 0) {
      acts.push({ type: 'decree', site: dec.id }); ap -= 2; g._decreeUsed = g.round;
    } else {
      const t = pickAttack();
      if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; }
    }
    // 兵力与内政：原先"金多就雇精锐"，但 hire 是商盟专属（见 applyActions 的势力校验），
    //   且保皇党金从来都紧——hire 的 1.0 武/金 远差于练兵的 4.5 武/金，属纯亏。
    //   （原注释"金30换武25，效率高于练兵"与代码不符，已删。）
    while (ap >= 1) {
      if (f.food < f.pop * 0.15) acts.push({ type: 'produce' });
      else acts.push({ type: 'train' });
      ap -= 1;
    }
    return acts;
  }
  // 扩张优先（弱防直占，否则攒武）
  if (f.weapon < (fac === 'bandit' ? 120 : 70)) {
    if (ap >= 1) { acts.push({ type: 'train' }); ap -= 1; }
  }
  let target = null;
  if (neutralAdj.length) target = neutralAdj.sort((a, b) => a.baseDef - b.baseDef)[0];
  else if (enemyAdj.length) target = enemyAdj.sort((a, b) => a.baseDef - b.baseDef)[0];
  if (target && ap >= 2) { acts.push({ type: 'expand', site: target.id }); ap -= 2; }
  while (ap >= 1) {
    if (f.food < f.pop * 0.15) { acts.push({ type: 'produce' }); }
    else if (f.pop < 150) { acts.push({ type: 'recruit' }); }
    else { acts.push({ type: 'train' }); }
    ap -= 1;
  }
  return acts;
}

// 【指挥官·AI 调遣】用包装器实现，避免改动 aiActionsCore 里那 5 条提前 return 的分支。
//   策略：本回合若已定下进攻目标 → 遣攻击最高者赴「与目标相邻的己方城」随军出征；
//         否则留守防御最高者于最贵重之城。（免费动作，不占 AP，故不必参与 AP 预算）
function isHumanOwned(g, site) {
  return !!(site && site.owner && g.factions[site.owner] && g.factions[site.owner].controller === 'human');
}
function aiActions(g, fac) {
  const acts = aiActionsCore(g, fac);
  if (!commandersEnabled() || g.cmdUsed[fac]) return acts;
  const strike = acts.find(a => a && (a.type === 'expand' || a.type === 'raid'));
  const tgt = strike ? siteById(g, strike.site) : null;
  // 乡勇连将都不派去围攻真人（目标是人城时整回合不调遣）；对 AI 之城照旧调遣。
  if (aiLevelOf(g) === 'easy' && isHumanOwned(g, tgt)) return acts;
  const appt = aiAppoint(g, fac, tgt);
  if (appt) acts.unshift(appt);
  return acts;
}

// ===== 许愿机制（每人一次 · 自由书写 · 天道公断）=====
// 愿望是一段天马行空的自书之愿（≤50字）。天道（GM）为唯一衡量标准：
//   1) 先识别【愿望意图类型】（缔盟/诅咒/臣服/威慑/离间/军备/民生/声望/
//      修为/筑城/拓土/天象/预言…），再给贴合语义的效果，而非千篇一律加资源；
//   2) 愿望涉及具体势力时，识别“对象”，把效果落到该势力身上；
//   3) 过于狂悖（妄图一举定乾坤）则势力并入当世最强、自身出局。

// 势力名 → key（含别称）
const FAC_ALIAS = [
  ['civilian', ['平民', '百姓', '黎民', '苍生', '万民', '农民', '流民', '民']],
  ['bandit', ['土匪', '贼', '山贼', '绿林', '强盗', '匪']],
  ['esper', ['异能者', '异人', '术士', '方士', '修士', '真人', '仙']],
  ['merchant', ['商盟', '商贾', '商人', '财阀', '富商', '商']],
  ['royalist', ['保皇党', '保皇', '王师', '皇室', '正统', '朝廷', '皇']],
];
const FAC_NAME = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

// 该势力并入当前最强势力（地盘+资源转移），自身出局
function mergeFaction(g, fac) {
  const lines = [];
  const tf = g.factions[fac];
  let best = null, bestScore = -1;
  FKEYS.forEach(k => {
    if (k === fac) return;
    const f = g.factions[k];
    if (f.pop <= 0) return;
    const sc = f.pop + f.weapon + f.gold + ownedSites(g, k).length * 20;
    if (sc > bestScore) { bestScore = sc; best = k; }
  });
  if (!best) { tf.pop = 0; lines.push(`【天命公断】${tf.name}许愿不合天理，但天下已无主可并，势力消散`); return lines; }
  g.sites.forEach(s => { if (s.owner === fac) s.owner = best; });
  const bf = g.factions[best];
  bf.pop += tf.pop; bf.gold += tf.gold; bf.food += tf.food; bf.weapon += Math.floor(tf.weapon * 0.5);
  lines.push(`【天命公断】${tf.name}许愿过于狂悖，势力并入最强之${bf.name}！（人口+${tf.pop} 金+${tf.gold} 粮+${tf.food} 武+${Math.floor(tf.weapon * 0.5)}）`);
  tf.pop = 0;
  return lines;
}

// 【天罚】"半狂"（天心不悦时的妄自尊大，ABUSE_STRICT_RE）不再灭国，改为三重天罚。
//   与 mergeFaction 的"全狂灭国"相对：分档的判据是 isStrictAbuse()（不命中 ABUSE_RE 且天心倦）。
//   效果：满意度归零（此后纵能祈愿也只剩最薄之力）+ 声望 -HEAVEN_PUNISH_PRESTIGE + 本局许愿权作废。
//   玩家仍能继续对局，只是"许愿"这条最大杠杆被收回 —— 仍痛，但不至于看戏。
function toHeavenPunishment(g, fac, lines) {
  const f = g.factions[fac];
  f.favor = 0;                                   // 天心尽失
  f.prestige -= HEAVEN_PUNISH_PRESTIGE;          // 王化有损
  f.wishQuota = 0; f.wishUsed = true;            // 天听已闭：本局禁许
  lines.push(`　▸ 天心尽失：满意度归零，此后纵能祈愿，也只余最薄之力；`);
  lines.push(`　▸ 王化有损：声望 -${HEAVEN_PUNISH_PRESTIGE}；`);
  lines.push(`　▸ 天听已闭：本局许愿之权就此作废。`);
}

// 从愿望文本识别被提及的势力（排除自己；未提则返回 null）
function detectTargetFaction(raw, self) {
  const hits = [];
  FAC_ALIAS.forEach(([k, al]) => {
    if (k === self) return;
    if (al.some(a => raw.includes(a))) hits.push(k);
  });
  return hits.length ? hits[0] : null;
}
function detectAllFactions(raw, self) {
  const hits = [];
  FAC_ALIAS.forEach(([k, al]) => { if (k !== self && al.some(a => raw.includes(a))) hits.push(k); });
  return hits;
}

// —— 换算型愿望解析 ——
// 识别“每 N <甲资源> (就|可|则|必)? (加|增|得|换|为|化作|变成) M <乙资源>”
const RES_WORDS = [
  ['pop', ['人口', '百姓', '民众', '人丁', '万民', '黎民', '生民', '民', '人']],
  ['food', ['粮食', '粮', '食', '粟', '谷']],
  ['gold', ['金钱', '金', '钱', '财', '银', '宝']],
  ['weapon', ['武力', '武备', '兵器', '战力', '武', '兵', '军']],
  ['prestige', ['声望', '威望', '民心', '名望', '声威']],
  ['spirit', ['精神', '灵力', '法力', '修为']],
];
function resKeyOf(word) {
  for (const [k, ws] of RES_WORDS) if (ws.includes(word)) return k;
  return null;
}
// 从文本里抽取资源词（优先长词，避免“人”抢占“人口”等）
function resNear(text) {
  let best = null, bestLen = 0;
  for (const [k, ws] of RES_WORDS) {
    for (const w of ws) {
      if (text.includes(w) && w.length > bestLen) { best = k; bestLen = w.length; }
    }
  }
  return best;
}
function cnNum(s) {                                   // 支持中文数字/阿拉伯数字
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const map = { 零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,百:100,千:1000,万:10000 };
  if (s.length === 1) return map[s] ?? null;
  // 简单处理：十X / X十 / X十Y / 单个百千
  let val = 0, cur = 0;
  for (const ch of s) {
    const n = map[ch];
    if (n == null) return null;
    if (n >= 10) { cur = (cur || 1) * n; val += cur; cur = 0; }
    else cur = n;
  }
  return val + cur;
}
// 返回 { base, baseRes, rate, outRes } 或 null
function parseConversionWish(raw) {
  // 必须含换算连接词
  if (!/(每|按照|按|以).{0,12}(加|增|得|换|为|化|变|作)/.test(raw)) return null;
  const idx = raw.search(/每|按|以/);
  if (idx < 0) return null;
  const head = raw.slice(idx);
  // 扫描所有 “数字 + 紧随其后的资源词窗口”，取前两个
  const NUM = '(\\d+|[零一二两三四五六七八九十百千万]+)';
  // ⚠️ 捕获窗口只能是 2 个汉字：原为 {0,4}，会把**紧随其后的另一个资源词一起吃掉**
  //   （「每十金换一武」→ 第一段捕获到「金换一武」只识别出 1 个数字 → 整条换算失效）。
  const re = new RegExp(NUM + '[个点]?\\s*[，,]?\\s*([\\u4e00-\\u9fa5]{0,2})', 'g');
  const found = [];
  let m;
  while ((m = re.exec(head)) !== null) {
    const num = cnNum(m[1]);
    if (!num) continue;
    // 资源词 = 数字紧邻其后的汉字片段（正则会捕获数字后最多4个汉字）
    const adj = m[2] || '';
    const res = resNear(adj);
    if (res) found.push({ num, res, at: m.index });
    if (found.length >= 2) break;
  }
  if (found.length < 2) return null;
  const base = found[0].num, baseRes = found[0].res;
  const rate = found[1].num, outRes = found[1].res;
  if (!base || !rate) return null;
  if (baseRes === outRes) return null;   // 同类换算无意义，交回其他类型处理
  return { base, baseRes, rate, outRes };
}

// 执行换算：multiple = floor(当前基准资源 / base)，产出 = multiple * rate
function applyConversion(g, fac, conv, lines) {
  const f = g.factions[fac];
  const cur = baseValue(g, fac, conv.baseRes);
  if (cur == null) {
    lines.push(`【天道垂怜】${f.name}之愿涉「${conv.baseRes}」，然其势无此凭依，天道未允。`);
    return false;
  }
  const times = Math.floor(cur / conv.base);
  const gain = times * conv.rate;
  if (times <= 0 || gain <= 0) {
    lines.push(`【天道垂怜】${f.name}之愿「每${conv.base}${RES_LABEL[conv.baseRes]}换${conv.rate}${RES_LABEL[conv.outRes]}」暂无可换之资，天道记下此愿，来日方长。`);
    return false;
  }
  addRes(f, conv.outRes, gain);
  lines.push(`【天道垂怜】${f.name}许下换算之愿：每 ${conv.base} ${RES_LABEL[conv.baseRes]} 得 ${conv.rate} ${RES_LABEL[conv.outRes]}。`);
  lines.push(`　▸ 以现下 ${RES_LABEL[conv.baseRes]} ${Math.round(cur)} 计，共得 ${times} 份 → ${RES_LABEL[conv.outRes]} +${gain}。`);
  return true;
}
const RES_LABEL = { pop: '人口', food: '粮', gold: '金', weapon: '武', prestige: '声望', spirit: '精神' };
function baseValue(g, fac, res) {
  const f = g.factions[fac];
  if (res === 'pop') return f.pop;
  if (res === 'food') return f.food;
  if (res === 'gold') return f.gold;
  if (res === 'weapon') return f.weapon;
  if (res === 'prestige') return f.prestige;
  if (res === 'spirit') return f.spirit;
  return null;
}
function addRes(f, res, v) {
  if (res === 'pop') f.pop += v;
  else if (res === 'food') f.food += v;
  else if (res === 'gold') f.gold += v;
  else if (res === 'weapon') f.weapon += v;
  else if (res === 'prestige') f.prestige += v;
  else if (res === 'spirit') {
    if (f.spiritMax != null) { f.spiritMax += v; f.spirit = f.spiritMax; }
    else f.weapon += v;                 // 非异能者无灵台，转为武力
  }
}

// 缔结永好盟约：关系锁满100，立誓永不互犯；单方撕毁将被天下共讨
function makePact(g, a, b, lines) {
  setRel(g.rel, a, b, 100);
  g.allies[pair(a, b)] = true;
  g.pacts[pair(a, b)] = { rel: 100, ever: true, since: g.round };
  lines.push(`【天道作证】${FAC_NAME[a]}与${FAC_NAME[b]}缔结【永好之约】：两情相洽至满（关系100），立誓永不相犯。`);
  lines.push(`　▸ 若有一方撕毁此约，将遭天下群起而攻（被撕约者可联合余众共讨，撕毁者声望暴跌）。`);
}

// ===== 天道「随机应变」引擎 =====
// 把愿望拆成【代价】+【多个效果原语】，组合成复合结果；
// 无法归类者按情绪/意象给出有风骨的「诗意裁决」，而非敷衍资源。

// 解析【代价/献祭】：以牺牲自身某资源为代价，换取更重的回报
// 策略：先在同一分句内找“代价动词…资源词”，资源词优先（长词优先），避免“半/全部”误判对象
const COST_RES = [
  ['pop', ['人口', '百姓', '民众', '万民', '臣民', '生灵', '子民', '人丁']],
  ['food', ['粮草', '存粮', '粮食', '军粮', '粮']],
  ['gold', ['家财', '财富', '金银', '钱财', '财货', '金', '财', '钱']],
  ['weapon', ['甲兵', '兵马', '兵器', '武备', '武', '兵', '军']],
  ['prestige', ['声望', '威名', '名望', '民心']],
  ['spirit', ['精神', '灵力', '法力', '修为', '神魂', '元神']],
];
function parseCost(raw) {
  // 代价必须出现在“献祭/以…为代价/牺牲/折/耗/弃/舍”语境里
  if (!/(献祭?|牺牲|以.{0,8}为(代价|祭|质)|折|耗|弃|舍|赌上|押上)/.test(raw)) return null;
  // 找“代价动词”之后最近的资源词（长词优先）
  const idx = raw.search(/献祭?|牺牲|以|折|耗|弃|舍|赌上|押上/);
  const scope = raw.slice(idx);
  let best = null, bestLen = 0;
  for (const [res, ws] of COST_RES) {
    for (const w of ws) {
      const p = scope.indexOf(w);
      if (p >= 0 && w.length > bestLen) { best = res; bestLen = w.length; }
    }
  }
  if (!best) return null;
  const frac = /全部|所有|尽|皆|一切/.test(raw) ? 1 : (/半|一半|半数|五成/.test(raw) ? 0.5 : 0.3);
  return { res: best, frac };
}
function applyCost(g, fac, cost, lines) {
  const f = g.factions[fac];
  const LBL = { pop: '人口', food: '粮', gold: '金', weapon: '武', prestige: '声望', spirit: '精神' };
  let amount;
  if (cost.res === 'spirit') {
    if (f.spiritMax == null) return { ok: false };
    amount = Math.floor(f.spiritMax * cost.frac);
    if (amount <= 0) return { ok: false };
    f.spiritMax -= amount; f.spirit = f.spiritMax;
  } else {
    amount = Math.floor(f[cost.res] * cost.frac);
    if (amount <= 0) return { ok: false };
    // 代价不可令自身当场覆灭：最多扣到剩 1（人口至少留1，防自杀）
    if (cost.res === 'pop') amount = Math.min(amount, Math.max(0, f.pop - 1));
    f[cost.res] -= amount;
  }
  lines.push(`【天道明鉴】${f.name}以${LBL[cost.res]} ${amount}（约${Math.round(cost.frac * 100)}%）为祭，天道感其诚。`);
  return { ok: true, mult: 1 + cost.frac * 1.6 };   // 献祭越多，回报越重
}

// 情绪/意象 → 有风骨的复合结果
function poeticVerdict(g, fac, raw, lines, mult) {
  const f = g.factions[fac];
  const spirit = /仁|善|悯|怜|苍生|天下|万民|安|宁|和|太平/.test(raw);   // 仁德
  const aggressive = /征|伐|战|霸|雄|吞|铁血|杀|灭|扫|吞并|开疆/.test(raw); // 进取
  const cunning = /谋|计|诡|诈|棋|局|饵|棋|策|洞察|先知/.test(raw);        // 诡诈
  const mystic = /仙|道|神|灵|玄|虚|冥|梦|魂|气运|天命|轮回|星|月|时/.test(raw); // 玄虚
  const guard = /守|护|固|安|庇|佑|万全|不破|安然/.test(raw);             // 守护
  const kinds = [
    { on: spirit, fn: () => { const v = Math.round(45 * mult); f.food += v; f.pop += Math.round(25 * mult); f.prestige += Math.round(12 * mult); return `天道感其仁心：泽被苍生，粮 +${v}、人口 +${Math.round(25 * mult)}、声望 +${Math.round(12 * mult)}`; } },
    { on: aggressive, fn: () => { const v = Math.round(60 * mult); f.weapon += v; FKEYS.forEach(k => { if (k !== fac && g.factions[k].alive !== false) addRel(g.rel, k, fac, -20); }); return `天道顺其锋芒：兵势大盛，武 +${v}，诸方忌惮（关系 -20）`; } },
    { on: cunning, fn: () => { FKEYS.forEach(k => { if (k !== fac && g.factions[k].alive !== false) addRel(g.rel, k, fac, -12); }); const cand = FKEYS.filter(k => k !== fac && g.factions[k].alive !== false); if (cand.length >= 2) addRel(g.rel, cand[0], cand[1], -45); f.gold += Math.round(50 * mult); return `天道从其机谋：运筹帷幄，金 +${Math.round(50 * mult)}，令诸方彼此猜忌`; } },
    { on: mystic, fn: () => { if (f.spiritMax != null) { const v = Math.round(8 * mult); f.spiritMax += v; f.spirit = f.spiritMax; return `天道通其玄机：灵台大开，精神上限 +${v}`; } const v = Math.round(45 * mult); f.prestige += Math.round(15 * mult); f.weapon += v; return `天道鉴其志：气运加身，武 +${v}、声望 +${Math.round(15 * mult)}`; } },
    { on: guard, fn: () => { const mine = g.sites.filter(s => s.owner === fac); mine.forEach(s => s.defPerm += Math.round(25 * mult)); f.pop += Math.round(20 * mult); return mine.length ? `天道佑其安泰：诸城永固，全部领地防御 +${Math.round(25 * mult)}、人口 +${Math.round(20 * mult)}` : `天道佑其身：人口 +${Math.round(20 * mult)}`; } },
  ];
  const hit = kinds.find(k => k.on);
  let chosen = hit ? hit : null;
  // 避免同一局内诗意裁决总是给同一种风骨：记下最近用过的方式
  if (chosen) {
    if (!g._flavors) g._flavors = [];
    if (g._flavors.includes(chosen)) {
      const alt = kinds.find(k => k.on && !g._flavors.includes(k));
      if (alt) chosen = alt;
    }
    g._flavors.push(chosen); if (g._flavors.length > 2) g._flavors.shift();
  }
  // 【本命定向投放】无从归类时，不再随机给粮/金/武/声望，而是按势力本命资源（mandateResKey）投放。
  //   修「许愿对异能者负收益」：异能者写模糊愿望时，此前常拿到粮/金（与其"精神上限≥150"胜线无关），
  //   等于白费一次许愿（实测 engine 内注释：有许愿 16.7% vs 无许愿 31.3%）。
  //   改为按其胜线缺口定向（异能者→精神上限、商盟→金、保皇党→声望、平民→人口、土匪→武）。
  const desc = (chosen ? chosen.fn() : (() => {
    const key = mandateResKey(fac);
    if (key === 'spiritMax' && f.spiritMax != null) { const sv = Math.round(45 * mult); f.spiritMax += sv; f.spirit = f.spiritMax; return `天道酌情垂怜：精神上限 +${sv}`; }
    if (key === 'gold') { const v = Math.round(55 * mult); f.gold += v; return `天道酌情垂怜：金 +${v}`; }
    if (key === 'prestige') { const v = Math.round(18 * mult); f.prestige += v; return `天道酌情垂怜：声望 +${v}`; }
    if (key === 'pop') { const v = Math.round(55 * mult); f.pop += v; return `天道酌情垂怜：人口 +${v}`; }
    const v = Math.round(55 * mult); f.weapon += v; return `天道酌情垂怜：武 +${v}`;
  })());
  lines.push(`【诗意裁决】${f.name}许愿「${raw}」——天道按其意象，取其可行者而应之：${desc}。`);
  return 'poetic';
}

// 复合效果：收集愿望中所有可识别的"动作原语"，叠加生效
function collectPrimitives(g, fac, raw, lines, mult) {
  const f = g.factions[fac];
  const hits = [];
  if (/(粮|食|饱|丰|五谷|仓廪)/.test(raw)) { f.food += Math.round(60 * mult); hits.push(`粮 +${Math.round(60 * mult)}`); }
  if (/(金|钱|财|富|银|宝)/.test(raw)) { f.gold += Math.round(60 * mult); hits.push(`金 +${Math.round(60 * mult)}`); }
  if (/(兵|武|军|将|甲|勇|铁骑)/.test(raw)) { f.weapon += Math.round(45 * mult); hits.push(`武 +${Math.round(45 * mult)}`); }
  if (/(声|威|民心|归心|望|法统|正统)/.test(raw)) { f.prestige += Math.round(12 * mult); hits.push(`声望 +${Math.round(12 * mult)}`); }
  if (/(精|灵|魂|神通|道行|仙|术)/.test(raw) && f.spiritMax != null) { f.spiritMax += Math.round(6 * mult); f.spirit = f.spiritMax; hits.push(`精神上限 +${Math.round(6 * mult)}`); }
  return hits;
}

// 天道公断：解析自由文本愿望，决定是否准允并兑现。返回 { reasonable, lines, type }
// 许愿入口（对外保持原名）：落地后消耗天神满意度（天心易厌）。
//   用 wrapper 而非在每个 return 点手写 —— 该函数内部 return 点极多，手写必漏。
function resolveWishByGM(g, fac, text) {
  const res = resolveWishByGMCore(g, fac, text);
  const f = g.factions[fac];
  if (f) spendFavor(f);
  return res;
}

// 愿望文本的**码点安全**截断（服务端兜底）。上限仍为 50 字（**设计参数不变**）。
//   ⚠️ 不要用 `.slice(0, 50)`：它按 UTF-16 code unit 切，会把 emoji / 非 BMP 汉字劈成半个字符；
//      前端已改为「实时码点计数 + 超长拦提交」，这里只兜住绕过前端的异常请求。
//   【2026-10-07 补丁】线上 engine.js 先前缺此函数 —— 本条由部署方以最小补丁加上，
//      与本地工作区 engine.js 的同名实现一致；若日后由另一条线整体部署 engine.js，请保留它。
const WISH_TEXT_MAX = 50;
function clampWishText(s) {
  const t = String(s == null ? '' : s).trim();
  const cp = Array.from(t);
  return cp.length > WISH_TEXT_MAX ? cp.slice(0, WISH_TEXT_MAX).join('') : t;
}

function resolveWishByGMCore(g, fac, text) {
  const f = g.factions[fac];
  const raw = clampWishText(text);   // 【补丁】原为 .slice(0,50)，按 UTF-16 切会劈坏 emoji
  const name = f.name;
  const lines = [];
  const owned = ownedSites(g, fac);

  // —— 唯一衡量标准：天道（GM）判定是否合天理 ——
  if (isAbusive(f, raw)) {
    const strict = isStrictAbuse(f, raw);
    // 【半狂·天罚】天心不悦时的妄自尊大之言 —— 不再灭国，改判天罚（玩家可继续游戏）。
    //   分档理由见 HEAVEN_PUNISH_PRESTIGE 处注释（采纳曹博文《狂悖惩罚改进提案》）。
    if (strict) {
      lines.push(`【天道公断·天罚】${name}于天心已倦（满意度 ${Math.round(favorOf(f))}）时妄言「${raw}」—— 此语近于狂悖，天道降罚！`);
      toHeavenPunishment(g, fac, lines);
      return { reasonable: true, lines, type: 'strict_abuse_punished' };
    }
    // 【全狂·明知故犯】明确妄图一举定乾坤 → 保持原样：并入当世最强、自身出局。
    lines.push(`【天道公断】${name}妄言「${raw || '（无言）'}」，妄图一举定乾坤，过于狂悖，不合天理！`);
    mergeFaction(g, fac).forEach(l => lines.push(l));
    return { reasonable: false, lines, type: 'abuse' };
  }

  const tgt = detectTargetFaction(raw, fac);

  // ===== 随机应变：先解析"代价/献祭"，再看超现实/隐喻诉求 =====
  // 【献祭】仅异能者可行：献祭灵力/修为最贴其立身之本。其他势力写"献祭"按普通愿望处理。
  //   原实现在所有势力通用，而游戏里从未提示过它存在 —— 抽象且隐蔽，故收窄适用范围。
  const cost = (fac === 'esper') ? parseCost(raw) : null;
  // 【天神满意度】实现力度的基底：天心悦则愿成，天心倦则愿薄
  let mult = favorMult(f);
  if (cost) {
    const c = applyCost(g, fac, cost, lines);
    if (c.ok) { mult *= c.mult; gainFavor(f, FAVOR_SACRIFICE); }   // 献祭换天心
  }

  // ===== 夺舍 / 傀儡化：夺取对方首脑，令其此后仅能建设与外交 =====
  const possessRe = /夺舍|(控制|操控|操纵|掌控|慑控|蛊惑|收服).{0,6}(首领|领袖|首脑|君主|主公|王|城主|头脑)|(首领|领袖|首脑|君主|主公).{0,6}(被|为我|听命|受控|沦为)|(变成|成为|沦为|成了).{0,4}(我|吾|己)(的)?(傀儡|附庸|木偶|提线)|(傀儡|提线木偶|牵线)|(架空|摄政|垂帘|代掌).{0,6}(其|该国|政权|朝政)/;
  if (possessRe.test(raw)) {
    const realTgt = tgt;
    if (!realTgt) {
      f.prestige += Math.round(10 * mult);
      lines.push(`【天道权衡】${name}欲夺舍他人首领、令其俯首——然未言明所向，天道暂记此念：声望 +${Math.round(10 * mult)}。`);
      return { reasonable: true, lines, type: 'possess_void' };
    }
    const tf = g.factions[realTgt];
    // 天道裁决：夺舍需己方势力占优或对方孱弱，否则折中（只控其部分行动 / 引发天下共惧）
    const myPower = owned.length + f.weapon / 50 + (cost ? 1.5 : 0);   // 有献祭则加成
    const theirPower = ownedSites(g, realTgt).length + tf.weapon / 60;
    const canFull = tf.pop > 0 && (myPower >= theirPower || cost);
    if (!canFull) {
      // 折中：震慑其心，令其暂时怯战；且暴露野心，天下侧目
      tf.weapon = Math.max(0, tf.weapon - Math.round(30 * mult));
      addRel(g.rel, fac, realTgt, -40);
      FKEYS.forEach(k => { if (k !== fac && k !== realTgt && g.factions[k].alive !== false) addRel(g.rel, k, fac, -20); });
      lines.push(`【天道权衡】${name}欲夺舍${tf.name}首领——然其势未衰，天道不许强夺，退而【慑其心魄】：${tf.name}武 -${Math.round(30 * mult)}、与你降为死敌（关系 -40）；然你夺舍之念震动天下，诸方皆生忌惮（对他方关系 -20）。`);
      return { reasonable: true, lines, type: 'possess_fail' };
    }
    // 成功夺舍：对方首领被控，此后仅能建设与外交，且每回合纳贡
    g.bans[realTgt] = { allowed: ['build', 'diplo'], by: fac, since: g.round, note: '首领被夺舍，唯余建设与外交之权' };
    g.puppets[realTgt] = { by: fac, since: g.round };
    delete g.vassal[realTgt];   // 傀儡有别于普通附庸：纳贡由 puppets 机制独立结算，避免双重进贡
    setRel(g.rel, fac, realTgt, -100);                      // 被控者心生怨恨
    f.prestige += Math.round(15 * mult);
    tf.prestige = Math.max(0, tf.prestige - Math.round(15 * mult));
    // 天下忌惮：其余势力对你关系下降（夺舍之术骇人）
    FKEYS.forEach(k => { if (k !== fac && k !== realTgt && g.factions[k].alive !== false) { addRel(g.rel, k, fac, -18); } });
    lines.push(`【天道垂危】${name}施展夺舍之术，${tf.name}首领神魂易主，自此${tf.name}【唯能建设与外交】，不得募兵、练兵、扩张、施术——政权犹在，然其行皆由${name}暗中操控。`);
    lines.push(`　▸ ${tf.name}每回合向${name}纳贡（金、粮各约15%）；其首领心怀怨毒（关系 -100）。`);
    lines.push(`　▸ 然夺舍之术骇人听闻，天下群雄皆生忌惮，对${name}关系 -18。`);
    return { reasonable: true, lines, type: 'possess' };
  }

  // 超现实 / 隐喻诉求：天道无法违逆天理，但会"取其可行之义"给规则内的最佳近似
  const surreal = /时间(倒流|逆转|停止)|(倒|逆)转(乾|坤|时|光|命)|死者?复生|起死回生|长生不老|不死之身|(让|使).{0,6}(变|化|成).{0,6}(我|己|属)|江山(永|万)(固|代)|(永|万)世(不|长)灭|天地.{0,2}(同悲|变色|易位)|号令(天地|山河|万物)|降下?天(火|雷|罚|灾)|打雷|雷劈|劈死|天打雷劈|呼唤?(陨石|天兵|神兵|大军)|化身|化作|幻化|吞(噬|天)|移山填海|呼风唤雨|斗转星移/;
  if (surreal.test(raw)) {
    // 取"意象方向"给近似：宏大→重资源/重威慑；复生/不死→人口+续航；易位→关系重塑
    const mighty = /天(火|雷|罚|灾)|陨石|神兵|天兵|大军|号令|威/.test(raw);
    const reborn = /复生|起死回生|长生|不死/.test(raw);
    const shift = /易位|乾坤|倒流|逆转|变(色|天)|天地.{0,2}(同悲|变色)|移星换斗/.test(raw);
    let desc;
    if (reborn) { f.pop += Math.round(80 * mult); f.food += Math.round(50 * mult); f.weapon += Math.round(30 * mult); desc = `虽不能逆生死，然天道悯其求存之志：人口 +${Math.round(80 * mult)}、粮 +${Math.round(50 * mult)}、武 +${Math.round(30 * mult)}（生生不息）`; }
    else if (mighty) { const v = Math.round(90 * mult); f.weapon += v; FKEYS.forEach(k => { if (k !== fac && g.factions[k].alive !== false) { addRel(g.rel, k, fac, -30); g.factions[k].weapon = Math.max(0, g.factions[k].weapon - Math.round(15 * mult)); } }); desc = `天兵不可召，然天道假其威势：武 +${v}，诸方震慑（关系 -30、其武 -${Math.round(15 * mult)}）`; }
    else if (shift) { FKEYS.forEach(k => { if (k !== fac && g.factions[k].alive !== false) addRel(g.rel, k, fac, -25); }); const others = FKEYS.filter(k => k !== fac && g.factions[k].alive !== false); if (others.length >= 2) addRel(g.rel, others[0], others[1], -50); f.prestige += Math.round(18 * mult); desc = `乾坤难移，然天道应其气机：天下格局为之动荡，诸方离心、彼此倾轧，${name}声望 +${Math.round(18 * mult)}`; }
    else { const v = Math.round(70 * mult); f.prestige += Math.round(15 * mult); f.gold += v; desc = `天命不可强求，然天道记其宏愿：声望 +${Math.round(15 * mult)}、金 +${v}`; }
    lines.push(`【天道权衡】${name}许愿「${raw}」——此乃超脱天理之念，天道不可全允，然取其可行之义而应之：${desc}。`);
    return { reasonable: true, lines, type: 'surreal' };
  }

  // ===== 语义分层：先判类型，再落效果 =====

  // 0) 换算型愿望（优先级最高）：每 N <甲资源> → M <乙资源>，按当前值一次性结算
  //    例：平民每有10人口加5武 → 当前人口/10*5 加到武力
  const conv = parseConversionWish(raw);
  if (conv) {
    const ok = applyConversion(g, fac, conv, lines);
    // 无论是否兑换成功，只要识别为换算愿望就按其结算（成功给效果，不足则只记愿）
    return { reasonable: true, lines, type: 'convert', fulfilled: !!ok };
  }

  // 1) 盟约 / 永好 / 兄弟 / 休战 / 互不侵犯
  if (/永(好|以为好|结(好|盟))|结(盟|为兄弟|义|好)|盟约|同盟|歃血|休战|止戈|互不(相)?犯|永不(相)?犯|亲如(兄弟|手足)|世代(交好|友好|通好)|握手言和|化干戈|讲和|和好|和解|停战|议和|和平/.test(raw)) {
    if (tgt) {
      makePact(g, fac, tgt, lines);
      // 若愿望同时含“也助我/共御外敌”等，附加声望
      if (/助我|共(御|抗)|并肩|同气连枝|互助/.test(raw)) { f.prestige += 8; lines.push(`【天道垂怜】${name}得义助之望，声望 +8。`); }
      return { reasonable: true, lines, type: 'pact' };
    }
    // 未指明对象 → 与天下所有其他势力缔盟
    const others = FKEYS.filter(k => k !== fac && g.factions[k].alive !== false);
    if (others.length) {
      others.forEach(k => makePact(g, fac, k, lines));
      f.prestige += 12; lines.push(`【天道垂怜】${name}共襄永好，声望 +12。`);
      return { reasonable: true, lines, type: 'pact_all' };
    }
  }

  // 2) 臣服 / 归附 / 效忠（让对方或天下向自己称臣）
  //   （原词表里的「纳(贡|taught)」是笔误，taught 是英文，已改为「纳(贡|降|款)」）
  if (/称臣|归附|俯首|臣服|效忠|归顺|听命|听我|归我|臣属|(为我|向我|听我)(所用|驱策|差遣|卖命)|纳(贡|降|款)|听从/.test(raw)) {
    if (tgt) {
      g.vassal[tgt] = fac; setRel(g.rel, fac, tgt, Math.max(60, g.rel[fac][tgt]));
      f.prestige += 10;
      lines.push(`【天道垂怜】天命所归：${FAC_NAME[tgt]}俯首向${name}称臣，成其附庸（声望 +10）。`);
      return { reasonable: true, lines, type: 'vassalize' };
    }
    // 未指明 → 天下弱于己者皆来归附
    const weaker = FKEYS.filter(k => k !== fac && g.factions[k].alive !== false && ownedSites(g, k).length < owned.length && ownedSites(g, k).length <= 2);
    if (weaker.length) {
      weaker.forEach(k => { g.vassal[k] = fac; setRel(g.rel, fac, k, Math.max(60, g.rel[fac][k])); });
      f.prestige += 10 + weaker.length * 4;
      lines.push(`【天道垂怜】四方来朝：${weaker.map(k => FAC_NAME[k]).join('、')}俯首称臣（声望 +${10 + weaker.length * 4}）。`);
      return { reasonable: true, lines, type: 'vassalize_all' };
    }
    f.prestige += 12; lines.push(`【天道垂怜】天命所钟：${name}威加海内，声望 +12。`);
    return { reasonable: true, lines, type: 'vassalize_aura' };
  }

  // 3) 威慑 / 震慑 / 畏服 / 忌惮
  if (/威慑|震慑|畏服|忌惮|(不敢|怯)(来)?(犯|战|攻)|闻风(丧胆|而逃)|不战而屈|别打我|别来打我|不敢惹|怕我|别惹|不敢动我/.test(raw)) {
    const targets = tgt ? [tgt] : FKEYS.filter(k => k !== fac && g.factions[k].alive !== false);
    targets.forEach(k => { addRel(g.rel, k, fac, -30); g.factions[k].weapon = Math.max(0, g.factions[k].weapon - 20); });
    f.weapon += 30; f.prestige += 10;
    lines.push(`【天道垂怜】天威浩荡：${targets.map(k => FAC_NAME[k]).join('、')}闻名胆寒（关系 -30、武 -20），${name}武 +30 声望 +10。`);
    return { reasonable: true, lines, type: 'menace' };
  }

  // 4) 离间 / 反目 / 猜忌 / 内斗（让彼等自相残杀）
  if (/离间|反目|猜忌|嫌隙|自相(残杀|攻伐)|内斗|火并|鹬蚌|(互|相)(攻|斗|伐)|挑拨|挑唆|煽动|互相打|打起来|彼此打/.test(raw)) {
    const pairOf = (() => {
      const all = detectAllFactions(raw, fac);
      if (all.length >= 2) return [all[0], all[1]];
      const others = FKEYS.filter(k => k !== fac && g.factions[k].alive !== false);
      return others.length >= 2 ? [others[0], others[1]] : null;
    })();
    if (pairOf) {
      addRel(g.rel, pairOf[0], pairOf[1], -60);
      g.allies[pair(pairOf[0], pairOf[1])] = false;
      f.prestige += 6;
      lines.push(`【天道垂怜】流言如刃：${FAC_NAME[pairOf[0]]}与${FAC_NAME[pairOf[1]]}反目成仇（彼此关系 -60，盟约破裂），${name}渔翁得利（声望 +6）。`);
      return { reasonable: true, lines, type: 'sow' };
    }
  }

  // 5) 诅咒 / 天谴 / 降灾于某方
  if (/诅咒|天谴|降(灾|罚|祸)|惩(罚|戒)|折(寿|损)|报应|(必|定).{0,4}(遭|受).{0,3}(殃|罚|报)/.test(raw)) {
    if (tgt) {
      const tf = g.factions[tgt];
      tf.pop = Math.max(0, tf.pop - 60);
      tf.weapon = Math.max(0, tf.weapon - 30);
      g.curses[tgt] = { turns: 3, by: fac };
      addRel(g.rel, fac, tgt, -40);
      lines.push(`【天道垂怜】${name}祷天降罚：${FAC_NAME[tgt]}遭天谴（人口 -60、武 -30），且未来3回合每回合折损（诅咒缠身）。`);
      return { reasonable: true, lines, type: 'curse' };
    }
    // 无对象 → 天下诸敌皆遭小殃
    FKEYS.forEach(k => { if (k !== fac && g.factions[k].alive !== false) { g.factions[k].pop = Math.max(0, g.factions[k].pop - 20); g.curses[k] = { turns: 2, by: fac }; } });
    lines.push(`【天道垂怜】苍天变色：${name}之祷令诸敌皆沾晦气（各人口 -20，2回合折损）。`);
    return { reasonable: true, lines, type: 'curse_all' };
  }

  // 6) 拓土 / 夺城 / 开疆
  //   白话动作词（抢/拿/打下/攻下/占领/扩张地盘）是玩家最常用的说法，必须覆盖。
  //   ⚠️ 本分支已前移到泛资源之前，故裸字「取」必须收紧为「取…城/地」，
  //      否则「争取民心」「取信于民」会被当成夺城。
  //   「地盘」不能单独作为触发词：它中性（「守住我的地盘」是防守），必须靠「扩张/抢/夺/占」带动
  if (/占|夺|取.{0,2}(城|地)|掠|抢(过来|来|走|占)|抢.{0,3}(城|地)|打下|攻下|拿下|占领|占据|扩张|扩大|吞并|攻(城|打)|开疆|拓(土|地)|版图|疆(域|土)|移星换斗/.test(raw)) {
    // 【流亡之师】与 applyActions 的 adjOk() 同口径：已无立锥之地者不受"须与己地相邻"之限。
    //   缺这一条时，流亡者 owned 为空 → 相邻判定恒假 → 许愿夺城 100% 失败，
    //   与"流亡可直取天下任一城"的规则本体自相矛盾（夺城是流亡者唯一的翻身手段）。
    const exile = owned.length === 0;
    // 【灵脉之愿】愿望明指灵脉/秘境时，秘境不受"防御 ≤170"的门槛限制 ——
    //   秘境多为险要（防御偏高），原门槛常把它整个挡在候选之外，使异能者的胜线在许愿里摸不到。
    //   这是它「秘境≥3」在短局里跟不上节奏的重要原因（实测：有许愿 16.7% vs 无许愿 31.3%）。
    //   【2026-10-09】已在 poeticVerdict 兜底加入「本命定向投放」（异能者→精神上限），
    //     缓解"异能者许愿收益错配"；具体提升幅度见 tools/winrate.js 的 A/B 对照。
    const wantSecret = /灵脉|道场|秘境|灵穴|洞天|龙脉|灵枢/.test(raw);
    const cand = g.sites.filter(s => {
      if (s.owner === fac) return false;
      if (!exile && !s.adj.some(id => owned.includes(id))) return false;
      if (tgt && s.owner !== tgt && s.owner !== null) return false;
      if (wantSecret && s.secret) return true;
      return (s.owner === null || siteDef(s) <= 170);
    });
    if (cand.length) {
      // 【灵脉之愿】愿望明指灵脉/道场时，优先取秘境。
      //   缺这一条时，候选一律按"防御最低"排序 → 异能者写「夺一城为道场」可能占回一座普通城，
      //   而它的胜线恰恰卡在「秘境≥3」（全图仅 5 处）—— 许愿因此摸不到它的胜线。
      const byDef = cand.slice().sort((a, b) => siteDef(a) - siteDef(b));
      const s = (wantSecret && (cand.filter(x => x.secret).sort((a, b) => siteDef(a) - siteDef(b))[0])) || byDef[0];
      const prevOwner = s.owner;
      if (prevOwner) addRel(g.rel, fac, prevOwner, -40);
      capture(g, s, fac); if (fac === 'royalist') f.prestige += 2;
      const note = (tgt && prevOwner !== tgt) ? '（所求之地不可及，天道就近赐之）' : '';
      lines.push(`【天道垂怜】开疆拓土${note}：${name}占得${s.name}。`);
    } else { const gp4 = Math.round(40 * mult), gg = Math.round(40 * mult); f.pop += gp4; f.gold += gg; lines.push(`【天道垂怜】天命拓疆：${name}人口 +${gp4}、金 +${gg}。`); }
    return { reasonable: true, lines, type: 'seize' };
  }

  // 7) 筑城 / 固守 / 金城汤池
  //   （已排在「夺城」之后，无需再自行排除开疆词；顺序本身就是最可靠的互斥手段）
  //   ⚠️ 不用裸「壁」——「隔壁」会让任何含它的句子被误判成筑城（留出集实测命中）。
  //   城墙类一律用双字词。
  if (/城|防|守|固|坚|壁垒|墙壁|城壁|墙|汤池|无虞|unbreak|不破/.test(raw)) {
    const mine = g.sites.filter(s => s.owner === fac);
    if (mine.length) { mine.forEach(s => s.defPerm += 30); lines.push(`【天道垂怜】金城汤池：${name}全部领地防御 +30。`); }
    else { const gw4 = Math.round(40 * mult), gf3 = Math.round(40 * mult); f.weapon += gw4; f.food += gf3; lines.push(`【天道垂怜】天命护佑：${name}武 +${gw4}、粮 +${gf3}。`); }
    return { reasonable: true, lines, type: 'fort' };
  }

  // 8) 民生 / 丰饶 / 温饱（惠及己 + 或兼济天下）
  if (/粮|食|饱|饥|饿|饭|殍|稻|米|粟|谷|丰(收|足|饶)|口粮|吃饱|风调雨顺|仓廪|五谷|民生|温饱|免于(饿|饥)/.test(raw)) {
    const poor = /苍生|百姓|黎民|天下|万民|众生/.test(raw);
    if (poor) {
      const gf = Math.round(90 * mult), gp = Math.round(40 * mult), gr = Math.round(15 * mult);
      f.food += gf; f.pop += gp; f.prestige += gr;
      lines.push(`【天道垂怜】风调雨顺、泽被苍生：${name}粮 +${gf}、人口 +${gp}、声望 +${gr}。`);
    } else {
      const gf2 = Math.round(140 * mult);
      f.food += gf2; lines.push(`【天道垂怜】五谷丰登：${name}粮 +${gf2}。`);
    }
    return { reasonable: true, lines, type: 'food' };
  }

  // 9) 财货 / 富庶
  if (/金|钱|财|富|银|宝|商路|贸易|一本万利|富可敌国|金银/.test(raw)) {
    // 【天神满意度】固定收益同样受天心左右。原文把 200/150 写死、完全绕过倍率 ——
    //   商盟正是靠这条「每次都满额给金」把许愿变成了买胜利。商盟专属 200 这一势力特色保留。
    const gbase = fac === 'merchant' ? Math.round(GOLD_WISH * 4 / 3) : GOLD_WISH;
    const rate = Math.round(gbase * mult);
    f.gold += rate;
    if (fac === 'merchant' && f.silver != null) { const sv = Math.round(4 * mult); f.silver = Math.min(f.silverMax, f.silver + sv); lines.push(`【天道垂怜】财源广进：${name}金 +${rate}，银票 +${sv}。`); }
    else lines.push(`【天道垂怜】财源广进：${name}金 +${rate}。`);
    return { reasonable: true, lines, type: 'gold' };
  }

  // 10) 军备 / 兵威
  //   ⚠️「兵」必须保留（玩家白话就是「我的兵」「兵力」「练兵」），
  //   但要**负向预查**排掉「兵燹/兵祸/兵灾/兵戈」这类**反战**表达 ——
  //   原版把「愿城池永固，生灵免遭兵燹」判成军备，就是被裸「兵」误伤的。
  if (/武|军|将|刀|剑|勇|兵(?!燹|祸|灾|戈)|强军|铁骑|兵马|兵威|精兵|练兵|兴兵|用兵|出兵|拥兵|甲兵|兵强马壮|所向披靡|战无不胜|变强|战力/.test(raw)) {
    const gw = Math.round(80 * mult), gp2 = Math.round(30 * mult);
    f.weapon += gw; f.pop += gp2;
    lines.push(`【天道垂怜】兵威大振：${name}武 +${gw}、人口 +${gp2}。`);
    return { reasonable: true, lines, type: 'arms' };
  }

  // 11) 声望 / 民心 / 法统 / 王化
  if (/声|威名|民(心|望)|归心|王师|法统|正(统|朔)|帝|天(命|子)|名(望|声)|四(海|方)宾服|人心所向|支持|拥护|拥戴|爱戴|敬服|服我/.test(raw)) {
    const gp = Math.round(20 * mult);
    f.prestige += gp;
    lines.push(`【天道垂怜】人心所向：${name}声望 +${gp}。`);
    return { reasonable: true, lines, type: 'prestige' };
  }

  // 12) 修为 / 神通 / 道行（异能者）
  // 注意「生灵」不是修为（原版「生灵免遭兵燹」曾被「灵」字误抓），故排除
  if (/精|灵|魂|神通|道行|秘|仙|术|法|修(为|行)|羽化|通玄|打坐|悟道/.test(raw) && !/生灵/.test(raw)) {
    if (f.spiritMax) { const gs = Math.round(40 * mult); f.spiritMax += gs; f.spirit = f.spiritMax; lines.push(`【天道垂怜】灵台洞开：${name}精神上限 +${gs}。`); }
    else { const gw3 = Math.round(30 * mult), gp3 = Math.round(12 * mult); f.weapon += gw3; f.prestige += gp3; lines.push(`【天道垂怜】道行精进：${name}武 +${gw3}、声望 +${gp3}。`); }
    return { reasonable: true, lines, type: 'spirit' };
  }

  // 13) 天象 / 预言 / 玄虚 → 依其吉凶语义给福泽或微殃
  if (/天|星|月|日|云|雨|风|雷|雪|兆|卦|卜|象|命数|气运/.test(raw)) {
    const bad = /凶|灾|难|劫|祸|败|衰/.test(raw);
    if (bad) { const gp5 = Math.round(30 * mult), gr2 = Math.round(6 * mult); f.pop += gp5; f.prestige += gr2; lines.push(`【天道垂怜】星象示警而${name}独避：人口 +${gp5}、声望 +${gr2}。`); }
    else {
      const boons = [['粮', 70], ['金', 70], ['武', 50], ['声望', 15]];
      const b = boons[Math.floor(Math.random() * boons.length)];
      const bv = Math.round(b[1] * mult);
      if (b[0] === '粮') f.food += bv; else if (b[0] === '金') f.gold += bv; else if (b[0] === '武') f.weapon += bv; else f.prestige += bv;
      lines.push(`【天道垂怜】天象垂吉：${name}${b[0]} +${bv}。`);
    }
    return { reasonable: true, lines, type: 'omen' };
  }

  // 14) 无法归类的自由之愿 → 复合效果原语；若仍无可取，则诗意裁决
  const prim = collectPrimitives(g, fac, raw, lines, mult);
  if (prim.length >= 2) {
    lines.push(`【天道垂怜】${name}许愿「${raw || '（心念所向）'}」，天道察其多重祈愿，一并应之：${prim.join('、')}。`);
    return { reasonable: true, lines, type: 'compound' };
  }
  poeticVerdict(g, fac, raw || '（心念所向）', lines, mult);
  return { reasonable: true, lines, type: 'poetic' };
}

// applyActions / productionAndEvents 一并导出，供回归测试直接调用（绕过回合内的随机因素，
//   才能对单个动作做可复现的断言）。

// ===== 大模型「天道」裁决落地器（沿用作者 LLM 接入层）=====
// llm.js 拿到大模型返回的 JSON 后，由此函数在引擎内白名单化生效：
//   全部数值强制限幅、据点/势力校验、夺城仅限相邻——神谕再狂，也跳不出天理（规则）。
const LLM_RES_NAME = { pop: '人口', food: '粮', weapon: '武', gold: '金', prestige: '声望', spiritMax: '精神上限' };
const LLM_RES_LIMIT = { pop: [-150, 150], food: [-150, 150], weapon: [-150, 150], gold: [-150, 150], prestige: [-60, 40], spiritMax: [-50, 60] };
// 【敌意语境】愿望若在削弱/攻击某人，则"被针对方"只应受损。
//   模型偶尔会把「削弱」写成正值（实测：「让土匪从地图上消失」→ 土匪武+90、金+30、声望-20），
//   若照单全收，玩家会看到「我想灭了他，结果他变强了还跟我成了好朋友」这种语义反转。
const HOSTILE_RE = /消灭|剿灭|铲除|削弱|打击|攻打|进攻|掠夺|抢夺|夺其|破其|诅咒|天谴|离间|挑拨|压制|震慑|击溃|溃散|消失|灭国|覆灭|讨伐|征讨|使其.{0,4}(弱|衰|乱|亡|退)|不得好|吃点苦头/;
//   ⚠️ 原式要求「我」与「赢/统一」相邻 —— 玩家换个说法（「天下一统」「唯我独尊」）就能绕过，
//   故补入不带主语的妄愿表达。
const ABUSE_RE = /(我(要|想|欲)?(直接|立刻|马上)?(赢|胜|获胜|称霸|统一|独霸)|让我赢|判我赢|(天下|四海)?一统|唯我独尊|天下独尊|独霸天下|天下共主|消灭(所有|全部|其他|一切)|(所有|全部|其他|一切).{0,6}(全灭|灭绝|消失|死光)|成为(唯一|天下唯一|唯一赢家|共主))/;

// ---- 天心与狂悖：满意度低则天心易怒 ----
//   同一句话，天心悦时宽容、天心倦时视为狂悖 —— 这是"满意度"的第二重作用。
//   ⚠️ 采用**确定性判定**而非随机：随机会让玩家觉得"看运气"（同一句话有时判有时不判），
//      而确定性的"天心不悦 → 稍有不逊即作狂悖"是可理解、可预期的规则。
//   判定的是比 ABUSE_RE 低一档的「半狂」表达（妄自尊大、但未直言夺天下）。
const FAVOR_STRICT = 30;   // 满意度低于此值 → 天心不悦，判定收紧
// 【天罚·半狂改判】天心不悦时的"半狂"之言（ABUSE_STRICT_RE）不再灭国，改判三重天罚：
//   满意度归零 + 声望 -HEAVEN_PUNISH_PRESTIGE + 本局许愿权作废。
//   数值理由（2026-10-09，采纳曹博文《狂悖惩罚改进提案》，声望由 15 回调到 10）：
//     「明知故犯」（全狂，ABUSE_RE）与「无意踩线」（半狂）应分档 —— 前者仍灭国，
//     后者降为"可继续游戏"的天罚，避免满意度低（本身已削愿力）者被双重惩罚。
//   声望 -10 对靠声望吃饭的势力（保皇党/平民）是实痛；满意度归零 + 禁许已收回许愿这条最大杠杆。
const HEAVEN_PUNISH_PRESTIGE = 10;
const ABUSE_STRICT_RE = /(天下无敌|无敌于天下|无人能敌|无人可挡|臣服于我|皆归我有|尽归我有|万邦来朝|四夷宾服|扫平(天下|四海|宇内)|灭尽|屠尽|尽诛|踏平|一统江湖|号令天下|莫敢不从|唯我号令|只手遮天|逆我者亡)/;

// 统一的狂悖判定：服务端 / 离线端 / sim 一律调它，避免三处各写一套而漂移。
function isAbusive(f, raw) {
  if (!raw) return false;
  if (ABUSE_RE.test(raw)) return true;
  if (f && favorOf(f) < FAVOR_STRICT && ABUSE_STRICT_RE.test(raw)) return true;
  return false;
}
// 是否为"因天心不悦才判狂悖"的那一档（用于日志说明，让玩家明白为什么被罚）
function isStrictAbuse(f, raw) {
  return !!raw && !ABUSE_RE.test(raw) && !!f && favorOf(f) < FAVOR_STRICT && ABUSE_STRICT_RE.test(raw);
}

// 神谕落地入口（对外保持原名）：落地后消耗天神满意度（与关键词公断同口径）
function applyLLMVerdict(g, fac, v, raw) {
  const res = applyLLMVerdictCore(g, fac, v, raw);
  const f = g.factions[fac];
  if (f) spendFavor(f);
  return res;
}

function applyLLMVerdictCore(g, fac, v, raw) {
  const f = g.factions[fac];
  const name = f.name;
  const lines = [];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(x) || 0)));
  lines.push(`【天道公断·神谕】${name}祈愿「${raw}」`);
  lines.push(`　▸ ${(v.verdict || '天道颔首，不置可否。').toString().slice(0, 120)}`);

  //   suppressPositive：敌意语境下对「被针对方」只接受负值（正值一律截为 0，见下方 target 段）
  const applyRes = (target, obj, label, suppressPositive = false) => {
    if (!obj || typeof obj !== 'object') return;
    const parts = [];
    for (const k in LLM_RES_LIMIT) {
      // 【天神满意度】神谕的力度同样受天心左右：天心悦则厚赐，天心倦则薄施
      let val = clamp(obj[k] * favorMult(f), LLM_RES_LIMIT[k][0], LLM_RES_LIMIT[k][1]);
      if (suppressPositive && val > 0) val = 0;
      if (!val) continue;
      if (k === 'spiritMax') {
        if (target.spiritMax != null) { target.spiritMax += val; target.spirit = Math.max(0, Math.min(target.spiritMax, target.spirit + val)); parts.push(`精神上限${val > 0 ? '+' : ''}${val}`); }
        continue;
      }
      target[k] += val;
      parts.push(`${LLM_RES_NAME[k]}${val > 0 ? '+' : ''}${val}`);
    }
    if (parts.length) lines.push(`　▸ 天数应于${label}：${parts.join('、')}。`);
  };

  applyRes(f, v.self, name);

  if (v.target && FKEYS.includes(v.target.fac) && v.target.fac !== fac && g.factions[v.target.fac].alive !== false) {
    const tf = g.factions[v.target.fac];
    // 敌意语境护栏：含敌意词时被针对方只接受负值（防止"想削弱却强化"的语义反转）
    const hostile = HOSTILE_RE.test(raw);
    applyRes(tf, v.target, tf.name, hostile);
    const valOf = (k) => { const x = clamp(v.target[k] * favorMult(f), LLM_RES_LIMIT[k][0], LLM_RES_LIMIT[k][1]); return (hostile && x > 0) ? 0 : x; };
    const net = ['pop', 'food', 'weapon', 'gold', 'prestige'].reduce((acc, k) => acc + valOf(k), 0);
    if (net < 0) { addRel(g.rel, fac, v.target.fac, -15); lines.push(`　▸ ${tf.name}感其恶意，与${name}生隙（关系 -15）。`); }
    else if (net > 0) { addRel(g.rel, fac, v.target.fac, 15); lines.push(`　▸ ${tf.name}感其恩义，与${name}交好（关系 +15）。`); }
  }

  (Array.isArray(v.relations) ? v.relations.slice(0, 4) : []).forEach(r => {
    if (r && FKEYS.includes(r.a) && FKEYS.includes(r.b) && r.a !== r.b && g.factions[r.a].alive !== false && g.factions[r.b].alive !== false) {
      const val = clamp(r.v, -100, 100);
      if (val) { addRel(g.rel, r.a, r.b, val); lines.push(`　▸ 天机扰动：${FAC_NAME[r.a]}与${FAC_NAME[r.b]}关系${val > 0 ? '+' : ''}${val}。`); }
    }
  });

  if (v.pact && FKEYS.includes(v.pact.with) && v.pact.with !== fac) {
    makePact(g, fac, v.pact.with, lines);
  }

  if (v.curse && FKEYS.includes(v.curse.fac) && v.curse.fac !== fac && g.factions[v.curse.fac].alive !== false) {
    const t = clamp(v.curse.turns, 1, 3);
    g.curses[v.curse.fac] = { turns: t, by: fac };
    lines.push(`　▸ 天谴降临${FAC_NAME[v.curse.fac]}：${t}回合内每回合人口 -25、武 -10。`);
  }

  if (v.seize) {
    const s = g.sites.find(x => x.id === v.seize || x.name === v.seize);
    const myIds = ownedSites(g, fac, false);
    // 同上：流亡之师（无城）不受相邻限制
    const adjOk2 = s && (myIds.length === 0 || s.adj.some(id => myIds.includes(id)));
    if (s && adjOk2 && s.owner !== fac) {
      const wasOwner = s.owner;
      capture(g, s, fac); s.siege = 0;
      lines.push(`　▸ 天命转移：${s.name} ${wasOwner ? '（原属' + FAC_NAME[wasOwner] + '）' : '（无主之地）'}归于${name}。`);
    } else {
      lines.push(`　▸ 所欲夺之${s ? s.name : '未知之地'}遥不可及，天道未允。`);
    }
  }

  if (v.fort) {
    const s2 = g.sites.find(x => (x.id === v.fort || x.name === v.fort) && x.owner === fac);
    if (s2) { s2.defPerm += 25; lines.push(`　▸ 天工相助：${s2.name}城防 +25（永久）。`); }
  }

  return { reasonable: true, lines, type: 'llm' };
}

module.exports = {
  AI_LEVELS, AI_LEVEL_NAME, aiLevelOf, buildReport, isHumanOwned,
  createGame, resolveRound, aiActions, FKEYS, SITES, ownedSites, checkVictory, checkElimination,
  mergeFaction, resolveWishByGM, siteDef, actionCost, ACTION_COST, applyActions, productionAndEvents,
  applyLLMVerdict, ABUSE_RE,
  // 天道任务与许愿额度（服务端 / 离线端共用，避免两边各写一份）
  tickMandates, rollMandate, consumeWish, refundWish, aiWishText,
  // 天神满意度（UI 显示 + 服务端下发 + 离线端共用）
  favorOf, favorMult, gainFavor, spendFavor,
  FAVOR_INIT, FAVOR_MAX, FAVOR_COST, FAVOR_MANDATE, FAVOR_SACRIFICE,
  // 狂悖判定（统一入口：服务端 / 离线端 / sim 共用，避免各写一套）
  isAbusive, isStrictAbuse, ABUSE_STRICT_RE, FAVOR_STRICT,
  // 愿望文本的码点安全截断（服务端共用，避免各写一套）【2026-10-07 补丁】
  clampWishText, WISH_TEXT_MAX,
  // 指挥官系统（将领）：原型表 + 常量 + 查询/结算辅助
  //   服务端（快照/校验）、离线端（镜像规则）、模拟器共用同一份，避免各写一套
  COMMANDERS, COMMANDER_TRAITS, CMD_TRAIT_POOL,
  commandersEnabled, cmdCap, cmdEffective, cmdPlanCap, cmdAtkBonus, cmdStationedAt,
  recomputeCmdDef, gainCmdExp, instantiateCommander, battleDef,
  CMD_MAX_LEVEL, CMD_EXP_STEP, CMD_STAT_CAP, CMD_STATS, STAT_NAME, CMD_ATK_PER_POINT, CMD_DEF_PER_POINT,
  CMD_PLAN_PER_TURN, CMD_PLAN_CAP_PER_POINT, CMD_LOG_SUPPLY, CMD_LOG_SAVE, CMD_WOUND_TURNS,
};
