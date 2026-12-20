// 时间线分簇与 order 排序规则：纯单元测试，全部使用合成条目。

import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeTimeline } from '../scripts/lib/timeline.mjs';
import { parseStructuredDate } from '../scripts/lib/dates.mjs';

/** 构造带区间的条目：start 与可选的 end 用同一精度，避免无意中制造精度不一致。 */
function dated(slug, start, end = start, order = null, extra = {}) {
  const startDate = parseStructuredDate(start);
  const endDate = parseStructuredDate(end);
  assert.ok(startDate.ok, `合成夹具 start=${start} 应合法`);
  assert.ok(endDate.ok, `合成夹具 end=${end} 应合法`);
  return {
    slug,
    file: `content/timeline/${slug}.md`,
    startDay: startDate.startDay,
    endDay: endDate.endDay,
    order,
    orderInvalid: false,
    ...extra,
  };
}

function undated(slug, order, extra = {}) {
  return { slug, file: `content/timeline/${slug}.md`, order, orderInvalid: false, ...extra };
}

const clusterSlugs = (result) => result.datedClusters.map((cluster) => cluster.entries.map((entry) => entry.slug));
const flatDated = (result) => result.datedClusters.flatMap((cluster) => cluster.entries.map((entry) => entry.slug));
const orderMessages = (result) => result.errors.filter((error) => error.field === 'order');

test('返回结构严格为 { datedClusters: [{entries}], undated, errors }', () => {
  const result = arrangeTimeline([dated('solo', '2026')], [undated('late', 3)]);
  assert.deepEqual(Object.keys(result).sort(), ['datedClusters', 'errors', 'undated']);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(Object.keys(result.datedClusters[0]), ['entries']);
  assert.deepEqual(Object.keys(result.undated[0]).sort(), ['file', 'order', 'orderInvalid', 'slug']);
});

test('不相交的簇按簇内最早区间起点从早到晚排序（与输入顺序无关）', () => {
  const items = [
    dated('c-march', '2026-03'),
    dated('a-year', '2025'),
    dated('b-feb', '2026-02-15'),
    dated('d-april', '2026-04', '2026-05'),
  ];
  const result = arrangeTimeline(items, []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(clusterSlugs(result), [['a-year'], ['b-feb'], ['c-march'], ['d-april']]);
  // 每个都是单条目簇：无需 order
  assert.equal(result.datedClusters.every((cluster) => cluster.entries.length === 1), true);

  // 打乱输入顺序，结果不变
  const shuffled = arrangeTimeline([...items].reverse(), []);
  assert.deepEqual(clusterSlugs(shuffled), [['a-year'], ['b-feb'], ['c-march'], ['d-april']]);
});

test('整年/整月/单日区间的相交与不相交边界（端点相接算相交）', () => {
  // 2025 整年区间到 2025-12-31；2026-01 从 2026-01-01 开始 → 不相交
  const disjoint = arrangeTimeline([dated('year-2025', '2025'), dated('jan-2026', '2026-01')], []);
  assert.deepEqual(clusterSlugs(disjoint), [['year-2025'], ['jan-2026']]);
  assert.deepEqual(disjoint.errors, []);

  // 2025-12 与 2025 相交（在 12 月重叠），且都包含 2025-12-31
  const overlapping = arrangeTimeline(
    [dated('year-2025', '2025', '2025', 2), dated('dec-2025', '2025-12', '2025-12', 1)],
    [],
  );
  assert.deepEqual(overlapping.errors, []);
  assert.deepEqual(clusterSlugs(overlapping), [['dec-2025', 'year-2025']]);

  // 单日 2026-01-31 落在 2026-01 区间内 → 同一簇
  const dayInsideMonth = arrangeTimeline(
    [dated('month', '2026-01', '2026-01', 2), dated('day', '2026-01-31', '2026-01-31', 1)],
    [],
  );
  assert.deepEqual(dayInsideMonth.errors, []);
  assert.deepEqual(clusterSlugs(dayInsideMonth), [['day', 'month']]);
});

test('传递重叠：A↔B、B↔C 但 A↛C，三者仍属于同一簇，簇内只按唯一 order', () => {
  const a = dated('a', '2024-01-01', '2024-01-01', 30);
  const b = dated('b', '2024-01-01', '2024-03-31', 10);
  const c = dated('c', '2024-03-15', '2024-03-20', 20);
  // 确认夹具本身：A 与 C 不相交，但都分别与 B 相交
  assert.ok(a.endDay < c.startDay);
  assert.ok(a.startDay <= b.endDay && b.startDay <= a.endDay);
  assert.ok(c.startDay <= b.endDay && b.startDay <= c.endDay);

  for (const input of [
    [a, b, c],
    [c, b, a],
    [b, c, a],
  ]) {
    const result = arrangeTimeline(input, []);
    assert.deepEqual(result.errors, []);
    assert.equal(result.datedClusters.length, 1);
    // order 10 → 20 → 30，而不是起点顺序 A→B→C
    assert.deepEqual(clusterSlugs(result), [['b', 'c', 'a']]);
  }
});

test('多条目簇内只按 order 升序：与起点、slug、是否会被传递闭包并入无关', () => {
  // 所有区间两两相交；起点顺序是 x → y → z，slug 字母顺序也是 x,y,z，但 order 完全相反。
  const x = dated('x', '2024-01-01', '2024-02-29', 2);
  const y = dated('y', '2024-02-10', '2024-02-20', 0);
  const z = dated('z', '2024-02-15', '2024-03-10', 1);
  const result = arrangeTimeline([x, y, z], []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.datedClusters.length, 1);
  assert.deepEqual(clusterSlugs(result), [['y', 'z', 'x']]);

  // 负整数与 0 也属于整数 order
  const negatives = arrangeTimeline(
    [dated('p', '2024-05', '2024-05', 2), dated('q', '2024-05', '2024-05', -5), dated('r', '2024-05', '2024-05', 0)],
    [],
  );
  assert.deepEqual(negatives.errors, []);
  assert.deepEqual(clusterSlugs(negatives), [['q', 'r', 'p']]);
});

test('多个互不相交的多条目簇：各自校验 order、各自排序；不同簇可使用相同的 order 数值', () => {
  const items = [
    // 较早的簇（2024-01）：order 5、1
    dated('a1', '2024-01-01', '2024-01-31', 5),
    dated('a2', '2024-01-10', '2024-02-10', 1),
    // 较晚的簇（2025-06）：order 2、0、1；与前一簇复用 1 不算重复
    dated('b1', '2025-06-01', '2025-06-30', 2),
    dated('b2', '2025-06-10', '2025-06-20', 0),
    dated('b3', '2025-06-15', '2025-07-01', 1),
  ];
  const result = arrangeTimeline(items, []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(clusterSlugs(result), [
    ['a2', 'a1'],
    ['b2', 'b3', 'b1'],
  ]);
});

test('单条目簇无需 order；如果写了整数 order 也不会改变它唯一的顺序', () => {
  const result = arrangeTimeline(
    [dated('solo-none', '2024', '2024', null), dated('solo-ordered', '2025', '2025', -99)],
    [],
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(clusterSlugs(result), [['solo-none'], ['solo-ordered']]);
});

test('多条目簇缺失 order：报错并包含缺失条目的文件与 order 字段', () => {
  const result = arrangeTimeline(
    [dated('has-order', '2024-01', '2024-03', 1), dated('missing-order', '2024-02', '2024-04', null)],
    [],
  );
  const messages = orderMessages(result);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].file, 'content/timeline/missing-order.md');
  assert.equal(messages[0].field, 'order');
  assert.match(messages[0].message, /多条目重叠簇/);
  assert.match(messages[0].message, /必须提供整数 order/);
  // 结果仍返回（确定性），但 errors 非空会让构建失败；缺失项退到末尾
  assert.deepEqual(clusterSlugs(result), [['has-order', 'missing-order']]);
});

test('多条目簇 order 重复：报错并列出所有重复条目的文件与 order 字段', () => {
  const result = arrangeTimeline(
    [
      dated('one-a', '2024-01', '2024-03', 1),
      dated('two', '2024-02', '2024-04', 2),
      dated('one-b', '2024-03', '2024-05', 1),
    ],
    [],
  );
  const messages = orderMessages(result);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].field, 'order');
  assert.match(messages[0].message, /order 重复（值为 1）/);
  assert.match(messages[0].message, /content\/timeline\/one-a\.md/);
  assert.match(messages[0].message, /content\/timeline\/one-b\.md/);
  assert.doesNotMatch(messages[0].message, /content\/timeline\/two\.md/);

  // 两对重复各报一条
  const twoPairs = arrangeTimeline(
    [
      dated('p1', '2024-01', '2024-02', 7),
      dated('p2', '2024-01', '2024-02', 8),
      dated('p3', '2024-01', '2024-02', 7),
      dated('p4', '2024-01', '2024-02', 8),
    ],
    [],
  );
  assert.equal(orderMessages(twoPairs).length, 2);
});

test('缺失与重复同时存在时全部报告；类型错误已由上层标记的条目不重复报“缺失”', () => {
  // orderInvalid=true 表示 loader 已经报过“必须是整数”，这里不再重复报缺失；
  // 该条目作为缺失处理，会让其余条目仍被视为多条目簇。
  const mixed = arrangeTimeline(
    [
      dated('dup-1', '2024-01', '2024-03', 1),
      dated('dup-2', '2024-02', '2024-04', 1),
      dated('bad-type', '2024-03', '2024-05', null, { orderInvalid: true }),
      dated('no-order', '2024-04', '2024-06', null),
    ],
    [],
  );
  const messages = orderMessages(mixed);
  assert.equal(messages.filter((m) => /重复/.test(m.message)).length, 1);
  assert.equal(messages.filter((m) => /必须提供整数 order/.test(m.message)).length, 1);
  assert.equal(messages.some((m) => /bad-type/.test(m.message)), false);
  assert.equal(messages.some((m) => m.file === 'content/timeline/no-order.md' && /必须提供/.test(m.message)), true);

  // 未经 loader 标记的非整数（如 1.5）在这里也会被当作无效 order 报错
  const floatOrder = arrangeTimeline(
    [dated('int-ok', '2024-01', '2024-02', 1), dated('float', '2024-01', '2024-02', 1.5)],
    [],
  );
  assert.equal(orderMessages(floatOrder).length, 1);
  assert.equal(orderMessages(floatOrder)[0].file, 'content/timeline/float.md');
  assert.equal(orderMessages(floatOrder)[0].field, 'order');
});

test('dateLabel 条目独立进入 undated：只按唯一整数 order 升序，不混入已知日期序列', () => {
  const datedItems = [dated('known-late', '2030', '2030', null), dated('known-early', '2020', '2020', null)];
  const undatedItems = [
    undated('label-order-2', 2),
    undated('label-order-neg', -1, { dateLabel: '合成标签（显式给出也不影响）' }),
    undated('label-order-0', 0),
  ];
  for (const input of [undatedItems, [...undatedItems].reverse()]) {
    const result = arrangeTimeline(datedItems, input);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(clusterSlugs(result), [['known-early'], ['known-late']]);
    assert.deepEqual(result.undated.map((entry) => entry.slug), ['label-order-neg', 'label-order-0', 'label-order-2']);
  }
});

test('「时间待补」组缺失或重复 order：报错并指出文件与字段', () => {
  const missing = arrangeTimeline([], [undated('label-a', 1), undated('label-missing', null)]);
  assert.equal(missing.errors.length, 1);
  assert.equal(missing.errors[0].file, 'content/timeline/label-missing.md');
  assert.equal(missing.errors[0].field, 'order');
  assert.match(missing.errors[0].message, /时间待补/);
  assert.match(missing.errors[0].message, /必须提供整数 order/);

  const duplicate = arrangeTimeline([], [undated('label-x', 4), undated('label-y', 4), undated('label-z', 2)]);
  assert.equal(duplicate.errors.length, 1);
  assert.equal(duplicate.errors[0].field, 'order');
  assert.match(duplicate.errors[0].message, /order 重复（值为 4）/);
  assert.match(duplicate.errors[0].message, /label-x\.md/);
  assert.match(duplicate.errors[0].message, /label-y\.md/);
});

test('日期簇与 undated 互不影响：簇的 order 校验不会把 dateLabel 条目算进多条目簇', () => {
  // 单条 dated 簇无 order，但两条 undated 有各自唯一 order：不应报任何错。
  const result = arrangeTimeline(
    [dated('dated-single', '2026-11', '2026-11', null)],
    [undated('label-a', 1), undated('label-b', 2)],
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.datedClusters.length, 1);
  assert.deepEqual(clusterSlugs(result), [['dated-single']]);
  assert.deepEqual(result.undated.map((entry) => entry.slug), ['label-a', 'label-b']);
  assert.equal(result.datedClusters.flatMap((cluster) => cluster.entries).some((entry) => entry.slug.startsWith('label-')), false);
});

test('分簇不受输入里 slug 次序影响（仅同 order 重复时的输出退化次序用 slug 保持确定性）', () => {
  const items = [dated('m', '2024-01', '2024-01', 3), dated('k', '2024-01', '2024-03', 1), dated('l', '2024-02', '2024-02', 2)];
  const forward = arrangeTimeline(items, []);
  const reversed = arrangeTimeline([...items].reverse(), []);
  assert.deepEqual(flatDated(forward), ['k', 'l', 'm']);
  assert.deepEqual(flatDated(reversed), ['k', 'l', 'm']);
});
