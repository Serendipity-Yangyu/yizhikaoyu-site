// 时间线分簇与排序（纯函数，无 I/O）。
// 输入项只需带：slug、file、startDay、endDay、order（整数或 null）、orderInvalid（可选）。
// 返回的 clusters/undated 里仍是这些输入项对象本身，由调用方映射成视图模型。

import { issue } from './errors.mjs';

function compareSlug(a, b) {
  if (a.slug < b.slug) return -1;
  if (a.slug > b.slug) return 1;
  return 0;
}

function orderForSort(item) {
  return Number.isInteger(item.order) ? item.order : Number.MAX_SAFE_INTEGER;
}

/**
 * 校验一组条目（多条目重叠簇或「时间待补」组）的 order：
 * 每项必须提供唯一整数；错误会带上条目文件与字段 order。
 */
function checkOrderGroup(items, errors, context) {
  for (const item of items) {
    if (!Number.isInteger(item.order) && !item.orderInvalid) {
      errors.push(issue(item.file, 'order', `${context}中的每个时间线条目都必须提供整数 order（当前缺失或为 null）`));
    }
  }
  /** @type {Map<number, Array<{file:string, slug:string}>>} */
  const byOrder = new Map();
  for (const item of items) {
    if (!Number.isInteger(item.order)) continue;
    const list = byOrder.get(item.order) ?? [];
    list.push(item);
    byOrder.set(item.order, list);
  }
  for (const [order, list] of byOrder) {
    if (list.length > 1) {
      errors.push(
        issue(
          list[0].file,
          'order',
          `order 重复（值为 ${order}）：${list.map((i) => i.file).join('、')}；${context}中的 order 必须互不重复，请为每一项分配唯一整数`,
        ),
      );
    }
  }
}

/**
 * @param {Array<{slug:string,file:string,startDay:number,endDay:number,order:number|null,orderInvalid?:boolean}>} datedItems 已成功解析出结构化区间的条目
 * @param {Array<{slug:string,file:string,order:number|null,orderInvalid?:boolean}>} undatedItems 只有 dateLabel 的条目
 * @returns {{datedClusters: Array<{entries: any[]}>, undated: any[], errors: Array<{file:string|null,field:string|null,message:string}>}}
 */
export function arrangeTimeline(datedItems, undatedItems) {
  const errors = [];

  // 1) 按区间起点升序；起点相同用 slug 作确定性次序（仅用于扫描，不用于多条目簇的最终顺序）。
  const sorted = [...datedItems].sort((a, b) => a.startDay - b.startDay || compareSlug(a, b));

  // 2) 线性扫描求相交区间的传递闭包：下一项起点 <= 当前簇最大终点则并入同一簇。
  /** @type {Array<{items: any[], maxEnd: number}>} */
  const rawClusters = [];
  let current = null;
  for (const item of sorted) {
    if (current && item.startDay <= current.maxEnd) {
      current.items.push(item);
      if (item.endDay > current.maxEnd) current.maxEnd = item.endDay;
    } else {
      current = { items: [item], maxEnd: item.endDay };
      rawClusters.push(current);
    }
  }

  // 3) 簇顺序 = 簇最早区间起点（即扫描得到的顺序，因为各簇首项起点递增）。
  const datedClusters = rawClusters.map(({ items }) => {
    if (items.length === 1) {
      // 单条目簇无需 order，也不看 order 排序。
      return { entries: [items[0]] };
    }
    checkOrderGroup(items, errors, '多条目重叠簇');
    // 多条目簇内完全按唯一整数 order 升序；不再按起点或 slug 二次排序（重复时仅为输出稳定退化到 slug）。
    const ordered = [...items].sort((a, b) => orderForSort(a) - orderForSort(b) || compareSlug(a, b));
    return { entries: ordered };
  });

  // 4) 只有 dateLabel 的条目独立进入「时间待补」组，只按唯一整数 order 升序。
  const undated = [...undatedItems];
  checkOrderGroup(undated, errors, '「时间待补」组');
  undated.sort((a, b) => orderForSort(a) - orderForSort(b) || compareSlug(a, b));

  return { datedClusters, undated, errors };
}
