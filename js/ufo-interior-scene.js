// (Round 23) The look of the inside of the swallowing UFO (js/ufo-interior.js),
// drawn over the blocks of its pocket dimension (js/ufo-interior-level.js):
// the operating tables and their lamp, the specimen jars (a cow, a confused
// villager...) in glowing liquid, bubbling tubes, glowing glyph panels and
// signs, sliding doors, the weapon locker, the floating platforms' anti-grav
// emitters, the gravity lifts, the engine core (its hum is the level's), the
// captain's chair and the controls, an escape pod, and the Earth hanging
// below the windows.
//
// Efficient: the static parts of each room are merged into two meshes (one
// lit like the creatures, one glowing), the bubbles are one instanced mesh,
// the jars' glass and liquid one mesh each; the rest is a handful of moving
// parts. Everything is made when the level starts and freed when it ends.
import * as THREE from "three";
import { createEntityMaterial, bindEntityLight } from "./shaders.js";
import { createMobModel } from "./mob-models.js";
import { createPlanet, pumpPlanetTextures } from "./space-sky.js";
import { LAYER_FX } from "./layers.js";
import { FY, DECK, LAB, CORRIDOR, ARMORY, HALL, BRIDGE, SPOTS, PLATFORMS, LIFTS, JARS, JAR_R, JAR_RADIUS, labDome, hallArch, ALL_CRATES } from "./ufo-interior-level.js";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const C = (r, g, b) => new THREE.Color(r, g, b);
const HULL = C(0.78, 0.8, 0.86);
const DARK = C(0.16, 0.17, 0.22);
const METAL = C(0.55, 0.58, 0.64);
const CHROME = C(0.86, 0.9, 0.95);
const PURPLE = C(0.42, 0.2, 0.55);
const CYAN_GLOW = C(0.4, 3.2, 3.6);
const GREEN_GLOW = C(0.6, 3.6, 1.0);
const PINK_GLOW = C(3.4, 0.6, 3.0);
const AMBER_GLOW = C(3.6, 2.0, 0.4);
const WHITE_GLOW = C(3.2, 3.4, 3.6);
const RED_GLOW = C(4, 0.4, 0.3);

// Merges many small geometries (each placed and coloured) into one.
class Merge {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.col = [];
  }
  add(geo, matrix, color) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      if (n) this.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      else this.nrm.push(0, 1, 0);
      this.col.push(color.r, color.g, color.b);
    }
    g.dispose();
    if (geo !== g && geo.userData?.temp) geo.dispose();
  }
  box(x, y, z, w, h, d, color, ry = 0, rx = 0, rz = 0) {
    const g = BOX;
    this.add(g, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(w, h, d)), color);
  }
  cyl(x, y, z, rTop, rBot, h, color, seg = 16, open = false, rx = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    this.add(g, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, 0, rz)), _s.set(1, 1, 1)), color);
    g.dispose();
  }
  torus(x, y, z, r, tube, color, rx = Math.PI / 2, ry = 0, seg = 32) {
    const g = new THREE.TorusGeometry(r, tube, 6, seg);
    this.add(g, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, 0)), _s.set(1, 1, 1)), color);
    g.dispose();
  }
  sphere(x, y, z, r, color, seg = 12) {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1));
    this.add(g, _m.compose(_p.set(x, y, z), _q.identity(), _s.set(1, 1, 1)), color);
    g.dispose();
  }
  plane(x, y, z, w, h, color, ry = 0, rx = 0) {
    this.add(PLANE, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, 0)), _s.set(w, h, 1)), color);
  }
  build() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const PLANE = new THREE.PlaneGeometry(1, 1);

// A canvas texture of glowing text (signs) or alien glyphs (panels).
function textTexture(lines, { w = 512, h = 128, color = "#7ff", bg = "rgba(0,30,40,0.55)", font = "bold 44px sans-serif" } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = color;
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = color;
  g.shadowBlur = 12;
  const list = Array.isArray(lines) ? lines : [lines];
  list.forEach((t, i) => g.fillText(t, w / 2, (h * (i + 0.5)) / list.length));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function glyphTexture(seed, color = [120, 255, 230]) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(2,20,24,0.85)";
  g.fillRect(0, 0, 128, 256);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 10; col++) {
      if (rnd() < 0.35) continue;
      const a = 0.4 + rnd() * 0.6;
      g.fillStyle = `rgba(${color[0]},${color[1]},${color[2]},${a})`;
      const x = 6 + col * 12;
      const y = 4 + row * 8;
      const k = Math.floor(rnd() * 4);
      if (k === 0) g.fillRect(x, y, 8, 2);
      else if (k === 1) g.fillRect(x + 3, y, 2, 6);
      else if (k === 2) (g.fillRect(x, y, 8, 2), g.fillRect(x, y + 4, 8, 2));
      else g.fillRect(x, y, 3, 3);
    }
  }
  // a little bar chart and a wave
  g.strokeStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x < 128; x += 4) g.lineTo(x, 200 + Math.sin(x * 0.12 + seed) * 12);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// A beam of rising light (the gravity lifts, the engine's core).
const beamVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const beamFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uBands;
uniform float uSpeed;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
  float bands = pow(0.5 + 0.5 * sin(vUv.y * uBands - uTime * uSpeed), 5.0);
  float streak = 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 2.0 + sin(vUv.y * 9.0));
  float a = (0.12 + 0.5 * edge * streak + 0.45 * bands) * uAlpha;
  gl_FragColor = vec4(uColor * (1.0 + bands * 1.5 + edge), a);
  #include <colorspace_fragment>
}`;
function beamMaterial(color, bands, speed, alpha = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color.clone() }, uBands: { value: bands }, uSpeed: { value: speed }, uAlpha: { value: alpha } },
    vertexShader: beamVertex,
    fragmentShader: beamFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export class UfoInteriorScene {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.root = new THREE.Group();
    this.root.name = "ufo-interior";
    this.time = 0;
    this.light = { sky: 4, block: 14, flash: null, glow: 0 };
    this.disposables = [];
    this.doors = {}; // name -> { open (0-1), want, halves }
    this.jars = [];
    this.tubes = []; // bubble columns: { x, z, y0, y1, r }
    this.anim = []; // fns (dt, t)
    this.litMat = createEntityMaterial("color");
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.glassMat = new THREE.MeshBasicMaterial({ color: C(0.55, 0.85, 0.9), transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    this.liquidMat = new THREE.MeshBasicMaterial({ color: C(0.25, 1.6, 1.2), transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    this.disposables.push(this.litMat, this.glowMat, this.glassMat, this.liquidMat);
    this._build();
    this.scene.add(this.root);
  }

  _mesh(geo, mat, lit = false) {
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, mat);
    this.root.add(mesh);
    this.disposables.push(geo);
    if (lit) bindEntityLight(mesh, () => this.light);
    return mesh;
  }

  _sign(text, x, y, z, w, h, ry = 0, opts = {}) {
    const tex = textTexture(text, opts);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: C(1.6, 1.6, 1.6) });
    const mesh = new THREE.Mesh(PLANE, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.scale.set(w, h, 1);
    mesh.renderOrder = 3;
    this.root.add(mesh);
    this.disposables.push(tex, mat);
    return mesh;
  }

  _build() {
    const lit = new Merge();
    const glow = new Merge();
    const glass = new Merge();
    const liquid = new Merge();
    const panels = []; // [x, y, z, w, h, ry, seed]
    // ---- The lab ----
    // The operating tables (over their blocks): a sleek slab on a pedestal, glowing rims, open restraints.
    for (const t of [SPOTS.table, SPOTS.table2]) {
      lit.box(t.x, FY + 0.5, t.z, 3.1, 1.02, 2.1, CHROME);
      lit.box(t.x, FY + 0.15, t.z, 2.2, 0.3, 1.4, DARK);
      glow.box(t.x, FY + 0.98, t.z + 1.06, 3.1, 0.06, 0.04, CYAN_GLOW);
      glow.box(t.x, FY + 0.98, t.z - 1.06, 3.1, 0.06, 0.04, CYAN_GLOW);
      for (const dx of [-1, 0.9]) {
        lit.box(t.x + dx, FY + 1.06, t.z - 0.9, 0.22, 0.12, 0.3, METAL);
        lit.box(t.x + dx, FY + 1.06, t.z + 0.9, 0.22, 0.12, 0.3, METAL);
      }
      // a pillow-ish head rest
      lit.box(t.x - 1.2, FY + 1.1, t.z, 0.5, 0.18, 1.2, C(0.6, 0.75, 0.8));
    }
    // The surgical lamp over the table: a ring of lights hanging from the dome.
    const lampY = labDome(0) - 3;
    lit.cyl(SPOTS.table.x, lampY + 1.6, SPOTS.table.z, 0.08, 0.08, 3.2, METAL, 6);
    lit.cyl(SPOTS.table.x, lampY, SPOTS.table.z, 1.6, 2.0, 0.35, METAL, 24);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      glow.sphere(SPOTS.table.x + Math.cos(a) * 1.4, lampY - 0.2, SPOTS.table.z + Math.sin(a) * 1.4, 0.22, WHITE_GLOW, 8);
    }
    // a probe arm (unused! mint condition!)
    lit.box(SPOTS.table.x + 2.4, FY + 2.2, SPOTS.table.z - 3.2, 0.15, 2.6, 0.15, METAL, 0, 0.3);
    glow.sphere(SPOTS.table.x + 2.4, FY + 1.0, SPOTS.table.z - 2.8, 0.12, PINK_GLOW, 8);
    // The specimen jars round the wall.
    for (const [ang, kind] of JARS) {
      const x = LAB.x + Math.cos(ang) * JAR_R;
      const z = LAB.z + Math.sin(ang) * JAR_R;
      lit.cyl(x, FY + 0.25, z, JAR_RADIUS + 0.2, JAR_RADIUS + 0.35, 0.5, DARK, 20);
      lit.cyl(x, FY + 4.0, z, JAR_RADIUS + 0.15, JAR_RADIUS + 0.2, 0.4, METAL, 20);
      glow.torus(x, FY + 0.52, z, JAR_RADIUS + 0.05, 0.05, CYAN_GLOW);
      glow.torus(x, FY + 3.78, z, JAR_RADIUS + 0.05, 0.05, CYAN_GLOW);
      lit.cyl(x, FY + 5.5, z, 0.12, 0.12, 2.8, METAL, 6); // a pipe up into the dome
      glass.add(new THREE.CylinderGeometry(JAR_RADIUS, JAR_RADIUS, 3.3, 24, 1, true), _m.makeTranslation(x, FY + 2.15, z), C(1, 1, 1));
      liquid.add(new THREE.CylinderGeometry(JAR_RADIUS - 0.05, JAR_RADIUS - 0.05, 3.0, 24, 1, false), _m.makeTranslation(x, FY + 2.05, z), C(1, 1, 1));
      const model = createMobModel(kind, kind === "villager" ? 1 : 0);
      const k = kind === "cow" ? 0.78 : kind === "chicken" ? 1.3 : kind === "villager" ? 0.95 : 0.9;
      model.root.scale.setScalar(k);
      model.root.position.set(x, FY + 0.75, z);
      model.root.rotation.y = Math.atan2(-Math.cos(ang), -Math.sin(ang)) + (Math.random() - 0.5) * 0.6;
      this.root.add(model.root);
      bindEntityLight(model.root, () => this.jarLight);
      const jar = { x, z, model, kind, base: model.root.rotation.y, phase: Math.random() * 6 };
      this.jars.push(jar);
      this.tubes.push({ x, z, y0: FY + 0.7, y1: FY + 3.4, r: JAR_RADIUS * 0.8, n: 10 });
      if (kind === "villager") jar.what = this._sign("?", x, FY + 4.7, z, 0.6, 0.8, Math.atan2(-x, -z) + Math.PI, { w: 64, h: 96, font: "bold 80px sans-serif", color: "#ff6", bg: "rgba(0,0,0,0)" });
      this.disposables.push({ dispose: () => model.root.traverse((o) => o.geometry?.dispose?.()) });
    }
    this.jarLight = { sky: 0, block: 15, flash: new THREE.Color(0, 0.12, 0.09), glow: 0.3 };
    // Bubbling tubes on the lab's wall (between the jars) and along the corridor.
    for (const a of [0.3, -0.3, 0.45, -0.45]) {
      const x = LAB.x + Math.cos(a) * 12.4;
      const z = LAB.z + Math.sin(a) * 12.4;
      this._tube(lit, glass, liquid, x, z, FY, FY + 6, 0.35);
    }
    for (let x = 18; x < 44; x += 8) {
      this._tube(lit, glass, liquid, x + 0.5, -3.3, FY, FY + 4.6, 0.3);
      this._tube(lit, glass, liquid, x + 0.5, 3.3, FY, FY + 4.6, 0.3);
    }
    // Consoles round the lab: glyph screens on stands.
    for (const a of [Math.PI * 0.12 + 0.4, -Math.PI * 0.12 - 0.4, Math.PI * 1.85, Math.PI * 0.15 + Math.PI * 0.3]) {
      const x = LAB.x + Math.cos(a) * 11.6;
      const z = LAB.z + Math.sin(a) * 11.6;
      const ry = Math.atan2(-Math.cos(a), -Math.sin(a));
      lit.box(x, FY + 0.5, z, 1.6, 1.0, 0.8, METAL, ry);
      panels.push([x - Math.cos(a) * 0.1, FY + 1.9, z - Math.sin(a) * 0.1, 1.5, 1.4, ry + Math.PI, a * 7]);
    }
    // ---- The corridor: glowing rails along the walls, panels between the windows ----
    for (const s of [-1, 1]) {
      glow.box((CORRIDOR.x0 + CORRIDOR.x1) / 2, FY + 0.6, s * 3.92, CORRIDOR.x1 - CORRIDOR.x0, 0.07, 0.05, CYAN_GLOW);
      for (let x = 20; x < 44; x += 8) panels.push([x + 0.5, FY + 2.2, s * 3.95, 1.6, 1.8, s > 0 ? Math.PI : 0, x * 3 + s]);
    }
    this._sign("LAB  ←     ARMORY  →", 30, FY + 4.6, 3.9, 4.2, 0.6, Math.PI, { font: "bold 40px monospace" });
    // ---- The armory: weapon racks (empty, sadly), the locker ----
    for (let x = 48; x < 66; x += 4) {
      if (x >= 54 && x <= 58) continue;
      lit.box(x + 0.5, FY + 1.5, -9.4, 1.6, 3, 0.4, DARK);
      glow.box(x + 0.5, FY + 2.8, -9.18, 1.4, 0.05, 0.05, GREEN_GLOW);
      lit.box(x + 0.5, FY + 1.5, 9.4, 1.6, 3, 0.4, DARK);
      glow.box(x + 0.5, FY + 2.8, 9.18, 1.4, 0.05, 0.05, AMBER_GLOW);
    }
    // the crates' trims
    for (const [kx, kz] of ALL_CRATES) { // (Round 24: the corridor's and the bridge's too)
      glow.box(kx + 1, FY + 2.03, kz + 1, 2.02, 0.06, 2.02, CYAN_GLOW);
      lit.plane(kx + 1, FY + 1, kz + 2.01, 1.6, 1.6, PURPLE);
    }
    this._buildLocker(lit, glow);
    this._sign("ZAP-O-MATIC 3000", SPOTS.locker.x, FY + 3.8, -9.0, 3.2, 0.6, 0, { font: "bold 52px sans-serif", color: "#9f6" });
    // ---- The gravity hall ----
    for (const p of PLATFORMS) {
      const cx = (p.x0 + p.x1) / 2;
      const cz = (p.z0 + p.z1) / 2;
      const w = p.x1 - p.x0;
      const d = p.z1 - p.z0;
      // the anti-grav emitter under it (not the ledges on the walls)
      if (!p.ledge) {
        lit.box(cx, p.y - 2.4, cz, w * 0.6, 0.5, d * 0.6, DARK);
        glow.torus(cx, p.y - 2.7, cz, Math.min(w, d) * 0.28, 0.12, p.high ? PINK_GLOW : CYAN_GLOW);
        glow.box(cx, p.y - 2.68, cz, Math.min(w, d) * 0.3, 0.04, Math.min(w, d) * 0.3, p.high ? PINK_GLOW : CYAN_GLOW);
      }
      glow.box(cx, p.y + 0.52, p.z0 + 0.02, w, 0.04, 0.06, CYAN_GLOW);
      glow.box(cx, p.y + 0.52, p.z1 - 0.02, w, 0.04, 0.06, CYAN_GLOW);
    }
    // the platforms' glow cones (one merged mesh, faint)
    const cones = new Merge();
    for (const p of PLATFORMS) {
      if (p.ledge) continue;
      const r = Math.min(p.x1 - p.x0, p.z1 - p.z0) * 0.3;
      const h = Math.min(14, p.y - DECK - 3);
      if (h < 2) continue;
      cones.add(new THREE.CylinderGeometry(r, r * 2.2, h, 24, 1, true), _m.makeTranslation((p.x0 + p.x1) / 2, p.y - 2.8 - h / 2, (p.z0 + p.z1) / 2), p.high ? C(0.8, 0.15, 0.7) : C(0.1, 0.6, 0.7));
    }
    const coneMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.disposables.push(coneMat);
    const coneMesh = this._mesh(cones.build(), coneMat);
    if (coneMesh) coneMesh.layers.set(LAYER_FX);
    // the gravity lifts
    const liftMat = beamMaterial(C(0.35, 1.4, 3.2), 3.2, 9, 0.9);
    this.disposables.push(liftMat);
    this.beamMats = [liftMat];
    for (const l of LIFTS) {
      const h = l.y1 - l.y0 + 1;
      const geo = new THREE.CylinderGeometry(l.r, l.r, h, 24, 1, true);
      const mesh = this._mesh(geo, liftMat);
      mesh.position.set(l.x, l.y0 + h / 2 - 0.5, l.z);
      mesh.layers.set(LAYER_FX);
      glow.torus(l.x, l.y0 + 0.08, l.z, l.r + 0.1, 0.1, CYAN_GLOW);
      this._sign(l.id === "up" ? "GRAVITY LIFT ↑" : "LIFT ↑  (BACK UP)", l.x, l.y0 + 3.6, l.z + (l.id === "up" ? -2.2 : -1.8), 2.4, 0.5, 0, { font: "bold 42px sans-serif", color: "#8ef" });
    }
    // the engine core: a column of light in a cage of rings, from the deck into the roof
    const E = SPOTS.engine;
    const coreH = E.y1 - E.y0;
    this.coreMat = beamMaterial(C(0.6, 2.6, 3.4), 0.9, 4, 1);
    this.beamMats.push(this.coreMat);
    this.disposables.push(this.coreMat);
    const core = this._mesh(new THREE.CylinderGeometry(E.r * 0.55, E.r * 0.55, coreH, 32, 1, true), this.coreMat);
    core.position.set(E.x, E.y0 + coreH / 2, E.z);
    core.layers.set(LAYER_FX);
    const inner = this._mesh(new THREE.CylinderGeometry(E.r * 0.3, E.r * 0.3, coreH, 16, 1, false), new THREE.MeshBasicMaterial({ color: C(1.6, 3.6, 4) }));
    inner.position.copy(core.position);
    this.disposables.push(inner.material);
    lit.cyl(E.x, E.y0 + 2, E.z, E.r + 1, E.r + 2, 4, DARK, 32);
    lit.cyl(E.x, E.y1 - 2, E.z, E.r + 2, E.r + 1, 4, DARK, 32);
    this.rings = [];
    const ringMat = new THREE.MeshBasicMaterial({ color: C(0.6, 2.2, 3.2) });
    this.disposables.push(ringMat);
    for (let i = 0; i < 6; i++) {
      const g = new THREE.TorusGeometry(E.r, 0.25, 8, 48);
      const ring = this._mesh(g, ringMat);
      ring.position.set(E.x, DECK + 8 + i * 9, E.z);
      ring.userData.k = i;
      this.rings.push(ring);
    }
    // ribs of light along the hall's roof
    for (let x = HALL.x0 + 10; x < HALL.x1; x += 20) {
      for (const s of [-1, 1]) glow.box(x, hallArch(30) - 0.6, s * 30, 0.15, 0.15, 6, CYAN_GLOW);
    }
    this._sign("WELCOME TO THE GRAVITY HALL", 70, FY + 6, -3.9, 6, 0.8, 0, { font: "bold 34px sans-serif" });
    this._sign("BRIDGE →", 160, FY + 5, -3.9, 3, 0.7, 0, { font: "bold 52px sans-serif", color: "#fc6" });
    this._sign(["INTERIOR VOLUME: 2.4 km³", "EXTERIOR: 9 m WIDE"], -8, FY + 5, -9.2, 4.4, 1.3, Math.atan2(8, 9.2), { h: 192, font: "bold 38px monospace" });
    // a sign for the deck
    this._sign("ENGINE DECK · MIND THE CORE", 100, DECK + 4, -10, 5, 0.7, 0, { font: "bold 32px sans-serif", color: "#fa6" });
    // ---- The bridge ----
    this._buildBridge(lit, glow, panels);
    // ---- Doors ----
    this._door("lab", SPOTS.labDoor, lit, glow);
    this._door("hall", SPOTS.hallDoor, lit, glow);
    this._door("bridge", SPOTS.bridgeDoor, lit, glow);
    // ---- Panels: glyph screens (one texture, scrolling) ----
    this.glyphTex = glyphTexture(7);
    this.glyphTex.repeat.set(1, 0.5);
    const panelMat = new THREE.MeshBasicMaterial({ map: this.glyphTex, color: C(1.4, 1.6, 1.6), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    this.disposables.push(this.glyphTex, panelMat);
    const pg = new THREE.BufferGeometry();
    const pos = [];
    const uv = [];
    for (const [x, y, z, w, h, ry, seed] of panels) {
      const cs = Math.cos(ry);
      const sn = Math.sin(ry);
      const ux = (w / 2) * cs;
      const uz = (-w / 2) * sn;
      const v0 = (seed * 0.137) % 1;
      const quad = [
        [x - ux, y - h / 2, z - uz, 0, v0],
        [x + ux, y - h / 2, z + uz, 1, v0],
        [x + ux, y + h / 2, z + uz, 1, v0 + 1],
        [x - ux, y + h / 2, z - uz, 0, v0 + 1],
      ];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(quad[i][0], quad[i][1], quad[i][2]);
        uv.push(quad[i][3], quad[i][4]);
      }
      glow.box(x, y - h / 2 - 0.05, z, w * Math.abs(cs) + 0.08 * Math.abs(sn), 0.06, w * Math.abs(sn) + 0.08 * Math.abs(cs), CYAN_GLOW);
    }
    pg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    pg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    pg.computeBoundingSphere();
    const pm = this._mesh(pg, panelMat);
    if (pm) pm.renderOrder = 2;
    // ---- Bubbles: one instanced mesh for every tube and jar ----
    let n = 0;
    for (const t of this.tubes) n += t.n;
    this.bubbleMat = new THREE.MeshBasicMaterial({ color: C(1.2, 2.6, 2.4), transparent: true, opacity: 0.7, depthWrite: false });
    this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), this.bubbleMat, n);
    this.bubbles.frustumCulled = false;
    this.disposables.push(this.bubbles.geometry, this.bubbleMat);
    this.bubbleState = [];
    for (const t of this.tubes) for (let i = 0; i < t.n; i++) this.bubbleState.push({ t, y: t.y0 + Math.random() * (t.y1 - t.y0), a: Math.random() * 6.3, r: Math.random() * t.r, v: 0.6 + Math.random() * 1.2, s: 0.04 + Math.random() * 0.08 * (t.r > 0.5 ? 2 : 1) });
    this.root.add(this.bubbles);
    // ---- The merged meshes ----
    this._mesh(lit.build(), this.litMat, true);
    this._mesh(glow.build(), this.glowMat);
    const gm = this._mesh(glass.build(), this.glassMat);
    if (gm) gm.renderOrder = 4;
    const lm = this._mesh(liquid.build(), this.liquidMat);
    if (lm) lm.renderOrder = 3;
    // ---- The Earth, hanging below the windows ----
    this.sunDir = new THREE.Vector3(-0.4, 0.55, -0.73).normalize();
    try {
      this.earth = createPlanet("earth", 64, this.sunDir, { segments: 48 });
      this.earth.group.renderOrder = -1;
      for (const o of [this.earth.globe, this.earth.clouds, this.earth.halo]) if (o) o.renderOrder = -1;
      this.root.add(this.earth.group);
      this.disposables.push(this.earth);
    } catch (err) {
      console.warn("MINECLAUDE: no Earth below the UFO", err);
      this.earth = null;
    }
    this.earthDir = new THREE.Vector3(...SPOTS.earthDir).normalize();
  }

  // A glass tube with glowing liquid and rising bubbles.
  _tube(lit, glass, liquid, x, z, y0, y1, r) {
    const h = y1 - y0;
    lit.cyl(x, y0 + 0.2, z, r + 0.12, r + 0.18, 0.4, METAL, 12);
    lit.cyl(x, y1 - 0.15, z, r + 0.12, r + 0.12, 0.3, METAL, 12);
    glass.add(new THREE.CylinderGeometry(r, r, h - 0.6, 12, 1, true), _m.makeTranslation(x, y0 + h / 2, z), C(1, 1, 1));
    liquid.add(new THREE.CylinderGeometry(r - 0.04, r - 0.04, (h - 0.6) * 0.85, 12, 1, false), _m.makeTranslation(x, y0 + 0.3 + ((h - 0.6) * 0.85) / 2, z), C(1, 1, 1));
    this.tubes.push({ x, z, y0: y0 + 0.4, y1: y0 + 0.3 + (h - 0.6) * 0.85, r: r * 0.7, n: 5 });
  }

  _buildLocker(lit, glow) {
    const L = SPOTS.locker;
    const z = L.z - 0.5; // its back against the wall's block
    lit.box(L.x, FY + 1.6, z, 3.3, 3.2, 1.2, C(0.3, 0.33, 0.4));
    glow.box(L.x, FY + 3.24, z + 0.62, 3.3, 0.08, 0.04, GREEN_GLOW);
    glow.box(L.x, FY + 0.02, z + 0.62, 3.3, 0.06, 0.04, GREEN_GLOW);
    // the doors (they slide apart: animated)
    const mat = this.litMat;
    const halves = [];
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(1.6, 3.0, 0.12);
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: C(0.42, 0.46, 0.55) }));
      mesh.position.set(L.x + s * 0.8, FY + 1.6, z + 0.66);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.6, 0.02), new THREE.MeshBasicMaterial({ color: GREEN_GLOW }));
      stripe.position.set(-s * 0.7, 0, 0.07);
      mesh.add(stripe);
      this.root.add(mesh);
      this.disposables.push(g, mesh.material, stripe.geometry, stripe.material);
      halves.push({ mesh, s, x0: mesh.position.x });
    }
    void mat;
    // the raygun inside, on its hooks: a chunky retro zapper
    const gun = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.8, 12).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: C(1.2, 0.3, 0.2) }));
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.4, 0.14), new THREE.MeshBasicMaterial({ color: C(0.25, 0.25, 0.3) }));
    grip.position.set(-0.2, -0.28, 0);
    grip.rotation.z = -0.3;
    const fins = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 16).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: C(2.5, 2.5, 2.8) }));
    fins.position.x = 0.12;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: GREEN_GLOW }));
    tip.position.x = 0.46;
    gun.add(body, grip, fins, tip);
    gun.position.set(L.x, FY + 1.8, z + 0.2);
    gun.scale.setScalar(1.4);
    this.root.add(gun);
    for (const o of [body, grip, fins, tip]) this.disposables.push(o.geometry, o.material);
    this.locker = { halves, gun, open: 0, want: 0, taken: false };
  }

  _buildBridge(lit, glow, panels) {
    const ch = SPOTS.chair;
    // the captain's chair: tall, ornate, purple
    lit.box(ch.x, FY + 1.1, ch.z, 1.4, 0.3, 1.4, PURPLE);
    lit.box(ch.x - 0.62, FY + 2.4, ch.z, 0.2, 2.8, 1.5, PURPLE);
    lit.box(ch.x, FY + 0.6, ch.z, 0.5, 0.9, 0.5, DARK);
    glow.box(ch.x - 0.5, FY + 3.85, ch.z, 0.08, 0.12, 1.5, AMBER_GLOW);
    for (const s of [-1, 1]) {
      lit.box(ch.x, FY + 1.6, ch.z + s * 0.75, 1.2, 0.18, 0.18, DARK);
      glow.sphere(ch.x + 0.55, FY + 1.75, ch.z + s * 0.75, 0.08, s > 0 ? RED_GLOW : GREEN_GLOW, 8);
    }
    this._sign("CAPTAIN", ch.x - 0.75, FY + 3.3, ch.z, 1.3, 0.35, -Math.PI / 2, { font: "bold 64px serif", color: "#fc6", w: 384 });
    // the controls: a curved desk of glowing screens over its blocks
    const co = SPOTS.console;
    lit.box(co.x, FY + 0.5, co.z, 1.1, 1.05, 5.4, DARK);
    lit.box(co.x - 0.2, FY + 1.05, co.z, 1.4, 0.12, 5.6, METAL, 0, 0, 0.2);
    for (let i = -2; i <= 2; i++) {
      glow.box(co.x - 0.25, FY + 1.13, co.z + i, 0.7, 0.03, 0.7, i === 0 ? RED_GLOW : i % 2 ? CYAN_GLOW : GREEN_GLOW, 0, 0, 0.2);
    }
    // the big red button (do not press)
    glow.cyl(co.x - 0.3, FY + 1.22, co.z, 0.2, 0.22, 0.12, RED_GLOW, 16);
    this._sign("DO NOT PRESS", co.x - 0.2, FY + 1.75, co.z + 1.2, 1.4, 0.3, -Math.PI / 2, { font: "bold 52px sans-serif", color: "#f66", w: 384 });
    // a holographic Earth over the console (animated)
    const holoMat = new THREE.MeshBasicMaterial({ color: C(0.3, 1.8, 2.4), wireframe: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.holo = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 10), holoMat);
    this.holo.position.set(co.x + 1.2, FY + 2.6, co.z);
    this.holo.layers.set(LAYER_FX);
    this.root.add(this.holo);
    this.disposables.push(this.holo.geometry, holoMat);
    glow.torus(co.x + 1.2, FY + 1.5, co.z, 0.6, 0.05, CYAN_GLOW);
    // the bridge crew's consoles: glyph screens
    for (const [x, z] of [[179, -14], [179, 14], [193, -12], [193, 12]]) {
      const ry = Math.atan2(-(x + 0.5 - BRIDGE.x - 10), -z);
      panels.push([x + 0.5, FY + 1.9, z + (z > 0 ? -0.6 : 0.6), 1.8, 1.2, z > 0 ? Math.PI : 0, x + z]);
      void ry;
    }
    // big screens flanking the window
    panels.push([196, FY + 6, -16, 5, 3.4, -Math.PI / 2 + 0.6, 11]);
    panels.push([196, FY + 6, 17, 5, 3.4, -Math.PI / 2 - 0.6, 12]);
    // the escape pod's hatch (its pod launches from it)
    const pod = SPOTS.pod;
    lit.cyl(pod.x, FY + 1.5, pod.z, 1.3, 1.3, 3, C(0.9, 0.5, 0.2), 20);
    glow.torus(pod.x, FY + 3.05, pod.z, 1.32, 0.08, AMBER_GLOW);
    this._sign("ESCAPE POD (CAPTAIN ONLY)", pod.x, FY + 4.0, pod.z + 1.4, 3.2, 0.45, 0, { font: "bold 40px sans-serif", color: "#fb6", w: 640 });
    this.podMesh = null;
  }

  // A sliding door in an opening (axis "x": across the ship): two halves and a glowing frame.
  _door(name, s, lit, glow) {
    const halves = [];
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.3, s.h, s.w / 2);
      const mesh = new THREE.Mesh(g, this.litMat);
      bindEntityLight(mesh, () => this.light);
      mesh.position.set(s.x, FY + s.h / 2, s.z + (side * s.w) / 4);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, s.h * 0.9, 0.08), new THREE.MeshBasicMaterial({ color: CYAN_GLOW }));
      stripe.position.z = (-side * s.w) / 4 + side * 0.06;
      mesh.add(stripe);
      // (a door's colour: vertex colours for the lit material)
      const cols = [];
      for (let i = 0; i < g.getAttribute("position").count; i++) cols.push(0.5, 0.55, 0.65);
      g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      this.root.add(mesh);
      this.disposables.push(g, stripe.geometry, stripe.material);
      halves.push({ mesh, side, z0: mesh.position.z });
    }
    glow.box(s.x, FY + s.h + 0.1, s.z, 0.4, 0.12, s.w + 0.4, CYAN_GLOW);
    for (const side of [-1, 1]) glow.box(s.x, FY + s.h / 2, s.z + side * (s.w / 2 + 0.1), 0.4, s.h, 0.12, CYAN_GLOW);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: RED_GLOW.clone() }));
    lamp.position.set(s.x - 0.1, FY + s.h + 0.5, s.z);
    const lamp2 = lamp.clone();
    lamp2.material = lamp.material;
    lamp2.position.x = s.x + 1.1;
    this.root.add(lamp, lamp2);
    this.disposables.push(lamp.geometry, lamp.material);
    this.doors[name] = { s, halves, open: 0, want: 0, lamp };
    void lit;
  }

  setDoor(name, open) {
    const d = this.doors[name];
    if (!d) return;
    d.want = open ? 1 : 0;
    d.lamp.material.color.copy(open ? GREEN_GLOW : RED_GLOW);
  }

  doorOpen(name) {
    return (this.doors[name]?.open ?? 1) > 0.85;
  }

  openLocker() {
    this.locker.want = 1;
  }

  takeGun() {
    this.locker.taken = true;
    this.locker.gun.visible = false;
  }

  // The captain's pod: shoots off through the window and away.
  launchPod(from) {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: C(1.0, 0.55, 0.2) }));
    shell.scale.set(1, 1, 1.5);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.2, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C(4, 2, 0.4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.position.z = -1.9;
    g.add(shell, flame);
    g.position.set(SPOTS.pod.x, FY + 1.5, SPOTS.pod.z);
    this.root.add(g);
    this.disposables.push(shell.geometry, shell.material, flame.geometry, flame.material);
    this.podMesh = { g, t: 0, from: g.position.clone() };
    void from;
  }

  update(dt, camera) {
    this.time += dt;
    const t = this.time;
    pumpPlanetTextures(2);
    for (const m of this.beamMats) m.uniforms.uTime.value = t;
    if (this.glyphTex) this.glyphTex.offset.y = (t * 0.05) % 1;
    for (const r of this.rings) {
      const k = r.userData.k;
      r.rotation.set(Math.PI / 2 + Math.sin(t * 0.7 + k) * 0.25, t * (0.4 + k * 0.1), Math.cos(t * 0.5 + k) * 0.25);
      r.position.y = DECK + 8 + k * 9 + Math.sin(t * 1.3 + k * 2) * 1.2;
    }
    if (this.holo) this.holo.rotation.y = t * 0.6;
    for (const j of this.jars) {
      j.model.root.position.y = FY + 0.75 + Math.sin(t * 0.8 + j.phase) * 0.12;
      j.model.root.rotation.y = j.base + Math.sin(t * 0.3 + j.phase) * 0.25;
      j.model.animate?.({ walkPhase: t * 0.6, walk: 0.15, headYaw: Math.sin(t * 0.7 + j.phase) * 0.6, headPitch: 0.1, time: t, vy: 0, graze: 0, hide: 0, attack: 1, aim: 0 });
      if (j.what) j.what.position.y = FY + 4.7 + Math.sin(t * 2 + j.phase) * 0.1;
    }
    // bubbles
    const b = this.bubbles;
    if (b) {
      let i = 0;
      for (const s of this.bubbleState) {
        s.y += s.v * dt;
        if (s.y > s.t.y1) {
          s.y = s.t.y0;
          s.a = Math.random() * 6.3;
          s.r = Math.random() * s.t.r;
        }
        const wob = Math.sin(t * 5 + s.a * 3) * 0.05;
        _p.set(s.t.x + Math.cos(s.a) * s.r + wob, s.y, s.t.z + Math.sin(s.a) * s.r);
        _m.compose(_p, _q.identity(), _s.setScalar(s.s));
        b.setMatrixAt(i++, _m);
      }
      b.instanceMatrix.needsUpdate = true;
    }
    // doors
    for (const d of Object.values(this.doors)) {
      d.open += Math.sign(d.want - d.open) * Math.min(Math.abs(d.want - d.open), dt * 1.6);
      for (const h of d.halves) h.mesh.position.z = h.z0 + h.side * d.open * (d.s.w / 2 - 0.1);
      d.halves.forEach((h) => (h.mesh.visible = d.open < 0.98));
    }
    // the locker
    const L = this.locker;
    if (L) {
      L.open += Math.sign(L.want - L.open) * Math.min(Math.abs(L.want - L.open), dt * 1.2);
      for (const h of L.halves) h.mesh.position.x = h.x0 + h.s * L.open * 1.5;
      L.gun.rotation.y = Math.sin(t * 1.5) * 0.3;
      L.gun.position.y = FY + 1.8 + Math.sin(t * 2) * 0.05;
    }
    // the pod
    const P = this.podMesh;
    if (P) {
      P.t += dt;
      const k = P.t;
      P.g.position.set(P.from.x + k * k * 6, P.from.y + k * 2 + k * k * 1.5, P.from.z - k * k * 12);
      P.g.rotation.y = Math.atan2(6, -12) + Math.PI;
      if (k > 8) {
        this.root.remove(P.g);
        this.podMesh = null;
      }
    }
    // the Earth: far off below, from wherever the eye is
    if (this.earth && camera) {
      const d = Math.min(800, (camera.far || 1000) * 0.8);
      this.earth.group.position.copy(camera.position).addScaledVector(this.earthDir, d);
      this.earth.group.scale.setScalar((d / 800) * 5);
      this.earth.spin(dt);
      this.earth.group.rotation.y += dt * 0.004;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    for (const d of this.disposables) {
      try {
        d.dispose?.();
      } catch {
        // (already freed)
      }
    }
    this.disposables.length = 0;
  }
}
