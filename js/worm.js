// (Round 23) THE WORM: a huge burrowing worm (an original design; the model
// is js/worm-model.js). About 300 blocks long and 25 thick, it swims
// through the ground under deserts and plains:
//   UNDERGROUND you see it coming: a bulge of earth running over the ground,
//     dust and clods thrown up, a rumble, the ground shaking.
//   THE ERUPTION: it slows under its prey (the ground cracks: a red ring
//     and a pillar of light where it will come up, about two seconds), then
//     bursts out in a huge arc (some 90 blocks high, 150 long), its mouth
//     of four petals wide open, and dives back in, the whole body pouring
//     after it. What is over the hole as it comes up is SWALLOWED: a player
//     on foot (held in its throat, hurt every second, spat out after three:
//     shoot the THROAT to be spat out sooner), a creature (gone), a ground
//     vehicle (half its health, spat out), an empty one (crushed). The
//     eruption's shockwave knocks over what is near (jump it).
//   ITS PHASES (by its health): over two thirds it hunts by erupting; below
//     two thirds it also REARS: it comes up and stays up, swaying, spitting
//     acid that rains down in burning pools; below a third it is ENRAGED:
//     faster, quicker to come up, and it breaches at low aircraft too (its
//     jaws hurt an aircraft they reach: 90).
//   FIGHTING IT (planes and tanks): its hide is armour (the colossi's rules:
//     small arms do nothing, heavy hits chip it). Its weak points: the
//     THROAT (only while the mouth is open) and six glowing VENTS along its
//     flanks (only while that part of it is out of the ground). A vent
//     destroyed, or a hard hit in the throat, STUNS it: it crashes down and
//     lies on the surface a few seconds, every weak point taking double.
// Online the host runs it (as the colossi): js/net/worm.js sends its head's
// position and motion, its phase, the mouth, its health and its parts; a
// guest's copy follows the head and lays its own body along the same path;
// each machine judges what happens to its own player (a swallow, a jaw, a
// shockwave), and a guest's hits go to the host.
//
// It uses the colossi's shared parts (js/colossi.js: the targets, the
// warnings and shockwaves of js/colossus-attacks.js, the acid globs, the
// sounds), and is hit by every weapon that hits UFOs (js/ufos.js extras).
import * as THREE from "three";
import { buildWorm, wormMaterials, setWormLod, BULGE_MAX } from "./worm-model.js";
import { BIOME } from "./biomes.js";
import { BLOCK } from "./blocks.js";

const N = 44; // segments
const SP = 6.4; // between segments
const R = 11; // the head's radius
const STEP = 1.6; // the path's points
const CAP = Math.ceil((R * 0.4 + N * SP) / STEP) + 40;
const G = 36; // gravity on an eruption
const DEPTH = 28; // how deep it swims
const VENT_SEGS = [7, 12, 17, 22, 27, 32];
const GRASS_TOP = [0.44, 0.52, 0.3];
export const WORM_SPEC = { name: "THE WORM", short: "Worm", hp: 9000 };
export const WORM_WEAK = {
  throat: { hp: 2600, transfer: 1, bonus: 0, label: "THROAT" },
  vent: { hp: 700, transfer: 0.7, bonus: 400, label: "VENT" },
};
// The damage it does (half-hearts on foot: the player has 20; vehicles in their own health).
export const WORM_DAMAGE = { swallow: 6, swallowDps: 3, swallowT: 3, vehicleSwallow: 0.5, jaws: 90, eruptWave: 6, bump: 45, spitPool: 4 };
const HEAVY_HIT = 600;
const HEAVY_BLAST = 12;
const PHASES = ["travel", "rise", "breach", "dive", "rear", "stunned", "dying", "dead", "leave"];
// The roaming worm's country.
const WORM_BIOMES = new Set([BIOME.DESERT, BIOME.PLAINS, BIOME.MEADOW, BIOME.SAVANNA, BIOME.BADLANDS]);

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _a = V();
const _b = V();
const _c = V();
const _d = V();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = V();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const r1 = (v) => Math.round(v * 10) / 10;
// Turns angle `a` toward `b` by at most `max`.
const turnTo = (a, b, max) => a + clamp(Math.atan2(Math.sin(b - a), Math.cos(b - a)), -max, max);
let nextId = 1;

// The body's thickness along it (0 the head - 1 the tail's tip).
function profile(u) {
  if (u < 0.12) return 10.6 + 1.9 * (u / 0.12);
  return 12.5 * (1 - Math.pow((u - 0.12) / 0.88, 2.1) * 0.78);
}

function raySphere(o, d, c, r, maxDist) {
  const ox = o.x - c.x;
  const oy = o.y - c.y;
  const oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  let t = -b - Math.sqrt(disc);
  if (t < 0) t = cc < 0 ? 0 : -1;
  return t >= 0 && t <= maxDist ? t : -1;
}

function segDist(p, a, b) {
  _s.subVectors(b, a);
  const l2 = _s.lengthSq();
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * _s.x + (p.y - a.y) * _s.y + (p.z - a.z) * _s.z) / l2, 0, 1) : 0;
  return Math.hypot(a.x + _s.x * t - p.x, a.y + _s.y * t - p.y, a.z + _s.z * t - p.z);
}

// A part the weapons see (as a colossus's: UFO-like, its extDamage takes the hit).
function makePart(w, kind, idx, radius) {
  const spec = WORM_WEAK[kind];
  const hp = spec?.hp ?? Infinity;
  const p = {
    worm: w, kind, idx, radius, hitHalfHeight: radius, pos: V(), vel: V(), state: "alive", falling: false,
    hp, maxHp: hp, boss: true, bossName: `WORM ${spec?.label || "HIDE"}`, hostile: true, size: "giant", flash: 0, open: false,
    extDamage: (amount, byPlayer, from) => w.mgr._hit(w, p, amount, byPlayer, from),
  };
  return p;
}

class Worm {
  constructor(mgr, o) {
    this.mgr = mgr;
    this.id = o.id ?? nextId++;
    if (this.id >= nextId) nextId = this.id + 1;
    this.seed = o.seed ?? Math.floor(Math.random() * 1e9);
    this.maxHp = Math.round(WORM_SPEC.hp * (o.hpScale ?? 1));
    this.hp = this.maxHp;
    this.phase = "travel";
    this.phaseT = 0;
    this.t = 0;
    this.yaw = o.yaw ?? 0;
    this.head = new THREE.Vector3(o.x, mgr.groundAt(o.x, o.z) - DEPTH, o.z);
    this.vel = V();
    this.goal = o.goal ? new THREE.Vector3(o.goal.x, 0, o.goal.z) : null;
    this.roaming = !!o.roaming;
    this.mouth = 0;
    this.cool = { breach: o.firstBreach ?? 4, spit: 0 };
    this.stunT = 0;
    this.stunNext = false;
    this.throatBurst = 0;
    this.rearNext = false;
    this.bp = V(); // where it will come up
    this.target = null;
    this.above = false; // the head over the ground
    this.jawHit = false;
    this.sink = 0;
    this.puppet = !!mgr.puppets;
    this.net = null;
    // The path the body follows: from the tail's end (first) to the head (last).
    this.pts = [];
    const dx = Math.sin(this.yaw);
    const dz = Math.cos(this.yaw);
    for (let i = CAP - 1; i >= 0; i--) {
      const x = o.x - dx * i * STEP;
      const z = o.z - dz * i * STEP;
      this.pts.push(new THREE.Vector3(x, mgr.groundAt(x, z) - DEPTH, z));
    }
    this.segs = Array.from({ length: N }, (_, i) => ({ p: V(), t: V(0, 0, 1), up: V(0, 1, 0), x: V(1, 0, 0), r: profile(i / (N - 1)), out: false }));
    this.fwd = V(dx, 0, dz);
    // The parts: the throat, the vents, the hide.
    this.throat = makePart(this, "throat", 0, R * 0.55);
    this.vents = VENT_SEGS.map((s, i) => Object.assign(makePart(this, "vent", 1 + i, 3.6), { seg: s, side: i % 2 ? 1 : -1 }));
    this.weak = [this.throat, ...this.vents];
    this.hide = makePart(this, "hide", -1, R);
    this.group = new THREE.Group();
    this.group.name = "worm";
    mgr.scene.add(this.group);
    this.model = buildWorm(this.group, N, R, this.seed);
    this._place(0);
  }

  get alive() {
    return this.phase !== "dying" && this.phase !== "dead" && this.phase !== "leave";
  }

  // 1 (over two thirds), 2 (rears and spits), 3 (enraged).
  get level() {
    const f = this.hp / this.maxHp;
    return f > 2 / 3 ? 1 : f > 1 / 3 ? 2 : 3;
  }

  get enraged() {
    return this.level === 3;
  }

  setPhase(ph) {
    if (this.phase === ph) return;
    this.phase = ph;
    this.phaseT = 0;
  }

  // The mouth's front (where it swallows), from the head along its facing.
  mouthAt(out) {
    return out.copy(this.head).addScaledVector(this.headDir || this.fwd, R * 0.9);
  }

  // ---------- The host's brain ----------

  think(dt) {
    const m = this.mgr;
    const lvl = this.level;
    const C = m.colossi;
    if (this.phase === "travel") {
      const t = C.nearestTarget(this.head, 900);
      this.target = t;
      let want = t ? t.pos : this.goal;
      if (!want) {
        // Wandering: a slow curve.
        want = _a.set(this.head.x + Math.sin(this.yaw + Math.sin(this.t * 0.07)) * 100, 0, this.head.z + Math.cos(this.yaw + Math.sin(this.t * 0.07)) * 100);
      }
      const dx = want.x - this.head.x;
      const dz = want.z - this.head.z;
      const dist = Math.hypot(dx, dz);
      // (A snake's weave on the way.)
      const ty = Math.atan2(dx, dz) + Math.sin(this.t * 0.5) * 0.3 * clamp(dist / 150, 0, 1);
      this.yaw = turnTo(this.yaw, ty, (lvl === 3 ? 0.9 : 0.6) * dt);
      const speed = (lvl === 3 ? 40 : 30) * (m.speedScale ?? 1);
      this._swim(dt, speed, DEPTH);
      if (t && this.cool.breach <= 0 && dist < (t.air ? 170 : 120)) this._startRise(t);
      // A roaming worm leaves when there is nobody about for a while.
      if (this.roaming) {
        this.lonely = t ? 0 : (this.lonely || 0) + dt;
        if (this.lonely > 45 || this.phaseT > 300) this.setPhase("leave");
      }
    } else if (this.phase === "rise") {
      const dur = lvl === 3 ? 1.4 : 2.0;
      const t = this.target;
      // The point it comes up at follows its prey (where it will be).
      if (t?.pos) {
        _a.copy(t.pos).addScaledVector(t.vel || _b.set(0, 0, 0), Math.max(0, dur - this.phaseT) + (t.air ? 1.2 : 0.3));
        _b.set(_a.x - this.bp.x, 0, _a.z - this.bp.z);
        const L = _b.length();
        const max = (t.air ? 70 : 30) * dt;
        if (L > max) _b.multiplyScalar(max / L);
        this.bp.add(_b);
      }
      this.bp.y = m.groundAt(this.bp.x, this.bp.z);
      // Under it, closer to the surface.
      _a.set(this.bp.x - this.head.x, 0, this.bp.z - this.head.z);
      const L = _a.length();
      if (L > 2) this.yaw = turnTo(this.yaw, Math.atan2(_a.x, _a.z), 2.5 * dt);
      this._swim(dt, Math.min(50, L * 2.5), 18);
      if (this.phaseT >= dur) this._launch(lvl);
    } else if (this.phase === "breach") {
      this._fly(dt);
      if (this.vel.y < 0 && this.head.y < m.groundAt(this.head.x, this.head.z) - 2) {
        if (this.stunNext) {
          this.stunNext = false;
          this.setPhase("stunned");
          m.say("THE WORM CRASHES DOWN, STUNNED! Every weak point takes double: hit it now!", 4);
          this.mgr.onEvent?.("stunned", this);
        } else this.setPhase("dive");
      }
    } else if (this.phase === "rear") {
      // Up to its height, then held there swaying, spitting acid; then over and down.
      if (this.vel.y > 0) this._fly(dt);
      else {
        this.vel.set(0, 0, 0);
        this.rearT = (this.rearT || 0) + dt;
        this.cool.spit -= dt;
        const t = C.nearestTarget(this.head, 520);
        if (t) {
          _a.subVectors(t.pos, this.head).setY(0);
          if (_a.lengthSq() > 1) this.yaw = turnTo(this.yaw, Math.atan2(_a.x, _a.z), 1.2 * dt);
        }
        if (t && this.cool.spit <= 0) {
          this.cool.spit = lvl === 3 ? 1.0 : 1.4;
          const at = this.mouthAt(_b);
          if (t.air) C.spitGlobs(this._owner(), at, t, 4, 180, 16);
          else C.rainGlobs(this._owner(), at, _c.set(t.pos.x, m.groundAt(t.pos.x, t.pos.z), t.pos.z), lvl === 3 ? 7 : 5, 14, 1.2);
          m.audioFx?.burst(m.dist(at), false);
        }
        if (this.rearT > (lvl === 3 ? 5 : 6.5)) {
          this.rearT = 0;
          this.vel.set(Math.sin(this.yaw) * 24, 6, Math.cos(this.yaw) * 24);
          this.setPhase("breach");
          this.phaseT = 2; // (its mouth closes, it falls over and dives)
        }
      }
    } else if (this.phase === "dive") {
      const speed = lvl === 3 ? 38 : 30;
      this._swim(dt, speed, DEPTH, 0.8);
      // The whole body under again: hunting.
      const tail = this.segs[N - 1].p;
      if ((tail.y < m.groundAt(tail.x, tail.z) - 4 && this.phaseT > 3) || this.phaseT > 16) {
        this.setPhase("travel");
        this.cool.breach = lvl === 3 ? 3.5 : lvl === 2 ? 5 : 7;
      }
    } else if (this.phase === "stunned") {
      // Along the surface, slowing, then lying there; then down again.
      const k = Math.max(0, 1 - this.phaseT / 1.6);
      this.vel.set(Math.sin(this.yaw) * 30 * k, 0, Math.cos(this.yaw) * 30 * k);
      this.head.addScaledVector(this.vel, dt);
      this.head.y = lerp(this.head.y, m.groundAt(this.head.x, this.head.z) + R * 0.75, Math.min(1, dt * 4));
      if (this.phaseT > 6.5) {
        this.setPhase("dive");
      }
    } else if (this.phase === "leave") {
      this._swim(dt, 30, 90, 0.5);
      if (this.phaseT > 14) m.remove(this);
    } else if (this.phase === "dying") {
      this._fall(dt);
      if (this.phaseT > 8) this.setPhase("dead");
    } else if (this.phase === "dead") {
      this._fall(dt);
      if (this.phaseT > 25) this.sink += dt * 2.5;
      if (this.phaseT > 50) m.remove(this);
    }
  }

  _owner() {
    return (this._own ||= { id: 900000 + this.id, enraged: false });
  }

  // Through the ground at `speed`, `depth` under it (smoothly), along the yaw.
  _swim(dt, speed, depth, rate = 1.5) {
    const m = this.mgr;
    const ox = this.head.x;
    const oy = this.head.y;
    const oz = this.head.z;
    this.head.x += Math.sin(this.yaw) * speed * dt;
    this.head.z += Math.cos(this.yaw) * speed * dt;
    const ty = m.groundAt(this.head.x, this.head.z) - depth;
    // (Climbing down or up at most 22 blocks a second: a slope, not a jump.)
    this.head.y += clamp((ty - this.head.y) * Math.min(1, dt * rate), -22 * dt, 22 * dt);
    this.vel.set((this.head.x - ox) / Math.max(1e-3, dt), (this.head.y - oy) / Math.max(1e-3, dt), (this.head.z - oz) / Math.max(1e-3, dt));
  }

  _fly(dt) {
    this.vel.y -= G * dt;
    this.head.addScaledVector(this.vel, dt);
  }

  _fall(dt) {
    const gy = this.mgr.groundAt(this.head.x, this.head.z) + R * 0.6;
    if (this.head.y > gy) {
      this.vel.y -= G * dt;
      this.vel.x *= 1 - dt;
      this.vel.z *= 1 - dt;
      this.head.addScaledVector(this.vel, dt);
      if (this.head.y < gy) {
        this.head.y = gy;
        this.vel.set(0, 0, 0);
        this.mgr.colossi.impact(this._owner(), _a.copy(this.head).setY(gy - R * 0.6), 14, 10, 90, 5, 50);
      }
    } else this.vel.multiplyScalar(Math.max(0, 1 - dt * 3));
  }

  _startRise(t) {
    this.target = t;
    this.bp.set(t.pos.x, this.mgr.groundAt(t.pos.x, t.pos.z), t.pos.z);
    this.setPhase("rise");
    this.mgr.onEvent?.("rise", this);
    if (!this._warned) {
      this._warned = true;
      this.mgr.say("THE GROUND IS SPLITTING: something huge is coming up! Get clear of the red ring!", 4);
    }
  }

  _launch(lvl) {
    const t = this.target;
    const gy = this.mgr.groundAt(this.head.x, this.head.z);
    this.rearT = 0;
    let rear = lvl >= 2 && this.rearNext;
    this.rearNext = lvl >= 2 && !this.rearNext;
    let vy = 84;
    let hs = 30;
    _a.set(this.bp.x - this.head.x, 0, this.bp.z - this.head.z);
    if (_a.lengthSq() > 4) this.yaw = Math.atan2(_a.x, _a.z);
    if (t?.air && lvl === 3) {
      // At the aircraft: high enough to reach it.
      const alt = t.pos.y - this.head.y;
      vy = clamp(Math.sqrt(2 * G * Math.max(40, alt + 12)), 70, 150);
      _b.copy(t.pos).addScaledVector(t.vel || _c.set(0, 0, 0), vy / G);
      _a.set(_b.x - this.head.x, 0, _b.z - this.head.z);
      hs = clamp(_a.length() / (vy / G), 10, 70);
      this.yaw = Math.atan2(_a.x, _a.z);
      rear = false;
    } else if (rear) {
      vy = Math.sqrt(2 * G * (gy + 64 - this.head.y));
      hs = 6;
    }
    this.vel.set(Math.sin(this.yaw) * hs, vy, Math.cos(this.yaw) * hs);
    this.jawHit = false;
    this.throatBurst = 0;
    this.setPhase(rear ? "rear" : "breach");
    this.mgr.onEvent?.("breach", this);
  }

  // ---------- Every frame (both sides) ----------

  update(dt, host) {
    this.t += dt;
    this.phaseT += dt;
    for (const k in this.cool) this.cool[k] -= dt;
    for (const p of this.weak) p.flash = Math.max(0, p.flash - dt);
    const m = this.mgr;
    const was = this.above;
    if (host) this.think(dt);
    else this._puppetMove(dt);
    const gy = m.groundAt(this.head.x, this.head.z);
    this.above = this.head.y > gy;
    // The mouth: open as it comes up and while reared; closing as it falls.
    let mouth = 0;
    if (this.phase === "breach") mouth = this.vel.y > -22 ? Math.min(1, this.phaseT / 0.45) : Math.max(0, 1 + (this.vel.y + 22) / 25);
    else if (this.phase === "rear") mouth = 0.75 + 0.25 * Math.sin(this.t * 3);
    else if (this.phase === "stunned") mouth = 0.45;
    else if (this.phase === "rise") mouth = 0;
    else if (this.phase === "dying" || this.phase === "dead") mouth = 0.6;
    if (this.puppet && this.net) mouth = this.net.mouth;
    this.mouth = lerp(this.mouth, mouth, Math.min(1, dt * 8));
    // Coming out of the ground, going back in.
    if (this.above !== was && this.alive && this.t > 0.2) {
      if (this.above) m.erupt(this, _a.set(this.head.x, gy, this.head.z));
      else if (this.phase !== "stunned") m.plunge(this, _a.set(this.head.x, gy, this.head.z));
    }
    // The path.
    const last = this.pts[this.pts.length - 1];
    if (last.distanceTo(this.head) >= STEP) {
      const p = this.pts.length >= CAP ? this.pts.shift() : V();
      p.copy(this.head);
      this.pts.push(p);
    }
    this._place(dt);
    this._fx(dt, gy);
    this.group.position.y = -this.sink;
  }

  // A guest: the host's head, eased (and carried on by its motion).
  _puppetMove(dt) {
    const n = this.net;
    if (!n) return;
    n.age = (n.age || 0) + dt;
    _a.set(n.x, n.y, n.z).addScaledVector(_b.set(n.vx, n.vy, n.vz), Math.min(0.3, n.age));
    if (this.phase === "breach") _a.y -= 0.5 * G * Math.min(0.3, n.age) ** 2;
    if (_a.distanceTo(this.head) > 80) {
      this.head.copy(_a);
      for (const p of this.pts) p.copy(_a);
    } else this.head.lerp(_a, 1 - Math.exp(-dt * 9));
    this.vel.set(n.vx, n.vy, n.vz);
    if (Math.hypot(n.vx, n.vz) > 1) this.yaw = Math.atan2(n.vx, n.vz);
    this.bp.set(n.bx, this.mgr.groundAt(n.bx, n.bz), n.bz);
  }

  // The body along the path: positions, frames, the instances; the head and
  // the weak points.
  _place(dt) {
    const pts = this.pts;
    let idx = pts.length - 1;
    let a = this.head;
    let b = pts[idx];
    let acc0 = 0;
    let acc1 = a.distanceTo(b);
    for (let i = 0; i < N; i++) {
      const s = R * 0.35 + i * SP;
      while (acc1 < s && idx > 0) {
        a = b;
        idx--;
        b = pts[idx];
        acc0 = acc1;
        acc1 += a.distanceTo(b);
      }
      const seg = this.segs[i];
      const L = acc1 - acc0;
      if (L > 1e-6) seg.p.lerpVectors(a, b, clamp((s - acc0) / L, 0, 2));
      else seg.p.copy(b);
    }
    // Tangents (toward the head) and a rolling frame carried down the body.
    const head = this.head;
    for (let i = 0; i < N; i++) {
      const seg = this.segs[i];
      const front = i === 0 ? head : this.segs[i - 1].p;
      const back = i === N - 1 ? seg.p : this.segs[i + 1].p;
      seg.t.subVectors(front, back);
      if (seg.t.lengthSq() < 1e-8) seg.t.copy(i ? this.segs[i - 1].t : this.fwd);
      seg.t.normalize();
      const upRef = i === 0 ? UP : this.segs[i - 1].up;
      seg.up.copy(upRef).addScaledVector(seg.t, -upRef.dot(seg.t));
      if (seg.up.lengthSq() < 1e-6) seg.up.set(0, 0, 1).addScaledVector(seg.t, -seg.t.z);
      seg.up.normalize();
      seg.x.crossVectors(seg.up, seg.t).normalize();
    }
    // The head's facing: its motion while flying, else along the body.
    const hd = (this.headDir ||= V(0, 0, 1));
    if ((this.phase === "breach" || this.phase === "rear") && this.vel.lengthSq() > 4) hd.lerp(_a.copy(this.vel).normalize(), Math.min(1, dt * 6)).normalize();
    else hd.lerp(this.segs[0].t, Math.min(1, dt * 4)).normalize();
    if (this.phase === "rear" && this.vel.y <= 0.1) {
      // Reared: looking down at its prey, swaying.
      hd.set(Math.sin(this.yaw) * 0.85 + Math.sin(this.t * 1.1) * 0.18, -0.35, Math.cos(this.yaw) * 0.85 + Math.cos(this.t * 0.9) * 0.18).normalize();
    }
    this.fwd.copy(hd);
    // The instances: segments, hoops, spines; a wave of muscle running down it.
    const P = this.model;
    const wave = this.phase === "dead" ? 0 : 1;
    for (let i = 0; i < N; i++) {
      const seg = this.segs[i];
      const ph = this.t * (this.phase === "travel" ? 4 : 2.6) - i * 0.55;
      const pulse = 1 + 0.055 * Math.sin(ph) * wave;
      const r = seg.r * pulse;
      _m.makeBasis(seg.x, seg.up, seg.t);
      _q.setFromRotationMatrix(_m);
      _m.compose(seg.p, _q, _a.set(r, r, SP * 1.12));
      P.seg.setMatrixAt(i, _m);
      // The hoop flexes against the muscle (squeezed as the segment swells).
      const hk = 1.06 + 0.06 * Math.sin(ph + 0.9) * wave;
      _m.compose(_b.copy(seg.p).addScaledVector(seg.t, SP * 0.28), _q, _a.set(r * hk, r * hk, r * hk));
      P.hoops.setMatrixAt(i, _m);
      // Two spines on the back (a big one and a small one), raised with the wave.
      const sh = 0.38 * (1 - i / N) + 0.12;
      for (let k = 0; k < 2; k++) {
        const big = k === 0 ? 1 : 0.55;
        _b.copy(seg.p).addScaledVector(seg.up, r * 0.97).addScaledVector(seg.t, k ? -SP * 0.35 : SP * 0.1);
        _m.compose(_b, _q, _a.set(r * 0.11 * big, r * sh * big * (1 + 0.15 * Math.sin(ph + 1.5)), r * 0.11 * big));
        P.spines.setMatrixAt(i * 2 + k, _m);
      }
      seg.out = seg.p.y + r * 0.6 > this.mgr.groundAt(seg.p.x, seg.p.z);
    }
    P.seg.instanceMatrix.needsUpdate = true;
    P.hoops.instanceMatrix.needsUpdate = true;
    P.spines.instanceMatrix.needsUpdate = true;
    // The head: the collar at the head, the mouth along its facing.
    const s0 = this.segs[0];
    const hx = _c.crossVectors(s0.up, hd);
    if (hx.lengthSq() < 1e-6) hx.copy(s0.x);
    hx.normalize();
    const hy = _d.crossVectors(hd, hx).normalize();
    _m.makeBasis(hx, hy, hd);
    P.head.position.copy(this.head);
    P.head.quaternion.setFromRotationMatrix(_m);
    const open = this.mouth;
    for (const p of P.petals) {
      const chew = open > 0.3 ? Math.sin(this.t * 7 + p.phase) * 0.08 * open : Math.sin(this.t * 1.3 + p.phase) * 0.015;
      p.hinge.rotation.x = -(open * 1.75 + chew);
    }
    P.bristles.forEach((b, i) => (b.rotation.z += dt * (i % 2 ? -0.6 : 0.8) * (0.3 + open)));
    const tp = 1 + 0.12 * Math.sin(this.t * 5) + this.throat.flash * 1.2;
    P.throat.scale.setScalar(R * 0.34 * tp);
    const M = wormMaterials();
    P.throat.material = this.throat.state === "gone" || !this.alive ? M.dead : this.isOpen(this.throat) && this.stunT > 0 ? M.hot : M.throat;
    this.throat.pos.copy(this.head).addScaledVector(hd, -R * 0.9);
    this.throat.vel.copy(this.vel);
    this.throat.open = this.isOpen(this.throat);
    // The vents on the flanks.
    this.vents.forEach((v, i) => {
      const seg = this.segs[v.seg];
      v.pos.copy(seg.p).addScaledVector(seg.x, v.side * seg.r * 0.9).addScaledVector(seg.up, seg.r * 0.25);
      v.vel.copy(this.vel);
      v.open = this.isOpen(v);
      const mesh = P.vents[i];
      mesh.position.copy(v.pos);
      const gone = v.state === "gone";
      mesh.scale.setScalar(gone ? 1.6 : 2.4 * (1 + 0.1 * Math.sin(this.t * 4 + i) + v.flash));
      mesh.material = gone || !this.alive ? M.dead : this.stunT > 0 || this.phase === "stunned" ? M.hot : M.vent;
    });
    // (Far off: fewer things.)
    const cam = this.mgr.camera?.position;
    if (cam) setWormLod(P, this.head.distanceTo(cam) > 700 ? 1 : 0);
  }

  // Can part p be hurt (not armoured) right now?
  isOpen(p) {
    if (p.state === "gone" || !this.alive) return false;
    if (p.kind === "throat") return this.mouth > 0.35;
    if (p.kind === "vent") return !!this.segs[p.seg]?.out;
    return false;
  }

  mult() {
    return this.phase === "stunned" ? 2 : 1;
  }

  // Underground: the bulge running over the ground, dust and clods, the rumble.
  _fx(dt, gy) {
    const m = this.mgr;
    const P = this.model;
    const depth = gy - this.head.y;
    const under = this.alive && depth > 2 && depth < 60 && this.phase !== "leave";
    P.bulge.visible = under;
    if (under) {
      const k = clamp(1 - (depth - 10) / 40, 0.15, 1);
      const sp = Math.hypot(this.vel.x, this.vel.z);
      this._mound(k, dt);
      // Its colour: the ground's (sand, grass).
      if ((this._colT = (this._colT || 0) - dt) <= 0) {
        this._colT = 0.5;
        const c = m.surfaceColor(this.head.x, this.head.z);
        if (c) {
          P.bulge.material.color.copy(c);
          P.bulge.material.emissive.copy(c).multiplyScalar(0.4); // (its sides not black in a low sun)
        }
      }
      const fx = m.effects;
      this._dustT = (this._dustT || 0) - dt;
      if (fx?.smoke && this._dustT <= 0 && sp > 2) {
        this._dustT = 0.06;
        const c = P.bulge.material.color;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = 10 + Math.random() * 8;
          const x = this.head.x + Math.cos(a) * r;
          const z = this.head.z + Math.sin(a) * r;
          fx.smoke.spawn({ x, y: m.groundAt(x, z) + 0.4, z, vx: Math.cos(a) * 3, vy: 1.5 + Math.random() * 2.5, vz: Math.sin(a) * 3, life: 1.6, size0: 2, size1: 6, color0: c, alpha: 0.45 * k, drag: 1.2 });
        }
        if (fx.debris && Math.random() < 0.6 * k) {
          for (let i = 0; i < 2; i++) fx.debris.spawn(this.head.x + (Math.random() - 0.5) * 16, gy + 0.6, this.head.z + (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 6, 4 + Math.random() * 6, (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.5, c, 1.6);
        }
      }
      // The rise: the ground cracks open, clods leap, the ring.
      if (this.phase === "rise") {
        m.colossi.hz.warn(`worm${this.id}`, this.bp, 17, clamp(this.phaseT / (this.level === 3 ? 1.4 : 2), 0, 1));
        if (fx?.debris && Math.random() < dt * 30) {
          const c = P.bulge.material.color;
          fx.debris.spawn(this.bp.x + (Math.random() - 0.5) * 20, this.bp.y + 0.6, this.bp.z + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 5, 6 + Math.random() * 9, (Math.random() - 0.5) * 5, 0.4 + Math.random() * 0.6, c, 2);
        }
      }
      // The ground shakes under you as it passes.
      const d = m.dist(this.head);
      m.colossi.shake(dt * (this.phase === "rise" ? 3.5 : 1.2) * Math.max(0, 1 - d / 220));
    }
  }

  // The mound over its head: blocks (2 by 2) heaped in an oval along its
  // heading, higher the nearer the surface it swims, jostling as it goes.
  _mound(k, dt) {
    const B = this.model.bulge;
    const m = this.mgr;
    const H = 1.5 + 5.5 * k + (this.phase === "rise" ? 2.5 * Math.min(1, this.phaseT) : 0);
    const rad = 12 + 7 * k;
    const cx = Math.floor(this.head.x / 2) * 2;
    const cz = Math.floor(this.head.z / 2) * 2;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const tick = Math.floor(this.t * 10);
    let n = 0;
    const span = Math.ceil(rad / 2) + 1;
    for (let i = -span; i <= span && n < BULGE_MAX; i++) {
      for (let j = -span; j <= span && n < BULGE_MAX; j++) {
        const x = cx + i * 2 + 1;
        const z = cz + j * 2 + 1;
        const dx = x - this.head.x;
        const dz = z - this.head.z;
        // (An oval: longer along its heading, a wake behind.)
        const along = dx * fx + dz * fz;
        const side = -dx * fz + dz * fx;
        const d = Math.hypot(along / (along < 0 ? 1.5 : 1.1), side) / rad;
        if (d >= 1) continue;
        const hash = Math.sin(x * 12.9898 + z * 78.233 + tick * 0.37) * 43758.5453;
        const jit = hash - Math.floor(hash);
        const h = Math.max(0, Math.round(H * (1 - d * d) + (jit - 0.5) * 1.2 * k));
        if (h < 1) continue;
        const gy = m.groundAt(x, z);
        _m.makeScale(2, h, 2).setPosition(x, gy - 1 + h / 2, z);
        B.setMatrixAt(n++, _m);
      }
    }
    B.count = n;
    B.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mgr.scene.remove(this.group);
    for (const p of [...this.weak, this.hide]) p.state = "gone";
  }

  // ---------- Damage (the host) ----------

  hit(p, amount, heavy, from) {
    if (!this.alive) return false;
    const m = this.mgr;
    const C = m.colossi;
    if (p.kind === "hide" || !this.isOpen(p)) {
      if (heavy) {
        this.damageCore(amount * 0.25, true);
        C.spark(from || p.pos, "hit", 3);
      } else if (amount >= 100) {
        this.damageCore(amount * 0.08, true);
        C.spark(from || p.pos, "armor", 2);
      } else {
        C.spark(from || p.pos, "armor", 0.6);
        m.armorNote();
      }
      return true;
    }
    const dmg = Math.min(p.hp, amount * this.mult());
    p.hp -= dmg;
    p.flash = 0.25;
    C.spark(from || p.pos, "hit", 1.2);
    this.damageCore(dmg * WORM_WEAK[p.kind].transfer);
    if (p.kind === "throat") {
      this.throatBurst += dmg;
      if (this.throatBurst >= 700 && this.phase !== "stunned" && this.alive) {
        this.throatBurst = -99999;
        this.stunNext = true;
        m.say("A HARD HIT IN THE THROAT: it convulses!", 3);
      }
    }
    if (p.hp <= 0 && this.alive) {
      p.state = "gone";
      p.hp = 0;
      this.damageCore(WORM_WEAK[p.kind].bonus);
      m.onPart(this, p);
      if (p.kind === "vent") {
        const left = this.vents.filter((v) => v.state !== "gone").length;
        m.say(`VENT DESTROYED (${left} left): it is stunned when it comes down!`, 3.5);
        this.stunNext = true;
      }
    }
    return true;
  }

  damageCore(n, hide = false) {
    if (!this.alive || n <= 0) return;
    if (this.mgr._inBlast) {
      if (this.blastBudget <= 0) return;
      n = Math.min(n, this.blastBudget);
      this.blastBudget -= n;
    }
    const before = this.level;
    // (The hide alone can't kill it: the weak points must go.)
    const floor = hide ? this.maxHp * 0.08 : 0;
    this.hp = Math.max(floor, this.hp - n);
    const now = this.level;
    if (now !== before) {
      if (now === 2) this.mgr.say("THE WORM IS HURT: now it rears up and spits acid!", 4);
      if (now === 3) this.mgr.say("THE WORM IS ENRAGED: faster, and it breaches at low aircraft!", 4);
      this.mgr.onEvent?.("level", this);
    }
    if (this.hp <= 0) this.die();
  }

  die() {
    if (!this.alive) return;
    this.hp = 0;
    this.setPhase("dying");
    this.mgr.onDown(this);
  }
}

// ---------- The manager ----------

export class WormManager {
  constructor({ scene, world, camera, effects, audio, ufos, vehicles, player, mobs, colossi }) {
    this.scene = scene;
    this.world = world;
    this.camera = camera;
    this.effects = effects;
    this.audio = audio;
    this.ufos = ufos;
    this.vehicles = vehicles;
    this.player = player;
    this.mobs = mobs;
    this.colossi = colossi; // (the shared parts: targets, warnings, globs, sounds)
    this.list = [];
    this.puppets = false;
    this.time = 0;
    this.speedScale = 1;
    this.onStat = null;
    this.onEvent = null;
    this.onGuestHit = null; // (worm id, part idx, amount, heavy, at) a guest's hit to the host
    this.onSend = null;
    this.roamOn = true; // (main.js: Survival or a Missions world, the Overworld, not Creative)
    this.roamT = 30;
    this.roamChance = 0.08; // a check every 20 s (with UFO activity at its default)
    this.swallow = null; // this machine's player in a worm's throat
    this.stats = { swallowed: 0, eaten: 0, erupts: 0, spat: 0 };
    this._noteT = -99;
    this.rumble = null;
    if (ufos) {
      ufos.extras = ufos.extras || [];
      ufos.extras.push(this);
    }
  }

  get audioFx() {
    return this.colossi?.audioFx;
  }

  groundAt(x, z) {
    return this.colossi.groundAt(x, z);
  }

  dist(p) {
    return this.colossi.dist(p);
  }

  say(text, s = 3, local = false) {
    this.colossi.say(text, s, local);
  }

  armorNote() {
    if (this.time - this._noteT < 6) return;
    this._noteT = this.time;
    this.say("ITS HIDE IS ARMOUR: hit the throat while its mouth is open, or the glowing vents on its flanks.", 3.5, true);
  }

  // The ground's top colour at (x, z).
  surfaceColor(x, z) {
    const w = this.world;
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (w.getChunk && !w.getChunk(ix >> 4, iz >> 4)) return null; // (not loaded: the colour it had)
    const h = w.heightAt ? w.heightAt(ix, iz) : 64;
    const id = w.getBlock?.(ix, h, iz);
    if (!id) return null;
    // (Grass: its top's green, not the average with its earthen sides.)
    const rgb = id === BLOCK.GRASS ? GRASS_TOP : w.blockColors?.[id];
    if (!rgb) return null;
    return (this._sc ||= new THREE.Color()).setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  }

  // ---------- Spawning ----------

  spawn(o = {}) {
    const w = new Worm(this, o);
    this.list.push(w);
    const reg = this.vehicles?.aimTargets;
    if (Array.isArray(reg)) {
      w.aimProvider = () => wormAimEntries(w);
      reg.push(w.aimProvider);
    }
    return w;
  }

  byId(id) {
    return this.list.find((w) => w.id === id) || null;
  }

  remove(w) {
    const i = this.list.indexOf(w);
    if (i >= 0) this.list.splice(i, 1);
    w.dispose();
    const reg = this.vehicles?.aimTargets;
    const k = Array.isArray(reg) ? reg.indexOf(w.aimProvider) : -1;
    if (k >= 0) reg.splice(k, 1);
    if (this.swallow?.w === w) this._spit(true);
  }

  // A mission over: a living worm goes deep and away.
  dismiss(w) {
    if (w.alive) w.setPhase("leave");
  }

  clear() {
    for (const w of [...this.list]) this.remove(w);
    if (this.swallow) this._spit(true);
    this._rumble(Infinity);
  }

  // ---------- The ground opening and closing ----------

  erupt(w, p) {
    this.stats.erupts++;
    const C = this.colossi;
    const d = this.dist(p);
    C.dust(p, 3.2, 30);
    for (let i = 0; i < 5; i++) C.dust(_b.set(p.x + (Math.random() - 0.5) * 40, p.y, p.z + (Math.random() - 0.5) * 40), 1.6, 8);
    this._clods(p, 60, 26);
    this.audioFx?.thud(d, true);
    this.audioFx?.screech(d, 0.45);
    C.shake(1.2 * Math.max(0, 1 - d / 450));
    if (!this.puppets) this._crater(p, 9);
    // The shockwave round the hole (jump it).
    C.hz.wave(p, 70, 45, WORM_DAMAGE.eruptWave, { r0: 12, cause: "worm" });
    this.onEvent?.("erupt", w);
  }

  plunge(w, p) {
    const C = this.colossi;
    const d = this.dist(p);
    C.dust(p, 2.6, 22);
    this._clods(p, 30, 18);
    this.audioFx?.thud(d, false);
    C.shake(0.7 * Math.max(0, 1 - d / 400));
    if (!this.puppets) this._crater(p, 7);
  }

  _clods(p, n, speed) {
    const fx = this.effects;
    if (!fx?.debris) return;
    const c = this.surfaceColor(p.x, p.z) || (this._cc ||= new THREE.Color(0.5, 0.4, 0.3));
    const q = Math.max(0.35, fx.quality?.scale ?? 1);
    for (let i = 0; i < Math.round(n * q); i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      fx.debris.spawn(p.x + Math.cos(a) * 6, p.y + 1, p.z + Math.sin(a) * 6, Math.cos(a) * s * 0.5, s, Math.sin(a) * s * 0.5, 0.5 + Math.random() * 0.9, c, 2.5 + Math.random() * 1.5);
    }
  }

  _crater(p, r) {
    const w = this.world;
    if (!this.effects?._carve || !w.getChunk?.(Math.floor(p.x) >> 4, Math.floor(p.z) >> 4)) return;
    try {
      this.effects._carve(_c.set(p.x, p.y + 1, p.z), r, { vScale: 0.6, maxRadius: 10 });
    } catch {}
  }

  // ---------- Swallowing ----------

  // During an eruption: what is over the hole as the mouth comes through.
  _swallowCheck(w) {
    if (w.phase !== "breach" || w.phaseT > 3.2 || w.mouth < 0.3) return;
    const gy = this.groundAt(w.head.x, w.head.z);
    const mouth = w.mouthAt(_a);
    const C = this.colossi;
    const lt = C.localTarget();
    // (The jaws at an aircraft: up to its leap's top, ~2-3 s; the ground's swallow: as it comes through.)
    const early = w.phaseT <= 1.6;
    // What is over the hole: within reach of the mouth across, and the rising
    // mouth passing its height (a cylinder, not a ball: one in a hollow or a
    // crater is taken as surely as one on flat ground).
    const over = (q, reach) => Math.hypot(q.x - mouth.x, q.z - mouth.z) < reach && q.y > mouth.y - R * 1.5 && q.y < mouth.y + R;
    // This machine's player (on foot, or its ground vehicle).
    if (early && lt && !lt.air && !this.swallow && w.head.y < gy + 40 && over(lt.pos, R * 1.25)) this._swallowLocal(w, lt);
    // Its aircraft, by an enraged worm's jaws (once a breach).
    if (lt?.air && w.level === 3 && !w.jawHit && lt.pos.distanceTo(mouth) < 18) {
      w.jawHit = true;
      C.hurtLocal(lt, WORM_DAMAGE.jaws, "worm", _b.subVectors(lt.pos, w.head).normalize().multiplyScalar(40));
      this.say("THE WORM'S JAWS!", 2, true);
      C.shake(1);
    }
    if (!early || this.puppets || w.head.y > gy + 40) return;
    // The host: creatures and empty vehicles over the hole.
    const mobs = this.mobs;
    if (mobs?.mobs) {
      for (let i = mobs.mobs.length - 1; i >= 0; i--) {
        const m = mobs.mobs[i];
        if (m.dead || m.net) continue;
        if (over(m.pos, R * 1.4)) {
          mobs._remove(i);
          this.stats.eaten++;
          this.colossi.burst(m.pos, false);
        }
      }
    }
    for (const v of [...(this.vehicles?.vehicles || [])]) {
      if (!v.isGround || v.occupied || v.puppet || v.alive === false) continue;
      if (over(v.pos, R * 1.5)) {
        this.stats.eaten++;
        this.vehicles.destroy?.(v, "worm");
      }
    }
  }

  _swallowLocal(w, lt) {
    const v = lt.ref !== this.player ? lt.ref : null;
    this.swallow = { w, t: 0, tick: 0.5, v, throat0: w.throat.hp, own: 0 };
    this.stats.swallowed++;
    this.colossi.hurtLocal(lt, v ? Math.round((v.maxHealth || 100) * WORM_DAMAGE.vehicleSwallow) : WORM_DAMAGE.swallow, "worm");
    this.say(v ? "SWALLOWED, TANK AND ALL!" : "SWALLOWED! Shoot its throat to be spat out!", 3, true);
    this.colossi.shake(1);
    this._gullet(true);
    this.onEvent?.("swallow", w);
  }

  _updateSwallow(dt) {
    const s = this.swallow;
    if (!s) return;
    const w = s.w;
    s.t += dt;
    const p = this.player;
    const hold = _a.copy(w.head).addScaledVector(w.headDir || w.fwd, -R * 0.35);
    if (s.v) {
      if (s.v.alive === false || this.vehicles?.active !== s.v) return this._spit(true);
      s.v.pos.copy(hold);
      s.v.vel?.set(0, 0, 0);
    } else {
      if (p.dead) return this._spit(true);
      p.position.copy(hold).y -= 0.9;
      p.velocity.set(0, 0, 0);
      p.resetFall?.();
      s.tick -= dt;
      if (s.tick <= 0) {
        s.tick = 0.5;
        this.colossi.hurtLocal(this.colossi.localTarget(), WORM_DAMAGE.swallowDps * 0.5, "worm");
      }
    }
    // Out: its time is up, its throat was hit hard, or it is going back under.
    const gy = this.groundAt(w.head.x, w.head.z);
    const hurt = Math.max(s.throat0 - w.throat.hp, s.own);
    const time = s.v ? 1.6 : WORM_DAMAGE.swallowT;
    if (s.t >= time || hurt >= 120 || !w.alive || (w.vel.y < 0 && w.head.y < gy + 14) || w.throat.state === "gone") this._spit(false, hurt >= 120);
  }

  // Spat out (thrown clear of its mouth), or let go (gone).
  _spit(gone = false, hurt = false) {
    const s = this.swallow;
    if (!s) return;
    this.swallow = null;
    this._gullet(false);
    if (gone) return;
    this.stats.spat++;
    const w = s.w;
    const dir = (w.headDir || w.fwd).clone();
    dir.y = Math.max(0.35, dir.y);
    dir.normalize();
    const out = _a.copy(w.head).addScaledVector(dir, R * 2.2);
    const gy = this.groundAt(out.x, out.z);
    out.y = Math.max(out.y, gy + 1);
    if (s.v) {
      s.v.pos.copy(out).y = Math.max(out.y, gy + 3);
      s.v.vel?.copy(dir).multiplyScalar(14);
    } else {
      const p = this.player;
      p.position.copy(out);
      p.velocity.set(0, 0, 0);
      p.resetFall?.();
      p.applyImpulse?.(_b.copy(dir).multiplyScalar(9).setY(7));
    }
    this.say(hurt ? "IT CHOKES AND SPITS YOU OUT!" : "SPAT OUT!", 2, true);
  }

  // The red of its gullet over the screen while swallowed.
  _gullet(on) {
    if (typeof document === "undefined") return;
    let el = this._gulletEl;
    if (!el && on) {
      el = this._gulletEl = document.createElement("div");
      el.id = "worm-gullet";
      el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:40;background:radial-gradient(ellipse at center, rgba(90,0,10,0.25) 0%, rgba(120,8,16,0.75) 55%, rgba(30,0,4,0.95) 100%);transition:opacity 0.25s;opacity:0";
      document.body.appendChild(el);
    }
    if (el) el.style.opacity = on ? "1" : "0";
  }

  // ---------- Every frame ----------

  update(dt) {
    this._roam(dt);
    if (!this.list.length) {
      if (this._had) {
        this._had = false;
        this._rumble(Infinity);
      }
      return;
    }
    this._had = true;
    this.time += dt;
    const host = !this.puppets;
    const C = this.colossi;
    C._targets = C.targetList();
    let near = Infinity;
    let speed = 0;
    for (const w of [...this.list]) {
      w.update(dt, host);
      if (!this.list.includes(w)) continue;
      if (w.alive) this._swallowCheck(w);
      if (w.alive && w.head.y < this.groundAt(w.head.x, w.head.z)) {
        const d = this.dist(w.head);
        if (d < near) {
          near = d;
          speed = Math.hypot(w.vel.x, w.vel.z);
        }
      }
    }
    C._targets = null;
    this._updateSwallow(dt);
    this._bump(dt);
    this._rumble(near, speed);
  }

  // An aircraft flown into it (as into a colossus): hurt and thrown off.
  _bump(dt) {
    this._bumpT = (this._bumpT ?? 0) - dt;
    const C = this.colossi;
    const lt = C.localTarget();
    if (!lt || !lt.air || this._bumpT > 0 || this.swallow) return;
    const r = lt.ref.hitRadius ?? 4;
    for (const w of this.list) {
      if (!w.alive) continue;
      for (let i = 0; i < N; i += 2) {
        const s = w.segs[i];
        if (!s.out || s.p.distanceTo(lt.pos) > s.r + r) continue;
        this._bumpT = 1.2;
        C.hurtLocal(lt, WORM_DAMAGE.bump, "worm", _a.subVectors(lt.pos, s.p).normalize().multiplyScalar(45));
        this.say("You hit the worm!", 2, true);
        C.shake(0.8);
        return;
      }
    }
  }

  // The rumble under the ground: low noise, louder near and fast.
  _rumble(dist, speed = 0) {
    const a = this.audio;
    const ctx = a?.ctx;
    if (!ctx) return;
    const on = Number.isFinite(dist) && dist < 600;
    if (!this.rumble && !on) return;
    if (!this.rumble) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = a._noiseBuffer || a._makeNoiseBuffer?.();
        if (!src.buffer) return;
        src.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 70;
        lp.Q.value = 2;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(lp).connect(g).connect(a.buses?.creatures || a.master);
        src.start();
        this.rumble = { src, g, lp };
      } catch {
        return;
      }
    }
    const k = on ? (1 / (1 + dist / 90)) * clamp(0.3 + speed / 40, 0, 1.2) : 0;
    this.rumble.g.gain.setTargetAtTime(1.6 * k, ctx.currentTime, 0.2);
    this.rumble.lp.frequency.setTargetAtTime(50 + 60 * k, ctx.currentTime, 0.3);
  }

  // ---------- A rare roaming worm (deserts and plains) ----------

  _roam(dt) {
    if ((this.roamT -= dt) > 0) return;
    this.roamT = 20;
    if (!this.roamOn || this.puppets || this.list.length || this.testFlags?.noWorm) return;
    if ((this.world?.dim ?? "overworld") !== "overworld") return;
    const p = this.player;
    if (!p || p.creative || p.dead) return;
    const act = this.activity?.() ?? 1;
    if (!(act > 0)) return;
    if (this.busy?.()) return; // (a mission of another kind running)
    const biome = this.world?.terrain?.biomeAt?.(Math.floor(p.position.x), Math.floor(p.position.z));
    if (!WORM_BIOMES.has(biome)) return;
    if (Math.random() > this.roamChance * act) return;
    const a = Math.random() * Math.PI * 2;
    const x = p.position.x + Math.cos(a) * 320;
    const z = p.position.z + Math.sin(a) * 320;
    this.spawn({ x, z, yaw: Math.atan2(p.position.x - x, p.position.z - z), roaming: true, firstBreach: 8 });
    this.say("The ground trembles... something enormous moves beneath the sand.", 5);
    this.onEvent?.("roam", this.list[this.list.length - 1]);
  }

  // ---------- The weapons' side (js/ufos.js extras) ----------

  raycast(origin, dir, maxDist, filter = null) {
    let best = null;
    let bd = maxDist;
    for (const w of this.list) {
      if (!w.alive || w.sink > 10) continue;
      for (const p of w.weak) {
        if (p.state === "gone" || (filter && !filter(p))) continue;
        // (Underground or shut, a weak point is behind the hide: the hide is hit instead.)
        if (!p.open) continue;
        const t = raySphere(origin, dir, p.pos, p.radius, bd);
        if (t >= 0) {
          bd = t;
          best = p;
        }
      }
      if (filter && !filter(w.hide)) continue;
      // The hide: the segments out of the ground, and the head when it is.
      for (let i = 0; i < N; i++) {
        const s = w.segs[i];
        if (!s.out) continue;
        const t = raySphere(origin, dir, s.p, s.r, bd);
        if (t >= 0) {
          bd = t;
          best = w.hide;
        }
      }
      if (w.above) {
        const t = raySphere(origin, dir, w.head, R * 1.05, bd);
        if (t >= 0) {
          bd = t;
          best = w.hide;
        }
      }
    }
    if (best && best.kind === "hide") best.pos.copy(origin).addScaledVector(dir, bd);
    return best ? { ufo: best, distance: bd } : null;
  }

  sphereHit(pos, r) {
    for (const w of this.list) {
      if (!w.alive) continue;
      for (const p of w.weak) if (p.open && p.pos.distanceTo(pos) < p.radius + r) return p;
      for (let i = 0; i < N; i++) {
        const s = w.segs[i];
        if (s.out && s.p.distanceTo(pos) < s.r + r) {
          w.hide.pos.copy(pos);
          return w.hide;
        }
      }
    }
    return null;
  }

  explosion(center, radius, byPlayer = true) {
    if (!byPlayer) return;
    const heavy = radius >= HEAVY_BLAST;
    for (const w of this.list) {
      if (!w.alive) continue;
      let near = false;
      for (let i = 0; i < N && !near; i += 3) if (w.segs[i].out && w.segs[i].p.distanceTo(center) < w.segs[i].r + radius * 2) near = true;
      if (!near && !(w.above && w.head.distanceTo(center) < R + radius * 2)) continue;
      if (this.puppets) {
        this.onGuestHit?.(w.id, -2, radius, heavy, [r1(center.x), r1(center.y), r1(center.z)]);
        continue;
      }
      this.blastOn(w, center, radius, heavy);
    }
  }

  blastOn(w, center, radius, heavy) {
    w.blastBudget = w.maxHp * Math.min(0.3, (heavy ? 0.04 : 0.01) + radius * 0.0017);
    this._inBlast = true;
    try {
      const reach = radius * 1.6 + 4;
      for (const p of w.weak) {
        if (p.state === "gone") continue;
        const d = Math.max(0, p.pos.distanceTo(center) - p.radius);
        if (d >= reach) continue;
        const dmg = (heavy ? 22 : 14) * radius * (1 - d / reach);
        if (p.open) w.hit(p, dmg, false, p.pos);
        else if (heavy) w.damageCore(dmg * 0.1, true);
      }
      if (heavy) w.damageCore(w.maxHp * 0.03, true);
    } finally {
      this._inBlast = false;
    }
  }

  // Every hit on a part (only the players' weapons count).
  _hit(w, p, amount, byPlayer, from) {
    if (!byPlayer || !w.alive || amount <= 0) return false;
    const heavy = amount >= HEAVY_HIT;
    if (this.swallow?.w === w && p.kind === "throat") this.swallow.own += amount; // (a swallowed player's own shots count at once, online too)
    if (this.puppets) {
      this.colossi.spark(from || p.pos, p.open ? "hit" : "armor", 1);
      this.onGuestHit?.(w.id, p.idx, amount, heavy);
      return true;
    }
    return w.hit(p, amount, heavy, from);
  }

  applyGuestHit(id, idx, amount, heavy, at) {
    if (this.puppets) return;
    const w = this.byId(id);
    if (!w || !w.alive || !Number.isFinite(amount) || amount <= 0) return;
    amount = Math.min(amount, 2000);
    if (idx === -2) {
      if (Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)) this.blastOn(w, _d.set(at[0], at[1], at[2]), Math.min(amount, 120), !!heavy);
      return;
    }
    const p = idx === -1 ? w.hide : w.weak.find((x) => x.idx === idx);
    if (p) w.hit(p, amount, !!heavy, p.pos);
  }

  onPart(w, p) {
    this.colossi.burst(p.pos, p.kind === "throat");
    this.onStat?.("weakPointsDown", 1);
    this.onEvent?.("destroy", w, p);
  }

  onDown(w) {
    w.downed = true;
    this.say("THE WORM IS DEAD!", 5);
    this.onStat?.("wormDown", 1);
    this.onStat?.("colossiDown", 1);
    this.onEvent?.("down", w);
    this.colossi.burst(w.head, true);
    for (const v of w.vents) this.colossi.burst(v.pos, false);
  }

  // The jets' lock-on: the open weak points.
  aimTargets() {
    const out = [];
    for (const w of this.list) {
      if (!w.alive) continue;
      for (const p of w.weak) if (p.open) out.push(p);
    }
    return out;
  }

  // The status for a boss bar: the nearest living worm.
  focus(from) {
    let best = null;
    let bd = Infinity;
    for (const w of this.list) {
      if (!w.alive) continue;
      const d = w.head.distanceTo(from);
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    return best;
  }

  // ---------- Online (js/net/worm.js) ----------

  netState() {
    return this.list.map((w) => [w.id, w.seed, r1(w.head.x), r1(w.head.y), r1(w.head.z), r1(w.vel.x), r1(w.vel.y), r1(w.vel.z), PHASES.indexOf(w.phase), r1(w.phaseT), Math.round((w.hp / w.maxHp) * 1000), w.maxHp, Math.round(w.mouth * 100), w.weak.map((p) => (p.state === "gone" ? -1 : Math.round((p.hp / p.maxHp) * 1000))), r1(w.bp.x), r1(w.bp.z), Math.round(w.sink)]);
  }

  applyNet(list) {
    if (!Array.isArray(list)) return;
    const seen = new Set();
    for (const e of list) {
      if (!Array.isArray(e) || e.length < 17 || !e.slice(2, 8).every(Number.isFinite)) continue;
      const [id, seed, x, y, z, vx, vy, vz, ph, phT, hp, maxHp, mouth, parts, bx, bz, sink] = e;
      seen.add(id);
      let w = this.byId(id);
      if (!w) {
        w = this.spawn({ id, seed, x, z, yaw: Math.atan2(vx, vz) });
        w.head.set(x, y, z);
        for (const p of w.pts) p.y = Math.min(p.y, y);
      }
      w.puppet = true;
      w.net = { x, y, z, vx, vy, vz, mouth: clamp((Number(mouth) || 0) / 100, 0, 1), bx: Number(bx) || x, bz: Number(bz) || z, age: 0 };
      const phase = PHASES[ph] || "travel";
      if (w.phase !== phase) w.setPhase(phase);
      if (Number.isFinite(phT)) w.phaseT = phT;
      if (Number.isFinite(maxHp) && maxHp > 0) w.maxHp = maxHp;
      w.hp = (clamp(Number(hp) || 0, 0, 1000) / 1000) * w.maxHp;
      w.sink = Number(sink) || 0;
      if (Array.isArray(parts)) w.weak.forEach((p, i) => {
        const v = parts[i];
        if (!Number.isFinite(v)) return;
        if (v < 0) {
          if (p.state !== "gone") this.colossi.burst(p.pos, false);
          p.state = "gone";
          p.hp = 0;
        } else {
          const hpNew = (v / 1000) * p.maxHp;
          if (hpNew < p.hp - 1) p.flash = 0.2;
          p.hp = hpNew;
          p.state = "alive";
        }
      });
    }
    for (const w of [...this.list]) if (!seen.has(w.id)) this.remove(w);
  }
}

// (Round 23) The jets' lock-on, as the colossi's (vehicles.extraLockables):
// the worm's open weak points, UFO-like.
export function wormAimTargets(mgr) {
  if (!mgr) return [];
  return mgr.aimTargets().map((p) => ({ kind: "ufo", ref: p, weight: 1.3, attacking: true }));
}

export function wormAimEntries(w) {
  if (!w.alive) return [];
  const out = [];
  for (const p of w.weak) if (p.open) out.push({ pos: p.pos, vel: p.vel, radius: p.radius, ref: p, name: p.bossName });
  return out;
}

export const WORM_PHASES = PHASES;
