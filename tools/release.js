#!/usr/bin/env node
/**
 * 发版打包：读 package.json 版本号 → 校验一致性 → 组装源码包 → 压缩到桌面 + 归档
 *
 * 用法：
 *   node tools/release.js                    # 打包到「乱世」版本库（_release/ 仅作 staging，用完即清）
 *   node tools/release.js --out <目录>       # 指定输出目录
 *   node tools/release.js --godot <目录>     # 指定 godot-client 来源（默认 ./godot-client）
 *   node tools/release.js --no-zip           # 只组装 staging，不压缩
 *   node tools/release.js --desktop          # 追加：导出桌面版 exe → 打包 zip → 传 OSS → 生成 version.json
 *   node tools/release.js --desktop --skip-export   # 复用已导出的 exe，只做打包+上传+清单
 *   node tools/release.js --desktop --keep-old      # 保留 OSS 上的历史版本包（默认只留最新版）
 *   node tools/release.js --skip-gate        # 跳过发版守卫（慎用；先看 gate 输出再决定）
 *
 * 发版前会自动跑 tools/gate.js（资源可达性/孤儿资源/功能标识/版本一致性），
 *   任一项阻断即中止。单独跑：npm run gate
 *
 * 需要环境变量（仅 --desktop 用到）：~/.aliyun-oss.txt 里的 OSS 凭证。
 * 桌面版流程会调 Godot 与 Python（可用 --godot-exe / --python 指定路径）。
 *
 * 设计原则：打包清单是**白名单**（只列源码本体），因此 node_modules / _review /
 *   _incoming / 各类备份天然不会被误打进去。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const flag = k => argv.includes(k);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VER = String(pkg.version || '').trim();
if (!/^\d+\.\d+\.\d+$/.test(VER)) { console.error(`✗ package.json 的 version 非法：${VER}`); process.exit(1); }

/* 发版守卫（tools/gate.js）：静态资源可达性 / 孤儿资源 / 功能标识 / 版本一致性。
 *   只读静态分析、秒级完成，不联网不写盘。
 *   🔴 为什么必须有：2026-11-12 那次重写把 public/generals/ 整个目录弄丢了，
 *     线上 20 张将领立绘 404，而发版流程一路绿灯 —— 版本号合法 ≠ 功能还在。
 *   确实需要放行时用 --skip-gate，但放行前先看一遍 gate 的输出。 */
if (!flag('--skip-gate')) {
  console.log('▸ 发版守卫（tools/gate.js）…');
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'gate.js')], { stdio: 'inherit' });
  } catch (_) {
    console.error('\n✗ 守卫未通过，发版中止。修完再发；确需跳过加 --skip-gate。');
    process.exit(1);
  }
}

/** ⚠️ 一律用**本地日期**，不要 `toISOString()`（那是 UTC）——
 *  北京时间凌晨发版会被写成前一天（2026-10-07 00:0x 实测：UTC 仍停在 10-06，
 *  version.json 的 releasedAt 就差了整整一天）。战棋 release_desktop.js 有同款修法。 */
const _d = new Date();
const _p2 = (n) => String(n).padStart(2, '0');
const TODAY = `${_d.getFullYear()}-${_p2(_d.getMonth() + 1)}-${_p2(_d.getDate())}`;

/** 打包白名单（源码本体）
 *  🔴 `llm.json` **绝不入包** —— 它是本地/服务器的凭据文件（明文密钥）。
 *     包内只放 `llm.json.example` 模板。2026-10-04 实测：v1.1.0 起的源码包
 *     每个都带着真密钥（白名单误列了 llm.json），下面第 2b 步的安全闸就是为此加的。 */
const ENTRIES = ['README.md', 'CHANGELOG.md', 'package.json', 'package-lock.json',
  'engine.js', 'server.js', 'llm.js', 'llm.json.example', 'public', 'godot-client', 'tools'];
/** 递归排除的目录名 */
const EXCLUDE_DIR = new Set(['node_modules', '.godot', 'web', '_artifacts', 'tests',
  '__pycache__', '.git', '_review', '_incoming', '_release', '_releases', '_prev_before_merge']);

// ── 1. 版本一致性校验（防 index.html 与 package.json 漂移）──
const idxPath = path.join(ROOT, 'public', 'index.html');
const m = fs.readFileSync(idxPath, 'utf8').match(/id="verTag"[^>]*>\s*v?([\d.]+)\s*</);
const idxVer = m ? m[1] : null;
if (idxVer !== VER) {
  console.error(`✗ 版本号漂移：package.json = ${VER}，index.html 显示 ${idxVer || '（未找到 verTag）'}`);
  console.error(`  → 请把 public/index.html 里 id="verTag" 的内容改为 v${VER}`);
  process.exit(1);
}
console.log(`✓ 版本号一致：v${VER}`);

// ── 2. 组装 staging ──
const staging = path.join(ROOT, '_release');
const stageDir = path.join(staging, `乱世五方-v${VER}-源码`);
fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

const GODOT_SRC = path.resolve(ROOT, opt('--godot', 'godot-client'));

function copyDir(srcDir, dstDir) {
  let n = 0;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (EXCLUDE_DIR.has(ent.name)) continue;
    const s = path.join(srcDir, ent.name), d = path.join(dstDir, ent.name);
    if (ent.isDirectory()) n += copyDir(s, d);
    else { fs.copyFileSync(s, d); n++; }
  }
  return n;
}

let files = 0;
for (const name of ENTRIES) {
  const src = name === 'godot-client' ? GODOT_SRC : path.join(ROOT, name);
  if (!fs.existsSync(src)) { console.warn(`  ⚠ 缺失，跳过：${name}`); continue; }
  const dst = path.join(stageDir, name);
  files += fs.statSync(src).isDirectory() ? copyDir(src, dst)
    : (fs.mkdirSync(path.dirname(dst), { recursive: true }), fs.copyFileSync(src, dst), 1);
}
console.log(`✓ 已组装 staging：_release/乱世五方-源码-v${VER}/（${files} 个文件）`);

// ── 2b. 安全闸：绝不让明文密钥进包 ──
// 万一有人往白名单里加回了 llm.json（或在源码里硬编码了 Key），这里直接中止打包。
(function assertNoSecrets(dir) {
  const offenders = [];
  const rx = /\bsk-[A-Za-z0-9_\-]{20,}/;   // OpenAI/DeepSeek 形态的密钥
  (function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { walk(p); continue; }
      if (ent.name === 'llm.json') { offenders.push(`${path.relative(dir, p)}（凭据文件本体）`); continue; }
      if (ent.name.endsWith('.example')) continue;
      if (!/\.(js|json|md|py|gd|html|txt|sh)$/i.test(ent.name)) continue;
      if (fs.statSync(p).size > 2 * 1024 * 1024) continue;
      if (rx.test(fs.readFileSync(p, 'utf8'))) offenders.push(`${path.relative(dir, p)}（正文含 sk- 形态密钥）`);
    }
  })(dir);
  if (offenders.length) {
    console.error('✗ 拒绝打包：staging 里发现疑似密钥，已中止（staging 保留供排查）');
    offenders.forEach(o => console.error('   - ' + o));
    console.error('  → 凭据文件不应进包，请只分发 llm.json.example');
    process.exit(1);
  }
  console.log('✓ 安全闸通过：包内无明文密钥');
})(stageDir);

// ── 3. 压缩到桌面 + 归档 ──
if (flag('--no-zip')) {
  console.log('（--no-zip：跳过压缩）');
} else if (process.platform !== 'win32') {
  console.log('（非 Windows 平台：跳过压缩，staging 已就绪，可自行 tar/zip）');
} else {
  // 默认输出到用户的「乱世」版本库：每版一个 zip，不散装（可用 --out 覆盖）
  const outDir = path.resolve(opt('--out', path.join(os.homedir(), 'cbw', '乱世')));
  fs.mkdirSync(outDir, { recursive: true });
  const zipName = `乱世五方-v${VER}-源码.zip`;
  const zipPath = path.join(outDir, zipName);
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    `Compress-Archive -Path "${path.join(stageDir, '*')}" -DestinationPath "${zipPath}" -Force`],
    { stdio: 'inherit' });
  const kb = (fs.statSync(zipPath).size / 1024).toFixed(0);
  console.log(`✓ 已打包：${zipPath}（${kb} KB）`);
  // 归档库**只认 cbw\乱世 一处**：staging 用完即清，不在仓库里再存一份 zip 副本。
  fs.rmSync(staging, { recursive: true, force: true });
}

// ── 4. 桌面版（--desktop）：导出 → 打包 zip → 传 OSS → 生成 version.json ──
if (flag('--desktop')) {
  runDesktop().catch(err => {
    console.error('✗ 桌面版流程失败：', err.message);
    process.exit(1);
  });
}

/** 从 CHANGELOG.md 的 RELEASE-NOTES 区块提取「玩家可读」的更新说明 */
function releaseNotes() {
  const cl = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const m = cl.match(/<!--\s*RELEASE-NOTES-START\s*-->([\s\S]*?)<!--\s*RELEASE-NOTES-END\s*-->/);
  if (!m) return [];
  return m[1].split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s.startsWith('-'))
    .map(s => s.slice(1).trim())
    .filter(Boolean);
}

async function runDesktop() {
  const oss = require('./oss');
  const py = opt('--python', 'C:/Users/Caobo/.workbuddy/binaries/python/versions/3.13.12/python.exe');
  const godot = opt('--godot-exe', 'C:/Users/Caobo/Godot/Godot_v4.7.2-stable_win64_console.exe');
  const buildDir = path.join(ROOT, '_build');
  const exePath = path.join(buildDir, 'windows', 'LuanShiWuFang.exe');
  const zipName = `乱世五方-桌面版-v${VER}-win64.zip`;
  const zipPath = path.join(buildDir, zipName);
  const ossKey = `game/lswf-desktop-v${VER}-win64.zip`;

  // 4a. 导出 exe
  if (flag('--skip-export')) {
    console.log('（--skip-export：复用已有 exe）');
  } else {
    console.log('▸ 导出 Windows 桌面版（Godot headless）…');
    execFileSync(godot, ['--headless', '--path', path.join(ROOT, 'godot-client'),
      '--export-release', 'Windows Desktop', exePath], { stdio: 'inherit' });
  }
  if (!fs.existsSync(exePath)) {
    throw new Error(`找不到导出的 exe：${exePath}（先跑一次不带 --skip-export 的导出）`);
  }

  // 4b. 打包 zip（内含 README；用实测过的 Python 脚本）
  console.log('▸ 打包 zip…');
  execFileSync(py, [path.join(ROOT, 'tools', 'pack_desktop.py'), exePath, VER, buildDir],
    { stdio: 'inherit' });
  if (!fs.existsSync(zipPath)) throw new Error(`打包失败，未见 ${zipPath}`);

  // 4c. 上传 OSS
  console.log(`▸ 上传 OSS：oss://${oss.loadCred().bucket}/${ossKey}`);
  const up = await oss.putObject(zipPath, ossKey, 'application/zip');
  console.log(`✓ 已上传 ${(up.bytes / 1048576).toFixed(1)} MB`);

  // 4c-2. 清掉旧版本包 —— OSS 只留最新版（省空间）
  //       顺序刻意放在"上传成功之后"：万一上传失败，旧版还在，不至于两头空。
  if (flag('--keep-old')) {
    console.log('（--keep-old：保留历史版本包）');
  } else {
    const existing = await oss.listObjects('game/');
    // 🔴 只清**本游戏自己的**历史包（key 前缀必须匹配）。
    //    `game/` 里还放着别的项目的产物（战棋的安装包），早先按「列出全部、删掉除自己以外的」
    //    来清理 —— 2026-10-04 真的把 `game/zhanqi-install-v10.4.0.exe`（132.5 MB）误删了。
    //    加前缀过滤后，只会动 `game/lswf-desktop-*`。
    const stale = existing.filter(o => o.key !== ossKey && o.key.startsWith('game/lswf-desktop-'));
    for (const o of stale) {
      await oss.deleteObject(o.key);
      console.log(`  ♻ 已删除旧版本：${o.key}（${(o.size / 1048576).toFixed(1)} MB）`);
    }
    console.log(stale.length
      ? `✓ 已清理 ${stale.length} 个旧版本，OSS 上只留最新版`
      : '（OSS 上无旧版本，无需清理）');
  }

  // 4d. 生成 version.json —— 客户端只读它（约 1 KB），
  //     所以「检查更新」的流量成本比下载小四个数量级
  const manifest = {
    latest: VER,
    releasedAt: TODAY,
    downloads: { win64: oss.signedUrl(ossKey, 315360000) },   // 10 年有效
    sizeWin64: `${(fs.statSync(zipPath).size / 1048576).toFixed(1)} MB`,
    notes: releaseNotes(),
  };
  const outPath = path.join(ROOT, 'public', 'download', 'version.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`✓ 已生成 ${outPath}`);
  console.log(`  v${VER} · notes ${manifest.notes.length} 条 · 下载链接 10 年有效`);

  // 4d-2. 源码包也在 OSS 留一份 —— **只留唯一一份最新的**（固定对象名，覆盖即最新）。
  //       用途：维护者电脑不在身边时，可从 OSS 直接抽源码来看。
  //
  //   🔴 红线（2026-10-06 用户明确）：**玩家下载的是安装包** —— 源码包**绝不**进入
  //      `version.json` / 客户端 / 网页 等任何玩家可见的地方。签名直链**只**写进维护者
  //      本机文件（下面那个 .txt），控制台也只打"已留存"不打完整 URL 之外的玩家入口。
  //      OSS 桶是 private ACL ⇒ 无签名不可读 ⇒ 对象名即使被猜到也下载不到。
  const SRC_KEY = 'game/lswf-source.zip';
  const srcZip = path.resolve(opt('--source-zip',
    path.join(os.homedir(), 'cbw', '乱世', `乱世五方-v${VER}-源码.zip`)));
  if (!fs.existsSync(srcZip)) {
    console.warn(`  ⚠ 未见源码包，跳过 OSS 源码留存：${srcZip}`);
    console.warn('    （先跑一次不带 --desktop 的打包，或检查 --out 目录）');
  } else {
    console.log(`▸ 留存源码到 OSS：oss://${oss.loadCred().bucket}/${SRC_KEY}`);
    const upSrc = await oss.putObject(srcZip, SRC_KEY, 'application/zip');
    console.log(`✓ 源码已留存（${(upSrc.bytes / 1024).toFixed(0)} KB）`
      + ' —— 固定对象名，OSS 上永远只有最新这一份');
    const srcUrl = oss.signedUrl(SRC_KEY, 315360000);   // 10 年
    const linkFile = path.join(path.dirname(srcZip), '源码-OSS直链.txt');
    fs.writeFileSync(linkFile,
      '# 乱世五方 · 最新源码（OSS 固定直链，10 年有效）\n'
      + '# 每次发版覆盖同一对象 ⇒ 这个链接永远指向最新版源码。\n'
      + '# 🔴 仅供维护者自用；**不要**发给玩家 —— 玩家应下载安装包。\n'
      + `# 版本：v${VER}    更新：${TODAY}\n`
      + srcUrl + '\n', 'utf8');
    console.log(`  直链已写入本机（不进任何玩家可见产物）：${linkFile}`);
  }

  // 4e. 分发到此结束：玩家从 version.json 里的 **OSS 签名直链**下载。
  //     早先还约定"另外传一份到夸克云盘"，2026-10-04 用户决定弃用（有 OSS 就够了，不再需要第二处）。

  // 4f. 源码同步到 Gitee（2026-10-07 新增）—— 「一条 main 线性历史 + 版本 tag」，
  //     保留最近 5 个 tag。用途与 OSS 源码留存相同（电脑不在身边时能取源码），
  //     但多了**版本历史与 diff**。
  //
  //   🔴 三条硬约束（脚本内部已强制）：
  //      ① 只推 main 与 tag，**绝不 --force**，绝不碰其它分支；
  //      ② 推送前跑安全闸：明文密钥（sk- 长串）与敏感文件名一律拦下、中止；
  //      ③ 令牌不进 `.git/config` —— 走本机 credentials 文件（见 skill「凭据」一节）。
  //   ⚠️ 推送失败**不阻断发版**（Gitee 是附加备份，不在玩家分发链路上），但会**大声告警**，
  //      以免"以为推了其实没推"。
  if (flag('--no-publish') || flag('--no-gitee')) {
    console.log('（--no-publish：跳过源码仓同步）');
  } else {
    const pub = opt('--publish-script',
      'C:/Users/Caobo/.workbuddy/skills/云端服务器/scripts/repo_publish.js');
    if (!fs.existsSync(pub)) {
      console.warn(`⚠ 未找到源码发布脚本，已跳过源码同步：${pub}`);
    } else {
      console.log('\n▸ 同步源码到代码仓（Gitee + GitHub：提交 + 打 tag + 推送）…');
      try {
        execFileSync(process.execPath, [pub, '--dir', ROOT, '--version', `v${VER}`],
          { stdio: 'inherit' });
      } catch (e) {
        console.error('\n⚠⚠ 源码仓推送失败 —— **本次源码未进 Gitee / GitHub**（其余发版步骤不受影响）。');
        console.error(`   ${String(e.message).split('\n')[0]}`);
        console.error('   可单独重跑：node "C:/Users/Caobo/.workbuddy/skills/云端服务器/scripts/repo_publish.js"'
          + ` --dir . --version v${VER}`);
      }
    }
  }
}
