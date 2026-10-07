// 消融：把商盟的 AI 愿望池拆成单类，看哪一类在帮它抢地盘。
//   原理：诊断脚本自己调用 E.aiWishText（走 exports），所以可安全 monkey-patch。
//   用法：node _review/merchant_wish_ablate.js [每组局数]
const E = require('../engine');
const orig = E.aiWishText;
const N = Number(process.argv[2] || 200);
const WISH_RATE = 0.25;

const POOLS = {
  '原版混杂': null,
  '只许「金」': () => '愿金银滚滚，富可敌国',
  '只许「附庸」': () => '愿令土匪俯首称臣，为我驱策',
  '只许「离间」': () => '离间平民与保皇党，专心逐利',
};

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

function run(label, poolFn) {
  E.aiWishText = poolFn
    ? (fac) => (fac === 'merchant' ? poolFn() : orig(fac))
    : orig;
  let mOwn4 = 0, mWin = 0, mOwnSum = 0, othersOwn = 0;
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
    if (g.winner === 'merchant') mWin++;
    const own = E.ownedSites(g, 'merchant', false).length;
    mOwnSum += own;
    if (own >= 4) mOwn4++;
    E.FKEYS.forEach((f) => { if (f !== 'merchant') othersOwn += E.ownedSites(g, f, false).length; });
  }
  E.aiWishText = orig;
  console.log(label.padEnd(12)
    + ' 商盟均地 ' + (mOwnSum / N).toFixed(2)
    + ' | 占≥4城 ' + (mOwn4 / N * 100).toFixed(1) + '%'
    + ' | 商盟胜率 ' + (mWin / N * 100).toFixed(1) + '%'
    + ' | 他方均地 ' + (othersOwn / N / 4).toFixed(2));
}

console.log('===== 商盟愿望池消融（每组 ' + N + ' 局）=====');
Object.entries(POOLS).forEach(([label, fn]) => run(label, fn));
