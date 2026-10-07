// 跑同一份语料（godot-client/data/wish_corpus.json），输出逐条分类结果。
//   输出格式带 WD 前缀，便于与 Godot 侧输出做逐行比对。
//   用法：node _review/wish_run.js > /tmp/wish-js.txt
const fs = require('fs');
const path = require('path');
const E = require('../engine');

const corpus = JSON.parse(fs.readFileSync(path.join(__dirname, '../godot-client/data/wish_corpus.json'), 'utf8'));

for (const c of corpus) {
  const g = E.createGame();
  g.status = 'PLAYING';
  let type;
  try { type = E.resolveWishByGM(g, c.fac, c.text).type; } catch (e) { type = 'ERROR'; }
  console.log('WD\t' + c.fac + '\t' + c.text + '\t' + type);
}
