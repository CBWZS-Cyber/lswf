// 许愿·正则版「留出集」验证（hold-out）
//   目的：前两组语料是我用来调词表的，拿它们报准确率等于自己考自己。
//        本组用例是**调词时没有参照过**的新说法，用来量真实泛化水位。
//   纪律：本组结果**不再回头补词**（否则又变成过拟合），只作为「已知局限」如实报告。
//   用法：node _review/wish_holdout.js
const fs = require('fs');
const path = require('path');
const E = require('../engine');

// [势力, 说法, 期望类别（null = 允许多种合理归类）]
const CASES = [
  ['civilian', '给我加点兵', 'arms'],
  ['merchant', '我想多要点钱', 'gold'],
  ['civilian', '帮我把粮食补满', 'food'],
  ['bandit', '把那个城打下来', 'seize'],
  ['civilian', '强化防御工事', 'fort'],
  ['civilian', '帮我守住家业', 'fort'],
  ['esper', '让他们都听我的', 'vassalize_all'],
  ['royalist', '和保皇党和平相处', null],
  ['merchant', '每二十粮换十金', 'convert'],
  ['bandit', '我想把地盘扩大', 'seize'],
  ['bandit', '隔壁那块地我要了', 'seize'],
  ['civilian', '教训一下土匪', null],
  ['esper', '让土匪吃点苦头', null],
  ['civilian', '多给我些人口', null],
  ['civilian', '怎么才能赢', null],
];

function fresh() { const g = E.createGame(); g.status = 'PLAYING'; return g; }

const rows = [];
for (const [fac, text, expect] of CASES) {
  const g = fresh();
  const res = E.resolveWishByGM(g, fac, text);
  const ok = expect === null ? null : (Array.isArray(expect) ? expect.includes(res.type) : res.type === expect);
  rows.push({ text, expect: expect === null ? '(任意)' : (Array.isArray(expect) ? expect.join('|') : expect), got: res.type, ok, brief: res.lines.map((l) => l.replace(/^【[^】]*】/, '').trim()).join(' | ').slice(0, 70) });
}

const L = [];
const p = (s) => L.push(s);
p('══════ 留出集（调词时未见过的说法）· 泛化验证 ══════');
p('');
p('  ' + '说法'.padEnd(20) + '期望'.padEnd(14) + '实际'.padEnd(14) + '判定');
p('  ' + '─'.repeat(70));
let hit = 0, miss = 0, soft = 0;
for (const r of rows) {
  const mark = r.ok === null ? '—      ' : (r.ok ? '✓ 命中 ' : '✗ 未覆盖');
  if (r.ok === null) soft++; else if (r.ok) hit++; else miss++;
  p('  ' + r.text.padEnd(20) + r.expect.padEnd(14) + r.got.padEnd(14) + mark);
}
p('');
p('  留出集命中：' + hit + ' / 未覆盖 ' + miss + ' = ' + (hit / (hit + miss) * 100).toFixed(1) + '%（含糊不计 ' + soft + ' 条）');
p('');
p('【未覆盖明细 —— 正则版的能力边界，不再回头补词】');
p('');
for (const r of rows) { if (r.ok === false) { p('  ✗「' + r.text + '」期望 ' + r.expect + '，实为 ' + r.got); p('      → ' + r.brief); } }

const out = L.join('\n');
fs.writeFileSync(path.join(__dirname, 'wish-holdout.txt'), out, 'utf8');
console.log(out);
