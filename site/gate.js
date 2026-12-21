(() => {
  'use strict';

  // A small client-side ritual gate, not server-side security. It stops casual direct links
  // to the timeline or story from skipping the answer moment in the normal local preview.
  const passed = new URLSearchParams(window.location.search).get('passed') === '1';
  if (!passed) {
    window.location.replace('answer.html');
    return;
  }
  document.documentElement.classList.remove('is-gated');
})();
