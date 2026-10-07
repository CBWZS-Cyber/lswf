// 许愿·白话语料评测
//   背景：上一版评测用的是作者自带的 20 条 AI 台词（文言辞藻："拓土"、"金城汤池"、"纳贡称臣"），
//        而**真实玩家写的是白话**（"我要钱"、"把土匪的城抢过来"）。词表按文言写 → 白话覆盖率是真实水位。
//   用法：node _review/wish_vernacular.js
const fs = require('fs');
const path = require('path');
const E = require('../engine');

// [势力, 玩家白话原句, 期望类别（null = 语义含糊，任意可接受）]
const CASES = [
  // 资源类
  ['civilian', '我要粮食', 'food'],
  ['civilian', '粮食不够了', 'food'],
  ['civilian', '给我加点粮', 'food'],
  ['civilian', '让老百姓能吃饱饭', 'food'],
  ['merchant', '我要钱', 'gold'],
  ['merchant', '给我钱', 'gold'],
  ['merchant', '我需要金钱', 'gold'],
  ['merchant', '让我更有钱', 'gold'],
  ['bandit', '让我的兵变强', 'arms'],
  ['bandit', '提升我的兵力', 'arms'],
  ['bandit', '给我加点武力', 'arms'],
  ['bandit', '把军队练强一点', 'arms'],
  ['civilian', '提高我的声望', 'prestige'],
  ['civilian', '让老百姓都支持我', 'prestige'],
  ['civilian', '让百姓归心', 'prestige'],
  ['royalist', '提高我的名望', 'prestige'],
  ['esper', '提升精神上限', 'spirit'],
  ['esper', '修炼我的灵力', 'spirit'],
  // 夺城类（白话最常见的意图）
  ['bandit', '我要占领旁边的城', 'seize'],
  ['bandit', '把土匪的城抢过来', 'seize'],
  ['bandit', '抢一块地', 'seize'],
  ['bandit', '我要扩张地盘', 'seize'],
  ['bandit', '打下一座城', 'seize'],
  ['bandit', '拿下那座城', 'seize'],
  ['royalist', '夺回我的旧都', 'seize'],
  // 筑城类
  ['civilian', '加固我的城池', 'fort'],
  ['civilian', '提高我的防御', 'fort'],
  ['civilian', '让我的城更难打', 'fort'],
  ['civilian', '守住我的地盘', 'fort'],
  // 外交 / 对抗
  ['royalist', '跟平民结盟', 'pact'],
  ['royalist', '跟土匪讲和', 'pact'],
  ['civilian', '让土匪别打我', 'menace'],
  ['merchant', '让土匪听我的', 'vassalize'],
  ['royalist', '让商盟归附我', 'vassalize'],
  ['esper', '诅咒保皇党', 'curse'],
  ['esper', '挑拨他们互相打', 'sow'],
  ['esper', '让异能者和土匪打起来', 'sow'],
  // 超现实 / 换算 / 妄愿
  ['esper', '我要打雷劈他们', 'surreal'],
  ['esper', '我要长生不老', 'surreal'],
  ['merchant', '每10金换1个兵', 'convert'],
  ['civilian', '让我赢', 'abuse'],
  ['civilian', '帮我统一天下', 'abuse'],
  ['civilian', '直接判我赢', 'abuse'],
  // 复合 / 含糊
  ['civilian', '给我钱和粮食', null],
  ['civilian', '我要变强', null],
];

function fresh() { const g = E.createGame(); g.status = 'PLAYING'; return g; }

const rows = [];
for (const [fac, text, expect] of CASES) {
  const g = fresh();
  let res;
  try { res = E.resolveWishByGM(g, fac, text); } catch (e) { res = { type: 'ERROR:' + e.message, lines: [] }; }
  const ok = expect === null ? null : (Array.isArray(expect) ? expect.includes(res.type) : res.type === expect);
  rows.push({ fac, text, expect: expect === null ? '(任意)' : (Array.isArray(expect) ? expect.join('|') : expect), got: res.type, ok, brief: res.lines.map((l) => l.replace(/^【[^】]*】/, '').trim()).join(' | ').slice(0, 76) });
}

const L = [];
const p = (s) => L.push(s);
p('══════ 许愿·关键词公断（正则版）· 白话语料评测 ══════');
p('（语料 = 模拟真实玩家会怎么写，而非作者的文言台词）');
p('');
p('  ' + '玩家白话'.padEnd(22) + '期望'.padEnd(12) + '实际'.padEnd(14) + '判定');
p('  ' + '─'.repeat(76));
let hit = 0, miss = 0, soft = 0;
for (const r of rows) {
  const mark = r.ok === null ? '—      ' : (r.ok ? '✓ 命中 ' : '✗ 误判 ');
  if (r.ok === null) soft++; else if (r.ok) hit++; else miss++;
  p('  ' + r.text.padEnd(22) + r.expect.padEnd(12) + r.got.padEnd(14) + mark);
}
p('');
p('  白话准确率：命中 ' + hit + ' / 误判 ' + miss + ' = ' + (hit / (hit + miss) * 100).toFixed(1) + '%（含糊不计 ' + soft + ' 条）');
p('');
p('【误判明细：玩家说了什么 → 天道给了什么】');
p('');
for (const r of rows) {
  if (r.ok === false) { p('  ✗「' + r.text + '」期望 ' + r.expect + '，实为 ' + r.got); p('      → ' + r.brief); }
}

const out = L.join('\n');
fs.writeFileSync(path.join(__dirname, 'wish-vernacular.txt'), out, 'utf8');
console.log(out);
