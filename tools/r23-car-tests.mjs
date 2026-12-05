// Round 23.E tests: the Corvette C8 Z06 (js/vehicle-car.js, js/car-physics.js,
// js/cars.js), the radio (js/radio.js), the car missions (js/mission-cars.js).
// In Node (fast): the model's file (its size, its triangles, the licence
// beside it), the radio's tracks on disk, the car's physics on its own
// (0-100, top speed, braking, a drift held and caught).
// In the browser (the real game, a flat stone field high up):
//   - the model loads (its wheels and calipers split, the paint marked, the
//     size of a real car: 1 block = 1 m), lazily (not before a car is near);
//   - acceleration (0-100 km/h in about 3 s) and top speed (about 300);
//     braking; the gears go up and down; reverse;
//   - a handbrake drift: the tail out, the smoke and the skid marks, and the
//     car straightens out again;
//   - a 1-block step and a ramp are climbed; a 2-block wall stops it (with
//     damage at speed); another car is hit and pushed (both damaged); water
//     stops it;
//   - every colour (the items in the Creative palette, the call-in's swatch
//     row, random colours for the parked cars);
//   - the radio: Period / Comma / Slash in a vehicle; the "now playing" text;
//     silent on foot; keeps the position per track;
//   - each car mission starts and completes (and the getaway can fail);
//   - save / load (colour, health, where);
//   - the companion hooks (companionPoses, passengerSeatLocal);
//   - no console errors.
// With --online (by default too): the guest sees the host's car (its colour,
// where, the wheels turning) and rides in it as the passenger.
//
//   node r23-car-tests.mjs [--only=substring] [--node] [--offline] [--verbose] [--shots=dir]
// (GAME_ROOT=dir runs another copy of the game.)
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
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
  }
}

// ---------- Node ----------

await check("the model file: 0.5-3 MB, 40-100k triangles, Meshopt-compressed, the wheels and calipers split, the paint marked; the licence beside it", async () => {
  const file = path.join(ROOT, "assets/models/corvette/corvette.glb");
  const buf = fs.readFileSync(file);
  assert(buf.length > 500e3 && buf.length < 3e6, `size ${buf.length}`);
  assert(buf.readUInt32LE(0) === 0x46546c67, "not a GLB");
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  assert((json.extensionsUsed || []).includes("EXT_meshopt_compression"), `extensions: ${json.extensionsUsed}`);
  let tris = 0;
  for (const m of json.meshes) for (const p of m.primitives) tris += json.accessors[p.indices].count / 3;
  assert(tris >= 40e3 && tris <= 100e3, `triangles ${tris}`);
  const names = json.nodes.map((n) => n.name || "");
  for (const w of ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"]) assert(names.includes(w), `no node ${w}: ${names.join(",")}`);
  assert(names.filter((n) => /^caliper_/.test(n)).length >= 2, `calipers: ${names.join(",")}`);
  assert(json.materials.some((m) => m.name === "paint"), `materials: ${json.materials.map((m) => m.name)}`);
  const lic = fs.readFileSync(path.join(ROOT, "assets/models/corvette/license.txt"), "utf8");
  assert(/RPMRender/.test(lic) && /Standard/i.test(lic), "the licence");
  console.log(`        (${(buf.length / 1e6).toFixed(2)} MB, ${tris} triangles)`);
});

await check("the radio's tracks are on disk (the table in js/radio.js names each one)", async () => {
  const src = fs.readFileSync(path.join(ROOT, "js/radio.js"), "utf8");
  const files = [...src.matchAll(/file:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert(files.length >= 6, `tracks: ${files.length}`);
  for (const f of files) {
    const st = fs.statSync(path.join(ROOT, "assets/music/radio", f));
    assert(st.size > 100e3, `${f}: ${st.size}`);
  }
});

// (car-physics.js has no imports: it runs as it is.)
await check("the physics on its own: 0-100 in about 3 s, top speed about 300, 100-0 in under 40 m, a handbrake drift held and caught, stable at 250 on full lock", async () => {
  const { CarSim } = await import(pathToFileURL(path.join(ROOT, "js/car-physics.js")).href);
  const dt = 1 / 120;
  const env = { ground: true, grip: 1, slope: 0, drag: 0 };
  let s = new CarSim();
  let t = 0;
  let t100 = 0;
  while (t < 60) {
    s.step(dt, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false }, env);
    t += dt;
    if (!t100 && s.kmh >= 100) t100 = t;
  }
  assert(t100 > 2.2 && t100 < 3.6, `0-100 in ${t100.toFixed(2)} s`);
  assert(s.kmh > 280 && s.kmh < 320, `top speed ${s.kmh.toFixed(0)}`);
  s = new CarSim();
  s.u = 100 / 3.6;
  s.gear = 3;
  let d = 0;
  for (let i = 0; i < 2000 && s.u > 0.05; i++) {
    s.step(dt, { throttle: 0, brake: 1, steer: 0, handbrake: false, nitro: false }, env);
    d += s.u * dt;
  }
  assert(d < 40, `100-0 in ${d.toFixed(1)} m`);
  // A drift: 80 km/h, a flick and the handbrake, then throttle and counter-steer, then let go.
  s = new CarSim();
  s.u = 80 / 3.6;
  s.gear = 3;
  let maxBeta = 0;
  for (let i = 0; i < 120 * 0.6; i++) s.step(dt, { throttle: 0.6, brake: 0, steer: 1, handbrake: true, nitro: false }, env), (maxBeta = Math.max(maxBeta, Math.abs(s.beta)));
  for (let i = 0; i < 120 * 1.5; i++) s.step(dt, { throttle: 1, brake: 0, steer: 0.4, handbrake: false, nitro: false }, env), (maxBeta = Math.max(maxBeta, Math.abs(s.beta)));
  assert(maxBeta > 0.25, `the tail never came out: beta ${maxBeta.toFixed(2)}`);
  for (let i = 0; i < 120 * 3; i++) s.step(dt, { throttle: 0.3, brake: 0, steer: 0, handbrake: false, nitro: false }, env);
  assert(Math.abs(s.beta) < 0.08 && Math.abs(s.r) < 0.3 && s.kmh > 15, `didn't straighten out: beta ${s.beta.toFixed(2)}, r ${s.r.toFixed(2)}, ${s.kmh.toFixed(0)} km/h`);
  s = new CarSim();
  s.u = 250 / 3.6;
  s.gear = 7;
  let worst = 0;
  for (let i = 0; i < 120 * 3; i++) s.step(dt, { throttle: 1, brake: 0, steer: 1, handbrake: false, nitro: false }, env), (worst = Math.max(worst, Math.abs(s.beta)));
  assert(worst < 0.35, `spun at 250: beta ${worst.toFixed(2)}`);
});

// ---------- In the browser ----------

if (!args.node) await browserChecks();

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const PORT = 13000 + Math.floor(Math.random() * 40);
  const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".m4a": "audio/mp4" };
  const server = http.createServer((req, res) => {
    let filePath = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
    if (filePath.endsWith("/")) filePath = path.join(filePath, "index.html");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      // (Ranges for the radio's <audio>: Chromium seeks with them.)
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
      const type = MIME[path.extname(filePath)] || "application/octet-stream";
      if (range) {
        const a = range[1] ? +range[1] : 0;
        const b = range[2] ? +range[2] : data.length - 1;
        res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${a}-${b}/${data.length}`, "Accept-Ranges": "bytes", "Content-Length": b - a + 1 });
        res.end(data.subarray(a, b + 1));
        return;
      }
      res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes" });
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
      // (A page closed on purpose: its peers' lost-connection notices are expected.)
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

  // The test bench (window.__r23): a flat stone field at y 70 round the
  // player (x0 +-100, z0 - 160 .. z0 + 40, air up to y 110), helpers to build
  // on it, put a car down and drive it with keys held.
  const BENCH = `(g) => {
    if (window.__r23) return true;
    const T = g.THREE;
    const B = {};
    B.field = async () => {
      const p = g.player;
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      const x0 = B.x0 ?? Math.floor(p.position.x), z0 = B.z0 ?? Math.floor(p.position.z);
      B.x0 = x0;
      B.z0 = z0;
      for (let cx = (x0 - 112) >> 4; cx <= (x0 + 112) >> 4; cx++) for (let cz = (z0 - 180) >> 4; cz <= (z0 + 60) >> 4; cz++) g.world._generate(cx, cz);
      const y = (B.y = 70);
      const list = [];
      for (let x = x0 - 100; x <= x0 + 100; x++) for (let z = z0 - 160; z <= z0 + 40; z++) for (let k = -6; k < 40; k++) list.push(x, y + k, z, k < 0 ? 1 : 0);
      g.world.setBlocks(list);
      g.player.setMode("creative");
      g.player.damage = () => false;
      if (g.cars) g.cars.parkedOn = false;
      for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
      p.flying = true;
      p.position.set(x0 + 0.5, y + 30, z0 + 0.5);
      return { x0, y, z0 };
    };
    B.box = (xa, xb, za, zb, ya, yb, id = 1) => {
      const l = [];
      for (let x = xa; x <= xb; x++) for (let z = za; z <= zb; z++) for (let y = ya; y <= yb; y++) l.push(x, y, z, id);
      g.world.setBlocks(l);
    };
    B.clear = () => {
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      for (const v of [...g.vehicles.vehicles]) if (!v.occupied) g.vehicles.remove(v);
      // (Back from a long drive: the field's chunks may have gone with the player; it is laid again.)
      if (!g.vehicles.active && g.player.position.distanceTo(new T.Vector3(B.x0, B.y + 30, B.z0)) > 120) {
        g.player.flying = true;
        g.player.position.set(B.x0 + 0.5, B.y + 30, B.z0 + 0.5);
      }
      let missing = false;
      for (let cx = (B.x0 - 112) >> 4; cx <= (B.x0 + 112) >> 4; cx++) {
        for (let cz = (B.z0 - 180) >> 4; cz <= (B.z0 + 60) >> 4; cz++) {
          if (g.world.getChunk(cx, cz)) continue;
          missing = true;
          g.world._generate(cx, cz);
        }
      }
      if (missing) B.box(B.x0 - 100, B.x0 + 100, B.z0 - 160, B.z0 + 40, B.y + 25, B.y + 39, 0);
      B.box(B.x0 - 100, B.x0 + 100, B.z0 - 160, B.z0 + 40, B.y, B.y + 24, 0);
      B.box(B.x0 - 100, B.x0 + 100, B.z0 - 160, B.z0 + 40, B.y - 6, B.y - 1, 1);
    };
    // A long straight for the top speed: stone 11 wide from z0 + 40 to z0 - len (air over it).
    B.strip = (len) => {
      const { x0, y, z0 } = B;
      for (let cx = (x0 - 8) >> 4; cx <= (x0 + 8) >> 4; cx++) for (let cz = (z0 - len - 16) >> 4; cz <= (z0 + 60) >> 4; cz++) g.world._generate(cx, cz);
      B.box(x0 - 5, x0 + 5, z0 - len, z0 + 40, y - 2, y - 1, 1);
      B.box(x0 - 5, x0 + 5, z0 - len, z0 + 40, y, y + 14, 0);
    };
    B.r = (n) => Math.round(n * 100) / 100;
    // (After a long drive: the player back over the field, before its chunks go.)
    B.home = () => {
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      g.player.flying = true;
      g.player.position.set(B.x0 + 0.5, B.y + 30, B.z0 + 0.5);
    };
    B.put = (x, y, z, yaw = 0, color = "red", extra = {}) => {
      const c = g.vehicles.create("car", { pos: [x, y, z], yaw, color, ...extra });
      // (What hurt it, for the reports.)
      c.hits = [];
      const dmg = c.damage.bind(c);
      c.damage = (n, cause, ...rest) => {
        c.hits.push(cause + ":" + Math.round(n) + "@" + B.r(c.pos.z - B.z0));
        return dmg(n, cause, ...rest);
      };
      return c;
    };
    // Drives c for secs with keys held (the player in it); probe(c, i) each step.
    B.drive = (c, keys, secs, probe, dt = 1 / 30, stay = false) => {
      if (g.vehicles.active !== c) g.vehicles.enter(c);
      for (const k of keys) g.player.keys.add(k);
      let top = c.pos.y, maxKmh = 0;
      const s0 = c.pos.clone();
      for (let i = 0; i < secs / dt; i++) {
        g.vehicles.update(dt);
        top = Math.max(top, c.pos.y);
        maxKmh = Math.max(maxKmh, Math.abs(c.kmh));
        if (probe && probe(c, i, i * dt) === true) break;
      }
      for (const k of keys) g.player.keys.delete(k);
      if (!stay) g.vehicles.exit({ force: true });
      return { moved: B.r(Math.hypot(c.pos.x - s0.x, c.pos.z - s0.z)), top: B.r(top - B.y), y: B.r(c.pos.y - B.y), maxKmh: B.r(maxKmh), kmh: B.r(c.kmh), z: B.r(c.pos.z - B.z0), x: B.r(c.pos.x - B.x0), health: Math.round(c.health), alive: c.alive, hits: (c.hits || []).splice(0).slice(0, 6) };
    };
    window.__r23 = B;
    return true;
  }`;
  const bench = async (p) => {
    await p.evaluate(async () => {
      window.__carMod = { ...(await import("./js/vehicle-car.js")), ...(await import("./js/radio.js")) };
      window.__blocks = await import("./js/blocks.js");
    });
    return p.evaluate((src) => new Function("g", `return (${src})(g);`)(window.__ufo), BENCH);
  };
  const run = (p, fn, arg) => p.evaluate(([src, a]) => new Function("g", "B", "arg", `return (${src})(g, B, arg);`)(window.__ufo, window.__r23, a), [fn.toString(), arg]);

  const page = await newPage("solo");
  // (When the model is asked for, against the page's own load.)
  const glb = { at: 0, loaded: 0, ready: 0 };
  page.on("request", (q) => {
    if (/corvette\.glb/.test(q.url()) && !glb.at) glb.at = Date.now();
  });
  page.on("load", () => (glb.loaded = Date.now()));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=2323&graphics=low&board&auto=0`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  glb.ready = Date.now();
  await play(page);
  await bench(page);
  await run(page, (g, B) => B.field());

  await browserCheck("the model loads lazily (after the game is up); the stand-in box first, then the GLB (wheels and calipers on their own pivots, the paint marked, about 4.6 m long)", async () => {
    // (Asked for after the game was up: the preload waits 4 s after boot, or the first car.)
    for (let i = 0; i < 100 && !glb.at; i++) await new Promise((r) => setTimeout(r, 200));
    assert(glb.at && glb.at > glb.loaded + 2000, `the model was fetched with the page: ${JSON.stringify(glb)}`);
    console.log(`        (asked for ${((glb.at - glb.loaded) / 1000).toFixed(1)} s after the page loaded, ${((glb.at - glb.ready) / 1000).toFixed(1)} s after the game was ready)`);
    const ok = await until(page, async (g) => (await import("./js/vehicle-car.js")).carModelState.ready, 60000);
    assert(ok, "the model never loaded");
    const r = await run(page, async (g, B) => {
      const M = await import("./js/vehicle-car.js");
      const c = B.put(B.x0 + 0.5, B.y, B.z0 - 10, 0, "red");
      await new Promise((r) => setTimeout(r, 50)); // (the model is built on the loader's promise)
      g.vehicles.update(1 / 30);
      const m = c.model;
      const box = new g.THREE.Box3().setFromObject(m.root);
      const size = box.getSize(new g.THREE.Vector3());
      const wheels = (m.wheels || []).filter((w) => w.parts.some((o) => /^wheel_/.test(o.name))).length;
      const calipers = (m.wheels || []).filter((w) => w.parts.some((o) => /^caliper_/.test(o.name))).length;
      // (each wheel's centre, in the car's frame: the steering pivots)
      const centres = (m.wheels || []).map((w) => w.steer.position.toArray().map(B.r));
      const out = { state: { ...M.carModelState }, wheels, calipers, centres, size: size.toArray().map(B.r), ready: m.ready, paint: m.mats.paint.length, standIn: m.standIn.visible, y: B.r(c.pos.y - B.y) };
      g.vehicles.remove(c);
      return out;
    });
    console.log(`        (${JSON.stringify(r)})`);
    assert(r.wheels === 4, `wheels ${r.wheels}`);
    assert(r.calipers >= 2, `calipers ${r.calipers}`);
    assert(r.size[2] > 4.3 && r.size[2] < 4.9 && r.size[0] > 1.8 && r.size[0] < 2.2 && r.size[1] > 1.0 && r.size[1] < 1.4, `size ${r.size}`);
    assert(r.state.tris > 40e3 && r.state.tris < 100e3, `triangles ${r.state.tris}`);
    assert(r.ready && !r.standIn && r.paint > 0, `the model not shown: ${JSON.stringify(r)}`);
    assert(Math.abs(r.y) < 0.2, `resting at ${r.y}`);
  });

  await browserCheck("acceleration: 0-100 km/h in about 3 s, the gears up in order; top speed about 300 km/h on a long straight (and no more); brakes from 100 in under 45 m; S again: reverse", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      B.strip(2300);
      const c = B.put(B.x0 + 0.5, B.y, B.z0 + 30, 0, "yellow");
      let t100 = 0;
      let t200 = 0;
      const gears = [];
      const a = B.drive(c, ["KeyW"], 22, (c, i, t) => {
        if (!t100 && c.kmh >= 100) t100 = t;
        if (!t200 && c.kmh >= 200) t200 = t;
        if (c.gear !== gears[gears.length - 1]) gears.push(c.gear);
      });
      // Flat out from 285 km/h in 8th: it settles at its top speed.
      c.pos.set(B.x0 + 0.5, B.y, B.z0 + 30);
      c.sim.u = 285 / 3.6;
      c.sim.gear = 8;
      let top = 0;
      const b = B.drive(c, ["KeyW"], 18, (c) => {
        top = Math.max(top, c.kmh);
      });
      // From 100 km/h: S to a stop.
      c.pos.set(B.x0 + 0.5, B.y, B.z0 + 30);
      c.sim.u = 100 / 3.6;
      c.sim.v = c.sim.r = 0;
      c.sim.gear = 3;
      const z0 = c.pos.z;
      let stopAt = null;
      const s = B.drive(c, ["KeyS"], 5, (c, i, t) => {
        if (stopAt === null && c.sim.u < 0.3) stopAt = { d: B.r(z0 - c.pos.z), t: B.r(t) };
      });
      const reverse = { kmh: B.r(c.sim.u * 3.6), gear: c.gear };
      B.home();
      return { t100: B.r(t100), t200: B.r(t200), gears, a, top: B.r(top), b, stopAt, s, reverse };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    console.log(`        (0-100 ${r.t100} s, 0-200 ${r.t200} s, ${r.a.maxKmh} km/h after 22 s; top ${r.top}; 100-0 in ${r.stopAt?.d} m; reverse ${r.reverse.kmh} km/h)`);
    assert(r.t100 > 2.2 && r.t100 < 3.6, `0-100 in ${r.t100}`);
    // (7th and 8th are overdrives: the top speed comes in 6th, as the real car's.)
    assert(r.gears.slice(0, 6).join() === "1,2,3,4,5,6", `gears ${r.gears}`);
    assert(r.a.maxKmh > 250, `after 22 s flat out: ${r.a.maxKmh} km/h`);
    assert(r.top > 288 && r.top < 318, `top speed ${r.top}`);
    assert(r.stopAt && r.stopAt.d < 45 && r.stopAt.d > 15, `100-0: ${JSON.stringify(r.stopAt)}`);
    assert(r.reverse.kmh < -5 && r.reverse.gear === -1, `reverse: ${JSON.stringify(r.reverse)}`);
  });

  await browserCheck("speed-sensitive steering: a tight turn slow, a gentle one fast (and no spin at 250 km/h on full lock); the body leans out of a corner and dives under braking", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      const c = B.put(B.x0 + 0.5, B.y, B.z0 + 20, 0, "blue");
      c.sim.u = 20 / 3.6;
      c.sim.gear = 1;
      B.drive(c, ["KeyA"], 0.6, null, 1 / 60, true);
      const yawSlow = Math.abs(c.sim.r);
      const lockSlow = Math.abs(c.sim.delta);
      // A corner at 90: the body leans out (the right side down in a left turn).
      c.sim.u = 90 / 3.6;
      c.sim.gear = 3;
      let rollMax = 0;
      B.drive(c, ["KeyW", "KeyA"], 0.8, (c) => (rollMax = Math.max(rollMax, c._br ?? 0)), 1 / 60, true);
      B.drive(c, [], 0.1);
      B.strip(2300);
      c.pos.set(B.x0 + 0.5, B.y, B.z0 + 30);
      c.yaw = 0;
      c.sim.u = 250 / 3.6;
      c.sim.v = c.sim.r = 0;
      c.sim.gear = 7;
      let beta = 0;
      B.drive(c, ["KeyW", "KeyA"], 0.5, (c) => (beta = Math.max(beta, Math.abs(c.sim.beta))), 1 / 60, true);
      const lockFast = Math.abs(c.sim.delta);
      // Braking hard: the nose dips (the body's pitch < 0).
      let pitchMin = 0;
      B.drive(c, ["KeyS"], 1.2, (c) => (pitchMin = Math.min(pitchMin, c._bp ?? 0)), 1 / 60);
      B.home();
      return { yawSlow: B.r(yawSlow), lockSlow: B.r(lockSlow), lockFast: B.r(lockFast), beta: B.r(beta), roll: B.r(rollMax), pitchMin: Math.round(pitchMin * 1000) / 1000 };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(r.lockSlow > 0.35 && r.lockFast < r.lockSlow * 0.3, `steering lock slow ${r.lockSlow}, fast ${r.lockFast}`);
    assert(r.beta < 0.3, `slid at 250: ${r.beta}`);
    assert(r.roll > 0.02, `no body roll: ${r.roll}`);
    assert(r.pitchMin < -0.005, `no nose dive braking: ${r.pitchMin}`);
  });

  await browserCheck("a handbrake drift: the tail comes out (Space and a flick), held on the throttle, the tyre smoke and skid marks; let go and it straightens out; the drift scores points", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      const { skidMarksOf } = window.__carMod;
      const sk = skidMarksOf(g.vehicles);
      sk.clear();
      const fx = g.effects;
      let smoke = 0;
      const spawn = fx.smoke.spawn;
      fx.smoke.spawn = (o) => {
        smoke++;
        return spawn.call(fx.smoke, o);
      };
      const ev0 = g.cars.events.length;
      const pts0 = g.stats.world.driftPoints || 0;
      const c = B.put(B.x0 + 0.5, B.y, B.z0 + 30, 0, "orange");
      try {
        // Up to 70 km/h, then a flick with the handbrake, then the throttle and opposite lock.
        B.drive(c, ["KeyW"], 4, (c) => c.kmh >= 70, 1 / 60, true);
        const v0 = c.kmh;
        let beta = 0;
        B.drive(c, ["KeyA", "Space"], 0.45, (c) => (beta = Math.max(beta, Math.abs(c.sim.beta))), 1 / 60, true);
        let held = 0;
        B.drive(c, ["KeyW", "KeyA"], 2.0, (c, i, t) => {
          beta = Math.max(beta, Math.abs(c.sim.beta));
          if (Math.abs(c.sim.beta) > 0.2) held += 1 / 60;
        }, 1 / 60, true);
        const midDrift = Math.round(c.drift.pts);
        // Let go: straight ahead on a little throttle.
        let settled = null;
        B.drive(c, ["KeyW"], 4, (c, i, t) => {
          if (settled === null && Math.abs(c.sim.beta) < 0.05 && Math.abs(c.sim.r) < 0.15) settled = B.r(t);
        }, 1 / 60, true);
        B.drive(c, [], 1.5, null, 1 / 60);
        const ev = g.cars.events.slice(ev0).filter((e) => e.type === "drift");
        return { v0: B.r(v0), beta: B.r(beta), held: B.r(held), smoke, skids: sk.count, settled, midDrift, events: ev.map((e) => e.data.pts), stat: (g.stats.world.driftPoints || 0) - pts0, kmh: c.kmh, alive: c.alive };
      } finally {
        fx.smoke.spawn = spawn;
      }
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    console.log(`        (beta ${r.beta} rad, ${r.held} s held, ${r.smoke} smoke puffs, ${r.skids} skid strips, straight again after ${r.settled} s, ${r.events} points)`);
    assert(r.beta > 0.3, `the tail never came out: ${r.beta}`);
    assert(r.held > 0.6, `the slide wasn't held: ${r.held} s`);
    assert(r.smoke > 15, `tyre smoke: ${r.smoke}`);
    assert(r.skids > 20, `skid marks: ${r.skids}`);
    assert(r.settled !== null && r.settled < 3, `didn't straighten out: ${r.settled}`);
    assert(r.events.length >= 1 && r.events[0] > 50, `no drift scored: ${JSON.stringify(r.events)}`);
    assert(r.stat >= r.events[0], `the stat: ${r.stat}`);
  });

  await browserCheck("the ground: a 1-block step (head on and at an angle) and a slab ramp are climbed, a 2-block wall is not; off a ledge it flies and lands; the wheels follow the ground", async () => {
    const r = await run(page, (g, B) => {
      const out = {};
      const { x0, y, z0 } = B;
      const SLAB = 1125;
      for (const ang of [0, 0.6]) {
        B.clear();
        B.box(x0 - 100, x0 + 100, z0 - 160, z0 - 20, y, y);
        const c = B.put(x0 + 0.5, y, z0 + 10, ang);
        out[`step a${ang}`] = B.drive(c, ["KeyW"], 4);
      }
      // A ramp of slabs and blocks: up half a block every 2 blocks, to 4 high.
      B.clear();
      for (let i = 0; i < 16; i++) {
        const h = (i + 1) * 0.5;
        const full = Math.floor(h);
        if (full > 0) B.box(x0 - 4, x0 + 4, z0 - 10 - 2 * i - 1, z0 - 10 - 2 * i, y, y + full - 1);
        if (h - full >= 0.5) B.box(x0 - 4, x0 + 4, z0 - 10 - 2 * i - 1, z0 - 10 - 2 * i, y + full, y + full, SLAB);
      }
      B.box(x0 - 4, x0 + 4, z0 - 100, z0 - 42, y, y + 7);
      {
        const c = B.put(x0 + 0.5, y, z0 + 15, 0);
        let wheelsDiff = 0;
        out.ramp = B.drive(c, ["KeyW"], 5, (c) => {
          // (on the ramp the front wheels sit higher than the back: the body pitches up)
          wheelsDiff = Math.max(wheelsDiff, c.pitch);
        }, 1 / 60);
        out.ramp.pitch = B.r(wheelsDiff);
      }
      // A 2-block wall: stopped (head on and at an angle).
      for (const ang of [0, 0.5]) {
        B.clear();
        B.box(x0 - 100, x0 + 100, z0 - 40, z0 - 30, y, y + 1);
        const c = B.put(x0 + 0.5, y, z0 + 10, ang);
        out[`wall a${ang}`] = B.drive(c, ["KeyW"], 5);
        out[`wall a${ang}`].back = B.drive(c, ["KeyS"], 2).moved;
      }
      // A ledge: a platform 6 high; off its end it flies, lands upright.
      B.clear();
      B.box(x0 - 6, x0 + 6, z0 - 60, z0 + 30, y, y + 5);
      {
        const c = B.put(x0 + 0.5, y + 6, z0 + 25, 0);
        let air = 0;
        out.ledge = B.drive(c, ["KeyW"], 6, (c) => {
          if (c.air) air += 1 / 60;
        }, 1 / 60);
        out.ledge.air = B.r(air);
        out.ledge.roll = B.r(Math.abs(c.roll));
      }
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    for (const k of ["step a0", "step a0.6"]) assert(r[k].y > 0.9 && r[k].y < 1.2 && r[k].moved > 25, `${k}: ${JSON.stringify(r[k])}`);
    assert(r.ramp.y > 7.5 && r.ramp.pitch > 0.12, `the ramp: ${JSON.stringify(r.ramp)}`);
    for (const k of ["wall a0", "wall a0.5"]) {
      assert(r[k].top < 0.6, `${k}: climbed: ${JSON.stringify(r[k])}`);
      assert(r[k].z > -31, `${k}: through the wall: ${JSON.stringify(r[k])}`);
      assert(r[k].back > 2, `${k}: couldn't back off: ${JSON.stringify(r[k])}`);
    }
    assert(r.ledge.air > 0.3 && Math.abs(r.ledge.y) < 0.2 && r.ledge.alive && r.ledge.roll < 0.1, `the ledge: ${JSON.stringify(r.ledge)}`);
  });

  await browserCheck("collisions: a wall at 100 km/h stops it dead and hurts it (more than a tap); into a parked car at 55: it is shoved and both are damaged; deep water stops it and floods the engine; destroyed: it burns", async () => {
    const r = await run(page, (g, B) => {
      const out = {};
      const { x0, y, z0 } = B;
      for (const kmh of [20, 100]) {
        B.clear();
        B.box(x0 - 100, x0 + 100, z0 - 40, z0 - 36, y, y + 3);
        const c = B.put(x0 + 0.5, y, z0 - 20, 0);
        c.sim.u = kmh / 3.6;
        c.sim.gear = kmh > 50 ? 3 : 1;
        let at = null;
        out[`wall ${kmh}`] = B.drive(c, ["KeyW"], 2.2, (c, i, t) => {
          if (t >= 1.2 && !at) at = c.pos.clone();
        }, 1 / 60);
        out[`wall ${kmh}`].after = B.r(at.distanceTo(c.pos)); // (moved in the last second: pinned against it)
        out[`wall ${kmh}`].hurt = 320 - out[`wall ${kmh}`].health;
      }
      // Car on car.
      B.clear();
      const parked = B.put(x0 + 0.5, y, z0 - 40, Math.PI / 2, "white");
      const p0 = parked.pos.clone();
      const c = B.put(x0 + 0.5, y, z0 + 10, 0, "red");
      c.sim.u = 55 / 3.6;
      c.sim.gear = 3;
      const hit = B.drive(c, [], 3.5, null, 1 / 60);
      for (let i = 0; i < 60; i++) g.vehicles.update(1 / 60);
      out.cars = { hit, other: { moved: B.r(parked.pos.distanceTo(p0)), hurt: Math.round(parked.maxHealth - parked.health) }, overlap: B.r(Math.hypot(c.pos.x - parked.pos.x, c.pos.z - parked.pos.z)) };
      // Water: a pool 3 deep across the field.
      B.clear();
      const { BLOCK } = window.__blocks;
      B.box(x0 - 100, x0 + 100, z0 - 70, z0 - 40, y - 3, y - 1, BLOCK.WATER);
      const w = B.put(x0 + 0.5, y, z0 + 10, 0, "green");
      let flooded = false;
      const water = B.drive(w, ["KeyW"], 6, (c) => {
        if (c.flooded) flooded = true;
      }, 1 / 30, true);
      out.water = { ...water, flooded, inside: water.z < -40 && water.z > -70 };
      g.vehicles.exit({ force: true });
      // Destroyed: a wreck that burns and goes.
      B.clear();
      const d = B.put(x0 + 0.5, y, z0 - 10, 0, "black");
      g.vehicles.destroy(d, "test");
      for (let i = 0; i < 30; i++) g.vehicles.update(1 / 30);
      out.wreck = { alive: d.alive, burnt: !!d.model.burnt, still: g.vehicles.vehicles.includes(d) };
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    console.log(`        (wall at 20: -${r["wall 20"].hurt}, at 100: -${r["wall 100"].hurt}; car on car: -${320 - r.cars.hit.health} / -${r.cars.other.hurt}, shoved ${r.cars.other.moved} m; water: ${r.water.kmh} km/h)`);
    assert(r["wall 100"].z > -35 && r["wall 100"].after < 2, `through the wall or not stopped: ${JSON.stringify(r["wall 100"])}`);
    assert(r["wall 100"].hurt > 60 && r["wall 100"].hurt > r["wall 20"].hurt * 3, `damage: ${r["wall 20"].hurt} / ${r["wall 100"].hurt}`);
    assert(r.cars.other.moved > 1, `the parked car wasn't shoved: ${JSON.stringify(r.cars)}`);
    assert(r.cars.other.hurt > 10 && 320 - r.cars.hit.health > 10, `the damage: ${JSON.stringify(r.cars)}`);
    assert(r.cars.overlap > 2, `the cars went into each other: ${JSON.stringify(r.cars)}`);
    assert(r.water.flooded && Math.abs(r.water.kmh) < 8 && r.water.inside, `the water: ${JSON.stringify(r.water)}`);
    assert(!r.wreck.alive && r.wreck.burnt, `the wreck: ${JSON.stringify(r.wreck)}`);
  });

  await browserCheck("the colours: 8 Creative items (one per colour) and summons; the pause menu's swatches pick the call-in's colour; parked cars come in mixed colours", async () => {
    const r = await run(page, async (g, B) => {
      B.clear();
      const { CAR_COLORS, CAR_COLOR_KEYS } = window.__carMod;
      const { itemInfo } = await import("./js/items.js");
      const items = [];
      for (let id = 904; id <= 911; id++) {
        const it = itemInfo(id);
        items.push({ id, name: it?.name, vehicle: it?.vehicle });
      }
      // Each colour's summon, its paint.
      const paints = {};
      let i = 0;
      for (const k of CAR_COLOR_KEYS) {
        const c = g.vehicles.summonOnGround(`corvette_${k}`, { x: B.x0 - 42 + i * 12 + 0.5, y: B.y - 0.5, z: B.z0 - 30 });
        i++;
        await new Promise((r) => setTimeout(r, 30));
        const m = c?.model.mats?.paint[0]?.material;
        paints[k] = c ? { color: c.color, hex: m ? m.color.getHex() : -1, want: new g.THREE.Color(CAR_COLORS[k].hex).getHex() } : null;
      }
      // The swatches.
      const row = document.getElementById("car-colours");
      const sw = row ? [...row.querySelectorAll("button")].map((b) => b.dataset.color) : [];
      row?.querySelector('button[data-color="green"]')?.click();
      const pick = g.vehicles.carColorPick;
      const { VehicleManager } = await import("./js/vehicles.js");
      const def = VehicleManager.summons.corvette;
      const picked = def.data(g.vehicles).color;
      row?.querySelector('button[data-color="any"]')?.click();
      const anyPick = g.vehicles.carColorPick;
      // Parked cars (the spawner's own placing).
      const seen = new Set();
      for (let k = 0; k < 14; k++) {
        const c = g.cars._park(B.x0 - 80 + k * 11, B.z0 - 100, 0, null);
        if (c) {
          seen.add(c.color);
          g.vehicles.remove(c);
        }
      }
      return { items, paints, sw, pick, picked, anyPick, parked: [...seen] };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(r.items.every((it, i) => /Corvette C8 Z06/.test(it.name || "") && /^corvette_/.test(it.vehicle || "")), `items: ${JSON.stringify(r.items)}`);
    for (const [k, p] of Object.entries(r.paints)) assert(p && p.color === k && p.hex === p.want, `${k}: ${JSON.stringify(p)}`);
    assert(r.sw.length === 9 && r.sw[0] === "any", `swatches: ${r.sw}`);
    assert(r.pick === "green" && r.picked === "green" && r.anyPick === null, `the pick: ${JSON.stringify(r)}`);
    assert(r.parked.length >= 3, `parked colours: ${r.parked}`);
    if (SHOTS) {
      // One shot of each colour (the car in the sun, from the front quarter).
      for (const k of Object.keys(r.paints)) {
        await run(page, (g, B, k) => {
          const c = g.vehicles.vehicles.find((v) => v.isCar && v.color === k);
          g.sky?.setHours?.(11);
          const p = g.player;
          p.flying = true;
          p.position.set(c.pos.x + 4.2, c.pos.y + 0.4, c.pos.z - 5.5);
          const dx = c.pos.x - p.position.x;
          const dz = c.pos.z - p.position.z;
          p.yaw = Math.atan2(-dx, -dz);
          p.pitch = -0.18;
          return true;
        }, k);
        await frames(page, 8);
        await shot(page, `colour-${k}`);
      }
    }
  });

  await browserCheck("the radio: in a car it plays (the \"♪ Artist – Title\" line shows); . next, , previous, / off and on; silent on foot (the keys do nothing there), carries on where it was; the volume slider", async () => {
    const r = await run(page, async (g, B) => {
      B.clear();
      const R = g.cars.radio;
      R.on = true;
      const c = B.put(B.x0 + 0.5, B.y, B.z0 - 10, 0, "silver");
      const out = {};
      out.onFoot = { level: R.level, playing: R.playing };
      g.vehicles.enter(c);
      for (let i = 0; i < 45; i++) g.vehicles.update(1 / 30);
      out.shown = document.getElementById("radio-now")?.classList.contains("show");
      // (Streaming: the first second can take a moment.)
      for (let k = 0; k < 40 && !(R.el?.currentTime > 0.3); k++) await new Promise((r) => setTimeout(r, 200));
      for (let i = 0; i < 5; i++) g.vehicles.update(1 / 30);
      const el = document.getElementById("radio-now");
      out.inCar = { started: R.started, text: R.nowText, label: el?.textContent, shown: out.shown, level: B.r(R.level), paused: R.el?.paused, t: B.r(R.el?.currentTime || 0), err: R.error, index: R.index };
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(r.onFoot.level === 0 && !r.onFoot.playing, `on foot: ${JSON.stringify(r.onFoot)}`);
    assert(r.inCar.started >= 1 && /^♪ .+ – .+/.test(r.inCar.text) && r.inCar.label === r.inCar.text && r.inCar.shown, `the line: ${JSON.stringify(r.inCar)}`);
    assert(r.inCar.level > 0.9 && r.inCar.paused === false && r.inCar.t > 0.3, `not playing: ${JSON.stringify(r.inCar)}`);
    await shot(page, "radio-now-playing");
    // The keys (real key presses: the radio listens on the window).
    const i0 = r.inCar.index;
    const key = async (code) => {
      await page.keyboard.press(code);
      await run(page, (g) => {
        for (let i = 0; i < 15; i++) g.vehicles.update(1 / 30);
        return true;
      });
      return v(page, (g) => ({ index: g.cars.radio.index, text: g.cars.radio.nowText, on: g.cars.radio.on, file: g.cars.radio.el?.dataset.file, paused: g.cars.radio.el?.paused }));
    };
    const N = await v(page, () => window.__carMod.RADIO_TRACKS.length);
    const labels = await v(page, () => window.__carMod.RADIO_TRACKS.map((t) => `♪ ${t.artist} – ${t.title}`));
    const a = await key("Period");
    assert(a.index === (i0 + 1) % N && a.text === labels[a.index], `Period: ${JSON.stringify(a)} from ${i0}`);
    const b = await key("Comma");
    assert(b.index === i0 && b.text === labels[i0], `Comma: ${JSON.stringify(b)}`);
    const c = await key("Slash");
    assert(c.on === false && c.text === "♪ Radio off", `Slash: ${JSON.stringify(c)}`);
    await run(page, (g) => {
      for (let i = 0; i < 40; i++) g.vehicles.update(1 / 30);
      return true;
    });
    assert(await v(page, (g) => g.cars.radio.el.paused && g.cars.radio.level === 0), "still playing when off");
    const d = await key("Slash");
    assert(d.on === true && d.text === labels[i0], `Slash again: ${JSON.stringify(d)}`);
    // Out of the car: it fades and stops; the keys do nothing on foot; back in: where it was.
    const out = await run(page, async (g, B) => {
      await new Promise((r) => setTimeout(r, 1200));
      const R = g.cars.radio;
      const c = g.vehicles.active;
      const t0 = R.el.currentTime;
      g.vehicles.exit({ force: true });
      for (let i = 0; i < 40; i++) g.vehicles.update(1 / 30);
      const off = { paused: R.el.paused, level: R.level, saved: B.r(R.times[R.track.file] || 0), t0: B.r(t0) };
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Period", key: "." }));
      const idx = R.index;
      g.vehicles.enter(c);
      for (let i = 0; i < 10; i++) g.vehicles.update(1 / 30);
      await new Promise((r) => setTimeout(r, 400));
      const back = { t: B.r(R.el.currentTime), paused: R.el.paused, idx: R.index };
      // The volume slider (Settings > Audio > Car radio).
      const sl = document.getElementById("vol-radio");
      const loud = R._volume();
      sl.value = "0";
      sl.dispatchEvent(new Event("input", { bubbles: true }));
      sl.dispatchEvent(new Event("change", { bubbles: true }));
      for (let i = 0; i < 3; i++) g.vehicles.update(1 / 30);
      const quiet = { vol: R._volume(), el: R.el.volume, setting: g.audio.volumes.radio };
      sl.value = "0.8";
      sl.dispatchEvent(new Event("input", { bubbles: true }));
      sl.dispatchEvent(new Event("change", { bubbles: true }));
      const store = JSON.parse(sessionStorage.getItem("ufo.radio") || "null");
      g.vehicles.exit({ force: true });
      return { off, idx, back, loud, quiet, label: document.querySelector('label[for="vol-radio"]')?.textContent || sl.parentElement.textContent, store };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(out)})`);
    assert(out.off.paused && out.off.level === 0 && out.off.saved > 0.5, `out of the car: ${JSON.stringify(out.off)}`);
    assert(out.idx === i0 && out.back.idx === i0, `a key on foot changed the track: ${JSON.stringify(out)}`);
    assert(!out.back.paused && out.back.t >= out.off.saved - 0.3, `back in: not where it was: ${JSON.stringify(out)}`);
    assert(out.loud > 0 && out.quiet.vol === 0 && out.quiet.el === 0 && out.quiet.setting === 0, `the volume: ${JSON.stringify(out)}`);
    assert(/Car radio/.test(out.label), `the slider: ${out.label}`);
    assert(out.store && out.store.i === i0 && out.store.t && Object.values(out.store.t).some((x) => x > 0.5), `the session's place: ${JSON.stringify(out.store)}`);
  });

  await browserCheck("the HUD and the cameras: the gauge (speed, gear, rev arc, nitro) in the car only; chase / far / cockpit / bumper; the chase camera's field of view widens with speed; nitro drains and refills", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      const c = B.put(B.x0 + 0.5, B.y, B.z0 + 30, 0, "red");
      const gauge = () => {
        const el = document.getElementById("car-gauge");
        return el ? { shown: getComputedStyle(el).display !== "none" && !el.classList.contains("hidden"), text: el.textContent.replace(/\s+/g, " ").trim() } : null;
      };
      g.vehicles.update(1 / 30);
      const before = gauge();
      g.vehicles.enter(c);
      const cam = g.camera;
      g.vehicles.update(1 / 30);
      c.updateCamera(cam, 1 / 30);
      const fov0 = cam.fov;
      const modes = [];
      for (let i = 0; i < 4; i++) modes.push(g.vehicles.cycleCamera?.() ?? c.cycleCamera());
      // (back to the chase camera)
      while (c.cameraModes[c.cameraMode ?? 0] !== "chase" && modes.length < 12) modes.push(c.cycleCamera());
      for (const k of ["KeyW", "ShiftLeft"]) g.player.keys.add(k);
      let nitroMin = 1;
      for (let i = 0; i < 90; i++) {
        g.vehicles.update(1 / 30);
        c.updateCamera(cam, 1 / 30);
        nitroMin = Math.min(nitroMin, c.sim.nitro);
      }
      g.player.keys.delete("ShiftLeft");
      const fov1 = cam.fov;
      const during = gauge();
      for (let i = 0; i < 60; i++) g.vehicles.update(1 / 30);
      g.player.keys.delete("KeyW");
      const nitroBack = c.sim.nitro;
      const hud = c.hud?.();
      g.vehicles.exit({ force: true });
      g.vehicles.update(1 / 30);
      const after = gauge();
      return { hits: c.hits, before, during, after, fov0: B.r(fov0), fov1: B.r(fov1), modes, nitroMin: B.r(nitroMin), nitroBack: B.r(nitroBack), kmh: c.kmh, hud };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(!r.before?.shown && r.during?.shown && !r.after?.shown, `the gauge: ${JSON.stringify([r.before, r.during, r.after])}`);
    assert(/\d+/.test(r.during.text) && /km\/h/i.test(r.during.text), `the gauge's text: ${r.during.text}`);
    assert(["chase", "far chase", "cockpit", "bumper"].every((m) => r.modes.includes(m)), `camera modes: ${r.modes}`);
    assert(r.fov1 > r.fov0 + 8, `field of view ${r.fov0} -> ${r.fov1}`);
    assert(r.nitroMin < 0.75 && r.nitroBack > r.nitroMin, `nitro ${r.nitroMin} -> ${r.nitroBack}`);
  });

  await browserCheck("the companion hooks: companionPoses() (lean, hood, ground, wave, windshield) round the car, passengerSeatLocal(); the passenger's seat follows the car; riderSeat() and cameraModes for the camera views", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      const c = B.put(B.x0 + 0.5, B.y, B.z0 - 10, 0.7, "white");
      g.vehicles.update(1 / 30);
      const poses = c.companionPoses();
      const names = poses.map((p) => p.name);
      const world = {};
      for (const n of names) {
        const w = c.poseWorld(n).pos;
        world[n] = { d: B.r(Math.hypot(w.x - c.pos.x, w.z - c.pos.z)), dy: B.r(w.y - c.pos.y) };
      }
      const seat = c.passengerSeatLocal();
      const sw = c.passengerSeatWorld(1);
      // (js/camera-views.js: riderSeat(seat) -> the hips' point and the car's yaw, the body sitting in it)
      const rs = [0, 1, 2].map((k) => c.riderSeat(k));
      const rider = rs.map((q) => q && { dx: B.r(q.x - c.pos.x), dy: B.r(q.y - c.pos.y), dz: B.r(q.z - c.pos.z), yaw: B.r(q.yaw - c.yaw) });
      return { names, poses, world, seat, seatD: B.r(sw.distanceTo(c.pos)), seats: c.seats, rider, modes: c.cameraModes, mode: c.cameraMode };
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    for (const n of ["lean", "hood", "ground", "wave", "windshield"]) assert(r.names.includes(n), `pose ${n}: ${r.names}`);
    for (const [n, w] of Object.entries(r.world)) assert(w.d < 5 && w.dy > -0.5 && w.dy < 2.5, `pose ${n} at ${JSON.stringify(w)}`);
    // (Nori's contract, js/companion.js: [x, y, z], a seated player's feet, on the right; two seats)
    assert(Array.isArray(r.seat) && r.seat.length === 3 && r.seat.every(Number.isFinite) && r.seat[0] > 0.2 && r.seat[1] < 0.5 && r.seatD < 1.5, `the seat: ${JSON.stringify(r.seat)} ${r.seatD}`);
    assert(r.seats >= 2, `seats: ${r.seats}`);
    const [d0, d1, d2] = r.rider;
    assert(d0 && d1 && !d2 && d0.dy > 0 && d0.dy < 0.7 && d1.dy > 0 && d1.dy < 0.7 && Math.hypot(d0.dx - d1.dx, d0.dz - d1.dz) > 0.5 && d0.yaw === 0, `riderSeat: ${JSON.stringify(r.rider)}`);
    assert(Array.isArray(r.modes) && r.modes.includes("chase") && r.modes.includes("cockpit") && Number.isInteger(r.mode), `the camera modes: ${JSON.stringify(r.modes)} ${r.mode}`);
    for (const p of r.poses) assert(Array.isArray(p.pos) && p.pos.length === 3 && Number.isFinite(p.yaw), `pose ${JSON.stringify(p)}`);
  });

  await browserCheck("save and load: the car comes back where it was, its colour, its health, its heading (a parked car never boarded isn't saved); seated: back in the seat", async () => {
    const r = await run(page, (g, B) => {
      B.clear();
      const c = B.put(B.x0 + 10.5, B.y, B.z0 - 20, 1.1, "orange");
      c.damage(77, "test");
      const p = g.cars._park(B.x0 - 20, B.z0 - 30, 0, null);
      g.vehicles.enter(c);
      g.vehicles.update(1 / 30);
      const data = JSON.parse(JSON.stringify(g.vehicles.serialize()));
      const was = { pos: c.pos.toArray().map(B.r), yaw: B.r(c.yaw), health: Math.round(c.health) };
      g.vehicles.exit({ force: true });
      for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
      g.vehicles.load(data);
      const back = g.vehicles.vehicles.filter((v) => v.isCar);
      const b = back[0];
      const out = { n: back.length, parkedSaved: data.list.filter((d) => d.type === "car").length, was, now: b && { color: b.color, pos: b.pos.toArray().map(B.r), yaw: B.r(b.yaw), health: Math.round(b.health), seated: g.vehicles.active === b } };
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(r.n === 1 && r.parkedSaved === 1, `cars back: ${r.n} (saved ${r.parkedSaved})`);
    assert(r.now.color === "orange" && r.now.health === r.was.health && Math.abs(r.now.yaw - r.was.yaw) < 0.01, `${JSON.stringify(r)}`);
    assert(Math.hypot(r.now.pos[0] - r.was.pos[0], r.now.pos[2] - r.was.pos[2]) < 0.2 && Math.abs(r.now.pos[1] - r.was.pos[1]) < 0.6, `where: ${JSON.stringify(r)}`);
    assert(r.now.seated, "not back in the seat");
  });

  // ---------- The missions ----------

  // A Missions world's mode (not Creative), the chain off, nothing running; the player can't die.
  const missionsOn = () =>
    run(page, (g, B) => {
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      if (g.progress.mission) g.progress.abandon();
      g.missions.update(0.5);
      B.clear();
      g.testFlags.noMissions = false;
      g.setMode("survival");
      g.player.damage = () => false;
      g.progress.setAuto?.(false);
      g.progress.auto = false;
      g.progress.next = null;
      g.player.flying = false;
      g.player.position.set(B.x0 + 0.5, B.y + 0.1, B.z0 + 0.5);
      return g.missions.enabled && g.progress.board && !g.progress.mission;
    });
  const begin = (id, variant = 0) => run(page, (g, B, o) => g.progress.begin(o.id, g.stats.world, { force: true, variant: o.variant }) || g.progress.mission?.id, { id, variant });
  // The director a few times (0.5 s each): the mission car is set out; the player gets in.
  const board = () =>
    run(page, async (g, B) => {
      for (let i = 0; i < 8 && !g.missions.state?.cars?.length; i++) g.missions.update(0.5);
      const car = g.missions.state?.cars?.[0];
      if (!car) return { car: null, note: g.missions.note?.(), target: g.missions.target?.label };
      const target = g.missions.target?.label;
      g.vehicles.enter(car);
      for (let i = 0; i < 3; i++) g.missions.update(0.5);
      return { car: true, color: car.color, target, after: g.missions.target?.label, d: B.r(car.pos.distanceTo(g.player.position)), note: g.missions.note?.() };
    });
  const result = () =>
    run(page, (g) => {
      g.progress.update(g.stats.world);
      return { mission: g.progress.mission?.id || null, result: g.progress.result };
    });
  // Drives the active car with keys (the director and the board ticking too).
  const DRIVE_M = `(g, B, keys, secs, probe) => {
    const c = g.vehicles.active;
    for (const k of keys) g.player.keys.add(k);
    const dt = 1 / 60;
    let n = 0;
    for (let i = 0; i < secs / dt; i++) {
      g.vehicles.update(dt);
      g.missions.update(dt);
      if (++n % 20 === 0) g.progress.update(g.stats.world);
      if (probe && probe(c, i * dt)) break;
    }
    for (const k of keys) g.player.keys.delete(k);
    return c;
  }`;

  await browserCheck("the car missions are on the board (a Cars tab, the chain), each with its car set out and marked", async () => {
    const r = await run(page, async (g) => {
      const C = await import("./js/mission-catalog.js");
      const ids = ["hold_my_drink", "drift_king", "delivery_rush", "getaway"];
      return { cat: C.CATEGORIES.some((c) => c.id === "cars"), board: ids.filter((id) => C.BOARD.some((e) => e.id === id && e.cat === "cars")), auto: ids.filter((id) => C.AUTO_ORDER.includes(id)) };
    });
    assert(r.cat && r.board.length === 4 && r.auto.length === 4, JSON.stringify(r));
  });

  await browserCheck("Hold my drink: a ramp is built ahead; floor it up the ramp, a big jump (1+ s, 15+ m): the mission is won; the ramp comes down afterwards", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("hold_my_drink", 0)) === "hold_my_drink", "started");
    const b = await board();
    assert(b.car && /Corvette/.test(b.target || ""), `the car: ${JSON.stringify(b)}`);
    const site = await run(page, (g, B) => {
      for (let i = 0; i < 4 && !g.missions.state.ramp; i++) g.missions.update(0.5);
      const rp = g.missions.state.ramp;
      if (!rp) return { note: g.missions.note?.() };
      // (Lined up 40 m back from the ramp's foot, facing it: the run-up it was built for.)
      const dir = rp.lip.clone().sub(rp.foot).setY(0).normalize();
      const c = g.vehicles.active;
      c.pos.copy(rp.foot).addScaledVector(dir, -40);
      c.pos.y = rp.foot.y;
      c.yaw = Math.atan2(-dir.x, -dir.z);
      c.sim.u = c.sim.v = c.sim.r = 0;
      c._place?.();
      return { blocks: rp.placed.length, target: g.missions.target?.label, lip: B.r(rp.lip.y - rp.foot.y), dir: dir.toArray().map(B.r) };
    });
    assert(site.blocks > 30 && /ramp/i.test(site.target || ""), `the ramp: ${JSON.stringify(site)}`);
    await shot(page, "mission-hold-my-drink");
    // (With screenshots: a stop high over the ramp for the picture, then on.)
    if (SHOTS) {
      await page.evaluate(
        ([src]) => {
          const g = window.__ufo;
          const B = window.__r23;
          const drive = new Function("g", "B", "keys", "secs", "probe", `return (${src})(g, B, keys, secs, probe);`);
          const foot = g.missions.state.ramp.foot.y;
          drive(g, B, ["KeyW", "ShiftLeft"], 9, (c) => (c.air && c.vy < 2 && c.pos.y - foot > 6) || g.progress.result);
          // (held still in the air while the picture is taken: the page runs slowly here)
          const c = g.vehicles.active;
          window.__heldAir = c.update;
          c.update = () => {};
        },
        [DRIVE_M]
      );
      await shot(page, "mission-hold-my-drink-airborne");
    }
    const jump = await page.evaluate(
      ([src]) => {
        const g = window.__ufo;
        const B = window.__r23;
        const drive = new Function("g", "B", "keys", "secs", "probe", `return (${src})(g, B, keys, secs, probe);`);
        let air = 0;
        if (window.__heldAir) {
          delete g.vehicles.active.update; // (on its way again)
          window.__heldAir = null;
        }
        drive(g, B, ["KeyW", "ShiftLeft"], 9, (c) => {
          if (c.air) air += 1 / 60;
          return g.progress.result;
        });
        drive(g, B, [], 3, () => g.progress.result);
        g.progress.update(g.stats.world);
        return { air: Math.round(air * 100) / 100, events: g.cars.events.filter((e) => e.type === "jump").slice(-2).map((e) => ({ t: Math.round(e.data.airtime * 100) / 100, d: Math.round(e.data.dist) })), result: g.progress.result, jumps: g.stats.world.carJumps, mission: g.progress.mission?.id, base: g.progress.base?.carJumps, obj: JSON.stringify(g.progress.objectives?.(g.stats.world)) };
      },
      [DRIVE_M]
    );
    if (args.verbose) console.log(`        (${JSON.stringify(jump)})`);
    console.log(`        (the jump: ${JSON.stringify(jump.events)})`);
    assert(jump.result?.ok && jump.result.id === "hold_my_drink", `not won: ${JSON.stringify(jump)}`);
    const gone = await run(page, (g) => {
      g.vehicles.exit({ force: true });
      g.missions.update(0.5);
      return g.missions.state?.ramp ?? null;
    });
    assert(!gone, "the ramp is still there");
  });

  await browserCheck("Drift King: drift points from real slides (circles on the handbrake and throttle) win it", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("drift_king", 2)) === "drift_king", "started");
    const b = await board();
    assert(b.car, `the car: ${JSON.stringify(b)}`);
    const r = await page.evaluate(
      ([src]) => {
        const g = window.__ufo;
        const B = window.__r23;
        const drive = new Function("g", "B", "keys", "secs", "probe", `return (${src})(g, B, keys, secs, probe);`);
        const c = g.vehicles.active;
        c.pos.set(B.x0 + 0.5, B.y, B.z0 - 60);
        c.yaw = 0;
        c._place?.();
        const pts0 = g.stats.world.driftPoints;
        // Donuts and figure eights: a flick on the handbrake, then throttle and lock, again and again.
        for (let k = 0; k < 40 && !g.progress.result; k++) {
          drive(g, B, ["KeyW"], 1.2, (c) => c.kmh > 65 || g.progress.result);
          drive(g, B, ["KeyW", k % 2 ? "KeyA" : "KeyD", "Space"], 0.35, () => g.progress.result);
          drive(g, B, ["KeyW", k % 2 ? "KeyA" : "KeyD"], 2.6, () => g.progress.result);
          drive(g, B, [], 0.7, () => g.progress.result);
          // (Back to the middle of the field now and then.)
          if (Math.hypot(c.pos.x - B.x0, c.pos.z - (B.z0 - 60)) > 60) {
            c.pos.set(B.x0 + 0.5, B.y, B.z0 - 60);
            c.sim.u = c.sim.v = c.sim.r = 0;
            c._place?.();
          }
        }
        g.progress.update(g.stats.world);
        return { pts: g.stats.world.driftPoints - pts0, result: g.progress.result, note: g.missions.note?.() };
      },
      [DRIVE_M]
    );
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    console.log(`        (${r.pts} drift points)`);
    assert(r.result?.ok && r.result.id === "drift_king", `not won: ${JSON.stringify(r)}`);
  });

  await browserCheck("Delivery Rush: checkpoints (a gate on the next one, the clock) counted as the car passes; all of them: won; the clock run out: \"The pizza got cold.\"", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("delivery_rush", 3)) === "delivery_rush", "started");
    const b = await board();
    assert(b.car, `the car: ${JSON.stringify(b)}`);
    const r = await run(page, (g, B) => {
      for (let i = 0; i < 3 && !g.missions.state.route; i++) g.missions.update(0.5);
      const st = g.missions.state;
      const c = g.vehicles.active;
      const out = { n: st.route?.length, gate: !!st.gate?.parent, left: B.r(st.left), target: g.missions.target?.label, passed: [] };
      // Through each one: a run across it (from 15 m short to 15 m past).
      for (let k = 0; k < out.n && !g.progress.result; k++) {
        const p = st.route[st.cp];
        const from = new g.THREE.Vector3(p.x - 15, p.y, p.z);
        c.pos.copy(from);
        st.lastPos = from.clone();
        g.missions.update(1 / 60);
        const left0 = st.left;
        c.pos.set(p.x + 15, p.y, p.z);
        g.missions.update(1 / 60);
        out.passed.push({ cp: st.cp, added: B.r(st.left - left0) });
        g.progress.update(g.stats.world);
      }
      out.result = g.progress.result;
      out.count = g.stats.world.deliveryCheckpoints;
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    assert(r.n === 5 && r.gate && r.left > 30 && /Checkpoint 1\//.test(r.target || ""), `the route: ${JSON.stringify(r)}`);
    assert(r.passed.every((p, i) => p.cp === i + 1), `the checkpoints: ${JSON.stringify(r.passed)}`);
    assert(r.result?.ok && r.result.id === "delivery_rush", `not won: ${JSON.stringify(r)}`);
    // Out of time.
    await missionsOn();
    assert((await begin("delivery_rush", 0)) === "delivery_rush", "started again");
    assert((await board()).car, "the car again");
    const f = await run(page, (g) => {
      for (let i = 0; i < 3 && !g.missions.state.route; i++) g.missions.update(0.5);
      g.missions.state.left = 0.01;
      g.missions.update(1 / 30);
      return g.progress.result;
    });
    assert(f && !f.ok && /pizza got cold/.test(f.reason), `the clock: ${JSON.stringify(f)}`);
  });

  await browserCheck("Getaway: a far airport (or field) marked, a gunship hunts the car; reaching it wins; the car destroyed: lost", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("getaway", 0)) === "getaway", "started");
    const b = await board();
    assert(b.car, `the car: ${JSON.stringify(b)}`);
    const r = await run(page, (g, B) => {
      const st = g.missions.state;
      for (let i = 0; i < 16 && !st.ships?.length; i++) g.missions.update(0.5);
      const c = g.vehicles.active;
      const ship = st.ships?.[0];
      const out = { dest: st.dest && B.r(Math.hypot(st.dest.x - c.pos.x, st.dest.z - c.pos.z)), name: st.destName, target: g.missions.target?.label, ship: ship ? { type: ship.type, chase: ship.chaseSpeed, d: B.r(ship.pos.distanceTo(c.pos)), mission: ship.mission } : null, health: c.maxHealth };
      // There (a teleport: the drive is the player's).
      c.pos.set(st.dest.x, c.pos.y, st.dest.z);
      g.missions.update(0.5);
      g.progress.update(g.stats.world);
      out.result = g.progress.result;
      g.missions.update(0.5);
      out.shipsAfter = g.vehicles.vehicles.filter((v) => v === ship).length;
      c.pos.set(B.x0 + 0.5, B.y, B.z0 - 10);
      c._place?.();
      return out;
    });
    if (args.verbose) console.log(`        (${JSON.stringify(r)})`);
    console.log(`        (to ${r.name} ${r.dest} m off; the gunship ${r.ship?.d} m off)`);
    assert(r.dest > 600 && /Getaway/.test(r.target || ""), `the destination: ${JSON.stringify(r)}`);
    assert(r.ship && r.ship.mission && r.ship.chase >= 50, `the gunship: ${JSON.stringify(r.ship)}`);
    assert(r.health === 700, `the getaway car's armour: ${r.health}`);
    assert(r.result?.ok && r.result.id === "getaway", `not won: ${JSON.stringify(r)}`);
    assert(r.shipsAfter === 0, "the gunship stayed after the mission");
    // Lost: the car destroyed.
    await missionsOn();
    assert((await begin("getaway", 0)) === "getaway", "started again");
    assert((await board()).car, "the car again");
    const f = await run(page, (g) => {
      g.missions.update(0.5);
      const c = g.vehicles.active;
      g.vehicles.destroy(c, "test");
      for (let i = 0; i < 4; i++) g.missions.update(1 / 30);
      g.progress.update(g.stats.world);
      return g.progress.result;
    });
    assert(f && !f.ok && /modern art/.test(f.reason), `the wreck: ${JSON.stringify(f)}`);
    await run(page, (g) => {
      g.setMode("creative");
      return true;
    });
  });

  if (SHOTS) {
    await check("screenshots: driving (the gauge), a drift with smoke, the cockpit", async () => {
      await run(page, (g, B) => {
        B.clear();
        g.setMode("creative");
        g.sky?.setHours?.(10);
        const c = B.put(B.x0 + 0.5, B.y, B.z0 + 30, 0, "red");
        g.vehicles.enter(c);
        c.sim.u = 140 / 3.6;
        c.sim.gear = 4;
        return true;
      });
      await page.keyboard.down("KeyW");
      await page.waitForTimeout(1200);
      await shot(page, "driving-hud");
      await page.keyboard.up("KeyW");
      await run(page, (g, B) => {
        const c = g.vehicles.active;
        c.pos.set(B.x0 + 0.5, B.y, B.z0 - 20);
        c.yaw = 0;
        c.sim.u = 80 / 3.6;
        c.sim.v = c.sim.r = 0;
        c.sim.gear = 3;
        for (const k of ["KeyW", "KeyA", "Space"]) g.player.keys.add(k);
        for (let i = 0; i < 20; i++) g.vehicles.update(1 / 60);
        g.player.keys.delete("Space");
        for (let i = 0; i < 90; i++) g.vehicles.update(1 / 60);
        return true;
      });
      await shot(page, "drift-smoke");
      await run(page, (g) => {
        for (const k of ["KeyW", "KeyA"]) g.player.keys.delete(k);
        return true;
      });
      await run(page, (g) => {
        const c = g.vehicles.active;
        while (c.cameraModes[c.cameraMode ?? 0] !== "cockpit") c.cycleCamera();
        return true;
      });
      await page.waitForTimeout(500);
      await shot(page, "cockpit");
      await run(page, (g) => {
        const c = g.vehicles.active;
        while (c.cameraModes[c.cameraMode ?? 0] !== "chase") c.cycleCamera();
        g.vehicles.exit({ force: true });
        return true;
      });
    });
  }

  await page.close();
  if (!args.offline) await onlineChecks();

  // ---------- Online: the guest sees the car and rides along ----------

  async function onlineChecks() {
    const express = (await import("express")).default;
    const { ExpressPeerServer } = await import("peer");
    const PEER_PORT = PORT + 50;
    const app = express();
    const peerHttp = app.listen(PEER_PORT, "127.0.0.1");
    app.use("/ufo", ExpressPeerServer(peerHttp, { path: "/" }));
    const NET_Q = `peerServer=127.0.0.1:${PEER_PORT}/ufo&noStun=1&graphics=low`;
    try {
      const host = await newPage("host", { width: 640, height: 360 });
      await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=4242&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
      await host.waitForFunction(() => window.__ufo?.graphicsReady, null, { timeout: 120000 });
      await host.click("#menu-mp-btn");
      await host.fill("#mp-nick", "Alice");
      await host.click("#mp-host-btn");
      const code = await until(host, (g) => g.net.code, 30000);
      await host.click("#mp-lobby-play");
      await host.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
      const guest = await newPage("guest", { width: 640, height: 360 });
      await guest.goto(`http://127.0.0.1:${PORT}/index.html?join=${code}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
      await guest.waitForSelector("#mp-join-boot:not(.hidden)", { timeout: 30000 });
      await guest.fill("#mp-boot-nick", "Bob");
      await guest.click("#mp-boot-join");
      await guest.waitForFunction(() => window.__ufo?.graphicsReady && window.__ufo.mp.stateLoaded, null, { timeout: 120000 });
      await play(guest);
      await v(host, (g) => {
        g.testFlags.noMissions = true;
        g.missions.enabled = false;
        g.progress.enabled = false;
        g.ufos.config.activity = 0;
        g.mobs.spawning = false;
        g.cars.parkedOn = false;
        g.mp.rules.setMode("creative");
        return true;
      });
      await until(guest, (g) => g.player.creative, 10000);

      await browserCheck("online: the guest sees the host's car (its colour, where it is, the wheels turning, the brake lights) and rides in it as the passenger (the radio plays for the passenger too)", async () => {
        const nid = await v(host, (g) => {
          const s = g.spawn;
          const x = Math.floor(s.x) + 14;
          const z = Math.floor(s.z) + 14;
          const y = Math.max(g.world.surfaceY(x, z), 64) + 1;
          const l = [];
          for (let i = -8; i <= 8; i++) for (let k = -60; k <= 8; k++) {
            l.push(x + i, y - 1, z + k, 1);
            for (let j = 0; j < 8; j++) l.push(x + i, y + j, z + k, 0);
          }
          g.world.setBlocks(l);
          const c = g.vehicles.create("car", { pos: [x + 0.5, y, z + 0.5], yaw: 0, color: "blue" });
          c.keep = true;
          window.__car = c;
          return true;
        });
        assert(nid, "no car");
        const id = await until(host, () => window.__car?.net?.nid, 10000);
        assert(id, "the car never got a shared id");
        const seen = await until(guest, (g, n) => {
          const c = g.mp.vehicles.byNid(n);
          return c && g.vehicles.vehicles.includes(c) && c.isCar && c.color === "blue" && { color: c.color, model: c.model.color, puppet: c.puppet, pos: c.pos.toArray().map((x) => Math.round(x)) };
        }, 20000, id);
        assert(seen && seen.model === "blue" && seen.puppet, `the guest's car: ${JSON.stringify(seen)}`);
        // The host in, then the guest: the passenger.
        const hostIn = await v(host, () => {
          const g = window.__ufo;
          const c = window.__car;
          g.player.position.set(c.pos.x + 3, c.pos.y, c.pos.z);
          return g.vehicles.enter(c) !== false && g.vehicles.active === c;
        });
        assert(hostIn, "the host didn't get in");
        await until(host, (g, n) => g.mp.seats.pilotOf(n) === g.net.pid, 10000, id);
        const f = await v(guest, (g, n) => {
          const c = g.mp.vehicles.byNid(n);
          g.player.flying = true;
          g.player.position.set(c.pos.x + 3.5, c.pos.y, c.pos.z);
          g.player.velocity.set(0, 0, 0);
          const near = g.vehicles.nearestEnterable();
          if (near !== c) return `not near: ${near?.type}`;
          const pre = { creativeOnly: g.vehicles.creativeOnly, why: g.vehicles.canBoard?.(c) ?? null, row: g.mp.seats.rowOf(c), taken: g.mp.seats.takenByOther(c), creative: g.player.creative };
          const msgs = [];
          const om = g.vehicles.onMessage;
          g.vehicles.onMessage = (m) => (msgs.push(m), om?.(m));
          const ok = g.vehicles.toggle();
          g.vehicles.onMessage = om;
          // (A seat in a car someone drives is asked of the host: "Climbing in...", then the seat.)
          return ok === true || msgs.some((m) => /Climbing in/.test(m)) ? true : JSON.stringify({ ok, pre, msgs });
        }, id);
        assert(f === true, `the guest's F: ${f}`);
        const seat = await until(guest, (g, n) => g.vehicles.active === g.mp.vehicles.byNid(n) && g.vehicles.seat === 1, 15000, id);
        assert(seat, `the guest isn't the passenger: ${JSON.stringify(await v(guest, (g) => ({ seat: g.vehicles.seat, active: g.vehicles.active?.type })))}`);
        // The host drives off (real keys on its page) for 3 s.
        await v(host, (g) => {
          g.player.keys.add("KeyW");
          return true;
        });
        const spin0 = await v(guest, (g, n) => g.mp.vehicles.byNid(n).sim.wheelSpinF, id);
        await new Promise((res) => setTimeout(res, 2500));
        await until(guest, (g, n) => g.mp.vehicles.byNid(n).kmh > 25, 8000, id); // (the pages run slowly here: up to speed first)
        const ride = await v(guest, (g, n) => {
          const c = g.mp.vehicles.byNid(n);
          const seatW = c.passengerSeatWorld(1);
          return { kmh: c.kmh, spin: c.sim.wheelSpinF, gear: c.sim.gear, me: Math.round(g.player.position.distanceTo(seatW) * 100) / 100, pos: c.pos.toArray().map((x) => Math.round(x)), radio: g.cars.radio.inVehicle, hud: !!document.getElementById("car-gauge") };
        }, id);
        await shot(guest, "online-passenger");
        const hostCar = await v(host, () => ({ pos: window.__car.pos.toArray().map((x) => Math.round(x)), kmh: window.__car.kmh }));
        await v(host, (g) => {
          g.player.keys.delete("KeyW");
          g.player.keys.add("KeyS");
          return true;
        });
        const brake = await until(guest, (g, n) => g.mp.vehicles.byNid(n).sim.braking > 0, 5000, id);
        await v(host, (g) => {
          g.player.keys.delete("KeyS");
          return true;
        });
        if (args.verbose) console.log(`        (${JSON.stringify({ ride, hostCar, spin0 })})`);
        assert(ride.kmh > 20 && Math.abs(ride.spin - spin0) > 5, `the guest's car isn't moving or its wheels aren't turning: ${JSON.stringify({ ride, spin0, hostCar })}`);
        assert(Math.hypot(ride.pos[0] - hostCar.pos[0], ride.pos[2] - hostCar.pos[2]) < 12, `where: ${JSON.stringify({ ride, hostCar })}`);
        assert(ride.me < 1.5, `the passenger isn't in the seat: ${ride.me}`);
        assert(ride.radio, "the radio doesn't count the passenger as in a vehicle");
        assert(brake, "no brake lights on the guest's side");
        // Out (F): on foot by the car.
        await v(guest, (g) => g.vehicles.toggle());
        assert(await until(guest, (g) => !g.vehicles.active, 10000), "the guest is still aboard");
        await v(host, (g) => g.vehicles.exit({ force: true }));
      });
      for (const p of [host, guest]) p.closing = true;
    } finally {
      peerHttp.close();
    }
  }

  console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);
  await browser.close();
  server.close();
  if (errors.length) console.log(`console errors:\n  ${errors.slice(0, 10).join("\n  ")}`);
  process.exit(results.every((r) => r[1]) ? 0 : 1);
}
