// Round 24, track C: the cockpit views cleaned up, and the canyon run's
// respawn without the autopilot (js/cockpit.js, js/shaders.js,
// js/canyon.js, js/dim-canyon.js; the call sites in js/vehicle-jet.js and
// js/vehicle-heli.js).
// Node: the depth "punch" and the respawn's autopilot are gone from the
// sources; the entity shader places vertices through modelViewMatrix; every
// checkpoint's respawn spot of every course is on (or near) the safe line,
// level and along the canyon, with clear air ahead.
// In the browser (a Survival world in Creative, a flat field):
// - every aircraft's cockpit (the ten jets and props, the two helicopters):
//   no exterior part left inside the cab's box round the eye, no look
//   through the hull from inside (rays all round the eye: the first thing
//   met is never a one-sided face of the exterior seen from behind, where
//   the world would show through; a cut part is two-sided in this view, its
//   inner skin counted apart), nothing nearer than the near plane, the
//   interior drawn (the panel ahead, a good part of the view);
// - stable frames: the aircraft in steady flight thousands of blocks out
//   (a canyon run's distances) and near the origin, moved one frame on (and
//   rolled a little): the interior's pixels don't change between frames;
//   the UFO's bridge the same;
// - out of the cockpit view: the exterior whole again, the near plane back;
// The canyon run (its own page): after a crash the respawn is at the spot
// past the checkpoint, level, along the canyon, near the safe line, a
// countdown, a shield; from GO the jet's pose changes only in its own update
// (the player's inputs through the flight model): zero corrections from
// outside it, no autopilot banner.
//
//   node r24-cockpit-tests.mjs [--only=substring] [--verbose] [--far=20000]
// (SHOTS=dir saves screenshots; GAME_ROOT=dir runs another copy of the game.)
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
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const JETS = ["f22", "f16", "f35", "su57", "f14", "a10", "p51", "ac130", "b2", "sr71"];
const HELIS = ["apache", "blackhawk"];
const FAR = Number(args.far ?? 20000);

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
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// ---------- Node ----------

await check("the sources: no depth punch in the cockpit, the entity shader through modelViewMatrix, no respawn autopilot or grace in the canyon", async () => {
  const cp = src("js/cockpit.js");
  assert(!/THREE\.AlwaysDepth/.test(cp), "the cockpit's AlwaysDepth punch");
  assert(/export const COCKPIT_NEAR/.test(cp), "the cockpit's near plane");
  const sh = src("js/shaders.js");
  const ev = sh.slice(sh.indexOf("const entityVertex"), sh.indexOf("const entityFragment"));
  assert(/mvPosition = modelViewMatrix \* localPos/.test(ev) && !/mvPosition = viewMatrix \* worldPosition/.test(ev), "the entity vertex shader");
  const cy = src("js/canyon.js");
  for (const k of ["_guideJet(", "_rescue(", "_graceOn(", "AUTOPILOT", "RESPAWN_GUIDE =", "RESPAWN_GRACE ="]) assert(!cy.includes(k), `canyon.js still has ${k}`);
  for (const f of ["js/vehicle-jet.js", "js/vehicle-heli.js"]) assert(/showCockpit\(this, dt, camera\)/.test(src(f)), `${f}: the camera handed to the cockpit`);
});

await check("every checkpoint's respawn spot: near the safe line, level and along the canyon, clear air ahead (every course and difficulty)", async () => {
  const C = await imp("js/dim-canyon.js");
  const BIO = await imp("js/canyon-biomes.js");
  let n = 0;
  let offLine = 0;
  let back = 0;
  let short = 0;
  let worstCos = 1;
  for (const course of C.CANYON_COURSES) {
    for (const diff of BIO.DIFF_ORDER) {
      const c = new C.CanyonCourse(C.canyonSeed(course.seed, { diff }));
      for (const r of c.rings()) {
        if (r.kind === "finish") continue;
        n++;
        const p = c.respawnPoint(r, 140);
        const sp = c.safePoint(p.z);
        const row = c.row(Math.round(p.z));
        const half = Math.min(row.W, 60) * row.sec;
        if (Math.abs(p.x - sp.x) > half * 0.61 + 0.5) offLine++;
        // (yaw PI flies along +z: the course's way)
        const fz = -Math.cos(p.yaw);
        worstCos = Math.min(worstCos, fz);
        if (fz < 0.5) back++;
        if (p.ahead < 100) short++;
        assert(Number.isFinite(p.x + p.y + p.z + p.yaw) && !("pitch" in p) && !("roll" in p), `a level pose: ${JSON.stringify(p)}`);
      }
    }
  }
  console.log(`    ${n} spots: ${offLine} off the safe line's band, ${back} not along the canyon (least forward ${worstCos.toFixed(2)}), ${short} under 100 blocks clear ahead`);
  assert(offLine === 0 && back === 0, `${offLine} off the line, ${back} not along the canyon`);
  assert(short <= n * 0.01, `${short} of ${n} with under 100 blocks ahead`);
});

// ---------- Browser ----------

const { chromium } = await import("playwright-core");
const PORT = 13400 + Math.floor(Math.random() * 50);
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
async function newPage(label, size = { width: 960, height: 540 }) {
  const ctx = await browser.newContext({ viewport: size });
  const p = await ctx.newPage();
  await p.route("https://cdn.jsdelivr.net/npm/three@0.160.0/**", (route) => {
    const rel = new URL(route.request().url()).pathname.replace("/npm/three@0.160.0/", "");
    route.fulfill({ path: path.join(localThreeRoot, rel), contentType: "text/javascript" });
  });
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${label}] ${m.text()}`);
    if (args.verbose) console.log(`    [${label}] ${m.text()}`);
  });
  p.on("pageerror", (e) => errors.push(`[${label}] ${String(e)}`));
  p.on("dialog", (d) => d.accept());
  return p;
}
const page = await newPage("solo");
const frames = (n = 2) =>
  page.evaluate(
    (k) =>
      new Promise((r) => {
        let i = 0;
        const f = () => (++i >= k ? r() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n
  );
const v = (fn, arg) => page.evaluate(([s, a]) => new Function("g", "arg", `return (${s})(g, arg);`)(window.__ufo, a), [fn.toString(), arg]);
async function until(fn, ms = 30000, arg) {
  const t0 = Date.now();
  let r;
  while (Date.now() - t0 < ms) {
    r = await v(fn, arg).catch(() => null);
    if (r) return r;
    await new Promise((res) => setTimeout(res, 150));
  }
  return r;
}
const click = (sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {});
async function play() {
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const st = await v((g) => g.gameState);
    if (st === "playing") return;
    if (st === "dead") {
      await v((g) => g.respawn());
      continue;
    }
    for (const id of ["mp-lobby", "mp-screen"]) await page.evaluate((i) => document.getElementById(i)?.classList.add("hidden"), id);
    if (st === "start" && (await page.isVisible("#play-btn").catch(() => false))) await click("#play-btn");
    else if (await page.isVisible("#click-to-play").catch(() => false)) await click("#click-to-play");
    else if (await page.isVisible("#resume-btn").catch(() => false)) await click("#resume-btn");
    else {
      await page.mouse.click(300, 200);
      await frames(4);
      if ((await v((g) => g.gameState)) === "paused" && !(await page.isVisible("#resume-btn"))) await page.evaluate(() => document.getElementById("pause-menu")?.classList.remove("hidden"));
    }
    await frames(3);
  }
  throw new Error("the game didn't start playing");
}
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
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

// In-page helpers (window.__r24): a flat field, an aircraft at the
// controls in its cockpit, frames drawn and read back, rays round the eye.
const HELPERS = `(() => {
  const g = window.__ufo;
  const T = g.THREE;
  const H = {};
  const p = g.player.position;
  const x0 = Math.floor(p.x), z0 = Math.floor(p.z), y = 70;
  for (let x = x0 - 48; x <= x0 + 48; x += 16) for (let z = z0 - 48; z <= z0 + 48; z += 16) g.world.prepareArea(x, z, 2);
  const list = [];
  for (let x = x0 - 24; x <= x0 + 24; x++) for (let z = z0 - 40; z <= z0 + 24; z++) for (let k = -2; k < 40; k++) list.push(x, y + k, z, k < 0 ? 1 : 0);
  g.world.setBlocks(list);
  H.field = { x0, y, z0 };
  H.clear = () => {
    if (g.vehicles.active) g.vehicles.exit({ force: true });
    for (const v of [...g.vehicles.vehicles]) g.vehicles.remove(v);
    g.ufos?.clear?.();
    g.player.flying = true;
    g.player.position.set(x0 + 0.5, y, z0 + 0.5);
    g.player.velocity.set(0, 0, 0);
    g.player.cameraMode = 0;
  };
  H.isHeli = (t) => t === "apache" || t === "blackhawk";
  // An aircraft at the controls in its cockpit view, dx/dz blocks out.
  H.aircraft = (type, dx = 0, dz = 0) => {
    H.clear();
    const at = [x0 + 0.5 + dx, y + 60, z0 + 0.5 + dz];
    const j = type === "ufo" ? g.vehicles.create("ufo", { pos: at, yaw: 0 }) : H.isHeli(type) ? g.vehicles.create("heli", { kind: type, pos: at, yaw: 0, airborne: true }) : g.vehicles.create("jet", { jetType: type, pos: at, yaw: 0, airborne: true, speed: 120, throttle: 0.7 });
    g.vehicles.enter(j);
    j.cameraMode = j.cameraModes.indexOf("cockpit");
    return j;
  };
  // The frame drawn now, read back.
  H.frame = () => {
    const r = g.renderer;
    r.setRenderTarget(null);
    r.render(g.scene, g.camera);
    const gl = r.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const differs = (a, b, i, t) => Math.abs(a[i] - b[i]) > t || Math.abs(a[i + 1] - b[i + 1]) > t || Math.abs(a[i + 2] - b[i + 2]) > t;
  H.interiorOf = (j) => j._cockpit?.group || j.root.getObjectByName("ufo-cockpit") || null;
  // Steady flight, frame after frame: the aircraft (and the eye with it)
  // moved on by its speed for 1/60 s (and rolled a hair about the eye):
  // the interior's pixels (those the interior covers) must not change.
  H.stability = (j, steps = 6, roll = 0.004) => {
    g.vehicles.updateCamera(g.camera, 1 / 60);
    if (j._cockpit) j._cockpit.panel.t = -1e9; // (no panel redraw between the frames)
    const grp = H.interiorOf(j);
    // (the see-through parts, the HUD's and the canopy's glass, a glow, show
    // the world moving behind them: the solid interior is what is measured)
    const clear = [];
    grp.traverse((o) => (o.isMesh || o.isSprite) && o.material.transparent && o.visible && clear.push(o));
    for (const o of clear) o.visible = false;
    const A = H.frame();
    grp.visible = false;
    const C = H.frame();
    grp.visible = true;
    const mask = [];
    for (let i = 0; i < A.length; i += 4) if (differs(A, C, i, 6)) mask.push(i);
    const jq = j.q || j.root.quaternion;
    const fwd = new T.Vector3(0, 0, -1).applyQuaternion(jq);
    const d = fwd.multiplyScalar(130 / 60);
    let prev = H.frame();
    let worst = 0, sum = 0;
    const cam = g.camera;
    for (let k = 0; k < steps; k++) {
      j.pos.add(d);
      j.root.position.add(d);
      cam.position.add(d);
      if (roll) {
        // (about the eye along the view: the root swung round the camera)
        const rq = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), (k % 2 ? -1 : 1) * roll);
        j.root.position.sub(cam.position).applyQuaternion(rq).add(cam.position);
        j.root.quaternion.premultiply(rq);
        if (j.q) j.q.copy(j.root.quaternion);
        cam.quaternion.premultiply(rq);
      }
      const B = H.frame();
      let n = 0;
      for (const i of mask) if (differs(prev, B, i, 24)) n++;
      worst = Math.max(worst, n);
      sum += n;
      prev = B;
    }
    for (const o of clear) o.visible = true;
    return { mask: mask.length, maskFrac: +(mask.length / (A.length / 4)).toFixed(3), worst, worstFrac: mask.length ? +(worst / mask.length).toFixed(5) : 1, mean: +(sum / steps).toFixed(1) };
  };
  // Rays all round the eye (the aircraft's own frame): what each meets
  // first. The exterior's materials are made two-sided for the test so a
  // look into the hull (its inside, normally culled: the world seen through
  // it) is found as what it is.
  H.rays = (j) => {
    const c = j._cockpit;
    const cam = g.camera;
    cam.updateMatrixWorld(true);
    j.root.updateMatrixWorld(true);
    const eye = cam.position.clone();
    const inside = (o) => { for (let p = o; p; p = p.parent) if (p === c.group) return true; return false; };
    const ext = [];
    const all = [];
    const vis = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    j.root.traverse((o) => {
      if (!o.isMesh || !vis(o) || !(o.layers.mask & cam.layers.mask)) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      if (ms.some((m) => m.transparent)) return;
      all.push(o);
      if (!inside(o)) ext.push(o);
    });
    const saved = new Map();
    for (const o of ext) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!saved.has(m)) { saved.set(m, m.side); m.side = T.DoubleSide; }
    const rc = new T.Raycaster();
    rc.layers.enableAll();
    rc.near = 0;
    rc.far = 60;
    let near = Infinity, nearExt = Infinity, backs = 0, inner = 0, n = 0, interiorFirst = 0;
    const where = [];
    const nm = new T.Matrix3();
    try {
      for (let pi = -75; pi <= 75; pi += 15) for (let yi = 0; yi < 360; yi += 15) {
        const a = (pi * Math.PI) / 180, b = (yi * Math.PI) / 180;
        const dir = new T.Vector3(-Math.sin(b) * Math.cos(a), Math.sin(a), -Math.cos(b) * Math.cos(a)).applyQuaternion(j.q).normalize();
        rc.set(eye, dir);
        const h = rc.intersectObjects(all, false)[0];
        n++;
        if (!h) continue;
        near = Math.min(near, h.distance);
        if (inside(h.object)) { interiorFirst++; continue; }
        nearExt = Math.min(nearExt, h.distance);
        const wn = h.face.normal.clone().applyMatrix3(nm.getNormalMatrix(h.object.matrixWorld)).normalize();
        if (wn.dot(dir) > 0.02 && h.distance < 6) {
          // (a face drawn one-sided seen from behind: the world through the hull; two-sided: its inner skin)
          const m = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
          if (saved.get(m) === T.DoubleSide) inner++;
          else {
            backs++;
            if (where.length < 4) where.push([pi, yi, +h.distance.toFixed(2)]);
          }
        }
      }
    } finally {
      for (const [m, s] of saved) m.side = s;
    }
    return { n, near: +near.toFixed(3), nearExt: +nearExt.toFixed(3), backs, inner, where, interiorFirst };
  };
  // Exterior triangles still drawn inside the cab's box (the root's frame).
  H.leftInBox = (j) => {
    const c = j._cockpit;
    const b = c.box;
    const e = 0.002;
    const inv = new T.Matrix4().copy(j.root.matrixWorld).invert();
    const inside = (o) => { for (let p = o; p; p = p.parent) if (p === c.group) return true; return false; };
    const vis = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    let left = 0;
    const who = [];
    const t = new T.Vector3();
    j.root.traverse((o) => {
      if (!o.isMesh || inside(o) || !vis(o) || !(o.layers.mask & g.camera.layers.mask)) return;
      const m = new T.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const pos = o.geometry.getAttribute("position");
      const idx = o.geometry.index;
      const nt = (idx ? idx.count : pos.count) / 3;
      let k = 0;
      for (let f = 0; f < nt; f++) {
        t.set(0, 0, 0);
        for (let q = 0; q < 3; q++) t.add(new T.Vector3().fromBufferAttribute(pos, idx ? idx.getX(f * 3 + q) : f * 3 + q).applyMatrix4(m));
        t.divideScalar(3);
        if (t.x > b.x0 + e && t.x < b.x1 - e && t.y > b.y0 + e && t.y < b.y1 - e && t.z > b.z0 + e && t.z < b.z1 - e) k++;
      }
      if (k) { left += k; who.push((o.name || o.type) + ":" + k); }
    });
    return { left, who };
  };
  window.__r24 = H;
  return H.field;
})()`;

const base = `http://127.0.0.1:${PORT}/index.html`;

await browserCheck("boot: a Survival world in Creative, a flat field", async () => {
  await page.goto(`${base}?seed=7171&type=survival&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play();
  await v((g) => {
    g.player.setMode("creative");
    g.testFlags.noMissions = true;
    g.settingsPanel?.set?.("ufos.activity", 0);
    g.sky.locked = true;
    g.sky.setSunAngle(Math.PI * 0.4);
    if (!document.body.classList.contains("hud-off")) g.toggleHud(); // (the screenshots: the view, not the panels)
  });
  await page.evaluate(HELPERS);
  await frames(5);
});

await browserCheck("every aircraft's cockpit: no exterior part inside the cab round the eye, no look into the hull from inside, nothing at the near plane, the interior shown", async () => {
  const out = {};
  const bad = [];
  for (const type of [...JETS, ...HELIS]) {
    await v((g, type) => window.__r24.aircraft(type), type);
    await frames(5);
    const r = await v((g) => {
      const H = window.__r24;
      const j = g.vehicles.active;
      const c = j._cockpit;
      const box = H.leftInBox(j);
      const rays = H.rays(j);
      // The panel straight ahead and a little down: the first thing that ray meets.
      const T = g.THREE;
      const rc = new T.Raycaster();
      const fwd = new T.Vector3(0, -0.32, -1).normalize().applyQuaternion(j.q);
      rc.set(g.camera.position, fwd);
      const h = rc.intersectObject(c.group, true).find((x) => !x.object.material.transparent);
      return { shown: c.group.visible, cutOn: c.cutOn, near: g.camera.near, box, rays, panelAhead: h ? h.object.name : null };
    });
    await shot(`r24-cockpit-${type}`);
    const st = await v((g) => window.__r24.stability(g.vehicles.active, 2, 0));
    out[type] = { left: r.box.left, backs: r.rays.backs, inner: r.rays.inner, near: r.rays.near, ext: r.rays.nearExt, interior: st.maskFrac };
    if (!(r.shown && r.cutOn)) bad.push(`${type}: not shown ${JSON.stringify(r)}`);
    if (r.box.left) bad.push(`${type}: ${r.box.left} exterior triangles inside the cab (${r.box.who.join(", ")})`);
    if (r.rays.backs) bad.push(`${type}: ${r.rays.backs} looks into the hull's inside (${JSON.stringify(r.rays.where)})`);
    if (!(r.rays.near > r.near * 1.2)) bad.push(`${type}: geometry at ${r.rays.near} m (near plane ${r.near})`);
    if (!(r.rays.nearExt > 0.35)) bad.push(`${type}: the exterior ${r.rays.nearExt} m from the eye`);
    if (!/cockpit-(panel|shell|hud-frame)/.test(r.panelAhead || "")) bad.push(`${type}: ahead and down meets ${r.panelAhead}`);
    if (!(st.maskFrac > 0.08 && st.maskFrac < 0.85)) bad.push(`${type}: the interior covers ${st.maskFrac} of the view`);
  }
  console.log(`    ${JSON.stringify(out)}`);
  assert(bad.length === 0, bad.join(" | "));
});

await browserCheck(`stable frames: every aircraft in steady flight (${FAR} blocks out, and near the origin), moved on frame by frame and rolled a little: the interior doesn't flicker`, async () => {
  const out = {};
  const bad = [];
  for (const type of [...JETS, ...HELIS, "ufo"]) {
    const res = [];
    for (const far of [FAR, 0]) {
      await v((g, [type, far]) => window.__r24.aircraft(type, far, -far), [type, far]);
      await frames(4);
      const st = await v((g) => window.__r24.stability(g.vehicles.active, 6, 0.004));
      res.push(st);
      if (!(st.mask > 2000)) bad.push(`${type} at ${far}: the interior covers ${st.mask} pixels`);
      // (a pixel or two at an edge may round differently with a hair of roll)
      if (st.worstFrac > 0.002) bad.push(`${type} at ${far}: ${st.worst} of ${st.mask} interior pixels changed between frames (${(st.worstFrac * 100).toFixed(2)}%)`);
    }
    out[type] = res.map((s) => `${(s.worstFrac * 100).toFixed(3)}%`).join("/");
    if (type === "f22" || type === "ufo") await shot(`r24-stable-${type}`);
  }
  console.log(`    worst share of the interior's pixels changing between two frames (far/near): ${JSON.stringify(out)}`);
  assert(bad.length === 0, bad.join(" | "));
});

await browserCheck("out of the cockpit view: the exterior whole again (every cut part, every hidden one), the near plane back", async () => {
  const bad = [];
  for (const type of ["f22", "ac130", "blackhawk"]) {
    await v((g, type) => window.__r24.aircraft(type), type);
    await frames(4);
    const r = await v(async (g) => {
      const j = g.vehicles.active;
      const c = j._cockpit;
      const inNear = g.camera.near;
      j.cameraMode = 0;
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
      const restored = c.exterior.every((p) => p.idle || (p.cut ? p.o.geometry === p.geo0 : true) && (p.hide ? p.o.layers.mask === p.mask : true));
      return { inNear, near: g.camera.near, shown: c.group.visible, restored, cutOn: c.cutOn };
    });
    if (!(r.inNear > 0.1 && r.near === 0.1 && !r.shown && r.restored && !r.cutOn)) bad.push(`${type}: ${JSON.stringify(r)}`);
  }
  assert(bad.length === 0, bad.join(" | "));
});

// ---------- The canyon run ----------

await browserCheck("the canyon: a respawn at the spot past the checkpoint, level, along the canyon, a countdown and a shield; from GO the jet moves only by its own flight (zero corrections), no autopilot", async () => {
  await page.goto(`${base}?canyon=grand&jet=f22&diff=easy&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady && window.__ufo.canyon, null, { timeout: 120000 });
  await play();
  const fl = await until((g) => g.canyon.state === "flying", 200000);
  assert(fl, `never flying: ${await v((g) => g.canyon.state)}`);
  await v((g) => {
    if (!document.body.classList.contains("hud-off")) g.toggleHud();
    g.canyon.bots?.clear?.();
  });
  // Past the start gate (a respawn there is a restart), then into the wall.
  await v((g) => {
    const c = g.canyon;
    const j = g.vehicles.active;
    const r = c.checks[1];
    j.pos.set(r.x, r.y, r.z + 30);
    c._lastPos.copy(j.pos);
    c.nextCheck = 2;
    c.clock = c.clock ?? 1;
    c.passed = 2;
  });
  await frames(2);
  await v((g) => {
    const c = g.canyon;
    const j = g.vehicles.active;
    const row = c.course.row(Math.floor(j.pos.z));
    const y = Math.round((row.floor + Math.min(row.rim, row.ceil)) / 2);
    j.pos.set(row.R[y] - 12, y, row.z);
    j.q.setFromAxisAngle(new g.THREE.Vector3(0, 1, 0), -Math.PI / 2);
    j.vel.set(150, 0, 0);
    j.aimQ.copy(j.q);
    c._lastPos.copy(j.pos);
  });
  const down = await until((g) => (g.canyon.state === "down" ? true : null), 60000);
  assert(down, `the respawn panel: ${await v((g) => g.canyon.state)}`);
  await page.keyboard.press("Enter");
  const cd = await until((g) => (g.canyon.state === "countdown" && g.vehicles.active ? g.canyon.info() : null), 20000);
  assert(cd, "no countdown after the respawn");
  // The spot: past the checkpoint, on the safe line's band, level, along the canyon.
  const pose = await v((g) => {
    const c = g.canyon;
    const j = g.vehicles.active;
    const p = c.respawnPose;
    const T = g.THREE;
    const f = new T.Vector3(0, 0, -1).applyQuaternion(j.q);
    const r = new T.Vector3(1, 0, 0).applyQuaternion(j.q);
    const sp = c.course.safePoint(p.z);
    const row = c.course.row(Math.round(p.z));
    const half = Math.min(row.W, 60) * row.sec;
    return { z: p.z, ring: c.checks[c.nextCheck - 1].z, off: +(Math.abs(p.x - sp.x) / half).toFixed(2), fy: +f.y.toFixed(3), fz: +f.z.toFixed(3), ry: +r.y.toFixed(3), guide: "_guide" in c && c._guide != null };
  });
  await shot("r24-canyon-respawn-countdown");
  assert(pose.z > pose.ring && pose.z <= pose.ring + 200, `past the checkpoint: ${JSON.stringify(pose)}`);
  assert(pose.off <= 0.61, `near the safe line: ${JSON.stringify(pose)}`);
  assert(Math.abs(pose.fy) < 0.01 && Math.abs(pose.ry) < 0.01 && pose.fz > 0.5, `level and along the canyon: ${JSON.stringify(pose)}`);
  // From GO: every change to the jet's pose between two of its own updates is a correction.
  await v((g) => {
    const c = g.canyon;
    const j = g.vehicles.active;
    const W = (window.__corr = { n: 0, frames: 0, worst: 0, what: [], banner: false, shield: 0, flying: 0 });
    let snap = null;
    const take = () => ({ p: j.pos.clone(), q: j.q.clone(), v: j.vel.clone(), a: j.aimQ.clone() });
    const upd = j.update;
    j.update = function (dt, input) {
      if (c.state === "flying" && snap) {
        const d = Math.max(j.pos.distanceTo(snap.p), j.vel.distanceTo(snap.v), 1 - Math.abs(j.q.dot(snap.q)), 1 - Math.abs(j.aimQ.dot(snap.a)));
        if (d > 1e-6) {
          W.n++;
          W.worst = Math.max(W.worst, d);
          if (W.what.length < 3) W.what.push(+d.toFixed(5));
        }
        W.frames++;
      }
      const r = upd.call(this, dt, input);
      snap = c.state === "flying" ? take() : null;
      if (c.state === "flying") {
        W.flying++;
        W.shield = Math.max(W.shield, c.shieldT);
        if (/AUTOPILOT/i.test(document.body.innerText || "")) W.banner = true;
      }
      return r;
    };
  });
  const go = await until((g) => (g.canyon.state === "flying" ? true : null), 30000);
  assert(go, "never GO after the countdown");
  await frames(3);
  await shot("r24-canyon-respawn-go");
  await until((g) => (window.__corr.frames >= 24 || g.canyon.state !== "flying" ? true : null), 60000);
  await shot("r24-canyon-respawn-flying");
  const r = await v((g) => ({ ...window.__corr, state: g.canyon.state, stats: { rescues: g.canyon.stats.rescues || 0, guided: g.canyon.stats.guided || 0 } }));
  console.log(`    ${JSON.stringify({ pose, corrections: r.n, frames: r.frames, worst: r.worst, shield: +r.shield.toFixed(2), state: r.state })}`);
  assert(r.frames >= 10, `too few frames flown: ${JSON.stringify(r)}`);
  assert(r.n === 0, `${r.n} corrections to the jet's pose from outside its own flight (worst ${r.worst}: ${r.what.join(", ")})`);
  assert(!r.banner && !r.stats.rescues && !r.stats.guided, `an autopilot: ${JSON.stringify(r)}`);
  assert(r.shield > 0, "no shield after the respawn");
  assert(!pose.guide, "an autopilot set up");
});

await browserCheck("no console errors", async () => {
  assert(errors.length === 0, errors.slice(0, 5).join(" | "));
});

await browser.close();
server.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length ? 1 : 0);
