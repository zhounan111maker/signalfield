# SignalField 架构说明

本文档描述 SignalField v0.3.0 的分层、数据契约、六类闸门数学、哈希链账本、脱敏边界与安全模型。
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
src/main.js                哈希路由、应用状态 app、渲染调度、导航高亮、首次场域引导
src/views.js               首页/提交/翻译/闸门/账本/排行榜/研究设计/关于 的 HTML 模板 + 事件
src/views-challenge.js     挑战详情（故事/图表/信号墙）与成就页
src/views-editor.js        挑战编辑器视图（当前支持 exact/anomaly-f1/ols-mae 三种闸门）
src/viz.js                 纯 SVG/HTML 图表模型与渲染（折线/散点/热力/条形/序列/网格，无依赖）
src/achievements.js        9 枚徽章的纯函数派生（不依赖 DOM / engine，便于 Node 测试）
src/store.js               localStorage / sessionStorage 读写（唯一接触浏览器存储的层）
src/engine.js              客户端安全核心：随机、哈希、板块/场域/挑战公开元数据、翻译器、账本、排行榜、自定义挑战注册表
src/gate-core.js           【含答案】8 个数据集 + 6 类闸门评测 + sanitizeGateResult（同构，浏览器本地模式按需加载）
src/gate-service.js        闸门模式分发：local 动态 import gate-core（并脱敏）/ server 走 gate-remote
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
   │       ├→ views-challenge.js ──→ engine.js + viz.js + achievements.js
   │       ├→ views-editor.js ──→ engine.js；仅自测时动态 import gate-core.js
   │       └→ achievements.js（纯函数）
   ├→ gate-service.js ──→ gate-remote.js（server 模式）
   │                     └─ 动态 import gate-core.js（仅 local 模式）
   └→ store.js

server/gate-handler.mjs ──→ engine.js + gate-core.js + registry.mjs
worker/index.js ──→ server/gate-handler.mjs
```

关键约束：`engine.js` **绝不反向 import `gate-core.js`**（避免循环依赖与答案泄漏到客户端核心）；`gate-core.js` 单向依赖 `engine.js` 的 `mulberry32` / `getChallenge`。`gate-core.js` 不 import 任何浏览器 API，因此同一份评测逻辑同时跑在浏览器本地模式、Node 测试与服务端 handler 里。`views.js` / `views-challenge.js` 只渲染结果、不自行计算指标。

### 路由（hash router）

| Hash | 视图 | 说明 |
|---|---|---|
| `#/` | home | Hero、场域条、筛选搜索、板块/场域/闸门筛选、挑战卡片 |
| `#/challenge/:id` | challenge detail | 故事、公开图表、场域匹配、门槛基线、信号墙、侧栏统计 |
| `#/achievements` | achievements | 9 枚徽章网格、解锁进度、累计统计 |
| `#/submit/:id` | submit | 提交表单（动态字段、条件显隐、场域智能预选） |
| `#/translate/:id` | translate | 原文 + 结构化假设 + 可编辑 artifact，可选 LLM |
| `#/gate/:id` | gate | 闸门指标、可视化、判定理由、入账 / 重提 |
| `#/ledger` | ledger | 账本列表、链校验、导出、纠错、重置 |
| `#/leaderboard` | leaderboard | 贡献者榜 + 板块验证率 + 场域来源验证率 |
| `#/prereg` | prereg | 预注册研究设计 |
| `#/editor` | editor | 挑战编辑器（三种闸门表单、自测、保存、导出） |
| `#/about` | about | 定位、架构、诚实边界 |

路由解析在 `main.js#parseRoute`，`hashchange` 触发 `render()`；每次渲染先 `appEl.innerHTML = view.render(app, param)`，再调用 `view.bind(appEl, app, param)` 绑定事件。`submit/translate/gate/challenge` 四个路由在导航上都高亮“挑战广场”。首次访问且未引导时，`mountOnboarding()` 弹出场域身份模态（可跳过），选择结果写入 `profile` 与 `onboarded` 标记。

---

## 3. 核心数据契约（`src/engine.js` 导出）

### 3.1 板块、场域与挑战

```ts
type BoardId = 'field' | 'analogy' | 'formal';
type FieldId = 'facility' | 'agri' | 'event' | 'edu' | 'energy'
             | 'logistics' | 'health' | 'formal' | 'other';
type GateId = 'anomaly-f1' | 'classify-rule' | 'ols-mae'
            | 'rank-topk' | 'estimate' | 'exact';

interface Board { id: BoardId; label: string; emoji: string; color: string; desc: string; }
interface Field { id: FieldId; label: string; emoji: string; desc: string; }

interface Challenge {
  id: string;                 // 内置 8 题或编辑器生成的 slug（唯一）
  board: BoardId;
  title: string;
  signalTypes: string[];      // 允许的信号类型（自定义包缺省时视图兜底为空数组）
  gate: GateId;
  datasetKey: string;         // 内置：anomaly|farm|crowd|student|prediction|delivery|puzzle|path
  difficulty: '入门' | '进阶' | '挑战';
  durationMin: number;
  audience: FieldId[];        // 适合的贡献者场域（用于详情页匹配与提交场域预选）
  tags: string[];
  summary: string; story: string; brief: string; baselineNote: string;
  hint?: string;
  chart?: ChartSpec;          // 公开示意图表（固定种子，不含隐藏标签）
  fields: FieldDef[];         // 动态表单字段
  pass: Record<string, number>; // 预注册门槛（门槛文案由 gateThresholdText(ch) 从 pass 生成）
  // 闸门专属元数据：
  ruleFeatures?: Array<{ key: string; label: string; op: '>'|'<'|'>='|'<='; aliases: string[] }>; // classify-rule
  rankItems?: Array<{ id: string; label: string }>; topK?: number;                              // rank-topk
}
```

`FieldDef` 支持 `select | multiselect | number | text`，并可用 `showWhen: { ruleType: ['band'] }` 做条件显隐（由 `views.js#bindSubmit` 绑定 `change` 事件切换 `.field-hidden`）。所有数值字段的 `placeholder` 必须是**纯描述**（如“输入阈值数值”），不得出现贴近参考解的数字，避免锚定（有测试守护）。

**公开元数据安全约定**：`CHALLENGES` 只放题目侧信息（题干、字段、门槛、公开图表规格、`ruleFeatures/rankItems`）；任何隐藏标签、真值、系数、真实权重、答案都在 `gate-core.js`，绝不写进 `engine.js`。服务端 `/api/challenges` 用白名单显式挑字段（`server/gate-handler.mjs#publicChallenge`）。

**自定义挑战注册表**：`engine.js` 维护模块级 `_customChallenges`，`setCustomChallenges(list)` 注入、`allChallenges()` 返回内置+自定义、`getChallenge(id)` 先查内置再查自定义。自定义挑战包 `{challenge, dataset}` 由编辑器产生，存于 `signalfield.challenges.v1`；本地模式下 `gate-service` 把每个包的 `dataset` 按 `challenge.datasetKey` 注入评测数据集，服务端模式下则由 `server/registry.mjs` 注入。

### 3.2 翻译输入 / 输出

```ts
interface SignalInput {
  contributor: string;
  field?: FieldId | null;     // 本次提交显式选择的场域（缺省回退 profile.fields[0]）
  signalType: string;         // field_observation | anomaly_clue | cross_analogy | scale_estimate | causal_hypothesis | formal_answer | correction
  rawText: string;            // 用户原始信号，原样保留
  fields: Record<string, string | string[] | number>;
}
interface Translation {
  hypothesis: string;         // 给人看的结构化假设
  artifact: Artifact;         // 给闸门执行的工件（schema 见 §4）
  method: 'local-rule' | 'llm' | 'local-rule-fallback';
  translatedAt: string;
  sourceText: string;
  model?: string;
  llmError?: string | null;
}
```

`Artifact` 按闸门区分：

```ts
type Artifact =
  | { kind: 'anomaly-rule'; ruleType: 'high'|'low'|'band'; threshold?: number; lo?: number; hi?: number }
  | { kind: 'classify-rule'; combine: 'and'|'or'; conditions: Array<{ key: string; op: '>'|'<'|'>='|'<='; value: number }> }
  | { kind: 'ols'; features: string[] }
  | { kind: 'rank-topk'; topk: string[]; order?: string[] }
  | { kind: 'estimate'; estimate: number }
  | { kind: 'exact-answer'; answer: number };
```

- `translateSignal(challenge, input)`：**同步、确定性**本地翻译器。优先用表单结构化字段，缺失时用正则从 `rawText` 抽取（阈值、特征别名、最后一个数字）。
- `translateWithLLM(challenge, input, settings)`：**异步**。向 `${apiBase}/chat/completions` 发 OpenAI 兼容请求（`temperature:0`、`response_format:{type:'json_object'}`），要求返回 `{hypothesis, artifact}`；任何失败（无 key、HTTP 非 2xx、JSON 非法、缺字段）都回退本地结果，并把 `method` 标为 `local-rule-fallback`、带上 `llmError`。**代码中不包含任何密钥。**

### 3.3 闸门结果与脱敏

```ts
interface GateResult {
  gate: GateId;
  passed: boolean;
  metrics: Record<string, number>;
  confusion?: { tp: number; fp: number; fn: number; tn: number }; // classify/anomaly 聚合计数
  baseline?: object;
  oracle?: object;            // 仅本地模式“通过后”保留；服务端任何时候删除
  userTop?: string[];         // rank：用户选择（可下发）
  trueTop?: string[];         // rank：真实 Top-K（失败删除，通过后本地保留）
  trueOrder?: string[];       // rank：完整真实排序（始终删除）
  trueWeights?: Record<string, number>; // rank：真实权重（始终删除）
  explain?: string;           // exact：仅通过后回传
  threshold: object;
  reason: string;             // 人读判定理由（脱敏后不含答案侧数值）
}
```

**统一脱敏 `sanitizeGateResult(result, challenge, opts)`**（`gate-core.js`）：深拷贝后——

1. 任何闸门都 `delete out.dataset`（原始数据集 / 逐点标签绝不带出）；
2. `oracle`：`opts.revealOracle === true`（本地演示）且 `passed === true` 时保留作教学对照，否则删除；**服务端 handler 用默认 `{}`，oracle 任何时候都不下发**；
3. `exact` 失败：删 `metrics.correct` 与 `explain`，`reason` 替换为中性文案“答案不正确，未通过门槛（正确答案与解析将在通过后揭示）”；
4. `estimate` 失败：删 `metrics.trueValue / relErr / relErrPct / baselineRelErr / baselineRelErrPct` 与整个 `baseline`（`relErr` 与 `relErrPct` 是同一误差的两种表示，结合用户估计可反推真值，必须一并删），`reason` 改为“估计误差超过容忍范围……（具体误差与真值将在通过后揭示）”；
5. `rank-topk`：始终删 `trueOrder`、`trueWeights`；失败再删 `trueTop`（防枚举），通过时本地保留 `trueTop`。

> 注意：`gate-core.evaluate` 的**原始返回**在失败 `reason` 里仍含正确答案（如 exact 的 `答案 5 不正确；正确答案 6（…）`），因此**任何对外/对 UI 的结果都必须经过 `sanitizeGateResult`**。本地 `gate-service.localEvaluate` 与服务端 `gate-handler` 都已接入；这是 v0.3 修复的“本地分支曾绕过脱敏”的关键一致性点。

### 3.4 账本条目

```ts
interface LedgerEntry {
  seq: number;                 // 从 1 开始，append 顺序
  ts: string;                 // ISO 时间
  kind: 'contribution' | 'correction';
  contributor: string;
  field: FieldId | null;      // 本次贡献自报场域（v0.3 起写入，用于场域溯源）
  challengeId: string;
  board: BoardId;
  signalType: string;
  rawText: string;
  rawHash: string;             // 原文哈希（cyrb53）
  translation: Translation | null;
  gate: GateResult | null;     // 入账的是“脱敏后”的 GateResult
  correctsSeq: number | null; // 仅 correction：指向被纠正条目
  prevHash: string;           // 前一条 hash，创世为 'GENESIS'
  hash: string;                // 对“去掉 hash 后的其余字段”求哈希
}
interface Ledger { version: 1; createdAt: string; entries: LedgerEntry[]; }
```

### 3.5 排行榜与成就

`aggregateLeaderboard(ledger)` 返回：

```ts
{
  contributors: Array<{
    contributor: string; total: number; verified: number;
    boards: Record<BoardId, number>;   // 仅统计已验证
    fields: Record<FieldId, number>;    // 仅统计已验证的场域来源
    challenges: number;
  }>, // 按 verified 降序、再按 total 降序
  boards: Array<{ board: BoardId; total: number; verified: number }>,
  fields: Array<{ field: FieldId; total: number; verified: number }>, // 场域来源验证率
  verifiedCount: number;
  totalContributions: number; // 仅 kind==='contribution'，不含纠错
}
```

注意 `total` 统计所有贡献（含未通过），`verified` 只统计 `gate.passed === true`；这正是“留痕但不计分”的实现。

`achievements.js` 是纯函数：`computeAchievementContext(ledger)` 从账本派生 `{total, verified, corrections, boardsVerified, fieldsVerified, gateTypesVerified, challengesTouched}`，`deriveAchievements(ledger)` 据此返回 9 枚徽章的 `{...badge, current, unlocked, progress}`。徽章只作本地鼓励，不参与闸门。

---

## 4. 六类闸门的数学定义

所有闸门都在**隐藏标签 / 隐藏测试集**上计算；前端演示中数据随包发布（见 §7）。分类/异常类统一用混淆矩阵 \(TP,FP,FN,TN\) 计算

\[
P=\frac{TP}{TP+FP},\quad R=\frac{TP}{TP+FN},\quad F_1=\frac{2PR}{P+R},\quad Acc=\frac{TP+TN}{N}.
\]

### 4.1 异常检测：`anomaly-f1`

工件 `{kind:'anomaly-rule', ruleType:'high'|'low'|'band', threshold?, lo?, hi?}`，对 240 点时序逐点预测：

- `high`：\(value>T\)；`low`：\(value<T\)；`band`：\(value<lo\ \lor\ value>hi\)。

通过条件（预注册）：

\[
F_1 \ge 0.80 \quad\text{且}\quad F_1 \ge F_{1,\text{baseline}}+0.05.
\]

基线是朴素规则 `value > 13.2`（只抓偏高，漏掉偏低异常），\(F_{1,\text{baseline}}\approx0.667\)。`gridOracle` 在 \([min,max]\) 上以 0.25 步长搜索最优双侧区间，给出 \(F_{1,\text{oracle}}\approx0.963\)（约 `lo=7.18, hi=12.68`）作为“可达上限”参照，**不参与通过判定**。演示值：双侧 `lo=7.2, hi=13.2` → \(P=1.000,R=0.857,F_1=0.923,Acc=0.992\)，通过。

### 4.2 规则分类：`classify-rule`（farm / student）

工件 `{kind:'classify-rule', combine:'and'|'or', conditions:[{key,op,value}]}`。对每行按 `conditions` 逐条比较，再用 `combine` 组合布尔预测，与隐藏标签算 \(P/R/F_1/Acc\) 与混淆矩阵。通过条件与 4.1 相同：

\[
F_1 \ge 0.80 \quad\text{且}\quad F_1 \ge F_{1,\text{baseline}}+0.05.
\]

- **farm-disease**（160 棚样本，正例 54）：参考规则 `hum>76 且 spot>5` → \(F_1=0.868\)（\(P=0.885,R=0.852,Acc=0.912\)，混淆 TP46/FN8/FP6/TN100）；朴素基线 `hum>85` → \(F_1=0.549\)；oracle 上限 0.868。
- **student-risk**（160 学生，正例 53）：参考规则 `att<78 且 hw<62` → \(F_1=0.845\)（\(P=0.932,R=0.774,Acc=0.906\)）；朴素基线 `att<68` → \(F_1=0.557\)。

`oracle` 由 `gridClassifyOracle` 网格搜索并与 `referenceRule` 取较大者，保证“上限”不低于已知参考解；oracle 属答案侧，按 §3.3 脱敏。

### 4.3 回归预测：`ols-mae`

工件 `{kind:'ols', features:('x1'|'x2'|'x3')[]}`。数据 120 行，前 90 行训练、后 30 行测试；真值生成：

\[
y = 2.0\,x_1 + 1.5\,x_2 + 0.0\,x_3 + \varepsilon,\quad \varepsilon\sim U(-1.2,1.2).
\]

在训练集上用正规方程 \(\hat\beta=(X^\top X)^{-1}X^\top y\) 拟合（`olsFit`，含截距，高斯消元求解），在测试集计算

\[
\mathrm{MAE}=\frac1{30}\sum_{i=1}^{30}|y_i-\hat y_i|.
\]

基线为“用训练集均值做常数预测”的测试 MAE，约 `6.785`。通过条件：

\[
\mathrm{MAE} \le \mathrm{MAE}_{\text{baseline}}\times(1-0.15)
\]

即相对改善 ≥ 15%。演示值：选 `x1+x2` → `MAE≈0.655`，改善 `90.3%`，通过；只选干扰项 `x3`（系数为 0）→ `MAE≈6.733`，改善仅 `0.8%`，不通过。

### 4.4 Top-K 排序：`rank-topk`（delivery）

工件 `{kind:'rank-topk', topk:string[], order?:string[]}`。6 个候选因素的隐藏真实效应权重为

\[
w_{\text{shop}}=0.95>w_{\text{order}}=0.72>w_{\text{floor}}=0.60>w_{\text{rain}}=0.48>w_{\text{dist}}=0.35>w_{\text{traffic}}=0.28,
\]

故 `trueOrder=[shop,order,floor,rain,dist,traffic]`，`trueTop=[shop,order,floor]`。设用户选出的集合为 \(U\)（至多 \(K=3\) 个），则

\[
hits=|U\cap trueTop|,\quad precision=\frac{hits}{|U|},\quad recall=\frac{hits}{K}.
\]

通过条件（预注册）：\(hits\ge pass.topKHits=2\)。公开观测值（题目侧 `chart.items`，含归因噪声）为 order 8.94 / dist 7.42 / rain 6.48 / shop 5.83 / floor 4.91 / traffic 4.59，其排序与真实权重不一致；朴素按观测选 `[order,dist,rain]` 仅命中 1/3，骑手经验选 `[shop,order,floor]` 命中 3/3。

> **预留字段说明**：`pass.spearman=0.5` 与 `metrics.spearman` 是为“完整排序一致性”预留的；仅当 artifact 提供与候选等长的完整 `order` 时才计算 Spearman 秩相关（无并列简式 \(1-\frac{6\sum d_i^2}{n(n^2-1)}\)）。**当前通过判定只使用 `hits >= topKHits`，Spearman 不参与 pass/fail**，审计时勿误以为它已生效。

### 4.5 数值估计：`estimate`（crowd）

工件 `{kind:'estimate', estimate:number}`。6×8=48 个网格，每格密度等级由固定种子 `20261302` 决定（低/中/高概率 0.5/0.3/0.2），每格人数分别在 `[8,20]`、`[25,45]`、`[55,90]` 均匀取整，累加得隐藏真值 \(T=1591\)（实跑值）。定义相对误差

\[
e=\frac{|\hat T-T|}{T},
\]

通过条件 \(e\le pass.relErr=0.20\)。两个参照：朴素基线 `baselineEstimate = high·128 + mid·26 + low·8`（≈2088，\(e\approx31.2\%\)，明显偏粗）；参考估计 `referenceEstimate = low·14 + mid·35 + high·72`（≈1594，\(e\approx0.2\%\)）。失败时真值与误差按 §3.3 删除，UI 只画“超标满红条 + 容忍线”，不显示可反推真值的数值。

### 4.6 精确匹配：`exact`（sequence / path）

工件 `{kind:'exact-answer', answer:number}`，经 `toNum` 归一化后与隐藏答案严格相等（不接受近似）。

- `sequence-puzzle`：数列 `2,6,12,20,30,?`，答案 `42`，解释 \(a_n=n(n+1)\)（相邻差 4,6,8,10,…）；
- `path-count`：3×3 格点（2×2 方格）只向右/向下，共走 4 步（2 右 2 下），答案 \(\binom{4}{2}=6\)，解释“共走 4 步（2 右 2 下），路径数 = C(4,2) = 6”。

原始 `evaluate` 的失败 `reason` 含正确答案，必须经 §3.3 脱敏后才能进入 UI / API。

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
| `signalfield.profile.v1` | localStorage | 场域身份 `{name, fields:FieldId[], role}` |
| `signalfield.onboarded.v1` | localStorage | 首次引导完成标记（`'1'`） |
| `signalfield.draft.v1` | sessionStorage | 跨刷新保留的当前草稿（提交→翻译→闸门） |

`loadLedger` 对损坏 JSON / 缺 `entries` 做了回退到空账本的容错；`loadCustomPacks` / `loadProfile` 对损坏 JSON 回退空数组 / 默认身份。`gateMode/gateEndpoint` 在 `main.js` 启动时经 `configureGate(settings)` 注入 `gate-service`，设置表单保存时也会即时配置。

---

## 6. 前端渲染与事件

- 所有用户文本经 `esc()` 转义后再插入模板，防止 XSS；
- 视图函数是纯字符串模板，事件在 `bind*` 中绑定到 `#app` 内的具体节点；
- 提交流程用 `sessionStorage` 草稿串联 `submit → translate → gate`，闸门通过后 `appendEntry → saveLedger → clearDraft → 跳转 #/ledger`；
- 失败闸门同样允许入账（标记 `未通过·不计分`），保证“总提交 / 已验证”与账本留痕语义一致；
- 提交时场域取 `d.field || profile.fields[0] || null`（显式选择优先）；场域下拉由 `preferredField` 预选“身份 ∩ 挑战 audience”；
- `viz.js` 用固定种子的公开数据渲染纯 SVG（line/scatter/heatmap）与 HTML（bars/sequence/gridpath/confusion/est-bar/rank-items），**不读取隐藏标签**；
- 样式为原生 CSS 设计系统（CSS 变量、`grid`/`flex`），断点 `@media (max-width:900px)`（详情侧栏下沉、筛选单列）、`760px`（表单单列、导航紧凑、成就统计单列、步骤条紧凑）、`420px`（Hero 统计 3 列网格、CTA 全宽），无 UI 框架、无构建。

### 6.1 闸门模式分发与服务端协议

`gate-service.js#evaluateGate(challenge, artifact, app)` 是视图层唯一入口：

- `local`（默认）：`await import('./gate-core.js')` 动态加载评测内核，缓存 `buildDatasets()`，合并 `app.customPacks` 的自定义数据集，**评测后经 `sanitizeGateResult(result, ch, {revealOracle:true})` 再返回 UI**；
- `server`：调用 `gate-remote.js#evaluateRemote`，**不回退本地**（服务端不可达时直接报错，避免静默泄漏到本地答案内核）；服务端返回的已是严格脱敏结果。

服务端 `gate-handler.mjs` 是框架无关的 Web Standard `Request/Response` 处理器：

| 方法/路径 | 行为 |
|---|---|
| `OPTIONS *` | CORS 预检，返回 `Access-Control-Allow-Origin: *` 等头 |
| `GET /api/health` | `{ok,service,version,challenges}` |
| `GET /api/challenges` | 仅公开元数据（白名单挑字段，不含 dataset/answer/系数/真实权重） |
| `POST /api/gate` | 入参 `{challengeId, artifact}`；校验后用 `gate-core.evaluate` 评测，再 `sanitizeGateResult(result, ch)`（默认严格，`revealOracle=false`）返回 |

状态码：未知挑战 `404`、坏 JSON / 缺 artifact `400`、评测异常 `422`、其它路径 `404`。`worker/index.js` 仅把 Cloudflare `fetch(request)` 转发给同一 handler；`server/dev-server.mjs` 用 Node `http` 把 IncomingMessage 适配成 Web Request，实现静态站与 API 同端口，便于无云凭证端到端验证。

### 6.2 挑战编辑器与挑战包契约

编辑器（`views-editor.js`）产出的挑战包是一个可序列化对象：

```ts
interface ChallengePack {
  challenge: Challenge;   // 公开元数据 + 字段 + 门槛（不含答案）
  dataset: object;        // 隐藏数据：exact={answer,explain}；anomaly={points,baselineRule}；ols={rows,trainN,features}
}
```

- **当前编辑器支持 3 种闸门**：`exact` / `anomaly-f1` / `ols-mae`；三种闸门各有“内置生成器 / 粘贴 CSV”两种数据来源；生成器产物在保存时**物化**进 `dataset`（服务端无需再跑生成器）；
- 保存前 `selfTest(pack)` 用参考解（exact 真值、anomaly 的 `oracleBand` 网格最优双侧规则、ols 全特征拟合）跑一遍 `gate-core.evaluate`，只有参考解通过才判定“门槛可达”；不可达时默认阻止保存，需勾选“仍要保存”；
- 保存写入 `signalfield.challenges.v1` 并经 `setCustomChallenges` 即时接入广场；导出为 `<id>.pack.json`，可粘贴进 `server/registry.mjs#CUSTOM_PACKS` 或设为 Worker `CUSTOM_PACKS` 环境变量后重新部署；
- `classify-rule` / `estimate` / `rank-topk` 三种新闸门的编辑器表单尚未实现（内置挑战已覆盖），扩展列入路线图。

---

## 7. 安全与威胁模型（当前客户端演示）

| 威胁 | 当前状态 | 生产化对策 |
|---|---|---|
| 答案键 / 真值被读取 | **本地演示模式仍随包发布**（`gate-core.js` 按需加载，可被读到）；**服务端模式已隐藏**：浏览器不下载 `gate-core.js`，答案只在 `server/` 与 Worker | 默认 Pages 仍是本地模式；要真正隐藏须部署 Worker 并切到 server 模式，生产用独立隐藏测试集 |
| 失败响应枚举答案 | 本地与服务端统一经 `sanitizeGateResult`：exact 失败删 `correct/explain`、estimate 失败删真值与全部误差、rank 失败删 `trueTop`；`/api/challenges` 不回传答案；输入框 placeholder 不含参考数值防锚定 | 服务端限流、失败次数退避、答案空间加熵、审计异常枚举 |
| 失败页被“提示”出答案 | v0.3 前本地分支曾绕过脱敏（直接返回 `evaluate` 原始结果），已修复并加“本地 gate-service 接线 + 脱敏后视图渲染”回归测试 | 保持“任何 UI/API 结果必经 sanitize”的单一入口与测试守护 |
| 篡改账本 | 哈希链可检出**无意/简单**篡改 | 服务端账本 + Ed25519 签名 + 只追加存储 |
| 伪造贡献者身份 | 昵称/场域自填，无认证 | 账号体系 / 钱包签名 / 可验证时间戳 |
| 重放 / 刷量 | 无速率限制 | 服务端限流、人机校验、幂等键 |
| XSS | 渲染前 `esc()` 转义；无 `innerHTML` 插入未转义用户内容 | 保持转义，加 CSP |
| LLM 密钥泄漏 | 仅存本机 localStorage，随请求发往用户自配 API Base | 生产环境改为服务端代理，密钥不落客户端 |
| 自定义挑战包泄漏答案 | 导出包含答案，仅存本机或放入部署侧 `server/registry.mjs`；不进前端静态产物 | 公开题库只发布 `challenge` 元数据，数据集走私有 registry/鉴权 |
| 隐私 | 账本/设置/场域身份不出本机；可选 LLM 会外发用户填写内容 | 明确隐私政策，服务端最小化采集 |

---

## 8. 测试

```bash
npm test
```

- `tests/run-tests.mjs`：**26 个单测**，覆盖六闸门数值与通过/失败、本地翻译器、哈希链（含篡改检出）、纠错不改写原条目、排行榜（含场域聚合）只计已验证、`sanitizeGateResult` 各闸门失败不剧透与本地 `revealOracle` 差异、8 挑战公开元数据完整性、placeholder 不得含“如<数字>”、可视化模型无 undefined/NaN；
- `tests/smoke-views.mjs`：**50 项视图渲染**，覆盖 8 个挑战的提交/详情页、全部闸门的翻译与结果页、账本/排行/成就/研究设计/关于/编辑器、自定义门槛，以及“走真实 `gate-service` 本地链路、脱敏后再渲染 gate 视图”的 5 个回归用例（4 失败不剧透 + 1 通过仍揭示）；
- `tests/server-gate.test.mjs`：**20 项**，覆盖 health/CORS、`/api/challenges` 白名单不泄漏答案与数据集、六闸门通过/失败、estimate/rank/exact 失败防枚举、400/404、自定义包注入，以及“本地 `gate-service` 分支也脱敏”的 async 接线测试；
- `tests/editor-pack.test.mjs`：**5 项**，覆盖编辑器生成器点数/异常数、三种闸门默认门槛可达、过高门槛被识别为不可达。

浏览器端已做真实 E2E（本地静态服务器 + 无头浏览器，含 390px 移动视口）：① 首次场域引导与 profile 持久化；② 首页筛选/搜索/空状态；③ farm 详情页故事/散点图/场域匹配/信号墙；④ 完整“提交→翻译（工件可编辑）→闸门→入账→信号墙”，覆盖 classify/rank/estimate/exact 的通过与失败；⑤ 失败页不剧透（path 错答全页无答案 6 与 C(4,2)，答对后才揭示）、estimate 失败红条、rank 失败无 ★；⑥ 成就页 9 徽章与进度、排行榜三表（含场域来源）、账本“一线观察”文案；⑦ 390px 下首页/详情/提交均无横向溢出；全程控制台零错误。

> 浏览器 E2E 期间发现 `python3 -m http.server` 不发 `Cache-Control`，ES Module 会被启发式强缓存（`transferSize=0`），导致“改了代码但浏览器跑旧模块”的假象；验证时需用 CDP `Network.setCacheDisabled` + `Page.reload(ignoreCache)` 或换发 `no-store` 的静态服务器。这是测试环境问题，不影响 GitHub Pages 新部署。

---

## 9. 生产化改造顺序

1. **服务端闸门（代码已就绪，待部署）**：`server/gate-handler.mjs` + `worker/` 已把评测与隐藏测试集搬到 API，前端只提交 artifact、拿回严格脱敏 `GateResult`；剩余动作是用真实 Cloudflare/Vercel 账号部署、配置域名与限流；
2. **答案保密路线 B**：把含答案的数据集移出 public 仓库（私有 registry / 服务端环境变量），前端切 server 模式，配合独立隐藏测试集与失败退避；
3. **服务端账本**：只追加数据库 + 哈希链（或 Merkle 树）+ 签名，前端只读；
4. **身份与署名**：账号 / 钱包签名，贡献者与 AI agent、模型版本同时署名（对齐 Left to Solve 的公开记录规范）；
5. **挑战编辑器扩展**：在现有 exact/anomaly/ols 基础上补齐 `classify-rule` / `estimate` / `rank-topk` 的表单、生成器、自测与导出，再做服务端在线发布/版本管理与私有数据集注入；
6. **真实实验**：按 `#/prereg` 的三臂设计招募，回收数据并做预注册分析；
7. **agent 对接**：把翻译环节接到 Claude Code / Codex / Gemini CLI 等运行时，保留同一套闸门与账本契约。
