// 个人故事档案 · 浏览器端渐进增强（开发2）
//
// 本文件是可原生加载的 ESM，不经 bundler、不依赖第三方库。
// 它只负责四件事：
//   1. 同源普通跳转后把焦点放到目标页 h1，并避开 back/forward、刷新与首次直接加载；
//   2. 章节问题：隐藏正文并显示表单，全部答对后揭示正文（答案只存在于当前页面的输入框内存里）；
//   3. 音频：自定义播放/暂停/静音按钮，用户手势后才播放，首次播放前把音量设为 0.2；
//   4. 章节雪效：仅 data-season-effect="snow" 且未开启减少动态时短暂飘落，可随时关闭；
//      内部计时 7500ms，为计时器抖动留出余量，保证从启动到移除实际不超过 8 秒。
//
// 页面内容不依赖本脚本：没有 JS 时正文可读、音频保留原生控件且不自动播放、雪效不启动。
// 本脚本不发起任何网络请求，不向任何存储写入数据，也不输出答案或阅读行为。

import { evaluateAnswer, slotMatches } from '../client/question-match.js';

const doc = document;
const SNOW_MAX_MS = 7500; // 7.5s + 计时器/事件循环抖动余量，实际移除时刻仍 < 8s

/* ------------------------------------------------------------------ */
/* 1. 导航后的焦点管理                                                  */
/* ------------------------------------------------------------------ */

/**
 * 只在「同源普通导航」形成的页面加载里把焦点移到主标题：
 * - Navigation Timing 的 type 必须是 "navigate"：reload、back_forward 一律跳过，
 *   所以浏览器前进/后退（含 bfcache 恢复）原本的焦点不会被覆盖。
 * - document.referrer 必须同源：地址栏直接打开、书签、外部来源都没有同源 referrer，
 *   所以首次直接加载不会抢焦点。
 * - 焦点用 preventScroll，避免页面从顶部跳动；h1 本身带 tabindex="-1"。
 * 页内锚点（跳过链接、年份/主题跳转、回到顶部）不触发页面加载，由浏览器原生处理。
 */
function initNavigationFocus() {
  let navType = '';
  try {
    const entries = performance.getEntriesByType('navigation');
    if (entries && entries.length && entries[0] && typeof entries[0].type === 'string') {
      navType = entries[0].type;
    }
  } catch (_) {
    navType = '';
  }
  if (navType !== 'navigate') return;

  let sameOriginReferrer = false;
  try {
    if (doc.referrer) sameOriginReferrer = new URL(doc.referrer).origin === window.location.origin;
  } catch (_) {
    sameOriginReferrer = false;
  }
  if (!sameOriginReferrer) return;

  const heading = doc.querySelector('main h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  try {
    heading.focus({ preventScroll: true });
  } catch (_) {
    heading.focus();
  }
}

/* ------------------------------------------------------------------ */
/* 2. 音频播放器                                                        */
/* ------------------------------------------------------------------ */

function initAudioPlayers() {
  doc.querySelectorAll('[data-audio-player]').forEach((root) => {
    if (root.dataset.audioReady === 'true') return;
    const audio = root.querySelector('audio');
    const controls = root.querySelector('[data-audio-controls]');
    const playBtn = root.querySelector('[data-audio-play]');
    const muteBtn = root.querySelector('[data-audio-mute]');
    const status = root.querySelector('[data-audio-status]');
    const labelNode = root.querySelector('[data-audio-label]');
    if (!audio || !controls || !playBtn || !muteBtn || typeof audio.play !== 'function') return;

    root.dataset.audioReady = 'true';
    const label = (labelNode && labelNode.textContent ? labelNode.textContent.trim() : '') || '音频';
    const playText = playBtn.querySelector('[data-audio-play-text]');
    let volumePrepared = false;
    let attemptSeq = 0;
    let failed = false;

    // 初始化：确保不自动播放、不重复控件（移除原生 controls，显示自定义按钮）。
    audio.autoplay = false;
    audio.removeAttribute('autoplay');
    audio.removeAttribute('controls');
    controls.hidden = false;
    root.classList.add('is-enhanced');

    const setStatus = (message) => {
      if (status) status.textContent = message;
    };

    const syncPlayState = () => {
      const playing = !audio.paused && !audio.ended;
      // 出错后的 pause 事件不能把 error 状态覆盖成 paused（错误提示需要保持可见）。
      root.dataset.audioState = playing ? 'playing' : failed ? 'error' : audio.ended ? 'ended' : 'paused';
      const name = playing ? '暂停' : '播放';
      if (playText) playText.textContent = name;
      playBtn.setAttribute('aria-label', `${name}：${label}`);
    };

    const syncMuteState = () => {
      const muted = Boolean(audio.muted);
      muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      root.dataset.audioMuted = muted ? 'true' : 'false';
    };

    const handleFailure = () => {
      failed = true;
      root.dataset.audioState = 'error';
      if (playText) playText.textContent = '播放';
      playBtn.setAttribute('aria-label', `播放：${label}`);
      setStatus('音频暂时无法播放，正文仍可继续阅读。');
    };

    const prepareVolume = () => {
      if (volumePrepared) return;
      volumePrepared = true;
      try {
        // 仅在首次 play() 之前设置一次；不支持的平台会忽略或抛出，均不影响静音按钮。
        audio.volume = 0.2;
      } catch (_) {
        /* 忽略：继续用浏览器默认音量，由用户手势启动并保留静音控件。 */
      }
    };

    playBtn.addEventListener('click', () => {
      if (!audio.paused && !audio.ended) {
        audio.pause();
        return;
      }
      prepareVolume();
      failed = false;
      const seq = (attemptSeq += 1);
      let attempt;
      try {
        attempt = audio.play();
      } catch (_) {
        handleFailure();
        return;
      }
      if (attempt && typeof attempt.then === 'function') {
        attempt.catch((error) => {
          if (seq !== attemptSeq) return; // 已被后续点击取代
          if (error && error.name === 'AbortError') return; // play() 被 pause() 打断，不是故障
          handleFailure();
        });
      }
    });

    muteBtn.addEventListener('click', () => {
      audio.muted = !audio.muted;
      syncMuteState();
      if (audio.muted) setStatus(audio.paused ? '已静音。开始播放时不会发出声音。' : '已静音。');
      else setStatus(audio.paused ? '已取消静音。' : '已取消静音，声音恢复。');
    });

    audio.addEventListener('play', () => {
      failed = false;
      syncPlayState();
      setStatus('正在播放。');
    });
    audio.addEventListener('playing', () => {
      failed = false;
      syncPlayState();
    });
    audio.addEventListener('pause', () => {
      syncPlayState();
      if (!failed && !audio.ended) setStatus('已暂停。');
    });
    audio.addEventListener('ended', () => {
      syncPlayState();
      if (!failed) setStatus('播放结束。');
    });
    audio.addEventListener('error', handleFailure);
    audio.addEventListener('volumechange', syncMuteState);

    syncPlayState();
    syncMuteState();
  });
}

/* ------------------------------------------------------------------ */
/* 3. 章节问题                                                          */
/* ------------------------------------------------------------------ */

function initQuestions() {
  doc.querySelectorAll('[data-question-scope]').forEach((scope) => {
    if (scope.dataset.questionReady === 'true') return;
    const root = scope.querySelector('[data-question]');
    const form = scope.querySelector('[data-question-form]');
    const content = scope.querySelector('[data-question-content]');
    const feedback = scope.querySelector('[data-question-feedback]');
    const dataNode = scope.querySelector('[data-question-data]');
    const inputs = form ? Array.from(form.querySelectorAll('[data-answer-input]')) : [];
    if (!root || !form || !content || !feedback || !dataNode || !inputs.length) return;

    let data;
    try {
      data = JSON.parse(dataNode.textContent || '');
    } catch (_) {
      return; // 数据不可用时保持「正文可见、表单隐藏」，不锁住内容
    }
    const slots = data && Array.isArray(data.slots) ? data.slots : null;
    if (!slots || !slots.length || slots.length !== inputs.length) return;

    scope.dataset.questionReady = 'true';
    root.dataset.questionState = 'asking';

    const labelOf = (index) => {
      const raw = slots[index] && typeof slots[index].label === 'string' ? slots[index].label.trim() : '';
      return raw || `第 ${index + 1} 处`;
    };

    // 先同步写入，live region 当下即可读到；若与上一条完全相同（未改动就重复提交），
    // 清空后放到下一帧再写入，确保辅助技术能感知到一次新的状态变化。
    const announce = (message) => {
      const previous = feedback.textContent;
      feedback.textContent = message;
      if (previous && previous === message) {
        feedback.textContent = '';
        window.requestAnimationFrame(() => {
          feedback.textContent = message;
        });
      }
    };

    const reveal = () => {
      root.dataset.questionState = 'solved';
      // 先更新常驻的 live region，再隐藏表单（live region 不在 form 内，会保留可读状态）。
      announce('答对了，正文在下面。');
      form.hidden = true;
      content.hidden = false;
      // 输入框里的答案不再保留在当前页面里。
      inputs.forEach((input) => {
        input.value = '';
        input.removeAttribute('aria-invalid');
      });
      // 把焦点移到正文里的第一个标题；没有标题时聚焦正文区域本身（role=region, aria-label=正文）。
      const heading = content.querySelector('h1, h2, h3, h4, h5, h6');
      const target = heading || content;
      if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      try {
        target.focus();
      } catch (_) {
        /* 忽略：焦点失败不影响正文显示 */
      }
    };

    // 先绑定提交拦截，再显示表单：表单在可见期间始终不会把答案提交出去。
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (root.dataset.questionState === 'solved') return;
      const answers = inputs.map((input) => input.value);
      let evaluation = null;
      try {
        evaluation = evaluateAnswer(slots, answers);
      } catch (_) {
        evaluation = null;
      }
      const checks = slots.map(
        (slot, index) =>
          Boolean(evaluation && Array.isArray(evaluation.results) && evaluation.results[index] === true) &&
          slotMatches(answers[index], slot),
      );
      const passed = Boolean(evaluation && evaluation.ok) && checks.every(Boolean);

      inputs.forEach((input, index) => {
        if (checks[index]) input.removeAttribute('aria-invalid');
        else input.setAttribute('aria-invalid', 'true');
      });

      if (passed) {
        reveal();
        return;
      }

      // 错误：焦点留在原处（提交按钮或当前输入框），只更新提示与 aria-invalid。
      root.dataset.questionState = 'asking';
      const wrong = checks.map((ok, index) => (ok ? -1 : index)).filter((index) => index >= 0);
      let message = '答案还可以再想想，改好后再试一次。';
      if (wrong.length === 1) message = `“${labelOf(wrong[0])}”还可以再想想，改好后再试一次。`;
      else if (wrong.length === slots.length && slots.length === 2) message = '两处答案都还可以再想想，慢慢来，改好后再试一次。';
      announce(message);
    });

    inputs.forEach((input) => {
      input.addEventListener('input', () => {
        // 重试时清空上一条提示，并移除该输入自己的错误态；提交时再按结果重新标记。
        if (feedback.textContent) feedback.textContent = '';
        if (input.getAttribute('aria-invalid') === 'true') input.removeAttribute('aria-invalid');
        if (root.dataset.questionState === 'solved') root.dataset.questionState = 'asking';
      });
    });

    // 初始化：先隐藏可读正文，再显示表单（HTML 初始状态是正文可见、表单 hidden）。
    content.hidden = true;
    form.hidden = false;
  });
}

/* ------------------------------------------------------------------ */
/* 4. 章节雪效                                                          */
/* ------------------------------------------------------------------ */

function addMediaListener(query, handler) {
  if (!query) return;
  if (typeof query.addEventListener === 'function') query.addEventListener('change', handler);
  else if (typeof query.addListener === 'function') query.addListener(handler);
}

function removeMediaListener(query, handler) {
  if (!query) return;
  if (typeof query.removeEventListener === 'function') query.removeEventListener('change', handler);
  else if (typeof query.removeListener === 'function') query.removeListener(handler);
}

function initSnow() {
  if (!doc.body || doc.body.dataset.seasonEffect !== 'snow') return;
  const stopButton = doc.querySelector('[data-snow-stop]');
  if (!stopButton) return;

  let motionQuery = null;
  try {
    if (typeof window.matchMedia === 'function') motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch (_) {
    motionQuery = null;
  }
  // 减少动态效果：完全不生成雪节点，也不启动任何计时器。
  if (motionQuery && motionQuery.matches) return;

  let layer = null;
  let timer = 0;
  let active = false;

  const stopSnow = () => {
    if (!active) return;
    active = false;
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    // 移除容器即移除其中所有雪节点；动画随节点一起消失，计时器已清除。
    if (layer) {
      layer.remove();
      layer = null;
    }
    stopButton.hidden = true;
    removeMediaListener(motionQuery, onMotionChange);
  };

  function onMotionChange(event) {
    if (event && event.matches) stopSnow();
  }

  stopButton.addEventListener('click', stopSnow);
  addMediaListener(motionQuery, onMotionChange);

  active = true;
  layer = doc.createElement('div');
  layer.className = 'snow-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.dataset.snowLayer = '';

  const width = window.innerWidth || 1024;
  const count = width < 480 ? 16 : width < 900 ? 22 : 28;
  const fragment = doc.createDocumentFragment();
  for (let index = 0; index < count; index += 1) {
    const flake = doc.createElement('span');
    flake.className = 'snowflake';
    const duration = 7 + Math.random() * 4.5; // 7–11.5 秒
    const delay = -Math.random() * duration; // 负延迟：雪片一开始就在途中，不会空等
    flake.style.setProperty('--x', `${(Math.random() * 100).toFixed(2)}vw`);
    flake.style.setProperty('--size', `${(3 + Math.random() * 4.5).toFixed(1)}px`);
    flake.style.setProperty('--drift', `${(Math.random() * 14 - 7).toFixed(1)}vw`);
    flake.style.setProperty('--dur', `${duration.toFixed(2)}s`);
    flake.style.setProperty('--delay', `${delay.toFixed(2)}s`);
    flake.style.setProperty('--opacity', (0.55 + Math.random() * 0.35).toFixed(2));
    fragment.appendChild(flake);
  }
  layer.appendChild(fragment);
  doc.body.appendChild(layer);
  stopButton.hidden = false;

  // 内部计时 7.5 秒后自动结束并移除全部雪节点，确保实际不超过 8 秒；
  // 期间关闭按钮一直在页眉中可见、可聚焦。
  timer = window.setTimeout(stopSnow, SNOW_MAX_MS);
}

/* ------------------------------------------------------------------ */
/* 启动                                                                 */
/* ------------------------------------------------------------------ */

function init() {
  initNavigationFocus();
  initAudioPlayers();
  initQuestions();
  initSnow();
}

if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init, { once: true });
else init();
