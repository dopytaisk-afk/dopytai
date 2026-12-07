/* Isolated test ONLY. Never load Meta on the current app origin containing auth tokens.
   Enable live network testing only on a separate, verified clean origin in a later change. */
(() => {
  'use strict';
  const KEY = 'dopytai_marketing_test_v1';
  const status = document.getElementById('status');
  let choice = null;
  try { choice = localStorage.getItem(KEY); } catch (_) {}
  function render() {
    status.textContent = choice === 'accepted'
      ? 'Súhlas udelený. Testovací režim: žiadne dáta sa neposielajú do Meta.'
      : 'Marketing vypnutý. Žiadne dáta sa neposielajú do Meta.';
  }
  function save(next) {
    choice = next;
    try { localStorage.setItem(KEY, next); } catch (_) {}
    render();
  }
  document.getElementById('accept').addEventListener('click', () => save('accepted'));
  document.getElementById('reject').addEventListener('click', () => save('rejected'));
  window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) {
      choice = event.key === null ? null : event.newValue;
      render();
    }
  });
  render();
})();
