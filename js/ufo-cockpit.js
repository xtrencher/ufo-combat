// (Round 23) The UFO's first-person cockpit (the "cockpit" camera of the
// pilotable UFOs, js/vehicle-ufo.js; P or F5 cycles to it): the view from
// the saucer's bridge under its dome.
//   - the dome's curved rim low round the view, with a glowing strip, and
//     its thin ribs curving overhead; a faint tint of the glass;
//   - a crescent console in front with glowing alien instruments: glyph
//     panels that scroll, a pulsing orb, a holographic radar of what is
//     around (UFOs, aircraft, creatures), gauges for the speed, the dash and
//     the superweapon, the hull;
//   - a slight hum: the view floats up and down a hair, the glow flickers;
//   - a kick of the field of view on a dash (and a little on a boost), the
//     rim flaring white; the tractor beam bathes the bridge in its blue,
//     the superweapon's charge in red; a shot flashes the rim.
// The camera looks exactly where the mouse aims (the ship's camYaw and
// camPitch, no roll), so the crosshair is the aim: the ship's weapons all
// converge on what is under it (js/vehicle-ufo.js _weapons). The ship's own
// model is hidden while this view is on (the eye is inside it); the
// interior turns with the saucer (which follows the view with a lag).
import * as THREE from "three";
import { createEntityMaterial, bindEntityLight } from "./shaders.js";

const LIVE = new Set();
const _v = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, "YXZ");

// The eye above the ship's middle (in its root's frame: the root sits at
// the ship's position, unturned).
function eyeOffset(v, out) {
  const r = v.radius;
  const info = v.info || { h: 0.5, bottom: 0.25 };
  return out.set(0, (info.h * 0.5 - info.bottom) * r + Math.min(1.4, 0.12 * r + 0.3), 0);
}

export function ufoCockpitEye(v, out = new THREE.Vector3()) {
  return eyeOffset(v, out).add(v.pos);
}

function glowMat(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
}

function canvasTex(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx: canvas.getContext("2d"), tex };
}

function build(v) {
  const g = new THREE.Group();
  g.name = "ufo-cockpit";
  const R = 1.3; // the dome's radius round the eye
  const hullMat = createEntityMaterial("color");
  const openMat = createEntityMaterial("color", null, { side: THREE.DoubleSide }); // (open pieces, seen from inside)
  const light = () => v.model?.light || { sky: 15, block: 0 };
  const colored = (geo, hex, mat = hullMat) => {
    const c = new THREE.Color(hex);
    const n = geo.getAttribute("position").count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // (A little shading by height: darker low down.)
      const k = 0.75 + 0.25 * Math.max(0, Math.min(1, geo.getAttribute("position").getY(i) + 0.8));
      arr[i * 3] = c.r * k;
      arr[i * 3 + 1] = c.g * k;
      arr[i * 3 + 2] = c.b * k;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    if (!geo.getAttribute("uv")) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const m = new THREE.Mesh(geo, mat);
    bindEntityLight(m, light);
    m.frustumCulled = false;
    return m;
  };
  // The dome's rim, all round, low in the view.
  const rimY = -0.3;
  const rim = colored(new THREE.TorusGeometry(R, 0.07, 8, 64).rotateX(Math.PI / 2).translate(0, rimY, 0), 0x3a3f52);
  g.add(rim);
  const strip = new THREE.Mesh(new THREE.TorusGeometry(R - 0.03, 0.014, 6, 96).rotateX(Math.PI / 2).translate(0, rimY + 0.07, 0), glowMat(0x55e0ff, 0.9));
  strip.frustumCulled = false;
  g.add(strip);
  // The bridge's floor ring below the rim (seen looking down) and its inner wall.
  g.add(colored(new THREE.CylinderGeometry(R + 0.02, R - 0.1, 0.5, 48, 1, true).translate(0, rimY - 0.27, 0), 0x2a2e3c, openMat));
  g.add(colored(new THREE.RingGeometry(0.2, R - 0.08, 48).rotateX(-Math.PI / 2).translate(0, rimY - 0.5, 0), 0x22252f));
  // The ribs: curving up from the rim to a ring over the head (none ahead).
  for (let k = 1; k < 8; k++) {
    if (k === 4) continue; // (straight behind: under the rear console's light)
    const a = (k / 8) * Math.PI * 2;
    const arc = new THREE.TorusGeometry(R, 0.016, 5, 20, Math.PI / 2 - 0.25);
    arc.rotateY(Math.PI / 2); // (in the YZ plane, from +Z up)
    const rib = colored(arc.rotateY(a).translate(0, rimY, 0), 0x4a4f66);
    g.add(rib);
  }
  g.add(colored(new THREE.TorusGeometry(0.35, 0.03, 6, 32).rotateX(Math.PI / 2).translate(0, rimY + R * 0.97, 0), 0x4a4f66));
  // The glass: a faint tint (seen from inside).
  const glass = new THREE.Mesh(new THREE.SphereGeometry(R + 0.04, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, rimY, 0), new THREE.MeshBasicMaterial({ color: 0x6ad8ff, transparent: true, opacity: 0.05, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
  glass.frustumCulled = false;
  g.add(glass);
  // The console: a crescent desk in front, below the view.
  const deskY = -0.42;
  const desk = new THREE.RingGeometry(0.5, 0.86, 40, 1, Math.PI / 2 - 1.05, 2.1);
  desk.rotateX(-Math.PI / 2); // (flat, the ring's +Y to -Z: the arc centred ahead)
  g.add(colored(desk.translate(0, deskY, 0), 0x2c3040));
  // (Its face toward the pilot, the inner edge, and a glowing lip along it.)
  const deskFace = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 40, 1, true, Math.PI - 1.05, 2.1);
  g.add(colored(deskFace.translate(0, deskY - 0.15, 0), 0x252836, openMat));
  const deskLip = new THREE.TorusGeometry(0.5, 0.012, 5, 40, 2.1);
  deskLip.rotateX(Math.PI / 2).rotateY(Math.PI / 2 + 1.05);
  const lip = new THREE.Mesh(deskLip.translate(0, deskY + 0.005, 0), glowMat(0x9a6aff, 0.8));
  lip.frustumCulled = false;
  g.add(lip);
  // The instruments on the desk: three glyph panels (canvas), angled up.
  const glyph = canvasTex(256, 128);
  const panels = [];
  for (const [ang, w] of [[-0.62, 0.26], [0, 0.3], [0.62, 0.26]]) {
    const geo = new THREE.PlaneGeometry(w, 0.13);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glyph.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    const r = 0.7;
    m.position.set(Math.sin(ang) * r, deskY + 0.06, -Math.cos(ang) * r);
    m.rotation.set(-0.95, -ang, 0, "YXZ");
    m.frustumCulled = false;
    g.add(m);
    panels.push(m);
  }
  // The orb in the middle of the desk, pulsing.
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), glowMat(0x7affd0, 1));
  orb.position.set(0, deskY + 0.16, -0.62);
  orb.frustumCulled = false;
  g.add(orb);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0x55ffc0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
  halo.scale.setScalar(0.22);
  halo.position.copy(orb.position);
  g.add(halo);
  // A holographic radar (left) and a ring of gauges (right), floating over the desk.
  const radar = canvasTex(256, 256);
  const radarMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: radar.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
  radarMesh.position.set(-0.46, deskY + 0.17, -0.56);
  radarMesh.rotation.set(-1.0, 0.65, 0, "YXZ");
  radarMesh.frustumCulled = false;
  g.add(radarMesh);
  const gauges = canvasTex(256, 256);
  const gaugeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: gauges.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
  gaugeMesh.position.set(0.46, deskY + 0.17, -0.56);
  gaugeMesh.rotation.set(-1.0, -0.65, 0, "YXZ");
  gaugeMesh.frustumCulled = false;
  g.add(gaugeMesh);
  // The bridge's ambient glow from below (the beam's blue, the superweapon's red).
  const wash = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0x3aa0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
  wash.scale.set(2.6, 1.0, 1);
  wash.position.set(0, deskY - 0.1, -0.9);
  g.add(wash);
  g.traverse((o) => {
    if (o.isMesh || o.isSprite) o.renderOrder = 3;
  });
  g.visible = false;
  v.root.add(g);
  return { group: g, strip, lip, orb, halo, wash, glyph, radar, gauges, panels, t: 0, drawT: 9, fov: 0, flash: 0, lastShot: 0, hidModel: false, shown: false };
}

let _halo = null;
function haloTexture() {
  if (_halo) return _halo;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d");
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.35)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  _halo = new THREE.CanvasTexture(c);
  return _halo;
}

// The camera for the cockpit view, and the interior (per frame).
export function ufoCockpitCamera(v, camera, dt) {
  let c = v._ufoCockpit;
  if (!c) {
    c = v._ufoCockpit = build(v);
    LIVE.add(v);
  }
  c.shown = true;
  c.t += dt;
  const t = c.t;
  // The ship's own hull is round the eye: hidden while seen from inside.
  if (v.model?.root && v.model.root.visible) {
    v.model.root.visible = false;
    c.hidModel = true;
  }
  // The eye, with the hum: a slow float and a faint fast tremor.
  const hum = Math.sin(t * 1.7) * 0.035 + Math.sin(t * 23) * 0.004;
  eyeOffset(v, _v);
  camera.position.copy(v.pos).add(_v);
  camera.position.y += hum;
  camera.up.set(0, 1, 0);
  camera.rotation.order = "YXZ";
  camera.rotation.set(v.camPitch, v.camYaw, 0);
  // The interior: at the eye (without the hum: the view floats in it), turned with the saucer.
  const g = c.group;
  g.visible = true;
  g.position.copy(_v);
  g.rotation.set(v.tilt?.x ?? 0, v.yaw ?? 0, v.tilt?.z ?? 0, "YXZ");
  // The field of view: the player's, kicked out by a dash, a little by a boost.
  const base = v.manager.player?.fov || 75;
  const speed = v.vel.length();
  const boost = speed > v.cruise * 1.6 ? 1 : 0;
  const want = v.dashing ? 22 : boost * 7;
  c.fov += (want - c.fov) * Math.min(1, dt * (want > c.fov ? 10 : 4));
  const fov = Math.min(140, base + c.fov);
  if (Math.abs(camera.fov - fov) > 0.02) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  // The glows: the rim strip (cyan; white on a dash, red with the
  // superweapon charging, a flash on a shot), the beam's wash.
  const shot = v.gun?.t ?? 0;
  if (shot > c.lastShot + 0.01) c.flash = 1;
  c.lastShot = shot;
  c.flash = Math.max(0, c.flash - dt * 6);
  const sw = v.sw?.state || "idle";
  const flick = 0.9 + Math.sin(t * 37) * 0.05 + Math.sin(t * 11.3) * 0.05;
  const col = c.strip.material.color;
  if (v.dashing) col.setRGB(1, 1, 1);
  else if (sw === "charge" || sw === "fire") col.setRGB(1, 0.25 + 0.2 * Math.sin(t * 20), 0.15);
  else if (v.cfg?.ghost) col.setRGB(0.75, 0.45, 1);
  else col.setRGB(0.33 + c.flash * 0.6, 0.88, 1);
  c.strip.material.opacity = Math.min(1, flick * (0.75 + c.flash * 0.5 + (v.dashing ? 0.3 : 0)));
  c.lip.material.opacity = 0.55 + 0.25 * Math.sin(t * 2.3);
  const pulse = 0.75 + 0.25 * Math.sin(t * 3.1);
  c.orb.scale.setScalar(0.9 + 0.2 * pulse);
  c.halo.material.opacity = 0.5 + 0.4 * pulse;
  const beam = v.beam?.strength ?? (v.beam?.on ? 1 : 0);
  const wash = Math.max(beam * 0.8, sw === "charge" ? 0.5 + 0.3 * Math.sin(t * 18) : sw === "fire" ? 0.9 : 0);
  c.wash.material.opacity = wash;
  c.wash.material.color.setHex(sw !== "idle" ? 0xff3a1a : 0x3aa0ff);
  // The instruments (redrawn ten times a second).
  c.drawT += dt;
  if (c.drawT > 0.1) {
    c.drawT = 0;
    drawGlyphs(c, t);
    drawRadar(v, c, t);
    drawGauges(v, c);
  }
}

export function hideUfoCockpit(v) {
  const c = v?._ufoCockpit;
  if (!c) return;
  c.group.visible = false;
  c.shown = false;
  if (c.hidModel && v.model?.root) v.model.root.visible = true;
  c.hidModel = false;
  // (A dash's kick of the field of view, undone: the other views keep the player's.)
  const cam = v.manager?.cameraRef;
  const fov = v.manager?.player?.fov;
  if (c.fov > 0.01 && cam && fov && Math.abs(cam.fov - fov) > 0.01) {
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
  c.fov = 0;
}

// Hides the bridge (and shows the ship again) when its view did not run
// since the last tick: the pilot got out, the view changed.
export function tickUfoCockpits() {
  for (const v of LIVE) {
    const c = v._ufoCockpit;
    if (!c) {
      LIVE.delete(v);
      continue;
    }
    if (!c.shown) hideUfoCockpit(v);
    c.shown = false;
    if (!v.root.parent || v.removeAt !== undefined) {
      hideUfoCockpit(v);
      c.group.traverse((o) => {
        if (o.isMesh || o.isSprite) {
          o.geometry?.dispose();
          if (o.material.map && o.material.map !== _halo) o.material.map.dispose();
          o.material.dispose();
        }
      });
      c.group.parent?.remove(c.group);
      v._ufoCockpit = null;
      LIVE.delete(v);
    }
  }
}

// ---------- The instruments ----------

// An alien glyph: a few strokes on a 3 x 3 grid, from its number (no font needed).
function glyph(ctx, k, x, y, s) {
  let h = (k * 2654435761) >>> 0;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = h % 9;
    h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
    const b = h % 9;
    h = Math.imul(h ^ (h >>> 11), 2246822519) >>> 0;
    ctx.moveTo(x + (a % 3) * s, y + Math.floor(a / 3) * s);
    ctx.lineTo(x + (b % 3) * s, y + Math.floor(b / 3) * s);
  }
  if (k % 3 === 0) ctx.arc(x + s, y + s, s * 0.45, 0, Math.PI * 2);
  ctx.stroke();
}

function drawGlyphs(c, t) {
  const { ctx, canvas } = c.glyph;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "rgba(40, 120, 255, 0.25)";
  ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 2.5;
  const scroll = Math.floor(t * 6);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 10; col++) {
      const k = row * 37 + col * 11 + scroll * (row + 1);
      const on = ((col + row + scroll) % 5) !== 0;
      ctx.strokeStyle = on ? (row === 0 ? "#9affd8" : "#55c8ff") : "#c06aff";
      glyph(ctx, k, 8 + col * 25, 10 + row * 30, 8);
    }
  }
  // A wave line.
  ctx.strokeStyle = "#ff6af0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < W; x += 4) ctx.lineTo(x, H - 14 + Math.sin(x * 0.08 + t * 6) * 8 * Math.sin(t * 1.3));
  ctx.stroke();
  c.glyph.tex.needsUpdate = true;
}

function drawRadar(v, c, t) {
  const { ctx, canvas } = c.radar;
  const S = canvas.width;
  const m = S / 2;
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = "rgba(90, 255, 200, 0.7)";
  ctx.lineWidth = 2;
  for (const k of [0.33, 0.66, 0.98]) {
    ctx.beginPath();
    ctx.arc(m, m, m * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The sweep.
  const a = t * 2.4;
  const gr = ctx.createConicGradient ? ctx.createConicGradient(a - 0.8, m, m) : null;
  if (gr) {
    gr.addColorStop(0, "rgba(90,255,200,0)");
    gr.addColorStop(0.12, "rgba(90,255,200,0.35)");
    gr.addColorStop(0.13, "rgba(90,255,200,0)");
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(m, m, m * 0.98, 0, Math.PI * 2);
    ctx.fill();
  }
  // What is around: UFOs (red), aircraft (amber), creatures (green); up is the view.
  const mgr = v.manager;
  const range = 400;
  const yaw = v.camYaw;
  const blip = (p, col, size) => {
    const dx = p.x - v.pos.x;
    const dz = p.z - v.pos.z;
    // (Turned so the view's direction is up.)
    const rx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const rz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    const d = Math.hypot(rx, rz);
    if (d > range) return;
    ctx.fillStyle = col;
    ctx.fillRect(m + (rx / range) * m * 0.95 - size / 2, m + (rz / range) * m * 0.95 - size / 2, size, size);
  };
  try {
    for (const u of mgr.ufos?.ufos || []) if (u.pos && u.state !== "gone") blip(u.pos, "#ff5050", 9);
    for (const o of mgr.vehicles || []) if (o !== v && o.alive && o.pos) blip(o.pos, "#ffc040", 8);
    let n = 0;
    for (const mob of mgr.mobs?.mobs || []) {
      if (n++ > 60) break;
      if (mob.pos || mob.position) blip(mob.pos || mob.position, "#70ff90", 5);
    }
  } catch {}
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(m, m - 8);
  ctx.lineTo(m - 6, m + 6);
  ctx.lineTo(m + 6, m + 6);
  ctx.fill();
  c.radar.tex.needsUpdate = true;
}

function drawGauges(v, c) {
  const { ctx, canvas } = c.gauges;
  const S = canvas.width;
  const m = S / 2;
  ctx.clearRect(0, 0, S, S);
  ctx.lineCap = "round";
  const arc = (r, frac, col, w = 12) => {
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(m, m, r, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.arc(m, m, r, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * Math.max(0.001, Math.min(1, frac)));
    ctx.stroke();
  };
  const cfg = v.cfg || {};
  const speedK = Math.log(Math.max(1, v.vel.length())) / Math.log(Math.max(2, (cfg.maxSpeed || 300) * 3));
  arc(m * 0.9, speedK, "#55e0ff");
  const dashK = (cfg.dash ?? 1) <= 0 ? 0 : v.dashing ? 1 : v.dashT > 0 ? 1 - v.dashT / (v.dashTotal || 2.5) : 1;
  arc(m * 0.7, dashK, v.dashing ? "#ffffff" : "#b07aff");
  const sw = v.sw || {};
  const swK = sw.state === "charge" ? sw.t / 1.5 : sw.state === "fire" ? 1 : sw.cool > 0 ? 1 - sw.cool / 12 : 1;
  arc(m * 0.5, swK, sw.state && sw.state !== "idle" ? "#ff4020" : "#ff9a40");
  const hp = v.health / v.maxHealth;
  ctx.fillStyle = hp < 0.3 ? "#ff4040" : "#7affb0";
  ctx.font = "bold 40px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${Math.round(hp * 100)}`, m, m + 14);
  c.gauges.tex.needsUpdate = true;
}
