// src/engine.js
// SignalField 客户端安全核心（纯 ES Module，无 DOM / 无 localStorage）。
// 只包含：工具哈希、板块与挑战“公开元数据”、确定性翻译器、哈希链账本、排行榜。
// 【含答案的数据集与闸门评测】已移到 ./gate-core.js —— 服务端模式下客户端不加载它。
// 浏览器与 Node 测试共用本文件；gate-core 同构，可被 Cloudflare/Vercel handler 复用。

export const VERSION = '0.2.0';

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

/* ============================ 板块与挑战（公开元数据） ============================ */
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
    brief: '120 行数据，前 90 行训练、后 30 行隐藏测试。能耗与气温、节假日、人流量都可能相关，但其中至少一个特征在真实生成过程中系数为 0（纯干扰项），其余为真信号。请仅凭你的场域知识/跨域类比判断：哪些特征应进入线性模型？闸门在训练集拟合 OLS、在隐藏测试集计算 MAE，并与“只用训练均值预测”的基线比较。注意：题干不会告诉你哪个是干扰项。',
    fields: [
      { key: 'features', label: '你认为进入模型的特征（可多选）', type: 'multiselect', options: [
        { v: 'x1', l: '气温' }, { v: 'x2', l: '节假日' }, { v: 'x3', l: '人流量' },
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
      { key: 'answer', label: '你的答案（整数）', type: 'number', placeholder: '如 100' },
    ],
    pass: { exact: true },
    baselineNote: '基线：无（精确匹配）',
  },
];

// 运行时自定义挑战（来自挑战编辑器，localStorage 持久化）。
let _customChallenges = [];
export function setCustomChallenges(list) { _customChallenges = Array.isArray(list) ? list : []; }
export function allChallenges() { return [...CHALLENGES, ..._customChallenges]; }
export function getChallenge(id) {
  return CHALLENGES.find((c) => c.id === id) || _customChallenges.find((c) => c.id === id) || null;
}

/* ============================ 翻译器工具 ============================ */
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
