// Round 24.B tests: the car (js/vehicle-car.js, js/car-physics.js, js/cars.js),
// the seated bodies (js/avatar-poses.js seatedPose, js/companion.js), the
// wider roads of generator 6 (js/roads.js, js/worldtype.js) and the parked
// cars beside the roads (js/cars.js).
// In Node:
//   - the gating: a new world has generator 6 (its roads twice as wide), a
//     world saved with 5 or older keeps its own (generators 1-5
//     byte-identical: r22-terrain-tests.mjs's fingerprints);
//   - generator 6's roads in the real chunks: asphalt about twice generator
//     5's width (two lanes and shoulders, edge lines), verges, bridges and
//     tunnels as wide; the far terrain the chunks' on them;
//   - the driving model on its own: no spin on full lock at any speed, a
//     drift held and caught, the slow speed and reverse.
// In the browser (the real game):
//   - seated: no head above the roof for the player in every skin (driver
//     and passenger, level and on a slope) nor for Nori in the passenger
//     seat (bounding boxes against the car's own shell, raycast from above);
//   - the driving: one-block steps and half slabs at 10-130 km/h (the
//     body's vertical acceleration and its jerk, no flight, no catapult),
//     a slow crawl over a step, reverse, full lock, a slalom, a handbrake
//     drift, a glancing wall and another car (no launch), rough ground, the
//     wheels on the ground, the chase camera's smoothness;
//   - parked cars: beside the roads (off the asphalt, parallel, level and
//     solid), at villages and airports (never on a road or a runway);
//   - no console errors.
//
//   node r24-car-tests.mjs [--only=substring] [--node] [--report] [--verbose] [--shots=dir]
// (GAME_ROOT=dir runs another copy of the game: the "before" numbers.)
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
const SHOTS = typeof args.shots === "string" ? args.shots : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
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
const wants = (...names) => !args.only || names.some((n) => n.toLowerCase().includes(String(args.only).toLowerCase()));

// ---------- Node: generator 6, the roads ----------

const { TerrainGenerator } = await imp("js/terrain.js");
const { LodTerrain } = await imp("js/lod-mesher.js");
const { CHUNK_SIZE, WORLD_HEIGHT } = await imp("js/constants.js");
const RB = await imp("js/content/roads.js");
const WT = await imp("js/worldtype.js");
const G5M = { sites: true, vanilla: true, bigAirports: true, terrainV2: true, terrainV3: true, roads: true };
const G5S = { sites: false, vanilla: true, terrainV2: true, terrainV3: true };
const G6M = { ...G5M, wideRoads: true };
const FULL = { [RB.ASPHALT_SLAB]: RB.ASPHALT, [RB.ROAD_LINE_SLAB]: RB.ROAD_LINE };
const ASPH = new Set([RB.ASPHALT, RB.ASPHALT_SLAB, RB.ROAD_LINE, RB.ROAD_LINE_SLAB, RB.EDGE_LINE, RB.EDGE_LINE_SLAB].filter(Number.isFinite));
const newChunk = (T, cx, cz) => {
  const c = { cx, cz, blocks: new Uint16Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
  T.generate(c);
  return c.blocks;
};
function chunks(T) {
  const cache = new Map();
  const get = (cx, cz) => {
    const k = `${cx},${cz}`;
    let b = cache.get(k);
    if (!b) cache.set(k, (b = newChunk(T, cx, cz)));
    return b;
  };
  return { at: (x, y, z) => get(x >> 4, z >> 4)[(y * CHUNK_SIZE + (z & 15)) * CHUNK_SIZE + (x & 15)] };
}
// The top solid block of a chunk column (y, id).
function topOf(C, x, z) {
  for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
    const id = C.at(x, y, z);
    if (id !== 0) return { y, id };
  }
  return { y: 0, id: 0 };
}
// Road cross-sections: at points along the roads near home, the width of the
// asphalt measured across the road in the generated blocks.
function crossSections(T, n = 40) {
  const C = chunks(T);
  T.sites._ensureHome?.();
  const h = T.sites.home;
  const out = { road: [], bridge: [], tunnel: [], verge: [] };
  const edges = T.roads.edgesNear(h.x, h.z, 1400);
  for (const e of edges) {
    const P = e.points;
    const m = e.kinds.length;
    for (let i = 8; i < m - 8 && out.road.length + out.bridge.length < n * 3; i += 9) {
      const x = P[i * 3];
      const z = P[i * 3 + 2];
      if (Math.hypot(x - h.x, z - h.z) < 260) continue;
      const kind = e.kinds[i];
      if (e.kinds[i - 2] !== kind || e.kinds[i + 2] !== kind) continue;
      const q = T.roads.nearest(x, z, 4);
      if (!q || q.dist > 1) continue;
      // (no other road nor a site within reach)
      if (T.roads.edgesNear(x, z, 40).length > 1 || T.sites.covers(Math.round(x), Math.round(z), 40)) continue;
      const nx = -q.dirZ;
      const nz = q.dirX;
      let run = 0;
      let verge = 0;
      for (let d = -22; d <= 22; d += 0.5) {
        const bx = Math.floor(x + nx * d);
        const bz = Math.floor(z + nz * d);
        if (kind === 2) {
          // (a tunnel: the floor's block at the road's height)
          const yy = Math.floor(q.y - 0.01) - (q.y % 1 ? 0 : 1);
          const id = C.at(bx, yy, bz);
          const id1 = C.at(bx, yy + 1, bz);
          if (ASPH.has(id) || ASPH.has(id1)) run += 0.5;
        } else {
          const t = topOf(C, bx, bz);
          if (ASPH.has(t.id)) run += 0.5;
          else if (kind === 0 && Math.abs(d) < 16 && Math.abs(t.y + 1 - q.y) < 1.1) verge += 0.5;
        }
      }
      (kind === 0 ? out.road : kind === 1 ? out.bridge : out.tunnel).push(run);
      if (kind === 0) out.verge.push(verge);
    }
  }
  return out;
}
const median = (a) => {
  const b = [...a].sort((x, y) => x - y);
  return b.length ? b[Math.floor(b.length / 2)] : NaN;
};

if (wants("gating", "generator 6", "roads twice", "byte-identical", "far terrain")) {
  await check("the gating: a new world has generator 6 (wider roads, in a Missions world); a world saved with 5 or less keeps its own; the option reaches the generator and World", async () => {
    const g = WT.terrainGenOf;
    assert(WT.TERRAIN_GEN === 6 && WT.GEN_WIDE_ROADS === 6, `a new world's: ${WT.TERRAIN_GEN}`);
    assert(g("missions", undefined) === 6 && g("survival", undefined) === 6, "a new world of either type");
    assert(g("missions", 5, { old: true }) === 5 && g("survival", 5, { old: true }) === 5 && g("missions", 4, { old: true }) === 4, "a saved world keeps its own");
    const opts = (type, gen) => {
      WT.setWorldType(type, { gen });
      return JSON.stringify({ ...WT.terrainOptions(), gen: WT.terrainGen() });
    };
    assert(opts("missions", undefined) === JSON.stringify({ ...G6M, gen: 6 }), opts("missions", undefined));
    assert(opts("survival", undefined) === JSON.stringify({ ...G5S, gen: 6 }), `a Survival world: the same land as 5 (no roads): ${opts("survival", undefined)}`);
    assert(opts("missions", 5) === JSON.stringify({ ...G5M, gen: 5 }), `generator 5's options: no new key: ${opts("missions", 5)}`);
    WT.setWorldType("missions");
    const t6 = new TerrainGenerator(1, G6M);
    const t5 = new TerrainGenerator(1, G5M);
    assert(t6.roads && t6.roads.half > t5.roads.half * 1.8 && t6.options.wideRoads && !("wideRoads" in t5.options), `the roads' widths: ${t6.roads?.half} against ${t5.roads?.half}`);
    assert(!new TerrainGenerator(1, { ...G5S, wideRoads: true }).roads, "no roads in a Survival world");
    const src = fs.readFileSync(path.join(ROOT, "js/world.js"), "utf8");
    assert(/terrainOptions\?\.wideRoads\) this\.terrainOptions\.wideRoads = true/.test(src), "World keeps the option");
  });

  await check("generators 1-5 are byte-identical (r22-terrain-tests.mjs's fingerprints, generator 5's among them)", async () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, "r22-terrain-tests.mjs"), "--node", "--only=byte-identical"], { env: { ...process.env, GAME_ROOT: ROOT }, encoding: "utf8", timeout: 600000 });
    const out = (r.stdout || "") + (r.stderr || "");
    assert(/PASS\s+the older generators are byte-identical/.test(out), out.trim().split("\n").slice(-4).join(" | "));
    const src = fs.readFileSync(path.join(__dirname, "r22-terrain-tests.mjs"), "utf8");
    assert(/"gen5 missions 12345": "/.test(src) && /"gen5 survival 9001": "/.test(src), "generator 5's fingerprints are among them");
  });

  await check("generator 6's roads twice as wide in the chunks (asphalt, verges, bridges, tunnels), the network the same as generator 5's", async () => {
    const rows = [];
    for (const seed of [12345, 777]) {
      const T5 = new TerrainGenerator(seed, G5M);
      const T6 = new TerrainGenerator(seed, G6M);
      // (the same roads: the same lines)
      T5.sites._ensureHome?.();
      const h = T5.sites.home;
      const e5 = T5.roads.edgesNear(h.x, h.z, 1500).map((e) => `${e.id}:${e.points.length}:${Math.round(e.length)}`).sort();
      const e6 = T6.roads.edgesNear(h.x, h.z, 1500).map((e) => `${e.id}:${e.points.length}:${Math.round(e.length)}`).sort();
      assert(e5.join() === e6.join(), `${seed}: the networks differ`);
      const a = crossSections(T5, 25);
      const b = crossSections(T6, 25);
      rows.push({ seed, g5: { road: median(a.road), bridge: median(a.bridge), tunnel: median(a.tunnel), verge: median(a.verge), n: a.road.length }, g6: { road: median(b.road), bridge: median(b.bridge), tunnel: median(b.tunnel), verge: median(b.verge), n: b.road.length } });
    }
    console.log(`        (${rows.map((r) => `${r.seed}: asphalt across the road gen 5 ${r.g5.road} (n ${r.g5.n}), gen 6 ${r.g6.road} (n ${r.g6.n}); bridges ${r.g5.bridge} -> ${r.g6.bridge}; tunnels ${r.g5.tunnel} -> ${r.g6.tunnel}; level verge ${r.g5.verge} -> ${r.g6.verge}`).join("; ")})`);
    for (const r of rows) {
      assert(r.g6.road >= r.g5.road * 1.8 && r.g6.road <= r.g5.road * 2.3, `${r.seed}: the asphalt ${r.g5.road} -> ${r.g6.road}`);
      if (Number.isFinite(r.g6.bridge) && Number.isFinite(r.g5.bridge)) assert(r.g6.bridge >= r.g5.bridge * 1.7, `${r.seed}: bridges ${r.g5.bridge} -> ${r.g6.bridge}`);
      if (Number.isFinite(r.g6.tunnel) && Number.isFinite(r.g5.tunnel)) assert(r.g6.tunnel >= r.g5.tunnel * 1.7, `${r.seed}: tunnels ${r.g5.tunnel} -> ${r.g6.tunnel}`);
    }
  });

  await check("generator 6: the far terrain is the chunks' on its roads, bridges and tunnels' ground", async () => {
    let n = 0;
    const bad = [];
    for (const seed of [12345, 842645]) {
      const T = new TerrainGenerator(seed, G6M);
      const L = new LodTerrain(seed, G6M);
      const C = chunks(T);
      T.sites._ensureHome?.();
      const h = T.sites.home;
      const out = {};
      for (const e of T.roads.edgesNear(h.x, h.z, 1200)) {
        const P = e.points;
        for (let i = 6; i < e.kinds.length - 6; i += 17) {
          const x = P[i * 3];
          const z = P[i * 3 + 2];
          const q = T.roads.nearest(x, z, 4);
          if (!q) continue;
          if (e.kinds[i] === 2) continue; // (a tunnel: the far terrain draws the ground over it)
          // (across the asphalt, the edge lines and the verges: the far terrain's top and block the chunk's; a slab's top its own y)
          for (const d of [0, 3, -5, 7.2, 8.5, -10.5]) {
            const bx = Math.floor(x - q.dirZ * d);
            const bz = Math.floor(z + q.dirX * d);
            if (T.sites.covers(bx, bz, 0)) continue;
            if (e.kinds[i] === 1 && Math.abs(d) > T.roads.half + 1) continue; // (a bridge's parapet: not drawn from afar, as generator 5's)
            const t = topOf(C, bx, bz);
            const top = FULL[t.id] ? t.y : t.y + 1;
            const id = FULL[t.id] || t.id;
            L.sample(bx, bz, out, 0);
            n++;
            if (out.top !== top || out.id !== id) bad.push(`${seed} ${bx},${bz} (${["road", "bridge", "tunnel"][e.kinds[i]]}, ${d}): far ${out.top}/${out.id}, chunk ${top}/${id}`);
          }
        }
      }
    }
    console.log(`        (${n} columns, ${bad.length} differ)`);
    assert(bad.length <= n * 0.02, `${bad.length} of ${n}: ${bad.slice(0, 5).join("; ")}`);
  });
}

// ---------- Node: the driving model on its own ----------

if (wants("physics on its own")) {
  await check("the physics on its own: full lock with the throttle at 40-200 km/h never spins; lifting off in a corner stays in line; a slow crawl and reverse turn as a car does", async () => {
    const { CarSim } = await imp("js/car-physics.js");
    const dt = 1 / 120;
    const env = { ground: true, grip: 1, slope: 0, drag: 0 };
    const rows = [];
    let worstSpin = 0;
    let slow = 0;
    const ends = [];
    for (const kmh of [40, 80, 120, 160, 200]) {
      const s = new CarSim();
      s.u = kmh / 3.6;
      s.gear = Math.min(8, 1 + Math.floor(kmh / 40));
      let beta = 0;
      for (let i = 0; i < 120 * 3; i++) {
        s.step(dt, { throttle: 1, brake: 0, steer: 1, handbrake: false, nitro: false }, env);
        beta = Math.max(beta, Math.abs(s.beta));
      }
      // lift off mid-corner
      let lift = 0;
      for (let i = 0; i < 120 * 1.5; i++) {
        s.step(dt, { throttle: 0, brake: 0, steer: 1, handbrake: false, nitro: false }, env);
        lift = Math.max(lift, Math.abs(s.beta));
      }
      // (slow, a full throttle spins the rears: a power slide, held under maxBeta; faster: grip)
      if (kmh >= 80) worstSpin = Math.max(worstSpin, beta, lift);
      else slow = Math.max(slow, beta, lift);
      rows.push(`${kmh}: beta ${beta.toFixed(2)}, lift-off ${lift.toFixed(2)}, after ${Math.abs(s.beta).toFixed(2)}, ${(s.u * 3.6).toFixed(0)} km/h`);
      ends.push(Math.abs(s.beta));
    }
    // Reverse: S at a standstill, then A held: the car backs in an arc.
    const s = new CarSim();
    for (let i = 0; i < 120 * 3; i++) s.step(dt, { throttle: 0, brake: 1, steer: i > 120 ? 1 : 0, handbrake: false, nitro: false }, env);
    const rev = { kmh: s.u * 3.6, r: s.r, gear: s.gear };
    console.log(`        (${rows.join("; ")}; reverse ${rev.kmh.toFixed(1)} km/h, yaw rate ${rev.r.toFixed(2)})`);
    assert(worstSpin < 0.55 && slow < 1.08 && Math.max(...ends) < 0.4, `spun: ${rows.join("; ")}`);
    assert(rev.gear === -1 && rev.kmh < -8 && rev.kmh > -40 && rev.r < -0.1, `reverse: ${JSON.stringify(rev)}`);
  });
}

// ---------- In the browser ----------

if (!args.node) await browserChecks();
summary();

function summary() {
  console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);
  process.exitCode = results.every((r) => r[1]) ? 0 : 1;
}

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const PORT = 13300 + Math.floor(Math.random() * 40);
  const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".m4a": "audio/mp4" };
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
    args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox", "--disable-dev-shm-usage", "--disable-features=WebRtcHideLocalIpsWithMdns", "--autoplay-policy=no-user-gesture-required"],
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
      if (m.type() === "error" && !p.closing) errors.push(`[${label}] ${m.text()}`);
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
  async function until(p, fn, timeout = 30000, arg) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const r = await v(p, fn, arg).catch(() => null);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 150));
    }
    return null;
  }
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
  const shot = async (p, name) => {
    if (!SHOTS) return;
    await frames(p, 3);
    await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  };

  // The bench (window.__r24): a flat stone field round the player, things to
  // build on it, a car put down and driven by a script, and what it measures.
  const BENCH = `(g) => {
    if (window.__r24) return true;
    const T = g.THREE;
    const B = {};
    B.r = (n, k = 100) => Math.round(n * k) / k;
    B.field = () => {
      const p = g.player;
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      const x0 = B.x0 ?? Math.floor(p.position.x), z0 = B.z0 ?? Math.floor(p.position.z);
      B.x0 = x0;
      B.z0 = z0;
      const y = (B.y = 80);
      for (let cx = (x0 - 72) >> 4; cx <= (x0 + 72) >> 4; cx++) for (let cz = (z0 - 200) >> 4; cz <= (z0 + 60) >> 4; cz++) g.world._generate(cx, cz);
      const list = [];
      for (let x = x0 - 64; x <= x0 + 64; x++) for (let z = z0 - 190; z <= z0 + 50; z++) for (let k = -4; k < 30; k++) list.push(x, y + k, z, k < 0 ? 1 : 0);
      g.world.setBlocks(list);
      g.player.setMode("creative");
      g.player.damage = () => false;
      if (g.cars) g.cars.parkedOn = false;
      g.mobs.spawning = false;
      for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
      p.flying = true;
      p.position.set(x0 + 0.5, y + 20, z0 + 0.5);
      return { x0, y, z0 };
    };
    B.box = (xa, xb, za, zb, ya, yb, id = 1) => {
      const l = [];
      for (let x = Math.min(xa, xb); x <= Math.max(xa, xb); x++) for (let z = Math.min(za, zb); z <= Math.max(za, zb); z++) for (let y = ya; y <= yb; y++) l.push(x, y, z, id);
      g.world.setBlocks(l);
    };
    B.clear = () => {
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
      g.player.flying = true;
      g.player.position.set(B.x0 + 0.5, B.y + 20, B.z0 + 0.5);
      for (let cx = (B.x0 - 72) >> 4; cx <= (B.x0 + 72) >> 4; cx++) for (let cz = (B.z0 - 200) >> 4; cz <= (B.z0 + 60) >> 4; cz++) if (!g.world.getChunk(cx, cz)) g.world._generate(cx, cz);
      B.box(B.x0 - 64, B.x0 + 64, B.z0 - 190, B.z0 + 50, B.y, B.y + 12, 0);
      B.box(B.x0 - 64, B.x0 + 64, B.z0 - 190, B.z0 + 50, B.y - 4, B.y - 1, 1);
    };
    B.put = (x, y, z, yaw = 0, color = "red") => {
      const c = g.vehicles.create("car", { pos: [x, y, z], yaw, color });
      // (the model is built on the loader's promise: at once when it has loaded)
      if (!c.model.ready && window.__carGlb) {
        c.model._build(window.__carGlb);
        c.model._build = () => {};
      }
      return c;
    };
    B.cam = new T.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    // Drives c for secs (dt a frame): ctl(c, t) => { keys: [...] } or a key list each frame;
    // records the body, the wheels, the camera; returns the measures.
    B.drive = (c, secs, ctl, opts = {}) => {
      const dt = opts.dt ?? 1 / 60;
      if (g.vehicles.active !== c) g.vehicles.enter(c);
      c.cameraMode = 0;
      const held = new Set();
      const cam = B.cam;
      const tr = { y: [], yaw: [], pitch: [], roll: [], cy: [], cx: [], cz: [], cyaw: [], kmh: [], gap: [], vy: [], beta: [], r: [], wheel: [], z: [], x: [] };
      const rec = () => {
        // (the drawn body: what is seen; the base's car draws it where it is)
        tr.y.push(c.root.position.y);
        tr.yaw.push(c.yaw);
        tr.pitch.push(c.pitch);
        tr.roll.push(c.roll);
        tr.cy.push(cam.position.y);
        tr.cx.push(cam.position.x);
        tr.cz.push(cam.position.z);
        tr.cyaw.push(c.camYaw ?? 0);
        tr.kmh.push(c.sim.u * 3.6);
        tr.vy.push(c.vy);
        tr.beta.push(c.sim.beta);
        tr.r.push(c.sim.r);
        tr.x.push(c.pos.x);
        tr.z.push(c.pos.z);
        // (the body over the ground under it, a flight: the ground the body rides, else the wheels')
        const gr = Math.max(...c.wheelG);
        tr.gap.push(c.pos.y - (c._target ?? Math.max((c.wheelG[0] + c.wheelG[1] + c.wheelG[2] + c.wheelG[3]) / 4, gr - 0.55)));
        // (each wheel's bottom against the block under it: sinking or floating)
        if (c.model.wheels && !c.air) {
          c.root.updateMatrixWorld(true);
          // sinking: the tyre's bottom inside the blocks under its tread (+-0.3
          // along the car); floating: over the ground it rides (a block's edge
          // is ridden as a short ramp: the tyre on the edge's corner)
          let sink = 0;
          let float = 0;
          const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
          for (let i = 0; i < 4; i++) {
            const w = c.model.wheels[i];
            const p = w.steer.getWorldPosition(new T.Vector3());
            const bottom = p.y - 0.324;
            let ground = -999;
            // (the tyre's circle: a block's corner d along is under the tread R - sqrt(R^2 - d^2) up)
            for (const d of [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]) ground = Math.max(ground, c._ground(p.x + fx * d, p.z + fz * d, p.y + 0.8) - (0.324 - Math.sqrt(0.324 * 0.324 - d * d)));
            sink = Math.max(sink, ground - bottom);
            float = Math.max(float, bottom - c.wheelG[i]);
          }
          tr.wheel.push(sink);
          (tr.float ||= []).push(float);
        }
      };
      for (let i = 0; i < Math.round(secs / dt); i++) {
        const t = i * dt;
        const want = ctl ? ctl(c, t) : [];
        const keys = Array.isArray(want) ? want : want.keys || [];
        for (const k of [...held]) if (!keys.includes(k)) { g.player.keys.delete(k); held.delete(k); }
        for (const k of keys) if (!held.has(k)) { g.player.keys.add(k); held.add(k); }
        g.vehicles.update(dt);
        c.updateCamera(cam, dt);
        rec();
        if (opts.stop && opts.stop(c, t)) break;
        // (the field's end)
        if (Math.abs(c.pos.x - B.x0) > 60 || c.pos.z < B.z0 - 186 || c.pos.z > B.z0 + 46) break;
      }
      for (const k of held) g.player.keys.delete(k);
      if (!opts.stay) g.vehicles.exit({ force: true });
      return B.measure(tr, dt);
    };
    // A speed held with the throttle (and the brake over it).
    B.cruise = (kmh, extra = []) => (c) => [...(c.sim.u * 3.6 < kmh - 1 ? ["KeyW"] : c.sim.u * 3.6 > kmh + 4 ? ["KeyS"] : []), ...extra];
    B.measure = (tr, dt) => {
      const d2 = (a, k = 1) => {
        let worst = 0;
        const all = [];
        for (let i = 1; i < a.length - 1; i++) {
          const x = Math.abs(a[i + 1] - 2 * a[i] + a[i - 1]) / (dt * dt);
          all.push(x);
          worst = Math.max(worst, x);
        }
        all.sort((p, q) => p - q);
        return { max: worst, p95: all[Math.floor(all.length * 0.95)] || 0, rms: Math.sqrt(all.reduce((s, x) => s + x * x, 0) / Math.max(1, all.length)) };
      };
      // jerk: the change of the acceleration a frame (m/s^3)
      const d3 = (a) => {
        let worst = 0;
        for (let i = 2; i < a.length - 1; i++) worst = Math.max(worst, Math.abs(a[i + 1] - 3 * a[i] + 3 * a[i - 1] - a[i - 2]) / (dt * dt * dt));
        return worst;
      };
      const unwrap = (a) => {
        const o = [a[0]];
        for (let i = 1; i < a.length; i++) o.push(o[i - 1] + Math.atan2(Math.sin(a[i] - a[i - 1]), Math.cos(a[i] - a[i - 1])));
        return o;
      };
      const yaw = unwrap(tr.yaw);
      const cyaw = unwrap(tr.cyaw);
      const ay = d2(tr.y);
      const ayaw = d2(yaw);
      const acy = d2(tr.cy);
      // the camera's sideways shake: its acceleration across the way it looks
      const cpos = tr.cx.map((x, i) => [x, tr.cy[i], tr.cz[i]]);
      let camAcc = 0;
      for (let i = 1; i < cpos.length - 1; i++) {
        const a = Math.hypot(cpos[i + 1][0] - 2 * cpos[i][0] + cpos[i - 1][0], cpos[i + 1][1] - 2 * cpos[i][1] + cpos[i - 1][1], cpos[i + 1][2] - 2 * cpos[i][2] + cpos[i - 1][2]) / (dt * dt);
        camAcc = Math.max(camAcc, a);
      }
      const pitchRate = Math.max(0, ...tr.pitch.slice(1).map((p, i) => Math.abs(p - tr.pitch[i]) / dt));
      const rollRate = Math.max(0, ...tr.roll.slice(1).map((p, i) => Math.abs(p - tr.roll[i]) / dt));
      let air = 0;
      for (const gp of tr.gap) if (gp > 0.3) air += dt;
      const wheel = tr.wheel.map((x) => Math.max(0, x)).sort((a, b) => a - b);
      const float = (tr.float || []).map((x) => Math.max(0, x)).sort((a, b) => a - b);
      // a rise: the body over its ground while going up (a catapult), not a drop's fall
      let rise = 0;
      for (let i = 0; i < tr.gap.length; i++) if (tr.vy[i] > 0.5) rise = Math.max(rise, tr.gap[i]);
      const R = B.r;
      if (window.__r24trace) {
        let im = 1, best = 0;
        for (let i = 1; i < tr.y.length - 1; i++) { const a = Math.abs(tr.y[i + 1] - 2 * tr.y[i] + tr.y[i - 1]); if (a > best) { best = a; im = i; } }
        const sl = (a) => a.slice(Math.max(0, im - 6), im + 6).map((v) => R(v, 1000));
        console.log("TRACE y", sl(tr.y).join(" "), "| gap", sl(tr.gap).join(" "), "| vy", sl(tr.vy).join(" "), "| z", sl(tr.z).join(" "));
      }
      return {
        yAcc: R(ay.max), yAcc95: R(ay.p95), yJerk: R(d3(tr.y)), yawAcc: R(ayaw.max), yawAcc95: R(ayaw.p95), pitchRate: R(pitchRate), rollRate: R(rollRate),
        camYAcc: R(acy.max), camAcc: R(camAcc), camYawAcc: R(d2(cyaw).max),
        gapMax: R(Math.max(...tr.gap)), air: R(air), vyMax: R(Math.max(...tr.vy)),
        kmhMin: R(Math.min(...tr.kmh)), kmhMax: R(Math.max(...tr.kmh)), kmhEnd: R(tr.kmh[tr.kmh.length - 1]),
        betaMax: R(Math.max(...tr.beta.map(Math.abs))), rMax: R(Math.max(...tr.r.map(Math.abs))),
        moved: R(Math.hypot(tr.x[tr.x.length - 1] - tr.x[0], tr.z[tr.z.length - 1] - tr.z[0])), dz: R(tr.z[tr.z.length - 1] - tr.z[0]), dx: R(tr.x[tr.x.length - 1] - tr.x[0]),
        yEnd: R(tr.y[tr.y.length - 1] - B.y), turned: R(yaw[yaw.length - 1] - yaw[0]),
        sink95: R(wheel[Math.floor(wheel.length * 0.95)] || 0), sinkMax: R(wheel[wheel.length - 1] || 0),
        float95: R(float[Math.floor(float.length * 0.95)] || 0), floatMax: R(float[float.length - 1] || 0), rise: R(rise),
      };
    };
    window.__r24 = B;
    return true;
  }`;
  const bench = async (p) => p.evaluate((src) => new Function("g", `return (${src})(g);`)(window.__ufo), BENCH);
  const run = (p, fn, arg) => p.evaluate(([src, a]) => new Function("g", "B", "arg", `return (${src})(g, B, arg);`)(window.__ufo, window.__r24, a), [fn.toString(), arg]);
  const report = (label, m) => console.log(`        ${label}: ${JSON.stringify(m)}`);

  const page = await newPage("solo");
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=2424&graphics=low&board&auto=0`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play(page);
  await bench(page);
  if (process.env.R24TRACE) await page.evaluate(() => (window.__r24trace = 1));
  await page.evaluate(async () => {
    window.__carGlb = await (await import("./js/vehicle-car.js")).loadCarModel();
    return true;
  });
  await run(page, (g, B) => B.field());

  // ---------- Seated: no head through the roof ----------

  // (in the page) every vertex of the given meshes (a head, its hat or
  // helmet: the boxes' own corners) against the car's own shell: the shell's
  // top over the car (rays down from above, in the car's own frame, every
  // 3 cm: the lowest round each point); a vertex must be under it.
  const SEATCHK = `(g, c, roots) => {
    const T = g.THREE;
    c.root.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(c.root.matrixWorld).invert();
    // (the shell's top in the car's own frame: the same for every car, once;
    // the body's meshes only, measured with the car put level at the origin)
    if (!window.__carTop) {
      const shell = [];
      c.model.detail.traverse((o) => o.isMesh && o.visible && !/wheel|tyre|tire|rim|caliper|brake|disc/i.test(o.name + " " + (o.parent?.name || "")) && shell.push(o));
      const P = c.root.position.clone();
      const Q = c.root.quaternion.clone();
      c.root.position.set(0, 0, 0);
      c.root.quaternion.identity();
      c.root.updateMatrixWorld(true);
      const rc = new T.Raycaster();
      const top = new Float32Array(70 * 110).fill(-9);
      const o = new T.Vector3();
      const d = new T.Vector3(0, -1, 0);
      for (let i = 0; i < 70; i++) for (let j = 0; j < 110; j++) {
        const lx = -1.05 + i * 0.03, lz = -1.6 + j * 0.03;
        if (Math.abs(lx) > 0.95 || lz < -1.0 || lz > 1.5) continue; // (the cabin and round it: where a head can be)
        o.set(lx, 3, lz);
        rc.set(o, d);
        const hit = rc.intersectObjects(shell, false)[0];
        if (hit) top[i * 110 + j] = hit.point.y;
      }
      c.root.position.copy(P);
      c.root.quaternion.copy(Q);
      c.root.updateMatrixWorld(true);
      window.__carTop = top;
    }
    c.__top = window.__carTop;
    const top = c.__top;
    const at = (x, z) => {
      const i = Math.floor((x + 1.05) / 0.03), j = Math.floor((z + 1.6) / 0.03);
      let m = 9;
      for (let a = i; a <= i + 1; a++) for (let b = j; b <= j + 1; b++) m = Math.min(m, a < 0 || b < 0 || a >= 70 || b >= 110 ? -9 : top[a * 110 + b]);
      return m;
    };
    const out = { worst: 9, part: "", n: 0, outside: 0, headTop: -9 };
    const v = new T.Vector3();
    for (const { root, meshes, label } of roots) {
      root.updateMatrixWorld(true);
      for (const m of meshes) {
        const pa = m.visible && m.geometry?.attributes?.position;
        if (!pa) continue;
        for (let k = 0; k < pa.count; k++) {
          v.fromBufferAttribute(pa, k).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
          // (low points, the legs under the dash, the feet: inside the body anyway)
          if (v.y < 0.6) continue;
          out.n++;
          out.headTop = Math.max(out.headTop, Math.round(v.y * 1000) / 1000);
          const t = at(v.x, v.z);
          if (t < -8) out.outside++;
          const gap = t - v.y;
          if (gap < out.worst) {
            out.worst = Math.round(gap * 1000) / 1000;
            out.part = label + ":" + (m.parent?.name || m.name || "?") + "@" + [v.x, v.y, v.z].map((x) => x.toFixed(2)).join(",");
          }
        }
      }
    }
    return out;
  }`;

  if (wants("seated", "roof")) {
    await browserCheck("seated: no head above the roof (bounding boxes against the car's own shell): the player in every skin, driver and passenger, level and pitched on a step; Nori in the passenger seat", async () => {
      const r = await run(page, async (g, B, src) => {
        const check = new Function("g", "c", "roots", `return (${src})(g, c, roots);`);
        const { SKIN_IDS } = await import("./js/skin-list.js");
        const out = { skins: {}, nori: null };
        const { x0, y, z0 } = B;
        const av = g.avatar;
        const rootsOf = () => [{ root: av.root, label: "player", meshes: Object.values(av.model.parts).flatMap((p) => p.children.filter((m) => m.isMesh && m.geometry)) }];
        const settle = (n = 6) => {
          for (let i = 0; i < n; i++) {
            g.vehicles.update(1 / 60);
            av.update(1 / 60, g.player, 15, {});
          }
        };
        for (const pitched of [false, true]) {
          B.clear();
          // (pitched: on a ramp, a block up every two, the handbrake on)
          if (pitched) for (let i = 0; i < 8; i++) B.box(x0 - 10, x0 + 10, z0 - 16, z0 + 8 - 2 * i, y, y + i);
          g.player.keys[pitched ? "add" : "delete"]("Space");
          const c = B.put(x0 + 0.5, y + (pitched ? 4.5 : 0), z0 + 0.6, 0);
          g.vehicles.enter(c);
          c.cameraMode = 0;
          for (const seat of [0, 1]) {
            g.vehicles.seat = seat;
            for (const id of SKIN_IDS) {
              g.player.skin = id;
              av.setSkin(id);
              settle();
              const res = check(g, c, rootsOf());
              const key = `${id}`;
              const o = (out.skins[key] ||= {});
              o[`${seat ? "passenger" : "driver"}${pitched ? " pitched" : ""}`] = res.worst;
              o.scale = B.r(av.root.scale.x);
              o.pitch = B.r(c.pitch);
              if (res.worst < (o.worst ?? 9)) {
                o.worst = res.worst;
                o.part = res.part;
              }
            }
          }
          g.vehicles.seat = 0;
          g.player.keys.delete("Space");
          g.player.skin = "default";
          av.setSkin("default");
        }
        // the same in the game's own loop (its frames: everything after the
        // avatar's update, a size hack's reset too), the tallest hats
        out.loop = {};
        {
          B.clear();
          const c = B.put(x0 + 0.5, y, z0 + 0.6, 0);
          g.vehicles.enter(c);
          c.cameraMode = 0;
          for (const id of ["cowboy", "alien", "default"]) {
            g.player.skin = id;
            av.setSkin(id);
            for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
            const res = check(g, c, rootsOf());
            out.loop[id] = { worst: res.worst, part: res.part, scale: B.r(av.root.scale.x) };
          }
          g.player.skin = "default";
        }
        // Nori in the passenger seat (the player driving)
        B.clear();
        const c = B.put(x0 + 0.5, y, z0 + 0.6, 0);
        g.vehicles.enter(c);
        g.companion.summon?.();
        await new Promise((r) => setTimeout(r, 300));
        const co = g.companion;
        if (co.m) {
          co._sitIn(c);
          for (let i = 0; i < 90; i++) {
            g.vehicles.update(1 / 60);
            co.update?.(1 / 60);
          }
          await new Promise((r) => setTimeout(r, 1200));
          const m = co.m.model;
          // (her head, hair and body; her arms follow her gestures)
          out.nori = check(g, c, [{ root: m.root, label: "nori", meshes: m.meshes.filter((x) => !/^(ua|fa)/.test(x.name || x.parent?.name || "")) }]);
          out.nori.scale = B.r(m.root.scale.x);
          out.nori.state = co.state;
          out.nori.pose = co.pose;
        }
        return out;
      }, SEATCHK);
      for (const k in r.skins) report(`seated ${k}`, r.skins[k]);
      report("in the game's loop", r.loop);
      for (const k in r.loop) assert(r.loop[k].worst >= 0 && r.loop[k].scale < 1, `${k} in the game's loop: through the roof by ${-r.loop[k].worst} m (${r.loop[k].part}), scale ${r.loop[k].scale}`);
      report("nori", r.nori);
      for (const k in r.skins) assert(r.skins[k].worst >= 0, `${k}: through the roof by ${-r.skins[k].worst} m (${r.skins[k].part}): ${JSON.stringify(r.skins[k])}`);
      assert(r.nori && r.nori.state === "ride" && r.nori.n > 5, `Nori not seated: ${JSON.stringify(r.nori)}`);
      assert(r.nori.worst >= 0, `Nori through the roof by ${-r.nori.worst} m (${r.nori.part})`);
      for (const k in r.skins) assert(r.skins[k].scale >= 0.65, `${k}: shrunk too far: ${r.skins[k].scale}`);
      assert(r.nori.scale >= 0.7, `Nori shrunk too far: ${r.nori.scale}`);
    });
  }

  // ---------- Parked cars: beside the roads, never on them ----------

  if (wants("parked")) {
    await browserCheck("parked cars: by a road on the verge or a lay-by, parallel, off the asphalt, level and solid (not on a bridge); at villages and airports never on a road", async () => {
      const r = await run(page, (g, B) => {
        const w = g.world;
        const roads = w.roads;
        if (!roads) return { none: true };
        const cars = g.cars;
        for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
        if (g.vehicles.active) g.vehicles.exit({ force: true });
        // (the chunks a spot needs, made on demand)
        const getChunk = w.getChunk.bind(w);
        let made = 0;
        let busy = false;
        w.getChunk = (cx, cz) => {
          const c = getChunk(cx, cz);
          if (c || busy || made > 1500) return c;
          busy = true;
          made++;
          try {
            w._generate(cx, cz);
          } finally {
            busy = false;
          }
          return getChunk(cx, cz);
        };
        const T = w.terrain;
        T.sites._ensureHome?.();
        const home = T.sites.home || { x: B.x0, z: B.z0 };
        const edges = roads.edgesNear(home.x, home.z, 1400);
        // spots near the roads (a car is set out 150-330 from the player, by the road nearest that)
        let seed = 7;
        const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
        const got = [];
        const keep = (kind) => {
          for (const v of g.vehicles.vehicles) if (v.parked && !v.__seen) {
            v.__seen = true;
            // (no road within 200 of the spot: one in the open instead, js/cars.js "o:")
            got.push({ v, kind: kind === "road" && /^o:/.test(v.spawnKey || "") ? "open" : kind });
          }
        };
        const R = Math.random;
        Math.random = rnd;
        try {
          for (let k = 0; k < 70 && edges.length; k++) {
            const e = edges[k % edges.length];
            const i = Math.floor(rnd() * (e.points.length / 3));
            const p = { x: e.points[i * 3] + (rnd() - 0.5) * 300, z: e.points[i * 3 + 2] + (rnd() - 0.5) * 300 };
            cars.keys.clear();
            cars._spawnAt("road", p);
            keep("road");
          }
          const vs = [];
          for (const e of edges) {
            for (const end of [0, e.points.length / 3 - 1]) {
              const v = T.villages.nearestVillage?.(e.points[end * 3], e.points[end * 3 + 2], 160);
              if (v && !vs.some((u) => u.x === v.x && u.z === v.z)) vs.push(v);
            }
          }
          for (const v of vs.slice(0, 6)) for (let k = 0; k < 6; k++) {
            cars.keys.clear();
            cars._spawnAt("village", { x: v.x + 60, z: v.z });
            keep("village");
          }
          const ap = T.sites.nearest?.(home.x, home.z, 3000, "airport");
          if (ap) for (let k = 0; k < 8; k++) {
            cars.keys.clear();
            cars._spawnAt("airport", { x: ap.x + 100, z: ap.z });
            keep("airport");
          }
        } finally {
          Math.random = R;
          w.getChunk = getChunk;
        }
        const ROADIDS = new Set([3840, 3841, 3842, 3843]);
        const out = { road: [], village: [], airport: [], open: [], made };
        for (const { v, kind } of got) {
          const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
          let onAsphalt = 0;
          let minEdge = 99;
          let level = true;
          let asphaltUnder = 0;
          let half = 0;
          const g0 = w.getBlock(Math.floor(v.pos.x), Math.floor(v.pos.y - 0.6), Math.floor(v.pos.z));
          for (const [lx, lz] of [[-1.0, -2.3], [1.0, -2.3], [-1.0, 2.3], [1.0, 2.3], [-1.0, 0], [1.0, 0], [0, 0], [0, -2.3], [0, 2.3]]) {
            const x = v.pos.x + lx * c + lz * s, z = v.pos.z - lx * s + lz * c;
            const q = roads.nearest(x, z, 30);
            if (q) {
              half = q.halfWidth;
              minEdge = Math.min(minEdge, q.dist - q.halfWidth);
              if (q.dist <= q.halfWidth) onAsphalt++;
            }
            // the block under this point: solid, at the car's floor, not asphalt
            const by = Math.floor(v.pos.y - 0.5);
            const id = w.getBlock(Math.floor(x), by, Math.floor(z));
            if (ROADIDS.has(id)) asphaltUnder++;
            const above = w.getBlock(Math.floor(x), by + 1, Math.floor(z));
            if (!id || (above && !ROADIDS.has(above) && above !== 0 && g.blocks?.IS_SOLID?.[above])) level = false;
          }
          const q = roads.nearest(v.pos.x, v.pos.z, 30);
          let ang = q ? Math.abs(Math.atan2(Math.sin(v.yaw - q.heading), Math.cos(v.yaw - q.heading))) : 0;
          ang = Math.min(ang, Math.PI - ang);
          out[kind].push({ at: [B.r(v.pos.x, 10), B.r(v.pos.z, 10)], onAsphalt, asphaltUnder, minEdge: B.r(minEdge), ang: B.r(ang), level, dist: q ? B.r(q.dist) : null, kindOf: q?.kind || null, half, g0 });
        }
        for (const { v } of got) g.vehicles.remove(v);
        return out;
      });
      assert(!r.none, "no roads in this world");
      const sum = (a, f) => a.filter(f).length;
      for (const k of ["road", "village", "airport", "open"]) {
        const a = r[k];
        console.log(`        (${k}: ${a.length} parked; on the asphalt ${sum(a, (x) => x.onAsphalt > 0 || x.asphaltUnder > 0)}; not parallel ${sum(a, (x) => k === "road" && x.ang > 0.1)}; on a bridge ${sum(a, (x) => k === "road" && x.kindOf && x.kindOf !== "road" && x.dist < 15)}; nearest edge ${a.length ? Math.min(...a.map((x) => x.minEdge)) : "-"} past the asphalt)`);
        if (args.verbose) for (const x of a) console.log(`          ${JSON.stringify(x)}`);
      }
      assert(r.road.length >= 8, `few cars by the roads: ${r.road.length}`);
      for (const k of ["road", "village", "airport", "open"]) for (const x of r[k]) assert(x.onAsphalt === 0 && x.asphaltUnder === 0, `${k}: a car on the asphalt: ${JSON.stringify(x)}`);
      for (const x of r.road) assert(x.ang < 0.15 && x.minEdge > 0.15 && x.minEdge < 6, `a car by the road not parallel beside it: ${JSON.stringify(x)}`);
      for (const k of ["road", "village", "airport", "open"]) for (const x of r[k]) assert(x.level, `${k}: not on level solid ground: ${JSON.stringify(x)}`);
    });
  }

  // ---------- Screenshots (--shots=dir [--tag=before|after]) ----------

  if (SHOTS && wants("shots")) {
    const tag = typeof args.tag === "string" ? `${args.tag}-` : "";
    await browserCheck("screenshots: the seated driver and Nori from outside (chase, side, far), a wide road, a car parked beside it", async () => {
      // the car on the field, the player driving, Nori beside
      const hold = async (yaw, pitch, mode) => {
        await run(page, (g, B, a) => {
          const c = g.vehicles.active;
          c.cameraMode = a.mode;
          if (!c.__u) {
            const u = c.updateCamera.bind(c);
            c.__u = u;
            c.updateCamera = (cam, dt) => {
              if (window.__hold) {
                c.look.yaw = window.__hold[0];
                c.look.pitch = window.__hold[1];
                c.look.idle = 0;
              }
              return u(cam, dt);
            };
          }
          window.__hold = [a.yaw, a.pitch];
        }, { yaw, pitch, mode });
        await frames(page, 30);
      };
      await run(page, (g) => g.sky?.setHours?.(11));
      for (const skin of ["default", "cowboy"]) {
        await run(page, async (g, B, skin) => {
          B.clear();
          const c = B.put(B.x0 + 0.5, B.y, B.z0 + 0.5, 0.5, "red");
          g.vehicles.enter(c);
          g.player.skin = skin;
          g.avatar.setSkin(skin);
          if (skin === "default" && g.companion) {
            g.companion.summon?.();
            await new Promise((r) => setTimeout(r, 300));
            if (g.companion.m) g.companion._sitIn(c);
          }
        }, skin);
        await frames(page, 90);
        await hold(2.1, -0.18, 0);
        await shot(page, `${tag}seated-${skin}-side`);
        await hold(0.7, -0.35, 0);
        await shot(page, `${tag}seated-${skin}-rear`);
        if (skin === "default") {
          await hold(-2.3, -0.25, 1);
          await shot(page, `${tag}seated-${skin}-far-front`);
        }
      }
      await run(page, (g) => {
        window.__hold = null;
        g.player.skin = "default";
        g.avatar.setSkin("default");
        if (g.vehicles.active) g.vehicles.exit({ force: true });
      });
      // a road: from above it and along it, and a car parked beside it
      const spot = await run(page, (g) => {
        const w = g.world;
        const R = w.roads;
        if (!R) return null;
        const T = w.terrain;
        T.sites._ensureHome?.();
        const h = T.sites.home;
        const edges = R.edgesNear(h.x, h.z, 1400).sort((a, b) => b.length - a.length);
        for (const e of edges) {
          for (let i = Math.floor(e.kinds.length / 3); i < e.kinds.length - 10; i += 7) {
            if (e.kinds[i] !== 0 || e.kinds[i + 5] !== 0 || e.kinds[i - 5] !== 0) continue;
            const q = R.nearest(e.points[i * 3], e.points[i * 3 + 2], 4);
            if (q && q.kind === "road" && !T.sites.covers(Math.round(q.x), Math.round(q.z), 40)) return { x: q.x, y: q.y, z: q.z, heading: q.heading, half: q.halfWidth };
          }
        }
        return null;
      });
      if (spot) {
        await run(page, (g, B, s) => {
          const p = g.player;
          p.flying = true;
          // (beside the road, up a little, looking along it and down at it)
          const nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
          p.position.set(s.x + nx * (s.half + 8) + Math.sin(s.heading) * 14, s.y + 9, s.z + nz * (s.half + 8) + Math.cos(s.heading) * 14);
          p.yaw = s.heading + 0.35;
          p.pitch = -0.38;
          p.velocity?.set?.(0, 0, 0);
        }, spot);
        await frames(page, 400);
        const car = await run(page, (g, B, s) => {
          for (const v of [...g.vehicles.vehicles]) if (v.parked) g.vehicles.remove(v);
          g.cars.keys.clear();
          const R = Math.random;
          let k = 0;
          Math.random = () => [0.2, 0.7, 0.3, 0.9, 0.1][k++ % 5];
          let v = null;
          try {
            const r = g.world.roads.nearest(s.x, s.z, 4);
            v = g.cars._parkBeside ? g.cars._parkBeside(r, "shot") : g.cars._spawnAt("road", { x: s.x, z: s.z });
          } finally {
            Math.random = R;
          }
          if (!v || !v.pos) v = [...g.vehicles.vehicles].filter((c) => c.parked).sort((a, b) => Math.hypot(a.pos.x - s.x, a.pos.z - s.z) - Math.hypot(b.pos.x - s.x, b.pos.z - s.z))[0];
          if (!v) return null;
          // (the camera behind it along the road, a little out and up, looking at it)
          const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
          const sx = Math.sign((v.pos.x - s.x) * -fz + (v.pos.z - s.z) * fx) || 1;
          const p = g.player;
          const cx = v.pos.x - fx * 13 + -fz * sx * 3.5;
          const cz = v.pos.z - fz * 13 + fx * sx * 3.5;
          p.position.set(cx, v.pos.y + 4.5, cz);
          p.yaw = Math.atan2(-(v.pos.x - cx), -(v.pos.z - cz)) - sx * 0.25;
          p.pitch = -0.28;
          p.velocity?.set?.(0, 0, 0);
          return { x: B.r(v.pos.x), z: B.r(v.pos.z) };
        }, spot);
        report("parked for the shot", car);
        await frames(page, 90);
        await shot(page, `${tag}road-and-parked`);
        await run(page, (g, B, s) => {
          const p = g.player;
          p.position.set(s.x, s.y + 32, s.z);
          p.yaw = s.heading;
          p.pitch = -1.35;
        }, spot);
        await frames(page, 120);
        await shot(page, `${tag}road-from-above`);
      }
    });
  }

  // ---------- The driving ----------

  if (wants("driving")) {
    await browserCheck("driving: one-block steps at 15-130 km/h (up and down, head on and at an angle): climbed smoothly, no flight, no catapult, no snap in height or heading", async () => {
      const r = await run(page, (g, B) => {
        const out = {};
        const { x0, y, z0 } = B;
        for (const [kmh, ang] of [[15, 0], [50, 0], [90, 0], [130, 0], [70, 0.5]]) {
          B.clear();
          // up a block at z0 - 20, down again at z0 - 60, up at z0 - 100
          B.box(x0 - 64, x0 + 64, z0 - 59, z0 - 20, y, y);
          B.box(x0 - 64, x0 + 64, z0 - 190, z0 - 100, y, y);
          const c = B.put(x0 + 0.5, y, z0 + 30 + (ang ? 0 : 0), ang ? 0.5 : 0);
          c.sim.u = kmh / 3.6;
          c.sim.gear = Math.max(1, Math.min(6, Math.round(kmh / 30)));
          out[`${kmh}${ang ? " angled" : ""}`] = B.drive(c, 150 / Math.max(kmh, 30) * 3.6 + 1, B.cruise(kmh), { stop: (c) => c.pos.z < z0 - 140 || Math.abs(c.pos.x - x0) > 55 });
        }
        return out;
      });
      for (const k in r) report(`step ${k} km/h`, r[k]);
      for (const k in r) {
        const m = r[k];
        const v = parseInt(k);
        // (going up a block: never thrown above it; down a block at speed: a short drop, not a flight)
        assert(m.rise < 0.12 && m.gapMax < 0.8 && m.air < 0.3, `${k}: launched off a step: rise ${m.rise}, gap ${m.gapMax}, air ${m.air}`);
        // (the base snapped half a block in a frame: ~1800 m/s^2 at every speed)
        assert(m.yAcc < (v <= 20 ? 15 : v <= 70 ? 70 : 180) && m.yAcc95 < (v <= 70 ? 45 : 100), `${k}: a snap in height: ${m.yAcc} (p95 ${m.yAcc95}) m/s^2`);
        assert(m.camYAcc < (v <= 70 ? 60 : 120), `${k}: the camera jolts: ${m.camYAcc} m/s^2`);
        assert(m.yawAcc < 3, `${k}: a snap in heading: ${m.yawAcc} rad/s^2`);
        assert(m.sink95 < 0.1, `${k}: the wheels sink: p95 ${m.sink95}`);
        assert(m.kmhMin > (parseInt(k) < 30 ? 3 : parseInt(k) * 0.6), `${k}: stalled on the step: ${m.kmhMin} km/h`);
      }
    });

    await browserCheck("driving: half slabs (a road's half steps up a grade, a single slab strip): smooth (no jitter), the wheels on the asphalt", async () => {
      const r = await run(page, (g, B) => {
        const out = {};
        const { x0, y, z0 } = B;
        const SLAB = 3841;
        for (const kmh of [40, 90, 140]) {
          B.clear();
          // a grade: up half a block every 3 blocks to 5 high, then level, then down again
          for (let i = 0; i < 10; i++) {
            const h = (i + 1) * 0.5;
            const full = Math.floor(h);
            const za = z0 - 10 - 3 * i;
            if (full > 0) B.box(x0 - 64, x0 + 64, za - 2, za, y, y + full - 1, 3840);
            if (h - full >= 0.5) B.box(x0 - 64, x0 + 64, za - 2, za, y + full, y + full, SLAB);
          }
          B.box(x0 - 64, x0 + 64, z0 - 80, z0 - 40, y, y + 4, 3840);
          for (let i = 0; i < 10; i++) {
            const h = 5 - (i + 1) * 0.5;
            const full = Math.floor(h);
            const za = z0 - 81 - 3 * i;
            if (full > 0) B.box(x0 - 64, x0 + 64, za - 2, za, y, y + full - 1, 3840);
            if (h - full >= 0.5) B.box(x0 - 64, x0 + 64, za - 2, za, y + full, y + full, SLAB);
          }
          // a lone slab strip across the road
          B.box(x0 - 64, x0 + 64, z0 - 130, z0 - 129, y, y, SLAB);
          const c = B.put(x0 + 0.5, y, z0 + 30, 0);
          c.sim.u = kmh / 3.6;
          c.sim.gear = Math.max(1, Math.min(6, Math.round(kmh / 30)));
          out[kmh] = B.drive(c, 220 / kmh * 3.6 + 1, B.cruise(kmh), { stop: (c) => c.pos.z < z0 - 150 });
        }
        return out;
      });
      for (const k in r) report(`slabs ${k} km/h`, r[k]);
      for (const k in r) {
        const m = r[k];
        const v = parseInt(k);
        assert(m.yAcc < (v <= 40 ? 50 : v <= 90 ? 130 : 260) && m.yAcc95 < (v <= 90 ? 70 : 100), `${k}: jitter on the slabs: ${m.yAcc} (p95 ${m.yAcc95}) m/s^2`);
        assert(m.rise < 0.12 && (v > 100 || m.air < 0.1), `${k}: flew off a slab: rise ${m.rise}, air ${m.air}`);
        assert(m.sink95 < 0.15 && m.float95 < 0.15, `${k}: the wheels sink or float: sink p95 ${m.sink95}, float p95 ${m.float95}`);
      }
    });

    await browserCheck("driving: slow and backwards: a crawl over a block, reverse straight and in an arc, back over a block", async () => {
      const r = await run(page, (g, B) => {
        const out = {};
        const { x0, y, z0 } = B;
        B.clear();
        B.box(x0 - 64, x0 + 64, z0 - 190, z0 - 10, y, y);
        let c = B.put(x0 + 0.5, y, z0 + 2, 0);
        // a crawl: the throttle feathered to about 5 km/h
        out.crawl = B.drive(c, 12, (c) => (c.sim.u * 3.6 < 5 ? ["KeyW"] : []), { stop: (c) => c.pos.z < z0 - 20 });
        out.crawl.climbed = B.r(c.pos.y - y);
        B.clear();
        c = B.put(x0 + 0.5, y, z0 - 40, 0);
        out.reverse = B.drive(c, 4, () => ["KeyS"]);
        B.clear();
        c = B.put(x0 + 0.5, y, z0 - 40, 0);
        out.arc = B.drive(c, 5, (c, t) => (t < 1 ? ["KeyS"] : ["KeyS", "KeyA"]));
        // backwards up a block
        B.clear();
        B.box(x0 - 64, x0 + 64, z0 + 4, z0 + 50, y, y);
        c = B.put(x0 + 0.5, y, z0 - 10, 0);
        out.backUp = B.drive(c, 8, () => ["KeyS"], { stop: (c) => c.pos.z > z0 + 20 });
        out.backUp.climbed = B.r(c.pos.y - y);
        return out;
      });
      for (const k in r) report(k, r[k]);
      assert(r.crawl.climbed > 0.9 && r.crawl.dz < -15, `the crawl: ${JSON.stringify(r.crawl)}`);
      assert(r.crawl.yAcc < 10 && r.crawl.vyMax < 1.5, `the crawl's step: ${JSON.stringify(r.crawl)}`);
      assert(r.reverse.kmhMin < -10 && r.reverse.kmhMin > -45 && Math.abs(r.reverse.turned) < 0.05 && Math.abs(r.reverse.dx) < 0.5, `reverse: ${JSON.stringify(r.reverse)}`);
      assert(r.arc.turned < -0.6 && r.arc.betaMax < 0.5 && r.arc.yawAcc < 6, `the arc backwards: ${JSON.stringify(r.arc)}`);
      assert(r.backUp.climbed > 0.9 && r.backUp.vyMax < 3, `backwards up a block: ${JSON.stringify(r.backUp)}`);
    });

    await browserCheck("driving: full lock at 40-150 km/h, a slalom at 110, a handbrake drift caught: turns well, never spins, the camera smooth", async () => {
      const r = await run(page, (g, B) => {
        const out = {};
        const { x0, y, z0 } = B;
        for (const kmh of [40, 90, 150]) {
          B.clear();
          const c = B.put(x0 + 0.5, y, z0 + 20, 0);
          c.sim.u = kmh / 3.6;
          c.sim.gear = Math.max(1, Math.min(6, Math.round(kmh / 30)));
          out[`lock ${kmh}`] = B.drive(c, 2.5, B.cruise(kmh, ["KeyA"]));
        }
        B.clear();
        let c = B.put(x0 + 0.5, y, z0 + 40, 0);
        c.sim.u = 110 / 3.6;
        c.sim.gear = 4;
        out.slalom = B.drive(c, 4, (c, t) => B.cruise(110, [Math.floor(t / 0.6) % 2 ? "KeyD" : "KeyA"])(c));
        B.clear();
        c = B.put(x0 + 0.5, y, z0 + 40, 0);
        c.sim.u = 75 / 3.6;
        c.sim.gear = 3;
        // the drift: a flick with the handbrake, then the throttle with the
        // player's counter-steer (the tail out to the right: beta < 0), then straight
        const counter = (c) => (c.sim.beta < -0.45 ? ["KeyW", "KeyD"] : c.sim.beta > -0.2 ? ["KeyW", "KeyA"] : ["KeyW"]);
        out.drift = B.drive(c, 5, (c, t) => (t < 0.45 ? ["KeyA", "Space"] : t < 2.6 ? counter(c) : ["KeyW"]));
        out.drift.endBeta = B.r(Math.abs(c.sim.beta));
        // a careless one (no handbrake): full lock at 90 with the throttle
        // stabbed and lifted, then straight on the throttle
        B.clear();
        c = B.put(x0 + 0.5, y, z0 + 40, 0);
        c.sim.u = 90 / 3.6;
        c.sim.gear = 3;
        out.careless = B.drive(c, 3.5, (c, t) => (t < 0.5 ? ["KeyA", "KeyW"] : t < 0.9 ? ["KeyA"] : t < 1.6 ? ["KeyW", "KeyA"] : ["KeyW"]));
        out.careless.endBeta = B.r(Math.abs(c.sim.beta));
        // donuts (the player's own: a flick on the handbrake, then lock and
        // the throttle held): round and round on the spot, as Drift King wants
        B.clear();
        c = B.put(x0 + 0.5, y, z0 - 60, 0);
        c.sim.u = 65 / 3.6;
        c.sim.gear = 2;
        const p0 = c.pos.clone();
        let far = 0;
        out.donut = B.drive(c, 4, (c, t) => {
          far = Math.max(far, Math.hypot(c.pos.x - p0.x, c.pos.z - p0.z));
          return t < 0.35 ? ["KeyW", "KeyD", "Space"] : ["KeyW", "KeyD"];
        });
        out.donut.far = B.r(far);
        return out;
      });
      for (const k in r) report(k, r[k]);
      for (const kmh of [40, 90, 150]) {
        const m = r[`lock ${kmh}`];
        assert(m.betaMax < 0.6, `lock ${kmh}: spun: beta ${m.betaMax}`);
        // (at 150 km/h the tyres' grip, ~1.4 g, is the limit: ~0.33 rad/s)
        assert(Math.abs(m.turned) > (kmh < 60 ? 2 : kmh < 120 ? 0.9 : 0.7), `lock ${kmh}: hardly turns: ${m.turned}`);
      }
      assert(r.slalom.betaMax < 0.4 && r.slalom.camYawAcc < 25, `the slalom: ${JSON.stringify(r.slalom)}`);
      assert(r.drift.betaMax > 0.3 && r.drift.betaMax < 1.1 && r.drift.endBeta < 0.1, `the drift: ${JSON.stringify(r.drift)}`);
      // (careless: full lock and the throttle held after the flick: it slides wide, it never spins round)
      assert(r.careless.betaMax < 1.1 && r.careless.kmhMin > 15 && r.careless.endBeta < 0.3, `the careless lock spun: ${JSON.stringify(r.careless)}`);
      // (the base: turned 5.4 rad within 24 m; its camera whipped round, camYawAcc 97, camAcc 588)
      assert(Math.abs(r.donut.turned) > 3.5 && r.donut.far < 30, `no donuts: ${JSON.stringify(r.donut)}`);
      assert(r.donut.camYawAcc < 20 && r.donut.camAcc < 200, `the donut's camera: ${JSON.stringify(r.donut)}`);
    });

    await browserCheck("driving: a glancing blow on a wall at 90 km/h and a parked car hit at 60: no launch (up or sideways), no spin", async () => {
      const r = await run(page, (g, B) => {
        const out = {};
        const { x0, y, z0 } = B;
        B.clear();
        B.box(x0 + 4, x0 + 5, z0 - 190, z0 + 10, y, y + 2);
        let c = B.put(x0 - 4, y, z0 + 30, -0.35);
        c.sim.u = 90 / 3.6;
        c.sim.gear = 4;
        out.wall = B.drive(c, 2.5, B.cruise(90));
        out.wall.health = Math.round(c.health);
        B.clear();
        const other = B.put(x0 + 0.5, y, z0 - 8, Math.PI / 2, "blue");
        c = B.put(x0 + 0.5, y, z0 + 30, 0);
        c.sim.u = 60 / 3.6;
        c.sim.gear = 2;
        out.car = B.drive(c, 2.5, B.cruise(60));
        out.car.other = { moved: B.r(Math.hypot(other.pos.x - x0 - 0.5, other.pos.z - z0 + 8)), y: B.r(other.pos.y - y), yaw: B.r(other.yaw) };
        return out;
      });
      for (const k in r) report(k, r[k]);
      assert(r.wall.vyMax < 2 && r.wall.gapMax < 0.4 && r.wall.betaMax < 1 && r.wall.rMax < 2.5, `the wall: ${JSON.stringify(r.wall)}`);
      assert(r.car.vyMax < 2 && r.car.gapMax < 0.4 && Math.abs(r.car.other.y) < 0.3 && r.car.other.moved < 12, `the car: ${JSON.stringify(r.car)}`);
    });

    await browserCheck("driving: rough ground (a block high in 5 x 5 patches) at 70 km/h: the body and the chase camera smooth, the wheels on the ground", async () => {
      const r = await run(page, (g, B) => {
        const { x0, y, z0 } = B;
        B.clear();
        // patches: a hash of 5 x 5 cells, a third of them a block up (a meadow's ups and downs, every few metres)
        const l = [];
        for (let x = x0 - 30; x <= x0 + 30; x++) for (let z = z0 - 180; z <= z0 - 5; z++) {
          const cx = Math.floor(x / 5), cz = Math.floor(z / 5);
          const h = ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) % 3 === 0;
          if (h) l.push(x, y, z, 2);
        }
        g.world.setBlocks(l);
        const c = B.put(x0 + 0.5, y, z0 + 30, 0);
        c.sim.u = 70 / 3.6;
        c.sim.gear = 3;
        return B.drive(c, 9, B.cruise(70), { stop: (c) => c.pos.z < z0 - 170 });
      });
      report("rough", r);
      assert(r.rise < 0.12 && r.air < 0.1, `flew: ${JSON.stringify(r)}`);
      // (the base: yAcc 1799, the camera's the same, 1.95 s in the air)
      assert(r.yAcc95 < 90 && r.camYAcc < 70 && r.camAcc < 70, `the body or the camera shakes: ${JSON.stringify(r)}`);
      assert(r.sink95 < 0.2 && r.float95 < 0.3, `the wheels sink or float: ${JSON.stringify(r)}`);
      assert(r.yawAcc95 < 2, `the heading jerks: ${JSON.stringify(r)}`);
    });
  }

  await browser.close();
  server.close();
  if (errors.length) console.log(`console errors:\n  ${errors.slice(0, 10).join("\n  ")}`);
}
