// (Round 23) The roads' blocks (generator 5's road network, js/roads.js):
// asphalt, asphalt with the yellow centre line painted on it, a bottom slab
// of each (the road climbs in half-block steps), and the tunnels' ceiling
// lamps. Ids: blocks 3840-3871 (this module's range, js/content/index.js).
// What a content module may export, and its rules: ./index.js.
import { RENDER } from "./base.js";

export const ASPHALT = 3840;
export const ASPHALT_SLAB = 3841;
export const ROAD_LINE = 3842;
export const ROAD_LINE_SLAB = 3843;
export const TUNNEL_LAMP = 3844;
// (roads.js blocks: next free 3845)

const PICK = { tool: "pickaxe", minTier: 1, sound: "stone" };
const HALF = [0, 0, 0, 1, 0.5, 1];

export const blocks = {
  [ASPHALT]: { name: "Asphalt", faces: "asphalt", hardness: 1.5, ...PICK },
  [ROAD_LINE]: { name: "Asphalt (Road Line)", faces: { top: "asphalt_line", bottom: "asphalt", side: "asphalt" }, hardness: 1.5, ...PICK },
  // (bottom slabs: the mesher's "slab" shape draws a bottom half for an id it has no variant of)
  [ASPHALT_SLAB]: { name: "Asphalt Slab", faces: "asphalt", shape: "slab", opaque: false, box: HALF, collision: [HALF], itemBoxes: [HALF], hardness: 1.5, ...PICK },
  [ROAD_LINE_SLAB]: { name: "Asphalt Slab (Road Line)", faces: { top: "asphalt_line", bottom: "asphalt", side: "asphalt" }, shape: "slab", opaque: false, box: HALF, collision: [HALF], itemBoxes: [HALF], hardness: 1.5, ...PICK },
  [TUNNEL_LAMP]: { name: "Tunnel Lamp", faces: "tunnel_lamp", hardness: 0.5, sound: "glass", emission: 15, emissive: true, render: RENDER.OPAQUE },
};

// Asphalt: dark grey with light and dark grit.
function asphalt(t, kit) {
  const ramp = [0x26282a, 0x2e3032, 0x36383a, 0x3e4042, 0x47494b].map((h) => kit.hex(h));
  t.forEach((x, y) => {
    let f = 0.5 + (t.fbm(x, y, 6, 3) - 0.5) * 0.5 + (t.rand() - 0.5) * 0.45;
    if (t.rand() < 0.04) f += 0.45;
    t.set(x, y, kit.ramp(ramp, Math.max(0, Math.min(1, f))));
  });
}

export const tiles = {
  asphalt,
  // The centre line: yellow paint across the middle of the block, a little worn.
  asphalt_line: (t, kit) => {
    asphalt(t, kit);
    const paint = kit.hex(0xe2b419);
    t.forEach((x, y) => {
      if (x < 10 || x > 21) return;
      if (t.rand() < 0.08) return;
      t.set(x, y, kit.scaleRgb(paint, 0.85 + t.rand() * 0.2));
    });
  },
  tunnel_lamp: (t, kit) => {
    const glow = kit.hex(0xfff2c8);
    const rim = kit.hex(0x6c6e70);
    t.forEach((x, y) => {
      const edge = x < 3 || y < 3 || x > 28 || y > 28;
      t.set(x, y, edge ? kit.scaleRgb(rim, 0.9 + t.rand() * 0.15) : kit.scaleRgb(glow, 0.94 + t.rand() * 0.06));
    });
  },
};

export const tileRelief = {
  asphalt: [0.8, 0.9, 1],
  asphalt_line: [0.8, 0.9, 1],
  tunnel_lamp: [0.3, 0.5, 1],
};
