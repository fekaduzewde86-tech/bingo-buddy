/* Bingo Buddy — PWA install + QR sharing helpers */
let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  const b = document.getElementById('installBtn');
  if (b) b.hidden = false;
});

window.addEventListener('appinstalled', () => {
  const b = document.getElementById('installBtn');
  if (b) b.hidden = true;
  const h = document.getElementById('installHelp');
  if (h) h.hidden = true;
});

async function installApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    return;
  }
  const h = document.getElementById('installHelp');
  if (h) {
    h.hidden = false;
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
    h.textContent = isIos
      ? 'iOS: tap Share (⬆) → "Add to Home Screen"'
      : 'Browser menu (⋮) → "Add to Home Screen" / "Install app"';
  }
}

function wireInstall() {
  const b = document.getElementById('installBtn');
  if (b) b.addEventListener('click', installApp);
  const h = document.getElementById('installHelp');
  if (h) h.hidden = true;
}

function qrImg(url, size) {
  size = size || 200;
  return 'https://api.qrserver.com/v1/create-qr-code/?size=' + size + 'x' + size + '&margin=10&data=' + encodeURIComponent(url);
}

function wireQr(id, url, size) {
  const img = document.getElementById(id);
  if (img && url) { img.src = qrImg(url, size); img.hidden = false; }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
