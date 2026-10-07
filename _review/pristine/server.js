// 乱世三方 · 联机服务端：HTTP 托管客户端 + WebSocket 房间
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createGame, resolveRound, aiActions, FKEYS, SITES, mergeFaction, checkVictory, checkElimination, resolveWishByGM } = require('./engine');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  const fp = path.join(PUBLIC, p);
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'text/plain' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map(); // roomId -> room
const clients = new Map(); // ws -> {roomId, playerId}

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
      submitted: room.submitted.has(f),
      wishUsed: !!s.wishUsed,
      alive: s.alive !== false,
      eliminatedAt: s.eliminatedAt || null,
      eliminatedReason: s.eliminatedReason || null,
    };
  });
  return {
    t: 'state',
    roomId: room.id,
    started: room.started,
    round: g.round,
    status: g.status,
    winner: g.winner,
    winReason: g.winReason,
    yourFaction,
    isHost,
    factions,
    sites: g.sites.map(s => ({ id: s.id, name: s.name, owner: s.owner, defense: s.baseDef + s.defBonus, x: s.x, y: s.y, secret: !!s.secret, adj: s.adj, output: s.output, role: s.role })),
    rel: g.rel,
    allies: g.allies,
    vassal: g.vassal,
    pacts: g.pacts,
    curses: g.curses,
    bans: g.bans,
    puppets: g.puppets,
    eliminatedThisTurn: room.eliminatedThisTurn || [],
    log: g.log.slice(-40),
  };
}

function newRoom(name) {
  const id = genId(5);
  const room = {
    id, players: {}, human: { civilian: null, bandit: null, esper: null, merchant: null, royalist: null },
    game: createGame(), started: false, submitted: new Set(), actions: { civilian: [], bandit: [], esper: [], merchant: [], royalist: [] },
    host: null, eliminatedThisTurn: [],
  };
  rooms.set(id, room);
  return room;
}

function startGame(room) {
  room.started = true;
  room.game.status = 'PLAYING';
  room.game.round = 0;
  // 未选的势力交给 AI
  FKEYS.forEach(f => { if (!room.human[f]) room.game.factions[f].controller = 'ai'; });
  beginRound(room);
}
function beginRound(room) {
  room.submitted = new Set();
  room.actions = { civilian: [], bandit: [], esper: [], merchant: [], royalist: [] };
  // 人机（AI）许愿阶段：自由书写，天道公断（每势力仅一次）
  if (room.game.round >= 2) {
    FKEYS.forEach(f => {
      if (room.human[f]) return;                       // 仅 AI 自动许愿
      if (room.game.factions[f].wishUsed) return;
      if (room.game.factions[f].alive === false) return;
      if (Math.random() < 0.25) gmWish(room, f, aiWishText(f));
    });
  }
  broadcastState(room);
}
function allHumansSubmitted(room) {
  return FKEYS.filter(f => room.human[f] && room.game.factions[f].alive !== false).every(f => room.submitted.has(f));
}
function doResolve(room) {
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
  beginRound(room);
}

// 许愿公断：天道（GM）为唯一衡量标准，即时裁决（无投票）
function gmWish(room, fac, text) {
  const g = room.game;
  if (g.factions[fac].wishUsed) return;
  g.factions[fac].wishUsed = true;
  g.log.push(`【许愿】${g.factions[fac].name}向天道祈愿：${ (text || '').trim().slice(0, 50) || '（心念）' }`);
  const beforeAlive = FKEYS.filter(f => g.factions[f].alive !== false);
  const res = resolveWishByGM(g, fac, text);
  res.lines.forEach(l => g.log.push(l));
  if (!res.reasonable) {
    g.factions[fac].alive = false;
    g.factions[fac].eliminatedAt = g.round;
    g.factions[fac].eliminatedReason = '许愿狂悖，势力并入最强';
    room.human[fac] = null; // 出局者转 AI/旁观
    const afterAlive = FKEYS.filter(f => g.factions[f].alive !== false);
    room.eliminatedThisTurn = beforeAlive.filter(f => !afterAlive.includes(f));
  }
  const v = checkVictory(g);
  if (v) { g.status = 'OVER'; g.winner = v.w; g.winReason = v.r; g.log.push(`★ ${g.factions[v.w].name} 胜利：${v.r}`); }
  else checkElimination(g);
}

// 人机（AI）势力的自由许愿文本：各自风骨，天马行空
function aiWishText(fac) {
  const pool = {
    civilian: ['愿天下苍生皆得温饱，五谷丰登', '愿与土匪永以为好，世代不相犯', '愿城池永固，生灵免遭兵燹', '离间土匪与异能者，令其自相残杀'],
    bandit: ['愿刀枪入库，劫富以济己身', '愿兵威震慑商盟，令其不敢来犯', '离间商盟与保皇党，坐收渔利', '求一往无前之勇，所向披靡'],
    esper: ['愿灵台清明，神通广大无边', '诅咒保皇党气运衰败，祸事连连', '祈星河倒悬，天地为之变色', '愿移星换斗，夺一城为道场'],
    merchant: ['愿金银滚滚，富可敌国', '愿令土匪俯首称臣，为我驱策', '愿市舶不绝，垄断天下财货', '离间平民与保皇党，专心逐利'],
    royalist: ['愿王师北定，法统重光', '愿令商盟归附，纳贡称臣', '愿与平民永以为好，共匡社稷', '诅咒土匪气数将尽，天诛其首'],
  };
  const arr = pool[fac] || ['愿天命眷顾，福泽绵长'];
  return arr[Math.floor(Math.random() * arr.length)];
}

wss.on('connection', ws => {
  ws.on('message', msg => {
    let m; try { m = JSON.parse(msg); } catch { return; }
    const info = clients.get(ws);
    if (m.t === 'create') {
      const room = newRoom(m.name || '房主');
      const id = pid();
      room.players[id] = { name: m.name || '房主' };
      room.host = id;
      clients.set(ws, { roomId: room.id, playerId: id });
      send(ws, { t: 'created', roomId: room.id, playerId: id });
      broadcastState(room);
      return;
    }
    if (m.t === 'join') {
      const room = rooms.get(m.roomId);
      if (!room) { send(ws, { t: 'error', text: '房间不存在' }); return; }
      const id = pid();
      room.players[id] = { name: m.name || '玩家' };
      clients.set(ws, { roomId: room.id, playerId: id });
      send(ws, { t: 'joined', roomId: room.id, playerId: id });
      broadcastState(room);
      return;
    }
    if (!info) return;
    const room = rooms.get(info.roomId);
    if (!room) return;

    if (m.t === 'pick') {
      const f = m.faction;
      if (!FKEYS.includes(f)) return;
      // 若该势力被别人占，拒绝
      if (room.human[f] && room.human[f] !== info.playerId) { send(ws, { t: 'error', text: '该势力已被他人选择' }); return; }
      room.human[f] = info.playerId;
      broadcastState(room);
      return;
    }
    if (m.t === 'unpick') {
      const f = m.faction;
      if (room.human[f] === info.playerId) { room.human[f] = null; broadcastState(room); }
      return;
    }
    if (m.t === 'start') {
      if (room.host !== info.playerId) { send(ws, { t: 'error', text: '只有房主能开始' }); return; }
      if (room.started) return;
      startGame(room);
      return;
    }
    if (m.t === 'wish') {
      if (!room.started || room.game.status !== 'PLAYING') return;
      const f = Object.keys(room.human).find(k => room.human[k] === info.playerId);
      if (!f) { send(ws, { t: 'error', text: '你未执掌势力' }); return; }
      const fc = room.game.factions[f];
      if (fc.wishUsed) { send(ws, { t: 'error', text: '你已许过愿（每人仅一次）' }); return; }
      if (fc.pop <= 0) { send(ws, { t: 'error', text: '你已出局' }); return; }
      const text = (m.text || '').toString().slice(0, 50);
      if (!text.trim()) { send(ws, { t: 'error', text: '请写下你的愿望（50字以内）' }); return; }
      gmWish(room, f, text);   // 天道公断：即时裁决，无投票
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
      if (allHumansSubmitted(room)) doResolve(room);
      return;
    }
  });
  ws.on('close', () => {
    const info = clients.get(ws);
    if (!info) return;
    const room = rooms.get(info.roomId);
    if (room) {
      // 该玩家执掌的势力转 AI
      FKEYS.forEach(f => { if (room.human[f] === info.playerId) room.human[f] = null; });
      delete room.players[info.playerId];
      if (room.started && allHumansSubmitted(room)) doResolve(room);
    }
    clients.delete(ws);
  });
});

function validateActions(acts, ap) {
  let used = 0;
  for (const a of acts) {
    if (!a || typeof a.type !== 'string') return false;
    const cost = (['expand','cast','bribe','settle','raid','decree'].includes(a.type)) ? 2 : 1;
    used += cost;
  }
  return used <= ap;
}

server.listen(PORT, '0.0.0.0', () => console.log(`乱世五方联机服务已启动: http://localhost:${PORT}`));
