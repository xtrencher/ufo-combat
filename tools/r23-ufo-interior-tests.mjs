// Round 23, track G: swallowed by a UFO (js/ufo-interior.js, the level
// js/ufo-interior-level.js, the look js/ufo-interior-scene.js, the crew
// js/ufo-interior-crew.js); Round 24.A: PROTECT NORI, a hard level
// (js/ufo-interior-mission.js: Nori, the pickups, the loaned weapons, the
// bridge's floor grid).
// Node: the pocket dimension's generator (the floors, the walls, the
// windows; worker-safe), the registry's entry (never saved); the stages
// (a checkpoint each, the hostiles ramping up, every race in the mix).
// In the browser:
// - the dice: about 35% of abductions in Survival, never in a world's first
//   minutes, never in Creative, the "Swallowed by a UFO" setting (always /
//   never) and the tests' one-shot override;
// - the abduction hook: the player isn't killed, wakes inside (the white,
//   the blur, held on the table), Nori on the next table (always: also when
//   she wasn't with the player), the PROTECT NORI panel (her health bar);
// - the crew fight for real: a short stunned wake-up, then they shoot with
//   their races' real weapons, for real damage, at the player AND at Nori;
// - failing: Nori down -> a dramatic beat -> the stage's checkpoint (both
//   whole, its crew afresh, nothing of the player's lost); the player
//   "down" the same (no death, no dropped things);
// - a medkit heals Nori (H by her); the pickups;
// - a competent run (a scripted player: god mode for the player, NOT for
//   Nori): every stage cleared, the waves ramping up, the captain's phases
//   (shields, his crew called in, the floor grid, enraged, pleading), F at
//   the console;
// - the ending: the Overworld where it happened, flying a UFO (the player's,
//   kept), Nori aboard; the loaned weapons back to the ship;
// - the gravity hall's field (a long fall: no damage) and lift;
// - a save inside: on the ground where it happened ("was it a dream?" on the
//   next load, no loaned weapons left); dying inside another way (a pierce):
//   the normal respawn, the level over, dropped things back on Earth;
// - online (--solo skips): a guest swallowed: the host sees them vanish
//   (another dimension), then flying the saucer; the host's game goes on.
//
//   node r23-ufo-interior-tests.mjs [--only=substring] [--seed=42] [--solo] [--verbose]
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

const results = [];
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function check(name, fn) {
  if (args.only && !name.startsWith("boot") && !name.toLowerCase().includes(String(args.only).toLowerCase())) return;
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

const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
let L = null;
let R = null;
try {
  L = await imp("js/ufo-interior-level.js");
  R = await imp("js/dim-registry.js");
} catch (err) {
  console.log(`  (the Node checks can't load the level here: ${err.message})`);
}

if (L && R) {
  await check("the level: a pocket dimension (code 23, not saved), its generator makes the floors, walls, windows and the crates (cover)", async () => {
    assert(R.DIMS[L.UFO_DIM] && R.codeOf(L.UFO_DIM) === L.UFO_DIM_CODE && R.dimOfCode(L.UFO_DIM_CODE) === L.UFO_DIM && R.dimId(L.UFO_DIM) === L.UFO_DIM, "registered");
    assert(!R.DIM_IDS.includes(L.UFO_DIM), "never in the saved dimensions");
    const gen = R.createGenerator(L.UFO_DIM, 42);
    assert(gen instanceof L.UfoInteriorGenerator, "its own generator");
    const { BLOCK } = await imp("js/blocks.js");
    const H = 256;
    const chunkAt = (cx, cz) => {
      const c = { cx, cz, blocks: new Uint16Array(16 * 16 * H) };
      gen.generate(c);
      return c;
    };
    const at = (wx, wy, wz) => {
      const c = chunkAt(Math.floor(wx / 16), Math.floor(wz / 16));
      return c.blocks[(wy << 8) | ((((wz % 16) + 16) % 16) << 4) | (((wx % 16) + 16) % 16)];
    };
    const FY = L.FY;
    assert(at(0, FY - 1, 0) !== BLOCK.AIR, "the lab's floor");
    assert(at(0, FY + 2, 0) === BLOCK.AIR, "air in the lab");
    assert(at(30, FY - 1, 0) !== BLOCK.AIR && at(30, FY + 1, 0) === BLOCK.AIR, "the corridor");
    assert(at(110, FY + 1, 30) === BLOCK.AIR, "the hall is open");
    let glass = 0;
    for (let y = FY; y < FY + 30; y++) if (at(116, y, 37) === BLOCK.GLASS || at(116, y, -37) === BLOCK.GLASS || at(116, y, 38) === BLOCK.GLASS || at(116, y, -38) === BLOCK.GLASS) glass++;
    assert(glass > 4, `the hall's windows: ${glass}`);
    assert(at(-16 - 8, FY, 0) === BLOCK.AIR && at(300, FY, 0) === BLOCK.AIR, "nothing outside the ship");
    assert(L.roomAt(0, 0) === "lab" && L.roomAt(30, 0) === "corridor" && L.roomAt(56, 0) === "armory" && L.roomAt(110, 0) === "hall" && L.roomAt(180, 0) === "bridge", "the rooms");
    for (const [x, z] of [...L.CORRIDOR_CRATES, ...L.BRIDGE_COVER]) assert(at(x, FY, z) !== BLOCK.AIR && at(x + 1, FY + 1, z + 1) !== BLOCK.AIR, `a crate at ${x},${z}`);
  });

  await check("the stages: a checkpoint each, the hostiles ramp up (damage, numbers, races), every race in the mix, reinforcements by door / vent / lift / hatch", async () => {
    const S = L.STAGES;
    assert(S.map((s) => s.id).join(",") === "lab,corridor,armory,hall1,hall2,boss", `the beats: ${S.map((s) => s.id)}`);
    let dmg = 0;
    const kinds = new Set();
    const vias = new Set();
    const counts = [];
    for (const s of S) {
      assert(s.cp && Number.isFinite(s.cp.x) && s.nori && s.tokens?.length === 2, `${s.id}: a checkpoint, Nori's spot, the tokens`);
      assert(s.dmg >= dmg, `${s.id}: the damage ramps (${s.dmg} after ${dmg})`);
      dmg = s.dmg;
      let n = 0;
      for (const g of s.groups) {
        vias.add(g.via.split(":")[0]);
        for (const e of g.list) {
          kinds.add(e[0]);
          n++;
        }
      }
      counts.push(n);
    }
    for (const k of ["alien", "alien_gray", "alien_blue", "alien_red", "alien_skitter", "alien_saurian", "alien_jelly", "alien_seer", "alien_brute"]) assert(kinds.has(k), `the race ${k} in the mix`);
    for (const v of ["post", "door", "vent", "lift", "hatch"]) assert(vias.has(v), `reinforcements by ${v}`);
    assert(counts[0] < counts[2] && counts[2] <= counts[4] + 2, `more hostiles later: ${counts}`);
    const firstSeer = S.findIndex((s) => s.groups.some((g) => g.list.some((e) => e[0] === "alien_seer")));
    const firstBrute = S.findIndex((s) => s.groups.some((g) => g.list.some((e) => e[0] === "alien_brute")));
    assert(firstSeer >= 2 && firstBrute >= 4, `the snipers and the Juggernauts come later: ${firstSeer}, ${firstBrute}`);
    console.log(`    hostiles per stage: ${S.map((s, i) => `${s.id} ${counts[i]}`).join(", ")} (+ the captain); damage x ${S.map((s) => s.dmg).join(", ")}`);
  });
}

// ---------- Browser ----------

const { chromium } = await import("playwright-core");
const PORT = 13200 + Math.floor(Math.random() * 40);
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
const shotOn = async (p, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  // (drawing on again for the picture, if a run turned it off)
  const off = await vOn(p, () => window.__r23?.draw?.(true)).catch(() => false);
  if (off) await framesOn(p, 3);
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (off) await vOn(p, () => window.__r23.draw(false)).catch(() => {});
};

// In-page helpers (window.__r23).
const HELPERS = `(() => {
  const g = window.__ufo;
  const T = g.THREE;
  const H = {};
  H.ui = () => g.ufoInterior;
  // Survival, no missions, nothing else in the sky; a world played a while.
  H.prep = (o = {}) => {
    g.testFlags.noMissions = true;
    if (g.player.dead) g.respawn();
    if (g.vehicles.active) g.vehicles.exit({ force: true });
    g.setMode(o.mode || "survival");
    g.ufos.clear();
    g.mobs.clear();
    g.settingsPanel?.set?.("ufos.activity", 0);
    g.settingsPanel?.set?.("ufos.swallow", o.swallow || "normal");
    g.ufos.prankRate = 0;
    if (g.enemyJets?.config) g.enemyJets.config.count = 0;
    g.stats.world.playTime = o.playTime ?? 600;
    g.player.health = 20;
    g.player.keys?.clear?.();
    H.ui().godPlayer = false;
    return true;
  };
  // A UFO over the player and its abduction (the real hook: main.js ufos.onAbductPlayer).
  H.abduct = () => {
    const p = g.player.position;
    const u = g.ufos.spawn({ pos: new T.Vector3(p.x, p.y + 18, p.z), size: "small" });
    window.__u = u;
    const ab = g.stats.world.abducted || 0;
    g.ufos.onAbductPlayer(u);
    return { abducted: (g.stats.world.abducted || 0) - ab, dead: g.player.dead, active: H.ui().active, dim: g.dims.dim, pending: !!g.dims.pending, ufoState: u.state };
  };
  H.tp = (x, y, z, yaw, pitch) => {
    const P = g.player;
    P.position.set(x, y, z);
    P.velocity.set(0, 0, 0);
    if (yaw !== undefined) P.yaw = yaw;
    if (pitch !== undefined) P.pitch = pitch;
    P._airborneMaxY = null;
    P.syncCamera?.();
  };
  H.state = () => {
    const ui = H.ui();
    const P = g.player.position;
    return { phase: ui.phase, stage: ui.stageId, active: ui.active, dim: g.dims.dim, pending: !!g.dims.pending, events: ui.events.map((e) => e.name), objective: ui.objective || "", pos: [P.x, P.y, P.z], enabled: g.player.enabled, health: g.player.health, dead: g.player.dead, white: ui.whiteness, filter: document.querySelector("canvas")?.style.filter || "", last: ui.lastLine || "" };
  };
  H.crew = () => (H.ui().crew?.list || []).map((c) => ({ name: c.name, stage: c.stage, group: c.group, state: c.state, phase: c.phase, target: c.target, dead: c.m.dead, removed: !!c.m.removed, x: c.m.pos.x, y: c.m.pos.y, z: c.m.pos.z, kind: c.m.kind, hp: c.m.health }));
  H.nori = () => {
    const n = H.ui().nori;
    const m = n?.m;
    return m ? { hp: m.health, max: m.maxHealth, dead: m.dead, mode: n.mode, state: n.c?.state, x: m.pos.x, y: m.pos.y, z: m.pos.z, crouched: n.crouched, stats: { ...n.stats }, own: !!n.own } : null;
  };
  H.panel = () => {
    const e = document.getElementById("ufoi-mission");
    const bar = document.getElementById("ufoi-nori-bar");
    return { shown: !!e && e.style.display !== "none", text: e?.textContent || "", bar: bar ? parseFloat(bar.style.width) : -1 };
  };
  H.press = (code) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code, key: code }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code, key: code }));
  };
  H.look = (x, y, z) => {
    const P = g.player;
    const e = P.getEyePosition();
    const dx = x - e.x;
    const dy = y - e.y;
    const dz = z - e.z;
    P.yaw = Math.atan2(-dx, -dz);
    P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    P.syncCamera?.();
  };
  // Drawing off (the runs go at full speed) and on again (the pictures).
  H.draw = (on) => {
    const rr = g.renderer;
    if (!rr) return false;
    rr.__render ||= rr.render.bind(rr);
    const was = !!rr.__noDraw;
    rr.__noDraw = !on;
    rr.render = on ? rr.__render : (scene, camera) => { scene?.updateMatrixWorld?.(); camera?.updateMatrixWorld?.(); };
    return was;
  };
  // A competent player, scripted: walks the ship's way stage by stage,
  // shoots the nearest hostile it can see (a human's damage per second, after
  // a moment to aim), patches Nori up with a medkit when she is hurt, takes
  // the locker's weapons, seizes the controls. (God mode for the player only:
  // the test is whether Nori can be kept alive.)
  H.bot = {
    on: false,
    log: [],
    start(o = {}) {
      const ui = H.ui();
      const FY = 40;
      this.route = [
        [2.5, FY, -1.5], [10, FY, 0], [16.5, FY, 0], [22, FY, 0], [29, FY, 0], [35, FY, 0], [42, FY, 0],
        [47, FY, 0], [52, FY, -2], [56.5, FY, -6.4], [60, FY, 0], [64, FY, 0],
        [69, FY, 0], [72, FY, 0], [79, FY, 0], [87, FY, 1], [95, FY, 0], [98.5, FY, -0.5], [98.5, FY + 12.2, -0.5],
        [103, FY + 12, 0.5], [112, FY + 12, 0.5], [122, FY + 12, 0.5], [129, FY, 0], [139, FY, 0], [147, FY, 0], [156, FY, 0], [163, FY, 0],
        [166.5, FY, 0], [172.5, FY, 0], [176, FY, 0.5], [183, FY, 0.5], [186, FY, 0.5],
      ];
      this.idx = 0;
      this.on = true;
      this.dpsEarly = o.dpsEarly ?? 16; // (the Lab Zapper: 27/s, about 60% on target)
      this.dpsLate = o.dpsLate ?? 24; // (the raygun and the shotgun, the same way)
      this.speed = o.speed ?? 4.3;
      this.medAt = o.medAt ?? 0.45;
      this.aim = new Map();
      this.restarts = ui.mission.restarts;
      this.dealt = 0;
      this.t0 = performance.now();
      this.last = performance.now();
      ui.godPlayer = true;
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), 50);
    },
    stop() {
      this.on = false;
      clearInterval(this.timer);
      H.ui().godPlayer = false;
    },
    tick() {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.on || g.gameState !== "playing") return;
      const ui = H.ui();
      if (!ui.active || ui.phase === "wake" || ui.phase === "down" || ui.phase === "leaving" || ui.phase === "entering") return;
      const P = g.player;
      const pos = P.position;
      // After a checkpoint: from the waypoint there.
      if (ui.mission.restarts !== this.restarts) {
        this.restarts = ui.mission.restarts;
        this.idx = Math.max(0, this.route.findIndex((w) => w[0] > pos.x - 0.5 && Math.abs(w[1] - pos.y) < 3));
        this.aim.clear();
      }
      if (ui.phase === "controls") {
        const pl = [186, 40, 0.5];
        this.moveTo(pl, dt);
        if (Math.hypot(pos.x - pl[0], pos.z - pl[2]) < 1) H.press("KeyF");
        return;
      }
      // Nori hurt: a medkit (a competent player keeps an eye on her bar).
      const n = ui.nori;
      if (n?.m && !n.m.dead && n.m.health < n.m.maxHealth * this.medAt && ui.medkits > 0) ui.useMedkit();
      // The nearest hostile in sight.
      const eye = P.getEyePosition();
      const crew = ui.crew;
      let best = null;
      let bd = 46;
      const shielded = crew.captain?.shielded;
      for (const c of crew.list) {
        const m = c.m;
        if (m.dead || m.removed || c.state === "gone" || c.state === "intro" && ui._introT > 0) continue;
        if (c === crew.captain && (c.phase === "waiting" || c.phase === "plead" || c.phase === "flee")) continue;
        const d = m.pos.distanceTo(pos) + (c === crew.captain && shielded ? 30 : 0);
        if (d >= bd) continue;
        if (!g.mobs._rayClear(eye.x, eye.y, eye.z, m.pos.x, m.pos.y + (m.spec.h || 1.6) * 0.6, m.pos.z)) continue;
        if (ui._doorIsOpen && [["lab", 14], ["hall", 67], ["bridge", 169]].some(([name, x]) => !ui._doorIsOpen(name) && (pos.x - x) * (m.pos.x - x) < 0)) continue;
        bd = d;
        best = c;
      }
      if (best) {
        const m = best.m;
        const seen = (this.aim.get(best) || 0) + dt;
        this.aim.set(best, seen);
        H.look(m.pos.x, m.pos.y + (m.spec.h || 1.6) * 0.6, m.pos.z);
        if (seen > 0.45) {
          const dps = ui.loadout?.has.ray ? this.dpsLate : this.dpsEarly;
          const dir = new T.Vector3(m.pos.x - pos.x, 0, m.pos.z - pos.z).normalize();
          m.invulnerable = 0;
          if (g.mobs.shoot(m, dps * dt, dir, 0.3, true)) this.dealt += dps * dt;
          if (Math.random() < dt * 6) {
            const to = new T.Vector3(m.pos.x, m.pos.y + (m.spec.h || 1.6) * 0.6, m.pos.z);
            g.lasers.fire({ from: eye.clone(), dir: to.sub(eye).normalize(), owner: "player", damage: 0, sound: false, color: new T.Color(4, 0.6, 2.4) });
          }
        }
        P.velocity.set(0, 0, 0);
        return;
      }
      // Nobody in sight: on along the way.
      const w = this.route[Math.min(this.idx, this.route.length - 1)];
      if (this.moveTo(w, dt) && this.idx < this.route.length - 1) this.idx++;
    },
    // A step toward waypoint w (true: there). Hovers over the hall's gaps (the bot's legs are the test's).
    moveTo(w, dt) {
      const P = g.player;
      const pos = P.position;
      const dx = w[0] - pos.x;
      const dy = w[1] - pos.y;
      const dz = w[2] - pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.5) return true;
      const s = Math.min(d, this.speed * dt);
      pos.x += (dx / d) * s;
      pos.y += (dy / d) * s;
      pos.z += (dz / d) * s;
      if (Math.abs(dy) < 0.6) pos.y = w[1];
      P.velocity.set(0, 0, 0);
      P._airborneMaxY = null;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = 0;
      P.syncCamera?.();
      return false;
    },
  };
  window.__r23 = H;
  return true;
})()`;

const page = await newPage("solo");
const frames = (n) => framesOn(page, n);
const v = (fn, arg) => vOn(page, fn, arg);
const until = (fn, arg, ms) => untilOn(page, fn, arg, ms);
const play = () => playOn(page);
const shot = (name) => shotOn(page, name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let L2 = null; // the level's numbers, in the page
let retSpot = null;
const inFight = () => window.__r23.state().phase === "fight";

await browserCheck("boot: a world, playing", async () => {
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play();
  await page.evaluate(HELPERS);
  L2 = await page.evaluate(async () => {
    const m = await import("./js/ufo-interior-level.js");
    const s = await import("./js/ufo-interior-mission.js");
    return { FY: m.FY, SPOTS: m.SPOTS, HALL: m.HALL, BRIDGE: m.BRIDGE, LIFTS: m.LIFTS, LAB: m.LAB, STAGES: m.STAGES.map((x) => ({ id: x.id, cp: x.cp, nori: x.nori })), NORI_HP: s.NORI_HP, MEDKIT_HEAL: s.MEDKIT_HEAL };
  });
  assert(L2 && L2.FY > 0, "the level's numbers");
});

await browserCheck("the dice: ~35% in Survival after the first minutes; never early, in Creative or set to Never; always when set to Always or forced", async () => {
  const r = await v(() => {
    const H = window.__r23;
    const ui = H.ui();
    const out = {};
    H.prep({ playTime: 600 });
    out.normal = ui.chance();
    H.prep({ playTime: 30 });
    out.early = ui.chance();
    H.prep({ playTime: 30, swallow: "always" });
    out.alwaysEarly = ui.chance();
    H.prep({ playTime: 600, swallow: "never" });
    out.never = ui.chance();
    ui.force = true;
    out.forcedOverNever = ui.chance();
    ui.force = null;
    H.prep({ playTime: 600, mode: "creative" });
    out.creative = ui.chance();
    // The real dice: many abductions, the start itself stubbed out.
    H.prep({ playTime: 600 });
    const start = ui.start;
    let n = 0;
    ui.start = () => (n++, true);
    for (let i = 0; i < 4000; i++) ui.tryStart(null);
    out.rate = n / 4000;
    ui.force = false;
    out.forcedOff = ui.tryStart(null);
    out.forceCleared = ui.force === null;
    ui.start = start;
    return out;
  });
  assert(Math.abs(r.normal.p - 0.35) < 1e-9, `normal: ${JSON.stringify(r.normal)}`);
  assert(r.early.p === 0 && /early/.test(r.early.why), `early: ${JSON.stringify(r.early)}`);
  assert(r.alwaysEarly.p === 1, `always: ${JSON.stringify(r.alwaysEarly)}`);
  assert(r.never.p === 0 && r.forcedOverNever.p === 1, `never / forced: ${JSON.stringify(r.never)} ${JSON.stringify(r.forcedOverNever)}`);
  assert(r.creative.p === 0, `creative: ${JSON.stringify(r.creative)}`);
  assert(r.rate > 0.31 && r.rate < 0.39, `the rate over 4000: ${r.rate}`);
  assert(r.forcedOff === false && r.forceCleared, "the one-shot override");
  console.log(`    the rate: ${(r.rate * 100).toFixed(1)}%`);
});

await browserCheck("not swallowed: an abduction kills as before (Never)", async () => {
  await v(() => window.__r23.prep({ swallow: "never" }));
  const r = await v(() => window.__r23.abduct());
  assert(r.dead && r.abducted === 1 && !r.active, `killed as before: ${JSON.stringify(r)}`);
  await v((g) => g.respawn());
  await until((g) => g.gameState === "playing" && !g.player.dead && !g.dims.pending, null, 20000);
  await play();
});

await browserCheck("swallowed: no death; the wake-up (white, blur, held on the table); Nori on the next table although she wasn't along; PROTECT NORI (her health bar); then free, the Lab Zapper in hand", async () => {
  await v((g) => {
    window.__r23.prep({ swallow: "always" });
    // (Nori not with the player, not met at all)
    g.companion?._removeMob?.();
    if (g.companion) g.companion.bonded = false;
    g.inventory.add(1, 16); // (a stack of stone: nothing of the player's is ever lost)
    return true;
  });
  await frames(3);
  retSpot = await v((g) => [g.player.position.x, g.player.position.z]);
  const noriBefore = await v((g) => !!g.companion?.m);
  const r = await v(() => window.__r23.abduct());
  assert(!r.dead && r.abducted === 0 && r.active && r.dim === "ufo_interior", `swallowed: ${JSON.stringify(r)}`);
  assert(r.ufoState === "leave", `the ship flies off: ${r.ufoState}`);
  const w = await until(() => (window.__r23.state().phase === "wake" ? window.__r23.state() : null), null, 30000);
  assert(w, "woke up");
  await sleep(500);
  const early = await v(() => ({ ...window.__r23.state(), nori: window.__r23.nori() }));
  assert(!early.enabled && early.white > 0.6 && /blur/.test(early.filter), `held, white and blurry: ${JSON.stringify(early)}`);
  const T2 = L2.SPOTS.table2;
  assert(early.nori && !early.nori.dead && early.nori.mode === "sit" && Math.hypot(early.nori.x - T2.x, early.nori.z - T2.z) < 1, `Nori on the next table: ${JSON.stringify(early.nori)} (with the player before: ${noriBefore})`);
  await sleep(1800);
  await shot("01-wake-blurry");
  const mid = await v(() => window.__r23.state());
  assert(mid.white < early.white, `the white fades: ${early.white} -> ${mid.white}`);
  await sleep(2300);
  await v(() => window.__r23.look(0.5, 41.2, 3));
  await shot("02-wake-nori-next-table");
  const lab = await until(() => (window.__r23.state().phase === "fight" ? window.__r23.state() : null), null, 40000);
  assert(lab && lab.enabled && !lab.filter && lab.white === 0 && lab.stage === "lab", `free: ${JSON.stringify(lab)}`);
  assert(/escape the lab/i.test(lab.objective), `the objective: ${lab.objective}`);
  const T = L2.SPOTS.table;
  assert(Math.abs(lab.pos[0] - T.x) < 1.5 && Math.abs(lab.pos[2] - T.z) < 1.5, `on the table: ${lab.pos}`);
  const st = await v((g) => ({ panel: window.__r23.panel(), nori: window.__r23.nori(), held: g.inventory.selectedStack ? { id: g.inventory.selectedStack.id, name: g.inventory.selectedStack.tag?.name } : null, medkits: window.__r23.ui().medkits }));
  assert(st.panel.shown && /PROTECT NORI/.test(st.panel.text) && st.panel.bar > 99, `the panel: ${JSON.stringify(st.panel)}`);
  assert(st.nori && st.nori.hp === L2.NORI_HP && st.nori.state === "script" && st.nori.mode !== "sit", `Nori up, whole: ${JSON.stringify(st.nori)}`);
  assert(st.held && st.held.id === 292 && /Lab Zapper/.test(st.held.name || ""), `the Lab Zapper in hand: ${JSON.stringify(st.held)}`);
  assert(st.medkits >= 1, `a medkit to start: ${st.medkits}`);
  await sleep(600);
  await shot("03-lab-protect-nori");
});

await browserCheck("the crew fight for real: a short stunned wake-up, then they shoot (their races' weapons, real damage) at the player AND at Nori; reinforcements through the lab door", async () => {
  const c0 = await v(() => window.__r23.crew().filter((c) => c.stage === "lab"));
  assert(c0.length >= 3 && c0.every((c) => c.state === "intro"), `stunned at first: ${c0.map((c) => `${c.name}:${c.state}`).join(",")}`);
  // (the player shrugs the hits off for this one: what is measured is what they would take)
  await v(() => {
    const ui = window.__r23.ui();
    ui.godPlayer = true;
    window.__h0 = { hits: ui.mission.playerHits, dmg: ui.mission.playerDamage };
    return true;
  });
  const fighting = await until(() => window.__r23.crew().filter((c) => c.stage === "lab" && c.state === "fight").length >= 3, null, 12000);
  assert(fighting, "they wake up and fight");
  const firstShot = await until(() => (window.__r23.ui().crew.stats.boltsAt.player > 0 ? window.__r23.ui().t : null), null, 15000);
  assert(firstShot, "they shoot");
  await sleep(1500);
  await shot("04-lab-crew-shooting");
  // Nori is shot at too (and takes hits) within a while; she ducks behind cover.
  const nori = await until(() => {
    const ui = window.__r23.ui();
    const n = window.__r23.nori();
    return ui.crew.stats.boltsAt.nori > 0 && n.stats.hits > 0 ? { at: ui.crew.stats.boltsAt.nori, hits: n.stats.hits, hp: n.hp, covers: n.stats.covers } : null;
  }, null, 40000);
  assert(nori, `Nori targeted and hit: ${JSON.stringify(await v(() => ({ at: window.__r23.ui().crew.stats, n: window.__r23.nori() })))}`);
  const took = await v(() => {
    const ui = window.__r23.ui();
    return { hits: ui.mission.playerHits - window.__h0.hits, dmg: ui.mission.playerDamage - window.__h0.dmg, bolts: { ...ui.crew.stats.boltsAt }, door: ui.events.some((e) => e.name === "group_lab_b") };
  });
  assert(took.hits > 0 && took.dmg >= 2, `the player hit for real damage: ${JSON.stringify(took)}`);
  const doorGroup = await until(() => window.__r23.ui().events.some((e) => e.name === "group_lab_b"), null, 30000);
  assert(doorGroup, "reinforcements through the lab door");
  await sleep(1200);
  await shot("05-lab-reinforcements");
  console.log(`    the first bolt ${firstShot.toFixed(1)} s into the level; Nori shot at ${nori.at} times, hit ${nori.hits} (hp ${nori.hp.toFixed(0)}); the player would have taken ${took.dmg.toFixed(1)} in ${took.hits} hits`);
});

await browserCheck("Nori down: the mission fails (a dramatic beat), back to the checkpoint: both whole, the stage's crew afresh, nothing of the player's lost", async () => {
  const before = await v((g) => ({ stone: g.inventory.countItem(1), fails: window.__r23.ui().mission.fails.nori, restarts: window.__r23.ui().mission.restarts, stage: window.__r23.ui().stageId }));
  await v(() => {
    const ui = window.__r23.ui();
    ui.godPlayer = false;
    ui.nori.hurt(999, "alien", null);
    return true;
  });
  const down = await until(() => (window.__r23.state().phase === "down" ? { panel: document.getElementById("ufoi-down")?.textContent, enabled: window.__ufo.player.enabled } : null), null, 5000);
  assert(down && /NORI IS DOWN/.test(down.panel) && !down.enabled, `the failure's beat: ${JSON.stringify(down)}`);
  await sleep(1300);
  await shot("06-nori-down");
  const back = await until(() => (window.__r23.ui().mission.restarts > 0 && window.__r23.state().phase === "fight" ? true : null), null, 25000);
  assert(back, "back in the fight");
  const r = await v((g) => {
    const ui = window.__r23.ui();
    const cp = ui.stage.cp;
    const P = g.player.position;
    return { stage: ui.stageId, nori: window.__r23.nori(), player: { hp: g.player.health, dead: g.player.dead, d: Math.hypot(P.x - cp.x, P.z - cp.z) }, crew: window.__r23.crew().filter((c) => c.stage === ui.stageId && !c.dead).length, stone: g.inventory.countItem(1), fails: ui.mission.fails.nori, restarts: ui.mission.restarts, panel: window.__r23.panel() };
  });
  assert(r.stage === before.stage && r.fails === before.fails + 1 && r.restarts === before.restarts + 1, `the same stage again: ${JSON.stringify(r)}`);
  assert(r.nori && !r.nori.dead && r.nori.hp === L2.NORI_HP && r.panel.bar > 99, `Nori whole: ${JSON.stringify(r.nori)}`);
  assert(r.player.hp === 20 && !r.player.dead && r.player.d < 1.5, `the player at the checkpoint: ${JSON.stringify(r.player)}`);
  assert(r.crew >= 3, `the stage's crew afresh: ${r.crew}`);
  assert(r.stone === before.stone && r.stone >= 16, `nothing lost: ${r.stone} (was ${before.stone})`);
  await sleep(500);
  await shot("07-checkpoint-restart");
});

await browserCheck("the player down: no death, back to the checkpoint, nothing lost", async () => {
  const before = await v((g) => ({ stone: g.inventory.countItem(1), fails: window.__r23.ui().mission.fails.player, slots: g.inventory.slots.filter(Boolean).length }));
  const r0 = await v((g) => {
    g.player.health = 3;
    g.player._invulnerable = 0;
    g.player.damage(10, "alien", { projectile: true });
    return { dead: g.player.dead, health: g.player.health, phase: window.__r23.ui().phase, over: document.getElementById("ufoi-down")?.textContent };
  });
  assert(!r0.dead && r0.phase === "down" && /YOU'RE DOWN/.test(r0.over), `caught: ${JSON.stringify(r0)}`);
  const back = await until(() => (window.__r23.state().phase === "fight" && window.__r23.ui().mission.fails.player > 0 ? true : null), null, 25000);
  assert(back, "back in the fight");
  const r = await v((g) => ({ hp: g.player.health, dead: g.player.dead, state: g.gameState, stone: g.inventory.countItem(1), slots: g.inventory.slots.filter(Boolean).length, fails: window.__r23.ui().mission.fails.player, dim: g.dims.dim }));
  assert(r.hp === 20 && !r.dead && r.state === "playing" && r.dim === "ufo_interior", `whole, still in the ship: ${JSON.stringify(r)}`);
  assert(r.stone === before.stone && r.slots === before.slots && r.fails === before.fails + 1, `nothing lost: ${JSON.stringify(r)} (was ${JSON.stringify(before)})`);
});

await browserCheck("a medkit heals Nori (H by her); a health pack heals the player; the pickups", async () => {
  const r = await v((g) => {
    const ui = window.__r23.ui();
    const n = ui.nori;
    ui.godPlayer = true;
    ui.crew.hold = true; // (a lull: nobody shooting at her meanwhile)
    ui.medkits = 2;
    n.m.health = 12;
    n.lastHp = 12;
    // (by her)
    g.player.position.set(n.m.pos.x + 1.5, n.m.pos.y, n.m.pos.z);
    return { hint: n._hint() };
  });
  assert(/H: patch Nori up/.test(r.hint || ""), `the hint: ${r.hint}`);
  await v(() => window.__r23.press("KeyH"));
  const healed = await until((g, a) => {
    const n = window.__r23.nori();
    return n.hp >= 12 + a.MEDKIT_HEAL - 0.01 ? { hp: n.hp, medkits: window.__r23.ui().medkits, used: window.__r23.ui().mission.medkitsUsed } : null;
  }, L2, 5000);
  assert(healed && healed.medkits === 1 && healed.used >= 1, `a medkit used: ${JSON.stringify(healed || (await v(() => ({ n: window.__r23.nori(), mk: window.__r23.ui().medkits }))))}`);
  // A health pack at the player's feet; a medkit to pick up.
  const p = await v((g) => {
    const ui = window.__r23.ui();
    g.player.health = 9;
    const P = g.player.position;
    ui.pickups.add("health", P.x, Math.floor(P.y + 0.01), P.z);
    ui.pickups.add("med", P.x + 0.5, Math.floor(P.y + 0.01), P.z);
    return { mk: ui.medkits };
  });
  const got = await until((g, a) => (g.player.health >= 17 && window.__r23.ui().medkits === a.mk + 1 ? { hp: g.player.health, mk: window.__r23.ui().medkits } : null), p, 12000);
  assert(got, `picked up: ${JSON.stringify(await v((g) => ({ hp: g.player.health, mk: window.__r23.ui().medkits, taken: window.__r23.ui().pickups.taken })))}`);
});
// (whatever happened above: the crew fight again, the player mortal)
await v(() => {
  window.__r23.ui().godPlayer = false;
  window.__r23.ui().crew.hold = false;
  return true;
}).catch(() => {});

let runStats = null;
await browserCheck("a competent run (god mode for the player, not for Nori): every stage cleared as the waves ramp up, the locker's weapons, the captain's phases (shields, his crew, the floor grid, enraged, pleading), the controls", async () => {
  await v(() => {
    window.__r23.draw(false);
    window.__r23.bot.start();
    return true;
  });
  const t0 = Date.now();
  const seen = new Set();
  const shots = [
    ["stage_corridor", "08-corridor-fight", 2500],
    ["weapon", "09-armory-locker", 1200],
    ["group_armory_w2", "10-armory-waves", 2500],
    ["stage_hall1", "11-gravity-hall-fight", 3000],
    ["stage_hall2", "12-high-bridge-snipers", 3000],
    ["group_hall2_c", "13-juggernaut-at-the-bridge-door", 2500],
    ["boss", "14-captain-speech", 2500],
    ["captain_shield1", "15-boss-shield-adds", 2000],
    ["grid", "16-boss-floor-grid", 1800],
    ["captain_p3", "17-boss-enraged", 1500],
    ["captain_plead", "18-captain-pleads", 1500],
  ];
  let lastLog = 0;
  let restartsCap = false;
  while (Date.now() - t0 < 900000) {
    const st = await v(() => {
      const ui = window.__r23.ui();
      return { phase: ui.phase, stage: ui.stageId, events: ui.events.map((e) => e.name), t: ui.t, restarts: ui.mission.restarts, nori: window.__r23.nori()?.hp };
    });
    for (const [ev, name, delay] of shots) {
      if (seen.has(ev) || !st.events.includes(ev)) continue;
      seen.add(ev);
      await sleep(delay);
      await v(() => {
        const ui = window.__r23.ui();
        const n = ui.nori?.m;
        // (the picture: toward the nearest hostile, or Nori)
        const P = window.__ufo.player.position;
        const c = ui.crew?.alive((x) => x.state === "fight").sort((a, b) => a.m.pos.distanceTo(P) - b.m.pos.distanceTo(P))[0];
        if (c) window.__r23.look(c.m.pos.x, c.m.pos.y + 1.2, c.m.pos.z);
        else if (n) window.__r23.look(n.pos.x, n.pos.y + 1.2, n.pos.z);
        return true;
      });
      await shot(name);
    }
    if (Date.now() - lastLog > 30000) {
      lastLog = Date.now();
      console.log(`    ... ${st.phase} / ${st.stage} at ${st.t.toFixed(0)} s, restarts ${st.restarts}, Nori ${st.nori?.toFixed?.(0)}`);
    }
    if (st.restarts > 14) {
      restartsCap = true;
      break;
    }
    if (st.phase === "leaving" || st.phase === "idle") break;
    await sleep(400);
  }
  runStats = await v(() => {
    const ui = window.__r23.ui();
    const b = window.__r23.bot;
    return { phase: ui.phase, t: ui.t, events: ui.events.map((e) => e.name), mission: ui.mission, crew: ui.crew?.stats, grid: ui.grid?.stats, nori: ui.nori?.stats, loadout: ui.loadout?.stats, dealt: b.dealt };
  });
  await v(() => {
    window.__r23.bot.stop();
    window.__r23.draw(true);
    return true;
  });
  assert(!restartsCap, `not beatable: ${runStats.mission.restarts} restarts (${JSON.stringify(runStats.mission.fails)})`);
  assert(runStats.phase === "leaving" || runStats.phase === "idle", `finished: ${runStats.phase} (${runStats.events.slice(-12).join(",")})`);
  const ev = runStats.events;
  for (const s of ["lab", "corridor", "armory", "hall1", "hall2"]) assert(ev.includes(`clear_${s}`) || (s === "hall1" && ev.includes("stage_hall2")), `the ${s} cleared: ${ev.filter((e) => /clear|stage/.test(e))}`);
  for (const e of ["weapon", "boss", "fight", "captain_shield1", "group_boss_add1", "captain_p2", "captain_shield2", "group_boss_add2", "grid", "captain_p3", "captain_plead", "seize"]) assert(ev.includes(e), `the beat ${e}: ${ev.filter((x) => /captain|group_boss|grid|boss|seize/.test(x))}`);
  for (const via of ["group_corridor_v", "group_armory_w1", "group_armory_w3", "group_hall1_b", "group_hall2_c"]) assert(ev.includes(via), `the reinforcements ${via}`);
  assert(runStats.grid.cycles >= 1, `the grid: ${JSON.stringify(runStats.grid)}`);
  assert(runStats.crew.boltsAt.nori > 10 && runStats.nori.hits > 5, `Nori under fire all the way: ${JSON.stringify(runStats.crew.boltsAt)} ${JSON.stringify(runStats.nori)}`);
  const fin = runStats.mission.clearedAt.boss ?? runStats.t;
  console.log(`    finished in ${fin.toFixed(0)} s of game time; restarts ${runStats.mission.restarts} (Nori ${runStats.mission.fails.nori}, player ${runStats.mission.fails.player}); stages at ${JSON.stringify(runStats.mission.stageAt)}`);
  console.log(`    Nori: shot at ${runStats.crew.boltsAt.nori}x, hit ${runStats.nori.hits}x for ${runStats.mission.noriDamage.toFixed(0)}, medkits used ${runStats.mission.medkitsUsed}, covers ${runStats.nori.covers}, glides ${runStats.nori.glides}; the player would have taken ${runStats.mission.playerDamage.toFixed(0)} in ${runStats.mission.playerHits} hits (bolts at them ${runStats.crew.boltsAt.player}); crew ${runStats.crew.spawned} spawned, ${runStats.crew.kills} down; the bot dealt ${runStats.dealt.toFixed(0)}; grid ${JSON.stringify(runStats.grid)}; drops ${runStats.mission.drops}`);
});

await browserCheck("the controls and the ending: Nori sits beside the player; back in the Overworld where it happened, flying THAT saucer (kept), Nori aboard; the ship's weapons back, the player's own things kept", async () => {
  await shot("19-seize-controls");
  const done = await until(() => (window.__r23.state().phase === "idle" ? window.__r23.state() : null), null, 60000);
  assert(done && done.events.includes("piloting") && done.events.includes("done"), `ended: ${JSON.stringify(done)}`);
  const r = await v((g) => {
    const a = g.vehicles.active;
    return { dim: g.dims.dim, type: a?.type, keep: a?.keep, stolen: a?.stolen, x: a?.pos.x, y: a?.pos.y, z: a?.pos.z, mode: a?.cameraModes?.[a.cameraMode], enabled: g.player.enabled, filter: document.querySelector("canvas").style.filter };
  });
  assert(r.dim === "overworld" && r.type === "ufo" && r.keep && r.stolen, `flying it: ${JSON.stringify(r)}`);
  assert(Math.hypot(r.x - retSpot[0], r.z - retSpot[1]) < 40, `where it happened: ${JSON.stringify(r)} vs ${retSpot}`);
  assert(!r.filter, "no blur left");
  const rides = await until((g) => (g.companion?.state === "ride" ? true : null), null, 15000);
  const inv = await v((g) => ({ loans: g.inventory.slots.filter((s) => s && /\(ship's\)/.test(s.tag?.name || "")).length, stone: g.inventory.countItem(1), panel: window.__r23.panel().shown }));
  assert(inv.loans === 0 && inv.stone >= 16 && !inv.panel, `the loans back, the player's things kept: ${JSON.stringify(inv)}`);
  await sleep(800);
  await shot("20-piloting-the-saucer");
  assert(rides, `Nori aboard: ${await v((g) => g.companion?.state)}`);
  // It flies: a bit of throttle.
  const y0 = r.y;
  await v((g) => {
    g.vehicles.input.buttons.fill(false);
    g.player.keys.add("Space");
    return true;
  });
  await sleep(1500);
  const y1 = await v((g) => {
    g.player.keys.delete("Space");
    return g.vehicles.active?.pos.y;
  });
  assert(Number.isFinite(y1), `still flying: ${y1} (from ${y0})`);
  const left = await v((g) => ({ crew: g.mobs.mobs.filter((m) => m.crew).length }));
  assert(left.crew === 0, `the crew gone: ${JSON.stringify(left)}`);
  await v((g) => {
    window.__saucer = g.vehicles.active;
    g.vehicles.exit({ force: true });
    return true;
  });
  await frames(5);
  const kept = await v((g) => g.vehicles.vehicles.includes(window.__saucer) && window.__saucer.alive);
  assert(kept, "the saucer stays");
  console.log(`    the saucer at ${r.x.toFixed(0)},${r.y.toFixed(0)},${r.z.toFixed(0)} (taken at ${retSpot.map((n) => n.toFixed(0))}), camera ${r.mode}`);
});

await browserCheck("the gravity hall: a long fall does no damage (the field), a lift carries the player up", async () => {
  await play();
  await v((g) => {
    for (const x of [...g.vehicles.vehicles]) g.vehicles.remove(x);
    window.__r23.prep({ swallow: "always" });
    return true;
  });
  await v(() => window.__r23.abduct());
  await until(inFight, null, 30000);
  await v(() => {
    window.__r23.ui().crew.hold = true; // (the crew stand still for this one)
    return true;
  });
  await v((g, a) => window.__r23.tp(a.HALL.x0 + 3, a.FY + 1, 6, -Math.PI / 2 + 0.25, 0.12), L2);
  await sleep(1200);
  await shot("21-hall-scale");
  await v((g, a) => {
    g.player.health = 20;
    window.__r23.tp(110, a.FY + 12, 0);
    return true;
  }, L2);
  await until((g, a) => g.player.onGround && g.player.position.y < a.FY + 2 && g.player.position.y > a.FY - 3, L2, 8000);
  const afterFall = await v((g) => ({ h: g.player.health, y: g.player.position.y }));
  assert(afterFall.h === 20, `no fall damage in the field: ${JSON.stringify(afterFall)}`);
  const lift = L2.LIFTS[0];
  await v((g, a) => window.__r23.tp(a.l.x, a.l.y0 + 0.1, a.l.z), { l: lift });
  const up = await until((g, a) => g.player.position.y > a.l.y0 + 6, { l: lift }, 6000);
  assert(up, "the lift carries the player up");
  await sleep(400);
  await shot("22-gravity-lift");
});

await browserCheck("frame time inside (the hall, everything on screen)", async () => {
  await v((g, a) => window.__r23.tp(a.HALL.x0 + 3, a.FY + 1, 6, -Math.PI / 2 + 0.25, 0.1), L2);
  await sleep(1500);
  const ms = await page.evaluate(
    () =>
      new Promise((r) => {
        const t = [];
        let last = performance.now();
        const f = () => {
          const now = performance.now();
          t.push(now - last);
          last = now;
          if (t.length < 60) requestAnimationFrame(f);
          else r(t.sort((a, b) => a - b)[30]);
        };
        requestAnimationFrame(f);
      })
  );
  const draws = await v((g) => g.renderer?.info?.render?.calls ?? null);
  console.log(`    median frame ${ms.toFixed(1)} ms (swiftshader), draw calls ${draws}`);
  assert(ms < 900, `frame time: ${ms}`); // (swiftshader on a shared machine: a broad bound)
  await v((g) => g.dims.toSpawn());
  await until((g) => !g.dims.pending && g.dims.dim === "overworld", null, 20000);
});

await browserCheck("a save inside: on the ground where it happened (no dimension), and 'was it a dream?' after a reload (no loaned weapons left)", async () => {
  await play();
  await v(() => window.__r23.prep({ swallow: "always" }));
  await frames(3);
  const at = await v((g) => [g.player.position.x, g.player.position.z]);
  await v(() => window.__r23.abduct());
  await until(inFight, null, 30000);
  const loanIn = await v((g) => g.inventory.slots.some((s) => s && /\(ship's\)/.test(s.tag?.name || "")));
  const saved = await v((g, seed) => {
    g.flushSave(true);
    const raw = localStorage.getItem(`ufocombat_v1_player_${seed}`);
    return raw ? JSON.parse(raw) : null;
  }, SEED);
  assert(saved && !saved.dim && saved.ufoInt?.dream && Array.isArray(saved.pos), `saved: ${JSON.stringify(saved && { dim: saved.dim, pos: saved.pos, ufoInt: saved.ufoInt })}`);
  assert(Math.hypot(saved.pos[0] - at[0], saved.pos[2] - at[1]) < 2 && saved.pos[1] < 200, `where it happened: ${saved.pos} vs ${at}`);
  // Reload: the Overworld, a "dream".
  await page.reload({ waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  const dream0 = await v((g) => g.ufoInterior._dream);
  await play();
  await page.evaluate(HELPERS);
  const r = await until((g) => (!g.ufoInterior._dream && !g.dims.pending ? { dim: g.dims.dim, x: g.player.position.x, z: g.player.position.z, active: g.ufoInterior.active, loans: g.inventory.slots.filter((s) => s && /\(ship's\)/.test(s.tag?.name || "")).length } : null), null, 15000);
  assert(dream0 && r && r.dim === "overworld" && !r.active, `back on the ground: ${JSON.stringify(r)} (dream ${dream0})`);
  assert(Math.hypot(r.x - at[0], r.z - at[1]) < 4, `where it happened: ${JSON.stringify(r)} vs ${at}`);
  assert(r.loans === 0, `no loaned weapons after the dream: ${r.loans} (one in the save: ${loanIn})`);
});

await browserCheck("dying inside another way (a pierce): the normal respawn in the Overworld; the level over; dropped things back on Earth", async () => {
  await play();
  await v(() => window.__r23.prep({ swallow: "always" }));
  await frames(3);
  await v(() => window.__r23.abduct());
  await until(inFight, null, 30000);
  await v((g) => {
    g.inventory.add(1, 16); // (a stack of stone to drop)
    g.player.damage(9999, "test", { pierce: true });
    return true;
  });
  const dead = await until((g) => g.player.dead || g.gameState === "dead", null, 5000);
  assert(dead, "died");
  await v((g) => g.respawn());
  const back = await until((g) => (!g.player.dead && !g.dims.pending && g.dims.dim === "overworld" ? { active: g.ufoInterior.active, phase: g.ufoInterior.phase, crew: g.mobs.mobs.filter((m) => m.crew).length, stranded: g.entities.items.filter((it) => it.dim === 23).length, filter: document.querySelector("canvas").style.filter } : null), null, 20000);
  assert(back && !back.active && back.phase === "idle" && back.crew === 0 && back.stranded === 0 && !back.filter, `respawned: ${JSON.stringify(back)}`);
  await play();
  // And it can happen again.
  await v(() => window.__r23.prep({ swallow: "always" }));
  const again = await v(() => window.__r23.abduct());
  assert(again.active, "swallowed again");
  await until(inFight, null, 30000);
  // Cut short (a teleport home: the dimension changes): over, cleanly.
  await v((g) => g.dims.toSpawn());
  const cut = await until((g) => (!g.dims.pending && g.dims.dim === "overworld" ? { active: g.ufoInterior.active, crew: g.mobs.mobs.filter((m) => m.crew).length, enabled: g.player.enabled, nori: g.companion?.state, loans: g.inventory.slots.filter((s) => s && /\(ship's\)/.test(s.tag?.name || "")).length } : null), null, 20000);
  assert(cut && !cut.active && cut.crew === 0 && cut.enabled && cut.loans === 0, `cut short: ${JSON.stringify(cut)}`);
});

// ---------- Online ----------

if (!args.solo && (!args.only || "online".includes(String(args.only).toLowerCase()))) {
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
  await browserCheck("online: a guest swallowed (Nori there too, the guest's own): the host sees them vanish, then flying the saucer; the host's game goes on", async () => {
    await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED + 1}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
    await host.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
    await host.click("#menu-mp-btn");
    await host.fill("#mp-nick", "Alice");
    await host.click("#mp-host-btn");
    const code = await untilOn(host, (g) => g.net.code, null, 30000);
    assert(code, "no room code");
    await host.click("#mp-lobby-play");
    await host.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
    await vOn(host, noDraw);
    await host.evaluate(HELPERS);
    await vOn(host, () => window.__r23.prep({ swallow: "never" }));
    await guest.goto(`http://127.0.0.1:${PORT}/index.html?join=${code}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
    await guest.waitForSelector("#mp-join-boot:not(.hidden)", { timeout: 30000 });
    await guest.fill("#mp-boot-nick", "Bob");
    await guest.click("#mp-boot-join");
    await guest.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
    assert(await untilOn(guest, (g) => g.mp.stateLoaded, null, 150000), "the host's state never arrived");
    await vOn(guest, noDraw);
    await playOn(guest).catch(() => {});
    await playOn(host).catch(() => {});
    await guest.evaluate(HELPERS);
    const seen0 = await untilOn(host, (g) => [...g.mp.players.remotes.values()].some((r) => r.seen), null, 30000);
    assert(seen0, "the host sees the guest");
    // The guest is swallowed (forced).
    const r = await vOn(guest, (g) => {
      window.__r23.prep({ swallow: "always" });
      g.ufoInterior.force = true;
      return window.__r23.abduct();
    });
    assert(r.active && !r.dead, `the guest swallowed: ${JSON.stringify(r)}`);
    await untilOn(guest, () => window.__r23.state().phase === "fight", null, 40000);
    const gn = await vOn(guest, () => window.__r23.nori());
    assert(gn && !gn.dead && gn.own, `the guest's own Nori in the level: ${JSON.stringify(gn)}`);
    const gone = await untilOn(host, (g) => ([...g.mp.players.remotes.values()].every((x) => !x.seen) ? true : null), null, 15000);
    assert(gone, "the host doesn't see the guest any more (another dimension)");
    const hostOk = await vOn(host, (g) => ({ dim: g.dims.dim, active: g.ufoInterior.active, dead: g.player.dead, crew: g.mobs.mobs.filter((m) => m.crew).length }));
    assert(hostOk.dim === "overworld" && !hostOk.active && !hostOk.dead && hostOk.crew === 0, `the host untouched: ${JSON.stringify(hostOk)}`);
    // Straight to the controls (the story's beats were tested alone): seize.
    await vOn(guest, (g) => {
      const ui = g.ufoInterior;
      ui.crew?.captain && (ui.crew.captain.phase = "gone");
      ui.onCaptainDown("test");
      return ui.seize();
    });
    const out = await untilOn(guest, (g) => (g.ufoInterior.phase === "idle" && g.vehicles.active?.type === "ufo" ? { dim: g.dims.dim, nid: g.vehicles.active.net?.nid } : null), null, 30000);
    assert(out && out.dim === "overworld", `the guest flies the saucer: ${JSON.stringify(out)}`);
    const seenUfo = await untilOn(host, (g) => {
      const back = [...g.mp.players.remotes.values()].some((x) => x.seen);
      const ufo = g.vehicles.vehicles.find((x) => x.type === "ufo" && x.net && x.net.owner !== g.net.pid);
      return back && ufo ? { back, nid: ufo.net.nid } : null;
    }, null, 20000);
    assert(seenUfo, "the host sees the guest again, in a piloted UFO");
    const hostAlive = await vOn(host, (g) => ({ state: g.gameState, dead: g.player.dead, nori: g.mobs.mobs.filter((m) => m.kind === "companion").length }));
    assert(hostAlive.state === "playing" && !hostAlive.dead, `the host's game goes on: ${JSON.stringify(hostAlive)}`);
    console.log(`    the guest's saucer: nid ${seenUfo.nid} on the host`);
  });
  await browserCheck("online: the host swallowed: the guest sees the host vanish; the guest's game goes on; the host comes back", async () => {
    await vOn(guest, (g) => {
      if (g.vehicles.active) g.vehicles.exit({ force: true });
      return true;
    });
    const r = await vOn(host, (g) => {
      window.__r23.prep({ swallow: "always" });
      return window.__r23.abduct();
    });
    assert(r.active && !r.dead, `the host swallowed: ${JSON.stringify(r)}`);
    const lab = await untilOn(host, () => (window.__r23.state().phase === "fight" ? window.__r23.ui().crew.list.length : null), null, 60000);
    assert(lab >= 4, `the host's level runs, with its crew: ${lab}`);
    const gone = await untilOn(guest, (g) => ([...g.mp.players.remotes.values()].every((x) => !x.seen) ? true : null), null, 15000);
    assert(gone, "the guest doesn't see the host (another dimension)");
    const guestOk = await vOn(guest, (g) => ({ dim: g.dims.dim, active: g.ufoInterior.active, dead: g.player.dead, crew: g.mobs.mobs.filter((m) => m.crew).length, state: g.gameState }));
    assert(guestOk.dim === "overworld" && !guestOk.active && !guestOk.dead && guestOk.crew === 0 && guestOk.state !== "start", `the guest untouched: ${JSON.stringify(guestOk)}`);
    // The host's crew never shows up at the guest's (the host's creatures of another dimension).
    await new Promise((res) => setTimeout(res, 2000));
    const ghosts = await vOn(guest, (g) => g.mobs.mobs.filter((m) => m.crew || (m.net && /alien/.test(m.kind || ""))).length);
    assert(ghosts === 0, `no crew at the guest's: ${ghosts}`);
    await vOn(host, (g) => g.dims.toSpawn());
    const back = await untilOn(guest, (g) => ([...g.mp.players.remotes.values()].some((x) => x.seen) ? true : null), null, 30000);
    assert(back, "the guest sees the host again");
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
