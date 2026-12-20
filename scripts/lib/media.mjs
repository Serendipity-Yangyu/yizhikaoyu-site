// 媒体引用校验：只接受 public/media/ 下的本地相对路径 media/...，并限制扩展名。
// 不读取二进制内容，也不联网。

/** 允许作为 cover / images 的位图扩展名（不含 svg：可携带脚本，不作为媒体发布）。 */
export const IMAGE_EXTENSIONS = Object.freeze(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif']);
/** 允许作为 audio 的扩展名。 */
export const AUDIO_EXTENSIONS = Object.freeze(['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.flac']);

export const IMAGE_EXTENSIONS_TEXT = IMAGE_EXTENSIONS.join(' ');
export const AUDIO_EXTENSIONS_TEXT = AUDIO_EXTENSIONS.join(' ');

/** 小写扩展名（含点）；没有扩展名或点开头返回 ''。 */
export function extensionOf(relPath) {
  const base = String(relPath).split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot).toLowerCase();
}

/**
 * 校验 frontmatter 中的媒体路径（cover / images[].src / audio）。
 *
 * @param {unknown} raw 原始字段值
 * @param {'image'|'audio'} kind 媒体种类
 * @param {Set<string>} mediaFiles public/media 下（非点文件）的相对路径集合，使用 / 分隔
 * @returns {{ok: true, src: string, rel: string} | {ok: false, message: string}}
 */
export function validateMediaRef(raw, kind, mediaFiles) {
  const allowed = kind === 'image' ? IMAGE_EXTENSIONS : AUDIO_EXTENSIONS;
  const allowedText = kind === 'image' ? IMAGE_EXTENSIONS_TEXT : AUDIO_EXTENSIONS_TEXT;
  const label = kind === 'image' ? '图片' : '音频';

  if (typeof raw !== 'string') {
    return { ok: false, message: `${label}路径必须是字符串，格式为 media/<public/media 下的相对路径>` };
  }
  if (raw.length === 0) {
    return { ok: false, message: `${label}路径不能为空；不需要${label}时请删除该字段` };
  }
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return { ok: false, message: `${label}路径不能包含控制字符` };
  }
  if (raw.includes('\\')) {
    return { ok: false, message: `${label}路径必须用 / 分隔，不能包含反斜杠：${raw}` };
  }
  if (!raw.startsWith('media/')) {
    return {
      ok: false,
      message: `只接受 public/media 下的本地相对路径，必须以 media/ 开头（不能是外链、绝对路径或 ./ 开头）：${raw}`,
    };
  }
  const rel = raw.slice('media/'.length);
  if (rel.length === 0) {
    return { ok: false, message: `${label}路径 media/ 后缺少文件名` };
  }
  if (/[?#]/.test(rel)) {
    return { ok: false, message: `${label}路径是文件路径，不能带 ? 查询串或 # 片段：${raw}` };
  }
  const segments = rel.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return { ok: false, message: `${label}路径不能包含空段、. 或 ..（禁止目录穿越）：${raw}` };
  }
  if (segments.some((seg) => seg.startsWith('.'))) {
    return { ok: false, message: `${label}路径不能指向隐藏文件或以点开头的目录：${raw}` };
  }
  const ext = extensionOf(rel);
  if (!allowed.includes(ext)) {
    return {
      ok: false,
      message: `${label}文件扩展名不被支持（${ext || '无扩展名'}）；${label}允许：${allowedText}：${raw}`,
    };
  }
  if (!mediaFiles.has(rel)) {
    return { ok: false, message: `引用的${label}不存在：public/media/${rel}（请确认文件已放入 public/media/ 且文件名大小写一致）` };
  }
  return { ok: true, src: `/media/${rel}`, rel };
}

/** 供 Markdown 内部资源链接检查使用：/media/... 必须是允许的图片或音频文件。 */
export function isAllowedMediaFile(rel) {
  const ext = extensionOf(rel);
  return IMAGE_EXTENSIONS.includes(ext) || AUDIO_EXTENSIONS.includes(ext);
}

/** 正文图片只接受图片扩展名（不能把音频等其它媒体当作 <img> 渲染）。 */
export function isAllowedImageFile(rel) {
  return IMAGE_EXTENSIONS.includes(extensionOf(rel));
}
