// tests/smoke-views.mjs — 在 Node 中渲染全部视图，捕获模板/undefined 错误（不依赖 DOM）。
import assert from 'node:assert/strict';
import { Views } from '../src/views.js';
import { ChallengeViews } from '../src/views-challenge.js';
import { EditorViews } from '../src/views-editor.js';
import { createLedger, getChallenge, translateSignal, appendEntry, setCustomChallenges, CHALLENGES } from '../src/engine.js';
import { buildDatasets, evaluate } from '../src/gate-core.js';

const ds = buildDatasets();
const app = {
  ledger: createLedger(), settings: {}, pseudo: '测试者',
  profile: { name: '测试者', fields: ['facility'] },
  datasets: ds, customPacks: [], draft: null, toast() {}, navigate() {},
};
let n = 0;
function render(name, fn) {
  const html = fn();
  assert.ok(typeof html === 'string' && html.length > 200, `${name} 渲染为空或过短`);
  n++;
  console.log(`  ✓ ${name} (${html.length} chars)`);
  return html;
}

render('home', () => Views.home.render(app));

// 全部 8 个提交页
for (const c of CHALLENGES) render(`submit:${c.id}`, () => Views.submit.render(app, c.id));
const notFound = Views.submit.render(app, 'nope');
assert.ok(notFound.includes('不存在'));
console.log('  ✓ submit:invalid(empty state)');

// 全部 8 个案例详情页（此时账本为空，测空信号墙）
for (const c of CHALLENGES) render(`detail:${c.id}`, () => ChallengeViews.detail.render(app, c.id));
assert.ok(ChallengeViews.detail.render(app, 'nope').includes('不存在'));
console.log('  ✓ detail:invalid(empty state)');

// 跑一条完整流程并渲染 翻译页 + 结果页；可选入账
function flow(id, input, opts = {}) {
  const ch = getChallenge(id);
  const tr = translateSignal(ch, input);
  const gate = evaluate(ch, tr.artifact, ds);
  app.draft = { challengeId: id, ...input, translation: tr, gateResult: gate };
  render(`translate:${id}`, () => Views.translate.render(app, id));
  render(`gate:${id}:${gate.passed ? 'pass' : 'fail'}`, () => Views.gate.render(app, id));
  if (opts.append) {
    appendEntry(app.ledger, {
      contributor: input.contributor || '测试者',
      field: opts.field || app.profile.fields[0],
      challengeId: ch.id, board: ch.board, signalType: input.signalType,
      rawText: input.rawText, translation: tr, gateResult: gate,
    });
  }
  return { ch, tr, gate };
}

// 异常闸门（旧主流程，保留）+ 入账，随后渲染带信号墙的详情
flow('anomaly-sensor', { contributor: '测试者', signalType: 'field_observation', rawText: '夜间高低都有跳变，用双侧区间', fields: { ruleType: 'band', lo: 7.2, hi: 13.2 } }, { append: true, field: 'facility' });
render('detail:anomaly-with-signal', () => ChallengeViews.detail.render(app, 'anomaly-sensor'));

// 分类闸门：成功 + 失败（覆盖混淆矩阵两种状态）
flow('farm-disease', { contributor: '农户甲', signalType: 'field_observation', rawText: '高湿加斑点多', fields: { combine: 'and', hum: 76, spot: 5 } }, { append: true, field: 'agri' });
flow('farm-disease', { contributor: '农户乙', signalType: 'field_observation', rawText: '只看湿度', fields: { combine: 'and', hum: 85, spot: 0 } });
flow('student-risk', { contributor: '辅导员', signalType: 'field_observation', rawText: '出勤低作业崩', fields: { combine: 'and', att: 78, hw: 62 } }, { append: true, field: 'edu' });

// 估计闸门：成功
flow('crowd-count', { contributor: '安保', signalType: 'scale_estimate', rawText: '大概 1594 人', fields: { estimate: 1594 } }, { append: true, field: 'event' });

// 排序闸门：成功（展示真实 TopK）+ 失败（不揭示真实 TopK）
flow('delivery-rank', { contributor: '骑手', signalType: 'cross_analogy', rawText: '出餐慢、单量密、没电梯', fields: { topk: ['shop', 'order', 'floor'] } }, { append: true, field: 'logistics' });
flow('delivery-rank', { contributor: '路人', signalType: 'cross_analogy', rawText: '按现场观测值选', fields: { topk: ['order', 'dist', 'rain'] } });

// 精确闸门：路径 + 数列
flow('path-count', { contributor: '数学爱好者', signalType: 'formal_answer', rawText: 'C(4,2)=6', fields: { answer: 6 } }, { append: true, field: 'formal' });
flow('sequence-puzzle', { contributor: '测试者', signalType: 'formal_answer', rawText: '相邻差递增，答案 42', fields: { answer: 42 } }, { append: true, field: 'formal' });

// 回归闸门失败（旧流程）
flow('predict-drivers', { contributor: 'bob', signalType: 'causal_hypothesis', rawText: '只看人流', fields: { features: ['x3'] } });

// 账本 / 排行 / 成就 / 研究设计 / 关于
render('ledger', () => Views.ledger.render(app));
render('leaderboard', () => Views.leaderboard.render(app));
render('achievements', () => ChallengeViews.achievements.render(app));
render('prereg', () => Views.prereg.render(app));
render('about', () => Views.about.render(app));

// 挑战编辑器（空 + 含已存包）
render('editor', () => EditorViews.editor.render(app));
app.customPacks = [{ challenge: { id: 'demo-x', board: 'formal', gate: 'exact', title: '演示题', pass: { exact: true } }, dataset: {} }];
render('editor:with-pack', () => EditorViews.editor.render(app));

// 自定义挑战的提交页门槛文案必须来自其自身 pass（不写死内置数值）
setCustomChallenges([{
  id: 'custom-ols', board: 'analogy', gate: 'ols-mae', datasetKey: 'custom-ols',
  title: '自定义回归', summary: 's', brief: 'b', baselineNote: '无', signalTypes: ['cross_analogy'],
  fields: [{ key: 'features', label: 'f', type: 'multiselect', options: [{ v: 'x1', l: 'A' }] }],
  pass: { improvement: 0.3 },
}]);
const customSubmit = Views.submit.render(app, 'custom-ols');
assert.ok(customSubmit.includes('改善 ≥ 30%'), '自定义门槛 30% 未正确渲染');
assert.ok(customSubmit.includes('无。通过门槛'), 'baselineNote 缺省应回退为“无”');
console.log('  ✓ submit:custom-threshold');

// 空状态
app.draft = null;
const te = Views.translate.render(app, 'anomaly-sensor');
const ge = Views.gate.render(app, 'anomaly-sensor');
assert.ok(te.includes('没有待翻译') && ge.includes('还没有闸门结果'));
console.log('  ✓ translate/gate:empty states');

// 脱敏一致性回归：走真实本地链路 gate-service（经 sanitizeGateResult），把脱敏后的结果喂给
// gate 视图，确保不崩、失败不剧透答案/真值/解析，且本地模式通过后仍保留 oracle 教学对照。
// 背景：此前 smoke 直接喂未脱敏的 evaluate 结果，漏掉了“本地 gate-service 分支未走脱敏”的 bug。
const { evaluateGate, configureGate } = await import('../src/gate-service.js');
configureGate({ gateMode: 'local' });
async function sanitizedGate(id, input) {
  const ch = getChallenge(id);
  const tr = translateSignal(ch, input);
  const r = await evaluateGate(ch, tr.artifact, { customPacks: [] });
  app.draft = { challengeId: id, ...input, translation: tr, gateResult: r };
  return { ch, r, html: Views.gate.render(app, id) };
}
const metricValues = (html) => [...html.matchAll(/<div class="v[^"]*">([\s\S]*?)<\/div>/g)]
  .map((m) => m[1].replace(/<[^>]+>/g, '').trim());
const sanitizedFailCases = [
  { id: 'path-count', input: { signalType: 'formal_answer', rawText: '我猜是 5', fields: { answer: 5 } },
    check: (h, vals) => {
      assert.ok(!h.includes('C(4,2)'), 'path 失败不得泄漏组合解析');
      assert.ok(!vals.includes('6'), 'path 失败指标不得含正确答案 6');
    } },
  { id: 'crowd-count', input: { signalType: 'scale_estimate', rawText: '大概一百人', fields: { estimate: 100 } },
    check: (h) => { assert.ok(!h.includes('1591') && !h.includes('1594'), 'crowd 失败不得泄漏真值/参考估计'); } },
  { id: 'delivery-rank', input: { signalType: 'cross_analogy', rawText: '按观测值选', fields: { topk: ['order', 'dist', 'rain'] } },
    check: (h) => {
      assert.ok(!h.includes('★'), 'rank 失败不得标星揭示真实 Top');
      assert.ok(!h.includes('真实 Top3：'), 'rank 失败不得列出真实 Top3');
    } },
  { id: 'farm-disease', input: { signalType: 'field_observation', rawText: '只看湿度', fields: { combine: 'and', hum: 85, spot: 0 } },
    check: (h) => { assert.ok(!h.includes('0.868'), 'farm 失败不得泄漏 oracle F1'); } },
];
for (const c of sanitizedFailCases) {
  const { r, html } = await sanitizedGate(c.id, c.input);
  assert.equal(r.passed, false, `${c.id} 用例应失败`);
  assert.ok(html.length > 200, `${c.id} 脱敏结果渲染过短`);
  c.check(html, metricValues(html));
  n++;
  console.log(`  ✓ gate:sanitized-fail:${c.id}`);
}
const pathPass = await sanitizedGate('path-count', { signalType: 'formal_answer', rawText: 'C(4,2)=6', fields: { answer: 6 } });
assert.equal(pathPass.r.passed, true);
assert.ok(pathPass.html.includes('C(4,2)'), 'path 通过后应揭示解析');
assert.ok(metricValues(pathPass.html).includes('6'), 'path 通过后应显示正确答案 6');
n++;
console.log('  ✓ gate:sanitized-pass:path-count');

console.log(`\n${n} view renders OK`);
