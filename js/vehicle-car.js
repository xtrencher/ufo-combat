// (Round 23) The Corvette C8 Z06: a drivable sports car on the shared vehicle
// framework (js/vehicles.js). The model is RPMRender's "Chevrolet Corvette
// C8 Z06" (Sketchfab Standard licence, assets/models/corvette/license.txt),
// cut down to about 53k triangles and 0.8 MB (meshopt), loaded the first
// time a car is made (a box stand-in until then, and for ever if it fails).
// Its wheels spin, the fronts steer, the calipers turn with them; the paint
// is one material ("paint") drawn in the car's colour (CAR_COLORS).
//
// Driving: js/car-physics.js (the engine, the gearbox, the tyres). W
// throttle, S brake (held at a standstill: reverse), A / D steer, Space the
// handbrake (drifts), Shift the nitro, R puts it back on its wheels, H the
// horn, P / F5 the camera (chase, far chase, cockpit, bumper), the mouse looks
// round (it comes back by itself). Here: the height (each wheel on its own
// block column, a one-block step is climbed with a jolt, a ramp throws it
// in the air), the walls (more than a block up stops it, with damage by the
// speed it hit at), other vehicles (both take the knock), creatures (run
// over), water (slows it, deep water floods the engine), lava; the body's
// pitch and roll (the weight moving, the ground under the wheels); tyre
// smoke and skid marks, nitro and backfire flames, the synth V8.
//
// Seats: the driver and one passenger (js/net/seats.js does the rest
// online). Online the driver's machine moves it and sends its pose, wheel,
// revs, gear and what it is doing (smoke, brake lights) with the vehicle
// states (netState / netPuppet).
//
// For the companion (another part of the game): companionPoses() and
// passengerSeatLocal() give places round the car in its own frame (x right,
// y up from the ground, z back: the nose is at -z), and poseWorld() turns
// one into the world.
import * as THREE from "three";
import { Vehicle, VehicleManager } from "./vehicles.js";
import { CarSim, CAR_SPEC } from "./car-physics.js";
import { IS_SOLID, IS_WET, IS_LEAVES, COLLISION_BOXES, BLOCK_LIMIT } from "./blocks.js";
import { effectsQuality } from "./effects.js";
import { WORLD_HEIGHT } from "./constants.js";
import { isLava } from "./content/nature.js";

// ---------- Colours ----------

export const CAR_COLORS = {
  red: { name: "Red", hex: 0xb3121a, metal: 0.45, rough: 0.3 },
  blue: { name: "Blue", hex: 0x1c4fc4, metal: 0.55, rough: 0.28 },
  black: { name: "Black", hex: 0x0a0b0d, metal: 0.4, rough: 0.24 },
  white: { name: "White", hex: 0xe8ebee, metal: 0.15, rough: 0.3 },
  yellow: { name: "Yellow", hex: 0xf0bd00, metal: 0.35, rough: 0.3 },
  orange: { name: "Orange", hex: 0xe2520c, metal: 0.45, rough: 0.3 },
  green: { name: "Green", hex: 0x2c8a3a, metal: 0.55, rough: 0.28 },
  silver: { name: "Silver", hex: 0xa8acb2, metal: 0.75, rough: 0.3 },
};
export const CAR_COLOR_KEYS = Object.keys(CAR_COLORS);
export function randomCarColor() {
  return CAR_COLOR_KEYS[Math.floor(Math.random() * CAR_COLOR_KEYS.length)];
}

// ---------- Sizes (the model's, in its own frame: x right, z back) ----------

const HALF = { x: 0.99, y: 0.62, z: 2.32 }; // (the hit box: 1.98 x 1.24 x 4.63)
const WHEELS = [
  // key, x, z (the contact patch), front
  ["FL", -0.78, -1.17, true],
  ["FR", 0.78, -1.17, true],
  ["RL", -0.79, 1.43, false],
  ["RR", 0.79, 1.43, false],
];
const WHEEL_R = 0.324;
// Points round the body where it meets walls.
const OUTLINE = [
  [-0.9, -2.25, "f"], [0.9, -2.25, "f"], [0, -2.32, "f"],
  [-0.92, 2.22, "r"], [0.92, 2.22, "r"], [0, 2.3, "r"],
  [-1.0, -1.15, "f"], [1.0, -1.15, "f"],
  [-1.0, 0.1, "m"], [1.0, 0.1, "m"],
  [-1.0, 1.35, "r"], [1.0, 1.35, "r"],
];
const STEP_UP = 1.08; // the highest step the wheels climb
// (Round 24) A wheel rides up (and down) a block's edge as up a short ramp
// RAMP blocks long per block of height: the ground under it is the highest
// of the ground round it less the way to it over RAMP (sampled at ENV), so
// the height changes smoothly with the way along, never in one jump.
// The body rides the mean of that over a stretch round each wheel (SPAN):
// the springs soak up a step, a slab, a bump; the wheels follow them.
const RAMP = 1.25;
const REACH = 2.25; // (how far along the car either side of a wheel it looks)
const SPAN = [-0.96, -0.64, -0.32, 0, 0.32, 0.64, 0.96]; // (the body's stretch round each wheel)
const _segA = new Float32Array(24);
const _segB = new Float32Array(24);
const _segG = new Float32Array(24);
// The ground at c along a wheel's axis: the highest stretch less the way to it over RAMP.
function envAt(c, n) {
  let best = -999;
  for (let k = 0; k < n; k++) {
    if (_segG[k] < -900) continue;
    const d = c < _segA[k] ? _segA[k] - c : c > _segB[k] ? c - _segB[k] : 0;
    if (d <= RAMP) best = Math.max(best, _segG[k] - d / RAMP);
  }
  return best;
}
const HOLD = 2.2; // (x gravity: how hard the springs pull it down over a small drop before it counts as flying)
const LAUNCH_MEMORY = 0.12; // s: the climb both axles share, smoothed over this: it throws the car off a lip (a ramp, not a step)
// (Round 24) The cabin under the roof, for the seated bodies (js/avatar-poses.js
// seatedPose, companionSeat): the shell's top over the car (the lowest within
// 2.5 cm across and 5 cm along of each point, measured off the model), by
// the car's own |x| (0 to 0.95 every 0.05) and z (back: -0.7 to 1.3 every 0.1).
const ROOF = [
  [0.87, 0.87, 0.87, 0.87, 0.87, 0.86, 0.86, 0.85, 0.84, 0.83, 0.83, 0.81, 0.8, 0.79, 0.78, 0.77, 0.75, 0.67, 0.6, 0.6], // z -0.7
  [0.92, 0.92, 0.92, 0.92, 0.91, 0.91, 0.9, 0.9, 0.89, 0.88, 0.87, 0.86, 0.85, 0.83, 0.81, 0.78, 0.75, 0.67, 0.6, 0.6], // z -0.6
  [0.97, 0.97, 0.96, 0.96, 0.96, 0.95, 0.95, 0.94, 0.94, 0.93, 0.92, 0.9, 0.89, 0.88, 0.82, 0.78, 0.77, 0.88, 0.6, 0.6], // z -0.5
  [1.01, 1.01, 1.01, 1.01, 1, 1, 1, 0.99, 0.98, 0.97, 0.96, 0.95, 0.94, 0.9, 0.81, 0.78, 0.75, 0.67, 0.6, 0.6], // z -0.4
  [1.06, 1.06, 1.05, 1.05, 1.05, 1.05, 1.04, 1.03, 1.03, 1.02, 1, 0.99, 0.97, 0.9, 0.81, 0.78, 0.75, 0.67, 0.6, 0.6], // z -0.3
  [1.11, 1.11, 1.11, 1.1, 1.1, 1.1, 1.1, 1.08, 1.07, 1.06, 1.05, 1.04, 0.98, 0.89, 0.81, 0.78, 0.74, 0.67, 0.6, 0.6], // z -0.2
  [1.13, 1.13, 1.13, 1.13, 1.13, 1.13, 1.13, 1.12, 1.12, 1.11, 1.1, 1.06, 0.97, 0.89, 0.81, 0.78, 0.74, 0.67, 0.6, 0.6], // z -0.1
  [1.14, 1.14, 1.14, 1.14, 1.14, 1.14, 1.15, 1.14, 1.13, 1.12, 1.11, 1.05, 0.97, 0.89, 0.81, 0.78, 0.73, 0.67, 0.6, 0.6], // z 0.0
  [1.15, 1.15, 1.15, 1.15, 1.15, 1.16, 1.16, 1.16, 1.15, 1.14, 1.12, 1.04, 0.96, 0.88, 0.82, 0.78, 0.73, 0.67, 0.6, 0.6], // z 0.1
  [1.15, 1.15, 1.15, 1.15, 1.15, 1.16, 1.16, 1.16, 1.15, 1.14, 1.11, 1.03, 0.95, 0.87, 0.82, 0.78, 0.73, 0.67, 0.6, 0.6], // z 0.2
  [1.15, 1.15, 1.15, 1.15, 1.15, 1.16, 1.15, 1.15, 1.14, 1.13, 1.1, 1.01, 0.94, 0.87, 0.81, 0.78, 0.75, 0.68, 0.6, 0.6], // z 0.3
  [1.14, 1.14, 1.14, 1.14, 1.14, 1.15, 1.15, 1.14, 1.13, 1.12, 1.08, 1, 0.93, 0.87, 0.81, 0.79, 0.75, 0.68, 0.6, 0.6], // z 0.4
  [1.13, 1.13, 1.13, 1.13, 1.13, 1.13, 1.13, 1.12, 1.12, 1.11, 1.06, 0.99, 0.92, 0.86, 0.8, 0.79, 0.75, 0.71, 0.6, 0.6], // z 0.5
  [1.11, 1.11, 1.11, 1.11, 1.12, 1.12, 1.11, 1.11, 1.1, 1.09, 1.04, 0.97, 0.91, 0.85, 0.81, 0.8, 0.75, 0.72, 0.6, 0.6], // z 0.6
  [1.1, 1.1, 1.1, 1.1, 1.1, 1.09, 1.09, 1.08, 1.07, 1.07, 1.03, 0.95, 0.89, 0.84, 0.82, 0.82, 0.78, 0.73, 0.67, 0.6], // z 0.7
  [1.1, 1.08, 1.08, 1.08, 1.07, 1.06, 1.06, 1.05, 1.05, 1.01, 1.01, 0.93, 0.88, 0.85, 0.84, 0.82, 0.8, 0.74, 0.68, 0.6], // z 0.8
  [1.06, 1.06, 1.06, 1.05, 1.05, 1.05, 1.04, 1.04, 1.04, 0.99, 0.99, 0.92, 0.88, 0.86, 0.85, 0.85, 0.81, 0.75, 0.69, 0.6], // z 0.9
  [1.05, 1.04, 1.04, 1.04, 1.03, 1.03, 1.02, 1.02, 1.02, 0.96, 0.96, 0.9, 0.88, 0.87, 0.87, 0.86, 0.83, 0.76, 0.6, 0.6], // z 1.0
  [1.03, 1.02, 1.02, 1.02, 1.01, 1.01, 1, 1, 1, 0.93, 0.93, 0.9, 0.88, 0.88, 0.88, 0.87, 0.84, 0.77, 0.6, 0.6], // z 1.1
  [1.01, 1.01, 1, 1, 0.99, 0.99, 0.98, 0.98, 0.98, 0.92, 0.92, 0.9, 0.9, 0.89, 0.89, 0.89, 0.85, 0.78, 0.6, 0.6], // z 1.2
  [0.99, 0.99, 0.98, 0.98, 0.97, 0.97, 0.96, 0.96, 0.93, 0.93, 0.91, 0.91, 0.9, 0.9, 0.9, 0.9, 0.87, 0.78, 0.6, 0.6], // z 1.3
];
export function carRoofAt(x, z) {
  const fx = Math.min(Math.abs(x), 0.949) / 0.05;
  const fz = Math.max(0, Math.min(1.999, z + 0.7)) / 0.1;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const a = ROOF[j][i] + (ROOF[j][i + 1] - ROOF[j][i]) * tx;
  const b = ROOF[j + 1][i] + (ROOF[j + 1][i + 1] - ROOF[j + 1][i]) * tx;
  // (outside the table: under the nose, the tail: low)
  return z < -0.7 || z > 1.3 ? Math.min(a + (b - a) * tz, 0.8) : a + (b - a) * tz;
}
// The seats for a body: the hips' point (low, in the seat's hollow, a little
// forward: the back reclines), the recline (rad), the biggest scale.
// (A little in from the doors: the glass slopes in over them, and that slope,
// not the roof's height, is what a blocky head meets first.)
const SEAT_FIT = [
  { x: -0.28, y: 0.08, z: 0.05, recline: 0.5, scale: 0.92, margin: 0.015, roof: carRoofAt },
  { x: 0.28, y: 0.08, z: 0.05, recline: 0.5, scale: 0.92, margin: 0.015, roof: carRoofAt },
];
const DRIVER = [-0.36, 0.1, 0.2]; // (where the player's body rides: seatPosition)
const PASSENGER = [0.36, -0.2, 0.2]; // (the passenger's body: its eye 1.2 up, in the cabin)
const EYE = [-0.36, 1.02, 0.3]; // the cockpit camera
const EXHAUST = [[-0.17, 0.5, 2.3], [-0.06, 0.5, 2.31], [0.06, 0.5, 2.31], [0.17, 0.5, 2.3]];

// A block's height for the wheels: its collision box's top (a slab is half a block).
const CELL_TOP = new Float32Array(BLOCK_LIMIT).fill(1);
for (let id = 0; id < BLOCK_LIMIT; id++) {
  const boxes = COLLISION_BOXES[id];
  if (boxes?.length) CELL_TOP[id] = Math.min(1.5, Math.max(...boxes.map((b) => b[4])));
}
const ICE = new Set([1554, 1555]); // (ice, packed ice: content/ids.js)

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _u = new THREE.Vector3();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _bo = new THREE.Vector3();
const _bd = new THREE.Vector3();
const _sb = new THREE.Vector3();
const _rs = new THREE.Vector3(); // (riderSeat)
const _cm = new THREE.Matrix4(); // (companionSeat)
const _cc = new THREE.Vector3();

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// ---------- The model (loaded once, cloned for each car) ----------

const MODEL_URL = new URL("../assets/models/corvette/corvette.glb", import.meta.url).href;
const ADDONS = "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/";
let modelPromise = null;
let modelData = null;
export const carModelState = { loading: false, ready: false, failed: false, error: "", tris: 0, ms: 0 };

// A soft sky for the paint, the glass and the chrome to reflect (the world
// has no environment map of its own).
let envTex = null;
function envMap() {
  if (envTex) return envTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#4f86c9");
  grad.addColorStop(0.4, "#b9d2ec");
  grad.addColorStop(0.49, "#eef3f7");
  grad.addColorStop(0.52, "#6a6254");
  grad.addColorStop(1, "#24211d");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  // (A few bright patches: highlights that slide over the bodywork.)
  g.fillStyle = "rgba(255,255,255,0.55)";
  for (const [x, y, w, h] of [[30, 30, 40, 10], [140, 22, 60, 8], [200, 44, 30, 6]]) g.fillRect(x, y, w, h);
  envTex = new THREE.CanvasTexture(c);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.colorSpace = THREE.SRGBColorSpace;
  return envTex;
}

export function loadCarModel() {
  if (modelPromise) return modelPromise;
  carModelState.loading = true;
  const t0 = performance.now();
  modelPromise = (async () => {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import(`${ADDONS}loaders/GLTFLoader.js`), import(`${ADDONS}libs/meshopt_decoder.module.js`)]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(MODEL_URL);
    modelData = prepareModel(gltf.scene);
    carModelState.ready = true;
    carModelState.ms = Math.round(performance.now() - t0);
    return modelData;
  })().catch((e) => {
    carModelState.failed = true;
    carModelState.error = String(e?.message || e);
    console.warn("The Corvette's model didn't load: the stand-in car is used", e);
    return null;
  });
  modelPromise.finally(() => (carModelState.loading = false));
  return modelPromise;
}

function prepareModel(scene) {
  const car = scene.getObjectByName("corvette") || scene;
  const extras = car.userData || {};
  const centres = {};
  for (const c of Array.isArray(extras.wheelCentres) ? extras.wheelCentres : []) {
    if (!Array.isArray(c) || c.length < 3) continue;
    centres[(c[2] < 0 ? "F" : "R") + (c[0] < 0 ? "L" : "R")] = c;
  }
  for (const [k, x, z] of WHEELS) centres[k] ||= [x, 0.316, z];
  const env = envMap();
  let tris = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    const m = o.material;
    if (m && (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) {
      m.envMap = env;
      m.envMapIntensity = 0.9;
    }
    o.castShadow = false;
    o.receiveShadow = false;
  });
  carModelState.tris = Math.round(tris);
  scene.updateMatrixWorld(true);
  return { scene, centres, wheelR: extras.wheelRadius || WHEEL_R };
}

// The paint, one material per colour (shared by every car of that colour).
const paintCache = new Map();
function paintMaterial(color) {
  if (paintCache.has(color)) return paintCache.get(color);
  const c = CAR_COLORS[color] || CAR_COLORS.red;
  const m = new THREE.MeshPhysicalMaterial({ name: "paint", color: c.hex, metalness: c.metal, roughness: c.rough, clearcoat: 1, clearcoatRoughness: 0.07, envMap: envMap(), envMapIntensity: 1 });
  paintCache.set(color, m);
  return m;
}
const burntMat = new THREE.MeshStandardMaterial({ color: 0x17130f, roughness: 1, metalness: 0.1 });

// The stand-in: a low box car in the paint's colour (one draw), while the
// model loads, if it never does, and for cars far off.
const standInCache = new Map();
function standInGeometry(color) {
  if (standInCache.has(color)) return standInCache.get(color);
  const paint = new THREE.Color(CAR_COLORS[color]?.hex ?? 0xaa1111);
  const dark = new THREE.Color(0x141618);
  const glass = new THREE.Color(0x1d2633);
  const parts = [
    [2.0, 0.5, 4.5, 0, 0.55, 0, paint],
    [1.6, 0.42, 1.9, 0, 0.98, 0.15, glass],
    [1.7, 0.08, 0.5, 0, 1.12, 2.05, dark], // (the wing)
    ...WHEELS.map(([, x, z]) => [0.32, 0.64, 0.64, x * 1.02, 0.32, z, dark]),
  ];
  const pos = [];
  const nrm = [];
  const col = [];
  for (const [w, h, d, x, y, z, c] of parts) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, z);
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) {
      pos.push(p[i]);
      nrm.push(n[i]);
    }
    for (let i = 0; i < p.length / 3; i++) col.push(c.r, c.g, c.b);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  standInCache.set(color, geo);
  return geo;
}
const standInMat = new THREE.MeshLambertMaterial({ vertexColors: true });

// One car's look: the model (or the stand-in), its wheels and lights.
class CarModel {
  constructor(color) {
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // (pitch and roll; the wheels hang off it)
    this.root.add(this.body);
    this.color = color;
    this.wheels = null;
    this.ready = false;
    this.standIn = new THREE.Mesh(standInGeometry(color), standInMat);
    this.body.add(this.standIn);
    this.detail = null;
    this.mats = null;
    this.glassOpacity = 0.69;
    this.lit = { brake: -1, head: -1, rev: -1 };
    loadCarModel().then((d) => {
      if (d && !this.disposed) this._build(d);
    });
  }

  _build(d) {
    const scene = d.scene.clone(true);
    const car = scene.getObjectByName("corvette") || scene;
    // Per-car materials: the paint (shared by colour), the glass, the lights.
    const own = new Map();
    this.mats = { paint: [], glass: [], tail: [], head: [], tailbar: [] };
    scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const name = o.material.name;
      if (name === "paint") {
        o.material = paintMaterial(this.color);
        this.mats.paint.push(o);
        return;
      }
      if (name in this.mats) {
        if (!own.has(o.material)) {
          const m = o.material.clone();
          if (name === "tail" || name === "tailbar" || name === "head") {
            m.emissive = new THREE.Color(name === "head" ? 0xfff4dd : 0xff1a10);
            m.emissiveIntensity = 0;
          }
          if (name === "glass") this.glassOpacity = m.opacity;
          own.set(o.material, m);
          this.mats[name].push(m);
        }
        o.material = own.get(o.material);
      }
    });
    scene.updateMatrixWorld(true);
    // The wheels: each on a steering pivot at its centre (the calipers too)
    // and a spinning one inside it.
    this.wheels = [];
    for (const [key, , , front] of WHEELS) {
      const c = d.centres[key];
      const steer = new THREE.Group();
      steer.position.set(c[0], c[1], c[2]);
      car.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);
      steer.updateMatrixWorld(true);
      const w = car.getObjectByName(`wheel_${key}`);
      const cal = car.getObjectByName(`caliper_${key}`);
      if (w) spin.attach(w);
      if (cal) steer.attach(cal);
      this.wheels.push({ key, front, steer, spin, y0: c[1], parts: [w, cal].filter(Boolean) });
    }
    this.detail = scene;
    this.body.add(scene);
    this.standIn.visible = false;
    this.ready = true;
    this.lit = { brake: -1, head: -1, rev: -1 };
    if (this.burnt) this.setBurnt(true);
  }

  setColor(color) {
    if (color === this.color || !CAR_COLORS[color]) return;
    this.color = color;
    this.standIn.geometry = standInGeometry(color);
    if (this.mats) for (const o of this.mats.paint) o.material = paintMaterial(color);
  }

  // dist: from the camera (far: the stand-in; the wheels go first).
  setDistance(dist) {
    if (!this.ready) return;
    const far = dist > 260;
    this.detail.visible = !far;
    this.standIn.visible = far;
    const wheelsOn = dist < 110;
    if (wheelsOn !== this._wheelsOn) {
      this._wheelsOn = wheelsOn;
      for (const w of this.wheels) for (const p of w.parts) p.visible = wheelsOn;
    }
  }

  // steer (rad), spins (rad) front and rear, drops: each wheel's height
  // (m, from where it sits), brake, head (lights 0..1), reverse.
  pose(steer, spinF, spinR, drops, brake, head, rev) {
    if (this.wheels) {
      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        w.steer.rotation.y = w.front ? steer : 0;
        w.steer.position.y = w.y0 + (drops ? drops[i] : 0);
        w.spin.rotation.x = -(w.front ? spinF : spinR);
      }
    }
    if (!this.mats) return;
    // (Written only when it changes.)
    const b = Math.round(brake * 10) / 10;
    const h = Math.round(head * 10) / 10;
    if (b !== this.lit.brake || h !== this.lit.head) {
      this.lit.brake = b;
      this.lit.head = h;
      for (const m of this.mats.tail) m.emissiveIntensity = 0.35 * h + 2.2 * b;
      for (const m of this.mats.tailbar) m.emissiveIntensity = 0.5 * h + 1.6 * b;
      for (const m of this.mats.head) m.emissiveIntensity = 1.6 * h;
    }
  }

  setGlass(cockpit) {
    if (!this.mats) return;
    for (const m of this.mats.glass) m.opacity = cockpit ? 0.12 : this.glassOpacity;
  }

  setNight(k) {
    const v = 0.25 + 0.75 * (1 - k);
    if (Math.abs(v - (this._env ?? -1)) < 0.02) return;
    this._env = v;
    for (const m of paintCache.values()) m.envMapIntensity = v;
  }

  setBurnt(on) {
    this.burnt = on;
    if (!on) return;
    this.standIn.material = burntMat;
    if (this.detail) this.detail.traverse((o) => o.isMesh && (o.material = o.material?.name === "glass" ? o.material : burntMat));
    if (this.mats) for (const m of this.mats.glass) m.opacity = 0.2;
  }

  setShadows(on) {
    if (this._shadow === on || !this.detail) return;
    this._shadow = on;
    this.detail.traverse((o) => o.isMesh && (o.castShadow = on));
  }

  dispose() {
    this.disposed = true;
    for (const list of Object.values(this.mats || {})) for (const m of list) if (m.isMaterial) m.dispose();
  }
}

// ---------- Skid marks (one ribbon buffer for every car in a scene) ----------

const SKID_MAX = 1800;
class SkidMarks {
  constructor(scene) {
    this.pos = new Float32Array(SKID_MAX * 4 * 3);
    const idx = new Uint32Array(SKID_MAX * 6);
    for (let i = 0; i < SKID_MAX; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x0d0d0d, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = "skid-marks";
    scene.add(this.mesh);
    this.n = 0;
    this.count = 0;
  }

  // A strip from a to b (on the ground), w wide.
  add(a, b, w = 0.26) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) return;
    const nx = (-dz / len) * w * 0.5;
    const nz = (dx / len) * w * 0.5;
    const i = this.n % SKID_MAX;
    const p = this.pos;
    const o = i * 12;
    p[o] = a.x + nx;
    p[o + 1] = a.y;
    p[o + 2] = a.z + nz;
    p[o + 3] = a.x - nx;
    p[o + 4] = a.y;
    p[o + 5] = a.z - nz;
    p[o + 6] = b.x + nx;
    p[o + 7] = b.y;
    p[o + 8] = b.z + nz;
    p[o + 9] = b.x - nx;
    p[o + 10] = b.y;
    p[o + 11] = b.z - nz;
    this.n++;
    this.count = Math.min(SKID_MAX, this.count + 1);
    const attr = this.geo.attributes.position;
    attr.needsUpdate = true;
    this.geo.setDrawRange(0, this.count * 6);
  }

  clear() {
    this.n = 0;
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }
}
export function skidMarksOf(manager) {
  if (!manager.skidMarks) manager.skidMarks = new SkidMarks(manager.scene);
  return manager.skidMarks;
}

// ---------- The engine's sound (a synth V8), the tyres, the wind ----------

class CarSound {
  constructor(audio) {
    this.audio = audio;
    this.n = null;
  }
  _start() {
    const a = this.audio;
    const ctx = a?.ctx;
    if (!ctx || this.n) return;
    a._cat?.("weapons");
    const bus = a._out || a.master;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(bus);
    // The engine: a V8's firing (four a turn), its half-order burble and a
    // rasp an octave up, through a soft clipper and a throttle-opened filter.
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const x = (i / 511) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 600;
    lp.Q.value = 1.4;
    const eg = ctx.createGain();
    eg.gain.value = 0.5;
    shaper.connect(lp).connect(eg).connect(out);
    const mk = (type, gain) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(shaper);
      o.start();
      return { o, g };
    };
    const fire = mk("sawtooth", 0.55);
    const half = mk("square", 0.32);
    const rasp = mk("sawtooth", 0.16);
    // A wobble on the firing: the burble at idle, a lumpy cam.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const lg = ctx.createGain();
    lg.gain.value = 6;
    lfo.connect(lg).connect(fire.o.frequency);
    lfo.start();
    // Noise: the tyres' screech and the wind.
    let noise = null;
    let sg = null;
    let wg = null;
    let sbp = null;
    if (a._noiseBuffer) {
      noise = ctx.createBufferSource();
      noise.buffer = a._noiseBuffer;
      noise.loop = true;
      noise.start();
      sbp = ctx.createBiquadFilter();
      sbp.type = "bandpass";
      sbp.frequency.value = 1150;
      sbp.Q.value = 9;
      sg = ctx.createGain();
      sg.gain.value = 0;
      noise.connect(sbp).connect(sg).connect(out);
      const wlp = ctx.createBiquadFilter();
      wlp.type = "lowpass";
      wlp.frequency.value = 420;
      wg = ctx.createGain();
      wg.gain.value = 0;
      noise.connect(wlp).connect(wg).connect(out);
    }
    this.n = { out, lp, eg, fire, half, rasp, lfo, lg, noise, sg, wg, sbp };
  }

  // rpm, throttle (0..1), slide (0..1), speed (m/s), gain (by distance), cut (a shift).
  set(on, rpm = 0, throttle = 0, slide = 0, speed = 0, gain = 1, nitro = false) {
    if (!on || gain <= 0.001) {
      this.stop();
      return;
    }
    this._start();
    const n = this.n;
    if (!n) return;
    const t = this.audio.ctx.currentTime;
    const f = (rpm / 60) * 4; // (firing frequency)
    n.fire.o.frequency.setTargetAtTime(f, t, 0.03);
    n.half.o.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    n.rasp.o.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    n.lfo.frequency.setTargetAtTime(4 + rpm / 400, t, 0.1);
    n.lg.gain.setTargetAtTime(rpm < 1600 ? 7 : 1.5, t, 0.2);
    n.lp.frequency.setTargetAtTime(320 + throttle * 2300 + rpm * 0.25 + (nitro ? 900 : 0), t, 0.05);
    n.eg.gain.setTargetAtTime(0.32 + throttle * 0.3 + rpm / 26000, t, 0.05);
    n.out.gain.setTargetAtTime(0.22 * gain, t, 0.08);
    if (n.sg) {
      n.sg.gain.setTargetAtTime(Math.min(0.5, slide * 0.55) * clamp(speed / 8, 0, 1), t, 0.05);
      n.sbp.frequency.setTargetAtTime(950 + Math.sin(t * 13) * 120 + speed * 4, t, 0.05);
      n.wg.gain.setTargetAtTime(Math.min(0.5, (speed / 80) ** 2 * 0.6), t, 0.2);
    }
  }

  // A short pop: a shift going through, a backfire.
  pop(size = 1) {
    const a = this.audio;
    if (!a?.ctx || !this.n) return;
    a._cat?.("weapons");
    a._hit?.({ type: "bandpass", f: 260, q: 1.2, d: 0.07, v: 0.22 * size, attack: 0.002 });
    a._out = a.master;
  }

  horn(on) {
    const a = this.audio;
    const ctx = a?.ctx;
    if (!ctx) return;
    if (on && !this.hornN) {
      a._cat?.("weapons");
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(a._out || a.master);
      a._out = a.master;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = o2.type = "square";
      o1.frequency.value = 415;
      o2.frequency.value = 494;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1800;
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      o1.start();
      o2.start();
      g.gain.setTargetAtTime(0.12, ctx.currentTime, 0.01);
      this.hornN = { g, o1, o2 };
    } else if (!on && this.hornN) {
      const h = this.hornN;
      this.hornN = null;
      h.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      setTimeout(() => {
        try {
          h.o1.stop();
          h.o2.stop();
        } catch {}
      }, 200);
    }
  }

  stop() {
    this.horn(false);
    if (!this.n) return;
    const n = this.n;
    this.n = null;
    const t = this.audio.ctx.currentTime;
    n.out.gain.setTargetAtTime(0, t, 0.12);
    setTimeout(() => {
      try {
        n.fire.o.stop();
        n.half.o.stop();
        n.rasp.o.stop();
        n.lfo.stop();
        n.noise?.stop();
      } catch {}
    }, 700);
  }
}

// ---------- Events for the rest of the game (drifts, jumps, crashes) ----------

export const carEvents = {
  list: new Set(),
  on(fn) {
    this.list.add(fn);
    return () => this.list.delete(fn);
  },
  emit(type, car, data) {
    for (const fn of this.list) {
      try {
        fn(type, car, data);
      } catch (e) {
        console.warn("car event", e);
      }
    }
  },
};

// ---------- The car ----------

export class Car extends Vehicle {
  constructor(manager, data = {}) {
    super(manager, { type: "car", name: CAR_SPEC.name, radius: 2.4, maxHealth: Number.isFinite(data.maxHealth) ? data.maxHealth : 320 });
    this.isGround = true;
    this.isCar = true;
    this.seats = 2;
    this.mass = 1.6;
    this.color = CAR_COLORS[data.color] ? data.color : randomCarColor();
    this.sim = new CarSim();
    this.sim.onShift = (up, g) => this._shifted(up, g);
    this.model = new CarModel(this.color);
    this.root.add(this.model.root);
    this.hull = null;
    this.half = HALF;
    this.hitRadius = 2.2;
    this.enterRadius = 2.9;
    this.q = new THREE.Quaternion();
    this.cameraModes = ["chase", "far chase", "cockpit", "bumper"];
    if (Array.isArray(data.pos)) this.pos.fromArray(data.pos);
    if (Number.isFinite(data.health)) this.health = Math.max(1, Math.min(this.maxHealth, data.health));
    this.yaw = Number.isFinite(data.yaw) ? data.yaw : 0;
    this.pitch = 0;
    this.roll = 0;
    this.vy = 0;
    this.air = false;
    this.airT = 0;
    this.time = Math.random() * 10;
    this.look = { yaw: 0, pitch: -0.12, idle: 9 };
    this.camYawS = this.yaw; // (the chase camera's own heading, lagging the car's)
    this.fovNow = 0;
    this.wheelDrop = [0, 0, 0, 0];
    this.wheelG = [0, 0, 0, 0]; // ground under each wheel
    this.gF = this.pos.y;
    this.gR = this.pos.y;
    this.water = 0;
    this.flooded = false;
    this.horn = false;
    this.sleepT = 0;
    this.hitCool = 0;
    this.mobCool = 0;
    this.resetT = 0;
    this.drift = { pts: 0, t: 0, idle: 0, combo: 1 };
    this.jump = null;
    this.tracks = [null, null, null, null];
    this.fxT = 0;
    this.popT = 0;
    this.removeAt = undefined;
    this.burnT = -1;
    if (data.missionCar) this.missionCar = true;
    if (data.parked) this.parked = true;
    this.sound = null;
    this._place();
  }

  get bottom() {
    return 0;
  }

  get airborne() {
    if (!this.air) return false;
    const g = this.manager.groundBelow(this.pos.x, this.pos.y, this.pos.z);
    return this.pos.y - g > 4;
  }

  get speed() {
    return this.sim.u;
  }

  get kmh() {
    return Math.round(Math.abs(this.sim.u) * 3.6);
  }

  get gear() {
    return this.sim.gear;
  }

  get rpm() {
    return this.sim.rpm;
  }

  seatPosition(out = new THREE.Vector3()) {
    return this.localToWorld(DRIVER, out);
  }

  // (vehicles.js passengerSeat, Round 23: a car seats its passenger beside the driver.)
  passengerSeatWorld(seat, out = new THREE.Vector3()) {
    return this.localToWorld(seat === 1 ? PASSENGER : [PASSENGER[0], PASSENGER[1], PASSENGER[2] + 0.9], out);
  }

  // (js/camera-views.js) The player's own body sitting in the car in the
  // third-person views: the hips' point of seat 0 (the driver) or 1 (the
  // passenger) in the world, and the way the car faces (the player's yaw).
  riderSeat(seat = 0) {
    if (seat > 1) return null;
    // (Round 24) Low in the seat's hollow, leaning back, shrunk a little if a
    // tall body or hat needs it (seat.fit: js/avatar-poses.js seatedPose),
    // turned with the car's pitch and roll (q): its head under the roof.
    const f = SEAT_FIT[seat];
    const w = this.localToWorld([f.x, f.y, f.z], _rs);
    return { x: w.x, y: w.y, z: w.z, yaw: this.yaw, q: this.q, fit: f };
  }

  // (Round 24, js/companion.js) The companion in a seat: where her root goes
  // (the cushion: her hips are SEAT_HIP over it), the car's turn, how far
  // she is shrunk so that every box of her model as it is posed now (the
  // reclined "carSit": js/companion-model.js) is under the roof, and that pose.
  companionSeat(seat = 1, model = null) {
    if (seat < 1 || seat > 1) return null;
    const f = SEAT_FIT[seat];
    const HIP = 1.25 / 16;
    let want = f.scale;
    if (model?.root && model.meshes) {
      model.root.updateMatrixWorld(true);
      _cm.copy(model.root.matrixWorld).invert();
      const c = [];
      for (const m of model.meshes) {
        // (her arms move with her gestures: a wave stays in the cabin's width anyway)
        const a = m.visible && !/^(ua|fa)/.test(m.name || m.parent?.name || "") && m.geometry?.attributes?.position;
        if (!a) continue;
        for (let i = 0; i < a.count; i++) {
          _cc.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).applyMatrix4(_cm);
          // (only what could reach the roof: her upper half)
          if (_cc.y > 0.45) c.push(_cc.x, _cc.y, _cc.z);
        }
      }
      const fits = (s) => {
        for (let i = 0; i < c.length; i += 3) if (f.y - HIP * s + c[i + 1] * s > f.roof(f.x - c[i] * s, f.z - c[i + 2] * s) - f.margin) return false;
        return true;
      };
      if (!fits(want)) {
        let lo = 0.55;
        let hi = want;
        for (let k = 0; k < 7; k++) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) lo = mid;
          else hi = mid;
        }
        want = lo;
      }
    }
    // (down at once, back up gently: a turn of her head never makes her flicker)
    const st = (this._cSeat ||= { s: want });
    st.s = want < st.s ? want : st.s + (want - st.s) * 0.05;
    const pos = this.localToWorld([f.x, f.y - HIP * st.s, f.z], new THREE.Vector3());
    return { pos, q: this.q.clone(), scale: st.s, pose: "carSit" };
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  // A point of the car's own frame ([x, y, z]: x right, y up from the
  // ground under it, z back) in the world, with its pitch and roll.
  localToWorld(p, out = new THREE.Vector3()) {
    _e.set(this.pitch, this.yaw, this.roll, "YXZ");
    return out.set(p[0], p[1], p[2]).applyEuler(_e).add(this.puppet ? this.pos : this.drawPos || this.pos); // (Round 24: the drawn body)
  }

  // ---------- For the companion ----------

  // Places round the car, in its own frame (x right, y up, z back; the
  // passenger's side is +x). yaw: the way to face, relative to the car's
  // nose (0 faces where the car points; -PI/2 faces its right side...).
  companionPoses() {
    return [
      { name: "lean", pos: [1.35, 0, 0.1], yaw: -Math.PI / 2 }, // (leaning on the passenger door, facing out)
      { name: "hood", pos: [0, 0.95, -1.75], yaw: 0, sit: true }, // (sitting on the bonnet)
      { name: "ground", pos: [1.45, 0, -1.17], yaw: -Math.PI / 2, sit: true }, // (sitting on the ground by the front wheel)
      { name: "wave", pos: [0, 0, -4.2], yaw: Math.PI }, // (in front, facing the car: waving it on)
      { name: "windshield", pos: [0, 1.0, -0.75], yaw: 0, pitch: 0.55, lie: true }, // (lying back on the windscreen)
    ];
  }

  // The passenger seat (seat 1), local [x, y, z]: a seated player's feet, as
  // seatPosition has it (the companion's cushion is 0.62 above: the car's
  // seat is low, so the point is under the floor), facing forward.
  passengerSeatLocal() {
    return PASSENGER.slice();
  }

  // A pose (by name, or one of companionPoses) in the world: { pos, yaw, pitch }.
  poseWorld(name, out = new THREE.Vector3()) {
    const p = typeof name === "string" ? (name === "seat" ? { pos: this.passengerSeatLocal(), yaw: 0 } : this.companionPoses().find((q) => q.name === name)) : name;
    if (!p) return null;
    return { pos: this.localToWorld(p.pos, out), yaw: this.yaw + (p.yaw || 0), pitch: p.pitch || 0 };
  }

  // ---------- The ground ----------

  // The ground's top at (x, z) searching down from y (through water and
  // lava to the bed; leaves are no ground).
  _ground(x, z, y) {
    const w = this.manager.world;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    if (!w.getChunk(bx >> 4, bz >> 4)) return this.manager.groundBelow(x, y, z);
    for (let by = Math.min(WORLD_HEIGHT - 1, Math.floor(y)); by >= Math.max(0, Math.floor(y) - 40); by--) {
      const id = w.getBlock(bx, by, bz);
      if (IS_SOLID[id] && !IS_LEAVES[id]) {
        this._lastId = id;
        return by + CELL_TOP[id];
      }
    }
    return -999;
  }

  _water(x, z, groundY) {
    const w = this.manager.world;
    let d = 0;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    for (let y = Math.floor(groundY + 0.05); y < groundY + 4; y++) {
      const id = w.getBlock(bx, y, bz);
      if (!IS_WET[id] && !isLava(id)) break;
      d++;
    }
    return d;
  }

  _lava(x, z, groundY) {
    return isLava(this.manager.world.getBlock(Math.floor(x), Math.floor(groundY + 0.05), Math.floor(z)));
  }

  // A local point (x right, z back) on the flat: its world (x, z) at (px, pz, yaw).
  _at(lx, lz, px, pz, yaw, out) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    out.x = px + lx * c + lz * s;
    out.z = pz - lx * s + lz * c;
    return out;
  }

  // Would the body at (x, z, yaw) be in a wall? (Something more than a
  // step above the ground its end stands on.)
  _blocked(x, z, yaw) {
    const p = _bo;
    for (const [lx, lz, end] of OUTLINE) {
      this._at(lx, lz, x, z, yaw, p);
      const ref = end === "f" ? this.gF : end === "r" ? this.gR : (this.gF + this.gR) / 2;
      const g = this._ground(p.x, p.z, ref + 1.75);
      if (g > ref + STEP_UP) return true;
    }
    return false;
  }

  // The ground under each wheel. (Round 24) As a wheel rolls over a block's
  // edge (a step, a half slab): the highest ground along the car round it
  // less the way to it over RAMP, so the height runs up (and down) the edge
  // as a short ramp instead of jumping a block at once (that jump was the
  // jitter on the steps and the slabs, a snap of half a block in a frame).
  // `smooth` (optional): each wheel's mean over SPAN, what the body rides.
  // (Anything over a step above the axle is a wall, not ground: _blocked's.)
  _wheelGround(x, z, yaw, out, smooth = null) {
    const f = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let lid = 0;
    for (let i = 0; i < 4; i++) {
      const [, lx, lz] = WHEELS[i];
      this._at(lx, lz, x, z, yaw, _bd);
      const ref = i < 2 ? this.gF : this.gR;
      const from = ref + 1.6;
      const top = ref + STEP_UP + 0.05;
      // the cells the car's axis through the wheel crosses (-REACH..REACH):
      // each a stretch of the way at its ground's height
      const x0 = _bd.x - f * REACH;
      const z0 = _bd.z - fz * REACH;
      let cx = Math.floor(x0);
      let cz = Math.floor(z0);
      const af = Math.abs(f);
      const afz = Math.abs(fz);
      const sx = f > 0 ? 1 : -1;
      const sz = fz > 0 ? 1 : -1;
      const tdx = af > 1e-9 ? 1 / af : Infinity;
      const tdz = afz > 1e-9 ? 1 / afz : Infinity;
      let tx = af > 1e-9 ? (f > 0 ? cx + 1 - x0 : x0 - cx) / af : Infinity;
      let tz = afz > 1e-9 ? (fz > 0 ? cz + 1 - z0 : z0 - cz) / afz : Infinity;
      let t = 0;
      let n = 0;
      while (t < 2 * REACH && n < _segG.length) {
        const tn = Math.min(tx, tz, 2 * REACH);
        const g = this._ground(cx + 0.5, cz + 0.5, from);
        const mid = t <= REACH && tn >= REACH;
        if (mid) lid = this._lastId;
        _segA[n] = t - REACH;
        _segB[n] = tn - REACH;
        _segG[n++] = g > top && !mid ? -999 : g;
        t = tn;
        if (tx <= tz) {
          cx += sx;
          tx += tdx;
        } else {
          cz += sz;
          tz += tdz;
        }
      }
      out[i] = envAt(0, n);
      if (smooth) {
        let sum = 0;
        let m = 0;
        for (const c of SPAN) {
          const e = envAt(c, n);
          if (e > -900) {
            sum += e;
            m++;
          }
        }
        smooth[i] = m ? sum / m : -999;
      }
    }
    this._surface = lid;
    return out;
  }

  // Sets the car down on the ground under it (a placement, a reset).
  _place() {
    this.gF = this.gR = this.pos.y;
    // (From a little above: it may have been put a hair into the ground.)
    this.gF = this.gR = this.pos.y + 0.6;
    const g = this._wheelGround(this.pos.x, this.pos.z, this.yaw, this.wheelG);
    if (g.every((h) => h > -900)) {
      this.gF = (g[0] + g[1]) / 2;
      this.gR = (g[2] + g[3]) / 2;
      this.pos.y = (this.gF + this.gR) / 2;
      this.pitch = Math.atan2(this.gF - this.gR, 2.6);
      this.roll = Math.atan2((g[1] + g[3] - g[0] - g[2]) / 2, 1.58);
    } else {
      this.gF = this.gR = this.pos.y;
    }
    this.vy = 0;
    this.air = false;
    this._gF0 = this._gR0 = undefined; // (Round 24: no climb carried over a placement)
    this._climb = this._climbL = 0;
    this.drawPos = null; // (the drawn body starts where it is)
    this._draw(0);
  }

  // ---------- Every frame ----------

  update(dt, input) {
    super.update(dt, input);
    this.time += dt;
    dt = Math.min(dt, 0.1);
    if (!this.alive) {
      this._wreck(dt);
      return;
    }
    const ctl = this._controls(dt, input);
    // Parked and still: nothing to work out (now and then: is the ground still there?).
    const still = !input && !this.air && Math.abs(this.sim.u) < 0.05 && Math.abs(this.sim.v) < 0.05 && Math.abs(this.vy) < 0.05;
    this.sleepT = still ? this.sleepT + dt : 0;
    if (this.sleepT > 1) {
      this.vel.set(0, 0, 0);
      if (this.sleepT > 1.5) {
        this.sleepT = 1;
        const g = this._wheelGround(this.pos.x, this.pos.z, this.yaw, this.wheelG);
        if (Math.max(...g) < this.pos.y - 0.3) this.sleepT = 0; // (the ground went: wake up and fall)
      }
      this._draw(dt);
      this._sound(dt);
      return;
    }
    this._surroundings();
    const n = Math.max(1, Math.ceil(dt * 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) this._step(h, ctl);
    this.hitCool = Math.max(0, this.hitCool - dt);
    this.mobCool = Math.max(0, this.mobCool - dt);
    this._vehicles(dt);
    if (this.occupied) this._runOver();
    this._liquids(dt);
    this._score(dt);
    this._draw(dt);
    this._effects(dt);
    this._sound(dt);
    if (this.pos.y < -60) this.manager.destroy(this, "void");
  }

  // The player's keys (or none: parked, the handbrake on).
  _controls(dt, input) {
    const S = this._ctl || (this._ctl = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
    if (!input) {
      S.throttle = 0;
      S.brake = this.ai?.brake ?? 0;
      S.steer = 0;
      S.handbrake = true;
      S.nitro = false;
      if (this.horn) {
        this.horn = false;
        this.sound?.horn(false);
      }
      return S;
    }
    const k = input.keys;
    const has = (...c) => c.some((x) => k.has(x));
    S.throttle = has("KeyW", "ArrowUp") ? 1 : 0;
    S.brake = has("KeyS", "ArrowDown") ? 1 : 0;
    S.steer = (has("KeyA", "ArrowLeft") ? 1 : 0) - (has("KeyD", "ArrowRight") ? 1 : 0);
    S.handbrake = has("Space");
    S.nitro = has("ShiftLeft", "ShiftRight");
    const horn = has("KeyH");
    if (horn !== this.horn) {
      this.horn = horn;
      this.sound?.horn(horn);
    }
    // R: back on its wheels (stuck, upside down, wedged).
    this.resetT = Math.max(0, this.resetT - dt);
    if (input.pressed.has("KeyR") && this.resetT <= 0) this.recover();
    // The mouse looks round (it swings back by itself).
    const sens = 0.0022 * (this.manager.mouseSensitivity ?? 0.6);
    if (input.dx || input.dy) {
      this.look.yaw = clamp(this.look.yaw - input.dx * sens, -Math.PI, Math.PI);
      this.look.pitch = clamp(this.look.pitch - input.dy * sens * (this.manager.invertY ? -1 : 1), -1.1, 0.7);
      this.look.idle = 0;
    } else this.look.idle += dt;
    return S;
  }

  // Back on its wheels, on the spot (R).
  recover() {
    this.resetT = 2;
    const bx = Math.floor(this.pos.x);
    const bz = Math.floor(this.pos.z);
    const top = this.manager.world.surfaceY?.(bx, bz);
    this.pos.y = Math.max(this.pos.y, Number.isFinite(top) && top >= 0 ? top + 1 : this.pos.y) + 0.5;
    this.sim.u = this.sim.v = this.sim.r = 0;
    this._place();
    this.manager.onMessage?.("Back on its wheels");
  }

  // Once a frame: the ground's grip, the water under it.
  _surroundings() {
    const id = this._surface ?? 0;
    this.grip = ICE.has(id) ? 0.28 : 1;
    const g = (this.gF + this.gR) / 2;
    this.water = this._water(this.pos.x, this.pos.z, g);
    this.inLava = this.water > 0 && this._lava(this.pos.x, this.pos.z, g);
    // (Deep water floods the engine; it starts again on dry ground.)
    const flooded = this.water >= 2 && !this.inLava;
    if (flooded && !this.flooded && this.occupied) this.manager.onMessage?.("The engine is flooded: get out (F) and swim");
    this.flooded = flooded;
    this.sim.stalled = flooded;
  }

  _step(h, ctl) {
    const sim = this.sim;
    const slope = Math.sin(this.pitch) * -CAR_SPEC.gravity; // (uphill pulls it back)
    const wet = this.water > 0 ? Math.min(2, this.water) : 0;
    sim.step(h, ctl, { ground: !this.air, grip: this.grip ?? 1, slope, drag: 0 });
    if (wet > 0 && !this.air) {
      const k = Math.exp(-h * (0.9 + 1.4 * wet));
      sim.u *= k;
      sim.v *= k;
    }
    // Turning (walls permitting).
    const yaw0 = this.yaw;
    const yaw1 = yaw0 + sim.r * h;
    if (Math.abs(sim.r) > 1e-4 && this._blocked(this.pos.x, this.pos.z, yaw1)) {
      sim.r = 0; // (Round 24: it stops turning into the wall; the bounce back was a jolt in the heading)
    } else this.yaw = yaw1;
    // Moving: the velocity in the world, the walls in the way.
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const fx = -s;
    const fz = -c;
    const lx = -c;
    const lz = s;
    let vx = fx * sim.u + lx * sim.v;
    let vz = fz * sim.u + lz * sim.v;
    const nx = this.pos.x + vx * h;
    const nz = this.pos.z + vz * h;
    if (Math.abs(vx) + Math.abs(vz) > 1e-5) {
      if (!this._blocked(nx, nz, this.yaw)) {
        this.pos.x = nx;
        this.pos.z = nz;
      } else {
        let hitV = 0;
        if (!this._blocked(nx, this.pos.z, this.yaw)) {
          this.pos.x = nx;
          hitV = Math.abs(vz);
          vz *= -0.15;
        } else if (!this._blocked(this.pos.x, nz, this.yaw)) {
          this.pos.z = nz;
          hitV = Math.abs(vx);
          vx *= -0.15;
        } else {
          hitV = Math.hypot(vx, vz);
          vx *= -0.2;
          vz *= -0.2;
        }
        sim.u = vx * fx + vz * fz;
        sim.v = vx * lx + vz * lz;
        sim.r *= 0.5;
        this._wallHit(hitV);
      }
    }
    this.vel.set(vx, this.vy, vz);
    this._vertical(h);
  }

  // Up and down: a stiff spring toward the ground under the wheels; when the
  // ground falls away faster than gravity, the car flies.
  _vertical(h) {
    const S = this.wheelS || (this.wheelS = [0, 0, 0, 0]);
    const g = this._wheelGround(this.pos.x, this.pos.z, this.yaw, this.wheelG, S);
    const pair = (a, b, was) => (a > -900 && b > -900 ? (a + b) / 2 : a > -900 ? a : b > -900 ? b : was - 5);
    // (Round 24: the body on the springs: each axle on its wheels' smoothed ground)
    const gF = pair(S[0], S[1], this.gF);
    const gR = pair(S[2], S[3], this.gR);
    // (One wheel over a hole: it rests on the other three.)
    // (One wheel up on a block: the body rises toward it, eased in: a hard
    // max here was a kink in the height, a jolt, on rough ground.)
    const mean = (gF + gR) / 2;
    const over = Math.max(S[0], S[1], S[2], S[3]) - 0.7 - mean;
    const target = (this._target = mean + (over > 0.25 ? over : over > -0.25 ? ((over + 0.25) * (over + 0.25)) / 1 : 0));
    void g;
    const grav = CAR_SPEC.gravity;
    const wasAir = this.air;
    // (Round 24) On the ground the body rides the ground under its wheels
    // (smooth now: _wheelGround) and keeps only the climb both axles share
    // (a ramp's, a hill's: `climb`), never the kick of one axle up a step:
    // that kick was the catapult. Where the ground falls away faster than
    // the springs can follow (HOLD x gravity over a small drop) it flies,
    // with that climb: off a ramp's lip, over a crest at speed.
    const rF = this._gF0 === undefined ? 0 : (gF - this._gF0) / h;
    const rR = this._gR0 === undefined ? 0 : (gR - this._gR0) / h;
    this._gF0 = gF;
    this._gR0 = gR;
    const shared = wasAir ? 0 : Math.max(0, Math.min(rF, rR));
    this._climbL = (this._climbL ?? 0) + (shared - (this._climbL ?? 0)) * Math.min(1, h / LAUNCH_MEMORY);
    // (a gentle grade's crest, a slab's: the springs soak it up; a ramp's lip throws)
    const slope = this._climbL / Math.max(2, Math.abs(this.sim.u));
    const keep = clamp((slope - 0.12) / 0.18, 0, 1);
    this._climb = this._climbL * keep * keep * (3 - 2 * keep);
    const y0 = this.pos.y;
    const gap0 = y0 - target;
    // (a small drop: the springs pull it down hard; a real fall: gravity)
    const pull = !wasAir && gap0 < STEP_UP ? grav * HOLD : grav;
    const vy = this.vy > 0 && !wasAir ? Math.min(this.vy, this._climb) : this.vy;
    const yFree = y0 + vy * h - 0.5 * pull * h * h;
    if (yFree <= target) {
      // On the ground (landed, or carried along it).
      if (wasAir && this.vy < -11) this._landHit(-this.vy);
      this.vy = wasAir ? 0 : (target - y0) / h;
      this.pos.y = target;
      this.air = false;
    } else {
      this.vy = vy - pull * h;
      this.pos.y = yFree;
      this.air = yFree - target > 0.25 || (wasAir && yFree - target > 0.05);
    }
    if (!this.air) {
      this.gF = gF;
      this.gR = gR;
    } else {
      // (In the air the ends follow the body: the walls test from there.)
      this.gF = this.gR = this.pos.y;
    }
    this._airTrack(h, wasAir);
  }

  // A jump: from takeoff to landing (time, distance, height): carEvents "jump".
  _airTrack(h, wasAir) {
    if (this.air && !wasAir) this.jump = { t: 0, x: this.pos.x, z: this.pos.z, y0: this.pos.y, top: this.pos.y, driven: this.occupied && this.manager.active === this && !this.manager.seat };
    if (this.air && this.jump) {
      this.jump.t += h;
      this.jump.top = Math.max(this.jump.top, this.pos.y);
    }
    if (!this.air && wasAir && this.jump) {
      const j = this.jump;
      this.jump = null;
      const dist = Math.hypot(this.pos.x - j.x, this.pos.z - j.z);
      if (j.t > 0.7 && dist > 10 && !this.puppet) carEvents.emit("jump", this, { airtime: j.t, dist, height: j.top - j.y0, from: [j.x, j.y0, j.z], driven: !!j.driven });
    }
  }

  // Into a wall at speed v: the knock, the damage, the noise.
  _wallHit(v) {
    if (v < 3 || this.hitCool > 0) return;
    this.hitCool = 0.35;
    const mgr = this.manager;
    const ears = mgr.effects?.listener;
    const d = ears ? this.pos.distanceTo(ears) : 0;
    mgr.audio?.playUfoHit?.(d, v > 14);
    if (this.occupied) mgr.effects?.shake?.add?.(Math.min(0.8, 0.1 + v * 0.025));
    if (this.drift.t > 0) {
      this.drift = { pts: 0, t: 0, idle: 0, combo: 1 };
      if (this.occupied && !this.puppet) carEvents.emit("driftLost", this, {});
    }
    if (v > 7) {
      const dmg = (v - 7) * (v - 7) * 0.35;
      if (this.occupied && v > 14) mgr.onMessage?.(v > 28 ? "CRASH!" : "Ouch: that one hurt the paint");
      carEvents.emit("crash", this, { speed: v });
      this.damage(dmg, "crash");
    }
  }

  _landHit(v) {
    const mgr = this.manager;
    if (this.occupied) mgr.effects?.shake?.add?.(Math.min(0.7, v * 0.03));
    const ears = mgr.effects?.listener;
    mgr.audio?.playUfoHit?.(ears ? this.pos.distanceTo(ears) : 0, v > 18);
    if (v > 16) this.damage((v - 16) * (v - 16) * 0.5, "crash");
  }

  // Other vehicles: the knock goes both ways.
  _vehicles(dt) {
    if (this.puppet) return;
    const mgr = this.manager;
    for (const o of mgr.vehicles) {
      if (o === this || !o.alive || o.wreck) continue;
      const dx = o.pos.x - this.pos.x;
      const dz = o.pos.z - this.pos.z;
      const reach = (o.hitRadius ?? o.radius ?? 3) + 2.6;
      if (dx * dx + dz * dz > reach * reach || Math.abs(o.pos.y - this.pos.y) > 6) continue;
      // (Two of our own cars: once for the pair.)
      if (o.isCar && !o.puppet && o.id < this.id && o.sleepT <= 1) continue; // (a parked one asleep: this one checks)
      let hit = false;
      for (const [lx, lz] of OUTLINE) {
        this._at(lx, lz, this.pos.x, this.pos.z, this.yaw, _bo);
        _bo.y = this.pos.y + 0.6;
        if (o.hullDistance(_bo, 0.2) < 0.05) {
          hit = true;
          break;
        }
      }
      if (!hit && o.isCar) {
        for (const [lx, lz] of OUTLINE) {
          o._at(lx, lz, o.pos.x, o.pos.z, o.yaw, _bo);
          _bo.y = o.pos.y + 0.6;
          if (this.hullDistance(_bo, 0.2) < 0.05) {
            hit = true;
            break;
          }
        }
      }
      if (!hit) continue;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      const ov = o.vel || _w.set(0, 0, 0);
      const closing = (this.vel.x - ov.x) * nx + (this.vel.z - ov.z) * nz;
      // Apart (only what moves here: another machine's moves itself).
      const mine = 1 / this.mass;
      const theirs = o.isCar && !o.puppet ? 1 / o.mass : o.puppet ? 0 : 1 / Math.max(0.5, o.mass ?? 1) * 0.2;
      const share = mine / (mine + theirs);
      this.pos.x -= nx * 0.06 * share;
      this.pos.z -= nz * 0.06 * share;
      if (o.isCar && !o.puppet) {
        o.pos.x += nx * 0.06 * (1 - share);
        o.pos.z += nz * 0.06 * (1 - share);
      }
      if (closing <= 0) continue;
      const j = (1.3 * closing) / (mine + theirs);
      this._push(-nx * j * mine, -nz * j * mine);
      if (o.isCar && !o.puppet) o._push(nx * j * theirs, nz * j * theirs);
      const key = `${Math.min(this.id, o.id)}:${Math.max(this.id, o.id)}`;
      const now = this.time;
      const pairs = mgr._carPairs || (mgr._carPairs = new Map());
      if (now - (pairs.get(key) ?? -9) < 0.6) continue;
      pairs.set(key, now);
      const ears = mgr.effects?.listener;
      mgr.audio?.playUfoHit?.(ears ? this.pos.distanceTo(ears) : 0, closing > 12);
      if (this.occupied || o.occupied) mgr.effects?.shake?.add?.(Math.min(0.7, 0.1 + closing * 0.03));
      if (closing > 5) {
        const k = (closing - 5) * (closing - 5);
        this.damage(k * 0.35 * Math.min(2.5, (o.mass ?? 1) / this.mass), "crash");
        o.damage?.(k * 0.35 * Math.min(2.5, this.mass / (o.mass ?? 1)), "crash", !!this.occupied);
        carEvents.emit("crash", this, { speed: closing, other: o });
      }
    }
  }

  // A change of velocity in the world (a knock): into the car's own frame.
  _push(dvx, dvz) {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    this.sim.u += dvx * -s + dvz * -c;
    this.sim.v += dvx * -c + dvz * s;
    this.sleepT = 0;
  }

  // Creatures in the way at speed: run over.
  _runOver() {
    const mobs = this.manager.mobs;
    const sp = Math.abs(this.sim.u);
    if (!mobs?.sphereHit || sp < 6 || this.mobCool > 0) return;
    const f = this.forward(_v);
    const dir = this.sim.u > 0 ? 1 : -1;
    _w.copy(this.pos).addScaledVector(f, 2.4 * dir);
    _w.y += 0.7;
    const m = mobs.sphereHit(_w, 1.3);
    if (!m) return;
    this.mobCool = 0.25;
    _u.copy(f).multiplyScalar(dir);
    mobs.shoot?.(m, Math.round(sp * 1.4), _u, 6 + sp * 0.5, true);
    this.sim.u *= 0.97;
  }

  // Water and lava.
  _liquids(dt) {
    if (this.inLava) {
      this.damage(45 * dt, "lava");
      if (Math.random() < dt * 10) this.manager.effects?.glow?.spawn({ x: this.pos.x + (Math.random() - 0.5) * 2, y: this.pos.y + 0.5, z: this.pos.z + (Math.random() - 0.5) * 4, vx: 0, vy: 3, vz: 0, life: 0.5, size0: 1.2, size1: 0.3, color0: new THREE.Color(4, 1.4, 0.3), alpha: 0.8, drag: 1 });
    }
  }

  // Drift points (the driver's own car): a slide held at speed scores, and
  // longer slides multiply it; it is banked when the slide ends, lost in a wall.
  _score(dt) {
    if (!this.occupied || this.puppet) return;
    const sim = this.sim;
    const ab = Math.abs(sim.beta);
    const d = this.drift;
    // (The speed over the ground: well sideways, little of it is along the nose.)
    const sp = Math.hypot(sim.u, sim.v);
    if (!this.air && sp > 8 && sim.u > 1 && ab > 0.2 && ab < 1.45) {
      d.t += dt;
      d.idle = 0;
      d.combo = Math.min(5, 1 + Math.floor(d.t / 1.5) * 0.5);
      d.pts += dt * sp * Math.min(ab, 1) * 25 * d.combo;
    } else if (d.t > 0) {
      d.idle += dt;
      if (d.idle > 0.6 || this.air) {
        const pts = Math.round(d.pts);
        if (pts >= 50) carEvents.emit("drift", this, { pts, time: d.t, combo: d.combo });
        this.drift = { pts: 0, t: 0, idle: 0, combo: 1 };
      }
    }
  }

  // ---------- Drawing ----------

  _draw(dt) {
    const sim = this.sim;
    // The body: the ground's slope, the weight moving (a nose dive braking,
    // squat on the throttle, a lean in the corners).
    const pitchG = this.air ? this.pitch : Math.atan2(this.gF - this.gR, 2.6);
    const wg = this.wheelS || this.wheelG; // (Round 24: the springs' ground)
    const rollG = this.air ? this.roll : Math.atan2((wg[1] + wg[3] - wg[0] - wg[2]) / 2, 1.58);
    const k = Math.min(1, dt * 10);
    if (!this.air) {
      this.pitch += (pitchG - this.pitch) * Math.min(1, dt * 14);
      this.roll += (clamp(rollG, -0.6, 0.6) - this.roll) * Math.min(1, dt * 14);
    } else {
      // (In the air: the nose drops slowly.)
      this.pitch = Math.max(-0.5, this.pitch - dt * 0.25);
      this.roll *= 1 - dt;
    }
    const bodyPitch = clamp(sim.ax * 0.0045, -0.05, 0.05); // (nose up on the throttle, down braking)
    const bodyRoll = clamp(sim.ay * 0.0035 * (sim.u >= 0 ? 1 : -1), -0.055, 0.055);
    this._bp = (this._bp ?? 0) + (bodyPitch - (this._bp ?? 0)) * k;
    this._br = (this._br ?? 0) + (bodyRoll - (this._br ?? 0)) * k;
    // (Round 24) The drawn body: its height follows the body's through a
    // critically damped spring that keeps pace with its climb (no lag on a
    // hill) and only rounds off the corners (the edge of a step, a landing),
    // never more than 0.3 from it. Everything drawn on it (the seats, the
    // cameras, localToWorld) goes with it.
    const dp = this.drawPos || ((this._py = undefined), (this.drawPos = this.pos.clone()));
    this._dvy ||= 0;
    if (dt > 0 && this._py !== undefined) {
      // (the climb fed forward, eased: a hill's kept, a landing's stop or a step's kick rounded)
      this._rateF = (this._rateF ?? 0) + (clamp((this.pos.y - this._py) / dt, -40, 40) - (this._rateF ?? 0)) * Math.min(1, dt / 0.07);
      const rate = this._rateF;
      const W = 24;
      const n = Math.max(1, Math.ceil(dt * W * 2.5));
      const hs = dt / n;
      for (let i = 0; i < n; i++) {
        const a = W * W * (this.pos.y - dp.y) + 2 * W * (rate - this._dvy);
        this._dvy += a * hs;
        dp.y += this._dvy * hs;
      }
      dp.y = clamp(dp.y, this.pos.y - 0.25, this.pos.y + 0.3);
    } else {
      dp.y = this.pos.y;
      this._dvy = this._rateF = 0;
    }
    this._py = this.pos.y;
    dp.x = this.pos.x;
    dp.z = this.pos.z;
    this.root.position.copy(dp);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    this.q.setFromEuler(this.root.rotation);
    const b = this.model.body;
    b.rotation.set(this._bp, 0, -this._br, "YXZ");
    b.position.y = -Math.abs(this._br) * 0.4;
    // The wheels: each to its own ground (within the suspension's travel).
    // (Round 24: measured from where the drawn body puts each wheel, so they
    // touch the ground on a step's edge, a slab, rough ground.)
    for (let i = 0; i < 4; i++) {
      const [, lx, lz] = WHEELS[i];
      const base = this.localToWorld([lx, 0, lz], _u).y + b.position.y - lz * this._bp - lx * this._br;
      const own = this.air ? -0.1 : clamp(this.wheelG[i] - base, -0.16, 0.22);
      this.wheelDrop[i] += (own - this.wheelDrop[i]) * Math.min(1, dt * 30);
    }
    const night = this.manager.night ?? 0;
    const brake = sim.braking > 0.1 && Math.abs(sim.u) > 0.3 ? 1 : sim.handbrake && this.occupied ? 0.6 : 0;
    const lights = (this.occupied || this.netOcc) && night > 0.35 ? 1 : 0;
    this.model.pose(sim.delta, sim.wheelSpinF, sim.wheelSpinR, this.wheelDrop, brake, lights, sim.gear < 0);
    this.model.setNight(night);
    const cam = this.manager.cameraRef;
    if (cam) {
      const d = cam.position.distanceTo(this.pos);
      this.model.setDistance(d);
      this.model.setShadows(d < 45);
    }
  }

  // Smoke off sliding tyres, skid marks, nitro flames, a damaged engine's smoke.
  _effects(dt) {
    const fx = this.manager.effects;
    if (!fx) return;
    const sim = this.sim;
    const q = Math.max(0.25, effectsQuality.scale ?? 1);
    const sp = Math.hypot(sim.u, sim.v);
    const wheelsOnGround = !this.air && this.water < 1;
    const slides = [sim.slideF, sim.slideF, sim.slideR, sim.slideR];
    // Skid marks: a strip behind each sliding wheel.
    const skids = skidMarksOf(this.manager);
    for (let i = 0; i < 4; i++) {
      const on = wheelsOnGround && slides[i] > 0.35 && sp > 2;
      if (!on) {
        this.tracks[i] = null;
        continue;
      }
      const [, lx, lz] = WHEELS[i];
      const p = this._at(lx, lz, this.pos.x, this.pos.z, this.yaw, _u);
      const y = this.wheelG[i] + 0.03;
      const t = this.tracks[i];
      if (t && Math.hypot(p.x - t.x, p.z - t.z) > 0.35) {
        if (Math.hypot(p.x - t.x, p.z - t.z) < 3 && Math.abs(y - t.y) < 0.3) skids.add(t, { x: p.x, y, z: p.z });
        this.tracks[i] = { x: p.x, y, z: p.z };
      } else if (!t) this.tracks[i] = { x: p.x, y, z: p.z };
    }
    this.fxT -= dt;
    if (this.fxT > 0) return;
    this.fxT = 0.03 / q;
    const smokeC = this._smokeC || (this._smokeC = { tyre: new THREE.Color(0.86, 0.86, 0.88), tyre1: new THREE.Color(0.7, 0.7, 0.72), dark: new THREE.Color(0.12, 0.11, 0.1), dark1: new THREE.Color(0.35, 0.34, 0.33), nitro: new THREE.Color(0.5, 1.1, 4), flame: new THREE.Color(4, 1.8, 0.5) });
    // Tyre smoke.
    if (wheelsOnGround) {
      for (let i = 0; i < 4; i++) {
        const s = slides[i];
        if (s < 0.4 || sp < 3 || Math.random() > s * 0.9) continue;
        const [, lx, lz] = WHEELS[i];
        const p = this._at(lx * 1.05, lz, this.pos.x, this.pos.z, this.yaw, _u);
        fx.smoke.spawn({ x: p.x, y: this.wheelG[i] + 0.25, z: p.z, vx: this.vel.x * 0.15 + (Math.random() - 0.5) * 2, vy: 0.6 + Math.random() * 0.8, vz: this.vel.z * 0.15 + (Math.random() - 0.5) * 2, life: 1.6 + Math.random() * 1.4, size0: 0.7, size1: 3.6 + s * 2, color0: smokeC.tyre, color1: smokeC.tyre1, alpha: 0.42 * s, drag: 1.6, gravity: -0.03 });
      }
    }
    // Nitro and backfire flames from the four tips.
    const flame = sim.nitroOn ? 1 : this.popT > 0 ? 0.6 : 0;
    this.popT = Math.max(0, this.popT - dt);
    if (flame > 0) {
      for (const e of EXHAUST) {
        if (Math.random() > 0.7) continue;
        const p = this.localToWorld(e, _u);
        const f = this.forward(_v);
        fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: this.vel.x - f.x * 9, vy: 0.3, vz: this.vel.z - f.z * 9, life: 0.08 + Math.random() * 0.06, size0: 0.35 * flame, size1: 0.12, color0: sim.nitroOn ? smokeC.nitro : smokeC.flame, alpha: 0.9, drag: 4 });
      }
    }
    // A hurt engine (it sits behind the seats) smokes, then burns.
    const hp = this.health / this.maxHealth;
    if (hp < 0.35 && Math.random() < (0.35 - hp) * 4) {
      const p = this.localToWorld([0, 1.05, 1.0], _u);
      fx.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5), vy: 1.5 + Math.random(), vz: (Math.random() - 0.5), life: 2.5, size0: 0.5, size1: 3, color0: smokeC.dark, color1: smokeC.dark1, alpha: 0.55, drag: 1 });
      if (hp < 0.15) fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 1.5, vz: 0, life: 0.4, size0: 0.8, size1: 0.2, color0: smokeC.flame, alpha: 0.7, drag: 1 });
    }
    // Spray in shallow water.
    if (this.water > 0 && !this.inLava && sp > 5) {
      const p = this._at(0, -2.2, this.pos.x, this.pos.z, this.yaw, _u);
      fx.smoke.spawn({ x: p.x, y: this.pos.y + this.water * 0.9, z: p.z, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 2, vz: (Math.random() - 0.5) * 4, life: 0.7, size0: 0.6, size1: 2, color0: smokeC.tyre, alpha: 0.5, drag: 2, gravity: 0.5 });
    }
  }

  _shifted(up, gear) {
    if (!up || gear < 2 || this.sim.rpm < 6500) return;
    // (A hard upshift: a pop from the exhaust.)
    this.popT = 0.12;
    this.sound?.pop(1);
  }

  _sound(dt) {
    const mgr = this.manager;
    const on = this.alive && (this.occupied || (this.puppet && this.netOcc)) && !this.flooded;
    let gain = 1;
    if (on && !(this === mgr.active)) {
      const ears = mgr.effects?.listener;
      const d = ears ? this.pos.distanceTo(ears) : 0;
      gain = d > 160 ? 0 : 1 / (1 + d / 14);
    }
    if (on && !this.sound) this.sound = new CarSound(mgr.audio);
    const sim = this.sim;
    this.sound?.set(on, sim.rpm, sim.throttle, Math.max(sim.slideR, sim.slideF * 0.7), Math.hypot(sim.u, sim.v), gain, sim.nitroOn);
  }

  // ---------- The player ----------

  onEnter() {
    this.parked = false;
    this.npc = false;
    this.transient = !!this.puppet; // (boarded: kept with the world from now on)
    this.missionGiven = false;
    this.sleepT = 0;
    this.look = { yaw: 0, pitch: -0.12, idle: 9 };
    this.camYawS = this.yaw;
    if (!this.manager.restoring) this.manager.onMessage?.(`${CAR_SPEC.name}: W/S drive, A/D steer, Space handbrake, Shift nitro, R recover, H horn, P / F5 view, , . / radio`);
    carEvents.emit("enter", this, {});
  }

  onExit() {
    this.sound?.stop();
    this.horn = false;
    this.model.setGlass(false);
    const cam = this.manager.cameraRef;
    if (cam && this.manager.player) {
      cam.fov = this.manager.player.fov || cam.fov;
      cam.updateProjectionMatrix();
    }
    this.drift = { pts: 0, t: 0, idle: 0, combo: 1 };
    carEvents.emit("exit", this, {});
  }

  cycleCamera() {
    const m = super.cycleCamera();
    this.model.setGlass(m === "cockpit");
    return m;
  }

  updateCamera(camera, dt) {
    const mgr = this.manager;
    const mode = this.cameraModes[this.cameraMode];
    const sim = this.sim;
    const sp = Math.abs(sim.u);
    const base = mgr.player?.fov || 75;
    const want = base + 16 * clamp(sp / 83, 0, 1.1) + (sim.nitroOn ? 6 : 0) - (mode === "cockpit" ? 4 : 0);
    if (!this.fovNow) this.fovNow = camera.fov;
    this.fovNow += (want - this.fovNow) * Math.min(1, dt * 3);
    if (Math.abs(camera.fov - this.fovNow) > 0.05) {
      camera.fov = this.fovNow;
      camera.updateProjectionMatrix();
    }
    camera.up.set(0, 1, 0);
    // The look round swings back after a moment.
    if (this.look.idle > 1.2) {
      const k = Math.min(1, dt * 2.5);
      this.look.yaw += (0 - this.look.yaw) * k;
      this.look.pitch += (-0.12 - this.look.pitch) * k;
    }
    if (mode === "cockpit" || mode === "bumper") {
      const eye = mode === "cockpit" ? EYE : [0, 0.62, -2.42];
      this.localToWorld(eye, camera.position);
      _e.set(this.pitch, this.yaw, this.roll, "YXZ");
      _q.setFromEuler(_e);
      _qi.setFromEuler(_e.set(this.look.pitch + (mode === "cockpit" ? 0.02 : 0.1), this.look.yaw, 0, "YXZ"));
      camera.quaternion.copy(_q).multiply(_qi);
      this.camYaw = this.yaw + this.look.yaw;
      this.camPitch = this.look.pitch;
      return;
    }
    // Chase: behind, on the car's heading (lagging a little; in a slide
    // partly toward where it goes), the mouse's look on top.
    // (Round 24) Smoothed: the slide's share of the heading eased in and out
    // (it switched on and off with the speed and the wheels in the air: the
    // camera's heading jumped in a drift), the pivot's height on a spring that
    // keeps pace with a climb (a step, a slab, a landing no longer jolt it),
    // the distance pulled in at once by a wall but let out slowly.
    const far = mode === "far chase";
    const slideWant = sp > 4 && !this.air && sim.u > 0 ? clamp(sim.beta, -0.8, 0.8) * 0.45 : 0;
    this._camSlide = (this._camSlide ?? 0) + (slideWant - (this._camSlide ?? 0)) * Math.min(1, dt * 3);
    const heading = this.yaw + this._camSlide;
    const dy = wrapAngle(heading - this.camYawS);
    this.camYawS += dy * Math.min(1, dt * (far ? 3 : 4.5));
    const yaw = this.camYawS + this.look.yaw;
    const pitch = this.look.pitch - (far ? 0.12 : 0.04);
    const dist = (far ? 9.5 : 6.2) + clamp(sp / 83, 0, 1) * 1.2;
    const body = this.drawPos || this.pos;
    const py = body.y + (far ? 1.9 : 1.45);
    if (this._camY === undefined || !(dt > 0) || Math.abs(this._camY - py) > 4) {
      this._camY = py;
      this._camVy = this._camR = 0;
    } else {
      this._camR = (this._camR ?? 0) + (clamp((body.y - (this._camB ?? body.y)) / dt, -40, 40) - (this._camR ?? 0)) * Math.min(1, dt / 0.18);
      const rate = this._camR;
      const W = 9;
      const n = Math.max(1, Math.ceil(dt * W * 2.5));
      for (let i = 0; i < n; i++) {
        const a = W * W * (py - this._camY) + 2 * W * (rate - this._camVy);
        this._camVy += (a * dt) / n;
        this._camY += (this._camVy * dt) / n;
      }
      this._camY = clamp(this._camY, py - 0.8, py + 0.8);
    }
    this._camB = body.y;
    const pivot = _w.set(body.x, this._camY, body.z);
    const cp = Math.cos(pitch);
    const back = _v.set(Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp);
    let d = dist;
    const hit = mgr.world.raycast?.(pivot, back, dist + 0.4, { solidOnly: true });
    if (hit) d = Math.max(1.6, hit.distance - 0.4);
    this._camD = this._camD === undefined || d < this._camD || !(dt > 0) ? d : this._camD + (d - this._camD) * Math.min(1, dt * 2.5);
    camera.position.copy(pivot).addScaledVector(back, this._camD);
    const g = mgr.groundBelow(camera.position.x, camera.position.y + 1, camera.position.z);
    if (camera.position.y < g + 0.6) camera.position.y = g + 0.6;
    camera.quaternion.setFromEuler(_e.set(pitch, yaw, 0, "YXZ"));
    this.camYaw = yaw;
    this.camPitch = pitch;
  }

  hud() {
    const sim = this.sim;
    const gear = sim.gear < 0 ? "R" : String(sim.gear);
    return {
      title: CAR_SPEC.name,
      rows: [
        ["Speed", `${this.kmh} km/h`],
        ["Gear", `${gear} · ${Math.round(sim.rpm / 10) * 10} rpm`],
        ["Nitro", `${Math.round(sim.nitro * 100)}%${sim.nitroOn ? " (on)" : ""}`],
      ],
      bars: [
        { label: "RPM", value: sim.rpm / CAR_SPEC.limiter, hot: sim.rpm > CAR_SPEC.upRpm },
        { label: "Nitro", value: sim.nitro, hot: sim.nitroOn },
      ],
      warning: this.flooded ? "Engine flooded: get out (F) and swim" : this.health / this.maxHealth < 0.2 ? "The engine is on fire: get out (F)!" : this.water > 0 ? "In the water: slow going" : "",
      health: this.health / this.maxHealth,
      help: "W/S drive, A/D steer, Space handbrake, Shift nitro, R recover, H horn, P / F5 view, , . / radio, F get out",
    };
  }

  infoPanel() {
    return {
      title: CAR_SPEC.name,
      stats: [
        ["Body", `${Math.round(this.health)} / ${this.maxHealth}`],
        ["Colour", CAR_COLORS[this.color]?.name || this.color],
        ["Engine", "5.5 litre flat-plane V8, 670 hp at 8,400 rpm (here: 624 N m at 6,300)"],
        ["Gearbox", "8-speed dual-clutch (automatic)"],
        ["0-100 km/h", "about 3 s"],
        ["Top speed", "about 300 km/h"],
        ["Seats", "2 (the passenger online)"],
        ["Model", "RPMRender (Sketchfab, Standard licence)"],
      ],
      controls: [
        ["W / S", "Throttle / brake (S held at a standstill: reverse)"],
        ["A / D", "Steer (less lock at speed; it catches a slide by itself)"],
        ["Space", "Handbrake: throw the tail out into a drift, then steer into it and hold the throttle"],
        ["Shift", "Nitro (fills up again by itself)"],
        ["R", "Back on its wheels"],
        ["H", "Horn"],
        ["P / F5", "Camera: chase, far chase, cockpit, bumper (the mouse looks round)"],
        [". / ,", "Radio: next / previous station track"],
        ["/", "Radio on / off"],
        ["F", "Get out"],
      ],
    };
  }

  // ---------- Hits (an oriented box) ----------

  _boxLocal(origin, dir) {
    _qi.copy(this.q).invert();
    const o = _bo.copy(origin).sub(this.pos).applyQuaternion(_qi);
    o.y -= HALF.y;
    const d = _bd.copy(dir).applyQuaternion(_qi);
    return [o, d];
  }

  _slab(o, d, maxDist, pad) {
    let t0 = 0;
    let t1 = maxDist;
    for (const [oo, dd, hh] of [[o.x, d.x, HALF.x + pad], [o.y, d.y, HALF.y + pad], [o.z, d.z, HALF.z + pad]]) {
      if (Math.abs(dd) < 1e-9) {
        if (oo < -hh || oo > hh) return null;
        continue;
      }
      let a = (-hh - oo) / dd;
      let b = (hh - oo) / dd;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    return t0;
  }

  raycast(origin, dir, maxDist) {
    if (this.pos.distanceTo(origin) - maxDist > this.radius + 3) return null;
    const [o, d] = this._boxLocal(origin, dir);
    return this._slab(o, d, maxDist, 0);
  }

  sweptRaycast(origin, dir, step, pad = 0) {
    if (this.pos.distanceTo(origin) - step > this.radius + 3 + pad) return null;
    const [o, d] = this._boxLocal(origin, dir);
    return this._slab(o, d, step, pad);
  }

  segmentHit(a, b, pad = 0) {
    const len = a.distanceTo(b);
    if (len < 1e-6) return this.hullDistance(a, pad + 1) <= pad;
    return this.sweptRaycast(a, _sb.copy(b).sub(a).divideScalar(len), len, pad) !== null;
  }

  hullDistance(p, max = Infinity) {
    _qi.copy(this.q).invert();
    const o = _u.copy(p).sub(this.pos).applyQuaternion(_qi);
    o.y -= HALF.y;
    const dx = Math.max(0, Math.abs(o.x) - HALF.x);
    const dy = Math.max(0, Math.abs(o.y) - HALF.y);
    const dz = Math.max(0, Math.abs(o.z) - HALF.z);
    return Math.min(max, Math.hypot(dx, dy, dz));
  }

  // ---------- Destroyed ----------

  onDestroyed(cause) {
    if (this.occupied && !this.puppet) this.onExit();
    this.burnT = 0;
    this.removeAt = 30;
    this.sound?.stop();
    this.model.setBurnt(true);
    this.sim.u *= 0.3;
    const fx = this.manager.effects;
    if (fx && !this.puppet) fx.explode(_v.copy(this.pos).setY(this.pos.y + 0.8), { radius: 2, source: "car", visual: 7, carve: false });
    carEvents.emit("destroyed", this, { cause });
  }

  _wreck(dt) {
    this.burnT += dt;
    // (It rolls to a stop, settles on the ground.)
    if (!this.puppet && (Math.abs(this.sim.u) > 0.05 || this.air)) {
      this.sim.u *= Math.max(0, 1 - dt * 2);
      this._surroundings();
      const n = Math.max(1, Math.ceil(dt * 60));
      for (let i = 0; i < n; i++) this._step(dt / n, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    }
    this._draw(dt);
    const fx = this.manager.effects;
    if (!fx || !this.root.visible) return;
    this.fxT -= dt;
    if (this.fxT > 0) return;
    const q = Math.max(0.3, effectsQuality.scale ?? 1);
    this.fxT = (this.burnT < 10 ? 0.06 : 0.18) / q;
    const c = this._smokeC || (this._smokeC = {});
    c.fire ||= new THREE.Color(4.5, 2, 0.6);
    c.s0 ||= new THREE.Color(0.08, 0.075, 0.07);
    c.s1 ||= new THREE.Color(0.3, 0.29, 0.28);
    const p = this.localToWorld([(Math.random() - 0.5) * 1.4, 1.0, (Math.random() - 0.3) * 3], _u);
    if (this.burnT < 14 || Math.random() < 0.4) fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 2 + Math.random() * 2, vz: 0, life: 0.6, size0: 1.6, size1: 0.6, color0: c.fire, alpha: 0.6, drag: 1 });
    fx.smoke.spawn({ x: p.x, y: p.y + 0.5, z: p.z, vx: (Math.random() - 0.5) * 0.6, vy: 2.2 + Math.random(), vz: (Math.random() - 0.5) * 0.6, life: 5 + Math.random() * 3, size0: 1.2, size1: 7, color0: c.s0, color1: c.s1, alpha: 0.65, drag: 0.4 });
  }

  // ---------- Online (js/net/vehicles.js) ----------

  netState(s) {
    const sim = this.sim;
    s.y = Math.round(this.yaw * 1000) / 1000;
    s.pr = [Math.round(this.pitch * 1000) / 1000, Math.round(this.roll * 1000) / 1000];
    s.st = Math.round(sim.delta * 100) / 100;
    s.rp = Math.round(sim.rpm / 10) * 10;
    s.k = this.color;
    // (Discrete: a string, never blended between two states.)
    const flags = (sim.braking > 0.1 ? 1 : 0) | (sim.handbrake ? 2 : 0) | (sim.nitroOn ? 4 : 0) | (this.air ? 8 : 0) | (this.horn ? 16 : 0);
    s.cd = `${sim.gear},${flags},${Math.round(sim.slideF * 10)},${Math.round(sim.slideR * 10)},${Math.round(sim.throttle * 10)}`;
  }

  netPuppet(st, dt) {
    const sim = this.sim;
    if (st) {
      if (Number.isFinite(st.y)) this.yaw = st.y;
      if (Array.isArray(st.pr)) {
        this.pitch = st.pr[0];
        this.roll = st.pr[1];
      }
      if (Number.isFinite(st.st)) sim.delta = st.st;
      if (Number.isFinite(st.rp)) sim.rpm = st.rp;
      if (typeof st.k === "string" && CAR_COLORS[st.k] && st.k !== this.color) {
        this.color = st.k;
        this.model.setColor(st.k);
      }
      if (typeof st.cd === "string") {
        const [g, f, sf, sr, th] = st.cd.split(",").map(Number);
        if (Number.isFinite(g)) sim.gear = g;
        sim.braking = f & 1 ? 1 : 0;
        sim.handbrake = !!(f & 2);
        sim.nitroOn = !!(f & 4);
        this.air = !!(f & 8);
        if (!!(f & 16) !== this.horn) {
          this.horn = !!(f & 16);
          if (!this.sound && this.horn) this.sound = new CarSound(this.manager.audio);
          this.sound?.horn(this.horn);
        }
        sim.slideF = (sf || 0) / 10;
        sim.slideR = (sr || 0) / 10;
        sim.throttle = (th || 0) / 10;
      }
      // Its speed along and across its heading, from its velocity.
      const c = Math.cos(this.yaw);
      const s = Math.sin(this.yaw);
      sim.u = this.vel.x * -s + this.vel.z * -c;
      sim.v = this.vel.x * -c + this.vel.z * s;
      sim.wheelSpinF += (sim.u / WHEEL_R) * dt;
      sim.wheelSpinR += (sim.handbrake ? 0 : sim.u / WHEEL_R) * dt;
    }
    this.time += dt;
    if (!this.alive) {
      if (this.burnT < 0) {
        this.burnT = 0;
        this.model.setBurnt(true);
        this.sound?.stop();
      }
      this._wreck(dt);
      return;
    }
    // (The ground under its wheels, for the body and the skid marks.)
    this.gF = this.gR = this.pos.y + 0.3;
    this._wheelGround(this.pos.x, this.pos.z, this.yaw, this.wheelG);
    this.gF = (this.wheelG[0] + this.wheelG[1]) / 2;
    this.gR = (this.wheelG[2] + this.wheelG[3]) / 2;
    this.root.position.copy(this.pos);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    this.q.setFromEuler(this.root.rotation);
    const night = this.manager.night ?? 0;
    this.model.pose(sim.delta, sim.wheelSpinF, sim.wheelSpinR, this.wheelDrop, sim.braking || (sim.handbrake ? 0.6 : 0), this.netOcc && night > 0.35 ? 1 : 0, sim.gear < 0);
    this.model.setNight(night);
    const cam = this.manager.cameraRef;
    if (cam) this.model.setDistance(cam.position.distanceTo(this.pos));
    this._effects(dt);
    this._sound(dt);
  }

  serialize() {
    const data = { ...super.serialize(), color: this.color, yaw: Math.round(this.yaw * 1000) / 1000 };
    if (this.maxHealth !== 320) data.maxHealth = this.maxHealth;
    if (this.missionCar) data.missionCar = true;
    return data;
  }

  dispose() {
    super.dispose();
    this.sound?.stop();
    this.model.dispose();
  }
}

VehicleManager.register("car", Car);
// Creative's summons: "corvette" (the colour picked in the pause menu, or
// any), and one per colour ("corvette_red"...).
VehicleManager.registerSummon("corvette", { type: "car", alt: 0, data: (mgr) => ({ color: mgr.carColorPick && CAR_COLORS[mgr.carColorPick] ? mgr.carColorPick : randomCarColor() }) });
for (const k of CAR_COLOR_KEYS) VehicleManager.registerSummon(`corvette_${k}`, { type: "car", alt: 0, data: () => ({ color: k }) });
