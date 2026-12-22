(() => {
  'use strict';

  // 时间线渲染器：只负责把 timeline-data.js 里的文字渲染成卡片。
  // 数据文件不存在或为空 → 留白；格式有误 → 留白并显示一行小提示。
  const track = document.getElementById('timeline-track');
  const message = document.getElementById('timeline-message');
  if (!track) return;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const asText = (value) => (typeof value === 'string' ? value.trim() : '');

  // 故事入口只接受站内相对地址，拒绝 javascript:、外部网址和根路径。
  function safeHref(value) {
    const href = asText(value);
    if (!href) return null;
    if (/^(?:[a-z][a-z\d+.-]*:|\/|\\|\s)/i.test(href)) return null;
    if (/[\u0000-\u001f\u007f]/.test(href)) return null;
    return href;
  }

  function hideMessage() {
    if (!message) return;
    message.hidden = true;
    message.textContent = '';
  }

  function showMessage(text) {
    if (!message) return;
    message.textContent = text;
    message.hidden = false;
  }

  function clearTrack(hint) {
    track.replaceChildren();
    track.hidden = true;
    if (hint) showMessage(hint);
    else hideMessage();
  }

  function render(cards) {
    let malformed = false;
    const valid = [];
    for (const raw of cards) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        malformed = true;
        continue;
      }
      const title = asText(raw.title);
      if (!title) {
        malformed = true;
        continue;
      }
      valid.push(raw);
    }

    if (!valid.length) {
      clearTrack(malformed ? '时间线内容的格式好像写错了，请检查 timeline-data.js。' : '');
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const raw of valid) {
      const featured = raw.featured === true;
      const title = asText(raw.title);
      const entry = el('li', featured ? 'timeline-entry timeline-entry--gift' : 'timeline-entry');
      const card = el('article', featured ? 'tl-card tl-card--gift' : 'tl-card');

      const label = asText(raw.label);
      if (featured && label) card.append(el('p', 'tl-card__eyebrow', label));

      const date = asText(raw.date);
      const dateNote = asText(raw.dateNote);
      if (date || dateNote) {
        const dateLine = el('p', 'tl-card__date');
        if (date) {
          dateLine.append(document.createTextNode(date));
          if (dateNote) dateLine.append(el('span', null, dateNote));
        } else {
          dateLine.textContent = dateNote;
        }
        card.append(dateLine);
      }

      card.append(el('h2', null, title));

      const text = asText(raw.text);
      if (text) card.append(el('p', null, text));

      if (raw.link !== undefined && raw.link !== null) {
        if (typeof raw.link !== 'object' || Array.isArray(raw.link)) {
          malformed = true;
        } else {
          const href = safeHref(raw.link.href);
          if (!href) {
            malformed = true;
          } else {
            const action = el('p', 'tl-card__action');
            const anchor = el('a', 'btn btn--accent tl-card__btn');
            anchor.href = href;
            anchor.append(el('span', null, asText(raw.link.text) || '读这个故事'));
            const arrow = el('span', 'btn__arrow', '→');
            arrow.setAttribute('aria-hidden', 'true');
            anchor.append(arrow);
            action.append(anchor);
            card.append(action);
          }
        }
      }

      entry.append(card);
      fragment.append(entry);
    }

    track.replaceChildren(fragment);
    track.hidden = false;
    if (malformed) showMessage('有些时间线卡片没有写完整，已跳过。请检查 timeline-data.js。');
    else hideMessage();
  }

  // 动态加载数据文件：文件不存在（onerror）或为空 / 数组为空，都安静地留白。
  // 如果有语法错误，数据脚本会在 window 上报告 error（file:// 下也只会得到
  // 一条 "Script error."）；此时保留空时间线并显示一行可读的格式提示。
  let sawSyntaxError = false;
  const onWindowError = () => { sawSyntaxError = true; };
  window.addEventListener('error', onWindowError);

  const script = document.createElement('script');
  script.src = 'timeline-data.js';
  script.async = true;
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    window.removeEventListener('error', onWindowError);

    if (sawSyntaxError) {
      clearTrack('时间线内容的格式好像写错了，请检查 timeline-data.js。');
      return;
    }

    const cards = window.TIMELINE_CARDS;
    if (cards === undefined || cards === null) {
      clearTrack('');
      return;
    }
    if (!Array.isArray(cards)) {
      clearTrack('时间线内容的格式好像写错了，请检查 timeline-data.js。');
      return;
    }
    if (!cards.length) {
      clearTrack('');
      return;
    }
    render(cards);
  };

  // 让窗口级语法错误事件先派发，再检查数据；onload / onerror 任一发生都只处理一次。
  script.addEventListener('load', () => window.setTimeout(finish, 0));
  script.addEventListener('error', () => window.setTimeout(finish, 0));
  document.head.appendChild(script);
})();
