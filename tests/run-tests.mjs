// tests/run-tests.mjs — 纯逻辑测试，node tests/run-tests.mjs 运行（无需依赖）。
import assert from 'node:assert/strict';
import {
  CHALLENGES, FIELDS, GATE_META, getChallenge, allChallenges, translateSignal,
  createLedger, appendEntry, appendCorrection, verifyChain, aggregateLeaderboard,
  cyrb53,
} from '../src/engine.js';
import { buildDatasets, evaluate, spearmanRank, sanitizeGateResult } from '../src/gate-core.js';
import { deriveAchievements, unlockedCount, computeAchievementContext } from '../src/achievements.js';
import { renderChart, chartModel } from '../src/viz.js';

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

test('v0.3 内容齐全：8 挑战 / 6 闸门 / 9 场域，且每个挑战字段完整', () => {
  assert.equal(CHALLENGES.length, 8);
  assert.equal(Object.keys(GATE_META).length, 6);
  assert.equal(Object.keys(FIELDS).length, 9);
  const ids = CHALLENGES.map((c) => c.id);
  for (const id of ['anomaly-sensor', 'farm-disease', 'crowd-count', 'student-risk', 'predict-drivers', 'delivery-rank', 'sequence-puzzle', 'path-count']) {
    assert.ok(ids.includes(id), `缺少 ${id}`);
  }
  for (const c of CHALLENGES) {
    assert.ok(c.story && c.summary && c.brief && c.chart, `${c.id} 缺 story/summary/brief/chart`);
    assert.ok(['入门', '进阶', '挑战'].includes(c.difficulty), `${c.id} 难度非法`);
    assert.ok(c.durationMin >= 1 && c.audience.length >= 1, `${c.id} 缺时长/受众`);
    // 输入框 placeholder 不得用“如 <数字>”给出候选值，避免锚定参考阈值或直接泄题（如路径题答案 6）
    for (const f of (c.fields || [])) {
      if (f.placeholder) assert.ok(!/如\s*\d/.test(f.placeholder), `${c.id}.${f.key} placeholder 不得用具体数字锚定/泄题：${f.placeholder}`);
    }
    assert.ok(c.pass && c.fields && c.signalTypes, `${c.id} 缺 pass/fields/signalTypes`);
  }
  assert.equal(allChallenges().length, 8);
});

test('异常闸门：双侧区间规则可过 F1=0.80 门槛', () => {
  const ch = getChallenge('anomaly-sensor');
  const tr = translateSignal(ch, { rawText: '夜间高低都有跳变，用双侧区间', fields: { ruleType: 'band', lo: 7.2, hi: 13.2 } });
  const r = evaluate(ch, tr.artifact, ds);
  assert.equal(r.passed, true, `应通过，实际 ${JSON.stringify(r.metrics)} ${r.reason}`);
  assert.ok(r.metrics.f1 >= 0.8);
  assert.ok(r.oracle.f1 >= r.metrics.f1 - 0.001);
  assert.ok(r.confusion.tp + r.confusion.fp + r.confusion.fn + r.confusion.tn === 240);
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

test('分类闸门：大棚病害参考 AND 规则 F1≈0.87 通过，朴素基线不通过', () => {
  const ch = getChallenge('farm-disease');
  const good = translateSignal(ch, { rawText: '高湿加斑点多', fields: { combine: 'and', hum: 76, spot: 5 } });
  assert.equal(good.artifact.kind, 'classify-rule');
  assert.equal(good.artifact.conditions.length, 2);
  const r = evaluate(ch, good.artifact, ds);
  assert.equal(r.passed, true, r.reason);
  assert.ok(r.metrics.f1 >= 0.8);
  assert.ok(r.metrics.f1 > r.baseline.f1 + 0.05);
  const base = evaluate(ch, { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: 85 }] }, ds);
  assert.equal(base.passed, false);
});

test('分类闸门：学业预警参考 AND 规则 F1≈0.85 通过，基线不通过', () => {
  const ch = getChallenge('student-risk');
  const good = translateSignal(ch, { rawText: '出勤低作业崩', fields: { combine: 'and', att: 78, hw: 62 } });
  const r = evaluate(ch, good.artifact, ds);
  assert.equal(r.passed, true, r.reason);
  assert.ok(r.metrics.f1 >= 0.8);
  const base = evaluate(ch, { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'att', op: '<', value: 68 }] }, ds);
  assert.equal(base.passed, false);
});

test('分类翻译器：OR 组合与文本阈值解析', () => {
  const ch = getChallenge('farm-disease');
  const tr = translateSignal(ch, { rawText: '湿度高于 80 或者斑点多于 8 就防治', fields: { combine: 'or' } });
  assert.equal(tr.artifact.combine, 'or');
  const hum = tr.artifact.conditions.find((c) => c.key === 'hum');
  const spot = tr.artifact.conditions.find((c) => c.key === 'spot');
  assert.equal(hum.value, 80);
  assert.equal(spot.value, 8);
});

test('估计闸门：参考估计误差 0.2% 通过，朴素粗估 31% 不通过', () => {
  const ch = getChallenge('crowd-count');
  const ref = evaluate(ch, { kind: 'estimate', estimate: ds.crowd.referenceEstimate }, ds);
  assert.equal(ref.passed, true, ref.reason);
  assert.ok(ref.metrics.relErrPct <= 20);
  const base = evaluate(ch, { kind: 'estimate', estimate: ds.crowd.baselineEstimate }, ds);
  assert.equal(base.passed, false);
  assert.ok(base.metrics.relErrPct > 20);
});

test('估计翻译器：从文本解析人数', () => {
  const ch = getChallenge('crowd-count');
  const tr = translateSignal(ch, { rawText: '我估现场大概 1500 人', fields: {} });
  assert.equal(tr.artifact.kind, 'estimate');
  assert.equal(tr.artifact.estimate, 1500);
});

test('排序闸门：骑手经验 Top3 全中通过，朴素观测排序仅 1 中不通过', () => {
  const ch = getChallenge('delivery-rank');
  const rider = evaluate(ch, { kind: 'rank-topk', topk: ['shop', 'order', 'floor'] }, ds);
  assert.equal(rider.passed, true, rider.reason);
  assert.equal(rider.metrics.hits, 3);
  assert.deepEqual(rider.trueTop, ['shop', 'order', 'floor']);
  const naive = evaluate(ch, { kind: 'rank-topk', topk: ['order', 'dist', 'rain'] }, ds);
  assert.equal(naive.passed, false);
  assert.ok(naive.metrics.hits <= 1);
});

test('排序翻译器：多选去重并截断到 topK', () => {
  const ch = getChallenge('delivery-rank');
  const tr = translateSignal(ch, { rawText: '出餐慢、单量密、没电梯', fields: { topk: ['shop', 'order', 'floor', 'rain', 'dist'] } });
  assert.equal(tr.artifact.kind, 'rank-topk');
  assert.equal(tr.artifact.topk.length, 3);
  assert.deepEqual(tr.artifact.topk, ['shop', 'order', 'floor']);
});

test('Spearman：完全一致为 1，完全逆序为 -1', () => {
  assert.equal(spearmanRank(['a', 'b', 'c'], ['a', 'b', 'c']), 1);
  assert.equal(spearmanRank(['a', 'b', 'c'], ['c', 'b', 'a']), -1);
});

test('路径计数：答案 6 通过，5 不通过（C(4,2)=6）', () => {
  const ch = getChallenge('path-count');
  assert.equal(evaluate(ch, { kind: 'exact-answer', answer: 6 }, ds).passed, true);
  assert.equal(evaluate(ch, { kind: 'exact-answer', answer: 5 }, ds).passed, false);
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

test('账本：追加后哈希链完整，且记录场域身份', () => {
  const led = createLedger();
  const ch = getChallenge('sequence-puzzle');
  const tr = translateSignal(ch, { rawText: '相邻差递增，答案42', fields: { answer: 42 } });
  const gate = evaluate(ch, tr.artifact, ds);
  appendEntry(led, { contributor: 'tester', field: 'formal', challengeId: ch.id, board: ch.board, signalType: 'cross_analogy', rawText: 'x', translation: tr, gateResult: gate });
  assert.equal(led.entries.length, 1);
  assert.equal(led.entries[0].field, 'formal');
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

test('排行榜：只统计通过闸门的贡献，并聚合场域', () => {
  const led = createLedger();
  const ch = getChallenge('sequence-puzzle');
  const tr = translateSignal(ch, { rawText: '42', fields: { answer: 42 } });
  appendEntry(led, { contributor: 'alice', field: 'formal', challengeId: ch.id, board: ch.board, signalType: 'x', rawText: 'a', gateResult: evaluate(ch, tr.artifact, ds) });
  appendEntry(led, { contributor: 'bob', field: 'other', challengeId: ch.id, board: ch.board, signalType: 'x', rawText: 'b', gateResult: { passed: false } });
  const lb = aggregateLeaderboard(led);
  assert.equal(lb.verifiedCount, 1);
  assert.equal(lb.contributors[0].contributor, 'alice');
  assert.equal(lb.contributors[0].verified, 1);
  assert.ok(lb.fields.some((f) => f.field === 'formal' && f.verified === 1));
});

test('成就：空账本无解锁；首条过闸解锁两枚', () => {
  const empty = createLedger();
  assert.equal(unlockedCount(empty), 0);
  const ctx0 = computeAchievementContext(empty);
  assert.equal(ctx0.total, 0);
  const led = createLedger();
  const ch = getChallenge('sequence-puzzle');
  const tr = translateSignal(ch, { rawText: '42', fields: { answer: 42 } });
  appendEntry(led, { contributor: 'a', field: 'formal', challengeId: ch.id, board: ch.board, signalType: 'x', rawText: 'a', gateResult: evaluate(ch, tr.artifact, ds) });
  const list = deriveAchievements(led);
  const ids = list.filter((a) => a.unlocked).map((a) => a.id);
  assert.ok(ids.includes('first-submit'));
  assert.ok(ids.includes('first-verified'));
  assert.equal(unlockedCount(led), 2);
});

test('成就：跨三板块/三场域/四闸门可解锁对应徽章', () => {
  const led = createLedger();
  const mk = (board, field, gate, challengeId) => appendEntry(led, {
    contributor: 'a', field, challengeId, board, signalType: 'x', rawText: 'x',
    gateResult: { passed: true, gate },
  });
  mk('field', 'agri', 'classify-rule', 'farm-disease');
  mk('analogy', 'logistics', 'rank-topk', 'delivery-rank');
  mk('formal', 'formal', 'exact', 'path-count');
  mk('field', 'event', 'estimate', 'crowd-count');
  const ctx = computeAchievementContext(led);
  assert.equal(ctx.boardsVerified, 3);
  assert.equal(ctx.fieldsVerified, 4);
  assert.equal(ctx.gateTypesVerified, 4);
  const ids = deriveAchievements(led).filter((a) => a.unlocked).map((a) => a.id);
  assert.ok(ids.includes('three-boards'));
  assert.ok(ids.includes('three-fields'));
  assert.ok(ids.includes('all-gates'));
});

test('脱敏：失败不剧透答案/真值/TopK；本地模式通过后保留 oracle', () => {
  const path = getChallenge('path-count');
  const farm = getChallenge('farm-disease');
  const crowd = getChallenge('crowd-count');
  const delivery = getChallenge('delivery-rank');

  // exact 失败（默认服务端严格模式）：删 correct/explain，reason 不含答案与解析
  const exactFail = sanitizeGateResult(evaluate(path, { kind: 'exact-answer', answer: 5 }, ds), path);
  assert.equal(exactFail.passed, false);
  assert.equal(exactFail.metrics.correct, undefined);
  assert.equal(exactFail.explain, undefined);
  assert.ok(!JSON.stringify(exactFail).includes('C(4,2)'), '失败响应不得含组合解析');
  assert.ok(!/正确答案\s*6/.test(exactFail.reason), '失败 reason 不得含正确答案 6');
  // exact 通过：保留 correct/explain 作为奖励与学习反馈
  const exactOk = sanitizeGateResult(evaluate(path, { kind: 'exact-answer', answer: 6 }, ds), path);
  assert.equal(exactOk.passed, true);
  assert.equal(exactOk.metrics.correct, 6);
  assert.ok(exactOk.explain);

  // estimate 失败：relErr 与 relErrPct 都删（二者等价，结合用户估计可反推真值）
  const estFail = sanitizeGateResult(evaluate(crowd, { kind: 'estimate', estimate: 100 }, ds), crowd);
  assert.equal(estFail.passed, false);
  assert.equal(estFail.metrics.trueValue, undefined);
  assert.equal(estFail.metrics.relErr, undefined);
  assert.equal(estFail.metrics.relErrPct, undefined);
  assert.equal(estFail.baseline, undefined);
  assert.ok(!JSON.stringify(estFail).includes('1591'), '失败响应不得含真值 1591');

  // rank 失败：删 trueTop/trueOrder/trueWeights；通过保留 trueTop，但完整排序/权重始终不下发
  const rankFail = sanitizeGateResult(evaluate(delivery, { kind: 'rank-topk', topk: ['order', 'dist', 'rain'] }, ds), delivery);
  assert.equal(rankFail.passed, false);
  assert.equal(rankFail.trueTop, undefined);
  assert.equal(rankFail.trueOrder, undefined);
  assert.equal(rankFail.trueWeights, undefined);
  const rankOk = sanitizeGateResult(evaluate(delivery, { kind: 'rank-topk', topk: ['shop', 'order', 'floor'] }, ds), delivery);
  assert.equal(rankOk.passed, true);
  assert.ok(Array.isArray(rankOk.trueTop) && rankOk.trueTop.length === 3);
  assert.equal(rankOk.trueOrder, undefined);
  assert.equal(rankOk.trueWeights, undefined);

  // oracle：服务端默认始终删（即使通过）；本地 revealOracle 仅在通过后保留，失败也删
  const farmRule = { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: 76 }, { key: 'spot', op: '>', value: 5 }] };
  const farmOkServer = sanitizeGateResult(evaluate(farm, farmRule, ds), farm);
  assert.equal(farmOkServer.passed, true);
  assert.equal(farmOkServer.oracle, undefined, '服务端即使通过也不回传 oracle');
  const farmOkLocal = sanitizeGateResult(evaluate(farm, farmRule, ds), farm, { revealOracle: true });
  assert.ok(farmOkLocal.oracle && typeof farmOkLocal.oracle.f1 === 'number', '本地通过后保留 oracle 上限');
  const farmFailLocal = sanitizeGateResult(
    evaluate(farm, { kind: 'classify-rule', combine: 'and', conditions: [{ key: 'hum', op: '>', value: 85 }] }, ds),
    farm, { revealOracle: true },
  );
  assert.equal(farmFailLocal.passed, false);
  assert.equal(farmFailLocal.oracle, undefined, '本地失败也不显示 oracle，避免直接抄参考答案');
});

test('可视化：8 个挑战的图表模型与 SVG/HTML 均无 undefined/NaN', () => {
  for (const c of CHALLENGES) {
    const model = chartModel(c);
    assert.ok(model, `${c.id} 应有图表模型`);
    const html = renderChart(c);
    assert.ok(html.length > 100, `${c.id} 图表过短`);
    assert.ok(!html.includes('undefined'), `${c.id} 图表含 undefined`);
    assert.ok(!html.includes('NaN'), `${c.id} 图表含 NaN`);
    assert.ok(!html.includes('[object'), `${c.id} 图表含 [object`);
  }
});

console.log(`\n${passed} tests passed`);
if (process.exitCode) process.exit(process.exitCode);
