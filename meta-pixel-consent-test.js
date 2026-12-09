/* Preview-only sandbox experiment. No customer fields or authentication in this test. */
(() => {
  'use strict';
  const KEY = 'dopytai_marketing_live_test_v2';
  const status = document.getElementById('status');
  const expectedHost = 'deploy-preview-17--sparkly-choux-e2b050.netlify.app';
  const allowed = location.protocol === 'https:' && location.hostname === expectedHost;
  let choice = null, frame = null;
  try { choice = localStorage.getItem(KEY); } catch (_) {}
  function render() {
    const active = allowed && choice === 'accepted';
    if (!active && frame) { frame.remove(); frame = null; }
    if (active && !frame) {
      frame = document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.referrerPolicy = 'no-referrer';
      frame.title = 'Izolovaný test merania';
      frame.hidden = true;
      frame.src = '/meta-pixel-isolated-test.html';
      document.body.appendChild(frame);
    }
    status.textContent = !allowed ? 'Mimo testovacieho nasadenia je meranie zablokované.'
      : active ? 'Súhlas udelený. Test PageView spustený; doručenie overíme v Meta.'
      : 'Marketing vypnutý. Pixel sa nenačítava.';
  }
  function save(next) {
    choice = next;
    try { localStorage.setItem(KEY,next); } catch (_) {}
    render();
  }
  document.getElementById('accept').addEventListener('click', () => save('accepted'));
  document.getElementById('reject').addEventListener('click', () => save('rejected'));
  window.addEventListener('storage', e => {
    if (e.key === KEY || e.key === null) { choice = e.key === null ? null : e.newValue; render(); }
  });
  render();
})();
