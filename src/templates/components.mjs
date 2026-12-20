// 共享模板片段与转义工具（开发2）。
//
// 约定（docs/build-contract.md 第 3 节）：
// - model 里的普通字符串一律视为「文本」，必须经过 esc()/attr() 才能进入 HTML。
// - bodyHtml 是构建器用 markdown-it 安全渲染后的结果，这里原样插入，不再转义。
// - 模板不读取任何外部资源，不输出 model 之外的虚构内容；界面用语（目录、记录、章节等）
//   只是版式标签。

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** HTML 转义：同时适用于文本节点与双引号/单引号属性值。 */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

/** 属性值转义（可读性别名，规则与 esc 完全一致）。 */
export function attr(value) {
  return esc(value);
}

/** 把任意 model 值安全地转成字符串：null/undefined → ''，其余 → String(value)。 */
export function text(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

/** 是否为非空（去掉首尾空白后仍有内容）的字符串。 */
export function present(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/** 数组归一：非数组或 null 都视为空数组，避免可选字段缺省时报错。 */
export function list(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * 日期显示文本：只用构建器给出的 dateDisplay；非结构化条目回退 dateLabel。
 * 绝不从 date / dateEnd / startYear 推导日期，以保留原始精度。
 */
export function displayDate(item) {
  if (!item || typeof item !== 'object') return '';
  if (present(item.dateDisplay)) return item.dateDisplay;
  if (present(item.dateLabel)) return item.dateLabel;
  return '';
}

/** 时间线节点路由（slug 由构建器校验，这里再做一次 URL 编码与转义保险）。 */
export function timelinePath(slug) {
  return `/timeline/${encodeURIComponent(text(slug))}/`;
}

/** 章节路由。 */
export function chapterPath(slug) {
  return `/chapters/${encodeURIComponent(text(slug))}/`;
}

/**
 * 嵌入 <script type="application/json"> 的 JSON。
 * 把 < > & 与 U+2028/U+2029 转成 \uXXXX，确保数据里的 `</script>`、`<!--`
 * 等序列无法提前结束脚本块；JSON.parse 后仍是原始文本。
 */
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (ch) => {
    switch (ch) {
      case '<':
        return '\\u003c';
      case '>':
        return '\\u003e';
      case '&':
        return '\\u0026';
      case '\u2028':
        return '\\u2028';
      default:
        return '\\u2029';
    }
  });
}

const DEFAULT_SITE_NAME = '我的故事';
const DEFAULT_EMPTY_MESSAGE = '公开内容筹备中。';

function siteNameOf(site) {
  return present(site?.name) ? site.name : DEFAULT_SITE_NAME;
}

function emptyMessageOf(site) {
  return present(site?.emptyMessage) ? site.emptyMessage : DEFAULT_EMPTY_MESSAGE;
}

export { DEFAULT_SITE_NAME, DEFAULT_EMPTY_MESSAGE, emptyMessageOf, siteNameOf };

/** 跳至主内容链接（无 JS 也可用；main#main 带 tabindex="-1"）。 */
function skipLink() {
  return '<a class="skip-link" href="#main">跳到主要内容</a>';
}

/**
 * 站点页眉。主导航只保留「时间线」一项；时间线索引与节点页标记 aria-current="page"。
 * 首页用站点名链接返回 "/"；当前页不再重复标 current。
 * snow 章节的「关闭飘雪」按钮也放在这里（初始 hidden，由 site.js 在雪效期间显示）：
 * 页眉本身 sticky，按钮随页眉始终可见，又不脱离文档流去遮挡正文或控件。
 */
function siteHeader(site, timelineCurrent, hasSnow) {
  const name = siteNameOf(site);
  return [
    '<header class="site-header">',
    '  <div class="site-header__inner wrap">',
    `    <a class="brand" href="/"><span class="brand__seal" aria-hidden="true">记</span><span class="brand__name">${esc(name)}</span><span class="visually-hidden"> · 首页</span></a>`,
    '    <div class="site-header__end">',
    '      <nav class="site-nav" aria-label="主导航">',
    '        <ul class="site-nav__list" role="list">',
    `          <li><a class="site-nav__link" href="/timeline/"${timelineCurrent ? ' aria-current="page"' : ''}>时间线</a></li>`,
    '        </ul>',
    '      </nav>',
    hasSnow ? `      ${snowStopButton()}` : '',
    '    </div>',
    '  </div>',
    '</header>',
  ].filter((line) => line !== '').join('\n');
}

/** 站点页脚：只重复 model 中已有的站点名与简介，以及本地导航。 */
function siteFooter(site) {
  const name = siteNameOf(site);
  const description = present(site?.description) ? site.description : '';
  return [
    '<footer class="site-footer">',
    '  <div class="site-footer__inner wrap">',
    '    <div class="site-footer__brand">',
    `      <p class="site-footer__name">${esc(name)}</p>`,
    description ? `      <p class="site-footer__desc">${esc(description)}</p>` : '',
    '    </div>',
    '    <nav class="site-footer__nav" aria-label="页脚导航">',
    '      <ul class="site-footer__links" role="list">',
    '        <li><a href="/">首页</a></li>',
    '        <li><a href="/timeline/">时间线</a></li>',
    '        <li><a href="#top">回到顶部<span aria-hidden="true"> ↑</span></a></li>',
    '      </ul>',
    '    </nav>',
    '  </div>',
    '</footer>',
  ].filter((line) => line !== '').join('\n');
}

/**
 * 拼装完整 HTML 文档（DOCTYPE 起头）。
 * type 为内部常量：'home' | 'timeline' | 'entry' | 'chapter'。只有章节 snow 时输出
 * data-season-effect="snow" 与关闭按钮；其他页面不输出任何季节效果钩子。
 */
export function pageDocument({ model, type, content, titleFallback = '', seasonEffect = 'none' }) {
  const safeModel = model && typeof model === 'object' ? model : {};
  const site = safeModel.site && typeof safeModel.site === 'object' ? safeModel.site : {};
  const page = safeModel.page && typeof safeModel.page === 'object' ? safeModel.page : {};
  const fallbackTitle = present(titleFallback)
    ? titleFallback
    : present(site.title)
      ? site.title
      : siteNameOf(site);
  const title = present(page.title) ? page.title : fallbackTitle;
  const description = present(site.description) ? site.description : '';
  const timelineCurrent = type === 'timeline' || type === 'entry';
  const hasSnow = type === 'chapter' && seasonEffect === 'snow';
  const bodyAttrs = [
    `class="page page--${type}"`,
    `data-page="${type}"`,
    hasSnow ? 'data-season-effect="snow"' : '',
  ].filter(Boolean).join(' ');
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="robots" content="noindex, nofollow">',
    '  <meta name="color-scheme" content="light">',
    '  <meta name="theme-color" content="#f6efe2">',
    description ? `  <meta name="description" content="${attr(description)}">` : '',
    `  <title>${esc(title)}</title>`,
    // 内联 PNG 图标（32×32 赭红印章），不产生 /favicon.ico 请求，也不引用任何外部地址。
    '  <link rel="icon" type="image/png" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAV0lEQVR42mNgGAWjYBSMAhLANEut/8TgAbOYZg4ZUAeQaznVHDGoHfD7+zswHhAHwCwn5AiaOADdcnyOGJ4OGPAoGBSJcOSUA6N1waCojkfBKBgFwxoAAKlS/lgylCF1AAAAAElFTkSuQmCC">',
    '  <link rel="stylesheet" href="/assets/site.css">',
    '</head>',
    `<body ${bodyAttrs}>`,
    // 回到顶部的锚点放在文档流最顶端（不在 sticky 页眉上）：页眉吸顶时，若把 id="top" 放在页眉上，
    // 浏览器会以页眉当前吸附位置为锚点，页底点击「回到顶部」可能滚不到真正顶部。
    '<div class="page-top" id="top" aria-hidden="true"></div>',
    skipLink(),
    siteHeader(site, timelineCurrent, hasSnow),
    '<main id="main" tabindex="-1" class="page-main">',
    content,
    '</main>',
    siteFooter(site),
    '<script type="module" src="/assets/site.js"></script>',
    '</body>',
    '</html>',
    '',
  ].filter((line, index, all) => !(line === '' && index !== all.length - 1)).join('\n');
}

/**
 * 时间线条目行（首页预览与时间线索引共用）。
 * - 只有标题本身是链接（伪元素把可点击区域扩展到整行），不嵌套交互元素。
 * - 可选摘要、缩略图、主题、章节标记都在缺省时完全省略。
 * - 标题固定 h3（调用方的区块标题是 h2）。
 */
export function entryRow(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const title = text(entry.title);
  const slug = text(entry.slug);
  const date = displayDate(entry);
  const summary = present(entry.summary) ? entry.summary : '';
  const theme = present(entry.theme) ? entry.theme : '';
  const cover = entry.cover && typeof entry.cover === 'object' && present(entry.cover.src) ? entry.cover : null;
  const titleHtml = present(slug)
    ? `<a class="entry-row__link" href="${attr(timelinePath(slug))}">${esc(title)}</a>`
    : esc(title);
  const lines = ['<article class="entry-row">'];
  if (cover) {
    lines.push(
      `  <div class="entry-row__thumb"><img src="${attr(cover.src)}" alt="${attr(text(cover.alt))}" loading="lazy" decoding="async"></div>`,
    );
  }
  lines.push('  <div class="entry-row__main">');
  lines.push(
    `    <p class="entry-row__meta"><span class="entry-row__date">${esc(date || '时间待补')}</span>${
      theme
        ? `<span class="entry-row__theme"><span class="entry-row__theme-mark" aria-hidden="true">◇</span>${esc(theme)}</span>`
        : ''
    }</p>`,
  );
  lines.push(`    <h3 class="entry-row__title">${titleHtml}</h3>`);
  if (summary) lines.push(`    <p class="entry-row__summary">${esc(summary)}</p>`);
  if (present(entry.chapterSlug)) lines.push('    <p class="entry-row__chapter">含完整章节</p>');
  lines.push('  </div>');
  lines.push('</article>');
  return lines.join('\n');
}

/**
 * 配图：只在 images 有有效 src 时输出；alt 按 model（空串保留为装饰图）。
 * caption 仅在非空时渲染一次；没有尺寸信息，所以不写 width/height。
 */
export function galleryBlock(images) {
  const usable = list(images).filter((image) => image && typeof image === 'object' && present(image.src));
  if (!usable.length) return '';
  const figures = usable.map((image) => {
    const caption = present(image.caption) ? image.caption : '';
    return [
      '<figure class="figure">',
      `  <img class="figure__img" src="${attr(image.src)}" alt="${attr(text(image.alt))}" loading="lazy" decoding="async">`,
      caption ? `  <figcaption class="figure__caption">${esc(caption)}</figcaption>` : '',
      '</figure>',
    ].filter(Boolean).join('\n');
  });
  return [
    `<div class="gallery${usable.length > 1 ? ' gallery--multi' : ''}" role="group" aria-label="配图">`,
    figures.join('\n'),
    '</div>',
  ].join('\n');
}

/**
 * 音频块（BGM / 语音）。无 audio 或 src 为空时返回空串，不渲染空播放器。
 *
 * 渐进增强：
 * - 模板输出 <audio preload="none" controls>（无 autoplay）；无 JS 时它就是原生控件。
 * - 自定义按钮初始 hidden；site.js 初始化后移除 audio 的 controls 并显示按钮，避免重复控件。
 * - voice / textAlt 在播放器邻近位置展示文字替代；label 始终可见。
 */
export function audioBlock(audio) {
  if (!audio || typeof audio !== 'object' || !present(audio.src)) return '';
  const label = present(audio.label) ? audio.label : '音频';
  const kind = audio.kind === 'voice' ? 'voice' : 'bgm';
  const kindText = kind === 'voice' ? '语音' : '配乐';
  const textAlt = present(audio.textAlt) ? audio.textAlt : '';
  const playLabel = `播放：${label}`;
  const lines = [
    '<div class="listen">',
    `  <div class="audio-player" data-audio-player data-audio-state="paused" data-audio-kind="${kind}">`,
    '    <div class="listen__intro">',
    `      <p class="listen__eyebrow"><span class="listen__mark" aria-hidden="true">♪</span><span>${kindText}</span></p>`,
    `      <p class="listen__label" data-audio-label>${esc(label)}</p>`,
  ];
  if (textAlt) {
    lines.push('      <div class="listen__transcript">');
    lines.push('        <p class="listen__transcript-tag">声音里的文字</p>');
    lines.push(`        <p class="listen__transcript-text">${esc(textAlt)}</p>`);
    lines.push('      </div>');
  }
  lines.push(
    '    </div>',
    '    <div class="listen__player">',
    `      <audio class="listen__audio" preload="none" controls src="${attr(audio.src)}" aria-label="${attr(label)}">你的浏览器不支持音频播放。</audio>`,
    '      <div class="listen__controls" data-audio-controls hidden>',
    `        <button type="button" class="audio-btn audio-btn--play" data-audio-play aria-label="${attr(playLabel)}">`,
    '          <span class="audio-btn__playicon" aria-hidden="true"></span>',
    '          <span class="audio-btn__text" data-audio-play-text>播放</span>',
    '        </button>',
    '        <button type="button" class="audio-btn audio-btn--mute" data-audio-mute aria-pressed="false">',
    '          <svg class="audio-btn__muteicon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">',
    '            <path d="M4 9.2v5.6h3.8l5 4V5.2l-5 4H4z" fill="currentColor"/>',
    '            <path class="audio-btn__waves" d="M16 9.2c1.2 1.5 1.2 4.1 0 5.6M18.6 6.6c2.5 2.9 2.5 7.9 0 10.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    '            <path class="audio-btn__slash" d="M4.5 4.5l15 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    '          </svg>',
    '          <span class="audio-btn__text">静音</span>',
    '        </button>',
    '      </div>',
    '      <p class="listen__status" data-audio-status role="status" aria-live="polite" aria-atomic="true"></p>',
    '    </div>',
    '  </div>',
    '</div>',
  );
  return lines.join('\n');
}

/**
 * 章节问题表单（仅章节页调用）。
 * - 初始 form[hidden]：没有 JS 时表单不出现，正文保持可读。
 * - 两槽顺序严格按 model.question.slots（契约：reader → author）。
 * - 数据放在不可执行的 JSON script 中；site.js 读取后自行把正文 hidden、显示表单。
 * - 不输出任何「保密」暗示。
 */
export function questionBlock(question) {
  const prompt = text(question?.prompt);
  const slots = list(question?.slots).filter((slot) => slot && typeof slot === 'object');
  if (!present(prompt) || !slots.length) return '';
  const data = {
    prompt,
    slots: slots.map((slot) => ({
      id: text(slot.id),
      label: text(slot.label),
      acceptedAnswers: list(slot.acceptedAnswers).filter((answer) => typeof answer === 'string'),
    })),
  };
  const fields = slots.map((slot, index) => {
    const id = `answer-${index}`;
    const label = present(slot.label) ? slot.label : `第 ${index + 1} 处答案`;
    const enterHint = index === slots.length - 1 ? 'go' : 'next';
    return [
      '        <div class="question__slot">',
      `          <label class="question__label" for="${id}"><span class="question__index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><span class="question__label-text">${esc(label)}</span></label>`,
      `          <input class="question__input" id="${id}" name="${id}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="${enterHint}" aria-required="true" aria-describedby="question-hint question-feedback" data-answer-input>`,
      '        </div>',
    ].join('\n');
  });
  return [
    '<div class="question" data-question>',
    '  <form class="question__form" data-question-form aria-labelledby="question-prompt" hidden novalidate>',
    '    <p class="eyebrow question__eyebrow"><span class="question__mark" aria-hidden="true">?</span><span>读前一问</span></p>',
    `    <h2 class="question__prompt" id="question-prompt">${esc(prompt)}</h2>`,
    '    <p class="question__hint" id="question-hint">按顺序写下答案。全部答对后，正文就会出现。</p>',
    '    <div class="question__slots">',
    fields.join('\n'),
    '    </div>',
    '    <div class="question__actions">',
    '      <button type="submit" class="button question__submit">继续阅读<span aria-hidden="true"> →</span></button>',
    '    </div>',
    '  </form>',
    '  <p class="question__feedback" id="question-feedback" data-question-feedback role="status" aria-live="polite" aria-atomic="true"></p>',
    `  <script type="application/json" data-question-data>${jsonForScript(data)}</script>`,
    '</div>',
  ].join('\n');
}

/**
 * 雪效关闭按钮：仅 snow 章节输出，位于 sticky 页眉右侧操作区；初始 hidden，
 * 由 site.js 在雪效活动期间显示。窄屏只显示 × 并保留 aria-label；≥380px 显示完整文字。
 */
export function snowStopButton() {
  return '<button type="button" class="snow-stop" data-snow-stop aria-label="关闭飘雪" title="关闭飘雪" hidden><span class="snow-stop__label">关闭飘雪</span><span class="snow-stop__x" aria-hidden="true">×</span></button>';
}
