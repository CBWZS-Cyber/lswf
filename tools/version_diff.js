#!/usr/bin/env node
/**
 * 版本比对：递归对比两个源码目录，列出 新增 / 删除 / 修改（含行数变化）。
 *
 * 用法： node tools/version_diff.js <旧目录> <新目录> [--json]
 * 说明： 目录 = 解压后的源码目录（本工具不直接读 zip，先解压）。
 *        自动忽略 node_modules / .godot / web / _review / _release 等非源码目录。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const asJson = process.argv.includes('--json');
const args = process.argv.slice(2).filter(a => a !== '--json');
if (args.length < 2) {
  console.error('用法： node tools/version_diff.js <旧目录> <新目录> [--json]');
  process.exit(2);
}
const [A, B] = args.map(p => path.resolve(p));
const EXCLUDE = new Set(['node_modules', '.godot', 'web', '.git', '__pycache__', '_artifacts',
  '_review', '_incoming', '_release', '_releases', '_prev_before_merge']);

function walk(dir, base, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDE.has(ent.name)) continue;
    const full = path.join(dir, ent.name), rel = base ? `${base}/${ent.name}` : ent.name;
    if (ent.isDirectory()) walk(full, rel, out); else out[rel] = full;
  }
  return out;
}
const hash = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
const lineCount = f => {
  const buf = fs.readFileSync(f);
  if (buf.includes(0)) return null;                    // 二进制：不计行数
  return buf.toString('utf8').split('\n').length;
};

const fa = fs.existsSync(A) ? walk(A, '', {}) : {};
const fb = fs.existsSync(B) ? walk(B, '', {}) : {};
const ka = Object.keys(fa).sort(), kb = Object.keys(fb).sort();

const removed = ka.filter(k => !(k in fb));
const added = kb.filter(k => !(k in fa));
const modified = [];
for (const k of ka) {
  if (!(k in fb)) continue;
  if (hash(fa[k]) === hash(fb[k])) continue;
  const la = lineCount(fa[k]), lb = lineCount(fb[k]);
  modified.push({ file: k, from: la, to: lb, delta: (la != null && lb != null) ? lb - la : null });
}

if (asJson) {
  console.log(JSON.stringify({ old: A, new: B, removed, added, modified }, null, 2));
  process.exit(0);
}

console.log('=== 版本比对 ===');
console.log(`旧：${A}`);
console.log(`新：${B}\n`);
console.log(`[删除] ${removed.length} 个`);
removed.forEach(f => console.log(`  - ${f}`));
console.log(`\n[新增] ${added.length} 个`);
added.forEach(f => console.log(`  + ${f}`));
console.log(`\n[修改] ${modified.length} 个`);
modified.sort((x, y) => Math.abs(y.delta || 0) - Math.abs(x.delta || 0))
  .forEach(x => console.log(`  ~ ${x.file}   ${x.from ?? '—'} → ${x.to ?? '—'} 行` +
    (x.delta == null ? '' : `  (${x.delta >= 0 ? '+' : ''}${x.delta})`)));
console.log(`\n合计：+${added.length} / -${removed.length} / ~${modified.length}`);
