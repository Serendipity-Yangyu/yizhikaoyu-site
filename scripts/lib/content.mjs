// 内容读取与严格校验：content/timeline/*.md、content/chapters/*.md。
// 只读这两个目录顶层的 .md 文件（忽略 .gitkeep、点文件、非 .md、子目录和 content/_templates）。

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { issue } from './errors.mjs';
import { buildDateInterval, formatDateDisplay } from './dates.mjs';
import { arrangeTimeline } from './timeline.mjs';
import { validateMediaRef } from './media.mjs';
import { renderMarkdown } from './markdown.mjs';

/** 文件名（不含 .md）即 slug：小写 ASCII 字母、数字和短横线；不能以短横线开头/结尾或连续出现。 */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const TIMELINE_FIELDS = Object.freeze([
  'title',
  'summary',
  'date',
  'dateEnd',
  'dateLabel',
  'order',
  'chapter',
  'cover',
  'coverAlt',
  'images',
  'audio',
  'audioLabel',
  'audioKind',
  'audioRightsConfirmed',
  'audioTextAlt',
  'theme',
]);

export const CHAPTER_FIELDS = Object.freeze([
  'title',
  'summary',
  'date',
  'dateEnd',
  'dateLabel',
  'cover',
  'coverAlt',
  'images',
  'audio',
  'audioLabel',
  'audioKind',
  'audioRightsConfirmed',
  'audioTextAlt',
  'question',
  'theme',
  'timelineRef',
  'seasonEffect',
]);

const TIMELINE_HINTS = Object.freeze({
  timelineRef: 'timelineRef 仅章节（content/chapters/）可用；时间线节点请用 chapter 指向章节',
  question: 'question 仅章节允许设置，时间线节点不能使用',
  seasonEffect: 'seasonEffect 仅章节可设置，时间线节点不能使用',
});

const CHAPTER_HINTS = Object.freeze({
  order: 'order 仅时间线节点使用；章节没有 order',
  chapter: 'chapter 仅时间线节点使用；章节请用 timelineRef 指向时间线节点',
});

const AUDIO_COMPANION_FIELDS = Object.freeze(['audioLabel', 'audioKind', 'audioRightsConfirmed', 'audioTextAlt']);
const IMAGE_ITEM_FIELDS = Object.freeze(['src', 'alt', 'caption']);
const QUESTION_FIELDS = Object.freeze(['prompt', 'slots']);
const SLOT_FIELDS = Object.freeze(['id', 'label', 'acceptedAnswers']);
const EXPECTED_SLOT_IDS = Object.freeze(['reader', 'author']);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const has = (object, key) => Object.hasOwn(object, key);

function oneLine(text) {
  return String(text ?? '').split(/\r?\n/)[0];
}

function describeValue(value) {
  if (value === undefined) return '未提供';
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * 列出目录顶层参与构建的 Markdown 文件名（已排序）。
 * 只取：普通文件、文件名不以点开头、扩展名恰好是小写 .md。目录不存在时返回 []。
 */
export async function listMarkdownFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort(compareText);
}

/**
 * 拆分 frontmatter。返回 null 表示格式不符合（缺少开头/结束分隔行）。
 * 支持 BOM 与 CRLF；结束分隔行可为 --- 或 ...。
 *
 * @param {string} text
 * @returns {{yamlText: string, body: string} | null}
 */
export function splitFrontmatter(text) {
  if (typeof text !== 'string') return null;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/.exec(source);
  if (!match) return null;
  const rest = source.slice(match[0].length);
  return { yamlText: match[1], body: rest.replace(/^\r?\n/, '') };
}

function parseYamlMapping(yamlText, file, errors) {
  let doc;
  try {
    doc = parseDocument(yamlText, { uniqueKeys: true, prettyErrors: false, strict: true });
  } catch (error) {
    errors.push(issue(file, 'frontmatter', `YAML 解析失败：${oneLine(error?.message ?? error)}`));
    return null;
  }
  if (doc.errors && doc.errors.length > 0) {
    for (const error of doc.errors) {
      errors.push(issue(file, 'frontmatter', `YAML 解析失败：${oneLine(error.message)}`));
    }
    return null;
  }
  let data;
  try {
    data = doc.toJS({ maxAliasCount: 50 });
  } catch (error) {
    errors.push(issue(file, 'frontmatter', `YAML 解析失败：${oneLine(error?.message ?? error)}`));
    return null;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(issue(file, 'frontmatter', 'frontmatter 必须是非空的键值映射（形如 key: value），不能是数组、纯文本或空内容'));
    return null;
  }
  return data;
}

function checkKeys(data, allowed, hints, file, errors, label) {
  for (const key of Object.keys(data)) {
    if (allowed.includes(key)) continue;
    if (has(hints, key)) errors.push(issue(file, key, hints[key]));
    else errors.push(issue(file, key, `未知字段「${key}」。${label}允许的字段：${allowed.join('、')}`));
  }
}

function validateTitle(data, file, errors) {
  if (!has(data, 'title')) {
    errors.push(issue(file, 'title', '缺少必填字段 title'));
    return null;
  }
  if (!isNonEmptyString(data.title)) {
    errors.push(issue(file, 'title', 'title 必须是非空字符串'));
    return null;
  }
  return data.title.trim();
}

function validateSummary(data, file, errors) {
  if (!has(data, 'summary') || data.summary === null) return null;
  if (typeof data.summary !== 'string') {
    errors.push(issue(file, 'summary', `summary 必须是字符串（当前为 ${describeValue(data.summary)}）；不需要摘要请删除该字段或写 null`));
    return null;
  }
  return data.summary.trim() === '' ? null : data.summary.trim();
}

function validateTheme(data, file, errors) {
  if (!has(data, 'theme') || data.theme === null) return null;
  if (!isNonEmptyString(data.theme)) {
    errors.push(issue(file, 'theme', 'theme 必须是非空字符串；要取消分类请删除该字段'));
    return null;
  }
  return data.theme.trim();
}

/**
 * 读取并校验 date / dateEnd / dateLabel。返回 { interval, dateLabel, hasDateValue }。
 * 是否要求“必须有日期”由调用方（时间线）再判断。
 */
function readDateFields(data, file, errors) {
  const rawDate = has(data, 'date') ? data.date : undefined;
  const rawEnd = has(data, 'dateEnd') ? data.dateEnd : undefined;
  const rawLabel = has(data, 'dateLabel') ? data.dateLabel : undefined;
  const hasDateValue = rawDate !== undefined && rawDate !== null;

  if (rawDate === null) {
    errors.push(issue(file, 'date', 'date 不能为 null；没有结构化日期时请删除 date，改用非空 dateLabel 与整数 order'));
  }

  // YAML 会把未加引号的四位年份（如 date: 2026）解析成数字；这里把它规范成 'YYYY' 字符串再校验，
  // 其余数字（20261、2026.5 等）仍按类型错误拒绝。YYYY-MM / YYYY-MM-DD 在 YAML 中本来就是字符串。
  const normalizeDateScalar = (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999 ? String(value) : value;

  // dateEnd: null 视为未提供结束日期。
  const endArg = rawEnd === undefined || rawEnd === null ? undefined : normalizeDateScalar(rawEnd);
  const result = buildDateInterval(
    rawDate === undefined || rawDate === null ? undefined : normalizeDateScalar(rawDate),
    endArg,
  );
  let interval = null;
  if (result.ok) interval = result.interval;
  else for (const error of result.errors) errors.push(issue(file, error.field, error.message));

  let dateLabel = null;
  if (rawLabel !== undefined && rawLabel !== null) {
    if (!isNonEmptyString(rawLabel)) {
      errors.push(issue(file, 'dateLabel', 'dateLabel 必须是非空字符串；不使用请删除该字段'));
    } else {
      dateLabel = rawLabel.trim();
    }
  }

  if (hasDateValue && dateLabel !== null) {
    errors.push(issue(file, 'dateLabel', 'date 与 dateLabel 不能同时使用；有结构化日期时，显示值由 date/dateEnd 按原精度生成'));
  }

  return { interval, dateLabel, hasDateValue };
}

function readCover(data, file, errors, mediaFiles) {
  const hasCover = has(data, 'cover') && data.cover !== null;
  if (!hasCover) {
    if (has(data, 'coverAlt')) {
      errors.push(issue(file, 'coverAlt', 'coverAlt 只能与 cover 一起使用；没有封面请删除 coverAlt'));
    }
    return null;
  }
  let alt = null;
  if (!has(data, 'coverAlt')) {
    errors.push(issue(file, 'coverAlt', '提供 cover 时必须同时提供 coverAlt；装饰封面请显式写空字符串 ""，有意义的封面请写替代文本'));
  } else if (typeof data.coverAlt !== 'string') {
    errors.push(issue(file, 'coverAlt', `coverAlt 必须是字符串（装饰封面用空字符串 ""）；当前为 ${describeValue(data.coverAlt)}`));
  } else {
    alt = data.coverAlt;
  }
  const ref = validateMediaRef(data.cover, 'image', mediaFiles);
  if (!ref.ok) {
    errors.push(issue(file, 'cover', ref.message));
    return null;
  }
  return alt === null ? null : { src: ref.src, alt };
}

function readImages(data, file, errors, mediaFiles) {
  if (!has(data, 'images') || data.images === null) return [];
  if (!Array.isArray(data.images)) {
    errors.push(issue(file, 'images', 'images 必须是对象数组，每项形如 { src, alt, caption? }'));
    return [];
  }
  const images = [];
  data.images.forEach((item, index) => {
    const field = `images[${index}]`;
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(issue(file, field, 'images 的每一项必须是包含 src 与 alt 的对象'));
      return;
    }
    for (const key of Object.keys(item)) {
      if (!IMAGE_ITEM_FIELDS.includes(key)) {
        errors.push(issue(file, `${field}.${key}`, `images 项不支持字段「${key}」；只允许 src、alt、caption`));
      }
    }

    let src = null;
    if (!has(item, 'src')) {
      errors.push(issue(file, `${field}.src`, '缺少必填字段 src（media/... 本地图片路径）'));
    } else {
      const ref = validateMediaRef(item.src, 'image', mediaFiles);
      if (!ref.ok) errors.push(issue(file, `${field}.src`, ref.message));
      else src = ref.src;
    }

    let alt = null;
    if (!has(item, 'alt')) {
      errors.push(issue(file, `${field}.alt`, '缺少必填字段 alt；有意义的图片写替代文本，装饰图请显式写空字符串 ""'));
    } else if (typeof item.alt !== 'string') {
      errors.push(issue(file, `${field}.alt`, `alt 必须是字符串（装饰图用空字符串 ""）；当前为 ${describeValue(item.alt)}`));
    } else {
      alt = item.alt;
    }

    let caption = null;
    if (has(item, 'caption') && item.caption !== null) {
      if (typeof item.caption !== 'string') {
        errors.push(issue(file, `${field}.caption`, `caption 必须是字符串，或省略/写 null；当前为 ${describeValue(item.caption)}`));
      } else if (item.caption.trim() !== '') {
        caption = item.caption.trim();
      }
    }

    if (src !== null && alt !== null) images.push({ src, alt, caption });
  });
  return images;
}

function readAudio(data, file, errors, mediaFiles) {
  const hasAudio = has(data, 'audio') && data.audio !== null;
  if (!hasAudio) {
    for (const key of AUDIO_COMPANION_FIELDS) {
      if (has(data, key)) {
        errors.push(issue(file, key, `${key} 需要与 audio 一起使用；没有 audio 时请删除该字段`));
      }
    }
    return null;
  }

  const ref = validateMediaRef(data.audio, 'audio', mediaFiles);
  if (!ref.ok) errors.push(issue(file, 'audio', ref.message));

  let label = null;
  if (!has(data, 'audioLabel')) {
    errors.push(issue(file, 'audioLabel', '提供 audio 时必须同时提供非空 audioLabel（曲名或曲目说明，会显示在播放器旁）'));
  } else if (!isNonEmptyString(data.audioLabel)) {
    errors.push(issue(file, 'audioLabel', 'audioLabel 必须是非空字符串'));
  } else {
    label = data.audioLabel.trim();
  }

  let kind = 'bgm';
  if (has(data, 'audioKind')) {
    if (data.audioKind === 'bgm' || data.audioKind === 'voice') kind = data.audioKind;
    else errors.push(issue(file, 'audioKind', `audioKind 只能是 bgm 或 voice（默认 bgm）；当前为 ${describeValue(data.audioKind)}`));
  }

  let rightsConfirmed;
  if (has(data, 'audioRightsConfirmed')) {
    if (typeof data.audioRightsConfirmed === 'boolean') rightsConfirmed = data.audioRightsConfirmed;
    else errors.push(issue(file, 'audioRightsConfirmed', 'audioRightsConfirmed 必须是布尔值 true 或 false（不要加引号）'));
  }

  let textAlt = null;
  if (has(data, 'audioTextAlt') && data.audioTextAlt !== null) {
    if (typeof data.audioTextAlt !== 'string') {
      errors.push(issue(file, 'audioTextAlt', 'audioTextAlt 必须是字符串（作为语音/歌词的文字替代）'));
    } else if (data.audioTextAlt.trim() !== '') {
      textAlt = data.audioTextAlt.trim();
    }
  }

  if (kind === 'voice') {
    if (rightsConfirmed !== true) {
      errors.push(issue(file, 'audioRightsConfirmed', 'audioKind 为 voice 时必须显式设置 audioRightsConfirmed: true（确认语音/歌词版权已获授权）'));
    }
    if (textAlt === null) {
      errors.push(issue(file, 'audioTextAlt', 'audioKind 为 voice 时必须提供非空 audioTextAlt，作为语音/歌词的文字替代'));
    }
  }

  if (ref.ok && label !== null) return { src: ref.src, label, kind, textAlt };
  return null;
}

function readQuestion(data, file, errors) {
  if (!has(data, 'question') || data.question === null) return null;
  const question = data.question;
  if (typeof question !== 'object' || Array.isArray(question)) {
    errors.push(issue(file, 'question', 'question 必须是包含 prompt 与 slots 的对象'));
    return null;
  }
  for (const key of Object.keys(question)) {
    if (!QUESTION_FIELDS.includes(key)) {
      errors.push(issue(file, `question.${key}`, `question 不支持字段「${key}」；只允许 prompt、slots`));
    }
  }

  let prompt = null;
  if (!isNonEmptyString(question.prompt)) {
    errors.push(issue(file, 'question.prompt', 'question.prompt 必须是非空字符串'));
  } else {
    prompt = question.prompt.trim();
  }

  const slots = [];
  let slotsCountOk = false;
  if (!Array.isArray(question.slots)) {
    errors.push(issue(file, 'question.slots', 'question.slots 必须是数组，且恰好包含 reader → author 两个槽位'));
  } else {
    slotsCountOk = question.slots.length === 2;
    if (!slotsCountOk) {
      errors.push(
        issue(
          file,
          'question.slots',
          `question.slots 必须恰好包含两个槽位，顺序固定为 reader（你/读者）→ author（我/作者）；当前为 ${question.slots.length} 个`,
        ),
      );
    }
    question.slots.forEach((slot, index) => {
      const field = `question.slots[${index}]`;
      if (slot === null || typeof slot !== 'object' || Array.isArray(slot)) {
        errors.push(issue(file, field, '槽位必须是包含 id、label、acceptedAnswers 的对象'));
        return;
      }
      for (const key of Object.keys(slot)) {
        if (!SLOT_FIELDS.includes(key)) {
          errors.push(issue(file, `${field}.${key}`, `槽位不支持字段「${key}」；只允许 id、label、acceptedAnswers`));
        }
      }

      let id = null;
      if (slot.id !== 'reader' && slot.id !== 'author') {
        errors.push(issue(file, `${field}.id`, `槽位 id 只能是 reader 或 author（当前为 ${describeValue(slot.id)}）；顺序固定为 reader → author`));
      } else {
        id = slot.id;
        const expected = EXPECTED_SLOT_IDS[index];
        if (expected === undefined) {
          errors.push(issue(file, `${field}.id`, '多余的槽位：question 只允许 reader → author 两个槽位，不能增加第三个槽位'));
        } else if (id !== expected) {
          errors.push(issue(file, `${field}.id`, `槽位顺序错误：第 ${index + 1} 个槽位必须是 ${expected}，当前为 ${id}；固定顺序为 reader（你）→ author（我）`));
        }
      }

      let label = null;
      if (!isNonEmptyString(slot.label)) {
        errors.push(issue(file, `${field}.label`, '槽位的 label 必须是非空字符串（作为输入框的可见标签）'));
      } else {
        label = slot.label.trim();
      }

      let acceptedAnswers = null;
      if (!Array.isArray(slot.acceptedAnswers)) {
        errors.push(issue(file, `${field}.acceptedAnswers`, 'acceptedAnswers 必须是非空字符串数组（同义答案列表，不是多道题）'));
      } else if (slot.acceptedAnswers.length === 0) {
        errors.push(issue(file, `${field}.acceptedAnswers`, 'acceptedAnswers 不能为空数组：每个槽位至少需要一个可接受答案'));
      } else {
        let allValid = true;
        slot.acceptedAnswers.forEach((answer, answerIndex) => {
          if (!isNonEmptyString(answer)) {
            allValid = false;
            errors.push(issue(file, `${field}.acceptedAnswers[${answerIndex}]`, `acceptedAnswers 的每一项都必须是非空字符串（当前为 ${describeValue(answer)}）`));
          }
        });
        if (allValid) acceptedAnswers = [...slot.acceptedAnswers];
      }

      if (id !== null && label !== null && acceptedAnswers !== null) {
        slots.push({ id, label, acceptedAnswers });
      }
    });
  }

  if (prompt === null || !slotsCountOk) return null;
  if (slots.length !== 2 || slots[0].id !== 'reader' || slots[1].id !== 'author') return null;
  return { prompt, slots };
}

function renderBody(body, ctx, errors, file) {
  const text = typeof body === 'string' ? body : '';
  if (text.trim() === '') return null;
  const rendered = renderMarkdown(text, { ...ctx.linkCtx, file });
  for (const error of rendered.errors) errors.push(error);
  return rendered.html;
}

function validateTimeline({ slug, file, data, body, ctx, errors }) {
  checkKeys(data, TIMELINE_FIELDS, TIMELINE_HINTS, file, errors, '时间线节点');

  const draft = {
    type: 'timeline',
    slug,
    file,
    title: validateTitle(data, file, errors),
    summary: validateSummary(data, file, errors),
    theme: validateTheme(data, file, errors),
    interval: null,
    dateLabel: null,
    canBeUndated: false,
    order: null,
    orderInvalid: false,
    chapterSlug: null,
    chapterTitle: null,
    bodyHtml: null,
    cover: null,
    images: [],
    audio: null,
    question: null,
  };

  // 日期 / 标签
  const dates = readDateFields(data, file, errors);
  draft.interval = dates.interval;
  draft.dateLabel = dates.dateLabel;
  draft.canBeUndated = !dates.hasDateValue && dates.dateLabel !== null;
  if (!dates.hasDateValue && !has(data, 'dateLabel')) {
    errors.push(issue(file, 'date', '时间线条目必须提供 date，或提供 dateLabel 并同时提供整数 order（dateLabel 只用于没有结构化日期的条目）'));
  } else if (!dates.hasDateValue && has(data, 'dateLabel') && data.dateLabel === null) {
    errors.push(issue(file, 'date', '时间线条目必须提供 date，或提供非空 dateLabel 与整数 order；当前 date 与 dateLabel 都缺省'));
  }

  // order：类型不合法立即报错；缺失/重复由分簇排序阶段按规则检查。
  if (has(data, 'order') && data.order !== null) {
    if (Number.isSafeInteger(data.order)) {
      draft.order = data.order;
    } else {
      draft.orderInvalid = true;
      errors.push(issue(file, 'order', `order 必须是整数（当前为 ${describeValue(data.order)}）；不支持小数、字符串或布尔值`));
    }
  }

  // 章节引用
  if (has(data, 'chapter') && data.chapter !== null) {
    if (!isNonEmptyString(data.chapter)) {
      errors.push(issue(file, 'chapter', 'chapter 必须是非空字符串：content/chapters/<slug>.md 的文件名（不含 .md）；不使用请删除该字段'));
    } else {
      const target = data.chapter.trim();
      if (ctx.chapterSlugs.has(target)) {
        draft.chapterSlug = target;
        draft.chapterTitle = ctx.chapterTitles.get(target) ?? null;
      } else {
        errors.push(issue(file, 'chapter', `chapter 指向不存在的章节「${target}」（应存在 content/chapters/${target}.md）`));
      }
    }
  }

  // 媒体 / 主题
  draft.cover = readCover(data, file, errors, ctx.mediaFiles);
  draft.images = readImages(data, file, errors, ctx.mediaFiles);
  draft.audio = readAudio(data, file, errors, ctx.mediaFiles);
  draft.bodyHtml = renderBody(body, { linkCtx: ctx.linkCtx }, errors, file);

  if (draft.summary === null && draft.bodyHtml === null && draft.chapterSlug === null) {
    errors.push(issue(file, 'summary', '时间线节点至少需要 summary、Markdown 正文或有效的 chapter 引用之一（summary 是可选字段，但三者不能同时缺省）'));
  }
  return draft;
}

function validateChapter({ slug, file, data, body, ctx, errors }) {
  checkKeys(data, CHAPTER_FIELDS, CHAPTER_HINTS, file, errors, '章节');

  const draft = {
    type: 'chapter',
    slug,
    file,
    title: validateTitle(data, file, errors),
    summary: validateSummary(data, file, errors),
    theme: validateTheme(data, file, errors),
    interval: null,
    dateLabel: null,
    bodyHtml: null,
    timelineRef: null,
    cover: null,
    images: [],
    audio: null,
    question: null,
    seasonEffect: 'none',
  };

  const dates = readDateFields(data, file, errors);
  draft.interval = dates.interval;
  draft.dateLabel = dates.dateLabel;

  // 章节必须有非空 Markdown 正文
  const rawBody = typeof body === 'string' ? body : '';
  if (rawBody.trim() === '') {
    errors.push(issue(file, 'body', '章节必须有非空 Markdown 正文（frontmatter 之后的正文不能为空或只有空白）'));
  }
  draft.bodyHtml = renderBody(rawBody, { linkCtx: ctx.linkCtx }, errors, file);

  // 时间线引用
  if (has(data, 'timelineRef') && data.timelineRef !== null) {
    if (!isNonEmptyString(data.timelineRef)) {
      errors.push(issue(file, 'timelineRef', 'timelineRef 必须是非空字符串：content/timeline/<slug>.md 的文件名（不含 .md）；不使用请删除该字段'));
    } else {
      const target = data.timelineRef.trim();
      if (ctx.timelineSlugs.has(target)) draft.timelineRef = target;
      else errors.push(issue(file, 'timelineRef', `timelineRef 指向不存在的时间线节点「${target}」（应存在 content/timeline/${target}.md）`));
    }
  }

  draft.cover = readCover(data, file, errors, ctx.mediaFiles);
  draft.images = readImages(data, file, errors, ctx.mediaFiles);
  draft.audio = readAudio(data, file, errors, ctx.mediaFiles);
  draft.question = readQuestion(data, file, errors);

  // 章节季节效果：缺省 none；只接受 none / snow
  if (has(data, 'seasonEffect')) {
    if (data.seasonEffect === 'none' || data.seasonEffect === 'snow') {
      draft.seasonEffect = data.seasonEffect;
    } else {
      errors.push(issue(file, 'seasonEffect', `seasonEffect 只能是 none 或 snow（默认 none）；当前为 ${describeValue(data.seasonEffect)}`));
    }
  }

  return draft;
}

function toEntry(draft) {
  const interval = draft.interval;
  return {
    slug: draft.slug,
    title: draft.title,
    summary: draft.summary,
    date: interval ? interval.date : null,
    dateEnd: interval ? interval.dateEnd : null,
    dateLabel: draft.dateLabel,
    startYear: interval ? interval.startYear : null,
    dateDisplay: interval ? formatDateDisplay(interval.date, interval.dateEnd) : draft.dateLabel,
    order: draft.order,
    chapterSlug: draft.chapterSlug,
    chapterTitle: draft.chapterTitle,
    bodyHtml: draft.bodyHtml,
    cover: draft.cover,
    images: draft.images,
    audio: draft.audio,
    question: null,
    theme: draft.theme,
  };
}

function toChapter(draft) {
  const interval = draft.interval;
  return {
    slug: draft.slug,
    title: draft.title,
    summary: draft.summary,
    date: interval ? interval.date : null,
    dateEnd: interval ? interval.dateEnd : null,
    dateLabel: draft.dateLabel,
    dateDisplay: interval ? formatDateDisplay(interval.date, interval.dateEnd) : draft.dateLabel,
    bodyHtml: draft.bodyHtml,
    timelineRef: draft.timelineRef,
    cover: draft.cover,
    images: draft.images,
    audio: draft.audio,
    question: draft.question,
    theme: draft.theme,
    seasonEffect: draft.seasonEffect,
  };
}

/**
 * 读取并校验全部内容，成功时按契约第 3 节返回时间线视图模型；失败时返回全部 errors（不生成任何模型）。
 *
 * @param {{contentDir: string, publicDir: string, mediaFiles: Set<string>, assetFiles: Set<string>, clientFiles: Set<string>}} options
 */
export async function loadContent({ contentDir, publicDir, mediaFiles, assetFiles, clientFiles }) {
  const errors = [];
  const timelineDir = path.join(contentDir, 'timeline');
  const chaptersDir = path.join(contentDir, 'chapters');
  const timelineNames = await listMarkdownFiles(timelineDir);
  const chapterNames = await listMarkdownFiles(chaptersDir);

  const collect = (names, dirName) => {
    const list = [];
    const seen = new Map();
    for (const name of names) {
      const slug = name.slice(0, -'.md'.length);
      const file = `content/${dirName}/${name}`;
      if (!SLUG_RE.test(slug)) {
        errors.push(
          issue(
            file,
            'slug',
            `文件名「${name}」不是合法 slug：文件名（不含 .md）就是 slug，只能由小写 ASCII 字母、数字和单个短横线组成，不能以下划线开头、不能含大写/中文/空格/点，也不能以短横线开头、结尾或连续出现`,
          ),
        );
        continue;
      }
      if (seen.has(slug)) {
        errors.push(issue(file, 'slug', `slug 重复：${seen.get(slug)} 与 ${file} 都使用「${slug}」；同一目录内 slug 必须唯一`));
        continue;
      }
      seen.set(slug, file);
      list.push({ name, slug, file, abs: path.join(dirName === 'timeline' ? timelineDir : chaptersDir, name) });
    }
    return list;
  };

  const timelineFiles = collect(timelineNames, 'timeline');
  const chapterFiles = collect(chapterNames, 'chapters');

  // 路由集合包含所有合法 slug 的 .md 文件（即使其内容稍后校验失败），避免把“目标存在但自身有错”误报成断链。
  const routes = new Set(['/', '/timeline/']);
  for (const item of timelineFiles) routes.add(`/timeline/${item.slug}/`);
  for (const item of chapterFiles) routes.add(`/chapters/${item.slug}/`);
  const linkCtx = { routes, mediaFiles, assetFiles, clientFiles };

  // 第一遍：读取并解析 frontmatter / body。
  const parsedTimeline = [];
  const parsedChapters = [];
  const readAll = async (files, bucket) => {
    for (const item of files) {
      let text;
      try {
        text = await readFile(item.abs, 'utf8');
      } catch (error) {
        errors.push(issue(item.file, 'frontmatter', `无法读取文件：${oneLine(error?.message ?? error)}`));
        continue;
      }
      const split = splitFrontmatter(text);
      if (split === null) {
        errors.push(issue(item.file, 'frontmatter', '缺少有效的 YAML frontmatter：文件必须以单独一行 --- 开始，并以单独一行 ---（或 ...）结束'));
        continue;
      }
      const data = parseYamlMapping(split.yamlText, item.file, errors);
      if (data === null) continue;
      bucket.push({ ...item, data, body: split.body });
    }
  };
  await readAll(timelineFiles, parsedTimeline);
  await readAll(chapterFiles, parsedChapters);

  // 供关系解析用的目标标题（即使目标文件自身还有别的字段错误，也尽量给出标题）。
  const chapterTitles = new Map();
  for (const item of parsedChapters) {
    if (isNonEmptyString(item.data.title)) chapterTitles.set(item.slug, item.data.title.trim());
  }
  const ctx = {
    linkCtx,
    mediaFiles,
    assetFiles,
    clientFiles,
    chapterSlugs: new Set(chapterFiles.map((item) => item.slug)),
    timelineSlugs: new Set(timelineFiles.map((item) => item.slug)),
    chapterTitles,
  };

  // 第二遍：按类型做严格 schema 校验。
  const timelineDrafts = parsedTimeline.map((item) => validateTimeline({ ...item, ctx, errors }));
  const chapterDrafts = parsedChapters.map((item) => validateChapter({ ...item, ctx, errors }));

  // 第三遍：重叠分簇与 order 校验（只使用日期字段本身合法的条目）。
  const datedItems = timelineDrafts
    .filter((draft) => draft.interval !== null)
    .map((draft) => ({ ...draft, startDay: draft.interval.startDay, endDay: draft.interval.endDay }));
  const undatedItems = timelineDrafts.filter((draft) => draft.interval === null && draft.canBeUndated);
  const arranged = arrangeTimeline(datedItems, undatedItems);
  for (const error of arranged.errors) errors.push(error);

  if (errors.length > 0) {
    return { ok: false, errors, timeline: null, entriesBySlug: null, chaptersBySlug: null, timelineEntries: null };
  }

  // 第四遍：映射为契约视图模型。
  const entriesBySlug = new Map();
  const chaptersBySlug = new Map();
  const toEntries = (drafts) =>
    drafts.map((draft) => {
      const entry = toEntry(draft);
      entriesBySlug.set(entry.slug, entry);
      return entry;
    });

  const datedClusters = arranged.datedClusters.map((cluster) => ({ entries: toEntries(cluster.entries) }));
  const undated = toEntries(arranged.undated);
  const timelineEntries = [...datedClusters.flatMap((cluster) => cluster.entries), ...undated];

  const chapters = chapterDrafts.map((draft) => {
    const chapter = toChapter(draft);
    chaptersBySlug.set(chapter.slug, chapter);
    return chapter;
  });

  // years：所有有结构化日期的时间线条目 startYear 去重后升序；id = year-<四位年份>。
  const yearSet = new Set();
  for (const entry of timelineEntries) if (entry.startYear !== null) yearSet.add(entry.startYear);
  const years = [...yearSet]
    .sort((a, b) => a - b)
    .map((year) => {
      const label = String(year).padStart(4, '0');
      return { label, id: `year-${label}` };
    });

  // themes：只包含实际出现在时间线条目上的 theme；顺序按时间线展示顺序中首次出现；
  // id 依次为 theme-1、theme-2…；entries 是同一批节点引用，只供模板渲染链接列表。
  /** @type {Map<string, {name: string, id: string, entries: any[]}>} */
  const themeMap = new Map();
  for (const entry of timelineEntries) {
    if (entry.theme === null) continue;
    let group = themeMap.get(entry.theme);
    if (!group) {
      group = { name: entry.theme, id: `theme-${themeMap.size + 1}`, entries: [] };
      themeMap.set(entry.theme, group);
    }
    group.entries.push(entry);
  }
  const themes = [...themeMap.values()];

  return {
    ok: true,
    errors: [],
    timeline: { datedClusters, undated, years, themes },
    entriesBySlug,
    chaptersBySlug,
    timelineEntries,
    chapters,
  };
}
