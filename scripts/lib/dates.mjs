// 日期解析与区间展开（纯函数，无 I/O）。
//
// 约定（spec.md 4.2 / 5.2，docs/build-contract.md）：
// - date 只接受 YYYY、YYYY-MM、YYYY-MM-DD；范围用 date + 同精度的 dateEnd。
// - 展开成 UTC 日历序号区间只用于排序/比较，绝不作为显示值。
// - 显示值保留输入的原始字符串与原始精度。

const DATE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export const DATE_FORMAT_HINT = '必须是 YYYY、YYYY-MM 或 YYYY-MM-DD（月份/日期补零，年份四位数字）';

export function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * 公历日期 → 自 1970-01-01 起的天数（可为负）。Howard Hinnant 的 days_from_civil 算法，
 * 不经过本地时区、也不受 Date.UTC 对 0–99 年的特殊处理影响。
 */
function daysFromCivil(year, month, day) {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400; // [0, 399]
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * 解析单个结构化日期字符串。
 *
 * @param {unknown} value
 * @returns {{ok: true, value: string, precision: 'year'|'month'|'day', start: {year:number,month:number,day:number}, end: {year:number,month:number,day:number}, startDay: number, endDay: number, startYear: number} | {ok: false, reason: string}}
 */
export function parseStructuredDate(value) {
  if (typeof value !== 'string') {
    return { ok: false, reason: `date 必须是字符串：${DATE_FORMAT_HINT}；时间请加引号，避免被 YAML 当作其他类型` };
  }
  const match = DATE_RE.exec(value);
  if (!match) {
    return { ok: false, reason: `「${value}」格式无效：${DATE_FORMAT_HINT}` };
  }
  const year = Number(match[1]);
  const monthText = match[2];
  const dayText = match[3];
  let month = null;
  let day = null;

  if (monthText !== undefined) {
    month = Number(monthText);
    if (month < 1 || month > 12) {
      return { ok: false, reason: `「${value}」的月份 ${monthText} 不存在，月份只能是 01–12` };
    }
  }
  if (dayText !== undefined) {
    day = Number(dayText);
    if (day < 1) return { ok: false, reason: `「${value}」的日期无效，日只能是 01–31` };
    const max = daysInMonth(year, month);
    if (day > max) {
      return { ok: false, reason: `「${value}」不是合法日历日期：${year} 年 ${month} 月只有 ${max} 天` };
    }
  }

  /** @type {'year'|'month'|'day'} */
  let precision;
  let start;
  let end;
  if (day !== null) {
    precision = 'day';
    start = { year, month, day };
    end = { year, month, day };
  } else if (month !== null) {
    precision = 'month';
    start = { year, month, day: 1 };
    end = { year, month, day: daysInMonth(year, month) };
  } else {
    precision = 'year';
    start = { year, month: 1, day: 1 };
    end = { year, month: 12, day: 31 };
  }

  return {
    ok: true,
    value,
    precision,
    start,
    end,
    startDay: daysFromCivil(start.year, start.month, start.day),
    endDay: daysFromCivil(end.year, end.month, end.day),
    startYear: year,
  };
}

/**
 * 校验 date / dateEnd 这一对字段并给出排序用区间。
 * 两端都未提供时返回 ok:true 且 interval 为 null（章节允许没有日期）。
 *
 * @param {unknown} date 原始 date 字段（未提供传 undefined）
 * @param {unknown} dateEnd 原始 dateEnd 字段（未提供传 undefined）
 * @returns {{ok: true, interval: null | {date: string, dateEnd: string|null, precision: 'year'|'month'|'day', startDay: number, endDay: number, startYear: number}}} | {ok: false, errors: Array<{field: string, message: string}>}
 */
export function buildDateInterval(date, dateEnd) {
  const hasDate = date !== undefined;
  const hasEnd = dateEnd !== undefined;
  if (!hasDate && !hasEnd) return { ok: true, interval: null };

  const errors = [];
  if (!hasDate && hasEnd) {
    errors.push({ field: 'dateEnd', message: 'dateEnd 必须与 date 一起使用；只有 dateEnd 无法确定开始时间' });
    return { ok: false, errors };
  }

  const start = parseStructuredDate(date);
  if (!start.ok) {
    errors.push({ field: 'date', message: start.reason });
  }

  let end = null;
  if (hasEnd) {
    end = parseStructuredDate(dateEnd);
    if (!end.ok) errors.push({ field: 'dateEnd', message: end.reason });
  }

  if (start.ok && hasEnd && end && end.ok) {
    if (end.precision !== start.precision) {
      errors.push({
        field: 'dateEnd',
        message: `dateEnd「${end.value}」与 date「${start.value}」精度不同；两端必须同为 YYYY、YYYY-MM 或 YYYY-MM-DD`,
      });
    } else if (end.endDay < start.startDay) {
      errors.push({
        field: 'dateEnd',
        message: `dateEnd「${end.value}」早于 date「${start.value}」；结束不得早于开始`,
      });
    }
  }

  if (errors.length > 0 || !start.ok) return { ok: false, errors };

  return {
    ok: true,
    interval: {
      date: start.value,
      dateEnd: end && end.ok ? end.value : null,
      precision: start.precision,
      startDay: start.startDay,
      endDay: end && end.ok ? end.endDay : start.endDay,
      startYear: start.startYear,
    },
  };
}

/**
 * 界面显示用日期：只看原始 date/dateEnd 字符串，保留原精度。
 * 例：'2031-06' → '2031-06'；date='2031-06', dateEnd='2031-12' → '2031-06 – 2031-12'。
 * date 为空时返回 null（dateLabel 由调用方单独处理）。
 */
export function formatDateDisplay(date, dateEnd) {
  if (typeof date !== 'string' || date.length === 0) return null;
  return typeof dateEnd === 'string' && dateEnd.length > 0 ? `${date} – ${dateEnd}` : date;
}
