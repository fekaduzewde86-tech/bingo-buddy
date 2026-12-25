/* Bingo & Blocks Arena — PWA install + QR sharing helpers */
let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();           // we show our own Install button instead of the mini-bar
  deferredPrompt = e;           // browser is installable — button will open the real dialog
  const b = document.getElementById('installBtn');
  if (b) b.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;   // button stays visible; tapping it now shows "already installed"
});

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

/* Step-by-step instructions for browsers that don't fire beforeinstallprompt
   (Samsung Internet, Firefox, iOS Safari). Chrome uses the real prompt. */
function installSteps() {
  const ua = navigator.userAgent || '';
  const am = (localStorage.getItem('bb-lang') || 'en') === 'am';
  if (isStandalone()) return am ? [
    '✅ Bingo & Blocks Arena ዏወድሞ ተጭኗል — አሁን በተጫነው መተግበሪያ ውስጥ ነዎት!',
    'ይህን ቁልፍ እንደገና መጫን አያስፈልግም። በመነሻ ማያዎ ላይ ያለውን አዶ ብቻ ይጠቀሙ።'
  ] : [
    '✅ Bingo & Blocks Arena is already installed — you are inside the installed app!',
    'No need to install again. Just use the Bingo & Blocks Arena icon on your home screen.'
  ];
  if (/iPhone|iPad|iPod/.test(ua)) return am ? [
    '1. ከታች ያለውን Share ቁልፍ (⬆) ይንኩ።',
    '2. ዝርዝሩን ውስጥ «Add to Home Screen» ይምረጡ።',
    '3. «Add» ይንኩ — Bingo & Blocks Arena በመነሻ ማያዎ ላይ ይታያል!'
  ] : [
    '1. Tap the Share button (⬆) at the bottom.',
    '2. Scroll down and tap "Add to Home Screen".',
    '3. Tap "Add" — Bingo & Blocks Arena appears on your home screen!'
  ];
  if (/SamsungBrowser/.test(ua)) return am ? [
    '1. የ Samsung Internet ምናሌውን (⋮ / ≡) በታችኛው ቀኝ ይንኩ።',
    '2. «Add page to» → «Home screen» ይምረጡ።',
    '3. «Add» ይንኩ — Bingo & Blocks Arena በመነሻ ማያዎ ላይ ይታያል!'
  ] : [
    '1. Tap the Samsung Internet menu (⋮ / ≡) at the bottom-right.',
    '2. Tap "Add page to" → "Home screen".',
    '3. Tap "Add" — Bingo & Blocks Arena appears on your home screen!'
  ];
  if (/Firefox|FxiOS/.test(ua)) return am ? [
    '1. የምናሌውን ቁልፍ (⋮) ይንኩ።',
    '2. «Install» ወይም «Add to Home Screen» ይምረጡ።',
    '3. «Install» ይንኩ — Bingo & Blocks Arena በመነሻ ማያዎ ላይ ይታያል!'
  ] : [
    '1. Tap the menu button (⋮).',
    '2. Tap "Install" or "Add to Home Screen".',
    '3. Tap "Install" — Bingo & Blocks Arena appears on your home screen!'
  ];
  return am ? [
    '1. የብ라우ዘር ምናሌውን (⋮) በላይኛው ቀኝ ይንኩ።',
    '2. «Install app» ወይም «Add to Home Screen» ይምረጡ።',
    '3. «Install» ይንኩ — Bingo & Blocks Arena በመነሻ ማያዎ ላይ ይታያል!'
  ] : [
    '1. Tap the browser menu (⋮) at the top-right.',
    '2. Tap "Install app" or "Add to Home Screen".',
    '3. Tap "Install" — Bingo & Blocks Arena appears on your home screen!'
  ];
}

function showInstallHelp() {
  const ov = document.getElementById('installOverlay');
  if (ov) {
    const box = document.getElementById('installSteps');
    if (box) box.innerHTML = installSteps().map(t => '<p>' + t + '</p>').join('');
    ov.classList.add('show');
    return;
  }
  const h = document.getElementById('installHelp');
  if (h) { h.hidden = false; h.innerHTML = installSteps().join('<br>'); }
}

function hideInstallHelp() {
  const ov = document.getElementById('installOverlay');
  if (ov) ov.classList.remove('show');
  const h = document.getElementById('installHelp');
  if (h) h.hidden = true;
}

async function installApp() {
  if (isStandalone()) { showInstallHelp(); return; }
  if (deferredPrompt) {
    try {
      deferredPrompt.prompt();                       // real Chrome install dialog
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (choice && choice.outcome === 'accepted') return; // installed; button stays, tap shows already-installed
    } catch (err) { deferredPrompt = null; /* expired event — fall through to steps */ }
  }
  showInstallHelp();                                  // Samsung / Firefox / iOS / not-yet-installable
}

function wireInstall() {
  const b = document.getElementById('installBtn');
  if (b) {
    b.addEventListener('click', installApp);
    // button is NEVER hidden — always visible & tappable (even inside the installed app)
  }
  const h = document.getElementById('installHelp');
  if (h) h.hidden = true;
  const ov = document.getElementById('installOverlay');
  if (ov) {
    ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('show'); });
    const c = document.getElementById('installClose');
    if (c) c.addEventListener('click', () => ov.classList.remove('show'));
  }
}

function qrImg(url, size) {
  size = size || 200;
  return 'https://api.qrserver.com/v1/create-qr-code/?size=' + size + 'x' + size + '&margin=10&data=' + encodeURIComponent(url);
}

function wireQr(id, url, size) {
  const img = document.getElementById(id);
  if (!img || !url) return;
  img.src = (url.indexOf('local:') === 0) ? url.slice(6) : qrImg(url, size);
  img.hidden = false;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
