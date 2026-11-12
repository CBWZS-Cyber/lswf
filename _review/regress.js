// 回归测试：逐条验证本轮修复在「可复现的最小场景」下确实生效。
//   设计原则：能用 applyActions（单动作、无随机）就不用 resolveRound（含 rand6 与事件）。
//   任何一条失败都必须让脚本以非 0 退出码结束 —— 不允许"逐条打勾但退出码 1"。
// 用法：node _review/regress.js
const E = require('../engine');

const F5 = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
let pass = 0; const fails = [];

function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fails.push(name + (detail ? '  [' + detail + ']' : '')); console.log('  ✗ ' + name + (detail ? '  [' + detail + ']' : '')); }
}
function section(t) { console.log('\n' + t); }

// 建一个可安全做单动作测试的局面（PLAYING，无随机事件干扰）
function fresh() { const g = E.createGame(); g.status = 'PLAYING'; return g; }
function site(g, id) { return g.sites.find(s => s.id === id); }
function own(g, f) { return g.sites.filter(s => s.owner === f).map(s => s.id); }

// ─────────────────────────────────────────────────────────────
section('1. 开局布局（北关驿重复赋值）');
{
  const g = E.createGame();
  check('土匪开局 3 城', own(g, 'bandit').length === 3, own(g, 'bandit').join(','));
  check('土匪持有北关驿', own(g, 'bandit').includes('north_fort'));
  // 【v1.3.8 规则变更】规则作者给保皇党补了第三城「东郊田庄」、商盟收窄为 2 城
  //   （原为商盟 3 城 / 保皇党 2 城）。这是**作者有意的平衡调整**，不是 bug ——
  //   断言随之更新，避免把规则变更误报成回归。
  check('保皇党开局 3 城（旧都 + 西风关 + 东郊田庄）', own(g, 'royalist').length === 3, own(g, 'royalist').join(','));
  check('保皇党仍持有旧都', own(g, 'royalist').includes('old_capital'));
  check('商盟开局 2 城（商港 + 烽火台）', own(g, 'merchant').length === 2, own(g, 'merchant').join(','));
  check('无主地 3 城', g.sites.filter(s => !s.owner).length === 3);
}

// ─────────────────────────────────────────────────────────────
section('2. 跨局产出污染（浅拷贝 output）');
{
  const before = JSON.stringify(E.SITES.find(s => s.id === 'granary').output);
  const g = fresh();
  g.factions.civilian.gold = 999;
  E.applyActions(g, 'civilian', [{ type: 'build', site: 'granary' }]);
  const after = JSON.stringify(E.SITES.find(s => s.id === 'granary').output);
  check('build 不改写模块级 SITES.output', before === after, before + ' -> ' + after);
  check('但本局内确实生效（+10 产出）', JSON.stringify(site(g, 'granary').output) !== before, JSON.stringify(site(g, 'granary').output));
  check('新建一局回到干净产出', JSON.stringify(E.createGame().sites.find(s => s.id === 'granary').output) === before);
}

// ─────────────────────────────────────────────────────────────
section('3. 施术不扣行动点（cast）');
{
  const g = fresh();
  const fc = g.factions.esper;
  fc.spirit = 20; fc.food = 500;
  // 3 点 AP：cast(2) + produce(1) = 3 → 第二个 produce 应因 AP 耗尽而不生效
  const before = fc.food;
  E.applyActions(g, 'esper', [{ type: 'cast', spell: 'thunder' }, { type: 'produce' }, { type: 'produce' }]);
  check('cast 后仅余 1 点，只执行 1 次征粮（food +20）', fc.food - before === 20, 'Δfood=' + (fc.food - before));
  check('cast 扣了精神（-4）', fc.spirit === 16, 'spirit=' + fc.spirit);
}
{
  const g = fresh();
  const fc = g.factions.esper;
  fc.spirit = 20; fc.food = 500;
  const before = fc.food;
  E.applyActions(g, 'esper', [{ type: 'produce' }, { type: 'produce' }, { type: 'produce' }]);
  check('不施术时可执行 3 次征粮（food +60）', fc.food - before === 60, 'Δfood=' + (fc.food - before));
}
{
  const g = fresh();
  g.factions.civilian.spirit = 20;
  const li = E.applyActions(g, 'civilian', [{ type: 'cast', spell: 'thunder' }]);
  check('非异能者施术无效（有战报说明）', li.some(l => l.includes('非异能者')), JSON.stringify(li));
}

// ─────────────────────────────────────────────────────────────
section('4. hire 无势力校验（保皇党/平民白雇兵）');
{
  const g = fresh();
  const fr = g.factions.royalist;
  const w0 = fr.weapon, g0 = fr.gold;
  const li = E.applyActions(g, 'royalist', [{ type: 'hire' }]);
  check('非商盟 hire 不生效（武力不变）', fr.weapon === w0, 'weapon ' + w0 + ' -> ' + fr.weapon);
  check('非商盟 hire 不耗金', fr.gold === g0, 'gold ' + g0 + ' -> ' + fr.gold);
  check('有拒绝战报', li.some(l => l.includes('非商盟')), JSON.stringify(li));
}
{
  const g = fresh();
  const fm = g.factions.merchant;
  const w0 = fm.weapon, g0 = fm.gold;
  E.applyActions(g, 'merchant', [{ type: 'hire' }]);
  check('商盟 hire 正常生效（武+50 金-50）', fm.weapon === w0 + 50 && fm.gold === g0 - 50, '武+' + (fm.weapon - w0) + ' 金' + (fm.gold - g0));
}

// ─────────────────────────────────────────────────────────────
section('5. decree 无势力校验（任何势力下诏都给保皇党加声望）');
{
  const g = fresh();
  const r0 = g.factions.royalist.prestige;
  const c0 = g.factions.civilian.prestige;
  const li = E.applyActions(g, 'civilian', [{ type: 'decree', site: 'salt_lake' }]);
  check('非保皇党不能下诏', site(g, 'salt_lake').owner === null, 'owner=' + site(g, 'salt_lake').owner);
  check('保皇党声望未因他人下诏而增加', g.factions.royalist.prestige === r0, r0 + ' -> ' + g.factions.royalist.prestige);
  check('平民声望未变', g.factions.civilian.prestige === c0);
  check('有拒绝战报', li.some(l => l.includes('非法统')), JSON.stringify(li));
}

// ─────────────────────────────────────────────────────────────
section('6. 围攻累积自我抵消');
{
  const g = fresh();
  const target = site(g, 'old_capital');     // 保皇党旧都，高防，必攻不下
  const attacker = g.factions.civilian;
  attacker.weapon = 100;                     // 保证打不下
  check('目标初始 siege=0', (target.siege || 0) === 0);
  E.applyActions(g, 'civilian', [{ type: 'expand', site: 'old_capital' }]);
  const s1 = target.siege;
  check('第 1 次强攻失败后 siege=1', s1 === 1, 'siege=' + s1);
  check('已标记本回合被围攻（siegeAt=round）', target.siegeAt === g.round, 'siegeAt=' + target.siegeAt + ' round=' + g.round);
  // 模拟回合末结算：因本回合被围攻过，siege 不应衰减
  g.round += 1;                              // 进入下一回合前先记录 —— 这里直接在"同回合内"结算
  g.round -= 1;
  E.productionAndEvents(g);
  check('同回合结算后 siege 仍为 1（不再自我抵消）', target.siege === 1, 'siege=' + target.siege);
  // 再攻一次
  E.applyActions(g, 'civilian', [{ type: 'expand', site: 'old_capital' }]);
  check('第 2 次强攻后 siege=2（累积生效）', target.siege === 2, 'siege=' + target.siege);
  // 换一个回合（不围攻），应衰减
  g.round += 1;
  E.productionAndEvents(g);
  check('停攻一回合后 siege 衰减为 1', target.siege === 1, 'siege=' + target.siege);
}

// ─────────────────────────────────────────────────────────────
section('7. 攻城磨损被同回合清零（defBonus -> defPerm）');
{
  const g = fresh();
  const target = site(g, 'old_capital');
  const defender = g.factions.royalist;
  g.factions.civilian.weapon = 100;
  const d0 = E.siteDef(target);
  E.applyActions(g, 'civilian', [{ type: 'expand', site: 'old_capital' }]);
  check('攻城失败后 defPerm = -5', target.defPerm === -5, 'defPerm=' + target.defPerm);
  check('siteDef 已下降 5', E.siteDef(target) === d0 - 5, d0 + ' -> ' + E.siteDef(target));
  E.productionAndEvents(g);
  check('回合结算后磨损仍在（永久）', E.siteDef(target) === d0 - 5 || E.siteDef(target) === d0 - 5 + 0, 'siteDef=' + E.siteDef(target) + ' d0=' + d0);
}

// ─────────────────────────────────────────────────────────────
section('8. 界面防御低报（siteDef vs baseDef+defBonus）');
{
  const g = E.createGame();
  const cap = site(g, 'old_capital');
  const shown = cap.baseDef + cap.defBonus;        // 旧口径（服务端原实现）
  const real = E.siteDef(cap);                     // 战斗真值
  check('旧都：旧口径 320，真值 460，差 140', shown === 320 && real === 460, 'shown=' + shown + ' real=' + real);
  const diff = real - shown;
  check('差额恰为 140（settled 本据根基）', diff === 140, 'diff=' + diff);
}

// ─────────────────────────────────────────────────────────────
section('9. 行动点价目表唯一定义');
{
  check('actionCost 覆盖 2 点动作', ['expand', 'cast', 'bribe', 'settle', 'raid', 'decree'].every(t => E.actionCost(t) === 2));
  check('actionCost 其余动作 1 点', E.actionCost('produce') === 1 && E.actionCost('train') === 1 && E.actionCost('diplo') === 1);
  check('异能者 AP 为 3（与引擎一致，前端不再硬编码 2）', E.createGame().factions.esper.ap === 3);
}

// ─────────────────────────────────────────────────────────────
section('10. 商盟 AI 不再把金全烧在练兵上');
{
  // ⚠ 这两个用例必须制造"无可攻目标 + 有剩余 AP"，否则 AP 会被 expand/hire 用光，
  //   while 循环根本不执行 —— 那样断言会"假通过"（测到的不是目标代码路径）。
  const noTarget = g => { g.sites.forEach(s => { s.owner = 'merchant'; }); };
  {
    const g = fresh(); noTarget(g);
    const fm = g.factions.merchant;
    fm.weapon = 500; fm.food = 400; fm.pop = 120; fm.gold = 300;   // 兵备已达标
    const acts = E.aiActions(g, 'merchant');
    check('兵 ≥480 后不再练兵', !acts.some(a => a.type === 'train'), JSON.stringify(acts.map(a => a.type)));
    check('兵 ≥480 后改做不耗金的事（募兵）', acts.some(a => a.type === 'recruit'), JSON.stringify(acts.map(a => a.type)));
  }
  {
    const g = fresh(); noTarget(g);
    const fm = g.factions.merchant;
    fm.weapon = 300; fm.food = 400; fm.pop = 120; fm.gold = 300;   // 兵备未达标
    const acts = E.aiActions(g, 'merchant');
    check('兵 <480 时仍会练兵', acts.some(a => a.type === 'train'), JSON.stringify(acts.map(a => a.type)));
  }
}
{
  const g = fresh();
  const fr = g.factions.royalist;
  const acts = E.aiActions(g, 'royalist');
  check('保皇党 AI 不再雇佣兵', !acts.some(a => a.type === 'hire'), JSON.stringify(acts.map(a => a.type)));
}

// ─────────────────────────────────────────────────────────────
console.log('\n' + '='.repeat(60));
console.log('回归结果：通过 ' + pass + ' / 失败 ' + fails.length);
if (fails.length) {
  console.log('\n失败项：');
  fails.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
  process.exit(1);
}
console.log('全部通过。');
