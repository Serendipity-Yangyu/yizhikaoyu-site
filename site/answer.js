(() => {
  'use strict';

  const form = document.getElementById('answerForm');
  const input = document.getElementById('answerInput');
  const field = document.getElementById('answerField');
  const feedback = document.getElementById('answerFeedback');
  const panel = document.getElementById('answerPanel');
  const response = document.getElementById('answerResponse');
  const successTitle = document.getElementById('answerSuccess');
  const stage = document.querySelector('.cover--answer');
  if (!form || !input || !field || !feedback || !panel || !response || !successTitle || !stage) return;

  // Only the two intended answers pass. Spacing, punctuation and full-width input are forgiving.
  const ACCEPTED = new Set(['自己', '我自己']);
  const normalize = (value) => value
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '');

  function clearFeedback() {
    feedback.textContent = '';
    feedback.dataset.state = '';
    field.classList.remove('is-wrong');
    input.setAttribute('aria-invalid', 'false');
  }

  function showFeedback(message, state) {
    feedback.textContent = message;
    feedback.dataset.state = state;
    const wrong = state === 'error';
    field.classList.toggle('is-wrong', wrong);
    input.setAttribute('aria-invalid', String(wrong));
    if (wrong) {
      // Restart the small nudge even when the same wrong answer is tried again.
      field.classList.remove('is-wrong');
      void field.offsetWidth;
      field.classList.add('is-wrong');
    }
  }

  input.addEventListener('input', clearFeedback);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = input.value;
    if (!raw.trim()) {
      showFeedback('先写下你的答案。', 'hint');
      input.focus();
      return;
    }

    if (ACCEPTED.has(normalize(raw))) {
      clearFeedback();
      panel.hidden = true;
      response.hidden = false;
      stage.classList.add('is-unlocked');
      successTitle.focus();
      return;
    }

    // Wrong answers stay here: no next-page link, no revealed content, no navigation.
    showFeedback('不对，再想一想。', 'error');
    input.focus();
    input.select();
  });
})();
