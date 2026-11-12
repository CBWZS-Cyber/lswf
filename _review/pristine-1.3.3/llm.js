// ===== 大模型「天道」接入 =====
// 两种运行形态（环境变量优先，其次项目根目录 llm.json）：
//
//   ① 网关模式（推荐 —— 本项目不持有任何密钥）
//        { "mode": "gateway", "apiUrl": "http://127.0.0.1:8790/v1/chat", "provider": "deepseek" }
//      走自建 LLM 网关（/opt/llm-gateway）的统一入口，密钥只存在网关侧 providers.json，永不下发。
//      网关未开公网（只 listen 本机）—— 本地调试想连服务器上的网关，先开隧道：
//        ssh -N -L 8790:127.0.0.1:8790 root@39.105.223.8
//
//   ② 直连模式（自带密钥，适合没有网关的自建部署）
//        { "mode": "direct", "apiUrl": "https://api.deepseek.com/chat/completions",
//          "apiKey": "sk-…", "model": "deepseek-chat" }
//
// 判据：显式 mode 优先；未写时 —— 配了 apiKey 判 direct，否则判 gateway。
// 未配置或调用失败 → 返回 null，服务端自动回退引擎内置的关键词公断，游戏永不中断。
const fs = require('fs');
const path = require('path');

const FAC_NAME = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

function loadConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'llm.json'), 'utf8')) || {}; } catch (e) { /* 无配置文件视作未启用 */ }
  const env = process.env;
  const apiUrl = (env.LLM_API_URL || cfg.apiUrl || '').trim();
  const apiKey = (env.LLM_API_KEY || cfg.apiKey || '').trim();
  const declared = (env.LLM_MODE || cfg.mode || '').trim().toLowerCase();
  return {
    apiUrl,
    apiKey,                                           // 直连模式：上游密钥
    token: (env.LLM_TOKEN || cfg.token || '').trim(),  // 网关模式：网关自身的访问令牌（配了才带）
    provider: (env.LLM_PROVIDER || cfg.provider || '').trim(),
    model: (env.LLM_MODEL || cfg.model || '').trim(),  // 留空 = 用上游/网关的默认模型
    mode: (declared === 'gateway' || declared === 'direct') ? declared : (apiKey ? 'direct' : 'gateway'),
    timeoutMs: Number(env.LLM_TIMEOUT || cfg.timeoutMs || 15000),
  };
}

function isEnabled() {
  const c = loadConfig();
  if (!c.apiUrl) return false;
  return c.mode === 'gateway' ? true : !!c.apiKey;   // 网关模式无需密钥
}

/** 供日志/探针使用的脱敏自述 —— 绝不返回密钥本身 */
function describe() {
  const c = loadConfig();
  return {
    mode: c.mode, apiUrl: c.apiUrl, provider: c.provider, model: c.model,
    timeoutMs: c.timeoutMs, hasKey: !!c.apiKey, hasToken: !!c.token, enabled: isEnabled(),
  };
}

// 局势摘要：让天道看得见天下大势再裁决
function buildGameState(g) {
  const lines = [];
  lines.push(`回合：第 ${g.round} 回合`);
  const alive = [], dead = [];
  (g.factions ? Object.keys(g.factions) : []).forEach(k => {
    const f = g.factions[k];
    const sites = g.sites.filter(s => s.owner === k).map(s => s.name);
    const bits = [`人口${Math.round(f.pop)}`, `粮${Math.round(f.food)}`, `武${Math.round(f.weapon)}`, `金${Math.round(f.gold)}`, `声望${Math.round(f.prestige)}`];
    if (f.spiritMax != null) bits.push(`精神上限${f.spiritMax}`);
    if (f.silver != null) bits.push(`银票${f.silver}`);
    const row = `${FAC_NAME[k]} — ${bits.join('·')}｜据点[${sites.join('、') || '无'}]`;
    (f.alive === false ? dead : alive).push(row);
  });
  lines.push(...alive);
  if (dead.length) lines.push('（已出局：' + dead.length + '方）');
  lines.push('全部据点：' + g.sites.map(s => `${s.name}(防${s.defense}${s.secret ? ',秘境' : ''})`).join('、'));
  return lines.join('\n');
}

function buildPrompt(g, fac, raw) {
  return `你是文字策略游戏《乱世五方》的「天道」，为凡人许愿做公断。你博识、公允、言辞有先秦风骨。

【天下大势】
${buildGameState(g)}

【许愿者】${FAC_NAME[fac]}
【愿望原文】「${raw}」

【公断规则】
1. 若愿望妄图一举定乾坤（直接获胜/统一天下/消灭所有势力等），狂悖不合天理：reasonable=false，其余字段留空。
2. 否则 reasonable=true，给规则内的效果，须贴合愿望本意：可求资源、练武、修精神(spiritMax仅异能者有效)、结盟(pact)、诅咒(curse)、离间(relations负值)、夺一相邻之城(seize)、加固己方一城(fort)。
3. 【self 与 target 的分工】**self 只放给许愿者自己的增益**；**target 只用于削弱某个势力，其中所有数值必须是 0 或负数**——写正数会被判为理解有误而丢弃。若愿望是想给别方好处（如赠粮示好、以德服人），请写进 self 并用 verdict 说明。
4. 数值须克制：单项资源±150内；给己方声望至多 +40（削对方可至 -60）；精神上限±60内；诅咒1~3回合；seize与fort至多一处且seize须为许愿者相邻之地。
5. verdict：以天道口吻用文言短句宣判（≤60字），点明所予所夺。
6. 只输出一个 JSON 对象，禁止输出任何其他文字。

【JSON格式】（无需的字段填空字符串或0）
{"reasonable":true,"verdict":"...","self":{"pop":0,"food":0,"weapon":0,"gold":0,"prestige":0,"spiritMax":0},"target":{"fac":"","pop":0,"food":0,"weapon":0,"gold":0,"prestige":0},"relations":[{"a":"","b":"","v":0}],"pact":{"with":""},"curse":{"fac":"","turns":0},"seize":"","fort":""}

可填的据点：${g.sites.map(s => s.id + '(' + s.name + ')').join('、')}
可填的势力：civilian(平民)、bandit(土匪)、esper(异能者)、merchant(商盟)、royalist(保皇党)`;
}

function extractJSON(text) {
  const m = (text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { const v = JSON.parse(m[0]); return (v && typeof v === 'object') ? v : null; } catch (e) { return null; }
}

/** 统一的 POST + 超时。任何异常都吞掉 → { ok:false, status:0 }（调用方只认 ok） */
async function _postJSON(url, headers, body, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, status: res.status, data: await res.json().catch(() => null) };
  } catch (e) {
    return { ok: false, status: 0 };   // 网络错/超时/中止
  } finally {
    clearTimeout(timer);
  }
}

/** 直连：任意 OpenAI 兼容端点（DeepSeek / 智谱 / Kimi / OpenAI / 本地 Ollama…） */
async function _askDirect(c, messages) {
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.apiKey };
  const payload = { model: c.model || 'deepseek-chat', temperature: 1.1, messages };
  let r = await _postJSON(c.apiUrl, headers, { ...payload, response_format: { type: 'json_object' } }, c.timeoutMs);
  // 部分兼容端点不支持 response_format：仅在「服务端有应答但拒绝」时去掉该字段重试一次
  if (!r.ok && r.status !== 0) r = await _postJSON(c.apiUrl, headers, payload, c.timeoutMs);
  if (!r.ok || !r.data) return null;
  const ch = r.data.choices;
  const text = ch && ch[0] && ch[0].message ? ch[0].message.content : '';
  return extractJSON(text);
}

/** 网关：POST /v1/chat → { ok, text }（上游差异由网关吸收，本项目只认一种形状） */
async function _askGateway(c, messages) {
  const headers = { 'Content-Type': 'application/json' };
  if (c.token) headers['Authorization'] = 'Bearer ' + c.token;
  const body = { messages, json: true, temperature: 1.1 };
  if (c.provider) body.provider = c.provider;   // 不填则用网关配置里的 default
  if (c.model) body.model = c.model;            // 不填则用该 provider 的默认模型
  const r = await _postJSON(c.apiUrl, headers, body, c.timeoutMs);
  if (!r.ok || !r.data || r.data.ok !== true) return null;
  return extractJSON(String(r.data.text || ''));
}

// 请求天道神谕。任何失败（未配置/网络/超时/坏JSON）→ 返回 null，由调用方回退。
async function llmVerdict(g, fac, raw) {
  const c = loadConfig();
  if (!c.apiUrl) return null;
  if (c.mode === 'direct' && !c.apiKey) return null;
  const messages = [
    { role: 'system', content: '你是《乱世五方》的天道，只输出 JSON。' },
    { role: 'user', content: buildPrompt(g, fac, raw) },
  ];
  return c.mode === 'gateway' ? _askGateway(c, messages) : _askDirect(c, messages);
}

// 启动横幅：让「天道接没接上、走的哪条路」一眼可见
//   （此前只能靠"日志里没有报错"来反推，出问题时要翻半天）
try {
  const d = describe();
  if (d.enabled) {
    console.log(`[llm] 天道已接 · ${d.mode}${d.provider ? ' · ' + d.provider : ''}${d.model ? ' · ' + d.model : ''} · ${d.apiUrl}`);
  } else {
    console.log('[llm] 天道未接 —— 许愿走引擎内置的关键词公断（基础许愿）');
  }
} catch (e) { /* 横幅失败绝不影响功能 */ }

module.exports = { isEnabled, llmVerdict, describe };
