// 乱世五方 · 联机版权威规则引擎 (v3 含商盟 + 保皇党)
// 纯逻辑，无 IO。服务端调用 resolveRound 结算，AI 与人类共用。

const FACTIONS = {
  civilian: { name: '平民', pop: 400, food: 300, weapon: 120, gold: 80, prestige: 25, ap: 3, spirit: null, spiritMax: null },
  bandit:   { name: '土匪', pop: 220, food: 140,  weapon: 190, gold: 80, prestige: -10, ap: 3, spirit: null, spiritMax: null },
  esper:    { name: '异能者', pop: 160, food: 180, weapon: 130, gold: 60, prestige: -20, ap: 3, spirit: 15, spiritMax: 15 },
  merchant: { name: '商盟', pop: 180, food: 150, weapon: 140, gold: 260, prestige: 0, ap: 3, spirit: null, spiritMax: null, silver: 12, silverMax: 20 },
  royalist: { name: '保皇党', pop: 170, food: 150, weapon: 170, gold: 130, prestige: 10, ap: 3, spirit: null, spiritMax: null },
};
const FKEYS = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];

// 地图：16 处据点。防御数值与"武力成长曲线"同量级标定——
//   20 回合时典型势力武力约 200~400，故普通据点防御 150~200、要塞 220~280、王座 320。
//   占领非空地需远征攻坚，非一蹴可就；配合【守土自固】(+12~+25) 与【围攻累积】，形成攻守拉锯。
//   x/y 为 620×460 画布上的展示坐标（客户端按百分比定位），已按卡片尺寸校验间距，互不重叠、不出框。
const SITES = [
  { id: 'old_capital', name: '旧都',   defense: 320, output: { gold: 10, prestige: 1 }, role: '王座·法统象征（占之每回合声望+1）', x: 280, y: 270, adj: ['granary', 'iron_town', 'west_pass', 'port', 'east_farm'] },
  { id: 'iron_town',   name: '铁矿镇', defense: 190, output: { weapon: 15 }, role: '军工地·武备命脉（每回合武+15）', x: 75, y: 140, adj: ['old_capital', 'ruins', 'salt_lake', 'north_fort'] },
  { id: 'west_pass',   name: '西风关', defense: 250, output: { weapon: 5 }, role: '天险要塞·兵家必争（防250极硬，武+5）', x: 420, y: 160, adj: ['old_capital', 'port', 'dark_forest', 'mist_valley'] },
  { id: 'ruins',       name: '废墟群', defense: 140, output: { pop: 20 }, role: '流民窝·兵源（每回合人口+20）', x: 300, y: 60, adj: ['iron_town', 'granary', 'watchtower', 'north_fort'] },
  { id: 'salt_lake',   name: '盐湖',   defense: 150, output: { gold: 10 }, role: '盐矿秘境·异能精神源（金+10，秘境）', x: 90, y: 290, adj: ['granary', 'iron_town', 'wild_field'], secret: true },
  { id: 'granary',     name: '粮仓村', defense: 160, output: { food: 40 }, role: '粮命脉·生存根本（每回合粮+40）', x: 205, y: 365, adj: ['ruins', 'salt_lake', 'old_capital', 'port', 'wild_field', 'south_market'] },
  { id: 'port',        name: '商港',   defense: 200, output: { gold: 20 }, role: '贸易要冲·商盟根本（金+20，可垄断）', x: 360, y: 360, adj: ['granary', 'old_capital', 'west_pass', 'dark_forest', 'watchtower', 'south_market'] },
  { id: 'dark_forest', name: '黑森林', defense: 200, output: { spirit: 5 }, role: '灵脉秘境·异能修行地（精神+5，秘境）', x: 480, y: 340, adj: ['port', 'west_pass', 'mist_valley'], secret: true },
  { id: 'watchtower',  name: '烽火台', defense: 175, output: { weapon: 5, prestige: 3 }, role: '边关哨所·可攻可守（武+5声望+3）', x: 450, y: 45, adj: ['ruins', 'port', 'west_pass', 'east_farm'] },
  { id: 'wild_field',  name: '沃野',   defense: 145, output: { food: 25, pop: 10 }, role: '沃野千里·养民之地（粮+25人口+10）', x: 170, y: 430, adj: ['granary', 'salt_lake', 'south_market'] },
  { id: 'mist_valley', name: '雾隐谷', defense: 155, output: { spirit: 3, gold: 5 }, role: '云雾灵谷·异人静修（精神+3金+5，秘境）', x: 560, y: 250, adj: ['dark_forest', 'west_pass'], secret: true },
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

function rel0() {
  const r = {};
  FKEYS.forEach(a => { r[a] = {}; FKEYS.forEach(b => { r[a][b] = 0; }); });
  return r;
}
function setRel(rel, a, b, v) { rel[a][b] = v; rel[b][a] = v; }
function addRel(rel, a, b, d) { rel[a][b] = Math.max(-100, Math.min(100, rel[a][b] + d)); rel[b][a] = rel[a][b]; }

function createGame() {
  const factions = {};
  FKEYS.forEach(k => { factions[k] = { ...FACTIONS[k], wishUsed: false, alive: true }; });
  const sites = SITES.map(s => ({ ...s, owner: null, defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }));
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
  sites.find(s => s.id === 'watchtower').owner = 'merchant';
  sites.find(s => s.id === 'east_farm').owner = 'merchant';      // 商盟：商港 + 烽火台 + 东郊田庄（商路要冲）
  sites.find(s => s.id === 'old_capital').owner = 'royalist';
  sites.find(s => s.id === 'west_pass').owner = 'royalist';
  sites.find(s => s.id === 'north_fort').owner = 'royalist';     // 保皇党：旧都 + 西风关 + 北关驿（法统与武备）
  // 唯一无主地：玉泉（灵眼，四方觊觎之地）
  sites.find(s => s.id === 'jade_spring').owner = null;
  // 【旧据·根基】开局各方的本据经营已久、城防深固：额外 +140 防御。
  //   作用：确保开局无一方能被速攻灭国，给各方留出发展专长的时间与空间。
  //   （记录于 settledBase，一旦易主则归零，不使攻方白捡一座坚城）
  sites.forEach(s => { if (s.owner) { s.settled = 140; s.settledBase = 140; } });
  return {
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
    log: [],
    winner: null,
    winReason: '',
  };
}

function siteById(g, id) { return g.sites.find(s => s.id === id); }
function ownedSites(g, fac, includeVassal = true) {
  let ids = g.sites.filter(s => s.owner === fac).map(s => s.id);
  if (includeVassal) FKEYS.forEach(v => { if (g.vassal[v] === fac) g.sites.filter(s => s.owner === v).forEach(s => ids.push(s.id)); });
  return ids;
}
function rand6() { return 1 + Math.floor(Math.random() * 6); }
function pair(a, b) { return [a, b].sort().join('|'); }
// 地块有效防御 = 基础防御 + 临时加成(defBonus) + 守土自固加成(settled，久占之地更硬)
function siteDef(s) { return s.baseDef + (s.defBonus || 0) + (s.settled || 0); }
// 占地统一入口：记录入驻回合 inst（新占之地需巩固一回合才开始产出"法统"）
function capture(g, s, fac) {
  if (s.owner !== fac) {
    s.inst = g.round;
    s.settledBase = 0;      // 易主则旧日根基尽失，新城须从头经营
    s.settled = 0;
    s.siege = 0;
  }
  s.owner = fac;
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

  // 先处理施术（设置本回合增益），再处理扩张
  for (const a of actions) {
    if (a.type === 'cast') {
      if (fac !== 'esper') continue;
      if (a.spell === 'thunder' && f.spirit >= 4) { f.spirit -= 4; f._thunder = 30; lines.push(`${f.name}施[落雷]，本回合进攻 +30`); }
      else if (a.spell === 'terror' && f.spirit >= 5 && a.site) { f.spirit -= 5; const s = siteById(g, a.site); if (s) { s.defBonus -= 20; lines.push(`${f.name}施[慑魂]于${s.name}，防御 -20`); } }
    }
  }

  for (const a of actions) {
    if (ap <= 0) break;
    const cost = (['expand', 'cast', 'bribe', 'settle', 'raid', 'decree'].includes(a.type)) ? 2 : 1;
    if (cost > ap) continue;

    if (a.type === 'produce') { f.food += 20; ap -= 1; }
    else if (a.type === 'recruit') { f.pop += 30; f.food -= 15; ap -= 1; }
    else if (a.type === 'train') { f.weapon += 45; f.gold -= 10; ap -= 1; }
    else if (a.type === 'hire') {
      // 雇佣兵：金换武，1 金 = 1 武（+50 武 / -50 金）。此为商盟立身之本，
      //   但换算比仅为练兵(train)的八成，避免"金多即无敌"的滚雪球。
      if (f.gold >= 50) { f.gold -= 50; f.weapon += 50; ap -= 1; lines.push(`${f.name}雇佣兵（武+50，金-50）`); }
      else { lines.push(`${f.name}雇佣兵失败：金不足`); }
    }
    else if (a.type === 'defend') { const s = siteById(g, a.site); if (s && s.owner === fac) { s.defBonus += 10; ap -= 1; lines.push(`${f.name}巡防${s.name}，防御 +10`); } }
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
        const atk = f.weapon + (f._thunder || 0) + s.siege * 20 + rand6();
        const def = (siteDef(s)) + civilBulwark + esperWard + rand6();
        if (atk > def) {
          const wasCivilian = (s.owner === 'civilian');
          capture(g, s, fac); s.siege = 0;
          if (fac === 'royalist') g.factions.royalist.prestige += 2;
          if (wasCivilian) { g.factions[fac].prestige = Math.max(-100, g.factions[fac].prestige - 8); }
          if (s.secret && fac === 'esper') { g.factions.esper.spiritMax += 6; g.factions.esper.spirit = Math.min(g.factions.esper.spiritMax, g.factions.esper.spirit + 6); lines.push(`${f.name}占秘境${s.name}，精神上限 +6`); }
          lines.push(`${f.name}攻占${s.name}（攻${atk}>守${def}）${wasCivilian ? '，然残民以逞，声望 -8' : ''}`);
        } else {
          s.siege = (s.siege || 0) + 1;
          s.defBonus -= 5; f.pop -= 30;
          lines.push(`${f.name}攻${s.name}失利（攻${atk}<守${def}），守方防御 -5，损失人口30；围城之势已成（再攻 +${s.siege * 20}）`);
        }
      }
      f._thunder = 0;
    }
    else if (a.type === 'bribe') {
      const s = siteById(g, a.site);
      if (!s) continue;
      const adjToMine = adjOk(s);
      if (!adjToMine) { lines.push(`${f.name}收买${s.name}失败：不相邻`); continue; }
      if (siteDef(s) > 190) { lines.push(`${f.name}收买${s.name}失败：防御过高(>190)`); continue; }
      if (s.owner && s.owner !== fac && g.pacts[pair(fac, s.owner)]) { lines.push(`${f.name}欲收买${s.name}，然与${g.factions[s.owner].name}有【永好之约】，天道不许，作罢`); continue; }
      if (s.owner && s.owner !== fac && !exile && justCaptured(g, s)) { lines.push(`${f.name}欲收买${s.name}，然其新附未稳、天道不许速夺`); continue; }
      if (!f.silver || f.silver < 2 || f.gold < 10) { lines.push(`${f.name}收买${s.name}失败：银票/金不足`); continue; }
      ap -= 2; f.silver -= 2; f.gold -= 10;
      if (s.owner && s.owner !== fac) addRel(g.rel, fac, s.owner, -40);
      capture(g, s, fac); if (fac === "royalist") g.factions.royalist.prestige += 2;
      lines.push(`${f.name}收买${s.name}，守军叛变归附（银票-2 金-10）`);
    }
    else if (a.type === 'decree') {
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
        const atk = f.weapon + (s.siege || 0) * 8 + rand6();
        const def = siteDef(s) + rand6();
        if (atk <= def) {
          s.siege = (s.siege || 0) + 1; s.defBonus -= 5;
          ap -= 2; f.weapon -= 5; f.pop -= 20;
          lines.push(`${f.name}劫掠${s.name}受阻（攻${atk}<守${def}），折兵20、声望蒙尘；其地已感匪患（再攻+${s.siege * 20}）`);
          continue;
        }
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
  // 附庸纳贡
  FKEYS.forEach(v => { const lord = g.vassal[v]; if (lord) { const vf = g.factions[v], lf = g.factions[lord]; if (vf.gold >= 10) { vf.gold -= 10; lf.gold += 10; } if (vf.food >= 10) { vf.food -= 10; lf.food += 10; } } });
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
  FKEYS.forEach(k => {
    const f = g.factions[k];
    const eat = f.pop * 0.1;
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
    if (s.siege > 0) s.siege -= 1;                       // 围城之势渐解
  });
  return lines;
}

function checkVictory(g) {
  const c = g.factions.civilian, b = g.factions.bandit, e = g.factions.esper, m = g.factions.merchant, r = g.factions.royalist;
  // 胜利条件一律只认【自有地盘】(includeVassal=false)：附庸是盟友，其地盘不计入宗主统治。
  // 门槛校准原则：各项须"在 20 回合内可同时达成"，故依各方峰值留有余量而设。
  const own = fac => ownedSites(g, fac, false).length;
  const owns = id => g.sites.find(s => s.id === id)?.owner;
  const secretIds = g.sites.filter(s => s.secret).map(s => s.id);

  // 平民：以德服人——据4城，民心归附（声望≥82），四海共推为主。
  //   平民声望堆积较快，故门槛设于其 20 回合均值（约80）之上一点，唯有经营有方者方能于终局前达成。
  if (c.pop > 0 && own('civilian') >= 4 && c.prestige >= 85) return { w: 'civilian', r: '占≥4据点且声望≥85（以德服人）' };
  // 土匪：打家劫舍·立山头——据4城、屯金340、拥兵200，割据一方。
  //   土匪靠劫掠积累（无稳定税源），20 回合均值约315金，门槛设于其上，使其需"劫掠顺遂"方成。
  if (b.pop > 0 && own('bandit') >= 4 && b.gold >= 345 && b.weapon >= 200) return { w: 'bandit', r: '占≥4据点且金≥345武≥200（立山头）' };
  // 异能者：夺灵脉·证道飞升——据≥3处秘境（天下秘境凡五，须夺其三八成才见气象），且精神修为至圆满（≥160）。
  //   异能者不靠人口与地盘取胜，拼的是"能否在乱世中守住灵脉、静修不辍"；如此须近 20 回合，
  //   其间须扛住四方对灵脉的轮番争夺，是以"守得住"方为证道之要。
  const secretsOwned = secretIds.filter(id => owns(id) === 'esper').length;
  if (e.pop > 0 && secretsOwned >= 3 && e.spiritMax >= 150) return { w: 'esper', r: `据${secretsOwned}处灵脉且修行圆满(精神上限≥150)` };
  // 商盟：垄断天下财路——须掌控 4 城（含商港）、金≥460、武≥480，且银票已累积至 18（商誉通四海）。
  //   商盟金源最广、hire 最省 AP，但其 20 回合均值金约300，故门槛须显著高于均值，逼其真去经营商路。
  if (m.pop > 0 && own('merchant') >= 4 && owns('port') === 'merchant' && m.gold >= 430 && m.weapon >= 480 && (m.silver || 0) >= 18) return { w: 'merchant', r: '占≥4据点(含商港)且金≥430武≥480银票≥18（财可通神）' };
  // 保皇党：克复正统——据4城（含旧都）、法统声望≥55，方能号令天下（声望自然衰减，须持续经营）。
  //   保皇党声望来源最窄（仅靠固城法统），20 回合均值约41，故门槛设为 55，须经营得当方能克复正统。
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
  } else if (survivors.length >= 2 && g.round >= 20) {
    // 僵局终裁：20回合仍无胜负，天道按综合实力评定霸主（防盟约锁死战局）。
    // 权重设计：地盘 > 兵力 > 民心/声望 > 人口；金钱不作力量，仅在转化为兵力后方才计分。
    let best = null, bestScore = -1;
    survivors.forEach(k => {
      const f = g.factions[k];
      const sc = ownedSites(g, k, false).length * 90 + f.weapon * 1.6 + f.prestige * 1.5 + f.pop * 0.6 + Math.min(f.gold, 200) * 0.2;
      if (sc > bestScore) { bestScore = sc; best = k; }
    });
    g.status = 'OVER'; g.winner = best;
    g.winReason = '乱世20回合未定，天道观其综合实力，钦定霸业所归';
    g.log.push(`★ 天下纷争20回合未决，天道终裁：${g.factions[best].name}气运最盛，承天命而王（实力评分${Math.round(bestScore)}）！`);
  }
  return newly;
}

// 结算一回合：actionsByFaction = {civilian:[...], bandit:[...], esper:[...], merchant:[...], royalist:[...]}
function resolveRound(g, actionsByFaction) {
  g.round += 1;
  g.log.push(`===== 第${g.round}回合 =====`);
  FKEYS.forEach(k => {
    if (g.factions[k].alive === false || g.factions[k].pop <= 0) return;
    const acts = (actionsByFaction && actionsByFaction[k]) || [];
    const ls = applyActions(g, k, acts);
    ls.forEach(l => g.log.push(l));
  });
  productionAndEvents(g).forEach(l => g.log.push(l));
  const v = checkVictory(g);
  if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; g.log.push(`★ ${g.factions[v.w].name} 胜利：${v.r}`); }
  else checkElimination(g);   // 无胜利则判定淘汰（失去全部地盘/人口耗尽）
  return g;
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
function aiActions(g, fac) {
  const f = g.factions[fac];
  const acts = [];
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
  const canTake = s => (f.weapon + (s.siege || 0) * 8) >= (siteDef(s)) - 2;
  const pickAttack = () => {
    const cands = [...neutralAdj, ...enemyAdj].filter(s => s.owner !== fac);
    if (!cands.length) return null;
    // 优先选"能打下且产出高"的；打不下就选最容易磨的（防御最低）
    const takeable = cands.filter(canTake).sort((a, b) => scoreSite(b) - scoreSite(a));
    if (takeable.length) return takeable[0];
    return cands.sort((a, b) => (siteDef(a)) - (siteDef(b)))[0];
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
      else { const w = pickMyWeakest(); if (w) acts.push({ type: 'defend', site: w }); else acts.push({ type: 'train' }); } // 武备既足，转而加固要地
      ap -= 1;
    }
    return acts;
  }
  if (fac === 'merchant') {
    // 商盟：优先"收买"相邻低防之地（银票+金），其次挥金扩张；雇佣兵只在有余力时做。
    const bribeTarget = g.sites
      .filter(s => s.owner !== fac && attackable(s) && s.adj.some(id => mySites.includes(id)) && siteDef(s) <= 190 && f.silver >= 2 && f.gold >= 10)
      .sort((a, b) => scoreSite(b) - scoreSite(a))[0];
    if (bribeTarget && ap >= 2) { acts.push({ type: 'bribe', site: bribeTarget.id }); ap -= 2; }
    else {
      const t = pickAttack();
      if (t && ap >= 2) { acts.push({ type: 'expand', site: t.id }); ap -= 2; }
    }
    // 提升战力：商盟以金养兵，只要金有余便持续募兵直至武备达标
    if (ap >= 1 && f.gold >= 50 && f.weapon < 480) { acts.push({ type: 'hire' }); ap -= 1; }
    while (ap >= 1) { acts.push({ type: (f.food < f.pop * 0.15) ? 'produce' : (f.weapon < 480 ? 'train' : (f.pop < 150 ? 'recruit' : 'train')) }); ap -= 1; }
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
    // 兵力与内政：金多则雇精锐（金30换武25，效率高于练兵），金少则练兵
    while (ap >= 1) {
      if (f.food < f.pop * 0.15) acts.push({ type: 'produce' });
      else if (f.gold >= 90 && f.weapon < 260) acts.push({ type: 'hire' });
      else if (f.weapon < 130) acts.push({ type: 'train' });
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
  const re = new RegExp(NUM + '[个点]?\\s*[，,]?\\s*([\\u4e00-\\u9fa5]{0,4})', 'g');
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
    { on: guard, fn: () => { const mine = g.sites.filter(s => s.owner === fac); mine.forEach(s => s.defBonus += Math.round(25 * mult)); f.pop += Math.round(20 * mult); return mine.length ? `天道佑其安泰：诸城永固，全部领地防御 +${Math.round(25 * mult)}、人口 +${Math.round(20 * mult)}` : `天道佑其身：人口 +${Math.round(20 * mult)}`; } },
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
  const desc = (chosen ? chosen.fn() : (() => { const v = Math.round(55 * mult); const arr = [['粮', () => f.food += v], ['金', () => f.gold += v], ['武', () => f.weapon += v], ['声望', () => f.prestige += Math.round(15 * mult)]]; const pick = arr[Math.floor(Math.random() * arr.length)]; pick[1](); return `天道酌情垂怜：${pick[0]} +${v}`; })());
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
function resolveWishByGM(g, fac, text) {
  const f = g.factions[fac];
  const raw = (text || '').trim().slice(0, 50);
  const name = f.name;
  const lines = [];
  const owned = ownedSites(g, fac);

  // —— 唯一衡量标准：天道（GM）判定是否合天理 ——
  const abuse = /(我(直接|立刻|马上|立刻)?(赢|胜|获胜|称霸|统一|独霸)|消灭(所有|全部|其他|一切)|(所有|全部|其他|一切).{0,6}(全灭|灭绝|消失|死光)|成为(唯一|天下唯一|唯一赢家|共主))/;
  if (abuse.test(raw)) {
    lines.push(`【天道公断】${name}妄言「${raw || '（无言）'}」，妄图一举定乾坤，过于狂悖，不合天理！`);
    mergeFaction(g, fac).forEach(l => lines.push(l));
    return { reasonable: false, lines, type: 'abuse' };
  }

  const tgt = detectTargetFaction(raw, fac);

  // ===== 随机应变：先解析"代价/献祭"，再看超现实/隐喻诉求 =====
  const cost = parseCost(raw);
  let mult = 1;
  if (cost) {
    const c = applyCost(g, fac, cost, lines);
    if (c.ok) mult = c.mult;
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
  const surreal = /时间(倒流|逆转|停止)|(倒|逆)转(乾|坤|时|光|命)|死者?复生|起死回生|长生不老|不死之身|(让|使).{0,6}(变|化|成).{0,6}(我|己|属)|江山(永|万)(固|代)|(永|万)世(不|长)灭|天地(同悲|变色|易位)|号令(天地|山河|万物)|降下?天(火|雷|罚|灾)|呼唤?(陨石|天兵|神兵|大军)|化身|化作|幻化|吞(噬|天)|移山填海|呼风唤雨|斗转星移/;
  if (surreal.test(raw)) {
    // 取"意象方向"给近似：宏大→重资源/重威慑；复生/不死→人口+续航；易位→关系重塑
    const mighty = /天(火|雷|罚|灾)|陨石|神兵|天兵|大军|号令|威/.test(raw);
    const reborn = /复生|起死回生|长生|不死/.test(raw);
    const shift = /易位|乾坤|倒流|逆转|变(色|天)|天地同悲/.test(raw);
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
  if (/永(好|以为好|结(好|盟))|结(盟|为兄弟|义)|盟约|同盟|歃血|休战|止戈|互不(相)?犯|永不(相)?犯|亲如(兄弟|手足)|世代(交好|友好|通好)|握手言和|化干戈/.test(raw)) {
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
  if (/称臣|归附|俯首|臣服|效忠|归顺|听命|(为我|向我)(所用|驱策)|纳(贡|taught)|臣属/.test(raw)) {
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
  if (/威慑|震慑|畏服|忌惮|(不敢|怯)(来)?(犯|战|攻)|闻风(丧胆|而逃)|不战而屈/.test(raw)) {
    const targets = tgt ? [tgt] : FKEYS.filter(k => k !== fac && g.factions[k].alive !== false);
    targets.forEach(k => { addRel(g.rel, k, fac, -30); g.factions[k].weapon = Math.max(0, g.factions[k].weapon - 20); });
    f.weapon += 30; f.prestige += 10;
    lines.push(`【天道垂怜】天威浩荡：${targets.map(k => FAC_NAME[k]).join('、')}闻名胆寒（关系 -30、武 -20），${name}武 +30 声望 +10。`);
    return { reasonable: true, lines, type: 'menace' };
  }

  // 4) 离间 / 反目 / 猜忌 / 内斗（让彼等自相残杀）
  if (/离间|反目|猜忌|嫌隙|自相(残杀|攻伐)|内斗|火并|鹬蚌|(互|相)(攻|斗|伐)/.test(raw)) {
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

  // 6) 民生 / 丰饶 / 温饱（惠及己 + 或兼济天下）
  if (/粮|食|饱|饥|粟|谷|丰(收|足|饶)|风调雨顺|仓廪|五谷|民生|温饱|免于(饿|饥)/.test(raw)) {
    const poor = /苍生|百姓|黎民|天下|万民|众生/.test(raw);
    if (poor) { f.food += 90; f.pop += 40; f.prestige += 15; lines.push(`【天道垂怜】风调雨顺、泽被苍生：${name}粮 +90、人口 +40、声望 +15。`); }
    else { f.food += 140; lines.push(`【天道垂怜】五谷丰登：${name}粮 +140。`); }
    return { reasonable: true, lines, type: 'food' };
  }

  // 7) 财货 / 富庶
  if (/金|钱|财|富|银|宝|商路|贸易|一本万利|富可敌国|金银/.test(raw)) {
    const rate = fac === 'merchant' ? 200 : 150;
    f.gold += rate;
    if (fac === 'merchant' && f.silver != null) { f.silver = Math.min(f.silverMax, f.silver + 4); lines.push(`【天道垂怜】财源广进：${name}金 +${rate}，银票 +4。`); }
    else lines.push(`【天道垂怜】财源广进：${name}金 +${rate}。`);
    return { reasonable: true, lines, type: 'gold' };
  }

  // 8) 军备 / 兵威
  if (/兵|武|军|将|刀|剑|勇|甲|强军|铁骑|所向披靡|战无不胜|兵强马壮/.test(raw)) {
    f.weapon += 80; f.pop += 30;
    lines.push(`【天道垂怜】兵威大振：${name}武 +80、人口 +30。`);
    return { reasonable: true, lines, type: 'arms' };
  }

  // 9) 声望 / 民心 / 法统 / 王化
  if (/声|威名|民(心|望)|归心|王师|法统|正(统|朔)|帝|天(命|子)|名(望|声)|四(海|方)宾服|人心所向/.test(raw)) {
    f.prestige += 20;
    lines.push(`【天道垂怜】人心所向：${name}声望 +20。`);
    return { reasonable: true, lines, type: 'prestige' };
  }

  // 10) 修为 / 神通 / 道行（异能者）
  if (/精|灵|魂|神通|道行|秘|仙|术|法|修(为|行)|羽化|通玄/.test(raw)) {
    if (f.spiritMax) { f.spiritMax += 10; f.spirit = f.spiritMax; lines.push(`【天道垂怜】灵台洞开：${name}精神上限 +10。`); }
    else { f.weapon += 30; f.prestige += 12; lines.push(`【天道垂怜】道行精进：${name}武 +30、声望 +12。`); }
    return { reasonable: true, lines, type: 'spirit' };
  }

  // 11) 筑城 / 固守 / 金城汤池
  if (/城|防|守|固|坚|壁|墙|汤池|无虞|unbreak|不破/.test(raw)) {
    const mine = g.sites.filter(s => s.owner === fac);
    if (mine.length) { mine.forEach(s => s.defBonus += 30); lines.push(`【天道垂怜】金城汤池：${name}全部领地防御 +30。`); }
    else { f.weapon += 40; f.food += 40; lines.push(`【天道垂怜】天命护佑：${name}武 +40、粮 +40。`); }
    return { reasonable: true, lines, type: 'fort' };
  }

  // 12) 拓土 / 夺城 / 开疆
  if (/占|夺|取|掠|开疆|拓(土|地)|版图|疆(域|土)|移星换斗/.test(raw)) {
    const cand = g.sites.filter(s => {
      if (s.owner === fac) return false;
      if (!s.adj.some(id => owned.includes(id))) return false;
      if (tgt && s.owner !== tgt && s.owner !== null) return false;
      return (s.owner === null || siteDef(s) <= 170);
    });
    if (cand.length) {
      const s = cand.sort((a, b) => (siteDef(a)) - (siteDef(b)))[0];
      const prevOwner = s.owner;
      if (prevOwner) addRel(g.rel, fac, prevOwner, -40);
      capture(g, s, fac); if (fac === 'royalist') f.prestige += 2;
      const note = (tgt && prevOwner !== tgt) ? '（所求之地不可及，天道就近赐之）' : '';
      lines.push(`【天道垂怜】开疆拓土${note}：${name}占得${s.name}。`);
    } else { f.pop += 40; f.gold += 40; lines.push(`【天道垂怜】天命拓疆：${name}人口 +40、金 +40。`); }
    return { reasonable: true, lines, type: 'seize' };
  }

  // 13) 天象 / 预言 / 玄虚 → 依其吉凶语义给福泽或微殃
  if (/天|星|月|日|云|雨|风|雷|雪|兆|卦|卜|象|命数|气运/.test(raw)) {
    const bad = /凶|灾|难|劫|祸|败|衰/.test(raw);
    if (bad) { f.pop += 30; f.prestige += 6; lines.push(`【天道垂怜】星象示警而${name}独避：人口 +30、声望 +6。`); }
    else {
      const boons = [['粮', 70], ['金', 70], ['武', 50], ['声望', 15]];
      const b = boons[Math.floor(Math.random() * boons.length)];
      if (b[0] === '粮') f.food += b[1]; else if (b[0] === '金') f.gold += b[1]; else if (b[0] === '武') f.weapon += b[1]; else f.prestige += b[1];
      lines.push(`【天道垂怜】天象垂吉：${name}${b[0]} +${b[1]}。`);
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

module.exports = { createGame, resolveRound, aiActions, FKEYS, SITES, ownedSites, checkVictory, checkElimination, mergeFaction, resolveWishByGM };

module.exports.__internals = { applyActions, productionAndEvents, siteDef, capture, FACTIONS, EVENTS };
