// (Round 24) "Protect Nori": the mission side of the swallowed-by-a-UFO level
// (js/ufo-interior.js runs the story, js/ufo-interior-crew.js the aliens):
//   NoriEscort   Nori (js/companion.js, driven through its `escort` hook): she
//                wakes on the next table, then keeps close to the player,
//                ducks behind cover from the aliens that can see her (crates,
//                the player's far side), glides across the gravity hall's
//                gaps on its field, steps off the bridge's live grid, barks;
//                her hits and her health for the bar; the medkits (H by her).
//   NoriTarget   what the aliens aim at when they go for her: the parts of a
//                player that js/mobs.js and js/alien-races.js read (position,
//                velocity, eyes, damage), so every race's real weapon and
//                move works on her.
//   Pickups      health (the player), medkits (for Nori), ammo cells.
//   Loadout      the ship's weapons on loan (back at the end; nothing of the
//                player's own is lost): the Lab Zapper (a laser blaster) at
//                the wake-up, and in the locker the ZAP-O-MATIC 3000 (the
//                laser minigun) and the Splatter-Zapper (a laser shotgun:
//                shells, a pump, a reload; R reloads it).
//   GridHazard   the bridge's defence grid in the boss fight: a sector of
//                the floor glows, then discharges (jump or get off it).
import * as THREE from "three";
import { FY, HALL, GRID, gridSector, roomAt, COVER_POINTS } from "./ufo-interior-level.js";
import { ITEM } from "./content/base.js";
import { makeStack } from "./inventory.js";
import { IS_SOLID } from "./blocks.js";
import { Companion } from "./companion.js";

export const NORI_HP = 40; // (the player has 20)
export const MEDKIT_HEAL = 20;
export const MEDKIT_MAX = 3;
export const HEALTH_PACK = 8; // a health pickup, for the player
export const SHELLS = { mag: 6, start: 24, max: 60, cell: 12, reload: 1.5, pellets: 9, damage: 4, gap: 0.7, spread: 0.065, range: 42 };
export const OVERCHARGE = 6; // seconds of a cool raygun after an ammo cell
export const GRID_DMG = 6;
export const LOAN = { lab: "Lab Zapper (ship's)", ray: "ZAP-O-MATIC 3000 (ship's)", scatter: "Splatter-Zapper (ship's)" };
const LOAN_NAMES = new Set(Object.values(LOAN));
export const isLoan = (s) => !!s && LOAN_NAMES.has(s.tag?.name);

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (l) => l[Math.floor(Math.random() * l.length)];

const NORI_LINES = {
  wake: ["Mmh... where are we? Is that a COW in a jar?!", "Ugh... my head. Wait. Are those ALIENS?"],
  tray: ["Here! I swiped this off their tray. Zap them, I'll stay behind you!"],
  hurt: ["Ow! They're shooting at ME!", "Eek! Cover, cover!", "Hey! That stings!", "Ouch! Help!", "They're aiming at me!"],
  low: ["I'm hurt... I need a medkit!", "I can't take much more of this!", "Help... I'm not doing so well!"],
  healed: ["Thank you! Good as new!", "Much better! Let's go!", "Phew. Thanks!"],
  sniper: ["A sniper! Watch out!", "That tall one's aiming at me!"],
  glide: ["Wheee! The field holds me!", "Coming! I'll float over!"],
  grid: ["The floor! Get off the glow!"],
  clear: ["We did it! Keep going!", "That's all of them... I think.", "Okay. Okay! Onward!"],
  boss: ["That's the captain! Be careful!"],
  rescued: ["Phew! I thought I'd float down there forever."],
};

// ---------- What the aliens aim at when they go for her ----------

export class NoriTarget {
  constructor(esc) {
    this.esc = esc;
    this._pos = new THREE.Vector3();
    this._vel = new THREE.Vector3();
    this.vehicle = null;
    this.creative = false;
    this.gone = false;
    this.isNori = true;
  }
  get m() {
    return this.esc.m;
  }
  get dead() {
    const m = this.m;
    return !m || m.dead || !this.esc.alive;
  }
  get position() {
    const m = this.m;
    return m ? this._pos.copy(m.pos) : this._pos;
  }
  get velocity() {
    const m = this.m;
    return m ? this._vel.copy(m.vel) : this._vel.set(0, 0, 0);
  }
  get onGround() {
    return !!this.m?.onGround;
  }
  getEyePosition() {
    const m = this.m;
    if (!m) return this._pos.clone();
    return new THREE.Vector3(m.pos.x, m.pos.y + (this.esc.crouched ? 1.15 : 1.55), m.pos.z);
  }
  getForwardVector() {
    const y = this.m?.yaw ?? 0;
    return new THREE.Vector3(Math.sin(y), 0, Math.cos(y));
  }
  effectLevel() {
    return 0;
  }
  // A blow (a Juggernaut's charge): on her.
  damage(amount, cause, opts = {}) {
    return this.esc.hurt(amount, cause, opts.from);
  }
  applyImpulse(v) {
    const m = this.m;
    if (!m) return;
    m.knock.x += v.x * 0.5;
    m.knock.z += v.z * 0.5;
  }
}

// ---------- Nori ----------

export class NoriEscort {
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.c = null;
    this.own = null; // (online as a guest: a level-local Nori, the host runs the shared one)
    this.target = new NoriTarget(this);
    this.mode = "none"; // sit | follow | glide | hold
    this.goal = null;
    this.goalT = 0;
    this.threats = [];
    this.threatT = 0;
    this.glide = null;
    this.crouched = false;
    this.lastHp = NORI_HP;
    this.sayT = 0;
    this.lowSaid = false;
    this.regenT = 0;
    this.stuckT = 0;
    this.lastPos = new THREE.Vector3();
    this.gapCache = { t: -1, v: false };
    this.stats = { damage: 0, hits: 0, healed: 0, glides: 0, covers: 0, rescues: 0, downs: 0 };
  }

  get m() {
    const m = this.c?.m;
    return m && !m.removed ? m : null;
  }
  get alive() {
    const m = this.m;
    return !!m && !m.dead && this.c.state === "script";
  }
  get hp() {
    return this.m ? Math.max(0, this.m.health) : 0;
  }
  get maxHp() {
    return this.m?.maxHealth || NORI_HP;
  }

  _companion() {
    const g = this.game.companion;
    if (g && g.authority && g.enabled !== false) return g;
    if (!this.own) {
      this.own = new Companion(this.game, { mp: null });
      this.own.randomSpawns = false;
    }
    return this.own;
  }

  // Puts her at `at` (on a table, sitting; else standing), at full health, the level's.
  place(at, { sit = false, yaw = -Math.PI / 2 } = {}) {
    const c = this._companion();
    this.c = c;
    if (!c) return false;
    const pos = new THREE.Vector3(at.x, at.y, at.z);
    try {
      if (!c.sitAt(pos, yaw)) return false;
    } catch (err) {
      console.warn("MINECLAUDE: Nori couldn't come along", err);
      return false;
    }
    const m = c.m;
    if (!m) return false;
    m.maxHealth = m.health = NORI_HP;
    m.friendly = true; // (js/mobs.js: the player's shots pass her by)
    m.persist = true;
    m.ufoNori = true;
    m.invulnerable = 0;
    m.vel.set(0, 0, 0);
    m.knock.set(0, 0, 0);
    this.lastHp = NORI_HP;
    this.lowSaid = false;
    this.glide = null;
    this.goal = null;
    this.threats = [];
    this.mode = sit ? "sit" : "follow";
    this.sitPos = pos.clone();
    this.sitYaw = yaw;
    m.yaw = yaw;
    c.escort((dt, cc) => this._script(dt, cc), { use: (pid) => this.level.useMedkit(pid), hint: () => this._hint() });
    c.pose = sit ? "sit" : "stand";
    m.model?.rig?.setPose?.(c.pose, 8);
    return true;
  }

  // Off the table: on her feet, with the player.
  standUp() {
    const m = this.m;
    if (!m || this.mode !== "sit") return;
    this.mode = "follow";
    m.pos.set(this.sitPos.x + 1.6, FY, this.sitPos.z + 0.4);
    m.vel.set(0, 2.5, 0);
    this.c._gesture?.("hop", 0.7);
    this.c.pose = "stand";
  }

  // Back to her ordinary self (the level is over).
  release() {
    const c = this.c;
    if (!c) return;
    if (c.m) {
      c.m.friendly = false;
      c.m.ufoNori = false;
      if (!c.m.dead) c.m.maxHealth = c.m.health = 20; // (her ordinary health again, whole)
    }
    c.release?.();
    if (this.own) {
      this.own._removeMob?.();
      this.own._hint?.(null);
      this.own = null;
    }
    this.c = null;
    this.mode = "none";
  }

  // A hit (a blow through NoriTarget; bolts and blasts reach her as a creature).
  hurt(amount, cause, from) {
    const m = this.m;
    if (!m || m.dead) return false;
    m.invulnerable = 0;
    const dir = from ? { x: m.pos.x - from.x, z: m.pos.z - from.z } : null;
    if (dir) {
      const l = Math.hypot(dir.x, dir.z) || 1;
      dir.x /= l;
      dir.z /= l;
    }
    return this.game.mobs._hurt(m, amount, dir, dir ? 2 : 0, false);
  }

  heal(n) {
    const m = this.m;
    if (!m || m.dead) return 0;
    const before = m.health;
    m.health = Math.min(m.maxHealth, m.health + n);
    this.lastHp = m.health;
    this.stats.healed += m.health - before;
    if (m.health > m.maxHealth * 0.45) this.lowSaid = false;
    return m.health - before;
  }

  say(kind, force = false) {
    if (!force && this.sayT > 0) return;
    const m = this.m;
    if (!m) return;
    this.sayT = 5 + Math.random() * 3;
    this.level.say(m, pick(NORI_LINES[kind] || [kind]), { who: "Nori", nori: true });
    this.c?._say?.(kind === "hurt" || kind === "sniper" || kind === "low" ? "eep" : "chirp");
  }

  _hint() {
    const m = this.m;
    const P = this.level.player.position;
    if (!m || m.dead || m.pos.distanceTo(P) > 3.6 || m.health >= m.maxHealth) return null;
    return this.level.medkits > 0 ? `H: patch Nori up (medkit, ${this.level.medkits} left)` : "Nori is hurt: find a medkit";
  }

  // ---------- Every frame (js/companion.js calls it: her "script" mood) ----------

  _script(dt, c) {
    const m = c.m;
    const lv = this.level;
    const p = lv.player;
    const P = p.position;
    this.sayT -= dt;
    this.threatT -= dt;
    this.goalT -= dt;
    // Her hits.
    if (m.health < this.lastHp - 1e-6) {
      const d = this.lastHp - m.health;
      this.stats.damage += d;
      this.stats.hits++;
      lv.onNoriHurt?.(d);
      if (m.health > 0) {
        if (m.health < m.maxHealth * 0.4 && !this.lowSaid) {
          this.lowSaid = true;
          this.say("low", true);
        } else this.say("hurt");
      }
      this.goalT = Math.min(this.goalT, 0.1);
    }
    this.lastHp = m.health;
    if (!m.dead && m.health > 0 && !lv.inCombat?.() && m.health < m.maxHealth) {
      // (A breather: she recovers slowly when nobody is fighting.)
      this.regenT += dt;
      if (this.regenT > 1.2) {
        this.regenT = 0;
        m.health = Math.min(m.maxHealth, m.health + 1);
        this.lastHp = m.health;
      }
    }
    if (this.mode === "sit") {
      c.pose = "sit";
      this.crouched = false;
      return { pin: { pos: this.sitPos, yaw: this.sitYaw }, lookAt: _v.set(P.x, P.y + 1.5, P.z).clone() };
    }
    if (this.mode === "hold") {
      c.pose = "stand";
      return { go: [0, 0], speed: 0, lookAt: _v.set(P.x, P.y + 1.5, P.z).clone() };
    }
    if (this.mode === "glide") return this._glideStep(dt, c);
    // The threats round her (a few times a second).
    if (this.threatT <= 0) {
      this.threatT = 0.25;
      this.threats = lv.crew ? lv.crew.threats(m.pos, 34) : [];
    }
    const threats = this.threats;
    // Fallen into the pit, left far behind, or across a gap: the field carries her over.
    const dy = P.y - m.pos.y;
    const dH = Math.hypot(P.x - m.pos.x, P.z - m.pos.z);
    const playerSteady = (p.onGround || Math.abs(p.velocity.y) < 0.05) && !lv.lifting;
    const lost = m.pos.y < FY - 6 || dH > 34;
    if (playerSteady && !p.dead && (lost || Math.abs(dy) > 2.4 || (dH > 4.5 && this._gapTo(P, lv.t)) || (this.stuckT > 2.5 && dH > 5))) {
      const spot = this._landing(P, threats);
      if (spot) {
        this._startGlide(spot, lost);
        return this._glideStep(dt, c);
      }
    }
    // Where to be: behind cover from whoever sees her, near the player.
    const hot = lv.grid?.danger(m.pos.x, m.pos.z);
    if (hot && !this._gridSaid) {
      this._gridSaid = true;
      this.say("grid", true);
    } else if (!hot) this._gridSaid = false;
    if (!this.goal || this.goalT <= 0 || hot || (this.goal && Math.hypot(this.goal.x - P.x, this.goal.z - P.z) > 6.5)) {
      this.goal = this._choose(P, threats);
      this.goalT = threats.length ? 0.55 : 0.8;
    }
    const g = this.goal;
    const gx = g.x - m.pos.x;
    const gz = g.z - m.pos.z;
    const gd = Math.hypot(gx, gz);
    // (Stuck: not getting anywhere while she wants to.)
    const moved = Math.hypot(m.pos.x - this.lastPos.x, m.pos.z - this.lastPos.z);
    this.lastPos.copy(m.pos);
    this.stuckT = gd > 1.2 && moved < dt * 0.6 ? this.stuckT + dt : Math.max(0, this.stuckT - dt * 2);
    const near = threats[0];
    const lookAt = near ? _v.set(near.pos.x, near.pos.y + 1.4, near.pos.z).clone() : _v.set(P.x, P.y + 1.55, P.z).clone();
    if (gd < (threats.length ? 0.45 : 1.2)) {
      this.crouched = threats.length > 0;
      c.pose = this.crouched ? "kneel" : "stand";
      return { go: [0, 0], speed: 0, look: lookAt, face: !!near, lookAt };
    }
    this.crouched = false;
    c.pose = threats.length ? "shy" : "stand";
    const speed = threats.length || gd > 6 ? 5.4 : gd > 3 ? 3.8 : 2.4;
    return { go: [gx / gd, gz / gd], speed, lookAt };
  }

  // A clear ground path from her to the player (no gap in the gravity hall's platforms)?
  _gapTo(P, t) {
    const m = this.m;
    if (roomAt(m.pos.x, m.pos.z) !== "hall" && roomAt(P.x, P.z) !== "hall") return false;
    if (t - this.gapCache.t < 0.35) return this.gapCache.v;
    const w = this.game.world;
    const dx = P.x - m.pos.x;
    const dz = P.z - m.pos.z;
    const d = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(d / 0.7));
    const y0 = Math.floor(m.pos.y + 0.01);
    let gap = false;
    for (let i = 1; i < n; i++) {
      const x = Math.floor(m.pos.x + (dx * i) / n);
      const z = Math.floor(m.pos.z + (dz * i) / n);
      let ground = false;
      for (let y = y0 - 1; y >= y0 - 3; y--) if (IS_SOLID[w.getBlock(x, y, z)]) ground = true;
      if (!ground) {
        gap = true;
        break;
      }
    }
    this.gapCache = { t, v: gap };
    return gap;
  }

  // Where she lands by the player (their floor, away from the threats).
  _landing(P, threats) {
    const c = this.c;
    const away = this._awayDir(P, threats);
    for (const r of [2, 3, 1.5, 4]) {
      for (const a of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, Math.PI]) {
        const ang = away + a;
        const x = P.x + Math.sin(ang) * r;
        const z = P.z + Math.cos(ang) * r;
        const y = c._standY(x, P.y, z, 1, 2);
        if (y === null || Math.abs(y - P.y) > 1.2) continue;
        if (this.level.grid?.danger(x, z)) continue;
        return new THREE.Vector3(x, y, z);
      }
    }
    return null;
  }

  // The direction (a yaw: sin, cos) from the player away from the threats (or behind them).
  _awayDir(P, threats) {
    if (threats.length) {
      let x = 0;
      let z = 0;
      for (const t of threats) {
        const d = Math.hypot(t.pos.x - P.x, t.pos.z - P.z) || 1;
        x += (t.pos.x - P.x) / d;
        z += (t.pos.z - P.z) / d;
      }
      if (Math.hypot(x, z) > 1e-3) return Math.atan2(-x, -z);
    }
    const yaw = this.level.player.yaw;
    return Math.atan2(Math.sin(yaw), Math.cos(yaw)); // (the player's back: their view is -sin, -cos)
  }

  // The best spot near the player: out of the threats' sight, close, not in the grid's glow.
  _choose(P, threats) {
    const m = this.m;
    const c = this.c;
    const lv = this.level;
    const mobs = this.game.mobs;
    const away = this._awayDir(P, threats);
    if (!threats.length) {
      // Nothing about: a step behind the player.
      const want = new THREE.Vector3(P.x + Math.sin(away) * 2.6, P.y, P.z + Math.cos(away) * 2.6);
      const y = c._standY(want.x, P.y, want.z, 1, 2);
      if (y !== null && Math.abs(y - P.y) < 1.2) return want.setY(y);
      return new THREE.Vector3(P.x, P.y, P.z);
    }
    const cands = [[m.pos.x, m.pos.z, 0]];
    for (const r of [1.6, 2.8, 4.2]) for (let k = 0; k < 12; k++) cands.push([P.x + Math.sin(away + (k / 12) * Math.PI * 2) * r, P.z + Math.cos(away + (k / 12) * Math.PI * 2) * r, 0]);
    for (const cp of COVER_POINTS) {
      if (Math.hypot(cp.cx - P.x, cp.cz - P.z) > 10) continue;
      for (const s of cp.spots) cands.push([s[0], s[1], 1]);
    }
    let best = null;
    let bestS = Infinity;
    const tx = threats.slice(0, 5);
    let cx = 0;
    let cz = 0;
    for (const t of tx) {
      cx += t.pos.x;
      cz += t.pos.z;
    }
    cx /= tx.length;
    cz /= tx.length;
    for (const [x, z, crate] of cands) {
      const y = c._standY(x, P.y, z, 1, 2);
      if (y === null || Math.abs(y - P.y) > 1.2) continue;
      if (lv.grid?.danger(x, z)) continue;
      let exposed = 0;
      for (const t of tx) {
        if (mobs._rayClear(t.eye.x, t.eye.y, t.eye.z, x, y + 1.0, z)) exposed += t.w;
      }
      const dP = Math.hypot(x - P.x, z - P.z);
      const dM = Math.hypot(x - m.pos.x, z - m.pos.z);
      // (not on the threats' side of the player: in the line of fire)
      const front = (x - P.x) * (cx - P.x) + (z - P.z) * (cz - P.z) > 0 ? 2.5 : 0;
      const s = exposed * 10 + dP * 0.55 + dM * 0.2 + front - crate * 0.5 + (dP < 1.1 ? 3 : 0);
      if (s < bestS) {
        bestS = s;
        best = [x, y, z, exposed];
      }
    }
    if (!best) return new THREE.Vector3(P.x, P.y, P.z);
    if (best[3] === 0) this.stats.covers++;
    return new THREE.Vector3(best[0], best[1], best[2]);
  }

  _startGlide(to, rescued = false) {
    const m = this.m;
    const from = m.pos.clone();
    const d = from.distanceTo(to);
    this.glide = { from, to, t: 0, T: clamp(d / 9, 0.6, 2.4), h: 1.2 + Math.min(4, d * 0.12) + Math.max(0, to.y - from.y) * 0.3, rescued };
    this.mode = "glide";
    this.stats.glides++;
    if (rescued) this.stats.rescues++;
    this.c._gesture?.("hop", 0.6);
    if (rescued) this.say("rescued", true);
    else if (Math.random() < 0.35) this.say("glide");
  }

  _glideStep(dt, c) {
    const G = this.glide;
    const m = c.m;
    if (!G) {
      this.mode = "follow";
      return { go: [0, 0], speed: 0 };
    }
    G.t += dt;
    const k = Math.min(1, G.t / G.T);
    const e = k * k * (3 - 2 * k);
    const pos = _w.copy(G.from).lerp(G.to, e);
    pos.y += Math.sin(Math.PI * k) * G.h;
    const yaw = Math.atan2(G.to.x - G.from.x, G.to.z - G.from.z);
    c.pose = "stand";
    this.crouched = false;
    // the field's sparkles round her
    const fx = this.game.effects;
    if (fx?.glow && Math.random() < 0.6) fx.glow.spawn({ x: pos.x + (Math.random() - 0.5) * 0.6, y: pos.y + Math.random() * 1.6, z: pos.z + (Math.random() - 0.5) * 0.6, vy: -0.4, life: 0.6, size0: 0.18, size1: 0.03, color0: { r: 1.2, g: 2.4, b: 3 }, alpha: 0.85 });
    if (k >= 1) {
      this.glide = null;
      this.mode = "follow";
      this.goal = null;
      this.stuckT = 0;
      m.pos.copy(G.to);
      m.vel.set(0, 0, 0);
      return { pin: { pos: G.to.clone(), yaw } };
    }
    return { pin: { pos: pos.clone(), yaw } };
  }
}

// ---------- Pickups ----------

const PICK_COLORS = {
  white: new THREE.Color(2.2, 2.2, 2.2),
  red: new THREE.Color(3.2, 0.25, 0.25),
  pink: new THREE.Color(3.5, 0.6, 1.4),
  cyan: new THREE.Color(0.4, 2.6, 3.2),
  amber: new THREE.Color(3, 2, 0.3),
};

export class Pickups {
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.group = new THREE.Group();
    this.group.name = "ufo-pickups";
    this.game.scene?.add(this.group);
    this.list = [];
    this.t = 0;
    this.taken = { health: 0, med: 0, ammo: 0 };
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
    const oct = new THREE.OctahedronGeometry(1);
    this._geo = { box, cyl, oct };
    this._mat = Object.fromEntries(Object.entries(PICK_COLORS).map(([k, c]) => [k, new THREE.MeshBasicMaterial({ color: c })]));
  }

  _mesh(kind) {
    const g = new THREE.Group();
    const add = (geo, mat, sx, sy, sz, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(geo, this._mat[mat]);
      o.scale.set(sx, sy, sz);
      o.position.set(x, y, z);
      g.add(o);
    };
    const { box, cyl, oct } = this._geo;
    if (kind === "med") {
      add(box, "white", 0.55, 0.38, 0.38);
      add(box, "red", 0.14, 0.3, 0.4);
      add(box, "red", 0.4, 0.1, 0.4);
      add(box, "red", 0.56, 0.1, 0.14);
    } else if (kind === "health") {
      add(oct, "pink", 0.24, 0.32, 0.24);
      add(box, "white", 0.06, 0.26, 0.06, 0, 0, 0.25);
      add(box, "white", 0.2, 0.06, 0.06, 0, 0, 0.25);
    } else {
      add(cyl, "cyan", 0.16, 0.5, 0.16);
      add(cyl, "amber", 0.11, 0.08, 0.11, 0, 0.29, 0);
      add(cyl, "cyan", 0.16, 0.5, 0.16, 0.36, 0, 0);
      add(cyl, "amber", 0.11, 0.08, 0.11, 0.36, 0.29, 0);
    }
    this.group.add(g);
    return g;
  }

  // The stage's pickups (all there again: a fresh try at the stage).
  setStage(stage) {
    this.clear();
    for (const [kind, x, y, z, respawn] of stage?.pickups || []) this.add(kind, x, y, z, respawn || 0);
  }

  add(kind, x, y, z, respawn = 0, dropped = false) {
    const p = { kind, x, y, z, respawn, wait: 0, mesh: this._mesh(kind), phase: Math.random() * 6, dropped, life: dropped ? 40 : Infinity };
    p.mesh.position.set(x, y + 0.6, z);
    this.list.push(p);
    return p;
  }

  clear() {
    for (const p of this.list) this.group.remove(p.mesh);
    this.list.length = 0;
  }

  update(dt) {
    this.t += dt;
    const lv = this.level;
    const P = lv.player.position;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.wait > 0) {
        p.wait -= dt;
        p.mesh.visible = p.wait <= 0;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.list.splice(i, 1);
        continue;
      }
      p.mesh.rotation.y = this.t * 1.6 + p.phase;
      p.mesh.position.y = p.y + 0.6 + Math.sin(this.t * 2.4 + p.phase) * 0.12;
      if (lv.player.dead || lv.downing) continue;
      const d = Math.hypot(P.x - p.x, P.z - p.z);
      if (d > 1.5 || Math.abs(P.y + 0.6 - (p.y + 0.6)) > 1.8) continue;
      if (!lv.takePickup(p.kind)) continue;
      this.taken[p.kind] = (this.taken[p.kind] || 0) + 1;
      this._sparkle(p);
      if (p.respawn > 0) {
        p.wait = p.respawn;
        p.mesh.visible = false;
      } else {
        this.group.remove(p.mesh);
        this.list.splice(i, 1);
      }
    }
  }

  _sparkle(p) {
    const fx = this.game.effects;
    const c = p.kind === "ammo" ? PICK_COLORS.cyan : p.kind === "med" ? PICK_COLORS.red : PICK_COLORS.pink;
    for (let k = 0; k < 10; k++) fx?.glow?.spawn({ x: p.x, y: p.y + 0.7, z: p.z, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 4, life: 0.5, size0: 0.22, size1: 0.03, color0: c, alpha: 0.9, drag: 2 });
  }

  dispose() {
    this.clear();
    this.game.scene?.remove(this.group);
    for (const g of Object.values(this._geo)) g.dispose();
    for (const m of Object.values(this._mat)) m.dispose();
  }
}

// ---------- The ship's weapons, on loan ----------

const SCATTER_COLOR = new THREE.Color(5, 1.4, 4.6);

export class Loadout {
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.mag = 0;
    this.reserve = 0;
    this.has = { lab: false, ray: false, scatter: false };
    this.cd = 0;
    this.reloadT = 0;
    this.overT = 0;
    this.stash = []; // [{ slot, stack }]: the player's own things moved aside for a loan (back at the end)
    this.stats = { shots: 0, pellets: 0, reloads: 0 };
  }

  get inv() {
    return this.game.inventory;
  }

  // A loaned weapon into the hotbar (the player's own things moved along if it is full); selected.
  _loan(id, name) {
    const inv = this.inv;
    if (!inv) return -1;
    const slots = inv.slots;
    let i = slots.findIndex((s) => s && s.id === id && s.tag?.name === name);
    if (i < 0) {
      i = slots.findIndex((s, k) => k < 9 && !s);
      if (i < 0) {
        i = [8, 7, 6, 5].find((k) => !isLoan(slots[k]));
        const old = slots[i];
        const j = slots.findIndex((s, k) => k >= 9 && !s);
        if (j >= 0) slots[j] = old;
        else this.stash.push({ slot: i, stack: old });
      }
      slots[i] = makeStack(id, 1, undefined, { name });
    }
    inv.selected = i;
    this._changed();
    return i;
  }

  _changed() {
    try {
      this.game.hud?.refreshHotbar?.();
      this.game.held?.setItem?.(this.inv.selectedStack?.id ?? 0);
    } catch {
      // (no HUD)
    }
  }

  // The wake-up's: the Lab Zapper (unless the player has a gun of their own in the hotbar).
  giveLab() {
    if (this.has.lab) return false;
    this.has.lab = true;
    this._loan(ITEM.LASER_BLASTER, LOAN.lab);
    return true;
  }

  // The locker's: the ZAP-O-MATIC 3000 and the Splatter-Zapper (with shells).
  giveLocker() {
    this.has.ray = this.has.scatter = true;
    this._loan(ITEM.MINIGUN, LOAN.ray);
    this.mag = SHELLS.mag;
    this.reserve = Math.max(this.reserve, SHELLS.start);
    this._loan(ITEM.LASER_BLASTER, LOAN.scatter);
    // the raygun in hand first
    const inv = this.inv;
    const i = inv.slots.findIndex((s) => s && s.tag?.name === LOAN.ray);
    if (i >= 0 && i < 9) inv.selected = i;
    this._changed();
  }

  // Everything loaned goes back to the ship; the player's own things come back.
  returnAll() {
    const inv = this.inv;
    if (!inv) return;
    for (let i = 0; i < inv.slots.length; i++) if (isLoan(inv.slots[i])) inv.slots[i] = null;
    if (isLoan(inv.offhand)) inv.offhand = null;
    for (const { slot, stack } of this.stash) {
      if (!stack) continue;
      if (!inv.slots[slot]) inv.slots[slot] = stack;
      else if (inv.add(stack.id, stack.count, stack.dur, stack.tag) > 0) this.game.entities?.spawn?.(stack.id, stack.count, this.game.player.position.clone(), undefined, { dur: stack.dur, tag: stack.tag });
    }
    this.stash.length = 0;
    this.has = { lab: false, ray: false, scatter: false };
    this._changed();
  }

  // (A save: the player's own things as they'll come back.)
  stashData() {
    return this.stash.filter((s) => s.stack).map((s) => [s.slot, s.stack.id, s.stack.count, s.stack.dur ?? null, s.stack.tag ?? null]);
  }

  isScatter(stack) {
    return !!stack && stack.id === ITEM.LASER_BLASTER && stack.tag?.name === LOAN.scatter;
  }
  holdingScatter() {
    return this.isScatter(this.inv?.selectedStack);
  }

  addShells(n) {
    const before = this.reserve;
    this.reserve = Math.min(SHELLS.max, this.reserve + n);
    return this.reserve - before;
  }

  overcharge(s = OVERCHARGE) {
    this.overT = Math.max(this.overT, s);
    const mg = this.game.weapons?.minigun;
    if (mg) {
      mg.heat = 0;
      mg.overheated = false;
    }
  }

  reload() {
    if (this.reloadT > 0 || this.mag >= SHELLS.mag || this.reserve <= 0) return false;
    this.reloadT = SHELLS.reload;
    this.stats.reloads++;
    this.game.audio?.playReload?.("pistol");
    return true;
  }

  // A pump of the Splatter-Zapper: nine pellets.
  fireScatter() {
    const w = this.game.weapons;
    const p = this.game.player;
    const lasers = this.game.lasers;
    if (!w || !lasers || this.cd > 0 || this.reloadT > 0) return false;
    if (this.mag <= 0) {
      if (!this.reload()) this.level.toastOnce?.("Out of shells! Find an ammo cell.");
      return false;
    }
    this.mag--;
    this.cd = SHELLS.gap;
    let muzzle;
    let base;
    try {
      muzzle = w._handPoint(0.75, 0.26, 0.15);
      base = w._aimPoint(SHELLS.range + 10).sub(muzzle);
    } catch {
      muzzle = p.getEyePosition();
      base = p.getForwardVector();
    }
    if (base.lengthSq() < 0.25) base.copy(p.getForwardVector());
    base.normalize();
    const eye = p.getEyePosition();
    if (IS_SOLID[this.game.world.getBlock(Math.floor(muzzle.x), Math.floor(muzzle.y), Math.floor(muzzle.z))]) muzzle.copy(eye);
    for (let i = 0; i < SHELLS.pellets; i++) {
      const d = base.clone();
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * SHELLS.spread;
      const up = Math.abs(d.y) > 0.95 ? _v.set(1, 0, 0) : _v.set(0, 1, 0);
      const s1 = _w.crossVectors(d, up).normalize();
      const s2 = new THREE.Vector3().crossVectors(s1, d).normalize();
      d.addScaledVector(s1, Math.cos(a) * r).addScaledVector(s2, Math.sin(a) * r).normalize();
      lasers.fire({ from: muzzle.clone(), dir: d, color: SCATTER_COLOR, speed: 330, damage: SHELLS.damage, owner: "player", source: p, range: SHELLS.range, radius: 0.06, length: 1.8, sound: i === 0, kb: 1.2 });
    }
    this.stats.shots++;
    this.stats.pellets += SHELLS.pellets;
    w.shots = (w.shots || 0) + 1;
    w.held?.fire?.(1);
    p.kick?.(0.07);
    this.game.effects?.muzzleFlash?.(muzzle, 1.4);
    if (this.mag <= 0) this.reload();
    return true;
  }

  update(dt) {
    this.cd = Math.max(0, this.cd - dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const n = Math.min(SHELLS.mag - this.mag, this.reserve);
        this.mag += n;
        this.reserve -= n;
      }
    }
    if (this.overT > 0) {
      this.overT -= dt;
      const mg = this.game.weapons?.minigun;
      if (mg) {
        mg.heat = 0;
        mg.overheated = false;
      }
    }
  }

  snapshot() {
    return { mag: this.mag, reserve: this.reserve };
  }
  restore(s) {
    if (!s) return;
    this.mag = SHELLS.mag;
    this.reserve = Math.max(s.reserve + s.mag - SHELLS.mag, this.has.scatter ? 18 : 0);
    this.reloadT = 0;
    this.cd = 0;
  }
}

// ---------- The bridge's defence grid ----------

export class GridHazard {
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.on = false;
    this.state = "idle"; // gap | warn | zap
    this.t = 0;
    this.sector = -1;
    this.warn = 2.0;
    this.gap = 3.0;
    this.stats = { cycles: 0, hitPlayer: 0, hitNori: 0 };
    this.group = new THREE.Group();
    this.group.name = "ufo-grid";
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.25, 0.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.meshes = GRID.sectors.map(([a0, a1]) => {
      const geo = new THREE.RingGeometry(GRID.r0, GRID.r1, 28, 1, -a1, a1 - a0);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.position.set(170, FY + 0.06, 0);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      return mesh;
    });
    this.game.scene?.add(this.group);
  }

  start({ warn = 2.0, gap = 3.0 } = {}) {
    this.warn = warn;
    this.gap = gap;
    if (!this.on) {
      this.on = true;
      this.state = "gap";
      this.t = 1.5;
    }
  }

  stop() {
    this.on = false;
    this.state = "idle";
    this.sector = -1;
    for (const m of this.meshes) m.visible = false;
  }

  // Whether (x, z) is on a glowing or live sector.
  danger(x, z) {
    if (!this.on || (this.state !== "warn" && this.state !== "zap")) return false;
    return gridSector(x, z) === this.sector;
  }

  update(dt) {
    if (!this.on) return;
    this.t -= dt;
    const lv = this.level;
    const mesh = this.meshes[this.sector];
    if (this.state === "warn" && mesh) {
      const k = 1 - this.t / this.warn;
      this.mat.opacity = 0.12 + 0.25 * k + 0.12 * Math.sin(lv.t * (10 + k * 20));
    }
    if (this.t > 0) return;
    if (this.state === "gap") {
      // A sector: most often where the player or Nori stands.
      const P = lv.player.position;
      const n = lv.nori?.m;
      const want = [gridSector(P.x, P.z), n ? gridSector(n.pos.x, n.pos.z) : -1].filter((s) => s >= 0 && s !== this.sector);
      this.sector = want.length && Math.random() < 0.75 ? pick(want) : (this.sector + 1 + Math.floor(Math.random() * 2)) % 3;
      this.state = "warn";
      this.t = this.warn;
      for (const m of this.meshes) m.visible = false;
      this.meshes[this.sector].visible = true;
      this.stats.cycles++;
      lv._sounds?.()?.alarm?.();
      lv.flashHint?.("GRID CHARGING: get off the glow!", this.warn);
    } else if (this.state === "warn") {
      this.state = "zap";
      this.t = 0.5;
      this.mat.opacity = 0.95;
      this._discharge();
    } else {
      this.state = "gap";
      this.t = this.gap;
      for (const m of this.meshes) m.visible = false;
    }
  }

  _discharge() {
    const lv = this.level;
    const p = lv.player;
    const P = p.position;
    const fx = this.game.effects;
    // the arcs
    const [a0, a1] = GRID.sectors[this.sector];
    for (let k = 0; k < 40; k++) {
      const a = a0 + Math.random() * (a1 - a0);
      const r = GRID.r0 + Math.random() * (GRID.r1 - GRID.r0);
      fx?.glow?.spawn({ x: 170 + Math.cos(a) * r, y: FY + 0.2, z: Math.sin(a) * r, vy: 3 + Math.random() * 3, life: 0.4, size0: 0.5, size1: 0.05, color0: { r: 4, g: 0.6, b: 0.4 }, alpha: 0.9 });
    }
    lv._sounds?.()?.zap?.();
    if (!p.dead && gridSector(P.x, P.z) === this.sector && P.y < FY + 0.7) {
      if (p.damage(GRID_DMG, "alien", { from: P.clone().setY(FY - 1) })) this.stats.hitPlayer++;
    }
    const n = lv.nori;
    const m = n?.m;
    if (m && !m.dead && gridSector(m.pos.x, m.pos.z) === this.sector && m.pos.y < FY + 0.7) {
      if (n.hurt(GRID_DMG, "alien", null)) this.stats.hitNori++;
    }
  }

  dispose() {
    this.stop();
    this.game.scene?.remove(this.group);
    for (const m of this.meshes) m.geometry.dispose();
    this.mat.dispose();
  }
}

export { HALL };
