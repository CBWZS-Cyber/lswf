// 复现「1 房主 + 4 加入」的 5 人房，打印快照里每方的 controller / humanName。
//
// 【为什么要用 name='玩家'】—— 这才是**真实客户端**的行为：
//   · 网页端 index.html: `value.trim() || '玩家'`（昵称留空时兜底传字面量「玩家」）
//   · Godot 端大厅：昵称框原先预填「玩家」
//   2026-10-07 的 bug（"我是玩家1号，别人都叫玩家"）正是由这个字面量触发的 ——
//   server.js 的 join 分支曾有一行 `if (m.name) rec.name = m.name;`，
//   把 registerName() 刚发好的「玩家N号」当场覆盖回「玩家」。
//   本探针就用 '玩家' 入房：**修好则全为 玩家1..5 号；复现则出现裸「玩家」**。
//
// 用法：NODE_PATH=<lswf>/node_modules node _review/regname_probe5.js [ws://host:port]
const WebSocket = require('ws');
const URL = process.argv[2] || 'ws://39.105.223.8:3000';
const FKEYS = ['civilian', 'bandit', 'esper', 'merchant', 'royalist'];
const PLACEHOLDER = '玩家';   // 真实客户端在"昵称留空"时传的值

function open() {
  return new Promise((res, rej) => {
    const ws = new WebSocket(URL);
    ws.on('error', rej);
    ws.on('open', () => res(ws));
    setTimeout(() => rej(new Error('open timeout')), 8000);
  });
}
function once(ws, type) {
  return new Promise((res) => {
    const h = raw => { const m = JSON.parse(raw); if (m.t === type) { ws.off('message', h); res(m); } };
    ws.on('message', h);
    setTimeout(() => res(null), 8000);
  });
}
function snap(ws, ms = 2500) {
  return new Promise((res) => {
    let best = null;
    const h = raw => { const m = JSON.parse(raw); if (m && m.factions) best = m.factions; };
    ws.on('message', h);
    setTimeout(() => { ws.off('message', h); res(best); }, ms);
  });
}

(async () => {
  const a = await open();
  a.send(JSON.stringify({ t: 'create', name: PLACEHOLDER }));
  const c = await once(a, 'created');
  if (!c) throw new Error('未收到 created');
  console.log(`房主建房（name="${PLACEHOLDER}"）room=${c.roomId} pid=${c.playerId}`);
  a.send(JSON.stringify({ t: 'pick', faction: FKEYS[0] }));

  const others = [];
  for (let i = 1; i <= 4; i++) {
    const w = await open();
    w.send(JSON.stringify({ t: 'join', roomId: c.roomId, name: PLACEHOLDER }));
    const j = await once(w, 'joined');
    if (!j) throw new Error('第 ' + i + ' 个 join 未收到 joined');
    w.send(JSON.stringify({ t: 'pick', faction: FKEYS[i] }));
    others.push(w);
    console.log(`  加入者${i} pid=${j.playerId}`);
  }

  const f = await snap(a);
  if (!f) throw new Error('未捕获到快照');
  console.log('\n=== 快照里的 factions ===');
  let bad = 0;
  for (const k of FKEYS) {
    const v = f[k] || {};
    const nm = v.humanName === undefined ? '(字段缺失)' : JSON.stringify(v.humanName);
    console.log('  ' + k.padEnd(10) + ' controller=' + String(v.controller).padEnd(7) + ' humanName=' + nm);
    if (v.controller === 'human' && (!v.humanName || v.humanName === PLACEHOLDER)) bad++;
  }
  console.log(`\n结论：真人方里"没拿到编号"的有 ${bad} 个`);
  console.log(bad === 0
    ? '✅ 服务端命名正常（全员 玩家1..5 号）'
    : `❌ 有真人退化成裸「${PLACEHOLDER}」—— 编号被覆盖`);
  a.close(); others.forEach(w => w.close());
  setTimeout(() => process.exit(bad === 0 ? 0 : 1), 200);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
