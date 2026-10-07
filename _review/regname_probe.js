// 实测 server.js 的 registerName —— 两个都不取名的玩家应自动成为「玩家1号 / 玩家2号」。
// 用法：NODE_PATH=<lswf>/node_modules node _review/regname_probe.js [ws://host:port]
const WebSocket = require('ws');
const URL = process.argv[2] || 'ws://39.105.223.8:3000';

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
function latestNames(ws) {
  return new Promise((res) => {
    let best = {};
    const h = raw => {
      const m = JSON.parse(raw);
      if (m.factions) {
        const names = {};
        for (const [k, v] of Object.entries(m.factions)) if (v && v.humanName) names[k] = v.humanName;
        if (Object.keys(names).length) best = names;
      }
    };
    ws.on('message', h);
    setTimeout(() => { ws.off('message', h); res(best); }, 2500);
  });
}

(async () => {
  const a = await open();
  a.send(JSON.stringify({ t: 'create', name: '' }));
  const created = await once(a, 'created');
  if (!created) throw new Error('未收到 created');
  console.log('A 建房（不取名）room=' + created.roomId);
  a.send(JSON.stringify({ t: 'pick', faction: 'civilian' }));

  const b = await open();
  b.send(JSON.stringify({ t: 'join', roomId: created.roomId, name: '' }));
  const joined = await once(b, 'joined');
  if (!joined) throw new Error('未收到 joined');
  console.log('B 加入（不取名）pid=' + joined.playerId);
  b.send(JSON.stringify({ t: 'pick', faction: 'bandit' }));

  const [na, nb] = await Promise.all([latestNames(a), latestNames(b)]);
  console.log('A 所见 humanName:', JSON.stringify(na));
  console.log('B 所见 humanName:', JSON.stringify(nb));
  const ok = na.civilian === '玩家1号' && na.bandit === '玩家2号';
  console.log(ok ? '✅ registerName 生效：玩家1号 / 玩家2号' : '❌ 与预期不符');
  a.close(); b.close();
  setTimeout(() => process.exit(ok ? 0 : 1), 150);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
