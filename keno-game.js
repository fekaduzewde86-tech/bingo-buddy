/* Keno engine — shared by browser (solo + animation) and server logic.
   Keno 40: board 1-40, pick 5, draw 10. Keno 80: board 1-80, pick 10, draw 20. */
(function (global) {
  const TYPES = {
    keno40: { board: 40, pick: 5, draw: 10, weights: { 5: 100, 4: 12, 3: 2, 2: 0.3 } },
    keno80: { board: 80, pick: 10, draw: 20, weights: { 10: 500, 9: 100, 8: 25, 7: 6, 6: 2, 5: 0.5, 4: 0.1 } }
  };
  function drawNumbers(type) {
    const b = TYPES[type] || TYPES.keno40;
    const pool = Array.from({ length: b.board }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, b.draw);
  }
  function countMatches(picks, drawn) {
    const s = new Set(drawn || []);
    return (picks || []).filter(n => s.has(n)).length;
  }
  function weightOf(type, matches) {
    const t = TYPES[type] || TYPES.keno40;
    return t.weights[matches] || 0;
  }
  // entries: [{playerId, picks}] -> [{playerId, matches, weight, payout}] proportional to prizePool (never exceeds it)
  function computePayouts(type, entries, drawn, prizePool) {
    const rows = (entries || []).map(e => {
      const m = countMatches(e.picks, drawn);
      return { playerId: e.playerId, matches: m, weight: weightOf(type, m), payout: 0 };
    });
    const totalW = rows.reduce((s, r) => s + r.weight, 0);
    if (totalW > 0 && prizePool > 0) rows.forEach(r => { r.payout = Math.floor(prizePool * r.weight / totalW); });
    return rows;
  }
  const api = { TYPES, drawNumbers, countMatches, weightOf, computePayouts };
  global.Keno = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
