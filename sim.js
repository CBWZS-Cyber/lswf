// 正确的全 AI 自走模拟（每方都调 aiActions，模拟服务端 doResolve）
// 用法：
//   node sim.js            -> 默认 500 局，输出胜率总表
//   node sim.js 1000       -> 指定局数
//   node sim.js 500 -v     -> 附带每方终态诊断（地盘/关键数值 平均值）
const E = require('./engine');
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

// AI 许愿频率（与 server.js 的 beginRound 同口径）。LSWF_WISH_RATE=0 可关闭 → 用于 A/B 对照
const WISH_RATE = Number(process.env.LSWF_WISH_RATE != null ? process.env.LSWF_WISH_RATE : 0.25);
const stats = { wishes: 0, abuse: 0 };

// 回合开始前的 AI 许愿阶段（对应服务端 beginRound 的人机许愿）。
//   没有这一段，sim 永远测不到许愿 —— 任何许愿改动都只能盲调（这正是本轮 S 项要解决的问题）。
function aiWishPhase(g) {
  if (g.round < 1 || g.status !== 'PLAYING') return;   // 第 2 回合起，与 server 的 round >= 2 同口径
  E.FKEYS.forEach(f => {
    if (g.status !== 'PLAYING') return;
    const ff = g.factions[f];
    if (ff.alive === false || ff.pop <= 0) return;
    if ((ff.wishQuota || 0) <= 0) return;
    if (Math.random() >= WISH_RATE) return;

    const raw = E.aiWishText(f);
    if (!E.consumeWish(ff)) return;
    stats.wishes++;
    g.log.push(`【许愿】${ff.name}向天道祈愿：${raw}`);
    let res;
    if (E.isAbusive(ff, raw)) {
      const lines = [`【天道公断】${ff.name}妄言「${raw}」，妄图一举定乾坤，过于狂悖，不合天理！`];
      E.mergeFaction(g, f).forEach(l => lines.push(l));
      res = { reasonable: false, lines };
      stats.abuse++;
    } else {
      res = E.resolveWishByGM(g, f, raw);
    }
    res.lines.forEach(l => g.log.push(l));
    if (!res.reasonable) {
      ff.alive = false; ff.eliminatedAt = g.round; ff.eliminatedReason = '许愿狂悖，势力并入最强';
    }
    const v = E.checkVictory(g);
    if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; g.log.push(`★ ${g.factions[v.w].name} 胜利：${v.r}`); }
    else E.checkElimination(g);
  });
}

function runOne(maxR = 30) {
  const g = E.createGame(); g.status = 'PLAYING';
  for (let r = 0; r < maxR; r++) {
    aiWishPhase(g);
    if (g.status !== 'PLAYING') break;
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
if (WISH_RATE > 0) {
  console.log('  许愿：每局 ' + (stats.wishes / N).toFixed(2) + ' 次（AI 许愿率 ' + WISH_RATE + '），其中狂悖 ' + (stats.abuse / N).toFixed(2) + ' 次');
} else {
  console.log('  许愿：已关闭（LSWF_WISH_RATE=0）');
}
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
