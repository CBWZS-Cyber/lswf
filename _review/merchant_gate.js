// 消融诊断：商盟的四条胜线条款，哪一条是被「许愿」补上的？
//   逐条款统计达成率（含/不含许愿对照），定位许愿真正的作用点。
//   用法：node _review/merchant_gate.js [局数]
const E = require('../engine');
const N = Number(process.argv[2] || 300);
const WISH_RATE = Number(process.env.LSWF_WISH_RATE != null ? process.env.LSWF_WISH_RATE : 0.25);

function aiWishPhase(g) {
  if (g.round < 1 || g.status !== 'PLAYING') return;
  E.FKEYS.forEach((f) => {
    if (g.status !== 'PLAYING') return;
    const ff = g.factions[f];
    if (ff.alive === false || ff.pop <= 0) return;
    if ((ff.wishQuota || 0) <= 0) return;
    if (Math.random() >= WISH_RATE) return;
    const raw = E.aiWishText(f);
    if (!E.consumeWish(ff)) return;
    let res;
    if (E.isAbusive(ff, raw)) { E.mergeFaction(g, f); res = { reasonable: false, lines: [] }; }
    else res = E.resolveWishByGM(g, f, raw);
    res.lines.forEach((l) => g.log.push(l));
    if (res.reasonable === false && !E.isAbusive(ff, raw)) ff.alive = false;
    const v = E.checkVictory(g);
    if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; }
    else E.checkElimination(g);
  });
}

const g4 = { own: 0, port: 0, gold: 0, weapon: 0, silver: 0, all: 0 };
const avg = { own: 0, gold: 0, weapon: 0, silver: 0, prestige: 0 };
let mWins = 0;
const wins = {}; E.FKEYS.forEach((f) => { wins[f] = 0; });

for (let i = 0; i < N; i++) {
  const g = E.createGame(); g.status = 'PLAYING';
  for (let r = 0; r < 30; r++) {
    aiWishPhase(g);
    if (g.status !== 'PLAYING') break;
    const acts = {};
    E.FKEYS.forEach((f) => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, acts);
    if (g.status !== 'PLAYING') break;
  }
  if (g.winner) wins[g.winner]++;
  if (g.winner === 'merchant') mWins++;
  const m = g.factions.merchant;
  const own = E.ownedSites(g, 'merchant', false).length;
  const port = g.sites.find((s) => s.id === 'port').owner === 'merchant';
  avg.own += own; avg.gold += m.gold; avg.weapon += m.weapon; avg.silver += (m.silver || 0); avg.prestige += m.prestige;
  if (own >= 4) g4.own++;
  if (port) g4.port++;
  if (m.gold >= 430) g4.gold++;
  if (m.weapon >= 480) g4.weapon++;
  if ((m.silver || 0) >= 18) g4.silver++;
  if (own >= 4 && port && m.gold >= 430 && m.weapon >= 480 && (m.silver || 0) >= 18) g4.all++;
}

const pc = (x) => (x / N * 100).toFixed(1) + '%';
console.log('===== ' + N + ' 局 · 许愿' + (WISH_RATE === 0 ? '【关】' : '【开】') + ' =====');
console.log('商盟 四条条款的达成率：');
console.log('  占 ≥4 城（含商港）  ' + pc(g4.own) + ' / 商港 ' + pc(g4.port));
console.log('  金 ≥ 430           ' + pc(g4.gold));
console.log('  武 ≥ 480           ' + pc(g4.weapon));
console.log('  银票 ≥ 18          ' + pc(g4.silver));
console.log('  ★ 四条同时满足      ' + pc(g4.all) + '   ← 这是它的胜线');
console.log('');
console.log('商盟终局均值：地盘 ' + (avg.own / N).toFixed(2) + ' ｜ 金 ' + Math.round(avg.gold / N)
  + ' ｜ 武 ' + Math.round(avg.weapon / N) + ' ｜ 银票 ' + (avg.silver / N).toFixed(2)
  + ' ｜ 声望 ' + Math.round(avg.prestige / N));
console.log('');
console.log('胜率：' + E.FKEYS.map((f) => f + ' ' + pc(wins[f])).join('  '));
