// 联调：模拟两名玩家(平民/土匪) + 异能者AI，跑完整对局
const WebSocket = require('ws');
const URL = 'ws://localhost:3000';
const log = [];

function mkPlayer(name, faction, strat) {
  return new Promise(resolve => {
    const ws = new WebSocket(URL);
    let roomId = null, pid = null, myFac = faction, done = false;
    ws.on('open', () => {
      if (!roomId) ws.send(JSON.stringify(name === 'A' ? { t: 'create', name } : { t: 'join', roomId: globalRoom, name }));
    });
    ws.on('message', ev => {
      const m = JSON.parse(ev);
      if (m.t === 'created') { roomId = m.roomId; globalRoom = roomId; pid = m.playerId; ws.send(JSON.stringify({ t: 'pick', faction })); }
      else if (m.t === 'joined') { roomId = m.roomId; pid = m.playerId; ws.send(JSON.stringify({ t: 'pick', faction })); }
      else if (m.t === 'state') {
        if (m.status === 'LOBBY' && m.isHost && m.yourFaction === faction) ws.send(JSON.stringify({ t: 'start' }));
        if (m.status === 'PLAYING' && !m.factions[faction].submitted) {
          const acts = strat(m, faction);
          ws.send(JSON.stringify({ t: 'action', actions: acts }));
        }
        if (m.status === 'OVER') { log.push(`[${name}/${faction}] 结局: ${m.winner} - ${m.winReason} 回合${m.round}`); done = true; resolve(); }
      }
      else if (m.t === 'error') log.push(`[${name}] ERROR: ${m.text}`);
    });
  });
}

let globalRoom = null;
// 策略：平民爆兵+扩张，土匪练武+扩张
function stratA(s, f) {
  const acts = [];
  const exp = s.sites.find(x => x.owner !== f && x.adj.some(a => s.sites.some(y => y.owner === f && y.id === a)));
  if (exp) { acts.push({ type: 'expand', site: exp.id }); acts.push({ type: 'produce' }); } // 2+1=3
  else { acts.push({ type: 'produce' }); acts.push({ type: 'recruit' }); acts.push({ type: 'train' }); } // 3
  return acts;
}
function stratB(s, f) {
  const acts = [];
  const exp = s.sites.find(x => x.owner !== f && x.adj.some(a => s.sites.some(y => y.owner === f && y.id === a)));
  if (exp) { acts.push({ type: 'expand', site: exp.id }); acts.push({ type: 'train' }); } // 2+1=3
  else { acts.push({ type: 'train' }); acts.push({ type: 'produce' }); acts.push({ type: 'recruit' }); }
  return acts;
}

(async () => {
  const p1 = mkPlayer('A', 'civilian', stratA);
  await new Promise(r => setTimeout(r, 300));
  const p2 = mkPlayer('B', 'bandit', stratB);
  await Promise.race([Promise.all([p1, p2]), new Promise(r => setTimeout(r, 20000))]);
  console.log(log.join('\n') || '无输出（可能卡住）');
  process.exit(0);
})();
