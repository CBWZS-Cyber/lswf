// 正确的全 AI 自走模拟（每方都调 aiActions，模拟服务端 doResolve）
// 用法：
//   node sim.js            -> 默认 500 局，输出胜率总表
//   node sim.js 1000       -> 指定局数
//   node sim.js 500 -v     -> 附带每方终态诊断（地盘/关键数值 平均值）
const E = require('./engine');
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

function runOne(maxR = 30) {
  const g = E.createGame(); g.status = 'PLAYING';
  for (let r = 0; r < maxR; r++) {
    const acts = {};
    E.FKEYS.forEach(f => {
      if (g.factions[f].alive === false) { acts[f] = []; return; }
      acts[f] = E.aiActions(g, f);
    });
    E.resolveRound(g, acts);
    if (g.status !== 'PLAYING') break;
  }
  return g;
}

const N = parseInt(process.argv[2] || '500', 10);
const verbose = process.argv.includes('-v');
const tally = {}; const rounds = []; const winRound = {};
const elimCount = {}; // 势力 -> 出局次数
const endState = {};  // 势力 -> 累加终态
E.FKEYS.forEach(k => { endState[k] = { land: 0, prestige: 0, gold: 0, weapon: 0, spiritMax: 0, pop: 0, n: 0, alive: 0 }; });

for (let n = 0; n < N; n++) {
  const g = runOne();
  const w = g.winner || 'DRAW';
  tally[w] = (tally[w] || 0) + 1; rounds.push(g.round);
  if (w !== 'DRAW') { winRound[w] = (winRound[w] || 0) + g.round; }
  E.FKEYS.forEach(k => {
    const f = g.factions[k];
    const st = endState[k];
    st.land += g.sites.filter(s => s.owner === k).length;
    st.prestige += f.prestige; st.gold += f.gold; st.weapon += f.weapon;
    st.spiritMax += (f.spiritMax || 0); st.pop += f.pop;
    st.n += 1;
    if (f.alive === false) { elimCount[k] = (elimCount[k] || 0) + 1; } else st.alive += 1;
  });
}
const avg = (rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(1);
console.log('===== ' + N + ' 局全AI自走 =====');
Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => {
  const rk = winRound[k] ? (' 均胜回合 ' + (winRound[k] / v).toFixed(1)) : '';
  console.log('  ' + (NM[k] || '平局').padEnd(6) + ' ' + String(v).padStart(4) + '局  ' + (v * 100 / N).toFixed(1).padStart(5) + '%' + rk);
});
console.log('  平均结束回合: ' + avg);
const early = rounds.filter(r => r <= 8).length, mid = rounds.filter(r => r > 8 && r < 20).length, late = rounds.filter(r => r >= 20).length;
console.log('  结束分布: <=8回合 ' + early + '(' + (early * 100 / N).toFixed(0) + '%) | 9-19回合 ' + mid + '(' + (mid * 100 / N).toFixed(0) + '%) | >=20回合 ' + late + '(' + (late * 100 / N).toFixed(0) + '%)');

if (verbose) {
  console.log('\n----- 终态均值（含出局者）-----');
  E.FKEYS.forEach(k => {
    const s = endState[k];
    console.log('  ' + NM[k].padEnd(4) +
      ' 地' + (s.land / s.n).toFixed(2) +
      ' 声望' + (s.prestige / s.n).toFixed(0) +
      ' 金' + (s.gold / s.n).toFixed(0) +
      ' 武' + (s.weapon / s.n).toFixed(0) +
      ' 精神上限' + (s.spiritMax / s.n).toFixed(0) +
      ' 人口' + (s.pop / s.n).toFixed(0) +
      ' 存活率' + (s.alive * 100 / s.n).toFixed(0) + '%');
  });
  console.log('\n----- 出局统计 -----');
  E.FKEYS.forEach(k => console.log('  ' + NM[k].padEnd(4) + ' 出局 ' + (elimCount[k] || 0) + ' 次 (' + ((elimCount[k] || 0) * 100 / N).toFixed(0) + '%)'));
}

function fail(msg) { console.error(msg); process.exit(1); }

module.exports = { runOne };
