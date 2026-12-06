// (Round 23) Generator 5's roads: a deterministic network of two-lane
// asphalt roads between the airports (each to its two nearest neighours)
// and from every village toward the airports (a tree: each village's road
// leads to the nearest village or airport closer to an airport than it is,
// or straight to its airport). Pure logic (no three.js): the chunk workers,
// the far-terrain worker and the main thread all build the same network
// from the seed, each for the places it looks at.
//
// A road is routed once (route()): an A* search over a 20-block grid of the
// land without roads (its cost: length, steep ground and water), smoothed
// into curves, sampled every 4 blocks; its height profile follows the
// ground smoothed, its grade held to GRADE (about 1 up in 5.5 along), over
// water at least 4 blocks above the sea. Where the profile runs well over
// the ground (or over water) the road is a bridge (a concrete deck on
// pillars, parapets); well under it, a tunnel (lined, lit); elsewhere the
// ground is cut down to it or banked up under it (adjust(): the terrain's
// height, so the far terrain and everything else see the same road). The
// surface climbs in half-block steps (asphalt slabs).
//
// The terrain asks: adjust(x, z, h) (its height with the road's cuts and
// embankments), placeInChunk (the road's blocks), surfaceAt / lodTop (the
// far terrain), covers (trees keep off). The game asks (world.roads):
//   nearest(x, z, maxDist)  the nearest road point: { x, z, y (the surface),
//                           dirX, dirZ (along the road, toward its end b),
//                           heading (yaw of that direction), dist, side
//                           (signed offset: + is right of dirX/dirZ), edge
//                           (its id), s (blocks from its start), kind
//                           ("road" | "bridge" | "tunnel"), halfWidth,
//                           onAsphalt }
//   surfaceY(x, z)          the drivable surface's height on a road, or null
//   edge(id)                a road: { id, a, b (node ids), length, points
//                           (Float32Array x, y, z every ~4 blocks, y the
//                           surface), kinds (Uint8Array: 0 road, 1 bridge,
//                           2 tunnel), a/bNode }
//   edgesNear(x, z, r)      the roads passing within r
//   nodesNear(x, z, r)      airports and villages: { id, kind, x, z, y, site | village }
//   pathBetween(a, b)       the way by road from near a to near b ({x, z}
//                           or node ids): { nodes, edges, points (flat x, y,
//                           z along the way), length } or null
import { CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } from "./constants.js";
import { BLOCK } from "./blocks.js";
import * as V from "./content/ids.js";
import { ASPHALT, ASPHALT_SLAB, ROAD_LINE, ROAD_LINE_SLAB, TUNNEL_LAMP } from "./content/roads.js";

export const ROAD_HALF = 4.5; // asphalt either side of the centre line (9 wide: two lanes and the line)
export const ROAD_CORE = 6.5; // the levelled strip: the asphalt and a verge each side
export const GRADE = 0.18; // the steepest the road climbs (blocks up per block along)
const INF = 30; // how far from a road's line its cuts and embankments reach
const TILE = 256;
const REGION = 1024; // (the roads that may pass through a tile: found for its whole region at once)
const GATE_REACH = 720; // (how far a road's end may lie from its node's middle: an airport's edge)
const BUCKET = 32;
const NB = TILE / BUCKET;
const STEP = 20; // the A* grid
const SAMPLE = 4; // the road's points
const AIRPORT_MAX = 4600; // (the longest road between two airports)
const VILLAGE_LINK = 1300;
const VILLAGE_DIRECT = 3400; // (a village with no nearer one toward an airport: straight to its airport)
const VILLAGE_END = 70; // a road ends this far from a village's middle (at its edge)
const CORR_MIN = 200;
const CORR_MAX = 700;
const FILL_SLOPE = 1; // embankments: 1 down per block out
const CUT_SLOPE = 1.7; // cuts: steeper (rock)
const BRIDGE_OVER = 7; // the road this far over the ground (or over water): a bridge
const TUNNEL_UNDER = 13; // the ground this far over the road: a tunnel
const KIND_NAMES = ["road", "bridge", "tunnel"];

const tileKey = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768);

// A binary min-heap of grid cells by cost (ties: the lower cell index, so the search is the same everywhere).
class Heap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k;
    const v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] < key || (k[p] === key && v[p] <= val)) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const top = v[0];
    const lk = k.pop();
    const lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        let c = l;
        if (r < n && (k[r] < k[l] || (k[r] === k[l] && v[r] < v[l]))) c = r;
        if (k[c] > lk || (k[c] === lk && v[c] >= lv)) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

const MOVES = [];
for (let dz = -2; dz <= 2; dz++) {
  for (let dx = -2; dx <= 2; dx++) {
    if (!dx && !dz) continue;
    if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
    if ((Math.abs(dx) === 2 || Math.abs(dz) === 2) && (dx === 0 || dz === 0)) continue;
    MOVES.push([dx, dz, Math.hypot(dx, dz)]);
  }
}

// (Round 24) Generator 6's roads (wide): the same network, the asphalt twice
// as wide (two lanes and a shoulder each side, solid edge lines between
// them), the verges, the bridges' decks and the tunnels' bores to match.
// Generator 5's widths stay exactly as they were.
const WIDTHS = {
  narrow: { half: ROAD_HALF, core: ROAD_CORE, pillar: 3.5, bore: [3.5, 5.5], boreH: [8, 7, 6], edge: 0 },
  wide: { half: 9, core: 11, pillar: 7, bore: [6, 9.5], boreH: [9, 8, 7], edge: [6.9, 7.5] },
};

export class RoadNetwork {
  constructor(terrain, { wide = false } = {}) {
    const w = wide ? WIDTHS.wide : WIDTHS.narrow;
    this.wide = wide;
    this.half = w.half; // the asphalt either side of the centre line
    this.core = w.core; // the levelled strip: the asphalt and a verge each side
    this.W = w;
    this.terrain = terrain;
    this.sites = terrain.sites;
    this.villages = terrain.villages;
    this._tiles = new Map();
    this._regions = new Map();
    this._routes = new Map();
    this._parent = new Map();
    this._pot = new Map();
    this._q = { d: 0, y: 0, kind: 0, s: 0, route: null, i: 0, side: 0, dx: 0, dz: 0 };
    this.stats = { routes: 0, routeMs: 0, tiles: 0, tileMs: 0 };
  }

  // ---------- The land without the roads ----------

  _ground(x, z) {
    const T = this.terrain;
    return this.sites.adjust(x, z, T._baseInfo(x, z).height);
  }

  // The villages whose middles lie in the box (village.js: their places are found on the land without roads).
  _villagesIn(x0, z0, x1, z1) {
    const T = this.terrain;
    T._roadsOff++;
    try {
      return this.villages._villagesNear(x0, z0, x1, z1).filter((v) => v.x >= x0 && v.x <= x1 && v.z >= z0 && v.z <= z1);
    } finally {
      T._roadsOff--;
    }
  }

  // ---------- The nodes and which are joined ----------

  _siteNode(s) {
    return { id: s.id, kind: "airport", x: s.x, z: s.z, y: s.y, site: s };
  }
  _villageNode(v) {
    return { id: `village:${v.x},${v.z}`, kind: "village", x: v.x, z: v.z, y: v.groundY, village: v };
  }

  _sitesWithin(x, z, r) {
    return this.sites.within(x, z, r).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  // The airports' roads whose straight line passes within `reach` of (cx, cz):
  // [a, b] pairs of sites. Two airports (or cities) are joined when they are
  // at most AIRPORT_MAX apart and no third lies nearer to both of them than
  // they are to each other (the relative neighbourhood graph: every airport
  // reaches every other within that distance of a neighbour, with no long
  // roads beside shorter ones). The sites that could stand between any such
  // pair lie within reach + 1.4 * AIRPORT_MAX.
  _airportPairs(cx, cz, reach) {
    const list = this._sitesWithin(cx, cz, reach + AIRPORT_MAX * 1.4);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const L = Math.hypot(a.x - b.x, a.z - b.z);
        if (L > AIRPORT_MAX) continue;
        // (the line's nearest point to (cx, cz))
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((cx - a.x) * dx + (cz - a.z) * dz) / (L * L)));
        if (Math.hypot(a.x + dx * t - cx, a.z + dz * t - cz) > reach) continue;
        let blocked = false;
        for (const c of list) {
          if (c === a || c === b) continue;
          if (Math.max(Math.hypot(c.x - a.x, c.z - a.z), Math.hypot(c.x - b.x, c.z - b.z)) < L) {
            blocked = true;
            break;
          }
        }
        if (!blocked) out.push([a, b]);
      }
    }
    return out;
  }

  // How far a village is from its nearest airport, and which (the nearest
  // found in widening rings: the same answer as the widest).
  _potential(v) {
    const key = `${v.x},${v.z}`;
    let p = this._pot.get(key);
    if (p) return p;
    let best = null;
    let bd = Infinity;
    for (const r of [2600, 5200, 9000]) {
      for (const s of this._sitesWithin(v.x, v.z, r)) {
        const d = Math.hypot(s.x - v.x, s.z - v.z);
        if (d < bd || (d === bd && s.id < best.id)) {
          bd = d;
          best = s;
        }
      }
      if (best && bd < r) break;
    }
    p = { d: bd, site: best };
    this._pot.set(key, p);
    if (this._pot.size > 20000) this._pot.delete(this._pot.keys().next().value);
    return p;
  }

  // The node a village's road leads to (a village or an airport), or null.
  _villageLink(v) {
    const key = `${v.x},${v.z}`;
    if (this._parent.has(key)) return this._parent.get(key);
    const pv = this._potential(v);
    let best = null;
    let bd = Infinity;
    const R = VILLAGE_LINK;
    for (const s of this._sitesWithin(v.x, v.z, R)) {
      const d = Math.hypot(s.x - v.x, s.z - v.z);
      if (d < bd) {
        bd = d;
        best = this._siteNode(s);
      }
    }
    for (const o of this._villagesIn(v.x - R, v.z - R, v.x + R, v.z + R)) {
      if (o === v || (o.x === v.x && o.z === v.z)) continue;
      const d = Math.hypot(o.x - v.x, o.z - v.z);
      if (d > R || this._potential(o).d >= pv.d - 50) continue;
      // (not up or down more than the road can climb between them)
      if (Math.abs(o.groundY - v.groundY) > GRADE * 0.7 * (d - 2 * VILLAGE_END)) continue;
      if (d < bd || (d === bd && best && `village:${o.x},${o.z}` < best.id)) {
        bd = d;
        best = this._villageNode(o);
      }
    }
    if (!best && pv.site && pv.d <= VILLAGE_DIRECT) best = this._siteNode(pv.site);
    this._parent.set(key, best);
    if (this._parent.size > 20000) this._parent.delete(this._parent.keys().next().value);
    return best;
  }

  // Every road (unrouted: { key, a, b }) that may pass through the box.
  _plansNear(x0, z0, x1, z1) {
    const plans = new Map();
    const add = (a, b) => {
      const [p, q] = a.id < b.id ? [a, b] : [b, a];
      const key = `${p.id}|${q.id}`;
      if (!plans.has(key)) plans.set(key, { key, a: p, b: q });
    };
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const half = Math.max(x1 - x0, z1 - z0) / 2;
    for (const [a, b] of this._airportPairs(cx, cz, half * Math.SQRT2 + CORR_MAX + GATE_REACH + INF + STEP * 3)) add(this._siteNode(a), this._siteNode(b));
    const R = VILLAGE_DIRECT + CORR_MAX + STEP * 3 + INF;
    for (const v of this._villagesIn(x0 - R, z0 - R, x1 + R, z1 + R)) {
      const p = this._villageLink(v);
      if (p) add(this._villageNode(v), p);
    }
    return [...plans.values()];
  }

  // The plans of a REGION-block square (the tiles in it share them).
  _regionPlans(rx, rz) {
    const key = tileKey(rx, rz);
    let l = this._regions.get(key);
    if (!l) {
      l = this._plansNear(rx * REGION, rz * REGION, (rx + 1) * REGION, (rz + 1) * REGION);
      this._regions.set(key, l);
      if (this._regions.size > 400) this._regions.delete(this._regions.keys().next().value);
    }
    return l;
  }

  // ---------- Routing ----------

  // Where a road to (tx, tz) leaves node n: { x, z, y, ox, oz } (ox, oz: a point just outside).
  _gate(n, tx, tz) {
    if (n.kind === "village") {
      const d = Math.hypot(tx - n.x, tz - n.z) || 1;
      const ux = (tx - n.x) / d;
      const uz = (tz - n.z) / d;
      const x = Math.round(n.x + ux * VILLAGE_END);
      const z = Math.round(n.z + uz * VILLAGE_END);
      return { x, z, y: Math.max(SEA_LEVEL + 2, this._ground(x, z)), ox: n.x + ux * (VILLAGE_END + STEP * 1.6), oz: n.z + uz * (VILLAGE_END + STEP * 1.6) };
    }
    // An airport: behind its apron, or at either end of it (never across the runways).
    const s = n.site;
    const S = this.sites;
    const r = s.rect;
    const am = s.apron ? (s.apron.v0 + s.apron.v1) / 2 : 0;
    const au = s.apron ? (s.apron.u0 + s.apron.u1) / 2 : 0;
    const cands = [
      [au, r.v1 + 1, 0, 1],
      [r.u0 - 1, am, -1, 0],
      [r.u1 + 1, am, 1, 0],
    ];
    let best = null;
    let bd = Infinity;
    for (const [u, v, du, dv] of cands) {
      const [x, z] = S.toWorld(s, u, v);
      const d = Math.hypot(tx - x, tz - z);
      if (d < bd) {
        bd = d;
        const [ox, oz] = S.toWorld(s, u + du * STEP * 1.6, v + dv * STEP * 1.6);
        best = { x: Math.round(x), z: Math.round(z), y: s.y, ox, oz };
      }
    }
    return best;
  }

  route(plan) {
    let r = this._routes.get(plan.key);
    if (r) return r;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    r = this._routeOf(plan);
    this.stats.routes++;
    if (t0) this.stats.routeMs += performance.now() - t0;
    this._routes.set(plan.key, r);
    if (this._routes.size > 3000) this._routes.delete(this._routes.keys().next().value);
    return r;
  }

  _routeOf(plan) {
    const { a, b } = plan;
    const A = this._gate(a, b.x, b.z);
    const B = this._gate(b, a.x, a.z);
    const L = Math.hypot(B.x - A.x, B.z - A.z);
    const M = Math.max(CORR_MIN, Math.min(CORR_MAX, L * 0.3));
    const gx0 = Math.floor((Math.min(A.ox, B.ox) - M) / STEP);
    const gz0 = Math.floor((Math.min(A.oz, B.oz) - M) / STEP);
    const W = Math.floor((Math.max(A.ox, B.ox) + M) / STEP) - gx0 + 1;
    const H = Math.floor((Math.max(A.oz, B.oz) + M) / STEP) - gz0 + 1;
    const N = W * H;
    const hgt = new Float32Array(N).fill(NaN);
    const blk = new Uint8Array(N); // 0 unknown, 1 open, 2 blocked
    // Villages in the corridor (the road keeps off all of them but at its ends).
    const vill = this._villagesIn(gx0 * STEP - 80, gz0 * STEP - 80, (gx0 + W) * STEP + 80, (gz0 + H) * STEP + 80);
    const S = this.sites;
    const cellOpen = (i) => {
      if (blk[i]) return blk[i] === 1;
      const x = (gx0 + (i % W)) * STEP + STEP / 2;
      const z = (gz0 + Math.floor(i / W)) * STEP + STEP / 2;
      let open = true;
      const s = S.siteAt(x, z);
      if (s) {
        const [u, v] = S.toLocal(s, x, z);
        if (S._outside(s, u, v) < 12) open = false;
      }
      if (open) for (const v of vill) if ((v.x - x) ** 2 + (v.z - z) ** 2 < 78 * 78) open = false;
      blk[i] = open ? 1 : 2;
      return open;
    };
    const height = (i) => {
      let h = hgt[i];
      if (h !== h) h = hgt[i] = this._ground((gx0 + (i % W)) * STEP + STEP / 2, (gz0 + Math.floor(i / W)) * STEP + STEP / 2);
      return h;
    };
    const cellOf = (x, z) => {
      const cx = Math.max(0, Math.min(W - 1, Math.floor(x / STEP) - gx0));
      const cz = Math.max(0, Math.min(H - 1, Math.floor(z / STEP) - gz0));
      return cz * W + cx;
    };
    const start = cellOf(A.ox, A.oz);
    const goal = cellOf(B.ox, B.oz);
    blk[start] = 1;
    blk[goal] = 1;
    const gxg = goal % W;
    const gzg = Math.floor(goal / W);
    const g = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const heap = new Heap();
    g[start] = 0;
    heap.push(Math.hypot((start % W) - gxg, Math.floor(start / W) - gzg) * STEP, start);
    const done = new Uint8Array(N);
    let found = false;
    let pops = 0;
    while (heap.size) {
      const c = heap.pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === goal) {
        found = true;
        break;
      }
      if (++pops > 60000) break;
      const cx = c % W;
      const cz = (c - cx) / W;
      const hc = height(c);
      for (const [dx, dz, len] of MOVES) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const ni = nz * W + nx;
        if (done[ni] || !cellOpen(ni)) continue;
        // (a knight's move: the cell it passes beside must be open too)
        if (len > 2 && !cellOpen(cz * W + nx - Math.sign(dx) * (Math.abs(dx) === 2 ? 1 : 0) + (Math.abs(dz) === 2 ? Math.sign(dz) * W : 0))) continue;
        const D = len * STEP;
        const hn = height(ni);
        const s = Math.abs(hn - hc) / D;
        let pen = s <= 0.07 ? 0 : Math.min(7, (s - 0.07) * 14);
        if (hn < SEA_LEVEL) pen += hn < SEA_LEVEL - 6 ? 10 : 3;
        const cost = g[c] + D * (1 + pen);
        if (cost < g[ni]) {
          g[ni] = cost;
          from[ni] = c;
          heap.push(cost + Math.hypot(nx - gxg, nz - gzg) * STEP, ni);
        }
      }
    }
    // The way: the gates and the cells between (a straight line if nothing was found).
    const pts = [[A.x, A.z], [A.ox, A.oz]];
    if (found) {
      const cells = [];
      for (let c = goal; c !== -1; c = from[c]) cells.push(c);
      cells.reverse();
      for (let k = 1; k < cells.length - 1; k++) pts.push([(gx0 + (cells[k] % W)) * STEP + STEP / 2, (gz0 + Math.floor(cells[k] / W)) * STEP + STEP / 2]);
    }
    pts.push([B.ox, B.oz], [B.x, B.z]);
    return this._finish(plan, A, B, this._smooth(pts));
  }

  // Corners cut into curves (Chaikin, the ends kept), then a point every SAMPLE blocks.
  _smooth(pts) {
    let p = pts;
    for (let it = 0; it < 3; it++) {
      const q = [p[0]];
      for (let i = 0; i < p.length - 1; i++) {
        const [ax, az] = p[i];
        const [bx, bz] = p[i + 1];
        if (i > 0) q.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
        if (i < p.length - 2) q.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
      }
      q.push(p[p.length - 1]);
      p = q;
    }
    const out = [p[0]];
    let carry = 0;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      let t = SAMPLE - carry;
      while (t < len) {
        out.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]);
        t += SAMPLE;
      }
      carry = len - (t - SAMPLE);
    }
    const last = p[p.length - 1];
    const pl = out[out.length - 1];
    if (Math.hypot(last[0] - pl[0], last[1] - pl[1]) < SAMPLE * 0.5) out.pop();
    out.push(last);
    return out;
  }

  // The height profile, bridges and tunnels of a road along its points.
  _finish(plan, A, B, pts) {
    const n = pts.length;
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    const s = new Float32Array(n);
    const gr = new Float32Array(n);
    const wet = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i][0];
      zs[i] = pts[i][1];
      if (i) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      gr[i] = this._ground(Math.round(xs[i]), Math.round(zs[i]));
      wet[i] = gr[i] < SEA_LEVEL ? 1 : 0;
    }
    // The target: the ground (over water: the banks either side), smoothed.
    let t = new Float32Array(n);
    for (let i = 0; i < n; i++) t[i] = wet[i] ? NaN : gr[i];
    for (let i = 0; i < n; i++) {
      if (t[i] === t[i]) continue;
      let j = i;
      while (j < n && t[j] !== t[j]) j++;
      const ya = i > 0 ? t[i - 1] : j < n ? t[j] : SEA_LEVEL + 2;
      const yb = j < n ? t[j] : ya;
      for (let k = i; k < j; k++) t[k] = Math.max(SEA_LEVEL + 4, ya + ((yb - ya) * (k - i + 1)) / (j - i + 1));
      i = j;
    }
    for (let pass = 0; pass < 2; pass++) {
      const u = new Float32Array(n);
      const R = 6;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let c = 0;
        for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) {
          sum += t[k];
          c++;
        }
        u[i] = sum / c;
      }
      t = u;
    }
    // Over water: 4 or more blocks over the sea; the ends at their gates; the grade held.
    const lb = new Float32Array(n).fill(-Infinity);
    for (let i = 0; i < n; i++) if (wet[i] || (i > 0 && wet[i - 1]) || (i < n - 1 && wet[i + 1])) lb[i] = SEA_LEVEL + 4;
    for (let i = 1; i < n; i++) lb[i] = Math.max(lb[i], lb[i - 1] - GRADE * (s[i] - s[i - 1]));
    for (let i = n - 2; i >= 0; i--) lb[i] = Math.max(lb[i], lb[i + 1] - GRADE * (s[i + 1] - s[i]));
    for (let i = 0; i < n; i++) if (t[i] < lb[i]) t[i] = lb[i];
    // (the reach of each end at the grade: between them, then one pass along
    // holds every step to the grade and still ends at B; two ends too far
    // apart in height for the grade meet on the straight line between them)
    const S = s[n - 1];
    for (let i = 0; i < n; i++) {
      let lo = Math.max(A.y - GRADE * s[i], B.y - GRADE * (S - s[i]));
      let hi = Math.min(A.y + GRADE * s[i], B.y + GRADE * (S - s[i]));
      if (lo > hi) lo = hi = A.y + ((B.y - A.y) * s[i]) / (S || 1);
      t[i] = Math.max(lo, Math.min(hi, t[i]));
    }
    t[0] = A.y;
    t[n - 1] = B.y;
    for (let i = 1; i < n - 1; i++) {
      const m = GRADE * (s[i] - s[i - 1]);
      t[i] = Math.max(t[i - 1] - m, Math.min(t[i - 1] + m, t[i]));
    }
    // Bridges and tunnels.
    const kinds = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (wet[i] || t[i] - gr[i] > BRIDGE_OVER) kinds[i] = 1;
      else if (gr[i] - t[i] > TUNNEL_UNDER) kinds[i] = 2;
    }
    const runs = (kind, fn) => {
      for (let i = 0; i < n; i++) {
        if (kinds[i] !== kind) continue;
        let j = i;
        while (j < n && kinds[j] === kind) j++;
        fn(i, j);
        i = j;
      }
    };
    // (a tunnel shorter than 24 blocks: a deep cut; none at the very ends)
    runs(2, (i, j) => {
      if (j - i < 6 || i < 3 || j > n - 3) for (let k = i; k < j; k++) kinds[k] = 0;
    });
    // (a bridge's ends reach a sample onto the land; short gaps between two bridges bridged)
    const br = kinds.slice();
    runs(1, (i, j) => {
      if (i > 1 && kinds[i - 1] === 0) br[i - 1] = 1;
      if (j < n - 1 && kinds[j] === 0) br[j] = 1;
    });
    for (let i = 0; i < n; i++) if (br[i] === 1) kinds[i] = 1;
    for (let i = 1; i < n - 1; i++) {
      if (kinds[i] !== 0 || kinds[i - 1] !== 1) continue;
      let j = i;
      while (j < n && kinds[j] === 0) j++;
      if (j < n && kinds[j] === 1 && j - i <= 3) for (let k = i; k < j; k++) kinds[k] = 1;
    }
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) ys[i] = Math.round(t[i] * 2) / 2;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, xs[i]);
      z0 = Math.min(z0, zs[i]);
      x1 = Math.max(x1, xs[i]);
      z1 = Math.max(z1, zs[i]);
    }
    return { key: plan.key, id: plan.key, a: plan.a.id, b: plan.b.id, aNode: plan.a, bNode: plan.b, n, xs, zs, ys, ground: gr, kinds, s, length: s[n - 1], x0, z0, x1, z1 };
  }

  // ---------- The tiles: which road segments pass near where ----------

  _tile(tx, tz) {
    const key = tileKey(tx, tz);
    let tile = this._tiles.get(key);
    if (tile) return tile;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const x0 = tx * TILE;
    const z0 = tz * TILE;
    const x1 = x0 + TILE;
    const z1 = z0 + TILE;
    const buckets = new Array(NB * NB).fill(null);
    const segs = [];
    for (const plan of this._regionPlans(Math.floor(x0 / REGION), Math.floor(z0 / REGION))) {
      // (the corridor the search keeps to, round the gates: nothing outside it)
      const { a, b } = plan;
      const L = Math.hypot(a.x - b.x, a.z - b.z);
      const M = Math.max(CORR_MIN, Math.min(CORR_MAX, L * 0.3)) + GATE_REACH + STEP * 3 + INF;
      if (Math.max(a.x, b.x) + M < x0 || Math.min(a.x, b.x) - M > x1 || Math.max(a.z, b.z) + M < z0 || Math.min(a.z, b.z) - M > z1) continue;
      const r = this.route(plan);
      if (r.x1 + INF < x0 || r.x0 - INF > x1 || r.z1 + INF < z0 || r.z0 - INF > z1) continue;
      for (let i = 0; i < r.n - 1; i++) {
        const sx0 = Math.min(r.xs[i], r.xs[i + 1]) - INF;
        const sx1 = Math.max(r.xs[i], r.xs[i + 1]) + INF;
        const sz0 = Math.min(r.zs[i], r.zs[i + 1]) - INF;
        const sz1 = Math.max(r.zs[i], r.zs[i + 1]) + INF;
        if (sx1 < x0 || sx0 >= x1 || sz1 < z0 || sz0 >= z1) continue;
        segs.push(r, i);
        const bx0 = Math.max(0, Math.floor((sx0 - x0) / BUCKET));
        const bx1 = Math.min(NB - 1, Math.floor((sx1 - x0) / BUCKET));
        const bz0 = Math.max(0, Math.floor((sz0 - z0) / BUCKET));
        const bz1 = Math.min(NB - 1, Math.floor((sz1 - z0) / BUCKET));
        for (let bz = bz0; bz <= bz1; bz++) {
          for (let bx = bx0; bx <= bx1; bx++) {
            const k = bz * NB + bx;
            (buckets[k] ||= []).push(r, i);
          }
        }
      }
    }
    tile = { buckets, segs, any: segs.length > 0 };
    this._tiles.set(key, tile);
    if (this._tiles.size > 6000) this._tiles.delete(this._tiles.keys().next().value);
    this.stats.tiles++;
    if (t0) this.stats.tileMs += performance.now() - t0;
    return tile;
  }

  // The nearest road segment within maxD (<= INF) of (wx, wz) into this._q, or null.
  _near(wx, wz, maxD = INF) {
    const tx = Math.floor(wx / TILE);
    const tz = Math.floor(wz / TILE);
    const tile = this._tile(tx, tz);
    if (!tile.any) return null;
    const list = tile.buckets[Math.floor((wz - tz * TILE) / BUCKET) * NB + Math.floor((wx - tx * TILE) / BUCKET)];
    if (!list) return null;
    return this._nearIn(list, wx, wz, maxD);
  }

  _nearIn(list, wx, wz, maxD) {
    let best = maxD * maxD;
    let br = null;
    let bi = 0;
    let bt = 0;
    for (let k = 0; k < list.length; k += 2) {
      const r = list[k];
      const i = list[k + 1];
      const ax = r.xs[i];
      const az = r.zs[i];
      const dx = r.xs[i + 1] - ax;
      const dz = r.zs[i + 1] - az;
      const l2 = dx * dx + dz * dz || 1;
      let t = ((wx - ax) * dx + (wz - az) * dz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - wx;
      const ez = az + dz * t - wz;
      const d2 = ex * ex + ez * ez;
      // (ties: the road with the lower key, so every thread picks the same)
      if (d2 < best || (d2 === best && br && r.key < br.key)) {
        best = d2;
        br = r;
        bi = i;
        bt = t;
      }
    }
    if (!br) return null;
    const q = this._q;
    const ax = br.xs[bi];
    const az = br.zs[bi];
    const dx = br.xs[bi + 1] - ax;
    const dz = br.zs[bi + 1] - az;
    const len = Math.hypot(dx, dz) || 1;
    q.d = Math.sqrt(best);
    q.route = br;
    q.i = bi;
    q.t = bt;
    q.y = br.ys[bi] + (br.ys[bi + 1] - br.ys[bi]) * bt;
    q.kind = bt < 0.5 ? br.kinds[bi] : br.kinds[bi + 1];
    q.s = br.s[bi] + (br.s[bi + 1] - br.s[bi]) * bt;
    q.dx = dx / len;
    q.dz = dz / len;
    // (+: to the right of the way along, seen from above with x east and z south)
    q.side = (wx - ax) * -q.dz + (wz - az) * q.dx;
    // (past a road's end the distance is to its end point: it ends in a rounded cap)
    return q;
  }

  // ---------- For the terrain ----------

  // The column's height with the roads' cuts and embankments (h: without them).
  adjust(wx, wz, h) {
    const q = this._near(wx, wz, INF);
    if (!q || q.kind !== 0) return h;
    const top = Math.floor(Math.round(q.y * 2) / 2);
    if (q.d <= this.core) return top;
    const e = q.d - this.core;
    const lo = top - e * FILL_SLOPE;
    const hi = top + e * CUT_SLOPE;
    if (h < lo) return Math.round(lo);
    if (h > hi) return Math.round(hi);
    return h;
  }

  // Whether a road (its levelled strip, a bridge) comes within `margin` of the column (trees keep off).
  covers(wx, wz, margin = 0) {
    const q = this._near(wx, wz, Math.min(INF, this.core + margin));
    return !!q && q.kind !== 2;
  }

  // The block on top of a road's column (0: none), as placeInChunk puts it.
  _topBlock(q) {
    const line = this._line(q);
    if (q.kind === 1) {
      if (q.d <= this.half) return line ? ROAD_LINE : ASPHALT;
      if (q.d <= this.core) return V.LIGHT_GRAY_CONCRETE;
      return 0;
    }
    if (q.d <= this.half) return line ? ROAD_LINE : ASPHALT;
    if (q.d <= this.core) return V.COARSE_DIRT;
    return 0;
  }

  // A line's block here: the dashed centre line, (generator 6) the solid edge lines.
  _line(q) {
    if (q.d <= 0.62) return Math.floor(q.s / 6) % 2 === 0;
    const e = this.W.edge;
    return !!e && q.d >= e[0] && q.d <= e[1];
  }

  // The far terrain's column on a road: { top, id } or null (a tunnel: the
  // ground over it). spread: a coarse cell's half size (the road drawn as
  // wide as the cell, so it reads from afar).
  lodTop(wx, wz, spread = 0) {
    // (a coarse cell is 2 * spread / 0.7 wide: the road drawn in each cell
    // whose middle lies within half a cell of its line, so it stays one
    // unbroken strip; past 32-block cells it is not drawn)
    if (spread > 12) return null;
    const reach = spread > 0 ? Math.max(this.half, spread / 0.7) : this.core;
    const q = this._near(wx, wz, reach);
    if (!q || q.kind === 2) return null;
    if (this.sites.covers(wx, wz, 0)) return null;
    const top = Math.floor(Math.round(q.y * 2) / 2);
    if (spread > 0) return { top: top + 1, id: ASPHALT };
    const id = this._topBlock(q);
    if (!id) return null;
    return { top: top + 1, id };
  }

  // The top block a road puts on the column (0: none): the far terrain's surface.
  surfaceAt(wx, wz) {
    const q = this._near(wx, wz, this.core);
    if (!q || q.kind === 2 || this.sites.covers(wx, wz, 0)) return 0;
    return this._topBlock(q);
  }

  // The road's blocks in a chunk: asphalt (slabs on the half steps), the
  // centre line, verges, fill under it, room cleared over it; bridges
  // (deck, parapets, pillars) and tunnels (lining, lamps).
  placeInChunk(blocks, cx, cz, hAt) {
    const S = CHUNK_SIZE;
    const bx = cx * S;
    const bz = cz * S;
    // (nothing near: one look at the chunk's middle bucket and its corners' tiles)
    const tile = this._tile(Math.floor(bx / TILE), Math.floor(bz / TILE));
    if (!tile.any) return;
    const idx = (x, y, z) => (y * S + z) * S + x;
    const S2 = this.sites;
    const HALF = this.half;
    const CORE = this.core;
    const W = this.W;
    for (let lz = 0; lz < S; lz++) {
      for (let lx = 0; lx < S; lx++) {
        const wx = bx + lx;
        const wz = bz + lz;
        const q = this._near(wx, wz, CORE + 1);
        if (!q) continue;
        if (S2.covers(wx, wz, 0)) continue;
        const yq = Math.round(q.y * 2) / 2;
        let h = Math.floor(yq);
        const slab = yq - h >= 0.5;
        const kind = q.kind;
        const d = q.d;
        const line = this._line(q);
        if (kind === 0) {
          if (d > CORE) continue;
          // (where another road's strip set the ground, the ground's: no step)
          const hc = hAt(lx, lz);
          const own = hc === h;
          h = hc;
          if (h < 2 || h + 20 >= WORLD_HEIGHT) continue;
          this._fill(blocks, idx, lx, lz, h);
          if (d <= HALF) {
            blocks[idx(lx, h, lz)] = line ? ROAD_LINE : ASPHALT;
            this._clear(blocks, idx, lx, lz, h + 1, h + 20);
            if (slab && own) blocks[idx(lx, h + 1, lz)] = line ? ROAD_LINE_SLAB : ASPHALT_SLAB;
          } else {
            blocks[idx(lx, h, lz)] = V.COARSE_DIRT;
            this._clear(blocks, idx, lx, lz, h + 1, h + 20);
          }
        } else if (kind === 1) {
          if (h < 3 || h + 8 >= WORLD_HEIGHT) continue;
          // A bridge: the deck (asphalt, a curb, a parapet), two layers of concrete under it, pillars.
          if (d <= CORE) {
            blocks[idx(lx, h, lz)] = d <= HALF ? (line ? ROAD_LINE : ASPHALT) : V.LIGHT_GRAY_CONCRETE;
            blocks[idx(lx, h - 1, lz)] = V.LIGHT_GRAY_CONCRETE;
            blocks[idx(lx, h - 2, lz)] = d > HALF - 1.5 || Math.floor(q.s / 4) % 2 === 0 ? V.LIGHT_GRAY_CONCRETE : this._keep(blocks[idx(lx, h - 2, lz)]);
            this._clear(blocks, idx, lx, lz, h + 1, h + 7);
            if (slab && d <= HALF) blocks[idx(lx, h + 1, lz)] = line ? ROAD_LINE_SLAB : ASPHALT_SLAB;
            if (d > HALF + 1) blocks[idx(lx, h + 1, lz)] = V.STONE_BRICK_WALL;
            // (pillars every 24 blocks, down to the ground or the sea's floor)
            if (q.s % 24 < 3 && d <= W.pillar) {
              for (let y = h - 3; y >= 1; y--) {
                const id = blocks[idx(lx, y, lz)];
                if (id !== BLOCK.AIR && id !== BLOCK.WATER && id !== V.ICE && id !== BLOCK.SEAGRASS && id !== BLOCK.KELP && id !== BLOCK.TALL_GRASS) break;
                blocks[idx(lx, y, lz)] = V.STONE_BRICKS;
              }
            }
          } else if (d <= CORE + 1) {
            continue;
          }
        } else {
          if (d > CORE || h < 3 || h + 10 >= WORLD_HEIGHT) continue;
          // A tunnel: the road, its bore (a rounded ceiling), lined where it is in the rock, lamps.
          this._fill(blocks, idx, lx, lz, h);
          blocks[idx(lx, h, lz)] = d <= HALF ? (line ? ROAD_LINE : ASPHALT) : V.STONE_BRICKS;
          const roof = h + (d <= W.bore[0] ? W.boreH[0] : d <= W.bore[1] ? W.boreH[1] : W.boreH[2]);
          for (let y = h + 1; y < roof; y++) blocks[idx(lx, y, lz)] = BLOCK.AIR;
          if (slab && d <= HALF) blocks[idx(lx, h + 1, lz)] = line ? ROAD_LINE_SLAB : ASPHALT_SLAB;
          if (blocks[idx(lx, roof, lz)] !== BLOCK.AIR) blocks[idx(lx, roof, lz)] = d <= 0.62 && q.s % 16 < 1.5 ? TUNNEL_LAMP : V.STONE_BRICKS;
          if (d > W.bore[1]) for (let y = h + 1; y < roof; y++) if (blocks[idx(lx, y + 0, lz)] === BLOCK.AIR && d > 5.6) blocks[idx(lx, y, lz)] = BLOCK.AIR;
        }
      }
    }
    // Tunnel walls: the rock beside the bore lined (the columns just outside it).
    for (let lz = 0; lz < S; lz++) {
      for (let lx = 0; lx < S; lx++) {
        const q = this._near(bx + lx, bz + lz, CORE + 1.5);
        if (!q || q.kind !== 2 || q.d <= CORE) continue;
        const h = Math.floor(Math.round(q.y * 2) / 2);
        if (h < 3 || h + 8 >= WORLD_HEIGHT) continue;
        for (let y = h; y <= h + 6; y++) {
          const i = idx(lx, y, lz);
          if (blocks[i] !== BLOCK.AIR && blocks[i] !== BLOCK.WATER) blocks[i] = V.STONE_BRICKS;
        }
      }
    }
  }

  _keep(id) {
    return id;
  }

  // Solid ground under a road (a cave or a hollow under it filled).
  _fill(blocks, idx, lx, lz, h) {
    for (let y = h - 1; y >= Math.max(1, h - 4); y--) {
      const i = idx(lx, y, lz);
      const id = blocks[i];
      if (id === BLOCK.AIR || id === BLOCK.WATER || id === V.LAVA) blocks[i] = BLOCK.STONE;
    }
  }

  // Whatever stands over a road (trees, plants, overhanging rock) cleared.
  _clear(blocks, idx, lx, lz, y0, y1) {
    for (let y = y0; y <= Math.min(WORLD_HEIGHT - 1, y1); y++) {
      const i = idx(lx, y, lz);
      if (blocks[i] !== BLOCK.WATER) blocks[i] = BLOCK.AIR;
    }
  }

  // ---------- For the game (world.roads) ----------

  // The nearest road point within maxDist of (x, z), or null (see the top of this file).
  nearest(x, z, maxDist = 64) {
    const tx0 = Math.floor((x - maxDist) / TILE);
    const tx1 = Math.floor((x + maxDist) / TILE);
    const tz0 = Math.floor((z - maxDist) / TILE);
    const tz1 = Math.floor((z + maxDist) / TILE);
    let best = null;
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = this._tile(tx, tz);
        if (!tile.any) continue;
        const q = this._nearIn(tile.segs, x, z, best ? best.dist : maxDist);
        if (q && (!best || q.d < best.dist)) best = this._point(q);
      }
    }
    return best;
  }

  _point(q) {
    const r = q.route;
    const yq = Math.round(q.y * 2) / 2;
    return {
      x: r.xs[q.i] + (r.xs[q.i + 1] - r.xs[q.i]) * q.t,
      z: r.zs[q.i] + (r.zs[q.i + 1] - r.zs[q.i]) * q.t,
      y: Math.floor(yq) + 1 + (yq % 1 ? 0.5 : 0),
      dirX: q.dx,
      dirZ: q.dz,
      heading: Math.atan2(-q.dx, -q.dz),
      dist: q.d,
      side: q.side,
      edge: r.id,
      s: q.s,
      kind: KIND_NAMES[q.kind],
      halfWidth: this.half,
      onAsphalt: q.d <= this.half,
      core: this.core, // (Round 24: the levelled strip's half width: the asphalt and its verges)
    };
  }

  // The drivable surface's height at (x, z) on a road's asphalt (null off it or over a pad).
  surfaceY(x, z) {
    const q = this._near(Math.floor(x), Math.floor(z), this.half + 0.5);
    if (!q) return null;
    const yq = Math.round(q.y * 2) / 2;
    return Math.floor(yq) + 1 + (yq % 1 ? 0.5 : 0);
  }

  // A road by its id (routed if need be), with its points as x, y (the surface), z triples.
  edge(id) {
    let r = this._routes.get(id);
    if (!r) {
      const plan = this._planOf(id);
      if (!plan) return null;
      r = this.route(plan);
    }
    return this._public(r);
  }

  _public(r) {
    if (!r.points) {
      const p = new Float32Array(r.n * 3);
      for (let i = 0; i < r.n; i++) {
        p[i * 3] = r.xs[i];
        p[i * 3 + 1] = Math.floor(r.ys[i]) + 1 + (r.ys[i] % 1 ? 0.5 : 0);
        p[i * 3 + 2] = r.zs[i];
      }
      r.points = p;
    }
    return { id: r.id, a: r.a, b: r.b, aNode: r.aNode, bNode: r.bNode, length: r.length, points: r.points, kinds: r.kinds };
  }

  // (a road's plan from its id: the two nodes' ids)
  _planOf(id) {
    const [ia, ib] = id.split("|");
    const node = (nid) => {
      const [kind, xz] = nid.split(":");
      const [x, z] = xz.split(",").map(Number);
      if (kind === "village") {
        const v = this._villagesIn(x, z, x, z)[0];
        return v ? this._villageNode(v) : null;
      }
      const s = this._sitesWithin(x, z, 2).find((o) => o.id === nid);
      return s ? this._siteNode(s) : null;
    };
    const a = node(ia);
    const b = node(ib);
    return a && b ? { key: id, a, b } : null;
  }

  // A node's middle, where the roads that end at it are joined (pathBetween):
  // an airport's apron (its level pad), a village's middle.
  _middle(n) {
    if (n.kind === "village") return { x: n.x, y: n.y + 1, z: n.z };
    const s = n.site;
    const u = s.apron ? (s.apron.u0 + s.apron.u1) / 2 : 0;
    const v = s.apron ? (s.apron.v0 + s.apron.v1) / 2 : 0;
    const [x, z] = this.sites.toWorld(s, u, v);
    return { x, y: s.y + 1, z };
  }

  // Every road passing within r of (x, z).
  edgesNear(x, z, r = 256) {
    const out = new Map();
    for (let tz = Math.floor((z - r) / TILE); tz <= Math.floor((z + r) / TILE); tz++) {
      for (let tx = Math.floor((x - r) / TILE); tx <= Math.floor((x + r) / TILE); tx++) {
        const tile = this._tile(tx, tz);
        for (let k = 0; k < tile.segs.length; k += 2) {
          const rt = tile.segs[k];
          if (out.has(rt.id)) continue;
          const i = tile.segs[k + 1];
          if (Math.hypot(rt.xs[i] - x, rt.zs[i] - z) <= r + INF + SAMPLE) out.set(rt.id, this._public(rt));
        }
      }
    }
    return [...out.values()];
  }

  // The airports and villages within r of (x, z).
  nodesNear(x, z, r = 3000) {
    const out = [];
    for (const s of this._sitesWithin(x, z, r)) out.push(this._siteNode(s));
    for (const v of this._villagesIn(x - r, z - r, x + r, z + r)) if (Math.hypot(v.x - x, v.z - z) <= r) out.push(this._villageNode(v));
    return out;
  }

  // The roads joining the nodes round a box (for pathBetween): Map id -> [edge plan, ...].
  _graph(x0, z0, x1, z1) {
    const adj = new Map();
    const nodes = new Map();
    const add = (a, b) => {
      const [p, q] = a.id < b.id ? [a, b] : [b, a];
      const key = `${p.id}|${q.id}`;
      for (const [n, o] of [[p, q], [q, p]]) {
        nodes.set(n.id, n);
        let l = adj.get(n.id);
        if (!l) adj.set(n.id, (l = []));
        if (!l.some((e) => e.key === key)) l.push({ key, a: p, b: q, to: o });
      }
    };
    for (const [p, q] of this._airportPairs((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2)) add(this._siteNode(p), this._siteNode(q));
    for (const v of this._villagesIn(x0 - VILLAGE_DIRECT, z0 - VILLAGE_DIRECT, x1 + VILLAGE_DIRECT, z1 + VILLAGE_DIRECT)) {
      const p = this._villageLink(v);
      if (p) add(this._villageNode(v), p);
    }
    return { adj, nodes };
  }

  // The way by road between two places ({ x, z } or node ids): the nearest
  // node to each (within 4000 blocks), then the shortest way between them
  // along the roads (Dijkstra over the network round them).
  pathBetween(a, b, { margin = 4000 } = {}) {
    const pos = (p) => {
      if (typeof p === "string") {
        const [, xz] = p.split(":");
        const [x, z] = xz.split(",").map(Number);
        return { x, z, id: p };
      }
      return { x: p.x, z: p.z, id: p.id };
    };
    const A = pos(a);
    const B = pos(b);
    const x0 = Math.min(A.x, B.x) - margin;
    const z0 = Math.min(A.z, B.z) - margin;
    const x1 = Math.max(A.x, B.x) + margin;
    const z1 = Math.max(A.z, B.z) + margin;
    const { adj, nodes } = this._graph(x0, z0, x1, z1);
    const closest = (p) => {
      if (p.id && nodes.has(p.id)) return p.id;
      let best = null;
      let bd = 4000;
      for (const n of nodes.values()) {
        const d = Math.hypot(n.x - p.x, n.z - p.z);
        if (d < bd) {
          bd = d;
          best = n.id;
        }
      }
      return best;
    };
    const sa = closest(A);
    const sb = closest(B);
    if (!sa || !sb) return null;
    // Dijkstra by the straight distance between nodes (each road's real length once routed).
    const dist = new Map([[sa, 0]]);
    const prev = new Map();
    const open = new Set([sa]);
    while (open.size) {
      let c = null;
      let cd = Infinity;
      for (const id of open) {
        const d = dist.get(id);
        if (d < cd || (d === cd && id < c)) {
          cd = d;
          c = id;
        }
      }
      open.delete(c);
      if (c === sb) break;
      for (const e of adj.get(c) || []) {
        const o = e.to;
        if (o.x < x0 || o.x > x1 || o.z < z0 || o.z > z1) continue;
        const nd = cd + Math.hypot(o.x - nodes.get(c).x, o.z - nodes.get(c).z);
        if (nd < (dist.get(o.id) ?? Infinity)) {
          dist.set(o.id, nd);
          prev.set(o.id, { from: c, e });
          open.add(o.id);
        }
      }
    }
    if (!dist.has(sb)) return null;
    const chain = [];
    for (let c = sb; c !== sa; c = prev.get(c).from) chain.push(prev.get(c));
    chain.reverse();
    const out = [];
    const ids = [sa];
    const edges = [];
    let length = 0;
    for (const { from, e } of chain) {
      const r = this.route(e);
      const p = this._public(r);
      const fwd = r.a === from;
      // (between two roads: through the node, an airport's apron or a village's middle)
      if (out.length) {
        const m = this._middle(nodes.get(from));
        out.push(m.x, m.y, m.z);
      }
      edges.push(r.id);
      ids.push(fwd ? r.b : r.a);
      length += r.length;
      for (let k = 0; k < r.n; k++) {
        const i = fwd ? k : r.n - 1 - k;
        out.push(p.points[i * 3], p.points[i * 3 + 1], p.points[i * 3 + 2]);
      }
    }
    return { nodes: ids, edges, points: out, length };
  }
}
