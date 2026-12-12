// src/views-editor.js — 挑战编辑器（#/editor）。
// 作者工具：按三种闸门构建挑战包 { challenge, dataset }，本地自测门槛可达性，
// 保存到本机 localStorage 并接入挑战广场；可导出 JSON 包，放入 server/registry.mjs 部署到服务端。
// 注意：本模块只在“自测”时动态 import 含答案的 gate-core；普通浏览/服务端模式不加载它。
import { BOARDS, mulberry32, setCustomChallenges } from './engine.js';
import { saveCustomPacks } from './store.js';
import { esc } from './views.js';

const SIGNAL_BY_BOARD = {
  field: ['field_observation', 'anomaly_clue'],
  analogy: ['cross_analogy', 'causal_hypothesis'],
  formal: ['cross_analogy', 'formal_answer'],
};
const BUILTIN_IDS = ['anomaly-sensor', 'predict-drivers', 'sequence-puzzle'];

/* ---------------- 数据生成 / CSV 解析（仅编辑器用，产物会被物化进挑战包） ---------------- */
export function genAnomaly(cfg) {
  const rnd = mulberry32(cfg.seed);
  const N = cfg.N;
  const idx = new Set();
  while (idx.size < cfg.count) idx.add(24 + Math.floor(rnd() * (N - 48)));
  const points = [];
  for (let t = 0; t < N; t++) {
    const base = 10 + 2.2 * Math.sin(t / 11) + 0.35 * Math.sin(t / 3.7);
    const noise = (rnd() - 0.5) * 0.9;
    let v = base + noise;
    let label = 0;
    if (idx.has(t)) {
      const high = rnd() > 0.35;
      v += high ? 3.6 + rnd() * 2.2 : -(3.2 + rnd() * 1.8);
      label = 1;
    }
    points.push({ t, value: +v.toFixed(3), anomaly: label });
  }
  return { id: cfg.id, name: '自定义异常时序', points, baselineRule: cfg.baselineRule };
}

export function genOLS(cfg) {
  const rnd = mulberry32(cfg.seed);
  const rows = [];
  for (let i = 0; i < cfg.N; i++) {
    const x1 = +(rnd() * 10).toFixed(3);
    const x2 = +(rnd() * 10).toFixed(3);
    const x3 = +(rnd() * 10).toFixed(3);
    const y = cfg.c1 * x1 + cfg.c2 * x2 + cfg.c3 * x3 + (rnd() - 0.5) * cfg.noise;
    rows.push({ x1, x2, x3, y: +y.toFixed(3) });
  }
  return { id: cfg.id, name: '自定义回归数据', rows, trainN: cfg.trainN, features: cfg.labels.map((l, i) => ({ key: `x${i + 1}`, label: l })) };
}

function parseCSV(text, kind) {
  const lines = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV 至少需要表头 + 1 行数据');
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const need = kind === 'anomaly' ? ['t', 'value', 'anomaly'] : ['x1', 'x2', 'x3', 'y'];
  for (const col of need) if (!header.includes(col)) throw new Error(`CSV 缺少列 ${col}（表头：${header.join(', ')}）`);
  const rows = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(',').map((s) => s.trim());
    const o = {};
    header.forEach((h, i) => { o[h] = cells[i]; });
    if (kind === 'anomaly') {
      const value = Number(o.value);
      if (!Number.isFinite(value)) throw new Error(`无法解析 value：${o.value}`);
      rows.push({ t: Number(o.t) || rows.length, value: +value.toFixed(3), anomaly: o.anomaly === undefined ? 0 : (Number(o.anomaly) ? 1 : 0) });
    } else {
      const x1 = Number(o.x1), x2 = Number(o.x2), x3 = Number(o.x3), y = Number(o.y);
      if ([x1, x2, x3, y].some((n) => !Number.isFinite(n))) throw new Error(`无法解析回归行：${line}`);
      rows.push({ x1, x2, x3, y: +y.toFixed(3) });
    }
  }
  return rows;
}

// 编辑器内的异常 oracle（网格搜最优双侧规则），用于生成“参考解”自测
export function oracleBand(points) {
  let best = { f1: -1, rule: null };
  const vals = points.map((p) => p.value);
  const loMin = Math.min(...vals), hiMax = Math.max(...vals);
  const f1Of = (pred) => {
    let tp = 0, fp = 0, fn = 0;
    for (let i = 0; i < pred.length; i++) {
      const y = points[i].anomaly;
      if (pred[i] === 1 && y === 1) tp++;
      else if (pred[i] === 1 && y === 0) fp++;
      else if (pred[i] === 0 && y === 1) fn++;
    }
    const P = tp + fp ? tp / (tp + fp) : 0, R = tp + fn ? tp / (tp + fn) : 0;
    return P + R ? (2 * P * R) / (P + R) : 0;
  };
  for (let lo = loMin; lo <= hiMax; lo += 0.25) {
    for (let hi = lo + 0.5; hi <= hiMax; hi += 0.25) {
      const f1 = f1Of(points.map((p) => (p.value < lo || p.value > hi ? 1 : 0)));
      if (f1 > best.f1) best = { f1, rule: { kind: 'anomaly-rule', ruleType: 'band', lo: +lo.toFixed(2), hi: +hi.toFixed(2) } };
    }
  }
  return best;
}

/* ---------------- 从表单构建挑战包 ---------------- */
function num(root, id, dflt) {
  const el = root.querySelector(`#${id}`);
  if (!el || el.value.trim() === '') return dflt;
  const n = Number(el.value);
  return Number.isFinite(n) ? n : dflt;
}
function str(root, id, dflt = '') {
  const el = root.querySelector(`#${id}`);
  const v = el ? el.value.trim() : '';
  return v === '' ? dflt : v;
}
function slugify(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function buildPack(root, app) {
  const errors = [];
  const id = slugify(str(root, 'ed-id'));
  const title = str(root, 'ed-title');
  const board = str(root, 'ed-board', 'field');
  const gate = str(root, 'ed-gate', 'exact');
  const summary = str(root, 'ed-summary');
  const brief = str(root, 'ed-brief');
  const baselineNote = str(root, 'ed-baseline', '无');
  if (!id) errors.push('挑战 ID（slug）必填，如 my-sensor');
  if (BUILTIN_IDS.includes(id)) errors.push(`ID「${id}」与内置挑战冲突，请换一个`);
  if (!title) errors.push('标题必填');
  if (!summary) errors.push('一句话摘要必填');
  if (!brief) errors.push('任务说明（brief）必填');

  const challenge = {
    id: id || 'draft', board, title: title || '未命名挑战', gate, datasetKey: id || 'draft',
    summary: summary || '（待补充）', brief: brief || '（待补充）', baselineNote,
    signalTypes: SIGNAL_BY_BOARD[board] || ['cross_analogy'],
  };
  let dataset = null;

  if (gate === 'exact') {
    const prompt = str(root, 'ed-ex-prompt');
    const answer = num(root, 'ed-ex-answer', NaN);
    const explain = str(root, 'ed-ex-explain');
    if (!prompt) errors.push('精确题题干（prompt）必填');
    if (!Number.isFinite(answer)) errors.push('精确题答案必须是数字');
    challenge.fields = [{ key: 'answer', label: '你的答案（整数）', type: 'number', placeholder: '如 100' }];
    challenge.pass = { exact: true };
    dataset = { id, prompt: prompt || '', answer: Number.isFinite(answer) ? answer : null, explain: explain || '' };
  }

  if (gate === 'anomaly-f1') {
    const source = root.querySelector('input[name="ed-an-src"]:checked')?.value || 'generated';
    const f1 = num(root, 'ed-an-f1', 0.8);
    const beat = num(root, 'ed-an-beat', 0.05);
    challenge.pass = { f1, beatBaseline: beat };
    challenge.fields = [
      { key: 'ruleType', label: '你主张的异常规则', type: 'select', options: [
        { v: 'high', l: '仅偏高：value > T' }, { v: 'low', l: '仅偏低：value < T' }, { v: 'band', l: '双侧区间：value < lo 或 value > hi' }] },
      { key: 'threshold', label: '阈值 T（单侧）', type: 'number', placeholder: '如 13.0', showWhen: { ruleType: ['high', 'low'] } },
      { key: 'lo', label: '下界 lo（双侧）', type: 'number', placeholder: '如 7.5', showWhen: { ruleType: ['band'] } },
      { key: 'hi', label: '上界 hi（双侧）', type: 'number', placeholder: '如 13.0', showWhen: { ruleType: ['band'] } },
    ];
    const baseType = str(root, 'ed-an-baseline-type', 'high');
    const baselineRule = { kind: 'anomaly-rule', ruleType: baseType };
    if (baseType === 'band') { baselineRule.lo = num(root, 'ed-an-baseline-lo', null); baselineRule.hi = num(root, 'ed-an-baseline-hi', null); }
    else baselineRule.threshold = num(root, 'ed-an-baseline-threshold', null);

    if (source === 'csv') {
      try {
        const points = parseCSV(str(root, 'ed-an-csv'), 'anomaly');
        if (!points.some((p) => p.anomaly === 1)) errors.push('CSV 中没有任何 anomaly=1 的异常点，无法计算召回/F1');
        dataset = { id, name: '自定义异常时序（CSV）', points, baselineRule };
      } catch (e) { errors.push(e.message); }
    } else {
      const seed = num(root, 'ed-an-seed', 20261212);
      const N = Math.round(num(root, 'ed-an-N', 240));
      const count = Math.round(num(root, 'ed-an-count', 14));
      if (count >= N - 48) errors.push('异常数量过多（需 < N-48）');
      dataset = genAnomaly({ id, seed, N, count, baselineRule });
    }
  }

  if (gate === 'ols-mae') {
    const source = root.querySelector('input[name="ed-ol-src"]:checked')?.value || 'generated';
    const improve = num(root, 'ed-ol-improve', 0.15);
    const labels = [str(root, 'ed-ol-l1', '气温'), str(root, 'ed-ol-l2', '节假日'), str(root, 'ed-ol-l3', '人流量')];
    challenge.pass = { improvement: improve };
    challenge.fields = [{ key: 'features', label: '你认为进入模型的特征（可多选）', type: 'multiselect', options: [
      { v: 'x1', l: labels[0] }, { v: 'x2', l: labels[1] }, { v: 'x3', l: labels[2] }] }];
    if (source === 'csv') {
      try {
        const rows = parseCSV(str(root, 'ed-ol-csv'), 'ols');
        const trainN = Math.min(Math.round(num(root, 'ed-ol-trainN-csv', 90)), rows.length - 1);
        if (trainN < 2 || rows.length - trainN < 1) errors.push('训练/测试划分不合理：至少 2 行训练、1 行测试');
        dataset = { id, name: '自定义回归数据（CSV）', rows, trainN, features: labels.map((l, i) => ({ key: `x${i + 1}`, label: l })) };
      } catch (e) { errors.push(e.message); }
    } else {
      const seed = num(root, 'ed-ol-seed', 777);
      const N = Math.round(num(root, 'ed-ol-N', 120));
      const trainN = Math.round(num(root, 'ed-ol-trainN', 90));
      if (trainN < 2 || trainN >= N) errors.push('训练集行数需在 2 与 N-1 之间');
      dataset = genOLS({ id, seed, N, trainN, c1: num(root, 'ed-ol-c1', 2), c2: num(root, 'ed-ol-c2', 1.5), c3: num(root, 'ed-ol-c3', 0), noise: num(root, 'ed-ol-noise', 2.4), labels });
    }
  }

  return { pack: { challenge, dataset }, errors };
}

// 用参考解在本地评测，验证门槛可达
export async function selfTest(pack) {
  const core = await import('./gate-core.js');
  const { challenge, dataset } = pack;
  const datasets = { [challenge.datasetKey]: dataset };
  const refs = [];
  if (challenge.gate === 'exact') {
    refs.push({ name: '真值答案', artifact: { kind: 'exact-answer', answer: dataset.answer } });
  } else if (challenge.gate === 'anomaly-f1') {
    const oracle = oracleBand(dataset.points);
    refs.push({ name: 'oracle 最优双侧规则', artifact: oracle.rule, oracleF1: oracle.f1 });
    refs.push({ name: '基线规则', artifact: dataset.baselineRule });
  } else if (challenge.gate === 'ols-mae') {
    // 参考解：用全部特征拟合（生成数据里系数为 0 的干扰项会被 OLS 自动压到近 0，不影响通过）
    refs.push({ name: '全部特征 OLS', artifact: { kind: 'ols', features: dataset.features.map((f) => f.key) } });
  }
  const results = refs.map((r) => ({ name: r.name, artifact: r.artifact, result: core.evaluate(challenge, r.artifact, datasets) }));
  const reachable = results.some((r) => r.result.passed);
  return { reachable, results };
}

/* ---------------- 视图 ---------------- */
function editor(app) {
  const saved = app.customPacks || [];
  const boardOpts = Object.values(BOARDS).map((b) => `<option value="${b.id}">${b.label}</option>`).join('');
  const savedRows = saved.length ? saved.map((p) => `
    <div class="ledger-entry">
      <div class="ledger-head">
        <span class="ledger-seq">${esc(p.challenge.id)}</span>
        <span class="chip board" style="background:${BOARDS[p.challenge.board]?.color || '#6b7c8f'}">${esc(BOARDS[p.challenge.board]?.label || p.challenge.board)}</span>
        <span class="chip">${esc(p.challenge.gate)}</span>
        <span class="small muted">${esc(p.challenge.title)}</span>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" data-action="ed-export" data-id="${esc(p.challenge.id)}">导出 JSON 包</button>
        <button class="btn btn-danger btn-sm" data-action="ed-delete" data-id="${esc(p.challenge.id)}">删除</button>
      </div>
    </div>`).join('') : '<div class="empty">还没有自定义挑战。填好下面的表单，自测通过后保存。</div>';

  return `
  <div class="section-head">
    <div><h2>挑战编辑器</h2><div class="sub">把你的研究问题做成一个“可验证闸门”挑战 · 本地自测 · 导出部署</div></div>
    <a class="btn btn-ghost btn-sm" href="#/">返回挑战广场</a>
  </div>

  <div class="callout">
    <strong>这是什么：</strong>每个挑战包 = 公开的题目元数据（标题/题干/字段/门槛）+ 隐藏的数据集与答案。
    保存到本机后立即出现在挑战广场（本地演示闸门）；导出 JSON 包放进 <code>server/registry.mjs</code> 重新部署 Worker，即可让所有用户走<strong>服务端隐藏闸门</strong>。
    编辑器的“自测”会在你本机临时加载评测内核；普通提交/浏览在服务端模式下不会加载它。
  </div>

  <div class="panel">
    <h3>1 · 基本信息</h3>
    <div class="form-grid">
      <div class="form-field"><label>挑战 ID（英文 slug，唯一）</label><input id="ed-id" autocomplete="off" placeholder="my-sensor-2026"></div>
      <div class="form-field"><label>所属板块</label><select id="ed-board">${boardOpts}</select></div>
      <div class="form-field full"><label>标题</label><input id="ed-title" autocomplete="off" placeholder="例如：夜间水质传感器异常阈值该怎么定？"></div>
      <div class="form-field full"><label>一句话摘要</label><input id="ed-summary" autocomplete="off" placeholder="这个挑战在检验什么信号？"></div>
      <div class="form-field full"><label>任务说明（brief，会展示给提交者；不要在这里写答案/系数）</label><textarea id="ed-brief" rows="3" placeholder="描述数据、任务、闸门与门槛。题干不得泄露答案。"></textarea></div>
      <div class="form-field"><label>基线说明（可选）</label><input id="ed-baseline" autocomplete="off" placeholder="如：朴素规则 value>13.2"></div>
      <div class="form-field"><label>闸门类型</label>
        <select id="ed-gate">
          <option value="exact">精确匹配（答案是确定值，如数列/数值）</option>
          <option value="anomaly-f1">异常检测 F1（规则 + 隐藏标签）</option>
          <option value="ols-mae">回归特征选择 MAE（选特征 + 隐藏测试集）</option>
        </select>
      </div>
    </div>

    <h3 style="margin-top:22px">2 · 闸门与数据</h3>

    <!-- 精确题 -->
    <div class="ed-block" data-gate-block="exact">
      <div class="form-grid">
        <div class="form-field full"><label>题干 prompt</label><input id="ed-ex-prompt" autocomplete="off" placeholder="2, 6, 12, 20, 30, ?"></div>
        <div class="form-field"><label>正确答案（数字）</label><input id="ed-ex-answer" type="number" step="any" inputmode="decimal" placeholder="42"></div>
        <div class="form-field full"><label>解析（仅答对时回传）</label><textarea id="ed-ex-explain" rows="2" placeholder="第 n 项 = n(n+1)"></textarea></div>
      </div>
    </div>

    <!-- 异常 F1 -->
    <div class="ed-block" data-gate-block="anomaly-f1" hidden>
      <div class="form-field"><label>数据来源</label>
        <div style="display:flex;gap:16px;padding-top:6px">
          <label><input type="radio" name="ed-an-src" value="generated" checked> 内置生成器</label>
          <label><input type="radio" name="ed-an-src" value="csv"> 粘贴 CSV</label>
        </div>
      </div>
      <div class="ed-sub" data-an-src="generated">
        <div class="form-grid">
          <div class="form-field"><label>随机种子</label><input id="ed-an-seed" type="number" step="any" value="20261212"></div>
          <div class="form-field"><label>点数 N</label><input id="ed-an-N" type="number" step="any" value="240"></div>
          <div class="form-field"><label>植入异常数</label><input id="ed-an-count" type="number" step="any" value="14"></div>
          <div class="form-field"><label>基线规则类型</label>
            <select id="ed-an-baseline-type"><option value="high">仅偏高 high</option><option value="low">仅偏低 low</option><option value="band">双侧 band</option></select>
          </div>
          <div class="form-field" data-an-base="high"><label>基线阈值 T</label><input id="ed-an-baseline-threshold" type="number" step="any" value="13.2"></div>
          <div class="form-field" data-an-base="band" hidden><label>基线下界 lo</label><input id="ed-an-baseline-lo" type="number" step="any" value="7.2"></div>
          <div class="form-field" data-an-base="band" hidden><label>基线上界 hi</label><input id="ed-an-baseline-hi" type="number" step="any" value="13.2"></div>
        </div>
      </div>
      <div class="ed-sub" data-an-src="csv" hidden>
        <div class="form-field"><label>CSV（表头 t,value,anomaly；anomaly 取 0/1）</label><textarea id="ed-an-csv" rows="5" class="ed-json" placeholder="t,value,anomaly&#10;0,10.1,0&#10;1,10.4,0&#10;2,15.8,1"></textarea></div>
      </div>
      <div class="form-grid" style="margin-top:10px">
        <div class="form-field"><label>通过门槛 F1 ≥</label><input id="ed-an-f1" type="number" step="any" value="0.8"></div>
        <div class="form-field"><label>且高于基线 ≥</label><input id="ed-an-beat" type="number" step="any" value="0.05"></div>
      </div>
    </div>

    <!-- OLS -->
    <div class="ed-block" data-gate-block="ols-mae" hidden>
      <div class="form-field"><label>数据来源</label>
        <div style="display:flex;gap:16px;padding-top:6px">
          <label><input type="radio" name="ed-ol-src" value="generated" checked> 内置生成器</label>
          <label><input type="radio" name="ed-ol-src" value="csv"> 粘贴 CSV</label>
        </div>
      </div>
      <div class="ed-sub" data-ol-src="generated">
        <div class="form-grid">
          <div class="form-field"><label>随机种子</label><input id="ed-ol-seed" type="number" step="any" value="777"></div>
          <div class="form-field"><label>总行数 N</label><input id="ed-ol-N" type="number" step="any" value="120"></div>
          <div class="form-field"><label>训练行数 trainN</label><input id="ed-ol-trainN" type="number" step="any" value="90"></div>
          <div class="form-field"><label>噪声幅度（±）</label><input id="ed-ol-noise" type="number" step="any" value="2.4"></div>
          <div class="form-field"><label>系数 c1（x1）</label><input id="ed-ol-c1" type="number" step="any" value="2"></div>
          <div class="form-field"><label>系数 c2（x2）</label><input id="ed-ol-c2" type="number" step="any" value="1.5"></div>
          <div class="form-field"><label>系数 c3（x3，设 0 即干扰项）</label><input id="ed-ol-c3" type="number" step="any" value="0"></div>
        </div>
      </div>
      <div class="ed-sub" data-ol-src="csv" hidden>
        <div class="form-field"><label>CSV（表头 x1,x2,x3,y）</label><textarea id="ed-ol-csv" rows="5" class="ed-json" placeholder="x1,x2,x3,y&#10;3.2,1.1,8.4,10.2"></textarea></div>
        <div class="form-field" style="max-width:240px"><label>训练行数 trainN（其余为隐藏测试）</label><input id="ed-ol-trainN-csv" type="number" step="any" value="90"></div>
      </div>
      <div class="form-grid" style="margin-top:10px">
        <div class="form-field"><label>特征 x1 显示名</label><input id="ed-ol-l1" value="气温"></div>
        <div class="form-field"><label>特征 x2 显示名</label><input id="ed-ol-l2" value="节假日"></div>
        <div class="form-field"><label>特征 x3 显示名</label><input id="ed-ol-l3" value="人流量"></div>
        <div class="form-field"><label>通过门槛：MAE 改善 ≥</label><input id="ed-ol-improve" type="number" step="any" value="0.15"></div>
      </div>
    </div>

    <div id="ed-selftest" style="margin-top:16px"></div>

    <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap;align-items:center">
      <button class="btn btn-primary" data-action="ed-selftest">生成并自测门槛</button>
      <button class="btn btn-success" data-action="ed-save">保存到本机挑战广场</button>
      <button class="btn btn-ghost" data-action="ed-export-current">导出当前挑战包 JSON</button>
      <label class="small muted" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ed-override"> 我知道门槛可能不可达，仍要保存</label>
    </div>
  </div>

  <div class="panel">
    <h3>已保存的自定义挑战（${saved.length}）</h3>
    ${savedRows}
  </div>

  <div class="panel">
    <h3>部署到服务端隐藏闸门</h3>
    <ol class="prose" style="padding-left:20px;line-height:1.9">
      <li>点“导出 JSON 包”，得到 <code>{ challenge, dataset }</code>。</li>
      <li>把它粘贴进 <code>server/registry.mjs</code> 的 <code>CUSTOM_PACKS</code> 数组（或设为 Worker 环境变量 <code>CUSTOM_PACKS</code>）。</li>
      <li>在本仓库目录执行 <code>npx wrangler login</code> 后 <code>npm run deploy:gate</code>（即 <code>wrangler deploy</code>）。</li>
      <li>在提交页“闸门模式”选“服务端闸门”，填入 Worker 地址；答案只留在服务端。</li>
    </ol>
    <div class="callout">安全提醒：导出包内含隐藏答案/数据集，<strong>不要</strong>把它提交到公开仓库的前端目录；服务端 <code>server/</code> 与 <code>worker/</code> 是部署侧代码。若要开源题库，建议只公开 <code>challenge</code> 元数据，数据集单独通过私有 registry 注入。</div>
  </div>

  <div class="panel" id="ed-export-panel" hidden>
    <h3>挑战包 JSON</h3>
    <textarea id="ed-export-json" class="ed-json" rows="12" readonly></textarea>
    <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
      <button class="btn btn-primary btn-sm" data-action="ed-copy">复制 JSON</button>
      <button class="btn btn-ghost btn-sm" data-action="ed-download">下载 .json 文件</button>
    </div>
  </div>`;
}

/* ---------------- 事件绑定 ---------------- */
function bindEditor(root, app) {
  const gateSel = root.querySelector('#ed-gate');
  const blocks = [...root.querySelectorAll('[data-gate-block]')];
  const toggleGate = () => {
    const g = gateSel.value;
    blocks.forEach((b) => { b.hidden = b.dataset.gateBlock !== g; });
  };
  gateSel.addEventListener('change', toggleGate); toggleGate();

  // 异常来源 / 基线类型联动
  root.querySelectorAll('input[name="ed-an-src"]').forEach((r) => r.addEventListener('change', () => {
    const src = root.querySelector('input[name="ed-an-src"]:checked').value;
    root.querySelectorAll('[data-an-src]').forEach((d) => { d.hidden = d.dataset.anSrc !== src; });
  }));
  const baseType = root.querySelector('#ed-an-baseline-type');
  baseType?.addEventListener('change', () => {
    const t = baseType.value;
    root.querySelectorAll('[data-an-base]').forEach((d) => { d.hidden = d.dataset.anBase !== t; });
  });
  // OLS 来源联动（CSV 时 trainN 用专门字段）
  root.querySelectorAll('input[name="ed-ol-src"]').forEach((r) => r.addEventListener('change', () => {
    const src = root.querySelector('input[name="ed-ol-src"]:checked').value;
    root.querySelectorAll('[data-ol-src]').forEach((d) => { d.hidden = d.dataset.olSrc !== src; });
  }));

  const renderSelfTest = (res) => {
    const box = root.querySelector('#ed-selftest');
    if (!res) { box.innerHTML = ''; return; }
    const rows = res.results.map((r) => {
      const m = r.result.metrics || {};
      const metric = r.result.gate === 'exact' ? `答案=${m.submitted}`
        : r.result.gate === 'anomaly-f1' ? `F1=${m.f1}（基线 ${r.result.baseline?.f1 ?? '—'}）`
        : `MAE=${m.mae}，改善 ${(100 * (m.improvement || 0)).toFixed(1)}%`;
      return `<div class="ledger-entry" style="margin-bottom:8px">
        <div class="ledger-head"><span class="chip ${r.result.passed ? 'pass' : 'fail'}">${r.result.passed ? '通过' : '未通过'}</span><b>${esc(r.name)}</b><span class="small">${esc(metric)}</span></div>
        <div class="small muted" style="margin-top:4px">${esc(r.result.reason || '')}</div>
      </div>`;
    }).join('');
    box.innerHTML = `<div class="callout ${res.reachable ? '' : 'bad'}">
      <strong>${res.reachable ? '✓ 门槛可达：存在参考解通过。' : '⚠ 门槛可能不可达：所有参考解都未通过，请放宽门槛或检查数据。'}</strong>
      <div style="margin-top:8px">${rows}</div>
    </div>`;
  };

  const buildAndTest = async () => {
    const { pack, errors } = buildPack(root, app);
    if (errors.length) {
      root.querySelector('#ed-selftest').innerHTML = `<div class="callout bad"><strong>表单有问题：</strong><ul style="margin:6px 0 0 18px">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
      return null;
    }
    const res = await selfTest(pack);
    renderSelfTest(res);
    app._editorLastPack = pack;
    app._editorLastTest = res;
    return { pack, res };
  };

  root.querySelector('[data-action="ed-selftest"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = '自测中…';
    try { await buildAndTest(); } finally { btn.disabled = false; btn.textContent = '生成并自测门槛'; }
  });

  root.querySelector('[data-action="ed-save"]')?.addEventListener('click', async () => {
    const built = await buildAndTest();
    if (!built) return;
    const { pack, res } = built;
    const override = root.querySelector('#ed-override')?.checked;
    if (!res.reachable && !override) {
      app.toast('自测未通过：请先调整门槛/数据，或勾选“仍要保存”', 'err');
      return;
    }
    const packs = app.customPacks.filter((p) => p.challenge.id !== pack.challenge.id);
    packs.push(pack);
    app.customPacks = packs;
    saveCustomPacks(packs);
    setCustomChallenges(packs.map((p) => p.challenge));
    app.toast(`已保存挑战「${pack.challenge.title}」并接入挑战广场`, 'ok');
    app.render();
  });

  const fillExport = (pack) => {
    const panel = root.querySelector('#ed-export-panel');
    const ta = root.querySelector('#ed-export-json');
    ta.value = JSON.stringify(pack, null, 2);
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  root.querySelector('[data-action="ed-export-current"]')?.addEventListener('click', async () => {
    let pack = app._editorLastPack;
    if (!pack) {
      const built = await buildAndTest();
      if (!built) return;
      pack = built.pack;
    }
    fillExport(pack);
  });

  root.querySelector('[data-action="ed-copy"]')?.addEventListener('click', async () => {
    const ta = root.querySelector('#ed-export-json');
    try { await navigator.clipboard.writeText(ta.value); app.toast('已复制挑战包 JSON', 'ok'); }
    catch { ta.select(); document.execCommand('copy'); app.toast('已全选，请手动复制', 'ok'); }
  });
  root.querySelector('[data-action="ed-download"]')?.addEventListener('click', () => {
    const ta = root.querySelector('#ed-export-json');
    const id = (app._editorLastPack?.challenge.id) || 'challenge';
    const blob = new Blob([ta.value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${id}.pack.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // 已保存列表：导出 / 删除（事件委托到 root）
  root.addEventListener('click', (e) => {
    const exp = e.target.closest('[data-action="ed-export"]');
    const del = e.target.closest('[data-action="ed-delete"]');
    if (exp) {
      const id = exp.dataset.id;
      const pack = app.customPacks.find((p) => p.challenge.id === id);
      if (pack) fillExport(pack);
    }
    if (del) {
      const id = del.dataset.id;
      if (!window.confirm(`删除自定义挑战「${id}」？此操作只删本机副本。`)) return;
      const packs = app.customPacks.filter((p) => p.challenge.id !== id);
      app.customPacks = packs; saveCustomPacks(packs);
      setCustomChallenges(packs.map((p) => p.challenge));
      app.toast('已删除', 'ok'); app.render();
    }
  });
}

export const EditorViews = {
  editor: { render: editor, bind: bindEditor },
};
