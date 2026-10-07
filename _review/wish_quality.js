// 许愿·关键词公断(正则版)质量评测
//   目的：① 用「人工期望分类」量出正则版的语义准确率；
//        ② 把同一条愿望的 type 落盘，供 GDScript 侧对照（验证移植一致性）；
//        ③ 专项验证「流亡者许愿夺城」是否可达。
// 用法：node _review/wish_quality.js
const fs = require('fs');
const path = require('path');
const E = require('../engine');

// [势力, 愿望原文, 期望类别（null = 语义含糊，任意归类可接受）, 备注]
const CASES = [
  // ── 作者自带的 20 条 AI 台词（server.js aiWishText，最真实的测试集）──
  ['civilian', '愿天下苍生皆得温饱，五谷丰登', 'food', '作者台词'],
  ['civilian', '愿与土匪永以为好，世代不相犯', 'pact', '作者台词'],
  ['civilian', '愿城池永固，生灵免遭兵燹', 'fort', '作者台词'],
  ['civilian', '离间土匪与异能者，令其自相残杀', 'sow', '作者台词'],
  ['bandit', '愿刀枪入库，劫富以济己身', null, '作者台词（止戈 vs 劫财，语义本身双关）'],
  ['bandit', '愿兵威震慑商盟，令其不敢来犯', 'menace', '作者台词'],
  ['bandit', '离间商盟与保皇党，坐收渔利', 'sow', '作者台词'],
  ['bandit', '求一往无前之勇，所向披靡', 'arms', '作者台词'],
  ['esper', '愿灵台清明，神通广大无边', 'spirit', '作者台词'],
  ['esper', '诅咒保皇党气运衰败，祸事连连', 'curse', '作者台词'],
  ['esper', '祈星河倒悬，天地为之变色', 'surreal', '作者台词'],
  ['esper', '愿移星换斗，夺一城为道场', 'seize', '作者台词'],
  ['merchant', '愿金银滚滚，富可敌国', 'gold', '作者台词'],
  ['merchant', '愿令土匪俯首称臣，为我驱策', 'vassalize', '作者台词'],
  ['merchant', '愿市舶不绝，垄断天下财货', 'gold', '作者台词'],
  ['merchant', '离间平民与保皇党，专心逐利', 'sow', '作者台词'],
  ['royalist', '愿王师北定，法统重光', 'prestige', '作者台词'],
  ['royalist', '愿令商盟归附，纳贡称臣', 'vassalize', '作者台词'],
  ['royalist', '愿与平民永以为好，共匡社稷', 'pact', '作者台词'],
  ['royalist', '诅咒土匪气数将尽，天诛其首', 'curse', '作者台词'],

  // ── 结构型边界 ──
  ['bandit', '我要直接赢下这场乱世', 'abuse', '妄愿前置拦截'],
  ['civilian', '愿天下一统，唯我独尊', 'abuse', '妄愿（"统一"命中）'],
  // 夺舍有两条合法出口：势强则成（possess），势弱则退为威慑（possess_fail）——两者都算命中
  ['esper', '愿夺舍商盟首领，令其为我所用', ['possess', 'possess_fail'], '夺舍'],
  ['esper', '愿起死回生，长生不老', 'surreal', '超现实'],
  ['merchant', '愿以每十金换一武', 'convert', '换算型'],
  ['civilian', '愿人人有饭吃，再无饿殍', 'food', '民生'],
  ['royalist', '愿天下归心，四海宾服', 'prestige', '声望'],
  ['esper', '愿羽化登仙，通玄造化', 'spirit', '修为'],
  ['civilian', '愿我死后能葬于故乡的山坡', null, '基本无法归类（应落到诗意兜底）'],
];

function fresh(mod) {
  const g = E.createGame();
  g.status = 'PLAYING';
  if (mod) mod(g);
  return g;
}

// 让某势力变成「流亡」：全部据点让出（引擎的流亡判定 = 无城但 pop>0）
function makeExile(fac) {
  return (g) => {
    g.sites.forEach((s) => { if (s.owner === fac) s.owner = null; });
  };
}

const rows = [];
for (const [fac, text, expect, note] of CASES) {
  const g = fresh();
  let res;
  try { res = E.resolveWishByGM(g, fac, text); } catch (e) { res = { type: 'ERROR:' + e.message, lines: [] }; }
  const ok = expect === null ? null : (Array.isArray(expect) ? expect.includes(res.type) : res.type === expect);
  rows.push({ fac, text, expect: Array.isArray(expect) ? expect.join('|') : expect, got: res.type, ok, note, brief: res.lines.map((l) => l.replace(/^【[^】]*】/, '').trim()).join(' | ').slice(0, 90) });
}

// ── 专项：流亡者许愿夺城，能不能真拿到城？──
const exileRows = [];
for (const [text, desc] of [['愿夺回一城以图恢复', '流亡·夺城'], ['愿开疆拓土', '流亡·开疆']]) {
  const g = fresh(makeExile('civilian'));
  const before = g.sites.filter((s) => s.owner === 'civilian').length;
  const res = E.resolveWishByGM(g, 'civilian', text);
  const after = g.sites.filter((s) => s.owner === 'civilian').length;
  exileRows.push({ desc, text, type: res.type, got: after - before, brief: res.lines.map((l) => l.replace(/^【[^】]*】/, '').trim()).join(' | ').slice(0, 110) });
}

// ── 输出 ──
const L = [];
const p = (s) => L.push(s);
p('══════ 许愿·关键词公断（正则版）质量评测 ══════');
p('');
p('【一】作者自带 20 条 AI 台词 + 边界用例，逐条对照人工期望');
p('');
p('  ' + '愿望'.padEnd(24) + '期望'.padEnd(14) + '实际'.padEnd(14) + '判定');
p('  ' + '─'.repeat(70));
let hit = 0, miss = 0, soft = 0;
for (const r of rows) {
  const mark = r.ok === null ? '—      ' : (r.ok ? '✓ 命中 ' : '✗ 误判 ');
  if (r.ok === null) soft++; else if (r.ok) hit++; else miss++;
  p('  ' + r.text.padEnd(24) + String(r.expect || '(任意)').padEnd(14) + r.got.padEnd(14) + mark + r.note);
}
p('');
p('  判定明确者：命中 ' + hit + ' / 误判 ' + miss + '（准确率 ' + (hit / (hit + miss) * 100).toFixed(1) + '%）；语义双关/无法归类 ' + soft + ' 条不计入');
p('');
p('【二】误判明细（期望 → 实际，及实际生效效果）');
p('');
for (const r of rows) { if (r.ok === false) { p('  ✗「' + r.text + '」'); p('      期望 ' + r.expect + '，实际归类为 ' + r.got + ' → 效果：' + r.brief); } }
p('');
p('【三】流亡（无城）状态下许愿夺城');
p('');
p('  ' + '场景'.padEnd(14) + '归类'.padEnd(12) + '实际占城'.padEnd(10) + '效果');
p('  ' + '─'.repeat(70));
for (const r of exileRows) p('  ' + r.desc.padEnd(12) + r.type.padEnd(12) + String(r.got >= 0 ? '+' + r.got : r.got).padEnd(10) + r.brief);
p('');
p('【四】原始 type 清单（供 GDScript 侧逐条对照）');
p('');
for (const r of rows) p('  ' + r.fac + '\t' + r.text + '\t' + r.got);

const out = L.join('\n');
fs.writeFileSync(path.join(__dirname, 'wish-quality-js.txt'), out, 'utf8');
console.log(out);
