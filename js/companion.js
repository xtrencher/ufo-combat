// (Round 23) Nori: a companion. A cheerful blocky girl with long black hair
// (her model and rig: js/companion-model.js; her voice and signs:
// js/companion-fx.js; online: js/net/companion.js).
//
// She is a creature of the mob code (kind "companion", js/mobs.js): shot,
// blown up and hit like any other, monsters may go for her (spec.prey: a
// zombie's prey, as a villager), and she runs herself (spec.selfRun: the mob
// code keeps only her clocks). Her moods:
//   pose     by a parked vehicle (mostly cars): leaning on its side, on the
//            hood with her legs crossed, waving both arms in front of it, on
//            the ground against the front wheel, or lying back on the
//            windshield with her arms up. She turns her head to a player
//            close by and waves hello when they come near. The vehicle's own
//            spots (vehicle.companionPoses(): [{ name, pos: [x, y, z], yaw }],
//            local to the vehicle, yaw 0 facing its forward) or, failing
//            those, spots found on its model (its bounds and rays at it);
//   follow   after a player on foot, a few blocks behind; shy of monsters
//            (she hides behind them); a vehicle they get into she jogs to
//            and takes a passenger's seat in (vehicle.passengerSeatLocal(),
//            else js/vehicles.js passengerSeat; online the seat after the
//            players' in the host's table, js/net/seats.js: she makes way
//            when a player needs it); out with them, and on after them;
//   ride     in a passenger's seat (or a boat), seen sitting there;
//   tag      met in a forest: when she sees a player she laughs, waves and
//            runs off, keeping a little ahead and darting round the trees;
//            caught (H, or a right click, close by) she hops on their back;
//   carried  on a player's back (piggyback), arms round their shoulders (the
//            player is a little slower). H near a vehicle: into its
//            passenger's seat; H elsewhere: set down, and she follows;
//   sit      put somewhere (sitAt: a cockpit, a bench);
//   dead     a faint and a poof; she comes back later, somewhere else.
// The host (or a single player) runs her; a guest draws the host's states.
//
// API (window.__voxelands.companion): summon(), spawnNearVehicle(v, pose),
// spawnInForest(), sitAt(pos, yaw, pose), board(vehicle, { now }),
// follow(pid), interact(pid), setPose(name), remove(), info().
import * as THREE from "three";
import { SPECIES } from "./mobs.js";
import { registerCustomModel } from "./mob-models.js";
import { createCompanionModel, POSE_NAMES } from "./companion-model.js";
import { CompanionVoice, EmoteLayer } from "./companion-fx.js";
import { passengerSeat, seatCount } from "./vehicles.js";
import { BIOME } from "./biomes.js";
import { IS_SOLID, IS_WET, IS_LOG } from "./blocks.js";

export const COMPANION_KIND = "companion";
export const COMPANION_NAME = "Nori";
export const VEHICLE_POSES = ["lean", "hood", "wave", "ground", "windshield"];

SPECIES[COMPANION_KIND] = {
  name: COMPANION_NAME, hostile: false, special: true, health: 20, r: 0.3, h: 1.85, eye: 1.62,
  speed: 2.4, fleeSpeed: 5.2, drops: [], xp: 0, prey: true, selfRun: true, companion: true,
};
registerCustomModel(COMPANION_KIND, () => createCompanionModel());

const FOLLOW_NEAR = 2.8; // blocks: close enough, she stops
const FOLLOW_GO = 4.5; // farther: she walks after them
const FOLLOW_JOG = 8; // farther: she jogs
const TELEPORT = 40; // farther (or out of reach): she catches up out of sight
const GREET = 9; // a player this near, she waves hello
const NOTICE = 16; // a player this near, she looks at them
const BOARD_RANGE = 48; // a player she knows gets into a vehicle this near: she goes too
const CATCH = 3.2; // H this near: a piggyback
const TAG_SEE = 22; // in the forest: she sees a player this near
const TAG_KEEP = 9; // and keeps this far ahead
const SHY = 12; // monsters this near: she hides behind her player
const SIT_LIFT = 0.62; // a seat's point (a player's feet seated) to the cushion
const RESPAWN = [150, 260]; // seconds before she turns up again after a faint
const SPAWN_CHECK = 12; // seconds between chances of her turning up
const LONELY = 240; // seconds a spot she turned up at waits for someone
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _up = new THREE.Vector3(0, 1, 0);
const _m4 = new THREE.Matrix4();
const _ray = new THREE.Raycaster();

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A vehicle's frame: its position and its turn (unscaled).
function frameQuat(v, out = new THREE.Quaternion()) {
  if (v.q?.isQuaternion && v.q.lengthSq() > 0.5) return out.copy(v.q);
  if (v.root) {
    v.root.updateMatrixWorld(true);
    v.root.getWorldQuaternion(out);
    return out;
  }
  return out.setFromAxisAngle(_up, v.yaw ?? 0);
}
function toWorld(v, local, out = new THREE.Vector3()) {
  return out.copy(local).applyQuaternion(frameQuat(v, _q)).add(v.pos);
}
function toLocal(v, world, out = new THREE.Vector3()) {
  return out.copy(world).sub(v.pos).applyQuaternion(frameQuat(v, _q).invert());
}
// Her yaw (the mob's: 0 faces +Z) for a facing `yawLocal` in v's frame (the
// vehicle's own convention: 0 faces its forward, -Z).
function worldYaw(v, yawLocal) {
  const d = _v2.set(-Math.sin(yawLocal), 0, -Math.cos(yawLocal)).applyQuaternion(frameQuat(v, _q));
  return Math.atan2(d.x, d.z);
}

// The meshes of a vehicle's model a ray can hit (no sprites, glows or hidden parts).
function hitMeshes(v, instanced = true) {
  const list = [];
  v.root?.traverse((o) => {
    if (!o.isMesh || !o.visible || (o.isInstancedMesh && !instanced)) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mat && (mat.blending === THREE.AdditiveBlending || (mat.transparent && mat.depthWrite === false))) return;
    let p = o.parent;
    while (p && p !== v.root) {
      if (!p.visible) return;
      p = p.parent;
    }
    list.push(o);
  });
  return list;
}

// The model's bounds in the vehicle's frame (cached: the model keeps its shape).
function frameBox(v) {
  if (v._cmpBox) return v._cmpBox;
  const box = new THREE.Box3();
  v.root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().compose(v.pos, frameQuat(v, new THREE.Quaternion()), new THREE.Vector3(1, 1, 1)).invert();
  const corner = new THREE.Vector3();
  for (const mesh of hitMeshes(v, false)) {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    if (!b || !Number.isFinite(b.min.x)) continue;
    _m4.multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(_m4);
      box.expandByPoint(corner);
    }
  }
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(v.radius * 1.2, v.radius * 0.8, v.radius * 2));
  v._cmpBox = box;
  return box;
}

// A ray in the vehicle's frame against its model: { point, normal } in the frame, or null.
function castFrame(v, origin, dir, far) {
  const q = frameQuat(v, new THREE.Quaternion());
  const o = origin.clone().applyQuaternion(q).add(v.pos);
  const d = dir.clone().applyQuaternion(q).normalize();
  _ray.set(o, d);
  _ray.far = far;
  v.root.updateMatrixWorld(true);
  const hits = _ray.intersectObjects(hitMeshes(v), false);
  const h = hits[0];
  if (!h) return null;
  const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
  const qi = q.clone().invert();
  return { point: h.point.clone().sub(v.pos).applyQuaternion(qi), normal: n.applyQuaternion(qi) };
}

export class Companion {
  // game: main.js's game object; transport: () => the boats (js/boats.js).
  constructor(game, { transport = () => null, mp = null } = {}) {
    this.game = game;
    this._mp = mp;
    this.transport = transport;
    this.mobs = game.mobs;
    this.voice = new CompanionVoice(game.audio);
    this.fx = new EmoteLayer(game.scene);
    this.m = null;
    this.state = "none";
    this.pose = "stand";
    this.anchor = null; // pose: { name, v, local, yawLocal } or sit: { pos, yaw, pose }
    this.ride = null; // { v, seat } or { boat }
    this.leader = 0; // the player she is with (pid; 1 or this page's own offline)
    this.carrier = 0; // the player carrying her
    this.tag = null; // the forest game
    this.randomSpawns = true; // (the setting)
    this.enabled = true;
    this.time = 0;
    this.spawnT = SPAWN_CHECK;
    this.respawnAt = 0; // (this.time) no random turning up before it
    this.bonded = false; // with a player: she comes back with them (a new dimension)
    this.lonelyT = 0;
    this.greetT = 0;
    this.idleT = 4;
    this.faceT = 0;
    this.deathT = 0;
    this.gestureSeq = 0;
    this.gesture = null;
    this._hurtSeen = 99;
    this._shyT = 0;
    this._speed = 0;
    this._lastYaw = 0;
    this.sync = null; // (js/net/companion.js)
    this.net = null; // a guest: the host's latest state
    this.events = []; // (tests: what she did, newest last)
    this._hintEl = null;
    this._carryMul = 1;
    this.stats = { spawned: 0, boarded: 0, caught: 0, fainted: 0, greeted: 0 };
  }

  // ---------- Who and where ----------

  get mp() {
    return this._mp;
  }
  get online() {
    return !!this.mp?.active;
  }
  // Whether this page runs her (a single player, or the host).
  get authority() {
    return !this.online || this.mp.isHost;
  }
  get myPid() {
    return this.online ? this.mp.net.pid : 1;
  }

  // Every player: { pid, pos, yaw, vehicle, seat, dead, local, avatar, creative }.
  players() {
    const g = this.game;
    const p = g.player;
    const vm = g.vehicles;
    const out = [{ pid: this.myPid, pos: p.position, yaw: p.yaw, vehicle: vm.active, seat: vm.seat, dead: p.dead || g.gameState === "start", local: true, avatar: g.avatar, creative: p.creative, boat: this.transport()?.mounted?.v || null }];
    if (this.online && this.mp.isHost) {
      for (const r of this.mp.players.active()) {
        if (r.pid === this.myPid) continue;
        out.push({ pid: r.pid, pos: r.livePos, yaw: r.yaw ?? 0, vehicle: r.vehicle || null, seat: r.vehicle ? (this.mp.seats?.pilotOf(r.vehicle) === r.pid ? 0 : 1) : 0, dead: r.dead, local: false, avatar: r.avatar, creative: r.creative, boat: null });
      }
    }
    return out;
  }
  player(pid) {
    return this.players().find((p) => p.pid === pid) || null;
  }
  // The nearest living player to a point (on foot or not).
  nearest(pos, filter = null) {
    let best = null;
    let bd = Infinity;
    for (const p of this.players()) {
      if (p.dead || (filter && !filter(p))) continue;
      const at = p.vehicle ? p.vehicle.pos : p.pos;
      const d = Math.hypot(at.x - pos.x, at.z - pos.z) + Math.abs(at.y - pos.y) * 0.5;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best ? { p: best, d: bd } : null;
  }

  _log(what) {
    this.events.push([Math.round(this.time * 10) / 10, what]);
    if (this.events.length > 60) this.events.shift();
  }

  // ---------- Coming and going ----------

  _spawnMob(x, y, z) {
    if (this.m && !this.m.removed && this.mobs.mobs.includes(this.m)) this._removeMob();
    const m = this.mobs.spawn(COMPANION_KIND, x, y, z, {});
    if (!m) return null;
    m.persist = true;
    m.model.driven = true;
    this.m = m;
    this._hurtSeen = m.hurtTime;
    this.deathT = 0;
    this.stats.spawned++;
    this.lonelyT = 0;
    this.greetT = 0;
    return m;
  }

  _removeMob() {
    const m = this.m;
    this._leaveSeat();
    if (m) {
      const i = this.mobs.mobs.indexOf(m);
      if (i >= 0) this.mobs._remove(i);
    }
    this.m = null;
    this.state = "none";
    this.carrier = 0;
  }

  // Gone without a faint (out of the world, a new dimension, cleared).
  _lost() {
    this.m = null;
    this.ride = null;
    this.carrier = 0;
    this.state = "none";
    if (this.bonded) this._comeBackT = 1.5;
  }

  remove() {
    this._removeMob();
    this.bonded = false;
    this._log("removed");
  }

  // A spot to stand on near (x, z): solid under the feet, two free blocks.
  _standY(x, y, z, up = 4, down = 8) {
    const w = this.game.world;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    if (!w.getChunk(bx >> 4, bz >> 4)) return null;
    for (let by = Math.floor(y) + up; by >= Math.floor(y) - down; by--) {
      const below = w.getBlock(bx, by - 1, bz);
      if (!IS_SOLID[below]) continue;
      if (IS_SOLID[w.getBlock(bx, by, bz)] || IS_SOLID[w.getBlock(bx, by + 1, bz)]) continue;
      if (IS_WET[w.getBlock(bx, by, bz)]) return null;
      return by;
    }
    return null;
  }
  _spotNear(pos, yaw, dist, spread = 1.2) {
    for (const a of [0, 0.5, -0.5, 1.1, -1.1, 1.8, -1.8, Math.PI]) {
      for (const d of [dist, dist * 0.6, dist * 1.5]) {
        const ang = yaw + a * spread;
        const x = pos.x + Math.sin(ang) * d;
        const z = pos.z + Math.cos(ang) * d;
        const y = this._standY(x, pos.y, z);
        if (y !== null) return new THREE.Vector3(Math.floor(x) + 0.5, y, Math.floor(z) + 0.5);
      }
    }
    return null;
  }

  // The Creative call-in: here she comes, by the player (or she is brought back to them).
  summon(pid = this.myPid) {
    if (!this.authority) {
      this.sync?.ask("summon");
      return true;
    }
    const p = this.player(pid);
    if (!p) return false;
    const yaw = p.local ? Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw)) : 0; // (ahead of them)
    const spot = this._spotNear(p.pos, yaw, 3) || p.pos.clone();
    if (!this.m || this.m.dead || this.m.removed) {
      if (!this._spawnMob(spot.x, spot.y, spot.z)) return false;
    } else {
      this._leaveSeat();
      this.m.pos.copy(spot);
    }
    this.m.yaw = Math.atan2(p.pos.x - spot.x, p.pos.z - spot.z);
    this._poof(spot, true);
    this._follow(pid);
    this.bonded = true;
    this._say("hi");
    this._emote("heart");
    this._gesture("hello", 1.6);
    this._log("summoned");
    return true;
  }

  // She turns up posing by vehicle v (a pose name, or one at random that fits).
  spawnNearVehicle(v, pose = null) {
    if (!this.authority || !v) return null;
    const anchors = this.vehicleAnchors(v);
    const list = pose ? anchors.filter((a) => a.name === pose) : anchors;
    if (!list.length) return null;
    // (Mostly the friendly spots: a car's hood and its side most often.)
    const a = list[Math.floor(Math.random() * list.length)];
    const at = toWorld(v, a.local);
    if (!this.m || this.m.dead || this.m.removed) {
      if (!this._spawnMob(at.x, at.y, at.z)) return null;
    }
    this._leaveSeat();
    this._setPoseAt(v, a);
    this.m.model.rig.snap();
    this._log(`pose ${a.name} by ${v.type}`);
    return a.name;
  }

  _setPoseAt(v, a) {
    this.state = "pose";
    this.anchor = { name: a.name, v, local: a.local.clone(), yawLocal: a.yawLocal, at: v.pos.clone() };
    toWorld(v, a.local, this.m.pos);
    this.m.yaw = worldYaw(v, a.yawLocal);
    this.pose = a.name;
    this.m.model.rig.setPose(a.name, 4);
  }

  // She turns up in a forest, ready for a game of tag.
  spawnInForest(near = null) {
    if (!this.authority) return false;
    const p = near ? { pos: near } : this.nearest(this.game.player.position)?.p;
    if (!p) return false;
    const base = near || p.pos;
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = near ? 0 : 20 + Math.random() * 10;
      const x = base.x + Math.sin(a) * d;
      const z = base.z + Math.cos(a) * d;
      const y = this._standY(x, base.y, z, 12, 16);
      if (y === null) continue;
      if (!this._spawnMob(Math.floor(x) + 0.5, y, Math.floor(z) + 0.5)) return false;
      this._leaveSeat();
      this.state = "tag";
      this.pose = "stand";
      this.tag = { seen: 0, runT: 0, heading: Math.random() * Math.PI * 2, pauseT: 0, giggleT: 2, stuckT: 0, lostT: 0 };
      this.m.model.rig.setPose("stand");
      this._log("forest");
      return true;
    }
    return false;
  }

  // Sitting at a spot (a cockpit, a bench: the UFO's own interior).
  sitAt(pos, yaw = 0, pose = "sit") {
    if (!this.authority) return false;
    if (!this.m || this.m.dead || this.m.removed) {
      if (!this._spawnMob(pos.x, pos.y, pos.z)) return false;
    }
    this._leaveSeat();
    this.state = "sit";
    this.anchor = { pos: new THREE.Vector3(pos.x, pos.y, pos.z), yaw, pose };
    this.pose = pose;
    this.m.model.rig.setPose(pose, 5);
    this.m.pos.copy(this.anchor.pos);
    this.bonded = true;
    this._log("sitAt");
    return true;
  }

  // Into vehicle v's passenger seat (now: at once; else she walks there).
  board(v, { now = false, pid = null } = {}) {
    if (!this.authority || !v || !this.m || this.m.dead) return false;
    if (pid) this.leader = pid;
    if (!this.leader) this.leader = this.nearest(this.m.pos)?.p.pid || this.myPid;
    if (now) return this._sitIn(v);
    this._leaveSeat();
    this.state = "board";
    this.anchor = { v };
    this.boardT = 0;
    return true;
  }

  follow(pid = null) {
    if (!this.authority || !this.m) return false;
    this._leaveSeat();
    this._follow(pid || this.nearest(this.m.pos)?.p.pid || this.myPid);
    return true;
  }

  // (Round 24) A story drives her (the UFO's level: js/ufo-interior-mission.js):
  // fn(dt, companion) returns what she does each frame, as the moods do
  // ({ go, speed, look, face, lookAt, pin, hide, rate }); use(pid): H or a
  // right click on her; hint(): the H hint's text (or null). release() ends it.
  escort(fn, { use = null, hint = null } = {}) {
    if (!this.authority || !this.m) return false;
    this._leaveSeat();
    this.state = "script";
    this.script = fn;
    this.scriptUse = use;
    this.scriptHint = hint;
    this.anchor = null;
    this.carrier = 0;
    this.bonded = true;
    this._log("escort");
    return true;
  }

  release() {
    this.script = this.scriptUse = this.scriptHint = null;
    if (this.state === "script" && this.m && !this.m.dead) this._follow(this.leader || this.myPid);
  }

  _follow(pid) {
    this.state = "follow";
    this.leader = pid;
    this.bonded = true;
    this.anchor = null;
    this.pose = "stand";
    this.m?.model.rig.setPose("stand", 5);
  }

  // Tests: a pose by her current vehicle (or anywhere: a pose on its own).
  setPose(name) {
    if (!this.m) return false;
    if (this.state === "pose" && this.anchor?.v) {
      const a = this.vehicleAnchors(this.anchor.v).find((x) => x.name === name);
      if (a) {
        this._setPoseAt(this.anchor.v, a);
        return true;
      }
    }
    if (!POSE_NAMES.includes(name)) return false;
    this.pose = name;
    this.m.model.rig.setPose(name);
    return true;
  }

  // ---------- Vehicle spots ----------

  // Where she can pose by v: [{ name, local (frame), yawLocal }].
  vehicleAnchors(v) {
    const out = [];
    if (typeof v.companionPoses === "function") {
      let list = null;
      try {
        list = v.companionPoses();
      } catch (err) {
        list = null;
      }
      for (const a of list || []) {
        const p = a?.pos;
        const arr = Array.isArray(p) ? p : p?.isVector3 ? [p.x, p.y, p.z] : null;
        if (!a || !VEHICLE_POSES.includes(a.name) || !arr || !arr.every(Number.isFinite)) continue;
        out.push({ name: a.name, local: new THREE.Vector3(arr[0], arr[1], arr[2]), yawLocal: Number.isFinite(a.yaw) ? a.yaw : 0, own: true });
      }
      if (out.length) return out;
    }
    if (!v.root) return out;
    // Otherwise spots found on its model: its bounds, and rays at it.
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const box = frameBox(v);
    const W = box.max.x - box.min.x;
    const groundAt = (lx, lz) => {
      const w = toWorld(v, _v.set(lx, 0, lz));
      const gy = this.game.vehicles.groundBelow(w.x, v.pos.y + 2, w.z);
      return toLocal(v, _v.set(w.x, gy, w.z)).y;
    };
    const free = (local) => {
      const w = toWorld(v, local, new THREE.Vector3());
      const world = this.game.world;
      const x = Math.floor(w.x);
      const z = Math.floor(w.z);
      const y = Math.floor(w.y + 0.05);
      return !IS_SOLID[world.getBlock(x, y, z)] && !IS_SOLID[world.getBlock(x, y + 1, z)] && !IS_WET[world.getBlock(x, y, z)];
    };
    const g0 = groundAt(0, (box.min.z + box.max.z) / 2);
    // The body's front (not a gun barrel's tip, a rotor's or a probe's):
    // rays from ahead, low down.
    let front = Infinity;
    for (const h of [0.45, 0.8, 1.15]) {
      for (const x of [0, -0.3 * W, 0.3 * W]) {
        const hit = castFrame(v, V(x, g0 + h, box.min.z - 2), V(0, 0, 1), box.max.z - box.min.z + 4);
        if (hit) front = Math.min(front, hit.point.z);
      }
    }
    if (!Number.isFinite(front) || v.type === "jet") front = box.min.z; // (a jet: its nose, high over its gear)
    const L = Math.max(1, box.max.z - front);
    // A ray from out on one side, inward: the first hit at any of the heights,
    // moved out past anything overhanging her (a stub wing, a pod) up to her head.
    const sideHit = (side, z, gy, heights) => {
      const far = Math.max(box.max.x, -box.min.x) + 2;
      const ray = (h) => castFrame(v, V(side * far, gy + h, z), V(-side, 0, 0), far + 0.5);
      for (const h of heights) {
        const hit = ray(h);
        if (!hit) continue;
        for (const hh of [0.2, 0.7, 1.3, 1.75]) {
          const o = ray(hh);
          if (o && side * o.point.x > side * hit.point.x) hit.point.x = o.point.x;
        }
        return hit;
      }
      return null;
    };
    // Each side: lean on it, sit against the front wheel.
    for (const side of [1, -1]) {
      const zLean = front + L * 0.45;
      const gl = groundAt(side * (box.max.x + 0.8), zLean);
      const hit = sideHit(side, zLean, gl, [1.1, 0.9, 1.3, 1.5]);
      if (hit) {
        const local = V(hit.point.x + side * 0.42, gl, zLean);
        if (free(local)) out.push({ name: "lean", local, yawLocal: side > 0 ? -Math.PI / 2 : Math.PI / 2, side });
      }
      const zWheel = front + Math.min(L * 0.2, 1.4);
      const gw = groundAt(side * (box.max.x + 0.8), zWheel);
      const hw = sideHit(side, zWheel, gw, [0.4, 0.6, 0.25, 0.85]);
      if (hw) {
        const local = V(hw.point.x + side * 0.3, gw, zWheel);
        if (free(local)) out.push({ name: "ground", local, yawLocal: side > 0 ? -Math.PI / 2 : Math.PI / 2, side });
      }
    }
    // In front: waving.
    {
      const z = front - 1.6;
      const local = V(0, groundAt(0, z), z);
      if (free(local)) out.push({ name: "wave", local, yawLocal: 0 });
    }
    // On top (a car, a tank; not a rotor, a wing or a saucer): the hood near
    // the front, the windshield a little further back. The lowest of three
    // rays down (not a barrel over the deck).
    if (!["heli", "jet", "ufo", "rocket"].includes(v.type)) {
      for (const [name, k] of [["hood", 0.16], ["windshield", 0.36]]) {
        const z = front + L * k;
        const gy = groundAt(0, z);
        let best = null;
        for (const x of name === "hood" ? [0, -0.26 * W, 0.26 * W] : [0, -0.2 * W, 0.2 * W]) {
          const hit = castFrame(v, V(x, box.max.y + 1, z), V(0, -1, 0), box.max.y - box.min.y + 3);
          if (!hit) continue;
          const h = hit.point.y - gy;
          if (h < 0.35 || h > 3.6) continue;
          if (!best || hit.point.y < best.point.y - 0.15) best = hit;
        }
        if (best) out.push({ name, local: V(best.point.x, best.point.y + 0.02, best.point.z), yawLocal: 0 });
      }
    }
    // (One of each.)
    const seen = new Set();
    return out.filter((a) => (seen.has(a.name) ? false : seen.add(a.name)));
  }

  // The passenger's seat `seat` of v (the point a seated player's feet are at), in the world.
  seatWorld(v, seat, out = new THREE.Vector3()) {
    if (seat === 1 && typeof v.passengerSeatLocal === "function") {
      const l = v.passengerSeatLocal();
      const arr = Array.isArray(l) ? l : l?.isVector3 ? [l.x, l.y, l.z] : null;
      if (arr && arr.every(Number.isFinite)) return toWorld(v, _v.set(arr[0], arr[1], arr[2]), out);
    }
    return passengerSeat(v, Math.max(1, seat), out);
  }

  // The players in v (online the host's seats table, js/net/seats.js; offline this player).
  _occupants(v) {
    const row = this.online && v?.net ? this.mp.seats?.rowOf(v) : null;
    if (row) return (row.p ? 1 : 0) + row.r.length;
    return this.game.vehicles.active === v ? 1 : 0;
  }

  // Her seat in v: the one after the players' (the passengers fill seats 1, 2,
  // ... in the order they got in), 0 when the players fill it. Everyone works
  // it out alike from the seats table: a player getting in moves her back a
  // seat, or out when it is full (they come first).
  freeSeat(v) {
    const n = seatCount(v);
    const k = this._occupants(v);
    return n >= 2 && k < n ? Math.max(1, k) : 0;
  }

  // Into v's passenger seat at once.
  _sitIn(v) {
    if (!v || !v.alive || v.wreck || !this.m) return false;
    const seat = this.freeSeat(v);
    if (!seat) return false;
    this._leaveSeat();
    this.state = "ride";
    this.ride = { v, seat };
    this.pose = "sit";
    this.m.model.rig.setPose("sit", 7);
    this.stats.boarded++;
    this._say("yay");
    this._emote("note");
    this._log(`ride ${v.type}`);
    return true;
  }

  // Into a boat the leader sits in (js/boats.js: a creature rider).
  _sitInBoat(boat) {
    const T = this.transport();
    if (!T || !boat || !this.m || boat.riders.length >= T.seats(boat) || !T._takeMob) return false;
    this._leaveSeat();
    T._takeMob(boat, this.m);
    this.state = "ride";
    this.ride = { boat };
    this.pose = "sit";
    this.m.model.rig.setPose("sit", 7);
    this.stats.boarded++;
    this._say("yay");
    this._log("ride boat");
    return true;
  }

  // Out of any seat she has (the seats table told).
  _leaveSeat() {
    const r = this.ride;
    this.ride = null;
    if (!r) return;
    if (r.boat) {
      const T = this.transport();
      const i = r.boat.riders.findIndex((e) => e.m === this.m?.id);
      if (i >= 0) {
        const e = r.boat.riders[i];
        r.boat.riders.splice(i, 1);
        T?._releaseMob?.(e);
        T?.remote?.ridersChanged?.(r.boat);
      }
    }
  }

  // ---------- Interaction (H, a right click) ----------

  // A player's interaction: catch her (a piggyback), put her into a vehicle,
  // set her down. Returns a word on what happened (or null).
  interact(pid = this.myPid) {
    if (!this.authority) {
      this.sync?.ask("use");
      return "asked";
    }
    const m = this.m;
    if (!m || m.dead) return null;
    if (this.state === "script") return this.scriptUse ? this.scriptUse(pid) : null; // (Round 24)
    const p = this.player(pid);
    if (!p || p.dead) return null;
    if (this.state === "carried") {
      if (this.carrier !== pid) return null;
      const v = this._vehicleNear(p.pos);
      if (v && this._sitIn(v)) {
        this.leader = pid;
        this.carrier = 0;
        this._afterCarry(p);
        this._gesture("hello", 1.2);
        return "seated";
      }
      this._setDown(p);
      return "down";
    }
    if (p.vehicle) return null;
    const d = m.pos.distanceTo(p.pos);
    if (d > CATCH + (this.state === "tag" ? 0.6 : 0)) return null;
    if (this.state === "ride" || this.state === "sit") {
      // (In a seat: out to them.)
      this._leaveSeat();
      this._follow(pid);
      this._say("chirp");
      return "out";
    }
    this._pickUp(pid);
    return "carried";
  }

  _pickUp(pid) {
    const caught = this.state === "tag";
    this._leaveSeat();
    this.state = "carried";
    this.carrier = pid;
    this.leader = pid;
    this.bonded = true;
    this.tag = null;
    this.pose = "piggy";
    this.m.model.rig.setPose("piggy", 9);
    this.stats.caught += caught ? 1 : 0;
    this._say(caught ? "laugh" : "yay");
    this.faceT = 1.6;
    this.face = "happy";
    this._hearts(caught ? 7 : 4);
    this._log(caught ? "caught" : "piggyback");
  }

  _afterCarry() {
    this.face = null;
  }

  _setDown(p) {
    this.carrier = 0;
    const yaw = Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw)); // (their facing, the mob's way)
    const spot = this._spotNear(p.pos, yaw + Math.PI, 1.4, 0.8) || p.pos.clone();
    this.m.pos.copy(spot);
    this.m.vel.set(0, 2, 0);
    this.m.yaw = yaw;
    this._follow(p.pid);
    this._gesture("hop", 0.6);
    this._say("hop");
    this._afterCarry();
    this._log("set down");
  }

  // A vehicle within reach of point p with a passenger's seat free.
  _vehicleNear(p) {
    let best = null;
    let bd = 6;
    for (const v of this.game.vehicles.vehicles) {
      if (!v.alive || v.wreck || v.isEnemyJet || v.npc || seatCount(v) < 2) continue;
      const d = v.hullDistance ? v.hullDistance(p, 8) : v.pos.distanceTo(p) - v.radius;
      if (d < bd && this.freeSeat(v)) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  // ---------- Voice and signs ----------

  _say(kind) {
    const m = this.m;
    if (!m) return;
    const d = m.pos.distanceTo(this.game.player.position);
    this.voice.play(kind, d);
    m.model.rig.mouth = kind === "faint" ? 0.8 : kind === "laugh" || kind === "giggle" ? 0.55 : 0.25;
    this.sync?.event("v", kind);
  }
  _emote(kind) {
    const m = this.m;
    if (!m) return;
    this.fx.emote(kind, this._headPos(new THREE.Vector3()), { follow: () => (this.m ? this._headPos(_v2) : null) });
    this.sync?.event("e", kind);
  }
  _hearts(n = 5) {
    if (!this.m) return;
    this.fx.hearts(this._headPos(new THREE.Vector3()), n);
    this.sync?.event("h", n);
  }
  _gesture(name, dur) {
    if (!this.m) return;
    this.m.model.rig.play(name, dur);
    this.gesture = name;
    this.gestureSeq++;
  }
  _headPos(out) {
    const head = this.m?.model.parts.head;
    if (!head) return out.copy(this.m.pos).add(_up);
    head.getWorldPosition(out);
    out.y += 0.85;
    return out;
  }
  _poof(at, soft = false) {
    const fx = this.game.effects;
    const grey = this._grey || (this._grey = [new THREE.Color(1, 1, 1), new THREE.Color(0.75, 0.78, 0.85)]);
    for (let k = 0; k < (soft ? 8 : 16); k++) {
      fx?.smoke?.spawn({ x: at.x + (Math.random() - 0.5) * 0.7, y: at.y + 0.2 + Math.random() * 1.4, z: at.z + (Math.random() - 0.5) * 0.7, vx: (Math.random() - 0.5) * 1.6, vy: 0.5 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 1.6, life: 0.6 + Math.random() * 0.5, size0: 0.3, size1: 0.85, color0: grey[0], color1: grey[1], alpha: 0.85, drag: 2 });
    }
    const sp = this._spark || (this._spark = [new THREE.Color(2.4, 2.2, 1.6), new THREE.Color(1.2, 0.6, 1.4)]);
    for (let k = 0; k < (soft ? 5 : 12); k++) {
      fx?.glow?.spawn({ x: at.x + (Math.random() - 0.5) * 0.6, y: at.y + 0.5 + Math.random() * 1.2, z: at.z + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * 2.4, vy: 1 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 2.4, life: 0.5 + Math.random() * 0.4, size0: 0.16, size1: 0.04, color0: sp[0], color1: sp[1] });
    }
  }

  // ---------- Every frame ----------

  update(dt, running = true) {
    this.fx.update(dt);
    if (!running || !this.enabled) {
      this._hint(null);
      return;
    }
    this.time += dt;
    try {
      if (this.authority) this._hostUpdate(dt);
      else this._guestUpdate(dt);
    } catch (err) {
      if (!this._errLogged) console.warn("companion:", err);
      this._errLogged = true;
    }
    this._localCarry();
    this._hintUpdate();
  }

  _hostUpdate(dt) {
    let m = this.m;
    if (m && (m.removed || !this.mobs.mobs.includes(m))) {
      if (this.state === "dead") {
        this.m = null;
        this.state = "none";
      } else this._lost();
      m = null;
    }
    if (!m) {
      if (this._comeBackT > 0 && (this._comeBackT -= dt) <= 0) {
        // (Her player went on somewhere new: she comes along.)
        const lead = this.player(this.leader) || this.nearest(this.game.player.position)?.p;
        if (lead && !lead.dead) this.summon(lead.pid);
      }
      this._randomSpawn(dt);
      return;
    }
    // Hurt: a flinch, a squeak.
    if (!m.dead && m.hurtTime < this._hurtSeen) this._onHurt();
    this._hurtSeen = m.hurtTime;
    if (m.dead && this.state !== "dead") this._startDeath();
    if (this.faceT > 0 && (this.faceT -= dt) <= 0) this.face = null;
    // A creature that picked her into a boat with nobody of hers in it: out.
    if (m.rideVehicle && !this.ride?.boat && this.state !== "dead") {
      const T = this.transport();
      const boat = T?.vehicles?.find?.((b) => b.id === m.rideVehicle) || null;
      if (boat) this.ride = { boat };
      this._leaveSeat();
    }
    let act;
    switch (this.state) {
      case "pose": act = this._stPose(dt); break;
      case "follow": act = this._stFollow(dt); break;
      case "board": act = this._stBoard(dt); break;
      case "ride": act = this._stRide(dt); break;
      case "tag": act = this._stTag(dt); break;
      case "carried": act = this._stCarried(dt); break;
      case "sit": act = this._stSit(dt); break;
      case "dead": act = this._stDead(dt); break;
      case "script": act = this.script ? this.script(dt, this) : this._stIdle(dt); break; // (Round 24: a story's own mind, js/ufo-interior-mission.js)
      default: act = this._stIdle(dt);
    }
    this.mobs.preyOut = !!this.m && !this.m.dead; // (js/mobs.js _prey: monsters may go for her)
    if (!this.m) return;
    this.m.noPrey = this.state === "ride" || this.state === "carried";
    this._move(dt, act);
    this._draw(dt, act);
  }

  // Pinned (pos, yaw, q?) or walking ({ go: [x, z], speed, look, face }).
  _move(dt, act) {
    const m = this.m;
    if (act.pin) {
      m.pos.copy(act.pin.pos);
      m.yaw = act.pin.yaw;
      m.vel.set(0, 0, 0);
      m.knock.set(0, 0, 0);
      m.move.set(0, 0);
      m.peakY = null;
      m.onGround = true;
      this._speed = 0;
      return;
    }
    const near = this.nearest(m.pos);
    const dist = near ? near.d : 99;
    const [gx, gz] = act.go || [0, 0];
    const want = this.mobs._go(m, dt, Math.min(dist, 30), gx, gz, act.speed || 0, act.look || null, !!act.face);
    this.mobs._physics(m, dt, want);
    this._speed = m.onGround ? Math.hypot(m.vel.x, m.vel.z) : this._speed;
  }

  // The model: placed (a vehicle's turn for a seat), its pose, the head
  // toward what she looks at, the light where she is.
  _draw(dt, act) {
    const m = this.m;
    const model = m.model;
    const rig = model.rig;
    const root = model.root;
    root.position.copy(m.pos);
    if (act.pin?.q) root.quaternion.copy(act.pin.q);
    else root.rotation.set(0, m.yaw, 0);
    root.scale.setScalar(act.pin?.scale || 1); // (Round 24: a little smaller in a car's seat only)
    if (act.hide !== undefined) root.visible = !act.hide;
    else root.visible = true;
    // Turning (hair lag).
    const turn = angleDiff(m.yaw, this._lastYaw) / Math.max(dt, 1e-3);
    this._lastYaw = m.yaw;
    // The head: toward a point (relative to the body's facing).
    const look = act.lookAt;
    if (look) {
      const fwd = _v.set(0, 0, 1).applyQuaternion(root.quaternion);
      const bodyYaw = Math.atan2(fwd.x, fwd.z);
      const dx = look.x - m.pos.x;
      const dz = look.z - m.pos.z;
      const dy = look.y - (m.pos.y + 1.6);
      rig.look.yaw = clamp(angleDiff(Math.atan2(dx, dz), bodyYaw), -1.05, 1.05);
      rig.look.pitch = clamp(-Math.atan2(dy, Math.max(0.5, Math.hypot(dx, dz))), -0.5, 0.45);
    } else {
      rig.look.yaw *= 0.9;
      rig.look.pitch *= 0.9;
    }
    rig.face = this.face;
    if (rig.pose !== this.pose) rig.setPose(this.pose, act.rate || 6);
    rig.update(dt, { speed: this._speed, turn: clamp(turn, -6, 6), dead: m.dead && this.deathT > 1.1 });
    // Light and the hurt flash (as the creatures: js/mobs.js _place).
    const l = this.game.world.lightAt(m.pos.x, m.pos.y + 1.2, m.pos.z);
    m.light.sky = l.sky;
    m.light.block = l.block;
    const hurt = Math.max(0, 1 - m.hurtTime / 0.3);
    m.light.flash.setRGB(m.dead ? 0.25 : 0.6 * hurt, 0, 0);
  }

  // ---------- The moods ----------

  _lookAtNearest(within = NOTICE) {
    const n = this.nearest(this.m.pos);
    if (!n || n.d > within) return null;
    const at = n.p.vehicle ? n.p.vehicle.pos : n.p.pos;
    return _v2.set(at.x, at.y + 1.55, at.z).clone();
  }

  _stIdle(dt) {
    // (Nothing to do: she looks round and wanders a little.)
    const n = this.nearest(this.m.pos);
    if (n && n.d < 6) this._follow(n.p.pid);
    return { go: [0, 0], speed: 0, lookAt: this._lookAtNearest() };
  }

  // Posing by a vehicle.
  _stPose(dt) {
    const m = this.m;
    const a = this.anchor;
    const v = a?.v;
    if (!v || !v.alive || !this.game.vehicles.vehicles.includes(v)) {
      this.state = "idle";
      return { go: [0, 0], speed: 0 };
    }
    // Somebody drove it off (or is at its controls): she goes too.
    const pilot = this._pilotOf(v);
    if (pilot || v.pos.distanceTo(a.at) > 0.6) {
      this._log("pose left");
      if (pilot) {
        this.leader = pilot;
        if (this._sitIn(v)) return this._stRide(dt);
      }
      this.state = "idle";
      m.pos.y += 0.1;
      return { go: [0, 0], speed: 0 };
    }
    const n = this.nearest(m.pos);
    // A friend getting into another vehicle near by: she goes too.
    if (n && n.p.vehicle && n.p.vehicle !== v && n.d < BOARD_RANGE && this.greeted) {
      this.leader = n.p.pid;
      this.board(n.p.vehicle);
      return { go: [0, 0], speed: 0 };
    }
    // Monsters close: off to her player.
    const foe = this._foeNear(8);
    if (foe) {
      this._say("eep");
      this._emote("bang");
      if (n && n.d < 30) this._follow(n.p.pid);
      else this.state = "idle";
      return { go: [0, 0], speed: 0 };
    }
    // Saying hello to whoever comes near (once a visit).
    if (n && n.d < GREET && !this.greeted) {
      this.greeted = true;
      this.stats.greeted++;
      this._say("hi");
      this._emote(Math.random() < 0.5 ? "heart" : "note");
      this._gesture(a.name === "wave" ? "cheer" : a.name === "windshield" ? "hello" : "hello", 1.8);
      this._log("greet");
    } else if (n && n.d > NOTICE + 6) this.greeted = false;
    // Now and then something small: a tuck of the hair, a stretch, a hop.
    if ((this.idleT -= dt) <= 0) {
      this.idleT = 5 + Math.random() * 8;
      const pick = { lean: ["tuck", "stretch"], hood: ["tuck"], wave: ["hop", "cheer"], ground: ["tuck", "stretch"], windshield: [] }[a.name] || [];
      if (pick.length) this._gesture(pick[Math.floor(Math.random() * pick.length)], 1.4);
      if (Math.random() < 0.3) this._say("hmm");
    }
    // Nobody about for long: she wanders off (to turn up somewhere else).
    this.lonelyT = n && n.d < 60 ? 0 : this.lonelyT + dt;
    if (!this.bonded && this.lonelyT > LONELY) {
      this._removeMob();
      this._log("left");
      return { pin: { pos: v.pos, yaw: 0 }, hide: true };
    }
    const pos = toWorld(v, a.local, new THREE.Vector3());
    const yaw = worldYaw(v, a.yawLocal);
    return { pin: { pos, yaw }, lookAt: this._lookAtNearest(), rate: 4 };
  }

  // Who drives v (a pid), 0 if nobody.
  _pilotOf(v) {
    if (this.online && v.net) return this.mp.seats?.pilotOf(v) || 0;
    return this.game.vehicles.active === v && this.game.vehicles.seat === 0 ? this.myPid : 0;
  }

  // A monster near her (or near her player), or null.
  _foeNear(r = SHY) {
    const m = this.m;
    let best = null;
    let bd = r;
    for (const o of this.mobs.mobs) {
      if (o.dead || !o.spec.hostile || o.spec.projectile || o === m) continue;
      const d = o.pos.distanceTo(m.pos);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  _stFollow(dt) {
    const m = this.m;
    const p = this.player(this.leader) || this.nearest(m.pos)?.p;
    if (!p) return { go: [0, 0], speed: 0 };
    this.leader = p.pid;
    if (p.dead) {
      // (Waiting by where they fell.)
      this.pose = "kneel";
      return { go: [0, 0], speed: 0 };
    }
    // Into the vehicle (or boat) they are in.
    if (p.vehicle && p.vehicle.alive) {
      const d = p.vehicle.pos.distanceTo(m.pos);
      if (d < BOARD_RANGE && this.freeSeat(p.vehicle)) {
        this.board(p.vehicle);
        return { go: [0, 0], speed: 0 };
      }
    }
    if (p.boat && this._sitInBoat(p.boat)) return this._stRide(dt);
    const target = p.vehicle ? p.vehicle.pos : p.pos;
    const dx = target.x - m.pos.x;
    const dz = target.z - m.pos.z;
    const d = Math.hypot(dx, dz);
    // Too far (or flown off): she catches up out of sight.
    if ((d > TELEPORT || Math.abs(target.y - m.pos.y) > 14) && !p.vehicle) {
      const behind = Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw)) + Math.PI;
      const spot = this._spotNear(p.pos, behind, 3);
      if (spot) {
        m.pos.copy(spot);
        m.vel.set(0, 0, 0);
        this._poof(spot, true);
        this._log("caught up");
      }
      return { go: [0, 0], speed: 0 };
    }
    // Monsters about: behind her player, hands up.
    const foe = this._foeNear(SHY);
    this._shyT = foe ? 1.5 : Math.max(0, this._shyT - dt);
    if (foe && !this._shyNoted) {
      this._shyNoted = true;
      this._say("eep");
      this._emote("bang");
      this._log("shy");
    } else if (!foe && this._shyT <= 0) this._shyNoted = false;
    if (this._shyT > 0 && foe) {
      this.pose = "shy";
      // A spot on the far side of the player from the monster.
      const fx = p.pos.x - foe.pos.x;
      const fz = p.pos.z - foe.pos.z;
      const fl = Math.hypot(fx, fz) || 1;
      const sx = p.pos.x + (fx / fl) * 1.5 - m.pos.x;
      const sz = p.pos.z + (fz / fl) * 1.5 - m.pos.z;
      const sd = Math.hypot(sx, sz);
      const look = _v2.set(foe.pos.x, foe.pos.y + 1.4, foe.pos.z).clone();
      if (sd < 0.5) return { go: [0, 0], speed: 0, look, face: true, lookAt: look };
      return { go: [sx / sd, sz / sd], speed: sd > 3 ? 5.4 : 3.2, lookAt: look };
    }
    this.pose = "stand";
    const lookAt = _v2.set(target.x, target.y + 1.55, target.z).clone();
    if (d < FOLLOW_NEAR || (d < FOLLOW_GO && this._speed < 0.3)) {
      // Close: a small gesture now and then.
      if ((this.idleT -= dt) <= 0) {
        this.idleT = 7 + Math.random() * 9;
        const g = ["tuck", "stretch", "hello", "hop"][Math.floor(Math.random() * 4)];
        this._gesture(g, 1.3);
        if (g === "hello" || g === "hop") this._say("chirp");
      }
      return { go: [0, 0], speed: 0, look: lookAt, lookAt };
    }
    const speed = d > FOLLOW_JOG ? 5.0 : 2.6;
    return { go: [dx / d, dz / d], speed, lookAt };
  }

  _stBoard(dt) {
    const m = this.m;
    const v = this.anchor?.v;
    const lead = this.player(this.leader);
    if (!v || !v.alive || !this.game.vehicles.vehicles.includes(v) || (lead && lead.vehicle !== v && !lead.dead && this.boardT > 1 && !this._pilotOf(v))) {
      this._follow(this.leader);
      return { go: [0, 0], speed: 0 };
    }
    this.boardT = (this.boardT || 0) + dt;
    // To the passenger's side, then in.
    const seat = this.seatWorld(v, 1, new THREE.Vector3());
    const dx = seat.x - m.pos.x;
    const dz = seat.z - m.pos.z;
    const d = Math.hypot(dx, dz);
    const reach = Math.max(2.2, (v.hitRadius ?? v.radius ?? 2) * 0.9);
    if (d < reach || this.boardT > 14 || (d < reach * 2 && m.blocked && this.boardT > 3)) {
      if (!this._sitIn(v)) {
        this._follow(this.leader);
        this._say("aww");
      }
      return this.state === "ride" ? this._stRide(dt) : { go: [0, 0], speed: 0 };
    }
    // (The vehicle drove off far: give up, follow.)
    if (d > BOARD_RANGE * 1.5) {
      this._follow(this.leader);
      return { go: [0, 0], speed: 0 };
    }
    return { go: [dx / d, dz / d], speed: d > 6 ? 5.2 : 3, lookAt: _v2.set(seat.x, seat.y + 1, seat.z).clone() };
  }

  _stRide(dt) {
    const m = this.m;
    const r = this.ride;
    if (r?.boat) {
      // (The boat's code seats her: js/boats.js _pinMobs.)
      const lead = this.player(this.leader);
      if (!m.rideVehicle || !lead || lead.boat !== r.boat) {
        this._leaveSeat();
        this._follow(this.leader);
        m.pos.y += 0.3;
        return { go: [0, 0], speed: 0 };
      }
      return { pin: { pos: m.pos.clone(), yaw: m.yaw }, lookAt: this._lookAtNearest() };
    }
    const v = r?.v;
    if (!v || !this.game.vehicles.vehicles.includes(v) || !v.alive) {
      // The vehicle is gone (destroyed: shaken, she climbs out).
      const at = v ? v.pos.clone() : m.pos.clone();
      this.ride = null;
      if (v && !v.alive) {
        const spot = this._spotNear(at, Math.random() * 6, (v.radius || 2) + 1.5) || at;
        m.pos.copy(spot);
        m.invulnerable = 0;
        this.mobs._hurt(m, 6, null, 0);
      }
      this._follow(this.leader);
      return { go: [0, 0], speed: 0 };
    }
    // Her seat: after the players' (full: she makes way).
    const seatNow = this.freeSeat(v);
    if (!seatNow) {
      this._exitVehicle(v);
      this._say("aww");
      return { go: [0, 0], speed: 0 };
    }
    r.seat = seatNow;
    // Her player got out (or never got in and walked off): out with them.
    // (Put in a parked one, she waits there for them, close by.)
    const lead = this.player(this.leader);
    const pilot = this._pilotOf(v);
    const leadIn = !!lead && lead.vehicle === v;
    if (leadIn) r.wasIn = true;
    else if (r.wasIn || !lead || lead.dead || lead.pos.distanceTo(v.pos) > 20 || (pilot && pilot !== this.leader)) {
      this._exitVehicle(v);
      return { go: [0, 0], speed: 0 };
    }
    const cs = v.companionSeat?.(r.seat, this.m.model); // (Round 24: a car's low seat, under its roof)
    const seat = cs ? cs.pos : this.seatWorld(v, r.seat, new THREE.Vector3());
    const q = frameQuat(v, new THREE.Quaternion());
    if (cs) this.pose = cs.pose;
    else seat.add(_v.set(0, SIT_LIFT, 0).applyQuaternion(q));
    const yaw = worldYaw(v, 0);
    const qq = q.clone().multiply(_qY);
    // Fast: whee, a hand up.
    const sp = v.vel ? v.vel.length() : 0;
    if (sp > 22 && (this.idleT -= dt) <= 0) {
      this.idleT = 6 + Math.random() * 8;
      this._gesture("ride", 1.5);
      this._say("wee");
      this.face = "happy";
      this.faceT = 1.5;
    }
    // (Looking about: ahead, the driver now and then.)
    const ahead = _v2.set(0, 0, -20).applyQuaternion(q).add(seat).clone();
    return { pin: { pos: seat, yaw, q: cs ? cs.q.multiply(_qY) : qq, scale: cs?.scale }, lookAt: ahead };
  }

  // Out of v beside it (on the ground), then after her player.
  _exitVehicle(v) {
    const m = this.m;
    this._leaveSeat();
    const box = v.root ? frameBox(v) : null;
    const side = box ? box.min.x - 0.8 : -(v.radius || 2) - 0.8;
    const w = toWorld(v, _v.set(side, 0, box ? (box.min.z + box.max.z) / 2 : 0), new THREE.Vector3());
    const ground = this.game.vehicles.groundBelow(w.x, v.pos.y + 1, w.z);
    let spot = null;
    if (Math.abs(ground - (v.pos.y - (v.bottom || 0))) < 6) spot = new THREE.Vector3(w.x, ground, w.z);
    else spot = this.game.vehicles.safeExit?.(v) || null;
    if (spot) m.pos.copy(spot);
    m.vel.set(0, 0, 0);
    this._follow(this.leader || this.nearest(m.pos)?.p.pid || this.myPid);
    this._log("out");
  }

  _stCarried(dt) {
    const m = this.m;
    const p = this.player(this.carrier);
    if (!p || p.dead) {
      if (p) this._setDown(p);
      else this._follow(this.leader);
      return { go: [0, 0], speed: 0 };
    }
    // Carried into a vehicle: she takes the seat beside them.
    if (p.vehicle) {
      this.carrier = 0;
      this.leader = p.pid;
      if (!this._sitIn(p.vehicle)) {
        this._exitVehicle(p.vehicle);
        return { go: [0, 0], speed: 0 };
      }
      return this._stRide(dt);
    }
    if ((this.idleT -= dt) <= 0) {
      this.idleT = 6 + Math.random() * 7;
      if (Math.random() < 0.5) {
        this._say("giggle");
        this._emote(Math.random() < 0.5 ? "note" : "heart");
      } else this._gesture("ride", 1.3);
    }
    const frame = this.carrierFrame(p, new THREE.Vector3(), new THREE.Quaternion());
    const yaw = Math.atan2(_v.set(0, 0, 1).applyQuaternion(frame.q).x, _v.z);
    return { pin: { pos: frame.pos, yaw, q: frame.q }, hide: frame.hide, lookAt: null };
  }

  // Where she rides on player p's back: { pos, q, hide } (on the body of their
  // drawn figure when there is one, else from their position and facing).
  carrierFrame(p, pos, q) {
    const av = p.avatar;
    const body = av?.model?.parts?.body;
    const shown = av?.root?.visible;
    if (body && shown) {
      body.updateWorldMatrix(true, false);
      body.getWorldQuaternion(q);
      pos.set(0.12, 0.22, -0.31).applyMatrix4(body.matrixWorld); // (her head over their left shoulder)
      return { pos, q, hide: false };
    }
    const yaw = (p.yaw ?? 0) + Math.PI;
    q.setFromAxisAngle(_up, yaw);
    pos.set(0.12, 0.97, -0.31).applyQuaternion(q).add(p.pos);
    // (This player's own back in first person: not drawn, it would fill the view.)
    return { pos, q, hide: !!p.local };
  }

  _stSit(dt) {
    const a = this.anchor;
    if ((this.idleT -= dt) <= 0) {
      this.idleT = 8 + Math.random() * 8;
      if (Math.random() < 0.5) this._gesture("tuck", 1.3);
    }
    return { pin: { pos: a.pos, yaw: a.yaw }, lookAt: this._lookAtNearest() };
  }

  // The forest game.
  _stTag(dt) {
    const m = this.m;
    const T = this.tag;
    const n = this.nearest(m.pos, (p) => !p.vehicle);
    const lookAt = n ? _v2.set(n.p.pos.x, n.p.pos.y + 1.55, n.p.pos.z).clone() : null;
    if (!n) return { go: [0, 0], speed: 0 };
    const d = n.d;
    if (!T.seen) {
      // Wandering, until she sees someone.
      this.lonelyT = d < 60 ? 0 : this.lonelyT + dt;
      if (this.lonelyT > LONELY && !this.bonded) {
        this._removeMob();
        return { go: [0, 0], speed: 0 };
      }
      if (d < TAG_SEE && this._sees(n.p.pos)) {
        T.seen = 1;
        T.pauseT = 1.4;
        this.leader = n.p.pid;
        this._say("laugh");
        this._emote("notes");
        this._gesture("cheer", 1.3);
        this.face = "happy";
        this.faceT = 1.4;
        this._log("tag seen");
        return { go: [0, 0], speed: 0, look: lookAt, face: true, lookAt };
      }
      if ((T.runT -= dt) <= 0) {
        T.runT = 3 + Math.random() * 4;
        T.heading = Math.random() < 0.5 ? null : Math.random() * Math.PI * 2;
      }
      return T.heading === null ? { go: [0, 0], speed: 0, lookAt: d < NOTICE ? lookAt : null } : { go: [Math.sin(T.heading), Math.cos(T.heading)], speed: 1.6 };
    }
    // Seen: keep ahead of them, laughing.
    const dx = m.pos.x - n.p.pos.x;
    const dz = m.pos.z - n.p.pos.z;
    const away = Math.atan2(dx, dz);
    if (d > 70) {
      T.lostT += dt;
      if (T.lostT > 30) T.seen = 0;
    } else T.lostT = 0;
    if (T.pauseT > 0) {
      T.pauseT -= dt;
      return { go: [0, 0], speed: 0, look: lookAt, face: true, lookAt };
    }
    // Giggles and signs now and then.
    if ((T.giggleT -= dt) <= 0) {
      T.giggleT = 2.5 + Math.random() * 3;
      this._say(Math.random() < 0.6 ? "giggle" : "laugh");
      this._emote(Math.random() < 0.55 ? "heart" : "note");
      this.face = "happy";
      this.faceT = 1;
    }
    if (d > TAG_KEEP + 7) {
      // Far ahead: she turns and waves (come on!).
      if (!T.waved) {
        T.waved = true;
        this._gesture("hello", 1.4);
        this._say("chirp");
      }
      return { go: [0, 0], speed: 0, look: lookAt, face: true, lookAt };
    }
    T.waved = false;
    // A new line now and then, darting to the side, round a tree when there is one.
    if ((T.runT -= dt) <= 0 || T.heading === null) {
      T.runT = 0.8 + Math.random() * 0.9;
      const side = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.75);
      T.heading = away + side;
      const tree = this._treeToward(m.pos, T.heading);
      if (tree) {
        // (Past the trunk on its far side: she darts round it.)
        const tx = tree.x + 0.5 - m.pos.x;
        const tz = tree.z + 0.5 - m.pos.z;
        const ta = Math.atan2(tx, tz);
        T.heading = ta + (angleDiff(T.heading, ta) > 0 ? 0.55 : -0.55);
        T.tree = tree;
      }
    }
    // Hemmed in: another way.
    if (m.blocked) T.stuckT += dt;
    else T.stuckT = 0;
    if (T.stuckT > 0.5) {
      T.stuckT = 0;
      T.heading = away + (Math.random() < 0.5 ? 1.6 : -1.6);
      T.runT = 1;
    }
    const close = d < 3.6;
    if (close) {
      // (Laughing too much to run fast: she can be caught.)
      this._gesture("giggle", 0.6);
    }
    const speed = close ? 3.4 : d < TAG_KEEP ? 5.4 : 3.6;
    return { go: [Math.sin(T.heading), Math.cos(T.heading)], speed, lookAt: close ? lookAt : null };
  }

  // A tree trunk a few blocks ahead along heading a, or null.
  _treeToward(pos, a) {
    const w = this.game.world;
    for (let d = 2; d <= 6; d++) {
      for (const s of [0, -1, 1]) {
        const x = Math.floor(pos.x + Math.sin(a) * d + Math.cos(a) * s);
        const z = Math.floor(pos.z + Math.cos(a) * d - Math.sin(a) * s);
        const y = Math.floor(pos.y + 0.5);
        if (IS_LOG[w.getBlock(x, y, z)] || IS_LOG[w.getBlock(x, y + 1, z)]) return { x, z };
      }
    }
    return null;
  }

  _sees(at) {
    const m = this.m;
    const w = this.game.world;
    const a = _v.set(m.pos.x, m.pos.y + 1.6, m.pos.z);
    const dx = at.x - a.x;
    const dy = at.y + 1.6 - a.y;
    const dz = at.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    for (let t = 1; t < len; t += 0.7) {
      const k = t / len;
      const id = w.getBlock(Math.floor(a.x + dx * k), Math.floor(a.y + dy * k), Math.floor(a.z + dz * k));
      if (IS_SOLID[id] && !IS_LOG[id]) return false;
    }
    return true;
  }

  // ---------- Hurt and the faint ----------

  _onHurt() {
    const m = this.m;
    this._gesture("flinch", 0.4);
    this.face = "squeeze";
    this.faceT = 0.55;
    this._say(Math.random() < 0.5 ? "eep" : "ouch");
    this._log("hurt");
    // Hit while posing or playing: up, and off to her player.
    if (this.state === "pose" || this.state === "tag" || this.state === "sit") {
      const n = this.nearest(m.pos);
      if (n && n.d < 40) this._follow(n.p.pid);
      else this.state = "idle";
      this.tag = null;
    }
  }

  _startDeath() {
    const m = this.m;
    this._leaveSeat();
    if (this.state === "carried" || this.state === "ride") {
      // (Down beside where she was.)
      const spot = this._spotNear(m.pos, m.yaw, 1.2) || m.pos;
      m.pos.copy(spot);
    }
    this.state = "dead";
    this.carrier = 0;
    this.deathT = 0;
    this.pose = "swoon";
    m.model.rig.setPose("swoon", 5);
    m.model.rig.gesture = null;
    this.face = "squeeze";
    this.faceT = 0.8;
    this._say("faint");
    this.stats.fainted++;
    this.bonded = false;
    this.respawnAt = this.time + RESPAWN[0] + Math.random() * (RESPAWN[1] - RESPAWN[0]);
    this._log("faint");
    // (Not taken out by the mob code meanwhile: js/mobs.js leaves a self-run creature be.)
    m.deathTime = -10;
  }

  _stDead(dt) {
    const m = this.m;
    this.deathT += dt;
    if (this.deathT > 0.75 && this.pose !== "faint") {
      this.pose = "faint";
      m.model.rig.setPose("faint", 3.2);
      this._log("swooned");
    }
    if (this.deathT > 2.8) {
      // A poof, and she is gone (she comes back later, somewhere else).
      this._poof(m.pos);
      this._emote("sparkle");
      const i = this.mobs.mobs.indexOf(m);
      if (i >= 0) this.mobs._die(i);
      this.m = null;
      this.state = "none";
      this._log("poof");
      return { pin: { pos: m.pos, yaw: m.yaw } };
    }
    // (Falling where she stands: gravity while she sinks down.)
    const want = { x: 0, z: 0, speed: 0, jump: false };
    this.mobs._physics(m, dt, want);
    return { pin: { pos: m.pos.clone(), yaw: m.yaw } };
  }

  // ---------- Turning up by herself ----------

  _randomSpawn(dt) {
    if (!this.randomSpawns || this.time < this.respawnAt) return;
    if ((this.spawnT -= dt) > 0) return;
    this.spawnT = SPAWN_CHECK;
    const g = this.game;
    if (g.gameState === "start" || g.world.dim && g.world.dim !== "overworld") return;
    if (g.canyonRun || this.mobs.puppets) return;
    const night = (g.sky?.daylight ?? 1) < 0.3;
    // By a parked vehicle (mostly cars).
    const cands = [];
    for (const v of g.vehicles.vehicles) {
      if (!v.alive || v.wreck || v.occupied || v.isEnemyJet || v.npc || !v.root || v.puppet && this._pilotOf(v)) continue;
      if ((v.vel?.length?.() ?? 0) > 0.2 || v.airborne) continue;
      const n = this.nearest(v.pos);
      if (!n || n.d < 22 || n.d > 110) continue;
      cands.push([v, v.type === "car" ? 6 : 1]);
    }
    if (cands.length) {
      let r = Math.random() * cands.reduce((s, c) => s + c[1], 0);
      let pick = cands[0][0];
      for (const [v, w] of cands) if ((r -= w) <= 0) {
        pick = v;
        break;
      }
      const chance = (pick.type === "car" ? 0.4 : 0.08) * (night ? 0.5 : 1);
      if (Math.random() < chance && this.spawnNearVehicle(pick)) {
        this.greeted = false;
        return;
      }
    }
    // In a forest.
    const p = g.player.position;
    const b = g.world.terrain?.biomeAt?.(Math.floor(p.x), Math.floor(p.z));
    const forest = b === BIOME.FOREST || b === BIOME.BIRCH_FOREST || b === BIOME.DARK_FOREST || b === BIOME.TAIGA || b === BIOME.JUNGLE;
    if (forest && !g.vehicles.active && Math.random() < 0.07 * (night ? 0.4 : 1)) this.spawnInForest();
  }

  // ---------- A guest: the host's states ----------

  _guestUpdate(dt) {
    const st = this.net;
    let m = null;
    if (st?.id) m = this.mp.entities?.mobById?.get(st.id) || null;
    if (!m || m.removed) {
      this.m = null;
      return;
    }
    if (this.m !== m) {
      this.m = m;
      m.model.driven = true;
      this._hurtSeen = m.hurtTime;
      this.deathT = 0;
    }
    if (m.dead) {
      this.deathT += dt;
      this.pose = this.deathT > 0.75 ? "faint" : "swoon";
    } else this.pose = st.p || "stand";
    this.state = st.s || "follow";
    this.face = st.f || null;
    this.carrier = st.c || 0;
    if (st.gs !== this._gSeen) {
      this._gSeen = st.gs;
      if (st.g) m.model.rig.play(st.g, 1.4);
    }
    if (!m.dead && m.hurtTime < this._hurtSeen) {
      m.model.rig.play("flinch", 0.4);
      this.face = "squeeze";
    }
    this._hurtSeen = m.hurtTime;
    // Speed from the drawn movement.
    const last = this._lastPos || (this._lastPos = m.pos.clone());
    const sp = Math.hypot(m.pos.x - last.x, m.pos.z - last.z) / Math.max(dt, 1e-3);
    last.copy(m.pos);
    this._speed += (Math.min(8, sp) - this._speed) * Math.min(1, dt * 6);
    let act = { pin: null };
    if (this.state === "ride" && st.n) {
      const v = this.mp.vehicles?.byNid?.(st.n);
      if (v && this.game.vehicles.vehicles.includes(v)) {
        const cs = v.companionSeat?.(st.se || 1, this.m.model); // (Round 24)
        const seat = cs ? cs.pos : this.seatWorld(v, st.se || 1, new THREE.Vector3());
        const q = frameQuat(v, new THREE.Quaternion());
        if (!cs) seat.add(_v.set(0, SIT_LIFT, 0).applyQuaternion(q));
        else this.pose = cs.pose;
        act = { pin: { pos: seat, yaw: worldYaw(v, 0), q: cs ? cs.q.multiply(_qY) : q.clone().multiply(_qY), scale: cs?.scale } };
        this._speed = 0;
      }
    } else if (this.state === "carried" && this.carrier) {
      const p = this.carrier === this.myPid ? { local: true, pos: this.game.player.position, yaw: this.game.player.yaw, avatar: this.game.avatar } : (() => {
        const r = this.mp.players.get(this.carrier);
        return r ? { local: false, pos: r.livePos, yaw: r.yaw ?? 0, avatar: r.avatar } : null;
      })();
      if (p) {
        const f = this.carrierFrame(p, new THREE.Vector3(), new THREE.Quaternion());
        act = { pin: { pos: f.pos, yaw: 0, q: f.q }, hide: f.hide };
        this._speed = 0;
      }
    }
    if (act.pin) {
      m.pos.copy(act.pin.pos);
      m.model.root.position.copy(act.pin.pos);
    }
    const look = Array.isArray(st.l) ? _v2.set(st.l[0], st.l[1], st.l[2]).clone() : null;
    act.lookAt = look;
    if (!act.pin) {
      // (Placed by the mob code from the host's states.)
      act.pin = null;
      m.model.root.rotation.set(0, m.yaw, 0);
    }
    this._drawGuest(dt, act);
    if (this.faceT > 0) this.faceT -= dt;
  }

  _drawGuest(dt, act) {
    const m = this.m;
    const model = m.model;
    const rig = model.rig;
    if (act.pin?.q) model.root.quaternion.copy(act.pin.q);
    model.root.scale.setScalar(act.pin?.scale || 1); // (Round 24)
    model.root.visible = act.hide === undefined ? true : !act.hide;
    if (act.lookAt) {
      const fwd = _v.set(0, 0, 1).applyQuaternion(model.root.quaternion);
      const bodyYaw = Math.atan2(fwd.x, fwd.z);
      const dx = act.lookAt.x - m.pos.x;
      const dz = act.lookAt.z - m.pos.z;
      rig.look.yaw = clamp(angleDiff(Math.atan2(dx, dz), bodyYaw), -1.05, 1.05);
      rig.look.pitch = clamp(-Math.atan2(act.lookAt.y - (m.pos.y + 1.6), Math.max(0.5, Math.hypot(dx, dz))), -0.5, 0.45);
    }
    rig.face = this.face;
    if (rig.pose !== this.pose) rig.setPose(this.pose, this.pose === "faint" ? 3.2 : 6);
    rig.update(dt, { speed: this._speed, dead: m.dead && this.deathT > 1.1 });
  }

  // A guest: an event of the host's (her voice, a sign).
  onNetEvent(kind, arg) {
    const m = this.m;
    if (!m) return;
    if (kind === "v") {
      this.voice.play(String(arg), m.pos.distanceTo(this.game.player.position));
      m.model.rig.mouth = 0.3;
    } else if (kind === "e") this.fx.emote(String(arg), this._headPos(new THREE.Vector3()), { follow: () => (this.m ? this._headPos(_v2) : null) });
    else if (kind === "h") this.fx.hearts(this._headPos(new THREE.Vector3()), Math.min(10, arg | 0));
  }

  // The host's state for the guests (js/net/companion.js).
  netState() {
    const m = this.m;
    if (!m) return { id: 0 };
    const look = this._lookAtNearest(NOTICE);
    return {
      id: m.id,
      s: this.state,
      p: this.pose,
      f: this.face || 0,
      g: this.gesture || 0,
      gs: this.gestureSeq,
      n: this.ride?.v?.net?.nid || 0,
      se: this.ride?.seat || 0,
      c: this.carrier || 0,
      l: look ? [Math.round(look.x * 10) / 10, Math.round(look.y * 10) / 10, Math.round(look.z * 10) / 10] : 0,
    };
  }

  // ---------- This player ----------

  // Carrying her slows this player a little.
  _localCarry() {
    const me = this.myPid;
    const carrying = !!this.m && this.state === "carried" && this.carrier === me;
    const mul = carrying ? 0.86 : 1;
    if (mul !== this._carryMul) {
      this._carryMul = mul;
      this.game.player.carryMul = mul;
    }
  }

  // The "H" hint on screen.
  _hintUpdate() {
    const m = this.m;
    const g = this.game;
    if (!m || m.dead || g.gameState !== "playing") return this._hint(null);
    if (this.state === "script") return this._hint(this.scriptHint ? this.scriptHint() : null); // (Round 24)
    const me = this.myPid;
    if (this.state === "carried" && this.carrier === me) {
      const v = this._vehicleNear(g.player.position);
      return this._hint(v ? `H: ${COMPANION_NAME} into the ${v.name || "vehicle"}` : `H: put ${COMPANION_NAME} down`);
    }
    if (g.vehicles.active) return this._hint(null);
    const d = m.pos.distanceTo(g.player.position);
    if (d > CATCH) return this._hint(null);
    if (this.state === "ride" || this.state === "sit") return this._hint(`H: ${COMPANION_NAME}, come along`);
    if (this.state === "carried") return this._hint(null);
    return this._hint(this.state === "tag" ? `H: caught you! (a piggyback)` : `H: piggyback ride`);
  }

  _hint(text) {
    if (typeof document === "undefined") return;
    if (document.body.classList.contains("hud-off")) text = null; // (the HUD hidden: F1)
    if (!this._hintEl) {
      if (!text) return;
      const el = document.createElement("div");
      el.id = "companion-hint";
      el.style.cssText = "position:fixed;left:50%;bottom:24%;transform:translateX(-50%);padding:4px 12px;border-radius:6px;background:rgba(0,0,0,0.45);color:#ffe3f0;font:600 15px/1.3 system-ui,sans-serif;text-shadow:0 1px 2px #000;pointer-events:none;z-index:30;";
      document.body.appendChild(el);
      this._hintEl = el;
    }
    const el = this._hintEl;
    if (!text) {
      if (el.style.display !== "none") el.style.display = "none";
      return;
    }
    if (el.textContent !== text) el.textContent = text;
    if (el.style.display !== "block") el.style.display = "block";
  }

  // The H key, or a right click on her.
  requestInteract() {
    return this.interact(this.myPid);
  }

  // Tests: a snapshot.
  info() {
    const m = this.m;
    const rig = m?.model.rig;
    return {
      exists: !!m,
      state: this.state,
      pose: this.pose,
      rigPose: rig?.pose ?? null,
      gesture: rig?.gestureName ?? null,
      face: this.face,
      pos: m ? [m.pos.x, m.pos.y, m.pos.z] : null,
      yaw: m?.yaw ?? null,
      health: m?.health ?? 0,
      dead: !!m?.dead,
      id: m?.id ?? 0,
      ride: this.ride ? { type: this.ride.v?.type ?? "boat", seat: this.ride.seat ?? 0, nid: this.ride.v?.net?.nid ?? null } : null,
      carrier: this.carrier,
      leader: this.leader,
      tag: this.tag ? { seen: this.tag.seen } : null,
      anchor: this.anchor?.name ?? null,
      visible: !!m?.model.root.visible,
      speed: this._speed,
      stats: { ...this.stats },
      events: this.events.slice(-20),
      voice: this.voice.played.slice(-10),
      emotes: this.fx.shown.slice(-10),
      carryMul: this.game.player.carryMul ?? 1,
    };
  }
}

// ---------- Setting it up (main.js) ----------

// The companion for the game: the H key, a right click on her, the Creative
// call-in button, the setting, and online her module. Returns the Companion.
export function installCompanion(game, { mp = null, transport = () => null, interaction = null, settings = null, settingsPanel = null } = {}) {
  const c = new Companion(game, { transport, mp });
  c.randomSpawns = settings?.companion?.spawns !== false;
  settingsPanel?.on?.("companion.spawns", (v) => (c.randomSpawns = v !== false));
  // H: the interact key (catch her, a piggyback, into a vehicle, set her down).
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyH" || e.repeat || game.gameState !== "playing") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    c.requestInteract();
  });
  // A right click on her: the same.
  if (interaction) {
    const prev = interaction.onUseMob;
    interaction.onUseMob = (mob, stack) => (mob?.kind === COMPANION_KIND ? !!c.requestInteract() || true : prev ? prev(mob, stack) : false);
  }
  // Creative's call-in (the pause menu's grid).
  const grid = typeof document !== "undefined" ? document.querySelector("#pause-callins .callin-grid") : null;
  if (grid && !grid.querySelector("[data-companion]")) {
    const b = document.createElement("button");
    b.className = "btn";
    b.type = "button";
    b.dataset.companion = "1";
    b.title = `${COMPANION_NAME}: a friend who follows you, rides along and plays (H: piggyback)`;
    b.textContent = COMPANION_NAME;
    b.addEventListener("click", () => {
      if (!game.player.creative || game.player.dead) return;
      if (c.summon()) {
        game.toast?.(`${COMPANION_NAME} is here! (H: piggyback; she rides along in your vehicles)`, 3.5);
        game.requestLock?.();
      }
    });
    grid.appendChild(b);
  }
  return c;
}
