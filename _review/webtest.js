#!/usr/bin/env node
// 乱世五方 · 网页端「陌生人第一次玩」端到端实测（真实浏览器，CDP 驱动）
//
// 模拟场景：A 标签页建房（房主）→ 拿到房间码 → B 标签页用邀请链接加入 → 两人选势力 → 房主开局。
// 全程抓 console error / 未捕获异常 / 页面加载失败 —— 这才是"请别人玩"最怕翻车的地方。
//
// 前置：先起一个独立 Edge（别用主浏览器 profile）：
//   msedge.exe --user-data-dir=<项目内目录> --remote-debugging-port=9334 --no-first-run \
//              --no-default-browser-check --new-window about:blank
//
// 用法：node _review/webtest.js [BASE] [CDP_PORT]
//
// 🔴 每跑一次都会在目标服上建 1 个房间。**默认请打本地**（http://127.0.0.1:3111），
//    只有发版前才打线上，且跑完必须确认房间已释放（脚本已自带关页签释放）。
//    2026-10-07 教训：连打三次线上，线上房间列表里堆了一串测试房。
const BASE = process.argv[2] || 'http://39.105.223.8:3000';
const PORT = Number(process.argv[3] || 9334);

let conn;
const problems = [];
const TRACE = process.env.WS_TRACE === '1';
const sleep = ms => new Promise(r => setTimeout(r, ms));

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error('CDP 连接失败'));
    });
    this.ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const {res, rej} = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      } else if (m.method) {
        this.listeners.forEach(f => f(m));
      }
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, {res, rej});
      this.ws.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('超时: ' + method)); } }, 20000);
    });
  }
}

class Page {
  constructor(sessionId, targetId, label) { this.sid = sessionId; this.targetId = targetId; this.label = label; this.errs = []; this.frames = []; }
  eval(expr) {
    return conn.send('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true}, this.sid)
      .then(r => {
        if (r.exceptionDetails) throw new Error('页面内异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result?.value;
      });
  }
  async goto(url) {
    await conn.send('Page.enable', {}, this.sid);
    await conn.send('Network.enable', {}, this.sid);   // 抓 WS 原始帧（WS_TRACE=1 时打印）
    const loaded = new Promise(res => {
      const f = m => { if (m.method === 'Page.loadEventFired' && m.sessionId === this.sid) { conn.listeners.splice(conn.listeners.indexOf(f), 1); res(); } };
      conn.listeners.push(f);
    });
    await conn.send('Page.navigate', {url}, this.sid);
    await Promise.race([loaded, sleep(20000)]);
  }
  async waitFor(expr, timeout = 20000, desc = expr) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { const v = await this.eval(expr); if (v) return v; } catch (e) { /* 页面还没就绪 */ }
      await sleep(250);
    }
    throw new Error(`[${this.label}] 等待超时：${desc}`);
  }
}

async function newPage(label) {
  const {targetId} = await conn.send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await conn.send('Target.attachToTarget', {targetId, flatten: true});
  await conn.send('Runtime.enable', {}, sessionId);
  await conn.send('Log.enable', {}, sessionId);
  return new Page(sessionId, targetId, label);
}

const ok = (name, pass, extra = '') =>
  console.log(`  ${pass ? '✅' : '❌'} ${name}${extra ? '  ' + extra : ''}`) || (pass || problems.push(name));

(async () => {
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  conn = new CDP(ver.webSocketDebuggerUrl);
  await conn.ready;

  // 抓错：console.error / 未捕获异常 / 网络或资源加载失败
  conn.listeners.push(m => {
    // alert/confirm 会把页面 JS 冻住 —— 必须自动关掉，否则后续 eval 全部超时
    if (m.method === 'Page.javascriptDialogOpening') {
      console.log(`  ⚠ 页面弹窗[${m.params.type}]: ${JSON.stringify(m.params.message).slice(0, 120)}`);
      conn.send('Page.handleJavaScriptDialog', {accept: true}, m.sessionId).catch(() => {});
      return;
    }
    const p = pages.find(x => x.sid === m.sessionId);
    if (!p) return;
    // WS 原始帧（WS_TRACE=1 时打印收发的关键帧）—— 用来定位"提交了但服务端没记下"这类问题
    if (TRACE && (m.method === 'Network.webSocketFrameSent' || m.method === 'Network.webSocketFrameReceived')) {
      const dir = m.method.endsWith('Sent') ? '→发' : '←收';
      const pl = String(m.params.response?.payloadData || '').slice(0, 260);
      if (/(action|submitted|round)/.test(pl)) p.frames.push(`${dir} ${pl}`);
    }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      p.errs.push(`console.${m.params.type}: ` + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      p.errs.push('未捕获异常: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      p.errs.push(`[${m.params.entry.source}] ` + String(m.params.entry.text).slice(0, 200));
    }
  });

  const pages = [];
  console.log(`\n=== 网页端端到端实测 · ${BASE} ===\n`);

  // ── A：房主 ──
  const A = await newPage('房主');
  pages.push(A);
  await A.goto(BASE);
  await A.waitFor(`document.getElementById('lobby') && !document.getElementById('lobby').classList.contains('hidden')`, 15000, '大厅出现');
  ok('A1 大厅正常渲染', true);
  // ⚠️ 必须等真正连上再操作：状态先是「连接中…」，此时点建房会弹提示把页面冻住
  const st = await A.waitFor(
    `(s => (s.includes('已连接') ? s : ''))(document.getElementById('hdrStatus').textContent)`,
    15000, 'WebSocket 连上（状态=已连接）');
  ok('A2 WebSocket 连接成功', st.includes('已连接'), `状态="${st}"`);
  ok('A3 昵称框有提示文字', await A.eval(`!!document.querySelector('.hint') && document.querySelector('.hint').textContent.includes('玩家N号')`));

  await A.eval(`(()=>{const n=document.getElementById('name');n.value='测试房主';n.dispatchEvent(new Event('input'));return 1})()`);
  await A.eval(`document.getElementById('createBtn').click()`);
  const code = await A.waitFor(`(document.getElementById('hdrCode').textContent.match(/[A-Z0-9]{5}/)||[''])[0]`, 15000, '拿到房间码');
  ok('A4 建房成功', /^[A-Z0-9]{5}$/.test(code), `房间码=${code}`);
  const invite = await A.eval(`document.getElementById('inviteUrl').value`);
  ok('A5 邀请链接已生成', invite.includes('?room=' + code), invite);

  // ── B：被邀请的人（用邀请链接）──
  const B = await newPage('被邀请者');
  pages.push(B);
  await B.goto(invite);
  await B.waitFor(`(document.getElementById('hdrCode').textContent.match(/[A-Z0-9]{5}/)||[''])[0] === '${code}'`, 20000, 'B 进入房间');
  ok('A6 邀请链接可直接进房（陌生人路径）', true);

  // 两人各选一个势力
  await A.eval(`(()=>{const b=[...document.querySelectorAll('#facCards button')].find(x=>x.textContent.trim()==='选择');if(b)b.click();return 1})()`);
  await B.eval(`(()=>{const b=[...document.querySelectorAll('#facCards button')].filter(x=>x.textContent.trim()==='选择').pop();if(b)b.click();return 1})()`);
  await sleep(1800);

  const tagsA = JSON.parse(await A.eval(`JSON.stringify([...document.querySelectorAll('#facCards .fac .tag')].map(t=>t.textContent))`));
  const takenNames = tagsA.filter(t => t.startsWith('玩家：')).map(t => t.slice(3));
  ok('A7 被占势力的名字都带编号（无裸「玩家」）',
    takenNames.length > 0 && takenNames.every(n => /^玩家\d+号$/.test(n) || n === '测试房主'), JSON.stringify(tagsA));

  const seatA = (await A.eval(`document.getElementById('pickIdentity').textContent`)).replace(/\s+/g, ' ');
  const seatB = (await B.eval(`document.getElementById('pickIdentity').textContent`)).replace(/\s+/g, ' ');
  ok('A8 「在座」名单列出真实名字', seatA.includes('测试房主') && /玩家\d+号/.test(seatA), seatA);
  ok('A8b 双方看到的在座名单一致', seatA.slice(seatA.indexOf('在座')) === seatB.slice(seatB.indexOf('在座')), seatB);

  // 开局
  await A.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='开始游戏');if(b)b.click();return 1})()`);
  await A.waitFor(`document.getElementById('game') && !document.getElementById('game').classList.contains('hidden')`, 20000, '进入对局界面');
  ok('A9 房主可开局（2 人房）', await A.eval(`(state && state.started) === true`));

  const panelsA = JSON.parse(await A.eval(`JSON.stringify([...document.querySelectorAll('#facPanels .fac h3 .tag')].map(t=>t.textContent))`));
  ok('A10 对局内五方归属者全部挂名（无裸「玩家」）',
    panelsA.length === 5 && panelsA.every(t => /^玩家\d+号$/.test(t) || t === '测试房主' || /^AI \d+号$/.test(t) || t === '已出局'),
    JSON.stringify(panelsA));

  const apA = await A.eval(`document.getElementById('apLeft').textContent`);
  ok('A11 行动点已下发', /^\d+$/.test(apA) && Number(apA) > 0, `剩余行动点=${apA}`);
  ok('A12 天命卡有内容', (await A.eval(`document.getElementById('mandateBody').textContent.trim().length`)) > 0);
  ok('A13 好感度矩阵已渲染', await A.eval(`document.querySelectorAll('#relTable tr').length >= 6`));

  // ── 真打一回合：两边各排一个行动并提交，看战报是否随结算更新 ──
  //   ⚠️ 回合号**从 0 开始**（engine.js createGame 的 round:0，第一次结算后才变 1），
  //      所以判据是"战报增长"，不能写 `round >= 2`（曾因此误报 3 次）。
  const roundBefore = Number(await A.eval(`document.getElementById('roundNo').textContent`));
  const logBefore = await A.eval(`document.getElementById('log').children.length`);
  for (const p of [A, B]) {
    await p.eval(`(()=>{const b=document.querySelector('#actBtns button');if(b)b.click();return 1})()`);
    await sleep(500);
    const d1 = await p.eval(`JSON.stringify({排入: document.getElementById('myActs').children.length, 提交键禁用: document.getElementById('submitBtn').disabled, 提示: document.getElementById('submitHint').textContent})`);
    console.log(`     · [${p.label}] 排行动后 → ${d1}`);
    await p.eval(`(()=>{const b=document.getElementById('submitBtn');if(b&&!b.disabled)b.click();return 1})()`);
    await sleep(600);
    const d2 = await p.eval(`JSON.stringify({已提交: (state&&state.factions&&state.yourFaction)?state.factions[state.yourFaction].submitted:null, 提示: document.getElementById('submitHint').textContent})`);
    console.log(`     · [${p.label}] 提交后   → ${d2}`);
  }
  let logAfter = logBefore, roundAfter = roundBefore;
  try {
    await A.waitFor(`document.getElementById('log').children.length > ${logBefore}`, 30000, '回合结算（战报增长）');
  } catch (e) {
    console.log('     · 超时未结算，当前状态: ' + await A.eval(`JSON.stringify({回合: document.getElementById('roundNo').textContent, 状态: state&&state.status, 战报行: document.getElementById('log').children.length})`));
  }
  logAfter = await A.eval(`document.getElementById('log').children.length`);
  roundAfter = Number(await A.eval(`document.getElementById('roundNo').textContent`));
  ok('A14 双方提交 → 回合结算 → 战报增长', logAfter > logBefore, `战报 ${logBefore} → ${logAfter} 行；回合 ${roundBefore} → ${roundAfter}`);

  if (TRACE) {
    console.log('\n=== B（被邀请者）WS 关键帧 ===');
    B.frames.slice(-24).forEach(f => console.log('   ' + f));
  }

  // ── 报错汇总 ──
  console.log('\n=== 页面报错 ===');
  let errTotal = 0;
  for (const p of pages) {
    const real = p.errs.filter(e => !/favicon|net::ERR_ABORTED/.test(e));
    errTotal += real.length;
    console.log(`  [${p.label}] ${real.length} 条`);
    real.slice(0, 6).forEach(e => console.log('     - ' + e));
  }

  // ── 自查完毕，**立即关掉自己开的页签**：关页签 = 断 ws = 服务端当场释放房间 ──
  //   （不在别人的服务器上留垃圾房；本地跑时同样遵守，习惯统一）
  for (const p of pages) {
    try { await conn.send('Target.closeTarget', {targetId: p.targetId}); } catch (e) { /* 已关 */ }
  }
  console.log(`  （已关闭 ${pages.length} 个测试页签，房间随之释放）`);

  console.log(`\n结论：${problems.length === 0 && errTotal === 0 ? '✅ 全通过，无页面报错' : `❌ 有 ${problems.length} 项失败 / ${errTotal} 条页面报错`}`);
  process.exit(problems.length || errTotal ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });
