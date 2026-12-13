// src/main.js — 哈希路由 + 应用状态 + 视图挂载 + 首次场域引导。
import { setCustomChallenges, FIELDS } from './engine.js';
import {
  loadLedger, saveLedger, loadSettings, loadPseudo, savePseudo, loadDraft, loadCustomPacks,
  loadProfile, saveProfile, isOnboarded, setOnboarded,
} from './store.js';
import { configureGate } from './gate-service.js';
import { Views } from './views.js';
import { ChallengeViews } from './views-challenge.js';
import { EditorViews } from './views-editor.js';

const app = {
  ledger: loadLedger(),
  settings: loadSettings(),
  pseudo: loadPseudo(),
  draft: loadDraft(),
  customPacks: loadCustomPacks(),
  profile: loadProfile(),
};
setCustomChallenges(app.customPacks.map((p) => p.challenge));
configureGate(app.settings);

const appEl = document.getElementById('app');
const navLinks = document.getElementById('navLinks');

function toast(msg, type = '') {
  const root = document.getElementById('toastRoot');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 2800);
}
app.toast = toast;
app.navigate = (hash) => { window.location.hash = hash; };

function parseRoute() {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  const [path, ...rest] = hash.split('/').filter(Boolean);
  return { name: path || 'home', param: rest[0] || null };
}

function setActiveNav(name) {
  let route;
  if (['submit', 'translate', 'gate', 'challenge'].includes(name)) route = '/';
  else if (name === 'achievements') route = '/achievements';
  else if (name === 'editor') route = '/editor';
  else route = name === 'home' ? '/' : `/${name}`;
  navLinks.querySelectorAll('a').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === route);
  });
}

function render() {
  const { name, param } = parseRoute();
  let view;
  if (name === 'home') view = Views.home;
  else if (name === 'challenge') view = ChallengeViews.detail;
  else if (name === 'achievements') view = ChallengeViews.achievements;
  else if (name === 'submit') view = Views.submit;
  else if (name === 'translate') view = Views.translate;
  else if (name === 'gate') view = Views.gate;
  else if (name === 'ledger') view = Views.ledger;
  else if (name === 'leaderboard') view = Views.leaderboard;
  else if (name === 'prereg') view = Views.prereg;
  else if (name === 'about') view = Views.about;
  else if (name === 'editor') view = EditorViews.editor;
  else view = Views.home;

  appEl.innerHTML = view.render(app, param);
  if (view.bind) view.bind(appEl, app, param);
  setActiveNav(name);
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
app.render = render;

/* ---------- 首次访问：场域身份引导（可跳过，仅存本机） ---------- */
function mountOnboarding() {
  if (isOnboarded() || document.getElementById('onboardingModal')) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'onboardingModal';
  const fieldChips = Object.values(FIELDS).map((f) =>
    `<button type="button" class="field-pick" data-ob-field="${f.id}" title="${f.desc}">${f.emoji} ${f.label}</button>`).join('');
  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="obTitle">
      <div class="modal-mark">📡</div>
      <h2 id="obTitle">欢迎来到 SignalField</h2>
      <p class="muted">这是「跨场域全民研究」实验台。先告诉我们你来自哪个场域（可多选，也可跳过）——我们会据此推荐案例，并把你的场域写进贡献账本。</p>
      <label class="ob-name-label" for="obName">怎么称呼你？</label>
      <input id="obName" class="ob-name" type="text" maxlength="24" value="${app.pseudo}" placeholder="昵称" />
      <div class="ob-fields" id="obFields">${fieldChips}</div>
      <div class="modal-actions">
        <button class="btn btn-primary" id="obGo">进入挑战广场 →</button>
        <button class="btn btn-ghost" id="obSkip">先随便看看</button>
      </div>
      <div class="small muted ob-privacy">所有信息只保存在你的浏览器本地，不上传任何服务器。</div>
    </div>`;
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');

  const selected = new Set(app.profile.fields || []);
  overlay.querySelectorAll('[data-ob-field]').forEach((btn) => {
    if (selected.has(btn.dataset.obField)) btn.classList.add('active');
    btn.addEventListener('click', () => {
      const f = btn.dataset.obField;
      if (selected.has(f)) selected.delete(f); else selected.add(f);
      btn.classList.toggle('active', selected.has(f));
    });
  });

  const finish = (skip) => {
    const name = (overlay.querySelector('#obName').value || '').trim() || app.pseudo;
    app.pseudo = name;
    savePseudo(name);
    app.profile = { name, fields: [...selected], role: app.profile.role || '' };
    saveProfile(app.profile);
    setOnboarded();
    overlay.remove();
    document.body.classList.remove('modal-open');
    app.render();
    if (!skip) {
      app.toast(selected.size ? `已标记场域：${[...selected].map((f) => FIELDS[f]?.label).filter(Boolean).join('、')}` : '欢迎，先从一个案例开始', 'ok');
    }
  };
  overlay.querySelector('#obGo').addEventListener('click', () => finish(false));
  overlay.querySelector('#obSkip').addEventListener('click', () => finish(true));
  overlay.querySelector('#obName').addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(false); });
}

window.addEventListener('hashchange', render);
render();
mountOnboarding();

// 暴露给控制台调试（不影响生产）
window.SignalField = { app, saveLedger, render };
