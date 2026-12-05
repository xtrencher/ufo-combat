// (Round 23) Generator 5's land (worldtype.js GEN_TERRAIN_V3, terrain
// option terrainV3): the parts of TerrainGenerator._baseInfoV3 that are not
// the older fields, and what chunk generation adds for them. Pure logic (no
// three.js): the chunk and far-terrain workers run it too.
//
//   Lone giant peaks: about one grid cell in two (PEAK_CELL) holds a single
//   peak rising from whatever is round it to the top of the world: a horn
//   (sharp, with arêtes), a volcano (a cone with a ragged crater) or a
//   massif (a main summit with satellites). Never in the sea.
//   Canyons: long winding gorges where a warped low-frequency field crosses
//   zero (canyonField), in "canyon country" (a raised plateau of layered
//   rock, a few kilometres across) and through about two ranges in five.
//   The floor is 30-70 blocks wide, with a river in it (at the sea's level)
//   or dry; the walls are stepped cliffs of banded rock 50-90 blocks high,
//   so a jet fits between them. Chunk generation adds rock arches high over
//   some of them and undercut alcoves at the foot of the walls.
import { hash2 } from "./noise.js";
import { SEA_LEVEL } from "./constants.js";
import { BLOCK } from "./blocks.js";
import * as V from "./content/ids.js";

function smooth01(t) {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

// ---------- Lone giant peaks ----------

export const PEAK_CELL = 2400;
const PEAK_CHANCE = 0.55;
const PEAK_SALT = 0x9e11a7c3;
export const PEAK_TOP_MIN = 118; // (raw heights: the knee turns 118-123.5 into ~118-122)
export const PEAK_TOP_MAX = 123.5;

// The peak of grid cell (cx, cz), or null. landAt(x, z): whether the column is land.
export function peakOfCell(T, cx, cz, landAt) {
  const cache = (T._v3peaks ||= new Map());
  const key = (cx + 32768) * 65536 + (cz + 32768);
  if (cache.has(key)) return cache.get(key);
  let p = null;
  const s = (T.seed ^ PEAK_SALT) >>> 0;
  if (hash2(s, cx, cz) < PEAK_CHANCE) {
    const R = Math.round(300 + 190 * hash2(s ^ 0x11, cx, cz));
    const m = R + 12; // (the whole disc in its own cell: one cell to look in)
    const x = cx * PEAK_CELL + m + Math.floor(hash2(s ^ 0x22, cx, cz) * (PEAK_CELL - 2 * m));
    const z = cz * PEAK_CELL + m + Math.floor(hash2(s ^ 0x33, cx, cz) * (PEAK_CELL - 2 * m));
    if (landAt(x, z) && landAt(x + R * 0.6, z) && landAt(x - R * 0.6, z) && landAt(x, z + R * 0.6) && landAt(x, z - R * 0.6)) {
      const k = hash2(s ^ 0x44, cx, cz);
      const type = k < 0.5 ? "horn" : k < 0.75 ? "volcano" : "massif";
      const rot = hash2(s ^ 0x55, cx, cz) * Math.PI * 2;
      const sat = [];
      if (type === "massif") {
        const ns = 2 + (hash2(s ^ 0x66, cx, cz) < 0.5 ? 1 : 0);
        for (let i = 0; i < ns; i++) {
          const a = rot + (i / ns) * Math.PI * 2 + (hash2(s ^ 0x77, cx * 3 + i, cz) - 0.5);
          const r = R * (0.3 + 0.14 * hash2(s ^ 0x88, cx * 3 + i, cz));
          sat.push({ dx: Math.cos(a) * r, dz: Math.sin(a) * r, r: R * (0.34 + 0.08 * hash2(s ^ 0x99, cx * 3 + i, cz)), k: 0.78 + 0.12 * hash2(s ^ 0xaa, cx * 3 + i, cz) });
        }
      }
      p = {
        x,
        z,
        R,
        type,
        rot,
        aretes: 3 + Math.floor(hash2(s ^ 0xbb, cx, cz) * 3),
        // (a volcano's rim under the knee: the knee would flatten its ring)
        top: type === "volcano" ? 109 + 6 * hash2(s ^ 0xcc, cx, cz) : PEAK_TOP_MIN + (PEAK_TOP_MAX - PEAK_TOP_MIN) * hash2(s ^ 0xcc, cx, cz),
        crater: 0.075 + 0.035 * hash2(s ^ 0xdd, cx, cz),
        sat,
      };
    }
  }
  cache.set(key, p);
  if (cache.size > 4096) cache.delete(cache.keys().next().value);
  return p;
}

// The peak whose disc covers (wx, wz), or null.
export function peakAt(T, wx, wz, landAt) {
  const p = peakOfCell(T, Math.floor(wx / PEAK_CELL), Math.floor(wz / PEAK_CELL), landAt);
  if (!p) return null;
  const dx = wx - p.x;
  const dz = wz - p.z;
  return dx * dx + dz * dz < p.R * p.R ? p : null;
}

// How much of the way from `height` to the peak's top column (wx, wz) is
// lifted, 0-1 (0 at the disc's edge with a level tangent, 1 at the summit).
export function peakShape(n, p, wx, wz) {
  const dx = wx - p.x;
  const dz = wz - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const t = d / p.R;
  if (t >= 1) return 0;
  const a = Math.atan2(dz, dx);
  let g;
  if (p.type === "volcano") {
    // A cone (concave flanks), a crater a few blocks deep, its rim ragged (one high point).
    const tc = p.crater;
    const rimG = Math.pow(1 - tc, 2.1);
    g = Math.pow(1 - t, 2.1) / rimG;
    if (t < tc) g = 1 - ((tc - t) / tc) * 0.16;
    g *= 1 - 0.03 * (1 - Math.cos(a - p.rot)) - 0.008 * (1 - Math.cos(3 * a + p.rot)); // (its rim highest on one side)
    if (t > tc) g += 0.1 * (t - tc) * (1 - t) * n.perlin2(wx * 0.04 + 3.1, wz * 0.04 - 7.7);
  } else {
    // A horn: steep near the top, arêtes running out from it, gullies between them.
    const p0 = p.type === "massif" ? 2.15 : 2.35;
    // (and a pointed tip over the inner tenth: the summit a point, not a dome)
    const tip = t < 0.1 ? Math.pow(1 - t / 0.1, 1.5) : 0;
    g = 0.84 * Math.pow(1 - t, p0) + 0.16 * tip;
    const ar = Math.pow(Math.abs(Math.cos((p.aretes / 2) * (a - p.rot))), 6);
    g *= 1 + 1.3 * ar * t * Math.sqrt(t) * (1 - t);
    g += 0.04 * t * (1 - t) * 4 * n.perlin2(wx * 0.033 - 11.3, wz * 0.033 + 5.9);
    for (const s of p.sat) {
      const sx = wx - p.x - s.dx;
      const sz = wz - p.z - s.dz;
      const ts = Math.sqrt(sx * sx + sz * sz) / s.r;
      if (ts < 1) g = Math.max(g, s.k * Math.pow(1 - ts, 2.1) * (1 - t * t));
    }
  }
  return g < 0 ? 0 : g > 1 ? 1 : g;
}

// ---------- Canyons ----------

const CF = 1 / 1250; // the canyon lines' field (zero crossings ~600-1300 blocks apart, kilometres long)
const CWF = 1 / 460;
const CWA = 120; // (blocks the lines meander by)
export const CANYON_MAX_HALF = 40 + 95 / 1.7; // (the widest a canyon reaches from its line)

export function canyonField(n, x, z) {
  const qx = x + n.perlin2(x * CWF + 31.4, z * CWF - 8.2) * CWA;
  const qz = z + n.perlin2(x * CWF - 17.9, z * CWF + 44.1) * CWA;
  return n.perlin2(qx * CF + 5.3, qz * CF - 9.6) + 0.16 * n.perlin2(qx * CF * 3.7 - 2.2, qz * CF * 3.7 + 7.1);
}

// The canyon at column (wx, wz): its line's distance (blocks) and the
// cross-section there, or null when the column is too far from a line.
// out: reused object.
export function canyonAt(n, wx, wz, out) {
  const f0 = canyonField(n, wx, wz);
  // (the steepest the field gets is ~0.006 a block: farther than this from zero, no canyon reaches)
  if (Math.abs(f0) > 0.0062 * CANYON_MAX_HALF) return null;
  const gx = (canyonField(n, wx + 2, wz) - f0) / 2;
  const gz = (canyonField(n, wx, wz + 2) - f0) / 2;
  const g = Math.sqrt(gx * gx + gz * gz);
  const d = Math.abs(f0) / Math.max(g, 1e-5);
  if (d > CANYON_MAX_HALF) return null;
  // Along the canyon: its floor's width, the walls' steepness, the river or a dry floor.
  const wv = Math.max(-1, Math.min(1, n.perlin2(wx / 520 + 3.7, wz / 520 - 6.1) * 1.5));
  const sv = Math.max(-1, Math.min(1, n.perlin2(wx / 700 - 9.9, wz / 700 + 2.4) * 1.5));
  const rv = n.perlin2(wx / 1600 + 1.1, wz / 1600 + 8.8);
  const lv = n.perlin2(wx / 900 - 4.4, wz / 900 - 2.2);
  out.d = d;
  out.half = 16 + 24 * (wv * 0.5 + 0.5); // the floor's half width: 16-40
  out.steep = 1.7 + 3 * (sv * 0.5 + 0.5); // the walls: 1.7-4.7 blocks up a block across
  out.river = smooth01((rv + 0.12) / 0.14); // 1: a river in the floor
  out.layers = 3 + Math.floor((lv * 0.5 + 0.5) * 4.99); // ledges up the walls: 3-7
  out.dry = SEA_LEVEL + 6 + 4 * n.perlin2(wx / 300 - 6.6, wz / 300 + 1.9); // a dry floor's height
  // (the floor across: the river's channel in the middle, sand banks)
  const chan = out.river * (1 - smooth01((d - out.half * 0.42) / (out.half * 0.22)));
  out.floor = out.dry + (SEA_LEVEL + 2 - out.dry) * out.river - chan * 5;
  out.edge = out.dry + (SEA_LEVEL + 2 - out.dry) * out.river; // (the floor's height at the foot of the walls)
  return out;
}

// The canyon's profile height at the column given the ground's height there
// (`h`: the column's height before the canyon), or h where it does not cut.
// Sets c.wall (0-1: on the walls) and c.t (0 at the walls' foot, 1 at the rim).
export function canyonCut(c, h) {
  c.wall = 0;
  c.t = -1;
  const depth = h - c.edge;
  if (depth <= 4) return Math.min(h, c.d < c.half ? c.floor : h);
  if (c.d < c.half) return c.floor;
  const span = depth / c.steep;
  const t = (c.d - c.half) / span;
  if (t >= 1) return h;
  c.t = t;
  c.wall = 1;
  // Ledges: each step a cliff (most of it) and a narrow bench at its top.
  const f = t * c.layers;
  const i = Math.floor(f);
  const u = f - i;
  const s = smooth01(u / 0.74);
  return c.edge + depth * ((i + s) / c.layers);
}

// ---------- Banded rock (the canyon walls, the plateau's cliffs) ----------

const RED = [V.ORANGE_TERRACOTTA, BLOCK.TERRACOTTA, V.YELLOW_TERRACOTTA, V.RED_TERRACOTTA, V.SANDSTONE, V.ORANGE_TERRACOTTA, V.BROWN_TERRACOTTA, V.WHITE_TERRACOTTA, V.RED_TERRACOTTA, BLOCK.TERRACOTTA, V.LIGHT_GRAY_TERRACOTTA, V.ORANGE_TERRACOTTA, V.SANDSTONE, V.RED_TERRACOTTA];
const GREY = [BLOCK.STONE, V.ANDESITE, BLOCK.STONE, V.LIGHT_GRAY_TERRACOTTA, V.GRANITE, BLOCK.STONE, V.DIORITE, V.BROWN_TERRACOTTA, BLOCK.STONE, V.ANDESITE, BLOCK.TERRACOTTA, BLOCK.STONE, V.SANDSTONE, V.GRANITE];
// Per palette, the block of each y (with an offset of up to 64): bands 2-6 thick.
function bandTable(list, seed) {
  const out = new Uint16Array(256);
  let y = 0;
  let i = seed % list.length;
  let k = 0;
  while (y < 256) {
    const th = 2 + Math.floor(hash2(seed ^ 0x5eed, k++, 7) * 5);
    for (let j = 0; j < th && y < 256; j++) out[y++] = list[i];
    i = (i + 1 + (hash2(seed ^ 0xbeef, k, 3) < 0.25 ? 1 : 0)) % list.length;
  }
  return out;
}

export class RockBands {
  constructor(T) {
    this.T = T;
    this.red = bandTable(RED, T.seed >>> 0);
    this.grey = bandTable(GREY, (T.seed ^ 0x1234567) >>> 0);
  }
  // The table and offset of column (wx, wz): warm climates the red rock, the rest grey; the bands tilt gently.
  column(wx, wz) {
    const b = this.T.biomes;
    const t = b.tempNoise.fbm2(wx, wz, 3, 0.45, 2, 1 / 2200) * 1.2;
    const warm = t > 0.02 + 0.06 * this.T.noise.perlin2(wx / 400 + 9.1, wz / 400 - 3.3);
    const off = 64 + Math.round(this.T.noise.perlin2(wx / 260 - 1.7, wz / 260 + 4.2) * 7);
    return { table: warm ? this.red : this.grey, off };
  }
  at(wx, wz, y) {
    const c = this.column(wx, wz);
    return c.table[(y + c.off) & 255];
  }
}

// ---------- Arches and alcoves (chunk generation) ----------

const ARCH_CELL = 520;
const ARCH_SALT = 0x4a7c15e9;

// The arch of a grid cell (or null): a point on a canyon line found from
// the cell's jittered point, where the canyon is deep and its activity
// full. { x, z, ax, az (unit, across the canyon), span (half), thick,
// under (y of the opening's top at the middle), top, floor }.
export function archOfCell(T, cx, cz) {
  const cache = (T._v3arches ||= new Map());
  const key = (cx + 32768) * 65536 + (cz + 32768);
  if (cache.has(key)) return cache.get(key);
  let arch = null;
  const s = (T.seed ^ ARCH_SALT) >>> 0;
  if (hash2(s, cx, cz) < 0.45) {
    const n = T.noise;
    let x = (cx + 0.2 + 0.6 * hash2(s ^ 1, cx, cz)) * ARCH_CELL;
    let z = (cz + 0.2 + 0.6 * hash2(s ^ 2, cx, cz)) * ARCH_CELL;
    // Newton steps onto the line (the field's zero).
    let ok = false;
    for (let it = 0; it < 8; it++) {
      const f0 = canyonField(n, x, z);
      const gx = (canyonField(n, x + 2, z) - f0) / 2;
      const gz = (canyonField(n, x, z + 2) - f0) / 2;
      const g2 = gx * gx + gz * gz;
      if (g2 < 1e-12) break;
      x -= (f0 * gx) / g2;
      z -= (f0 * gz) / g2;
      if (Math.abs(f0) / Math.sqrt(g2) < 0.5) {
        ok = true;
        break;
      }
    }
    if (ok && Math.floor(x / ARCH_CELL) === cx && Math.floor(z / ARCH_CELL) === cz) {
      x = Math.round(x);
      z = Math.round(z);
      const f0 = canyonField(n, x, z);
      const gx = (canyonField(n, x + 2, z) - f0) / 2;
      const gz = (canyonField(n, x, z + 2) - f0) / 2;
      const g = Math.hypot(gx, gz) || 1;
      const info = T._baseInfo(x, z);
      const c = info.canyon;
      if (c && info.canyonA > 0.95 && c.river < 0.5 + 0.5 * hash2(s ^ 3, cx, cz)) {
        // The rim either side (the ground the walls rise to).
        const span = c.half + (info.canyonRim - c.edge) / c.steep;
        const rimA = T._baseInfo(Math.round(x + (gx / g) * (span + 6)), Math.round(z + (gz / g) * (span + 6))).height;
        const rimB = T._baseInfo(Math.round(x - (gx / g) * (span + 6)), Math.round(z - (gz / g) * (span + 6))).height;
        const rim = Math.min(rimA, rimB);
        const floor = Math.round(c.floor);
        if (rim - floor >= 56) {
          const top = rim - 2 - Math.floor(hash2(s ^ 4, cx, cz) * 6);
          const thick = 5 + Math.floor(hash2(s ^ 5, cx, cz) * 5);
          // (the opening's top: at least 44 over the floor, so a jet passes under it)
          const under = Math.max(floor + 42, top - thick - 4 - Math.floor(hash2(s ^ 6, cx, cz) * 8));
          if (top - under >= thick) arch = { x, z, ax: gx / g, az: gz / g, span: span + 4, thick, under, top, floor };
        }
      }
    }
  }
  cache.set(key, arch);
  if (cache.size > 4096) cache.delete(cache.keys().next().value);
  return arch;
}

// The y range [lo, hi] of rock an arch holds over column (wx, wz), or null.
export function archSpan(a, wx, wz) {
  const dx = wx - a.x;
  const dz = wz - a.z;
  const across = dx * a.ax + dz * a.az; // (along the arch: across the canyon)
  const along = -dx * a.az + dz * a.ax; // (along the canyon: the arch's thickness)
  const w = Math.abs(across) / a.span;
  if (w >= 1) return null;
  // Thicker toward its feet; the opening an ellipse.
  const half = (a.thick / 2) * (1 + 0.8 * w * w);
  if (Math.abs(along) > half) return null;
  const lo = Math.round(a.under - (a.under - a.floor) * (1 - Math.sqrt(1 - w * w)) * 0.92);
  const hi = Math.round(a.top - 2 * w * w + (Math.abs(along) > half - 1 ? -1 : 0));
  return hi >= lo ? [lo, hi] : null;
}

export function archesNear(T, x0, z0, x1, z1) {
  const out = [];
  const m = 140;
  for (let cz = Math.floor((z0 - m) / ARCH_CELL); cz <= Math.floor((z1 + m) / ARCH_CELL); cz++) {
    for (let cx = Math.floor((x0 - m) / ARCH_CELL); cx <= Math.floor((x1 + m) / ARCH_CELL); cx++) {
      const a = archOfCell(T, cx, cz);
      if (a) out.push(a);
    }
  }
  return out;
}

// The rock arch's top over column (wx, wz) (the far terrain draws it), or -1.
export function archTopAt(T, wx, wz) {
  for (const a of archesNear(T, wx, wz, wx, wz)) {
    const s = archSpan(a, wx, wz);
    if (s) return s[1];
  }
  return -1;
}
