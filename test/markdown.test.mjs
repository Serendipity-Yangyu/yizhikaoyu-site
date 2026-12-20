// Markdown 渲染安全与链接校验：纯合成正文，单元测试。

import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHref, renderMarkdown } from '../scripts/lib/markdown.mjs';

const FILE = 'content/chapters/guide.md';

function makeCtx(overrides = {}) {
  return {
    file: FILE,
    routes: new Set(['/', '/timeline/', '/timeline/demo/', '/chapters/guide/']),
    mediaFiles: new Set(['photo.jpg', 'photo-2.png', 'photo.svg', 'track.mp3']),
    assetFiles: new Set(['site.css', 'site.js']),
    clientFiles: new Set(['question-match.js']),
    ...overrides,
  };
}

function render(source, overrides) {
  return renderMarkdown(source, makeCtx(overrides));
}

function errorText(result) {
  return result.errors.map((error) => `${error.file} [${error.field}] ${error.message}`).join('\n');
}

test('原始 HTML（块级与行内）一律转义为文字，不产生可执行标签', () => {
  const script = render("<script>alert('x')</script>\n\n行内 <img src=x onerror=alert(1)> 与 <b>粗</b>");
  assert.deepEqual(script.errors, []);
  assert.equal(/<script/i.test(script.html), false);
  assert.equal(/<img\b/i.test(script.html), false);
  assert.equal(/<b>/i.test(script.html), false);
  assert.match(script.html, /&lt;script&gt;alert\('x'\)&lt;\/script&gt;/);
  assert.match(script.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(script.html, /&lt;b&gt;粗&lt;\/b&gt;/);

  const htmlBlock = render('<div class="x">\n  <iframe src="https://evil.example/"></iframe>\n</div>');
  assert.deepEqual(htmlBlock.errors, []);
  assert.equal(/<(div|iframe)\b/i.test(htmlBlock.html), false);
  assert.match(htmlBlock.html, /&lt;iframe src=&quot;https:\/\/evil\.example\/&quot;&gt;/);
});

test('危险协议一律拒绝：javascript / data / vbscript / file / blob / 未知协议，含大小写与混淆', () => {
  const dangerous = [
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '[x](vbscript:msgbox(1))',
    '[x](file:///C:/Windows/win.ini)',
    '[x](blob:https://example.com/abcd)',
    '[x](about:blank)',
    '[x](foo:bar)',
    '[x](java&#x09;script:alert(1))',
    '[x](java&#x0A;script:alert(1))',
    '[x](&#106;avascript:alert(1))',
    '[x](javascript%3Aalert(1))',
    '[x](java\\script:alert(1))',
  ];
  for (const source of dangerous) {
    const result = render(source);
    assert.ok(result.errors.length > 0, `${source} 应产生错误`);
    assert.equal(
      /href\s*=\s*["']?\s*(javascript|data|vbscript|file|blob|about|foo):/i.test(result.html),
      false,
      `${source} 不应输出危险 href：${result.html}`,
    );
    assert.equal(/<a\b[^>]*href/i.test(result.html), false, `${source} 不应生成链接：${result.html}`);
  }
});

test('危险协议的错误带文件与 body 字段，重复同一坏链接只报一次', () => {
  const result = render('[a](javascript:alert(1)) 与 [b](javascript:alert(1))');
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].file, FILE);
  assert.equal(result.errors[0].field, 'body');
  assert.match(result.errors[0].message, /不允许的链接协议「javascript:」/);
});

test('协议相对地址、相对路径、站外图片、绝对文件路径等被拒绝', () => {
  for (const source of [
    '[x](//evil.example/path)',
    '[x](chapters/guide/)',
    '[x](./other.md)',
    '[x](../secret.txt)',
    '[x](guide.md)',
    '[x](/media/..%2f..%2fsecret.txt)',
    '[x](/media/photo.jpg\\..\\secret.txt)',
    '![外链图片](https://evil.example/x.png)',
    '![协议相对图片](//evil.example/x.png)',
    '![相对图片](media/photo.jpg)',
    '![绝对盘符](C:/Users/x/photo.jpg)',
  ]) {
    const result = render(source);
    assert.ok(result.errors.length > 0, `${source} 应被拒绝或报错`);
    assert.equal(/<img\b/i.test(result.html), false, `${source} 不应输出 <img>：${result.html}`);
    assert.equal(/<a\b[^>]*href=["']?(https?:)?\/\//i.test(result.html), false, `${source} 不应生成外部链接`);
  }
});

test('正文图片只允许实际存在的 /media/ 白名单图片；外链图片会被改回文字而不是输出 <img>', () => {
  const external = render('前文 ![合成外链](https://evil.example/x.png) 后文');
  assert.ok(external.errors.length >= 1);
  assert.equal(external.errors.every((error) => error.field === 'body'), true);
  assert.match(errorText(external), /正文图片只允许引用实际存在的 \/media\/ 本地图片文件/);
  assert.match(errorText(external), /https:\/\/evil\.example\/x\.png/);
  assert.equal(/<img\b/i.test(external.html), false);
  assert.match(external.html, /!\[合成外链\]\(https:\/\/evil\.example\/x\.png\)/);

  const missing = render('![缺图](/media/missing.jpg)');
  assert.match(errorText(missing), /\/media\/missing\.jpg/);
  assert.equal(/<img\b/i.test(missing.html), false);

  // 文件存在但扩展名不在图片白名单（photo.svg、track.mp3）→ 拒绝
  for (const src of ['/media/photo.svg', '/media/track.mp3', '/assets/site.css']) {
    const bad = render(`![坏图](${src})`);
    assert.ok(bad.errors.length > 0, `${src} 不应被当作正文图片`);
    assert.equal(/<img\b/i.test(bad.html), false);
    assert.match(errorText(bad), /正文图片只允许引用|扩展名不在白名单/);
  }

  const good = render('![合成图片](/media/photo.jpg) 和 ![装饰图](/media/photo-2.png "合成标题")');
  assert.deepEqual(good.errors, []);
  assert.match(good.html, /<img src="\/media\/photo\.jpg" alt="合成图片" loading="lazy" decoding="async">/);
  assert.match(
    good.html,
    /<img src="\/media\/photo-2\.png" alt="装饰图" title="合成标题" loading="lazy" decoding="async">/,
  );
  // 正文图片不写死 width/height；alt 原样保留（含引号等特殊字符的转义交给 markdown-it）
  assert.equal(/\b(width|height)=/.test(good.html), false, '正文图片不应输出 width/height');
  assert.equal((good.html.match(/loading="lazy"/g) ?? []).length, 2);
  assert.equal((good.html.match(/decoding="async"/g) ?? []).length, 2);
  const quotedAlt = render('![含 "引号" 与 <标签> 的合成替代文本](/media/photo.jpg)');
  assert.deepEqual(quotedAlt.errors, []);
  assert.match(quotedAlt.html, /alt="含 &quot;引号&quot; 与 &lt;标签&gt; 的合成替代文本"/);
  assert.match(quotedAlt.html, /loading="lazy" decoding="async"/);
  // 被拒绝的外链图片不会变成带懒加载属性的 <img>
  assert.equal(/loading="lazy"/.test(external.html), false);
});

test('站内合法链接：固定页面路由与存在的本地资源；允许结尾斜杠可省略、query 与 fragment', () => {
  const sources = [
    '[首页](/)',
    '[时间线](/timeline/)',
    '[时间线不带结尾斜杠](/timeline)',
    '[节点](/timeline/demo/)',
    '[节点不带结尾斜杠](/timeline/demo)',
    '[章节](/chapters/guide/)',
    '[章节带 query 与 fragment](/chapters/guide/?from=test#part-2)',
    '[媒体](/media/photo.jpg)',
    '[样式](/assets/site.css)',
    '[脚本](/client/question-match.js)',
    '[页内片段](#part-2)',
    '[带空格的编码路径](/media/photo.jpg?x=1)',
  ];
  for (const source of sources) {
    const result = render(source);
    assert.deepEqual(result.errors, [], `${source} 应合法：${errorText(result)}`);
    assert.match(result.html, /<a href="[^"]+">/, `${source} 应输出链接`);
  }
  const encoded = render('[编码后的中文链接](/chapters/guide/#%E4%B8%AD%E6%96%87)');
  assert.deepEqual(encoded.errors, []);
});

test('站外超链接只作为普通 <a>（http/https/mailto/tel），自动链接同样处理', () => {
  const result = render(
    '[网页](https://example.com/a?b=1) [邮件](mailto:someone@example.com) [电话](tel:+10000000000)\n\n<https://example.org/path>',
  );
  assert.deepEqual(result.errors, []);
  assert.match(result.html, /<a href="https:\/\/example\.com\/a\?b=1">网页<\/a>/);
  assert.match(result.html, /<a href="mailto:someone@example\.com">邮件<\/a>/);
  assert.match(result.html, /<a href="tel:\+10000000000">电话<\/a>/);
  assert.match(result.html, /<a href="https:\/\/example\.org\/path">https:\/\/example\.org\/path<\/a>/);
  assert.equal(/<(img|script|iframe|link|form)\b/i.test(result.html), false);
  // 裸文本 URL 不会被自动 linkify（linkify:false）
  const bare = render('裸文本 https://example.com/not-a-link');
  assert.equal(/<a\b/.test(bare.html), false);
});

test('站内链接指向不存在的路由或资源时报错，消息包含地址；合理给出可用目标', () => {
  const badTargets = [
    '/nope/',
    '/timeline/unknown/',
    '/timeline/demo/extra/',
    '/chapters/missing/',
    '/chapters/guide/extra',
    '/media/missing.jpg',
    '/media/photo.svg', // 媒体文件存在但不在允许的图片/音频扩展名内
    '/assets/missing.css',
    '/client/missing.js',
    '/spec.md',
    '/scripts/build.mjs',
    '/index.html',
    '/timeline//demo/',
    '/chapters/../chapters/guide/',
    '/chapters/%2e%2e/secret/',
    '/media/..%2fsecret.txt',
  ];
  for (const target of badTargets) {
    const result = render(`[坏链接](${target})`);
    assert.ok(result.errors.length > 0, `${target} 应报错`);
    assert.match(result.errors[0].message, new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(result.errors[0].file, FILE);
    assert.equal(result.errors[0].field, 'body');
    assert.equal(/<a\b[^>]*href/i.test(result.html), false, `${target} 不应生成链接`);
  }
});

test('引用式链接同样接受协议与站内目标校验', () => {
  const bad = render('[章节][g]\n\n[g]: /chapters/missing/');
  assert.ok(bad.errors.length > 0);
  assert.match(errorText(bad), /\/chapters\/missing\//);
  assert.equal(/<a\b[^>]*href/i.test(bad.html), false);

  const badProtocol = render('[点我][p]\n\n[p]: javascript:alert(1)');
  assert.ok(badProtocol.errors.length > 0);
  assert.equal(/<a\b/i.test(badProtocol.html), false);

  const good = render('[章节][g]\n\n[g]: /chapters/guide/');
  assert.deepEqual(good.errors, []);
  assert.match(good.html, /<a href="\/chapters\/guide\/">章节<\/a>/);
});

test('checkHref：不合法类型与空地址返回错误而不抛出', () => {
  const ctx = makeCtx();
  assert.equal(checkHref('', ctx).ok, false);
  assert.equal(checkHref('   ', ctx).ok, false);
  assert.equal(checkHref(null, ctx).ok, false);
  assert.equal(checkHref(123, ctx).ok, false);
  assert.equal(checkHref('/timeline/', ctx).ok, true);
  assert.equal(checkHref('/timeline/', ctx).kind, 'route');
  assert.equal(checkHref('https://example.com', ctx).ok, true);
  assert.equal(checkHref('https://example.com', ctx).external, true);
  assert.equal(checkHref('JavaScript:alert(1)', ctx).ok, false);
});

test('普通 Markdown 结构仍正常渲染（标题、强调、列表、代码、表格）', () => {
  const source = [
    '# 合成标题',
    '',
    '一段带 **加粗** 与 *强调* 的合成正文。',
    '',
    '- 项一',
    '- 项二',
    '',
    '```js',
    'const x = "<tag>";',
    '```',
    '',
    '| 列甲 | 列乙 |',
    '| --- | --- |',
    '| 一 | 二 |',
  ].join('\n');
  const result = render(source);
  assert.deepEqual(result.errors, []);
  // 正文标题统一降一级（h1→h2），保证页面唯一 h1 留给模板的页面标题
  assert.match(result.html, /<h2>合成标题<\/h2>/);
  assert.match(result.html, /<strong>加粗<\/strong>/);
  assert.match(result.html, /<em>强调<\/em>/);
  assert.match(result.html, /<ul>\s*<li>项一<\/li>/);
  assert.match(result.html, /<pre><code class="language-js">const x = &quot;&lt;tag&gt;&quot;;/);
  assert.match(result.html, /<table>/);
});

test('正文标题统一降一级：h1→h2 … h5→h6，h6 保持 h6，不产生第二个 h1', () => {
  const result = render('# 一级合成标题\n\n## 二级合成标题\n\n### 三级\n\n#### 四级\n\n##### 五级\n\n###### 六级\n\n# 另一个一级');
  assert.deepEqual(result.errors, []);
  assert.equal(/<h1\b/i.test(result.html), false, '正文不应输出 h1');
  assert.match(result.html, /<h2>一级合成标题<\/h2>/);
  assert.match(result.html, /<h3>二级合成标题<\/h3>/);
  assert.match(result.html, /<h4>三级<\/h4>/);
  assert.match(result.html, /<h5>四级<\/h5>/);
  assert.match(result.html, /<h6>五级<\/h6>/);
  assert.match(result.html, /<h6>六级<\/h6>/);
  assert.equal((result.html.match(/<h2>/g) ?? []).length, 2);
  // Setext 写法的标题同样降级
  const setext = render('Setext 合成标题\n===');
  assert.deepEqual(setext.errors, []);
  assert.equal(/<h1\b/i.test(setext.html), false);
  assert.match(setext.html, /<h2>Setext 合成标题<\/h2>/);
});
