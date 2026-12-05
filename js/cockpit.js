// (Round 23) Cockpit interiors for the first-person view of every aircraft
// (the jets' and planes' "cockpit" camera, the helicopters' "cockpit").
// Seen from the pilot's eye: the canopy's sills and frame (the bows and
// posts of each type's windscreen), the glare shield, the instrument panel
// with its screens (or the P-51's round dials) drawn live on a canvas, the
// side consoles, and a head-up display on its combiner glass (the P-51: a
// reflector gunsight) with the pitch ladder, the horizon, the flight path
// marker, the heading, speed and height, and the gun cross on the nose's
// line (where the guns fire). The HUD is drawn on the glass as seen from the
// eye, so it lines up with the world (a collimated HUD): the horizon line
// lies on the horizon.
//
// Everything is built per type once (cached by vehicle), hung on the
// vehicle's root at the eye (it moves and banks with the aircraft; free look
// turns only the camera), lit like the aircraft (its model's light), and
// shown only while that view is the camera's: tickCockpits() hides the
// interior of any aircraft whose cockpit camera did not run last frame.
//
//   cockpitEye(v, out)          the eye in the world (the camera's position)
//   showCockpit(v, dt)          shows and updates v's interior (per frame)
//   tickCockpits()              hides those not shown since the last tick
import * as THREE from "three";
import { createEntityMaterial, bindEntityLight } from "./shaders.js";
import { box, rod, mergeGeos } from "./plane-kit.js";

// ---------- Per type ----------
// eye: [x, y, z] in the vehicle's own frame (null: the seat's, as before);
// style: "jet" | "prop" | "heavy" | "sr71" | "heli"; w: the tub's half
// width at the sills; rail: the sills' height (from the eye); panel: the
// panel's distance, top and height; wind: the windscreen (z of its base,
// height, slant back, post positions as fractions of the half width);
// bow: a canopy bow overhead (z); hud: "jet" | "reflector" | null.
const DEFAULT = { style: "jet", w: 0.4, rail: -0.15, panel: [0.6, -0.2, 0.36], wind: null, bow: null, hud: "jet", panelColor: 0x2c3034, frame: 0x23262a, sill: 0x3a3f45 };
const TYPES = {
  f22: { eye: [0, 0.89, -3.9], wind: null, bow: null },
  f16: { eye: [0, 0.89, -3.9], w: 0.38, wind: null },
  f35: { eye: [0, 0.8, -3.36], wind: { z: -0.86, h: 0.42, slant: 0.42, posts: [] }, bow: -0.05 },
  su57: { eye: [0, 0.84, -5.0], wind: { z: -0.9, h: 0.42, slant: 0.45, posts: [] }, bow: -0.1 },
  f14: { eye: [0, 0.9, -4.86], wind: { z: -0.85, h: 0.42, slant: 0.4, posts: [-0.5, 0.5] }, bow: -0.05 },
  a10: { eye: [0, 0.94, -4.0], w: 0.44, wind: { z: -0.75, h: 0.3, slant: 0.29, posts: [-0.6, 0.6] }, bow: 0.05, frame: 0x2a2d30, panelColor: 0x343a36 },
  b2: { eye: [-0.55, 1.78, -6.0], style: "heavy", w: 1.1, rail: -0.18, panel: [0.75, -0.22, 0.42], wind: { z: -1.0, h: 0.4, slant: 0.25, posts: [-0.55, 0, 0.55], top: true }, hud: null, panelColor: 0x2a2c30 },
  sr71: { eye: [0, 0.87, -8.4], style: "sr71", w: 0.36, rail: -0.13, panel: [0.58, -0.17, 0.36], wind: { z: -0.8, h: 0.3, slant: 0.3, posts: [-0.45, 0.45], top: true }, hud: null, frame: 0x16171a, panelColor: 0x1e2024 },
  p51: { eye: [0, 0.86, 0.04], style: "prop", w: 0.38, rail: -0.17, panel: [0.62, -0.2, 0.36], wind: { z: -0.78, h: 0.42, slant: 0.36, posts: [-0.42, 0.42] }, bow: 0.25, hud: "reflector", panelColor: 0x1c1d1e, frame: 0x4a5236, sill: 0x5a6240 },
  ac130: { eye: [-0.44, 0.8, -11.0], style: "heavy", w: 1.3, rail: -0.2, panel: [0.8, -0.24, 0.42], wind: { z: -1.05, h: 0.46, slant: 0.2, posts: [-0.7, -0.15, 0.4, 0.95], top: true }, hud: "jet", panelColor: 0x2c3230, frame: 0x30363a },
  apache: { style: "heli", w: 0.42, rail: -0.2, panel: [0.55, -0.24, 0.3], wind: null, hud: null, panelColor: 0x2e3330, frame: 0x262a26, eyeUp: 0.17, eyeFwd: -2.0 },
  blackhawk: { style: "heli", w: 0.95, rail: -0.22, panel: [0.75, -0.26, 0.36], wind: null, hud: null, panelColor: 0x2a2d30, frame: 0x1e2022, eyeX: 0.45, eyeUp: 0.2, eyeFwd: -0.1 },
};

function cfgOf(v) {
  const id = v.isHeli ? v.kind : v.spec?.id;
  return { ...DEFAULT, ...(TYPES[id] || {}), id };
}

// ---------- The eye ----------

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();

// The eye in the vehicle's root frame.
function eyeLocal(v, cfg, out) {
  if (v.isHeli) {
    const s = v.layout.seat;
    const cy = -(v.model.root.position.y || 0);
    return out.set(s[0] + (cfg.eyeX ?? 0), s[1] - cy + (cfg.eyeUp ?? 0.15), s[2] + (cfg.eyeFwd ?? 0));
  }
  if (cfg.eye) return out.fromArray(cfg.eye);
  const st = v.spec.seat;
  return out.set(st[0], st[1] + 0.08, st[2] - 0.3);
}

export function cockpitEye(v, out = new THREE.Vector3()) {
  const c = v._cockpit?.cfg || cfgOf(v);
  return eyeLocal(v, c, out).applyQuaternion(v.q).add(v.pos);
}

// ---------- Building ----------

// A box turned by (rx, ry, rz) about its centre.
function obox(cx, cy, cz, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
  const g = box(0, 0, 0, sx, sy, sz, color);
  if (rx || ry || rz) g.applyQuaternion(_q.setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")));
  g.translate(cx, cy, cz);
  return g;
}

// Points along an arch from the left sill to the right one: base at
// (+-w, y0, z0), top at (0, y0 + h, z0 + slant).
function archPoints(w, y0, z0, h, slant, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    const s = Math.sin(a);
    pts.push([-w * Math.cos(a), y0 + h * Math.pow(s, 0.7), z0 + slant * s]);
  }
  return pts;
}

function polyRods(pts, r, color) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push(rod(pts[i], pts[i + 1], r, color, 6));
  return out;
}

function canvasTexture(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { canvas, ctx: canvas.getContext("2d"), tex };
}

function build(v) {
  const cfg = cfgOf(v);
  const group = new THREE.Group();
  group.name = "cockpit";
  const geos = [];
  const { w, rail } = cfg;
  const [pz, ptop, ph] = cfg.panel;
  const heavy = cfg.style === "heavy";
  const heli = cfg.style === "heli";
  // (The interior is centred on the eye; a heavy's two-seat deck is wider to the right.)
  const cx = heavy || heli ? -(eyeLocal(v, cfg, _v).x) * 0.6 : 0;
  // The sills (the canopy's rails) down each side, and the tub below them.
  for (const s of [-1, 1]) {
    const x = cx + s * w;
    geos.push(box(x, rail, -0.35, 0.07, 0.06, 1.3, cfg.sill));
    geos.push(box(x + s * 0.02, rail - 0.25, -0.2, 0.05, 0.44, 1.1, cfg.frame));
    // The side console with its switches.
    geos.push(obox(x - s * 0.13, rail - 0.18, -0.05, 0.2, 0.05, 0.7, cfg.panelColor, 0, 0, s * -0.12));
    for (let k = 0; k < 5; k++) geos.push(box(x - s * (0.08 + (k % 2) * 0.07), rail - 0.145, -0.32 + k * 0.13, 0.03, 0.03, 0.03, [0xd8d8d0, 0xe0a020, 0x40c060, 0xc83a2a, 0xd8d8d0][k]));
    // The throttle (left) and a handle on the frame (right).
    if (s < 0 && !heli) geos.push(box(x + 0.14, rail - 0.08, -0.15, 0.05, 0.08, 0.1, 0x1a1a1c));
  }
  // The glare shield over the panel (its front edge rounded down).
  const gw = w * 2 - 0.04;
  geos.push(box(cx, ptop + 0.02, -pz + 0.04, gw, 0.04, 0.16, 0x16181a));
  geos.push(obox(cx, ptop - 0.005, -pz + 0.125, gw, 0.025, 0.04, 0x16181a, -0.6));
  // The panel's body behind its face (tilted back a little).
  const tilt = -0.18;
  geos.push(obox(cx, ptop - ph / 2, -pz - 0.04, gw, ph, 0.05, cfg.panelColor, tilt));
  // The stick between the knees (seen looking down).
  if (!heavy) geos.push(rod([cx, rail - 0.55, -0.32], [cx, rail - 0.27, -0.36], 0.018, 0x1a1a1c), box(cx, rail - 0.25, -0.37, 0.05, 0.07, 0.05, 0x222224));
  // The windscreen's frame: its arch, its posts, a top beam (heavy types).
  const wd = cfg.wind;
  if (wd) {
    const base = rail + 0.01;
    geos.push(...polyRods(archPoints(w, base, wd.z, wd.h, wd.slant).map(([x, y, z]) => [x + cx, y, z]), heavy || heli ? 0.022 : 0.015, cfg.frame));
    for (const f of wd.posts) {
      // A post from the sill up to the arch, leaning back with it.
      const x0 = cx + f * w;
      const a = Math.acos(Math.max(-1, Math.min(1, -f)));
      const top = [x0, base + wd.h * Math.pow(Math.sin(a), 0.7), wd.z + wd.slant * Math.sin(a)];
      geos.push(rod([x0, ptop + 0.03, wd.z + 0.02], top, heavy || heli ? 0.02 : 0.014, cfg.frame, 6));
    }
    if (wd.top) {
      // The cabin roof's front edge and the overhead panel (heavy types, the helicopters).
      const ty = base + wd.h + 0.02;
      geos.push(box(cx, ty + 0.02, wd.z + wd.slant + 0.03, w * 2.1, 0.045, 0.07, cfg.frame));
    }
  }
  // A canopy bow overhead (framed bubbles).
  if (cfg.bow != null) geos.push(...polyRods(archPoints(w * 0.98, rail + 0.01, cfg.bow, 0.42, 0, 10).map(([x, y, z]) => [x + cx, y, z]), 0.014, cfg.frame));
  const mat = createEntityMaterial("color");
  const shell = new THREE.Mesh(mergeGeos(geos), mat);
  shell.frustumCulled = false;
  bindEntityLight(shell, () => v.model?.light || { sky: 15, block: 0 });
  group.add(shell);
  // (Its depth first, drawn over whatever is there: a hull's own skin inside
  // the cockpit (the coaming, a nose seen from too close) cannot hide the
  // panel; the shell itself then draws in the usual way, nearest in front.)
  const punch = new THREE.Mesh(shell.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthFunc: THREE.AlwaysDepth }));
  punch.renderOrder = 1;
  punch.frustumCulled = false;
  group.add(punch);
  // The aircraft's own glass (tinted for the outside), clearer from inside.
  const glass = [];
  v.model?.root?.traverse((o) => {
    const m = o.isMesh && !Array.isArray(o.material) ? o.material : null;
    if (m?.isMeshStandardMaterial && m.transparent && !glass.some((g) => g.m === m)) glass.push({ m, op: m.opacity });
  });

  // The panel's face: a canvas (screens or dials), on the tilted panel.
  const pw = gw - 0.02;
  const P = canvasTexture(512, Math.round((512 * ph) / pw));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ map: P.tex, toneMapped: false, fog: false }));
  face.position.set(cx, ptop - ph / 2, -pz - 0.04 + 0.026);
  face.rotation.x = tilt;
  face.frustumCulled = false;
  group.add(face);

  // The head-up display: a combiner glass over the glare shield (a
  // reflector sight on the P-51), its symbols drawn on a canvas.
  let hud = null;
  if (cfg.hud) {
    const reflector = cfg.hud === "reflector";
    const hz = pz - (reflector ? 0.12 : 0.1);
    const hw = reflector ? 0.07 : 0.11;
    const y0 = ptop + 0.05;
    const y1 = reflector ? y0 + 0.13 : 0.075;
    const ox = heavy ? 0 : 0; // (right in front of the eye)
    const H = canvasTexture(384, Math.round((384 * (y1 - y0)) / (2 * hw)));
    const glassGeo = new THREE.PlaneGeometry(2 * hw, y1 - y0);
    const tint = new THREE.Mesh(glassGeo, new THREE.MeshBasicMaterial({ color: reflector ? 0x8a9aa0 : 0x7fa090, transparent: true, opacity: 0.1, depthWrite: false, fog: false, toneMapped: false }));
    const sym = new THREE.Mesh(glassGeo, new THREE.MeshBasicMaterial({ map: H.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    for (const m of [tint, sym]) {
      m.position.set(ox, (y0 + y1) / 2, -hz);
      m.frustumCulled = false;
      m.renderOrder = 5;
      group.add(m);
    }
    // The combiner's frame (two side bars) or the sight's body.
    const fr = [];
    if (reflector) fr.push(box(ox, y0 - 0.025, -hz - 0.02, 0.1, 0.06, 0.12, 0x2a2a28));
    else for (const s of [-1, 1]) fr.push(box(ox + s * (hw + 0.006), (y0 + y1) / 2 - 0.01, -hz, 0.012, y1 - y0 + 0.02, 0.012, 0x1a1c1e));
    fr.push(box(ox, y0 - 0.006, -hz + 0.005, 2 * hw + 0.02, 0.014, 0.05, 0x1a1c1e));
    const frame = new THREE.Mesh(mergeGeos(fr), mat);
    bindEntityLight(frame, () => v.model?.light || { sky: 15, block: 0 });
    frame.frustumCulled = false;
    group.add(frame);
    hud = { ...H, hz, hw, y0, y1, ox, reflector, t: 0 };
  }
  // (Drawn after the aircraft's own hull: the interior is always in front.)
  group.traverse((o) => {
    if (o.isMesh && !o.renderOrder) o.renderOrder = 2;
  });
  group.visible = false;
  v.root.add(group);
  return { cfg, group, glass, panel: { ...P, t: 1 }, hud, shown: false, dispose: () => {
    group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    group.parent?.remove(group);
  } };
}

// ---------- Showing ----------

const LIVE = new Set();

export function showCockpit(v, dt = 1 / 60) {
  let c = v._cockpit;
  if (!c) {
    c = v._cockpit = build(v);
    LIVE.add(v);
  }
  c.shown = true;
  c.group.visible = true;
  for (const g of c.glass) g.m.opacity = Math.min(g.op, 0.12);
  eyeLocal(v, c.cfg, c.group.position);
  // (The root carries the aircraft's attitude; the group sits in it.)
  c.group.quaternion.identity();
  c.panel.t += dt;
  if (c.panel.t > 0.12) {
    c.panel.t = 0;
    drawPanel(v, c);
    c.panel.tex.needsUpdate = true;
  }
  if (c.hud) {
    drawHud(v, c);
    c.hud.tex.needsUpdate = true;
  }
}

export function hideCockpit(v) {
  if (v?._cockpit) {
    v._cockpit.group.visible = false;
    v._cockpit.shown = false;
    clearGlass(v._cockpit);
  }
}

// The glass's own tint back (seen from outside).
function clearGlass(c) {
  for (const g of c.glass) g.m.opacity = g.op;
}

// Hides every interior whose camera did not run since the last tick (the
// pilot got out, the view changed, the aircraft is gone).
export function tickCockpits() {
  for (const v of LIVE) {
    const c = v._cockpit;
    if (!c) {
      LIVE.delete(v);
      continue;
    }
    if (!v.alive || !v.root.parent) {
      c.dispose();
      v._cockpit = null;
      LIVE.delete(v);
      continue;
    }
    if (!c.shown) {
      c.group.visible = false;
      clearGlass(c);
    }
    c.shown = false;
  }
}

// ---------- The panel ----------

const GREEN = "#7dff9a";
const AMBER = "#ffbf3a";
const CYAN = "#7fdcff";
const RED = "#ff4a3a";

function attitude(v) {
  // Pitch and roll of the aircraft (from its attitude).
  const fwd = _v.set(0, 0, -1).applyQuaternion(v.q);
  const up = _w.set(0, 1, 0).applyQuaternion(v.q);
  const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
  // Roll: the up vector against the vertical plane through the nose.
  const right = new THREE.Vector3(0, 1, 0).cross(fwd);
  let roll = 0;
  if (right.lengthSq() > 1e-6) {
    right.normalize();
    roll = Math.atan2(-up.dot(right), up.y);
  }
  const heading = ((Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 360) % 360;
  return { pitch, roll, heading };
}

function speedOf(v) {
  return v.vel ? v.vel.length() : 0;
}

function altOf(v) {
  return v.pos.y;
}

function screen(x, ctx, X, Y, W, H, night) {
  ctx.fillStyle = "#0a0f0c";
  ctx.fillRect(X, Y, W, H);
  ctx.strokeStyle = night ? "#3a4248" : "#5a6268";
  ctx.lineWidth = 3;
  ctx.strokeRect(X - 1.5, Y - 1.5, W + 3, H + 3);
  // Bezel buttons.
  ctx.fillStyle = "#484e54";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(X + 6 + i * ((W - 18) / 3), Y - 11, 8, 6);
    ctx.fillRect(X + 6 + i * ((W - 18) / 3), Y + H + 5, 8, 6);
  }
}

function adi(ctx, cx, cy, r, att) {
  // The attitude indicator: sky over ground, turned by the roll, moved by the pitch.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-att.roll);
  const off = (att.pitch / (Math.PI / 2)) * r * 1.6;
  ctx.fillStyle = "#2a7ac8";
  ctx.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
  ctx.fillStyle = "#8a5a2a";
  ctx.fillRect(-r * 2, off, r * 4, r * 3);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 2, off);
  ctx.lineTo(r * 2, off);
  for (const k of [-2, -1, 1, 2]) {
    const y = off - k * r * 0.32;
    ctx.moveTo(-r * 0.25, y);
    ctx.lineTo(r * 0.25, y);
  }
  ctx.stroke();
  ctx.restore();
  // The fixed aircraft symbol.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.6, cy);
  ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx - r * 0.1, cy + r * 0.12);
  ctx.moveTo(cx + r * 0.6, cy);
  ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.1, cy + r * 0.12);
  ctx.stroke();
}

function dial(ctx, cx, cy, r, frac, label, night) {
  ctx.fillStyle = "#0c0c0c";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = night ? "#6a6a60" : "#9a9a90";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = "#d8d8c8";
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * r * 0.78, cy - Math.cos(a) * r * 0.78);
    ctx.lineTo(cx + Math.sin(a) * r * 0.92, cy - Math.cos(a) * r * 0.92);
    ctx.stroke();
  }
  const a = frac * Math.PI * 2 * 0.85 - Math.PI * 0.85;
  ctx.strokeStyle = "#f0f0e0";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.sin(a) * r * 0.75, cy - Math.cos(a) * r * 0.75);
  ctx.stroke();
  ctx.fillStyle = "#c8c8b8";
  ctx.font = `${Math.round(r * 0.32)}px monospace`;
  ctx.textAlign = "center";
  ctx.fillText(label, cx, cy + r * 0.55);
}

function drawPanel(v, c) {
  const { ctx, canvas } = c.panel;
  const W = canvas.width;
  const H = canvas.height;
  const night = (v.manager?.night ?? 0) > 0.5;
  const lt = v.model?.light;
  const b = Math.max(0.35, Math.min(1, ((lt?.sky ?? 15) / 15) * (1 - (v.manager?.night ?? 0) * 0.6) + (lt?.block ?? 0) / 20));
  const base = new THREE.Color(c.cfg.panelColor).multiplyScalar(b * 1.25);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, W, H);
  // Screws in the corners, a faint edge.
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  for (const [x, y] of [[6, 6], [W - 6, 6], [6, H - 6], [W - 6, H - 6]]) ctx.fillRect(x - 2, y - 2, 4, 4);
  const att = attitude(v);
  const sp = speedOf(v);
  const kmh = Math.round(sp * 3.6);
  const alt = Math.round(altOf(v));
  const thr = Math.max(0, Math.min(1, v.throttle ?? v.rpm ?? 0));
  const hp = v.maxHealth ? v.health / v.maxHealth : 1;
  ctx.textAlign = "left";
  if (c.cfg.style === "prop") {
    // The P-51: round dials in a black panel.
    const r = Math.min(H * 0.22, W * 0.075);
    const row = [[0.16, 0.34, kmh / 800, "KM/H"], [0.38, 0.34, null, ""], [0.62, 0.34, (alt % 1000) / 1000, "ALT"], [0.84, 0.34, thr, "RPM"], [0.16, 0.75, ((att.heading + 180) % 360) / 360, "HDG"], [0.38, 0.75, Math.min(1, Math.max(0, 0.5 + (v.vel?.y ?? 0) / 60)), "CLIMB"], [0.62, 0.75, thr * 0.9, "MAN"], [0.84, 0.75, hp, "OIL"]];
    for (const [fx, fy, frac, label] of row) {
      if (frac === null) {
        ctx.fillStyle = "#0c0c0c";
        ctx.beginPath();
        ctx.arc(fx * W, fy * H, r * 1.05, 0, Math.PI * 2);
        ctx.fill();
        adi(ctx, fx * W, fy * H, r * 0.95, att);
      } else dial(ctx, fx * W, fy * H, r, frac, label, night);
    }
    return;
  }
  // Glass cockpits: two or three screens (more on a heavy's wide panel).
  const heavy = c.cfg.style === "heavy";
  const n = heavy ? 5 : 3;
  const gap = W * 0.03;
  const sw = (W - gap * (n + 1)) / n;
  const sh = Math.min(H * 0.72, sw * 0.95);
  const sy = (H - sh) / 2 + 3;
  for (let i = 0; i < n; i++) {
    const sx = gap + i * (sw + gap);
    screen(i, ctx, sx, sy, sw, sh, night);
    const kind = heavy ? ["eng", "adi", "map", "adi", "sys"][i] : ["map", "adi", "eng"][i];
    const mx = sx + sw / 2;
    const my = sy + sh / 2;
    ctx.font = `${Math.round(sh * 0.11)}px monospace`;
    if (kind === "adi") {
      adi(ctx, mx, my - sh * 0.05, Math.min(sw, sh) * 0.36, att);
      ctx.fillStyle = GREEN;
      ctx.textAlign = "center";
      ctx.fillText(`${Math.round(att.heading).toString().padStart(3, "0")}°`, mx, sy + sh - 6);
    } else if (kind === "map") {
      // A tactical display: range rings, the heading up, the target if any.
      const r = Math.min(sw, sh) * 0.42;
      ctx.strokeStyle = "rgba(127,255,154,0.5)";
      ctx.lineWidth = 1.5;
      for (const k of [0.5, 1]) {
        ctx.beginPath();
        ctx.arc(mx, my + r * 0.4, r * k, Math.PI, 0);
        ctx.stroke();
      }
      ctx.fillStyle = CYAN;
      ctx.beginPath();
      ctx.moveTo(mx, my + r * 0.4 - 6);
      ctx.lineTo(mx - 5, my + r * 0.4 + 6);
      ctx.lineTo(mx + 5, my + r * 0.4 + 6);
      ctx.fill();
      const t = v.lock?.target || v.lock?.follow?.target || null;
      const tp = t?.pos || t?.ref?.pos;
      if (tp) {
        const d = _w.copy(tp).sub(v.pos);
        const fwd = _v.set(0, 0, -1).applyQuaternion(v.q);
        const hd = Math.atan2(fwd.x, -fwd.z);
        const bd = Math.atan2(d.x, -d.z) - hd;
        const dist = Math.hypot(d.x, d.z);
        const rr = Math.min(1, dist / 1500) * r;
        ctx.fillStyle = v.lock?.locked ? RED : AMBER;
        ctx.fillRect(mx + Math.sin(bd) * rr - 4, my + r * 0.4 - Math.cos(bd) * rr - 4, 8, 8);
      }
      // A sweep line.
      const sa = ((performance.now() / 1000) % 2) * Math.PI;
      ctx.strokeStyle = "rgba(127,255,154,0.8)";
      ctx.beginPath();
      ctx.moveTo(mx, my + r * 0.4);
      ctx.lineTo(mx - Math.cos(sa) * r, my + r * 0.4 - Math.sin(sa) * r);
      ctx.stroke();
      ctx.fillStyle = GREEN;
      ctx.textAlign = "left";
      ctx.fillText("TAC", sx + 6, sy + sh * 0.14);
    } else {
      // Engine and systems: the throttle, the speed, the height, the hull.
      ctx.textAlign = "left";
      ctx.fillStyle = GREEN;
      const line = (i, t, col = GREEN) => {
        ctx.fillStyle = col;
        ctx.fillText(t, sx + 8, sy + sh * (0.18 + i * 0.16));
      };
      line(0, `THR ${Math.round(thr * 100)}%${v.afterburner ? " AB" : ""}`, v.afterburner ? AMBER : GREEN);
      line(1, `SPD ${kmh}`);
      line(2, `ALT ${alt}`);
      line(3, `HULL ${Math.round(hp * 100)}%`, hp < 0.3 ? RED : hp < 0.6 ? AMBER : GREEN);
      if (kind === "sys") line(4, `G ${(1 + Math.abs(att.roll) * 0.4).toFixed(1)}`);
      // The throttle bar.
      ctx.fillStyle = "rgba(127,255,154,0.25)";
      ctx.fillRect(sx + sw - 18, sy + 8, 10, sh - 16);
      ctx.fillStyle = v.afterburner ? AMBER : GREEN;
      const fh = (sh - 16) * thr;
      ctx.fillRect(sx + sw - 18, sy + sh - 8 - fh, 10, fh);
    }
  }
  // Warning lights along the bottom.
  const warn = [[hp < 0.3, RED], [!!v.warn || (v.incoming ?? 0) > 0, AMBER], [!!v.stalled, RED], [!!v.afterburner, AMBER]];
  warn.forEach(([on, col], i) => {
    ctx.fillStyle = on ? col : "rgba(60,60,60,0.9)";
    ctx.fillRect(W * 0.5 - 50 + i * 26, H - 12, 18, 7);
  });
}

// ---------- The head-up display ----------

// A world direction onto the HUD glass (canvas pixels), or null.
function project(v, c, dirWorld, out) {
  const h = c.hud;
  const d = _w.copy(dirWorld).applyQuaternion(_q.copy(v.q).invert());
  if (d.z > -0.05) return null;
  const t = h.hz / -d.z;
  const px = d.x * t - h.ox;
  const py = d.y * t + 0; // (the glass is at the eye's height range: y0..y1)
  const W = h.canvas.width;
  const H = h.canvas.height;
  out.x = ((px + h.hw) / (2 * h.hw)) * W;
  out.y = ((h.y1 - py) / (h.y1 - h.y0)) * H;
  return out;
}

const _d = new THREE.Vector3();
const _p = { x: 0, y: 0 };
const _p2 = { x: 0, y: 0 };

function drawHud(v, c) {
  const h = c.hud;
  const { ctx, canvas } = h;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = GREEN;
  ctx.fillStyle = GREEN;
  ctx.lineWidth = 2;
  ctx.shadowColor = "rgba(90,255,130,0.8)";
  ctx.shadowBlur = 4;
  const bore = project(v, c, _d.set(0, 0, -1).applyQuaternion(v.q), { x: 0, y: 0 });
  if (h.reflector) {
    // The P-51's K-14 style sight: a ring of diamonds and a centre dot.
    if (bore) {
      ctx.beginPath();
      ctx.arc(bore.x, bore.y, W * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.fillRect(bore.x + Math.cos(a) * W * 0.3 - 3, bore.y + Math.sin(a) * W * 0.3 - 3, 6, 6);
      }
      ctx.beginPath();
      ctx.arc(bore.x, bore.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    return;
  }
  // The horizon and the pitch ladder (every 10 degrees), lying on the world.
  const fwd = _v.set(0, 0, -1).applyQuaternion(v.q);
  const hdg = Math.atan2(fwd.x, -fwd.z);
  ctx.font = `${Math.round(W * 0.05)}px monospace`;
  ctx.textAlign = "center";
  for (let deg = -60; deg <= 60; deg += 10) {
    const a = (deg * Math.PI) / 180;
    const span = deg === 0 ? 0.22 : 0.07;
    const ends = [];
    for (const s of [-1, -0.35, 0.35, 1]) {
      const az = hdg + s * span;
      _d.set(Math.sin(az) * Math.cos(a), Math.sin(a), -Math.cos(az) * Math.cos(a));
      const p = project(v, c, _d, { x: 0, y: 0 });
      if (!p) break;
      ends.push(p);
    }
    if (ends.length < 4) continue;
    if (Math.min(...ends.map((p) => p.y)) > H + 20 || Math.max(...ends.map((p) => p.y)) < -20) continue;
    ctx.setLineDash(deg < 0 ? [6, 5] : []);
    ctx.beginPath();
    ctx.moveTo(ends[0].x, ends[0].y);
    ctx.lineTo(ends[1].x, ends[1].y);
    ctx.moveTo(ends[2].x, ends[2].y);
    ctx.lineTo(ends[3].x, ends[3].y);
    ctx.stroke();
    if (deg !== 0) ctx.fillText(String(Math.abs(deg)), ends[3].x + 14, ends[3].y + 4);
  }
  ctx.setLineDash([]);
  // The gun cross on the nose's line (where the guns fire).
  if (bore) {
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(bore.x - 12, bore.y);
    ctx.lineTo(bore.x - 4, bore.y);
    ctx.moveTo(bore.x + 4, bore.y);
    ctx.lineTo(bore.x + 12, bore.y);
    ctx.moveTo(bore.x, bore.y - 12);
    ctx.lineTo(bore.x, bore.y - 4);
    ctx.moveTo(bore.x, bore.y + 4);
    ctx.lineTo(bore.x, bore.y + 12);
    ctx.stroke();
    // The gun's range ring (the pipper).
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(bore.x, bore.y, 22, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The flight path marker: where the aircraft is going.
  const vel = v.vel;
  if (vel && vel.lengthSq() > 4) {
    const p = project(v, c, _d.copy(vel).normalize(), _p);
    if (p && p.x > 0 && p.x < W && p.y > 0 && p.y < H) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.moveTo(p.x - 18, p.y);
      ctx.lineTo(p.x - 7, p.y);
      ctx.moveTo(p.x + 7, p.y);
      ctx.lineTo(p.x + 18, p.y);
      ctx.moveTo(p.x, p.y - 7);
      ctx.lineTo(p.x, p.y - 14);
      ctx.stroke();
    }
  }
  // The heading at the top, the speed (left) and the height (right) in boxes.
  ctx.shadowBlur = 2;
  const deg = ((hdg * 180) / Math.PI + 360) % 360;
  ctx.font = `bold ${Math.round(W * 0.06)}px monospace`;
  ctx.textAlign = "center";
  ctx.fillText(Math.round(deg).toString().padStart(3, "0"), W / 2, Math.round(W * 0.07));
  ctx.strokeRect(W / 2 - W * 0.08, 4, W * 0.16, W * 0.085);
  const kmh = Math.round(speedOf(v) * 3.6);
  const alt = Math.round(altOf(v));
  ctx.textAlign = "left";
  ctx.strokeRect(6, H * 0.45, W * 0.2, W * 0.08);
  ctx.fillText(String(kmh), 10, H * 0.45 + W * 0.065);
  ctx.textAlign = "right";
  ctx.strokeRect(W - 6 - W * 0.2, H * 0.45, W * 0.2, W * 0.08);
  ctx.fillText(String(alt), W - 10, H * 0.45 + W * 0.065);
  // The weapon and the lock, at the bottom.
  ctx.font = `${Math.round(W * 0.05)}px monospace`;
  ctx.textAlign = "center";
  const lock = v.lock;
  const wname = String(v.weapon || "").toUpperCase();
  ctx.fillText(lock?.locked ? `${wname}  LOCK` : wname, W / 2, H - 8);
  ctx.shadowBlur = 0;
}
