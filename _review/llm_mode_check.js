// llm.js 配置判定回归（不出网）：网关/直连两种模式的识别、启用判定、脱敏自述
//   用法：node _review/llm_mode_check.js
// 说明：临时改写 lswf/llm.json，跑完必定还原（用 try/finally 兜住）。
const fs = require('fs');
const path = require('path');

const CFG = path.join(__dirname, '..', 'llm.json');
const original = fs.readFileSync(CFG, 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}
function writeCfg(obj) { fs.writeFileSync(CFG, JSON.stringify(obj, null, 2), 'utf8'); }
function fresh() { delete require.cache[require.resolve('../llm')]; return require('../llm'); }

const FAKE_KEY = 'sk-' + 'x'.repeat(32);
const GW = 'http://127.0.0.1:8790/v1/chat';

try {
  for (const k of ['LLM_MODE', 'LLM_API_URL', 'LLM_API_KEY', 'LLM_PROVIDER', 'LLM_MODEL', 'LLM_TOKEN']) delete process.env[k];

  console.log('=== A. 显式 mode ===');
  writeCfg({ mode: 'gateway', apiUrl: GW, provider: 'deepseek' });
  let L = fresh(); let d = L.describe();
  check('A1 mode=gateway 被识别', d.mode === 'gateway', d.mode);
  check('A2 网关模式无密钥也启用', d.enabled === true && d.hasKey === false);
  check('A3 provider 透传', d.provider === 'deepseek');

  writeCfg({ mode: 'direct', apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: FAKE_KEY, model: 'deepseek-chat' });
  L = fresh(); d = L.describe();
  check('A4 mode=direct 被识别', d.mode === 'direct', d.mode);
  check('A5 直连模式有密钥 → 启用', d.enabled === true && d.hasKey === true);

  console.log('=== B. 未写 mode → 自动识别 ===');
  writeCfg({ apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: FAKE_KEY });
  L = fresh(); d = L.describe();
  check('B1 有 apiKey → 判 direct（老配置向后兼容）', d.mode === 'direct', d.mode);

  writeCfg({ apiUrl: GW, provider: 'doubao' });
  L = fresh(); d = L.describe();
  check('B2 无 apiKey → 判 gateway', d.mode === 'gateway', d.mode);

  console.log('=== C. 关闭态与边界 ===');
  writeCfg({});
  L = fresh(); d = L.describe();
  check('C1 无 apiUrl → 未启用（回退关键词公断）', d.enabled === false);
  check('C2 未启用时 mode 不为 undefined', d.mode === 'gateway' || d.mode === 'direct', d.mode);

  writeCfg({ mode: 'direct', apiUrl: 'https://x.example/v1', apiKey: '' });
  L = fresh(); d = L.describe();
  check('C3 直连模式缺密钥 → 未启用（不会发无效请求）', d.enabled === false);

  writeCfg({ mode: 'garbage', apiUrl: GW });
  L = fresh(); d = L.describe();
  check('C4 非法 mode → 退回自动识别（无 key → gateway）', d.mode === 'gateway', d.mode);

  console.log('=== D. 环境变量优先 ===');
  writeCfg({ mode: 'gateway', apiUrl: GW, provider: 'deepseek' });
  process.env.LLM_MODE = 'direct';
  process.env.LLM_API_KEY = FAKE_KEY;
  process.env.LLM_PROVIDER = 'doubao';
  L = fresh(); d = L.describe();
  check('D1 环境变量覆盖文件 mode', d.mode === 'direct', d.mode);
  check('D2 环境变量覆盖 provider', d.provider === 'doubao', d.provider);
  for (const k of ['LLM_MODE', 'LLM_API_KEY', 'LLM_PROVIDER']) delete process.env[k];

  console.log('=== E. 脱敏 ===');
  writeCfg({ mode: 'direct', apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: FAKE_KEY });
  L = fresh(); d = L.describe();
  check('E1 describe() 里查不到密钥明文', JSON.stringify(d).indexOf(FAKE_KEY) === -1);
  check('E2 describe() 只报"有没有"，不报值', d.hasKey === true && !('apiKey' in d));
} finally {
  fs.writeFileSync(CFG, original, 'utf8');
  console.log('\n（已还原 llm.json）');
}

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass}/${pass + fail} 通过`);
process.exit(fail === 0 ? 0 : 1);
