// tests/editor-pack.test.mjs — 挑战编辑器产物的“门槛可达性”测试（不依赖 DOM）。
import assert from 'node:assert/strict';
import { genAnomaly, genOLS, selfTest } from '../src/views-editor.js';

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('异常生成器：点数 N、异常数正确，默认门槛可达', async () => {
  const baselineRule = { kind: 'anomaly-rule', ruleType: 'high', threshold: 13.2 };
  const dataset = genAnomaly({ id: 't-an', seed: 20261212, N: 240, count: 14, baselineRule });
  assert.equal(dataset.points.length, 240);
  assert.equal(dataset.points.filter((p) => p.anomaly === 1).length, 14);
  const challenge = { id: 't-an', datasetKey: 't-an', gate: 'anomaly-f1', pass: { f1: 0.8, beatBaseline: 0.05 } };
  const res = await selfTest({ challenge, dataset });
  assert.equal(res.reachable, true, '默认异常门槛应可达');
  const oracle = res.results.find((r) => r.name.includes('oracle'));
  assert.ok(oracle.result.passed);
});

test('异常门槛过高（F1≥0.999）被识别为不可达', async () => {
  const baselineRule = { kind: 'anomaly-rule', ruleType: 'high', threshold: 13.2 };
  const dataset = genAnomaly({ id: 't-an2', seed: 20261212, N: 240, count: 14, baselineRule });
  const challenge = { id: 't-an2', datasetKey: 't-an2', gate: 'anomaly-f1', pass: { f1: 0.999, beatBaseline: 0.05 } };
  const res = await selfTest({ challenge, dataset });
  assert.equal(res.reachable, false);
});

test('OLS 生成器：默认参数（c3=0 干扰项）改善门槛可达', async () => {
  const labels = ['气温', '节假日', '人流量'];
  const dataset = genOLS({ id: 't-ol', seed: 777, N: 120, trainN: 90, c1: 2, c2: 1.5, c3: 0, noise: 2.4, labels });
  assert.equal(dataset.rows.length, 120);
  const challenge = { id: 't-ol', datasetKey: 't-ol', gate: 'ols-mae', pass: { improvement: 0.15 } };
  const res = await selfTest({ challenge, dataset });
  assert.equal(res.reachable, true, '默认 OLS 门槛应可达');
  const all = res.results[0].result;
  assert.ok(all.metrics.improvement > 0.8, `improvement=${all.metrics.improvement}`);
});

test('OLS 门槛过高（改善≥99.9%）被识别为不可达', async () => {
  const labels = ['气温', '节假日', '人流量'];
  const dataset = genOLS({ id: 't-ol2', seed: 777, N: 120, trainN: 90, c1: 2, c2: 1.5, c3: 0, noise: 2.4, labels });
  const challenge = { id: 't-ol2', datasetKey: 't-ol2', gate: 'ols-mae', pass: { improvement: 0.999 } };
  const res = await selfTest({ challenge, dataset });
  assert.equal(res.reachable, false);
});

test('精确题：真值答案参考解通过', async () => {
  const dataset = { id: 't-ex', answer: 42, explain: 'n(n+1)' };
  const challenge = { id: 't-ex', datasetKey: 't-ex', gate: 'exact', pass: { exact: true } };
  const res = await selfTest({ challenge, dataset });
  assert.equal(res.reachable, true);
  assert.equal(res.results[0].result.passed, true);
});

let passed = 0;
for (const t of tests) {
  try { await t.fn(); passed++; console.log(`  ✓ ${t.name}`); }
  catch (e) { console.error(`  ✗ ${t.name}\n    ${e.stack || e.message}`); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} editor-pack tests passed`);
if (process.exitCode) process.exit(process.exitCode);
