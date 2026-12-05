// Round 23, track G: swallowed by a UFO (js/ufo-interior.js, the level
// js/ufo-interior-level.js, the look js/ufo-interior-scene.js, the crew
// js/ufo-interior-crew.js).
// Node: the pocket dimension's generator (the floors, the walls, the
// windows; worker-safe), the registry's entry (never saved).
// In the browser:
// - the dice: about 35% of abductions in Survival, never in a world's first
//   minutes, never in Creative, the "Swallowed by a UFO" setting (always /
//   never) and the tests' one-shot override;
// - the abduction hook: the player isn't killed, wakes inside (the white,
//   the blur, held on the table, the crew's lines), then can move;
// - the crew: frozen (not moving) until a shot, then panicking, hiding,
//   pleading; a zap does 1 point;
// - the story: the lab door, the corridor, the weapon locker (a laser
//   blaster), the hall's gravity field (a long fall: no damage) and lift,
//   the bridge, the captain (a fight, a surrender), F at the console;
// - the ending: the Overworld where it happened, flying a UFO (the player's,
//   kept);
// - a save inside: on the ground where it happened ("was it a dream?" on the
//   next load); dying inside: the normal respawn, the level over, dropped
//   things back on Earth;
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
  await check("the level: a pocket dimension (code 23, not saved), its generator makes the floors, walls and windows", async () => {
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
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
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
    return { phase: ui.phase, active: ui.active, dim: g.dims.dim, pending: !!g.dims.pending, events: ui.events.map((e) => e.name), objective: ui.objective || "", pos: [P.x, P.y, P.z], enabled: g.player.enabled, health: g.player.health, dead: g.player.dead, white: ui.whiteness, filter: document.querySelector("canvas")?.style.filter || "", last: ui.lastLine || "" };
  };
  H.crew = () => (H.ui().crew?.list || []).map((c) => ({ name: c.name, role: c.role, state: c.state, phase: c.phase, dead: c.m.dead, x: c.m.pos.x, y: c.m.pos.y, z: c.m.pos.z, kind: c.m.kind || c.m.type, hp: c.m.health }));
  H.shoot = (to) => {
    const eye = g.player.getEyePosition();
    const dir = new T.Vector3(to[0], to[1], to[2]).sub(eye).normalize();
    g.lasers.fire({ from: eye, dir, owner: "player", damage: 6, sound: false });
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

await browserCheck("boot: a world, playing", async () => {
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play();
  await page.evaluate(HELPERS);
  L2 = await page.evaluate(async () => {
    const m = await import("./js/ufo-interior-level.js");
    return { FY: m.FY, SPOTS: m.SPOTS, HALL: m.HALL, BRIDGE: m.BRIDGE, LIFTS: m.LIFTS, LAB: m.LAB };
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

await browserCheck("swallowed: no death; the wake-up (white, blur, held on the table, the crew talking), then free to move", async () => {
  await v(() => window.__r23.prep({ swallow: "always" }));
  await frames(3);
  retSpot = await v((g) => [g.player.position.x, g.player.position.z]);
  const r = await v(() => window.__r23.abduct());
  assert(!r.dead && r.abducted === 0 && r.active && r.dim === "ufo_interior", `swallowed: ${JSON.stringify(r)}`);
  assert(r.ufoState === "leave", `the ship flies off: ${r.ufoState}`);
  const w = await until(() => (window.__r23.state().phase === "wake" ? window.__r23.state() : null), null, 30000);
  assert(w, "woke up");
  await sleep(500);
  const early = await v(() => window.__r23.state());
  assert(!early.enabled && early.white > 0.6 && /blur/.test(early.filter), `held, white and blurry: ${JSON.stringify(early)}`);
  await sleep(1800);
  await shot("01-wake-blurry");
  const mid = await v(() => window.__r23.state());
  assert(mid.white < early.white, `the white fades: ${early.white} -> ${mid.white}`);
  await sleep(2300);
  await shot("02-wake-crew-talking");
  const lab = await until(() => (window.__r23.state().phase === "lab" ? window.__r23.state() : null), null, 40000);
  assert(lab && lab.enabled && !lab.filter && lab.white === 0, `free: ${JSON.stringify(lab)}`);
  assert(/escape the lab/i.test(lab.objective), `the objective: ${lab.objective}`);
  const lines = await v(() => window.__r23.ui()._sayQueue.length + (window.__r23.ui().lastLine ? 1 : 0));
  assert(lines > 0, "the crew talked");
  const T = L2.SPOTS.table;
  assert(Math.abs(lab.pos[0] - T.x) < 1.5 && Math.abs(lab.pos[2] - T.z) < 1.5, `on the table: ${lab.pos}`);
  await shot("03-lab");
  // The specimen jars (a cow, a confused villager...), behind the table.
  const keep = await v(() => [...window.__r23.state().pos]);
  await v((g, a) => {
    window.__r23.tp(3, a.FY, 0.5);
    window.__r23.look(-8.6, a.FY + 2.2, 4.5);
  }, L2);
  await sleep(700);
  await shot("03b-specimen-jars");
  await v((g, p) => window.__r23.tp(p[0], p[1], p[2], -Math.PI / 2, 0), keep);
});

await browserCheck("the crew: frozen until a shot (not moving), then panicking, hiding, pleading; a zap does 1 point", async () => {
  const c0 = await v(() => window.__r23.crew());
  assert(c0.length >= 15, `a crew: ${c0.length}`);
  const frozen = c0.filter((c) => c.state === "frozen");
  assert(frozen.length >= c0.length - 2, `frozen at first: ${c0.map((c) => c.state).join(",")}`);
  await sleep(2000);
  const c1 = await v(() => window.__r23.crew());
  const moved = c1.filter((c, i) => c.role !== "captain" && Math.hypot(c.x - c0[i].x, c.z - c0[i].z) > 0.6);
  assert(moved.length === 0, `nobody moves while frozen: ${moved.map((c) => c.name).join(",")}`);
  // A shot in the lab (at the far wall): panic.
  await v(() => window.__r23.shoot([-12, 41.5, 4]));
  await sleep(2500);
  const c2 = await v(() => window.__r23.crew());
  const lab = c2.filter((c) => Math.hypot(c.x, c.z) < 16);
  const shaken = lab.filter((c) => c.state !== "frozen");
  assert(shaken.length >= Math.max(1, lab.length - 1), `the lab's crew panics: ${lab.map((c) => `${c.name}:${c.state}`).join(",")}`);
  const ran = await until((g, c0) => { const n = window.__r23.crew().filter((c, i) => c0[i] && Math.hypot(c.x - c0[i].x, c.z - c0[i].z) > 0.8).length; return n >= 1 ? n : null; }, c0, 20000);
  assert(ran >= 1, "they run");
  await shot("04-crew-panic");
  // A zap: 1 point.
  const dmg = await v((g) => {
    const ui = window.__r23.ui();
    g.player.health = 20;
    const c = ui.crew.list.find((x) => !x.m.dead && x.role !== "captain");
    g.player.position.set(c.m.pos.x + 3, c.m.pos.y, c.m.pos.z);
    g.player.syncCamera?.();
    const before = g.player.health;
    ui.crew.zap(c.m, { spread: 0 });
    // the bolt's flight
    for (let i = 0; i < 30; i++) g.lasers.update(1 / 30);
    return { before, after: g.player.health, zaps: ui.crew.stats.zaps };
  });
  assert(dmg.before - dmg.after <= 1.01 && dmg.zaps >= 1, `a zap: ${JSON.stringify(dmg)}`);
  console.log(`    a zap took ${dmg.before - dmg.after} point(s)`);
  await v((g) => {
    g.player.health = 20;
    const T = window.__r23.ui();
    return T;
  }).catch(() => {});
  await v(() => window.__r23.tp(2, 40, 0, -Math.PI / 2, 0));
});

await browserCheck("the story: the lab door, the corridor, the weapon locker (a laser blaster), the hall, the bridge", async () => {
  const S = L2.SPOTS;
  const FY = L2.FY;
  // To the lab's door: it opens.
  await v((g, a) => window.__r23.tp(10, a.FY, 0, -Math.PI / 2, 0), { FY });
  await until(() => window.__r23.ui().beats.labDoor, null, 5000);
  await sleep(600);
  await shot("05-lab-door-open");
  await v((g, a) => window.__r23.tp(20, a.FY, 0, -Math.PI / 2, 0), { FY });
  const cor = await until(() => (window.__r23.state().phase === "locker" ? window.__r23.state() : null), null, 5000);
  assert(cor && /weapon locker/i.test(cor.objective), `the corridor: ${JSON.stringify(cor)}`);
  await sleep(300);
  await shot("06-corridor");
  // The weapon locker.
  const hadGun = await v((g) => g.inventory.slots.some((s) => s && s.id === 292));
  await v((g) => {
    // (no gun of their own: the locker gives one)
    g.inventory.slots.forEach((s, i) => {
      if (s && s.id === 292) g.inventory.slots[i] = null;
    });
    return true;
  });
  await v((g, a) => window.__r23.tp(a.S.locker.x, a.FY, a.S.locker.z + 2.5, Math.PI, 0), { S, FY });
  const armed = await until(() => (window.__r23.state().phase === "bridge" ? window.__r23.state() : null), null, 6000);
  assert(armed && armed.events.includes("weapon"), `the locker: ${JSON.stringify(armed)}`);
  const gun = await v((g) => ({ has: g.inventory.slots.some((s) => s && s.id === 292), held: g.inventory.selectedStack?.id, hall: g.ufoInterior.scene?.doors.hall.want === 1 }));
  assert(gun.has && gun.held === 292 && gun.hall, `the ZAP-O-MATIC in hand, the hall open: ${JSON.stringify(gun)} (had one before: ${hadGun})`);
  await sleep(500);
  await shot("07-weapon-locker");
  // The hall: its scale (the engine, the windows, Earth below).
  await v((g, a) => window.__r23.tp(a.HALL.x0 + 3, a.FY + 1, 6, -Math.PI / 2 + 0.25, 0.12), L2);
  await sleep(1200);
  await shot("08-hall-scale");
  await v((g, a) => {
    window.__r23.tp(110, a.FY + 1, 30, 0, 0);
    window.__r23.look(110, a.FY - 20, 60);
  }, L2);
  await sleep(900);
  await shot("09-window-earth");
  // The gravity field: a long fall from the high bridge does no damage.
  const fall = await v((g, a) => {
    g.player.health = 20;
    window.__r23.tp(110, a.FY + 12, 0);
    return true;
  }, L2);
  void fall;
  await until((g, a) => g.player.onGround && g.player.position.y < a.FY + 2 && g.player.position.y > a.FY - 3, L2, 8000);
  const afterFall = await v((g) => ({ h: g.player.health, y: g.player.position.y }));
  // (the deck below the high bridge may be the floor; either way: no damage)
  assert(afterFall.h === 20, `no fall damage in the field: ${JSON.stringify(afterFall)}`);
  // A lift carries the player up.
  const lift = L2.LIFTS[0];
  await v((g, a) => window.__r23.tp(a.l.x, a.l.y0 + 0.1, a.l.z), { l: lift });
  const up = await until((g, a) => g.player.position.y > a.l.y0 + 6, { l: lift }, 6000);
  assert(up, "the lift carries the player up");
  await sleep(400);
  await shot("10-gravity-lift");
  // The bridge.
  await v((g, a) => window.__r23.tp(a.HALL.x1 - 6, a.FY, 0, -Math.PI / 2, 0), L2);
  await until(() => window.__r23.ui().beats.bridgeDoor, null, 5000);
  await sleep(700);
  await shot("11-bridge-door");
});

await browserCheck("the captain: walks onto the bridge -> the boss (a speech, a fight with slow zaps), surrenders, flees in his pod; F at the console seizes the ship", async () => {
  await v((g, a) => window.__r23.tp(a.BRIDGE.x + 3, a.FY, 0.5, -Math.PI / 2, 0), L2);
  const boss = await until(() => (window.__r23.state().phase === "boss" ? window.__r23.state() : null), null, 5000);
  assert(boss && /zorgax/i.test(boss.objective), `the boss: ${JSON.stringify(boss)}`);
  await sleep(2500);
  await v((g) => {
    const c = window.__r23.ui().crew.captain.m;
    window.__r23.look(c.pos.x, c.pos.y + 1.4, c.pos.z);
  });
  await shot("12-captain-speech");
  // Shoot him: the fight, then the surrender.
  await v((g) => {
    g.player.health = 20;
    const c = window.__r23.ui().crew.captain.m;
    g.mobs._hurt(c, 8, null, 0, true);
    return true;
  });
  const fight = await until(() => (window.__r23.ui().crew.captain.phase === "fight" ? true : null), null, 5000);
  assert(fight, "the fight");
  await sleep(4000);
  await v((g) => {
    const c = window.__r23.ui().crew.captain.m;
    window.__r23.look(c.pos.x, c.pos.y + 1.4, c.pos.z);
  });
  await shot("13-captain-fight");
  const hurt = await v((g) => ({ h: g.player.health, zaps: window.__r23.ui().crew.stats.zaps }));
  assert(hurt.h >= 14, `silly, not hard: ${JSON.stringify(hurt)}`);
  // Knock him down to 30%.
  for (let i = 0; i < 12; i++) {
    const done = await v((g) => {
      const c = window.__r23.ui().crew.captain;
      if (c.phase !== "fight") return true;
      c.m.invulnerable = 0;
      g.mobs._hurt(c.m, 8, null, 0, true);
      return false;
    });
    if (done) break;
    await sleep(300);
  }
  const plead = await until(() => (["plead", "flee", "gone"].includes(window.__r23.ui().crew.captain?.phase) ? window.__r23.ui().crew.captain.phase : null), null, 5000);
  assert(plead, "he gives up");
  await sleep(1200);
  await shot("14-captain-surrenders");
  const ctrl = await until(() => (window.__r23.state().phase === "controls" ? window.__r23.state() : null), null, 90000);
  assert(ctrl && /seize the controls/i.test(ctrl.objective), `the controls: ${JSON.stringify(ctrl)}`);
  assert(ctrl.events.includes("captain_surrender") || ctrl.events.includes("captain_ko"), `the captain down: ${ctrl.events}`);
  const pod = await until(() => (window.__r23.state().events.includes("pod") ? true : null), null, 90000);
  assert(pod, "he flees in the escape pod");
  // F at the console.
  await v((g, a) => window.__r23.tp(a.SPOTS.pilot.x - 1.5, a.FY, a.SPOTS.pilot.z, -Math.PI / 2, 0), L2);
  await until(() => document.getElementById("ufoi-hint")?.style.display === "block", null, 3000);
  await shot("15-seize-controls");
  await v(() => window.__r23.press("KeyF"));
  const leaving = await until(() => (window.__r23.state().events.includes("seize") ? window.__r23.state() : null), null, 3000);
  assert(leaving, "F seizes the ship");
  await sleep(1000);
  await shot("16-leaving-white");
});

await browserCheck("the ending: back in the Overworld where it happened, flying THAT saucer (a piloted UFO, kept)", async () => {
  const done = await until(() => (window.__r23.state().phase === "idle" ? window.__r23.state() : null), null, 60000);
  assert(done && done.events.includes("piloting") && done.events.includes("done"), `ended: ${JSON.stringify(done)}`);
  const r = await v((g) => {
    const a = g.vehicles.active;
    return { dim: g.dims.dim, type: a?.type, keep: a?.keep, stolen: a?.stolen, x: a?.pos.x, y: a?.pos.y, z: a?.pos.z, mode: a?.cameraModes?.[a.cameraMode], enabled: g.player.enabled, filter: document.querySelector("canvas").style.filter };
  });
  assert(r.dim === "overworld" && r.type === "ufo" && r.keep && r.stolen, `flying it: ${JSON.stringify(r)}`);
  assert(Math.hypot(r.x - retSpot[0], r.z - retSpot[1]) < 40, `where it happened: ${JSON.stringify(r)} vs ${retSpot}`);
  assert(!r.filter, "no blur left");
  await sleep(800);
  await shot("17-piloting-the-saucer");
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
  // The level's things are gone; out of the saucer: it stays.
  const left = await v((g) => ({ crew: g.mobs.mobs.filter((m) => m.crew).length, dom: !!document.getElementById("ufoi-objective") && document.getElementById("ufoi-objective").style.opacity }));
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

await browserCheck("a save inside: on the ground where it happened (no dimension), and 'was it a dream?' after a reload", async () => {
  await play();
  await v((g) => {
    for (const x of [...g.vehicles.vehicles]) g.vehicles.remove(x);
    window.__r23.prep({ swallow: "always" });
    return true;
  });
  await frames(3);
  const at = await v((g) => [g.player.position.x, g.player.position.z]);
  await v(() => window.__r23.abduct());
  await until(() => window.__r23.state().phase === "lab" || window.__r23.state().phase === "wake", null, 30000);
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
  const r = await until((g) => (!g.ufoInterior._dream && !g.dims.pending ? { dim: g.dims.dim, x: g.player.position.x, z: g.player.position.z, active: g.ufoInterior.active } : null), null, 15000);
  assert(dream0 && r && r.dim === "overworld" && !r.active, `back on the ground: ${JSON.stringify(r)} (dream ${dream0})`);
  assert(Math.hypot(r.x - at[0], r.z - at[1]) < 4, `where it happened: ${JSON.stringify(r)} vs ${at}`);
});

await browserCheck("dying inside: the normal respawn in the Overworld; the level over; dropped things back on Earth", async () => {
  await play();
  await v(() => window.__r23.prep({ swallow: "always" }));
  await frames(3);
  await v(() => window.__r23.abduct());
  await until(() => window.__r23.state().phase === "lab", null, 30000);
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
  await until(() => window.__r23.state().phase === "lab", null, 30000);
  // Cut short (a teleport home: the dimension changes): over, cleanly.
  await v((g) => g.dims.toSpawn());
  const cut = await until((g) => (!g.dims.pending && g.dims.dim === "overworld" ? { active: g.ufoInterior.active, crew: g.mobs.mobs.filter((m) => m.crew).length, enabled: g.player.enabled } : null), null, 20000);
  assert(cut && !cut.active && cut.crew === 0 && cut.enabled, `cut short: ${JSON.stringify(cut)}`);
});

await browserCheck("frame time inside (the hall, everything on screen)", async () => {
  await play();
  await v(() => window.__r23.prep({ swallow: "always" }));
  await v(() => window.__r23.abduct());
  await until(() => window.__r23.state().phase === "lab", null, 30000);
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
  await browserCheck("online: a guest swallowed: the host sees them vanish, then flying the saucer; the host's game goes on", async () => {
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
    await untilOn(guest, () => window.__r23.state().phase === "lab", null, 40000);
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
    const hostAlive = await vOn(host, (g) => ({ state: g.gameState, dead: g.player.dead }));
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
    const lab = await untilOn(host, () => (window.__r23.state().phase === "lab" ? window.__r23.ui().crew.list.length : null), null, 60000);
    assert(lab > 10, `the host's level runs, with its crew: ${lab}`);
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
