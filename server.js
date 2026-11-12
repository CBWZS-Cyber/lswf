// 乱世五方 · 联机服务端：HTTP 托管客户端 + WebSocket 房间
//   （标题原写"乱世三方"，与游戏名不符，已校正）
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
// siteDef / actionCost / applyLLMVerdict 从引擎取，避免服务端自带一份副本而与引擎漂移
const { AI_LEVELS, AI_LEVEL_NAME, createGame, resolveRound, aiActions, FKEYS, SITES, mergeFaction, checkVictory, checkElimination, resolveWishByGM, siteDef, actionCost, applyLLMVerdict, ABUSE_RE, aiWishText, consumeWish, refundWish, favorOf, isAbusive, isStrictAbuse, clampWishText, commandersEnabled, cmdCap, cmdPlanCap, CMD_EXP_STEP, CMD_STAT_CAP, COMMANDER_TRAITS } = require('./engine');
// 大模型「天道」神谕 —— **可选模块**。
//   缺 llm.js（例如分发时未带上）或未配置 llm.json/环境变量时，自动降级为引擎内置的关键词公断，
//   服务端照常启动。否则 require 会直接抛 Cannot find module，整个服务起不来。
let LLM;
try {
  LLM = require('./llm');
} catch (e) {
  LLM = { isEnabled: () => false, llmVerdict: async () => null };
  console.warn('[llm] 未找到 llm.js，天道将以「关键词公断」运行（功能可用，语义理解降级）。');
}

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
// 服务端自身版本号 —— **唯一来源**是 package.json（与客户端 project.godot 的 version 一一对应）。
//   随每条 state 下发，客户端据此判断"我连的这个服务端是不是跟我配套的"。
//   缺 package.json 时降级为 0.0.0 而不崩（部署漏文件也不至于起不来）。
let SERVER_VERSION = '0.0.0';
try { SERVER_VERSION = String(require('./package.json').version || '0.0.0'); } catch (_) { /* 缺配置，降级 */ }
// 协议号：**能力兼容**的判定依据（语义版本只管显示，真正拦不兼容的是它）。
//   只要客户端与服务端有一方改了消息格式而另一方没跟上，就靠这个数拦下来。
//   ⚠️ 改任何消息字段/语义时 **必须 +1**。客户端同值常量：version_check.gd 的 LOCAL_PROTOCOL。
const PROTOCOL = 1;
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  // Godot Web 导出必需：wasm 必须带 application/wasm 才能被流式实例化
  '.wasm': 'application/wasm', '.pck': 'application/octet-stream', '.png': 'image/png',
  // 图片：早先只登记了 .png，jpg/webp 会以 text/plain 下发 ——
  //   多数浏览器靠嗅探能显示，但一旦加 nosniff 就全挂（将领立绘走的就是 jpg）。
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.worklet.js': 'text/javascript',
  // 桌面版下载
  '.zip': 'application/zip', '.exe': 'application/octet-stream'
};

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  // 版本探针（运维 / 客户端自检）：curl http://<host>:3000/api/version
  //   刻意**不读磁盘**，直接回内存常量 —— 所以永远可用、零 IO 成本。
  if (p === '/api/version') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ name: '乱世五方', version: SERVER_VERSION, protocol: PROTOCOL }));
    return;
  }
  // 目录请求回落其 index.html（如 / → /index.html、/download/ → /download/index.html、/godot/ → /godot/index.html）
  if (p.endsWith('/')) p += 'index.html';
  // ── 2026-10-05 安全修复：防路径穿越（**15:4x 重打，上一版被发版覆盖丢失**）──────
  //   旧写法 `path.join(PUBLIC, p)` 会把 `../../../etc/passwd` 如实规范化掉，
  //   而 Node 的 req.url **不解码也不规范化** ⇒ 公网可直接读任意 world-readable 文件
  //   （实测复现：读到 /etc/passwd）。凭据读不到只是因为服务已降权为 svc-lswf。
  //   修法：拒 NUL → normalize → **必须仍落在 PUBLIC 之内**。
  if (p.indexOf('\u0000') >= 0) { res.writeHead(400); res.end('bad request'); return; }
  const fp = path.normalize(path.join(PUBLIC, p));
  if (fp !== PUBLIC && !fp.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'text/plain' });
    res.end(data);
  });
});

// ── 2026-10-05 安全加固（**15:4x 重打，上一版被发版覆盖丢失**）───────────────
// ws 库**默认单条消息上限 100 MiB** —— 在 2 核 2G 的机器上一条大消息就能打满内存。
// 本作客户端发往服务端的都是几百字节 JSON（create/join/选势力/出招）。
// 1 MiB 已是上千倍余量：不影响玩法，同时把这条路堵死。超限时 ws 以 1009 关连接。
const WS_MAX_PAYLOAD = Number(process.env.WS_MAX_PAYLOAD) || 1024 * 1024;
// 房间数 / 连接数硬上限：本版**没有**空闲回收（见下方 reapIdleRooms，已一并补回），
// 每个房间持一份完整对局状态、每条空闲连接也占内存 ⇒ 无上限 = 内存 DoS。可用环境变量覆盖。
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 200;
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS) || 500;

const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD });
const rooms = new Map(); // roomId -> room
const clients = new Map(); // ws -> {roomId, playerId}

// ── 2026-10-05：进程级最后一道兜底 ────────────────────────────────────────
// 这个服务**把一屋子对局状态放在内存里**，进程一崩 = 所有房间消失、所有玩家掉线。
// 所以宁可记一条日志也不要退出（与 room-service 同一处置）。真出逻辑错误日志里能查到；
// 而反复重启（Restart=always）只会让"服务一直不可用"。
process.on('uncaughtException', (e) => console.error('[fatal-caught] 未捕获异常（已兜住，进程不退出）:', e && e.stack ? e.stack.split('\n')[0] : e));
process.on('unhandledRejection', (e) => console.error('[fatal-caught] 未处理的 rejection（已兜住）:', e && e.message));

function genId(n) { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
function pid() { return genId(8); }

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function broadcastState(room) {
  for (const [ws, info] of clients) {
    if (info.roomId !== room.id) continue;
    const yourFaction = Object.keys(room.human).find(f => room.human[f] === info.playerId) || null;
    const isHost = room.host === info.playerId;
    send(ws, snapshot(room, yourFaction, isHost));
  }
}
function snapshot(room, yourFaction, isHost) {
  const g = room.game;
  const factions = {};
  FKEYS.forEach(f => {
    const s = g.factions[f];
    factions[f] = {
      name: s.name, pop: Math.round(s.pop), food: Math.round(s.food), weapon: Math.round(s.weapon),
      gold: Math.round(s.gold), prestige: Math.round(s.prestige),
      spirit: s.spirit != null ? Math.round(s.spirit) : null, spiritMax: s.spiritMax != null ? s.spiritMax : null,
      silver: s.silver != null ? Math.round(s.silver) : null, silverMax: s.silverMax != null ? s.silverMax : null,
      controller: room.human[f] ? 'human' : 'ai',
      humanName: room.human[f] ? (room.players[room.human[f]]?.name || '玩家') : null,
      // 行动点由服务端下发，客户端不再自行硬编码（原先 index.html 把异能者写死成 2，与引擎的 3 不符）
      ap: s.ap,
      submitted: room.submitted.has(f),
      wishUsed: !!s.wishUsed,
      // 【许愿额度】开局 1 次，完成「天命」可 +1 —— 客户端据此显示"还可许几次"
      wishQuota: s.wishQuota == null ? 1 : s.wishQuota,
      favor: favorOf(s),
      alive: s.alive !== false,
      eliminatedAt: s.eliminatedAt || null,
      eliminatedReason: s.eliminatedReason || null,
    };
  });
  return {
    t: 'state',
    roomId: room.id,
    // 服务端版本 + 协议号 —— 客户端收到后与自身比对（见 version_check.gd 的 check_server）
    serverVersion: SERVER_VERSION,
    protocol: PROTOCOL,
    started: room.started,
    round: g.round,
    status: g.status,
    winner: g.winner,
    winReason: g.winReason,
    yourFaction,
    isHost,
    // 房间内在册人类玩家数（含自己）—— 客户端据此把"单人房"转成本地单机，不在服务器白占房间。
    //   ⚠️ 客户端**不能**用 factions[*].humanName 计数代替：别人进了房但还没选势力时
    //      humanName 全为空，会被误判成"就我一个"，把真玩家踢出对局。
    //   ⚠️ 只计【在线】玩家：离线者仍留在 players 登记里（供重连归位其势力），但不该被算作"陪玩的人"。
    humans: Object.values(room.players).filter(p => !p.offline).length,
    // 对手强度 + 上一回合战报（战报由 resolveRound 生成，见 engine.buildReport）
    aiLevel: room.aiLevel || 'normal',
    aiLevelName: AI_LEVEL_NAME[room.aiLevel || 'normal'] || '标准',
    aiLevels: AI_LEVELS.map(k => ({ key: k, name: AI_LEVEL_NAME[k] })),
    report: g.lastReport || null,
    factions,
    // 防御取引擎的 siteDef()（含 defBonus/临时 + settled/根基 + defPerm/永久偏移）。
    //   原先只算 baseDef + defBonus，漏了 settled —— 旧都显示 320，实际按 460 结算，少报 140，
    //   属"界面骗人"级缺陷：玩家会照着错的防御值做决策。
    sites: g.sites.map(s => ({ id: s.id, name: s.name, owner: s.owner, defense: siteDef(s), x: s.x, y: s.y, secret: !!s.secret, adj: s.adj, output: s.output, role: s.role })),
    // 【指挥官】麾下将领（含等级/四维/驻扎地/计划值/伤势）+ 本回合调遣次数。
    //   将领为「全公开信息」——不涉及暗牌，故直接整份下发，客户端据此渲染将领面板与随军提示。
    //   指挥官系统默认关闭时，这里各势力均为空数组，客户端应据此隐藏整个将领 UI。
    commanders: Object.fromEntries(FKEYS.map(k => [k, (g.commanders && g.commanders[k] || []).map(c => ({
      id: c.id, name: c.name, title: c.title, rank: c.rank,
      level: c.level, exp: c.exp, expNeed: CMD_EXP_STEP * c.level, skillPoints: c.skillPoints,
      atk: c.atk, def: c.def, plan: c.plan, log: c.log,
      traits: c.traits, sites: c.sites, planning: c.planning,
      planningCap: cmdPlanCap(c), cap: cmdCap(c), wounded: c.wounded, alive: c.alive,
      // 【技能点手动分配】manualSkill＝玩家已接管该将（此后升级不再自动分配）；
      //   statCap＝四维上限，客户端据此决定「+」按钮是否可点 —— 免得前端把 7 硬编码一份。
      manualSkill: !!c.manualSkill, statCap: CMD_STAT_CAP,
    }))])),
    cmdUsed: g.cmdUsed || {},
    commandersEnabled: commandersEnabled(),
    // 【指挥官·特质表】随快照**单点**下发（特质 key → 中文名/说明/数值修正）。
    //   为什么要下发而非前端各写一份中文名：引擎一改特质名或效果，前端那份就成了「界面骗人」
    //   （网页 index.html 与 Godot view_commanders.gd 各写一份 = 三处定义、迟早漂移）。
    //   关闭指挥官时下发空表，客户端据此隐藏整块将领 UI。
    commanderTraits: commandersEnabled() ? COMMANDER_TRAITS : {},
    rel: g.rel,
    allies: g.allies,
    vassal: g.vassal,
    pacts: g.pacts,
    curses: g.curses,
    bans: g.bans,
    puppets: g.puppets,
    eliminatedThisTurn: room.eliminatedThisTurn || [],
    log: g.log.slice(-40),
    // 【天道任务】各家当前的「天命」（无则 null）—— 客户端据此显示任务条
    mandates: g.mandates || {},
  };
}

  // ── 玩家显示名 ──────────────────────────────────────────────────────────────
  // 【为什么需要】两个客户端都把昵称输入框预填成「玩家」/「房主」，绝大多数人不去改，
  //   于是同桌两三个真人全叫「玩家」，界面上完全分不清谁是谁（AI 同理，由客户端编 AI 1/2 号）。
  //   这里给"没取名的人"按加入顺序编号：玩家1号、玩家2号……
  // ⚠️ 判据含老客户端的占位值：名字为空、「玩家」、「房主」都算"没取名"。
  //    代价是一个真叫「玩家」的人会被改写成「玩家N号」—— 概率极低，且他改个名即可。
  const NAME_PLACEHOLDERS = new Set(['', '玩家', '房主']);
  /** 登记/更新玩家显示名。已编过号的重连沿用原号，不跳号；后来取了真名则改用真名。 */
  function registerName(room, id, raw) {
    const t = raw == null ? '' : String(raw).trim();
    const named = t !== '' && !NAME_PLACEHOLDERS.has(t);
    const p = room.players[id] || (room.players[id] = {});
    if (named) { p.name = t; return p.name; }   // 给了真名（含重连改名）→ 用它
    if (p.name) return p.name;                  // 没给真名但已有名字（编号或旧真名）→ 保持不变
    // 发号：取「当前最小空闲号」，而不是全局只增计数器。
    //   原实现用 room.seq 单调递增 ⇒ 反复进出（网页端每次新标签页都是新 playerId）会把号顶到
    //   「玩家6号 / 玩家7号」，而房间里明明只有几个人 —— 玩家看到的编号与实际人数对不上。
    //   复用是安全的：① 号只在「仍占号的在册玩家」之间唯一（下面的 used 集合）；
    //   ② 重连者因 p.name 已存在，早在上一行就 return 了，不会重新发号；
    //   ③ 未选势力者离线即从 players 删除（见 ws.on('close')），号随之释放。
    const used = new Set();
    for (const k in room.players) { const q = room.players[k]; if (q !== p && q.seq) used.add(q.seq); }
    let n = 1; while (used.has(n)) n++;
    p.seq = n;
    p.name = '玩家' + n + '号';
    return p.name;
  }

  function newRoom(name) {
    const id = genId(5);
    const room = {
      id, players: {}, human: { civilian: null, bandit: null, esper: null, merchant: null, royalist: null },
      seq: 0,          // 「玩家N号」的取号器 —— 只增不减，重连不跳号
    game: createGame(), started: false, submitted: new Set(), actions: { civilian: [], bandit: [], esper: [], merchant: [], royalist: [] },
    host: null, eliminatedThisTurn: [],
    // 对手强度（房主开局前可改）：easy/normal/fierce。空位由 AI 执掌，难度即 AI 的水平。
    aiLevel: 'normal',
    lastActive: Date.now(),   // 2026-10-05：供空闲房间回收使用（本版此前没有这个字段）
  };
  rooms.set(id, room);
  return room;
}

// ── 2026-10-05 补回：空闲 / 孤儿房间回收（**本版此前缺失**）──────────────────
// 为什么必须补：① 每个房间持一份完整对局状态，不回收 = 内存持续增长；
//   ② 配合上面的 MAX_ROOMS 上限，会出现"房间泄漏到上限后新房间全被拒"的死局。
// 判据：房间里**没有活跃连接** 且 空闲超过 TTL（未开局 10 分钟 / 已开局 60 分钟）。
const ROOM_IDLE_WAITING_MS = Number(process.env.ROOM_IDLE_WAITING_MS) || 10 * 60 * 1000; // 未开局：尽早清
const ROOM_IDLE_PLAYING_MS = Number(process.env.ROOM_IDLE_PLAYING_MS) || 60 * 60 * 1000; // 已开局：给足重连窗口
const ROOM_REAP_INTERVAL_MS = Number(process.env.ROOM_REAP_INTERVAL_MS) || 2 * 60 * 1000;

function hasLiveConnection(roomId) {
  for (const [ws, info] of clients) {
    if (info && info.roomId === roomId && ws.readyState === 1) return true;
  }
  return false;
}

function reapIdleRooms() {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (hasLiveConnection(id)) continue;
    // ⚠️ 用 `|| 0` 而不是 `|| now`：没时间戳的房间应视为"极老"而尽快回收
    const idle = now - (room.lastActive || 0);
    const ttl = room.started ? ROOM_IDLE_PLAYING_MS : ROOM_IDLE_WAITING_MS;
    if (idle < ttl) continue;
    rooms.delete(id);
    console.log(`[reap] 回收孤儿房 room=${id}（无活跃连接，空闲 ${Math.round(idle / 60000)} 分钟）`);
  }
}
// 两分钟扫一次；unref 让它不阻止进程退出（不影响 service 生命周期）
setInterval(reapIdleRooms, ROOM_REAP_INTERVAL_MS).unref();

// 再来一局：保留房间、玩家与房主，重置对局状态，把「自动重开」的发起权交给房主。
//   为避免"终局瞬间全体自动重开把战报刷掉"，这里只把房间标记为已准备重开，
//   由房主点「再来一局」触发真正的重开（见 socket 分支 t==='again'）。
async function restartGame(room) {
  room.started = false;
  room.submitted = new Set();
  room.actions = { civilian: [], bandit: [], esper: [], merchant: [], royalist: [] };
  room.eliminatedThisTurn = [];
  room._wishJobs = [];
  room.game = createGame();
  // 保留每位真人原本执掌的势力（human 映射不变），重开后可直接开局
  room.game.aiLevel = room.aiLevel || 'normal';   // 档位跟着房间走，不因重开回落成标准
  FKEYS.forEach(f => { room.game.factions[f].controller = room.human[f] ? 'human' : 'ai'; });
  room.againReady = null;
  room.log = [];
  broadcastState(room);
}

async function startGame(room) {
  room.started = true;
  room.game.aiLevel = room.aiLevel || 'normal';   // AI 决策按此档位跑（见 engine.aiLevelOf）
  room.game.status = 'PLAYING';
  room.game.round = 0;
  // 执掌关系一次性对齐：有人执掌=human，无人=ai（避免与 pick 阶段残留值不一致）
  FKEYS.forEach(f => { room.game.factions[f].controller = room.human[f] ? 'human' : 'ai'; });
  await beginRound(room);
}
// 在途许愿异步任务：resolve 前一并 await，避免"许愿裁决"与"回合结算"竞态改同一局状态
function trackWish(room, p) { (room._wishJobs = room._wishJobs || []).push(p); }
async function beginRound(room) {
  room.submitted = new Set();
  room.actions = { civilian: [], bandit: [], esper: [], merchant: [], royalist: [] };
  // 人机（AI）许愿阶段：自由书写，天道公断。
  //   ⚠️ 不是"每势力仅一次"：下面按 wishUsed 过滤，而天命达成会把 wishUsed 置回 false，
  //      所以 AI 一局可许多次 —— 与人类同口径（见 engine.js 的 tickMandates / consumeWish）。
  //      旧注释写的"仅一次"是错的，也误导过前端文案（2026-10-06 更正）。
  if (room.game.round >= 2) {
    const jobs = [];
    FKEYS.forEach(f => {
      if (room.human[f]) return;                       // 仅 AI 自动许愿
      if (room.game.factions[f].wishUsed) return;
      if (room.game.factions[f].alive === false) return;
      if (Math.random() < 0.25) jobs.push(gmWish(room, f, aiWishText(f)));
    });
    if (jobs.length) await Promise.all(jobs);          // 等 AI 许愿裁决落地，再进入玩家行动阶段
  }
  broadcastState(room);
}
function allHumansSubmitted(room) {
  return FKEYS.filter(f => room.human[f] && room.game.factions[f].alive !== false).every(f => room.submitted.has(f));
}
async function doResolve(room) {
  // 若仍有玩家许愿裁决在途，先等它落地，再结算本回合（防止裁决与结算互相覆盖）
  if (room._wishJobs && room._wishJobs.length) {
    await Promise.allSettled(room._wishJobs);
    room._wishJobs = [];
  }
  const acts = {};
  FKEYS.forEach(f => {
    if (room.game.factions[f].alive === false) { acts[f] = []; return; }
    if (room.human[f] && room.submitted.has(f)) acts[f] = room.actions[f];
    else acts[f] = aiActions(room.game, f);
  });
  const beforeAlive = FKEYS.filter(f => room.game.factions[f].alive !== false);
  resolveRound(room.game, acts);
  const afterAlive = FKEYS.filter(f => room.game.factions[f].alive !== false);
  room.eliminatedThisTurn = beforeAlive.filter(f => !afterAlive.includes(f));
  broadcastState(room);
  if (room.game.status === 'OVER') return;
  await beginRound(room);
}

// 许愿公断收尾：胜负/淘汰检查 + 广播
function finishWish(room, fac, res) {
  const g = room.game;
  if (!room || !g || g.status !== 'PLAYING') return;   // LLM 期间对局可能已结束
  res.lines.forEach(l => g.log.push(l));
  if (!res.reasonable) {
    g.factions[fac].alive = false;
    g.factions[fac].eliminatedAt = g.round;
    g.factions[fac].eliminatedReason = '许愿狂悖，势力并入最强';
    room.human[fac] = null; // 出局者转 AI/旁观
    room.eliminatedThisTurn = [fac];
  }
  const v = checkVictory(g);
  if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; g.log.push(`★ ${g.factions[v.w].name} 胜利：${v.r}`); }
  else checkElimination(g);
  broadcastState(room);
}

// 许愿公断：天道（GM/大模型）为唯一衡量标准，即时裁决（无投票）
async function gmWish(room, fac, text) {
  const g = room.game;
  // 【许愿额度】开局 1 次、完成「天命」+1（见 engine 的 tickMandates / consumeWish）
  if (!consumeWish(g.factions[fac])) return;
  const raw = clampWishText(text);   // 码点安全（上限仍 50 字；前端已拦超长，此处兜底）
  g.log.push(`【许愿】${g.factions[fac].name}向天道祈愿：${raw || '（心念）'}`);
  broadcastState(room);   // 先让玩家看到"祈愿"入日志；神谕随后而至

  // 大模型神谕（未配置或失败自动回退关键词公断）
  //   狂悖判定走 isAbusive：它已含「天心不悦时半狂亦算狂悖」的收紧档。
  //   ⚠️ 注意：isAbusive 为真时不走 LLM，直接进 resolveWishByGM —— 引擎内部按 isStrictAbuse 分档：
  //     全狂（明确妄愿）→ 灭国；半狂（天心不悦）→ 天罚（见 engine.js 的 toHeavenPunishment）。
  //     下方 verdict.reasonable===false 是"大模型独立判定的明确妄愿"，属全狂，仍灭国。
  if (!isAbusive(g.factions[fac], raw) && LLM.isEnabled()) {
    try {
      const verdict = await LLM.llmVerdict(g, fac, raw);
      if (verdict) {
        if (verdict.reasonable === false) {
          const lines = [`【天道公断】${g.factions[fac].name}妄言「${raw}」，妄图一举定乾坤，过于狂悖，不合天理！`];
          mergeFaction(g, fac).forEach(l => lines.push(l));
          finishWish(room, fac, { reasonable: false, lines, type: 'llm_abuse' });
        } else {
          finishWish(room, fac, applyLLMVerdict(g, fac, verdict, raw));
        }
        return;
      }
    } catch (e) {
      // LLM 调用异常：回退关键词公断，绝不中断游戏（g.wishUsed 已置位，不会重复触发）
      g.log.push(`【天道】神谕暂不可闻，改以天理公断。`);
    }
  }
  try {
    finishWish(room, fac, resolveWishByGM(g, fac, raw));   // 关键词公断（兜底）
  } catch (e) {
    // 关键词公断兜底：任何意外都不再静默吞掉——退还许愿机会 + 在日志留痕，
    // 让玩家"提交后毫无反馈"这类问题彻底消失（之前 gmWish 未 await，异常会被吞掉）。
    refundWish(g.factions[fac]);
    g.log.push(`【天道蹙眉】${g.factions[fac].name}之愿「${raw}」天道一时未能参透，许愿之机已归还，可再祈一次。`);
    broadcastState(room);
  }
}

// AI 许愿文本已移入 engine.js（aiWishText）—— 让 sim 与联机共用同一套语料，避免两处分叉。

wss.on('error', (e) => console.warn('[wss] 服务级异常（已忽略）:', e && e.message));

wss.on('connection', ws => {
  // 🔴 【2026-10-05 修复 · 必须放在最前面】ws 在"消息超过 maxPayload"时是 **emit('error')**，
  //   WebSocket 实例若没有 error 监听器，Node 会把它当**未捕获异常直接终止进程**
  //   （实测：一条 2 MiB 消息就打崩 lswf，systemd 重启计数 +1）。
  //   ⇒ 不加这个监听器，"加 maxPayload"反而把风险从"内存被占"升级成"一条消息远程打崩"。
  ws.on('error', (e) => console.warn('[ws] 连接异常（已忽略，不影响其他玩家）:', e && e.message));

  // 【2026-10-05 安全加固】连接数上限。超限直接关，客户端表现与"服务器满"一致（可重试）。
  if (clients.size >= MAX_CLIENTS) {
    console.warn(`[ws] 连接数已达上限 ${MAX_CLIENTS}，拒绝新连接`);
    try { ws.close(1013, 'server busy'); } catch (_) { /* 已断 */ }
    return;
  }
  ws.on('message', msg => {
    let m; try { m = JSON.parse(msg); } catch { return; }
    const info = clients.get(ws);
    // 【2026-10-05】刷新房间活动时间，供空闲回收判断
    //   漏了这句会把"房主还在操作、只是没有人连着"的对局当孤儿回收掉。
    if (info && rooms.has(info.roomId)) {
      const _r = rooms.get(info.roomId);
      if (_r) _r.lastActive = Date.now();
    }
    if (m.t === 'create') {
      // 【2026-10-05 安全加固】房间数硬上限（复用既有的 {t:'error',text} 协议，客户端已支持）
      if (rooms.size >= MAX_ROOMS) {
        console.warn(`[create] 房间数已达上限 ${MAX_ROOMS}，拒绝`);
        send(ws, { t: 'error', text: '当前房间太多，请稍后再试（空闲房间会自动回收）' });
        return;
      }
      const room = newRoom(m.name || '房主');
      const id = pid();
      registerName(room, id, m.name);
      room.host = id;
      clients.set(ws, { roomId: room.id, playerId: id });
      send(ws, { t: 'created', roomId: room.id, playerId: id, serverVersion: SERVER_VERSION, protocol: PROTOCOL });
      broadcastState(room);
      console.log(`[create] room=${room.id} host=${id} name=${room.players[id].name} | 现存房间=${[...rooms.keys()].join(',')}`);
      return;
    }
    if (m.t === 'join') {
      const room = rooms.get(m.roomId);
      console.log(`[join] 请求 room=${JSON.stringify(m.roomId)} pid=${m.playerId || '-'} | 命中=${!!room} 现存=${[...rooms.keys()].join(',')}`);
      if (!room) { send(ws, { t: 'error', text: '房间不存在' }); return; }
      // 断线重连：客户端带上原 playerId 时复用同一身份，保住房主资格与已选势力。
      //   ★ 只要 id 等于 room.host，就必须认回房主身份 —— 房主凭据就是那个 id，
      //     不能因为 players 表被清理过（延迟清理/超期）就让它变成"路人"。
      const claimId = (typeof m.playerId === 'string' && m.playerId) ? m.playerId : null;
      const isHostClaim = claimId && room.host === claimId;   // 持房主凭据：无条件认回
      const knownId = claimId && room.players[claimId];        // 房主或已登记的玩家
      let id = null;
      if (isHostClaim) {
        id = claimId;
        registerName(room, id, m.name);
      } else if (knownId) {
        id = claimId;
        registerName(room, id, m.name);
      } else {
        id = pid();
        registerName(room, id, m.name);
      }
      // 同一身份的旧连接若仍在，先解绑，避免旧连接残留导致状态错乱
      for (const [oldWs, oldInfo] of clients) {
        if (oldWs !== ws && oldInfo.roomId === room.id && oldInfo.playerId === id) clients.delete(oldWs);
      }
      // 【关键修复·联机 bug】认回身份后，归还此前因离线被 AI 托管的势力。
      //   离线时我们保留了 players[id].faction 记录（不再删玩家），此处据此恢复控制权；
      //   若该势力当前无人执掌（AI 托管中），立即交还本人，避免"我点的行动不生效、AI 却替我扩张"。
      const rec = room.players[id];
      if (rec) {
        rec.offline = false;
        // ⚠️ 这里原有一行 `if (m.name) rec.name = m.name;` —— 2026-10-07 删除，它是「玩家N号变回玩家」的元凶：
        //   网页端 join 时若昵称留空，会**兜底传字面量 '玩家'**（index.html），于是 m.name 恒为真值，
        //   刚由 registerName() 发好的「玩家N号」被这行当场覆盖成「玩家」。
        //   房主走 create 分支不受影响 ⇒ 症状正是"我是玩家1号，其余人都叫玩家"。
        //   改名/改号本来就在上面的 registerName(room, id, m.name) 里统一处理了，此处重复且有害。
        if (rec.faction && FKEYS.includes(rec.faction) && room.human[rec.faction] == null) {
          room.human[rec.faction] = id;
          room.game.factions[rec.faction].controller = 'human';
          room.game.log.push(`【归位】${room.game.factions[rec.faction].name}重归旧主执掌`);
        }
      }
      clients.set(ws, { roomId: room.id, playerId: id });
      send(ws, { t: 'joined', roomId: room.id, playerId: id, isHost: room.host === id, serverVersion: SERVER_VERSION, protocol: PROTOCOL });
      broadcastState(room);
      return;
    }
    if (!info) return;
    const room = rooms.get(info.roomId);
    if (!room) return;

    if (m.t === 'pick') {
      const f = m.faction;
      if (!FKEYS.includes(f)) return;
      if (room.human[f] === info.playerId) { return; }   // 已是自己，忽略
      // 若该势力被别人占，拒绝
      if (room.human[f] && room.human[f] !== info.playerId) { send(ws, { t: 'error', text: '该势力已被他人选择' }); return; }
      // 已执掌别的势力：开局前允许自由更换，开局后不允许（防与引擎结算失同步）
      const mine = FKEYS.find(k => room.human[k] === info.playerId);
      if (mine && room.started) { send(ws, { t: 'error', text: '对局已开始，不能更换势力' }); return; }
      if (mine) room.human[mine] = null;                 // 释放原先所占
      room.human[f] = info.playerId;
      // 【联机 bug 修复】登记玩家当前执掌的势力 —— 断线后据此归还，避免重连变"路人"
      if (room.players[info.playerId]) room.players[info.playerId].faction = f;
      // 开局后中途入局：被认领的 AI 势力立即转为人类执掌
      if (room.started) {
        room.game.factions[f].controller = 'human';
        room.submitted.add(f);   // 本轮视为已提交（沿用 AI 行动），避免卡住其他玩家等待，下轮起由其亲自操作
      }
      broadcastState(room);
      return;
    }
    if (m.t === 'unpick') {
      if (room.started) { send(ws, { t: 'error', text: '对局已开始，不能放弃势力' }); return; }
      const f = m.faction;
      if (room.human[f] === info.playerId) { room.human[f] = null; }
      if (room.players[info.playerId] && room.players[info.playerId].faction === f) room.players[info.playerId].faction = null;
      broadcastState(room);
      return;
    }
    if (m.t === 'ailevel') {
      const room = rooms.get(info.roomId);
      if (!room) return;
      if (room.host !== info.playerId) { send(ws, { t: 'error', text: '只有房主能调整对手强度' }); return; }
      if (room.started) { send(ws, { t: 'error', text: '已开局，强度不能改（想换档请开新局）' }); return; }
      const lv = String(m.level || '');
      if (!AI_LEVELS.includes(lv)) { send(ws, { t: 'error', text: '未知的对手强度' }); return; }
      room.aiLevel = lv;
      if (room.game) room.game.aiLevel = lv;
      broadcastState(room);
      console.log(`[ailevel] room=${room.id} -> ${lv}`);
      return;
    }
    if (m.t === 'start') {
      if (room.host !== info.playerId) { send(ws, { t: 'error', text: '只有房主能开始' }); return; }
      if (room.started) return;
      // 至少需一名真人执掌势力，否则五方全 AI，开局无意义（房主忘选势力时的常见误操作）
      const humans = FKEYS.filter(f => room.human[f]);
      if (humans.length === 0) { send(ws, { t: 'error', text: '还没有人选择势力，无法开始。请先选择你要执掌的势力。' }); return; }
      startGame(room).catch(e => console.error('[startGame]', e));
      return;
    }
    if (m.t === 'again') {
      // 再来一局：仅房主可发起；对局必须确实已结束，避免中途误触把战局刷掉
      if (room.host !== info.playerId) { send(ws, { t: 'error', text: '只有房主能发起「再来一局」' }); return; }
      if (room.game.status !== 'OVER') { send(ws, { t: 'error', text: '本局尚未结束' }); return; }
      restartGame(room).catch(e => console.error('[restartGame]', e));
      return;
    }
    if (m.t === 'wish') {
      if (!room.started || room.game.status !== 'PLAYING') return;
      const f = Object.keys(room.human).find(k => room.human[k] === info.playerId);
      if (!f) { send(ws, { t: 'error', text: '你未执掌势力' }); return; }
      const fc = room.game.factions[f];
      if (fc.wishUsed || (fc.wishQuota || 0) <= 0) { send(ws, { t: 'error', text: '许愿之机已尽 —— 完成「天命」可再得一次' }); return; }
      if (fc.pop <= 0) { send(ws, { t: 'error', text: '你已出局' }); return; }
      const text = (m.text || '').toString().slice(0, 50);
      if (!text.trim()) { send(ws, { t: 'error', text: '请写下你的愿望（50字以内）' }); return; }
      // 记住在途许愿任务，供 doResolve 等待，避免"许愿裁决"与"回合结算"互相覆盖
      trackWish(room, gmWish(room, f, text).catch(e => console.error('[wish]', e)));
      broadcastState(room);
      return;
    }
    if (m.t === 'action') {
      if (!room.started || room.game.status === 'OVER') return;
      const f = Object.keys(room.human).find(k => room.human[k] === info.playerId);
      if (!f) { send(ws, { t: 'error', text: '你未执掌势力' }); return; }
      if (room.submitted.has(f)) { send(ws, { t: 'error', text: '本回合已提交' }); return; }
      const acts = Array.isArray(m.actions) ? m.actions.slice(0, 6) : [];
      if (!validateActions(acts, room.game.factions[f].ap)) { send(ws, { t: 'error', text: '行动点超限或非法' }); return; }
      room.actions[f] = acts;
      room.submitted.add(f);
      broadcastState(room);
      if (allHumansSubmitted(room)) doResolve(room).catch(e => console.error('[doResolve]', e));
      return;
    }
  });
  ws.on('close', () => {
    const info = clients.get(ws);
    if (!info) return;
    const { roomId, playerId } = info;
    clients.delete(ws);
    // 宽限期后再清理：手机切后台/网络抖动会短暂断线，若马上判定"离场"，房主一重连就丢了身份，
    //   于是再也看不到「开始游戏」按钮 —— 这是"房主无法开始"的真凶。给 8 秒重连窗口。
    setTimeout(() => {
      const room = rooms.get(roomId);
      if (!room) return;
      // 期间该玩家若已用同一 playerId 重连，clients 里会有新绑定，此时不清理
      for (const [, i] of clients) if (i.roomId === roomId && i.playerId === playerId) return;
      // ★ 房主离线：房间挂起等待，绝不删房主身份/不删房间，否则房主一回来就变路人
      if (room.host === playerId) {
        FKEYS.forEach(f => { if (room.human[f] === playerId) room.human[f] = null; }); // 势力转 AI 托管，但保留 host 与玩家登记
        if (room.players[playerId]) room.players[playerId].offline = true;
        broadcastState(room);
        return;
      }
      // 【关键修复·联机 bug】普通玩家离线：势力转 AI 托管，但**保留 players 登记与离线标记**。
      //   原先此处 `delete room.players[playerId]`，导致重连时 knownId 判定失败 → 服务器改发全新
      //   playerId → 玩家再也认不回自己执掌的势力。其后果是玩家点了 3 次练兵、却因"未执掌势力"
      //   提交失败，而 AI 接管后替其出兵扩张 —— 正是"我点练兵却提示扩张"的真凶。
      FKEYS.forEach(f => { if (room.human[f] === playerId) room.human[f] = null; });
      // 从未执掌任何势力者（纯旁观/还没选势力）离线即移出，避免房间登记泄漏；
      //   曾执掌势力者保留登记（offline 标记），供其重连时归还势力。
      const wasOwner = room.players[playerId] && room.players[playerId].faction;
      if (wasOwner) room.players[playerId].offline = true;
      else delete room.players[playerId];
      // 房间真正空掉（无任何在线玩家、也无房主登记）才回收
      const anyOnline = Object.values(room.players).some(p => !p.offline);
      if (Object.keys(room.players).length === 0 || (!anyOnline && !room.players[room.host])) { rooms.delete(roomId); return; }
      if (room.started && allHumansSubmitted(room)) doResolve(room).catch(e => console.error('[doResolve/close]', e));
      broadcastState(room);
    }, 8000);
  });
});

// 行动点校验：价目表唯一来源在 engine.js 的 ACTION_COST（此处原先自带一份，已与引擎漂移）
function validateActions(acts, ap) {
  let used = 0;
  for (const a of acts) {
    if (!a || typeof a.type !== 'string') return false;
    used += actionCost(a.type);
  }
  return used <= ap;
}

server.listen(PORT, '0.0.0.0', () => console.log(`乱世五方联机服务已启动: http://localhost:${PORT}`));
