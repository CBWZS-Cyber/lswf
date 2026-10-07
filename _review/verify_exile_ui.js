// 验证：public/index.html 的「行动面板」
//   ① 流亡（无城）玩家应能生成「扩张」按钮，且可攻目标 = 全图非己方城（与引擎 adjOk / AI isExile 对齐）
//   ② 正常（有城）玩家行为不变：可攻目标仍仅限相邻
//   ③ 每个动作「小框」内，按钮必须在选项（select）之前 —— 即选项渲染在按钮右侧
// 跑法： node _review/verify_exile_ui.js     退出码 0 = 全绿
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const m = HTML.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.log('✗ 未找到 <script> 块'); process.exit(1); }
let code = m[1].replace(/\nconnect\(\);\s*$/, '\n');

// ── 极简 DOM stub ──
function mkEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [], style: {}, dataset: {}, _value: '',
    _text: '', _html: '', className: '', id: '', title: '', disabled: false, onclick: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    remove() {}, closest() { return this; }, querySelectorAll() { return []; },
    addEventListener() {}, select() {}, focus() {},
  };
  Object.defineProperty(el, 'textContent', { get() { return this._text; }, set(v) { this._text = String(v); } });
  Object.defineProperty(el, 'innerHTML', { get() { return this._html; }, set(v) { this._html = String(v); if (v === '') this.children = []; } });
  Object.defineProperty(el, 'value', { get() { return this._value; }, set(v) { this._value = v; } });
  return el;
}
const byId = {};
const doc = {
  getElementById(id) { if (!byId[id]) { const e = mkEl('div'); e.id = id; byId[id] = e; } return byId[id]; },
  createElement: mkEl, body: mkEl('body'), execCommand() {},
};
const sandbox = {
  document: doc, console, setTimeout, clearTimeout, Math, JSON, Object, Array, Set, Map,
  String, Number, Boolean, Date, RegExp, Error, isNaN, parseInt, parseFloat,
  WebSocket: function () { return { readyState: 0, send() {}, close() {} }; },
  location: { protocol: 'http:', host: 'localhost:3000', search: '', origin: 'http://localhost:3000', pathname: '/' },
  URLSearchParams: class { get() { return null; } },
  sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  history: { replaceState() {} },
  alert() {},
};
sandbox.window = sandbox;
vm.createContext(sandbox);
try { vm.runInContext(code, sandbox, { filename: 'index-inline.js' }); }
catch (e) { console.log('✗ 内联脚本执行失败（语法或运行时错误）：' + e.message); process.exit(1); }
console.log('✓ 内联脚本解析并执行成功（语法检查通过）');

// ── 场景构造 ──
const site = (id, owner, adj, def = 100) => ({ id, name: id, owner, defense: def, adj, output: {}, secret: false, role: '' });
function factions(ap = 3) {
  const o = {};
  ['civilian', 'bandit', 'esper', 'merchant', 'royalist'].forEach(k => {
    o[k] = { name: k, alive: true, submitted: false, ap, pop: 300, food: 300, weapon: 200, gold: 200, prestige: 40 };
  });
  return o;
}
function runCase(label, state) {
  sandbox.__state = state;
  return vm.runInContext(`
    state = __state; myActs.length = 0; renderActions();
    (function () {
      var box = document.getElementById('actBtns');
      var btns = [], groups = [], selCounts = [], exileTip = false;
      (function walk(n) {
        for (var i = 0; i < n.children.length; i++) {
          var c = n.children[i];
          if (c.tagName === 'BUTTON') btns.push(c.textContent);
          if (c.className === 'act-box') {
            var opts = 0;
            for (var j = 0; j < c.children.length; j++) if (c.children[j].tagName === 'SELECT') opts = c.children[j].children.length;
            groups.push({ label: c.children[0] ? c.children[0].textContent : '', first: c.children[0] ? c.children[0].tagName : '?', opts: opts });
          }
          if (c.className === 'act-exile-tip') exileTip = true;
          walk(c);
        }
      })(box);
      return { btns: btns, groups: groups, exileTip: exileTip };
    })();
  `, sandbox);
}

let fails = 0;
function check(cond, desc) { console.log((cond ? '  ✓ ' : '  ✗ ') + desc); if (!cond) fails++; }

// 场景 1：平民流亡（无城），其余 4 方各占 1 城 + 1 座无主城 → 可攻目标应为全图 5 座非己城
console.log('\n[场景1] 无城流亡 · 平民');
{
  const sites = [site('无主关', null, ['商港']), site('匪寨', 'bandit', ['商港']),
    site('商港', 'merchant', ['匪寨']), site('修院', 'esper', ['旧都']), site('旧都', 'royalist', ['修院'])];
  const st = { yourFaction: 'civilian', status: 'PLAYING', round: 5, sites, factions: factions(), bans: {}, vassal: {}, curses: {}, puppets: {}, pacts: {}, rel: {}, allies: {} };
  const r = runCase('exile', st);
  check(r.btns.includes('扩张'), '生成「扩张」按钮');
  const exp = r.groups.find(g => /^扩张/.test(g.label));
  check(!!exp && exp.opts === 5, '「扩张」选项列表 = 全图 5 座非己方城');
  check(r.exileTip, '显示流亡提示条');
  check(r.groups.every(g => g.first === 'BUTTON'), '每个小框内：按钮在选项之前（选项在右）');
}

// 场景 2：正常有城 —— 仅相邻可攻（不得因改动而放宽）
console.log('\n[场景2] 正常有城 · 仅相邻可攻');
{
  const sites = [site('本城', 'civilian', ['邻敌', '自家地']), site('自家地', 'civilian', [], 90),
    site('邻敌', 'bandit', ['本城']), site('远方城', 'merchant', ['远方2'], 80), site('远方2', 'esper', ['远方城'])];
  const st = { yourFaction: 'civilian', status: 'PLAYING', round: 5, sites, factions: factions(), bans: {}, vassal: {}, curses: {}, puppets: {}, pacts: {}, rel: {}, allies: {} };
  const r = runCase('normal', st);
  check(r.btns.includes('扩张'), '生成「扩张」按钮');
  const g = r.groups.find(x => /^扩张/.test(x.label));
  check(!!g && g.opts === 1, '可攻目标仅 1 座（相邻的「邻敌」），未放宽到远方');
  check(!r.exileTip, '不显示流亡提示条');
  check(r.btns.includes('巡防') && r.btns.includes('建设'), '有城时仍生成「巡防」「建设」');
}

// 场景 3：有城但四周皆己方 → 无可攻目标 → 不出现「扩张」
console.log('\n[场景3] 有城且无相邻敌/空地');
{
  const sites = [site('A', 'civilian', ['B']), site('B', 'civilian', ['A'])];
  const st = { yourFaction: 'civilian', status: 'PLAYING', round: 5, sites, factions: factions(), bans: {}, vassal: {}, curses: {}, puppets: {}, pacts: {}, rel: {}, allies: {} };
  const r = runCase('noTarget', st);
  check(!r.btns.includes('扩张'), '不生成「扩张」按钮（空目标）');
  check(!r.exileTip, '不显示流亡提示条');
}

console.log('\n' + (fails === 0 ? '✓ 全部断言通过' : '✗ 有 ' + fails + ' 条断言失败'));
process.exit(fails === 0 ? 0 : 1);
