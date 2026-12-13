// src/views-challenge.js
// 案例详情页（#/challenge/:id）+ 信号墙 + 成就页（#/achievements）。
// 详情页是“看数据 → 理解门槛 → 看别人的信号 → 提交”的漏斗中枢；信号墙按挑战聚合账本。
import { BOARDS, FIELDS, GATE_META, getChallenge } from './engine.js';
import { renderChart } from './viz.js';
import { deriveAchievements, unlockedCount } from './achievements.js';
import { esc } from './views.js';

function fmtTime(iso) {
  try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch { return iso; }
}
function fieldChips(ids) {
  return (ids || []).map((id) => {
    const f = FIELDS[id];
    return f ? `<span class="chip field-chip">${f.emoji} ${esc(f.label)}</span>` : '';
  }).join('');
}
function difficultyDots(level) {
  const n = level === '入门' ? 1 : level === '挑战' ? 3 : 2;
  return `<span class="diff-dots" title="难度：${esc(level || '入门')}">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<b>${esc(level || '入门')}</b></span>`;
}

/* ============================ 案例详情 + 信号墙 ============================ */
function signalWall(app, ch) {
  const entries = (app.ledger?.entries || []).filter((e) => e.kind === 'contribution' && e.challengeId === ch.id);
  if (!entries.length) {
    return `<div class="empty signal-empty"><div class="big">🛰️</div>还没有信号。<br>成为第一个把<strong>另一个场域</strong>的视角送进来的人。</div>`;
  }
  const passed = entries.filter((e) => e.gate?.passed).length;
  const rows = [...entries].reverse().map((e) => {
    const f = e.field ? FIELDS[e.field] : null;
    const ok = !!e.gate?.passed;
    return `
    <div class="signal-card ${ok ? 'is-pass' : ''}">
      <div class="signal-head">
        <span class="signal-who">${esc(e.contributor)}</span>
        ${f ? `<span class="chip field-chip">${f.emoji} ${esc(f.label)}</span>` : ''}
        <span class="chip ${ok ? 'pass' : 'fail'}">${ok ? '已验证' : '未通过'}</span>
        <span class="signal-time">${fmtTime(e.ts)}</span>
      </div>
      <div class="signal-text">${esc(e.rawText)}</div>
      ${e.translation?.hypothesis ? `<div class="signal-hyp">↳ ${esc(e.translation.hypothesis)}</div>` : ''}
      ${e.gate?.reason ? `<div class="signal-gate">${esc(e.gate.reason)}</div>` : ''}
    </div>`;
  }).join('');
  return `
  <div class="signal-wall-head">
    <h3>信号墙 <span class="muted small">（${entries.length} 条提交 · ${passed} 条过闸）</span></h3>
    <span class="small muted">只按客观闸门标记，不按点赞排序</span>
  </div>
  <div class="signal-wall">${rows}</div>`;
}

function detailView(app, id) {
  const ch = getChallenge(id);
  if (!ch) {
    return `<div class="empty"><div class="big">🧭</div>案例不存在或已被移除。<br><a class="btn btn-primary" style="margin-top:14px" href="#/">返回挑战广场</a></div>`;
  }
  const b = BOARDS[ch.board] || { label: ch.board, color: '#6b7c8f', emoji: '' };
  const gm = GATE_META[ch.gate] || { label: ch.gate, icon: '🎯' };
  const entries = (app.ledger?.entries || []).filter((e) => e.kind === 'contribution' && e.challengeId === ch.id);
  const passed = entries.filter((e) => e.gate?.passed).length;
  const profile = app.profile || { fields: [] };
  const matchedField = (ch.audience || []).some((f) => (profile.fields || []).includes(f));

  return `
  <div class="detail-crumb"><a href="#/">← 挑战广场</a><span>/</span><span>${esc(b.label)}</span></div>

  <section class="detail-hero" style="--board:${b.color}">
    <div class="detail-hero-top">
      <span class="chip board" style="background:${b.color}">${b.emoji || ''} ${esc(b.label)}</span>
      <span class="chip gate">${gm.icon} ${esc(gm.label)}</span>
      ${difficultyDots(ch.difficulty)}
      <span class="chip">⏱ 约 ${ch.durationMin || 5} 分钟</span>
    </div>
    <h1>${esc(ch.title)}</h1>
    <p class="detail-summary">${esc(ch.summary)}</p>
    <div class="detail-tags">
      ${(ch.tags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}
      ${fieldChips(ch.audience)}
    </div>
    ${matchedField ? `<div class="callout ok" style="margin-top:14px">🎯 你的场域身份（${(profile.fields || []).map((f) => FIELDS[f]?.label).filter(Boolean).join('、')}）与这个案例高度匹配，你的一线经验正是它需要的信号。</div>` : ''}
  </section>

  <div class="detail-layout">
    <div class="detail-main">
      <section class="panel">
        <h2 class="block-title">📖 一线场景</h2>
        <p class="prose story">${esc(ch.story || ch.brief)}</p>
      </section>

      <section class="panel">
        <h2 class="block-title">📊 先看数据</h2>
        ${renderChart(ch)}
        <p class="small muted" style="margin-top:8px">${esc(ch.brief)}</p>
      </section>

      <section class="panel">
        <h2 class="block-title">🧪 闸门怎么判</h2>
        <div class="callout">
          <strong>门槛（跑前写死）：</strong>${gateThresholdText(ch)}<br>
          <strong>基线对照：</strong>${esc(ch.baselineNote || '无')}
        </div>
        ${ch.hint ? `<div class="callout warn"><strong>场域提示：</strong>${esc(ch.hint)}</div>` : ''}
        <p class="small muted">${esc(gm.desc || '')}。闸门只认预注册指标，不认人气；未通过的尝试也会留在账本留痕，但不计入“已验证”。</p>
      </section>

      <section class="panel">
        ${signalWall(app, ch)}
      </section>
    </div>

    <aside class="detail-side">
      <div class="panel side-cta">
        <div class="side-stat"><b>${entries.length}</b><span>条提交</span></div>
        <div class="side-stat"><b class="good">${passed}</b><span>条已验证</span></div>
        <a class="btn btn-primary btn-block" href="#/submit/${ch.id}">我要贡献信号 →</a>
        <button class="btn btn-ghost btn-block" data-action="copy-link" data-id="${esc(ch.id)}">复制案例链接</button>
        <a class="btn btn-ghost btn-block" href="#/ledger">查看归属账本</a>
      </div>
      <div class="panel side-who">
        <h3>这个案例适合谁</h3>
        <div class="side-fields">${fieldChips(ch.audience) || '<span class="muted small">任何带一线视角的人</span>'}</div>
        <p class="small muted" style="margin-top:10px">你不需要是专家。你带来的是<strong>另一个场域</strong>的观察、类比或经验，AI 负责结构化，闸门负责裁决。</p>
      </div>
    </aside>
  </div>`;
}

function bindDetail(root, app) {
  root.querySelector('[data-action="copy-link"]')?.addEventListener('click', async (e) => {
    const id = e.currentTarget.dataset.id;
    const url = `${location.origin}${location.pathname}#/challenge/${id}`;
    try { await navigator.clipboard.writeText(url); app.toast('案例链接已复制', 'ok'); }
    catch { app.toast('复制失败，请手动复制地址栏链接', 'err'); }
  });
}

// 门槛文案（与 views.js 保持同一口径，这里独立实现以避免循环依赖）
function gateThresholdText(ch) {
  const p = ch.pass || {};
  if (ch.gate === 'anomaly-f1' || ch.gate === 'classify-rule') return `F1 ≥ ${p.f1 ?? 0.8} 且超过基线 ${p.beatBaseline ?? 0.05}`;
  if (ch.gate === 'ols-mae') return `测试集 MAE 较均值基线改善 ≥ ${((p.improvement ?? 0.15) * 100).toFixed(0)}%`;
  if (ch.gate === 'rank-topk') return `Top-${ch.topK || 3} 命中 ≥ ${p.topKHits ?? 2} 个`;
  if (ch.gate === 'estimate') return `估计相对误差 ≤ ${((p.relErr ?? 0.2) * 100).toFixed(0)}%`;
  return '答案精确匹配';
}

/* ============================ 成就页 ============================ */
function achievementsView(app) {
  const list = deriveAchievements(app.ledger);
  const unlocked = unlockedCount(app.ledger);
  const ctx = list.reduce((acc, a) => { acc[a.id] = a; return acc; }, {});
  const cards = list.map((a) => `
    <div class="ach-card ${a.unlocked ? 'unlocked' : 'locked'}">
      <div class="ach-icon">${a.unlocked ? a.icon : '🔒'}</div>
      <div class="ach-body">
        <h3>${esc(a.name)}</h3>
        <p>${esc(a.desc)}</p>
        <div class="ach-progress"><span style="width:${(a.progress * 100).toFixed(0)}%"></span></div>
        <div class="ach-count">${a.current}/${a.target} ${a.unlocked ? '· 已解锁' : ''}</div>
      </div>
    </div>`).join('');
  const total = app.ledger?.entries?.filter((e) => e.kind === 'contribution').length || 0;
  const verified = app.ledger?.entries?.filter((e) => e.kind === 'contribution' && e.gate?.passed).length || 0;
  return `
  <div class="section-head">
    <div><h2>成就徽章</h2><div class="sub">从你的本地账本派生 · 仅作鼓励，不参与闸门判定，也不代表学术结论</div></div>
    <a class="btn btn-ghost btn-sm" href="#/">返回广场</a>
  </div>
  <div class="ach-summary">
    <div class="ach-summary-item"><b>${unlocked}/${list.length}</b><span>已解锁徽章</span></div>
    <div class="ach-summary-item"><b>${total}</b><span>累计提交</span></div>
    <div class="ach-summary-item"><b class="good">${verified}</b><span>过闸贡献</span></div>
  </div>
  <div class="ach-grid">${cards}</div>
  <div class="callout" style="margin-top:18px">徽章是“你在这个实验台里留下了什么”的本地记录。真正的研究贡献以<strong>账本中被闸门验证、可溯源、可纠错</strong>的条目为准。</div>`;
}

export const ChallengeViews = {
  detail: { render: detailView, bind: bindDetail },
  achievements: { render: achievementsView },
};
