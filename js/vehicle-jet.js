// The fighter jet: an F-22-style stealth fighter (jet-model.js) on the
// shared vehicle framework.
//
// Flight: throttle and thrust (afterburner on top), lift that grows with
// airspeed and angle of attack and collapses past the stall angle, drag,
// gravity, and pitch/roll/yaw rates that need airspeed to bite. It can't
// hover: slow down and it stalls and drops its nose. It takes off from the
// ground and lands on its gear (gently, level); hitting the terrain any
// other way destroys it (and the pilot, unless they ejected).
//
// Takeoff is a real ground roll: the jet accelerates on its wheels (much
// faster with the afterburner), rotates its nose at about the stall speed
// and leaves the ground once the wings carry it; the gear folds away, and
// comes down again for landing. Runways (airports) make this easy.
//
// Controls (flight assist, the default): the mouse moves where you want to
// fly (the crosshair) and the jet banks and pulls toward it by itself;
// W/S throttle, Shift afterburner, A/D roll, Q/E rudder, Space (held) air brakes.
// Without flight assist the mouse flies the stick directly (up/down pitch,
// left/right roll). Weapons: autocannon (left click; aims a little for you
// and overheats if you hold it too long), guided missiles (hold right
// click: the target nearest the centre of the view, even behind you, is
// locked in about a second for one missile, three seconds for a salvo of
// four), flares (C) that fool missiles and seeking shots, and a nuclear
// bomb (B) on a drogue parachute. A warning shows where missiles are
// coming from. Views: chase and cockpit (F5). F on the ground gets out;
// in the air it ejects.
// (Round 13) Auto aim (a setting, on by default): a UFO or aircraft kept in
// the seeker circle round the crosshair for about two seconds is locked
// without a click (the seeker's growl rises to a solid tone), and a right
// click then sends a missile after it that homes by proportional
// navigation. With the afterburner lit the fighters go a little past Mach 1
// (the sonic boom: air-fx.js); missile blasts are bigger.
import * as THREE from "three";
import { Vehicle, VehicleManager } from "./vehicles.js";
import { createJetModel, PAINT_SCHEMES } from "./jet-model.js";
import { createB2Model, B2_GEAR_HEIGHT } from "./b2-model.js";
import { createSR71Model, SR71_GEAR_HEIGHT } from "./sr71-model.js"; // (Round 16: the SR-71 Blackbird)
import { IS_SOLID, IS_WET } from "./blocks.js";
import { effectsQuality } from "./effects.js";
import { WORLD_HEIGHT } from "./constants.js";
import { airDensity } from "./solar-data.js"; // (Round 16: the thin air high up)
import { hullShape } from "./hitboxes.js";
import { AirFx, MACH1 } from "./air-fx.js";
import { voice } from "./voice.js";
import { LAYER_FX } from "./layers.js"; // (Round 20: the laser's beam)
import { PLANE_TYPES, PLANE_GEAR, PLANE_LASER } from "./plane-specs.js"; // (Round 22: more aircraft)
import { createPlaneModel } from "./plane-models.js";
import * as PF from "./plane-features.js";
import { cockpitEye, showCockpit } from "./cockpit.js"; // (Round 23: the cockpits' interiors)

export const JET_DEFAULTS = { maxSpeed: 300, accel: 1, turnRate: 1, stallSpeed: 42, assist: true, airborne: false, aimAssist: true };
const G = 14; // gravity on the jet (blocks/s^2)
const CL_SLOPE = 5; // lift coefficient per radian of angle of attack
const STALL_AOA = 0.3; // radians (~17 degrees)
const GEAR = 1.35; // center to wheels
const HEAT_COOL = 0.28; // per second (it always cools)
const HEAT_RESUME = 0.4; // a jammed cannon works again below this
const ASSIST_CONE = 0.11; // radians: the cannon pulls toward a target this close to the nose
const LOCK_TIME = 1.0; // seconds on target: one missile
const TAP_TIME = 0.25; // seconds: a right click shorter than this fires an unguided missile
const LOCK_LOSE_RANGE = 2200; // a tracked target is lost only beyond this (blocks)
const LOCK_PEACEFUL = 0.6; // lock score penalty (radians off the view centre) for targets not attacking you
const FOLLOW_AFTER = 0.8; // seconds the camera stays on the target after the missile got there
const MISSILE_TURN = 3.2; // rad/s
// (Round 13) Auto aim: a target within AUTO_CONE of the crosshair starts the
// seeker; kept within AUTO_HOLD it locks in AUTO_LOCK_TIME (a slip out of
// it costs time rather than the lock: AUTO_DECAY x as fast); once locked it
// is held anywhere within AUTO_GIMBAL of the view (a seeker's gimbal), and
// lost AUTO_GRACE s after it leaves that or the range.
// (Round 17) "The view" is any of the aim (the crosshair), the camera's own
// direction and the nose (a cockpit view looks along the nose while the aim
// leads it in a hard turn; manual flight's chase camera lags the nose), to
// the nearest edge of the target (a big UFO close by fills the view); a
// lock is never lost for being close (only acquired beyond 25 blocks), and a
// held lock (the button down) only by range or the target's end, never
// because the target started to flee.
const AUTO_LOCK_TIME = 2;
const AUTO_CONE = 0.12; // radians (~7 degrees)
const AUTO_HOLD = 0.2;
const AUTO_GIMBAL = 1.0;
const AUTO_DECAY = 1.5;
const AUTO_GRACE = 1.0; // (Round 17: was 0.5)
const PN_GAIN = 4; // proportional navigation: the missile turns this many times as fast as the line of sight
const PN_PURSUIT = 0.6; // radians: further off than this the missile first turns onto the target (a launch at one behind)
const FLARE_COOLDOWN = 5;
// (Round 12) A salvo, one flare after another as a real dispenser fires
// them: left and right in turn, each with its own spread.
const FLARE_SALVO = 6;
const FLARE_INTERVAL = 0.1; // seconds between two flares
const _fFwd = new THREE.Vector3();
const _fUp = new THREE.Vector3();
const _fRight = new THREE.Vector3();
const THRUST_AIR = 36; // blocks/s^2 of thrust at 100% throttle in the air (x the thrust setting)
const THRUST_GROUND = 12.5; // ... on the wheels (Round 8: a longer roll, ~160 blocks to lift off, ~110 with the afterburner)
const AB_THRUST = 1.3; // the afterburner's thrust (x): the top speed setting is reached with it lit, 100% throttle alone gives 1/sqrt(1.3) of it
const MAX_BANK = 1.13; // radians (65 degrees): the most flight assist banks in a turn
const ROLL_GAIN = 3; // roll rate (rad/s) per radian of bank error
const ROLL_DAMP = 0.4; // minus this much per rad/s of roll rate: no overshoot
const PITCH_RATE = 1.7; // rad/s at full stick (x the turn setting, up to 1.6x more at speed)
const YAW_RATE = 0.8;
const ROLL_RATE = 4.2; // a full roll in 1.5 s
const AIM_LEVEL = 1.3; // 1/s: the aim (the crosshair) levels its own roll out, so the jet comes back to wings level
const LOOK_DELAY = 0.07; // seconds both mouse buttons are held before free look starts
const GEAR_LAYOUT = { f22: { noseF: 4.6, mainB: 2.0, track: 1.6 }, f16: { noseF: 2.4, mainB: 1.0, track: 1.05 }, b2: { noseF: 4.6, mainB: 0.6, track: 5.2 }, sr71: { noseF: 5.62, mainB: 3.62, track: 1.81 } };
const TOUCH_SAFE_SINK = 9; // blocks/s: a landing harder than this damages the jet
const TOUCH_MAX_SINK = 17; // ... and this much breaks it
const WRECK_LIFE = 45; // seconds a falling wreck is kept at most
const REVERSE_SPEED = 5; // blocks/s: backing up on the ground
const ROTATE_PITCH = 0.24; // radians: the most the nose rises on the wheels (below the stall angle)
const ROTATE_SPEED = 1.3; // x the stall speed: the assist rotates for takeoff (lift-off with margin to climb away; Round 8: a little later)
// Air brakes (Space held in the air): a lot of drag (a few seconds from top speed to a crawl),
// a flat extra deceleration (so they bite at low speed too), some lift lost, and the flight
// path swinging onto the nose (rad/s) for much tighter turns. Brake too much and slow, and the
// jet stalls (the usual stall, below the stall speed).
const AIRBRAKE_DRAG = 5;
const AIRBRAKE_DECEL = 12;
const AIRBRAKE_LIFT_LOSS = 0.22;
const AIRBRAKE_ALIGN = 1.5;
const AIRBRAKE_OPEN_TIME = 0.45; // seconds to open fully
const AIRBRAKE_CLOSE_TIME = 0.35;
// Rolling away from a missile: when a hostile missile closes to this range and the jet has
// rolled by more than ~85 degrees (to either side) in the last moments, the missile loses its
// lock and passes right next to the jet. Once used it needs a few seconds to be available again
// (a jet that rolls all the time can not shrug off every missile).
const ROLL_EVADE_RANGE = 130;
const ROLL_EVADE_ANGLE = 1.45; // radians rolled
const ROLL_EVADE_WINDOW = 2.2; // s: the roll counts for this long
const ROLL_EVADE_COOLDOWN = 4.5;
const ROLL_EVADE_MISS = 9; // blocks: how close the missile passes
const NUKE_COOLDOWN = 0.5; // just a debounce: the nuke has no real cooldown
export const MISSILE_DAMAGE = 190;
const MISSILE_FUSE = 2.5; // blocks from an aircraft's surface: the proximity fuse goes off (Round 10)
// (Round 17) The afterburner, much stronger for a pilot (the AI's fighters
// keep AB_THRUST: their autopilots are tuned to it), lit while Shift is
// held or latched on by a double tap of Shift (another double tap, or S,
// lets it go).
const AB_THRUST_PILOT = 2.1; // x the thrust in the air with it lit (the top speed with it lit is still the spec's)
const AB_DOUBLE_TAP = 0.4; // s: two Shift presses closer than this latch it (or let it go)
// (Round 17) The heavy missile ("super missile", X to switch): one at a time,
// slower, a long reload, very visible, and a big conventional blast (far
// more than a missile's 6.5, far less than the B-2's nuke).
export const SUPER_MISSILE = {
  damage: 650, // a direct hit (a missile: MISSILE_DAMAGE)
  radius: 14, // what the blast digs and hurts (a missile 6.5, the launcher's warhead 11)
  look: 46, // how big the blast looks
  reload: 14, // seconds
  speed: 250, // blocks/s it flies at (more off a fast jet: + SPEED_OVER, up to MAX)
  speedOver: 45,
  maxSpeed: 400,
  accel: 110, // blocks/s^2
  turn: 1.7, // rad/s (a missile: MISSILE_TURN)
  fuse: 5, // the proximity fuse (blocks from an aircraft's surface)
  life: 12, // seconds before it goes off by itself (about 3,000 blocks out)
};
// (Round 20) The mini-nuke (X or 3 selects it): a small tactical nuclear
// missile for every jet, launched like the super missile (a click: straight
// ahead; hold: lock), that goes off as a real nuke of size R (js/nuke.js:
// the flash, the fireball, the mushroom cloud, the shockwave, a crater about
// 1.6 R wide, the blast's damage falling off with distance) far smaller than
// the B-2's big one (96) and far bigger than the super missile's 14. It only
// arms ARM seconds after launch: a hit sooner is a dud (a small bang). Its
// blast hurts the jet that fired it too, within about DANGER blocks (the HUD
// warns). A few per sortie (the B-2 more): one more every REARM seconds in
// the air, all of them after REARM_GROUND seconds stopped on the ground.
export const MINI_NUKE = {
  R: 22, // its nuke's size (the big nuke's default 96: crater radius 1.6 R, 35 here)
  ammo: { f22: 2, f16: 1, b2: 4, sr71: 1 },
  reload: 25, // seconds between two launches
  rearm: 90, // seconds for one more, in the air
  rearmGround: 4, // seconds stopped on the ground for a full load
  arm: 1.6, // seconds after launch before it can go off (a hit sooner is a dud)
  dud: 3, // the dud's small blast (radius)
  direct: 900, // a direct hit's own damage (the super missile 650), the blast on top
  speed: 260, // blocks/s (more off a fast jet: + speedOver, up to maxSpeed)
  speedOver: 70,
  maxSpeed: 480,
  accel: 140,
  turn: 1.4, // rad/s
  fuse: 6, // the proximity fuse (once armed)
  life: 14, // seconds before it goes off by itself
  danger: 95, // blocks from its blast: closer, the jet that fired it gets hurt
};
// (Round 20) The nose laser (X or 4 selects it). (Round 21) Not a held beam
// any more: one click is one short, punchy burst (BURST s of a bright beam
// from just under the nose), then it must recharge (RECHARGE s: a click
// sooner does nothing; held, it fires again each time it is charged). A
// burst's damage is one fast, unseen bolt (js/lasers.js: it hits what the
// cannon hits, goes to the other players as any bolt, and a UFO sees it
// coming and may slip it: js/ufo-mischief.js); the beam drawn follows it,
// out to RANGE, and ends where it struck. Aim assist: a target (UFO, enemy
// aircraft or ground vehicle, anything in `vehicles.aimTargets`) within CONE
// of the nose (CONE_FAR at full range) bends the burst toward where it will
// be when the bolt gets there, by at most that cone; never another player's.
// A burst on a block burns a small hole (BURN_R).
export const JET_LASER = {
  damage: 55, // per burst (one a second held: ~55 a second, the old beam's 60 while it didn't overheat)
  burst: 0.2, // seconds: the beam's flash
  recharge: 0.8, // seconds after a burst before the next (a burst every 1 s held)
  range: 1200,
  speed: 2500, // the burst's bolt (blocks/s: 400 blocks in 0.16 s; a quick, skilled UFO from ~500 blocks out may see it coming and slip it)
  cone: 0.105, // radians (6 degrees): the aim assist's reach round the nose, up to CONE_NEAR blocks
  coneFar: 0.07, // radians (4 degrees) at the full range
  coneNear: 150,
  burnR: 2, // a burst on a block burns a hole this big (a few blocks)
};
const LASER_C = new THREE.Color(1.3, 3.4, 6.5); // (electric blue: the cannon's tracers are orange, the UFOs' bolts green and red)
const LASER_CORE = new THREE.Color(2.4, 3.4, 6);
const LASER_GLOW = new THREE.Color(0.32, 0.85, 2.4); // (the beam's halo: blue even where there is no bloom)
// (Round 20) The weapons the right button can have, in X's order.
const WEAPON_NAMES = { missile: "MISSILES", super: "SUPER MISSILE", mininuke: "MINI-NUKE", laser: "NOSE LASER", recon: "RECON CAMERA", ...PF.WEAPON_LABELS }; // (Round 22: rockets, bombs, the AC-130's guns)
const NO_INPUT = { buttons: [], pressed: new Set(), keys: new Set() };
// (Round 17) A light touch of the terrain (a wingtip, the tail or the belly,
// shallow and slow into it) scrapes instead of crashing, for every pilot's
// jet (the canyon run's hook too): sparks, a grind, a small shake, a little
// damage, and no bounce: the jet is only eased out of the blocks, along its
// face, and keeps flying its own path.
const GRAZE_INTO = 26; // blocks/s into the surface: faster is a crash
const GRAZE_ANGLE = 0.28; // radians (16 degrees) between the path and the surface: steeper is a crash
const GRAZE_DAMAGE = 2.5; // per scrape (more the harder it was)
const GRAZE_COOL = 0.18; // seconds between two scrapes' damage, sound and shake
const GRAZE_DIRS = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) GRAZE_DIRS.push(new THREE.Vector3(x, y, z).normalize());
const _gn = new THREE.Vector3();
const _gp = new THREE.Vector3();
const _gd = new THREE.Vector3();

// The two jets you can call in. The Raptor is the heavy one (more armour, a
// salvo of four, the higher top speed); the Falcon is lighter and nimbler:
// it turns and rolls faster, stalls later (a shorter takeoff roll),
// accelerates a little quicker and has a faster-firing cannon and quicker
// missile reloads, but less armour, a slightly lower top speed and a
// salvo of two. (The multipliers apply on top of Settings > Vehicles.)
// (Round 8) The B-2 Spirit: a stealth bomber, much bigger, slower and
// lazier in the turns than the fighters, with a long takeoff roll; no
// cannon and no afterburner; it fires its missiles one at a time (no
// salvo) and it is the only aircraft that carries the nuke.
// (Round 13) mach: the fighters' afterburner tops out at this x Mach 1 (the
// top speed setting, if higher, still wins): the real F-22 and F-16 are
// supersonic, so the sound barrier is there to break. The bomber, like the
// real B-2, stays subsonic (unless the setting is raised in Creative).
// (Round 17: the fighters' afterburner tops out higher, Mach 1.25 and 1.2
// (were 1.1 and 1.06): with it the jet is much faster than without.)
export const JET_TYPES = {
  f22: { id: "f22", name: "F-22 Raptor", short: "heavy stealth fighter", takeoff: "about 175 blocks (115 with the afterburner)", maxHealth: 160, speed: 1, stall: 1, accel: 1, turn: 1, roll: 1, cannonRate: 16, cannonDamage: 5, heatPerShot: 0.05, salvo: 4, salvoTime: 3, missileCooldown: 0.5, probes: { nose: 7.4, wing: 6.2, tail: 6 }, gear: GEAR, radius: 7.5, hitRadius: 5.5, mass: 1.25, seat: [0, 0.8, -3.6], nuke: false, ab: true, mach: 1.25 },
  f16: { id: "f16", name: "F-16 Fighting Falcon", short: "light, agile fighter", takeoff: "about 130 blocks (85 with the afterburner)", maxHealth: 130, speed: 0.92, stall: 0.9, accel: 1.1, turn: 1.18, roll: 1.3, cannonRate: 20, cannonDamage: 4, heatPerShot: 0.042, salvo: 2, salvoTime: 2, missileCooldown: 0.35, probes: { nose: 7.2, wing: 5.0, tail: 6 }, gear: GEAR, radius: 7.5, hitRadius: 5.5, mass: 1, seat: [0, 0.8, -3.6], nuke: false, ab: true, mach: 1.2 },
  b2: { id: "b2", name: "B-2 Spirit", short: "stealth bomber (the nuke)", takeoff: "about 270 blocks", maxHealth: 420, speed: 0.52, stall: 0.85, accel: 0.62, turn: 0.42, roll: 0.42, cannonRate: 0, cannonDamage: 0, heatPerShot: 0, salvo: 1, salvoTime: 99, missileCooldown: 1.4, probes: { nose: 9.0, wing: 21.6, tail: 7.5 }, gear: B2_GEAR_HEIGHT, touchPitch: 0.3, radius: 22, hitRadius: 13, mass: 6, seat: [0, 1.7, -5.8], nuke: true, ab: false },
  // (Round 16) The SR-71 Blackbird: the Mach 3 reconnaissance jet. Far the
  // fastest in a straight line (Mach 3.2 high up: machLow near the ground,
  // the full Mach from machAlt[0] to machAlt[1] above sea level), slow to
  // turn and roll, a long takeoff roll; unarmed, like the real one (no
  // cannon, no missiles, no nuke: the right button takes a reconnaissance
  // photo, recon: true); flares for its defence. Its ceiling is `ceiling`
  // times the others' (the thin air starts that much higher: well below
  // space, which it can't reach).
  sr71: { id: "sr71", name: "SR-71 Blackbird", short: "Mach 3 reconnaissance jet", takeoff: "about 300 blocks (200 with the afterburner)", maxHealth: 190, speed: 1.9, stall: 1.35, accel: 1.05, turn: 0.5, roll: 0.5, cannonRate: 0, cannonDamage: 0, heatPerShot: 0, salvo: 1, salvoTime: 99, missileCooldown: 1, probes: { nose: 13.6, wing: 6.6, tail: 9.6 }, gear: SR71_GEAR_HEIGHT, touchPitch: 0.22, radius: 14.5, hitRadius: 7, mass: 2.6, seat: [0, 0.79, -8.1], nuke: false, ab: true, mach: 3.2, machLow: 1.7, machAlt: [250, 1800], ceiling: 2.3, recon: true, missiles: false },
};
// (Round 22) The A-10, the F-35B, the Su-57, the F-14, the P-51 and the
// AC-130 (js/plane-specs.js; their models js/plane-models.js, what they do
// beyond this flight model js/plane-features.js).
Object.assign(JET_TYPES, PLANE_TYPES);
Object.assign(GEAR_LAYOUT, PLANE_GEAR);
const ROGUE_MISSILE_DAMAGE = 70; // an enemy fighter's missile at a UFO (they help, but never clear the sky for you)

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _gunNose = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const Z = new THREE.Vector3(0, 0, 1);
const _a = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
// (Scratch for update, _aero and _groundAndCrash only: every jet, parked ones
// too, runs them every frame.)
const _stick = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _probes = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
const _lv = [0, 1, 2, 3].map(() => new THREE.Vector3()); // (Round 17: the lock's views, _offView)
// (Round 20) The nose laser's scratch, its mount (forward, up from the
// middle: just under the nose) and its colours.
const _lp = new THREE.Vector3();
const _ld = new THREE.Vector3();
const _le = new THREE.Vector3();
const _lb = new THREE.Vector3();
const _lq = new THREE.Quaternion(); // (Round 21)
const _la = [0, 1, 2, 3].map(() => new THREE.Vector3()); // (Round 21: the aim assist)
const LASER_QUEUE = 0.2; // (Round 21) seconds: a click this long before the laser is charged fires it then
// (Round 21) The aim assist's cone at `dist` blocks (radians).
function laserCone(dist) {
  const L = JET_LASER;
  return L.cone + (L.coneFar - L.cone) * clamp((dist - L.coneNear) / (L.range - L.coneNear), 0, 1);
}
const LASER_MOUNT = { f22: [6.3, -0.8], f16: [5.9, -0.7], b2: [8.0, -1.2], sr71: [12.2, -0.75] };
Object.assign(LASER_MOUNT, PLANE_LASER); // (Round 22)
const SPARK_C = new THREE.Color(5, 3.6, 1.6);
const LASER_SMOKE0 = new THREE.Color(0.3, 0.29, 0.28);
const LASER_SMOKE1 = new THREE.Color(0.55, 0.55, 0.55);

// (Shared by every jet's missiles and bombs: made once, never per jet or per drop.)
let _missileGeo = null;
let _superGeo = null; // (Round 17: the heavy missile)
let _miniGeo = null; // (Round 20: the mini-nuke)
let _nukeGeo = null;
let _missileMat = null;
function missileMaterial() {
  return _missileMat || (_missileMat = new THREE.MeshLambertMaterial({ vertexColors: true }));
}

// (Round 13) A ground vehicle's name on the HUD (null: not one).
function groundName(r) {
  if (r?.isGunship) return "GUNSHIP"; // (Round 14: the aliens' helicopters)
  const t = r?.isGround ? r.type : null;
  return t === "aa" ? "AA" : t === "enemytel" || t === "tel" ? "LAUNCHER" : t ? "TANK" : null;
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

const _axis = new THREE.Vector3();

// Rotates the unit vector `dir` toward `want` by at most `maxAngle` radians
// (a real rotation about the axis between them: it also turns around a
// target dead astern, where a straight blend would not turn at all).
function turnToward(dir, want, maxAngle) {
  const ang = dir.angleTo(want);
  if (ang < 1e-5) return;
  if (ang <= maxAngle) {
    dir.copy(want);
    return;
  }
  _axis.crossVectors(dir, want);
  if (_axis.lengthSq() < 1e-8) _axis.set(0, 1, 0).cross(dir);
  if (_axis.lengthSq() < 1e-8) _axis.set(1, 0, 0);
  dir.applyAxisAngle(_axis.normalize(), maxAngle).normalize();
}

export class Jet extends Vehicle {
  // data: { pos, yaw, speed, throttle, airborne, health, q }
  constructor(manager, data = {}, opts = {}) {
    const spec = JET_TYPES[data.jetType] || JET_TYPES[opts.jetType] || JET_TYPES.f22;
    super(manager, { type: opts.type || "jet", name: opts.name || spec.name, radius: spec.radius, maxHealth: opts.maxHealth || spec.maxHealth });
    this.spec = spec;
    this.jetType = spec.id;
    // The colour scheme (Round 8: gray, green, light blue, desert, navy, arctic; enemies their own).
    this.paint = opts.paint || (typeof data.paint === "string" ? data.paint : "gray");
    this.gearH = spec.gear;
    this.model = PLANE_TYPES[spec.id] ? createPlaneModel(spec.id, { paint: this.paint }) : spec.id === "b2" ? createB2Model({ paint: this.paint }) : spec.id === "sr71" ? createSR71Model() : createJetModel(1, { paint: this.paint, type: spec.id });
    this.root.add(this.model.root);
    this.hitRadius = spec.hitRadius; // (for locks and rams: shots meet the hull)
    this.hull = hullShape(spec.id); // (Round 10) what shots, blasts and other aircraft meet
    this.mass = spec.mass;
    this.enterRadius = spec.enterRadius ?? (spec.id === "b2" ? 9 : spec.id === "sr71" ? 8 : spec.radius); // (boarding the bomber or the SR-71: walk up to its middle)
    this.cameraModes = ["chase", "cockpit"];
    if (Array.isArray(data.pos)) this.pos.fromArray(data.pos);
    else if (data.pos) this.pos.copy(data.pos);
    this.q = new THREE.Quaternion();
    if (Array.isArray(data.q) && data.q.length === 4 && data.q.every(Number.isFinite)) this.q.fromArray(data.q).normalize();
    else this.q.setFromAxisAngle(Y, Number(data.yaw) || 0);
    if (Number.isFinite(data.health)) this.health = Math.max(1, Math.min(this.maxHealth, data.health));
    this.throttle = Number.isFinite(data.throttle) ? data.throttle : 0;
    this.afterburner = false;
    this.brake = false;
    this.beamHeld = 0; // seconds left in a UFO's tractor beam
    this.rollAcc = 0; // signed roll (rad) done recently, fading over ROLL_EVADE_WINDOW
    this.rollEvadeT = 0; // cooldown of the roll evasion
    this.airbrake = 0; // 0-1: how far the air brakes are open (Space held in the air: panels / control surfaces, a lot of drag)
    this._abWant = false;
    this.abLatch = false; // (Round 17) the afterburner latched on (a double tap of Shift)
    this._shiftAt = -9; // (when Shift was last pressed: the double tap)
    this.weapon = spec.recon ? "recon" : spec.weapons ? spec.weapons[0] : "missile"; // (Round 17) "missile" or "super" (the heavy missile): X switches; (Round 20) "mininuke", "laser" (the SR-71: "recon")
    this.superT = 0; // the heavy missile's reload (s)
    // (Round 20) The mini-nukes (MINI_NUKE): how many aboard, the reload, the rearm.
    this.miniMax = MINI_NUKE.ammo[spec.id] ?? spec.miniAmmo ?? 1;
    this.miniAmmo = Number.isFinite(data.mn) ? clamp(Math.round(data.mn), 0, this.miniMax) : this.miniMax;
    this.miniT = 0;
    this.rearmT = 0;
    this._restT = 0;
    this.miniDanger = ""; // "close": our own mini-nuke near enough to hurt us; "short": straight ahead too close (a dud)
    // (Round 20) The nose laser (JET_LASER). (Round 21: bursts.)
    this.laserOn = false; // a burst's beam is out now (from the nose)
    this.laserT = 0; // seconds until it can fire again (the recharge)
    this.laserShot = null; // the burst being drawn: { t, origin, dir, hitDist, hitKind, serial, assisted, remote }
    this.laserBursts = 0; // bursts fired (online: told to the others, so they draw each one)
    this.laserAim = null; // (Round 21) the aim assist's pick now: { pos (where to aim), target, dist, name } or null
    this._laserBlock = false;
    this.laserHit = null; // { point, kind, dist } where the beam ends this frame (tests, the HUD)
    this.angVel = new THREE.Vector3(); // body rates: x pitch, y yaw, z roll
    this.onGround = !data.airborne;
    const fwd = this.forward(new THREE.Vector3());
    if (data.airborne || Number.isFinite(data.speed)) this.vel.copy(fwd).multiplyScalar(Number(data.speed) || 0);
    // Where the pilot wants to fly (flight assist): a direction, moved by the mouse.
    this.aimQ = new THREE.Quaternion(); // the aim: where the crosshair points (a quaternion: no gimbal lock, loops and rolls work)
    this._levelAim();
    this.camYaw = this.aimYaw;
    this.camPitch = this.aimPitch;
    this.camQ = this.q.clone(); // lagging chase camera (manual mode)
    this.camView = this.q.clone(); // where the camera looks (smoothed)
    this.camSmooth = 0;
    this.freeLook = false; // both mouse buttons: the controls are frozen and the mouse looks around
    this.bothT = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.fireBlock = false;
    this.surf = { pitch: 0, roll: 0, yaw: 0 }; // control surface deflections (-1..1), smoothed
    this.reversing = false;
    this.wreck = null;
    this.time = 0;
    this.cannonT = 0;
    this.missileT = 0;
    this.nukeT = 0;
    this.rail = 1;
    // Missile lock (hold the right button): the target nearest the centre of
    // the view; `t` is how long it has been held (1 s: a missile, 3 s: a salvo).
    this.lock = { target: null, progress: 0, locked: false, salvo: false, t: 0, held: 0, beepT: 0, holding: false, lookYaw: 0, lookPitch: 0, look: 0, follow: null, suppress: false };
    this.heat = 0; // the cannon (0-1)
    this.jammed = false;
    this.flareT = 0;
    this.flares = [];
    this._salvo = null; // a flare salvo under way: { left, t, n }
    this.queued = []; // missiles waiting to be launched (a salvo): { t, target }
    this.incoming = 0; // seconds of "incoming attack" warning left
    this.warn = null; // the nearest missile/seeker coming at us: { dist, angle, kind }
    this.warnT = 0;
    this.gearT = data.airborne ? 0 : 1;
    this.stickX = 0;
    this.rolled = 0; // distance rolled on the runway (HUD)
    this.sinceLiftoff = 99; // seconds since the wheels left the ground (takeoff aid)
    this.hostileTo = null;
    this.stalled = false;
    this.missiles = [];
    this.bombs = [];
    this.keep = false;
    this._manualIn = new THREE.Vector2();
    PF.initPlane(this, data); // (Round 22: bombs, rockets, the sweep, the hover, the orbit)
    this._place();
  }

  // (Round 22) How hard it is for enemy radar and the UFOs to track (0-1: the F-35's).
  get stealth() {
    return this.spec.stealth || 0;
  }

  // (Round 22) Hacks' "No reload": the bombs and rockets too.
  hackRefill() {
    PF.refill(this);
  }

  get cfg() {
    const base = this.manager.config.jet || JET_DEFAULTS;
    const sp = this.spec;
    if (!sp || sp === JET_TYPES.f22) return base;
    // (Cached until the settings object or its numbers change.)
    const key = `${base.maxSpeed}|${base.stallSpeed}|${base.accel}|${base.turnRate}|${base.assist}|${base.aimAssist}|${base.airborne}`;
    if (this._cfgKey !== key || this._cfgBase !== base) {
      this._cfgKey = key;
      this._cfgBase = base;
      this._cfg = { ...base, maxSpeed: base.maxSpeed * sp.speed, stallSpeed: base.stallSpeed * sp.stall, accel: base.accel * sp.accel, turnRate: base.turnRate * sp.turn };
    }
    return this._cfg;
  }

  get bottom() {
    return this.gearH;
  }

  // The aim as a yaw and a pitch (derived from the aim quaternion; setting one
  // keeps the other and drops any roll). The autopilots and the tests steer
  // with these.
  get aimYaw() {
    const f = _w.set(0, 0, -1).applyQuaternion(this.aimQ);
    return Math.atan2(-f.x, -f.z);
  }
  set aimYaw(v) {
    this.aimQ.setFromEuler(_e.set(this.aimPitch, v, 0, "YXZ"));
  }
  get aimPitch() {
    const f = _w.set(0, 0, -1).applyQuaternion(this.aimQ);
    return Math.asin(clamp(f.y, -1, 1));
  }
  set aimPitch(v) {
    this.aimQ.setFromEuler(_e.set(clamp(v, -1.5, 1.5), this.aimYaw, 0, "YXZ"));
  }

  // The aim straight along the nose, wings level (kept as it is when the nose
  // is nearly vertical).
  _levelAim() {
    const f = this.forward(_v);
    if (Math.abs(f.y) < 0.97) this.aimQ.setFromEuler(_e.set(Math.asin(clamp(f.y, -1, 1)), Math.atan2(-f.x, -f.z), 0, "YXZ"));
    else this.aimQ.copy(this.q);
  }

  forward(out) {
    return out.set(0, 0, -1).applyQuaternion(this.q);
  }
  up(out) {
    return out.set(0, 1, 0).applyQuaternion(this.q);
  }
  right(out) {
    return out.set(1, 0, 0).applyQuaternion(this.q);
  }

  get speed() {
    return this.vel.length();
  }

  get airborne() {
    return !this.onGround;
  }

  // (Round 8) Its lights: off while it stands parked, on from the moment it
  // starts rolling for takeoff (throttle up) and all through the flight, day
  // and night (brighter at night).
  get lightsActive() {
    return this.alive && (!this.onGround || (this.throttle > 0.02 && (this.occupied || this.puppet || this.isEnemyJet)));
  }

  seatPosition(out = new THREE.Vector3()) {
    const s = this.spec.seat;
    return out.set(s[0], s[1], s[2]).applyQuaternion(this.q).add(this.pos);
  }

  onEnter() {
    this._levelAim();
    this.camQ.copy(this.q);
    this.camView.copy(this.aimQ);
    this.freeLook = false;
    this.bothT = 0;
    this.lookYaw = this.lookPitch = 0;
    this.fireBlock = false;
  }

  onExit() {
    this.lock.target = null;
    this.lock.progress = 0;
    this.lock.locked = false;
    this.lock.salvo = false;
    this.lock.holding = false;
    this.lock.t = 0;
    this.lock.look = 0;
    this.lock.follow = null;
    this.lock.suppress = false;
    this.lock.auto = false;
    this.lock.autoSave = null;
    this.queued.length = 0;
    this.afterburner = false;
    this.abLatch = false; // (Round 17)
    this.freeLook = false;
    this.lookYaw = this.lookPitch = 0;
    if (this.orbit) this.orbit = null; // (Round 22)
    if (this.hoverOn && !this.onGround) this.hoverOn = false; // (Round 22: nobody at the controls: the F-35B falls out of the hover)
    this.manager.audio?.setJetEngine?.(0, false, 0, false);
  }

  // ---------- Aerodynamics ----------

  _aero(dt, stick, input) {
    const cfg = this.cfg;
    const maxSpeed = Math.max(60, cfg.maxSpeed);
    const vStall = Math.max(15, cfg.stallSpeed) * (this.stallMul ?? 1); // (Round 22: the F-14's sweep)
    const fwd = this.forward(_fwd);
    const up = this.up(_up);
    const right = this.right(_right);
    const speed = this.vel.length();
    const vF = this.vel.dot(fwd);
    // Angle of attack (nose above the flight path = positive).
    const aoa = Math.atan2(-this.vel.dot(up), Math.max(1, vF));
    let cl = CL_SLOPE * aoa;
    const clMax = CL_SLOPE * STALL_AOA;
    this.stalled = false;
    if (Math.abs(aoa) > STALL_AOA) {
      cl = Math.sign(aoa) * clMax * Math.max(0.25, 1 - (Math.abs(aoa) - STALL_AOA) * 3);
      this.stalled = !this.onGround && speed > 3;
    }
    if (!this.onGround && speed < vStall * 0.95) this.stalled = true;
    if (this.vtolLift > 0.3) this.stalled = false; // (Round 22: the F-35B's lift fan holds it up)
    // Lift: at the stall speed the best lift just holds the jet up. (On the
    // wheels only while the nose is raised for takeoff: a jet rolling out
    // after landing, or braking, dumps its lift.)
    const kL = G / (clMax * vStall * vStall);
    // (Open air brakes spoil some of the lift: the jet sinks faster, as a real one does.)
    // (Round 16) High up the air thins (js/solar-data.js): less lift and thrust, a ceiling about 1,500 up, far below space.
    // (The SR-71's thin air starts `ceiling` times as high.)
    const air = Math.max(0.02, airDensity(this.spec.ceiling ? 64 + (this.pos.y - 64) / this.spec.ceiling : this.pos.y, this.manager.world.dim || "overworld"));
    let lift = kL * cl * Math.max(0, vF) * Math.max(0, vF) * (1 - AIRBRAKE_LIFT_LOSS * this.airbrake) * air;
    if (this.onGround && !this._rot) lift = 0;
    if (this.spec.maxG) lift = Math.min(lift, this.spec.maxG * G); // (Round 22: a heavy transport's gentle load factor, the AC-130)
    const liftDir = _v.copy(up);
    if (speed > 1) {
      const vd = _w.copy(this.vel).divideScalar(speed);
      liftDir.addScaledVector(vd, -liftDir.dot(vd)).normalize();
    }
    const acc = _acc.set(0, 0, 0).addScaledVector(liftDir, lift);
    // Thrust grows with the square of the throttle, so the speed you settle
    // at is in proportion to it (50% throttle: half the speed); the
    // afterburner adds to it. On the wheels only part of the thrust gets the
    // jet rolling: a real ground roll of about a hundred blocks.
    // (Round 17: a pilot's afterburner much stronger, AB_THRUST_PILOT; the AI's as before.)
    const abAir = this.ai ? AB_THRUST : AB_THRUST_PILOT;
    const abLit = this.afterburner && !this.onGround;
    const ab = this.afterburner ? (this.onGround ? 1.55 : abAir) : 1;
    const thrust = (this.onGround ? THRUST_GROUND * (this.spec.groundThrust ?? 1) : THRUST_AIR) * cfg.accel * this.throttle * this.throttle * ab * air;
    acc.addScaledVector(fwd, thrust);
    if (this.vtolLift > 0) acc.y += G * this.vtolLift; // (Round 22: the lift fan, back from the hover)
    // Drag: top speed with the afterburner lit is the max speed setting
    // (Round 13: in the air, at least the fighter's own supersonic top; an
    // enemy fighter keeps its edge over that too, enemy-jets.js speedEdge).
    // Without it, 100% throttle settles at the max speed / sqrt(AB_THRUST).
    const top = abLit && this.spec.mach ? Math.max(maxSpeed, MACH1 * this.topMach * (this.speedEdge ?? 1)) : maxSpeed;
    const kD = ((THRUST_AIR * cfg.accel * (abLit ? abAir : AB_THRUST)) / (top * top)) * (this.dragMul ?? 1);
    // (Induced drag from the wings' lift only once airborne: on the takeoff
    // roll a raised nose would otherwise eat the speed it needs to lift off.)
    const induced = this.onGround ? 0 : 1.5 * cl * cl;
    const abOpen = this.onGround ? 0 : this.airbrake;
    const drag = kD * speed * speed * (1 + induced) * (this.onGround && this.brake ? 3.5 : 1 + AIRBRAKE_DRAG * abOpen) + AIRBRAKE_DECEL * abOpen;
    if (speed > 0.01) acc.addScaledVector(this.vel, -drag / speed);
    acc.y -= G;
    this.vel.addScaledVector(acc, dt);
    // Open air brakes also bite the airflow into line with the nose: the flight
    // path follows the nose around much faster, which is what lets a braking
    // jet turn so tight (not while stalled: the wings must still be flying).
    if (abOpen > 0.05 && !this.stalled && !this.onGround) {
      const sp = this.vel.length();
      if (sp > 8) {
        const ang = Math.acos(clamp(this.vel.dot(fwd) / sp, -1, 1));
        if (ang > 0.002) {
          const step = Math.min(ang, AIRBRAKE_ALIGN * abOpen * dt);
          const axis = _v.crossVectors(this.vel, fwd);
          if (axis.lengthSq() > 1e-8) this.vel.applyAxisAngle(axis.normalize(), step);
        }
      }
    }
    // Sideslip dies out (the fin weathervanes the jet into the airflow).
    const side = this.vel.dot(right);
    this.vel.addScaledVector(right, -side * Math.min(1, dt * 2.5));
    // Control rates: they need airspeed to work (and bite harder at speed, so
    // the wide turns at a thousand km/h stay flyable).
    // (Round 22: thrust vectoring keeps most of it slow and past the stall.)
    const tvc = !!this.spec.tvc;
    const authority = clamp(speed / (vStall * 1.4), tvc ? 0.8 : 0.15, 1) * (this.stalled && !tvc ? 0.5 : 1);
    const hi = 1 + 0.6 * clamp((speed - 110) / 190, 0, 1);
    const turn = cfg.turnRate * (this.turnMul ?? 1);
    const target = _w.set(stick.x * PITCH_RATE * turn * hi, stick.y * YAW_RATE * turn * hi, stick.z * ROLL_RATE * turn * (this.spec?.roll ?? 1)).multiplyScalar(authority);
    if (this.onGround) {
      target.z = 0; // no rolling on the runway
      target.y = stick.y * 0.5 * clamp(speed / 10, 0, 1); // nosewheel steering
      // Only the takeoff roll rotates the nose (throttle up, no brakes, at
      // speed); otherwise the nose stays on the wheels whatever the crosshair says.
      if (speed < vStall * 0.75 || this.throttle <= 0.45 || this.brake) target.x = 0;
      else target.x = Math.max(0, target.x);
    }
    // A stalled jet drops its nose.
    if (this.stalled && !this.freeLook && !tvc) target.x -= 0.6;
    // (Round 22) Thrust vectoring's flight control keeps the wing flying
    // (the pull eases off at the stall's angle of attack), unless the air
    // brakes are open (Space): then the nose goes where it is pulled, past
    // the stall (a cobra, a post-stall turn).
    if (tvc && !this.onGround && !this.brake && target.x > 0 && aoa > STALL_AOA * 0.8) target.x *= clamp((STALL_AOA - aoa) / (STALL_AOA * 0.2), 0, 1);
    // (The roll axis answers fastest: letting go of A/D stops the roll at once.)
    const kA = Math.min(1, dt * 7);
    const kR = Math.min(1, dt * 14);
    this.angVel.x += (target.x - this.angVel.x) * kA;
    this.angVel.y += (target.y - this.angVel.y) * kA;
    this.angVel.z += (target.z - this.angVel.z) * kR;
    // Turn by the body rates as a rotation about their axis: a quaternion, so
    // there is no gimbal lock and no limit on pitch or roll (full loops and
    // barrel rolls).
    const wx = this.angVel.x;
    const wy = -this.angVel.y;
    const wz = -this.angVel.z;
    const mag = Math.hypot(wx, wy, wz);
    if (mag > 1e-5) {
      _axis.set(wx / mag, wy / mag, wz / mag);
      this.q.multiply(_q.setFromAxisAngle(_axis, mag * dt)).normalize();
    }
    return { speed, aoa, vF };
  }

  // The air brakes open while Space is held (the panels / surfaces animate on the
  // ground too, where the wheel brakes do the braking) and close when it is let go.
  _updateAirbrake(dt, want) {
    if (want && !this._abWant) this.manager.audio?.playAirbrake?.(true);
    else if (!want && this._abWant && this.airbrake > 0.3) this.manager.audio?.playAirbrake?.(false);
    this._abWant = want;
    const rate = want ? 1 / AIRBRAKE_OPEN_TIME : -1 / AIRBRAKE_CLOSE_TIME;
    this.airbrake = clamp(this.airbrake + rate * dt, 0, 1);
  }

  // Flight assist: fly toward the aim (the crosshair), which is a quaternion
  // of its own (see update): the jet pitches and yaws toward it, and banks
  // into the turn when it is off to the side, rolling back to the aim's own
  // wings-level as the nose comes onto it. The bank is limited (MAX_BANK) and
  // flown by a damped controller (angle error minus roll rate), so the jet
  // never rolls past its bank limit in a turn and comes back to level without
  // tilting over the other way. An aim that has gone over the top (a loop)
  // pulls the jet through it. rollKey (A/D: -1/1) rolls the jet itself,
  // continuously.
  _assistStick(out, rollKey = 0) {
    const aq = this.aimQ;
    const aimF = _a[0].set(0, 0, -1).applyQuaternion(aq);
    const aimU = _a[1].set(0, 1, 0).applyQuaternion(aq);
    const local = _w.copy(aimF).applyQuaternion(_q2.copy(this.q).invert());
    const fwd = this.forward(_a[2]);
    const right = this.right(_a[3]);
    const up = this.up(_a[4]);
    const bank = Math.atan2(-right.dot(aimU), up.dot(aimU)); // + = right wing down, against the aim's own up
    let want = 0;
    if (local.z > 0.2) {
      // Aiming behind: bank toward that side and pull hard around; straight
      // behind and well above (or below) in the vertical plane it is a loop (or a
      // split-S); behind and level it is a hard banked turn, as ever.
      if (Math.abs(local.x) > 0.25 || Math.abs(local.y) < 0.5) {
        const side = local.x >= 0 ? 1 : -1;
        want = side * (this.spec.maxBank ?? MAX_BANK); // (Round 22: the AC-130 banks gently)
        out.set(Math.abs(bank) > 0.8 ? 1 : 0.3, side * 0.5, 0);
      } else {
        out.set(local.y >= -0.05 ? 1 : -1, 0, 0);
      }
    } else {
      // Bank toward the aim's heading (none when flying straight up or down,
      // where the heading means nothing).
      const fH = _v.copy(fwd).addScaledVector(aimU, -fwd.dot(aimU));
      const level = clamp((0.97 - Math.abs(fwd.dot(aimU))) / 0.25, 0, 1);
      if (level > 0 && fH.lengthSq() > 1e-6) {
        fH.normalize();
        const dyaw = Math.atan2(aimU.dot(_a[5].crossVectors(fH, aimF)), fH.dot(aimF));
        const mb = this.spec.maxBank ?? MAX_BANK;
        want = clamp(-dyaw * 3, -mb, mb) * level;
      }
      out.set(clamp(local.y * 3.2, -1, 1), clamp(local.x * 1.5, -1, 1), 0);
    }
    if (rollKey) {
      out.z = rollKey;
      return out;
    }
    let err = want - bank;
    err = Math.atan2(Math.sin(err), Math.cos(err));
    const rate = ROLL_GAIN * err - ROLL_DAMP * this.angVel.z;
    out.z = clamp(rate / (ROLL_RATE * Math.max(0.3, this.cfg.turnRate) * (this.spec?.roll ?? 1)), -1, 1);
    return out;
  }

  update(dt, input) {
    super.update(dt, input);
    this.time += dt;
    if (!this.alive) {
      this._updateMissiles(dt);
      this._updateFlares(dt);
      this._updateWreck(dt);
      this._updateLaser(dt, false); // (Round 20)
      return;
    }
    // Held in a UFO's tractor beam: no flying, drawn along by the beam (it sets `vel`).
    if (this.beamHeld > 0) {
      this.beamHeld -= dt;
      this.afterburner = false;
      this.throttle = Math.max(0, this.throttle - dt);
      this.q.multiply(_q.setFromAxisAngle(Z, 0.9 * dt)).normalize();
      this.angVel.set(0, 0, 0);
      this.pos.addScaledVector(this.vel, dt);
      this._updateMissiles(dt);
      this._updateFlares(dt);
      this._place();
      this._updateLaser(dt, false); // (Round 20)
      this.model.setThrottle(this.throttle, false, this.time);
      return;
    }
    const cfg = this.cfg;
    const stick = _stick.set(0, 0, 0);
    this.brake = false;
    this.reversing = false;
    this._laserWant = false; // (Round 20: _weapons says, each frame; Round 21: and a click)
    this._laserPress = false;
    if (input) {
      const k = input.keys;
      const sens = 0.0022 * (this.manager.mouseSensitivity ?? 0.6);
      const inv = this.manager.invertY ? -1 : 1;
      const wKey = k.has("KeyW");
      const sKey = k.has("KeyS");
      if (wKey) this.throttle = Math.min(1, this.throttle + dt * 0.6);
      if (sKey) this.throttle = Math.max(0, this.throttle - dt * 0.6);
      // Parked or taxiing with the throttle at 0%: S backs the jet up, slowly.
      this.reversing = sKey && !wKey && this.onGround && this.throttle <= 0.001;
      const shift = k.has("ShiftLeft") || k.has("ShiftRight");
      // (Round 17) A double tap of Shift latches the afterburner on (another
      // double tap, or S, lets it go); held, it is on as before.
      const canAB = this.spec.ab !== false;
      if (canAB && (input.pressed.has("ShiftLeft") || input.pressed.has("ShiftRight"))) {
        if (this.time - this._shiftAt < AB_DOUBLE_TAP) {
          this._shiftAt = -9;
          this.setAbLatch(!this.abLatch);
        } else this._shiftAt = this.time;
      }
      if (this.abLatch && (sKey || !canAB)) this.setAbLatch(false);
      const wasAB = this.afterburner;
      this.afterburner = (shift || this.abLatch) && canAB && (!this.onGround || this.throttle > 0.5);
      if (this.afterburner) this.throttle = 1;
      if (this.afterburner && !wasAB && !this.spec.prop) this.manager.audio?.playAfterburner?.(true); // (Round 22: not the P-51's war emergency power)
      this.brake = k.has("Space");
      // Free look: both mouse buttons freeze the controls (the jet holds its
      // attitude) and the mouse looks around; letting go flies on from there.
      const both = !!input.buttons[0] && !!input.buttons[2];
      this.bothT = both ? this.bothT + dt : 0;
      const wasFree = this.freeLook;
      // (A left click that cancelled a missile lock doesn't start free look: both
      // buttons must be let go first.)
      if (!both) this.lookBlock = false;
      if (this.bothT > LOOK_DELAY && !this.lookBlock) this.freeLook = true;
      else if (!both) this.freeLook = false;
      if (this.freeLook && !wasFree) this._startFreeLook();
      if (!this.freeLook && wasFree) this._endFreeLook();
      if (this.fireBlock && !input.buttons[0]) this.fireBlock = false;
      // While a missile lock is being held on a target the camera looks at
      // it, but the jet is flown exactly as always: the mouse still steers
      // (a ring on the HUD shows where), and every key works. The same goes
      // for following a launched missile: see _updateLock.
      if (this.freeLook) {
        this.lookYaw -= input.dx * sens;
        this.lookPitch = clamp(this.lookPitch - input.dy * sens * inv, -1.5, 1.5);
        this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw));
      } else {
        const rollKey = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
        if (cfg.assist) {
          // The mouse turns the aim about its own axes (so it can go over the top).
          this.aimQ.multiply(_q.setFromAxisAngle(Y, -input.dx * sens));
          this.aimQ.multiply(_q.setFromAxisAngle(X, -input.dy * sens * inv));
          // For the first few seconds after the wheels leave a runway the
          // assist holds a gentle climb so the jet doesn't settle back. It is a
          // takeoff aid only: it never acts in normal flight or on landing.
          if (!this.onGround && this.sinceLiftoff < 3 && this.vel.y > -2 && this.speed < cfg.stallSpeed * 1.7 && this.aimPitch < 0.26) this.aimPitch = 0.26;
          // The aim levels its own roll out (the jet follows it back to wings level).
          const af = _a[0].set(0, 0, -1).applyQuaternion(this.aimQ);
          if (Math.abs(af.y) < 0.985) {
            const ar = _a[1].set(1, 0, 0).applyQuaternion(this.aimQ);
            this.aimQ.multiply(_q.setFromAxisAngle(Z, -AIM_LEVEL * ar.y * dt));
          }
          this.aimQ.normalize();
          this._assistStick(stick, this.onGround ? 0 : rollKey);
          // Assist also rotates for takeoff once there's flying speed.
          if (this.onGround && this.throttle > 0.5 && this.vel.length() > cfg.stallSpeed * ROTATE_SPEED) stick.x = Math.max(stick.x, 0.6);
        } else {
          // Direct stick: mouse up/down pitches, left/right rolls.
          this._manualIn.x += (clamp(-input.dy * sens * inv * 12, -1, 1) - this._manualIn.x) * Math.min(1, dt * 12);
          this._manualIn.y += (clamp(input.dx * sens * 12, -1, 1) - this._manualIn.y) * Math.min(1, dt * 12);
          stick.set(this._manualIn.x, 0, this._manualIn.y);
          if (rollKey) stick.z = rollKey;
        }
        if (k.has("KeyQ")) stick.y = -1;
        if (k.has("KeyE")) stick.y = 1;
        if (this.onGround && !cfg.assist) stick.y += stick.z * 0.5;
      }
      this._weapons(dt, input);
    } else if (this.ai) {
      this._autopilot(dt, stick);
    } else if (this.onGround) {
      this.throttle = Math.max(0, this.throttle - dt);
      this.brake = true;
    } else {
      // Nobody at the controls (the pilot ejected): the engines spool down
      // and the nose drops until it hits the ground.
      this.throttle = Math.max(0, this.throttle - dt * 0.25);
      stick.set(-0.25, 0, clamp(this.right(new THREE.Vector3()).y * 2, -1, 1) * 0.3);
      if (this.pos.distanceTo(this.manager.player.position) > 2500) this._crash("crash");
    }
    if (!input) {
      this.cannonT = Math.max(0, this.cannonT - dt);
      this.missileT = Math.max(0, this.missileT - dt);
      this.superT = Math.max(0, this.superT - dt); // (Round 17)
      this.miniT = Math.max(0, this.miniT - dt); // (Round 20)
    }
    this.stickX = stick.x;
    // The cannon cools all the time (firing heats it faster than that).
    this.heat = Math.max(0, this.heat - HEAT_COOL * dt);
    if (this.jammed && this.heat < HEAT_RESUME) this.jammed = false;
    this._updateAirbrake(dt, !!input && this.brake && !this.hoverOn && !this.orbit);
    // (Round 22) The F-35B's hover and the AC-130's orbit fly it themselves; the F-14's sweep.
    const aero = PF.fly(this, dt, stick, input) || this._aero(dt, stick, input);
    this.rollAcc = this.rollAcc * Math.exp(-dt / ROLL_EVADE_WINDOW) + (this.onGround ? 0 : this.angVel.z * dt);
    this.rollEvadeT = Math.max(0, this.rollEvadeT - dt);
    const wasGround = this.onGround;
    this._groundAndCrash(dt, aero);
    if (!this.alive) return;
    if (this.onGround && !wasGround) this._touchdown();
    if (!this.onGround && wasGround && this.occupied && !this.isEnemyJet) this._takeoffPending = true;
    this.sinceLiftoff = this.onGround ? 0 : wasGround ? 0.0001 : this.sinceLiftoff > 0 ? this.sinceLiftoff + dt : 99;
    // A takeoff counts once the jet is really flying (a second up, past the
    // stall), not when it rolls off a step or a pad's edge and drops back.
    if (this.onGround) this._takeoffPending = false;
    else if (this._takeoffPending && this.sinceLiftoff > 1 && this.speed > cfg.stallSpeed) {
      this._takeoffPending = false;
      if (this.occupied) this.manager.onTakeoff?.(this);
    }
    if (this.onGround) this.rolled += Math.hypot(this.vel.x, this.vel.z) * dt;
    else this.rolled = 0;
    this.pos.addScaledVector(this.vel, dt);
    this._updateMissiles(dt);
    this._updateFlares(dt);
    this._updateQueue(dt);
    this._updateWarning(dt, !!input);
    this.incoming = Math.max(0, this.incoming - dt);
    this._place();
    this._updateLaser(dt, !!input && this._laserWant, !!input && this._laserPress); // (Round 20: from the nose where it is now)
    if (!this.isEnemyJet) {
      this._rearm(dt); // (Round 20: the mini-nukes)
      if (this.bombsMax || this.rocketsMax) PF.rearm(this, dt); // (Round 22: bombs and rockets)
    }
    this._effects(dt, aero);
    this.model.setThrottle(this.throttle, this.afterburner, this.time);
    this.model.setLights(this.time, this.manager.night ?? 0, this.lightsActive);
    // (Round 16) The SR-71's hot skin and heat shimmer past Mach 2.
    this.model.setHeat?.(clamp((this.speed / MACH1 - 2) / 1.1, 0, 1), this.time);
    this.model.update?.(PF.modelState(this), dt); // (Round 22: props, wings, nozzles, doors, the tail-down sit)
    // Control surfaces follow the stick (ailerons roll, elevators pitch,
    // rudders yaw), smoothed like a real hydraulic actuator.
    const sf = Math.min(1, dt * 10);
    this.surf.pitch += (clamp(stick.x, -1, 1) - this.surf.pitch) * sf;
    this.surf.roll += (clamp(stick.z, -1, 1) - this.surf.roll) * sf;
    this.surf.yaw += (clamp(stick.y, -1, 1) - this.surf.yaw) * sf;
    this.model.setControls?.(this.surf.pitch, this.surf.roll, this.surf.yaw, this.airbrake);
    // The gear: down on the ground and low and slow (landing), folded away otherwise.
    const agl = this.pos.y - this.gearH - this.manager.groundBelow(this.pos.x, this.pos.y - this.gearH, this.pos.z);
    const wantGear = this.onGround || this.hoverOn || (agl < 30 && this.speed < this.cfg.stallSpeed * 3) ? 1 : 0;
    this.gearT += clamp(wantGear - this.gearT, -dt * 1.1, dt * 1.1);
    this.model.setGear(this.gearT);
    if (input) this.manager.audio?.setJetEngine?.(this.throttle, this.afterburner, this.speed, true, this.spec.prop || this.spec.engine || "jet"); // (Round 22: props, the A-10's fans)
    this._updateView(dt);
  }

  // (Round 17) Latches the afterburner on or lets it go (with a word on the HUD).
  setAbLatch(on) {
    on = !!on && this.spec.ab !== false;
    if (on === this.abLatch) return;
    this.abLatch = on;
    if (this === this.manager.active) this.manager.onMessage?.(on ? "AFTERBURNER LATCHED (double tap Shift, or S, to let it go)" : "Afterburner off");
    if (!on) this.manager.audio?.playAfterburner?.(false);
  }

  // Free look begins: no weapon fires from the press that started it.
  _startFreeLook() {
    const lock = this.lock;
    // (Round 17) An auto aim lock (or one building) goes on through a free
    // look: it holds while the view stays on the target (_autoLock's view
    // includes the camera's). A held lock is dropped, as before.
    const alive = (t) => t && this._targetAlive(t);
    const keep = !this.autoAim ? null : alive(lock.autoSave?.target) ? lock.autoSave : lock.auto && !lock.holding && alive(lock.target) ? { target: lock.target, t: lock.t, locked: lock.locked } : null;
    lock.holding = false;
    lock.target = null;
    lock.progress = 0;
    lock.locked = false;
    lock.salvo = false;
    lock.t = 0;
    lock.follow = null;
    lock.suppress = true;
    this.fireBlock = true;
    this.angVel.set(0, 0, 0); // the attitude is held from this moment
    // (Round 8) The look starts from where the camera looks now (the
    // crosshair's direction, or a locked target), relative to the jet: no
    // snap back to straight ahead.
    _e.setFromQuaternion(_q.copy(this.q).invert().multiply(this.camView), "YXZ");
    this.lookPitch = clamp(_e.x, -1.5, 1.5);
    this.lookYaw = _e.y;
    this.lookRoll = _e.z;
    lock.look = 0;
    if (keep) {
      lock.auto = true;
      lock.autoSave = null;
      lock.target = keep.target;
      lock.t = keep.t;
      lock.locked = keep.locked;
      lock.out = 0;
      lock.progress = keep.locked ? 1 : Math.min(1, keep.t / AUTO_LOCK_TIME);
    }
  }

  // Free look ends: the aim is where the nose points, wings level, and the
  // camera comes back smoothly.
  _endFreeLook() {
    this._levelAim();
    this.camSmooth = 0.6;
  }

  // The camera's orientation: the aim (assist) or the lagging attitude
  // (manual), turned to the locked target, or looking around freely.
  _updateView(dt) {
    const cfg = this.cfg;
    this.camQ.slerp(this.q, Math.min(1, dt * 4));
    if (!cfg.assist && !this.freeLook) {
      // (Direct stick: the aim just follows the nose.)
      this._levelAim();
    }
    let target;
    if (this.freeLook || Math.abs(this.lookYaw) + Math.abs(this.lookPitch) > 0.01) {
      target = _q2.copy(this.q).multiply(_q.setFromEuler(_e.set(this.lookPitch, this.lookYaw, this.lookRoll || 0, "YXZ")));
      if (!this.freeLook) {
        const d = Math.exp(-dt * 7);
        this.lookYaw *= d;
        this.lookPitch *= d;
        this.lookRoll = (this.lookRoll || 0) * d;
      } else this.lookRoll = (this.lookRoll || 0) * Math.exp(-dt * 1.5); // (the camera's roll eases onto the jet's)
    } else {
      target = _q2.copy(cfg.assist ? this.aimQ : this.camQ);
    }
    const look = this.lock.look;
    if (look > 0.001) {
      const tq = _q.setFromEuler(_e.set(this.lock.lookPitch, this.lock.lookYaw, 0, "YXZ"));
      target.slerp(tq, look);
    }
    this.camSmooth = Math.max(0, this.camSmooth - dt);
    this.camView.slerp(target, Math.min(1, dt * (this.freeLook ? 40 : this.camSmooth > 0 ? 7 : 60)));
    const f = _v.set(0, 0, -1).applyQuaternion(this.camView);
    this.camYaw = Math.atan2(-f.x, -f.z);
    this.camPitch = Math.asin(clamp(f.y, -1, 1));
  }

  // Touching down: tyre smoke, a chirp.
  _touchdown() {
    const fx = this.manager.effects;
    const c = this._dust || (this._dust = [new THREE.Color(0.75, 0.74, 0.72), new THREE.Color(0.9, 0.9, 0.9)]);
    const right = this.right(new THREE.Vector3());
    const fwd = this.forward(new THREE.Vector3());
    for (const sx of [-1.6, 1.6]) {
      const at = this.pos.clone().addScaledVector(right, sx).addScaledVector(fwd, 2.0);
      at.y -= this.gearH;
      for (let i = 0; i < 8; i++) fx.smoke.spawn({ x: at.x, y: at.y + 0.1, z: at.z, vx: this.vel.x * 0.1 + (Math.random() - 0.5) * 3, vy: 0.6 + Math.random(), vz: this.vel.z * 0.1 + (Math.random() - 0.5) * 3, life: 1.2, size0: 0.5, size1: 2.2, color0: c[0], color1: c[1], alpha: 0.5, drag: 1.5 });
    }
  }

  // Visual extras per frame: tyre smoke when braking hard, wingtip vapour in
  // tight turns, a plume of engine haze.
  // ---------- (Round 20) The nose laser (Round 21: bursts, aim assist) ----------

  // Where the beam leaves the jet: just under the nose (written into `out`).
  laserOrigin(out = new THREE.Vector3()) {
    if (this.spec.sideLaser) return out.set(-2.2, -0.2, -6.4).applyQuaternion(this.q).add(this.pos); // (Round 22: the AC-130's, out of the left side)
    const m = LASER_MOUNT[this.spec.id] || LASER_MOUNT.f22;
    return out.set(0, m[1], -m[0]).applyQuaternion(this.q).add(this.pos);
  }

  // One frame of the laser: `want` (the right button held, or clicked: see
  // _weapons) fires a burst once it is charged; `pressed` (a click this
  // frame) a moment before it is charged is kept for then. The recharge,
  // the aim assist's pick (the HUD's cue), the burst being drawn.
  _updateLaser(dt, want, pressed = false) {
    this.laserT = Math.max(0, this.laserT - dt);
    const armed = this.alive && this.weapon === "laser";
    if (!armed) this._laserQueued = false;
    else if (pressed) this._laserQueued = this.laserT <= LASER_QUEUE;
    // (Only for our own pilot's HUD: the target the burst would bend to.)
    this.laserAim = armed && this === this.manager.active && !this.isEnemyJet ? this._laserAssist(this.laserOrigin(_lp), this._laserFwd(_ld)) : null;
    if (armed && (want || this._laserQueued) && this.laserT <= 0) {
      this._laserQueued = false;
      this._fireLaser();
    }
    this._drawLaser(dt);
  }

  // One burst: its direction (the nose's, bent by the aim assist), the bolt
  // that does the damage (unseen: the beam drawn is the burst; a bolt as
  // the cannon's, so it hits what the cannon hits, is sent to the other
  // players, and a UFO sees it coming), the flash and the zap.
  _fireLaser() {
    const mgr = this.manager;
    const L = JET_LASER;
    const from = this.laserOrigin(new THREE.Vector3());
    const fwd = this._laserFwd(new THREE.Vector3());
    const a = this._laserAssist(from, fwd);
    const dir = a ? a.dir : fwd;
    this.laserT = L.burst + L.recharge;
    this.laserBursts++;
    const shot = { t: 0, origin: from, dir, hitDist: null, hitKind: null, serial: 0, assisted: !!a, target: a?.ref ?? null, flared: false, remote: false };
    // (In the jet's own frame: what the other players' copies draw it along.)
    this._laserLocal = (this._laserLocal || new THREE.Vector3()).copy(dir).applyQuaternion(_lq.copy(this.q).invert());
    this.laserShot = shot;
    if (mgr.lasers) {
      const b = mgr.lasers.fire({ from, dir, color: LASER_C, speed: L.speed, damage: L.damage * (this.cannonScale ?? 1), owner: this.cannonOwner || "jet", source: this, range: L.range, radius: 0.012, length: 2, scorch: false, sound: false, onHit: (bolt, hit, point) => this._laserStruck(shot, bolt, hit, point) });
      shot.serial = b.serial;
    }
    this._laserFlash(from);
    this._sound(() => mgr.audio?.playJetLaserZap?.());
  }

  // (Round 22) Where the laser points: along the nose (the AC-130's: the gunner's aim, out of the left side).
  _laserFwd(out) {
    return this.spec.sideLaser ? PF.gunnerDir(this, out) : this.forward(out);
  }

  // The flash at the emitter as a burst leaves it.
  _laserFlash(from) {
    const fx = this.manager.effects;
    if (!fx?.glow) return;
    fx.glow.spawn({ x: from.x, y: from.y, z: from.z, vx: this.vel.x, vy: this.vel.y, vz: this.vel.z, life: 0.12, size0: 4.2, size1: 0.8, color0: LASER_CORE, alpha: 1 });
    fx.glow.spawn({ x: from.x, y: from.y, z: from.z, vx: this.vel.x, vy: this.vel.y, vz: this.vel.z, life: 0.22, size0: 2.4, size1: 6, color0: LASER_GLOW, alpha: 0.6 });
  }

  // Our burst's bolt struck (js/lasers.js onHit): the beam ends there; on a
  // block it burns a small hole (ours only: the blocks reach the other
  // players as edits).
  _laserStruck(shot, bolt, hit, point) {
    if (bolt.serial !== shot.serial) return;
    shot.hitDist = point.distanceTo(shot.origin);
    shot.hitKind = hit.block ? "block" : "target";
    const fx = this.manager.effects;
    if (!hit.block || this.puppet || !fx?._carve) return;
    const mgr = this.manager;
    const at = _lb.copy(point).addScaledVector(shot.dir, 0.6);
    const id0 = mgr.world.getBlock(hit.block.block[0], hit.block.block[1], hit.block.block[2]);
    const removed = fx._carve(at, JET_LASER.burnR);
    if (removed.length) fx.floodInto?.(removed);
    this.laserBurnt = (this.laserBurnt || 0) + removed.length / 4;
    // Molten bits flying out.
    if (fx.debris && removed.length) {
      const rgb = mgr.world.blockColors?.[removed[3] ?? id0] || [0.4, 0.36, 0.32];
      const c = this._burnC || (this._burnC = new THREE.Color());
      c.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      const d = shot.dir;
      for (let i = 0; i < 6; i++) fx.debris.spawn(at.x, at.y, at.z, -d.x * 7 + (Math.random() - 0.5) * 7, 4 + Math.random() * 5, -d.z * 7 + (Math.random() - 0.5) * 7, 0.2 + Math.random() * 0.15, c, 1.2);
    }
  }

  // (Round 21) What the aim assist may pick: UFOs, the enemy aircraft and
  // ground vehicles (gunships too), and whatever `vehicles.aimTargets`'
  // providers give (a boss's weak points). Never another player or their
  // vehicle. Each: { pos, vel, radius, ref, kind, name }.
  _aimTargets() {
    const mgr = this.manager;
    const list = [];
    for (const u of mgr.ufos?.ufos ?? []) {
      if (u.falling || u.state === "gone" || u.state === "leave" || u.captured) continue;
      list.push({ pos: u.pos, vel: u.vel, radius: u.radius, ref: u, kind: "ufo" });
    }
    for (const v of mgr.vehicles) {
      if (v === this || !v.alive || (v.puppet && v.netOcc)) continue; // (another player's: never)
      if (v.isEnemyJet || v.isEnemyGround) list.push({ pos: v.pos, vel: v.vel, radius: v.hitRadius ?? v.radius ?? 5, ref: v, kind: v.isEnemyJet ? "jet" : "vehicle" });
    }
    for (const fn of mgr.aimTargets ?? []) {
      let got = null;
      try {
        got = fn(this);
      } catch (err) {
        if (!fn._aimWarned) console.warn("an aim target provider failed:", err);
        fn._aimWarned = true;
      }
      if (got) for (const t of got) if (t?.pos && !t.player && !t.friendly) list.push({ radius: 4, kind: "other", ...t });
    }
    return list;
  }

  // (Round 21) The aim assist: the target nearest the nose within the cone
  // (JET_LASER.cone near, coneFar at the full range; to the target's edge),
  // and the burst's direction bent toward where it will be when the bolt
  // gets there (its own velocity: the bolt doesn't carry the jet's), by at
  // most the cone. Null: nothing there (the burst goes along the nose).
  _laserAssist(from, fwd) {
    if (this.cfg.aimAssist === false) return null;
    const L = JET_LASER;
    let best = null;
    let bestScore = Infinity;
    const P = _la[0];
    const D = _la[1];
    for (const t of this._aimTargets()) {
      D.copy(t.pos).sub(from);
      let dist = D.length();
      if (dist < 15 || dist > L.range + (t.radius || 0)) continue;
      // Lead: where it will be when the bolt gets there (a few passes).
      P.copy(t.pos);
      if (t.vel) {
        let tt = dist / L.speed;
        for (let i = 0; i < 3; i++) {
          P.copy(t.pos).addScaledVector(t.vel, tt);
          tt = P.distanceTo(from) / L.speed;
        }
      }
      D.copy(P).sub(from);
      dist = D.length();
      if (dist < 1e-3) continue;
      const ang = D.angleTo(fwd);
      const cone = laserCone(dist);
      const edge = ang - Math.atan2((t.radius || 0) * 0.8, dist);
      if (edge > cone) continue;
      const score = Math.max(0, edge) + (dist / L.range) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = { t, pos: P.clone(), dist, ang, cone };
      }
    }
    if (!best) return null;
    const aim = _la[2].copy(best.pos).sub(from).normalize();
    const bend = Math.min(best.ang, best.cone);
    const axis = _la[3].crossVectors(fwd, aim);
    const dir = axis.lengthSq() > 1e-12 ? fwd.clone().applyAxisAngle(axis.normalize(), bend) : aim.clone();
    const r = best.t.ref;
    const name = best.t.name || (best.t.kind === "ufo" ? (r?.boss ? String(r.bossName || "BOSS").toUpperCase() : "UFO") : r?.isEnemyJet ? "BANDIT" : groundName(r) || "TARGET");
    return { dir, pos: best.pos, target: best.t.pos.clone(), ref: r ?? null, radius: best.t.radius || 0, dist: best.dist, ang: best.ang, bend, name };
  }

  // The burst drawn (ours, or another player's copy): a white-hot core in a
  // blue glow from the emitter along its line, out as far as its bolt got
  // (the bolt's speed), to where it struck (or the first block, UFO or
  // aircraft on the line: it strikes there next); after BURST s its tail
  // leaves the nose and follows the head. A flare, sparks and smoke where it
  // strikes.
  _drawLaser(dt) {
    const s = this.laserShot;
    const L = JET_LASER;
    const mgr = this.manager;
    if (!s || !this.alive) {
      this.laserShot = null;
      this.laserOn = false;
      this.laserHit = null;
      if (this._beam) this._beam.group.visible = false;
      return;
    }
    s.t += dt;
    const on = s.t <= L.burst;
    this.laserOn = on;
    const dir = s.dir;
    let head = Math.min(L.range, L.speed * s.t);
    let kind = s.hitKind;
    if (s.hitDist !== null) head = Math.min(head, s.hitDist);
    else {
      kind = null;
      const wh = mgr.world.raycast(s.origin, dir, head, { solidOnly: true });
      if (wh) {
        head = wh.distance;
        kind = "block";
      }
      const uh = mgr.ufos?.raycast(s.origin, dir, head);
      if (uh) {
        head = uh.distance;
        kind = "ufo";
      }
      const vh = mgr.raycast?.(s.origin, dir, head, this);
      if (vh) {
        head = vh.distance;
        kind = "vehicle";
      }
    }
    const tail = on ? this.laserOrigin(_lp) : _lp.copy(s.origin).addScaledVector(dir, L.speed * (s.t - L.burst));
    const end = _le.copy(s.origin).addScaledVector(dir, head);
    const seg = _lb.copy(end).sub(tail);
    const len = seg.dot(dir);
    if (len < 0.5) {
      // (All of it gone past the end, or the jet flew past where it struck.)
      this.laserShot = null;
      this.laserOn = false;
      this.laserHit = null;
      if (this._beam) this._beam.group.visible = false;
      return;
    }
    let b = this._beam;
    if (!b) b = this._beam = makeLaserBeam(mgr.scene);
    // (Brightest and widest as it leaves, thinner after, fading once it's off the nose.)
    const flash = Math.max(0, 1 - s.t / 0.06);
    const fade = on ? 1 : Math.max(0.15, 1 - (s.t - L.burst) / 0.3);
    const flick = 0.9 + 0.2 * Math.random();
    const w = (1 + 0.8 * flash) * flick;
    b.group.visible = true;
    b.group.position.copy(tail);
    b.group.quaternion.setFromUnitVectors(Z, seg.normalize());
    const l = tail.distanceTo(end);
    b.core.scale.set(0.075 * w, 0.075 * w, l);
    b.halo.scale.set(0.24 * w, 0.24 * w, l);
    b.haze.scale.set(0.6 * w, 0.6 * w, l);
    b.core.material.opacity = fade;
    b.halo.material.opacity = 0.75 * fade;
    b.haze.material.opacity = (0.16 + 0.14 * flash) * fade;
    this.laserHit = { point: end.clone(), kind, dist: head, from: tail.clone(), dir: dir.clone(), assisted: s.assisted };
    const fx = mgr.effects;
    if (!fx?.glow) return;
    if (on) fx.glow.spawn({ x: tail.x, y: tail.y, z: tail.z, vx: this.vel.x, vy: this.vel.y, vz: this.vel.z, life: 0.05, size0: 1.6 * flick, size1: 0.6, color0: LASER_C, alpha: 0.95 });
    // Where it strikes (once it gets there): a flare, a burst of sparks,
    // smoke, the crack; then sparks while the beam is on it.
    if (!kind || L.speed * s.t < head) return;
    const q = effectsQuality.scale;
    const back = _lb.copy(end).addScaledVector(dir, -0.25);
    const first = !s.flared;
    s.flared = true;
    fx.glow.spawn({ x: back.x, y: back.y, z: back.z, life: first ? 0.16 : 0.06, size0: (first ? 5.5 : 2.4) * flick, size1: 0.8, color0: LASER_CORE, alpha: 1 });
    const n = Math.max(1, Math.round((first ? 12 : 2) * q));
    for (let i = 0; i < n; i++) {
      const r = () => Math.random() * 2 - 1;
      const k = 4 + Math.random() * 12;
      fx.glow.spawn({ x: back.x, y: back.y, z: back.z, vx: -dir.x * k + r() * 9, vy: -dir.y * k + r() * 9 + 3, vz: -dir.z * k + r() * 9, life: 0.2 + Math.random() * 0.35, size0: 0.26, size1: 0.04, color0: i % 2 ? LASER_C : SPARK_C, alpha: 1, drag: 1.5, gravity: 0.9 });
    }
    // (The crack on a block is the bolt's own, js/lasers.js.)
    if (first && fx.smoke) for (let i = 0; i < Math.max(1, Math.round(3 * q)); i++) fx.smoke.spawn({ x: back.x, y: back.y, z: back.z, vx: (Math.random() - 0.5) * 2, vy: 1.5, vz: (Math.random() - 0.5) * 2, life: 1.4, size0: 0.6, size1: 2.8, color0: LASER_SMOKE0, color1: LASER_SMOKE1, alpha: 0.45, drag: 1 });
  }

  // Online: each burst goes with the jet's state (`lz`: the count and its
  // direction in the jet's own frame, a string so it isn't blended between
  // two states); another player's copy draws it along that (the aim
  // assist's bend too) from its own nose, and its bolt arrives as any bolt.
  netState(s) {
    PF.netState(this, s); // (Round 22: the sweep, the nozzle, the stores)
    const d = this._laserLocal;
    if (this.laserBursts > 0 && d) s.lz = `${this.laserBursts % 1000}:${d.x.toFixed(3)}:${d.y.toFixed(3)}:${d.z.toFixed(3)}`;
  }

  netJet(st, dt) {
    // (Round 22) The moving parts (props, wings, nozzles, doors, stores).
    if (st) PF.netRead(this, st);
    this.model.update?.(PF.modelState(this), dt);
    if (st) {
      const lz = typeof st.lz === "string" ? st.lz : null;
      if (!this._netSeen) {
        // (A burst from before we saw this jet isn't drawn.)
        this._netSeen = true;
        this._netLz = lz;
      } else if (lz !== this._netLz) {
        this._netLz = lz;
        const a = lz ? lz.split(":").map(Number) : null;
        if (a && a.length === 4 && a.every(Number.isFinite) && this.alive) {
          const dir = new THREE.Vector3(a[1], a[2], a[3]);
          if (dir.lengthSq() > 0.5) {
            dir.normalize().applyQuaternion(this.q);
            this.laserShot = { t: 0, origin: this.laserOrigin(new THREE.Vector3()), dir, hitDist: null, hitKind: null, serial: 0, assisted: false, target: null, flared: false, remote: true };
            this.laserBursts++;
            this._laserFlash(this.laserShot.origin);
            this._sound(() => this.manager.audio?.playJetLaserZap?.());
          }
        }
      }
    }
    this._drawLaser(dt);
  }

  _effects(dt, aero) {
    const fx = this.manager.effects;
    this._fxT = (this._fxT || 0) - dt;
    if (this._fxT > 0) return;
    this._fxT = 0.05 / Math.max(0.4, effectsQuality.scale);
    const right = this.right(_v);
    const fwd = this.forward(_w);
    if (this.onGround && this.brake && this.speed > 12) {
      const c = this._dust || (this._dust = [new THREE.Color(0.75, 0.74, 0.72), new THREE.Color(0.9, 0.9, 0.9)]);
      for (const sx of [-1.6, 1.6]) {
        const at = this.pos.clone().addScaledVector(right, sx).addScaledVector(fwd, 2.0);
        fx.smoke.spawn({ x: at.x, y: at.y - this.gearH + 0.1, z: at.z, vx: (Math.random() - 0.5), vy: 0.5, vz: (Math.random() - 0.5), life: 0.8, size0: 0.35, size1: 1.4, color0: c[0], color1: c[1], alpha: 0.4, drag: 1.5 });
      }
    }
    // Vapour off the wingtips when pulling hard at speed.
    const g = Math.abs(this.angVel.x) * this.speed;
    if (!this.onGround && this.speed > 60 && g > 55) {
      const c = this._vapor || (this._vapor = [new THREE.Color(0.95, 0.95, 1), new THREE.Color(1, 1, 1)]);
      for (const sx of [-6.4, 6.4]) {
        const at = this.pos.clone().addScaledVector(right, sx).addScaledVector(fwd, 2.4);
        fx.smoke.spawn({ x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, life: 1.6, size0: 0.4, size1: 1.6, color0: c[0], color1: c[1], alpha: 0.4, drag: 0.6 });
      }
    }
    // Hot haze behind the nozzles under afterburner.
    if (this.afterburner) {
      const c = this._haze || (this._haze = new THREE.Color(1.6, 1.0, 0.6));
      // (Round 17: a longer, bigger plume of it, behind the nozzles: it was
      // put ahead of the nose, so it flashed through the jet at speed.)
      for (const sx of [-0.62, 0.62]) {
        const at = this.pos.clone().addScaledVector(right, sx).addScaledVector(fwd, -(8.2 + Math.random() * 7));
        fx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: 0.2, size0: 1.6, size1: 0.3, color0: c, alpha: 0.5 });
      }
    }
  }

  // Where the wheels meet the ground: the ground's height under the nose
  // wheel and each main wheel (measured along the level heading), from which
  // the ground's slope and tilt follow, and where the jet's centre sits.
  _contacts(yaw) {
    const mgr = this.manager;
    const lay = GEAR_LAYOUT[this.jetType] || GEAR_LAYOUT.f22;
    const hx = -Math.sin(yaw);
    const hz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const ref = this.pos.y + 3;
    const at = (f, s) => {
      const x = this.pos.x + hx * f + rx * s;
      const z = this.pos.z + hz * f + rz * s;
      const y = mgr.groundBelow(x, ref, z);
      const wet = IS_WET[mgr.world.getBlock(Math.floor(x), Math.floor(y - 1), Math.floor(z))];
      return { y, wet: !!wet };
    };
    const n = at(lay.noseF, 0);
    const l = at(-lay.mainB, -lay.track);
    const r = at(-lay.mainB, lay.track);
    const gm = (l.y + r.y) / 2;
    const slope = clamp(Math.atan2(n.y - gm, lay.noseF + lay.mainB), -0.4, 0.4);
    const tilt = clamp(Math.atan2(l.y - r.y, 2 * lay.track), -0.4, 0.4); // + = right wing down
    return { slope, tilt, centerY: gm + lay.mainB * Math.tan(slope) + this.gearH, gm, wet: n.wet || l.wet || r.wet, mainWet: l.wet || r.wet };
  }

  // Wheels on the ground, landings, and crashes.
  //
  // On the wheels the jet sits level on its three wheels (it follows the
  // slope and tilt of the ground under them), rolls along its heading with
  // rolling friction, wheel brakes (Space) and, at 0% throttle, a slow
  // reverse (S). Takeoff: the nose may rise by up to ROTATE_PITCH above the
  // ground once there's speed; below that it settles back onto the nose wheel.
  // A landing is gentle, hard (it damages the jet) or a crash, by the sink
  // rate and how crooked the jet is to the ground; only extreme cases crash.
  _groundAndCrash(dt, aero) {
    const mgr = this.manager;
    const w = mgr.world;
    const cfg = this.cfg;
    const fwd = this.forward(_fwd);
    const up = this.up(_up);
    const right = this.right(_right);
    const pitch = Math.asin(clamp(fwd.y, -1, 1));
    const bank = Math.atan2(-right.y, up.y);
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    const center = mgr.groundBelow(this.pos.x, this.pos.y, this.pos.z);
    const low = this.onGround || this.pos.y - this.gearH - center < 16;
    const c = low ? this._contacts(yaw) : null;
    if (this.onGround) {
      // Rolling: on the wheels, with rolling friction and brakes.
      if (c.wet) {
        this.crashWhy = "water under the wheels";
        return this._crash("crash");
      }
      const hx = -Math.sin(yaw);
      const hz = -Math.cos(yaw);
      const liftingOff = this.vel.y > 0.5 && (aero.speed > cfg.stallSpeed * 0.9 || aero.vtol); // (Round 22: straight up in the hover)
      const dropped = this.pos.y - c.centerY > 1.6;
      if (!liftingOff && !dropped) {
        const vy = Math.max(0, this.vel.y); // lift building up for the take-off
        // Follow the ground: up at once (a kerb), down at a steady rate.
        // (Round 17: up a kerb only, not up a wall: a building or a cliff
        // rolled into is left to the airframe's probes, which stop or crash
        // it; it used to jump up onto it.)
        const rise = c.centerY - this.pos.y;
        this.pos.y = rise > 0 ? (rise < 1.6 ? c.centerY : this.pos.y) : Math.max(c.centerY, this.pos.y - 10 * dt);
        // Along the nose's heading. (The speed is measured along the level
        // heading: measuring it along the raised nose lost a few percent of
        // it every frame while rotating, so at a real frame rate the jet
        // could never reach flying speed.)
        let along = this.vel.x * hx + this.vel.z * hz;
        if (this.reversing) {
          // Backing up: first stop, then slowly rearward.
          along = along > 0.05 ? Math.max(0, along - 14 * dt) : Math.max(-REVERSE_SPEED, along - 3.5 * dt);
        } else {
          const fr = this.brake ? 26 : 0.7 + 0.03 * Math.abs(along);
          along = along > 0 ? Math.max(0, along - fr * dt) : Math.min(0, along + fr * dt);
          if (this.throttle < 0.02 && Math.abs(along) < 0.15) along = 0;
        }
        // The nose: level with the ground, raised for takeoff only while
        // pulling and fast enough; otherwise it settles back onto the nose
        // wheel (a jet never sits tilted on the runway).
        let rel = clamp(pitch - c.slope, 0, ROTATE_PITCH);
        // (Only with the throttle up and no brakes on: a jet rolling out after
        // landing never holds its nose up, whatever the crosshair does.)
        const pulling = this.stickX > 0.1 && aero.speed > cfg.stallSpeed * 0.75 && this.throttle > 0.45 && !this.brake;
        if (!pulling) rel = Math.max(0, rel - (aero.speed < cfg.stallSpeed * 0.75 ? 1.2 : 0.8) * dt);
        this._rot = rel > 0.04 && this.throttle > 0.45 && !this.brake;
        // (No leftover rotation from the air: the wheels stop it.)
        if (!pulling) this.angVel.x = 0;
        this.angVel.z = 0;
        _q2.setFromEuler(_e.set(c.slope + rel, yaw, -c.tilt, "YXZ"));
        this.q.slerp(_q2, Math.min(1, dt * 10));
        this.vel.set(hx * along, vy, hz * along);
      } else {
        this.onGround = false;
        this._rot = false;
      }
    } else if (c) {
      // Any wheel below the ground? (Only checked low down: the three ground
      // scans aren't needed up in the air.)
      const lay = GEAR_LAYOUT[this.jetType] || GEAR_LAYOUT.f22;
      let pen = -Infinity;
      for (const [lx, lz] of [[0, -lay.noseF], [-lay.track, lay.mainB], [lay.track, lay.mainB]]) {
        const p = _w.set(lx, -this.gearH, lz).applyQuaternion(this.q).add(this.pos);
        const g = mgr.groundBelow(p.x, p.y + 4, p.z);
        pen = Math.max(pen, g - p.y);
      }
      // (Round 17) A wheel far below the ground under it is not a landing:
      // the jet is beside a wall, a cliff or a building (the ground "under"
      // a wheel is the top of it); the airframe's probes decide (a scrape or
      // a crash). It used to land the jet on top of it: a jump up.
      if (pen > -0.05 && pen < 2.5) {
        if (this.vel.y > 0.2 && !c.wet) {
          // Just lifted off (or climbing away from a bump): the wheels skim
          // the ground on the way up; that's not a touchdown.
          this.pos.y += Math.max(0, pen);
        } else {
          // Touchdown.
          const sink = Math.max(0, -this.vel.y);
          let rollRel = bank - c.tilt;
          rollRel = Math.abs(Math.atan2(Math.sin(rollRel), Math.cos(rollRel)));
          const pitchRel = pitch - c.slope;
          const sideways = Math.abs(this.vel.dot(right));
          const broken = c.wet || sink > TOUCH_MAX_SINK || rollRel > 0.6 || pitchRel < -0.3 || pitchRel > 0.62 || sideways > 22 || aero.speed > 220;
          if (broken) {
            this.crashWhy = `touchdown: wet ${c.wet} sink ${sink.toFixed(1)} roll ${rollRel.toFixed(2)} pitchRel ${pitchRel.toFixed(2)} side ${sideways.toFixed(1)} speed ${aero.speed.toFixed(0)}`;
            return this._crash("crash");
          }
          // (A type whose tail meets the ground before that limit: the B-2's
          // trailing edge, nose high on its short gear. A tail strike.)
          const tailLim = this.spec.touchPitch ?? 0.62;
          const tailStrike = pitchRel > tailLim;
          this.onGround = true;
          this.pos.y = Math.max(this.pos.y, c.centerY);
          this.vel.y = 0;
          this._rot = false;
          if (tailStrike) {
            // (Down at once to the most the nose rises on the wheels, clear of
            // the ground, rather than easing there with the tail in the runway.)
            this.q.setFromEuler(_e.set(c.slope + ROTATE_PITCH, yaw, -c.tilt, "YXZ"));
            this.angVel.x = 0;
          }
          this.manager.audio?.playLanding?.();
          // A hard landing hurts (never kills outright: the limit above does).
          const hard = Math.max(0, sink - TOUCH_SAFE_SINK) * 7 + Math.max(0, rollRel - 0.35) * 40 + (tailStrike ? 8 + (pitchRel - tailLim) * 120 : 0);
          if (hard > 0) {
            this.manager.onMessage?.(tailStrike ? "TAIL STRIKE" : "HARD LANDING");
            this.damage(Math.min(hard, this.health - 1), "crash");
          }
        }
      }
    }
    // Any other part of the airframe hitting the terrain: nose, wingtips, tails.
    const right2 = this.right(_w);
    const pr = this.spec.probes;
    const pts = _probes;
    pts[0].copy(this.pos).addScaledVector(fwd, pr.nose);
    pts[1].copy(this.pos).addScaledVector(fwd, 3);
    pts[2].copy(this.pos).addScaledVector(right2, pr.wing);
    pts[3].copy(this.pos).addScaledVector(right2, -pr.wing);
    pts[4].copy(this.pos).addScaledVector(fwd, -pr.tail).addScaledVector(up, 2.2);
    pts[5].copy(this.pos).addScaledVector(up, this.onGround ? 1.2 : -0.6);
    // (Round 17) Every part in the rock (bits: 0 nose, 1 fuselage, 2/3
    // wingtips, 4 tail, 5 belly); a hook (the canyon run's, js/canyon.js)
    // may take a light touch as a scrape instead of a crash. None: as before.
    let hits = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.y < 0 || p.y >= WORLD_HEIGHT) continue;
      if (IS_SOLID[w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))]) hits |= 1 << i;
    }
    // (Round 17) Fast, the nose's own path since the last frame is looked
    // along too (a few blocks at speed): a thin wall, a trunk or a roof's
    // edge between two frames used to be flown straight through.
    const last = this._noseAt;
    const nose = pts[0];
    if (last && !(hits & 1) && !this.onGround) {
      const d = last.distanceTo(nose);
      if (d > 1 && d < 12 + this.speed * 0.25) {
        const n = Math.min(24, Math.ceil(d / 0.8));
        for (let k = 1; k < n; k++) {
          const f = k / n;
          const x = last.x + (nose.x - last.x) * f;
          const y = last.y + (nose.y - last.y) * f;
          const z = last.z + (nose.z - last.z) * f;
          if (y < 0 || y >= WORLD_HEIGHT) continue;
          if (IS_SOLID[w.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))]) {
            nose.set(x, y, z);
            hits |= 1;
            break;
          }
        }
      }
    }
    (this._noseAt ||= new THREE.Vector3()).copy(nose);
    if (!hits) return;
    if (this.speed > 8) {
      // (Round 17) A light touch scrapes: the canyon run's hook, else the
      // jet's own (any pilot's jet; not the AI's, nor another player's here).
      if (this.onGraze ? this.onGraze(hits, pts, dt) : this.grazeOk && this.graze(hits, pts, dt)) return;
      const p = pts[31 - Math.clz32(hits & -hits)];
      this.crashWhy = `airframe at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} block ${w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))}`;
      return this._crash("crash");
    }
    this.vel.multiplyScalar(0.2);
  }

  _crash(cause) {
    this.lastHitBy = cause;
    this.manager.destroy(this, cause);
  }

  // (Round 17) Whether a light touch of the terrain may be a scrape: any
  // jet flown here by a player (or left flying by one), not the AI's.
  get grazeOk() {
    return !this.isEnemyJet && !this.ai && !this.puppet;
  }

  // (Round 17) A light touch of the terrain, the trees or a building (hits:
  // the bits of the airframe's parts in solid blocks, 0 nose, 1 fuselage,
  // 2/3 wingtips, 4 tail, 5 belly; pts: those parts' points). A wingtip,
  // the tail or the belly (at most two of them) at under GRAZE_ANGLE and
  // GRAZE_INTO into the surface is a scrape: sparks, a grind, a small
  // shake, a little damage. No bounce: the speed into the surface is gone
  // (the jet slides along it) and the jet is eased just out of the blocks
  // along the surface's face; its nose, aim and turn are left alone. The
  // nose or the fuselage in it, more parts, steeper or faster: false (a
  // crash). True: taken as a scrape. (The canyon run calls it too.)
  graze(hits, pts, dt) {
    if (!this.alive || hits & 0b11) return false;
    let parts = 0;
    for (let b = hits; b; b &= b - 1) parts++;
    if (parts > 2) return false;
    const w = this.manager.world;
    const solid = (x, y, z) => !!IS_SOLID[w.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))];
    // The surface's face there: away from the solid blocks round the parts that touch.
    const n = _gn.set(0, 0, 0);
    const at = _gp.set(0, 0, 0);
    for (let i = 0; i < 6; i++) {
      if (!(hits & (1 << i))) continue;
      const p = pts[i];
      at.add(p);
      for (const d of GRAZE_DIRS) {
        if (solid(p.x + d.x * 1.5, p.y + d.y * 1.5, p.z + d.z * 1.5)) n.sub(d);
        if (solid(p.x + d.x * 3, p.y + d.y * 3, p.z + d.z * 3)) n.addScaledVector(d, -0.5);
      }
    }
    at.multiplyScalar(1 / parts);
    if (n.lengthSq() < 0.25) n.copy(this.pos).sub(at); // (deep in it all round: back toward the jet's middle)
    if (n.lengthSq() < 1e-6) return false;
    n.normalize();
    // (The surface's roughness: a bump just ahead of a wingtip tilts the
    // face back against the flight; a wingtip meets it side on, mostly:
    // most of that tilt left out.)
    const speed = this.vel.length();
    if (speed > 1) {
      const vd = _gd.copy(this.vel).multiplyScalar(1 / speed);
      const along = n.dot(vd);
      if (along < 0) n.addScaledVector(vd, -along * 0.8);
      if (n.lengthSq() < 1e-4) return false;
      n.normalize();
    }
    const into = -this.vel.dot(n); // (blocks/s into the surface)
    const ang = speed > 1 ? Math.asin(Math.min(1, Math.max(0, into) / speed)) : 0;
    this.lastGraze = { hits, into: Math.round(into * 10) / 10, ang: Math.round(ang * 100) / 100 }; // (tests)
    if (into > GRAZE_INTO || ang > GRAZE_ANGLE) return false;
    // Just out of the blocks, along the face, in small steps (no kick).
    for (let k = 0; k < 24; k++) {
      let still = false;
      for (let i = 0; i < 6; i++) if (hits & (1 << i) && solid(pts[i].x, pts[i].y, pts[i].z)) still = true;
      if (!still) break;
      for (let i = 0; i < 6; i++) if (hits & (1 << i)) pts[i].addScaledVector(n, 0.15);
      this.pos.addScaledVector(n, 0.15);
    }
    // Along the surface: the speed into it gone, nothing added (no bounce).
    if (into > 0) this.vel.addScaledVector(n, into);
    this.grazes = (this.grazes || 0) + 1;
    this.grazeAt = this.time;
    this._grazeFx(at, n, parts);
    if (this.time - (this._grazeHurtAt ?? -9) >= GRAZE_COOL) {
      this._grazeHurtAt = this.time;
      const mgr = this.manager;
      if (this === mgr.active) mgr.effects?.shake?.add?.(0.04 + Math.min(0.05, Math.max(0, into) * 0.002));
      this._sound(() => (mgr.audio?.playScrape ? mgr.audio.playScrape(Math.min(1, 0.3 + Math.max(0, into) / GRAZE_INTO)) : mgr.audio?.playRicochet?.(0)));
      this.crashWhy = "scraped the ground once too often";
      this.damage(GRAZE_DAMAGE + Math.max(0, into) * 0.3 + (parts - 1) * 1.5, "crash");
    }
    return true;
  }

  // (Round 17) The scrape's sparks (and now and then bits of what it scraped).
  _grazeFx(at, n, k) {
    const fx = this.manager.effects;
    if (!fx?.glow) return;
    const c = this._sparkC || (this._sparkC = { hot: new THREE.Color(1.8, 1.3, 0.6), end: new THREE.Color(1.0, 0.35, 0.06), bit: new THREE.Color() });
    const vel = this.vel;
    const count = Math.max(3, Math.round(9 * k * Math.max(0.4, effectsQuality.scale)));
    for (let i = 0; i < count; i++) {
      const r = () => Math.random() * 2 - 1;
      const s = 4 + Math.random() * 12;
      fx.glow.spawn({
        x: at.x, y: at.y, z: at.z,
        vx: vel.x * 0.55 + n.x * s + r() * 6, vy: vel.y * 0.55 + n.y * s + r() * 6 + 2, vz: vel.z * 0.55 + n.z * s + r() * 6,
        life: 0.2 + Math.random() * 0.45, size0: 0.24 + Math.random() * 0.26, size1: 0.04,
        color0: c.hot, color1: c.end, alpha: 1, drag: 1.6, gravity: 0.9,
      });
    }
    if (fx.debris && Math.random() < 0.4) {
      const w = this.manager.world;
      const id = w.getBlock(Math.floor(at.x - n.x), Math.floor(at.y - n.y), Math.floor(at.z - n.z));
      const rgb = w.blockColors?.[id] || [0.4, 0.36, 0.32];
      c.bit.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      for (let i = 0; i < 3; i++) fx.debris.spawn(at.x, at.y, at.z, vel.x * 0.4 + n.x * 6 + (Math.random() - 0.5) * 6, vel.y * 0.4 + n.y * 6 + 3, vel.z * 0.4 + n.z * 6 + (Math.random() - 0.5) * 6, 0.25 + Math.random() * 0.2, c.bit, 0.9);
    }
  }

  // ---------- Weapons ----------

  _weapons(dt, input) {
    const mgr = this.manager;
    this.cannonT = Math.max(this.spec.gun ? -0.04 : 0, this.cannonT - dt); // (Round 22: its own gun keeps the fraction of a round)
    this.missileT = Math.max(0, this.missileT - dt);
    this.nukeT = Math.max(0, this.nukeT - dt);
    this.flareT = Math.max(0, this.flareT - dt);
    this.superT = Math.max(0, this.superT - dt);
    this.miniT = Math.max(0, this.miniT - dt); // (Round 20)
    // (Round 17) X switches the missiles: the normal ones or the heavy one
    // (1 and 2 pick them); the right button fires whichever is selected.
    // (Round 20) X goes on through the mini-nuke and the nose laser (3 and 4
    // pick them); the SR-71's list is its camera (1), the mini-nuke, the laser.
    {
      const p = input.pressed;
      const list = this.weapons;
      if (p.has("KeyX")) this.selectWeapon(list[(list.indexOf(this.weapon) + 1) % list.length]);
      else if (this.spec.weapons) {
        // (Round 22) Each type's own list: 1-6 pick from it.
        for (let i = 0; i < list.length; i++) if (p.has(`Digit${i + 1}`)) this.selectWeapon(list[i]);
      } else if (p.has("Digit1")) this.selectWeapon(this.armed ? "missile" : "recon");
      else if (p.has("Digit2")) this.selectWeapon("super");
      else if (p.has("Digit3")) this.selectWeapon("mininuke");
      else if (p.has("Digit4")) this.selectWeapon("laser");
    }
    const p22 = input.pressed;
    const fwd = this.forward(new THREE.Vector3());
    // Autocannon: rapid fire with tracers; it pulls toward a target near the
    // nose, and jams if it is fired too long (it must cool down).
    const both = !!input.buttons[0] && !!input.buttons[2];
    // (Round 8) A left click while a target is being locked (or is locked)
    // cancels the lock: nothing fires, and the camera comes back.
    const lk = this.lock;
    if (input.pressed.has("mouse0") && !this.freeLook && lk.holding && lk.target && lk.held > TAP_TIME) {
      this._cancelLock();
      this.fireBlock = true;
      this.lookBlock = true;
    }
    const firing = (input.buttons[0] || input.pressed.has("mouse0")) && !this.freeLook && !this.fireBlock && !(both && this.bothT > LOOK_DELAY * 0.5);
    if (firing && this.jammed) {
      if (!this._jamT || this._jamT <= 0) {
        this._jamT = 0.6;
        mgr.onMessage?.("CANNON OVERHEATED: let it cool");
        mgr.audio?.playOverheat?.();
      }
    }
    this._jamT = Math.max(0, (this._jamT || 0) - dt);
    // (The B-2 has no cannon: a left click is only the lock's cancel.)
    if (firing && !this.jammed && this.cannonT <= 0 && this.spec.cannonRate > 0) {
      if (this.spec.gun) {
        // (Round 22) Its own gun: as many rounds as its rate gives this frame (the GAU-8: 50 a second).
        for (let n = 0; n < 6 && this.cannonT <= 0 && !this.jammed; n++) this._fireCannon(fwd);
      } else this._fireCannon(fwd);
    }
    // (Round 16: the unarmed SR-71's right button is its reconnaissance camera.)
    // (Round 20) The nose laser: the right button (no lock). (Round 21) Only
    // the right button: a click is one burst, held it fires one each time it
    // is charged; the cannon above is the left button's alone.
    if (p22.has("KeyV")) PF.special(this); // (Round 22: the hover, the wings, the orbit)
    const air = this.isEnemyJet ? null : mgr.airRules?.(); // (Round 24: an Aces mission's rules, js/mission-air.js)
    if (air?.gunsOnly) {
      // (Round 24) Guns only: the right button does nothing but say so.
      if (input.pressed.has("mouse2") && !this.freeLook) mgr.onMessage?.(air.gunsMsg || "GUNS ONLY");
      this._laserWant = false;
      this._laserPress = false;
      this._laserLock(dt);
    } else if (PF.OWN_WEAPONS.has(this.weapon)) PF.weaponInput(this, dt, input); // (Round 22: rockets, bombs, the side guns)
    else if (this.weapon === "laser") {
      const pressed = input.pressed.has("mouse2");
      if (!input.buttons[2] || pressed) this._laserBlock = false;
      const free = !this.freeLook && !(both && this.bothT > LOOK_DELAY * 0.5);
      this._laserWant = (!!input.buttons[2] || pressed) && !this._laserBlock && free;
      this._laserPress = pressed && free;
      this._laserLock(dt);
    } else if (this.weapon === "recon") this._recon(dt, input);
    else this._updateLock(dt, input);
    this.miniDanger = this._miniDangerNow(); // (Round 20)
    // Flares (C).
    if (input.pressed.has("KeyC")) {
      if (this.flareT > 0) mgr.onMessage?.(`Flares reloading (${Math.ceil(this.flareT)} s)`);
      else this._launchFlares();
    }
    // The nuke (only the B-2 carries it: Round 8).
    if (input.pressed.has("KeyB") && this.nukeT <= 0) {
      this.nukeT = NUKE_COOLDOWN;
      if (this.spec.nuke) this._dropNuke();
      else if (!this.weapons.includes("mininuke")) mgr.onMessage?.(`No nuke on the ${this.name} (the B-2 carries the big one)`); // (Round 22: the P-51)
      else mgr.onMessage?.(`No big nuke on ${this.spec.recon ? "the SR-71" : "a fighter"} (only the B-2 bomber carries it): X or ${this.spec.weapons ? this.weapons.indexOf("mininuke") + 1 : 3} selects the MINI-NUKE`); // (Round 20)
    }
  }

  // (Round 20) What the right button can be, in X's order.
  get weapons() {
    if (this.isEnemyJet) return [this.weapon];
    if (this.spec.weapons) return this.spec.weapons; // (Round 22: each type's own)
    return this.armed ? ["missile", "super", "mininuke", "laser"] : this.spec.recon ? ["recon", "mininuke", "laser"] : ["mininuke", "laser"];
  }

  // (Round 20) With the laser selected: no lock (the camera comes back from
  // a missile's target as it would).
  _laserLock(dt) {
    const lock = this.lock;
    if (lock.follow) {
      this._updateLock(dt, NO_INPUT);
      return;
    }
    lock.look += (0 - lock.look) * Math.min(1, dt * 3.2);
    if (lock.look < 0.02) lock.look = 0;
    lock.target = null;
    lock.locked = false;
    lock.salvo = false;
    lock.progress = 0;
    lock.t = 0;
    lock.auto = false;
    lock.holding = false;
    lock.autoSave = null;
  }

  // (Round 17) Does it carry missiles (the SR-71 doesn't)?
  get armed() {
    return !this.spec.recon && this.spec.missiles !== false;
  }

  // (Round 17) Selects the missiles ("missile") or the heavy missile ("super").
  // (Round 20) Or the mini-nuke ("mininuke"), the nose laser ("laser"), the
  // SR-71's camera ("recon").
  selectWeapon(w) {
    if (!this.weapons.includes(w)) return;
    const changed = w !== this.weapon;
    const was = this.weapon;
    this.weapon = w;
    // (A salvo charged for the missiles isn't the heavy missile's: it fires one.)
    if (w !== "missile") this.lock.salvo = false;
    if (changed) {
      // (A lock being held for the old weapon is dropped, nothing fired; the
      // laser waits for the button to be let go and pressed again.)
      const lock = this.lock;
      if (lock.holding) {
        lock.holding = false;
        lock.target = null;
        lock.locked = false;
        lock.progress = 0;
        lock.t = 0;
        lock.suppress = true;
        lock.autoSave = null;
      }
      this._laserBlock = true;
      if (was === "recon") lock.target = null;
    }
    if (!changed || this !== this.manager.active) return;
    const i = this.weapons.indexOf(w);
    this.manager.audio?.playSalvoPip?.(i + 1, this.weapons.length + 1);
    const next = WEAPON_NAMES[this.weapons[(i + 1) % this.weapons.length]].toLowerCase();
    const say = {
      missile: `MISSILES selected (X: ${next})`,
      super: `SUPER MISSILE selected${this.superT > 0 ? ` (reloading ${Math.ceil(this.superT)} s)` : ""}: right click fires it (X: ${next})`,
      mininuke: `MINI-NUKE selected (${this.miniAmmo} left${this.miniT > 0 && this.miniAmmo > 0 ? `, ready in ${Math.ceil(this.miniT)} s` : ""}): right click launches it; it arms after ${MINI_NUKE.arm} s. Fire from far off! (X: ${next})`,
      laser: `NOSE LASER selected: right click fires a burst (it helps your aim a little); ${JET_LASER.recharge} s to recharge (X: ${next})`, // (Round 21)
      recon: `RECON CAMERA selected: right click takes a photo (X: ${next})`,
      rockets: `ROCKETS selected (${this.rocketsLeft} left): right click fires (hold: a ripple) (X: ${next})`,
      bombs: `BOMBS selected (${this.bombsLeft} left): right click drops one where the pipper is (X: ${next})`,
      gun40: `40 MM selected: right click fires out of the left side (V: orbit a target) (X: ${next})`,
      gun105: `105 MM selected: right click fires out of the left side (V: orbit a target) (X: ${next})`,
    }[w];
    this.manager.onMessage?.(say);
  }

  // (Round 16) The SR-71's top Mach: machLow near the ground, the full Mach high up.
  get topMach() {
    const sp = this.spec;
    if (!sp.machLow || !sp.machAlt) return sp.mach || 0;
    const t = clamp((this.pos.y - 64 - sp.machAlt[0]) / (sp.machAlt[1] - sp.machAlt[0]), 0, 1);
    return sp.machLow + (sp.mach - sp.machLow) * t * t * (3 - 2 * t);
  }

  // (Round 16) The SR-71's reconnaissance camera (it carries no weapons): a
  // right click photographs what is around it out to 3,000 blocks (UFOs,
  // aircraft, the aliens' ground vehicles), counted on the HUD.
  _recon(dt, input) {
    const lk = this.lock;
    lk.look = 0;
    lk.target = null;
    this.reconT = Math.max(0, (this.reconT || 0) - dt);
    if (!input.pressed.has("mouse2") || this.freeLook) return;
    if (this.reconT > 0) {
      this.manager.onMessage?.(`Camera: next frame in ${this.reconT.toFixed(1)} s`);
      return;
    }
    this.reconT = 1.5;
    const range = 3000;
    const seen = { ufo: 0, jet: 0, vehicle: 0 };
    for (const t of this._lockables()) {
      const p = this._targetPos(t, _v);
      if (p && p.distanceTo(this.pos) < range) seen[t.kind] = (seen[t.kind] || 0) + 1;
    }
    this.reconShots = (this.reconShots || 0) + 1;
    this.reconSeen = seen.ufo + seen.jet + seen.vehicle;
    this.manager.audio?.playNotice?.();
    this.manager.onMessage?.(`RECON photo ${this.reconShots}: ${this.reconSeen ? `${seen.ufo} UFO${seen.ufo === 1 ? "" : "s"}, ${seen.jet} aircraft, ${seen.vehicle} ground vehicle${seen.vehicle === 1 ? "" : "s"} within ${range} blocks` : `nothing hostile within ${range} blocks`}`);
  }

  // The things a missile lock or the cannon assist can pick: UFOs and enemy
  // aircraft only (never creatures on the ground). { kind, ref, weight,
  // attacking } where `attacking` marks the ones fighting the player now.
  _lockables() {
    const mgr = this.manager;
    const list = [];
    for (const u of mgr.ufos?.ufos ?? []) {
      if (u.falling || u.state === "gone" || u.state === "leave") continue;
      list.push({ kind: "ufo", ref: u, weight: 1, attacking: u.hostile && u.state === "attack" });
    }
    for (const v of mgr.vehicles) {
      // (Dogfight online: the other players' aircraft too.)
      const rival = mgr.pvp && v.puppet && v.netOcc && !this.isEnemyJet;
      // (Round 13: the aliens' tanks, AA vehicles and launchers too, as "vehicle" targets.)
      if (v.isEnemyGround && v.alive && !this.isEnemyJet) {
        list.push({ kind: "vehicle", ref: v, weight: 0.9, attacking: !!v.ai?.foe });
        continue;
      }
      if (v === this || !v.alive || !(v.isEnemyJet || rival)) continue;
      list.push({ kind: "jet", ref: v, weight: 0.85, attacking: !this.isEnemyJet && (v.hostile || v.provoked > 0) });
    }
    // (Round 21) More to lock onto: the colossi's weak points and armour (main.js: colossusAimTargets).
    if (!this.isEnemyJet && mgr.extraLockables) for (const t of mgr.extraLockables()) list.push(t);
    return list;
  }

  _fireCannon(fwd) {
    if (this.spec.gun) return PF.fireGun(this, fwd); // (Round 22: the GAU-8, the P-51's .50s, the AC-130's side gun)
    const mgr = this.manager;
    const right = this.right(new THREE.Vector3());
    this.cannonT = 1 / this.spec.cannonRate;
    this.heat = Math.min(1, this.heat + this.spec.heatPerShot);
    if (this.heat >= 1) this.jammed = true;
    const from = this.pos.clone().addScaledVector(fwd, 6.6).addScaledVector(right, 0.9).addScaledVector(this.up(_v), 0.35);
    const speed = 700 + Math.max(0, this.vel.dot(fwd));
    // (Round 9) The gun sits off to the side: its shots converge on what the
    // nose points at, so they hit what the crosshair is on, a creature on
    // the ground included (the aim assist still leads UFOs and aircraft).
    let dir = this.pos.clone().addScaledVector(fwd, 7 + this._gunRange(fwd)).sub(from).normalize();
    if (this.cfg.aimAssist !== false) dir = this._assistDir(from, dir, speed);
    dir.x += (Math.random() - 0.5) * 0.008;
    dir.y += (Math.random() - 0.5) * 0.008;
    dir.z += (Math.random() - 0.5) * 0.008;
    dir.normalize();
    mgr.lasers.fire({ from, dir, color: this._tracer || (this._tracer = new THREE.Color(5, 3.4, 1.1)), speed, damage: this.spec.cannonDamage * (this.cannonScale ?? 1), owner: this.cannonOwner || "jet", source: this, range: 1100, radius: 0.07, length: 9, scorch: true, sound: false });
    this._sound(() => mgr.audio?.playCannon?.());
    mgr.effects.glow.spawn({ x: from.x, y: from.y, z: from.z, life: 0.05, size0: 1.4, size1: 0.3, color0: this._tracer, alpha: 0.9 });
  }

  // A sound of this jet's guns, missiles or flares: full volume from our own
  // jet, by distance from any other (an enemy fighter far off is faint). Never
  // quite silent: online the hooked sound must still go out to the others,
  // from `soundAt` (net/fx.js).
  _sound(fn) {
    const mgr = this.manager;
    if (this === mgr.active || !mgr.audio?.playDistant) return fn();
    mgr.soundAt = this.pos;
    try {
      mgr.audio.playDistant(Math.min(320, this.pos.distanceTo(mgr.effects.listener)), fn);
    } finally {
      mgr.soundAt = null;
    }
  }

  // How far ahead of the nose the guns converge: on the ground, a building or
  // a creature straight ahead (up to the cannon's range), else far out.
  _gunRange(fwd) {
    const mgr = this.manager;
    const nose = _gunNose.copy(this.pos).addScaledVector(fwd, 7);
    let d = 600;
    const block = mgr.world?.raycast?.(nose, fwd, 1100, { solidOnly: true });
    if (block) d = block.distance;
    const mob = mgr.mobs?.raycast?.(nose, fwd, Math.min(d, 1100));
    if (mob && mob.distance < d) d = mob.distance;
    return Math.max(20, d);
  }

  // Aim assist: a target near the nose pulls the shots toward where it will
  // be when they arrive (lead), more strongly the closer it is to the nose.
  _assistDir(from, fwd, speed) {
    let best = null;
    const cone = this.manager.airRules?.()?.assistCone || ASSIST_CONE; // (Round 24: weaker on Guns Only)
    let bestAng = cone;
    const tp = new THREE.Vector3();
    for (const t of this._lockables()) {
      this._targetPos(t, tp);
      const d = tp.clone().sub(from);
      const dist = d.length();
      if (dist < 20 || dist > 1100) continue;
      const ang = d.divideScalar(dist).angleTo(fwd);
      if (ang < bestAng) {
        bestAng = ang;
        best = { t, dist };
      }
    }
    if (!best) return fwd.clone();
    const target = this._targetPos(best.t, new THREE.Vector3());
    const tv = best.t.ref.vel;
    if (tv) target.addScaledVector(tv, best.dist / speed);
    const aim = target.sub(from).normalize();
    const k = 1 - bestAng / cone;
    return fwd.clone().lerp(aim, 0.4 + 0.6 * k).normalize();
  }

  // ---------- Missile lock ----------

  // Right mouse button:
  //  - a quick click fires an unguided missile straight ahead (as does
  //    letting go when there was nothing to lock on to);
  //  - hold it: the UFO or enemy aircraft nearest the centre of the view (in
  //    any direction, behind you too; ones attacking you first) is tracked
  //    and the camera turns to look at it. Let go after about a second for
  //    one guided missile, after three for a salvo of four. Let go while the
  //    lock is still building and nothing is fired.
  //  - after a guided launch the camera stays on the target until the
  //    missile hits (or misses), then comes back; a click brings it back at
  //    once.
  //  - (Round 13) with auto aim, while the button is up the seeker locks
  //    what is kept round the crosshair (_autoLock); a click then fires a
  //    guided missile at it (the camera stays with you), and holding the
  //    button carries that lock on (a salvo, the view on the target).
  _updateLock(dt, input) {
    const mgr = this.manager;
    const lock = this.lock;
    const held = !!input.buttons[2];
    const lookRate = Math.min(1, dt * 3.2);
    const pressed = input.pressed.has("mouse2");
    // Free look (both mouse buttons): no new lock, no missile. (Round 17:
    // an auto aim lock goes on, held while the view stays on its target.)
    if (this.freeLook) {
      lock.look += (0 - lock.look) * lookRate;
      if (lock.look < 0.02) lock.look = 0;
      if (lock.auto && lock.target && this.autoAim) this._autoLock(dt);
      return;
    }
    // Following a launched missile's target: a click returns the camera (and
    // that press doesn't start a new lock).
    if (lock.follow) {
      if (pressed) {
        this._endFollow(true);
        lock.suppress = true;
      } else if (!this._followActive()) {
        lock.follow.after -= dt;
        if (lock.follow.after <= 0) this._endFollow(false);
      }
      if (lock.follow) {
        const t = lock.follow.target;
        if (this._targetAlive(t) || lock.follow.last) {
          const tp = this._targetAlive(t) ? this._targetPos(t, _w) : lock.follow.last;
          if (this._targetAlive(t)) lock.follow.last = (lock.follow.last || new THREE.Vector3()).copy(tp);
          const d = _v.copy(tp).sub(this.pos);
          lock.lookYaw = Math.atan2(-d.x, -d.z);
          lock.lookPitch = Math.asin(clamp(d.y / Math.max(1, d.length()), -1, 1));
        }
        lock.look += (1 - lock.look) * lookRate;
        return;
      }
    }
    if (lock.suppress) {
      if (!held) lock.suppress = false;
      lock.look += (0 - lock.look) * Math.min(1, dt * 14);
      if (lock.look < 0.02) lock.look = 0;
      return;
    }
    if (held) {
      if (!lock.holding) {
        // (Round 13) A press with the auto aim's seeker on something goes on
        // from there: a lock it has is a lock, one building is part done.
        const auto = lock.auto && lock.target && this._targetAlive(lock.target) ? lock.target : null;
        lock.autoSave = auto ? { target: auto, t: lock.t, locked: lock.locked } : null;
        lock.holding = true;
        lock.t = auto ? (lock.locked ? LOCK_TIME : Math.min(0.9, lock.progress) * LOCK_TIME) : 0;
        lock.fromAuto = !!auto && lock.locked;
        lock.auto = false;
        lock.held = 0;
        lock.target = auto;
        lock.progress = 0;
        lock.locked = false;
        lock.salvo = false;
        lock.pip = 0;
        lock.lost = false;
      }
      lock.held += dt;
      // The view direction (where the crosshair points).
      const view = this.cfg.assist ? _v.set(0, 0, -1).applyQuaternion(this.aimQ) : this.forward(_v);
      const tp = _w;
      let best = null;
      let bestScore = Infinity;
      let current = null; // the target already being tracked, if it is still there
      // (A tracked target is only lost when it is far out of range, or gone.
      // Round 17: not when it comes close, nor when a UFO turns to flee.)
      if (lock.target && this._targetAlive(lock.target) && this._targetPos(lock.target, tp).distanceTo(this.pos) <= LOCK_LOSE_RANGE * (this.spec.lockRange ?? 1) && !lock.target.ref?.noLock) current = lock.target; // (Round 24: noLock, a jammer: mission-air.js)
      for (const c of current ? [] : this._lockables()) {
        if (c.ref?.noLock) continue; // (Round 24)
        this._targetPos(c, tp);
        const dv = tp.clone().sub(this.pos);
        const dist = dv.length();
        if (dist < 25 || dist > 1600 * (this.spec.lockRange ?? 1)) continue;
        // Nearest the view centre, and whatever is attacking you first (a
        // bonus worth about 35 degrees off the centre).
        const ang = dv.divideScalar(dist).angleTo(view);
        const score = ang * c.weight + (c.attacking ? 0 : LOCK_PEACEFUL);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      // Once a target is being tracked it stays the target until the button is
      // let go, it is destroyed, or it is lost: never a switch to something else
      // (Round 8: not even when it is lost: then the lock is simply gone
      // until the button is pressed again).
      if (current) best = current;
      else if (lock.target) {
        lock.target = null;
        lock.lost = true;
      }
      if (lock.lost) best = null;
      if (best && lock.target && best.ref === lock.target.ref) {
        lock.t += dt;
      } else if (best) {
        lock.target = { kind: best.kind, ref: best.ref };
        lock.t = 0;
        lock.fromAuto = false;
        this._lockToneT = 0;
      } else {
        lock.target = null;
        lock.t = 0;
      }
      lock.progress = Math.min(1, lock.t / LOCK_TIME);
      const wasLocked = lock.locked;
      const wasSalvo = lock.salvo;
      lock.locked = !!lock.target && lock.t >= LOCK_TIME;
      lock.salvo = !!lock.target && lock.t >= this.spec.salvoTime && this.weapon === "missile"; // (Round 17: the heavy missile flies alone; Round 20: so does the mini-nuke)
      // (Only the one being tracked, and only once the lock is really building.)
      if (lock.target && lock.t > 0.3) lock.target.ref.lockedOn = mgr.ufos.time;
      // Look at it (not for a quick click, which fires straight ahead).
      if (lock.target && lock.held > TAP_TIME) {
        const d = this._targetPos(lock.target, _w).sub(this.pos);
        lock.lookYaw = Math.atan2(-d.x, -d.z);
        lock.lookPitch = Math.asin(clamp(d.y / Math.max(1, d.length()), -1, 1));
        lock.look += (1 - lock.look) * lookRate;
      } else {
        lock.look += (0 - lock.look) * lookRate;
      }
      // (Round 13) The seeker's tone: a growl rising as the lock builds, a
      // solid tone once locked (the salvo's pips and chirp on top).
      if (lock.target && (lock.held > TAP_TIME || lock.fromAuto)) mgr.audio?.setSeekerTone?.(lock.locked ? 2 : 1, lock.progress);
      // The salvo charges pip by pip (one click per missile, each higher than the last).
      const n = this.spec.salvo;
      const pip = lock.locked && this.weapon === "missile" ? Math.min(n, Math.floor(((lock.t - LOCK_TIME) / Math.max(0.1, this.spec.salvoTime - LOCK_TIME)) * n)) : 0;
      if (pip > (lock.pip || 0) && pip < n) mgr.audio?.playSalvoPip?.(pip, n);
      lock.pip = pip;
      if (lock.locked && !wasLocked && !lock.fromAuto) mgr.onMessage?.(this.weapon === "super" ? "LOCKED: release to fire the SUPER MISSILE (left click cancels)" : this.weapon === "mininuke" ? "LOCKED: release to launch the MINI-NUKE (left click cancels)" : this.spec.salvo > 1 ? "LOCKED: release to fire (hold for a salvo; left click cancels)" : "LOCKED: release to fire (left click cancels)");
      if (lock.salvo && !wasSalvo) {
        mgr.onMessage?.(`SALVO READY x${this.spec.salvo}`);
        mgr.audio?.playSalvoTone?.();
        mgr.effects?.shake?.add?.(0.08);
      }
    } else {
      if (lock.holding) {
        lock.holding = false;
        const save = lock.autoSave;
        lock.autoSave = null;
        this._fireLock();
        // (Round 13) After a click the auto aim's seeker goes on as it was
        // (a lock still a lock, one building still part done).
        if (save && !lock.follow && lock.held <= TAP_TIME && this._targetAlive(save.target)) {
          lock.auto = true;
          lock.target = save.target;
          lock.t = save.t;
          lock.locked = save.locked;
          lock.out = 0;
        }
      }
      if (lock.follow) return;
      lock.look += (0 - lock.look) * lookRate;
      if (lock.look < 0.02) {
        lock.look = 0;
        if (this.autoAim) this._autoLock(dt);
        else if (!lock.holding) {
          lock.progress = 0;
          lock.locked = false;
          lock.salvo = false;
          lock.target = null;
          lock.t = 0;
          lock.auto = false;
        }
      }
    }
  }

  // (Round 13) Auto aim (the setting; the jets and the B-2 only).
  get autoAim() {
    return this.cfg.autoAim !== false && !this.isEnemyJet && !this.spec.recon;
  }

  // (Round 13) Auto aim with the button up: the UFO or aircraft nearest the
  // crosshair within the seeker circle (AUTO_CONE) is picked and the lock
  // builds while it stays near it (AUTO_HOLD): AUTO_LOCK_TIME to lock. A
  // slip out costs time (it drains AUTO_DECAY x as fast) instead of the
  // whole lock; a lock made is held within the seeker's gimbal (AUTO_GIMBAL)
  // and range, and lost AUTO_GRACE s after it leaves them. Only a lock made
  // tells the UFO it is locked (it gets angry): looking at one doesn't.
  _autoLock(dt) {
    const mgr = this.manager;
    const lock = this.lock;
    if (!lock.auto) {
      lock.auto = true;
      lock.target = null;
      lock.t = 0;
      lock.out = 0;
      lock.locked = false;
      lock.salvo = false;
      lock.progress = 0;
    }
    lock.held = 0;
    const view = this.cfg.assist ? _a[0].set(0, 0, -1).applyQuaternion(this.aimQ) : this.forward(_a[0]);
    const tp = _w;
    if (lock.target && !this._targetAlive(lock.target)) lock.target = null;
    if (lock.target) {
      const dist = this._targetPos(lock.target, tp).distanceTo(this.pos);
      // (Round 17: off the view = off the aim, the camera and the nose alike,
      // to the target's edge; close in is in range.)
      const ang = this._offView(tp, lock.target);
      const inRange = dist <= LOCK_LOSE_RANGE * (this.spec.lockRange ?? 1);
      if (lock.locked) {
        if (inRange && ang < AUTO_GIMBAL) lock.out = 0;
        else if ((lock.out += dt) > AUTO_GRACE) lock.target = null;
      } else if (inRange && ang < AUTO_HOLD) {
        lock.t += dt;
        lock.out = 0;
      } else {
        lock.t -= dt * AUTO_DECAY;
        if (lock.t <= 0 || !inRange) lock.target = null;
      }
    }
    if (!lock.target) {
      lock.t = 0;
      lock.out = 0;
      lock.locked = false;
      let best = null;
      let bestAng = AUTO_CONE;
      for (const c of this._lockables()) {
        if (c.ref?.noLock) continue; // (Round 24)
        const dv = this._targetPos(c, tp).sub(this.pos);
        const dist = dv.length();
        if (dist < 25 || dist > 1600 * (this.spec.lockRange ?? 1)) continue;
        const ang = dv.divideScalar(dist).angleTo(view);
        if (ang < bestAng) {
          bestAng = ang;
          best = c;
        }
      }
      if (best) lock.target = { kind: best.kind, ref: best.ref };
    }
    const was = lock.locked;
    lock.locked = !!lock.target && (lock.locked || lock.t >= AUTO_LOCK_TIME);
    lock.progress = lock.target ? (lock.locked ? 1 : Math.min(1, lock.t / AUTO_LOCK_TIME)) : 0;
    lock.salvo = false;
    // (A passive auto lock leaves a neutral UFO be: only one already hostile
    // feels it. A missile fired at it does, see _fireLock.)
    if (lock.locked && lock.target.kind === "ufo" && lock.target.ref.hostile) lock.target.ref.lockedOn = mgr.ufos?.time ?? 0;
    if (lock.locked && !was) mgr.audio?.playSalvoPip?.(1, 2);
    if (lock.target) mgr.audio?.setSeekerTone?.(lock.locked ? 2 : 1, lock.progress);
  }

  // (Round 17) How far (radians) the target at `tp` is off the pilot's view:
  // the least of its angles from the aim (the crosshair), the camera's
  // direction and the nose, to the edge of the target (its size seen from
  // here), 0 when the view is on it.
  _offView(tp, t) {
    const d = _lv[3].copy(tp).sub(this.pos);
    const dist = d.length();
    if (dist < 1e-3) return 0;
    d.divideScalar(dist);
    const views = _lv;
    if (this.cfg.assist) views[0].set(0, 0, -1).applyQuaternion(this.aimQ);
    else this.forward(views[0]);
    views[1].set(0, 0, -1).applyQuaternion(this.camView);
    this.forward(views[2]);
    const ang = Math.min(d.angleTo(views[0]), d.angleTo(views[1]), d.angleTo(views[2]));
    const r = t ? (t.kind === "ufo" ? t.ref.radius : (t.ref.hitRadius ?? t.ref.radius ?? 0)) || 0 : 0;
    return Math.max(0, ang - Math.asin(Math.min(1, (r * 0.8) / dist)));
  }

  // The lock is cancelled (a left click): no missile, the camera comes back,
  // and no new lock until the right button is let go.
  _cancelLock() {
    const lock = this.lock;
    lock.holding = false;
    lock.target = null;
    lock.progress = 0;
    lock.locked = false;
    lock.salvo = false;
    lock.t = 0;
    lock.lost = false;
    lock.suppress = true;
    lock.autoSave = null;
    this.manager.onMessage?.("Lock cancelled");
  }

  // Is a missile launched at the followed target still on its way?
  _followActive() {
    const f = this.lock.follow;
    if (!f) return false;
    if (this.queued.length) return true;
    return this.missiles.some((m) => f.missiles.includes(m));
  }

  // Stops following the target: the camera comes back (at once for a click).
  _endFollow(now) {
    const lock = this.lock;
    lock.follow = null;
    lock.target = null;
    lock.locked = false;
    lock.salvo = false;
    lock.progress = 0;
    lock.t = 0;
    if (now) lock.look = Math.min(lock.look, 0.35);
  }

  _fireLock() {
    const lock = this.lock;
    if (this.weapon === "mininuke") return this._fireMini(); // (Round 20)
    // (Round 17) The heavy missile: one at a time, its own long reload.
    const heavy = this.weapon === "super" && this.armed;
    if (heavy ? this.superT > 0 : this.missileT > 0) {
      // (Round 17: a word instead of nothing at all.)
      if (this === this.manager.active && (lock.locked || lock.held <= TAP_TIME)) this.manager.onMessage?.(heavy ? `SUPER MISSILE reloading: ${Math.ceil(this.superT)} s (X: missiles)` : "Missiles reloading");
      return;
    }
    const target = lock.target && this._targetAlive(lock.target) ? lock.target : null;
    if (heavy && (target && lock.locked ? true : lock.held <= TAP_TIME || !lock.target)) {
      const t = target && lock.locked ? target : null;
      if (t?.kind === "ufo") t.ref.lockedOn = this.manager.ufos?.time ?? 0;
      const m = this._launchMissile(t, { heavy: true });
      this.superT = SUPER_MISSILE.reload;
      this.missileT = Math.max(this.missileT, this.spec.missileCooldown);
      if (t && !(lock.fromAuto && lock.held <= TAP_TIME)) lock.follow = { target: t, missiles: [m], after: FOLLOW_AFTER + 0.6, last: null };
      if (this === this.manager.active) {
        this.manager.onMessage?.(t ? "SUPER MISSILE AWAY!" : "SUPER MISSILE AWAY (unguided)");
        voice.say("fox2");
      }
      return;
    }
    if (target && lock.locked) {
      if (target.kind === "ufo") target.ref.lockedOn = this.manager.ufos?.time ?? 0;
      const follow = { target, missiles: [], after: FOLLOW_AFTER, last: null };
      if (lock.salvo && this.spec.salvo > 1) {
        // The salvo, a fraction of a second apart, all at the locked target
        // (Round 8: never at anything else that happened to be near it).
        for (let i = 0; i < this.spec.salvo; i++) this.queued.push({ t: i * 0.14, target, follow });
        this.missileT = this.spec.missileCooldown + this.spec.salvo * 0.14;
      } else {
        follow.missiles.push(this._launchMissile(target));
        this.missileT = this.spec.missileCooldown;
      }
      // The camera stays on the target until the missile gets there (Round
      // 13: not for a click on an auto aim lock: the view stays with the
      // pilot, and so does the lock, for the next missile).
      if (!(lock.fromAuto && lock.held <= TAP_TIME)) lock.follow = follow;
      if (this === this.manager.active) voice.say(lock.salvo && this.spec.salvo > 1 ? "salvo" : "fox2");
    } else if (lock.held <= TAP_TIME || !lock.target) {
      // A quick click, or nothing to lock on to: an unguided missile,
      // straight ahead.
      this._launchMissile(null);
      this.missileT = this.spec.missileCooldown;
    } else {
      // Released while the lock was still building: no missile.
      this.manager.onMessage?.("Lock cancelled");
    }
  }

  // (Round 20) The mini-nuke: as the super missile (a click: straight ahead;
  // a lock: guided), from what is aboard, with its own reload.
  _fireMini() {
    const lock = this.lock;
    const mgr = this.manager;
    const me = this === mgr.active;
    const why = mgr.miniNukeRefusal?.(); // (main.js: not on the canyon run)
    if (why) {
      if (me) mgr.onMessage?.(why);
      return;
    }
    if (this.miniAmmo <= 0) {
      if (me) mgr.onMessage?.(`MINI-NUKE: none left (one more every ${MINI_NUKE.rearm} s, or land and stop to rearm)`);
      return;
    }
    if (this.miniT > 0) {
      if (me && (lock.locked || lock.held <= TAP_TIME)) mgr.onMessage?.(`MINI-NUKE: next one ready in ${Math.ceil(this.miniT)} s`);
      return;
    }
    const target = lock.target && this._targetAlive(lock.target) ? lock.target : null;
    if (!(target && lock.locked) && !(lock.held <= TAP_TIME || !lock.target)) {
      mgr.onMessage?.("Lock cancelled");
      return;
    }
    const t = target && lock.locked ? target : null;
    if (t?.kind === "ufo") t.ref.lockedOn = mgr.ufos?.time ?? 0;
    const m = this._launchMissile(t, { heavy: true, mini: true });
    this.miniAmmo--;
    this.miniT = MINI_NUKE.reload;
    this.missileT = Math.max(this.missileT, this.spec.missileCooldown);
    if (t && !(lock.fromAuto && lock.held <= TAP_TIME)) lock.follow = { target: t, missiles: [m], after: FOLLOW_AFTER + 1.2, last: null };
    if (me) {
      mgr.onMessage?.(`MINI-NUKE AWAY${t ? "" : " (unguided)"}: it arms in ${MINI_NUKE.arm} s. Turn away! (${this.miniAmmo} left)`);
      mgr.audio?.playWarning?.();
      voice.say("fox2");
    }
  }

  // (Round 20) The mini-nukes come back: one every MINI_NUKE.rearm seconds,
  // all of them after a short stop on the ground.
  _rearm(dt) {
    if (this.miniAmmo >= this.miniMax) {
      this.rearmT = 0;
      this._restT = 0;
      return;
    }
    if (this.onGround && this.speed < 3) {
      this._restT += dt;
      if (this._restT >= MINI_NUKE.rearmGround) {
        this.miniAmmo = this.miniMax;
        this.miniT = 0;
        this.rearmT = 0;
        if (this === this.manager.active) this.manager.onMessage?.(`REARMED: ${this.miniMax} mini-nuke${this.miniMax > 1 ? "s" : ""} aboard`);
      }
      return;
    }
    this._restT = 0;
    this.rearmT += dt;
    if (this.rearmT >= MINI_NUKE.rearm) {
      this.rearmT = 0;
      this.miniAmmo++;
      if (this === this.manager.active) this.manager.onMessage?.(`One more MINI-NUKE aboard (${this.miniAmmo})`);
    }
  }

  // (Round 20) The HUD's mini-nuke warning: "close" while one of ours (armed,
  // or about to be) is near enough for its blast to hurt us, "short" with it
  // selected and something straight ahead closer than it can arm (a dud).
  _miniDangerNow() {
    for (const m of this.missiles) if (m.mini && m.age > MINI_NUKE.arm - 0.5 && m.pos.distanceTo(this.pos) < MINI_NUKE.danger + 30) return "close";
    if (this.weapon !== "mininuke" || this.miniAmmo <= 0 || this.onGround) return "";
    const f = this.forward(_v);
    const reach = Math.min(600, Math.max(MINI_NUKE.speed, this.speed + MINI_NUKE.speedOver) * MINI_NUKE.arm);
    const h = this.manager.world.raycast(_w.copy(this.pos).addScaledVector(f, 8), f, reach, { solidOnly: true });
    return h ? "short" : "";
  }

  _updateQueue(dt) {
    for (let i = this.queued.length - 1; i >= 0; i--) {
      const q = this.queued[i];
      q.t -= dt;
      if (q.t > 0) continue;
      this.queued.splice(i, 1);
      const m = this._launchMissile(q.target && this._targetAlive(q.target) ? q.target : null);
      if (q.follow) q.follow.missiles.push(m);
    }
  }

  // Where a target is (the aim point), written into `out`.
  _targetPos(t, out) {
    const r = t.ref;
    if (t.kind === "ufo" || t.kind === "jet" || t.kind === "vehicle") return out.copy(r.pos);
    if (t.kind === "player") return out.set(r.position.x, r.position.y + 0.9, r.position.z);
    if (t.kind === "decoy") return out.copy(r.pos);
    return out.set(r.pos.x, r.pos.y + r.spec.h * 0.5, r.pos.z);
  }

  _targetVel(t) {
    const r = t.ref;
    if (t.kind === "player") return r.vehicle ? r.vehicle.vel : r.velocity;
    return r.vel;
  }

  _targetAlive(t) {
    if (!t) return false;
    const r = t.ref;
    if (t.kind === "ufo") return !r.falling && r.state !== "gone";
    // (A jet taken out of the world, not shot down, keeps `alive`: no homing on where it was.)
    if (t.kind === "jet" || t.kind === "vehicle") return r.alive && this.manager.vehicles.includes(r);
    if (t.kind === "player") return !r.dead;
    if (t.kind === "decoy") return r.life > 0;
    return !r.dead && this.manager.mobs.mobs.includes(r);
  }

  // The aircraft a missile's target is (its hull meets the fuse), or null.
  _targetHull(t) {
    const r = t.ref;
    const v = t.kind === "jet" || t.kind === "vehicle" ? r : t.kind === "player" ? r.vehicle : null;
    return v?.hull && v.alive ? v : null;
  }

  // Missile radar cross-section for the proximity fuse.
  _targetRadius(t) {
    const r = t.ref;
    if (t.kind === "ufo") return r.radius * 0.8 + 2;
    if (t.kind === "jet" || t.kind === "vehicle") return (r.hitRadius ?? r.radius) + 1.5;
    if (t.kind === "player") return 3.5;
    if (t.kind === "decoy") return 5;
    return 2.2;
  }

  // ---------- Missiles ----------

  // target: { kind, ref } or null (unguided). `hostile` missiles (an enemy
  // jet's) hunt the player, can be fooled by flares, and don't harm UFOs.
  // (Round 17) heavy: the super missile (one from under the belly, bigger,
  // slower, a blast of its own: SUPER_MISSILE).
  _launchMissile(target, { hostile = false, rogue = false, heavy = false, mini = false } = {}) {
    const mgr = this.manager;
    const fwd = this.forward(new THREE.Vector3());
    const right = this.right(new THREE.Vector3());
    this.rail = -this.rail;
    const pos = heavy ? this.pos.clone().addScaledVector(this.up(_v), -1.6) : this.pos.clone().addScaledVector(right, this.rail * 2.4).addScaledVector(this.up(_v), -0.7);
    const mesh = new THREE.Mesh(mini ? _miniGeo || (_miniGeo = miniNukeGeometry()) : heavy ? _superGeo || (_superGeo = superMissileGeometry()) : _missileGeo || (_missileGeo = missileGeometry()), missileMaterial());
    mesh.castShadow = true;
    mgr.scene.add(mesh);
    // A target behind the jet: the missile makes a hard turn to get around.
    // (Round 13) So does one close by and well off the nose (a jet at Mach
    // overruns a fleeing UFO): without it the missile circles it, outside its
    // turn, in a spiral, and loses it.
    let behind = false;
    if (target) {
      const d = this._targetPos(target, _w).sub(this.pos);
      const dist = d.length();
      const c = dist > 1e-3 ? d.divideScalar(dist).dot(fwd) : 1;
      behind = c < 0.25 || (!hostile && c < 0.8 && dist < 220); // (an enemy's missile at the player as before)
    }
    const m = { pos, vel: this.vel.clone().addScaledVector(fwd, 12), dir: fwd.clone(), target, age: 0, mesh, trail: 0, hostile, rogue, behind, lostT: 0, launcher: this, decoyed: false };
    if (heavy) {
      // (Round 17) Its own speed (a little more off a fast jet), turn and fuse.
      m.heavy = true;
      m.vmax = Math.max(SUPER_MISSILE.speed, Math.min(SUPER_MISSILE.maxSpeed, this.speed + SUPER_MISSILE.speedOver));
      m.turn = SUPER_MISSILE.turn;
      m.vel.copy(this.vel).addScaledVector(fwd, 6);
      if (mini) {
        // (Round 20) The mini-nuke's own: faster off the rail, an arming time.
        const M = MINI_NUKE;
        m.mini = true;
        m.vmax = Math.max(M.speed, Math.min(M.maxSpeed, this.speed + M.speedOver));
        m.turn = M.turn;
        m.accel = M.accel;
        m.fuse = M.fuse;
        m.life = M.life;
        m.armAt = M.arm;
        m.shooter = this === mgr.active;
      }
      if (this === mgr.active) mgr.effects?.shake?.add?.(0.12);
      this._sound(() => mgr.audio?.playSuperLaunch?.());
    }
    this.missiles.push(m);
    if (!heavy || !mgr.audio?.playSuperLaunch) this._sound(() => mgr.audio?.playRocketLaunch?.());
    if (target?.kind === "player" || target?.kind === "vehicle") this.manager.onMissileLaunched?.(m, this);
    return m;
  }

  // Flares fool a hostile missile: it turns on the nearest flare, and may
  // end up going back at whoever fired it.
  _checkDecoys(m) {
    const t = m.target;
    if (!t || t.kind === "decoy") return;
    const decoys = this.manager.lasers?.decoys ?? [];
    let best = null;
    let bestD = 650;
    for (const d of decoys) {
      if (d.life <= 0 || d.owner !== t.ref && !(t.kind === "player" && d.owner === t.ref.vehicle)) continue;
      const dd = d.pos.distanceTo(m.pos);
      if (dd < bestD) {
        const to = _w.copy(d.pos).sub(m.pos).normalize();
        if (to.angleTo(m.dir) < 1.1) {
          bestD = dd;
          best = d;
        }
      }
    }
    if (best && !m.decoyed) {
      m.decoyed = true;
      // Most (not all) seekers go for the flare.
      if (Math.random() < 0.85) m.target = { kind: "decoy", ref: best, was: t };
    }
  }

  _updateMissiles(dt) {
    const mgr = this.manager;
    const fx = mgr.effects;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      if (!m) continue; // (Round 24: the list emptied mid-loop: its own missile's blast destroyed this jet)
      // (Round 22) Rockets and bombs: their own step.
      if (m.ballistic) {
        if (PF.stepShot(this, m, dt)) {
          mgr.scene.remove(m.mesh);
          this.missiles.splice(i, 1);
        }
        continue;
      }
      m.age += dt;
      // An evaded missile flies on past the jet and burns out a moment later (no blast).
      if (m.evaded) {
        const rel = _v.copy(m.evaded.jet.pos).sub(m.pos);
        if (!m.evaded.passed && rel.dot(m.dir) < 0) {
          m.evaded.passed = true;
          m.evaded.t = m.age;
          mgr.audio?.playFlyBy?.();
        }
        if (m.evaded.passed && m.age - m.evaded.t > 2) {
          fx.glow.spawn({ x: m.pos.x, y: m.pos.y, z: m.pos.z, life: 0.25, size0: 3, size1: 0.5, color0: this._trailC?.[2] || new THREE.Color(4, 2.4, 1), alpha: 0.8 });
          mgr.scene.remove(m.mesh);
          this.missiles.splice(i, 1);
          continue;
        }
      }
      // (Round 13) A target going supersonic doesn't outrun the missile: it
      // keeps its old edge over the jets (an enemy's 30 blocks/s, ours 85).
      const tvl = m.target && m.target.kind !== "decoy" ? this._targetVel(m.target)?.length() || 0 : 0;
      // (Round 17: the heavy missile flies at its own, slower speed.)
      const maxSpeed = m.heavy ? m.vmax : m.hostile ? clamp(tvl + 30, 330, 440) : clamp(tvl + 85, 420, 520);
      const speed = Math.min(maxSpeed, m.vel.length() + (m.accel ?? (m.heavy ? SUPER_MISSILE.accel : 260)) * dt);
      if ((m.hostile || m.target?.kind === "jet") && m.age > 0.3) this._checkDecoys(m);
      // Guidance: lead pursuit, with a turn-rate limit. A rear shot gets a
      // hard turn at first. A target crossing the seeker's view too fast
      // (a sharp turn) is lost and the missile flies on.
      // (Round 13) Our own missiles fly proportional navigation, as real
      // ones do: they turn PN_GAIN times as fast as the line of sight to the
      // target turns, which puts them on a collision course with a target
      // that turns and jinks (still within the turn-rate limit: a hard
      // enough break, or a flare, still beats them).
      if (m.target && this._targetAlive(m.target) && m.age > 0.15) {
        const tp = this._targetPos(m.target, _v);
        const tv = this._targetVel(m.target);
        const tgo = tp.distanceTo(m.pos) / Math.max(50, speed);
        const pn = !m.hostile && m.target.kind !== "decoy" ? this._pnTurn(m, tp, tv, speed, dt) : false;
        if (tv) tp.addScaledVector(tv, tgo);
        // The target rolled away at the last moment: the missile loses it and goes by.
        if (m.hostile && !m.evaded && m.age > 0.8) {
          const tj = m.target.kind === "vehicle" ? m.target.ref : m.target.kind === "player" ? m.target.ref.vehicle : null;
          if (tj?.tryRollEvade?.(m)) this._evadeMissile(m, tj, speed);
        }
        if (m.target) {
          const want = tp.sub(m.pos).normalize();
          const ang = m.dir.angleTo(want);
          const boost = m.behind && m.age < 2.2 ? 2.3 : 1;
          const maxTurn = (m.turn ?? (m.hostile ? MISSILE_TURN * 0.85 : MISSILE_TURN)) * boost * dt;
          if (!pn) turnToward(m.dir, want, maxTurn);
          // Lost track: the target is far outside what the missile can turn onto.
          if (ang > 1.05 && m.age > 2.4) m.lostT += dt;
          else m.lostT = Math.max(0, m.lostT - dt);
          if (m.lostT > 0.35) m.target = null;
        }
      } else if (m.target && !this._targetAlive(m.target)) {
        // The flare burnt out (a decoyed missile flies on) or the target died.
        m.target = null;
      }
      m.vel.copy(m.dir).multiplyScalar(speed);
      const step = speed * dt;
      // Hits: the target (proximity fuse), any UFO, creatures, or terrain.
      let boom = null;
      let direct = null;
      if (m.target && this._targetAlive(m.target)) {
        // (An aircraft: within the fuse of its real shape along this step,
        // which it moved along too; anything else: near its middle.)
        const hv = this._targetHull(m.target);
        if (hv) {
          const t = hv.sweptRaycast(m.pos, m.dir, step, m.mini ? (m.age < m.armAt ? 0.3 : m.fuse) : m.heavy ? SUPER_MISSILE.fuse : MISSILE_FUSE, dt);
          if (t !== null) {
            boom = m.pos.clone().addScaledVector(m.dir, t);
            direct = m.target;
          }
        } else {
          const tp = this._targetPos(m.target, _w);
          const r = this._targetRadius(m.target);
          if (tp.distanceTo(m.pos) < r + step + (m.mini ? (m.age < m.armAt ? 0 : m.fuse - 2) : m.heavy ? SUPER_MISSILE.fuse - 2 : 0)) {
            boom = m.pos.clone().lerp(tp, 0.7);
            direct = m.target;
          }
        }
      }
      if (!boom && !m.hostile) {
        const uh = mgr.ufos?.raycast(m.pos, m.dir, step);
        if (uh) {
          boom = m.pos.clone().addScaledVector(m.dir, uh.distance);
          direct = { kind: "ufo", ref: uh.ufo };
        }
        const vh = m.rogue ? null : mgr.raycast(m.pos, m.dir, step, this);
        if (!boom && vh && (vh.vehicle.isEnemyJet || (mgr.pvp && vh.vehicle.puppet && vh.vehicle.netOcc))) {
          boom = m.pos.clone().addScaledVector(m.dir, vh.distance);
          direct = { kind: "jet", ref: vh.vehicle };
        } else if (!boom && vh && vh.vehicle.isEnemyGround) {
          // (Round 13) A tank, an AA vehicle or a launcher in the way.
          boom = m.pos.clone().addScaledVector(m.dir, vh.distance);
          direct = { kind: "vehicle", ref: vh.vehicle };
        }
      }
      if (!boom && m.hostile && m.age > 0.6 && !m.evaded) {
        // The player's vehicle or body along the way.
        const pv = mgr.raycast(m.pos, m.dir, step, this);
        if (pv && !pv.vehicle.isEnemyJet) {
          boom = m.pos.clone().addScaledVector(m.dir, pv.distance);
          direct = { kind: "vehicle", ref: pv.vehicle };
        }
      }
      if (!boom) {
        const bh = mgr.world.raycast(m.pos, m.dir, step, { solidOnly: true });
        if (bh) boom = m.pos.clone().addScaledVector(m.dir, Math.max(0, bh.distance - 0.5));
      }
      if (!boom && !m.hostile && m.age > 0.3 && mgr.mobs.sphereHit(m.pos, 1)) boom = m.pos.clone();
      if (boom && direct?.kind === "decoy" && m.launcher && m.launcher.alive && !m.turnedBack && Math.random() < 0.3 && m.launcher.pos.distanceTo(boom) < 420) {
        // Spent on a flare, this one comes back at whoever fired it.
        m.turnedBack = true;
        m.target = { kind: m.launcher.isEnemyJet ? "jet" : "vehicle", ref: m.launcher };
        m.hostile = false;
        m.behind = true;
        m.age = Math.min(m.age, 1.2);
        continue;
      }
      // (Round 17: the heavy missile goes off at the end of its flight, wherever it is.)
      if (!boom && m.heavy && m.age > (m.life ?? SUPER_MISSILE.life)) boom = m.pos.clone();
      if (boom || m.age > (m.hostile ? 11 : 14 * (m.heavy ? 1 : this.spec.missileLife ?? 1)) || m.pos.y < -10) {
        mgr.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
        if (boom && m.mini) {
          this._miniBoom(m, boom, direct); // (Round 20)
          continue;
        }
        if (boom && m.heavy) {
          this._superBoom(m, boom, direct);
          continue;
        }
        if (boom) {
          const src = m.rogue ? "roguemissile" : m.hostile ? "enemymissile" : "missile";
          if (direct?.kind === "ufo" && m.rogue) {
            // An enemy fighter's missile at a UFO (not the player's kill).
            mgr.ufos.damage(direct.ref, ROGUE_MISSILE_DAMAGE, false, boom, m.launcher);
          } else if (direct?.kind === "ufo") {
            mgr.ufos.damage(direct.ref, MISSILE_DAMAGE, true, boom);
            mgr.onMissileHit?.(direct.ref);
          } else if (direct?.kind === "jet" && m.rogue) {
            // (A fighter's missile never provokes the other fighters.)
          } else if (direct?.kind === "jet") {
            direct.ref.damage(MISSILE_DAMAGE, "missile", true);
            mgr.onMissileHit?.(direct.ref);
          } else if (direct?.kind === "vehicle" || direct?.kind === "player") {
            const v = direct.kind === "vehicle" ? direct.ref : direct.ref.vehicle;
            // (Round 9: a player's own missile at another player's aircraft is
            // theirs, "missile"; it used to count as an enemy fighter's.)
            v?.damage?.(MISSILE_DAMAGE * 0.55, m.hostile ? "enemymissile" : m.rogue ? "roguemissile" : "missile");
          }
          // (Round 13: ours a third bigger, 6.5; the fireball, shock sphere
          // and the rest on top come from air-fx.js, on every machine.)
          fx.explode(boom, { radius: src === "missile" ? 6.5 : 4.5, source: src });
        }
        continue;
      }
      m.pos.addScaledVector(m.dir, step);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(_w.set(0, 0, -1), m.dir);
      // Smoke trail and a bright motor.
      const c = this._trailC || (this._trailC = [new THREE.Color(0.75, 0.73, 0.7), new THREE.Color(0.9, 0.89, 0.87), new THREE.Color(4, 2.4, 1)]);
      if (m.heavy) {
        superTrail(fx, m, step);
        continue;
      }
      m.trail += step;
      const spacing = 1.6 / Math.max(0.35, effectsQuality.scale);
      while (m.trail > spacing) {
        m.trail -= spacing;
        const back = m.pos.clone().addScaledVector(m.dir, -m.trail - 1);
        fx.smoke.spawn({ x: back.x, y: back.y, z: back.z, vx: (Math.random() - 0.5) * 0.5, vy: 0.3, vz: (Math.random() - 0.5) * 0.5, life: 2.2 + Math.random(), size0: 0.5, size1: 2.4, color0: c[0], color1: c[1], alpha: 0.5, drag: 0.8 });
      }
      fx.glow.spawn({ x: m.pos.x - m.dir.x, y: m.pos.y - m.dir.y, z: m.pos.z - m.dir.z, life: 0.08, size0: 1.3, size1: 0.4, color0: c[2], alpha: 0.9 });
    }
    this._updateBombs(dt);
  }

  // (Round 17) The heavy missile goes off at `at` (direct: what it hit, or
  // null): its own damage on a direct hit, then the big blast (the "missile"
  // source: a player's weapon, the missile blast's extras, online as any
  // blast; air-fx.js adds the heavy one's on top by its size).
  _superBoom(m, at, direct) {
    const mgr = this.manager;
    const S = SUPER_MISSILE;
    if (direct?.kind === "ufo") {
      mgr.ufos.damage(direct.ref, S.damage, true, at);
      mgr.onMissileHit?.(direct.ref);
    } else if (direct?.kind === "jet") {
      direct.ref.damage(S.damage, "missile", true);
      mgr.onMissileHit?.(direct.ref);
    } else if (direct?.kind === "vehicle" || direct?.kind === "player") {
      const v = direct.kind === "vehicle" ? direct.ref : direct.ref.vehicle;
      v?.damage?.(S.damage * 0.55, "missile");
    }
    mgr.effects.explode(at, { radius: S.radius, source: "missile", visual: S.look });
  }

  // (Round 20) The mini-nuke goes off at `at`: a dud (a small bang) before
  // it armed; else its direct hit's damage and a nuke of size MINI_NUKE.R
  // (nuke.js: the flash, the cloud, the crater, the blast's damage round it,
  // this jet included, main.js nuke.onDetonate; online as any nuke, "n").
  _miniBoom(m, at, direct) {
    const mgr = this.manager;
    const M = MINI_NUKE;
    if (m.age < m.armAt) {
      mgr.effects.explode(at, { radius: M.dud, source: "missile" });
      if (this === mgr.active) mgr.onMessage?.("MINI-NUKE DUD: it hit before it armed (launch it from farther away)");
      return;
    }
    if (direct?.kind === "ufo") {
      mgr.ufos.damage(direct.ref, M.direct, true, at);
      mgr.onMissileHit?.(direct.ref);
    } else if (direct?.kind === "jet") {
      direct.ref.damage(M.direct, "nuke", true);
      mgr.onMissileHit?.(direct.ref);
    } else if (direct?.kind === "vehicle" || direct?.kind === "player") {
      const v = direct.kind === "vehicle" ? direct.ref : direct.ref.vehicle;
      v?.damage?.(M.direct * 0.55, "nuke");
    }
    this.lastMiniBoom = { at: at.clone(), age: m.age, dist: at.distanceTo(this.pos) }; // (tests)
    if (mgr.nuke) mgr.nuke.detonate(at, { R: M.R, mini: true });
    else mgr.effects.explode(at, { radius: SUPER_MISSILE.radius, source: "missile", visual: SUPER_MISSILE.look });
  }

  // (Round 13) One step of proportional navigation for missile `m` at a
  // target at `tp` moving at `tv`: the line of sight's turn rate (r x v / r^2),
  // times PN_GAIN, is how the missile turns, within its turn-rate limit.
  // False (lead pursuit instead) while it is still far off the target (just
  // launched at one behind, or across the nose).
  _pnTurn(m, tp, tv, speed, dt) {
    const r = _a[1].copy(tp).sub(m.pos);
    const d2 = r.lengthSq();
    if (d2 < 1) return false;
    if (m.dir.angleTo(_a[2].copy(r).normalize()) > PN_PURSUIT) return false;
    const rel = _a[2].copy(m.dir).multiplyScalar(-speed);
    if (tv) rel.add(tv);
    const w = _a[3].crossVectors(r, rel).divideScalar(d2).multiplyScalar(PN_GAIN);
    const rate = w.length();
    if (rate > 1e-6) m.dir.applyAxisAngle(w.divideScalar(rate), Math.min(rate * dt, (m.turn ?? MISSILE_TURN) * dt)).normalize();
    return true;
  }

  // Can this jet shrug off the hostile missile `m` by rolling? (Called by the
  // missile's launcher when it is close.) True: the roll counts, and the
  // evasion is used up for a few seconds.
  tryRollEvade(m) {
    if (!this.alive || this.onGround || this.rollEvadeT > 0) return false;
    if (Math.abs(this.rollAcc) < ROLL_EVADE_ANGLE) return false;
    if (this.pos.distanceTo(m.pos) > ROLL_EVADE_RANGE) return false;
    this.rollEvadeT = ROLL_EVADE_COOLDOWN;
    return true;
  }

  // The missile loses its lock and is sent past the jet, ~9 blocks to the side
  // (on the side the jet is rolling away from): the aim point is where the jet
  // will be when the missile gets there, moved sideways.
  _evadeMissile(m, jet, speed) {
    const tgo = jet.pos.distanceTo(m.pos) / Math.max(60, speed);
    const aim = jet.pos.clone().addScaledVector(jet.vel, tgo);
    const side = _w.crossVectors(m.dir, Y).normalize();
    if (side.lengthSq() < 0.1) side.set(1, 0, 0);
    const sign = jet.rollAcc >= 0 ? 1 : -1;
    aim.addScaledVector(side, sign * ROLL_EVADE_MISS);
    m.dir.copy(aim.sub(m.pos)).normalize();
    m.evaded = { jet, passed: false, t: 0 };
    m.target = null;
    const mgr = this.manager;
    // (Only for our own pilot: online a guest's puppet jet is `occupied` too.)
    if (jet === mgr.active) mgr.onMessage?.("MISSILE EVADED!");
    if (jet === mgr.active) voice.say("defeated");
    if (jet === mgr.active) mgr.effects?.shake?.add?.(0.12);
  }

  // ---------- Flares ----------

  // Starts a salvo (Round 12: FLARE_SALVO flares, FLARE_INTERVAL apart; the
  // first at once). Each flare is a decoy as before: a missile or a seeking
  // shot can be fooled by any of them. Online the salvo's start is shared
  // (net/fx.js) and every machine releases the flares itself.
  _launchFlares() {
    const mgr = this.manager;
    this.flareT = FLARE_COOLDOWN;
    this._salvo = { left: FLARE_SALVO, t: 0, n: 0 };
    this._releaseFlare(0);
    // (One pop a flare when the sound has it, else the old burst sound once.)
    if (!mgr.audio?.playFlarePop) this._sound(() => mgr.audio?.playFlare?.());
    // (The pilot's own flares only: an enemy fighter's are not news to the player.)
    if (this === mgr.active) mgr.onMessage?.("FLARES!");
  }

  // One flare of the salvo, from under the tail, to the left or the right in
  // turn. late: seconds it should have gone already (a slow frame): it is
  // placed where it would be by now.
  _releaseFlare(late) {
    const mgr = this.manager;
    const s = this._salvo;
    const i = s.n++;
    s.left--;
    const fwd = this.forward(_fFwd);
    const up = this.up(_fUp);
    const right = this.right(_fRight);
    const side = i % 2 ? 1 : -1;
    const out = 0.35 + Math.random() * 0.6;
    const pos = this.pos.clone().addScaledVector(fwd, -3).addScaledVector(up, -0.9).addScaledVector(right, side * 1.2);
    const vel = this.vel.clone().multiplyScalar(0.55).addScaledVector(up, -7 - Math.random() * 6).addScaledVector(right, side * out * 14).addScaledVector(fwd, -10 - Math.random() * 8);
    if (late > 0) pos.addScaledVector(this.vel, -late).addScaledVector(vel, late);
    const d = mgr.lasers.addDecoy(pos, vel, 6.5);
    d.owner = this;
    this.flares.push(d);
    if (mgr.audio?.playFlarePop) this._sound(() => mgr.audio.playFlarePop());
  }

  _updateFlares(dt) {
    const fx = this.manager.effects;
    // (Round 12) The salvo goes on, one flare at a time (none from a wreck).
    const s = this._salvo;
    if (s) {
      s.t += dt;
      while (this.alive && s.left > 0 && s.t >= FLARE_INTERVAL) {
        s.t -= FLARE_INTERVAL;
        this._releaseFlare(s.t);
      }
      if (!this.alive || s.left <= 0) this._salvo = null;
    }
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const d = this.flares[i];
      if (d.life <= 0) {
        this.flares.splice(i, 1);
        continue;
      }
      const c = this._flareC || (this._flareC = [new THREE.Color(6, 4.4, 2.4), new THREE.Color(0.8, 0.78, 0.75), new THREE.Color(0.95, 0.94, 0.92)]);
      const f = Math.min(1, d.life / 1.2);
      fx.glow.spawn({ x: d.pos.x, y: d.pos.y, z: d.pos.z, life: 0.07, size0: 2.6 * f + 0.6, size1: 1.2 * f + 0.3, color0: c[0], alpha: 0.95 });
      if (Math.random() < 0.6) fx.smoke.spawn({ x: d.pos.x, y: d.pos.y, z: d.pos.z, vx: (Math.random() - 0.5) * 0.6, vy: 0.2, vz: (Math.random() - 0.5) * 0.6, life: 1.6 + Math.random(), size0: 0.5, size1: 2.2, color0: c[1], color1: c[2], alpha: 0.4, drag: 0.9 });
    }
  }

  // ---------- Incoming attack warning ----------

  // The nearest missile or seeking shot coming for this jet: where from
  // (relative to the nose) and how far. Beeps faster as it closes in.
  _updateWarning(dt, pilot) {
    const mgr = this.manager;
    let best = null;
    let bestD = Infinity;
    const consider = (pos, kind) => {
      const d = pos.distanceTo(this.pos);
      if (d < bestD) {
        bestD = d;
        best = { pos, kind };
      }
    };
    for (const v of mgr.vehicles) {
      if (!v.missiles || v === this) continue;
      for (const m of v.missiles) if (m.hostile && m.target && (m.target.ref === this || (m.target.kind === "player" && m.target.ref.vehicle === this) || (m.target.kind === "decoy" && m.target.ref.owner === this))) consider(m.pos, "missile");
    }
    for (const b of mgr.lasers.bolts) if (b.homing && !b.homing.returned && b.homing.target === this) consider(b.pos, "seeker");
    // (Online: missiles fired on another machine at this jet.)
    if (mgr.remoteMissiles && !this.puppet) for (const pos of mgr.remoteMissiles(this)) consider(pos, "missile");
    if (pilot) this._updateSpike(dt);
    if (!best || bestD > 1500) {
      this.warn = null;
      this._warnPos = null;
      return;
    }
    // (Round 13) The wingman's call when one first comes for you.
    if (pilot && best.kind === "missile" && this.warn?.kind !== "missile") voice.say("missile");
    const local = _w.copy(best.pos).sub(this.pos).applyQuaternion(_q.copy(this.q).invert());
    this.warn = { dist: bestD, angle: Math.atan2(local.x, -local.z), elev: Math.atan2(local.y, Math.hypot(local.x, local.z)), kind: best.kind };
    this._warnPos = (this._warnPos || new THREE.Vector3()).copy(best.pos);
    this.incoming = 1;
    this.warnT -= dt;
    if (pilot && this.warnT <= 0) {
      this.warnT = clamp(bestD / 900, 0.1, 0.8);
      mgr.audio?.playMissileWarning?.(bestD < 350);
    }
  }

  // (Round 13) Locked on to (the radar warning's "spike"): an aircraft out
  // to get us (an angry patrol fighter, a hijacked one; another player's in
  // a Dogfight) with its nose on us, close enough to fire. Nothing is sent
  // for it: each machine sees the others' noses. A thin warble now and then.
  _updateSpike(dt) {
    const mgr = this.manager;
    let best = null;
    let bd = 1700;
    for (const v of mgr.vehicles) {
      if (v === this || !v.alive || !v.forward || v.onGround) continue;
      const foe = v.isEnemyJet ? (v.hijacked || v.provoked > 0 || v.hostile) && v.foe === mgr.player : mgr.pvp && v.puppet && v.netOcc;
      if (!foe) continue;
      const d = _a[4].copy(this.pos).sub(v.pos);
      const dist = d.length();
      if (dist > bd || dist < 1) continue;
      if (d.divideScalar(dist).dot(v.forward(_a[5])) < 0.975) continue; // (within ~13 degrees of its nose)
      bd = dist;
      best = v;
    }
    this.spiked = best ? { pos: (this._spikePos || (this._spikePos = new THREE.Vector3())).copy(best.pos), dist: bd } : null;
    this._spikeT = (this._spikeT ?? 0) - dt;
    if (best && this._spikeT <= 0) {
      this._spikeT = 1.1;
      mgr.audio?.playRwrSpike?.();
    }
  }

  // The nuclear bomb: dropped with the jet's speed, slowed by a drogue
  // parachute (time to get clear), goes off on impact.
  _dropNuke() {
    const mgr = this.manager;
    const pos = this.pos.clone().addScaledVector(this.up(_v), -1.6);
    const group = new THREE.Group();
    const body = new THREE.Mesh(_nukeGeo || (_nukeGeo = nukeGeometry()), missileMaterial());
    body.castShadow = true;
    group.add(body);
    const chute = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshLambertMaterial({ color: 0xd8d2c0, side: THREE.DoubleSide }));
    chute.position.y = 3.2;
    chute.visible = false;
    group.add(chute);
    mgr.scene.add(group);
    this.bombs.push({ pos, vel: this.vel.clone(), group, chute, age: 0 });
    mgr.onMessage?.("NUKE AWAY! Get clear!");
    mgr.audio?.playWarning?.();
    mgr.onNukeDropped?.();
  }

  _updateBombs(dt) {
    stepBombs(this.manager, this.bombs, dt);
  }

  // Seconds until the next nuke is ready (0 = ready).
  get nukeReady() {
    return this.nukeT;
  }

  // ---------- Camera, HUD ----------

  _place() {
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.q);
    const l = this.manager.world.lightAt(this.pos.x, this.pos.y + 1, this.pos.z);
    this.model.light.sky = Math.max(l.sky, this.pos.y > WORLD_HEIGHT ? 15 : 0);
    this.model.light.block = l.block;
    if (this.hurtTime < 0.2) this.model.light.flash.setRGB(0.5 * (1 - this.hurtTime / 0.2), 0.05, 0);
    else this.model.light.flash.setRGB(0, 0, 0);
  }

  updateCamera(camera, dt) {
    const mode = this.cameraModes[this.cameraMode];
    this.model.canopy.visible = mode !== "cockpit";
    if (PF.camera(this, camera)) return; // (Round 22: the AC-130's gunner, in the orbit)
    if (mode === "cockpit") {
      // (Round 16) At the pilot's eyes, just ahead of the visor: from behind
      // the helmet (the model's pilot) the view was half blacked out by it.
      // (Round 23) Each type's own eye, and its cockpit's interior: js/cockpit.js.
      cockpitEye(this, camera.position);
      showCockpit(this, dt, camera); // (Round 24: and its near plane)
      // The cockpit looks along the nose; free look and a locked target turn the view.
      camera.quaternion.copy(this.q);
      if (this.freeLook || Math.abs(this.lookYaw) + Math.abs(this.lookPitch) > 0.01) camera.quaternion.multiply(_q.setFromEuler(_e.set(this.lookPitch, this.lookYaw, this.lookRoll || 0, "YXZ")));
      const look = this.lock.look; // 0-1: turned toward the locked target
      if (look > 0.001) {
        _e.set(this.lock.lookPitch, this.lock.lookYaw, 0, "YXZ");
        camera.quaternion.slerp(_q.setFromEuler(_e), look * 0.9);
      }
      return;
    }
    // Chase: behind the jet along the view direction (the aim, a free look,
    // or the camera turned to a locked target), a little above it, in the
    // view's own "up" (so a loop is seen right round).
    camera.quaternion.copy(this.camView);
    const back = _v.set(0, 0, 1).applyQuaternion(this.camView);
    const upv = _w.set(0, 1, 0).applyQuaternion(this.camView);
    // (Farther back for the big bomber.)
    const big = this.spec.id === "b2";
    const long = this.spec.id === "sr71"; // (Round 16: the SR-71's 26 blocks)
    camera.position.copy(this.pos).addScaledVector(back, this.spec.camBack ?? (big ? 52 : long ? 36 : 24)).addScaledVector(upv, this.spec.camUp ?? (big ? 11 : long ? 7 : 5.5));
    camera.rotateX(-0.08);
    // Never under the ground.
    const g = this.manager.groundBelow(camera.position.x, camera.position.y + 3, camera.position.z);
    if (camera.position.y < g + 1) camera.position.y = g + 1;
  }

  hud() {
    const mgr = this.manager;
    const speed = this.speed;
    const ground = mgr.groundBelow(this.pos.x, this.pos.y - this.gearH, this.pos.z);
    const agl = Math.max(0, this.pos.y - this.gearH - ground);
    const fwd = this.forward(_v);
    let heading = ((Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 360) % 360;
    const card = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(heading / 45) % 8];
    const lock = this.lock;
    const nameOf = (t) => (t.kind === "ufo" ? "UFO" : groundName(t.ref) || "ENEMY JET");
    const lockText = lock.auto && lock.target && !lock.holding
      ? lock.locked
        ? `<span class="vh-lock">LOCKED ${nameOf(lock.target)}</span> (auto aim): RMB fires`
        : `auto aim: locking ${Math.round(lock.progress * 100)}%`
      : lock.follow
      ? `<span class="vh-lock">TRACKING ${nameOf(lock.follow.target)}</span> (RMB: view back)`
      : lock.salvo
        ? `<span class="vh-lock">SALVO x${this.spec.salvo} ${nameOf(lock.target)}</span>`
        : lock.locked
          ? `<span class="vh-lock">LOCKED ${nameOf(lock.target)}</span>`
          : lock.target && lock.held > TAP_TIME
            ? `locking ${Math.round(lock.progress * 100)}%`
            : lock.holding && lock.held > TAP_TIME
              ? "searching..."
              : (this.weapon === "super" ? this.superT : this.missileT) > 0
                ? "reloading"
                : this.autoAim
                  ? "keep a target in the seeker ring to lock it · RMB fire · hold: lock"
                  : "RMB click: fire · hold: lock";
    const warnings = [];
    if (this.stalled) warnings.push("STALL");
    else if (this.airbrake > 0.3 && !this.onGround && speed < this.cfg.stallSpeed * 1.35) warnings.push("LOW SPEED: BRAKES OPEN");
    if (!this.onGround && agl < 35 && this.vel.y < -12) warnings.push("PULL UP");
    if (this.time - (this.grazeAt ?? -9) < 0.5) warnings.push("SCRAPING"); // (Round 17)
    if (this.warn) warnings.push(this.warn.kind === "missile" ? "MISSILE INCOMING" : "INCOMING ATTACK");
    else if (this.incoming > 0) warnings.push("INCOMING ATTACK");
    if (this.jammed) warnings.push("CANNON OVERHEATED");
    if (this.miniDanger === "close") warnings.push("DANGER CLOSE: TURN AWAY FROM THE MINI-NUKE");
    else if (this.miniDanger === "short") warnings.push("TOO CLOSE TO LAUNCH: THE MINI-NUKE WOULD BE A DUD");
    if (this.health < this.maxHealth * 0.3) warnings.push("DAMAGE CRITICAL");
    const cfg = this.cfg;
    const vr = cfg.stallSpeed * ROTATE_SPEED;
    const onRunway = this.onGround
      ? this.throttle < 0.2 && speed < 2 && !this.reversing
        ? "parked: W for throttle, Shift for afterburner, S (at 0%) reverses"
        : this.reversing
          ? "reversing (release S to stop)"
          : speed < vr
          ? `rolling ${Math.round(this.rolled)} blocks: rotate at ${Math.round(vr * 3.6)} km/h`
          : "ROTATE: lift off!"
      : "";
    return {
      title: this.name,
      rows: [
        ["Speed", `${Math.round(speed * 3.6)} km/h (${Math.round(speed)} b/s) · M ${(speed / MACH1).toFixed(2)}`],
        ["Altitude", `${Math.round(this.pos.y)} (${Math.round(agl)} above ground)`],
        ["Throttle", `${Math.round(this.throttle * 100)}%${this.afterburner ? " AFTERBURNER" : ""}${this.brake && this.onGround ? " · BRAKES" : ""}`],
        // (Round 17) The afterburner: held or latched (a double tap of Shift).
        ...(this.spec.ab !== false ? [[this.spec.prop ? "Emergency power" : "Afterburner", this.afterburner ? `<span class="vh-on">ON${this.abLatch ? " · LATCHED" : ""}</span>${this.abLatch ? " (Shift Shift or S: off)" : ""}` : this.abLatch ? `<span class="vh-on">LATCHED</span> (lights with the throttle up)` : "off (hold Shift, or double tap it to latch)"]] : []),
        ...(this.airbrake > 0.02 ? [["Air brakes", `<span class="vh-on">${this.airbrake > 0.97 ? "OPEN" : this.onGround ? "wheel brakes" : "OPENING"}</span> ${"▮".repeat(Math.round(this.airbrake * 5))}${"▯".repeat(5 - Math.round(this.airbrake * 5))}`]] : []),
        ...(this.freeLook ? [["View", `<span class="vh-lock">FREE LOOK</span> (controls held)`]] : []),
        ["Heading", `${Math.round(heading)}° ${card}`],
        PF.OWN_WEAPONS.has(this.weapon) ? PF.statusRow(this) : this.weapon === "recon" ? ["Camera", this.reconT > 0 ? "advancing the film..." : `READY (RMB: recon photo)${this.reconShots ? ` · ${this.reconShots} taken, ${this.reconSeen} contacts in the last` : ""}`] : this.weapon === "laser" ? ["Laser", this.laserOn ? `<span class="vh-on">BURST</span>${this.laserHit?.kind ? ` · ${Math.round(this.laserHit.dist)} blocks` : ""}${this.laserShot?.assisted ? " · assisted" : ""}` : this.laserT > 0 ? `charging ${this.laserT.toFixed(1)} s` : `READY (RMB: a burst)${this.laserAim ? ` · <span class="vh-lock">AIM ${this.laserAim.name}</span>` : ""}`] : ["Missile", lockText],
        // (Round 17) The selected missile (X switches) and the heavy one's reload.
        // (Round 20) X goes on to the mini-nuke and the nose laser.
        ["Weapon", this._weaponRow()],
        ...PF.hudRows(this), // (Round 22: the hover, the wings, the orbit)
        ...(this.weapons.includes("mininuke") ? [["Mini-nukes", `${this.miniAmmo} of ${this.miniMax}${this.miniAmmo < this.miniMax ? ` (one more in ${Math.ceil(MINI_NUKE.rearm - this.rearmT)} s; land and stop: all)` : ""}${this.miniT > 0 && this.miniAmmo > 0 ? ` · next ready in ${Math.ceil(this.miniT)} s` : ""}`]] : []),
        ["Flares", this.flareT > 0 ? `reloading ${Math.ceil(this.flareT)} s` : "READY (C)"],
        ...(this.spec.nuke ? [["Nuke", this.nukeT > 0 ? `reloading ${Math.ceil(this.nukeT)} s` : "READY (B)"]] : []),
        ...(onRunway ? [["Takeoff", onRunway]] : []),
      ],
      bars: [...(this.spec.cannonRate > 0 ? [{ label: "Cannon heat", value: this.heat, hot: this.jammed || this.heat > 0.75 }] : []), ...(this.weapon === "laser" ? [{ label: "Laser charge", value: this._laserCharge(), hot: false }] : [])],
      weapon: `${this.spec.cannonRate > 0 ? `LMB ${this.spec.gun === "gau8" ? "GAU-8" : this.spec.gun === "m2" ? "guns" : this.spec.gun === "side25" ? "25 mm (left side)" : "cannon"} · ` : ""}RMB ${{ missile: `${this.spec.missileName || "missile"} (hold to lock; LMB cancels)`, super: "SUPER MISSILE (hold to lock; LMB cancels)", mininuke: "MINI-NUKE (hold to lock; LMB cancels)", laser: "NOSE LASER (a click: a burst)", recon: "recon camera", rockets: "ROCKETS", bombs: "BOMB (the pipper)", gun40: "40 MM", gun105: "105 MM" }[this.weapon] || "missile"} · X switch (${this.weapons.map((w) => WEAPON_NAMES[w].toLowerCase()).join(" / ")}) · C flares${this.spec.nuke ? " · B NUKE" : ""}`,
      warning: warnings.join(" · "),
      health: this.health / this.maxHealth,
      help: `${cfg.assist ? "Mouse: steer" : "Mouse: stick"} · W/S throttle${this.spec.ab !== false ? ` · Shift ${this.spec.prop ? "war emergency power" : "afterburner"} (double tap: latch)` : ""} · X weapons (1-${this.weapons.length})${PF.helpKeys(this)} · A/D roll · Q/E rudder · Space air brakes · both mouse buttons: look around · F ${this.onGround ? "get out" : "EJECT"} · F5 view · I info`,
    };
  }

  // (Round 20) The flight panel's "Weapon" row: what the right button is now, what X goes to.
  _weaponRow() {
    const list = this.weapons;
    const next = WEAPON_NAMES[list[(list.indexOf(this.weapon) + 1) % list.length]]?.toLowerCase();
    const w = this.weapon;
    const now =
      w === "super"
        ? `<span class="vh-lock">SUPER MISSILE</span> ${this.superT > 0 ? `reloading ${Math.ceil(this.superT)} s` : "READY"}`
        : w === "mininuke"
          ? `<span class="vh-lock">MINI-NUKE</span> ${this.miniAmmo <= 0 ? "NONE LEFT" : this.miniT > 0 ? `reloading ${Math.ceil(this.miniT)} s` : "READY"} (${this.miniAmmo} aboard)`
          : w === "laser"
            ? `<span class="vh-lock">NOSE LASER</span> ${this.laserT > 0 ? `charging ${this.laserT.toFixed(1)} s` : "READY"}`
            : w === "recon"
              ? "RECON CAMERA"
              : PF.OWN_WEAPONS.has(w)
                ? `<span class="vh-lock">${WEAPON_NAMES[w]}</span> ${PF.statusRow(this)?.[1] ?? ""}`
                : !this.weapons.includes("super")
                  ? `${this.spec.missileName || "MISSILES"}${this.missileT > 0 ? " · reloading" : " · ready"}`
                  : `MISSILES · super missile ${this.superT > 0 ? `reloading ${Math.ceil(this.superT)} s` : "ready"}`;
    return `${now} (X: ${next})`;
  }

  // The vehicle info panel (I): stats and controls.
  infoPanel() {
    const cfg = this.cfg;
    return {
      title: `${this.name}: ${this.isEnemyJet ? "hostile fighter" : this.spec.nuke ? "your stealth bomber" : this.spec.recon ? "your reconnaissance jet" : PLANE_TYPES[this.spec.id] ? `your ${this.spec.short}` : "your fighter jet"}`,
      stats: [
        ["Top speed", `${Math.round(Math.max(cfg.maxSpeed, MACH1 * (this.spec.mach || 0)) * 3.6)} km/h with the afterburner${this.spec.mach && MACH1 * this.spec.mach > cfg.maxSpeed ? ` (Mach ${this.spec.mach}: past the sound barrier, 1235 km/h)` : ""} (${Math.round((cfg.maxSpeed / Math.sqrt(AB_THRUST)) * 3.6)} km/h at 100% throttle); speed follows the throttle, 0% to 100%`],
        ["Stall speed", `${Math.round(cfg.stallSpeed * 3.6)} km/h: the wings stop lifting below it`],
        ["Takeoff run", `${this.spec.takeoff}; the nose rises at ${ROTATE_SPEED}x the stall speed`],
        ["Armour", `${this.maxHealth} hit points (${Math.round(this.health)} left)`],
        ...(this.spec.cannonRate > 0 ? [["Autocannon", `${this.spec.cannonRate} rounds/s, ${this.spec.cannonDamage} damage each; aims a little for you; overheats after ~${(1 / (this.spec.heatPerShot * this.spec.cannonRate - HEAT_COOL)).toFixed(1)} s of fire`]] : [["Autocannon", this.spec.recon ? "none: unarmed, like the real one" : "none (a bomber)"]]),
        ...(this.spec.recon ? [["Ceiling", `about ${Math.round(1500 * this.spec.ceiling)} blocks up (the others about 1,500): the sky darkens up there`], ["Camera", "a right click photographs every UFO, aircraft and alien ground vehicle within 3,000 blocks"]] : []),
        this.spec.missiles === false ? ["Missiles", this.spec.recon ? "none: it outruns them (Mach 3 high up, Mach 1.7 low down)" : "none: a WWII fighter (guns, bombs and rockets)"] : ["Missiles", this.spec.salvo > 1 ? `${MISSILE_DAMAGE} damage; a click fires one straight ahead (unguided); hold to lock on a UFO or enemy aircraft (ones attacking you first): 1 s for one; keep holding while the salvo's pips fill under the target box (${this.spec.salvoTime} s) for a salvo of ${this.spec.salvo}, all at that target; a left click cancels; the view follows the target until the hit (RMB brings it back); let go before the lock and nothing fires` : `${MISSILE_DAMAGE} damage, one at a time (no salvo); hold to lock (1 s), release to fire; a left click cancels`],
        ...(this.weapons.includes("super") ? [["Super missile", `X selects it: ${SUPER_MISSILE.damage} damage on a direct hit and a big blast (${SUPER_MISSILE.radius} blocks; a missile's is 6.5), slower (${Math.round(SUPER_MISSILE.speed * 3.6)} km/h), one at a time, ${SUPER_MISSILE.reload} s to reload; locks like a missile (no salvo)`]] : []),
        ["Afterburner", this.spec.ab !== false ? `${AB_THRUST_PILOT}x the thrust; a top speed of ${Math.round(Math.max(cfg.maxSpeed, MACH1 * (this.spec.mach || 0)) * 3.6)} km/h with it, ${Math.round((cfg.maxSpeed / Math.sqrt(AB_THRUST)) * 3.6)} without; hold Shift, or double tap it to latch it on` : "none"],
        ["Auto aim", this.autoAim ? `on: keep a UFO or aircraft in (or near) the seeker ring round the crosshair for ${AUTO_LOCK_TIME} s and it is locked (the tone goes solid); a click then sends a homing missile after it` : "off (Settings > Vehicles): lock by holding the right button"],
        ["Flares", `a salvo of ${FLARE_SALVO} decoys, one after another (over ${((FLARE_SALVO - 1) * FLARE_INTERVAL).toFixed(1)} s), ${FLARE_COOLDOWN} s to reload: fool missiles and seeking shots`],
        ["Nuke", this.spec.nuke ? "one big bomb on a parachute (B); no cooldown" : "none: only the B-2 bomber carries the big nuke"],
        ...(this.weapons.includes("mininuke") ? [["Mini-nuke", `X (or 3) selects it: a small tactical nuke on a missile (a click: straight ahead; hold: lock), ${this.miniMax} aboard, ${MINI_NUKE.reload} s between two; it arms ${MINI_NUKE.arm} s after launch (a hit sooner is a dud) and goes off as a nuke of size ${MINI_NUKE.R} (the big one: 96 by default): a crater about ${Math.round(MINI_NUKE.R * 1.6)} blocks in radius, a mushroom cloud; its blast hurts you too within about ${MINI_NUKE.danger} blocks. One more every ${MINI_NUKE.rearm} s in the air; land and stop for ${MINI_NUKE.rearmGround} s to rearm fully`]] : []),
        ...(this.weapons.includes("laser") ? [["Nose laser", `X (or 4) selects it; a right click fires a burst from under the nose, ${JET_LASER.range} blocks, ${JET_LASER.damage} damage; ${JET_LASER.recharge} s to recharge (held: a burst every ${JET_LASER.burst + JET_LASER.recharge} s). Aim assist: a UFO or enemy aircraft within about ${Math.round((JET_LASER.cone * 180) / Math.PI)} degrees of the nose draws the burst onto it (leading it). A burst on a block burns a small hole`]] : []),
        ...PF.infoStats(this), // (Round 22)
        ["Flight assist", cfg.assist ? "on: the jet flies toward the crosshair" : "off: the mouse is the stick"],
      ],
      controls: [
        ["Mouse", cfg.assist ? "Steer (the jet flies toward the crosshair)" : "Stick: up/down pitch, left/right roll"],
        ["W / S", "Throttle up / down"],
        ["Shift", this.spec.ab !== false ? "Afterburner while held; a double tap latches it on (another double tap, or S, lets it go)" : "(no afterburner on the bomber)"],
        ...(this.spec.weapons ? [[`X (or 1-${this.weapons.length})`, `Switch the right button's weapon: ${this.weapons.map((x) => WEAPON_NAMES[x].toLowerCase()).join(" / ")}`]] : this.armed ? [["X (or 1 / 2 / 3 / 4)", `Switch the right button's weapon: missiles / the SUPER MISSILE (one at a time, a huge blast, ${SUPER_MISSILE.reload} s to reload) / the MINI-NUKE / the NOSE LASER`]] : [["X (or 1 / 3 / 4)", "Switch the right button: the recon camera / the MINI-NUKE / the NOSE LASER"]]),
        ["A / D", "Roll (hold for a full roll; let go and it stops without overshoot)"],
        ["Mouse: pull right through", "Loops and barrel rolls: the aim goes over the top, the jet follows"],
        ["Both mouse buttons", "Free look: the controls freeze (the jet holds its attitude) and the mouse looks around"],
        ["S at 0% (on the ground)", "Reverse, slowly"],
        ["Q / E", "Rudder (yaw)"],
        ["Space (hold)", "Air brakes: panels / control surfaces open, the jet sheds speed very fast and turns much tighter (too slow and it stalls); on the ground the wheel brakes"],
        ["Left click", this.spec.cannonRate > 0 ? "Autocannon (hold; watch the heat bar); while locking: cancel the lock" : "While locking: cancel the lock"],
        ...(this.weapon === "recon"
          ? [["Right click", "Reconnaissance photo (counts what is within 3,000 blocks)"]]
          : this.weapon === "laser"
            ? [["Right click", "The nose laser: a burst along the nose (onto a target close to it); held: one each time it is charged"]]
            : [["Right click", this.autoAim ? "Missile: homing at the auto aim's lock, else straight ahead" : "Unguided missile straight ahead"], ["Right click (hold)", "Missile lock on the UFO or aircraft nearest the view centre (attackers first); release to fire; click again to bring the view back"]]),
        ...PF.infoControls(this), // (Round 22)
        ["C", "Flares"],
        ["B", this.spec.nuke ? "Drop the nuke" : "(the B-2 only: the nuke)"],
        ["F", "Get out on the ground / eject in the air"],
        ["F5", "Camera: chase / cockpit"],
        ["I", "This panel"],
      ],
    };
  }

  // Screen-space things for the HUD overlay: the lock box on the target,
  // where the nose points (vs. the crosshair, where you steer), and which way
  // the nearest incoming missile is coming from.
  overlay(camera) {
    const out = { lock: null, nose: null, warn: null, aim: null };
    if (this.lock.target && this._targetAlive(this.lock.target)) {
      const p = this._targetPos(this.lock.target, new THREE.Vector3()).project(camera);
      if (p.z < 1) {
        const l = this.lock;
        // The salvo charges from the moment the lock is solid until the salvo time: 0-1
        // (a spiral closing in on the target; none for a one-at-a-time bomber).
        const canSalvo = this.spec.salvo > 1 && this.weapon === "missile"; // (Round 20: no salvo for the others)
        const charge = !canSalvo ? 0 : l.locked && l.holding ? clamp((l.t - LOCK_TIME) / Math.max(0.1, this.spec.salvoTime - LOCK_TIME), 0, 1) : l.salvo ? 1 : 0;
        out.lock = { x: p.x, y: p.y, locked: l.locked, salvo: l.salvo, progress: l.progress, charge, spiral: canSalvo && l.locked };
      }
    }
    const nose = this.forward(new THREE.Vector3()).multiplyScalar(400).add(this.pos).project(camera);
    if (nose.z < 1) out.nose = { x: nose.x, y: nose.y };
    // Where the mouse is steering (the aim) while the view is turned away from
    // it (a locked target, a launched missile being followed).
    if (this.cfg.assist && !this.freeLook && this.lock.look > 0.05) {
      const aim = _v.set(0, 0, -1).applyQuaternion(this.aimQ).multiplyScalar(400).add(this.pos).project(camera);
      if (aim.z < 1) out.aim = { x: aim.x, y: aim.y };
    }
    if (this.warn) {
      // The threat's direction in the camera's frame, as a bearing.
      const wp = this._warnPos;
      if (wp) {
        const d = wp.clone().sub(camera.position);
        const camDir = camera.getWorldDirection(new THREE.Vector3());
        const camRight = new THREE.Vector3().crossVectors(camDir, new THREE.Vector3(0, 1, 0)).normalize();
        out.warn = { angle: Math.atan2(d.dot(camRight), d.dot(camDir)), dist: this.warn.dist, kind: this.warn.kind };
      }
    }
    out.hud = this._hudData();
    return out;
  }

  // (Round 13) What the fighter HUD draws (js/fighter-hud.js), in world
  // space: the boresight (where the crosshair points), the seeker circle's
  // size (the auto aim's cone), the target being locked (where, how big,
  // its range and closure, the lock's progress, the salvo's charge), our
  // guided missiles on their way (time to go), the missile coming for us
  // and the aircraft locked on to us.
  _hudData() {
    const L = this.lock;
    const look = this.cfg.assist ? _w.set(0, 0, -1).applyQuaternion(this.aimQ) : this.forward(_w);
    // (Its own vectors, reused: the HUD reads them at once, every frame.)
    const bore = (this._hudBore ||= new THREE.Vector3()).copy(this.pos).addScaledVector(look, 600);
    const t = L.target && this._targetAlive(L.target) ? L.target : null;
    let target = null;
    if (t) {
      const pos = this._targetPos(t, (this._hudTp ||= new THREE.Vector3()));
      const r = t.ref;
      const d = _v.copy(pos).sub(this.pos);
      const dist = d.length();
      const tv = this._targetVel(t);
      const closure = dist > 1e-3 ? (this.vel.dot(d) - (tv ? tv.dot(d) : 0)) / dist : 0;
      const canSalvo = this.spec.salvo > 1 && this.weapon === "missile";
      const charge = !canSalvo || L.auto ? 0 : L.locked && L.holding ? clamp((L.t - LOCK_TIME) / Math.max(0.1, this.spec.salvoTime - LOCK_TIME), 0, 1) : L.salvo ? 1 : 0;
      const name = t.kind === "ufo" ? (r.boss ? String(r.bossName || "BOSS").toUpperCase() : r.design === "sphere" ? "BALL UFO" : r.size === "mothership" || r.size === "giant" ? "MOTHERSHIP" : "UFO") : r.isEnemyJet ? (r.hijacked ? "HIJACKED" : "BANDIT") : groundName(r) || "PILOT";
      target = { pos, radius: t.kind === "ufo" ? r.radius : (r.hitRadius ?? r.radius ?? 5), name, dist, closure, progress: L.progress, locked: L.locked, salvo: L.salvo, charge, n: canSalvo ? this.spec.salvo : 0, pips: L.pip || 0, holding: L.holding, auto: !!L.auto };
    }
    const missiles = [];
    for (const m of this.missiles) {
      if (!m.target || m.hostile || m.evaded || m.target.kind === "decoy") continue;
      const tp = this._targetPos(m.target, _v);
      const tv = this._targetVel(m.target);
      const close = Math.max(40, m.vel.length() - (tv ? tv.dot(m.dir) : 0));
      missiles.push({ pos: m.pos, ttg: tp.distanceTo(m.pos) / close, onTarget: !!t && m.target.ref === t.ref });
    }
    // (Round 17) The selected missile and its reload (0-1, 1 ready); the afterburner.
    // (Round 20) kind: which weapon; the mini-nuke's count, the laser's heat;
    // danger: the mini-nuke warning (_miniDangerNow).
    const w = this.weapon;
    const heavy = w === "super";
    const weapon = PF.OWN_WEAPONS.has(w)
      ? PF.hudWeapon(this) // (Round 22: rockets, bombs, the AC-130's guns)
      : w === "mininuke"
        ? { kind: w, name: `MINI-NUKE ${this.miniAmmo}`, ready: this.miniAmmo <= 0 ? 0 : 1 - this.miniT / MINI_NUKE.reload, left: this.miniAmmo <= 0 ? MINI_NUKE.rearm - this.rearmT : this.miniT, ammo: this.miniAmmo }
        : w === "laser"
          ? { kind: w, name: "LASER", ready: this._laserCharge(), left: this.laserT, on: this.laserOn }
          : this.armed
            ? { kind: heavy ? "super" : "missile", super: heavy, name: heavy ? "SUPER MSL" : "MSL", ready: heavy ? 1 - this.superT / SUPER_MISSILE.reload : this.missileT > 0 ? 0.5 : 1, left: heavy ? this.superT : this.missileT }
            : null;
    return {
      weapon,
      danger: this.miniDanger || "",
      ab: this.spec.ab !== false ? { on: !!this.afterburner, latched: !!this.abLatch } : null,
      bore,
      cone: this.autoAim && !L.holding && !L.follow && !this.freeLook && w !== "laser" && !PF.OWN_WEAPONS.has(w) ? AUTO_CONE : 0,
      // (Round 22) Where a bomb would land (the pipper); the AC-130's orbit centre.
      ccip: w === "bombs" && this.bombsLeft > 0 && !this.freeLook ? PF.bombImpact(this, (this._ccip ||= new THREE.Vector3())) : null,
      orbit: this.orbit ? this.orbit.c : null,
      target,
      missiles,
      threat: this.warn && this._warnPos ? { pos: this._warnPos, dist: this.warn.dist, kind: this.warn.kind } : null,
      spiked: this.spiked || null,
      // (Round 21) The laser's aim assist: the target a burst would bend onto now.
      laserAim: w === "laser" && this.laserAim && !this.freeLook ? { pos: this.laserAim.target, lead: this.laserAim.pos, radius: this.laserAim.radius, dist: this.laserAim.dist, name: this.laserAim.name } : null,
      // (Round 24) The gun's lead pip (an Aces mission's: js/mission-air.js leadPip).
      lead: this.manager.airRules?.()?.pip?.(this) ?? null,
    };
  }

  // (Round 21) The laser's charge: 0 just fired, 1 ready.
  _laserCharge() {
    const L = JET_LASER;
    return clamp(1 - this.laserT / (L.burst + L.recharge), 0, 1);
  }

  // Shot down (or broken up) in the air: a big blast, then the burning wreck
  // keeps its heading, tumbles and falls, trailing fire and smoke, and goes
  // off again where it hits. Hitting the ground itself is one blast, as before.
  onDestroyed(cause) {
    const mgr = this.manager;
    const fx = mgr.effects;
    mgr.audio?.setJetEngine?.(0, false, 0, false);
    for (const m of this.missiles) mgr.scene.remove(m.mesh);
    this.missiles.length = 0;
    this.queued.length = 0;
    this.lock.holding = false;
    this.lock.follow = null;
    if (this.absorbedBy) {
      // Swallowed by a tractor beam: a flash, no wreck, no blast.
      fx.glow.spawn({ x: this.pos.x, y: this.pos.y, z: this.pos.z, life: 0.5, size0: 14, size1: 2, color0: new THREE.Color(0.5, 1.2, 2), alpha: 0.9 });
      this.root.visible = false;
      this.removeAt = 0.2;
      return;
    }
    const ground = mgr.groundBelow(this.pos.x, this.pos.y, this.pos.z);
    const inAir = !this.onGround && cause !== "crash" && this.pos.y - this.gearH - ground > 8;
    if (!inAir) {
      fx.explode(this.pos.clone(), { radius: 8, source: "jet_boom" });
      this.root.visible = false;
      this.removeAt = 0.2;
      return;
    }
    fx.explode(this.pos.clone(), { radius: 11, source: "jet_boom" });
    this._airBlast(this.pos);
    const sgn = () => (Math.random() < 0.5 ? -1 : 1);
    this.wreck = { age: 0, fxT: 0, boomT: 0.5 + Math.random() * 0.6, spin: new THREE.Vector3((0.4 + Math.random() * 0.8) * sgn(), (Math.random() - 0.5) * 0.6, (1.0 + Math.random() * 1.6) * sgn()) };
    this.throttle = 0;
    this.afterburner = false;
    this.vel.multiplyScalar(0.85);
    this.vel.y += 4;
    this.model.setThrottle(0, false, this.time);
    this.model.setBurnt?.(true);
    this.removeAt = WRECK_LIFE;
  }

  // The big mid-air explosion: a fireball, a smoke cloud and pieces of the
  // airframe thrown out (scaled by the effects setting).
  _airBlast(at) {
    const fx = this.manager.effects;
    const c = this._blastC || (this._blastC = { hot: new THREE.Color(6, 4.2, 1.8), mid: new THREE.Color(3.2, 1.2, 0.4), smoke0: new THREE.Color(0.1, 0.095, 0.09), smoke1: new THREE.Color(0.32, 0.3, 0.28), metal: new THREE.Color(0.34, 0.36, 0.4) });
    const q = effectsQuality.scale;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const dir = () => new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
    for (let i = 0; i < Math.round(60 * q); i++) {
      const d = dir().multiplyScalar(rnd(3, 26));
      fx.glow.spawn({ x: at.x, y: at.y, z: at.z, vx: d.x + this.vel.x * 0.5, vy: d.y + this.vel.y * 0.5, vz: d.z + this.vel.z * 0.5, life: rnd(0.5, 1.3), size0: rnd(5, 9), size1: rnd(10, 18), color0: c.hot, color1: Math.random() < 0.5 ? c.mid : c.hot, alpha: 0.5, drag: 2.2 });
    }
    for (let i = 0; i < Math.round(30 * q); i++) {
      const d = dir().multiplyScalar(rnd(2, 14));
      fx.smoke.spawn({ x: at.x, y: at.y, z: at.z, vx: d.x, vy: d.y + 2, vz: d.z, life: rnd(3, 5), size0: rnd(4, 7), size1: rnd(14, 24), color0: c.smoke0, color1: c.smoke1, alpha: 0.8, drag: 0.8 });
    }
    for (let i = 0; i < Math.round(26 * q); i++) {
      const d = dir().multiplyScalar(rnd(10, 34));
      fx.debris.spawn(at.x, at.y, at.z, d.x + this.vel.x * 0.4, d.y + 4, d.z + this.vel.z * 0.4, rnd(0.25, 0.7), c.metal, rnd(2.5, 5));
    }
  }

  // The falling wreck: gravity, a tumble, a trail of fire and smoke, small
  // secondary blasts, and the big one on impact (the ground, or the water).
  _updateWreck(dt) {
    const wk = this.wreck;
    if (!wk) return;
    const mgr = this.manager;
    const fx = mgr.effects;
    wk.age += dt;
    this.vel.y = Math.max(-110, this.vel.y - 20 * dt);
    this.vel.multiplyScalar(Math.exp(-0.04 * dt));
    const tumble = _axis.copy(wk.spin).multiplyScalar(dt);
    const mag = tumble.length();
    if (mag > 1e-6) this.q.multiply(_q.setFromAxisAngle(tumble.normalize(), mag)).normalize();
    const step = this.vel.length() * dt;
    const dir = _v.copy(this.vel).normalize();
    const hit = mgr.world.raycast(this.pos, dir, step + 2, { solidOnly: true });
    const wet = IS_WET[mgr.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z))];
    if (hit || wet || this.pos.y < 2 || wk.age > WRECK_LIFE) {
      const at = hit ? this.pos.clone().addScaledVector(dir, Math.max(0, hit.distance - 0.5)) : this.pos.clone();
      this.wreck = null;
      fx.explode(at, { radius: 10, source: "jet_boom" });
      this._airBlast(at);
      this.root.visible = false;
      this.removeAt = 0.05;
      return;
    }
    this.pos.addScaledVector(this.vel, dt);
    // (Gone far from the player for good.)
    if (this.pos.distanceTo(mgr.player.position) > 3000) {
      this.wreck = null;
      this.root.visible = false;
      this.removeAt = 0.05;
      return;
    }
    this._place();
    this.model.setBurnt?.(true, this.time);
    wk.fxT -= dt;
    if (wk.fxT <= 0) {
      wk.fxT = 0.04 / Math.max(0.4, effectsQuality.scale);
      const c = this._wreckC || (this._wreckC = { fire: new THREE.Color(5, 2.6, 0.9), smoke0: new THREE.Color(0.06, 0.055, 0.05), smoke1: new THREE.Color(0.28, 0.27, 0.26) });
      const j = () => (Math.random() - 0.5) * 2.5;
      fx.glow.spawn({ x: this.pos.x + j(), y: this.pos.y + j() * 0.5, z: this.pos.z + j(), vx: j(), vy: 1 + Math.random(), vz: j(), life: 0.45, size0: 3.4, size1: 1, color0: c.fire, alpha: 0.65, drag: 1.5 });
      fx.smoke.spawn({ x: this.pos.x + j(), y: this.pos.y + j() * 0.5, z: this.pos.z + j(), vx: j() * 0.4, vy: 0.5, vz: j() * 0.4, life: 3.5 + Math.random() * 1.5, size0: 2.2, size1: 10, color0: c.smoke0, color1: c.smoke1, alpha: 0.75, drag: 0.5 });
    }
    wk.boomT -= dt;
    if (wk.boomT <= 0) {
      // A secondary blast in the wreck (a flash and a smoke ball: no crater).
      wk.boomT = 0.5 + Math.random() * 0.9;
      const hot = this._wreckC?.fire || new THREE.Color(5, 2.6, 0.9);
      for (let i = 0; i < Math.round(8 * effectsQuality.scale) + 2; i++) fx.glow.spawn({ x: this.pos.x, y: this.pos.y, z: this.pos.z, vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14, vz: (Math.random() - 0.5) * 14, life: 0.5, size0: 4, size1: 8, color0: hot, alpha: 0.5, drag: 2 });
      mgr.audio?.playExplosion?.(this.pos.distanceTo(fx.listener), 0.5);
    }
  }

  serialize() {
    return { ...super.serialize(), mn: this.miniAmmo, pf: PF.savePlane(this), jetType: this.jetType, paint: this.paint, q: this.q.toArray().map((v) => Math.round(v * 10000) / 10000), throttle: Math.round(this.throttle * 100) / 100, speed: Math.round(this.speed * 10) / 10, airborne: !this.onGround };
  }

  dispose() {
    super.dispose();
    this.model.dispose?.();
    // (Round 20) The laser's beam (its materials: the geometries are shared).
    if (this._beam) {
      this._beam.group.removeFromParent();
      for (const m of [this._beam.core, this._beam.halo, this._beam.haze]) m.material.dispose();
      this._beam = null;
    }
    this.laserOn = false;
    for (const m of this.missiles) this.manager.scene.remove(m.mesh);
    // A bomb already falling still goes off when its jet is removed (crashed,
    // ejected from, called away): the manager carries it on.
    if (this.bombs.length) (this.manager.strayBombs ||= []).push(...this.bombs);
    this.bombs.length = 0;
  }
}

// Moves falling nukes (a jet's own, or the manager's strays) and sets them off on impact.
function stepBombs(mgr, list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.age += dt;
    b.vel.y -= 20 * dt;
    if (b.age > 0.8) {
      // Drogue chute: horizontal speed bleeds off, falls at ~18 blocks/s.
      b.chute.visible = true;
      b.vel.x *= Math.exp(-1.2 * dt);
      b.vel.z *= Math.exp(-1.2 * dt);
      b.vel.y = Math.max(b.vel.y, -18);
    }
    const len = b.vel.length() * dt;
    const dir = b.vel.clone().normalize();
    const hit = mgr.world.raycast(b.pos, dir, len + 0.5, { solidOnly: true });
    const water = IS_WET[mgr.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y), Math.floor(b.pos.z))];
    if (hit || water || b.pos.y < 1 || b.age > 60) {
      const at = hit ? b.pos.clone().addScaledVector(dir, hit.distance) : b.pos.clone();
      mgr.scene.remove(b.group);
      b.chute.geometry.dispose();
      b.chute.material.dispose();
      list.splice(i, 1);
      mgr.nuke?.detonate(at);
      continue;
    }
    b.pos.addScaledVector(b.vel, dt);
    b.group.position.copy(b.pos);
    b.group.rotation.set(0, b.age * 0.8, 0);
  }
}

// The strays are moved once per frame after the vehicles (hooked here:
// vehicles.js can't import this module). (Round 13) So are the sonic booms
// and the missile blasts' extras (air-fx.js), made with the first frame.
const _vmUpdate = VehicleManager.prototype.update;
VehicleManager.prototype.update = function (dt) {
  _vmUpdate.call(this, dt);
  if (this.enabled && this.strayBombs?.length) stepBombs(this, this.strayBombs, dt);
  if (!this.airFx && this.scene && this.effects) this.airFx = new AirFx(this);
  if (this.enabled) this.airFx?.update(dt);
  // ((Round 21) No laser hum any more: each burst has its own zap.)
};

// (Round 20) The nose laser's beam: three open tubes along +Z, unit long
// (scaled to the beam's length), wider at the far end (still seen far off):
// a white-hot core, a blue halo and a faint haze (additive, bloom). One per
// jet that fires, made on its first shot, in the world (`parent`: Round 21,
// a burst runs along its own line, not the nose); the geometries are shared.
let _beamGeo = null;
function makeLaserBeam(parent) {
  const g = _beamGeo || (_beamGeo = {
    core: new THREE.CylinderGeometry(1.6, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    halo: new THREE.CylinderGeometry(3, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
  });
  const mat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const group = new THREE.Group();
  const core = new THREE.Mesh(g.core, mat(LASER_CORE, 1));
  const halo = new THREE.Mesh(g.halo, mat(LASER_GLOW, 0.7));
  const haze = new THREE.Mesh(g.halo, mat(LASER_GLOW, 0.14));
  for (const m of [core, halo, haze]) {
    m.layers.set(LAYER_FX);
    m.frustumCulled = false;
    m.renderOrder = 14;
    group.add(m);
  }
  group.visible = false;
  parent.add(group);
  return { group, core, halo, haze };
}

// (Round 20) The mini-nuke: an olive body with yellow and black bands, a
// dark nose, fins (along -Z): the super missile's size.
export function miniNukeGeometry() {
  const parts = [
    [new THREE.CylinderGeometry(0.46, 0.46, 4.2, 12).rotateX(Math.PI / 2), 0x55633a],
    [new THREE.ConeGeometry(0.46, 1.4, 12).rotateX(-Math.PI / 2).translate(0, 0, -2.8), 0x24272b],
    [new THREE.CylinderGeometry(0.48, 0.48, 0.34, 12).rotateX(Math.PI / 2).translate(0, 0, -1.45), 0xf0cc1c],
    [new THREE.CylinderGeometry(0.48, 0.48, 0.34, 12).rotateX(Math.PI / 2).translate(0, 0, -0.75), 0x18181a],
    [new THREE.CylinderGeometry(0.48, 0.48, 0.34, 12).rotateX(Math.PI / 2).translate(0, 0, -0.05), 0xf0cc1c],
    [new THREE.CylinderGeometry(0.3, 0.4, 0.4, 12).rotateX(Math.PI / 2).translate(0, 0, 2.3), 0x2b2b2b],
    [new THREE.BoxGeometry(2.0, 0.06, 0.95).translate(0, 0, 1.6), 0x6b7450],
    [new THREE.BoxGeometry(0.06, 2.0, 0.95).translate(0, 0, 1.6), 0x6b7450],
  ];
  return mergeColored(parts);
}

// (Round 17) The heavy missile's trail: a thick, long-lived smoke column, a
// big flame and a red beacon blinking on its body (seen from far off).
let _superC = null;
function superTrail(fx, m, step) {
  const c = _superC || (_superC = { s0: new THREE.Color(0.82, 0.8, 0.78), s1: new THREE.Color(0.95, 0.94, 0.92), hot: new THREE.Color(6, 4, 1.6), mid: new THREE.Color(4, 1.6, 0.4), red: new THREE.Color(6, 0.3, 0.2) });
  const d = m.dir;
  m.trail += step;
  const spacing = 1.3 / Math.max(0.35, effectsQuality.scale);
  while (m.trail > spacing) {
    m.trail -= spacing;
    const k = -m.trail - 2.6;
    fx.smoke.spawn({ x: m.pos.x + d.x * k, y: m.pos.y + d.y * k, z: m.pos.z + d.z * k, vx: (Math.random() - 0.5) * 0.8, vy: 0.4, vz: (Math.random() - 0.5) * 0.8, life: 4 + Math.random() * 2, size0: 1.2, size1: 6, color0: c.s0, color1: c.s1, alpha: 0.62, drag: 0.7 });
  }
  fx.glow.spawn({ x: m.pos.x - d.x * 2.8, y: m.pos.y - d.y * 2.8, z: m.pos.z - d.z * 2.8, life: 0.09, size0: 3.6, size1: 1.2, color0: c.hot, alpha: 1 });
  fx.glow.spawn({ x: m.pos.x - d.x * 4.2, y: m.pos.y - d.y * 4.2, z: m.pos.z - d.z * 4.2, vx: -d.x * 25, vy: -d.y * 25, vz: -d.z * 25, life: 0.14, size0: 2.4, size1: 0.6, color0: c.mid, alpha: 0.85 });
  if (Math.floor(m.age * 5) % 2 === 0) fx.glow.spawn({ x: m.pos.x, y: m.pos.y + 0.5, z: m.pos.z, life: 0.05, size0: 2.6, size1: 2.2, color0: c.red, alpha: 0.9 });
}

// (Round 17) The heavy missile: a fat body with red and yellow bands, a big
// warhead and four large fins (along -Z), about twice a missile's size.
export function superMissileGeometry() {
  const parts = [
    [new THREE.CylinderGeometry(0.42, 0.42, 4.4, 12).rotateX(Math.PI / 2), 0xdcdcd4],
    [new THREE.ConeGeometry(0.42, 1.3, 12).rotateX(-Math.PI / 2).translate(0, 0, -2.85), 0x3a3d44],
    [new THREE.CylinderGeometry(0.44, 0.44, 0.32, 12).rotateX(Math.PI / 2).translate(0, 0, -1.5), 0xd02a1c],
    [new THREE.CylinderGeometry(0.44, 0.44, 0.2, 12).rotateX(Math.PI / 2).translate(0, 0, -1.1), 0xe8c020],
    [new THREE.CylinderGeometry(0.3, 0.38, 0.4, 12).rotateX(Math.PI / 2).translate(0, 0, 2.4), 0x2b2b2b],
    [new THREE.BoxGeometry(1.9, 0.06, 0.9).translate(0, 0, 1.75), 0x8a8f96],
    [new THREE.BoxGeometry(0.06, 1.9, 0.9).translate(0, 0, 1.75), 0x8a8f96],
    [new THREE.BoxGeometry(1.2, 0.05, 0.5).translate(0, 0, -0.6), 0x8a8f96],
    [new THREE.BoxGeometry(0.05, 1.2, 0.5).translate(0, 0, -0.6), 0x8a8f96],
  ];
  return mergeColored(parts);
}

// A missile: white body, grey fins, dark seeker head (along -Z).
export function missileGeometry() {
  const parts = [
    [new THREE.CylinderGeometry(0.16, 0.16, 2.6, 8).rotateX(Math.PI / 2), 0xe8e8e8],
    [new THREE.ConeGeometry(0.16, 0.5, 8).rotateX(-Math.PI / 2).translate(0, 0, -1.55), 0x2a2d33],
    [new THREE.BoxGeometry(0.7, 0.03, 0.4).translate(0, 0, 1.1), 0x8a8f96],
    [new THREE.BoxGeometry(0.03, 0.7, 0.4).translate(0, 0, 1.1), 0x8a8f96],
  ];
  return mergeColored(parts);
}

// The bomb: a fat dark-green body with a yellow band and four fins.
export function nukeGeometry() {
  const parts = [
    [new THREE.CylinderGeometry(0.45, 0.45, 2.4, 12), 0x3b4a2c],
    [new THREE.SphereGeometry(0.45, 12, 8).translate(0, -1.2, 0), 0x3b4a2c],
    [new THREE.CylinderGeometry(0.46, 0.46, 0.18, 12).translate(0, -0.4, 0), 0xe0c020],
    [new THREE.BoxGeometry(1.3, 0.5, 0.05).translate(0, 1.3, 0), 0x2a3320],
    [new THREE.BoxGeometry(0.05, 0.5, 1.3).translate(0, 1.3, 0), 0x2a3320],
  ];
  return mergeColored(parts);
}

function mergeColored(parts) {
  const geos = parts.map(([g, hex]) => {
    const n = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(hex);
    const col = new Float32Array(n.getAttribute("position").count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return n;
  });
  let count = 0;
  for (const g of geos) count += g.getAttribute("position").count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let o = 0;
  for (const g of geos) {
    const k = g.getAttribute("position").count;
    pos.set(g.getAttribute("position").array, o * 3);
    nor.set(g.getAttribute("normal").array, o * 3);
    col.set(g.getAttribute("color").array, o * 3);
    o += k;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return out;
}

VehicleManager.register("jet", Jet);
