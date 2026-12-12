# SignalField 架构说明

本文档描述 SignalField 的分层、数据契约、闸门数学、哈希链账本与安全边界。
面向想二次开发或审计的人；产品定位与使用方式见 [README.md](./README.md)。

---

## 1. 设计原则：账本为根，状态为缓存

TSE 系列实验反复得到同一个结构结论：**持久性与可纠正性是两根正交的轴，任何单一基底每次只能占一根**——长记忆抗噪但不可纠正，可纠正的状态又会被持续耦合到腐蚀源上。系列的统一解法是让两个职责分离：

- **账本（ledger）= 持久事实来源**：append-only，所有贡献与纠错都落账，可校验完整性；
- **状态（state）= 可丢弃缓存**：草稿、翻译结果、当前闸门结果只在会话内，可随时重建；
- **闸门（gate）= 裁决层**：独立于账本的自我声明，只认预注册指标。

这决定了代码分层：纯逻辑引擎不碰 DOM / storage，视图与持久化都可以被替换而不动核心。

---

## 2. 分层与模块职责

```
index.html                 静态壳：导航、<main id="app">、toast 容器、模块入口
src/main.js                哈希路由、应用状态 app、渲染调度、导航高亮
src/views.js               各视图的 HTML 模板 + 事件绑定（纯字符串渲染）
src/views-editor.js        挑战编辑器视图（三闸门表单/自测/保存/导出）
src/store.js               localStorage / sessionStorage 读写（唯一接触浏览器存储的层）
src/engine.js              客户端安全核心：随机、哈希、公开挑战元数据、翻译器、账本、排行榜、自定义挑战注册表
src/gate-core.js           【含答案】数据集 + 三闸门评测 + 服务端脱敏（同构，浏览器本地模式按需加载）
src/gate-service.js        闸门模式分发：local 动态 import gate-core / server 走 gate-remote
src/gate-remote.js         服务端闸门 fetch 客户端（POST /api/gate）
server/gate-handler.mjs    框架无关 Web handler（/api/health|challenges|gate），可被 Worker/Node 复用
server/registry.mjs        服务端自定义挑战包注册表（部署侧，含答案）
server/dev-server.mjs      零依赖本地一体化服务器（静态文件 + /api 同端口）
worker/index.js            Cloudflare Worker 入口，仅做 Request/Response 适配
tests/*.mjs                引擎/视图/服务端/编辑器四类测试（node 原生 assert，无依赖）
```

依赖方向是单向的，且**答案内核不进入服务端模式的浏览器包**：

```
main.js → views.js ──→ engine.js（客户端安全，无答案）
   │       └→ views-editor.js ──→ engine.js；仅自测时动态 import gate-core.js
   ├→ gate-service.js ──→ gate-remote.js（server 模式）
   │                     └─ 动态 import gate-core.js（仅 local 模式）
   └→ store.js

server/gate-handler.mjs ──→ engine.js + gate-core.js + registry.mjs
worker/index.js ──→ server/gate-handler.mjs
```

关键约束：`engine.js` **绝不反向 import `gate-core.js`**（避免循环依赖与答案泄漏到客户端核心）；`gate-core.js` 单向依赖 `engine.js` 的 `mulberry32`。`gate-core.js` 不 import 任何浏览器 API，因此同一份评测逻辑同时跑在浏览器本地模式、Node 测试与服务端 handler 里。`views.js` 只渲染结果、不自行计算指标。

### 路由（hash router）

| Hash | 视图 | 说明 |
|---|---|---|
| `#/` | home | Hero、统计、板块筛选、挑战卡片 |
| `#/submit/:id` | submit | 提交表单（动态字段、条件显隐） |
| `#/translate/:id` | translate | 原文 + 结构化假设 + artifact，可选 LLM |
| `#/gate/:id` | gate | 闸门指标、判定理由、入账 / 重提 |
| `#/ledger` | ledger | 账本列表、链校验、导出、纠错、重置 |
| `#/leaderboard` | leaderboard | 贡献者榜 + 板块验证率 |
| `#/prereg` | prereg | 预注册研究设计 |
| `#/editor` | editor | 挑战编辑器（三闸门表单、自测、保存、导出） |
| `#/about` | about | 定位、架构、诚实边界 |

路由解析在 `main.js#parseRoute`，`hashchange` 触发 `render()`；每次渲染先 `appEl.innerHTML = view.render(app, param)`，再调用 `view.bind(appEl, app, param)` 绑定事件。

---

## 3. 核心数据契约（`src/engine.js` 导出）

### 3.1 挑战与板块

```ts
type BoardId = 'field' | 'analogy' | 'formal';
interface Board { id: BoardId; label: string; color: string; desc: string; }

interface Challenge {
  id: string;                 // 内置三题或编辑器生成的 slug（唯一）
  board: BoardId;
  title: string;
  signalTypes: string[];      // 允许的信号类型（自定义包缺省时视图兜底为空数组）
  gate: 'anomaly-f1' | 'ols-mae' | 'exact';
  datasetKey: string;         // 内置为 'anomaly'|'prediction'|'puzzle'；自定义题通常等于自身 id
  summary: string; brief: string; baselineNote: string;
  fields: FieldDef[];         // 动态表单字段
  pass: Record<string, number>; // 预注册门槛（门槛文案由 gateThresholdText(ch) 从 pass 生成）
}
```

`FieldDef` 支持 `select | multiselect | number | text`，并可用 `showWhen: { ruleType: ['band'] }` 做条件显隐（由 `views.js#bindSubmit` 绑定 `change` 事件切换 `.field-hidden`）。

**自定义挑战注册表**：`engine.js` 维护模块级 `_customChallenges`，`setCustomChallenges(list)` 注入、`allChallenges()` 返回内置+自定义、`getChallenge(id)` 先查内置再查自定义。自定义挑战包 `{challenge, dataset}` 由编辑器产生，存于 `signalfield.challenges.v1`；本地模式下 `gate-service` 把每个包的 `dataset` 按 `challenge.datasetKey` 注入评测数据集，服务端模式下则由 `server/registry.mjs` 注入。

### 3.2 翻译输入 / 输出

```ts
interface SignalInput {
  contributor: string;
  signalType: string;         // field_observation | anomaly_clue | cross_analogy | ...
  rawText: string;            // 用户原始信号，原样保留
  fields: Record<string, string | string[]>;
}
interface Translation {
  hypothesis: string;         // 给人看的结构化假设
  artifact: object;           // 给闸门执行的工件（schema 见 §4）
  method: 'local-rule' | 'llm' | 'local-rule-fallback';
  translatedAt: string;
  sourceText: string;
  model?: string;
  llmError?: string | null;
}
```

- `translateSignal(challenge, input)`：**同步、确定性**本地翻译器。优先用表单结构化字段，缺失时用正则从 `rawText` 抽取（阈值、特征别名、最后一个数字）。
- `translateWithLLM(challenge, input, settings)`：**异步**。向 `${apiBase}/chat/completions` 发 OpenAI 兼容请求（`temperature:0`、`response_format:{type:'json_object'}`），要求返回 `{hypothesis, artifact}`；任何失败（无 key、HTTP 非 2xx、JSON 非法、缺字段）都回退本地结果，并把 `method` 标为 `local-rule-fallback`、带上 `llmError`。**代码中不包含任何密钥。**

### 3.3 闸门结果

```ts
interface GateResult {
  gate: string;
  passed: boolean;
  metrics: Record<string, number>;
  baseline?: object;
  oracle?: object;            // 仅本地模式保留；服务端经 sanitizeGateResult 删除
  explain?: string;            // 精确题仅在 passed=true 时回传
  threshold: object;
  reason: string;             // 人读的判定理由（含具体数值）
}
```

**服务端脱敏 `sanitizeGateResult(result, challenge)`**：深拷贝后删除 `dataset` 与 `oracle`（oracle 最优规则由隐藏标签网格搜索得到，属答案侧信息）；精确题失败时再删 `metrics.correct` 与 `explain`，并把 `reason` 替换为不含正确答案的通用文案，防止通过反复提交枚举整数答案。

### 3.4 账本条目

```ts
interface LedgerEntry {
  seq: number;                 // 从 1 开始，append 顺序
  ts: string;                 // ISO 时间
  kind: 'contribution' | 'correction';
  contributor: string;
  challengeId: string;
  board: BoardId;
  signalType: string;
  rawText: string;
  rawHash: string;             // 原文哈希（cyrb53）
  translation: Translation | null;
  gate: GateResult | null;
  correctsSeq: number | null; // 仅 correction：指向被纠正条目
  prevHash: string;           // 前一条 hash，创世为 'GENESIS'
  hash: string;                // 对“去掉 hash 后的其余字段”求哈希
}
interface Ledger { version: 1; createdAt: string; entries: LedgerEntry[]; }
```

### 3.5 排行榜

`aggregateLeaderboard(ledger)` 返回：

```ts
{
  contributors: Array<{
    contributor: string; total: number; verified: number;
    challenges: number; boards: Record<BoardId, number>; // 仅统计已验证
  }>, // 按 verified 降序、再按 total 降序
  boards: Array<{ board: BoardId; total: number; verified: number }>,
  verifiedCount: number;
  totalContributions: number; // 仅 kind==='contribution'，不含纠错
}
```

注意 `total` 统计所有贡献（含未通过），`verified` 只统计 `gate.passed === true`；这正是“留痕但不计分”的实现。

---

## 4. 三类闸门的数学定义

所有闸门都在**隐藏标签 / 隐藏测试集**上计算，前端演示中数据随包发布（见 §7）。

### 4.1 异常检测：`anomaly-f1`

工件 `{kind:'anomaly-rule', ruleType:'high'|'low'|'band', threshold?, lo?, hi?}`，对 240 点时序逐点预测：

- `high`：`value > threshold`
- `low`：`value < threshold`
- `band`：`value < lo || value > hi`

由混淆矩阵算 `precision / recall / F1 / accuracy`。通过条件（预注册）：

\[
F_1 \ge 0.80 \quad\text{且}\quad F_1 \ge F_{1,\text{baseline}} + 0.05
\]

其中基线是朴素规则 `value > 13.2`（只抓偏高，漏掉偏低异常），`F1_baseline ≈ 0.667`。另有 `gridOracle` 在 `[min,max]` 上以 0.25 步长搜索最优双侧区间，给出 `F1_oracle ≈ 0.963`（约 `lo=7.18, hi=12.68`）作为“可达上限”参照，**不参与通过判定**。

演示值：双侧 `lo=7.2, hi=13.2` → `precision=1.000, recall=0.857, F1=0.923, accuracy=0.992`，通过。

### 4.2 回归预测：`ols-mae`

工件 `{kind:'ols', features: ('x1'|'x2'|'x3')[]}`。数据 120 行，前 90 行训练、后 30 行测试；真值生成：

\[
y = 2.0\,x_1 + 1.5\,x_2 + 0.0\,x_3 + \varepsilon,\quad \varepsilon\sim U(-1.2,1.2)
\]

在训练集上用正规方程 \(\hat\beta=(X^\top X)^{-1}X^\top y\) 拟合（`olsFit`，含截距），在测试集计算 MAE：

\[
\mathrm{MAE}=\frac1{30}\sum_{i=1}^{30}|y_i-\hat y_i|
\]

基线为“用训练集均值做常数预测”的测试 MAE，约 `6.785`。通过条件：

\[
\mathrm{MAE} \le \mathrm{MAE}_{\text{baseline}}\times(1-0.15)
\]

即相对改善 ≥ 15%。演示值：选 `x1+x2` → `MAE≈0.655`，改善 `90.3%`，通过；只选干扰项 `x3`（系数为 0）→ `MAE≈6.733`，改善仅 `0.8%`，不通过。

### 4.3 形式谜题：`exact`

工件 `{kind:'exact-answer', answer:number}`，与隐藏答案严格相等（`toNum` 归一化后比较）。当前题 `2,6,12,20,30,?` 答案 `42`，解释 `a_n=n(n+1)`。

---

## 5. 哈希链账本与纠错

### 5.1 封存与校验

- `hashObject(obj) = cyrb53(JSON.stringify(obj))`，输出 13 位十六进制；
- `seal(entry)` 先剥离 `hash` 字段，对剩余对象求哈希并写回；
- 每条新条目 `prevHash = 上一条.hash`，创世为字符串 `'GENESIS'`；
- `verifyChain(ledger)` 顺序检查：① `prevHash` 是否等于上一条 `hash`；② 去掉 `hash` 后重算是否一致。任一失败返回 `{valid:false, brokenAt:seq, reason}`。

这是**完整性自检**：能发现无意损坏与简单篡改，但 `cyrb53` 非密码学哈希、无密钥、无签名，持有源码者可整条重算，因此**不提供身份认证或防主动伪造**。

### 5.2 纠错 = 负向追加，不改写历史

`appendCorrection(ledger,{correctsSeq,note})` 找到目标条目，追加一条 `kind:'correction'` 的新记录，`correctsSeq` 指向原条目，`rawText` 存纠错说明。原条目及其哈希**永不修改**，因此链始终可验。这对应 TSE 结论“纠正需要账本的负向条目，仅靠状态衰减只能忘记、不能纠正”。

### 5.3 持久化（`store.js`）

| Key | 存储 | 内容 |
|---|---|---|
| `signalfield.ledger.v1` | localStorage | 账本 JSON |
| `signalfield.settings.v1` | localStorage | `{gateMode:'local'|'server', gateEndpoint, apiBase, model, apiKey}` |
| `signalfield.pseudo.v1` | localStorage | 昵称（首次随机生成 `探索者-xxxx`） |
| `signalfield.challenges.v1` | localStorage | 编辑器产出的自定义挑战包 `[{challenge,dataset}]` |
| `signalfield.draft.v1` | sessionStorage | 跨刷新保留的当前草稿（提交→翻译→闸门） |

`loadLedger` 对损坏 JSON / 缺 `entries` 做了回退到空账本的容错；`loadCustomPacks` 对损坏 JSON 回退空数组。`gateMode/gateEndpoint` 在 `main.js` 启动时经 `configureGate(settings)` 注入 `gate-service`，设置表单保存时也会即时配置。

---

## 6. 前端渲染与事件

- 所有用户文本经 `esc()` 转义后再插入模板，防止 XSS；
- 视图函数是纯字符串模板，事件在 `bind*` 中绑定到 `#app` 内的具体节点；
- 提交流程用 `sessionStorage` 草稿串联 `submit → translate → gate`，闸门通过后 `appendEntry → saveLedger → clearDraft → 跳转 #/ledger`；
- 失败闸门同样允许入账（标记 `未通过·不计分`），保证“总提交 / 已验证”与账本留痕语义一致；
- 样式为原生 CSS 设计系统（CSS 变量、`grid`/`flex`、`@media (max-width:760px)`），无 UI 框架、无构建。

### 6.1 闸门模式分发与服务端协议

`gate-service.js#evaluateGate(challenge, artifact, app)` 是视图层唯一入口：

- `local`（默认）：`await import('./gate-core.js')` 动态加载评测内核，缓存 `buildDatasets()`，并合并 `app.customPacks` 的自定义数据集；
- `server`：调用 `gate-remote.js#evaluateRemote`，**不回退本地**（服务端不可达时直接报错，避免静默泄漏到本地答案内核）。

服务端 `gate-handler.mjs` 是框架无关的 Web Standard `Request/Response` 处理器：

| 方法/路径 | 行为 |
|---|---|
| `OPTIONS *` | CORS 预检，返回 `Access-Control-Allow-Origin: *` 等头 |
| `GET /api/health` | `{ok,service,version,challenges}` |
| `GET /api/challenges` | 仅公开元数据（显式挑字段，不含 dataset/answer/系数） |
| `POST /api/gate` | 入参 `{challengeId, artifact}`；校验后用 `gate-core.evaluate` 评测，再 `sanitizeGateResult` 返回 |

状态码：未知挑战 `404`、坏 JSON / 缺 artifact `400`、评测异常 `422`、其它路径 `404`。`worker/index.js` 仅把 Cloudflare `fetch(request)` 转发给同一 handler；`server/dev-server.mjs` 用 Node `http` 把 IncomingMessage 适配成 Web Request，实现静态站与 API 同端口，便于无云凭证端到端验证。

### 6.2 挑战编辑器与挑战包契约

编辑器（`views-editor.js`）产出的挑战包是一个可序列化对象：

```ts
interface ChallengePack {
  challenge: Challenge;   // 公开元数据 + 字段 + 门槛（不含答案）
  dataset: object;        // 隐藏数据：exact={answer,explain}；anomaly={points,baselineRule}；ols={rows,trainN,features}
}
```

- 三种闸门各有“内置生成器 / 粘贴 CSV”两种数据来源；生成器产物在保存时**物化**进 `dataset`（服务端无需再跑生成器）；
- 保存前 `selfTest(pack)` 用参考解（exact 真值、anomaly 的 `oracleBand` 网格最优双侧规则、ols 全特征拟合）跑一遍 `gate-core.evaluate`，只有参考解通过才判定“门槛可达”；不可达时默认阻止保存，需勾选“仍要保存”；
- 保存写入 `signalfield.challenges.v1` 并经 `setCustomChallenges` 即时接入广场；导出为 `<id>.pack.json`，可粘贴进 `server/registry.mjs#CUSTOM_PACKS` 或设为 Worker `CUSTOM_PACKS` 环境变量后重新部署。

---

## 7. 安全与威胁模型（当前客户端演示）

| 威胁 | 当前状态 | 生产化对策 |
|---|---|---|
| 答案键 / 真值被读取 | **本地演示模式仍随包发布**（`gate-core.js` 按需加载，可被读到）；**服务端模式已隐藏**：浏览器不下载 `gate-core.js`，答案只在 `server/` 与 Worker | 默认 Pages 仍是本地模式；要真正隐藏须部署 Worker 并切到 server 模式，生产用独立隐藏测试集 |
| 精确题枚举答案 | 服务端失败响应经 `sanitizeGateResult` 删除 `correct/explain` 并替换通用 reason；`/api/challenges` 不回传答案 | 服务端限流、失败次数退避、答案空间加熵、审计异常枚举 |
| 篡改账本 | 哈希链可检出**无意/简单**篡改 | 服务端账本 + Ed25519 签名 + 只追加存储 |
| 伪造贡献者身份 | 昵称自填，无认证 | 账号体系 / 钱包签名 / 可验证时间戳 |
| 重放 / 刷量 | 无速率限制 | 服务端限流、人机校验、幂等键 |
| XSS | 渲染前 `esc()` 转义；无 `innerHTML` 插入未转义用户内容 | 保持转义，加 CSP |
| LLM 密钥泄漏 | 仅存本机 localStorage，随请求发往用户自配 API Base | 生产环境改为服务端代理，密钥不落客户端 |
| 自定义挑战包泄漏答案 | 导出包含答案，仅存本机或放入部署侧 `server/registry.mjs`；不进前端静态产物 | 公开题库只发布 `challenge` 元数据，数据集走私有 registry/鉴权 |
| 隐私 | 账本/设置不出本机；可选 LLM 会外发用户填写内容 | 明确隐私政策，服务端最小化采集 |

---

## 8. 测试

```bash
npm test
```

- `tests/run-tests.mjs`：12 个单测，覆盖三闸门数值与通过/失败、本地翻译器、哈希链（含篡改检出）、纠错不改写原条目、排行榜只计已验证；
- `tests/smoke-views.mjs`：13 项视图渲染 + 空状态/自定义门槛断言（含编辑器、自定义挑战、失败闸门），捕获模板引用错误；
- `tests/server-gate.test.mjs`：14 项，覆盖 health/CORS、`/api/challenges` 不泄漏答案与数据集、三闸门通过/失败、精确题失败防枚举（响应不含正确答案/解释）、400/404、自定义包注入；
- `tests/editor-pack.test.mjs`：5 项，覆盖编辑器生成器点数/异常数、三种闸门默认门槛可达、过高门槛被识别为不可达。

浏览器端已做真实 E2E（本地一体化服务器）：① 三挑战“提交→翻译→闸门→入账→纠错→排行榜”；② 编辑器三种闸门表单切换、默认自测、保存后接入广场、导出合法挑战包；③ **服务端模式**下浏览器不加载 `gate-core.js`、只调 `/api/gate`，成功才回解释；④ 本地模式动态加载 `gate-core.js` 且零 API 调用；控制台均无错误。

---

## 9. 生产化改造顺序

1. **服务端闸门（代码已就绪，待部署）**：`server/gate-handler.mjs` + `worker/` 已把评测与隐藏测试集搬到 API，前端只提交 artifact、拿回脱敏 `GateResult`；剩余动作是用真实 Cloudflare/Vercel 账号部署、配置域名与限流；
2. **服务端账本**：只追加数据库 + 哈希链（或 Merkle 树）+ 签名，前端只读；
3. **身份与署名**：账号 / 钱包签名，贡献者与 AI agent、模型版本同时署名（对齐 Left to Solve 的公开记录规范）；
4. **挑战编辑器（本机版已完成）**：已支持三闸门、自测、保存、导出；剩余是服务端在线发布/版本管理与私有数据集注入；
5. **真实实验**：按 `#/prereg` 的三臂设计招募，回收数据并做预注册分析；
6. **agent 对接**：把翻译环节接到 Claude Code / Codex / Gemini CLI 等运行时，保留同一套闸门与账本契约。
