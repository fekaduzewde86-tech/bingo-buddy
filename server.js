// Bingo Buddy — business edition server
// Pure Node.js, no dependencies. Serves static pages + room API.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
// Supports two layouts: normal (public/ folder) and flat (phone-upload deploy, files at root)
const PUBLIC = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname;
const SERVE_DENY = ['server.js', 'test-flow.js', 'package.json', 'render.yaml', 'Procfile', 'README.md', 'bingo-buddy.zip', 'cloudflared'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const rooms = new Map();

// Merchant collection details (shown to players in paid rooms)
const PAYMENT = { telebirr: '0956202120', cbe: '1000187206158' };

/* ---------- helpers ---------- */
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function key() { return crypto.randomBytes(9).toString('hex'); }

// One bingo card: 25 numbers. Index 12 is the FREE space.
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

function createRoom({ pattern = 'line', entryFee = 20, prizeShare = 0, tipEnabled = true, tipAmount = 2, name = '', hostName = '', waitSec = 60, game = 'bingo', mode = 'falling', target = 0 } = {}) {
  let code;
  do { code = genCode(); } while (rooms.has(code));
  const room = {
    code, hostKey: key(), pattern, payment: PAYMENT,
    game: game === 'block' ? 'block' : 'bingo',
    mode: mode === 'classic' ? 'classic' : 'falling',
    target: Math.min(50000, Math.max(500, +target || 10000)),
    playStartedAt: 0,
    name: String(name).trim().slice(0, 40),
    hostName: String(hostName).trim().slice(0, 20),
    waitSec: Math.max(0, +waitSec || 0),
    startsAt: Date.now() + Math.max(0, +waitSec || 0) * 1000,
    entryFee: Math.max(0, +entryFee || 0),
    prizeShare: Math.min(100, Math.max(10, +prizeShare || (game === 'block' ? 50 : 80))), // bingo: winner 80% (host 20%) | block: winner 50% (host 50%)
    tipEnabled: tipEnabled !== false,
    tipAmount: Math.max(0, +tipAmount || 0),
    players: [], deck: shuffle(Array.from({ length: 75 }, (_, i) => i + 1)),
    called: [], status: 'lobby', winner: null, createdAt: Date.now()
  };
  rooms.set(code, room);
  return room;
}

function publicRoom(room, playerId) {
  const base = {
    code: room.code, name: room.name, hostName: room.hostName,
    pattern: room.pattern, game: room.game || 'bingo', mode: room.mode || 'falling', target: room.target || 0,
    entryFee: room.entryFee, prizeShare: room.prizeShare,
    status: room.status, called: room.called,
    current: room.called.length ? room.called[room.called.length - 1] : null,
    players: room.players.map(p => ({
      id: p.id, name: p.name,
      paid: !!p.paid, claimed: !!p.claimed, score: p.score || 0, lines: p.lines || 0, finished: !!p.finished,
      tipPaid: !!p.tipPaid, tipClaimed: !!p.tipClaimed
    })),
    winner: room.winner,
    tipEnabled: room.tipEnabled, tipAmount: room.tipAmount,
    startsAt: room.startsAt, waitSec: room.waitSec,
    payment: PAYMENT
  };
  // prize pool = verified entry fees + verified optional support
  const money = room.players.reduce((s, p) =>
    s + (p.paid ? room.entryFee : 0) + (p.tipPaid ? room.tipAmount : 0), 0);
  base.prizePool = Math.round(money * room.prizeShare / 100);
  if (playerId) {
    const p = room.players.find(x => x.id === playerId);
    if (p) base.you = {
      id: p.id, name: p.name, cards: p.cards,
      paid: !!p.paid, claimed: !!p.claimed, score: p.score || 0, lines: p.lines || 0, finished: !!p.finished,
      tipPaid: !!p.tipPaid, tipClaimed: !!p.tipClaimed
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
  return { ok: true, winner: room.winner };
}

/* ---------- room start (bingo cards or block scores) ---------- */
function startRoom(room) {
  room.winner = null; room.status = 'playing'; room.playStartedAt = Date.now();
  if (room.game === 'block') {
    room.players.forEach(pl => { pl.cards = null; pl.score = 0; pl.lines = 0; pl.finished = false; pl.finishedAt = 0; });
    return;
  }
  room.deck = shuffle(Array.from({ length: 75 }, (_, i) => i + 1));
  room.called = [];
  room.players.forEach(pl => {
    pl.cards = [buildCard(), buildCard()];
    if (pl.paid) pl.cards.push(buildCard());   // paid bingo players get a bonus card
  });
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
    req.on('data', c => { d += c; if (d.length > 1e5) req.destroy(); });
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
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  });
}

async function apiGet(u, res) {
  if (u.pathname === '/api/lobby') {
    const list = [...rooms.values()]
      .filter(r => r.status !== 'finished')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map(r => {
        const money = r.players.reduce((s, p) => s + (p.paid ? r.entryFee : 0) + (p.tipPaid ? r.tipAmount : 0), 0);
        return {
          code: r.code, name: r.name, hostName: r.hostName, pattern: r.pattern, game: r.game || 'bingo', mode: r.mode || 'falling', target: r.target || 0,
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

  if (p === '/api/create') {
    const room = createRoom(body);
    return send(res, 200, { code: room.code, hostKey: room.hostKey });
  }

  const room = rooms.get(body.code);
  if (!room) return send(res, 404, { error: 'room-not-found' });

  if (p === '/api/join') {
    const name = (body.name || '').trim().slice(0, 20);
    if (!name) return send(res, 400, { error: 'name-required' });
    if (room.status !== 'lobby') return send(res, 400, { error: 'already-started' });
    const player = { id: key().slice(0, 10), name, cards: null, paid: false, claimed: false, tipPaid: false, tipClaimed: false, score: 0, lines: 0, finished: false, finishedAt: 0 };
    room.players.push(player);
    return send(res, 200, { playerId: player.id, room: publicRoom(room, player.id) });
  }
  if (p === '/api/start') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.players.length < 2) return send(res, 400, { error: 'need-two-players' });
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
    // player claims they paid — stays unverified until the host confirms
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    player.claimed = true;
    return send(res, 200, { ok: true, claimed: true });
  }
  if (p === '/api/verify') {
    // host (or trusted verifier) manually confirms the money arrived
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
    // player optionally supports the prize — claimed, awaiting host verification
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    player.tipClaimed = true;
    return send(res, 200, { ok: true, tipClaimed: true });
  }
  if (p === '/api/verify-tip') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    player.tipPaid = !!body.paid;
    return send(res, 200, { ok: true, tipPaid: player.tipPaid });
  }
  if (p === '/api/block-score') {
    if (room.game !== 'block') return send(res, 400, { error: 'not-block' });
    if (room.status !== 'playing' || room.winner) return send(res, 400, { error: 'not-playing' });
    const player = room.players.find(x => x.id === body.playerId);
    if (!player) return send(res, 404, { error: 'player-not-found' });
    const elapsed = Math.max(0, (Date.now() - (room.playStartedAt || Date.now())) / 1000);
    const cap = 500 + elapsed * (room.mode === 'classic' ? 120 : 250); // generous anti-cheat ceiling; host still verifies winner payout manually
    let score = Math.floor(+body.score || 0);
    if (score < 0) score = 0;
    if (score > cap) score = Math.floor(cap);
    if (score > (player.score || 0)) player.score = score;
    player.lines = Math.max(player.lines || 0, Math.floor(+body.lines || 0));
    if (body.finished) { player.finished = true; player.finishedAt = Date.now(); }
    if (player.score >= (room.target || 10000)) {
      room.status = 'finished';
      room.winner = { playerId: player.id, name: player.name, score: player.score, lines: player.lines, at: Date.now(), reason: 'target' };
    } else if (room.players.length && room.players.every(x => x.finished)) {
      room.status = 'finished';
      room.winner = blockWinner(room, 'best-score');
    }
    return send(res, 200, { ok: true, score: player.score, winner: room.winner });
  }
  if (p === '/api/block-finish') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    if (room.game !== 'block') return send(res, 400, { error: 'not-block' });
    if (room.status !== 'playing') return send(res, 400, { error: 'not-playing' });
    room.status = 'finished';
    room.winner = blockWinner(room, 'host-ended');
    return send(res, 200, { ok: true, winner: room.winner });
  }
  if (p === '/api/close') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    rooms.delete(room.code);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/reset') {
    if (room.hostKey !== body.hostKey) return send(res, 403, { error: 'bad-host' });
    room.status = 'lobby'; room.called = []; room.winner = null;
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

// auto-start: when the countdown ends and at least 2 players are in, the game begins
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status === 'lobby' && room.players.length >= 2 && now >= room.startsAt) {
      startRoom(room);
    }
  }
}, 1000);

// clean up rooms older than 3 hours
setInterval(() => {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  for (const [code, r] of rooms) if (r.createdAt < cutoff) rooms.delete(code);
}, 60000);

server.listen(PORT, '0.0.0.0', () => console.log('Bingo Buddy running on http://0.0.0.0:' + PORT));
