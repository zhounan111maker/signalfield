// tests/run-tests.mjs — 纯逻辑测试，node tests/run-tests.mjs 运行（无需依赖）。
import assert from 'node:assert/strict';
import {
  CHALLENGES, getChallenge, translateSignal,
  createLedger, appendEntry, appendCorrection, verifyChain, aggregateLeaderboard,
  cyrb53,
} from '../src/engine.js';
import { buildDatasets, evaluate } from '../src/gate-core.js';

const ds = buildDatasets();
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; }
}

console.log('SignalField engine tests');

test('cyrb53 确定性且稳定', () => {
  assert.equal(cyrb53('abc'), cyrb53('abc'));
  assert.notEqual(cyrb53('abc'), cyrb53('abd'));
});

test('异常闸门：双侧区间规则可过 F1=0.80 门槛', () => {
  const ch = getChallenge('anomaly-sensor');
  const tr = translateSignal(ch, { rawText: '夜间高低都有跳变，用双侧区间', fields: { ruleType: 'band', lo: 7.2, hi: 13.2 } });
  const r = evaluate(ch, tr.artifact, ds);
  assert.equal(r.passed, true, `应通过，实际 ${JSON.stringify(r.metrics)} ${r.reason}`);
  assert.ok(r.metrics.f1 >= 0.8);
  assert.ok(r.oracle.f1 >= r.metrics.f1 - 0.001);
});

test('异常闸门：朴素单侧规则不达标（基线对照）', () => {
  const ch = getChallenge('anomaly-sensor');
  const tr = translateSignal(ch, { rawText: '超过13.2报警', fields: { ruleType: 'high', threshold: 13.2 } });
  const r = evaluate(ch, tr.artifact, ds);
  assert.equal(r.passed, false);
  assert.ok(r.metrics.f1 < 0.8 || r.metrics.f1 < r.baseline.f1 + 0.05);
});

test('异常翻译器：从文本解析阈值', () => {
  const ch = getChallenge('anomaly-sensor');
  const tr = translateSignal(ch, { rawText: '我觉得阈值超过 12.8 就是异常', fields: {} });
  assert.equal(tr.artifact.ruleType, 'high');
  assert.equal(tr.artifact.threshold, 12.8);
});

test('回归闸门：选对特征 x1+x2 显著优于均值基线', () => {
  const ch = getChallenge('predict-drivers');
  const tr = translateSignal(ch, { rawText: '气温和节假日驱动能耗，人流量是干扰', fields: { features: ['x1', 'x2'] } });
  const r = evaluate(ch, tr.artifact, ds);
  assert.equal(r.passed, true, `应通过：${r.reason}`);
  assert.ok(r.metrics.improvement >= 0.15);
});

test('回归闸门：只选干扰项 x3 不通过', () => {
  const ch = getChallenge('predict-drivers');
  const tr = translateSignal(ch, { rawText: '只看人流量', fields: { features: ['x3'] } });
  const r = evaluate(ch, tr.artifact, ds);
  assert.equal(r.passed, false);
});

test('回归翻译器：从文本推断特征', () => {
  const ch = getChallenge('predict-drivers');
  const tr = translateSignal(ch, { rawText: '气温和节假日都相关', fields: {} });
  assert.deepEqual(tr.artifact.features.sort(), ['x1', 'x2']);
});

test('精确闸门：答案 42 通过，错误答案不通过', () => {
  const ch = getChallenge('sequence-puzzle');
  const ok = evaluate(ch, { kind: 'exact-answer', answer: 42 }, ds);
  const bad = evaluate(ch, { kind: 'exact-answer', answer: 41 }, ds);
  assert.equal(ok.passed, true);
  assert.equal(bad.passed, false);
});

test('账本：追加后哈希链完整', () => {
  const led = createLedger();
  const ch = getChallenge('sequence-puzzle');
  const tr = translateSignal(ch, { rawText: '相邻差递增，答案42', fields: { answer: 42 } });
  const gate = evaluate(ch, tr.artifact, ds);
  appendEntry(led, { contributor: 'tester', challengeId: ch.id, board: ch.board, signalType: 'cross_analogy', rawText: 'x', translation: tr, gateResult: gate });
  assert.equal(led.entries.length, 1);
  assert.equal(verifyChain(led).valid, true);
});

test('账本：篡改内容被检出', () => {
  const led = createLedger();
  appendEntry(led, { contributor: 'a', challengeId: 'x', board: 'field', signalType: 'x', rawText: 'one', gateResult: { passed: true } });
  led.entries[0].rawText = 'tampered';
  const v = verifyChain(led);
  assert.equal(v.valid, false);
  assert.equal(v.brokenAt, 1);
});

test('账本：纠错条目追加且不修改原条目', () => {
  const led = createLedger();
  appendEntry(led, { contributor: 'a', challengeId: 'x', board: 'field', signalType: 'x', rawText: 'wrong', gateResult: { passed: false } });
  const before = led.entries[0].hash;
  appendCorrection(led, { contributor: 'b', correctsSeq: 1, note: '阈值应为 13.5' });
  assert.equal(led.entries.length, 2);
  assert.equal(led.entries[0].hash, before);
  assert.equal(led.entries[1].kind, 'correction');
  assert.equal(led.entries[1].correctsSeq, 1);
  assert.equal(verifyChain(led).valid, true);
});

test('排行榜：只统计通过闸门的贡献', () => {
  const led = createLedger();
  const ch = getChallenge('sequence-puzzle');
  const tr = translateSignal(ch, { rawText: '42', fields: { answer: 42 } });
  appendEntry(led, { contributor: 'alice', challengeId: ch.id, board: ch.board, signalType: 'x', rawText: 'a', gateResult: evaluate(ch, tr.artifact, ds) });
  appendEntry(led, { contributor: 'bob', challengeId: ch.id, board: ch.board, signalType: 'x', rawText: 'b', gateResult: { passed: false } });
  const lb = aggregateLeaderboard(led);
  assert.equal(lb.verifiedCount, 1);
  assert.equal(lb.contributors[0].contributor, 'alice');
  assert.equal(lb.contributors[0].verified, 1);
});

console.log(`\n${passed} tests passed`);
if (process.exitCode) process.exit(process.exitCode);
