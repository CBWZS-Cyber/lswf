#!/usr/bin/env node
/**
 * loadtest.js —— 乱世五方服务端容量压测
 *
 * 用法: node loadtest.js [连接数] [保持秒数] [服务器地址]
 *   node loadtest.js 30 25 ws://39.105.223.8:3000
 *
 * 行为: 起 N 个 WebSocket 连接，各建一个房间，保持 M 秒后退出。
 *       期间可另开终端 ssh 查内存/CPU，观察增量。
 */

const N = Number(process.argv[2] || 30);
const HOLD = Number(process.argv[3] || 25);
const URL = process.argv[4] || "ws://39.105.223.8:3000";

let opened = 0;
let created = 0;
let errors = 0;
const conns = [];

console.log(`[loadtest] 目标 ${URL}  →  ${N} 连接 / 保持 ${HOLD}s`);

for (let i = 0; i < N; i++) {
  const w = new WebSocket(URL);
  w.onopen = () => {
    opened++;
    w.send(JSON.stringify({ t: "create", name: "load-" + i }));
  };
  w.onmessage = (e) => {
    try {
      if (JSON.parse(e.data).t === "created") created++;
    } catch { /* 忽略 */ }
  };
  w.onerror = () => { errors++; };
  conns.push(w);
}

setTimeout(() => {
  console.log(`[loadtest] 建立完成：连接 ${opened}/${N}，房间 ${created}，错误 ${errors}`);
  console.log("[loadtest] 保持中…（现在可以 ssh 上去看 free -m）");
}, 6000);

setTimeout(() => {
  console.log(`[loadtest] 结束：连接 ${opened}，房间 ${created}，错误 ${errors}`);
  for (const w of conns) { try { w.close(); } catch {} }
  process.exit(0);
}, (6 + HOLD) * 1000);
