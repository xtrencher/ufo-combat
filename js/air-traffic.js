// (Round 23) Friendly air traffic. The player: "make it so that other planes
// also spawn": the sky and the airports come alive with every type of ours
// (Round 22's A-10, F-35B, F-14, P-51, AC-130 and the F-22, F-16, B-2):
//   cruise   aircraft crossing the country high up, from far out to far out;
//   pattern  aircraft flying into an airport near a player: a long final
//            approach down a glide slope onto the runway, the gear down,
//            a touchdown and a roll, then full power, a takeoff and a climb
//            out (a touch-and-go: nothing ever stops on a runway); or, at a
//            runway nobody stands near, a takeoff from its end;
//   wing     wingmen: a player flying a fighter for a while is joined by two
//            of the same type, who fly in formation on their wings until
//            they land or get out (then the wingmen peel off and leave).
// They are scenery, cheap by design: flown on rails (no flight model: a
// heading turning at its type's rate, banked into the turn, a climb or a
// glide), no hit shapes, never saved, never boarded. Far from everyone they
// are stepped a few times a second and not drawn; their models are kept in
// a small pool (no new geometry while they come and go). At most
// TRAFFIC.maxAmbient cruising or flying the pattern, TRAFFIC.maxWing
// wingmen. Online (js/net/traffic.js) the host flies them and the others
// draw its aircraft (puppets, interpolated), as the enemy fighters are.
import * as THREE from "three";
import { createPlaneModel } from "./plane-models.js";
import { PLANE_TYPES } from "./plane-specs.js";
import { createJetModel } from "./jet-model.js";
import { createB2Model } from "./b2-model.js";
import { JET_TYPES } from "./vehicle-jet.js";

export const TRAFFIC = {
  maxAmbient: 5,
  maxPattern: 2,
  maxCruise: 3,
  maxWing: 4,
  spawnEvery: [9, 20], // s between new aircraft (while under the caps)
  firstAfter: [6, 14],
  cruiseRing: [1500, 2100], // blocks from a player where a crossing starts
  gone: 2800, // blocks from everyone: removed
  far: 1500, // blocks from everyone: stepped 4 times a second
  alt: [150, 250], // a crossing's height (and at least AGL over the ground under it)
  agl: 90,
  airportReach: 2200, // an airport within this of a player gets the pattern traffic
  glide: Math.tan((4 * Math.PI) / 180), // the approach's glide slope
  final: 2100, // blocks of final approach (from where an arrival appears)
  wingAfter: 10, // s a player has flown a fighter before wingmen join
  wingSlots: [[-24, -1.5, 20], [24, -1.5, 20]], // (right, up, back) of the leader
  poolMax: 2, // spare models kept per type and paint
};
// The types' speeds (blocks/s): cruise, approach, touchdown; their turn rate (rad/s), climb (blocks/s).
export const TRAFFIC_TYPES = {
  f22: { cruise: 140, approach: 72, td: 58, turn: 0.32, climb: 22 },
  f16: { cruise: 135, approach: 68, td: 54, turn: 0.36, climb: 22 },
  f35: { cruise: 128, approach: 66, td: 54, turn: 0.34, climb: 20 },
  f14: { cruise: 135, approach: 66, td: 52, turn: 0.3, climb: 20 },
  a10: { cruise: 92, approach: 52, td: 42, turn: 0.38, climb: 14 },
  p51: { cruise: 78, approach: 44, td: 34, turn: 0.42, climb: 12 },
  ac130: { cruise: 70, approach: 48, td: 40, turn: 0.18, climb: 8 },
  b2: { cruise: 95, approach: 60, td: 50, turn: 0.14, climb: 9 },
};
// Who crosses, who flies the pattern (weights): the slow ones more (they are seen longer).
const CRUISE_MIX = [["ac130", 3], ["p51", 3], ["a10", 3], ["f16", 2], ["f22", 2], ["f35", 2], ["f14", 2], ["b2", 1]];
const PATTERN_MIX = [["p51", 3], ["a10", 3], ["ac130", 2], ["f16", 2], ["f35", 2], ["f22", 1], ["f14", 1]];
const WING_TYPES = new Set(["f22", "f16", "f35", "f14", "a10", "p51", "su57"]);
const PAINTS = ["gray", "green", "lightblue", "desert", "navy", "arctic"];

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function wrap(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
const rand = (a, b) => a + Math.random() * (b - a);
function pick(list) {
  let total = 0;
  for (const [, w] of list) total += w;
  let r = Math.random() * total;
  for (const [t, w] of list) if ((r -= w) <= 0) return t;
  return list[0][0];
}

// A model for type (and paint), as the vehicles build theirs.
function makeModel(type, paint) {
  if (PLANE_TYPES[type]) return createPlaneModel(type, { paint });
  if (type === "b2") return createB2Model({ paint });
  return createJetModel(1, { paint, type });
}

// One aircraft of the traffic.
export class TrafficPlane {
  constructor(mgr, o) {
    this.mgr = mgr;
    this.id = o.id;
    this.type = TRAFFIC_TYPES[o.type] ? o.type : "f16";
    this.paint = PAINTS.includes(o.paint) ? o.paint : "gray";
    this.role = o.role || "cruise";
    this.K = TRAFFIC_TYPES[this.type];
    this.gearH = JET_TYPES[this.type]?.gear ?? 1.6;
    this.pos = new THREE.Vector3();
    if (o.pos) this.pos.copy(o.pos);
    this.yaw = o.yaw || 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = o.speed ?? this.K.cruise;
    this.vy = 0;
    this.q = new THREE.Quaternion();
    this.gear = o.gear ?? 0;
    this.throttle = 0.7;
    this.onGround = false;
    this.age = 0;
    this.acc = 0; // (time saved up while far: stepped in bigger steps)
    this.phase = o.phase || this.role;
    this.plan = o.plan || null;
    this.leader = o.leader || null; // (wing) the player-like it flies with
    this.slot = o.slot ?? 0;
    this.puppet = !!o.puppet;
    this.model = mgr._takeModel(this.type, this.paint);
    this.root = this.model.root;
    this._sync();
  }

  forward(out) {
    return out.set(0, 0, -1).applyQuaternion(this.q);
  }

  _sync() {
    if (this.phase !== "form") this.q.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, "YXZ"));
  }

  // Flies toward (tx, ty, tz) at `want` blocks/s: the heading turns at the
  // type's rate (banked into the turn), the height eases toward ty.
  _steer(dt, tx, ty, tz, want, climb = this.K.climb) {
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = wrap(Math.atan2(-dx, -dz) - this.yaw);
    const rate = clamp(d * 1.1, -this.K.turn, this.K.turn);
    this.yaw = wrap(this.yaw + rate * dt);
    this.speed += clamp(want - this.speed, -8 * dt, 6 * dt);
    const bank = clamp(Math.atan((this.speed * rate) / 14), -0.75, 0.75);
    this.roll += (bank - this.roll) * Math.min(1, dt * 2);
    const vy = clamp((ty - this.pos.y) * 0.45, -climb, climb);
    this.vy += (vy - this.vy) * Math.min(1, dt * 1.5);
    this.pitch += (Math.atan2(this.vy, Math.max(20, this.speed)) - this.pitch) * Math.min(1, dt * 2);
    this.pos.x += -Math.sin(this.yaw) * Math.cos(this.pitch) * this.speed * dt;
    this.pos.z += -Math.cos(this.yaw) * Math.cos(this.pitch) * this.speed * dt;
    this.pos.y += this.vy * dt;
    // (Never into the ground: a hill under a crossing.)
    const g = this.mgr._ground(this.pos.x, this.pos.z);
    if (this.pos.y < g + 25 && !this.plan) this.pos.y += Math.min(g + 25 - this.pos.y, 20 * dt);
  }

  update(dt) {
    this.age += dt;
    const mgr = this.mgr;
    const P = this.plan;
    switch (this.phase) {
      case "cruise":
      case "depart": {
        // Straight on toward the far point (a gentle turn onto it).
        const t = this.target;
        this._steer(dt, t.x, t.y, t.z, this.K.cruise);
        this.gear += (0 - this.gear) * Math.min(1, dt * 0.8);
        this.throttle = 0.75;
        break;
      }
      case "approach": {
        // The final approach: onto the centre line, down the glide slope.
        const along = (this.pos.x - P.tx) * P.dx + (this.pos.z - P.tz) * P.dz; // (negative: short of the touchdown point)
        const ahead = Math.min(-8, along + 260);
        const ax = P.tx + P.dx * ahead;
        const az = P.tz + P.dz * ahead;
        const toTd = -along;
        const glideY = P.y + this.gearH + Math.max(0, toTd) * TRAFFIC.glide;
        const want = toTd > 500 ? this.K.approach * 1.25 : this.K.approach + (this.K.td - this.K.approach) * clamp(1 - toTd / 500, 0, 1);
        this._steer(dt, ax, glideY, az, want, 30);
        this.gear += ((toTd < 1100 ? 1 : 0) - this.gear) * Math.min(1, dt * 0.6);
        this.throttle = 0.45;
        // Touchdown: at the point, or the wheels on the runway.
        if (along > -2 || this.pos.y < P.y + this.gearH + 0.3) {
          this.phase = "roll";
          this.onGround = true;
          this.gear = 1;
          this.pos.y = P.y + this.gearH;
          this.yaw = Math.atan2(-P.dx, -P.dz);
          mgr.events?.push?.({ id: this.id, what: "touchdown", at: this.pos.clone() });
        }
        break;
      }
      case "roll":
      case "takeoff": {
        // On the runway (along its line): the roll after the touchdown slows
        // to a third of the way down, then full power to lift off before its end.
        const along = (this.pos.x - P.tx) * P.dx + (this.pos.z - P.tz) * P.dz;
        const L = P.len;
        if (this.phase === "roll" && along > L * 0.38) this.phase = "takeoff";
        const vr = this.K.td * 1.18;
        if (this.phase === "roll") this.speed = Math.max(this.K.td * 0.7, this.speed - 7 * dt);
        else {
          const left = Math.max(30, L * 0.88 - along);
          const acc = Math.max(4, (vr * vr - this.speed * this.speed) / (2 * left));
          this.speed = Math.min(vr * 1.05, this.speed + acc * dt);
        }
        this.throttle = this.phase === "roll" ? 0.2 : 1;
        this.yaw = Math.atan2(-P.dx, -P.dz);
        this.roll *= Math.max(0, 1 - dt * 4);
        this.pitch += ((this.phase === "takeoff" && this.speed > vr * 0.92 ? 0.1 : 0) - this.pitch) * Math.min(1, dt * 3);
        this.pos.x += P.dx * this.speed * dt;
        this.pos.z += P.dz * this.speed * dt;
        // (The runway's line, exactly: no drift sideways.)
        const across = (this.pos.x - P.tx) * -P.dz + (this.pos.z - P.tz) * P.dx;
        this.pos.x -= -P.dz * across;
        this.pos.z -= P.dx * across;
        this.pos.y = P.y + this.gearH;
        if (this.phase === "takeoff" && this.speed >= vr) {
          this.phase = "climb";
          this.onGround = false;
          this.vy = 3;
          mgr.events?.push?.({ id: this.id, what: "liftoff", at: this.pos.clone() });
        }
        break;
      }
      case "climb": {
        // Straight out along the runway's line, up to a cruising height, the gear up; then away.
        const out = _v.set(this.pos.x + P.dx * 600, P.y + 170, this.pos.z + P.dz * 600);
        this._steer(dt, out.x, out.y, out.z, this.K.cruise, this.K.climb);
        if (this.pos.y > P.y + 25) this.gear += (0 - this.gear) * Math.min(1, dt * 0.7);
        this.throttle = 1;
        if (Math.hypot(this.pos.x - P.tx, this.pos.z - P.tz) > 1400) {
          this.phase = "depart";
          this.plan = null;
          const a = this.yaw + rand(-0.6, 0.6);
          this.target = new THREE.Vector3(this.pos.x - Math.sin(a) * 6000, P.y + rand(160, 240), this.pos.z - Math.cos(a) * 6000);
        }
        break;
      }
      case "join":
      case "form": {
        this._wing(dt);
        break;
      }
    }
    this._sync();
  }

  // A wingman: catch up with the leader, then hold the slot off its wing.
  _wing(dt) {
    const L = this.leader;
    const v = L?.vehicle;
    const ok = v && v.alive !== false && !v.onGround && L && !L.dead && !L.gone;
    if (!ok) {
      // (The leader landed, got out or went down: peel off and leave.)
      this.phase = "depart";
      this.leader = null;
      this.yaw = Math.atan2(-this.forward(_v).x, -_v.z);
      this.pitch = 0;
      const a = this.yaw + (this.slot ? -0.7 : 0.7);
      this.target = new THREE.Vector3(this.pos.x - Math.sin(a) * 6000, Math.max(this.pos.y + 60, 160), this.pos.z - Math.cos(a) * 6000);
      this.mgr.onWing?.(this, false);
      return;
    }
    const off = TRAFFIC.wingSlots[this.slot % TRAFFIC.wingSlots.length];
    const slot = _w.set(off[0], off[1], off[2]).applyQuaternion(v.q).add(v.pos);
    const toSlot = _v.copy(slot).sub(this.pos);
    const d = toSlot.length();
    const lv = v.vel;
    if (this.phase === "join") {
      // (Faster than the leader until near the slot, along a turn onto it.)
      const want = Math.max(this.K.cruise, (lv ? lv.length() : 0) + 45);
      this._steer(dt, slot.x, slot.y, slot.z, want, 40);
      this.q.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, "YXZ"));
      if (d < 40) {
        this.phase = "form";
        this.mgr.onWing?.(this, true);
      }
      return;
    }
    // In formation: the leader's motion and a pull onto the slot; its attitude, eased.
    const k = Math.min(1, dt * 1.6);
    if (lv) this.pos.addScaledVector(lv, dt);
    this.pos.addScaledVector(toSlot, k);
    this.q.slerp(v.q, Math.min(1, dt * 3));
    this.speed = lv ? lv.length() : this.speed;
    this.throttle = v.throttle ?? 0.7;
    this.gear += ((v.gearT ?? 0) - this.gear) * Math.min(1, dt);
    if (d > 400) this.phase = "join";
  }

  // The model where the aircraft is, its parts moving (near ones only).
  draw(dt, near, night) {
    const m = this.model;
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.q);
    if (!near) return;
    m.setGear?.(clamp(this.gear, 0, 1));
    m.setThrottle?.(this.throttle, false, this.age);
    m.setLights?.(this.age, night, true);
    if (m.update) {
      const st = this._ms || (this._ms = { running: true, throttle: 0, speed: 0, onGround: false, stall: 30, sweep: NaN, nozzle: 0, stores: {} });
      st.throttle = this.throttle;
      st.speed = this.speed;
      st.onGround = this.onGround;
      st.stall = this.K.td * 0.75;
      st.sweep = this.type === "f14" ? 0.349 + (1.187 - 0.349) * clamp((this.speed - 90) / 60, 0, 1) : NaN;
      m.update(st, dt);
    }
  }

  // (Online) The state for the others: [id, x, y, z, qx, qy, qz, qw, speed, gear, throttle, onGround].
  netState() {
    const r = (v) => Math.round(v * 100) / 100;
    const q = this.q;
    return [this.id, r(this.pos.x), r(this.pos.y), r(this.pos.z), r(q.x * 1000) / 1000, r(q.y * 1000) / 1000, r(q.z * 1000) / 1000, r(q.w * 1000) / 1000, Math.round(this.speed), r(this.gear), r(this.throttle), this.onGround ? 1 : 0];
  }
}

export class AirTraffic {
  constructor({ scene, world, vehicles, airports, player }) {
    this.scene = scene;
    this.world = world;
    this.vehicles = vehicles;
    this.airports = airports;
    this.sites = airports?.sites || world?.terrain?.sites || null;
    this.player = player;
    this.planes = [];
    this.enabled = true;
    this.puppets = false; // (online, a guest: the host's aircraft, js/net/traffic.js)
    this.targets = null; // () => [player-like] (online, the host: everyone)
    this.timer = rand(TRAFFIC.firstAfter[0], TRAFFIC.firstAfter[1]);
    this._n = 1;
    this._pool = new Map();
    this._wingT = new Map(); // (per player-like: seconds flown a fighter)
    this.events = []; // (tests: touchdowns, liftoffs)
    this.onWing = (plane, joined) => {
      if (joined && plane.leader === this.player && plane.slot === 0) this.vehicles.onMessage?.(`Wingmen on your wings: two ${JET_TYPES[plane.type]?.name || "fighters"} fly in formation with you`);
    };
    vehicles.airTraffic = this;
  }

  _ground(x, z) {
    const w = this.world;
    return w.heightAt ? w.heightAt(Math.floor(x), Math.floor(z)) : 64;
  }

  _people() {
    const list = this.targets ? this.targets() : [this.player];
    return list.filter((p) => p && !p.dead && !p.gone);
  }

  _posOf(p) {
    return p.vehicle ? p.vehicle.pos : p.position;
  }

  _takeModel(type, paint) {
    const key = `${type}:${paint}`;
    const list = this._pool.get(key);
    const m = list?.pop() || makeModel(type, paint);
    m.root.visible = true;
    this.scene.add(m.root);
    return m;
  }

  _giveModel(p) {
    this.scene.remove(p.root);
    const key = `${p.type}:${p.paint}`;
    const list = this._pool.get(key) || [];
    this._pool.set(key, list);
    if (list.length < TRAFFIC.poolMax) list.push(p.model);
    else p.model.dispose?.();
  }

  count(role) {
    let n = 0;
    for (const p of this.planes) if (p.role === role) n++;
    return n;
  }

  add(o) {
    const p = new TrafficPlane(this, { id: o.id ?? this._n++, ...o });
    this.planes.push(p);
    return p;
  }

  remove(p) {
    const i = this.planes.indexOf(p);
    if (i >= 0) this.planes.splice(i, 1);
    this._giveModel(p);
    this.onRemoved?.(p);
  }

  clear() {
    for (const p of [...this.planes]) this.remove(p);
    this._wingT.clear();
  }

  // ---------- Spawning (the host's, or a single player's) ----------

  // A crossing: from a point on a ring round a player to far beyond, across their part of the sky.
  spawnCruise(around = null, type = null) {
    const people = this._people();
    const who = around || people[Math.floor(Math.random() * people.length)];
    if (!who) return null;
    const c = this._posOf(who);
    const a = Math.random() * Math.PI * 2;
    const R = rand(TRAFFIC.cruiseRing[0], TRAFFIC.cruiseRing[1]);
    const x = c.x + Math.cos(a) * R;
    const z = c.z + Math.sin(a) * R;
    // (Across: toward a point beside the player, and on far beyond.)
    const bx = c.x + rand(-700, 700);
    const bz = c.z + rand(-700, 700);
    const dx = bx - x;
    const dz = bz - z;
    const dl = Math.hypot(dx, dz) || 1;
    const y = Math.max(rand(TRAFFIC.alt[0], TRAFFIC.alt[1]), this._ground(x, z) + TRAFFIC.agl, this._ground(bx, bz) + TRAFFIC.agl);
    const t = type || pick(CRUISE_MIX);
    const p = this.add({ type: t, paint: PAINTS[Math.floor(Math.random() * PAINTS.length)], role: "cruise", pos: new THREE.Vector3(x, y, z), yaw: Math.atan2(-dx, -dz), speed: TRAFFIC_TYPES[t].cruise });
    p.target = new THREE.Vector3(x + (dx / dl) * 7000, y, z + (dz / dl) * 7000);
    return p;
  }

  // The pattern at an airport near a player: an arrival on its final
  // approach (a touch-and-go), or a takeoff from a runway's end nobody is near.
  spawnPattern(around = null, type = null, mode = null) {
    const S = this.sites;
    if (!S) return null;
    const people = this._people();
    const who = around || people[Math.floor(Math.random() * people.length)];
    if (!who) return null;
    const c = this._posOf(who);
    const site = S.nearest(c.x, c.z, TRAFFIC.airportReach);
    if (!site) return null;
    const ends = S.runwayEnds(site);
    const t = type || pick(PATTERN_MIX);
    // (Each end once, in a random order.)
    const order = ends.map((e) => [Math.random(), e]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const e of order) {
      const plan = { site: site.id, tx: e.x + e.dx * e.length * 0.1, tz: e.z + e.dz * e.length * 0.1, dx: e.dx, dz: e.dz, y: e.y, len: e.length * 0.9 };
      // (Anyone on or near the runway: not now. A plane taxiing there, a player walking across.)
      if (this._runwayBusy(e, people)) continue;
      const nearEnd = people.some((q) => Math.hypot(this._posOf(q).x - e.x, this._posOf(q).z - e.z) < 350);
      const takeoff = mode ? mode === "takeoff" : !nearEnd && Math.random() < 0.4;
      if (takeoff) {
        if (nearEnd && !mode) continue;
        const p = this.add({ type: t, paint: this.airports?.paintFor ? this.airports.paintFor(site, `traffic${this._n}`, t) : "gray", role: "pattern", phase: "takeoff", plan: { ...plan, tx: e.x, tz: e.z, len: e.length }, pos: new THREE.Vector3(e.x + e.dx * 4, e.y + (JET_TYPES[t]?.gear ?? 1.6), e.z + e.dz * 4), yaw: e.yaw, speed: 0, gear: 1 });
        p.onGround = true;
        return p;
      }
      // An arrival: from far out on the extended centre line, high enough over the ground on the way.
      const D = TRAFFIC.final;
      let clear = true;
      for (let d = 200; d <= D; d += 150) {
        const gx = plan.tx - e.dx * d;
        const gz = plan.tz - e.dz * d;
        if (this._ground(gx, gz) > e.y + d * TRAFFIC.glide - 12) clear = false;
      }
      if (!clear) continue;
      const x = plan.tx - e.dx * D;
      const z = plan.tz - e.dz * D;
      const p = this.add({ type: t, paint: this.airports?.paintFor ? this.airports.paintFor(site, `traffic${this._n}`, t) : "gray", role: "pattern", phase: "approach", plan, pos: new THREE.Vector3(x, e.y + (JET_TYPES[t]?.gear ?? 1.6) + D * TRAFFIC.glide, z), yaw: e.yaw, speed: TRAFFIC_TYPES[t].approach * 1.25 });
      return p;
    }
    return null;
  }

  _runwayBusy(e, people) {
    const ex = e.x + e.dx * e.length;
    const ez = e.z + e.dz * e.length;
    const near = (x, z, y) => {
      const along = (x - e.x) * e.dx + (z - e.z) * e.dz;
      const across = Math.abs((x - e.x) * -e.dz + (z - e.z) * e.dx);
      return along > -60 && along < e.length + 60 && across < 40 && y < e.y + 40;
    };
    for (const q of people) {
      const p = this._posOf(q);
      if (near(p.x, p.z, p.y)) return true;
    }
    for (const v of this.vehicles.vehicles) if (v.alive && !v.parkedAt && near(v.pos.x, v.pos.z, v.pos.y)) return true;
    for (const o of this.planes) if (o.plan && Math.hypot(o.plan.tx - e.x, o.plan.tz - e.z) < e.length + 40 && Math.abs(o.plan.dx * e.dx + o.plan.dz * e.dz) > 0.9) return true;
    void ex;
    void ez;
    return false;
  }

  // Wingmen for each player flying a fighter for a while.
  _wingmen(dt, people) {
    let n = this.count("wing");
    for (const q of people) {
      const v = q.vehicle;
      const flying = v && v.type === "jet" && v.alive !== false && !v.onGround && WING_TYPES.has(v.jetType) && !v.isEnemyJet;
      const t = flying ? (this._wingT.get(q) || 0) + dt : 0;
      this._wingT.set(q, t);
      if (!flying || t < TRAFFIC.wingAfter) continue;
      if (this.planes.some((p) => p.role === "wing" && p.leader === q)) continue;
      if (q._wingDone && t < q._wingDone + 120) continue; // (once per flight, near enough)
      if (n + 2 > TRAFFIC.maxWing) continue;
      q._wingDone = t;
      const type = v.jetType === "su57" ? "f22" : v.jetType;
      const back = v.forward ? v.forward(_v).multiplyScalar(-1) : _v.set(0, 0, 1);
      for (let s = 0; s < 2; s++) {
        const off = TRAFFIC.wingSlots[s];
        const at = new THREE.Vector3(off[0] * 3, 10, 0).applyQuaternion(v.q).add(v.pos).addScaledVector(back, 650);
        const f = v.forward ? v.forward(_w) : _w.set(0, 0, -1);
        const p = this.add({ type, paint: v.paint && PAINTS.includes(v.paint) ? v.paint : "gray", role: "wing", phase: "join", leader: q, slot: s, pos: at, yaw: Math.atan2(-f.x, -f.z), speed: (v.vel?.length() || 100) + 40 });
        p.pitch = Math.asin(clamp(f.y, -1, 1));
        n++;
      }
    }
    // (Forget players who left.)
    if (this._wingT.size > people.length + 4) for (const k of [...this._wingT.keys()]) if (!people.includes(k)) this._wingT.delete(k);
  }

  update(dt, on = true) {
    if (!on || !this.enabled || !this.vehicles.enabled) {
      if (this.planes.length) this.clear();
      return;
    }
    const people = this._people();
    if (!this.puppets) {
      // New aircraft now and then, under the caps.
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = rand(TRAFFIC.spawnEvery[0], TRAFFIC.spawnEvery[1]);
        const amb = this.count("cruise") + this.count("pattern");
        if (amb < TRAFFIC.maxAmbient && people.length) {
          const wantPattern = this.count("pattern") < TRAFFIC.maxPattern && Math.random() < 0.6;
          if (!(wantPattern && this.spawnPattern()) && this.count("cruise") < TRAFFIC.maxCruise) this.spawnCruise();
        }
      }
      this._wingmen(dt, people);
    }
    const night = this.vehicles.night ?? 0;
    const view = Math.max(600, (this.vehicles.viewRange || 400) + 500);
    const cam = this.vehicles.cameraRef?.position || this.player.position;
    for (let i = this.planes.length - 1; i >= 0; i--) {
      const p = this.planes[i];
      let d = Infinity;
      for (const q of people) d = Math.min(d, p.pos.distanceTo(this._posOf(q)));
      if (!this.puppets) {
        if (d > TRAFFIC.gone && p.age > 5 && p.role !== "wing") {
          this.remove(p);
          continue;
        }
        if (p.role === "wing" && p.phase === "depart" && d > TRAFFIC.gone * 0.6) {
          this.remove(p);
          continue;
        }
        // (Far from everyone: stepped 4 times a second.)
        if (d > TRAFFIC.far) {
          p.acc += dt;
          if (p.acc >= 0.25) {
            p.update(p.acc);
            p.acc = 0;
          }
        } else {
          if (p.acc) p.update(p.acc);
          p.acc = 0;
          p.update(dt);
        }
      } else p.netStep?.(dt);
      const seen = (!p.puppet || p.netOk) && p.pos.distanceTo(cam) < view;
      p.root.visible = seen;
      if (seen) {
        if (((p._lightT = (p._lightT ?? 0) - dt) <= 0) && this.world.lightAt) {
          p._lightT = 0.5;
          const l = this.world.lightAt(p.pos.x, p.pos.y + 1, p.pos.z);
          p.model.light.sky = Math.max(l.sky, 15 * (p.pos.y > 128 ? 1 : 0));
          p.model.light.block = l.block;
        }
        p.draw(dt, p.pos.distanceTo(cam) < 900, night);
      }
    }
  }

  // ---------- Online (a guest: the host's aircraft) ----------

  // A puppet of the host's aircraft `id` (js/net/traffic.js drives it).
  puppet(id, type, paint, role) {
    let p = this.planes.find((x) => x.id === id);
    if (p) return p;
    p = this.add({ id, type, paint, role, puppet: true });
    return p;
  }

  byId(id) {
    return this.planes.find((x) => x.id === id) || null;
  }
}
