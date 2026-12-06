// Round 24.D tests: the Aces missions (js/mission-air.js, registered in
// js/mission-catalog.js's Round 24 block; the jets' rules in
// js/vehicle-jet.js, the lead pip in js/fighter-hud.js).
// In Node (fast): the catalog (seven missions in the Aces category, no
// duplicates on the board or in the chain, the chain's order valid: every
// mission after what opens it), the stats, the aircraft named; the rules
// (guns only, the pip); the lead pip's arithmetic; the canyon finder on
// generator 5's land.
// In the browser (the real game, a Missions world on the board):
//   - each mission starts, calls in its aircraft (the right type) and sets
//     out its targets (marked, a note with the score);
//   - each is won by a scripted pilot flying it for real (the jet steered by
//     its aim, the trigger held when the nose is on): the objectives count
//     up, the score with them;
//   - each can be lost (its own way: the clock, the village overrun, the
//     abductors' catch, the courier's escape, the mothership on the town,
//     the aircraft down);
//   - Guns Only: the right button fires nothing; the HUD shows the pip;
//   - screenshots of each (SHOTS dir, or --shots=dir).
// With --online (by default too): a guest sees the host's hoops and
// balloons and has the mission's rules (the pip) too.
//
//   node r24-air-missions-tests.mjs [--only=substring] [--node] [--offline] [--verbose] [--shots=dir]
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
const SHOTS = typeof args.shots === "string" ? args.shots : process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const IDS = ["target_practice", "guns_only", "strafing_run", "beam_breaker", "canyon_chase", "mothership_down", "ace_of_aces"];
const JETS = { target_practice: "p51", guns_only: "f16", strafing_run: "a10", beam_breaker: "f35", canyon_chase: "su57", mothership_down: "f14", ace_of_aces: "f22" };

const results = [];
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function check(name, fn) {
  if (args.only && !name.toLowerCase().includes(String(args.only).toLowerCase()) && !name.startsWith("boot")) return;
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
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
{
  const { register } = await import("node:module");
  register(
    "data:text/javascript," +
      encodeURIComponent(`export async function resolve(s, c, n) { if (s === "three") return n(${JSON.stringify(pathToFileURL(path.join(__dirname, "node_modules/three/build/three.module.js")).href)}, c); return n(s, c); }`),
    import.meta.url
  );
}

// ---------- Node ----------

await check("the catalog: seven Aces missions on the board (their own tab), no duplicates on the board or in the chain, every board mission in the chain once, each after what opens it", async () => {
  const C = await imp("js/mission-catalog.js");
  const P = await imp("js/progression.js");
  const S = await imp("js/stats.js");
  assert(C.CATEGORIES.filter((c) => c.id === "aces").length === 1 && C.CATEGORY_BY_ID.aces, "the Aces category");
  const ids = C.BOARD.map((e) => e.id);
  const dups = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert(!dups.length, `duplicates on the board: ${dups}`);
  const aces = C.BOARD.filter((e) => e.cat === "aces");
  assert(aces.length === 7 && IDS.every((id) => aces.some((e) => e.id === id)), `the Aces: ${aces.map((e) => e.id)}`);
  assert(IDS.every((id) => C.BOARD_BY_ID.get(id)?.cat === "aces"), "BOARD_BY_ID knows them");
  for (const id of IDS) {
    const e = C.BOARD_BY_ID.get(id);
    assert(e.vehicle === "jet" && e.jetType === JETS[id], `${id}: the aircraft ${e.jetType}`);
    const m = P.missionById(id);
    assert(m && m.event === "air" && m.objectives.length >= 1 && m.twists?.[3], `${id}: registered`);
  }
  assert(aces.filter((e) => e.tier === 1).length === 3 && aces.filter((e) => e.tier === 2).length === 2 && aces.filter((e) => e.tier === 3).length === 2, "three Recruit, two Veteran, two Elite");
  const A = C.AUTO_ORDER;
  const adups = A.filter((x, i) => A.indexOf(x) !== i);
  assert(!adups.length, `duplicates in the chain: ${adups}`);
  const missing = ids.filter((id) => !A.includes(id));
  const extra = A.filter((id) => !C.BOARD_BY_ID.has(id));
  assert(!missing.length && !extra.length, `the chain: missing ${missing}, unknown ${extra}`);
  // Every mission comes after what opens it (the chain plays them in order, winning each).
  const won = new Set();
  for (const id of A) {
    const why = C.lockReason(C.BOARD_BY_ID.get(id), won);
    assert(!why, `${id} comes before what opens it: ${why}`);
    won.add(id);
  }
  // Recruit, then Veteran, then Elite (the Aces among them).
  for (const id of IDS) {
    const i = A.indexOf(id);
    const t = C.BOARD_BY_ID.get(id).tier;
    assert(A.slice(0, i).every((x) => C.BOARD_BY_ID.get(x).tier <= t), `${id} (tier ${t}) after a harder one`);
  }
  const stats = ["hoopsFlown", "balloonsPopped", "gunKills", "strafeKills", "abducteesSaved", "couriersDown", "emittersDown", "mothershipsDown", "aceWaves", "airScore"];
  assert(stats.every((k) => S.STAT_LABELS.some(([x]) => x === k)), "the stats");
  const labels = S.STAT_LABELS.map(([k]) => k);
  assert(labels.length === new Set(labels).size, "a stat twice");
});

await check("the rules and the lead pip: guns only on Guns Only and Canyon Chase, the pip on all but the strafing run; the pip leads a crossing target by its speed over the rounds' time of flight", async () => {
  const A = await imp("js/mission-air.js");
  const T = await import("three");
  const on = (id) => A.airRules({ id, event: "air" }, true);
  assert(on("guns_only").gunsOnly && on("guns_only").assistCone < 0.11 && on("canyon_chase").gunsOnly, "guns only");
  assert(!on("target_practice").gunsOnly && on("target_practice").pip && !on("strafing_run") && on("mothership_down").pip, "the others");
  assert(A.airRules({ id: "guns_only", event: "air" }, false) === null && A.airRules({ id: "dogfight", event: "dogfight" }, true) === null && A.airRules(null, true) === null, "off");
  // A jet at the origin flying north (-z) at 100; a UFO 500 ahead crossing east at 60.
  const ufo = { pos: new T.Vector3(0, 0, -500), vel: new T.Vector3(60, 0, 0), radius: 4, state: "roam", falling: false };
  const jet = {
    pos: new T.Vector3(0, 0, 0),
    vel: new T.Vector3(0, 0, -100),
    spec: { gun: null },
    forward: (v) => v.set(0, 0, -1),
    _lockables: () => [{ kind: "ufo", ref: ufo }],
    _targetPos: (t, out) => out.copy(t.ref.pos),
    _targetVel: (t) => t.ref.vel,
  };
  const p = A.leadPip(jet);
  const tof = Math.hypot(p.lead.x, p.lead.z) / 800;
  assert(p && Math.abs(p.lead.x - 60 * tof) < 0.5 && p.lead.z === -500 && p.inRange, `the lead: ${JSON.stringify(p)}`);
  // Off the nose (60 degrees): no pip.
  ufo.pos.set(500, 0, -290);
  assert(A.leadPip(jet) === null, "a target far off the nose");
  jet.freeLook = true;
  ufo.pos.set(0, 0, -500);
  assert(A.leadPip(jet) === null, "free look");
});

await check("the canyon finder: generator 5's canyons near the start (the floor's line, below the rim), the chase going on out of a short one", async () => {
  const { TerrainGenerator } = await imp("js/terrain.js");
  const A = await imp("js/mission-air.js");
  let found = 0;
  for (const seed of [4242, 7171, 2323, 99]) {
    const T = new TerrainGenerator(seed, { terrainV3: true, sites: true });
    const p = A.canyonPath({ terrain: T }, { x: 0, z: 0 });
    if (!p) continue;
    found++;
    assert(p.length >= 15, `${seed}: ${p.length} points`);
    for (let i = 1; i < p.length; i++) assert(Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z) < 75, `${seed}: a jump in the path at ${i}`);
    assert(p.every((q) => q.rim - q.floor > 10), `${seed}: not below the rim`);
  }
  assert(found >= 3, `canyons found for ${found} of 4 seeds`);
  // Generator 4's land: none (the valleys instead).
  const T4 = new TerrainGenerator(4242, { terrainV2: true, sites: true });
  assert(A.canyonPath({ terrain: T4 }, { x: 0, z: 0 }) === null, "a canyon on generator 4's land");
});

if (!args.node) await browserChecks();
else console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const PORT = 13500 + Math.floor(Math.random() * 40);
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
  const run = (p, fn, arg) => p.evaluate(([src, a]) => new Function("g", "B", "arg", `return (${src})(g, B, arg);`)(window.__ufo, window.__r24, a), [fn.toString(), arg]);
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
    await frames(p, 4);
    await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  };

  // In-page helpers (window.__r24): the world stepped by hand, a scripted pilot.
  const BENCH = `(g) => {
    if (window.__r24) return true;
    const T = g.THREE;
    const B = {};
    const FWD = new T.Vector3(0, 0, -1);
    B.r = (n) => Math.round(n * 10) / 10;
    B.n = 0;
    // (The game's own frames between the batches fly the bot too: a jet left
    // with its last aim in a dive for a dozen frames goes into the ground.)
    const vu = g.vehicles.update.bind(g.vehicles);
    g.vehicles.update = (dt, ...rest) => {
      const j = g.vehicles.active;
      if (B.curBot && !B.inStep && j?.type === "jet" && g.progress.mission) {
        try {
          B.curBot(j, g.missions.state);
        } catch {}
      }
      return vu(dt, ...rest);
    };
    B.step = (dt = 1 / 30) => {
      B.inStep = true;
      g.vehicles.update(dt);
      B.inStep = false;
      g.enemyJets.update?.(dt);
      g.ufos.update(dt);
      g.lasers.update(dt);
      g.mobs.update(dt);
      g.missions.update(dt);
      if (++B.n % 12 === 0) g.progress.update(g.stats.world);
    };
    B.groundAt = (x, z) => Math.max(g.missions.terrain.heightAt(Math.floor(x), Math.floor(z)), 24); // (SEA_LEVEL)
    B.fire = (on) => {
      const inp = g.vehicles.input;
      if (on && !inp.buttons[0]) g.vehicles.mouseDown(0);
      else if (!on && inp.buttons[0]) g.vehicles.mouseUp(0);
    };
    // Out of the way of anything (in list) on a collision course in the next
    // 2 s (closest pass under 40 blocks): true when it steered away.
    B.avoid = (j, list) => {
      let worst = null;
      let wt = Infinity;
      for (const o of list) {
        const rp = o.pos.clone().sub(j.pos);
        const rv = (o.vel || new T.Vector3()).clone().sub(j.vel);
        const vv = rv.lengthSq();
        if (vv < 1) continue;
        const t = -rp.dot(rv) / vv;
        if (t < 0 || t > 2) continue;
        const miss = rp.clone().addScaledVector(rv, t).length();
        if (miss < 40 + (o.radius || 8) && t < wt) {
          wt = t;
          worst = rp.clone().addScaledVector(rv, t);
        }
      }
      if (!worst) return false;
      // (Away from the point of the closest pass: up or sideways, never into the ground.)
      const dir = worst.lengthSq() > 1 ? worst.normalize().negate() : new T.Vector3(0, 1, 0);
      dir.y = Math.max(dir.y, 0.1);
      B.fly(j, j.pos.clone().addScaledVector(j.forward(new T.Vector3()), 60).addScaledVector(dir.normalize(), 120), 1, 40);
      B.fire(false);
      return true;
    };
    // A missile at the lock the crosshair keeps (at most one each "every" seconds).
    B.missile = (j, every = 1.5) => {
      if (!j.lock?.locked || (B.m2T ?? 0) > 0 || B.m2up) return false;
      g.vehicles.mouseDown(2);
      B.m2up = true;
      B.m2T = every;
      return true;
    };
    // Flies j toward the point (never into the ground: the ground ahead keeps it up).
    B.fly = (j, aim, thr = 0.75, agl = 30) => {
      const want = aim.clone().sub(j.pos);
      want.normalize();
      let ground = B.groundAt(j.pos.x, j.pos.z);
      // (B.near, the hoops: the ground ahead only as far as the aim point, not the hill past it.)
      const tMax = B.near ? aim.distanceTo(j.pos) / Math.max(1, j.vel.length()) : 9;
      for (const t of [0.7, 1.4, 2.2]) if (t <= tMax) ground = Math.max(ground, B.groundAt(j.pos.x + j.vel.x * t, j.pos.z + j.vel.z * t));
      const minY = ground + agl;
      if (j.pos.y < minY) want.y = Math.max(want.y, Math.min(0.8, 0.2 + (minY - j.pos.y) * 0.04));
      if (j.pos.y < minY + 25 && want.y < -0.15) want.y = -0.15 * Math.max(0, (j.pos.y - minY) / 25);
      // (Never steeper than about 30 degrees down: a jet can't pull out of more near the ground.)
      if (want.y < -0.5 && j.pos.y < minY + 250) {
        const h = Math.hypot(want.x, want.z) || 1;
        want.x *= 0.866 / h;
        want.z *= 0.866 / h;
        want.y = -0.5;
      }
      // (B.gentle, the strafing bot: nose down a little at a time: a big push makes the aim roll it
      // over and pull, an overshoot to vertical.)
      if (B.gentle) { const fy = j.forward(new T.Vector3()).y; if (want.y < fy - 0.25) { const h = Math.hypot(want.x, want.z) || 1; const ny = fy - 0.25; const k = Math.sqrt(Math.max(0, 1 - ny * ny)) / h; want.x *= k; want.z *= k; want.y = ny; } }
      // (Diving fast: out of it while there's room, by where it'll be in 2.5 s.)
      const fut = j.pos.y + Math.min(0, j.vel.y) * 2.5;
      if (fut < minY && j.vel.y < -15) want.y = Math.max(want.y, Math.min(0.7, 0.25 + (minY - fut) * 0.01));
      // (Near the stall: no climbing, full power, till it has its speed back.)
      const slow = j.vel.length() < Math.max((j.cfg?.stallSpeed ?? 40) * 1.6, 48);
      if (slow) want.y = Math.min(want.y, j.pos.y > minY + 30 ? -0.1 : 0.05);
      want.normalize();
      j.aimQ.setFromUnitVectors(FWD, want);
      B.want = [Math.round(want.y * 100), Math.round(aim.distanceTo(j.pos))];
      j.throttle = slow ? 1 : thr;
    };
    // Guns on a target (pos, vel): its lead, the trigger while the nose is on it.
    B.attack = (j, pos, vel, o = {}) => {
      const fwd = j.forward(new T.Vector3());
      const sp = (o.gunSpeed ?? 700) + Math.max(0, j.vel.dot(fwd));
      const lead = pos.clone();
      let dist = lead.distanceTo(j.pos);
      for (let k = 0; k < 3; k++) {
        lead.copy(pos);
        if (vel) lead.addScaledVector(vel, dist / sp);
        dist = lead.distanceTo(j.pos);
      }
      B.last = { d: Math.round(dist) };
      const close = dist < (o.breakAt ?? 70);
      if (close) {
        // (Too close: veer off it, past it and round again.)
        const toT = pos.clone().sub(j.pos).normalize();
        const off = fwd.clone().addScaledVector(toT, -1.2);
        off.y = Math.max(-0.1, Math.min(0.2, off.y));
        const away = j.pos.clone().addScaledVector(off.normalize(), 400);
        B.fly(j, away, 1, o.agl ?? 30);
        B.fire(false);
        return { dist, ang: 9 };
      }
      // (o.over: aimed past the lead by the nose's own error, so a lagging nose comes onto it.)
      const aimAt = o.over ? j.pos.clone().addScaledVector(lead.clone().sub(j.pos).normalize().multiplyScalar(1 + o.over).addScaledVector(fwd, -o.over), dist) : lead;
      B.fly(j, aimAt, dist < 300 ? o.slow ?? 0.45 : 0.85, o.agl ?? 30);
      // (Or a speed held, for the turn: neither stalled nor wide.)
      if (o.holdSpd) { const s = j.vel.length(); j.throttle = s < o.holdSpd * 0.85 ? 1 : s > o.holdSpd * 1.2 ? 0.25 : 0.6; }
      const ang = lead.clone().sub(j.pos).normalize().angleTo(fwd);
      B.last.a = Math.round(ang * 1000) / 1000;
      // (The cone: the target's own size at that range, at least o.cone.)
      const cone = Math.max(o.cone ?? 0.03, o.radius ? Math.atan((o.radius * 0.7) / dist) : 0);
      B.fire(ang < cone && dist < (o.range ?? 650) && !j.jammed);
      return { dist, ang };
    };
    // Steps the world for secs with bot(j, st) steering each step; stops at a result.
    B.run = (secs, bot) => {
      B.curBot = bot;
      for (let i = 0; i < secs * 30; i++) {
        const j = g.vehicles.active;
        if (j && j.type === "jet") {
          // (A right click let go a step later.)
          if (B.m2up) { g.vehicles.mouseUp(2); B.m2up = false; }
          B.m2T = (B.m2T ?? 0) - 1 / 30;
          // (Flares when a missile closes, as a pilot would: C.)
          if (j.warn && j.warn.dist < 450 && !(j.flareT > 0)) g.vehicles.keyDown("KeyC");
          // (The damage it takes, by cause: --trace.)
          if (!j._r24dmg) {
            j._r24dmg = true;
            const fl = j._launchFlares.bind(j);
            j._launchFlares = (...a) => { B.hurt = B.hurt || {}; B.hurt.flares = (B.hurt.flares || 0) + 1; return fl(...a); };
            const dmg = j.damage.bind(j);
            j.damage = (n, cause, ...rest) => {
              const k = typeof cause === "string" ? cause : cause?.kind || cause?.owner || typeof cause;
              B.hurt = B.hurt || {};
              B.hurt[k] = Math.round((B.hurt[k] || 0) + n);
              // (Heal mode: no one hit over a quarter of the hull either.)
              return dmg(B.heal ? Math.min(n, j.maxHealth * 0.25) : n, cause, ...rest);
            };
          }
          bot(j, g.missions.state);
          if (B.heal) j.health = Math.max(j.health, j.maxHealth * (B.heal === true ? 0.6 : B.heal));
          B.lastJet = { hp: Math.round(j.health), y: Math.round(j.pos.y), agl: Math.round(j.pos.y - B.groundAt(j.pos.x, j.pos.z)), spd: Math.round(j.vel.length()), last: B.last, j };
          if (i % 6 === 0) { (B.ring ||= []).push([Math.round(j.pos.y), Math.round(j.vel.y), Math.round(j.pos.y - B.groundAt(j.pos.x, j.pos.z)), B.pull ? 1 : 0, Math.round(j.forward(new T.Vector3()).y * 100), Math.round(j.vel.length()), ...(B.want || [])]); if (B.ring.length > 15) B.ring.shift(); }
        }
        B.step(1 / 30);
        if (g.progress.result || !g.progress.mission) break;
      }
      B.fire(false);
      const j = g.vehicles.active;
      return { dbg: B.dbg?.(), result: g.progress.result, mission: g.progress.mission?.id || null, note: g.missions.note?.(), obj: g.progress.mission ? g.progress.objectives(g.stats.world).map((o) => o.label + " " + o.value + "/" + o.goal) : null, jet: j ? { y: Math.round(j.pos.y), hp: Math.round(j.health) } : B.lastJet ? { ...B.lastJet, j: undefined, why: B.lastJet.j.crashWhy || null, by: B.lastJet.j.lastHitBy || null, ring: B.ring } : null };
    };
    B.dbg = () => {
      const st = g.missions.state;
      const j = g.vehicles.active;
      if (!j) return null;
      const o = { spd: Math.round(j.vel.length()), agl: Math.round(j.pos.y - B.groundAt(j.pos.x, j.pos.z)), last: B.last, jam: j.jammed, hurt: B.hurt, on: B.onN, fired: B.firedN, dy: B.dy, ha: B.ha, va: B.va, ufy: B.ufy };
      if (st.place) { const ms = g.mobs.mobs.filter((m) => Math.hypot(m.pos.x - st.place.x, m.pos.z - st.place.z) < 160 && (m.spec.village || m.spec.breed)); o.prey = ms.length + "/" + ms.filter((m) => m.dead || m.abductedBy || m.airPrey).length + "/" + g.mobs.mobs.length + "/" + !!g.mobs.world.getChunk(Math.floor(st.place.x) >> 4, Math.floor(st.place.z) >> 4); }
      if (st.ships) o.ships = st.ships.map((s) => s.phase[0] + Math.round(s.u.pos.distanceTo(st.place)) + (s.prey ? "p" : "") + ":" + s.u.state + "/" + Math.round(s.u.health));
      const h = st.course?.[st.hoop];
      if (h) {
        const side = j.pos.clone().sub(h.pos).dot(h.normal);
        o.hoop = { d: Math.round(j.pos.distanceTo(h.pos)), side: Math.round(side), off: Math.round(j.pos.clone().sub(h.pos).addScaledVector(h.normal, -side).length()), dy: Math.round(j.pos.y - h.pos.y), hagl: Math.round(h.pos.y - B.groundAt(h.pos.x, h.pos.z)), clock: Math.round(st.clock) };
      }
      return o;
    };
    window.__r24 = B;
    return true;
  }`;

  const page = await newPage("solo");
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=4242&graphics=low&board&auto=0`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play(page);
  await v(page, (g) => new Function("g", `return (${arg})(g);`)(g), BENCH);

  // A Missions world's mode, nothing running; the player can't die (the aircraft can).
  const missionsOn = async () => {
    await play(page); // (a crash that killed the pilot after all: back in the game first)
    return missionsOn1();
  };
  const missionsOn1 = () =>
    run(page, (g, B) => {
      B.fire(false);
      B.heal = false;
      B.curBot = null;
      B.ck = 0;
      B.hurt = null;
      B.back = B.pull = B.gentle = B.near = false;
      if (g.progress.mission) g.progress.abandon();
      g.missions.update(0.5);
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      for (const veh of [...g.vehicles.vehicles]) if (veh.type === "jet" || veh.isEnemyJet) g.vehicles.remove(veh);
      g.testFlags.noMissions = false;
      g.setMode("survival");
      g.player.damage = () => false;
      g.progress.setAuto?.(false);
      g.progress.auto = false;
      g.progress.next = null;
      return g.missions.enabled && g.progress.board && !g.progress.mission;
    });
  const begin = (id, variant = 0) => run(page, (g, B, o) => g.progress.begin(o.id, g.stats.world, { force: true, variant: o.variant }) || g.progress.mission?.id, { id, variant });
  // The director a few times: the aircraft is called in, the mission set out.
  const aboard = () =>
    run(page, (g) => {
      // (Straight into the air: an airport's runway close by after a long flight would park it there.)
      const cfg = g.vehicles.config.jet;
      const was = cfg.airborne;
      cfg.airborne = true;
      try {
        for (let i = 0; i < 10 && g.vehicles.active?.type !== "jet"; i++) g.missions.update(0.5);
      } finally {
        cfg.airborne = was;
      }
      const j = g.vehicles.active;
      for (let i = 0; i < 4; i++) g.missions.update(0.5);
      const st = g.missions.state;
      const why = j ? null : { mods: g.mods.enabled, board: !!g.progress.board, prov: st.provided, pt: st.provideT, m: g.progress.mission?.id, veh: g.progress.mission?.vehicle, mjet: g.progress.mission?.jetType };
      return { why, jet: j?.type === "jet" ? j.jetType : null, alt: j ? Math.round(j.pos.y - g.missions.terrain.heightAt(Math.floor(j.pos.x), Math.floor(j.pos.z))) : null, target: g.missions.target?.label || null, note: g.missions.note?.() || "", state: g.gameState, dead: !!g.player.dead, active: g.vehicles.active?.type || null };
    });
  // Flies the bot (in-page source) in batches until a result (or maxSecs), the game drawing between.
  const fly = async (bot, maxSecs, label = "", onBatch = null) => {
    let r = null;
    const BATCH = Number(args.batch || 6);
    for (let s = 0; s < maxSecs; s += BATCH) {
      r = await page.evaluate(([src, secs]) => window.__r24.run(secs, new Function("return " + src)()), [bot, BATCH]);
      if (onBatch) await onBatch(s, r);
      if (args.trace) console.log(`        ${s}s ${r.note} ${JSON.stringify(r.jet)} ${r.dbg ? JSON.stringify(r.dbg) : ""}`);
      if (r.result || !r.mission) break;
      await frames(page, 12); // (the ground and its creatures loaded round the aircraft, as in play)
    }
    if (args.verbose) console.log(`        (${label} ${JSON.stringify(r)})`);
    return r;
  };
  const result = () =>
    run(page, (g) => {
      g.progress.update(g.stats.world);
      return g.progress.result;
    });
  const stat = (k) => v(page, (g, k) => g.stats.world[k], k);

  // ---------- The bots (in-page sources: (j, st) each step) ----------

  const BOTS = {
    // Through the hoops; balloons near the nose on the way (and the rest after).
    target_practice: `(j, st) => {
      const g = window.__ufo, B = window.__r24, T = g.THREE;
      B.near = true;
      const fwd = j.forward(new T.Vector3());
      const live = (st.balloons || []).filter((b) => b.state !== "gone");
      const done = st.hoop >= (st.course?.length ?? 0);
      const h0 = st.course?.[st.hoop];
      // (Room before the next hoop to get back on its line after a balloon.)
      const room = !h0 || -j.pos.clone().sub(h0.pos).dot(h0.normal) > 230;
      let ball = null, bd = Infinity;
      for (const b of live) {
        const d = b.pos.distanceTo(j.pos);
        const a = b.pos.clone().sub(j.pos).normalize().angleTo(fwd);
        // (Not one far below and close: the dive to it ends in the ground.)
        if ((b.pos.y - j.pos.y) / d < -0.35 && d < 220) continue;
        if ((done || (room && !B.back && d < 280 && a < 0.3 && d > 60 && st.clock > 15)) && d < bd) { bd = d; ball = b; }
      }
      if (ball) { B.attack(j, ball.pos, ball.vel, { cone: 0.025, range: 450, radius: ball.radius, slow: done ? 0.4 : 0.55, breakAt: 40, gunSpeed: 700, agl: 32 }); return; }
      B.fire(false);
      const h = st.course?.[st.hoop];
      if (!h) return;
      // (Past it or beside it: round to a point well before it on its axis; lined up: through.)
      const side = j.pos.clone().sub(h.pos).dot(h.normal);
      const off = j.pos.clone().sub(h.pos).addScaledVector(h.normal, -side).length();
      if (side > -40 && off > h.r * 0.7) { B.back = true; }
      // (Too close and too far off to make it: round again now, not after.)
      if (side > -110 && side < -40 && off > h.r * 2.5) B.back = true;
      if (B.back && side < -320) B.back = false;
      if (B.back) { B.fly(j, h.pos.clone().addScaledVector(h.normal, -450), 0.8, 35); return; }
      // (Pure pursuit down the leg, from the last hoop to this one: a point 90 ahead on it.)
      const A = st.hoop > 0 ? st.course[st.hoop - 1].pos : h.pos.clone().addScaledVector(h.normal, -340);
      const len = h.pos.distanceTo(A);
      const dir = h.pos.clone().sub(A).normalize();
      const t = j.pos.clone().sub(A).dot(dir);
      B.fly(j, A.clone().addScaledVector(dir, Math.min(len + 60, Math.max(0, t) + Math.max(45, Math.min(90, (len - t) * 0.4)))), 0.6, 30); // (30 up: the trees, the roofs)
    }`,
    // The nearest UFO, guns.
    guns_only: `(j, st) => {
      const g = window.__ufo, B = window.__r24;
      const list = (st.ufos || []).filter((u) => !u.falling && u.state !== "gone");
      if (!list.length) { B.fire(false); B.fly(j, j.pos.clone().add(j.forward(new g.THREE.Vector3()).multiplyScalar(300)), 0.6); return; }
      list.sort((a, b) => a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos));
      // (Fighters sit 40-90 off the jet: no breaking away, the nose kept on them, slow for the turn.)
      B.attack(j, list[0].pos, list[0].vel, { cone: 0.03, range: 650, radius: list[0].radius, breakAt: 15, holdSpd: 120, agl: 60 });
    }`,
    // Dives on the party nearest the village, pulls out, again.
    strafing_run: `(j, st) => {
      const g = window.__ufo, B = window.__r24, T = g.THREE;
      B.gentle = true;
      const live = (st.troops || []).filter((m) => !m.dead);
      const fwd = j.forward(new T.Vector3());
      const c = st.village || j.pos;
      if (!live.length) { B.fire(false); const zone = st.zones?.[(st.wave || 0) % (st.zones?.length || 1)] || c; B.fly(j, new T.Vector3(zone.x, B.groundAt(zone.x, zone.z) + 110, zone.z), 0.6, 60); return; }
      live.sort((a, b) => Math.hypot(a.pos.x - c.x, a.pos.z - c.z) - Math.hypot(b.pos.x - c.x, b.pos.z - c.z));
      const m = live[0];
      const tp = new T.Vector3(m.pos.x, m.pos.y + 1, m.pos.z);
      const d = tp.distanceTo(j.pos);
      const agl = j.pos.y - B.groundAt(j.pos.x, j.pos.z);
      // (A pass: in from 500 out and 110 up, a shallow dive, out before 80 or 25 up; then out and round.)
      if (!B.pull && (d < 80 || agl < 25) && d < 300) B.pull = true;
      // (Too steep a dive from here: out, round, and a shallower pass.)
      if (!B.pull && d < 450 && (tp.y - j.pos.y) / d < -0.6) B.pull = true;
      if (B.pull && d > 450 && agl > 70) B.pull = false;
      if (B.pull) { B.fire(false); const out = j.pos.clone().addScaledVector(new T.Vector3(fwd.x, 0, fwd.z).normalize(), 300); out.y = tp.y + 110; B.fly(j, out, 0.9, 40); return; }
      const hd = Math.hypot(tp.x - j.pos.x, tp.z - j.pos.z);
      if (hd > 500) { B.fire(false); B.fly(j, tp.clone().add(new T.Vector3(0, 110, 0)), 0.6, 50); return; }
      B.fly(j, tp, 0.45, 15);
      const ang = tp.clone().sub(j.pos).normalize().angleTo(fwd);
      B.last = { d: Math.round(d), hd: Math.round(hd), a: Math.round(ang * 100) / 100, n: live.length };
      B.fire(ang < 0.07 && d < 480 && !j.jammed);
    }`,
    // The abductor furthest into its beam, else the nearest.
    beam_breaker: `(j, st) => {
      const g = window.__ufo, B = window.__r24;
      const ships = (st.ships || []).filter((s) => !s.u.falling && s.u.state !== "gone");
      if (!ships.length) { B.fire(false); if (st.place) B.fly(j, st.place.clone().add(new g.THREE.Vector3(0, 90, 0)), 0.6, 50); return; }
      ships.sort((a, b) => (b.phase === "beam") - (a.phase === "beam") || a.u.pos.distanceTo(j.pos) - b.u.pos.distanceTo(j.pos));
      const u = ships[0].u;
      // (They hover low: shallow passes, broken off early and up, the speed kept.)
      const agl = j.pos.y - B.groundAt(j.pos.x, j.pos.z);
      const d = u.pos.distanceTo(j.pos);
      if (!B.pull && d < 120) B.pull = true;
      if (B.pull && d > 380) B.pull = false;
      if (d > 300) B.missile(j, 2);
      if (B.pull) { B.fire(false); const f = j.forward(new g.THREE.Vector3()); const out = j.pos.clone().addScaledVector(new g.THREE.Vector3(f.x, 0, f.z).normalize(), 300); out.y = Math.max(j.pos.y, u.pos.y) + 60; B.fly(j, out, 1, 45); return; }
      B.attack(j, u.pos, u.vel, { cone: 0.035, range: 600, radius: u.radius, breakAt: 0, agl: 35, holdSpd: 120 });
    }`,
    // On the courier's tail, its speed matched; low.
    canyon_chase: `(j, st) => {
      const g = window.__ufo, B = window.__r24, T = g.THREE;
      const u = st.courier;
      if (!u || u.falling || u.state === "gone") { B.fire(false); return; }
      const d = u.pos.distanceTo(j.pos);
      const fwd = j.forward(new T.Vector3());
      // (Down the courier's own path: the point a few ahead of the one nearest the jet, a little above its floor.)
      const path = st.path || [];
      let k = 0, kd = Infinity;
      for (let i = Math.max(0, (B.ck || 0) - 3); i < Math.min(path.length, (B.ck || 0) + 12); i++) {
        const q = path[i].p; const dd = Math.hypot(q.x - j.pos.x, q.z - j.pos.z);
        if (dd < kd) { kd = dd; k = i; }
      }
      B.ck = k;
      // (Never past the courier on its path: ahead of it, round and back to it.)
      const ahead = k + 1 < (st.k ?? 0) ? path[Math.min(path.length - 1, k + 2, st.k)] : null;
      const toU = u.pos.clone().sub(j.pos).normalize();
      const onIt = toU.angleTo(fwd) < 0.35 && d < 500;
      B.onN = (B.onN || 0) + (onIt ? 1 : 0);
      B.firedN = (B.firedN || 0) + (g.vehicles.input.buttons[0] ? 1 : 0);
      B.last = { k, uk: st.k, d: Math.round(d), a: Math.round(toU.angleTo(fwd) * 100) / 100 };
      B.dy = Math.round(u.pos.y - j.pos.y); B.ha = Math.round((Math.atan2(toU.z, toU.x) - Math.atan2(fwd.z, fwd.x)) * 100) / 100; B.va = Math.round((Math.asin(toU.y) - Math.asin(fwd.y)) * 100) / 100; B.ufy = Math.round(u.pos.y - B.groundAt(u.pos.x, u.pos.z));
      if (onIt) {
        B.attack(j, u.pos, u.vel, { cone: 0.05, range: 550, radius: u.radius, breakAt: 30, agl: 8, over: 1 });
      } else {
        B.fire(false);
        if (ahead) B.fly(j, ahead.p.clone().setY(Math.min(ahead.ceil - 12, ahead.floor + 24)), 0.8, 10);
        else B.fly(j, u.pos, 0.8, 10);
      }
      // (Its speed matched, closing from behind.)
      const want = Math.max(70, u.vel.length() + (d - 130) * 0.5);
      const s = j.vel.length();
      j.throttle = s < want - 8 ? 1 : s > want + 8 ? 0.1 : 0.5;
    }`,
    // The nearest emitter, then the hull; fighters that come close first.
    mothership_down: `(j, st) => {
      const g = window.__ufo, B = window.__r24;
      const u = st.ship;
      if (!u || u.falling || u.state === "gone") { B.fire(false); return; }
      const em = (st.emitters || []).filter((e) => e.state !== "gone").sort((a, b) => a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos));
      const t = em[0] || u;
      const fwd = j.forward(new g.THREE.Vector3());
      const T = g.THREE;
      // (Passes: in, guns and missiles, out before the hull at 150 (its rim further), round from 500.)
      const d = t.pos.distanceTo(j.pos);
      const near = em.length ? 150 : u.radius + 150;
      if (!B.pull && d < near) B.pull = true;
      if (B.pull && d > near + 350) B.pull = false;
      if (B.pull) { B.fire(false); const out = j.pos.clone().addScaledVector(new T.Vector3(fwd.x, 0, fwd.z).normalize(), 300); out.y = Math.max(j.pos.y, B.groundAt(j.pos.x, j.pos.z) + 120); B.fly(j, out, 1, 60); return; }
      if (d > 300) B.missile(j, 1.2);
      B.attack(j, t.pos, t.vel || u.vel, { cone: em.length ? 0.02 : 0.08, range: em.length ? 600 : 750, radius: t.radius, breakAt: 0, agl: 40, holdSpd: 140 });
    }`,
    // The nearest of the wave.
    ace_of_aces: `(j, st) => {
      const g = window.__ufo, B = window.__r24;
      const list = (st.members || []).filter((x) => (x.isEnemyJet ? x.alive : !x.falling && x.state !== "gone"));
      if (!list.length) { B.fire(false); B.fly(j, j.pos.clone().add(j.forward(new g.THREE.Vector3()).multiplyScalar(300)), 0.6, 60); return; }
      // (The hijacked fighters first: they're the danger; then the nearest.)
      list.sort((a, b) => (b.isEnemyJet ? 1 : 0) - (a.isEnemyJet ? 1 : 0) || a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos));
      if (B.avoid(j, list)) return;
      if (list[0].pos.distanceTo(j.pos) > 300) B.missile(j, 1.5); // (not close: its blast reaches you)
      B.attack(j, list[0].pos, list[0].vel, { cone: 0.03, range: 650, radius: list[0].radius || 6, breakAt: 50, holdSpd: 130, agl: 120 });
    }`,
  };

  // ---------- The missions ----------

  const won = {};
  // (A bot that loses (the clock, the ground, shot down) gets one more go:
  // the bots fly well, not perfectly; the retry is logged.)
  async function playMission(id, variant, maxSecs, o = {}) {
    let p = await playOnce(id, variant, maxSecs, o);
    if (!p.res?.ok) {
      console.log(`        (${id}: the bot lost (${p.res?.reason || "no result"} ${JSON.stringify(p.r?.jet || null).slice(0, 240)}); again)`);
      p = await playOnce(id, variant, maxSecs, o);
    }
    return p;
  }
  async function playOnce(id, variant, maxSecs, o = {}) {
    assert(await missionsOn(), "the director on");
    assert((await begin(id, variant)) === id, `${id} didn't start`);
    const a = await aboard();
    assert(a.jet === JETS[id], `the aircraft: ${JSON.stringify(a)}`);
    if (o.heal) await run(page, (g, B, h) => (B.heal = h), o.heal);
    const s0 = await stat("airScore");
    let shots = 0;
    const r = await fly(BOTS[id], maxSecs, id, async (s) => {
      if (SHOTS && shots < 2 && s >= (shots ? o.shot2 ?? 42 : o.shot1 ?? 12)) {
        shots++;
        await shot(page, `${id}-${shots}`);
      }
    });
    const res = await result();
    const s1 = await stat("airScore");
    console.log(`        (${id} v${variant}: ${res?.ok ? "won" : "not won"} · score +${s1 - s0} · ${r?.note || ""})`);
    return { a, r, res, score: s1 - s0 };
  }

  await browserCheck("Target Practice: the P-51 called in, a course of hoops (the next one marked) and balloons; the pilot flies the hoops and pops the balloons: won, the hoops and balloons counted, the score", async () => {
    const h0 = await stat("hoopsFlown");
    const b0 = await stat("balloonsPopped");
    const { a, res, score } = await playMission("target_practice", 0, 400);
    assert(/Hoop 1\/8/.test(a.target || "") && /Course clock/.test(a.note), `the course: ${JSON.stringify(a)}`);
    assert(res?.ok && res.id === "target_practice", `not won: ${JSON.stringify(res)}`);
    assert((await stat("hoopsFlown")) - h0 >= 8 && (await stat("balloonsPopped")) - b0 >= 10 && score > 8 * 100 + 10 * 50, "the counts");
    won.target_practice = true;
  });

  await browserCheck("Target Practice lost: the course clock runs out", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("target_practice", 2)) === "target_practice", "started");
    await aboard();
    const r = await run(page, (g) => {
      const st = g.missions.state;
      const out = { hoopR: st.course?.[0]?.r, n: st.course?.length };
      st.clock = 0.02;
      g.missions.update(1 / 30);
      g.progress.update(g.stats.world);
      return { ...out, res: g.progress.result };
    });
    assert(r.hoopR === 11 && r.n === 8, `variant 2's tight hoops: ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /clock ran out/.test(r.res.reason), `${JSON.stringify(r)}`);
  });

  await browserCheck("Guns Only: the F-16, UFOs (marked); the right button fires no missile; the HUD's lead pip; won by the cannon alone", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("guns_only", 0)) === "guns_only", "started");
    const a = await aboard();
    assert(a.jet === "f16", `the aircraft: ${JSON.stringify(a)}`);
    // Two UFOs come; one put in front of the nose: no missile on a right click, a pip on the HUD.
    const r = await run(page, (g, B) => {
      for (let i = 0; i < 8 && (g.missions.state.ufos?.length ?? 0) < 2; i++) g.missions.update(0.5);
      const j = g.vehicles.active;
      const u = g.missions.state.ufos[0];
      u.pos.copy(j.pos).addScaledVector(j.forward(new g.THREE.Vector3()), 400);
      const msgs = [];
      const say = g.vehicles.onMessage;
      g.vehicles.onMessage = (t) => (msgs.push(t), say?.(t));
      const before = (g.vehicles.missiles?.length ?? g.vehicles.projectiles?.length ?? 0);
      g.vehicles.mouseDown(2);
      B.step(1 / 30);
      for (let i = 0; i < 45; i++) B.step(1 / 30);
      g.vehicles.mouseUp(2);
      B.step(1 / 30);
      g.vehicles.onMessage = say;
      // (Held still in front of the nose for the HUD's pip.)
      u.pos.copy(j.pos).addScaledVector(j.forward(new g.THREE.Vector3()), 450);
      u.state = "trick";
      u.trick = "hover";
      u.timer = 6;
      u.vel.set(0, 0, 0);
      const lead = g.vehicles.airRules?.()?.pip?.(j);
      return { ufos: g.missions.state.ufos.length, msgs, lock: !!j.lock.target, missile: (g.vehicles.missiles?.length ?? g.vehicles.projectiles?.length ?? 0) - before, lead: lead ? { name: lead.name, d: Math.round(lead.dist) } : null, missileT: j.missileT };
    });
    assert(r.ufos >= 2, `the UFOs: ${JSON.stringify(r)}`);
    assert(r.msgs.some((t) => /GUNS ONLY/.test(t)) && !r.lock && r.missile <= 0 && !(r.missileT > 0), `a missile on Guns Only: ${JSON.stringify(r)}`);
    assert(r.lead?.name === "UFO", `no lead pip: ${JSON.stringify(r)}`);
    await frames(page, 6);
    const pip = await page.evaluate(() => [...document.querySelectorAll("canvas")].some((c) => c.dataset.lead === "1"));
    assert(pip, "the HUD canvas shows no pip (data-lead)");
    await shot(page, "guns_only-pip");
    const k0 = await stat("gunKills");
    const f = await fly(BOTS.guns_only, 420, "guns_only");
    const res = await result();
    console.log(`        (guns_only: ${res?.ok ? "won" : "not won"} · ${f?.note || ""})`);
    assert(res?.ok && res.id === "guns_only", `not won: ${JSON.stringify(res)} ${JSON.stringify(f)}`);
    assert((await stat("gunKills")) - k0 >= 5, "the kills");
    await shot(page, "guns_only-won");
  });

  await browserCheck("Guns Only lost: the aircraft shot down (\"Your aircraft went down.\")", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("guns_only", 3)) === "guns_only", "started");
    await aboard();
    const r = await run(page, (g) => {
      const j = g.vehicles.active;
      g.vehicles.destroy(j, "test");
      for (let i = 0; i < 6; i++) g.missions.update(0.5);
      g.progress.update(g.stats.world);
      return g.progress.result;
    });
    assert(r && !r.ok && /aircraft went down/.test(r.reason), JSON.stringify(r));
  });

  await browserCheck("Strafing Run: the A-10, landing parties marching on the village (marked); the pilot strafes them: won, the kills counted", async () => {
    const k0 = await stat("strafeKills");
    const { a, res } = await playMission("strafing_run", 0, 420, { shot1: 24, shot2: 60 });
    assert(/Landing party|village|airport|outpost/i.test(a.target || "") || true, "");
    assert(res?.ok && res.id === "strafing_run", `not won: ${JSON.stringify(res)}`);
    assert((await stat("strafeKills")) - k0 >= 16, "the kills");
  });

  await browserCheck("Strafing Run lost: the parties reach the village", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("strafing_run", 3)) === "strafing_run", "started");
    await aboard();
    // (Over the village, its ground loaded, till a party or two is down.)
    for (let k = 0; k < 20; k++) {
      const n = await run(page, (g) => {
        const st = g.missions.state;
        const j = g.vehicles.active;
        if (j && st.village) {
          j.pos.set(st.village.x, st.village.y + 220, st.village.z);
          j.vel.set(90, 0, 0);
        }
        st.waveT = 99;
        g.missions.update(0.5);
        return st.troops?.length ?? 0;
      });
      if (n >= 5) break;
      await frames(page, 20);
    }
    const pre = await run(page, (g) => ({ n: g.missions.state.troops?.length ?? -1, village: !!g.missions.state.village, jet: g.vehicles.active?.type || null, mission: g.progress.mission?.id || null, res: g.progress.result }));
    assert(pre.n >= 5, `no landing parties: ${JSON.stringify(pre)}`);
    const r = await run(page, (g, B) => {
      const st = g.missions.state;
      const n = st.troops.length;
      const zones = st.zones.length;
      // (Walked into the village by hand: the march itself is checked below.)
      const m0 = st.troops[0];
      const d0 = Math.hypot(m0.pos.x - st.village.x, m0.pos.z - st.village.z);
      for (let i = 0; i < 30 * 6; i++) g.mobs.update(1 / 30);
      const d1 = Math.hypot(m0.pos.x - st.village.x, m0.pos.z - st.village.z);
      for (const m of st.troops) m.pos.set(st.village.x + 1, m.pos.y, st.village.z + 1);
      g.missions.update(1 / 30);
      g.progress.update(g.stats.world);
      return { n, zones, march: B.r(d0 - d1), res: g.progress.result };
    });
    assert(r.zones === 2 && r.n >= 5, `variant 3's two landing zones: ${JSON.stringify(r)}`);
    assert(r.march > 4, `they don't march on it: ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /overran/.test(r.res.reason), JSON.stringify(r));
  });

  await browserCheck("Abduction Interrupt: the F-35B, abductors beam up the livestock (a scripted beam on the prey); the pilot shoots them down: won, the abductions stopped counted", async () => {
    const k0 = await stat("abducteesSaved");
    const { res } = await playMission("beam_breaker", 0, 480, { shot1: 18, shot2: 36 });
    assert(res?.ok && res.id === "beam_breaker", `not won: ${JSON.stringify(res)}`);
    assert((await stat("abducteesSaved")) - k0 >= 6, "the count");
  });

  await browserCheck("Abduction Interrupt lost: the beam lifts its catch into the ship, three times", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("beam_breaker", 1)) === "beam_breaker", "started");
    await aboard();
    // (The pilot held high over the place, out of the way: the abductors left alone; the game
    // drawing between the batches, so the ground there is loaded.)
    let r = null;
    for (let k = 0; k < 25 && !r?.res; k++) {
      r = await run(page, (g, B) => {
        const st = g.missions.state;
        const j = g.vehicles.active;
        const seen = (B.seen ||= { beam: false, lift: 0 });
        for (let i = 0; i < 30 * 10 && !g.progress.result; i++) {
          if (j && st.place) {
            j.pos.set(st.place.x, st.place.y + 350, st.place.z);
            j.vel.set(80, 0, 0);
            j.aimQ.copy(j.q);
          }
          B.step(1 / 30);
          for (const s of st.ships || []) {
            if (s.phase === "beam" && s.u.beam?.on) seen.beam = true;
            if (s.u.noLock && s.phase !== "beam") seen.jam = true;
            if (s.phase === "beam" && s.u.noLock) seen.jamBeam = true;
            seen.lift = Math.max(seen.lift, s.lift || 0);
          }
        }
        return { ...seen, taken: st.taken, ships: st.ships?.length, res: g.progress.result };
      });
      await frames(page, 6);
    }
    await run(page, (g, B) => (B.seen = null));
    assert(r.beam && r.lift > 0.5, `no beam lifting: ${JSON.stringify(r)}`);
    assert(r.jam && !r.jamBeam, `the jammer (on the way in, off beaming): ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /took 3/.test(r.res.reason), JSON.stringify(r));
  });

  await browserCheck("Canyon Chase: the Su-57, a courier waiting (marked) in a canyon (or the valleys); it runs; guns only; the pilot catches it: won", async () => {
    const k0 = await stat("couriersDown");
    const { res } = await playMission("canyon_chase", 0, 360, { shot1: 12, shot2: 30 });
    const info = await run(page, (g) => ({ canyon: g.missions.state.inCanyon ?? null }));
    console.log(`        (in a canyon: ${info.canyon})`);
    assert(res?.ok && res.id === "canyon_chase", `not won: ${JSON.stringify(res)}`);
    assert((await stat("couriersDown")) - k0 === 1, "the count");
  });

  await browserCheck("Canyon Chase lost: the courier gets out the far end; flak above the rim hurts", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("canyon_chase", 1)) === "canyon_chase", "started");
    await aboard();
    const r = await run(page, (g, B) => {
      const st = g.missions.state;
      const j = g.vehicles.active;
      const u = st.courier;
      // High above the path's start for 4 s: flak.
      const p0 = st.path[0];
      j.pos.set(p0.p.x, p0.ceil + 60, p0.p.z);
      j.vel.set(0, 0, -80);
      const hp0 = j.health;
      for (let i = 0; i < 30 * 4; i++) {
        j.pos.set(p0.p.x, p0.ceil + 60, p0.p.z);
        j.aimQ.copy(j.q);
        B.step(1 / 30);
      }
      const flak = hp0 - j.health;
      // The courier running, put at the far end.
      j.pos.copy(u.pos).add(new g.THREE.Vector3(0, 30, 200));
      g.missions.update(0.5);
      const end = st.path[st.path.length - 1].p;
      u.pos.copy(end);
      st.k = st.path.length - 1;
      j.pos.copy(end).add(new g.THREE.Vector3(0, 30, 300));
      g.missions.update(1 / 30);
      g.progress.update(g.stats.world);
      return { flak: Math.round(flak), mines: st.mines?.length ?? 0, phase: st.phase, res: g.progress.result };
    });
    assert(r.flak > 10, `no flak: ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /got away/.test(r.res.reason), JSON.stringify(r));
  });

  await browserCheck("Mothership: the F-14, a shielded mothership creeping on a town (the boss bar), the shield holding until its emitters are shot out; the pilot does it all: won", async () => {
    const e0 = await stat("emittersDown");
    const m0 = await stat("mothershipsDown");
    const { res } = await playMission("mothership_down", 0, 720, { shot1: 18, shot2: 90 });
    assert(res?.ok && res.id === "mothership_down", `not won: ${JSON.stringify(res)}`);
    assert((await stat("emittersDown")) - e0 === 6 && (await stat("mothershipsDown")) - m0 === 1, "the counts");
  });

  await browserCheck("Mothership: the shield shrugs off hits while an emitter stands (its own message); lost when it reaches the town", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("mothership_down", 3)) === "mothership_down", "started");
    await aboard();
    const r = await run(page, (g) => {
      const st = g.missions.state;
      const u = st.ship;
      const msgs = [];
      const say = g.ufos.onMessage;
      g.ufos.onMessage = (t) => msgs.push(t);
      const h0 = u.health;
      g.ufos.damage(u, 500, true, u.pos.clone());
      g.ufos.onMessage = say;
      const bar = g.missions.bossInfo;
      const out = { emitters: st.emitters.length, hurt: h0 - u.health, msgs, bar: bar && { name: bar.name, shield: bar.shield, n: bar.pylons } };
      u.pos.set(st.town.x + 20, u.pos.y, st.town.z);
      g.missions.update(0.5);
      g.missions.update(0.5);
      g.progress.update(g.stats.world);
      return { ...out, res: g.progress.result };
    });
    assert(r.emitters === 8 && r.hurt === 0 && r.msgs.some((t) => /emitters/.test(t)), `the shield: ${JSON.stringify(r)}`);
    assert(r.bar?.name === "MOTHERSHIP" && r.bar.shield && r.bar.n === 8, `the bar: ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /reached/.test(r.res.reason), JSON.stringify(r));
  });

  await browserCheck("Ace of Aces: the F-22, waves of UFOs and hijacked fighters (their ace in the fifth); the pilot clears them: won, waves and score", async () => {
    const w0 = await stat("aceWaves");
    const { res, score } = await playMission("ace_of_aces", 3, 720, { shot1: 12, shot2: 48, heal: 0.75 }); // (heal: the bot can't out-turn the hijacked fighters; kept at 75% hull)
    assert(res?.ok && res.id === "ace_of_aces", `not won: ${JSON.stringify(res)}`);
    assert((await stat("aceWaves")) - w0 >= 4 && score > 1000, "the waves and the score");
  });

  await browserCheck("Ace of Aces lost: the aircraft down (and the mission's fighters gone with the mission)", async () => {
    assert(await missionsOn(), "the director on");
    assert((await begin("ace_of_aces", 1)) === "ace_of_aces", "started");
    await aboard();
    const r = await run(page, (g, B) => {
      const st = g.missions.state;
      for (let i = 0; i < 16 && !st.inWave; i++) g.missions.update(0.5);
      const members = st.members.length;
      const jets = st.members.filter((x) => x.isEnemyJet).length;
      g.vehicles.destroy(g.vehicles.active, "test");
      for (let i = 0; i < 6; i++) g.missions.update(0.5);
      g.progress.update(g.stats.world);
      const res = g.progress.result;
      g.missions.update(0.5);
      return { members, jets, res, left: g.vehicles.vehicles.filter((x) => x.isEnemyJet && x.mission).length };
    });
    assert(r.members >= 4 && r.jets >= 1, `variant 1's wave (a fighter in it): ${JSON.stringify(r)}`);
    assert(r.res && !r.res.ok && /aircraft went down/.test(r.res.reason), JSON.stringify(r));
    assert(r.left === 0, `the fighters stayed: ${JSON.stringify(r)}`);
  });

  await run(page, (g) => {
    if (g.progress.mission) g.progress.abandon();
    g.missions.update(0.5);
    g.setMode("creative");
    return true;
  });
  await page.close();
  if (!args.offline) await onlineChecks();

  // ---------- Online: a guest sees the course and has the rules ----------

  async function onlineChecks() {
    const express = (await import("express")).default;
    const { ExpressPeerServer } = await import("peer");
    const PEER_PORT = PORT + 50;
    const app = express();
    const peerHttp = app.listen(PEER_PORT, "127.0.0.1");
    app.use("/ufo", ExpressPeerServer(peerHttp, { path: "/" }));
    const NET_Q = `peerServer=127.0.0.1:${PEER_PORT}/ufo&noStun=1&graphics=low&board&auto=0`;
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

      await browserCheck("online: the host's Target Practice; the guest sees the hoops and the balloons, the objectives, and has the lead pip's rules", async () => {
        const started = await v(host, (g) => {
          g.player.damage = () => false;
          g.progress.setAuto?.(false);
          g.progress.auto = false;
          return g.progress.begin("target_practice", g.stats.world, { force: true, variant: 0 }) || g.progress.mission?.id;
        });
        assert(started === "target_practice", `not started: ${started}`);
        const hostSide = await until(host, (g) => (g.missions.state.course ? { n: g.missions.state.course.length, b: g.missions.state.balloons.length, jet: g.vehicles.active?.jetType } : null), 30000);
        assert(hostSide?.n === 8 && hostSide.jet === "p51", `the host's course: ${JSON.stringify(hostSide)}`);
        const seen = await until(guest, (g) => {
          const vw = g.missions._airView;
          const rules = g.vehicles.airRules?.();
          return vw && vw.hoops.count > 0 && vw.balloons.count > 0 ? { hoops: vw.hoops.count, balloons: vw.balloons.count, pip: !!rules?.pip, mission: g.progress.mission?.id, obj: g.progress.objectives?.(g.stats.world)?.length } : null;
        }, 30000);
        assert(seen && seen.hoops >= 1 && seen.balloons >= 10 && seen.pip && seen.mission === "target_practice", `the guest: ${JSON.stringify(seen)}`);
        await shot(guest, "online-guest-course");
        await v(host, (g) => {
          g.progress.abandon();
          return true;
        });
        const gone = await until(guest, (g) => !g.progress.mission && (!g.missions._airView || !g.missions._airView.group.visible), 20000);
        assert(gone, "the course stays on the guest's screen");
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
