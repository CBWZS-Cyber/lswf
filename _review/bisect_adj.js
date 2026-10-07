// 逐条定位：4 处邻接回指里，哪一条把平衡撬动了？
//
// 背景：engine.js 的 adj 是有向表，移动判定取「目标据点的 adj」，因此不对称会造成单向通路。
// 修好对称性后实测胜率剧变（异能者 16.8%→40.3%）。本脚本用「单条开关 + 400 局对照」
// 把责任定位到具体那一条，避免"改了 4 行，不知道是哪一行在起作用"。
//
// 用法: node _review/bisect_adj.js [每条件局数]

const E = require('./engine_probe.js');
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

// 4 处「缺失的反向回指」：在 host 的 adj 里补上 guest
const FIXES = [
  { host: 'west_pass', guest: 'watchtower', label: '西风关 ← 烽火台' },
  { host: 'mist_valley', guest: 'east_march', label: '雾隐谷 ← 东境军寨' },
  { host: 'salt_lake', guest: 'jade_spring', label: '盐湖 ← 玉泉' },
  { host: 'wild_field', guest: 'jade_spring', label: '沃野 ← 玉泉' },
];

function applyFix(f, on) {
  const host = E.SITES.find((s) => s.id === f.host);
  const i = host.adj.indexOf(f.guest);
  if (on && i < 0) host.adj.push(f.guest);
  if (!on && i >= 0) host.adj.splice(i, 1);
}

function run(n) {
  const tally = {};
  F5.forEach((f) => { tally[f] = 0; });
  for (let i = 0; i < n; i++) {
    const g = E.createGame(); g.status = 'PLAYING';
    for (let r = 0; r < 30; r++) {
      const acts = {};
      F5.forEach((f) => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
      E.resolveRound(g, acts);
      if (g.status !== 'PLAYING') break;
    }
    if (g.winner) tally[g.winner] += 1;
  }
  return tally;
}

const N = parseInt(process.argv[2] || '400', 10);
FIXES.forEach((f) => applyFix(f, false));   // 先全部关掉 = 原始（不对称）状态

const rows = [];
rows.push({ label: '（原始 · 全不对称）', tally: run(N) });
for (const f of FIXES) {
  applyFix(f, true);
  rows.push({ label: '仅修 ' + f.label, tally: run(N) });
  applyFix(f, false);
}
FIXES.forEach((f) => applyFix(f, true));
rows.push({ label: '四者全修（对称）', tally: run(N) });

console.log(`每条件 ${N} 局\n`);
console.log('条件'.padEnd(22) + F5.map((f) => NM[f].padEnd(9)).join(''));
rows.forEach((r) => {
  console.log(r.label.padEnd(20) + F5.map((f) => ((r.tally[f] || 0) / N * 100).toFixed(1).padStart(6) + '%  ').join(''));
});

const base = rows[0].tally;
console.log('\n相对原始状态的变化（百分点）:');
rows.slice(1, 5).forEach((r) => {
  const delta = F5.map((f) => ((r.tally[f] || 0) - (base[f] || 0)) / N * 100);
  const maxIdx = delta.map(Math.abs).indexOf(Math.max(...delta.map(Math.abs)));
  console.log('  ' + r.label.padEnd(20) + delta.map((d) => (d >= 0 ? '+' : '') + d.toFixed(1)).join(' / ') +
    `　最大影响者：${NM[F5[maxIdx]]}`);
});
