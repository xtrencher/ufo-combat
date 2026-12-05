// Round 23.C: the giant monsters (the colossi made dangerous, new attacks),
// the burrowing worm (js/worm.js, js/worm-model.js, js/net/worm.js, the
// mission "The Worm") and the alien races (js/alien-races.js,
// js/alien-models.js, js/net/aliens.js).
//
// - the colossi's damage measured on a player on foot and on a jet circling
//   (the same scripted scenario, a seeded Math.random): run it on an older
//   copy with GAME_ROOT=dir --only=measure for the "before" numbers;
// - the new colossus attacks (stomp shockwave, the Watcher's grab, the
//   Strider's acid rain, the Hive Mother's ground spit, summoned minions);
// - the worm: underground (the bulge, no body above ground), the eruption
//   arc, the dive, swallowing a player / a mob / a ground vehicle, its weak
//   points and phases, the mission through the board's hook;
// - the alien races: each spawns through ALIEN_RACES / spawnAlien, its model
//   builds, its weapon fires its own pattern, health and speed differ; the
//   UFO crews and the landing parties mix them by danger;
// - online (--solo skips): the guest sees the host's worm and its phase, a
//   guest's hit on it reaches the host; the host's aliens of a new race
//   appear on the guest with their kind.
//
//   node r23-monsters-tests.mjs [--only=substring] [--seed=42] [--solo] [--verbose]
// (GAME_ROOT=dir runs another copy of the game; SHOTS=dir saves screenshots.)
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
const SHOTS = process.env.SHOTS || "";
// --only=races,measure,colossi,worm,shots,online: just those groups (all by default; shots only with SHOTS=dir).
const want = (k) => !args.only || String(args.only).split(",").includes(k);

const results = [];
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function check(name, fn) {
  if (args.only && !name.startsWith("boot") && !String(args.only).toLowerCase().split(",").some((k) => name.toLowerCase().includes(k))) return;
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
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);

// ---------- Node ----------

let C = null;
try {
  C = await imp("js/mission-catalog.js");
} catch (err) {
  console.log(`  (the Node checks can't load the catalog here: ${err.message})`);
}
const NEW = fs.existsSync(path.join(ROOT, "js/worm.js"));

if (C && NEW) {
  await check("the catalog: The Worm on the board (Colossi), in the chain after Long Legs, opened in its turn", async () => {
    const e = C.BOARD_BY_ID.get("worm");
    assert(e && e.cat === "colossus", `the board: ${JSON.stringify(e)}`);
    const order = C.AUTO_ORDER;
    assert(order.includes("worm") && order.indexOf("worm") > order.indexOf("long_legs"), `in the chain: ${order.indexOf("worm")}`);
    assert(order.length === C.BOARD.length && new Set(order).size === order.length, "every mission once");
    const won = new Set();
    for (const id of order) {
      assert(!C.lockReason(C.BOARD_BY_ID.get(id), won), `${id} locked in its turn: ${C.lockReason(C.BOARD_BY_ID.get(id), won)}`);
      won.add(id);
    }
  });
}

// ---------- Browser ----------

const { chromium } = await import("playwright-core");
const PORT = 12800 + Math.floor(Math.random() * 20);
const SEED = Number(args.seed ?? 42);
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
const shot = async (p, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const page = await newPage("solo");
const frames = (n) => framesOn(page, n);
const v = (fn, arg) => vOn(page, fn, arg);
const play = () => playOn(page);

// In-page helpers (window.__r23): stepping the world by hand, a seeded
// Math.random, the damage measurement.
const HELPERS = `(() => {
  const g = window.__ufo;
  const T = g.THREE;
  const H = {};
  // (Every scenario starts where the world started: a player spat out by the
  // worm or thrown by a blow lands somewhere else, maybe in water.)
  H.home = g.player.position.clone();
  H.step = (dt = 1 / 30) => {
    g.vehicles.update(dt);
    g.ufos.update(dt);
    g.colossi.update(dt);
    if (g.worms) g.worms.update(dt);
    g.lasers.update(dt);
    g.effects.update(dt);
  };
  H.run = (secs, dt = 1 / 30, each = null) => {
    for (let t = 0; t < secs; t += dt) {
      if (each && each(t, dt)) return true;
      H.step(dt);
    }
    return false;
  };
  H.ground = (x, z) => g.colossi.groundAt(x, z);
  H.seed = (s) => {
    let a = s >>> 0;
    H._rnd ||= Math.random;
    Math.random = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  H.unseed = () => {
    if (H._rnd) Math.random = H._rnd;
  };
  H.msgs = [];
  if (!H._hooked) {
    const local = g.colossi.onLocalMessage;
    g.colossi.onLocalMessage = (t, s) => {
      H.msgs.push(t);
      local?.(t, s);
    };
    H._hooked = true;
  }
  // A clean field: Creative off (survival) unless asked, no missions, UFOs, creatures, patrols.
  H.clean = () => {
    g.testFlags.noMissions = true;
    g.testFlags.noWorm = true;
    if (g.player.dead) g.respawn();
    if (g.vehicles.active) g.vehicles.exit({ force: true });
    g.ufos.clear();
    g.mobs.clear();
    g.colossi.clear();
    if (g.worms) g.worms.clear();
    g.settingsPanel?.set?.("ufos.activity", 0);
    g.ufos.prankRate = 0;
    g.enemyJets.config.count = 0;
    for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
    g.player.keys?.clear?.();
    g.player.position.copy(H.home);
    g.player.velocity.set(0, 0, 0);
    g.player.resetFall?.();
  };
  // The colossi's damage on this machine's player: "foot" (standing still,
  // survival, no armour, the colossus 150 blocks off walking at it) or "air"
  // (an F-22 circling it at 220 blocks, 110 over its root, 150 blocks/s).
  // A seeded Math.random; \`secs\` of game time stepped by hand; the damage
  // summed from the health (topped up when low: never killed).
  H.measure = (kind, mode, secs = 40, o = {}) => {
    H.clean();
    H.seed(o.seed ?? 1234);
    const p = g.player.position;
    const P = new T.Vector3(p.x, 0, p.z);
    P.y = H.ground(P.x, P.z);
    let jet = null;
    g.setMode("survival");
    g.inventory.armor && g.inventory.armor.fill?.(null);
    if (mode === "air") {
      jet = g.vehicles.create("jet", { jetType: "f22", pos: [P.x, P.y + 200, P.z], yaw: 0, airborne: true, speed: 150, throttle: 0.7 });
      g.vehicles.enter(jet);
      jet.maxHealth = jet.health = 100000;
    } else {
      g.player.flying = false;
      p.set(P.x + 0.5, P.y, P.z + 0.5);
      g.player.health = 20;
    }
    const c = g.colossi.spawn(kind, { x: P.x, z: P.z - (o.dist ?? 150), yaw: 0, ...(kind === "strider" && mode === "foot" ? { goal: { x: P.x, z: P.z } } : {}) });
    let dmg = 0;
    let hits = 0;
    const R = o.radius ?? 220;
    const W = 150 / R;
    const out = { kind, mode };
    H.run(secs, 1 / 30, (t, dt) => {
      if (mode === "air") {
        const a = t * W;
        const cx = c.root.x;
        const cz = c.root.z;
        jet.pos.set(cx + Math.cos(a) * R, c.root.y + (o.alt ?? 110), cz + Math.sin(a) * R);
        jet.vel.set(-Math.sin(a) * 150, 0, Math.cos(a) * 150);
        const m = new T.Matrix4().lookAt(jet.pos, jet.pos.clone().add(jet.vel), new T.Vector3(0, 1, 0));
        jet.q.setFromRotationMatrix(m);
        jet.throttle = 0.8;
        const h0 = jet.health;
        H._h0 = h0;
      } else {
        p.y = H.ground(p.x, p.z);
        g.player.velocity?.set?.(0, 0, 0);
        g.player._invulnerable = Math.max(0, (g.player._invulnerable || 0) - dt);
        if (g.player.health < 10) g.player.health = 20;
        if (g.player.dead) {
          g.player.dead = false;
          g.player.health = 20;
        }
        H._h0 = g.player.health;
      }
      return false;
    });
    return out;
  };
  window.__r23 = H;
  return true;
})()`;

// The measurement itself, in the page: wraps H.step so the damage of each
// step is summed (the health before and after).
const MEASURE = `(kind, mode, secs, o) => {
  const g = window.__ufo;
  const H = window.__r23;
  const step = H.step;
  let dmg = 0;
  let hits = 0;
  let big = 0;
  H.step = (dt) => {
    step(dt);
    const now = mode === "air" ? g.vehicles.active?.health : g.player.health;
    if (Number.isFinite(H._h0) && Number.isFinite(now) && now < H._h0) {
      const d = H._h0 - now;
      dmg += d;
      hits++;
      big = Math.max(big, d);
    }
    H._h0 = NaN;
  };
  try {
    H.measure(kind, mode, secs, o);
  } finally {
    H.step = step;
    H.unseed();
  }
  const res = { kind, mode, secs, damage: Math.round(dmg), perMin: Math.round((dmg / secs) * 60), hits, biggest: Math.round(big) };
  g.colossi.clear();
  if (g.vehicles.active) g.vehicles.exit({ force: true });
  for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
  g.player.health = 20;
  return res;
}`;

await browserCheck("boot: a world, playing", async () => {
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&graphics=low&board&auto=0`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play();
  await page.evaluate(HELPERS);
});

// ---------- The alien races ----------
// Each race spawned by the registry 16 blocks from a player standing in
// survival: its model, its health and speed, and its weapon's pattern
// (the shots per volley, the lobs, orbs and beams), stepped by hand.
const RACE_RUN = `(key, secs, seed = 77) => {
  const g = window.__ufo;
  const H = window.__r23;
  const R = g.alienRaces;
  H.clean();
  g.setMode("survival");
  H.seed(seed);
  const p = g.player.position;
  g.player.flying = false;
  const gy = H.ground(Math.floor(p.x), Math.floor(p.z));
  p.y = gy;
  const pos = { x: p.x + 0.5, y: H.ground(Math.floor(p.x), Math.floor(p.z + 16)), z: p.z + 16.5 };
  const m = R.spawnAlien(key, pos);
  if (!m) return { key, spawned: false };
  const race = R.ALIEN_RACES[key];
  const out = { key, kind: m.kind, spawned: true, model: !!m.model, parts: 0, health: m.maxHealth, spec: g.mobs.constructor.SPECIES?.[m.kind]?.health ?? null, chase: m.spec.chaseSpeed, raceHealth: race.health, raceSpeed: race.speed };
  (m.model?.root || m.model)?.traverse?.((o) => { if (o.isMesh) out.parts++; });
  const fire = g.lasers.fire;
  const volleys = [];
  let cur = 0;
  g.lasers.fire = function (o) {
    if (o.source === m) cur++;
    return fire.call(this, o);
  };
  const fx = R.fx;
  const f0 = { ...fx.fired };
  let dmg = 0;
  let charged = 0, chargedBeforeBeam = false, rushed = false, leapt = false, maxSpeed = 0;
  const lastPos = m.pos.clone();
  const blasts = [];
  let ec = g.effects.explosionCount;
  try {
    for (let t = 0; t < secs; t += 1 / 30) {
      const h0 = g.player.health;
      g.player._invulnerable = 0;
      const b0 = fx.fired.beam;
      g.mobs.update(1 / 30);
      g.lasers.update(1 / 30);
      fx.update(1 / 30);
      g.effects.update(1 / 30);
      if (m.charged) charged++;
      if (fx.fired.beam > b0 && charged > 20) chargedBeforeBeam = true;
      if (m.rush?.phase === "run") rushed = true;
      if (m.vel.y > 5) leapt = true;
      maxSpeed = Math.max(maxSpeed, Math.hypot(m.pos.x - lastPos.x, m.pos.z - lastPos.z) * 30);
      lastPos.copy(m.pos);
      if (cur) { volleys.push(cur); cur = 0; }
      if (g.effects.explosionCount !== ec) {
        ec = g.effects.explosionCount;
        const e = g.effects.lastExplosion;
        blasts.push([Math.round(Math.hypot(e.x - p.x, e.y - p.y - 0.9, e.z - p.z) * 10) / 10, e.source]);
      }
      if (g.player.health < h0) dmg += h0 - g.player.health;
      if (g.player.health < 8 || g.player.dead) { g.player.dead = false; g.player.health = 20; }
      p.y = Math.max(p.y, gy);
      g.player.velocity?.set?.(0, 0, 0);
    }
  } finally {
    g.lasers.fire = fire;
    H.unseed();
  }
  out.volleys = volleys.length;
  out.maxVolley = Math.max(0, ...volleys);
  out.shots = volleys.reduce((a, b) => a + b, 0);
  out.lobs = fx.fired.lob - f0.lob;
  out.orbs = fx.fired.orb - f0.orb;
  out.beams = fx.fired.beam - f0.beam;
  out.damage = Math.round(dmg * 10) / 10;
  out.charged = charged;
  out.chargedBeforeBeam = chargedBeforeBeam;
  out.rushed = rushed;
  out.leapt = leapt;
  out.alive = !m.dead;
  out.blasts = blasts.slice(0, 8);
  return out;
}`;

if (want("races")) await browserCheck("races: the registry (ALIEN_RACES, spawnAlien, pickAlienRace) and the crews and waves mixing them", async () => {
  const r = await v((g) => {
    const R = g.alienRaces;
    const keys = Object.keys(R.ALIEN_RACES);
    const picks = {};
    let a = 9;
    const rnd = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let d = 1; d <= 5; d++) {
      const s = new Set();
      for (let i = 0; i < 300; i++) s.add(R.pickAlienRace(d, rnd));
      picks[d] = [...s];
    }
    return { keys, picks, fields: keys.every((k) => ["kind", "name", "danger", "weapon", "health", "speed"].every((f) => R.ALIEN_RACES[k][f] != null)), fn: typeof R.spawnAlien };
  });
  assert(r.keys.length >= 10, `races: ${r.keys}`);
  assert(r.fields && r.fn === "function", JSON.stringify(r));
  assert(r.picks[1].every((k) => k === "alien"), `danger 1: ${r.picks[1]}`);
  assert(r.picks[5].length >= 8 && r.picks[5].includes("alien_golem"), `danger 5: ${r.picks[5]}`);
  assert(!r.picks[2].includes("alien_golem") && !r.picks[3].includes("alien_seer"), `danger 2/3: ${r.picks[2]} / ${r.picks[3]}`);
  const mix = await page.evaluate(async () => {
    const ar = await import("./js/alien-races.js");
    let a = 3;
    const rnd = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
    const crews = {};
    for (let i = 0; i < 400; i++) {
      const k = ar.crewRace("alien_gray", 4, rnd);
      crews[k] = (crews[k] || 0) + 1;
    }
    const waves = [];
    for (let t = 1; t <= 5; t++) waves.push(ar.waveRaces(["alien", "alien", "alien_gray"], t, rnd));
    return { crews, waves };
  });
  console.log(`    mothership crews: ${JSON.stringify(mix.crews)}`);
  console.log(`    waves by tier: ${mix.waves.map((w) => w.join("+")).join(" | ")}`);
  assert(Object.keys(mix.crews).length >= 6 && mix.crews.alien_gray > 80, JSON.stringify(mix.crews));
  assert(mix.waves.every((w) => w.length === 3) && mix.waves.slice(1).every((w) => w.some((k) => k !== "alien" && k !== "alien_gray")), JSON.stringify(mix.waves));
});

const raceRuns = {};
if (want("races")) await browserCheck("races: each spawns with its model, health and speed, and fires its own pattern at a player", async () => {
  const keys = await v((g) => Object.keys(g.alienRaces.ALIEN_RACES));
  console.log("    race      kind            hp  chase  parts  volleys  max/volley  lobs  orbs  beams  damage");
  for (const k of keys) {
    let r = await page.evaluate(([src, a]) => new Function("a", `return (${src})(...a);`)(a), [RACE_RUN, [k, 14]]);
    // (A slow, big one can stall on the ground's shape some runs: once more, another seed.)
    if (!r.damage || (k === "brute" && !r.rushed)) {
      console.log(`    (${k}: ${r.damage} damage, again with another seed)`);
      r = await page.evaluate(([src, a]) => new Function("a", `return (${src})(...a);`)(a), [RACE_RUN, [k, 18, 91]]);
    }
    raceRuns[k] = r;
    console.log(`    ${k.padEnd(9)} ${String(r.kind).padEnd(15)} ${String(r.health).padStart(3)}  ${String(r.chase).padStart(5)}  ${String(r.parts).padStart(5)}  ${String(r.volleys).padStart(7)}  ${String(r.maxVolley).padStart(10)}  ${String(r.lobs).padStart(4)}  ${String(r.orbs).padStart(4)}  ${String(r.beams).padStart(5)}  ${String(r.damage).padStart(6)}`);
    assert(r.spawned && r.model && r.parts >= 1, `${k}: ${JSON.stringify(r)}`);
    assert(r.health === r.raceHealth && r.chase === r.raceSpeed, `${k}: the registry's numbers ${JSON.stringify(r)}`);
  }
  const R = raceRuns;
  assert(R.skitter.maxVolley === 1 && R.skitter.shots >= 5 && R.skitter.leapt, `skitter: acid bursts, a leap ${JSON.stringify(R.skitter)}`);
  assert(R.saurian.lobs >= 2, `saurian: lobs ${JSON.stringify(R.saurian)}`);
  assert(R.jelly.orbs >= 2, `jelly: orbs ${JSON.stringify(R.jelly)}`);
  assert(R.seer.beams >= 1 && R.seer.chargedBeforeBeam, `seer: a charged beam ${JSON.stringify(R.seer)}`);
  assert(R.brute.rushed, `brute: a charge ${JSON.stringify(R.brute)}`);
  assert(R.golem.maxVolley >= 7, `golem: shards ${JSON.stringify(R.golem)}`);
  for (const k of keys) assert(R[k].damage > 0, `${k} never hurt the player: ${JSON.stringify(R[k])}`);
});

// --probe=file: evaluates a function's source from the file in the page (after
// the helpers) and prints what it returns (debugging).
if (args.probe) {
  const src = fs.readFileSync(String(args.probe), "utf8");
  const out = await page.evaluate((s) => new Function(`return (${s})(window.__ufo, window.__r23);`)(), src).catch((e) => `error: ${e.message}`);
  console.log(JSON.stringify(out, null, 1));
  if (args.shot) await shot(page, String(args.shot));
}

// The measurement (the same on any copy of the game): prints a table.
const measureAll = async (secs = 40) => {
  const out = {};
  for (const kind of ["strider", "weeper", "hive"]) {
    for (const mode of ["foot", "air"]) {
      const r = await page.evaluate(([src, a]) => new Function("a", `return (${src})(...a);`)(a), [MEASURE, [kind, mode, secs, {}]]);
      out[`${kind}/${mode}`] = r;
    }
  }
  return out;
};

if (want("measure")) await browserCheck("measure: the colossi's damage on a player on foot (20 hp) and on a jet circling (F-22, 160 hp), 40 s each", async () => {
  const r = await measureAll(40);
  console.log("    kind/mode        damage  per min  hits  biggest");
  for (const [k, x] of Object.entries(r)) console.log(`    ${k.padEnd(16)} ${String(x.damage).padStart(6)}  ${String(x.perMin).padStart(7)}  ${String(x.hits).padStart(4)}  ${String(x.biggest).padStart(7)}`);
  fs.mkdirSync(path.join(__dirname, ".."), { recursive: true });
  if (args.save) fs.writeFileSync(String(args.save), JSON.stringify(r, null, 1));
  if (NEW) {
    // After Round 23: every colossus is a real threat on foot and in the air.
    for (const kind of ["strider", "weeper", "hive"]) {
      assert(r[`${kind}/foot`].perMin >= 20, `${kind} on foot: ${JSON.stringify(r[`${kind}/foot`])}`);
      assert(r[`${kind}/air`].perMin >= 120, `${kind} in the air: ${JSON.stringify(r[`${kind}/air`])}`);
    }
  }
});

// ---------- The colossi's new attacks ----------
// One colossus 90-300 blocks from a player standing still (or a jet held
// in place); every attack but the ones asked for kept cooling down; stepped
// by hand. What this machine's player would take is recorded at
// colossi.hurtLocal (on foot not applied: the numbers past 20 health show).
const runIn = (src, ...a) => page.evaluate(([s, x]) => new Function("a", `return (${s})(...a);`)(x), [src, a]);
const CODES = { 7: "stomp", 8: "grab", 9: "slam", 10: "rain", 11: "spit", 12: "pound", 13: "brood", 1: "swat", 2: "charge", 3: "beam", 4: "roar", 5: "lash", 6: "open" };

const ATK_RUN = `(kind, mode, keep, secs, o) => {
  const g = window.__ufo;
  const H = window.__r23;
  const T = g.THREE;
  const C = g.colossi;
  H.clean();
  H.seed(o.seed ?? 21);
  g.setMode("survival");
  const p = g.player.position;
  const P = new T.Vector3(Math.floor(p.x) + 0.5, 0, Math.floor(p.z) + 0.5);
  P.y = H.ground(P.x, P.z);
  let jet = null;
  if (mode === "air") {
    jet = g.vehicles.create("jet", { jetType: "f22", pos: [P.x, P.y + 120, P.z], yaw: 0, airborne: true, speed: 0, throttle: 0 });
    g.vehicles.enter(jet);
    jet.maxHealth = jet.health = 100000;
  } else {
    g.player.flying = false;
    p.copy(P);
    g.player.health = 20;
  }
  // (Facing the player: yaw PI looks to +z.)
  const c = C.spawn(kind, { x: P.x, z: P.z - (o.dist ?? 120), yaw: kind === "strider" ? 0 : Math.PI, ...(kind === "strider" ? { goal: { x: P.x, z: P.z } } : { keepAway: 0 }) });
  if (o.enraged) c.enraged = true;
  const names = ["lash", "stomp", "rain", "brood", "glob", "grab", "swat", "slam", "beam", "pound", "spit", "open", "roar", "charge", "swarm"];
  for (const k of new Set([...names, ...Object.keys(c.cool)])) c.cool[k] = keep.includes(k) ? 0 : 1e9;
  const s0 = { ...C.stats, ...C.hz.count };
  const out = { codes: [], warnT: -1, impactT: -1, grabT: -1, releasedT: -1, wristT: -1, hurts: [], poolsMax: 0, minionsMax: 0 };
  H.msgs.length = 0;
  const hurt = C.hurtLocal;
  C.hurtLocal = function (t, n, cause, imp) {
    out.hurts.push([Math.round(n), cause, t?.ref === g.player ? "p" : "v"]);
    if (jet) return hurt.call(this, t, n, cause, imp);
    return true;
  };
  // (No craters in the tests: every blow lands on the same spot, run after run.)
  C.crush = () => {};
  out.poolNear = 999;
  const hold = () => {
    const hp = c.headPos || c.bodyPos || c.root;
    jet.pos.set(hp.x + c.fwd.x * (o.airD ?? 70), hp.y + (o.airUp ?? 0), hp.z + c.fwd.z * (o.airD ?? 70));
    jet.vel.set(0, 0, 0);
  };
  try {
    for (let t = 0; t < secs; t += 1 / 30) {
      if (jet) {
        if (!C.grab) hold();
      } else {
        const gy = H.ground(P.x, P.z);
        p.set(P.x, o.jump && C.hz.waves.length ? gy + 2 : gy, P.z);
        g.player.velocity.set(0, 0, 0);
        g.player.resetFall?.();
      }
      g.player._invulnerable = 0;
      H.step(1 / 30);
      if (c.atk.code && !out.codes.includes(c.atk.code)) out.codes.push(c.atk.code);
      if (out.warnT < 0 && C.hz.warns.size) out.warnT = t;
      if (out.impactT < 0 && C.stats.impacts > s0.impacts) out.impactT = t;
      if (out.grabT < 0 && C.grab) out.grabT = t;
      if (out.grabT >= 0 && out.releasedT < 0 && !C.grab) out.releasedT = t;
      out.poolsMax = Math.max(out.poolsMax, C.hz.pools.length);
      for (const q of C.hz.pools) out.poolNear = Math.min(out.poolNear, Math.round(Math.hypot(q.p.x - P.x, q.p.z - P.z)));
      if (c.minions) out.minionsMax = Math.max(out.minionsMax, c.minions.filter((m) => !m.dead && !m.removed).length);
      if (o.wristAt != null && C.grab && out.wristT < 0 && t - out.grabT >= o.wristAt) {
        const arm = c.arms[c.atk.side];
        const wp = c.weak.find((q) => q.kind === "wrist" && q.arm === arm);
        g.ufos.damage(wp, 250, true, wp.pos.clone());
        out.wristT = t;
      }
      if (o.freeze && c.atk.code === o.freeze[0] && c.atk.t >= o.freeze[1]) {
        out.frozen = true;
        break;
      }
    }
  } finally {
    C.hurtLocal = hurt;
    delete C.crush;
    H.unseed();
  }
  const s1 = { ...C.stats, ...C.hz.count };
  out.stats = Object.fromEntries(Object.keys(s1).filter((k) => typeof s1[k] === "number").map((k) => [k, s1[k] - (s0[k] || 0)]));
  out.msgs = H.msgs.slice(0, 10);
  out.after = c.atk.code;
  out.jetHealth = jet ? Math.round(jet.health) : null;
  if (o.freeze) {
    // (Kept as it is for a picture: the colossi stopped.)
    C.update = () => {};
    window.__shotC = c;
    out.c = { root: c.root.toArray(), body: (c.bodyPos || c.root).toArray(), aim: c.atk.aim ? c.atk.aim.toArray() : null, fwd: c.fwd.toArray() };
    out.P = P.toArray();
    return out;
  }
  C.clear();
  g.mobs.clear();
  if (g.vehicles.active) g.vehicles.exit({ force: true });
  for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
  g.player.health = 20;
  return out;
}`;
const atk = (kind, mode, keep, secs, o = {}) => runIn(ATK_RUN, kind, mode, keep, secs, o);
const fmtAtk = (r) => `codes ${r.codes.map((c) => CODES[c] || c).join(",")}; warn ${r.warnT.toFixed(2)} s, impact ${r.impactT.toFixed(2)} s; hurts ${r.hurts.map((h) => h[0]).slice(0, 12).join(",")}; ${JSON.stringify(r.stats)}`;

if (want("colossi")) await browserCheck("colossi: the Strider's STOMP: the leg lifted, a red ring under it first, then a crushing blow and a shockwave", async () => {
  const r = await atk("strider", "foot", ["stomp"], 5, { dist: 90 });
  console.log(`    stomp: ${fmtAtk(r)}`);
  assert(r.codes.includes(7), `a stomp: ${r.codes}`);
  assert(r.warnT >= 0 && r.impactT > r.warnT + 1.2, `the ring first (${r.warnT} s), the blow ${r.impactT} s`);
  assert(r.hurts.some((h) => h[0] >= 25), `the blow crushes a player standing there: ${JSON.stringify(r.hurts)}`);
  assert(r.stats.waves >= 1, "a shockwave");
});

if (want("colossi")) await browserCheck("colossi: a shockwave hurts a player on the ground it passes under; jumping over it spares him; a tank takes three times; an acid pool burns", async () => {
  const r = await v((g) => {
    const H = window.__r23;
    const C = g.colossi;
    const T = g.THREE;
    H.clean();
    g.setMode("survival");
    const p = g.player.position;
    const P = new T.Vector3(Math.floor(p.x) + 0.5, 0, Math.floor(p.z) + 0.5);
    P.y = H.ground(P.x, P.z);
    g.player.flying = false;
    const hurt = C.hurtLocal;
    const out = {};
    const got = [];
    C.hurtLocal = (t, n, cause) => {
      got.push(Math.round(n));
      return true;
    };
    const go = (up, tank) => {
      got.length = 0;
      H.msgs.length = 0;
      let v = null;
      if (tank) {
        v = g.vehicles.create("tank", { pos: [P.x, P.y + 0.5, P.z], yaw: 0 });
        g.vehicles.enter(v);
      }
      C.hz.wave(new T.Vector3(P.x + 30, P.y, P.z), 80, 45, 8);
      for (let t = 0; t < 2; t += 1 / 30) {
        if (v) v.pos.set(P.x, H.ground(P.x, P.z) + 0.5, P.z);
        else {
          p.set(P.x, H.ground(P.x, P.z) + up, P.z);
          g.player.velocity.set(0, 0, 0);
        }
        C.update(1 / 30);
      }
      if (v) {
        g.vehicles.exit({ force: true });
        g.vehicles.remove(v);
      }
      return { hurts: got.slice(), jumped: H.msgs.includes("Jumped the shockwave!") };
    };
    try {
      out.ground = go(0, false);
      out.jump = go(2, false);
      out.tank = go(0, true);
      // An acid pool under him: it burns every half second while he stands in it.
      got.length = 0;
      C.hz.pool(new T.Vector3(P.x, P.y, P.z), 6, 3, 4);
      for (let t = 0; t < 1.6; t += 1 / 30) {
        p.set(P.x, H.ground(P.x, P.z), P.z);
        g.player.velocity.set(0, 0, 0);
        C.update(1 / 30);
      }
      out.pool = got.slice();
    } finally {
      C.hurtLocal = hurt;
      C.hz.clear();
    }
    return out;
  });
  console.log(`    on the ground ${JSON.stringify(r.ground)}; jumping ${JSON.stringify(r.jump)}; in a tank ${JSON.stringify(r.tank)}; in an acid pool ${JSON.stringify(r.pool)}`);
  assert(r.pool.length >= 3 && r.pool.every((n) => n === 2), `the pool burns: ${JSON.stringify(r.pool)}`);
  assert(r.ground.hurts.length === 1 && r.ground.hurts[0] >= 4, `on the ground: hurt once ${JSON.stringify(r.ground)}`);
  assert(!r.jump.hurts.length && r.jump.jumped, `jumped over: spared ${JSON.stringify(r.jump)}`);
  assert(r.tank.hurts.length === 1 && r.tank.hurts[0] >= r.ground.hurts[0] * 2.5, `a tank: three times ${JSON.stringify(r.tank)}`);
});

if (want("colossi")) await browserCheck("colossi: the Strider's ACID RAIN (the sac swells, pools that burn) and its BROOD enraged", async () => {
  const r = await atk("strider", "foot", ["rain"], 6, { dist: 220 });
  console.log(`    rain: ${fmtAtk(r)}; pools at once ${r.poolsMax}, the nearest ${r.poolNear} from the target`);
  // (On the target: a glob straight on the player, or a pool under him; the pools within the rain's spread, 22.)
  assert(r.codes.includes(10) && r.poolsMax >= 3 && r.poolNear <= 22 && (r.hurts.length || r.poolNear <= 4), `the rain, on the target: ${JSON.stringify(r)}`);
  const b = await atk("strider", "foot", ["brood"], 4, { dist: 220, enraged: true });
  console.log(`    brood: ${fmtAtk(b)}; minions ${b.minionsMax}`);
  assert(b.codes.includes(13) && b.minionsMax >= 3, `skitterers dropped: ${JSON.stringify(b)}`);
});

if (want("colossi")) await browserCheck("colossi: the Watcher's GRAB: an aircraft snatched and crushed; shooting the wrist breaks it free; else it is thrown", async () => {
  const r = await atk("weeper", "air", ["grab"], 6, { airD: 70, wristAt: 1.0 });
  console.log(`    grab, the wrist shot: ${fmtAtk(r)}; caught ${r.grabT.toFixed(2)} s, wrist shot ${r.wristT.toFixed(2)} s, let go ${r.releasedT.toFixed(2)} s`);
  assert(r.codes.includes(8) && r.grabT >= 0, `caught: ${JSON.stringify(r)}`);
  assert(r.wristT >= 0 && r.releasedT >= r.wristT && r.releasedT - r.wristT < 0.3, `the wrist shot frees it: ${JSON.stringify(r)}`);
  assert(r.hurts.reduce((a, h) => a + h[0], 0) >= 20, `crushed while held: ${JSON.stringify(r.hurts)}`);
  const t = await atk("weeper", "air", ["grab"], 6, { airD: 70 });
  const sum = t.hurts.reduce((a, h) => a + h[0], 0);
  console.log(`    grab, held to the end: caught ${t.grabT.toFixed(2)} s, thrown ${t.releasedT.toFixed(2)} s, ${sum} damage (${t.hurts.map((h) => h[0]).join(",")})`);
  assert(t.grabT >= 0 && t.releasedT > t.grabT + 2 && sum >= 80 && t.msgs.includes("THROWN!"), `crushed and thrown: ${JSON.stringify(t)}`);
});

if (want("colossi")) await browserCheck("colossi: the Watcher's SLAM (both fists, a ring first) and the Hive Mother's POUND, SPIT and BROOD (capped)", async () => {
  const s = await atk("weeper", "foot", ["slam"], 5, { dist: 150 });
  console.log(`    slam: ${fmtAtk(s)}`);
  assert(s.codes.includes(9) && s.warnT >= 0 && s.impactT > s.warnT + 1, `the slam, the ring first: ${JSON.stringify(s)}`);
  assert(s.hurts.length && s.stats.waves >= 1, `it hurts, a shockwave: ${JSON.stringify(s)}`);
  const p = await atk("hive", "foot", ["pound"], 5, { dist: 110 });
  console.log(`    pound: ${fmtAtk(p)}`);
  assert(p.codes.includes(12) && p.impactT > 0 && p.stats.waves >= 1 && p.hurts.length, `the pound: ${JSON.stringify(p)}`);
  const sp = await atk("hive", "foot", ["spit"], 5, { dist: 300 });
  console.log(`    spit: ${fmtAtk(sp)}; pools ${sp.poolsMax}, the nearest ${sp.poolNear} from the target`);
  // (On the target: a glob straight on the player, or a pool under him; the pools within the spit's spread, 12.)
  assert(sp.codes.includes(11) && sp.poolsMax >= 2 && sp.poolNear <= 12 && (sp.hurts.length || sp.poolNear <= 4), `the spit, on the target: ${JSON.stringify(sp)}`);
  const b = await atk("hive", "foot", ["brood"], 4, { dist: 300 });
  console.log(`    brood: ${fmtAtk(b)}; minions ${b.minionsMax}`);
  assert(b.codes.includes(13) && b.minionsMax >= 3, `the brood: ${JSON.stringify(b)}`);
  const cap = await v((g) => {
    const H = window.__r23;
    H.clean();
    const p = g.player.position;
    const c = g.colossi.spawn("hive", { x: p.x, z: p.z - 300, yaw: 0 });
    const a = g.colossi.minions(c, c.root, 10);
    const b = g.colossi.minions(c, c.root, 10);
    const alive = c.minions.filter((m) => !m.dead && !m.removed).length;
    const kinds = [...new Set(c.minions.map((m) => m.kind))];
    g.colossi.clear();
    g.mobs.clear();
    return { a, b, alive, kinds };
  });
  console.log(`    minions: ${cap.a} then ${cap.b} more, ${cap.alive} alive (${cap.kinds})`);
  assert(cap.alive <= 6 && cap.a === 6 && cap.b === 0, `capped at six: ${JSON.stringify(cap)}`);
});

if (want("colossi")) await browserCheck("colossi: the new attacks' codes and numbers; a guest's copy takes one mid-attack (its length from the table)", async () => {
  const r = await page.evaluate(async () => {
    const m = await import("./js/colossi.js");
    return { codes: m.COLOSSUS_ATTACKS, dmg: m.COLOSSUS_DAMAGE };
  });
  for (const k of ["A_STOMP", "A_GRAB", "A_SLAM", "A_RAIN", "A_SPIT", "A_POUND", "A_BROOD"]) assert(Number.isInteger(r.codes[k]), `${k}: ${JSON.stringify(r.codes)}`);
  assert(new Set(Object.values(r.codes)).size === Object.keys(r.codes).length, "distinct codes");
  assert(r.dmg.stompDirect >= 25 && r.dmg.swat >= 80 && r.dmg.minionCap === 6, JSON.stringify(r.dmg));
  // A guest's copy of a colossus mid-stomp: the code, the leg, the aim and
  // the length (ATK_DUR) as the host's.
  const d = await v((g) => {
    const H = window.__r23;
    H.clean();
    const p = g.player.position;
    const C = g.colossi;
    const c = C.spawn("strider", { x: p.x, z: p.z - 300, yaw: 0 });
    c.startAttack(7, 2.9, 2, new g.THREE.Vector3(p.x, 60, p.z), null);
    c.atk.t = 1.2;
    const st = JSON.parse(JSON.stringify(C.netState()));
    C.clear();
    C.puppets = true;
    let out;
    try {
      C.applyNet(st);
      const q = C.list[0];
      out = { code: q?.atk.code, dur: q?.atk.dur, side: q?.atk.side, t: q?.atk.t, puppet: q?.puppet };
      C.applyNet({ l: [], w: [] });
      out.gone = C.list.length === 0;
    } finally {
      C.clear();
      C.puppets = false;
    }
    return out;
  });
  console.log(`    a guest's copy: ${JSON.stringify(d)}`);
  assert(d.code === 7 && d.dur === 2.9 && d.side === 2 && Math.abs(d.t - 1.2) < 0.06 && d.puppet && d.gone, JSON.stringify(d));
});

// ---------- The worm ----------
// A worm 120-260 blocks from a player standing still (on foot, in a tank
// or in a jet held in place), stepped by hand. What the player would take
// is recorded at colossi.hurtLocal (applied only to a vehicle).
const WORM_RUN = `(o) => {
  const g = window.__ufo;
  const H = window.__r23;
  const T = g.THREE;
  const C = g.colossi;
  const W = g.worms;
  H.clean();
  H.seed(o.seed ?? 5);
  g.setMode("survival");
  const p = g.player.position;
  const P = new T.Vector3(Math.floor(p.x) + 0.5, 0, Math.floor(p.z) + 0.5);
  P.y = H.ground(P.x, P.z);
  g.player.flying = false;
  p.copy(P);
  let veh = null;
  if (o.air) {
    veh = g.vehicles.create("jet", { jetType: "f22", pos: [P.x, P.y + (o.alt ?? 45), P.z], yaw: 0, airborne: true, speed: 0, throttle: 0 });
    g.vehicles.enter(veh);
    veh.maxHealth = veh.health = 100000;
  } else if (o.tank) {
    veh = g.vehicles.create("tank", { pos: [P.x, P.y + 0.5, P.z], yaw: 0 });
    g.vehicles.enter(veh);
  }
  const mob = o.mob ? g.alienRaces.spawnAlien("green", { x: P.x + 3, y: H.ground(P.x + 3, P.z), z: P.z }) : null;
  const empty = o.emptyTank ? g.vehicles.create("tank", { pos: [P.x - 4, H.ground(P.x - 4, P.z + 3) + 0.5, P.z + 3], yaw: 0 }) : null;
  const w = W.spawn({ x: P.x + (o.dist ?? 200), z: P.z, yaw: -Math.PI / 2, firstBreach: o.firstBreach ?? 2 });
  if (o.hpFrac) w.hp = w.maxHp * o.hpFrac;
  if (o.rear) w.rearNext = true;
  const st0 = { ...W.stats };
  const hz0 = { ...C.hz.count };
  const out = { phases: [], warnT: -1, eruptT: -1, swallowT: -1, spatT: -1, maxUp: -99, bulgeMax: 0, segsOutUnder: 0, hurts: [], gullet: false, swallowV: false, depthMin: 999 };
  H.msgs.length = 0;
  const hurt = C.hurtLocal;
  C.hurtLocal = function (t, n, cause, imp) {
    out.hurts.push([Math.round(n), cause, t?.ref === g.player ? "p" : "v"]);
    if (t?.ref && t.ref !== g.player && o.air) return hurt.call(this, t, n, cause, imp);
    return true;
  };
  let last = "";
  let shot = false;
  // (No craters in the tests: every eruption is on the same spot, run after run.)
  W._crater = () => {};
  C.crush = () => {};
  try {
    for (let t = 0; t < o.secs; t += 1 / 30) {
      if (veh) {
        if (!W.swallow) {
          veh.pos.set(P.x, o.air ? P.y + (o.alt ?? 45) : H.ground(P.x, P.z) + 0.5, P.z);
          veh.vel?.set(0, 0, 0);
        }
      } else if (!W.swallow) {
        p.set(P.x, H.ground(P.x, P.z), P.z);
        g.player.velocity.set(0, 0, 0);
        g.player.resetFall?.();
      }
      g.player._invulnerable = 0;
      H.step(1 / 30);
      if (!W.list.includes(w)) break;
      const gy = H.ground(w.head.x, w.head.z);
      if (w.phase !== last) {
        last = w.phase;
        out.phases.push([Math.round(t * 10) / 10, w.phase, Math.round(w.head.y - gy)]);
      }
      if (w.phase === "travel" && out.eruptT < 0) {
        if (w.segs.some((s) => s.out)) out.segsOutUnder++;
        out.depthMin = Math.min(out.depthMin, Math.round(gy - w.head.y));
      }
      if (w.model.bulge.visible) out.bulgeMax = Math.max(out.bulgeMax, w.model.bulge.count);
      out.maxUp = Math.max(out.maxUp, Math.round(w.head.y - gy));
      if (out.warnT < 0 && C.hz.warns.size) out.warnT = t;
      if (out.eruptT < 0 && W.stats.erupts > st0.erupts) out.eruptT = t;
      if (out.swallowT < 0 && W.swallow) {
        out.swallowT = t;
        out.swallowV = !!W.swallow.v;
      }
      if (W.swallow && document.getElementById("worm-gullet")?.style.opacity === "1") out.gullet = true;
      if (o.shootThroat && W.swallow && !shot && t - out.swallowT > 0.5) {
        shot = true;
        g.ufos.damage(w.throat, 150, true, w.throat.pos.clone());
      }
      if (out.spatT < 0 && W.stats.spat > st0.spat) out.spatT = t;
      if (o.until === "spat" && out.spatT >= 0 && t > out.spatT + 0.5) break;
      if (o.until === "jaws" && w.jawHit) break;
      if (o.until === "rear" && w.phase === "rear" && w.phaseT > 3.5) break;
      if (o.until === "under" && t > 1) break;
    }
  } finally {
    C.hurtLocal = hurt;
    delete W._crater;
    delete C.crush;
    H.unseed();
  }
  out.stats = Object.fromEntries(Object.keys(W.stats).map((k) => [k, W.stats[k] - st0[k]]));
  out.hz = Object.fromEntries(Object.keys(C.hz.count).map((k) => [k, C.hz.count[k] - hz0[k]]));
  out.mobGone = mob ? !g.mobs.mobs.includes(mob) || !!mob.removed : null;
  out.emptyGone = empty ? empty.alive === false : null;
  out.jawHit = w.jawHit;
  out.msgs = H.msgs.slice(0, 10);
  out.level = w.level;
  out.phase = w.phase;
  out.playerOut = !W.swallow;
  if (W.swallow) W._spit(true);
  W.clear();
  C.clear();
  g.mobs.clear();
  if (g.vehicles.active) g.vehicles.exit({ force: true });
  for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
  g.player.health = 20;
  return out;
}`;
const worm = (o) => runIn(WORM_RUN, o);
const fmtWorm = (r) => `${r.phases.map((x) => `${x[0]}s ${x[1]}(${x[2]})`).join(" > ")}; hurts ${r.hurts.map((h) => h[0] + h[2]).join(",")}; ${JSON.stringify(r.stats)}`;

if (want("worm")) await browserCheck("worm: underground it is unseen: deep, no body out, a mound of earth heaving over it", async () => {
  const r = await worm({ dist: 150, firstBreach: 99, secs: 6 });
  console.log(`    under: ${fmtWorm(r)}; mound blocks up to ${r.bulgeMax}, depth >= ${r.depthMin}`);
  assert(r.phases.every((x) => x[1] === "travel") && r.segsOutUnder === 0, `under the ground: ${JSON.stringify(r)}`);
  assert(r.bulgeMax >= 20 && r.depthMin >= 12, `the mound over it: ${r.bulgeMax}, depth ${r.depthMin}`);
});

if (want("worm")) await browserCheck("worm: it comes up under a player on foot (the red ring first), swallows him (the gullet), spits him out and dives", async () => {
  const r = await worm({ dist: 200, firstBreach: 2, secs: 30, until: "spat" });
  console.log(`    on foot: ${fmtWorm(r)}; ring ${r.warnT.toFixed(1)} s, out ${r.eruptT.toFixed(1)} s, swallowed ${r.swallowT.toFixed(1)} s, spat ${r.spatT.toFixed(1)} s, ${r.maxUp} up`);
  const ph = r.phases.map((x) => x[1]);
  assert(ph.includes("rise") && ph.includes("breach"), `rise and breach: ${ph}`);
  assert(r.warnT >= 0 && r.eruptT > r.warnT + 1.2, `the ring well before: ${r.warnT} / ${r.eruptT}`);
  assert(r.swallowT >= 0 && r.gullet && r.spatT > r.swallowT && r.playerOut, `swallowed and spat: ${JSON.stringify(r)}`);
  assert(r.hurts.some((h) => h[1] === "worm") && r.maxUp >= 30, `hurt, a high arc: ${JSON.stringify(r.hurts)} ${r.maxUp}`);
  const d = await worm({ dist: 200, firstBreach: 2, secs: 34 });
  const dp = d.phases.map((x) => x[1]);
  console.log(`    the full cycle: ${dp.join(" > ")}; ${d.stats.erupts} out of the ground`);
  assert(dp.includes("dive") && dp.lastIndexOf("travel") > dp.indexOf("dive"), `it dives and hunts again: ${dp}`);
});

if (want("worm")) await browserCheck("worm: the swallowed player's shots in its throat make it choke him out at once", async () => {
  const r = await worm({ dist: 200, firstBreach: 2, secs: 30, until: "spat", shootThroat: true });
  console.log(`    swallowed ${r.swallowT.toFixed(1)} s, spat ${r.spatT.toFixed(1)} s: ${r.msgs.join(" | ")}`);
  assert(r.swallowT >= 0 && r.spatT - r.swallowT < 1.2 && r.msgs.includes("IT CHOKES AND SPITS YOU OUT!"), JSON.stringify(r));
});

if (want("worm")) await browserCheck("worm: it eats the creatures and the empty tanks over the hole; a player's tank is swallowed with him", async () => {
  const r = await worm({ dist: 200, firstBreach: 2, secs: 25, until: "spat", mob: true, emptyTank: true });
  console.log(`    eaten: the creature ${r.mobGone}, the empty tank ${r.emptyGone}; ${JSON.stringify(r.stats)}`);
  assert(r.mobGone && r.emptyGone && r.stats.eaten >= 2, JSON.stringify(r));
  const t = await worm({ dist: 200, firstBreach: 2, secs: 25, until: "spat", tank: true });
  console.log(`    in a tank: swallowed ${t.swallowT.toFixed(1)} s (the tank: ${t.swallowV}), spat ${t.spatT.toFixed(1)} s; hurts ${t.hurts.map((h) => h[0] + h[2]).join(",")}`);
  assert(t.swallowV && t.spatT > t.swallowT && t.hurts.some((h) => h[2] === "v" && h[0] >= 50), JSON.stringify(t));
});

if (want("worm")) await browserCheck("worm: its weak points: armour while shut or underground; the throat open, the vents out; a stun, double damage; the hide can't kill it", async () => {
  const r = await v((g) => {
    const H = window.__r23;
    const W = g.worms;
    H.clean();
    const p = g.player.position;
    const stats = [];
    const onStat = W.onStat;
    W.onStat = (k, n) => stats.push(k);
    const out = {};
    try {
      const w = W.spawn({ x: p.x + 300, z: p.z, yaw: 0, firstBreach: 99 });
      W.update(1 / 30);
      const hp0 = w.hp;
      const th0 = w.throat.hp;
      W._hit(w, w.throat, 300, true, w.throat.pos);
      W._hit(w, w.vents[0], 300, true, w.vents[0].pos);
      out.shut = { throat: th0 - w.throat.hp, vent: w.vents[0].maxHp - w.vents[0].hp, core: Math.round(hp0 - w.hp) };
      w.mouth = 1;
      const hp1 = w.hp;
      W._hit(w, w.throat, 800, true, w.throat.pos);
      out.open = { throat: th0 - w.throat.hp, core: Math.round(hp1 - w.hp), stunNext: w.stunNext };
      w.segs[w.vents[0].seg].out = true;
      W._hit(w, w.vents[0], 800, true, w.vents[0].pos);
      out.vent = { state: w.vents[0].state, stats: stats.slice() };
      w.setPhase("stunned");
      w.segs[w.vents[1].seg].out = true;
      const v1 = w.vents[1].hp;
      W._hit(w, w.vents[1], 100, true, w.vents[1].pos);
      out.stunned = v1 - w.vents[1].hp;
      // The hide alone: never below 8 %.
      const w2 = W.spawn({ x: p.x - 300, z: p.z, yaw: 0, firstBreach: 99 });
      for (let i = 0; i < 400; i++) W._hit(w2, w2.hide, 900, true, w2.head);
      out.hideFloor = Math.round((w2.hp / w2.maxHp) * 100);
      out.alive2 = w2.alive;
      // Hurt: it rears (level 2); then enraged (3); killed: the stat.
      const w3 = W.spawn({ x: p.x, z: p.z + 300, yaw: 0, firstBreach: 99 });
      w3.damageCore(w3.maxHp * 0.4);
      out.l2 = w3.level;
      w3.damageCore(w3.maxHp * 0.3);
      out.l3 = w3.level;
      stats.length = 0;
      w3.damageCore(w3.maxHp);
      out.dead = { phase: w3.phase, downed: !!w3.downed, stats: stats.slice() };
    } finally {
      W.onStat = onStat;
      W.clear();
    }
    return out;
  });
  console.log(`    ${JSON.stringify(r)}`);
  assert(r.shut.throat === 0 && r.shut.vent === 0 && r.shut.core > 0 && r.shut.core < 60, `shut: armour ${JSON.stringify(r.shut)}`);
  assert(r.open.throat === 800 && r.open.core >= 800 && r.open.stunNext, `the open throat ${JSON.stringify(r.open)}`);
  assert(r.vent.state === "gone" && r.vent.stats.includes("weakPointsDown"), `a vent destroyed ${JSON.stringify(r.vent)}`);
  assert(r.stunned === 200, `stunned: double ${r.stunned}`);
  assert(r.hideFloor === 8 && r.alive2, `the hide alone can't kill it: ${r.hideFloor} %`);
  assert(r.l2 === 2 && r.l3 === 3 && r.dead.phase === "dying" && r.dead.downed && r.dead.stats.includes("wormDown"), JSON.stringify(r));
});

if (want("worm")) await browserCheck("worm: hurt, it rears up and spits acid; enraged, it leaps at a low aircraft (the jaws)", async () => {
  const r = await worm({ dist: 200, firstBreach: 2, secs: 30, until: "rear", hpFrac: 0.55, rear: true });
  console.log(`    level ${r.level}: ${fmtWorm(r)}; acid pools ${r.hz.pools}`);
  assert(r.phases.some((x) => x[1] === "rear") && r.hz.pools >= 2, `it rears and spits: ${JSON.stringify(r)}`);
  const j = await worm({ dist: 200, firstBreach: 2, secs: 30, until: "jaws", hpFrac: 0.25, air: true, alt: 45 });
  console.log(`    level ${j.level}, a jet 45 up: ${fmtWorm(j)}; jaws ${j.jawHit}, ${j.maxUp} up`);
  assert(j.jawHit && j.hurts.some((h) => h[0] >= 80 && h[2] === "v"), `the jaws on the jet: ${JSON.stringify(j)}`);
});

if (want("worm")) await browserCheck("worm: a rare roaming one: only in Survival, out of a mission, on desert or plains, never with the flag set", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__ufo;
    const H = window.__r23;
    const { BIOME } = await import("./js/biomes.js");
    const W = g.worms;
    const tr = g.world.terrain;
    const biomeAt = tr.biomeAt;
    const act = W.activity;
    const chance = W.roamChance;
    let biome = BIOME.DESERT;
    const out = {};
    const tryRoam = () => {
      W.clear();
      W.roamT = 0;
      W.update(1 / 30);
      const n = W.list.length;
      const w = W.list[0];
      const d = w ? Math.round(Math.hypot(w.head.x - g.player.position.x, w.head.z - g.player.position.z)) : 0;
      const roaming = !!w?.roaming;
      W.clear();
      return n ? `spawned ${d} away${roaming ? ", roaming" : ""}` : "none";
    };
    try {
      H.clean();
      tr.biomeAt = () => biome;
      W.activity = () => 1;
      W.roamChance = 100;
      g.testFlags.noWorm = true;
      g.setMode("survival");
      out.flag = tryRoam();
      g.testFlags.noWorm = false;
      g.setMode("creative");
      out.creative = tryRoam();
      g.setMode("survival");
      biome = BIOME.FOREST ?? BIOME.TAIGA;
      out.forest = tryRoam();
      biome = BIOME.DESERT;
      out.desert = tryRoam();
      biome = BIOME.PLAINS;
      out.plains = tryRoam();
      W.activity = () => 0;
      out.noUfos = tryRoam();
    } finally {
      tr.biomeAt = biomeAt;
      W.activity = act;
      W.roamChance = chance;
      g.testFlags.noWorm = true;
    }
    return out;
  });
  console.log(`    ${JSON.stringify(r)}`);
  assert(r.flag === "none" && r.creative === "none" && r.forest === "none" && r.noUfos === "none", JSON.stringify(r));
  assert(/spawned 3\d\d away, roaming/.test(r.desert) && /spawned/.test(r.plains), JSON.stringify(r));
});

if (want("worm")) await browserCheck("worm: the mission The Worm starts through the board's hook (the worm, the jet, a tank, the boss bar, the marker) and completes", async () => {
  await play();
  const on = await v((g) => {
    const H = window.__r23;
    H.clean();
    g.testFlags.noMissions = false;
    g.setMode("survival");
    window.__dmg = g.player.damage;
    g.player.damage = () => false;
    if (g.progress.mission) g.progress.setAuto(false);
    g.progress.auto = false;
    g.progress.next = null;
    return g.missions.enabled && g.progress.board && !g.progress.mission;
  });
  try {
    assert(on, "a Missions world, the director on");
    const id = await v((g) => g.progress.begin("worm", g.stats.world, { force: true, variant: 0 }) || g.progress.mission?.id);
    assert(id === "worm", `started: ${id}`);
    const s = await untilOn(page, (g) => {
      const w = g.worms.list[0];
      const jet = g.vehicles.active?.type === "jet" ? g.vehicles.active.jetType : null;
      const tank = g.vehicles.vehicles.some((x) => x.type === "tank" && x.missionTank);
      const bar = !document.getElementById("boss-bar").classList.contains("hidden");
      return w && jet && tank && g.missions.bossInfo && bar ? { d: Math.round(Math.hypot(w.head.x - g.player.position.x, w.head.z - g.player.position.z)), jet, boss: g.missions.bossInfo.name, note: g.missions.bossInfo.note, target: g.missions.target?.label, objective: g.missions.state?.note } : null;
    }, null, 60000);
    assert(s, `set up: ${JSON.stringify(await v((g) => ({ worms: g.worms.list.length, act: g.vehicles.active?.type, boss: g.missions.bossInfo, m: g.progress.mission?.id })))}`);
    console.log(`    The Worm: ${s.d} blocks off, an ${s.jet} called in, a tank, "${s.boss}" ${s.note}, marker "${s.target}", "${s.objective}"`);
    assert(s.jet === "f22" && s.boss === "THE WORM" && s.target === "The Worm" && /VENTS 6\/6/.test(s.note), JSON.stringify(s));
    await v((g) => {
      g.worms.list[0].die();
      return true;
    });
    const won = await untilOn(page, (g) => (g.progress.result?.id === "worm" && g.progress.result.ok ? g.progress.result : null), null, 60000);
    assert(won, `completed: ${JSON.stringify(await v((g) => ({ r: g.progress.result, obj: g.progress.objectives(g.stats.world) })))}`);
  } finally {
    await v((g) => {
      if (g.progress.mission) g.progress.setAuto(false);
      g.progress.auto = false;
      g.progress.next = null;
      g.player.damage = window.__dmg;
      g.testFlags.noMissions = true;
      g.worms.clear();
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
      return true;
    });
  }
});

// ---------- Pictures (SHOTS=dir) ----------
// The colossi, the worm and the monsters stopped mid-move, the camera set
// by hand (Creative, flying), then a few frames drawn.
const look = (from, at) =>
  v(
    (g, o) => {
      const p = g.player.position;
      g.setMode("creative");
      g.player.flying = true;
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      p.set(o.from[0], o.from[1], o.from[2]);
      g.player.velocity.set(0, 0, 0);
      const dx = o.at[0] - p.x;
      const dz = o.at[2] - p.z;
      const dy = o.at[1] - (p.y + 1.6);
      g.player.yaw = Math.atan2(-dx, -dz);
      g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      return true;
    },
    { from, at }
  );
const unfreeze = () =>
  v((g) => {
    delete g.colossi.update;
    delete g.worms.update;
    delete g.mobs.update;
    g.colossi.clear();
    g.worms.clear();
    g.mobs.clear();
    for (const j of [...g.vehicles.vehicles]) g.vehicles.remove(j);
    return true;
  });

if (SHOTS && want("shots")) await browserCheck("shots: the worm (under the ground, erupting, its mouth), each race, the colossi's attacks", async () => {
  // (Noon, stopped: the pictures in daylight.)
  await v((g) => {
    g.sky?.setHours?.(12);
    if (g.sky) g.sky.timeScale = 0;
    return true;
  });
  // The worm under the ground: the mound.
  const under = await v((g) => {
    const H = window.__r23;
    H.clean();
    const p = g.player.position;
    const P = p.clone();
    const W = g.worms;
    const w = W.spawn({ x: p.x + 260, z: p.z - 60, yaw: -Math.PI / 2, firstBreach: 99 });
    g.setMode("survival");
    for (let t = 0; t < 12; t += 1 / 30) {
      if (Math.hypot(w.head.x - P.x, w.head.z - P.z) < 45) break;
      g.player._invulnerable = 5;
      p.copy(P);
      g.player.velocity.set(0, 0, 0);
      H.step(1 / 30);
    }
    W.update = () => {};
    g.colossi.update = () => {};
    return { at: [w.head.x, H.ground(w.head.x, w.head.z), w.head.z], P: [P.x, H.ground(P.x, P.z), P.z] };
  });
  await look([under.P[0] - 30, under.P[1] + 14, under.P[2] + 40], under.at);
  await frames(12);
  await shot(page, "worm-underground");
  await unfreeze();
  // Erupting (from the side), then its mouth (from the front).
  for (const [name, when, front] of [["worm-erupting", 0.9, false], ["worm-mouth-open", 1.4, true]]) {
    const r = await v((g, o) => {
      const H = window.__r23;
      H.clean();
      const p = g.player.position;
      const P = p.clone();
      const W = g.worms;
      const w = W.spawn({ x: p.x + 200, z: p.z - 100, yaw: -Math.PI / 2, firstBreach: 1 });
      g.setMode("survival");
      for (let t = 0; t < 30; t += 1 / 30) {
        g.player._invulnerable = 5;
        g.player.health = 20;
        p.copy(P);
        g.player.velocity.set(0, 0, 0);
        H.step(1 / 30);
        if (w.phase === "breach" && w.phaseT > o.when) break;
      }
      if (W.swallow) W._spit(true);
      W.update = () => {};
      g.colossi.update = () => {};
      const h = w.head;
      const d = w.headDir;
      return { head: [h.x, h.y, h.z], from: o.front ? [h.x + d.x * 55, h.y + d.y * 55 - 1.6, h.z + d.z * 55] : [h.x + 70, Math.max(h.y - 20, H.ground(h.x + 70, h.z + 120) + 25), h.z + 120] };
    }, { when, front });
    await look(r.from, r.head);
    await frames(12);
    await shot(page, name);
    await unfreeze();
  }
  // Each race, 9 blocks in front, its weapon up.
  const keys = await v((g) => Object.keys(g.alienRaces.ALIEN_RACES));
  for (const k of keys) {
    const r = await v((g, key) => {
      const H = window.__r23;
      H.clean();
      g.setMode("creative");
      const p = g.player.position;
      const x = Math.floor(p.x) + 0.5;
      const z = Math.floor(p.z) - 8.5;
      const gy = H.ground(x, z);
      const m = g.alienRaces.spawnAlien(key, { x, y: gy, z });
      if (!m) return null;
      m.yaw = 0;
      if (m.model?.root) m.model.root.rotation.y = 0;
      g.mobs.update(1 / 30);
      g.mobs.update = () => {};
      const big = key === "golem" || key === "brute" ? 2.2 : 1;
      // (The camera over the ground where it stands: inside a hillside the player would be pushed out.)
      const cx = x + 3 * big;
      const cz = z + 7 * big;
      const cy = Math.max(gy, H.ground(cx, cz)) + 1.2 * big;
      return { at: [x, gy + 1.1 * big, z], from: [cx, cy, cz] };
    }, k);
    if (!r) {
      console.log(`    (${k}: not spawned here)`);
      continue;
    }
    await look(r.from, r.at);
    await frames(10);
    await shot(page, `race-${k}`);
    await unfreeze();
  }
  // The colossi's attacks, stopped as they come.
  for (const [name, kind, mode, keep, code, t, o] of [
    ["colossus-stomp", "strider", "foot", ["stomp"], 7, 1.9, { dist: 90 }],
    ["colossus-stomp-wave", "strider", "foot", ["stomp"], 7, 2.6, { dist: 90 }],
    ["colossus-rain", "strider", "foot", ["rain"], 10, 2.4, { dist: 220 }],
    ["colossus-grab", "weeper", "air", ["grab"], 8, 2.6, { airD: 70 }],
    ["colossus-slam", "weeper", "foot", ["slam"], 9, 1.4, { dist: 150 }],
    ["colossus-pound", "hive", "foot", ["pound"], 12, 1.1, { dist: 110 }],
    ["colossus-spit", "hive", "foot", ["spit"], 11, 1.6, { dist: 300 }],
  ]) {
    const r = await atk(kind, mode, keep, 8, { ...o, freeze: [code, t] });
    if (!r.frozen) {
      console.log(`    (${name}: not seen: ${fmtAtk(r)})`);
      await unfreeze();
      continue;
    }
    const b = r.c.body;
    const aim = r.c.aim || r.P;
    const mid = [(b[0] + aim[0]) / 2, (b[1] + aim[1]) / 2, (b[2] + aim[2]) / 2];
    // From the side, far enough to see the colossus and where it strikes.
    const side = [mid[0] + 170, Math.max(mid[1], aim[1]) + 30, mid[2] + 40];
    await look(side, mid);
    await frames(12);
    await shot(page, name);
    await unfreeze();
  }
  const files = fs.readdirSync(SHOTS).filter((f) => f.endsWith(".png"));
  console.log(`    ${files.length} pictures in ${SHOTS}`);
});

// ---------- Online ----------
if (!args.solo && want("online")) {
  const { default: express } = await import("express");
  const { ExpressPeerServer } = await import("peer");
  const PEER_PORT = PORT + 20;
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
  await browserCheck("online: the guest sees the host's worm (its phase, its health), its hits reach the host; the new races' aliens and their lobbed shots appear on the guest", async () => {
    await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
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
      g.testFlags.noWorm = true;
      g.setMode("creative");
      g.ufos.clear();
      return true;
    });
    await guest.goto(`http://127.0.0.1:${PORT}/index.html?join=${code}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
    await guest.waitForSelector("#mp-join-boot:not(.hidden)", { timeout: 30000 });
    await guest.fill("#mp-boot-nick", "Bob");
    await guest.click("#mp-boot-join");
    await guest.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
    assert(await untilOn(guest, (g) => g.mp.stateLoaded, null, 150000), "the host's state never arrived");
    await vOn(guest, noDraw);
    await playOn(guest).catch(() => {});
    await playOn(host).catch(() => {});
    // The host's worm, 250 blocks off, swimming (no target: the players in Creative).
    const wid = await vOn(host, (g) => {
      const p = g.player.position;
      const w = g.worms.spawn({ x: p.x + 250, z: p.z, yaw: 0, firstBreach: 99 });
      window.__w = w;
      return w.id;
    });
    const seen = await untilOn(guest, (g, id) => {
      const w = g.worms.byId(id);
      return w && w.puppet ? { phase: w.phase, hp: w.hp / w.maxHp, x: w.head.x, z: w.head.z } : null;
    }, wid, 30000);
    assert(seen && seen.phase === "travel" && seen.hp > 0.99, `the guest sees it: ${JSON.stringify(seen)}`);
    const moved = await untilOn(guest, (g, o) => {
      const w = g.worms.byId(o.id);
      const hw = null;
      return w && Math.hypot(w.head.x - o.x, w.head.z - o.z) > 40 ? Math.round(Math.hypot(w.head.x - o.x, w.head.z - o.z)) : null;
    }, { id: wid, x: seen.x, z: seen.z }, 30000);
    assert(moved, "it swims on the guest's side");
    // The guest's heavy hit on its hide (armour: a quarter) reaches the host.
    await vOn(guest, (g, id) => {
      const w = g.worms.byId(id);
      g.worms._hit(w, w.hide, 800, true, w.head.clone());
      return true;
    }, wid);
    const hurt = await untilOn(host, () => (window.__w.hp < window.__w.maxHp - 100 ? Math.round(window.__w.maxHp - window.__w.hp) : null), null, 20000);
    assert(hurt, "the guest's hit reaches the host");
    const bar = await untilOn(guest, (g, id) => {
      const w = g.worms.byId(id);
      return w && w.hp < w.maxHp - 100 ? Math.round(w.maxHp - w.hp) : null;
    }, wid, 20000);
    assert(bar, "the guest sees its health drop");
    // The host makes it come up (a phase change): the guest follows.
    await vOn(host, () => {
      const w = window.__w;
      w._launch(1);
      return true;
    });
    const up = await untilOn(guest, (g, id) => {
      const w = g.worms.byId(id);
      return w && (w.phase === "breach" || w.phase === "dive") && w.above ? w.phase : null;
    }, wid, 20000);
    assert(up, "the guest sees it breach");
    // A new race's alien on the host: on the guest with its kind; its lob mirrored.
    await vOn(host, (g) => {
      const p = g.player.position;
      window.__al = g.alienRaces.spawnAlien("saurian", { x: p.x + 6, y: window.__ufo.colossi.groundAt(p.x + 6, p.z), z: p.z });
      const fx = g.alienRaces.fx;
      const from = new g.THREE.Vector3(p.x + 6, window.__al.pos.y + 2, p.z);
      fx.lob(window.__al, from, null, 3, false, new g.THREE.Vector3(0, 12, 6));
      return true;
    });
    const al = await untilOn(guest, (g) => {
      const m = g.mobs.mobs.find((x) => x.kind === "alien_saurian");
      return m ? { kind: m.kind, model: !!m.model, lobs: g.alienRaces.fx.fired.lob } : null;
    }, null, 20000);
    assert(al && al.model, `the guest sees the Saurian: ${JSON.stringify(al)}`);
    const lob = await untilOn(guest, (g) => (g.alienRaces.fx.fired.lob > 0 ? g.alienRaces.fx.fired.lob : null), null, 15000);
    assert(lob, "its lob mirrored on the guest");
    // Gone on the host: gone for the guest.
    await vOn(host, (g) => {
      g.worms.clear();
      g.mobs.clear();
      return true;
    });
    const gone = await untilOn(guest, (g) => (g.worms.list.length === 0 ? "gone" : null), null, 20000);
    assert(gone, "cleared on the guest too");
    console.log(`    the guest: saw the worm swim ${moved} blocks, its hit took ${hurt} off on the host (${bar} on its bar), saw it ${up}; the Saurian (${al.kind}) and ${lob} lob`);
  });
  await guest.close();
  await host.close();
  peerHttp.close();
}

await browser.close();
server.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length ? 1 : 0);
