// worker/index.js — Cloudflare Worker 入口。
// 部署：npx wrangler login && npx wrangler deploy
// 详见 README「部署服务端闸门」。
import { handleRequest } from '../server/gate-handler.mjs';

export default {
  async fetch(request, env, ctx) {
    // 可选：通过 Worker 环境变量 CUSTOM_PACKS 注入自定义挑战包 JSON 字符串
    let packs;
    if (env && env.CUSTOM_PACKS) {
      try { packs = JSON.parse(env.CUSTOM_PACKS); } catch { packs = undefined; }
    }
    return handleRequest(request, { packs });
  },
};
