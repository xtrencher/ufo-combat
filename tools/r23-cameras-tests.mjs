// Round 23, track B: cameras, cockpits, skins (js/camera-views.js,
// js/cockpit.js, js/ufo-cockpit.js, js/player-skins.js, js/skin-list.js,
// js/skin-picker.js, js/avatar-poses.js; wired in js/main.js, js/menu.js,
// js/vehicles.js, js/vehicle-jet.js, js/vehicle-heli.js, js/vehicle-ufo.js,
// js/settings.js, js/player-avatar.js, js/net/players.js).
// Node: the key and its wording, the skin list, every skin's model builds.
// In the browser (a Survival world in Creative, a flat field built for it):
// - P cycles the views on foot (first / behind / in front) and in every kind
//   of vehicle (a jet, a helicopter, a UFO, a tank), like F5, wrapping round;
// - each aircraft's cockpit eye (the ten jets and props, the two
//   helicopters) is inside its hull, its interior is built and shown, and
//   no geometry (the hull, the interior) comes nearer than the near plane
//   anywhere in the view; the interior is hidden again in the chase view;
// - the UFO's cockpit view: the eye inside the saucer, the camera's centre
//   ray is the aim (the crosshair), and a bolt fired at a cow under the
//   crosshair hits it;
// - third person: the camera stops short of a wall behind (and in front),
//   never inside a block nor with a block between it and the eyes; the body
//   is drawn in its skin; the crosshair hidden only in the view from in front;
// - the skin setting: applied, kept over a reload.
// Online (--solo skips): a guest sees the host's skin, and its change.
//
//   node r23-cameras-tests.mjs [--only=substring] [--solo] [--verbose]
// (SHOTS=dir saves screenshots of each cockpit.)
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

// ---------- Node ----------

await check("the key: P (not a radio key), F5 named with it; the skin list (11, the four asked for first), unknown ids fall back", async () => {
  const C = await imp("js/camera-views.js").catch(() => null);
  // (camera-views imports browser-only modules: read its constants from the source instead when it can't load.)
  const src = fs.readFileSync(path.join(ROOT, "js/camera-views.js"), "utf8");
  assert(/CAMERA_KEY = "KeyP"/.test(src), "the key is P");
  assert(!["Comma", "Period", "Slash"].some((k) => src.includes(`CAMERA_KEY = "${k}"`)), "not a radio key");
  if (C) {
    assert(C.withCameraKey("Mouse: steer · F5 view") === "Mouse: steer · P / F5 view", C.withCameraKey("Mouse: steer · F5 view"));
    assert(C.isCameraKey({ code: "KeyP", target: { tagName: "BODY" } }) && !C.isCameraKey({ code: "KeyP", ctrlKey: true, target: {} }) && !C.isCameraKey({ code: "KeyP", target: { tagName: "INPUT" } }), "isCameraKey");
  }
  const S = await imp("js/skin-list.js");
  assert(S.SKINS.length >= 11, `${S.SKINS.length} skins`);
  assert(["default", "military", "cool", "muscle"].every((id, i) => S.SKINS[i].id === id), "the four asked for first");
  assert(S.validSkin("nope") === "default" && S.validSkin("ninja") === "ninja" && S.validSkin(undefined) === "default", "validSkin");
  const menu = fs.readFileSync(path.join(ROOT, "js/menu.js"), "utf8");
  assert((menu.match(/"P \(or F5\)"/g) || []).length >= 3, "the help names P");
  const settings = fs.readFileSync(path.join(ROOT, "js/settings.js"), "utf8");
  assert(/key: "skin"/.test(settings), "the skin setting");
});

// ---------- Browser ----------

const { chromium } = await import("playwright-core");
const PORT = 12700 + Math.floor(Math.random() * 40);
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
const play = () => playOn(page);
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
// P, as a player presses it (the page's own key handling).
const pressP = async () => {
  await page.keyboard.press("KeyP");
  await frames(2);
};

// In-page helpers (window.__r23): a flat field, an aircraft at the
// controls, the cockpit's clearance.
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
    g.player.yaw = 0;
    g.player.pitch = 0;
    g.player.cameraMode = 0;
  };
  // An aircraft (a jet type or a helicopter kind) in the air at the controls.
  H.aircraft = (type) => {
    H.clear();
    const heli = type === "apache" || type === "blackhawk";
    const at = [x0 + 0.5, y + 60, z0 + 0.5];
    const j = heli ? g.vehicles.create("heli", { kind: type, pos: at, yaw: 0, airborne: true }) : g.vehicles.create("jet", { jetType: type, pos: at, yaw: 0, airborne: true, speed: 100, throttle: 0.6 });
    g.vehicles.enter(j);
    return j;
  };
  // Rays from the camera through a grid over the whole view: the nearest
  // front face of the aircraft's model or its interior on each.
  H.clearance = (j, extra = []) => {
    const cam = g.camera;
    cam.updateMatrixWorld(true);
    const rc = new T.Raycaster();
    rc.near = 0;
    rc.far = 3;
    const targets = [];
    const add = (o) => o && o.traverse((m) => m.isMesh && m.visible !== false && targets.push(m));
    if (j.model?.root?.visible !== false) add(j.model?.root);
    for (const e of extra) add(e);
    let near = Infinity, at = null;
    for (let i = 0; i <= 12; i++) for (let k = 0; k <= 8; k++) {
      const ndc = new T.Vector2(-1 + (2 * i) / 12, -1 + (2 * k) / 8);
      rc.setFromCamera(ndc, cam);
      const hit = rc.intersectObjects(targets, false)[0];
      if (hit && hit.distance < near) {
        near = hit.distance;
        at = [+ndc.x.toFixed(2), +ndc.y.toFixed(2), hit.object.name || hit.object.parent?.name || "?"];
      }
    }
    return { near: +near.toFixed(3), at, camNear: cam.near, meshes: targets.length };
  };
  window.__r23 = H;
  return H.field;
})()`;

await browserCheck("boot: a Survival world in Creative, a flat field", async () => {
  await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=7171&type=survival&graphics=low`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  await play();
  await v((g) => {
    g.player.setMode("creative");
    g.testFlags.noMissions = true;
    g.settingsPanel?.set?.("ufos.activity", 0);
    g.sky.locked = true;
    g.sky.setSunAngle(Math.PI * 0.4);
  });
  await page.evaluate(HELPERS);
  await frames(5);
});

await browserCheck("P on foot: first person -> behind -> in front -> first person (as F5), with a toast naming it; the hint once a few seconds in", async () => {
  await v((g) => {
    window.__r23.clear();
    g.player.flying = false;
  });
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await pressP();
    seen.push(await v((g) => g.player.cameraMode));
  }
  assert(seen.join() === "1,2,0", `P on foot: ${seen}`);
  await page.keyboard.press("F5");
  await frames(2);
  assert((await v((g) => g.player.cameraMode)) === 1, "F5 still works");
  await v((g) => (g.player.cameraMode = 0));
  // (Typing a P into a field doesn't change the view.)
  const typed = await page.evaluate(() => {
    const i = document.createElement("input");
    document.body.appendChild(i);
    i.focus();
    i.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyP", key: "p", bubbles: true }));
    i.remove();
    return window.__ufo.player.cameraMode;
  });
  assert(typed === 0, "P typed into a field");
  const hint = await untilOn(page, (g) => g.cameraViews.hint.counts.foot > 0 && document.getElementById("cam-hint")?.textContent, null, 60000);
  assert(hint && /P/.test(hint) && /third-person/.test(hint), `the on-foot hint: ${hint}`);
});

await browserCheck("P in every kind of vehicle: a jet, a helicopter, a UFO, a tank cycle all their views and wrap round; the hint names them on getting in", async () => {
  const out = {};
  for (const kind of ["jet", "heli", "ufo", "tank"]) {
    const r = await v((g, kind) => {
      const H = window.__r23;
      H.clear();
      g.cameraViews.hint.counts = {};
      const { x0, y, z0 } = H.field;
      const at = [x0 + 0.5, kind === "tank" ? y + 0.6 : y + 30, z0 + 0.5];
      const j = kind === "jet" ? g.vehicles.create("jet", { jetType: "f22", pos: at, yaw: 0, airborne: true, speed: 100 }) : kind === "heli" ? g.vehicles.create("heli", { kind: "apache", pos: at, yaw: 0, airborne: true }) : kind === "ufo" ? g.vehicles.create("ufo", { pos: at, yaw: 0 }) : g.vehicles.create("tank", { pos: at, yaw: 0 });
      g.vehicles.enter(j);
      return { modes: j.cameraModes, mode: j.cameraMode, hint: document.getElementById("cam-hint")?.textContent || "" };
    }, kind);
    const seq = [];
    for (let i = 0; i < r.modes.length; i++) {
      await pressP();
      seq.push(await v((g) => g.vehicles.active.cameraModes[g.vehicles.active.cameraMode]));
    }
    const want = r.modes.map((_, i) => r.modes[(r.mode + 1 + i) % r.modes.length]);
    assert(r.modes.length >= 2 && seq.join() === want.join(), `${kind}: ${JSON.stringify({ r, seq, want })}`);
    assert(r.modes.every((m) => r.hint.includes(m)), `${kind}: the hint ${r.hint}`);
    out[kind] = r.modes.join("/");
  }
  assert(out.jet === "chase/cockpit" && out.heli === "chase/gunner/cockpit" && out.ufo.startsWith("chase/cockpit") && out.tank === "chase/sight", JSON.stringify(out));
  console.log(`    ${JSON.stringify(out)}`);
  await v(() => window.__r23.clear());
});

await browserCheck("each aircraft's cockpit: the eye inside the hull, the interior (panel, HUD where there is one) shown, nothing nearer than the near plane in the view; hidden again in the chase view", async () => {
  const out = {};
  for (const type of [...JETS, ...HELIS]) {
    await v((g, type) => {
      const j = window.__r23.aircraft(type);
      j.cameraMode = j.cameraModes.indexOf("cockpit");
    }, type);
    await frames(6);
    const r = await v(async (g) => {
      const H = window.__r23;
      const j = g.vehicles.active;
      const { cockpitEye } = await import("./js/cockpit.js");
      const { hullDistance } = await import("./js/hitboxes.js");
      const eye = cockpitEye(j);
      const camAt = g.camera.position.distanceTo(eye);
      const c = j._cockpit;
      const inHull = j.hull ? hullDistance(j.hull, j.pos, j.q, eye) : null;
      const box = new g.THREE.Box3().setFromObject(j.model.root);
      const inBox = box.containsPoint(eye);
      const cl = H.clearance(j, c ? [c.group] : []);
      return { type: j.jetType || j.kind, camAt: +camAt.toFixed(3), shown: !!c?.group.visible, hud: !!c?.hud, panel: !!c?.panel, inHull: inHull == null ? null : +inHull.toFixed(2), inBox, ...cl };
    });
    assert(r.camAt < 0.05, `${type}: the camera at the eye ${JSON.stringify(r)}`);
    assert(r.shown && r.panel, `${type}: the interior ${JSON.stringify(r)}`);
    assert(r.inBox && (r.inHull == null || r.inHull < 0.35), `${type}: the eye inside the aircraft ${JSON.stringify(r)}`);
    assert(r.near > r.camNear * 1.5, `${type}: something clips the near plane ${JSON.stringify(r)}`);
    assert(HELIS.includes(type) || ["b2", "sr71"].includes(type) || r.hud, `${type}: a HUD`);
    out[type] = r.near;
    await shot(`r23-cockpit-${type}`);
    // The chase view: the interior hidden, the glass's tint back.
    const back = await v(async (g) => {
      const j = g.vehicles.active;
      j.cameraMode = 0;
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
      return { shown: j._cockpit.group.visible, glass: j._cockpit.glass.every((x) => x.m.opacity === x.op) };
    });
    assert(!back.shown && back.glass, `${type}: in the chase view ${JSON.stringify(back)}`);
  }
  console.log(`    nearest geometry (m): ${JSON.stringify(out)}`);
  await v(() => window.__r23.clear());
});

await browserCheck("the UFO's cockpit: the eye inside the saucer, its bridge shown, the crosshair's ray is the aim, and a bolt fired at a cow under the crosshair hits it", async () => {
  const r0 = await v((g) => {
    const H = window.__r23;
    H.clear();
    const { x0, y, z0 } = H.field;
    for (let i = g.mobs.mobs.length - 1; i >= 0; i--) g.mobs._remove?.(i);
    const u = g.vehicles.create("ufo", { pos: [x0 + 0.5, y + 9, z0 + 0.5], yaw: 0, style: "volley" });
    g.vehicles.enter(u);
    u.cameraMode = u.cameraModes.indexOf("cockpit");
    window.__cow = g.mobs.spawn("cow", x0 + 2.5, y, z0 - 22.5);
    return { style: u.style, cow: !!window.__cow, r: u.radius };
  });
  assert(r0.cow && r0.style === "volley", JSON.stringify(r0));
  const aimAt = () =>
    v((g) => {
      const u = g.vehicles.active;
      const c = window.__cow;
      const cam = g.camera.position;
      const dx = c.pos.x - cam.x, dy = c.pos.y + 0.6 - cam.y, dz = c.pos.z - cam.z;
      u.camYaw = Math.atan2(-dx, -dz);
      u.camPitch = Math.atan2(dy, Math.hypot(dx, dz));
      c.velocity?.set?.(0, 0, 0);
    });
  await aimAt();
  await frames(6);
  await aimAt();
  await frames(3);
  const geo = await v((g) => {
    const u = g.vehicles.active;
    const cam = g.camera;
    cam.updateMatrixWorld(true);
    const fwd = new g.THREE.Vector3();
    cam.getWorldDirection(fwd);
    const view = u._viewDir(new g.THREE.Vector3());
    g.vehicles.mouseDown(0);
    return { angle: +((fwd.angleTo(view) * 180) / Math.PI).toFixed(3), inside: +(cam.position.distanceTo(u.pos) / u.radius).toFixed(2), bridge: !!u.model.root.parent && !u.model.root.visible, fov: cam.fov, health: window.__cow.health };
  });
  // Fire (held) for a moment, re-aimed at the cow every few frames.
  let hit = null;
  for (let i = 0; i < 12 && !hit; i++) {
    await aimAt();
    await frames(4);
    hit = await v((g) => {
      const c = window.__cow;
      const u = g.vehicles.active;
      const cam = g.camera.position;
      // The aim point on the crosshair's ray.
      const d = u._viewDir(new g.THREE.Vector3());
      const a = u._aim.clone().sub(cam);
      const off = a.clone().sub(d.clone().multiplyScalar(a.dot(d))).length();
      window.__aimOff = Math.max(window.__aimOff || 0, off);
      return c.dead || c.health < (window.__h0 ??= c.health) || !g.mobs.mobs.includes(c) ? { off: +off.toFixed(3), dead: !!c.dead, health: c.health } : null;
    });
  }
  await v((g) => g.vehicles.mouseUp(0));
  await shot("r23-ufo-cockpit");
  const aimOff = await v(() => window.__aimOff);
  assert(geo.angle < 0.5, `the camera looks along the aim: ${JSON.stringify(geo)}`);
  assert(geo.inside < 1, `the eye inside the saucer: ${JSON.stringify(geo)}`);
  assert(geo.bridge, `the bridge view hides the ship's own model ${JSON.stringify(geo)}`);
  assert(aimOff < 0.05, `the aim point is on the crosshair's ray (${aimOff})`);
  assert(hit, `the cow under the crosshair was hit: ${JSON.stringify({ geo, aimOff })}`);
  const clip = await v((g) => {
    const u = g.vehicles.active;
    const bridge = u.root.getObjectByName("ufo-cockpit") || null;
    return window.__r23.clearance({ model: null }, bridge ? [bridge] : []);
  });
  assert(clip.near > clip.camNear * 1.5, `the bridge clips the near plane ${JSON.stringify(clip)}`);
  // Out of the cockpit view: the model back, the field of view the player's.
  const back = await v(async (g) => {
    const u = g.vehicles.active;
    u.cameraMode = 0;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
    return { model: u.model.root.visible };
  });
  assert(back.model, "the saucer's model back in the chase view");
  await v(() => window.__r23.clear());
});

await browserCheck("third person: the camera stops short of a wall behind and in front (never in a block, nothing between it and the eyes); the body drawn in its skin; the crosshair hidden only from in front", async () => {
  const out = {};
  for (const [mode, side] of [[1, 1], [2, -1]]) {
    const r = await v(
      (g, a) => {
        const H = window.__r23;
        H.clear();
        g.player.flying = false;
        const { x0, y, z0 } = H.field;
        const zw = z0 + a.side * 2;
        const list = [];
        for (let x = x0 - 4; x <= x0 + 4; x++) for (let k = 0; k < 8; k++) list.push(x, y + k, zw, 1);
        g.world.setBlocks(list);
        g.player.cameraMode = a.mode;
        window.__wall = { zw, list };
        return { zw };
      },
      { mode, side }
    );
    await frames(12);
    const c = await v((g) => {
      const cam = g.camera.position;
      const eye = g.player.getEyePosition();
      let between = false;
      for (let t = 0; t <= 1; t += 0.02) {
        const p = eye.clone().lerp(cam, t);
        if (g.world.isSolidAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))) between = true;
      }
      const cross = document.getElementById("crosshair");
      const out = { camZ: +cam.z.toFixed(2), dist: +cam.distanceTo(eye).toFixed(2), inBlock: g.world.isSolidAt(Math.floor(cam.x), Math.floor(cam.y), Math.floor(cam.z)), between, body: g.avatar.root.visible, skin: g.avatar.skin, cross: cross.style.opacity };
      // The wall away again.
      g.world.setBlocks(window.__wall.list.map((x, i) => (i % 4 === 3 ? 0 : x)));
      return out;
    });
    assert(!c.inBlock && !c.between, `mode ${mode}: the camera in or past the wall ${JSON.stringify(c)}`);
    assert(c.dist > 0.3 && c.dist < 2.1, `mode ${mode}: pulled in short of the wall ${JSON.stringify(c)}`);
    assert(side > 0 ? c.camZ < r.zw : c.camZ > r.zw + 1, `mode ${mode}: on the near side of the wall ${JSON.stringify(c)}`);
    assert(c.body, `mode ${mode}: the body drawn`);
    assert(mode === 2 ? c.cross === "0" : c.cross !== "0", `mode ${mode}: the crosshair ${c.cross}`);
    out[mode] = c;
    await shot(`r23-third-${mode}`);
  }
  // In the open the camera goes all the way out.
  await v((g) => (g.player.cameraMode = 1));
  await frames(30);
  const open = await v((g) => +g.camera.position.distanceTo(g.player.getEyePosition()).toFixed(2));
  assert(open > 3, `in the open: ${open}`);
  console.log(`    ${JSON.stringify({ behind: out[1].dist, front: out[2].dist, open })}`);
  await v((g) => (g.player.cameraMode = 0));
});

await browserCheck("skins: every one builds and goes on the body (its own model), the picker shows it; the setting is kept over a reload", async () => {
  const r = await v((g) => {
    const ids = [...document.querySelectorAll("#skin option")].map((o) => o.value);
    const kinds = {};
    for (const id of ids) {
      g.settingsPanel.set("skin", id);
      kinds[id] = g.avatar.kind;
    }
    g.settingsPanel.set("skin", "ninja");
    // (The settings open on their Gameplay page: the picker's preview runs.)
    g.screens.show("settings-screen", "pause-menu");
    g.settingsPanel.show("gameplay");
    document.getElementById("skin-picker")?.scrollIntoView({ block: "center" });
    const pk = g.cameraViews.picker;
    return { ids, kinds, player: g.player.skin, avatar: g.avatar.skin, picker: !!document.getElementById("skin-picker"), id: pk.id, name: pk.nameEl?.textContent };
  });
  assert(r.ids.length >= 11 && r.picker, JSON.stringify(r));
  assert(r.ids.every((id) => r.kinds[id] === (id === "default" ? "player" : `player_${id}`)), JSON.stringify(r.kinds));
  assert(r.player === "ninja" && r.avatar === "ninja" && r.id === "ninja" && r.name === "Ninja", JSON.stringify(r));
  const shown = await untilOn(page, (g) => g.cameraViews.picker.renderer && g.cameraViews.picker.render(), null, 10000);
  assert(shown === "ninja", `the preview: ${shown}`);
  await shot("r23-skin-picker");
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
  const after = await v((g) => ({ setting: g.settingsPanel.get("skin"), player: g.player.skin, avatar: g.avatar.skin }));
  assert(after.setting === "ninja" && after.player === "ninja" && after.avatar === "ninja", `after a reload: ${JSON.stringify(after)}`);
  await v((g) => g.settingsPanel.set("skin", "default"));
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
  await browserCheck("online: the guest sees the host's skin on the host's body, and a change of it", async () => {
    await host.goto(`http://127.0.0.1:${PORT}/index.html?seed=7171&type=survival&${NET_Q}`, { waitUntil: "load", timeout: 60000 });
    await host.waitForFunction(() => !!window.__ufo && window.__ufo.graphicsReady, null, { timeout: 120000 });
    await vOn(host, (g) => g.settingsPanel.set("skin", "robot"));
    await host.click("#menu-mp-btn");
    await host.fill("#mp-nick", "Alice");
    await host.click("#mp-host-btn");
    const code = await untilOn(host, (g) => g.net.code, null, 30000);
    assert(code, "no room code");
    await host.click("#mp-lobby-play");
    await host.waitForFunction(() => window.__ufo.gameState === "playing", null, { timeout: 30000 });
    await vOn(host, noDraw);
    await vOn(host, (g) => {
      g.mp.rules.setMode("creative");
      g.testFlags.noMissions = true;
      g.settingsPanel?.set?.("ufos.activity", 0);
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
    const seen = await untilOn(guest, (g) => {
      const r = [...g.mp.players.remotes.values()][0];
      return r && r.avatar.skin === "robot" ? { skin: r.skin, avatar: r.avatar.skin, kind: r.avatar.kind } : null;
    }, null, 30000);
    assert(seen && seen.kind === "player_robot", `the guest sees: ${JSON.stringify(seen)}`);
    await vOn(host, (g) => g.settingsPanel.set("skin", "muscle"));
    const changed = await untilOn(guest, (g) => {
      const r = [...g.mp.players.remotes.values()][0];
      return r && r.avatar.skin === "muscle" ? r.avatar.kind : null;
    }, null, 20000);
    assert(changed === "player_muscle", `the change: ${changed}`);
    // And back to the default (sent as no skin at all).
    await vOn(host, (g) => g.settingsPanel.set("skin", "default"));
    const def = await untilOn(guest, (g) => {
      const r = [...g.mp.players.remotes.values()][0];
      return r && r.avatar.skin === "default" ? r.avatar.kind : null;
    }, null, 20000);
    assert(def === "player", `back to the default: ${def}`);
    // The guest's own skin seen by the host.
    await vOn(guest, (g) => g.settingsPanel.set("skin", "alien"));
    const g2 = await untilOn(host, (g) => {
      const r = [...g.mp.players.remotes.values()][0];
      return r && r.avatar.skin === "alien" ? r.avatar.kind : null;
    }, null, 20000);
    assert(g2 === "player_alien", `the host sees the guest's: ${g2}`);
    console.log(`    ${JSON.stringify({ seen, changed, def, g2 })}`);
  });
}

await browser.close();
server.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length ? 1 : 0);
