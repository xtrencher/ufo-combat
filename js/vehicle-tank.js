// (Round 13) Tanks on the shared vehicle framework (vehicles.js), and what
// every ground vehicle shares (GroundVehicle: the enemy tanks and AA
// vehicles of tanks.js and the missile trucks of ballistic.js build on it).
//
// Driving: tracks on the blocks. The hull sits on the ground under its four
// corners (pitch and roll follow the slope), climbs a one-block step, drops
// off a ledge (and lands with a thump), is stopped by anything higher (a
// wall, a tree trunk), crushes the leaves and plants in its way, is slowed
// by water and won't go into water deeper than its hull. W/S throttle (S
// brakes, then backs up), A/D turn the hull (it turns on the spot too).
// (Round 17: tracks climb two-block steps and slopes up to about 35
// degrees, slower uphill; fences and slabs are rolled over, trees knocked
// down; a hull wedged anywhere is nudged up or out; see _drive.)
// (Round 20.B: a step is one block again, and a wall the tracks touch is
// no longer ground they rest on (it lifted hulls up walls); a player
// drives off any ledge; faster; three rounds for the gun: AP, HE and the
// SUPER shell, X to switch, see TANK_AMMO.)
//
// The gun: the mouse aims; the turret traverses and the gun elevates toward
// the aim at their own (slow) rates, so a heavy turret takes a few seconds
// to come round. The fire control works out the range (what the crosshair
// is on) and the elevation the shell's arc needs; a circle shows where the
// shell will land right now, and slides onto the crosshair as the gun
// comes round. Left click fires the main gun (an HE shell on a ballistic
// arc: a tracer you can follow; reload 4-5 s), right click the machine gun
// (Round 14: the coax from its own barrel in the mantlet while the gun is
// on the aim; the modern tank's roof MG, swung round to the crosshair, at
// anything else), C pops the smoke launchers (a screen the enemy can't see
// through), V (or F5) the gunner's sight: a zoomed view along the gun with
// stadia and range marks and the rangefinder's reading. Firing: the barrel
// recoils, the hull rocks back, the muzzle flash, the dust ring off the
// ground around the tank and the muzzle smoke (effects.js tankFire).
//
// Armour: hits hurt the hull like any vehicle's (the HUD shows it); below
// half it smokes, below a quarter it burns; at nothing it cooks off: fire
// from the hatches, the big blast, the turret thrown off, a burning wreck.
//
// Online (js/net/vehicles.js, js/net/ground.js): the owner drives it and
// sends its pose (hull, turret, gun) with the vehicle states; its shots go
// to everyone as a "gfire" (the shell is flown everywhere, the owner's is
// the real one: its blast reaches everyone as an explosion).
import * as THREE from "three";
import { Vehicle, VehicleManager } from "./vehicles.js";
import { createTankModel } from "./tank-model.js";
import { IS_SOLID, IS_WET, IS_LEAVES, IS_REPLACEABLE, IS_LOG, IS_CHEST, IS_WALL_TORCH, SHAPE_OF, BLOCK, BLOCK_INFO, COLLISION_BOXES, BLOCK_LIMIT } from "./blocks.js";
import { effectsQuality } from "./effects.js";
import { WORLD_HEIGHT } from "./constants.js";
import { isLava } from "./content/nature.js";

export const SHELL_G = 20; // gravity on a shell (blocks/s^2)
// (Round 17) Climbing: the player asked that ground vehicles never get stuck
// on uneven ground ("they can slow down when going up a lot"). A tracked
// hull climbs a two-block step, a wheeled one (the missile trucks) a block
// and a bit; slopes up to MAX_CLIMB (about 35 degrees: a voxel hill's
// two-up-three-along), losing up to CLIMB_SLOW of its speed on the way up.
// (Round 20.B) The player: "tanks can drive up walls". A step is now one
// block for every ground vehicle (tracks a block and a bit, a slab's or a
// snow layer's worth over it; wheels a block): a two-block wall stops it,
// a staircase of one-block steps (and a voxel hill) is still climbed.
const TRACK_STEP = 1.3;
const WHEEL_STEP = 1.1;
// (Round 20.B) Ground under the tracks higher than this over the hull's
// floor there (its plane at that point) is a wall beside or ahead of it,
// not ground it rests on (see _restY): the tracks' outer edges and
// the belt's run past the corners reach a little outside the outline the
// driving checks use, and resting on whatever they were over lifted the
// hull onto any wall it touched (then, its floor raised, on up it).
const REST_REACH = 0.35; // (over stepUp)
// (Round 20.B) The longest move in one step of the driving checks: a fast
// hull's frame (or a slow frame) is cut into steps no longer than this, so
// nothing thin passes between two of them (see _drive).
const MOVE_STEP = 0.45;
const MAX_CLIMB = 0.62;
const CLIMB_SLOW = 0.6;
const MAX_TILT = 0.7; // (the hull's pitch as drawn)
const REST_STEP = 0.5; // (Round 18: how often along the hull the ground is read for it to rest on: _restGround)
const STUCK_TIME = 1.2; // seconds pushing without getting anywhere: see _watchStuck
const POST_MAX = 6; // the tallest post a hull pushes over (see _knock)
const DROP_MAX = 4; // the deepest drop a driverless one drives over (see _canMove; Round 20.B: a player drives off any height)
const FALL_SAFE = 30; // (Round 20.B) blocks/s down it lands at unhurt (about an 18-block fall; a thud and a jolt)
const ESCAPE_RUN = 10; // blocks of drivable ground that count as a way out of a pit (_escapes)
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// A solid block's height for the tracks: its collision box's top, never
// above one block (a fence or a wall is rolled over like a block; a slab is half).
const CELL_TOP = new Float32Array(BLOCK_LIMIT).fill(1);
for (let id = 0; id < BLOCK_LIMIT; id++) {
  const boxes = COLLISION_BOXES[id];
  if (boxes?.length) CELL_TOP[id] = Math.min(1, Math.max(...boxes.map((b) => b[4])));
}
const DEEP_WATER = 2.4; // deeper than this it won't drive in
const WRECK_TIME = 40; // seconds a burnt-out wreck stays
const SMOKE_COOLDOWN = 25;
const CHASE_TILT = 0.12; // (the chase view's look down past the turret)

// The drivable tanks (and the specs every ground vehicle reads). speed and
// reverse in blocks/s, accel and brake in blocks/s^2, turn (hull) and
// traverse (turret) in rad/s, elev the gun's rate, pitch limits in
// radians, reload in seconds, shell speed in blocks/s; damage: a direct
// hit's extra on what it strikes (the blast does the rest); radius: the
// shell's blast (what it digs and hurts), look: how big it looks.
// (Round 20.B: faster, "especially the Tiger": the battle tank 14 -> 17.5
// (+25%), the Tiger 8.5 -> 13 (+53%), reverse, acceleration and the hull's
// turn with them.)
// (Round 23: the player asked for faster shells: the guns' muzzle speed
// doubled, 240 -> 480 (Tiger) and 300 -> 600 (battle tank); every round
// scales with it (TANK_AMMO), the gravity on a shell is unchanged, so a
// shell drops a quarter as much over the same range. The AI's tanks keep
// their old, dodgeable shells: tanks.js ENEMY_SHELL.speedK.)
export const TANK_TYPES = {
  tiger: { id: "tiger", name: "Tiger heavy tank", short: "heavy WWII tank: thick armour, the long 88", paint: "grey", maxHealth: 460, speed: 13, reverse: 5.2, accel: 3.9, brake: 11, turn: 0.6, traverse: 0.42, elev: 0.28, minPitch: -0.14, maxPitch: 0.3, reload: 5, shellSpeed: 480, damage: 85, ufoDamage: 130, blast: 5.5, look: 9.5, zoom: 26, camBack: 13, camUp: 5.2, coax: 0.1, mass: 4 },
  mbt: { id: "mbt", name: "Main battle tank", short: "modern tank: fast, a stabilised 120 mm gun", paint: "olive", maxHealth: 400, speed: 17.5, reverse: 6.8, accel: 5.2, brake: 14, turn: 0.82, traverse: 0.85, elev: 0.45, minPitch: -0.16, maxPitch: 0.36, reload: 4, shellSpeed: 600, damage: 80, ufoDamage: 120, blast: 5, look: 9, zoom: 18, camBack: 14, camUp: 5.5, coax: 0.085, mass: 4 },
};

// (Round 20.B) The main gun's rounds. The player: "add different kinds of
// shells for the tank, including ones that blow things up: a super shell,
// like on the planes: bigger explosion, longer reload". X cycles them (as
// the jets' X switches to the super missile), 1 / 2 / 3 pick one; the HUD
// shows the round and its reload.
//   ap: armour-piercing (the standard round: the old shell's speed and
//       reload): a heavy direct hit, a small blast (a hole, not a crater).
//   he: high explosive: a lighter hit, a wide blast that digs a crater and
//       hurts everything round it; slower, a longer reload.
//   super: the heavy round: a direct hit near the super missile's and its
//       blast (SUPER_MISSILE.radius 14), slow (it arcs: aim high), the gun's
//       load and its own long reload (superReload: one at a time).
// Numbers per tank (the spec's damage, blast, speed, reload scaled), from ammoStats.
export const TANK_AMMO = {
  ap: { id: "ap", name: "AP", label: "AP shell", damage: 1.45, ufoDamage: 1.25, blast: 0.6, look: 0.8, speed: 1, reload: 1 },
  he: { id: "he", name: "HE", label: "HE shell", damage: 0.7, ufoDamage: 0.85, blast: 1.6, look: 1.6, speed: 0.8, reload: 1.3 },
  super: { id: "super", name: "SUPER", label: "SUPER shell", abs: { damage: 380, ufoDamage: 650, radius: 14, look: 42, speed: 300 }, reload: 1.4, superReload: 15 }, // (Round 23: 150 -> 300 m/s)
};
export const AMMO_ORDER = ["ap", "he", "super"];
const AMMO_SWAP = 1; // (Round 20.B) s to swap a loaded round for another kind
const _ammoCache = new Map();
// A round's numbers for a tank's spec: { id, name, label, damage,
// ufoDamage, radius, look, speed, reload, superReload }.
export function ammoStats(spec, id = "ap") {
  const a = TANK_AMMO[id] || TANK_AMMO.ap;
  const key = `${spec.id}:${a.id}`;
  let r = _ammoCache.get(key);
  if (r) return r;
  const abs = a.abs || {};
  r = {
    id: a.id,
    name: a.name,
    label: a.label,
    damage: abs.damage ?? Math.round((spec.damage ?? 60) * a.damage),
    ufoDamage: abs.ufoDamage ?? Math.round((spec.ufoDamage ?? spec.damage ?? 60) * a.ufoDamage),
    radius: abs.radius ?? Math.round((spec.blast ?? 4) * a.blast * 10) / 10,
    look: abs.look ?? Math.round((spec.look ?? 7) * a.look * 10) / 10,
    speed: abs.speed ?? Math.round((spec.shellSpeed ?? 240) * a.speed),
    reload: Math.round((spec.reload || 4) * a.reload * 10) / 10,
    superReload: a.superReload || 0,
  };
  _ammoCache.set(key, r);
  return r;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _u = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m4 = new THREE.Matrix4();
// (The aim's ray: kept apart from the scratch vectors the hit tests use.)
const _cam = new THREE.Vector3();
const _bo = new THREE.Vector3(); // (the hit tests' own)
const _bd = new THREE.Vector3();
const _sd = new THREE.Vector3(); // (the shells' own)
const _sm = new THREE.Vector3();
const _sb = new THREE.Vector3();
const _ip = new THREE.Vector3(); // (impactPoint's own)
const _iv = new THREE.Vector3();
const _id = new THREE.Vector3();
const _look = new THREE.Vector3();
const _mgA = new THREE.Vector3(); // (the machine guns' own)
const _mgB = new THREE.Vector3();
const _mgC = new THREE.Vector3();
const _mgQ = new THREE.Quaternion();
// (Round 14) The coax fires at the crosshair while the gun is within this of
// it (radians: the shell's superelevation at a kilometre and a little more);
// the roof MG's elevation limits.
const MG_CONE = 0.14;
const MG_PITCH = [-0.2, 1.1];
// (Round 14) A patrol's pace (of its top speed) and how near a player must be for it to drive.
const PATROL_THROTTLE = 0.3;
const PATROL_NEAR = 260;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
// Turns `cur` toward `want` (angles) by at most `rate`.
function slew(cur, want, rate) {
  const d = wrapAngle(want - cur);
  return cur + clamp(d, -rate, rate);
}

// The low-arc elevation (radians above the horizon) that puts a shell at
// speed v on a point dx away horizontally and dy higher; null out of range.
export function ballisticPitch(dx, dy, v, g = SHELL_G) {
  const v2 = v * v;
  const disc = v2 * v2 - g * (g * dx * dx + 2 * dy * v2);
  if (disc < 0 || dx < 1e-3) return dx < 1e-3 ? Math.atan2(dy, 1e-3) : null;
  return Math.atan((v2 - Math.sqrt(disc)) / (g * dx));
}

// (Round 23) The elevation that reaches the farthest point a shell at speed
// v can reach on the line to (dx, dy): for a point out of its range (the
// shell comes down short, on the way there).
export function reachPitch(dx, dy, v, g = SHELL_G) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2;
    if (ballisticPitch(dx * m, dy * m, v, g) !== null) lo = m;
    else hi = m;
  }
  return ballisticPitch(dx * lo, dy * lo, v, g) ?? Math.PI / 4;
}
// (Round 23) Nothing under the crosshair (the sky, a far haze): the gun is
// laid for this range along the line of sight (the battle sight), so the
// shell crosses the crosshair there. (It used to aim at the rangefinder's
// 1200-block limit, which a slow round could not reach: the SUPER shell
// went up at the gun's top elevation and flew far over everything.)
export const BATTLE_SIGHT = 500;

// ---------- Sounds (built here on the game's audio context) ----------

// A tank gun's report: a sharp crack, a deep boom, a rumble (falls off and
// lags with distance like an explosion's).
export function playTankGun(audio, distance = 0, size = 1, heavy = false) {
  if (!audio?.ctx) return;
  audio.playExplosion?.(distance, 0.9 * size);
  if (distance < 60) audio._hit?.({ type: "highpass", f: 2200, q: 0.7, d: 0.09, v: 0.5 * size * (1 - distance / 60), attack: 0.002 });
  // (Round 20.B) The super round: a long, deep roll after the crack, and the breech's clang.
  if (heavy && distance < 400) {
    const k = 1 - distance / 400;
    audio._hit?.({ type: "lowpass", f: 110, fEnd: 45, q: 0.8, d: 1.4, v: 0.75 * k, attack: 0.01 });
    if (distance < 40) audio._hit?.({ type: "bandpass", f: 900, q: 6, d: 0.25, v: 0.25 * (1 - distance / 40) }, 0.12);
  }
}

// The engine (a diesel's low thrum and the tracks' clatter) and the
// turret's traverse whine, for the vehicle the player drives: one loop.
class EngineSound {
  constructor(audio) {
    this.audio = audio;
    this.nodes = null;
  }
  _start() {
    const a = this.audio;
    const ctx = a?.ctx;
    if (!ctx || this.nodes) return;
    a._cat?.("weapons");
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(a._out || a.master);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    lp.connect(out);
    const o1 = ctx.createOscillator();
    o1.type = "sawtooth";
    o1.frequency.value = 34;
    const o2 = ctx.createOscillator();
    o2.type = "square";
    o2.frequency.value = 51;
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    o1.connect(lp);
    o2.connect(g2).connect(lp);
    // The tracks: filtered noise, louder with speed.
    // (a looping noise of its own: the shared one stops after its duration)
    let noise = null;
    if (a._noiseBuffer) {
      noise = ctx.createBufferSource();
      noise.buffer = a._noiseBuffer;
      noise.loop = true;
      noise.start();
    }
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 700;
    bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0;
    if (noise) noise.connect(bp).connect(ng).connect(out);
    // The traverse: a thin electric whine.
    const ow = ctx.createOscillator();
    ow.type = "triangle";
    ow.frequency.value = 820;
    const wg = ctx.createGain();
    wg.gain.value = 0;
    ow.connect(wg).connect(a._out || a.master);
    o1.start();
    o2.start();
    ow.start();
    this.nodes = { out, o1, o2, ng, ow, wg, noise };
  }
  set(on, rpm, speed, traverse) {
    if (!on) {
      if (this.nodes) {
        const n = this.nodes;
        const t = this.audio.ctx.currentTime;
        n.out.gain.setTargetAtTime(0, t, 0.15);
        n.wg.gain.setTargetAtTime(0, t, 0.05);
        setTimeout(() => {
          try {
            n.o1.stop();
            n.o2.stop();
            n.ow.stop();
            n.noise?.stop();
          } catch {}
        }, 600);
        this.nodes = null;
      }
      return;
    }
    this._start();
    const n = this.nodes;
    if (!n) return;
    const t = this.audio.ctx.currentTime;
    n.o1.frequency.setTargetAtTime(30 + rpm * 32, t, 0.12);
    n.o2.frequency.setTargetAtTime(45 + rpm * 48, t, 0.12);
    n.out.gain.setTargetAtTime(0.12 + rpm * 0.16, t, 0.12);
    n.ng.gain.setTargetAtTime(Math.min(0.35, speed * 0.03), t, 0.1);
    n.wg.gain.setTargetAtTime(Math.min(0.05, traverse * 0.12), t, 0.05);
    n.ow.frequency.setTargetAtTime(700 + traverse * 500, t, 0.05);
  }
}

// ---------- Shells ----------

// Every shell in flight (the main guns' HE, the enemy's): flown with
// gravity, a glowing tracer and a thin smoke trail; on what it strikes (the
// ground, a vehicle, a UFO, a creature, a player) it bursts. A shell of
// this machine's is real (its blast is the explosion everyone sees and
// feels; a direct hit adds its damage to what it struck); another
// machine's (`remote`) is drawn only, and vanishes where it lands.
export class ShellSystem {
  constructor(manager) {
    this.manager = manager;
    this.shells = [];
    this.driven = false; // (updated by the ground war each frame; else by the first tank)
    this.fired = 0;
    this.hits = []; // (tests: the last impacts { at, what, t })
    this._c = { hot: new THREE.Color(5, 3, 1.2), trail0: new THREE.Color(0.55, 0.53, 0.5), trail1: new THREE.Color(0.7, 0.69, 0.67), heHot: new THREE.Color(6, 2.6, 0.6), superHot: new THREE.Color(7, 1.4, 0.35), superCore: new THREE.Color(6, 5, 3.5), superTrail0: new THREE.Color(0.42, 0.4, 0.38), superTrail1: new THREE.Color(0.62, 0.6, 0.58), fire: new THREE.Color(5, 2.2, 0.6), fireEnd: new THREE.Color(0.9, 0.35, 0.1) };
  }

  // o: { pos, vel, owner (a vehicle), cause, damage, ufoDamage, radius, look, remote, targets, ammo }
  // (Round 20.B: ammo, the round's kind, "ap" | "he" | "super": how its tracer looks.)
  fire(o) {
    const s = { pos: o.pos.clone(), vel: o.vel.clone(), owner: o.owner || null, cause: o.cause || "tankshell", damage: o.damage ?? 60, ufoDamage: o.ufoDamage ?? o.damage ?? 60, radius: o.radius ?? 4, look: o.look ?? 7, remote: !!o.remote, age: 0, trail: 0, player: !!o.player, foes: o.foes || null, ammo: TANK_AMMO[o.ammo] ? o.ammo : "ap" };
    this.shells.push(s);
    this.fired++;
    if (this.shells.length > 40) this.shells.shift();
    return s;
  }

  update(dt) {
    const mgr = this.manager;
    const fx = mgr.effects;
    const world = mgr.world;
    const c = this._c;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.age += dt;
      // (Round 23: half the gravity before the step and half after it: the
      // exact parabola at any frame rate, the one the fire control works out.
      // The whole of it before the step put a shell up to a block under the
      // aim at long range, more at a low frame rate.)
      s.vel.y -= SHELL_G * dt * 0.5;
      const speed = s.vel.length();
      const step = speed * dt;
      const dir = _sd.copy(s.vel).divideScalar(speed || 1);
      let hit = null;
      let what = null;
      // The ground (and anything built).
      const bh = world.raycast(s.pos, dir, step, { solidOnly: true });
      if (bh) {
        hit = bh.distance;
        what = { kind: "ground" };
      }
      if (!s.remote) {
        // Vehicles (its own tank excepted), UFOs, creatures, players on foot.
        const vh = mgr.raycast(s.pos, dir, hit ?? step, s.owner);
      // (the hit tests keep to their own scratch vectors: dir is still the shell's)
        if (vh && (hit === null || vh.distance < hit)) {
          hit = vh.distance;
          what = { kind: "vehicle", ref: vh.vehicle };
        }
        const uh = mgr.ufos?.raycast(s.pos, dir, hit ?? step);
        if (uh && (hit === null || uh.distance < hit)) {
          hit = uh.distance;
          what = { kind: "ufo", ref: uh.ufo };
        }
        if (hit === null && s.age > 0.05) {
          const mid = _sm.copy(s.pos).addScaledVector(dir, step * 0.5);
          if (mgr.mobs?.sphereHit(mid, Math.max(0.8, step * 0.5))) {
            hit = step * 0.5;
            what = { kind: "mob" };
          }
          // (Players on foot: the shooter's foes, the local player, the remote ones as the AI sees them.)
          if (hit === null && s.foes) {
            for (const p of s.foes()) {
              if (p.dead || p.vehicle) continue;
              // (The body, as a 1-block sphere round the chest, against this step.)
              const pp = p.position;
              const t = clamp((pp.x - s.pos.x) * dir.x + (pp.y + 0.9 - s.pos.y) * dir.y + (pp.z - s.pos.z) * dir.z, 0, step);
              _sb.copy(s.pos).addScaledVector(dir, t);
              if (Math.hypot(_sb.x - pp.x, _sb.y - pp.y - 0.9, _sb.z - pp.z) < 1) {
                hit = t;
                what = { kind: "player" };
                break;
              }
            }
          }
        }
      }
      const tooFar = s.age > 9 || s.pos.y < -5 || s.pos.y > WORLD_HEIGHT + 300;
      if (hit !== null || tooFar) {
        const at = s.pos.clone().addScaledVector(dir, Math.max(0, (hit ?? 0) - 0.3));
        this.shells.splice(i, 1);
        if (hit !== null && !s.remote) this._impact(s, at, what);
        else if (hit !== null && s.remote) {
          fx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: 0.12, size0: 3, size1: 1, color0: c.hot, alpha: 0.8 });
          // (the owner's blast arrives as an explosion; the super round's fire column is drawn here too)
          if (s.ammo === "super") this._superFx(at);
        }
        continue;
      }
      s.pos.addScaledVector(dir, step);
      s.vel.y -= SHELL_G * dt * 0.5; // (Round 23: the second half, see above)
      // The tracer: a hot point and a streak behind it; a thin trail of smoke.
      // (Round 20.B: an HE round's is orange; the super round's a big red-hot
      // ball with a white core and a thick trail of smoke, easy to follow.)
      const sup = s.ammo === "super";
      const hot = sup ? c.superHot : s.ammo === "he" ? c.heHot : c.hot;
      const life = Math.max(0.05, dt * 1.2);
      fx.glow.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, life, size0: sup ? 2.6 : 0.9, size1: sup ? 1.4 : 0.5, color0: hot, alpha: 0.95 });
      fx.glow.spawn({ x: s.pos.x - dir.x * step * 0.5, y: s.pos.y - dir.y * step * 0.5, z: s.pos.z - dir.z * step * 0.5, life, size0: sup ? 1.8 : 0.6, size1: sup ? 0.9 : 0.3, color0: hot, alpha: 0.6 });
      if (sup) fx.glow.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, life, size0: 1.1, size1: 0.6, color0: c.superCore, alpha: 1 });
      s.trail += step;
      const spacing = (sup ? 1.4 : 3.5) / Math.max(0.35, effectsQuality.scale);
      if (s.trail > spacing) {
        s.trail = 0;
        if (sup) fx.smoke.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, vx: 0, vy: 0.4, vz: 0, life: 2.4, size0: 0.8, size1: 3.2, color0: c.superTrail0, color1: c.superTrail1, alpha: 0.5, drag: 1 });
        else fx.smoke.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, vx: 0, vy: 0.3, vz: 0, life: 0.9, size0: 0.35, size1: 1.4, color0: c.trail0, color1: c.trail1, alpha: 0.28, drag: 1.2 });
      }
    }
  }

  // (Round 20.B) The super round's blast, on top of the shell's own (the
  // dirt, the fireball and the shock, by its size: effects.js): a column of
  // fire rising from it and a ring of flame rolling out over the ground.
  _superFx(at) {
    const fx = this.manager.effects;
    if (!fx?.glow) return;
    const c = this._c;
    const q = Math.max(0.35, effectsQuality.scale);
    const r = (a, b) => a + Math.random() * (b - a);
    for (let i = 0, n = Math.round(46 * q) + 8; i < n; i++) fx.glow.spawn({ x: at.x + r(-3, 3), y: at.y + r(0, 4), z: at.z + r(-3, 3), vx: r(-2.5, 2.5), vy: r(10, 24), vz: r(-2.5, 2.5), life: r(1.2, 2.4), size0: r(4, 7), size1: r(8, 14), color0: c.fire, color1: c.fireEnd, alpha: 0.42, drag: 1.1 });
    for (let i = 0, n = Math.round(36 * q) + 8; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = r(18, 30);
      fx.glow.spawn({ x: at.x, y: at.y + 0.6, z: at.z, vx: Math.cos(a) * sp, vy: r(0.5, 2), vz: Math.sin(a) * sp, life: r(0.6, 1.1), size0: r(3, 5), size1: r(6, 9), color0: c.fire, color1: c.fireEnd, alpha: 0.35, drag: 2.2 });
    }
    fx.shockSphere?.(at, 3, 60, 0.7, 0.5);
  }

  _impact(s, at, what) {
    const mgr = this.manager;
    const fx = mgr.effects;
    this.hits.push({ at: at.clone(), what: what?.kind || "ground", t: performance.now() });
    if (this.hits.length > 8) this.hits.shift();
    if (what?.kind === "vehicle" && what.ref.alive) {
      const ok = what.ref.damage(s.damage, s.cause, s.player);
      if (ok && s.player && !what.ref.puppet) mgr.hitMarker?.();
    } else if (what?.kind === "ufo") {
      mgr.ufos.damage(what.ref, s.ufoDamage, s.player, at);
      if (s.player) mgr.hitMarker?.();
    }
    // (The blast: the crater, the fire, the shock; what it does to everyone near.)
    fx.explode(at, { radius: s.radius, source: s.cause, visual: s.look });
    if (s.ammo === "super") this._superFx(at);
  }

  clear() {
    this.shells.length = 0;
  }
}

// The shell system of a vehicle manager (made on first use).
export function shellsOf(manager) {
  return manager.shells || (manager.shells = new ShellSystem(manager));
}

// ---------- The overlay (crosshair, gun reticle, the gunner's sight) ----------

let overlayEl = null;
function overlay() {
  if (overlayEl || typeof document === "undefined") return overlayEl;
  const el = document.createElement("div");
  el.id = "tank-overlay";
  el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9;display:none;font-family:monospace;";
  el.innerHTML = `
<div class="to-sight" style="position:absolute;inset:0;display:none;background:radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 0, rgba(0,0,0,0) 38vmin, rgba(0,0,0,0.92) 39vmin);"></div>
<svg class="to-svg" width="100%" height="100%" style="position:absolute;inset:0;overflow:visible">
  <g class="to-cross" stroke="rgba(255,255,255,0.9)" stroke-width="1.5" fill="none">
    <path d="M-14 0 H-5 M5 0 H14 M0 -14 V-5 M0 5 V14"/>
    <circle r="1.5" fill="rgba(255,255,255,0.9)" stroke="none"/>
    <circle class="to-reload" r="22" stroke="rgba(255,200,80,0.85)" stroke-width="3" stroke-dasharray="0 999" transform="rotate(-90)"/>
  </g>
  <g class="to-gun" stroke="rgba(120,255,150,0.95)" stroke-width="2" fill="none">
    <circle r="11"/>
    <path d="M-17 0 H-11 M11 0 H17 M0 11 V17"/>
  </g>
  <g class="to-stadia" stroke="rgba(20,20,20,0.95)" stroke-width="2" fill="rgba(20,20,20,0.95)" style="display:none"></g>
</svg>
<div class="to-read" style="position:absolute;left:50%;top:50%;transform:translate(34px,-38px);color:#fff;font-size:13px;text-shadow:0 0 3px #000;white-space:nowrap"></div>`;
  document.body.appendChild(el);
  overlayEl = el;
  el._p = {
    sight: el.querySelector(".to-sight"),
    cross: el.querySelector(".to-cross"),
    reload: el.querySelector(".to-reload"),
    gun: el.querySelector(".to-gun"),
    stadia: el.querySelector(".to-stadia"),
    read: el.querySelector(".to-read"),
  };
  return el;
}

// The gunner's sight's stadia: the aiming triangles (Tiger) or the modern
// chevron and line, and the range marks down the side (where a shell
// falls short of the line of sight at 200-800 blocks without the fire
// control: the lead the old gunners worked with).
function stadiaSvg(kind, shellSpeed, fov, h) {
  const px = (ang) => (Math.tan(ang) / Math.tan((fov * Math.PI) / 360)) * (h / 2);
  let s = "";
  if (kind === "tiger") {
    s += `<path d="M-6 0 L0 -14 L6 0 Z"/>`;
    for (const k of [1, 2, 3]) s += `<path d="M${-k * 44 - 4} 0 L${-k * 44} -8 L${-k * 44 + 4} 0 Z"/><path d="M${k * 44 - 4} 0 L${k * 44} -8 L${k * 44 + 4} 0 Z"/>`;
  } else {
    s += `<path d="M-30 12 L0 0 L30 12" fill="none"/><path d="M-160 0 H-40 M40 0 H160" fill="none"/><path d="M0 18 V60" fill="none"/>`;
  }
  // The range marks: the drop at each range (an arc of speed v under SHELL_G).
  let marks = "";
  for (const r of [200, 400, 600, 800]) {
    const t = r / shellSpeed;
    const drop = 0.5 * SHELL_G * t * t;
    const y = px(Math.atan(drop / r));
    marks += `<path d="M-120 ${y.toFixed(1)} H-100" fill="none"/><text x="-136" y="${(y + 4).toFixed(1)}" font-size="11" stroke="none">${r / 100}</text>`;
  }
  return s + marks;
}

// ---------- The ground vehicle ----------

export class GroundVehicle extends Vehicle {
  constructor(manager, data = {}, opts = {}) {
    const spec = opts.spec || TANK_TYPES[data.kind] || TANK_TYPES.mbt;
    super(manager, { type: opts.type || "tank", name: opts.name || spec.name, radius: opts.radius ?? 3.6, maxHealth: opts.maxHealth ?? spec.maxHealth });
    this.spec = spec;
    this.kind = opts.kind || data.kind || spec.id;
    this.paint = data.paint || opts.paint || spec.paint || "olive";
    this.model = createTankModel(opts.model || this.kind, { paint: this.paint });
    this.root.add(this.model.root);
    this.hull = null; // (no aircraft hull: an oriented box, see raycast below)
    this.mass = spec.mass ?? 4;
    this.isGround = true;
    // (Round 23) A closed, armoured hull: the creatures leave a player inside
    // it alone (js/shelter.js). Not the missile truck's open cab.
    this.enclosed = opts.enclosed ?? !/tel$/.test(this.type);
    this.cameraModes = ["chase", "sight"];
    this.q = new THREE.Quaternion();
    if (Array.isArray(data.pos)) this.pos.fromArray(data.pos);
    if (Number.isFinite(data.health)) this.health = Math.max(1, Math.min(this.maxHealth, data.health));
    this.yaw = Number.isFinite(data.yaw) ? data.yaw : 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.yawRate = 0;
    this.vy = 0;
    this.turretYaw = Number.isFinite(data.turret) ? data.turret : 0; // (relative to the hull)
    if (typeof data.tookKey === "string") this.tookKey = data.tookKey;
    if (data.missionTank) this.missionTank = true;
    this.gunPitch = 0;
    this.trackL = 0;
    this.trackR = 0;
    this.recoil = 0;
    this.flashT = 9;
    this.kick = { x: 0, z: 0, vx: 0, vz: 0 }; // (the hull rocking: pitch, roll)
    this.reloadT = 0;
    // (Round 20.B) The round in the gun (TANK_AMMO), the load it was
    // reloading for (the reload ring's full turn), the super round's own reload.
    this.ammo = TANK_AMMO[data.ammo] ? data.ammo : "ap";
    this.reloadFull = spec.reload || 4;
    this.superT = 0;
    this.coaxT = 0;
    this.mgYaw = 0; // (Round 14: the roof MG's bearing on its ring (turret frame) and elevation)
    this.mgPitch = 0;
    this.mgFlashT = 9;
    this.mgWhich = "coax";
    this.smokeT = 0;
    this.time = Math.random() * 10;
    this.fxT = 0;
    this.onGround = true;
    this.inWater = false;
    this.half = { x: this.model.width / 2, y: this.model.height / 2, z: this.model.length / 2 };
    this.hitRadius = Math.hypot(this.half.x, this.half.z) * 0.85;
    this.enterRadius = this.half.z + 0.5;
    this.radius = Math.max(this.half.x, this.half.z);
    this.cookT = -1; // (destroyed: the cook-off's clock)
    this._lastRoll = { x: NaN, z: NaN, y: NaN };
    this.settle(true);
  }

  get bottom() {
    return 0;
  }
  get airborne() {
    return false;
  }

  seatPosition(out = new THREE.Vector3()) {
    // (The commander's hatch: the player's body rides inside, out of the way.)
    return out.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  // ---------- The ground under it ----------

  // The ground's top at (x, z), searching down from y.
  // (Round 16) Through water and lava to the bed: the manager's groundBelow
  // stops on a liquid's surface (an aircraft lands on it), which let tanks
  // and trucks drive across lakes and the sea on top of the water.
  // (Round 17) A block's own height (a slab is half a block; a fence or a
  // wall counts as one block, not its 1.5: a hull rolls over it), and leaves
  // are no ground (the hull crushes them as it goes).
  _ground(x, z, y) {
    const w = this.manager.world;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    if (!w.getChunk(bx >> 4, bz >> 4)) return this.manager.groundBelow(x, y, z);
    for (let by = Math.min(WORLD_HEIGHT - 1, Math.floor(y)); by >= 0; by--) {
      const id = w.getBlock(bx, by, bz);
      if (IS_SOLID[id] && !IS_LEAVES[id]) return by + CELL_TOP[id];
    }
    return 0;
  }

  // (Round 17) The highest step this hull climbs: two blocks on tracks, a
  // block and a bit on wheels (the missile trucks).
  get stepUp() {
    return this.spec.stepUp ?? (this.kind === "tel" ? WHEEL_STEP : TRACK_STEP);
  }

  // The heights under the four corners (front left, front right, back left,
  // back right) and the middle, for a hull at (x, z) heading yaw, searched
  // from height `from`.
  _footprint(x, z, yaw, from, out) {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    const L = this.half.z * 0.86;
    const W = this.half.x * 0.8;
    out.fl = this._ground(x + fx * L - rx * W, z + fz * L - rz * W, from);
    out.fr = this._ground(x + fx * L + rx * W, z + fz * L + rz * W, from);
    out.bl = this._ground(x - fx * L - rx * W, z - fz * L - rz * W, from);
    out.br = this._ground(x - fx * L + rx * W, z - fz * L + rz * W, from);
    out.c = this._ground(x, z, from);
    out.ff = this._ground(x + fx * (L + 0.6), z + fz * (L + 0.6), from);
    out.bb = this._ground(x - fx * (L + 0.6), z - fz * (L + 0.6), from);
    return out;
  }

  // ---------- (Round 18) Resting on the ground ----------
  // The hull's height was the higher of the ground under its middle and the
  // mean of the ground under its four corners, and its pitch the corners'
  // slope: on a slope of steps, across a step or over a block under a track
  // the tracks sank into the ground (and flickered there), and over a crest
  // both ends hung in the air. Now it rests as a rigid body on the model's
  // own bottom (tank-model.js profile: the belt rising round the sprocket
  // and the idler, a truck's tyres): the ground is read along each track
  // (both its edges) every REST_STEP, and the hull sits on the highest of it.

  // The stations along the hull (a: ahead of the middle, its slice
  // [a - REST_STEP / 2, a + REST_STEP / 2] and the model's lowest bottom in
  // it) and the lines across (b: right of the middle: each track's edges, a
  // truck's tyres' edges), made once.
  _restLayout() {
    if (this._rl) return this._rl;
    const m = this.model;
    const lay = m.layout || {};
    const half = REST_STEP / 2;
    const stations = [];
    const K = Math.floor((this.half.z + 0.6) / REST_STEP);
    for (let k = -K; k <= K; k++) {
      const a = k * REST_STEP;
      let pmin = Infinity;
      const bottom = []; // [a', the model's bottom there] across the slice
      if (m.profile) {
        for (let t = -half; t <= half + 1e-6; t += 0.1) {
          const pb = m.profile(a + t);
          if (pb < 3) bottom.push(a + t, pb);
          pmin = Math.min(pmin, pb);
        }
      } else if (Math.abs(a) <= this.half.z * 0.86) {
        pmin = 0;
        bottom.push(a - half, 0, a + half, 0);
      }
      // (Within the corners, as the footprint the driving checks use; past
      // them only where the belt still runs low: the sprocket and the idler
      // rising over a wall must not lift the hull up it.)
      if (pmin < 3 && (Math.abs(a) <= this.half.z * 0.86 || pmin < 0.15)) stations.push({ a, a0: a - half, a1: a + half, p: pmin, bottom });
    }
    const lines = [];
    const edges = (x, w) => lines.push(x - w / 2 + 0.02, x + w / 2 - 0.02, -x - w / 2 + 0.02, -x + w / 2 - 0.02);
    if (lay.track) edges(lay.track.x, lay.track.w);
    else if (lay.wheels) {
      for (const x of new Set(lay.wheels.list.map((w) => Math.abs(w[2])))) edges(x, lay.wheels.w);
    } else lines.push(-this.half.x * 0.8, this.half.x * 0.8);
    this._rl = { stations, lines: [...new Set(lines.map((b) => Math.round(b * 100) / 100))] };
    return this._rl;
  }

  // The ground's height under every station's slice and line, for the hull
  // where it is now: read at both ends of each slice (a slice is shorter
  // than a block: whatever cells it is over, their tops are read), the
  // higher one; where they differ (an edge under the slice), also under
  // each point of the model's bottom across it (k.fine), so the hull rests
  // on the edge itself, not a slice's length over the lower side. (Read
  // again when it has moved or turned, and now and then.)
  _restGround(from) {
    const { stations, lines } = this._restLayout();
    const nl = lines.length;
    const k = this._rk || (this._rk = { x: NaN, z: NaN, yaw: NaN, n: 0, from: NaN, h: new Float32Array(stations.length * nl), e: new Float32Array(2 * nl), fine: new Array(stations.length * nl).fill(null) });
    if (Math.abs(k.x - this.pos.x) < 0.01 && Math.abs(k.z - this.pos.z) < 0.01 && Math.abs(k.yaw - this.yaw) < 0.002 && Math.abs(k.from - from) < 0.5 && ++k.n < 20) return k.h;
    k.x = this.pos.x;
    k.z = this.pos.z;
    k.yaw = this.yaw;
    k.from = from;
    k.n = 0;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const read = (a, out, o) => {
      for (let j = 0; j < nl; j++) out[o + j] = this._ground(this.pos.x + fx * a - fz * lines[j], this.pos.z + fz * a + fx * lines[j], from);
    };
    const e = k.e;
    let lastA1 = NaN;
    for (let s = 0; s < stations.length; s++) {
      const st = stations[s];
      // (the slice's back end: the last one's front end when they meet)
      if (Math.abs(st.a0 - lastA1) < 1e-6) e.copyWithin(0, nl, 2 * nl);
      else read(st.a0, e, 0);
      read(st.a1, e, nl);
      lastA1 = st.a1;
      for (let j = 0; j < nl; j++) {
        const i = s * nl + j;
        k.h[i] = Math.max(e[j], e[nl + j]);
        k.fine[i] = null;
        if (e[j] === e[nl + j]) continue;
        const bt = st.bottom;
        const f = new Float32Array(bt.length / 2);
        for (let q = 0; q < bt.length; q += 2) f[q / 2] = this._ground(this.pos.x + fx * bt[q] - fz * lines[j], this.pos.z + fz * bt[q] + fx * lines[j], from);
        k.fine[i] = f;
      }
    }
    return k.h;
  }

  // The height the hull rests at at its pitch and roll now: its bottom over
  // the ground everywhere under it, touching the highest of it.
  _restY(from = this.pos.y + this.stepUp + 0.9, all = false) {
    const { stations, lines } = this._restLayout();
    const h = this._restGround(from);
    const tp = Math.tan(this.pitch);
    const tr = Math.tan(this.roll);
    // (Round 20.B: only ground the hull can be on, see _restUsable; none at
    // all, as when a block was put into the whole hull: everything, as before.)
    const cap = all ? Infinity : this.stepUp + REST_REACH;
    const y0 = this.pos.y;
    let y = -Infinity;
    let i = 0;
    for (const st of stations) {
      // (the bottom's lowest across the slice, tilted)
      let lowA = Infinity;
      const bt = st.bottom;
      for (let j = 0; j < bt.length; j += 2) lowA = Math.min(lowA, bt[j + 1] + bt[j] * tp);
      for (const b of lines) {
        const f = this._rk.fine[i];
        let need = -Infinity;
        if (f) {
          // (an edge under it: point by point)
          for (let q = 0; q < f.length; q++) if (f[q] - (y0 + bt[2 * q] * tp + b * tr) <= cap) need = Math.max(need, f[q] - bt[2 * q + 1] - bt[2 * q] * tp);
          need -= b * tr;
        } else if (h[i] - (y0 + st.a * tp + b * tr) <= cap) need = h[i] - b * tr - lowA;
        i++;
        if (need > y) y = need;
      }
    }
    if (y === -Infinity && !all) return this._restY(from, true);
    return y;
  }

  // The pitch it settles to, as a rigid hull on its tracks: on the line
  // over the ground under it (the upper hull of the ground less the model's
  // bottom, along it) that passes under its middle. On a slope or in a dip
  // that is the slope, as before; over a crest or a step's edge it rests on
  // the edge and the higher side, a bump under its middle tips it the way
  // it leans.
  _restPitch(from = this.pos.y + this.stepUp + 0.9) {
    const { stations, lines } = this._restLayout();
    const h = this._restGround(from);
    const pts = [];
    let i = 0;
    // (Round 20.B: a wall beside or ahead of it is no ground to rest on, see _restY.)
    const tp = Math.tan(this.pitch);
    const tr = Math.tan(this.roll);
    const cap = this.stepUp + REST_REACH;
    for (const st of stations) {
      let top = -Infinity;
      for (let j = 0; j < lines.length; j++, i++) if (h[i] - (this.pos.y + st.a * tp + lines[j] * tr) <= cap) top = Math.max(top, h[i]);
      if (top > -Infinity) pts.push([st.a, top - st.p]);
    }
    if (pts.length < 2) return this.pitch;
    const hull = [];
    for (const q of pts) {
      while (hull.length >= 2) {
        const a = hull[hull.length - 2];
        const b = hull[hull.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0) hull.pop();
        else break;
      }
      hull.push(q);
    }
    const slope = (a, b) => (b[1] - a[1]) / (b[0] - a[0]);
    for (let j = 0; j + 1 < hull.length; j++) {
      const a = hull[j];
      const b = hull[j + 1];
      if (b[0] <= 0) continue;
      if (a[0] < 0) return Math.atan(slope(a, b));
      if (j > 0) {
        // The middle on a corner of it: the flatter side (the way it leans now on a tie).
        const s0 = slope(hull[j - 1], a);
        const s1 = slope(a, b);
        if (Math.abs(Math.abs(s0) - Math.abs(s1)) < 1e-6) return Math.atan(this.pitch * s1 >= 0 ? s1 : s0);
        return Math.atan(Math.abs(s0) < Math.abs(s1) ? s0 : s1);
      }
      return Math.atan(slope(a, b));
    }
    return this.pitch;
  }

  // (Round 20.B) The roll it settles to, as _restPitch across: the highest
  // ground under each line along the tracks (at the pitch now, less the
  // model's bottom), and the line over them under its middle: one track on
  // a ledge, the other on the ground below, tips it toward the low side.
  // null: no ground read under one side (the caller keeps the corners').
  _restRoll(from = this.pos.y + this.stepUp + 0.9) {
    const { stations, lines } = this._restLayout();
    const h = this._restGround(from);
    const nl = lines.length;
    const tp = Math.tan(this.pitch);
    const tr = Math.tan(this.roll);
    const cap = this.stepUp + REST_REACH;
    const top = this._rrTop || (this._rrTop = new Float32Array(nl));
    top.fill(-Infinity);
    let i = 0;
    for (const st of stations) {
      for (let j = 0; j < nl; j++, i++) {
        const g = h[i];
        if (g - (this.pos.y + st.a * tp + lines[j] * tr) > cap) continue;
        const v = g - st.a * tp - st.p;
        if (v > top[j]) top[j] = v;
      }
    }
    const pts = [];
    for (let j = 0; j < nl; j++) if (top[j] > -Infinity) pts.push([lines[j], top[j]]);
    pts.sort((a, b) => a[0] - b[0]);
    if (pts.length < 2 || pts[0][0] >= 0 || pts[pts.length - 1][0] <= 0) return null;
    const hull = [];
    for (const q of pts) {
      while (hull.length >= 2) {
        const a = hull[hull.length - 2];
        const b = hull[hull.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0) hull.pop();
        else break;
      }
      hull.push(q);
    }
    for (let j = 0; j + 1 < hull.length; j++) {
      const a = hull[j];
      const b = hull[j + 1];
      if (b[0] < 0) continue;
      return Math.atan((b[1] - a[1]) / (b[0] - a[0]));
    }
    return null;
  }

  // (Round 17) The points of the hull's outline, in its own frame: [along
  // (forward +), across (right +), limit]. The limit is how far above the
  // hull's floor the ground may rise under it: a step at the front and back
  // edges, a little more under the sides.
  _outline() {
    if (this._ol) return this._ol;
    const L = this.half.z * 0.86;
    const W = this.half.x * 0.8;
    const out = [];
    const nw = Math.max(2, Math.ceil((2 * W) / 0.8));
    for (let i = 0; i <= nw; i++) {
      const b = -W + (2 * W * i) / nw;
      out.push([L, b, 0], [-L, b, 0]);
    }
    const nl = Math.max(2, Math.ceil((2 * L) / 0.8));
    for (let i = 1; i < nl; i++) {
      const a = -L + (2 * L * i) / nl;
      out.push([a, -W, 0.3], [a, W, 0.3]);
    }
    this._ol = out;
    return out;
  }

  // (Round 17) Would the hull moved to (x, z, yaw) run into something? A
  // point of its outline is in the way where the ground there rises higher
  // above the hull's floor (its plane now: on a slope, the slope) than it
  // can climb, and only where that ground is new to the hull: outside its
  // outline now, and higher than under that point now. So nothing gets in
  // through the edges, and a hull with something in it already (a block put
  // against it, a lamp post it was set down on, a wall it was nudged
  // against) may still move off it, never further into anything new.
  // (Round 13 to 16 measured every point from the hull's middle height: a
  // long hull on a gentle slope met the hill ahead as a wall, and one with
  // anything in its outline could not move at all.)
  _snagged(x, z, yaw, from) {
    const step = this.stepUp;
    const tp = Math.tan(this.pitch);
    const tr = Math.tan(this.roll);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const ox = -Math.sin(this.yaw);
    const oz = -Math.cos(this.yaw);
    const L = this.half.z * 0.86 + 1e-3;
    const W = this.half.x * 0.8 + 1e-3;
    for (const [a, b, extra] of this._outline()) {
      const px = x + fx * a - fz * b;
      const pz = z + fz * a + fx * b;
      const h = this._ground(px, pz, from);
      const floor = this.pos.y + a * tp + b * tr;
      if (h - floor <= step + extra) continue;
      // (Under the hull already: not new.)
      const dx = px - this.pos.x;
      const dz = pz - this.pos.z;
      if (Math.abs(dx * ox + dz * oz) <= L && Math.abs(-dx * oz + dz * ox) <= W) continue;
      const h0 = this._ground(this.pos.x + ox * a - oz * b, this.pos.z + oz * a + ox * b, from);
      if (h > h0 + 0.05) return true;
    }
    return false;
  }

  // (Round 17) The hull's pitch and roll at rest on footprint fp (unclamped).
  _tilt(fp) {
    const p = Math.atan2((fp.fl + fp.fr - fp.bl - fp.br) / 2, this.half.z * 1.72);
    const r = Math.atan2((fp.fr + fp.br - fp.fl - fp.bl) / 2, this.half.x * 1.6);
    return [p, r];
  }

  // Sets it down on the ground where it is (a new or loaded vehicle).
  settle(force = false) {
    const w = this.manager.world;
    if (!w.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4) && !force) return;
    const fp = this._footprint(this.pos.x, this.pos.z, this.yaw, this.pos.y + 3, this._fp || (this._fp = {}));
    this._attitude(fp, 1, this.pos.y + 3);
    // (Round 18: at rest on it at that attitude, see _restY.)
    const g = this._restY(this.pos.y + 3);
    if (Number.isFinite(g) && (force || g > this.pos.y)) this.pos.y = g;
    this._place();
  }

  _attitude(fp, k, from) {
    // (Round 17: a little steeper than before, as far as it now climbs.)
    // (Round 18: the pitch as a rigid hull rests, _restPitch.)
    // (Round 20.B: the roll too, _restRoll: it was the corners' slope, which
    // missed a ledge under a track's outer edge: the hull rested on that
    // edge level, and the step beside it counted from there.)
    const tr = this._restRoll(from) ?? this._tilt(fp)[1];
    const tp = this._restPitch(from);
    const p = clamp(tp, -MAX_TILT, MAX_TILT);
    const r = clamp(tr, -0.5, 0.5);
    this.pitch += (p - this.pitch) * k;
    this.roll += (r - this.roll) * k;
  }

  // Leaves and plants inside the hull (a little ahead of it) are crushed.
  // (Round 17) And a tree in its way is knocked down: its trunk and the
  // leaves round its top (a trunk is a post a hull can't climb, and tanks
  // got stuck in every forest). Only trees: logs with leaves on top, not a
  // log wall or a house's posts.
  _crush(x, z, yaw) {
    const mgr = this.manager;
    const w = mgr.world;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    const y0 = Math.floor(this.pos.y + 0.3);
    const edits = [];
    let felled = 0;
    const seen = this._fellSeen || (this._fellSeen = new Set());
    seen.clear();
    // (Round 17: farther ahead the faster it goes, so a trunk is down before the hull reaches it.)
    const ahead = 1.2 + Math.max(0, this.speed) * 0.3;
    const behind = Math.max(0, -this.speed) * 0.3;
    for (let a = -this.half.z - behind; a <= this.half.z + ahead; a += 0.9) {
      for (let b = -this.half.x; b <= this.half.x; b += 0.9) {
        const bx = Math.floor(x + fx * a + rx * b);
        const bz = Math.floor(z + fz * a + rz * b);
        for (let y = y0; y <= y0 + Math.ceil(this.model.height); y++) {
          const id = w.getBlock(bx, y, bz);
          if (!id || IS_WET[id] || isLava(id)) continue; // (Round 16: lava is no `liquid`: it was crushed away like grass)
          if (IS_LEAVES[id] || ((IS_REPLACEABLE[id] || SHAPE_OF[id] === 1) && !IS_SOLID[id])) {
            if (edits.length < 120) edits.push(bx, y, bz, BLOCK.AIR);
          } else if (IS_SOLID[id] && felled < 3 && !seen.has(bx * 65536 + bz)) {
            seen.add(bx * 65536 + bz);
            if ((IS_LOG[id] && this._fell(bx, y, bz, edits)) || this._knock(bx, y, bz, edits)) felled++;
          }
        }
      }
    }
    if (edits.length) {
      w.setBlocks(edits);
      if (felled) mgr.audio?.playBreak?.("wood");
      else if (Math.random() < 0.3) mgr.audio?.playBreak?.("grass");
    }
  }

  // (Round 17) The tree whose trunk has a log at (bx, by, bz): its trunk and
  // the leaves round its top go into `edits` (true), or nothing (false: not
  // a tree, e.g. a log wall, a house's corner post, a log pile).
  _fell(bx, by, bz, edits) {
    const w = this.manager.world;
    let y0 = by;
    while (y0 > 1 && IS_LOG[w.getBlock(bx, y0 - 1, bz)]) y0--;
    let y1 = by;
    while (y1 < WORLD_HEIGHT - 2 && y1 - y0 < 30 && IS_LOG[w.getBlock(bx, y1 + 1, bz)]) y1++;
    // (A tree stands on the ground: no log wall beside the trunk at its foot.)
    let side = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (IS_LOG[w.getBlock(bx + dx, y0, bz + dz)]) side++;
    if (side > 1) return false;
    let leaves = 0;
    for (let y = y1 - 1; y <= y1 + 2; y++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (IS_LEAVES[w.getBlock(bx + dx, y, bz + dz)]) leaves++;
    if (leaves < 4) return false;
    for (let y = y0; y <= y1; y++) edits.push(bx, y, bz, BLOCK.AIR);
    // The crown round the top (the leaves it held; others' leaves farther off stay).
    for (let y = y1 - 3; y <= y1 + 3; y++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (edits.length >= 600) return true;
          if (IS_LEAVES[w.getBlock(bx + dx, y, bz + dz)]) edits.push(bx + dx, y, bz + dz, BLOCK.AIR);
        }
      }
    }
    return true;
  }

  // (Round 17) A post in the hull's way is pushed over: a column one block
  // wide standing on its own (nothing solid beside it all the way up),
  // higher than the hull climbs and at most POST_MAX high (a village's lamp
  // post, a fence post, a stack of hay, a log post): its blocks and the
  // torches on it go into `edits` (true). Not a wall, a house's corner, a
  // pillar of a building, nothing hard (obsidian, bedrock) and no chest.
  _knock(bx, by, bz, edits) {
    const w = this.manager.world;
    const alone = (y) => {
      for (const [dx, dz] of SIDES) {
        const n = w.getBlock(bx + dx, y, bz + dz);
        if (IS_SOLID[n] && !IS_LEAVES[n]) return false;
      }
      return true;
    };
    const ok = (id) => IS_SOLID[id] && !IS_LEAVES[id] && !IS_CHEST[id] && (BLOCK_INFO[id]?.hardness ?? 1) >= 0 && (BLOCK_INFO[id]?.hardness ?? 1) <= 10;
    if (!alone(by)) return false;
    let y0 = by;
    while (y0 > 1 && ok(w.getBlock(bx, y0 - 1, bz)) && alone(y0 - 1)) y0--;
    let y1 = by;
    while (y1 < WORLD_HEIGHT - 2 && y1 - y0 < POST_MAX && ok(w.getBlock(bx, y1 + 1, bz)) && alone(y1 + 1)) y1++;
    const height = y1 - y0 + 1;
    if (height <= this.stepUp || height > POST_MAX || IS_SOLID[w.getBlock(bx, y1 + 1, bz)]) return false;
    for (let y = y0; y <= y1; y++) if (!ok(w.getBlock(bx, y, bz))) return false;
    for (let y = y0; y <= y1; y++) edits.push(bx, y, bz, BLOCK.AIR);
    // (The torches on its sides and its top.)
    for (const [dx, dz] of SIDES) for (let y = y0; y <= y1 + 1; y++) if (IS_WALL_TORCH[w.getBlock(bx + dx, y, bz + dz)]) edits.push(bx + dx, y, bz + dz, BLOCK.AIR);
    const cap = w.getBlock(bx, y1 + 1, bz);
    if (cap && !IS_SOLID[cap] && !IS_WET[cap] && !isLava(cap)) edits.push(bx, y1 + 1, bz, BLOCK.AIR);
    return true;
  }

  // The water at (x, z): how deep it is over the ground (0: dry).
  _water(x, z, groundY) {
    const w = this.manager.world;
    let d = 0;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    // (Round 20.B: from a hair above it: a hull resting on the bed sits a
    // rounding error under the block's top, and read the bed itself as dry.)
    for (let y = Math.floor(groundY + 0.05); y < groundY + 4; y++) {
      const id = w.getBlock(bx, y, bz);
      if (!IS_WET[id] && !isLava(id)) break; // (Round 16: lava is no `liquid`, deep lava stops it too)
      d++;
    }
    return d;
  }

  // (Round 17) Whether the hull may move to (x, z, yaw): nothing in the way
  // (see _snagged), not up a slope steeper than MAX_CLIMB (steeper than now,
  // in the way it is going), not into water over its deck. fp: the
  // footprint there (filled in). dir: 1 forward, -1 back, 0 turning.
  _canMove(x, z, yaw, dir, throttle, fp) {
    const from = this.pos.y + this.stepUp + 0.9;
    this._footprint(x, z, yaw, from, fp);
    const deep = this._water(x, z, fp.c) > DEEP_WATER;
    if ((deep && !this.inWater) || (deep && this._water(this.pos.x, this.pos.z, fp.c) <= DEEP_WATER && throttle !== 0)) return false;
    // (Turning on the spot climbs nothing: a hull on a steep slope may always turn.)
    if (dir) {
      const [p] = this._tilt(fp);
      if (p * dir > MAX_CLIMB && Math.abs(p) > Math.abs(this._tp ?? this.pitch) + 1e-3) return false;
      // Not over a drop that would hurt it (a cliff, a ravine's edge: it fell
      // in and could never climb out); down a slope is fine.
      // (Round 20.B: the player: "once you've driven up onto it, you can't get
      // down". Driven by a player it goes off any ledge (it lands with a
      // thud, unhurt from as high as FALL_SAFE allows); never over the void.
      // The AI and convoys keep away from big drops as before.)
      const L = this.half.z * 0.86;
      const lead = dir > 0 ? Math.max(fp.ff, fp.fl, fp.fr) : Math.max(fp.bb, fp.bl, fp.br);
      if (lead <= 0 && this.pos.y > 2) return false;
      if (!this.occupied && this.pos.y + dir * L * Math.tan(this.pitch) - lead > DROP_MAX) return false;
    }
    return !this._snagged(x, z, yaw, from);
  }

  // (Round 17) Is there a way out from here: a line of ground it can drive
  // (no step it can't climb, no slope too steep, no drop that hurts, no deep
  // water) for ESCAPE_RUN blocks in any of eight directions?
  _escapes() {
    const run = ESCAPE_RUN;
    const k = Math.tan(MAX_CLIMB) * 3 + 0.5;
    for (let i = 0; i < 8; i++) {
      const dx = Math.sin((i * Math.PI) / 4);
      const dz = Math.cos((i * Math.PI) / 4);
      const hs = [this.pos.y];
      let ok = true;
      for (let s = 1; s <= run && ok; s++) {
        const x = this.pos.x + dx * s;
        const z = this.pos.z + dz * s;
        const prev = hs[hs.length - 1];
        const h = this._ground(x, z, prev + this.stepUp + 0.9);
        if (h - prev > this.stepUp || prev - h > DROP_MAX || this._water(x, z, h) > DEEP_WATER) ok = false;
        else if (hs.length >= 3 && h - hs[hs.length - 3] > k) ok = false;
        hs.push(h);
      }
      if (ok) return true;
    }
    return false;
  }

  // One step of driving: throttle -1..1, steer -1..1 (A +1: left).
  _drive(dt, throttle, steer, brake = false) {
    const S = this.spec;
    const mgr = this.manager;
    // (Round 20.B) Faster hulls: a frame's move longer than MOVE_STEP (a
    // fast tank, or a slow frame) is driven in shorter steps, so the checks
    // see everything it passes (a post, a thin wall) and it lands on every step.
    const far = Math.max(Math.abs(this.speed), S.speed * Math.abs(throttle)) * dt;
    if (far > MOVE_STEP && !this._subStep) {
      const n = Math.min(8, Math.ceil(far / MOVE_STEP));
      this._subStep = true;
      try {
        for (let i = 0; i < n; i++) this._drive(dt / n, throttle, steer, brake);
      } finally {
        this._subStep = false;
      }
      return;
    }
    // (Round 17) A driverless one (the AI, a convoy, a patrol) that has been
    // pushing against something backs off a little, turning, then goes on.
    if (this._backT > 0 && !this.occupied) {
      this._backT -= dt;
      if (throttle !== 0 || steer !== 0) {
        throttle = -0.6 * (this._backDir || 1);
        steer = this._backSteer || 1;
        brake = false;
      }
    }
    // (Round 16) Fording: slow in shallow water, slower the deeper it gets;
    // in water over the engine deck it drowns and the tracks stop.
    const water = this.flooded ? 0 : this.inWater ? (this.depth >= 2 ? 0.28 : 0.45) : 1;
    // (Round 17) Slower up a slope: the steeper, the slower (CLIMB_SLOW of
    // its speed lost at the steepest it climbs); downhill as on the flat.
    const dirNow = throttle > 0 ? 1 : throttle < 0 ? -1 : 0;
    const climb = clamp((this.pitch * dirNow) / MAX_CLIMB, 0, 1);
    const hill = 1 - CLIMB_SLOW * climb;
    let target = throttle > 0 ? throttle * S.speed * water * hill : throttle < 0 ? throttle * S.reverse * water * hill : 0;
    if (brake) target = 0;
    // (Braking or reversing against the motion is stronger than speeding up.)
    const against = Math.sign(target - this.speed) !== Math.sign(this.speed) && Math.abs(this.speed) > 0.1;
    const rate = (against || target === 0 ? S.brake : S.accel) * dt;
    this.speed += clamp(target - this.speed, -rate, rate);
    // The hull turns on its tracks (slower at speed, a little).
    const turn = steer * S.turn * (1 - Math.min(0.35, Math.abs(this.speed) / (S.speed * 3)));
    this.yawRate += (turn - this.yawRate) * Math.min(1, dt * 5);
    const yaw = this.yaw + this.yawRate * dt;
    const step = this.speed * dt;
    const nx = this.pos.x - Math.sin(yaw) * step;
    const nz = this.pos.z - Math.cos(yaw) * step;
    const moving = Math.abs(step) > 1e-4 || Math.abs(this.yawRate) > 1e-3;
    const fp = this._fp || (this._fp = {});
    if (moving) {
      // (The owner of the world's edits crushes what is in the way, then looks at the ground.)
      if (!this.puppet && (mgr.world.getChunk(Math.floor(nx) >> 4, Math.floor(nz) >> 4))) {
        this._crushT = (this._crushT || 0) - dt;
        if (this._crushT <= 0) {
          this._crushT = 0.25;
          this._crush(nx, nz, yaw);
        }
      }
      const dir = Math.abs(step) > 1e-4 ? Math.sign(step) : 0;
      let ok = this._canMove(nx, nz, yaw, dir, throttle, fp);
      // (Moving and turning at once into something: maybe the move alone, or the turn alone, goes.)
      if (!ok && dir && Math.abs(this.yawRate) > 1e-3) {
        const sx = this.pos.x - Math.sin(this.yaw) * step;
        const sz = this.pos.z - Math.cos(this.yaw) * step;
        if (this._canMove(sx, sz, this.yaw, dir, throttle, fp)) {
          ok = true;
          this._moveTo(sx, sz, this.yaw, step, 0, dt);
        } else if (this._canMove(this.pos.x, this.pos.z, yaw, 0, throttle, fp)) {
          ok = true;
          this.speed = 0;
          this._moveTo(this.pos.x, this.pos.z, yaw, 0, this.yawRate, dt);
        }
      } else if (ok) this._moveTo(nx, nz, yaw, step, this.yawRate, dt);
      if (!ok) {
        // (Stopped by a wall: a jolt felt by the driver, no going through.)
        if (Math.abs(this.speed) > 3 && this === mgr.active) mgr.effects?.shake?.add?.(Math.min(0.25, Math.abs(this.speed) * 0.02));
        this.speed = 0;
        this.yawRate *= 0.3;
        this._footprint(this.pos.x, this.pos.z, this.yaw, this.pos.y + this.stepUp + 0.9, fp);
      }
    } else if (!this._fpValid || this._fpT <= 0) {
      this._footprint(this.pos.x, this.pos.z, this.yaw, this.pos.y + this.stepUp + 0.9, fp);
      this._fpT = 0.5;
    }
    this._fpValid = true;
    this._fpT = (this._fpT || 0) - dt;
    this._tp = this._tilt(fp)[0];
    // Up a step at once (smoothly), down a ledge with gravity.
    // (Round 18: resting on the highest ground under it at its attitude, _restY.)
    let g = this._restY();
    // (Round 16) Nothing under it at all (driven off an island of the End):
    // it falls into the void and is lost, not left floating at the bottom.
    const voidBelow = Math.max(fp.c, fp.fl, fp.fr, fp.bl, fp.br) <= 0;
    if (voidBelow) g = -64;
    if (g > this.pos.y + 0.01) {
      // (Round 17: a big step up costs a little speed: a bump, not a lift.)
      if (g - this.pos.y > 0.6 && Math.abs(this.speed) > 2) this.speed *= 1 - Math.min(0.5, (g - this.pos.y) * 0.12);
      this.pos.y = Math.min(g, this.pos.y + Math.max(4, Math.abs(this.speed) * 1.2) * dt);
      this.vy = 0;
      this.onGround = true;
    } else {
      this.vy -= (this.inWater ? 6 : 25) * dt;
      if (this.inWater && this.vy < -4) this.vy = -4; // (Round 16: sinking, not falling, through water)
      this.pos.y += this.vy * dt;
      if (this.pos.y <= g) {
        if (this.vy < -9 && this === mgr.active) mgr.effects?.shake?.add?.(Math.min(0.4, -this.vy * 0.02));
        // (Round 20.B: the thud of a landing off a ledge; hurt only by a long fall.)
        if (this.vy < -7) this._thud(-this.vy);
        if (this.vy < -FALL_SAFE) this.damage(Math.round((-this.vy - FALL_SAFE) * 5), "crash");
        this.pos.y = g;
        this.vy = 0;
        this.onGround = true;
      } else this.onGround = this.pos.y - g < 0.2;
    }
    if (voidBelow && this.pos.y < -8) {
      if (this.alive && !this.puppet) this.damage(this.maxHealth * 2, "void");
    } else if (this.pos.y < 1 && !voidBelow) this.pos.y = 1;
    this._attitude(fp, Math.min(1, dt * 6));
    this.inWater = IS_WET[mgr.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.4), Math.floor(this.pos.z))] === 1;
    this._liquid(dt);
    this._watchStuck(dt, throttle, steer, brake);
    this.vel.set(-Math.sin(this.yaw) * this.speed, this.vy, -Math.cos(this.yaw) * this.speed);
  }

  // (Round 20.B) A landing: a thud and a puff of dust off the ground round it.
  _thud(v) {
    const mgr = this.manager;
    const fx = mgr.effects;
    const ears = fx?.listener;
    const d = ears ? ears.distanceTo(this.pos) : 0;
    if (d < 120) mgr.audio?._hit?.({ type: "lowpass", f: 140, q: 0.7, d: 0.35, v: Math.min(0.9, 0.25 + v * 0.025) * Math.max(0, 1 - d / 120), n: 1, spread: 0.02 });
    if (!fx?.smoke) return;
    const c = this._thudC || (this._thudC = { a: new THREE.Color(0.56, 0.5, 0.4), b: new THREE.Color(0.66, 0.62, 0.55) });
    const n = Math.round(10 * Math.max(0.4, effectsQuality.scale));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      fx.smoke.spawn({ x: this.pos.x + Math.cos(a) * this.half.x, y: this.pos.y + 0.3, z: this.pos.z + Math.sin(a) * this.half.z, vx: Math.cos(a) * 4, vy: 0.6, vz: Math.sin(a) * 4, life: 1.6, size0: 1, size1: 3, color0: c.a, color1: c.b, alpha: 0.35, drag: 2 });
    }
  }

  // (Round 17) The hull goes to (x, z, yaw): the tracks run.
  _moveTo(x, z, yaw, step, yawRate, dt) {
    this.trackL += step - yawRate * dt * this.half.x;
    this.trackR += step + yawRate * dt * this.half.x;
    this.pos.x = x;
    this.pos.z = z;
    this.yaw = yaw;
  }

  // (Round 17) Never wedged: someone (or the AI) pushing for a while without
  // getting anywhere. A driverless one backs off and turns (then its AI
  // goes on); any hull that can't move at all, forward, back or turning
  // (sunk in the ground, wedged between blocks), is nudged up or out to the
  // nearest place it can stand.
  _watchStuck(dt, throttle, steer, brake) {
    const k = this._stk || (this._stk = { t: 0, x: this.pos.x, z: this.pos.z, yaw: this.yaw, n: 0 });
    const push = !brake && !this.flooded && (Math.abs(throttle) > 0.1 || Math.abs(steer) > 0.3);
    const moved = Math.hypot(this.pos.x - k.x, this.pos.z - k.z) > 0.6 || Math.abs(wrapAngle(this.yaw - k.yaw)) > 0.2;
    if (!push || moved) {
      k.t = 0;
      k.x = this.pos.x;
      k.z = this.pos.z;
      k.yaw = this.yaw;
      if (moved) k.n = 0;
      return;
    }
    k.t += dt;
    if (k.t < STUCK_TIME) return;
    k.t = 0;
    k.n++;
    if (this.puppet) return;
    if (this._unstick()) return;
    // Pushing on for a while (four tries) in a pit with no way out at all (a
    // crater, a ravine, a hole it was dropped in): lifted out onto the
    // nearest ground it can stand on.
    if (k.n >= 4 && !this._escapes() && this._unstick(true)) {
      k.n = 0;
      return;
    }
    // Not wedged, only against something: a driverless one backs off (each
    // time a little longer), a player drives as they like.
    if (!this.occupied && (throttle !== 0 || steer !== 0)) {
      this._backT = 1.2 + Math.min(2, k.n * 0.4);
      this._backDir = throttle < 0 ? -1 : 1;
      this._backSteer = (k.n & 1 ? -1 : 1) * (Math.random() < 0.5 ? 1 : -1);
    }
  }

  // (Round 17) Frees a hull that can't move at all (pit: one in a hole with
  // no way out, lifted up out of it): true if it did.
  _unstick(pit = false) {
    const fp = this._ufp || (this._ufp = {});
    // Sunk into the ground (a block put into it, sand fallen on it, ground
    // that loaded after it): up onto it.
    this._footprint(this.pos.x, this.pos.z, this.yaw, this.pos.y + this.stepUp + 2.5, fp);
    const g = Math.max(fp.c, (fp.fl + fp.fr + fp.bl + fp.br) / 4);
    if (g - this.pos.y > 0.5 && g - this.pos.y < this.stepUp + 2.5) {
      this.pos.y = g;
      this.vy = 0;
      this._attitude(fp, 1);
      this._fpValid = false;
      return true;
    }
    const f = this.forward(_u);
    if (!pit) {
      // Anything it can still do: forward, back, a turn either way? Then it isn't wedged.
      for (const [d, dy] of [[0.4, 0], [-0.4, 0], [0, 0.15], [0, -0.15]]) {
        if (this._canMove(this.pos.x + f.x * d, this.pos.z + f.z * d, this.yaw + dy, Math.sign(d), 0, fp)) return false;
      }
    }
    // Wedged: the nearest place round it where it stands clear (not up a
    // cliff, not in deep water), toward where it was heading first.
    // (Farther off, down to lower ground too: off a roof it was set down on;
    // out of a pit: up onto its rim.)
    const base = Math.atan2(f.x, f.z);
    for (const r of pit ? [3, 4.5, 6, 8, 10, 12, 15, 18] : [0.75, 1.5, 2.25, 3, 4, 5.5, 7, 9, 12]) {
      for (let i = 0; i < 16; i++) {
        const a = base + (i & 1 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 8);
        const x = this.pos.x + Math.sin(a) * r;
        const z = this.pos.z + Math.cos(a) * r;
        const y = this._standAt(x, z, this.yaw, fp, pit ? "up" : r > 6);
        if (y === null) continue;
        this.pos.set(x, y, z);
        this.speed = 0;
        this.vy = 0;
        this._attitude(fp, 1);
        this._fpValid = false;
        return true;
      }
    }
    return false;
  }

  // (Round 17) The height a hull at (x, z, yaw) would rest at, if it can
  // stand there clear of everything (no point of its outline higher above
  // its floor than it climbs, not much higher or lower than it is now, not
  // in deep water); null if not. low: lower ground too (as far as 24
  // down); "up": higher ground only (out of a pit, as far as 30 up).
  _standAt(x, z, yaw, fp, low = false) {
    const up = low === "up";
    const from = this.pos.y + (up ? 30 : this.stepUp + 1.5);
    this._footprint(x, z, yaw, from, fp);
    const g = Math.max(fp.c, (fp.fl + fp.fr + fp.bl + fp.br) / 4);
    if (!(g > 0) || this.pos.y - g > 24) return null;
    // (Round 20.B: a nudge lifts it no higher than a step: not up onto a wall.)
    if (up ? g - this.pos.y < 1.5 : g - this.pos.y > this.stepUp + 0.2 || (!low && this.pos.y - g > this.stepUp + 1)) return null;
    // (Out of a pit: open sky over it, not a ledge inside a cave.)
    if (up && IS_SOLID[this.manager.world.getBlock(Math.floor(x), Math.floor(g) + 3, Math.floor(z))]) return null;
    if (this._water(x, z, fp.c) > DEEP_WATER) return null;
    const [p, r] = this._tilt(fp);
    if (Math.abs(p) > MAX_CLIMB) return null;
    const tp = Math.tan(p);
    const tr = Math.tan(r);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (const [a, b, extra] of this._outline()) {
      const h = this._ground(x + fx * a - fz * b, z + fz * a + fx * b, from);
      if (h - (g + a * tp + b * tr) > this.stepUp * 0.5 + extra) return null;
    }
    return g;
  }

  // (Round 16) What the water (or lava) it is in does to it: depth over the
  // bed under its middle; deeper than DEEP_WATER (over the engine deck) the
  // engine drowns (it won't drive again until it's out of it: the crew gets
  // out and swims); lava burns it.
  _liquid(dt) {
    const w = this.manager.world;
    const bx = Math.floor(this.pos.x);
    const bz = Math.floor(this.pos.z);
    const by = Math.floor(this.pos.y + 0.4);
    const id = w.getBlock(bx, by, bz);
    const lava = isLava(id);
    this.depth = this.inWater ? this._water(this.pos.x, this.pos.z, this.pos.y) : 0;
    const was = this.flooded;
    this.flooded = this.depth > DEEP_WATER && !lava;
    if (this.flooded && !was && this === this.manager.active) this.manager.onMessage?.(`${this.spec.name}: the engine is flooded! Get out (F) and swim.`);
    if (this.flooded) this.speed *= Math.max(0, 1 - dt * 3);
    if (lava && this.alive && !this.puppet) {
      this._lavaT = (this._lavaT || 0) - dt;
      if (this._lavaT <= 0) {
        this._lavaT = 0.5;
        this.damage(Math.ceil(this.maxHealth * 0.06), "lava");
      }
    }
  }

  // ---------- Pose, model, effects ----------

  _updateKick(dt) {
    const k = this.kick;
    // (A damped spring: a sharp rock back and a couple of little bobs.)
    const K = 60;
    const C = 7;
    k.vx += (-K * k.x - C * k.vx) * dt;
    k.vz += (-K * k.z - C * k.vz) * dt;
    k.x += k.vx * dt;
    k.z += k.vz * dt;
  }

  _place() {
    const pitch = this.pitch + this.kick.x;
    const roll = this.roll + this.kick.z;
    this.q.setFromEuler(_e.set(pitch, this.yaw, roll, "YXZ"));
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.q);
    const m = this.model;
    m.setTurret?.(this.turretYaw);
    m.setGun?.(this.gunPitch);
    m.setRecoil?.(this.recoil);
    m.setRoofMg?.(this.mgYaw, this.mgPitch);
    const l = this.manager.world.lightAt(this.pos.x, this.pos.y + 2, this.pos.z);
    m.light.sky = l.sky;
    m.light.block = l.block;
    if (this.alive && this.cookT < 0) {
      if (this.hurtTime < 0.15) m.light.flash.setRGB(0.4 * (1 - this.hurtTime / 0.15), 0.08, 0);
      else m.light.flash.setRGB(0, 0, 0);
    }
  }

  // Tracks and wheels: laid out again only when they moved and the camera is near.
  _animateTracks() {
    const cam = this.manager.effects?.listener;
    const near = !cam || cam.distanceToSquared(this.pos) < 160 * 160;
    if (!near) return;
    const L = this._lastRoll;
    if (L.x === this.trackL && L.z === this.trackR) return;
    L.x = this.trackL;
    L.z = this.trackR;
    this.model.roll(this.trackL, this.trackR);
  }

  // Exhaust, dust off the tracks, damage smoke and fire.
  _effects(dt) {
    const fx = this.manager.effects;
    this.fxT -= dt;
    if (this.fxT > 0) return;
    const q = Math.max(0.3, effectsQuality.scale);
    this.fxT = 0.12 / q;
    const c = this._fxC || (this._fxC = { ex0: new THREE.Color(0.18, 0.17, 0.16), ex1: new THREE.Color(0.42, 0.41, 0.4), dust: new THREE.Color(0.56, 0.5, 0.4), dust1: new THREE.Color(0.66, 0.62, 0.55), fire: new THREE.Color(5, 2.4, 0.7), s0: new THREE.Color(0.08, 0.075, 0.07), s1: new THREE.Color(0.3, 0.29, 0.28) });
    const fwd = this.forward(_w);
    const back = this.half.z;
    const hp = this.health / this.maxHealth;
    // Exhaust at the back (more when pulling hard). (Round 14: none from a
    // parked one, its engine off: a base's yard of them would smoke away.)
    const load = Math.min(1, Math.abs(this.speed) / this.spec.speed + Math.abs(this.yawRate));
    if ((!this.parkedAt || this.patrol) && Math.random() < 0.35 + load * 0.5) fx.smoke.spawn({ x: this.pos.x - fwd.x * back, y: this.pos.y + 1.9, z: this.pos.z - fwd.z * back, vx: -fwd.x * 0.8 + (Math.random() - 0.5) * 0.4, vy: 1.4, vz: -fwd.z * 0.8 + (Math.random() - 0.5) * 0.4, life: 1.6 + load, size0: 0.35, size1: 1.6 + load, color0: c.ex0, color1: c.ex1, alpha: 0.25 + load * 0.25, drag: 1 });
    // Dust thrown up by the tracks.
    if (Math.abs(this.speed) > 2 && !this.inWater && this.onGround) {
      for (const s of [-1, 1]) {
        const rx = -fwd.z * s * this.half.x;
        const rz = fwd.x * s * this.half.x;
        fx.smoke.spawn({ x: this.pos.x + rx - fwd.x * back * Math.sign(this.speed), y: this.pos.y + 0.3, z: this.pos.z + rz - fwd.z * back * Math.sign(this.speed), vx: (Math.random() - 0.5) * 1.5, vy: 0.8 + Math.random(), vz: (Math.random() - 0.5) * 1.5, life: 1.4, size0: 0.8, size1: 2.6, color0: c.dust, color1: c.dust1, alpha: 0.3, drag: 1.5 });
      }
    }
    // Hurt: smoke from the engine deck; badly hurt: flames.
    if (hp < 0.5) fx.smoke.spawn({ x: this.pos.x - fwd.x * back * 0.5, y: this.pos.y + 2, z: this.pos.z - fwd.z * back * 0.5, vx: (Math.random() - 0.5) * 0.5, vy: 2, vz: (Math.random() - 0.5) * 0.5, life: 3, size0: 0.8, size1: 3.5, color0: c.s0, color1: c.s1, alpha: 0.55 - hp * 0.5, drag: 0.6 });
    if (hp < 0.25) fx.glow.spawn({ x: this.pos.x - fwd.x * back * 0.5 + (Math.random() - 0.5), y: this.pos.y + 1.9, z: this.pos.z - fwd.z * back * 0.5 + (Math.random() - 0.5), vx: 0, vy: 2.5, vz: 0, life: 0.4, size0: 1.1, size1: 0.4, color0: c.fire, alpha: 0.7, drag: 1 });
  }

  // ---------- The gun ----------

  // World position of the gun's trunnion (out) and the muzzle.
  muzzleWorld(out = new THREE.Vector3()) {
    const m = this.model.muzzle;
    if (!m) return out.copy(this.pos).setY(this.pos.y + 2);
    this.root.updateMatrixWorld(true);
    return m.getWorldPosition(out);
  }

  // (Round 14) A machine gun's muzzle in the world: "coax" (in the mantlet,
  // beside the main gun) or "roof" (the modern tank's roof MG).
  mgWorld(which, out = new THREE.Vector3()) {
    const m = which === "roof" ? this.model.roofMg?.muzzle : this.model.coax;
    if (!m) return this.muzzleWorld(out);
    this.root.updateMatrixWorld(true);
    return m.getWorldPosition(out);
  }

  // The gun's world direction (out, unit).
  gunDir(out = new THREE.Vector3()) {
    _e.set(this.gunPitch, this.turretYaw, 0, "YXZ");
    _q.setFromEuler(_e);
    return out.set(0, 0, -1).applyQuaternion(_q).applyQuaternion(this.q);
  }

  // The turret yaw and gun pitch (hull frame) to fire along world direction d.
  _localAim(d) {
    _qi.copy(this.q).invert();
    const l = _u.copy(d).applyQuaternion(_qi);
    return { yaw: Math.atan2(-l.x, -l.z), pitch: Math.atan2(l.y, Math.hypot(l.x, l.z)) };
  }

  // Slews the turret and the gun toward the aim (a world direction).
  _traverse(dt, wantDir) {
    const S = this.spec;
    const a = this._localAim(wantDir);
    const before = this.turretYaw;
    this.turretYaw = wrapAngle(slew(this.turretYaw, a.yaw, S.traverse * dt));
    this.gunPitch = clamp(slew(this.gunPitch, clamp(a.pitch, S.minPitch, S.maxPitch), S.elev * dt), S.minPitch, S.maxPitch);
    this.traverseRate = Math.abs(wrapAngle(this.turretYaw - before)) / Math.max(dt, 1e-4);
    return Math.abs(wrapAngle(this.turretYaw - a.yaw)) + Math.abs(this.gunPitch - clamp(a.pitch, S.minPitch, S.maxPitch));
  }

  // The world direction to fire along to land on point p (the shell's arc
  // from the muzzle): the line of sight raised by the elevation the range
  // needs. Returns the elevation added (radians) in this.superElev.
  // (Round 23) `lead`: the player's fire control also allows for the hull's
  // own motion (a shell leaves with the tank's speed added: fireGun), so a
  // shell fired on the move still lands on the aim. A point out of the
  // round's reach gets the elevation for the farthest point it can reach on
  // the way there (it used to get 45 degrees: the gun went to its top
  // elevation and the shell flew far over everything).
  _aimAt(p, out, lead = false) {
    const from = this.muzzleWorld(_w);
    const v = this.shellSpeed;
    let tx = p.x;
    let tz = p.z;
    const dy = p.y - from.y;
    let el = 0;
    let dx = 0;
    let dz = 0;
    for (let i = 0; i < (lead ? 3 : 1); i++) {
      dx = tx - from.x;
      dz = tz - from.z;
      const flat = Math.hypot(dx, dz);
      el = ballisticPitch(flat, dy, v) ?? reachPitch(flat, dy, v);
      if (!lead) break;
      // (Where the target would have to be with the hull standing still: the time of flight times the hull's speed back.)
      const tof = flat / Math.max(1, v * Math.cos(el));
      tx = p.x - this.vel.x * tof;
      tz = p.z - this.vel.z * tof;
    }
    this.superElev = el - Math.atan2(dy, Math.hypot(p.x - from.x, p.z - from.z));
    const yaw = Math.atan2(-dx, -dz);
    return out.set(-Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el));
  }

  // Where a shell fired now would come down (null: nowhere near): marched
  // along its arc against the ground and the vehicles.
  impactPoint(out = new THREE.Vector3(), maxT = 4) {
    const mgr = this.manager;
    const p = this.muzzleWorld(_ip);
    // (Round 23: with the hull's speed, as fireGun adds it.)
    const vel = this.gunDir(_iv).multiplyScalar(this.shellSpeed).add(_id.set(this.vel.x, 0, this.vel.z));
    const dt = 0.08;
    for (let t = 0; t < maxT; t += dt) {
      vel.y -= SHELL_G * dt * 0.5;
      const step = vel.length() * dt;
      const d = _id.copy(vel).normalize();
      const h = mgr.world.raycast(p, d, step, { solidOnly: true });
      if (h) return out.copy(p).addScaledVector(d, h.distance);
      p.addScaledVector(d, step);
      vel.y -= SHELL_G * dt * 0.5;
    }
    return null;
  }

  // (Round 20.B) The round in the gun's numbers (ammoStats), its muzzle speed.
  get ammoStats() {
    return ammoStats(this.spec, this.ammo);
  }
  get shellSpeed() {
    return ammoStats(this.spec, this.ammo).speed;
  }

  // (Round 20.B) Loads round `id` ("ap", "he", "super"): a loaded round of
  // another kind is swapped (AMMO_SWAP seconds; a reload under way goes on).
  selectAmmo(id) {
    if (!TANK_AMMO[id] || id === this.ammo) return false;
    this.ammo = id;
    if (this.reloadT <= 0) {
      this.reloadT = AMMO_SWAP;
      this.reloadFull = AMMO_SWAP;
    }
    return true;
  }

  // (Round 20.B) Can the round in the gun be fired now? How long until it
  // can (the load, or the super round's own reload), out of how long.
  get gunReady() {
    return this.reloadT <= 0 && (this.ammo !== "super" || this.superT <= 0);
  }
  get gunLeft() {
    return this.ammo === "super" && this.superT > this.reloadT ? this.superT : this.reloadT;
  }
  get gunFull() {
    return this.ammo === "super" && this.superT > this.reloadT ? ammoStats(this.spec, "super").superReload : this.reloadFull;
  }

  // Fires the main gun (o: overrides for the shell: cause, damage...).
  // (Round 20.B: the round in it, this.ammo: its damage, blast, speed and
  // reload unless o says otherwise; the AI's tanks pass their own.)
  fireGun(o = {}) {
    const mgr = this.manager;
    const A = ammoStats(this.spec, o.ammo || this.ammo);
    const from = this.muzzleWorld(new THREE.Vector3());
    const dir = o.dir || this.gunDir(new THREE.Vector3());
    const vel = dir.clone().multiplyScalar(o.speed ?? A.speed).add(_v.set(this.vel.x, 0, this.vel.z));
    const shell = shellsOf(mgr).fire({ pos: from, vel, owner: this, cause: o.cause || "tankshell", damage: o.damage ?? A.damage, ufoDamage: o.ufoDamage ?? A.ufoDamage, radius: o.radius ?? A.radius, look: o.look ?? A.look, player: o.player ?? true, foes: o.foes || null, ammo: A.id });
    this.reloadT = o.reload ?? A.reload;
    this.reloadFull = Math.max(0.1, this.reloadT);
    if (A.superReload && o.reload === undefined) this.superT = A.superReload;
    const sup = A.id === "super";
    this.recoil = 1;
    this.flashT = 0;
    // The hull rocks back from the gun (along the turret's bearing).
    this.kick.vx += Math.cos(this.turretYaw) * (this.kind === "tiger" ? 0.9 : 0.7) * (sup ? 1.5 : 1);
    this.kick.vz += -Math.sin(this.turretYaw) * 0.6 * (sup ? 1.5 : 1);
    const ground = mgr.groundBelow(from.x, from.y, from.z);
    mgr.effects?.tankFire?.(from, dir, { size: (this.kind === "tiger" ? 1.15 : 1) * (sup ? 1.5 : 1), groundY: ground, hull: this.pos });
    const ears = mgr.effects?.listener;
    playTankGun(mgr.audio, ears ? from.distanceTo(ears) : 0, sup ? 1.6 : 1, sup);
    if (sup && this === mgr.active) mgr.effects?.shake?.add?.(0.25);
    mgr.onGroundFire?.(this, "shell", from, vel, shell);
    return shell;
  }

  // ---------- Hits (an oriented box: the hull, the turret on it) ----------

  _boxLocal(origin, dir) {
    _qi.copy(this.q).invert();
    const o = _bo.copy(origin).sub(this.pos).applyQuaternion(_qi);
    o.y -= this.half.y;
    const d = _bd.copy(dir).applyQuaternion(_qi);
    return [o, d];
  }

  // Ray vs the box (half sizes h, padded): the entry distance or null.
  _slab(o, d, maxDist, pad) {
    const h = this.half;
    let t0 = 0;
    let t1 = maxDist;
    for (const [oo, dd, hh] of [[o.x, d.x, h.x + pad], [o.y, d.y, h.y + pad], [o.z, d.z, h.z + pad]]) {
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
    const o = _bo.copy(p).sub(this.pos).applyQuaternion(_qi);
    o.y -= this.half.y;
    const h = this.half;
    const dx = Math.max(0, Math.abs(o.x) - h.x);
    const dy = Math.max(0, Math.abs(o.y) - h.y);
    const dz = Math.max(0, Math.abs(o.z) - h.z);
    return Math.min(max, Math.hypot(dx, dy, dz));
  }

  // ---------- Damage, destruction ----------

  damage(amount, cause = "vehicle", byPlayer = false) {
    if (this.cookT >= 0) return false;
    return super.damage(amount, cause, byPlayer);
  }

  onDestroyed(cause) {
    const mgr = this.manager;
    // (Destroyed with the player inside: vehicles.destroy doesn't call onExit,
    // which hides the overlay, shows the barrel and puts the sight's zoom back.)
    if (this.occupied && !this.puppet) this.onExit();
    this.cookT = 0;
    this.speed = 0;
    this.removeAt = WRECK_TIME;
    this._booms = 0;
    this.engine?.set(false);
    this.model.setBurnt(true, this.time);
    // (The big blast comes a moment later: the fire in the hatches first.)
    mgr.onGroundDown?.(this, cause);
  }

  // The cook-off and the burning wreck.
  _updateWreck(dt) {
    const mgr = this.manager;
    const fx = mgr.effects;
    this.cookT += dt;
    this.time += dt;
    const c = this._fxC || (this._fxC = {});
    const fire = c.fire || (c.fire = new THREE.Color(5, 2.4, 0.7));
    const s0 = c.s0 || (c.s0 = new THREE.Color(0.08, 0.075, 0.07));
    const s1 = c.s1 || (c.s1 = new THREE.Color(0.3, 0.29, 0.28));
    const top = this.pos.y + this.model.height;
    if (this._booms === 0 && this.cookT > 0.35) {
      this._booms = 1;
      // The blast: no crater of its own worth speaking of, a big fireball.
      if (!this.puppet) fx.explode(this.pos.clone().setY(this.pos.y + 1.5), { radius: 3.5, source: "tank_boom", visual: 12 });
      // The turret thrown off (a heavy tank's, end over end).
      const t = this.model.detachTurret?.();
      if (t) {
        mgr.scene.add(t);
        const out = this.forward(_v).multiplyScalar(-1);
        const side = Math.random() < 0.5 ? -1 : 1;
        this._turret = { obj: t, vel: new THREE.Vector3(out.z * side * 3 + (Math.random() - 0.5) * 3, 13 + Math.random() * 5, -out.x * side * 3 + (Math.random() - 0.5) * 3), spin: new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4), landed: false };
      }
    }
    const tu = this._turret;
    if (tu && !tu.landed) {
      tu.vel.y -= 20 * dt;
      tu.obj.position.addScaledVector(tu.vel, dt);
      tu.obj.rotateX(tu.spin.x * dt);
      tu.obj.rotateY(tu.spin.y * dt);
      tu.obj.rotateZ(tu.spin.z * dt);
      const g = mgr.groundBelow(tu.obj.position.x, tu.obj.position.y + 1, tu.obj.position.z);
      if (tu.obj.position.y <= g + 0.3 && tu.vel.y < 0) {
        tu.landed = true;
        tu.obj.position.y = g + 0.3;
        mgr.audio?.playExplosion?.(tu.obj.position.distanceTo(fx.listener), 0.35);
        for (let i = 0; i < 12; i++) fx.smoke.spawn({ x: tu.obj.position.x, y: g + 0.5, z: tu.obj.position.z, vx: (Math.random() - 0.5) * 6, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 6, life: 2, size0: 1, size1: 3.5, color0: s1, alpha: 0.4, drag: 1.5 });
      }
    }
    this.model.setBurnt(true, this.time);
    this.fxT -= dt;
    if (this.fxT <= 0 && this.root.visible) {
      const q = Math.max(0.3, effectsQuality.scale);
      const strong = this.cookT < 12;
      this.fxT = (strong ? 0.05 : 0.14) / q;
      const j = () => (Math.random() - 0.5) * this.half.x * 1.4;
      // Fire from the hatches (a jet of flame during the cook-off), then a smouldering burn.
      if (this.cookT < 0.4) fx.glow.spawn({ x: this.pos.x + j() * 0.3, y: top, z: this.pos.z + j() * 0.3, vx: j(), vy: 14 + Math.random() * 8, vz: j(), life: 0.5, size0: 1.6, size1: 3, color0: fire, alpha: 0.85, drag: 1.5 });
      if (strong || Math.random() < 0.5) fx.glow.spawn({ x: this.pos.x + j(), y: top - 0.6, z: this.pos.z + j(), vx: 0, vy: 2 + Math.random() * 2, vz: 0, life: 0.6, size0: 2.2, size1: 0.8, color0: fire, alpha: 0.6, drag: 1 });
      fx.smoke.spawn({ x: this.pos.x + j(), y: top, z: this.pos.z + j(), vx: (Math.random() - 0.5) * 0.6, vy: 2.5 + Math.random(), vz: (Math.random() - 0.5) * 0.6, life: 6 + Math.random() * 3, size0: 1.6, size1: 9, color0: s0, color1: s1, alpha: 0.7, drag: 0.4 });
    }
    // (Its blasts now and then: the ammunition going off.)
    if (this._booms === 1 && this.cookT > 1.6 && Math.random() < dt * 0.8) {
      for (let i = 0; i < 6; i++) fx.glow.spawn({ x: this.pos.x, y: top, z: this.pos.z, vx: (Math.random() - 0.5) * 12, vy: 6 + Math.random() * 10, vz: (Math.random() - 0.5) * 12, life: 0.7, size0: 0.3, size1: 0.1, color0: fire, alpha: 1, gravity: 0.8, drag: 0.5 });
      mgr.audio?.playExplosion?.(this.pos.distanceTo(fx.listener), 0.25);
    }
    this._place();
  }

  // ---------- Every frame ----------

  update(dt, input) {
    super.update(dt, input);
    this.time += dt;
    const shells = this.manager.shells;
    if (shells && !shells.driven) shells.update(dt);
    if (!this.alive) {
      if (this.cookT >= 0) this._updateWreck(dt);
      return;
    }
    this._control(dt, input);
    this._updateKick(dt);
    this.recoil = Math.max(0, this.recoil - dt * 1.6);
    this.flashT += dt;
    this.model.setFlash?.(this.flashT < 0.07 ? 1 - this.flashT / 0.07 : 0, this.kind === "tiger" ? 1.5 : 1.3);
    this._mgFlash(dt);
    this.reloadT = Math.max(0, this.reloadT - dt);
    this.superT = Math.max(0, this.superT - dt); // (Round 20.B)
    this.smokeT = Math.max(0, this.smokeT - dt);
    this._place();
    this._animateTracks();
    this.model.animate?.(this.time);
    this.model.setNight?.(this.manager.night ?? 0);
    this._effects(dt);
  }

  // A machine gun's flash, the moment it fired (a frame at least).
  _mgFlash(dt) {
    if (this.mgFlashT > 0.2) return;
    this.model.mgFlash?.(this.mgWhich, this.mgFlashT < 0.05 ? 1 : 0);
    this.mgFlashT += Math.min(dt, 0.04);
  }

  // What drives it (the player's input, or the AI in tanks.js).
  _control(dt, input) {
    this._drive(dt, 0, 0, true);
  }

  // ---------- Online (net/vehicles.js) ----------

  netState(s) {
    s.y = Math.round(this.yaw * 1000) / 1000;
    s.pr = [Math.round(this.pitch * 1000) / 1000, Math.round(this.roll * 1000) / 1000];
    s.tu = [Math.round(Math.cos(this.turretYaw) * 1000) / 1000, Math.round(Math.sin(this.turretYaw) * 1000) / 1000];
    s.gp = Math.round(this.gunPitch * 1000) / 1000;
    s.k = this.kind;
    // (Round 14) The roof MG's bearing and elevation (an older peer ignores it).
    if (this.model.roofMg && this.occupied) s.mg = [Math.round(this.mgYaw * 100) / 100, Math.round(this.mgPitch * 100) / 100];
    // (and the machine gun's rounds so far, which one: its flash on the others' screens)
    if (this._coaxN) s.mf = (this._coaxN % 1000) * 2 + (this.mgWhich === "roof" ? 1 : 0);
  }

  netPuppet(st, dt) {
    if (st) {
      if (Number.isFinite(st.y)) {
        const dy = wrapAngle(st.y - this.yaw);
        this.yawRate = dy / Math.max(dt, 1e-3);
        this.yaw = st.y;
      }
      if (Array.isArray(st.pr)) {
        this.pitch = st.pr[0];
        this.roll = st.pr[1];
      }
      if (Array.isArray(st.tu)) this.turretYaw = Math.atan2(st.tu[1], st.tu[0]);
      if (Number.isFinite(st.gp)) this.gunPitch = st.gp;
      if (Array.isArray(st.mg) && Number.isFinite(st.mg[0]) && Number.isFinite(st.mg[1])) {
        this.mgYaw = st.mg[0];
        this.mgPitch = clamp(st.mg[1], MG_PITCH[0], MG_PITCH[1]);
      }
      if (Number.isFinite(st.mf) && st.mf !== this._netMf) {
        if (this._netMf !== undefined) {
          this.mgWhich = st.mf & 1 ? "roof" : "coax";
          this.mgFlashT = 0;
        }
        this._netMf = st.mf;
      }
      // The tracks run by how far it moved.
      const fwd = this.forward(_w);
      const step = (this.pos.x - (this._netX ?? this.pos.x)) * fwd.x + (this.pos.z - (this._netZ ?? this.pos.z)) * fwd.z;
      this._netX = this.pos.x;
      this._netZ = this.pos.z;
      this.trackL += step - this.yawRate * dt * this.half.x;
      this.trackR += step + this.yawRate * dt * this.half.x;
      this.speed = step / Math.max(dt, 1e-3);
      this.netExtra?.(st);
    }
    this.time += dt;
    if (!this.alive) {
      if (this.cookT < 0) {
        this.cookT = 0;
        this._booms = 0;
      }
      this._updateWreck(dt);
      return;
    }
    this._updateKick(dt);
    this.recoil = Math.max(0, this.recoil - dt * 1.6);
    this.flashT += dt;
    this.model.setFlash?.(this.flashT < 0.07 ? 1 - this.flashT / 0.07 : 0, 1.3);
    this._mgFlash(dt);
    this._place();
    this._animateTracks();
    this.model.animate?.(this.time);
    this.model.setNight?.(this.manager.night ?? 0);
    this._effects(dt);
  }

  // Another machine's shot from this vehicle, drawn here (net/ground.js).
  // (Round 20.B: ammo, the round's kind: its tracer, flash and report.)
  netFire(kind, from, vel, ammo = "ap") {
    if (kind !== "shell") return;
    const sup = ammo === "super";
    this.recoil = 1;
    this.flashT = 0;
    this.kick.vx += Math.cos(this.turretYaw) * 0.7 * (sup ? 1.5 : 1);
    shellsOf(this.manager).fire({ pos: from, vel, owner: this, remote: true, ammo });
    const fx = this.manager.effects;
    const dir = vel.clone().normalize();
    fx?.tankFire?.(from, dir, { size: (this.kind === "tiger" ? 1.15 : 1) * (sup ? 1.5 : 1), groundY: this.manager.groundBelow(from.x, from.y, from.z), hull: this.pos });
    playTankGun(this.manager.audio, fx ? from.distanceTo(fx.listener) : 0, sup ? 1.6 : 1, sup);
  }

  serialize() {
    const data = { ...super.serialize(), kind: this.kind, paint: this.paint, yaw: Math.round(this.yaw * 1000) / 1000, turret: Math.round(this.turretYaw * 1000) / 1000 };
    // (Round 13: a base's spot it was taken from, and a mission's own tank: both kept over a reload.)
    if (this.tookKey) data.tookKey = this.tookKey;
    if (this.missionTank) data.missionTank = true;
    if (this.ammo && this.ammo !== "ap") data.ammo = this.ammo; // (Round 20.B: the round in the gun)
    return data;
  }

  dispose() {
    super.dispose();
    if (this._turret) this.manager.scene.remove(this._turret.obj);
    this.engine?.set(false);
    this.model.dispose?.();
  }
}

// ---------- The player's tank ----------

export class Tank extends GroundVehicle {
  constructor(manager, data = {}, opts = {}) {
    super(manager, data, opts);
    this.lookYaw = this.yaw;
    this.lookPitch = -0.05;
    this.aimPoint = new THREE.Vector3();
    this.impact = null;
    this.range = 0;
    this.superElev = 0;
    this._camPos = new THREE.Vector3();
    this._hudSeen = 0;
    this.sight = 0; // 0 chase .. 1 the gunner's sight (eased)
  }

  get sighted() {
    return this.cameraModes[this.cameraMode] === "sight";
  }

  onEnter() {
    this.patrol = null; // (Round 14: a patrol's tank is the player's now)
    this.lookYaw = this.yaw + this.turretYaw;
    this.lookPitch = -0.05;
    this.camYaw = this.lookYaw;
    this.camPitch = this.lookPitch;
    if (!this.engine) this.engine = new EngineSound(this.manager.audio);
    this.manager.onMessage?.(`${this.spec.name}: W/S drive, A/D turn, the mouse aims, left click fires, X the shell (AP / HE / SUPER), right click the MG, V the gunner's sight, C smoke`);
  }

  onExit() {
    this.engine?.set(false);
    if (this.model.barrel) this.model.barrel.visible = true;
    this.cameraMode = 0;
    this.sight = 0;
    this.speed = 0;
    this.yawRate = 0;
    const cam = this.manager.camera;
    if (cam && this.manager.player) {
      cam.fov = this.manager.player.fov || cam.fov;
      cam.updateProjectionMatrix();
    }
    const el = overlay();
    if (el) el.style.display = "none";
  }

  // The player's controls.
  _control(dt, input) {
    const mgr = this.manager;
    if (!input) {
      // (Round 14: a base's or an airport's tank on its patrol, still the base's.)
      if (this.patrol && this.parkedAt) this._patrolDrive(dt);
      else this._drive(dt, 0, 0, true);
      return;
    }
    const k = input.keys;
    // The mouse turns the view (slower in the sight: it's zoomed in).
    const zoomK = this.sight > 0.5 ? this.spec.zoom / 70 : 1;
    const sens = 0.0022 * (mgr.mouseSensitivity ?? 0.6) * zoomK;
    this.lookYaw -= input.dx * sens;
    this.lookPitch = clamp(this.lookPitch - input.dy * sens * (mgr.invertY ? -1 : 1), -0.6, 0.5);
    if (input.pressed.has("KeyV")) this.cameraMode = this.cameraMode ? 0 : 1;
    const throttle = (k.has("KeyW") ? 1 : 0) - (k.has("KeyS") ? 1 : 0);
    const steer = (k.has("KeyA") ? 1 : 0) - (k.has("KeyD") ? 1 : 0);
    this._drive(dt, throttle, steer, k.has("Space"));
    // The aim: what the view's centre is on (the fire control's rangefinder).
    const cam = this._viewOrigin(_cam);
    // (The chase view looks a little below the mouse's line: the crosshair is the view's centre.)
    const vp = this.sighted ? this.lookPitch : this.lookPitch - CHASE_TILT;
    const look = _look.set(-Math.sin(this.lookYaw) * Math.cos(vp), Math.sin(vp), -Math.cos(this.lookYaw) * Math.cos(vp));
    const range = this._rangefind(cam, look, 1200);
    this.range = range;
    // (Round 23: the sky under the crosshair: the battle sight's range; and
    // the hull's own motion allowed for: the shell lands on the crosshair.)
    this.aimPoint.copy(cam).addScaledVector(look, this.rangeHit ? range : BATTLE_SIGHT);
    const want = this._aimAt(this.aimPoint, new THREE.Vector3(), true);
    this.aimError = this._traverse(dt, want);
    this.camYaw = this.lookYaw;
    this.camPitch = this.lookPitch;
    // (Round 20.B) The round: X cycles AP / HE / SUPER, 1 / 2 / 3 pick one.
    const p = input.pressed;
    const pick = p.has("KeyX") ? AMMO_ORDER[(AMMO_ORDER.indexOf(this.ammo) + 1) % AMMO_ORDER.length] : p.has("Digit1") ? "ap" : p.has("Digit2") ? "he" : p.has("Digit3") ? "super" : null;
    if (pick && this.selectAmmo(pick)) {
      const A = this.ammoStats;
      const sup = pick === "super";
      mgr.audio?.playSalvoPip?.(sup ? 2 : 1, 3);
      mgr.onMessage?.(`${A.label.toUpperCase()} loading${sup && this.superT > 0 ? ` (the super round in ${Math.ceil(this.superT)} s)` : ""}: ${sup ? `a huge blast (${A.radius} blocks), slower than AP, ${A.superReload} s to reload` : pick === "he" ? `explosive: a wide blast (${A.radius} blocks) that blows up blocks` : "armour-piercing: a heavy hit, a small blast"} (X: next shell)`);
    }
    // Fire.
    if (p.has("mouse0") || input.buttons[0]) {
      if (this.gunReady) {
        this.fireGun({ foes: null });
        this._reloadSound = true;
      } else if (p.has("mouse0") && this.ammo === "super" && this.superT > 0 && this.reloadT <= 0) mgr.onMessage?.(`SUPER SHELL reloading: ${Math.ceil(this.superT)} s (X: next shell)`);
    }
    if (this._reloadSound && this.gunReady) {
      this._reloadSound = false;
      mgr.audio?._hit?.({ type: "bandpass", f: 1300, q: 3, d: 0.07, v: 0.28, n: 2, spread: 0.12 });
    }
    // The machine gun (the coax; the roof MG, which follows the crosshair).
    if (this.model.roofMg) this._aimRoofMg(dt, this.aimPoint);
    this.coaxT -= dt;
    if (input.buttons[2] && this.coaxT <= 0 && mgr.lasers) {
      this.coaxT = this.spec.coax;
      this._fireMg();
    }
    // Smoke screen.
    if (input.pressed.has("KeyC")) this.popSmoke();
    // The engine and the turret's whine.
    const rpm = clamp(Math.abs(throttle) * 0.6 + Math.abs(this.speed) / this.spec.speed * 0.5 + Math.abs(steer) * 0.3, 0, 1);
    this.engine?.set(true, rpm, Math.abs(this.speed), this.traverseRate || 0);
  }

  // (Round 14) A base's (or an airport's) tank on patrol (sites.js
  // yardSpots; tanks.js sets it out): round its loop at a walking pace,
  // turning on the spot at the corners, stopping for anyone (a player, a
  // vehicle) in its way. It stands while nobody is near (it costs nothing
  // then, and the ground under it may not be loaded). Every player has
  // their own copy of it (they wander apart a little) until one boards it.
  _patrolDrive(dt) {
    const P = this.patrol;
    P.checkT = (P.checkT ?? 0) - dt;
    if (P.checkT <= 0) {
      P.checkT = 0.3;
      P.go = this._patrolClear();
    }
    const wp = P.pts[P.i];
    if (!P.go || !wp) {
      this._drive(dt, 0, 0, true);
      return;
    }
    const dx = wp[0] - this.pos.x;
    const dz = wp[1] - this.pos.z;
    if (dx * dx + dz * dz < 9) P.i = (P.i + 1) % P.pts.length;
    const d = wrapAngle(Math.atan2(-dx, -dz) - this.yaw);
    const throttle = Math.abs(d) > 0.45 ? 0 : PATROL_THROTTLE;
    this._drive(dt, throttle, clamp(d * 2.2, -1, 1));
    // (Stuck on something: on to the next corner.)
    P.stuckT = throttle && Math.abs(this.speed) < 0.3 ? (P.stuckT || 0) + dt : 0;
    if (P.stuckT > 5) {
      P.stuckT = 0;
      P.i = (P.i + 1) % P.pts.length;
    }
    if (this.turretYaw || this.gunPitch) this._traverse(dt, this.forward(_v).setY(0.02).normalize());
  }

  // Is the way ahead clear, and someone near enough to see it drive?
  _patrolClear() {
    const mgr = this.manager;
    const fwd = this.forward(_mgA);
    const fx = fwd.x;
    const fz = fwd.z;
    // (The ground under it and ahead of it loaded: it drives on real blocks only.)
    const ahead = this.half.z + 8;
    if (!mgr.world.getChunk(Math.floor(this.pos.x) >> 4, Math.floor(this.pos.z) >> 4) || !mgr.world.getChunk(Math.floor(this.pos.x + fx * ahead) >> 4, Math.floor(this.pos.z + fz * ahead) >> 4)) return false;
    const inWay = (p, r) => {
      const dx = p.x - this.pos.x;
      const dz = p.z - this.pos.z;
      const ahead = dx * fx + dz * fz;
      return ahead > 0 && ahead < this.half.z + 5 + r && Math.abs(dx * fz - dz * fx) < this.half.x + 1 + r;
    };
    let near = false;
    const people = mgr.ground?.targets ? mgr.ground.targets() : [mgr.player];
    if (mgr.player && !people.includes(mgr.player)) people.push(mgr.player);
    for (const f of people) {
      const p = f?.vehicle ? f.vehicle.pos : f?.position;
      if (!p) continue;
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < PATROL_NEAR) near = true;
      if (!f.vehicle && inWay(p, 1.5)) return false;
    }
    if (!near) return false;
    // (A ground vehicle by its width: the parked ones beside the loop aren't in the way.)
    for (const v of mgr.vehicles) if (v !== this && v.alive && Math.abs(v.pos.y - this.pos.y) < 8 && inWay(v.pos, v.isGround ? v.half.x + 1 : Math.min(6, v.radius || 3))) return false;
    return true;
  }

  // (Round 14) Swings the roof MG round on its ring toward point p (an MG
  // gunner's quick hands: far faster than the turret).
  _aimRoofMg(dt, p) {
    const r = this.model.roofMg;
    this.root.updateMatrixWorld(true);
    const at = r.ring.getWorldPosition(_mgA);
    const d = _mgB.copy(p).sub(at);
    if (d.lengthSq() < 1) return;
    // (Into the turret's frame: the ring's bearing is the turret's.)
    this.model.turret.getWorldQuaternion(_mgQ).invert();
    d.applyQuaternion(_mgQ);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), MG_PITCH[0], MG_PITCH[1]);
    this.mgYaw = wrapAngle(slew(this.mgYaw, yaw, 3.2 * dt));
    this.mgPitch = clamp(slew(this.mgPitch, pitch, 2.2 * dt), MG_PITCH[0], MG_PITCH[1]);
    this.model.setRoofMg?.(this.mgYaw, this.mgPitch);
  }

  // (Round 14) One round of the machine gun, from its own muzzle: the coax
  // (in the mantlet beside the gun) while the gun is laid on the aim (it
  // fires at the crosshair, a little off the bore: its own sight setting);
  // the roof MG at anything the gun isn't on (the modern tank's); the
  // Tiger's coax along the gun when it isn't on.
  _fireMg() {
    const mgr = this.manager;
    const gd = this.gunDir(_mgA);
    let which = "coax";
    let from = this.mgWorld("coax", _mgC);
    const d = _mgB.copy(this.aimPoint).sub(from).normalize();
    if (d.angleTo(gd) > MG_CONE) {
      if (this.model.roofMg) {
        which = "roof";
        from = this.mgWorld("roof", _mgC);
        this.model.roofMg.cradle.getWorldQuaternion(_mgQ);
        d.set(0, 0, -1).applyQuaternion(_mgQ);
      } else d.copy(gd);
    }
    d.x += (Math.random() - 0.5) * 0.012;
    d.y += (Math.random() - 0.5) * 0.012;
    d.z += (Math.random() - 0.5) * 0.012;
    this._coaxN = (this._coaxN || 0) + 1;
    mgr.lasers.fire({ from: from.clone(), dir: d.clone().normalize(), color: _coaxC, speed: 400, damage: 4, owner: "player", source: this, range: 380, radius: 0.05, length: 2.2, sound: false, tracer: this._coaxN % 3 !== 0, gun: "machinegun", scorch: false, hole: true });
    mgr.audio?.playMachineGun?.();
    this.mgWhich = which;
    this.mgFlashT = 0;
    this.lastMg = which;
  }

  // From where the aim is taken: the camera's spot (chase) or the sight.
  _viewOrigin(out) {
    if (this.sighted) {
      this.root.updateMatrixWorld(true);
      // (The gunner's sight: beside the gun, a little above it; Round 14: the
      // Tiger's binocular sight looks out of the mantlet left of the 88.)
      return this.model.gun ? this.model.gun.localToWorld(this.kind === "tiger" ? out.set(-0.5, 0.2, -0.4) : out.set(0.75, 0.42, -0.6)) : out.copy(this.pos).setY(this.pos.y + 2.4);
    }
    return this._camPos.lengthSq() ? out.copy(this._camPos) : out.copy(this.pos).setY(this.pos.y + 4);
  }

  // How far along the ray the first thing is (ground, a vehicle, a UFO), up to max.
  _rangefind(from, dir, max) {
    const mgr = this.manager;
    let d = max;
    const h = mgr.world.raycast(from, dir, max, { solidOnly: true });
    if (h) d = h.distance;
    const vh = mgr.raycast(from, dir, d, this);
    if (vh) d = vh.distance;
    const uh = mgr.ufos?.raycast(from, dir, d);
    if (uh) d = uh.distance;
    this.rangeHit = d < max; // (Round 23: something there, not the sky)
    return Math.max(8, d);
  }

  // Smoke grenades: a wall of white smoke in front of the turret.
  popSmoke() {
    if (this.smokeT > 0) {
      this.manager.onMessage?.(`Smoke launchers reloading (${Math.ceil(this.smokeT)} s)`);
      return;
    }
    this.smokeT = SMOKE_COOLDOWN;
    launchSmoke(this, this.manager);
  }

  updateCamera(camera, dt) {
    const mgr = this.manager;
    const want = this.sighted ? 1 : 0;
    this.sight += (want - this.sight) * Math.min(1, dt * 10);
    if (Math.abs(this.sight - want) < 0.02) this.sight = want;
    const fov = this.sight > 0.5 ? this.spec.zoom : mgr.player?.fov || 75;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 12);
      if (Math.abs(camera.fov - fov) < 0.1) camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // (In the sight the gun is out of view: hidden, so it doesn't fill the picture.)
    if (this.model.barrel) this.model.barrel.visible = this.sight <= 0.5;
    if (this.sight > 0.5) {
      // (Round 23) The sight looks where the mouse aims (a stabilised sight:
      // the gun is laid to it by the fire control), so its centre is the aim
      // and a shell lands on it once the gun is on (the gun's circle shows
      // where one would land meanwhile). It used to look along the bore less
      // the fire control's elevation for the range under the crosshair: the
      // view lagged the turret, and with the gun at its top elevation it
      // looked down while the aim was in the sky: the player then aimed the
      // sight onto the target with the rangefinder in the sky (1200 blocks),
      // and the shells (the SUPER shell's most) flew far over it.
      this._viewOrigin(camera.position);
      camera.quaternion.setFromEuler(_e.set(this.lookPitch, this.lookYaw, 0, "YXZ"));
      this._camPos.copy(camera.position);
    } else {
      // Chase: behind and above the turret, looking where the mouse aims.
      const S = this.spec;
      const back = _v.set(Math.sin(this.lookYaw) * Math.cos(this.lookPitch), -Math.sin(this.lookPitch), Math.cos(this.lookYaw) * Math.cos(this.lookPitch));
      const pivot = _w.copy(this.pos).setY(this.pos.y + 2.8);
      camera.position.copy(pivot).addScaledVector(back, S.camBack).setY(pivot.y + S.camUp + back.y * S.camBack * 0.6);
      const g = mgr.groundBelow(camera.position.x, camera.position.y + 2, camera.position.z);
      if (camera.position.y < g + 1.2) camera.position.y = g + 1.2;
      camera.quaternion.setFromEuler(_e.set(this.lookPitch - CHASE_TILT, this.lookYaw, 0, "YXZ"));
      this._camPos.copy(camera.position);
    }
    this._drawOverlay(camera);
  }

  _drawOverlay(camera) {
    const el = overlay();
    if (!el) return;
    // (The HUD asks the vehicle every frame it is drawn while playing: not behind a menu.
    // A slow machine's frames are far apart, hence the long grace.)
    const fresh = performance.now() - this._hudSeen < 2500;
    const show = this.occupied && this.alive && fresh && !document.body.classList.contains("hud-off"); // (F1 hides it with the rest)
    el.style.display = show ? "block" : "none";
    if (!show) return;
    const P = el._p;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const sight = this.sight > 0.5;
    P.sight.style.display = sight ? "block" : "none";
    // The crosshair: the view's centre (where the aim is).
    P.cross.setAttribute("transform", `translate(${W / 2},${H / 2})`);
    const S = this.spec;
    // (Round 20.B: the round in the gun's load; the super round's own reload when that is longer.)
    const left = this.gunLeft;
    const frac = left > 0 ? 1 - left / this.gunFull : 1;
    const circ = 2 * Math.PI * 22;
    P.reload.setAttribute("stroke-dasharray", left > 0 ? `${(circ * frac).toFixed(1)} 999` : "0 999");
    P.reload.setAttribute("stroke", this.ammo === "super" ? "rgba(255,90,60,0.9)" : "rgba(255,200,80,0.85)");
    // The gun's reticle: where a shell would land now.
    const ip = this.impactPoint(_u);
    let gx = W / 2;
    let gy = H / 2;
    if (ip) {
      const p = ip.project(camera);
      if (p.z < 1) {
        gx = ((p.x + 1) / 2) * W;
        gy = ((1 - p.y) / 2) * H;
      }
    }
    P.gun.setAttribute("transform", `translate(${gx.toFixed(1)},${gy.toFixed(1)})`);
    P.gun.style.display = "block"; // (Round 23: in the sight too: where the gun is laid now)
    P.gun.setAttribute("stroke", left > 0 ? "rgba(255,190,90,0.9)" : "rgba(120,255,150,0.95)");
    // The sight's stadia (rebuilt when the window's size changes).
    P.stadia.style.display = sight ? "block" : "none";
    if (sight) {
      const key = `${this.kind}:${H}:${this.ammo}`;
      if (P.stadia._key !== key) {
        P.stadia._key = key;
        P.stadia.innerHTML = stadiaSvg(this.kind, this.shellSpeed, S.zoom, H);
      }
      P.stadia.setAttribute("transform", `translate(${W / 2},${H / 2})`);
      P.cross.style.display = "none";
    } else P.cross.style.display = "block";
    // (Round 15: a vehicle of its own guns says its own: the AA's, tanks.js.)
    const txt = this.overlayText ? this.overlayText(sight) : `${sight ? `RANGE ${this.rangeHit === false ? "----" : Math.round(this.range)} m  ` : ""}${this.ammoStats.name} ${left > 0 ? `RELOAD ${left.toFixed(1)}` : "READY"}`;
    if (P.read._t !== txt) {
      P.read._t = txt;
      P.read.textContent = txt;
    }
    P.read.style.transform = sight ? "translate(-50%, 90px)" : "translate(34px,-38px)";
  }

  hud() {
    this._hudSeen = performance.now();
    const S = this.spec;
    const kmh = Math.round(Math.abs(this.speed) * 3.6);
    const bearing = Math.round(((((-(this.yaw + this.turretYaw) * 180) / Math.PI) % 360) + 360) % 360);
    return {
      title: S.name,
      rows: [
        ["Speed", `${kmh} km/h${this.speed < -0.2 ? " (R)" : ""}`],
        ["Gun", `${this.ammoStats.label}: ${this.gunLeft > 0 ? `reloading ${this.gunLeft.toFixed(1)} s` : "ready"}`],
        ["Shells", AMMO_ORDER.map((id) => (id === this.ammo ? `[${TANK_AMMO[id].name}]` : TANK_AMMO[id].name)).join(" ") + (this.ammo !== "super" && this.superT > 0 ? ` · super ${Math.ceil(this.superT)} s` : "") + " (X)"],
        ["Turret", `${bearing}°`],
        ["Range", `${Math.round(this.range)} m`],
        ["Smoke", this.smokeT > 0 ? `${Math.ceil(this.smokeT)} s` : "ready"],
      ],
      bars: [{ label: "Reload", value: this.gunLeft > 0 ? 1 - this.gunLeft / this.gunFull : 1, hot: this.gunLeft > 0 }],
      weapon: `${this.ammoStats.label}${this.ammo === "super" ? "!" : ""} · X: next shell`,
      warning: this.health / this.maxHealth < 0.25 ? "ON FIRE: get out (F)!" : this.flooded ? "Engine flooded: get out (F) and swim" : this.inWater ? "In the water: slow going" : "",
      health: this.health / this.maxHealth,
      help: "W/S drive, A/D turn, mouse aim, LMB fire, X shell (1 AP, 2 HE, 3 SUPER), RMB MG, V sight, C smoke, F get out",
    };
  }

  infoPanel() {
    const S = this.spec;
    return {
      title: S.name,
      stats: [
        ["Armour", `${Math.round(this.health)} / ${this.maxHealth}`],
        ["Top speed", `${Math.round(S.speed * 3.6)} km/h (reverse ${Math.round(S.reverse * 3.6)})`],
        ["Turret traverse", `${Math.round((S.traverse * 180) / Math.PI)}° a second`],
        ...AMMO_ORDER.map((id) => {
          const A = ammoStats(S, id);
          return [A.label, `${A.damage} on a hit, a ${A.radius}-block blast, ${A.speed} m/s, reload ${A.reload} s${A.superReload ? ` (and ${A.superReload} s between two)` : ""}`];
        }),
        ["Gun elevation", `${Math.round((S.minPitch * 180) / Math.PI)}° to +${Math.round((S.maxPitch * 180) / Math.PI)}°`],
      ],
      controls: [
        ["W / S", "Forward / brake, reverse"],
        ["A / D", "Turn the hull"],
        ["Space", "Brake"],
        ["Mouse", "Aim (the turret follows at its own speed)"],
        ["Left click", "Main gun"],
        ["X (or 1 / 2 / 3)", "The shell: AP (a heavy hit), HE (a wide blast that blows up blocks), SUPER (a huge blast, slow, a long reload)"],
        ["Right click", this.model.roofMg ? "Machine gun (the coax beside the gun; the roof MG at what the gun isn't on)" : "Coaxial machine gun"],
        ["V / F5", "Gunner's sight"],
        ["C", "Smoke screen"],
        ["F", "Get out"],
      ],
    };
  }
}
const _coaxC = new THREE.Color(1.8, 1.4, 0.6);

// A smoke screen: grenades thrown out in a fan ahead of the turret, each a
// growing white cloud that hangs for a while. The enemy can't see through
// (tanks.js asks smokeBlocks()).
export const smokeClouds = [];
export function launchSmoke(v, mgr) {
  const fx = mgr.effects;
  const d = v.gunDir(new THREE.Vector3());
  d.y = 0;
  d.normalize();
  const c0 = new THREE.Color(0.86, 0.86, 0.84);
  const c1 = new THREE.Color(0.93, 0.93, 0.92);
  const now = performance.now() / 1000;
  for (let i = 0; i < 8; i++) {
    const a = (i / 7 - 0.5) * 1.4;
    const dir = d.clone().applyAxisAngle(_u.set(0, 1, 0), a);
    const at = v.pos.clone().addScaledVector(dir, 16 + Math.random() * 4);
    at.y = mgr.groundBelow(at.x, v.pos.y + 6, at.z) + 2;
    smokeClouds.push({ x: at.x, y: at.y, z: at.z, r: 6, until: now + 22 });
    for (let k = 0; k < Math.round(6 * Math.max(0.4, effectsQuality.scale)); k++) fx.smoke.spawn({ x: at.x + (Math.random() - 0.5) * 4, y: at.y + Math.random() * 3, z: at.z + (Math.random() - 0.5) * 4, vx: (Math.random() - 0.5) * 1.2, vy: 0.4 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 1.2, life: 18 + Math.random() * 6, size0: 4, size1: 12, color0: c0, color1: c1, alpha: 0.85, drag: 0.6, hold: 0.6 });
    fx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: 0.2, size0: 2, size1: 0.5, color0: new THREE.Color(3, 2.5, 1.5), alpha: 0.8 });
  }
  while (smokeClouds.length > 40) smokeClouds.shift();
  mgr.audio?._hit?.({ type: "bandpass", f: 500, q: 1, d: 0.25, v: 0.35, n: 8, spread: 0.05 });
}

// Does the segment a-b pass through a smoke cloud (still standing)?
export function smokeBlocks(a, b) {
  const now = performance.now() / 1000;
  for (let i = smokeClouds.length - 1; i >= 0; i--) {
    const c = smokeClouds[i];
    if (c.until < now) {
      smokeClouds.splice(i, 1);
      continue;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const L2 = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / L2, 0, 1);
    const px = a.x + dx * t - c.x;
    const py = a.y + dy * t - c.y;
    const pz = a.z + dz * t - c.z;
    if (px * px + py * py + pz * pz < c.r * c.r) return true;
  }
  return false;
}

VehicleManager.register("tank", Tank);

// (Round 13) Creative's tanks (the palette's Vehicles tab: js/content/vehicles.js): on the ground only.
VehicleManager.registerSummon?.("tiger", { type: "tank", alt: 0, data: () => ({ kind: "tiger" }) });
VehicleManager.registerSummon?.("mbt", { type: "tank", alt: 0, data: () => ({ kind: "mbt" }) });

// Puts a drivable tank down (the Creative palette, a call-in, a mission):
// kind "tiger" | "mbt", at pos (a Vector3 on the ground), heading yaw.
export function summonTank(vehicles, kind = "mbt", pos, yaw = 0, extra = {}) {
  const v = vehicles.create("tank", { kind: TANK_TYPES[kind] ? kind : "mbt", pos: [pos.x, pos.y, pos.z], yaw, ...extra });
  if (v) v.settle(true);
  return v;
}
