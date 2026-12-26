/* Block Blast engine — Falling (10x20) + Classic 8x8. Used by solo + online play. */
(function () {
  'use strict';
  const COLORS = ['#22d3ee', '#facc15', '#c084fc', '#4ade80', '#f87171', '#60a5fa', '#fb923c', '#f472b6', '#a3e635', '#f8fafc'];

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function cell(ctx, x, y, s, color, alpha, ghost) {
    ctx.save();
    const r = Math.max(2, s * 0.16);
    if (ghost) { // landing-preview outline blocks (like the reference design)
      ctx.globalAlpha = 0.14; ctx.fillStyle = color;
      rr(ctx, x + 1.5, y + 1.5, s - 3, s - 3, r); ctx.fill();
      ctx.globalAlpha = 0.9; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, s * 0.07);
      rr(ctx, x + 2.5, y + 2.5, s - 5, s - 5, r); ctx.stroke();
      ctx.restore(); return;
    }
    if (alpha != null) ctx.globalAlpha = alpha;
    // glossy 3D block: base + top shine + bottom shade, clipped to rounded block
    rr(ctx, x + 1.5, y + 1.5, s - 3, s - 3, r); ctx.clip();
    ctx.fillStyle = color; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.34)'; ctx.fillRect(x, y, s, s * 0.42);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    rr(ctx, x + s * 0.12, y + s * 0.09, s * 0.36, s * 0.17, s * 0.08); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.20)'; ctx.fillRect(x, y + s * 0.72, s, s * 0.28);
    ctx.restore();
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = Math.max(1, s * 0.04);
    rr(ctx, x + 2, y + 2, s - 4, s - 4, r); ctx.stroke();
    ctx.restore();
  }

  const TET = [
    { m: [[1, 1, 1, 1]], c: 0 },                 // I
    { m: [[1, 1], [1, 1]], c: 1 },                // O
    { m: [[0, 1, 0], [1, 1, 1]], c: 2 },          // T
    { m: [[0, 1, 1], [1, 1, 0]], c: 3 },          // S
    { m: [[1, 1, 0], [0, 1, 1]], c: 4 },          // Z
    { m: [[1, 0, 0], [1, 1, 1]], c: 5 },          // J
    { m: [[0, 0, 1], [1, 1, 1]], c: 6 }           // L
  ];
  function rot(m) { return m[0].map((_, i) => m.map(r => r[i]).reverse()); }

  /* ---------------- Falling ---------------- */
  function Falling(canvas, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.W = 10; this.H = 20; this.cell = canvas.width / this.W;
    this.target = (opts && opts.target) || 50;
    this.onScore = (opts && opts.onScore) || function () {};
    this.onEnd = (opts && opts.onEnd) || function () {};
    this.nextCv = opts && opts.nextCanvas;
    this.reset();
    this.bindTouch();
  }
  Falling.prototype.bindTouch = function () {
    if (!this.cv.addEventListener) return;
    const self = this;
    let sx = 0, sy = 0, st = 0, moved = false;
    this.cv.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; st = Date.now(); moved = false; });
    this.cv.addEventListener('pointermove', e => {
      if (!self.cur || self.over || self.reached) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 18) { self.move(dx > 0 ? 1 : -1); sx = e.clientX; moved = true; }
      else if (dy > 26) { self.stepDown(true); sy = e.clientY; moved = true; }
    });
    this.cv.addEventListener('pointerup', e => {
      if (!self.cur || self.over || self.reached) return;
      const dy = e.clientY - sy;
      if (dy > 70) self.hardDrop();
      else if (!moved && Date.now() - st < 350 && Math.hypot(e.clientX - sx, e.clientY - sy) < 14) self.rotate();
    });
  };
  Falling.prototype.reset = function () {
    this.grid = Array.from({ length: this.H }, () => Array(this.W).fill(0));
    this.score = 0; this.lines = 0; this.over = false; this.reached = false; this.running = false;
    this.bag = []; this.cur = null; this.next = this.drawPiece();
    this.last = 0; this.acc = 0; this.paused = false;
    this.stats = { single: 0, double: 0, triple: 0, tetris: 0, dropPts: 0, pieces: 0, lastPts: 0, lastDesc: '' };
  };
  Falling.prototype.drawPiece = function () {
    if (!this.bag.length) {
      this.bag = TET.map((_, i) => i).sort(() => Math.random() - 0.5);
    }
    const t = TET[this.bag.pop()];
    return { type: t, m: t.m.map(r => r.slice()), x: 3, y: t.m.length === 1 ? -1 : -1 };
  };
  Falling.prototype.spawn = function () {
    this.cur = this.next; this.next = this.drawPiece();
    this.cur.x = Math.floor((this.W - this.cur.m[0].length) / 2);
    this.cur.y = this.cur.m.length === 1 ? -1 : 0;
    if (this.collide(this.cur.m, this.cur.x, this.cur.y)) { this.end(false); }
    this.drawNext();
  };
  Falling.prototype.collide = function (m, px, py) {
    for (let r = 0; r < m.length; r++) for (let c = 0; c < m[r].length; c++) {
      if (!m[r][c]) continue;
      const x = px + c, y = py + r;
      if (x < 0 || x >= this.W || y >= this.H) return true;
      if (y >= 0 && this.grid[y][x]) return true;
    }
    return false;
  };
  Falling.prototype.level = function () { return Math.floor(this.lines / 6); };
  Falling.prototype.dropMs = function () { return Math.max(70, 430 - this.level() * 35); }; // fast from the start — 50 lines is a real challenge
  Falling.prototype.start = function () {
    if (this.running) return;
    this.running = true;
    this.spawn();
    this.last = performance.now();
    const step = (t) => {
      if (!this.running) return;
      const dt = t - this.last; this.last = t;
      if (!this.over && !this.reached && !this.paused) {
        this.acc += dt;
        while (this.acc >= this.dropMs()) { this.acc -= this.dropMs(); this.stepDown(false); if (this.over || this.reached) break; }
      } // standard gravity: piece drops exactly 1 cell per tick
      this.draw();
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  };
  Falling.prototype.destroy = function () { this.running = false; if (this.raf) cancelAnimationFrame(this.raf); };
  Falling.prototype.setPaused = function (p) {
    this.paused = !!p;
    if (!this.paused) { this.last = performance.now(); this.acc = 0; }
    this.draw();
  };
  Falling.prototype.end = function (reached) {
    if (this.over || this.reached) return;
    this.reached = !!reached; this.over = !reached;
    this.onScore(this.score, this.lines, true, reached, this.stats);
    this.onEnd(reached, this.score, this.lines);
  };
  Falling.prototype.stepDown = function (soft) {
    if (!this.cur || this.over || this.reached || this.paused) return;
    if (!this.collide(this.cur.m, this.cur.x, this.cur.y + 1)) {
      this.cur.y++;
      if (soft) { this.onScore(this.score, this.lines, false, false, this.stats); }
    } else this.lock();
  };
  Falling.prototype.lock = function () {
    const m = this.cur.m, col = this.cur.type.c + 1;
    for (let r = 0; r < m.length; r++) for (let c = 0; c < m[r].length; c++) {
      if (!m[r][c]) continue;
      const y = this.cur.y + r, x = this.cur.x + c;
      if (y < 0) { this.end(false); return; }
      this.grid[y][x] = col;
    }
    this.stats.pieces++;
    const full = [];
    for (let y = 0; y < this.H; y++) if (this.grid[y].every(v => v)) full.push(y);
    if (full.length) {
      const pts = full.length; // score = lines cleared: single line = 1 point
      this.score += pts; this.lines += full.length;
      if (full.length === 1) this.stats.single++;
      else if (full.length === 2) this.stats.double++;
      else if (full.length === 3) this.stats.triple++;
      else if (full.length >= 4) this.stats.tetris++;
      this.stats.lastPts = pts;
      this.stats.lastDesc = ['', 'Single line', 'Double line', 'Triple line', 'TETRIS!'][Math.min(4, full.length)];
      this.grid = this.grid.filter((_, y) => full.indexOf(y) < 0);
      while (this.grid.length < this.H) this.grid.unshift(Array(this.W).fill(0));
    }
    this.onScore(this.score, this.lines, false, false, this.stats);
    if (this.score >= this.target) { this.end(true); return; }
    this.spawn();
  };
  Falling.prototype.move = function (dx) { if (this.paused) return; if (this.cur && !this.collide(this.cur.m, this.cur.x + dx, this.cur.y)) this.cur.x += dx; };
  Falling.prototype.rotate = function () {
    if (!this.cur || this.paused) return;
    const rm = rot(this.cur.m);
    const kicks = [0, -1, 1, -2, 2];
    for (const k of kicks) if (!this.collide(rm, this.cur.x + k, this.cur.y)) { this.cur.m = rm; this.cur.x += k; return; }
  };
  Falling.prototype.hardDrop = function () {
    if (!this.cur || this.paused) return;
    let n = 0;
    while (!this.collide(this.cur.m, this.cur.x, this.cur.y + 1)) { this.cur.y++; n++; }
    this.lock(); // drops give no points — score is lines only
  };
  Falling.prototype.ghostY = function () {
    let y = this.cur.y;
    while (!this.collide(this.cur.m, this.cur.x, y + 1)) y++;
    return y;
  };
  Falling.prototype.drawNext = function () {
    if (!this.nextCv) return;
    const ctx = this.nextCv.getContext('2d');
    const s = this.nextCv.width / 4;
    ctx.clearRect(0, 0, this.nextCv.width, this.nextCv.height);
    const m = this.next.m;
    const ox = (4 - m[0].length) * s / 2, oy = (2 - m.length) * s / 2 + s * 0.4;
    for (let r = 0; r < m.length; r++) for (let c = 0; c < m[r].length; c++)
      if (m[r][c]) cell(ctx, ox + c * s, oy + r * s, s, COLORS[this.next.type.c], 1);
  };
  Falling.prototype.draw = function () {
    const ctx = this.ctx, s = this.cell;
    ctx.fillStyle = '#14263c';
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    for (let x = 1; x < this.W; x++) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, this.cv.height); ctx.stroke(); }
    for (let y = 1; y < this.H; y++) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(this.cv.width, y * s); ctx.stroke(); }
    for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++)
      if (this.grid[y][x]) cell(ctx, x * s, y * s, s, COLORS[this.grid[y][x] - 1], 1);
    if (this.cur && !this.over && !this.reached) {
      const gy = this.ghostY();
      if (gy !== this.cur.y) for (let r = 0; r < this.cur.m.length; r++) for (let c = 0; c < this.cur.m[r].length; c++)
        if (this.cur.m[r][c]) cell(ctx, (this.cur.x + c) * s, (gy + r) * s, s, COLORS[this.cur.type.c], 0.22, true);
      for (let r = 0; r < this.cur.m.length; r++) for (let c = 0; c < this.cur.m[r].length; c++)
        if (this.cur.m[r][c] && this.cur.y + r >= 0) cell(ctx, (this.cur.x + c) * s, (this.cur.y + r) * s, s, COLORS[this.cur.type.c], 1);
    }
  };

  /* ---------------- Classic 8x8 ---------------- */
  const SHAPES = [
    [[0]], [[0, 0]], [[0, 0, 0]], [[0, 0, 0, 0]],
    [[0], [0]], [[0], [0], [0]], [[0], [0], [0], [0]],
    [[0, 0], [0, 0]], [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    [[0, 0], [0, 0]], [[1, 0], [1, 1]], [[0, 1], [1, 1]], [[1, 1], [1, 0]], [[1, 1], [0, 1]],
    [[1, 0, 0], [1, 1, 1]], [[0, 0, 1], [1, 1, 1]], [[1, 1, 1], [1, 0, 0]], [[1, 1, 1], [0, 0, 1]],
    [[0, 1, 0], [1, 1, 1]], [[1, 1, 1], [0, 1, 0]],
    [[0, 1, 1], [1, 1, 0]], [[1, 1, 0], [0, 1, 1]],
    [[1, 0], [1, 0], [1, 1]], [[0, 1], [0, 1], [1, 1]], [[1, 1], [0, 1], [0, 1]], [[1, 1], [1, 0], [1, 0]],
    [[1, 1, 1]], [[1], [1], [1]]
  ].map((cells, i) => {
    // normalize: cells given, 1 means filled (early entries use 0 as filled marker for lines/squares)
    return { cells, c: i % 9 };
  });
  // shapes defined with 0/1 both meaning filled in the lists above; normalize bbox
  SHAPES.forEach(sh => {
    const rows = sh.cells.length;
    const hasOnes = sh.cells.some(row => row.some(v => v === 1));
    const filled = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < sh.cells[r].length; c++)
      if (!hasOnes || sh.cells[r][c] === 1) filled.push([r, c]);
    // trim empty border rows/cols so anchoring matches the visible shape
    const minR = Math.min.apply(null, filled.map(f => f[0])), minC = Math.min.apply(null, filled.map(f => f[1]));
    sh.filled = filled.map(f => [f[0] - minR, f[1] - minC]);
    sh.h = Math.max.apply(null, filled.map(f => f[0])) + 1;
    sh.w = Math.max.apply(null, filled.map(f => f[1])) + 1;
  });

  function Classic(canvas, trayEl, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.trayEl = trayEl;
    this.N = 8; this.cell = canvas.width / this.N;
    this.target = (opts && opts.target) || 50;
    this.onScore = (opts && opts.onScore) || function () {};
    this.onEnd = (opts && opts.onEnd) || function () {};
    this.reset();
    this.bindPointer();
  }
  Classic.prototype.reset = function () {
    this.grid = Array.from({ length: this.N }, () => Array(this.N).fill(0));
    this.score = 0; this.lines = 0; this.streak = 0;
    this.stats = { pieces: 0, perfect: 0, streak: 0, lastPts: 0, lastDesc: '' };
    this.over = false; this.reached = false; this.started = false;
    this.tray = [this.rand(), this.rand(), this.rand()];
    this.sel = 0; this.preview = null;
    this.renderTray();
  };
  Classic.prototype.rand = function () {
    const sh = SHAPES[Math.floor(Math.random() * SHAPES.length)];
    return { cells: sh.cells, c: sh.c, filled: sh.filled.map(f => f.slice()), h: sh.h, w: sh.w };
  };
  Classic.prototype.rotateSel = function (idx) {
    const sh = this.tray[idx];
    if (!sh) return;
    sh.filled = sh.filled.map(f => [f[1], sh.h - 1 - f[0]]);
    const t = sh.h; sh.h = sh.w; sh.w = t;
  };
  Classic.prototype.start = function () { this.started = true; this.draw(); };
  Classic.prototype.destroy = function () { this.started = false; };
  Classic.prototype.canPlace = function (sh, ar, ac) {
    if (ar < 0 || ac < 0 || ar + sh.h > this.N || ac + sh.w > this.N) return false;
    for (const f of sh.filled) if (this.grid[ar + f[0]][ac + f[1]]) return false;
    return true;
  };
  Classic.prototype.fitsAnywhere = function (sh) {
    for (let r = 0; r + sh.h <= this.N; r++) for (let c = 0; c + sh.w <= this.N; c++)
      if (this.canPlace(sh, r, c)) return true;
    return false;
  };
  Classic.prototype.checkOver = function () {
    const anyLeft = this.tray.some(sh => sh && this.fitsAnywhere(sh));
    if (!anyLeft && !this.over && !this.reached) {
      this.over = true;
      this.onScore(this.score, this.lines, true, false, this.stats);
      this.onEnd(false, this.score, this.lines);
    }
  };
  Classic.prototype.endReached = function () {
    if (this.reached) return;
    this.reached = true;
    this.onScore(this.score, this.lines, true, true, this.stats);
    this.onEnd(true, this.score, this.lines);
  };
  Classic.prototype.place = function (idx, ar, ac) {
    const sh = this.tray[idx];
    if (!sh || !this.canPlace(sh, ar, ac)) return false;
    for (const f of sh.filled) this.grid[ar + f[0]][ac + f[1]] = sh.c + 1;
    let pts = 0; // score = lines cleared (1 point per line)
    // full rows + columns clear together
    const rows = [], cols = [];
    for (let r = 0; r < this.N; r++) if (this.grid[r].every(v => v)) rows.push(r);
    for (let c = 0; c < this.N; c++) { let ok = true; for (let r = 0; r < this.N; r++) if (!this.grid[r][c]) { ok = false; break; } if (ok) cols.push(c); }
    const n = rows.length + cols.length;
    let perfectClear = false;
    if (n > 0) {
      this.streak = Math.min(this.streak + 1, 2);
      pts = n; // 1 point per cleared row/column
      this.lines += n;
      const dead = new Set();
      rows.forEach(r => { for (let c = 0; c < this.N; c++) dead.add(r * this.N + c); });
      cols.forEach(c => { for (let r = 0; r < this.N; r++) dead.add(r * this.N + c); });
      dead.forEach(k => { this.grid[Math.floor(k / this.N)][k % this.N] = 0; });
      if (this.grid.every(row => row.every(v => !v))) { perfectClear = true; } // perfect clear (no bonus points)
    } else this.streak = 0;
    this.score += pts;
    this.stats.pieces++;
    if (perfectClear) this.stats.perfect++;
    this.stats.streak = this.streak;
    this.stats.lastPts = pts;
    this.stats.lastDesc = sh.filled.length + ' blocks' + (n > 0 ? ' · ' + n + ' line' + (n > 1 ? 's' : '') + ' ×' + this.streak + ' streak' : '') + (perfectClear ? ' · PERFECT!' : '');
    this.tray[idx] = null;
    if (this.tray.every(t => !t)) this.tray = [this.rand(), this.rand(), this.rand()];
    this.sel = this.tray.findIndex(t => t);
    this.preview = null;
    this.renderTray(); this.draw();
    this.onScore(this.score, this.lines, false, false, this.stats);
    if (this.score >= this.target) { this.endReached(); return true; }
    this.checkOver();
    return true;
  };
  Classic.prototype.cellFromClient = function (clientX, clientY) {
    const rect = this.cv.getBoundingClientRect();
    const x = (clientX - rect.left) * (this.cv.width / rect.width);
    const y = (clientY - rect.top) * (this.cv.height / rect.height);
    return { r: Math.floor(y / this.cell), c: Math.floor(x / this.cell) };
  };
  Classic.prototype.anchorCell = function (e, sh) {
    // piece is anchored by its CENTRE on the finger, not its top-left corner
    const p = (e && e.clientX != null) ? this.cellFromClient(e.clientX, e.clientY) : this.cellFromEvent(e);
    const s2 = sh || this.tray[this.sel];
    if (!s2) return p;
    return { r: p.r - Math.floor((s2.h - 1) / 2), c: p.c - Math.floor((s2.w - 1) / 2) };
  };
  Classic.prototype.renderTray = function () {
    if (!this.trayEl) return;
    const self = this;
    this.trayEl.innerHTML = '';
    this.tray.forEach((sh, i) => {
      const d = document.createElement('div');
      d.className = 'tray-piece' + (i === self.sel && sh ? ' sel' : '') + (sh ? '' : ' used');
      const cv = document.createElement('canvas');
      cv.width = 120; cv.height = 120;
      const ctx = cv.getContext('2d');
      if (sh) {
        const s = Math.min(104 / sh.w, 104 / sh.h);
        const ox = (120 - sh.w * s) / 2, oy = (120 - sh.h * s) / 2;
        sh.filled.forEach(f => cell(ctx, ox + f[1] * s, oy + f[0] * s, s, COLORS[sh.c], 1));
      }
      d.appendChild(cv);
      d.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!sh || !self.started || self.over || self.reached) return;
        const wasSel = self.sel === i;
        const sx = e.clientX, sy = e.clientY;
        let dragged = false;
        self.sel = i;
        function mv(ev) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) dragged = true;
          if (dragged && self.tray[i]) { self.preview = self.anchorCell(ev, self.tray[i]); self.draw(); }
        }
        function up(ev) {
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          if (dragged) {
            const rect = self.cv.getBoundingClientRect();
            if (ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom && self.tray[i]) {
              const p = self.anchorCell(ev, self.tray[i]);
              self.place(i, p.r, p.c);
            }
            self.preview = null;
          } else {
            if (wasSel) self.rotateSel(i);
            self.sel = i;
          }
          self.renderTray(); self.draw();
        }
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      });
      this.trayEl.appendChild(d);
    });
  };
  Classic.prototype.draw = function () {
    const ctx = this.ctx, s = this.cell;
    ctx.fillStyle = '#14263c';
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    for (let i = 1; i < this.N; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, this.cv.height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(this.cv.width, i * s); ctx.stroke();
    }
    for (let y = 0; y < this.N; y++) for (let x = 0; x < this.N; x++)
      if (this.grid[y][x]) cell(ctx, x * s, y * s, s, COLORS[this.grid[y][x] - 1], 1);
    if (this.preview && this.tray[this.sel] && !this.over && !this.reached) {
      const sh = this.tray[this.sel], ok = this.canPlace(sh, this.preview.r, this.preview.c);
      sh.filled.forEach(f => {
        const rr2 = this.preview.r + f[0], cc2 = this.preview.c + f[1];
        if (rr2 >= 0 && rr2 < this.N && cc2 >= 0 && cc2 < this.N && !this.grid[rr2][cc2])
          cell(ctx, cc2 * s, rr2 * s, s, ok ? COLORS[sh.c] : '#ef4444', ok ? 0.55 : 0.8);
      });
    }
  };
  Classic.prototype.cellFromEvent = function (e) {
    const rect = this.cv.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (this.cv.width / rect.width);
    const y = (e.clientY - rect.top) * (this.cv.height / rect.height);
    return { r: Math.floor(y / this.cell), c: Math.floor(x / this.cell) };
  };
  Classic.prototype.bindPointer = function () {
    const self = this;
    this._down = function (e) {
      e.preventDefault();
      if (!self.started || self.over || self.reached || !self.tray[self.sel]) return;
      self.preview = self.anchorCell(e);
      self.draw();
    };
    this._move = function (e) {
      if (!self.started || self.over || self.reached) return;
      const p = self.anchorCell(e);
      if (!self.preview || p.r !== self.preview.r || p.c !== self.preview.c) { self.preview = p; self.draw(); }
    };
    this._up = function (e) {
      if (!self.started || self.over || self.reached || !self.tray[self.sel]) return;
      const p = self.anchorCell(e);
      self.place(self.sel, p.r, p.c);
      self.draw();
    };
    this.cv.addEventListener('pointerdown', this._down);
    this.cv.addEventListener('pointermove', this._move);
    this.cv.addEventListener('pointerup', this._up);
  };

  window.BlockFall = Falling;
  window.BlockClassic = Classic;
})();
