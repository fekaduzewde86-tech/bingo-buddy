/* ሰባ ደረጃ ጌም ዞን service worker — caches the app shell so it installs and loads fast */
const CACHE = 'bingo-buddy-v56';
const ASSETS = [
  '/', '/index.html', '/solo.html', '/host.html', '/join.html', '/play.html',
  '/style.css', '/app.js', '/i18n.js', '/theme.js',
  '/manifest.webmanifest', '/qr-join.png', '/block.html', '/block-solo.html', '/block-host.html', '/block-join.html', '/block-play.html', '/block-game.js', '/snake-game.js', '/snake-solo.html', '/snake-host.html', '/snake-join.html', '/snake-play.html', '/checkers-game.js', '/checkers-solo.html', '/checkers-host.html', '/checkers-join.html', '/checkers-play.html', '/pool-game.js', '/pool-solo.html', '/pool-host.html', '/pool-join.html', '/pool-play.html', '/billiards-game.js', '/billiards-solo.html', '/keno-game.js', '/keno-solo.html', '/keno-host.html', '/keno-join.html', '/keno-play.html', '/aviator-game.js', '/aviator-solo.html', '/aviator-host.html', '/aviator-join.html', '/aviator-play.html', '/billiards-host.html', '/billiards-join.html', '/billiards-play.html', '/account.html', '/wallet.html', '/wallet-admin.html', '/wallet-ui.js', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // never intercept API calls or non-GET — payments and rooms must be live
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  // pages: network-first so design updates appear immediately (cache only as offline fallback)
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).then(res => {
        if (res && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => caches.match(e.request).then(hit => hit || caches.match('/index.html')))
    );
    return;
  }
  // code files: network-first (revalidate) so JS/CSS updates reach phones immediately, cache only as offline fallback
  if (u.pathname.endsWith('.js') || u.pathname.endsWith('.css')) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then(res => {
        if (res && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match('/index.html')))
  );
});
