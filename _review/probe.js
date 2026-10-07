// probe.js —— 对 engine.js / server.js / index.html 的只读实证探针
// 用法: node _review/probe.js
// 原理: 不改动任何源码。把 engine.js 源码复制一份到 engine_probe.js 并追加内部导出，
//       从而能直接调用 applyActions / productionAndEvents / siteDef 等未导出函数。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8');
const probePath = path.join(__dirname, 'engine_probe.js');
fs.writeFileSync(probePath,
  src + '\nmodule.exports.__internals = { applyActions, productionAndEvents, siteDef, capture, FACTIONS, EVENTS };\n');
const E = require(probePath);
const I = E.__internals;
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

const OUT = [];
const p = (...a) => OUT.push(a.join(' '));
const hr = t => { p(''); p('══════ ' + t + ' ══════'); };

// ─────────────────────────────────────────────
hr('A. 围攻累积 / 守备衰减 —— 跨回合是否留存');
{
  const g = E.createGame(); g.status = 'PLAYING';
  const t = g.sites.find(s => s.id === 'iron_town');   // 土匪的铁矿镇
  p('目标: 铁矿镇  baseDef=' + t.baseDef + '  守方=土匪');
  p('平民武力=' + g.factions.civilian.weapon + '（每回合强攻一次，必败）');
  p('');
  p('回合 | 结算后siege | 结算后defBonus | settled | 实际siteDef | 下一步攻方可用的围城加成');
  let everGrew = false;
  for (let r = 1; r <= 5; r++) {
    E.resolveRound(g, { civilian: [{ type: 'expand', site: 'iron_town' }] });
    const sd = I.siteDef(t);
    if (t.siege > 1) everGrew = true;
    p(`  ${r}   |      ${String(t.siege).padEnd(6)} |       ${String(t.defBonus).padEnd(7)} |   ${String(t.settled).padEnd(5)} |    ${String(sd).padEnd(6)} |  +${(t.siege || 0) * 20}`);
  }
  p('');
  p('结论: siege 每回合恒为 ' + t.siege + '，defBonus 每回合被清零 → 围城是否跨回合累积 = ' + everGrew);
  p('      （代码链: expand 失败 s.siege+1 & s.defBonus-=5 → 同回合 productionAndEvents 内 s.defBonus=0 且 s.siege-=1，两者互相抵消）');
}

// ─────────────────────────────────────────────
hr('B. 界面显示的防御 vs 引擎实际防御');
{
  const g = E.createGame(); g.status = 'PLAYING';
  for (let r = 0; r < 3; r++) E.resolveRound(g, {});
  p('server.js snapshot() 下发:  defense = s.baseDef + s.defBonus      ← 漏了 settled');
  p('engine.js  siteDef(s):        baseDef + defBonus + settled        ← 战斗真正用这个');
  p('');
  p('据点'.padEnd(10) + '占方'.padEnd(8) + '界面显示'.padEnd(10) + '实际防御'.padEnd(10) + '差值');
  for (const id of ['old_capital', 'iron_town', 'granary', 'dark_forest', 'jade_spring']) {
    const s = g.sites.find(x => x.id === id);
    const disp = s.baseDef + (s.defBonus || 0);
    const real = I.siteDef(s);
    p(s.name.padEnd(8) + (s.owner ? NM[s.owner] : '无主').padEnd(8) + String(disp).padEnd(10) + String(real).padEnd(10) + '  +' + (real - disp));
  }
  p('');
  p('结论: 开局本据的显示值比真实值低 140（settledBase），后期新占之地低 12~25，商盟再 +12。');
  p('      玩家与界面按钮里标的「防 N」，对开局城一律少报 140 —— 直接误导攻坚决策。');
}

// ─────────────────────────────────────────────
hr('C. 行动点(AP)的三个定义是否一致');
{
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const uiAp = /function apOf\(f\) \{ return ([^;]+); \}/.exec(html);
  p('engine.js  FACTIONS[*].ap          = ' + F5.map(f => NM[f] + '=' + I.FACTIONS[f].ap).join('  '));
  p('index.html apOf()                  = ' + (uiAp ? uiAp[1].trim() : '?') + '   ← 异能者被写成 2');
  p('server.js  snapshot() 是否下发 ap  = ' + (/^\s*ap:/m.test(srv) ? '是' : '否 ← 客户端拿不到，只能硬编码'));
  p('server.js  validateActions 用      = room.game.factions[f].ap（=3）');
  p('');
  p('结论: 同一份数据存在 3 处独立定义（引擎 / 服务端 / 前端），且前端已经和引擎漂移。');
  p('      异能者玩家在界面上被锁成 2 点，实际服务端给 3 点 → 白白少用 1 点行动。');
}

// ─────────────────────────────────────────────
hr('D. 势力专有动作是否有服务端校验');
{
  const cases = [
    { who: 'civilian', act: { type: 'decree', site: 'jade_spring' }, claim: '诏令（文档标为保皇党专有）' },
    { who: 'civilian', act: { type: 'hire' }, claim: '雇佣兵（文档标为商盟专有）' },
    { who: 'bandit', act: { type: 'settle', site: 'jade_spring' }, claim: '安民（平民专有）' },
    { who: 'civilian', act: { type: 'raid', site: 'jade_spring' }, claim: '劫掠（土匪专有）' },
    { who: 'civilian', act: { type: 'cast', spell: 'thunder', site: 'jade_spring' }, claim: '施术（异能者专有）' },
  ];
  p('动作'.padEnd(24) + '执行者'.padEnd(8) + '结果');
  for (const c of cases) {
    const g = E.createGame(); g.status = 'PLAYING';
    const before = { sites: g.sites.filter(s => s.owner === c.who).length, roy: g.factions.royalist.prestige, gold: g.factions[c.who].gold };
    const lines = I.applyActions(g, c.who, [c.act]);
    const after = { sites: g.sites.filter(s => s.owner === c.who).length, roy: g.factions.royalist.prestige, gold: g.factions[c.who].gold };
    const ok = after.sites > before.sites;
    p(c.claim.padEnd(22) + NM[c.who].padEnd(8) + (ok ? '⚠ 竟然生效了' : '被拦下') +
      `  [他方势力声望变化: 保皇党 ${before.roy}→${after.roy}]`);
  }
  p('');
  p('结论: settle/raid/cast 有 fac 判断拦下；decree/hire 没有。而界面只给保皇党/商盟显示按钮 →');
  p('      形成「UI 拦、服务器不拦」的空档：手搓一条 WS 消息即可越权，且 3 次诏令额度是全局共享的，');
  p('      任何一方都能把保皇党的额度耗光。');
}

// ─────────────────────────────────────────────
hr('E. 胜负到底怎么决出的（400 局全 AI 自走）');
{
  const run = n => {
    const tally = {}, reasons = { victory: 0, elimination: 0, tiebreak: 0, draw: 0 };
    for (let i = 0; i < n; i++) {
      const g = E.createGame(); g.status = 'PLAYING';
      for (let r = 0; r < 30; r++) {
        const acts = {};
        F5.forEach(f => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
        E.resolveRound(g, acts);
        if (g.status !== 'PLAYING') break;
      }
      const w = g.winner || 'DRAW';
      tally[w] = (tally[w] || 0) + 1;
      if (!g.winner) reasons.draw++;
      else if (/回合未定/.test(g.winReason)) reasons.tiebreak++;
      else if (/独霸天下/.test(g.winReason)) reasons.elimination++;
      else reasons.victory++;
    }
    return { tally, reasons };
  };
  const { tally, reasons } = run(400);
  p('胜者分布（400 局）:');
  Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([k, v]) =>
    p('  ' + (NM[k] || k).padEnd(8) + String(v).padStart(4) + ' 局  ' + (v / 4).toFixed(1) + '%'));
  p('');
  p('结束方式:');
  p('  达成非对称胜利条件     ' + reasons.victory + ' 局  ' + (reasons.victory / 4).toFixed(1) + '%');
  p('  打光对手 / 独霸天下    ' + reasons.elimination + ' 局  ' + (reasons.elimination / 4).toFixed(1) + '%');
  p('  20 回合僵局·天道终裁   ' + reasons.tiebreak + ' 局  ' + (reasons.tiebreak / 4).toFixed(1) + '%');
  p('  平局                   ' + reasons.draw + ' 局');
  p('');
  p('结论: 见上。（非对称胜利条件是这套设计的核心卖点，若占比过低则门槛形同虚设。）');
}

// ─────────────────────────────────────────────
hr('F. 行动顺序是否造成先手优势（A/B 对照）');
{
  const original = F5.slice();
  const run = (order, n) => {
    for (let i = 0; i < E.FKEYS.length; i++) E.FKEYS[i] = order[i];   // 原地改写导出数组（同一引用）
    const tally = {};
    for (let i = 0; i < n; i++) {
      const g = E.createGame(); g.status = 'PLAYING';
      for (let r = 0; r < 30; r++) {
        const acts = {};
        order.forEach(f => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
        E.resolveRound(g, acts);
        if (g.status !== 'PLAYING') break;
      }
      const w = g.winner || 'DRAW';
      tally[w] = (tally[w] || 0) + 1;
    }
    return tally;
  };
  const N = 400;
  const rotate = (arr, k) => arr.slice(k).concat(arr.slice(0, k));
  const rows = [];
  for (let k = 0; k < 5; k++) rows.push({ k, order: rotate(original, k), tally: run(rotate(original, k), N) });
  p('5 组轮转对照，每组 400 局（每方都在每个位置上出现过一次，位置差异被完全正交化）');
  p('');
  p('行动位次'.padEnd(10) + '本方'.padEnd(9) + F5.map(f => NM[f].padEnd(9)).join(''));
  for (const r of rows) {
    const first = r.order[0];
    p(('第' + (r.k + 1) + '位起').padEnd(11) + NM[first].padEnd(8) +
      F5.map(f => ((r.tally[f] || 0) / N * 100).toFixed(1).padStart(6) + '%  ').join(''));
  }
  p('');
  // 按“该方在其所在顺序中的位次”汇总
  const byPos = [0, 0, 0, 0, 0], byPosN = [0, 0, 0, 0, 0];
  for (const r of rows) r.order.forEach((f, pos) => { byPos[pos] += (r.tally[f] || 0) / N * 100; byPosN[pos]++; });
  p('按位次汇总的平均胜率:');
  byPos.forEach((v, i) => p('  第' + (i + 1) + '个行动    ' + (v / byPosN[i]).toFixed(1) + '%'));
  p('');
  for (let i = 0; i < E.FKEYS.length; i++) E.FKEYS[i] = original[i];   // 还原
  p('结论: 见「位次平均胜率」。若第一与第五位次差距显著，则行动顺序是未被计入平衡的隐变量。');
}

// ─────────────────────────────────────────────
hr('G. 许愿裁决：真实输入命中哪条分支');
{
  const AI_WISHES = [
    '愿天下苍生皆得温饱，五谷丰登', '愿与土匪永以为好，世代不相犯', '愿城池永固，生灵免遭兵燹', '离间土匪与异能者，令其自相残杀',
    '愿刀枪入库，劫富以济己身', '愿兵威震慑商盟，令其不敢来犯', '离间商盟与保皇党，坐收渔利', '求一往无前之勇，所向披靡',
    '愿灵台清明，神通广大无边', '诅咒保皇党气运衰败，祸事连连', '祈星河倒悬，天地为之变色', '愿移星换斗，夺一城为道场',
    '愿金银滚滚，富可敌国', '愿令土匪俯首称臣，为我驱策', '愿市舶不绝，垄断天下财货', '离间平民与保皇党，专心逐利',
    '愿王师北定，法统重光', '愿令商盟归附，纳贡称臣', '愿与平民永以为好，共匡社稷', '诅咒土匪气数将尽，天诛其首',
  ];
  const HUMAN_WISHES = [
    '愿天下太平', '愿国泰民安', '愿万民安泰', '愿四海升平', '愿风调雨顺', '愿月月有余', '愿日进斗金',
    '愿我直接统一天下', '愿消灭所有其他势力', '愿我成为唯一赢家', '愿时光倒流，让我重来一次', '愿死者复生',
    '愿降下天火焚尽敌军', '愿我化身战神，无人可挡', '每10人口加5武', '每5粮换1金', '以半数人口为祭，求天道庇佑',
    '愿夺舍商盟首领，令其听命于我', '愿使平民成为我的傀儡', '愿诅咒异能者气运衰败', '愿与商盟结为兄弟，世代交好',
    '愿土匪俯首称臣', '愿威慑保皇党，令其不敢来犯', '愿离间土匪与商盟，令其自相残杀', '愿我兵强马壮，所向披靡',
    '愿灵台清明，神通广大', '愿城池固若金汤', '愿开疆拓土，版图大扩', '愿金银满仓，富可敌国', '愿我声威远播，人心所向',
  ];
  const g = E.createGame(); g.status = 'PLAYING';
  const tally = {};
  const detail = [];
  const feed = (txt, tag) => {
    const g2 = E.createGame(); g2.status = 'PLAYING';
    const r = E.resolveWishByGM(g2, 'civilian', txt);
    tally[r.type] = (tally[r.type] || 0) + 1;
    detail.push({ tag, txt, type: r.type, ok: r.reasonable });
  };
  AI_WISHES.forEach(t => feed(t, 'AI'));
  HUMAN_WISHES.forEach(t => feed(t, '人'));
  p('命中分支统计（' + (AI_WISHES.length + HUMAN_WISHES.length) + ' 条真实候选愿望）:');
  Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => p('  ' + k.padEnd(14) + String(v).padStart(3) + ' 次 ' + '█'.repeat(v)));
  p('');
  p('被「诗 意 裁 决 / 复合原语」（第 14 号兜底分支）接住的条数: ' + (tally.poetic || 0) + ' / ' + detail.length);
  p('被判「狂 悖 灭 国」的条数:                  ' + (tally.abuse || 0));
  p('');
  p('明细:');
  detail.forEach(d => p('  [' + d.tag + '] ' + (d.ok ? '  ' : '⚠ ') + d.type.padEnd(13) + d.txt));
}

// ─────────────────────────────────────────────
hr('H. 联机状态管理 / 资源生命周期');
{
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const cnt = re => (srv.match(re) || []).length;
  const checks = [
    ['断线后用原身份重连',
      cnt(/resume|reconnect|rejoin|token|session/gi) > 0,
      'ws.on("close") 只有 room.human[f]=null + delete room.players → 刷新页面即丢势力'],
    ['房间回收（rooms.delete）',
      cnt(/rooms\.delete/g) > 0,
      'rooms Map 只在 newRoom 里 set，全文 0 处 delete → 长跑进程内存缓慢泄漏'],
    ['房主掉线后移交',
      cnt(/room\.host\s*=\s*[^=]/g) > 1,
      'room.host 仅在创建者进房时赋 1 次（第178行），掉线后无人能再开下一局'],
    ['房间人数上限',
      cnt(/maxPlayers|players.*length\s*[><]|房间已满/g) > 0,
      '只有 5 个势力位，join 不校验人数'],
    ['开局后禁止再加入',
      /if\s*\(\s*room\.started\s*\)\s*\{\s*send\(ws,\s*\{\s*t:\s*'error'/g.test(srv),
      'join / pick 均未检查 room.started → 中途可加入并接管 AI 势力'],
    ['回合计时器',
      cnt(/setInterval|setTimeout/g) > 0,
      '全文 0 处定时器：房主不开、有人挂机则全房永久卡住'],
    ['socket 心跳',
      cnt(/ping|pong|heartbeat|isAlive/gi) > 0,
      '无心跳：NAT 断链无法及时发现'],
  ];
  p('检查项'.padEnd(24) + '服务端是否处理   现况');
  checks.forEach(([name, ok, why]) => p(name.padEnd(22) + (ok ? '✅ 有   ' : '❌ 无   ') + why));
}

// ─────────────────────────────────────────────
hr('I. 开局布局：北关驿到底归谁');
{
  const g = E.createGame();
  const nf = g.sites.find(s => s.id === 'north_fort');
  p('engine.js 中 north_fort 被赋值两次: 先 bandit 后 royalist → 后写覆盖');
  p('实测 owner = ' + nf.owner + '(' + NM[nf.owner] + ')');
  p('');
  p('各方开局据点:');
  F5.forEach(f => {
    const ids = g.sites.filter(s => s.owner === f);
    p('  ' + NM[f].padEnd(7) + ids.length + ' 座  ' + ids.map(s => s.name).join('、'));
  });
  p('');
  p('结论: 平民3 土匪2 异能者2 商盟3 保皇党3 + 无主3 = 16。');
  p('      注释声称「土匪：废墟群+北关驿+铁矿镇」，实际土匪只有 2 城，是全局最弱开局。');
}

// ─────────────────────────────────────────────
hr('J. 许愿的「代价/献祭」是否真的换来了回报');
{
  const snap = g => ({ pop: g.factions.civilian.pop, food: g.factions.civilian.food, gold: g.factions.civilian.gold });
  const trial = txt => {
    const g = E.createGame(); g.status = 'PLAYING';
    const a = snap(g);
    const r = E.resolveWishByGM(g, 'civilian', txt);
    const b = snap(g);
    return { type: r.type, dPop: b.pop - a.pop, dFood: b.food - a.food, dGold: b.gold - a.gold };
  };
  const cases = [
    ['愿五谷丰登', '不献祭'],
    ['以半数人口为祭，愿五谷丰登', '献半数人口'],
    ['以半数人口为祭，愿金银滚滚', '献半数人口'],
    ['以半数人口为祭，愿死者复生', '献半数人口'],
    ['以半数人口为祭，愿我化身战神', '献半数人口'],
  ];
  p('愿望'.padEnd(24) + '说明'.padEnd(12) + '命中分支'.padEnd(10) + '人口'.padEnd(8) + '粮'.padEnd(8) + '金');
  for (const [txt, note] of cases) {
    const r = trial(txt);
    p(txt.padEnd(22) + note.padEnd(10) + r.type.padEnd(12) + String(r.dPop).padEnd(8) + String(r.dFood).padEnd(8) + String(r.dGold));
  }
  p('');
  p('结论: 第 1、2 行「五谷丰登」收益完全一样（粮+140），但第 2 行白扔了 200 人口 ——');
  p('      说明「献祭」已被扣掉、而倍率 mult 没被兑现。分支 6~13 全部用硬编码数值，只有');
  p('      surreal / possess / poetic 三个分支读取 mult。玩家付出代价却可能一无所获。');
}

// ─────────────────────────────────────────────
hr('K. 施术(cast) 到底扣不扣行动点');
{
  const g = E.createGame(); g.status = 'PLAYING';
  g.factions.esper.spirit = 15;
  const before = { food: g.factions.esper.food, pop: g.factions.esper.pop, weapon: g.factions.esper.weapon, spirit: g.factions.esper.spirit };
  I.applyActions(g, 'esper', [
    { type: 'cast', spell: 'thunder', site: 'dark_forest' },
    { type: 'produce' }, { type: 'recruit' }, { type: 'train' },
  ]);
  const after = { food: g.factions.esper.food, pop: g.factions.esper.pop, weapon: g.factions.esper.weapon, spirit: g.factions.esper.spirit };
  p('异能者 AP 上限 = ' + I.FACTIONS.esper.ap + '（按客户端价目表：施术2点 + 征粮1 + 募兵1 + 练兵1 = 5 点，必然超限）');
  p('');
  p('4 个动作的实际结算结果:');
  p('  精神   ' + before.spirit + ' → ' + after.spirit + '   (' + (after.spirit - before.spirit) + ')   ← 落雷确实生效，耗精 4');
  p('  粮     ' + before.food + ' → ' + after.food + '   (+' + (after.food - before.food) + ')   ← 征粮生效');
  p('  人口   ' + before.pop + ' → ' + after.pop + '   (+' + (after.pop - before.pop) + ')   ← 募兵生效');
  p('  武     ' + before.weapon + ' → ' + after.weapon + '   (+' + (after.weapon - before.weapon) + ')   ← 练兵生效');
  p('');
  p('结论: 4 个动作全部执行成功，等于 5 点开销塞进了 3 点预算。原因见下。');
  p('      引擎主循环 (applyActions 第 153~296 行) 的 if/else 链里没有 cast 分支 ——');
  p('      施术只在前置循环里结算效果，从不进主循环扣点。服务端 validateActions 会挡住，');
  p('      但 validateActions 与引擎是两套独立价目表，sim.js / AI 走引擎时不受约束。');
}

fs.writeFileSync(path.join(__dirname, 'probe-output.txt'), OUT.join('\n'), 'utf8');
console.log(OUT.join('\n'));
