// 从 engine.js 抽取规则数据，产出 data/rulebook.json —— 规则数值的唯一来源。
//
// 为什么需要它：离线模式要在 Godot 里跑规则，如果 GDScript 侧自己手抄一份数值，
// 两边必然分叉（改了一边忘了另一边）。本脚本把数值**自动抽取**出来，
// JS 与 GDScript 同读这一份，于是"两边一致"是构造上成立的，而不是靠人记得同步。
//
// 改数值的正确姿势：改 engine.js → 重跑本脚本 → 两侧同时生效。
//
// 用法:
//   node tools/extract_rulebook.js [engine.js 路径] [输出 json 路径]

const fs = require('fs');
const path = require('path');
const os = require('os');

const enginePath = process.argv[2] || path.resolve(__dirname, '..', '..', 'engine.js');
const outPath = process.argv[3] || path.resolve(__dirname, '..', 'data', 'rulebook.json');

if (!fs.existsSync(enginePath)) {
  console.error('找不到 engine.js：' + enginePath);
  process.exit(1);
}

const src = fs.readFileSync(enginePath, 'utf8');

// engine.js 是纯逻辑、无 require，所以复制一份并追加导出即可拿到内部常量。
const tmpPath = path.join(os.tmpdir(), 'lswf_rulebook_' + process.pid + '.js');
fs.writeFileSync(tmpPath, src + '\nmodule.exports.__RULES = { FACTIONS, FKEYS, SITES, EVENTS, createGame, ACTION_COST };\n', 'utf8');
let R;
try {
  R = require(tmpPath).__RULES;
} finally {
  fs.unlinkSync(tmpPath);
}

// EVENTS 在 engine.js 里是可执行闭包（apply: f => {...}），无法直接序列化。
// 这里用「拿一个各资源都相等的沙包跑一遍、看哪个字段变了、变了多少」的方式反解出效果，
// 而不是把 6 条事件手抄一遍 —— 手抄就会分叉。
const events = R.EVENTS.map((e) => {
  const probe = { pop: 1000, food: 1000, weapon: 1000, gold: 1000, prestige: 1000 };
  const before = { ...probe };
  e.apply(probe);
  let res = null;
  let v = 0;
  for (const k of Object.keys(before)) {
    if (probe[k] !== before[k]) {
      if (res !== null) { console.error('事件「' + e.text + '」改动了多个字段，需人工确认'); }
      res = k;
      v = probe[k] - before[k];
    }
  }
  if (res === null) { console.error('事件「' + e.text + '」未产生任何效果'); }
  return { text: e.text, res, v };
});

// 行动点价目表：engine.js 已将其收敛为唯一定义 ACTION_COST（此前 applyActions / validateActions /
//   index.html 各写一份，且已经互相漂移）。这里直接读该常量，**不再用正则匹配源码字面量** ——
//   正则会在常量被重构时静默失效（本脚本曾因引擎改名为 actionCost() 而抽出空表，
//   幸好有"价目表为空"的自检才没把空表写进 GDScript）。
const actionCost = R.ACTION_COST || {};
const actionCostTypes = Object.keys(actionCost);
if (!actionCostTypes.length) {
  console.error('错误：未能从 engine.js 取到 ACTION_COST —— 抽取脚本与引擎已脱节，拒绝写出空表。');
  process.exit(1);
}
const badCost = actionCostTypes.filter((t) => typeof actionCost[t] !== 'number' || actionCost[t] <= 0);
if (badCost.length) {
  console.error('错误：ACTION_COST 中这些动作的耗费不是正整数：' + badCost.join(', '));
  process.exit(1);
}

// 开局布局与「本据根基」防御：engine.js 里是一串硬编码的「某据点归某方」赋值，
//   且历史上出现过同一据点被连赋两次（后写覆盖前者，导致土匪开局只有 2 城）的 bug。
//   这里用「跑一遍 createGame 再读结果」的方式抽取，而不是把 16 行赋值手抄一遍 —— 手抄必然分叉。
const probeGame = R.createGame();
const initialSites = {};
for (const s of probeGame.sites) {
  initialSites[s.id] = {
    owner: s.owner === undefined ? null : s.owner,
    settled: s.settled || 0,
    settledBase: s.settledBase || 0,
  };
}
const ownerTally = {};
for (const k of R.FKEYS) ownerTally[k] = 0;
let neutralCount = 0;
for (const id of Object.keys(initialSites)) {
  const o = initialSites[id].owner;
  if (o === null) neutralCount += 1;
  else ownerTally[o] = (ownerTally[o] || 0) + 1;
}

const book = {
  version: 1,
  generatedFrom: path.basename(enginePath),
  factionKeys: R.FKEYS,
  factions: R.FACTIONS,
  sites: R.SITES,
  initialSites,
  events,
  actionCost,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(book, null, 2) + '\n', 'utf8');

console.log('已写出 ' + outPath);
console.log('  势力 ' + R.FKEYS.length + ' 方：' + R.FKEYS.join(', '));
console.log('  据点 ' + R.SITES.length + ' 处，其中秘境 ' + R.SITES.filter((s) => s.secret).length + ' 处');
console.log('  开局布局：' + R.FKEYS.map((k) => k + '=' + (ownerTally[k] || 0)).join(' ') + ' 无主=' + neutralCount);
console.log('  事件 ' + events.length + ' 条：' + events.map((e) => e.res + (e.v >= 0 ? '+' : '') + e.v).join(' '));
console.log('  行动点价目：' + actionCostTypes.map((t) => t + '=' + actionCost[t]).join(' '));
if (neutralCount === 0) {
  console.log('  警告：没有任何无主地 —— 开局布局可能被改动，请确认这是有意的。');
}
for (const k of R.FKEYS) {
  if ((ownerTally[k] || 0) === 0) {
    console.log('  警告：势力 ' + k + ' 开局没有任何据点 —— 请确认这是有意的。');
  }
}
