// (Round 23) Player skins: the player's box model (js/mob-models.js
// "player", the Wayfarer) in other clothes, painted pixel by pixel in code
// like every other model, with extra boxes for what sticks out (helmets,
// a hat's brim, sunglasses, a vest, a backpack, a katana). Each skin is
// registered as a model kind of its own ("player_<id>") with the player's
// own animation, so the avatar (js/player-avatar.js), the remote players
// (js/net/players.js) and the skin picker (js/skin-picker.js) only swap the
// kind. The Muscle Guy has bigger arms and a broader chest (its arms hang
// farther out; the hand sockets are where every skin has them).
//
// Pixels: TS = 2 texels per model pixel, so a head's face is 16 x 16
// texels, the body's front 16 x 24, an arm's or a leg's faces 8 x 24.
// Faces: fy = 0 is the top edge of a side face; on the front face fx = 0 is
// the model's own right (-X) side. Extra boxes (`rigid`) are merged into
// the part they sit on and move with it.
import { MODELS } from "./mob-models.js";
import { SKIN_IDS, validSkin } from "./skin-list.js";

// ---------- Painting helpers (as js/mob-models.js's) ----------

const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
function hash(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const grain = (c, x, y, s, amount, cell = 1) => shade(c, 1 + (hash(Math.floor(x / cell), Math.floor(y / cell), s) - 0.5) * amount);
const cloth = (x, y, seed, a, b) => grain(mix(a, b, hash(x >> 1, y >> 2, seed) * 0.5), x, y, seed + 1, 0.08);
// Distance (texels) from the front edge on a side face.
const fromFront = (f, x, w) => (f === "right" ? x : w - 1 - x);
const side = (f) => f === "left" || f === "right";

// Camouflage: blobs of three or four tones (a coarse value noise).
function camo(x, y, seed, tones) {
  const a = hash(Math.floor(x / 3), Math.floor(y / 3), seed);
  const b = hash(Math.floor((x + 1) / 2), Math.floor((y + 2) / 2), seed + 9);
  const v = a * 0.65 + b * 0.35;
  const i = v < 0.3 ? 0 : v < 0.55 ? 1 : v < 0.78 ? 2 : 3;
  return grain(tones[Math.min(i, tones.length - 1)], x, y, seed + 3, 0.07);
}

// ---------- The parts ----------

// The player's boxes (the Wayfarer's: js/mob-models.js PLAYER).
const BASE = () => MODELS.player.parts.map((p) => ({ ...p }));
// An extra box on a part: `from` relative to that part's pivot.
const extra = (name, parent, pivot, size, from) => ({ name, size, pivot, from, parent, rigid: true });
const HEAD = [0, 24, 0];
const BODY = [0, 12, 0];

// ---------- The head ----------

// The face and hair: o.skin, o.hair (colours), o.style ("short", "buzz",
// "slick", "wild", "long", "bald", "mask"), o.eyes (iris), o.beard
// ("stubble", "mustache", "full"), o.face(x, y, c) and o.over(f, x, y, c)
// for anything on top.
function paintHead(s, o) {
  const skin = hex(o.skin);
  const skinShade = shade(skin, 0.84);
  const hair = hex(o.hair ?? 0x3b2a1e);
  const hairDark = shade(hair, 0.7);
  const iris = hex(o.eyes ?? 0x4a6a8a);
  const hairAt = (x, y, seed) => grain(mix(hair, hairDark, hash(x, y >> 1, seed) * 0.8), x, y, seed + 1, 0.12);
  const style = o.style || "short";
  s.part("head", (f, x, y, w, h) => {
    let c = grain(skin, x, y, 301, 0.06);
    if (f === "bottom") c = grain(skinShade, x, y, 303, 0.06);
    else if (f === "top") c = style === "bald" ? (hash(x >> 2, y >> 2, 304) > 0.8 ? shade(skin, 1.1) : c) : style === "buzz" ? mix(hairAt(x, y, 302), skin, 0.25) : hairAt(x, y, 302);
    else {
      // How far down the hair comes (texels from the top) on this face.
      let fringe = 0;
      if (style === "short") fringe = f === "front" ? 3 + Math.floor(hash(x >> 1, 0, 305) * 2) : f === "back" ? 11 : 5 + Math.floor(hash(x, 0, 306) * 2);
      else if (style === "buzz") fringe = f === "front" ? 2 : f === "back" ? 6 : 3;
      else if (style === "slick") fringe = f === "front" ? 2 + (x > 9 ? 1 : 0) : f === "back" ? 10 : 4;
      else if (style === "wild") fringe = f === "front" ? 2 + Math.floor(hash(x, 1, 307) * 3) : f === "back" ? 13 + Math.floor(hash(x, 2, 308) * 3) : 7 + Math.floor(hash(x, 3, 309) * 6);
      else if (style === "long") fringe = f === "front" ? 3 + Math.floor(hash(x >> 1, 4, 310) * 2) : f === "back" ? 16 : side(f) ? (fromFront(f, x, w) < 4 ? 6 : 15) : 6;
      if (y < fringe) c = style === "buzz" ? mix(hairAt(x, y, 311), skin, 0.25) : hairAt(x, y, 311);
      if (f === "front" && style !== "mask") {
        for (const ex of [3, 9]) {
          if (y === 7 && x >= ex && x < ex + 4) c = shade(o.brows ? hex(o.brows) : hairDark, 1.05);
          if (y >= 8 && y < 10 && x >= ex && x < ex + 4) {
            const k = x - ex;
            c = k === 0 || k === 3 ? [236, 232, 226] : y === 8 && k === (ex === 3 ? 2 : 1) ? [20, 22, 26] : iris;
          }
        }
        if (y === 11 && (x === 7 || x === 8)) c = skinShade; // nose
        if (y === 13 && x >= 6 && x < 10) c = hex(o.mouth ?? 0x8c4f3c);
        const beard = o.beard;
        if (beard === "stubble" && y >= 11 && (y >= 12 || x < 5 || x > 10) && hash(x, y, 312) > 0.45 && !(y === 13 && x >= 6 && x < 10)) c = mix(c, hairDark, 0.45);
        if (beard === "mustache" && y === 12 && x >= 4 && x < 12) c = hairAt(x, y, 313);
        if (beard === "full" && (y >= 12 || (y >= 10 && (x < 3 || x > 12))) && !(y === 13 && x >= 6 && x < 10)) c = hairAt(x, y, 314);
      }
      if (side(f) && style !== "mask") {
        // An ear.
        const d = fromFront(f, x, w);
        if (d >= 7 && d < 9 && y >= 8 && y < 11 && y >= fringe) c = shade(skin, 0.92);
      }
      if (f === "front" && o.face) c = o.face(x, y, c) || c;
    }
    if (o.over) c = o.over(f, x, y, c, w, h) || c;
    return c;
  });
}

// Arms: o.sleeve(f, x, y, w, h) for the cloth, o.cuff (texels from the
// top where the sleeve ends, 24 for none), o.hand (colour: skin or a glove,
// the last 3 texels), o.skin.
function paintArms(s, o, names = ["armL", "armR"]) {
  const skin = hex(o.skin);
  const hand = o.hand != null ? hex(o.hand) : skin;
  for (const arm of names) {
    s.part(arm, (f, x, y, w, h) => {
      if (f === "top") return o.sleeve(f, x, y, w, h, arm);
      if (f === "bottom" || y >= h - 3) return grain(f === "bottom" ? shade(hand, 0.85) : hand, x, y, 322, 0.08);
      if (y < (o.cuff ?? h)) return o.sleeve(f, x, y, w, h, arm);
      if (o.forearm) return o.forearm(f, x, y, w, h, arm);
      return grain(skin, x, y, 323, 0.06);
    });
  }
}

// Legs: o.pants(f, x, y, w, h, leg), o.boot (colour), o.bootH (texels),
// o.bootDetail(f, x, y, w, h, c).
function paintLegs(s, o) {
  for (const leg of ["legL", "legR"]) {
    s.part(leg, (f, x, y, w, h) => {
      const bh = o.bootH ?? 6;
      if (f === "bottom" || y >= h - bh) {
        const boot = hex(o.boot ?? 0x2a2420);
        let c = grain(boot, x, y, 330, 0.12);
        if (f !== "bottom" && y >= h - 1) c = shade(boot, 0.6); // the sole
        if (o.bootDetail) c = o.bootDetail(f, x, y, w, h, c, leg) || c;
        return c;
      }
      if (f === "top") return o.pants(f, x, y, w, h, leg);
      return o.pants(f, x, y, w, h, leg);
    });
  }
}

// ---------- The skins ----------

const DEFS = {};

// Soldier: woodland camo, a helmet with a cover and a night-vision mount, a
// coyote-brown plate carrier with magazine pouches, gloves, tan boots.
{
  const CAMO = [0x4b5a32, 0x6b6b3e, 0x2f3524, 0x7a6248].map(hex);
  const vest = hex(0x8a7650);
  const vestDark = shade(vest, 0.72);
  const skin = 0xc48b62;
  DEFS.military = {
    parts: [...BASE(), extra("helmet", "head", HEAD, [9.2, 4.2, 9.2], [-4.6, 4.6, -4.6]), extra("vest", "body", BODY, [9, 8, 5], [-4.5, 3.6, -2.5])],
    paint(s) {
      paintHead(s, { skin, hair: 0x4a3524, style: "buzz", eyes: 0x5b6b44, beard: "stubble" });
      s.part("helmet", (f, x, y, w, h) => {
        let c = camo(x + (f === "front" ? 40 : 0), y, 400, CAMO);
        if (f === "bottom") return shade(CAMO[2], 0.6);
        if (f !== "top" && y >= h - 2) c = shade(c, 0.78); // the rim
        if (f !== "top" && y === 2) c = shade(hex(0x3a3a2a), 1); // the cover's band
        if (f === "front" && x >= 7 && x < 11 && y >= 3 && y < 6) c = grain(hex(0x26282a), x, y, 401, 0.1); // the NVG mount
        if (side(f) && fromFront(f, x, w) >= 8 && fromFront(f, x, w) < 10 && y >= h - 3) c = hex(0x2c2c24); // the chin strap's buckle
        return c;
      });
      s.part("body", (f, x, y, w, h) => {
        if (f === "bottom") return camo(x, y, 410, CAMO);
        let c = camo(x + (f === "back" ? 30 : 0), y, 411, CAMO);
        if (y >= 18 && y < 20) c = grain(hex(0x3a3424), x, y, 412, 0.1); // the belt
        if (f === "front" && y >= 18 && y < 20 && x >= 7 && x < 9) c = hex(0x9a9a8a);
        return c;
      });
      s.part("vest", (f, x, y, w, h) => {
        let c = grain(vest, x, y, 420, 0.1, 1);
        if (f === "top") return (x < 4 || x > w - 5) ? grain(vest, x, y, 421, 0.1) : shade(vest, 0.65); // the neck's opening
        if (f === "bottom") return vestDark;
        // The webbing (rows of straps).
        if ((y === 5 || y === 9) && f !== "top") c = shade(vest, 0.82);
        if (f === "front") {
          // Three magazine pouches with flaps, a name tape, a small radio.
          if (y >= 9 && x >= 1 && x < 17 && (x - 1) % 5 !== 4) c = y < 11 ? shade(vest, 1.12) : grain(vestDark, x, y, 422, 0.12);
          if (y >= 9 && x >= 1 && x < 17 && (x - 1) % 5 === 4) c = shade(vest, 0.6);
          if (y >= 2 && y < 4 && x >= 3 && x < 9) c = hex(0x5a5a42); // the name tape
          if (y >= 2 && y < 4 && x >= 4 && x < 8 && hash(x, y, 423) > 0.5) c = hex(0x1e1e18);
          if (y >= 1 && y < 6 && x >= 12 && x < 15) c = grain(hex(0x24262a), x, y, 424, 0.15); // the radio
          if (y === 0 && x === 13) c = hex(0x24262a);
        }
        if (f === "back" && y >= 2 && y < 5 && x >= 6 && x < 12) c = shade(vest, 0.6); // the drag handle
        return c;
      });
      paintArms(s, { skin, cuff: 21, hand: 0x2a2a26, sleeve: (f, x, y, w, h, arm) => {
        let c = camo(x + (arm === "armL" ? 20 : 0), y, 430, CAMO);
        if (y >= 18 && y < 21) c = shade(c, 1.1); // the rolled cuff
        if (side(f) && y >= 3 && y < 7 && fromFront(f, x, w) >= 2 && fromFront(f, x, w) < 6 && ((arm === "armR") === (f === "left"))) c = hex(0x3b4a7a); // a shoulder patch
        return c;
      } });
      paintLegs(s, { boot: 0x8a7552, bootH: 6, pants: (f, x, y, w, h, leg) => {
        let c = camo(x + (leg === "legL" ? 50 : 0), y + 10, 440, CAMO);
        if (side(f) && y >= 8 && y < 13 && fromFront(f, x, w) >= 1 && fromFront(f, x, w) < 7) c = shade(c, y === 8 ? 1.15 : 0.86); // the cargo pocket
        if (f === "front" && y >= 8 && y < 11) c = shade(c, 0.9); // the knee pad
        return c;
      }, bootDetail: (f, x, y, w, h, c) => (f === "front" && y >= h - 6 && y < h - 2 && x % 2 === (y % 2) ? shade(c, 0.75) : c) });
    },
  };
}

// Cool Guy: slicked dark hair with a quiff, sunglasses, a black leather
// jacket open over a white tee, a thin gold chain, blue jeans, white sneakers.
{
  const skin = 0xd9a47c;
  const leather = hex(0x1e1d20);
  const leatherHi = hex(0x3b3a40);
  const leatherAt = (x, y, seed) => {
    const k = hash(x >> 1, y >> 1, seed);
    return grain(k > 0.86 ? leatherHi : leather, x, y, seed + 1, 0.15);
  };
  const denim = hex(0x3f5f8f);
  DEFS.cool = {
    parts: [...BASE(), extra("shades", "head", HEAD, [8.6, 1.6, 0.7], [-4.3, 3.2, 4.0]), extra("quiff", "head", HEAD, [6, 1.4, 4], [-3, 8, 0.4])],
    paint(s) {
      paintHead(s, { skin, hair: 0x1f1712, style: "slick", eyes: 0x3b2a1a, beard: "stubble", over: (f, x, y, c, w) => {
        // The glasses' arms along the sides to the ears.
        if (side(f) && (y === 7 || y === 8) && fromFront(f, x, w) < 8) return hex(0x111114);
        return c;
      } });
      s.part("quiff", (f, x, y) => grain(mix(hex(0x2a1f18), hex(0x120d0a), hash(x, y >> 1, 450) * 0.8), x, y, 451, 0.15));
      s.part("shades", (f, x, y, w, h) => {
        if (f !== "front") return hex(0x111114);
        // Two dark lenses with a glint, the bridge between.
        if (y === 0 || x === 0 || x === w - 1) return hex(0x111114);
        if (x >= 8 && x < 10) return y === 1 ? hex(0x2b2b30) : hex(0x111114);
        let c = mix(hex(0x1a2430), hex(0x354a5c), y / h);
        if ((x === 3 || x === 12) && y === 1) c = [230, 240, 255];
        return c;
      });
      s.part("body", (f, x, y, w, h) => {
        if (f === "bottom") return leather;
        let c = leatherAt(x, y, 460);
        if (f === "front") {
          // Open in front: the white tee, a gold chain, the zipper's edges, lapels.
          const open = Math.abs(x - 7.5) < 3.5 - (y < 4 ? 0 : 0);
          if (open) c = grain([236, 236, 232], x, y, 461, 0.05);
          if (Math.abs(x - 7.5) === 3.5) c = hex(0x8a8a90);
          if (y < 6 && (Math.abs(x - 7.5) === 4.5 || Math.abs(x - 7.5) === 5.5) && y >= Math.abs(x - 7.5) - 4) c = leatherHi; // the lapels
          if (y < 2 && open) c = grain(hex(skin), x, y, 462, 0.05); // the neck
          if ((y === 3 && x >= 5 && x < 11) || (y === 4 && (x === 5 || x === 10))) c = hex(0xe0b84a); // the chain
          if (y >= 14 && y < 18 && (x === 1 || x === 14)) c = hex(0x8a8a90); // the pockets' zips
        }
        if (y >= h - 2) c = shade(c, 0.8); // the waistband
        if (f === "back" && y >= 4 && y < 10 && x >= 4 && x < 12 && (x + y) % 5 === 0) c = leatherHi; // a stitched panel
        return c;
      });
      paintArms(s, { skin, cuff: 21, sleeve: (f, x, y, w, h) => {
        let c = leatherAt(x, y, 470);
        if (y === 8 || y === 9) c = shade(c, 0.8); // the elbow's crease
        if (y >= 19) c = hex(0x2a292e); // the cuff
        return c;
      } });
      paintLegs(s, { boot: 0xf2f2ee, bootH: 4, pants: (f, x, y, w, h) => {
        let c = grain(mix(denim, shade(denim, 0.8), hash(x, y >> 2, 480) * 0.6), x, y, 481, 0.1);
        if ((f === "front" || f === "back") && (x === 0 || x === w - 1)) c = shade(denim, 1.25); // the seams
        if (y >= h - 6 && y < h - 4) c = shade(denim, 1.2); // the turn-up
        return c;
      }, bootDetail: (f, x, y, w, h, c) => {
        if (y === h - 1) return hex(0xcfcfcf);
        if (f === "front" && y === h - 4 && x % 2 === 0) return hex(0x30303a); // the laces
        if (side(f) && y === h - 3) return hex(0xd02a2a); // a red stripe
        return c;
      } });
    },
  };
}

// Muscle Guy: a broad chest, huge tanned arms with sweatbands, a white
// ribbed tank top, a red headband, grey gym shorts, high socks, trainers.
{
  const skin = 0xc78457;
  const tan = hex(skin);
  const parts = BASE().filter((p) => p.name !== "armL" && p.name !== "armR" && p.name !== "body");
  parts.push({ name: "body", size: [10, 12, 5], pivot: [0, 12, 0], from: [-5, 0, -2.5] });
  parts.push({ name: "armL", size: [6, 12, 6], pivot: [8, 22, 0], from: [-3, -10, -3], parent: "body" });
  parts.push({ name: "armR", size: [6, 12, 6], pivot: [-8, 22, 0], from: [-3, -10, -3], parent: "body" });
  // (The head after the body, as the base's order: a part's parent comes first.)
  const order = ["legL", "legR", "body", "head", "armL", "armR"];
  parts.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  DEFS.muscle = {
    parts,
    paint(s) {
      paintHead(s, { skin, hair: 0x2a1a10, style: "buzz", eyes: 0x4a3a2a, beard: "stubble", mouth: 0x7a4030, over: (f, x, y, c) => {
        // The red headband (round the head, a knot behind).
        if (f !== "top" && f !== "bottom" && (y === 4 || y === 5)) return grain(hex(0xd8262a), x, y, 500, 0.08);
        return c;
      } });
      s.part("body", (f, x, y, w, h) => {
        if (f === "bottom") return hex(0x6a6a6e);
        const top = grain(mix([240, 240, 236], [214, 214, 210], (x % 2) * 0.5), x, y, 510, 0.04); // ribbed
        let c = top;
        if (f === "front" || f === "back") {
          // The tank top's deep neck and arm holes: bare shoulders and chest.
          const edge = Math.abs(x - 9.5);
          if (y < 6 && edge < 6 - y * 0.5 && f === "front") c = grain(tan, x, y, 511, 0.06);
          if (y < 7 && edge > 6.5) c = grain(tan, x, y, 512, 0.06);
          if (f === "front" && y >= 6 && y < 11 && c === top) {
            // The pecs: a shadow under them, a line between.
            if (y === 10 && edge < 6) c = shade(top, 0.85);
            if (x === 9 || x === 10) c = shade(top, 0.9);
          }
          if (f === "front" && y >= 13 && y < 19 && c === top && (x === 7 || x === 12 || y === 15)) c = shade(top, 0.92); // the abs under the shirt
        } else if (y < 8) c = grain(tan, x, y, 513, 0.06); // bare under the arms
        if (y >= h - 2) c = hex(0x2a2a30); // the shorts' waistband
        return c;
      });
      paintArms(s, { skin, cuff: 0, sleeve: () => tan, forearm: (f, x, y, w, h) => {
        let c = grain(tan, x, y, 520, 0.06);
        // Shoulders and biceps: highlights and shadows; a vein; the sweatband.
        if (y < 3) c = shade(c, 1.12);
        if (y >= 5 && y < 9 && (f === "front" || side(f))) c = shade(c, y < 7 ? 1.1 : 0.9);
        if (y === 9) c = shade(c, 0.82);
        if (f === "front" && (y === 11 || y === 12) && x === Math.floor(w / 2) + (y & 1)) c = shade(c, 0.86);
        if (y >= 16 && y < 19) c = grain(hex(0xd8262a), x, y, 521, 0.08);
        return c;
      } });
      paintLegs(s, { boot: 0x2a3a5a, bootH: 3, pants: (f, x, y, w, h) => {
        if (y < 10) {
          let c = grain(hex(0x7a7a80), x, y, 530, 0.1);
          if (y === 9) c = hex(0x5a5a60);
          return c;
        }
        if (y >= h - 7) return y === h - 7 || y === h - 5 ? hex(0xd8262a) : grain([240, 240, 236], x, y, 531, 0.04); // the socks
        let c = grain(tan, x, y, 532, 0.06);
        if (y === 12 || y === 13) c = shade(c, 1.08); // the knee
        return c;
      }, bootDetail: (f, x, y, w, h, c) => (y === h - 1 ? hex(0xeeeeee) : f === "front" && y === h - 3 && x % 2 ? hex(0xeeeeee) : c) });
    },
  };
}

// Astronaut: a white suit with seams, a mission patch and a flag, a bubble
// helmet with a gold visor, a chest control box, a life-support pack.
{
  const white = hex(0xeceeef);
  const seam = hex(0xb9bec4);
  const suit = (x, y, seed) => grain(white, x, y, seed, 0.05);
  DEFS.astronaut = {
    parts: [...BASE(), extra("bubble", "head", HEAD, [10, 10, 10], [-5, -1, -5]), extra("pack", "body", BODY, [8, 10, 3], [-4, 1, -5]), extra("chestbox", "body", BODY, [5, 3, 1.2], [-2.5, 5, 2])],
    paint(s) {
      paintHead(s, { skin: 0xe0b08a, hair: 0x5a3a20, style: "short" }); // (inside the helmet)
      s.part("bubble", (f, x, y, w, h) => {
        let c = suit(x, y, 600);
        if (f === "front") {
          // The visor: gold, a sky reflection at the top, a glint.
          if (x >= 2 && x < w - 2 && y >= 3 && y < h - 4) {
            const t = (y - 3) / (h - 7);
            c = mix(hex(0xffe08a), hex(0x9a6a1a), t);
            if (t < 0.25) c = mix(hex(0xbfe0ff), c, t * 4);
            if (x - 3 === Math.floor((y - 3) * 0.6) && x < 8) c = [255, 252, 230];
          }
          if ((x === 1 || x === w - 2) && y >= 2 && y < h - 3) c = seam;
          if (y === h - 3 && x >= 2 && x < w - 2) c = seam;
        }
        if (side(f) && y >= 6 && y < 12 && fromFront(f, x, w) >= 6 && fromFront(f, x, w) < 12) c = shade(seam, 0.95); // a light housing
        if (side(f) && y >= 8 && y < 10 && fromFront(f, x, w) >= 8 && fromFront(f, x, w) < 10) c = hex(0x8ad0ff);
        if (f === "bottom") c = hex(0x9aa0a8); // the neck ring
        return c;
      });
      s.part("body", (f, x, y, w, h) => {
        let c = suit(x, y, 610);
        if (f === "front") {
          if (x === 7 || x === 8) c = seam; // the zip
          if (y >= 3 && y < 7 && x >= 1 && x < 5) c = (x + y) % 2 ? hex(0x2a4aa0) : hex(0xd83a3a); // a flag
          if (y >= 3 && y < 7 && x >= 11 && x < 15) c = Math.hypot(x - 12.5, y - 4.5) < 2 ? hex(0x1a3a8a) : c; // the mission patch
          if (y >= 3 && y < 7 && x >= 11 && x < 15 && Math.hypot(x - 12.5, y - 4.5) < 0.8) c = [250, 250, 250];
        }
        if (y >= 18 && y < 20) c = hex(0x8a9098); // the waist ring
        if (side(f) && y >= 10 && y < 14) c = hex(0x3a6ab0); // a hose fitting
        return c;
      });
      s.part("pack", (f, x, y, w, h) => {
        let c = grain(hex(0xdfe2e5), x, y, 620, 0.05);
        if (f === "back" && ((y >= 3 && y < 5) || (y >= 12 && y < 14))) c = seam;
        if (f === "back" && y >= 6 && y < 11 && x >= 3 && x < 13 && (x - 3) % 3 === 2) c = hex(0x8a9098); // vents
        if (f === "top" && x >= 3 && x < 6) c = hex(0x8a9098);
        return c;
      });
      s.part("chestbox", (f, x, y, w, h) => {
        let c = grain(hex(0xb8bcc2), x, y, 630, 0.06);
        if (f === "front" && y >= 1 && y < 5) {
          if (x === 2) c = hex(0x30d050);
          if (x === 4) c = hex(0xff3a2a);
          if (x >= 6 && x < 9) c = hex(0x1a1e24);
        }
        return c;
      });
      paintArms(s, { skin: 0xeceeef, cuff: 24, hand: 0xd6dade, sleeve: (f, x, y) => {
        let c = suit(x, y, 640);
        if (y === 8 || y === 15) c = seam; // the arm's rings
        if (y >= 19) c = hex(0x8a9098); // the wrist ring
        return c;
      } });
      paintLegs(s, { boot: 0xdadde0, bootH: 6, pants: (f, x, y) => {
        let c = suit(x, y, 650);
        if (y === 9 || y === 10) c = seam; // the knee
        return c;
      }, bootDetail: (f, x, y, w, h, c) => (y === h - 6 ? hex(0x8a9098) : y >= h - 2 ? hex(0x6a7078) : c) });
    },
  };
}

// Scientist: wild white hair, goggles on the forehead, a long white lab
// coat (lapels, a pocket with pens, the tails), a purple tie, slacks.
{
  const skin = 0xe8bc9a;
  const coat = hex(0xf4f6f6);
  const coatShade = hex(0xcfd6d8);
  const coatAt = (x, y, seed) => grain(coat, x, y, seed, 0.04);
  DEFS.scientist = {
    parts: [...BASE(), extra("goggles", "head", HEAD, [8.6, 1.8, 0.8], [-4.3, 5.4, 3.9]), extra("puff", "head", HEAD, [9.4, 6, 5], [-4.7, 2.5, -4.7]), extra("coattail", "body", BODY, [8.8, 5, 4.8], [-4.4, -5, -2.4])],
    paint(s) {
      paintHead(s, { skin, hair: 0xe8e8e4, brows: 0xc8c8c4, style: "wild", eyes: 0x5a7a5a, beard: "mustache", mouth: 0x9a5a4a, over: (f, x, y, c, w) => {
        if (side(f) && (y === 4 || y === 5) && fromFront(f, x, w) < 9) return hex(0x5a4030); // the goggle strap
        return c;
      } });
      const white = (x, y, seed) => grain(mix(hex(0xf0f0ec), hex(0xc8c8c4), hash(x, y >> 1, seed) * 0.8), x, y, seed + 1, 0.12);
      s.part("puff", (f, x, y) => white(x, y, 700));
      s.part("goggles", (f, x, y, w, h) => {
        if (f !== "front") return hex(0x5a4030);
        if (y === 0 || y === h - 1) return hex(0x7a6040);
        if ((x >= 2 && x < 7) || (x >= 10 && x < 15)) return (x === 3 || x === 11) && y === 1 ? [220, 255, 230] : mix(hex(0x3a9a7a), hex(0x1a5a4a), y / h);
        return hex(0xb08a40); // brass
      });
      const lapel = (x, y) => y < 12 && Math.abs(x - 7.5) <= 1.5 + y * 0.35 && Math.abs(x - 7.5) > 0.5 + y * 0.35 - 1.5;
      s.part("body", (f, x, y, w, h) => {
        let c = coatAt(x, y, 710);
        if (f === "front") {
          const open = Math.abs(x - 7.5) < 3 - y * 0.2;
          if (open && y < 13) c = grain(hex(0xa8c8e8), x, y, 711, 0.06); // the blue shirt
          if (open && y < 13 && (x === 7 || x === 8) && y >= 2) c = hex(0x6a2a8a); // the tie
          if (y < 2 && Math.abs(x - 7.5) < 2) c = grain(hex(skin), x, y, 712, 0.05);
          if (lapel(x, y)) c = coatShade;
          if (y >= 14 && (x === 7 || x === 8)) c = coatShade; // the coat's edge
          // The breast pocket with pens.
          if (y >= 6 && y < 10 && x >= 11 && x < 15) c = y === 6 ? coatShade : c;
          if (y >= 4 && y < 7 && (x === 12 || x === 13)) c = x === 12 ? hex(0x2a4ad8) : hex(0xd83030);
          if (y === 16 && x >= 1 && x < 5) c = coatShade; // a side pocket
          if (y >= 1 && y < 3 && x === 3) c = hex(0x3a3a3a); // the name badge's clip
          if (y >= 3 && y < 5 && x >= 2 && x < 5) c = [250, 250, 250];
        }
        if (f === "back" && y === 14) c = coatShade; // the belt at the back
        return c;
      });
      s.part("coattail", (f, x, y, w, h) => {
        if (f === "top" || f === "bottom") return coatShade;
        let c = coatAt(x, y, 720);
        if (f === "front" && (x === 8 || x === 9)) c = coatShade; // the split
        if (f === "back" && (x === 8 || x === 9) && y > 3) c = coatShade; // the vent
        if (y >= h - 1) c = coatShade; // the hem
        return c;
      });
      paintArms(s, { skin, cuff: 21, sleeve: (f, x, y) => {
        let c = coatAt(x, y, 730);
        if (y === 19 || y === 20) c = coatShade;
        return c;
      } });
      paintLegs(s, { boot: 0x4a2e1e, bootH: 3, pants: (f, x, y, w, h) => {
        let c = grain(hex(0x3c3a44), x, y, 740, 0.08);
        if (f === "front" && x === Math.floor(w / 2)) c = shade(c, 1.2); // the crease
        return c;
      } });
    },
  };
}

// Ninja: black wraps, a mask with an eye slit, a red headband with its
// tails, a sash, tabi, and a katana on the back (the hilt over the shoulder).
{
  const black = hex(0x1c1c22);
  const navy = hex(0x262a38);
  const wrap = (x, y, seed) => grain(mix(black, navy, hash(x >> 1, y >> 1, seed) * 0.6), x, y, seed + 1, 0.12);
  const red = hex(0xc8202a);
  DEFS.ninja = {
    parts: [...BASE(), extra("tails", "head", HEAD, [3, 5, 0.6], [-1.5, 0.6, -4.6]), extra("sheath", "body", BODY, [1.4, 12, 1], [3.6, -1, -3.1]), extra("guard", "body", BODY, [2.4, 0.6, 2], [3.3, 10.8, -3.6]), extra("hilt", "body", BODY, [1, 4.6, 1], [3.8, 11.4, -3.1])],
    paint(s) {
      paintHead(s, { skin: 0xd8a882, style: "mask", over: (f, x, y, c, w) => {
        if (f === "top" || f === "bottom") return wrap(x, y, 800);
        // The headband round the head; under it the mask, the slit for the eyes.
        if (y === 4 || y === 5) return grain(red, x, y, 801, 0.08);
        if (f === "front" && y >= 7 && y < 11) {
          if (y === 7 || y === 10) return shade(hex(0xd8a882), 0.8);
          for (const ex of [3, 9]) {
            if (x >= ex && x < ex + 4) {
              const k = x - ex;
              return k === 0 || k === 3 ? [236, 232, 226] : y === 8 ? [20, 20, 24] : hex(0x5a3a2a);
            }
          }
          return grain(hex(0xd8a882), x, y, 802, 0.05);
        }
        return wrap(x, y, 803);
      } });
      s.part("tails", (f, x, y, w, h) => grain(y < 2 && x < 2 ? shade(red, 0.8) : red, x, y, 810, 0.1));
      s.part("body", (f, x, y, w, h) => {
        let c = wrap(x, y, 820);
        // The jacket's crossed front, the red sash, a mesh at the neck.
        if (f === "front" && y < 14 && Math.abs(x - (2 + y * 0.6)) < 0.8) c = shade(navy, 1.3);
        if (y >= 15 && y < 18) c = grain(red, x, y, 821, 0.08);
        if (f === "front" && y >= 15 && y < 20 && x >= 10 && x < 12) c = shade(red, 0.75); // the knot
        if (f === "back" && Math.abs(x - (13 - y * 0.6)) < 0.8 && y < 14) c = shade(navy, 1.2); // the sword's strap
        return c;
      });
      s.part("sheath", (f, x, y, w, h) => grain(y < 2 ? hex(0xb89a3a) : hex(0x14141a), x, y, 830, 0.1));
      s.part("guard", (f, x, y) => grain(hex(0xb89a3a), x, y, 831, 0.15));
      s.part("hilt", (f, x, y, w, h) => {
        if (f === "top") return hex(0xb89a3a);
        return (y >> 1) % 2 ? hex(0x2a2a8a) : hex(0xe0d8c8); // the wrapped grip
      });
      paintArms(s, { skin: 0xd8a882, cuff: 24, hand: 0x1c1c22, sleeve: (f, x, y) => {
        let c = wrap(x, y, 840);
        if (y >= 12 && (y - 12) % 3 === 0) c = shade(navy, 1.35); // the wraps on the forearm
        return c;
      } });
      paintLegs(s, { boot: 0x22222a, bootH: 5, pants: (f, x, y) => {
        let c = wrap(x, y, 850);
        if (y >= 12 && (y - 12) % 3 === 0) c = shade(navy, 1.35);
        return c;
      }, bootDetail: (f, x, y, w, h, c) => (f === "front" && x === Math.floor(w / 2) && y >= h - 3 ? hex(0x0a0a0e) : c) }); // the split toe
    },
  };
}

// Pilot: a sage-green flight suit with zips and a squadron patch, a white
// flight helmet with a tinted visor raised, a harness, a G-suit, gloves.
{
  const sage = hex(0x7d8564);
  const sageDark = shade(sage, 0.75);
  const suit = (x, y, seed) => cloth(x, y, seed, sage, sageDark);
  DEFS.pilot = {
    parts: [...BASE(), extra("phelmet", "head", HEAD, [9.4, 5, 9.4], [-4.7, 4.4, -4.7])],
    paint(s) {
      paintHead(s, { skin: 0xd8a07a, hair: 0x6a4a2a, style: "short", eyes: 0x4a6a9a });
      s.part("phelmet", (f, x, y, w, h) => {
        let c = grain(hex(0xe8eaec), x, y, 900, 0.05);
        if (f === "front") {
          // The visor, raised: a dark tinted band in its housing, a stripe up the middle.
          if (y >= 2 && y < 6 && x >= 1 && x < w - 1) c = y === 2 ? hex(0x9aa0a8) : mix(hex(0x3a3020), hex(0x8a6a2a), (y - 3) / 3);
          if (y >= 7) c = hex(0x3a3c40); // the rim's padding
        } else if (f === "top" && (x === 8 || x === 9)) c = hex(0x2a4a9a);
        else if (f === "back" && (x === 8 || x === 9) && y < 7) c = hex(0x2a4a9a);
        if (side(f) && y >= 4 && y < 8 && fromFront(f, x, w) >= 7 && fromFront(f, x, w) < 11) c = hex(0x6a6e74); // the ear cups
        if (f === "bottom") c = hex(0x3a3c40);
        return c;
      });
      s.part("body", (f, x, y, w, h) => {
        let c = suit(x, y, 910);
        if (f === "front") {
          if (x === 8 && y >= 2) c = hex(0x9a9a8a); // the zip
          if (y >= 3 && y < 7 && x >= 2 && x < 6) c = Math.hypot(x - 3.5, y - 4.5) < 2 ? (Math.hypot(x - 3.5, y - 4.5) < 1 ? hex(0xf0c030) : hex(0xa82a2a)) : c; // the squadron patch
          if (y >= 3 && y < 5 && x >= 10 && x < 15) c = hex(0x3a3a2a); // the name tag
          if (y === 3 && x >= 11 && x < 14) c = hex(0xc8c8b0);
          if (y < 2 && Math.abs(x - 8) < 2) c = grain(hex(0xd8a07a), x, y, 911, 0.05);
        }
        // The harness: straps over the shoulders and round the waist.
        if ((f === "front" || f === "back") && (x === 4 || x === 11) && y < 18) c = hex(0x2a2c30);
        if (y >= 15 && y < 17) c = hex(0x2a2c30);
        if (f === "front" && y >= 15 && y < 17 && x >= 7 && x < 9) c = hex(0xa8acb0); // the buckle
        return c;
      });
      paintArms(s, { skin: 0xd8a07a, cuff: 24, hand: 0x3a2a20, sleeve: (f, x, y, w, h, arm) => {
        let c = suit(x, y, 920);
        if (side(f) && y >= 2 && y < 6 && fromFront(f, x, w) >= 2 && fromFront(f, x, w) < 6 && ((arm === "armL") === (f === "right"))) c = hex(0x2a4a9a); // a sleeve patch
        if (f === "front" && y >= 9 && y < 13 && x >= 2 && x < 6) c = shade(sage, 0.85); // the pen pocket
        return c;
      } });
      paintLegs(s, { boot: 0x1e1e20, bootH: 6, pants: (f, x, y, w, h) => {
        // The G-suit: chaps over the legs, laced, with a hose.
        let c = y < 2 ? suit(x, y, 930) : grain(hex(0x6a6a4a), x, y, 931, 0.1);
        if (side(f) && y >= 2 && y % 3 === 0 && fromFront(f, x, w) >= 2 && fromFront(f, x, w) < 6) c = hex(0x4a4a34);
        if (f === "front" && y >= 4 && y < 9 && x >= 2 && x < 6) c = shade(hex(0x6a6a4a), 0.8); // the thigh pocket
        return c;
      } });
    },
  };
}

// Cowboy: a wide felt hat with a band, a mustache, a red bandana, a plaid
// shirt under a leather vest with a star, a big buckle, jeans with chaps,
// tan boots with spurs.
{
  const skin = 0xc8875a;
  const felt = hex(0x7a5232);
  const plaid = (x, y) => {
    const a = (x >> 1) % 3 === 0;
    const b = (y >> 1) % 3 === 0;
    return a && b ? hex(0x5a1010) : a || b ? hex(0xa82020) : hex(0xd84a3a);
  };
  const vest = hex(0x5a3a22);
  DEFS.cowboy = {
    parts: [...BASE(), extra("brim", "head", HEAD, [14, 0.8, 14], [-7, 6.6, -7]), extra("crown", "head", HEAD, [8.6, 3.6, 8.6], [-4.3, 7.4, -4.3])],
    paint(s) {
      paintHead(s, { skin, hair: 0x4a2e18, style: "short", eyes: 0x3a5a7a, beard: "mustache", mouth: 0x7a4030 });
      s.part("brim", (f, x, y, w, h) => {
        let c = grain(felt, x, y, 1000, 0.08);
        if (f === "top" && (x < 3 || x >= w - 3 || y < 3 || y >= h - 3)) c = shade(felt, 1.12); // the rolled edge
        if (f === "bottom") c = shade(felt, 0.7);
        return c;
      });
      s.part("crown", (f, x, y, w, h) => {
        let c = grain(felt, x, y, 1001, 0.08);
        if (f === "top" && Math.abs(x - w / 2 + 0.5) < 1) c = shade(felt, 0.7); // the crease
        if (f !== "top" && f !== "bottom" && y >= h - 2) c = hex(0x2a1a10); // the band
        if (f === "front" && y >= h - 2 && Math.abs(x - 8) < 1) c = hex(0xc8c0a0); // a concho
        return c;
      });
      s.part("body", (f, x, y, w, h) => {
        let c = plaid(x, y);
        if (f === "front") {
          // The vest open over the shirt, a sheriff's star on it.
          if (Math.abs(x - 7.5) > 3 && y < 18) c = grain(vest, x, y, 1010, 0.12);
          if (Math.abs(x - 7.5) === 3.5 && y < 18) c = shade(vest, 0.7);
          if ((x === 12 && y >= 5 && y < 8) || (y === 6 && x >= 11 && x < 14)) c = hex(0xe8c040);
          // The bandana knotted at the neck.
          if (y < 4 && Math.abs(x - 7.5) < 4 - y) c = (x + y) % 3 ? hex(0xc82a2a) : [240, 220, 220];
        } else if (f === "back" && y < 18) c = grain(vest, x, y, 1011, 0.12);
        if (y >= 18 && y < 21) c = grain(hex(0x4a2e18), x, y, 1012, 0.1); // the belt
        if (f === "front" && y >= 18 && y < 21 && x >= 6 && x < 10) c = (x === 6 || x === 9 || y === 18 || y === 20) ? hex(0xb8b8b0) : hex(0xe8d070); // the buckle
        return c;
      });
      paintArms(s, { skin, cuff: 21, hand: 0xa87a4a, sleeve: (f, x, y) => plaid(x + 3, y) });
      paintLegs(s, { boot: 0xa8743a, bootH: 7, pants: (f, x, y, w, h) => {
        let c = grain(mix(hex(0x3a5a8a), hex(0x2e4a72), hash(x, y >> 2, 1020) * 0.6), x, y, 1021, 0.1);
        // The chaps: leather over the outside and the front of the legs, fringed.
        if (f === "front" || side(f)) {
          c = grain(hex(0x6a4428), x, y, 1022, 0.12);
          if (side(f) && y % 2 === 0 && fromFront(f, x, w) === w - 1) c = hex(0x8a6040);
        }
        return c;
      }, bootDetail: (f, x, y, w, h, c) => {
        if (y === h - 7) return shade(hex(0xa8743a), 1.2);
        if (f === "front" && y >= h - 6 && y < h - 2 && (x === 3 || x === 4) && (y & 1)) return hex(0x6a4020); // stitching
        if (f === "back" && y === h - 2 && (x === 3 || x === 4)) return hex(0xd0d0d8); // the spur
        return c;
      } });
    },
  };
}

// Robot: riveted steel plates, a visor with glowing cyan eyes, chest lights,
// an antenna with a red bulb, bolts at the sides of the head.
{
  const steel = hex(0x9aa2aa);
  const dark = hex(0x4a5058);
  const plate = (x, y, w, h, seed) => {
    let c = grain(steel, x, y, seed, 0.06, 2);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) c = shade(steel, 0.75);
    if ((x === 1 || x === w - 2) && (y === 1 || y === h - 2)) c = hex(0xd0d6dc); // rivets
    return c;
  };
  DEFS.robot = {
    parts: [...BASE(), extra("antenna", "head", HEAD, [1, 3, 1], [-0.5, 8, -0.5]), extra("bulb", "head", HEAD, [2, 2, 2], [-1, 11, -1]), extra("bolts", "head", HEAD, [9.6, 2, 2], [-4.8, 2.5, -1])],
    paint(s) {
      s.part("head", (f, x, y, w, h) => {
        let c = plate(x, y, w, h, 1100);
        if (f === "front") {
          if (y >= 5 && y < 11 && x >= 1 && x < 15) c = hex(0x14181c); // the visor
          if (y >= 7 && y < 9 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = [120, 250, 255]; // the eyes
          if (y === 9 && ((x >= 3 && x < 6) || (x >= 10 && x < 13))) c = [40, 160, 190];
          if (y >= 12 && y < 14 && x >= 4 && x < 12) c = x % 2 ? dark : hex(0x22262a); // the grille
        }
        return c;
      });
      s.part("antenna", () => dark);
      s.part("bulb", (f, x, y) => (x === 1 && y === 1 ? [255, 200, 200] : [240, 40, 40]));
      s.part("bolts", (f, x, y) => (side(f) ? (x >= 1 && x < 3 && y >= 1 && y < 3 ? hex(0xd0d6dc) : dark) : dark));
      s.part("body", (f, x, y, w, h) => {
        let c = plate(x, y % 12, w, 12, 1110);
        if (f === "front") {
          // A panel of lights and a dial.
          if (y >= 4 && y < 10 && x >= 3 && x < 13) c = hex(0x2a2e34);
          if (y === 5 && x >= 4 && x < 12 && x % 2 === 0) c = [[255, 60, 60], [255, 210, 60], [60, 255, 110], [80, 180, 255]][(x - 4) / 2];
          if (y >= 7 && y < 9 && x >= 4 && x < 12) c = x < 9 ? [60, 255, 110] : hex(0x1a1e22); // a level bar
          if (y >= 14 && y < 20 && Math.hypot(x - 7.5, y - 16.5) < 3) c = Math.hypot(x - 7.5, y - 16.5) < 1.2 ? [120, 250, 255] : dark;
        }
        if (f === "back" && y >= 4 && y < 16 && x >= 4 && x < 12 && y % 3 === 0) c = dark; // the vents
        return c;
      });
      const limb = (f, x, y, w, h) => {
        if (y % 8 === 7 || y % 8 === 0) return dark; // the joints
        return plate(x, y % 8, w, 8, 1120);
      };
      for (const arm of ["armL", "armR"]) s.part(arm, (f, x, y, w, h) => (y >= h - 4 ? (x % 3 === 1 ? hex(0x3a3e44) : dark) : limb(f, x, y, w, h)));
      for (const leg of ["legL", "legR"]) s.part(leg, (f, x, y, w, h) => (y >= h - 4 ? grain(dark, x, y, 1130, 0.1) : limb(f, x, y, w, h)));
    },
  };
}

// Alien: green skin, huge black almond eyes, a small mouth, antennae with
// glowing tips, a silver suit with a glowing green belt.
{
  const green = hex(0x7ac85a);
  const greenShade = shade(green, 0.82);
  const silver = hex(0xc0c6cc);
  const suit = (x, y, seed) => grain(mix(silver, hex(0xe0e4e8), hash(x >> 1, y, seed) * 0.5), x, y, seed + 1, 0.05);
  DEFS.alien = {
    parts: [...BASE(), extra("antL", "head", HEAD, [1, 4, 1], [1.5, 8, -0.5]), extra("antR", "head", HEAD, [1, 4, 1], [-2.5, 8, -0.5]), extra("tipL", "head", HEAD, [1.8, 1.8, 1.8], [1.1, 11.6, -0.9]), extra("tipR", "head", HEAD, [1.8, 1.8, 1.8], [-2.9, 11.6, -0.9])],
    paint(s) {
      s.part("head", (f, x, y, w, h) => {
        let c = grain(green, x, y, 1200, 0.07);
        if (f === "bottom") return greenShade;
        if (f === "front") {
          // Two big almond eyes slanting up at the outside, a glint in each.
          for (const [cx, dir] of [[4, -1], [11, 1]]) {
            const dx = x - cx;
            const dy = y - 8.5 + dx * dir * 0.35;
            if ((dx * dx) / 9 + (dy * dy) / 4 <= 1) c = Math.abs(dx + dir) < 0.6 && Math.abs(y - 7.5) < 0.6 ? [200, 230, 255] : [12, 12, 18];
          }
          if (y === 13 && x >= 7 && x < 9) c = shade(green, 0.55);
          if (y === 11 && (x === 7 || x === 8)) c = greenShade;
        }
        if (f === "top" && hash(x >> 2, y >> 2, 1201) > 0.7) c = shade(green, 1.08);
        return c;
      });
      for (const n of ["antL", "antR"]) s.part(n, (f, x, y) => grain(greenShade, x, y, 1210, 0.1));
      for (const n of ["tipL", "tipR"]) s.part(n, (f, x, y) => (x === 1 && y === 1 ? [240, 255, 200] : [170, 255, 90]));
      s.part("body", (f, x, y, w, h) => {
        let c = suit(x, y, 1220);
        if (f === "front" && Math.abs(x - 7.5) < 3 - y * 0.6 && y < 4) c = grain(green, x, y, 1221, 0.07); // the neck
        if (f === "front" && y >= 5 && y < 10 && Math.abs(x - 7.5) + Math.abs(y - 7) < 2.5) c = hex(0x2a3a8a); // the emblem
        if (f === "front" && y >= 6 && y < 8 && Math.abs(x - 7.5) < 0.6) c = [140, 255, 90];
        if (y >= 18 && y < 20) c = [110, 230, 80]; // the glowing belt
        return c;
      });
      paintArms(s, { skin: 0x7ac85a, cuff: 21, sleeve: (f, x, y) => {
        let c = suit(x, y, 1230);
        if (y === 19 || y === 20) c = [110, 230, 80];
        return c;
      } });
      paintLegs(s, { boot: 0x5a6068, bootH: 5, pants: (f, x, y) => suit(x, y, 1240) });
    },
  };
}

// ---------- Registration ----------

// The model kind of a skin ("player" for the default).
export function skinKind(id) {
  id = validSkin(id);
  return id === "default" ? "player" : `player_${id}`;
}

for (const id of SKIN_IDS) {
  const def = DEFS[id];
  if (!def || MODELS[skinKind(id)]) continue;
  MODELS[skinKind(id)] = { parts: def.parts, paint: def.paint, animate: (p, st) => MODELS.player.animate(p, st) };
}

export { SKIN_IDS };
