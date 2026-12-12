// server/dev-server.mjs — 本地一体化开发服务器（零依赖，Node >=18）。
// 同时提供：① 仓库根目录静态文件；② /api/* 服务端闸门（复用 gate-handler）。
// 用途：在没有 Cloudflare 账号/凭证时，端到端验证“服务端闸门模式”。
// 运行：node server/dev-server.mjs  （默认 http://localhost:8123）
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { handleRequest } from './gate-handler.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 8123);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // 1) 闸门 API：把 Node 请求适配成 Web Request
  if (url.pathname.startsWith('/api/')) {
    try {
      const body = await readBody(req);
      const webReq = new Request(`http://${req.headers.host || 'localhost'}${url.pathname}${url.search}`, {
        method: req.method,
        headers: req.headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      });
      const webRes = await handleRequest(webReq);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: String(e && e.message || e) }));
    }
    return;
  }

  // 2) 静态文件（防目录穿越）
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = normalize(join(ROOT, rel));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`SignalField dev server: http://localhost:${PORT}`);
  console.log(`  静态站 + 闸门 API 同端口；服务端模式地址填 http://localhost:${PORT}`);
});
