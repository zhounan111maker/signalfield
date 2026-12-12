// src/main.js — 哈希路由 + 应用状态 + 视图挂载。
import { setCustomChallenges } from './engine.js';
import {
  loadLedger, saveLedger, loadSettings, loadPseudo, loadDraft, loadCustomPacks,
} from './store.js';
import { configureGate } from './gate-service.js';
import { Views } from './views.js';
import { EditorViews } from './views-editor.js';

const app = {
  ledger: loadLedger(),
  settings: loadSettings(),
  pseudo: loadPseudo(),
  draft: loadDraft(),
  customPacks: loadCustomPacks(),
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
  const top = ['submit', 'translate', 'gate', 'challenge'].includes(name) ? '/'
    : name === 'editor' ? '/editor'
    : `/${name === 'home' ? '' : name}`;
  navLinks.querySelectorAll('a').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === top);
  });
}

function render() {
  const { name, param } = parseRoute();
  let view;
  if (name === 'home') view = Views.home;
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

window.addEventListener('hashchange', render);
render();

// 暴露给控制台调试（不影响生产）
window.SignalField = { app, saveLedger };
