// 逐回合打印各方关键数值，用于与 GDScript 侧横向对照（定位移植偏差）
const E = require('../engine');
const g = E.createGame(); g.status = 'PLAYING';
for (let r = 0; r < 20; r++) {
  const acts = {}; E.FKEYS.forEach(f => acts[f] = E.aiActions(g, f));
  E.resolveRound(g, acts);
  const m = g.factions.merchant, ro = g.factions.royalist, c = g.factions.civilian;
  console.log('R' + (r + 1),
    '商盟 地' + E.ownedSites(g, 'merchant', false).length + ' 金' + Math.round(m.gold) + ' 武' + Math.round(m.weapon) + ' 银' + (m.silver || 0),
    '| 保皇 地' + E.ownedSites(g, 'royalist', false).length + ' 声望' + Math.round(ro.prestige) + ' 武' + Math.round(ro.weapon) + ' 金' + Math.round(ro.gold),
    '| 平民 地' + E.ownedSites(g, 'civilian', false).length + ' 声望' + Math.round(c.prestige));
  if (g.status !== 'PLAYING') { console.log('>>> 胜者=' + g.winner + ' 理由=' + g.winReason); break; }
}
