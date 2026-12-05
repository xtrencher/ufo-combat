// Round 23.A tests: tanks, weapons, air traffic.
// The player: mobs attack you inside a tank; in the V gunner sight the
// shells don't land where the reticle is; the SUPER shell sometimes flies
// very high; the tank shells should be about twice as fast; weapons (the
// bazooka) come too slowly; other planes should spawn too.
// In Node (fast):
//   - the shell speeds doubled per round (AP at the gun's speed, HE 0.8 of
//     it, SUPER the slowest), the fire control's arc solutions (the low arc;
//     a target out of reach: the farthest point, never a 45-degree lob);
//   - the crates: the bazooka (and at higher tiers the air strike) from far
//     more crates, sooner; crates come more often;
//   - the airports: every type parked about as often, AC-130s at more
//     airports, the hangars still only the small ones;
//   - the patrols fly every fighter type.
// In the browser (the real game, a stone pad high up):
//   - the gunner sight: a "human" lays the reticle on a target 40-800
//     blocks out (MBT and Tiger, AP / HE / SUPER) and fires: the shell
//     lands on the reticle; the HUD's predicted impact agrees;
//   - SUPER, many shots at random elevations (the ground, far terrain, the
//     open sky): no shell climbs high (the old bug: 73 blocks up, 700 long);
//   - the shells' muzzle speeds in the game (about 2x; the AI's tanks keep
//     their old ones); the range readout says "----" at the sky;
//   - mobs leave a player in a tank alone (in its hull, all around it, for
//     seconds) but attack them on foot and in a jet;
//   - air traffic: an arrival flies the glide slope, touches down and goes
//     around; a departure takes off from a runway's end; crossings; the
//     caps hold over ten minutes; far ones not drawn; off in other
//     dimensions; wingmen join a player flying a fighter, fly in formation
//     and peel off when they get out;
//   - the enemy squads: a pair, A-10s, P-51s, an AC-130 that circles its
//     foe at its height and fires its side guns; a hostile squad flies off
//     after its time;
//   - screenshots (SHOTS=dir, default the scratchpad dir below).
// With --online (or by default; --solo skips): the guest sees the host's
// air traffic (type, place, motion), the squads' aircraft with their type,
// and an aircraft gone on the host goes on the guest.
//
//   node r23-vehicles-tests.mjs [--only=substring] [--node] [--solo] [--verbose]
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
const SHOTS = process.env.SHOTS ?? "/tmp/claude-0/s/912246472955/scratchpad/r23-vehicles";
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

let registered = false;
async function imp(rel) {
  if (!registered) {
    registered = true;
    const { register } = await import("node:module");
    register(
      "data:text/javascript," +
        encodeURIComponent(`export async function resolve(s, c, n) { if (s === "three") return n(${JSON.stringify(pathToFileURL(path.join(__dirname, "node_modules/three/build/three.module.js")).href)}, c); return n(s, c); }`),
      import.meta.url
    );
  }
  return import(pathToFileURL(path.join(ROOT, rel)).href);
}

// The speeds before Round 23 (blocks/s).
const OLD = { mbt: 300, tiger: 240, super: 150 };

await check("the shells about 2x faster per round (AP the gun's speed, HE 0.8, SUPER slowest); the fire control never lobs at 45 degrees", async () => {
  const M = await imp("js/vehicle-tank.js");
  const { TANK_TYPES, ammoStats, ballisticPitch, reachPitch, SHELL_G } = M;
  for (const k of ["mbt", "tiger"]) {
    const S = TANK_TYPES[k];
    const [ap, he, sp] = ["ap", "he", "super"].map((id) => ammoStats(S, id));
    assert(Math.abs(ap.speed / OLD[k] - 2) < 0.05, `${k} AP ${ap.speed} (was ${OLD[k]})`);
    assert(Math.abs(he.speed - ap.speed * 0.8) < 1, `${k} HE ${he.speed}`);
    assert(Math.abs(sp.speed / OLD.super - 2) < 0.05 && sp.speed < he.speed, `${k} SUPER ${sp.speed} (was ${OLD.super})`);
  }
  // The low arc: a flat shot at 500 is a shallow angle; out of reach: the farthest point's (45 deg on the flat, less uphill).
  const v = ammoStats(TANK_TYPES.mbt, "super").speed;
  const a = ballisticPitch(500, 0, v, SHELL_G);
  assert(a > 0 && a < 0.08, `500 out: ${a}`);
  assert(ballisticPitch(1e5, 0, v, SHELL_G) == null, "out of reach: no solution");
  const r = reachPitch(1e5, 0, v, SHELL_G);
  assert(Math.abs(r - Math.PI / 4) < 0.02, `reach on the flat ${r}`);
  const up = reachPitch(1e5, 1e4, v, SHELL_G);
  assert(up > Math.PI / 4, `reach uphill ${up}`);
});

await check("the crates: the bazooka from far more crates (tier 1+), the air strike at tier 2+, crates more often", async () => {
  const P = await imp("js/progression.js");
  const { ITEM } = await imp("js/items.js");
  const C = await imp("js/crates.js").catch(() => null);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rate = (tier, id, owned = [], n = 3000) => {
    let k = 0;
    for (let i = 0; i < n; i++) if (P.rollLoot("crate", null, tier, owned, rnd).some(([x]) => x === id)) k++;
    return k / n;
  };
  const now = { b1: rate(1, ITEM.BAZOOKA), b2: rate(2, ITEM.BAZOOKA), a2: rate(2, ITEM.AIRSTRIKE, [ITEM.BAZOOKA]), b0: rate(0, ITEM.BAZOOKA) };
  const saved = [...P.CRATE_STRONG_CHANCE];
  P.CRATE_STRONG_CHANCE.fill(0);
  const old = { b1: rate(1, ITEM.BAZOOKA), b2: rate(2, ITEM.BAZOOKA), a2: rate(2, ITEM.AIRSTRIKE, [ITEM.BAZOOKA]) };
  saved.forEach((x, i) => (P.CRATE_STRONG_CHANCE[i] = x));
  console.log(`        bazooka per crate: tier 1 ${(old.b1 * 100).toFixed(0)}% -> ${(now.b1 * 100).toFixed(0)}%, tier 2 ${(old.b2 * 100).toFixed(0)}% -> ${(now.b2 * 100).toFixed(0)}%; air strike (tier 2) ${(old.a2 * 100).toFixed(0)}% -> ${(now.a2 * 100).toFixed(0)}%`);
  assert(now.b0 === 0, `no bazooka at tier 0: ${now.b0}`);
  assert(now.b1 >= 0.35 && now.b1 >= old.b1 * 2, `tier 1 bazooka ${now.b1} (was ${old.b1})`);
  assert(now.b2 >= 0.4 && now.b2 >= old.b2 * 1.8, `tier 2 bazooka ${now.b2} (was ${old.b2})`);
  assert(now.a2 >= 0.35 && now.a2 > old.a2 * 1.5, `tier 2 air strike ${now.a2} (was ${old.a2})`);
  // (Once owned: not again from the strong roll.)
  assert(rate(1, ITEM.BAZOOKA, [ITEM.BAZOOKA]) < 0.2, "the bazooka again and again");
  if (C) {
    assert(C.FIRST_DELAY[1] <= 60 && C.INTERVAL[0] <= 75 && C.INTERVAL[1] <= 125, `crates: first ${C.FIRST_DELAY}, every ${C.INTERVAL}`);
  }
});

await check("the airports: every type parked about as often, AC-130s at more airports, the hangars only the small ones", async () => {
  const { AirportManager } = await imp("js/airports.js");
  const { TerrainGenerator } = await imp("js/terrain.js");
  const seen = {};
  let sites = 0;
  let big = 0;
  let bigAc = 0;
  let ac = 0;
  let hasAc = 0;
  const bad = [];
  for (const seed of [42, 12345, 777, 842645, 2020]) {
    const S = new TerrainGenerator(seed, { sites: true, vanilla: true, bigAirports: true }).sites;
    for (const s of S.within(0, 0, 9000)) {
      const world = { getChunk: () => ({}), getBlock: (x, y) => (y <= s.y ? 1 : 0) };
      const made = [];
      const vehicles = {
        vehicles: made,
        create: (type, d) => {
          const j = { type, jetType: d.jetType, pos: { x: d.pos[0], y: d.pos[1], z: d.pos[2] }, yaw: d.yaw, alive: true };
          made.push(j);
          return j;
        },
        remove: () => {},
      };
      const am = new AirportManager({ sites: S, vehicles, world, player: { position: { x: s.x, y: s.y, z: s.z } }, mobs: null });
      const jets = [];
      am._fill(s, jets);
      sites++;
      if (s.big) big++;
      if (am.hasAC130(s)) hasAc++;
      for (const j of jets) seen[j.jetType] = (seen[j.jetType] || 0) + 1;
      if (jets.some((j) => j.jetType === "ac130")) {
        ac++;
        if (s.big) bigAc++;
      }
      for (const j of jets.filter((x) => /#g\d+$/.test(x.parkKey || ""))) if (!["f22", "f16", "f35", "p51"].includes(j.jetType)) bad.push(`${s.id}: a ${j.jetType} in a hangar`);
      if (!jets.some((j) => j.jetType === "f16" || j.jetType === "f22")) bad.push(`${s.id}: no Raptor or Falcon`);
    }
  }
  const fighters = ["f22", "f16", "f35", "f14", "a10", "su57", "p51"];
  const total = fighters.reduce((n, t) => n + (seen[t] || 0), 0);
  console.log(`        ${sites} airports (${big} big): ${Object.entries(seen).map(([k, n]) => `${k} ${n}`).join(", ")}; AC-130s parked at ${ac} (${bigAc} big), ${hasAc} keep one`);
  assert(!bad.length, bad.slice(0, 4).join("; "));
  // (Before Round 23: the F-14, the A-10 and the Su-57 together about 5% of them.)
  for (const t of fighters) assert((seen[t] || 0) / total >= 0.04, `${t}: ${seen[t] || 0} of ${total}`);
  const wide = (seen.f14 || 0) + (seen.a10 || 0) + (seen.su57 || 0);
  assert(wide / total >= 0.12, `the F-14s, A-10s and Su-57s: ${wide} of ${total}`);
  assert(hasAc / sites >= 0.3, `airports keeping an AC-130: ${hasAc} of ${sites}`);
  assert(ac > 0 && ac >= bigAc, "AC-130s parked");
});

await check("the patrols fly every fighter type (and the slow ones on their own numbers)", async () => {
  const E = await imp("js/enemy-jets.js");
  const types = E.PATROL_MIX.map(([t]) => t);
  for (const t of ["f22", "su57", "f16", "f14", "f35", "a10", "p51"]) assert(types.includes(t), `${t} in the mix`);
  const S = await imp("js/enemy-squads.js");
  assert(S.SQUAD.max >= 3 && S.SQUAD.life >= 60 && S.AC_ORBIT.radius > 200, "the squads' numbers");
});

// ---------- In the browser ----------

if (!args.node) await browserChecks();

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const PORT = 12600 + Math.floor(Math.random() * 20);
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
      if (m.type() === "error") errors.push(`[${label}] ${m.text()}`);
      if (args.verbose) console.log(`    [${label}] ${m.text()}`);
    });
    p.on("pageerror", (e) => errors.push(`[${label}] ${String(e)}`));
    p.on("dialog", (d) => d.accept());
    return p;
  }
  const framesOn = (p, n = 2) =>
    p.evaluate(
      (k) =>
        new Promise((r) => {
          let i = 0;
          const f = () => (++i >= k ? r() : requestAnimationFrame(f));
          requestAnimationFrame(f);
        }),
      n
    );
  const vOn = (p, fn, arg) => p.evaluate(([src, a]) => new Function("g", "arg", `return (${src})(g, arg);`)(window.__ufo, a), [fn.toString(), arg]);
  async function untilOn(p, fn, arg, ms = 30000) {
    const t0 = Date.now();
    let r;
    while (Date.now() - t0 < ms) {
      r = await vOn(p, fn, arg).catch(() => null);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 120));
    }
    return r;
  }
  async function playOn(p) {
    const t0 = Date.now();
    while (Date.now() - t0 < 300000) {
      const st = await vOn(p, (g) => g.gameState);
      if (st === "playing") return;
      if (st === "dead") {
        await vOn(p, (g) => g.respawn());
        continue;
      }
      for (const id of ["mp-lobby", "mp-screen"]) await p.evaluate((i) => document.getElementById(i)?.classList.add("hidden"), id);
      const click = (sel) => p.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {});
      if (st === "start") await click("#play-btn");
      else if (await p.isVisible("#resume-btn").catch(() => false)) await click("#resume-btn");
      else {
        await p.mouse.click(300, 200);
        await framesOn(p, 5);
        if ((await vOn(p, (g) => g.gameState)) === "paused" && !(await p.isVisible("#resume-btn"))) await p.evaluate(() => document.getElementById("pause-menu").classList.remove("hidden"));
      }
      await framesOn(p, 3);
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

  const page = await newPage("solo");
  const frames = (n) => framesOn(page, n);
  const v = (fn, arg) => vOn(page, fn, arg);
  const shot = async (name) => {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  };

  // In-page helpers (window.__r23).
  const HELPERS = `(() => {
    const g = window.__ufo;
    const T = g.THREE;
    const H = {};
    H.Y = 118; // (high: over the hills, under the top of the world)
    H.quiet = () => {
      g.testFlags.noMissions = true;
      if (g.player.dead) g.respawn();
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      g.ufos.clear();
      g.mobs.clear();
      g.settingsPanel?.set?.("ufos.activity", 0);
      g.ufos.prankRate = 0;
      g.enemyJets.config.count = 0;
      for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
      g.vehicles.shells?.clear?.();
      g.airTraffic.clear();
      g.airTraffic.timer = 1e9;
      g.airTraffic.events.length = 0;
      g.squads.timer = 1e9;
      g.player.keys.clear();
      g.vehicles.input.buttons.fill(false);
      g.vehicles.input.pressed.clear();
    };
    H.gen = (xa, xb, za, zb) => {
      for (let cx = xa >> 4; cx <= xb >> 4; cx++) for (let cz = za >> 4; cz <= zb >> 4; cz++) g.world._generate(cx, cz);
    };
    H.box = (xa, xb, za, zb, ya, yb, id = 1) => {
      const l = [];
      for (let x = xa; x <= xb; x++) for (let z = za; z <= zb; z++) for (let y = ya; y <= yb; y++) l.push(x, y, z, id);
      g.world.setBlocks(l);
    };
    // A stone pad at H.Y around the player (the open sky over it).
    H.pad = () => {
      const p = g.player;
      const x0 = Math.floor(p.position.x);
      const z0 = Math.floor(p.position.z);
      H.gen(x0 - 24, x0 + 24, z0 - 24, z0 + 24);
      H.box(x0 - 18, x0 + 18, z0 - 18, z0 + 18, H.Y - 1, H.Y - 1, 1);
      H.box(x0 - 18, x0 + 18, z0 - 18, z0 + 18, H.Y, 127, 0);
      p.flying = true;
      p.position.set(x0 + 0.5, H.Y + 3, z0 + 0.5);
      return { x0, z0 };
    };
    H.tank = (kind, at, ammo = "ap") => {
      const t = g.TankMod.summonTank(g.vehicles, kind, new T.Vector3(at.x0 + 0.5, H.Y, at.z0 + 0.5), 0);
      t.pos.y = H.Y;
      t.settle?.(true);
      g.vehicles.enter(t);
      if (ammo !== t.ammo) t.selectAmmo(ammo);
      t.reloadT = 0;
      t.superT = 0;
      return t;
    };
    H.step = (dt = 1 / 30) => {
      g.vehicles.update(dt);
      g.vehicles.updateCamera(g.camera, dt);
      g.camera.updateMatrixWorld(true);
    };
    window.__r23 = H;
    return true;
  })()`;

  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=2020&type=missions&graphics=low&auto=0`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await playOn(page);
  await page.evaluate(HELPERS);
  await v(async (g) => {
    g.TankMod = await import("./js/vehicle-tank.js");
    g.TanksMod = await import("./js/tanks.js");
    window.__r23.quiet();
    return true;
  });

  // ----- The gunner sight -----

  // A "human" in the sight: the mouse moves the reticle (the screen's centre)
  // onto the target, held there until the gun is laid; then the shot.
  const SIGHT_SHOT = async (g, a) => {
    const H = window.__r23;
    const T = g.THREE;
    H.quiet();
    g.player.setMode("creative");
    const at = H.pad();
    const { x0, z0 } = at;
    const Y = H.Y;
    const out = [];
    for (const kind of a.kinds) {
      for (const ammo of a.ammos) {
        for (const D of a.dists) {
          const tx = x0 + Math.round(D * 0.15);
          const tz = z0 - D;
          H.gen(tx - 12, tx + 12, tz - 2, tz + 2);
          H.box(tx - 10, tx + 10, tz, tz, Y - 5, 127, 1);
          const t = H.tank(kind, at, ammo);
          t.cameraMode = 1;
          const inp = g.vehicles.input;
          const target = new T.Vector3(tx + 0.5, Y + 3.5 + (a.up || 0), tz + 1);
          const cam = g.camera;
          const dir = new T.Vector3();
          let settled = 0;
          let n = 0;
          let ret = null;
          let pred = null;
          while (n++ < 30 * 25) {
            H.step();
            cam.getWorldDirection(dir);
            const want = target.clone().sub(cam.position).normalize();
            const yawErr = Math.atan2(-want.x, -want.z) - Math.atan2(-dir.x, -dir.z);
            const pitErr = Math.asin(want.y) - Math.asin(dir.y);
            const sens = 0.0022 * (g.vehicles.mouseSensitivity ?? 0.6) * (t.sight > 0.5 ? t.spec.zoom / 70 : 1);
            inp.dx = (-yawErr / sens) * 0.3;
            inp.dy = (-pitErr / sens) * 0.3;
            const err = Math.hypot(yawErr, pitErr);
            settled = err < 0.0015 && t.aimError < 0.002 ? settled + 1 : 0;
            if (settled > 20 && t.gunReady) {
              const k = (tz + 1 - cam.position.z) / dir.z;
              ret = cam.position.clone().addScaledVector(dir, k);
              pred = t.impactPoint(new T.Vector3(), 6);
              inp.pressed.add("mouse0");
              H.step();
              break;
            }
          }
          inp.dx = inp.dy = 0;
          const shells = g.vehicles.shells;
          const s = shells.shells[shells.shells.length - 1];
          const v0 = s ? s.vel.length() : 0;
          const last = shells.hits[shells.hits.length - 1];
          let top = -1e9;
          let k = 0;
          while (s && shells.shells.includes(s) && k++ < 600) {
            H.step();
            top = Math.max(top, s.pos.y);
          }
          const hit = shells.hits[shells.hits.length - 1] !== last ? shells.hits[shells.hits.length - 1] : null;
          const r2 = (x) => Math.round(x * 100) / 100;
          out.push({
            kind,
            ammo,
            D,
            ok: !!ret && !!hit,
            fired: !!s,
            n,
            aimErr: +t.aimError.toFixed(4),
            rangeHit: t.rangeHit,
            range: Math.round(t.range),
            ret: ret && [r2(ret.x - target.x), r2(ret.y - target.y)],
            hit: hit && [r2(hit.at.x - ret.x), r2(hit.at.y - ret.y), r2(hit.at.z - ret.z)],
            pred: pred && hit && r2(pred.distanceTo(hit.at)),
            top: Math.round(top - Y),
            v0: Math.round(v0),
            fov: Math.round(cam.fov),
          });
          g.vehicles.exit({ force: true });
          g.vehicles.remove(t);
          shells.clear();
          // (The wall goes: the next target is on the same bearing, farther.)
          H.box(tx - 14, tx + 14, tz - 14, tz + 14, Y - 14, 127, 0);
        }
      }
    }
    return out;
  };

  await browserCheck("the gunner sight (V): a shell lands where the reticle is, 40 to 800 blocks out, every round, both tanks; the HUD's predicted impact agrees", async () => {
    const r = await v(SIGHT_SHOT, { kinds: ["mbt", "tiger"], ammos: ["ap", "he", "super"], dists: [40, 150, 400, 800] });
    const bad = [];
    for (const o of r) {
      if (args.verbose) console.log("       ", JSON.stringify(o));
      if (!o.ok) {
        bad.push(`${o.kind} ${o.ammo} @${o.D}: no ${o.fired ? "hit" : "shot"} (${JSON.stringify(o)})`);
        continue;
      }
      const miss = Math.hypot(o.hit[0], o.hit[1]);
      const tol = 0.6 + o.D * 0.0015;
      if (miss > tol) bad.push(`${o.kind} ${o.ammo} @${o.D}: ${miss.toFixed(2)} off the reticle (${o.hit})`);
      if (o.pred > tol + 0.5) bad.push(`${o.kind} ${o.ammo} @${o.D}: the predicted impact ${o.pred} off`);
      if (o.fov > 40) bad.push(`${o.kind}: not in the sight (fov ${o.fov})`);
    }
    const worst = Math.max(...r.filter((o) => o.ok).map((o) => Math.hypot(o.hit[0], o.hit[1])));
    console.log(`        ${r.length} shots, worst ${worst.toFixed(2)} blocks off the reticle; apex at 800: ${r.filter((o) => o.D === 800).map((o) => `${o.kind}/${o.ammo} ${o.top}`).join(", ")}`);
    assert(!bad.length, bad.slice(0, 5).join("; "));
  });

  await browserCheck("the sight's screenshot, the range readout (a number on a target, ---- at the sky)", async () => {
    const r = await v((g) => {
      const H = window.__r23;
      const T = g.THREE;
      H.quiet();
      const at = H.pad();
      const tz = at.z0 - 300;
      H.gen(at.x0 - 12, at.x0 + 12, tz - 2, tz + 2);
      H.box(at.x0 - 8, at.x0 + 8, tz, tz, H.Y - 5, 127, 1);
      H.box(at.x0 - 2, at.x0 + 2, tz + 1, tz + 1, H.Y + 2, H.Y + 6, 89);
      const t = H.tank("mbt", at, "ap");
      t.cameraMode = 1;
      t.lookYaw = 0;
      t.lookPitch = Math.atan2(4, 300);
      for (let i = 0; i < 90; i++) H.step();
      const onWall = { rangeHit: t.rangeHit, range: Math.round(t.range), txt: document.getElementById("tank-overlay")?.textContent || t.overlayText?.(true) || "" };
      window.__t = t;
      return onWall;
    });
    await frames(6);
    await shot("sight-300");
    const sky = await v((g) => {
      const H = window.__r23;
      const t = window.__t;
      t.lookPitch = 0.45;
      for (let i = 0; i < 60; i++) H.step();
      const txt = [...document.querySelectorAll("div")].map((d) => d.textContent).find((s) => /RANGE/.test(s) && s.length < 80) || "";
      return { rangeHit: t.rangeHit, txt };
    });
    await frames(4);
    await shot("sight-sky");
    const wallTxt = await v(() => [...document.querySelectorAll("div")].map((d) => d.textContent).find((s) => /RANGE/.test(s) && s.length < 80) || "");
    assert(r.rangeHit && Math.abs(r.range - 300) < 15, `on the wall: ${JSON.stringify(r)}`);
    assert(sky.rangeHit === false && /RANGE ----/.test(sky.txt), `at the sky: ${JSON.stringify(sky)}`);
    void wallTxt;
  });

  await browserCheck("SUPER: 40 shots (targets 60-1150 blocks out at random bearings and heights, the open sky): none climbs high; each lands on the aim", async () => {
    const r = await v((g) => {
      const H = window.__r23;
      const T = g.THREE;
      H.quiet();
      g.player.setMode("creative");
      const at = H.pad();
      const t = H.tank("mbt", at, "super");
      t.cameraMode = 1;
      const inp = g.vehicles.input;
      const shells = g.vehicles.shells;
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const out = [];
      for (let i = 0; i < 40; i++) {
        const sky = i % 5 === 4;
        const a = (rnd() - 0.5) * 2.4;
        const D = 60 + rnd() * 1090;
        let aimAt = null;
        const cam = t._viewOrigin(new T.Vector3());
        if (!sky) {
          // A block tower out there (its chunks made), aimed at somewhere on its face.
          const tx = Math.floor(at.x0 - Math.sin(a) * D);
          const tz = Math.floor(at.z0 - Math.cos(a) * D);
          H.gen(tx - 4, tx + 4, tz - 4, tz + 4);
          H.box(tx - 3, tx + 3, tz - 3, tz + 3, H.Y - 6, H.Y + 8, 1);
          aimAt = new T.Vector3(tx + 0.5, H.Y - 4 + rnd() * 11, tz + 0.5);
          // (the near face's middle)
          const d = aimAt.clone().sub(cam).setY(0).normalize();
          aimAt.addScaledVector(d, -3.6);
          t.lookYaw = Math.atan2(-(aimAt.x - cam.x), -(aimAt.z - cam.z));
          t.lookPitch = Math.atan2(aimAt.y - cam.y, Math.hypot(aimAt.x - cam.x, aimAt.z - cam.z));
        } else {
          t.lookYaw = a;
          t.lookPitch = 0.03 + rnd() * 0.24; // (within the gun's elevation: above it the gun stops at its stop, as any gun)
        }
        let n = 0;
        while (n++ < 300) {
          H.step();
          if (n > 10 && t.aimError < 0.002) break;
        }
        t.reloadT = 0;
        t.superT = 0;
        const aim = t.aimPoint.clone();
        const rangeHit = t.rangeHit;
        const muzzle = t.muzzleWorld(new T.Vector3());
        inp.pressed.add("mouse0");
        H.step();
        const s = shells.shells[shells.shells.length - 1];
        if (!s) {
          out.push({ i, fired: false });
          continue;
        }
        let top = -1e9;
        let k = 0;
        const last = shells.hits[shells.hits.length - 1];
        // (How near its path passes the reticle's point: the segment of each step.)
        let pass = 1e9;
        const prev = s.pos.clone();
        const seg = new T.Vector3();
        const rel = new T.Vector3();
        while (shells.shells.includes(s) && k++ < 30 * 14) {
          H.step();
          top = Math.max(top, s.pos.y);
          seg.copy(s.pos).sub(prev);
          const L2 = Math.max(1e-9, seg.lengthSq());
          const u = Math.max(0, Math.min(1, rel.copy(aim).sub(prev).dot(seg) / L2));
          pass = Math.min(pass, prev.clone().addScaledVector(seg, u).distanceTo(aim));
          prev.copy(s.pos);
        }
        const hit = shells.hits[shells.hits.length - 1] !== last ? shells.hits[shells.hits.length - 1].at : null;
        out.push({ i, sky, fired: true, D: Math.round(D), pitch: +t.lookPitch.toFixed(3), rangeHit, range: Math.round(t.range), apex: Math.round(top - muzzle.y), pass: +pass.toFixed(2), err: hit && rangeHit ? +hit.distanceTo(aim).toFixed(2) : null, far: hit ? Math.round(Math.hypot(hit.x - muzzle.x, hit.z - muzzle.z)) : null });
        shells.clear();
      }
      g.vehicles.exit({ force: true });
      g.vehicles.remove(t);
      return out;
    });
    if (args.verbose) for (const o of r) console.log("       ", JSON.stringify(o));
    const fired = r.filter((o) => o.fired);
    assert(fired.length >= 38, `fired ${fired.length} of 40`);
    const tgt = fired.filter((o) => !o.sky);
    const sky = fired.filter((o) => o.sky);
    const apex = Math.max(...tgt.map((o) => o.apex));
    const errs = tgt.map((o) => o.err ?? 999).sort((a, b) => a - b);
    const med = errs[Math.floor(errs.length / 2)];
    const within = tgt.filter((o) => o.err != null && o.err < 1.5 + o.D * 0.002).length;
    // (The sky: nothing under the reticle; its point is the battle sight's,
    // 500 blocks along the line of sight, and the shell goes through it: as
    // high as the player aims, no higher than the arc through it.)
    const skyBad = sky.filter((o) => o.rangeHit || o.pass > 2);
    console.log(`        ${tgt.length} at targets: the highest ${apex} blocks over the muzzle (the old bug: 73, 700 long), median ${med} off the aim, ${within}/${tgt.length} on it; ${sky.length} at the sky: through the reticle's point within ${Math.max(...sky.map((o) => o.pass))}`);
    // (A target 1150 out takes the SUPER round about 40 up; nothing more.)
    assert(apex <= 45, `a SUPER shell climbed ${apex} blocks`);
    assert(tgt.every((o) => o.rangeHit), `the rangefinder missed: ${tgt.filter((o) => !o.rangeHit).map((o) => o.D)}`);
    assert(within >= tgt.length - 1 && med < 0.8, `on the aim: ${errs.join(",")}`);
    assert(!skyBad.length, `at the sky: ${JSON.stringify(skyBad)}`);
  });

  await browserCheck("the shells' muzzle speeds in the game: about 2x (MBT 600, Tiger 480, SUPER 300); the AI's tanks keep their old ones", async () => {
    const r = await v((g) => {
      const H = window.__r23;
      H.quiet();
      g.player.setMode("creative");
      const at = H.pad();
      const out = {};
      for (const kind of ["mbt", "tiger"]) {
        for (const ammo of ["ap", "he", "super"]) {
          const t = H.tank(kind, at, ammo);
          t.lookPitch = 0.05;
          for (let i = 0; i < 40; i++) H.step();
          t.reloadT = 0;
          t.superT = 0;
          g.vehicles.input.pressed.add("mouse0");
          H.step();
          const s = g.vehicles.shells.shells.slice(-1)[0];
          out[`${kind}/${ammo}`] = s ? Math.round(s.vel.length()) : 0;
          g.vehicles.exit({ force: true });
          g.vehicles.remove(t);
          g.vehicles.shells.clear();
        }
      }
      for (const kind of ["mbt", "tiger"]) {
        const e = g.vehicles.create("enemytank", { kind, pos: [at.x0 + 10, H.Y, at.z0 + 10], yaw: 0 });
        out[`enemy ${kind}`] = e?.shellSpeed;
        if (e) g.vehicles.remove(e);
      }
      return out;
    });
    console.log(`        ${JSON.stringify(r)}`);
    const near = (a, b) => Math.abs(a - b) <= b * 0.04;
    assert(near(r["mbt/ap"], 600) && near(r["tiger/ap"], 480), `AP ${r["mbt/ap"]}/${r["tiger/ap"]}`);
    assert(near(r["mbt/he"], 480) && near(r["tiger/he"], 384), `HE ${r["mbt/he"]}/${r["tiger/he"]}`);
    assert(near(r["mbt/super"], 300) && near(r["tiger/super"], 300), `SUPER ${r["mbt/super"]}/${r["tiger/super"]}`);
    assert(r["enemy mbt"] === 300 && r["enemy tiger"] === 240, `the AI's: ${r["enemy mbt"]}/${r["enemy tiger"]}`);
  });

  // ----- Mobs and a player in a tank -----

  await browserCheck("mobs leave a player in a tank alone (around it for 12 s), but attack them on foot and in a jet", async () => {
    const r = await v((g) => {
      const H = window.__r23;
      const T = g.THREE;
      H.quiet();
      const p = g.player;
      p.setMode("survival");
      const at = H.pad();
      p.flying = false;
      const hits = [];
      const dmg = p.damage;
      p.damage = function (amount, cause, o) {
        hits.push(cause);
        return dmg.call(this, amount, cause, o);
      };
      p.health = p.maxHealth ?? 20;
      const ring = (kind, n) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const m = g.mobs.spawn(kind, at.x0 + 0.5 + Math.cos(a) * 5, H.Y, at.z0 + 0.5 + Math.sin(a) * 5);
          if (m) out.push(m);
        }
        return out;
      };
      const run = (s) => {
        for (let t = 0; t < s; t += 1 / 30) {
          g.mobs.update(1 / 30);
          g.vehicles.update(1 / 30);
          if (p.health < 8) p.health = p.maxHealth ?? 20;
          if (g.vehicles.active) g.vehicles.active.health = Math.max(g.vehicles.active.health, g.vehicles.active.maxHealth * 0.5);
        }
      };
      const out = {};
      // In the tank.
      const t = H.tank("mbt", at, "ap");
      const hp0 = t.health;
      const mobs = [...ring("zombie", 3), ...ring("alien", 2), ...ring("spider", 1)];
      for (const m of mobs) m.aggro = true;
      run(12);
      out.tank = { hits: hits.length, hull: Math.round(hp0 - t.health), mobs: mobs.filter((m) => !m.dead).length, near: mobs.filter((m) => !m.dead && m.pos.distanceTo(t.pos) < 8).length, sheltered: !g.mobs._canTarget(mobs[0]) };
      // Out of it, beside it.
      g.vehicles.exit({ force: true });
      g.vehicles.remove(t);
      p.position.set(at.x0 + 0.5, H.Y, at.z0 + 0.5);
      hits.length = 0;
      run(10);
      out.foot = { hits: hits.length, canTarget: g.mobs._canTarget(mobs[0]) };
      // In a jet on the pad (an open cockpit to the mobs: not a tank).
      const j = g.vehicles.create("jet", { jetType: "f16", pos: [at.x0 + 0.5, H.Y + 1.35, at.z0 + 0.5], yaw: 0 });
      g.vehicles.enter(j);
      hits.length = 0;
      const jhp = j.health;
      run(10);
      out.jet = { hits: hits.length, hull: Math.round(jhp - j.health), canTarget: g.mobs._canTarget(mobs[0]) };
      g.vehicles.exit({ force: true });
      g.vehicles.remove(j);
      p.damage = dmg;
      g.mobs.clear();
      p.setMode("creative");
      return out;
    });
    console.log(`        ${JSON.stringify(r)}`);
    assert(r.tank.sheltered && r.tank.hits === 0 && r.tank.hull === 0, `in the tank: ${JSON.stringify(r.tank)}`);
    assert(r.tank.mobs >= 4, `the mobs stayed: ${JSON.stringify(r.tank)}`);
    assert(r.foot.canTarget && r.foot.hits > 0, `on foot: ${JSON.stringify(r.foot)}`);
    // (A jet's cockpit is open to them: they still go for its pilot.)
    assert(r.jet.canTarget, `in a jet: ${JSON.stringify(r.jet)}`);
  });

  // ----- Air traffic -----

  // Near the nearest airport (beside its runway).
  const AIRPORT = async (g) => {
    const H = window.__r23;
    H.quiet();
    const p = g.player;
    p.setMode("creative");
    const site = g.sites.nearest(p.position.x, p.position.z, 20000);
    const e = g.sites.runwayEnds(site)[0];
    p.flying = true;
    p.position.set(e.x + e.dx * e.length * 0.5 - e.dz * 260, e.y + 30, e.z + e.dz * e.length * 0.5 + e.dx * 260);
    return { site: site.id, e: { x: e.x, z: e.z, dx: e.dx, dz: e.dz, len: e.length, y: e.y } };
  };

  await browserCheck("air traffic: an arrival flies the glide slope, touches down on the runway and goes around; a departure takes off from a runway's end; crossings", async () => {
    const r = await vA(async (g, A) => {
      const AT = g.airTraffic;
      const at = await A(g);
      const e = at.e;
      const p = g.player;
      const arr = AT.spawnPattern(p, "p51", "approach");
      const cr = AT.spawnCruise(p, "ac130");
      const dt = 1 / 30;
      let onSlope = 0;
      let samples = 0;
      let touch = null;
      let maxDev = 0;
      const P = arr?.plan;
      for (let t = 0; t < 120 && arr && AT.planes.includes(arr); t += dt) {
        AT.update(dt, true);
        const along = (arr.pos.x - P.tx) * P.dx + (arr.pos.z - P.tz) * P.dz;
        const across = Math.abs((arr.pos.x - P.tx) * -P.dz + (arr.pos.z - P.tz) * P.dx);
        if (arr.phase === "approach") {
          if (along < -400) {
            samples++;
            const want = P.y + arr.gearH - along * Math.tan((4 * Math.PI) / 180);
            if (Math.abs(arr.pos.y - want) < 12) onSlope++;
          }
          if (along > -800) maxDev = Math.max(maxDev, across);
        }
        // (from the runway's threshold, P.len its usable length past the touchdown point)
        if (!touch && arr.phase === "roll") touch = { along: Math.round(along), across: Math.round(across), y: +(arr.pos.y - P.y).toFixed(2), len: Math.round(P.len) };
        if (arr.phase === "depart") break;
      }
      const ev = AT.events.map((x) => x.what);
      const arrOut = { phase: arr?.phase, slope: samples ? onSlope / samples : 0, maxDev: Math.round(maxDev), touch, ev };
      // A departure from a free runway end (the arrival gone).
      AT.clear();
      AT.events.length = 0;
      const dep = AT.spawnPattern(p, "a10", "takeoff");
      let lift = null;
      for (let t = 0; t < 60 && dep; t += dt) {
        AT.update(dt, true);
        if (!lift && !dep.onGround) lift = { t: +t.toFixed(1), along: Math.round((dep.pos.x - dep.plan.tx) * dep.plan.dx + (dep.pos.z - dep.plan.tz) * dep.plan.dz), len: Math.round(dep.plan.len) };
      }
      const depOut = { ok: !!dep, lift, y: dep ? Math.round(dep.pos.y - e.y) : null, phase: dep?.phase };
      // The crossing.
      AT.clear();
      const c = AT.spawnCruise(p, "f16");
      const d0 = Math.hypot(c.pos.x - p.position.x, c.pos.z - p.position.z);
      for (let t = 0; t < 10; t += dt) AT.update(dt, true);
      const crOut = { d0: Math.round(d0), agl: Math.round(c.pos.y - g.world.heightAt(Math.floor(c.pos.x), Math.floor(c.pos.z))), speed: Math.round(c.speed), type: c.type, model: !!c.root.parent };
      return { arr: arrOut, dep: depOut, cr: crOut, cruiseFirst: cr?.type };
    });
    console.log(`        ${JSON.stringify(r)}`);
    assert(r.arr.slope > 0.8, `on the glide slope ${r.arr.slope}`);
    assert(r.arr.maxDev < 15, `off the centre line on short final: ${r.arr.maxDev}`);
    assert(r.arr.touch && r.arr.touch.across <= 2 && r.arr.touch.y < 3 && r.arr.touch.along > -5 && r.arr.touch.along < 120, `the touchdown ${JSON.stringify(r.arr.touch)}`);
    assert(r.arr.ev.includes("touchdown") && r.arr.ev.includes("liftoff") && r.arr.phase === "depart", `the touch-and-go: ${JSON.stringify(r.arr)}`);
    assert(r.dep.ok && r.dep.lift && r.dep.lift.along < r.dep.lift.len && r.dep.y > 60, `the takeoff: ${JSON.stringify(r.dep)}`);
    assert(r.cr.d0 > 1400 && r.cr.agl >= 60 && r.cr.model, `the crossing: ${JSON.stringify(r.cr)}`);
  });

  // (The constructor's string form for the page: a helper passed in.)
  async function vA(fn) {
    return page.evaluate(([src, helper]) => new Function("g", "A", `return (${src})(g, (${helper}));`)(window.__ufo), [fn.toString(), AIRPORT.toString()]);
  }

  await browserCheck("air traffic over ten minutes: the caps hold (ambient 5, wingmen 4), far ones not drawn, models pooled; off (and cleared) away from the overworld", async () => {
    const r = await vA(async (g, A) => {
      const AT = g.airTraffic;
      await A(g);
      AT.timer = 0;
      const dt = 0.1;
      let maxAmb = 0;
      let maxAll = 0;
      let spawned = 0;
      const seenIds = new Set();
      let farDrawn = 0;
      const cam = g.camera.position;
      const types = new Set();
      for (let t = 0; t < 600; t += dt) {
        AT.update(dt, true);
        maxAmb = Math.max(maxAmb, AT.count("cruise") + AT.count("pattern"));
        maxAll = Math.max(maxAll, AT.planes.length);
        for (const p of AT.planes) {
          if (!seenIds.has(p.id)) {
            seenIds.add(p.id);
            spawned++;
            types.add(p.type);
          }
          if (p.root.visible && p.pos.distanceTo(cam) > (g.vehicles.viewRange || 400) + 520) farDrawn++;
        }
      }
      let pooled = 0;
      for (const l of AT._pool.values()) pooled = Math.max(pooled, l.length);
      const n = AT.planes.length;
      AT.update(0.1, false);
      return { maxAmb, maxAll, spawned, farDrawn, pooled, types: [...types], before: n, after: AT.planes.length };
    });
    console.log(`        ${JSON.stringify(r)}`);
    assert(r.spawned >= 15, `only ${r.spawned} aircraft in ten minutes`);
    assert(r.maxAmb <= 5, `ambient ${r.maxAmb}`);
    assert(r.types.length >= 5, `types ${r.types}`);
    assert(r.farDrawn === 0, `far ones drawn: ${r.farDrawn}`);
    assert(r.pooled <= 2, `pool ${r.pooled}`);
    assert(r.after === 0, `off: ${r.after} left`);
  });

  await browserCheck("wingmen: two join a player flying a fighter, fly in formation off their wings, peel off when they get out", async () => {
    const r = await vA(async (g, A) => {
      const AT = g.airTraffic;
      await A(g);
      const p = g.player;
      const j = g.vehicles.create("jet", { jetType: "f35", pos: [p.position.x, 260, p.position.z], yaw: 0, airborne: true, speed: 120, throttle: 0.75 });
      g.vehicles.enter(j);
      const dt = 1 / 30;
      let joined = null;
      let formT = 0;
      const offs = [];
      for (let t = 0; t < 70; t += dt) {
        g.vehicles.update(dt);
        AT.update(dt, true);
        const w = AT.planes.filter((q) => q.role === "wing");
        if (!joined && w.length) joined = +t.toFixed(1);
        if (w.length === 2 && w.every((q) => q.phase === "form")) {
          formT += dt;
          if (formT > 5) {
            const inv = j.q.clone().invert();
            for (const q of w) {
              const loc = q.pos.clone().sub(j.pos).applyQuaternion(inv);
              offs.push([Math.round(loc.x), Math.round(loc.y), Math.round(loc.z)]);
            }
            break;
          }
        }
      }
      const types = AT.planes.filter((q) => q.role === "wing").map((q) => q.type);
      window.__wingJet = j;
      return { joined, formT: +formT.toFixed(1), offs, types };
    });
    await frames(3);
    await v((g) => {
      // The camera behind the formation for the picture.
      g.vehicles.updateCamera(g.camera, 1 / 30);
      return true;
    });
    await frames(4);
    await shot("wingmen");
    const r2 = await v((g) => {
      const AT = g.airTraffic;
      g.vehicles.exit({ force: true });
      for (let t = 0; t < 2; t += 1 / 30) AT.update(1 / 30, true);
      const ph = AT.planes.filter((q) => q.role === "wing").map((q) => q.phase);
      g.vehicles.remove(window.__wingJet);
      AT.clear();
      return ph;
    });
    console.log(`        joined at ${r.joined} s, in formation: ${JSON.stringify(r.offs)} (${r.types}); after getting out: ${r2}`);
    assert(r.joined != null && r.joined >= 9 && r.joined < 20, `joined ${r.joined}`);
    assert(r.offs.length === 2 && r.offs.every(([x, y, z]) => Math.abs(Math.abs(x) - 24) < 6 && Math.abs(y) < 6 && z > 8 && z < 30) && r.offs[0][0] * r.offs[1][0] < 0, `formation ${JSON.stringify(r.offs)}`);
    assert(r.types.every((t) => t === "f35"), `wingmen types ${r.types}`);
    assert(r2.length === 2 && r2.every((x) => x === "depart"), `after getting out: ${r2}`);
  });

  await browserCheck("a crossing and an arrival, close up (screenshots)", async () => {
    await vA(async (g, A) => {
      const AT = g.airTraffic;
      const at = await A(g);
      const p = g.player;
      // An A-10 on its final approach, a little ahead of the player's view.
      const pl = AT.add({ type: "a10", paint: "gray", role: "cruise", pos: new g.THREE.Vector3(p.position.x, p.position.y + 4, p.position.z - 45), yaw: 0.8, speed: 1 });
      pl.target = new g.THREE.Vector3(pl.pos.x - 6000, pl.pos.y, pl.pos.z - 6000);
      pl.gear = 1;
      pl.K = { ...pl.K, cruise: 1 };
      g.player.yaw = 0;
      g.player.pitch = 0;
      return at;
    });
    await frames(8);
    await shot("traffic-a10");
    await v((g) => {
      g.airTraffic.clear();
      return true;
    });
  });

  // ----- Enemy squads -----

  await browserCheck("the enemy squads: a pair, two A-10s, P-51s, an AC-130 circling its foe at its height firing its side guns; a hostile squad flies off after its time", async () => {
    const r = await vA(async (g, A) => {
      await A(g);
      const p = g.player;
      p.setMode("survival");
      p.flying = false;
      const ground = g.world.heightAt(Math.floor(p.position.x), Math.floor(p.position.z));
      p.position.y = ground + 1;
      const dmg = p.damage;
      let hurt = 0;
      p.damage = (a, c) => {
        if (c === "enemyshell") hurt++;
        return false;
      };
      g.enemyJets.allowed = () => true;
      g.enemyJets.config.count = 1;
      const sq = g.squads;
      const sent = {};
      for (const kind of ["pair", "a10", "p51", "ac130"]) {
        const jets = sq.send(kind, p) || [];
        sent[kind] = jets.map((j) => `${j.jetType}${j.hijacked ? "!" : ""}`);
      }
      const ac = g.enemyJets.jets.find((x) => x.squad === "ac130");
      const shells = g.vehicles.shells;
      const dt = 1 / 30;
      let rMin = 1e9;
      let rMax = 0;
      let hMin = 1e9;
      let hMax = -1e9;
      let near = 0;
      let landed = 0;
      const h0 = shells.hits.length;
      for (let t = 0; t < 100; t += dt) {
        g.vehicles.update(dt);
        g.enemyJets.update(dt);
        sq.update(dt);
        if (ac && t > 45) {
          const d = Math.hypot(ac.pos.x - p.position.x, ac.pos.z - p.position.z);
          rMin = Math.min(rMin, d);
          rMax = Math.max(rMax, d);
          hMin = Math.min(hMin, ac.pos.y - p.position.y);
          hMax = Math.max(hMax, ac.pos.y - p.position.y);
        }
      }
      for (const h of shells.hits.slice(h0)) {
        landed++;
        if (Math.hypot(h.at.x - p.position.x, h.at.z - p.position.z) < 25) near++;
      }
      const out = { sent, ac: ac && { alive: ac.alive, shots: ac.acShots || 0, r: [Math.round(rMin), Math.round(rMax)], h: [Math.round(hMin), Math.round(hMax)] }, landed, near, hurt };
      // Their time up: off they fly (no longer hostile).
      for (const j of g.enemyJets.jets) if (j.squad) j.squadT = 1e4;
      sq.update(dt);
      out.left = g.enemyJets.jets.filter((j) => j.squad).map((j) => `${j.jetType}${j.alive ? "" : " (down)"}`);
      out.leaving = g.enemyJets.jets.filter((j) => j.squad && j.squad !== "pair").map((j) => j.leaving && !j.hijacked);
      out.p51Missiles = g.enemyJets.jets.filter((j) => j.jetType === "p51").map((j) => j.spec.missiles);
      // The patrol mix.
      const mix = {};
      for (let i = 0; i < 60; i++) {
        const j = g.enemyJets.spawn({});
        if (j) {
          mix[j.jetType] = (mix[j.jetType] || 0) + 1;
          g.vehicles.remove(j);
        }
      }
      out.mix = mix;
      for (const j of [...g.enemyJets.jets]) g.vehicles.remove(j);
      p.damage = dmg;
      p.setMode("creative");
      g.enemyJets.config.count = 0;
      return out;
    });
    console.log(`        ${JSON.stringify(r)}`);
    assert(r.sent.pair.length === 2 && r.sent.pair.every((s) => !s.endsWith("!")) && new Set(r.sent.pair).size === 1, `the pair ${r.sent.pair}`);
    assert(r.sent.a10.length === 2 && r.sent.a10.every((s) => s === "a10!"), `the A-10s ${r.sent.a10}`);
    assert(r.sent.p51.length >= 2 && r.sent.p51.every((s) => s === "p51!"), `the P-51s ${r.sent.p51}`);
    assert(r.sent.ac130.length === 1 && r.sent.ac130[0] === "ac130!", `the gunship ${r.sent.ac130}`);
    assert(r.ac && r.ac.alive && r.ac.r[0] > 330 && r.ac.r[1] < 560, `its orbit ${JSON.stringify(r.ac)}`);
    assert(r.ac.h[0] > 120 && r.ac.h[1] < 230, `its height ${JSON.stringify(r.ac)}`);
    assert(r.ac.shots >= 30 && r.hurt >= 5, `its guns: ${r.ac.shots} shots, ${r.hurt} hits on the player`);
    // (All of them still flying: squad mates keep apart, Round 23; before, two diving on one player collided.)
    assert(r.left.length >= 7, `the squads' aircraft left: ${r.left}`);
    assert(r.leaving.length >= 5 && r.leaving.every(Boolean), `flying off: ${r.leaving}`);
    assert(r.p51Missiles.every((m) => m === false), "no missiles on a P-51");
    assert(Object.keys(r.mix).length >= 5, `the patrol mix ${JSON.stringify(r.mix)}`);
  });

  // ---------- Online ----------
  if (!args.solo) {
    const { default: express } = await import("express");
    const { ExpressPeerServer } = await import("peer");
    const PEER_PORT = PORT + 50;
    const app = express();
    const peerHttp = app.listen(PEER_PORT, "127.0.0.1");
    app.use("/ufo", ExpressPeerServer(peerHttp, { path: "/" }));
    const NET_Q = `peerServer=127.0.0.1:${PEER_PORT}/ufo&noStun=1&graphics=low`;
    await page.close();
    const noDraw = () => {
      const rr = window.__ufo.renderer;
      if (rr && !rr.__noDraw) {
        rr.__noDraw = true;
        rr.render = (scene, camera) => {
          scene?.updateMatrixWorld?.();
          camera?.updateMatrixWorld?.();
        };
      }
      return true;
    };
    const host = await newPage("host", { width: 640, height: 360 });
    const guest = await newPage("guest", { width: 640, height: 360 });
    await browserCheck("online: the guest sees the host's air traffic (type, place, motion) and the squads' aircraft with their type; one gone on the host goes on the guest", async () => {
      await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=2020&type=missions&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
      await host.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
      await host.click("#menu-mp-btn");
      await host.fill("#mp-nick", "Alice");
      await host.click("#mp-host-btn");
      const code = await untilOn(host, (g) => g.net.code, null, 30000);
      assert(code, "no room code");
      await host.click("#mp-lobby-play");
      await host.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
      await vOn(host, noDraw);
      await vOn(host, (g) => {
        g.testFlags.noMissions = true;
        g.settingsPanel?.set?.("ufos.activity", 0);
        g.ufos.clear();
        g.airTraffic.clear();
        g.airTraffic.timer = 1e9;
        g.squads.timer = 1e9;
        g.enemyJets.config.count = 0;
        return true;
      });
      await guest.goto(`http://127.0.0.1:${PORT}/index.html?join=${code}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
      await guest.waitForSelector("#mp-join-boot:not(.hidden)", { timeout: 30000 });
      await guest.fill("#mp-boot-nick", "Bob");
      await guest.click("#mp-boot-join");
      await guest.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
      if (!(await untilOn(guest, (g) => g.mp.stateLoaded, null, 240000))) {
        const why = await vOn(guest, (g) => ({ role: g.net.role, state: g.gameState, links: g.net.links?.size, players: g.net.players?.size })).catch((e) => String(e));
        throw new Error(`the host's state never arrived: ${JSON.stringify(why)}`);
      }
      await vOn(guest, noDraw);
      await playOn(guest).catch(() => {});
      await playOn(host).catch(() => {});
      // The host: an A-10 crossing near the guest, slowly; a P-51 farther (out of the guest's range: not sent).
      const made = await untilOn(host, (g) => {
        const gp = g.mp.entities.targets().find((t) => t.isRemote);
        if (!gp || !gp.position) return null;
        const T = g.THREE;
        const AT = g.airTraffic;
        const c = gp.position;
        const a = AT.add({ type: "a10", paint: "green", role: "cruise", pos: new T.Vector3(c.x + 300, c.y + 150, c.z), yaw: Math.PI / 2, speed: 92 });
        a.target = new T.Vector3(c.x - 6000, c.y + 150, c.z);
        const far = AT.add({ type: "p51", paint: "gray", role: "cruise", pos: new T.Vector3(c.x + 5200, c.y + 150, c.z), yaw: 0, speed: 78 });
        far.target = new T.Vector3(c.x + 5200, c.y + 150, c.z - 6000);
        window.__ids = { a: a.id, far: far.id };
        return window.__ids;
      }, null, 30000);
      assert(made, "the host never saw the guest");
      const seen = await untilOn(guest, (g, ids) => {
        const p = g.airTraffic.byId(ids.a);
        return p && p.netOk ? { type: p.type, paint: p.paint, far: !!g.airTraffic.byId(ids.far), puppets: g.airTraffic.puppets } : null;
      }, made, 20000);
      assert(seen && seen.type === "a10" && seen.paint === "green" && seen.puppets && !seen.far, `the guest's copy ${JSON.stringify(seen)}`);
      // Place and motion: the guest's copy where the host's was a moment ago (it moves, along its heading).
      const cmp = [];
      for (let i = 0; i < 3; i++) {
        const h = await vOn(host, (g, ids) => {
          const p = g.airTraffic.byId(ids.a);
          return { pos: p.pos.toArray(), t: g.net.time, f: p.forward(new g.THREE.Vector3()).toArray(), sp: p.speed };
        }, made);
        const gv = await vOn(guest, (g, ids) => {
          const p = g.airTraffic.byId(ids.a);
          return { pos: p.pos.toArray(), t: g.net.time, vis: p.root.visible };
        }, made);
        // (On one clock, the session's: where the host's was at the guest's moment, its
        // path straight on; the guest's copy on that path, a little behind: drawn in the past.)
        const k = gv.t - h.t;
        const ex = h.pos.map((x, j) => x + h.f[j] * h.sp * k);
        const d = ex.map((x, j) => x - gv.pos[j]);
        const along = d[0] * h.f[0] + d[1] * h.f[1] + d[2] * h.f[2];
        const cross = Math.hypot(d[0] - along * h.f[0], d[1] - along * h.f[1], d[2] - along * h.f[2]);
        cmp.push({ cross: Math.round(cross), behind: +(along / h.sp).toFixed(2) });
        await new Promise((res) => setTimeout(res, 400));
      }
      const mv = await vOn(guest, async (g, ids) => {
        const p = g.airTraffic.byId(ids.a);
        const a = p.pos.clone();
        await new Promise((res) => setTimeout(res, 1000));
        return Math.round(p.pos.distanceTo(a));
      }, made);
      console.log(`        the guest's A-10 against the host's (same clock): ${cmp.map((c) => `${c.cross} blocks off its path, ${c.behind} s behind`).join("; ")}; it moved ${mv} blocks in 1 s`);
      assert(cmp.every((c) => c.cross < 15 && c.behind > -0.3 && c.behind < 1), `off: ${JSON.stringify(cmp)}`);
      assert(mv > 40 && mv < 160, `moved ${mv}`);
      // The squads: an AC-130 and two A-10s at the guest: drawn on the guest with their type.
      await vOn(host, (g) => {
        const gp = g.mp.entities.targets().find((t) => t.isRemote);
        g.enemyJets.allowed = () => true;
        g.enemyJets.config.count = 1;
        g.squads.send("ac130", gp);
        g.squads.send("a10", gp);
        return true;
      });
      const sq = await untilOn(guest, (g) => {
        const types = g.vehicles.vehicles.filter((x) => x.isEnemyJet).map((x) => x.jetType).sort();
        return types.includes("ac130") && types.filter((t) => t === "a10").length >= 2 ? types : null;
      }, null, 20000);
      assert(sq, `the squads on the guest: ${JSON.stringify(await vOn(guest, (g) => g.vehicles.vehicles.filter((x) => x.isEnemyJet).map((x) => x.jetType)))}`);
      // Gone on the host: gone on the guest.
      await vOn(host, (g, ids) => {
        g.airTraffic.remove(g.airTraffic.byId(ids.a));
        return true;
      }, made);
      const gone = await untilOn(guest, (g, ids) => !g.airTraffic.byId(ids.a), made, 8000);
      assert(gone, "the A-10 stayed on the guest");
      console.log(`        the squads on the guest: ${sq.join(", ")}`);
    });
    peerHttp.close();
  }

  await browser.close();
  server.close();
}

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length ? 1 : 0);
