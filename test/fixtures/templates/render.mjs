// 仅供自动化测试使用的「合成模板」，不是生产模板，也绝不会被生产构建读取。
// 实现 docs/build-contract.md 第 3 节的 4 个同步函数，返回完整 HTML 文档，
// 把模型中的关键字段放在带 data-* 标记的位置，便于集成测试断言“内容出现在正确的页面”。
// 这里故意不写 robots meta：用于验证生成器会为缺少它的页面自动补上 noindex。

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function doc(model, body) {
  const { site, page } = model;
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(page.title)}</title>`,
    '<link rel="stylesheet" href="/assets/site.css">',
    '</head>',
    `<body data-page-type="${esc(page.type)}" data-page-path="${esc(page.path)}">`,
    `<header><a href="/" data-link="home">${esc(site.name)}</a></header>`,
    body,
    '<script type="module" src="/assets/site.js"></script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function entryItem(entry) {
  return [
    `<li data-entry-slug="${esc(entry.slug)}" data-start-year="${entry.startYear === null ? '' : esc(entry.startYear)}">`,
    `<a href="/timeline/${esc(entry.slug)}/">${esc(entry.title)}</a>`,
    `<span data-field="date-display">${esc(entry.dateDisplay ?? '')}</span>`,
    entry.summary === null ? '' : `<p data-field="summary">${esc(entry.summary)}</p>`,
    entry.chapterSlug === null
      ? ''
      : `<a data-link="chapter" href="/chapters/${esc(entry.chapterSlug)}/">${esc(entry.chapterTitle ?? entry.chapterSlug)}</a>`,
    entry.cover === null ? '' : `<img data-role="thumb" src="${esc(entry.cover.src)}" alt="${esc(entry.cover.alt)}">`,
    '</li>',
  ].join('');
}

function imagesBlock(images) {
  return `<div data-block="images">${images
    .map(
      (image) =>
        `<figure><img src="${esc(image.src)}" alt="${esc(image.alt)}">${
          image.caption === null ? '' : `<figcaption>${esc(image.caption)}</figcaption>`
        }</figure>`,
    )
    .join('')}</div>`;
}

function audioBlock(audio) {
  return `<div data-block="audio" data-audio-kind="${esc(audio.kind)}"><audio controls preload="none" src="${esc(
    audio.src,
  )}"></audio><p data-field="audio-label">${esc(audio.label)}</p>${
    audio.textAlt === null ? '' : `<p data-field="audio-text-alt">${esc(audio.textAlt)}</p>`
  }</div>`;
}

function questionBlock(question) {
  return `<form data-block="question"><p data-field="question-prompt">${esc(question.prompt)}</p>${question.slots
    .map(
      (slot) =>
        `<label>${esc(slot.label)}<input type="text" name="${esc(slot.id)}" data-slot-id="${esc(slot.id)}"></label>`,
    )
    .join('')}<button type="submit">继续</button></form>`;
}

export function renderHome(model) {
  const { site, timeline } = model;
  const all = [...timeline.datedClusters.flatMap((cluster) => cluster.entries), ...timeline.undated];
  const preview = all.slice(-4);
  let body =
    `<main id="main"><h1 tabindex="-1">${esc(site.title)}</h1>` +
    `<p data-site="intro">${esc(site.intro)}</p><p data-site="description">${esc(site.description)}</p>` +
    '<a data-link="enter-timeline" href="/timeline/">进入时间线</a>';
  if (preview.length > 0) {
    body += `<section data-block="home-preview"><h2>最近的故事</h2><ul>${preview.map(entryItem).join('')}</ul></section>`;
  }
  body += '</main>';
  return doc(model, body);
}

export function renderTimeline(model) {
  const { site, timeline } = model;
  const total = timeline.undated.length + timeline.datedClusters.reduce((sum, cluster) => sum + cluster.entries.length, 0);
  let body = '<main id="main"><h1 tabindex="-1">时间线</h1><a data-link="back-home" href="/">返回首页</a>';
  if (total === 0) {
    body += `<p data-empty="timeline">${esc(site.emptyMessage)}</p>`;
    return doc(model, `${body}</main>`);
  }
  if (timeline.years.length > 0) {
    body += `<nav data-block="years"><h2>年份</h2>${timeline.years
      .map((year) => `<a data-year-link href="#${esc(year.id)}">${esc(year.label)}</a>`)
      .join(' ')}</nav><div data-year-anchors>${timeline.years
      .map((year) => `<span id="${esc(year.id)}"></span>`)
      .join('')}</div>`;
  }
  if (timeline.themes.length > 0) {
    body += `<nav data-block="themes"><h2>主题</h2>${timeline.themes
      .map((theme) => `<a data-theme-link href="#${esc(theme.id)}">${esc(theme.name)}</a>`)
      .join(' ')}</nav>`;
    for (const theme of timeline.themes) {
      body += `<section id="${esc(theme.id)}" data-theme-list="${esc(theme.name)}"><h3>${esc(theme.name)}</h3>${theme.entries
        .map((entry) => `<a data-theme-entry href="/timeline/${esc(entry.slug)}/">${esc(entry.title)}</a>`)
        .join(' ')}</section>`;
    }
  }
  body += `<div data-block="dated"><ol data-group="dated">${timeline.datedClusters
    .map(
      (cluster, index) =>
        `<li data-cluster="${index}"><ol>${cluster.entries.map(entryItem).join('')}</ol></li>`,
    )
    .join('')}</ol></div>`;
  if (timeline.undated.length > 0) {
    body += `<section data-block="undated"><h2>时间待补</h2><ol data-group="undated">${timeline.undated
      .map(entryItem)
      .join('')}</ol></section>`;
  }
  body += '</main>';
  return doc(model, body);
}

export function renderTimelineEntry(model) {
  const { entry } = model;
  if (!entry) throw new Error('renderTimelineEntry 需要 entry');
  let body = `<main id="main"><h1 tabindex="-1">${esc(entry.title)}</h1><a data-link="back-timeline" href="/timeline/">返回时间线</a>`;
  if (entry.dateDisplay !== null) body += `<p data-field="date-display">${esc(entry.dateDisplay)}</p>`;
  if (entry.summary !== null) body += `<p data-field="summary">${esc(entry.summary)}</p>`;
  if (entry.cover !== null) {
    body += `<figure data-block="cover"><img src="${esc(entry.cover.src)}" alt="${esc(entry.cover.alt)}"></figure>`;
  }
  if (entry.bodyHtml !== null) body += `<div data-field="entry-body">${entry.bodyHtml}</div>`;
  if (entry.images.length > 0) body += imagesBlock(entry.images);
  if (entry.audio !== null) body += audioBlock(entry.audio);
  if (entry.chapterSlug !== null) {
    body += `<p data-block="chapter-ref"><a data-link="chapter" href="/chapters/${esc(entry.chapterSlug)}/">${esc(
      entry.chapterTitle ?? entry.chapterSlug,
    )}</a></p>`;
  }
  if (entry.theme !== null) body += `<p data-field="theme">${esc(entry.theme)}</p>`;
  body += '</main>';
  return doc(model, body);
}

export function renderChapter(model) {
  const { chapter, relatedEntry } = model;
  if (!chapter) throw new Error('renderChapter 需要 chapter');
  let body = `<main id="main"><h1 tabindex="-1">${esc(chapter.title)}</h1><a data-link="back-timeline" href="/timeline/">返回时间线</a>`;
  if (chapter.dateDisplay !== null) body += `<p data-field="date-display">${esc(chapter.dateDisplay)}</p>`;
  if (chapter.summary !== null) body += `<p data-field="summary">${esc(chapter.summary)}</p>`;
  if (chapter.cover !== null) {
    body += `<figure data-block="cover"><img src="${esc(chapter.cover.src)}" alt="${esc(chapter.cover.alt)}"></figure>`;
  }
  body += `<article data-field="chapter-body">${chapter.bodyHtml}</article>`;
  if (chapter.images.length > 0) body += imagesBlock(chapter.images);
  if (chapter.audio !== null) body += audioBlock(chapter.audio);
  if (chapter.question !== null) body += questionBlock(chapter.question);
  if (relatedEntry !== null) {
    body += `<p data-block="related-entry"><a data-link="related-entry" href="/timeline/${esc(
      relatedEntry.slug,
    )}/">${esc(relatedEntry.title)}</a></p>`;
  }
  if (chapter.timelineRef !== null) body += `<p data-field="timeline-ref">${esc(chapter.timelineRef)}</p>`;
  body += `<p data-field="season-effect">${esc(chapter.seasonEffect)}</p>`;
  if (chapter.theme !== null) body += `<p data-field="theme">${esc(chapter.theme)}</p>`;
  body += '</main>';
  return doc(model, body);
}
