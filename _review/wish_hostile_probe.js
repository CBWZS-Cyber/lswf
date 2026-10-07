// 「敌意语境护栏」验证
//   缺陷：模型偶尔把「削弱敌方」写成正值（实测「让土匪从地图上消失」→ 土匪武+90、金+30），
//        照单全收后还会触发「感其恩义（关系 +15）」——语义完全反转。
//   修法：愿望含敌意词时，被针对方只接受负值；非敌意语境（如赠礼）保持原样。
//   用法：node _review/wish_hostile_probe.js
const E = require('../engine');

// 同一条「模型输出」配不同语境，看护栏是否按语境生效
const VERDICT = {
  reasonable: true,
  verdict: 'x',
  target: { fac: 'bandit', weapon: 90, gold: 30, prestige: -20 },
};

const CASES = [
  ['esper', '让土匪从地图上消失', true],
  ['esper', '削弱商盟的实力', true],
  ['esper', '诅咒保皇党气数将尽', true],
  // ⚠️ 许愿者不能同时是 target（"不能以自己为目标"是另一条护栏，会先拦截整个 target 段）
  ['merchant', '愿我赠送土匪粮草，与其交好', false],
  ['civilian', '愿与土匪永以为好，共御外敌', false],
];

console.log('══════ 敌意语境护栏验证 ══════');
console.log('（模型给出的 target 固定为：武+90 金+30 声望-20，全部针对土匪）');
console.log('');
console.log('  ' + '愿望原文'.padEnd(24) + '应截断'.padEnd(8) + '土匪实际变化'.padEnd(20) + '关系');
console.log('  ' + '─'.repeat(76));

let bad = 0;
for (const [fac, text, shouldSuppress] of CASES) {
  const g = E.createGame();
  g.status = 'PLAYING';
  const b = { w: g.factions.bandit.weapon, gd: g.factions.bandit.gold, p: g.factions.bandit.prestige };
  E.applyLLMVerdict(g, fac, VERDICT, text);
  const d = {
    w: Math.round(g.factions.bandit.weapon - b.w),
    gd: Math.round(g.factions.bandit.gold - b.gd),
    p: Math.round(g.factions.bandit.prestige - b.p),
  };
  const rel = ((g.rel[fac] || {}).bandit);
  const got = d.w === 0 && d.gd === 0;   // 正值被截断的标志
  const ok = got === shouldSuppress;
  if (!ok) bad++;
  console.log('  ' + text.padEnd(22) + String(shouldSuppress ? '是' : '否').padEnd(9)
    + ('武' + (d.w > 0 ? '+' : '') + d.w + ' 金' + (d.gd > 0 ? '+' : '') + d.gd + ' 声望' + d.p).padEnd(22)
    + String(rel) + (ok ? '' : '   ✗ 与预期不符'));
}

console.log('');
console.log(bad === 0
  ? '✓ 全部符合预期：敌意语境的 target 正值被截断，非敌意语境（赠礼/修好）原样保留'
  : '✗ 有 ' + bad + ' 条与预期不符');
