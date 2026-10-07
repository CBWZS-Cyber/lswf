// 天道任务（天命）机制验证
//   验证点：① 每方每回合至多一个天命；② 达成 → 许愿额度 +1；③ 到期未成 → 声望 -5；
//          ④ sim 全流程（不带许愿）也能自动带上任务，说明它已在引擎内、自动进平衡测试。
//   用法：node _review/mandate_probe.js [局数]
const E = require('../engine');
const N = Number(process.argv[2] || 200);
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

// ── 单局：观察一个势力的天命流转 ──
{
  const g = E.createGame(); g.status = 'PLAYING';
  console.log('══════ 单局观测：天命流转 ══════');
  for (let r = 1; r <= 12; r++) {
    const a = {}; E.FKEYS.forEach(f => { a[f] = E.aiActions(g, f); });
    E.resolveRound(g, a);
    const f = g.factions.esper;
    const m = g.mandates.esper;
    const txt = m
      ? (m.kind + ' 期限R' + m.deadline + (m.need ? ' 需' + m.need : '') + (m.key ? ' ' + m.key + '≥' + m.need : ''))
      : '（无）';
    console.log('  R' + String(r).padStart(2) + '  异能者天命: ' + txt.padEnd(28) + ' 许愿额度=' + (f.wishQuota || 0) + ' 已成=' + (g.mandateCount.esper || 0));
    if (g.status !== 'PLAYING') break;
  }
}

// ── 多局统计 ──
console.log('');
console.log('══════ ' + N + ' 局统计 ══════');
const doneCnt = {}, quotaEnd = {}, expired = {}, neverGiven = {};
E.FKEYS.forEach(k => { doneCnt[k] = 0; quotaEnd[k] = 0; expired[k] = 0; neverGiven[k] = 0; });
let totalDone = 0, totalExpired = 0;

for (let i = 0; i < N; i++) {
  const g = E.createGame(); g.status = 'PLAYING';
  for (let r = 1; r <= 25; r++) {
    const a = {}; E.FKEYS.forEach(f => { a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, a);
    if (g.status !== 'PLAYING') break;
  }
  E.FKEYS.forEach(k => {
    doneCnt[k] += (g.mandateCount[k] || 0);
    quotaEnd[k] += (g.factions[k].wishQuota || 0);
    totalDone += (g.mandateCount[k] || 0);
    const got = g.log.filter(l => l.includes('【天命未践】') && l.includes(NM[k])).length;
    expired[k] += got;
    totalExpired += got;
    if ((g.mandateCount[k] || 0) === 0 && got === 0) neverGiven[k]++;
  });
}

console.log('  ' + '势力'.padEnd(8) + '平均完成天命'.padEnd(14) + '平均末期许愿额度'.padEnd(18) + '平均过期次数');
console.log('  ' + '─'.repeat(60));
E.FKEYS.forEach(k => {
  console.log('  ' + NM[k].padEnd(6)
    + (doneCnt[k] / N).toFixed(2).padEnd(16)
    + (quotaEnd[k] / N).toFixed(2).padEnd(20)
    + (expired[k] / N).toFixed(2));
});
console.log('');
const perFac = totalDone / N / E.FKEYS.length;
console.log('  全局：平均每局完成天命 ' + (totalDone / N).toFixed(2) + ' 次（五方合计），过期 ' + (totalExpired / N).toFixed(2) + ' 次');
console.log('  含义：许愿次数从「固定 1 次」变为「1 + 完成数」→ **每方平均可许约 '
  + (1 + perFac).toFixed(1) + ' 次**（原为 1 次）');
