#!/usr/bin/env node
/**
 * 阿里云 OSS 极简客户端（Node，零依赖，V1 签名，仅用内置 crypto + https）
 *
 * 凭证：~/.aliyun-oss.txt（项目外，不入包）
 *   access_key_id / access_key_secret / bucket / endpoint
 *
 * 模块用法：
 *   const oss = require('./oss');
 *   await oss.putObject(localPath, key, contentType);
 *   const url = oss.signedUrl(key, 315360000);   // 10 年
 *
 * 命令行用法：
 *   node tools/oss.js put <本地文件> <远端key>
 *   node tools/oss.js url <远端key> [秒]
 *   node tools/oss.js whoami
 *
 * 🔴 V1 签名铁律（与 _aliyun/oss_tool.py 同一套，实测得来）：
 *   只有"真子资源"（acl / policy / bucketInfo…）进 CanonicalizedResource；
 *   list 类参数（prefix / max-keys / delimiter / marker）**不进**。
 *   本模块只做对象级操作，故 CanonicalizedResource = /bucket/key，不带 query。
 */
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const CRED_PATH = path.join(os.homedir(), '.aliyun-oss.txt');

function loadCred() {
  const txt = fs.readFileSync(CRED_PATH, 'utf8');
  const cfg = {};
  for (const line of txt.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    cfg[t.slice(0, i).trim().toLowerCase()] = t.slice(i + 1).trim();
  }
  const ak = cfg.access_key_id || cfg.accesskeyid;
  const sk = cfg.access_key_secret || cfg.accesskeysecret;
  if (!ak || !sk) throw new Error(`凭证不完整：${CRED_PATH}`);
  return {
    ak, sk,
    bucket: cfg.bucket || 'cbw666',
    endpoint: cfg.endpoint || 'oss-cn-beijing.aliyuncs.com',
  };
}

/** 逐段编码 key，保留路径分隔符 '/' */
function encKey(key) {
  return String(key).split('/').map(encodeURIComponent).join('/');
}

function signV1(sk, method, contentType, dateOrExpires, resource) {
  const sts = [method, '', contentType, dateOrExpires, resource].join('\n');
  return crypto.createHmac('sha1', sk).update(sts, 'utf8').digest('base64');
}

/** 上传对象，返回 { bytes } */
function putObject(localPath, key, contentType) {
  return new Promise((resolve, reject) => {
    let cred;
    try { cred = loadCred(); } catch (e) { reject(e); return; }
    const { ak, sk, bucket, endpoint } = cred;
    const body = fs.readFileSync(localPath);
    const date = new Date().toUTCString();
    const ctype = contentType || 'application/octet-stream';
    const sig = signV1(sk, 'PUT', ctype, date, `/${bucket}/${key}`);
    const req = https.request({
      host: `${bucket}.${endpoint}`,
      method: 'PUT',
      path: '/' + encKey(key),
      headers: {
        Date: date,
        'Content-Type': ctype,
        'Content-Length': body.length,
        Authorization: `OSS ${ak}:${sig}`,
      },
    }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        if (res.statusCode === 200) resolve({ bytes: body.length });
        else reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 300)}`));
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** 生成签名 URL（默认 10 年有效） */
function signedUrl(key, expiresSec) {
  const { ak, sk, bucket, endpoint } = loadCred();
  const expires = Math.floor(Date.now() / 1000) + Number(expiresSec || 315360000);
  const sts = ['GET', '', '', String(expires), `/${bucket}/${key}`].join('\n');
  const sig = crypto.createHmac('sha1', sk).update(sts, 'utf8').digest('base64');
  return `https://${bucket}.${endpoint}/${encKey(key)}`
    + `?OSSAccessKeyId=${encodeURIComponent(ak)}`
    + `&Expires=${expires}&Signature=${encodeURIComponent(sig)}`;
}

/** 列出对象，返回 [{ key, size }]（V1 签名：list 的 prefix/max-keys **不进**签名串） */
function listObjects(prefix) {
  return new Promise((resolve, reject) => {
    let cred;
    try { cred = loadCred(); } catch (e) { reject(e); return; }
    const { ak, sk, bucket, endpoint } = cred;
    const date = new Date().toUTCString();
    const sig = signV1(sk, 'GET', '', date, `/${bucket}/`);
    const q = `?prefix=${encodeURIComponent(prefix || '')}&max-keys=1000`;
    const req = https.request({
      host: `${bucket}.${endpoint}`,
      method: 'GET',
      path: `/${q}`,
      headers: { Date: date, Authorization: `OSS ${ak}:${sig}` },
    }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`list HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
          return;
        }
        const keys = [...data.matchAll(/<Key>([^<]*)<\/Key>/g)].map(m => m[1]);
        const sizes = [...data.matchAll(/<Size>(\d+)<\/Size>/g)].map(m => Number(m[1]));
        resolve(keys.map((k, i) => ({ key: k, size: sizes[i] || 0 })));
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/** 删除对象 */
function deleteObject(key) {
  return new Promise((resolve, reject) => {
    let cred;
    try { cred = loadCred(); } catch (e) { reject(e); return; }
    const { ak, sk, bucket, endpoint } = cred;
    const date = new Date().toUTCString();
    const sig = signV1(sk, 'DELETE', '', date, `/${bucket}/${key}`);
    const req = https.request({
      host: `${bucket}.${endpoint}`,
      method: 'DELETE',
      path: '/' + encKey(key),
      headers: { Date: date, Authorization: `OSS ${ak}:${sig}` },
    }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        if (res.statusCode === 200 || res.statusCode === 204) resolve();
        else reject(new Error(`delete HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function contentTypeOf(file) {
  const e = path.extname(file).toLowerCase();
  const map = {
    '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable',
    '.json': 'application/json', '.md': 'text/markdown', '.txt': 'text/plain',
  };
  return map[e] || 'application/octet-stream';
}

async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  const cred = loadCred();
  if (cmd === 'whoami') {
    console.log(`Bucket   = ${cred.bucket}`);
    console.log(`Endpoint = ${cred.endpoint}`);
    console.log(`AK ID    = ${cred.ak.slice(0, 8)}…${cred.ak.slice(-4)}（长度 ${cred.ak.length}）`);
    return;
  }
  if (cmd === 'put' && a && b) {
    const r = await putObject(a, b, contentTypeOf(a));
    console.log(`✓ 已上传 ${a} -> oss://${cred.bucket}/${b}  (${(r.bytes / 1048576).toFixed(1)} MB)`);
    return;
  }
  if (cmd === 'url' && a) {
    console.log(signedUrl(a, b));
    return;
  }
  console.log('用法：whoami | put <本地> <key> | url <key> [秒]');
}

if (require.main === module) {
  main().catch(e => { console.error('✗', e.message); process.exit(1); });
}

module.exports = {
  loadCred, putObject, signedUrl, encKey, contentTypeOf, listObjects, deleteObject,
};
