// 生产输入（真实 config、真实空白 content、真实 src/templates 与 src/assets）的集成验证。
// 这是开发1与开发2接口的联调测试：生产目录没有任何真实故事；另有“真实模板 + 合成夹具内容”的构建用于验证四类页面。

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanupTemps, listAllFiles, tempDir } from './helpers/env.mjs';
import { FIXTURE_SITE, REPO_ROOT, runBuild } from './helpers/build.mjs';
import { siteConfig } from '../src/site.config.mjs';

after(cleanupTemps);

const SRC_ASSETS = path.join(REPO_ROOT, 'src', 'assets');
const SRC_CLIENT = path.join(REPO_ROOT, 'src', 'client');
const SRC_TEMPLATES = path.join(REPO_ROOT, 'src', 'templates');

const emptyRoot = tempDir();
const emptyOut = path.join(emptyRoot, 'dist');
const emptyBuild = runBuild(['--out', emptyOut]);

const populatedRoot = tempDir();
const populatedOut = path.join(populatedRoot, 'dist');
const populatedBuild = runBuild([
  '--content',
  path.join(FIXTURE_SITE, 'content'),
  '--public',
  path.join(FIXTURE_SITE, 'public'),
  '--templates',
  SRC_TEMPLATES,
  '--assets',
  SRC_ASSETS,
  '--client',
  SRC_CLIENT,
  '--out',
  populatedOut,
]);

const nonDot = (list) => list.filter((rel) => !rel.split('/').some((segment) => segment.startsWith('.')));

function read(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
}

function stripDataUris(html) {
  return html.replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, 'data:（内嵌数据已省略）');
}

function decodeHtml(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** 页面内所有 href/src 都必须在当前产物内可解析；只允许站内根路径、页内锚点与内嵌 data: 图标。 */
function assertReferencesResolve(root, files, context) {
  const fileSet = new Set(files);
  for (const rel of files.filter((file) => file.endsWith('.html'))) {
    const html = read(root, rel);
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
    for (const match of html.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      const ref = decodeHtml(match[1]);
      assert.ok(ref.length > 0, `${context} ${rel} 存在空的 href/src`);
      if (ref === '#') continue;
      if (ref.startsWith('#')) {
        assert.ok(ids.has(ref.slice(1)), `${context} ${rel} 的锚点 ${ref} 没有对应 id`);
      } else if (ref.startsWith('data:')) {
        assert.match(ref, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/, `${context} ${rel} 出现了意外类型的 data: 引用`);
      } else if (ref.startsWith('/')) {
        assert.equal(ref.startsWith('//'), false, `${context} ${rel} 出现协议相对地址 ${ref}`);
        const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
        let target = clean.slice(1);
        if (clean.endsWith('/')) target += 'index.html';
        assert.ok(fileSet.has(target), `${context} ${rel} 引用了不存在的站内目标 ${ref}（缺少文件 ${target}）`);
      } else {
        assert.fail(`${context} ${rel} 出现非站内根路径引用：${ref}`);
      }
    }
  }
}

/** 扫描真实模板产物：零外链请求、无第三方资源/埋点/持久化/网络 API、无旧旅行模板假内容。 */
function assertCleanRealOutput(root, files, context) {
  const textBanned = [
    [/https?:\/\//i, '外链 URL'],
    [/fonts\.googleapis|fonts\.gstatic|images\.unsplash|unsplash\.com/i, '第三方字体/图片'],
    [/google-analytics|googletagmanager|gtag\s*\(|plausible|mixpanel|segment\.io|hotjar|clarity\.ms|facebook\.net/i, '分析/埋点'],
    [/旅途拾光|旅行日记|四季行记|旅行影像|光影图集|Travel Journal|南岛公路旅行|旅行视频|巴厘岛|马尔代夫|圣托里尼|目的地/i, '旧旅行模板假内容'],
  ];
  for (const rel of files) {
    const text = read(root, rel);
    for (const [pattern, label] of textBanned) {
      assert.equal(pattern.test(text), false, `${context} ${rel} 命中禁止内容（${label}）：${pattern}`);
    }
  }
  // 样式：不允许远程 @import / 远程 url()
  const cssFiles = files.filter((file) => file.endsWith('.css'));
  for (const rel of cssFiles) {
    const css = read(root, rel);
    assert.equal(/@import\s+(?:url\()?\s*["']?(?:https?:)?\/\//i.test(css), false, `${context} ${rel} 不应 @import 外部样式`);
    assert.equal(/url\(\s*["']?(?:https?:)?\/\//i.test(css), false, `${context} ${rel} 不应引用外部资源`);
  }
  // 站点自己的脚本：不发起网络请求、不持久化数据（答案是纯浏览器内存状态）
  const ownScripts = files.filter((file) => file.startsWith('assets/') && file.endsWith('.js'));
  assert.ok(ownScripts.length > 0, `${context} 应至少复制一个站点脚本`);
  const apiBanned = [
    [/\bfetch\s*\(/, 'fetch()'],
    [/XMLHttpRequest/, 'XMLHttpRequest'],
    [/sendBeacon/, 'sendBeacon'],
    [/WebSocket/, 'WebSocket'],
    [/EventSource/, 'EventSource'],
    [/\blocalStorage\b/, 'localStorage'],
    [/\bsessionStorage\b/, 'sessionStorage'],
    [/\bindexedDB\b/, 'indexedDB'],
    [/document\.cookie/, 'document.cookie'],
  ];
  for (const rel of ownScripts) {
    const script = read(root, rel);
    for (const [pattern, label] of apiBanned) {
      assert.equal(pattern.test(script), false, `${context} ${rel} 不应使用 ${label}`);
    }
  }
}

function assertPageBasics(root, files, context) {
  for (const rel of files.filter((file) => file.endsWith('.html'))) {
    const html = read(root, rel);
    assert.match(html, /^<!DOCTYPE html>/i, `${context} ${rel} 应以 <!DOCTYPE html> 开头`);
    assert.match(html, /<html lang="zh-CN">/, `${context} ${rel} 缺少中文 lang`);
    const robots = [...html.matchAll(/<meta\b[^>]*name="robots"[^>]*>/gi)].map((match) => match[0]);
    assert.equal(robots.length, 1, `${context} ${rel} 应恰好有一条 robots meta`);
    assert.match(robots[0], /content="noindex, nofollow"/, `${context} ${rel} 应 noindex, nofollow`);
    assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, `${context} ${rel} 应有且只有一个 h1`);
  }
}

// ───────────────────────────── 配置与仓库状态 ─────────────────────────────

test('siteConfig 占位文案与契约第 1 节完全一致；根目录旧旅行模板已移除', () => {
  assert.deepEqual(
    {
      name: siteConfig.name,
      title: siteConfig.title,
      description: siteConfig.description,
      intro: siteConfig.intro,
      emptyMessage: siteConfig.emptyMessage,
    },
    {
      name: '我的故事',
      title: '我的故事',
      description: '一个持续写下去的个人故事档案。',
      intro: '这是我的故事。它还在慢慢写下去。',
      emptyMessage: '公开内容筹备中。',
    },
  );
  assert.equal(Object.isFrozen(siteConfig), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'index.html')), false, '根目录旧旅行 index.html 应已删除');

  // 生产内容目录只有 .gitkeep：没有真实故事
  assert.deepEqual(listAllFiles(path.join(REPO_ROOT, 'content', 'timeline')), ['.gitkeep']);
  assert.deepEqual(listAllFiles(path.join(REPO_ROOT, 'content', 'chapters')), ['.gitkeep']);
  assert.deepEqual(listAllFiles(path.join(REPO_ROOT, 'public', 'media')), ['.gitkeep']);
  // 空白模板在 _templates 中且确实存在
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'content', '_templates', 'timeline.md')), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'content', '_templates', 'chapter.md')), true);
});

// ───────────────────────────── 真实空白生产构建 ─────────────────────────────

test('真实默认输入（空内容）构建成功：只生成 2 个页面 + assets + client，白名单内不含模板/源码/测试/Markdown', () => {
  assert.equal(emptyBuild.status, 0, `真实空内容构建应成功：\nSTDOUT:\n${emptyBuild.stdout}\nSTDERR:\n${emptyBuild.stderr}`);
  assert.equal(emptyBuild.stderr, '');
  assert.match(emptyBuild.stdout, /构建完成：2 个页面/);
  assert.match(emptyBuild.stdout, /assets \d+ 个文件、client \d+ 个文件、media 0 个文件/);

  const files = listAllFiles(emptyOut);
  const expected = new Set(['index.html', 'timeline/index.html']);
  for (const rel of nonDot(listAllFiles(SRC_ASSETS))) expected.add(`assets/${rel}`);
  for (const rel of nonDot(listAllFiles(SRC_CLIENT))) expected.add(`client/${rel}`);
  assert.deepEqual(files, [...expected].sort());
  assert.equal(files.some((rel) => rel.startsWith('chapters/')), false);
  assert.equal(files.some((rel) => rel.startsWith('media/')), false);
  assert.equal(files.some((rel) => rel.startsWith('timeline/') && rel !== 'timeline/index.html'), false);
  assert.equal(files.some((rel) => rel.endsWith('.md')), false);
  assert.equal(files.some((rel) => /^(test|templates|scripts|docs|content|src|node_modules)\//.test(rel)), false);
  assert.equal(files.some((rel) => rel.startsWith('assets/') && (rel.endsWith('render.mjs') || rel.endsWith('components.mjs'))), false);

  // 资源与客户端共享模块逐字节复制
  for (const rel of nonDot(listAllFiles(SRC_ASSETS))) {
    assert.deepEqual(
      fs.readFileSync(path.join(emptyOut, 'assets', ...rel.split('/'))),
      fs.readFileSync(path.join(SRC_ASSETS, ...rel.split('/'))),
      `assets/${rel} 应与源文件一致`,
    );
  }
  for (const rel of nonDot(listAllFiles(SRC_CLIENT))) {
    assert.deepEqual(
      fs.readFileSync(path.join(emptyOut, 'client', ...rel.split('/'))),
      fs.readFileSync(path.join(SRC_CLIENT, ...rel.split('/'))),
      `client/${rel} 应与源文件一致`,
    );
  }
});

test('真实空内容页面：首页封面可读、时间线空态、无虚构节点/年份/主题/章节链接；noindex 与内部链接正确', () => {
  assert.equal(emptyBuild.status, 0, emptyBuild.stderr);
  const files = listAllFiles(emptyOut);
  assertPageBasics(emptyOut, files, '空内容');
  assertReferencesResolve(emptyOut, files, '空内容');
  assertCleanRealOutput(emptyOut, files, '空内容');

  const home = read(emptyOut, 'index.html');
  assert.match(home, /<title>我的故事<\/title>/);
  assert.match(home, /data-page="home"/);
  assert.match(home, /<h1[^>]*>我的故事<\/h1>/);
  assert.ok(home.includes('这是我的故事。它还在慢慢写下去。'), '首页应显示暂定 intro');
  assert.ok(home.includes('一个持续写下去的个人故事档案。'), '首页应显示暂定 description');
  assert.match(home, /href="\/timeline\/"[^>]*>[\s\S]{0,120}进入时间线/);
  assert.match(home, /href="\/assets\/site\.css"/);
  assert.match(home, /<script type="module" src="\/assets\/site\.js"><\/script>/);

  const timeline = read(emptyOut, 'timeline/index.html');
  assert.match(timeline, /<title>时间线｜我的故事<\/title>/);
  assert.match(timeline, /data-page="timeline"/);
  assert.ok(timeline.includes('公开内容筹备中。'), '空时间线应显示 emptyMessage');
  assert.match(timeline, /<h1[^>]*>时间线<\/h1>/);

  // 两页都不含任何已发布条目/章节/媒体链接，也不含年份、主题、年份/主题跳转的 id
  for (const [name, html] of [
    ['首页', home],
    ['时间线', timeline],
  ]) {
    assert.equal(/href="\/timeline\/[a-z0-9][a-z0-9-]*\//.test(html), false, `${name}不应出现节点链接`);
    assert.equal(/href="\/chapters\//.test(html), false, `${name}不应出现章节链接`);
    assert.equal(/href="\/media\//.test(html), false, `${name}不应引用媒体`);
    assert.equal(/href="\/timeline\/#(?:year|theme)-/.test(html), false, `${name}不应出现年份/主题索引跳转`);
    assert.equal(/\bid="(?:year|theme)-/.test(html), false, `${name}不应出现年份/主题锚点`);
    assert.equal(/\bdata-(?:entry-slug|cluster|theme-list|empty)="[^"]+"/.test(html), false, `${name}不应出现节点/簇/主题标记`);
    // 去掉内嵌图标数据后，不应有任何四位年份（无虚构时间）
    const withoutDataUris = stripDataUris(html);
    assert.equal(/\b(?:19|20)\d{2}\b/.test(withoutDataUris), false, `${name}不应出现任何年份`);
  }

  // 首页在空内容时只保留封面/空态说明与导航，没有节点列表、文章或章节卡片
  assert.equal(/<article\b/.test(home), false);
  assert.equal(/class="[^"]*timeline-item/.test(home), false);
  assert.equal(/class="[^"]*entry-row/.test(home), false);
  // 时间线空页没有列表/分组
  assert.equal(/<article\b/.test(timeline), false);
  assert.equal(/<ol\b/.test(timeline), false);
  assert.equal(/class="[^"]*timeline-item/.test(timeline), false);
});

// ───────────────────────────── 真实模板 + 合成夹具内容 ─────────────────────────────

test('真实模板 + 合成夹具内容：10 个页面全部生成，白名单产物、无外链、引用全部可解析、无旧模板假内容', () => {
  assert.equal(
    populatedBuild.status,
    0,
    `真实模板的夹具构建应成功：\nSTDOUT:\n${populatedBuild.stdout}\nSTDERR:\n${populatedBuild.stderr}`,
  );
  assert.equal(populatedBuild.stderr, '');
  assert.match(populatedBuild.stdout, /构建完成：10 个页面/);

  const files = listAllFiles(populatedOut);
  const expected = new Set([
    'index.html',
    'timeline/index.html',
    ...['dawn', 'first-chapter-node', 'second-chapter-node', 'later', 'undated-b', 'undated-a'].map(
      (slug) => `timeline/${slug}/index.html`,
    ),
    ...['first-chapter', 'second-chapter'].map((slug) => `chapters/${slug}/index.html`),
  ]);
  for (const rel of nonDot(listAllFiles(SRC_ASSETS))) expected.add(`assets/${rel}`);
  for (const rel of nonDot(listAllFiles(SRC_CLIENT))) expected.add(`client/${rel}`);
  for (const rel of nonDot(listAllFiles(path.join(FIXTURE_SITE, 'public', 'media')))) expected.add(`media/${rel}`);
  assert.deepEqual(files, [...expected].sort());
  assert.equal(files.some((rel) => rel.endsWith('.md') || rel.includes('fixtures') || rel.includes('render.mjs')), false);

  assertPageBasics(populatedOut, files, '夹具+真实模板');
  assertReferencesResolve(populatedOut, files, '夹具+真实模板');
  assertCleanRealOutput(populatedOut, files, '夹具+真实模板');
});

test('真实模板的首页/时间线：预览最后 4 条、年份主题索引只指向既有条目、时间线按模型顺序与原精度日期展示', () => {
  assert.equal(populatedBuild.status, 0, populatedBuild.stderr);
  const home = read(populatedOut, 'index.html');
  const timeline = read(populatedOut, 'timeline/index.html');

  // 首页：预览为时间线顺序的最后 4 条；有年份/主题时首页只给出指向 /timeline/#id 的索引入口
  const homeRefs = [...home.matchAll(/href="\/timeline\/([a-z0-9-]+)\/"/g)].map((match) => match[1]);
  assert.deepEqual(homeRefs, ['first-chapter-node', 'later', 'undated-b', 'undated-a'], '首页预览应为时间线顺序的最后 4 条');
  for (const hash of ['year-2024', 'year-2025', 'theme-1', 'theme-2']) {
    assert.ok(home.includes(`href="/timeline/#${hash}"`), `首页应有指向 /timeline/#${hash} 的索引链接`);
  }
  assert.equal(home.includes('href="/timeline/#year-2023"'), false);
  assert.equal(home.includes('href="/timeline/#theme-3"'), false);
  assert.equal(/href="\/chapters\//.test(home), false, '首页预览只链接时间线节点，不直接塞入章节正文');
  for (const sentinel of [
    'LONG_BODY_FIRST_CHAPTER_SENTINEL',
    'LONG_BODY_SECOND_CHAPTER_SENTINEL',
    'DAWN_NODE_BODY_SENTINEL',
    'FIRST_NODE_BODY_SENTINEL',
  ]) {
    assert.equal(home.includes(sentinel), false, `首页不应出现正文 ${sentinel}`);
  }

  // 时间线索引：页面中最早的 6 个 /timeline/<slug>/ 引用就是条目展示顺序；之后的是主题链接列表（不复制正文）
  const allRefs = [...timeline.matchAll(/href="\/timeline\/([a-z0-9-]+)\/"/g)].map((match) => match[1]);
  assert.deepEqual(allRefs.slice(0, 6), [
    'dawn',
    'second-chapter-node',
    'first-chapter-node',
    'later',
    'undated-b',
    'undated-a',
  ]);
  assert.deepEqual(allRefs.slice(6), ['dawn', 'first-chapter-node', 'second-chapter-node'], '主题链接列表只链接对应条目，不混入其他节点');

  // 年份/主题锚点来自模型；不出现没有条目的年份或主题
  assert.match(timeline, /id="year-2024"/);
  assert.match(timeline, /id="year-2025"/);
  assert.match(timeline, /id="theme-1"/);
  assert.match(timeline, /id="theme-2"/);
  assert.equal(/id="year-202[0-36-9]"/.test(timeline), false);
  assert.equal(/id="theme-[3-9]"/.test(timeline), false);

  // 原精度日期显示，不显示排序用的展开边界
  for (const shown of ['2024-02 – 2024-04', '2024-04 – 2024-05', '2024-01-01', '时间待补·合成标签乙', '时间待补·合成标签甲']) {
    assert.ok(timeline.includes(shown), `时间线索引应显示「${shown}」`);
  }
  for (const boundary of ['2024-02-01', '2024-04-30', '2024-05-31', '2025-12-31', '2024-02-29']) {
    assert.equal(timeline.includes(boundary), false, `时间线索引不应显示展开边界 ${boundary}`);
  }
  // 长正文/节点正文都不在时间线索引里；只通过摘要与链接出现
  for (const sentinel of [
    'LONG_BODY_FIRST_CHAPTER_SENTINEL',
    'LONG_BODY_SECOND_CHAPTER_SENTINEL',
    'DAWN_NODE_BODY_SENTINEL',
    'FIRST_NODE_BODY_SENTINEL',
  ]) {
    assert.equal(timeline.includes(sentinel), false, `时间线索引不应出现正文 ${sentinel}`);
  }
  // 每个条目的标题链接到自己的节点页；带 chapter 引用的节点从节点页进入章节（时间线索引只引用节点，不复制长正文）
  for (const slug of ['dawn', 'second-chapter-node', 'first-chapter-node', 'later', 'undated-b', 'undated-a']) {
    assert.ok(timeline.includes(`href="/timeline/${slug}/"`), `时间线索引应链接节点 ${slug}`);
  }
});

test('真实模板的章节页：问题只包住正文、答案别名仅嵌入静态 JSON 而非可执行脚本、标题降级、音频/题注/关联节点/季节钩子', () => {
  assert.equal(populatedBuild.status, 0, populatedBuild.stderr);
  const first = read(populatedOut, 'chapters/first-chapter/index.html');
  const second = read(populatedOut, 'chapters/second-chapter/index.html');

  // 第一章：正文与题注/图片
  assert.ok(first.includes('LONG_BODY_FIRST_CHAPTER_SENTINEL'), '章节正文应在章节页');
  assert.match(first, /<h2>合成章节标题（夹具）<\/h2>/, '正文 # 标题应降为 h2，避免第二个 h1');
  assert.match(first, /<h3>合成小节<\/h3>/);
  assert.ok(first.includes('合成题注甲'), '图集题注应显示');
  assert.equal((first.match(/合成题注甲/g) ?? []).length, 1, '题注只应出现一次');
  assert.match(first, /<img[^>]*src="\/media\/photo\.jpg"[^>]*alt="合成图片替代文本甲"/);
  assert.match(first, /<img[^>]*src="\/media\/photo-2\.png"[^>]*alt=""/, '装饰图应输出空 alt');
  assert.ok(first.includes('/media/photo-2.png'), '装饰图应被渲染');
  // chapter.cover：作为开卷题图渲染在 [data-question-content] 内、正文之前，随问题门控；alt 正确转义、图片懒加载
  const contentRegionAt = first.indexOf('data-question-content');
  const chapterCoverAt = first.indexOf('class="chapter-cover"');
  assert.ok(
    contentRegionAt > 0 &&
      chapterCoverAt > contentRegionAt &&
      chapterCoverAt < first.indexOf('LONG_BODY_FIRST_CHAPTER_SENTINEL'),
    'chapter.cover 应作为开卷题图位于问题门控的正文区域开头',
  );
  const chapterCover = /<figure class="chapter-cover">([\s\S]*?)<\/figure>/.exec(first);
  assert.ok(chapterCover, '有 cover 的章节应渲染 chapter-cover 题图');
  assert.match(
    chapterCover[1],
    /<img[^>]*src="\/media\/cover\.webp"[^>]*alt="合成章节封面描述（非真实照片）"[^>]*loading="lazy"[^>]*decoding="async"/,
  );
  assert.equal(/<img[^>]*\b(width|height)=/.test(chapterCover[1]), false, 'chapter-cover 不应写死宽高');
  // 问题：表单、槽位、提示可见。答案别名按契约只作为静态问题数据嵌入（答案可被查看源码，不是访问控制）。
  assert.ok(first.includes('合成问题提示（非真实问题）'));
  assert.match(first, /<form[^>]*data-question-form[^>]*\bhidden\b/, '问题表单默认 hidden，由 site.js 启用');
  assert.ok(first.indexOf('合成槽位：读者（夹具）') < first.indexOf('合成槽位：作者（夹具）'), '槽位标签顺序应为 reader → author');
  assert.equal((first.match(/data-answer-input/g) ?? []).length, 2, '应有且只有两个答案输入框');
  const questionData = /<script type="application\/json" data-question-data>([\s\S]*?)<\/script>/.exec(first);
  assert.ok(questionData, '章节 HTML 应内嵌 data-question-data 的 JSON（供 site.js 在浏览器内存中校验）');
  assert.deepEqual(JSON.parse(questionData[1]), {
    prompt: '合成问题提示（非真实问题）',
    slots: [
      { id: 'reader', label: '合成槽位：读者（夹具）', acceptedAnswers: ['fixture-reader-alias', 'fixture-reader-alt'] },
      { id: 'author', label: '合成槽位：作者（夹具）', acceptedAnswers: ['fixture-author-alias'] },
    ],
  });
  assert.equal(/<script(?![^>]*type="application\/json")[^>]*data-question-data/.test(first), false, '问题数据脚本必须是不可执行的 JSON 类型');

  // 问题门控只包住正文与 images；音频在门控外，仍只由用户点击播放
  const scopeAt = first.indexOf('data-question-scope');
  const bodyAt = first.indexOf('LONG_BODY_FIRST_CHAPTER_SENTINEL');
  const audioAt = first.indexOf('data-audio-player');
  const imagesAt = first.indexOf('/media/photo.jpg');
  assert.ok(scopeAt > 0 && bodyAt > scopeAt, '正文应位于 [data-question-scope] 内');
  assert.ok(imagesAt > scopeAt, '图集应位于问题门控范围内');
  assert.ok(audioAt > 0 && audioAt < scopeAt, '音频播放器应位于问题门控之外');
  assert.match(first, /data-audio-player[^>]*data-audio-kind="bgm"/);
  assert.ok(first.includes('合成曲目标签（夹具）'), 'BGM 的 audioLabel 应可见');
  assert.match(first, /<audio[^>]*preload="none"[^>]*controls[^>]*src="\/media\/track\.mp3"[^>]*>/, '音频应 preload=none、有 controls、src 为本地文件');
  assert.equal(/\bautoplay\b/i.test(first), false, '页面不应包含 autoplay');

  // 关联节点与返回时间线
  assert.ok(first.includes('href="/timeline/first-chapter-node/"'), '章节页应链接对应时间线节点');
  assert.ok(first.includes('href="/timeline/"'), '章节页应有返回时间线的原生链接');
  assert.equal(first.includes('LONG_BODY_SECOND_CHAPTER_SENTINEL'), false);

  // 季节效果：仅显式 snow 的章节在 body 上带钩子，并提供停止按钮
  assert.match(first, /<body[^>]*data-season-effect="snow"/);
  assert.match(first, /data-snow-stop/, 'snow 章节应提供可即时关闭的按钮钩子');

  // 第二章：无问题、无图集、默认无季节效果；voice 的 audioLabel 与文字替代都可见
  assert.ok(second.includes('LONG_BODY_SECOND_CHAPTER_SENTINEL'));
  assert.equal(second.includes('data-question-scope'), false, '没有 question 的章节不应出现问题门控');
  assert.equal(second.includes('data-question-form'), false, '没有 question 的章节不应出现问题表单');
  assert.equal(second.includes('data-snow-stop'), false, '没有 snow 的章节不应出现雪花关闭按钮');
  assert.match(second, /<body[^>]*data-page="chapter"(?![^>]*data-season-effect)/, '缺省 seasonEffect 为 none，不输出 snow 钩子');
  // 第二章节的 cover 是显式空 alt 的装饰封面：仍渲染题图，但 alt=""
  const secondCover = /<figure class="chapter-cover">([\s\S]*?)<\/figure>/.exec(second);
  assert.ok(secondCover, '第二章节的装饰封面应渲染为 chapter-cover');
  assert.match(secondCover[1], /<img[^>]*src="\/media\/cover\.webp"[^>]*alt=""[^>]*loading="lazy"[^>]*decoding="async"/);
  assert.match(second, /data-audio-player[^>]*data-audio-kind="voice"/);
  assert.ok(second.includes('合成语音标签（夹具）'), 'voice 的曲目/说明标签应显示');
  assert.ok(second.includes('合成语音的文字替代（夹具，不是真实歌词或语音内容）'), 'voice 的文字替代应显示在播放器旁');
  assert.match(second, /<audio[^>]*preload="none"[^>]*controls[^>]*src="\/media\/voice\.ogg"/);
  assert.ok(second.includes('href="/timeline/second-chapter-node/"'), '第二章节应链接对应节点');
  assert.equal(second.includes('LONG_BODY_FIRST_CHAPTER_SENTINEL'), false);
});

test('真实模板的时间线节点页：章节引用与返回链接可用、节点小记只在节点页、无摘要节点仍完整', () => {
  assert.equal(populatedBuild.status, 0, populatedBuild.stderr);
  const firstNode = read(populatedOut, 'timeline/first-chapter-node/index.html');
  assert.ok(firstNode.includes('FIRST_NODE_BODY_SENTINEL'), '节点自己的正文应显示在节点页');
  assert.match(firstNode, /href="\/chapters\/first-chapter\/"/, '节点页应链接对应章节');
  assert.ok(firstNode.includes('合成章节·其一（夹具）'), '节点页应显示 chapterTitle');
  assert.ok(firstNode.includes('href="/timeline/"'), '节点页应有返回时间线的链接');
  assert.ok(firstNode.includes('2024-02 – 2024-04'), '节点页日期应保留原精度范围');
  assert.equal(firstNode.includes('2024-02-01'), false);
  assert.equal(firstNode.includes('LONG_BODY_FIRST_CHAPTER_SENTINEL'), false, '章节长正文不应被复制到节点页');
  assert.equal(firstNode.includes('DAWN_NODE_BODY_SENTINEL'), false);

  const secondNode = read(populatedOut, 'timeline/second-chapter-node/index.html');
  assert.match(secondNode, /href="\/chapters\/second-chapter\/"/);
  assert.ok(secondNode.includes('合成章节·其二（夹具）'));
  assert.ok(secondNode.includes('2024-04 – 2024-05'));
  assert.equal(secondNode.includes('合成摘要｜章节入口一'), false, '第二节点没有摘要，不应显示其他节点的摘要');
  assert.equal(secondNode.includes('LONG_BODY_SECOND_CHAPTER_SENTINEL'), false);

  const undated = read(populatedOut, 'timeline/undated-a/index.html');
  assert.ok(undated.includes('时间待补·合成标签甲'), 'dateLabel 应原样显示为节点日期');
  assert.ok(undated.includes('合成摘要｜待补二'));

  const later = read(populatedOut, 'timeline/later/index.html');
  assert.ok(later.includes('2025'));
  assert.equal(later.includes('2025-12-31'), false, '年精度节点页不应显示展开边界');
});

test('所有正文哨兵在真实模板产物中也只出现在自己的页面', () => {
  assert.equal(populatedBuild.status, 0, populatedBuild.stderr);
  const htmlFiles = listAllFiles(populatedOut).filter((rel) => rel.endsWith('.html'));
  const ownership = {
    LONG_BODY_FIRST_CHAPTER_SENTINEL: 'chapters/first-chapter/index.html',
    LONG_BODY_SECOND_CHAPTER_SENTINEL: 'chapters/second-chapter/index.html',
    DAWN_NODE_BODY_SENTINEL: 'timeline/dawn/index.html',
    FIRST_NODE_BODY_SENTINEL: 'timeline/first-chapter-node/index.html',
  };
  for (const [sentinel, owner] of Object.entries(ownership)) {
    const appearsIn = htmlFiles.filter((rel) => read(populatedOut, rel).includes(sentinel));
    assert.deepEqual(appearsIn, [owner], `${sentinel} 只应出现在 ${owner}`);
  }
});
