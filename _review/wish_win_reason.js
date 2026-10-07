// 诊断：许愿让商盟（以及其他势力）靠什么赢？
//   统计「胜局的胜利理由分布」+「终局关键指标」，并对照开关许愿的两组。
//   用法：node _review/wish_win_reason.js [局数]
const E = require('../engine');
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const WISH_RATE = Number(process.env.LSWF_WISH_RATE != null ? process.env.LSWF_WISH_RATE : 0.25);
const N = Number(process.argv[2] || 300);

const wins = {}; E.FKEYS.forEach((f) => { wins[f] = { n: 0, byCond: 0, byScore: 0, reasons: {} }; });
const end = {}; E.FKEYS.forEach((f) => { end[f] = { own: 0, gold: 0, weapon: 0, silver: 0, prestige: 0, vassals: 0, sites5: 0 }; });
let vassalFromWish = 0;
let totalVassals = 0;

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
    const before = Object.keys(g.vassal).filter((k) => g.vassal[k] === f).length;
    let res;
    if (E.isAbusive(ff, raw)) { E.mergeFaction(g, f); res = { reasonable: false, lines: [] }; }
    else res = E.resolveWishByGM(g, f, raw);
    const after = Object.keys(g.vassal).filter((k) => g.vassal[k] === f).length;
    vassalFromWish += Math.max(0, after - before);
    res.lines.forEach((l) => g.log.push(l));
    if (res.reasonable === false && !E.isAbusive(ff, raw)) ff.alive = false;
    const v = E.checkVictory(g);
    if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; }
    else E.checkElimination(g);
  });
}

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
  if (g.winner) {
    const w = wins[g.winner];
    w.n++;
    const r = String(g.winReason || '');
    w.reasons[r] = (w.reasons[r] || 0) + 1;
    // 胜利条件的判定：理由里含该势力的专属条款关键词即为「主题条件」，全为综合评分则为「终裁」
    if (/终裁|综合|实力评/.test(r)) w.byScore++;
    else w.byCond++;
  }
  E.FKEYS.forEach((f) => {
    const x = g.factions[f];
    const e = end[f];
    e.own += E.ownedSites(g, f, false).length;
    e.gold += x.gold;
    e.weapon += x.weapon;
    e.silver += (x.silver || 0);
    e.prestige += x.prestige;
    e.vassals += Object.keys(g.vassal).filter((k) => g.vassal[k] === f).length;
  });
  totalVassals += Object.keys(g.vassal).filter((k) => g.vassal[k] && g.vassal[k]).length;
}

console.log('===== ' + N + ' 局 · 许愿=' + (WISH_RATE === 0 ? '关' : '开') + ' =====');
console.log('');
console.log('胜局构成：');
E.FKEYS.forEach((f) => {
  const w = wins[f];
  if (!w.n) { console.log('  ' + NM[f].padEnd(6) + ' 0 胜'); return; }
  console.log('  ' + NM[f].padEnd(6) + ' ' + w.n + ' 胜 | 靠主题条件 ' + w.byCond + ' (' + (w.byCond / w.n * 100).toFixed(0) + '%)'
    + ' | 靠终裁 ' + w.byScore + ' (' + (w.byScore / w.n * 100).toFixed(0) + '%)');
  Object.entries(w.reasons).sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([k, v]) => {
    console.log('        · ' + v + '× ' + k.slice(0, 44));
  });
});
console.log('');
console.log('终局平均指标（含未获胜者）：');
console.log('势力     地盘   金     武     银票   声望   附庸数');
E.FKEYS.forEach((f) => {
  const e = end[f];
  console.log('  ' + NM[f].padEnd(6)
    + (e.own / N).toFixed(2).padStart(6)
    + Math.round(e.gold / N).toString().padStart(7)
    + Math.round(e.weapon / N).toString().padStart(7)
    + (e.silver / N).toFixed(2).padStart(7)
    + Math.round(e.prestige / N).toString().padStart(7)
    + (e.vassals / N).toFixed(2).padStart(8));
});
console.log('');
console.log('许愿直接造成的「附庸化」次数/局：' + (vassalFromWish / N).toFixed(2));
