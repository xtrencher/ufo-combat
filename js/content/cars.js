// (Round 23) The Corvette in the Creative palette (the Vehicles tab): one
// item per colour. Right click on the ground puts the car there (F to get
// in); placing is the vehicles' (js/vehicles.js LIB.summonVehicle, the
// summons "corvette_<colour>" of js/vehicle-car.js). Ids 904-911 (taken
// from end.js's unused top, as the vehicles' 912-919 were).
import { LIB } from "./base.js";

export const CORVETTE_ITEMS = {
  red: 904,
  blue: 905,
  black: 906,
  white: 907,
  yellow: 908,
  orange: 909,
  green: 910,
  silver: 911,
};
// (The paint's colour for each icon: js/vehicle-car.js CAR_COLORS.)
const PAINT = {
  red: [0x5e0a0e, 0x8a0f15, 0xb3121a, 0xd7353b, 0xf06a6e],
  blue: [0x0d2660, 0x153a8f, 0x1c4fc4, 0x3c74e6, 0x7aa6f5],
  black: [0x050506, 0x0e0f12, 0x1a1c20, 0x2c2f35, 0x474b53],
  white: [0x9ea3a8, 0xbfc4c9, 0xdadee2, 0xeceff2, 0xffffff],
  yellow: [0x7a5f00, 0xb08a00, 0xf0bd00, 0xffd84a, 0xffeb94],
  orange: [0x6e2604, 0xa63c08, 0xe2520c, 0xf57b3c, 0xffad7d],
  green: [0x123d18, 0x1e6129, 0x2c8a3a, 0x4cae59, 0x86d18f],
  silver: [0x55585d, 0x7b7f85, 0xa8acb2, 0xc9ccd0, 0xeceef0],
};
const NAMES = { red: "Red", blue: "Blue", black: "Black", white: "White", yellow: "Yellow", orange: "Orange", green: "Green", silver: "Silver" };

export const items = {};
export const itemUse = {};
export const icons = {};
for (const [k, id] of Object.entries(CORVETTE_ITEMS)) {
  items[id] = { name: `Corvette C8 Z06 (${NAMES[k]})`, icon: `vehicle_corvette_${k}`, stack: 1, vehicle: `corvette_${k}` };
  itemUse[id] = (ctx) => !!LIB.summonVehicle?.(ctx, `corvette_${k}`);
  icons[`vehicle_corvette_${k}`] = (kit) => corvetteIcon(kit, PAINT[k]);
}

// The car side on, nose left: the low wedge, the glass, the wing, the wheels.
function corvetteIcon(kit, paint) {
  const c = new kit.Canvas();
  const BODY = 0;
  const DARK = 1;
  const GLASS = 2;
  c.poly(BODY, [[1.5, 20.5], [4, 18], [11, 16.6], [15.5, 13.2], [22, 12.6], [27, 14.4], [30.5, 15.2], [30.8, 19.5], [29, 22], [2.5, 22]], (x, y) => (y < 17 ? 0.45 : y > 20 ? -0.25 : 0.1));
  c.poly(GLASS, [[13, 16.4], [16.3, 13.8], [21.6, 13.4], [24.2, 15.6], [20, 16.5]], (x, y) => (y < 15 ? 0.6 : 0));
  c.line(DARK, 25.5, 11.6, 31, 11.2, 1.2, () => 0); // (the wing)
  c.line(DARK, 28, 11.8, 28, 14.6, 0.8, () => -0.1);
  c.poly(DARK, [[19.5, 17.3], [23.5, 17.3], [22.5, 19], [20, 19]], () => -0.2); // (the side intake)
  for (const x of [8, 24.5]) {
    c.disc(DARK, x, 21.6, 3.3, 3.3, (px, py) => (py < 21 ? 0.3 : -0.2));
    c.disc(GLASS, x, 21.6, 1.4, 1.4, () => 0.2);
  }
  const body = kit.ramp(...paint);
  const dark = kit.ramp(0x0b0b0c, 0x151517, 0x222326, 0x313338, 0x45484e);
  const glass = kit.ramp(0x1a222d, 0x26323f, 0x384a5c, 0x58708a, 0x8aa4bf);
  return c.render([body, dark, glass], [14, 16, 20]);
}
