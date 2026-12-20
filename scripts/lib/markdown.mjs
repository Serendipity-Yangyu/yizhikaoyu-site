// Markdown 安全渲染 + 链接/图片检查。
//
// 约定：
// - markdown-it 关闭原始 HTML（html:false），原始标签只作为转义后的文字显示。
// - 链接协议白名单：http、https、mailto、tel（只作为读者可点击的普通超链接，不会自动加载资源）；
//   其余带协议的地址（javascript:、data:、vbscript:、file:、blob: 等）一律拒绝。
// - 正文里的站内地址必须以 / 开头（站点根路径）：路由 /、/timeline/、/timeline/<slug>/、/chapters/<slug>/，
//   或实际存在的 /media/、/assets/、/client/ 文件；也允许纯 #片段。相对路径不支持。
// - 正文图片只允许引用实际存在的 /media/ 本地文件（图片扩展名白名单）；外链图片会被拒绝并改回文字。

import MarkdownIt from 'markdown-it';
import { issue } from './errors.mjs';
import { IMAGE_EXTENSIONS_TEXT, isAllowedImageFile, isAllowedMediaFile } from './media.mjs';

const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_OR_SPACE_RE = /[\s\u0000-\u001f\u007f]+/g;

function reject(message) {
  return { ok: false, message };
}

/**
 * 校验以 / 开头的站内地址（可带 ?query 或 #fragment）。
 *
 * @param {string} raw
 * @param {{routes: Set<string>, mediaFiles: Set<string>, assetFiles: Set<string>, clientFiles: Set<string>}} ctx
 */
export function validateInternalUrl(raw, ctx) {
  if (raw.includes('\\')) return reject(`站内地址不能包含反斜杠：${raw}`);
  const suffixAt = raw.search(/[?#]/);
  const pathPart = suffixAt === -1 ? raw : raw.slice(0, suffixAt);
  let decoded;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    return reject(`站内地址的 URL 编码无效：${raw}`);
  }
  if (decoded.includes('\\') || CONTROL_RE.test(decoded)) {
    return reject(`站内地址包含不允许的字符：${raw}`);
  }
  if (!decoded.startsWith('/')) return reject(`站内地址必须以 / 开头：${raw}`);
  if (decoded === '/') return { ok: true, kind: 'route' };

  const rawSegments = decoded.slice(1).split('/');
  const trailingSlash = decoded.endsWith('/');
  if (trailingSlash) rawSegments.pop();
  if (rawSegments.length === 0 || rawSegments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return reject(`站内地址路径无效（不能包含空段、. 或 ..）：${raw}`);
  }

  // 1) 固定页面路由（结尾斜杠可省略；生成链接请用带结尾斜杠的规范形式）。
  const routeCandidate = `/${rawSegments.join('/')}/`;
  if (ctx.routes.has(routeCandidate)) return { ok: true, kind: 'route' };

  const head = rawSegments[0];
  const rel = rawSegments.slice(1).join('/');
  if (head === 'media' && rawSegments.length >= 2) {
    if (!ctx.mediaFiles.has(rel)) return reject(`站内地址引用的媒体文件不存在：${raw}`);
    if (!isAllowedMediaFile(rel)) return reject(`站内地址引用的媒体文件扩展名不在白名单内：${raw}`);
    return { ok: true, kind: 'media', rel };
  }
  if (head === 'assets' && rawSegments.length >= 2) {
    if (!ctx.assetFiles.has(rel)) return reject(`站内地址引用的静态资源不存在：${raw}`);
    return { ok: true, kind: 'asset', rel };
  }
  if (head === 'client' && rawSegments.length >= 2) {
    if (!ctx.clientFiles.has(rel)) return reject(`站内地址引用的客户端文件不存在：${raw}`);
    return { ok: true, kind: 'client', rel };
  }
  return reject(
    `站内地址指向不存在的路由或资源：${raw}（可用的页面路由只有 /、/timeline/、/timeline/<slug>/、/chapters/<slug>/；资源只能是实际存在的 /media/、/assets/、/client/ 文件）`,
  );
}

/**
 * 校验 Markdown 链接/图片的 URL。
 * 返回 {ok:true, external?:boolean, kind?:...} 或 {ok:false, message}。
 */
export function checkHref(raw, ctx) {
  if (typeof raw !== 'string') return reject('链接地址必须是字符串');
  const value = raw.trim();
  if (value.length === 0) return reject('链接地址不能为空');
  if (CONTROL_RE.test(value)) return reject(`链接地址不能包含控制字符：${raw}`);

  // 去掉空白/控制字符后再识别协议，防止 "java\tscript:" 之类的混淆写法。
  const compact = value.replace(CONTROL_OR_SPACE_RE, '');
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (!ALLOWED_SCHEMES.has(scheme)) {
      return reject(`不允许的链接协议「${scheme}:」：${value}`);
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      return reject(`链接协议中不能夹杂空白或控制字符：${value}`);
    }
    return { ok: true, external: true, scheme };
  }
  if (value.startsWith('//')) return reject(`不允许协议相对（// 开头）的外部地址：${value}`);
  if (value.startsWith('#')) return { ok: true, kind: 'fragment' };
  if (value.startsWith('/')) return validateInternalUrl(value, ctx);
  return reject(`内部链接必须以 / 开头（站点根路径），不支持相对路径或裸文件名：${value}`);
}

/**
 * 渲染一段 Markdown，并返回所有链接/图片相关的校验错误（不抛出）。
 *
 * @param {string} source Markdown 正文
 * @param {{file: string, routes: Set<string>, mediaFiles: Set<string>, assetFiles: Set<string>, clientFiles: Set<string>}} ctx
 * @returns {{html: string, errors: Array<{file: string|null, field: string|null, message: string}>}}
 */
export function renderMarkdown(source, ctx) {
  const errors = [];
  const seen = new Set();
  const report = (message) => {
    if (seen.has(message)) return;
    seen.add(message);
    errors.push(issue(ctx.file, 'body', message));
  };

  const md = new MarkdownIt({
    html: false, // 原始 HTML 一律转义
    linkify: false, // 不把裸文本自动变成外链
    typographer: false,
    breaks: false,
  });
  md.validateLink = (url) => {
    const result = checkHref(url, ctx);
    if (!result.ok) report(result.message);
    return result.ok;
  };

  const env = {};
  const tokens = md.parse(String(source ?? ''), env);

  // 在渲染前再走一遍 token 树：
  // - 链接必须通过同一套检查（双保险）；
  // - 图片只允许本地 /media/ 白名单文件；外链等不合格图片改回普通文字，绝不输出为 <img>；
  // - 正常情况下 html:false 不会产生 html_block / html_inline，若出现则报错。
  // 注意：行内 token（link_open、image 等）位于 inline 块的 children 里，必须递归检查。
  const visit = (list) => {
    for (const token of list ?? []) {
      if (token.type === 'link_open') {
        const href = token.attrGet('href') ?? '';
        const result = checkHref(href, ctx);
        if (!result.ok) {
          report(result.message);
          token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'href');
        }
      } else if (token.type === 'image') {
        const src = token.attrGet('src') ?? '';
        const result = validateInternalUrl(src, ctx);
        if (!result.ok || result.kind !== 'media' || !isAllowedImageFile(result.rel)) {
          report(
            `正文图片只允许引用实际存在的 /media/ 本地图片文件（${IMAGE_EXTENSIONS_TEXT}）：${src}` +
              (result.ok ? '' : `（${result.message}）`),
          );
          const alt = token.content ?? '';
          token.type = 'text';
          token.content = `![${alt}](${src})`;
          token.children = null;
          token.attrs = null;
        } else {
          // 与模板里的图片保持一致：懒加载、异步解码；不写死 width/height（保留原图比例，避免变形）。
          token.attrSet('loading', 'lazy');
          token.attrSet('decoding', 'async');
        }
      } else if (token.type === 'html_block' || token.type === 'html_inline') {
        report('正文不允许原始 HTML');
      } else if (token.type === 'heading_open' || token.type === 'heading_close') {
        // 每个页面由模板输出唯一 h1（页面主标题）；正文里的标题统一降一级：h1→h2 … h5→h6，h6 保持 h6。
        const level = Number(token.tag.slice(1));
        if (Number.isInteger(level) && level >= 1 && level < 6) token.tag = `h${level + 1}`;
      }
      if (Array.isArray(token.children) && token.children.length > 0) visit(token.children);
    }
  };
  visit(tokens);

  const html = md.renderer.render(tokens, md.options, env);
  return { html, errors };
}
