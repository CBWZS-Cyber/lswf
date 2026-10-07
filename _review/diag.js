// diag.js —— 诊断：为什么胜率随行动顺序剧烈震荡
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const E = require('./engine_probe.js');
const I = E.__internals;
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const out = []; const p = (...a) => out.push(a.join(' '));

function setOrder(o) { for (let i = 0; i < E.FKEYS.length; i++) E.FKEYS[i] = o[i]; }
function play(order) {
  setOrder(order);
  const g = E.createGame(); g.status = 'PLAYING';
  const hist = [];
  for (let r = 0; r < 30; r++) {
    const acts = {};
    order.forEach(f => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, acts);
    if (g.status !== 'PLAYING') break;
  }
  return g;
}

const ORDERS = {
  'A 平民先': ['civilian', 'bandit', 'esper', 'merchant', 'royalist'],
  'B 商盟先': ['merchant', 'royalist', 'civilian', 'bandit', 'esper'],
  'C 保皇先': ['royalist', 'civilian', 'bandit', 'esper', 'merchant'],
};
const N = 200;
for (const [label, order] of Object.entries(ORDERS)) {
  p('');
  p('==================== ' + label + '  ' + order.map(f => NM[f]).join('→') + '  (' + N + '局) ====================');
  const reasonKind = { vic: 0, elim: 0, tie: 0 };
  const tally = {};
  const acc = {}; F5.forEach(f => acc[f] = { land: 0, weapon: 0, prestige: 0, pop: 0, gold: 0, round: 0, n: 0 });
  let sampleLog = null;
  for (let i = 0; i < N; i++) {
    const g = play(order);
    tally[g.winner] = (tally[g.winner] || 0) + 1;
    if (/回合未定/.test(g.winReason)) reasonKind.tie++;
    else if (/独霸天下/.test(g.winReason)) reasonKind.elim++;
    else reasonKind.vic++;
    F5.forEach(f => {
      const a = acc[f], fc = g.factions[f];
      a.land += g.sites.filter(s => s.owner === f).length;
      a.weapon += fc.weapon; a.prestige += fc.prestige; a.pop += fc.pop; a.gold += fc.gold;
      a.round += g.round; a.n++;
    });
    if (i === 0) sampleLog = g;
  }
  p('胜者: ' + Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => NM[k] + ' ' + v + '(' + (v / N * 100).toFixed(1) + '%)').join('  '));
  p('结束方式: 达成条件 ' + reasonKind.vic + ' | 独霸 ' + reasonKind.elim + ' | 20回合终裁 ' + reasonKind.tie);
  p('终局均值  ' + '地盘'.padEnd(7) + '武力'.padEnd(8) + '声望'.padEnd(8) + '人口'.padEnd(8) + '金'.padEnd(7) + '回合');
  F5.forEach(f => {
    const a = acc[f];
    p('  ' + NM[f].padEnd(6) + (a.land / a.n).toFixed(2).padEnd(8) + (a.weapon / a.n).toFixed(0).padEnd(9) +
      (a.prestige / a.n).toFixed(1).padEnd(9) + (a.pop / a.n).toFixed(0).padEnd(9) + (a.gold / a.n).toFixed(0).padEnd(8) + (a.round / a.n).toFixed(1));
  });
  // 保皇党首局的胜利理由
  const r = play(order);
  p('样本局结局: 第' + r.round + '回合  胜者=' + NM[r.winner] + '  理由=' + r.winReason);
}

// 关键追问：保皇党怎么拿到 4 座城（它开局不挨着任何无主地）
p('');
p('==================== 追问：保皇党的扩张路径 ====================');
setOrder(['merchant', 'royalist', 'civilian', 'bandit', 'esper']);
{
  const g = E.createGame(); g.status = 'PLAYING';
  const start = g.sites.filter(s => s.owner === 'royalist').map(s => s.name);
  p('开局保皇党: ' + start.join('、') + '（3 城，但不与任何无主地相邻）');
  p('');
  for (let r = 1; r <= 12; r++) {
    const acts = {};
    order0(E.FKEYS).forEach(f => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    const royBefore = g.sites.filter(s => s.owner === 'royalist').length;
    E.resolveRound(g, acts);
    const royAfter = g.sites.filter(s => s.owner === 'royalist').length;
    const roy = g.factions.royalist;
    p(`  第${String(r).padStart(2)}回合  保皇党城数 ${royBefore}→${royAfter}  声望=${roy.prestige.toFixed(1).padStart(6)}  武=${String(roy.weapon).padStart(4)}  金=${String(roy.gold).padStart(4)}  ` +
      `| 各城防御: ` + g.sites.filter(s => s.owner === 'royalist').map(s => s.name + I.siteDef(s)).join(' '));
    if (g.status !== 'PLAYING') { p('  → 终局: ' + NM[g.winner] + ' / ' + g.winReason); break; }
  }
}
function order0(o) { return o.slice(); }

fs.writeFileSync(path.join(__dirname, 'diag-output.txt'), out.join('\n'), 'utf8');
console.log(out.join('\n'));
