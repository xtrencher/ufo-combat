// Box-model mobs with skins painted in code. Each species is a set of boxes
// ("parts") hinged at pivots, like classic voxel-game mobs: the skin texture
// is packed automatically (one unfolded-box region per part) and painted
// pixel by pixel, the geometry's UVs point into those regions, and a small
// per-species function animates the pivots (legs, head, arms, ears).
//
// All four designs are original: the Fluffalo (a rust-furred, humped grazer
// with a cream mane, a beard and upswept horns), the Hoplet (a striped sand-colored
// hopper with tall ears), the Mossback (a slow tortoise whose shell grows moss
// and flowers, and who hides inside it when hurt) and the Zombie (a hunched,
// pallid shambler in torn maroon rags with glowing amber eyes).
// (Round 12) The Nether's and the End's creatures, in vanilla's shapes: the
// ghast, the blaze, the magma cube, the piglins, the hoglin and zoglin, the
// wither skeleton, the strider, the endermite, the silverfish, the shulker,
// and the fireballs and bullets they shoot.
import * as THREE from "three";
import { createEntityMaterial } from "./shaders.js";
import { ALIEN_MODELS } from "./alien-models.js"; // (Round 23: the aliens redone, and the new races)

const TS = 2; // skin texels per model pixel
const PX = 1 / 16; // blocks per model pixel
const ATLAS_W = 128;

// ---------- Painting helpers ----------

function hex(h) {
  return [(h >> 16) & 255, (h >> 8) & 255, h & 255];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function shade(c, f) {
  return [c[0] * f, c[1] * f, c[2] * f];
}

function hash(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Brightness jitter per texel (or per `cell`-sized block of texels).
function grain(c, x, y, s, amount, cell = 1) {
  return shade(c, 1 + (hash(Math.floor(x / cell), Math.floor(y / cell), s) - 0.5) * amount);
}

const FACES = ["top", "bottom", "right", "front", "left", "back"];

// ---------- Skin (packed texture) ----------

class Skin {
  constructor(parts) {
    let x = 0;
    let y = 0;
    let rowH = 0;
    this.regions = {};
    // (Wider than ATLAS_W when one part needs it, e.g. the cow's body.)
    const need = Math.max(...parts.map((p) => Math.round(2 * (p.size[0] + p.size[2]) * TS)));
    let W = ATLAS_W;
    while (W < need) W *= 2;
    for (const p of parts) {
      const [w, h, d] = p.size;
      const rw = Math.round(2 * (w + d) * TS);
      const rh = Math.round((h + d) * TS);
      if (x + rw > W) {
        x = 0;
        y += rowH;
        rowH = 0;
      }
      this.regions[p.name] = { u: x, v: y, w, h, d };
      x += rw;
      rowH = Math.max(rowH, rh);
    }
    let H = 16;
    while (H < y + rowH) H *= 2;
    this.W = W;
    this.H = H;
    this.data = new Uint8ClampedArray(this.W * H * 4);
  }

  // Texel rectangle of one face of a part's region.
  rect(part, face) {
    const { u, v, w, h, d } = this.regions[part];
    const W = Math.round(w * TS);
    const Hh = Math.round(h * TS);
    const D = Math.round(d * TS);
    switch (face) {
      case "top": return { x: u + D, y: v, w: W, h: D };
      case "bottom": return { x: u + D + W, y: v, w: W, h: D };
      case "right": return { x: u, y: v + D, w: D, h: Hh };
      case "front": return { x: u + D, y: v + D, w: W, h: Hh };
      case "left": return { x: u + D + W, y: v + D, w: D, h: Hh };
      default: return { x: u + 2 * D + W, y: v + D, w: W, h: Hh }; // back
    }
  }

  // (Round 9) A fourth component marks a matte texel: one that never glows
  // however bright it is (MATTE, see matte(); the shader's glow skips it).
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = (y * this.W + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = c[3] ?? 255;
  }

  // fn(fx, fy, fw, fh) returns a color or null (leave as is). Conventions:
  // fy = 0 is the top edge of side faces (the back edge of the top face);
  // fx = 0 is the left edge as seen from outside, so on the front face it's
  // the -X side, and on the right (+X) face it's the front edge.
  face(part, face, fn) {
    const r = this.rect(part, face);
    for (let fy = 0; fy < r.h; fy++) {
      for (let fx = 0; fx < r.w; fx++) {
        const c = fn(fx, fy, r.w, r.h);
        if (c) this.set(r.x + fx, r.y + fy, c);
      }
    }
  }

  // Every face of a part: fn(face, fx, fy, fw, fh).
  part(part, fn) {
    for (const f of FACES) this.face(part, f, (x, y, w, h) => fn(f, x, y, w, h));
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

// Distance (texels) from the front edge on a side face.
function fromFront(face, fx, fw) {
  return face === "right" ? fx : fw - 1 - fx;
}

// ---------- Geometry ----------

function boxGeometry(skin, part) {
  const [w, h, d] = part.size;
  const [fx0, fy0, fz0] = part.from;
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
  const e = 0.02; // keep samples inside the face's texels
  for (const [name, f] of Object.entries(faces)) {
    const r = skin.rect(part.name, name);
    const u0 = (r.x + e) / skin.W;
    const u1 = (r.x + r.w - e) / skin.W;
    const vt = 1 - (r.y + e) / skin.H;
    const vb = 1 - (r.y + r.h - e) / skin.H;
    const uvs = name === "bottom" ? [[u0, vt], [u1, vt], [u1, vb], [u0, vb]] : [[u0, vb], [u1, vb], [u1, vt], [u0, vt]];
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      pos.push(...f.v[i]);
      nor.push(...f.n);
      uv.push(...uvs[i]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---------- Species definitions ----------
// Parts: size [w, h, d] and pivot/from in model pixels (1/16 block). The mob
// faces +Z; its origin is at the center of its feet. `from` is the box's
// min corner relative to the pivot. `parent` hangs a part on another part;
// `rigid` parts never move on their own and are merged into the parent's
// mesh (fewer draw calls).

const FLUFFALO = {
  parts: [
    { name: "body", size: [14, 11, 18], pivot: [0, 8, 0], from: [-7, 0, -9] },
    { name: "hump", size: [12, 6, 10], pivot: [0, 19, 0], from: [-6, 0, -1], parent: "body", rigid: true },
    { name: "head", size: [8, 8, 7], pivot: [0, 16, 8], from: [-4, -6, 0] },
    { name: "snout", size: [6, 4, 2], pivot: [0, 16, 8], from: [-3, -6, 7], parent: "head", rigid: true },
    { name: "beard", size: [4, 4, 2], pivot: [0, 16, 8], from: [-2, -10, 6], parent: "head", rigid: true },
    { name: "hornL", size: [4, 2, 2], pivot: [0, 16, 8], from: [-7, -1, 3], parent: "head", rigid: true },
    { name: "hornR", size: [4, 2, 2], pivot: [0, 16, 8], from: [3, -1, 3], parent: "head", rigid: true },
    { name: "tipL", size: [2, 4, 2], pivot: [0, 16, 8], from: [-8, 1, 3], parent: "head", rigid: true },
    { name: "tipR", size: [2, 4, 2], pivot: [0, 16, 8], from: [6, 1, 3], parent: "head", rigid: true },
    { name: "legFL", size: [4, 8, 4], pivot: [-4.5, 8, 6], from: [-2, -8, -2] },
    { name: "legFR", size: [4, 8, 4], pivot: [4.5, 8, 6], from: [-2, -8, -2] },
    { name: "legBL", size: [4, 8, 4], pivot: [-4.5, 8, -6], from: [-2, -8, -2] },
    { name: "legBR", size: [4, 8, 4], pivot: [4.5, 8, -6], from: [-2, -8, -2] },
  ],
  paint(s) {
    // A rust-furred highland grazer with a cream mane (the fluff it drops),
    // a dark face, a beard and upswept horns.
    const fur = hex(0xa4612f);
    const furDark = hex(0x6e3b1d);
    const mane = hex(0xeadcc0);
    const maneDark = hex(0xc6b28c);
    const face = hex(0x3b2a21);
    const hoof = hex(0x1f1712);
    const shaggy = (x, y, seed, fh, f, a, b) => {
      // Long strands: vertical streaks that darken toward a ragged fringe.
      let c = mix(a, b, hash(x, Math.floor(y / 4), seed) * 0.6);
      c = grain(c, x, y, seed + 1, 0.14);
      if (f !== "top" && f !== "bottom") {
        c = shade(c, 1 - (y / fh) * 0.25);
        if (y > fh - 3 && hash(x, 0, seed + 2) > 0.5) c = shade(c, 0.7);
      }
      return c;
    };
    s.part("body", (f, x, y, w, h) => (f === "bottom" ? grain(furDark, x, y, 10, 0.15) : shaggy(x, y, 11, h, f, fur, furDark)));
    s.part("hump", (f, x, y, w, h) => (f === "bottom" ? grain(maneDark, x, y, 12, 0.1) : shaggy(x, y, 13, h, f, mane, maneDark)));
    s.part("head", (f, x, y, w, h) => {
      // Dark face under a cream forelock.
      const lock = f === "top" || (y < h * 0.3 && hash(x, 0, 14) > 0.25) || y < h * 0.18;
      let c = lock ? shaggy(x, y, 15, h, f, mane, maneDark) : grain(face, x, y, 16, 0.18);
      if (f === "front") {
        const ey = Math.round(h * 0.42);
        for (const ex of [2, w - 4]) {
          if (y >= ey && y < ey + 2 && x >= ex && x < ex + 2) c = x === ex && y === ey ? [236, 214, 170] : [12, 8, 6];
        }
      }
      return c;
    });
    s.part("snout", (f, x, y, w, h) => {
      let c = grain(hex(0x5e4a42), x, y, 17, 0.1);
      if (f === "front" && y === Math.floor(h / 2) && (x === 2 || x === w - 3)) c = [22, 14, 12]; // nostrils
      return c;
    });
    s.part("beard", (f, x, y, w, h) => shaggy(x, y, 18, h, f, mane, maneDark));
    for (const horn of ["hornL", "hornR", "tipL", "tipR"]) {
      s.part(horn, (f, x, y, w, h) => {
        const tip = horn.startsWith("tip") && (y < 3 || f === "top");
        return grain(tip ? hex(0x4a3f33) : hex(0xded2b0), x, y, 19, 0.12);
      });
    }
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) {
      s.part(leg, (f, x, y, w, h) => {
        if (f === "bottom" || y >= h - 3) return grain(hoof, x, y, 20, 0.2);
        if (y < h * 0.5) return shaggy(x, y, 21, h, f, fur, furDark);
        return grain(furDark, x, y, 22, 0.18);
      });
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.55 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch + st.graze * 0.9 + Math.sin(st.time * 1.3) * 0.03;
  },
};

const HOPLET = {
  parts: [
    { name: "body", size: [6, 5, 8], pivot: [0, 3, 0], from: [-3, 0, -4] },
    { name: "head", size: [5, 5, 5], pivot: [0, 6, 3], from: [-2.5, 0, 0] },
    { name: "earL", size: [2, 6, 1], pivot: [-1.5, 11, 5], from: [-1, 0, -0.5], parent: "head" },
    { name: "earR", size: [2, 6, 1], pivot: [1.5, 11, 5], from: [-1, 0, -0.5], parent: "head" },
    { name: "tail", size: [3, 3, 2], pivot: [0, 5, -4], from: [-1.5, -1, -2], parent: "body" },
    { name: "legBL", size: [2, 3, 5], pivot: [-2.5, 3, -2], from: [-1, -3, -2] },
    { name: "legBR", size: [2, 3, 5], pivot: [2.5, 3, -2], from: [-1, -3, -2] },
    { name: "legFL", size: [1.5, 3, 1.5], pivot: [-1.5, 3, 3], from: [-0.75, -3, -0.75] },
    { name: "legFR", size: [1.5, 3, 1.5], pivot: [1.5, 3, 3], from: [-0.75, -3, -0.75] },
  ],
  paint(s) {
    const fur = hex(0xc99a5f);
    const belly = hex(0xf0e3c9);
    const stripe = hex(0x70492a);
    const furry = (x, y, seed) => grain(mix(fur, hex(0xb3844d), hash(x, y >> 1, seed) * 0.4), x, y, seed + 1, 0.12);
    s.part("body", (f, x, y, w, h) => {
      if (f === "bottom") return grain(belly, x, y, 21, 0.08);
      // Three dark stripes across the back, running down the flanks.
      const along = f === "top" ? y : f === "right" || f === "left" ? w - 1 - fromFront(f, x, w) : -1;
      const stripeRow = along >= 0 && [3, 7, 11].some((k) => Math.abs(along - k) < 1);
      if (stripeRow && (f === "top" || y < h * 0.55)) return grain(stripe, x, y, 22, 0.15);
      if ((f === "right" || f === "left" || f === "front" || f === "back") && y > h * 0.7) return grain(belly, x, y, 23, 0.08);
      return furry(x, y, 24);
    });
    s.part("head", (f, x, y, w, h) => {
      let c = furry(x, y, 25);
      if (f === "front") {
        if (y >= h * 0.55) c = grain(belly, x, y, 26, 0.08); // pale muzzle
        if (y === 3 && (x === 1 || x === w - 2)) c = [16, 12, 10];
        if (y === 3 && (x === 2 || x === w - 3)) c = [20, 14, 12];
        if (y === 4 && (x === 1 || x === w - 2)) c = [22, 16, 14];
        if (y === 2 && (x === 1 || x === w - 2)) c = [240, 236, 226]; // glints
        if (y === 6 && (x === 4 || x === 5)) c = hex(0xe07f8a); // nose
      }
      return c;
    });
    for (const ear of ["earL", "earR"]) {
      s.part(ear, (f, x, y, w, h) => {
        if (f === "front" && x > 0 && x < w - 1 && y > 1) return grain(hex(0xe8a4a2), x, y, 27, 0.1);
        if (y < 2) return grain(stripe, x, y, 28, 0.2); // dark tips
        return furry(x, y, 29);
      });
    }
    s.part("tail", (f, x, y) => grain([248, 246, 240], x, y, 30, 0.08));
    for (const leg of ["legBL", "legBR", "legFL", "legFR"]) {
      s.part(leg, (f, x, y, w, h) => (y >= h - 2 || f === "bottom" ? grain(belly, x, y, 31, 0.1) : furry(x, y, 32)));
    }
  },
  animate(p, st) {
    // Hops: hind legs kick back in the air, ears stream back, body tilts.
    const air = THREE.MathUtils.clamp(st.vy / 5, -1, 1);
    p.legBL.rotation.x = p.legBR.rotation.x = air > 0 ? -air * 0.9 : Math.sin(st.walkPhase) * 0.4 * st.walk;
    p.legFL.rotation.x = p.legFR.rotation.x = air * 0.7;
    p.body.rotation.x = -air * 0.2;
    p.earL.rotation.x = p.earR.rotation.x = -0.25 - Math.max(0, air) * 0.6 + Math.sin(st.time * 2.2) * 0.05;
    p.earL.rotation.z = 0.12;
    p.earR.rotation.z = -0.12;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
    p.tail.rotation.y = Math.sin(st.time * 9) * 0.15 * st.walk;
  },
};

const MOSSBACK = {
  parts: [
    { name: "shell", size: [14, 7, 16], pivot: [0, 3, 0], from: [-7, 0, -8] },
    { name: "dome", size: [10, 2, 12], pivot: [0, 10, 0], from: [-5, 0, -6], parent: "shell", rigid: true },
    { name: "head", size: [5, 5, 6], pivot: [0, 5, 7], from: [-2.5, -2, 0] },
    { name: "legFL", size: [4, 4, 4], pivot: [-5, 4, 5], from: [-2, -4, -2] },
    { name: "legFR", size: [4, 4, 4], pivot: [5, 4, 5], from: [-2, -4, -2] },
    { name: "legBL", size: [4, 4, 4], pivot: [-5, 4, -5], from: [-2, -4, -2] },
    { name: "legBR", size: [4, 4, 4], pivot: [5, 4, -5], from: [-2, -4, -2] },
    { name: "tail", size: [2, 2, 3], pivot: [0, 4, -8], from: [-1, -1, -3] },
  ],
  paint(s) {
    const plate = hex(0x4b5a2c);
    const seam = hex(0x2f3a1b);
    const moss = hex(0x6fa03a);
    const rim = hex(0x8f7d4c);
    const skin = hex(0x7d8a68);
    const shellTex = (f, x, y, w, h, seed) => {
      // Plates with dark seams, a pale rim, moss growing on the upper half.
      let c = grain(plate, x, y, seed, 0.14);
      const cell = 6;
      if (x % cell === 0 || (y + (Math.floor(x / cell) % 2) * 3) % cell === 0) c = grain(seam, x, y, seed + 1, 0.1);
      if (f !== "top" && f !== "bottom" && y >= h - 3) c = grain(rim, x, y, seed + 2, 0.12);
      const up = f === "top" ? 1 : 1 - y / h;
      if (hash(x >> 1, y >> 1, seed + 3) < up * 0.55) c = grain(moss, x, y, seed + 4, 0.25);
      if (f === "bottom") c = grain(hex(0xb7a877), x, y, seed + 5, 0.1);
      return c;
    };
    s.part("shell", (f, x, y, w, h) => shellTex(f, x, y, w, h, 41));
    s.part("dome", (f, x, y, w, h) => {
      let c = grain(moss, x, y, 42, 0.3);
      // Tiny flowers in the moss.
      const r = hash(x, y, 43);
      if (f === "top" && r > 0.94) c = r > 0.97 ? hex(0xf2d04a) : hex(0xe882ab);
      return c;
    });
    const scaly = (x, y, seed) => {
      let c = grain(skin, x, y, seed, 0.12);
      if (((x >> 1) + (y >> 1)) % 3 === 0) c = shade(c, 0.86);
      return c;
    };
    s.part("head", (f, x, y, w, h) => {
      let c = scaly(x, y, 44);
      if ((f === "right" || f === "left") && fromFront(f, x, w) === 2 && (y === 3 || y === 4)) c = y === 3 ? [230, 230, 215] : [14, 14, 12];
      if ((f === "right" || f === "left") && fromFront(f, x, w) === 3 && (y === 3 || y === 4)) c = [16, 16, 14];
      if (f === "front" && y === 7) c = shade(c, 0.55); // mouth line
      return c;
    });
    for (const leg of ["legFL", "legFR", "legBL", "legBR", "tail"]) {
      s.part(leg, (f, x, y, w, h) => (f === "bottom" || (leg !== "tail" && y >= h - 1) ? grain(hex(0x4a5040), x, y, 45, 0.2) : scaly(x, y, 46)));
    }
  },
  animate(p, st) {
    const hide = st.hide;
    const swing = Math.sin(st.walkPhase) * 0.45 * st.walk * (1 - hide);
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    // Hiding pulls the head and legs into the shell.
    p.head.position.z = (7 - hide * 5.5) * PX;
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) p[leg].position.y = (4 + hide * 3) * PX;
    p.shell.position.y = (3 - hide * 2.5) * PX;
    p.head.rotation.y = st.headYaw * (1 - hide);
    p.head.rotation.x = -st.headPitch + Math.sin(st.time * 1.7) * 0.05;
  },
};

const ZOMBIE = {
  parts: [
    { name: "legL", size: [4, 12, 4], pivot: [-2, 12, 0], from: [-2, -12, -2] },
    { name: "legR", size: [4, 12, 4], pivot: [2, 12, 0], from: [-2, -12, -2] },
    { name: "body", size: [8, 12, 4], pivot: [0, 12, 0], from: [-4, 0, -2] },
    { name: "head", size: [8, 8, 8], pivot: [0, 24, 0], from: [-4, 0, -4], parent: "body" },
    { name: "armL", size: [4, 12, 4], pivot: [-6, 22, 0], from: [-2, -10, -2], parent: "body" },
    { name: "armR", size: [4, 12, 4], pivot: [6, 22, 0], from: [-2, -10, -2], parent: "body" },
  ],
  paint(s) {
    const skinA = hex(0x8e9c98);
    const skinB = hex(0x74887a);
    const rag = hex(0x5b2733);
    const ragDark = hex(0x40192a);
    const pants = hex(0x39404f);
    const flesh = (x, y, seed) => {
      let c = mix(skinA, skinB, hash(x >> 1, y >> 1, seed));
      c = grain(c, x, y, seed + 1, 0.12);
      if (hash(x, y, seed + 2) > 0.95) c = shade(c, 0.75); // blotches
      return c;
    };
    // Torn edge: a jagged boundary row per column.
    const jag = (x, seed, base, amp) => base + Math.floor(hash(x, 0, seed) * amp);
    s.part("head", (f, x, y, w, h) => {
      let c = flesh(x, y, 51);
      // Stringy dark hair on top and the back.
      if (f === "top" && hash(x, y >> 2, 52) > 0.45) c = grain(hex(0x2e2a26), x, y, 53, 0.2);
      if ((f === "back" || f === "right" || f === "left") && y < jag(x, 54, 2, 4) && hash(x, 0, 55) > 0.3) c = grain(hex(0x2e2a26), x, y, 56, 0.2);
      if (f === "front") {
        // Sunken sockets with glowing amber pupils.
        for (const ex of [2, 10]) {
          if (y >= 5 && y < 9 && x >= ex && x < ex + 4) c = shade(flesh(x, y, 57), 0.35);
          if (y >= 6 && y < 8 && x >= ex + 1 && x < ex + 3) c = [255, 176, 40];
        }
        // Brow ridge shadow.
        if (y === 4 && ((x >= 2 && x < 6) || (x >= 10 && x < 14))) c = shade(c, 0.7);
        // A stitched, crooked mouth with a few teeth.
        if (y === 12 && x >= 4 && x < 12) c = [36, 22, 24];
        if (y === 11 && (x === 5 || x === 8 || x === 10)) c = [168, 158, 118];
        if (y === 13 && (x === 6 || x === 9)) c = [36, 22, 24];
        // A scar across one cheek.
        if (x + y === 17 && x >= 11 && x <= 14) c = hex(0x6b4b52);
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      // Torn maroon tunic, ragged hem showing skin, rope belt.
      const hem = jag(x, 61, h - 5, 4);
      if (y >= hem) return flesh(x, y, 62);
      if (y >= h - 9 && y < h - 7) return grain(hex(0x8b6a3c), x, y, 63, 0.15);
      let c = grain(mix(rag, ragDark, hash(x >> 2, y >> 2, 64) * 0.6), x, y, 65, 0.15);
      if (hash(x >> 1, y >> 1, 66) > 0.93) c = flesh(x, y, 67); // holes
      if (f === "front" && y < 3 && x >= 5 && x < 11) c = flesh(x, y, 68); // collar gap
      return c;
    });
    for (const arm of ["armL", "armR"]) {
      s.part(arm, (f, x, y, w, h) => {
        const sleeve = jag(x, 71, 8, 4);
        if (f === "top" || y < sleeve) return grain(mix(rag, ragDark, hash(x >> 2, y >> 2, 72) * 0.6), x, y, 73, 0.15);
        let c = flesh(x, y, 74);
        if (f === "bottom" || y >= h - 2) c = grain(hex(0x3b3533), x, y, 75, 0.2); // dark nails
        return c;
      });
    }
    for (const leg of ["legL", "legR"]) {
      s.part(leg, (f, x, y, w, h) => {
        if (f === "bottom" || y >= h - 2) return shade(flesh(x, y, 81), 0.8);
        const cuff = jag(x, 82, h - 8, 3);
        if (y >= cuff) return flesh(x, y, 83);
        let c = grain(pants, x, y, 84, 0.14);
        if (f === "front" && y >= 9 && y < 12 && x >= 2 && x < 6) c = flesh(x, y, 85); // torn knee
        return c;
      });
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.7 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    // Arms reach forward, swaying; an attack swings them down hard.
    const reach = -1.35 + Math.sin(st.time * 2.1) * 0.06;
    const hit = Math.sin(st.attack * Math.PI) * 0.9;
    p.armL.rotation.x = reach + swing * 0.25 + hit;
    p.armR.rotation.x = reach - swing * 0.25 + hit;
    p.armL.rotation.z = -0.08;
    p.armR.rotation.z = 0.08;
    p.body.rotation.x = 0.12 + hit * 0.15; // hunched
    p.body.rotation.z = Math.sin(st.walkPhase * 0.5) * 0.05 * st.walk;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch - 0.12;
  },
};

const SKELETON = {
  parts: [
    { name: "legL", size: [3, 12, 3], pivot: [-2, 12, 0], from: [-1.5, -12, -1.5] },
    { name: "legR", size: [3, 12, 3], pivot: [2, 12, 0], from: [-1.5, -12, -1.5] },
    { name: "body", size: [6, 10, 3], pivot: [0, 12, 0], from: [-3, 0, -1.5] },
    { name: "pelvis", size: [7, 3, 3], pivot: [0, 12, 0], from: [-3.5, -1, -1.5], parent: "body", rigid: true },
    { name: "spine", size: [2, 2, 2], pivot: [0, 12, 0], from: [-1, 10, -1], parent: "body", rigid: true },
    { name: "head", size: [8, 8, 8], pivot: [0, 24, 0], from: [-4, 0, -4], parent: "body" },
    { name: "armL", size: [2, 11, 2], pivot: [-4.5, 21.5, 0], from: [-1, -10.5, -1], parent: "body" },
    { name: "armR", size: [2, 11, 2], pivot: [4.5, 21.5, 0], from: [-1, -10.5, -1], parent: "body" },
    // A bow held out in the left hand: with the arm raised, local +Z is
    // world up, so the limbs run along Z and curve back toward the archer (+Y).
    { name: "bowGrip", size: [1.5, 2, 4], pivot: [-4.5, 21.5, 0], from: [-0.75, -13, -2], parent: "armL", rigid: true },
    { name: "bowUp", size: [1, 1.5, 5], pivot: [-4.5, 21.5, 0], from: [-0.5, -12, 2], parent: "armL", rigid: true },
    { name: "bowDown", size: [1, 1.5, 5], pivot: [-4.5, 21.5, 0], from: [-0.5, -12, -7], parent: "armL", rigid: true },
    { name: "string", size: [0.5, 0.5, 15], pivot: [-4.5, 21.5, 0], from: [-0.25, -9.5, -7.5], parent: "armL", rigid: true },
  ],
  paint(s) {
    const bone = hex(0xd9d3c0);
    const boneDark = hex(0xa79f86);
    const boneShadow = hex(0x7f7860);
    const wood = hex(0x6b4a2b);
    const boned = (x, y, seed) => {
      let c = grain(bone, x, y, seed, 0.09);
      if (hash(x, y >> 1, seed + 1) > 0.92) c = boneDark;
      return c;
    };
    s.part("head", (f, x, y, w, h) => {
      let c = boned(x, y, 121);
      if (f === "top" || f === "back") c = shade(c, 0.95);
      if (f === "front") {
        // Deep eye sockets with a dim spark, a nose hole, and a row of teeth.
        for (const ex of [2, w - 7]) {
          if (y >= 5 && y < 9 && x >= ex && x < ex + 5) c = y === 5 || x === ex ? boneShadow : [12, 10, 10];
          if (y === 7 && x === ex + 2) c = [120, 150, 170];
        }
        if (y >= 10 && y < 12 && x >= w / 2 - 1 && x < w / 2 + 1) c = [16, 12, 10];
        if (y >= 12 && y < 15 && x >= 3 && x < w - 3) c = (x + 1) % 2 === 0 ? boneShadow : [232, 228, 214]; // teeth
        if (y >= 14) c = shade(c, 0.9);
      }
      if ((f === "left" || f === "right") && y >= 6 && y < 8 && x >= 4 && x < 10) c = shade(c, 0.7); // temple hollow
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      let c = boned(x, y, 122);
      if (f === "front") {
        // A ribcage: curved ribs around a dark gap, with the breastbone down the middle.
        const mid = Math.abs(x - (w - 1) / 2);
        if (y < h - 3 && y % 3 === 1 && mid > 1) c = shade(c, 0.78);
        else if (y < h - 3 && mid > 1) c = [24, 20, 16];
        if (mid <= 1) c = boned(x, y, 125);
      }
      if (f === "back" && Math.abs(x - (w - 1) / 2) <= 1) c = boneDark; // the spine
      return c;
    });
    s.part("pelvis", (f, x, y, w, h) => boned(x, y, 126));
    s.part("spine", (f, x, y, w, h) => boneDark);
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y % 8 === 4 ? boneShadow : boned(x, y, 124)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y % 12 === 6 || y % 12 === 7 ? boneShadow : boned(x, y, 127)));
    for (const bow of ["bowGrip", "bowUp", "bowDown"]) s.part(bow, (f, x, y, w, h) => grain(wood, x, y, 128, 0.2));
    s.part("string", () => [222, 216, 190]);
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.6 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    // The bow arm stays up; the string arm draws back before each shot.
    const draw = st.attack < 1 ? (1 - st.attack) * 0.9 : 0;
    const aiming = (st.aim ?? 0) > 0;
    p.armL.rotation.x = aiming ? -1.45 - st.headPitch * 0.5 : -0.25 + swing * 0.5;
    p.armR.rotation.x = aiming ? -1.2 - draw * 0.5 : swing * -0.5 - 0.1;
    p.armL.rotation.z = -0.1;
    p.armR.rotation.z = aiming ? 0.5 + draw * 0.4 : 0.1;
    p.body.rotation.z = Math.sin(st.walkPhase * 0.5) * 0.04 * st.walk;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

const SPIDER = {
  parts: [
    { name: "body", size: [8, 7, 11], pivot: [0, 5, 2], from: [-4, -3.5, -3.5] },
    { name: "abdomen", size: [9, 9, 9], pivot: [0, 5, -7], from: [-4.5, -4.5, -4.5], parent: "body", rigid: true },
    { name: "head", size: [5, 5, 4], pivot: [0, 5, 7], from: [-2.5, -2.5, 0], parent: "body", rigid: true },
    { name: "leg1L", size: [8, 1, 1], pivot: [-4, 6, 3], from: [-8, -0.5, -0.5] },
    { name: "leg2L", size: [8, 1, 1], pivot: [-4, 6, 1], from: [-8, -0.5, -0.5] },
    { name: "leg3L", size: [8, 1, 1], pivot: [-4, 6, -1], from: [-8, -0.5, -0.5] },
    { name: "leg4L", size: [8, 1, 1], pivot: [-4, 6, -3], from: [-8, -0.5, -0.5] },
    { name: "leg1R", size: [8, 1, 1], pivot: [4, 6, 3], from: [0, -0.5, -0.5] },
    { name: "leg2R", size: [8, 1, 1], pivot: [4, 6, 1], from: [0, -0.5, -0.5] },
    { name: "leg3R", size: [8, 1, 1], pivot: [4, 6, -1], from: [0, -0.5, -0.5] },
    { name: "leg4R", size: [8, 1, 1], pivot: [4, 6, -3], from: [0, -0.5, -0.5] },
  ],
  paint(s) {
    const fur = hex(0x1c1a22);
    const furLight = hex(0x332f3d);
    const marking = hex(0x8a2f3a);
    const eye = hex(0xc23b3b);
    const spiderTex = (x, y, seed) => grain(mix(fur, furLight, hash(x >> 1, y >> 1, seed) * 0.5), x, y, seed + 1, 0.16);
    s.part("body", (f, x, y, w, h) => spiderTex(x, y, 131));
    s.part("abdomen", (f, x, y, w, h) => {
      let c = spiderTex(x, y, 132);
      if (f !== "bottom" && ((x + y) % 6 === 0)) c = grain(marking, x, y, 133, 0.15);
      return c;
    });
    s.part("head", (f, x, y, w, h) => {
      let c = spiderTex(x, y, 134);
      if (f === "front" && y >= 1 && y < 3) {
        if (x === 0 || x === 1 || x === w - 2 || x === w - 1) c = eye;
      }
      return c;
    });
    for (const leg of ["leg1L", "leg2L", "leg3L", "leg4L", "leg1R", "leg2R", "leg3R", "leg4R"]) {
      s.part(leg, (f, x, y, w, h) => spiderTex(x, y, 135));
    }
  },
  animate(p, st) {
    const t = st.walkPhase;
    const legs = ["leg1L", "leg2L", "leg3L", "leg4L", "leg1R", "leg2R", "leg3R", "leg4R"];
    for (let i = 0; i < legs.length; i++) {
      const side = i < 4 ? 1 : -1;
      const phase = t + (i % 4) * 1.5 + (i < 4 ? 0 : Math.PI);
      const swing = Math.sin(phase) * 0.35 * st.walk;
      p[legs[i]].rotation.z = side * (0.5 + swing);
      p[legs[i]].rotation.y = Math.cos(phase) * 0.2 * st.walk;
    }
    p.body.rotation.y = st.headYaw * 0.4;
  },
};

const COW = {
  parts: [
    { name: "body", size: [14, 12, 20], pivot: [0, 11, 0], from: [-7, 0, -10] },
    { name: "head", size: [7, 7, 6], pivot: [0, 15, 10], from: [-3.5, -5, 0] },
    { name: "earL", size: [1, 2, 3], pivot: [-3.5, 18, 12], from: [-3, -1, -1.5], parent: "head", rigid: true },
    { name: "earR", size: [1, 2, 3], pivot: [3.5, 18, 12], from: [2, -1, -1.5], parent: "head", rigid: true },
    { name: "tail", size: [1, 6, 1], pivot: [0, 14, -10], from: [-0.5, -6, -1], parent: "body" },
    { name: "legFL", size: [4, 11, 4], pivot: [-4.5, 11, 7], from: [-2, -11, -2] },
    { name: "legFR", size: [4, 11, 4], pivot: [4.5, 11, 7], from: [-2, -11, -2] },
    { name: "legBL", size: [4, 11, 4], pivot: [-4.5, 11, -7], from: [-2, -11, -2] },
    { name: "legBR", size: [4, 11, 4], pivot: [4.5, 11, -7], from: [-2, -11, -2] },
  ],
  paint(s) {
    const hideA = hex(0x3a2e26);
    const hideB = hex(0xe8dfce);
    const nose = hex(0x2a2320);
    const hoof = hex(0x18130f);
    const patchy = (x, y, w, h, seed, top) => {
      const p1 = hash(Math.floor(x / 3), Math.floor((y + (top ? 0 : 4)) / 3), seed);
      const p2 = hash(Math.floor(x / 5) + 11, Math.floor(y / 5) + 7, seed + 1);
      const dark = p1 > 0.42 || p2 > 0.78;
      return grain(dark ? hideA : hideB, x, y, seed + 2, 0.1);
    };
    s.part("body", (f, x, y, w, h) => (f === "bottom" ? grain(hideB, x, y, 141, 0.1) : patchy(x, y, w, h, 142, f === "top")));
    s.part("head", (f, x, y, w, h) => {
      if (f === "front" && y >= h - 3 && x >= 2 && x < w - 2) return grain(hex(0xd9a793), x, y, 143, 0.1); // muzzle
      if (f === "front" && y === h - 4 && (x === 2 || x === w - 3)) return nose;
      return patchy(x, y, w, h, 144, f === "top");
    });
    for (const ear of ["earL", "earR"]) s.part(ear, () => grain(hideA, 0, 0, 145, 0.1));
    s.part("tail", (f, x, y, w, h) => (y > h - 3 ? grain(hex(0x1c1712), x, y, 146, 0.15) : grain(hideA, x, y, 147, 0.1)));
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) {
      s.part(leg, (f, x, y, w, h) => (y >= h - 2 ? grain(hoof, x, y, 148, 0.15) : patchy(x, y, w, h, 149, false)));
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.4 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    p.tail.rotation.x = Math.sin(st.time * 2) * 0.15;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch + st.graze * 0.85;
  },
};

const PIG = {
  parts: [
    { name: "body", size: [10, 8, 15], pivot: [0, 7, 0], from: [-5, 0, -7.5] },
    { name: "head", size: [6, 6, 5], pivot: [0, 9, 7.5], from: [-3, -3, 0] },
    { name: "snout", size: [3, 2, 1], pivot: [0, 8, 12.5], from: [-1.5, -1, 0], parent: "head", rigid: true },
    { name: "earL", size: [2, 2, 1], pivot: [-2.5, 12, 8], from: [-1.5, 0, -0.5], parent: "head", rigid: true },
    { name: "earR", size: [2, 2, 1], pivot: [2.5, 12, 8], from: [-0.5, 0, -0.5], parent: "head", rigid: true },
    { name: "legFL", size: [3, 6, 3], pivot: [-3, 6, 5], from: [-1.5, -6, -1.5] },
    { name: "legFR", size: [3, 6, 3], pivot: [3, 6, 5], from: [-1.5, -6, -1.5] },
    { name: "legBL", size: [3, 6, 3], pivot: [-3, 6, -5], from: [-1.5, -6, -1.5] },
    { name: "legBR", size: [3, 6, 3], pivot: [3, 6, -5], from: [-1.5, -6, -1.5] },
  ],
  paint(s) {
    const skinA = hex(0xdf9c92);
    const skinB = hex(0xc47f79);
    const pink = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.5), x, y, seed + 1, 0.1);
    s.part("body", (f, x, y, w, h) => pink(x, y, 151));
    s.part("head", (f, x, y, w, h) => pink(x, y, 152));
    s.part("snout", (f, x, y, w, h) => {
      if (f === "front" && (x === 0 || x === w - 1)) return [40, 20, 20];
      return grain(hex(0xe8b0a6), x, y, 153, 0.08);
    });
    for (const ear of ["earL", "earR"]) s.part(ear, () => pink(1, 1, 154));
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) {
      s.part(leg, (f, x, y, w, h) => (y >= h - 1 ? [40, 24, 22] : pink(x, y, 155)));
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.45 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch + st.graze * 0.7;
  },
};

const CHICKEN = {
  parts: [
    { name: "body", size: [6, 7, 8], pivot: [0, 8, 0], from: [-3, -3.5, -4] },
    // The neck rises from the front of the body to the head (there was none:
    // the head floated a hand's width above the body).
    { name: "neck", size: [2, 4, 2], pivot: [0, 10, 3], from: [-1, 0, -0.5], parent: "body", rigid: true },
    { name: "head", size: [4, 4, 4], pivot: [0, 14, 3], from: [-2, -1, -0.5], parent: "body" },
    { name: "beak", size: [2, 2, 2], pivot: [0, 15, 6.5], from: [-1, -1, 0], parent: "head", rigid: true },
    { name: "wattle", size: [1, 2, 1], pivot: [0, 14, 6], from: [-0.5, -1.5, 0.5], parent: "head", rigid: true },
    { name: "comb", size: [1, 2, 3], pivot: [0, 17, 3], from: [-0.5, 0, 0], parent: "head", rigid: true },
    { name: "wingL", size: [1, 4, 5], pivot: [-3, 9, 0], from: [-1, -4, -2.5], parent: "body" },
    { name: "wingR", size: [1, 4, 5], pivot: [3, 9, 0], from: [0, -4, -2.5], parent: "body" },
    { name: "tail", size: [1, 5, 3], pivot: [0, 10, -4], from: [-0.5, -1, -3], parent: "body", rigid: true },
    { name: "legL", size: [1, 4, 1], pivot: [-1.5, 4, 0], from: [-0.5, -4, -0.5] },
    { name: "legR", size: [1, 4, 1], pivot: [1.5, 4, 0], from: [-0.5, -4, -0.5] },
  ],
  paint(s) {
    const white = hex(0xf2ece0);
    const brown = hex(0x8a5a34);
    const comb = hex(0xc23b3b);
    const beakC = hex(0xe8b23a);
    const feather = (x, y, seed) => grain(mix(white, brown, hash(x >> 1, y >> 2, seed) * 0.3), x, y, seed + 1, 0.12);
    s.part("body", (f, x, y, w, h) => feather(x, y, 161));
    s.part("neck", (f, x, y, w, h) => feather(x, y, 165));
    s.part("head", (f, x, y, w, h) => {
      // An eye on each side of the head, near the front.
      if ((f === "left" || f === "right") && y === 3 && fromFront(f, x, w) === 2) return [20, 16, 12];
      return feather(x, y, 162);
    });
    s.part("beak", () => beakC);
    s.part("wattle", () => comb);
    s.part("comb", () => comb);
    for (const wing of ["wingL", "wingR"]) s.part(wing, (f, x, y, w, h) => feather(x, y, 163));
    s.part("tail", (f, x, y, w, h) => feather(x, y, 164));
    for (const leg of ["legL", "legR"]) s.part(leg, () => beakC);
  },
  animate(p, st) {
    // Pecking: the head bobs forward and down while the chicken grazes, and
    // nods a little as it walks.
    const graze = st.graze ?? 0;
    const peck = graze * (0.35 + Math.max(0, Math.sin(st.time * 7)) * 0.8) + st.walk * Math.sin(st.walkPhase * 2) * 0.12;
    p.legL.rotation.x = Math.sin(st.walkPhase) * 0.6 * st.walk;
    p.legR.rotation.x = -Math.sin(st.walkPhase) * 0.6 * st.walk;
    p.wingL.rotation.z = 0.15 + Math.sin(st.time * 6) * 0.06 * st.walk;
    p.wingR.rotation.z = -0.15 - Math.sin(st.time * 6) * 0.06 * st.walk;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch + peck;
    // The head's rest height above the body pivot: (14 - 8) model pixels.
    p.head.position.y = 6 * PX - graze * 0.03;
  },
};

// Small flying/decorative critters (butterflies, parrots, fish): a lighter
// rig, animated by simple wing/tail flaps rather than the walk cycle.
// The butterfly's wings are flat panels hinged at the sides of its body; they
// flap up and down together (they used to be upright and flapped downward).
const BUTTERFLY = {
  parts: [
    { name: "body", size: [1, 1, 4], pivot: [0, 0, 0], from: [-0.5, -0.5, -2] },
    { name: "head", size: [1, 1, 1], pivot: [0, 0, 2], from: [-0.5, -0.5, 0], parent: "body", rigid: true },
    { name: "antL", size: [1, 1, 2], pivot: [0, 0, 3], from: [-1.5, 0, 0], parent: "body", rigid: true },
    { name: "antR", size: [1, 1, 2], pivot: [0, 0, 3], from: [0.5, 0, 0], parent: "body", rigid: true },
    { name: "wingL", size: [6, 1, 5], pivot: [-0.5, 0.5, 0], from: [-6, -0.5, -2.5] },
    { name: "wingR", size: [6, 1, 5], pivot: [0.5, 0.5, 0], from: [0, -0.5, -2.5] },
  ],
  paint(s) {
    const orange = hex(0xf08a1c);
    const orange2 = hex(0xf6b13a);
    const black = hex(0x1c1410);
    const white = hex(0xfff3d6);
    const wingPixel = (part, x, y, w, h) => {
      // x runs across the wing; the body edge is the right side of the left
      // wing and the left side of the right wing. y: 0 = back, h - 1 = front.
      const d = part === "wingL" ? w - 1 - x : x; // 0 at the body
      const t = d / (w - 1); // 0 body ... 1 tip
      const front = y / (h - 1);
      let c = mix(orange2, orange, Math.min(1, t * 1.2));
      // Dark veins fanning out from the body, and a black border with white dots.
      if (Math.abs(y - (h - 1) * (0.25 + 0.5 * t)) < 0.7 && d > 1) c = black;
      if (d === w - 1 || y === 0 || y === h - 1 || d > w - 3) c = black;
      if ((d === w - 3 || d === w - 4) && y % 3 === 1 && y > 0 && y < h - 1) c = white;
      if (front < 0.3 && t > 0.3 && t < 0.85 && (y + d) % 4 === 0) c = shade(c, 0.85); // hindwing markings
      return c;
    };
    s.part("body", () => hex(0x2a2018));
    s.part("head", () => hex(0x2a2018));
    s.part("antL", () => hex(0x2a2018));
    s.part("antR", () => hex(0x2a2018));
    for (const wing of ["wingL", "wingR"]) {
      s.part(wing, (f, x, y, w, h) => {
        if (f === "top" || f === "bottom") return wingPixel(wing, x, y, w, h);
        return shade(orange, 0.5);
      });
    }
  },
  animate(p, st) {
    // Flap between slightly above and well above the body's plane (radians).
    const a = 0.25 + (Math.sin(st.time * 16) * 0.5 + 0.5) * 0.85;
    p.wingL.rotation.z = -a; // the left wing extends toward -X, so up is negative
    p.wingR.rotation.z = a;
    // A slight nose bob with each flap.
    p.body.rotation.x = Math.sin(st.time * 16) * 0.08;
  },
};

// The parrot: a scarlet macaw. It sits upright on a branch (body leaning a
// little forward, wings folded along its sides, the long tail hanging down)
// and flies with its body tipped forward and big wings beating; a round red
// head with a white face patch, a pale hooked upper beak over a dark lower
// one, yellow and blue bands on the wings, and a long red-and-blue tail.
const PARROT = {
  parts: [
    { name: "body", size: [4, 6, 4], pivot: [0, 4, 0], from: [-2, -2.5, -2] },
    { name: "head", size: [4, 4, 4], pivot: [0, 7.5, 0.4], from: [-2, -0.5, -1.6], parent: "body" },
    { name: "beakTop", size: [2, 2, 1.5], pivot: [0, 8.5, 2.4], from: [-1, -1.2, 0], parent: "head", rigid: true },
    { name: "beakHook", size: [1, 1.5, 1], pivot: [0, 8.5, 2.4], from: [-0.5, -2.4, 1], parent: "head", rigid: true },
    { name: "beakLow", size: [1.6, 1, 1.2], pivot: [0, 8.5, 2.4], from: [-0.8, -2.2, -0.1], parent: "head", rigid: true },
    { name: "wingL", size: [1, 5.5, 4], pivot: [-2, 6.2, 0.2], from: [-1, -5.5, -2.4], parent: "body" },
    { name: "wingR", size: [1, 5.5, 4], pivot: [2, 6.2, 0.2], from: [0, -5.5, -2.4], parent: "body" },
    { name: "tail", size: [2, 1, 8], pivot: [0, 2, -1.6], from: [-1, -0.5, -8], parent: "body" },
    { name: "legL", size: [1, 2, 1], pivot: [-1, 1.5, 0.3], from: [-0.5, -2, -0.5], parent: "body" },
    { name: "legR", size: [1, 2, 1], pivot: [1, 1.5, 0.3], from: [-0.5, -2, -0.5], parent: "body" },
  ],
  paint(s) {
    const red = hex(0xd8231f);
    const red2 = hex(0xb3140f);
    const yellow = hex(0xf5c518);
    const blue = hex(0x1f5fd0);
    const blue2 = hex(0x2a86e6);
    const white = hex(0xf4efe6);
    const horn = hex(0xe9dcc0);
    const dark = hex(0x1e1a18);
    const feather = (c, x, y, seed) => grain(c, x, y, seed, 0.12);
    s.part("body", (f, x, y, w, h) => {
      if (f === "bottom") return feather(red2, x, y, 171);
      // A slightly darker back, fine feather rows.
      const c = f === "back" ? red2 : red;
      return y % 3 === 2 ? shade(feather(c, x, y, 172), 0.9) : feather(c, x, y, 172);
    });
    s.part("head", (f, x, y, w, h) => {
      let c = feather(red, x, y, 173);
      // The bare white face patch around the eye, a black eye with a glint.
      if (f === "left" || f === "right") {
        const fx = fromFront(f, x, w);
        if (fx < w * 0.6 && y > h * 0.3 && y < h * 0.85) c = grain(white, x, y, 174, 0.05);
        if (fx === 2 && y === Math.floor(h * 0.45)) c = dark;
        if (fx === 3 && y === Math.floor(h * 0.45)) c = [30, 26, 24];
        if (fx === 2 && y === Math.floor(h * 0.45) - 1) c = [250, 248, 240];
      }
      if (f === "front" && y > h * 0.35) c = grain(white, x, y, 175, 0.05);
      return c;
    });
    s.part("beakTop", (f, x, y) => grain(horn, x, y, 176, 0.08));
    s.part("beakHook", (f, x, y, w, h) => (y > h * 0.5 ? dark : grain(horn, x, y, 177, 0.08)));
    s.part("beakLow", () => dark);
    for (const wing of ["wingL", "wingR"]) {
      s.part(wing, (f, x, y, w, h) => {
        // Top of the wing red, then a yellow band, then blue flight feathers.
        const t = f === "top" ? 0 : f === "bottom" ? 1 : y / (h - 1);
        let c = t < 0.28 ? red : t < 0.5 ? yellow : t < 0.8 ? blue2 : blue;
        if (t >= 0.5 && (x + Math.floor(y / 2)) % 3 === 0) c = shade(c, 0.85); // feather edges
        return feather(c, x, y, 178);
      });
    }
    s.part("tail", (f, x, y, w, h) => {
      // Long red feathers tipped with blue.
      const along = f === "top" || f === "bottom" ? y / (h - 1) : f === "back" ? 1 : f === "front" ? 0 : 1 - fromFront(f, x, w) / (w - 1);
      const c = along > 0.6 ? blue : along > 0.45 ? mix(red, blue, (along - 0.45) / 0.15) : red;
      return feather(c, x, y, 179);
    });
    for (const leg of ["legL", "legR"]) s.part(leg, () => hex(0x5b5147));
  },
  animate(p, st) {
    // st.perch: 0 flying ... 1 sitting on a branch.
    const k = st.perch ?? 0;
    const fly = 1 - k;
    const beat = Math.sin(st.time * 12);
    // The body tips forward in flight and sits upright on a perch.
    p.body.rotation.x = 0.95 * fly + 0.18 * k + Math.sin(st.time * 1.7) * 0.03 * k;
    // Wings: spread and beating in flight, folded along the sides when perched.
    const spread = fly * (1.25 + beat * 0.55);
    p.wingL.rotation.z = -(0.06 + spread);
    p.wingR.rotation.z = 0.06 + spread;
    p.wingL.rotation.x = p.wingR.rotation.x = -0.35 * fly;
    // The tail hangs down behind when perched, streams out behind in flight.
    // (Counter the body's tilt: straight back in flight, hanging down on a perch.)
    p.tail.rotation.x = -(0.95 * fly + 1.3 * k) + Math.sin(st.time * 2) * 0.05;
    // Legs tucked in flight.
    p.legL.rotation.x = p.legR.rotation.x = -1.2 * fly;
    // The head looks around when perched; level in flight.
    p.head.rotation.y = st.headYaw + k * Math.sin(st.time * 0.9) * 0.5;
    p.head.rotation.x = -0.9 * fly - st.headPitch + k * Math.sin(st.time * 1.3) * 0.1;
  },
};

const FISH = {
  parts: [
    { name: "body", size: [3, 4, 10], pivot: [0, 0, 0], from: [-1.5, -2, -5] },
    { name: "tail", size: [1, 4, 4], pivot: [0, 0, -5], from: [-0.5, -2, -4], parent: "body" },
    { name: "finTop", size: [1, 2, 4], pivot: [0, 2, 0], from: [-0.5, 0, -2], parent: "body", rigid: true },
  ],
  paint(s) {
    const hues = [hex(0xe8863a), hex(0x4cc9f0), hex(0xc9184a), hex(0xffd166)];
    const hue = hues[Math.floor(hash(2, 5, s.seed) * hues.length)];
    s.part("body", (f, x, y, w, h) => (f === "bottom" ? shade(hue, 0.7) : grain(hue, x, y, 181, 0.14)));
    s.part("tail", () => shade(hue, 0.85));
    s.part("finTop", () => shade(hue, 0.9));
  },
  animate(p, st) {
    const wig = Math.sin(st.time * 7) * 0.35;
    p.tail.rotation.y = wig;
    p.body.rotation.y = st.headYaw * 0.5 + Math.sin(st.time * 3.5) * 0.15;
  },
};

const VILLAGER = {
  parts: [
    { name: "legL", size: [4, 11, 4], pivot: [-2, 11, 0], from: [-2, -11, -2] },
    { name: "legR", size: [4, 11, 4], pivot: [2, 11, 0], from: [-2, -11, -2] },
    { name: "body", size: [8, 11, 5], pivot: [0, 11, 0], from: [-4, 0, -2.5] },
    { name: "head", size: [7, 7, 7], pivot: [0, 22, 0], from: [-3.5, 0, -3.5], parent: "body" },
    { name: "nose", size: [2, 2, 2], pivot: [0, 26, 4.5], from: [-1, -1, 0], parent: "head", rigid: true },
    { name: "armL", size: [3, 10, 3], pivot: [-5.5, 21, 0], from: [-1.5, -9, -1.5], parent: "body" },
    { name: "armR", size: [3, 10, 3], pivot: [5.5, 21, 0], from: [-1.5, -9, -1.5], parent: "body" },
  ],
  // (Round 11) A Survival world's villager wears its trade (variant: the
  // profession's number + 1, see VILLAGER_DRESS); 0 is the Missions villager.
  paint(s, v = 0) {
    const dress = v > 0 ? VILLAGER_DRESS[(v - 1) % VILLAGER_DRESS.length] : null;
    const skin = hex(0xd9a066);
    const robe = hex(dress ? dress.robe : 0x8a6a3c);
    const robeDark = dress ? shade(robe, 0.76) : hex(0x6a4f2b);
    const trim = hex(dress ? dress.trim : 0xb9925a);
    const pants = hex(0x4a4438);
    const cloth = (x, y, seed, base) => grain(base, x, y, seed, 0.1);
    s.part("head", (f, x, y, w, h) => {
      let c = grain(skin, x, y, 91, 0.08);
      if (f === "top") c = grain(mix(skin, hex(0x3a2a1c), 0.5), x, y, 92, 0.15); // hair
      // A hat (straw, a cap, a hood): its top and a band round the head.
      if (dress?.hat && (f === "top" || (f !== "bottom" && y < 3))) c = grain(hex(dress.hat), x, y, 90, 0.14);
      if (dress?.patch && f === "front" && y >= 1 && y < 5 && x >= w - 5 && x < w - 1) c = [26, 22, 20]; // an eye patch
      if (f === "front") {
        if (y >= 2 && y < 4 && (x === 1 || x === w - 2)) c = [30, 24, 20]; // eyes
        if (y === 5) c = shade(c, 0.85); // mouth shadow line
      }
      return c;
    });
    s.part("nose", () => hex(0xc98f57));
    s.part("body", (f, x, y, w, h) => {
      if (f === "front" && y < 3 && x >= 2 && x < 6) return grain(trim, x, y, 93, 0.1); // collar
      let c = cloth(x, y, 94, robe);
      if ((x + y) % 7 === 0) c = cloth(x, y, 95, robeDark);
      if (f === "front" && y >= h - 3) c = grain(trim, x, y, 96, 0.1); // hem band
      // An apron down the front (a butcher's, a smith's), stained or sooty.
      if (dress?.apron && f === "front" && y >= 6 && x >= 3 && x < w - 3) {
        c = grain(hex(dress.apron), x, y, 89, 0.12);
        if (dress.stain && hash(x >> 1, y >> 1, 88) > 0.82) c = hex(dress.stain);
      }
      return c;
    });
    for (const arm of ["armL", "armR"]) {
      s.part(arm, (f, x, y, w, h) => (y >= h - 2 || f === "bottom" ? grain(skin, x, y, 97, 0.08) : cloth(x, y, 98, robe)));
    }
    for (const leg of ["legL", "legR"]) {
      s.part(leg, (f, x, y, w, h) => grain(pants, x, y, 99, 0.1));
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.55 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.armL.rotation.x = -swing * 0.6;
    p.armR.rotation.x = swing * 0.6;
    p.body.rotation.z = Math.sin(st.walkPhase * 0.5) * 0.04 * st.walk;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// The player, seen in third person (F5): an original "wayfarer" with auburn
// hair, a moss-green tunic, a leather satchel strap and belt, rolled sleeves,
// slate trousers and worn boots. Same proportions as other humanoids.
const PLAYER = {
  parts: [
    { name: "legL", size: [4, 12, 4], pivot: [-2, 12, 0], from: [-2, -12, -2] },
    { name: "legR", size: [4, 12, 4], pivot: [2, 12, 0], from: [-2, -12, -2] },
    { name: "body", size: [8, 12, 4], pivot: [0, 12, 0], from: [-4, 0, -2] },
    { name: "head", size: [8, 8, 8], pivot: [0, 24, 0], from: [-4, 0, -4], parent: "body" },
    // (The model faces +Z: its right hand is on the -X side. Round 8: the
    // arms were the wrong way round, so the item was in the left hand.)
    { name: "armL", size: [4, 12, 4], pivot: [6, 22, 0], from: [-2, -10, -2], parent: "body" },
    { name: "armR", size: [4, 12, 4], pivot: [-6, 22, 0], from: [-2, -10, -2], parent: "body" },
  ],
  paint(s) {
    const skin = hex(0xd29a6e);
    const skinShade = hex(0xb57f57);
    const hair = hex(0x7a3a1c);
    const hairDark = hex(0x552510);
    const tunic = hex(0x4f7a3a);
    const tunicDark = hex(0x3a5b2a);
    const leather = hex(0x6b4424);
    const buckle = hex(0xd8b04a);
    const trousers = hex(0x3e4a5c);
    const boot = hex(0x4a3222);
    const hairAt = (x, y, seed) => grain(mix(hair, hairDark, hash(x, y >> 1, seed) * 0.8), x, y, seed + 1, 0.12);
    const cloth = (x, y, seed, a, b) => grain(mix(a, b, hash(x >> 1, y >> 2, seed) * 0.5), x, y, seed + 1, 0.08);
    s.part("head", (f, x, y, w, h) => {
      let c = grain(skin, x, y, 201, 0.06);
      if (f === "top") return hairAt(x, y, 202);
      if (f === "bottom") return grain(skinShade, x, y, 203, 0.06);
      // A thick, uneven mop of hair down the back and sides.
      const fringe = f === "front" ? 3 + Math.floor(hash(x >> 1, 0, 204) * 2) : f === "back" ? 12 : 5 + Math.floor(hash(x, 0, 205) * 3);
      if (y < fringe) return hairAt(x, y, 206);
      if (f === "front") {
        // Eyes: white, a green iris and a dark pupil; brows; a small mouth.
        for (const ex of [3, 9]) {
          if (y === 7 && x >= ex && x < ex + 4) c = shade(hairDark, 1.1); // brows
          if (y >= 8 && y < 10 && x >= ex && x < ex + 4) {
            const k = x - ex;
            c = k === 0 || k === 3 ? [236, 232, 226] : y === 8 && k === (ex === 3 ? 2 : 1) ? [24, 30, 22] : [58, 128, 72];
          }
        }
        if (y === 11 && (x === 7 || x === 8)) c = skinShade; // nose shadow
        if (y === 13 && x >= 6 && x < 10) c = hex(0x8c4f3c); // mouth
        if (y >= 10 && y < 12 && (x === 2 || x === 13)) c = mix(c, [220, 120, 110], 0.25); // cheeks
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      if (f === "bottom") return cloth(x, y, 210, tunicDark, tunicDark);
      let c = cloth(x, y, 211, tunic, tunicDark);
      // Collar opening, belt with a buckle, and a satchel strap across the chest.
      if (f === "front" && y < 3 && x >= 6 && x < 10) c = grain(skin, x, y, 212, 0.05);
      if (f === "front" && y === 3 && x >= 5 && x < 11) c = tunicDark;
      if (y >= 16 && y < 19) c = grain(leather, x, y, 213, 0.12);
      if (f === "front" && y >= 16 && y < 19 && x >= 7 && x < 9) c = buckle;
      if (f === "front" && Math.abs(x - (w - 1 - y * 0.62)) < 1.2 && y < 16) c = grain(shade(leather, 1.1), x, y, 214, 0.1);
      if (f === "back" && Math.abs(x - y * 0.62) < 1.2 && y < 16) c = grain(shade(leather, 1.1), x, y, 215, 0.1);
      if (y >= h - 2) c = shade(c, 0.85); // hem
      return c;
    });
    for (const arm of ["armL", "armR"]) {
      s.part(arm, (f, x, y, w, h) => {
        if (f === "top" || y < 9) return cloth(x, y, 220, tunic, tunicDark);
        if (y < 11) return grain(shade(tunic, 1.12), x, y, 221, 0.06); // rolled cuff
        return grain(f === "bottom" ? skinShade : skin, x, y, 222, 0.06);
      });
    }
    for (const leg of ["legL", "legR"]) {
      s.part(leg, (f, x, y, w, h) => {
        if (f === "bottom" || y >= h - 7) {
          let c = grain(boot, x, y, 230, 0.14);
          if (y === h - 7) c = shade(boot, 1.25); // boot cuff
          if (f !== "bottom" && y >= h - 2) c = shade(boot, 0.7); // sole
          return c;
        }
        return cloth(x, y, 231, trousers, shade(trousers, 0.85));
      });
    }
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.7 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.armL.rotation.x = -swing * 0.8;
    // The right arm swings with the walk, chops when mining or attacking,
    // and is raised to aim when holding a gun.
    const chop = Math.sin(st.swing * Math.PI);
    const kick = st.kick || 0; // a shot's recoil: the muzzle jumps up
    p.armR.rotation.x = st.aim ? -1.35 - st.headPitch * 0.9 - kick * 0.3 : swing * 0.8 - chop * 1.6;
    p.armR.rotation.z = st.aim ? 0 : -chop * 0.3;
    p.armR.rotation.y = st.aim === "two" ? 0.2 : 0;
    p.armL.rotation.x = st.aim === "two" ? -1.2 - st.headPitch * 0.9 - kick * 0.2 : p.armL.rotation.x;
    p.armL.rotation.y = st.aim === "two" ? -0.45 : 0;
    // Drawing a bow: the bow arm (left) straight out where they look, the
    // string hand (right) pulled back to the cheek.
    if (st.aim === "bow") {
      const d = st.draw || 0;
      p.armL.rotation.x = -1.5 - st.headPitch * 0.95;
      p.armL.rotation.y = -0.12;
      p.armL.rotation.z = 0;
      p.armR.rotation.x = -1.55 - st.headPitch * 0.95;
      p.armR.rotation.y = 0.55 + d * 0.55;
      p.armR.rotation.z = 0;
    }
    p.body.rotation.x = st.sneak ? 0.45 : 0;
    p.head.rotation.x = -st.headPitch - (st.sneak ? 0.45 : 0);
    p.head.rotation.y = st.headYaw;
  },
};

// A small grey-green alien in a silver suit: an oversized head with huge
// glossy black eyes, thin limbs, and a laser gun in its right hand (the
// gun is part of the arm, so it aims when the arm comes up).
// ---------- Aliens ----------
// Three kinds of crew from a crashed UFO, all on one rig (animate below):
//   green: a small grey-green alien in a silver suit with a laser pistol;
//   gray:  a tall, thin sharpshooter with huge black eyes and a long rifle;
//   red:   a broad armoured brute with horns and a glowing plasma cannon.
// The gun is a box continuing the arm past the hand: raised toward the target
// the whole arm points along +Z (the direction the alien faces).

function alienAnimate(p, st) {
  const swing = Math.sin(st.walkPhase) * 0.8 * st.walk;
  p.legL.rotation.x = swing;
  p.legR.rotation.x = -swing;
  p.armL.rotation.x = -swing * 0.7;
  // The gun arm comes up to aim at its target.
  const aim = st.aim ?? 0;
  const recoil = st.attack < 1 ? (1 - st.attack) * 0.22 : 0;
  p.armR.rotation.x = aim > 0 ? -1.5 - st.headPitch * 0.9 + recoil : swing * 0.7 - 0.2;
  p.armR.rotation.z = 0;
  p.body.rotation.x = 0.05;
  p.head.rotation.x = -st.headPitch;
  p.head.rotation.y = st.headYaw;
  p.head.rotation.z = Math.sin(st.time * 1.3) * 0.06; // curious tilt
}

// The alien's big almond eyes on a head's front face (green and gray).
function almondEyes(c, x, y, w, h, eye, big) {
  for (const [cx, dir] of [[w * 0.27, -1], [w * 0.73, 1]]) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - (h * 0.5 - dx * dir * 0.35);
    if ((dx * dx) / (big ? 20 : 12) + (dy * dy) / (big ? 9 : 5.5) < 1) c = eye;
    if (Math.abs(dx + dir * 1.2) < 0.8 && Math.abs(y - (h * 0.42)) < 0.8) c = [160, 200, 190];
  }
  return c;
}

const ALIEN = {
  parts: [
    { name: "legL", size: [3, 9, 3], pivot: [-1.5, 9, 0], from: [-1.5, -9, -1.5] },
    { name: "legR", size: [3, 9, 3], pivot: [1.5, 9, 0], from: [-1.5, -9, -1.5] },
    { name: "body", size: [6, 8, 3], pivot: [0, 9, 0], from: [-3, 0, -1.5] },
    { name: "head", size: [10, 9, 9], pivot: [0, 17, 0], from: [-5, 0, -4.5], parent: "body" },
    { name: "armL", size: [2, 9, 2], pivot: [-4, 16, 0], from: [-1, -8, -1], parent: "body" },
    { name: "armR", size: [2, 9, 2], pivot: [4, 16, 0], from: [-1, -8, -1], parent: "body" },
    { name: "gun", size: [2, 6, 3], pivot: [4, 16, 0], from: [-1, -14, -1.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const skinA = hex(0x86d160);
    const skinB = hex(0x5fae47);
    const suit = hex(0xb8c2cc);
    const suitDark = hex(0x7e8a96);
    const eye = [8, 10, 14];
    const green = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.7), x, y, seed + 1, 0.08);
    s.part("head", (f, x, y, w, h) => {
      let c = green(x, y, 301);
      if (f === "top") c = shade(c, 1.05);
      if (f === "bottom") c = shade(c, 0.8);
      if (f === "front") {
        c = almondEyes(c, x, y, w, h, eye, false);
        if (y === 14 && x >= 8 && x < 12) c = shade(c, 0.6); // a small mouth
        if (y >= 11 && y < 13 && (x === 9 || x === 10)) c = shade(c, 0.85); // nostrils
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      let c = grain(suit, x, y, 311, 0.08);
      if (y >= 11 && y < 13) c = grain(suitDark, x, y, 312, 0.1); // belt
      if (f === "front" && y >= 11 && y < 13 && x >= 5 && x < 7) c = [90, 255, 140]; // glowing buckle
      if (f === "front" && y < 5 && x >= 4 && x < 8) c = shade(c, 1.12); // chest plate
      return c;
    });
    for (const arm of ["armL", "armR"]) {
      s.part(arm, (f, x, y, w, h) => (y < 7 ? grain(suit, x, y, 321, 0.08) : green(x, y, 322)));
    }
    for (const leg of ["legL", "legR"]) {
      s.part(leg, (f, x, y, w, h) => (y >= h - 3 ? grain(suitDark, x, y, 331, 0.12) : grain(suit, x, y, 332, 0.08)));
    }
    s.part("gun", (f, x, y, w, h) => {
      let c = grain(hex(0x3a3f48), x, y, 341, 0.12);
      if (y < 3) c = [80, 255, 120]; // the emitter at the muzzle
      return c;
    });
  },
  animate: alienAnimate,
};

const ALIEN_GRAY = {
  parts: [
    { name: "legL", size: [2, 11, 2], pivot: [-1.5, 11, 0], from: [-1, -11, -1] },
    { name: "legR", size: [2, 11, 2], pivot: [1.5, 11, 0], from: [-1, -11, -1] },
    { name: "body", size: [5, 9, 3], pivot: [0, 11, 0], from: [-2.5, 0, -1.5] },
    { name: "head", size: [9, 10, 8], pivot: [0, 20, 0], from: [-4.5, 0, -4], parent: "body" },
    { name: "armL", size: [2, 12, 2], pivot: [-3.5, 19, 0], from: [-1, -11, -1], parent: "body" },
    { name: "armR", size: [2, 12, 2], pivot: [3.5, 19, 0], from: [-1, -11, -1], parent: "body" },
    { name: "gun", size: [2, 12, 3], pivot: [3.5, 19, 0], from: [-1, -22, -1.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const skinA = hex(0xb6bec6);
    const skinB = hex(0x99a3ad);
    const belt = hex(0x2b3138);
    const gray = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.07);
    s.part("head", (f, x, y, w, h) => {
      let c = gray(x, y, 401);
      if (f === "top") c = shade(c, 1.06);
      if (f === "bottom") c = shade(c, 0.8);
      if (f === "front") {
        // Huge, glossy black eyes slanting down toward the middle.
        for (const [cx, dir] of [[w * 0.26, -1], [w * 0.74, 1]]) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - (h * 0.55 - dx * dir * 0.5);
          if ((dx * dx) / 12 + (dy * dy) / 8 < 1) c = [6, 8, 12];
          if (Math.abs(dx + dir * 1.6) < 0.9 && Math.abs(y - h * 0.48) < 0.9) c = [90, 110, 130];
        }
        if (y === h - 4 && x >= w * 0.42 && x < w * 0.58) c = shade(c, 0.55); // a thin mouth
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      let c = gray(x, y, 411);
      if (y >= h - 7 && y < h - 5) c = grain(belt, x, y, 412, 0.1); // belt
      if (f === "front" && y >= h - 7 && y < h - 5 && x >= w * 0.4 && x < w * 0.6) c = [90, 220, 255]; // buckle
      if (f === "front" && y < h * 0.4 && (x + y) % 6 === 0) c = shade(c, 0.88); // faint ribs
      return c;
    });
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y >= h - 5 ? shade(gray(x, y, 421), 0.9) : gray(x, y, 422)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 4 ? grain(belt, x, y, 431, 0.1) : gray(x, y, 432)));
    s.part("gun", (f, x, y, w, h) => {
      let c = grain(hex(0x2a3038), x, y, 441, 0.14);
      if (y < 3) c = [90, 220, 255];
      if (y > 5 && y < 9 && (f === "front" || f === "back")) c = [60, 170, 210]; // a glowing coil
      return c;
    });
  },
  animate: alienAnimate,
};

const ALIEN_RED = {
  parts: [
    { name: "legL", size: [4, 9, 4], pivot: [-2.5, 9, 0], from: [-2, -9, -2] },
    { name: "legR", size: [4, 9, 4], pivot: [2.5, 9, 0], from: [-2, -9, -2] },
    { name: "body", size: [9, 11, 5], pivot: [0, 9, 0], from: [-4.5, 0, -2.5] },
    { name: "head", size: [8, 8, 8], pivot: [0, 20, 0], from: [-4, 0, -4], parent: "body" },
    { name: "hornL", size: [2, 4, 2], pivot: [0, 20, 0], from: [-5, 6, -1], parent: "head", rigid: true },
    { name: "hornR", size: [2, 4, 2], pivot: [0, 20, 0], from: [3, 6, -1], parent: "head", rigid: true },
    { name: "armL", size: [4, 10, 4], pivot: [-6.5, 19, 0], from: [-2, -9, -2], parent: "body" },
    { name: "armR", size: [4, 10, 4], pivot: [6.5, 19, 0], from: [-2, -9, -2], parent: "body" },
    { name: "gun", size: [5, 8, 5], pivot: [6.5, 19, 0], from: [-2.5, -17, -2.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const skinA = hex(0xb8352a);
    const skinB = hex(0x8c281f);
    const plate = hex(0x3f2f2c);
    const plateLight = hex(0x5b4642);
    const red = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.1);
    const armour = (x, y, seed) => grain(mix(plate, plateLight, hash(x >> 2, y >> 2, seed) * 0.6), x, y, seed + 1, 0.08);
    s.part("head", (f, x, y, w, h) => {
      let c = red(x, y, 501);
      if (f === "front") {
        // Two burning slit eyes under a heavy brow, and a tusked mouth.
        if (y >= 5 && y < 7 && ((x >= 3 && x < 8) || (x >= w - 8 && x < w - 3))) c = [255, 200, 40];
        if (y >= 3 && y < 5) c = shade(c, 0.7);
        if (y >= 11 && y < 13 && x >= 5 && x < w - 5) c = [30, 10, 10];
        if (y >= 11 && y < 14 && (x === 5 || x === w - 6)) c = [235, 226, 200]; // tusks
      }
      return c;
    });
    for (const horn of ["hornL", "hornR"]) s.part(horn, (f, x, y, w, h) => grain(hex(0xd9cfb4), x, y, 502, 0.12));
    s.part("body", (f, x, y, w, h) => {
      let c = armour(x, y, 511);
      if (y >= h - 5) c = red(x, y, 512);
      if (f === "front" && x >= w * 0.4 && x < w * 0.6 && y > 6 && y < h - 8) c = [255, 120, 40]; // a glowing core
      return c;
    });
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y < 8 ? armour(x, y, 521) : red(x, y, 522)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y < h * 0.6 ? armour(x, y, 531) : red(x, y, 532)));
    s.part("gun", (f, x, y, w, h) => {
      let c = grain(hex(0x2e2624), x, y, 541, 0.14);
      if (y < 4) c = [255, 140, 40]; // the glowing muzzle
      if (y > 9 && y < 13) c = [255, 90, 30]; // a heat coil
      return c;
    });
  },
  animate: alienAnimate,
};


// The blue alien: a slender, quick flanker in a dark suit with glowing cyan
// seams, a crested head and big pale eyes, carrying a stubby scatter
// emitter. Shared animations with the other aliens.
// (Round 9) A bright colour that must not glow (the glow lights up every
// texel whose brightest channel is high, see shaders.js uGlow): a blue skin.
const MATTE = 248;
const matte = (c) => [c[0], c[1], c[2], MATTE];

const ALIEN_BLUE = {
  parts: [
    { name: "legL", size: [2, 10, 2], pivot: [-1.5, 10, 0], from: [-1, -10, -1] },
    { name: "legR", size: [2, 10, 2], pivot: [1.5, 10, 0], from: [-1, -10, -1] },
    { name: "body", size: [5, 8, 3], pivot: [0, 10, 0], from: [-2.5, 0, -1.5] },
    { name: "head", size: [8, 9, 8], pivot: [0, 18, 0], from: [-4, 0, -4], parent: "body" },
    { name: "crest", size: [1, 5, 6], pivot: [0, 18, 0], from: [-0.5, 9, -3], parent: "head", rigid: true },
    { name: "finL", size: [1, 4, 3], pivot: [0, 18, 0], from: [-5, 3, -1], parent: "head", rigid: true },
    { name: "finR", size: [1, 4, 3], pivot: [0, 18, 0], from: [4, 3, -1], parent: "head", rigid: true },
    { name: "armL", size: [2, 10, 2], pivot: [-3.5, 17, 0], from: [-1, -9, -1], parent: "body" },
    { name: "armR", size: [2, 10, 2], pivot: [3.5, 17, 0], from: [-1, -9, -1], parent: "body" },
    { name: "gun", size: [3, 7, 4], pivot: [3.5, 17, 0], from: [-1.5, -15, -2], parent: "armR", rigid: true },
  ],
  paint(s) {
    const skinA = hex(0x4c97ff);
    const skinB = hex(0x2d62c8);
    const suit = hex(0x1c2740);
    const suitLight = hex(0x2c3b5e);
    const glow = [90, 230, 255];
    const blue = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.07);
    // (Round 9: the head, its crest and fins are matte: the bright blue skin
    // used to glow like a lamp at night. The suit's seams and the gun still glow.)
    s.part("head", (f, x, y, w, h) => matte(paintHead(f, x, y, w, h)));
    function paintHead(f, x, y, w, h) {
      let c = blue(x, y, 601);
      if (f === "top") c = shade(c, 1.08);
      if (f === "bottom") c = shade(c, 0.8);
      if (f === "front") {
        // Big pale slanted eyes and no mouth to speak of.
        for (const [cx, dir] of [[w * 0.27, -1], [w * 0.73, 1]]) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - (h * 0.52 - dx * dir * 0.4);
          if ((dx * dx) / 11 + (dy * dy) / 6 < 1) c = [235, 250, 255];
          if (Math.abs(dx + dir * 1.2) < 0.9 && Math.abs(y - h * 0.5) < 1.1) c = [20, 60, 120];
        }
        if (y === h - 3 && x >= w * 0.4 && x < w * 0.6) c = shade(c, 0.6);
      }
      return c;
    }
    for (const part of ["crest", "finL", "finR"]) s.part(part, (f, x, y, w, h) => matte(y < 2 ? shade(glow, 0.8) : shade(blue(x, y, 611), 0.85)));
    s.part("body", (f, x, y, w, h) => {
      let c = grain(mix(suit, suitLight, hash(x >> 1, y >> 1, 621) * 0.6), x, y, 622, 0.08);
      // Glowing seams down the chest and across the belt.
      if (f === "front" && (x === 2 || x === w - 3) && y < h - 3) c = glow;
      if (y >= h - 6 && y < h - 5) c = glow;
      return c;
    });
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y >= h - 4 ? matte(blue(x, y, 631)) : y === 4 ? glow : grain(suit, x, y, 632, 0.08)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 3 ? grain(suitLight, x, y, 641, 0.1) : y === 3 ? glow : grain(suit, x, y, 642, 0.08)));
    s.part("gun", (f, x, y, w, h) => {
      let c = grain(hex(0x20263a), x, y, 651, 0.12);
      if (y < 3) c = [120, 235, 255]; // the muzzle
      if (y > 3 && y < 6 && (f === "front" || f === "back")) c = glow;
      return c;
    });
  },
  animate: alienAnimate,
};

// The guard: a human soldier of the airport's security in olive fatigues, a
// helmet, a vest and a rifle. (Not an alien: he fights for the humans' bunkers.)
const GUARD = {
  parts: [
    { name: "legL", size: [4, 12, 4], pivot: [-2, 12, 0], from: [-2, -12, -2] },
    { name: "legR", size: [4, 12, 4], pivot: [2, 12, 0], from: [-2, -12, -2] },
    { name: "body", size: [8, 12, 4], pivot: [0, 12, 0], from: [-4, 0, -2] },
    { name: "head", size: [8, 8, 8], pivot: [0, 24, 0], from: [-4, 0, -4], parent: "body" },
    { name: "helmet", size: [9, 4, 9], pivot: [0, 24, 0], from: [-4.5, 5, -4.5], parent: "head", rigid: true },
    { name: "armL", size: [4, 12, 4], pivot: [-6, 22, 0], from: [-2, -10, -2], parent: "body" },
    { name: "armR", size: [4, 12, 4], pivot: [6, 22, 0], from: [-2, -10, -2], parent: "body" },
    { name: "gun", size: [2, 12, 3], pivot: [6, 22, 0], from: [-1, -20, -1.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const olive = hex(0x5b6b3f);
    const oliveDark = hex(0x45522f);
    const skin = hex(0xd9a77f);
    const vest = hex(0x3a4128);
    const camo = (x, y, seed) => grain(mix(olive, oliveDark, hash(x >> 1, y >> 1, seed) * 0.9), x, y, seed + 1, 0.08);
    s.part("head", (f, x, y, w, h) => {
      let c = grain(skin, x, y, 701, 0.06);
      if (f === "front") {
        if (y >= 6 && y < 8 && ((x >= 3 && x < 6) || (x >= w - 6 && x < w - 3))) c = [250, 250, 250];
        if (y >= 7 && y < 8 && ((x === 4) || (x === w - 5))) c = [40, 60, 110];
        if (y >= 11 && y < 12 && x >= 6 && x < w - 6) c = shade(c, 0.7);
        if (y >= 8 && y < 10 && (x === 7 || x === 8)) c = shade(c, 0.85);
      }
      if (f !== "front" && f !== "top" && y < 4) c = camo(x, y, 702); // the helmet's lower edge
      return c;
    });
    s.part("helmet", (f, x, y, w, h) => (f === "bottom" ? null : camo(x, y, 703)));
    s.part("body", (f, x, y, w, h) => {
      let c = camo(x, y, 711);
      if (y < 8 && (f === "front" || f === "back")) c = grain(vest, x, y, 712, 0.1); // a vest
      if (f === "front" && y >= 4 && y < 6 && x % 4 !== 0) c = shade(c, 0.8); // pouches
      if (y >= h - 3) c = grain(hex(0x2c2a24), x, y, 713, 0.1); // belt
      return c;
    });
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y >= h - 4 ? grain(skin, x, y, 721, 0.06) : camo(x, y, 722)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 3 ? grain(hex(0x23211c), x, y, 731, 0.1) : camo(x, y, 732)));
    s.part("gun", (f, x, y, w, h) => {
      let c = grain(hex(0x2b2d30), x, y, 741, 0.12);
      if (y < 2) c = [255, 190, 90]; // the muzzle
      if (y > 6 && y < 9) c = grain(hex(0x6a4a2a), x, y, 742, 0.1); // the stock
      return c;
    });
  },
  animate: alienAnimate,
};

// ---------- (Round 11) The vanilla mobs of a Survival world ----------

// Villager outfits by profession (trading.js PROFESSIONS order): robe, trim,
// and optionally a hat, an apron (with stains) or an eye patch.
const VILLAGER_DRESS = [
  { robe: 0x7b5a32, trim: 0xb9925a, hat: 0xd8bf62 }, // farmer (a straw hat)
  { robe: 0x6e2a24, trim: 0xd8d0b8, hat: 0x9c3328 }, // librarian
  { robe: 0x4b4b4f, trim: 0x8a8a90, apron: 0x2c2c30 }, // armorer
  { robe: 0x3b2f28, trim: 0x6b6b70, apron: 0x1f1f22 }, // toolsmith
  { robe: 0x8a6a3c, trim: 0xe8e2d6, apron: 0xe8e2d6, stain: 0xa83232 }, // butcher
  { robe: 0x5e2f7a, trim: 0xc9a83a }, // cleric
  { robe: 0x5b6b3a, trim: 0xd4b45a, hat: 0x9a8a4a }, // fisherman
  { robe: 0x6b4b2a, trim: 0xe8e4dc, hat: 0x8a5a3a }, // shepherd
  { robe: 0x4f6b3a, trim: 0xd8c08a, hat: 0x6b8a3a }, // fletcher
  { robe: 0x3a4b6b, trim: 0xc9b98a, hat: 0x2f3c58 }, // cartographer
  { robe: 0x5a4a3a, trim: 0x8a7a6a, apron: 0x6f6a64 }, // mason
  { robe: 0x6b3f22, trim: 0x9a6a3a, apron: 0x8a5a2e }, // leatherworker
  { robe: 0x2f2f33, trim: 0x7a7a80, apron: 0x1c1c1f, patch: true }, // weaponsmith
  { robe: 0x3f6b2f, trim: 0x5b8a45 }, // nitwit
];

// A tall green column on four stubby legs, mottled like moss on stone, with
// the hollow, frowning face. It swells (mobs.js) before it bursts.
const CREEPER = {
  parts: [
    { name: "legFL", size: [4, 6, 4], pivot: [-2, 6, 4], from: [-2, -6, -2] },
    { name: "legFR", size: [4, 6, 4], pivot: [2, 6, 4], from: [-2, -6, -2] },
    { name: "legBL", size: [4, 6, 4], pivot: [-2, 6, -4], from: [-2, -6, -2] },
    { name: "legBR", size: [4, 6, 4], pivot: [2, 6, -4], from: [-2, -6, -2] },
    { name: "body", size: [8, 12, 4], pivot: [0, 6, 0], from: [-4, 0, -2] },
    { name: "head", size: [8, 8, 8], pivot: [0, 18, 0], from: [-4, 0, -4], parent: "body" },
  ],
  paint(s) {
    const greens = [hex(0x3f8a32), hex(0x58ad44), hex(0x2f6e28), hex(0x8cd27a), hex(0x4c9c3c)];
    const moss = (x, y, seed) => {
      const r = hash(x >> 1, y >> 1, seed);
      let c = greens[Math.floor(r * greens.length)];
      if (hash(x, y, seed + 3) > 0.93) c = hex(0xc9dcc2); // pale flecks
      return grain(c, x, y, seed + 1, 0.1);
    };
    s.part("head", (f, x, y, w, h) => {
      let c = moss(x, y, 201);
      if (f === "front") {
        // Two square eye holes and the long frowning mouth below them.
        const px = x >> 1;
        const py = y >> 1;
        const dark = hex(0x101410);
        if ((px === 1 || px === 2 || px === 5 || px === 6) && (py === 2 || py === 3)) c = dark;
        if ((px === 3 || px === 4) && py >= 4 && py <= 6) c = dark;
        if ((px === 2 || px === 5) && py >= 5 && py <= 7) c = dark;
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => moss(x, y, 202));
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) s.part(leg, (f, x, y, w, h) => (f === "bottom" ? shade(moss(x, y, 203), 0.6) : moss(x, y, 204)));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.7 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// Very tall and thin, black with a faint violet sheen, glowing violet eyes.
// Angry (st.aim), its head lifts off the jaw; holding a block, its arms
// reach forward (st.carry).
const ENDERMAN = {
  parts: [
    { name: "legL", size: [2, 27, 2], pivot: [-2, 27, 0], from: [-1, -27, -1] },
    { name: "legR", size: [2, 27, 2], pivot: [2, 27, 0], from: [-1, -27, -1] },
    { name: "body", size: [8, 12, 4], pivot: [0, 27, 0], from: [-4, 0, -2] },
    { name: "jaw", size: [7.5, 3, 7.5], pivot: [0, 39, 0], from: [-3.75, 0, -3.75], parent: "body", rigid: true },
    { name: "head", size: [8, 8, 8], pivot: [0, 39, 0], from: [-4, 0, -4], parent: "body" },
    { name: "armL", size: [2, 28, 2], pivot: [-5, 38, 0], from: [-1, -27, -1], parent: "body" },
    { name: "armR", size: [2, 28, 2], pivot: [5, 38, 0], from: [-1, -27, -1], parent: "body" },
  ],
  paint(s) {
    const black = (x, y, seed) => grain(mix(hex(0x111014), hex(0x221a2a), hash(x >> 1, y >> 2, seed) * 0.7), x, y, seed + 1, 0.12);
    s.part("head", (f, x, y, w, h) => {
      let c = black(x, y, 211);
      // Long violet eyes with a pale, glowing middle.
      if (f === "front" && y >= 8 && y < 10 && ((x >= 1 && x < 7) || (x >= 9 && x < 15))) c = x === 3 || x === 4 || x === 11 || x === 12 ? [255, 214, 255] : [214, 92, 250];
      return c;
    });
    s.part("jaw", (f, x, y, w, h) => black(x, y, 212));
    s.part("body", (f, x, y, w, h) => black(x, y, 213));
    for (const limb of ["legL", "legR", "armL", "armR"]) s.part(limb, (f, x, y, w, h) => black(x, y, 214));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.5 * st.walk;
    const carry = st.carry ?? 0;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.armL.rotation.x = carry ? -0.7 : -swing * 0.6;
    p.armR.rotation.x = carry ? -0.7 : swing * 0.6;
    p.armL.rotation.z = carry ? 0.05 : -0.05;
    p.armR.rotation.z = carry ? -0.05 : 0.05;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
    // (Angry: the head rides up off its jaw, mouth agape.)
    p.head.position.y = (12 + (st.aim ? 2.5 : 0)) * PX;
  },
};

// A cube of green jelly with a darker core showing through, two eyes and a
// small mouth. One model for every size (MODELS: scale); it squashes and
// stretches as it hops (st.vy).
const SLIME = {
  parts: [{ name: "body", size: [8, 8, 8], pivot: [0, 0, 0], from: [-4, 0, -4] }],
  paint(s) {
    const jelly = hex(0x7ccf62);
    const core = hex(0x4f9a3e);
    s.part("body", (f, x, y, w, h) => {
      // The core: a darker square inside each face, the rim clear and bright.
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      let c = edge >= 3 ? grain(core, x, y, 221, 0.12) : grain(jelly, x, y, 222, 0.1);
      if (edge === 0) c = shade(c, 1.12);
      if (f === "front") {
        if (y >= 5 && y < 8 && ((x >= 2 && x < 5) || (x >= 11 && x < 14))) c = hex(0x1d3a18); // eyes
        if (y === 11 && x >= 9 && x < 11) c = hex(0x1d3a18); // mouth
      }
      return c;
    });
  },
  animate(p, st) {
    const vy = st.vy ?? 0;
    // Stretched rising, flattened landing, a slow wobble at rest.
    const k = vy > 0.5 ? 1.18 : vy < -0.5 ? 1.06 : 0.92 + Math.sin(st.time * 3) * 0.03;
    p.body.scale.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k));
  },
};

// A villager in a deep purple robe with a green collar, a warty nose and a
// tall, crooked black hat with a green band.
const WITCH = {
  parts: [
    { name: "legL", size: [4, 11, 4], pivot: [-2, 11, 0], from: [-2, -11, -2] },
    { name: "legR", size: [4, 11, 4], pivot: [2, 11, 0], from: [-2, -11, -2] },
    { name: "body", size: [8, 12, 6], pivot: [0, 11, 0], from: [-4, 0, -3] },
    { name: "head", size: [8, 9, 8], pivot: [0, 23, 0], from: [-4, 0, -4], parent: "body" },
    { name: "nose", size: [2, 4, 2], pivot: [0, 27, 4], from: [-1, -2, 0], parent: "head", rigid: true },
    { name: "wart", size: [1, 1, 1], pivot: [0, 26, 6], from: [0, -1, 0], parent: "head", rigid: true },
    { name: "brim", size: [10, 2, 10], pivot: [0, 32, 0], from: [-5, 0, -5], parent: "head", rigid: true },
    { name: "crown", size: [7, 4, 7], pivot: [0, 34, -0.5], from: [-3.5, 0, -3.5], parent: "head", rigid: true },
    { name: "peak", size: [4, 4, 4], pivot: [0, 38, -1.5], from: [-2, 0, -2], parent: "head", rigid: true },
    { name: "tip", size: [1.5, 2, 1.5], pivot: [0, 42, -2.5], from: [-0.75, 0, -0.75], parent: "head", rigid: true },
    { name: "armL", size: [3, 10, 3], pivot: [-5.5, 22, 0], from: [-1.5, -9, -1.5], parent: "body" },
    { name: "armR", size: [3, 10, 3], pivot: [5.5, 22, 0], from: [-1.5, -9, -1.5], parent: "body" },
    // The potion she throws or drinks, in the right hand.
    { name: "bottle", size: [2, 3, 2], pivot: [5.5, 22, 0], from: [-1, -12, -1], parent: "armR", rigid: true },
  ],
  paint(s) {
    const skin = hex(0xb48a6a);
    const robe = hex(0x3d1f4c);
    const robeDark = hex(0x2a1436);
    const green = hex(0x3c6b2c);
    const hat = hex(0x1d1a20);
    const cloth = (x, y, seed, base) => grain(base, x, y, seed, 0.12);
    s.part("head", (f, x, y, w, h) => {
      let c = grain(skin, x, y, 231, 0.1);
      if (f === "top") c = grain(hex(0x2a2a1c), x, y, 232, 0.2);
      if (f === "front") {
        if (y >= 7 && y < 9 && (x === 3 || x === w - 4)) c = [44, 120, 40]; // green eyes
        if (y >= 6 && y < 7 && x >= 2 && x < w - 2) c = shade(c, 0.8); // brow
        if (y === 13) c = shade(c, 0.82);
      }
      return c;
    });
    s.part("nose", () => grain(hex(0xa67a5c), 0, 0, 233, 0.1));
    s.part("wart", () => hex(0x4f8a3a));
    for (const part of ["brim", "peak", "tip"]) s.part(part, (f, x, y, w, h) => cloth(x, y, 234, hat));
    s.part("crown", (f, x, y, w, h) => (f !== "top" && f !== "bottom" && y >= h - 3 ? cloth(x, y, 235, green) : cloth(x, y, 234, hat)));
    s.part("body", (f, x, y, w, h) => {
      if (f === "front" && y < 4 && x >= 4 && x < w - 4) return cloth(x, y, 236, green); // collar
      let c = cloth(x, y, 237, robe);
      if ((x + y) % 6 === 0) c = cloth(x, y, 238, robeDark);
      return c;
    });
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y >= h - 2 || f === "bottom" ? grain(skin, x, y, 239, 0.1) : cloth(x, y, 240, robe)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => cloth(x, y, 241, robeDark));
    s.part("bottle", (f, x, y, w, h) => (y < 2 ? [190, 170, 140] : [150, 60, 200]));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.5 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.armL.rotation.x = -swing * 0.6;
    // A throw: the bottle arm swings over; drinking (st.carry), it's raised to the lips.
    const throwing = st.attack < 1 ? Math.sin(st.attack * Math.PI) : 0;
    p.armR.rotation.x = (st.carry ? -2.3 : swing * 0.6) - throwing * 2.2;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// The vanilla wool colours (white, orange, magenta, light blue, yellow, lime,
// pink, gray, light gray, cyan, purple, blue, brown, green, red, black: the
// order of the wool blocks in js/content/ids.js).
export const WOOL_COLORS = [0xe9ecec, 0xf07613, 0xbd44b3, 0x3aafd9, 0xf8c627, 0x70b919, 0xed8dac, 0x3e4447, 0x8e8e86, 0x158991, 0x792aac, 0x35399d, 0x724728, 0x546d1b, 0xa12722, 0x1d1d21];

// A sheep: a pale, shorn body on long legs, wrapped in a thick coat of wool
// of its colour (variant) that comes off when shorn (mobs.js hides the
// "wool" and "woolHead" parts) and grows back.
const SHEEP = {
  parts: [
    { name: "legFL", size: [4, 12, 4], pivot: [-2.5, 12, 5.5], from: [-2, -12, -2] },
    { name: "legFR", size: [4, 12, 4], pivot: [2.5, 12, 5.5], from: [-2, -12, -2] },
    { name: "legBL", size: [4, 12, 4], pivot: [-2.5, 12, -5.5], from: [-2, -12, -2] },
    { name: "legBR", size: [4, 12, 4], pivot: [2.5, 12, -5.5], from: [-2, -12, -2] },
    { name: "body", size: [8, 6, 16], pivot: [0, 12, 0], from: [-4, 0, -8] },
    { name: "wool", size: [12, 10, 19], pivot: [0, 12, 0], from: [-6, -2.5, -9.5], parent: "body" },
    { name: "head", size: [6, 6, 8], pivot: [0, 17, 7], from: [-3, -2, 0], parent: "body" },
    { name: "woolHead", size: [7, 3.5, 6], pivot: [0, 17, 7], from: [-3.5, 3, -0.5], parent: "head" },
  ],
  paint(s, v = 0) {
    const woolC = hex(WOOL_COLORS[v] ?? WOOL_COLORS[0]);
    const skinC = hex(0xd9bfae);
    const face = hex(0xcdb8a6);
    const fleece = (x, y, seed) => {
      // Curls: soft lumps of light and shade.
      const curl = hash(x >> 1, y >> 1, seed) * 0.6 + hash(x >> 2, y >> 2, seed + 1) * 0.4;
      return grain(shade(woolC, 0.86 + curl * 0.24), x, y, seed + 2, 0.06);
    };
    s.part("wool", (f, x, y, w, h) => fleece(x, y, 251));
    s.part("woolHead", (f, x, y, w, h) => fleece(x, y, 252));
    s.part("body", (f, x, y, w, h) => grain(skinC, x, y, 253, 0.08));
    s.part("head", (f, x, y, w, h) => {
      let c = grain(face, x, y, 254, 0.08);
      if (f === "front") {
        if (y >= 4 && y < 6 && (x === 1 || x === w - 2)) c = [24, 20, 18]; // eyes
        if (y >= 8 && x >= 4 && x < w - 4) c = hex(0xb79c8a); // muzzle
        if (y === 9 && (x === 4 || x === w - 5)) c = [70, 46, 40];
      }
      if ((f === "left" || f === "right") && y >= 1 && y < 4 && fromFront(f, x, w) >= 6 && fromFront(f, x, w) < 10) c = shade(woolC, 0.8); // ears
      return c;
    });
    // (Bare legs: the wool is the coat's, so a shorn sheep shows none.)
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 3 ? hex(0x4a3a30) : grain(shade(skinC, y < 6 ? 0.82 : 1), x, y, 256, 0.08)));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.5 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    p.head.rotation.y = st.headYaw;
    // Grazing: the head goes right down to the grass and nibbles.
    p.head.rotation.x = -st.headPitch + st.graze * (1.0 + Math.sin(st.time * 9) * 0.1);
  },
};

// The iron golem: a huge, round-shouldered guardian of riveted grey iron
// with long arms, a big nose under a heavy brow and vines growing over it.
const IRON_GOLEM = {
  parts: [
    { name: "legL", size: [6, 16, 5], pivot: [-4, 16, 0], from: [-3, -16, -2.5] },
    { name: "legR", size: [6, 16, 5], pivot: [4, 16, 0], from: [-3, -16, -2.5] },
    { name: "body", size: [18, 12, 11], pivot: [0, 16, 0], from: [-9, 5, -5.5] },
    { name: "waist", size: [9, 5, 6], pivot: [0, 16, 0], from: [-4.5, 0, -3], parent: "body", rigid: true },
    { name: "head", size: [8, 10, 8], pivot: [0, 31, 2], from: [-4, 0, -4], parent: "body" },
    { name: "nose", size: [2, 4, 2], pivot: [0, 33, 6], from: [-1, -1, 0], parent: "head", rigid: true },
    { name: "armL", size: [4, 30, 6], pivot: [-11, 31, 0], from: [-2, -28, -3], parent: "body" },
    { name: "armR", size: [4, 30, 6], pivot: [11, 31, 0], from: [-2, -28, -3], parent: "body" },
  ],
  paint(s) {
    const iron = (x, y, seed) => {
      let c = grain(mix(hex(0xd6cfc2), hex(0xa79f93), hash(x >> 2, y >> 2, seed) * 0.6), x, y, seed + 1, 0.08);
      if (hash(x, y >> 1, seed + 2) > 0.95) c = hex(0x7d7468); // cracks and rivets
      return c;
    };
    const vine = (x, y, seed) => hash(x >> 1, (y >> 1) + (x >> 2), seed) > 0.78;
    const leaf = (x, y) => grain(hex(0x4a7a2c), x, y, 261, 0.18);
    s.part("head", (f, x, y, w, h) => {
      let c = iron(x, y, 262);
      if (f === "front") {
        if (y >= 7 && y < 9 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = y === 7 ? [92, 20, 16] : [168, 34, 24]; // red eyes
        if (y === 6 && x >= 2 && x < 14) c = shade(c, 0.7); // the heavy brow
      }
      return c;
    });
    s.part("nose", (f, x, y, w, h) => iron(x, y, 263));
    s.part("body", (f, x, y, w, h) => (f !== "bottom" && vine(x, y, 264) ? leaf(x, y) : iron(x, y, 265)));
    s.part("waist", (f, x, y, w, h) => iron(x, y, 266));
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y < 20 && vine(x, y, 267) ? leaf(x, y) : iron(x, y, 268)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => iron(x, y, 269));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase * 0.8) * 0.5 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    // A blow: both arms heave up and slam down.
    const blow = st.attack < 1 ? Math.sin(st.attack * Math.PI) * 2 : 0;
    p.armL.rotation.x = -swing * 0.8 - blow;
    p.armR.rotation.x = swing * 0.8 - blow;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// A wolf: grey and cream, a thick mane, a bushy tail held low when wild and
// high when tame; a tame one wears a red collar (mobs.js shows "collar") and
// can sit (st.sit).
const WOLF = {
  parts: [
    { name: "legFL", size: [2, 8, 2], pivot: [-1.5, 8, 3.5], from: [-1, -8, -1] },
    { name: "legFR", size: [2, 8, 2], pivot: [1.5, 8, 3.5], from: [-1, -8, -1] },
    { name: "legBL", size: [2, 8, 2], pivot: [-1.5, 8, -3.5], from: [-1, -8, -1] },
    { name: "legBR", size: [2, 8, 2], pivot: [1.5, 8, -3.5], from: [-1, -8, -1] },
    { name: "body", size: [6, 6, 9], pivot: [0, 8, 0], from: [-3, 0, -5] },
    { name: "mane", size: [8, 7, 6], pivot: [0, 8, 0], from: [-4, -0.5, 0], parent: "body", rigid: true },
    { name: "head", size: [6, 6, 4], pivot: [0, 11.5, 6], from: [-3, -2, 0], parent: "body" },
    { name: "snout", size: [3, 3, 4], pivot: [0, 10.5, 10], from: [-1.5, -1.5, 0], parent: "head", rigid: true },
    { name: "earL", size: [2, 2, 1], pivot: [-2, 15.5, 7.5], from: [-1, -1, -0.5], parent: "head", rigid: true },
    { name: "earR", size: [2, 2, 1], pivot: [2, 15.5, 7.5], from: [-1, -1, -0.5], parent: "head", rigid: true },
    { name: "collar", size: [6.6, 1.4, 2.6], pivot: [0, 11.5, 6], from: [-3.3, -2.3, -0.6], parent: "head" },
    { name: "tail", size: [2, 8, 2], pivot: [0, 13, -5], from: [-1, -8, -1], parent: "body" },
  ],
  paint(s) {
    const furA = hex(0xd8d2c8);
    const furB = hex(0x9a9188);
    const fur = (x, y, seed, dark) => grain(mix(furA, furB, Math.min(1, hash(x >> 1, y >> 1, seed) * 0.5 + dark)), x, y, seed + 1, 0.1);
    s.part("body", (f, x, y, w, h) => fur(x, y, 281, f === "top" ? 0.5 : f === "bottom" ? 0 : 0.25));
    s.part("mane", (f, x, y, w, h) => fur(x, y, 282, f === "top" ? 0.45 : 0.15));
    s.part("head", (f, x, y, w, h) => {
      let c = fur(x, y, 283, f === "top" ? 0.4 : 0.15);
      if (f === "front" && y >= 4 && y < 6 && (x === 2 || x === w - 3)) c = [26, 22, 20]; // eyes
      return c;
    });
    s.part("snout", (f, x, y, w, h) => (f === "front" && y < 2 && x >= 2 && x < w - 2 ? [30, 26, 24] : fur(x, y, 284, 0)));
    for (const ear of ["earL", "earR"]) s.part(ear, (f, x, y, w, h) => fur(x, y, 285, 0.5));
    s.part("collar", (f, x, y, w, h) => grain(hex(0xb02e26), x, y, 286, 0.12));
    s.part("tail", (f, x, y, w, h) => fur(x, y, 287, y < 6 ? 0.4 : 0.1));
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) s.part(leg, (f, x, y, w, h) => fur(x, y, 288, 0.1));
  },
  animate(p, st) {
    const sit = st.sit ?? 0;
    const swing = Math.sin(st.walkPhase) * 0.6 * st.walk * (1 - sit);
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    // Sitting: the back end down on folded hind legs, the chest up.
    p.body.rotation.x = -0.55 * sit;
    p.body.position.y = (8 - 2.5 * sit) * PX;
    p.legBL.rotation.x += -1.2 * sit;
    p.legBR.rotation.x += -1.2 * sit;
    p.legBL.position.y = p.legBR.position.y = (8 - 5 * sit) * PX;
    p.legBL.position.z = p.legBR.position.z = (-3.5 + 2 * sit) * PX;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch + 0.55 * sit;
    // The tail: low when wild, up and wagging when tame.
    const tame = st.tamed ?? 0;
    p.tail.rotation.x = tame ? -0.9 - sit * 0.6 + Math.sin(st.time * 9) * 0.06 * st.walk : -0.35 - Math.sin(st.walkPhase) * 0.1 * st.walk;
    p.tail.rotation.z = tame ? Math.sin(st.time * 7) * 0.25 : 0;
  },
};

// Cod and salmon: a Survival world's fish (FISH's rig, their own colours).
const COD = {
  parts: FISH.parts,
  paint(s) {
    const body = (x, y, seed) => grain(hash(x >> 1, y >> 1, seed) > 0.8 ? hex(0x8a6a48) : hex(0xb69a72), x, y, seed + 1, 0.1);
    s.part("body", (f, x, y, w, h) => (f === "bottom" ? hex(0xd8ccb2) : f === "top" ? hex(0x7a6a52) : body(x, y, 271)));
    s.part("tail", () => hex(0x9a8262));
    s.part("finTop", () => hex(0x8a7458));
  },
  animate: FISH.animate,
};

const SALMON = {
  parts: FISH.parts,
  paint(s) {
    const body = (x, y, seed) => grain(y < 3 ? hex(0x4a5a48) : hex(0xa8403a), x, y, seed, 0.12);
    s.part("body", (f, x, y, w, h) => (f === "bottom" ? hex(0xd8a090) : f === "top" ? hex(0x445244) : body(x, y, 272)));
    s.part("tail", () => hex(0x8a3430));
    s.part("finTop", () => hex(0x445244));
  },
  animate: FISH.animate,
};

// ---------- (Round 12) The creatures of the Nether and the End ----------

// The ghast: a huge pale cube (scale 4: four blocks across) with nine
// tentacles swaying under it. Its eyes are shut, weeping, until it shoots:
// then a second face (st.shoot) opens red eyes and a wide mouth.
const GHAST_TENTACLES = [[-5, -5, 9], [0, -5, 12], [5, -5, 8], [-2.5, 0, 13], [2.5, 0, 10], [-5.5, 5, 11], [0, 5, 9], [5.5, 5, 12], [0, 0, 7]];
const GHAST = {
  scale: 4,
  parts: [
    { name: "body", size: [16, 16, 16], pivot: [0, 0, 0], from: [-8, 0, -8] },
    { name: "faceShoot", size: [16, 16, 0.2], pivot: [0, 0, 8], from: [-8, 0, 0.02], parent: "body" },
    ...GHAST_TENTACLES.map(([x, z, len], i) => ({ name: `t${i}`, size: [2, len, 2], pivot: [x, 0, z], from: [-1, -len, -1], parent: "body" })),
  ],
  paint(s) {
    const pale = hex(0xf1f0ee);
    const greyed = hex(0xcfcbc6);
    const skin = (x, y, seed) => {
      let c = grain(mix(pale, greyed, hash(x >> 2, y >> 2, seed) * 0.45), x, y, seed + 1, 0.05);
      if (hash(x >> 1, y >> 1, seed + 2) > 0.94) c = shade(c, 0.9);
      return c;
    };
    s.part("body", (f, x, y, w, h) => {
      let c = skin(x, y, 301);
      if (f === "bottom") c = shade(c, 0.86);
      if (f !== "front") return c;
      const px = x >> 1;
      const py = y >> 1;
      // Shut eyes: two sagging dark lids, a tear running down under each.
      if (py === 6 && (px === 3 || px === 4 || px === 5 || px === 10 || px === 11 || px === 12)) c = hex(0x4a4746);
      if (py === 5 && (px === 3 || px === 5 || px === 10 || px === 12)) c = hex(0x6d6966);
      if (py >= 7 && py <= 9 && (px === 4 || px === 11)) c = py === 9 ? hex(0x9ab3c4) : hex(0xb8c8d2);
      // A small, sad mouth.
      if (py >= 11 && py <= 12 && px >= 6 && px <= 9) c = py === 11 ? hex(0x3a3434) : hex(0x5b5252);
      return c;
    });
    s.part("faceShoot", (f, x, y, w, h) => {
      if (f !== "front") return hex(0xe6e3df);
      let c = skin(x, y, 301);
      const px = x >> 1;
      const py = y >> 1;
      // Wide open: red eyes in dark sockets and a gaping, red-lit mouth.
      if (py >= 4 && py <= 7 && ((px >= 2 && px <= 5) || (px >= 10 && px <= 13))) c = hex(0x2c2424);
      if (py >= 5 && py <= 6 && (px === 3 || px === 4 || px === 11 || px === 12)) c = py === 5 ? [255, 120, 96] : [230, 36, 30];
      if (py >= 9 && py <= 13 && px >= 5 && px <= 10) c = py === 9 || px === 5 || px === 10 ? hex(0x3a2626) : py >= 12 ? [168, 30, 22] : [92, 16, 14];
      return c;
    });
    for (let i = 0; i < GHAST_TENTACLES.length; i++) s.part(`t${i}`, (f, x, y, w, h) => shade(skin(x, y, 311 + i), 0.97 - (y / h) * 0.12));
  },
  animate(p, st) {
    p.faceShoot.visible = !!st.shoot;
    p.body.position.y = Math.sin(st.time * 1.3) * 0.5 * PX;
    for (let i = 0; i < GHAST_TENTACLES.length; i++) {
      const t = p[`t${i}`];
      t.rotation.x = 0.12 + Math.sin(st.time * 1.7 + i * 1.3) * 0.22 + Math.max(-0.4, Math.min(0.4, -(st.vy ?? 0) * 0.1));
      t.rotation.z = Math.sin(st.time * 1.3 + i * 2.1) * 0.12;
    }
  },
};

// The blaze: a golden head over twelve smouldering rods that wheel around it
// in three rings (faster while it is charged: st.charged).
const BLAZE_RODS = 12;
const BLAZE = {
  parts: [
    { name: "head", size: [8, 8, 8], pivot: [0, 20, 0], from: [-4, 0, -4] },
    ...Array.from({ length: BLAZE_RODS }, (_, i) => ({ name: `rod${i}`, size: [2, 8, 2], pivot: [0, 12, 0], from: [-1, -4, -1] })),
  ],
  paint(s) {
    const gold = hex(0xd99a24);
    const deep = hex(0x9a5410);
    const ember = hex(0xeec24a);
    s.part("head", (f, x, y, w, h) => {
      let c = grain(mix(gold, deep, hash(x >> 1, y >> 1, 321) * 0.55), x, y, 322, 0.12);
      if (f === "top") c = grain(mix(gold, ember, 0.4), x, y, 323, 0.12);
      if (f === "front") {
        // Dark brows over black eyes, a dark scowl below.
        if (y >= 5 && y < 7 && ((x >= 2 && x < 7) || (x >= 9 && x < 14))) c = hex(0x6a3a08);
        if (y >= 7 && y < 9 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = [24, 14, 6];
        if (y >= 11 && y < 13 && x >= 4 && x < 12) c = hex(0x7a420a);
      }
      return c;
    });
    for (let i = 0; i < BLAZE_RODS; i++) {
      s.part(`rod${i}`, (f, x, y, w, h) => {
        let c = grain(mix(ember, gold, hash(x, y >> 1, 331 + i) * 0.7), x, y, 341 + i, 0.1);
        if ((y + i) % 6 === 0) c = shade(deep, 0.9); // the rings of soot
        return c;
      });
    }
  },
  animate(p, st) {
    const spin = st.time * (st.charged ? 4.5 : 1.6);
    const rings = [[9, 16.5, 1], [7, 9, -1], [5, 2, 1]];
    for (let i = 0; i < BLAZE_RODS; i++) {
      const [r, y, dir] = rings[i >> 2];
      const a = spin * dir + (i & 3) * (Math.PI / 2) + (i >> 2) * 0.7;
      const rod = p[`rod${i}`];
      rod.position.set(Math.cos(a) * r * PX, (y + Math.sin(st.time * 2.2 + i) * 1.2) * PX, Math.sin(a) * r * PX);
    }
    p.head.position.y = (20 + Math.sin(st.time * 1.8) * 0.6) * PX;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// The magma cube: eight slabs of crust over a glowing core, in four pairs
// that pull apart into an accordion as it leaps (st.vy) and squash back on
// landing. One model for every size (MODELS: scale), as the slime's.
const MAGMA = {
  parts: [
    ...[0, 2, 4, 6].map((i) => ({ name: `l${i}`, size: [8, 1, 8], pivot: [0, i, 0], from: [-4, 0, -4] })),
    ...[1, 3, 5, 7].map((i) => ({ name: `l${i}`, size: [8, 1, 8], pivot: [0, i, 0], from: [-4, 0, -4], parent: `l${i - 1}`, rigid: true })),
    { name: "core", size: [4, 4, 4], pivot: [0, 2, 0], from: [-2, 0, -2], parent: "l2", rigid: true },
  ],
  paint(s) {
    const crust = hex(0x340b09);
    const crust2 = hex(0x58170e);
    const lava = hex(0xe8541a);
    const hot = hex(0xffb030);
    for (let i = 0; i < 8; i++) {
      s.part(`l${i}`, (f, x, y, w, h) => {
        let c = grain(mix(crust, crust2, hash(x >> 1, (y >> 1) + i, 351) * 0.8), x, y, 352 + i, 0.14);
        // Thin glowing cracks in the dark crust.
        if (f === "top" || f === "bottom") {
          if ((x + 3 * i) % 7 === 0 || (y + 2 * i) % 9 === 0) c = grain(hash(x, y, 361) > 0.5 ? lava : hot, x, y, 362, 0.15);
        } else if (hash(x >> 1, i, 370) > 0.78 && y === 0) c = grain(lava, x, y, 372, 0.12);
        else if (hash(x >> 1, i, 373) > 0.9) c = grain(mix(lava, hot, 0.4), x, y, 374, 0.1);
        if (f === "front" && i === 5 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = hex(0xffd23c); // eyes
        if (f === "front" && i === 4 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = hex(0xc0280e);
        return c;
      });
    }
    s.part("core", (f, x, y, w, h) => grain(mix(hot, lava, hash(x, y, 381) * 0.6), x, y, 382, 0.1));
  },
  animate(p, st) {
    const vy = st.vy ?? 0;
    // Pulled apart rising (the core shows between), flattened landing.
    const gap = vy > 0.5 ? Math.min(1.6, vy * 0.18) : vy < -0.5 ? 0.35 : 0;
    const squash = vy > 0.5 || vy < -0.5 ? 1 : 0.94 + Math.sin(st.time * 2.5) * 0.02;
    for (const i of [0, 2, 4, 6]) {
      p[`l${i}`].position.y = (i * squash + (i / 2) * gap) * PX;
      p[`l${i}`].scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    }
  },
};

// The piglins' rig (vanilla's): a wide head with a snout, tusks and floppy
// ears, a golden sword in the right hand and (piglins) a gold ingot held up
// in the left to admire (st.admire).
function piglinParts(ingot) {
  const parts = [
    { name: "legL", size: [4, 12, 4], pivot: [-2, 12, 0], from: [-2, -12, -2] },
    { name: "legR", size: [4, 12, 4], pivot: [2, 12, 0], from: [-2, -12, -2] },
    { name: "body", size: [8, 12, 4], pivot: [0, 12, 0], from: [-4, 0, -2] },
    { name: "head", size: [10, 8, 8], pivot: [0, 24, 0], from: [-5, 0, -4], parent: "body" },
    { name: "snout", size: [4, 4, 1], pivot: [0, 24, 4], from: [-2, 0, 0], parent: "head", rigid: true },
    { name: "tuskL", size: [1, 2, 1], pivot: [0, 24, 4], from: [-3, 0.5, 0], parent: "head", rigid: true },
    { name: "tuskR", size: [1, 2, 1], pivot: [0, 24, 4], from: [2, 0.5, 0], parent: "head", rigid: true },
    { name: "earL", size: [1, 5, 4], pivot: [-5, 31, 0], from: [-1, -5, -2], parent: "head" },
    { name: "earR", size: [1, 5, 4], pivot: [5, 31, 0], from: [0, -5, -2], parent: "head" },
    { name: "armL", size: [4, 12, 4], pivot: [-6, 22, 0], from: [-2, -10, -2], parent: "body" },
    { name: "armR", size: [4, 12, 4], pivot: [6, 22, 0], from: [-2, -10, -2], parent: "body" },
    // The sword out of the right fist, forward along the arm's +Z.
    { name: "grip", size: [1, 1, 3], pivot: [6, 22, 0], from: [-0.5, -10.5, -1], parent: "armR", rigid: true },
    { name: "guard", size: [3, 1, 1], pivot: [6, 22, 0], from: [-1.5, -10.5, 2], parent: "armR", rigid: true },
    { name: "blade", size: [1, 1.5, 9], pivot: [6, 22, 0], from: [-0.5, -10.75, 3], parent: "armR", rigid: true },
  ];
  if (ingot) parts.push({ name: "ingot", size: [2, 1.5, 4], pivot: [-6, 22, 0], from: [-1, -11.5, 0], parent: "armL" });
  return parts;
}

function paintPiglin(s, zombified) {
  const skinA = zombified ? hex(0xd99a8a) : hex(0xe7a58f);
  const skinB = zombified ? hex(0x8fa06a) : hex(0xc98572);
  const rot = hex(0x6f8a4e);
  const bone = hex(0xe2dccb);
  const leather = hex(0x7a5030);
  const leatherDark = hex(0x4e3018);
  const gold = hex(0xf2c842);
  const flesh = (x, y, seed) => {
    let c = grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * (zombified ? 0.25 : 0.4)), x, y, seed + 1, 0.1);
    if (zombified && hash(x >> 2, y >> 2, seed + 2) > 0.72) c = grain(rot, x, y, seed + 3, 0.15); // rot
    else if (hash(x, y, seed + 4) > 0.95) c = shade(c, 0.82); // bristles
    return c;
  };
  s.part("head", (f, x, y, w, h) => {
    let c = flesh(x, y, 401);
    if (f === "top" && hash(x >> 1, y >> 1, 402) > 0.5) c = shade(c, 0.85);
    // (Zombified: the skull shows through on its left side.)
    if (zombified && (f === "left" || (f === "front" && x < 6) || (f === "top" && x < 7)) && hash(x >> 1, y >> 1, 403) > 0.35) c = grain(bone, x, y, 404, 0.08);
    if (f === "front") {
      // Small eyes under a heavy brow.
      if (y === 5 && x >= 2 && x < w - 2) c = shade(c, 0.72);
      for (const ex of [3, w - 6]) {
        if (y >= 6 && y < 8 && x >= ex && x < ex + 3) c = zombified ? [236, 232, 214] : [246, 240, 226];
        if (y >= 6 && y < 8 && x === ex + (ex < 8 ? 2 : 0) && !zombified) c = [30, 22, 20];
      }
      if (zombified && y >= 5 && y < 9 && x >= 3 && x < 6) c = [34, 26, 22]; // an empty socket
    }
    return c;
  });
  s.part("snout", (f, x, y, w, h) => {
    if (f === "front" && y >= 3 && y < 6 && (x === 1 || x === 2 || x === w - 2 || x === w - 3)) return [58, 30, 26]; // nostrils
    return grain(zombified ? hex(0xd08d80) : hex(0xeaa898), x, y, 405, 0.08);
  });
  for (const t of ["tuskL", "tuskR"]) s.part(t, () => hex(0xf0e6c8));
  for (const ear of ["earL", "earR"]) s.part(ear, (f, x, y, w, h) => (zombified && ear === "earL" && y > h * 0.5 ? grain(rot, x, y, 406, 0.2) : flesh(x, y, 407)));
  s.part("body", (f, x, y, w, h) => {
    // A leather loincloth and belt (a gold buckle); zombified, torn, ribs showing.
    if (y >= h - 9) {
      if (y < h - 7) return f === "front" && x >= 6 && x < 10 ? gold : grain(leatherDark, x, y, 408, 0.12);
      if (zombified && hash(x >> 1, y >> 1, 409) > 0.7) return flesh(x, y, 410);
      return grain(leather, x, y, 411, 0.14);
    }
    let c = flesh(x, y, 412);
    if (zombified && f === "front" && x >= 2 && x < 7 && y >= 4 && y < 13) c = y % 3 === 0 ? grain(bone, x, y, 413, 0.08) : [52, 30, 28];
    if (!zombified && f === "front" && y >= 2 && y < 4 && x >= 2 && x < w - 2) c = grain(gold, x, y, 414, 0.1); // a gold chain
    return c;
  });
  for (const arm of ["armL", "armR"]) {
    s.part(arm, (f, x, y, w, h) => {
      if (!zombified && y >= 6 && y < 8) return grain(gold, x, y, 415, 0.12); // gold bands
      if (zombified && arm === "armR" && y > 8 && f !== "top") return grain(bone, x, y, 416, 0.1);
      return flesh(x, y, 417);
    });
  }
  for (const leg of ["legL", "legR"]) {
    s.part(leg, (f, x, y, w, h) => {
      if (y >= h - 3 || f === "bottom") return grain(leatherDark, x, y, 418, 0.12); // hooves
      if (y < 8) return grain(leather, x, y, 419, 0.14);
      return flesh(x, y, 420);
    });
  }
  s.part("grip", (f, x, y) => grain(hex(0x6b4a2b), x, y, 421, 0.2));
  s.part("guard", (f, x, y) => grain(gold, x, y, 422, 0.15));
  s.part("blade", (f, x, y, w, h) => (f === "top" ? hex(0xfff1a0) : grain(mix(gold, hex(0xfff1a0), 0.3), x, y, 423, 0.1)));
  if (!zombified) s.part("ingot", (f, x, y) => (f === "top" ? hex(0xfff3a2) : grain(gold, x, y, 424, 0.1)));
}

function animatePiglin(p, st, zombified) {
  const swing = Math.sin(st.walkPhase) * 0.6 * st.walk;
  p.legL.rotation.x = swing;
  p.legR.rotation.x = -swing;
  const hit = st.attack < 1 ? Math.sin(st.attack * Math.PI) : 0;
  const admire = st.admire ?? 0;
  // The sword arm: raised to strike while angry (zombified: both arms out, as a zombie).
  const angry = (st.aim ?? 0) > 0;
  p.armR.rotation.x = (angry ? (zombified ? -1.4 : -0.9) : -swing * 0.6 - 0.1) - hit * 1.3;
  p.armL.rotation.x = admire ? -1.25 : angry && zombified ? -1.4 + hit * 0.4 : swing * 0.6;
  p.armL.rotation.z = admire ? 0.45 : -0.06;
  p.armR.rotation.z = 0.06;
  if (p.ingot) p.ingot.visible = !!admire;
  // Ears flop with the walk.
  p.earL.rotation.z = -0.35 - Math.abs(Math.sin(st.walkPhase)) * 0.25 * st.walk - Math.sin(st.time * 1.7) * 0.04;
  p.earR.rotation.z = 0.35 + Math.abs(Math.sin(st.walkPhase)) * 0.25 * st.walk + Math.sin(st.time * 1.9) * 0.04;
  p.head.rotation.y = admire ? 0.35 : st.headYaw;
  p.head.rotation.x = admire ? 0.45 : -st.headPitch;
  // (Shaking: turning into a zombified one in the Overworld.)
  p.body.rotation.z = (st.shake ? Math.sin(st.time * 40) * 0.06 : 0) + Math.sin(st.walkPhase * 0.5) * 0.04 * st.walk;
}

const PIGLIN = {
  parts: piglinParts(true),
  paint: (s) => paintPiglin(s, false),
  animate: (p, st) => animatePiglin(p, st, false),
};
const ZOMBIFIED_PIGLIN = {
  parts: piglinParts(false),
  paint: (s) => paintPiglin(s, true),
  animate: (p, st) => animatePiglin(p, st, true),
};

// The hoglin: a massive bristly beast, head held low with tusks curving up,
// a dark mane along its spine. A zoglin (variant 1) is its rotting,
// zombified form, its ribs and skull showing.
const HOGLIN = {
  parts: [
    { name: "body", size: [16, 13, 24], pivot: [0, 10, 0], from: [-8, 0, -12] },
    { name: "mane", size: [1, 5, 18], pivot: [0, 23, 0], from: [-0.5, 0, -10], parent: "body", rigid: true },
    { name: "head", size: [14, 7, 14], pivot: [0, 17, 11], from: [-7, -4, 0], parent: "body" },
    { name: "tuskL", size: [2, 10, 2], pivot: [0, 17, 11], from: [-7.5, -3, 10], parent: "head", rigid: true },
    { name: "tuskR", size: [2, 10, 2], pivot: [0, 17, 11], from: [5.5, -3, 10], parent: "head", rigid: true },
    { name: "earL", size: [6, 1, 4], pivot: [0, 17, 11], from: [-12, 2, 2], parent: "head", rigid: true },
    { name: "earR", size: [6, 1, 4], pivot: [0, 17, 11], from: [6, 2, 2], parent: "head", rigid: true },
    { name: "legFL", size: [6, 11, 6], pivot: [-4.5, 11, 8], from: [-3, -11, -3] },
    { name: "legFR", size: [6, 11, 6], pivot: [4.5, 11, 8], from: [-3, -11, -3] },
    { name: "legBL", size: [5, 11, 5], pivot: [-4.5, 11, -8], from: [-2.5, -11, -2.5] },
    { name: "legBR", size: [5, 11, 5], pivot: [4.5, 11, -8], from: [-2.5, -11, -2.5] },
  ],
  paint(s, v = 0) {
    const zog = v === 1;
    const hideA = zog ? hex(0xc49890) : hex(0xd49c7a);
    const hideB = zog ? hex(0x8a9c70) : hex(0xa8705a);
    const maneC = zog ? hex(0x5d6a48) : hex(0x5e3a26);
    const bone = hex(0xe8e0cc);
    const hide = (x, y, seed) => {
      let c = grain(mix(hideA, hideB, hash(x >> 1, y >> 1, seed) * 0.55), x, y, seed + 1, 0.12);
      if (hash(x, y >> 1, seed + 2) > 0.9) c = shade(c, 0.78); // bristles
      if (zog && hash(x >> 2, y >> 2, seed + 3) > 0.86) c = grain(bone, x, y, seed + 4, 0.08);
      return c;
    };
    s.part("body", (f, x, y, w, h) => {
      let c = hide(x, y, 431);
      if (f === "top") c = grain(mix(c, maneC, 0.35), x, y, 432, 0.1);
      if (zog && (f === "left" || f === "right") && y > 6 && y < 20 && x % 4 === 0) c = grain(bone, x, y, 433, 0.08); // ribs
      return c;
    });
    s.part("mane", (f, x, y, w, h) => grain(maneC, x, y, 434, 0.2));
    s.part("head", (f, x, y, w, h) => {
      let c = hide(x, y, 435);
      if (f === "front") {
        c = grain(zog ? hex(0xc49c96) : hex(0xd99f86), x, y, 436, 0.1); // the snout's flat end
        if (y >= 5 && y < 9 && (x === 7 || x === 8 || x === w - 8 || x === w - 9)) c = [60, 30, 26]; // nostrils
      }
      if ((f === "left" || f === "right") && y >= 3 && y < 5) {
        const d = fromFront(f, x, w);
        if (d >= 16 && d < 19) c = zog ? [200, 60, 50] : [26, 18, 16]; // eyes
      }
      if (zog && f === "top" && hash(x >> 1, y >> 1, 437) > 0.78) c = grain(bone, x, y, 438, 0.08);
      return c;
    });
    for (const t of ["tuskL", "tuskR"]) s.part(t, (f, x, y, w, h) => (y < 3 ? hex(0xfaf2dc) : hex(0xe7dcbc)));
    for (const ear of ["earL", "earR"]) s.part(ear, (f, x, y) => hide(x, y, 439));
    for (const leg of ["legFL", "legFR", "legBL", "legBR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 3 || f === "bottom" ? grain(hex(0x3a2a22), x, y, 440, 0.1) : hide(x, y, 441)));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.55 * st.walk;
    p.legFL.rotation.x = swing;
    p.legBR.rotation.x = swing;
    p.legFR.rotation.x = -swing;
    p.legBL.rotation.x = -swing;
    // Head low; an attack heaves it up (the toss).
    const toss = st.attack < 1 ? Math.sin(st.attack * Math.PI) : 0;
    p.head.rotation.x = 0.5 - toss * 0.9 - st.headPitch * 0.4;
    p.head.rotation.y = st.headYaw * 0.6;
    p.body.rotation.x = -toss * 0.08;
  },
};

// The wither skeleton: the skeleton's frame, a fifth taller (MODELS: scale),
// in charred black bone, a stone sword in its right hand.
const WITHER_SKELETON = {
  scale: 1.22,
  parts: [
    ...SKELETON.parts.filter((q) => !q.name.startsWith("bow") && q.name !== "string"),
    { name: "grip", size: [1, 1, 3], pivot: [4.5, 21.5, 0], from: [-0.5, -11, -1], parent: "armR", rigid: true },
    { name: "guard", size: [3, 1, 1], pivot: [4.5, 21.5, 0], from: [-1.5, -11, 2], parent: "armR", rigid: true },
    { name: "blade", size: [1, 1.5, 9], pivot: [4.5, 21.5, 0], from: [-0.5, -11.25, 3], parent: "armR", rigid: true },
  ],
  paint(s) {
    const coal = hex(0x353538);
    const coalLight = hex(0x4f4f53);
    const coalDark = hex(0x1a1a1b);
    const charred = (x, y, seed) => {
      let c = grain(mix(coal, coalLight, hash(x, y >> 1, seed) * 0.5), x, y, seed + 1, 0.12);
      if (hash(x, y >> 1, seed + 2) > 0.9) c = coalDark;
      return c;
    };
    s.part("head", (f, x, y, w, h) => {
      let c = charred(x, y, 451);
      if (f === "front") {
        for (const ex of [2, w - 7]) if (y >= 5 && y < 9 && x >= ex && x < ex + 5) c = y === 5 || x === ex ? coalDark : [6, 6, 6];
        if (y >= 10 && y < 12 && x >= w / 2 - 1 && x < w / 2 + 1) c = [8, 8, 8];
        if (y >= 12 && y < 15 && x >= 3 && x < w - 3) c = (x + 1) % 2 === 0 ? coalDark : coalLight; // teeth
      }
      return c;
    });
    s.part("body", (f, x, y, w, h) => {
      let c = charred(x, y, 452);
      if (f === "front") {
        const mid = Math.abs(x - (w - 1) / 2);
        if (y < h - 3 && y % 3 === 1 && mid > 1) c = coalLight;
        else if (y < h - 3 && mid > 1) c = [8, 8, 8];
      }
      return c;
    });
    s.part("pelvis", (f, x, y) => charred(x, y, 453));
    s.part("spine", () => coalDark);
    for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y) => (y % 8 === 4 ? coalDark : charred(x, y, 454)));
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y) => (y % 12 === 6 || y % 12 === 7 ? coalDark : charred(x, y, 455)));
    s.part("grip", (f, x, y) => grain(hex(0x6b4a2b), x, y, 456, 0.2));
    s.part("guard", (f, x, y) => grain(hex(0x6e6e6e), x, y, 457, 0.15));
    s.part("blade", (f, x, y, w, h) => (f === "top" ? hex(0xa8a8a8) : grain(hex(0x828282), x, y, 458, 0.18)));
  },
  animate(p, st) {
    const swing = Math.sin(st.walkPhase) * 0.6 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    const hit = st.attack < 1 ? Math.sin(st.attack * Math.PI) : 0;
    const angry = (st.aim ?? 0) > 0;
    p.armR.rotation.x = (angry ? -1.1 : -swing * 0.5 - 0.1) - hit * 1.3;
    p.armL.rotation.x = angry ? -0.5 + swing * 0.3 : swing * 0.5;
    p.armL.rotation.z = -0.1;
    p.armR.rotation.z = 0.1;
    p.body.rotation.z = Math.sin(st.walkPhase * 0.5) * 0.04 * st.walk;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch;
  },
};

// The strider: a warm red body on two long legs, a crest of bristles on top;
// out of the lava it turns cold (variant 1: purple-grey), its bristles droop
// and it shivers (st.cold).
const STRIDER = {
  parts: [
    { name: "legL", size: [4, 13, 4], pivot: [-4, 13, 0], from: [-2, -13, -2] },
    { name: "legR", size: [4, 13, 4], pivot: [4, 13, 0], from: [-2, -13, -2] },
    { name: "body", size: [16, 14, 16], pivot: [0, 13, 0], from: [-8, 0, -8] },
    { name: "hairF", size: [14, 6, 0.5], pivot: [0, 27, 4], from: [-7, 0, -0.25], parent: "body" },
    { name: "hairM", size: [14, 7, 0.5], pivot: [0, 27, 0], from: [-7, 0, -0.25], parent: "body" },
    { name: "hairB", size: [14, 6, 0.5], pivot: [0, 27, -4], from: [-7, 0, -0.25], parent: "body" },
  ],
  paint(s, v = 0) {
    const cold = v === 1;
    const skinA = cold ? hex(0x7c5f86) : hex(0xa63a33);
    const skinB = cold ? hex(0x5d4568) : hex(0x83281f);
    const hairC = cold ? hex(0x9a8ea3) : hex(0x4a1d18);
    const hide = (x, y, seed) => {
      let c = grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.6), x, y, seed + 1, 0.1);
      if (hash(x >> 1, y >> 1, seed + 2) > 0.92) c = shade(c, 0.75); // warts
      return c;
    };
    s.part("body", (f, x, y, w, h) => {
      let c = hide(x, y, 461);
      if (f === "front") {
        // Small pale eyes and a long thin mouth.
        if (y >= 7 && y < 10 && ((x >= 6 && x < 9) || (x >= w - 9 && x < w - 6))) c = cold ? [222, 214, 236] : [255, 214, 120];
        if (y === 18 && x >= 6 && x < w - 6) c = shade(skinB, 0.55);
      }
      return c;
    });
    for (const hair of ["hairF", "hairM", "hairB"]) {
      s.part(hair, (f, x, y, w, h) => (x % 3 === 0 && f !== "top" ? null : grain(mix(hairC, skinB, hash(x, y, 462) * 0.4), x, y, 463, 0.15)));
    }
    for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 2 ? shade(skinB, 0.6) : hide(x, y, 464)));
  },
  animate(p, st) {
    const cold = st.cold ?? 0;
    const swing = Math.sin(st.walkPhase) * 0.6 * st.walk;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.legL.rotation.z = -swing * 0.15;
    p.legR.rotation.z = -swing * 0.15;
    // A rolling, waddling gait; shivering when cold.
    const shiver = cold ? Math.sin(st.time * 45) * 0.05 : 0;
    p.body.rotation.z = Math.sin(st.walkPhase) * 0.12 * st.walk + shiver;
    p.body.rotation.y = st.headYaw * 0.3;
    p.body.position.y = (13 - Math.abs(Math.sin(st.walkPhase)) * 1.2 * st.walk) * PX;
    // Bristles: upright and swaying when warm, drooping flat when cold.
    for (const [k, [name, lean]] of [["hairF", 0.35], ["hairM", 0], ["hairB", -0.35]].entries()) {
      const part = p[name];
      part.rotation.x = cold ? (k === 1 ? 0.55 : Math.sign(lean) * 1.25) : lean + Math.sin(st.time * 3 + k) * 0.08;
    }
  },
};

// The endermite: a small segmented violet-grey grub, wriggling.
const ENDERMITE = {
  parts: [
    { name: "s0", size: [4, 3, 2], pivot: [0, 0, 3.5], from: [-2, 0, 0] },
    { name: "s1", size: [6, 4, 5], pivot: [0, 0, 1], from: [-3, 0, -2.5] },
    { name: "s2", size: [3, 3, 1], pivot: [0, 0, -2], from: [-1.5, 0, -0.5] },
    { name: "s3", size: [1, 2, 1], pivot: [0, 0, -3], from: [-0.5, 0, -0.5] },
  ],
  paint(s) {
    const a = hex(0x2a1e33);
    const b = hex(0x4c3a5a);
    for (const [i, seg] of ["s0", "s1", "s2", "s3"].entries()) {
      s.part(seg, (f, x, y, w, h) => {
        let c = grain(mix(a, b, hash(x, y, 471 + i) * 0.6), x, y, 475 + i, 0.15);
        if (hash(x, y, 480 + i) > 0.9) c = hex(0xb090d0); // violet specks
        if (seg === "s0" && f === "front" && y === 2 && (x === 1 || x === w - 2)) c = [196, 96, 220];
        return c;
      });
    }
  },
  animate(p, st) {
    const t = st.time * 9 + st.walkPhase * 2;
    for (let i = 0; i < 4; i++) p[`s${i}`].rotation.y = Math.sin(t + i * 1.4) * 0.25 * (0.4 + st.walk);
  },
};

// The silverfish: a long, grey, plated bug of seven segments (in four that
// move), its back plates rigid on them.
const SILVERFISH = {
  parts: [
    { name: "s0", size: [3, 2, 2], pivot: [0, 0, 5], from: [-1.5, 0, 0] },
    { name: "s1", size: [4, 3, 2], pivot: [0, 0, 3], from: [-2, 0, 0], parent: "s0", rigid: true },
    { name: "s2", size: [6, 4, 3], pivot: [0, 0, 0], from: [-3, 0, 0] },
    { name: "plate1", size: [8, 2, 3], pivot: [0, 0, 0], from: [-4, 4, 0], parent: "s2", rigid: true },
    { name: "s3", size: [3, 3, 3], pivot: [0, 0, -3], from: [-1.5, 0, 0] },
    { name: "plate2", size: [6, 2.5, 3], pivot: [0, 0, -3], from: [-3, 3, 0], parent: "s3", rigid: true },
    { name: "s4", size: [2, 2, 3], pivot: [0, 0, -6], from: [-1, 0, 0] },
    { name: "s5", size: [2, 1, 2], pivot: [0, 0, -8], from: [-1, 0, 0], parent: "s4", rigid: true },
    { name: "s6", size: [1, 1, 2], pivot: [0, 0, -10], from: [-0.5, 0, 0], parent: "s4", rigid: true },
  ],
  paint(s) {
    const a = hex(0x7d7d7d);
    const b = hex(0xa6a6a6);
    for (const [i, seg] of ["s0", "s1", "s2", "s3", "s4", "s5", "s6", "plate1", "plate2"].entries()) {
      s.part(seg, (f, x, y, w, h) => {
        let c = grain(mix(a, b, hash(x >> 1, y, 491 + i) * 0.6), x, y, 501 + i, 0.12);
        if (seg.startsWith("plate") && y % 2 === 0) c = shade(c, 0.82);
        if (seg === "s0" && f === "front" && y === 2 && (x === 0 || x === w - 1)) c = [28, 28, 28];
        return c;
      });
    }
  },
  animate(p, st) {
    const t = st.time * 10 + st.walkPhase * 2;
    for (const [i, seg] of ["s0", "s2", "s3", "s4"].entries()) p[seg].rotation.y = Math.sin(t + i * 1.2) * 0.22 * (0.4 + st.walk);
  },
};

// The shulker: a purple shell, its lid lifting and turning to show the pale
// head inside (st.open 0-1). It faces +Y from the block it is stuck to
// (mobs.js turns the whole model to that face).
const SHULKER = {
  parts: [
    { name: "base", size: [16, 8, 16], pivot: [0, 0, 0], from: [-8, 0, -8] },
    { name: "lid", size: [16, 12, 16], pivot: [0, 4, 0], from: [-8, 0, -8] },
    { name: "head", size: [6, 6, 6], pivot: [0, 6, 0], from: [-3, 0, -3] },
  ],
  paint(s) {
    const shell = hex(0xa070a8);
    const shellDark = hex(0x76507e);
    const shellLight = hex(0xbf8fc5);
    const plated = (x, y, seed) => {
      let c = grain(mix(shell, shellLight, hash(x >> 2, y >> 2, seed) * 0.4), x, y, seed + 1, 0.06);
      if (x % 8 === 0 || y % 8 === 0) c = shade(c, 0.88);
      return c;
    };
    s.part("base", (f, x, y, w, h) => {
      let c = plated(x, y, 511);
      if (f === "top") c = grain(hex(0x2c1c30), x, y, 512, 0.1); // inside, dark
      if (f !== "top" && f !== "bottom" && y < 2) c = shellDark; // the rim
      return c;
    });
    s.part("lid", (f, x, y, w, h) => {
      let c = plated(x, y, 513);
      if (f === "bottom") c = grain(hex(0x3a2440), x, y, 514, 0.1);
      if (f !== "top" && f !== "bottom" && y >= h - 2) c = shellDark;
      if (f === "top" && (Math.abs(x - w / 2 + 0.5) < 1.5 || Math.abs(y - w / 2 + 0.5) < 1.5)) c = shade(c, 0.9);
      return c;
    });
    s.part("head", (f, x, y, w, h) => {
      let c = grain(mix(hex(0xe2e6a6), hex(0xc3cc82), hash(x, y, 515) * 0.5), x, y, 516, 0.06);
      if (f === "front" && y >= 4 && y < 6 && (x === 2 || x === w - 3)) c = [40, 30, 44];
      if (f === "front" && y === 8 && x >= 4 && x < w - 4) c = [120, 120, 80];
      return c;
    });
  },
  animate(p, st) {
    const open = Math.max(0, Math.min(1, st.open ?? 0));
    p.lid.position.y = (4 + open * 8) * PX;
    p.lid.rotation.y = open * open * open * open * Math.PI * 0.125; // (vanilla's small twist as it opens)
    p.head.position.y = (4 + open * 4) * PX;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.x = -st.headPitch * open;
  },
};

// Projectiles drawn as creatures (mobs.js `projectile`): the ghast's big
// fireball (it can be hit back), the blaze's small one, the shulker's
// homing bullet. Each spins as it flies.
function fireballPaint(s, name, seed) {
  const core = hex(0x3a1206);
  const deep = hex(0x8a2208);
  const flame = hex(0xff6a12);
  const hot = hex(0xffc838);
  s.part(name, (f, x, y, w, h) => {
    // A dark, smouldering ball swirled with flame (vanilla's fire charge).
    const n = hash(x >> 1, y >> 1, seed);
    const swirl = Math.sin((x + y * 0.7) * 0.9 + n * 4);
    if (swirl > 0.55 && n > 0.35) return grain(hot, x, y, seed + 1, 0.1);
    if (swirl > -0.1 || n > 0.8) return grain(mix(flame, deep, hash(x, y, seed + 2) * 0.5), x, y, seed + 3, 0.12);
    return grain(mix(core, deep, n * 0.6), x, y, seed + 4, 0.15);
  });
}
const GHAST_FIREBALL = {
  parts: [{ name: "ball", size: [12, 12, 12], pivot: [0, 6, 0], from: [-6, -6, -6] }],
  paint: (s) => fireballPaint(s, "ball", 521),
  animate(p, st) {
    p.ball.rotation.set(st.time * 3.1, st.time * 2.3, st.time * 1.7);
  },
};
const SMALL_FIREBALL = {
  parts: [{ name: "ball", size: [5, 5, 5], pivot: [0, 2.5, 0], from: [-2.5, -2.5, -2.5] }],
  paint: (s) => fireballPaint(s, "ball", 531),
  animate(p, st) {
    p.ball.rotation.set(st.time * 7, st.time * 5, 0);
  },
};
const SHULKER_BULLET = {
  parts: [{ name: "ball", size: [5, 5, 5], pivot: [0, 2.5, 0], from: [-2.5, -2.5, -2.5] }],
  paint(s) {
    s.part("ball", (f, x, y, w, h) => {
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      return edge === 0 ? hex(0x9a6aa8) : grain(mix(hex(0xfffbe0), hex(0xf2e6a0), hash(x, y, 541)), x, y, 542, 0.08);
    });
  },
  animate(p, st) {
    p.ball.rotation.set(st.time * 6, st.time * 4.5, st.time * 3);
  },
};

export const MODELS = {
  fluffalo: FLUFFALO,
  hoplet: HOPLET,
  mossback: MOSSBACK,
  zombie: ZOMBIE,
  villager: VILLAGER,
  player: PLAYER,
  skeleton: SKELETON,
  spider: SPIDER,
  cow: COW,
  pig: PIG,
  chicken: CHICKEN,
  butterfly: BUTTERFLY,
  parrot: PARROT,
  fish: FISH,
  alien: ALIEN,
  alien_gray: ALIEN_GRAY,
  alien_red: ALIEN_RED,
  alien_blue: ALIEN_BLUE,
  guard: GUARD,
  // (Round 11) A Survival world's mobs (the slimes: one model at three sizes).
  creeper: CREEPER,
  enderman: ENDERMAN,
  slime: { ...SLIME, scale: 4 },
  slime_medium: { ...SLIME, scale: 2 },
  slime_small: SLIME,
  witch: WITCH,
  sheep: SHEEP,
  iron_golem: IRON_GOLEM,
  wolf: WOLF,
  cod: COD,
  salmon: SALMON,
  // (Round 12) The Nether's and the End's (the magma cubes: one model at three sizes).
  ghast: GHAST,
  blaze: BLAZE,
  magma_cube: { ...MAGMA, scale: 4 },
  magma_cube_medium: { ...MAGMA, scale: 2 },
  magma_cube_small: MAGMA,
  piglin: PIGLIN,
  zombified_piglin: ZOMBIFIED_PIGLIN,
  hoglin: HOGLIN,
  zoglin: { ...HOGLIN, paint: (s) => HOGLIN.paint(s, 1) },
  wither_skeleton: WITHER_SKELETON,
  strider: STRIDER,
  endermite: ENDERMITE,
  silverfish: SILVERFISH,
  shulker: SHULKER,
  ghast_fireball: GHAST_FIREBALL,
  small_fireball: SMALL_FIREBALL,
  shulker_bullet: SHULKER_BULLET,
};
// (Round 23) The four alien crews redone and six new races (js/alien-models.js; the older four above stay unused).
Object.assign(MODELS, ALIEN_MODELS);

// Shared per species: skin texture, material and part geometries.
const built = new Map();

// Concatenates indexed geometries (same attributes) into one.
function mergeGeometries(list) {
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const size = list[0].getAttribute(name).itemSize;
    const arrays = list.map((g) => g.getAttribute(name).array);
    const merged = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of arrays) {
      merged.set(a, o);
      o += a.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(merged, size));
  }
  const idx = [];
  let base = 0;
  for (const g of list) {
    for (const i of g.index.array) idx.push(i + base);
    base += g.getAttribute("position").count;
  }
  out.setIndex(idx);
  return out;
}

// (Round 11) `variant`: a skin of the species' own (a sheep's wool colour, a
// villager's profession), painted by def.paint(skin, variant) and kept apart.
function buildSpecies(kind, variant = 0) {
  const key = variant ? `${kind}#${variant}` : kind;
  if (built.has(key)) return built.get(key);
  const def = MODELS[kind];
  const skin = new Skin(def.parts);
  def.paint(skin, variant);
  const texture = skin.texture();
  const material = createEntityMaterial("map", texture);
  // Rigid parts are baked into their parent's geometry.
  const pieces = {};
  for (const part of def.parts) {
    const g = boxGeometry(skin, part);
    let owner = part;
    while (owner.rigid) {
      const parent = def.parts.find((q) => q.name === owner.parent);
      g.translate((owner.pivot[0] - parent.pivot[0]) * PX, (owner.pivot[1] - parent.pivot[1]) * PX, (owner.pivot[2] - parent.pivot[2]) * PX);
      owner = parent;
    }
    (pieces[owner.name] ||= []).push(g);
  }
  const geometries = {};
  for (const [name, list] of Object.entries(pieces)) geometries[name] = list.length === 1 ? list[0] : mergeGeometries(list);
  const entry = { def, skin, texture, material, geometries };
  built.set(key, entry);
  return entry;
}

// Creates a model instance: { root, tilt, parts, meshes, scale, animate(state) }.
// `root` is positioned/rotated by the mob; `tilt` is used for death (and
// scaled by `scale`: a big slime is the small one's model, four times over).
// (Round 23) Creatures with a model of their own (the companion: js/companion-model.js).
export const CUSTOM_MODELS = {};
export function registerCustomModel(kind, make) {
  CUSTOM_MODELS[kind] = make;
}

export function createMobModel(kind, variant = 0) {
  if (CUSTOM_MODELS[kind]) return CUSTOM_MODELS[kind](variant); // (Round 23)
  const { def, material, geometries } = buildSpecies(kind, variant);
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  const scale = def.scale ?? 1;
  if (scale !== 1) tilt.scale.setScalar(scale);
  root.add(tilt);
  const parts = {};
  const meshes = [];
  for (const part of def.parts) {
    if (part.rigid) continue;
    const group = new THREE.Group();
    const parent = part.parent ? def.parts.find((q) => q.name === part.parent) : null;
    const pp = parent ? parent.pivot : [0, 0, 0];
    group.position.set((part.pivot[0] - pp[0]) * PX, (part.pivot[1] - pp[1]) * PX, (part.pivot[2] - pp[2]) * PX);
    const mesh = new THREE.Mesh(geometries[part.name], material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    (parent ? parts[parent.name] : tilt).add(group);
    parts[part.name] = group;
    meshes.push(mesh);
  }
  return {
    root,
    tilt,
    parts,
    meshes,
    scale,
    animate: (state) => def.animate(parts, state),
  };
}

// The painted skin as a canvas (for debugging / a model viewer).
export function skinCanvas(kind) {
  const { skin } = buildSpecies(kind);
  const canvas = document.createElement("canvas");
  canvas.width = skin.W;
  canvas.height = skin.H;
  canvas.getContext("2d").putImageData(new ImageData(skin.data, skin.W, skin.H), 0, 0);
  return canvas;
}

// One merged geometry of a whole model frozen in a pose (state is what
// animate() takes), with the species material: for drawing crowds of far
// away mobs as a single instanced mesh (see crowd.js).
export function createPoseGeometry(kind, state) {
  const model = createMobModel(kind);
  model.animate({ walkPhase: 0, walk: 0, headYaw: 0, headPitch: 0, time: 0, vy: 0, graze: 0, hide: 0, attack: 1, swing: 0, ...state });
  model.root.updateMatrixWorld(true);
  const list = model.meshes.map((mesh) => {
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    return g;
  });
  const { texture } = buildSpecies(kind);
  return { geometry: mergeGeometries(list), texture };
}
