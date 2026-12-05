// (Round 23) The alien races: one registry for every kind of alien foot
// soldier, their numbers, how each one fights, and a way to put one in the
// world. The models are js/alien-models.js; the creatures themselves are
// ordinary mobs (js/mobs.js runs them, js/net/entities.js syncs them by
// kind), with two small hooks there: raceThink (movement: a sniper standing
// still while it charges, a brute's charge, an insectoid's leap) and
// raceFire (each race's own weapon).
//
// For other code (the UFO crews, the missions, a level full of aliens):
//   import { ALIEN_RACES, spawnAlien, pickAlienRace, racesUpTo } from "./alien-races.js";
//   spawnAlien("seer", { x, y, z })           // a race key or a mob kind; returns the mob
//   spawnAlien(pickAlienRace(4), pos, { aggro: true })
//   ALIEN_RACES.brute.health, .speed, .danger, .weapon, .name, .blurb
//   ALIEN_RACE_LIST: every race, the least dangerous first.
// spawnAlien works once main.js has bound the mob manager (bindAlienRaces);
// online only the host's spawns count (a guest's copies come from the host).
//
// The races (danger 1-5; health in half-hearts like every mob; speed blocks/s):
//   green    trooper, laser pistol                        18 hp, quick
//   gray     sharpshooter, 3-round burst rifle            14 hp, quick
//   blue     flanker, close scatter, blinks round you     16 hp, fastest biped
//   skitter  insectoid: 5-round acid bursts, leaps        18 hp, very fast
//   red      armoured brute, plasma that blasts           46 hp, slow
//   saurian  reptilian trooper: plasma grenades lobbed in an arc   36 hp
//   jelly    floating psychic: slow homing orbs           26 hp, slow, floats
//   seer     tall grey: a charged sniper beam (1.3 s telegraph: a violet
//            sight line; break the line of sight or keep moving)   20 hp
//   brute    juggernaut: a roaring wind-up, then a charge (sidestep it:
//            it stuns itself on a wall); a scatter cannon up close  110 hp
//   golem    crystal golem: a shotgun of crystal shards   140 hp, slowest
import * as THREE from "three";
import { ITEM } from "./items.js";
import { shooterCause } from "./damage.js";
import { IS_SOLID } from "./blocks.js";

// ---------- The registry ----------

export const ALIEN_RACES = {
  green: { kind: "alien", name: "Green trooper", danger: 1, weapon: "pistol", blurb: "The common foot soldier: a laser pistol." },
  gray: { kind: "alien_gray", name: "Gray sharpshooter", danger: 2, weapon: "burst", blurb: "Tall and quick, a long-range burst rifle." },
  blue: { kind: "alien_blue", name: "Blue flanker", danger: 2, weapon: "scatter", blurb: "Closes in and blinks round you; a scatter up close." },
  skitter: { kind: "alien_skitter", name: "Skitterer", danger: 2, weapon: "acid", blurb: "An insectoid: fast, it leaps, and spits acid in bursts of five." },
  red: { kind: "alien_red", name: "Red brute", danger: 3, weapon: "plasma", blurb: "Armoured and slow: plasma that blasts the ground." },
  saurian: { kind: "alien_saurian", name: "Saurian trooper", danger: 3, weapon: "lob", blurb: "A reptilian soldier lobbing plasma grenades in an arc." },
  jelly: { kind: "alien_jelly", name: "Medusoid", danger: 3, weapon: "orbs", blurb: "A floating jellyfish psychic: slow orbs that follow you." },
  seer: { kind: "alien_seer", name: "Seer", danger: 4, weapon: "sniper", blurb: "A tall grey: a charged sniper beam. Its sight line warns you." },
  brute: { kind: "alien_brute", name: "Juggernaut", danger: 4, weapon: "charge", blurb: "A squat armoured brute: it charges. Sidestep; a wall stuns it." },
  golem: { kind: "alien_golem", name: "Crystal golem", danger: 5, weapon: "shards", blurb: "A hulk of stone and crystal: a shotgun of crystal shards." },
};
for (const [key, r] of Object.entries(ALIEN_RACES)) r.key = key;
export const ALIEN_RACE_LIST = Object.values(ALIEN_RACES).sort((a, b) => a.danger - b.danger);
export const ALIEN_RACE_BY_KIND = Object.fromEntries(ALIEN_RACE_LIST.map((r) => [r.kind, r]));

// The new races' mob specs (js/mobs.js merges them into SPECIES; the four
// older kinds keep theirs there). race: the weapon / behaviour key.
const DROPS = (n) => [[ITEM.APPLE, 1, 2, 0.35], [ITEM.GOLDEN_APPLE, 1, 1, 0.03 * n], [ITEM.GOLD_INGOT, 1, n, 0.12 * n]];
export const ALIEN_SPECIES = {
  alien_skitter: {
    name: "Skitterer", alien: true, hostile: true, special: true, health: 18, r: 0.45, h: 0.95, eye: 0.7, glows: true, race: "acid",
    speed: 2.6, chaseSpeed: 5.4, maxDrop: 5, damage: 0, sight: 90, ranged: true, laser: true, laserDamage: 1.5, strafes: true,
    weapon: "acid", shootMin: 3, shootMax: 40, shootCooldown: 2.4, noBurn: true, pathfind: true, bigJump: true, noFall: true,
    drops: DROPS(1),
  },
  alien_saurian: {
    name: "Saurian trooper", alien: true, hostile: true, special: true, health: 36, r: 0.36, h: 1.95, eye: 1.6, glows: true, race: "lob",
    speed: 1.5, chaseSpeed: 3.4, maxDrop: 4, damage: 0, sight: 95, ranged: true, laser: true, laserDamage: 6, strafes: true,
    weapon: "lob", shootMin: 7, shootMax: 48, shootCooldown: 2.9, noBurn: true, pathfind: true, bigJump: true,
    drops: DROPS(2),
  },
  alien_jelly: {
    name: "Medusoid", alien: true, hostile: true, special: true, health: 26, r: 0.5, h: 2.4, eye: 1.95, glows: true, race: "orbs",
    speed: 0.9, chaseSpeed: 1.7, maxDrop: 9, damage: 0, sight: 85, ranged: true, laser: true, laserDamage: 4, strafes: true,
    weapon: "orbs", shootMin: 5, shootMax: 60, shootCooldown: 3.3, noBurn: true, pathfind: true, noFall: true,
    drops: DROPS(2),
  },
  alien_seer: {
    name: "Seer", alien: true, hostile: true, special: true, health: 20, r: 0.3, h: 2.55, eye: 2.25, glows: true, race: "sniper",
    speed: 1.3, chaseSpeed: 2.9, maxDrop: 4, damage: 0, sight: 150, ranged: true, laser: true, laserDamage: 9,
    weapon: "sniper", shootMin: 14, shootMax: 130, shootCooldown: 4.6, noBurn: true, pathfind: true, bigJump: true,
    drops: DROPS(3),
  },
  alien_brute: {
    name: "Juggernaut", alien: true, hostile: true, special: true, health: 110, r: 0.58, h: 1.95, eye: 1.25, glows: true, race: "charge",
    speed: 1.0, chaseSpeed: 2.3, maxDrop: 4, damage: 0, sight: 80, ranged: true, laser: true, laserDamage: 2,
    weapon: "charge", shootMin: 0, shootMax: 14, shootCooldown: 2.4, noBurn: true, pathfind: true, knockResist: 0.8,
    drops: DROPS(3),
  },
  alien_golem: {
    name: "Crystal golem", alien: true, hostile: true, special: true, health: 140, r: 0.62, h: 2.6, eye: 2.0, glows: true, race: "shards",
    speed: 0.75, chaseSpeed: 1.6, maxDrop: 4, damage: 0, sight: 75, ranged: true, laser: true, laserDamage: 2,
    weapon: "shards", shootMin: 0, shootMax: 28, shootCooldown: 2.8, noBurn: true, pathfind: true, knockResist: 0.9,
    drops: [[ITEM.GOLD_INGOT, 1, 4, 0.6], [ITEM.GOLDEN_APPLE, 1, 1, 0.15]],
  },
};
for (const r of ALIEN_RACE_LIST) {
  const s = ALIEN_SPECIES[r.kind];
  if (s) {
    r.health = s.health;
    r.speed = s.chaseSpeed;
  }
}
// (The four older kinds' numbers, for the registry: js/mobs.js SPECIES.)
Object.assign(ALIEN_RACES.green, { health: 18, speed: 3.1 });
Object.assign(ALIEN_RACES.gray, { health: 14, speed: 3.6 });
Object.assign(ALIEN_RACES.blue, { health: 16, speed: 4.2 });
Object.assign(ALIEN_RACES.red, { health: 46, speed: 2.3 });

// Where each new race's shot leaves it (js/mobs.js MUZZLES: the pivot of the
// arm holding the gun and the reach to the muzzle, in model pixels).
export const ALIEN_MUZZLES = {
  alien_seer: { pivot: [3.5, 27, 0], reach: 28 },
  alien_brute: { pivot: [9, 17, 0], reach: 16 },
  alien_jelly: { pivot: [0, 25, 1], reach: 3 },
  alien_skitter: { pivot: [0, 9, 6], reach: 5 },
  alien_saurian: { pivot: [5, 20, 0], reach: 19 },
  alien_golem: { pivot: [0, 23, 5], reach: 2 },
};

// ---------- Picking and spawning ----------

let MOBS = null;
let FX = null;

// main.js: the mob manager (spawnAlien's), and the effects for the races' shots.
export function bindAlienRaces(mobs, deps = {}) {
  MOBS = mobs;
  FX = new AlienFx({ mobs, ...deps });
  return FX;
}

export function alienFx() {
  return FX;
}

// A race (key or mob kind) by name; null if none.
export function raceOf(race) {
  if (!race) return null;
  if (typeof race === "object") return race.kind ? race : null;
  return ALIEN_RACES[race] || ALIEN_RACE_BY_KIND[race] || null;
}

// The races at most `danger`.
export function racesUpTo(danger) {
  return ALIEN_RACE_LIST.filter((r) => r.danger <= danger);
}

// A race for a fight of danger `danger` (1-5): the races at that danger and
// below, the ones nearest it likelier. Returns the race's mob kind (onlyNew:
// one of the six new races, null if none is that tame).
export function pickAlienRace(danger = 2, rnd = Math.random, onlyNew = false) {
  const list = racesUpTo(Math.max(1, danger)).filter((r) => !onlyNew || ALIEN_SPECIES[r.kind]);
  if (!list.length) return null;
  let total = 0;
  const w = list.map((r) => {
    const k = 1 / (1 + Math.abs(danger - r.danger) * 1.3);
    total += k;
    return k;
  });
  let x = rnd() * total;
  for (let i = 0; i < list.length; i++) if ((x -= w[i]) <= 0) return list[i].kind;
  return list[list.length - 1].kind;
}

// A UFO's crew kind (js/ufos.js _crewKind): the older pick (`base`) or, more
// often on bigger ships (sizeIdx 0 small - 4 mothership), one of the new
// races of about the ship's danger.
export function crewRace(base, sizeIdx = 0, rnd = Math.random) {
  if (rnd() > 0.3 + sizeIdx * 0.08) return base;
  const k = pickAlienRace(Math.min(5, 1.5 + sizeIdx * 0.9), rnd, true);
  return k || base;
}

// A landing party's kinds (js/missions.js _waveKinds) mixed by the tier's
// danger: about a third of them become new races of that danger or below.
export function waveRaces(kinds, tier = 1, rnd = Math.random) {
  const out = kinds.slice();
  const danger = Math.min(5, 1 + tier * 0.8);
  const n = Math.max(1, Math.round(out.length / 3));
  for (let i = 0; i < n; i++) {
    const k = pickAlienRace(danger, rnd, true);
    if (k) out[(i * 2 + 1) % out.length] = k;
  }
  return out;
}

// Puts an alien of `race` (a key, a mob kind or a race) at pos ({x, y, z}:
// its feet), hunting at once unless opts.aggro === false. opts.mobs: another
// mob manager. Returns the mob (null if it couldn't: water, a guest's world).
export function spawnAlien(race, pos, opts = {}) {
  const mobs = opts.mobs || MOBS;
  const r = raceOf(race);
  if (!mobs || !r || !pos) return null;
  const m = mobs.spawn(r.kind, pos.x, pos.y, pos.z, opts.wet ? { wet: true } : undefined);
  if (!m) return null;
  if (opts.aggro !== false) {
    m.ai.target = true;
    m.aggro = true;
  }
  if (opts.health) m.health = m.maxHealth = opts.health;
  return m;
}

// ---------- Behaviour (js/mobs.js _think's hook: the host's AI) ----------

// After _think worked out where `m` goes (out: { x, z, speed, jump }): the
// race's own moves. dx, dz, distH: to its target (mgr.player, this frame's).
export function raceThink(mgr, m, dt, out, dx, dz, distH) {
  const spec = m.spec;
  const t = mgr.player;
  const hunting = !!m.ai.target && !t.dead;
  if (spec.race === "sniper") {
    if (m.charging > 0) {
      // Charging: stock-still, the sight line on the target; lost sight cancels it.
      out.speed = 0;
      m.charging -= dt;
      if (!hunting || m.hasLOS === false || m.stagger > 0) {
        m.charging = 0;
        m.charged = false;
        m.attackCooldown = Math.max(m.attackCooldown, 1.2);
      } else if (m.charging <= 0) {
        m.charged = false;
        fireSniper(mgr, m);
      }
    }
  } else if (spec.race === "charge") {
    brute(mgr, m, dt, out, dx, dz, distH, hunting);
  } else if (spec.race === "acid") {
    // A leap at the target now and then.
    m.leapCd = (m.leapCd ?? 2) - dt;
    if (hunting && m.onGround && m.leapCd <= 0 && distH > 6 && distH < 20 && m.hasLOS !== false) {
      m.leapCd = 2.5 + Math.random() * 2.5;
      const d = distH || 1;
      m.vel.y = 7.5;
      m.knock.x += (dx / d) * 8;
      m.knock.z += (dz / d) * 8;
    }
  }
}

// The Juggernaut: a wind-up (0.9 s, roaring, arms wide: m.charged), then a
// charge in a straight line (10.5 blocks/s, 1.6 s): a hit throws the player
// (9, a big shove); a wall stops it dazed (1.8 s, open to hits).
function brute(mgr, m, dt, out, dx, dz, distH, hunting) {
  const r = (m.rush ||= { phase: "", t: 0, dx: 0, dz: 0, cd: 2 });
  r.cd -= dt;
  if (!r.phase) {
    if (hunting && m.onGround && r.cd <= 0 && distH > 5 && distH < 26 && m.hasLOS !== false && m.stagger <= 0) {
      r.phase = "wind";
      r.t = 0.9;
      m.charged = true;
      mgr._voice?.(m, "attack");
    }
    return;
  }
  r.t -= dt;
  if (r.phase === "wind") {
    out.speed = 0;
    if (r.t <= 0) {
      const d = distH || 1;
      r.phase = "run";
      r.t = 1.6;
      r.dx = dx / d;
      r.dz = dz / d;
      m.charged = false;
      m.rushing = true;
    }
    return;
  }
  if (r.phase === "run") {
    out.x = r.dx;
    out.z = r.dz;
    out.speed = 10.5;
    out.jump = false;
    m.yaw = Math.atan2(r.dx, r.dz);
    const t = mgr.player;
    const p = t.position;
    if (!t.dead && Math.hypot(p.x - m.pos.x, p.z - m.pos.z) < m.spec.r + 1.1 && Math.abs(p.y - m.pos.y) < 2.2) {
      if (t.vehicle) t.vehicle.damage?.(18, "alien_brute");
      else mgr._hitPlayer(m, t, 9, 7, 16);
      endRush(m, 0.6);
      return;
    }
    if (m.blocked && r.t < 1.45) {
      // Into a wall: dazed.
      m.stagger = 1.8;
      m.dazed = 1.8;
      endRush(m, 0);
      FX?.dust(m.pos, 1);
      return;
    }
    if (r.t <= 0) endRush(m, 0.4);
    return;
  }
  if (r.phase === "recover") {
    out.speed = 0;
    if (r.t <= 0) r.phase = "";
  }
}
function endRush(m, recover) {
  const r = m.rush;
  r.phase = recover > 0 ? "recover" : "";
  r.t = recover;
  r.cd = 4.5 + Math.random() * 3;
  m.rushing = false;
  m.charged = false;
}

// ---------- Weapons (js/mobs.js _shootLaser's hook) ----------

const COLORS = {
  acid: new THREE.Color(2.2, 5, 0.3),
  violet: new THREE.Color(3.6, 1.2, 6),
  pink: new THREE.Color(5, 1, 4),
  shard: new THREE.Color(1.6, 4.5, 6),
  scatter: new THREE.Color(5, 2.2, 0.4),
  plasma: new THREE.Color(1.8, 5, 0.8),
};

// Where m aims (its target's chest, or the vehicle it rides) and from where.
function aimOf(mgr, m) {
  const t = mgr.player;
  const veh = t.vehicle;
  const target = veh ? veh.pos.clone() : t.getEyePosition().clone();
  if (!veh) target.y -= 0.6;
  const vel = veh ? veh.vel : t.velocity;
  const from = mgr._muzzle(m, new THREE.Vector3().subVectors(target, m.pos).setY(target.y - m.pos.y - m.spec.eye + 0.4).normalize());
  return { target, vel, from, veh };
}

function spread(dir, s) {
  dir.x += (Math.random() - 0.5) * s * 2;
  dir.y += (Math.random() - 0.5) * s;
  dir.z += (Math.random() - 0.5) * s * 2;
  return dir.normalize();
}

// The race's own shot; true when it handled it (else the older weapons run).
export function raceFire(mgr, m, follow = false) {
  const race = m.spec.race;
  if (!race || !mgr.lasers) return false;
  const lasers = mgr.lasers;
  const cause = shooterCause(m.kind);
  const dmg = Math.max(1, Math.round(m.spec.laserDamage * (mgr.alienDamageScale ?? 1)));
  if (race === "sniper") {
    // The telegraph: 1.3 s charging, the sight line on (raceThink fires it).
    if (!(m.charging > 0)) {
      m.charging = 1.3;
      m.charged = true;
      FX?.chargeSound(m);
    }
    return true;
  }
  const { target, vel, from } = aimOf(mgr, m);
  const lead = (speed, k = 0.7) => target.clone().addScaledVector(vel || new THREE.Vector3(), Math.min(1.2, (target.distanceTo(from) / speed) * k));
  if (race === "acid") {
    // Five fast acid bolts, the first sets the burst going.
    if (!follow) {
      m.burst = 4;
      m.burstT = 0.1;
    }
    const dir = spread(lead(95).sub(from).normalize(), 0.03 + from.distanceTo(target) * 0.0005);
    lasers.fire({ from, dir, color: COLORS.acid, speed: 95, damage: dmg, owner: "alien", cause, source: m, range: 70, radius: 0.07, length: 0.9 });
    return true;
  }
  if (race === "lob") {
    FX?.lob(m, from, lead(18, 1.0), dmg);
    return true;
  }
  if (race === "orbs") {
    FX?.orbs(m, from, dmg);
    return true;
  }
  if (race === "charge") {
    // Up close only: a scatter cannon (six pellets).
    if (from.distanceTo(target) > 18) return true;
    const base = target.clone().sub(from).normalize();
    for (let i = 0; i < 6; i++) lasers.fire({ from, dir: spread(base.clone(), 0.16), color: COLORS.scatter, speed: 85, damage: dmg, owner: "alien", cause, source: m, range: 26, radius: 0.06, length: 0.8 });
    return true;
  }
  if (race === "shards") {
    // A shotgun of seven crystal shards from the chest.
    const base = lead(100, 0.5).sub(from).normalize();
    for (let i = 0; i < 7; i++) lasers.fire({ from, dir: spread(base.clone(), 0.13), color: COLORS.shard, speed: 100, damage: dmg, owner: "alien", cause, source: m, range: 34, radius: 0.05, length: 1.3 });
    return true;
  }
  return false;
}

// The Seer's shot: a very fast violet bolt (hard to dodge once fired: the
// telegraph is the dodge), with a beam drawn along it.
function fireSniper(mgr, m) {
  if (!mgr.lasers) return;
  const { target, from } = aimOf(mgr, m);
  const dir = spread(target.sub(from).normalize(), 0.004);
  const dmg = Math.max(1, Math.round(m.spec.laserDamage * (mgr.alienDamageScale ?? 1)));
  mgr.lasers.fire({ from, dir, color: COLORS.violet, speed: 420, damage: dmg, owner: "alien", cause: shooterCause(m.kind), source: m, range: 180, radius: 0.09, length: 7 });
  m.attack = 0;
  FX?.beam(from, dir, 160);
}

// ---------- The races' effects: lobs, orbs, sight lines (every machine) ----------

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const GRAV = 24;

export class AlienFx {
  constructor({ mobs, scene, effects, audio, world, player, vehicles }) {
    this.mobs = mobs;
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.world = world;
    this.player = player;
    this.vehicles = vehicles;
    this.shots = []; // lobs and orbs in flight
    this.onSend = null; // (event) the host's shots for the guests (js/net/aliens.js)
    this.resolve = null; // (ref) => an object with pos (online: a homing orb's target)
    this.refOf = null; // (obj) => its ref online
    this.group = new THREE.Group();
    this.group.name = "alien-fx";
    scene?.add(this.group);
    this._ball = new THREE.SphereGeometry(1, 10, 8);
    this._mats = {
      lob: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 5, 0.6), fog: false }),
      orb: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 1.2, 4.4), fog: false }),
      halo: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.4, 1.6), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      sight: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1, 6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      beam: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2, 7), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    cyl.translate(0, 0.5, 0);
    cyl.rotateX(Math.PI / 2); // along +Z
    this._cyl = cyl;
    this.sights = [];
    this.beams = [];
    this.fired = { lob: 0, orb: 0, beam: 0 }; // (tests)
  }

  _mesh(kind, r) {
    const m = new THREE.Mesh(this._ball, this._mats[kind]);
    m.scale.setScalar(r);
    const h = new THREE.Mesh(this._ball, this._mats.halo);
    h.scale.setScalar(2.2);
    m.add(h);
    this.group.add(m);
    return m;
  }

  // A plasma grenade lobbed from `from` to land at `at` (host; mirror: a guest's copy).
  lob(m, from, at, dmg, mirror = false, vel = null) {
    let v = vel;
    if (!v) {
      const dx = at.x - from.x;
      const dz = at.z - from.z;
      const d = Math.hypot(dx, dz);
      const T = Math.max(0.7, Math.min(2.3, d / 17));
      v = new THREE.Vector3(dx / T, (at.y - from.y + 0.5 * GRAV * T * T) / T, dz / T);
    }
    const s = { kind: "lob", pos: from.clone(), vel: v.clone(), life: 6, dmg, mirror, mesh: this._mesh("lob", 0.22), by: m ? m.kind : "alien_saurian" };
    this.shots.push(s);
    this.fired.lob++;
    if (!mirror) this.onSend?.(["l", r2(from.x), r2(from.y), r2(from.z), r2(v.x), r2(v.y), r2(v.z), dmg]);
    this._sound(from, "throw");
    this._cap();
    return s;
  }

  // Two slow homing orbs at m's target (host), or a guest's copy of one.
  orbs(m, from, dmg) {
    const t = this.mobs?.player;
    const veh = t?.vehicle;
    const target = veh || t;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const v = new THREE.Vector3(Math.sin(m.yaw) + side * Math.cos(m.yaw) * 0.8, 0.9, Math.cos(m.yaw) - side * Math.sin(m.yaw) * 0.8).normalize().multiplyScalar(9);
      this.orb(from.clone().add(_a.set(side * 0.4, 0.2, 0)), v, dmg, target, false);
    }
  }

  orb(from, vel, dmg, target, mirror = false, ref = 0) {
    const s = { kind: "orb", pos: from.clone(), vel: vel.clone(), life: 6.5, dmg, mirror, target, ref, mesh: this._mesh("orb", 0.3) };
    this.shots.push(s);
    this.fired.orb++;
    if (!mirror) this.onSend?.(["o", r2(from.x), r2(from.y), r2(from.z), r2(vel.x), r2(vel.y), r2(vel.z), dmg, this.refOf?.(target) || 0]);
    this._sound(from, "orb");
    this._cap();
    return s;
  }

  _cap() {
    while (this.shots.length > 60) this._end(this.shots.shift(), false);
  }

  _end(s, burst) {
    this.group.remove(s.mesh);
    if (!burst) return;
    const fx = this.effects;
    if (!fx?.glow) return;
    const c = s.kind === "lob" ? COLORS.plasma : COLORS.pink;
    for (let i = 0; i < 10; i++) fx.glow.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, vx: (Math.random() - 0.5) * 10, vy: Math.random() * 7, vz: (Math.random() - 0.5) * 10, life: 0.4, size0: 0.5, size1: 0.1, color0: c, alpha: 0.9, drag: 2 });
  }

  // Where the shot's target is (an orb's homing): an object with pos, a player, a vehicle.
  _targetPos(s) {
    let t = s.target;
    if (!t && s.ref && this.resolve) t = s.target = this.resolve(s.ref);
    if (!t) return null;
    if (t.pos) return t.pos;
    if (t.getEyePosition) return _b.copy(t.getEyePosition()).setY(t.getEyePosition().y - 0.5);
    if (t.position) return _b.copy(t.position).setY(t.position.y + 1);
    return null;
  }

  // This machine's own player (or the vehicle it is in), for the hits.
  _local() {
    const v = this.vehicles?.active;
    if (v && v.alive !== false) return { ref: v, pos: v.pos, r: v.hitRadius ?? 3 };
    const p = this.player;
    if (!p || p.dead) return null;
    return { ref: p, pos: _a.copy(p.position).setY(p.position.y + 0.9), r: 0.6 };
  }

  update(dt) {
    const w = this.world;
    const lt = this._local();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      if (s.kind === "lob") s.vel.y -= GRAV * dt;
      else {
        // An orb: slow, turning toward its target (1.8 rad/s), a little wobble.
        const tp = this._targetPos(s);
        if (tp) {
          const want = _b.copy(tp).sub(s.pos).normalize();
          const cur = s.vel.clone().normalize();
          const ang = cur.angleTo(want);
          if (ang > 1e-4) cur.lerp(want, Math.min(1, (1.8 * dt) / ang)).normalize();
          const sp = Math.min(17, s.vel.length() + 10 * dt);
          s.vel.copy(cur).multiplyScalar(sp);
        }
        s.vel.y += Math.sin(s.life * 7) * 0.6 * dt;
      }
      s.pos.addScaledVector(s.vel, dt);
      s.mesh.position.copy(s.pos);
      if (this.effects?.glow && Math.random() < 0.6) this.effects.glow.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, life: 0.3, size0: s.kind === "lob" ? 0.35 : 0.45, size1: 0.05, color0: s.kind === "lob" ? COLORS.plasma : COLORS.pink, alpha: 0.7 });
      let hit = s.life <= 0;
      const bx = Math.floor(s.pos.x);
      const by = Math.floor(s.pos.y);
      const bz = Math.floor(s.pos.z);
      if (!hit && w?.getBlock && IS_SOLID[w.getBlock(bx, by, bz)]) hit = true;
      // This machine's own player: an orb that touches it, a lob that reaches it.
      if (!hit && lt && s.pos.distanceTo(lt.pos) < lt.r + (s.kind === "orb" ? 0.55 : 0.6)) {
        hit = true;
        if (s.kind === "orb") this._hurtLocal(lt, s.dmg, "alien_jelly", s.pos);
      }
      if (hit) {
        if (s.kind === "lob" && !s.mirror && this.effects?.explode) this.effects.explode(s.pos.clone(), { radius: 1.5, source: "alien_saurian_plasma" });
        this._end(s, true);
        this.shots.splice(i, 1);
      }
    }
    this._updateSights(dt);
  }

  _hurtLocal(lt, dmg, cause, from) {
    const r = lt.ref;
    if (r === this.player) r.damage?.(dmg, cause, { projectile: true, from: from.clone() });
    else r.damage?.(dmg, cause);
  }

  // The Seers' sight lines while they charge (every machine draws them from
  // the synced "charged" flag: from the rod along where it looks).
  _updateSights(dt) {
    const list = this.mobs?.mobs || [];
    let n = 0;
    for (const m of list) {
      if (m.dead || !m.charged || m.spec.race !== "sniper") continue;
      let s = this.sights[n];
      if (!s) {
        s = this.sights[n] = new THREE.Mesh(this._cyl, this._mats.sight);
        s.frustumCulled = false;
        this.group.add(s);
      }
      s.visible = true;
      // From the rod's tip, toward its target (the host's) or along its gaze.
      const from = this.mobs._muzzle ? this.mobs._muzzle(m, _a.set(Math.sin(m.yaw), 0, Math.cos(m.yaw))) : _a.set(m.pos.x, m.pos.y + m.spec.eye, m.pos.z);
      const dir = _b.set(Math.sin(m.yaw + (m.headYaw || 0)) * Math.cos(m.headPitch || 0), Math.sin(m.headPitch || 0), Math.cos(m.yaw + (m.headYaw || 0)) * Math.cos(m.headPitch || 0)).normalize();
      const len = Math.min(140, (m.net ? 80 : this.mobs.player ? from.distanceTo(this.mobs.player.position) + 2 : 80));
      s.position.copy(from);
      s.lookAt(_a.copy(from).add(dir));
      const pulse = 0.02 + 0.03 * Math.abs(Math.sin(performance.now() / 60));
      s.scale.set(pulse, pulse, len);
      n++;
    }
    for (let i = n; i < this.sights.length; i++) this.sights[i].visible = false;
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      const k = Math.max(0, b.life / 0.35);
      b.mesh.scale.x = b.mesh.scale.y = 0.12 * k + 0.01;
      if (b.life <= 0) {
        this.group.remove(b.mesh);
        this.beams.splice(i, 1);
      }
    }
  }

  // The sniper beam's afterglow (from, unit dir, length to the first block).
  beam(from, dir, max) {
    let len = max;
    const hit = this.world?.raycast?.(from, dir, max, { solidOnly: true });
    if (hit) len = hit.distance;
    const mesh = new THREE.Mesh(this._cyl, this._mats.beam);
    mesh.frustumCulled = false;
    mesh.position.copy(from);
    mesh.lookAt(_a.copy(from).add(dir));
    mesh.scale.set(0.12, 0.12, len);
    this.group.add(mesh);
    this.beams.push({ mesh, life: 0.35 });
    this.fired.beam++;
    this._sound(from, "beam");
  }

  dust(p, s = 1) {
    const fx = this.effects;
    if (!fx?.smoke) return;
    const c = new THREE.Color(0.5, 0.45, 0.38);
    for (let i = 0; i < 8; i++) fx.smoke.spawn({ x: p.x, y: p.y + 0.3, z: p.z, vx: (Math.random() - 0.5) * 4 * s, vy: 1 + Math.random(), vz: (Math.random() - 0.5) * 4 * s, life: 1.2, size0: 0.5, size1: 1.8, color0: c, alpha: 0.5, drag: 1.5 });
  }

  chargeSound(m) {
    const a = this.audio;
    const d = this.player ? m.pos.distanceTo(this.player.position) : 0;
    if (!a?.ctx || d > 90) return;
    try {
      const ctx = a.ctx;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(180, t);
      o.frequency.exponentialRampToValueAtTime(1400, t + 1.25);
      const g = ctx.createGain();
      const k = 0.12 / (1 + d / 20);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(k, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
      o.connect(g).connect(a.buses?.creatures || a.master);
      o.start(t);
      o.stop(t + 1.4);
    } catch {}
  }

  _sound(at, kind) {
    const a = this.audio;
    const d = this.player ? at.distanceTo(this.player.position) : 0;
    if (!a || d > 80) return;
    if (kind === "throw") a.playThrow?.();
    else a.playBlaster?.(d, "alien");
  }

  // A guest: the host's shot (["l", ...] a lob, ["o", ...] an orb).
  applyEvent(e) {
    if (!Array.isArray(e) || !e.slice(1, 8).every(Number.isFinite)) return;
    const from = new THREE.Vector3(e[1], e[2], e[3]);
    const v = new THREE.Vector3(e[4], e[5], e[6]);
    if (e[0] === "l") this.lob(null, from, null, e[7], true, v);
    else if (e[0] === "o") this.orb(from, v, e[7], null, true, e[8] || 0);
  }

  clear() {
    for (const s of this.shots) this.group.remove(s.mesh);
    this.shots.length = 0;
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
