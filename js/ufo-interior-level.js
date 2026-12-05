// (Round 23) The inside of a swallowing UFO: a pocket dimension much, much
// bigger than the ship it is in. Its layout (shared by the chunk generator
// here and the scenery, crew and story of js/ufo-interior.js), the
// dimension's rules (js/dim-registry.js adds them) and its terrain
// generator. Pure data and numbers (no three.js, no DOM): the chunk workers
// import it through js/dim-registry.js, so a chunk is the same everywhere.
//
// The ship, from aft to bow along +x (the floor at y FY, the walls and roofs
// solid blocks, windows of glass, the decoration drawn over them by
// js/ufo-interior-scene.js):
//   LAB       a domed round room (r 13) round the operating tables, the
//             specimen jars along its wall; a sealed door east;
//   CORRIDOR  an arched passage with windows (the stars, the Earth below);
//   ARMORY    a hall with the weapon locker on its north wall;
//   HALL      the gravity hall, 100 x 74 blocks and 60 high: floating
//             platforms over a deep pit (the engine deck), a gravity lift up
//             to the high bridge past the engine core and back down; the
//             whole hall's gravity field lets a fall down gently;
//   BRIDGE    a half dome with a panoramic window, the captain's dais, the
//             controls.
import { BLOCK } from "./content/base.js";
import {
  LIGHT_GRAY_CONCRETE, GRAY_CONCRETE, BLACK_CONCRETE, WHITE_CONCRETE, CYAN_CONCRETE, LIGHT_BLUE_CONCRETE, PURPLE_CONCRETE,
  CYAN_TERRACOTTA, SMOOTH_QUARTZ, QUARTZ_BLOCK, QUARTZ_SLAB, PURPUR_PILLAR, IRON_BLOCK, GLOWSTONE,
} from "./content/ids.js";
import { CHUNK_SIZE } from "./constants.js";

export const UFO_DIM = "ufo_interior";
export const UFO_DIM_CODE = 23; // (messages and player states carry it: js/dimensions.js)
export const FY = 40; // where a player stands on the decks
export const DECK = 14; // the gravity hall's engine deck

// The dimension's rules (js/dim-registry.js DIMS): no day, no weather, no
// creatures of its own (the crew is the story's), starry black outside.
export const UFO_DIM_INFO = {
  id: UFO_DIM,
  code: UFO_DIM_CODE,
  prefix: "u",
  name: "the inside of a UFO",
  label: "UFO (inside)",
  scale: 1,
  ceiling: false,
  voidBelow: true,
  dayCycle: false,
  weather: false,
  waterEvaporates: false,
  bedsExplode: true,
  lod: false,
  heightfield: false,
  minView: 9,
  maxView: 14,
  lightFloor: 0.42,
  lavaStep: 1.5,
  sky: { zenith: [0.002, 0.002, 0.006], horizon: [0.006, 0.006, 0.014], ambSky: [0.32, 0.34, 0.42], ambGround: [0.16, 0.15, 0.2], stars: true, fog: "clear", exposure: 1.0 },
  spawnMobs: null,
  pocket: true, // (Round 23: nothing of it is kept: js/ufo-interior.js)
};

// ---------- The layout ----------
// Rooms (block coordinates; x along the ship, z across it).
export const LAB = { x: 0, z: 0, r: 13, wall: 15 };
export const CORRIDOR = { x0: 15, x1: 44, half: 4 };
export const ARMORY = { x0: 46, x1: 66, half: 10 };
export const HALL = { x0: 68, x1: 168, half: 37 };
export const BRIDGE = { x: 170, z: 0, r: 30, wall: 32.5 };

// Where things are (world coordinates: block centres are .5).
export const SPOTS = {
  table: { x: 0.5, y: FY + 1, z: 0, yaw: -Math.PI / 2 }, // the player wakes here, facing the door
  table2: { x: 0.5, y: FY + 1, z: 3, yaw: -Math.PI / 2 }, // the companion's
  labDoor: { x: 14, z: 0, axis: "x", w: 3, h: 3 },
  hallDoor: { x: 67, z: 0, axis: "x", w: 3, h: 3 },
  bridgeDoor: { x: 169, z: 0, axis: "x", w: 5, h: 4 },
  locker: { x: 56.5, y: FY, z: -9, face: 1 }, // its front faces +z
  engine: { x: 110, z: -19, r: 6.5, y0: DECK - 2, y1: FY + 58 },
  chair: { x: 184.5, y: FY + 0.5, z: 0.5, yaw: Math.PI / 2 },
  pilot: { x: 187.5, y: FY + 0.5, z: 0.5, yaw: -Math.PI / 2 },
  copilot: { x: 187.5, y: FY + 0.5, z: 3, yaw: -Math.PI / 2 },
  console: { x: 190.5, y: FY, z: 0.5 },
  pod: { x: 176, y: FY, z: -27.5 },
  earthDir: [0.5, -0.5, 0.71], // where the Earth hangs below (seen through the windows)
};

// The floating platforms of the gravity hall: [x0, x1) x [z0, z1), their top
// block at y (a player stands at y + 1).
export const PLATFORMS = [
  { x0: 68, x1: 74, z0: -4, z1: 4, y: FY - 1, ledge: true },
  { x0: 76, x1: 82, z0: -3, z1: 3, y: FY - 1 },
  { x0: 84, x1: 90, z0: -2, z1: 4, y: FY - 1 },
  { x0: 92, x1: 100, z0: -4, z1: 4, y: FY - 1 },
  { x0: 96, x1: 124, z0: -2, z1: 3, y: FY + 11, high: true }, // the high bridge (the lift's hole in it)
  { x0: 126, x1: 134, z0: -4, z1: 4, y: FY - 1 },
  { x0: 136, x1: 142, z0: -3, z1: 3, y: FY - 1 },
  { x0: 144, x1: 150, z0: -3, z1: 3, y: FY - 1 },
  { x0: 152, x1: 168, z0: -4, z1: 4, y: FY - 1, ledge: true },
  // (decorative perches for the crew, off the path)
  { x0: 102, x1: 108, z0: 10, z1: 16, y: FY + 5, perch: true },
  { x0: 128, x1: 134, z0: -16, z1: -10, y: FY + 7, perch: true },
  { x0: 140, x1: 146, z0: 12, z1: 18, y: FY + 2, perch: true },
];

// The gravity lifts: a column of light at (x, z), radius r, from y0 up to
// y1; at the top a gentle push toward `exit` (a point to step onto).
export const LIFTS = [
  { id: "up", x: 98.5, z: -0.5, r: 1.4, y0: FY, y1: FY + 13.5, exit: { x: 103, z: 0.5 } },
  { id: "back", x: 71, z: 6.5, r: 1.4, y0: DECK, y1: FY + 2.5, exit: { x: 71, z: 2 } },
  { id: "back2", x: 160, z: 6.5, r: 1.4, y0: DECK, y1: FY + 2.5, exit: { x: 160, z: 2 } },
];

// The specimen jars round the lab's wall: [angle (from +x, toward +z), contents].
export const JARS = [
  [Math.PI * 0.62, "cow"],
  [Math.PI * 0.8, "villager"],
  [Math.PI * 1.0, "pig"],
  [Math.PI * 1.2, "sheep"],
  [Math.PI * 1.38, "chicken"],
  [Math.PI * 1.62, "cow"],
];
export const JAR_R = 10.6; // from the lab's middle
export const JAR_RADIUS = 1.25;

// Where the crew hides when it panics (behind crates, consoles, under the stairs).
export const HIDE_SPOTS = [
  [-6, -9], [6, 9], [-9, 5], [30, 2.5], [38, -2.5], [50.5, -5], [60.5, 6], [52.5, 7.5], [62, -7],
  [72, -2.5], [99, 3], [130, -2.5], [146, 2], [160, 2.5], [178, -12], [178, 12], [194, -10], [194, 10],
];
// Crates (blocks, cover): [x, z] of a 2 x 2 x 2 stack.
export const CRATES = [[50, -7], [60, 5], [52, 5], [62, -5]];

// Which part of the ship a point is in (the story and the crew's barks).
export function roomAt(x, z) {
  if (Math.hypot(x - LAB.x, z - LAB.z) < LAB.wall && x < CORRIDOR.x0) return "lab";
  if (x < ARMORY.x0) return "corridor";
  if (x < HALL.x0) return "armory";
  if (x < HALL.x1 + 1) return "hall";
  return "bridge";
}
// The whole ship's box (anything outside is out of the level: js/ufo-interior.js brings a player back).
export const BOUNDS = { x0: -16, x1: 204, z0: -40, z1: 40, y0: DECK - 6, y1: 110 };

// ---------- The terrain ----------
const S = CHUNK_SIZE;
const sq = (v) => Math.sqrt(Math.max(0, v));
const WALL = WHITE_CONCRETE;
const WALL2 = SMOOTH_QUARTZ;
const CEIL = GRAY_CONCRETE;
const RIB = PURPUR_PILLAR; // (along y)
const FLOOR = LIGHT_GRAY_CONCRETE;
const GLASS = BLOCK.GLASS;
const LIGHT = GLOWSTONE;

export function labDome(d) {
  return FY + 7 + Math.floor(5 * sq(1 - (d / LAB.wall) ** 2));
}
export function corridorRoof(cz) {
  return FY + 5 + Math.floor(2.5 * sq(1 - (cz / 5) ** 2));
}
export function hallArch(cz) {
  return FY + 18 + Math.floor(42 * sq(1 - (cz / 39) ** 2));
}
export function bridgeDome(r) {
  return FY + 16 + Math.floor(8 * sq(1 - (r / BRIDGE.wall) ** 2));
}

export class UfoInteriorGenerator {
  constructor(seed) {
    this.seed = seed >>> 0;
  }

  generate(chunk) {
    const bx = chunk.cx * S;
    const bz = chunk.cz * S;
    if (bx + S < BOUNDS.x0 || bx > BOUNDS.x1 || bz + S < BOUNDS.z0 || bz > BOUNDS.z1) return;
    const blocks = chunk.blocks;
    for (let z = 0; z < S; z++) {
      for (let x = 0; x < S; x++) {
        const base = (z << 4) | x;
        this._column(bx + x, bz + z, (y, id) => {
          if (y >= 0 && y < 128) blocks[(y << 8) | base] = id;
        });
      }
    }
  }

  // Every block of column (wx, wz): set(y, id).
  _column(wx, wz, set) {
    const cx = wx + 0.5;
    const cz = wz + 0.5;
    const fill = (y0, y1, id) => {
      for (let y = y0; y <= y1; y++) set(y, id);
    };
    const air = (y0, y1) => fill(y0, y1, BLOCK.AIR);
    // --- The lab ---
    const d = Math.hypot(cx - LAB.x, cz - LAB.z);
    if (d < LAB.wall && wx < CORRIDOR.x0) {
      const top = labDome(d);
      fill(FY - 3, FY - 1, FLOOR);
      if (d < LAB.r) {
        const a = Math.atan2(cz, cx);
        if (d >= 9.5 && d < 10.5) set(FY - 1, CYAN_CONCRETE);
        else if (d >= 11.4 && d < 12.4 && ((Math.floor((a / Math.PI) * 10) + 20) & 1) === 0) set(FY - 1, LIGHT);
        else if (d < 4) set(FY - 1, GRAY_CONCRETE);
        fill(top, top + 1, CEIL);
        if (d < 2.6) set(top, GLASS), set(top + 1, GLASS); // the oculus: the stars over the table
        else if (d >= 6.5 && d < 7.6) set(top, LIGHT);
        // The tables (the decoration draws them over these).
        if (cx > -1 && cx < 2 && cz > -1 && cz < 1) set(FY, SMOOTH_QUARTZ);
        if (cx > -1 && cx < 2 && cz > 2 && cz < 4) set(FY, SMOOTH_QUARTZ);
      } else {
        fill(FY, top + 1, d < LAB.r + 1 ? WALL : WALL2);
        if (d < LAB.r + 1) {
          set(FY, GRAY_CONCRETE);
          set(FY + 4, CYAN_CONCRETE);
        }
        // The door east (the story opens it: a force field of js/ufo-interior.js).
        if (wx >= 11 && Math.abs(cz) < 1.6) air(FY, FY + 2);
      }
      return;
    }
    // --- The corridor ---
    if (wx >= CORRIDOR.x0 - 4 && wx < ARMORY.x0 - 2 && Math.abs(cz) < 5.5) {
      const roof = corridorRoof(Math.min(Math.abs(cz), 4.9));
      const az = Math.abs(cz);
      if (az < 4) {
        fill(FY - 3, FY - 1, FLOOR);
        if (az < 1) set(FY - 1, wx % 4 === 0 ? LIGHT : GRAY_CONCRETE);
        else if (az > 3) set(FY - 1, CYAN_CONCRETE);
        fill(roof, roof + 1, wx % 8 === 0 ? RIB : CEIL);
        if (az < 1 && wx % 4 === 2) set(roof, LIGHT);
      } else {
        const rib = wx % 8 === 0;
        fill(FY - 3, roof + 1, rib ? RIB : WALL);
        if (!rib && wx % 8 >= 3 && wx % 8 <= 5) fill(FY + 1, FY + 3, GLASS);
        if (!rib) set(FY, GRAY_CONCRETE);
      }
      return;
    }
    // --- The armory ---
    if (wx >= ARMORY.x0 - 2 && wx < HALL.x0 - 2 && Math.abs(cz) < ARMORY.half + 1.5) {
      const az = Math.abs(cz);
      const top = FY + 8;
      if (wx < ARMORY.x0 || az >= ARMORY.half) {
        // walls (the west one open to the corridor)
        fill(FY - 3, top + 1, wx < ARMORY.x0 && az < ARMORY.half ? WALL2 : WALL);
        if (wx < ARMORY.x0 && az < 4) air(FY, corridorRoof(az) - 1);
        if (az >= ARMORY.half && wx % 5 === 0) fill(FY, top, RIB);
        return;
      }
      fill(FY - 3, FY - 1, FLOOR);
      if (wx % 4 === 0 || wz % 4 === 0) set(FY - 1, GRAY_CONCRETE);
      fill(top, top + 1, CEIL);
      if (wx % 5 === 1 && wz % 5 === 0) set(top, LIGHT);
      // The weapon locker's body (drawn over by the decoration).
      if (wx >= 55 && wx <= 57 && wz === -10) fill(FY, FY + 2, IRON_BLOCK);
      for (const [kx, kz] of CRATES) if (wx >= kx && wx < kx + 2 && wz >= kz && wz < kz + 2) fill(FY, FY + 1, IRON_BLOCK);
      return;
    }
    // --- The gravity hall ---
    if (wx >= HALL.x0 - 2 && wx < HALL.x1 + 2 && Math.abs(cz) < HALL.half + 2) {
      const az = Math.abs(cz);
      const arch = hallArch(Math.min(az, 38.9));
      const k = (wx - HALL.x0 + 200) % 20;
      if (wx < HALL.x0 || wx >= HALL.x1) {
        // the end walls: the door from the armory, the way to the bridge
        fill(DECK - 3, arch + 1, k <= 1 ? RIB : WALL);
        if (wx < HALL.x0 && az < 1.6) air(FY, FY + 2);
        if (wx >= HALL.x1 && az < 2.6) air(FY, FY + 3);
        return;
      }
      if (az >= HALL.half) {
        const rib = k <= 1;
        fill(DECK - 3, arch + 1, rib ? RIB : WALL);
        if (!rib && k >= 5 && k <= 15) fill(FY - 12, FY + 14, GLASS);
        if (!rib && k >= 5 && k <= 15) set(FY - 13, CYAN_CONCRETE), set(FY + 15, CYAN_CONCRETE);
        return;
      }
      // the deck
      fill(DECK - 3, DECK - 1, BLACK_CONCRETE);
      if (wx % 8 === 0 || wz % 8 === 0) set(DECK - 1, CYAN_TERRACOTTA);
      if (wx % 8 === 4 && wz % 8 === 4) set(DECK - 1, LIGHT);
      // the arch
      fill(arch, arch + 1, k <= 1 ? RIB : CEIL);
      if (az < 2.2) set(arch, GLASS), set(arch + 1, GLASS);
      else if (az >= 17 && az < 19 && wx % 4 === 0) set(arch, LIGHT);
      // the platforms
      for (const p of PLATFORMS) {
        if (wx < p.x0 || wx >= p.x1 || wz < p.z0 || wz >= p.z1) continue;
        const edge = wx === p.x0 || wx === p.x1 - 1 || wz === p.z0 || wz === p.z1 - 1;
        fill(p.y - 2, p.y, IRON_BLOCK);
        set(p.y, edge ? LIGHT_BLUE_CONCRETE : IRON_BLOCK);
        set(p.y - 2, edge ? IRON_BLOCK : LIGHT);
        if (p.ledge) fill(p.y - 3, p.y - 1, WALL);
      }
      // the lifts' holes through whatever is in their way
      for (const l of LIFTS) {
        if (Math.hypot(cx - l.x, cz - l.z) < l.r + 0.1) air(l.y0 + 1, l.y1 - 1);
      }
      return;
    }
    // --- The bridge ---
    if (wx >= HALL.x1 + 2 && cx >= BRIDGE.x) {
      const r = Math.hypot(cx - BRIDGE.x, cz - BRIDGE.z);
      if (r >= BRIDGE.wall + 0.6) return;
      const dome = bridgeDome(Math.min(r, BRIDGE.wall - 0.01));
      if (r >= BRIDGE.r) {
        const a = Math.atan2(cz, cx - BRIDGE.x);
        const deg = (a * 180) / Math.PI;
        const rib = Math.abs(deg % 15) < 2.2 || Math.abs(deg % 15) > 12.8;
        fill(FY - 3, dome + 1, rib ? RIB : WALL);
        if (!rib && Math.abs(deg) < 78) fill(FY + 1, FY + 15, GLASS);
        set(FY, GRAY_CONCRETE);
        return;
      }
      fill(FY - 3, FY - 1, BLACK_CONCRETE);
      if ((r >= 12 && r < 13) || (r >= 22 && r < 23)) set(FY - 1, PURPLE_CONCRETE);
      else if (r >= 26 && r < 27 && ((Math.floor(Math.atan2(cz, cx - BRIDGE.x) * 8) + 40) & 1) === 0) set(FY - 1, LIGHT);
      fill(dome, dome + 1, CEIL);
      if (r < 3) set(dome, GLASS), set(dome + 1, GLASS);
      else if (r >= 10 && r < 11) set(dome, LIGHT);
      // the captain's dais (a step of slabs) and the controls
      if (Math.hypot(cx - 185.5, cz - 0.5) < 4.6) set(FY, QUARTZ_SLAB);
      if (wx === 190 && Math.abs(cz - 0.5) < 2.6) set(FY, IRON_BLOCK);
      // the bridge crew's consoles
      for (const [kx, kz] of [[179, -14], [179, 14], [193, -12], [193, 12]]) if (wx === kx && Math.abs(cz - kz) < 2) set(FY, QUARTZ_BLOCK);
    }
  }

  heightAt(x, z) {
    let top = -1;
    this._column(Math.floor(x), Math.floor(z), (y, id) => {
      if (id && y > top) top = y;
    });
    return top < 0 ? -1 : top;
  }

  biomeAt() {
    return -1;
  }
}
