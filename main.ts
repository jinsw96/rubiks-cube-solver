// Rubik's Cube solver — two-phase search over cubie coordinates.
// Model follows the conventional cubie representation (cp/co/ep/eo) with the
// face-turn permutations of the 3x3x3 as defined by the competition kit.
// Phases: bring the cube into the <U,D,R2,F2,L2,B2> subgroup, then finish.
// Search is iterative deepening on total length; budgets are node counts so
// the program is fully deterministic.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const FACES = 'URFDLB';
const FACE_OF_BASE = [0, 1, 2, 3, 4, 5]; // U R F D L B

// Base turns, as position maps. Value at index i is the source index.
const BASE_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASE_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASE_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASE_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

interface Move { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

function mulCorner(a: Move, m: Move): void {
  const cp: number[] = [], co: number[] = [];
  for (let i = 0; i < 8; i++) {
    const s = m.cp[i];
    cp[i] = a.cp[s];
    co[i] = (a.co[s] + m.co[i]) % 3;
  }
  for (let i = 0; i < 8; i++) { a.cp[i] = cp[i]; a.co[i] = co[i]; }
}
function mulEdge(a: Move, m: Move): void {
  const ep: number[] = [], eo: number[] = [];
  for (let i = 0; i < 12; i++) {
    const s = m.ep[i];
    ep[i] = a.ep[s];
    eo[i] = (a.eo[s] + m.eo[i]) % 2;
  }
  for (let i = 0; i < 12; i++) { a.ep[i] = ep[i]; a.eo[i] = eo[i]; }
}

// The 18 moves: face * 3 + power (0 quarter, 1 half, 2 counter).
const MOVES: Move[] = [];
const MOVE_FACE: number[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const c: Move = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    const base: Move = {
      cp: BASE_CP[f], co: BASE_CO[f], ep: BASE_EP[f], eo: BASE_EO[f],
    };
    for (let k = 0; k <= p; k++) { mulCorner(c, base); mulEdge(c, base); }
    MOVES.push(c);
    MOVE_FACE.push(f);
  }
}

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_PERM = 40320, N_SP = 24;
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const POW2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[6 - i];
  return t;
}
function flipOf(eo: number[]): number {
  let t = 0;
  for (let i = 0; i < 11; i++) t += eo[i] * POW2[10 - i];
  return t;
}
function combOf(ep: number[]): number {
  // positions holding a slice edge; comb 0 means they sit in the slice slots 8..11
  let sum = 0, k = 1;
  for (let p = 0; p < 12; p++) {
    if (ep[p] >= 8) { sum += binom(p, k); k++; }
  }
  return 494 - sum;
}
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}
function combToMask(idx: number): number {
  let rest = 494 - idx, mask = 0;
  for (let k = 4; k >= 1; k--) {
    let p = 11;
    while (p >= 0 && binom(p, k) > rest) p--;
    if (p < 0) break;
    mask |= 1 << p;
    rest -= binom(p, k);
  }
  return mask;
}

function permRank(p: number[], n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r = r * (n - i) + smaller;
  }
  return r;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permUnrank(rank: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out: number[] = [];
  let r = rank;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = Math.floor(r / f);
    r -= k * f;
    out.push(avail.splice(k, 1)[0]);
  }
  return out;
}

// ---- move tables ------------------------------------------------------
const twistMove = new Int16Array(N_TWIST * 18);
const flipMove = new Int16Array(N_FLIP * 18);
const sliceMove = new Int16Array(N_SLICE * 18);
const cpMove = new Int32Array(N_PERM * 10);
const epMove = new Int32Array(N_PERM * 10);
const spMove = new Int8Array(N_SP * 10);

const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function decodeTwist(t: number): number[] {
  const co: number[] = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = Math.floor(t / POW3[6 - i]) % 3;
    sum += co[i];
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function decodeFlip(t: number): number[] {
  const eo: number[] = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = Math.floor(t / POW2[10 - i]) % 2;
    sum += eo[i];
  }
  eo[11] = sum % 2;
  return eo;
}

function buildMoveTables(): void {
  const co = new Array(8), eo = new Array(12), tmp = new Array(8);
  for (let t = 0; t < N_TWIST; t++) {
    decodeTwist(t);
    const c0 = decodeTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 8; i++) tmp[i] = (c0[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(tmp);
    }
  }
  for (let t = 0; t < N_FLIP; t++) {
    const e0 = decodeFlip(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 12; i++) eo[i] = (e0[mv.ep[i]] + mv.eo[i]) % 2;
      flipMove[t * 18 + m] = flipOf(eo);
    }
  }
  // slice combination: mask of positions holding slice edges
  const permOfMove: number[][] = [];
  for (let m = 0; m < 18; m++) permOfMove.push(MOVES[m].ep);
  for (let s = 0; s < N_SLICE; s++) {
    const mask = combToMask(s);
    for (let m = 0; m < 18; m++) {
      const pe = permOfMove[m];
      let nm = 0;
      for (let i = 0; i < 12; i++) if (mask & (1 << pe[i])) nm |= 1 << i;
      sliceMove[s * 18 + m] = maskToComb(nm);
    }
  }
  // phase-2 permutation tables
  const ep = new Array(12), tmpE = new Array(12);
  for (let r = 0; r < N_PERM; r++) {
    const cp = permUnrank(r, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[PHASE2_MOVES[k]];
      for (let i = 0; i < 8; i++) tmp[i] = cp[mv.cp[i]];
      cpMove[r * 10 + k] = permRank(tmp, 8);
    }
    // ep8: ep[0..7] holds a permutation of 0..7 (the U/D edges)
    const pe0 = permUnrank(r, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[PHASE2_MOVES[k]];
      for (let i = 0; i < 8; i++) tmp[i] = pe0[mv.ep[i]];
      epMove[r * 10 + k] = permRank(tmp, 8);
    }
  }
  for (let r = 0; r < N_SP; r++) {
    const p = permUnrank(r, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[PHASE2_MOVES[k]];
      const q = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) q[i] = p[mv.ep[8 + i] - 8];
      spMove[r * 10 + k] = permRank(q, 4);
    }
  }
}
// helper: ep8[i] = (perm of 0..7)[move.ep[i]]
function ep8At(perm: number[], mv: Move, i: number): number {
  return perm[mv.ep[i]];
}

function maskToComb(mask: number): number {
  let sum = 0, k = 1;
  for (let p = 0; p < 12; p++) {
    if (mask & (1 << p)) { sum += binom(p, k); k++; }
  }
  return 494 - sum;
}

// ---- pruning tables ---------------------------------------------------
const P1A = new Uint8Array(N_TWIST * N_SLICE); // twist x comb
const P1B = new Uint8Array(N_FLIP * N_SLICE);  // flip  x comb
const P1C = new Uint8Array(N_TWIST * N_FLIP);   // twist x flip
const P2A = new Uint8Array(N_PERM * N_SP);     // cp    x sp
const P2B = new Uint8Array(N_PERM * N_SP);     // ep8   x sp

function bfs1(dist: Uint8Array, size: number, mv: (i: number, m: number) => number, nMoves: number, start: number[]): void {
  dist.fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  for (const s of start) { dist[s] = 0; queue[tail++] = s; }
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (let m = 0; m < nMoves; m++) {
      const nx = mv(cur, m);
      if (dist[nx] === 255) { dist[nx] = d + 1; queue[tail++] = nx; }
    }
  }
}

function buildPruning(): void {
  const a1 = (i: number, m: number) => {
    const t = (i / N_SLICE) | 0, s = i % N_SLICE;
    return twistMove[t * 18 + m] * N_SLICE + sliceMove[s * 18 + m];
  };
  const b1 = (i: number, m: number) => {
    const t = (i / N_SLICE) | 0, s = i % N_SLICE;
    return flipMove[t * 18 + m] * N_SLICE + sliceMove[s * 18 + m];
  };
  bfs1(P1A, N_TWIST * N_SLICE, a1, 18, [0]);
  bfs1(P1B, N_FLIP * N_SLICE, b1, 18, [0]);
  const c1 = (i: number, m: number) => {
    const t = (i / N_FLIP) | 0, f = i % N_FLIP;
    return twistMove[t * 18 + m] * N_FLIP + flipMove[f * 18 + m];
  };
  bfs1(P1C, N_TWIST * N_FLIP, c1, 18, [0]);

  const a2 = (i: number, m: number) => {
    const c = (i / N_SP) | 0, s = i % N_SP;
    return cpMove[c * 10 + m] * N_SP + spMove[s * 10 + m];
  };
  const b2 = (i: number, m: number) => {
    const e = (i / N_SP) | 0, s = i % N_SP;
    return epMove[e * 10 + m] * N_SP + spMove[s * 10 + m];
  };
  bfs1(P2A, N_PERM * N_SP, a2, 10, [0]);
  bfs1(P2B, N_PERM * N_SP, b2, 10, [0]);
}

// ---- solve ------------------------------------------------------------
interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

function solve(state: Cubie, nodeBudget: number): number[] {
  let nodes = 0;
  const pool: Cubie[] = [];
  for (let d = 0; d < 64; d++) pool.push({ cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) });
  const applyMove = (c: Cubie, m: number, out: Cubie) => {
    const mv = MOVES[m];
    for (let i = 0; i < 8; i++) { const s = mv.cp[i]; out.cp[i] = c.cp[s]; out.co[i] = (c.co[s] + mv.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { const s = mv.ep[i]; out.ep[i] = c.ep[s]; out.eo[i] = (c.eo[s] + mv.eo[i]) % 2; }
  };

  let best: number[] | null = null;
  let bestLen = 26;
  const path: number[] = [];
  const p2Path: number[] = [];

  function phase2(c: Cubie, depth: number, limit: number, lastFace: number, cpr: number, ep8r: number, spr: number): boolean {
    if (nodes > nodeBudget) return false;
    nodes++;
    const h = Math.max(P2A[cpr * N_SP + spr], P2B[ep8r * N_SP + spr]);
    if (depth + h > limit) return false;
    if (cpr === 0 && ep8r === 0 && spr === 0) return true;
    if (depth === limit) return false;
    for (let k = 0; k < 10; k++) {
      const m = PHASE2_MOVES[k];
      const f = MOVE_FACE[m];
      if (f === lastFace) continue;
      const out = pool[20 + depth + 1];
      applyMove(c, m, out);
      p2Path.push(m);
      if (phase2(out, depth + 1, limit, f, cpMove[cpr * 10 + k], epMove[ep8r * 10 + k], spMove[spr * 10 + k])) return true;
      p2Path.pop();
      if (nodes > nodeBudget) return false;
    }
    return false;
  }

  // phase 1: walk to the <U,D,R2,F2,L2,B2> subgroup, then finish with phase 2.
  // Coordinates are carried down the tree through the move tables.
  function phase1(c: Cubie, depth: number, maxDepth: number, lastFace: number, tw: number, fl: number, sb: number): void {
    if (nodes > nodeBudget) return;
    nodes++;
    const h = Math.max(Math.max(P1A[tw * N_SLICE + sb], P1B[fl * N_SLICE + sb]), P1C[tw * N_FLIP + fl]);
    if (depth + h > maxDepth) return;
    if (best !== null && depth + h >= bestLen) return;
    if (h === 0) {
      // in the subgroup: deepen the phase-2 limit from its bound, so the
      // first completion found is the shortest for this phase-1 path
      const cpr = permRank(c.cp, 8);
      const ep8r = permRank([c.ep[0], c.ep[1], c.ep[2], c.ep[3], c.ep[4], c.ep[5], c.ep[6], c.ep[7]], 8);
      const spr = permRank([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4);
      const h2 = Math.max(P2A[cpr * N_SP + spr], P2B[ep8r * N_SP + spr]);
      for (let d2 = h2; depth + d2 < bestLen && d2 <= 18; d2++) {
        p2Path.length = 0;
        if (phase2(c, 0, d2, lastFace, cpr, ep8r, spr)) {
          bestLen = depth + p2Path.length;
          best = path.concat(p2Path);
          break;
        }
        if (nodes > nodeBudget) return;
      }
      return;
    }
    if (depth === maxDepth) return;
    for (let m = 0; m < 18; m++) {
      const f = MOVE_FACE[m];
      if (f === lastFace) continue;
      applyMove(c, m, pool[depth + 1]);
      path.push(m);
      phase1(pool[depth + 1], depth + 1, maxDepth, f,
        twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sb * 18 + m]);
      path.pop();
      if (nodes > nodeBudget) return;
    }
  }

  const sb0 = combOf(state.ep);
  const startH = Math.max(Math.max(P1A[twistOf(state.co) * N_SLICE + sb0], P1B[flipOf(state.eo) * N_SLICE + sb0]), P1C[twistOf(state.co) * N_FLIP + flipOf(state.eo)]);
  // deepening on the phase-1 depth: shallow first, so a first answer comes fast
  for (let d1 = Math.max(startH, 1); d1 <= 13; d1++) {
    path.length = 0;
    phase1(state, 0, d1, -1, twistOf(state.co), flipOf(state.eo), sb0);
    if (dbg) process.stderr.write(`d1 ${d1} nodes ${nodes} best ${best === null ? 'none' : bestLen}\n`);
    if (best !== null && d1 >= bestLen - 1) break;
    if (nodes > nodeBudget) break;
  }
  return best ?? [];
}
const dbg = process.env.MAKEFUN_DEBUG ? true : null;
// ---- io ---------------------------------------------------------------
function faceletsToCubie(s: string): Cubie | null {
  const CORNER_FACELET = [
    [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
    [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
  ];
  const EDGE_FACELET = [
    [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52],
    [23, 12], [21, 41], [50, 39], [48, 14],
  ];
  const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
  const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  const c: Cubie = {
    cp: new Array(8).fill(-1), co: new Array(8).fill(0),
    ep: new Array(12).fill(-1), eo: new Array(12).fill(0),
  };
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === d);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

const moveName = (m: number) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

buildMoveTables();

if (process.env.MAKEFUN_SELFTEST) {
  // verify each move table against a direct cubie computation
  let bad = 0;
  const c: Cubie = { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: new Array(12).fill(0) };
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    const co2: number[] = [], cp2: number[] = [], ep2: number[] = [], eo2: number[] = [];
    for (let i = 0; i < 8; i++) { cp2[i] = c.cp[mv.cp[i]]; co2[i] = (c.co[mv.cp[i]] + mv.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { ep2[i] = c.ep[mv.ep[i]]; eo2[i] = (c.eo[mv.ep[i]] + mv.eo[i]) % 2; }
    const t = twistOf(co2), fl = flipOf(eo2), sb = combOf(ep2);
    if (twistMove[0 * 18 + m] !== t) { bad++; console.error('twist table bad', m, twistMove[m], t); }
    if (flipMove[0 * 18 + m] !== fl) { bad++; console.error('flip table bad', m, flipMove[m], fl); }
    if (sliceMove[0 * 18 + m] !== sb) { bad++; console.error('slice table bad', m, sliceMove[m], sb); }
  }
  // phase-2 coordinate tables vs direct recomputation on a few states
  let bad2 = 0;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let trial = 0; trial < 200; trial++) {
    const st: Cubie = { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: new Array(12).fill(0) };
    for (let k = 0; k < 12; k++) {
      const m = PHASE2_MOVES[(rnd() * 10) | 0];
      const mv = MOVES[m];
      const cp2: number[] = [], co2: number[] = [], ep2: number[] = [], eo2: number[] = [];
      for (let i = 0; i < 8; i++) { cp2[i] = st.cp[mv.cp[i]]; co2[i] = (st.co[mv.cp[i]] + mv.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { ep2[i] = st.ep[mv.ep[i]]; eo2[i] = (st.eo[mv.ep[i]] + mv.eo[i]) % 2; }
      st.cp = cp2; st.co = co2; st.ep = ep2; st.eo = eo2;
    }
    let cpr = permRank(st.cp, 8);
    let ep8r = permRank(st.ep.slice(0, 8), 8);
    let spr = permRank([st.ep[8] - 8, st.ep[9] - 8, st.ep[10] - 8, st.ep[11] - 8], 4);
    for (let k = 0; k < 10; k++) {
      const m = PHASE2_MOVES[k];
      const mv = MOVES[m];
      const cp2: number[] = [], co2: number[] = [], ep2: number[] = [], eo2: number[] = [];
      for (let i = 0; i < 8; i++) { cp2[i] = st.cp[mv.cp[i]]; co2[i] = (st.co[mv.cp[i]] + mv.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { ep2[i] = st.ep[mv.ep[i]]; eo2[i] = (st.eo[mv.ep[i]] + mv.eo[i]) % 2; }
      const c2 = permRank(cp2, 8);
      const e2 = permRank(ep2.slice(0, 8), 8);
      const s2 = permRank([ep2[8] - 8, ep2[9] - 8, ep2[10] - 8, ep2[11] - 8], 4);
      if (cpMove[cpr * 10 + k] !== c2) { bad2++; if (bad2 < 3) console.error('cpMove bad', cpr, k, cpMove[cpr*10+k], c2); }
      if (epMove[ep8r * 10 + k] !== e2) { bad2++; if (bad2 < 3) console.error('epMove bad', ep8r, k, epMove[ep8r*10+k], e2); }
      if (spMove[spr * 10 + k] !== s2) { bad2++; if (bad2 < 3) console.error('spMove bad', spr, k, spMove[spr*10+k], s2); }
    }
  }
  console.error('phase2 table selftest bad =', bad2);
  console.error('move table selftest bad =', bad, 'comb range check', combOf([0,1,2,3,4,5,6,7,8,9,10,11]));
}

buildPruning();

const ids = readdirSync(INPUT).sort();
// node budget per instance, a plain constant so an execution never varies with the environment.
// The graded box measured 2.9x slower than this laptop at 20M (52.8s of the 60s wall), so the
// budget sits at 12M: practice score 658,015 (vs 662,198 at 20M, +0.6% for 47% more wall) and the
// slow box lands near 36s, leaving real headroom for a set that draws harder cubes.
const BUDGET = 12_000_000;
for (const id of ids) {
  const s = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  mkdirSync(join(OUTPUT, id), { recursive: true });
  const cube = faceletsToCubie(s);
  let answer = '';
  if (cube) {
    const sol = solve(cube, BUDGET);
    answer = sol.map(moveName).join(' ');
  }
  writeFileSync(join(OUTPUT, id, 'solution.txt'), answer + '\n');
}
