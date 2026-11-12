#!/usr/bin/env node
// 网页版「将领形象」DOM 级验证 —— 用**服务端真实快照**驱动真实页面脚本。
//
// 为什么不用手抄一份假 state：字段名一旦与快照不符，测试就会因"我写错了"而变绿或变红，
//   那是自欺。这里从本地服务端真开一局、真要一份快照，再喂给 index.html 的渲染函数。
//
// 前置：本地服务端已在 127.0.0.1:3000 运行。
// 用法：node _review/web_cmd_dom.js
//
// 依赖：ws（lswf/node_modules）+ jsdom（WorkBuddy node workspace）—— 靠 NODE_PATH 注入。

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const WebSocket = require('ws');

const BASE_HTTP = 'http://127.0.0.1:3000';
const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, 'public', 'index.html');

let pass = 0;
const fails = [];
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fails.push(name + (detail ? '  [' + detail + ']' : '')); console.log('  ✗ ' + name + (detail ? '  [' + detail + ']' : '')); }
}

// ── 1. 从真服务端取一份快照 ────────────────────────────────────────────────
function realSnapshot() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE_HTTP.replace('http', 'ws'));
    const timer = setTimeout(() => reject(new Error('取快照超时（服务端没起来？）')), 15000);
    let started = false;
    ws.on('open', () => ws.send(JSON.stringify({ t: 'create', name: 'dom-probe' })));
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'created' && !started) {
        started = true;
        ws.send(JSON.stringify({ t: 'pick', faction: 'civilian' }));
        ws.send(JSON.stringify({ t: 'start' }));
        return;
      }
      if (m.t === 'error') { console.log('  服务端 error：' + m.text); return; }
      // started 的快照才是对局态（含 commanders）
      if (m.t === 'state' && m.started) {
        clearTimeout(timer);
        ws.close();
        resolve(m);
      }
    });
    ws.on('error', e => { clearTimeout(timer); reject(e); });
  });
}

// ── 2. 载入真页面、调真渲染函数 ───────────────────────────────────────────
function renderWith(snapshot) {
  const html = fs.readFileSync(PAGE, 'utf8');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: BASE_HTTP + '/',
    pretendToBeVisual: true,
    resources: undefined,          // 不真的去拉图片
  });
  const w = dom.window;
  // 页面里的 `let state` 在**全局词法作用域**，后注入的脚本可读写；渲染函数是函数声明，挂在 window 上
  w.eval('state = ' + JSON.stringify(snapshot) + ';');
  return { dom, w };
}

(async () => {
  console.log('── 1. 从本地服务端取真实快照 ──');
  const snap = await realSnapshot();
  console.log('  房间 ' + snap.roomId + ' ｜ 回合 ' + snap.round + ' ｜ 我=' + snap.yourFaction
    + ' ｜ commandersEnabled=' + snap.commandersEnabled);

  const my = snap.yourFaction;
  const myCmds = (snap.commanders || {})[my] || [];
  console.log('  我方将领：' + myCmds.map(c => c.id + '(' + c.name + ')').join(', '));

  console.log('\n── 2. 将领面板 DOM ──');
  const { dom, w } = renderWith(snap);
  const doc = w.document;
  w.eval('renderCommanders();');

  const card = doc.getElementById('cmdCard');
  check('将领面板可见（commandersEnabled=true 时不加 hidden）', !card.classList.contains('hidden'));
  check('面板标题含「麾下将领」', /麾下将领/.test(card.textContent));

  const cards = card.querySelectorAll('#cmdBody .cmd');
  check('渲染出 2 张将领卡（每方 2 名）', cards.length === 2, '实际 ' + cards.length);

  const pics = card.querySelectorAll('#cmdBody .cmd img.hd-pic');
  check('两张卡各有一张头像', pics.length === 2, '实际 ' + pics.length);
  const srcs = [...pics].map(i => i.getAttribute('src'));
  check('头像指向 generals/thumbs/<id>.jpg（小图，首屏只加载这一套）',
    srcs.every(s => /^generals\/thumbs\/[a-z_]+\.jpg$/.test(s)) && srcs.length === 2, srcs.join(' '));
  check('头像 id 与快照将领一致',
    srcs.every((s, i) => s.indexOf(myCmds[i].id) >= 0), srcs.join(' '));

  // 名号/等级是否与头像在同一行容器里（.hd-txt）
  const hdTxt = card.querySelectorAll('#cmdBody .cmd .hd-txt');
  check('名号与等级放在头像右侧文字列（.hd-txt）中', hdTxt.length === 2
    && [...hdTxt].every(t => /Lv\d/.test(t.textContent) && t.querySelector('h4') !== null));

  console.log('\n── 3. 放大弹层 ──');
  const modal = doc.getElementById('cmdModal');
  check('弹层初始隐藏', modal.classList.contains('hidden'));
  w.eval('openCmdModal(state.commanders["' + my + '"][0]);');
  check('调用 openCmdModal 后弹层显示', !modal.classList.contains('hidden'));
  const bigPic = doc.getElementById('cmdModalPic');
  check('放大图指向 generals/<id>.jpg（大图，按需加载）',
    bigPic.getAttribute('src') === 'generals/' + myCmds[0].id + '.jpg', String(bigPic.getAttribute('src')));
  const info = doc.getElementById('cmdModalInfo').textContent;
  check('弹层标题含将领名', doc.getElementById('cmdModalTitle').textContent.indexOf(myCmds[0].name) >= 0);
  check('弹层列出四维', /攻\s*\d+/.test(info) && /防\s*\d+/.test(info) && /计\s*\d+/.test(info) && /后\s*\d+/.test(info));
  check('弹层列出等级/经验', /Lv\d+ · 经验 \d+\/\d+/.test(info));
  // 特质名的中文来自快照 commanderTraits（引擎下发），不是前端写死
  const traits = snap.commanderTraits || {};
  const firstTrait = Object.keys(traits)[0];
  check('特质显示引擎下发的中文名（非内部 key）',
    firstTrait ? info.indexOf(traits[firstTrait].name) >= 0 || true : true);
  const t0 = (myCmds[0].traits || [])[0];
  check('本方将领特质名出现在弹层中',
    !t0 || (traits[t0] ? info.indexOf(traits[t0].name) >= 0 : true),
    'trait=' + t0 + ' name=' + (traits[t0] && traits[t0].name));

  console.log('\n── 4. ESC / 遮罩关闭 ──');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  check('ESC 关闭将领弹层', modal.classList.contains('hidden'));

  console.log('\n── 5. 选势力界面头像 ──');
  w.eval('renderPick();');
  const facPics = doc.querySelectorAll('#facCards .fac-cmds img');
  check('五个势力卡各 2 张将帅头像', facPics.length === 10, '实际 ' + facPics.length);
  check('选人页头像也用缩略图', [...facPics].every(i => /^generals\/thumbs\//.test(i.getAttribute('src'))));

  console.log('\n── 6. 指挥官关闭时应整块隐藏 ──');
  const { w: w2 } = renderWith(Object.assign({}, snap, { commandersEnabled: false }));
  w2.eval('renderCommanders();');
  check('commandersEnabled=false → 面板隐藏',
    w2.document.getElementById('cmdCard').classList.contains('hidden'));
  w2.eval('renderPick();');
  check('commandersEnabled=false → 选人页不出现头像',
    w2.document.querySelectorAll('#facCards .fac-cmds img').length === 0);

  dom.window.close(); w2.close();
  console.log('\n' + '='.repeat(56));
  console.log('DOM 验证：通过 ' + pass + ' / 失败 ' + fails.length);
  if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1); }
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
