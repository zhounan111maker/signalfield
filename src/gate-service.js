// src/gate-service.js
// 闸门模式分发：
//  - local（默认）：动态 import 含答案的 gate-core，在浏览器本地评测（演示用，答案随包可见，已如实标注）；
//  - server：只把 artifact 发到服务端，客户端永不加载 gate-core，答案留在服务端。
import { evaluateRemote } from './gate-remote.js';

let mode = 'local';
let endpoint = '';
let _datasets = null;

export function configureGate(cfg = {}) {
  mode = cfg.gateMode === 'server' ? 'server' : 'local';
  endpoint = (cfg.gateEndpoint || '').replace(/\/+$/, '');
}
export function getGateMode() { return mode; }
export function getGateEndpoint() { return endpoint; }

async function localEvaluate(challenge, artifact, app) {
  // 仅在本地演示模式才下载含答案的评测内核
  const core = await import('./gate-core.js');
  if (!_datasets) _datasets = core.buildDatasets();
  const datasets = { ..._datasets };
  // 挑战编辑器产生的自定义挑战：其隐藏数据集只在本地模式注入
  for (const pack of app?.customPacks || []) {
    if (pack?.dataset && pack.challenge?.datasetKey) {
      datasets[pack.challenge.datasetKey] = pack.dataset;
    }
  }
  return core.evaluate(challenge, artifact, datasets);
}

export async function evaluateGate(challenge, artifact, app) {
  if (mode === 'server') {
    if (!endpoint) throw new Error('已选择「服务端闸门」，但未填写闸门服务地址');
    return evaluateRemote(challenge.id, artifact, endpoint);
  }
  return localEvaluate(challenge, artifact, app);
}
