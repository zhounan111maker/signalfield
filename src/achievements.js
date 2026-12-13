// src/achievements.js
// 成就/徽章：纯函数，从账本派生（不依赖 DOM、不依赖 engine，便于 Node 测试）。
// 设计原则：成就只是“本地派生的鼓励信号”，不参与闸门判定，也不代表学术结论。

export const ACHIEVEMENTS = [
  { id: 'first-submit', name: '第一声信号', icon: '📡', desc: '提交第一条贡献', target: 1, value: (c) => c.total },
  { id: 'first-verified', name: '首次过闸', icon: '✅', desc: '第一条贡献通过客观闸门', target: 1, value: (c) => c.verified },
  { id: 'three-boards', name: '跨三区', icon: '🧭', desc: '在三个板块都有过闸贡献', target: 3, value: (c) => c.boardsVerified },
  { id: 'three-fields', name: '跨界者', icon: '🌉', desc: '以 3 个不同场域身份过闸', target: 3, value: (c) => c.fieldsVerified },
  { id: 'five-verified', name: '信号猎手', icon: '🏅', desc: '累计 5 条过闸贡献', target: 5, value: (c) => c.verified },
  { id: 'ten-verified', name: '场域专家', icon: '🏆', desc: '累计 10 条过闸贡献', target: 10, value: (c) => c.verified },
  { id: 'corrector', name: '纠错者', icon: '🛠️', desc: '追加一条纠错（负向条目）', target: 1, value: (c) => c.corrections },
  { id: 'all-gates', name: '闸门全通', icon: '🎯', desc: '在 4 种不同闸门类型上通过', target: 4, value: (c) => c.gateTypesVerified },
  { id: 'explorer', name: '案例探索者', icon: '🗺️', desc: '在 5 个不同挑战提交过', target: 5, value: (c) => c.challengesTouched },
];

// 从账本计算派生上下文
export function computeAchievementContext(ledger) {
  const entries = ledger?.entries || [];
  const contributions = entries.filter((e) => e.kind === 'contribution');
  const verified = contributions.filter((e) => e.gate && e.gate.passed);
  const boards = new Set();
  const fields = new Set();
  const gateTypes = new Set();
  const challenges = new Set();
  for (const e of verified) {
    if (e.board) boards.add(e.board);
    if (e.field) fields.add(e.field);
    if (e.gate?.gate) gateTypes.add(e.gate.gate);
  }
  for (const e of contributions) if (e.challengeId) challenges.add(e.challengeId);
  return {
    total: contributions.length,
    verified: verified.length,
    corrections: entries.filter((e) => e.kind === 'correction').length,
    boardsVerified: boards.size,
    fieldsVerified: fields.size,
    gateTypesVerified: gateTypes.size,
    challengesTouched: challenges.size,
  };
}

// 返回带解锁状态与进度的成就列表
export function deriveAchievements(ledger) {
  const ctx = computeAchievementContext(ledger);
  return ACHIEVEMENTS.map((a) => {
    const cur = Math.max(0, Math.min(a.target, a.value(ctx) || 0));
    return { ...a, current: cur, unlocked: cur >= a.target, progress: a.target ? Math.min(1, cur / a.target) : 0 };
  });
}

export function unlockedCount(ledger) {
  return deriveAchievements(ledger).filter((a) => a.unlocked).length;
}
