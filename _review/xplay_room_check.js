// xplay_room_check.js —— 「我和同学同房」端到端实测
//   两个**独立**客户端走公网服务端：甲建房 → 乙进房 → 各选势力 → 甲开局 → 双方看到同一局；
//   再验一次「乙掉线后重连」，确认身份与势力都保住。
//   用法：node _review/xplay_room_check.js [ws://39.105.223.8:3000]
const WebSocket = require('ws');

const URL = process.argv[2] || 'ws://39.105.223.8:3000';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function mkClient(label) {
  const st = { label, states: [], last: null, errs: [], opened: false };
  st.ws = new WebSocket(URL);
  st.ws.on('open', () => { st.opened = true; });
  st.ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'state') { st.states.push(m); st.last = m; }
    if (m.t === 'error') st.errs.push(m.text);
    if (m.t === 'created' || m.t === 'joined') st.hello = m;
  });
  return st;
}
const send = (st, o) => st.ws.send(JSON.stringify(o));
const wait = ms => new Promise(r => setTimeout(r, ms));
function until(pred, ms = 9000) {
  const t0 = Date.now();
  return new Promise(res => {
    const iv = setInterval(() => {
      if (pred()) { clearInterval(iv); res(true); }
      else if (Date.now() - t0 > ms) { clearInterval(iv); res(false); }
    }, 60);
  });
}

(async () => {
  console.log(`═══ 「两人同房」端到端（${URL}）═══\n`);
  const A = mkClient('甲'), B = mkClient('乙');

  console.log('A. 建房 / 进房');
  check('A1 甲连上服务端', await until(() => A.opened) || A.opened);
  send(A, { t: 'create', name: '甲' });
  check('A2 甲建房成功（拿到房间号）', await until(() => A.hello && A.hello.t === 'created'), A.errs[0]);
  const roomId = A.hello.roomId;

  check('A3 乙连上服务端', await until(() => B.opened) || B.opened);
  send(B, { t: 'join', roomId, name: '乙' });
  check('A4 乙进房成功（房间不存在才算失败）', await until(() => B.hello && B.hello.t === 'joined'), B.errs[0]);
  check('A5 房间号两端一致', A.hello.roomId === B.hello.roomId, `${A.hello.roomId} vs ${B.hello.roomId}`);

  console.log('\nB. 各选势力 → 房主开局');
  send(A, { t: 'pick', faction: 'royalist' });   // 甲：保皇党
  send(B, { t: 'pick', faction: 'bandit' });     // 乙：土匪
  check('B1 甲选势力后广播里出现「甲」',
    await until(() => A.last && A.last.factions.royalist.humanName === '甲'));
  check('B2 乙也看到甲选的势力（两端同步）',
    await until(() => B.last && B.last.factions.royalist.humanName === '甲'));
  check('B3 房内人数 = 2', A.last.humans === 2, A.last.humans);

  send(A, { t: 'start' });
  check('B4 开局成功（started=true）', await until(() => A.last && A.last.started === true));
  check('B5 乙也进入对局（两端同局）',
    await until(() => B.last && B.last.started === true && B.last.round === A.last.round),
    `甲round=${A.last.round} 乙round=${B.last.round}`);
  check('B6 双方各自认领到自己的势力',
    A.last.factions.royalist.humanName === '甲' && B.last.factions.bandit.humanName === '乙');

  console.log('\nC. 版本 / 协议（决定「同学是旧版能不能一起玩」）');
  check('C1 服务端下发 serverVersion', typeof A.last.serverVersion === 'string' && A.last.serverVersion.length > 0, A.last.serverVersion);
  check('C2 服务端下发 protocol = 1', A.last.protocol === 1, A.last.protocol);
  check('C3 服务端不校验客户端版本（旧客户端不会被拒之门外）',
    A.last.started === true && B.last.started === true);

  console.log('\nD. 乙掉线 → 重连');
  const bPid = B.hello.playerId;
  B.ws.close();
  await wait(600);
  const B2 = mkClient('乙');
  await until(() => B2.opened);
  send(B2, { t: 'join', roomId, playerId: bPid, name: '乙' });
  check('D1 重连成功', await until(() => B2.hello && B2.hello.t === 'joined'), B2.errs[0]);
  check('D2 身份保住了（playerId 不变）', B2.hello.playerId === bPid, `${B2.hello.playerId} vs ${bPid}`);
  check('D3 已选势力没丢', await until(() => B2.last && B2.last.factions.bandit.humanName === '乙'));
  check('D4 重连后仍在对局中（round 未重置）',
    B2.last.started === true && B2.last.round === A.last.round,
    `round=${B2.last.round} vs ${A.last.round}`);

  A.ws.close(); B2.ws.close();
  console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass}/${pass + fail} 通过`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.log('异常：' + e.message); process.exit(1); });
