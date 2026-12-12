# SignalField · 信号场（UGR）

> 带着**另一个场域**的知识与视角的人，经 **AI 翻译**与**可验证闸门**，把信号送进研究场域。

一个无构建步骤、零运行时依赖的原生 ES Module 静态 Web App，可直接推到 GitHub 并开启 GitHub Pages。
它是 **UGR（User-Generated Research，全民研究）** 主张的最小可运行实验台，而不是又一个“全民解题”玩具。

- 在线演示：<https://zhounan111maker.github.io/signalfield/>
- 源码：<https://github.com/zhounan111maker/signalfield>
- 作者：Yipeng Ma（Independent Researcher）

---

## 1. 它到底是什么

最初的想法是“让什么都不懂的人也能为研究做贡献”。做了新颖性核查后，这个表述被修正为更可辩护的版本：

> **不是“无知者解决问题”，而是“带着另一个场域知识 / 视角的人，经 AI 翻译和可验证闸门，把信号送进研究场域”。**

普通人真正可能贡献的，不是形式证明或因果识别，而是五类**专家不在场时的信号**：

1. **场域知识**：一线值班、患者、农户、使用者才知道的现场模式；
2. **跨域类比**：把 A 场域的结构映射到 B 场域，避开本学科的范式锁死；
3. **规模观测**：低成本、大规模的重复观察；
4. **调度 AI**：把 AI agent 组织起来、提出好问题；
5. **问题侧需求**：定义“什么值得被解决”。

SignalField 把这条流水线做成可审计的四步：

```
提交信号 → AI 翻译 → 验证闸门 → 写入归属账本
（保留原文） （结构化工件） （预注册指标） （哈希链·可纠错）
```

## 2. 它不是什么

- **不是 Left to Solve 的复刻**。Left to Solve 让普通人接入 Claude Code / Codex 等 agent 去解数学题，靠 Lean 4 形式验证；SignalField 面向**需要真实数据 / 现场知识**的小科学挑战，闸门是 F1、MAE、精确匹配这类**经验指标**，并把“跨场域视角”作为一等公民。
- **不是 Zooniverse 式众包标注**。Zooniverse 让人做分类标注；SignalField 让人提交**可被执行的规则 / 模型特征 / 形式答案**，并对贡献做归属与纠错。
- **不是“投票定对错”**。通过与否只由跑在隐藏标签上的预注册闸门决定，人气、点赞、评论都不参与。
- **不是已被证明的结论**。“全民贡献”目前是一个**待检验假设**，应用内「研究设计」页给出了三臂对照、指标、门槛与证伪条件。

## 3. 三分钟本地运行

需要 Node.js ≥ 18（仅跑测试用；运行站点本身只需任意静态服务器）。

```bash
git clone https://github.com/zhounan111maker/signalfield.git
cd signalfield

# 方式 A：Python 静态服务器（推荐，ES Module 不能用 file:// 直接打开）
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000

# 方式 B：Node 自带
npx serve .

# 方式 C：一体化开发服务器（静态站 + /api 服务端闸门同端口，用于本地验证“服务端模式”）
node server/dev-server.mjs        # http://localhost:8123

# 跑全部测试（引擎单测 + 视图冒烟 + 服务端闸门 + 编辑器包，共 44 项断言）
npm test
```

> 直接双击 `index.html` 用 `file://` 打开会因 ES Module 的 CORS 限制而白屏，请用上面的静态服务器。
> 纯静态部署（GitHub Pages）用方式 A/B 即可；`server/dev-server.mjs` 与 `worker/` 只在你要跑**服务端隐藏闸门**时才需要。

## 4. 功能与板块

应用按**场域分区**，当前内置三个可验证挑战，分别落在三个板块：

| 板块 | 挑战 | 闸门 | 演示数据与参考数值（客户端） |
|---|---|---|---|
| 🟢 场域观察 | 夜间水质传感器：异常阈值怎么定？ | `anomaly-f1` | 240 点时序 + 14 个植入异常；朴素基线 `value>13.2` 的 F1≈0.667；双侧 oracle F1≈0.963；示例双侧区间 `lo=7.2, hi=13.2` 得 **F1=0.923** |
| 🔵 跨域类比 | 城市能耗预测：哪些信号真正驱动需求？ | `ols-mae` | 120 行（前 90 训练 / 后 30 测试），真值 `y=2.0·x1+1.5·x2+0·x3+噪声`；均值基线 MAE≈6.785；选 `x1+x2` 得 **MAE=0.655（改善 90.3%）**；只选干扰项 `x3` 仅改善 0.8%，不通过 |
| 🟣 形式化 | 跨域类比：把“相邻项差递增”翻译成下一项 | `exact` | 数列 `2,6,12,20,30,?`，答案 **42**（第 n 项 = n(n+1)） |

每个挑战都有：

- **提交表单**：昵称、信号类型、原始信号（自由文本）、按挑战动态显隐的结构化字段（如异常规则的单侧/双侧阈值、回归特征多选）；
- **翻译工作台**：保留原文，输出结构化假设与可执行 artifact；本地确定性翻译器离线可用，也可接入任意 **OpenAI 兼容**大模型（密钥只存浏览器 `localStorage`，无 key / 失败自动回退本地引擎，**绝不硬编码密钥**）；
- **闸门结果页**：通过/不通过、逐项指标、基线与 oracle 并列、跑前写死的门槛与判定理由；
- **归属账本**：append-only、哈希链、纠错以**负向条目**追加（不改写历史）、链完整性自检、导出 JSON、清空演示数据；
- **排行榜**：区分「已验证」与「总提交」，按板块统计验证率——未通过的尝试留痕但不计分。

### 两种闸门模式（v0.2.0）

- **本地演示闸门（默认）**：含答案的评测内核 `src/gate-core.js` 按需动态加载，离线可用；答案随包可见，仅用于演示与自测。
- **服务端闸门**：在提交页「设置」里把闸门模式切到 `server` 并填写服务地址后，浏览器**不再下载** `gate-core.js`，只把 artifact POST 到 `/api/gate`；答案/隐藏标签留在服务端，返回前经 `sanitizeGateResult` 脱敏（精确题失败不回传正确答案与解释，防枚举；异常题不回传 oracle 最优规则）。

### 挑战编辑器（`#/editor`，v0.2.0）

研究者可在浏览器里构建三种闸门的自定义挑战：公共元数据 + 隐藏数据集，支持内置生成器或粘贴 CSV、**本地自测门槛可达性**（用参考解跑一遍，避免发布不可达门槛）、保存到本机并立即接入挑战广场、导出 `{challenge, dataset}` 挑战包 JSON。导出包放入 `server/registry.mjs` 重新部署 Worker，即可让所有用户走服务端隐藏闸门。

## 5. 架构：账本为根，状态为缓存

这一设计来自 TSE（热力学自我体验模型）系列实验中反复出现的同一个结论：**持久性与可纠正性是两根正交的轴，单一基底每次只能占一根**。因此：

- **账本（ledger）是唯一持久事实来源**：每条贡献、每次纠错都 append-only 入账，哈希链保证完整性自检；
- **状态 / 草稿（state）只是可丢弃的缓存**：当前表单、翻译结果放在 `sessionStorage`，可随时重建；
- **闸门（gate）是裁决层**：只认预注册指标，不依赖账本里的自我声明。

分层与数据流见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## 6. 研究设计与预注册（摘要）

完整内容在应用内「研究设计」页（`#/prereg`）。核心是一个可证伪的三臂等预算实验：

- **A · 专家 + AI**：领域训练者用 AI，作为基线；
- **B · 新手 + AI 翻译流**：完整 UGR 流程；
- **C · 新手裸提交**：无翻译、无闸门，用于分离“人群”与“翻译+闸门”的效应。

主指标为相对真值的解质量（F1 / MAE / 精确匹配），并定义“重要贡献”为**新手来源 + 被采纳 + 过闸 + 在 A 臂同等预算下未产出**（反事实）。

门槛在跑前固定，沿用保守判据：两个 95% 区间不重叠，或精确检验 `p<0.05` 且效应量超过预设最小有意义差；同时要求 C 臂过闸率显著低于 B，以证明价值来自“翻译 + 闸门”这个栈而非人群本身。

**证伪条件**：若 B 不优于 A，或 B 与 C 无差异，则“全民贡献”主张被否，产品定位退回“AI agent 调度 / 众包标注”，不再声称“无知者改变科学”。

## 7. 诚实边界（务必阅读）

这是一个**客户端演示**，不是可直接用于学术结论的生产系统：

1. **默认仍是客户端演示**：本地模式下隐藏标签、真值系数、oracle 都在按需加载的 `gate-core.js` 里，懂技术的人可以读到。v0.2.0 已提供**服务端闸门**（`server/` + `worker/`，见第 8 节）：切到 server 模式后浏览器不下载答案内核、精确题失败不回传答案；但**默认部署在 GitHub Pages 上的仍是纯静态本地模式**，要真正隐藏答案必须自行部署 Worker 并在设置里切换。生产实验还应使用独立隐藏测试集、服务端账本与速率限制。
2. **哈希链不是密码学签名**：`cyrb53` 只做跨浏览器/Node 一致的完整性自检，不防持有源码者的主动伪造，也没有身份认证。
3. **数据不出浏览器**：账本与设置仅存于本机 `localStorage`，不向任何服务器上报；可选 LLM 调用会把你填写的内容发送到你自己配置的 API Base。
4. **“全民贡献”是假设而非结论**：当前三个挑战是精心构造的演示题，不代表真实研究场域的难度与分布。
5. **无账号、无并发、无防刷**：生产化需要服务端账本、身份、速率限制与审计日志。

## 8. 部署到 GitHub Pages

仓库已配置 `.github/workflows/pages.yml`，推送到 `main` 即自动部署。

1. 在 GitHub 新建仓库 `signalfield`（若名字被占用，改名后需同步修改 `index.html` 里的仓库链接与本 README 的 URL）；
2. 推送代码：

```bash
git init
git config user.name "Yipeng Ma"
git config user.email "3357424029@qq.com"
git add .
git commit -m "feat: SignalField UGR 原型（三挑战 + 闸门 + 哈希链账本）"
git branch -M main
git remote add origin https://github.com/zhounan111maker/signalfield.git
git push -u origin main
```

3. 仓库 **Settings → Pages → Build and deployment → Source 选 GitHub Actions**（工作流会自动发布）；
4. 约 1 分钟后访问 <https://zhounan111maker.github.io/signalfield/>。

> 所有资源都使用相对路径（`./src/...`、`./styles/...`），因此放在项目子路径 `/signalfield/` 下也能正常加载。

### 8.1 可选：部署服务端隐藏闸门（Cloudflare Worker）

服务端闸门是框架无关的 Web handler（`server/gate-handler.mjs`），同构复用于 Cloudflare Worker、Vercel Function 或任意 Node 服务。

**本地先验证（无需任何云账号）：**

```bash
node server/dev-server.mjs        # 静态站 + /api 同端口，打开 http://localhost:8123
# 提交页 → 设置 → 闸门模式选「服务端闸门」→ 地址填 http://localhost:8123 → 保存
```

**部署到 Cloudflare Workers（免费额度足够演示）：**

```bash
npx wrangler login                # 用你自己的 Cloudflare 账号授权（本仓库不内置任何凭证）
npm run deploy:gate               # 等价于 npx wrangler deploy，读取 wrangler.toml
# 得到 https://signalfield-gate.<你的子域>.workers.dev
```

然后在应用「设置 → 服务端闸门地址」填入该 URL。接口：`GET /api/health`、`GET /api/challenges`（仅公开元数据）、`POST /api/gate`。

**发布自定义挑战到服务端：** 编辑器导出的挑战包 JSON 粘贴进 `server/registry.mjs` 的 `CUSTOM_PACKS`（或设为 Worker 环境变量 `CUSTOM_PACKS`），重新 `wrangler deploy`。注意：挑战包内含答案，**不要**放进公开的前端目录或提交到 Pages 静态产物。

> 没有 Cloudflare 账号也可以用 `server/dev-server.mjs` 跑本地服务端模式，或把 `gate-handler.mjs` 适配到 Vercel/其它 Node 平台；本仓库不声称服务端已由作者代为上线。

## 9. 目录结构

```
signalfield/
├── index.html               # 导航壳 + <main id="app"> 挂载点
├── styles/main.css          # 设计系统与响应式（无框架）
├── src/
│   ├── engine.js             # 客户端安全核心：公开元数据/翻译器/哈希链账本/排行榜/自定义挑战注册表
│   ├── gate-core.js         # 【含答案】数据集 + 三闸门评测 + 服务端脱敏（本地模式按需加载）
│   ├── gate-service.js     # 闸门模式分发：local 动态加载 gate-core / server 走远程
│   ├── gate-remote.js       # 服务端闸门 fetch 客户端
│   ├── store.js              # localStorage / sessionStorage 持久化（含自定义挑战包）
│   ├── views.js              # 各板块视图渲染与事件绑定
│   ├── views-editor.js       # 挑战编辑器（三闸门表单/自测/保存/导出）
│   └── main.js               # 哈希路由 + 应用状态 + 挂载
├── server/
│   ├── gate-handler.mjs      # 框架无关 Web handler（/api/health|challenges|gate）
│   ├── registry.mjs          # 服务端自定义挑战包注册表（部署侧，含答案）
│   └── dev-server.mjs       # 零依赖本地一体化服务器（静态 + /api）
├── worker/index.js           # Cloudflare Worker 入口（适配 gate-handler）
├── wrangler.toml             # Worker 部署配置
├── tests/
│   ├── run-tests.mjs         # 12 个引擎单测
│   ├── smoke-views.mjs       # 13 项视图渲染冒烟（含编辑器与自定义门槛）
│   ├── server-gate.test.mjs  # 14 项服务端闸门/脱敏/防枚举测试
│   └── editor-pack.test.mjs  # 5 项编辑器生成器与门槛可达性测试
├── .github/workflows/pages.yml
├── package.json
├── LICENSE
└── README.md
```

## 10. 路线图

- [x] 服务端闸门最小版：框架无关 handler + Cloudflare Worker 适配 + 脱敏/防枚举测试（**代码就绪，需用你自己的 Cloudflare 账号部署**）；
- [x] 挑战编辑器：三闸门表单、本地自测门槛可达性、本机保存、导出挑战包；
- [ ] 账号与签名账本：Ed25519 签名、贡献者身份、可验证时间戳、服务端账本；
- [ ] 服务端挑战包的在线发布与版本管理（当前为导出包 + 手动放入 `server/registry.mjs` 重新部署）；
- [ ] 真实数据集与更多板块（环境/医疗/社会科学现场观察）；
- [ ] 三臂预注册实验的真实招募与数据回收；
- [ ] 与 AI agent 运行时（Claude Code / Codex / Gemini CLI）的对接，把“翻译”环节自动化。

## 11. 灵感与致谢

- **Left to Solve**（2026-11，普通人接入 coding agent 解数学题、Lean 4 形式验证、公开记录同时署名贡献者 / AI / 模型）——证明“普通人 + agent + 闸门”的产品形态成立，也暴露了题目误译、多来自旧题等问题；
- **Zooniverse**——志愿者发现未知未知（unknown unknowns）的经典范式；
- **Nature Human Behaviour 2026 公民科学 + AI 愿景**——自动化失动机、偏见、数据所有权与数字鸿沟等风险提示；
- 本项目的“账本为根、状态为缓存”架构，来自 TSE 系列实验中“持久性与可纠正性正交”的反复验证。

## License

[MIT](./LICENSE) © 2026 Yipeng Ma (Independent Researcher)
