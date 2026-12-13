// src/store.js — 本地持久化（账本 / 设置 / 昵称 / 场域身份 / 引导）。纯浏览器侧，无后端。
import { createLedger, verifyChain } from './engine.js';

const LEDGER_KEY = 'signalfield.ledger.v1';
const SETTINGS_KEY = 'signalfield.settings.v1';
const PSEUDO_KEY = 'signalfield.pseudo.v1';
const DRAFT_KEY = 'signalfield.draft.v1';
const CUSTOM_KEY = 'signalfield.challenges.v1';
const PROFILE_KEY = 'signalfield.profile.v1';
const ONBOARD_KEY = 'signalfield.onboarded.v1';

export function loadLedger() {
  try {
    const raw = localStorage.getItem(LEDGER_KEY);
    if (!raw) return createLedger();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.entries)) return createLedger();
    return parsed;
  } catch {
    return createLedger();
  }
}
export function saveLedger(ledger) {
  localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger));
}
export function resetLedger() {
  localStorage.removeItem(LEDGER_KEY);
}
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; }
}
export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}
export function loadPseudo() {
  let p = localStorage.getItem(PSEUDO_KEY);
  if (!p) {
    p = '探索者-' + Math.random().toString(36).slice(2, 6);
    localStorage.setItem(PSEUDO_KEY, p);
  }
  return p;
}
export function savePseudo(p) {
  localStorage.setItem(PSEUDO_KEY, p);
}
export function saveDraft(draft) {
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* 忽略配额 */ }
}
export function loadDraft() {
  try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
}
export function clearDraft() {
  sessionStorage.removeItem(DRAFT_KEY);
}

// 挑战编辑器产出的自定义挑战包 [{challenge, dataset}]，仅存本机
export function loadCustomPacks() {
  try {
    const arr = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
export function saveCustomPacks(packs) {
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(packs || []));
}

// 场域身份：{ name, fields: [fieldId...], role? }。用于推荐、溯源与成就，不做任何服务器上传。
export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    if (p && typeof p === 'object') return { name: p.name || '', fields: Array.isArray(p.fields) ? p.fields : [], role: p.role || '' };
  } catch { /* ignore */ }
  return { name: '', fields: [], role: '' };
}
export function saveProfile(p) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p || { name: '', fields: [], role: '' }));
}
export function isOnboarded() {
  try { return localStorage.getItem(ONBOARD_KEY) === '1'; } catch { return false; }
}
export function setOnboarded() {
  try { localStorage.setItem(ONBOARD_KEY, '1'); } catch { /* ignore */ }
}

export { verifyChain };
