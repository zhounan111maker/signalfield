// server/gate-handler.mjs
// 框架无关的服务端闸门处理器：输入 Web Standard Request，输出 Response。
// 同时可被 Cloudflare Worker（worker/index.js）、Vercel Edge/Node 适配、本地 Node 测试复用。
//
// 路由：
//   GET  /api/health       健康检查
//   GET  /api/challenges   公开挑战元数据（不含任何答案/数据集）
//   POST /api/gate         { challengeId, artifact } -> 已脱敏 GateResult
//   OPTIONS *              CORS 预检
//
// 安全：答案/隐藏标签只存在于服务端的 gate-core 与 registry；返回前经 sanitizeGateResult 脱敏。
import { CHALLENGES, getChallenge as getBuiltinChallenge, VERSION } from '../src/engine.js';
import { buildDatasets, evaluate, sanitizeGateResult } from '../src/gate-core.js';
import { CUSTOM_PACKS } from './registry.mjs';

const BUILTIN_DATASETS = buildDatasets();

export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(data, init = {}) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(), ...(init.headers || {}) };
  return new Response(JSON.stringify(data), { ...init, headers });
}

function buildRegistry(packs = CUSTOM_PACKS) {
  const challenges = [...CHALLENGES, ...packs.map((p) => p.challenge).filter(Boolean)];
  const datasets = { ...BUILTIN_DATASETS };
  for (const p of packs) {
    if (p?.dataset && p.challenge?.datasetKey) datasets[p.challenge.datasetKey] = p.dataset;
  }
  return { challenges, datasets };
}

// 公开元数据视图：显式挑字段，杜绝把 dataset/answer 带出去
function publicChallenge(c) {
  return {
    id: c.id, board: c.board, title: c.title, gate: c.gate,
    summary: c.summary, brief: c.brief, baselineNote: c.baselineNote,
    fields: c.fields, pass: c.pass, signalTypes: c.signalTypes,
    // v0.3 公开题目侧元数据（均不含隐藏标签/真值/系数；chart 仅为公开示意与公开观测）
    story: c.story, difficulty: c.difficulty, durationMin: c.durationMin,
    audience: c.audience, tags: c.tags, chart: c.chart, hint: c.hint,
    ruleFeatures: c.ruleFeatures, rankItems: c.rankItems, topK: c.topK,
  };
}

export async function handleRequest(request, opts = {}) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  const { challenges, datasets } = buildRegistry(opts.packs);
  const findChallenge = (id) => challenges.find((c) => c.id === id) || getBuiltinChallenge(id);

  if (url.pathname === '/api/health' && request.method === 'GET') {
    return json({ ok: true, service: 'signalfield-gate', version: VERSION, challenges: challenges.length });
  }

  if (url.pathname === '/api/challenges' && request.method === 'GET') {
    return json({ challenges: challenges.map(publicChallenge) });
  }

  if (url.pathname === '/api/gate' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: '请求体不是合法 JSON' }, { status: 400 });
    }
    const challengeId = body?.challengeId;
    const artifact = body?.artifact;
    const ch = findChallenge(challengeId);
    if (!ch) return json({ error: `未知挑战：${challengeId}` }, { status: 404 });
    if (!artifact || typeof artifact !== 'object') {
      return json({ error: '缺少 artifact 对象' }, { status: 400 });
    }
    let result;
    try {
      result = evaluate(ch, artifact, datasets);
    } catch (e) {
      return json({ error: `评测失败：${e && e.message ? e.message : e}` }, { status: 422 });
    }
    return json(sanitizeGateResult(result, ch));
  }

  return json({ error: 'Not Found' }, { status: 404 });
}
