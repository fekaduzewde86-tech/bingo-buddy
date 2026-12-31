/* Bingo Buddy — shared account + wallet helpers (all games) */
function bbToken() { return localStorage.getItem('bb-token') || ''; }
function bbUser() { try { return JSON.parse(localStorage.getItem('bb-user') || 'null'); } catch (e) { return null; } }
function bbSaveUser(token, user) {
  if (token) localStorage.setItem('bb-token', token);
  if (user) localStorage.setItem('bb-user', JSON.stringify(user));
}
function bbLogout() {
  localStorage.removeItem('bb-token');
  localStorage.removeItem('bb-user');
  location.href = 'index.html';
}
async function bbMe() {
  const token = bbToken();
  if (!token) return null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('/api/me?token=' + encodeURIComponent(token));
      if (r.status === 401) {
        localStorage.removeItem('bb-token');
        localStorage.removeItem('bb-user');
        return null;
      }
      if (r.ok) {
        const d = await r.json();
        bbSaveUser(null, d.user);
        return d;
      }
    } catch (e) {}
    if (i < 2) await new Promise(res => setTimeout(res, 2000));
  }
  return null;
}
function bbEsc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function renderAccountBar(el) {
  if (!el) return;
  const hasT = window.t || function (k) { return k; };
  const u = bbUser();
  if (bbToken() && u) {
    el.innerHTML =
      '<span style="font-weight:800;">👤 ' + bbEsc(u.name) + '</span>' +
      '<span class="mini-btn" style="cursor:default;font-variant-numeric:tabular-nums;">💰 ' + (u.balance || 0) + ' Birr</span>' +
      '<a class="mini-btn" href="wallet.html" style="text-decoration:none;">' + hasT('walletWord') + '</a>' +
      '<button class="mini-btn" id="bbLogoutBtn" type="button">' + hasT('logout') + '</button>';
    const b = document.getElementById('bbLogoutBtn');
    if (b) b.addEventListener('click', bbLogout);
  } else {
    el.innerHTML =
      '<span style="font-weight:800;">👤</span>' +
      '<a class="mini-btn" href="account.html" style="text-decoration:none;">' + hasT('signup') + '</a>' +
      '<a class="mini-btn" href="account.html?mode=login" style="text-decoration:none;">' + hasT('login') + '</a>';
  }
}
async function refreshAccountBar(el) {
  renderAccountBar(el);
  const me = await bbMe();
  if (me) renderAccountBar(el);
}

function bbWalletPay(btnId, getIds, done) {
  const b = document.getElementById(btnId);
  if (!b) return;
  if (!bbToken()) { b.hidden = true; return; }
  b.hidden = false;
  b.addEventListener('click', async () => {
    const ids = getIds();
    try {
      const r = await fetch('/api/wallet-pay', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: bbToken(), code: ids.code, playerId: ids.playerId })
      });
      const d = await r.json();
      if (r.ok && d.ok) {
        const u = bbUser();
        if (u && typeof d.balance === 'number') { u.balance = d.balance; bbSaveUser(null, u); }
        if (done) done();
      } else if (d.error === 'insufficient-funds') {
        alert(window.t ? t('insufficientFunds') : 'Not enough balance — deposit first.');
      } else {
        alert(window.t ? t('errGeneric') : 'Something went wrong.');
      }
    } catch (e) { alert(window.t ? t('errGeneric') : 'Something went wrong.'); }
  });
}

let __bbTessPromise = null;
function bbLoadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  if (!__bbTessPromise) {
    __bbTessPromise = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      sc.onload = res; sc.onerror = rej;
      document.head.appendChild(sc);
    });
  }
  return __bbTessPromise;
}
function bbParseReceiptText(t) {
  t = String(t || '');
  const lines = t.split(/\r?\n/);
  const cleanLines = lines.filter(ln => !/(?:balance|avail(?:able)?|fee|charge|vat|tax|commission|ቀሪ|ክፍያ)/i.test(ln) && !/\d{4}[/\-]\d{1,2}[/\-]\d{1,2}/.test(ln) && !/\d{1,2}:\d{2}:\d{2}/.test(ln)).join('\n');
  function findAmount(str) {
    const m = str.match(/-[ \t]*([0-9][0-9,]*(?:.\[0-9]{1,2})?)[ \t]*\?[ \t]*(?:ETB|birr|br\.?)/i)
           || str.match(/(?:ETB|birr|br\.)[ \t]*[:\-]?[ \t]*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i)
           || str.match(/[\-+]?[ \t]*([0-9][0-9,]*(?:.\[0-9]{1,2})?)[ \t]*\?(?:ETB|birr|br\.?)\)?/i);
    if (m) {
      const v = Math.floor(parseFloat(m[1].replace(/,/g, '')));
      if (v >= 5 && v <= 500000) return v;
    }
    return null;
  }
  let amount = findAmount(cleanLines) || findAmount(t);
  if (!amount) {
    const nums = (cleanLines || t).match(/[0-9][0-9,]*(?:\.[0-9]{1,2})?/g) || [];
    for (const n of nums) {
      const d = n.replace(/[^0-9]/g, '');
      const v = parseFloat(n.replace(/,/g, ''));
      if (v >= 5 && v <= 500000 && d.length <= 6) { amount = Math.floor(v); break; }
    }
  }
  let ref = null;
  const rm = t.match(/(?:ref(?:erence)?|trans(?:action)?[ \t]*(?:no\.?|number|id|code)|txn[ \t]*(?:id|no\.?)|receipt[ \t]*(?:no\.?|number)|invoice[ \t]*(?:no\.?|number)|የግብይት[ \t]*ቁጥር|ግብይት[ \t]*ቁጥር)[ \t]*(?:is|:|#)?[ \t]*([A-Za-z0-9][A-Za-z0-9\-]{5,24})/i);
  if (rm) {
    const cand = rm[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cand.length >= 6 && !/^(?:09\d{8}|251\d{9}|1000\d{9})$/.test(cand) && /\d/.test(cand)) ref = cand;
  }
  if (!ref) {
    const toks = t.toUpperCase().match(/\b[A-Z0-9][A-Z0-9\-]{6,24}\b/g) || [];
    for (const tok of toks) {
      const clean = tok.replace(/[^A-Z0-9]/g, '');
      if (clean.length < 7) continue;
      if (/^\d+$/.test(clean)) continue;
      if (!/[A-Z]/.test(clean) || !/\d/.test(clean)) continue;
      if (/^(?:ETB|BIRR|BR|202\d)/.test(clean) && clean.length < 9) continue;
      ref = clean;
      break;
    }
  }
  return { amount, ref };
}
async function bbOcrFile(file) {
  await bbLoadTesseract();
  const r = await window.Tesseract.recognize(file, 'eng');
  return (r && r.data && r.data.text) || '';
}
function bbFileToDataURL(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const sc = Math.min(1, 800 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * sc));
      cv.height = Math.max(1, Math.round(img.height * sc));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      res(cv.toDataURL('image/jpeg', 0.65));
    };
    img.onerror = rej;
    img.src = url;
  });
}
function bbImagePhash(dataUrl) {
  return new Promise(function (resolve) {
    try {
      const img = new Image();
      img.onload = function () {
        try {
          const c = document.createElement('canvas'); c.width = 16; c.height = 16;
          const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 16, 16);
          const px = ctx.getImageData(0, 0, 16, 16).data; const lum = [];
          let sum = 0;
          for (let i = 0; i < 256; i++) { const v = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]; lum.push(v); sum += v; }
          const avg = sum / 256; let hex = '';
          for (let i = 0; i < 256; i += 4) { let nib = 0; for (let j = 0; j < 4; j++) nib = (nib << 1) | (lum[i + j] >= avg ? 1 : 0); hex += nib.toString(16); }
          resolve(hex);
        } catch (e) { resolve(''); }
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    } catch (e) { resolve(''); }
  });
}
function bbBindReceipt(inputId, opts) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.addEventListener('change', async () => {
    const file = inp.files && inp.files[0];
    if (!file) return;
    const msg = opts.msgEl ? document.getElementById(opts.msgEl) : null;
    try {
      const dataUrl = await bbFileToDataURL(file);
      if (opts.imgKey) window[opts.imgKey] = dataUrl;
      if (opts.phashKey) window[opts.phashKey] = await bbImagePhash(dataUrl);
      if (opts.previewEl) {
        const pe = document.getElementById(opts.previewEl);
        if (pe) { pe.src = dataUrl; pe.hidden = false; }
      }
      if (msg) msg.textContent = '📖 ስክሪንሾቱን እያነበበ ነው...';
      const text = await bbOcrFile(file);
      const parsed = bbParseReceiptText(text);
      if (opts.amountEl && parsed.amount) document.getElementById(opts.amountEl).value = parsed.amount;
      if (opts.refEl && parsed.ref) document.getElementById(opts.refEl).value = parsed.ref;
      if (opts.ocrKey) window[opts.ocrKey] = text.slice(0, 3000);
      if (opts.textEl) { const te = document.getElementById(opts.textEl); if (te) { te.textContent = text.slice(0, 600); te.hidden = false; } }
      if (msg) msg.textContent = (parsed.amount || parsed.ref) ? '✅ ስክሪንሾቱ ተነቧል — መጠኑንና ኮዱን አረጋግጠው Deposit ይንኩ።' : '⚠️ ቁጥሩን ማንበብ አልተቻለም — እባክዎ መጠኑንና ኮዱን በእጅ ይጻፉ።';
    } catch (e) {
      if (msg) msg.textContent = '⚠️ ስክሪንሾቱን ማንበብ አልተቻለም — መጠኑንና ኮዱን በእጅ ይጻፉ።';
    }
  });
}

function bbParsePayNumbers(text) {
  return String(text || '').replace(/[^0-9 ]/g, ' ').split(/\s+/).filter(x => /^\d{9,}$/.test(x));
}
async function bbCopyText(str) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(str); return true; } } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, str.length);
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch (e) { return false; }
}
function bbWirePaymentCopy() {
  const src = document.getElementById('payNums');
  if (!src || src.dataset.copyWired) return;
  src.dataset.copyWired = '1';
  const hasT = window.t || function (k) { return k; };
  let row = document.getElementById('payCopyRow');
  if (!row) {
    row = document.createElement('div');
    row.className = 'pay-copy-row';
  } else {
    row.className = (row.className + ' pay-copy-row').trim();
  }
  [['telebirr', 0, 'copyTelebirrWord', '📋 Copy Telebirr'], ['cbe', 1, 'copyCbeWord', '📋 Copy CBE']].forEach(function (pair) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'mini-btn';
    let label = hasT(pair[2]); if (!label || label === pair[2]) label = pair[3];
    btn.textContent = label;
    btn.addEventListener('click', async () => {
      const nums = bbParsePayNumbers(src.textContent);
      const num = nums[pair[1]];
      if (!num) { btn.textContent = '…'; return; }
      if (await bbCopyText(num)) {
        let done = hasT('copiedWord'); if (!done || done === 'copiedWord') done = '✓ Copied';
        btn.textContent = done;
        setTimeout(() => { btn.textContent = label; }, 1800);
      } else {
        btn.textContent = num;
        setTimeout(() => { btn.textContent = label; }, 4000);
      }
    });
    row.appendChild(btn);
  });
  if (!document.getElementById('payCopyRow')) src.parentNode.insertBefore(row, src.nextSibling);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bbWirePaymentCopy);
  else bbWirePaymentCopy();
}

/* ---- solo stake betting: min 2 Birr (v61) ---- */
function bbSoloStakeValue() {
  const inp = document.getElementById('soloStakeAmount');
  let v = Math.floor(+(inp ? inp.value : 0) || 0);
  if (!v || v < 2) v = 2;
  if (inp) inp.value = v;
  return v;
}
function bbSyncSoloBalance(balance) {
  if (typeof balance !== 'number' || !isFinite(balance)) return;
  const u = bbUser(); if (u) { u.balance = balance; bbSaveUser(null, u); }
  ['balPill', 'balTag', 'balBtn', 'balLink'].forEach(function (id) {
    const el = document.getElementById(id); if (!el) return;
    el.textContent = (String(el.textContent || '').indexOf('\u{1F4B0}') >= 0 ? '\u{1F4B0} ' : '') + Math.floor(balance).toLocaleString('en-US') + ' ETB';
  });
}
async function bbSoloStake(code) {
  const amount = bbSoloStakeValue();
  if (!bbToken()) return { ok: false, error: 'login', amount: amount };
  try {
    const r = await fetch('/api/wallet-pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: bbToken(), code: code, amount: amount }) });
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) { bbSyncSoloBalance(d.balance); return { ok: true, amount: amount, balance: d.balance }; }
    return { ok: false, error: d.error || 'error', amount: amount };
  } catch (e) { return { ok: false, error: 'network', amount: amount }; }
}
async function bbSoloWin(code, prize) {
  prize = Math.floor(+prize || 0);
  if (prize <= 0 || !bbToken()) return { ok: false };
  try {
    const r = await fetch('/api/wallet-pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: bbToken(), code: code, amount: -prize }) });
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) { bbSyncSoloBalance(d.balance); return { ok: true, balance: d.balance }; }
    return { ok: false, error: d.error || 'error' };
  } catch (e) { return { ok: false, error: 'network' }; }
}
function bbHideGate() {
  const h = document.getElementById('soloStakeBar');
  if (h) h.style.display = 'none';
  window.__bbGatePassed = true;
}
function bbShowGate() {
  const h = document.getElementById('soloStakeBar');
  if (h) h.style.display = '';
  window.__bbGatePassed = false;
  const m = document.getElementById('soloStakeMsg');
  if (m) m.textContent = '';
}
function bbRenderSoloStakeBar() {
  const host = document.getElementById('soloStakeBar');
  if (!host || host.dataset.done) return;
  host.dataset.done = '1';
  host.innerHTML =
    '<div class="solo-stake-bar solo-gate"><span class="hint">🎮 Play how?</span>' +
    '<button type="button" class="mini-btn" id="soloDemoBtn" style="background:#1db954;color:#fff;border:none;">▶ Demo (Free)</button>' +
    '<span>💎 Amount (ETB):</span>' +
    '<input id="soloStakeAmount" type="number" min="2" step="1" value="2" placeholder="Any amount" aria-label="Stake ETB">' +
    '<button type="button" class="mini-btn" id="soloStakePlay">💰 Start Betting</button>' +
    '<span id="soloStakeMsg" class="hint"></span></div>';
  const inp = document.getElementById('soloStakeAmount');
  if (inp) inp.addEventListener('change', function () { bbSoloStakeValue(); });
  const play = document.getElementById('soloStakePlay');
  if (play) play.addEventListener('click', function () { if (window.__bbSoloStart) window.__bbSoloStart(); });
  const demo = document.getElementById('soloDemoBtn');
  if (demo) demo.addEventListener('click', function () {
    if (window.__bbSoloStartDemo) window.__bbSoloStartDemo();
    else if (window.__bbSoloStart) window.__bbSoloStart();
  });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bbRenderSoloStakeBar);
  else bbRenderSoloStakeBar();
}
