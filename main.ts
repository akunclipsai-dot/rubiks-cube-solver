// Rubik's Cube solver for the make.fun bounty rubiks-cube-solver-01-run-20261206.
// Written from scratch in TypeScript (erasable syntax, Node built-ins only).
// Kociemba two-phase algorithm: phase 1 reaches the subgroup G1 (twist/flip/slice
// solved) by IDA* with pruning tables built at startup by deterministic BFS;
// phase 2 solves inside G1 by iterative deepening, again with pruning tables.
// All budgets are fixed node counts, never the wall clock, so two runs of this
// program on the same input produce byte-identical output.
// Rubik's cube solver dev prototype: Kociemba two-phase, written from scratch.
// Coordinate move tables are derived by applying the kit's basic face turns to
// cubie states; pruning tables are built by BFS at startup (deterministic).
// Search budget is by node count only, never by the clock.

const FACES = 'URFDLB';

// Basic face turns (face order U,R,F,D,L,B), cubie permutations + orientation deltas.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Move number m = face*3 + power (power 0 quarter, 1 half, 2 counter-quarter).
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- cubie state helpers (arrays are mutated in place) ----
const _cp = new Array(8), _co = new Array(8), _ep = new Array(12), _eo = new Array(12);
function applyFace(cp, co, ep, eo, f) {
  const M = BASIC[f];
  for (let i = 0; i < 8; i++) { _cp[i] = cp[M.cp[i]]; _co[i] = (co[M.cp[i]] + M.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { _ep[i] = ep[M.ep[i]]; _eo[i] = (eo[M.ep[i]] + M.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = _cp[i]; co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = _ep[i]; eo[i] = _eo[i]; }
}
function applyMove(cp, co, ep, eo, m) {
  const f = (m / 3) | 0, times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(cp, co, ep, eo, f);
}


// ---- facelet decoding (Kociemba order U,R,F,D,L,B, 9 facelets each) ----
const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CF[i][ori]] !== 'U' && s[CF[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CF[i][(ori + 1) % 3]], col2 = s[CF[i][(ori + 2) % 3]];
    const j = CC.findIndex((cc) => cc[0] === s[CF[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EC.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}


// ---- combinatorics ----
const C = [];
for (let n = 0; n <= 12; n++) { C[n] = []; for (let k = 0; k <= 4; k++) C[n][k] = (k === 0 ? 1 : n < k ? 0 : (C[n - 1][k - 1] ?? 0) + (C[n - 1][k] ?? 0)); }
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permRank(p) {
  let r = 0; const n = p.length;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r += c * FACT[n - 1 - i]; }
  return r;
}
function permUnrank(r, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = [];
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (r / f) | 0; r -= q * f; p.push(avail.splice(q, 1)[0]); }
  return p;
}
// slice: positions of the 4 slice edges (8..11). idx 0 = solved (positions 8,9,10,11).
function sliceIdx(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return 494 - (C[pos[0]][1] + C[pos[1]][2] + C[pos[2]][3] + C[pos[3]][4]);
}
function sliceUnrank(idx) {
  let r = 494 - idx; const pos = [];
  for (let k = 4; k >= 1; k--) { let n = k - 1; while (C[n + 1][k] <= r) n++; pos.push(n); r -= C[n][k]; }
  pos.reverse();
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const others = [0, 1, 2, 3, 4, 5, 6, 7]; let oi = 0;
  const slice = [8, 9, 10, 11]; let si = 0;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? slice[si++] : others[oi++];
  return ep;
}
function twistIdx(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function flipIdx(eo) { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
// phase-2 edge coords: slice permutation (order of slice edges in slice slots) and
// non-slice permutation (order of the 8 other edges in their slots).
function edgeCoords(ep) {
  const sp = [], nsp = [];
  for (let i = 8; i < 12; i++) sp.push(ep[i] - 8);
  for (let i = 0; i < 8; i++) nsp.push(ep[i]);
  return [permRank(sp), permRank(nsp)];
}
function edgeUnrank(sp, nsp) {
  const a = permUnrank(sp, 4).map((v) => v + 8), b = permUnrank(nsp, 8);
  return [...b, ...a];
}

// ---- coordinate move tables (derived by applying moves to cubie states) ----
let TW, FL, SL, CP2, SP2, NS2;
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U,U2,U',D,D2,D',R2,L2,F2,B2
function buildMoveTables() {
  TW = new Int32Array(2187 * 18); FL = new Int32Array(2048 * 18); SL = new Int32Array(495 * 18);
  CP2 = new Int32Array(40320 * 10); SP2 = new Int32Array(24 * 10); NS2 = new Int32Array(40320 * 10);
  const cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const c2 = cp.slice(), o2 = co.slice(), e2 = ep.slice(), f2 = eo.slice();
  const setState = (a, b, c, d) => { for (let i = 0; i < 8; i++) { cp[i] = a[i]; co[i] = b[i]; } for (let i = 0; i < 12; i++) { ep[i] = c[i]; eo[i] = d[i]; } };
  const restore = () => { for (let i = 0; i < 8; i++) { cp[i] = c2[i]; co[i] = o2[i]; } for (let i = 0; i < 12; i++) { ep[i] = e2[i]; eo[i] = f2[i]; } };
  for (let t = 0; t < 2187; t++) {
    let x = t; const cox = [0, 0, 0, 0, 0, 0, 0, 0]; let s = 0;
    for (let i = 0; i < 7; i++) { cox[i] = x % 3; s += cox[i]; x = (x / 3) | 0; }
    cox[7] = (3 - (s % 3)) % 3;
    setState(c2, cox, e2, f2);
    for (let m = 0; m < 18; m++) { restore(); setState(c2, cox, e2, f2); applyMove(cp, co, ep, eo, m); TW[t * 18 + m] = twistIdx(co); }
  }
  for (let t = 0; t < 2048; t++) {
    let x = t; const eox = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; let s = 0;
    for (let i = 0; i < 11; i++) { eox[i] = x % 2; s += eox[i]; x = (x / 2) | 0; }
    eox[11] = s % 2;
    setState(c2, o2, e2, eox);
    for (let m = 0; m < 18; m++) { restore(); setState(c2, o2, e2, eox); applyMove(cp, co, ep, eo, m); FL[t * 18 + m] = flipIdx(eo); }
  }
  for (let s = 0; s < 495; s++) {
    const eps = sliceUnrank(s);
    setState(c2, o2, eps, f2);
    for (let m = 0; m < 18; m++) { restore(); setState(c2, o2, eps, f2); applyMove(cp, co, ep, eo, m); SL[s * 18 + m] = sliceIdx(ep); }
  }
  for (let c = 0; c < 40320; c++) {
    const cps = permUnrank(c, 8);
    setState(cps, o2, e2, f2);
    for (let k = 0; k < 10; k++) { restore(); setState(cps, o2, e2, f2); applyMove(cp, co, ep, eo, P2MOVES[k]); CP2[c * 10 + k] = permRank(cp); }
  }
  for (let s = 0; s < 24; s++) {
    const eps = edgeUnrank(s, 0);
    setState(c2, o2, eps, f2);
    for (let k = 0; k < 10; k++) { restore(); setState(c2, o2, eps, f2); applyMove(cp, co, ep, eo, P2MOVES[k]); SP2[s * 10 + k] = edgeCoords(ep)[0]; }
  }
  for (let n = 0; n < 40320; n++) {
    const eps = edgeUnrank(0, n);
    setState(c2, o2, eps, f2);
    for (let k = 0; k < 10; k++) { restore(); setState(c2, o2, eps, f2); applyMove(cp, co, ep, eo, P2MOVES[k]); NS2[n * 10 + k] = edgeCoords(ep)[1]; }
  }
}

// ---- pruning tables (BFS, deterministic) ----
function bfs(size, step) {
  const t = new Int8Array(size).fill(-1); t[0] = 0;
  const q = new Int32Array(size); let h = 0, tl = 0; q[tl++] = 0;
  while (h < tl) { const s = q[h++], d = t[s] + 1; step(s, d, (ns) => { if (t[ns] < 0) { t[ns] = d; q[tl++] = ns; } }); }
  return t;
}
let PT_ST, PT_SF, PT_C, PT_E, PT_CE;
function buildPruneTables() {
  PT_ST = bfs(495 * 2187, (s, d, add) => {
    const sl = (s / 2187) | 0, tw = s % 2187;
    for (let m = 0; m < 18; m++) add(SL[sl * 18 + m] * 2187 + TW[tw * 18 + m]);
  });
  PT_SF = bfs(495 * 2048, (s, d, add) => {
    const sl = (s / 2048) | 0, fl = s % 2048;
    for (let m = 0; m < 18; m++) add(SL[sl * 18 + m] * 2048 + FL[fl * 18 + m]);
  });
  PT_C = bfs(40320, (s, d, add) => { for (let k = 0; k < 10; k++) add(CP2[s * 10 + k]); });
  PT_E = bfs(24 * 40320, (s, d, add) => {
    const sp = (s / 40320) | 0, ns = s % 40320;
    for (let k = 0; k < 10; k++) add(SP2[sp * 10 + k] * 40320 + NS2[ns * 10 + k]);
  });
  PT_CE = bfs(40320 * 24, (s, d, add) => {
    const cp = (s / 24) | 0, sp = s % 24;
    for (let k = 0; k < 10; k++) add(CP2[cp * 10 + k] * 24 + SP2[sp * 10 + k]);
  });
}

// ---- search ----
// Phase 1 keeps the full cubie state (phase-2 edge coordinates are only defined
// inside G1, so they are computed fresh from the cubie state at G1 nodes).
// Strategy: enumerate phase-1 solutions at increasing depth; for each, solve
// phase 2 by iterative deepening (shortest first). All budgets are node counts.
let nodes = 0, totalNodes = 0, nodeCap = 0, aborted = false;
let best = null; // best full move array found
let bestLen = 99;
const path = new Array(24);
let Qcp = [], Qco = [], Qep = [], Qeo = [];
let tw = 0, fl = 0, sl = 0;
let c2c = 0, c2s = 0, c2n = 0; // phase-2 coords
const cstack = []; // saved (tw, fl, sl) per phase-1 level
const p2stack = []; // saved (c2c, c2s, c2n) per phase-2 level
function h1() { return Math.max(PT_ST[sl * 2187 + tw], PT_SF[sl * 2048 + fl]); }
function h2() { return Math.max(PT_C[c2c], PT_E[c2s * 40320 + c2n], PT_CE[c2c * 24 + c2s]); }
function invMove(m) { return ((m / 3) | 0) * 3 + (2 - (m % 3)); }

// Depth-limited phase-2 DFS; on success best holds path[0..d).
function p2dfs(d, maxD, lastFace, ax1, ax2) {
  if (aborted) return false;
  nodes++;
  if (nodes > nodeCap) { aborted = true; return false; }
  const h = h2();
  if (h === 0) { best = path.slice(0, d); return true; }
  if (d + h > maxD) return false;
  for (let k = 0; k < 10; k++) {
    const m = P2MOVES[k], f = (m / 3) | 0;
    if (f === lastFace) continue;
    const ax = f % 3;
    if (ax === ax1 && ax === ax2) continue;
    p2stack.push(c2c, c2s, c2n);
    c2c = CP2[c2c * 10 + k]; c2s = SP2[c2s * 10 + k]; c2n = NS2[c2n * 10 + k];
    path[d] = m;
    if (p2dfs(d + 1, maxD, f, ax, ax1)) return true;
    c2n = p2stack.pop(); c2s = p2stack.pop(); c2c = p2stack.pop();
    if (aborted) return false;
  }
  return false;
}
// Phase-2 by iterative deepening from its lower bound; returns move array or null.
function p2solve(d1, maxTotal, ax1, ax2) {
  const start = [c2c, c2s, c2n];
  const lo = h2();
  const hi = Math.min(maxTotal - d1, 18);
  for (let L = lo; L <= hi; L++) {
    c2c = start[0]; c2s = start[1]; c2n = start[2];
    const savedBest = best;
    if (p2dfs(d1, d1 + L, -1, ax1, ax2)) return best.slice(d1);
    best = savedBest;
    if (aborted) return null;
  }
  return null;
}

// Enumerate phase-1 solutions at exactly `target` depth; calls `onSol(moves, cp, sp, ns)`
// for each (up to `maxCount`). Returns false when the node cap was hit.
function enumP1(d, target, lastFace, ax1, ax2, out, maxCount) {
  if (aborted || out.length >= maxCount) return;
  nodes++;
  if (nodes > nodeCap) { aborted = true; return; }
  if (d === target) {
    if (h1() === 0) {
      const ec = edgeCoords(Qep);
      out.push({ moves: path.slice(0, d), cp: permRank(Qcp), sp: ec[0], ns: ec[1], ax1, ax2 });
    }
    return;
  }
  if (d + h1() > target) return;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    const ax = f % 3;
    if (ax === ax1 && ax === ax2) continue;
    cstack.push(tw, fl, sl);
    applyMove(Qcp, Qco, Qep, Qeo, m);
    tw = TW[tw * 18 + m]; fl = FL[fl * 18 + m]; sl = SL[sl * 18 + m];
    path[d] = m;
    enumP1(d + 1, target, f, ax, ax1, out, maxCount);
    sl = cstack.pop(); fl = cstack.pop(); tw = cstack.pop();
    applyMove(Qcp, Qco, Qep, Qeo, invMove(m));
    if (aborted || out.length >= maxCount) return;
  }
}

// Solve one cube (cubie state). opts: {k, enumCap, p2Cap, cubeCap, stopLen}.
// Returns move array or null.
function solveCube(cube, opts) {
  const o = opts || {};
  const K = o.k ?? 150, enumCap = o.enumCap ?? 800000, p2Cap = o.p2Cap ?? 300000;
  const cubeCap = o.cubeCap ?? 12000000, stopLen = o.stopLen ?? 19;
  const initCp = cube.cp.slice(), initCo = cube.co.slice(), initEp = cube.ep.slice(), initEo = cube.eo.slice();
  const initTw = twistIdx(cube.co), initFl = flipIdx(cube.eo), initSl = sliceIdx(cube.ep);
  const ec0 = edgeCoords(cube.ep);
  if (initTw === 0 && initFl === 0 && initSl === 0 && permRank(cube.cp) === 0 && ec0[0] === 0 && ec0[1] === 0) return [];
  const reset = () => {
    Qcp = initCp.slice(); Qco = initCo.slice(); Qep = initEp.slice(); Qeo = initEo.slice();
    tw = initTw; fl = initFl; sl = initSl;
  };
  totalNodes = 0;
  best = null; bestLen = 99;
  const h1init = Math.max(PT_ST[initSl * 2187 + initTw], PT_SF[initSl * 2048 + initFl]);
  for (let d1 = h1init; d1 <= 12; d1++) {
    if (best && bestLen <= stopLen) break;
    if (totalNodes > cubeCap) break;
    reset();
    const sols = [];
    nodes = 0; nodeCap = enumCap; aborted = false;
    enumP1(0, d1, -1, -1, -1, sols, K);
    totalNodes += nodes;
    if (sols.length === 0) continue;
    // Most promising phase-1 states first (smallest phase-2 lower bound).
    for (const s of sols) s.h2 = Math.max(PT_C[s.cp], PT_E[s.sp * 40320 + s.ns], PT_CE[s.cp * 24 + s.sp]);
    sols.sort((a, b) => a.h2 - b.h2);
    for (const s of sols) {
      if (best && d1 + s.h2 >= bestLen) break; // sorted: no later state can beat best
      if (totalNodes > cubeCap) break;
      const maxTotal = best ? bestLen - 1 : 24;
      if (d1 + s.h2 > maxTotal) continue;
      for (let i = 0; i < d1; i++) path[i] = s.moves[i];
      c2c = s.cp; c2s = s.sp; c2n = s.ns;
      nodes = 0; nodeCap = p2Cap; aborted = false;
      const savedBest = best;
      const s2 = p2solve(d1, maxTotal, s.ax1, s.ax2);
      totalNodes += nodes;
      if (s2 !== null) {
        best = s.moves.concat(s2);
        bestLen = best.length;
        if (bestLen <= stopLen) break;
      } else {
        best = savedBest;
      }
      // An aborted state just means that state was too hard; try the next one.
    }
  }
  return best;
}
function getTotalNodes() { return totalNodes; }


function initTables() { buildMoveTables(); buildPruneTables(); }










// ---- Entry driver: read cubes, solve, write solutions -------------------
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR || '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// Global work budget (fixed node counts, never the clock): the whole set of
// cubes shares 45,000,000 nodes. Typical practice-set spend is ~20M. If the
// budget runs low, later cubes fall back to cheaper settings so that every
// cube still gets an answer well inside the 60 s wall budget.
const SHARED_BUDGET = { remaining: 45000000 };
const FULL = { k: 250, enumCap: 1000000, p2Cap: 350000, cubeCap: 30000000, stopLen: 18 };
const LEAN = { k: 60, enumCap: 300000, p2Cap: 150000, cubeCap: 2000000, stopLen: 99 };

function solveOne(facelets) {
  const cube = fromFacelets(facelets);
  const opts = SHARED_BUDGET.remaining > 6000000 ? FULL : LEAN;
  const cap = Math.min(opts.cubeCap, Math.max(1000000, SHARED_BUDGET.remaining));
  const sol = solveCube(cube, { ...opts, cubeCap: cap });
  SHARED_BUDGET.remaining -= getTotalNodes();
  return sol;
}

function main() {
  initTables();
  const ids = readdirSync(INPUT_DIR).filter((d) => /^i\d+$/.test(d)).sort();
  for (const id of ids) {
    const facelets = readFileSync(`${INPUT_DIR}/${id}/cube.txt`, 'utf8').trim();
    const sol = solveOne(facelets);
    const text = sol ? sol.map(moveName).join(' ') : '';
    mkdirSync(`${OUTPUT_DIR}/${id}`, { recursive: true });
    writeFileSync(`${OUTPUT_DIR}/${id}/solution.txt`, text, 'utf8');
  }
}

main();
