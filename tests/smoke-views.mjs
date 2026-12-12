// tests/smoke-views.mjs — 在 Node 中渲染全部视图，捕获模板/undefined 错误（不依赖 DOM）。
import assert from 'node:assert/strict';
import { Views } from '../src/views.js';
import { EditorViews } from '../src/views-editor.js';
import { createLedger, getChallenge, translateSignal, appendEntry, setCustomChallenges } from '../src/engine.js';
import { buildDatasets, evaluate } from '../src/gate-core.js';

const ds = buildDatasets();
const app = { ledger: createLedger(), settings: {}, pseudo: '测试者', datasets: ds, customPacks: [], draft: null, toast() {}, navigate() {} };
let n = 0;
function render(name, fn) {
  const html = fn();
  assert.ok(typeof html === 'string' && html.length > 200, `${name} 渲染为空或过短`);
  n++;
  console.log(`  ✓ ${name} (${html.length} chars)`);
}

render('home', () => Views.home.render(app));
for (const id of ['anomaly-sensor', 'predict-drivers', 'sequence-puzzle']) {
  render(`submit:${id}`, () => Views.submit.render(app, id));
}
const notFound = Views.submit.render(app, 'nope');
assert.ok(typeof notFound === 'string' && notFound.includes('不存在'));
console.log('  ✓ submit:invalid(empty state)');

// 完整流程：异常挑战
const ch = getChallenge('anomaly-sensor');
const input = { contributor: '测试者', signalType: 'field_observation', rawText: '夜间高低都有跳变，用双侧区间', fields: { ruleType: 'band', lo: 7.2, hi: 13.2 } };
const tr = translateSignal(ch, input);
const gate = evaluate(ch, tr.artifact, ds);
app.draft = { challengeId: ch.id, ...input, translation: tr, gateResult: gate };
render('translate', () => Views.translate.render(app, ch.id));
render('gate:passed', () => Views.gate.render(app, ch.id));
appendEntry(app.ledger, { contributor: '测试者', challengeId: ch.id, board: ch.board, signalType: input.signalType, rawText: input.rawText, translation: tr, gateResult: gate });

// 失败流程：回归只选干扰项
const ch2 = getChallenge('predict-drivers');
const in2 = { contributor: 'bob', signalType: 'causal_hypothesis', rawText: '只看人流', fields: { features: ['x3'] } };
const tr2 = translateSignal(ch2, in2);
const gate2 = evaluate(ch2, tr2.artifact, ds);
appendEntry(app.ledger, { contributor: 'bob', challengeId: ch2.id, board: ch2.board, signalType: in2.signalType, rawText: in2.rawText, translation: tr2, gateResult: gate2 });
app.draft = { challengeId: ch2.id, ...in2, translation: tr2, gateResult: gate2 };
render('gate:failed', () => Views.gate.render(app, ch2.id));

render('ledger', () => Views.ledger.render(app));
render('leaderboard', () => Views.leaderboard.render(app));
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
const te = Views.translate.render(app, ch.id);
const ge = Views.gate.render(app, ch.id);
assert.ok(te.includes('没有待翻译') && ge.includes('还没有闸门结果'));
console.log('  ✓ translate/gate:empty states');

console.log(`\n${n} view renders OK`);
