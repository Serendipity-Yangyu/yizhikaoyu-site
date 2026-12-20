// 页面模板入口（开发2）。docs/build-contract.md 第 3 节规定的 4 个同步导出：
//   renderHome(model) / renderTimeline(model) / renderTimelineEntry(model) / renderChapter(model)
// 每个函数都返回以 <!DOCTYPE html> 开头的完整 HTML 文档字符串。
//
// 设计边界：
// - 只读 model，不读取文件、不访问网络、不写任何状态。
// - 所有普通文本经 components.mjs 的 esc()/attr()；bodyHtml 已是安全渲染结果，原样插入。
// - 可选字段 null / 空数组：对应区块整体省略，不输出空图片框、空题注、空播放器或空年份/主题入口。
// - 问题门控只属于 chapter.question；Entry.question 本轮为 null，本模板在节点页忽略它。

import {
  DEFAULT_EMPTY_MESSAGE,
  DEFAULT_SITE_NAME,
  attr,
  audioBlock,
  chapterPath,
  displayDate,
  emptyMessageOf,
  entryRow,
  esc,
  galleryBlock,
  list,
  pageDocument,
  present,
  questionBlock,
  siteNameOf,
  text,
  timelinePath,
} from './components.mjs';

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

function asObject(value) {
  return value && typeof value === 'object' ? value : {};
}

function safeModel(model) {
  const safe = asObject(model);
  return {
    ...safe,
    site: asObject(safe.site),
    page: asObject(safe.page),
    timeline: asObject(safe.timeline),
  };
}

/** 时间线顺序：datedClusters 按簇顺序、簇内按已排好的顺序，再接 undated。 */
function flattenEntries(timeline) {
  const entries = [];
  for (const cluster of list(timeline?.datedClusters)) {
    for (const entry of list(cluster?.entries)) {
      if (entry && typeof entry === 'object') entries.push(entry);
    }
  }
  for (const entry of list(timeline?.undated)) {
    if (entry && typeof entry === 'object') entries.push(entry);
  }
  return entries;
}

/** 年份入口：只保留有 id/label 的项，按 id 去重并保留 model 顺序。 */
function cleanYears(timeline) {
  const seen = new Set();
  const years = [];
  for (const item of list(timeline?.years)) {
    if (!item || typeof item !== 'object') continue;
    const id = present(item.id) ? item.id.trim() : '';
    const labelText = present(item.label) ? item.label.trim() : '';
    if (!id || !labelText || seen.has(id)) continue;
    seen.add(id);
    years.push({ id, label: labelText });
  }
  return years;
}

/** 主题入口：只保留有名称、有 id 且 entries 非空的项（不输出空主题）。 */
function cleanThemes(timeline) {
  const seen = new Set();
  const themes = [];
  for (const item of list(timeline?.themes)) {
    if (!item || typeof item !== 'object' || !present(item.name)) continue;
    const id = present(item.id) ? item.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const entries = list(item.entries).filter((entry) => entry && typeof entry === 'object');
    if (!entries.length) continue;
    seen.add(id);
    themes.push({ id, name: item.name, entries });
  }
  return themes;
}

function slugForId(value) {
  return String(value).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

/* ------------------------------------------------------------------ */
/* 首页                                                                */
/* ------------------------------------------------------------------ */

/** 封面的「翻阅索引」：只列出真实存在的年份与有篇章的主题；链接到时间线页内锚点。 */
function renderHomeIndex(years, themes) {
  const lines = [
    '<aside class="cover__index" aria-labelledby="cover-index-title">',
    '  <div class="cover__index-head">',
    '    <h2 class="cover__index-title" id="cover-index-title">翻阅索引</h2>',
    '    <span class="cover__index-rule" aria-hidden="true"></span>',
    '  </div>',
  ];
  if (years.length) {
    lines.push(
      '  <div class="toc-group">',
      '    <h3 class="toc-group__label" id="toc-years-title">按年份</h3>',
      '    <ul class="toc-list" role="list" aria-labelledby="toc-years-title">',
    );
    for (const year of years) {
      lines.push(
        `      <li><a class="toc-link" href="/timeline/#${encodeURIComponent(year.id)}"><span class="toc-link__text">${esc(year.label)}</span><span class="toc-link__arrow" aria-hidden="true">→</span></a></li>`,
      );
    }
    lines.push('    </ul>', '  </div>');
  }
  if (themes.length) {
    lines.push(
      '  <div class="toc-group">',
      '    <h3 class="toc-group__label" id="toc-themes-title">按主题</h3>',
      '    <ul class="toc-list" role="list" aria-labelledby="toc-themes-title">',
    );
    for (const theme of themes) {
      lines.push(
        `      <li><a class="toc-link" href="/timeline/#${encodeURIComponent(theme.id)}"><span class="toc-link__text">${esc(theme.name)}</span><span class="toc-link__arrow" aria-hidden="true">→</span></a></li>`,
      );
    }
    lines.push('    </ul>', '  </div>');
  }
  lines.push('</aside>');
  return lines.join('\n');
}

/** 首页「时间线近页」：取时间线顺序中最后 4 条（含 undated），按原顺序展示，不改写内容。 */
function renderHomeRecent(entries) {
  const recent = entries.slice(-4);
  return [
    '<section class="home-recent wrap" aria-labelledby="recent-title">',
    '  <header class="section-head">',
    '    <div class="section-head__main">',
    '      <p class="eyebrow"><span class="eyebrow__rule" aria-hidden="true"></span><span>近页</span></p>',
    '      <h2 class="section-head__title" id="recent-title">时间线近页</h2>',
    '    </div>',
    '    <p class="section-head__note">从最近的几页读起，或者翻到完整的时间线。</p>',
    '  </header>',
    '  <ol class="recent-list" role="list">',
    recent.map((entry) => `<li class="recent-item">\n${entryRow(entry)}\n</li>`).join('\n'),
    '  </ol>',
    '  <p class="home-recent__more"><a class="button button--ghost" href="/timeline/"><span>查看完整时间线</span><span class="button__arrow" aria-hidden="true">→</span></a></p>',
    '</section>',
  ].join('\n');
}

function renderEmptyState(messageId, message) {
  return [
    `<section class="empty-state wrap" aria-labelledby="${messageId}">`,
    '  <p class="eyebrow"><span class="eyebrow__rule" aria-hidden="true"></span><span>留白</span></p>',
    `  <h2 class="empty-state__title" id="${messageId}">${esc(message)}</h2>`,
    '  <div class="empty-state__mark" aria-hidden="true"><span></span></div>',
    '</section>',
  ].join('\n');
}

export function renderHome(model) {
  const safe = safeModel(model);
  const site = safe.site;
  const timeline = safe.timeline;
  const entries = flattenEntries(timeline);
  const hasContent = entries.length > 0;
  const heading = present(site.title) ? site.title : present(site.name) ? site.name : DEFAULT_SITE_NAME;
  const overline = present(site.name) && site.name.trim() !== heading.trim() ? site.name : '';
  const intro = present(site.intro) ? site.intro : '';
  const description = present(site.description) ? site.description : '';
  const descriptionTrim = description.trim();
  const showDescription =
    Boolean(description) &&
    descriptionTrim !== intro.trim() &&
    descriptionTrim !== heading.trim() &&
    descriptionTrim !== overline.trim();
  const years = cleanYears(timeline);
  const themes = cleanThemes(timeline);
  const hasIndex = hasContent && (years.length > 0 || themes.length > 0);

  const cover = [
    `<section class="cover${hasIndex ? ' cover--with-index' : ''}" aria-labelledby="home-title">`,
    '  <div class="cover__inner wrap">',
    '    <div class="cover__main">',
    '      <p class="eyebrow cover__eyebrow"><span class="seal" aria-hidden="true">卷首</span><span>个人故事档案</span></p>',
    overline ? `      <p class="cover__name">${esc(overline)}</p>` : '',
    `      <h1 class="cover__title" id="home-title" tabindex="-1">${esc(heading)}</h1>`,
    '      <div class="cover__rule" aria-hidden="true"><span></span></div>',
    intro ? `      <p class="cover__intro">${esc(intro)}</p>` : '',
    showDescription ? `      <p class="cover__desc">${esc(description)}</p>` : '',
    '      <div class="cover__actions">',
    '        <a class="button cover__cta" href="/timeline/"><span>进入时间线</span><span class="button__arrow" aria-hidden="true">→</span></a>',
    '      </div>',
    '    </div>',
    hasIndex ? renderHomeIndex(years, themes) : '',
    '  </div>',
    '</section>',
  ].filter(Boolean).join('\n');

  const below = hasContent
    ? renderHomeRecent(entries)
    : renderEmptyState('empty-title', emptyMessageOf(site));
  const content = [cover, below].join('\n');

  return pageDocument({
    model: safe,
    type: 'home',
    content,
    titleFallback: heading,
  });
}

/* ------------------------------------------------------------------ */
/* 时间线索引                                                          */
/* ------------------------------------------------------------------ */

/**
 * 生成时间线视图所需的稳定 id 与分组：
 * - 保留 datedClusters 顺序；相邻簇若最早 startYear 相同则共用同一个年份区块（顺序不变）。
 * - 年份区块优先使用 model.timeline.years 中相同 label 的 id，保证跳转链接指向真实节点。
 * - model.timeline.years 中未被分组使用的年份 id 会得到列表顶部的兜底锚点，链接不悬空。
 * - 主题区块使用 model.timeline.themes 的 id；空主题不输出。
 */
function buildTimelineView(timeline) {
  const usedIds = new Set([
    'top',
    'main',
    'home-title',
    'timeline-title',
    'story-title',
    'recent-title',
    'empty-title',
    'cover-index-title',
    'toc-years-title',
    'toc-themes-title',
    'jumps-years-label',
    'jumps-themes-label',
    'question-prompt',
    'question-hint',
    'question-feedback',
  ]);
  const claim = (base) => {
    let candidate = base;
    let n = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${n}`;
      n += 1;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const years = cleanYears(timeline);
  const yearForLabel = new Map();
  for (const year of years) {
    if (!yearForLabel.has(year.label)) yearForLabel.set(year.label, year);
  }
  const claimedYearIds = new Set();
  const groups = [];

  for (const cluster of list(timeline?.datedClusters)) {
    const clusterEntries = list(cluster?.entries).filter((entry) => entry && typeof entry === 'object');
    if (!clusterEntries.length) continue;
    const yearNumbers = clusterEntries
      .map((entry) => entry.startYear)
      .filter((n) => typeof n === 'number' && Number.isFinite(n));
    const yearNumber = yearNumbers.length ? Math.min(...yearNumbers) : null;
    const key = yearNumber === null ? '__none__' : String(yearNumber);
    let group = groups.length ? groups[groups.length - 1] : null;
    if (!group || group.key !== key) {
      const labelText = yearNumber === null ? '其他篇章' : key;
      const matched = yearNumber === null ? null : yearForLabel.get(key) || null;
      let id;
      if (matched && !claimedYearIds.has(matched.id) && !usedIds.has(matched.id)) {
        id = claim(matched.id);
        claimedYearIds.add(matched.id);
      } else {
        id = claim(`year-${slugForId(yearNumber === null ? 'other' : key)}`);
      }
      group = { key, label: labelText, id, entries: [] };
      groups.push(group);
    }
    group.entries.push(...clusterEntries);
  }
  for (let index = 0; index < groups.length; index += 1) {
    groups[index].headingId = claim(`year-title-${index + 1}`);
  }

  const anchors = [];
  const linkableYears = [];
  for (const year of years) {
    if (claimedYearIds.has(year.id)) {
      linkableYears.push(year);
      continue;
    }
    if (usedIds.has(year.id)) continue;
    usedIds.add(year.id);
    anchors.push({ id: year.id });
    linkableYears.push(year);
  }

  const undated = list(timeline?.undated).filter((entry) => entry && typeof entry === 'object');
  const undatedId = undated.length ? claim('undated') : '';
  const undatedHeadingId = undated.length ? claim('undated-title') : '';

  const themes = [];
  list(timeline?.themes).forEach((theme, index) => {
    if (!theme || typeof theme !== 'object' || !present(theme.name)) return;
    const rawId = present(theme.id) ? theme.id.trim() : '';
    if (!rawId || themes.some((item) => item.modelId === rawId)) return;
    const themeEntries = list(theme.entries).filter((entry) => entry && typeof entry === 'object');
    if (!themeEntries.length) return;
    const id = usedIds.has(rawId) ? claim(`theme-${index + 1}`) : (usedIds.add(rawId), rawId);
    const headingId = claim(`theme-title-${themes.length + 1}`);
    themes.push({ modelId: rawId, id, headingId, name: theme.name, entries: themeEntries });
  });
  const themesTitleId = themes.length ? claim('themes-title') : '';

  return { groups, anchors, undated, undatedId, undatedHeadingId, linkableYears, themes, themesTitleId };
}

function renderTimelineHeader(site) {
  return [
    '<header class="page-head wrap">',
    `  <p class="eyebrow"><span class="seal" aria-hidden="true">目录</span><span>${esc(siteNameOf(site))}</span><span class="eyebrow__rule" aria-hidden="true"></span><span class="eyebrow__soft">故事索引</span></p>`,
    '  <h1 class="page-head__title" id="timeline-title" tabindex="-1">时间线</h1>',
    present(site.description) ? `  <p class="page-head__lead">${esc(site.description)}</p>` : '',
    '</header>',
  ].filter(Boolean).join('\n');
}

function renderJumpNav(view) {
  const years = view.linkableYears;
  const themes = view.themes;
  if (!years.length && !themes.length) return '';
  const lines = [
    '<nav class="jumps" aria-label="时间线快捷索引">',
    '  <div class="jumps__inner wrap">',
  ];
  if (years.length) {
    lines.push(
      '    <div class="jumps__group">',
      '      <span class="jumps__label" id="jumps-years-label">年份</span>',
      '      <ul class="jumps__list" role="list" aria-labelledby="jumps-years-label">',
    );
    for (const year of years) {
      lines.push(`        <li><a href="#${encodeURIComponent(year.id)}">${esc(year.label)}</a></li>`);
    }
    lines.push('      </ul>', '    </div>');
  }
  if (themes.length) {
    lines.push(
      '    <div class="jumps__group">',
      '      <span class="jumps__label" id="jumps-themes-label">主题</span>',
      '      <ul class="jumps__list" role="list" aria-labelledby="jumps-themes-label">',
    );
    for (const theme of themes) {
      lines.push(`        <li><a href="#${encodeURIComponent(theme.id)}">${esc(theme.name)}</a></li>`);
    }
    lines.push('      </ul>', '    </div>');
  }
  lines.push(
    '    <a class="jumps__top" href="#top"><span>回到顶部</span><span aria-hidden="true">↑</span></a>',
    '  </div>',
    '</nav>',
  );
  return lines.join('\n');
}

function renderTimelineGroup(group) {
  const items = group.entries
    .map((entry) => `<li class="timeline-item">\n${entryRow(entry)}\n</li>`)
    .join('\n');
  return [
    `<section class="year-block" id="${attr(group.id)}" aria-labelledby="${attr(group.headingId)}">`,
    '  <header class="year-block__head">',
    `    <h2 class="year-block__year year-block__year--num" id="${attr(group.headingId)}">${esc(group.label)}</h2>`,
    '    <span class="year-block__rule" aria-hidden="true"></span>',
    '  </header>',
    '  <div class="year-block__body">',
    '    <ol class="timeline-list" role="list">',
    items,
    '    </ol>',
    '  </div>',
    '</section>',
  ].join('\n');
}

function renderThemes(view) {
  const lines = [
    `<section class="themes wrap" aria-labelledby="${attr(view.themesTitleId)}">`,
    '  <header class="section-head">',
    '    <div class="section-head__main">',
    '      <p class="eyebrow"><span class="eyebrow__rule" aria-hidden="true"></span><span>主题索引</span></p>',
    `      <h2 class="section-head__title" id="${attr(view.themesTitleId)}">按主题翻阅</h2>`,
    '    </div>',
    '    <p class="section-head__note">同一主题下的篇章，收在一起。</p>',
    '  </header>',
    '  <div class="theme-grid">',
  ];
  for (const theme of view.themes) {
    lines.push(`    <section class="theme-block" id="${attr(theme.id)}" aria-labelledby="${attr(theme.headingId)}">`);
    lines.push(
      `      <h3 class="theme-block__title" id="${attr(theme.headingId)}"><span class="theme-block__mark" aria-hidden="true"></span>${esc(theme.name)}</h3>`,
    );
    lines.push('      <ul class="theme-links" role="list">');
    for (const entry of theme.entries) {
      const date = displayDate(entry) || '时间待补';
      const inner = `<span class="theme-link__date">${esc(date)}</span><span class="theme-link__title">${esc(text(entry.title))}</span>`;
      if (present(entry.slug)) {
        lines.push(`        <li><a class="theme-link" href="${attr(timelinePath(entry.slug))}">${inner}</a></li>`);
      } else {
        lines.push(`        <li><span class="theme-link theme-link--plain">${inner}</span></li>`);
      }
    }
    lines.push('      </ul>', '    </section>');
  }
  lines.push('  </div>', '</section>');
  return lines.join('\n');
}

export function renderTimeline(model) {
  const safe = safeModel(model);
  const site = safe.site;
  const timeline = safe.timeline;
  const entries = flattenEntries(timeline);
  const header = renderTimelineHeader(site);
  const titleFallback = `时间线｜${siteNameOf(site)}`;

  if (!entries.length) {
    return pageDocument({
      model: safe,
      type: 'timeline',
      content: [header, renderEmptyState('empty-title', emptyMessageOf(site))].join('\n'),
      titleFallback,
    });
  }

  const view = buildTimelineView(timeline);
  const parts = [header, renderJumpNav(view)];

  const flow = [];
  if (view.anchors.length) {
    const anchors = view.anchors.map((anchor) => `<span class="anchor-fallback" id="${attr(anchor.id)}"></span>`).join('');
    flow.push(`<div class="anchor-fallbacks" aria-hidden="true">${anchors}</div>`);
  }
  for (const group of view.groups) flow.push(renderTimelineGroup(group));
  if (view.undated.length) {
    const items = view.undated
      .map((entry) => `<li class="timeline-item">\n${entryRow(entry)}\n</li>`)
      .join('\n');
    flow.push(
      [
        `<section class="year-block year-block--undated" id="${attr(view.undatedId)}" aria-labelledby="${attr(view.undatedHeadingId)}">`,
        '  <header class="year-block__head">',
        `    <h2 class="year-block__year year-block__year--text" id="${attr(view.undatedHeadingId)}">时间待补</h2>`,
        '    <span class="year-block__rule" aria-hidden="true"></span>',
        '  </header>',
        '  <div class="year-block__body">',
        '    <p class="year-block__note">这些篇章的日期还没有确定，先按次序放在这里。</p>',
        '    <ol class="timeline-list" role="list">',
        items,
        '    </ol>',
        '  </div>',
        '</section>',
      ].join('\n'),
    );
  }
  parts.push(`<div class="timeline-flow wrap">\n${flow.join('\n')}\n</div>`);
  if (view.themes.length) parts.push(renderThemes(view));
  parts.push(
    '<div class="flow-end wrap"><a class="to-top-link" href="#top"><span>回到顶部</span><span aria-hidden="true">↑</span></a></div>',
  );

  return pageDocument({
    model: safe,
    type: 'timeline',
    content: parts.join('\n'),
    titleFallback,
  });
}

/* ------------------------------------------------------------------ */
/* 阅读页（时间线节点 / 章节）公共片段                                  */
/* ------------------------------------------------------------------ */

function renderCrumbs() {
  return '<nav class="crumbs" aria-label="面包屑"><a class="crumb-link" href="/timeline/"><span aria-hidden="true">←</span><span>返回时间线</span></a></nav>';
}

function renderReadingHead({ site, sealLabel, title, date, theme, summary }) {
  const meta = [];
  if (date) meta.push(`<span class="reading__date">${esc(date)}</span>`);
  if (theme) meta.push(`<span class="tag"><span class="tag__mark" aria-hidden="true"></span>${esc(theme)}</span>`);
  return [
    '<header class="reading__head">',
    `  ${renderCrumbs()}`,
    `  <p class="eyebrow reading__eyebrow"><span class="seal" aria-hidden="true">${sealLabel}</span><span class="eyebrow__soft">${esc(siteNameOf(site))}</span></p>`,
    `  <h1 class="reading__title" id="story-title" tabindex="-1">${esc(title)}</h1>`,
    meta.length ? `  <p class="reading__meta">${meta.join('')}</p>` : '',
    summary ? `  <p class="reading__lead">${esc(summary)}</p>` : '',
    '</header>',
  ].filter(Boolean).join('\n');
}

function renderMissing(model, type) {
  const safe = safeModel(model);
  const site = safe.site;
  const isChapter = type === 'chapter';
  const sealLabel = isChapter ? '章节' : '记录';
  const title = isChapter ? '没有找到这一章' : '没有找到这篇记录';
  const content = [
    `<article class="reading reading--missing">`,
    renderReadingHead({
      site,
      sealLabel,
      title,
      date: '',
      theme: '',
      summary: '它可能还没有被公开，或者已经不在原来的位置了。',
    }),
    '  <footer class="reading__foot">',
    '    <a class="button" href="/timeline/"><span aria-hidden="true">←</span><span>回到时间线</span></a>',
    '  </footer>',
    '</article>',
  ].join('\n');
  return pageDocument({
    model: safe,
    type,
    content,
    titleFallback: `${title}｜${siteNameOf(site)}`,
  });
}

/* ------------------------------------------------------------------ */
/* 时间线节点详情                                                      */
/* ------------------------------------------------------------------ */

export function renderTimelineEntry(model) {
  const safe = safeModel(model);
  const entry = safe.entry;
  if (!entry || typeof entry !== 'object') return renderMissing(safe, 'entry');
  const site = safe.site;
  const title = present(entry.title) ? entry.title : '未命名记录';
  const date = displayDate(entry);
  const theme = present(entry.theme) ? entry.theme : '';
  const summary = present(entry.summary) ? entry.summary : '';
  const prose = present(entry.bodyHtml) ? entry.bodyHtml : '';
  const gallery = galleryBlock(entry.images);
  const audio = audioBlock(entry.audio);
  // 节点页不渲染问题门控：本轮 question 仅章节支持（Entry.question 恒为 null）。
  const hasStory = Boolean(prose || gallery);
  const story = hasStory
    ? [
        '<div class="story-content">',
        prose ? `<div class="prose">\n${prose}\n</div>` : '',
        gallery,
        '</div>',
      ].filter(Boolean).join('\n')
    : '';

  let chapterCard = '';
  if (present(entry.chapterSlug)) {
    const chapterTitle = present(entry.chapterTitle) ? entry.chapterTitle : title;
    chapterCard = [
      '<aside class="chapter-card" aria-label="完整章节">',
      '  <p class="chapter-card__eyebrow"><span class="seal seal--ghost" aria-hidden="true">章</span><span>完整章节</span></p>',
      `  <a class="chapter-card__link" href="${attr(chapterPath(entry.chapterSlug))}">`,
      `    <span class="chapter-card__title">${esc(chapterTitle)}</span>`,
      '    <span class="chapter-card__cta"><span>去读完整章节</span><span class="chapter-card__arrow" aria-hidden="true">→</span></span>',
      '  </a>',
      '</aside>',
    ].join('\n');
  }

  const hasMiddle = Boolean(audio || story || chapterCard);
  const content = [
    `<article class="reading reading--entry${hasMiddle ? '' : ' reading--bare'}">`,
    renderReadingHead({ site, sealLabel: '记录', title, date, theme, summary }),
    audio,
    story,
    chapterCard,
    '  <footer class="reading__foot">',
    '    <a class="button button--ghost" href="/timeline/"><span aria-hidden="true">←</span><span>返回时间线</span></a>',
    '  </footer>',
    '</article>',
  ].filter(Boolean).join('\n');

  return pageDocument({
    model: safe,
    type: 'entry',
    content,
    titleFallback: `${title}｜${siteNameOf(site)}`,
  });
}

/* ------------------------------------------------------------------ */
/* 章节页                                                              */
/* ------------------------------------------------------------------ */

export function renderChapter(model) {
  const safe = safeModel(model);
  const chapter = safe.chapter;
  if (!chapter || typeof chapter !== 'object') return renderMissing(safe, 'chapter');
  const site = safe.site;
  const title = present(chapter.title) ? chapter.title : '未命名章节';
  const date = displayDate(chapter);
  const theme = present(chapter.theme) ? chapter.theme : '';
  const summary = present(chapter.summary) ? chapter.summary : '';
  const prose = present(chapter.bodyHtml) ? chapter.bodyHtml : '';
  const gallery = galleryBlock(chapter.images);
  const audio = audioBlock(chapter.audio);
  // 章节没有列表页，cover 作为正文开卷的题图呈现；它跟随正文一起受问题门控。
  const cover = chapter.cover && typeof chapter.cover === 'object' && present(chapter.cover.src)
    ? [
        '<figure class="chapter-cover">',
        `  <img class="figure__img" src="${attr(chapter.cover.src)}" alt="${attr(text(chapter.cover.alt))}" loading="lazy" decoding="async">`,
        '</figure>',
      ].join('\n')
    : '';
  const contentInner = [
    cover,
    prose ? `<div class="prose">\n${prose}\n</div>` : '',
    gallery,
  ].filter(Boolean).join('\n');
  const hasStory = Boolean(contentInner);

  // 问题门控只包住正文与配图；音频放在门控外，便于读者在答问前后自行播放。
  // 表单初始 hidden；site.js 初始化成功后才会隐藏正文并显示表单。
  const question = hasStory ? questionBlock(chapter.question) : '';
  const gated = Boolean(question);
  const story = hasStory
    ? gated
      ? [
          '<div class="story-scope" data-question-scope>',
          question,
          '<div class="story-content" data-question-content role="region" aria-label="正文" tabindex="-1">',
          contentInner,
          '</div>',
          '</div>',
        ].join('\n')
      : ['<div class="story-content">', contentInner, '</div>'].join('\n')
    : '';

  const related = safe.relatedEntry && typeof safe.relatedEntry === 'object' ? safe.relatedEntry : null;
  const relatedSlug = related && present(related.slug)
    ? related.slug
    : present(chapter.timelineRef)
      ? chapter.timelineRef
      : '';
  const relatedLink = present(relatedSlug)
    ? `    <a class="button button--ghost" href="${attr(timelinePath(relatedSlug))}"><span>查看对应时间线节点</span><span class="button__arrow" aria-hidden="true">→</span></a>`
    : '';

  const hasMiddle = Boolean(audio || story);
  const content = [
    `<article class="reading reading--chapter${hasMiddle ? '' : ' reading--bare'}">`,
    renderReadingHead({ site, sealLabel: '章节', title, date, theme, summary }),
    audio,
    story,
    '  <footer class="reading__foot">',
    '    <a class="button button--ghost" href="/timeline/"><span aria-hidden="true">←</span><span>返回时间线</span></a>',
    relatedLink,
    '  </footer>',
    '</article>',
  ].filter(Boolean).join('\n');

  return pageDocument({
    model: safe,
    type: 'chapter',
    content,
    titleFallback: `${title}｜${siteNameOf(site)}`,
    seasonEffect: chapter.seasonEffect === 'snow' ? 'snow' : 'none',
  });
}

export { DEFAULT_EMPTY_MESSAGE };
