// 章节问题的纯匹配函数（浏览器 ESM，无 DOM/Node/第三方依赖）。
// 构建时原样复制为 dist/client/question-match.js；dist/assets/site.js 以
// `../client/question-match.js` 导入。答案只留在当前页面内存里：
// 本文件不读写 cookie / localStorage / sessionStorage / IndexedDB，也不发起任何网络请求。

/**
 * 答案比较前唯一的归一化：String(value ?? '').trim().normalize('NFC')。
 * 不做大小写折叠、简繁转换、去后缀、全半角转换或任何语义归一化。
 *
 * @param {unknown} value 读者输入或 acceptedAnswers 中的候选项
 * @returns {string}
 */
export function normalizeAnswer(value) {
  return String(value ?? '').trim().normalize('NFC');
}

/**
 * 判断一个槽位的输入是否匹配该槽自己的 acceptedAnswers（任一项严格相等即可）。
 *
 * @param {unknown} value 该槽的读者输入
 * @param {{ acceptedAnswers?: unknown }} slot 该槽的模型对象
 * @returns {boolean}
 */
export function slotMatches(value, slot) {
  const accepted = slot && Array.isArray(slot.acceptedAnswers) ? slot.acceptedAnswers : null;
  if (!accepted) return false;
  const input = normalizeAnswer(value);
  return accepted.some((candidate) => normalizeAnswer(candidate) === input);
}

/**
 * 逐槽独立校验；answers 与 slots 按下标一一对应（顺序即页面上 reader → author 的显示顺序）。
 * 只有每个槽都匹配时 ok 才为 true；没有槽位时不会通过。
 * 多余的 answers 会被忽略，results 的长度始终等于 slots 的长度。
 *
 * @param {Array<{ acceptedAnswers?: unknown }>} slots
 * @param {unknown[]} answers
 * @returns {{ ok: boolean, results: boolean[] }}
 */
export function evaluateAnswer(slots, answers) {
  const slotList = Array.isArray(slots) ? slots : [];
  const answerList = Array.isArray(answers) ? answers : [];
  const results = slotList.map((slot, index) => slotMatches(answerList[index], slot));
  return { ok: results.length > 0 && results.every(Boolean), results };
}
