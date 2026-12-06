// (Round 23) Nori, the companion: her box model and its rig.
//
// A blocky girl in the game's own style but finer than a creature: every
// box has its own texel density (4 texels a model pixel on the face and the
// hair, 2 on the clothes, where the other creatures have 2), painted pixel
// by pixel in code into one atlas, as js/mob-models.js does. Long black hair
// in layers (a cap, a crown, a fringe of strands, side locks, a back panel
// and a long fall down the back with ragged tips) with a dark-blue sheen and
// a shine ring; a pale anime face (big eyes, lashes, a small smile, blush);
// a white short-sleeved collared shirt with a black ribbon bow; black shorts
// with a belt; a band of skin, black thigh-high socks and black shoes. She
// has elbows and knees (to sit, kneel, hug and wave) and overlays on the face
// for blinking, laughing (^ ^), wincing (> <) and an open mouth.
//
// createCompanionModel() returns what js/mob-models.js createMobModel does
// ({ root, tilt, parts, meshes, scale, animate }) plus `rig`: the poses
// (stand, lean, hood, wave, ground, windshield, sit, piggy, shy, faint...)
// blended smoothly, with the walk and run cycles, breathing, blinking, hair
// sway, the head turned toward a point, and gestures on top (js/companion.js
// drives it every frame).
import * as THREE from "three";
import { createEntityMaterial } from "./shaders.js";

const PX = 1 / 16;
const FACES = ["top", "bottom", "right", "front", "left", "back"];

// ---------- Colours ----------
const C = {
  skin: [248, 232, 224],
  skinShade: [234, 212, 204],
  skinDeep: [214, 186, 180],
  blush: [246, 170, 178],
  lip: [196, 96, 108],
  mouth: [120, 40, 56],
  tongue: [232, 120, 136],
  lash: [26, 20, 30],
  brow: [44, 36, 48],
  white: [252, 252, 254],
  irisDark: [34, 36, 92],
  iris: [62, 82, 170],
  irisLight: [128, 158, 232],
  pupil: [16, 16, 40],
  shirt: [242, 242, 240],
  shirtShade: [222, 224, 230],
  shirtDeep: [196, 200, 210],
  button: [206, 208, 214],
  black: [24, 24, 28],
  blackLift: [42, 42, 50],
  blackSeam: [56, 56, 66],
  sock: [17, 17, 21],
  sockKnit: [27, 27, 33],
  shoe: [12, 12, 14],
  shoeShine: [70, 72, 82],
  sole: [44, 44, 48],
  buckle: [214, 216, 222],
  ribbon: [16, 16, 20],
  ribbonShine: [64, 64, 78],
  // Hair: near-black with a dark-blue sheen.
  h0: [10, 10, 16],
  h1: [22, 23, 36],
  h2: [34, 40, 72],
  h3: [52, 68, 126],
  h4: [92, 116, 190],
};

function hash(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
const grain = (c, x, y, s, amt) => shade(c, 1 + (hash(x, y, s) - 0.5) * amt);

// ---------- The atlas ----------

class Atlas {
  constructor(width = 512) {
    this.W = width;
    this.x = 0;
    this.y = 0;
    this.rowH = 0;
  }
  alloc(w, h, d, ts) {
    const W = Math.round(w * ts);
    const H = Math.round(h * ts);
    const D = Math.max(1, Math.round(d * ts));
    const rw = 2 * (W + D);
    const rh = H + D;
    if (this.x + rw > this.W) {
      this.x = 0;
      this.y += this.rowH;
      this.rowH = 0;
    }
    const r = { u: this.x, v: this.y, W, H, D };
    this.x += rw + 1;
    this.rowH = Math.max(this.rowH, rh + 1);
    return r;
  }
  finish() {
    let H = 64;
    while (H < this.y + this.rowH) H *= 2;
    this.H = H;
    this.data = new Uint8ClampedArray(this.W * H * 4);
  }
  rect(r, face) {
    const { u, v, W, H, D } = r;
    switch (face) {
      case "top": return { x: u + D, y: v, w: W, h: D };
      case "bottom": return { x: u + D + W, y: v, w: W, h: D };
      case "right": return { x: u, y: v + D, w: D, h: H };
      case "front": return { x: u + D, y: v + D, w: W, h: H };
      case "left": return { x: u + D + W, y: v + D, w: D, h: H };
      default: return { x: u + 2 * D + W, y: v + D, w: W, h: H };
    }
  }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = (y * this.W + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = 255;
  }
  texture() {
    const canvas = document.createElement("canvas");
    canvas.width = this.W;
    canvas.height = this.H;
    canvas.getContext("2d").putImageData(new ImageData(this.data, this.W, this.H), 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestMipmapLinearFilter;
    t.generateMipmaps = true;
    return t;
  }
}

// ---------- The parts ----------
// Joints: pivot relative to the parent joint's pivot (model px; the model
// faces +Z, her left hand on +X, the root at her feet). Boxes: size and
// `from` (min corner) relative to the joint's pivot, texel density ts,
// a painter, and `toggle` for the face overlays (a mesh of their own).

const JOINTS = [
  { name: "pelvis", parent: null, pivot: [0, 12, 0] },
  { name: "thL", parent: "pelvis", pivot: [1.875, 0, 0] },
  { name: "thR", parent: "pelvis", pivot: [-1.875, 0, 0] },
  { name: "shL", parent: "thL", pivot: [0, -6, 0] },
  { name: "shR", parent: "thR", pivot: [0, -6, 0] },
  { name: "torso", parent: "pelvis", pivot: [0, 2.5, 0] },
  { name: "head", parent: "torso", pivot: [0, 9.5, 0] },
  { name: "hair", parent: "torso", pivot: [0, 9.75, -1.75] },
  { name: "uaL", parent: "torso", pivot: [5.25, 8.5, 0] },
  { name: "uaR", parent: "torso", pivot: [-5.25, 8.5, 0] },
  { name: "faL", parent: "uaL", pivot: [0, -5.5, 0] },
  { name: "faR", parent: "uaR", pivot: [0, -5.5, 0] },
];

// Absolute rest-pose pivot of every joint (px), for the painters.
const ABS = {};
for (const j of JOINTS) {
  const p = j.parent ? ABS[j.parent] : [0, 0, 0];
  ABS[j.name] = [p[0] + j.pivot[0], p[1] + j.pivot[1], p[2] + j.pivot[2]];
}

const HAIR_STRANDS = [
  // x0, x1, bottom y (head px; the fringe's base ends at 6)
  [-4.25, -3.0, 2.75],
  [-3.0, -1.75, 5.0],
  [-1.75, -0.75, 4.5],
  [-0.75, 0.25, 5.25],
  [0.25, 1.5, 4.75],
  [1.5, 3.0, 5.0],
  [3.0, 4.25, 2.5],
];
const HAIR_TIPS = [
  // x0, x1, length below the long hair's bottom (px)
  [-4.25, -2.25, 1.75],
  [-2.25, -0.25, 3.0],
  [-0.25, 1.75, 1.25],
  [1.75, 4.25, 2.5],
];

function boxesOf() {
  const B = [];
  const box = (joint, id, size, from, ts, paint, extra = {}) => B.push({ joint, id, size, from, ts, paint, ...extra });
  // Hips: the shorts' seat and the belt.
  box("pelvis", "hips", [7.5, 4, 4], [-3.75, -1, -2], 2, paintHips);
  // Legs: thighs with the shorts' legs over their tops, shins, shoes.
  for (const s of ["L", "R"]) {
    box(`th${s}`, `thigh${s}`, [3.5, 6, 3.5], [-1.75, -6, -1.75], 2, paintThigh);
    box(`th${s}`, `shorts${s}`, [4, 3, 4], [-2, -3, -2], 2, paintShortsLeg);
    box(`sh${s}`, `shin${s}`, [3.5, 6, 3.5], [-1.75, -5.5, -1.75], 2, paintShin);
    box(`sh${s}`, `shoe${s}`, [4, 1.5, 4.5], [-2, -6, -2], 2, paintShoe);
  }
  // The body: the waist, the chest (a little fuller at the front), the
  // collar, the ribbon bow.
  box("torso", "waist", [7, 4.5, 3.5], [-3.5, 0, -1.75], 2, paintWaist);
  box("torso", "chest", [7.5, 5, 4], [-3.75, 4.5, -1.75], 2, paintChest);
  box("torso", "collar", [5, 1, 4.5], [-2.5, 9, -2], 4, paintCollar);
  box("torso", "bowKnot", [1, 1, 0.5], [-0.5, 8, 2.25], 4, paintRibbon);
  box("torso", "bowLoopR", [1.25, 1, 0.5], [-1.75, 8, 2.2], 4, paintRibbon);
  box("torso", "bowLoopL", [1.25, 1, 0.5], [0.5, 8, 2.2], 4, paintRibbon);
  box("torso", "bowTailR", [0.5, 2.5, 0.25], [-0.75, 5.75, 2.3], 4, paintRibbon);
  box("torso", "bowTailL", [0.5, 2.25, 0.25], [0.25, 6.0, 2.3], 4, paintRibbon);
  // Arms: the upper arm under a short sleeve, the forearm and hand.
  for (const s of ["L", "R"]) {
    box(`ua${s}`, `arm${s}`, [3, 5.5, 3], [-1.5, -5.5, -1.5], 2, paintUpperArm);
    box(`ua${s}`, `sleeve${s}`, [3.5, 3, 3.5], [-1.75, -2.75, -1.75], 2, paintSleeve);
    box(`fa${s}`, `fore${s}`, [2.75, 5.5, 2.75], [-1.375, -5, -1.375], 4, paintForearm);
  }
  // The head and the face.
  box("head", "head", [8, 8, 8], [-4, 0, -4], 4, paintHead);
  // Face overlays (shown one at a time): eyes shut (a blink), laughing
  // eyes (^ ^), a wince (> <); the mouth open.
  box("head", "lidBlink", [6.5, 3, 0.25], [-3.25, 2.0, 3.875], 4, (f, x, y, w, h) => paintLids(f, x, y, w, h, "blink"), { toggle: "blink" });
  box("head", "lidHappy", [6.5, 3, 0.25], [-3.25, 2.0, 3.875], 4, (f, x, y, w, h) => paintLids(f, x, y, w, h, "happy"), { toggle: "happy" });
  box("head", "lidSqueeze", [6.5, 3, 0.25], [-3.25, 2.0, 3.875], 4, (f, x, y, w, h) => paintLids(f, x, y, w, h, "squeeze"), { toggle: "squeeze" });
  box("head", "mouthOpen", [2, 1.5, 0.25], [-1, 0.5, 3.875], 4, paintMouthOpen, { toggle: "mouth" });
  // Hair on the head: a cap, a crown on it, the back over the nape, the
  // sides, locks in front of the ears, the fringe and its strands.
  box("head", "hairCap", [9, 2.5, 9], [-4.5, 6.25, -4.5], 4, paintHair);
  box("head", "hairCrown", [7.5, 0.75, 7.5], [-3.75, 8.75, -4.0], 4, paintHair);
  box("head", "hairBackUp", [9, 8.25, 1.25], [-4.5, -1.75, -5.25], 4, paintHair);
  box("head", "hairSideL", [1.25, 9.25, 8.5], [3.75, -2.75, -4.75], 4, paintHair);
  box("head", "hairSideR", [1.25, 9.25, 8.5], [-5.0, -2.75, -4.75], 4, paintHair);
  box("head", "hairLockL", [1.5, 8.5, 1.25], [2.75, -3.25, 3.0], 4, paintHair);
  box("head", "hairLockR", [1.5, 8.5, 1.25], [-4.25, -3.25, 3.0], 4, paintHair);
  box("head", "hairFringe", [8.5, 1.5, 1.0], [-4.25, 6.0, 3.875], 4, paintHair);
  HAIR_STRANDS.forEach(([x0, x1, y0], i) => box("head", `hairStrand${i}`, [x1 - x0, 6.0 - y0, 0.75], [x0, y0, 3.95 + (i % 2) * 0.1], 4, paintHair));
  // The long hair down the back (it sways): a layer over its top, the main
  // fall, ragged tips at the bottom.
  box("hair", "hairLongTop", [9, 6.5, 0.75], [-4.5, -6.25, -3.0], 4, paintHair);
  box("hair", "hairLong", [8.5, 12.25, 2.25], [-4.25, -12.25, -2.5], 4, paintHair);
  HAIR_TIPS.forEach(([x0, x1, len], i) => box("hair", `hairTip${i}`, [x1 - x0, len, 1.5], [x0, -12.25 - len, -2.0], 4, paintHair));
  return B;
}

// ---------- Painters ----------
// fn(face, fx, fy, fw, fh, P): fx 0 is the left edge seen from outside
// (the front face's -X side), fy 0 the top (the top face's back edge); P the
// texel's rest-pose model position (px).

function paintHair(face, x, y, w, h, P) {
  // Strands run down; across them a coordinate round the head (texels).
  const across = face === "left" || face === "right" ? P.z + (face === "left" ? 40 : 80) : P.x;
  const c4 = (across + 8) * 4;
  // Chunky strands 5 or 7 texels wide (by a hash per pair), a soft dark line between.
  const pair = Math.floor(c4 / 12);
  const split = hash(pair, 3, 907) < 0.5 ? 5 : 7;
  const off = c4 - pair * 12;
  const id = pair * 2 + (off >= split ? 1 : 0);
  const inS = off >= split ? off - split : off;
  const wS = off >= split ? 12 - split : split;
  const edge = inS < 1 && hash(id, 5, 909) < 0.75;
  const tone = hash(id, 7, 911);
  let c = mix(C.h1, C.h2, 0.15 + tone * 0.45);
  // A chunk lit on its left, in shade on its right.
  if (inS >= 1 && inS < 2) c = mix(c, C.h2, 0.35);
  if (inS >= wS - 1) c = mix(c, C.h0, 0.35);
  if (edge) c = mix(C.h0, C.h1, 0.55);
  // The shine ring: staggered bright blocks round the crown and once more on the long hair.
  const ringY = P.y > 24.5 ? 29.0 + (hash(id, 1, 913) - 0.5) * 1.1 : 17.5 + (hash(id, 2, 917) - 0.5) * 1.4;
  const dy = Math.abs(P.y - ringY);
  if (face !== "bottom" && face !== "top" && !edge) {
    if (dy < 0.55 && inS >= 1 && inS < wS - 1 && hash(id, 9, 919) > 0.2) c = mix(C.h3, C.h4, (0.55 - dy) * (0.6 + hash(id, 4, 923)));
    else if (dy < 1.2) c = mix(c, C.h3, 0.4 * (1.2 - dy));
  }
  // The top: strands from a parting down the middle, a sheen on the crown.
  if (face === "top") {
    if (Math.abs(P.x) < 0.3) c = C.h0;
    else if (Math.abs(P.z + 0.5) < 2.0 && hash(Math.floor(P.x * 1.5), Math.floor(P.z * 0.7), 931) > 0.5) c = mix(c, C.h3, 0.5);
  }
  if (face === "bottom") c = shade(C.h1, 0.8);
  // Darker toward the ends.
  if (P.y < 12.5) c = shade(c, 0.82);
  return grain(c, x, y, 937, 0.06);
}

function paintHead(face, x, y, w, h, P) {
  if (face === "top" || face === "back") return grain(C.h1, x, y, 941, 0.1);
  if (face === "bottom") return C.skinShade;
  if (face !== "front") {
    // The sides (under the hair): skin, the hair above.
    if (y < 10) return C.h1;
    return grain(C.skin, x, y, 943, 0.03);
  }
  // The face: 32 x 32 texels.
  if (y < 9) return C.h1; // (under the fringe)
  let c = grain(C.skin, x, y, 947, 0.025);
  // A soft shadow under the fringe and down the sides.
  if (y < 12) c = mix(C.skinShade, C.h2, 0.3);
  else if (y < 13) c = mix(c, C.skinShade, 0.6);
  if (x < 2 || x > 29) c = mix(c, C.skinShade, 0.5);
  // Eyebrows (thin, mostly under the fringe).
  if (y === 10 && ((x >= 6 && x <= 11) || (x >= 20 && x <= 25))) c = C.brow;
  // The eyes: 9 wide, 10 tall, big irises.
  for (const [ex, flip] of [[5, false], [18, true]]) {
    const lx = flip ? 8 - (x - ex) : x - ex; // 0 at the eye's outer corner
    const ly = y - 13;
    if (lx < -1 || lx > 8 || ly < -1 || ly > 9) continue;
    // The lash line: thick on top, a wing at the outer corner.
    if (ly === -1 && lx >= -1 && lx <= 1) c = C.lash;
    else if (ly === 0 && lx >= -1 && lx <= 8) c = C.lash;
    else if (ly === 1 && lx >= 0 && lx <= 8) c = lx === 8 ? mix(C.lash, C.skin, 0.4) : C.lash;
    else if (ly >= 2 && ly <= 8 && lx >= 0 && lx <= 8) {
      // White at the corners, the iris across the middle.
      const inIris = lx >= 1 && lx <= 7 && !(ly === 8 && (lx === 1 || lx === 7));
      if (!inIris) c = lx === 0 && ly < 5 ? C.lash : lx === 0 ? mix(C.white, C.skinShade, 0.3) : C.white;
      else {
        const k = (ly - 2) / 6;
        c = k < 0.35 ? C.irisDark : k < 0.7 ? C.iris : mix(C.iris, C.irisLight, (k - 0.6) * 2);
        if (lx >= 3 && lx <= 5 && ly >= 4 && ly <= 6) c = C.pupil;
        // Highlights: a big one up toward the outer side, a small one low.
        if ((lx === 2 || lx === 3) && (ly === 3 || ly === 4)) c = C.white;
        if (lx === 6 && ly === 7) c = [230, 236, 255];
        if (lx === 5 && ly === 2) c = mix(C.irisDark, C.iris, 0.5);
      }
    } else if (ly === 9 && lx >= 1 && lx <= 7) c = mix(C.skin, C.lash, lx === 7 ? 0.65 : 0.25);
  }
  // Blush: soft pink with a few darker strokes.
  for (const bx of [5, 21]) {
    if (y >= 23 && y <= 24 && x >= bx && x <= bx + 5) {
      c = mix(c, C.blush, y === 23 ? 0.45 : 0.3);
      if (y === 23 && (x - bx) % 2 === 1) c = mix(c, C.blush, 0.5);
    }
  }
  // The nose: a single shadow texel.
  if (y === 22 && x === 16) c = C.skinDeep;
  // A small smile.
  if (y === 27 && x >= 15 && x <= 16) c = C.lip;
  if (y === 26 && (x === 14 || x === 17)) c = mix(C.lip, C.skin, 0.3);
  return c;
}

function paintLids(face, x, y, w, h, kind) {
  let c = grain(C.skin, x, y, 951, 0.02);
  if (face !== "front") return c;
  // 26 x 12 texels over both eyes (texel 0 at x = -3.25, the eye pairs at 2-10 and 15-23).
  for (const [ex, flip] of [[2, false], [15, true]]) {
    const lx = flip ? 8 - (x - ex) : x - ex;
    if (lx < -1 || lx > 9) continue;
    if (kind === "blink") {
      // A shut eye: a lash curve, low in the middle, a little wing.
      const yy = 6 + (lx >= 2 && lx <= 6 ? 1 : 0);
      if (y === yy && lx >= -1 && lx <= 8) c = C.lash;
      if (y === yy + 1 && lx >= 1 && lx <= 7) c = mix(C.lash, C.skin, 0.5);
      if (y === yy - 1 && lx === -1) c = C.lash;
    } else if (kind === "happy") {
      // ^ : up in the middle.
      const d = Math.abs(lx - 4);
      if (lx >= 0 && lx <= 8 && y === 4 + Math.round(d * 0.75)) c = C.lash;
      if (lx >= 0 && lx <= 8 && y === 5 + Math.round(d * 0.75)) c = mix(C.lash, C.skin, 0.4);
    } else {
      // > < : pointing in.
      const d = Math.abs(y - 6);
      const tip = 6 - d;
      if ((flip ? lx === 8 - tip : lx === tip) || (flip ? lx === 9 - tip : lx === tip + 1)) c = y > 2 && y < 10 ? C.lash : c;
    }
  }
  if (y >= 10 && ((x >= 2 && x <= 8) || (x >= 17 && x <= 23))) c = mix(c, C.blush, 0.5);
  return c;
}

function paintMouthOpen(face, x, y, w, h) {
  // 8 x 6: an open laughing mouth, wider at the top.
  if (face !== "front") return C.skin;
  const half = y <= 1 ? 3 : y <= 3 ? 2.5 : 1.5;
  const dx = Math.abs(x - 3.5);
  if (dx > half || y > 4) return C.skin;
  if (y === 0) return C.lip;
  if (y >= 3) return C.tongue;
  return C.mouth;
}

function cloth(base, deep, x, y, s, amt = 0.05) {
  return grain(hash(x >> 1, y >> 2, s) > 0.82 ? mix(base, deep, 0.4) : base, x, y, s + 1, amt);
}

function paintHips(face, x, y, w, h, P) {
  // 15 x 8 front: the belt on the top two rows, the shorts below.
  let c = cloth(C.black, C.blackLift, x, y, 961);
  if (y <= 1) {
    c = grain(C.black, x, y, 962, 0.04);
    if (y === 0) c = mix(c, C.blackLift, 0.4);
    // A loop either side and the buckle.
    if (face === "front" && (x === 2 || x === 12)) c = C.blackSeam;
    if (face === "front" && x >= 6 && x <= 8) c = x === 7 && y === 1 ? C.black : C.buckle;
    if (face === "back" && x === 7) c = C.blackSeam;
  } else {
    if (face === "front") {
      if (x === 7 && y >= 2) c = C.blackSeam; // the fly
      if ((x === 2 || x === 12) && y >= 2 && y <= 4) c = C.blackSeam; // pockets
    }
    if (face === "back" && (x === 4 || x === 10) && y === 3) c = C.blackSeam;
  }
  if (face === "top") return C.black;
  if (face === "bottom") return C.blackLift;
  return c;
}

function paintShortsLeg(face, x, y, w, h) {
  if (face === "top" || face === "bottom") return C.black;
  let c = cloth(C.black, C.blackLift, x, y, 965);
  if (y === h - 1) c = C.blackSeam; // the hem
  if ((face === "right" || face === "left") && x === Math.floor(w / 2)) c = mix(c, C.blackSeam, 0.6); // side seam
  return c;
}

function paintThigh(face, x, y, w, h) {
  // 12 rows: under the shorts (0-5), skin (6-8), the sock's band (9), the sock.
  if (face === "top") return C.black;
  if (y <= 5) return C.black;
  if (y <= 8) return grain(y === 8 ? C.skinShade : C.skin, x, y, 967, 0.03);
  if (y === 9) return grain(C.sockKnit, x, y, 968, 0.06);
  return grain(x % 2 ? C.sock : C.sockKnit, x, y, 969, 0.05);
}

function paintShin(face, x, y, w, h) {
  let c = grain(x % 2 ? C.sock : C.sockKnit, x, y, 971, 0.05);
  if (face === "front" && y <= 1) c = mix(c, C.blackLift, 0.5); // the knee
  return c;
}

function paintShoe(face, x, y, w, h) {
  if (face === "bottom") return C.sole;
  let c = grain(C.shoe, x, y, 973, 0.06);
  if (face !== "top" && y === h - 1) c = C.sole;
  if (face === "top" && y >= h - 3 && (x === 3 || x === 4)) c = C.shoeShine; // a strap
  if (face === "front" && y === 0 && x >= 2 && x <= 5) c = mix(C.shoe, C.shoeShine, 0.6);
  return c;
}

function paintWaist(face, x, y, w, h) {
  // 14 x 9 front.
  let c = cloth(C.shirt, C.shirtShade, x, y, 975, 0.03);
  if (face === "left" || face === "right") c = mix(c, C.shirtShade, 0.6);
  if (face === "front") {
    if (x === 7) c = C.shirtShade; // the placket
    if (x === 6 && (y === 2 || y === 6)) c = C.button;
    if (y >= h - 2) c = mix(c, C.shirtDeep, 0.35); // tucked in
    if (y <= 1 && x !== 7) c = mix(c, C.shirtShade, 0.5); // under the chest
  }
  if (face === "back" && (x === 3 || x === 10)) c = mix(c, C.shirtShade, 0.5);
  if (face === "bottom") return C.shirtDeep;
  return c;
}

function paintChest(face, x, y, w, h) {
  // 15 x 10 front.
  let c = cloth(C.shirt, C.shirtShade, x, y, 977, 0.03);
  if (face === "left" || face === "right") c = mix(c, C.shirtShade, 0.6);
  if (face === "front") {
    if (x === 7) c = C.shirtShade;
    if (x === 6 && y === 6) c = C.button;
    // A soft fold under the chest and at the armpits.
    if (y === h - 1) c = mix(c, C.shirtShade, 0.7);
    if ((x === 0 || x === w - 1) && y > 3) c = mix(c, C.shirtShade, 0.5);
    // The collar's points either side of the bow.
    if (y <= 2 && x >= 4 && x <= 10 && Math.abs(x - 7) >= 1 + y) c = mix(C.white, C.shirtShade, y === 2 ? 0.6 : 0.2);
  }
  if (face === "top") return mix(C.shirt, C.shirtShade, 0.3);
  if (face === "bottom") return C.shirtDeep;
  return c;
}

function paintCollar(face, x, y, w, h) {
  if (face === "top") {
    // A ring: the neck inside (skin).
    const cx = (w - 1) / 2;
    if (Math.abs(x - cx) < w * 0.3 && y > 2 && y < h - 2) return C.skinShade;
    return C.white;
  }
  if (face === "front") return y === h - 1 ? C.shirtShade : C.white;
  return mix(C.white, C.shirtShade, 0.3);
}

function paintRibbon(face, x, y, w, h) {
  let c = grain(C.ribbon, x, y, 981, 0.1);
  if (face === "front" && y === 0) c = mix(C.ribbon, C.ribbonShine, 0.7);
  return c;
}

function paintUpperArm(face, x, y, w, h) {
  if (face === "bottom") return C.skinShade;
  return grain(y < 6 ? C.shirtShade : C.skin, x, y, 983, 0.03);
}

function paintSleeve(face, x, y, w, h) {
  if (face === "bottom") return C.shirtDeep;
  let c = cloth(C.shirt, C.shirtShade, x, y, 985, 0.03);
  if (y === h - 1) c = C.shirtShade; // the hem
  if (face === "back" || face === "right") c = mix(c, C.shirtShade, 0.25);
  return c;
}

function paintForearm(face, x, y, w, h) {
  // 22 rows: the forearm, the hand (the last 7) with fingers.
  let c = grain(C.skin, x, y, 987, 0.03);
  if (y >= h - 7) {
    c = mix(C.skin, C.skinShade, 0.2);
    if (y >= h - 4 && x % 3 === 2 && face !== "top") c = C.skinShade;
    if (y === h - 7 && face === "front") c = C.skinShade;
  }
  if (face === "bottom") return C.skinShade;
  return c;
}

// ---------- Geometry ----------

function boxGeometry(atlas, b) {
  const [w, h, d] = b.size;
  const [fx0, fy0, fz0] = b.from;
  const x0 = fx0 * PX;
  const y0 = fy0 * PX;
  const z0 = fz0 * PX;
  const x1 = (fx0 + w) * PX;
  const y1 = (fy0 + h) * PX;
  const z1 = (fz0 + d) * PX;
  const faces = {
    front: { n: [0, 0, 1], v: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
    back: { n: [0, 0, -1], v: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
    right: { n: [1, 0, 0], v: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]] },
    left: { n: [-1, 0, 0], v: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
    top: { n: [0, 1, 0], v: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]] },
    bottom: { n: [0, -1, 0], v: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
  };
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const e = 0.02;
  for (const [name, f] of Object.entries(faces)) {
    const r = atlas.rect(b.region, name);
    const u0 = (r.x + e) / atlas.W;
    const u1 = (r.x + r.w - e) / atlas.W;
    const vt = 1 - (r.y + e) / atlas.H;
    const vb = 1 - (r.y + r.h - e) / atlas.H;
    const uvs = name === "bottom" ? [[u0, vt], [u1, vt], [u1, vb], [u0, vb]] : [[u0, vb], [u1, vb], [u1, vt], [u0, vt]];
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      pos.push(...f.v[i]);
      nor.push(...f.n);
      uv.push(...uvs[i]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos, nor, uv, idx };
}

function mergeParts(list) {
  const g = new THREE.BufferGeometry();
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (const p of list) {
    const base = pos.length / 3;
    pos.push(...p.pos);
    nor.push(...p.nor);
    uv.push(...p.uv);
    for (const i of p.idx) idx.push(i + base);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// The texel's rest-pose model position (px) on face `face` of box b.
function texelPos(b, face, fx, fy, r) {
  const ts = b.ts;
  const [w, h, d] = b.size;
  const [ox, oy, oz] = b.from;
  const a = ABS[b.joint];
  let x;
  let y;
  let z;
  const u = (fx + 0.5) / ts;
  const v = (fy + 0.5) / ts;
  switch (face) {
    case "front": x = ox + u; y = oy + h - v; z = oz + d; break;
    case "back": x = ox + w - u; y = oy + h - v; z = oz; break;
    case "right": x = ox + w; y = oy + h - v; z = oz + d - u; break;
    case "left": x = ox; y = oy + h - v; z = oz + u; break;
    case "top": x = ox + u; y = oy + h; z = oz + v; break;
    default: x = ox + u; y = oy; z = oz + v; break;
  }
  return { x: x + a[0], y: y + a[1], z: z + a[2] };
}

let built = null;
function build() {
  if (built) return built;
  const atlas = new Atlas(512);
  const boxes = boxesOf();
  for (const b of boxes) b.region = atlas.alloc(b.size[0], b.size[1], b.size[2], b.ts);
  atlas.finish();
  for (const b of boxes) {
    for (const face of FACES) {
      const r = atlas.rect(b.region, face);
      for (let fy = 0; fy < r.h; fy++) {
        for (let fx = 0; fx < r.w; fx++) {
          const c = b.paint(face, fx, fy, r.w, r.h, texelPos(b, face, fx, fy, r));
          if (c) atlas.set(r.x + fx, r.y + fy, c);
        }
      }
    }
  }
  const texture = atlas.texture();
  const material = createEntityMaterial("map", texture);
  // One geometry per joint (its boxes merged), one per overlay.
  const byJoint = {};
  const toggles = {};
  for (const b of boxes) {
    const g = boxGeometry(atlas, b);
    if (b.toggle) toggles[b.toggle] = { joint: b.joint, geometry: mergeParts([g]) };
    else (byJoint[b.joint] ||= []).push(g);
  }
  const geometries = {};
  for (const [j, list] of Object.entries(byJoint)) geometries[j] = mergeParts(list);
  built = { atlas, texture, material, geometries, toggles };
  return built;
}

// The atlas as a canvas (tests, a model viewer).
export function companionSkinCanvas() {
  const { atlas } = build();
  const canvas = document.createElement("canvas");
  canvas.width = atlas.W;
  canvas.height = atlas.H;
  canvas.getContext("2d").putImageData(new ImageData(atlas.data, atlas.W, atlas.H), 0, 0);
  return canvas;
}

// ---------- Poses ----------
// Each pose: joint angles (radians; x forward is negative for a hanging
// limb, a raised arm is near -PI; z out to her left is positive for the left
// arm) and the pelvis's height (px above the root: 12 standing; about 1 when
// the root is the seat she sits on). `loco`: the walk and run cycles apply.
// `tilt`: the whole body turned about the root (lean, lie back).

const POSES = {
  stand: { loco: true, "uaL.z": 0.1, "uaR.z": -0.1, "faL.x": -0.12, "faR.x": -0.12 },
  // Hip-shot, one hand on the hip, the other loose: leaning back on a car's side.
  lean: {
    "tilt.x": -0.17, pelvisY: 12, "pelvis.z": 0.05, "pelvis.y": 0.08,
    "torso.z": -0.06, "torso.x": -0.04, "head.z": 0.12,
    "thL.x": 0.06, "thR.x": -0.28, "thR.y": 0.25, "thR.z": 0.12, "shR.x": 0.35,
    "uaL.z": 0.55, "uaL.x": 0.25, "uaL.y": -0.3, "faL.x": -1.7, "faL.z": 0.4,
    "uaR.z": -0.12, "uaR.x": 0.18, "faR.x": -0.2,
  },
  // On the hood, legs crossed (the right over the left), hands on the knee.
  hood: {
    pelvisY: 1.25, "torso.x": 0.1, "head.z": 0.14, "head.x": 0.05,
    "thL.x": -1.4, "thL.y": -0.08, "shL.x": 1.25,
    "thR.x": -1.62, "thR.y": 0.32, "thR.z": -0.1, "shR.x": 1.05,
    "uaL.x": -0.55, "uaL.z": -0.05, "uaL.y": 0.2, "faL.x": -0.75, "faL.z": -0.3,
    "uaR.x": -0.7, "uaR.z": 0.18, "uaR.y": -0.1, "faR.x": -0.7, "faR.z": 0.35,
  },
  // Arms out wide, a bright welcome (image 2), a knee turned in.
  wave: {
    "uaL.z": 1.3, "uaL.x": -0.3, "faL.x": -0.25, "uaR.z": -1.3, "uaR.x": -0.3, "faR.x": -0.25,
    "thL.z": 0.05, "thR.z": -0.04, "thR.x": -0.14, "thR.y": 0.12, "shR.x": 0.3, "head.z": -0.1, "torso.z": 0.04,
  },
  // On the ground against the front wheel, legs out and crossed at the ankle.
  ground: {
    pelvisY: 1.25, "torso.x": -0.16, "head.x": 0.18, "head.z": 0.1,
    "thL.x": -1.42, "thL.y": 0.06, "shL.x": 0.12,
    "thR.x": -1.5, "thR.y": -0.16, "thR.z": 0.05, "shR.x": 0.08,
    "uaL.x": 0.28, "uaL.z": 0.32, "faL.x": -0.2, "uaR.x": 0.2, "uaR.z": -0.28, "faR.x": -0.35,
  },
  // Lying back on the windshield, arms up behind the head (image 1).
  windshield: {
    pelvisY: 1.25, "tilt.x": -1.12, "head.x": -0.05, "head.z": 0.1,
    "thL.x": -1.0, "shL.x": 0.55, "thR.x": -0.75, "thR.y": 0.15, "shR.x": 0.7,
    "uaL.x": -2.75, "uaL.z": 0.45, "faL.x": -1.5, "uaR.x": -2.8, "uaR.z": -0.5, "faR.x": -1.45,
  },
  // In a passenger's seat.
  sit: {
    pelvisY: 1.25, "torso.x": -0.05,
    "thL.x": -1.52, "thL.z": 0.04, "shL.x": 1.45, "thR.x": -1.52, "thR.z": -0.04, "shR.x": 1.45,
    "uaL.x": -0.42, "uaL.z": 0.08, "faL.x": -0.75, "faL.z": -0.25, "uaR.x": -0.42, "uaR.z": -0.08, "faR.x": -0.75, "faR.z": 0.25,
  },
  // (Round 24) In a car's low seat: leaning back, the legs out under the
  // dash, the head tipped forward again, the hands in her lap.
  carSit: {
    pelvisY: 1.25, "tilt.x": -0.66, "torso.x": 0.04, "head.x": 0.24,
    "thL.x": -0.9, "thL.z": 0.04, "shL.x": 0.5, "thR.x": -0.9, "thR.z": -0.04, "shR.x": 0.5,
    "uaL.x": -0.62, "uaL.z": 0.08, "faL.x": -0.75, "faL.z": -0.25, "uaR.x": -0.62, "uaR.z": -0.08, "faR.x": -0.75, "faR.z": 0.25,
  },
  // Kneeling on the ground (waiting).
  kneel: {
    pelvisY: 5.5, "torso.x": 0.02,
    "thL.x": -0.25, "shL.x": 1.85, "thR.x": -0.25, "shR.x": 1.85,
    "uaL.x": -0.35, "faL.x": -0.6, "faL.z": -0.2, "uaR.x": -0.35, "faR.x": -0.6, "faR.z": 0.2, "head.z": 0.12,
  },
  // On someone's back: arms round the shoulders, legs round the waist.
  piggy: {
    pelvisY: 3.2, "torso.x": 0.3, "torso.z": -0.1, "head.x": -0.05, "head.y": -0.2, "head.z": 0.22,
    "thL.x": -1.35, "thL.z": 0.95, "shL.x": 1.35, "thR.x": -1.35, "thR.z": -1.1, "shR.x": 1.35,
    "uaL.x": -0.75, "uaL.z": -0.05, "faL.x": -0.85, "faL.z": -1.0,
    "uaR.x": -0.75, "uaR.z": 0.05, "faR.x": -0.85, "faR.z": 1.0,
  },
  // Shy (monsters about): hunched, hands up by the chin.
  shy: {
    loco: true, pelvisY: 11.4, "torso.x": 0.28, "head.x": 0.2,
    "thL.x": -0.35, "shL.x": 0.62, "thR.x": -0.28, "shR.x": 0.55, "thR.y": 0.15,
    "uaL.x": -0.85, "uaL.z": -0.3, "faL.x": -1.75, "faL.z": -0.35, "uaR.x": -0.85, "uaR.z": 0.3, "faR.x": -1.75, "faR.z": 0.35,
  },
  // Fainting: the knees go, then down on her back.
  swoon: {
    pelvisY: 7, "torso.x": 0.35, "head.x": 0.45, "head.z": 0.3,
    "thL.x": -0.9, "shL.x": 1.5, "thR.x": -0.7, "shR.x": 1.3,
    "uaL.z": 0.3, "faL.x": -0.3, "uaR.z": -0.6, "uaR.x": -1.2, "faR.x": -1.4,
  },
  faint: {
    pelvisY: 1.9, "tilt.x": -Math.PI / 2, "tilt.z": 0.12, "head.y": 0.6, "head.z": 0.2,
    "thL.x": -0.1, "shL.x": 0.25, "thR.x": 0.05, "thR.z": -0.08, "shR.x": 0.1,
    "uaL.z": 0.55, "faL.x": -0.3, "uaR.z": -0.9, "uaR.x": -0.4, "faR.x": -0.6,
  },
};
const KEYS = ["pelvisY", "tilt.x", "tilt.z"];
for (const j of JOINTS) for (const a of ["x", "y", "z"]) KEYS.push(`${j.name}.${a}`);
const REST = Object.fromEntries(KEYS.map((k) => [k, k === "pelvisY" ? 12 : 0]));
export const POSE_NAMES = Object.keys(POSES);

// Gestures on top of a pose: (t: seconds into it) => the joints it moves.
const GESTURES = {
  // A hello: the right hand up, waving.
  hello: (t) => ({ "uaR.z": -2.55, "uaR.x": -0.25, "faR.x": -0.35, "faR.z": Math.sin(t * 14) * 0.45, "head.z": 0.15 }),
  // Both arms waving high: over here!
  cheer: (t) => ({ "uaL.z": 2.5 + Math.sin(t * 12) * 0.25, "uaR.z": -2.5 - Math.sin(t * 12 + 1) * 0.25, "faL.x": -0.3, "faR.x": -0.3 }),
  // A giggle: a hand to the mouth, the shoulders shaking.
  giggle: (t) => ({ "uaR.x": -1.25, "uaR.z": 0.35, "faR.x": -1.95, "faR.z": 0.35, "torso.x": 0.12 + Math.abs(Math.sin(t * 16)) * 0.07, "head.x": 0.1, "head.z": 0.12 }),
  // A tuck of the hair behind the ear.
  tuck: (t) => ({ "uaL.x": -0.6, "uaL.z": 0.9 + Math.sin(t * 3) * 0.1, "faL.x": -2.2, "faL.z": -0.3, "head.z": -0.18 }),
  // A stretch, arms up.
  stretch: (t) => ({ "uaL.x": -2.9, "uaL.z": 0.25, "uaR.x": -2.9, "uaR.z": -0.25, "faL.x": -0.15, "faR.x": -0.15, "torso.x": -0.12, "head.x": -0.15 }),
  // Hit: a flinch, hands up.
  flinch: (t) => ({ "torso.x": 0.32, "head.x": 0.35, "uaL.x": -1.1, "uaL.z": -0.2, "faL.x": -1.5, "uaR.x": -1.1, "uaR.z": 0.2, "faR.x": -1.5 }),
  // A little hop of joy (the pelvis bounces in the update).
  hop: (t) => ({ "uaL.z": 0.6, "uaR.z": -0.6, "faL.x": -0.9, "faR.x": -0.9 }),
  // On someone's back: a hand up, cheering them on.
  ride: (t) => ({ "uaR.x": -2.6, "uaR.z": -0.3, "faR.x": -0.2, "faR.z": Math.sin(t * 9) * 0.3 }),
};
export const GESTURE_NAMES = Object.keys(GESTURES);

// ---------- The rig ----------

export class CompanionRig {
  constructor(model) {
    this.model = model;
    this.parts = model.parts;
    this.cur = { ...REST };
    this.pose = "stand";
    this.poseRate = 6;
    this.gesture = null; // { name, t, dur, w }
    this.blinkT = 2 + Math.random() * 3;
    this.blinking = 0;
    this.face = null; // "happy" | "squeeze" | "blink" | null: held eyes
    this.mouth = 0; // seconds the mouth stays open
    this.walk = 0;
    this.walkPhase = 0;
    this.run = 0;
    this.look = { yaw: 0, pitch: 0 };
    this.lookCur = { yaw: 0, pitch: 0 };
    this.hairLag = 0;
    this.hopT = 0;
    this.time = Math.random() * 10;
    this._target = { ...REST };
  }

  setPose(name, rate = 6) {
    if (!POSES[name]) name = "stand";
    this.pose = name;
    this.poseRate = rate;
  }

  // A gesture for `dur` seconds (fades in and out).
  play(name, dur = 1.6) {
    if (!GESTURES[name]) return;
    if (this.gesture?.name === name && this.gesture.t < this.gesture.dur) {
      this.gesture.dur = Math.max(this.gesture.dur, this.gesture.t + dur);
      return;
    }
    this.gesture = { name, t: 0, dur, w: this.gesture?.w ?? 0 };
    if (name === "hop") this.hopT = 0.5;
  }

  get gestureName() {
    return this.gesture && this.gesture.t < this.gesture.dur ? this.gesture.name : null;
  }

  // Snap to the pose at once (a fresh spawn, a teleport).
  snap() {
    const p = POSES[this.pose] || {};
    for (const k of KEYS) this.cur[k] = p[k] ?? REST[k];
  }

  // s: { speed (blocks/s along the ground), dt, turn (rad/s), lookYaw,
  // lookPitch (relative to the body), dead }.
  update(dt, s = {}) {
    this.time += dt;
    const t = this.time;
    const pose = POSES[this.pose] || POSES.stand;
    const tgt = this._target;
    for (const k of KEYS) tgt[k] = pose[k] ?? REST[k];
    // Walking and running (the speed's share of a jog).
    const speed = s.speed || 0;
    const loco = !!pose.loco;
    this.walk += ((loco ? Math.min(1, speed / 2.2) : 0) - this.walk) * Math.min(1, dt * 8);
    this.run += ((loco ? Math.max(0, Math.min(1, (speed - 3) / 2.5)) : 0) - this.run) * Math.min(1, dt * 6);
    this.walkPhase += dt * (speed > 0.05 ? 1.6 + speed * 1.55 : 0);
    // Blend toward the pose.
    const k = 1 - Math.exp(-this.poseRate * dt);
    const cur = this.cur;
    for (const key of KEYS) cur[key] += (tgt[key] - cur[key]) * k;
    // A gesture: its weight eases in and out.
    const out = { ...cur };
    const g = this.gesture;
    if (g) {
      g.t += dt;
      const want = g.t < g.dur ? 1 : 0;
      g.w += (want - g.w) * Math.min(1, dt * (want ? 9 : 6));
      if (g.t >= g.dur && g.w < 0.02) this.gesture = null;
      else {
        const gv = GESTURES[g.name](g.t);
        for (const key in gv) out[key] = out[key] + (gv[key] - out[key]) * g.w;
      }
    }
    // The walk / run cycle on top.
    const w = this.walk;
    if (w > 0.01) {
      const ph = this.walkPhase;
      const r = this.run;
      const amp = (0.55 + r * 0.45) * w;
      const sw = Math.sin(ph);
      out["thL.x"] += sw * amp;
      out["thR.x"] -= sw * amp;
      out["shL.x"] += Math.max(0, Math.sin(ph + 1.4)) * (0.5 + r * 0.9) * w;
      out["shR.x"] += Math.max(0, Math.sin(ph + 1.4 + Math.PI)) * (0.5 + r * 0.9) * w;
      const gw = 1 - (g?.w ?? 0);
      out["uaL.x"] -= sw * amp * 0.8 * gw;
      out["uaR.x"] += sw * amp * 0.8 * gw;
      out["faL.x"] -= r * 1.1 * w * gw;
      out["faR.x"] -= r * 1.1 * w * gw;
      out["torso.x"] += r * 0.18 * w;
      out["torso.y"] += sw * 0.08 * w;
      out.pelvisY += Math.abs(Math.cos(ph)) * (0.25 + r * 0.55) * w;
    }
    // Breathing; a sway of the hips standing about.
    const still = 1 - w;
    out["torso.x"] += Math.sin(t * 1.7) * 0.018 * still;
    out["uaL.z"] += Math.sin(t * 1.7) * 0.015 * still;
    out["uaR.z"] -= Math.sin(t * 1.7) * 0.015 * still;
    if (loco) out["pelvis.z"] += Math.sin(t * 0.45) * 0.025 * still;
    // A hop.
    if (this.hopT > 0) {
      this.hopT = Math.max(0, this.hopT - dt);
      out.pelvisY += Math.sin((1 - this.hopT / 0.5) * Math.PI) * 4;
    }
    // The head toward what she looks at (smoothed), on top of the pose's.
    const lk = Math.min(1, dt * 5);
    this.lookCur.yaw += ((s.dead ? 0 : this.look.yaw) - this.lookCur.yaw) * lk;
    this.lookCur.pitch += ((s.dead ? 0 : this.look.pitch) - this.lookCur.pitch) * lk;
    out["head.y"] += this.lookCur.yaw;
    out["head.x"] += this.lookCur.pitch;
    // The long hair: it swings, flows back with speed and lags in a turn.
    this.hairLag += ((s.turn || 0) * -0.12 - this.hairLag) * Math.min(1, dt * 4);
    const tilt = out["tilt.x"] + out["torso.x"];
    out["hair.x"] = -Math.min(0.55, speed * 0.07) + Math.sin(t * 1.3) * 0.035 + Math.sin(ph2(this)) * 0.04 * w - Math.max(0, tilt) * 0.9 + Math.max(0, -out["tilt.x"] - 0.6) * 0.55;
    out["hair.z"] = this.hairLag + Math.sin(t * 0.9) * 0.03 - out["torso.z"] * 0.6;
    this._apply(out);
    this._eyes(dt, s);
  }

  _apply(v) {
    const P = this.parts;
    for (const j of JOINTS) {
      const g = P[j.name];
      g.rotation.set(v[`${j.name}.x`], v[`${j.name}.y`], v[`${j.name}.z`]);
    }
    P.pelvis.position.y = v.pelvisY * PX;
    this.model.tilt.rotation.set(v["tilt.x"], 0, v["tilt.z"]);
    // (Lying on her back the body's back would sink in: lifted by its depth.)
    this.model.tilt.position.y = Math.max(0, -Math.sin(v["tilt.x"])) * 1.9 * PX;
  }

  _eyes(dt, s) {
    const T = this.model.toggles;
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blinking = 0.13;
      this.blinkT = Math.random() < 0.2 ? 0.25 : 2 + Math.random() * 3.5;
    }
    this.blinking = Math.max(0, this.blinking - dt);
    const held = s.dead ? "blink" : this.face;
    T.blink.visible = held === "blink" || (!held && this.blinking > 0);
    T.happy.visible = held === "happy";
    T.squeeze.visible = held === "squeeze";
    this.mouth = Math.max(0, this.mouth - dt);
    T.mouth.visible = this.mouth > 0 && !s.dead;
  }
}
function ph2(r) {
  return r.walkPhase * 2;
}

// ---------- The model ----------

export function createCompanionModel() {
  const { material, geometries, toggles } = build();
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);
  const parts = {};
  const meshes = [];
  for (const j of JOINTS) {
    const g = new THREE.Group();
    g.name = j.name;
    g.position.set(j.pivot[0] * PX, j.pivot[1] * PX, j.pivot[2] * PX);
    (j.parent ? parts[j.parent] : tilt).add(g);
    parts[j.name] = g;
    if (geometries[j.name]) {
      const mesh = new THREE.Mesh(geometries[j.name], material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      meshes.push(mesh);
    }
  }
  const tg = {};
  for (const [name, t] of Object.entries(toggles)) {
    const mesh = new THREE.Mesh(t.geometry, material);
    mesh.visible = false;
    parts[t.joint].add(mesh);
    meshes.push(mesh);
    tg[name] = mesh;
  }
  // (The mob code's own parts: the body is the torso; the arms for things held.)
  parts.body = parts.torso;
  const model = { root, tilt, parts, meshes, scale: 1, toggles: tg, rig: null, driven: false };
  model.rig = new CompanionRig(model);
  // (mobs.js calls animate with its own state every frame: ignored while
  // js/companion.js drives the rig, a plain walk otherwise.)
  let last = performance.now();
  model.animate = (st) => {
    if (model.driven) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    model.rig.update(dt, { speed: (st?.walk || 0) * 3 });
  };
  model.rig.snap();
  return model;
}
