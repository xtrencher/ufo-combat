// (Round 23) Varied enemy squads. The player: "make it so that other planes
// also spawn". Round 22's aircraft (js/plane-specs.js) fly for the other
// side too, as squads the director (SquadDirector, below) sends now and
// then, besides the patrol fighters (js/enemy-jets.js, which now fly every
// fighter type):
//   pair   two patrol fighters of one type (F-14s, Su-57s, F-35s, A-10s,
//          P-51s, F-16s): another air force's, hunting UFOs; they leave the
//          player alone unless attacked (as any patrol fighter).
//   a10    two hijacked A-10s on strafing runs at a player on the ground
//          (or in a ground vehicle): the GAU-8's BRRRT, Mavericks.
//   p51    two or three hijacked P-51s dogfighting a player in the air:
//          guns only.
//   ac130  (rare) a hijacked AC-130 gunship circling a player on the
//          ground, its 40 mm and 105 mm firing out of its left side
//          (acOrbit, called from EnemyJet._autopilot).
// Each squad is a set of EnemyJets (online the host's, drawn for everyone
// as any enemy fighter: js/net/entities.js with their type). A hostile
// squad gives up after SQUAD_LIFE seconds and flies off (`leaving`); every
// squad's aircraft go when far from everyone, as the patrols do. Squads
// come only where patrol fighters may (EnemyJetManager.allowed, its count
// setting above 0), and only while a player is in Survival.
import * as THREE from "three";
import { shellsOf } from "./vehicle-tank.js";

export const SQUAD = {
  first: [100, 170], // s before the first squad
  every: [140, 240], // s between squads
  life: 150, // s a hostile squad fights before it flies off
  acEvery: 600, // s at least between two gunships
  max: 4, // squad aircraft at once (besides the patrols and the missions' fighters)
};
// The kinds' weights (a hostile kind only when it has a target that suits it).
const KINDS = [
  ["pair", 45],
  ["a10", 20],
  ["p51", 20],
  ["ac130", 15],
];
const PAIR_TYPES = ["f14", "su57", "f35", "a10", "p51", "f16"];
// The gunship's orbit (blocks, blocks/s) and guns.
export const AC_ORBIT = { radius: 430, alt: 170, speed: 62 };
export const AC_GUNS = {
  g40: { every: 0.5, burst: 4, pause: 2.6, speed: 640, damage: 14, radius: 2.4, look: 4, spread: 7 },
  g105: { every: 6.5, speed: 520, damage: 45, radius: 5.5, look: 10, spread: 9 },
  range: 1000,
};

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

// ---------- The gunship's orbit (an EnemyJet with squad "ac130") ----------

// Steers the hijacked AC-130 round its foe (left-hand, the centre off the
// left wing, as the player's orbit: plane-features.js) and fires its side
// guns at them when they are out of the left side. Returns the wanted
// heading, pitch and throttle for the autopilot.
export function acOrbit(jet, dt, foePos) {
  const o = jet.acOrbit || (jet.acOrbit = { c: foePos.clone(), g40: 2, g105: 4, burst: 0 });
  // (The centre follows the foe at walking pace or so: a running player is circled still.)
  const dx = foePos.x - o.c.x;
  const dz = foePos.z - o.c.z;
  const dd = Math.hypot(dx, dz);
  const step = Math.min(dd, 14 * dt + Math.max(0, dd - 200));
  if (dd > 1e-3) {
    o.c.x += (dx / dd) * step;
    o.c.z += (dz / dd) * step;
  }
  o.c.y = foePos.y;
  const mgr = jet.manager;
  const R = AC_ORBIT.radius;
  const rx = jet.pos.x - o.c.x;
  const rz = jet.pos.z - o.c.z;
  const r = Math.hypot(rx, rz) || 1;
  // The point a little ahead on the circle (round with the angle falling: the centre on the left).
  const th = Math.atan2(rz, rx) - (r > R * 1.6 ? 0.9 : 0.4);
  const tx = o.c.x + Math.cos(th) * R;
  const tz = o.c.z + Math.sin(th) * R;
  const ground = mgr.groundBelow ? mgr.groundBelow(o.c.x, 300, o.c.z) : o.c.y;
  const alt = Math.max(ground, o.c.y) + AC_ORBIT.alt;
  const wantYaw = Math.atan2(-(tx - jet.pos.x), -(tz - jet.pos.z));
  // (In the steady bank the autopilot's aim pitch reads low: the turn's lift
  // climbs it. An integral term trims that out, and less power when high.)
  const err = alt - jet.pos.y;
  o.trim = clamp((o.trim || 0) + err * dt * 0.0015, -0.5, 0.3);
  const wantPitch = clamp(err / 120 + o.trim, -0.6, 0.3);
  const throttle = 0.72 - clamp(-err / 150, 0, 0.3);
  // The guns: when the foe is off the left side, within range.
  const toF = _v.copy(foePos).sub(jet.pos);
  const dist = toF.length();
  const left = jet.right(_w).multiplyScalar(-1);
  const side = toF.clone().setY(0).normalize().dot(left.setY(0).normalize());
  o.g40 -= dt;
  o.g105 -= dt;
  if (dist < AC_GUNS.range && side > 0.55 && jet.alive) {
    if (o.g40 <= 0) {
      fireShell(jet, foePos, AC_GUNS.g40);
      o.burst++;
      o.g40 = o.burst % AC_GUNS.g40.burst === 0 ? AC_GUNS.g40.pause : AC_GUNS.g40.every;
    }
    if (o.g105 <= 0) {
      fireShell(jet, foePos, AC_GUNS.g105);
      o.g105 = AC_GUNS.g105.every;
    }
  }
  jet.acSide = side; // (tests)
  return { yaw: wantYaw, pitch: wantPitch, throttle, dist };
}

// One shell from the gunship's left side at `at` (a little off: the gunner
// leads a walking target loosely), on a ballistic arc (the tanks' shells,
// js/vehicle-tank.js ShellSystem: the blast is the enemy's).
function fireShell(jet, at, G) {
  const mgr = jet.manager;
  const from = new THREE.Vector3(-3.2, -0.6, -4.0).applyQuaternion(jet.q).add(jet.pos);
  const aim = at.clone();
  aim.x += (Math.random() - 0.5) * G.spread * 2;
  aim.z += (Math.random() - 0.5) * G.spread * 2;
  const d = aim.sub(from);
  const t = d.length() / G.speed;
  d.y += 0.5 * 20 * t * t; // (the shell's drop over its flight: SHELL_G)
  const vel = d.normalize().multiplyScalar(G.speed);
  const foes = () => mgr.ground?.foes?.() || [mgr.player];
  shellsOf(mgr).fire({ pos: from, vel, owner: jet, cause: "enemyshell", damage: G.damage, ufoDamage: 0, radius: G.radius, look: G.look, player: false, foes });
  mgr.effects?.glow?.spawn({ x: from.x, y: from.y, z: from.z, life: 0.08, size0: G.radius > 4 ? 4 : 2, size1: 0.5, color0: _flash, alpha: 0.9 });
  jet._sound?.(() => mgr.audio?.playCannon?.());
  jet.acShots = (jet.acShots || 0) + 1; // (tests)
}
const _flash = new THREE.Color(6, 3.4, 1.0);

// ---------- The director ----------

export class SquadDirector {
  constructor({ enemyJets, vehicles, player }) {
    this.enemyJets = enemyJets;
    this.vehicles = vehicles;
    this.player = player;
    this.timer = rand(SQUAD.first[0], SQUAD.first[1]);
    this.acT = SQUAD.acEvery * 0.5; // (no gunship in the first five minutes)
    this.hostileOk = () => this._people().some((p) => !p.creative); // (online: any player in Survival)
    this.sent = []; // (tests: the squads sent: { kind, type, n })
    enemyJets.squads = this;
  }

  get jets() {
    return this.enemyJets.jets.filter((j) => j.squad);
  }

  // The players (online the host's list).
  _people() {
    const t = this.enemyJets.targets;
    return (t ? t() : [this.player]).filter((p) => p && !p.dead);
  }

  update(dt) {
    const ej = this.enemyJets;
    const veh = this.vehicles;
    if (!veh.enabled || !ej.enabled || ej.puppets) return;
    this.acT -= dt;
    // The hostile ones' time is up: off they fly.
    for (const j of this.jets) {
      j.squadT = (j.squadT || 0) + dt;
      if (j.hijacked && j.squadT > SQUAD.life && !j.leaving) leave(j);
    }
    if (!ej.allowed() || !(ej.config.count > 0)) return;
    // (Only for players in Survival: in Creative the patrols are enough.)
    if (!this._people().some((p) => !p.creative)) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = rand(SQUAD.every[0], SQUAD.every[1]);
    if (this.jets.length >= SQUAD.max) return;
    this.send();
  }

  // Sends a squad: `kind` (else picked), at `target` (a player-like: else picked).
  send(kind = null, target = null) {
    const people = this._people();
    if (!people.length) return null;
    const hostile = this.hostileOk();
    const onGround = (p) => !p.vehicle || p.vehicle.isGround || p.vehicle.onGround;
    const inAir = (p) => p.vehicle && !p.vehicle.isGround && !p.vehicle.onGround && p.vehicle.type === "jet";
    if (!kind) {
      const ok = KINDS.filter(([k]) => k === "pair" || (hostile && (k === "a10" ? people.some(onGround) : k === "p51" ? people.some(inAir) : people.some(onGround) && this.acT <= 0)));
      let total = 0;
      for (const [, w] of ok) total += w;
      let r = Math.random() * total;
      kind = ok[ok.length - 1][0];
      for (const [k, w] of ok) if ((r -= w) <= 0) {
        kind = k;
        break;
      }
    }
    const fit = kind === "p51" ? inAir : kind === "a10" || kind === "ac130" ? onGround : null;
    // (A hostile squad goes for a player in Survival, a test's target whoever it is.)
    const pool = (fit ? people.filter(fit) : people).filter((p) => kind === "pair" || !p.creative);
    const foe = target || pool[Math.floor(Math.random() * pool.length)] || people[0];
    const center = foe.vehicle ? foe.vehicle.pos : foe.position;
    const angle = Math.random() * Math.PI * 2;
    const type = kind === "pair" ? PAIR_TYPES[Math.floor(Math.random() * PAIR_TYPES.length)] : kind;
    const n = kind === "ac130" ? 1 : kind === "p51" ? 2 + (Math.random() < 0.5 ? 1 : 0) : 2;
    const out = [];
    for (let i = 0; i < n; i++) {
      // (In a loose line abreast, a little apart.)
      const j = this.enemyJets.spawn({ center, angle: angle + i * 0.06, dist: kind === "ac130" ? 1500 : undefined, jetType: type, hostile: kind !== "pair", quiet: true, toward: kind !== "pair" });
      if (!j) continue;
      j.squad = kind;
      j.squadT = 0;
      if (kind !== "pair" && foe !== this.player) j.foe = foe;
      if (kind === "a10") j.cannonScale = 0.55; // (the GAU-8 at a player: a run hurts, it doesn't shred)
      out.push(j);
    }
    if (kind === "ac130") this.acT = SQUAD.acEvery;
    const msg = { a10: "HIJACKED A-10s INBOUND: strafing runs! Get under cover or shoot them down.", p51: "Hijacked P-51 Mustangs are coming for you: dogfight!", ac130: "ENEMY GUNSHIP! A hijacked AC-130 is circling overhead: take cover, or shoot it down.", pair: null }[kind];
    if (msg && (foe === this.player || !this.enemyJets.targets)) this.vehicles.onMessage?.(msg);
    this.sent.push({ kind, type, n: out.length });
    return out;
  }

  clear() {
    for (const j of this.jets) this.vehicles.remove(j);
  }
}

// A squad's aircraft gives up and flies off (no longer anyone's foe).
export function leave(j) {
  j.leaving = true;
  j.hijacked = false;
  j.provoked = 0;
  const a = Math.random() * Math.PI * 2;
  j.leaveDir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
}
