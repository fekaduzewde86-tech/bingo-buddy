/* 🎱 Billiards (carom) engine — shared by browser and server.
   Table 100x50, no pockets. Balls: 0 = white cue (player 1), 1 = yellow cue (player 2), 2 = red.
   A shot scores 1 point ("carom") when all three balls make contact in one shot
   (the cue touches both others, in any order — a chain through a cushion counts too). */
(function (global) {
  const W = 100, H = 50, R = 1.7;
  const FRICTION = 0.98, STOP = 0.03, MAXTICKS = 1200;
  function initialBalls() {
    return [
      { id: 0, x: 25, y: 25, pocketed: false }, // white cue
      { id: 1, x: 75, y: 38, pocketed: false }, // yellow cue
      { id: 2, x: 70, y: 15, pocketed: false }  // red
    ];
  }
  function byId(balls, id) { return balls.find(b => b.id === id); }

  function simulateShot(ballsIn, cueId, angle, power) {
    const balls = ballsIn.map(b => ({ id: b.id, x: b.x, y: b.y, pocketed: false, vx: 0, vy: 0 }));
    const cue = byId(balls, cueId);
    const speed = 0.6 + Math.max(0.05, Math.min(1, power || 0.5)) * 3.3;
    cue.vx = Math.cos(angle) * speed; cue.vy = Math.sin(angle) * speed;
    const contacts = []; // ordered unique ids the cue ball collides with
    const edges = new Set(); // every ball-ball collision pair (for chain scoring)
    const frames = [];
    const snap = () => frames.push(balls.map(b => [Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100]));
    snap();
    for (let tick = 0; tick < MAXTICKS; tick++) {
      for (const b of balls) {
        b.x += b.vx; b.y += b.vy;
        if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx) * 0.88; }
        if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx) * 0.88; }
        if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy) * 0.88; }
        if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy) * 0.88; }
      }
      for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], b = balls[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        const minD = 2 * R;
        if (d2 >= minD * minD || d2 === 0) continue;
        const d = Math.sqrt(d2); dx /= d; dy /= d;
        edges.add(Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id));
        if ((a.id === cueId || b.id === cueId)) {
          const otherId = a.id === cueId ? b.id : a.id;
          if (!contacts.includes(otherId)) contacts.push(otherId);
        }
        const overlap = (minD - d) / 2 + 0.01;
        a.x -= dx * overlap; a.y -= dy * overlap; b.x += dx * overlap; b.y += dy * overlap;
        const avn = a.vx * dx + a.vy * dy, bvn = b.vx * dx + b.vy * dy;
        if (avn - bvn <= 0) continue;
        const diff = bvn - avn;
        a.vx += diff * dx; a.vy += diff * dy; b.vx -= diff * dx; b.vy -= diff * dy;
      }
      let anyMoving = false;
      for (const b of balls) {
        const sp = Math.hypot(b.vx, b.vy);
        const fr = sp < 0.35 ? 0.93 : FRICTION;
        b.vx *= fr; b.vy *= fr;
        if (Math.abs(b.vx) < STOP && Math.abs(b.vy) < STOP) { b.vx = 0; b.vy = 0; }
        else anyMoving = true;
      }
      if (tick % 2 === 1) snap();
      if (!anyMoving && tick > 2) { snap(); break; }
    }
    snap();
    // scored when the contact graph connects all three balls (cue touches both,
    // or cue hits one ball which then reaches the other — chain counts, casual rule)
    const adj = {};
    edges.forEach(e => { const [x, y] = e.split('-'); (adj[x] = adj[x] || []).push(+y); (adj[y] = adj[y] || []).push(+x); });
    const seen = new Set([cueId]); const stack = [cueId];
    while (stack.length) { const cur = stack.pop(); for (const nb of (adj[cur] || [])) if (!seen.has(nb)) { seen.add(nb); stack.push(nb); } }
    const scored = seen.size === 3;
    const finalBalls = balls.map(b => ({ id: b.id, x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, pocketed: false }));
    return { frames, balls: finalBalls, contacts, scored };
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    let t = ((px - ax) * dx + (py - ay) * dy) / len2; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  /* AI: search sampled angles/powers through the real physics and take a carom if one exists. */
  function aiChooseShot(ballsIn, cueId) {
    const balls = ballsIn.map(b => ({ id: b.id, x: b.x, y: b.y, pocketed: false }));
    const cue = byId(balls, cueId);
    const others = balls.filter(b => b.id !== cueId);
    if (!cue || others.length < 2) return { angle: 0, power: 0.7 };
    let best = null;
    const powers = [0.5, 0.68, 0.85, 1.0];
    for (let ai = 0; ai < 72; ai++) {
      const angle = (ai / 72) * Math.PI * 2;
      for (const power of powers) {
        const r = simulateShot(balls, cueId, angle, power);
        let score = r.contacts.length * 100 - power * 8 + Math.random() * 4;
        if (r.scored) score += 1000;
        else if (r.contacts.length === 1) {
          const missed = others.find(o => o.id !== r.contacts[0]);
          const end = byId(r.balls, cueId), mb = byId(r.balls, missed.id);
          score -= Math.hypot(end.x - mb.x, end.y - mb.y) * 1.5;
        }
        if (!best || score > best.score) best = { score, angle, power, scored: r.scored };
      }
    }
    return { angle: best.angle + (Math.random() + Math.random() - 1) * 0.035, power: best.power }; // human error
  }

  const api = { W, H, R, initialBalls, simulateShot, aiChooseShot, byId };
  global.Billiards = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
