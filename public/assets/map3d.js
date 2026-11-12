/* 乱世五方 · 真 3D 地图（可挂载模块）
 * 设计准则：对标《文明 VI》策略地图——「平面美术打底、轻微 3D 赋能策略」。
 *   · 地形可读性优先：扁平化 BIOME 配色（颜色优先于模型），地形起伏刻意压低，山体低矮不遮挡后方据点。
 *   · 信息克制：默认只显示据点图标（势力色），文字/数值默认隐藏，悬停/选中才浮现详情；镜头拉远自动降级。
 *   · 美术统一：柔和均匀光照（无硬阴影、无暗面吃信息），风格化卡通而非写实。
 *   · 建模：连续六边形地块 + 实体沙盘台座 + 低多边形微缩建筑群（双坡屋顶 / 分段城墙 / 角楼 / 重檐楼阁 /
 *     灯塔码头等按类型分型），所有部件用顶点色合并批次渲染，密度高而 draw call 极低。
 *   · 相机：方位角 360° 自由连续旋转（不设钳制），俯仰仅保留防翻地的安全限幅，滚轮限距缩放。
 * 用法：window.Map3D.mount(container, sites) 建场景；Map3D.render(sites) 按实时对局刷新；
 *       Map3D.resize() 在容器从隐藏态重新显示时对齐画布尺寸。
 * 游戏逻辑不动：sites 由调用方（index.html）注入，仅用于呈现。 */
(function () {
  'use strict';
  if (!window.THREE) { window.Map3D = { error: 'noTHREE' }; return; }
  var THREE = window.THREE;

  // 五方配色（与正式游戏一致）
  var FCOLOR = { civilian: '#2e8b57', bandit: '#c0392b', esper: '#8e44ad', merchant: '#ba7517', royalist: '#4a6fb0' };
  var FNAME  = { civilian: '平民', bandit: '土匪', esper: '异能者', merchant: '商盟', royalist: '保皇党' };

  // 资源图标体系（标准化：统一圆形徽标 + 单字 + 配色，看图识字，替代纯文字）
  var RES = {
    gold:     { ch: '金', c: '#d8b24a' },
    food:     { ch: '粮', c: '#7bbf5a' },
    weapon:   { ch: '武', c: '#c0392b' },
    prestige: { ch: '望', c: '#e0c060' },
    spirit:   { ch: '灵', c: '#8e44ad' },
    pop:      { ch: '民', c: '#5a8fb0' },
  };
  var RLABEL = { gold: '金', food: '粮', weapon: '武', prestige: '声望', spirit: '精神', pop: '人口' };

  // 生物群系扁平化配色（颜色优先——文明 VI 策略地图准则：远看先靠色调分辨地形）
  var BIOME = { grass: '#6fae5a', plains: '#cdbb7a', desert: '#d8c089', mountain: '#a98c63',
                water: '#4f8fb5', snow: '#e6edf2', tundra: '#94a290', marsh: '#5f9e8c' };

  // 建模配色（低饱和、统一色阶，避免写实感）
  var C = {
    stone: '#c9b894', stoneDk: '#9a8968', wall: '#e9dcc0', wallWarm: '#f1e6cc',
    timber: '#7a5d3c', timberDk: '#4d3b26', door: '#5a4230', win: '#7f95a0',
    roofA: '#b96b43', roofB: '#6e8fa3', roofC: '#d9b25e', roofD: '#7d6a52', roofE: '#8a9b86',
    gold: '#d8b24a', snow: '#e8e4d8', rock: '#9c7f57', rockDk: '#7d6444',
    treeA: '#4a7d4a', treeB: '#5c8e50', treeC: '#3a6b41', trunk: '#6b4a2a',
    road: '#d9c69c', roadDk: '#a08a62', waterLt: '#7fb6cf', salt: '#eef2ea',
    field: '#b8a463', fieldDk: '#98864b', plinthTop: '#e9dfc6', plinthSide: '#9b8766',
    thatch: '#c9a75e', tile: '#a8533a', lantern: '#f0c96a',
  };
  var ROOFSET = [C.roofA, C.roofB, C.roofC, C.roofD, C.roofE];

  // 据点静态元数据：生物群系 + 城市类型（坐标/数值/邻接/归属由实时 sites 注入）
  var META = {
    old_capital:{ biome:'plains',  kind:'capital' }, iron_town:{ biome:'mountain',kind:'town' },
    west_pass:{   biome:'mountain',kind:'fort' },    ruins:{     biome:'plains',  kind:'village' },
    salt_lake:{   biome:'water',   kind:'village' }, granary:{   biome:'grass',   kind:'town' },
    port:{        biome:'grass',   kind:'harbor' },  dark_forest:{biome:'grass',   kind:'village' },
    watchtower:{  biome:'mountain',kind:'fort' },    wild_field:{biome:'grass',   kind:'village' },
    mist_valley:{ biome:'grass',   kind:'village' }, north_fort:{biome:'mountain',kind:'fort' },
    east_farm:{   biome:'plains',  kind:'village' }, south_market:{biome:'plains',kind:'town' },
    east_march:{  biome:'mountain',kind:'fort' },    jade_spring:{biome:'grass',   kind:'village' },
  };

  var CX = 307, CY = 237;
  function wx(x) { return x - CX; }
  function wz(y) { return y - CY; }
  function seeded(seed) { var x = Math.sin(seed) * 43758.5453; return x - Math.floor(x); }
  function tint(hex, k) {
    var c = new THREE.Color(hex);
    return new THREE.Color(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k));
  }
  function rp(x, z, a) { return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)]; }

  // s 已含「相对地块放大一档」的系数：城市要能看清屋顶/垛口，但不得大到遮挡邻格
  var CITYDEF = {
    capital:{ s:1.68, houses:11, walls:true,  tower:true,  plinth:24 },
    fort:   { s:1.29, houses:5,  walls:true,  tower:true,  plinth:19 },
    town:   { s:1.06, houses:7,  walls:true,  tower:false, plinth:16 },
    harbor: { s:1.06, houses:5,  walls:false, tower:false, plinth:16, dock:true },
    village:{ s:0.78, houses:4,  walls:false, tower:false, plinth:12 },
  };

  // —— 单位几何：全部部件共享这几个几何，靠矩阵缩放/旋转拼装，避免成千上万份几何副本 ——
  var U = {
    box:   new THREE.BoxGeometry(1, 1, 1),
    cyl6:  new THREE.CylinderGeometry(1, 1, 1, 6),
    cyl8:  new THREE.CylinderGeometry(1, 1, 1, 8),
    cyl12: new THREE.CylinderGeometry(1, 1, 1, 12),
    cone4: new THREE.ConeGeometry(1, 1, 4),
    cone5: new THREE.ConeGeometry(1, 1, 5),
    cone7: new THREE.ConeGeometry(1, 1, 7),
    ico:   new THREE.IcosahedronGeometry(1, 0),
    ball:  new THREE.SphereGeometry(1, 8, 6),
    circle:new THREE.CircleGeometry(1, 24),
    ring:  new THREE.RingGeometry(0.90, 1, 36),
    hex:   new THREE.CylinderGeometry(1, 1, 1, 6),
  };
  U.cone4.rotateY(Math.PI / 4);          // 四坡攒尖顶：底面变成正方形
  U.circle.rotateX(-Math.PI / 2);        // 水平朝上
  U.ring.rotateX(-Math.PI / 2);
  // ⚠️ U.hex 不可再 rotateY：CylinderGeometry(…,6) 的顶点本就在 ±z（pointy-top），
  //    与 buildTerrain 的 stepX=√3R / stepZ=1.5R / 奇数行偏移布局恰好密铺。
  //    曾误转 30° 变 flat-top，导致整图露出白色星形缝隙（地块像散落饼干）。

  // 双坡屋顶（三棱柱：两坡 + 两山墙 + 底），局部 y∈[0,1]
  function makeGable() {
    var p = [], a = [-.5,0,-.5], b = [.5,0,-.5], c = [.5,0,.5], d = [-.5,0,.5],
        r1 = [0,1,-.5], r2 = [0,1,.5];
    function tri(A, B, D) { p.push(A[0],A[1],A[2], B[0],B[1],B[2], D[0],D[1],D[2]); }
    tri(a,d,r2); tri(a,r2,r1);       // 左坡
    tri(b,r1,r2); tri(b,r2,c);       // 右坡
    tri(a,r1,b);  tri(d,c,r2);       // 前后山墙
    tri(a,b,c);   tri(a,c,d);        // 底
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
  }
  // 波浪旗布（PlaneGeometry 顶点位移，xy 平面、法线 +z）
  function makeFlag() {
    var g = new THREE.PlaneGeometry(1, 1, 8, 2), p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i); p.setZ(i, Math.sin((x + .5) * Math.PI * 2) * .10 * (x + .5));
    }
    p.needsUpdate = true; g.computeVertexNormals();
    return g;
  }
  U.gable = makeGable();
  U.flag = makeFlag();

  // —— 顶点色合并批次：把成千上万个部件压成 1 个 Mesh / 1 个 draw call ——
  function Batch() { this.p = []; this.n = []; this.c = []; this.parts = 0; }
  Batch.prototype.add = function (geo, color, x, y, z, ry, sx, sy, sz) {
    var m = new THREE.Matrix4().makeRotationY(ry || 0);
    m.scale(new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz));
    m.setPosition(x, y, z);
    var g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    var pa = g.attributes.position, na = g.attributes.normal;
    var col = (color instanceof THREE.Color) ? color : new THREE.Color(color);
    for (var i = 0; i < pa.count; i++) {
      this.p.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      this.n.push(na ? na.getX(i) : 0, na ? na.getY(i) : 1, na ? na.getZ(i) : 0);
      this.c.push(col.r, col.g, col.b);
    }
    this.parts++;
    if (g.dispose) g.dispose();
    return this;
  };
  // 直接塞三角形（贴地驿道用），默认法线朝上；侧壁可传水平法线，避免被当成顶面打亮
  Batch.prototype.tri = function (a, b, d, color, nrm) {
    var col = (color instanceof THREE.Color) ? color : new THREE.Color(color);
    var n = nrm || [0, 1, 0];
    for (var i = 0; i < 3; i++) {
      var v = i === 0 ? a : (i === 1 ? b : d);
      this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.c.push(col.r, col.g, col.b);
    }
    this.parts++;
    return this;
  };
  Batch.prototype.mesh = function (mat) {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal',   new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color',    new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  };

  var MAT_SOLID = null, MAT_GHOST = null, MAT_HALO = null, MAT_PICK = null;
  function initMat() {
    if (MAT_SOLID) return;
    MAT_SOLID = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    MAT_GHOST = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .11,
                                              depthWrite: false, side: THREE.DoubleSide });
    MAT_HALO  = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .42,
                                              depthWrite: false, side: THREE.DoubleSide });
    MAT_PICK  = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  }

  // 模块级状态
  var S = null;

  // 低起伏：最大幅度受限，避免遮挡后方据点（文明 VI 刻意压低地形隆起幅度）
  function elevAt(x, y, sites) {
    var h = 1.8 * Math.sin(x * 0.020) * Math.cos(y * 0.022), md = 1e9;
    for (var i = 0; i < sites.length; i++) {
      var s = sites[i], m = META[s.id]; if (!m) continue;
      var d = Math.hypot(x - s.x, y - s.y);
      if (m.biome === 'mountain') { h += 6 * Math.exp(-(d * d) / (2 * 70 * 70)); md = Math.min(md, d); }
      else if (m.biome === 'water') h -= 4 * Math.exp(-(d * d) / (2 * 60 * 60));
    }
    // 山地整体抬升（连续平滑，中心最高约 12）。地块/城市/驿道/接触阴影/标签共用这一个高度口径，
    // 否则山地上的城会被抬升的地块埋掉。
    if (md < 1e8) h += 12 * Math.exp(-(md * md) / (2 * 85 * 85));
    return h;
  }

  function injectCSS() {
    if (document.getElementById('map3d-style')) return;
    var st = document.createElement('style');
    st.id = 'map3d-style';
    st.textContent =
      '.map3d-wrap{position:relative;width:100%;height:100%;overflow:hidden;background:#cbd9e4}' +
      '.map3d-wrap canvas{display:block}' +
      // 据点图标：默认只显示势力色圆点（克制），不带文字
      '.map3d-wrap .mk{position:absolute;left:0;top:0;transform:translate(-50%,-50%);transition:opacity .2s;cursor:pointer;z-index:3}' +
      '.map3d-wrap .mk .pin{width:14px;height:14px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px #0008,0 0 0 2px #0002}' +
      // 资源图标徽标：仅镜头拉近时显示（缩放分级 LOD）
      '.map3d-wrap .mk .badges{position:absolute;left:50%;top:16px;transform:translateX(-50%);display:none;gap:2px}' +
      '.map3d-wrap.near .mk .badges{display:flex}' +
      '.map3d-wrap .mk .b{width:16px;height:16px;border-radius:50%;color:#fff;font:700 10px/16px sans-serif;' +
      'text-align:center;box-shadow:0 1px 2px #0007}' +
      // 悬停/选中浮现的浮层提示（默认隐藏）
      '.map3d-wrap .tip{position:absolute;pointer-events:none;background:#11161cf2;border:1px solid #ffffff2b;' +
      'border-radius:9px;padding:6px 9px;font-size:12px;color:#e6edf3;display:none;white-space:nowrap;' +
      'box-shadow:0 6px 18px #0006;z-index:5}' +
      '.map3d-wrap .tip .nm{font-weight:700;font-size:13px}.map3d-wrap .tip .df{color:#ffe9b0}' +
      '.map3d-wrap .tip .own{display:inline-block;margin-left:5px;padding:0 6px;border-radius:7px;font-size:10px;color:#fff}' +
      // 图例（左下）
      '.map3d-wrap .legend{position:absolute;left:12px;bottom:12px;font-size:11px;color:#dfe8f2;background:#0c141ccc;' +
      'padding:8px 11px;border-radius:9px;line-height:1.8;pointer-events:none;box-shadow:0 4px 14px #0004;z-index:4}' +
      '.map3d-wrap .legend .sw{display:inline-block;width:11px;height:11px;border-radius:50%;vertical-align:-1px;margin-right:4px}' +
      '.map3d-wrap .legend .ln{display:inline-block;width:18px;height:0;border-top:3px solid #e6d7b4;vertical-align:3px;margin-right:4px}' +
      // 右侧详情面板（点击据点）
      '.map3d-wrap .info{position:absolute;right:12px;top:12px;width:248px;background:#11161cf2;border:1px solid #ffffff2b;' +
      'border-radius:12px;padding:12px 14px;font-size:13px;display:none;backdrop-filter:blur(4px);' +
      'box-shadow:0 8px 26px #0007;z-index:6}' +
      '.map3d-wrap .info h3{margin:0 0 6px;font-size:16px}.map3d-wrap .info .row{margin:3px 0;color:#cdd6e0}' +
      '.map3d-wrap .info .tag{display:inline-block;padding:1px 7px;border-radius:8px;color:#fff;font-size:11px}' +
      '.map3d-wrap .info .x{float:right;cursor:pointer;color:#9aa}' +
      '.map3d-wrap .info .res{margin-top:5px}.map3d-wrap .info .res .b{display:inline-block;width:18px;height:18px;' +
      'border-radius:50%;color:#fff;font:700 11px/18px sans-serif;text-align:center;margin:1px}' +
      // 左上操作提示
      '.map3d-wrap .hint{position:absolute;left:12px;top:12px;font-size:11px;color:#eaf2ff;background:#0c141ccc;' +
      'padding:7px 10px;border-radius:9px;line-height:1.5;pointer-events:none;box-shadow:0 4px 14px #0004;z-index:4}';
    document.head.appendChild(st);
  }

  // 相机参数：方位角 azimuth 不设上下限 —— 拖拽可 360° 自由连续旋转、绕任意圈。
  // 俯仰 polar 仅保留安全限幅（避免翻到地面之下 / 正上方万向锁），缩放 radius 限距避免穿模与失去全局。
  var CAM = { radius: 560, minR: 380, maxR: 980,
              azimuth: -0.5,
              polar: 0.86, polMin: 0.12, polMax: 1.48 };
  var DRAG_AZ = 0.008, DRAG_POL = 0.005;   // 拖拽灵敏度：约 785px 即可绕满一圈

  function mount(container, sites) {
    injectCSS(); initMat();
    container.classList.add('map3d-wrap');
    var W = container.clientWidth || 800, H = container.clientHeight || 600;

    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(W, H);
    renderer.shadowMap.enabled = false;   // 关阴影：柔和均匀光照，避免暗面吃信息
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#dbe4ea', 1000, 2200);

    var camera = new THREE.PerspectiveCamera(42, W / H, 1, 4000);
    var camTarget = new THREE.Vector3(0, 6, 0);
    var cam = { radius: CAM.radius, azimuth: CAM.azimuth, polar: CAM.polar };
    var tgt = { radius: CAM.radius, azimuth: CAM.azimuth, polar: CAM.polar };
    function applyCam() {
      var r = cam.radius, a = cam.azimuth, p = cam.polar;
      camera.position.set(
        camTarget.x + r * Math.sin(p) * Math.cos(a),
        camTarget.y + r * Math.cos(p),
        camTarget.z + r * Math.sin(p) * Math.sin(a));
      camera.lookAt(camTarget);
    }

    // 柔和但有层次的照明：半球打底 + 主光 + 弱补光（flatShading 出干净块面，无硬阴影）
    // 总强度刻意压在 ~1.2：过曝会把扁平配色洗成荧光绿/纯白，丢失色阶（实测 1.64 即翻车）
    var hemi = new THREE.HemisphereLight('#f2f7ff', '#c9bd97', 0.62); scene.add(hemi);
    var sun = new THREE.DirectionalLight('#fff4e2', 0.42);
    sun.position.set(-260, 520, 220); scene.add(sun); scene.add(sun.target);
    var fill = new THREE.DirectionalLight('#cfe0f2', 0.14);
    fill.position.set(320, 260, -280); scene.add(fill);

    S = { container, renderer, scene, camera, cam, tgt, camTarget, applyCam, W, H,
          cityLayer: null, pickLayer: null, marks: [], labels: null, tip: null, info: null, sites: [],
          ray: new THREE.Raycaster(), hovered: null, pinned: null, near: false, ready: false,
          built: false, hexCount: 0, parts: 0, batches: 0,
          spin: 0 };   // spin：累计水平旋转弧度（只读验证用，证明能绕满 360°）

    addSky(); addPlinth();

    // 城市层与拾取层（每次 render 重建）
    var cityLayer = new THREE.Group(); scene.add(cityLayer); S.cityLayer = cityLayer;
    var pickLayer = new THREE.Group(); scene.add(pickLayer); S.pickLayer = pickLayer;

    // 标签层（据点图标）
    var lab = document.createElement('div'); lab.className = 'map3d-labels'; container.appendChild(lab); S.labels = lab;
    // 悬停浮层
    var tip = document.createElement('div'); tip.className = 'tip'; container.appendChild(tip); S.tip = tip;

    // 操作提示
    var hint = document.createElement('div'); hint.className = 'hint';
    hint.innerHTML = '拖拽：360° 自由旋转 ｜ 滚轮：缩放 ｜ 点击据点：详情';
    container.appendChild(hint);

    // 图例
    var legend = document.createElement('div'); legend.className = 'legend';
    legend.innerHTML = '<div><span class="sw" style="background:#2e8b57"></span>据点（圆点颜色 = 势力）</div>' +
                       '<div><span class="ln"></span>驿道（连通据点）</div>' +
                       '<div style="color:#9fb0c0;margin-top:2px">拉近显示资源图标 ｜ 悬停看详情</div>';
    container.appendChild(legend);

    // 详情面板
    var info = document.createElement('div'); info.className = 'info';
    info.innerHTML = '<span class="x">✕</span><h3 id="m3d-name"></h3><div id="m3d-body"></div>';
    container.appendChild(info);
    info.querySelector('.x').onclick = function () { info.style.display = 'none'; S.pinned = null; };
    S.info = info;

    // —— 相机控制：水平 360° 自由连续旋转（无钳制）+ 俯仰安全限幅 + 限距缩放 ——
    var drag = false, px = 0, py = 0;
    renderer.domElement.addEventListener('mousedown', function (e) { drag = true; px = e.clientX; py = e.clientY; });
    window.addEventListener('mouseup', function () { drag = false; });
    window.addEventListener('mousemove', function (e) {
      if (!drag) return;
      var dAz = (e.clientX - px) * DRAG_AZ;
      tgt.azimuth -= dAz;            // 无钳制：可绕任意圈，转满 360° 后继续累加
      S.spin += Math.abs(dAz);       // 累计旋转量（证明能绕满一圈）
      tgt.polar = Math.max(CAM.polMin, Math.min(CAM.polMax, tgt.polar - (e.clientY - py) * DRAG_POL));
      px = e.clientX; py = e.clientY;
    });
    renderer.domElement.addEventListener('wheel', function (e) {
      e.preventDefault();
      tgt.radius = Math.max(CAM.minR, Math.min(CAM.maxR, tgt.radius + e.deltaY * 0.45));
    }, { passive: false });
    // 阻止右键菜单（避免打断拖拽）
    renderer.domElement.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // —— 拾取：悬停高亮 + 点击锁定详情（只对不可见的拾取盒做射线检测） ——
    function pickAt(e) {
      var rect = renderer.domElement.getBoundingClientRect();
      var mv = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
                                 -((e.clientY - rect.top) / rect.height) * 2 + 1);
      S.ray.setFromCamera(mv, camera);
      var hits = S.ray.intersectObjects(pickLayer.children, false);
      return hits.length ? hits[0].object.userData.site : null;
    }
    renderer.domElement.addEventListener('mousemove', function (e) {
      var found = pickAt(e);
      S.hovered = found;
      if (found && !S.pinned) showTip(found);
      else if (!S.pinned) tip.style.display = 'none';
    });
    renderer.domElement.addEventListener('click', function (e) {
      var found = pickAt(e);
      if (found) { S.pinned = found; showInfo(found); }
    });

    applyCam();
    (function animate() {
      requestAnimationFrame(animate);
      // 缓动逼近目标相机（稳定、不抖）
      cam.radius  += (tgt.radius  - cam.radius)  * 0.15;
      cam.azimuth += (tgt.azimuth - cam.azimuth) * 0.15;
      cam.polar   += (tgt.polar   - cam.polar)   * 0.15;
      // 绕满一圈后把 cam 与 tgt 同步折回 ±2π（同减整圈 → 差值不变、cos/sin 不变，画面无跳变，数值不膨胀）
      if (Math.abs(cam.azimuth) > Math.PI * 2) {
        var fold = Math.trunc(cam.azimuth / (Math.PI * 2)) * Math.PI * 2;
        cam.azimuth -= fold; tgt.azimuth -= fold;
      }
      applyCam();
      // 缩放分级 LOD：拉远隐藏资源徽标
      var nearNow = cam.radius < 720;
      if (nearNow !== S.near) { S.near = nearNow; container.classList.toggle('near', nearNow); }
      // 投影据点图标 + 悬停浮层定位
      for (var i = 0; i < S.sites.length; i++) {
        var s = S.sites[i];
        var def = CITYDEF[META[s.id] ? META[s.id].kind : 'village'];
        var top = new THREE.Vector3(wx(s.x), elevAt(s.x, s.y, S.sites) + 40 * def.s, wz(s.y));
        var v = top.clone().project(camera);
        var div = S.marks[i]; if (!div) continue;
        if (v.z > 1) { div.style.opacity = 0; continue; }
        var sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        div.style.opacity = (S.hovered === s || S.pinned === s) ? 1 : 0.92;
        div.style.transform = 'translate(-50%,-50%) translate(' + sx + 'px,' + sy + 'px)';
        if (S.hovered === s && !S.pinned) {
          tip.style.left = sx + 'px'; tip.style.top = (sy - 34) + 'px';
        }
      }
      renderer.render(scene, camera);
    })();

    window.addEventListener('resize', function () {
      W = container.clientWidth; H = container.clientHeight;
      camera.aspect = W / H; camera.updateProjectionMatrix(); renderer.setSize(W, H);
      S.W = W; S.H = H;
    });

    if (sites && sites.length) buildTerrain(sites);
    S.ready = true;
  }

  // 渐变天空球（替代纯色背景，消除「一张纸」的观感）
  function addSky() {
    var g = new THREE.SphereGeometry(1700, 24, 16), p = g.attributes.position, cols = [];
    var top = new THREE.Color('#b9cfe4'), bot = new THREE.Color('#ece5d2');
    for (var i = 0; i < p.count; i++) {
      var c = bot.clone().lerp(top, (p.getY(i) / 1700 + 1) / 2);
      cols.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    S.scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false
    })));
  }

  // 实体沙盘台座：圆角矩形挤出，顶面浅米 / 侧面深褐，整块地图成为有厚度的微缩沙盘
  function addPlinth() {
    var W = 690, D = 580, r = 46;
    function rr(sh, x, y, w, h, rad) {
      sh.moveTo(x + rad, y); sh.lineTo(x + w - rad, y); sh.quadraticCurveTo(x + w, y, x + w, y + rad);
      sh.lineTo(x + w, y + h - rad); sh.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
      sh.lineTo(x + rad, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - rad);
      sh.lineTo(x, y + rad); sh.quadraticCurveTo(x, y, x + rad, y);
    }
    var sh = new THREE.Shape(); rr(sh, -W / 2, -D / 2, W, D, r);
    var g = new THREE.ExtrudeGeometry(sh, { depth: 22, bevelEnabled: true,
      bevelSize: 4, bevelThickness: 2, bevelSegments: 2, curveSegments: 8 });
    g.rotateX(-Math.PI / 2);
    var base = new THREE.Mesh(g, [
      new THREE.MeshLambertMaterial({ color: 0xe9dfc6, flatShading: true }),
      new THREE.MeshLambertMaterial({ color: 0x9b8766, flatShading: true })
    ]);
    base.position.y = -32;   // 顶面落在 y=-10，低于所有地块，形成托盘凹槽
    S.scene.add(base);
    // 台座内缘压条（细金边，增强实体感）
    var sh2 = new THREE.Shape(); rr(sh2, -W / 2 + 10, -D / 2 + 10, W - 20, D - 20, r - 8);
    var g2 = new THREE.ShapeGeometry(sh2, 8); g2.rotateX(-Math.PI / 2);
    var edge = new THREE.Mesh(g2, new THREE.MeshBasicMaterial({ color: 0xd8c9a4, side: THREE.DoubleSide }));
    edge.position.y = -9.7; S.scene.add(edge);
  }

  // 依据点 BIOME 做距离加权，得到连续但不糊的地块分型
  function biomeAt(hx, hz, sites) {
    var sc = {}, best = 'plains', bv = -1;
    for (var i = 0; i < sites.length; i++) {
      var s = sites[i], m = META[s.id]; if (!m) continue;
      var dx = hx + CX - s.x, dz = hz + CY - s.y;
      var w = Math.exp(-(dx * dx + dz * dz) / (2 * 118 * 118)) * (m.biome === 'water' ? 1.4 : 1);
      sc[m.biome] = (sc[m.biome] || 0) + w;
      if (sc[m.biome] > bv) { bv = sc[m.biome]; best = m.biome; }
    }
    return best;
  }

  // 低多边形树：细干 + 两层多面树冠（成片林地 = 地块属性，不是零散摆件）
  function addTree(B, x, z, y, sc, variant) {
    var h = 10 * sc;
    B.add(U.cyl6, C.trunk, x, y + h * .34, z, 0, 1.0 * sc, h * .68, 1.0 * sc);
    B.add(U.ico, variant ? C.treeA : C.treeB, x, y + h * .88, z, seeded(x) * 6.28,
          5.6 * sc, 6.6 * sc, 5.6 * sc);
    B.add(U.ico, C.treeC, x + 1.6 * sc, y + h * 1.24, z - 1.2 * sc, 0, 3.7 * sc, 3.8 * sc, 3.7 * sc);
  }

  // —— 地块亮顶面高度：与 buildTerrain 用**同一套 hex 网格**反算 ——
  //   ⚠️ 旧版路面按「连续 elevAt」采样，而地块亮顶面按「格中心 elevAt」取固定高度。
  //      起伏区（尤其山地抬升边缘）路面会沉到邻格顶面之下被遮住 → 路一段一段时隐时现。
  //   现在取该点周围邻近若干格亮顶面的**最大值**（保守抬到不会被任何邻格挡住），
  //   路面与地块共用同一高度口径，这是「不再闪烁」的根。
  var HEX_R = 34, HEX_SX = Math.sqrt(3) * HEX_R, HEX_SZ = 1.5 * HEX_R;
  function hexFaceY(px, pz, sites) {
    var best = -1e9, r0 = Math.round(pz / HEX_SZ);
    for (var row = r0 - 1; row <= r0 + 1; row++) {
      var off = (row & 1) ? HEX_SX / 2 : 0;
      var c0 = Math.round((px - off) / HEX_SX);
      for (var col = c0 - 1; col <= c0 + 1; col++) {
        var hx = col * HEX_SX + off, hz = row * HEX_SZ;
        // 路面有宽度，邻格只要可能被这条带压到就要计入
        if (Math.hypot(px - hx, pz - hz) > HEX_R * 1.9) continue;
        var bio = biomeAt(hx, hz, sites);
        var y = elevAt(hx + CX, hz + CY, sites) + (bio === 'water' ? -1.4 : 0);
        var face = y + 1.7 + .08 + .25;   // 亮六棱柱：中心 topFace+.08、厚 .5 → 顶面再 +.25
        if (face > best) best = face;
      }
    }
    return best > -1e8 ? best : elevAt(px + CX, pz + CY, sites) + 2.03;
  }

  // 驿道：单层「有厚度的路面板」= 浅色主顶面 + 深色路肩 + 深色侧壁。
  //   不再叠两层只差 0.30 的无厚度薄片（那是 z-fighting 的另一个来源）；
  //   每段取两端较高的地块顶面 + 净空，段内绝不会沉进任何一格。
  function roadRibbon(B, A, Z, sites, halfW, colorTop, colorSide) {
    var da = CITYDEF[META[A.id] ? META[A.id].kind : 'village'];
    var db = CITYDEF[META[Z.id] ? META[Z.id].kind : 'village'];
    var x1 = wx(A.x), z1 = wz(A.y), x2 = wx(Z.x), z2 = wz(Z.y);
    var dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
    if (L < 1) return;
    var ux = dx / L, uz = dz / L;
    var tA = da.plinth * da.s + 6, tB = db.plinth * db.s + 6;
    if (L - tA - tB < 26) { tA = tB = Math.min(20, L * .2); }
    var sx = x1 + ux * tA, sz = z1 + uz * tA;
    var ex = x2 - ux * tB, ez = z2 - uz * tB;
    var px = ex - sx, pz = ez - sz, LL = Math.hypot(px, pz), u2x = px / LL, u2z = pz / LL;
    var n2x = -u2z, n2z = u2x;
    var bend = (seeded(A.x * .7 + Z.y * .3) > .5 ? 1 : -1) * Math.min(14, LL * .06);
    var N = 36, prev = null;
    function P(o, w, y) { return [o.x - n2x * w, y, o.z - n2z * w]; }
    function Q(o, w, y) { return [o.x + n2x * w, y, o.z + n2z * w]; }
    for (var i = 0; i <= N; i++) {
      var t = i / N;
      var cx = sx + px * t + n2x * Math.sin(t * Math.PI) * bend;
      var cz = sz + pz * t + n2z * Math.sin(t * Math.PI) * bend;
      var cur = { x: cx, z: cz, face: hexFaceY(cx, cz, sites) };
      if (prev) {
        var top = Math.max(prev.face, cur.face) + 0.85;   // 净空：高于任何相邻地块亮顶面
        var bot = top - 0.95, shoulder = top - 0.14;       // 侧壁厚度 / 路肩略低
        var wO = halfW + 1.3, wI = halfW;
        var pol = P(prev, wO, shoulder), por = Q(prev, wO, shoulder);
        var pil = P(prev, wI, top),      pir = Q(prev, wI, top);
        var col = P(cur,  wO, shoulder), cor = Q(cur,  wO, shoulder);
        var cil = P(cur,  wI, top),      cir = Q(cur,  wI, top);
        // 主顶面（浅色）
        B.tri(pil, pir, cir, colorTop); B.tri(pil, cir, cil, colorTop);
        // 左右路肩（深色，比主顶面略低，形成路缘）
        B.tri(pol, pil, cil, colorSide); B.tri(pol, cil, col, colorSide);
        B.tri(pir, por, cor, colorSide); B.tri(pir, cor, cir, colorSide);
        // 两侧壁（有厚度 → 斜视角也不是一张纸，且不会与地块共面 z-fighting）
        var sL = P(prev, wI, bot), sR = Q(prev, wI, bot);
        var eL = P(cur,  wI, bot), eR = Q(cur,  wI, bot);
        B.tri(pil, sL, eL, colorSide, [-n2x, 0, -n2z]);
        B.tri(pil, eL, cil, colorSide, [-n2x, 0, -n2z]);
        B.tri(pir, eR, sR, colorSide, [n2x, 0, n2z]);
        B.tri(pir, cir, eR, colorSide, [n2x, 0, n2z]);
      }
      prev = cur;
    }
  }

  // 地形：连续六边形地块 + 多峰山 + 成片林 + 田垄 + 水光 + 贴地驿道 + 接触阴影
  function buildTerrain(sites) {
    if (!S || S.built) return; S.built = true; S.sites = sites;
    var B = new Batch(), SH = new Batch();
    var R = 34, stepX = Math.sqrt(3) * R, stepZ = 1.5 * R, HEXW = 660, HEXD = 560;

    for (var row = -7; row <= 7; row++) {
      for (var col = -7; col <= 7; col++) {
        var hx = col * stepX + ((row & 1) ? stepX / 2 : 0);
        var hz = row * stepZ;
        if (Math.abs(hx) > HEXW / 2 || Math.abs(hz) > HEXD / 2) continue;
        var bio = biomeAt(hx, hz, sites);
        var base = BIOME[bio] || BIOME.grass;
        var y = elevAt(hx + CX, hz + CY, sites);   // 已含山地抬升，全场景统一高度口径
        var top = y + (bio === 'water' ? -1.4 : 0);
        var jitter = 0.95 + seeded(hx * .13 + hz * .07) * .09;

        // 林地用低频噪声成带（连片林块），逐格随机会变成棋盘
        var forest = (bio === 'grass') && (Math.sin(hx * .021) + Math.cos(hz * .024)) > .12;
        // 每个地块都是「从台座底面长上来的六棱柱」：高度差自然形成台阶侧壁（低矮土坡），
        // ⚠️ 不再每格摆锥体（俯视会退化成满屏同心五边形，比补丁还廉价）。
        var BOTTOM = -10, topFace = top + 1.7;
        B.add(U.hex, tint(base, jitter * (bio === 'mountain' ? .82 : 1)), hx,
              (topFace + BOTTOM) / 2, hz, 0, R - .9, topFace - BOTTOM, R - .9);
        B.add(U.hex, tint(base, jitter * (forest ? .84 : 1.06)), hx, topFace + .08, hz, 0,
              R - 2.7, .5, R - 2.7);
        S.hexCount++;

        if (bio === 'grass') {
          var nt = forest ? 4 : (seeded(hx * .31 + hz * .17) > .78 ? 1 : 0);
          for (var t = 0; t < nt; t++) {
            var ta = seeded(t * 5.1 + hx * .2) * Math.PI * 2, tr = 3 + seeded(t * 2.3 + hz * .2) * 14;
            addTree(B, hx + Math.cos(ta) * tr, hz + Math.sin(ta) * tr, topFace + .3, .78, (t & 1) === 0);
          }
        } else if (bio === 'plains' && seeded(hx * .19 + hz * .23) > .58) {
          // 田垄：平行细条，给平原加可读的产出暗示
          for (var k = 0; k < 3; k++) {
            B.add(U.box, C.fieldDk, hx - 8 + k * 7, topFace + .45, hz, .22, 2.4, .5, 25);
          }
          B.add(U.box, C.field, hx, topFace + .35, hz, .22, 25, .35, 2.0);
        } else if (bio === 'water') {
          // 水面与盐岸都用六边形，跟地块语言保持一致（不再叠蓝色圆盘 + 白圆环）
          B.add(U.hex, C.salt, hx, topFace + .26, hz, 0, R * .84, .22, R * .84);
          B.add(U.hex, tint(BIOME.water, 1.14), hx, topFace + .42, hz, 0, R * .66, .3, R * .66);
        } else if (bio === 'mountain' && seeded(hx * .43 + hz * .37) > .58) {
          // 山地肌理：少量浅色多面碎石。⚠️ 深色锥体俯视会变成「满地五边形洞」，已撤；
          // 立体感由抬升地块的台阶侧壁承担，这里只补材质细节。
          for (var rk = 0; rk < 2; rk++) {
            var rka = seeded(rk * 6.1 + hx) * Math.PI * 2, rkr = 6 + seeded(rk * 2.7 + hz) * 13;
            var rs = 2.2 + seeded(rk + hx * .3) * 1.8;
            B.add(U.ico, tint(base, 1.14 + rk * .08), hx + Math.cos(rka) * rkr,
                  topFace + .55, hz + Math.sin(rka) * rkr, seeded(rk) * 6.28, rs, rs * .7, rs);
          }
        }
      }
    }

    // 山间碎岩：只留极少量小石点缀（丘陵已长在地块上，不能再撒一圈锥体把山地打散成补丁）
    sites.forEach(function (s) {
      var m = META[s.id]; if (!m || m.biome !== 'mountain') return;
      for (var q = 0; q < 3; q++) {
        var qa = seeded(q * 4.3 + s.x) * Math.PI * 2, qr = 52 + seeded(q * 2.1 + s.y) * 26;
        var rx = wx(s.x) + Math.cos(qa) * qr, rz = wz(s.y) + Math.sin(qa) * qr;
        B.add(U.ico, tint(BIOME.mountain, .78), rx,
              elevAt(rx + CX, rz + CY, sites) + 4.2, rz, 0, 2.6, 1.8, 2.2);
      }
    });

    // 驿道：双层（深色路基 + 浅色路面），去重后贴地铺设
    var seen = {};
    sites.forEach(function (s) {
      (s.adj || []).forEach(function (t) {
        var key = [s.id, t].sort().join('|'); if (seen[key]) return; seen[key] = 1;
        var A = sites.filter(function (z) { return z.id === t; })[0]; if (!A) return;
        // 单层有厚度的路面板：高度统一走 hexFaceY（与地块同一口径），不再叠两层薄片
        roadRibbon(B, s, A, sites, 3.6, C.road, C.roadDk);
      });
    });

    // 接触阴影：让城市「落地」，而非浮在地块上
    sites.forEach(function (s) {
      var d = CITYDEF[META[s.id] ? META[s.id].kind : 'village'], P = d.plinth * d.s;
      SH.add(U.circle, '#2b2418', wx(s.x), elevAt(s.x, s.y, sites) + 2.2, wz(s.y), 0, P * 1.35, 1, P * 1.35);
    });

    S.scene.add(B.mesh(MAT_SOLID));
    S.scene.add(SH.mesh(MAT_GHOST));
    S.terrainParts = B.parts;
    S.batches += 2;
  }

  // —— 城市微缩建筑群：每类据点各自的轮廓语言，全部塞进同一批次 ——
  function buildCity(B, HL, s) {
    var m = META[s.id] || { biome: 'grass', kind: 'village' };
    var d = CITYDEF[m.kind] || CITYDEF.village, sc = d.s, P = d.plinth * sc;
    var bx = wx(s.x), bz = wz(s.y), by = elevAt(s.x, s.y, S.sites);
    var GY = 3.6;   // 台基顶面

    function put(geo, col, x, y, z, ry, sx, sy, sz) {
      B.add(geo, col, bx + x, by + y, bz + z, ry || 0, sx, sy, sz);
    }

    // 三层台基：浅石座 → 浅台 → 亮顶面（避免深棕圆饼压在浅色地块上像披萨）
    put(U.cyl12, C.stone,     0, 1.2, 0, 0, P + 2.4, 2.4, P + 2.4);
    put(U.cyl12, C.plinthTop, 0, 2.7, 0, 0, P,       1.2, P);
    put(U.cyl12, C.wallWarm,  0, 3.35,0, 0, P - 1.8, .35, P - 1.8);
    // 台基一圈砖缝（细密暗点，打碎大白面）
    for (var i = 0; i < 18; i++) {
      var a = i / 18 * Math.PI * 2;
      put(U.box, C.stoneDk, Math.cos(a) * (P + 1.4), 1.3, Math.sin(a) * (P + 1.4), -a, 1.0, 1.9, 1.5);
    }

    // 双坡瓦房：台基 / 墙身 / 檐口 / 屋顶 / 屋脊 / 门 / 双窗
    function house(hx, hz, w, dp, wh, rh, rc, ry) {
      put(U.box,   C.stoneDk,  hx, GY + .35, hz, ry, w + 1.8, .7, dp + 1.8);
      put(U.box,   C.wall,     hx, GY + .7 + wh / 2, hz, ry, w, wh, dp);
      put(U.box,   C.timber,   hx, GY + .7 + wh, hz, ry, w + 2.2, .55, dp + 2.2);
      put(U.gable, rc,         hx, GY + .95 + wh, hz, ry, w + 2.8, rh, dp + 2.8);
      put(U.box,   C.timberDk, hx, GY + .95 + wh + rh, hz, ry, .5, .5, dp + 3.0);
      var dp1 = rp(0, dp / 2 + .08, ry), dw1 = rp(-w * .3, dp / 2 + .08, ry), dw2 = rp(w * .3, dp / 2 + .08, ry);
      put(U.box, C.door, hx + dp1[0], GY + wh * .36, hz + dp1[1], ry, w * .24, wh * .58, .28);
      put(U.box, C.win,  hx + dw1[0], GY + wh * .66, hz + dw1[1], ry, w * .16, wh * .22, .24);
      put(U.box, C.win,  hx + dw2[0], GY + wh * .66, hz + dw2[1], ry, w * .16, wh * .22, .24);
    }

    // 分段城墙：墙段 + 壁柱 + 垛口 + 城门楼
    function walls(R, segs, h, col, gate) {
      var segLen = 2 * R * Math.tan(Math.PI / segs) + 1.2;
      for (var k = 0; k < segs; k++) {
        var a = (k + .5) / segs * Math.PI * 2, ry = -a - Math.PI / 2;
        var cx = Math.cos(a) * R, cz = Math.sin(a) * R;
        if (k === gate) {
          put(U.box, col, cx, GY + h / 2, cz, ry, segLen, h, 3.4);
          put(U.box, C.door, cx, GY + h * .3, cz, ry, segLen * .44, h * .6, 3.7);
          put(U.box, C.timberDk, cx, GY + h + .3, cz, ry, segLen * 1.12, .6, 5.0);
          put(U.gable, C.roofB, cx, GY + h + .6, cz, ry, segLen * 1.25, h * .62, 5.8);
        } else {
          put(U.box, col, cx, GY + h / 2, cz, ry, segLen, h, 2.8);
          for (var q = -1; q <= 1; q++) {
            var off = rp(q * segLen * .29, 0, ry);
            put(U.box, C.stoneDk, cx + off[0], GY + h + .85, cz + off[1], ry, 1.6, 1.7, 2.9);
          }
        }
        var a2 = k / segs * Math.PI * 2;
        put(U.box, C.stoneDk, Math.cos(a2) * R, GY + h / 2 + .7, Math.sin(a2) * R,
            -a2 - Math.PI / 2, 3.6, h + 1.4, 3.6);
      }
    }

    // 角楼 / 箭塔：石身 + 四坡攒尖 + 宝顶
    function tower(px, pz, rad, h, rc) {
      put(U.cyl8, C.stoneDk, px, GY + h / 2, pz, 0, rad + .7, h, rad + .7);
      put(U.cyl8, C.wallWarm, px, GY + h / 2, pz, 0, rad, h, rad);
      put(U.box, C.timberDk, px, GY + h - .4, pz, 0, rad * 2.6, .6, rad * 2.6);
      put(U.cone4, rc, px, GY + h + 2.1, pz, 0, rad * 1.02, 4.2, rad * 1.02);
      put(U.ball, C.gold, px, GY + h + 4.5, pz, 0, .8, .8, .8);
    }

    // 重檐楼阁（旧都中心）
    function pagoda(px, pz, levels) {
      var y = GY, w0 = 13 * sc;
      for (var i = 0; i < levels; i++) {
        var w = w0 * (1 - i * .22);
        put(U.box, C.stoneDk, px, y + .4, pz, 0, w + 2.4, .8, w + 2.4);
        put(U.box, C.wallWarm, px, y + 3.5, pz, 0, w, 6.2, w);
        for (var c = -1; c <= 1; c += 2) for (var e = -1; e <= 1; e += 2) {
          put(U.cyl6, C.timber, px + c * w * .43, y + 3.5, pz + e * w * .43, 0, .55, 6.2, .55);
        }
        put(U.box, C.door, px, y + 2.4, pz + w / 2 + .1, 0, w * .24, 3.4, .3);
        put(U.box, C.timberDk, px, y + 6.9, pz, 0, w + 3.6, .7, w + 3.6);
        put(U.cone4, i === levels - 1 ? C.roofC : C.roofB, px, y + 7.25, pz, 0, w * .76, 4.4, w * .76);
        y += 9.4 * sc;
      }
      put(U.ball, C.gold, px, y + 1.4, pz, 0, 1.2, 1.2, 1.2);
      put(U.cone5, C.gold, px, y + 2.9, pz, 0, .7, 2.6, .7);
    }

    // 实心箭楼（关城中心，两层）
    function keep(px, pz) {
      var w = 9 * sc;
      put(U.box, C.stoneDk, px, GY + .5, pz, 0, w + 2, 1.0, w + 2);
      put(U.box, C.wall, px, GY + 5.5, pz, 0, w, 9, w);
      put(U.box, C.win, px, GY + 7.0, pz + w / 2 + .1, 0, 1.8, 2.0, .3);
      put(U.box, C.timberDk, px, GY + 10.2, pz, 0, w + 3.0, .7, w + 3.0);
      put(U.box, C.wallWarm, px, GY + 13.4, pz, 0, w * .74, 5.6, w * .74);
      put(U.cone4, C.roofA, px, GY + 16.4, pz, 0, w * .58, 5.0, w * .58);
      put(U.ball, C.gold, px, GY + 19.2, pz, 0, .8, .8, .8);
    }

    // 市楼 / 钟楼
    function bellTower(px, pz) {
      var w = 7 * sc;
      put(U.box, C.stoneDk, px, GY + .5, pz, 0, w + 1.8, 1.0, w + 1.8);
      for (var c = -1; c <= 1; c += 2) for (var e = -1; e <= 1; e += 2) {
        put(U.cyl6, C.timber, px + c * w * .42, GY + 4.5, pz + e * w * .42, 0, .6, 8, .6);
      }
      put(U.box, C.wallWarm, px, GY + 9.2, pz, 0, w, 2.6, w);
      put(U.cone4, C.roofC, px, GY + 10.6, pz, 0, w * .78, 4.4, w * .78);
      put(U.ball, C.gold, px, GY + 13.0, pz, 0, .9, .9, .9);
    }

    // 灯塔（商港）
    function lighthouse(px, pz) {
      var y = GY;
      for (var i = 0; i < 3; i++) {
        var r = (4.2 - i * .8) * sc, h = (5 - i * .5) * sc;
        put(U.cyl12, i % 2 ? C.wall : C.wallWarm, px, y + h / 2, pz, 0, r, h, r);
        put(U.box, C.stoneDk, px, y + h, pz, 0, r * 2.2, .5, r * 2.2);
        y += h + .5;
      }
      put(U.cyl8, C.lantern, px, y + 1.6, pz, 0, 2.9 * sc, 3.2 * sc, 2.9 * sc);
      put(U.cone5, C.roofA, px, y + 4.6, pz, 0, 3.6 * sc, 3.0 * sc, 3.6 * sc);
    }

    // 码头栈桥 + 系泊桩 + 小船
    function dock(px, pz) {
      put(U.box, C.timber, px, GY + 1.0, pz, 0, 9 * sc, 1.2, 26 * sc);
      for (var i = 0; i < 6; i++) {
        put(U.box, C.timberDk, px, GY + 1.7, pz - 12 * sc + i * 4.6 * sc, 0, 9.6 * sc, .3, .5);
        var o = (i % 2) ? 4 * sc : -4 * sc;
        put(U.cyl6, C.timberDk, px + o, GY - 1.2, pz - 12 * sc + i * 4.6 * sc, 0, .7, 5, .7);
      }
      // 小船：船身 + 桅 + 帆
      var sx = px + 13 * sc, sz = pz + 5 * sc;
      put(U.box, C.timber, sx, GY + .8, sz, .3, 10 * sc, 1.8, 3.4 * sc);
      put(U.cyl6, C.timberDk, sx, GY + 5.2, sz, 0, .45, 9 * sc, .45);
      put(U.flag, C.wallWarm, sx + 2.6 * sc, GY + 6.0, sz, 0, 5.2 * sc, 6.0 * sc, 1);
    }

    // 谷仓（村落）
    function barn(px, pz) {
      var r = 5 * sc;
      put(U.cyl8, C.wall, px, GY + 3.2, pz, 0, r, 6.4, r);
      put(U.cone7, C.thatch, px, GY + 8.0, pz, 0, r * 1.35, 4.2, r * 1.35);
      put(U.box, C.door, px, GY + 2.2, pz + r + .1, 0, 2.4, 3.6, .3);
      put(U.ball, C.gold, px, GY + 10.4, pz, 0, .7, .7, .7);
    }

    // 水井 / 灯笼 / 货箱 / 石阶：小细节件，密度靠数量
    function well(px, pz) {
      put(U.cyl8, C.stoneDk, px, GY + 1.0, pz, 0, 2.2, 2.0, 2.2);
      put(U.cyl8, C.win, px, GY + 2.05, pz, 0, 1.5, .3, 1.5);
      put(U.cyl6, C.timber, px - 2.1, GY + 2.8, pz, 0, .35, 3.6, .35);
      put(U.cyl6, C.timber, px + 2.1, GY + 2.8, pz, 0, .35, 3.6, .35);
      put(U.gable, C.roofD, px, GY + 4.4, pz, 0, 5.4, 2.0, 4.4);
    }
    function lantern(px, pz) {
      put(U.cyl6, C.timberDk, px, GY + 1.7, pz, 0, .3, 3.4, .3);
      put(U.ball, C.lantern, px, GY + 3.8, pz, 0, .95, 1.1, .95);
      put(U.cone5, C.timberDk, px, GY + 4.7, pz, 0, 1.1, .8, 1.1);
    }
    function cargo(px, pz) {
      for (var i = 0; i < 3; i++) {
        put(U.box, i % 2 ? C.timber : C.stoneDk, px + i * 1.8, GY + .9 + (i === 2 ? 1.8 : 0),
            pz + (i === 2 ? .8 : 0), .3, 1.8, 1.8, 1.8);
      }
    }
    function steps(px, pz) {
      for (var i = 0; i < 3; i++) put(U.box, C.stone, px, GY + .25 + i * .3, pz + i * 1.1, 0, 5.4, .3, 1.2);
    }
    function fence(px, pz, len) {
      for (var i = 0; i < len; i++) put(U.box, C.timberDk, px + i * 2.6, GY + 1.0, pz, 0, .45, 2.0, .45);
      put(U.box, C.timber, px + (len - 1) * 1.3, GY + 1.3, pz, 0, (len - 1) * 2.6, .3, .3);
    }

    // 势力旗：细杆 + 矛尖 + 波浪旗布 + 白色纹章
    function banner(px, pz, color, h) {
      put(U.cyl6, C.timberDk, px, GY + h / 2, pz, 0, .42, h, .42);
      put(U.cone5, C.gold, px, GY + h + 1.3, pz, 0, .9, 2.4, .9);
      put(U.flag, color, px + 4.8 * sc, GY + h - 3.4, pz, 0, 9.6 * sc, 5.6 * sc, 1);
      put(U.ico, '#f5f0df', px + 4.8 * sc, GY + h - 3.4, pz + .5, 0, 1.15 * sc, 1.15 * sc, .3 * sc);
    }

    // —— 按类型装配 ——
    var wr = P * .88, wh = (m.kind === 'fort' ? 9.5 : m.kind === 'capital' ? 8.2 : 5.2) * sc;
    if (d.walls) {
      walls(wr, m.kind === 'capital' ? 10 : 8, wh, m.kind === 'fort' ? C.stoneDk : C.stone, 0);
      var corners = [[.7,.7],[-.7,.7],[.7,-.7],[-.7,-.7]];
      for (var c2 = 0; c2 < 4; c2++) {
        tower(wr * corners[c2][0], wr * corners[c2][1], 3.0 * sc, wh + 2 * sc,
              c2 % 2 ? C.roofB : C.roofA);
      }
    }

    // 街屋：左右交错、按距中心分前后排，尺寸/屋顶色各异
    for (var i2 = 0; i2 < d.houses; i2++) {
      var aa = seeded(i2 * 7.3 + s.x * .3) * Math.PI * 2;
      var rr2 = (P - 8) * (.36 + .64 * Math.sqrt(seeded(i2 * 3.1 + s.y * .2)));
      var hx2 = Math.cos(aa) * rr2, hz2 = Math.sin(aa) * rr2;
      var w2 = (5.5 + seeded(i2 * 2.9) * 3.6) * sc, dp2 = w2 * (.78 + seeded(i2 * 4.1) * .4);
      house(hx2, hz2, w2, dp2, (4.5 + seeded(i2 * 5.9) * 3) * sc,
            (3.8 + seeded(i2 * 2.2) * 2.2) * sc, ROOFSET[i2 % ROOFSET.length],
            (i2 % 3 === 0) ? Math.PI / 2 : 0);
    }

    if (m.kind === 'capital') {
      pagoda(0, 0, 3);
      // 内城矮环墙（连续、不加垛口方块，避免退化成一地白牌）
      for (var q1 = 0; q1 < 12; q1++) {
        var a3 = (q1 + .5) / 12 * Math.PI * 2, R3 = P * .52;
        put(U.box, C.stone, Math.cos(a3) * R3, GY + 2.2, Math.sin(a3) * R3,
            -a3 - Math.PI / 2, 2 * R3 * Math.tan(Math.PI / 12) + .6, 4.4, 1.5);
      }
      well(-P * .62, P * .5); cargo(P * .6, -P * .55); steps(0, P * .72);
      lantern(-P * .55, -P * .5); lantern(P * .55, P * .5);
      addTree(B, bx + P * .68, bz + P * .66, by + GY, .66, true);
      addTree(B, bx - P * .7, bz + P * .2, by + GY, .6, false);
    } else if (m.kind === 'fort') {
      keep(0, 0);
      // 烽火台 + 火盆
      put(U.cyl8, C.stoneDk, -P * .62, GY + 4.5, P * .5, 0, 3.2 * sc, 9 * sc, 3.2 * sc);
      put(U.cyl8, C.tile, -P * .62, GY + 9.4, P * .5, 0, 3.8 * sc, 1.2 * sc, 3.8 * sc);
      fence(P * .35, P * .72, 5); cargo(-P * .6, -P * .55);
    } else if (m.kind === 'town') {
      bellTower(0, 0);
      // 市棚：四柱 + 条纹顶
      put(U.box, C.timber, P * .55, GY + 4.2, P * .45, 0, 10 * sc, .5, 7 * sc);
      for (var st = 0; st < 4; st++) {
        put(U.cyl6, C.timberDk, P * .55 + (st % 2 ? 4.5 : -4.5) * sc, GY + 2.1,
            P * .45 + (st < 2 ? 3 : -3) * sc, 0, .4, 4.2, .4);
      }
      for (var st2 = 0; st2 < 5; st2++)
        put(U.box, st2 % 2 ? C.roofA : C.wallWarm, P * .55 - 4 * sc + st2 * 2 * sc,
            GY + 4.6, P * .45, 0, 1.7, .3, 7.4 * sc);
      well(-P * .58, -P * .45); cargo(P * .5, -P * .6); steps(0, P * .7);
    } else if (m.kind === 'harbor') {
      lighthouse(-P * .35, -P * .25);
      dock(P * .55, P * .4);
      cargo(-P * .6, P * .55); steps(0, -P * .72);
      lantern(P * .2, -P * .6);
    } else {
      barn(-P * .25, -P * .15);
      well(P * .5, P * .4); fence(-P * .65, P * .55, 4);
      // 田垄（村落外缘）
      for (var f2 = 0; f2 < 4; f2++)
        put(U.box, C.fieldDk, P * .15 + f2 * 2.4, GY + .35, P * .72, 0, 1.0, .4, 8 * sc);
      addTree(B, bx + P * .72, bz - P * .5, by + GY, .6, true);
    }

    if (s.owner) banner(-P * .78, -P * .78, new THREE.Color(FCOLOR[s.owner]), 22 * sc);

    // 秘境紫环 / 势力色环（半透明批次）
    if (s.secret) HL.add(U.ring, '#b07bd8', bx, by + 2.2, bz, 0, P + 4.5, 1, P + 4.5);
    if (s.owner)  HL.add(U.ring, new THREE.Color(FCOLOR[s.owner]), bx, by + 2.35, bz, 0, P + 7, 1, P + 7);
  }

  function render(sites) {
    if (!S || !S.ready) return;
    S.sites = sites;
    while (S.cityLayer.children.length) S.cityLayer.remove(S.cityLayer.children[0]);
    while (S.pickLayer.children.length) S.pickLayer.remove(S.pickLayer.children[0]);
    S.labels.innerHTML = ''; S.marks = [];
    S.hovered = null; S.pinned = null; S.info.style.display = 'none'; S.tip.style.display = 'none';

    var B = new Batch(), HL = new Batch();
    sites.forEach(function (s) { buildCity(B, HL, s); });
    S.cityLayer.add(B.mesh(MAT_SOLID));
    S.cityLayer.add(HL.mesh(MAT_HALO));

    sites.forEach(function (s) {
      var d = CITYDEF[META[s.id] ? META[s.id].kind : 'village'], P = d.plinth * d.s;
      var pick = new THREE.Mesh(U.box, MAT_PICK);
      pick.scale.set(P * 2.3, 52 * d.s, P * 2.3);
      pick.position.set(wx(s.x), elevAt(s.x, s.y, sites) + 20 * d.s, wz(s.y));
      pick.userData.site = s; S.pickLayer.add(pick);

      // 据点图标：仅势力色圆点（默认无文字，克制）；拉近时挂资源徽标
      var col = s.owner ? FCOLOR[s.owner] : '#8d8577';
      var div = document.createElement('div'); div.className = 'mk';
      var badges = '', out = s.out || s.output || {};
      Object.keys(out).forEach(function (k) {
        if (!RES[k]) return;
        badges += '<span class="b" style="background:' + RES[k].c + '" title="' +
                  (RLABEL[k] || k) + '+' + out[k] + '">' + RES[k].ch + '</span>';
      });
      div.innerHTML = '<div class="pin" style="background:' + col + '"></div>' +
                      (badges ? '<div class="badges">' + badges + '</div>' : '');
      S.labels.appendChild(div); S.marks.push(div);
    });
    S.parts = B.parts;
    S.batches = 4;
  }

  // 悬停浮层（默认隐藏，仅悬停/选中浮现）
  function showTip(s) {
    var col = s.owner ? FCOLOR[s.owner] : '#888';
    var own = s.owner ? '<span class="own" style="background:' + col + '">' + FNAME[s.owner] + '</span>' : '';
    S.tip.innerHTML = '<span class="nm">' + s.name + (s.secret ? '（秘境）' : '') + '</span>' +
                      '<span class="df">　防 ' + s.defense + '</span>' + own;
    S.tip.style.display = 'block';
  }
  // 详情面板（点击锁定）
  function showInfo(s) {
    document.getElementById('m3d-name').textContent = s.name + (s.secret ? '（秘境）' : '');
    var out = s.out || s.output || {};
    var res = Object.keys(out).map(function (k) {
      if (!RES[k]) return '';
      return '<span class="b" style="background:' + RES[k].c + '" title="' + (RLABEL[k] || k) +
             '">' + RES[k].ch + out[k] + '</span>';
    }).join('');
    var col = s.owner ? FCOLOR[s.owner] : '#888';
    var own = s.owner ? '<span class="tag" style="background:' + col + '">' + FNAME[s.owner] + '</span>'
                      : '<span class="tag" style="background:#888">无主</span>';
    document.getElementById('m3d-body').innerHTML =
      '<div class="row">占据：' + own + '</div>' +
      '<div class="row">防御：' + s.defense + '</div>' +
      (res ? '<div class="row res">' + res + '</div>' : '') +
      '<div class="row" style="color:#aab">' + (s.role || '') + '</div>';
    S.info.style.display = 'block';
  }

  window.Map3D = {
    mount: function (container, sites) {
      if (S && S.ready) return;
      mount(container, sites);
    },
    render: function (sites) {
      if (!sites || !sites.length) return;
      if (!S || !S.ready) return;
      if (!S.built) buildTerrain(sites);
      render(sites);
    },
    // 切回 3D（或从隐藏态重新显示）时刷新画布尺寸
    resize: function () {
      if (!S || !S.container) return;
      var W = S.container.clientWidth, H = S.container.clientHeight;
      if (!W || !H) return;
      S.W = W; S.H = H;
      S.camera.aspect = W / H; S.camera.updateProjectionMatrix();
      S.renderer.setSize(W, H);
    },
    isReady: function () { return !!(S && S.ready); },
    // 只读相机状态：自动化验证用（spin 为累计水平旋转弧度，>2π 即证明能绕满 360°）
    getCam: function () {
      return S && S.cam ? { azimuth: S.cam.azimuth, polar: S.cam.polar, radius: S.cam.radius, spin: S.spin } : null;
    },
    // 只读建模统计：从真实渲染结果反查部件密度（护栏之外的一层运行时证据）
    stats: function () {
      if (!S) return null;
      return { hexes: S.hexCount, terrainParts: S.terrainParts || 0, cityParts: S.parts,
               cities: S.sites.length, batches: S.batches,
               triangles: S.cityLayer && S.cityLayer.children[0]
                 ? S.cityLayer.children[0].geometry.attributes.position.count / 3 : 0 };
    }
  };
})();
