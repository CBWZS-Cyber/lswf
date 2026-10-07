// 检查 engine.js 地图邻接的对称性与完整性。
//
// 为什么需要：engine.js 的移动/攻击判定用的是
//     s.adj.some(id => owns().includes(id))      // 取**目标**的邻接表
// 这是一个**有向**检查。若 A 的邻接表里有 B，而 B 的邻接表里没有 A，
// 就会出现「从 A 能打 B，从 B 打不到 A」的单向通路 —— 玩家会感觉"地图莫名其妙不通"。
//
// 用法: node tools/check_adjacency_symmetry.js [engine.js 路径]

const fs = require('fs');
const path = require('path');
const os = require('os');

const enginePath = process.argv[2] || path.resolve(__dirname, '..', '..', 'engine.js');
const src = fs.readFileSync(enginePath, 'utf8');
const tmpPath = path.join(os.tmpdir(), 'lswf_adj_' + process.pid + '.js');
fs.writeFileSync(tmpPath, src + '\nmodule.exports.__SITES = SITES;\n', 'utf8');
let sites;
try {
  sites = require(tmpPath).__SITES;
} finally {
  fs.unlinkSync(tmpPath);
}

const byId = new Map(sites.map((s) => [s.id, s]));
const missing = [];
const asymmetric = [];
let edges = 0;

for (const s of sites) {
  for (const a of s.adj) {
    edges += 1;
    const other = byId.get(a);
    if (!other) {
      missing.push(`${s.name}(${s.id}) 的邻接 ${a} 不存在`);
      continue;
    }
    if (!other.adj.includes(s.id)) {
      asymmetric.push(`${s.name}(${s.id}) → ${other.name}(${a})　反向缺失`);
    }
  }
}

console.log(`据点 ${sites.length} 处，有向邻接条目 ${edges} 条（若完全对称应为偶数）`);
console.log(`邻接数量为奇数的据点：` + sites.filter((s) => s.adj.length % 2 === 1).map((s) => `${s.name}(${s.adj.length})`).join(' ') || '（无）');
console.log('');

if (missing.length === 0) {
  console.log('✓ 邻接指向的据点全部存在');
} else {
  console.log('✗ 指向不存在的据点：');
  missing.forEach((m) => console.log('   - ' + m));
}

if (asymmetric.length === 0) {
  console.log('✓ 邻接完全对称');
} else {
  console.log(`✗ 邻接不对称 ${asymmetric.length} 处（会造成单向通路）：`);
  asymmetric.forEach((m) => console.log('   - ' + m));
  console.log('');
  console.log('修法：在冒号右侧那个据点的 adj 里补上左侧据点，做到相互回指。');
}

process.exit(missing.length + asymmetric.length === 0 ? 0 : 1);
