/* Bingo Buddy — theme switcher */
function setTheme(th) {
  document.body.dataset.theme = th;
  localStorage.setItem('bb-theme', th);
  const sel = document.getElementById('themeSel');
  if (sel) sel.value = th;
}
function initTheme() {
  const th = localStorage.getItem('bb-theme') || 'midnight';
  setTheme(th);
  const sel = document.getElementById('themeSel');
  if (sel) sel.addEventListener('change', () => setTheme(sel.value));
}
