// src/viz.js
// 纯展示可视化：挑战详情页的“题目侧公开示意图”。
// 全部为无 DOM 的纯字符串函数，Node 冒烟测试可直接渲染；不包含任何隐藏标签/真值/答案。
// 注意：line/scatter/heatmap 用固定种子生成“示意形态”，与 gate-core 的隐藏评测集不是同一批数据；
//       bars（配送观测）与 sequence/gridpath 来自 challenge.chart 内联的公开题目数据。
import { mulberry32 } from './engine.js';

const COLORS = {
  blue: '#3b5bdb', blueSoft: '#eaf0ff', teal: '#0ca678', violet: '#7048e8',
  amber: '#e8890c', red: '#e03131', ink: '#16202c', muted: '#6b7c8f',
  line: '#e3e8ef', grid: '#eef1f6',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const W = 560, H = 250, PL = 48, PR = 18, PT = 18, PB = 40;
const svgOpen = () => `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" xmlns="http://www.w3.org/2000/svg">`;

/* ---------- 时序折线（示意） ---------- */
function modelLine(spec) {
  const rnd = mulberry32(spec.seed || 1);
  const n = spec.n || 80;
  const pts = [];
  for (let t = 0; t < n; t++) {
    const v = 10 + 2.2 * Math.sin(t / 11) + 0.35 * Math.sin(t / 3.7) + (rnd() - 0.5) * 0.9;
    pts.push([t, +v.toFixed(2)]);
  }
  return { kind: 'line', pts, label: spec.label };
}
function renderLine(m) {
  const n = m.pts.length;
  const xs = m.pts.map((p) => p[0]), ys = m.pts.map((p) => p[1]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys);
  const X = (t) => PL + ((t - xmin) / (xmax - xmin || 1)) * (W - PL - PR);
  const Y = (v) => PT + (1 - (v - ymin) / (ymax - ymin || 1)) * (H - PT - PB);
  const d = m.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
  let grid = '';
  for (let g = 0; g <= 3; g++) {
    const v = ymin + ((ymax - ymin) * g) / 3;
    const y = Y(v);
    grid += `<line x1="${PL}" y1="${y.toFixed(1)}" x2="${W - PR}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" stroke-width="1"/>`;
    grid += `<text x="${PL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="chart-tick">${v.toFixed(0)}</text>`;
  }
  return svgOpen() + grid
    + `<path d="${d}" fill="none" stroke="${COLORS.blue}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<line x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}" stroke="${COLORS.line}" stroke-width="1.2"/>`
    + `<text x="${(PL + W - PR) / 2}" y="${H - 12}" text-anchor="middle" class="chart-axis">时间 t →</text>`
    + `</svg>`;
}

/* ---------- 散点（示意，不标标签） ---------- */
function modelScatter(spec) {
  const rnd = mulberry32(spec.seed || 2);
  const n = spec.n || 60;
  const pts = [];
  for (let i = 0; i < n; i++) {
    let x, y;
    if (spec.xKey === 'hum') {
      x = 55 + rnd() * 43;
      y = Math.max(0, (x - 55) / 43 * 12 + (rnd() - 0.5) * 5 + rnd() * 2);
    } else if (spec.xKey === 'att') {
      x = 40 + rnd() * 60;
      y = Math.max(20, x * 0.78 + (rnd() - 0.5) * 24);
    } else {
      x = rnd() * 10;
      y = 2 * x + (rnd() - 0.5) * 6 + rnd() * 2;
    }
    pts.push([+x.toFixed(2), +y.toFixed(2)]);
  }
  return { kind: 'scatter', pts, xLabel: spec.xLabel, yLabel: spec.yLabel, label: spec.label };
}
function renderScatter(m) {
  const xs = m.pts.map((p) => p[0]), ys = m.pts.map((p) => p[1]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys);
  const X = (v) => PL + ((v - xmin) / (xmax - xmin || 1)) * (W - PL - PR);
  const Y = (v) => PT + (1 - (v - ymin) / (ymax - ymin || 1)) * (H - PT - PB);
  let grid = '';
  for (let g = 0; g <= 3; g++) {
    const v = ymin + ((ymax - ymin) * g) / 3;
    const y = Y(v);
    grid += `<line x1="${PL}" y1="${y.toFixed(1)}" x2="${W - PR}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" stroke-width="1"/>`;
    grid += `<text x="${PL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="chart-tick">${v.toFixed(0)}</text>`;
  }
  const dots = m.pts.map((p) => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="3.6" fill="${COLORS.blue}" fill-opacity="0.5"/>`).join('');
  return svgOpen() + grid + dots
    + `<line x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}" stroke="${COLORS.line}" stroke-width="1.2"/>`
    + `<text x="${(PL + W - PR) / 2}" y="${H - 12}" text-anchor="middle" class="chart-axis">${esc(m.xLabel || 'x')}</text>`
    + `<text x="${PL}" y="${PT - 6}" class="chart-axis">${esc(m.yLabel || 'y')}</text>`
    + `</svg>`;
}

/* ---------- 密度热力网格（示意等级，不标精确人数） ---------- */
function modelHeatmap(spec) {
  const rnd = mulberry32(spec.seed || 3);
  const rows = spec.gridRows || spec.rows || 6, cols = spec.gridCols || spec.cols || 8;
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const u = rnd();
      row.push(u < 0.5 ? 0 : u < 0.8 ? 1 : 2);
    }
    grid.push(row);
  }
  return { kind: 'heatmap', grid, rows, cols, label: spec.label };
}
function renderHeatmap(m) {
  const { rows, cols, grid } = m;
  const gw = W - PL - PR, gh = H - PT - PB - 14;
  const cell = Math.min(gw / cols, gh / rows);
  const ox = PL + (gw - cell * cols) / 2;
  const oy = PT + (gh - cell * rows) / 2;
  const fill = ['#e9ecef', '#74c0fc', '#1971c2'];
  let rects = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lv = grid[r][c];
      rects += `<rect x="${(ox + c * cell + 1).toFixed(1)}" y="${(oy + r * cell + 1).toFixed(1)}" width="${(cell - 2).toFixed(1)}" height="${(cell - 2).toFixed(1)}" rx="3" fill="${fill[lv]}"/>`;
    }
  }
  const legend = [['低', fill[0]], ['中', fill[1]], ['高', fill[2]]].map(([t, col], i) =>
    `<rect x="${PL + i * 76}" y="${H - 18}" width="14" height="14" rx="3" fill="${col}"/><text x="${PL + i * 76 + 20}" y="${H - 7}" class="chart-axis">${t}密度</text>`).join('');
  return svgOpen() + rects + legend + `</svg>`;
}

/* ---------- 横向条形（公开观测值，HTML/CSS） ---------- */
function renderBars(m) {
  const items = m.items || [];
  const max = Math.max(...items.map((i) => i.value), 1);
  const rows = items.map((i) => `
    <div class="bar-row">
      <span class="bar-label" title="${esc(i.label)}">${esc(i.label)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${((i.value / max) * 100).toFixed(1)}%"></span></span>
      <span class="bar-val">${i.value}</span>
    </div>`).join('');
  return `<div class="bar-chart">${rows}</div>`;
}

/* ---------- 数列卡片 ---------- */
function renderSequence(m) {
  const terms = m.terms || [];
  const cards = terms.map((t, i) => `
    <div class="seq-cell">
      <span class="seq-num">${esc(t)}</span>
      ${i < terms.length - 1 ? `<span class="seq-diff">+${terms[i + 1] - t}</span>` : ''}
    </div>`).join('');
  return `<div class="seq-chart">${cards}<div class="seq-cell seq-q"><span class="seq-num">?</span></div></div>`;
}

/* ---------- 网格路径（格点 + 起终点） ---------- */
function renderGridPath(m) {
  const n = m.points || 3;
  const size = Math.min(W - PL - PR, H - PT - PB - 6);
  const step = size / (n - 1);
  const ox = PL + (W - PL - PR - size) / 2;
  const oy = PT + (H - PT - PB - 6 - size) / 2;
  let lines = '';
  for (let i = 0; i < n; i++) {
    lines += `<line x1="${ox}" y1="${(oy + i * step).toFixed(1)}" x2="${ox + size}" y2="${(oy + i * step).toFixed(1)}" stroke="${COLORS.line}" stroke-width="1.2"/>`;
    lines += `<line x1="${(ox + i * step).toFixed(1)}" y1="${oy}" x2="${(ox + i * step).toFixed(1)}" y2="${oy + size}" stroke="${COLORS.line}" stroke-width="1.2"/>`;
  }
  let dots = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    dots += `<circle cx="${(ox + c * step).toFixed(1)}" cy="${(oy + r * step).toFixed(1)}" r="4" fill="${COLORS.blue}" fill-opacity="0.85"/>`;
  }
  dots += `<circle cx="${ox}" cy="${oy}" r="7" fill="${COLORS.teal}"/><text x="${ox - 10}" y="${oy - 10}" text-anchor="end" class="chart-axis">起点</text>`;
  dots += `<circle cx="${ox + size}" cy="${oy + size}" r="7" fill="${COLORS.amber}"/><text x="${ox + size + 10}" y="${oy + size + 18}" class="chart-axis">终点</text>`;
  return svgOpen() + lines + dots + `</svg>`;
}

/* ---------- 模型与渲染入口 ---------- */
export function chartModel(ch) {
  const spec = ch?.chart;
  if (!spec) return null;
  if (spec.kind === 'line') return modelLine(spec);
  if (spec.kind === 'scatter') return modelScatter(spec);
  if (spec.kind === 'heatmap') return modelHeatmap(spec);
  if (spec.kind === 'bars') return { kind: 'bars', items: spec.items || [], label: spec.label };
  if (spec.kind === 'sequence') return { kind: 'sequence', terms: spec.terms || [], label: spec.label };
  if (spec.kind === 'gridpath') return { kind: 'gridpath', points: spec.gridN || spec.points || 3, label: spec.label };
  return null;
}

export function renderChart(ch) {
  const m = chartModel(ch);
  if (!m) return '';
  let body = '';
  if (m.kind === 'line') body = renderLine(m);
  else if (m.kind === 'scatter') body = renderScatter(m);
  else if (m.kind === 'heatmap') body = renderHeatmap(m);
  else if (m.kind === 'bars') body = renderBars(m);
  else if (m.kind === 'sequence') body = renderSequence(m);
  else if (m.kind === 'gridpath') body = renderGridPath(m);
  return `<figure class="chart-figure">${body}`
    + (m.label ? `<figcaption class="chart-caption">${esc(m.label)}</figcaption>` : '')
    + `<div class="chart-footnote">公开示意数据，用于理解数据形态；正式闸门在隐藏评测集上运行。</div>`
    + `</figure>`;
}
