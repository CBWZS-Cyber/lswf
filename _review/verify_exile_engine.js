// 引擎层验证：无城（流亡）势力可无视接壤进攻任意城；有城时仍受相邻限制。
// 这是 UI 修复所依赖的规则前提（engine.js 的 adjOk / exile）。
// 跑法： node _review/verify_exile_engine.js     退出码 0 = 全绿
const E = require('../engine');

let fails = 0;
const chk = (c, d) => { console.log((c ? '  ✓ ' : '  ✗ ') + d); if (!c) fails++; };

// ── 场景 A：流亡（无城）可攻远处城 ──
console.log('[A] 无城流亡 · 引擎应放行');
const g = E.createGame();
g.sites.forEach(s => { if (s.owner === 'civilian') s.owner = 'bandit'; });   // 令平民尽失疆土
chk(E.ownedSites(g, 'civilian').length === 0, '平民已无城');
const myIds = E.ownedSites(g, 'civilian');
const target = g.sites.find(s => s.owner && s.owner !== 'civilian' && !s.adj.some(id => myIds.includes(id)));
chk(!!target, '存在与平民原领地不相邻的目标城：' + (target ? target.name : '无'));
const lA = E.applyActions(g, 'civilian', [{ type: 'expand', site: target.id }]).join(' | ');
console.log('    引擎日志：' + lA);
chk(!/不相邻/.test(lA), '未因「不相邻」被拒');

// ── 场景 B：有城时相邻限制仍生效（防止修复误放宽） ──
console.log('\n[B] 有城势力 · 仍受相邻限制');
const g2 = E.createGame();
const myIds2 = E.ownedSites(g2, 'civilian');
const far = g2.sites.find(s => s.owner && s.owner !== 'civilian' && !s.adj.some(id => myIds2.includes(id)));
chk(!!far, '存在不相邻的目标城：' + (far ? far.name : '无'));
const lB = E.applyActions(g2, 'civilian', [{ type: 'expand', site: far.id }]).join(' | ');
console.log('    引擎日志：' + lB);
chk(/不相邻/.test(lB), '被正确拒绝（相邻限制未被误放宽）');

console.log('\n' + (fails === 0 ? '✓ 全部通过' : '✗ 有 ' + fails + ' 条失败'));
process.exit(fails === 0 ? 0 : 1);
