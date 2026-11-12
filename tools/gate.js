#!/usr/bin/env node
/**
 * 发版守卫（release gate）：在打包/上线**之前**把「静默退化」拦下来。
 *
 * 起因（2026-11-12）：网页版 1.3.9 → 1.4.3 重写时，`public/generals/` 整个目录没跟上来，
 *   20 张将领立绘在线上变成 404，而发版流程一路绿灯 —— release.js 只校验版本号格式，
 *   从不检查页面引用的东西是否存在。同时页头 verTag 还硬编码着 v1.3.17、
 *   下载页按钮写着 v1.4.3 却链到 1.3.10 的包。这些都不是语法错误，跑测试也发现不了。
 *
 * 四项检查：
 *   ① 资源可达性   页面里 src/href/url() 引用的本地文件必须真实存在（含 MIME 表覆盖检查）
 *   ② 孤儿资源     public 下的图片/脚本若无人引用 → 提示（可能是重写时漏掉的功能）
 *   ③ 功能标识     tools/feature-manifest.json 里声明的关键词，命中数不得低于阈值
 *   ④ 版本一致性   package.json / 页面 verTag / version.json / 下载包版本 四处对齐
 *
 * 用法：
 *   node tools/gate.js              # 全量检查，失败退出码 1
 *   node tools/gate.js --quiet      # 只输出问题项与汇总
 *   node tools/gate.js --manifest <文件>   # 指定功能清单（默认 tools/feature-manifest.json）
 *
 * 设计原则：**零依赖、只读**。不写任何文件、不启动网络服务、不修改产物。
 *   检查全部基于磁盘静态分析，因此可以在 CI / 发版机上随便跑。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const flag = k => argv.includes(k);
const QUIET = flag('--quiet');

/* ─────────────────────────── 输出 ─────────────────────────── */
const C = { red: '\x1b[31m', grn: '\x1b[32m', yel: '\x1b[33m', dim: '\x1b[90m', b: '\x1b[1m', r: '\x1b[0m' };
const out = (s) => { if (!QUIET) console.log(s); };
const line = (mark, text, detail) => {
  const color = mark === '✓' ? C.grn : mark === '✗' ? C.red : C.yel;
  console.log(`  ${color}${mark}${C.r} ${text}${detail ? C.dim + '  ' + detail + C.r : ''}`);
};
const head = (n, title) => { if (!QUIET) console.log(`\n${C.b}${n}. ${title}${C.r}`); };

const problems = [];   // 阻断发版
const warnings = [];   // 需要人看一眼
const fails = (t, d) => { problems.push(t + (d ? ' — ' + d : '')); line('✗', t, d); };
const warns = (t, d) => { warnings.push(t + (d ? ' — ' + d : '')); line('!', t, d); };
const ok = (t, d) => line('✓', t, d);

/* ─────────────────────────── 工具 ─────────────────────────── */
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };

/** 递归列出目录下所有文件（相对路径，正斜杠） */
function walk(dir, base = dir, acc = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, acc);
    else acc.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return acc;
}

/** 发布垃圾：备份/临时/对比文件不该出现在 public 下（会被公网直接下载） */
const JUNK_RE = /(?:\.local-bak|\.bak|\.old|\.orig|\.swp|\.tmp|\.log|\.classmate|~$|\.rej|\.patch)(?:[-.\w]*)$|(?:^|\/)~\$/i;
const isJunk = (rel) => JUNK_RE.test(rel);

/** 从 HTML 里抽所有本地引用（src / href / url(...)） */
function extractRefs(html) {
  const refs = new Set();
  const push = (raw) => {
    if (!raw) return;
    let v = raw.trim().replace(/^['"]|['"]$/g, '');
    if (!v) return;
    if (/^(?:[a-z]+:)?\/\//i.test(v)) return;          // http(s):// 与 //cdn
    if (/^(?:data|javascript|mailto|tel):/i.test(v)) return;
    if (v.startsWith('#')) return;
    v = v.split('#')[0].split('?')[0];
    if (!v) return;
    refs.add(v);
  };
  for (const m of html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi)) push(m[1]);
  for (const m of html.matchAll(/url\(\s*([^)]+?)\s*\)/gi)) push(m[1]);
  return [...refs];
}

/** 把页面里的相对引用解析成 public 下的绝对路径；返回 null 表示无法判定 */
function resolveRef(pageRel, ref) {
  if (ref.startsWith('/')) {
    const p = ref.replace(/^\/+/, '');
    return path.join(PUBLIC, p.endsWith('/') ? p + 'index.html' : p);
  }
  const dir = path.posix.dirname(pageRel.split(path.sep).join('/'));
  let joined = path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, ref));
  if (joined.endsWith('/')) joined += 'index.html';
  return path.join(PUBLIC, joined);
}

/* ─────────────────────── ① 资源可达性 ─────────────────────── */
function checkAssets() {
  head(1, '资源可达性（页面引用的本地文件必须存在）');
  const pages = walk(PUBLIC).filter(f => f.endsWith('.html'));
  if (!pages.length) { fails('public 下没有任何 .html 页面'); return; }

  let total = 0, bad = 0;
  for (const rel of pages) {
    const full = path.join(PUBLIC, rel);
    const refs = extractRefs(readText(full));
    const missing = [];
    for (const ref of refs) {
      const target = resolveRef(rel, ref);
      if (!target) continue;
      if (!target.startsWith(PUBLIC)) continue;   // 越界引用忽略（不该有，但别有用心也不必报）
      total++;
      // 目录型引用（结尾 /）已补 index.html；无扩展名且不带 / 的，允许 .html 兜底
      if (!exists(target)) {
        const alt = target + '.html';
        if (!exists(alt)) missing.push(ref);
      }
    }
    if (missing.length) {
      bad += missing.length;
      fails(`${rel} 引用了不存在的文件`, missing.slice(0, 6).join('、') + (missing.length > 6 ? ` 等 ${missing.length} 个` : ''));
    }
  }
  if (!bad) ok(`${pages.length} 个页面，${total} 条本地引用全部可达`);

  // 发布卫生：public 是公网可下载目录，备份/临时文件不许放这里
  const junk = walk(PUBLIC).filter(isJunk);
  if (junk.length) warns('public 下有备份/临时文件（公网可直接下载）', junk.join('、') + '  → 建议移出 public');
  else ok('public 下无备份/临时文件');

  // MIME 表覆盖：server.js 的静态托管用扩展名查表，缺项会以 text/plain 下发
  const srv = readText(path.join(ROOT, 'server.js'));
  const block = srv.match(/const\s+MIME\s*=\s*\{[\s\S]*?\};/);
  if (!block) { warns('server.js 里没找到 MIME 表，跳过 MIME 覆盖检查'); return; }
  const mimeExts = [...block[0].matchAll(/'(\.[\w.]+)'\s*:/g)].map(m => m[1].toLowerCase());
  const extsInUse = new Set();
  for (const rel of walk(PUBLIC)) {
    if (isJunk(rel)) continue;                     // 垃圾文件不算"在用扩展名"
    extsInUse.add(path.extname(rel).toLowerCase());
  }
  extsInUse.delete('');                            // 无扩展名（如 .gitkeep）跳过
  extsInUse.delete('.html');                       // .html 有默认兜底
  const uncovered = [...extsInUse].filter(ext => !mimeExts.includes(ext));
  if (uncovered.length) warns('MIME 表未覆盖的扩展名（会以 text/plain 下发）', uncovered.join(' '));
  else ok(`MIME 表覆盖 public 下全部 ${extsInUse.size} 种扩展名`);
}

/* ─────────────────────── ② 孤儿资源 ─────────────────────── */
function checkOrphans() {
  head(2, '孤儿资源（public 下无人引用的图片/脚本）');
  // 已知豁免：确实有意保留、暂未接线的资源登记在 tools/orphan-allowlist.json，
  //   否则每次发版都报同一批，人很快就会对警告免疫（那比不报更糟）。
  const alPath = opt('--allowlist', path.join(ROOT, 'tools', 'orphan-allowlist.json'));
  let allow = {};
  if (exists(alPath)) {
    try { allow = JSON.parse(readText(alPath)); } catch { warns('orphan-allowlist.json 不是合法 JSON，已忽略'); }
  }
  const allowKeys = Object.keys(allow).filter(k => !k.startsWith('$'));
  const isAllowed = (rel) => allowKeys.some(k => rel === k || rel.startsWith(k.endsWith('/') ? k : k + '/'));

  const assets = walk(PUBLIC).filter(f => !isJunk(f) && /\.(png|jpe?g|webp|gif|svg|css|js)$/i.test(f));
  // 所有 html/js/css 的正文拼一起，作为"引用池"
  const pool = walk(PUBLIC).filter(f => !isJunk(f) && /\.(html|js|css)$/i.test(f))
    .map(f => readText(path.join(PUBLIC, f))).join('\n');
  const orphans = [];
  const whitelisted = [];
  for (const rel of assets) {
    const base = path.posix.basename(rel);
    if (pool.includes(rel) || pool.includes(base)) continue;
    // 动态拼接兜底：目录名被引用过就认为不是孤儿（如 'generals/' + id + '.jpg'）
    const dir = path.posix.dirname(rel);
    if (dir !== '.' && pool.includes(dir + '/')) continue;
    (isAllowed(rel) ? whitelisted : orphans).push(rel);
  }
  if (whitelisted.length) out(`  ${C.dim}${whitelisted.length} 个孤儿已登记豁免（tools/orphan-allowlist.json）${C.r}`);
  if (!orphans.length) { ok(`${assets.length} 个静态资源全部被引用或已登记豁免`); return; }

  // 按目录聚合，报告可读性远好于逐个列 20 个文件名
  const byDir = new Map();
  for (const o of orphans) {
    const d = path.posix.dirname(o);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(path.posix.basename(o));
  }
  const parts = [...byDir.entries()].map(([d, names]) =>
    d === '.' ? names.join('、') : `${d}/（${names.length} 个）`);
  warns(`${orphans.length} 个资源未被任何页面/脚本引用`, parts.join('；'));
  if (orphans.length >= 10) warns('孤儿数量偏多 —— 疑似整块功能在重写时没跟过来（参考 2026-11-12 将领立绘事故）');
}

/* ─────────────────────── ③ 功能标识 ─────────────────────── */
function checkFeatures() {
  head(3, '功能标识（关键能力的关键词不得凭空消失）');
  const mf = opt('--manifest', path.join(ROOT, 'tools', 'feature-manifest.json'));
  if (!exists(mf)) { warns(`功能清单不存在：${path.relative(ROOT, mf)}（跳过；首次使用可参考 README 里的示例）`); return; }
  let manifest;
  try { manifest = JSON.parse(readText(mf)); } catch (e) { fails('功能清单不是合法 JSON', e.message); return; }

  const pages = walk(PUBLIC).filter(f => f.endsWith('.html'));
  const pool = pages.map(f => readText(path.join(PUBLIC, f))).join('\n');
  if (!pool.trim()) { fails('页面内容为空，无法做功能标识检查'); return; }

  let bad = 0;
  for (const [key, spec] of Object.entries(manifest)) {
    if (key.startsWith('$')) continue;   // 允许 $comment 之类的元信息
    const patterns = Array.isArray(spec.patterns) ? spec.patterns : [];
    const min = Number.isFinite(spec.min) ? spec.min : 1;
    if (!patterns.length) continue;
    let hits = 0;
    for (const p of patterns) hits += pool.split(p).length - 1;
    const desc = spec.desc ? `（${spec.desc}）` : '';
    if (hits < min) { bad++; fails(`功能「${key}」${desc} 命中 ${hits} < 阈值 ${min}`, '关键词：' + patterns.join(' / ')); }
    else ok(`功能「${key}」${desc} 命中 ${hits} ≥ ${min}`);
  }
  if (!bad) out(`  ${C.dim}共 ${Object.keys(manifest).filter(k => !k.startsWith('$')).length} 项功能标识全部达标${C.r}`);
}

/* ─────────────────────── ④ 版本一致性 ─────────────────────── */
function checkVersions() {
  head(4, '版本一致性（四处必须对齐）');
  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(readText(pkgPath) || '{}');
  const ver = String(pkg.version || '').trim();
  if (!/^\d+\.\d+\.\d+$/.test(ver)) { fails('package.json 的 version 非法', ver || '(空)'); return; }
  ok('package.json', 'v' + ver);

  // a) 页面 verTag
  const idx = readText(path.join(PUBLIC, 'index.html'));
  const tagM = idx.match(/id=["']verTag["'][^>]*>\s*v?([\d.]+)\s*</);
  if (!tagM) warns('public/index.html 里没找到 verTag（跳过该项）');
  else if (tagM[1] === ver) ok('页面 verTag', 'v' + tagM[1]);
  else fails('页面 verTag 与 package.json 不一致', `页面 v${tagM[1]} ≠ 包 v${ver}`);

  // b) version.json
  const vjPath = path.join(PUBLIC, 'download', 'version.json');
  if (!exists(vjPath)) warns('public/download/version.json 不存在（跳过该项）');
  else {
    let vj;
    try { vj = JSON.parse(readText(vjPath)); } catch (e) { fails('version.json 不是合法 JSON', e.message); vj = null; }
    if (vj) {
      if (String(vj.latest) === ver) ok('version.json.latest', 'v' + vj.latest);
      else fails('version.json.latest 与 package.json 不一致', `清单 v${vj.latest} ≠ 包 v${ver}`);

      // c) 下载链接里的包版本（桌面版可能落后，属于警告不算阻断）
      const url = String((vj.downloads || {}).win64 || '');
      const pk = url.match(/lswf-desktop-v([\d.]+?)-win64/);
      if (!url) warns('version.json 里没有 win64 下载地址');
      else if (!pk) warns('win64 下载地址里认不出包版本', url.slice(0, 80));
      else if (pk[1] === vj.latest) ok('桌面包版本与清单一致', 'v' + pk[1]);
      else warns('桌面包落后于清单（客户端会反复提示更新却装不回新版）',
        `包 v${pk[1]} < 清单 v${vj.latest}`);
    }
  }

  // d) Godot 客户端版本号（桌面版另有一份，容易忘）
  const proj = readText(path.join(ROOT, 'godot-client', 'project.godot'));
  const gm = proj.match(/config\/version="([\d.]+)"/);
  if (!gm) warns('godot-client/project.godot 里没找到 config/version');
  else if (gm[1] === ver) ok('Godot 客户端版本', 'v' + gm[1]);
  else warns('Godot 客户端版本与 package.json 不一致（桌面版会提示"版本不一致"）',
    `客户端 v${gm[1]} ≠ 服务端 v${ver}`);
}

/* ─────────────────────── 主流程 ─────────────────────── */
console.log(`\n${C.b}乱世五方 · 发版守卫${C.r}  ${C.dim}${new Date().toLocaleString('zh-CN')}${C.r}`);
checkAssets();
checkOrphans();
checkFeatures();
checkVersions();

console.log(`\n${'─'.repeat(56)}`);
if (problems.length) {
  console.log(`${C.red}${C.b}✗ 守卫未通过：${problems.length} 个阻断项${C.r}，${warnings.length} 个警告`);
  for (const p of problems) console.log(`   ${C.red}·${C.r} ${p}`);
  console.log(`\n${C.dim}修完再发版。确需放行用 --quiet 只看看，不要跳过检查。${C.r}`);
  process.exit(1);
}
if (warnings.length) {
  console.log(`${C.grn}${C.b}✓ 守卫通过${C.r}，但有 ${warnings.length} 个警告需人看一眼`);
  for (const w of warnings) console.log(`   ${C.yel}·${C.r} ${w}`);
  process.exit(0);
}
console.log(`${C.grn}${C.b}✓ 守卫通过，四项全绿${C.r}`);
process.exit(0);
