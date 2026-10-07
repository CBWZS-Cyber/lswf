// ws_size_probe.js —— 联机网络开销实测：一个真实房间跑起来后，单条状态快照有多大
//   用法：node _review/ws_size_probe.js
const WebSocket = require('ws');
const W = process.argv[2] || 'ws://39.105.223.8:3000';

const a = new WebSocket(W), b = new WebSocket(W);
const sizes = [];
let reported = false;

function report() {
  if (reported) return;
  reported = true;
  const n = sizes.length;
  const avg = sizes.reduce((x, y) => x + y, 0) / n;
  const mx = Math.max.apply(null, sizes);
  console.log('  状态快照条数（甲收到的）  : ' + n);
  console.log('  平均单条                 : ' + avg.toFixed(0) + ' 字节（' + (avg / 1024).toFixed(1) + ' KB）');
  console.log('  最大单条                 : ' + mx + ' 字节（' + (mx / 1024).toFixed(1) + ' KB）');
  console.log('  单条在 3 Mbps 下的耗时    : ' + (avg * 8 / 3000000 * 1000).toFixed(1) + ' ms');
  console.log('  整局粗估上行（15 回合×5 人×2 广播）: ' + ((avg * 15 * 5 * 2) / 1048576).toFixed(2) + ' MB');
  a.close(); b.close();
  setTimeout(() => process.exit(0), 200);
}

a.on('open', () => a.send(JSON.stringify({ t: 'create', name: '甲' })));
a.on('message', r => {
  const m = JSON.parse(r);
  if (m.t === 'created') {
    b.send(JSON.stringify({ t: 'join', roomId: m.roomId, name: '乙' }));
    a.send(JSON.stringify({ t: 'pick', faction: 'royalist' }));
    b.send(JSON.stringify({ t: 'pick', faction: 'bandit' }));
  }
  if (m.t === 'state') {
    sizes.push(Buffer.byteLength(r));
    if (!m.started && sizes.length >= 4) a.send(JSON.stringify({ t: 'start' }));
    if (m.started) setTimeout(report, 1500);
  }
});
setTimeout(() => { console.log('  超时（没走到开局）'); process.exit(1); }, 25000);
