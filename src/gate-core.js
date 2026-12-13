// src/gate-core.js
// 【含答案的评测内核 · 服务端/本地演示专用】
// 这里放隐藏数据集、真值与闸门评测。它是同构纯逻辑（无 DOM / 无 fetch），
// 同时被：① Node 测试；② Cloudflare/Vercel 服务端 handler；③ 本地演示模式的动态 import 使用。
// 安全边界：在“服务端闸门模式”下，客户端绝不 import 本模块，因此答案不会进入浏览器包。
import { mulberry32, getChallenge } from './engine.js';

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

// 大棚病害：真值近似“高湿 AND 多斑”的矩形规则 + 少量标签噪声（贴合农户经验，规则可被检验）
function buildFarmDataset() {
  const rnd = mulberry32(20261301);
  const N = 160;
  const H0 = 76, S0 = 5; // 生成真值的两个阈值（答案侧，不进公开元数据）
  const rows = [];
  for (let i = 0; i < N; i++) {
    const hum = 55 + rnd() * 43;          // 55–98
    const spot = rnd() * 14;              // 0–14
    let disease = (hum > H0 && spot > S0) ? 1 : 0;
    if (rnd() < 0.08) disease = disease ? 0 : 1; // 8% 观测/标注噪声
    rows.push({ hum: +hum.toFixed(2), spot: +spot.toFixed(2), disease });
  }
  return {
    id: 'farm-disease',
    name: '大棚病害样本（160 个，隐藏病害标签）',
    labelKey: 'disease',
    features: [
      { key: 'hum', label: '空气湿度(%)' },
      { key: 'spot', label: '叶片斑点数(个)' },
    ],
    rows,
    // 朴素基线：只看湿度且阈值更严，会漏掉“湿度中等但斑点严重”的样本
    baselineRule: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: 85 }] },
    referenceRule: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: H0 }, { key: 'spot', op: '>', value: S0 }] },
  };
}

// 学业预警：真值近似“低出勤 AND 低作业”的矩形规则 + 少量噪声
function buildStudentDataset() {
  const rnd = mulberry32(20261303);
  const N = 160;
  const A0 = 78, H0 = 62; // 生成真值阈值（答案侧）
  const rows = [];
  for (let i = 0; i < N; i++) {
    const att = 40 + rnd() * 60;          // 40–100
    const hw = 30 + rnd() * 70;           // 30–100
    let risk = (att < A0 && hw < H0) ? 1 : 0;
    if (rnd() < 0.08) risk = risk ? 0 : 1;
    rows.push({ att: +att.toFixed(2), hw: +hw.toFixed(2), risk });
  }
  return {
    id: 'student-risk',
    name: '学生学业预警样本（160 名，隐藏预警标签）',
    labelKey: 'risk',
    features: [
      { key: 'att', label: '出勤率(%)' },
      { key: 'hw', label: '作业完成率(%)' },
    ],
    rows,
    // 朴素基线：只看出勤且阈值更严，漏掉“出勤尚可但作业断崖”的学生
    baselineRule: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'att', op: '<', value: 68 }] },
    referenceRule: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'att', op: '<', value: A0 }, { key: 'hw', op: '<', value: H0 }] },
  };
}

// 人流估计：6×8 密度网格，每格只有密度等级公开，精确人数隐藏
function buildCrowdDataset() {
  const rnd = mulberry32(20261302);
  const rowsN = 6, colsN = 8;
  const grid = [];
  let trueValue = 0;
  let low = 0, mid = 0, high = 0;
  for (let r = 0; r < rowsN; r++) {
    const row = [];
    for (let c = 0; c < colsN; c++) {
      const u = rnd();
      const level = u < 0.5 ? 0 : u < 0.8 ? 1 : 2; // 低/中/高
      let people;
      if (level === 0) { people = 8 + rnd() * 12; low++; }
      else if (level === 1) { people = 25 + rnd() * 20; mid++; }
      else { people = 55 + rnd() * 35; high++; }
      people = Math.round(people);
      trueValue += people;
      row.push({ level, people });
    }
    grid.push(row);
  }
  // 朴素基线：把高密度格按 128、中密度按 26、低密度按 8 粗估（系统性偏差，明显偏粗）
  const baselineEstimate = high * 128 + mid * 26 + low * 8;
  // 参考估计：用各等级期望人数（低14/中35/高72）
  const referenceEstimate = low * 14 + mid * 35 + high * 72;
  return {
    id: 'crowd-count',
    name: '集市人流密度网格（6×8，隐藏精确人数）',
    rowsN, colsN, grid,
    trueValue,
    baselineEstimate,
    referenceEstimate,
    levelMean: { 0: 14, 1: 35, 2: 72 },
  };
}

// 配送延误排序：6 因素，真实效应权重隐藏；公开观测值带噪声
function buildDeliveryDataset() {
  // 公开观测值来自 engine 中 challenge.chart.items（题目侧公开数据，单一数据源）；
  // 真实效应权重 weight 与 trueOrder 是答案侧，只存在于本模块。
  const ch = getChallenge('delivery-rank');
  const observedMap = Object.fromEntries((ch.chart?.items || []).map((i) => [i.id, i.value]));
  const items = [
    { id: 'rain', label: '雨天/湿滑', weight: 0.48 },
    { id: 'dist', label: '配送距离远', weight: 0.35 },
    { id: 'shop', label: '商家出餐慢', weight: 0.95 },
    { id: 'floor', label: '高楼层无电梯', weight: 0.60 },
    { id: 'order', label: '同时段单量密集', weight: 0.72 },
    { id: 'traffic', label: '红绿灯/路况拥堵', weight: 0.28 },
  ].map((it) => ({ ...it, observed: observedMap[it.id] ?? 0 }));
  const trueOrder = [...items].sort((a, b) => b.weight - a.weight).map((i) => i.id);
  return {
    id: 'delivery-rank',
    name: '配送延误因素（6 项，隐藏真实效应权重）',
    items,
    trueOrder,
    trueWeights: Object.fromEntries(items.map((i) => [i.id, i.weight])),
  };
}

const PATH_PUZZLE = {
  id: 'path',
  prompt: '3×3 格点，左上到右下，只向右/向下，路径数？',
  answer: 6,
  explain: '共走 4 步（2 右 2 下），路径数 = C(4,2) = 6。',
};

export function buildDatasets() {
  return {
    anomaly: buildAnomalyDataset(),
    prediction: buildPredictionDataset(),
    puzzle: PUZZLES[0],
    farm: buildFarmDataset(),
    student: buildStudentDataset(),
    crowd: buildCrowdDataset(),
    delivery: buildDeliveryDataset(),
    path: PATH_PUZZLE,
  };
}

/* ============================ 通用指标 ============================ */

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

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/* ============================ 异常检测 F1（时序） ============================ */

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
    confusion: { tp: m.tp, fp: m.fp, fn: m.fn, tn: m.tn },
    baseline: { f1: +base.f1.toFixed(3), precision: +base.precision.toFixed(3), recall: +base.recall.toFixed(3) },
    oracle: { f1: +oracle.f1.toFixed(3), rule: oracle.rule },
    threshold: challenge.pass,
    reason: passed
      ? `F1=${m.f1.toFixed(3)} ≥ 绝对门槛 ${challenge.pass.f1}；且高于基线 F1=${base.f1.toFixed(3)} 达 ${margin.toFixed(3)}（要求高出 ≥${challenge.pass.beatBaseline}，即相对门槛 ${relativeThreshold.toFixed(3)}）`
      : `F1=${m.f1.toFixed(3)} 未通过：需同时满足 F1≥${challenge.pass.f1} 与 F1≥基线 ${base.f1.toFixed(3)}+${challenge.pass.beatBaseline}=${relativeThreshold.toFixed(3)}（当前相对基线差值 ${margin.toFixed(3)}）`,
  };
}

/* ============================ 规则分类 F1（表格特征，多条件 AND/OR） ============================ */

function applyClassifyRule(rule, row) {
  const conds = Array.isArray(rule.conditions) ? rule.conditions : [];
  if (!conds.length) return 0;
  const results = conds.map((c) => {
    const v = row[c.key];
    if (v === null || v === undefined || !Number.isFinite(Number(v)) || c.value === null || c.value === undefined) return false;
    const x = Number(v), t = Number(c.value);
    if (c.op === '>') return x > t;
    if (c.op === '<') return x < t;
    if (c.op === '>=') return x >= t;
    if (c.op === '<=') return x <= t;
    return false;
  });
  return rule.combine === 'or' ? (results.some(Boolean) ? 1 : 0) : (results.every(Boolean) ? 1 : 0);
}

// 网格搜索两个特征的最优 AND/OR 阈值规则（本地演示 / 编辑器自测用，属答案侧）
function gridClassifyOracle(ds) {
  const rows = ds.rows;
  const labelKey = ds.labelKey;
  const [fa, fb] = ds.features.map((f) => f.key);
  const valsA = rows.map((r) => r[fa]);
  const valsB = rows.map((r) => r[fb]);
  const minA = Math.min(...valsA), maxA = Math.max(...valsA);
  const minB = Math.min(...valsB), maxB = Math.max(...valsB);
  // 方向：特征在“高值”时风险高用 '>'，在“低值”时风险高用 '<'。由基线规则推断方向。
  const dirA = ds.baselineRule.conditions[0]?.op === '<' ? '<' : '>';
  const dirB = dirA; // 两个特征同向（本平台案例均为“同向风险”）
  let best = { f1: -1, rule: null };
  const stepA = (maxA - minA) / 24, stepB = (maxB - minB) / 24;
  for (let a = minA; a <= maxA; a += stepA) {
    for (let b = minB; b <= maxB; b += stepB) {
      for (const combine of ['and', 'or']) {
        const rule = {
          kind: 'classify-rule', combine,
          conditions: [
            { key: fa, op: dirA, value: +a.toFixed(2) },
            { key: fb, op: dirB, value: +b.toFixed(2) },
          ],
        };
        const pred = rows.map((r) => applyClassifyRule(rule, r));
        const m = prf(pred, rows.map((r) => r[labelKey]));
        if (m.f1 > best.f1) best = { f1: m.f1, rule };
      }
    }
  }
  return best;
}

function evalClassify(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'classify-rule') return { passed: false, reason: '工件不是分类规则' };
  const rows = ds.rows;
  const labels = rows.map((r) => r[ds.labelKey]);
  const pred = rows.map((r) => applyClassifyRule(artifact, r));
  const m = prf(pred, labels);
  const basePred = rows.map((r) => applyClassifyRule(ds.baselineRule, r));
  const base = prf(basePred, labels);
  let oracle = gridClassifyOracle(ds);
  // 参考规则（生成真值阈值）也纳入 oracle 候选，保证“上限”不低于已知参考解，避免展示自相矛盾
  if (ds.referenceRule) {
    const refM = prf(rows.map((r) => applyClassifyRule(ds.referenceRule, r)), labels);
    if (refM.f1 > oracle.f1) oracle = { f1: +refM.f1.toFixed(3), rule: ds.referenceRule };
  }
  const passed = m.f1 >= challenge.pass.f1 && m.f1 >= base.f1 + challenge.pass.beatBaseline;
  const margin = m.f1 - base.f1;
  const relativeThreshold = base.f1 + challenge.pass.beatBaseline;
  return {
    gate: 'classify-rule', passed,
    metrics: { precision: +m.precision.toFixed(3), recall: +m.recall.toFixed(3), f1: +m.f1.toFixed(3), accuracy: +m.accuracy.toFixed(3) },
    confusion: { tp: m.tp, fp: m.fp, fn: m.fn, tn: m.tn },
    baseline: { f1: +base.f1.toFixed(3), precision: +base.precision.toFixed(3), recall: +base.recall.toFixed(3) },
    oracle: { f1: +oracle.f1.toFixed(3), rule: oracle.rule },
    threshold: challenge.pass,
    reason: passed
      ? `规则 F1=${m.f1.toFixed(3)} ≥ 门槛 ${challenge.pass.f1}，且高于基线 F1=${base.f1.toFixed(3)} 达 ${margin.toFixed(3)}（要求 ≥${challenge.pass.beatBaseline}）`
      : `规则 F1=${m.f1.toFixed(3)} 未通过：需 F1≥${challenge.pass.f1} 且高于基线 ${base.f1.toFixed(3)}+${challenge.pass.beatBaseline}=${relativeThreshold.toFixed(3)}（当前差值 ${margin.toFixed(3)}）`,
  };
}

/* ============================ 回归 OLS（MAE） ============================ */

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

/* ============================ Top-K 排序 ============================ */

// Spearman 秩相关（无并列时的简式 1 - 6Σd²/(n(n²-1))）
export function spearmanRank(orderA, orderB) {
  const n = orderA.length;
  if (n !== orderB.length || n < 2) return null;
  const rankB = new Map(orderB.map((id, i) => [id, i + 1]));
  const rankA = new Map(orderA.map((id, i) => [id, i + 1]));
  let sumD2 = 0;
  for (const id of orderA) {
    const d = (rankA.get(id) ?? 0) - (rankB.get(id) ?? 0);
    sumD2 += d * d;
  }
  return 1 - (6 * sumD2) / (n * (n * n - 1));
}

function evalRankTopK(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'rank-topk') return { passed: false, reason: '工件不是 Top-K 排序' };
  const topK = challenge.topK || 3;
  const trueOrder = ds.trueOrder;
  const trueTop = trueOrder.slice(0, topK);
  const userTop = (Array.isArray(artifact.topk) ? artifact.topk : []).slice(0, topK);
  if (userTop.length === 0) return { passed: false, reason: '未选择任何信号' };
  const hits = userTop.filter((id) => trueTop.includes(id)).length;
  const precision = hits / userTop.length;
  const recall = hits / topK;
  let spearman = null;
  if (Array.isArray(artifact.order) && artifact.order.length === trueOrder.length) {
    spearman = spearmanRank(artifact.order, trueOrder);
  }
  const need = challenge.pass.topKHits ?? 2;
  const passed = hits >= need;
  return {
    gate: 'rank-topk', passed,
    metrics: {
      hits, topK, need,
      precision: +precision.toFixed(3), recall: +recall.toFixed(3),
      ...(spearman !== null ? { spearman: +spearman.toFixed(3) } : {}),
    },
    userTop,
    trueTop,
    trueOrder,
    trueWeights: ds.trueWeights,
    threshold: challenge.pass,
    reason: passed
      ? `Top-${topK} 命中 ${hits}/${topK}（要求 ≥${need}），精确率 ${(precision * 100).toFixed(0)}%、召回 ${(recall * 100).toFixed(0)}%`
      : `Top-${topK} 仅命中 ${hits}/${topK}，未达 ≥${need}；请结合现场噪声与真实效应重新排序`,
  };
}

/* ============================ 数值估计 ============================ */

function evalEstimate(artifact, ds, challenge) {
  if (!artifact || artifact.kind !== 'estimate') return { passed: false, reason: '工件不是数值估计' };
  const est = toNum(artifact.estimate);
  if (est === null) return { passed: false, reason: '未提供估计值' };
  const trueV = ds.trueValue;
  const relErr = Math.abs(est - trueV) / trueV;
  const baseRel = Math.abs(ds.baselineEstimate - trueV) / trueV;
  const tol = challenge.pass.relErr ?? 0.2;
  const passed = relErr <= tol;
  return {
    gate: 'estimate', passed,
    metrics: {
      estimate: est,
      trueValue: trueV,
      relErr: +relErr.toFixed(4),
      relErrPct: +(relErr * 100).toFixed(1),
      baselineRelErr: +baseRel.toFixed(4),
      baselineRelErrPct: +(baseRel * 100).toFixed(1),
      tolerancePct: +(tol * 100).toFixed(0),
    },
    baseline: { estimate: ds.baselineEstimate, relErr: +baseRel.toFixed(4) },
    threshold: challenge.pass,
    reason: passed
      ? `估计 ${est} 与真值 ${trueV} 的相对误差 ${(relErr * 100).toFixed(1)}% ≤ 容忍 ${(tol * 100).toFixed(0)}%`
      : `估计 ${est} 的相对误差 ${(relErr * 100).toFixed(1)}% 超过容忍 ${(tol * 100).toFixed(0)}%（真值在通过后揭示）`,
  };
}

/* ============================ 精确匹配 ============================ */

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

/* ============================ 统一分发 ============================ */

export function evaluate(challenge, artifact, datasets) {
  const ds = datasets[challenge.datasetKey];
  if (!ds) return { passed: false, reason: `缺少数据集 ${challenge.datasetKey}` };
  if (challenge.gate === 'anomaly-f1') return evalAnomaly(artifact, ds, challenge);
  if (challenge.gate === 'classify-rule') return evalClassify(artifact, ds, challenge);
  if (challenge.gate === 'ols-mae') return evalOLS(artifact, ds, challenge);
  if (challenge.gate === 'rank-topk') return evalRankTopK(artifact, ds, challenge);
  if (challenge.gate === 'estimate') return evalEstimate(artifact, ds, challenge);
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
// 精确题/估计题失败时绝不回传正确值（防枚举）；排序题失败时不回传真实 Top-K/权重。
export function sanitizeGateResult(result, challenge, opts = {}) {
  const out = JSON.parse(JSON.stringify(result));
  // 本地演示模式（revealOracle）：通过后可看 oracle 上限作教学对照；服务端始终严格不回传。
  const revealOracle = opts.revealOracle === true;
  // 任何闸门都不允许把原始数据集/逐点标签带出
  delete out.dataset;
  // oracle 是由隐藏标签网格搜出的“最优规则”，属答案侧信息：
  //  - 服务端：任何时候都不下发（即使通过）；
  //  - 本地演示：仅在通过后作为上限对照保留；失败时也隐藏，避免失败即抄到参考答案。
  if (!revealOracle || !out.passed) delete out.oracle;

  if (challenge.gate === 'exact' && !out.passed) {
    if (out.metrics) delete out.metrics.correct;
    delete out.explain;
    out.reason = '答案不正确，未通过门槛（正确答案与解析将在通过后揭示）';
  }

  if (challenge.gate === 'estimate' && !out.passed) {
    if (out.metrics) {
      // relErr 与 relErrPct 是同一误差的两种表示，结合用户估计可反推真值，必须一并删除
      delete out.metrics.trueValue;
      delete out.metrics.relErr;
      delete out.metrics.relErrPct;
      delete out.metrics.baselineRelErr;
      delete out.metrics.baselineRelErrPct;
    }
    delete out.baseline;
    out.reason = '估计误差超过容忍范围，未通过（具体误差与真值将在通过后揭示）';
  }

  if (challenge.gate === 'rank-topk') {
    // 完整真实排序与权重始终不下发；失败时连真实 Top-K 也不回传（防枚举）
    delete out.trueOrder;
    delete out.trueWeights;
    if (!out.passed) delete out.trueTop;
  }

  // 分类/异常的混淆矩阵是聚合计数（TP/FP/FN/TN），可安全下发；逐点标签从不放入 result。
  return out;
}
