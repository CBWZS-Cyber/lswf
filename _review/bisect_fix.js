// 逐项定位：把「本轮修复」拆成独立变量，各自单独应用，量化每一项对平衡的贡献。
// 方法：从 pristine/engine.js（原始）出发，每次只应用一组替换，写临时引擎并跑 N 局。
//   —— 不做单变量对照，就无法判断 8 项修复里哪一项导致了土匪 13.8% -> 2.3%。
// 用法：node bisect_fix.js [局数]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, '_bisect');
fs.mkdirSync(OUT, { recursive: true });
const PRISTINE = fs.readFileSync(path.join(ROOT, '_review', 'pristine', 'engine.js'), 'utf8');

// 每组 = 一个可独立评估的修复单元（组内多项是同一目的的不可分基础设施）
const GROUPS = [
  {
    id: 'A_deepcopy', name: 'A 深拷贝 output（防跨局产出污染）',
    pairs: [['{ ...s, owner: null, defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }',
             '{ ...s, output: { ...s.output }, owner: null, defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }']],
  },
  {
    id: 'B_siege', name: 'B 围城机制（siege 不再自我抵消 + 磨损永久化）',
    pairs: [
      ['defBonus: 0, baseDef: s.defense, inst: -1, siege: 0 }',
       'defBonus: 0, defPerm: 0, baseDef: s.defense, inst: -1, siege: 0, siegeAt: -1 }'],
      ['function siteDef(s) { return s.baseDef + (s.defBonus || 0) + (s.settled || 0); }',
       'function siteDef(s) { return s.baseDef + (s.defBonus || 0) + (s.settled || 0) + (s.defPerm || 0); }'],
      ['s.siege = (s.siege || 0) + 1;\n          s.defBonus -= 5; f.pop -= 30;',
       's.siege = (s.siege || 0) + 1;\n          s.siegeAt = g.round; s.defPerm = (s.defPerm || 0) - 5; f.pop -= 30;'],
      ['s.siege = (s.siege || 0) + 1; s.defBonus -= 5;',
       's.siege = (s.siege || 0) + 1; s.siegeAt = g.round; s.defPerm = (s.defPerm || 0) - 5;'],
      ['if (s.siege > 0) s.siege -= 1;', 'if (s.siege > 0 && s.siegeAt !== g.round) s.siege -= 1;'],
    ],
  },
  {
    id: 'C_northfort', name: 'C 北关驿归土匪（土匪开局 3 城）',
    pairs: [["  sites.find(s => s.id === 'north_fort').owner = 'royalist';     // 保皇党：旧都 + 西风关 + 北关驿（法统与武备）\n", '']],
  },
  {
    id: 'D_merchant', name: 'D 商盟死三元（兵足后改攒金）',
    pairs: [["    while (ap >= 1) { acts.push({ type: (f.food < f.pop * 0.15) ? 'produce' : (f.weapon < 480 ? 'train' : (f.pop < 150 ? 'recruit' : 'train')) }); ap -= 1; }",
             "    while (ap >= 1) {\n      if (f.food < f.pop * 0.35) acts.push({ type: 'produce' });\n      else if (f.weapon < 480) acts.push({ type: 'train' });\n      else if (f.pop < 260) acts.push({ type: 'recruit' });\n      else { const w = pickMyWeakest(); acts.push(w ? { type: 'defend', site: w } : { type: 'produce' }); }\n      ap -= 1;\n    }"]],
  },
  {
    id: 'E_royalist_ai', name: 'E 保皇党 AI 改练兵（不再白雇兵）',
    pairs: [["      else if (f.gold >= 90 && f.weapon < 260) acts.push({ type: 'hire' });\n      else if (f.weapon < 130) acts.push({ type: 'train' });\n      else acts.push({ type: 'train' });",
             "      else acts.push({ type: 'train' });"]],
  },
  {
    id: 'F_hire_guard', name: 'F hire 限商盟专属（服务端/引擎校验）',
    pairs: [["    else if (a.type === 'hire') {\n", "    else if (a.type === 'hire') {\n      if (fac !== 'merchant') continue;\n"]],
  },
];

const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const NM = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

function applyPairs(src, pairs) {
  let out = src;
  for (const [from, to] of pairs) {
    if (!out.includes(from)) throw new Error('锚点未命中: ' + JSON.stringify(from.slice(0, 70)));
    out = out.replace(from, to);
  }
  return out;
}

function runSim(E, N) {
  const win = {}; F5.forEach(f => win[f] = 0);
  let roundSum = 0;
  for (let i = 0; i < N; i++) {
    const g = E.createGame(); g.status = 'PLAYING';
    for (let r = 0; r < 30; r++) {
      const acts = {};
      E.FKEYS.forEach(f => { acts[f] = (g.factions[f].alive === false) ? [] : E.aiActions(g, f); });
      E.resolveRound(g, acts);
      if (g.status !== 'PLAYING') break;
    }
    if (g.winner) win[g.winner]++;
    roundSum += g.round;
  }
  return { win, avgRound: roundSum / N };
}

const N = parseInt(process.argv[2] || '400', 10);
const rows = [];

function measure(label, enginePath) {
  delete require.cache[require.resolve(enginePath)];
  const E = require(enginePath);
  const { win, avgRound } = runSim(E, N);
  rows.push({ label, win, avgRound });
  process.stderr.write('  完成 ' + label + '\n');
}

// 【关键前提】跨局污染（浅拷贝 output）会让"每一局"的据点初始产出被上一局的建造抬高，
//   使 A/B 对照彻底失真——污染程度取决于该变体发生多少次 build，于是各变体根本不可比。
//   故先把「深拷贝」提为公共基线，其余各组一律基于它评估。
const BASE = applyPairs(PRISTINE, GROUPS[0].pairs);
const basePath = path.join(OUT, 'base_deepcopy.js');
fs.writeFileSync(basePath, BASE);
measure('基线 = 原始 + 深拷贝修复', basePath);

// 噪声估计：同内容的第二份副本（各自独立的模块实例，互不污染）
const basePath2 = path.join(OUT, 'base_deepcopy_noise.js');
fs.writeFileSync(basePath2, BASE);
measure('基线（同内容副本，用于估计噪声）', basePath2);

// 逐组单独应用（均建立在 BASE 之上）
for (const g of GROUPS) {
  if (g.id === 'A_deepcopy') continue;
  const text = applyPairs(BASE, g.pairs);
  const p = path.join(OUT, g.id + '.js');
  fs.writeFileSync(p, text);
  measure(g.name, p);
}

// 全修复：直接用当前 engine.js
measure('★ 全修复（当前 engine.js）', path.join(ROOT, 'engine.js'));

console.log('\n===== 逐项贡献对照（每组单独应用，' + N + ' 局）=====');
const head = '变体'.padEnd(42) + F5.map(f => NM[f].padStart(7)).join('') + '  均回合';
console.log(head);
console.log('-'.repeat(head.length));
for (const r of rows) {
  console.log(r.label.padEnd(40) + '  ' + F5.map(f => ((r.win[f] || 0) * 100 / N).toFixed(1).padStart(5) + '%').join('  ') + '   ' + r.avgRound.toFixed(1));
}
console.log('\n（若某项单独应用无明显变化，说明它只在特定条件下才起作用；若某项单独就撬动平衡，则它是本次的主要变量。）');
