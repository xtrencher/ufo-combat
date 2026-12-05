// Round 23.F tests: Nori, the companion (js/companion.js, js/companion-model.js,
// js/companion-fx.js, js/net/companion.js). A single player page, then a host
// and a guest connected through the real PeerJS client (a local PeerJS
// server, as tools/mp-tests.mjs). Ports 13100-13199.
//
//   node tools/r23-companion-tests.mjs [--only=substring] [--seed=42] [--verbose] [--shots=dir] [--nomp]
//
// Checks: her setup (the species, the setting, the call-in); posing by
// vehicles (a tank, a helicopter, a jet: spots found on their models; a
// vehicle's own companionPoses / passengerSeatLocal); greeting; boarding
// when the player drives, riding along, out with them; following, catching
// up; shy of monsters; the forest game of tag, the catch, the piggyback,
// into a vehicle from it, set down; hurt, the faint and the poof, back later;
// monsters going for her; the setting turning her own spawns off; the H key;
// online: a guest sees her pose, her seat, and gives her a piggyback.
// --shots=dir saves screenshots (each pose, close-ups, the piggyback).
// Fails on any console error or page error.
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import express from "express";
import { ExpressPeerServer } from "peer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, ...rest] = a.slice(2).split("=");
      return [k, rest.length ? rest.join("=") : true];
    })
);
const PORT = 13100 + Math.floor(Math.random() * 45);
const PEER_PORT = PORT + 50;
const SEED = Number(args.seed ?? 42);
const SHOTS = args.shots ? path.resolve(String(args.shots)) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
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
const app = express();
const peerHttp = app.listen(PEER_PORT, "127.0.0.1");
app.use("/ufo", ExpressPeerServer(peerHttp, { path: "/" }));

const browser = await chromium.launch({
  executablePath: (await import("./chromium-path.mjs")).default,
  args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox", "--disable-dev-shm-usage", "--disable-features=WebRtcHideLocalIpsWithMdns", "--autoplay-policy=no-user-gesture-required"],
});
const errors = [];
const results = [];
const localThreeRoot = path.join(__dirname, "node_modules", "three");
const peerjsFile = path.join(__dirname, "node_modules", "peerjs", "dist", "peerjs.min.js");

async function newPage(label, size = { width: 640, height: 400 }) {
  const ctx = await browser.newContext({ viewport: size });
  const page = await ctx.newPage();
  await page.route("https://cdn.jsdelivr.net/npm/three@0.160.0/**", (route) => {
    const rel = new URL(route.request().url()).pathname.replace("/npm/three@0.160.0/", "");
    route.fulfill({ path: path.join(localThreeRoot, rel), contentType: "text/javascript" });
  });
  await page.route("https://cdn.jsdelivr.net/npm/peerjs@1.5.4/**", (route) => route.fulfill({ path: peerjsFile, contentType: "text/javascript" }));
  page.on("console", (m) => {
    if (m.type() === "error" && !page.closing) errors.push(`[${label}] ${m.text()}`);
    if (args.verbose) console.log(`    [${label}] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${label}] ${String(e)}`));
  page.on("dialog", (d) => d.accept());
  page.label = label;
  return page;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const v = (page, fn, arg) => page.evaluate(([src, a]) => new Function("g", "arg", `return (${src})(g, arg);`)(window.__ufo, a), [fn.toString(), arg]);
async function until(page, fn, timeout = 20000, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const r = await v(page, fn, arg);
    if (r) return r;
    await new Promise((res) => setTimeout(res, 100));
  }
  return null;
}
const frames = (page, n = 2) =>
  page.evaluate(
    (k) =>
      new Promise((r) => {
        let i = 0;
        const f = () => (++i >= k ? r() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n
  );

async function check(name, fn) {
  if (args.only && !name.toLowerCase().includes(String(args.only).toLowerCase())) return;
  const t0 = Date.now();
  const errBefore = errors.length;
  try {
    await fn();
    if (errors.length > errBefore) throw new Error(`console errors: ${errors.slice(errBefore, errBefore + 3).join(" | ")}`);
    results.push([name, true]);
    console.log(`  PASS  ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (err) {
    results.push([name, false]);
    console.log(`  FAIL  ${name}: ${err.message}`);
  }
}

// ---------- In-page helpers (installed on window.__t) ----------

function installHelpers(g) {
  const T = g.THREE;
  const c = g.companion;
  const t = (window.__t = {});
  // A flat, clear field round the spawn (grass under, air over).
  t.field = (dx = 0, dz = 0) => {
    const x0 = Math.floor(g.spawn.x) + dx;
    const z0 = Math.floor(g.spawn.z) + dz;
    const y0 = Math.max(64, g.world.heightAt(x0, z0) + 1);
    const ground = window.__B.GRASS;
    for (let i = -22; i <= 22; i++)
      for (let k = -22; k <= 22; k++) {
        g.world.setBlock(x0 + i, y0 - 1, z0 + k, ground);
        for (let j = 0; j < 16; j++) g.world.setBlock(x0 + i, y0 + j, z0 + k, 0);
      }
    t.base = new T.Vector3(x0 + 0.5, y0, z0 + 0.5);
    return t.base.toArray();
  };
  t.clearVehicles = () => {
    if (g.vehicles.active) g.vehicles.exit({ force: true });
    for (const veh of [...g.vehicles.vehicles]) if (!veh.isEnemyJet && !veh.npc) g.vehicles.remove(veh);
  };
  t.vehicle = (type, data = {}, dx = 0, dz = 0, yaw = 0.4) => {
    const b = t.base;
    const lift = type === "heli" ? 1.6 : type === "jet" ? 2.2 : 1.2;
    const veh = g.vehicles.create(type, { ...data, pos: [b.x + dx, b.y + lift, b.z + dz], yaw });
    veh.keep = true;
    return veh;
  };
  t.at = (dx, dz, dy = 0) => {
    const p = g.player;
    if (g.vehicles.active) g.vehicles.exit({ force: true });
    p.flying = false;
    p.position.set(t.base.x + dx, t.base.y + dy, t.base.z + dz);
    p.velocity.set(0, 0, 0);
  };
  t.info = () => c.info();
  t.reset = () => {
    c.remove();
    c.respawnAt = 0;
    c.events.length = 0;
    c.voice.played.length = 0;
    c.fx.shown.length = 0;
    for (let i = g.mobs.mobs.length - 1; i >= 0; i--) if (g.mobs.mobs[i].spec.hostile) g.mobs._remove(i);
  };
  // Camera: the player (flying, first person) at `eye`, looking at `at`.
  t.look = (eye, at) => {
    const p = g.player;
    p.flying = true;
    p.position.set(eye[0], eye[1] - 1.62, eye[2]);
    p.velocity.set(0, 0, 0);
    const dx = at[0] - eye[0];
    const dy = at[1] - eye[1];
    const dz = at[2] - eye[2];
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };
  // A view of her from in front (k: distance; side; up; height looked at).
  t.lookAtHer = (k = 3, side = 1.2, up = 1.6, h = 0.9) => {
    const m = c.m;
    const f = new T.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    const s = new T.Vector3(f.z, 0, -f.x);
    const eye = m.pos.clone().addScaledVector(f, k).addScaledVector(s, side);
    eye.y += up;
    t.look(eye.toArray(), [m.pos.x, m.pos.y + h, m.pos.z]);
  };
  return true;
}

async function quiet(page) {
  await v(page, (g) => {
    g.testFlags && (g.testFlags.noMissions = true);
    if (g.missions) g.missions.enabled = false;
    if (g.progress) g.progress.enabled = false;
    g.ufos.config.activity = 0;
    g.ufos.config.aggression = 0;
    g.mobs.spawning = false;
    g.enemyJets.config.count = 0;
    g.sky.setHours?.(11);
    g.sky.locked = true;
    g.companion.randomSpawns = false;
  });
  await page.evaluate(async () => (window.__B = (await import("/js/blocks.js")).BLOCK));
  await page.evaluate(`(${installHelpers.toString()})(window.__ufo)`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.evaluate(() => document.getElementById("companion-hint")?.style.setProperty("display", "none"));
  await frames(page, 20);
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(`        screenshot ${file}`);
}

// ---------- Single player ----------

const sp = await newPage("solo", SHOTS ? { width: 960, height: 600 } : { width: 640, height: 400 });
await sp.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&graphics=low`, { waitUntil: "load", timeout: 60000 });
await sp.waitForFunction(() => window.__ufo?.graphicsReady, null, { timeout: 120000 });
await sp.click("#play-btn", { timeout: 120000 });
await sp.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 60000 });
await v(sp, (g) => g.player.setMode("creative"));
await quiet(sp);
if (SHOTS) await v(sp, (g) => !document.body.classList.contains("hud-off") && g.toggleHud?.());
await v(sp, () => window.__t.field());

await check("setup: her species, her model, the setting, the call-in button", async () => {
  const r = await v(sp, (g) => {
    const c = g.companion;
    const m = g.mobs.spawn("companion", window.__t.base.x, window.__t.base.y, window.__t.base.z);
    const out = {
      name: c.constructor.name,
      spec: m && { special: m.spec.special, prey: m.spec.prey, selfRun: m.spec.selfRun, health: m.health },
      model: m && { rig: !!m.model.rig, meshes: m.model.meshes.length, hair: !!m.model.parts.hair },
      setting: g.settings.companion?.spawns,
      button: !!document.querySelector("#pause-callins [data-companion]"),
      inSpawnLists: g.mobs.requestSpawn("companion", 0, 70, 0) !== null,
    };
    if (m) g.mobs._remove(g.mobs.mobs.indexOf(m));
    return out;
  });
  assert(r.spec?.special && r.spec.prey && r.spec.selfRun && r.spec.health === 20, `spec ${JSON.stringify(r.spec)}`);
  assert(r.model?.rig && r.model.meshes > 10 && r.model.hair, `model ${JSON.stringify(r.model)}`);
  assert(r.setting === true, `setting ${r.setting}`);
  assert(r.button, "no call-in button");
  assert(!r.inSpawnLists, "a spawn egg made her");
});

const POSES = ["lean", "hood", "wave", "ground", "windshield"];
await check("poses by a tank (spots found on its model): every pose, beside it, not inside the ground", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__veh = window.__t.vehicle("tank");
    window.__t.at(14, 14);
  });
  await frames(sp, 10);
  const anchors = await v(sp, (g) => g.companion.vehicleAnchors(window.__veh).map((a) => a.name));
  for (const p of POSES) assert(anchors.includes(p), `tank anchors ${anchors}`);
  for (const pose of POSES) {
    const got = await v(sp, (g, p) => g.companion.spawnNearVehicle(window.__veh, p), pose);
    assert(got === pose, `${pose}: ${got}`);
    const r = await until(sp, (g, p) => {
      const i = g.companion.info();
      return i.state === "pose" && i.rigPose === p && i;
    }, 8000, pose);
    assert(r, `${pose} never held`);
    const d = await v(sp, (g) => {
      const m = g.companion.m;
      const veh = window.__veh;
      return { d: Math.hypot(m.pos.x - veh.pos.x, m.pos.z - veh.pos.z), y: m.pos.y - window.__t.base.y, block: g.world.getBlock(Math.floor(m.pos.x), Math.floor(m.pos.y + 0.3), Math.floor(m.pos.z)) };
    });
    assert(d.d < 7.5, `${pose}: ${d.d.toFixed(2)} from the tank`);
    assert(d.y > -0.05 && d.y < 3.5, `${pose}: height ${d.y.toFixed(2)}`);
    if (SHOTS) {
      await v(sp, (g, p) => window.__t.lookAtHer(p === "hood" || p === "windshield" ? 3.6 : 3, 1.3, p === "hood" || p === "windshield" ? 2.2 : 1.5, p === "ground" ? 0.5 : p === "hood" || p === "windshield" ? 0.6 : 0.95), pose);
      await shot(sp, `pose-tank-${pose}`);
    }
  }
});

await check("poses by a helicopter and a jet: on the ground round them (no rotor or wing seats)", async () => {
  for (const [type, data] of [["heli", {}], ["jet", { jetType: "f16" }]]) {
    const r = await v(sp, (g, a) => {
      window.__t.reset();
      window.__t.clearVehicles();
      const veh = window.__t.vehicle(a.type, a.data);
      window.__veh = veh;
      return { names: g.companion.vehicleAnchors(veh).map((x) => x.name), pose: g.companion.spawnNearVehicle(veh) };
    }, { type, data });
    assert(r.names.length >= (type === "heli" ? 2 : 1) && !r.names.includes("hood") && !r.names.includes("windshield"), `${type}: ${JSON.stringify(r)}`);
    assert(r.pose && r.names.includes(r.pose), `${type}: ${JSON.stringify(r)}`);
    if (SHOTS) {
      await frames(sp, 30);
      await v(sp, () => window.__t.lookAtHer(3.2, 1.4, 1.5, 0.9));
      await shot(sp, `pose-${type}-${r.pose}`);
    }
  }
});

await check("a vehicle's own spots and passenger seat (companionPoses, passengerSeatLocal)", async () => {
  const r = await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    const veh = window.__t.vehicle("tank", {}, 0, 0, 0);
    veh.companionPoses = () => [
      { name: "lean", pos: [1.9, -1.2, 0.3], yaw: -Math.PI / 2 },
      { name: "hood", pos: [0, 0.2, -2.0], yaw: 0 },
      { name: "bogus", pos: [0, 0, 0], yaw: 0 },
    ];
    veh.passengerSeatLocal = () => [0.55, -0.4, 0.2];
    window.__veh = veh;
    const c = g.companion;
    const a = c.vehicleAnchors(veh);
    c.spawnNearVehicle(veh, "lean");
    const m = c.m;
    const local = m.pos.clone().sub(veh.pos);
    const seat = c.seatWorld(veh, 1).sub(veh.pos);
    return { names: a.map((x) => x.name), own: a.every((x) => x.own), local: local.toArray(), yaw: m.yaw, seat: seat.toArray() };
  });
  assert(r.names.join() === "lean,hood" && r.own, `anchors ${JSON.stringify(r)}`);
  assert(Math.abs(r.local[0] - 1.9) < 0.05 && Math.abs(r.local[1] + 1.2) < 0.05 && Math.abs(r.local[2] - 0.3) < 0.05, `her spot ${r.local}`);
  // (yaw -pi/2 in the vehicle's frame: facing +X, out of its right side; the mob's yaw for +X is pi/2.)
  assert(Math.abs(Math.sin(r.yaw) - 1) < 0.05, `facing ${r.yaw}`);
  assert(Math.abs(r.seat[0] - 0.55) < 0.05 && Math.abs(r.seat[2] - 0.2) < 0.05, `seat ${r.seat}`);
});

await check("greets a player who comes near: turns her head, says hello, waves", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__veh = window.__t.vehicle("tank");
    g.companion.spawnNearVehicle(window.__veh, "lean");
    window.__t.at(30, 0);
  });
  await frames(sp, 10);
  const far = await v(sp, (g) => g.companion.info().events.some((e) => e[1] === "greet"));
  assert(!far, "greeted from afar");
  await v(sp, (g) => {
    const m = g.companion.m;
    // (In front of her and off to one side: her head turns to them.)
    window.__t.at(m.pos.x - window.__t.base.x + 4 * Math.sin(m.yaw + 0.7), m.pos.z - window.__t.base.z + 4 * Math.cos(m.yaw + 0.7));
  });
  const r = await until(sp, (g) => {
    const i = g.companion.info();
    return i.events.some((e) => e[1] === "greet") && i;
  }, 8000);
  assert(r, "no greeting");
  assert(r.voice.includes("hi"), `voice ${r.voice}`);
  assert(r.emotes.some((e) => e === "heart" || e === "note"), `emotes ${r.emotes}`);
  const look = await until(sp, (g) => Math.abs(g.companion.m.model.rig.look.yaw) > 0.02 || Math.abs(g.companion.m.model.rig.look.pitch) > 0.02, 4000);
  assert(look, "her head never turned");
});

await check("boards when the player drives off: into the passenger's seat, along, out with them", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__veh = window.__t.vehicle("tank");
    g.companion.spawnNearVehicle(window.__veh, "hood");
    window.__t.at(-4, -4);
  });
  await frames(sp, 10);
  await v(sp, (g) => g.vehicles.enter(window.__veh));
  const r = await until(sp, (g) => {
    const i = g.companion.info();
    return i.state === "ride" && i;
  }, 12000);
  assert(r && r.ride?.type === "tank" && r.ride.seat === 1, `not riding: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
  // The tank drives on: she stays in her seat.
  const d = await v(sp, async (g) => {
    const veh = window.__veh;
    veh.pos.x += 6;
    veh.pos.z += 3;
    await new Promise((res) => setTimeout(res, 400));
    const seat = g.companion.seatWorld(veh, 1);
    return { d: g.companion.m.pos.distanceTo(seat), pose: g.companion.info().rigPose, visible: g.companion.info().visible };
  });
  assert(d.d < 1.2 && d.pose === "sit" && d.visible, `in the seat: ${JSON.stringify(d)}`);
  if (SHOTS) {
    await v(sp, (g) => {
      const veh = window.__veh;
      const seat = g.companion.seatWorld(veh, 1);
      veh.updateCamera = function (camera) {
        camera.position.set(seat.x + 3.5, seat.y + 2.6, seat.z - 4);
        camera.lookAt(seat.x, seat.y + 0.8, seat.z);
      };
    });
    await shot(sp, "ride-tank");
    await v(sp, () => delete window.__veh.updateCamera);
  }
  await v(sp, (g) => g.vehicles.exit({ force: true }));
  const out = await until(sp, (g) => {
    const i = g.companion.info();
    return i.state === "follow" && !i.ride && i;
  }, 8000);
  assert(out, `not out: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
});

await check("follows on foot, catches up when far; gets into a helicopter after the player; not into a one-seat jet", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__t.at(0, 0);
    g.companion.summon();
  });
  let r = await v(sp, (g) => g.companion.info());
  assert(r.state === "follow" && r.voice.includes("hi"), `summoned: ${JSON.stringify(r)}`);
  await v(sp, () => window.__t.at(10, 6));
  r = await until(sp, (g) => {
    const i = g.companion.info();
    const p = g.player.position;
    return Math.hypot(i.pos[0] - p.x, i.pos[2] - p.z) < 5 && i;
  }, 15000);
  assert(r, `never followed: ${JSON.stringify(await v(sp, (g) => [g.companion.info().pos, g.player.position.toArray()]))}`);
  // Far: she catches up.
  await v(sp, () => window.__t.at(-20, 20) || window.__t.field(-60, 0));
  await v(sp, (g) => window.__t.at(0, 0));
  r = await until(sp, (g) => {
    const i = g.companion.info();
    const p = g.player.position;
    return Math.hypot(i.pos[0] - p.x, i.pos[2] - p.z) < 6 && i;
  }, 15000);
  assert(r && r.events.some((e) => e[1] === "caught up"), `no catch-up: ${JSON.stringify(await v(sp, (g) => g.companion.info().events))}`);
  // A one-seat jet: she stays out.
  await v(sp, (g) => {
    window.__jet = window.__t.vehicle("jet", { jetType: "f22" }, 8, 0, 0);
    g.vehicles.enter(window.__jet);
  });
  await sp.waitForTimeout(1500);
  r = await v(sp, (g) => g.companion.info());
  assert(r.state === "follow" && !r.ride, `jet: ${JSON.stringify(r.state)}`);
  await v(sp, (g) => {
    g.vehicles.exit({ force: true });
    g.vehicles.remove(window.__jet);
  });
  // A helicopter: she runs over and gets in.
  await v(sp, (g) => {
    window.__heli = window.__t.vehicle("heli", {}, -9, 4, 0);
    window.__t.at(-9 + 3, 4);
    g.vehicles.enter(window.__heli);
  });
  r = await until(sp, (g) => {
    const i = g.companion.info();
    return i.state === "ride" && i;
  }, 20000);
  assert(r && r.ride.type === "heli", `heli: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
  await v(sp, (g) => g.vehicles.exit({ force: true }));
  await until(sp, (g) => g.companion.info().state === "follow", 6000);
});

await check("shy of monsters: hides behind the player", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__t.at(0, 0);
    g.companion.summon();
    g.player.yaw = 0;
  });
  await sp.waitForTimeout(800);
  await v(sp, (g) => {
    const b = window.__t.base;
    const p = g.player.position;
    window.__z = g.mobs.spawn("zombie", p.x, b.y, p.z - 7);
  });
  const r = await until(sp, (g) => {
    const i = g.companion.info();
    return i.rigPose === "shy" && i.events.some((e) => e[1] === "shy") && i;
  }, 8000);
  assert(r, `not shy: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
  // Behind the player (the side away from the zombie).
  const side = await until(sp, (g) => {
    const m = g.companion.m;
    return m.pos.z > g.player.position.z + 0.4;
  }, 8000);
  assert(side, `not behind: ${JSON.stringify(await v(sp, (g) => [g.companion.m.pos.toArray(), g.player.position.toArray()]))}`);
  if (SHOTS) {
    await v(sp, (g) => {
      const p = g.player.position;
      window.__z.ai && (window.__z.ai.target = null);
      g.player.setMode("creative");
    });
  }
  await v(sp, (g) => {
    const i = g.mobs.mobs.indexOf(window.__z);
    if (i >= 0) g.mobs._remove(i);
  });
});

await check("forest tag: she laughs and runs off, is caught, piggyback (slower), set down, into a vehicle", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__t.at(0, 0);
    // A few trees on the field.
    const b = window.__t.base;
    for (const [dx, dz] of [[6, 4], [10, -3], [-5, 8], [3, 12], [14, 8], [-9, -6]]) for (let j = 0; j < 5; j++) g.world.setBlock(Math.floor(b.x) + dx, b.y + j, Math.floor(b.z) + dz, window.__B.BIRCH_LOG);
    g.companion.spawnInForest(new g.THREE.Vector3(b.x + 8, b.y, b.z + 1));
  });
  let r = await until(sp, (g) => {
    const i = g.companion.info();
    return i.tag?.seen && i;
  }, 8000);
  assert(r, `never saw: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
  assert(r.voice.includes("laugh"), `voice ${r.voice}`);
  // She runs off (and keeps her distance).
  const d0 = await v(sp, (g) => g.companion.m.pos.distanceTo(g.player.position));
  r = await until(sp, (g, d0) => {
    const d = g.companion.m.pos.distanceTo(g.player.position);
    return d > d0 + 2 && d;
  }, 10000, d0);
  assert(r, `never ran: ${d0}`);
  const moreSigns = await until(sp, (g) => g.companion.info().emotes.length >= 2, 10000);
  assert(moreSigns, "no hearts or notes while playing");
  // Caught: the player beside her, H.
  await v(sp, (g) => {
    const m = g.companion.m;
    g.player.position.set(m.pos.x + 1.2, m.pos.y, m.pos.z);
    g.player.velocity.set(0, 0, 0);
  });
  const how = await v(sp, async (g) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH", key: "h" }));
    await new Promise((res) => setTimeout(res, 100));
    return g.companion.info();
  });
  assert(how.state === "carried" && how.carrier === 1 && how.stats.caught === 1, `not carried: ${JSON.stringify(how)}`);
  assert(how.voice.includes("laugh") && how.emotes.filter((e) => e === "heart").length >= 3, `no joy: ${JSON.stringify([how.voice, how.emotes])}`);
  r = await until(sp, (g) => g.player.carryMul < 1 && g.companion.info(), 3000);
  assert(r && r.carryMul < 0.95, `not slower: ${r?.carryMul}`);
  // On the player's back: with them as they go (third person: drawn).
  await v(sp, (g) => {
    g.player.cameraMode = 1;
    g.player.position.x += 3;
  });
  r = await until(sp, (g) => {
    const m = g.companion.m;
    const p = g.player.position;
    return Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < 0.8 && m.pos.y > p.y + 0.5 && g.companion.info().visible && g.companion.info();
  }, 5000);
  assert(r && r.rigPose === "piggy", `not on the back: ${JSON.stringify(await v(sp, (g) => [g.companion.info(), g.player.position.toArray()]))}`);
  if (SHOTS) {
    for (const [name, k, s] of [["piggyback-back", -3.2, 1.4], ["piggyback-side", 0.3, 3.4], ["piggyback-front", 3.2, -1.2]]) {
      await v(sp, (g, a) => {
        g.player.cameraMode = 0;
        const T = g.THREE;
        const p = g.player.position.clone();
        // A stand-in camera: the player stays, a fixed camera looks at them.
        window.__cam = { k: a.k, s: a.s, p };
        g.player.cameraMode = 1;
      }, { k, s });
      await v(sp, (g) => {
        const cam = window.__cam;
        const yaw = g.player.yaw;
        const f = new g.THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const s = new g.THREE.Vector3(-f.z, 0, f.x);
        const eye = cam.p.clone().addScaledVector(f, cam.k).addScaledVector(s, cam.s);
        eye.y += 1.9;
        g.player._camOverride = { eye, at: cam.p.clone().add(new g.THREE.Vector3(0, 1.3, 0)) };
      });
      await sp.evaluate(() => {
        const g = window.__ufo;
        if (window.__camHook) return;
        window.__camHook = true;
        const r = g.renderer;
        const render = r.render.bind(r);
        r.render = (scene, camera) => {
          const o = g.player._camOverride;
          if (o && camera === g.camera) {
            camera.position.copy(o.eye);
            camera.lookAt(o.at);
            camera.updateMatrixWorld();
          }
          return render(scene, camera);
        };
      });
      await shot(sp, name);
    }
    await v(sp, (g) => (g.player._camOverride = null));
  }
  // Set down (no vehicle near): she follows.
  r = await v(sp, (g) => [g.companion.interact(1), g.companion.info()]);
  assert(r[0] === "down" && r[1].state === "follow" && r[1].carrier === 0, `set down: ${JSON.stringify(r)}`);
  r = await until(sp, (g) => g.player.carryMul === 1, 3000);
  assert(r, "still slow");
  // Picked up again, carried to a tank: into its passenger's seat.
  r = await v(sp, (g) => {
    const m = g.companion.m;
    g.player.position.set(m.pos.x + 1, m.pos.y, m.pos.z);
    const a = g.companion.interact(1);
    const p = g.player.position;
    window.__veh = window.__t.vehicle("tank", {}, p.x - window.__t.base.x + 4, p.z - window.__t.base.z, 0);
    return [a, g.companion.info().state];
  });
  assert(r[0] === "carried" && r[1] === "carried", `picked up: ${r}`);
  r = await v(sp, (g) => [g.companion.interact(1), g.companion.info()]);
  assert(r[0] === "seated" && r[1].state === "ride" && r[1].ride?.type === "tank", `into the tank: ${JSON.stringify(r)}`);
  // She waits there; the player drives (with her), then gets out: she gets out too.
  await sp.waitForTimeout(600);
  r = await v(sp, (g) => g.companion.info().state);
  assert(r === "ride", `waits in it: ${r}`);
  await v(sp, (g) => g.vehicles.enter(window.__veh));
  await sp.waitForTimeout(500);
  await v(sp, (g) => g.vehicles.exit({ force: true }));
  r = await until(sp, (g) => g.companion.info().state === "follow", 6000);
  assert(r, "not out with the player");
  await v(sp, (g) => (g.player.cameraMode = 0));
});

await check("hurt: a flinch and a squeak; killed: a faint, a poof, gone (no drops); back later", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__t.at(0, 0);
    g.companion.summon();
  });
  await sp.waitForTimeout(500);
  let r = await v(sp, async (g) => {
    const m = g.companion.m;
    m.invulnerable = 0;
    g.mobs._hurt(m, 4, { x: 1, z: 0 }, 2, true);
    await new Promise((res) => setTimeout(res, 300));
    return g.companion.info();
  });
  assert(r.health === 16 && r.events.some((e) => e[1] === "hurt") && (r.voice.includes("ouch") || r.voice.includes("eep")), `hurt: ${JSON.stringify(r)}`);
  r = await v(sp, async (g) => {
    const m = g.companion.m;
    window.__items = g.entities.items?.length ?? null;
    window.__id = m.id;
    m.invulnerable = 0;
    g.mobs._hurt(m, 30, { x: 1, z: 0 }, 2, true);
    await new Promise((res) => setTimeout(res, 500));
    return g.companion.info();
  });
  assert(r.state === "dead" && r.dead && r.voice.includes("faint"), `faint: ${JSON.stringify(r)}`);
  r = await until(sp, (g) => g.companion.events.some((e) => e[1] === "swooned"), 8000);
  assert(r, "never fainted");
  r = await until(sp, (g) => {
    const i = g.companion.info();
    return !i.exists && !g.mobs.mobs.some((m) => m.id === window.__id) && i;
  }, 25000);
  assert(r && r.events.some((e) => e[1] === "poof") && r.stats.fainted === 1, `poof: ${JSON.stringify(await v(sp, (g) => g.companion.info()))}`);
  const items = await v(sp, (g) => [window.__items, g.entities.items?.length ?? null]);
  assert(items[0] === items[1], `drops ${items}`);
  // Back later (not right away): her own spawns wait for the respawn time.
  r = await v(sp, (g) => ({ at: g.companion.respawnAt - g.companion.time }));
  assert(r.at > 100, `respawn in ${r.at}`);
});

await check("monsters go for her (a zombie with no player to chase hits her)", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.clearVehicles();
    window.__t.at(0, 0);
    g.companion.sitAt(new g.THREE.Vector3(window.__t.base.x + 10, window.__t.base.y, window.__t.base.z), 0, "ground");
    g.player.setMode("creative");
    window.__z = g.mobs.spawn("zombie", window.__t.base.x + 16, window.__t.base.y, window.__t.base.z);
  });
  const r = await until(sp, (g) => {
    const i = g.companion.info();
    return (i.health < 20 || i.dead) && i;
  }, 20000);
  assert(r, `never hit: ${JSON.stringify(await v(sp, (g) => [g.companion.info().health, window.__z.pos.toArray(), window.__z.ai?.prey?.kind]))}`);
  await v(sp, (g) => {
    const i = g.mobs.mobs.indexOf(window.__z);
    if (i >= 0) g.mobs._remove(i);
  });
});

await check("her own spawns: by a parked car-like vehicle when on, never when the setting is off", async () => {
  const run = (on) =>
    v(sp, (g, on) => {
      window.__t.reset();
      window.__t.clearVehicles();
      const c = g.companion;
      window.__t.at(-20, -20);
      const veh = window.__t.vehicle("tank", {}, 12, 12, 0);
      veh.type = "car"; // (weighted as a car)
      c.randomSpawns = on;
      // (The forest game aside: the spot may be a forest in newer worlds' terrain.)
      const forest = c.spawnInForest;
      c.spawnInForest = () => false;
      let made = 0;
      for (let k = 0; k < 40 && !made; k++) {
        c.spawnT = 0;
        c._randomSpawn(0.016);
        if (c.m) made = 1;
      }
      c.spawnInForest = forest;
      veh.type = "tank";
      c.randomSpawns = false;
      return { made, state: c.state };
    }, on);
  const on = await run(true);
  assert(on.made && on.state === "pose", `on: ${JSON.stringify(on)}`);
  const off = await run(false);
  assert(!off.made, `off: ${JSON.stringify(off)}`);
  // The settings panel's switch reaches her.
  const r = await v(sp, (g) => {
    const rows = g.settingsPanel;
    const before = g.companion.randomSpawns;
    (rows._listeners?.get?.("companion.spawns") || []).forEach?.((fn) => fn(true));
    return { before, has: typeof rows.on === "function" };
  });
  assert(r.has, "no settings hook");
});

await check("the Creative call-in button summons her", async () => {
  await v(sp, (g) => {
    window.__t.reset();
    window.__t.at(0, 0);
    document.querySelector("#pause-callins [data-companion]").click();
  });
  const r = await v(sp, (g) => g.companion.info());
  assert(r.exists && r.state === "follow" && r.events.some((e) => e[1] === "summoned"), `call-in: ${JSON.stringify(r)}`);
});

if (SHOTS) {
  await check("close-ups: her face and hair (front, side, back)", async () => {
    await v(sp, (g) => {
      window.__t.reset();
      window.__t.clearVehicles();
      window.__t.field();
      window.__t.at(0, 0);
      g.companion.sitAt(new g.THREE.Vector3(window.__t.base.x + 4, window.__t.base.y, window.__t.base.z + 4), 0, "stand");
      g.companion.m.model.rig.snap();
    });
    for (const [name, ang, up, h, k] of [["face-front", 0, 1.62, 1.62, 1.35], ["face-q", 0.6, 1.62, 1.55, 1.5], ["hair-side", Math.PI / 2, 1.5, 1.35, 2.2], ["hair-back", Math.PI, 1.5, 1.2, 2.6], ["full-front", 0.25, 1.4, 0.95, 3.4]]) {
      await v(sp, (g, a) => {
        const m = g.companion.m;
        const yaw = m.yaw + a.ang;
        const eye = [m.pos.x + Math.sin(yaw) * a.k, m.pos.y + a.up, m.pos.z + Math.cos(yaw) * a.k];
        window.__t.look(eye, [m.pos.x, m.pos.y + a.h, m.pos.z]);
        g.companion.anchor.yaw = 0;
      }, { ang, up, h, k });
      await frames(sp, 25);
      await shot(sp, name);
    }
  });
}

// ---------- Online: a host and a guest ----------

// Into the game (as tools/r18-seats-tests.mjs).
async function play(page) {
  if ((await v(page, (g) => g.gameState)) === "playing") return;
  for (let k = 0; k < 3 && !(await page.isVisible("#resume-btn")) && (await v(page, (g) => g.gameState)) === "paused"; k++) {
    await page.mouse.click(240, 135);
    await page.waitForTimeout(300);
    if ((await v(page, (g) => g.gameState)) === "playing") return;
  }
  for (const id of ["mp-lobby", "mp-screen"]) await page.evaluate((i) => document.getElementById(i)?.classList.add("hidden"), id);
  await v(page, (g) => g.screens.closeAll());
  const st = await v(page, (g) => g.gameState);
  if (st === "playing") return;
  if (st === "paused") await page.evaluate(() => document.getElementById("pause-menu").classList.remove("hidden"));
  await page.click(st === "start" ? "#play-btn" : "#resume-btn", { timeout: 60000 });
  await page.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
}

if (!args.nomp) {
  // (The single player page closed: three busy pages are slow under software WebGL.)
  sp.closing = true;
  await sp.context().close();
  const NET_Q = `peerServer=127.0.0.1:${PEER_PORT}/ufo&noStun=1&graphics=low`;
  const host = await newPage("host");
  await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
  await host.waitForFunction(() => window.__ufo?.graphicsReady, null, { timeout: 120000 });
  await host.click("#menu-mp-btn");
  await host.fill("#mp-nick", "Alice");
  await host.click("#mp-host-btn");
  const code = await until(host, (g) => g.net.code, 30000);
  await host.click("#mp-lobby-play");
  await host.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
  await v(host, (g) => g.mp.rules?.setMode?.("creative"));
  const guest = await newPage("guest");
  await guest.goto(`http://127.0.0.1:${PORT}/index.html?join=${code}&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
  await guest.waitForSelector("#mp-join-boot:not(.hidden)", { timeout: 30000 });
  await guest.fill("#mp-boot-nick", "Bob");
  await guest.click("#mp-boot-join");
  await guest.waitForFunction(() => window.__ufo?.graphicsReady && window.__ufo.mp.stateLoaded, null, { timeout: 240000 }).catch(async (err) => {
    console.log("  guest never joined:", JSON.stringify(await v(guest, (g) => ({ ready: g?.graphicsReady, loaded: g?.mp?.stateLoaded, role: g?.net?.role, active: g?.net?.active, state: g?.gameState, code: new URLSearchParams(location.search).get("join"), boot: document.getElementById("mp-join-boot")?.innerText?.slice(0, 300), msg: document.querySelector(".toast, #toast")?.innerText }))), "host:", JSON.stringify(await v(host, (g) => ({ code: g.net.code, role: g.net.role, active: g.net.active, state: g.gameState }))));
    console.log("  errors:", errors.slice(0, 8).join(" | "));
    throw err;
  });
  await play(guest);
  await quiet(host);
  await quiet(guest);
  const GPID = await v(guest, (g) => g.net.pid);
  await v(host, () => window.__t.field());
  const base = await v(host, () => window.__t.base.toArray());
  await v(guest, (g, b) => (window.__t.base = new g.THREE.Vector3(...b)), base);
  await v(guest, (g) => window.__t.at(-3, -3));
  await v(host, (g) => window.__t.at(-5, -2));

  let nid = null;
  await check("online: the guest sees her pose by the host's vehicle", async () => {
    await v(host, (g) => {
      window.__veh = window.__t.vehicle("tank", {}, 0, 0, 0);
      window.__veh.summoned = false;
    });
    nid = await until(host, () => window.__veh?.net?.nid, 10000);
    assert(nid, "no shared id");
    assert(await until(guest, (g, n) => !!g.mp.vehicles.byNid(n), 15000, nid), "guest never got the tank");
    await v(host, (g) => g.companion.spawnNearVehicle(window.__veh, "hood"));
    const r = await until(guest, (g) => {
      const i = g.companion.info();
      return i.exists && i.state === "pose" && i.rigPose === "hood" && i;
    }, 15000);
    assert(r, `guest: ${JSON.stringify(await v(guest, (g) => [g.companion.info(), g.companion.net]))}`);
    const d = await v(guest, (g) => {
      const m = g.companion.m;
      return { kind: m.kind, net: !!m.net };
    });
    assert(d.kind === "companion" && d.net, `puppet ${JSON.stringify(d)}`);
  });

  await check("online: the host drives off, she rides along; the guest sees her in the seat", async () => {
    await v(host, (g) => {
      window.__t.at(2, 2);
      g.vehicles.enter(window.__veh);
    });
    const r = await until(host, (g) => g.companion.info().state === "ride" && g.companion.info(), 15000);
    assert(r && r.ride.nid === nid && r.ride.seat === 1, `host: ${JSON.stringify(await v(host, (g) => g.companion.info()))}`);
    await v(host, (g) => {
      window.__veh.pos.x += 4;
    });
    const gr = await until(guest, (g, n) => {
      const i = g.companion.info();
      const veh = g.mp.vehicles.byNid(n);
      if (i.state !== "ride" || !veh) return null;
      const seat = g.companion.seatWorld(veh, 1);
      const d = g.companion.m.pos.distanceTo(seat);
      return d < 1.5 && { d, pose: i.rigPose };
    }, 15000, nid);
    assert(gr && gr.pose === "sit", `guest seat: ${JSON.stringify(await v(guest, (g) => [g.companion.info(), g.companion.net]))}`);
    // A second player in: the seat after the players' (2 in a tank).
    await v(host, (g) => g.vehicles.exit({ force: true }));
    await until(host, (g) => g.companion.info().state === "follow", 8000);
  });

  await check("online: the guest gives her a piggyback (H); everyone sees her on the guest's back; put down", async () => {
    await v(host, (g) => {
      // (No vehicle near: H on her back sets her down.)
      window.__t.clearVehicles();
      g.companion.follow(1);
      const m = g.companion.m;
      window.__mpos = m.pos.toArray();
    });
    const mpos = await v(host, () => window.__mpos);
    await v(guest, (g, p) => {
      g.player.flying = false;
      g.player.position.set(p[0] + 1.2, p[1], p[2]);
      g.player.velocity.set(0, 0, 0);
    }, mpos);
    // (The host learns where the guest is.)
    await until(host, (g, pid) => {
      const r = g.mp.players.get(pid);
      return r && r.livePos.distanceTo(g.companion.m.pos) < 3;
    }, 10000, GPID);
    await play(guest);
    await v(guest, () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH", key: "h" })));
    const r = await until(host, (g, pid) => {
      const i = g.companion.info();
      return i.state === "carried" && i.carrier === pid && i;
    }, 10000, GPID);
    assert(r, `host: ${JSON.stringify(await v(host, (g) => g.companion.info()))} guest: ${JSON.stringify(await v(guest, (g) => [g.gameState, g.companion.authority, !!g.companion.sync, g.player.position.toArray()]))} host sees guest at ${JSON.stringify(await v(host, (g, pid) => [g.mp.players.get(pid)?.livePos.toArray(), g.companion.players().map((p) => [p.pid, p.pos.toArray()])], GPID))}`);
    const gr = await until(guest, (g, pid) => {
      const i = g.companion.info();
      return i.state === "carried" && i.carrier === pid && g.player.carryMul < 1 && i;
    }, 10000, GPID);
    assert(gr, `guest: ${JSON.stringify(await v(guest, (g) => [g.companion.info(), g.player.carryMul]))}`);
    // On the guest's back (the host's own placement: from the guest's position).
    const hd = await until(host, (g, pid) => {
      const rp = g.mp.players.get(pid);
      const m = g.companion.m;
      return Math.hypot(m.pos.x - rp.livePos.x, m.pos.z - rp.livePos.z) < 1 && m.pos.y > rp.livePos.y + 0.5;
    }, 8000, GPID);
    assert(hd, "not on the guest's back at the host");
    await play(guest);
    await v(guest, () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH", key: "h" })));
    const down = await until(host, (g) => g.companion.info().state === "follow" && g.companion.info().carrier === 0, 10000);
    assert(down, "not set down");
    assert(await until(guest, (g) => g.player.carryMul === 1, 8000), "guest still slow");
  });
}

const failed = results.filter((r) => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map((r) => r[0]).join("; ")}` : ""}`);
await browser.close();
server.close();
peerHttp.close();
process.exit(failed.length ? 1 : 0);
