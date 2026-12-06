// Round 23.D tests: generator 5 (worldtype.js GEN_TERRAIN_V3 = 5): giant
// mountains and lone peaks, canyons, and roads (js/terrain-v3.js, terrain.js
// _baseInfoV3, js/roads.js, js/content/roads.js).
// In Node (the generator):
//   - the gating: a new world (either type) gets generator 5, its roads only
//     in a Missions world; a world saved with 4 or less keeps its own; the
//     options reach the generator and World;
//   - the older generators (1-4) are byte-identical (r22-terrain-tests.mjs's
//     fingerprints, generator 4's from the Round 22 code);
//   - giant ranges and lone peaks tower over the rest, no flat tops, nothing
//     over the top of the world, as much land and sea as generator 4;
//   - canyons: 40-120 blocks wide, 60 or so deep, often a river, banded walls,
//     long (a kilometre or more), one near every start, room to fly through;
//   - roads: every village and nearly every airport joined to the home
//     airport, the grade held, bridges over water, the surface drivable in the
//     real chunks, nearest() and pathBetween();
//   - the far terrain (lod-mesher.js) is the chunks' over roads, bridges,
//     canyons and peaks;
//   - chunk generation time against generator 4's, and the roads' first cost.
// In the browser (the real game): a new Missions world on generator 5 with
// world.roads, its chunk workers' chunks (on a road, in a canyon) the main
// thread's block for block, the far terrain's tops the chunks'; a new
// Survival world on generator 5 without roads; no console errors.
//
//   node r23-terrain-tests.mjs [--only=substring] [--node] [--verbose]
// (GAME_ROOT=dir runs another copy of the game; SHOTS=dir saves screenshots.)
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.GAME_ROOT || path.join(__dirname, ".."));
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, ...rest] = a.slice(2).split("=");
      return [k, rest.length ? rest.join("=") : true];
    })
);
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const results = [];
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function check(name, fn) {
  if (args.only && !name.toLowerCase().includes(String(args.only).toLowerCase())) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push([name, true]);
    console.log(`  PASS  ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (err) {
    results.push([name, false]);
    console.log(`  FAIL  ${name}: ${err.message}`);
    if (args.verbose) console.log(err.stack);
  }
}

const { TerrainGenerator } = await imp("js/terrain.js");
const V3 = await imp("js/terrain-v3.js");
const { LodTerrain } = await imp("js/lod-mesher.js");
const { BLOCK } = await imp("js/blocks.js");
const { CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } = await imp("js/constants.js");
const RB = await imp("js/content/roads.js");
const WT = await imp("js/worldtype.js");

// The generators' options (worldtype.js terrainOptions).
const G4M = { sites: true, vanilla: true, bigAirports: true, terrainV2: true };
const G4S = { sites: false, vanilla: true, terrainV2: true };
const G5M = { ...G4M, terrainV3: true, roads: true };
const G5S = { ...G4S, terrainV3: true };
const SEEDS = [12345, 777, 42, 9001];
const ROAD_SEEDS = [12345, 777, 842645];
const ROAD_IDS = new Set([RB.ASPHALT, RB.ASPHALT_SLAB, RB.ROAD_LINE, RB.ROAD_LINE_SLAB]);
const FULL = { [RB.ASPHALT_SLAB]: RB.ASPHALT, [RB.ROAD_LINE_SLAB]: RB.ROAD_LINE };
const q = (a, p) => {
  const b = [...a].sort((x, y) => x - y);
  return b[Math.floor(p * (b.length - 1))];
};
const newChunk = (T, cx, cz) => {
  const c = { cx, cz, blocks: new Uint16Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
  T.generate(c);
  return c.blocks;
};
// A generator's chunks, kept: at(x, y, z) its block.
function chunks(T) {
  const cache = new Map();
  const get = (cx, cz) => {
    const k = `${cx},${cz}`;
    let b = cache.get(k);
    if (!b) cache.set(k, (b = newChunk(T, cx, cz)));
    return b;
  };
  return { at: (x, y, z) => get(x >> 4, z >> 4)[(y * CHUNK_SIZE + (z & 15)) * CHUNK_SIZE + (x & 15)], cache };
}

// ---------- Surveys ----------

// The tall summits of a seed (natural terrain) with how flat each one's top is.
function summitsOf(T, R = 6000, step = 90) {
  const H = (x, z) => T._baseInfo(x, z).height;
  const found = new Map();
  for (let x = -R; x < R; x += step) {
    for (let z = -R; z < R; z += step) {
      const i0 = T._baseInfo(x, z);
      if (i0.mountainT < 0.45 || i0.height < 80) continue;
      let bx = x;
      let bz = z;
      let bh = i0.height;
      for (let it = 0; it < 300; it++) {
        let moved = false;
        for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const h = H(bx + dx, bz + dz);
          if (h > bh) {
            bh = h;
            bx += dx;
            bz += dz;
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
      if (bh >= 96) found.set(`${bx >> 3},${bz >> 3}`, { x: bx, z: bz, h: bh });
    }
  }
  const tops = [];
  for (const s of [...found.values()].sort((a, b) => b.h - a.h)) {
    if (tops.length >= 30) break;
    if (tops.some((t) => Math.abs(t.x - s.x) <= 24 && Math.abs(t.z - s.z) <= 24)) continue;
    let highest = true;
    let near5 = 0;
    for (let dz = -12; dz <= 12 && highest; dz++) {
      for (let dx = -12; dx <= 12; dx++) {
        const h = H(s.x + dx, s.z + dz);
        if (h > s.h) {
          highest = false;
          break;
        }
        if (Math.abs(dx) <= 5 && Math.abs(dz) <= 5 && h >= s.h - 1) near5++;
      }
    }
    if (!highest) continue;
    let f8 = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      f8 += s.h - H(Math.round(s.x + Math.cos(a) * 8), Math.round(s.z + Math.sin(a) * 8));
    }
    const info = T._baseInfo(s.x, s.z);
    tops.push({ ...s, near5, f8: f8 / 16, zone: info.zone || 0, giant: info.giant || 0, peak: !!V3.peakAt(T, s.x, s.z, (x, z) => 1) });
  }
  return tops;
}

function landSurvey(T, R = 8000, step = 50) {
  let n = 0;
  let land = 0;
  let deep = 0;
  let over = 0;
  let mt = 0;
  let plateau = 0;
  for (let x = -R; x < R; x += step) {
    for (let z = -R; z < R; z += step) {
      const i = T._baseInfo(x, z);
      n++;
      if (i.height > SEA_LEVEL) land++;
      if (i.height < SEA_LEVEL - 12) deep++;
      if (i.height > 123) over++;
      if (i.mountainT > 0.3) {
        mt++;
        if (i.height >= 122) plateau++;
      }
    }
  }
  return { land: land / n, deep: deep / n, over, plateau: plateau / Math.max(1, mt) };
}

// A canyon's line near (x, z) (Newton steps onto the field's zero), or null.
function ontoLine(n, x, z) {
  for (let it = 0; it < 8; it++) {
    const f0 = V3.canyonField(n, x, z);
    const gx = (V3.canyonField(n, x + 2, z) - f0) / 2;
    const gz = (V3.canyonField(n, x, z + 2) - f0) / 2;
    const g2 = gx * gx + gz * gz;
    if (g2 < 1e-12) return null;
    x -= (f0 * gx) / g2;
    z -= (f0 * gz) / g2;
  }
  return [x, z];
}
function tangent(n, x, z) {
  const f0 = V3.canyonField(n, x, z);
  const gx = (V3.canyonField(n, x + 2, z) - f0) / 2;
  const gz = (V3.canyonField(n, x, z + 2) - f0) / 2;
  const g = Math.hypot(gx, gz) || 1;
  return [-gz / g, gx / g, gx / g, gz / g]; // along (2), across (2)
}
// The canyon's cross-section at a point of its line: floor, rim, width at mid-depth and at floor + 30.
function section(T, x, z) {
  const n = T.noise;
  const H = (a, b) => T._baseInfo(Math.round(a), Math.round(b)).height;
  const [, , ax, az] = tangent(n, x, z);
  const floor = H(x, z);
  let rimA = 0;
  let rimB = 0;
  for (let s = 0; s <= 150; s += 3) {
    rimA = Math.max(rimA, H(x + ax * s, z + az * s));
    rimB = Math.max(rimB, H(x - ax * s, z - az * s));
  }
  const rim = Math.min(rimA, rimB);
  const widthAt = (y) => {
    let a = 0;
    let b = 0;
    while (a < 220 && H(x + ax * a, z + az * a) < y) a++;
    while (b < 220 && H(x - ax * b, z - az * b) < y) b++;
    return a + b;
  };
  return { floor, rim, depth: rim - floor, width: widthAt((rim + floor) / 2), fly: widthAt(floor + 30) };
}
// Follows a canyon's line both ways from (x, z) while it stays a deep canyon: its length.
function canyonLength(T, x, z, maxLen = 4000) {
  const n = T.noise;
  let total = 0;
  for (const sign of [1, -1]) {
    let px = x;
    let pz = z;
    for (let s = 0; s < maxLen / 2; s += 16) {
      const [tx, tz] = tangent(n, px, pz);
      const p = ontoLine(n, px + sign * tx * 16, pz + sign * tz * 16);
      if (!p) break;
      if (Math.hypot(p[0] - px, p[1] - pz) > 40) break;
      [px, pz] = p;
      const i = T._baseInfo(Math.round(px), Math.round(pz));
      // (a canyon still: cut, and 30 blocks or more under the land it cuts)
      if (i.canyonA < 0.5 || i.canyonRim - i.height < 30) break;
      total += 16;
    }
  }
  return total;
}
// Canyon points of a seed (on lines, deep and fully cut).
function canyonPoints(T, R = 6000, step = 97) {
  const out = [];
  for (let x = -R; x < R; x += step) {
    for (let z = -R; z < R; z += step + 4) {
      const i = T._baseInfo(x, z);
      if (!i.canyon || i.canyonA < 0.9 || i.canyon.d > 60) continue;
      const p = ontoLine(T.noise, x, z);
      if (!p) continue;
      const c = T._baseInfo(Math.round(p[0]), Math.round(p[1]));
      if (c.canyonA < 0.9) continue;
      out.push({ x: p[0], z: p[1], river: c.river, info: c });
    }
  }
  return out;
}

// ---------- Node ----------

await check("the gating: a new world (either type) has generator 5, roads in a Missions world; a saved one keeps its own; the options reach the generator and World", async () => {
  const g = WT.terrainGenOf;
  // (Round 24: a new world has generator 6, generator 5 with wider roads: r24-car-tests.mjs)
  assert(WT.GEN_TERRAIN_V3 === 5 && WT.TERRAIN_GEN >= WT.GEN_TERRAIN_V3, "generator 5 or later is a new world's");
  assert(g("missions", undefined) === WT.TERRAIN_GEN && g("survival", undefined) === WT.TERRAIN_GEN, "a new world of either type");
  assert(g("missions", 4, { old: true }) === 4 && g("survival", 4, { old: true }) === 4 && g("missions", 3, { old: true }) === 3 && g("survival", undefined, { old: true }) === 3, "a saved world keeps its generator");
  assert(g("missions", 5, { old: true }) === 5 && g("missions", 99) === WT.TERRAIN_GEN, "a world saved with 5 keeps it (a newer number: the newest known)");
  const opts = (type, gen) => {
    WT.setWorldType(type, { gen });
    return JSON.stringify({ ...WT.terrainOptions(), gen: WT.terrainGen() });
  };
  assert(opts("missions", 5) === JSON.stringify({ ...G5M, gen: 5 }), opts("missions", 5));
  assert(opts("survival", 5) === JSON.stringify({ ...G5S, gen: 5 }), opts("survival", 5));
  assert(opts("missions", 4) === JSON.stringify({ ...G4M, gen: 4 }) && opts("survival", 4) === JSON.stringify({ ...G4S, gen: 4 }), "generator 4's options: no new key");
  WT.setWorldType("missions");
  const t5 = new TerrainGenerator(1, G5M);
  const s5 = new TerrainGenerator(1, G5S);
  const t4 = new TerrainGenerator(1, G4M);
  assert(t5._baseInfo === t5._baseInfoV3 && t5.roads && t5.bands && t5.options.terrainV3 && t5.options.roads, "generator 5 (Missions): its land and roads");
  assert(s5._baseInfo === s5._baseInfoV3 && !s5.roads && !s5.options.roads, "generator 5 (Survival): its land, no roads");
  assert(t4._baseInfo === t4._baseInfoV2 && !t4.roads && !t4.bands && !("terrainV3" in t4.options), "generator 4 as it was");
  // (asked for roads without generator 5's land, or without sites: none)
  assert(!new TerrainGenerator(1, { ...G4M, roads: true }).roads && !new TerrainGenerator(1, { ...G5S, roads: true }).roads, "roads only with generator 5 and sites");
  const src = fs.readFileSync(path.join(ROOT, "js/world.js"), "utf8");
  assert(/terrainOptions\?\.terrainV3\) this\.terrainOptions\.terrainV3 = true/.test(src) && /terrainOptions\?\.roads\) this\.terrainOptions\.roads = true/.test(src) && /get roads\(\)/.test(src), "World keeps the options and has world.roads");
});

await check("the older generators (1-5) are byte-identical (r22-terrain-tests.mjs's fingerprints)", async () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, "r22-terrain-tests.mjs"), "--node", "--only=byte-identical"], { env: { ...process.env, GAME_ROOT: ROOT }, encoding: "utf8", timeout: 600000 });
  const out = (r.stdout || "") + (r.stderr || "");
  assert(/PASS\s+the older generators are byte-identical/.test(out), out.trim().split("\n").slice(-4).join(" | "));
  const src = fs.readFileSync(path.join(__dirname, "r22-terrain-tests.mjs"), "utf8");
  assert(/"gen4 missions 777": "/.test(src) && /"gen4 survival 9001": "/.test(src), "generator 4's fingerprints are among them");
  assert(/"gen5 missions 12345": "/.test(src) && /"gen5 survival 9001": "/.test(src), "generator 5's fingerprints are among them (Round 24)");
});

const SURVEYS = {};
await check("giant mountains: giant ranges tower over the others, lone peaks over everything; no flat tops, nothing over the top; as much land and sea as before", async () => {
  const bad = [];
  const rows = [];
  const types = new Set();
  const avg = (l, f) => l.reduce((a, t) => a + f(t), 0) / Math.max(1, l.length);
  for (const seed of SEEDS) {
    const T5 = new TerrainGenerator(seed, G5S);
    const T4 = new TerrainGenerator(seed, G4S);
    const l5 = landSurvey(T5);
    const l4 = landSurvey(T4);
    const s5 = summitsOf(T5);
    SURVEYS[seed] = { s5 };
    const top3 = (l) => avg(l.slice(0, 3), (t) => t.h);
    const giants = s5.filter((t) => t.giant > 0.5 && !t.peak);
    const normal = s5.filter((t) => t.giant < 0.2 && !t.peak && t.zone < 0.3);
    // The lone peaks (their whole discs, wherever they are): how high, how far over the land round them.
    const H = (x, z) => T5._baseInfo(Math.round(x), Math.round(z)).height;
    const peaks = [];
    for (let cx = -3; cx < 3; cx++) {
      for (let cz = -3; cz < 3; cz++) {
        const p = V3.peakOfCell(T5, cx, cz, (x, z) => T5._baseInfo(x, z).height > SEA_LEVEL);
        if (!p) continue;
        types.add(p.type);
        let top = 0;
        for (let dz = -60; dz <= 60; dz += 3) for (let dx = -60; dx <= 60; dx += 3) top = Math.max(top, H(p.x + dx, p.z + dz));
        let edge = 0;
        for (let k = 0; k < 12; k++) edge += H(p.x + Math.cos(k / 1.9) * p.R * 1.05, p.z + Math.sin(k / 1.9) * p.R * 1.05) / 12;
        peaks.push({ type: p.type, top, rise: top - edge });
      }
    }
    // (the tall summits' tops: a mountain's or a peak's, not canyon country's mesas)
    const tall = s5.filter((t) => t.zone < 0.3 && t.h >= 106).slice(0, 10);
    const tall4 = summitsOf(T4).filter((t) => t.h >= 106).slice(0, 10);
    const tallest = Math.max(s5[0]?.h || 0, ...peaks.map((p) => p.top));
    // (a table: the 11 x 11 round the summit all within a block of it, no fall)
    const flat = tall.filter((t) => t.near5 > 110 || t.f8 < 0.8);
    rows.push(`${seed}: tallest ${tallest}, giant ranges' top 3 ${top3(giants).toFixed(1)} against the others' ${top3(normal).toFixed(1)}; lone peaks ${peaks.length}: tops ${peaks.map((p) => `${p.type[0]}${p.top}`).join(" ")}, rising ${Math.round(Math.min(...peaks.map((p) => p.rise)))}-${Math.round(Math.max(...peaks.map((p) => p.rise)))}; top ${tall.length} (106 or more): within a block of the summit ${avg(tall, (t) => t.near5).toFixed(0)} of 121 (gen 4 ${avg(tall4, (t) => t.near5).toFixed(0)}), fall at 8 blocks ${avg(tall, (t) => t.f8).toFixed(1)} (gen 4 ${avg(tall4, (t) => t.f8).toFixed(1)}); plateau ${(l5.plateau * 100).toFixed(2)}%; land ${(l5.land * 100).toFixed(1)}% (gen 4 ${(l4.land * 100).toFixed(1)}%)`);
    if (tallest < 116) bad.push(`${seed}: the tallest summit ${tallest}`);
    if (giants.length && normal.length && top3(giants) < top3(normal) + 4) bad.push(`${seed}: giant ranges ${top3(giants)} against ${top3(normal)}`);
    if (!giants.length) bad.push(`${seed}: no giant range`);
    if (peaks.length < 2) bad.push(`${seed}: ${peaks.length} lone peaks`);
    for (const p of peaks) if (p.top < (p.type === "volcano" ? 104 : 114) || p.rise < 40) bad.push(`${seed}: a ${p.type} ${p.top} high, rising ${p.rise}`);
    if (l5.over) bad.push(`${seed}: ${l5.over} columns over 123`);
    if (l5.plateau > 0.004) bad.push(`${seed}: plateau share ${l5.plateau}`);
    if (avg(tall, (t) => t.near5) > 60 || avg(tall, (t) => t.f8) < 3) bad.push(`${seed}: the top 10 on average ${avg(tall, (t) => t.near5)} of 121, fall ${avg(tall, (t) => t.f8)}`);
    if (flat.length) bad.push(`${seed}: flat tops ${flat.map((t) => `${t.x},${t.z} h${t.h} near5 ${t.near5} f8 ${t.f8.toFixed(1)}`).join(" ")}`);
    if (Math.abs(l5.land - l4.land) > 0.05 || Math.abs(l5.deep - l4.deep) > 0.05) bad.push(`${seed}: land/sea changed ${JSON.stringify(l5)} vs ${JSON.stringify(l4)}`);
  }
  if (types.size < 3) bad.push(`lone peak types: ${[...types]}`);
  console.log(`        (${rows.join("\n         ")}; lone peak types ${[...types].join(", ")})`);
  assert(!bad.length, bad.join("; "));
});

const CANYONS = {};
await check("canyons: 40-120 blocks wide, about 60 deep, often a river, banded walls, a kilometre or more long, one near every start, room to fly through", async () => {
  const bad = [];
  const rows = [];
  for (const seed of SEEDS) {
    const T = new TerrainGenerator(seed, G5S);
    const pts = canyonPoints(T);
    if (pts.length < 20) {
      bad.push(`${seed}: only ${pts.length} canyon points`);
      continue;
    }
    const secs = pts.map((p) => ({ ...p, ...section(T, p.x, p.z) }));
    const deep = secs.filter((s) => s.depth >= 45);
    const w = deep.map((s) => s.width);
    const d = secs.map((s) => s.depth);
    const rivers = secs.filter((s) => s.river).length / secs.length;
    // banded walls: the walls' columns' top blocks
    let walls = 0;
    let banded = 0;
    for (const s of deep.slice(0, 40)) {
      const [, , ax, az] = tangent(T.noise, s.x, s.z);
      for (let k = 20; k <= 80; k += 6) {
        const x = Math.round(s.x + ax * k);
        const z = Math.round(s.z + az * k);
        const i = T._terrainInfo(x, z);
        if (i.canyon && i.canyon.wall > 0 && i.height > i.canyon.edge + 6) {
          walls++;
          if (i.band) banded++;
        }
      }
    }
    // lengths: from the deepest points
    const lens = deep
      .sort((a, b) => b.depth - a.depth)
      .slice(0, 24)
      .map((s) => canyonLength(T, s.x, s.z, 6000));
    const longest = Math.max(...lens);
    // nearest deep canyon to the start
    const near = Math.min(...deep.map((s) => Math.hypot(s.x, s.z)));
    // fly-through: the room at floor + 30 along the deep ones, and arches high enough
    const fly = deep.map((s) => s.fly);
    // (the arches over them: their openings' tops 40 or more over the floor)
    let lowArch = 0;
    const arches = new Set();
    for (const s of deep) for (const a of V3.archesNear(T, s.x - 300, s.z - 300, s.x + 300, s.z + 300)) arches.add(a);
    for (const a of arches) if (a.under - a.floor < 40) lowArch++;
    CANYONS[seed] = deep.sort((a, b) => b.depth - a.depth);
    rows.push(`${seed}: ${secs.length} points, deep ${deep.length}, width at mid-depth p10/50/90 ${q(w, 0.1)}/${q(w, 0.5)}/${q(w, 0.9)}, depth p10/50/90 ${q(d, 0.1)}/${q(d, 0.5)}/${q(d, 0.9)}, rivers ${(rivers * 100).toFixed(0)}%, banded walls ${banded}/${walls}, longest ${longest}, lengths p50 ${q(lens, 0.5)}, nearest to the start ${near.toFixed(0)}, room at floor+30 p10 ${q(fly, 0.1)}, arches ${arches.size}`);
    if (q(w, 0.5) < 45 || q(w, 0.5) > 120 || q(w, 0.1) < 30) bad.push(`${seed}: widths ${q(w, 0.1)}/${q(w, 0.5)}`);
    if (q(d, 0.5) < 52) bad.push(`${seed}: depth p50 ${q(d, 0.5)}`);
    if (rivers < 0.15 || rivers > 0.85) bad.push(`${seed}: rivers ${rivers}`);
    if (banded < walls * 0.6) bad.push(`${seed}: banded walls ${banded}/${walls}`);
    if (longest < 1000) bad.push(`${seed}: the longest canyon ${longest}`);
    if (near > 5000) bad.push(`${seed}: the nearest canyon ${near}`);
    if (q(fly, 0.1) < 30) bad.push(`${seed}: room at floor+30 p10 ${q(fly, 0.1)}`);
    if (lowArch) bad.push(`${seed}: ${lowArch} arches lower than 40 over the floor`);
  }
  console.log(`        (${rows.join("\n         ")})`);
  assert(!bad.length, bad.join("; "));
});

const ROADS = {};
await check("roads: every village and nearly every airport joined to the home airport, the grade held, bridges over water, nearest() and pathBetween()", async () => {
  const bad = [];
  const rows = [];
  let wetBridges = 0;
  let tunnels = 0;
  for (const seed of ROAD_SEEDS) {
    const T = new TerrainGenerator(seed, G5M);
    const R = T.roads;
    T.sites._ensureHome();
    const home = T.sites.home;
    const t0 = performance.now();
    // the network round home
    const { adj, nodes } = R._graph(home.x - 5000, home.z - 5000, home.x + 5000, home.z + 5000);
    const comp = new Set([home.id]);
    const stack = [home.id];
    while (stack.length) for (const e of adj.get(stack.pop()) || []) if (!comp.has(e.to.id)) comp.add(e.to.id) && stack.push(e.to.id);
    const airports = T.sites.within(home.x, home.z, 6000);
    const villages = R._villagesIn(home.x - 2500, home.z - 2500, home.x + 2500, home.z + 2500).filter((v) => Math.hypot(v.x - home.x, v.z - home.z) < 2500);
    const ja = airports.filter((s) => comp.has(s.id)).length;
    const jv = villages.filter((v) => comp.has(`village:${v.x},${v.z}`)).length;
    // the roads round home: grade, bridges, tunnels
    const edges = R.edgesNear(home.x, home.z, 2500);
    let worst = 0;
    let worstAt = "";
    let bridged = 0;
    let wetDeck = 0;
    let lowDeck = 0;
    let len = 0;
    for (const e of edges) {
      const p = e.points;
      const n = p.length / 3;
      len += e.length;
      // (the grade over 16 blocks or more along it: the surface climbs in half-block steps)
      const arc = new Float64Array(n);
      for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
      for (let i = 0, j = 0; i < n; i++) {
        while (j < n && arc[j] - arc[i] < 16) j++;
        if (j >= n) break;
        const run = arc[j] - arc[i];
        const gr = Math.abs(p[j * 3 + 1] - p[i * 3 + 1]) / run;
        if (gr > worst) {
          worst = gr;
          worstAt = `${e.id} at ${Math.round(p[i * 3])},${Math.round(p[i * 3 + 2])}`;
        }
      }
      for (let i = 0; i < n; i++) {
        if (e.kinds[i] === 1) bridged++;
        if (e.kinds[i] === 2) tunnels++;
        const gy = T._baseInfo(Math.round(p[i * 3]), Math.round(p[i * 3 + 2])).height;
        if (gy < SEA_LEVEL && e.kinds[i] === 1) {
          wetDeck++;
          if (p[i * 3 + 1] - 1 < SEA_LEVEL + 1) lowDeck++;
        }
      }
    }
    wetBridges += wetDeck;
    // nearest(): on the road, its direction along it
    const near = R.nearest(home.x, home.z, 1200);
    if (!near) bad.push(`${seed}: no road within 1200 of home`);
    else {
      const sy = R.surfaceY(near.x, near.z);
      if (Math.abs(sy - near.y) > 0.6 || Math.abs(Math.hypot(near.dirX, near.dirZ) - 1) > 1e-3 || Math.abs(near.heading - Math.atan2(-near.dirX, -near.dirZ)) > 1e-6) bad.push(`${seed}: nearest() ${JSON.stringify(near)} surfaceY ${sy}`);
      const again = R.nearest(near.x + near.dirZ * 3, near.z - near.dirX * 3, 10);
      if (!again || Math.abs(again.dist - 3) > 0.6) bad.push(`${seed}: nearest() 3 blocks off the line: ${again && again.dist}`);
    }
    // pathBetween(): home to the farthest joined village within 2500, its points continuous
    const far = villages.filter((v) => comp.has(`village:${v.x},${v.z}`)).sort((a, b) => Math.hypot(b.x - home.x, b.z - home.z) - Math.hypot(a.x - home.x, a.z - home.z))[0];
    let pathInfo = "none";
    if (far) {
      const pth = R.pathBetween(home.id, `village:${far.x},${far.z}`);
      if (!pth) bad.push(`${seed}: no path to ${far.x},${far.z}`);
      else {
        let gap = 0;
        const P = pth.points;
        for (let i = 3; i < P.length; i += 3) gap = Math.max(gap, Math.hypot(P[i] - P[i - 3], P[i + 2] - P[i - 1]));
        pathInfo = `${pth.nodes.length} nodes, ${pth.edges.length} roads, ${Math.round(pth.length)} blocks, largest gap ${gap.toFixed(0)}`;
        // (consecutive roads meet at a node's middle: a village's, VILLAGE_END from its roads' ends; an airport's apron)
        if (gap > 760) bad.push(`${seed}: a gap of ${gap} in the path`);
        if (pth.nodes[0] !== home.id || pth.nodes[pth.nodes.length - 1] !== `village:${far.x},${far.z}`) bad.push(`${seed}: the path's ends ${pth.nodes[0]} ${pth.nodes.at(-1)}`);
      }
    }
    const ms = performance.now() - t0;
    ROADS[seed] = { home, edges };
    rows.push(`${seed}: airports within 6000 joined ${ja}/${airports.length}, villages within 2500 joined ${jv}/${villages.length}, ${edges.length} roads (${(len / 1000).toFixed(1)} km) within 2500: worst grade over 16 blocks ${worst.toFixed(3)}, bridge ${bridged * 4} blocks (over water ${wetDeck * 4}), tunnel samples ${tunnels}; path to the farthest village: ${pathInfo}; ${ms.toFixed(0)} ms`);
    if (ja < airports.length * 0.75) bad.push(`${seed}: airports joined ${ja}/${airports.length}`);
    if (jv < villages.length) bad.push(`${seed}: villages joined ${jv}/${villages.length}`);
    if (worst > 0.22) bad.push(`${seed}: grade ${worst.toFixed(3)} (${worstAt})`);
    if (lowDeck) bad.push(`${seed}: ${lowDeck} deck samples less than a block over the sea`);
  }
  if (!wetBridges) bad.push("no bridge over water");
  console.log(`        (${rows.join("\n         ")})`);
  assert(!bad.length, bad.join("; "));
});

await check("roads in the chunks: asphalt and its line, room over it (tunnels too), solid under it, bridge decks over air or water, no trees on it", async () => {
  const bad = [];
  const rows = [];
  for (const seed of ROAD_SEEDS) {
    const T = new TerrainGenerator(seed, G5M);
    const R = T.roads;
    const { home, edges } = ROADS[seed] || {};
    if (!home) continue;
    const C = chunks(T);
    let ok = 0;
    let n = 0;
    let lines = 0;
    let under = 0;
    let bridges = 0;
    let open = 0;
    let trees = 0;
    const fails = [];
    for (const e of edges.slice().sort((a, b) => b.length - a.length).slice(0, 3)) {
      const P = e.points;
      for (let i = 0; i < P.length / 3; i += 3) {
        const x = Math.floor(P[i * 3]);
        const z = Math.floor(P[i * 3 + 2]);
        if (T.sites.covers(x, z, 2)) continue;
        const nr = R.nearest(x + 0.5, z + 0.5, 6);
        if (!nr || nr.edge !== e.id) continue; // (where another road is nearer)
        const sy = R.surfaceY(x + 0.5, z + 0.5);
        const y = Math.ceil(sy) - 1; // the road's block
        n++;
        const b = C.at(x, y, z);
        const a1 = C.at(x, y + 1, z);
        const a2 = C.at(x, y + 2, z);
        if (ROAD_IDS.has(b) && a1 === BLOCK.AIR && a2 === BLOCK.AIR) ok++;
        else if (fails.length < 4) fails.push(`${x},${y},${z} ${nr.kind}: ${b} ${a1} ${a2}`);
        if (b === RB.ROAD_LINE || b === RB.ROAD_LINE_SLAB) lines++;
        const yb = Number.isInteger(sy) ? y - 1 : y - 1;
        if (nr.kind !== "bridge" && C.at(x, yb, z) !== BLOCK.AIR) under++;
        if (nr.kind === "bridge") {
          bridges++;
          // (somewhere under the deck: air or water)
          for (let k = 3; k < 12; k++) {
            const u = C.at(x, y - k, z);
            if (u === BLOCK.AIR || u === BLOCK.WATER) {
              open++;
              break;
            }
          }
        }
        // no tree leaves or logs over the asphalt either side
        for (const s of [-3, 3]) {
          const xx = Math.floor(x + 0.5 + nr.dirZ * s);
          const zz = Math.floor(z + 0.5 - nr.dirX * s);
          for (let k = 1; k <= 6; k++) {
            const id = C.at(xx, y + k, zz);
            if (id === BLOCK.LEAVES || id === BLOCK.WOOD) trees++;
          }
        }
      }
    }
    rows.push(`${seed}: ${ok}/${n} drivable, centre line at ${lines}, solid under ${under}/${n - bridges}, bridge samples ${bridges} (open under ${open}), tree blocks over the road ${trees}, ${C.cache.size} chunks${fails.length ? `; e.g. ${fails.join(" | ")}` : ""}`);
    if (ok < n * 0.97) bad.push(`${seed}: drivable ${ok}/${n}`);
    if (lines < 2) bad.push(`${seed}: no centre line`);
    if (under < (n - bridges) * 0.97) bad.push(`${seed}: solid under ${under}/${n - bridges}`);
    if (bridges && open < bridges * 0.6) bad.push(`${seed}: bridges open under ${open}/${bridges}`);
    if (trees) bad.push(`${seed}: ${trees} tree blocks over the road`);
  }
  console.log(`        (${rows.join("\n         ")})`);
  assert(!bad.length, bad.join("; "));
});

await check("the far terrain is the chunks': over roads and bridges, canyons and peaks", async () => {
  const bad = [];
  const rows = [];
  for (const seed of ROAD_SEEDS) {
    const { home, edges } = ROADS[seed] || {};
    if (!home) continue;
    const T = new TerrainGenerator(seed, G5M);
    const L = new LodTerrain(seed, G5M);
    const C = chunks(T);
    const out = {};
    let n = 0;
    let same = 0;
    let coarse = 0;
    let coarseN = 0;
    const fails = [];
    for (const e of edges.slice(0, 6)) {
      const P = e.points;
      for (let i = 0; i < P.length / 3; i += 7) {
        const x = Math.floor(P[i * 3]);
        const z = Math.floor(P[i * 3 + 2]);
        if (T.sites.covers(x, z, 0)) continue;
        const nr = T.roads.nearest(x + 0.5, z + 0.5, 5);
        if (!nr || nr.kind === "tunnel" || nr.dist > 3) continue;
        // the chunk's top: its highest block that is not air (a slab: its own y)
        let y = WORLD_HEIGHT - 1;
        while (y > 0 && C.at(x, y, z) === BLOCK.AIR) y--;
        const b = C.at(x, y, z);
        const top = FULL[b] ? y : y + 1;
        const id = FULL[b] || b;
        L.sample(x, z, out, 0);
        n++;
        if (out.top === top && out.id === id) same++;
        else if (fails.length < 4) fails.push(`${x},${z} ${nr.kind}: far ${out.top}/${out.id} chunk ${top}/${id}`);
        // a coarse cell over the road: asphalt at the road's height
        L.sample(x, z, out, 2.8);
        coarseN++;
        if (out.id === RB.ASPHALT && out.top === top) coarse++;
      }
    }
    // canyons and peaks (generator 5's own land: the chunk's top block)
    let ln = 0;
    let lsame = 0;
    const T5 = new TerrainGenerator(seed, G5M);
    const spots = [...(CANYONS[seed] || []).slice(0, 3), ...((SURVEYS[seed] && SURVEYS[seed].s5) || []).slice(0, 2)];
    for (const s of spots) {
      const cx = Math.round(s.x);
      const cz = Math.round(s.z);
      for (let k = 0; k < 40; k++) {
        const x = cx - 40 + ((k * 37) % 80);
        const z = cz - 40 + ((k * 53) % 80);
        if (V3.archTopAt(T5, x, z) >= 0) continue;
        if (T5.roads.nearest(x, z, 8)) continue;
        const h = T5.heightAt(x, z);
        if (h < SEA_LEVEL || C.at(x, h, z) === BLOCK.AIR || C.at(x, h, z) === BLOCK.WATER) continue; // (a cave's mouth, an alcove carved into the top, a lake: the chunks' own features)
        L.sample(x, z, out, 0);
        ln++;
        if (out.top === h + 1 && out.id === C.at(x, h, z)) lsame++;
        else if (fails.length < 6) fails.push(`${x},${z} land: far ${out.top}/${out.id} chunk ${h + 1}/${C.at(x, h, z)}`);
      }
    }
    rows.push(`${seed}: road columns ${same}/${n}, coarse cells ${coarse}/${coarseN}, canyon and peak columns ${lsame}/${ln}${fails.length ? `; ${fails.join(" | ")}` : ""}`);
    if (same < n) bad.push(`${seed}: road columns ${same}/${n}`);
    if (coarse < coarseN * 0.95) bad.push(`${seed}: coarse ${coarse}/${coarseN}`);
    if (lsame < ln) bad.push(`${seed}: land columns ${lsame}/${ln}`);
  }
  console.log(`        (${rows.join("\n         ")})`);
  assert(!bad.length, bad.join("; "));
});

await check("chunk generation time: generator 5 (with its roads) against generator 4; the roads' first cost in a new region", async () => {
  const seed = 12345;
  const T4 = new TerrainGenerator(seed, G4M);
  const T5 = new TerrainGenerator(seed, G5M);
  const T5s = new TerrainGenerator(seed, G5S);
  T4.sites._ensureHome();
  const home = T4.sites.home;
  // the roads' first cost: a cold generator's first chunk on a road
  const Tc = new TerrainGenerator(seed, G5M);
  const nr = T5.roads.nearest(home.x, home.z, 1500);
  let t0 = performance.now();
  newChunk(Tc, Math.floor(nr.x) >> 4, Math.floor(nr.z) >> 4);
  const cold = performance.now() - t0;
  const coldStats = { ...Tc.roads.stats };
  // warm: the same chunks, interleaved rounds
  const list = [];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) list.push([(home.x >> 4) - 60 + i * 19, (home.z >> 4) - 60 + j * 19]); // (a 2 km square: sea, plains, mountains, roads)
  const times = { g4: [], g5: [], g5s: [] };
  for (const [k, T] of [["g4", T4], ["g5", T5], ["g5s", T5s]]) newChunk(T, list[0][0] - 9, list[0][1]);
  for (let round = 0; round < 3; round++) {
    for (const [k, T] of [["g4", T4], ["g5", T5], ["g5s", T5s]]) {
      t0 = performance.now();
      for (const [cx, cz] of list) newChunk(T, cx + round * 3, cz);
      times[k].push((performance.now() - t0) / list.length);
    }
  }
  const med = (a) => q(a, 0.5);
  console.log(`        (per chunk: generator 4 ${med(times.g4).toFixed(2)} ms, generator 5 ${med(times.g5).toFixed(2)} ms (Survival, no roads ${med(times.g5s).toFixed(2)} ms); a cold generator's first chunk on a road: ${cold.toFixed(0)} ms, ${coldStats.routes} roads routed in ${coldStats.routeMs.toFixed(0)} ms, ${coldStats.tiles} tiles in ${coldStats.tileMs.toFixed(0)} ms)`);
  assert(med(times.g5) < med(times.g4) * 1.6 + 1, `generator 5 ${med(times.g5)} ms against ${med(times.g4)} ms`);
  assert(cold < 4000, `the first chunk on a road: ${cold} ms`);
});

// ---------- In the browser ----------

if (!args.node) await browserChecks();

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const PORT = 12900 + Math.floor(Math.random() * 100);
  const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
  const server = http.createServer((req, res) => {
    let filePath = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
    if (filePath.endsWith("/")) filePath = path.join(filePath, "index.html");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
      res.end(data);
    });
  });
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const errors = [];
  const browser = await chromium.launch({
    executablePath: (await import("./chromium-path.mjs")).default,
    args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
  });
  const localThreeRoot = path.join(__dirname, "node_modules", "three");
  const peerjsFile = path.join(__dirname, "node_modules", "peerjs", "dist", "peerjs.min.js");
  async function newPage(label, size = { width: 960, height: 540 }) {
    const ctx = await browser.newContext({ viewport: size });
    const p = await ctx.newPage();
    await p.route("https://cdn.jsdelivr.net/npm/three@0.160.0/**", (route) => {
      const rel = new URL(route.request().url()).pathname.replace("/npm/three@0.160.0/", "");
      route.fulfill({ path: path.join(localThreeRoot, rel), contentType: "text/javascript" });
    });
    await p.route("https://cdn.jsdelivr.net/npm/peerjs@1.5.4/**", (route) => route.fulfill({ path: peerjsFile, contentType: "text/javascript" }));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(`[${label}] ${m.text()}`);
      if (args.verbose) console.log(`    [${label}] ${m.text()}`);
    });
    p.on("pageerror", (e) => errors.push(`[${label}] ${String(e)}`));
    p.on("dialog", (d) => d.accept());
    return p;
  }
  const frames = (p, n = 2) =>
    p.evaluate(
      (k) =>
        new Promise((r) => {
          let i = 0;
          const f = () => (++i >= k ? r() : requestAnimationFrame(f));
          requestAnimationFrame(f);
        }),
      n
    );
  const v = (p, fn, arg) => p.evaluate(([src, a]) => new Function("g", "arg", `return (${src})(g, arg);`)(window.__ufo, a), [fn.toString(), arg]);
  async function play(p) {
    const t0 = Date.now();
    while (Date.now() - t0 < 180000) {
      const st = await v(p, (g) => g.gameState);
      if (st === "playing") return;
      if (st === "dead") {
        await v(p, (g) => g.respawn());
        continue;
      }
      for (const id of ["mp-lobby", "mp-screen"]) await p.evaluate((i) => document.getElementById(i)?.classList.add("hidden"), id);
      if (st === "start") await p.click("#play-btn", { timeout: 5000 }).catch(() => {});
      else if (await p.isVisible("#resume-btn")) await p.click("#resume-btn", { timeout: 3000 }).catch(() => {});
      else if (await p.isVisible("#click-to-play").catch(() => false)) await p.click("#click-to-play", { timeout: 3000 }).catch(() => {});
      else {
        await v(p, (g) => g.screens.closeAll());
        await p.mouse.click(300, 200);
        await frames(p, 5);
      }
      await frames(p, 3);
    }
    throw new Error("the game didn't start playing");
  }
  const browserCheck = async (name, fn) => {
    const before = errors.length;
    await check(name, async () => {
      try {
        await fn();
      } catch (err) {
        if (errors.length > before) err.message += ` (console errors: ${errors.slice(before, before + 3).join(" | ")})`;
        throw err;
      }
      if (errors.length > before) throw new Error(`console errors: ${errors.slice(before, before + 3).join(" | ")}`);
    });
  };
  const SHOTS = process.env.SHOTS || "";
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  // Puts the player (Creative, flying) at (x, y, z) looking along yaw / pitch, and waits for the land round it.
  const view = (p, o) =>
    v(
      p,
      async (g, o) => {
        g.setMode?.("creative");
        g.player.damage = () => false;
        g.player.flying = true;
        g.player.velocity.set(0, 0, 0);
        g.player.position.set(o.x, o.y, o.z);
        g.player.yaw = o.yaw ?? 0;
        g.player.pitch = o.pitch ?? -0.2;
        g.sky.locked = true;
        g.sky.setHours(o.hours ?? 11);
        g.world.prepareArea(o.x, o.z, 2);
        let still = 0;
        for (let i = 0; i < 1500; i++) {
          await new Promise((r) => requestAnimationFrame(r));
          g.player.velocity.set(0, 0, 0);
          g.player.position.set(o.x, o.y, o.z);
          if (g.world.isIdle && g.lod.busy === 0 && i > 30) still++;
          else still = 0;
          if (still > 20) break;
        }
        return true;
      },
      o
    );
  const shot = async (p, name) => {
    if (!SHOTS) return;
    await p.screenshot({ path: path.join(SHOTS, name) });
  };
  // The loaded chunks round (x, z) against the main thread's own generator, block for block, and the far terrain's tops.
  const compare = (p, x, z, r = 2) =>
    v(
      p,
      async (g, o) => {
        const { LodTerrain } = await import("./js/lod-mesher.js");
        const L = new LodTerrain(g.world.seed, g.world.terrainOptions);
        const out = {};
        let chunks = 0;
        let diff = 0;
        let cols = 0;
        let far = 0;
        const slabs = new Set([3841, 3843]);
        for (let dz = -o.r; dz <= o.r; dz++) {
          for (let dx = -o.r; dx <= o.r; dx++) {
            const cx = (o.x >> 4) + dx;
            const cz = (o.z >> 4) + dz;
            const c = g.world.getChunk(cx, cz);
            if (!c) continue;
            chunks++;
            const mine = { cx, cz, blocks: new Uint16Array(c.blocks.length) };
            g.world.terrain.generate(mine);
            const edits = g.world.edits.get(`${cx},${cz}`);
            for (let i = 0; i < mine.blocks.length; i++) if (mine.blocks[i] !== c.blocks[i] && !edits?.has(i)) diff++;
            for (let k = 0; k < 16; k++) {
              const lx = k;
              const lz = (k * 7) & 15;
              const x = cx * 16 + lx;
              const z = cz * 16 + lz;
              const h = g.world.terrain.heightAt(x, z);
              if (h < 24) continue;
              const rd = g.world.roads?.nearest(x, z, 8);
              if (rd && (rd.dist > 3 || rd.kind === "tunnel")) continue; // (the verges and parapets, tunnels: the far terrain shows the road or the ground)
              cols++;
              L.sample(x, z, out, 0);
              let y = 127;
              while (y > 0 && c.blocks[(y * 16 + lz) * 16 + lx] === 0) y--;
              const b = c.blocks[(y * 16 + lz) * 16 + lx];
              const top = slabs.has(b) ? y : y + 1;
              // (trees and plants stand over the ground the far terrain draws)
              if (out.top === top || (!rd && out.top === h + 1)) far++;
            }
          }
        }
        return { chunks, diff, cols, far };
      },
      { x, z, r }
    );

  // ---------- A new Missions world ----------
  const M_SEED = 12345;
  const mpage = await newPage("missions");
  await mpage.goto(`http://127.0.0.1:${PORT}/index.html?seed=${M_SEED}&type=missions&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await mpage.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play(mpage);

  await browserCheck("a new Missions world: generator 5 with world.roads; the workers' chunks on a road and over a bridge are the main thread's, the far terrain the chunks'", async () => {
    const r = await v(mpage, async (g) => {
      const W = await import("./js/worldtype.js");
      g.testFlags && (g.testFlags.noMissions = true);
      const s = g.sites.home;
      const R = g.world.roads;
      const near = R && R.nearest(s.x, s.z, 1500);
      const edges = R ? R.edgesNear(s.x, s.z, 2500) : [];
      let bridge = null;
      // (a bridge over water, else any)
      for (const wet of [true, false]) {
        for (const e of edges) {
          for (let i = 0; i < e.kinds.length - 6 && !bridge; i++) {
            if (e.kinds[i] !== 1 || e.kinds[i + 6] !== 1) continue;
            const x = e.points[(i + 3) * 3];
            const z = e.points[(i + 3) * 3 + 2];
            if (!wet || g.world.terrain.heightAt(Math.floor(x), Math.floor(z)) < 22) bridge = { x, y: e.points[(i + 3) * 3 + 1], z };
          }
          if (bridge) break;
        }
        if (bridge) break;
      }
      // (a point along a road away from the airports, for the picture of the roads)
      const long = edges.slice().sort((a, b) => b.length - a.length)[0];
      const k = long ? Math.floor(long.points.length / 6) : 0;
      const mid = long && { x: long.points[k * 3], y: long.points[k * 3 + 1], z: long.points[k * 3 + 2] };
      const path = near && R.pathBetween(s.id, edges.find((e) => e.a.startsWith("village") || e.b.startsWith("village"))?.b || s.id);
      return { gen: W.terrainGen(), opts: g.world.terrainOptions, roads: !!R, v3: !!g.world.terrain.options.terrainV3, home: { x: s.x, z: s.z }, near, edges: edges.length, bridge, mid: mid && R.nearest(mid.x, mid.z, 4), path: path && path.points.length };
    });
    assert(r.gen >= 5 && r.opts.terrainV3 && r.opts.roads && r.roads && r.v3, `the generator: ${JSON.stringify(r)}`);
    assert(r.near && r.edges > 0, `world.roads: ${JSON.stringify(r)}`);
    // on the road nearest home
    await view(mpage, { x: r.near.x, y: r.near.y + 30, z: r.near.z, pitch: -1.4 });
    const m = await compare(mpage, Math.floor(r.near.x), Math.floor(r.near.z));
    assert(m.chunks >= 9 && m.diff === 0, `the loaded chunks on the road: ${JSON.stringify(m)}`);
    assert(m.far === m.cols, `the far terrain on the road: ${JSON.stringify(m)}`);
    // the drivable surface where the road is (world.getBlock in the game)
    const d = await v(
      mpage,
      (g, o) => {
        const R = g.world.roads;
        let ok = 0;
        let n = 0;
        for (let k = -20; k <= 20; k += 2) {
          const x = o.x + o.dirX * k;
          const z = o.z + o.dirZ * k;
          const nr = R.nearest(x, z, 3);
          if (!nr || g.sites.covers?.(Math.floor(x), Math.floor(z), 0)) continue;
          const sy = R.surfaceY(x, z);
          const y = Math.ceil(sy) - 1;
          n++;
          const b = g.world.getBlock(Math.floor(x), y, Math.floor(z));
          if ([3840, 3841, 3842, 3843].includes(b) && g.world.getBlock(Math.floor(x), y + 1, Math.floor(z)) === 0) ok++;
        }
        return { ok, n };
      },
      r.near
    );
    assert(d.n > 5 && d.ok === d.n, `the asphalt in the game's world: ${JSON.stringify(d)}`);
    if (SHOTS) {
      await mpage.keyboard.press("F1");
      // roads across the country: high over a road, looking along it
      const m = r.mid || r.near;
      await view(mpage, { x: m.x - m.dirX * 120, y: m.y + 70, z: m.z - m.dirZ * 120, yaw: m.heading, pitch: -0.38 });
      await shot(mpage, "roads-across-country.png");
      await view(mpage, { x: r.near.x - r.near.dirX * 30 + r.near.dirZ * 6, y: r.near.y + 5, z: r.near.z - r.near.dirZ * 30 - r.near.dirX * 6, yaw: r.near.heading, pitch: -0.12 });
      await shot(mpage, "road-driver-view.png");
      await mpage.keyboard.press("F1");
    }
    if (r.bridge) {
      await view(mpage, { x: r.bridge.x, y: r.bridge.y + 30, z: r.bridge.z, pitch: -1.4 });
      const b = await compare(mpage, Math.floor(r.bridge.x), Math.floor(r.bridge.z));
      assert(b.chunks >= 9 && b.diff === 0 && b.far === b.cols, `over the bridge: ${JSON.stringify(b)}`);
      if (SHOTS) {
        const bb = await v(mpage, (g, o) => g.world.roads.nearest(o.x, o.z, 4), r.bridge);
        await mpage.keyboard.press("F1");
        // from the side, a little below the deck
        // (the camera to the side, looking back at the deck: over the ground or the water there)
        const yaw = bb.heading + Math.PI / 2;
        const cx = bb.x + Math.sin(yaw) * 60;
        const cz = bb.z + Math.cos(yaw) * 60;
        const gy = await v(mpage, (g, o) => g.world.terrain.heightAt(Math.floor(o.x), Math.floor(o.z)), { x: cx, z: cz });
        await view(mpage, { x: cx, y: Math.max(bb.y + 2, gy + 4, 27), z: cz, yaw, pitch: -0.08 });
        await shot(mpage, "bridge.png");
        await mpage.keyboard.press("F1");
      }
    }
  });
  await mpage.context().close();

  // ---------- A new Survival world: a canyon and a giant ----------
  const S_SEED = 9001;
  const canyon = (CANYONS[S_SEED] || [])[0];
  const peak = ((SURVEYS[S_SEED] && SURVEYS[S_SEED].s5) || []).filter((t) => t.zone < 0.3)[0];
  const giant = ((SURVEYS[S_SEED] && SURVEYS[S_SEED].s5) || []).filter((t) => t.giant > 0.5 && !t.peak)[0] || peak;
  const page = await newPage("survival");
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${S_SEED}&type=survival&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play(page);

  await browserCheck("a new Survival world: generator 5, no roads; the workers' chunks in a canyon and on a giant summit are the main thread's, the far terrain the chunks'", async () => {
    const r = await v(page, async (g) => {
      const W = await import("./js/worldtype.js");
      return { gen: W.terrainGen(), opts: g.world.terrainOptions, roads: g.world.roads };
    });
    assert(r.gen >= 5 && r.opts.terrainV3 && !r.opts.roads && !r.opts.sites && r.roads === null, `the generator: ${JSON.stringify(r)}`);
    assert(canyon && peak, "a canyon and a summit to look at (the Node checks)");
    await view(page, { x: canyon.x, y: canyon.floor + 25, z: canyon.z, pitch: -1.4 });
    const m = await compare(page, Math.floor(canyon.x), Math.floor(canyon.z));
    assert(m.chunks >= 9 && m.diff === 0 && m.far === m.cols, `in the canyon: ${JSON.stringify(m)}`);
    await view(page, { x: peak.x, y: peak.h + 20, z: peak.z, pitch: -1.4 });
    const p2 = await compare(page, peak.x, peak.z);
    assert(p2.chunks >= 9 && p2.diff === 0 && p2.far === p2.cols, `on the summit: ${JSON.stringify(p2)}`);
    if (SHOTS) {
      await page.keyboard.press("F1");
      // a giant range, and the tallest lone peak, from a few hundred blocks off
      await view(page, { x: giant.x, y: giant.h + 12, z: giant.z + 330, yaw: 0, pitch: -0.08 });
      await shot(page, "giant-range.png");
      await view(page, { x: peak.x, y: peak.h - 10, z: peak.z + 330, yaw: 0, pitch: 0 });
      await shot(page, "lone-peak.png");
      // the canyon from above, then inside it at a plane's height looking along it
      const t = tangent(new TerrainGenerator(S_SEED, G5S).noise, canyon.x, canyon.z);
      const yaw = Math.atan2(-t[0], -t[1]);
      await view(page, { x: canyon.x - t[0] * 260, y: canyon.rim + 70, z: canyon.z - t[1] * 260, yaw, pitch: -0.5 });
      await shot(page, "canyon-above.png");
      await view(page, { x: canyon.x - t[0] * 40, y: canyon.floor + 22, z: canyon.z - t[1] * 40, yaw, pitch: -0.05 });
      await shot(page, "canyon-inside.png");
      await page.keyboard.press("F1");
    }
  });
  await page.context().close();
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
