// 为「许愿机制怎么改」提供数据：各资源在各阶段的真实水平。
//   用途：判断 ±150 的许愿上限在开局/中期/终局分别相当于百分之多少，
//        以及"用声望当许愿代价"是否可行（声望在各阶段的水平与衰减）。
//   用法：node _review/wish_balance_data.js [局数]
const E = require('../engine');
const N = Number(process.argv[2] || 300);
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const SAMPLES = [1, 6, 12, 18];
const RES = ['pop', 'food', 'weapon', 'gold', 'prestige'];

const acc = {};                      // acc[res][round] = [值...]
for (const r of RES) { acc[r] = {}; for (const s of SAMPLES) acc[r][s] = []; }
const aliveAt = {};                  // 各回合存活势力数
for (const s of SAMPLES) aliveAt[s] = [];
let rounds = [];

function median(a) {
  if (!a.length) return 0;
  const b = a.slice().sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

for (let i = 0; i < N; i++) {
  const g = E.createGame();
  g.status = 'PLAYING';
  for (let r = 1; r <= 20; r++) {
    const a = {};
    F5.forEach((f) => { a[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, a);
    if (SAMPLES.includes(r)) {
      const live = F5.filter((f) => g.factions[f].alive !== false && g.factions[f].pop > 0);
      aliveAt[r].push(live.length);
      for (const k of RES) for (const f of live) acc[k][r].push(g.factions[f][k]);
    }
    if (g.status !== 'PLAYING') { rounds.push(g.round); break; }
    if (r === 20) rounds.push(g.round);
  }
}

const L = [];
const p = (s) => L.push(s);
p('══════ 各资源在各阶段的真实水平（中位数 · ' + N + ' 局） ══════');
p('');
p('  ' + '资源'.padEnd(10) + SAMPLES.map((s) => ('R' + s).padEnd(12)).join('') + '（±150 在 R18 相当于）');
p('  ' + '─'.repeat(72));
for (const k of RES) {
  const meds = SAMPLES.map((s) => median(acc[k][s]));
  const pct = meds[3] > 0 ? Math.round(150 / meds[3] * 100) : 0;
  p('  ' + k.padEnd(10) + meds.map((m) => String(Math.round(m)).padEnd(12)).join('') + pct + '%');
}
p('');
p('  各回合平均存活势力数：' + SAMPLES.map((s) => 'R' + s + '=' + (aliveAt[s].reduce((a, b) => a + b, 0) / aliveAt[s].length).toFixed(2)).join('  '));
p('  平均结束回合：' + (rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(1));
p('');
p('【用声望当"许愿代价"是否可行】');
const pr = SAMPLES.map((s) => median(acc.prestige[s]));
p('  声望中位数：' + SAMPLES.map((s, i) => 'R' + s + '=' + Math.round(pr[i])).join('  '));
p('  各势力胜利所需声望：平民 ≥85 ｜ 保皇党 ≥50（另需 4 城）');
p('  → 若每次许愿扣 12 声望：R12 时中位势力约可许 ' + Math.max(0, Math.floor(pr[2] / 12)) + ' 次（不影响胜线的余量另算）');
p('');
p('【许愿效果相对权重的衰减】');
const gold = SAMPLES.map((s) => median(acc.gold[s]));
p('  以金为例：R1 中位 ' + Math.round(gold[0]) + ' → 一次许愿 +150 等于 +' + (gold[0] ? Math.round(150 / gold[0] * 100) : 0) + '%');
p('           R18 中位 ' + Math.round(gold[3]) + ' → 同样 +150 只剩 +' + (gold[3] ? Math.round(150 / gold[3] * 100) : 0) + '%');
p('  → 固定上限在**前期过强、后期过弱**，这是"限制得死"的量化证据之一。');

const out = L.join('\n');
require('fs').writeFileSync(require('path').join(__dirname, 'wish-balance-data.txt'), out, 'utf8');
console.log(out);
