// 内容 schema / 媒体 / 关系 / 互动字段的校验测试：全部为临时目录中的合成夹具。

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { errorFields, errorLines, loadFixture } from './helpers/content.mjs';
import { cleanupTemps, md } from './helpers/env.mjs';

after(cleanupTemps);

const BASE_TIMELINE_FM = 'title: "合成节点"\ndate: 2024-01-01\nsummary: "合成摘要"';
const BASE_CHAPTER = md('title: "合成章节"', '合成章节正文。');

/** 在基础时间线 frontmatter 后追加若干行，返回合成 Markdown。 */
const timelineWith = (extra = '', body = '') => md(`${BASE_TIMELINE_FM}\n${extra}`, body);
/** 在基础章节 frontmatter 后追加若干行，返回合成 Markdown。 */
const chapterWith = (extra = '', body = '合成章节正文。') => md(`title: "合成章节"\n${extra}`, body);

function expectIssue(result, file, field, pattern) {
  const found = result.errors.find((error) => error.file === file && error.field === field);
  assert.ok(found, `期望 ${file} [${field}] 报错，实际错误：\n${errorLines(result).join('\n') || '（无）'}`);
  if (pattern) assert.match(found.message, pattern);
  return found;
}

function expectNoIssue(result, file, field) {
  const found = result.errors.find((error) => error.file === file && error.field === field);
  assert.equal(found, undefined, `不应出现 ${file} [${field}] 错误，实际：${found ? found.message : ''}`);
}

const SLOT_READER = `    - id: reader\n      label: "合成读者槽"\n      acceptedAnswers: ["合成别名一", "合成别名二"]`;
const SLOT_AUTHOR = `    - id: author\n      label: "合成作者槽"\n      acceptedAnswers: ["合成别名三"]`;
const questionYaml = (slots = `${SLOT_READER}\n${SLOT_AUTHOR}`, prompt = '  prompt: "合成问题（非真实问题）"') =>
  `question:\n${prompt}\n  slots:\n${slots}`;

const QUESTION_VALID = questionYaml();

// ───────────────────────────── 基础模型 ─────────────────────────────

test('最小时间线与章节：模型字段与默认值严格符合契约第 3 节', async () => {
  const result = await loadFixture({
    'timeline/a.md': md('title: "合成节点甲"\ndate: 2024-01-01\nsummary: "合成摘要甲"'),
    'timeline/b.md': md('title: "合成节点乙"\ndate: 2025', '合成正文乙。'),
    'chapters/guide.md': BASE_CHAPTER,
  });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  assert.deepEqual(result.errors, []);

  assert.deepEqual(Object.keys(result.timeline).sort(), ['datedClusters', 'themes', 'undated', 'years']);
  assert.equal(result.timeline.datedClusters.length, 2);
  const a = result.timeline.datedClusters[0].entries[0];
  const b = result.timeline.datedClusters[1].entries[0];
  const chapter = result.chaptersBySlug.get('guide');

  assert.deepEqual(Object.keys(a).sort(), [
    'audio',
    'bodyHtml',
    'chapterSlug',
    'chapterTitle',
    'cover',
    'date',
    'dateDisplay',
    'dateEnd',
    'dateLabel',
    'images',
    'order',
    'question',
    'slug',
    'startYear',
    'summary',
    'theme',
    'title',
  ]);
  assert.deepEqual(a, {
    slug: 'a',
    title: '合成节点甲',
    summary: '合成摘要甲',
    date: '2024-01-01',
    dateEnd: null,
    dateLabel: null,
    startYear: 2024,
    dateDisplay: '2024-01-01',
    order: null,
    chapterSlug: null,
    chapterTitle: null,
    bodyHtml: null,
    cover: null,
    images: [],
    audio: null,
    question: null,
    theme: null,
  });
  assert.equal(b.summary, null);
  assert.equal(b.date, '2025');
  assert.equal(b.startYear, 2025);
  assert.equal(b.dateDisplay, '2025');
  assert.equal(b.bodyHtml, '<p>合成正文乙。</p>\n');
  assert.equal(result.entriesBySlug.get('a'), a);
  assert.equal(result.entriesBySlug.get('b'), b);

  assert.deepEqual(Object.keys(chapter).sort(), [
    'audio',
    'bodyHtml',
    'cover',
    'date',
    'dateDisplay',
    'dateEnd',
    'dateLabel',
    'images',
    'question',
    'seasonEffect',
    'slug',
    'summary',
    'theme',
    'timelineRef',
    'title',
  ]);
  assert.deepEqual(chapter, {
    slug: 'guide',
    title: '合成章节',
    summary: null,
    date: null,
    dateEnd: null,
    dateLabel: null,
    dateDisplay: null,
    bodyHtml: '<p>合成章节正文。</p>\n',
    timelineRef: null,
    cover: null,
    images: [],
    audio: null,
    question: null,
    theme: null,
    seasonEffect: 'none',
  });
  assert.equal(result.chaptersBySlug.get('guide'), chapter);
  assert.equal(result.timeline.undated.length, 0);
  assert.deepEqual(result.timeline.years, [
    { label: '2024', id: 'year-2024' },
    { label: '2025', id: 'year-2025' },
  ]);
  assert.deepEqual(result.timeline.themes, []);
  assert.equal(result.timeline.datedClusters[0].entries[0].question, null);
});

test('空内容目录合法：没有节点、章节、年份或主题', async () => {
  const result = await loadFixture({ 'timeline/.gitkeep': '', 'chapters/.gitkeep': '' });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  assert.deepEqual(result.timeline, { datedClusters: [], undated: [], years: [], themes: [] });
  assert.equal(result.timelineEntries.length, 0);
  assert.equal(result.chapters.length, 0);
});

// ───────────────────────────── 标题 / 摘要 / 字段 ─────────────────────────────

test('时间线至少需要 summary、正文或 chapter 引用之一；空摘要归为 null', async () => {
  const onlyTitleDate = (summaryLine = '') =>
    md(`title: "合成节点"\ndate: 2024-01-01\n${summaryLine}`);

  for (const [name, source, field, pattern] of [
    ['三者全缺', onlyTitleDate(), 'summary', /至少需要 summary、Markdown 正文或有效的 chapter 引用之一/],
    ['summary 为空字符串', onlyTitleDate('summary: ""'), 'summary', /至少需要 summary/],
    ['summary 只有空白', onlyTitleDate('summary: "   "'), 'summary', /至少需要 summary/],
    ['summary 为 null', onlyTitleDate('summary: null'), 'summary', /至少需要 summary/],
  ]) {
    const result = await loadFixture({ 'timeline/x.md': source });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/timeline/x.md', field, pattern);
  }

  // 只有正文、没有摘要 → 合法，summary 为 null
  const bodyOnly = await loadFixture({ 'timeline/x.md': md('title: "合成节点"\ndate: 2024-01-01', '合成的正文。') });
  assert.equal(bodyOnly.ok, true, errorLines(bodyOnly).join('\n'));
  assert.equal(bodyOnly.entriesBySlug.get('x').summary, null);
  assert.equal(bodyOnly.entriesBySlug.get('x').bodyHtml, '<p>合成的正文。</p>\n');

  // 只有 chapter 引用、没有摘要与正文 → 合法，chapterTitle 由被引用章节补全
  const chapterOnly = await loadFixture({
    'timeline/x.md': md('title: "合成节点"\ndate: 2024-01-01\nchapter: target'),
    'chapters/target.md': md('title: "被引用的合成章节"', '章节正文（合成）。'),
  });
  assert.equal(chapterOnly.ok, true, errorLines(chapterOnly).join('\n'));
  const x = chapterOnly.entriesBySlug.get('x');
  assert.equal(x.summary, null);
  assert.equal(x.bodyHtml, null);
  assert.equal(x.chapterSlug, 'target');
  assert.equal(x.chapterTitle, '被引用的合成章节');

  // summary 只有摘要也可以
  const summaryOnly = await loadFixture({ 'timeline/x.md': md('title: "合成节点"\ndate: 2024-01-01\nsummary: "只有摘要"') });
  assert.equal(summaryOnly.ok, true);
  assert.equal(summaryOnly.entriesBySlug.get('x').summary, '只有摘要');

  // summary 类型错误
  for (const bad of ['summary: 123', 'summary: ["列表"]', 'summary: { a: 1 }']) {
    const result = await loadFixture({ 'timeline/x.md': md(`title: "合成节点"\ndate: 2024-01-01\n${bad}`, '正文仍存在。') });
    assert.equal(result.ok, false, bad);
    expectIssue(result, 'content/timeline/x.md', 'summary', /summary 必须是字符串/);
  }
});

test('title 必填且非空；未知字段、重复键、错放的类型专属字段都报错', async () => {
  for (const [name, source, field, pattern] of [
    ['缺少 title', 'date: 2024-01-01\nsummary: "合成"', 'title', /缺少必填字段 title/],
    ['title 只有空白', 'title: "   "\ndate: 2024-01-01\nsummary: "合成"', 'title', /title 必须是非空字符串/],
    ['title 是数字', 'title: 123\ndate: 2024-01-01\nsummary: "合成"', 'title', /title 必须是非空字符串/],
  ]) {
    const result = await loadFixture({ 'timeline/x.md': md(source) });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/timeline/x.md', field, pattern);
  }
  const noTitleChapter = await loadFixture({ 'chapters/x.md': md('summary: "无标题"', '正文。') });
  expectIssue(noTitleChapter, 'content/chapters/x.md', 'title', /缺少必填字段 title/);

  const unknown = await loadFixture({
    'timeline/x.md': timelineWith('foo: "未知字段值"\nslug: "重复写 slug"\ntype: timeline'),
    'chapters/y.md': chapterWith('bar: "未知字段值"\ntype: chapter'),
  });
  expectIssue(unknown, 'content/timeline/x.md', 'foo', /未知字段「foo」/);
  expectIssue(unknown, 'content/timeline/x.md', 'slug', /未知字段「slug」/);
  expectIssue(unknown, 'content/timeline/x.md', 'type', /未知字段「type」/);
  expectIssue(unknown, 'content/chapters/y.md', 'bar', /未知字段「bar」/);
  expectIssue(unknown, 'content/chapters/y.md', 'type', /未知字段「type」/);
  assert.equal(unknown.ok, false);

  // 重复 YAML 键（YAML 解析器报错）
  const duplicate = await loadFixture({
    'timeline/x.md': md('title: "甲"\ntitle: "乙"\ndate: 2024-01-01\nsummary: "合成"'),
  });
  assert.equal(duplicate.ok, false);
  expectIssue(duplicate, 'content/timeline/x.md', 'frontmatter', /YAML 解析失败/);

  // 类型专属字段：时间线不能有 timelineRef / seasonEffect / question（即使值为 none 或 null）
  const timelineWrongFields = await loadFixture({
    'timeline/x.md': timelineWith(
      'timelineRef: target\nseasonEffect: none\nquestion:\n  prompt: "合成问题"\n  slots: []',
    ),
  });
  assert.equal(timelineWrongFields.ok, false);
  expectIssue(timelineWrongFields, 'content/timeline/x.md', 'timelineRef', /仅章节/);
  expectIssue(timelineWrongFields, 'content/timeline/x.md', 'seasonEffect', /仅章节可设置/);
  expectIssue(timelineWrongFields, 'content/timeline/x.md', 'question', /question 仅章节允许设置/);

  // 章节不能有 order / chapter
  const chapterWrongFields = await loadFixture({
    'chapters/y.md': chapterWith('order: 1\nchapter: target'),
  });
  assert.equal(chapterWrongFields.ok, false);
  expectIssue(chapterWrongFields, 'content/chapters/y.md', 'order', /order 仅时间线节点使用；章节没有 order/);
  expectIssue(chapterWrongFields, 'content/chapters/y.md', 'chapter', /chapter 仅时间线节点使用/);
});

// ───────────────────────────── 文件与 slug ─────────────────────────────

test('slug 规则：非法文件名报错；非 .md、.gitkeep、点文件、子目录与 _templates 不读取', async () => {
  const invalidNames = ['Bad.md', 'bad_slug.md', 'bad.name.md', '-bad.md', 'bad-.md', 'bad--name.md', 'bad name.md', '_draft.md', '中文.md'];
  const invalidFiles = {};
  for (const name of invalidNames) invalidFiles[`timeline/${name}`] = timelineWith();
  invalidFiles['chapters/Upper.md'] = BASE_CHAPTER;
  const invalid = await loadFixture(invalidFiles);
  assert.equal(invalid.ok, false);
  for (const name of invalidNames) {
    expectIssue(invalid, `content/timeline/${name}`, 'slug', /不是合法 slug/);
  }
  expectIssue(invalid, 'content/chapters/Upper.md', 'slug', /不是合法 slug/);
  assert.equal(invalid.errors.filter((error) => error.field === 'slug').length, invalidNames.length + 1);

  // 只读取 content/timeline 与 content/chapters 顶层的非点 .md 文件
  const ignored = await loadFixture({
    'timeline/valid-one.md': timelineWith(),
    'timeline/.hidden.md': '这不是 Markdown，也不应被读取',
    'timeline/.gitkeep': '',
    'timeline/README': 'ignored',
    'timeline/notes.txt': 'ignored',
    'timeline/nested/inner.md': md('title: ""'), // 子目录不读取
    'chapters/.draft.md': 'ignored',
    'chapters/.gitkeep': '',
    'chapters/notes.txt': 'ignored',
    '_templates/timeline.md': md('title: ""'), // 内容根的 _templates 不读取
    '_templates/arbitrary.md': 'ignored',
    'drafts/private.md': md('title: ""'), // 私有草稿不在读取范围
  });
  assert.equal(ignored.ok, true, errorLines(ignored).join('\n'));
  assert.deepEqual([...ignored.entriesBySlug.keys()], ['valid-one']);
  assert.equal(ignored.chapters.length, 0);
});

// ───────────────────────────── 日期字段（内容层） ─────────────────────────────

test('日期字段：非法日期、缺 dateEnd 配对、精度不同、反向、date 与 dateLabel 共存等全部报错', async () => {
  const cases = [
    ['非法月份', md('title: "合成"\ndate: 2026-13\nsummary: "合成"'), 'date', /格式无效|不存在/],
    ['非法日历日', md('title: "合成"\ndate: 2026-02-30\nsummary: "合成"'), 'date', /不是合法日历日期/],
    ['date 为超范围数字', md('title: "合成"\ndate: 20261\nsummary: "合成"'), 'date', /必须是字符串/],
    ['date 为小数数字', md('title: "合成"\ndate: 2026.5\nsummary: "合成"'), 'date', /必须是字符串/],
    ['date 为 null', md('title: "合成"\ndate:\nsummary: "合成"'), 'date', /不能为 null/],
    ['只有 dateEnd', md('title: "合成"\ndateLabel: "合成标签"\norder: 1\ndateEnd: 2026-11\nsummary: "合成"'), 'dateEnd', /必须与 date 一起使用/],
    ['精度不同（年/月）', md('title: "合成"\ndate: 2026\ndateEnd: 2026-12\nsummary: "合成"'), 'dateEnd', /精度不同/],
    ['精度不同（月/日）', md('title: "合成"\ndate: 2026-11\ndateEnd: 2026-11-30\nsummary: "合成"'), 'dateEnd', /精度不同/],
    ['反向（年）', md('title: "合成"\ndate: 2026\ndateEnd: 2025\nsummary: "合成"'), 'dateEnd', /早于/],
    ['反向（月）', md('title: "合成"\ndate: 2026-05\ndateEnd: 2026-03\nsummary: "合成"'), 'dateEnd', /早于/],
    ['反向（日）', md('title: "合成"\ndate: 2026-11-10\ndateEnd: 2026-11-05\nsummary: "合成"'), 'dateEnd', /早于/],
    ['date 与 dateLabel 共存', md('title: "合成"\ndate: 2026-11\ndateLabel: "合成标签"\nsummary: "合成"'), 'dateLabel', /不能同时使用/],
    ['date 与 dateLabel 共存（带 order）', md('title: "合成"\ndate: 2026-11\ndateLabel: "合成标签"\norder: 1\nsummary: "合成"'), 'dateLabel', /不能同时使用/],
    ['既无 date 也无 dateLabel', md('title: "合成"\nsummary: "合成"'), 'date', /必须提供 date/],
    ['dateLabel 为空白', md('title: "合成"\ndateLabel: "   "\norder: 1\nsummary: "合成"'), 'dateLabel', /非空字符串/],
    ['dateLabel 没有 order', md('title: "合成"\ndateLabel: "合成标签"\nsummary: "合成"'), 'order', /必须提供整数 order/],
  ];
  for (const [name, source, field, pattern] of cases) {
    const result = await loadFixture({ 'timeline/case.md': source });
    assert.equal(result.ok, false, `夹具「${name}」应构建失败`);
    expectIssue(result, 'content/timeline/case.md', field, pattern);
  }
});

test('日期显示保留原精度；dateEnd 显示为含端点的原始范围；章节日期可选、可只用 dateLabel', async () => {
  const result = await loadFixture({
    'timeline/year.md': md('title: "年"\ndate: 2025\nsummary: "合成"'),
    // 这三条在 2026-11 相交（月 / 单日 / 跨月范围）→ 属于同一多条目簇，按 order 展示
    'timeline/month.md': md('title: "月"\ndate: 2026-11\norder: 1\nsummary: "合成"'),
    'timeline/day.md': md('title: "日"\ndate: 2026-11-05\norder: 2\nsummary: "合成"'),
    'timeline/range-month.md': md('title: "月范围"\ndate: 2026-11\ndateEnd: 2027-01\norder: 3\nsummary: "合成"'),
    'timeline/range-year.md': md('title: "年范围"\ndate: 2028\ndateEnd: 2029\nsummary: "合成"'),
    'timeline/range-day.md': md('title: "日范围"\ndate: 2030-02-28\ndateEnd: 2030-03-01\nsummary: "合成"'),
    'timeline/leap.md': md('title: "闰日"\ndate: 2024-02-29\nsummary: "合成"'),
    'timeline/undated.md': md('title: "待补"\ndateLabel: "合成待补标签"\norder: 1\nsummary: "合成"'),
    'chapters/undated-chapter.md': md('title: "无日期章节"', '正文。'),
    'chapters/label-chapter.md': md('title: "标签章节"\ndateLabel: "章节合成标签"', '正文。'),
    'chapters/range-chapter.md': md('title: "范围章节"\ndate: 2026-11\ndateEnd: 2027-01', '正文。'),
  });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  const bySlug = result.entriesBySlug;
  assert.equal(bySlug.get('year').dateDisplay, '2025');
  assert.equal(bySlug.get('year').startYear, 2025);
  assert.equal(bySlug.get('month').dateDisplay, '2026-11');
  assert.equal(bySlug.get('day').dateDisplay, '2026-11-05');
  assert.equal(bySlug.get('range-month').dateDisplay, '2026-11 – 2027-01');
  assert.equal(bySlug.get('range-month').date, '2026-11');
  assert.equal(bySlug.get('range-month').dateEnd, '2027-01');
  assert.equal(bySlug.get('range-month').startYear, 2026);
  assert.equal(bySlug.get('range-year').dateDisplay, '2028 – 2029');
  assert.equal(bySlug.get('range-day').dateDisplay, '2030-02-28 – 2030-03-01');
  assert.equal(bySlug.get('leap').dateDisplay, '2024-02-29');
  const undated = bySlug.get('undated');
  assert.equal(undated.dateDisplay, '合成待补标签');
  assert.equal(undated.dateLabel, '合成待补标签');
  assert.equal(undated.date, null);
  assert.equal(undated.dateEnd, null);
  assert.equal(undated.startYear, null);

  const chUndated = result.chaptersBySlug.get('undated-chapter');
  assert.equal(chUndated.dateDisplay, null);
  assert.equal(chUndated.date, null);
  assert.equal(chUndated.dateLabel, null);
  const chLabel = result.chaptersBySlug.get('label-chapter');
  assert.equal(chLabel.dateDisplay, '章节合成标签');
  assert.equal(chLabel.dateLabel, '章节合成标签');
  assert.equal(chLabel.date, null);
  const chRange = result.chaptersBySlug.get('range-chapter');
  assert.equal(chRange.dateDisplay, '2026-11 – 2027-01');
  assert.equal(chRange.date, '2026-11');
  assert.equal(chRange.dateEnd, '2027-01');

  // 展示文本中不出现排序用的展开边界
  const displays = [...result.timelineEntries.map((entry) => entry.dateDisplay), ...result.chapters.map((chapter) => chapter.dateDisplay)];
  for (const boundary of ['2026-11-01', '2027-01-31', '2028-01-01', '2029-12-31', '2030-03-01']) {
    assert.equal(displays.includes(boundary), false, `不应显示推导边界 ${boundary}`);
  }
});

test('章节日期字段同样严格校验（反向、精度不同、与 dateLabel 共存、非法日期）', async () => {
  for (const [extra, field, pattern] of [
    ['date: 2026-05\ndateEnd: 2026-03', 'dateEnd', /早于/],
    ['date: 2026\ndateEnd: 2026-12', 'dateEnd', /精度不同/],
    ['date: 2026-11\ndateLabel: "合成标签"', 'dateLabel', /不能同时使用/],
    ['date: 2026-02-30', 'date', /不是合法日历日期/],
    ['dateEnd: 2026-11', 'dateEnd', /必须与 date 一起使用/],
    ['dateLabel: "   "', 'dateLabel', /非空字符串/],
  ]) {
    const result = await loadFixture({ 'chapters/x.md': chapterWith(extra) });
    assert.equal(result.ok, false, extra);
    expectIssue(result, 'content/chapters/x.md', field, pattern);
  }
});

// ───────────────────────────── order 与分簇（内容层端到端） ─────────────────────────────

test('order 端到端：传递重叠簇按 order、dateLabel 组独立按 order、单条簇无需 order', async () => {
  const result = await loadFixture({
    'timeline/t1.md': md('title: "簇内甲"\ndate: 2024-01\ndateEnd: 2024-03\norder: 2\nsummary: "合成"'),
    'timeline/t2.md': md('title: "簇内乙"\ndate: 2024-02\ndateEnd: 2024-04\norder: 1\nsummary: "合成"'),
    'timeline/solo.md': md('title: "单条簇"\ndate: 2025\nsummary: "合成"'),
    'timeline/u1.md': md('title: "待补二"\ndateLabel: "合成标签乙"\norder: 2\nsummary: "合成"'),
    'timeline/u2.md': md('title: "待补一"\ndateLabel: "合成标签甲"\norder: 1\nsummary: "合成"'),
  });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  assert.deepEqual(
    result.timeline.datedClusters.map((cluster) => cluster.entries.map((entry) => entry.slug)),
    [['t2', 't1'], ['solo']],
  );
  assert.deepEqual(result.timeline.undated.map((entry) => entry.slug), ['u2', 'u1']);
  assert.equal(result.entriesBySlug.get('t1').order, 2);
  assert.equal(result.entriesBySlug.get('solo').order, null);
  assert.equal(result.entriesBySlug.get('u1').dateDisplay, '合成标签乙');
  // 年份只来自结构化日期条目（待补条目 startYear 为 null，不产生年份）
  assert.deepEqual(result.timeline.years, [
    { label: '2024', id: 'year-2024' },
    { label: '2025', id: 'year-2025' },
  ]);
});

test('order 缺失 / 重复 / 非整数：都构建失败，错误包含文件与 order 字段', async () => {
  // 多条目簇缺失
  const missing = await loadFixture({
    'timeline/a.md': md('title: "甲"\ndate: 2024-01\ndateEnd: 2024-03\norder: 1\nsummary: "合成"'),
    'timeline/b.md': md('title: "乙"\ndate: 2024-02\ndateEnd: 2024-04\nsummary: "合成"'),
  });
  assert.equal(missing.ok, false);
  expectIssue(missing, 'content/timeline/b.md', 'order', /必须提供整数 order/);
  expectNoIssue(missing, 'content/timeline/a.md', 'order');
  assert.equal(missing.timeline, null);

  // 多条目簇重复
  const duplicate = await loadFixture({
    'timeline/a.md': md('title: "甲"\ndate: 2024-01\ndateEnd: 2024-03\norder: 3\nsummary: "合成"'),
    'timeline/b.md': md('title: "乙"\ndate: 2024-02\ndateEnd: 2024-04\norder: 3\nsummary: "合成"'),
  });
  assert.equal(duplicate.ok, false);
  const dup = expectIssue(duplicate, 'content/timeline/a.md', 'order', /order 重复（值为 3）/);
  assert.match(dup.message, /content\/timeline\/a\.md/);
  assert.match(dup.message, /content\/timeline\/b\.md/);

  // 待补组缺失
  const labelMissing = await loadFixture({
    'timeline/u1.md': md('title: "待补甲"\ndateLabel: "合成标签甲"\norder: 1\nsummary: "合成"'),
    'timeline/u2.md': md('title: "待补乙"\ndateLabel: "合成标签乙"\nsummary: "合成"'),
  });
  assert.equal(labelMissing.ok, false);
  expectIssue(labelMissing, 'content/timeline/u2.md', 'order', /时间待补.*必须提供整数 order/);

  // 待补组重复
  const labelDuplicate = await loadFixture({
    'timeline/u1.md': md('title: "待补甲"\ndateLabel: "合成标签甲"\norder: 5\nsummary: "合成"'),
    'timeline/u2.md': md('title: "待补乙"\ndateLabel: "合成标签乙"\norder: 5\nsummary: "合成"'),
  });
  assert.equal(labelDuplicate.ok, false);
  const labelDup = expectIssue(labelDuplicate, 'content/timeline/u1.md', 'order', /order 重复（值为 5）/);
  assert.match(labelDup.message, /时间待补/);

  // 非整数：单条簇里写错类型也会报错
  for (const bad of ['order: 1.5', 'order: "1"', 'order: true', 'order: [1]']) {
    const badType = await loadFixture({ 'timeline/only.md': md(`title: "单条"\ndate: 2024-01-01\n${bad}\nsummary: "合成"`) });
    assert.equal(badType.ok, false, bad);
    expectIssue(badType, 'content/timeline/only.md', 'order', /order 必须是整数/);
  }
  // 待补组里的非整数同样报类型错误
  const labelBadType = await loadFixture({
    'timeline/u.md': md('title: "待补"\ndateLabel: "合成标签"\norder: 1.5\nsummary: "合成"'),
  });
  assert.equal(labelBadType.ok, false);
  expectIssue(labelBadType, 'content/timeline/u.md', 'order', /order 必须是整数/);
  assert.equal(labelBadType.errors.filter((error) => error.field === 'order').length, 1, '类型错误不应再重复报“缺失”');
});

// ───────────────────────────── 媒体：cover / images / audio ─────────────────────────────

test('cover：必须同时有 coverAlt；空串为装饰图；媒体路径只接受存在的 media/... 本地文件', async () => {
  const good = await loadFixture({
    'timeline/described.md': timelineWith('order: 1\ncover: media/cover.webp\ncoverAlt: "合成封面描述"'),
    'timeline/decorative.md': timelineWith('order: 2\ncover: media/nested/deep.webp\ncoverAlt: ""'),
    'timeline/null-cover.md': timelineWith('order: 3\ncover: null'),
  });
  assert.equal(good.ok, true, errorLines(good).join('\n'));
  assert.deepEqual(good.entriesBySlug.get('described').cover, { src: '/media/cover.webp', alt: '合成封面描述' });
  assert.deepEqual(good.entriesBySlug.get('decorative').cover, { src: '/media/nested/deep.webp', alt: '' });
  assert.equal(good.entriesBySlug.get('null-cover').cover, null);

  // cover 存在但 coverAlt 缺失 / 类型不对
  for (const [extra, pattern] of [
    ['cover: media/cover.webp', /必须同时提供 coverAlt/],
    ['cover: media/cover.webp\ncoverAlt: 123', /coverAlt 必须是字符串/],
    ['cover: media/cover.webp\ncoverAlt: null', /coverAlt 必须是字符串|必须同时提供 coverAlt/],
  ]) {
    const result = await loadFixture({ 'timeline/x.md': timelineWith(extra) });
    assert.equal(result.ok, false, extra);
    expectIssue(result, 'content/timeline/x.md', 'coverAlt', pattern);
  }
  // 没有 cover 却写了 coverAlt
  const orphan = await loadFixture({ 'timeline/x.md': timelineWith('coverAlt: "孤立替代文本"') });
  assert.equal(orphan.ok, false);
  expectIssue(orphan, 'content/timeline/x.md', 'coverAlt', /只能与 cover 一起使用/);

  const badPaths = [
    ['https://example.com/a.webp', /只接受 public\/media/],
    ['http://example.com/a.webp', /只接受 public\/media/],
    ['/media/cover.webp', /只接受 public\/media/],
    ['./media/cover.webp', /只接受 public\/media/],
    ['../public/media/cover.webp', /只接受 public\/media/],
    ['media/../cover.webp', /目录穿越/],
    ['media/nested/../../cover.webp', /目录穿越/],
    ['media/./photo.jpg', /目录穿越/],
    ['media//photo.jpg', /空段|目录穿越/],
    ['media/', /缺少文件名/],
    ['media/missing.webp', /不存在/],
    ['media/photo.svg', /扩展名不被支持/],
    ['media/nested/missing.webp', /不存在/],
    ['media/photo.jpg?x=1', /查询串/],
    ['media/photo.jpg#frag', /片段|查询串/],
    ['C:\\Users\\x\\cover.webp', /只接受 public\/media|反斜杠/],
    ['media\\cover.webp', /反斜杠/],
    ['', /不能为空/],
    [123, /必须是字符串/],
  ];
  for (const [value, pattern] of badPaths) {
    const yamlValue = typeof value === 'string' ? JSON.stringify(value) : String(value);
    const result = await loadFixture({ 'timeline/x.md': timelineWith(`cover: ${yamlValue}\ncoverAlt: ""`) });
    assert.equal(result.ok, false, `cover: ${yamlValue} 应被拒绝`);
    expectIssue(result, 'content/timeline/x.md', 'cover', pattern);
  }
});

test('images：每项 src 与 alt 必填字符串，alt 空串合法表示装饰；caption 可空且空值不输出', async () => {
  const good = await loadFixture({
    'timeline/x.md': timelineWith(
      [
        'order: 1',
        'images:',
        '  - src: media/photo.jpg',
        '    alt: "合成替代文本甲"',
        '    caption: "合成题注甲"',
        '  - src: media/photo-2.png',
        '    alt: ""',
        '  - src: media/nested/deep.webp',
        '    alt: "合成嵌套图"',
        '    caption: ""',
        '  - src: media/cover.webp',
        '    alt: "合成空题注图"',
        '    caption: null',
        '  - src: media/photo.jpg',
        '    alt: "合成仅题注图"',
        '    caption: "只此一次"',
      ].join('\n'),
    ),
    'timeline/empty.md': timelineWith('order: 2\nimages: []'),
  });
  assert.equal(good.ok, true, errorLines(good).join('\n'));
  assert.deepEqual(good.entriesBySlug.get('x').images, [
    { src: '/media/photo.jpg', alt: '合成替代文本甲', caption: '合成题注甲' },
    { src: '/media/photo-2.png', alt: '', caption: null },
    { src: '/media/nested/deep.webp', alt: '合成嵌套图', caption: null },
    { src: '/media/cover.webp', alt: '合成空题注图', caption: null },
    { src: '/media/photo.jpg', alt: '合成仅题注图', caption: '只此一次' },
  ]);
  assert.deepEqual(good.entriesBySlug.get('empty').images, []);

  const cases = [
    ['缺少 alt', 'images:\n  - src: media/photo.jpg', 'images[0].alt', /缺少必填字段 alt/],
    ['alt 为数字', 'images:\n  - src: media/photo.jpg\n    alt: 123', 'images[0].alt', /alt 必须是字符串/],
    ['alt 为 null', 'images:\n  - src: media/photo.jpg\n    alt: null', 'images[0].alt', /alt 必须是字符串/],
    ['缺少 src', 'images:\n  - alt: "合成替代文本"', 'images[0].src', /缺少必填字段 src/],
    ['src 为外链', 'images:\n  - src: "https://example.com/x.jpg"\n    alt: ""', 'images[0].src', /只接受 public\/media/],
    ['src 不存在', 'images:\n  - src: media/missing.jpg\n    alt: ""', 'images[0].src', /不存在/],
    ['src 扩展名不允许', 'images:\n  - src: media/photo.svg\n    alt: ""', 'images[0].src', /扩展名不被支持/],
    ['src 目录穿越', 'images:\n  - src: media/../cover.webp\n    alt: ""', 'images[0].src', /目录穿越/],
    ['未知键', 'images:\n  - src: media/photo.jpg\n    alt: ""\n    title: "不支持"', 'images[0].title', /不支持字段「title」/],
    ['caption 为数字', 'images:\n  - src: media/photo.jpg\n    alt: ""\n    caption: 7', 'images[0].caption', /caption 必须是字符串/],
    ['第二项 alt 缺失', 'images:\n  - src: media/photo.jpg\n    alt: ""\n  - src: media/photo-2.png', 'images[1].alt', /缺少必填字段 alt/],
    ['images 为字符串', 'images: "media/photo.jpg"', 'images', /必须是对象数组/],
    ['images 为映射', 'images:\n  src: media/photo.jpg', 'images', /必须是对象数组/],
    ['列表项是字符串', 'images:\n  - "只是字符串"', 'images[0]', /每一项必须是包含 src 与 alt 的对象/],
    ['列表项是数组', 'images:\n  - [media/photo.jpg]', 'images[0]', /每一项必须是包含 src 与 alt 的对象/],
  ];
  for (const [name, extra, field, pattern] of cases) {
    const result = await loadFixture({ 'timeline/x.md': timelineWith(extra) });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/timeline/x.md', field, pattern);
  }
});

test('audio（纯 BGM）：audioLabel 必填非空、扩展名与存在性检查、可选文字替代透传', async () => {
  const good = await loadFixture({
    'timeline/minimal.md': timelineWith('order: 1\naudio: media/track.mp3\naudioLabel: "合成曲目标签"'),
    'timeline/explicit.md': timelineWith(
      'order: 2\naudio: media/voice.ogg\naudioLabel: "合成完整 BGM"\naudioKind: bgm\naudioRightsConfirmed: false\naudioTextAlt: ""',
    ),
    'timeline/with-alt.md': timelineWith(
      'order: 3\naudio: media/track.mp3\naudioLabel: "合成带文字替代的 BGM"\naudioRightsConfirmed: true\naudioTextAlt: "合成文字替代"',
    ),
    'timeline/none.md': timelineWith('order: 4\naudio: null'),
  });
  assert.equal(good.ok, true, errorLines(good).join('\n'));
  assert.deepEqual(good.entriesBySlug.get('minimal').audio, {
    src: '/media/track.mp3',
    label: '合成曲目标签',
    kind: 'bgm',
    textAlt: null,
  });
  assert.deepEqual(good.entriesBySlug.get('explicit').audio, {
    src: '/media/voice.ogg',
    label: '合成完整 BGM',
    kind: 'bgm',
    textAlt: null,
  });
  assert.deepEqual(good.entriesBySlug.get('with-alt').audio, {
    src: '/media/track.mp3',
    label: '合成带文字替代的 BGM',
    kind: 'bgm',
    textAlt: '合成文字替代',
  });
  assert.equal(good.entriesBySlug.get('none').audio, null);
});

test('audio（voice 与失败场景）：voice 必须版权确认 true 且文字替代非空；伴随字段缺 audio 报错', async () => {
  const voiceGood = await loadFixture({
    'chapters/x.md': chapterWith(
      'audio: media/voice.ogg\naudioLabel: "合成语音标签"\naudioKind: voice\naudioRightsConfirmed: true\naudioTextAlt: "合成语音的文字替代"',
    ),
  });
  assert.equal(voiceGood.ok, true, errorLines(voiceGood).join('\n'));
  assert.deepEqual(voiceGood.chaptersBySlug.get('x').audio, {
    src: '/media/voice.ogg',
    label: '合成语音标签',
    kind: 'voice',
    textAlt: '合成语音的文字替代',
  });

  const audioLine = 'audio: media/voice.ogg\naudioLabel: "合成语音标签"';
  const cases = [
    ['缺少 audioLabel', 'audio: media/track.mp3', 'audioLabel', /必须同时提供非空 audioLabel/],
    ['audioLabel 为空白', 'audio: media/track.mp3\naudioLabel: "   "', 'audioLabel', /audioLabel 必须是非空字符串/],
    ['audioLabel 为数字', 'audio: media/track.mp3\naudioLabel: 7', 'audioLabel', /audioLabel 必须是非空字符串/],
    ['audioKind 越界', 'audio: media/track.mp3\naudioLabel: "合成"\naudioKind: podcast', 'audioKind', /只能是 bgm 或 voice/],
    ['audioKind 为 null', 'audio: media/track.mp3\naudioLabel: "合成"\naudioKind: null', 'audioKind', /只能是 bgm 或 voice/],
    ['voice 缺版权确认', `${audioLine}\naudioKind: voice\naudioTextAlt: "合成文字替代"`, 'audioRightsConfirmed', /必须显式设置 audioRightsConfirmed: true/],
    ['voice 版权确认为 false', `${audioLine}\naudioKind: voice\naudioRightsConfirmed: false\naudioTextAlt: "合成文字替代"`, 'audioRightsConfirmed', /必须显式设置 audioRightsConfirmed: true/],
    ['voice 版权确认是字符串 true', `${audioLine}\naudioKind: voice\naudioRightsConfirmed: "true"\naudioTextAlt: "合成文字替代"`, 'audioRightsConfirmed', /必须是布尔值/],
    ['voice 缺文字替代', `${audioLine}\naudioKind: voice\naudioRightsConfirmed: true`, 'audioTextAlt', /必须提供非空 audioTextAlt/],
    ['voice 文字替代为空白', `${audioLine}\naudioKind: voice\naudioRightsConfirmed: true\naudioTextAlt: "  "`, 'audioTextAlt', /必须提供非空 audioTextAlt/],
    ['voice 文字替代为数字', `${audioLine}\naudioKind: voice\naudioRightsConfirmed: true\naudioTextAlt: 9`, 'audioTextAlt', /必须是字符串/],
    ['audioLabel 无 audio', 'audioLabel: "孤立标签"', 'audioLabel', /需要与 audio 一起使用/],
    ['audioKind 无 audio', 'audioKind: bgm', 'audioKind', /需要与 audio 一起使用/],
    ['audioRightsConfirmed 无 audio', 'audioRightsConfirmed: true', 'audioRightsConfirmed', /需要与 audio 一起使用/],
    ['audioTextAlt 无 audio', 'audioTextAlt: "孤立文字替代"', 'audioTextAlt', /需要与 audio 一起使用/],
    ['audio 为 null 但有 audioLabel', 'audio: null\naudioLabel: "合成"', 'audioLabel', /需要与 audio 一起使用/],
    ['audio 为外链', 'audio: "https://example.com/a.mp3"\naudioLabel: "合成"', 'audio', /只接受 public\/media/],
    ['audio 文件不存在', 'audio: media/missing.mp3\naudioLabel: "合成"', 'audio', /不存在/],
    ['audio 扩展名不允许', 'audio: media/track.txt\naudioLabel: "合成"', 'audio', /扩展名不被支持/],
    ['audio 指向图片', 'audio: media/photo.jpg\naudioLabel: "合成"', 'audio', /扩展名不被支持/],
    ['audio 为数字', 'audio: 123\naudioLabel: "合成"', 'audio', /必须是字符串/],
    ['audio 为 null 且无其他字段', 'audio: null', null, null], // 正例，单独检查
  ];
  for (const [name, extra, field, pattern] of cases) {
    const result = await loadFixture({ 'timeline/x.md': timelineWith(extra) });
    if (field === null) {
      assert.equal(result.ok, true, `${name}：${errorLines(result).join('\n')}`);
      assert.equal(result.entriesBySlug.get('x').audio, null);
      continue;
    }
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/timeline/x.md', field, pattern);
  }

  // bgm 明确 false 或带文字替代都合法（上面 good 已覆盖）；这里确认 voice 且 rights=true 但 textAlt 缺失只报 textAlt
  const voice = await loadFixture({ 'timeline/x.md': timelineWith(`${audioLine}\naudioKind: voice\naudioRightsConfirmed: true`) });
  expectIssue(voice, 'content/timeline/x.md', 'audioTextAlt', /必须提供非空 audioTextAlt/);
  expectNoIssue(voice, 'content/timeline/x.md', 'audioRightsConfirmed');
});

// ───────────────────────────── question ─────────────────────────────

test('question 正例：恰好 reader → author 两槽，槽位独立保存 label 与 acceptedAnswers', async () => {
  const result = await loadFixture({ 'chapters/x.md': chapterWith(QUESTION_VALID) });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  assert.deepEqual(result.chaptersBySlug.get('x').question, {
    prompt: '合成问题（非真实问题）',
    slots: [
      { id: 'reader', label: '合成读者槽', acceptedAnswers: ['合成别名一', '合成别名二'] },
      { id: 'author', label: '合成作者槽', acceptedAnswers: ['合成别名三'] },
    ],
  });
  // question: null 等同于未启用
  const none = await loadFixture({ 'chapters/x.md': chapterWith('question: null') });
  assert.equal(none.ok, true, errorLines(none).join('\n'));
  assert.equal(none.chaptersBySlug.get('x').question, null);
  // 时间线节点不能有 question（即使值为 null）
  const onTimeline = await loadFixture({ 'timeline/x.md': timelineWith('question: null') });
  assert.equal(onTimeline.ok, false);
  expectIssue(onTimeline, 'content/timeline/x.md', 'question', /question 仅章节允许设置/);
});

test('question 槽位负向：缺槽、多槽、交换、重复或未知 id 都报错', async () => {
  const cases = [
    ['只有一个槽（reader）', questionYaml(SLOT_READER), 'question.slots', /恰好包含两个槽位/],
    ['只有一个槽（author）', questionYaml(SLOT_AUTHOR), 'question.slots', /恰好包含两个槽位/],
    ['空 slots', 'question:\n  prompt: "合成问题"\n  slots: []', 'question.slots', /恰好包含两个槽位/],
    ['三个槽', questionYaml(`${SLOT_READER}\n${SLOT_AUTHOR}\n${SLOT_READER}`), 'question.slots', /恰好包含两个槽位/],
    ['交换顺序（author, reader）', questionYaml(`${SLOT_AUTHOR}\n${SLOT_READER}`), 'question.slots[0].id', /槽位顺序错误.*必须是 reader/],
    ['交换顺序（第二槽）', questionYaml(`${SLOT_AUTHOR}\n${SLOT_READER}`), 'question.slots[1].id', /槽位顺序错误.*必须是 author/],
    ['重复 reader', questionYaml(`${SLOT_READER}\n${SLOT_READER}`), 'question.slots[1].id', /槽位顺序错误.*必须是 author/],
    ['重复 author', questionYaml(`${SLOT_AUTHOR}\n${SLOT_AUTHOR}`), 'question.slots[0].id', /槽位顺序错误.*必须是 reader/],
    ['未知 id', questionYaml(`${SLOT_READER.replace('id: reader', 'id: self')}\n${SLOT_AUTHOR}`), 'question.slots[0].id', /只能是 reader 或 author/],
    ['id 大小写不同', questionYaml(`${SLOT_READER.replace('id: reader', 'id: Reader')}\n${SLOT_AUTHOR}`), 'question.slots[0].id', /只能是 reader 或 author/],
    ['slots 不是数组', 'question:\n  prompt: "合成问题"\n  slots: "reader"', 'question.slots', /必须是数组/],
    ['槽位是字符串', questionYaml('    - "reader"'), 'question.slots[0]', /槽位必须是包含 id、label、acceptedAnswers 的对象/],
    ['槽位缺少 id', questionYaml('    - label: "合成读者槽"\n      acceptedAnswers: ["合成别名一"]'), 'question.slots[0].id', /只能是 reader 或 author/],
    ['槽位多余字段', questionYaml(`${SLOT_READER}\n      hint: "合成多余字段"\n${SLOT_AUTHOR}`), 'question.slots[0].hint', /槽位不支持字段「hint」/],
  ];
  for (const [name, extra, field, pattern] of cases) {
    const result = await loadFixture({ 'chapters/x.md': chapterWith(extra) });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/chapters/x.md', field, pattern);
  }
});

test('question 其他负向：prompt / label / acceptedAnswers 非空约束、未知字段、非对象', async () => {
  const cases = [
    ['缺少 prompt', 'question:\n  slots:\n' + `${SLOT_READER}\n${SLOT_AUTHOR}`, 'question.prompt', /必须是非空字符串/],
    ['prompt 为空', questionYaml(undefined, '  prompt: ""'), 'question.prompt', /必须是非空字符串/],
    ['prompt 为空白', questionYaml(undefined, '  prompt: "   "'), 'question.prompt', /必须是非空字符串/],
    ['prompt 为数字', questionYaml(undefined, '  prompt: 123'), 'question.prompt', /必须是非空字符串/],
    ['label 为空', questionYaml(`${SLOT_READER.replace('label: "合成读者槽"', 'label: ""')}\n${SLOT_AUTHOR}`), 'question.slots[0].label', /label 必须是非空字符串/],
    ['label 为空白', questionYaml(`${SLOT_READER.replace('label: "合成读者槽"', 'label: "   "')}\n${SLOT_AUTHOR}`), 'question.slots[0].label', /label 必须是非空字符串/],
    ['缺少 label', questionYaml(`${SLOT_READER.replace('      label: "合成读者槽"\n', '')}\n${SLOT_AUTHOR}`), 'question.slots[0].label', /label 必须是非空字符串/],
    ['acceptedAnswers 为空数组', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '[]')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers', /不能为空数组/],
    ['acceptedAnswers 是字符串', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '"合成别名一"')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers', /必须是非空字符串数组/],
    ['acceptedAnswers 是 null', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', 'null')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers', /必须是非空字符串数组/],
    ['acceptedAnswers 缺字段', questionYaml(`${SLOT_READER.replace('\n      acceptedAnswers: ["合成别名一", "合成别名二"]', '')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers', /必须是非空字符串数组/],
    ['acceptedAnswers 含数字', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '["合成别名一", 2]')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers[1]', /每一项都必须是非空字符串/],
    ['acceptedAnswers 含空串', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '["合成别名一", ""]')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers[1]', /每一项都必须是非空字符串/],
    ['acceptedAnswers 含空白串', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '["   "]')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers[0]', /每一项都必须是非空字符串/],
    ['acceptedAnswers 含 null', questionYaml(`${SLOT_READER.replace('["合成别名一", "合成别名二"]', '[null]')}\n${SLOT_AUTHOR}`), 'question.slots[0].acceptedAnswers[0]', /每一项都必须是非空字符串/],
    ['question 多余字段', `question:\n  prompt: "合成问题"\n  hint: "多余"\n  slots:\n${SLOT_READER}\n${SLOT_AUTHOR}`, 'question.hint', /question 不支持字段「hint」/],
    ['question 是字符串', 'question: "合成问题"', 'question', /question 必须是包含 prompt 与 slots 的对象/],
    ['question 是数组', 'question:\n  - "合成问题"', 'question', /question 必须是包含 prompt 与 slots 的对象/],
  ];
  for (const [name, extra, field, pattern] of cases) {
    const result = await loadFixture({ 'chapters/x.md': chapterWith(extra) });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/chapters/x.md', field, pattern);
  }
});

// ───────────────────────────── theme / seasonEffect / 关系 ─────────────────────────────

test('theme：非空字符串通过；空/空白/非字符串被拒绝；timeline.themes 只含有实际条目的主题', async () => {
  for (const [extra, ok, pattern] of [
    ['theme: ""', false, /theme 必须是非空字符串/],
    ['theme: "   "', false, /theme 必须是非空字符串/],
    ['theme: 123', false, /theme 必须是非空字符串/],
    ['theme: ["主题"]', false, /theme 必须是非空字符串/],
    ['theme: true', false, /theme 必须是非空字符串/],
    ['theme: null', true, null],
  ]) {
    const result = await loadFixture({ 'timeline/x.md': timelineWith(extra) });
    assert.equal(result.ok, ok, `${extra} → ${errorLines(result).join('\n')}`);
    if (!ok) expectIssue(result, 'content/timeline/x.md', 'theme', pattern);
    else assert.equal(result.entriesBySlug.get('x').theme, null);
  }

  const result = await loadFixture({
    'timeline/t1.md': md('title: "一"\ndate: 2023\nsummary: "合成"\ntheme: "主题乙"'),
    'timeline/t2.md': md('title: "二"\ndate: 2024-01-01\nsummary: "合成"'),
    'timeline/t3.md': md('title: "三"\ndate: 2024-02-01\nsummary: "合成"\ntheme: "主题甲"'),
    'timeline/t4.md': md('title: "四"\ndate: 2024-03-01\ndateEnd: 2024-03-02\nsummary: "合成"\ntheme: "主题乙"'),
    'timeline/t5.md': md('title: "五"\ndateLabel: "合成待补标签"\norder: 1\nsummary: "合成"\ntheme: "主题甲"'),
    'chapters/only-chapter-theme.md': md('title: "仅章节主题"\ntheme: "仅章节出现的主题"', '正文。'),
  });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  assert.deepEqual(result.timeline.themes.map((theme) => ({ name: theme.name, id: theme.id })), [
    { name: '主题乙', id: 'theme-1' },
    { name: '主题甲', id: 'theme-2' },
  ]);
  const themeB = result.timeline.themes[0];
  const themeA = result.timeline.themes[1];
  assert.deepEqual(themeB.entries.map((entry) => entry.slug), ['t1', 't4']);
  assert.deepEqual(themeA.entries.map((entry) => entry.slug), ['t3', 't5']);
  // entries 是同一批节点引用；主题列表只包含时间线节点，不包含正文
  assert.equal(themeB.entries[0], result.entriesBySlug.get('t1'));
  assert.equal(themeA.entries[1], result.entriesBySlug.get('t5'));
  assert.equal(result.timeline.themes.some((theme) => theme.name === '仅章节出现的主题'), false);
  assert.equal(result.chaptersBySlug.get('only-chapter-theme').theme, '仅章节出现的主题');
  // 年份来自结构化日期且去重升序；t5(dateLabel) 不产生年份
  assert.deepEqual(result.timeline.years, [
    { label: '2023', id: 'year-2023' },
    { label: '2024', id: 'year-2024' },
  ]);
  // 展示顺序：t1、t2、t3、t4 为互不相交的单条簇，t5 在 undated
  assert.deepEqual(
    result.timeline.datedClusters.flatMap((cluster) => cluster.entries.map((entry) => entry.slug)),
    ['t1', 't2', 't3', 't4'],
  );
  assert.deepEqual(result.timeline.undated.map((entry) => entry.slug), ['t5']);
});

test('seasonEffect：仅章节可用，只接受 none / snow，缺省 none', async () => {
  for (const [extra, expected] of [
    ['', 'none'],
    ['seasonEffect: none', 'none'],
    ['seasonEffect: snow', 'snow'],
  ]) {
    const result = await loadFixture({ 'chapters/x.md': chapterWith(extra) });
    assert.equal(result.ok, true, `${extra}：${errorLines(result).join('\n')}`);
    assert.equal(result.chaptersBySlug.get('x').seasonEffect, expected);
  }
  for (const extra of ['seasonEffect: rain', 'seasonEffect: SNOW', 'seasonEffect: true', 'seasonEffect: 1', 'seasonEffect: ""', 'seasonEffect: null']) {
    const result = await loadFixture({ 'chapters/x.md': chapterWith(extra) });
    assert.equal(result.ok, false, extra);
    expectIssue(result, 'content/chapters/x.md', 'seasonEffect', /只能是 none 或 snow/);
  }
  for (const value of ['none', 'snow']) {
    const result = await loadFixture({ 'timeline/x.md': timelineWith(`seasonEffect: ${value}`) });
    assert.equal(result.ok, false, value);
    expectIssue(result, 'content/timeline/x.md', 'seasonEffect', /seasonEffect 仅章节可设置/);
  }
});

test('关系字段：chapter / timelineRef 必须指向现存文件；正文不复制进节点；互链不要求对称', async () => {
  const result = await loadFixture({
    'timeline/node-a.md': md('title: "节点甲"\ndate: 2024-01-01\nchapter: guide'),
    'timeline/node-b.md': md('title: "节点乙"\ndate: 2024-02-01\nchapter: other\nsummary: "节点乙摘要"'),
    'timeline/node-c.md': md('title: "节点丙"\ndate: 2024-03-01\nchapter: "  guide  "\nsummary: "带空格的引用"'),
    'timeline/node-null.md': md('title: "节点空引用"\ndate: 2024-04-01\nchapter: null\nsummary: "合成"'),
    'chapters/guide.md': md('title: "合成章节：指南"', 'CHAPTER_BODY_SENTINEL_UNIQUE 章节正文不应出现在时间线节点模型中。'),
    'chapters/other.md': md('title: "合成章节：其他"\ntimelineRef: node-b', '另一段合成章节正文。'),
    'chapters/ref-null.md': md('title: "空引用章节"\ntimelineRef: null', '合成正文。'),
  });
  assert.equal(result.ok, true, errorLines(result).join('\n'));
  const nodeA = result.entriesBySlug.get('node-a');
  assert.equal(nodeA.chapterSlug, 'guide');
  assert.equal(nodeA.chapterTitle, '合成章节：指南');
  assert.equal(nodeA.summary, null);
  assert.equal(nodeA.bodyHtml, null);
  assert.equal(JSON.stringify(nodeA).includes('CHAPTER_BODY_SENTINEL_UNIQUE'), false);
  assert.equal(result.entriesBySlug.get('node-c').chapterSlug, 'guide');
  assert.equal(result.entriesBySlug.get('node-null').chapterSlug, null);
  assert.equal(result.chaptersBySlug.get('guide').timelineRef, null);
  assert.equal(result.chaptersBySlug.get('other').timelineRef, 'node-b');
  assert.equal(result.chaptersBySlug.get('ref-null').timelineRef, null);

  // 指向不存在的目标
  const missingChapter = await loadFixture({
    'timeline/x.md': md('title: "节点"\ndate: 2024-01-01\nsummary: "合成"\nchapter: nope'),
  });
  assert.equal(missingChapter.ok, false);
  expectIssue(missingChapter, 'content/timeline/x.md', 'chapter', /不存在的章节「nope」/);
  const missingTimeline = await loadFixture({
    'chapters/x.md': md('title: "章节"\ntimelineRef: nope', '正文。'),
  });
  assert.equal(missingTimeline.ok, false);
  expectIssue(missingTimeline, 'content/chapters/x.md', 'timelineRef', /不存在的时间线节点「nope」/);

  // 类型错误
  for (const [value, pattern] of [['123', /必须是非空字符串/], ['""', /必须是非空字符串/], ['"   "', /必须是非空字符串/], ['[]', /必须是非空字符串/]]) {
    const badTimeline = await loadFixture({ 'timeline/x.md': timelineWith(`chapter: ${value}`) });
    assert.equal(badTimeline.ok, false, `chapter: ${value}`);
    expectIssue(badTimeline, 'content/timeline/x.md', 'chapter', pattern);
    const badChapter = await loadFixture({ 'chapters/x.md': chapterWith(`timelineRef: ${value}`) });
    assert.equal(badChapter.ok, false, `timelineRef: ${value}`);
    expectIssue(badChapter, 'content/chapters/x.md', 'timelineRef', pattern);
  }

  // 目标文件存在但自身有错：路由仍存在，不应把引用误报成“不存在”
  const brokenTarget = await loadFixture({
    'timeline/x.md': md('title: "节点"\ndate: 2024-01-01\nsummary: "合成"\nchapter: broken'),
    'chapters/broken.md': md('title: "有问题的章节"', ''),
  });
  assert.equal(brokenTarget.ok, false);
  expectIssue(brokenTarget, 'content/chapters/broken.md', 'body', /章节必须有非空 Markdown 正文/);
  expectNoIssue(brokenTarget, 'content/timeline/x.md', 'chapter');
});

// ───────────────────────────── 正文 / 链接 / frontmatter 格式 ─────────────────────────────

test('Markdown 正文接入：坏链接与危险链接报错；原始 HTML 转义；合法站内链接通过；空正文为 null', async () => {
  const badTimeline = await loadFixture({
    'timeline/x.md': md('title: "合成节点"\ndate: 2024-01-01\nsummary: "合成"', '见 [坏链接](/chapters/nope/)。'),
  });
  assert.equal(badTimeline.ok, false);
  const bad = expectIssue(badTimeline, 'content/timeline/x.md', 'body', /\/chapters\/nope\//);
  assert.match(bad.message, /不存在/);

  const badChapter = await loadFixture({
    'chapters/x.md': md('title: "合成章节"', '[危险](javascript:alert(1)) 与 ![外链图](https://example.com/x.png)'),
  });
  assert.equal(badChapter.ok, false);
  const chapterMessages = badChapter.errors.filter((error) => error.file === 'content/chapters/x.md' && error.field === 'body');
  assert.ok(chapterMessages.some((error) => /不允许的链接协议「javascript:」/.test(error.message)));
  assert.ok(chapterMessages.some((error) => /正文图片只允许引用/.test(error.message)));

  const good = await loadFixture({
    'timeline/known.md': md('title: "已知节点"\ndate: 2024-01-01\nsummary: "合成"'),
    'timeline/src.md': md(
      'title: "有正文的节点"\ndate: 2024-02-01',
      '<b>原始标签应被转义</b>\n\n[已知节点](/timeline/known/) 与 ![合成图](/media/photo.jpg)',
    ),
    'chapters/x.md': md('title: "合成章节"', '<script>alert("x")</script>\n\n回到 [已知节点](/timeline/known/)。'),
    'chapters/empty-body.md': md('title: "空白正文"', '   \n\t\n'),
  });
  // empty-body 应报错；其余合法内容不因转义而报错
  assert.equal(good.ok, false);
  assert.deepEqual(errorFields(good), ['content/chapters/empty-body.md::body']);
  expectNoIssue(good, 'content/timeline/src.md', 'body');
  expectNoIssue(good, 'content/chapters/x.md', 'body');

  // 单独验证转义后的渲染结果
  const htmlOnly = await loadFixture({
    'timeline/src.md': md('title: "节点"\ndate: 2024-01-01\nsummary: "合成"', '<b>原始标签</b>'),
    'chapters/x.md': md('title: "合成章节"', '<script>alert("x")</script>\n\n回到 [时间线](/timeline/)。'),
  });
  assert.equal(htmlOnly.ok, true, errorLines(htmlOnly).join('\n'));
  const timelineHtml = htmlOnly.entriesBySlug.get('src').bodyHtml;
  assert.equal(/<b>/.test(timelineHtml), false);
  assert.match(timelineHtml, /&lt;b&gt;原始标签&lt;\/b&gt;/);
  const chapterHtml = htmlOnly.chaptersBySlug.get('x').bodyHtml;
  assert.equal(/<script/i.test(chapterHtml), false);
  assert.match(chapterHtml, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.match(chapterHtml, /href="\/timeline\/"/);

  // 只有空白正文的时间线：bodyHtml 为 null（不渲染空正文区域），仍可凭 summary 通过
  const blankTimeline = await loadFixture({
    'timeline/x.md': md('title: "节点"\ndate: 2024-01-01\nsummary: "合成摘要"', '   \n\n\t'),
  });
  assert.equal(blankTimeline.ok, true, errorLines(blankTimeline).join('\n'));
  assert.equal(blankTimeline.entriesBySlug.get('x').bodyHtml, null);
});

test('frontmatter 格式：BOM/CRLF、结束行 ...、未加引号的日期字符串可解析；缺失/非映射/坏 YAML 报错', async () => {
  const bomCrlf = await loadFixture({
    'timeline/x.md': '\uFEFF---\r\ntitle: "合成节点"\r\ndate: 2024-01-01\r\nsources: nope\r\n---\r\n\r\n正文（合成）。\r\n',
  });
  // 未知字段 sources 被拒绝，但 frontmatter 本身应被正确解析（而不是报缺少 frontmatter）
  expectIssue(bomCrlf, 'content/timeline/x.md', 'sources', /未知字段「sources」/);
  expectNoIssue(bomCrlf, 'content/timeline/x.md', 'frontmatter');

  const bomCrlfGood = await loadFixture({
    'timeline/x.md': '\uFEFF---\r\ntitle: "合成节点"\r\ndate: 2024-01-01\r\nsummary: "合成摘要"\r\n---\r\n\r\n正文（合成）。\r\n',
  });
  assert.equal(bomCrlfGood.ok, true, errorLines(bomCrlfGood).join('\n'));
  assert.equal(bomCrlfGood.entriesBySlug.get('x').title, '合成节点');
  assert.match(bomCrlfGood.entriesBySlug.get('x').bodyHtml, /正文（合成）。/);

  const dotEnd = await loadFixture({
    'timeline/x.md': '---\ntitle: "合成节点"\ndate: 2024-01-01\nsummary: "合成摘要"\n...\n\n正文（合成）。\n',
  });
  assert.equal(dotEnd.ok, true, errorLines(dotEnd).join('\n'));
  assert.equal(dotEnd.entriesBySlug.get('x').date, '2024-01-01');

  const formats = [
    ['没有 frontmatter', '# 只有正文\n\n这不是 frontmatter。', /缺少有效的 YAML frontmatter/],
    ['frontmatter 是数组', '---\n- a\n- b\n---\n\n正文', /必须是非空的键值映射/],
    ['frontmatter 是纯文本', '---\njust some text\n---\n\n正文', /必须是非空的键值映射/],
    ['缺少结束分隔行', '---\ntitle: "合成节点"\ndate: 2024-01-01\n正文没有结束行', /缺少有效的 YAML frontmatter/],
    ['空 frontmatter', '---\n---\n\n正文', /缺少有效的 YAML frontmatter/],
    ['YAML 语法错误', '---\ntitle: "没有闭合的引号\ndate: 2024-01-01\n---\n\n正文', /YAML 解析失败/],
  ];
  for (const [name, source, pattern] of formats) {
    const result = await loadFixture({ 'timeline/x.md': source });
    assert.equal(result.ok, false, name);
    expectIssue(result, 'content/timeline/x.md', 'frontmatter', pattern);
  }
});

test('错误汇总：一次构建列出多个文件、多个字段的问题，文件路径相对且清晰可定位', async () => {
  const result = await loadFixture({
    'timeline/broken-a.md': md(
      'date: 2026-13\nfoo: "未知"\ncover: media/missing.webp\naudioKind: voice\nsummary: ""',
      '[坏链接](/routes/does-not-exist/)',
    ),
    'timeline/order-a.md': md('title: "重叠甲"\ndate: 2024-01\ndateEnd: 2024-03\nsummary: "合成"'),
    'timeline/order-b.md': md('title: "重叠乙"\ndate: 2024-02\ndateEnd: 2024-04\nsummary: "合成"'),
    'timeline/label.md': md('title: "待补"\ndateLabel: "合成标签"\nsummary: "合成"'),
    'chapters/broken-chapter.md': md(
      'seasonEffect: rain\nquestion:\n  prompt: ""\n  slots: []\nbar: "未知"\nquestionX: 1',
      '   ',
    ),
  });
  assert.equal(result.ok, false);
  assert.equal(result.timeline, null);
  assert.equal(result.entriesBySlug, null);
  assert.equal(result.chaptersBySlug, null);
  const lines = errorLines(result).join('\n');

  // 第一个文件：title、date、foo、coverAlt、cover、audio 相关、summary/正文至少一项、正文链接
  expectIssue(result, 'content/timeline/broken-a.md', 'title', /缺少必填字段 title/);
  expectIssue(result, 'content/timeline/broken-a.md', 'date', /格式无效|不存在/);
  expectIssue(result, 'content/timeline/broken-a.md', 'foo', /未知字段/);
  expectIssue(result, 'content/timeline/broken-a.md', 'coverAlt', /必须同时提供 coverAlt/);
  expectIssue(result, 'content/timeline/broken-a.md', 'cover', /不存在/);
  expectIssue(result, 'content/timeline/broken-a.md', 'body', /\/routes\/does-not-exist\//);
  expectIssue(result, 'content/timeline/broken-a.md', 'audioKind', /需要与 audio 一起使用/);
  // 坏链接在渲染结果里退化为文字，bodyHtml 仍非空，因此不会再报“summary/正文/chapter 至少一项”

  // 重叠的两个条目：都缺 order；待补组缺 order
  expectIssue(result, 'content/timeline/order-a.md', 'order', /必须提供整数 order/);
  expectIssue(result, 'content/timeline/order-b.md', 'order', /必须提供整数 order/);
  expectIssue(result, 'content/timeline/label.md', 'order', /时间待补.*必须提供整数 order/);

  // 章节：多个字段 + 未知字段 + 空正文
  expectIssue(result, 'content/chapters/broken-chapter.md', 'title', /缺少必填字段 title/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'body', /章节必须有非空 Markdown 正文/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'seasonEffect', /只能是 none 或 snow/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'question.prompt', /必须是非空字符串/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'question.slots', /恰好包含两个槽位/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'bar', /未知字段/);
  expectIssue(result, 'content/chapters/broken-chapter.md', 'questionX', /未知字段/);

  // 路径都是逻辑相对路径，不含仓库绝对路径或盘符
  for (const error of result.errors) {
    assert.equal(error.file.startsWith('content/'), true, `错误路径应为 content/... 相对路径：${error.file}`);
    assert.equal(/^[A-Za-z]:|\\\\/.test(error.file), false);
  }
  for (const snippet of ['content/timeline/broken-a.md', 'content/timeline/order-b.md', 'content/chapters/broken-chapter.md']) {
    assert.match(lines, new RegExp(snippet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});
