/* 🎱 Pool (8-ball) engine — shared by browser (solo + animation) and server (authoritative shots).
   Table coordinates: x 0..100, y 0..50. Ball id 0 = cue, 1-7 solids, 8 = black, 9-15 stripes. */
(function (global) {
  const W = 100, H = 50, R = 1.7, PR = 4.3; // generous pockets — casual-friendly
  const FRICTION = 0.98, STOP = 0.03, MAXTICKS = 1200;
  const POCKETS = [[0, 0], [50, 0], [100, 0], [0, 50], [50, 50], [100, 50]];
  const COLORS = { 1: '#facc15', 2: '#2563eb', 3: '#dc2626', 4: '#9333ea', 5: '#f97316', 6: '#16a34a', 7: '#7f1d1d', 8: '#111827' };
  const ballType = id => id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe';
  const inB = (x, y) => x >= 0 && x <= W && y >= 0 && y <= H;

  function rackBalls() {
    const balls = [{ id: 0, x: 25, y: 25, pocketed: false }];
    const slots = [];
    for (let row = 0; row < 5; row++)
      for (let j = 0; j <= row; j++)
        slots.push({ x: 74 + row * 2.95, y: 25 + (j - row / 2) * 3.45 });
    const rest = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    const nums = [];
    let k = 0;
    slots.forEach((s, idx) => { nums.push(idx === 4 ? 8 : rest[k++]); }); // 8 in the middle of row 3
    slots.forEach((s, idx) => balls.push({ id: nums[idx], x: s.x, y: s.y, pocketed: false }));
    return balls;
  }
  function byId(balls, id) { return balls.find(b => b.id === id); }
  function active(balls) { return balls.filter(b => !b.pocketed); }
  function remaining(balls, type) { return balls.filter(b => !b.pocketed && ballType(b.id) === type).length; }

  function simulateShot(ballsIn, angle, power) {
    const balls = ballsIn.map(b => ({ id: b.id, x: b.x, y: b.y, pocketed: !!b.pocketed, vx: 0, vy: 0 }));
    const cue = byId(balls, 0);
    const speed = 0.6 + Math.max(0.05, Math.min(1, power || 0.5)) * 3.3;
    cue.vx = Math.cos(angle) * speed; cue.vy = Math.sin(angle) * speed;
    const pocketed = [];
    let firstHitId = null, cuePocketed = false;
    const frames = [];
    const snap = () => frames.push(balls.map(b => [Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100]));
    snap();
    for (let tick = 0; tick < MAXTICKS; tick++) {
      let moving = false;
      for (const b of balls) {
        if (b.pocketed) continue;
        if (Math.abs(b.vx) > STOP || Math.abs(b.vy) > STOP) moving = true;
        b.x += b.vx; b.y += b.vy;
        // pockets
        for (const [px, py] of POCKETS) {
          const dx = b.x - px, dy = b.y - py;
          if (dx * dx + dy * dy < PR * PR) {
            b.pocketed = true; b.x = px; b.y = py; b.vx = 0; b.vy = 0;
            pocketed.push(b.id);
            if (b.id === 0) cuePocketed = true;
            break;
          }
        }
        if (b.pocketed) continue;
        // cushions
        if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx) * 0.88; }
        if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx) * 0.88; }
        if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy) * 0.88; }
        if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy) * 0.88; }
      }
      // ball-ball collisions
      const act = balls.filter(b => !b.pocketed);
      for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
        const a = act[i], b = act[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        const minD = 2 * R;
        if (d2 >= minD * minD || d2 === 0) continue;
        const d = Math.sqrt(d2); dx /= d; dy /= d;
        if (firstHitId === null && (a.id === 0 || b.id === 0)) firstHitId = a.id === 0 ? b.id : a.id;
        // separate
        const overlap = (minD - d) / 2 + 0.01;
        a.x -= dx * overlap; a.y -= dy * overlap; b.x += dx * overlap; b.y += dy * overlap;
        // elastic exchange of normal components (equal mass)
        const avn = a.vx * dx + a.vy * dy, bvn = b.vx * dx + b.vy * dy;
        if (avn - bvn <= 0) continue;
        const diff = bvn - avn;
        a.vx += diff * dx; a.vy += diff * dy; b.vx -= diff * dx; b.vy -= diff * dy;
      }
      // friction + stop
      let anyMoving = false;
      for (const b of balls) {
        if (b.pocketed) continue;
        const sp = Math.hypot(b.vx, b.vy);
        const fr = sp < 0.35 ? 0.93 : FRICTION; // balls stop promptly instead of crawling
        b.vx *= fr; b.vy *= fr;
        if (Math.abs(b.vx) < STOP && Math.abs(b.vy) < STOP) { b.vx = 0; b.vy = 0; }
        else anyMoving = true;
      }
      if (tick % 2 === 1) snap();
      if (!anyMoving && !moving) break;
      if (!anyMoving && tick > 2) { snap(); break; }
    }
    snap();
    const finalBalls = balls.map(b => ({ id: b.id, x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, pocketed: b.pocketed }));
    return { frames, balls: finalBalls, pocketed, firstHitId, cuePocketed };
  }

  function respotCue(balls) {
    const spots = [[25, 25], [20, 25], [30, 25], [25, 20], [25, 30], [15, 25], [35, 25], [25, 15], [25, 35], [50, 25], [10, 10], [10, 40]];
    for (const [x, y] of spots) {
      let ok = true;
      for (const b of balls) { if (!b.pocketed && b.id !== 0) { const dx = b.x - x, dy = b.y - y; if (dx * dx + dy * dy < (2 * R + 0.3) * (2 * R + 0.3)) { ok = false; break; } } }
      if (ok) return { x, y };
    }
    return { x: 25, y: 25 };
  }

  /* Resolve a shot. state: {balls, groups:{playerId:'solid'|'stripe'}} — does not mutate.
     Returns {balls, groups, foul, reasons[], continueTurn, winnerId, loserId, assigned:{pid:type}|null, eightPocketed}. */
  function resolveShot(state, shooterId, opponentId, sim) {
    const balls = sim.balls.map(b => ({ id: b.id, x: b.x, y: b.y, pocketed: !!b.pocketed }));
    const groups = Object.assign({}, state.groups || {});
    const reasons = [];
    const pocketed = sim.pocketed.filter(id => id !== 0);
    const eightPocketed = pocketed.includes(8);
    const myGroupBefore = groups[shooterId] || null;
    const oppGroupBefore = myGroupBefore ? (myGroupBefore === 'solid' ? 'stripe' : 'solid') : null;
    const ownRemainingBefore = myGroupBefore ? state.balls.filter(b => !b.pocketed && ballType(b.id) === myGroupBefore).length : null;

    // fouls
    if (sim.cuePocketed) reasons.push('scratch');
    if (sim.firstHitId === null) reasons.push('noHit');
    else if (myGroupBefore) {
      const legalType = ownRemainingBefore > 0 ? myGroupBefore : 'eight';
      if (ballType(sim.firstHitId) !== legalType) reasons.push('wrongHit');
    } else if (sim.firstHitId === 8) reasons.push('wrongHit');
    const foul = reasons.length > 0;

    // group assignment on an open table
    let assigned = null;
    if (!myGroupBefore && !foul) {
      const firstDown = pocketed.find(id => id !== 8);
      if (firstDown) {
        const gt = ballType(firstDown);
        groups[shooterId] = gt; groups[opponentId] = gt === 'solid' ? 'stripe' : 'solid';
        assigned = { playerId: shooterId, type: gt };
      }
    }

    // 8-ball win / lose
    let winnerId = null, loserId = null;
    if (eightPocketed) {
      const legalEight = myGroupBefore && ownRemainingBefore === 0 && !foul;
      if (legalEight) winnerId = shooterId; else { winnerId = opponentId; loserId = shooterId; }
    }

    // continue turn?
    let continueTurn = false;
    if (!foul && !winnerId) {
      if (myGroupBefore) continueTurn = pocketed.some(id => ballType(id) === myGroupBefore);
      else continueTurn = pocketed.some(id => id !== 8);
    }

    if (sim.cuePocketed) {
      const cue = byId(balls, 0);
      const s = respotCue(balls);
      cue.x = s.x; cue.y = s.y; cue.pocketed = false;
    }
    return { balls, groups, foul, reasons, continueTurn, winnerId, loserId, assigned, eightPocketed, pocketed };
  }

  function segmentPointDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - ax) * dx + (py - ay) * dy) / len2; t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx, cy = ay + t * dy;
    return Math.hypot(px - cx, py - cy);
  }
  /* AI: pick a target ball + pocket, aim at the ghost-ball point with casual error. */
  function aiChooseShot(ballsIn, groups, aiId, oppId) {
    const balls = ballsIn.filter(b => !b.pocketed);
    const cue = byId(balls, 0);
    if (!cue) return { angle: 0, power: 0.8 };
    const myGroup = (groups || {})[aiId] || null;
    let targets;
    if (myGroup) {
      targets = balls.filter(b => ballType(b.id) === myGroup);
      if (!targets.length) targets = balls.filter(b => b.id === 8);
    } else targets = balls.filter(b => b.id !== 0 && b.id !== 8);
    if (!targets.length) targets = balls.filter(b => b.id === 8);
    // break-off: full rack still there and cue far back -> smash the apex
    const apex = balls.find(b => b.x > 70 && b.y > 20 && b.y < 30);
    let best = null;
    for (const t of targets) {
      for (const [px, py] of POCKETS) {
        const dx = px - t.x, dy = py - t.y, dl = Math.hypot(dx, dy) || 1;
        const gx = t.x - (dx / dl) * 2 * R, gy = t.y - (dy / dl) * 2 * R; // ghost point
        let blocked = false;
        for (const b of balls) {
          if (b.id === 0 || b.id === t.id) continue;
          if (segmentPointDist(b.x, b.y, cue.x, cue.y, gx, gy) < 2 * R - 0.2) { blocked = true; break; }
          if (segmentPointDist(b.x, b.y, t.x, t.y, px, py) < 2 * R - 0.2) { blocked = true; break; }
        }
        if (blocked) continue;
        const score = Math.hypot(gx - cue.x, gy - cue.y) + dl * 1.4;
        if (!best || score < best.score) best = { score, gx, gy, t };
      }
    }
    let aimX, aimY, power;
    if (best) {
      aimX = best.gx; aimY = best.gy;
      const dist = Math.hypot(aimX - cue.x, aimY - cue.y) + Math.hypot(best.t.x - aimX, best.t.y - aimY);
      power = Math.max(0.4, Math.min(0.95, 0.35 + dist / 130));
    } else if (apex && balls.length >= 15) {
      aimX = apex.x; aimY = apex.y; power = 0.98;
    } else {
      const t = targets.slice().sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0] || cue;
      aimX = t.x; aimY = t.y; power = 0.6;
    }
    let angle = Math.atan2(aimY - cue.y, aimX - cue.x);
    angle += ((Math.random() + Math.random() - 1) * 0.045); // miss sometimes, like a human
    return { angle, power };
  }

  const api = { W, H, R, PR, POCKETS, COLORS, ballType, rackBalls, simulateShot, resolveShot, respotCue, remaining, aiChooseShot, byId, active };
  global.Pool = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
