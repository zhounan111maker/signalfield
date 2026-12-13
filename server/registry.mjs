// server/registry.mjs
// 服务端自定义挑战包注册表。
// 挑战编辑器导出的“挑战包 JSON”（{ challenge, dataset }）可粘贴到下面的 CUSTOM_PACKS，
// 或放到 server/packs/ 目录并在此 import，然后重新部署 Worker。
// 内置 8 个挑战（见 src/engine.js 的 CHALLENGES：anomaly-sensor / farm-disease /
// crowd-count / student-risk / predict-drivers / delivery-rank / sequence-puzzle / path-count）
// 无需在此登记；这里只放编辑器导出的自定义挑战包。
//
// 安全提示：challenge 里只放公开元数据（标题、字段、门槛），隐藏答案/标签放在 dataset 里。
export const CUSTOM_PACKS = [
  // 示例（取消注释并替换）：
  // {
  //   challenge: {
  //     id: 'my-challenge', board: 'field', gate: 'exact', datasetKey: 'my-challenge',
  //     title: '我的挑战', signalTypes: ['formal_answer'],
  //     summary: '...', brief: '...', baselineNote: '无',
  //     fields: [{ key: 'answer', label: '答案', type: 'number' }],
  //     pass: { exact: true },
  //   },
  //   dataset: { id: 'my-challenge', answer: 123, explain: '...' },
  // },
];
