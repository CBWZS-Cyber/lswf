// 归因：许愿到底给各势力送了多少资源？为什么商盟胜率会被抬到 60%？
//   不猜，直接在每个势力的许愿调用前后 diff 资源，累加统计。
//   用法：node _review/wish_attrib.js [局数]
const E = require('../engine');
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const WISH_RATE = Number(process.env.LSWF_WISH_RATE != null ? process.env.LSWF_WISH_RATE : 0.25);
const N = Number(process.argv[2] || 300);

const acc = {};
E.FKEYS.forEach((f) => {
  acc[f] = { wishes: 0, types: {}, gold: 0, food: 0, weapon: 0, prestige: 0, spiritMax: 0, pop: 0 };
});

function snap(g, fac) {
  const x = g.factions[fac];
  return { pop: x.pop, food: x.food, weapon: x.weapon, gold: x.gold, prestige: x.prestige, spiritMax: x.spiritMax };
}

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
    const b = snap(g, f);
    let res;
    if (E.isAbusive(ff, raw)) {
      E.mergeFaction(g, f);
      res = { reasonable: false, lines: [], type: 'abuse' };
    } else {
      res = E.resolveWishByGM(g, f, raw);
    }
    if (res.reasonable === false && !E.isAbusive(ff, raw)) {
      ff.alive = false;
    }
    const a = snap(g, f);
    acc[f].wishes++;
    const t = res.type || (E.isAbusive(ff, raw) ? 'abuse' : 'poetic');
    acc[f].types[t] = (acc[f].types[t] || 0) + 1;
    acc[f].gold += a.gold - b.gold;
    acc[f].food += a.food - b.food;
    acc[f].weapon += a.weapon - b.weapon;
    acc[f].prestige += a.prestige - b.prestige;
    acc[f].spiritMax += a.spiritMax - b.spiritMax;
    acc[f].pop += a.pop - b.pop;
    const v = E.checkVictory(g);
    if (v) { g.status = 'OVER'; g.winner = v.w; }
    else E.checkElimination(g);
  });
}

const wins = {}; E.FKEYS.forEach((f) => { wins[f] = 0; });
let merchantWinWithGoldFromWish = 0;
let merchantWins = 0;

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
  if (g.winner === 'merchant') merchantWins++;
}

console.log('===== ' + N + ' 局：许愿资源归因 =====');
console.log('');
console.log('势力    许愿次数  局均    金     粮     武    声望   精神上限  人口');
E.FKEYS.forEach((f) => {
  const a = acc[f];
  console.log(
    NM[f].padEnd(6) +
    String(a.wishes).padStart(7) + '  ' +
    (a.wishes / N).toFixed(2).padStart(5) + '  ' +
    Math.round(a.gold / N).toString().padStart(6) +
    Math.round(a.food / N).toString().padStart(7) +
    Math.round(a.weapon / N).toString().padStart(7) +
    Math.round(a.prestige / N).toString().padStart(6) +
    Math.round(a.spiritMax / N).toString().padStart(9) +
    Math.round(a.pop / N).toString().padStart(7)
  );
});
console.log('');
console.log('许愿类型分布：');
E.FKEYS.forEach((f) => {
  const t = acc[f].types;
  const s = Object.entries(t).sort((x, y) => y[1] - x[1]).map(([k, v]) => k + '×' + v).join(' ');
  console.log('  ' + NM[f].padEnd(6) + s);
});
console.log('');
console.log('胜率：' + E.FKEYS.map((f) => NM[f] + ' ' + (wins[f] / N * 100).toFixed(1) + '%').join('  '));
console.log('');
console.log('对照：商盟胜线要求「金 ≥ 430」；上表商盟「局均金」= ' + Math.round(acc.merchant.gold / N)
  + '（仅来自许愿的部分，不含产出与练兵消耗）');
