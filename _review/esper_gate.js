// 异能者胜线诊断：它到底卡在「秘境≥3」还是「精神上限≥150」还是「时间不够」？
//   用法：node _review/esper_gate.js [局数]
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

const gate = { sec3: 0, sp150: 0, both: 0 };
const avg = { secrets: 0, spirit: 0, own: 0, rounds: 0 };
const wins = {}; E.FKEYS.forEach((f) => { wins[f] = 0; });

for (let i = 0; i < N; i++) {
  const g = E.createGame(); g.status = 'PLAYING';
  let rounds = 0;
  for (let r = 0; r < 30; r++) {
    aiWishPhase(g);
    if (g.status !== 'PLAYING') break;
    const acts = {};
    E.FKEYS.forEach((f) => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, acts);
    rounds = g.round;
    if (g.status !== 'PLAYING') break;
  }
  if (g.winner) wins[g.winner]++;
  const e = g.factions.esper;
  const sec = g.sites.filter((s) => s.secret && s.owner === 'esper').length;
  avg.secrets += sec; avg.spirit += e.spiritMax; avg.own += E.ownedSites(g, 'esper', false).length; avg.rounds += rounds;
  if (sec >= 3) gate.sec3++;
  if (e.spiritMax >= 150) gate.sp150++;
  if (sec >= 3 && e.spiritMax >= 150) gate.both++;
}

const pc = (x) => (x / N * 100).toFixed(1) + '%';
console.log('===== ' + N + ' 局 · 许愿' + (WISH_RATE === 0 ? '【关】' : '【开】') + ' =====');
console.log('异能者胜线条款：');
console.log('  秘境 ≥ 3      ' + pc(gate.sec3));
console.log('  精神上限 ≥ 150 ' + pc(gate.sp150));
console.log('  ★ 两者同时     ' + pc(gate.both));
console.log('  终局均值：秘境 ' + (avg.secrets / N).toFixed(2) + ' ｜ 精神上限 ' + Math.round(avg.spirit / N)
  + ' ｜ 地盘 ' + (avg.own / N).toFixed(2) + ' ｜ 结束回合 ' + (avg.rounds / N).toFixed(1));
console.log('');
console.log('胜率：' + E.FKEYS.map((f) => f + ' ' + pc(wins[f])).join('  '));
