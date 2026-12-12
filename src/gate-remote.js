// src/gate-remote.js
// 服务端闸门客户端：把 artifact 发到隐藏评测服务，拿回已脱敏的 GateResult。
// 客户端不持有答案/数据集；服务端返回结构与本地 evaluate() 一致，视图层无需区分。

export async function evaluateRemote(challengeId, artifact, endpoint) {
  const url = `${endpoint.replace(/\/+$/, '')}/api/gate`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId, artifact }),
    });
  } catch (e) {
    throw new Error(`无法连接服务端闸门（${url}）：${e && e.message ? e.message : e}`);
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
  if (!res.ok) {
    throw new Error((data && data.error) || `服务端闸门返回 HTTP ${res.status}`);
  }
  if (!data || typeof data.passed !== 'boolean') {
    throw new Error('服务端闸门返回格式异常');
  }
  return data;
}
