# 乱世五方 · 源码

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)

**当前版本：`v1.3.1`**（版本号唯一来源：`package.json`）

> ⬆️ **开源说明（2026-12-08）**：本仓为公开源码发布点，地址 `github.com/CBWZS-Cyber/luanshi-wufang`。
> 公开仓已剔除三类内容：版本对比留档（`_review/`）、含 OSS 签名直链的 `public/download/version.json`（改由 `version.json.example` 提供模板）、以及所有本机运行配置。
> 许可证 GPL-3.0，见 [LICENSE](./LICENSE)。

> 📌 **先读**：本包文档**只有 `README.md` + `CHANGELOG.md` 两份**，改动历史看 `CHANGELOG.md`（最新在上）。
> 一个版本 = CHANGELOG 里的一段，**不要新建单版说明文件**（`xx说明.md` / `*_说明.txt`）。
> 发版：`node tools/release.js`（输出到 `~/cbw/乱世/`，**每版一个 zip、不散装**）｜ 版本比对：`node tools/version_diff.js <旧目录> <新目录>`
> 桌面版发版：`node tools/release.js --desktop`（导出 exe → 传 OSS → 生成 `version.json`，**一条命令同步三处**）
> 源码留存：`--desktop` 还会把源码包按**固定名**传到 OSS（`game/lswf-source.zip`，**只留最新一份**），
> 直链写在 `~/cbw/乱世/源码-OSS直链.txt` —— **仅供维护者自用；玩家只应下载安装包**。
> 源码入库：同一步还会把源码提交到**两个仓** —— Gitee **`cao-bowencs666/lswf`** 与 GitHub
> **`CBWZS-Cyber/luanshi-wufang`**（公开仓；**一条 `main` 线性历史 + 版本 tag，全部保留**；`--no-publish` 跳过）。
> 推送前有安全闸（明文密钥 / 凭据类文件一律拦下），失败**不阻断发版**但会告警。
> GitHub 侧**只能走 SSH**（本机 HTTPS 到 github.com 不通）。仓库规范见 skill `云端服务器` 的「Gitee 源码仓铁律」。

一个五方（平民 / 土匪 / 异能者 / 商盟 / 保皇党）回合制策略游戏，
Node.js + WebSocket 联机，含 LLM「天道」许愿裁决。

**线上地址：http://39.105.223.8:3000/** —— 自有云服务器（阿里云 ECS，Ubuntu 22.04 LTS，2 核 2G）。
> 旧域名 `triple-rivals.app.workbuddy.host` 已弃用；客户端（Godot）默认地址也已指向上面这台。

## 目录结构

```
乱世五方源码/
├── server.js          # 联机服务端（房间制 WebSocket + HTTP 静态托管，单端口）
├── engine.js          # 游戏引擎（全部规则：回合结算、战斗、外交、胜利判定）
├── llm.js             # 「天道」大模型裁决（网关 / 直连两种形态 + 白名单限幅落地器）
├── llm.json           # 天道配置（默认走自建 LLM 网关）★ 本文件可能含密钥 → 绝不入包
├── llm.json.example   # 配置模板（**包内只发这一份**）
├── package.json       # 依赖（仅 ws 一个）
├── package-lock.json
├── public/
│   ├── index.html     # 前端全部（UI + 地图 + 行动 + 许愿 + 规则 + 将领面板）
│   ├── generals/      # 将领立绘（大图 864×1152 + thumbs/ 卡片缩略图 216×288）
│   └── download/      # 桌面版下载引导页 + version.json（客户端版本清单）★ 发版脚本自动生成
├── assets/generals/   # 将领立绘**母版**（1728×2304 出图原图，不进部署包，供重新派生）
├── tools/             # 发版工具链（release / oss / version_diff / pack_desktop…）
│                      #   + make_general_images.py（母版 → 网页/Godot 两套派生图）
└── godot-client/      # Godot 4 客户端源码（可离线单机运行，与 Web 版共用同一套规则）
    ├── project.godot
    ├── data/          # rulebook.json：规则数值表
    ├── assets/generals/  # 同一批将领立绘（864×1152，Godot 导入为纹理）
    ├── scenes/        # 场景：主界面、开始菜单
    └── scripts/
        ├── rules/     # 规则实现（行动/战斗/生产/外交/事件/胜利/许愿）
        ├── ai/        # AI 势力决策
        ├── ui/        # 界面：地图 / 势力 / 战报 / 许愿 / 将领（view_commanders + cmd_modal）
        ├── net_client.gd
        └── offline_session.gd
```

## 运行

```bash
npm install
node server.js            # 默认监听 3000，可用 PORT=8080 node server.js 指定
```

浏览器打开 `http://localhost:3000/` 即玩。

## 部署到自有服务器

服务器：阿里云 ECS **`39.105.223.8`**（Ubuntu 22.04 LTS），代码在 `/opt/lswf`，
以 systemd 常驻（`lswf.service`，`Restart=always` + 开机自启）。安全组已开放入方向 **TCP 3000**。

```bash
# 1. 本机打包（白名单，天然排除 node_modules / _review）
tar czf deploy.tar.gz server.js engine.js llm.js llm.json package.json public
# 2. 上传 + 解压 + 重启
scp deploy.tar.gz root@39.105.223.8:/root/
ssh root@39.105.223.8 "tar xzf /root/deploy.tar.gz -C /opt/lswf && systemctl restart lswf"
# 3. 查状态 / 日志
ssh root@39.105.223.8 "systemctl status lswf --no-pager -l | head -12"
ssh root@39.105.223.8 "journalctl -u lswf -n 30 --no-pager"
```

> 服务器上**只需部署源码**；桌面版安装包走阿里云 OSS（见下节），不占服务器带宽。

## 玩法

- 房主「创建房间」→ 把房间码/邀请链接发给同学 → 各自选一方势力 → 房主点「开始游戏」。
- 每方每回合 3 行动点；扩张/施术/收买/安民/劫掠/诏令 耗 2 点，其余 1 点。
- 每方有专属胜利条件（见游戏内「展开完整规则」）；20 回合未决则由综合实力终裁。
- 天道许愿：每人一次，向大模型自由许愿，由「天道」裁决是否合理并折算成资源。
- 一局结束后房主可点「再来一局」，保留房间与各方势力重开。

## 说明

- `public/` 是唯一对外暴露的目录；`llm.json` 放在项目根，HTTP 无法访问（已验证 404）。
- **天道有两种形态**（改 `llm.json` 即可切换；环境变量 `LLM_MODE / LLM_API_URL / LLM_API_KEY / LLM_PROVIDER` 优先）：
  - **网关模式（默认，推荐）**：`{"mode":"gateway","apiUrl":"http://127.0.0.1:8790/v1/chat","provider":"deepseek"}`
    —— 指向自建 LLM 网关，**本项目不持有任何密钥**（密钥只在网关侧 `providers.json`，永不下发）。
    网关未开公网；本机调试先开隧道：`ssh -N -L 8790:127.0.0.1:8790 root@<服务器>`。
  - **直连模式**：`{"mode":"direct","apiUrl":"…","apiKey":"sk-…","model":"…"}`
    —— 直连任意 OpenAI 兼容端点（DeepSeek / 智谱 / Kimi / OpenAI / 本地 Ollama）。
  - 两者都失败 → 自动回退引擎内置的**关键词公断**，游戏永不中断。
- 🔴 **`llm.json` 绝不入包**：`tools/release.js` 的白名单里只有 `llm.json.example`，
  且打包前有一道**安全闸**——发现包内出现 `llm.json` 或 `sk-` 形态密钥会**直接中止打包**。
- `godot-client/` 是独立的 Godot 4 客户端源码：用 Godot 4 打开 `project.godot` 即可运行，
  含离线单机模式（`offline_session.gd`）与联机模式（`net_client.gd`），规则实现在 `scripts/rules/`。
  未包含 `web/`（Web 构建产物，约 39M）与 `.godot/`（缓存），需要时用 Godot 自行导出。

## 版本与桌面版分发

| 东西 | 放哪 | 说明 |
|---|---|---|
| **版本号唯一来源** | `package.json` 的 `version` | 与 `public/index.html` 的 `#verTag`、`godot-client/project.godot` 的 `config/version` 必须一致，发版脚本会校验 |
| 源码包 | `~/cbw/乱世/乱世五方-v{版本}-源码.zip` | `node tools/release.js` |
| 桌面版包 | 阿里云 OSS `cbw666/game/` | `node tools/release.js --desktop`，**OSS 上只保留最新版**（旧版自动清理） |
| **源码仓（双平台）** | Gitee `cao-bowencs666/lswf`（private）／ GitHub `CBWZS-Cyber/luanshi-wufang`（public） | 同一条命令自动**提交 + 打 tag + 推到两个仓**；**一条 main 线性历史 + 版本 tag，全部保留** |
| **客户端版本清单** | `public/download/version.json` | 自动生成：最新版本号 / 更新说明 / **10 年有效的签名下载链接** |
| 下载页 | `public/download/index.html` | 读 `version.json` 动态取链接，**页面里不存死链接** |

客户端（Godot）在点「联机模式」时拉一次 `version.json`（约 **0.6 KB**）比对版本：
有新版就提示下载，**任何失败都放行**（绝不因"检查更新失败"挡住玩家进游戏）。

> ⚠️ OSS 凭证在 `~/.aliyun-oss.txt`（**项目外，不在本包内**）。换机器发版时需自备。
> 更新说明取自 `CHANGELOG.md` 里的 `<!-- RELEASE-NOTES-START --> … <!-- RELEASE-NOTES-END -->` 区块，
> **改更新说明请改那里**（不要在 version.json 里手改，会被下次发版覆盖）。

## 跑验证

```bash
node _review/regress.js            # 38 条单动作断言（引擎规则回归）
node _review/verify_exile_ui.js    # 行动面板行为（含流亡可进攻）
node _review/verify_exile_engine.js
node _review/llm_mode_check.js     # 天道配置判定：网关/直连识别 + 启用条件 + 脱敏，15 项断言
node _review/wish_llm_probe.js     # 许愿端到端（正则版 vs 大模型版并排对照，需天道可用）
# ── Godot 客户端（headless，需本机装 Godot 4.7）──
cd godot-client && godot --headless --path . --script tests/pick_ui_check.gd    # 选势力 + 离线流程 + 五卡等宽等高，11 项断言
cd godot-client && godot --headless --path . --script tests/lobby_ui_check.gd   # 联机大厅 UI（居中卡片 / 地址锁定），7 项断言
cd godot-client && godot --headless --path . --script tests/exile_ui_check.gd   # 流亡豁免 UI，7 项断言
cd godot-client && godot --headless --path . --script tests/again_ui_check.gd   # 再来一局 UI，6 项断言
cd godot-client && godot --headless --path . --script tests/mode_choice_check.gd # 单人房开局选择（等待/离线/联网），16 项断言
cd godot-client && godot --headless --path . --script tests/version_notice_check.gd # 启动版本探测 → 提示弹层 → 下载引导，27 项断言
cd godot-client && godot --headless --path . --script tests/menu_check.gd        # 开始界面结构 / 离线子菜单 / 配色，11 项断言
cd godot-client && godot --headless --path . --script tests/settings_check.gd    # 局内设置弹层（入口 / ESC / 二次确认），13 项断言
cd godot-client && godot --headless --path . --script tests/again_e2e.gd        # 再来一局端到端（需服务端在跑）
node _review/xplay_room_check.js   # 「两人同房」端到端：建房/进房/选势力/开局/两端同步/掉线重连，18 项断言
node _review/ws_size_probe.js      # 联机网络开销实测（单条状态快照 ≈6 KB）
node _review/room_reap_check.js    # 孤儿房回收：无连接超时回收 / 挂机不误伤 / 对局给足重连窗口，5 项断言
# ── 跨端联机：网页端建房 → 桌面端加入（需服务端在跑）──
node _review/xplay_host.js /tmp/room.txt 45                                     # 终端 1：扮演网页端建房并保持
cd godot-client && XPLAY_ROOM=$(cat /tmp/room.txt) \
  godot --headless --path . --script tests/xplay_desktop.gd                     # 终端 2：桌面端加入并断言
```

> **跨端协议一致性**：两端都发 `{t:"create"|"join"|"pick"|"unpick"|"start"|"again"|"action"|"wish", …}`，
> 逐字段一致 —— **八种消息已全部对齐**（`again`「再来一局」于 2026-10-03 补齐，此前仅网页端房主可用）。
PORT=3001 node server.js &         # 端到端联机冒烟前先起服务端
node smoke.js
```

---

【说明文件 · 自传播提醒 —— 请勿删除本段】
① 包根目录必须有 README（写明结构/进度/注意点）；
② 新建或更新说明文件时必须把本段原样复制到结尾；
③ 发现缺说明文件或结尾无本提醒要补上并附本段；
④ README 与 CHANGELOG 随压缩包一起分发，不要只发代码不发文档；
⑤ **发版请用脚本，不要手改版本**：`node tools/release.js --desktop` 会同步
   `package.json` / `index.html#verTag` / `project.godot` / 桌面版包 / `version.json` 五处，
   手工只改其中一处会让「客户端更新提示」失真。
