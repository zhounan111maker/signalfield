// src/engine.js
// SignalField 客户端安全核心（纯 ES Module，无 DOM / 无 localStorage）。
// 只包含：工具哈希、板块/场域与挑战“公开元数据”、确定性翻译器、哈希链账本、排行榜。
// 【含答案的数据集与闸门评测】已移到 ./gate-core.js —— 服务端模式下客户端不加载它。
// 浏览器与 Node 测试共用本文件；gate-core 同构，可被 Cloudflare/Vercel handler 复用。

export const VERSION = '0.3.0';

/* ============================ 确定性随机 ============================ */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ====================== 完整性哈希（非密码学安全） ====================== */
// cyrb53：同步、无依赖、跨浏览器/Node 一致。仅用于账本防篡改自检，不用于安全签名。
export function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function hashObject(obj) {
  return cyrb53(JSON.stringify(obj)).toString(16).padStart(13, '0');
}

/* ============================ 板块 ============================ */
export const BOARDS = {
  field: { id: 'field', label: '场域观察', emoji: '🔭', color: '#0ca678', desc: '来自一线现场的模式、异常与需求' },
  analogy: { id: 'analogy', label: '跨域类比', emoji: '🔗', color: '#3b5bdb', desc: '把一个场域的结构映射到研究场域' },
  formal: { id: 'formal', label: '形式化', emoji: '🧮', color: '#7048e8', desc: '把信号翻译成可被闸门检验的形式对象' },
};

/* ============================ 场域（贡献者身份） ============================ */
// 产品核心：贡献者来自“另一个场域”。这里是可自报的场域字典，用于推荐、溯源与成就。
export const FIELDS = {
  facility:   { id: 'facility',   label: '运维/值班', emoji: '🛠️', desc: '设备、传感器、现场值守' },
  agri:       { id: 'agri',       label: '农业/农技', emoji: '🌱', desc: '种植养殖、病虫害、天气与土壤' },
  event:      { id: 'event',      label: '活动/安保', emoji: '🎪', desc: '人流、秩序、现场调度' },
  edu:        { id: 'edu',        label: '教育/辅导', emoji: '🎓', desc: '教学、学生行为、学情与预警' },
  energy:     { id: 'energy',     label: '能源/城市', emoji: '⚡', desc: '能耗、交通、城市运行' },
  logistics:  { id: 'logistics',  label: '物流/配送', emoji: '🛵', desc: '骑手、仓储、时效与调度' },
  health:     { id: 'health',     label: '医疗/护理', emoji: '🩺', desc: '临床、护理、公共卫生' },
  formal:     { id: 'formal',     label: '数学/形式化', emoji: '🧮', desc: '逻辑、组合、形式系统' },
  other:      { id: 'other',      label: '其他场域', emoji: '🧭', desc: '任何你熟悉的一线领域' },
};
export const FIELD_LIST = Object.values(FIELDS);

/* ============================ 闸门元数据 ============================ */
export const GATE_META = {
  'anomaly-f1':    { label: 'F1 异常闸门', short: 'F1', icon: '📈', desc: '用隐藏标签计算精确率/召回率/F1' },
  'classify-rule': { label: '规则分类闸门', short: '分类 F1', icon: '🧭', desc: '你给的分类规则在隐藏标签上的 F1 与混淆矩阵' },
  'ols-mae':       { label: 'MAE 回归闸门', short: 'MAE', icon: '📉', desc: '选特征拟合模型，在隐藏测试集评估误差' },
  'rank-topk':     { label: 'Top-K 排序闸门', short: 'Top-K', icon: '🏅', desc: '你选出的关键信号与隐藏真实排序的命中度' },
  'estimate':      { label: '数值估计闸门', short: '估计误差', icon: '🎯', desc: '你的估计值与隐藏真值的相对误差' },
  'exact':         { label: '精确匹配闸门', short: '精确', icon: '🎯', desc: '答案精确匹配，不接受近似' },
};

/* ============================ 挑战（公开元数据） ============================ */
// 安全约定：本对象只放“题目侧”信息（题干、字段、门槛、公开示意图表规格）。
// 任何隐藏标签、真值、系数、答案都在 gate-core.js，绝不写进这里（服务端 /api/challenges 会显式挑字段）。
export const CHALLENGES = [
  {
    id: 'anomaly-sensor',
    board: 'field',
    title: '夜间水质传感器：异常阈值该怎么定？',
    signalTypes: ['field_observation', 'anomaly_clue'],
    gate: 'anomaly-f1',
    datasetKey: 'anomaly',
    difficulty: '入门', durationMin: 5,
    audience: ['facility', 'other'],
    tags: ['时序', '异常检测', '阈值'],
    summary: '值班人员发现夜间读数偶发跳变。你的现场观察，能否翻译成一条可被 F1 检验的异常规则？',
    story: '凌晨两点，水质监测站的报警灯亮了又灭。值班员知道：这些跳变里既有真异常，也有传感器抖动。专家不在现场，能把“什么时候该报警”讲清楚的，往往是守了几百个夜班的人。',
    brief: '数据是一段 240 点的传感器时序，其中植入了 14 个异常（既有偏高也有偏低）。朴素基线规则“仅当 value>13.2 报警”会漏掉偏低异常。请提交你主张的规则，闸门用隐藏标签计算精确率/召回率/F1。',
    fields: [
      { key: 'ruleType', label: '你主张的异常规则', type: 'select', options: [
        { v: 'high', l: '仅偏高：value > T' },
        { v: 'low', l: '仅偏低：value < T' },
        { v: 'band', l: '双侧区间：value < lo 或 value > hi' },
      ] },
      { key: 'threshold', label: '阈值 T（单侧）', type: 'number', placeholder: '输入数值', showWhen: { ruleType: ['high', 'low'] } },
      { key: 'lo', label: '下界 lo（双侧）', type: 'number', placeholder: '输入数值', showWhen: { ruleType: ['band'] } },
      { key: 'hi', label: '上界 hi（双侧）', type: 'number', placeholder: '输入数值', showWhen: { ruleType: ['band'] } },
    ],
    pass: { f1: 0.8, beatBaseline: 0.05 },
    baselineNote: '朴素基线：value > 13.2（仅抓偏高）',
    chart: { kind: 'line', seed: 20261212, n: 90, label: '夜间读数公开示意样本（不含异常标签）' },
    hint: '先看曲线的正常波动带，再决定上下界；只盯上限会漏掉“骤降”类异常。',
  },
  {
    id: 'farm-disease',
    board: 'field',
    title: '大棚霜霉病：农户的经验规则能不能过闸？',
    signalTypes: ['field_observation', 'anomaly_clue'],
    gate: 'classify-rule',
    datasetKey: 'farm',
    difficulty: '进阶', durationMin: 8,
    audience: ['agri', 'other'],
    tags: ['农业', '分类规则', '病虫害'],
    summary: '高湿加斑点，是老把式判断病害的直觉。把它写成一条可检验的规则，看能否在隐藏标签上达到 F1 门槛。',
    story: '大棚里的霜霉病早期难辨。老农户不靠实验室，靠的是“湿度、叶片斑点、温度”这些天天在看的信号。问题是：经验往往是“大概”，能不能把它压成一条明确规则，让闸门替你验证它到底准不准？',
    brief: '160 个棚内样本，每个记录了空气湿度(%)、叶片斑点数(个)、温度(℃)与光照。隐藏标签标注了是否需要防治。请用“湿度阈值 + 斑点阈值”的组合规则（可选择同时满足或满足其一）提交判断；闸门在隐藏标签上计算精确率、召回率与 F1，并给出混淆矩阵。',
    ruleFeatures: [
      { key: 'hum', label: '空气湿度(%)', op: '>', aliases: ['湿度', 'hum'] },
      { key: 'spot', label: '叶片斑点数(个)', op: '>', aliases: ['斑点', '病斑', 'spot'] },
    ],
    fields: [
      { key: 'combine', label: '两个条件如何组合', type: 'select', options: [
        { v: 'and', l: '同时满足（AND，更严格、误报少）' },
        { v: 'or', l: '满足任一即可（OR，更敏感、漏报少）' },
      ] },
      { key: 'hum', label: '湿度高于（%）', type: 'number', placeholder: '输入阈值数值' },
      { key: 'spot', label: '斑点数多于（个）', type: 'number', placeholder: '输入阈值数值' },
    ],
    pass: { f1: 0.8, beatBaseline: 0.05 },
    baselineNote: '朴素基线：只看湿度 > 85（忽略斑点）',
    chart: { kind: 'scatter', seed: 20261301, n: 90, xKey: 'hum', yKey: 'spot', xLabel: '空气湿度 %', yLabel: '叶片斑点数', label: '棚内样本分布（公开示意，未标病害标签）' },
    hint: '农户经验：持续高湿叠加明显病斑时风险最高；阈值要在“漏防”和“误防”之间取平衡。',
  },
  {
    id: 'crowd-count',
    board: 'field',
    title: '集市人流：你能估出现场有多少人吗？',
    signalTypes: ['field_observation', 'scale_estimate'],
    gate: 'estimate',
    datasetKey: 'crowd',
    difficulty: '入门', durationMin: 5,
    audience: ['event', 'facility', 'other'],
    tags: ['规模估计', '人流', '现场'],
    summary: '安保、摊主、志愿者最擅长“一眼估人数”。把你的估计交给闸门，用相对误差检验你的现场尺度感。',
    story: '集市开集前，安保队长要在十分钟内判断要不要加开通道。照片里没有精确人数，只有一片密度深浅不一的人群。这种“规模感”是一线人员的看家本领，却很少被当成可验证的贡献。',
    brief: '现场被划分为 6×8 个网格，热力图用颜色深浅表示每个网格的人流密度等级（低/中/高，不标精确人数）。隐藏数据集记录了每个网格的精确人数与现场总人数。请结合密度等级与网格面积，估计现场总人数；闸门计算你的估计相对真值的误差，误差在门槛内即通过。',
    fields: [
      { key: 'estimate', label: '你估计的现场总人数（人）', type: 'number', placeholder: '输入估计人数' },
    ],
    pass: { relErr: 0.2 },
    baselineNote: '朴素基线：按“高密度格数 × 固定系数”粗估（误差较大）',
    chart: { kind: 'heatmap', seed: 20261302, gridRows: 6, gridCols: 8, label: '现场密度等级示意（颜色越深越密，不标精确人数）' },
    hint: '先数各密度等级的格子数，再用“每格典型人数”估算；不要把所有格子都按最高密度算。',
  },
  {
    id: 'student-risk',
    board: 'field',
    title: '学业预警：哪些日常信号最该被辅导员注意？',
    signalTypes: ['field_observation', 'anomaly_clue'],
    gate: 'classify-rule',
    datasetKey: 'student',
    difficulty: '进阶', durationMin: 8,
    audience: ['edu', 'health', 'other'],
    tags: ['教育', '预警', '分类规则'],
    summary: '辅导员从出勤、作业这些日常记录里识别风险学生。把你的经验写成规则，看能否在隐藏标签上达到 F1 门槛。',
    story: '辅导员手里没有“谁会辍学”的答案，只有每周的出勤、作业、图书馆记录。真正敏感的老师，能从“连续缺勤 + 作业断崖”里提前嗅到风险。把这种判断显性化，就能被闸门检验、被更多老师复用。',
    brief: '160 名学生的周行为记录，包含出勤率(%)、作业完成率(%)、图书馆时长(小时)、睡眠时长(小时)。隐藏标签标注了是否进入学业预警名单。请用“出勤率阈值 + 作业完成率阈值”的组合规则提交判断（可选择同时满足或满足其一），闸门计算 F1 与混淆矩阵。',
    ruleFeatures: [
      { key: 'att', label: '出勤率(%)', op: '<', aliases: ['出勤', '考勤', 'att'] },
      { key: 'hw', label: '作业完成率(%)', op: '<', aliases: ['作业', '完成率', 'hw'] },
    ],
    fields: [
      { key: 'combine', label: '两个条件如何组合', type: 'select', options: [
        { v: 'and', l: '同时满足（AND，更严格）' },
        { v: 'or', l: '满足任一即可（OR，更敏感）' },
      ] },
      { key: 'att', label: '出勤率低于（%）', type: 'number', placeholder: '输入阈值数值' },
      { key: 'hw', label: '作业完成率低于（%）', type: 'number', placeholder: '输入阈值数值' },
    ],
    pass: { f1: 0.8, beatBaseline: 0.05 },
    baselineNote: '朴素基线：只看出勤率 < 70（忽略作业）',
    chart: { kind: 'scatter', seed: 20261303, n: 90, xKey: 'att', yKey: 'hw', xLabel: '出勤率 %', yLabel: '作业完成率 %', label: '学生行为分布（公开示意，未标预警标签）' },
    hint: '“出勤低”和“作业崩”同时出现时风险最集中；单一指标容易误伤，注意 AND/OR 的取舍。',
  },
  {
    id: 'predict-drivers',
    board: 'analogy',
    title: '城市能耗预测：哪些信号真正驱动需求？',
    signalTypes: ['cross_analogy', 'causal_hypothesis'],
    gate: 'ols-mae',
    datasetKey: 'prediction',
    difficulty: '进阶', durationMin: 8,
    audience: ['energy', 'facility', 'other'],
    tags: ['回归', '因果', '特征选择'],
    summary: '能耗与气温、节假日、人流量都相关，但其中一个是干扰项。你的因果假设，能否选出真正进入模型的特征？',
    story: '调度中心的模型里塞了一堆“看起来相关”的变量，预测却时灵时不灵。一线调度员和跨域来的人，往往能凭“谁真的驱动负荷”的直觉，把干扰项剔出去——这正是跨域类比的价值。',
    brief: '120 行数据，前 90 行训练、后 30 行隐藏测试。能耗与气温、节假日、人流量都可能相关，但其中至少一个特征在真实生成过程中系数为 0（纯干扰项），其余为真信号。请仅凭你的场域知识/跨域类比判断：哪些特征应进入线性模型？闸门在训练集拟合 OLS、在隐藏测试集计算 MAE，并与“只用训练均值预测”的基线比较。注意：题干不会告诉你哪个是干扰项。',
    fields: [
      { key: 'features', label: '你认为进入模型的特征（可多选）', type: 'multiselect', options: [
        { v: 'x1', l: '气温' }, { v: 'x2', l: '节假日' }, { v: 'x3', l: '人流量' },
      ] },
    ],
    pass: { improvement: 0.15 },
    baselineNote: '基线：训练集均值预测（MAE 基线）',
    chart: { kind: 'scatter', seed: 777, n: 40, xKey: 'x1', yKey: 'y', xLabel: '气温', yLabel: '能耗', label: '气温 vs 能耗（公开示意样本）' },
    hint: '相关不等于因果：想想哪个变量在生成机制里真的改变了能耗，哪个只是碰巧同步波动。',
  },
  {
    id: 'delivery-rank',
    board: 'analogy',
    title: '配送延误：骑手经验里，哪些信号最关键？',
    signalTypes: ['cross_analogy', 'causal_hypothesis'],
    gate: 'rank-topk',
    datasetKey: 'delivery',
    difficulty: '进阶', durationMin: 8,
    audience: ['logistics', 'other'],
    tags: ['排序', 'Top-K', '经验建模'],
    summary: '雨天、距离、出餐慢、没电梯……骑手心里有本账。选出你认为最关键的 3 个延误信号，闸门用隐藏真实效应排序检验。',
    story: '算法工程师坐在办公室里列了一堆延误因素，却不如跑了三年单的骑手清楚“到底是谁在拖时间”。但骑手的经验是零散的、带噪声的。把它变成一个明确的 Top-3 排序，就能和隐藏的真实效应比对。',
    brief: '6 个候选因素：雨天/湿滑、配送距离远、商家出餐慢、高楼层无电梯、同时段单量密集、红绿灯/路况拥堵。公开数据给出了每个因素“现场观测到的平均延误增量”（含噪声，可能与真实效应排序不一致）。请结合你的场域经验与跨域类比，选出你认为影响最大的 Top 3 因素。闸门用隐藏的真实效应权重计算 Top-3 命中数与排序一致性。',
    rankItems: [
      { id: 'rain', label: '雨天/湿滑' },
      { id: 'dist', label: '配送距离远' },
      { id: 'shop', label: '商家出餐慢' },
      { id: 'floor', label: '高楼层无电梯' },
      { id: 'order', label: '同时段单量密集' },
      { id: 'traffic', label: '红绿灯/路况拥堵' },
    ],
    topK: 3,
    fields: [
      { key: 'topk', label: '选出你认为最关键的 Top 3 信号（最多 3 项）', type: 'multiselect', options: [
        { v: 'rain', l: '雨天/湿滑' }, { v: 'dist', l: '配送距离远' }, { v: 'shop', l: '商家出餐慢' },
        { v: 'floor', l: '高楼层无电梯' }, { v: 'order', l: '同时段单量密集' }, { v: 'traffic', l: '红绿灯/路况拥堵' },
      ] },
    ],
    pass: { topKHits: 2, spearman: 0.5 },
    baselineNote: '朴素基线：按“距离/天气”等直觉排序（与真实效应偏差较大）',
    chart: { kind: 'bars', label: '各因素现场观测到的平均延误增量（分钟，含归因偏差，非真实效应排序）', items: [
      { id: 'rain', label: '雨天/湿滑', value: 6.48 },
      { id: 'dist', label: '配送距离远', value: 7.42 },
      { id: 'shop', label: '商家出餐慢', value: 5.83 },
      { id: 'floor', label: '高楼层无电梯', value: 4.91 },
      { id: 'order', label: '同时段单量密集', value: 8.94 },
      { id: 'traffic', label: '红绿灯/路况拥堵', value: 4.59 },
    ] },
    hint: '现场观测值有噪声：有些因素看起来影响大，是因为它恰好和别的因素一起出现。用你的经验区分“相关”和“真的拖时间”。',
  },
  {
    id: 'sequence-puzzle',
    board: 'formal',
    title: '跨域类比：把“相邻项差递增”翻译成下一项',
    signalTypes: ['cross_analogy', 'formal_answer'],
    gate: 'exact',
    datasetKey: 'puzzle',
    difficulty: '入门', durationMin: 3,
    audience: ['formal', 'other'],
    tags: ['数列', '形式化', '入门'],
    summary: '一个数列谜题。你的类比与形式化答案，能否通过精确匹配闸门？',
    story: '这是最轻巧的入门题：把你在别的场域见过的结构（比如“相邻差在变大”）借过来，翻译成一个确定的数。它演示了 UGR 的最小闭环——观察、类比、形式化、过闸。',
    brief: '观察数列 2, 6, 12, 20, 30, ?，把你从其他场域借来的结构（如“相邻差为 4,6,8,10…”）翻译成一个确定答案。闸门做精确匹配。',
    fields: [
      { key: 'answer', label: '你的答案（整数）', type: 'number', placeholder: '输入整数答案' },
    ],
    pass: { exact: true },
    baselineNote: '基线：无（精确匹配）',
    chart: { kind: 'sequence', terms: [2, 6, 12, 20, 30], label: '相邻差为 4, 6, 8, 10 …' },
    hint: '先算相邻两项的差，再看差本身是不是也在按规律变化。',
  },
  {
    id: 'path-count',
    board: 'formal',
    title: '网格路径：从左上到右下有多少种走法？',
    signalTypes: ['formal_answer', 'cross_analogy'],
    gate: 'exact',
    datasetKey: 'path',
    difficulty: '进阶', durationMin: 5,
    audience: ['formal', 'other'],
    tags: ['组合计数', '路径', '形式化'],
    summary: '只向右或向下走，3×3 网格从左上角到右下角有多少条路径？把你的计数翻译成精确答案。',
    story: '排班、调度、路由里到处是“从 A 到 B 有多少种走法”。这类问题不靠灵感，靠把问题翻译成组合计数。它是形式化板块的第二块拼图。',
    brief: '一个 2×2 的方格（共 3×3 个格点），从左上角格点走到右下角格点，每一步只能向右或向下。请问一共有多少条不同路径？请提交一个整数答案，闸门精确匹配。',
    fields: [
      { key: 'answer', label: '路径条数（整数）', type: 'number', placeholder: '输入整数答案' },
    ],
    pass: { exact: true },
    baselineNote: '基线：无（精确匹配）',
    chart: { kind: 'gridpath', gridN: 3, label: '3×3 个格点（2×2 个方格），每步只能向右 / 向下' },
    hint: '到终点一共要走几步？其中几步向右、几步向下？问题转化为“在总步数里选哪几步向右”。',
  },
];

// 运行时自定义挑战（来自挑战编辑器，localStorage 持久化）。
let _customChallenges = [];
export function setCustomChallenges(list) { _customChallenges = Array.isArray(list) ? list : []; }
export function allChallenges() { return [...CHALLENGES, ..._customChallenges]; }
export function getChallenge(id) {
  return CHALLENGES.find((c) => c.id === id) || _customChallenges.find((c) => c.id === id) || null;
}

/* ============================ 翻译器工具 ============================ */
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function extractNumber(text, re) {
  const m = String(text || '').match(re);
  return m ? toNum(m[1]) : null;
}
function extractLastNumber(text) {
  const nums = String(text || '').match(/-?\d+(?:\.\d+)?/g);
  return nums && nums.length ? toNum(nums[nums.length - 1]) : null;
}
function inferRuleType(text) {
  const t = String(text || '');
  const hasHigh = /(高|超过|高于|大于|>|上限|跳升|飙升)/.test(t);
  const hasLow = /(低|低于|小于|<|下限|骤降|下跌)/.test(t);
  if (hasHigh && hasLow) return 'band';
  if (hasLow) return 'low';
  return 'high';
}
function inferFeatures(text, options) {
  const t = String(text || '');
  const out = [];
  for (const o of options) {
    const label = o.l;
    const key = o.v;
    const alias = { x1: ['气温', '温度', 'x1'], x2: ['节假日', '假期', 'x2'], x3: ['人流', '客流', 'x3'] }[key] || [key];
    if (alias.some((a) => t.includes(a))) out.push(key);
  }
  return out;
}

/* ============================ 本地确定性翻译器 ============================ */
// 把朴素信号翻译成“结构化假设 + 可被闸门执行的工件”。保留原文与溯源，不篡改。
export function translateSignal(challenge, input) {
  const text = (input.rawText || '').trim();
  const f = input.fields || {};
  let artifact = null;
  let hypothesis = '';

  if (challenge.gate === 'anomaly-f1') {
    const ruleType = f.ruleType || inferRuleType(text);
    const threshold = toNum(f.threshold) ?? extractNumber(text, /(?:阈值|超过|高于|大于|>|≥)\s*(-?\d+(?:\.\d+)?)/);
    const lo = toNum(f.lo) ?? extractNumber(text, /(?:下界|下限|低于|<)\s*(-?\d+(?:\.\d+)?)/);
    const hi = toNum(f.hi) ?? extractNumber(text, /(?:上界|上限|高于|>)\s*(-?\d+(?:\.\d+)?)/);
    artifact = { kind: 'anomaly-rule', ruleType, threshold, lo, hi };
    if (ruleType === 'band') {
      hypothesis = `双侧区间规则：value < ${lo ?? '?'} 或 value > ${hi ?? '?'} 判为异常（来自你的场域观察）。`;
    } else if (ruleType === 'low') {
      hypothesis = `单侧偏低规则：value < ${threshold ?? '?'} 判为异常。`;
    } else {
      hypothesis = `单侧偏高规则：value > ${threshold ?? '?'} 判为异常。`;
    }
  } else if (challenge.gate === 'classify-rule') {
    const combine = f.combine === 'or' ? 'or' : 'and';
    const conditions = (challenge.ruleFeatures || []).map((feat) => {
      let v = toNum(f[feat.key]);
      if (v === null) {
        for (const a of (feat.aliases || [feat.label, feat.key])) {
          const m = text.match(new RegExp(a + '[^0-9-]{0,10}(-?\\d+(?:\\.\\d+)?)'));
          if (m) { v = toNum(m[1]); break; }
        }
      }
      return { key: feat.key, op: feat.op || '>', value: v };
    }).filter((c) => c.value !== null);
    artifact = { kind: 'classify-rule', combine, conditions };
    const condText = conditions.map((c) => `${c.key} ${c.op} ${c.value}`).join(combine === 'and' ? ' 且 ' : ' 或 ');
    hypothesis = `分类规则（${combine === 'and' ? '同时满足' : '满足任一'}）：${condText || '（未解析出阈值，请在结构化字段填写）'} → 判为需关注。`;
  } else if (challenge.gate === 'ols-mae') {
    let features = Array.isArray(f.features) ? f.features.slice() : inferFeatures(text, challenge.fields[0].options);
    features = features.filter((k) => ['x1', 'x2', 'x3'].includes(k));
    artifact = { kind: 'ols', features };
    const labels = features.map((k) => challenge.fields[0].options.find((o) => o.v === k)?.l || k).join('、') || '（空）';
    hypothesis = `因果假设：进入线性模型的特征为【${labels}】；闸门在训练集拟合 OLS，在隐藏测试集评估 MAE。`;
  } else if (challenge.gate === 'rank-topk') {
    let topk = Array.isArray(f.topk) ? f.topk.slice() : [];
    if (!topk.length) {
      for (const it of (challenge.rankItems || [])) {
        if (text.includes(it.label) || text.includes(it.id)) topk.push(it.id);
      }
    }
    topk = [...new Set(topk)].slice(0, challenge.topK || 3);
    artifact = { kind: 'rank-topk', topk };
    const labels = topk.map((id) => challenge.rankItems?.find((i) => i.id === id)?.label || id).join('、') || '（空）';
    hypothesis = `Top-${challenge.topK || 3} 关键信号：【${labels}】；闸门用隐藏真实效应排序计算命中与一致性。`;
  } else if (challenge.gate === 'estimate') {
    const estimate = toNum(f.estimate) ?? extractLastNumber(text);
    artifact = { kind: 'estimate', estimate };
    hypothesis = `数值估计：${estimate === null ? '（未能解析出数字，请在结构化字段填写）' : estimate}；闸门按相对误差判定。`;
  } else if (challenge.gate === 'exact') {
    const answer = toNum(f.answer) ?? extractLastNumber(text);
    artifact = { kind: 'exact-answer', answer };
    hypothesis = `形式化答案：${answer === null ? '（未能从信号中解析出数字，请在结构化字段填写）' : answer}。`;
  }

  return {
    hypothesis,
    artifact,
    method: 'local-rule',
    translatedAt: new Date().toISOString(),
    sourceText: text,
  };
}

// 可选：OpenAI 兼容 LLM 翻译器。无 key / 失败时回退本地引擎，绝不硬编码密钥。
export async function translateWithLLM(challenge, input, settings) {
  const local = translateSignal(challenge, input);
  if (!settings || !settings.apiBase || !settings.apiKey || !settings.model) return local;
  try {
    const sys = '你是“跨场域信号翻译器”。把普通人的朴素信号翻译成严格 JSON：{"hypothesis":string,"artifact":object}。'
      + 'artifact 必须符合该挑战的 schema（anomaly-rule / classify-rule / ols / rank-topk / estimate / exact-answer），不要编造数据。只输出 JSON。';
    const user = JSON.stringify({ challenge: { id: challenge.id, title: challenge.title, gate: challenge.gate, fields: challenge.fields }, input });
    const res = await fetch(`${settings.apiBase.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
      body: JSON.stringify({
        model: settings.model, temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const parsed = JSON.parse(data.choices[0].message.content);
    if (!parsed.artifact || typeof parsed.hypothesis !== 'string') throw new Error('LLM 返回缺少字段');
    return { ...local, hypothesis: parsed.hypothesis, artifact: parsed.artifact, method: 'llm', model: settings.model, llmError: null };
  } catch (e) {
    return { ...local, method: 'local-rule-fallback', llmError: String(e && e.message || e) };
  }
}

/* ============================ 哈希链归属账本 ============================ */
export function createLedger() {
  return { version: 1, createdAt: new Date().toISOString(), entries: [] };
}
function seal(entry) {
  const { hash, ...rest } = entry;
  entry.hash = hashObject(rest);
  return entry;
}
export function appendEntry(ledger, input) {
  const prev = ledger.entries[ledger.entries.length - 1];
  const entry = seal({
    seq: ledger.entries.length + 1,
    ts: new Date().toISOString(),
    kind: 'contribution',
    contributor: input.contributor || 'anonymous',
    field: input.field || null,
    challengeId: input.challengeId,
    board: input.board,
    signalType: input.signalType,
    rawText: input.rawText || '',
    rawHash: hashObject(input.rawText || ''),
    translation: input.translation || null,
    gate: input.gateResult || null,
    correctsSeq: null,
    prevHash: prev ? prev.hash : 'GENESIS',
  });
  ledger.entries.push(entry);
  return { ledger, entry };
}
export function appendCorrection(ledger, input) {
  const target = ledger.entries.find((e) => e.seq === input.correctsSeq);
  if (!target) throw new Error(`找不到被纠正的条目 seq=${input.correctsSeq}`);
  const prev = ledger.entries[ledger.entries.length - 1];
  const entry = seal({
    seq: ledger.entries.length + 1,
    ts: new Date().toISOString(),
    kind: 'correction',
    contributor: input.contributor || 'anonymous',
    field: input.field || null,
    challengeId: target.challengeId,
    board: target.board,
    signalType: 'correction',
    rawText: input.note || '',
    rawHash: hashObject(input.note || ''),
    translation: null,
    gate: null,
    correctsSeq: input.correctsSeq,
    prevHash: prev ? prev.hash : 'GENESIS',
  });
  ledger.entries.push(entry);
  return { ledger, entry };
}
export function verifyChain(ledger) {
  let prev = 'GENESIS';
  for (const e of ledger.entries) {
    if (e.prevHash !== prev) return { valid: false, brokenAt: e.seq, reason: 'prevHash 链接断裂' };
    const { hash, ...rest } = e;
    if (hashObject(rest) !== hash) return { valid: false, brokenAt: e.seq, reason: '条目内容哈希不匹配（可能被篡改）' };
    prev = e.hash;
  }
  return { valid: true, count: ledger.entries.length };
}

/* ============================ 排行榜聚合 ============================ */
export function aggregateLeaderboard(ledger) {
  const byContributor = new Map();
  const byBoard = new Map();
  const byField = new Map();
  let verifiedCount = 0;
  for (const e of ledger.entries) {
    if (e.kind !== 'contribution') continue;
    const passed = !!(e.gate && e.gate.passed);
    const c = e.contributor || 'anonymous';
    if (!byContributor.has(c)) byContributor.set(c, { contributor: c, total: 0, verified: 0, boards: {}, fields: {}, challenges: new Set() });
    const row = byContributor.get(c);
    row.total++;
    row.challenges.add(e.challengeId);
    if (passed) {
      row.verified++;
      row.boards[e.board] = (row.boards[e.board] || 0) + 1;
      if (e.field) row.fields[e.field] = (row.fields[e.field] || 0) + 1;
      verifiedCount++;
    }
    if (!byBoard.has(e.board)) byBoard.set(e.board, { board: e.board, total: 0, verified: 0 });
    const b = byBoard.get(e.board);
    b.total++;
    if (passed) b.verified++;
    if (e.field) {
      if (!byField.has(e.field)) byField.set(e.field, { field: e.field, total: 0, verified: 0 });
      const f = byField.get(e.field);
      f.total++;
      if (passed) f.verified++;
    }
  }
  const contributors = [...byContributor.values()]
    .map((r) => ({ ...r, challenges: r.challenges.size }))
    .sort((a, b) => b.verified - a.verified || b.total - a.total);
  return {
    contributors,
    boards: [...byBoard.values()],
    fields: [...byField.values()],
    verifiedCount,
    totalContributions: ledger.entries.filter((e) => e.kind === 'contribution').length,
  };
}
