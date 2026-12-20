// src/client/question-match.js 的纯函数约定：仅 trim + Unicode NFC，槽位独立，全对才通过。

import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAnswer, normalizeAnswer, slotMatches } from '../src/client/question-match.js';

const readerSlot = { id: 'reader', label: '合成槽位：读者', acceptedAnswers: ['fixture-reader-alias', 'fixture-reader-alt'] };
const authorSlot = { id: 'author', label: '合成槽位：作者', acceptedAnswers: ['fixture-author-alias'] };

test('normalizeAnswer：只做 String(value ?? "")、trim 与 Unicode NFC', () => {
  assert.equal(normalizeAnswer('  abc  '), 'abc');
  assert.equal(normalizeAnswer('\t\n abc \r\n'), 'abc');
  assert.equal(normalizeAnswer(''), '');
  assert.equal(normalizeAnswer('   '), '');
  assert.equal(normalizeAnswer(null), '');
  assert.equal(normalizeAnswer(undefined), '');
  assert.equal(normalizeAnswer(0), '0');
  assert.equal(normalizeAnswer(false), 'false');

  // NFC：组合字符 e + U+0301 → é（单码点）
  assert.equal(normalizeAnswer('e\u0301'), '\u00e9');
  assert.equal(normalizeAnswer('  e\u0301  '), '\u00e9');
  // 已经组合的 é 保持不变
  assert.equal(normalizeAnswer('\u00e9'), '\u00e9');
  // 只做 NFC，不做 NFKC：全角/连字/带圈字符保持原样
  assert.equal(normalizeAnswer('ＡＢＣ'), 'ＡＢＣ');
  assert.equal(normalizeAnswer('ﬁ'), 'ﬁ');
  assert.equal(normalizeAnswer('①'), '①');
  assert.equal(normalizeAnswer('e\u0301'), normalizeAnswer('\u00e9'));
});

test('normalizeAnswer：不做大小写、简繁、去后缀或其他语义归一化', () => {
  assert.notEqual(normalizeAnswer('North'), normalizeAnswer('north'));
  assert.equal(normalizeAnswer('North'), 'North'); // 大小写保留
  assert.notEqual(normalizeAnswer('記憶'), normalizeAnswer('记忆'));
  assert.equal(normalizeAnswer('記憶'), '記憶'); // 繁体不转换
  assert.notEqual(normalizeAnswer('甲答'), normalizeAnswer('甲答案'));
  assert.equal(normalizeAnswer('甲答案。'), '甲答案。'); // 标点/后缀不处理
  assert.notEqual(normalizeAnswer('甲答案！'), normalizeAnswer('甲答案'));
  assert.notEqual(normalizeAnswer('甲 答案'), normalizeAnswer('甲答案')); // 只 trim 首尾，不动内部空白
  assert.equal(normalizeAnswer(' 甲 答案 '), '甲 答案');
});

test('slotMatches：任一 acceptedAnswers 候选项经同样的 normalizeAnswer 后严格相等即匹配', () => {
  assert.equal(slotMatches('fixture-reader-alias', readerSlot), true);
  assert.equal(slotMatches('  fixture-reader-alias  ', readerSlot), true);
  assert.equal(slotMatches('fixture-reader-alt', readerSlot), true);
  // NFC 候选：'Cafe\u0301' 与 'Caf\u00e9' 相等
  const nfcSlot = { acceptedAnswers: ['Caf\u00e9'] };
  assert.equal(slotMatches('  Cafe\u0301 ', nfcSlot), true);
  // 大小写不同不匹配
  assert.equal(slotMatches('FIXTURE-READER-ALIAS', readerSlot), false);
  // 只匹配本槽的别名
  assert.equal(slotMatches('fixture-author-alias', readerSlot), false);
  assert.equal(slotMatches('fixture-reader-alias', authorSlot), false);
  // 空输入不会匹配任何非空别名
  assert.equal(slotMatches('', readerSlot), false);
  assert.equal(slotMatches(undefined, readerSlot), false);
  assert.equal(slotMatches('   ', readerSlot), false);
  // 缺少或异常 acceptedAnswers 时安全地返回 false
  assert.equal(slotMatches('x', {}), false);
  assert.equal(slotMatches('x', null), false);
  assert.equal(slotMatches('x', { acceptedAnswers: 'x' }), false);
});

test('slotMatches：候选与输入都只做 trim + NFC，不做其他归一化', () => {
  const slot = { acceptedAnswers: [' 甲答案 ', '記憶'] };
  assert.equal(slotMatches('甲答案', slot), true);
  assert.equal(slotMatches(' 記憶 ', slot), true);
  assert.equal(slotMatches('记忆', slot), false); // 不转简繁
  assert.equal(slotMatches('甲答', slot), false); // 不去后缀
  assert.equal(slotMatches('甲答案！', slot), false);
  const fullWidth = { acceptedAnswers: ['ＡＢＣ'] };
  assert.equal(slotMatches('ＡＢＣ', fullWidth), true);
  assert.equal(slotMatches('ABC', fullWidth), false); // 不转全半角
});

test('evaluateAnswer：两个槽位彼此独立，全对才 ok', () => {
  const slots = [readerSlot, authorSlot];

  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias', 'fixture-author-alias']), {
    ok: true,
    results: [true, true],
  });
  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alt', '  fixture-author-alias ']), {
    ok: true,
    results: [true, true],
  });

  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias', 'wrong']), { ok: false, results: [true, false] });
  assert.deepEqual(evaluateAnswer(slots, ['wrong', 'fixture-author-alias']), { ok: false, results: [false, true] });
  assert.deepEqual(evaluateAnswer(slots, ['wrong', 'also-wrong']), { ok: false, results: [false, false] });
});

test('evaluateAnswer：答案按槽位顺序一一对应，不能交换；同一输入只在本槽校验', () => {
  const slots = [readerSlot, authorSlot];
  // 把作者答案填到读者槽、读者答案填到作者槽 → 两槽都错
  assert.deepEqual(evaluateAnswer(slots, ['fixture-author-alias', 'fixture-reader-alias']), {
    ok: false,
    results: [false, false],
  });
  // 两槽都填读者答案 → 读者槽对、作者槽错
  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias', 'fixture-reader-alias']), {
    ok: false,
    results: [true, false],
  });
});

test('evaluateAnswer：空槽位、缺少答案、非数组输入都不会通过；多余答案被忽略', () => {
  assert.deepEqual(evaluateAnswer([], []), { ok: false, results: [] });
  assert.deepEqual(evaluateAnswer(null, null), { ok: false, results: [] });
  const slots = [readerSlot, authorSlot];
  assert.deepEqual(evaluateAnswer(slots, []), { ok: false, results: [false, false] });
  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias']), { ok: false, results: [true, false] });
  assert.deepEqual(evaluateAnswer(slots, 'not-an-array'), { ok: false, results: [false, false] });
  // 多余答案忽略，results 长度始终等于 slots 长度
  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias', 'fixture-author-alias', 'extra']), {
    ok: true,
    results: [true, true],
  });
  assert.deepEqual(evaluateAnswer(slots, ['fixture-reader-alias', 'fixture-author-alias', 'extra']).results.length, 2);
});

test('evaluateAnswer：返回新数组与普通对象，不修改传入的 slots / answers', () => {
  const slots = [readerSlot, authorSlot];
  const answers = [' fixture-reader-alias ', ' fixture-author-alias '];
  const snapshot = JSON.stringify({ slots, answers });
  const result = evaluateAnswer(slots, answers);
  assert.notEqual(result.results, answers);
  assert.equal(JSON.stringify({ slots, answers }), snapshot);
});
