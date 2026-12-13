// tests/server-gate.test.mjs — 服务端闸门 handler 测试（Node 22 全局 Request/Response，无需起服务）。
import assert from 'node:assert/strict';
import { handleRequest } from '../server/gate-handler.mjs';

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

const BASE = 'http://gate.test';
function get(path) { return handleRequest(new Request(BASE + path, { method: 'GET' })); }
function post(path, obj, raw) {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  init.body = raw !== undefined ? raw : JSON.stringify(obj);
  return handleRequest(new Request(BASE + path, init));
}
async function json(res) { return res.json(); }

const BUILTIN_IDS = ['anomaly-sensor', 'farm-disease', 'crowd-count', 'student-risk', 'predict-drivers', 'delivery-rank', 'sequence-puzzle', 'path-count'];

test('健康检查 GET /api/health', async () => {
  const res = await get('/api/health');
  assert.equal(res.status, 200);
  const b = await json(res);
  assert.equal(b.ok, true);
  assert.equal(b.service, 'signalfield-gate');
  assert.equal(b.challenges, 8);
});

test('CORS 预检 OPTIONS 返回 204 与允许头', async () => {
  const res = await handleRequest(new Request(BASE + '/api/gate', { method: 'OPTIONS' }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('GET /api/challenges 只回公开元数据，不含答案/数据集', async () => {
  const res = await get('/api/challenges');
  assert.equal(res.status, 200);
  const text = await res.text();
  const b = JSON.parse(text);
  assert.equal(b.challenges.length, 8);
  const ids = b.challenges.map((c) => c.id);
  for (const id of BUILTIN_IDS) assert.ok(ids.includes(id), `缺少内置挑战 ${id}`);

  // 递归收集所有对象键：秘密数据集字段名不得出现在公开元数据里
  const secretKeys = new Set([
    'answer', 'explain', 'points', 'rows', 'dataset', 'baselineRule', 'trainN', 'coefficients',
    'trueOrder', 'trueWeights', 'trueTop', 'trueValue', 'labelKey', 'grid', 'referenceRule',
    'baselineEstimate', 'referenceEstimate', 'levelMean', 'weight', 'oracle', 'confusion', 'anomaly',
  ]);
  const keys = new Set();
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      for (const k of Object.keys(o)) { keys.add(k); walk(o[k]); }
    }
  })(b);
  for (const sk of secretKeys) assert.ok(!keys.has(sk), `公开元数据泄漏秘密键 ${sk}`);

  // 不得出现谜题答案 42（精确检查键值对与 sequence 子对象，避免被 7.42 这类无关小数误伤）
  assert.ok(!text.includes('"answer":42'), '元数据泄漏了谜题答案 42');
  const seq = JSON.stringify(b.challenges.find((c) => c.id === 'sequence-puzzle'));
  assert.ok(!seq.includes('42'), 'sequence 公开元数据泄漏答案 42');
  // 不得出现生成式系数 2.0
  assert.ok(!text.includes('2.0'), '元数据泄漏了生成式系数 2.0');
  // 任何输入框 placeholder 都不得直接写“如 <数字>”，避免把答案/参考阈值锚定或泄题到 UI
  const placeholders = b.challenges.flatMap((c) => (c.fields || []).map((f) => f.placeholder).filter(Boolean));
  assert.ok(placeholders.length >= 6, '应下发若干字段 placeholder');
  for (const p of placeholders) assert.ok(!/如\s*\d/.test(p), `placeholder 不应给出具体数字以免锚定/泄题：${p}`);
  // 选项标签不得直接点名哪个特征是干扰项（否则因果假设题退化为选择题答案）
  const pred = b.challenges.find((c) => c.id === 'predict-drivers');
  const labels = JSON.stringify(pred.fields);
  assert.ok(!labels.includes('干扰项'), '选项标签直接点名干扰项，泄题');
  // 新公开字段应随白名单下发
  const farm = b.challenges.find((c) => c.id === 'farm-disease');
  assert.ok(farm.story && farm.ruleFeatures && farm.audience && farm.chart, '新公开字段未下发');
  const delivery = b.challenges.find((c) => c.id === 'delivery-rank');
  assert.ok(Array.isArray(delivery.rankItems) && delivery.topK === 3 && delivery.chart.items.length === 6, '排序题公开字段缺失');
});

test('异常闸门：双侧 7.2/13.2 通过（F1≈0.923），且不回传 oracle/原始点', async () => {
  const res = await post('/api/gate', { challengeId: 'anomaly-sensor', artifact: { kind: 'anomaly-rule', ruleType: 'band', lo: 7.2, hi: 13.2 } });
  assert.equal(res.status, 200);
  const b = await json(res);
  assert.equal(b.passed, true);
  assert.ok(b.metrics.f1 > 0.9, `F1=${b.metrics.f1}`);
  const text = JSON.stringify(b);
  assert.ok(!text.includes('"oracle"'), '服务端不应回传 oracle 最优规则');
  assert.ok(!text.includes('"points"'));
});

test('异常闸门：朴素高阈值 13.2 不通过', async () => {
  const res = await post('/api/gate', { challengeId: 'anomaly-sensor', artifact: { kind: 'anomaly-rule', ruleType: 'high', threshold: 13.2 } });
  const b = await json(res);
  assert.equal(b.passed, false);
  assert.ok(b.metrics.f1 < 0.8);
});

test('分类闸门：农户参考 AND 规则通过，返回混淆矩阵但不回传 oracle/逐行', async () => {
  const res = await post('/api/gate', { challengeId: 'farm-disease', artifact: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: 76 }, { key: 'spot', op: '>', value: 5 }] } });
  assert.equal(res.status, 200);
  const b = await json(res);
  assert.equal(b.passed, true, b.reason);
  assert.ok(b.metrics.f1 >= 0.8, `F1=${b.metrics.f1}`);
  assert.ok(b.confusion && Number.isInteger(b.confusion.tp));
  const text = JSON.stringify(b);
  assert.ok(!text.includes('"oracle"'));
  assert.ok(!text.includes('"rows"'));
});

test('分类闸门：朴素单条件基线不通过', async () => {
  const res = await post('/api/gate', { challengeId: 'student-risk', artifact: { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'att', op: '<', value: 68 }] } });
  const b = await json(res);
  assert.equal(b.passed, false);
  assert.ok(b.metrics.f1 < 0.8);
});

test('估计闸门：参考估计通过并揭示真值；错误估计失败且不回传真值/误差', async () => {
  const ok = await post('/api/gate', { challengeId: 'crowd-count', artifact: { kind: 'estimate', estimate: 1594 } });
  const ob = await json(ok);
  assert.equal(ob.passed, true, ob.reason);
  assert.equal(ob.metrics.trueValue, 1591);
  assert.ok(ob.metrics.relErrPct <= 20);

  const bad = await post('/api/gate', { challengeId: 'crowd-count', artifact: { kind: 'estimate', estimate: 100 } });
  const bb = await json(bad);
  assert.equal(bb.passed, false);
  assert.ok(!('trueValue' in (bb.metrics || {})), '失败不得回传真值');
  assert.ok(!('relErrPct' in (bb.metrics || {})), '失败不得回传误差百分比');
  assert.ok(!('baseline' in bb), '失败不得回传基线');
});

test('排序闸门：骑手 Top3 全中通过；不回传真实排序/权重，失败不回传真实 TopK', async () => {
  const ok = await post('/api/gate', { challengeId: 'delivery-rank', artifact: { kind: 'rank-topk', topk: ['shop', 'order', 'floor'] } });
  const ob = await json(ok);
  assert.equal(ob.passed, true, ob.reason);
  assert.equal(ob.metrics.hits, 3);
  assert.ok(Array.isArray(ob.trueTop) && ob.trueTop.length === 3);
  const okText = JSON.stringify(ob);
  assert.ok(!okText.includes('trueOrder'), '不得下发完整真实排序');
  assert.ok(!okText.includes('trueWeights'), '不得下发真实权重');

  const bad = await post('/api/gate', { challengeId: 'delivery-rank', artifact: { kind: 'rank-topk', topk: ['order', 'dist', 'rain'] } });
  const bb = await json(bad);
  assert.equal(bb.passed, false);
  assert.ok(!('trueTop' in bb), '失败不得回传真实 TopK');
  assert.ok(!('trueOrder' in bb));
  assert.ok(!('trueWeights' in bb));
});

test('路径计数：6 通过；5 失败且响应不含正确答案 6', async () => {
  const ok = await post('/api/gate', { challengeId: 'path-count', artifact: { kind: 'exact-answer', answer: 6 } });
  assert.equal((await json(ok)).passed, true);
  const bad = await post('/api/gate', { challengeId: 'path-count', artifact: { kind: 'exact-answer', answer: 5 } });
  const text = await bad.text();
  assert.equal(JSON.parse(text).passed, false);
  assert.ok(!text.includes('"correct":6'), '失败响应不得回传 correct=6');
  assert.ok(!text.includes('C(4,2)'), '失败响应不得回传解析');
});

test('OLS 闸门：x1+x2 通过（改善≈90%）', async () => {
  const res = await post('/api/gate', { challengeId: 'predict-drivers', artifact: { kind: 'ols', features: ['x1', 'x2'] } });
  const b = await json(res);
  assert.equal(b.passed, true);
  assert.ok(b.metrics.improvement > 0.85, `improvement=${b.metrics.improvement}`);
});

test('OLS 闸门：只选干扰项 x3 不通过', async () => {
  const res = await post('/api/gate', { challengeId: 'predict-drivers', artifact: { kind: 'ols', features: ['x3'] } });
  const b = await json(res);
  assert.equal(b.passed, false);
  assert.ok(b.metrics.improvement < 0.15);
});

test('精确题：答案 42 通过且回传解释', async () => {
  const res = await post('/api/gate', { challengeId: 'sequence-puzzle', artifact: { kind: 'exact-answer', answer: 42 } });
  const b = await json(res);
  assert.equal(b.passed, true);
  assert.equal(b.metrics.correct, 42);
  assert.ok(String(b.explain).includes('n(n+1)'));
});

test('精确题：错误答案不通过，且响应不含正确答案/解释（防枚举）', async () => {
  const res = await post('/api/gate', { challengeId: 'sequence-puzzle', artifact: { kind: 'exact-answer', answer: 999 } });
  assert.equal(res.status, 200);
  const text = await res.text();
  const b = JSON.parse(text);
  assert.equal(b.passed, false);
  assert.ok(!text.includes('42'), '失败响应泄漏了正确答案 42');
  assert.ok(!text.includes('n(n+1)'), '失败响应泄漏了解释');
  assert.ok(!('correct' in (b.metrics || {})), '失败响应不应有 metrics.correct');
  assert.ok(!('explain' in b), '失败响应不应有 explain');
});

test('未知挑战返回 404', async () => {
  const res = await post('/api/gate', { challengeId: 'nope', artifact: {} });
  assert.equal(res.status, 404);
});

test('坏 JSON 返回 400', async () => {
  const res = await post('/api/gate', null, '{not json');
  assert.equal(res.status, 400);
});

test('缺少 artifact 返回 400', async () => {
  const res = await post('/api/gate', { challengeId: 'sequence-puzzle' });
  assert.equal(res.status, 400);
});

test('未知路由返回 404', async () => {
  const res = await get('/api/does-not-exist');
  assert.equal(res.status, 404);
});

test('自定义挑战包可经 opts.packs 注入并走同一闸门', async () => {
  const pack = {
    challenge: {
      id: 'custom-demo', board: 'formal', gate: 'exact', datasetKey: 'custom-demo',
      title: '自定义题', fields: [{ key: 'answer', label: '答案', type: 'number' }], pass: { exact: true },
    },
    dataset: { id: 'custom-demo', answer: 7, explain: '七' },
  };
  const ok = await post('/api/gate', { challengeId: 'custom-demo', artifact: { kind: 'exact-answer', answer: 7 } });
  // 默认 handler 不带自定义包 → 404；用注入 packs 的 handler 验证
  assert.equal(ok.status, 404);
  const res = await handleRequest(new Request(BASE + '/api/gate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId: 'custom-demo', artifact: { kind: 'exact-answer', answer: 7 } }),
  }), { packs: [pack] });
  assert.equal(res.status, 200);
  const b = await json(res);
  assert.equal(b.passed, true);
  const bad = await handleRequest(new Request(BASE + '/api/gate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId: 'custom-demo', artifact: { kind: 'exact-answer', answer: 8 } }),
  }), { packs: [pack] });
  const badText = await bad.text();
  assert.equal(bad.status, 200);
  assert.ok(!badText.includes('"answer":7') && !badText.includes('七'), '自定义题失败也不得泄漏答案');
});

test('本地 gate-service 分支也脱敏：path 错误答案不回传 6/解析，通过仍给答案', async () => {
  const { evaluateGate, configureGate } = await import('../src/gate-service.js');
  const { getChallenge } = await import('../src/engine.js');
  configureGate({ gateMode: 'local' });
  const path = getChallenge('path-count');
  const r = await evaluateGate(path, { kind: 'exact-answer', answer: 5 }, { customPacks: [] });
  assert.equal(r.passed, false);
  assert.equal(r.metrics.correct, undefined);
  assert.equal(r.explain, undefined);
  assert.ok(!JSON.stringify(r).includes('C(4,2)'), '本地失败也不得含组合解析');
  assert.ok(!/正确答案\s*6/.test(r.reason), '本地失败 reason 不得含正确答案 6');
  const ok = await evaluateGate(path, { kind: 'exact-answer', answer: 6 }, { customPacks: [] });
  assert.equal(ok.passed, true);
  assert.equal(ok.metrics.correct, 6);
  assert.ok(ok.explain, '本地通过后应给解析作为反馈');
});

let passed = 0;
for (const t of tests) {
  try { await t.fn(); passed++; console.log(`  ✓ ${t.name}`); }
  catch (e) { console.error(`  ✗ ${t.name}\n    ${e.stack || e.message}`); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} server-gate tests passed`);
if (process.exitCode) process.exit(process.exitCode);
