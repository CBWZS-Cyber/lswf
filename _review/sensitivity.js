// 敏感度实验：只做"纯数值微扰"（不修任何 bug、不改任何机制），
//   看 ±2~5% 的初始值变动会造成多大的胜率重排。
//   目的：判断这套数值是处在"稳健平衡区"还是"混沌放大区"——后者意味着任何修复都会重排全局，
//   作者用 500 局 sim.js 调出的"平衡"在新改动面前必然失效。
// 用法：node sensitivity.js [局数]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, '_sensitivity');
fs.mkdirSync(OUT, { recursive: true });
// 以「原始 + 深拷贝修复」为基线，排除跨局污染对实验的干扰
let BASE = fs.readFileSync(path.join(ROOT, '_review', 'pristine', 'engine.js'), 'utf8');
BASE = BASE.replace('{ ...s, owner: null, defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }',
                    '{ ...s, output: { ...s.output }, owner: null, defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }');

const CASES = [
  ['基准（无扰动）', []],
  ['平民人口 400→410（+2.5%）', [["civilian: { name: '平民', pop: 400,", "civilian: { name: '平民', pop: 410,"]]],
  ['平民人口 400→500（+25%）', [["civilian: { name: '平民', pop: 400,", "civilian: { name: '平民', pop: 500,"]]],
  ['商盟金 260→270（+3.8%）', [["weapon: 140, gold: 260, prestige: 0", "weapon: 140, gold: 270, prestige: 0"]]],
  ['土匪武 190→200（+5.3%）', [["weapon: 190, gold: 80,", "weapon: 200, gold: 80,"]]],
  ['异能者精神 15→16（+6.7%）', [["ap: 3, spirit: 15, spiritMax: 15 }", "ap: 3, spirit: 16, spiritMax: 16 }"]]],
  ['保皇党金 130→140（+7.7%）', [["weapon: 170, gold: 130, prestige: 10", "weapon: 170, gold: 140, prestige: 10"]]],
];

const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };
const N = parseInt(process.argv[2] || '800', 10);

function runSim(E, n) {
  const win = {}; F5.forEach(f => win[f] = 0);
  for (let i = 0; i < n; i++) {
    const g = E.createGame(); g.status = 'PLAYING';
    for (let r = 0; r < 30; r++) {
      const acts = {};
      E.FKEYS.forEach(f => { acts[f] = (g.factions[f].alive === false) ? [] : E.aiActions(g, f); });
      E.resolveRound(g, acts);
      if (g.status !== 'PLAYING') break;
    }
    if (g.winner) win[g.winner]++;
  }
  return win;
}

const rows = [];
let idx = 0;
for (const [label, pairs] of CASES) {
  let text = BASE;
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error('锚点未命中: ' + from);
    text = text.replace(from, to);
  }
  const p = path.join(OUT, 'case' + (idx++) + '.js');
  fs.writeFileSync(p, text);
  const E = require(p);
  const win = runSim(E, N);
  rows.push({ label, win });
  process.stderr.write('  完成 ' + label + '\n');
}

console.log('\n===== 纯数值微扰的胜率重排（' + N + ' 局）=====');
const head = '扰动'.padEnd(28) + F5.map(f => NM[f].padStart(7)).join('');
console.log(head);
console.log('-'.repeat(head.length));
const base = rows[0].win;
for (const r of rows) {
  const cells = F5.map(f => ((r.win[f] || 0) * 100 / N).toFixed(1).padStart(5) + '%').join('  ');
  let delta = '';
  if (r !== rows[0]) {
    const d = F5.map(f => Math.abs((r.win[f] || 0) - (base[f] || 0)) * 100 / N);
    delta = '   Δmax ' + Math.max(...d).toFixed(1) + 'pt';
  }
  console.log(r.label.padEnd(26) + '  ' + cells + delta);
}
console.log('\n判据：若 +2.5% 的初始值微扰也造成 >10pt 的胜率重排，则该系统处于「混沌放大区」，');
console.log('      任何数值调整（含修 bug）都会重排全局 —— 单点调参不可能收敛。');
