/* Snake engine — standard tick movement (1 cell per tick), score = foods eaten. Solo + online. */
(function () {
  'use strict';
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function seg(ctx, x, y, s, color, head) {
    ctx.save();
    rr(ctx, x + 1, y + 1, s - 2, s - 2, Math.max(2, s * 0.28));
    ctx.clip();
    ctx.fillStyle = color; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.30)'; ctx.fillRect(x, y, s, s * 0.42);
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(x, y + s * 0.74, s, s * 0.26);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = Math.max(1, s * 0.05);
    rr(ctx, x + 1.5, y + 1.5, s - 3, s - 3, Math.max(2, s * 0.28)); ctx.stroke();
    ctx.restore();
    if (head) { // eyes look in the travel direction
      ctx.fillStyle = '#fff';
      const e1 = head.e1, e2 = head.e2;
      ctx.beginPath(); ctx.arc(x + e1[0] * s, y + e1[1] * s, s * 0.11, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + e2[0] * s, y + e2[1] * s, s * 0.11, 0, 7); ctx.fill();
      ctx.fillStyle = '#10233a';
      ctx.beginPath(); ctx.arc(x + e1[0] * s + head.dx * s * 0.04, y + e1[1] * s + head.dy * s * 0.04, s * 0.055, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + e2[0] * s + head.dx * s * 0.04, y + e2[1] * s + head.dy * s * 0.04, s * 0.055, 0, 7); ctx.fill();
    }
  }

  function Snake(canvas, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.N = 20; this.cell = canvas.width / this.N;
    this.target = (opts && opts.target) || 25;
    this.onScore = (opts && opts.onScore) || function () {};
    this.onEnd = (opts && opts.onEnd) || function () {};
    this.reset();
    this.bindTouch();
  }
  Snake.prototype.reset = function () {
    this.snake = [{ x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
    this.dir = { x: 1, y: 0 }; this.nextDir = { x: 1, y: 0 };
    this.foods = 0; this.over = false; this.reached = false; this.running = false;
    this.paused = false; this.acc = 0; this.last = 0; this.dirty = true;
    this.placeFood();
  };
  Snake.prototype.tickMs = function () { return Math.max(75, 170 - this.foods * 4); };
  Snake.prototype.placeFood = function () {
    const occ = {};
    this.snake.forEach(p => { occ[p.x + ',' + p.y] = 1; });
    const empty = [];
    for (let y = 0; y < this.N; y++) for (let x = 0; x < this.N; x++)
      if (!occ[x + ',' + y]) empty.push({ x, y });
    this.food = empty.length ? empty[Math.floor(Math.random() * empty.length)] : null;
    if (!this.food) this.end(true); // board completely filled — legendary run
  };
  Snake.prototype.start = function () {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.dirty = true;
    const stepFn = (t) => {
      if (!this.running) return;
      const dt = t - this.last; this.last = t;
      if (!this.over && !this.reached && !this.paused) {
        this.acc += dt;
        while (this.acc >= this.tickMs()) { this.acc -= this.tickMs(); this.step(); if (this.over || this.reached) break; }
      }
      if (this.dirty) { this.draw(); this.dirty = false; }
      this.raf = requestAnimationFrame(stepFn);
    };
    this.raf = requestAnimationFrame(stepFn);
  };
  Snake.prototype.destroy = function () { this.running = false; if (this.raf) cancelAnimationFrame(this.raf); };
  Snake.prototype.setPaused = function (p) { this.paused = !!p; this.dirty = true; };
  Snake.prototype.setDir = function (dx, dy) {
    if (this.over || this.reached || this.paused) return;
    if (dx === -this.nextDir.x && dy === -this.nextDir.y) return; // no reversing into yourself
    if (dx !== this.nextDir.x || dy !== this.nextDir.y) { this.nextDir = { x: dx, y: dy }; this.dirty = true; }
  };
  Snake.prototype.end = function (reached) {
    if (this.over || this.reached) return;
    this.reached = !!reached; this.over = !reached;
    this.dirty = true;
    this.onScore(this.foods, this.snake.length, true, reached);
    this.onEnd(reached, this.foods, this.snake.length);
  };
  Snake.prototype.step = function () {
    this.dir = this.nextDir;
    const head = { x: this.snake[0].x + this.dir.x, y: this.snake[0].y + this.dir.y };
    const eating = this.food && head.x === this.food.x && head.y === this.food.y;
    if (head.x < 0 || head.x >= this.N || head.y < 0 || head.y >= this.N) { this.end(false); return; }
    const body = eating ? this.snake : this.snake.slice(0, -1); // tail cell frees up unless growing
    if (body.some(p => p.x === head.x && p.y === head.y)) { this.end(false); return; }
    this.snake.unshift(head);
    if (eating) {
      this.foods++;
      this.onScore(this.foods, this.snake.length, false, false);
      if (this.foods >= this.target) { this.dirty = true; this.end(true); return; }
      this.placeFood();
    } else this.snake.pop();
    this.dirty = true;
  };
  Snake.prototype.draw = function () {
    const ctx = this.ctx, s = this.cell;
    ctx.fillStyle = '#14263c';
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < this.N; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, this.cv.height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(this.cv.width, i * s); ctx.stroke();
    }
    if (this.food) { // glossy apple
      const cx = (this.food.x + 0.5) * s, cy = (this.food.y + 0.55) * s, r = s * 0.36;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.arc(cx - r * 0.35, cy - r * 0.35, r * 0.28, 0, 7); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = Math.max(1.5, s * 0.07);
      ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.8); ctx.lineTo(cx + r * 0.25, cy - r * 1.35); ctx.stroke();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath(); ctx.ellipse(cx + r * 0.55, cy - r * 1.25, r * 0.4, r * 0.2, -0.5, 0, 7); ctx.fill();
    }
    // tail → head so the head draws on top
    for (let i = this.snake.length - 1; i >= 0; i--) {
      const p = this.snake[i];
      if (i === 0) {
        const dx = this.dir.x, dy = this.dir.y;
        const px = -dy, py = dx; // perpendicular
        const fwd = 0.68, side = 0.26;
        seg(ctx, p.x * s, p.y * s, s, '#16a34a', {
          dx, dy,
          e1: [0.5 + dx * fwd * 0.4 + px * side, 0.5 + dy * fwd * 0.4 + py * side],
          e2: [0.5 + dx * fwd * 0.4 - px * side, 0.5 + dy * fwd * 0.4 - py * side]
        });
      } else {
        const shade = i % 2 === 0 ? '#22c55e' : '#4ade80';
        seg(ctx, p.x * s, p.y * s, s, shade, null);
      }
    }
  };
  Snake.prototype.bindTouch = function () {
    if (!this.cv.addEventListener) return;
    const self = this;
    let sx = 0, sy = 0;
    this.cv.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
    this.cv.addEventListener('pointermove', e => {
      if (self.over || self.reached || self.paused) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
      if (Math.abs(dx) > Math.abs(dy)) { self.setDir(dx > 0 ? 1 : -1, 0); sx = e.clientX; }
      else { self.setDir(0, dy > 0 ? 1 : -1); sy = e.clientY; }
    });
  };

  window.SnakeGame = Snake;
})();
