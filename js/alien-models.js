// (Round 23) The aliens' box models: the four crews of the UFOs redone with
// more detail (the green trooper, the gray sharpshooter, the red brute, the
// blue flanker) and six new races (js/alien-races.js has their numbers):
//   seer     a tall, thin grey with an elongated skull, a robe and a long
//            focus rod (its charged sniper beam); its eyes flare while it charges;
//   brute    a squat, armoured juggernaut: wide pauldrons, a sunken helmeted
//            head, fists like anvils and a stubby scatter cannon;
//   jelly    a floating jellyfish psychic: a glowing bell with a brain-like
//            core, six trailing tentacles and two oral arms (homing orbs);
//   skitter  an insectoid: a low thorax and a swollen abdomen on six legs,
//            compound eyes and mandibles (an acid burst);
//   saurian  a reptilian trooper: a snouted head with a crest, scaled armour,
//            a swinging tail and a drum-fed plasma launcher (lobbed grenades);
//   golem    a crystal golem: a hulking body of dark stone grown through with
//            glowing crystals, a pulsing core in its chest (crystal shards).
// Same format as js/mob-models.js (parts in model pixels, a painted skin, an
// animate function); registered into its MODELS there. Bright colours that
// should not glow are matte (js/mob-models.js MATTE: the glow shader skips
// them); the glowing ones (eyes, emitters, seams, crystals) are marked G().
const MATTE = 248;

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
function grain(c, x, y, s, amount, cell = 1) {
  return shade(c, 1 + (hash(Math.floor(x / cell), Math.floor(y / cell), s) - 0.5) * amount);
}
// A glowing texel (kept bright: the glow shader lights it up).
const G = (c) => [c[0], c[1], c[2], 255];
// Paints part `name` with fn(face, x, y, w, h); every colour not marked G() is matte.
function paintWith(s) {
  return (name, fn) =>
    s.part(name, (f, x, y, w, h) => {
      const c = fn(f, x, y, w, h);
      if (!c) return c;
      return c.length === 4 ? c : [c[0], c[1], c[2], MATTE];
    });
}
// A panelled surface: base colour with grain and darker panel seams every `cell` texels.
function panel(base, x, y, seed, cell = 6, seam = 0.72) {
  let c = grain(base, x, y, seed, 0.08);
  if (x % cell === 0 || y % cell === 0) c = shade(c, seam);
  return c;
}
// Big almond eyes (glossy, with a highlight) on a front face.
function eyes(c, x, y, w, h, o) {
  const { cy = 0.5, rx = 4.4, ry = 3, slant = 0.4, gap = 0.27, col = [6, 8, 12], hi = [150, 190, 200], glow = false } = o;
  for (const [cx, dir] of [[w * gap, -1], [w * (1 - gap), 1]]) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - (h * cy - dx * dir * slant);
    if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) < 1) {
      c = glow ? G(col) : col;
      if (Math.abs(dx + dir * rx * 0.3) < 0.9 && Math.abs(dy + ry * 0.35) < 0.9) c = glow ? G(hi) : hi;
      else if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 0.72) c = glow ? G(shade(col, 0.75)) : shade(col, 1.6);
    }
  }
  return c;
}

// ---------- Shared animation: a biped with a gun arm ----------

function biped(p, st, o = {}) {
  const k = o.stride ?? 0.8;
  const swing = Math.sin(st.walkPhase) * k * st.walk;
  p.legL.rotation.x = swing;
  p.legR.rotation.x = -swing;
  if (p.armL) p.armL.rotation.x = -swing * 0.7;
  const aim = st.aim ?? 0;
  const recoil = st.attack < 1 ? (1 - st.attack) * (o.recoil ?? 0.22) : 0;
  if (p.armR) {
    p.armR.rotation.x = aim > 0 ? -1.5 - st.headPitch * 0.9 + recoil : swing * 0.7 - 0.2;
    p.armR.rotation.z = 0;
  }
  // A body that bobs and leans into the walk; breathing at rest.
  p.body.rotation.x = (o.lean ?? 0.05) + st.walk * 0.08;
  p.body.rotation.z = Math.sin(st.walkPhase) * 0.04 * st.walk;
  p.body.position.y = (p.body.userData.y0 ??= p.body.position.y) + Math.abs(Math.cos(st.walkPhase)) * 0.03 * st.walk + Math.sin(st.time * 1.7) * 0.008;
  if (p.head) {
    p.head.rotation.x = -st.headPitch;
    p.head.rotation.y = st.headYaw;
    p.head.rotation.z = Math.sin(st.time * 1.3) * (o.tilt ?? 0.06);
  }
}

// ---------- The four crews, redone ----------

// Green: the common trooper. A grey-green alien with a huge head, glossy
// eyes and two little antennae, in a ribbed silver flight suit with a
// power pack on its back, shoulder pads, knee guards and a laser pistol.
const ALIEN = {
  parts: [
    { name: "legL", size: [3, 9, 3], pivot: [-1.5, 9, 0], from: [-1.5, -9, -1.5] },
    { name: "legR", size: [3, 9, 3], pivot: [1.5, 9, 0], from: [-1.5, -9, -1.5] },
    { name: "kneeL", size: [3.4, 2, 1], pivot: [-1.5, 9, 0], from: [-1.7, -6, 1.2], parent: "legL", rigid: true },
    { name: "kneeR", size: [3.4, 2, 1], pivot: [1.5, 9, 0], from: [-1.7, -6, 1.2], parent: "legR", rigid: true },
    { name: "body", size: [6, 8, 3], pivot: [0, 9, 0], from: [-3, 0, -1.5] },
    { name: "pack", size: [5, 6, 2], pivot: [0, 9, 0], from: [-2.5, 1.5, -3.5], parent: "body", rigid: true },
    { name: "head", size: [10, 9, 9], pivot: [0, 17, 0], from: [-5, 0, -4.5], parent: "body" },
    { name: "antL", size: [1, 4, 1], pivot: [0, 17, 0], from: [-3.5, 8.5, -1], parent: "head", rigid: true },
    { name: "antR", size: [1, 4, 1], pivot: [0, 17, 0], from: [2.5, 8.5, -1], parent: "head", rigid: true },
    { name: "armL", size: [2, 9, 2], pivot: [-4, 16, 0], from: [-1, -8, -1], parent: "body" },
    { name: "armR", size: [2, 9, 2], pivot: [4, 16, 0], from: [-1, -8, -1], parent: "body" },
    { name: "padL", size: [3, 2, 3], pivot: [-4, 16, 0], from: [-1.6, -0.5, -1.5], parent: "armL", rigid: true },
    { name: "padR", size: [3, 2, 3], pivot: [4, 16, 0], from: [-1.4, -0.5, -1.5], parent: "armR", rigid: true },
    { name: "gun", size: [2, 6, 3], pivot: [4, 16, 0], from: [-1, -14, -1.5], parent: "armR", rigid: true },
    { name: "gunCoil", size: [2.6, 2, 2.6], pivot: [4, 16, 0], from: [-1.3, -12, -1.3], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const skinA = hex(0x86d160);
    const skinB = hex(0x5aa843);
    const suit = hex(0x9aa6b2);
    const suitDark = hex(0x5f6b78);
    const glow = [90, 255, 140];
    const green = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.7), x, y, seed + 1, 0.08);
    P("head", (f, x, y, w, h) => {
      let c = green(x, y, 301);
      if (f === "top") c = shade(c, 1.06);
      if (f === "bottom") c = shade(c, 0.72);
      if (f !== "top" && f !== "bottom" && y > h - 4) c = shade(c, 0.88); // the chin's shadow
      if (f === "front") {
        c = eyes(c, x, y, w, h, { cy: 0.48, rx: 4.6, ry: 3.1, slant: 0.38 });
        if (y === 15 && x >= 8 && x < 12) c = shade(green(x, y, 302), 0.55); // a small mouth
        if (y >= 12 && y < 14 && (x === 9 || x === 10)) c = shade(c, 0.82); // nostrils
      }
      if ((f === "left" || f === "right") && y >= 6 && y < 10 && Math.abs(x - w / 2) < 2) c = shade(c, 0.8); // ear holes
      return c;
    });
    for (const a of ["antL", "antR"]) P(a, (f, x, y) => (y < 2 ? G(glow) : green(x, y, 303)));
    P("body", (f, x, y, w, h) => {
      let c = grain(suit, x, y, 311, 0.08);
      if (y % 4 === 0) c = shade(c, 0.86); // ribbing
      if (y >= 11 && y < 13) c = grain(suitDark, x, y, 312, 0.1); // the belt
      if (f === "front" && y >= 11 && y < 13 && x >= 5 && x < 7) c = G(glow); // a glowing buckle
      if (f === "front" && y >= 2 && y < 6 && x >= 4 && x < 8) c = shade(suit, 1.12); // a chest plate
      if (f === "front" && y === 4 && x >= 5 && x < 7) c = G([120, 230, 255]); // its light
      return c;
    });
    P("pack", (f, x, y, w, h) => {
      let c = panel(hex(0x4b545e), x, y, 313, 4);
      if (f === "back" && y >= 3 && y < h - 3 && x >= 3 && x < w - 3) c = G(y % 3 ? glow : [40, 160, 80]); // the power cell's window
      return c;
    });
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y) => (y < 7 ? grain(suit, x, y, 321, 0.08) : y < 9 ? grain(suitDark, x, y, 323, 0.1) : green(x, y, 322)));
    for (const pad of ["padL", "padR"]) P(pad, (f, x, y) => panel(suitDark, x, y, 324, 3, 0.8));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y >= h - 4 ? grain(hex(0x3c434c), x, y, 331, 0.12) : y >= h - 5 ? grain(suitDark, x, y, 333, 0.1) : grain(suit, x, y, 332, 0.08)));
    for (const k of ["kneeL", "kneeR"]) P(k, (f, x, y) => panel(suitDark, x, y, 334, 3));
    P("gun", (f, x, y, w, h) => {
      let c = panel(hex(0x3a3f48), x, y, 341, 4, 0.8);
      if (y < 3) c = G([80, 255, 120]); // the emitter at the muzzle
      return c;
    });
    P("gunCoil", (f, x, y) => (y % 2 ? G([60, 220, 110]) : hex(0x2b3036)));
  },
  animate: (p, st) => biped(p, st),
};

// Gray: a tall sharpshooter with a bulging cranium, huge black eyes, a
// high collar and a long coat, a scoped burst rifle.
const ALIEN_GRAY = {
  parts: [
    { name: "legL", size: [2, 11, 2], pivot: [-1.5, 11, 0], from: [-1, -11, -1] },
    { name: "legR", size: [2, 11, 2], pivot: [1.5, 11, 0], from: [-1, -11, -1] },
    { name: "body", size: [5, 9, 3], pivot: [0, 11, 0], from: [-2.5, 0, -1.5] },
    { name: "coat", size: [6, 6, 4], pivot: [0, 11, 0], from: [-3, -4, -2], parent: "body", rigid: true },
    { name: "collar", size: [6, 2, 4], pivot: [0, 11, 0], from: [-3, 8, -2], parent: "body", rigid: true },
    { name: "head", size: [9, 10, 8], pivot: [0, 20, 0], from: [-4.5, 0, -4], parent: "body" },
    { name: "crown", size: [7, 3, 7], pivot: [0, 20, 0], from: [-3.5, 10, -4.5], parent: "head", rigid: true },
    { name: "armL", size: [2, 12, 2], pivot: [-3.5, 19, 0], from: [-1, -11, -1], parent: "body" },
    { name: "armR", size: [2, 12, 2], pivot: [3.5, 19, 0], from: [-1, -11, -1], parent: "body" },
    { name: "gun", size: [2, 12, 3], pivot: [3.5, 19, 0], from: [-1, -22, -1.5], parent: "armR", rigid: true },
    { name: "scope", size: [1, 4, 1.6], pivot: [3.5, 19, 0], from: [-0.5, -17, -3], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const skinA = hex(0xaeb7c0);
    const skinB = hex(0x8f99a4);
    const coat = hex(0x2c3340);
    const gray = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.07);
    P("head", (f, x, y, w, h) => {
      let c = gray(x, y, 401);
      if (f === "top") c = shade(c, 1.06);
      if (f === "bottom") c = shade(c, 0.74);
      if (f === "front") {
        c = eyes(c, x, y, w, h, { cy: 0.56, rx: 3.6, ry: 3.4, slant: 0.55, gap: 0.26, col: [4, 6, 10], hi: [90, 110, 140] });
        if (y === h - 4 && x >= w * 0.42 && x < w * 0.58) c = shade(c, 0.5); // a thin mouth
        if (y < 5 && (x + y) % 5 === 0) c = shade(c, 0.9); // veins on the brow
      }
      return c;
    });
    P("crown", (f, x, y) => shade(gray(x, y, 402), f === "top" ? 1.08 : 0.97));
    P("body", (f, x, y, w, h) => {
      let c = grain(coat, x, y, 411, 0.1);
      if (f === "front" && x === Math.floor(w / 2)) c = G([90, 220, 255]); // a glowing seam
      if (y >= h - 6 && y < h - 4) c = grain(hex(0x1a1f27), x, y, 412, 0.1);
      return c;
    });
    P("coat", (f, x, y, w, h) => (f === "top" ? null : grain(shade(coat, 0.9), x, y, 413, 0.1)));
    P("collar", (f, x, y) => (f === "top" && x > 2 && x < 9 ? null : panel(hex(0x3a4352), x, y, 414, 3)));
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y, w, h) => (y >= h - 5 ? shade(gray(x, y, 421), 0.9) : grain(coat, x, y, 422, 0.1)));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y >= h - 4 ? grain(hex(0x15191f), x, y, 431, 0.1) : grain(coat, x, y, 432, 0.1)));
    P("gun", (f, x, y, w, h) => {
      let c = panel(hex(0x2a3038), x, y, 441, 5, 0.75);
      if (y < 3) c = G([90, 220, 255]);
      if (y > 5 && y < 9 && (f === "front" || f === "back")) c = G([60, 170, 210]); // a glowing coil
      return c;
    });
    P("scope", (f, x, y) => (f === "front" || f === "back" ? G([255, 80, 80]) : hex(0x15181d)));
  },
  animate: (p, st) => biped(p, st, { lean: 0.08, tilt: 0.08 }),
};

// Red: the armoured brute. Horns, burning slit eyes and tusks; armour plates
// on the chest and shoulders, a glowing plasma canister on its back feeding
// a heavy cannon.
const ALIEN_RED = {
  parts: [
    { name: "legL", size: [4, 9, 4], pivot: [-2.5, 9, 0], from: [-2, -9, -2] },
    { name: "legR", size: [4, 9, 4], pivot: [2.5, 9, 0], from: [-2, -9, -2] },
    { name: "body", size: [9, 11, 5], pivot: [0, 9, 0], from: [-4.5, 0, -2.5] },
    { name: "tank", size: [6, 7, 3], pivot: [0, 9, 0], from: [-3, 2.5, -5.5], parent: "body", rigid: true },
    { name: "head", size: [8, 8, 8], pivot: [0, 20, 0], from: [-4, 0, -4], parent: "body" },
    { name: "hornL", size: [2, 5, 2], pivot: [0, 20, 0], from: [-5.5, 6, -1], parent: "head", rigid: true },
    { name: "hornR", size: [2, 5, 2], pivot: [0, 20, 0], from: [3.5, 6, -1], parent: "head", rigid: true },
    { name: "armL", size: [4, 10, 4], pivot: [-6.5, 19, 0], from: [-2, -9, -2], parent: "body" },
    { name: "armR", size: [4, 10, 4], pivot: [6.5, 19, 0], from: [-2, -9, -2], parent: "body" },
    { name: "pauldL", size: [6, 3, 6], pivot: [-6.5, 19, 0], from: [-3.5, -1, -3], parent: "armL", rigid: true },
    { name: "pauldR", size: [6, 3, 6], pivot: [6.5, 19, 0], from: [-2.5, -1, -3], parent: "armR", rigid: true },
    { name: "gun", size: [5, 8, 5], pivot: [6.5, 19, 0], from: [-2.5, -17, -2.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const skinA = hex(0xb8352a);
    const skinB = hex(0x8c281f);
    const plate = hex(0x3f2f2c);
    const plateLight = hex(0x5b4642);
    const red = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.1);
    const armour = (x, y, seed) => {
      let c = grain(mix(plate, plateLight, hash(x >> 2, y >> 2, seed) * 0.6), x, y, seed + 1, 0.08);
      if (x % 7 === 0 || y % 7 === 0) c = shade(c, 0.7);
      if ((x % 7 === 2 && y % 7 === 2) || (x % 7 === 5 && y % 7 === 2)) c = hex(0x8a7a70); // rivets
      return c;
    };
    P("head", (f, x, y, w, h) => {
      let c = red(x, y, 501);
      if (f === "front") {
        if (y >= 5 && y < 7 && ((x >= 3 && x < 8) || (x >= w - 8 && x < w - 3))) c = G([255, 200, 40]);
        if (y >= 3 && y < 5) c = shade(c, 0.65); // the heavy brow
        if (y >= 11 && y < 13 && x >= 5 && x < w - 5) c = [30, 10, 10];
        if (y >= 10 && y < 14 && (x === 5 || x === w - 6)) c = hex(0xebe2c8); // tusks
      }
      if (f === "top" && (x + y) % 4 === 0) c = shade(c, 0.85);
      return c;
    });
    for (const horn of ["hornL", "hornR"]) P(horn, (f, x, y, w, h) => grain(mix(hex(0xd9cfb4), hex(0x8f7f62), y / h), x, y, 502, 0.12));
    P("body", (f, x, y, w, h) => {
      let c = armour(x, y, 511);
      if (y >= h - 5) c = red(x, y, 512);
      if (f === "front" && x >= w * 0.38 && x < w * 0.62 && y > 6 && y < h - 8) c = G([255, 120, 40]); // a glowing core
      return c;
    });
    P("tank", (f, x, y, w, h) => {
      let c = armour(x, y, 513);
      if (f === "back" && x >= 3 && x < w - 3 && y >= 2 && y < h - 2) c = G(y % 4 < 2 ? [255, 140, 40] : [255, 90, 20]);
      return c;
    });
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y) => (y < 8 ? armour(x, y, 521) : red(x, y, 522)));
    for (const pd of ["pauldL", "pauldR"]) P(pd, (f, x, y) => armour(x, y, 523));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y < h * 0.6 ? armour(x, y, 531) : red(x, y, 532)));
    P("gun", (f, x, y, w, h) => {
      let c = panel(hex(0x2e2624), x, y, 541, 4, 0.8);
      if (y < 4) c = G([255, 140, 40]); // the glowing muzzle
      if (y > 9 && y < 13) c = G(y % 2 ? [255, 90, 30] : [200, 60, 20]); // a heat coil
      return c;
    });
  },
  animate: (p, st) => biped(p, st, { stride: 0.65, lean: 0.1, recoil: 0.35 }),
};

// Blue: a slender, quick flanker in a dark suit with glowing seams, a crest
// and fins, two thruster pods on its back (its blink) and a scatter emitter.
const ALIEN_BLUE = {
  parts: [
    { name: "legL", size: [2, 10, 2], pivot: [-1.5, 10, 0], from: [-1, -10, -1] },
    { name: "legR", size: [2, 10, 2], pivot: [1.5, 10, 0], from: [-1, -10, -1] },
    { name: "body", size: [5, 8, 3], pivot: [0, 10, 0], from: [-2.5, 0, -1.5] },
    { name: "podL", size: [2, 5, 2], pivot: [0, 10, 0], from: [-3, 2, -3.5], parent: "body", rigid: true },
    { name: "podR", size: [2, 5, 2], pivot: [0, 10, 0], from: [1, 2, -3.5], parent: "body", rigid: true },
    { name: "head", size: [8, 9, 8], pivot: [0, 18, 0], from: [-4, 0, -4], parent: "body" },
    { name: "crest", size: [1, 5, 7], pivot: [0, 18, 0], from: [-0.5, 8, -4], parent: "head", rigid: true },
    { name: "finL", size: [1, 5, 3], pivot: [0, 18, 0], from: [-5, 3, -1.5], parent: "head", rigid: true },
    { name: "finR", size: [1, 5, 3], pivot: [0, 18, 0], from: [4, 3, -1.5], parent: "head", rigid: true },
    { name: "armL", size: [2, 10, 2], pivot: [-3.5, 17, 0], from: [-1, -9, -1], parent: "body" },
    { name: "armR", size: [2, 10, 2], pivot: [3.5, 17, 0], from: [-1, -9, -1], parent: "body" },
    { name: "blade", size: [0.6, 5, 2], pivot: [-3.5, 17, 0], from: [-1.3, -10, -0.5], parent: "armL", rigid: true },
    { name: "gun", size: [3, 7, 4], pivot: [3.5, 17, 0], from: [-1.5, -15, -2], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const skinA = hex(0x4c97ff);
    const skinB = hex(0x2d62c8);
    const suit = hex(0x1c2740);
    const suitLight = hex(0x2c3b5e);
    const glow = [90, 230, 255];
    const blue = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.07);
    P("head", (f, x, y, w, h) => {
      let c = blue(x, y, 601);
      if (f === "top") c = shade(c, 1.08);
      if (f === "bottom") c = shade(c, 0.78);
      if (f === "front") {
        c = eyes(c, x, y, w, h, { cy: 0.52, rx: 3.4, ry: 2.5, slant: 0.42, col: [235, 250, 255], hi: [20, 60, 120] });
        if (y === h - 3 && x >= w * 0.4 && x < w * 0.6) c = shade(c, 0.6);
        if ((x === 2 || x === w - 3) && y > h * 0.7) c = G(glow); // cheek marks
      }
      return c;
    });
    for (const part of ["crest", "finL", "finR"]) P(part, (f, x, y) => (y < 2 ? G(shade(glow, 0.85)) : shade(blue(x, y, 611), 0.85)));
    P("body", (f, x, y, w, h) => {
      let c = grain(mix(suit, suitLight, hash(x >> 1, y >> 1, 621) * 0.6), x, y, 622, 0.08);
      if (f === "front" && (x === 2 || x === w - 3) && y < h - 3) c = G(glow);
      if (y >= h - 6 && y < h - 5) c = G(glow);
      return c;
    });
    for (const pod of ["podL", "podR"]) P(pod, (f, x, y, w, h) => (f === "bottom" || y >= h - 2 ? G([120, 235, 255]) : panel(suitLight, x, y, 623, 3)));
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y, w, h) => (y >= h - 4 ? blue(x, y, 631) : y === 4 ? G(glow) : grain(suit, x, y, 632, 0.08)));
    P("blade", (f, x, y) => G(y % 3 ? [160, 240, 255] : glow));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y >= h - 3 ? grain(suitLight, x, y, 641, 0.1) : y === 3 ? G(glow) : grain(suit, x, y, 642, 0.08)));
    P("gun", (f, x, y, w, h) => {
      let c = panel(hex(0x20263a), x, y, 651, 4, 0.8);
      if (y < 3) c = G([120, 235, 255]);
      if (y > 3 && y < 6 && (f === "front" || f === "back")) c = G(glow);
      return c;
    });
  },
  animate: (p, st) => biped(p, st, { stride: 0.95, lean: 0.12 }),
};

// ---------- The new races ----------

// The Seer: a tall, thin grey (about 2.6 blocks) in a dark violet robe,
// its skull swept back, with a long focus rod: the eye flare grows while it
// charges its sniper beam (st.charged).
const ALIEN_SEER = {
  parts: [
    { name: "legL", size: [2, 17, 2], pivot: [-1.5, 17, 0], from: [-1, -17, -1] },
    { name: "legR", size: [2, 17, 2], pivot: [1.5, 17, 0], from: [-1, -17, -1] },
    { name: "body", size: [5, 11, 3], pivot: [0, 17, 0], from: [-2.5, 0, -1.5] },
    { name: "robe", size: [7, 9, 5], pivot: [0, 17, 0], from: [-3.5, -7, -2.5], parent: "body", rigid: true },
    { name: "mantle", size: [8, 3, 5], pivot: [0, 17, 0], from: [-4, 9, -2.5], parent: "body", rigid: true },
    { name: "head", size: [7, 10, 7], pivot: [0, 29, 0], from: [-3.5, 1, -3.5], parent: "body" },
    { name: "skull", size: [5, 6, 8], pivot: [0, 29, 0], from: [-2.5, 6, -9], parent: "head", rigid: true },
    { name: "neck", size: [2, 3, 2], pivot: [0, 29, 0], from: [-1, -1.5, -1], parent: "head", rigid: true },
    { name: "flare", size: [6, 2, 0.6], pivot: [0, 29, 0], from: [-3, 5.5, 3.6], parent: "head" },
    { name: "armL", size: [2, 15, 2], pivot: [-3.5, 27, 0], from: [-1, -14, -1], parent: "body" },
    { name: "armR", size: [2, 15, 2], pivot: [3.5, 27, 0], from: [-1, -14, -1], parent: "body" },
    { name: "gun", size: [1.5, 14, 1.5], pivot: [3.5, 27, 0], from: [-0.75, -27, -0.75], parent: "armR", rigid: true },
    { name: "gem", size: [3, 3, 3], pivot: [3.5, 27, 0], from: [-1.5, -29, -1.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const skinA = hex(0xc9ccd6);
    const skinB = hex(0xa0a5b3);
    const robe = hex(0x2a1d3d);
    const trim = hex(0x6a4f9a);
    const violet = [200, 120, 255];
    const grey = (x, y, seed) => grain(mix(skinA, skinB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.06);
    P("head", (f, x, y, w, h) => {
      let c = grey(x, y, 801);
      if (f === "bottom") c = shade(c, 0.7);
      if (f === "front") {
        c = eyes(c, x, y, w, h, { cy: 0.5, rx: 3, ry: 2.6, slant: 0.7, gap: 0.24, col: [10, 4, 18], hi: [170, 110, 230] });
        if (y === h - 3 && x >= 6 && x < w - 6) c = shade(c, 0.55);
        if (y < 4 && x >= w / 2 - 1 && x < w / 2 + 1) c = G(violet); // a third-eye mark
      }
      return c;
    });
    P("skull", (f, x, y) => shade(grey(x, y, 802), f === "top" ? 1.05 : f === "bottom" ? 0.75 : 0.95));
    P("neck", (f, x, y) => shade(grey(x, y, 803), 0.85));
    P("flare", () => G([230, 170, 255]));
    P("body", (f, x, y, w, h) => {
      let c = grain(robe, x, y, 811, 0.1);
      if (f === "front" && (x === 2 || x === w - 3)) c = grain(trim, x, y, 812, 0.1);
      if (f === "front" && y >= 4 && y < 8 && x >= w / 2 - 1 && x < w / 2 + 1) c = G(violet);
      return c;
    });
    P("robe", (f, x, y, w, h) => (f === "top" ? null : y >= h - 2 ? grain(trim, x, y, 813, 0.1) : grain(shade(robe, 1 - (x % 4 === 0 ? 0.18 : 0)), x, y, 814, 0.1)));
    P("mantle", (f, x, y) => grain(trim, x, y, 815, 0.12));
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y, w, h) => (y >= h - 6 ? grey(x, y, 821) : grain(robe, x, y, 822, 0.1)));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y >= h - 3 ? grain(hex(0x14101c), x, y, 831, 0.1) : grain(shade(robe, 0.85), x, y, 832, 0.1)));
    P("gun", (f, x, y, w, h) => (y % 8 === 3 ? G(violet) : grain(hex(0x2f2840), x, y, 841, 0.12)));
    P("gem", (f, x, y) => G((x + y) % 3 ? [235, 190, 255] : [170, 90, 240]));
  },
  animate(p, st) {
    biped(p, st, { stride: 0.55, lean: 0.04, recoil: 0.5 });
    // Charging: the rod held level and still, the eye flare growing.
    const ch = st.charged ?? 0;
    if (p.flare) {
      const k = ch ? 1 + 0.25 * Math.sin(st.time * 30) : 0.001;
      p.flare.scale.set(k, ch ? k : 0.001, 1);
    }
    if (ch && p.armL) p.armL.rotation.x = -1.2 - st.headPitch; // its other hand on the rod
    p.head.rotation.z *= ch ? 0.1 : 1;
  },
};

// The Juggernaut: a squat armoured brute, wider than tall: a barrel body in
// gunmetal plates with hazard stripes, huge pauldrons, a sunken helmeted
// head with a glowing visor slit, fists like anvils, a scatter cannon on the
// right forearm and two exhaust stacks. It charges (st.charged: the wind-up,
// a roar with its arms thrown wide; then it runs head down).
const ALIEN_BRUTE = {
  parts: [
    { name: "legL", size: [5, 8, 5], pivot: [-3.5, 8, 0], from: [-2.5, -8, -2.5] },
    { name: "legR", size: [5, 8, 5], pivot: [3.5, 8, 0], from: [-2.5, -8, -2.5] },
    { name: "body", size: [13, 12, 8], pivot: [0, 8, 0], from: [-6.5, 0, -4] },
    { name: "stackL", size: [2, 6, 2], pivot: [0, 8, 0], from: [-5, 8, -6], parent: "body", rigid: true },
    { name: "stackR", size: [2, 6, 2], pivot: [0, 8, 0], from: [3, 8, -6], parent: "body", rigid: true },
    { name: "pauldL", size: [6, 5, 9], pivot: [0, 8, 0], from: [-10, 9, -4.5], parent: "body", rigid: true },
    { name: "pauldR", size: [6, 5, 9], pivot: [0, 8, 0], from: [4, 9, -4.5], parent: "body", rigid: true },
    { name: "head", size: [7, 6, 6], pivot: [0, 19, 1], from: [-3.5, -1, -2], parent: "body" },
    { name: "armL", size: [5, 11, 5], pivot: [-9, 17, 0], from: [-2.5, -10, -2.5], parent: "body" },
    { name: "armR", size: [5, 11, 5], pivot: [9, 17, 0], from: [-2.5, -10, -2.5], parent: "body" },
    { name: "fistL", size: [6, 4, 6], pivot: [-9, 17, 0], from: [-3, -14, -3], parent: "armL", rigid: true },
    { name: "gun", size: [5, 7, 5], pivot: [9, 17, 0], from: [-2.5, -17, -2.5], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const metal = hex(0x4a5058);
    const metalDark = hex(0x2c3036);
    const hazard = hex(0xd88a1a);
    const skin = hex(0x6b5a3a);
    const plates = (x, y, seed) => {
      let c = grain(mix(metal, metalDark, hash(x >> 2, y >> 2, seed) * 0.5), x, y, seed + 1, 0.08);
      if (x % 8 === 0 || y % 8 === 0) c = shade(c, 0.62);
      if (x % 8 === 4 && y % 8 === 4) c = hex(0x9aa0a6); // bolts
      return c;
    };
    P("head", (f, x, y, w, h) => {
      let c = plates(x, y, 901);
      if (f === "front") {
        if (y >= 4 && y < 6 && x >= 2 && x < w - 2) c = G([255, 70, 30]); // the visor slit
        if (y >= 8) c = grain(skin, x, y, 902, 0.1); // a jaw under the helmet
        if (y >= 9 && y < 11 && (x === 3 || x === w - 4)) c = hex(0xe8dcc0); // tusks
      }
      return c;
    });
    P("body", (f, x, y, w, h) => {
      let c = plates(x, y, 911);
      if (f === "front" && y >= h - 6 && y < h - 3 && (x + y) % 6 < 3) c = grain(hazard, x, y, 912, 0.1); // hazard stripes
      if (f === "front" && y >= 6 && y < 12 && x >= w / 2 - 2 && x < w / 2 + 2) c = G(y % 2 ? [255, 120, 30] : [255, 170, 60]); // the reactor
      if (y >= h - 2) c = grain(skin, x, y, 913, 0.1);
      return c;
    });
    for (const st of ["stackL", "stackR"]) P(st, (f, x, y, w, h) => (f === "top" ? G([255, 110, 30]) : y < 2 ? metalDark : plates(x, y, 914)));
    for (const pd of ["pauldL", "pauldR"]) P(pd, (f, x, y, w, h) => (f === "top" && (x + y) % 8 < 3 ? grain(hazard, x, y, 921, 0.1) : plates(x, y, 922)));
    for (const arm of ["armL", "armR"]) P(arm, (f, x, y, w, h) => (y < 10 ? plates(x, y, 931) : grain(skin, x, y, 932, 0.1)));
    P("fistL", (f, x, y) => plates(x, y, 933));
    for (const leg of ["legL", "legR"]) P(leg, (f, x, y, w, h) => (y >= h - 4 ? grain(metalDark, x, y, 941, 0.1) : plates(x, y, 942)));
    P("gun", (f, x, y, w, h) => {
      let c = panel(hex(0x24272b), x, y, 951, 4, 0.7);
      if (y < 3) c = G([255, 160, 50]);
      if (y >= 5 && y < 8 && (x % 4 < 2)) c = G([255, 110, 30]);
      return c;
    });
  },
  animate(p, st) {
    const ch = st.charged ?? 0;
    biped(p, st, { stride: 0.6, lean: 0.12, recoil: 0.5, tilt: 0.02 });
    // A heavy waddle.
    p.body.rotation.z = Math.sin(st.walkPhase) * 0.09 * st.walk;
    if (ch) {
      // The wind-up: head up, arms thrown wide, roaring.
      p.armL.rotation.z = -1.0;
      p.armR.rotation.z = 1.0;
      p.armL.rotation.x = -0.6;
      p.armR.rotation.x = -0.6;
      p.head.rotation.x = -0.45 + Math.sin(st.time * 40) * 0.05;
    } else {
      p.armL.rotation.z = 0;
      if (st.walk > 0.9) p.body.rotation.x = 0.35; // running: head down
    }
  },
};

// The Medusoid: a jellyfish psychic floating a block and a half up: a
// translucent-looking violet bell with a glowing core and a ring of eyes,
// six tentacles and two oral arms trailing; it bobs and the tentacles wave.
const JELLY_TENTACLES = [[-4.5, -2], [4.5, -2], [-3, 3.5], [3, 3.5], [0, -4.5], [0, 4.5]];
const ALIEN_JELLY = {
  parts: [
    { name: "body", size: [12, 7, 12], pivot: [0, 30, 0], from: [-6, 0, -6] },
    { name: "rim", size: [14, 2, 14], pivot: [0, 30, 0], from: [-7, -1, -7], parent: "body", rigid: true },
    { name: "dome", size: [8, 3, 8], pivot: [0, 30, 0], from: [-4, 7, -4], parent: "body", rigid: true },
    { name: "core", size: [5, 4, 5], pivot: [0, 30, 0], from: [-2.5, -4, -2.5], parent: "body" },
    ...JELLY_TENTACLES.map(([x, z], i) => ({ name: `t${i}`, size: [1.4, 16, 1.4], pivot: [x, 29, z], from: [-0.7, -16, -0.7], parent: "body" })),
    { name: "armL", size: [2, 11, 2], pivot: [-1.8, 27, 1], from: [-1, -11, -1], parent: "body" },
    { name: "armR", size: [2, 11, 2], pivot: [1.8, 27, 1], from: [-1, -11, -1], parent: "body" },
  ],
  paint(s) {
    const P = paintWith(s);
    const bellA = hex(0x9a5fd0);
    const bellB = hex(0x6a3aa0);
    const pink = [255, 120, 220];
    const bell = (x, y, seed) => grain(mix(bellA, bellB, (Math.sin(x * 0.7 + y * 0.4) + 1) * 0.35), x, y, seed, 0.08);
    P("body", (f, x, y, w, h) => {
      let c = bell(x, y, 1001);
      if (f !== "top" && f !== "bottom") {
        if (x % 6 === 2) c = shade(c, 0.8); // the bell's ribs
        if (y >= h - 5 && y < h - 3 && x % 6 === 4) c = G([255, 240, 120]); // a ring of small eyes
        if (y >= h - 5 && y < h - 3 && x % 6 === 5) c = G([40, 20, 10]);
      }
      if (f === "bottom") c = G(mix(pink, [120, 40, 160], hash(x, y, 1002) * 0.6)); // glowing underside
      return c;
    });
    P("rim", (f, x, y) => (f === "bottom" || y > 1 ? G([255, 140, 230]) : shade(bell(x, y, 1003), 0.85)));
    P("dome", (f, x, y) => shade(bell(x, y, 1004), 1.1));
    P("core", (f, x, y) => G((x + y) % 4 < 2 ? [255, 200, 255] : [230, 110, 255])); // the brain
    for (let i = 0; i < JELLY_TENTACLES.length; i++) P(`t${i}`, (f, x, y, w, h) => (y % 5 === 0 ? G(pink) : grain(mix(bellA, [60, 20, 80], y / h), x, y, 1010 + i, 0.1)));
    for (const a of ["armL", "armR"]) P(a, (f, x, y, w, h) => (y >= h - 3 ? G([255, 160, 250]) : grain(mix(pink, bellB, 0.6), x, y, 1020, 0.1)));
  },
  animate(p, st) {
    const t = st.time;
    const bob = Math.sin(t * 1.6) * 0.12;
    p.body.position.y = (p.body.userData.y0 ??= p.body.position.y) + bob;
    // The bell pulses (it swims); leaning a little into the drift.
    const pulse = 1 + Math.sin(t * 3.2) * 0.06;
    p.body.scale.set(pulse, 2 - pulse, pulse);
    p.body.rotation.x = st.walk * 0.25;
    p.body.rotation.y = Math.sin(t * 0.5) * 0.15;
    for (let i = 0; i < JELLY_TENTACLES.length; i++) {
      const q = p[`t${i}`];
      if (!q) continue;
      q.rotation.x = Math.sin(t * 2.1 + i) * 0.22 - st.walk * 0.35;
      q.rotation.z = Math.cos(t * 1.7 + i * 1.3) * 0.18;
    }
    // The oral arms rise toward the target while it casts.
    const cast = st.aim ? 1 : 0;
    const rec = st.attack < 1 ? (1 - st.attack) : 0;
    p.armL.rotation.x = cast ? -0.9 - rec * 0.6 + Math.sin(t * 5) * 0.1 : Math.sin(t * 2) * 0.2;
    p.armR.rotation.x = cast ? -0.9 - rec * 0.6 + Math.cos(t * 5) * 0.1 : Math.cos(t * 2) * 0.2;
    if (p.core) p.core.scale.setScalar(1 + 0.15 * Math.sin(t * 6) + rec * 0.4);
  },
};

// The Skitterer: an insectoid. A low armoured thorax, a swollen striped
// abdomen with wing cases, a wedge head with compound eyes and mandibles,
// six legs walking in tripods; it spits acid bursts from its head.
const SKITTER_LEGS = [[-4, 2.5], [-4, 0], [-4, -2.5], [4, 2.5], [4, 0], [4, -2.5]];
const ALIEN_SKITTER = {
  parts: [
    { name: "body", size: [8, 5, 8], pivot: [0, 8, 0], from: [-4, 0, -4] },
    { name: "abdomen", size: [9, 7, 11], pivot: [0, 8, 0], from: [-4.5, 0.5, -14], parent: "body", rigid: true },
    { name: "head", size: [6, 5, 6], pivot: [0, 10, 4], from: [-3, -2.5, 0], parent: "body" },
    { name: "mandL", size: [1, 2, 4], pivot: [0, 10, 4], from: [-2.5, -3, 5], parent: "head", rigid: true },
    { name: "mandR", size: [1, 2, 4], pivot: [0, 10, 4], from: [1.5, -3, 5], parent: "head", rigid: true },
    { name: "antL", size: [1, 1, 6], pivot: [0, 10, 4], from: [-2, 2.5, 4], parent: "head", rigid: true },
    { name: "antR", size: [1, 1, 6], pivot: [0, 10, 4], from: [1, 2.5, 4], parent: "head", rigid: true },
    ...SKITTER_LEGS.map(([x, z], i) => ({ name: `leg${i}`, size: [1.5, 12, 1.5], pivot: [x, 9, z], from: [-0.75, -12, -0.75], parent: "body" })),
  ],
  paint(s) {
    const P = paintWith(s);
    const chitinA = hex(0x2f4a2a);
    const chitinB = hex(0x1c2c19);
    const yellow = hex(0xc8c040);
    const chitin = (x, y, seed) => {
      let c = grain(mix(chitinA, chitinB, hash(x >> 1, y >> 1, seed) * 0.7), x, y, seed + 1, 0.1);
      if ((x + y * 3) % 11 === 0) c = shade(c, 1.35); // a sheen
      return c;
    };
    P("body", (f, x, y) => (f === "top" && x % 5 === 0 ? shade(chitin(x, y, 1101), 0.7) : chitin(x, y, 1102)));
    P("abdomen", (f, x, y, w, h) => {
      let c = chitin(x, y, 1103);
      if (f !== "top" && f !== "bottom" && Math.floor(y / 3) % 2 === 0) c = grain(yellow, x, y, 1104, 0.12); // warning stripes
      if (f === "top" && Math.abs(x - w / 2) < 0.6) c = shade(c, 0.5); // the wing cases' seam
      if (f === "back" && y >= h / 2 - 1 && y < h / 2 + 1 && x >= w / 2 - 2 && x < w / 2 + 2) c = G([170, 255, 60]); // an acid gland
      return c;
    });
    P("head", (f, x, y, w, h) => {
      let c = chitin(x, y, 1105);
      if (f === "front" || f === "left" || f === "right") {
        const ex = f === "front" ? [2, w - 3] : [w / 2];
        for (const cx of ex) if (Math.hypot(x + 0.5 - cx, y + 0.5 - h * 0.35) < (f === "front" ? 2 : 2.4)) c = G((x + y) % 2 ? [255, 90, 30] : [200, 40, 10]); // compound eyes
      }
      if (f === "front" && y >= h - 3 && x >= w / 2 - 1 && x < w / 2 + 1) c = G([170, 255, 60]); // the spitter
      return c;
    });
    for (const m of ["mandL", "mandR"]) P(m, (f, x, y) => grain(hex(0x6a5a3a), x, y, 1106, 0.12));
    for (const a of ["antL", "antR"]) P(a, (f, x, y) => chitin(x, y, 1107));
    for (let i = 0; i < SKITTER_LEGS.length; i++) P(`leg${i}`, (f, x, y, w, h) => (y % 6 === 0 ? shade(chitin(x, y, 1108), 0.6) : chitin(x, y, 1109)));
  },
  animate(p, st) {
    const t = st.walkPhase * 1.6;
    const k = 0.25 + 0.55 * st.walk;
    for (let i = 0; i < SKITTER_LEGS.length; i++) {
      const q = p[`leg${i}`];
      if (!q) continue;
      const side = i < 3 ? -1 : 1;
      const tri = (i % 2) ^ (side > 0 ? 1 : 0); // alternating tripods
      const ph = t + (tri ? Math.PI : 0);
      q.rotation.z = side * (0.9 + Math.max(0, Math.sin(ph)) * 0.35 * k); // splayed out, lifting on its swing
      q.rotation.x = Math.cos(ph) * 0.5 * k + (i % 3 - 1) * 0.35;
    }
    p.body.position.y = (p.body.userData.y0 ??= p.body.position.y) + Math.abs(Math.sin(t)) * 0.04 * st.walk;
    p.head.rotation.x = -st.headPitch * 0.8;
    p.head.rotation.y = st.headYaw;
    // The head jerks back as it spits.
    if (st.attack < 1) p.head.rotation.x -= (1 - st.attack) * 0.4;
    p.head.rotation.z = Math.sin(st.time * 9) * 0.05;
  },
};

// The Saurian: a reptilian trooper. A snouted head with a bony crest and
// slit yellow eyes, green scales under a tan armour vest, digitigrade legs,
// a heavy tail that swings, a drum-fed plasma grenade launcher.
const ALIEN_SAURIAN = {
  parts: [
    { name: "legL", size: [3, 11, 3], pivot: [-2, 11, 0], from: [-1.5, -11, -1.5] },
    { name: "legR", size: [3, 11, 3], pivot: [2, 11, 0], from: [-1.5, -11, -1.5] },
    { name: "body", size: [7, 11, 5], pivot: [0, 11, 0], from: [-3.5, 0, -2.5] },
    { name: "vest", size: [8, 6, 6], pivot: [0, 11, 0], from: [-4, 4, -3], parent: "body", rigid: true },
    { name: "tail", size: [3, 3, 13], pivot: [0, 12, -2.5], from: [-1.5, -2.5, -13], parent: "body" },
    { name: "head", size: [5, 6, 5], pivot: [0, 22, 0], from: [-2.5, 0, -2.5], parent: "body" },
    { name: "snout", size: [4, 3, 5], pivot: [0, 22, 0], from: [-2, 0, 2.5], parent: "head", rigid: true },
    { name: "crest", size: [1, 4, 7], pivot: [0, 22, 0], from: [-0.5, 5, -4], parent: "head", rigid: true },
    { name: "armL", size: [3, 10, 3], pivot: [-5, 20, 0], from: [-1.5, -9, -1.5], parent: "body" },
    { name: "armR", size: [3, 10, 3], pivot: [5, 20, 0], from: [-1.5, -9, -1.5], parent: "body" },
    { name: "gun", size: [3, 11, 3], pivot: [5, 20, 0], from: [-1.5, -19, -1.5], parent: "armR", rigid: true },
    { name: "drum", size: [4, 4, 4], pivot: [5, 20, 0], from: [-2, -12, 1], parent: "armR", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const scaleA = hex(0x4f8a3a);
    const scaleB = hex(0x2f5a24);
    const belly = hex(0xb9b27a);
    const vest = hex(0x8a7448);
    const scales = (x, y, seed) => {
      let c = grain(mix(scaleA, scaleB, hash(x >> 1, y >> 1, seed) * 0.8), x, y, seed + 1, 0.1);
      if ((x + (y % 2) * 1) % 2 === 0 && y % 2 === 0) c = shade(c, 0.82); // scale pattern
      return c;
    };
    P("head", (f, x, y, w, h) => {
      let c = scales(x, y, 1201);
      if ((f === "left" || f === "right") && y >= 2 && y < 4 && Math.abs(x - w * 0.6) < 1.6) c = G([255, 220, 40]);
      if ((f === "left" || f === "right") && y >= 2 && y < 4 && Math.abs(x - w * 0.6) < 0.4) c = [10, 10, 5];
      if (f === "front" && y >= 2 && y < 4 && (x === 1 || x === w - 2)) c = G([255, 220, 40]);
      return c;
    });
    P("snout", (f, x, y, w, h) => {
      let c = scales(x, y, 1202);
      if (f === "bottom" || y >= h - 2) c = grain(belly, x, y, 1203, 0.1);
      if (f === "front" && y === h - 3 && x % 2 === 0) c = hex(0xf0ead0); // teeth
      if (f === "top" && y >= h - 2 && (x === 1 || x === w - 2)) c = shade(c, 0.5); // nostrils
      return c;
    });
    P("crest", (f, x, y) => (y < 2 ? grain(hex(0xb04a2a), x, y, 1204, 0.1) : scales(x, y, 1205)));
    P("body", (f, x, y, w, h) => (f === "front" ? grain(belly, x, y, 1211, 0.08) : scales(x, y, 1212)));
    P("vest", (f, x, y, w, h) => {
      let c = panel(vest, x, y, 1213, 5, 0.75);
      if (f === "front" && y >= 4 && y < 7 && x % 4 < 2) c = G([120, 255, 80]); // grenades on the bandolier
      return c;
    });
    P("tail", (f, x, y, w, h) => (f === "bottom" ? grain(belly, x, y, 1214, 0.1) : f === "top" && x % 4 === 0 ? grain(hex(0xb04a2a), x, y, 1215, 0.1) : scales(x, y, 1216)));
    for (const a of ["armL", "armR"]) P(a, (f, x, y, w, h) => (y < 5 ? panel(vest, x, y, 1221, 4) : scales(x, y, 1222)));
    for (const l of ["legL", "legR"]) P(l, (f, x, y, w, h) => (y >= h - 3 ? grain(hex(0x2a2a20), x, y, 1231, 0.1) : scales(x, y, 1232)));
    P("gun", (f, x, y, w, h) => (y < 3 ? G([140, 255, 90]) : panel(hex(0x3a3a2c), x, y, 1241, 4, 0.7)));
    P("drum", (f, x, y) => (f === "left" || f === "right" ? G((x + y) % 4 < 2 ? [120, 255, 80] : [60, 160, 40]) : panel(hex(0x2e2e22), x, y, 1242, 3)));
  },
  animate(p, st) {
    biped(p, st, { stride: 0.85, lean: 0.18, recoil: 0.45 });
    if (p.tail) {
      p.tail.rotation.y = Math.sin(st.time * 2 + st.walkPhase * 0.5) * 0.35;
      p.tail.rotation.x = -0.15 + Math.sin(st.walkPhase) * 0.08 * st.walk;
    }
  },
};

// The Crystal Golem: a hulking body of dark stone grown through with
// glowing cyan crystals (shoulders, back, fists), a pulsing core in its
// chest that fires the crystal shards; slow, heavy steps.
const ALIEN_GOLEM = {
  parts: [
    { name: "legL", size: [5, 12, 5], pivot: [-3.5, 12, 0], from: [-2.5, -12, -2.5] },
    { name: "legR", size: [5, 12, 5], pivot: [3.5, 12, 0], from: [-2.5, -12, -2.5] },
    { name: "body", size: [14, 13, 8], pivot: [0, 12, 0], from: [-7, 0, -4] },
    { name: "cr1", size: [3, 9, 3], pivot: [0, 12, 0], from: [-5, 10, -3], parent: "body", rigid: true },
    { name: "cr2", size: [2, 6, 2], pivot: [0, 12, 0], from: [-1, 12, -4], parent: "body", rigid: true },
    { name: "cr3", size: [4, 11, 4], pivot: [0, 12, 0], from: [2, 9, -3.5], parent: "body", rigid: true },
    { name: "cr4", size: [2, 5, 2], pivot: [0, 12, 0], from: [5.5, 11, 0], parent: "body", rigid: true },
    { name: "core", size: [4, 4, 1], pivot: [0, 18, 4], from: [-2, -2, 0], parent: "body" },
    { name: "head", size: [7, 7, 7], pivot: [0, 25, 0], from: [-3.5, 0, -3], parent: "body" },
    { name: "armL", size: [5, 14, 5], pivot: [-9.5, 23, 0], from: [-2.5, -13, -2.5], parent: "body" },
    { name: "armR", size: [5, 14, 5], pivot: [9.5, 23, 0], from: [-2.5, -13, -2.5], parent: "body" },
    { name: "fistL", size: [6, 5, 6], pivot: [-9.5, 23, 0], from: [-3, -17, -3], parent: "armL", rigid: true },
    { name: "fistR", size: [6, 5, 6], pivot: [9.5, 23, 0], from: [-3, -17, -3], parent: "armR", rigid: true },
    { name: "crL", size: [2, 6, 2], pivot: [-9.5, 23, 0], from: [-1, -2, -1], parent: "armL", rigid: true },
  ],
  paint(s) {
    const P = paintWith(s);
    const rockA = hex(0x3a3d46);
    const rockB = hex(0x24262c);
    const cyan = [90, 240, 255];
    const rock = (x, y, seed) => {
      let c = grain(mix(rockA, rockB, hash(x >> 2, y >> 1, seed) * 0.8), x, y, seed + 1, 0.14, 2);
      if (hash(x >> 1, y >> 1, seed + 5) < 0.06) c = G(mix(cyan, [40, 140, 200], hash(x, y, seed))); // crystal veins
      return c;
    };
    const crystal = (x, y, seed) => G(mix([180, 250, 255], [40, 170, 230], (hash(x >> 1, y, seed) + (y % 4) / 6) * 0.7));
    P("head", (f, x, y, w, h) => {
      let c = rock(x, y, 1301);
      if (f === "front" && y >= 5 && y < 7 && (Math.abs(x - 3) < 1.5 || Math.abs(x - (w - 4)) < 1.5)) c = G(cyan);
      if (f === "front" && y >= 9 && y < 11 && x >= 4 && x < w - 4) c = shade(c, 0.5);
      return c;
    });
    P("body", (f, x, y) => rock(x, y, 1311));
    for (const c of ["cr1", "cr2", "cr3", "cr4", "crL"]) P(c, (f, x, y) => crystal(x, y, 1320));
    P("core", (f, x, y) => G((x + y) % 3 ? [200, 255, 255] : cyan));
    for (const a of ["armL", "armR"]) P(a, (f, x, y) => rock(x, y, 1331));
    for (const fi of ["fistL", "fistR"]) P(fi, (f, x, y) => (f === "bottom" || (x + y) % 5 === 0 ? crystal(x, y, 1332) : rock(x, y, 1333)));
    for (const l of ["legL", "legR"]) P(l, (f, x, y) => rock(x, y, 1341));
  },
  animate(p, st) {
    biped(p, st, { stride: 0.45, lean: 0.06, recoil: 0.3, tilt: 0.02 });
    p.body.rotation.z = Math.sin(st.walkPhase) * 0.07 * st.walk; // a heavy sway
    // Both arms swing (it has no gun arm: the core fires); raised a little while aiming.
    const swing = Math.sin(st.walkPhase) * 0.45 * st.walk;
    p.armL.rotation.x = -swing - (st.aim ? 0.35 : 0);
    p.armR.rotation.x = swing - (st.aim ? 0.35 : 0);
    const rec = st.attack < 1 ? 1 - st.attack : 0;
    if (p.core) p.core.scale.setScalar(1 + 0.2 * Math.sin(st.time * 4) + rec * 0.8);
  },
};

// The models, by mob kind (js/mob-models.js merges them into MODELS).
export const ALIEN_MODELS = {
  alien: ALIEN,
  alien_gray: ALIEN_GRAY,
  alien_red: ALIEN_RED,
  alien_blue: ALIEN_BLUE,
  alien_seer: ALIEN_SEER,
  alien_brute: ALIEN_BRUTE,
  alien_jelly: ALIEN_JELLY,
  alien_skitter: ALIEN_SKITTER,
  alien_saurian: ALIEN_SAURIAN,
  alien_golem: ALIEN_GOLEM,
};
