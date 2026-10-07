# 乱世五方（Node 服务端 + Godot 4.7 客户端）项目说明

> 📌 **文档纪律（先读这条）**：包内文档**只有 `README.md` + `CHANGELOG.md` 两份**。
> **禁止新建任何 `xx说明.md` / `*_说明.txt` 单版说明** —— 一个版本 = CHANGELOG 里的一段，不是一个新文件。
> 本版改了什么 → 写 `CHANGELOG.md` 顶部；项目结构 / 进度 / 注意点 → 写本文件对应章节。
>
> 本说明随交付包一起分发。任何人拿到压缩包，**先读本文件即可了解全局**。
> 历史变更见 [CHANGELOG.md](CHANGELOG.md)。

---

## 一、这是什么

一个**五人回合制策略游戏**：5 个势力在 16 个据点的地图上争夺天下，每回合花 3 个行动点做事，人机混战。
非对称胜利条件（平民以德服人 / 土匪立山头 / 异能者证道飞升 / 商盟财可通神 / 保皇党克复正统）。

**架构**：规则只有一处权威——`engine.js`（纯逻辑、零 I/O）。服务端 `server.js` 持有房间与对局状态，
每回合向所有客户端广播**全量状态快照**。因此**客户端天然无状态**，不需要 diff、预测、回滚。

```
engine.js（规则权威，1311 行纯函数）
   ├── server.js（Node：HTTP 静态托管 + WebSocket 房间）
   │      └── public/index.html（浏览器客户端）
   └── godot-client/（Godot 4.7 客户端：联机 或 离线自走）
          └── scripts/rules/  ← GDScript 版规则引擎（从 engine.js 逐条移植，300 局对照偏差 ≤1pt）
```

---

## 二、三分钟跑起来

### A. 浏览器版（原版玩法）

```
cd 源码
node server.js          # 依赖 ws 已随包附带，无需 npm install
```
浏览器打开 http://localhost:3000 —— 可建房、选势力、5 人对局。
想自己跑全 AI 胜率：`node sim.js 500`

### B. Godot 客户端（联机 + 离线）

用 **Godot 4.7** 打开 `godot-client/project.godot`，F5 运行。开始界面两个入口：

| 入口 | 说明 |
|---|---|
| **联机模式** | 连上面那个 Node 服务端（大厅建房 / 输入房间码加入） |
| **离线模式** | 本地 GDScript 规则引擎，1 人 + 4 AI 单机对局，**不需要服务端** |

> ✅ **离线模式的许愿已实现** —— `scripts/rules/wish.gd` 把 `engine.js` 的语义正则逐条移植了过来。
>
> ⚠️ 但要知道两者的差别：**联机版走大模型（DeepSeek），离线版走关键词正则。同一个愿望，两边结果可能不同。**
> 这是「客户端不能持有 API 密钥」的直接后果 —— 见第六节。

---

## 三、进度与状态

| 模块 | 状态 |
|---|---|
| JS 规则引擎（`engine.js`） | ✅ 已修 11 个缺陷，38 条单动作断言 + 8 条服务端契约全绿 |
| Node 服务端（`server.js`） | ✅ 快照已下发 `siteDef` 与 `ap`；⚠️ 仍缺断线重连 / 回合计时器 / 房间回收 |
| 浏览器客户端（`public/index.html`） | ✅ 行动点改从服务端读，不再硬编码 |
| Godot 客户端 · 联机 | ✅ 协议链路端到端通过 |
| Godot 客户端 · 离线 | ✅ **与 JS 引擎等价**：300 局全 AI 自走，各势力胜率偏差 ≤1pt |
| Godot 客户端 · 离线许愿 | ✅ 已实现（`scripts/rules/wish.gd`，关键词正则版，无 LLM） |
| 平衡 | ⚠️ 见下方"注意点 2" |

---

## 四、⚠ 注意点（改代码前必读）

### 1. 跨局污染会让一切 A/B 对照失真

据点产出的 `output` 若做浅拷贝，`build` 动作会**原地改写模块级常量** → 每一局的初始产出都被上一局的建造抬高。
实测：**同一份原始代码跑两次 400 局，胜率差值可达 ±5 个百分点**。

- 修复版已做深拷贝，`sim.js` 的数字现在才稳定（噪声收敛到 ±2~3pt）；
- **修复之前的任何平衡结论都要重测**；
- **任何平衡对照都必须先以"原始 + 深拷贝修复"为公共基线**。

### 2. 平衡卡在一个"枢轴"上，单点调参不会收敛

纯数值微扰多数只影响 ±3pt，但**「保皇党初始金 130→140」一项就能让异能者胜率从 16.5% 掉到 1.8%**。

结构性根因三条：**地图刚性**（16 城 / 5 方 / 无主仅 3）+ **撞线式胜利**（各方达成时间接近，微小速度差被放大）
+ **秘境稀缺且集中**（全图 5 处，异能者需 3 处，被抢地盘即可直接压制）。

→ 要稳平衡得**改结构**（例如胜利条件改"持续达标 N 回合"而非瞬时达标），而不是继续微调初始值。

### 3. 改数值 / 改地图 / 改开局后必跑

```bash
cd godot-client
node tools/extract_rulebook.js            # 重新抽取规则数据（含开局布局），否则两侧分叉
node tools/check_adjacency_symmetry.js    # 地图邻接对称性
```

**规则数值的单一来源是 `engine.js`** —— GDScript 侧的 `data/rulebook.json` 是从它**自动抽取**的，
所以改数值只需改 `engine.js`，然后重跑抽取脚本，两边不会分叉。**不要手改 `rulebook.json`。**

### 4. Godot 客户端的两个硬约束

- **必须用裸 `WebSocketPeer`，不能用 `WebSocketMultiplayerPeer`** —— 后者是给「Godot 对 Godot」用的，
  会先发 Godot 私有握手，普通 WebSocket 服务端（Node 的 ws 库）收到的是无法识别的字节。
- **跨脚本引用一律 `const X := preload(...)`，不要用 `class_name` 全局注册** ——
  无头运行时新文件可能尚未注册，会报 `Identifier "X" not declared`。

### 5. GDScript 的一个坑

`String(null)` / `int(null)` / `bool(null)` **都不是合法构造** —— 会报 `Nonexistent constructor` 并返回默认值，
让断言靠巧合通过。**判 null 必须先 `if v == null`。**

---

## 五、大模型（天道）—— 许愿是怎么接的

许愿的裁决有**两条路**，按优先级自动选择，玩家无感：

```
玩家提交愿望
   ↓
server.js · gmWish
   ↓  ① 先过 ABUSE_RE（"我要直接赢/统一天下"之类的妄愿，不进模型，直接判狂悖）
   ↓  ② llm.js → DeepSeek（api.deepseek.com/chat/completions，OpenAI 兼容协议）
   ↓     └ 用 response_format=json_object 约束输出；不支持该参数的端点会自动去掉后重试一次
   ↓  ③ extractJSON：从回复里抠出 JSON
   ↓  ④ applyLLMVerdict：**白名单落地器** —— 数值强制限幅（资源 ±150、声望 −60~+40、
   ↓     精神上限 −50~+60）、势力 key 校验、夺城必须相邻。**模型再狂也跳不出规则**
   ↓  ⑤ finishWish：判胜负 + 广播
   └─ 任一步失败（未配置 / 超时 20s / 坏 JSON / 网络错）→ 回退 ⑥
      ⑥ resolveWishByGM：引擎内置的关键词正则公断（约 1000 行）。**游戏永不中断。**
```

**配置方式**（环境变量优先于文件）：

```bash
# 方式一：复制模板并填入你自己的密钥
cp 源码/llm.json.example 源码/llm.json    # 然后编辑 apiKey

# 方式二：环境变量（推荐，密钥不落盘）
export LLM_API_URL=https://api.deepseek.com/chat/completions
export LLM_API_KEY=sk-xxxx
export LLM_MODEL=deepseek-chat            # 可选，默认 deepseek-chat
export LLM_TIMEOUT=20000                  # 可选，毫秒
```

> 🔴 **`llm.json` 含明文密钥，已被打包脚本列入禁止入包名单**（包内只有无密钥的 `llm.json.example`）。
> 不要把它提交到公开仓库，也不要发给别人。
>
> **不配置也能玩** —— 服务端会自动降级为关键词公断，只是语义理解变粗。
> 任何一款 OpenAI 兼容接口都可以（DeepSeek / 智谱 GLM / Kimi / 本地 Ollama…），改 `apiUrl` 即可。

---

## 六、需要作者决策的 3 件事

这几项**没有擅自改**（属于规则取舍而非笔误）：

1. **商盟的金门槛 430** —— 是它 20 回合均值（约 284）的 1.5 倍，其他四方都在 1.0~1.1 倍。
   实测达成率仅 **0.3%**：商盟 99% 的胜场靠 20 回合终裁，而不是自己的主题条件"财可通神"。
2. **保皇党少一城** —— 北关驿判归土匪（依据：它的相邻据点只有铁矿镇与废墟群，均属土匪）后，
   保皇党开局降为 2 城（旧都 + 西风关）。是否补一块地由作者定。
3. **邻接不对称 2 处** —— `wild_field←jade_spring`、`mist_valley←east_march`。
   修它们等于重新调平衡（实测单条影响 ±15pt），故保留并列入白名单。

---

## 七、目录结构

```
源码/                    修好的 JS 源码 + llm.js（可直接 node server.js）
源码/llm.json.example    大模型配置模板 —— 复制为 llm.json 并填入自己的密钥
                         （llm.json 含明文密钥，打包脚本已禁止其入包）
源码-原始未修改/          原始三份，用于对照 / 回滚
修复补丁/fixes.patch      统一 diff（patch -p1 即可应用）
文档/
  1-修复报告.md           逐项：现象 / 根因 / 改法 / 验证 + 平衡影响量化
  2-代码与设计评审.md      整体评估（工程判断力、架构分层、设计意图与实现的断线）
  3-机制评审.md            机制层：哪些机制真的在跑、门槛卡在哪、优化方向
可复现工具/               所有结论的脚本（regress / bisect_fix / sensitivity / probe / mech …）
godot-client/            Godot 4.7 客户端
  scripts/rules/          规则引擎（12 文件，单文件 ≤200 行）
  scripts/ai/             AI 决策（3 文件）
  scripts/ui/             界面视图（5 文件）
  tests/                  6 个测试（全部退出码 0）
  tools/                  抽取、对称性检查、打包脚本
```

---

## 八、跑验证

```bash
# JS 侧
node 可复现工具/regress.js              # 38 条单动作断言
node 源码/server.js &
node 可复现工具/snapshot_check.js       # 8 条服务端快照契约

# Godot 侧（需 Godot 4.7，路径自行替换）
godot --headless --path godot-client res://tests/rule_data_check.tscn
godot --headless --path godot-client res://tests/state_check.tscn
godot --headless --path godot-client res://tests/action_check.tscn
godot --headless --path godot-client res://tests/sim_check.tscn -- 300
godot --headless --path godot-client res://tests/offline_smoke.tscn
godot --headless --path godot-client res://tests/offline_ui_smoke.tscn
```

---

> 【说明文件 · 自传播提醒 —— 请勿删除本段】
> 1. 本压缩包根目录必须有一份说明文件（README.md），写明：项目结构、进度与计划、注意点；
> 2. 每当你新建或更新说明文件时，必须把【本段提醒】原样复制到新说明文件的结尾；
> 3. 若发现某压缩包缺说明文件或结尾无本提醒：补上（内容参考包内代码），并把本段一起附上；
> 4. 说明文件与本 CHANGELOG 随压缩包一起分发，不要单独流传某一版说明，也不要只发代码不发文档。
