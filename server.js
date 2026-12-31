// ሰባ ደረጃ ጌም ዞን — business edition server
// Pure Node.js, no dependencies. Serves static pages + room API.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const PUBLIC = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname;
const SERVE_DENY = ['server.js', 'test-flow.js', 'package.json', 'render.yaml', 'Procfile', 'README.md', 'bingo-buddy.zip', 'cloudflared', 'wallet-data.json'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

let Pool = null;
try { Pool = require('./pool-game.js'); } catch (e) { try { Pool = require('./public/pool-game.js'); } catch (e2) { Pool = null; } }
let Billiards = null;
try { Billiards = require('./billiards-game.js'); } catch (e) { try { Billiards = require('./public/billiards-game.js'); } catch (e2) { Billiards = null; } }

const rooms = new Map();
const PAYMENT = { telebirr: '0956202120', cbe: '1000187206158' };

/* ---------- accounts + shared wallet (all games) ---------- */
const ADMIN_KEY = process.env.WALLET_ADMIN_KEY || 'bingo-admin-2026';
const DATA_FILE = process.env.WALLET_DATA_FILE || path.join(__dirname, 'wallet-data.json');
const STORE_URL_RAW = process.env.WALLET_STORE_URL || '';
const STORE_URL = (STORE_URL_RAW && typeof fetch === 'function') ? STORE_URL_RAW : '';
const STORE_KEY = process.env.WALLET_STORE_KEY || '';
const GIST_ID = process.env.WALLET_GIST_ID || '';
const GIST_TOKEN = process.env.WALLET_GIST_TOKEN || '';
const GIST_API = process.env.WALLET_GIST_API || 'https://api.github.com';
const USE_GIST = !!(GIST_ID && GIST_TOKEN && typeof fetch === 'function');
let gistFileName = 'wallet.json';
function gistHeaders(withBody) {
  const h = { 'Authorization': 'Bearer ' + GIST_TOKEN, 'Accept': 'application/vnd.github+json', 'User-Agent': 'seba-dereja-game-zone' };
  if (withBody) h['Content-Type'] = 'application/json';
  return h;
}
if (STORE_URL_RAW && !STORE_URL) console.log('WALLET_STORE_URL set but fetch unavailable - using local file');
let usersByPhone = new Map(); let deposits = []; let withdrawals = [];
const usedRefs = new Set();
function walletSnapshot() { return { users: [...usersByPhone.values()], deposits, withdrawals }; }
function applyWalletData(d) {
  if (!d || typeof d !== 'object') return;
  usersByPhone = new Map((d.users || []).map(u => [u.phone, u]));
  deposits = d.deposits || [];
  withdrawals = d.withdrawals || [];
  usedRefs.clear();
  deposits.filter(x => x.ref).forEach(x => usedRefs.add(x.ref));
}
let remoteSaveTimer = null, remoteSaving = false, remoteDirty = false;
async function flushRemoteSave() {
  if (remoteSaving || !remoteDirty) return;
  remoteSaving = true; remoteDirty = false;
  try {
    let r;
    if (USE_GIST) {
      const body = { files: {} };
      body.files[gistFileName] = { content: JSON.stringify(walletSnapshot()) };
      r = await fetch(GIST_API + '/gists/' + GIST_ID, { method: 'PATCH', headers: gistHeaders(true), body: JSON.stringify(body) });
      if (!r.ok) { remoteDirty = true; console.log('gist PATCH failed:', r.status); }
    } else {
      const headers = { 'Content-Type': 'application/json' };
      if (STORE_KEY) { headers['X-Access-Key'] = STORE_KEY; headers['Authorization'] = 'Bearer ' + STORE_KEY; }
      r = await fetch(STORE_URL, { method: 'PUT', headers, body: JSON.stringify(walletSnapshot()) });
      if (!r.ok) { remoteDirty = true; console.log('wallet store PUT failed:', r.status); }
    }
  } catch (e) { remoteDirty = true; console.log('wallet store PUT error:', e.message); }
  remoteSaving = false;
  if (remoteDirty) scheduleRemoteSave();
}
function scheduleRemoteSave() {
  if (!STORE_URL && !USE_GIST) return;
  remoteDirty = true;
  if (remoteSaving) return;
  clearTimeout(remoteSaveTimer);
  remoteSaveTimer = setTimeout(flushRemoteSave, 700);
}
function saveData() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(walletSnapshot())); } catch (e) {}
  scheduleRemoteSave();
}
function loadData() { try { applyWalletData(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) {} }
async function loadRemoteData() {
  if (USE_GIST) {
    try {
      const r = await fetch(GIST_API + '/gists/' + GIST_ID, { headers: gistHeaders(false) });
      if (!r.ok) { console.log('gist GET failed:', r.status, '- falling back to local file'); return; }
      const j = await r.json().catch(() => null);
      const files = (j && j.files) || {};
      const names = Object.keys(files);
      if (!names.length) { console.log('gist empty - saving initial snapshot'); scheduleRemoteSave(); return; }
      gistFileName = names[0];
      const f = files[gistFileName];
      let content = f.content || '';
      if (f.truncated && f.raw_url) { const rr = await fetch(f.raw_url, { headers: gistHeaders(false) }); if (rr.ok) content = await rr.text(); }
      const rec = JSON.parse(content || '{}');
      if (rec && (Array.isArray(rec.users) || Array.isArray(rec.deposits))) {
        applyWalletData(rec);
        console.log('wallet loaded from GitHub gist, users:', usersByPhone.size, 'deposits:', deposits.length);
      } else {
        console.log('gist wallet file empty/new - saving initial snapshot');
        scheduleRemoteSave();
      }
    } catch (e) { console.log('gist GET error:', e.message, '- falling back to local file'); }
    return;
  }
  try {
    const headers = {};
    if (STORE_KEY) { headers['X-Access-Key'] = STORE_KEY; headers['Authorization'] = 'Bearer ' + STORE_KEY; }
    const r = await fetch(STORE_URL, { headers });
    if (!r.ok) { console.log('wallet store GET failed:', r.status, '- falling back to local file'); return; }
    const j = await r.json().catch(() => null);
    const rec = (j && typeof j === 'object' && j.record && typeof j.record === 'object') ? j.record : j;
    if (rec && (Array.isArray(rec.users) || Array.isArray(rec.deposits))) {
      applyWalletData(rec);
      console.log('wallet loaded from external store, users:', usersByPhone.size, 'deposits:', deposits.length);
    } else {
      console.log('wallet store empty/new - starting fresh, saving initial snapshot');
      scheduleRemoteSave();
    }
  } catch (e) { console.log('wallet store GET error:', e.message, '- falling back to local file'); }
}
try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch (e) {}
loadData();
function normalizeRef(r) { return String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32); }
function normalizePhone(raw) {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.startsWith('251') && d.length === 12) d = '0' + d.slice(3);
  else if (d.length === 9) d = '0' + d;
  return d;
}
function findUserByPhone(raw) {
  const norm = normalizePhone(raw);
  const cands = [norm, String(raw || '').replace(/\s+/g, '')];
  const local9 = norm.startsWith('0') ? norm.slice(1) : norm;
  if (/^\d{9}$/.test(local9)) cands.push('251' + local9, '+251' + local9, local9);
  for (const c of cands) { const u = usersByPhone.get(c); if (u) return u; }
  return null;
}
function parsePaymentText(text) {
  const t = String(text || '');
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
      const digits = n.replace(/[^0-9]/g, '');
      const v = parseFloat(n.replace(/,/g, ''));
      if (v >= 5 && v <= 500000 && digits.length <= 6) { amount = Math.floor(v); break; }
    }
  }
  let ref = null;
  const rm = t.match(/(?:ref(?:erence)?|trans(?:action)?[ \t]*(?:no\.?|number|id|code)|txn[ \t]*(?:id|no\.?)|receipt[ \t]*(?:no\.?|number)|invoice[ \t]*(?:no\.?|number)|የግብይት[ \t]*ቁጥር|ግብይት[ \t]*ቁጥር)[ \t]*(?:is|:|#)?[ \t]*([A-Za-z0-9][A-Za-z0-9\-]{5,24})/i);
  if (rm) {
    const cand = normalizeRef(rm[1]);
    if (cand.length >= 6 && !/^(?:09\d{8}|251\d{9}|1000\d{9})$/.test(cand) && /\d/.test(cand)) ref = cand;
  }
  if (!ref) {
    const toks = t.toUpperCase().match(/\b[A-Z0-9][A-Z0-9\-]{6,24}\b/g) || [];
    for (const tok of toks) {
      const clean = normalizeRef(tok);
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
function creditDeposit(dep, via, ref) {
  if (!dep || dep.status !== 'pending') return false;
  const isFirstDeposit = !deposits.some(d => d.id !== dep.id && d.userId === dep.userId && d.status === 'credited');
  dep.status = 'credited'; dep.via = via || 'manual';
  if (ref) dep.ref = ref;
  if (dep.ref) usedRefs.add(dep.ref);
  const u = [...usersByPhone.values()].find(x => x.id === dep.userId);
  if (u) {
    u.balance = (u.balance || 0) + dep.amount;
    addLedger(u, 'deposit', dep.amount, 'Deposit ' + dep.id + ((via === 'sms-auto' || via === 'ocr-auto') ? ' (auto)' : ''));
    if (isFirstDeposit && dep.amount > 0) {
      const bonus = Math.floor(dep.amount * 0.5); // 50% first-deposit bonus (no cap)
      dep.bonus = bonus; dep.firstDeposit = true;
      u.balance += bonus;
      addLedger(u, 'deposit-bonus', bonus, 'First-deposit bonus 50%');
      u.wageringRequired = (u.wageringRequired || 0) + (dep.amount + bonus) * 2;
    }
  }
  saveData();
  return true;
}
function withdrawStatus(u) {
  const ledger = (u && u.ledger) || [];
  const played = ledger.filter(l => l.type === 'entry' || l.type === 'game-stake').reduce((s, l) => s + Math.abs(l.amount || 0), 0);
  let req = u ? (u.wageringRequired || 0) : 0;
  if (!req && u) {
    const totalBonus = ledger.filter(l => l.type === 'deposit-bonus').reduce((s, l) => s + (l.amount || 0), 0);
    if (totalBonus > 0) req = totalBonus * 6; // 50% bonus: wagering = (amount+bonus)*2 = bonus*6
  }
  const remainingPlay = Math.max(0, req - played);
  return { played, required: req, remainingPlay };
}
function refTaken(room, ref, exceptPlayer) {
  if (!ref) return false;
  if (usedRefs.has(ref)) return true;
  if (deposits.some(d => d.ref === ref)) return true;
  if (room) return room.players.some(x => x !== exceptPlayer && (x.claimedRef === ref || x.tipRef === ref));
  return false;
}
function hashPin(pin, salt) { return crypto.scryptSync(String(pin), salt, 32).toString('hex'); }
function publicUser(u) { return { id: u.id, name: u.name, phone: u.phone, balance: u.balance || 0 }; }
function userByToken(t) { if (!t) return null; for (const u of usersByPhone.values()) if (u.token === t) return u; return null; }
function addLedger(u, type, amount, note) { u.ledger = u.ledger || []; u.ledger.push({ type, amount, note: note || '', at: Date.now() }); }
function prizePoolOf(room) {
  const money = room.players.reduce((s2, p) => s2 + (p.paid ? room.entryFee : 0) + (p.tipPaid ? room.tipAmount : 0), 0);
  return Math.round(money * room.prizeShare / 100);
}
function creditPrize(room) {
  if (!room.winner || room.paidOut) return;
  room.paidOut = true;
  const w = room.players.find(x => x.id === room.winner.playerId);
  if (w && w.userId) {
    const u = [...usersByPhone.values()].find(x => x.id === w.userId);
    const amt = prizePoolOf(room);
    if (u && amt > 0) { u.balance = (u.balance || 0) + amt; addLedger(u, 'prize', amt, 'Room ' + room.code); }
  }
  saveData();
}

/* ---------- helpers ---------- */
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function key() { return crypto.randomBytes(9).toString('hex'); }

function buildCard() {
  const c = new Array(25).fill(0);
  for (let col = 0; col < 5; col++) {
    const lo = col * 15 + 1;
    const nums = shuffle(Array.from({ length: 15 }, (_, i) => lo + i)).slice(0, 5);
    for (let r = 0; r < 5; r++) c[col * 5 + r] = nums[r];
  }
  return c;
}

function genCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function createRoom({ pattern = 'line', entryFee = 20, prizeShare = 0, tipEnabled = true, tipAmount = 2, name = '', hostName = '', waitSec = 60, game = 'bingo', mode = 'falling', target = 0, duelMode = 'pvp' } = {}) {
  let code;
  do { code = genCode(); } while (rooms.has(code));
  const room = {
    code, hostKey: key(), pattern, payment: PAYMENT,
    game: (game === 'block' || game === 'snake' || game === 'checkers' || game === 'pool' || game === 'billiards' || game === 'keno' || game === 'aviator') ? game : 'bingo',
    mode: game === 'snake' ? 'snake' : game === 'checkers' ? 'checkers' : game === 'pool' ? 'pool' : game === 'billiards' ? 'billiards' : game === 'keno' ? (mode === 'keno80' ? 'keno80' : 'keno40') : game === 'aviator' ? 'aviator' : (mode === 'classic' ? 'classic' : 'falling'),
    target: (game === 'checkers' || game === 'pool' || game === 'keno' || game === 'aviator') ? 0 : game === 'billiards' ? Math.max(1, Math.min(500, +target || 5)) : Math.min(50000, Math.max(10, +target || (game === 'snake' ? 25 : (game === 'block' ? 50 : 10000)))),
    duel: null, duelMode: duelMode === 'solo' ? 'solo' : 'pvp',
    playStartedAt: 0,
    name: String(name).trim().slice(0, 40),
    hostName: String(hostName).trim().slice(0, 20),
    waitSec: Math.max(0, +waitSec || 0),
    startsAt: Date.now() + Math.max(0, +waitSec || 0) * 1000,
    entryFee: Math.max(0, +entryFee || 0),
    prizeShare: Math.min(100, Math.max(10, +prizeShare || ((game === 'block' || game === 'snake') ? 50 : 80))),
    tipEnabled: tipEnabled !== false,
    tipAmount: Math.max(0, +tipAmount || 0),
    players: [], deck: shuffle(Array.from({ length: 75 }, (_, i) => i + 1)),
    called: [], status: 'lobby', winner: null, paidOut: false, createdAt: Date.now()
  };
  if ((room.game === 'checkers' || room.game === 'pool' || room.game === 'billiards') && room.duelMode === 'solo') room.prizeShare = 50;
  rooms.set(code, room);
  return room;
}

function poolDuelPublic(room) {
  if (!room.duel) return null;
  const d = JSON.parse(JSON.stringify(room.duel));
  if (d.lastShot) delete d.lastShot.frames;
  return d;
}
function publicRoom(room, playerId) {
  if (room.game === 'aviator') updateAviator(room);
  const base = {
    code: room.code, name: room.name, hostName: room.hostName,
    pattern: room.pattern, game: room.game || 'bingo', mode: room.mode || 'falling', target: room.target || 0,
    entryFee: room.entryFee, prizeShare: room.prizeShare,
    status: room.status, called: room.called,
    current: room.called.length ? room.called[room.called.length - 1] : null,
    players: room.players.map(p => ({
      id: p.id, name: p.name,
      paid: !!p.paid, claimed: !!p.claimed, score: p.score || 0, lines: p.lines || 0, finished: !!p.finished, walletPaid: !!p.walletPaid, claimedRef: p.claimedRef || '', tipRef: p.tipRef || '', hasImg: !!p.claimImg,
      tipPaid: !!p.tipPaid, tipClaimed: !!p.tipClaimed
    })),
    winner: room.winner, duel: poolDuelPublic(room), duelMode: room.duelMode || 'pvp',
    keno: room.game === 'keno' ? { type: room.mode, drawn: room.status === 'lobby' ? [] : (room.drawnNumbers || []), results: room.kenoResults || null, picksCount: room.players.filter(x => Array.isArray(x.picks)).length } : null,
    aviator: room.game === 'aviator' ? { mult: room.flight ? +aviMultAt(room).toFixed(2) : 0, crashed: room.status === 'finished', finalMult: room.status === 'finished' && room.flight ? room.flight.crashPoint : null, startAt: room.flight ? room.flight.startAt : 0, budgetLeft: room.aviBudget || 0, hostTake: room.aviHostTake || 0, cashouts: (room.aviResults || []) } : null,
    tipEnabled: room.tipEnabled, tipAmount: room.tipAmount,
    startsAt: room.startsAt, waitSec: room.waitSec,
    payment: PAYMENT
  };
  base.prizePool = prizePoolOf(room);
  if (playerId) {
    const p = room.players.find(x => x.id === playerId);
    if (p) base.you = {
      id: p.id, name: p.name, cards: p.cards,
      paid: !!p.paid, claimed: !!p.claimed, score: p.score || 0, lines: p.lines || 0, finished: !!p.finished, walletPaid: !!p.walletPaid, claimedRef: p.claimedRef || '', tipRef: p.tipRef || '', hasImg: !!p.claimImg,
      tipPaid: !!p.tipPaid, tipClaimed: !!p.tipClaimed, picks: p.picks || null, cashedOut: p.cashedOut || null
    };
  }
  return base;
}

/* ---------- win detection (server-authoritative) ---------- */
function checkPattern(marked, pat) {
  const has = id => marked.has(id);
  const lines = [];
  for (let r = 0; r < 5; r++) lines.push([r, 5 + r, 10 + r, 15 + r, 20 + r]);
  for (let c = 0; c < 5; c++) lines.push([5 * c, 5 * c + 1, 5 * c + 2, 5 * c + 3, 5 * c + 4]);
  lines.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
  const done = lines.filter(l => l.every(has));
  const CORNERS = [0, 4, 20, 24];
  const DIAMOND = [10, 6, 16, 12, 8, 18, 14];
  const X = [0, 6, 12, 18, 24, 4, 8, 16, 20];
  const ALL = Array.from({ length: 25 }, (_, i) => i);
  if (pat === 'line' && done.length) return done[0];
  if (pat === 'two' && done.length >= 2) return [...done[0], ...done[1]];
  if (pat === 'corners' && CORNERS.every(has)) return CORNERS;
  if (pat === 'diamond' && DIAMOND.every(has)) return DIAMOND;
  if (pat === 'x' && X.every(has)) return X;
  if (pat === 'full' && ALL.every(has)) return ALL;
  return null;
}

function claim(room, player, cardIndex, cells) {
  if (room.status !== 'playing' || room.winner) return { ok: false, reason: 'not-playing' };
  const card = player.cards && player.cards[cardIndex];
  if (!card) return { ok: false, reason: 'bad-card' };
  const called = new Set(room.called);
  const marked = new Set([12]);
  for (const id of cells) {
    if (id < 0 || id > 24 || id === 12) continue;
    if (!called.has(card[id])) return { ok: false, reason: 'not-called' };
    marked.add(id);
  }
  const win = checkPattern(marked, room.pattern);
  if (!win) return { ok: false, reason: 'no-pattern' };
  room.status = 'finished';
  room.winner = { playerId: player.id, name: player.name, calls: room.called.length, at: Date.now() };
  creditPrize(room);
  return { ok: true, winner: room.winner };
}

/* ---------- Keno (40 / 80) ---------- */
const KENO_TYPES = {
  keno40: { board: 40, pick: 5, draw: 10, weights: { 5: 100, 4: 12, 3: 2, 2: 0.3 } },
  keno80: { board: 80, pick: 10, draw: 20, weights: { 10: 500, 9: 100, 8: 25, 7: 6, 6: 2, 5: 0.5, 4: 0.1 } }
};
function kenoDraw(type) {
  const b = KENO_TYPES[type] || KENO_TYPES.keno40;
  const pool = Array.from({ length: b.board }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
  return pool.slice(0, b.draw);
}
function startKeno(room) {
  const type = room.mode === 'keno80' ? 'keno80' : 'keno40';
  const spec = KENO_TYPES[type];
  room.drawnNumbers = kenoDraw(type);
  const drawnSet = new Set(room.drawnNumbers);
  const pool = prizePoolOf(room);
  const entries = room.players
    .filter(pl => (room.entryFee <= 0 || pl.paid) && Array.isArray(pl.picks) && pl.picks.length === spec.pick)
    .map(pl => {
      const matches = pl.picks.filter(n => drawnSet.has(n)).length;
      return { playerId: pl.id, name: pl.name, picks: pl.picks, matches, weight: spec.weights[matches] || 0, payout: 0, userId: pl.userId };
    });
  const totalW = entries.reduce((s2, e) => s2 + e.weight, 0);
  if (totalW > 0 && pool > 0) entries.forEach(e => { e.payout = Math.floor(pool * e.weight / totalW); });
  entries.forEach(e => {
    if (e.payout > 0 && e.userId) {
      const u = [...usersByPhone.values()].find(x => x.id === e.userId);
      if (u) { u.balance = (u.balance || 0) + e.payout; addLedger(u, 'keno-prize', e.payout, 'Keno room ' + room.code); }
    }
  });
  room.kenoResults = entries.map(e => ({ playerId: e.playerId, name: e.name, picks: e.picks, matches: e.matches, weight: e.weight, payout: e.payout }));
  room.status = 'finished'; room.finishedAt = Date.now(); room.paidOut = true;
  saveData();
}

/* ---------- Aviator ---------- */
const AVI_GROWTH = 1.08;
function aviCrashPoint() {
  const c = Math.max(1, 0.97 / (1 - Math.random()));
  return Math.min(100, Math.floor(c * 100) / 100);
}
function aviMultAt(room) {
  if (!room.flight) return 0;
  if (room.status === 'finished') return room.flight.crashPoint;
  const el = (Date.now() - room.flight.startAt) / 1000;
  return Math.min(room.flight.crashPoint, Math.pow(AVI_GROWTH, Math.max(0, el)));
}
function updateAviator(room) {
  if (room.game !== 'aviator' || room.status !== 'playing' || !room.flight) return;
  if (Date.now() >= room.flight.crashAt) {
    room.status = 'finished'; room.finishedAt = Date.now();
    const totalIn = room.players.reduce((s2, pl) => s2 + (pl.paid ? room.entryFee : 0), 0);
    const paidOut = (room.aviResults || []).reduce((s2, r) => s2 + r.payout, 0);
    room.aviHostTake = Math.max(0, totalIn - paidOut);
    saveData();
  }
}
function startAviator(room) {
  const cp = aviCrashPoint();
  room.flight = { startAt: Date.now(), crashPoint: cp, crashAt: Date.now() + Math.log(Math.max(1, cp)) / Math.log(AVI_GROWTH) * 1000 };
  room.aviBudget = prizePoolOf(room);
  room.aviResults = [];
}

function startRoom(room) {
  room.winner = null; room.status = 'playing'; room.playStartedAt = Date.now();
  if (room.game === 'keno') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; pl.cashedOut = null; });
    startKeno(room);
    return;
  }
  if (room.game === 'aviator') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; pl.cashedOut = null; });
    startAviator(room);
    return;
  }
  if (room.game === 'billiards') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    room.duel = { type: 'billiards', balls: Billiards.initialBalls(), scores: {}, players: room.duelMode === 'solo' ? [room.players[0].id, 'CPU'] : room.players.slice(0, 2).map(x => x.id), turn: room.players[0].id, seq: 0, shots: 0, lastShot: null };
    return;
  }
  if (room.game === 'pool') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    room.duel = { type: 'pool', balls: Pool.rackBalls(), groups: {}, turn: room.players[0].id, players: room.duelMode === 'solo' ? [room.players[0].id, 'CPU'] : room.players.slice(0, 2).map(x => x.id), pocketedBy: {}, seq: 0, shots: 0, lastShot: null };
    return;
  }
  if (room.game === 'checkers') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    startCheckers(room);
    return;
  }
  if (room.game === 'block' || room.game === 'snake') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    return;
  }
  room.deck = shuffle(Array.from({ length: 75 }, (_, i) => i + 1));
  room.called = [];
  room.players.forEach(pl => {
    pl.cards = [buildCard(), buildCard()];
    if (pl.paid) pl.cards.push(buildCard());
  });
}

/* ---------- ዳማ (checkers) duel ---------- */
function ckSideOf(p) { return (p === 1 || p === 2) ? 'red' : (p === 3 || p === 4) ? 'black' : null; }
function ckInitial() {
  const b = Array.from({ length: 8 }, () => Array(8).fill(0));
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if ((r + c) % 2 === 0) continue;
    if (r <= 2) b[r][c] = 3; else if (r >= 5) b[r][c] = 1;
  }
  return b;
}
function ckCapturesFor(bd, r, c) {
  const side = ckSideOf(bd[r][c]); const out = [];
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
    const mr = r + dr, mc = c + dc, tr = r + 2 * dr, tc = c + 2 * dc;
    if (tr < 0 || tr > 7 || tc < 0 || tc > 7) continue;
    const mid = bd[mr][mc];
    if (mid && ckSideOf(mid) !== side && !bd[tr][tc]) out.push({ from: { r, c }, to: { r: tr, c: tc }, capture: { r: mr, c: mc } });
  }
  return out;
}
function ckQuietFor(bd, r, c) {
  const p = bd[r][c]; const side = ckSideOf(p); const king = (p === 2 || p === 4); const out = [];
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
    if (!king) { if (side === 'red' && dr !== -1) continue; if (side === 'black' && dr !== 1) continue; }
    const tr = r + dr, tc = c + dc;
    if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8 && !bd[tr][tc]) out.push({ from: { r, c }, to: { r: tr, c: tc }, capture: null });
  }
  return out;
}
function ckLegal(bd, side, mustPiece) {
  if (mustPiece) return ckCapturesFor(bd, mustPiece.r, mustPiece.c);
  const caps = [], quiet = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (ckSideOf(bd[r][c]) === side) { caps.push(...ckCapturesFor(bd, r, c)); quiet.push(...ckQuietFor(bd, r, c)); }
  return caps.length ? caps : quiet;
}
function ckApply(bd, move) {
  const b = bd.map(row => row.slice());
  const p = b[move.from.r][move.from.c];
  b[move.from.r][move.from.c] = 0;
  if (move.capture) b[move.capture.r][move.capture.c] = 0;
  let promoted = false;
  if (p === 1 && move.to.r === 0) { b[move.to.r][move.to.c] = 2; promoted = true; }
  else if (p === 3 && move.to.r === 7) { b[move.to.r][move.to.c] = 4; promoted = true; }
  else b[move.to.r][move.to.c] = p;
  let mustPiece = null;
  if (move.capture && !promoted && ckCapturesFor(b, move.to.r, move.to.c).length) mustPiece = { r: move.to.r, c: move.to.c };
  return { board: b, mustPiece, promoted };
}
function ckCount(bd, side) { let n = 0; for (const row of bd) for (const p of row) if (ckSideOf(p) === side) n++; return n; }

/* ---------- CPU opponent ---------- */
function ckAllCaptures(bd, side) {
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (ckSideOf(bd[r][c]) === side) out.push(...ckCapturesFor(bd, r, c));
  return out;
}
function ckEvaluate(bd, side) {
  let s = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const pc = bd[r][c]; if (!pc) continue;
    const mine = ckSideOf(pc) === side;
    let v;
    if (pc === 2 || pc === 4) v = 190;
    else {
      v = 100;
      v += (ckSideOf(pc) === 'red' ? (7 - r) : r) * 5;
      if (ckSideOf(pc) === 'red' && r === 7) v += 10;
      if (ckSideOf(pc) === 'black' && r === 0) v += 10;
      if (c >= 2 && c <= 5 && r >= 2 && r <= 5) v += 7;
    }
    s += mine ? v : -v;
  }
  const opp = side === 'red' ? 'black' : 'red';
  s += (ckLegal(bd, side, null).length - ckLegal(bd, opp, null).length) * 3;
  return s;
}
function ckSearch(bd, turn, mustPiece, depth, alpha, beta, rootSide) {
  if (!ckCount(bd, 'red')) return rootSide === 'black' ? 100000 : -100000;
  if (!ckCount(bd, 'black')) return rootSide === 'red' ? 100000 : -100000;
  const moves = ckLegal(bd, turn, mustPiece);
  if (!moves.length) return turn === rootSide ? -100000 : 100000;
  if (depth <= 0) {
    if (!mustPiece && ckAllCaptures(bd, turn).length) return ckSearch(bd, turn, mustPiece, 1, alpha, beta, rootSide);
    return ckEvaluate(bd, rootSide);
  }
  moves.sort((a, b) => (b.capture ? 1 : 0) - (a.capture ? 1 : 0));
  const otherSide = turn === 'red' ? 'black' : 'red';
  if (turn === rootSide) {
    let best = -Infinity;
    for (const m of moves) {
      const res = ckApply(bd, m);
      const v = ckSearch(res.board, res.mustPiece ? turn : otherSide, res.mustPiece, depth - 1, alpha, beta, rootSide);
      best = Math.max(best, v); alpha = Math.max(alpha, v);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    const res = ckApply(bd, m);
    const v = ckSearch(res.board, res.mustPiece ? turn : otherSide, res.mustPiece, depth - 1, alpha, beta, rootSide);
    best = Math.min(best, v); beta = Math.min(beta, v);
    if (beta <= alpha) break;
  }
  return best;
}
function ckBestMove(bd, side, mustPiece) {
  const moves = ckLegal(bd, side, mustPiece);
  if (!moves.length) return null;
  if (moves.length === 1) return moves[0];
  moves.sort((a, b) => (b.capture ? 1 : 0) - (a.capture ? 1 : 0));
  const opp = side === 'red' ? 'black' : 'red';
  let best = null, bestV = -Infinity, alpha = -Infinity;
  for (const m of moves) {
    const res = ckApply(bd, m);
    const v = ckSearch(res.board, res.mustPiece ? side : opp, res.mustPiece, 4, alpha, Infinity, side);
    if (v > bestV) { bestV = v; best = m; }
    alpha = Math.max(alpha, v);
  }
  return best;
}
function cpuWinnerObj(room) {
  const d = room.duel || {};
  if (d.type === 'checkers') return { id: 'CPU', name: 'CPU', score: (d.captured && d.captured.black) || 0, lines: ckCount(d.board, 'black') };
  if (d.type === 'pool') return { id: 'CPU', name: 'CPU', score: (d.pocketedBy && d.pocketedBy['CPU']) || 0, lines: 0 };
  if (d.type === 'billiards') return { id: 'CPU', name: 'CPU', score: (d.scores && d.scores['CPU']) || 0, lines: 0 };
  return { id: 'CPU', name: 'CPU', score: 0, lines: 0 };
}
function applyCpuCheckersTurn(room) {
  const duel = room.duel; if (!duel || room.winner) return;
  let guard = 0;
  while (duel.turn === 'CPU' && !room.winner && guard++ < 24) {
    const mv = ckBestMove(duel.board, 'black', duel.mustPiece);
    if (!mv) break;
    const res = ckApply(duel.board, mv);
    duel.board = res.board; duel.moves++;
    if (mv.capture) duel.captured.black++;
    if (!ckCount(duel.board, 'red')) { duelFinish(room, cpuWinnerObj(room), 'checkers'); return; }
    if (!ckCount(duel.board, 'black')) { duelFinish(room, room.players[0], 'checkers'); return; }
    if (res.mustPiece) { duel.mustPiece = res.mustPiece; }
    else {
      duel.mustPiece = null;
      duel.turn = room.players[0].id;
      if (!ckLegal(duel.board, 'red', null).length) { duelFinish(room, cpuWinnerObj(room), 'checkers'); return; }
    }
  }
}
function applyCpuPoolTurn(room) {
  const duel = room.duel; if (!duel || room.winner) return;
  let guard = 0;
  while (duel.turn === 'CPU' && !room.winner && guard++ < 12) {
    const pid = duel.players[0];
    const shot = Pool.aiChooseShot(duel.balls, duel.groups, 'CPU', pid);
    const sim = Pool.simulateShot(duel.balls, shot.angle, shot.power);
    const res2 = Pool.resolveShot({ balls: duel.balls, groups: duel.groups }, 'CPU', pid, sim);
    duel.balls = res2.balls; duel.groups = res2.groups; duel.seq++; duel.shots++;
    if (res2.pocketed.length) duel.pocketedBy['CPU'] = (duel.pocketedBy['CPU'] || 0) + res2.pocketed.length;
    duel.lastShot = { seq: duel.seq, shooterId: 'CPU', pocketed: res2.pocketed, foul: res2.foul, reasons: res2.reasons, continueTurn: res2.continueTurn, winnerId: res2.winnerId, assigned: res2.assigned, eightPocketed: res2.eightPocketed, frames: sim.frames };
    if (res2.winnerId) { duelFinish(room, res2.winnerId === 'CPU' ? cpuWinnerObj(room) : room.players.find(x => x.id === res2.winnerId), 'pool-8ball'); return; }
    if (!res2.continueTurn) { duel.turn = pid; return; }
  }
}
function applyCpuBilliardsTurn(room) {
  const duel = room.duel; if (!duel || room.winner) return;
  let guard = 0;
  while (duel.turn === 'CPU' && !room.winner && guard++ < 12) {
    const pid = duel.players[0];
    const shot = Billiards.aiChooseShot(duel.balls, 1);
    const sim = Billiards.simulateShot(duel.balls, 1, shot.angle, shot.power);
    duel.balls = sim.balls; duel.seq++; duel.shots++;
    let pts = duel.scores['CPU'] || 0;
    if (sim.scored) { pts++; duel.scores['CPU'] = pts; }
    duel.lastShot = { seq: duel.seq, shooterId: 'CPU', cueId: 1, scored: sim.scored, contacts: sim.contacts, points: pts, target: room.target, frames: sim.frames };
    if (sim.scored && pts >= (room.target || 5)) { duelFinish(room, cpuWinnerObj(room), 'billiards-goal'); return; }
    if (!sim.scored) { duel.turn = pid; return; }
  }
}
function startCheckers(room) {
  room.duel = { type: 'checkers', board: ckInitial(), turn: room.players[0].id, sides: {}, captured: { red: 0, black: 0 }, mustPiece: null, moves: 0 };
  if (room.duelMode === 'solo') {
    room.duel.sides[room.players[0].id] = 'red';
    room.duel.sides['CPU'] = 'black';
    return;
  }
  room.players.forEach((pl, i) => { room.duel.sides[pl.id] = i === 0 ? 'red' : i === 1 ? 'black' : null; });
}
function duelFinish(room, winnerPlayer, reason) {
  room.status = 'finished';
  room.winner = winnerPlayer ? { playerId: winnerPlayer.id, name: winnerPlayer.name, score: winnerPlayer.score || 0, lines: winnerPlayer.lines || 0, at: Date.now(), reason } : null;
  creditPrize(room);
}
function blockWinner(room, reason) {
  const scored = room.players.filter(p => (p.score || 0) > 0);
  if (!scored.length) return null;
  scored.sort((a, b) => (b.score - a.score) || ((a.finishedAt || Infinity) - (b.finishedAt || Infinity)));
  const w = scored[0];
  return { playerId: w.id, name: w.name, score: w.score, lines: w.lines || 0, at: Date.now(), reason };
}

/* ---------- HTTP plumbing ---------- */
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 6e5) req.destroy(); });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function staticFile(p, res) {
  let fp = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
  if (!fp.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  const rel = path.relative(PUBLIC, fp);
  if (!rel.includes(path.sep) && SERVE_DENY.includes(rel)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const hdrs = { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' };
    if (rel === 'sw.js') hdrs['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    res.writeHead(200, hdrs);
    res.end(data);
  });
}

async function apiGet(u, res) {
  if (u.pathname === '/api/me') {
    const user = userByToken(u.searchParams.get('token'));
    if (!user) return send(res, 401, { error: 'bad-token' });
    return send(res, 200, {
      user: publicUser(user),
      ledger: (user.ledger || []).slice(-30).reverse(),
      deposits: deposits.filter(d => d.userId === user.id).slice(-20).reverse(),
      withdrawals: withdrawals.filter(w => w.userId === user.id).slice(-20).reverse(),
      withdrawInfo: withdrawStatus(user),
      payment: PAYMENT
    });
  }
  if (u.pathname === '/api/deposits') {
    if (u.searchParams.get('adminKey') !== ADMIN_KEY) return send(res, 403, { error: 'bad-admin' });
    const list = deposits.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 50).map(d => { const u = [...usersByPhone.values()].find(x => x.id === d.userId); return Object.assign({}, d, { userName: u ? u.name : '?', phone: u ? u.phone : '?', img: d.status === 'pending' ? (d.img || null) : null }); });
    const wList = withdrawals.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 50).map(w => { const u = [...usersByPhone.values()].find(x => x.id === w.userId); return Object.assign({}, w, { userName: u ? u.name : '?', phone: u ? u.phone : '?' }); });
    return send(res, 200, { deposits: list, withdrawals: wList });
  }
  if (u.pathname === '/api/healthz') {
    return send(res, 200, { ok: true, version: 'v78', store: USE_GIST ? 'remote-github' : (STORE_URL ? 'remote' : 'file'), dataFile: (STORE_URL || USE_GIST) ? '(external)' : DATA_FILE, users: usersByPhone.size, deposits: deposits.length, withdrawals: withdrawals.length });
  }
  if (u.pathname === '/api/lobby') {
    const list = [...rooms.values()]
      .filter(r => r.status !== 'finished')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map(r => {
        const money = r.players.reduce((s, p) => s + (p.paid ? r.entryFee : 0) + (p.tipPaid ? r.tipAmount : 0), 0);
        return {
          code: r.code, name: r.name, hostName: r.hostName, pattern: r.pattern, game: r.game || 'bingo', mode: r.mode || 'falling', duelMode: r.duelMode || 'pvp', target: r.target || 0,
          entryFee: r.entryFee, tipEnabled: r.tipEnabled, tipAmount: r.tipAmount,
          players: r.players.length, status: r.status, startsAt: r.startsAt,
          prizePool: Math.round(money * r.prizeShare / 100)
        };
      });
    return send(res, 200, { rooms: list });
  }
  if (u.pathname === '/api/room') {
    const room = rooms.get(u.searchParams.get('code'));
    if (!room) return send(res, 404, { error: 'room-not-found' });
    return send(res, 200, publicRoom(room, u.searchParams.get('playerId')));
  }
  if (u.pathname === '/api/billiards-shot') {
    const room = rooms.get(u.searchParams.get('code'));
    if (!room || !room.duel || room.duel.type !== 'billiards' || !room.duel.lastShot) return send(res, 404, { error: 'no-shot' });
    if (+u.searchParams.get('seq') !== room.duel.lastShot.seq) return send(res, 404, { error: 'no-shot' });
    const ls = room.duel.lastShot;
    return send(res, 200, { frames: ls.frames, result: { seq: ls.seq, shooterId: ls.shooterId, cueId: ls.cueId, scored: ls.scored, contacts: ls.contacts, points: ls.points, target: ls.target } });
  }
  if (u.pathname === '/api/pool-shot') {
    const room = rooms.get(u.searchParams.get('code'));
    if (!room || !room.duel || room.duel.type !== 'pool' || !room.duel.lastShot) return send(res, 404, { error: 'no-shot' });
    if (+u.searchParams.get('seq') !== room.duel.lastShot.seq) return send(res, 404, { error: 'no-shot' });
    const ls = room.duel.lastShot;
    return send(res, 200, { frames: ls.frames, result: { seq: ls.seq, shooterId: ls.shooterId, pocketed: ls.pocketed, foul: ls.foul, reasons: ls.reasons, continueTurn: ls.continueTurn, winnerId: ls.winnerId, assigned: ls.assigned, eightPocketed: ls.eightPocketed } });
  }
  if (u.pathname === '/api/host') {
    const room = rooms.get(u.searchParams.get('code'));
    if (!room || room.hostKey !== u.searchParams.get('hostKey')) return send(res, 404, { error: 'bad-host' });
    return send(res, 200, room);
  }
  send(res, 404, { error: 'unknown' });
}

async function apiPost(u, req, res) {
  const p = u.pathname;
  let body = {};
  try { body = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad-json' }); }

  if (p === '/api/signup') {
    const name = (body.name || '').trim().slice(0, 30);
    const phone = normalizePhone(body.phone);
    const pin = String(body.pin || '');
    if (!name || phone.length < 9) return send(res, 400, { error: 'bad-input' });
    if (!/^\d{4,6}$/.test(pin)) return send(res, 400, { error: 'bad-pin' });
    if (findUserByPhone(phone)) return send(res, 400, { error: 'phone-exists' });
    const salt = crypto.randomBytes(16).toString('hex');
    const user = { id: key().slice(0, 10), name, phone, salt, pinHash: hashPin(pin, salt), balance: 0, ledger: [], createdAt: Date.now(), token: key() + key() };
    usersByPhone.set(phone, user); saveData();
    return send(res, 200, { token: user.token, user: publicUser(user) });
  }
  if (p === '/api/login') {
    const user = findUserByPhone(body.phone);
    if (!user) return send(res, 401, { error: 'bad-login' });
    const a = Buffer.from(hashPin(body.pin || '', user.salt), 'hex');
    const b = Buffer.from(user.pinHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 401, { error: 'bad-login' });
    const canonical = normalizePhone(user.phone);
    if (canonical && canonical !== user.phone) { usersByPhone.delete(user.phone); user.phone = canonical; usersByPhone.set(user.phone, user); saveData(); }
    return send(res, 200, { token: user.token, user: publicUser(user) });
  }
  if (p === '/api/deposit-request') {
    const user = userByToken(body.token);
    if (!user) return send(res, 401, { error: 'bad-token' });
    const amount = Math.min(100000, Math.max(5, Math.floor(+body.amount || 0)));
    const ref = normalizeRef(body.ref);
    if (ref && refTaken(null, ref, null)) return send(res, 400, { error: 'ref-used' });
    const img = (typeof body.img === 'string' && body.img.indexOf('data:image') === 0 && body.img.length <= 450000) ? body.img : null;
    const ocr = String(body.ocr || '').slice(0, 3000);
    const parsed = ocr ? parsePaymentText(ocr) : { amount: null, ref: null };
    const sms = String(body.sms || '').slice(0, 3000);
    const smsParsed = sms ? parsePaymentText(sms) : { amount: null, ref: null };
    const imgHash = img ? (() => { let h = 5381; for (let i = 0; i < img.length; i++) h = ((h << 5) + h + img.charCodeAt(i)) | 0; return 'h' + (h >>> 0).toString(36) + '_' + img.length; })() : null;
    const imgPhash = (typeof body.phash === 'string' && /^[0-9a-f]{16}$/i.test(body.phash)) ? body.phash.toLowerCase() : null;
    const dep = { id: key().slice(0, 10), userId: user.id, amount, ref: ref || parsed.ref || smsParsed.ref || null, img, ocr, sms: sms || null, imgHash, imgPhash, mismatch: !!((parsed.amount && parsed.amount !== amount) || (smsParsed.amount && smsParsed.amount !== amount)), status: 'pending', createdAt: Date.now() };
    deposits.push(dep); saveData();
    const AUTO_MAX = 10000;
    if (dep.status === 'pending' && (amount <= AUTO_MAX || img)) {
      const refFree = r => !!r && !usedRefs.has(r) && !deposits.some(d => d.id !== dep.id && d.ref === r);
      const imgUsed = imgHash && deposits.some(d => d.id !== dep.id && d.imgHash === imgHash);
      const phashClose = (a, b) => { if (!a || !b || a.length !== b.length) return false; let dd = 0; for (let i = 0; i < a.length; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { dd += x & 1; x >>= 1; } } return dd <= 8; };
      const phashUsed = imgPhash && deposits.some(d => d.id !== dep.id && phashClose(imgPhash, d.imgPhash));
      const smsDigits = sms.replace(/[^0-9]/g, '');
      const tbShort = PAYMENT.telebirr.slice(-9);
      const cbeTail = PAYMENT.cbe.slice(-4);
      const smsHasAccount = smsDigits.includes(tbShort) || smsDigits.includes(PAYMENT.cbe) || (/(?:cbe|commercial|1\*+)/i.test(sms) && sms.includes(cbeTail));
      let via = null, useRef = null;
      if (sms && amount <= AUTO_MAX && smsParsed.amount === amount && smsParsed.ref && refFree(smsParsed.ref) && (!ref || ref === smsParsed.ref) && smsHasAccount) {
        via = 'sms-auto'; useRef = smsParsed.ref;
      } else if (img && amount <= AUTO_MAX && (parsed.amount === amount || (parsed.ref && ref && parsed.ref === ref && parsed.amount >= 5)) && (parsed.ref || ref)) {
        const candidateRef = parsed.ref || ref;
        if (refFree(candidateRef) && (!ref || !parsed.ref || ref === parsed.ref) && /\d/.test(candidateRef) && candidateRef.length >= 6) {
          if (parsed.amount !== amount) dep.amount = Math.min(amount, parsed.amount); // ref matched: credit no more than the receipt amount
          via = 'ocr-auto'; useRef = candidateRef;
        }
      } else if (img && amount <= AUTO_MAX && !imgUsed && !phashUsed) {
        const candidateRef = ref || parsed.ref || smsParsed.ref;
        if (!candidateRef || (refFree(candidateRef) && /\d/.test(candidateRef) && candidateRef.length >= 6)) {
          via = 'screenshot-auto'; useRef = candidateRef || null;
        }
      }
      if (via) { creditDeposit(dep, via, useRef); saveData(); }
    }
    return send(res, 200, { ok: true, deposit: dep, auto: dep.status === 'credited', payment: PAYMENT });
  }
  if (p === '/api/deposit-verify') {
    if (body.adminKey !== ADMIN_KEY) return send(res, 403, { error: 'bad-admin' });
    const dep = deposits.find(d => d.id === body.id);
    if (!dep) return send(res, 404, { error: 'not-found' });
    if (dep.status !== 'pending') return send(res, 400, { error: 'already-done' });
    if (body.approve) creditDeposit(dep, 'manual');
    else { dep.status = 'rejected'; saveData(); }
    return send(res, 200, { ok: true, status: dep.status, bonus: dep.bonus || 0, firstDeposit: !!dep.firstDeposit });
  }
  if (p === '/api/withdraw-request') {
    const user = userByToken(body.token);
    if (!user) return send(res, 401, { error: 'bad-token' });
    const amount = Math.floor(+body.amount || 0);
    if (amount < 100) return send(res, 400, { error: 'min-withdraw', min: 100 });
    const ws = withdrawStatus(user);
    if (ws.remainingPlay > 0) return send(res, 400, { error: 'play-required', remainingPlay: ws.remainingPlay });
    if ((user.balance || 0) < amount) return send(res, 400, { error: 'insufficient-funds' });
    const method = body.method === 'cbe' ? 'cbe' : 'telebirr';
    const account = String(body.account || '').replace(/\s+/g, '').slice(0, 30);
    const accountName = String(body.accountName || '').trim().slice(0, 40);
    if (account.length < 9 || !accountName) return send(res, 400, { error: 'bad-input' });
    user.balance -= amount;
    const w = { id: key().slice(0, 10), userId: user.id, amount, method, account, accountName, status: 'pending', createdAt: Date.now() };
    withdrawals.push(w);
    addLedger(user, 'withdraw-req', -amount, 'Withdraw ' + method.toUpperCase() + ' ' + account);
    saveData();
    return send(res, 200, { ok: true, withdrawal: w, balance: user.balance });
  }
  if (p === '/api/withdraw-verify') {
    if (body.adminKey !== ADMIN_KEY) return send(res, 403, { error: 'bad-admin' });
    const w = withdrawals.find(x => x.id === body.id);
    if (!w) return send(res, 404, { error: 'not-found' });
    if (w.status !== 'pending') return send(res, 400, { error: 'already-done' });
    if (body.approve) {
      w.status = 'paid'; w.paidAt = Date.now();
    } else {
      w.status = 'rejected'; w.rejectedAt = Date.now();
      const u = [...usersByPhone.values()].find(x => x.id === w.userId);
      if (u) {
        u.balance = (u.balance || 0) + w.amount;
        addLedger(u, 'withdraw-refund', w.amount, 'Withdrawal rejected/refunded');
      }
    }
    saveData();
    return send(res, 200, { ok: true, status: w.status });
  }
  if (p === '/api/auto-match') {
    if (body.adminKey !== ADMIN_KEY) return send(res, 403, { error: 'bad-admin' });
    const parsed = parsePaymentText(body.text);
    if (!parsed.amount) return send(res, 400, { error: 'cannot-parse', parsed });
    if (parsed.ref && usedRefs.has(parsed.ref)) return send(res, 200, { ok: true, matched: false, reason: 'ref-used', parsed });
    const cand = deposits.filter(d => d.status === 'pending' && d.amount === parsed.amount);
    let match = null;
    if (parsed.ref) match = cand.find(d => d.ref === parsed.ref) || null;
    if (!match) { const noRef = cand.filter(d => !d.ref); if (noRef.length === 1) match = noRef[0]; }
    if (!match) return send(res, 200, { ok: true, matched: false, reason: cand.length ? 'ambiguous' : 'no-pending', parsed, candidates: cand.map(d => ({ id: d.id, amount: d.amount, ref: d.ref })) });
    creditDeposit(match, 'sms-auto', parsed.ref);
    const u = [...usersByPhone.values()].find(x => x.id === match.userId);
    return send(res, 200, { ok: true, matched: true, deposit: match, userName: u ? u.name : '', parsed });
  }
  if (p === '/api/auto-match-room') {
    const rm = rooms.get(body.code);
    if (!rm) return send(res, 404, { error: 'room-not-found' });
    if (rm.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    const parsed = parsePaymentText(body.text);
    if (!parsed.amount) return send(res, 400, { error: 'cannot-parse', parsed });
    const entries = rm.players.filter(x => x.claimed && !x.paid);
    const tips = rm.tipEnabled ? rm.players.filter(x => x.tipClaimed && !x.tipPaid) : [];
    let target = null, kind = null;
    if (parsed.ref) {
      target = entries.find(x => x.claimedRef === parsed.ref) || null; kind = target ? 'entry' : null;
      if (!target) { target = tips.find(x => x.tipRef === parsed.ref) || null; kind = target ? 'tip' : null; }
      if (!target && usedRefs.has(parsed.ref)) return send(res, 200, { ok: true, matched: false, reason: 'ref-used', parsed });
    }
    if (!target) {
      const e = entries.filter(x => rm.entryFee === parsed.amount);
      const tp = tips.filter(x => rm.tipAmount === parsed.amount);
      if (e.length === 1) { target = e[0]; kind = 'entry'; }
      else if (tp.length === 1) { target = tp[0]; kind = 'tip'; }
      else return send(res, 200, { ok: true, matched: false, reason: (e.length || tp.length) ? 'ambiguous' : 'no-claim', parsed });
    }
    if (kind === 'entry') {
      target.paid = true;
      if (parsed.ref) target.claimedRef = parsed.ref;
      if (rm.status === 'playing' && target.cards && target.cards.length < 3) target.cards.push(buildCard());
    } else {
      target.tipPaid = true;
      if (parsed.ref) target.tipRef = parsed.ref;
    }
    if (parsed.ref) usedRefs.add(parsed.ref);
    return send(res, 200, { ok: true, matched: true, kind, playerName: target.name, parsed });
  }
  if (p === '/api/wallet-pay') {
    const user = userByToken(body.token);
    if (!user) return send(res, 401, { error: 'bad-token' });
    const rm = rooms.get(body.code);
    if (rm) {
      const player = rm.players.find(x => x.id === body.playerId);
      if (player) {
        if (player.paid) return send(res, 200, { ok: true, already: true, balance: user.balance || 0 });
        if ((user.balance || 0) < rm.entryFee) return send(res, 400, { error: 'insufficient-funds' });
        user.balance -= rm.entryFee;
        addLedger(user, 'entry', -rm.entryFee, 'Room ' + rm.code);
        if (!player.userId) player.userId = user.id;
        player.paid = true; player.walletPaid = true; player.claimed = true;
        saveData();
        return send(res, 200, { ok: true, balance: user.balance });
      }
    }
    // Solo stake betting: amount>0 deducts stake (min 2 Birr), amount<0 credits a win.
    // Legacy clients send no amount and encode wins in code/playerId (e.g. KENO_WIN / KENO_120).
    let amt = Math.floor(+body.amount || 0);
    if (!amt) {
      const tag = String(body.code || '') + ' ' + String(body.playerId || '');
      if (/WIN/i.test(tag)) {
        const m = String(body.playerId || '').match(/(\d+(?:\.\d+)?)\s*$/);
        amt = m ? -Math.floor(parseFloat(m[1])) : 0;
      } else amt = 2;
    }
    if (!amt || !isFinite(amt)) return send(res, 400, { error: 'bad-amount' });
    const stakeBase = String(body.code || 'GAME').toUpperCase().replace(/(_STAKE|_WIN)$/, '') || 'GAME';
    const WIN_RATIO = { KENO: 4000, AVIATOR: 100 };
    if (amt > 0) {
      if (amt < 2) return send(res, 400, { error: 'min-stake-2' });
      if ((user.balance || 0) < amt) return send(res, 400, { error: 'insufficient-funds' });
      user.balance -= amt;
      addLedger(user, 'game-stake', -amt, body.code ? 'Game ' + body.code : 'Game play');
      user.pendingStakes = user.pendingStakes || {};
      user.pendingStakes[stakeBase] = { amt, at: Date.now() };
    } else {
      const prize = -amt;
      const pend = (user.pendingStakes || {})[stakeBase];
      if (!pend || !pend.amt || (Date.now() - (pend.at || 0)) > 12 * 3600 * 1000) return send(res, 400, { error: 'no-stake', balance: user.balance || 0 });
      if (prize > pend.amt * (WIN_RATIO[stakeBase] || 3)) return send(res, 400, { error: 'win-too-big', balance: user.balance || 0 });
      delete user.pendingStakes[stakeBase];
      user.balance = (user.balance || 0) + prize;
      addLedger(user, 'game-win', prize, body.code ? 'Win ' + body.code : 'Game win');
    }
    saveData();
    return send(res, 200, { ok: true, balance: user.balance });
  }

  if (p === '/api/create') {
    const room = createRoom(body);
    return send(res, 200, { code: room.code, hostKey: room.hostKey });
  }

  const room = rooms.get(body.code);
  if (!room) return send(res, 404, { error: 'room-not-found' });

  if (p === '/api/join') {
    const linkedUser = body.token ? userByToken(body.token) : null;
    if (room.game === 'aviator' && !linkedUser) return send(res, 400, { error: 'wallet-required' });
    const name = ((body.name || '').trim() || (linkedUser ? linkedUser.name : '')).slice(0, 20);
    if (!name) return send(res, 400, { error: 'name-required' });
    if (room.status !== 'lobby') return send(res, 400, { error: 'already-started' });
    const player = { id: key().slice(0, 10), name, cards: null, paid: false, claimed: false, tipPaid: false, tipClaimed: false, score: 0, lines: 0, finished: false, finishedAt: 0, userId: linkedUser ? linkedUser.id : null, walletPaid: false };
    room.players.push(player);
    let autoPaid = false;
    if (linkedUser && room.entryFee > 0 && (linkedUser.balance || 0) >= room.entryFee) {
      const duelGame = (room.game === 'pool' || room.game === 'billiards' || room.game === 'checkers');
      const paidCount = room.players.filter(x => x.paid).length;
      if (!duelGame || paidCount < 2) {
        linkedUser.balance -= room.entryFee;
        addLedger(linkedUser, 'entry', -room.entryFee, 'Room ' + room.code + ' (auto)');
        player.paid = true; player.walletPaid = true; player.claimed = true; player.autoPaid = true;
        autoPaid = true;
        saveData();
      }
    }
    return send(res, 200, { playerId: player.id, autoPaid, balance: linkedUser ? (linkedUser.balance || 0) : 0, room: publicRoom(room, player.id) });
  }
  if (p === '/api/start') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.players.length < (room.duelMode === 'solo' ? 1 : 2)) return send(res, 400, { error: 'need-two-players' });
    if (Date.now() < room.startsAt) return send(res, 400, { error: 'wait-countdown' });
    startRoom(room);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/call') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
    if (room.deck.length === 0) return send(res, 400, { error: 'deck-empty' });
    const n = room.deck.pop();
    room.called.push(n);
    return send(res, 200, { ok: true, current: n });
  }
  if (p === '/api/claim') {
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const result = claim(room, player, body.cardIndex | 0, Array.isArray(body.cells) ? body.cells : []);
    return send(res, result.ok ? 200 : 400, result);
  }
  if (p === '/api/pay') {
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const ref = normalizeRef(body.ref);
    if (ref && refTaken(room, ref, player)) return send(res, 400, { error: 'ref-used' });
    player.claimed = true;
    if (ref) player.claimedRef = ref;
    if (typeof body.img === 'string' && body.img.indexOf('data:image') === 0 && body.img.length <= 450000) player.claimImg = body.img;
    if (body.ocr) player.claimOcr = String(body.ocr).slice(0, 2000);
    return send(res, 200, { ok: true, claimed: true });
  }
  if (p === '/api/verify') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    player.paid = !!body.paid;
    if (player.paid && room.status === 'playing' && player.cards && player.cards.length < 3) {
      player.cards.push(buildCard());
    }
    return send(res, 200, { ok: true, paid: player.paid });
  }
  if (p === '/api/tip') {
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const ref = normalizeRef(body.ref);
    if (ref && refTaken(room, ref, player)) return send(res, 400, { error: 'ref-used' });
    player.tipClaimed = true;
    if (ref) player.tipRef = ref;
    if (typeof body.img === 'string' && body.img.indexOf('data:image') === 0 && body.img.length <= 450000) player.claimImg = body.img;
    if (body.ocr) player.claimOcr = String(body.ocr).slice(0, 2000);
    return send(res, 200, { ok: true, tipClaimed: true });
  }
  if (p === '/api/verify-tip') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    player.tipPaid = !!body.paid;
    return send(res, 200, { ok: true, tipPaid: player.tipPaid });
  }
  if (p === '/api/billiards-shot') {
    if (!Billiards) return send(res, 500, { error: 'billiards-engine-missing' });
    if (room.game !== 'billiards' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    if (!room.duel.players.includes(player.id)) return send(res, 400, { error: 'spectator' });
    if (room.duel.turn !== player.id) return send(res, 400, { error: 'not-your-turn' });
    const angle = parseFloat(body.angle);
    const power = Math.max(0.05, Math.min(1, parseFloat(body.power) || 0.5));
    if (!isFinite(angle)) return send(res, 400, { error: 'bad-angle' });
    const opponentId = room.duel.players.find(x => x !== player.id);
    const cueId = room.duel.players.indexOf(player.id) === 0 ? 0 : 1;
    const sim = Billiards.simulateShot(room.duel.balls, cueId, angle, power);
    room.duel.balls = sim.balls;
    room.duel.seq++;
    room.duel.shots++;
    let pts = room.duel.scores[player.id] || 0;
    if (sim.scored) { pts++; room.duel.scores[player.id] = pts; player.score = pts; }
    const result = { seq: room.duel.seq, shooterId: player.id, cueId, scored: sim.scored, contacts: sim.contacts, points: pts, target: room.target };
    room.duel.lastShot = Object.assign({}, result, { frames: sim.frames });
    if (sim.scored && pts >= (room.target || 5)) {
      duelFinish(room, player, 'billiards-goal');
    } else if (!sim.scored) {
      room.duel.turn = opponentId;
    }
    if (!room.winner && room.duelMode === 'solo' && room.duel.turn === 'CPU') applyCpuBilliardsTurn(room);
    return send(res, 200, { ok: true, frames: sim.frames, result, duel: poolDuelPublic(room), winner: room.winner });
  }
  if (p === '/api/billiards-resign') {
    if (room.game !== 'billiards' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    if (!room.duel.players.includes(player.id)) return send(res, 400, { error: 'spectator' });
    const opp = room.players.find(x => x.id !== player.id && room.duel.players.includes(x.id));
    duelFinish(room, opp || (room.duelMode === 'solo' ? cpuWinnerObj(room) : null), 'resign');
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/keno-pick') {
    if (room.game !== 'keno' || room.status !== 'lobby') return send(res, 400, { error: 'not-keno-lobby' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const spec = KENO_TYPES[room.mode === 'keno80' ? 'keno80' : 'keno40'];
    const picks = [...new Set((body.picks || []).map(n => parseInt(n, 10)).filter(n => Number.isInteger(n) && n >= 1 && n <= spec.board))].sort((a, b) => a - b);
    if (picks.length !== spec.pick) return send(res, 400, { error: 'bad-picks', need: spec.pick });
    player.picks = picks;
    return send(res, 200, { ok: true, picks: player.picks });
  }
  if (p === '/api/aviator-cashout') {
    if (room.game !== 'aviator') return send(res, 400, { error: 'not-aviator' });
    updateAviator(room);
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    if (room.status !== 'playing') return send(res, 400, { error: 'flight-over', finalMult: room.flight ? room.flight.crashPoint : 1 });
    if (room.entryFee > 0 && !player.paid) return send(res, 400, { error: 'not-paid' });
    if (player.cashedOut) return send(res, 200, { ok: true, already: true, payout: player.cashedOut.payout, mult: player.cashedOut.mult });
    const mult = aviMultAt(room);
    let payout = Math.min(Math.floor(room.entryFee * mult), room.aviBudget || 0);
    if (payout <= 0) return send(res, 400, { error: 'pool-empty' });
    room.aviBudget -= payout;
    player.cashedOut = { mult: +mult.toFixed(2), payout, at: Date.now() };
    room.aviResults.push({ playerId: player.id, name: player.name, mult: player.cashedOut.mult, payout });
    if (player.userId) {
      const u = [...usersByPhone.values()].find(x => x.id === player.userId);
      if (u) { u.balance = (u.balance || 0) + payout; addLedger(u, 'aviator-prize', payout, 'Aviator room ' + room.code + ' @' + player.cashedOut.mult + 'x'); }
    }
    saveData();
    return send(res, 200, { ok: true, payout, mult: player.cashedOut.mult, budgetLeft: room.aviBudget });
  }
  if (p === '/api/pool-shot') {
    if (!Pool) return send(res, 500, { error: 'pool-engine-missing' });
    if (room.game !== 'pool' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    if (!room.duel.players.includes(player.id)) return send(res, 400, { error: 'spectator' });
    if (room.duel.turn !== player.id) return send(res, 400, { error: 'not-your-turn' });
    const angle = parseFloat(body.angle);
    const power = Math.max(0.05, Math.min(1, parseFloat(body.power) || 0.5));
    if (!isFinite(angle)) return send(res, 400, { error: 'bad-angle' });
    const opponentId = room.duel.players.find(x => x !== player.id);
    const sim = Pool.simulateShot(room.duel.balls, angle, power);
    const res2 = Pool.resolveShot({ balls: room.duel.balls, groups: room.duel.groups }, player.id, opponentId, sim);
    room.duel.balls = res2.balls;
    room.duel.groups = res2.groups;
    room.duel.seq++;
    room.duel.shots++;
    const pocketedCount = res2.pocketed.length;
    if (pocketedCount) {
      room.duel.pocketedBy[player.id] = (room.duel.pocketedBy[player.id] || 0) + pocketedCount;
      player.score = room.duel.pocketedBy[player.id];
    }
    const result = { seq: room.duel.seq, shooterId: player.id, pocketed: res2.pocketed, foul: res2.foul, reasons: res2.reasons, continueTurn: res2.continueTurn, winnerId: res2.winnerId, assigned: res2.assigned, eightPocketed: res2.eightPocketed };
    room.duel.lastShot = Object.assign({}, result, { frames: sim.frames });
    if (res2.winnerId) {
      const w = room.players.find(x => x.id === res2.winnerId);
      duelFinish(room, w || null, 'pool-8ball');
    } else if (!res2.continueTurn) {
      room.duel.turn = opponentId;
    }
    if (!room.winner && room.duelMode === 'solo' && room.duel.turn === 'CPU') applyCpuPoolTurn(room);
    return send(res, 200, { ok: true, frames: sim.frames, result, duel: poolDuelPublic(room), winner: room.winner });
  }
  if (p === '/api/pool-resign') {
    if (room.game !== 'pool' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    if (!room.duel.players.includes(player.id)) return send(res, 400, { error: 'spectator' });
    const opp = room.players.find(x => x.id !== player.id && room.duel.players.includes(x.id));
    duelFinish(room, opp || (room.duelMode === 'solo' ? cpuWinnerObj(room) : null), 'resign');
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/checkers-move') {
    if (room.game !== 'checkers' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const side = room.duel.sides[player.id];
    if (!side) return send(res, 400, { error: 'spectator' });
    if (room.duel.turn !== player.id) return send(res, 400, { error: 'not-your-turn' });
    const fr = body.from || {}, to = body.to || {};
    const moves = ckLegal(room.duel.board, side, room.duel.mustPiece);
    const mv = moves.find(m => m.from.r === +fr.r && m.from.c === +fr.c && m.to.r === +to.r && m.to.c === +to.c);
    if (!mv) return send(res, 400, { error: 'illegal-move' });
    const res2 = ckApply(room.duel.board, mv);
    room.duel.board = res2.board;
    if (mv.capture) room.duel.captured[side]++;
    room.duel.moves++;
    player.score = room.duel.captured[side];
    player.lines = ckCount(room.duel.board, side);
    const oppSide = side === 'red' ? 'black' : 'red';
    const oppPlayer = room.players.find(x => room.duel.sides[x.id] === oppSide) || (room.duel.sides['CPU'] === oppSide ? { id: 'CPU', name: 'CPU' } : null);
    if (!ckCount(room.duel.board, oppSide)) { duelFinish(room, player, 'checkers'); return send(res, 200, { ok: true, duel: room.duel, winner: room.winner }); }
    if (res2.mustPiece) { room.duel.mustPiece = res2.mustPiece; }
    else {
      room.duel.mustPiece = null;
      room.duel.turn = oppPlayer ? oppPlayer.id : room.duel.turn;
      if (oppPlayer && !ckLegal(room.duel.board, oppSide, null).length) { duelFinish(room, player, 'checkers'); return send(res, 200, { ok: true, duel: room.duel, winner: room.winner }); }
    }
    if (!room.winner && room.duelMode === 'solo' && room.duel.turn === 'CPU') applyCpuCheckersTurn(room);
    return send(res, 200, { ok: true, duel: room.duel, winner: room.winner });
  }
  if (p === '/api/checkers-resign') {
    if (room.game !== 'checkers' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const side = room.duel.sides[player.id];
    if (!side) return send(res, 400, { error: 'spectator' });
    const oppSide = side === 'red' ? 'black' : 'red';
    const oppPlayer = room.players.find(x => room.duel.sides[x.id] === oppSide) || (room.duel.sides['CPU'] === oppSide ? cpuWinnerObj(room) : null);
    duelFinish(room, oppPlayer || null, 'resign');
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/duel-finish') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.game === 'billiards' && room.duel) {
      if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
      const ids = room.duel.players;
      const pa = room.players.find(x => x.id === ids[0]), pb = room.players.find(x => x.id === ids[1]);
      let w = null;
      if (pa && pb) {
        const sa = room.duel.scores[pa.id] || 0, sb = room.duel.scores[pb.id] || 0;
        if (sa > sb) w = pa; else if (sb > sa) w = pb;
      } else if (pa && ids[1] === 'CPU') {
        const sc = room.duel.scores['CPU'] || 0, sa2 = room.duel.scores[pa.id] || 0;
        if (sc > sa2) w = cpuWinnerObj(room); else if (sa2 > sc) w = pa;
      }
      duelFinish(room, w, 'host-ended');
      return send(res, 200, { ok: true, winner: room.winner });
    }
    if (room.game === 'pool' && room.duel) {
      if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
      const ids = room.duel.players;
      const pa = room.players.find(x => x.id === ids[0]), pb = room.players.find(x => x.id === ids[1]);
      let w = null;
      if (!pb && pa && ids[1] === 'CPU') {
        const sc = room.duel.pocketedBy['CPU'] || 0, sa2 = room.duel.pocketedBy[pa.id] || 0;
        if (sc > sa2) w = cpuWinnerObj(room); else if (sa2 > sc) w = pa;
      } else if (pa && pb) {
        const sa = room.duel.pocketedBy[pa.id] || 0, sb = room.duel.pocketedBy[pb.id] || 0;
        if (sa > sb) w = pa; else if (sb > sa) w = pb;
        else {
          const ga = room.duel.groups[pa.id], gb = room.duel.groups[pb.id];
          const ra = ga ? Pool.remaining(room.duel.balls, ga) : 99;
          const rb = gb ? Pool.remaining(room.duel.balls, gb) : 99;
          if (ra < rb) w = pa; else if (rb < ra) w = pb;
        }
      }
      duelFinish(room, w, 'host-ended');
      return send(res, 200, { ok: true, winner: room.winner });
    }
    if (room.game !== 'checkers' || !room.duel) return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
    if (room.duelMode === 'solo') {
      const w = room.duel.captured.black > room.duel.captured.red ? cpuWinnerObj(room) : (room.duel.captured.red > room.duel.captured.black ? room.players[0] : null);
      duelFinish(room, w, 'host-ended');
      return send(res, 200, { ok: true, winner: room.winner });
    }
    const duelists = room.players.filter(x => room.duel.sides[x.id]);
    duelists.sort((a, b) => (ckCount(room.duel.board, room.duel.sides[b.id]) - ckCount(room.duel.board, room.duel.sides[a.id])) || ((b.score || 0) - (a.score || 0)));
    let w = null;
    if (duelists.length >= 2) {
      const a = duelists[0], b = duelists[1];
      const pa = ckCount(room.duel.board, room.duel.sides[a.id]), pb = ckCount(room.duel.board, room.duel.sides[b.id]);
      if (pa > pb || (pa === pb && (a.score || 0) > (b.score || 0))) w = a;
    }
    duelFinish(room, w, 'host-ended');
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/block-score') {
    if (room.game !== 'block' && room.game !== 'snake') return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const elapsed = Math.max(0, (Date.now() - (room.playStartedAt || Date.now())) / 1000);
    const cap = 500 + elapsed * (room.mode === 'classic' ? 120 : 250);
    let score = Math.floor(+body.score || 0);
    if (score < 0) score = 0;
    if (score > cap) score = Math.floor(cap);
    if (score > (player.score || 0)) player.score = score;
    player.lines = Math.max(player.lines || 0, Math.floor(+body.lines || 0));
    if (body.finished) { player.finished = true; player.finishedAt = Date.now(); }
    if (player.score >= (room.target || (room.game === 'snake' ? 25 : 50))) {
      room.status = 'finished';
      room.winner = { playerId: player.id, name: player.name, score: player.score, lines: player.lines, at: Date.now(), reason: 'target' };
      creditPrize(room);
    } else if (room.players.length && room.players.every(x => x.finished)) {
      room.status = 'finished';
      room.winner = blockWinner(room, 'best-score');
      creditPrize(room);
    }
    return send(res, 200, { ok: true, score: player.score, winner: room.winner });
  }
  if (p === '/api/block-finish') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.game !== 'block' && room.game !== 'snake') return send(res, 400, { error: 'not-game' });
    if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
    room.status = 'finished';
    room.winner = blockWinner(room, 'host-ended');
    creditPrize(room);
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/close') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    rooms.delete(room.code);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/reset') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    room.status = 'lobby'; room.called = []; room.winner = null; room.duel = null;
    room.deck = shuffle(Array.from({ length: 75 }, (_, i) => i + 1));
    room.players.forEach(pl => { pl.cards = null; pl.paid = false; pl.claimed = false; pl.tipPaid = false; pl.tipClaimed = false; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'unknown' });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && u.pathname.startsWith('/api/')) return apiGet(u, res);
  if (req.method === 'POST' && u.pathname.startsWith('/api/')) return apiPost(u, req, res);
  return staticFile(u.pathname, res);
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status === 'lobby' && room.players.length >= (room.duelMode === 'solo' ? 1 : 2) && now >= room.startsAt) {
      startRoom(room);
    }
  }
}, 1000);

setInterval(() => {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  for (const [code, r] of rooms) if (r.createdAt < cutoff) rooms.delete(code);
}, 60000);

function startServer() {
  server.listen(PORT, '0.0.0.0', () => console.log('ሰባ ደረጃ ጌም ዞን running on http://0.0.0.0:' + PORT + ((STORE_URL || USE_GIST) ? ' [external wallet store]' : '')));
}
if (STORE_URL || USE_GIST) {
  Promise.race([loadRemoteData(), new Promise(r => setTimeout(r, 9000))]).then(startServer, startServer);
} else {
  startServer();
}
