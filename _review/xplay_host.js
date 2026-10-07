#!/usr/bin/env node
/**
 * xplay_host.js —— 跨端联机验证（网页端）
 *
 * 扮演 **JS 网页玩家**：建房 → 选势力 → 保持 N 秒（期间接受桌面端加入）。
 * 房间号写入文件，供 Godot 侧读取。
 *
 * 用法: node xplay_host.js <房间号输出文件> [保持秒数] [服务器地址]
 */
const fs = require("fs");
const OUT = process.argv[2] || "xplay_room.txt";
const HOLD = Number(process.argv[3] || 30);
const URL = process.argv[4] || "ws://39.105.223.8:3000";

const MY_FACTION = "civilian"; // 网页端选平民

const w = new WebSocket(URL);
let room = "";
let stateCount = 0;

w.onopen = () => {
  console.log("[网页端] 已连接 " + URL);
  w.send(JSON.stringify({ t: "create", name: "网页玩家" }));
};

w.onmessage = (e) => {
  let m;
  try { m = JSON.parse(e.data); } catch { return; }

  if (m.t === "created") {
    room = m.roomId;
    fs.writeFileSync(OUT, room, "utf8");
    console.log("[网页端] 建房成功 roomId=" + room + "（已写入 " + OUT + "）");
    w.send(JSON.stringify({ t: "pick", faction: MY_FACTION }));
    console.log("[网页端] 已选势力：" + MY_FACTION);
    return;
  }

  if (m.t === "state") {
    stateCount++;
    const fcs = m.factions || {};
    const humans = Object.keys(fcs).filter((k) => fcs[k] && fcs[k].controller === "human");
    const others = Object.keys(fcs).filter((k) => fcs[k] && fcs[k].controller === "ai");
    console.log(
      "[网页端] 收到 state #" + stateCount +
      " 回合=" + m.round +
      " | 人类=" + humans.join(",") +
      " | AI=" + others.join(",") +
      " | sites=" + ((m.sites || []).length)
    );
    return;
  }

  if (m.t === "error") console.log("[网页端] 服务端错误: " + m.message);
};

w.onerror = (e) => console.log("[网页端] WS 错误: " + (e.message || e.type));

setTimeout(() => {
  console.log("[网页端] 保持结束（共收到 " + stateCount + " 次 state）");
  process.exit(0);
}, HOLD * 1000);
