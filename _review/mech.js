// mech.js —— 机制层探针（回答"选择有没有意义 / 哪些机制是装饰 / 门槛卡在哪"）
// 不改动源码；用 __internals 自行复现 resolveRound，以便逐动作统计。
const fs = require('fs'), path = require('path');
const E = require('./engine_probe.js');
const I = E.__internals;
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const OUT = []; const p = (...a) => OUT.push(a.join(' '));
const hr = t => { p(''); p('══════ ' + t + ' ══════'); };
let ORDER = F5.slice();
const setOrder = o => { ORDER = o.slice(); for (let i = 0; i < E.FKEYS.length; i++) E.FKEYS[i] = o[i]; };

// 【重要】engine 的 createGame() 用 {...s} 浅拷贝 SITES，导致 sites[i].output 与模块级
// SITES[i].output 是同一个对象引用。build 动作会原地改 output，于是：
//   「第 N 局的建造」会永久污染「第 N+1 局的初始产出」——跨局状态泄漏。
// 本探针不修引擎，改为每批实验前后快照/还原 SITES.output，保证各批互不干扰。
const SITES_SNAP = E.SITES.map(s => JSON.stringify(s.output));
function restoreSites() {
  E.SITES.forEach((s, i) => {
    const o = JSON.parse(SITES_SNAP[i]);
    Object.keys(s.output).forEach(k => delete s.output[k]);
    Object.assign(s.output, o);
  });
}
function showSitesDrift() {
  return E.SITES.map((s, i) => ({ n: s.name, now: JSON.stringify(s.output), was: SITES_SNAP[i] }))
    .filter(x => x.now !== x.was).length;
}

// 自行复现 resolveRound，顺便捕获日志
function step(g, actsByFac) {
  g.round += 1;
  const lines = [];
  ORDER.forEach(k => {
    if (g.factions[k].alive === false || g.factions[k].pop <= 0) return;
    I.applyActions(g, k, actsByFac[k] || []).forEach(l => lines.push({ fac: k, line: l }));
  });
  I.productionAndEvents(g).forEach(l => lines.push({ fac: '_env', line: l }));
  const v = E.checkVictory(g);
  if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; lines.push({ fac: '_sys', line: `★${v.w}:${v.r}` }); }
  else E.checkElimination(g);
  return lines;
}
function newGame() { const g = E.createGame(); g.status = 'PLAYING'; return g; }

// ─────────────────────────────────────────────
hr('1. 玩家每回合只有 3 点 AP —— 一局总共能做多少决定');
{
  const N = 300; let rounds = 0, acts = 0;
  for (let i = 0; i < N; i++) {
    const g = newGame();
    for (let r = 0; r < 30; r++) {
      const a = {}; ORDER.forEach(f => a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f));
      ORDER.forEach(f => acts += (a[f] || []).length);
      step(g, a);
      if (g.status !== 'PLAYING') break;
    }
    rounds += g.round;
  }
  const per = rounds / N, perFac = acts / N / 5;
  p('平均对局长度        ' + per.toFixed(1) + ' 回合');
  p('每方每局总 AP 预算   3 × ' + per.toFixed(1) + ' ≈ ' + (3 * per).toFixed(0) + ' 点');
  p('每方每局实际动作数   ' + perFac.toFixed(1) + ' 个（含失败的）');
  p('');
  p('换算：若 5 人同桌，每回合每人 3 点，一局约 ' + (3 * per).toFixed(0) + ' 次决策 / 方。');
  p('      → 决策密度偏低（相当于一局轻量欧式），而规则条目 30+ 条。这是"规则复杂度 > 决策深度"的信号。');
}

// ─────────────────────────────────────────────
hr('2. 收束律：每方每局用到的动作类型分布');
{
  const N = 300; const tally = {}; const facTally = {}; F5.forEach(f => facTally[f] = {});
  const diploCmds = {}; let diploTimes = 0;
  let sysCount = { pacts: 0, vassal: 0, puppets: 0, curses: 0, bans: 0, allies: 0, decree: 0, exile: 0 };
  for (let i = 0; i < N; i++) {
    const g = newGame();
    for (let r = 0; r < 30; r++) {
      const a = {};
      ORDER.forEach(f => { a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
      ORDER.forEach(f => (a[f] || []).forEach(x => {
        tally[x.type] = (tally[x.type] || 0) + 1;
        facTally[f][x.type] = (facTally[f][x.type] || 0) + 1;
        if (x.type === 'diplo') { diploTimes++; diploCmds[x.cmd] = (diploCmds[x.cmd] || 0) + 1; }
      }));
      step(g, a);
      if (g.status !== 'PLAYING') break;
    }
    sysCount.pacts += Object.keys(g.pacts).length;
    sysCount.allies += Object.keys(g.allies).filter(k => g.allies[k]).length;
    sysCount.vassal += Object.keys(g.vassal).length;
    sysCount.puppets += Object.keys(g.puppets).length;
    sysCount.curses += Object.keys(g.curses).length;
    sysCount.bans += Object.keys(g.bans).length;
    sysCount.decree += (g._decreeTotal || 0);
    sysCount.exile += F5.filter(k => (g.factions[k].exileTurns || 0) > 0).length;
  }
  const total = Object.values(tally).reduce((a, b) => a + b, 0);
  p('动作类型'.padEnd(12) + '次数(300局)'.padEnd(14) + '占比');
  Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([k, v]) =>
    p('  ' + k.padEnd(11) + String(v).padStart(7) + '     ' + (v / total * 100).toFixed(1).padStart(5) + '%  ' + '█'.repeat(Math.round(v / total * 80))));
  p('');
  p('■ 外交子系统使用情况（8 个命令：示好/结盟/离间/威慑/破盟/令称臣/称臣/贸易）');
  p('   300 局中 AI 一共发动外交: ' + diploTimes + ' 次' + (diploTimes === 0 ? '   ← 一次都没有' : ''));
  p('   各命令命中: ' + (Object.keys(diploCmds).length ? JSON.stringify(diploCmds) : '（无）'));
  p('');
  p('■ 各机制在 300 局中实际发生的次数（每局均值）');
  p('   永好之约 pacts   ' + (sysCount.pacts / N).toFixed(2) + '   （许愿专属，AI 四分之一概率才许愿）');
  p('   结盟 allies      ' + (sysCount.allies / N).toFixed(2));
  p('   附庸称臣 vassal  ' + (sysCount.vassal / N).toFixed(2));
  p('   傀儡 puppets     ' + (sysCount.puppets / N).toFixed(2));
  p('   天道诅咒 curses  ' + (sysCount.curses / N).toFixed(2));
  p('   夺舍封禁 bans    ' + (sysCount.bans / N).toFixed(2));
  p('   诏令已用 decree  ' + (sysCount.decree / N).toFixed(2) + ' / 3');
  p('   流亡中 exile     ' + (sysCount.exile / N).toFixed(2));
}

// ─────────────────────────────────────────────
hr('3. 主导策略检测：单一动作刷到底能不能赢');
{
  const P = () => ({ type: 'produce' }), R = () => ({ type: 'recruit' }), T = () => ({ type: 'train' });
  const mine = (g, fac) => g.sites.filter(s => s.owner === fac);
  const weak = (g, fac) => { const m = mine(g, fac); if (!m.length) return null; return m.slice().sort((a, b) => I.siteDef(a) - I.siteDef(b))[0].id; };
  const tgt = (g, fac) => {
    const own = mine(g, fac).map(s => s.id);
    const cand = g.sites.filter(s => s.owner !== fac && (own.length === 0 || s.adj.some(id => own.includes(id))));
    if (!cand.length) return null;
    return cand.slice().sort((a, b) => I.siteDef(a) - I.siteDef(b))[0].id;
  };
  const STRATS = {
    '什么都不做': () => [],
    '只征粮': () => [P(), P(), P()],
    '只募兵': () => [R(), R(), R()],
    '只练兵': () => [T(), T(), T()],
    '只巡防': (g, fac) => { const w = weak(g, fac); return w ? [{ type: 'defend', site: w }, { type: 'defend', site: w }, T()] : [T(), T(), T()]; },
    '只建设': (g, fac) => { const m = mine(g, fac); return m.length ? [{ type: 'build', site: m[0].id }, { type: 'build', site: m[m.length - 1].id }, T()] : [T(), T(), T()]; },
    '只扩张': (g, fac) => { const t = tgt(g, fac); return t ? [{ type: 'expand', site: t }, P()] : [P(), P(), P()]; },
    '原版AI': (g, fac) => E.aiActions(g, fac),
  };
  const N = 400;
  p('把某一方换成「单一动作刷到底」，其余四方仍走原版 AI，跑 ' + N + ' 局。');
  p('若某单一策略胜率明显偏高 → 该维度下的选择是假选择。');
  p('');
  const results = {};
  for (const [name, strat] of Object.entries(STRATS)) {
    restoreSites();
    const win = {}; F5.forEach(f => win[f] = 0);
    for (let i = 0; i < N; i++) {
      const g = newGame();
      for (let r = 0; r < 30; r++) {
        const a = {};
        ORDER.forEach(f => { a[f] = g.factions[f].alive === false ? [] : (f === 'civilian' ? strat(g, f) : E.aiActions(g, f)); });
        step(g, a);
        if (g.status !== 'PLAYING') break;
      }
      if (g.winner) win[g.winner]++;
    }
    results[name] = win;
  }
  restoreSites();
  p('被改造方 = 平民。其余四方仍走原版 AI，各跑 ' + N + ' 局:');
  p('');
  p('策略'.padEnd(14) + '平民胜率'.padEnd(11) + '其余四方合计');
  for (const [k, v] of Object.entries(results)) {
    const c = v.civilian / N * 100;
    p('  ' + k.padEnd(12) + (c.toFixed(1) + '%').padEnd(11) + (100 - c).toFixed(1) + '%');
  }
  p('');
  const base = results['原版AI'].civilian / N * 100;
  p('对照基线（原版 AI 平民）= ' + base.toFixed(1) + '%');
  const best = Object.entries(results).filter(([k]) => k !== '什么都不做' && k !== '原版AI')
    .sort((a, b) => b[1].civilian - a[1].civilian)[0];
  p('最佳单一策略 = ' + best[0] + '（' + (best[1].civilian / N * 100).toFixed(1) + '%）');
  p('');
  p('「什么都不做」平民胜率 = ' + (results['什么都不做'].civilian / N * 100).toFixed(1) + '%  ← 这是技术下限的价值基线');
}

// ─────────────────────────────────────────────
hr('4. 门槛卡在哪：各势力胜利条件的逐条达成率（终局快照，400 局）');
{
  const N = 400;
  restoreSites();
  const acc = {}; F5.forEach(f => acc[f] = { n: 0, c: {} });
  const own = (g, fac) => g.sites.filter(s => s.owner === fac).length;
  for (let i = 0; i < N; i++) {
    const g = newGame();
    for (let r = 0; r < 30; r++) {
      const a = {}; ORDER.forEach(f => a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f));
      step(g, a);
      if (g.status !== 'PLAYING') break;
    }
    const ownC = own(g, 'civilian'), b = g.factions.bandit, e = g.factions.esper, m = g.factions.merchant, r0 = g.factions.royalist;
    const sec = g.sites.filter(s => s.secret && s.owner === 'esper').length;
    const port = g.sites.find(s => s.id === 'port').owner === 'merchant';
    const cap = g.sites.find(s => s.id === 'old_capital').owner === 'royalist';
    const cl = {
      civilian: { '占≥4城': ownC >= 4, '声望≥85': g.factions.civilian.prestige >= 85 },
      bandit: { '占≥4城': own(g, 'bandit') >= 4, '金≥345': b.gold >= 345, '武≥200': b.weapon >= 200 },
      esper: { '秘境≥3': sec >= 3, '精神上限≥150': e.spiritMax >= 150 },
      merchant: { '占≥4城': own(g, 'merchant') >= 4, '含商港': port, '金≥430': m.gold >= 430, '武≥480': m.weapon >= 480, '银票≥18': (m.silver || 0) >= 18 },
      royalist: { '占≥4城': own(g, 'royalist') >= 4, '含旧都': cap, '声望≥50': r0.prestige >= 50 },
    };
    F5.forEach(f => {
      acc[f].n++;
      for (const [k, ok] of Object.entries(cl[f])) acc[f].c[k] = (acc[f].c[k] || 0) + (ok ? 1 : 0);
    });
  }
  F5.forEach(f => {
    p(NM[f] + ':');
    for (const [k, v] of Object.entries(acc[f].c)) {
      const rate = v / acc[f].n * 100;
      p('   ' + k.padEnd(16) + (rate.toFixed(1) + '%').padStart(7) + '  ' + '█'.repeat(Math.round(rate / 4)) + (rate < 30 ? '   ← 真正的瓶颈' : ''));
    }
    p('');
  });
  p('（终局快照：不是"能不能赢"，而是"这条门槛本身达没达成"。同时达成全部条款即为胜利。）');
}

// ─────────────────────────────────────────────
hr('5. 经济审计：基础动作的 AP 效率（谁是被严格支配的废动作）');
{
  const g = newGame();
  p('每点 AP 的产出（以开局数值计算）:');
  p('动作'.padEnd(10) + 'AP'.padEnd(4) + '成本'.padEnd(22) + '产出'.padEnd(16) + '效率');
  const rows = [
    ['征粮', 1, '—', '粮+20', '20 粮/AP'],
    ['募兵', 1, '粮15', '人口+30', '30 人/AP'],
    ['练兵', 1, '金10', '武+45', '45 武/AP, 4.5 武/金'],
    ['雇佣兵', 1, '金50', '武+50', '50 武/AP, 1.0 武/金 ← 贵 4.5 倍'],
    ['巡防', 1, '—', '该城防+10(仅本回合)', '+10 防/AP'],
    ['建设', 1, '—', '该城产出+10/回合（永久）', '累计 10/AP/回合'],
    ['扩张', 2, '—', '夺取相邻据点', '视目标'],
  ];
  rows.forEach(r => p(r[0].padEnd(8) + String(r[1]).padEnd(4) + r[2].padEnd(24) + r[3].padEnd(18) + r[4]));
  p('');
  p('■ 观察');
  p('   练兵 45武/10金 vs 雇佣兵 50武/50金：同为 1 AP，练兵在"每金产出"上是雇佣兵的 4.5 倍。');
  p('   雇佣兵的唯一优势是"每 AP 多 5 武"。因此：金充裕而 AP 稀缺的一方（商盟）用它才理性；');
  p('   金不充裕的一方用它就是纯亏——但代码里 hire 没有任何势力限制，保皇党 AI 就在用（第764行）。');
  p('');
  p('■ 金的下限缺失');
  const g2 = newGame();
  p('   练兵扣金 10 无任何余额检查（engine.js:160）。实测连续练兵:');
  const before = g2.factions.civilian.gold;
  I.applyActions(g2, 'civilian', [{ type: 'train' }, { type: 'train' }, { type: 'train' }]);
  p('     平民生金 ' + before + ' → ' + g2.factions.civilian.gold + '（余额可以为负，无硬性下限）');
  p('   守土开销用 Math.max(0, f.gold) 处理，所以负金只影响胜利条件判定，不会触发别的后果。');
}

// ─────────────────────────────────────────────
hr('6. 随机性占比：运气还是决策？');
{
  const N = 600; const scores = {};
  F5.forEach(f => scores[f] = []);
  for (let i = 0; i < N; i++) {
    const g = newGame();
    for (let r = 0; r < 30; r++) {
      const a = {}; ORDER.forEach(f => a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f));
      step(g, a);
      if (g.status !== 'PLAYING') break;
    }
    F5.forEach(f => scores[f].push(g.sites.filter(s => s.owner === f).length));
  }
  p('同一套确定性逻辑、只有 d6 与 6 种事件在掷骰，终局占城数的离散度:');
  p('势力'.padEnd(9) + '均值'.padEnd(8) + '标准差'.padEnd(9) + '极差(P5~P95)');
  F5.forEach(f => {
    const a = scores[f].slice().sort((x, y) => x - y);
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
    p(NM[f].padEnd(7) + mean.toFixed(2).padEnd(9) + sd.toFixed(2).padEnd(10) + a[Math.floor(a.length * .05)] + ' ~ ' + a[Math.floor(a.length * .95)]);
  });
  p('');
  p('事件幅度 vs 产能：单回合事件最大 人口+30 / 粮+25 / 金+20 / 声望+3，');
  p('而据点数≥4 时每回合基础产能约 粮40+ / 金30+ / 武15+ —— 事件是"噪声级"，不是"翻盘级"。');
  p('d6 在攻防两侧各掷一次，对 200~460 量级的攻防值影响 ±5，属于微调。');
  p('结论：运气占比很低（这是优点），胜负主要由资源累积速率与行动顺序决定。');
}

// ─────────────────────────────────────────────
hr('7. 各势力是靠"自己的主题条件"赢，还是靠 20 回合终裁？');
{
  restoreSites();
  const N = 600;
  const kind = {}; F5.forEach(f => kind[f] = { 条件胜利: 0, 终裁: 0, 独霸: 0, 未胜: 0 });
  for (let i = 0; i < N; i++) {
    const g = newGame();
    for (let r = 0; r < 30; r++) {
      const a = {}; ORDER.forEach(f => a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f));
      step(g, a);
      if (g.status !== 'PLAYING') break;
    }
    F5.forEach(f => { if (g.winner !== f) kind[f].未胜++; });
    if (!g.winner) continue;
    if (/回合未定/.test(g.winReason)) kind[g.winner].终裁++;
    else if (/独霸天下/.test(g.winReason)) kind[g.winner].独霸++;
    else kind[g.winner].条件胜利++;
  }
  p('势力'.padEnd(9) + '胜场'.padEnd(8) + '达成自身主题条件'.padEnd(18) + '20回合终裁'.padEnd(14) + '独霸'.padEnd(8) + '未胜');
  F5.forEach(f => {
    const k = kind[f], w = k.条件胜利 + k.终裁 + k.独霸;
    p(NM[f].padEnd(7) + String(w).padEnd(8) +
      (k.条件胜利 + ' (' + (w ? (k.条件胜利 / w * 100).toFixed(0) : 0) + '%)').padEnd(20) +
      (k.终裁 + ' (' + (w ? (k.终裁 / w * 100).toFixed(0) : 0) + '%)').padEnd(16) +
      String(k.独霸).padEnd(8) + k.未胜);
  });
  p('');
  p('读法：若某势力的「主题条件」占比很低，说明它的设计人设与实际取胜路径脱节 ——');
  p('     它赢不是因为做到了自己该做的事，而是因为综合实力评分（地盘×90 + 兵力×1.6）碰巧最高。');
}

// ─────────────────────────────────────────────
hr('8. 跨局状态泄漏：SITES 常量被 build 永久改写（引擎级 bug）');
{
  restoreSites();
  const dr = () => showSitesDrift();
  const before = dr();
  const g = newGame();
  const granaryOf = gg => JSON.stringify(gg.sites.find(s => s.id === 'granary').output);
  const init0 = granaryOf(g);
  I.applyActions(g, 'civilian', [{ type: 'build', site: 'granary' }, { type: 'build', site: 'wild_field' }]);
  p('无主之地 build 一次后:');
  p('   SITES 中被改写的据点数   ' + before + ' → ' + dr());
  p('   本局粮仓村 output        ' + init0 + ' → ' + granaryOf(g));
  const g2 = newGame();
  p('   下一局开局粮仓村 output   ' + granaryOf(g2) + '   ← 已被上一局污染');
  p('');
  p('   两局的 output 是否同一对象引用: ' + (g2.sites.find(s => s.id === 'granary').output === E.SITES.find(s => s.id === 'granary').output));
  p('');
  p('根因: engine.js:56  const sites = SITES.map(s => ({ ...s, ... }))  —— 浅拷贝。');
  p('      sites[i].output 与模块级 SITES[i].output 是同一个对象；');
  p('      而 build 分支 (engine.js:168) 执行 s.output.food += 10 直接原地改写。');
  p('');
  p('后果（不是理论问题）:');
  p('  · 单进程内跑多局 → 第 N 局的建造永久抬高第 N+1 局的初始产出（指数级漂移）；');
  p('  · 真实服务器进程长期运行、开多个房间 → 越晚开的房间，据点产出越离谱；');
  p('  · 任何长期跑的模拟器（如自带的 sim.js 若加入建造策略）都会失准。');
  restoreSites();
}

fs.writeFileSync(path.join(__dirname, 'mech-output.txt'), OUT.join('\n'), 'utf8');
console.log(OUT.join('\n'));
