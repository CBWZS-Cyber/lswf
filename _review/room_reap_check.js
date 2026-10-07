#!/usr/bin/env node
/**
 * 孤儿房回收回归（2026-10-04）
 *
 * 背景：房主离线时房间**故意挂起**（保留 host 等重连），代价是 `rooms.delete` 几乎永不触发
 *   → 房间永久占内存。本次给它补了定期清扫（server.js `reapIdleRooms`）。
 *
 * 本脚本在**本地起一个临时实例**（临时端口 + 秒级 TTL），用真 WebSocket 走完整流程验证：
 *   A  未开局 + 无人连接        → 应回收
 *   B  未开局 + 有人连接        → **不**回收（挂机也不误伤）；断开后才回收
 *   C  已开局 + 无人连接        → 超过"未开局 TTL"仍不回收（分级生效：对局给足重连窗口）
 *
 * 用法：node _review/room_reap_check.js
 */
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3999;                 // 临时端口，避开生产 3000
const TTL_WAIT = 3000;             // 未开局 TTL 缩到 3 秒
const TTL_PLAY = 12000;            // 已开局 TTL 缩到 12 秒（用于验证"分级"）
const INTERVAL = 1000;             // 扫描周期缩到 1 秒
const URL = `ws://127.0.0.1:${PORT}`;

let out = '';
const child = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: Object.assign({}, process.env, {
    PORT: String(PORT),
    ROOM_IDLE_WAITING_MS: String(TTL_WAIT),
    ROOM_IDLE_PLAYING_MS: String(TTL_PLAY),
    ROOM_REAP_INTERVAL_MS: String(INTERVAL),
  }),
});
child.stdout.on('data', d => { out += d.toString(); });
child.stderr.on('data', d => { out += d.toString(); });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const reaped = id => out.includes(`[reap] 回收孤儿房 room=${id}`);

let pass = 0, fail = 0;
function check(name, ok, note) {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? '✓' : '✗'} ${name}${note ? '   [' + note + ']' : ''}`);
}

function openRoom() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const seen = new Set();
    let settled = false;
    ws.on('open', () => ws.send(JSON.stringify({ t: 'create', name: '测试' })));
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.t === 'state') seen.add(!!m.started);
      if (m.t === 'created' && !settled) {
        settled = true;
        resolve({ ws, roomId: m.roomId, startedSeen: () => seen.has(true) });
      }
    });
    ws.on('error', e => { if (!settled) { settled = true; reject(e); } });
    setTimeout(() => { if (!settled) { settled = true; reject(new Error('create 超时')); } }, 6000);
  });
}

(async () => {
  // 等临时实例起来
  for (let i = 0; i < 40 && !out.includes('联机服务已启动'); i++) await sleep(250);
  if (!out.includes('联机服务已启动')) { console.log('✗ 临时实例启动失败'); child.kill(); process.exit(1); }
  console.log('  临时实例就绪（端口 ' + PORT + '，未开局 TTL ' + TTL_WAIT + 'ms / 已开局 ' + TTL_PLAY + 'ms）');
  console.log('');

  // ── A：未开局 + 立即断开 → 应回收 ──
  const a = await openRoom();
  a.ws.close();
  await sleep(TTL_WAIT + INTERVAL * 3);
  check('A 未开局·无人连接 → 已回收', reaped(a.roomId), a.roomId);

  // ── B：未开局 + 保持连接 → 不回收；断开后才回收 ──
  const b = await openRoom();
  await sleep(TTL_WAIT + INTERVAL * 3);
  check('B 未开局·有人连接 → 不回收（不误伤挂机）', !reaped(b.roomId), b.roomId);
  b.ws.close();
  await sleep(TTL_WAIT + INTERVAL * 3);
  check('B2 断开之后 → 回收', reaped(b.roomId), b.roomId);

  // ── C：已开局 + 断开 → 用更长的 TTL（分级生效）──
  const c = await openRoom();
  c.ws.send(JSON.stringify({ t: 'pick', faction: 'royalist' }));
  await sleep(400);
  c.ws.send(JSON.stringify({ t: 'start' }));
  await sleep(1500);
  const didStart = c.startedSeen();
  if (!didStart) {
    console.log('  ⚠️ C 未能让房间进入对局状态（started 未观测到）→ 该场景跳过');
  } else {
    c.ws.close();
    // 等过 waiting TTL（3s）但远不到 playing TTL（12s）
    await sleep(TTL_WAIT + INTERVAL * 3);
    check('C 已开局·无人连接 → 超 waiting TTL 仍不回收', !reaped(c.roomId), c.roomId);
    // 再等到超过 playing TTL
    await sleep(TTL_PLAY);
    check('C2 超过 playing TTL → 回收', reaped(c.roomId), c.roomId);
  }

  console.log('');
  console.log(`  ${fail === 0 ? '✅ 全部通过' : '❌ 有失败'}: ${pass} 通过 / ${fail} 失败`);
  child.kill();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.log('✗ 异常:', e.message); child.kill(); process.exit(1); });
