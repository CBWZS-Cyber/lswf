// 用法：node _review/namefix_check.js [BASE] [CDP_PORT]
// 验证本次三修：① 选势力页 AI 带编号；② 选势力页可改昵称且生效；③ 页面无报错。
// 全程打【本地】，跑完自动关页签（= 断 ws = 服务端当场释放房间）。参照 webtest.js 的 CDP 模式。
const BASE = process.argv[2] || 'http://127.0.0.1:3111';
const PORT = Number(process.argv[3] || 9334);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let conn;

async function mkConn() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  return await new Promise(res => {
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    let id = 0; const pend = new Map(); const listeners = [];
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id != null) {
        const p = pend.get(m.id);
        if (p) { pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
      } else listeners.forEach(f => f(m));
    };
    ws.onopen = () => res({
      send: (method, params, sessionId) => new Promise((res2, rej2) => {
        const i = ++id; pend.set(i, { res: res2, rej: rej2 });
        ws.send(JSON.stringify({ id: i, method, params: params || {}, sessionId }));
      }),
      listeners, ws,
    });
  });
}

const problems = [];
function ok(name, cond, extra = '') {
  console.log(`  ${cond ? '✓' : '✗'} ${name}${extra ? '   [' + extra + ']' : ''}`);
  if (!cond) problems.push(name);
}

class Page {
  constructor(sid, label) { this.sid = sid; this.label = label; this.errs = []; }
  async eval(expr) {
    const r = await conn.send('Runtime.evaluate',
      { expression: expr, returnByValue: true, awaitPromise: true }, this.sid);
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.text + ' :: ' +
        (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
    }
    return r.result.value;
  }
  async goto(url) {
    await conn.send('Page.enable', {}, this.sid);
    const loaded = new Promise(res => {
      const f = m => {
        if (m.method === 'Page.loadEventFired' && m.sessionId === this.sid) {
          conn.listeners.splice(conn.listeners.indexOf(f), 1); res();
        }
      };
      conn.listeners.push(f);
    });
    await conn.send('Page.navigate', { url }, this.sid);
    await Promise.race([loaded, sleep(20000)]);
  }
  async waitFor(expr, ms = 15000, desc = '') {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { if (await this.eval(expr)) return true; } catch (e) { /* 重试 */ }
      await sleep(250);
    }
    throw new Error('超时: ' + (desc || expr));
  }
}

(async () => {
  conn = await mkConn();
  // alert 会冻住页面 → 必须自动关掉，否则后续 eval 全部超时
  conn.listeners.push(m => {
    if (m.method === 'Page.javascriptDialogOpening') {
      conn.send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => {});
    }
  });
  const pages = [];
  conn.listeners.push(m => {
    const p = pages.find(x => x.sid === m.sessionId);
    if (!p) return;
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      p.errs.push('console.' + m.params.type + ': ' +
        m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 180));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      p.errs.push('未捕获异常: ' +
        (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description ||
         m.params.exceptionDetails.text || '').slice(0, 180));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      p.errs.push('[' + m.params.entry.source + '] ' + String(m.params.entry.text).slice(0, 180));
    }
  });

  const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true });
  await conn.send('Runtime.enable', {}, sessionId);
  await conn.send('Log.enable', {}, sessionId);
  const A = new Page(sessionId, '房主');
  pages.push(A);

  console.log(`\n目标 ${BASE}   (CDP ${PORT})\n`);

  // ── 建房：不填昵称，模拟"链接进来没机会取名"的处境 ──
  await A.goto(BASE);
  await A.waitFor(`document.getElementById('hdrStatus').textContent.includes('已连接')`, 15000, 'WS 已连接');
  ok('A1 连接成功', true);
  await A.eval(`(()=>{document.getElementById('name').value='';document.getElementById('createBtn').click();return 1})()`);
  await A.waitFor(`!document.getElementById('pick').classList.contains('hidden')`, 15000, '进入选势力页');
  await sleep(1200);

  const cards = await A.eval(`JSON.stringify([...document.querySelectorAll('#facCards .fac')]
    .map(c=>({n:c.querySelector('h3').textContent.trim(), s:c.querySelector('.tag').textContent.trim()})))`);
  console.log('     · 选势力卡: ' + cards);
  const arr = JSON.parse(cards);
  const aiTags = arr.map(c => c.s).filter(s => /^AI /.test(s));
  ok('A2 未被选的势力都带 AI 编号', aiTags.length === arr.length && aiTags.every(s => /^AI \d+号/.test(s)),
    aiTags.join(' | '));
  ok('A3 编号连续 1..N', JSON.stringify(aiTags.map(s => parseInt(s.match(/\d+/)[0], 10))) ===
    JSON.stringify(aiTags.map((_, i) => i + 1)), aiTags.map(s => s.match(/\d+/)[0]).join(','));

  // ── 选势力页改名 ──
  ok('A4 选势力页有改名入口',
    await A.eval(`!!document.getElementById('pickName') && !!document.getElementById('pickNameBtn')`));
  console.log('     · 昵称框 placeholder: ' + await A.eval(`document.getElementById('pickName').placeholder`));
  await A.eval(`(()=>{document.getElementById('pickName').value='李想';document.getElementById('pickNameBtn').click();return 1})()`);
  await sleep(1500);

  // 未选势力时快照不带 humanName → 选一方后才能在"在座"里看到名字
  await A.eval(`(()=>{const b=[...document.querySelectorAll('#facCards .fac button')]
    .find(x=>x.textContent.trim()==='选择');if(b)b.click();return 1})()`);
  await sleep(1600);
  const idTxt = await A.eval(`document.getElementById('pickIdentity').textContent`);
  console.log('     · 选势力后身份行: ' + idTxt);
  ok('A5 改名生效（在座列表出现「李想」）', idTxt.includes('李想'), idTxt.slice(0, 100));

  const arr2 = JSON.parse(await A.eval(`JSON.stringify([...document.querySelectorAll('#facCards .fac')]
    .map(c=>c.querySelector('.tag').textContent.trim()))`));
  console.log('     · 改名+选势力后各卡状态: ' + arr2.join(' | '));
  ok('A6 一方「你执掌」+ 其余仍带 AI 编号',
    arr2.some(s => s.includes('你执掌')) && arr2.filter(s => /^AI \d+号/.test(s)).length === arr2.length - 1,
    arr2.join(' | '));

  const errs = A.errs.filter(e => !/favicon/i.test(e));
  ok('A7 页面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' ; '));

  // ── 自清：关页签 = 断 ws = 服务端当场释放房间 ──
  await conn.send('Target.closeTarget', { targetId });
  console.log('\n已关闭页签（房间当场释放）');
  console.log(`\n结论：${problems.length === 0 ? '✅ 全通过' : '❌ ' + problems.length + ' 项失败: ' + problems.join(', ')}`);
  conn.ws.close();
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
