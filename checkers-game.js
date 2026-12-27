/* ዳማ (Checkers) engine — American-style rules, friendly for mobile.
   Board: 8x8 array. 0 empty, 1 red man, 2 red king, 3 black man, 4 black king.
   Red starts at the bottom (rows 5-7) and moves up; Black at top (rows 0-2).
   Men move diagonally forward; ALL pieces capture in any diagonal direction.
   Captures are mandatory; multi-jumps continue with the same piece. */
(function (global) {
  const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const sideOf = p => (p === 1 || p === 2) ? 'red' : (p === 3 || p === 4) ? 'black' : null;
  const isKing = p => p === 2 || p === 4;
  const other = s => s === 'red' ? 'black' : 'red';

  function initialBoard() {
    const b = Array.from({ length: 8 }, () => Array(8).fill(0));
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue; // dark squares only
      if (r <= 2) b[r][c] = 3;
      else if (r >= 5) b[r][c] = 1;
    }
    return b;
  }
  function capturesFor(board, r, c) {
    const p = board[r][c]; const side = sideOf(p); const out = [];
    for (const [dr, dc] of DIRS) {
      const mr = r + dr, mc = c + dc, tr = r + 2 * dr, tc = c + 2 * dc;
      if (!inB(tr, tc) || !inB(mr, mc)) continue;
      const mid = board[mr][mc];
      if (mid && sideOf(mid) !== side && !board[tr][tc]) out.push({ from: { r, c }, to: { r: tr, c: tc }, capture: { r: mr, c: mc } });
    }
    return out;
  }
  function quietFor(board, r, c) {
    const p = board[r][c]; const side = sideOf(p); const out = [];
    for (const [dr, dc] of DIRS) {
      if (!isKing(p)) { if (side === 'red' && dr !== -1) continue; if (side === 'black' && dr !== 1) continue; }
      const tr = r + dr, tc = c + dc;
      if (inB(tr, tc) && !board[tr][tc]) out.push({ from: { r, c }, to: { r: tr, c: tc }, capture: null });
    }
    return out;
  }
  function allCaptures(board, side) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (sideOf(board[r][c]) === side) out.push(...capturesFor(board, r, c));
    return out;
  }
  function allQuiet(board, side) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (sideOf(board[r][c]) === side) out.push(...quietFor(board, r, c));
    return out;
  }
  /* Legal moves for a side. If mustPiece ({r,c}) is set (multi-jump), only its captures. */
  function legalMoves(board, side, mustPiece) {
    if (mustPiece) return capturesFor(board, mustPiece.r, mustPiece.c).map(m => m);
    const caps = allCaptures(board, side);
    return caps.length ? caps : allQuiet(board, side);
  }
  function movesFrom(board, r, c, mustPiece) {
    const side = sideOf(board[r][c]);
    if (!side) return [];
    if (mustPiece) return (mustPiece.r === r && mustPiece.c === c) ? capturesFor(board, r, c) : [];
    const caps = allCaptures(board, side);
    if (caps.length) return capturesFor(board, r, c);
    return quietFor(board, r, c);
  }
  function applyMove(board, move) {
    const b = board.map(row => row.slice());
    const p = b[move.from.r][move.from.c];
    b[move.from.r][move.from.c] = 0;
    if (move.capture) b[move.capture.r][move.capture.c] = 0;
    let promoted = false;
    if (p === 1 && move.to.r === 0) { b[move.to.r][move.to.c] = 2; promoted = true; }
    else if (p === 3 && move.to.r === 7) { b[move.to.r][move.to.c] = 4; promoted = true; }
    else b[move.to.r][move.to.c] = p;
    // multi-jump: capture and not promoted and the same piece can capture again
    let mustPiece = null;
    if (move.capture && !promoted) {
      const cont = capturesFor(b, move.to.r, move.to.c);
      if (cont.length) mustPiece = { r: move.to.r, c: move.to.c };
    }
    return { board: b, mustPiece, promoted };
  }
  function countPieces(board, side) {
    let n = 0;
    for (const row of board) for (const p of row) if (sideOf(p) === side) n++;
    return n;
  }
  function winnerOf(board, sideToMove, mustPiece) {
    if (!countPieces(board, 'red')) return 'black';
    if (!countPieces(board, 'black')) return 'red';
    if (!legalMoves(board, sideToMove, mustPiece).length) return other(sideToMove);
    return null;
  }
function evaluate(board, side) {
    let s = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c]; if (!p) continue;
      const mine = sideOf(p) === side;
      let v;
      if (isKing(p)) v = 190;
      else {
        v = 100;
        const adv = mine ? (sideOf(p) === 'red' ? (7 - r) : r) : (sideOf(p) === 'red' ? (7 - r) : r);
        v += adv * 5; // advancement pushes toward promotion
        // back-rank defence: keep the home row guarded for as long as useful
        if (sideOf(p) === 'red' && r === 7) v += 10;
        if (sideOf(p) === 'black' && r === 0) v += 10;
        if (c >= 2 && c <= 5 && r >= 2 && r <= 5) v += 7; // centre control
      }
      s += mine ? v : -v;
    }
    // mobility: more legal moves is worth points (computed at the leaf only)
    const oppSide = other(side);
    s += (legalMoves(board, side, null).length - legalMoves(board, oppSide, null).length) * 3;
    return s;
  }
    function search(board, turn, mustPiece, depth, alpha, beta, rootSide) {
    const w = winnerOf(board, turn, mustPiece);
    if (w) return w === rootSide ? 100000 - (10 - depth) : -100000 + (10 - depth);
    if (depth <= 0) {
      // capture extension: tactical sequences are always searched to their end
      const capsNow = allCaptures(board, turn);
      if (!mustPiece && capsNow.length) return search(board, turn, mustPiece, 1, alpha, beta, rootSide);
      return evaluate(board, rootSide);
    }
    const moves = legalMoves(board, turn, mustPiece);
    // order captures first for better pruning
    moves.sort((a, b) => (b.capture ? 1 : 0) - (a.capture ? 1 : 0));
    if (turn === rootSide) {
      let best = -Infinity;
      for (const m of moves) {
        const res = applyMove(board, m);
        const nt = res.mustPiece ? turn : other(turn);
        const v = search(res.board, nt, res.mustPiece, depth - 1, alpha, beta, rootSide);
        best = Math.max(best, v); alpha = Math.max(alpha, v);
        if (beta <= alpha) break;
      }
      return best;
    }
    let best = Infinity;
    for (const m of moves) {
      const res = applyMove(board, m);
      const nt = res.mustPiece ? turn : other(turn);
      const v = search(res.board, nt, res.mustPiece, depth - 1, alpha, beta, rootSide);
      best = Math.min(best, v); beta = Math.min(beta, v);
      if (beta <= alpha) break;
    }
    return best;
  }
  function aiBestMove(board, side, mustPiece, depth) {
    const moves = legalMoves(board, side, mustPiece);
    if (!moves.length) return null;
    if (moves.length === 1) return moves[0];
    const d = depth || 6;
    let best = null, bestV = -Infinity;
    for (const m of moves) {
      const res = applyMove(board, m);
      const nt = res.mustPiece ? side : other(side);
      const v = search(res.board, nt, res.mustPiece, d - 1, -Infinity, Infinity, side);
      if (v > bestV) { bestV = v; best = m; }
    }
    return best;
  }

  const api = { initialBoard, sideOf, isKing, other, legalMoves, movesFrom, capturesFor, applyMove, countPieces, winnerOf, evaluate, aiBestMove, allCaptures };
  global.Checkers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
