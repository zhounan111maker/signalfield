// src/engine.js
// SignalField 核心引擎（纯 ES Module，无 DOM / 无 localStorage）。
// 浏览器与 Node 测试共用同一份逻辑：种子数据、确定性翻译器、验证闸门、哈希链账本。
// 诚实边界：这是客户端演示，答案键随包发布；生产环境的闸门应替换为服务端隐藏评测。

export const VERSION = '0.1.0';

/* ============================ 确定性随机 ============================ */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ====================== 完整性哈希（非密码学安全） ====================== */
// cyrb53：同步、无依赖、跨浏览器/Node 一致。仅用于账本防篡改自检，不用于安全签名。
export function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function hashObject(obj) {
  return cyrb53(JSON.stringify(obj)).toString(16).padStart(13, '0');
}

/* ============================ 种子数据集 ============================ */

// 挑战 1：水质传感器异常检测（场域观察 → 阈值规则 → F1 闸门）
function buildAnomalyDataset() {
  const rnd = mulberry32(20261212);
  const N = 240;
  const anomalyIdx = new Set();
  while (anomalyIdx.size < 14) anomalyIdx.add(24 + Math.floor(rnd() * (N - 48)));
  const points = [];
  for (let t = 0; t < N; t++) {
    const base = 10 + 2.2 * Math.sin(t / 11) + 0.35 * Math.sin(t / 3.7);
    const noise = (rnd() - 0.5) * 0.9;
    let v = base + noise;
    let label = 0;
    if (anomalyIdx.has(t)) {
      const high = rnd() > 0.35;
      v += high ? 3.6 + rnd() * 2.2 : -(3.2 + rnd() * 1.8);
      label = 1;
    }
    points.push({ t, value: +v.toFixed(3), anomaly: label });
  }
  return {
    id: 'anomaly-sensor',
    name: '水质传感器时序（240 点，14 个植入异常）',
    points,
    baselineRule: { kind: 'anomaly-rule', ruleType: 'high', threshold: 13.2 },
  };
}

// 挑战 2：城市能耗回归（跨域因果假设 → 特征子集 → OLS / MAE 闸门）
function buildPredictionDataset() {
  const rnd = mulberry32(777);
  const N = 120, trainN = 90;
  const rows = [];
  for (let i = 0; i < N; i++) {
    const x1 = +(rnd() * 10).toFixed(3); // 气温（真信号）
    const x2 = +(rnd() * 10).toFixed(3); // 节假日（真信号）
    const x3 = +(rnd() * 10).toFixed(3); // 人流量（干扰项，系数 0）
    const y = 2.0 * x1 + 1.5 * x2 + 0.0 * x3 + (rnd() - 0.5) * 2.4;
    rows.push({ x1, x2, x3, y: +y.toFixed(3) });
  }
  return {
    id: 'predict-drivers',
    name: '城市能耗回归（120 行，前 90 训练 / 后 30 测试）',
    rows, trainN,
    features: [
      { key: 'x1', label: '气温' },
      { key: 'x2', label: '节假日' },
      { key: 'x3', label: '人流量（干扰项）' },
    ],
  };
}

// 挑战 3：数列谜题（跨域类比 → 形式答案 → 精确匹配闸门）
const PUZZLES = [
  { id: 'seq1', prompt: '2, 6, 12, 20, 30, ?', answer: 42, explain: '第 n 项 = n(n+1)：2, 6, 12, 20, 30, 42' },
  { id: 'seq2', prompt: '1, 1, 2, 3, 5, 8, ?', answer: 13, explain: '斐波那契数列：13' },
];

export function buildDatasets() {
  return {
    anomaly: buildAnomalyDataset(),
    prediction: buildPredictionDataset(),
    puzzle: PUZZLES[0],
  };
}

/* ============================ 挑战定义（板块） ============================ */
export const BOARDS = {
  field: { id: 'field', label: '场域观察', color: '#0ca678', desc: '来自一线现场的模式、异常与需求' },
  analogy: { id: 'analogy', label: '跨域类比', color: '#3b5bdb', desc: '把一个场域的结构映射到研究场域' },
  formal: { id: 'formal', label: '形式化', color: '#7048e8', desc: '把信号翻译成可被闸门检验的形式对象' },
};

export const CHALLENGES = [
  {
    id: 'anomaly-sensor',
    board: 'field',
    title: '夜间水质传感器：异常阈值该怎么定？',
    signalTypes: ['field_observation', 'anomaly_clue'],
    gate: 'anomaly-f1',
    datasetKey: 'anomaly',
    summary: '值班人员发现夜间读数偶发跳变。你的现场观察，能否翻译成一条可被 F1 检验的异常规则？',
    brief: '数据是一段 240 点的传感器时序，其中植入了 14 个异常（既有偏高也有偏低）。朴素基线规则“仅当 value>13.2 报警”会漏掉偏低异常。请提交你主张的规则，闸门用隐藏标签计算精确率/召回率/F1。',
    fields: [
      { key: 'ruleType', label: '你主张的异常规则', type: 'select', options: [
        { v: 'high', l: '仅偏高：value > T' },
        { v: 'low', l: '仅偏低：value < T' },
        { v: 'band', l: '双侧区间：value < lo 或 value > hi' },
      ] },
      { key: 'threshold', label: '阈值 T（单侧）', type: 'number', placeholder: '如 13.0', showWhen: { ruleType: ['high', 'low'] } },
      { key: 'lo', label: '下界 lo（双侧）', type: 'number', placeholder: '如 7.5', showWhen: { ruleType: ['band'] } },
      { key: 'hi', label: '上界 hi（双侧）', type: 'number', placeholder: '如 13.0', showWhen: { ruleType: ['band'] } },
    ],
    pass: { f1: 0.8, beatBaseline: 0.05 },
    baselineNote: '朴素基线：value > 13.2（仅抓偏高）',
  },
  {
    id: 'predict-drivers',
    board: 'analogy',
    title: '城市能耗预测：哪些信号真正驱动需求？',
    signalTypes: ['cross_analogy', 'causal_hypothesis'],
    gate: 'ols-mae',
    datasetKey: 'prediction',
    summary: '能耗与气温、节假日、人流量都相关，但其中一个是干扰项。你的因果假设，能否选出真正进入模型的特征？',
    brief: '120 行数据，前 90 行训练、后 30 行隐藏测试。真实生成式为 y = 2.0·气温 + 1.5·节假日 + 0·人流量 + 噪声。请选择你认为应进入线性模型的特征，闸门在训练集上拟合 OLS、在测试集上计算 MAE，并与“只用训练均值预测”的基线比较。',
    fields: [
      { key: 'features', label: '你认为进入模型的特征（可多选）', type: 'multiselect', options: [
        { v: 'x1', l: '气温' }, { v: 'x2', l: '节假日' }, { v: 'x3', l: '人流量（干扰项）' },
      ] },
    ],
    pass: { improvement: 0.15 },
    baselineNote: '基线：训练集均值预测（MAE 基线）',
  },
  {
    id: 'sequence-puzzle',
    board: 'formal',
    title: '跨域类比：把“相邻项差递增”翻译成下一项',
    signalTypes: ['cross_analogy', 'formal_answer'],
    gate: 'exact',
    datasetKey: 'puzzle',
    summary: '一个数列谜题。你的类比与形式化答案，能否通过精确匹配闸门？',
    brief: '观察数列 2, 6, 12, 20, 30, ?，把你从其他场域借来的结构（如“相邻差为 4,6,8,10…”）翻译成一个确定答案。闸门做精确匹配。',
    fields: [
      { key: 'answer', label: '你的答案（整数）', type: 'number', placeholder: '如 42' },
    ],
    pass: { exact: true },
    baselineNote: '基线：无（精确匹配）',
  },
];

export function getChallenge(id) { return CHALLENGES.find((c) => c.id === id); }

/* ============================ 工具函数 ============================ */
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function extractNumber(text, re) {
  const m = String(text || '').match(re);
  return m ? toNum(m[1]) : null;
}
function extractLastNumber(text) {
  const nums = String(text || '').match(/-?\d+(?:\.\d+)?/g);
  return nums && nums.length ? toNum(nums[nums.length - 1]) : null;
}
function inferRuleType(text) {
  const t = String(text || '');
  const hasHigh = /(高|超过|高于|大于|>|上限|跳升|飙升)/.test(t);
  const hasLow = /(低|低于|小于|<|下限|骤降|下跌)/.test(t);
  if (hasHigh && hasLow) return 'band';
  if (hasLow) return 'low';
  return 'high';
}
function inferFeatures(text, options) {
  const t = String(text || '');
  const out = [];
  for (const o of options) {
    const label = o.l;
    const key = o.v;
    const alias = { x1: ['气温', '温度', 'x1'], x2: ['节假日', '假期', 'x2'], x3: ['人流', '客流', 'x3'] }[key] || [key];
    if (alias.some((a) => t.includes(a))) out.push(key);
  }
  return out;
}

/* ============================ 本地确定性翻译器 ============================ */
// 把朴素信号翻译成“结构化假设 + 可被闸门执行的工件”。保留原文与溯源，不篡改。
export function translateSignal(challenge, input) {
  const text = (input.rawText || '').trim();
  const f = input.fields || {};
  let artifact = null;
  let hypothesis = '';

  if (challenge.gate === 'anomaly-f1') {
    const ruleType = f.ruleType || inferRuleType(text);
    const threshold = toNum(f.threshold) ?? extractNumber(text, /(?:阈值|超过|高于|大于|>|≥)\s*(-?\d+(?:\.\d+)?)/);
    const lo = toNum(f.lo) ?? extractNumber(text, /(?:下界|下限|低于|<)\s*(-?\d+(?:\.\d+)?)/);
    const hi = toNum(f.hi) ?? extractNumber(text, /(?:上界|上限|高于|>)\s*(-?\d+(?:\.\d+)?)/);
    artifact = { kind: 'anomaly-rule', ruleType, threshold, lo, hi };
    if (ruleType === 'band') {
      hypothesis = `双侧区间规则：value < ${lo ?? '?'} 或 value > ${hi ?? '?'} 判为异常（来自你的场域观察）。`;
    } else if (ruleType === 'low') {
      hypothesis = `单侧偏低规则：value < ${threshold ?? '?'} 判为异常。`;
    } else {
      hypothesis = `单侧偏高规则：value > ${threshold ?? '?'} 判为异常。`;
    }
  } else if (challenge.gate === 'ols-mae') {
    let features = Array.isArray(f.features) ? f.features.slice() : inferFeatures(text, challenge.fields[0].options);
    features = features.filter((k) => ['x1', 'x2', 'x3'].includes(k));
    artifact = { kind: 'ols', features };
    const labels = features.map((k) => challenge.fields[0].options.find((o) => o.v === k)?.l || k).join('、') || '（空）';
    hypothesis = `因果假设：进入线性模型的特征为【${labels}】；闸门在训练集拟合 OLS，在隐藏测试集评估 MAE。`;
  } else if (challenge.gate === 'exact') {
    const answer = toNum(f.answer) ?? extractLastNumber(text);
    artifact = { kind: 'exact-answer', answer };
    hypothesis = `形式化答案：${answer === null ? '（未能从信号中解析出数字，请在结构化字段填写）' : answer}。`;
  }

  return {
    hypothesis,
    artifact,
    method: 'local-rule',
    translatedAt: new Date().toISOString(),
    sourceText: text,
  };
}

// 可选：OpenAI 兼容 LLM 翻译器。无 key / 失败时回退本地引擎，绝不硬编码密钥。
export async function translateWithLLM(challenge, input, settings) {
  const local = translateSignal(challenge, input);
  if (!settings || !settings.apiBase || !settings.apiKey || !settings.model) return local;
  try {
    const sys = '你是“跨场域信号翻译器”。把普通人的朴素信号翻译成严格 JSON：{"hypothesis":string,"artifact":object}。'
      + 'artifact 必须符合该挑战的 schema，不要编造数据。只输出 JSON。';
    const user = JSON.stringify({ challenge: { id: challenge.id, title: challenge.title, gate: challenge.gate, fields: challenge.fields }, input });
    const res = await fetch(`${settings.apiBase.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
      body: JSON.stringify({
        model: settings.model, temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const parsed = JSON.parse(data.choices[0].message.content);
    if (!parsed.artifact || typeof parsed.hypothesis !== 'string') throw new Error('LLM 返回缺少字段');
    return { ...local, hypothesis: parsed.hypothesis, artifact: parsed.artifact, method: 'llm', model: settings.model, llmError: null };
  } catch (e) {
    return { ...local, method: 'local-rule-fallback', llmError: String(e && e.message || e) };
  }
}

/* ============================ 验证闸门 ============================ */
function applyAnomalyRule(rule, value) {
  if (rule.ruleType === 'high') return rule.threshold !== null && value > rule.threshold ? 1 : 0;
  if (rule.ruleType === 'low') return rule.threshold !== null && value < rule.threshold ? 1 : 0;
  if (rule.ruleType === 'band') {
    const lo = rule.lo, hi = rule.hi;
    if (lo === null || hi === null) return 0;
    return value < lo || value > hi ? 1 : 0;
  }
  return 0;
}
function prf(pred, label) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (let i = 0; i < pred.length; i++) {
    if (pred[i] === 1 && label[i] === 1) tp++;
    else if (pred[i] === 1 && label[i] === 0) fp++;
    else if (pred[i] === 0 && label[i] === 1) fn++;
    else tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
  const accuracy = (tp + tn) / pred.length;
  return { tp, fp, fn, tn, precision, recall, f1, accuracy };
}
function gridOracle(points) {
  let best = { f1: -1, rule: null };
  const vals = points.map((p) => p.value);
  const loMin = Math.min(...vals), hiMax = Math.max(...vals);
  for (let lo = loMin; lo <= hiMax; lo += 0.25) {
    for (let hi = lo + 0.5; hi <= hiMax; hi += 0.25) {
      const pred = points.map((p) => (p.value < lo || p.value > hi ? 1 : 0));
      const m = prf(pred, points.map((p) => p.anomaly));
      if (m.f1 > best.f1) best = { f1: m.f1, rule: { kind: 'anomaly-rule', ruleType: 'band', lo: +lo.toFixed(2), hi: +hi.toFixed(2) } };
    }
  }
  return best;
}
function evalAnomaly(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'anomaly-rule') return { passed: false, reason: '工件不是异常规则' };
  const labels = ds.points.map((p) => p.anomaly);
  const pred = ds.points.map((p) => applyAnomalyRule(artifact, p.value));
  const m = prf(pred, labels);
  const basePred = ds.points.map((p) => applyAnomalyRule(ds.baselineRule, p.value));
  const base = prf(basePred, labels);
  const oracle = gridOracle(ds.points);
  const passed = m.f1 >= challenge.pass.f1 && m.f1 >= base.f1 + challenge.pass.beatBaseline;
  const margin = m.f1 - base.f1;
  const relativeThreshold = base.f1 + challenge.pass.beatBaseline;
  return {
    gate: 'anomaly-f1', passed,
    metrics: { precision: +m.precision.toFixed(3), recall: +m.recall.toFixed(3), f1: +m.f1.toFixed(3), accuracy: +m.accuracy.toFixed(3) },
    baseline: { f1: +base.f1.toFixed(3), precision: +base.precision.toFixed(3), recall: +base.recall.toFixed(3) },
    oracle: { f1: +oracle.f1.toFixed(3), rule: oracle.rule },
    threshold: challenge.pass,
    reason: passed
      ? `F1=${m.f1.toFixed(3)} ≥ 绝对门槛 ${challenge.pass.f1}；且高于基线 F1=${base.f1.toFixed(3)} 达 ${margin.toFixed(3)}（要求高出 ≥${challenge.pass.beatBaseline}，即相对门槛 ${relativeThreshold.toFixed(3)}）`
      : `F1=${m.f1.toFixed(3)} 未通过：需同时满足 F1≥${challenge.pass.f1} 与 F1≥基线 ${base.f1.toFixed(3)}+${challenge.pass.beatBaseline}=${relativeThreshold.toFixed(3)}（当前相对基线差值 ${margin.toFixed(3)}）`,
  };
}

// 高斯消元解线性方程组 A x = b
function solveLinear(A, b) {
  const n = A.length;
  const M = A.map((row, i) => row.concat(b[i]));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const pivVal = M[col][col];
    if (Math.abs(pivVal) < 1e-10) throw new Error('奇异矩阵');
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col] / pivVal;
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
function olsFit(rows, featureKeys) {
  const X = rows.map((r) => [1, ...featureKeys.map((k) => r[k])]);
  const y = rows.map((r) => r.y);
  const p = X[0].length;
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < p; a++) {
      Xty[a] += X[i][a] * y[i];
      for (let b = 0; b < p; b++) XtX[a][b] += X[i][a] * X[i][b];
    }
  }
  return solveLinear(XtX, Xty);
}
function evalOLS(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'ols') return { passed: false, reason: '工件不是 OLS 模型' };
  const features = artifact.features || [];
  if (features.length === 0) return { passed: false, reason: '未选择任何特征' };
  const train = ds.rows.slice(0, ds.trainN);
  const test = ds.rows.slice(ds.trainN);
  let coef;
  try { coef = olsFit(train, features); } catch (e) { return { passed: false, reason: `拟合失败：${e.message}` }; }
  const pred = test.map((r) => coef[0] + features.reduce((s, k, i) => s + coef[i + 1] * r[k], 0));
  const mae = pred.reduce((s, p, i) => s + Math.abs(p - test[i].y), 0) / test.length;
  const trainMean = train.reduce((s, r) => s + r.y, 0) / train.length;
  const baseMae = test.reduce((s, r) => s + Math.abs(trainMean - r.y), 0) / test.length;
  const passed = mae <= baseMae * (1 - challenge.pass.improvement);
  return {
    gate: 'ols-mae', passed,
    metrics: { mae: +mae.toFixed(3), baselineMae: +baseMae.toFixed(3), improvement: +((1 - mae / baseMae)).toFixed(3) },
    coefficients: coef.map((c) => +c.toFixed(3)),
    features,
    threshold: challenge.pass,
    reason: passed
      ? `MAE=${mae.toFixed(3)}，较基线 ${baseMae.toFixed(3)} 改善 ${(100 * (1 - mae / baseMae)).toFixed(1)}% ≥ ${100 * challenge.pass.improvement}%`
      : `MAE=${mae.toFixed(3)}，仅改善 ${(100 * (1 - mae / baseMae)).toFixed(1)}%，未达 ${100 * challenge.pass.improvement}%`,
  };
}
function evalExact(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'exact-answer') return { passed: false, reason: '工件不是答案' };
  const answer = toNum(artifact.answer);
  const passed = answer !== null && answer === ds.answer;
  return {
    gate: 'exact', passed,
    metrics: { submitted: answer, correct: ds.answer },
    explain: ds.explain,
    reason: passed ? `答案正确：${ds.answer}` : `答案 ${answer} 不正确；正确答案 ${ds.answer}（${ds.explain}）`,
  };
}

export function evaluate(challenge, artifact, datasets) {
  if (challenge.gate === 'anomaly-f1') return evalAnomaly(artifact, datasets.anomaly, challenge);
  if (challenge.gate === 'ols-mae') return evalOLS(artifact, datasets.prediction, challenge);
  if (challenge.gate === 'exact') return evalExact(artifact, datasets.puzzle, challenge);
  return { passed: false, reason: '未知闸门类型' };
}

/* ============================ 哈希链归属账本 ============================ */
export function createLedger() {
  return { version: 1, createdAt: new Date().toISOString(), entries: [] };
}
function seal(entry) {
  const { hash, ...rest } = entry;
  entry.hash = hashObject(rest);
  return entry;
}
export function appendEntry(ledger, input) {
  const prev = ledger.entries[ledger.entries.length - 1];
  const entry = seal({
    seq: ledger.entries.length + 1,
    ts: new Date().toISOString(),
    kind: 'contribution',
    contributor: input.contributor || 'anonymous',
    challengeId: input.challengeId,
    board: input.board,
    signalType: input.signalType,
    rawText: input.rawText || '',
    rawHash: hashObject(input.rawText || ''),
    translation: input.translation || null,
    gate: input.gateResult || null,
    correctsSeq: null,
    prevHash: prev ? prev.hash : 'GENESIS',
  });
  ledger.entries.push(entry);
  return { ledger, entry };
}
export function appendCorrection(ledger, input) {
  const target = ledger.entries.find((e) => e.seq === input.correctsSeq);
  if (!target) throw new Error(`找不到被纠正的条目 seq=${input.correctsSeq}`);
  const prev = ledger.entries[ledger.entries.length - 1];
  const entry = seal({
    seq: ledger.entries.length + 1,
    ts: new Date().toISOString(),
    kind: 'correction',
    contributor: input.contributor || 'anonymous',
    challengeId: target.challengeId,
    board: target.board,
    signalType: 'correction',
    rawText: input.note || '',
    rawHash: hashObject(input.note || ''),
    translation: null,
    gate: null,
    correctsSeq: input.correctsSeq,
    prevHash: prev ? prev.hash : 'GENESIS',
  });
  ledger.entries.push(entry);
  return { ledger, entry };
}
export function verifyChain(ledger) {
  let prev = 'GENESIS';
  for (const e of ledger.entries) {
    if (e.prevHash !== prev) return { valid: false, brokenAt: e.seq, reason: 'prevHash 链接断裂' };
    const { hash, ...rest } = e;
    if (hashObject(rest) !== hash) return { valid: false, brokenAt: e.seq, reason: '条目内容哈希不匹配（可能被篡改）' };
    prev = e.hash;
  }
  return { valid: true, count: ledger.entries.length };
}

/* ============================ 排行榜聚合 ============================ */
export function aggregateLeaderboard(ledger) {
  const byContributor = new Map();
  const byBoard = new Map();
  let verifiedCount = 0;
  for (const e of ledger.entries) {
    if (e.kind !== 'contribution') continue;
    const passed = !!(e.gate && e.gate.passed);
    const c = e.contributor || 'anonymous';
    if (!byContributor.has(c)) byContributor.set(c, { contributor: c, total: 0, verified: 0, boards: {}, challenges: new Set() });
    const row = byContributor.get(c);
    row.total++;
    row.challenges.add(e.challengeId);
    if (passed) {
      row.verified++;
      row.boards[e.board] = (row.boards[e.board] || 0) + 1;
      verifiedCount++;
    }
    if (!byBoard.has(e.board)) byBoard.set(e.board, { board: e.board, total: 0, verified: 0 });
    const b = byBoard.get(e.board);
    b.total++;
    if (passed) b.verified++;
  }
  const contributors = [...byContributor.values()]
    .map((r) => ({ ...r, challenges: r.challenges.size }))
    .sort((a, b) => b.verified - a.verified || b.total - a.total);
  return { contributors, boards: [...byBoard.values()], verifiedCount, totalContributions: ledger.entries.filter((e) => e.kind === 'contribution').length };
}
