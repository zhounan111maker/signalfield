// src/gate-core.js
// 【含答案的评测内核 · 服务端/本地演示专用】
// 这里放隐藏数据集、真值与闸门评测。它是同构纯逻辑（无 DOM / 无 fetch），
// 同时被：① Node 测试；② Cloudflare/Vercel 服务端 handler；③ 本地演示模式的动态 import 使用。
// 安全边界：在“服务端闸门模式”下，客户端绝不 import 本模块，因此答案不会进入浏览器包。
import { mulberry32 } from './engine.js';

/* ============================ 种子数据集（含隐藏标签/真值） ============================ */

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

/* ============================ 闸门评测 ============================ */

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

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function evaluate(challenge, artifact, datasets) {
  const ds = datasets[challenge.datasetKey];
  if (!ds) return { passed: false, reason: `缺少数据集 ${challenge.datasetKey}` };
  if (challenge.gate === 'anomaly-f1') return evalAnomaly(artifact, ds, challenge);
  if (challenge.gate === 'ols-mae') return evalOLS(artifact, ds, challenge);
  if (challenge.gate === 'exact') return evalExact(artifact, ds, challenge);
  return { passed: false, reason: '未知闸门类型' };
}

// 自定义挑战包：pack = { challenge, dataset }
export function evaluatePack(pack, artifact) {
  const datasets = { [pack.challenge.datasetKey]: pack.dataset };
  return evaluate(pack.challenge, artifact, datasets);
}

/* ============================ 服务端脱敏 ============================ */
// 服务端返回前剥离任何可能泄露隐藏答案/标签的字段。
// 精确题失败时绝不回传 correct/explain（否则可被枚举答案）；成功时才给解释。
export function sanitizeGateResult(result, challenge) {
  const out = JSON.parse(JSON.stringify(result));
  if (challenge.gate === 'exact' && !out.passed) {
    if (out.metrics) delete out.metrics.correct;
    delete out.explain;
    out.reason = '答案不正确（服务端不回传正确答案，防止枚举）';
  }
  // 任何闸门都不允许把原始数据集/逐点标签带出
  delete out.dataset;
  // oracle 网格搜出的最优规则/上限由隐藏标签推导，属答案侧信息，服务端不回传（本地演示仍显示）
  delete out.oracle;
  return out;
}
