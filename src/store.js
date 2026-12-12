// src/store.js — 本地持久化（账本 / 设置 / 昵称）。纯浏览器侧，无后端。
import { createLedger, verifyChain } from './engine.js';

const LEDGER_KEY = 'signalfield.ledger.v1';
const SETTINGS_KEY = 'signalfield.settings.v1';
const PSEUDO_KEY = 'signalfield.pseudo.v1';
const DRAFT_KEY = 'signalfield.draft.v1';
const CUSTOM_KEY = 'signalfield.challenges.v1';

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
export { verifyChain };
