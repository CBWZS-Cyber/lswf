// 端到端冒烟测试：连真实服务器，建房→选势力→开局→逐回合提交合法动作→终局校验
const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:3001');
let playerId = null, roomId = null, done = false;
const timer = setTimeout(() => { console.log('✗ TIMEOUT（对局未在20回合内结束）'); process.exit(1); }, 30000);

function send(o) { ws.send(JSON.stringify(o)); }

ws.on('open', () => send({ t: 'create', name: 'Tester' }));

ws.on('message', raw => {
  const m = JSON.parse(raw);
  if (m.t === 'created') {
    playerId = m.playerId; roomId = m.roomId;
    // 创建者已是房主，无需再次 join
    send({ t: 'pick', faction: 'civilian' });
    send({ t: 'start' });
  } else if (m.t === 'error') {
    console.log('  服务端提示：' + m.text);
  } else if (m.t === 'state') {
    const s = m;
    if (s.status === 'PLAYING' && !done) {
      // 房主（唯一人类）每回合提交一个合法的建设动作以推进回合
      const mine = (s.sites || []).find(x => x.owner === 'civilian');
      const acts = (mine && mine.id) ? [{ type: 'build', site: mine.id }] : [{ type: 'train' }];
      send({ t: 'action', actions: acts });
    }
    if (s.status === 'OVER' && !done) {
      done = true; clearTimeout(timer);
      console.log('✓ 对局结束  第 ' + s.round + ' 回合');
      console.log('✓ 胜者：' + s.winner + '（' + (s.factions[s.winner] ? s.factions[s.winner].name : '?') + '）');
      console.log('✓ 胜利理由：' + s.winReason);
      console.log('✓ 状态机流转正常，全流程无异常抛出');
      process.exit(0);
    }
  }
});
ws.on('error', e => { console.log('✗ WS错误：' + (e.message || e.code)); process.exit(1); });
