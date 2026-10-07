// 用法：node _review/seq_reuse_probe.js [WS_URL]
// 验证「玩家编号取最小空闲号」：A 建房占号1 → B 加入拿号2（未选势力）→ B 断开（8s 宽限期后登记被删，
// 号2 释放）→ C 加入应**复用号2**（旧实现用的是只增计数器，会给号3）。
// 全程打【本地】。
const WebSocket = require('ws');
const URL_ = process.argv[2] || 'ws://127.0.0.1:3111';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client() {
  const ws = new WebSocket(URL_);
  const st = { ws, state: null, msgs: [] };
  ws.on('message', d => { const m = JSON.parse(d); st.msgs.push(m); if (m.t === 'state') st.state = m; });
  return new Promise(res => ws.on('open', () => res(st)));
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
async function wait(c, pred, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (pred(c)) return true; await sleep(120); }
  return false;
}
const nameOf = (c, fac) => (c.state && c.state.factions[fac]) ? c.state.factions[fac].humanName : null;

(async () => {
  const A = await client();
  send(A, { t: 'create', name: '' });
  await wait(A, c => c.msgs.some(m => m.t === 'created'));
  const roomId = A.msgs.find(m => m.t === 'created').roomId;
  console.log(`A 建房 room=${roomId}（未取名）`);

  send(A, { t: 'pick', faction: 'civilian' });
  await wait(A, c => nameOf(c, 'civilian'));
  console.log(`  A 选平民 → humanName = ${nameOf(A, 'civilian')}`);

  const B = await client();
  send(B, { t: 'join', roomId, name: '' });
  await wait(B, c => c.msgs.some(m => m.t === 'joined'));
  console.log('B 加入（未取名、未选势力）→ 应占「玩家2号」');
  B.ws.close();

  console.log('B 断开，等 9.5 秒（8s 宽限期 + 清理）…');
  await sleep(9500);

  const C = await client();
  send(C, { t: 'join', roomId, name: '' });
  await wait(C, c => c.msgs.some(m => m.t === 'joined'));
  send(C, { t: 'pick', faction: 'bandit' });
  await wait(C, c => nameOf(c, 'bandit'));
  const cName = nameOf(C, 'bandit');
  console.log(`  C 加入并选土匪 → humanName = ${cName}`);

  const pass = cName === '玩家2号';
  console.log('');
  console.log(pass
    ? '✅ 复用生效：B 离开后号被释放，C 拿到「玩家2号」（旧实现会给「玩家3号」）'
    : `❌ 未复用：C 拿到「${cName}」，期望「玩家2号」`);

  A.ws.close(); C.ws.close();
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
