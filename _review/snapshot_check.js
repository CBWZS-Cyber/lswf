// 服务端 snapshot 契约检查：验证本轮服务端改动（siteDef 下发 + ap 下发）真的生效。
//   方式：起真服务端 + 真 WebSocket 客户端，走完 create -> start，检查收到的快照字段。
// 前置：node server.js（端口 3000）
// 用法：node _review/snapshot_check.js
const WebSocket = require('ws');

const URL = process.env.LSWF_URL || 'ws://127.0.0.1:3000';
const ws = new WebSocket(URL);
const results = [];
let finished = false;

function check(name, cond, detail) {
  results.push({ name, cond });
  console.log('  ' + (cond ? '✓' : '✗') + ' ' + name + (detail ? '  [' + detail + ']' : ''));
}
function finish() {
  if (finished) return;
  finished = true;
  const bad = results.filter(r => !r.cond).length;
  console.log('\n服务端契约：通过 ' + (results.length - bad) + ' / 失败 ' + bad);
  try { ws.close(); } catch (e) { /* ignore */ }
  setTimeout(() => process.exit(bad ? 1 : 0), 50);
}

const timer = setTimeout(() => { console.log('  ✗ 超时：未在 10s 内收到 started 快照'); finish(); }, 10000);

ws.on('error', e => { console.log('  ✗ 连接失败：' + e.message); finish(); });

ws.on('open', () => ws.send(JSON.stringify({ t: 'create', name: '契约检查' })));

ws.on('message', raw => {
  let m; try { m = JSON.parse(raw); } catch { return; }
  // 服务端现在要求「至少一名真人执掌势力」才允许开局（防房主忘选势力），
  //   故本检查必须先 pick 再 start —— 旧版脚本只 start，会被服务端以 error 拒绝而超时。
  if (m.t === 'error') { console.log('  ✗ 服务端拒绝：' + m.text); finish(); return; }
  if (m.t === 'created') {
    ws.send(JSON.stringify({ t: 'pick', faction: 'civilian' }));
    ws.send(JSON.stringify({ t: 'start' }));
    return;
  }
  if (m.t !== 'state' || !m.started) return;

  clearTimeout(timer);

  const cap = m.sites.find(s => s.id === 'old_capital');
  const jade = m.sites.find(s => s.id === 'jade_spring');
  const iron = m.sites.find(s => s.id === 'iron_town');

  check('快照含 16 个据点', m.sites.length === 16, 'length=' + m.sites.length);
  check('旧都 defense = 460（含 settled 140，旧口径会低报为 320）', cap && cap.defense === 460, 'defense=' + (cap && cap.defense));
  check('无主地玉泉仍为无主、无 settled 加成（baseDef 130）', jade && jade.owner === null && jade.defense === 130, 'owner=' + (jade && jade.owner) + ' defense=' + (jade && jade.defense));
  check('铁矿镇 defense = 330（190 + 140）', iron && iron.defense === 330, 'defense=' + (iron && iron.defense));
  check('快照含 factions[x].ap 字段', m.factions && m.factions.civilian && m.factions.civilian.ap != null, 'ap=' + (m.factions && m.factions.civilian && m.factions.civilian.ap));
  check('异能者 ap = 3（与引擎一致）', m.factions.esper.ap === 3, 'ap=' + m.factions.esper.ap);
  check('五项势力齐全', Object.keys(m.factions).length === 5, Object.keys(m.factions).join(','));
  check('快照含 log 数组', Array.isArray(m.log), typeof m.log);

  finish();
});
