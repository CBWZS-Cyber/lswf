// diag2.js —— 地图稳定性：易主是否导致防御永久塌陷（正反馈）
const path = require('path');
const E = require('./engine_probe.js');
const I = E.__internals;
const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const out = []; const p = (...a) => out.push(a.join(' '));

const N = 200;
let totalChanges = 0, softSites = 0, sitesTotal = 0, defenseSum = 0, ownedCount = 0;
const changesHist = {};
let captureCount = { royalist: 0, civilian: 0, bandit: 0, esper: 0, merchant: 0 };

for (let i = 0; i < N; i++) {
  const g = E.createGame(); g.status = 'PLAYING';
  const changes = {}; g.sites.forEach(s => changes[s.id] = 0);
  let prev = {}; g.sites.forEach(s => prev[s.id] = s.owner);
  for (let r = 0; r < 30; r++) {
    const acts = {};
    F5.forEach(f => { acts[f] = g.factions[f].alive === false ? [] : E.aiActions(g, f); });
    E.resolveRound(g, acts);
    g.sites.forEach(s => { if (s.owner !== prev[s.id]) { changes[s.id]++; prev[s.id] = s.owner; } });
    if (g.status !== 'PLAYING') break;
  }
  let n = 0;
  g.sites.forEach(s => {
    n += changes[s.id];
    changesHist[changes[s.id]] = (changesHist[changes[s.id]] || 0) + 1;
    if (s.settledBase === 0) softSites++;
    sitesTotal++;
    if (s.owner) { defenseSum += I.siteDef(s); ownedCount++; }
  });
  totalChanges += n;
}

p('样本: ' + N + ' 局，每局 16 座据点');
p('');
p('■ 据点易主次数分布（' + sitesTotal + ' 个据点·局）');
Object.entries(changesHist).sort((a, b) => a[0] - b[0]).forEach(([k, v]) =>
  p('   易主 ' + String(k).padStart(2) + ' 次: ' + String(v).padStart(5) + '  (' + (v / sitesTotal * 100).toFixed(1).padStart(5) + '%)  ' + '█'.repeat(Math.round(v / sitesTotal * 60))));
p('');
p('■ 平均每局据点易主总次数: ' + (totalChanges / N).toFixed(1) + ' 次（16 座城，即每城平均易手 ' + (totalChanges / sitesTotal).toFixed(2) + ' 次）');
p('■ 终局时【已失去旧据根基 settledBase=0】的据点占比: ' + (softSites / sitesTotal * 100).toFixed(1) + '%');
p('');
p('■ 防御对照');
const g0 = E.createGame();
const owned0 = g0.sites.filter(s => s.owner);
p('   开局: 有主据点平均防御 = ' + (owned0.reduce((a, s) => a + I.siteDef(s), 0) / owned0.length).toFixed(0) +
  '（含 settledBase=140 的旧据根基）');
p('   终局: 有主据点平均防御 = ' + (defenseSum / ownedCount).toFixed(0) +
  '（多数已易主，根基归零，仅剩 12~25 的临时加固）');
p('');
p('■ 结论');
p('   settledBase 一旦易主即永归零（engine.js 第113行 capture()），而新占之地的 settled');
p('   只能靠 held*5 长到上限 25（第492行）—— 与旧据的 140 相差 115。');
p('   因此：破防一次 → 该城永久变软 → 变成反复易手的乒乓城 → 全图防御在中盘整体塌陷。');
p('   这是一个正反馈：谁先打开缺口，谁就能靠反复占城持续收割（保皇党每占一城 +2 声望）。');
p('   表现上就是——胜率对行动顺序极度敏感（实测 15% ↔ 99.5%），平衡处于刀尖上。');

require('fs').writeFileSync(path.join(__dirname, 'diag2-output.txt'), out.join('\n'), 'utf8');
console.log(out.join('\n'));
