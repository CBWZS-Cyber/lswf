#!/usr/bin/env node
// 网页端连接诊断：区分「服务器问题」与「本机浏览器/代理问题」
// 在页面里分别测 HTTP fetch 与裸 WebSocket，并把错误原文打出来。
// 用法：node _review/webdiag.js [BASE] [CDP_PORT]
const BASE = process.argv[2] || 'http://39.105.223.8:3000';
const PORT = Number(process.argv[3] || 9334);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let conn, id = 0, pending = new Map(), listeners = [];
class CDP {
  constructor(u) {
    this.ws = new WebSocket(u); this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = e => { const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const {res, rej} = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
      else if (m.method) listeners.forEach(f => f(m)); };
  }
  send(method, params = {}, sessionId) { const i = ++id;
    return new Promise((res, rej) => { pending.set(i, {res, rej});
      this.ws.send(JSON.stringify({id: i, method, params, ...(sessionId ? {sessionId} : {})}));
      setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error('timeout ' + method)); } }, 30000); }); }
}

(async () => {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  conn = new CDP(v.webSocketDebuggerUrl); await conn.ready;
  const {targetId} = await conn.send('Target.createTarget', {url: 'about:blank'});
  const {sessionId: sid} = await conn.send('Target.attachToTarget', {targetId, flatten: true});
  await conn.send('Runtime.enable', {}, sid);
  await conn.send('Log.enable', {}, sid);
  await conn.send('Page.enable', {}, sid);
  // 自动关掉 alert，避免把页面冻住
  listeners.push(m => { if (m.method === 'Page.javascriptDialogOpening') {
    console.log('  ⚠ 页面弹窗:', m.params.type, JSON.stringify(m.params.message).slice(0, 120));
    conn.send('Page.handleJavaScriptDialog', {accept: true}, sid).catch(() => {}); } });

  const ev = e => conn.send('Runtime.evaluate', {expression: `(async()=>{${e}})()`, returnByValue: true, awaitPromise: true}, sid).then(r => r.result && r.result.value);

  console.log(`\n=== 连接诊断 · ${BASE} ===\n`);
  await conn.send('Page.navigate', {url: BASE}, sid);
  await sleep(9000);

  console.log('1) 页面状态');
  console.log('   hdrStatus =', JSON.stringify(await ev(`return document.getElementById('hdrStatus').textContent`)));
  console.log('   location  =', await ev(`return location.href`));

  console.log('\n2) 页内 HTTP fetch /api/version');
  console.log('  ', await ev(`try{const r=await fetch('${BASE}/api/version?t='+Date.now());return r.status+' '+ (await r.text()).slice(0,60);}catch(e){return 'ERR: '+e.message}`));

  console.log('\n3) 页内裸 WebSocket（12s 内看 readyState）');
  console.log('  ', await ev(`
    const url='ws://'+location.host;
    return await new Promise(res=>{
      const w=new WebSocket(url); let done=false;
      const fin=s=>{if(!done){done=true;res(s);}};
      w.onopen=()=>fin('open ✓ ('+url+')');
      w.onerror=()=>fin('onerror ✗ ('+url+')');
      w.onclose=e=>fin('onclose code='+e.code+' reason='+JSON.stringify(e.reason||'')+' wasClean='+e.wasClean);
      setTimeout(()=>fin('12s 后仍未 open，readyState='+w.readyState),12000);
    })`));

  console.log('\n4) 同源 ws 对比：数据 JSON 目标 —— 直连 IP 与 location.host 是否一致');
  console.log('   location.host =', await ev(`return location.host`));
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });
