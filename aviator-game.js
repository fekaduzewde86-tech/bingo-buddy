/* Aviator engine — shared by browser (solo + display) and server logic.
   Multiplier grows exponentially; crash point uses a 97% RTP distribution. */
(function (global) {
  const GROWTH = 1.08; // multiplier = GROWTH ^ seconds
  function crashPoint() {
    const c = Math.max(1, 0.97 / (1 - Math.random()));
    return Math.min(100, Math.floor(c * 100) / 100);
  }
  function multAt(elapsedSec) {
    return Math.pow(GROWTH, Math.max(0, elapsedSec || 0));
  }
  function crashTime(cp) {
    return Math.log(Math.max(1, cp)) / Math.log(GROWTH);
  }
  const api = { GROWTH, crashPoint, multAt, crashTime };
  global.Aviator = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
