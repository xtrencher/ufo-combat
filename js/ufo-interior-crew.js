// (Round 23; Round 24: they fight for real) The crew of the swallowing UFO
// (js/ufo-interior.js runs the story). A short comic wake-up first (the lab's
// crew is stunned stiff for a few seconds: "Zorp, the specimen is AWAKE."),
// then they FIGHT: every alien race of js/alien-races.js with its own real
// weapon and moves (the Seers' charged sniper beams, the Saurians' grenades,
// the Skitterers' leaps and acid, the Juggernauts' charges, the Medusoids'
// homing orbs), at real damage.
//
// Each crew member is an ordinary creature (js/mobs.js) with a mind of its
// own (`m.brainFn`, mobs.js _think, Round 23), which runs the game's own
// alien AI (_think: paths to a firing spot, strafing, the races' moves and
// weapons) against a target it picks: the player, or Nori (js/ufo-interior-
// mission.js NoriTarget: the parts of a player the AI reads), and on top:
//   tactics  "cover" (ducks behind the nearest crate from its target, then
//            peeks out to shoot), "flank" (circles round to the side), "push"
//            (closes in on Nori), "rush" (straight at the target), "hold";
//   tokens   only so many shoot at the player, and at Nori, at once (by the
//            stage: js/ufo-interior-level.js STAGES), and a newcomer takes a
//            moment to aim (fair, not a wall of lasers);
//   arrival  through a door that opens for them, down a vent, up a lift or
//            out of a hatch, to a rally point, then into the fight.
// The captain: a boss with phases (js/ufo-interior.js calls the adds and the
// floor grid): his Executive Zapper's volleys, a shield and the crew called
// in at 65% and at 35%, enraged with grenades at the end; beaten, he pleads
// and runs for his escape pod (still a little silly).
import * as THREE from "three";
import { FY, SPOTS, COVER_POINTS, roomAt, BRIDGE } from "./ufo-interior-level.js";
import { alienFx } from "./alien-races.js";

export const CAPTAIN_HP = 420;
export const CAPTAIN_BOLT = 4; // his Executive Zapper, a bolt
const CAPTAIN_COLOR = new THREE.Color(5, 3.2, 0.4);
const SHIELD_COLOR = new THREE.Color(0.6, 1.6, 3.2);

// The lab's comic wake-up lines (while they're stunned).
const LINES = {
  intro: [
    "Don't move. If we don't move, it can't see us.",
    "Is it... is it going to probe US?",
    "My legs won't work. Stun field. Very embarrassing.",
    "This is fine. Everything is fine.",
    "Somebody call security. Not me. Somebody.",
  ],
  wake: ["SECURITY! Subdue the specimens!", "Get them back on the table!", "Grab the small one! She's worth double!"],
  fight: [
    "For the Glorbon Fleet!",
    "Feel the wrath of my slightly warm beam!",
    "Hold still, specimen!",
    "Back on the table, both of you!",
    "Pew! Pew! ...That one counted.",
    "I've got a quota to fill!",
    "Flank it! Flank... what does flank mean?",
  ],
  nori: ["Get the girl! The captain wants her alive. Mostly.", "Grab the small one!", "Target the companion!", "She's mine!"],
  cover: ["Taking cover! Very bravely!", "I'm hiding! Tactically!", "Cover me! ...Anyone?"],
  enter: ["Reinforcements! We're here! Sorry we're late!", "Security team, reporting!", "Who called security? Oh. Us."],
  hurt: ["Ow!", "Ouch! Rude!", "That's going in my report!", "Hey!"],
  dead: ["Tell my mother... she was right...", "Bleep... bloop...", "Worth it.", "I regret nothing! Except this."],
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export class UfoCrew {
  // level: js/ufo-interior.js's UfoInterior (game, say(), the story, nori).
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.mobs = level.game.mobs;
    this.list = []; // { m, kind, name, stage, group, state, tactic, noriBias, target, ... }
    this.captain = null;
    this.time = 0;
    this.tokens = { player: new Map(), nori: new Map() };
    this.limits = { player: 2, nori: 1 };
    this.dmgScale = 1;
    this.hold = false; // (js/ufo-interior.js: a failure's beat)
    this.stats = { spawned: 0, kills: 0, shots: { player: 0, nori: 0 }, volleys: 0, adds: 0, boltsAt: { player: 0, nori: 0 } };
  }

  // A crew member of mob kind `kind` at (x, y, z). o: { name, stage, group,
  // tactic, noriBias, state ("fight" | "intro" | "idle" | "enter"), rally, line }.
  spawn(kind, x, y, z, o = {}) {
    let m = this.mobs.spawn(kind, x, y, z);
    if (!m) m = this.mobs.spawn("alien", x, y, z);
    if (!m) return null;
    const c = {
      m,
      kind: m.kind,
      name: o.name || null,
      stage: o.stage || null,
      group: o.group || null,
      state: o.state || "fight",
      tactic: o.tactic || "hold",
      noriBias: o.noriBias ?? 0.4,
      target: "player",
      targetT: 0,
      rally: o.rally || null,
      line: o.line || null,
      home: { x, y, z },
      t: 0,
      sayT: 2 + Math.random() * 6,
      coverT: Math.random() * 2,
      cover: null,
      flankSide: Math.random() < 0.5 ? -1 : 1,
      burst: 0,
      burstT: 0,
      crouch: 0,
      said: 0,
      lastHealth: m.health,
      onGroundT: 0,
    };
    m.persist = true; // (the story's: never despawned)
    m.crew = c;
    m.ai.target = false;
    m.aggro = true;
    m.yaw = Math.atan2(this.level.player.position.x - x, this.level.player.position.z - z);
    m.brainFn = (mm, dt, dist) => this._brain(c, dt, dist);
    this.list.push(c);
    this.stats.spawned++;
    if (c.state === "fight") this._engage(c);
    return c;
  }

  clear() {
    for (const c of this.list) {
      const i = this.mobs.mobs.indexOf(c.m);
      if (i >= 0) this.mobs._remove(i);
      if (c.shield) c.shield.parent?.remove(c.shield);
    }
    this.list.length = 0;
    this.captain = null;
    this.tokens.player.clear();
    this.tokens.nori.clear();
  }

  alive(filter = null) {
    return this.list.filter((c) => !c.m.dead && !c.m.removed && c.state !== "gone" && (!filter || filter(c)));
  }

  // The fighting crew near `at` that could see her (Nori's cover: js/ufo-interior-mission.js).
  threats(at, r = 34) {
    const out = [];
    for (const c of this.list) {
      const m = c.m;
      if (m.dead || m.removed || (c.state !== "fight" && c.state !== "enter") || (c === this.captain && c.phase === "waiting")) continue;
      const d = m.pos.distanceTo(at);
      if (d > r) continue;
      out.push({ pos: m.pos, eye: new THREE.Vector3(m.pos.x, m.pos.y + (m.spec.eye || 1.4) - 0.1, m.pos.z), d, w: m.spec.race === "sniper" ? 1.6 : c === this.captain ? 1.4 : 1, c });
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  // Into the fight (a moment to take aim first).
  _engage(c, delay = 0.9 + Math.random() * 0.9) {
    c.state = "fight";
    c.m.ai.target = true;
    c.m.aggro = true;
    c.m.attackCooldown = Math.max(c.m.attackCooldown, delay);
    c.targetT = 0;
  }

  // The lab's crew wakes from its stupor: the fight is on.
  wakeUp(stage = null) {
    let k = 0;
    for (const c of this.list) {
      if (c.state !== "intro" || (stage && c.stage !== stage)) continue;
      this._engage(c, 0.5 + k * 0.5 + Math.random() * 0.6);
      if (k++ === 0) this.level.say(c.m, pick(LINES.wake), { who: c.name || "Crew" });
    }
  }

  // Idle crew of a stage (posted, waiting for the player) join the fight.
  activate(stage) {
    for (const c of this.list) if (c.stage === stage && c.state === "idle") this._engage(c);
  }

  // The captain is beaten: the rest of his crew abandon ship (a poof each).
  retreat() {
    let k = 0;
    for (const c of this.list) {
      if (c === this.captain || c.m.dead || c.m.removed || c.state === "gone") continue;
      if (k++ === 0) this.level.say(c.m, "ABANDON SHIP! Every alien for himself!", { who: c.name || "Crew" });
      const p = c.m.pos;
      for (let i = 0; i < 12; i++) this.game.effects?.glow?.spawn?.({ x: p.x, y: p.y + 1, z: p.z, vx: (Math.random() - 0.5) * 5, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 5, life: 0.5, size0: 0.4, size1: 0.05, color0: { r: 0.6, g: 3, b: 1 }, alpha: 0.9, drag: 2 });
      c.removeMe = true;
    }
  }

  // ---------- Per frame (after the creatures moved) ----------

  update(dt) {
    this.time += dt;
    // Tokens run out (or their holders went down).
    const now = this.time;
    for (const map of [this.tokens.player, this.tokens.nori]) for (const [c, until] of map) if (until < now || c.m.dead || c.m.removed) map.delete(c);
    for (const c of this.list) {
      const m = c.m;
      if (m.removed) continue;
      if (m.dead) {
        if (!c.deadSaid) {
          c.deadSaid = true;
          this.stats.kills++;
          this.level.onCrewDown?.(c);
          if (Math.random() < 0.45) this.level.say(m, pick(LINES.dead), { who: c.name || "Crew", short: true });
        }
        continue;
      }
      // Hurt while idle or stunned: the fight is on (it, and its mates).
      const hurt = m.health < (c.lastHealth ?? m.health);
      c.lastHealth = m.health;
      if (hurt && c !== this.captain) {
        if (Math.random() < 0.25) this.level.say(m, pick(LINES.hurt), { who: c.name || "Crew", short: true });
        if (c.state === "idle" || c.state === "intro") {
          if (c.state === "intro") this.wakeUp(c.stage);
          this.activate(c.stage);
          this._engage(c, 0.3);
        }
      }
      // Fallen into the hall's pit, or out of the ship: out of the fight.
      if (m.pos.y < FY - 8 || m.pos.y > FY + 40) {
        m.invulnerable = 0;
        this.mobs._hurt(m, 1e4, null, 0, false);
        continue;
      }
      this._pose(c, dt);
      c.sayT -= dt;
      if (c.sayT <= 0) this._bark(c);
    }
    this._captainUpdate(dt);
    for (const c of this.list) {
      if (!c.removeMe || c.m.removed) continue;
      const i = this.mobs.mobs.indexOf(c.m);
      if (i >= 0) this.mobs._remove(i);
      c.state = "gone";
    }
  }

  _bark(c) {
    const m = c.m;
    const p = this.level.player.position;
    const d = m.pos.distanceTo(p);
    c.sayT = 5 + Math.random() * 6;
    if (d > 26 || this.level.busyTalking() || c === this.captain) return;
    let line = null;
    if (c.state === "intro") line = !c.said && c.line ? c.line : d < 14 ? pick(LINES.intro) : null;
    else if (c.state === "fight") line = c.target === "nori" && Math.random() < 0.5 ? pick(LINES.nori) : c.ducking ? pick(LINES.cover) : Math.random() < 0.5 ? pick(LINES.fight) : null;
    if (!line) return;
    c.said++;
    this.level.say(m, line, { who: c.name || "Crew" });
  }

  // The stunned stiffness of the comic wake-up (and nothing else: the races
  // animate their own fighting).
  _pose(c, dt) {
    const m = c.m;
    const P = m.model?.parts;
    const tilt = m.model?.tilt;
    if (!P || !tilt) return;
    const t = this.time + m.id;
    if (c.state === "intro") {
      if (P.armL) P.armL.rotation.z = -0.25 + Math.sin(t * 31) * 0.03;
      if (P.armR) P.armR.rotation.z = 0.25 + Math.sin(t * 29) * 0.03;
      tilt.rotation.z = Math.sin(t * 23) * 0.015;
      if (Math.random() < dt * 1.5) {
        const e = this.game.effects;
        const h = m.spec.h || 1.7;
        const a = t * 3;
        e?.glow?.spawn?.({ x: m.pos.x + Math.cos(a) * 0.5, y: m.pos.y + h + 0.2, z: m.pos.z + Math.sin(a) * 0.5, vy: 0.3, life: 0.7, size0: 0.14, size1: 0.02, color0: { r: 3, g: 3, b: 0.8 }, alpha: 0.9 });
      }
      c.posed = true;
    } else if (c.posed) {
      c.posed = false;
      tilt.rotation.z = 0;
      if (P.armL) P.armL.rotation.z = 0;
      if (P.armR) P.armR.rotation.z = 0;
    }
  }

  // ---------- The brain (mobs.js _think calls it) ----------

  _brain(c, dt, dist) {
    const m = c.m;
    const mobs = this.mobs;
    const P = this.level.player.position;
    const look = _v.set(P.x, P.y + 1.6, P.z);
    if (this.hold && c.state !== "enter") {
      // (A failure's beat: everyone stops where they stand; one coming
      // through a door comes on in, or it would be left behind it.)
      m.ai.target = false;
      return mobs._go(m, dt, dist, 0, 0, 0, look, true);
    }
    if (c === this.captain) return this._captainBrain(c, dt, dist);
    c.t += dt;
    if (c.state === "idle" || c.state === "intro") {
      m.ai.target = false;
      return mobs._go(m, dt, dist, 0, 0, 0, Math.hypot(P.x - m.pos.x, P.z - m.pos.z) < 30 ? look : null, c.state === "intro");
    }
    if (c.state === "enter") {
      // To the rally point (through the door), then into the fight.
      const r = c.rally;
      const dx = r[0] - m.pos.x;
      const dz = r[1] - m.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.2 || c.t > 7) this._engage(c, 0.4 + Math.random() * 0.5);
      else return mobs._go(m, dt, dist, dx / d, dz / d, m.spec.chaseSpeed || 3, null, false);
    }
    // A long-stuck one (mobs.js would send it "back to its ship", the roof here): home again.
    if ((m.ai.stuck ?? 0) > 10) {
      m.ai.stuck = 0;
      m.ai.path = null;
      m.pos.set(c.home.x, c.home.y, c.home.z);
      m.vel.set(0, 0, 0);
    }
    // Its target: the player or Nori (now and then again).
    c.targetT -= dt;
    const nori = this.level.nori?.target;
    if (c.target === "nori" && (!nori || nori.dead)) c.targetT = 0;
    if (c.targetT <= 0) this._pickTarget(c, nori);
    const T = c.target === "nori" && nori && !nori.dead ? nori : this.level.player;
    const key = T === this.level.player ? "player" : "nori";
    // The shot's token: only so many at once at each.
    const tok = this.tokens[key];
    if (!tok.has(c)) {
      if (m.attackCooldown <= 0.15 && tok.size < this.limits[key]) tok.set(c, this.time + 2.6 + Math.random());
      else m.attackCooldown = Math.max(m.attackCooldown, 0.15 + Math.random() * 0.2);
    }
    const prevP = mobs.player;
    const prevS = mobs.alienDamageScale;
    const prevB = m.brainFn;
    mobs.player = T;
    mobs.alienDamageScale = this.dmgScale;
    m.brainFn = null;
    m.aggro = true;
    let out;
    try {
      // (a burst's follow-up shots, at the same target)
      if (c.burst > 0) {
        c.burstT -= dt;
        if (c.burstT <= 0 && !m.dead) {
          c.burst--;
          c.burstT = 0.11;
          mobs._shootLaser(m, true);
          this.stats.boltsAt[key]++;
        }
      }
      const cd = m.attackCooldown;
      const charging = m.charging > 0;
      out = mobs._think(m, dt, dist);
      if (m.attackCooldown > cd + 0.05 || (!charging && m.charging > 0)) {
        this.stats.shots[key]++;
        this.stats.boltsAt[key]++;
      }
      if (m.burst > 0) {
        c.burst = m.burst;
        c.burstT = m.burstT;
        m.burst = 0;
      }
      this._tactics(c, dt, out, T);
    } finally {
      m.brainFn = prevB;
      mobs.player = prevP;
      mobs.alienDamageScale = prevS;
    }
    return out;
  }

  _pickTarget(c, nori) {
    const m = c.m;
    c.targetT = 1.8 + Math.random() * 1.6;
    const old = c.target;
    if (!nori || nori.dead) {
      c.target = "player";
      return;
    }
    const P = this.level.player.position;
    const N = nori.position;
    const eye = m.pos.y + (m.spec.eye || 1.4) - 0.1;
    const seesP = this.mobs._rayClear(m.pos.x, eye, m.pos.z, P.x, P.y + 1.1, P.z);
    const seesN = this.mobs._rayClear(m.pos.x, eye, m.pos.z, N.x, N.y + 1.0, N.z);
    const dP = Math.hypot(P.x - m.pos.x, P.z - m.pos.z);
    const dN = Math.hypot(N.x - m.pos.x, N.z - m.pos.z);
    const wN = c.noriBias * (seesN ? 1 : 0.35) / (1 + dN / 18);
    const wP = (1 - c.noriBias) * (seesP ? 1 : 0.35) / (1 + dP / 18);
    c.target = Math.random() * (wN + wP) < wN ? "nori" : "player";
    if (c.target !== old) {
      m.ai.path = null;
      m.ai.losT = -1;
      if (c.target === "nori" && Math.random() < 0.3 && !this.level.busyTalking()) this.level.say(m, pick(LINES.nori), { who: c.name || "Crew", short: true });
    }
  }

  // The tactics over the AI's own steps (out: { x, z, speed, jump }).
  _tactics(c, dt, out, T) {
    const m = c.m;
    const mobs = this.mobs;
    const tp = T.position;
    const dx = tp.x - m.pos.x;
    const dz = tp.z - m.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    let goal = null;
    let speed = m.spec.chaseSpeed || 3;
    c.ducking = false;
    if (m.rushing || m.charging > 0 || m.charged || m.stagger > 0) return; // (a race's own move)
    switch (c.tactic) {
      case "cover": {
        // Duck behind a crate from the target a while, then out to shoot.
        c.coverT -= dt;
        if (c.coverT <= 0) {
          c.coverPhase = c.coverPhase === "duck" ? "peek" : "duck";
          c.coverT = c.coverPhase === "duck" ? 2 + Math.random() * 1.5 : 2.2 + Math.random() * 1.5;
          if (c.coverPhase === "duck") c.cover = this._coverSpot(m, tp);
        }
        if (c.coverPhase === "duck" && c.cover) {
          goal = c.cover;
          c.ducking = true;
          speed = m.spec.chaseSpeed || 3;
          if (m.health < m.maxHealth * 0.5) c.coverT = Math.max(c.coverT, 0.5);
        }
        break;
      }
      case "flank": {
        // Round to the target's side, at a fighting distance.
        c.flankT = (c.flankT ?? 0) - dt;
        if (c.flankT <= 0) {
          c.flankT = 5 + Math.random() * 3;
          if (Math.random() < 0.3) c.flankSide = -c.flankSide;
        }
        if (d > 5 && m.hasLOS !== false) {
          const a = Math.atan2(-dx, -dz) + c.flankSide * 1.25;
          goal = [tp.x + Math.sin(a) * 9, tp.z + Math.cos(a) * 9];
          if (Math.hypot(goal[0] - m.pos.x, goal[1] - m.pos.z) < 1.5) goal = null;
        }
        break;
      }
      case "push":
        if (d > 6.5 && m.hasLOS !== false) goal = [tp.x, tp.z];
        break;
      case "rush":
        if (d > 3 && m.hasLOS !== false) goal = [tp.x, tp.z];
        speed *= 1.1;
        break;
      default:
        // hold: little strafing, mostly where it stands
        if (m.hasLOS !== false && out.speed > 0 && d < (m.spec.shootMax || 40) * 0.9) out.speed *= 0.4;
    }
    if (!goal) return;
    const gx = goal[0] - m.pos.x;
    const gz = goal[1] - m.pos.z;
    const gd = Math.hypot(gx, gz);
    if (gd < 0.4) {
      out.speed = 0;
      return;
    }
    const s = mobs._steer(m, gx / gd, gz / gd);
    if (!s) return;
    out.x = s.x;
    out.z = s.z;
    out.jump = s.jump;
    out.speed = speed;
  }

  // The side of the nearest crate away from the target (null: no crate near).
  _coverSpot(m, tp) {
    let best = null;
    let bd = 13;
    const room = roomAt(m.pos.x, m.pos.z);
    if (Math.abs(m.pos.y - FY) > 1) return null;
    for (const cp of COVER_POINTS) {
      const d = Math.hypot(cp.cx - m.pos.x, cp.cz - m.pos.z);
      if (d > bd || roomAt(cp.cx, cp.cz) !== room) continue;
      // the spot on the far side from the target
      let s = null;
      let sd = -Infinity;
      const ax = cp.cx - tp.x;
      const az = cp.cz - tp.z;
      const al = Math.hypot(ax, az) || 1;
      for (const sp of cp.spots) {
        const k = ((sp[0] - cp.cx) * ax + (sp[1] - cp.cz) * az) / al;
        if (k > sd) {
          sd = k;
          s = sp;
        }
      }
      if (Math.hypot(s[0] - tp.x, s[1] - tp.z) < 3.5) continue;
      bd = d;
      best = s;
    }
    return best;
  }

  // ---------- The captain ----------

  spawnCaptain() {
    const s = SPOTS.chair;
    const c = this.spawn("alien_red", s.x, s.y, s.z, { name: "Captain Zorgax", state: "idle", stage: "boss", tactic: "hold", noriBias: 0.45 });
    if (!c) return null;
    const m = c.m;
    c.phase = "waiting";
    m.maxHealth = m.health = CAPTAIN_HP;
    m.yaw = -Math.PI / 2;
    m.knockResist = 0.9;
    this.captain = c;
    this._dressCaptain(m);
    return c;
  }

  // A tall hat and a cape (on the model's head and body).
  _dressCaptain(m) {
    const P = m.model?.parts;
    if (!P?.head || !P?.body) return;
    m.model.tilt.scale.multiplyScalar(1.2);
    m.model.scale = (m.model.scale ?? 1) * 1.2;
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.3) });
    const dark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.02, 0.16) });
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.04, 0.08), side: THREE.DoubleSide });
    const hat = new THREE.Group();
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.42, 12), dark);
    crown.position.y = 0.21;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), dark);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.08, 12), gold);
    band.position.y = 0.06;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), gold);
    star.position.set(0, 0.25, 0.3);
    hat.add(crown, brim, band, star);
    hat.position.set(0, 0.62, 0);
    P.head.add(hat);
    const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.25), red);
    cape.position.set(0, -0.15, -0.3);
    cape.rotation.x = 0.12;
    P.body.add(cape);
    this._capeMesh = cape;
    m.captainDress = [hat, cape];
  }

  // The boss fight starts (the player walked onto the bridge).
  startCaptain() {
    const c = this.captain;
    if (!c || c.m.dead) return;
    c.phase = "intro";
    c.state = "fight";
    c.t = 0;
    c.step = 0;
  }

  _shield(c, on) {
    const m = c.m;
    if (on && !c.shield) {
      const mat = new THREE.MeshBasicMaterial({ color: SHIELD_COLOR, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
      c.shield = new THREE.Mesh(new THREE.SphereGeometry(1.7, 20, 14), mat);
      this.game.scene.add(c.shield);
    } else if (!on && c.shield) {
      this.game.scene.remove(c.shield);
      c.shield.geometry.dispose();
      c.shield.material.dispose();
      c.shield = null;
    }
    // (Hits land on the bubble: his health is held where it was. js/mobs.js
    // shoot() clears a creature's invulnerability for every shot.)
    c.lockHP = on ? m.health : 0;
    c.shielded = on;
  }

  _captainUpdate(dt) {
    const c = this.captain;
    if (!c) return;
    const m = c.m;
    if (c.shield) {
      c.shield.position.set(m.pos.x, m.pos.y + 1.3, m.pos.z);
      c.shield.material.opacity = 0.22 + Math.sin(this.time * 6) * 0.08;
      c.shield.rotation.y += dt;
    }
    if (c.lockHP > 0 && !m.dead && m.health < c.lockHP) {
      this.stats.blocked = (this.stats.blocked || 0) + (c.lockHP - m.health);
      m.health = c.lockHP;
    }
    if (c.phase === "gone" || c.phase === "flee") return;
    if (this._capeMesh && !m.dead) this._capeMesh.rotation.x = 0.12 + Math.abs(m.walk || 0) * 0.5 + Math.sin(this.time * 4) * 0.04;
    if (m.dead || m.removed) {
      if (c.phase !== "down") {
        c.phase = "down";
        this._shield(c, false);
        this.level.onCaptainDown("ko");
      }
      return;
    }
    const k = m.health / m.maxHealth;
    // His phases: a shield and his crew at 65% and at 35%; enraged after; pleading at the end.
    if (c.phase === "p1" && k <= 0.65) this._startShield(c, 1);
    else if (c.phase === "p2" && k <= 0.35) this._startShield(c, 2);
    else if (c.phase === "p3" && k <= 0.05) {
      c.phase = "plead";
      c.t = 0;
      c.step = 0;
      c.lockHP = Math.max(1, m.health);
      m.ai.target = false;
      this.level.onCaptainPhase?.("plead");
    }
    if (c.phase === "shield1" || c.phase === "shield2") {
      c.shieldT -= dt;
      const adds = this.alive((o) => o.group === (c.phase === "shield1" ? "add1" : "add2"));
      if ((c.shieldT <= 0 || (adds.length === 0 && c.shieldT < c.shieldMax - 4)) && !c.dropping) {
        c.dropping = true;
        this._shield(c, false);
        c.phase = c.phase === "shield1" ? "p2" : "p3";
        c.dropping = false;
        this.level.say(m, c.phase === "p3" ? "ENOUGH! Now I'm ANGRY! Hat-level angry!" : "My shield! You'll pay for that! It was a RENTAL!", { who: "Captain Zorgax", captain: true });
        this.level.onCaptainPhase?.(c.phase);
      }
    }
  }

  _startShield(c, n) {
    const m = c.m;
    c.phase = `shield${n}`;
    c.shieldMax = c.shieldT = n === 1 ? 32 : 36;
    this._shield(c, true);
    this.stats.adds++;
    this.level.say(m, n === 1 ? "SHIELDS! Crew, to me! Protect your captain!" : "Activate the GRID! Everyone, ATTACK!", { who: "Captain Zorgax", captain: true });
    this.level.onCaptainPhase?.(c.phase);
  }

  _captainBrain(c, dt, dist) {
    const m = c.m;
    const mobs = this.mobs;
    const lv = this.level;
    const P = lv.player.position;
    const look = _v.set(P.x, P.y + 1.6, P.z);
    const say = (t) => lv.say(m, t, { who: "Captain Zorgax", captain: true });
    c.t += dt;
    switch (c.phase) {
      case "waiting":
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      case "intro": {
        const lines = [
          [0, "So. The specimens have escaped. And shot my entire crew."],
          [3.2, "I am Captain Zorgax of the Glorbon Fleet, and this is MY saucer!"],
          [6.6, "I'll put you BOTH back on the table myself. In my GOOD cape."],
        ];
        while (c.step < lines.length && c.t >= lines[c.step][0]) say(lines[c.step++][1]);
        if (m.health < m.maxHealth || c.t > 9) {
          if (m.health < m.maxHealth) say("You interrupted my SPEECH!");
          c.phase = "p1";
          c.t = 0;
          c.volleyT = 1.2;
          c.tauntT = 5;
          c.lobT = 6;
          lv.onCaptainFight();
        }
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "shield1":
      case "shield2": {
        // Behind his shield at the chair: a lone bolt now and then.
        const ch = SPOTS.chair;
        const bx = ch.x - 1.6 - m.pos.x;
        const bz = ch.z - m.pos.z;
        const bd = Math.hypot(bx, bz);
        c.volleyT = (c.volleyT ?? 1) - dt;
        if (c.volleyT <= 0) {
          c.volleyT = 1.6;
          this._volley(c, 1);
        }
        if (bd > 0.6) return mobs._go(m, dt, dist, bx / bd, bz / bd, 3.2, look, false);
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "p1":
      case "p2":
      case "p3": {
        const enraged = c.phase === "p3";
        const T = this._captainTarget(c);
        const tp = T.position;
        const dx = tp.x - m.pos.x;
        const dz = tp.z - m.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        c.tauntT -= dt;
        if (c.tauntT <= 0) {
          c.tauntT = 6 + Math.random() * 4;
          say(pick(c.target === "nori" ? ["Back on the table, little one!", "You first, companion!", "The small one goes in a JAR!"] : ["Feel the power of my Executive Zapper!", "I went to Space Academy for this!", "You're scuffing my floors!", "Hold still, I'm trying to look cool!"]));
        }
        // Volleys: 3 bolts (5 enraged); a plasma grenade now and then (enraged: often).
        c.volleyT -= dt;
        if (c.volleyT <= 0) {
          c.volleyT = (enraged ? 1.6 : c.phase === "p2" ? 2.1 : 2.4) + Math.random() * 0.5;
          c.volley = enraged ? 5 : 3;
          c.shotT = 0;
          c.volleyTarget = c.target;
          this.stats.volleys++;
        }
        if (c.volley > 0) {
          c.shotT -= dt;
          if (c.shotT <= 0) {
            c.volley--;
            c.shotT = enraged ? 0.18 : 0.24;
            this._volley(c, 1);
          }
        }
        c.lobT -= dt;
        if (c.lobT <= 0 && c.phase !== "p1") {
          c.lobT = enraged ? 4 + Math.random() * 2 : 8 + Math.random() * 3;
          this._lob(c, T);
        }
        // Strafing round the dais (he stays on the bridge).
        const s = Math.floor(c.t / 2.6) % 2 ? 1 : -1;
        let gx = (-dz / d) * s * 0.8;
        let gz = (dx / d) * s * 0.8;
        if (d < 7) (gx -= dx / d), (gz -= dz / d);
        else if (d > 17) (gx += dx / d), (gz += dz / d);
        if (m.pos.x < BRIDGE.x + 6) gx += 1.2;
        if (Math.abs(m.pos.z) > 18) gz -= Math.sign(m.pos.z);
        return mobs._go(m, dt, dist, gx, gz, (enraged ? 3.4 : 2.6), _v.set(tp.x, tp.y + 1.4, tp.z), true);
      }
      case "plead": {
        const lines = [
          [0, "Okay, okay! Truce! TRUCE!"],
          [2.6, "The keys are in the ignition! The steering is a bit sticky!"],
          [5.6, "Captain's log: I quit."],
        ];
        while (c.step < lines.length && c.t >= lines[c.step][0]) say(lines[c.step++][1]);
        if (c.t > 6.2) {
          c.phase = "flee";
          c.t = 0;
          lv.onCaptainDown("surrender");
        }
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "flee": {
        // To the escape pod's hatch, then gone (js/ufo-interior.js launches it).
        const pod = SPOTS.pod;
        const dx = pod.x - m.pos.x;
        const dz = pod.z + 2 - m.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.5 || c.t > 9) {
          lv.launchPod(m);
          c.removeMe = true;
          c.phase = "gone";
          return mobs._go(m, dt, dist, 0, 0, 0, null, false);
        }
        return mobs._go(m, dt, dist, dx / d, dz / d, 4.2, null, false);
      }
      default:
        return mobs._go(m, dt, dist, 0, 0, 0, null, false);
    }
  }

  // Whom the captain shoots at: the player, or Nori (more often once he's angry).
  _captainTarget(c) {
    const nori = this.level.nori?.target;
    c.ctT = (c.ctT ?? 0) - 1 / 60;
    if (c.ctT <= 0 || (c.target === "nori" && (!nori || nori.dead))) {
      c.ctT = 3 + Math.random() * 2;
      const bias = c.phase === "p3" ? 0.55 : 0.4;
      c.target = nori && !nori.dead && Math.random() < bias ? "nori" : "player";
    }
    return c.target === "nori" && nori && !nori.dead ? nori : this.level.player;
  }

  // One bolt of his Executive Zapper at his target (led a little).
  _volley(c, n = 1) {
    const m = c.m;
    const lasers = this.game.lasers;
    const T = c.volleyTarget === "nori" ? this.level.nori?.target : this.level.player;
    const tgt = T && !T.dead ? T : this.level.player;
    if (!lasers || tgt.dead) return;
    const key = tgt === this.level.player ? "player" : "nori";
    for (let i = 0; i < n; i++) {
      const target = tgt.getEyePosition().clone();
      target.y -= 0.6;
      let from;
      try {
        from = this.mobs._muzzle(m, _d.copy(target).sub(m.pos).normalize()).clone();
      } catch {
        from = new THREE.Vector3(m.pos.x, m.pos.y + 1.6, m.pos.z);
      }
      const v = tgt.velocity;
      target.addScaledVector(v, Math.min(0.8, (target.distanceTo(from) / 48) * 0.6));
      const dir = target.sub(from).normalize();
      dir.x += (Math.random() - 0.5) * 0.06;
      dir.y += (Math.random() - 0.5) * 0.03;
      dir.z += (Math.random() - 0.5) * 0.06;
      dir.normalize();
      m.attack = 0;
      lasers.fire({ from, dir, color: CAPTAIN_COLOR, speed: 48, damage: CAPTAIN_BOLT, owner: "alien", cause: "alien", source: m, range: 70, radius: 0.16, length: 1.3, scorch: false });
      this.stats.boltsAt[key]++;
    }
  }

  // A plasma grenade lobbed at his target (the Saurians' kind: js/alien-races.js AlienFx).
  _lob(c, T) {
    const fx = alienFx();
    if (!fx || T.dead) return;
    const m = c.m;
    const from = new THREE.Vector3(m.pos.x, m.pos.y + 2, m.pos.z);
    const at = T.position.clone().addScaledVector(T.velocity, 0.6);
    fx.lob(m, from, at, 6);
    this.level.say(m, pick(["Catch!", "Executive grenade!", "Fore!"]), { who: "Captain Zorgax", captain: true, short: true });
  }
}
