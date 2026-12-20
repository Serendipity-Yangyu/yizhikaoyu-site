// 日期解析 / 区间展开 / 显示值：纯单元测试，全部使用合成日期。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDateInterval,
  daysInMonth,
  formatDateDisplay,
  isLeapYear,
  parseStructuredDate,
} from '../scripts/lib/dates.mjs';

test('parseStructuredDate：年精度按整年展开，但保留原值与年精度', () => {
  const result = parseStructuredDate('2026');
  assert.equal(result.ok, true);
  assert.equal(result.value, '2026');
  assert.equal(result.precision, 'year');
  assert.deepEqual(result.start, { year: 2026, month: 1, day: 1 });
  assert.deepEqual(result.end, { year: 2026, month: 12, day: 31 });
  assert.equal(result.startYear, 2026);
  assert.equal(result.endDay - result.startDay, 364); // 2026 是平年：365 天
});

test('parseStructuredDate：月精度按当月首末日展开，闰年二月为 29 天', () => {
  const feb2024 = parseStructuredDate('2024-02');
  assert.equal(feb2024.ok, true);
  assert.equal(feb2024.precision, 'month');
  assert.deepEqual(feb2024.start, { year: 2024, month: 2, day: 1 });
  assert.deepEqual(feb2024.end, { year: 2024, month: 2, day: 29 });
  assert.equal(feb2024.endDay - feb2024.startDay, 28);

  const feb2026 = parseStructuredDate('2026-02');
  assert.deepEqual(feb2026.end, { year: 2026, month: 2, day: 28 });
  assert.equal(feb2026.endDay - feb2026.startDay, 27);

  const nov = parseStructuredDate('2026-11');
  assert.deepEqual(nov.start, { year: 2026, month: 11, day: 1 });
  assert.deepEqual(nov.end, { year: 2026, month: 11, day: 30 });
  assert.equal(nov.value, '2026-11');
});

test('parseStructuredDate：日精度区间只有当天；闰年与跨月天数计算正确', () => {
  const day = parseStructuredDate('2026-11-05');
  assert.equal(day.ok, true);
  assert.equal(day.precision, 'day');
  assert.equal(day.startDay, day.endDay);
  assert.deepEqual(day.start, { year: 2026, month: 11, day: 5 });
  assert.deepEqual(day.end, { year: 2026, month: 11, day: 5 });
  assert.equal(day.startYear, 2026);

  assert.equal(parseStructuredDate('2026-03-01').startDay - parseStructuredDate('2026-02-28').startDay, 1);
  assert.equal(parseStructuredDate('2024-03-01').startDay - parseStructuredDate('2024-02-28').startDay, 2);
  assert.equal(parseStructuredDate('2025-01-01').startDay - parseStructuredDate('2024-12-31').startDay, 1);
});

test('parseStructuredDate：合法日历日期（含世纪闰年规则）', () => {
  for (const value of ['2024-02-29', '2000-02-29', '2026-01-31', '2026-12-31', '2026-04-30', '1999', '0001-01-01']) {
    assert.equal(parseStructuredDate(value).ok, true, `${value} 应该合法`);
  }
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2026), false);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2026, 4), 30);
  assert.equal(daysInMonth(2026, 12), 31);
});

test('parseStructuredDate：拒绝格式错误、非法日历日期与非字符串', () => {
  const invalid = [
    '2026-13',
    '2026-00',
    '2026-01-32',
    '2026-01-00',
    '2026-02-29', // 2026 平年
    '2026-02-30',
    '2026-04-31',
    '1900-02-29', // 1900 不是闰年
    '2026-1', // 月份未补零
    '2026-01-1', // 日未补零
    '26',
    '2026/01',
    '2026-01-01T00:00:00Z',
    ' 2026',
    '2026 ',
    '2026-01-01\n',
    '',
    null,
    undefined,
    2026,
    true,
    ['2026'],
    new Date('2026-01-01T00:00:00Z'),
  ];
  for (const value of invalid) {
    const result = parseStructuredDate(value);
    assert.equal(result.ok, false, `${String(value)} 应被拒绝`);
    assert.equal(typeof result.reason, 'string');
    assert.ok(result.reason.length > 0);
  }
});

test('buildDateInterval：单日期保留原精度；没有日期的章节返回 null 区间', () => {
  assert.deepEqual(buildDateInterval(undefined, undefined), { ok: true, interval: null });

  const month = buildDateInterval('2026-11', undefined);
  assert.equal(month.ok, true);
  assert.equal(month.interval.date, '2026-11');
  assert.equal(month.interval.dateEnd, null);
  assert.equal(month.interval.precision, 'month');
  assert.equal(month.interval.startDay, parseStructuredDate('2026-11').startDay);
  assert.equal(month.interval.endDay, parseStructuredDate('2026-11').endDay);
  assert.equal(month.interval.startYear, 2026);
});

test('buildDateInterval：同精度范围取「首日区间起点 → 末日区间终点」', () => {
  const year = buildDateInterval('2024', '2026');
  assert.equal(year.ok, true);
  assert.equal(year.interval.startDay, parseStructuredDate('2024').startDay);
  assert.equal(year.interval.endDay, parseStructuredDate('2026').endDay);
  assert.equal(year.interval.dateEnd, '2026');

  const month = buildDateInterval('2026-11', '2027-01');
  assert.equal(month.ok, true);
  assert.equal(month.interval.startDay, parseStructuredDate('2026-11-01').startDay);
  assert.equal(month.interval.endDay, parseStructuredDate('2027-01-31').endDay);

  const day = buildDateInterval('2026-11-05', '2026-11-11');
  assert.equal(day.ok, true);
  assert.equal(day.interval.startDay, parseStructuredDate('2026-11-05').startDay);
  assert.equal(day.interval.endDay, parseStructuredDate('2026-11-11').startDay);

  // 结束不早于开始：两端相等是允许的
  for (const [start, end] of [
    ['2026', '2026'],
    ['2026-11', '2026-11'],
    ['2026-11-05', '2026-11-05'],
  ]) {
    assert.equal(buildDateInterval(start, end).ok, true, `${start}..${end} 应允许`);
  }
});

test('buildDateInterval：只有 dateEnd、精度不同、反向区间都会报错并指出字段', () => {
  const onlyEnd = buildDateInterval(undefined, '2026-11');
  assert.equal(onlyEnd.ok, false);
  assert.deepEqual(onlyEnd.errors.map((error) => error.field), ['dateEnd']);
  assert.match(onlyEnd.errors[0].message, /必须与 date 一起使用/);

  for (const [start, end] of [
    ['2026', '2026-12'],
    ['2026-11', '2026-11-30'],
    ['2026-11-05', '2026-11'],
  ]) {
    const mismatch = buildDateInterval(start, end);
    assert.equal(mismatch.ok, false, `${start}..${end} 精度不同应被拒绝`);
    assert.ok(mismatch.errors.some((error) => error.field === 'dateEnd' && /精度/.test(error.message)));
  }

  for (const [start, end] of [
    ['2026', '2025'],
    ['2026-05', '2026-03'],
    ['2026-11-10', '2026-11-05'],
    ['2024-02-29', '2024-02-28'],
  ]) {
    const reversed = buildDateInterval(start, end);
    assert.equal(reversed.ok, false, `${start}..${end} 反向应被拒绝`);
    assert.ok(reversed.errors.some((error) => error.field === 'dateEnd' && /早于/.test(error.message)));
  }
});

test('buildDateInterval：非法 date / dateEnd 给出对应字段的错误', () => {
  const badStart = buildDateInterval('2026-02-30', undefined);
  assert.equal(badStart.ok, false);
  assert.deepEqual(badStart.errors.map((error) => error.field), ['date']);
  assert.match(badStart.errors[0].message, /不是合法日历日期/);

  const badBoth = buildDateInterval('2026-13', '2026-02-30');
  assert.equal(badBoth.ok, false);
  assert.deepEqual(badBoth.errors.map((error) => error.field).sort(), ['date', 'dateEnd']);

  const numericYear = buildDateInterval(2026, undefined);
  assert.equal(numericYear.ok, false);
  assert.equal(numericYear.errors[0].field, 'date');
  assert.match(numericYear.errors[0].message, /必须是字符串/);
});

test('formatDateDisplay：只显示原始字符串与原精度，绝不显示展开边界', () => {
  assert.equal(formatDateDisplay('2026', null), '2026');
  assert.equal(formatDateDisplay('2026-11', null), '2026-11');
  assert.equal(formatDateDisplay('2026-11-05', null), '2026-11-05');
  assert.equal(formatDateDisplay('2026-11', '2027-01'), '2026-11 – 2027-01');
  assert.equal(formatDateDisplay('2026', '2026'), '2026 – 2026');
  assert.equal(formatDateDisplay('2026-11-05', '2026-11-11'), '2026-11-05 – 2026-11-11');
  assert.equal(formatDateDisplay(null, null), null);
  assert.equal(formatDateDisplay(undefined, '2026'), null);

  const monthRange = formatDateDisplay('2026-11', '2027-01');
  assert.equal(monthRange.includes('01'), true); // 末段 01 是输入的月份
  assert.equal(monthRange.includes('2026-11-01'), false);
  assert.equal(monthRange.includes('2027-01-31'), false);
});

test('区间比较使用 UTC 日历序号，不随机器本地时区变化', () => {
  // 固定已知天数：1970-01-01 为 0；2024-02-29 与前后日相差 1。
  assert.equal(parseStructuredDate('1970-01-01').startDay, 0);
  assert.equal(parseStructuredDate('1970-01-02').startDay, 1);
  assert.equal(parseStructuredDate('1969-12-31').startDay, -1);
  assert.equal(parseStructuredDate('2024-02-29').startDay - parseStructuredDate('2024-02-28').startDay, 1);
  assert.equal(parseStructuredDate('2024-03-01').startDay - parseStructuredDate('2024-02-29').startDay, 1);
  assert.equal(parseStructuredDate('2025').startDay - parseStructuredDate('2024').startDay, 366);
});
