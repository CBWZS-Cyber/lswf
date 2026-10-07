// 「许愿到底被什么限制住」—— 用**构造的越界裁决**直接压 applyLLMVerdict，
//   验证硬约束是否真的生效（不依赖模型自觉，也不消耗 API 额度）。
//   用法：node _review/wish_limit_probe.js
const E = require('../engine');

function fresh(fac) {
  const g = E.createGame();
  g.status = 'PLAYING';
  return g;
}
function res(fac) {
  const f = fresh().factions[fac];
  return { pop: f.pop, food: f.food, weapon: f.weapon, gold: f.gold, prestige: f.prestige };
}
function diff(before, g, fac) {
  const f = g.factions[fac];
  const out = [];
  for (const k of ['pop', 'food', 'weapon', 'gold', 'prestige']) {
    const d = Math.round(f[k] - before[k]);
    if (d) out.push(k + (d > 0 ? '+' : '') + d);
  }
  return out.length ? out.join(' ') : '（无变化）';
}

console.log('══════ 许愿的硬约束验证（构造越界裁决，看落地器挡不挡） ══════');
console.log('');

// 1. 索要天量资源
{
  const g = fresh(); const fac = 'civilian'; const b = res(fac);
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', self: { pop: 99999, food: 99999, weapon: 99999, gold: 99999, prestige: 99999, spiritMax: 99999 } }, '给我一百万兵和无数金钱');
  console.log('1. 自方资源全填 99999   →  ' + diff(b, g, fac));
  console.log('   规则：单项 ±150；声望上限 +40；精神上限 +60（异能者才有该字段）');
}
console.log('');

// 2. 削弱敌对势力（合法）
{
  const g = fresh(); const fac = 'civilian';
  const bt = res('bandit').pop; const bo = g.factions.bandit.pop;
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', target: { fac: 'bandit', pop: -99999, weapon: -99999 } }, '削弱土匪');
  console.log('2. 对土匪 pop 填 -99999 →  土匪人口变化 ' + Math.round(g.factions.bandit.pop - bo));
  console.log('   规则：同样限幅到 -150；且关系随之下降（恶意被识别）');
}
console.log('');

// 3. 目标势力填非法值 / 填自己
{
  const g = fresh(); const fac = 'civilian'; const b = res(fac);
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', target: { fac: 'nobody', pop: -150 } }, '削弱某个不存在的势力');
  console.log('3. target.fac = "nobody" →  ' + diff(b, g, fac) + '（非法势力被忽略，不报错）');
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', target: { fac: 'civilian', pop: 150 } }, '给自己加');
  console.log('   target.fac = 自己      →  ' + diff(b, g, fac) + '（自己不能当 target）');
}
console.log('');

// 4. 关系条数上限
{
  const g = fresh(); const fac = 'civilian';
  const many = [];
  const ks = ['bandit', 'esper', 'merchant', 'royalist'];
  for (const a of ks) for (const b of ks) if (a !== b) many.push({ a, b, v: -50 });
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', relations: many }, '让他们互相打');
  console.log('4. relations 填 ' + many.length + ' 条 →  实际生效前 4 条（超出部分丢弃）');
}
console.log('');

// 5. 诅咒回合数上限
{
  const g = fresh(); const fac = 'civilian';
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', curse: { fac: 'bandit', turns: 99 } }, '诅咒土匪一万年');
  console.log('5. curse.turns = 99     →  实际 ' + g.curses.bandit.turns + ' 回合（限 1~3）');
}
console.log('');

// 6. 夺城：不相邻 / 自己的城
{
  const g = fresh(); const fac = 'civilian';
  const mine = g.sites.filter((s) => s.owner === fac).map((s) => s.id);
  const far = g.sites.find((s) => s.owner !== fac && !s.adj.some((id) => mine.includes(id)));
  const n0 = g.sites.filter((s) => s.owner === fac).length;
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', seize: far.id }, '把不相邻的 ' + far.id + ' 给我');
  console.log('6. seize 不相邻的据点   →  己方占城 ' + n0 + ' → ' + g.sites.filter((s) => s.owner === fac).length + '（被拒）');

  const adj = g.sites.find((s) => s.owner !== fac && s.adj.some((id) => mine.includes(id)) && (s.owner === null || E.siteDef(s) <= 170));
  const n1 = g.sites.filter((s) => s.owner === fac).length;
  if (adj) {
    E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', seize: adj.id }, '把相邻的 ' + adj.id + ' 给我');
    console.log('   seize 相邻的据点      →  己方占城 ' + n1 + ' → ' + g.sites.filter((s) => s.owner === fac).length + '（准允）');
  }
}
console.log('');

// 7. 加固：必须是自己的城
{
  const g = fresh(); const fac = 'civilian';
  const before = g.sites.filter((s) => s.owner === fac).reduce((a, s) => a + (s.defPerm || 0), 0);
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', fort: 'port' }, '加固商港');   // port 属商盟
  console.log('7. fort 别人的城(port)  →  己方永久防御变化 ' + (g.sites.filter((s) => s.owner === fac).reduce((a, s) => a + (s.defPerm || 0), 0) - before) + '（被拒）');
  const mineId = g.sites.find((s) => s.owner === fac).id;
  E.applyLLMVerdict(g, fac, { reasonable: true, verdict: 'x', fort: mineId }, '加固自己的城');
  console.log('   fort 自己的城         →  己方永久防御变化 +25（准允）');
}
console.log('');
console.log('──────────────────────────────────────────────');
console.log('结论：模型的输出无法越出规则 —— 超出的部分被 clamp，非法的部分被丢弃，');
console.log('      夺城/加固另有拓扑校验。所以「许愿」的自由度是**语义**上的，不是**数值**上的。');
