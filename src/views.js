// src/views.js — 视图渲染与事件绑定。纯字符串模板 + 事件委托。
import {
  BOARDS, FIELDS, GATE_META, getChallenge, allChallenges, translateSignal, translateWithLLM,
  appendEntry, appendCorrection, verifyChain, aggregateLeaderboard, createLedger,
} from './engine.js';
import { saveLedger, saveSettings, savePseudo, saveDraft, clearDraft, saveProfile } from './store.js';
import { evaluateGate, configureGate } from './gate-service.js';
import { renderChart } from './viz.js';

/* ---------------- 小工具 ---------------- */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtTime(iso) {
  try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch { return iso; }
}
function boardBadge(id) {
  const b = BOARDS[id] || { label: id, color: '#6b7c8f', emoji: '' };
  return `<span class="chip board" style="background:${b.color}">${b.emoji || ''} ${esc(b.label)}</span>`;
}
function fieldChip(id) {
  const f = FIELDS[id];
  return f ? `<span class="chip field-chip">${f.emoji} ${esc(f.label)}</span>` : '';
}
function signalLabel(t) {
  return {
    field_observation: '一线观察', anomaly_clue: '异常线索', cross_analogy: '跨域类比',
    causal_hypothesis: '因果假设', formal_answer: '形式化答案', scale_estimate: '规模估计', correction: '纠错',
  }[t] || t;
}
function gateLabel(g) { return GATE_META[g]?.short || g; }
function gateIcon(g) { return GATE_META[g]?.icon || '🎯'; }
// 门槛文案从挑战自身的 pass 配置生成（内置与编辑器自定义挑战一致，不写死数值）
function gateThresholdText(ch) {
  const p = ch.pass || {};
  if (ch.gate === 'anomaly-f1' || ch.gate === 'classify-rule') return `F1 ≥ ${p.f1 ?? 0.8} 且超过基线 ${p.beatBaseline ?? 0.05}`;
  if (ch.gate === 'ols-mae') return `测试集 MAE 较均值基线改善 ≥ ${((p.improvement ?? 0.15) * 100).toFixed(0)}%`;
  if (ch.gate === 'rank-topk') return `Top-${ch.topK || 3} 命中 ≥ ${p.topKHits ?? 2} 个`;
  if (ch.gate === 'estimate') return `估计相对误差 ≤ ${((p.relErr ?? 0.2) * 100).toFixed(0)}%`;
  return '答案精确匹配';
}
function difficultyDots(level) {
  const n = level === '入门' ? 1 : level === '挑战' ? 3 : 2;
  return `<span class="diff-dots" title="难度：${esc(level || '入门')}">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<b>${esc(level || '入门')}</b></span>`;
}
function stepper(active) {
  const steps = ['提交信号', 'AI 翻译', '验证闸门', '写入账本'];
  return `<div class="stepper">${steps.map((s, i) => {
    const cls = i + 1 < active ? 'done' : i + 1 === active ? 'active' : '';
    return `<div class="step ${cls}"><span class="num">${i + 1 < active ? '✓' : i + 1}</span>${s}</div>${i < steps.length - 1 ? '<div class="step-line"></div>' : ''}`;
  }).join('')}</div>`;
}
function rankLabel(ch, id) { return ch.rankItems?.find((i) => i.id === id)?.label || id; }

/* ============================ 挑战广场（首页） ============================ */
function home(app) {
  const lb = aggregateLeaderboard(app.ledger);
  const chain = verifyChain(app.ledger);
  const challenges = allChallenges();
  const profile = app.profile || { fields: [] };
  const boardCounts = {};
  for (const c of challenges) boardCounts[c.board] = (boardCounts[c.board] || 0) + 1;

  const contribOf = (id) => app.ledger.entries.filter((e) => e.kind === 'contribution' && e.challengeId === id).length;
  const passedOf = (id) => app.ledger.entries.filter((e) => e.kind === 'contribution' && e.challengeId === id && e.gate?.passed).length;

  const cards = challenges.map((c) => {
    const b = BOARDS[c.board];
    const contrib = contribOf(c.id);
    const passed = passedOf(c.id);
    const search = `${c.title} ${c.summary} ${(c.tags || []).join(' ')} ${(c.audience || []).map((f) => FIELDS[f]?.label || '').join(' ')} ${b.label}`.toLowerCase();
    return `
    <article class="card challenge-card" data-board-card="${c.board}" data-gate="${c.gate}" data-diff="${c.difficulty || '入门'}"
      data-search="${esc(search)}" data-contrib="${contrib}" data-duration="${c.durationMin || 5}">
      <div class="card-stripe" style="background:${b.color}"></div>
      <div class="card-top">
        <span class="card-icon" style="background:${b.color}1a;color:${b.color}">${b.emoji || '🧭'}</span>
        <div class="card-badges">
          ${boardBadge(c.board)}
          <span class="chip gate">${gateIcon(c.gate)} ${gateLabel(c.gate)}</span>
        </div>
      </div>
      <h3><a href="#/challenge/${c.id}" class="card-title-link">${esc(c.title)}</a></h3>
      <p class="summary">${esc(c.summary)}</p>
      <div class="card-tags">
        ${difficultyDots(c.difficulty)}
        <span class="chip">⏱ ${c.durationMin || 5} 分钟</span>
        ${(c.audience || []).slice(0, 2).map(fieldChip).join('')}
      </div>
      <div class="card-foot">
        <span class="card-stat">已验证 <b>${passed}</b> · 共 ${contrib} 条</span>
        <span class="card-actions">
          <a class="btn btn-ghost btn-sm" href="#/challenge/${c.id}">看案例</a>
          <a class="btn btn-primary btn-sm" href="#/submit/${c.id}">提交信号</a>
        </span>
      </div>
    </article>`;
  }).join('');

  const fieldChips = Object.values(FIELDS).map((f) => {
    const on = (profile.fields || []).includes(f.id);
    return `<button type="button" class="field-pick ${on ? 'active' : ''}" data-action="pick-field" data-field="${f.id}" title="${esc(f.desc)}">${f.emoji} ${esc(f.label)}</button>`;
  }).join('');

  return `
  <section class="hero hero-v2">
    <div class="hero-bg" aria-hidden="true">
      <svg viewBox="0 0 600 300" preserveAspectRatio="none"><path d="M0,180 C120,120 220,240 340,170 S520,120 600,160" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="2"/><path d="M0,220 C140,170 260,270 380,210 S540,180 600,200" fill="none" stroke="rgba(99,230,190,.35)" stroke-width="2"/></svg>
    </div>
    <div class="hero-inner">
      <div class="hero-eyebrow">UGR · User-Generated Research · 跨场域全民研究</div>
      <h1>把另一个场域的信号，翻译成可验证的研究贡献</h1>
      <p>你不需要是专家。你带来的是一线现场的观察、跨域的类比、或一个被忽略的异常——经 AI 翻译为结构化假设，由客观闸门检验，最后以哈希链账本留痕、可纠错、可溯源。</p>
      <div class="hero-cta">
        <a class="btn btn-light" href="#/challenge/${challenges[0]?.id || ''}">从第一个案例开始 →</a>
        <a class="btn btn-outline-light" href="#/prereg">看研究设计与证伪条件</a>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><b>${challenges.length}</b><span>个可验证案例</span></div>
        <div class="hero-stat"><b>${new Set(challenges.map((c) => c.gate)).size}</b><span>种客观闸门</span></div>
        <div class="hero-stat"><b>${lb.verifiedCount}</b><span>条已验证贡献</span></div>
        <div class="hero-stat"><b>${lb.contributors.length}</b><span>位贡献者</span></div>
        <div class="hero-stat"><b>${chain.valid ? '完整' : '异常'}</b><span>账本哈希链</span></div>
      </div>
    </div>
  </section>

  <section class="field-bar panel">
    <div class="field-bar-label"><span class="field-bar-ico">🧭</span><div><b>你来自哪个场域？</b><span class="small muted">选一个或多个，我们据此推荐案例并把你的场域写进账本（仅存本机）</span></div></div>
    <div class="field-picks" id="fieldPicks">${fieldChips}</div>
  </section>

  <div class="section-head">
    <div>
      <h2>挑战广场</h2>
      <div class="sub">按场域分区 · 每个案例都有客观闸门，不凭投票定对错</div>
    </div>
  </div>

  <div class="filter-bar panel">
    <div class="filter-search">
      <span class="filter-search-ico">🔍</span>
      <input type="search" id="searchInput" placeholder="搜索案例、场域、标签，如：农业 / 排序 / 估计…" autocomplete="off" />
    </div>
    <div class="board-tabs" id="boardTabs">
      <button class="board-tab active" data-action="filter-board" data-board="all">全部 <span class="tab-count">${challenges.length}</span></button>
      ${Object.values(BOARDS).map((b) => `<button class="board-tab" data-action="filter-board" data-board="${b.id}"><span class="board-dot" style="background:${b.color}"></span>${b.label} <span class="tab-count">${boardCounts[b.id] || 0}</span></button>`).join('')}
    </div>
    <div class="filter-selects">
      <select id="filterGate" aria-label="按闸门筛选">
        <option value="">全部闸门</option>
        ${Object.entries(GATE_META).map(([k, m]) => `<option value="${k}">${m.icon} ${m.short}</option>`).join('')}
      </select>
      <select id="filterDiff" aria-label="按难度筛选">
        <option value="">全部难度</option><option>入门</option><option>进阶</option><option>挑战</option>
      </select>
      <select id="sortBy" aria-label="排序">
        <option value="recommend">推荐排序</option>
        <option value="contrib">贡献最多</option>
        <option value="duration">最快上手</option>
      </select>
    </div>
  </div>

  <div class="grid challenge-grid" id="challengeGrid">${cards}</div>
  <div class="empty" id="noResult" hidden><div class="big">🔍</div>没有符合筛选条件的案例。<br><button class="btn btn-ghost btn-sm" style="margin-top:10px" data-action="reset-filter">清空筛选</button></div>

  <div class="section-head"><div><h2>这套机制为什么成立</h2><div class="sub">它不是“全民瞎猜”，而是一条可审计的信号流水线</div></div></div>
  <div class="grid mechanism-grid">
    <div class="card"><div class="mech-ico">①</div><h3>采集：你带来的是“另一个场域”</h3><p class="summary">一线值班、农户、骑手、辅导员、安保的现场知识，是专家不在场时的信号源；跨域类比则避开本学科的范式锁死。</p></div>
    <div class="card"><div class="mech-ico">②</div><h3>翻译：AI 把朴素信号结构化</h3><p class="summary">保留你的原文与溯源，把观察/类比翻译成可被闸门执行的规则、排序、估计或模型特征；可接任意 OpenAI 兼容模型。</p></div>
    <div class="card"><div class="mech-ico">③</div><h3>闸门：客观检验，而非点赞</h3><p class="summary">F1、MAE、Top-K 命中、相对误差、精确匹配等预注册指标决定是否通过；基线与 oracle 同时展示，防止自说自话。</p></div>
    <div class="card"><div class="mech-ico">④</div><h3>账本：哈希链留痕、可纠错</h3><p class="summary">每条贡献 append-only 入账，纠错以负向条目追加、不改写历史；篡改会被链校验检出，场域身份一并留痕。</p></div>
  </div>`;
}

function bindHome(root, app) {
  const profile = app.profile || { fields: [] };
  const grid = root.querySelector('#challengeGrid');
  const cards = [...root.querySelectorAll('.challenge-card')];
  const noResult = root.querySelector('#noResult');
  const search = root.querySelector('#searchInput');
  const gateSel = root.querySelector('#filterGate');
  const diffSel = root.querySelector('#filterDiff');
  const sortSel = root.querySelector('#sortBy');
  let board = 'all';

  const apply = () => {
    const q = (search?.value || '').trim().toLowerCase();
    const gate = gateSel?.value || '';
    const diff = diffSel?.value || '';
    let visible = 0;
    for (const card of cards) {
      const okBoard = board === 'all' || card.dataset.boardCard === board;
      const okGate = !gate || card.dataset.gate === gate;
      const okDiff = !diff || card.dataset.diff === diff;
      const okSearch = !q || card.dataset.search.includes(q);
      const show = okBoard && okGate && okDiff && okSearch;
      card.style.display = show ? '' : 'none';
      if (show) visible++;
    }
    if (noResult) noResult.hidden = visible !== 0;
  };
  const sortCards = () => {
    const mode = sortSel?.value || 'recommend';
    const sorted = [...cards];
    if (mode === 'contrib') sorted.sort((a, b) => Number(b.dataset.contrib) - Number(a.dataset.contrib));
    else if (mode === 'duration') sorted.sort((a, b) => Number(a.dataset.duration) - Number(b.dataset.duration));
    sorted.forEach((c) => grid.appendChild(c));
    apply();
  };

  root.querySelectorAll('#boardTabs .board-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('#boardTabs .board-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      board = btn.dataset.board;
      apply();
    });
  });
  search?.addEventListener('input', apply);
  gateSel?.addEventListener('change', apply);
  diffSel?.addEventListener('change', apply);
  sortSel?.addEventListener('change', sortCards);
  root.querySelector('[data-action="reset-filter"]')?.addEventListener('click', () => {
    if (search) search.value = '';
    if (gateSel) gateSel.value = '';
    if (diffSel) diffSel.value = '';
    board = 'all';
    root.querySelectorAll('#boardTabs .board-tab').forEach((b, i) => b.classList.toggle('active', i === 0));
    apply();
  });

  // 场域身份多选（局部更新，不重渲染以保留筛选状态）
  root.querySelectorAll('[data-action="pick-field"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = btn.dataset.field;
      const set = new Set(profile.fields || []);
      if (set.has(f)) set.delete(f); else set.add(f);
      profile.fields = [...set];
      app.profile = profile;
      saveProfile({ name: app.pseudo || profile.name || '', fields: profile.fields, role: profile.role || '' });
      btn.classList.toggle('active', set.has(f));
      app.toast(set.has(f) ? `已标记场域：${FIELDS[f]?.label}` : `已取消场域：${FIELDS[f]?.label}`, 'ok');
    });
  });
}

/* ============================ 提交信号 ============================ */
// 原始信号输入框的场域化引导：按闸门类型给句式，不写死某个案例的场景，也不含任何答案数值。
const RAW_PLACEHOLDER = {
  'anomaly-f1': '例如：我在值班时发现，夜间某时段读数会突然冲到很高，也有几次掉到很低，像是双向异常……',
  'classify-rule': '例如：我在一线观察到，当某个关键特征超过一定水平、同时另一个特征也偏高（或偏低）时，这类情况明显更多；我想把它写成一条可检验的组合规则……',
  'estimate': '例如：我在现场按几个代表区域数了人数，再结合网格大小与密度等级推算，全场大概有多少人……',
  'ols-mae': '例如：我观察到某个因素越高、结果越明显，怀疑它是真正的驱动；另一个因素看起来相关，却可能只是同步波动……',
  'rank-topk': '例如：按我在一线的经验，最该优先处理的是这几个（最多选 3 个），理由是它们最直接地拖慢了结果……',
  'exact': '例如：我按题目里的规律或组合方式推算了一遍，得到一个整数结果，推理过程是……',
};
function rawPlaceholder(ch) {
  return RAW_PLACEHOLDER[ch.gate] || '用你自己的话描述现场观察 / 类比 / 假设，不必专业……';
}

function submitView(app, id) {
  const ch = getChallenge(id);
  if (!ch) return `<div class="empty">挑战不存在。<a href="#/">返回广场</a></div>`;
  const profile = app.profile || { fields: [] };
  const typeOptions = (ch.signalTypes || []).map((t) => `<option value="${t}">${signalLabel(t)}</option>`).join('');
  // 场域下拉优先预选“既在我的身份里、又属于本案例受众”的场域，否则取第一个身份。
  const pf = profile.fields || [];
  const preferredField = (ch.audience || []).find((a) => pf.includes(a)) || pf[0] || '';
  const fieldOptions = Object.values(FIELDS).map((f) =>
    `<option value="${f.id}" ${preferredField === f.id ? 'selected' : ''}>${f.emoji} ${esc(f.label)}</option>`).join('');
  const fieldsHtml = ch.fields.map((f) => {
    const wrap = `data-field-wrap="${f.key}"`;
    if (f.type === 'select') {
      return `<div class="form-field" ${wrap}><label>${esc(f.label)}</label>
        <select name="${f.key}" data-field="${f.key}">${f.options.map((o) => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select></div>`;
    }
    if (f.type === 'multiselect') {
      return `<div class="form-field full" ${wrap}><label>${esc(f.label)}</label><div class="checks">
        ${f.options.map((o) => `<label class="check"><input type="checkbox" name="${f.key}" value="${o.v}"> ${esc(o.l)}</label>`).join('')}
      </div></div>`;
    }
    return `<div class="form-field" ${wrap}><label>${esc(f.label)}</label>
      <input type="${f.type}" name="${f.key}" step="any" inputmode="decimal" placeholder="${esc(f.placeholder || '')}" /></div>`;
  }).join('');

  return `
  ${stepper(1)}
  <div class="detail-crumb"><a href="#/challenge/${ch.id}">← 返回案例详情</a></div>
  <div class="panel">
    <div class="meta-row" style="margin-bottom:10px">${boardBadge(ch.board)}<span class="chip gate">${gateIcon(ch.gate)} ${gateLabel(ch.gate)}</span>${difficultyDots(ch.difficulty)}</div>
    <h2>${esc(ch.title)}</h2>
    <p class="prose">${esc(ch.brief)}</p>
    <div class="callout">${esc(ch.baselineNote || '无')}。通过门槛：${gateThresholdText(ch)}。</div>
  </div>

  <div class="panel">
    <h3 style="margin-top:0">提交你的信号</h3>
    <form id="signalForm" data-form="submit-signal" data-challenge="${ch.id}">
      <div class="form-grid">
        <div class="form-field"><label>你的昵称（写入账本）</label><input type="text" name="contributor" value="${esc(app.pseudo)}" autocomplete="nickname" required /></div>
        <div class="form-field"><label>我来自的场域</label><select name="field"><option value="">不指定</option>${fieldOptions}</select></div>
        <div class="form-field"><label>信号类型</label><select name="signalType">${typeOptions}</select></div>
        <div class="form-field full"><label>你的原始信号 <span class="hint">—— 用你自己的话描述现场观察 / 类比 / 假设，不必专业</span></label>
          <textarea name="rawText" placeholder="${esc(rawPlaceholder(ch))}" required></textarea></div>
        ${fieldsHtml}
      </div>
      <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
        <button class="btn btn-primary" type="submit">翻译成结构化假设 →</button>
        <a class="btn btn-ghost" href="#/challenge/${ch.id}">取消</a>
      </div>
    </form>
  </div>`;
}

function bindSubmit(root, app) {
  const form = root.querySelector('#signalForm');
  if (!form) return;
  const ch = getChallenge(form.dataset.challenge);
  const applyCond = () => {
    const ruleSel = form.querySelector('[data-field="ruleType"]');
    if (!ruleSel) return;
    const v = ruleSel.value;
    ch.fields.forEach((f) => {
      if (!f.showWhen) return;
      const wrap = form.querySelector(`[data-field-wrap="${f.key}"]`);
      if (wrap) wrap.classList.toggle('field-hidden', !f.showWhen.ruleType.includes(v));
    });
  };
  form.querySelectorAll('[data-field="ruleType"]').forEach((s) => s.addEventListener('change', applyCond));
  applyCond();

  // Top-K 多选最多选 K 项
  const topkBoxes = [...form.querySelectorAll('input[name="topk"]')];
  if (topkBoxes.length) {
    const max = ch.topK || 3;
    topkBoxes.forEach((box) => box.addEventListener('change', () => {
      const checked = topkBoxes.filter((b) => b.checked);
      if (checked.length > max) { box.checked = false; app.toast(`最多选择 ${max} 个信号`, 'err'); }
    }));
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const fields = {};
    for (const f of ch.fields) {
      fields[f.key] = f.type === 'multiselect' ? fd.getAll(f.key) : (fd.get(f.key) || '');
    }
    const input = {
      contributor: (fd.get('contributor') || '匿名').trim(),
      field: fd.get('field') || '',
      signalType: fd.get('signalType'),
      rawText: (fd.get('rawText') || '').trim(),
      fields,
    };
    if (!input.rawText) { app.toast('请先填写你的原始信号', 'err'); return; }
    savePseudo(input.contributor);
    app.pseudo = input.contributor;
    const profile = app.profile || { fields: [] };
    if (input.field && !profile.fields.includes(input.field)) profile.fields.push(input.field);
    app.profile = profile;
    saveProfile({ name: input.contributor, fields: profile.fields, role: profile.role || '' });
    const translation = translateSignal(ch, input);
    app.draft = { challengeId: ch.id, ...input, translation };
    saveDraft(app.draft);
    app.navigate(`#/translate/${ch.id}`);
  });
}

/* ============================ 翻译工作台（含可编辑工件） ============================ */
function artifactEditorHTML(ch, artifact) {
  const a0 = artifact || {};
  // classify-rule 的阈值存放在 conditions 数组，而编辑表单是扁平字段（hum/spot/att/hw），
  // 这里先展平到顶层用于回填，避免“打开修正框却看不到当前阈值”。
  const a = { ...a0 };
  if (a0.kind === 'classify-rule' && Array.isArray(a0.conditions)) {
    for (const c of a0.conditions) if (c && c.key) a[c.key] = c.value;
  }
  const fields = ch.fields.map((f) => {
    if (f.type === 'select') {
      const opts = f.options.map((o) => `<option value="${o.v}" ${a[f.key] === o.v ? 'selected' : ''}>${esc(o.l)}</option>`).join('');
      return `<div class="form-field"><label>${esc(f.label)}</label><select name="${f.key}" data-art-field="${f.key}">${opts}</select></div>`;
    }
    if (f.type === 'multiselect') {
      const cur = Array.isArray(a[f.key]) ? a[f.key] : [];
      return `<div class="form-field full"><label>${esc(f.label)}</label><div class="checks">
        ${f.options.map((o) => `<label class="check"><input type="checkbox" name="${f.key}" value="${o.v}" ${cur.includes(o.v) ? 'checked' : ''}> ${esc(o.l)}</label>`).join('')}
      </div></div>`;
    }
    const val = a[f.key] === null || a[f.key] === undefined ? '' : a[f.key];
    return `<div class="form-field"><label>${esc(f.label)}</label><input type="${f.type}" name="${f.key}" step="any" inputmode="decimal" value="${esc(val)}" data-art-field="${f.key}"></div>`;
  }).join('');
  return `<details class="artifact-edit" ${ch.gate === 'exact' ? '' : 'open'}>
    <summary>✏️ 修正结构化工件（AI/规则翻译有误时可直接改，再重新生成）</summary>
    <form id="artifactForm" class="form-grid" style="margin-top:12px">${fields}
      <div class="form-field full"><button class="btn btn-primary btn-sm" type="submit">应用修正并重新生成工件</button></div>
    </form>
  </details>`;
}

function translateView(app, id) {
  const ch = getChallenge(id);
  const d = app.draft;
  if (!ch || !d || d.challengeId !== id) {
    return `<div class="empty"><div class="big">🧭</div>没有待翻译的信号。<br><a class="btn btn-primary" style="margin-top:14px" href="#/">去挑战广场提交</a></div>`;
  }
  const t = d.translation;
  return `
  ${stepper(2)}
  <div class="panel">
    <div class="meta-row" style="margin-bottom:10px">${boardBadge(ch.board)}<span class="chip gate">${gateIcon(ch.gate)} ${gateLabel(ch.gate)}</span>
      <span class="chip ${t.method === 'llm' ? 'pass' : 'pending'}" id="methodBadge">${t.method === 'llm' ? 'LLM 翻译' : t.method === 'local-rule-fallback' ? '本地规则（LLM 失败回退）' : t.manualEdited ? '本地规则（人工修正）' : '本地确定性翻译'}</span>
    </div>
    <h2>翻译工作台</h2>
    <p class="prose">AI 只做<strong>结构化与转译</strong>，不改变你的原始信号；原文与翻译都会写入账本，可审计。若结构化结果不对，可在下方直接修正。</p>

    <h3>① 你的原始信号（保留溯源）</h3>
    <div class="artifact">${esc(d.rawText)}</div>

    <h3>② 结构化假设</h3>
    <div class="callout" id="hypothesisBlock">${esc(t.hypothesis)}</div>

    <h3>③ 可被闸门执行的工件（artifact）</h3>
    <div class="artifact" id="artifactBlock">${esc(JSON.stringify(t.artifact, null, 2))}</div>
    ${t.llmError ? `<div class="callout warn">LLM 不可用，已回退本地引擎：${esc(t.llmError)}</div>` : ''}
    ${artifactEditorHTML(ch, t.artifact)}

    <details style="margin-top:14px">
      <summary class="small muted" style="cursor:pointer">可选：接入 OpenAI 兼容大模型做翻译 / 闸门模式设置（密钥仅存于本浏览器 localStorage）</summary>
      <form id="settingsForm" class="form-grid" style="margin-top:12px" autocomplete="off">
        <div class="form-field full">
          <label>验证闸门模式</label>
          <select id="setGateMode" name="gateMode">
            <option value="local" ${(app.settings.gateMode || 'local') === 'local' ? 'selected' : ''}>本地演示闸门（答案随包可见，离线可用）</option>
            <option value="server" ${app.settings.gateMode === 'server' ? 'selected' : ''}>服务端闸门（答案隐藏，需先部署 Worker）</option>
          </select>
        </div>
        <div class="form-field full" id="gateEndpointWrap" style="${app.settings.gateMode === 'server' ? '' : 'display:none'}">
          <label>闸门服务地址（Cloudflare Worker / Vercel Function）</label>
          <input type="text" id="setGateEndpoint" name="gateEndpoint" autocomplete="off" placeholder="https://signalfield-gate.&lt;你的子域&gt;.workers.dev" value="${esc(app.settings.gateEndpoint || '')}">
          <span class="hint">服务端模式下，浏览器不会下载含答案的评测内核；评测只在该服务上发生。</span>
        </div>
        <div class="form-field full" style="margin-top:6px;font-weight:700;color:var(--ink-2)">可选：接入 OpenAI 兼容大模型做翻译</div>
        <div class="form-field"><label>API Base</label><input type="text" id="setApiBase" name="apiBase" autocomplete="off" placeholder="https://api.openai.com/v1" value="${esc(app.settings.apiBase || '')}"></div>
        <div class="form-field"><label>模型名</label><input type="text" id="setModel" name="model" autocomplete="off" placeholder="gpt-4o-mini" value="${esc(app.settings.model || '')}"></div>
        <div class="form-field full"><label>API Key</label><input type="password" id="setApiKey" placeholder="sk-..." autocomplete="new-password" value="${esc(app.settings.apiKey || '')}"></div>
        <div class="form-field full" style="display:flex;gap:10px;margin-top:2px">
          <button class="btn btn-ghost btn-sm" type="submit">保存设置</button>
          <button class="btn btn-ghost btn-sm" type="button" data-action="retranslate-llm">用 LLM 重新翻译</button>
        </div>
      </form>
    </details>

    <div style="display:flex;gap:10px;margin-top:20px;flex-wrap:wrap">
      <button class="btn btn-primary" data-action="run-gate">运行验证闸门 →</button>
      <a class="btn btn-ghost" href="#/submit/${ch.id}">返回修改</a>
    </div>
  </div>`;
}

function bindTranslate(root, app) {
  const gateModeSel = root.querySelector('#setGateMode');
  const endpointWrap = root.querySelector('#gateEndpointWrap');
  gateModeSel?.addEventListener('change', () => {
    if (endpointWrap) endpointWrap.style.display = gateModeSel.value === 'server' ? '' : 'none';
  });

  root.querySelector('#settingsForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const prev = app.settings || {};
    const s = {
      ...prev,
      gateMode: gateModeSel ? gateModeSel.value : (prev.gateMode || 'local'),
      gateEndpoint: root.querySelector('#setGateEndpoint')?.value.trim() || '',
      apiBase: root.querySelector('#setApiBase').value.trim(),
      model: root.querySelector('#setModel').value.trim(),
      apiKey: root.querySelector('#setApiKey').value.trim(),
    };
    app.settings = s; saveSettings(s); configureGate(s);
    app.toast(s.gateMode === 'server' ? '已切换到服务端闸门模式' : '已保存，使用本地演示闸门', 'ok');
  });

  root.querySelector('[data-action="retranslate-llm"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = '翻译中…';
    const ch = getChallenge(app.draft.challengeId);
    const tr = await translateWithLLM(ch, app.draft, app.settings);
    app.draft.translation = tr; saveDraft(app.draft);
    app.toast(tr.method === 'llm' ? 'LLM 翻译完成' : 'LLM 不可用，已用本地引擎', tr.method === 'llm' ? 'ok' : 'err');
    app.render();
  });

  // 人工修正工件 → 重新生成本地结构化结果
  root.querySelector('#artifactForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const ch = getChallenge(app.draft.challengeId);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const fields = {};
    for (const f of ch.fields) {
      fields[f.key] = f.type === 'multiselect' ? fd.getAll(f.key) : (fd.get(f.key) || '');
    }
    const tr = translateSignal(ch, { rawText: app.draft.rawText, fields });
    tr.manualEdited = true;
    app.draft.translation = tr;
    saveDraft(app.draft);
    app.toast('已应用修正并重新生成工件', 'ok');
    app.render();
  });

  root.querySelector('[data-action="run-gate"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ch = getChallenge(app.draft.challengeId);
    if (!ch) { app.toast('挑战不存在', 'err'); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = '评测中…';
    try {
      const gateResult = await evaluateGate(ch, app.draft.translation.artifact, app);
      app.draft.gateResult = gateResult; saveDraft(app.draft);
      app.navigate(`#/gate/${ch.id}`);
    } catch (err) {
      app.toast(`闸门调用失败：${err.message}`, 'err');
      btn.disabled = false; btn.textContent = old;
    }
  });
}

/* ============================ 验证闸门结果 ============================ */
function resultViz(ch, r) {
  if (ch.gate === 'anomaly-f1' || ch.gate === 'classify-rule') {
    const c = r.confusion;
    if (!c) return '';
    return `<div class="confusion-wrap">
      <div class="confusion-title">混淆矩阵（行=真实，列=预测）</div>
      <div class="confusion">
        <div class="cm-corner"></div><div class="cm-head">预测为正</div><div class="cm-head">预测为负</div>
        <div class="cm-head">真实为正</div><div class="cm-cell tp">TP <b>${c.tp}</b></div><div class="cm-cell fn">FN <b>${c.fn}</b></div>
        <div class="cm-head">真实为负</div><div class="cm-cell fp">FP <b>${c.fp}</b></div><div class="cm-cell tn">TN <b>${c.tn}</b></div>
      </div>
    </div>`;
  }
  if (ch.gate === 'rank-topk') {
    const m = r.metrics || {};
    const items = (ch.rankItems || []).map((it) => {
      const picked = (r.userTop || []).includes(it.id);
      const isTrue = (r.trueTop || []).includes(it.id);
      return `<span class="rank-item ${picked ? 'picked' : ''} ${isTrue ? 'true' : ''}">${esc(it.label)}${picked ? ' ✓' : ''}${isTrue ? ' ★' : ''}</span>`;
    }).join('');
    return `<div class="rank-viz">
      <div class="rank-hits">Top-${m.topK || ch.topK} 命中 <b>${m.hits ?? 0}</b>/${m.topK || ch.topK}（要求 ≥${m.need ?? 2}）</div>
      <div class="rank-items">${items}</div>
      ${r.passed && r.trueTop ? `<div class="small muted" style="margin-top:8px">真实 Top${ch.topK}：${r.trueTop.map((id) => esc(rankLabel(ch, id))).join('、')}（★）；你选的（✓）</div>`
        : `<div class="small muted" style="margin-top:8px">${r.passed ? '' : '未通过：真实 Top-K 在通过后揭示（失败不回传参考答案，防止枚举）。'}</div>`}
    </div>`;
  }
  if (ch.gate === 'estimate') {
    const m = r.metrics || {};
    const tol = m.tolerancePct || 20;
    const scale = tol * 2;
    const hasErr = typeof m.relErrPct === 'number';
    // 通过且有误差：按比例画绿条；失败且误差已脱敏：画满红条表示“超出容忍线”，不显示可反推真值的数值
    const width = r.passed && hasErr ? Math.max(2, Math.min(100, (m.relErrPct / scale) * 100)) : (r.passed ? 2 : 100);
    const detail = r.passed && m.trueValue != null
      ? `相对误差 <b>${m.relErrPct}%</b> · 容忍线 ${tol}%（竖线） · 真值 <b>${m.trueValue}</b>，你的估计 <b>${m.estimate}</b>`
      : `容忍线 ${tol}%（竖线） · 未通过：具体误差与真值在通过后揭示`;
    return `<div class="est-viz">
      <div class="est-bar"><span class="est-fill ${r.passed ? 'ok' : 'bad'}" style="width:${width.toFixed(1)}%"></span><span class="est-tol" style="left:${(tol / scale * 100).toFixed(1)}%"></span></div>
      <div class="small muted" style="margin-top:8px">${detail}</div>
    </div>`;
  }
  return '';
}

function gateView(app, id) {
  const ch = getChallenge(id);
  const d = app.draft;
  if (!ch || !d || d.challengeId !== id || !d.gateResult) {
    return `<div class="empty"><div class="big">🚦</div>还没有闸门结果。<br><a class="btn btn-primary" style="margin-top:14px" href="#/">去提交</a></div>`;
  }
  const r = d.gateResult;
  const METRIC_LABEL = {
    f1: 'F1', precision: '精确率', recall: '召回率', accuracy: '准确率',
    mae: 'MAE', baselineMae: '基线 MAE', improvement: '改善幅度',
    submitted: '你的答案', correct: '正确答案',
    hits: 'Top-K 命中', topK: 'K', need: '要求命中', precision: '精确率', recall: '召回率',
    estimate: '你的估计', trueValue: '真值', relErrPct: '相对误差%', tolerancePct: '容忍%',
  };
  const fmtMetric = (k, v) => (k === 'improvement' && typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : String(v));
  const HIDDEN_METRIC_KEYS = ['topK', 'need', 'tolerancePct', 'trueValue', 'estimate', 'relErrPct', 'relErr', 'baselineRelErr', 'baselineRelErrPct', 'spearman'];
  const metrics = Object.entries(r.metrics || {}).filter(([k]) => !HIDDEN_METRIC_KEYS.includes(k)).map(([k, v]) => {
    const good = (['f1', 'precision', 'recall', 'improvement', 'accuracy', 'hits'].includes(k)) && r.passed;
    return `<div class="metric"><div class="k">${METRIC_LABEL[k] || k}</div><div class="v ${good ? 'good' : ''}">${fmtMetric(k, v)}</div></div>`;
  }).join('');
  const extra = r.baseline?.f1 != null ? `<div class="metric"><div class="k">基线 F1</div><div class="v">${r.baseline.f1}</div></div>` : '';
  const oracle = r.oracle ? `<div class="metric"><div class="k">oracle 上限 F1</div><div class="v">${r.oracle.f1}</div></div>` : '';
  const explain = r.explain ? `<div class="callout">${esc(r.explain)}</div>` : '';

  return `
  ${stepper(3)}
  <div class="panel">
    <div class="meta-row" style="margin-bottom:10px">${boardBadge(ch.board)}<span class="chip gate">${gateIcon(ch.gate)} ${gateLabel(ch.gate)}</span></div>
    <h2>验证闸门结果</h2>
    <div class="verdict ${r.passed ? 'pass' : 'fail'}" style="margin:14px 0">
      <span class="ico">${r.passed ? '✅' : '⛔'}</span>
      <div>${r.passed ? '通过预注册门槛，可写入归属账本并计为「已验证贡献」。' : '未通过门槛：可写入账本留痕（标记未通过、不计入已验证），或修改后重提。'}<br><span class="small">${esc(r.reason)}</span></div>
    </div>
    ${(metrics || extra || oracle) ? `<div class="metric-grid">${metrics}${extra}${oracle}</div>` : ''}
    ${resultViz(ch, r)}
    ${explain}
    <div class="callout">门槛在跑之前写死：${gateThresholdText(ch)}。闸门只认指标，不认人气。</div>

    <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
      <button class="btn ${r.passed ? 'btn-success' : 'btn-ghost'}" data-action="write-ledger">${r.passed ? '写入归属账本 →' : '仍写入账本（未通过·不计分）'}</button>
      <a class="btn btn-primary" href="#/submit/${ch.id}">${r.passed ? '再提交一条' : '修改后重提'}</a>
      <a class="btn btn-ghost" href="#/translate/${ch.id}">返回翻译</a>
      <a class="btn btn-ghost" href="#/challenge/${ch.id}">返回案例</a>
      <a class="btn btn-ghost" href="#/ledger">查看账本</a>
    </div>
  </div>`;
}

function bindGate(root, app) {
  root.querySelector('[data-action="write-ledger"]')?.addEventListener('click', () => {
    const d = app.draft;
    const ch = getChallenge(d.challengeId);
    // 优先记录用户在本表单显式选择的场域（贡献者自报），回退到身份档案的第一个场域。
    const field = d.field || (app.profile?.fields || [])[0] || null;
    const { ledger, entry } = appendEntry(app.ledger, {
      contributor: d.contributor, field, challengeId: ch.id, board: ch.board, signalType: d.signalType,
      rawText: d.rawText, translation: d.translation, gateResult: d.gateResult,
    });
    app.ledger = ledger; saveLedger(ledger); clearDraft(); app.draft = null;
    app.toast(d.gateResult.passed ? `已入账本 #${entry.seq}（已验证），哈希链已延伸` : `已入账本 #${entry.seq}（未通过·不计分），哈希链已延伸`, d.gateResult.passed ? 'ok' : 'err');
    app.navigate('#/ledger');
  });
}

/* ============================ 归属账本 ============================ */
function ledgerView(app) {
  const chain = verifyChain(app.ledger);
  const entries = [...app.ledger.entries].reverse();
  const rows = entries.map((e) => {
    const isCorr = e.kind === 'correction';
    const gate = e.gate;
    const status = isCorr
      ? `<span class="chip pending">纠错 → #${e.correctsSeq}</span>`
      : gate?.passed ? `<span class="chip pass">已验证</span>` : `<span class="chip fail">未通过</span>`;
    return `
    <div class="ledger-entry ${isCorr ? 'correction' : ''}">
      <div class="ledger-head">
        <span class="ledger-seq">#${e.seq}</span>
        <span class="ledger-who">${esc(e.contributor)}</span>
        ${e.field ? fieldChip(e.field) : ''}
        ${boardBadge(e.board)}
        <span class="chip">${signalLabel(e.signalType)}</span>
        ${status}
        <span class="ledger-time">${fmtTime(e.ts)}</span>
      </div>
      <div class="ledger-body">
        ${isCorr
          ? `<div class="raw">纠错条目：${esc(e.rawText)}</div>`
          : `<div class="raw">${esc(e.rawText)}</div>
             ${e.translation ? `<div class="small muted">翻译：${esc(e.translation.hypothesis)}</div>` : ''}
             ${gate ? `<div class="small" style="margin-top:4px">闸门：${esc(gate.reason || '')}</div>` : ''}`}
        <div class="hashline"><b>hash</b><span>${esc(e.hash)}</span><span>prev</span><span>${esc(e.prevHash.slice(0, 10))}…</span></div>
        ${!isCorr ? `<div style="margin-top:8px"><button class="btn btn-ghost btn-sm" data-action="toggle-correct" data-seq="${e.seq}">追加纠错（负向条目）</button>
          <form class="correct-form" data-form="correct" data-seq="${e.seq}" style="display:none;margin-top:8px;gap:8px">
            <textarea name="note" rows="2" placeholder="说明这条贡献哪里错了 / 应如何修正（不改写原条目，只追加）" style="min-height:60px"></textarea>
            <button class="btn btn-primary btn-sm" type="submit">提交纠错</button>
          </form></div>` : ''}
      </div>
    </div>`;
  }).join('');

  return `
  <div class="section-head">
    <div><h2>归属账本</h2><div class="sub">append-only · 哈希链 · 纠错只追加不改写</div></div>
    <div class="toolbar" style="margin:0">
      <button class="btn btn-ghost btn-sm" data-action="verify-chain">校验哈希链</button>
      <button class="btn btn-ghost btn-sm" data-action="export-ledger">导出 JSON</button>
      <button class="btn btn-danger btn-sm" data-action="reset-ledger">清空演示数据</button>
    </div>
  </div>
  <div class="panel" id="chainBanner">
    <div class="${chain.valid ? 'chain-ok' : 'chain-bad'}">${chain.valid ? `✓ 哈希链完整：${chain.count} 条记录` : `✗ 链在 #${chain.brokenAt} 断裂：${esc(chain.reason)}`}</div>
    <div class="small muted" style="margin-top:6px">账本是“账本为根、状态为缓存”架构的演示：持久与可纠正性正交，纠错通过负向条目实现，而不是覆盖历史。</div>
  </div>
  ${entries.length ? `<div class="ledger-list">${rows}</div>` : `<div class="empty"><div class="big">📒</div>账本还是空的。<br>去挑战广场提交第一条信号吧。<br><a class="btn btn-primary" style="margin-top:14px" href="#/">前往挑战广场</a></div>`}`;
}

function bindLedger(root, app) {
  root.querySelector('[data-action="verify-chain"]')?.addEventListener('click', () => {
    const v = verifyChain(app.ledger);
    const banner = root.querySelector('#chainBanner');
    banner.innerHTML = `<div class="${v.valid ? 'chain-ok' : 'chain-bad'}">${v.valid ? `✓ 哈希链完整：${v.count} 条记录` : `✗ 链在 #${v.brokenAt} 断裂：${esc(v.reason)}`}</div>`;
    app.toast(v.valid ? '哈希链校验通过' : '检测到篡改', v.valid ? 'ok' : 'err');
  });
  root.querySelector('[data-action="export-ledger"]')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(app.ledger, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `signalfield-ledger-${Date.now()}.json`;
    a.click(); URL.revokeObjectURL(a.href);
    app.toast('账本已导出', 'ok');
  });
  root.querySelector('[data-action="reset-ledger"]')?.addEventListener('click', () => {
    if (!confirm('确定清空本地演示账本？此操作不可撤销。')) return;
    app.ledger = createLedger();
    saveLedger(app.ledger);
    app.toast('已清空', 'ok');
    app.render();
  });
  root.querySelectorAll('[data-action="toggle-correct"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const form = root.querySelector(`.correct-form[data-seq="${btn.dataset.seq}"]`);
      if (form) form.style.display = form.style.display === 'none' ? 'flex' : 'none';
    });
  });
  root.querySelectorAll('form[data-form="correct"]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const note = new FormData(form).get('note') || '';
      if (!note.trim()) { app.toast('请填写纠错说明', 'err'); return; }
      const { ledger } = appendCorrection(app.ledger, { contributor: app.pseudo, correctsSeq: Number(form.dataset.seq), note: note.trim(), field: (app.profile?.fields || [])[0] || null });
      app.ledger = ledger; saveLedger(ledger);
      app.toast('纠错条目已追加，原条目未改动', 'ok');
      app.render();
    });
  });
}

/* ============================ 排行榜 ============================ */
function leaderboardView(app) {
  const lb = aggregateLeaderboard(app.ledger);
  const rows = lb.contributors.map((c, i) => `
    <tr>
      <td><span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span></td>
      <td><b>${esc(c.contributor)}</b></td>
      <td class="num">${c.verified}</td>
      <td class="num">${c.total}</td>
      <td class="num">${c.challenges}</td>
      <td>${Object.entries(c.boards).map(([b, n]) => `<span class="chip" style="background:${BOARDS[b]?.color || '#888'}22;color:${BOARDS[b]?.color || '#888'}">${BOARDS[b]?.label || b} ${n}</span>`).join(' ') || '<span class="muted">—</span>'}</td>
    </tr>`).join('');
  const boardRows = lb.boards.map((b) => `
    <tr><td><span class="board-dot" style="background:${BOARDS[b.board]?.color}"></span>${BOARDS[b.board]?.label || b.board}</td>
      <td class="num">${b.verified}</td><td class="num">${b.total}</td>
      <td class="num">${b.total ? Math.round(100 * b.verified / b.total) : 0}%</td></tr>`).join('');
  const fieldRows = (lb.fields || []).map((f) => `
    <tr><td>${FIELDS[f.field]?.emoji || '🧭'} ${FIELDS[f.field]?.label || f.field}</td>
      <td class="num">${f.verified}</td><td class="num">${f.total}</td>
      <td class="num">${f.total ? Math.round(100 * f.verified / f.total) : 0}%</td></tr>`).join('');
  return `
  <div class="section-head"><div><h2>贡献者排行榜</h2><div class="sub">只统计通过客观闸门的贡献；未通过的尝试仍留在账本，但不计分</div></div>
    <a class="btn btn-ghost btn-sm" href="#/achievements">查看成就徽章 →</a></div>
  <div class="panel">
    <div class="table-wrap"><table>
      <thead><tr><th>#</th><th>贡献者</th><th class="num">已验证</th><th class="num">总提交</th><th class="num">覆盖挑战</th><th>板块分布</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="center muted">还没有已验证贡献，去提交第一条。</td></tr>'}</tbody>
    </table></div>
  </div>
  <div class="two-col">
    <div class="panel">
      <h3 style="margin-top:0">板块验证率</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>板块</th><th class="num">已验证</th><th class="num">总提交</th><th class="num">通过率</th></tr></thead>
        <tbody>${boardRows || '<tr><td colspan="4" class="center muted">暂无数据</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="panel">
      <h3 style="margin-top:0">场域来源验证率</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>场域</th><th class="num">已验证</th><th class="num">总提交</th><th class="num">通过率</th></tr></thead>
        <tbody>${fieldRows || '<tr><td colspan="4" class="center muted">提交时选择“我来自的场域”后出现</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;
}

/* ============================ 研究设计（预注册） ============================ */
function preregView() {
  return `
  <div class="section-head"><div><h2>研究设计 · 预注册</h2><div class="sub">先写死门槛再跑，避免“4/5 对 3/5”式的自欺</div></div></div>
  <div class="panel prose">
    <h3>核心主张（可证伪）</h3>
    <p>不是“什么都不懂的人解决问题”，而是：<strong>带着另一个场域知识/视角的人，经 AI 翻译与可验证闸门，把信号送进研究场域。</strong>本平台是该主张的最小可运行实验台。</p>

    <h3>三臂对照（等预算：同等 AI 调用量 + 同等人数/时长）</h3>
    <ul>
      <li><strong>A · 专家 + AI</strong>：基线，由具备领域训练的参与者使用 AI 完成。</li>
      <li><strong>B · 新手 + AI 翻译流</strong>：完整 UGR 流程（提交 → 结构化 → 闸门 → 账本）。</li>
      <li><strong>C · 新手裸提交</strong>：无 AI 翻译、无闸门，用于分离“人群”与“翻译+闸门”各自的效应。</li>
    </ul>

    <h3>指标</h3>
    <ul>
      <li>相对真值的解质量（主指标：F1 / MAE / Top-K 命中 / 相对误差 / 精确匹配）；</li>
      <li>被采纳且过闸的“新手来源组件”占比（账本溯源，含场域身份）；</li>
      <li>达到验证解的时间；</li>
      <li>“重要贡献”操作定义：<strong>新手来源 + 被采纳 + 过闸 + 在 A 臂同等预算下未产出</strong>（反事实）。</li>
    </ul>

    <h3>门槛（跑前固定，沿用保守判据）</h3>
    <ul>
      <li>B 相对 A 在至少 1 个问题族上，主指标提升超过噪声量级：两个 95% 区间不重叠，或精确检验 p&lt;0.05 且效应量大于预设最小有意义差；</li>
      <li>新手来源过闸组件占比的 95% CI 下界 &gt; 0；</li>
      <li>负对照：C 臂原始贡献的过闸率必须显著低于 B，证明价值来自“翻译 + 闸门”这个栈，而不是人群本身。</li>
    </ul>

    <div class="callout danger"><strong>证伪条件：</strong>若 B 不优于 A，或 B 与 C 无差异（AI 翻译无用），则“全民贡献”主张被否，产品定位退回“AI agent 调度 / 众包标注”，不再讲“无知者改变科学”。</div>

    <h3>当前内置的 8 个可验证案例（6 种闸门）</h3>
    <ul>
      <li><strong>场域观察 · 异常检测 F1</strong>：夜间水质传感器 240 点时序 + 14 个植入异常，基线 F1≈0.67，oracle≈0.96；</li>
      <li><strong>场域观察 · 规则分类 F1</strong>：大棚病害（湿度+斑点）、学业预警（出勤+作业），多条件 AND/OR 规则 + 混淆矩阵；</li>
      <li><strong>场域观察 · 数值估计</strong>：6×8 人流密度网格，估计总人数，相对误差门槛 20%；</li>
      <li><strong>跨域类比 · 回归 MAE</strong>：城市能耗 120 行，真信号 x1/x2、干扰项 x3，门槛为较均值基线改善 ≥15%；</li>
      <li><strong>跨域类比 · Top-K 排序</strong>：配送延误 6 因素，公开观测含归因偏差，用隐藏真实效应检验 Top-3 命中；</li>
      <li><strong>形式化 · 精确匹配</strong>：数列谜题（答案 42）与 3×3 格点路径计数（答案 6）。</li>
    </ul>
    <p class="small muted">注：当前为客户端演示，答案键随包发布；正式实验应把闸门置于服务端并使用独立的隐藏测试集，避免调参泄漏。</p>
  </div>`;
}

/* ============================ 关于 ============================ */
function aboutView() {
  return `
  <div class="section-head"><div><h2>关于 SignalField</h2><div class="sub">跨场域全民研究的最小可运行原型 · v0.3.0</div></div></div>
  <div class="panel prose">
    <h3>定位</h3>
    <p>SignalField（信号场）是 UGR（User-Generated Research）的一个原型：普通人贡献来自<strong>另一个场域</strong>的观察、类比与问题，AI 负责把它们翻译成可检验的结构化假设，客观闸门负责裁决，哈希链账本负责溯源与纠错。</p>
    <h3>v0.3.0 有什么</h3>
    <ul>
      <li><strong>8 个跨场域演示案例</strong>（确定性合成数据），配套 9 个可自报场域身份：运维、农业、活动安保、教育、能源、物流、医疗护理、数学形式化、其他；</li>
      <li><strong>6 种客观闸门</strong>：异常 F1、规则分类 F1（含混淆矩阵）、MAE 回归、Top-K 排序、数值估计、精确匹配；</li>
      <li><strong>数据可视化</strong>：时序、散点、密度热力、观测条形、数列与网格路径图；</li>
      <li><strong>场域身份</strong>：自报来自哪个场域，用于推荐、账本溯源与场域排行榜；</li>
      <li><strong>案例详情 + 信号墙 + 成就徽章</strong>，形成“看数据 → 提交 → 过闸 → 留痕”的完整闭环；</li>
      <li>翻译工件可人工修正；可选 OpenAI 兼容 LLM；可选服务端隐藏闸门（Cloudflare Worker）。</li>
    </ul>
    <h3>架构（账本为根，状态为缓存）</h3>
    <ul>
      <li><strong>账本</strong>：append-only、哈希链、纠错以负向条目追加，是唯一的持久事实来源；</li>
      <li><strong>状态/缓存</strong>：当前草稿与翻译结果只存在会话/本地，可丢弃、可重建；</li>
      <li><strong>闸门</strong>：F1 / MAE / Top-K / 相对误差 / 精确匹配，预注册门槛，基线与 oracle 并列；</li>
      <li><strong>翻译器</strong>：本地确定性引擎离线可用；可选 LLM，密钥仅存浏览器本地。</li>
    </ul>
    <h3>诚实边界</h3>
    <ul>
      <li>这是<strong>客户端演示</strong>：答案键与评测逻辑随静态包发布，不能用于真实的学术结论；生产环境需服务端隐藏评测与账号体系。</li>
      <li>案例数据为<strong>确定性合成数据</strong>（固定种子、可复现），用于验证机制，不代表真实数据集；详情页图表为公开示意。</li>
      <li>哈希链是<strong>完整性自检</strong>（cyrb53），不是密码学签名，不防持有源码者的主动伪造。</li>
      <li>“全民贡献”目前是<strong>待检验假设</strong>，不是已证明的结论；见“研究设计”页的预注册与证伪条件。</li>
      <li>本项目不收集任何个人数据到服务器；账本、场域身份与设置仅存于你的浏览器 localStorage，可导出/清空。</li>
    </ul>
    <h3>技术栈</h3>
    <p>原生 ES Modules + 原生 CSS + 内联 SVG，无构建步骤、无运行时依赖；Node 内置测试覆盖引擎、闸门、服务端与视图冒烟。可直接部署到 GitHub Pages。</p>
    <p><a class="btn btn-primary" href="https://github.com/zhounan111maker/signalfield" target="_blank" rel="noopener">在 GitHub 查看源码</a></p>
  </div>`;
}

export const Views = {
  home: { render: home, bind: bindHome },
  submit: { render: submitView, bind: bindSubmit },
  translate: { render: translateView, bind: bindTranslate },
  gate: { render: gateView, bind: bindGate },
  ledger: { render: ledgerView, bind: bindLedger },
  leaderboard: { render: leaderboardView },
  prereg: { render: preregView },
  about: { render: aboutView },
};
