// (Round 23) The crew of the swallowing UFO (js/ufo-interior.js): aliens who
// are stunned stiff at first (the specimen woke up: that wasn't supposed to
// happen), bark silly lines at the player, and go to pieces once the
// shooting starts: they run about flailing, hide behind things and plead,
// and a brave few fight back with feeble zaps (1 point, slow, inaccurate).
// Then the captain: a short, silly boss on the bridge.
//
// The crew are ordinary creatures (js/mobs.js) with a mind of their own:
// `m.brainFn` (mobs.js _think, Round 23) runs this file's brain instead of
// theirs. Which creature each one is comes from a list of race ids per role
// with a fallback (CREW_RACES): another part's alien races (a registry,
// `game.alienRaces` / `game.spawnAlien`) can be swapped in by putting their
// ids first; any id the game doesn't know is skipped.
import * as THREE from "three";
import { specOf } from "./mobs.js";
import { FY, DECK, SPOTS, HIDE_SPOTS, roomAt } from "./ufo-interior-level.js";

// Race ids per role, the first known one wins (the last: today's aliens).
export const CREW_RACES = {
  // (Round 23) The new races (js/alien-races.js) mixed in: a role takes one of its known kinds at random.
  scientist: ["alien_gray", "alien_seer", "alien_jelly"],
  grunt: ["alien", "alien_saurian", "alien_skitter"],
  flanker: ["alien_blue", "alien_skitter"],
  brute: ["alien_red", "alien_brute", "alien_golem"],
  captain: ["alien_captain", "captain", "alien_red"],
};

export const ZAP_DAMAGE = 1;
const ZAP_COLOR = new THREE.Color(4.5, 0.9, 4.2);
const CAPTAIN_ZAP_COLOR = new THREE.Color(5, 3.2, 0.4);
const ZAP_GAP = 0.9; // seconds between any two crew zaps (the whole crew's)
const PANIC_HEAR = 30; // blocks: crew this near a player's shot panics

// Who is where: [role, x, z, y (default the floor), name, first line].
export const ROSTER = [
  // the lab
  ["scientist", -3.5, 3.5, FY, "Zorp", "Zorp, the specimen is AWAKE."],
  ["grunt", 4.5, -4.5, FY, "Blorg", "Who forgot to lock the table again?"],
  ["scientist", -5.5, -4.5, FY, "Dr. Quib", "Act natural. ACT NATURAL."],
  // the corridor
  ["grunt", 24.5, -2, FY, "Snerk", "Don't move. If we don't move, it can't see us."],
  ["flanker", 36.5, 2, FY, "Vrill", "I'm not here. I'm a lamp."],
  // the armory
  ["grunt", 61.5, -1.5, FY, "Gorp", "Zzz... five more cycles... zzz", "asleep"],
  ["scientist", 49.5, 3.5, FY, "Mib", "It's going for the ZAP-O-MATIC. Somebody stop it. Somebody else."],
  // the gravity hall
  ["grunt", 79, 0, FY, "Blip", "Is it going to probe US?"],
  ["flanker", 87, 1, FY, "Zazz", "Mind the gap. It's a really big gap."],
  ["brute", 95, 2, FY, "Krunk", "Krunk not scared. Krunk just... sitting very still."],
  ["scientist", 109, 0.5, FY + 12, "Dr. Ploop", "Bigger on the inside? Don't be ridiculous. ...Okay, a LOT bigger."],
  ["grunt", 119, 1, FY + 12, "Squee", "Please fill out the feedback form on your way out."],
  ["scientist", 105, 13, FY + 6, "Nib", "We were only going to measure you a LITTLE."],
  ["grunt", 131, -13, FY + 8, "Flonk", "My legs won't work. Stun field. Very embarrassing."],
  ["flanker", 130, 0, FY, "Yix", "Hello, Earth creature. We come in... uh... peace?"],
  ["brute", 139, 0, FY, "Brug", "Brug guards door. Brug guards it from... over here."],
  ["grunt", 147, 0, FY, "Pim", "Act like a decoration!"],
  ["grunt", 161, -2, FY, "Tork", "The bridge? Never heard of it. Not that way."],
  ["grunt", 96, -10, DECK, "Dunk", "Oh, hi. Down here we just vibe.", "deck"],
  ["grunt", 140, 10, DECK, "Lurp", "The lift is over there. Not that I'm helping.", "deck"],
  // the bridge
  ["scientist", 179.5, -11.5, FY, "Navigator Ix", "Course laid in for... uh oh."],
  ["scientist", 179.5, 12.5, FY, "Comms Officer Glee", "Captain, it's here. The specimen. With a ZAPPER."],
  ["grunt", 193.5, -9.5, FY, "Ensign Bop", "Nobody tell it which button is the steering."],
  ["flanker", 193.5, 10.5, FY, "Ensign Fizz", "It's the big red one. NO. Don't tell it."],
];

const LINES = {
  frozen: [
    "Don't move. If we don't move, it can't see us.",
    "Is it... is it going to probe US?",
    "My legs won't work. Stun field. Very embarrassing.",
    "We were only going to measure you a little.",
    "This is fine. Everything is fine.",
    "Hello! We are... a hologram. Bzzzt.",
    "Somebody call the captain. Not me. Somebody.",
    "It looked so peaceful on the table.",
  ],
  panic: [
    "AAAAAAH!",
    "IT HAS A ZAPPER!",
    "Not the face! I need the face!",
    "Abort mission! Abort snack break!",
    "Mommyyyy!",
    "I KNEW we should have taken the cows!",
    "Run in circles! It's the protocol!",
    "Everybody panic! I'll go first!",
    "Why is it so ANGRY?",
  ],
  hide: [
    "You can't see me. I'm a box.",
    "Shhh. I'm hiding.",
    "Nobody here but us crates.",
  ],
  plead: [
    "I'm just an intern!",
    "I have three hearts and a family!",
    "Take the cows! Take ALL the cows!",
    "Please, I'm on my lunch break!",
    "You can keep the probe! Unused! Mint condition!",
    "I surrender! In all eleven languages!",
  ],
  fight: [
    "Pew! Pew! ...Is it on?",
    "Feel the wrath of my slightly warm beam!",
    "Set phasers to... ANNOY!",
    "Take THAT! ...Did it tickle? It was supposed to tickle.",
    "For the Glorbon Fleet! ...Is anyone else coming?",
  ],
  hurt: ["Ow!", "Ouch! Rude!", "That's going in my report!", "Hey!"],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export class UfoCrew {
  // level: js/ufo-interior.js's UfoInterior (game, say(), the story).
  constructor(level) {
    this.level = level;
    this.game = level.game;
    this.mobs = level.game.mobs;
    this.list = []; // { m, role, name, state, t, ... }
    this.captain = null;
    this.time = 0;
    this._zapT = 0;
    this._lastBolt = 0;
    this.stats = { zaps: 0, panics: 0 };
  }

  // The creature kind of a role's first known race, and how to make one.
  resolve(role) {
    const g = this.game;
    const ids = CREW_RACES[role] || CREW_RACES.grunt;
    const reg = g.alienRaces || (typeof globalThis !== "undefined" ? globalThis.ALIEN_RACES : null);
    for (const id of ids) {
      const known = reg && (reg instanceof Map ? reg.has(id) : typeof reg === "object" && Object.hasOwn(reg, id));
      if (known && typeof g.spawnAlien === "function") return { id, via: "race" };
    }
    // (Round 23) Any of the role's mob kinds the game knows, picked at random (a varied crew).
    const kinds = ids.filter((id) => specOf(id));
    if (kinds.length) return { id: kinds[Math.floor(Math.random() * kinds.length)], via: "mob" };
    return { id: "alien", via: "mob" };
  }

  _spawnOne(role, x, y, z) {
    const r = this.resolve(role);
    let m = null;
    if (r.via === "race") {
      try {
        m = this.game.spawnAlien(r.id, x, y, z, { crew: true });
        if (m && !m.pos) m = null;
      } catch (err) {
        console.warn("MINECLAUDE: an alien race's spawn failed; the old aliens instead", err);
        m = null;
      }
    }
    if (!m) m = this.mobs.spawn(specOf(r.id) ? r.id : "alien", x, y, z);
    return m;
  }

  // The whole crew at their posts.
  spawnAll() {
    this.clear();
    for (const b of this.game.lasers?.bolts || []) this._lastBolt = Math.max(this._lastBolt, b.serial ?? 0);
    for (const [role, x, z, y, name, line, tag] of ROSTER) this.add(role, x, y ?? FY, z, name, line, tag);
  }

  add(role, x, y, z, name, line = null, tag = null) {
    const m = this._spawnOne(role, x, y, z);
    if (!m) return null;
    const c = { m, role, name, line, tag, state: "frozen", t: 0, said: 0, sayT: 2 + Math.random() * 6, dir: Math.random() * Math.PI * 2, hideAt: null, fightT: 0, zapT: 1 + Math.random() * 2, brave: role === "brute" || (role !== "scientist" && Math.random() < 0.4), stuckT: 0, lastPos: new THREE.Vector3(x, y, z), home: { x, y, z }, delay: 0 };
    m.persist = true; // (never despawned: the story's)
    m.crew = c;
    m.ai.target = false;
    m.yaw = Math.atan2(SPOTS.table.x - x, SPOTS.table.z - z);
    m.brainFn = (mm, dt, dist) => this._brain(c, dt, dist);
    this.list.push(c);
    return c;
  }

  clear() {
    for (const c of this.list) {
      const i = this.mobs.mobs.indexOf(c.m);
      if (i >= 0) this.mobs._remove(i);
    }
    this.list.length = 0;
    this.captain = null;
  }

  alive() {
    return this.list.filter((c) => !c.m.dead && !c.m.removed);
  }

  // ---------- Panic ----------

  // Everyone who hears it (within r of `at`) goes to pieces, a moment apart.
  alarm(at, r = PANIC_HEAR) {
    for (const c of this.list) {
      if (c.m.dead || c === this.captain || c.state === "panic" || c.state === "fight") continue;
      const d = c.m.pos.distanceTo(at);
      if (d > r) continue;
      if (c.state === "frozen" || c.state === "hide" || c.state === "plead") this._panic(c, 0.1 + Math.random() * 0.7 + d * 0.01);
    }
  }

  _panic(c, delay = 0) {
    if (c.state !== "panic") this.stats.panics++;
    c.state = "panic";
    c.t = 3 + Math.random() * 3;
    c.delay = delay;
    c.dir = Math.random() * Math.PI * 2;
    c.turnT = 0;
    c.sayT = delay + Math.random() * 0.5;
    c.m.ai.target = false;
  }

  // ---------- Per frame (after the creatures moved) ----------

  update(dt) {
    this.time += dt;
    this._zapT = Math.max(0, this._zapT - dt);
    const player = this.level.player;
    // A player's shot nearby (any bolt of theirs, new since the last frame): panic.
    const bolts = this.game.lasers?.bolts || [];
    let newest = this._lastBolt;
    for (const b of bolts) {
      if ((b.serial ?? 0) <= this._lastBolt || (b.owner !== "player" && b.owner !== "playerufo")) continue;
      newest = Math.max(newest, b.serial ?? 0);
      this.alarm(b.pos || player.position);
    }
    for (const b of bolts) newest = Math.max(newest, b.serial ?? 0);
    this._lastBolt = newest;
    for (const c of this.list) {
      const m = c.m;
      if (m.removed) continue;
      if (m.dead) {
        if (!c.deadSaid) {
          c.deadSaid = true;
          if (Math.random() < 0.6) this.level.say(m, pick(["Tell my mother... she was right...", "Bleep... bloop...", "Worth it.", "I regret nothing! Except this."]), { who: c.name, short: true });
        }
        continue;
      }
      // Hurt by anything: a jolt of panic (it and the ones round it).
      const hurt = m.health < (c.lastHealth ?? m.health);
      c.lastHealth = m.health;
      if (hurt && c !== this.captain) {
        if (c.state !== "panic" || Math.random() < 0.3) this.level.say(m, pick(LINES.hurt), { who: c.name, short: true });
        this._panic(c, 0);
        this.alarm(m.pos, 14);
      }
      this._pose(c, dt);
      // Barks (frozen ones when the player is near).
      c.sayT -= dt;
      if (c.sayT <= 0) this._bark(c);
    }
    this._captainUpdate(dt);
    // (the captain, off in his pod)
    for (const c of this.list) {
      if (!c.removeMe || c.m.removed) continue;
      const i = this.mobs.mobs.indexOf(c.m);
      if (i >= 0) this.mobs._remove(i);
    }
  }

  _bark(c) {
    const m = c.m;
    const p = this.level.player.position;
    const d = m.pos.distanceTo(p);
    c.sayT = 4 + Math.random() * 5;
    if (d > 22 || this.level.busyTalking()) return;
    let line = null;
    if (c.state === "frozen") {
      if (c.tag === "asleep") line = c.said ? pick(["Zzz... mmm... cows...", "Zzz..."]) : c.line;
      else if (!c.said && c.line) line = c.line;
      else if (d < 12) line = pick(LINES.frozen);
    } else if (c.state === "panic" && c.delay <= 0) line = pick(LINES.panic);
    else if (c.state === "hide") line = pick(LINES.hide);
    else if (c.state === "plead") line = pick(LINES.plead);
    else if (c.state === "fight") line = pick(LINES.fight);
    if (!line) return;
    c.said++;
    this.level.say(m, line, { who: c.name });
  }

  // The body language: stiff and twitching (frozen), arms waving (panic),
  // crouched with the hands over the head (hiding), on its knees with the
  // hands up (pleading).
  _pose(c, dt) {
    const m = c.m;
    const P = m.model?.parts;
    const tilt = m.model?.tilt;
    if (!P || !tilt) return;
    const t = this.time + m.id;
    let crouch = 0;
    if (c.state === "frozen") {
      if (c.tag === "asleep") {
        if (P.head) P.head.rotation.x = 0.5;
        crouch = 0.35;
      } else {
        // stiff, arms out a little, a tremble
        if (P.armL) P.armL.rotation.z = -0.25 + Math.sin(t * 31) * 0.03;
        if (P.armR) P.armR.rotation.z = 0.25 + Math.sin(t * 29) * 0.03;
        tilt.rotation.z = Math.sin(t * 23) * 0.015;
        // stun sparkles round the head now and then
        if (Math.random() < dt * 1.5) {
          const e = this.game.effects;
          const h = m.spec.h || 1.7;
          const a = t * 3;
          e?.glow?.spawn?.({ x: m.pos.x + Math.cos(a) * 0.5, y: m.pos.y + h + 0.2, z: m.pos.z + Math.sin(a) * 0.5, vy: 0.3, life: 0.7, size0: 0.14, size1: 0.02, color0: { r: 3, g: 3, b: 0.8 }, alpha: 0.9 });
        }
      }
    } else if (c.state === "panic" && c.delay <= 0) {
      if (P.armL) (P.armL.rotation.x = -2.6 + Math.sin(t * 19) * 0.6), (P.armL.rotation.z = -0.3);
      if (P.armR) (P.armR.rotation.x = -2.6 + Math.sin(t * 19 + 2) * 0.6), (P.armR.rotation.z = 0.3);
      if (P.head) P.head.rotation.z = Math.sin(t * 13) * 0.25;
      tilt.rotation.z = 0;
    } else if (c.state === "hide") {
      crouch = 0.45;
      if (P.armL) (P.armL.rotation.x = -2.9), (P.armL.rotation.z = 0.5);
      if (P.armR) (P.armR.rotation.x = -2.9), (P.armR.rotation.z = -0.5);
      tilt.rotation.z = Math.sin(t * 25) * 0.02;
    } else if (c.state === "plead") {
      crouch = 0.4;
      if (P.armL) (P.armL.rotation.x = -2.8 + Math.sin(t * 9) * 0.25), (P.armL.rotation.z = -0.2);
      if (P.armR) (P.armR.rotation.x = -2.8 + Math.sin(t * 9 + 1) * 0.25), (P.armR.rotation.z = 0.2);
    } else tilt.rotation.z = 0;
    c.crouch = (c.crouch ?? 0) + (crouch - (c.crouch ?? 0)) * Math.min(1, dt * 8);
    const s = m.model.scale ?? 1;
    if (!m.dead) {
      tilt.position.y = -c.crouch * 0.45 * (m.spec.h || 1.7) * 0.5;
      tilt.scale.set(s, s * (1 - c.crouch * 0.25), s);
    }
  }

  // ---------- The brain (mobs.js _think calls it) ----------

  _brain(c, dt, dist) {
    const m = c.m;
    const mobs = this.mobs;
    const player = this.level.player;
    const P = player.position;
    if (c === this.captain) return this._captainBrain(c, dt, dist);
    c.t -= dt;
    const look = _v.set(P.x, P.y + 1.6, P.z);
    switch (c.state) {
      case "frozen":
        return mobs._go(m, dt, dist, 0, 0, 0, c.tag === "asleep" ? null : look, false);
      case "panic": {
        if (c.delay > 0) {
          c.delay -= dt;
          return mobs._go(m, dt, dist, 0, 0, 0, look, true);
        }
        // Zig-zag about, away from the player more often than not.
        c.turnT = (c.turnT ?? 0) - dt;
        const moved = m.pos.distanceTo(c.lastPos);
        c.lastPos.copy(m.pos);
        c.stuckT = moved < dt * 0.5 ? c.stuckT + dt : 0;
        if (c.turnT <= 0 || c.stuckT > 0.4) {
          const away = Math.atan2(m.pos.x - P.x, m.pos.z - P.z);
          c.dir = Math.random() < 0.6 ? away + (Math.random() - 0.5) * 2.2 : Math.random() * Math.PI * 2;
          c.turnT = 0.5 + Math.random() * 0.8;
          c.stuckT = 0;
        }
        if (c.t <= 0) {
          if (c.brave && Math.random() < 0.7) {
            c.state = "fight";
            c.t = 7 + Math.random() * 6;
            c.zapT = 0.6 + Math.random();
            this.level.say(m, pick(LINES.fight), { who: c.name });
          } else {
            c.state = "hide";
            c.hideAt = this._hideSpot(m);
            c.t = 30;
          }
        }
        return mobs._go(m, dt, dist, Math.sin(c.dir), Math.cos(c.dir), (m.spec.chaseSpeed || 3) * 1.15, null, false);
      }
      case "hide": {
        const h = c.hideAt;
        const near = Math.hypot(P.x - m.pos.x, P.z - m.pos.z);
        if (near < 4.5 && Math.abs(P.y - m.pos.y) < 3) {
          c.state = "plead";
          c.sayT = 0.2;
          return mobs._go(m, dt, dist, 0, 0, 0, look, true);
        }
        if (h) {
          const dx = h[0] - m.pos.x;
          const dz = h[1] - m.pos.z;
          const d = Math.hypot(dx, dz);
          const moved = m.pos.distanceTo(c.lastPos);
          c.lastPos.copy(m.pos);
          c.stuckT = moved < dt * 0.4 ? c.stuckT + dt : 0;
          if (d > 0.8 && c.stuckT < 1.5) return mobs._go(m, dt, dist, dx / d, dz / d, (m.spec.chaseSpeed || 3) * 0.95, null, false);
          c.hideAt = null; // there (or as near as it gets)
        }
        return mobs._go(m, dt, dist, 0, 0, 0, null, false);
      }
      case "plead": {
        const near = Math.hypot(P.x - m.pos.x, P.z - m.pos.z);
        if (near > 8) {
          c.state = "hide";
          c.hideAt = null;
        }
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "fight": {
        const dx = P.x - m.pos.x;
        const dz = P.z - m.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        m.ai.target = d < 30;
        if (c.t <= 0) {
          m.ai.target = false;
          c.state = "hide";
          c.hideAt = this._hideSpot(m);
          c.t = 30;
          this.level.say(m, pick(["I'll be over here. Regrouping.", "Tactical retreat! TACTICAL!", "Okay that's enough bravery for today."]), { who: c.name });
          return mobs._go(m, dt, dist, 0, 0, 0, null, false);
        }
        // Keep a respectful distance, sidestepping.
        let gx = 0;
        let gz = 0;
        let speed = 0;
        if (d < 7) (gx = -dx / d), (gz = -dz / d), (speed = m.spec.speed || 1.5);
        else if (d > 18) (gx = dx / d), (gz = dz / d), (speed = m.spec.speed || 1.5);
        else {
          const s = Math.floor(this.time / 1.7 + m.id) % 2 ? 1 : -1;
          gx = (-dz / d) * s;
          gz = (dx / d) * s;
          speed = (m.spec.speed || 1.5) * 0.7;
        }
        c.zapT -= dt;
        if (c.zapT <= 0 && d < 28 && Math.abs(P.y - m.pos.y) < 8) {
          c.zapT = 2.4 + Math.random() * 1.8;
          if (this._zapT <= 0 && this._clear(m)) this.zap(m);
        }
        return mobs._go(m, dt, dist, gx, gz, speed, look, true);
      }
      default:
        return mobs._go(m, dt, dist, 0, 0, 0, null, false);
    }
  }

  _clear(m) {
    try {
      return this.mobs._clearShot(m);
    } catch {
      return true;
    }
  }

  // The nearest hiding place on its level of the ship (else a random spot near).
  _hideSpot(m) {
    let best = null;
    let bd = Infinity;
    const room = roomAt(m.pos.x, m.pos.z);
    for (const h of HIDE_SPOTS) {
      if (roomAt(h[0], h[1]) !== room) continue;
      const d = Math.hypot(h[0] - m.pos.x, h[1] - m.pos.z);
      if (d < bd && d < 22) {
        bd = d;
        best = h;
      }
    }
    // (on a floating platform: hide where it stands, don't run off the edge)
    if (m.pos.y > FY + 0.5 || m.pos.y < FY - 1) return null;
    return best;
  }

  // A feeble zap at the player: ZAP_DAMAGE, slow, wobbly. (The whole crew
  // zaps at most once every ZAP_GAP seconds.)
  zap(m, { damage = ZAP_DAMAGE, speed = 26, color = ZAP_COLOR, spread = 0.09, big = false } = {}) {
    const lasers = this.game.lasers;
    const player = this.level.player;
    if (!lasers || player.dead) return null;
    this._zapT = ZAP_GAP;
    const target = player.getEyePosition().clone();
    target.y -= 0.6;
    let from;
    try {
      from = this.mobs._muzzle(m, _d.copy(target).sub(m.pos).normalize()).clone();
    } catch {
      from = new THREE.Vector3(m.pos.x, m.pos.y + (m.spec.eye || 1.4) - 0.3, m.pos.z);
    }
    const dir = target.sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    m.attack = 0;
    this.stats.zaps++;
    return lasers.fire({ from, dir, color, speed, damage, owner: "alien", cause: "alien", source: m, range: 60, radius: big ? 0.18 : 0.09, length: big ? 1.2 : 0.7, scorch: false });
  }

  // ---------- The captain ----------

  spawnCaptain() {
    const s = SPOTS.chair;
    const c = this.add("captain", s.x, s.y, s.z, "Captain Zorgax", null, "captain");
    if (!c) return null;
    const m = c.m;
    c.state = "waiting";
    c.phase = "waiting";
    m.maxHealth = m.health = 72;
    m.yaw = -Math.PI / 2;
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

  // The boss fight starts (the story: the player walked onto the bridge).
  startCaptain() {
    const c = this.captain;
    if (!c || c.m.dead) return;
    c.phase = "intro";
    c.t = 0;
    c.step = 0;
  }

  _captainUpdate(dt) {
    const c = this.captain;
    if (!c) return;
    const m = c.m;
    if (c.phase === "gone" || c.phase === "flee") return;
    if (this._capeMesh && !m.dead) this._capeMesh.rotation.x = 0.12 + Math.abs(m.walk || 0) * 0.5 + Math.sin(this.time * 4) * 0.04;
    if (m.dead || m.removed) {
      if (c.phase !== "down") {
        c.phase = "down";
        this.level.onCaptainDown("ko");
      }
      return;
    }
    // Low on health: he gives up (no more damage), then runs for the escape pod.
    if (c.phase === "fight" && m.health <= m.maxHealth * 0.3) {
      c.phase = "plead";
      c.t = 0;
      c.step = 0;
      m.invulnerable = 1e9;
      m.ai.target = false;
    }
  }

  _captainBrain(c, dt, dist) {
    const m = c.m;
    const mobs = this.mobs;
    const P = this.level.player.position;
    const look = _v.set(P.x, P.y + 1.6, P.z);
    const say = (t) => this.level.say(m, t, { who: "Captain Zorgax", captain: true });
    c.t += dt;
    switch (c.phase) {
      case "waiting":
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      case "intro": {
        const lines = [
          [0, "So. The specimen has escaped."],
          [3, "I am Captain Zorgax of the Glorbon Fleet, and this is MY saucer!"],
          [6.5, "Crew! Seize it! ...Crew? Where is everyone?"],
          [9.5, "Fine. I will do this myself. In my GOOD cape."],
        ];
        while (c.step < lines.length && c.t >= lines[c.step][0]) say(lines[c.step++][1]);
        // (shot during the speech: straight to the fight)
        if (m.health < m.maxHealth || c.t > 12) {
          if (m.health < m.maxHealth) say("You interrupted my SPEECH!");
          c.phase = "fight";
          c.t = 0;
          c.volleyT = 1.5;
          c.tauntT = 4;
          c.hideT = 9;
          this.level.onCaptainFight();
        }
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "fight": {
        const dx = P.x - m.pos.x;
        const dz = P.z - m.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        m.ai.target = true;
        c.tauntT -= dt;
        if (c.tauntT <= 0) {
          c.tauntT = 5 + Math.random() * 3;
          say(pick(["Feel the power of my Executive Zapper!", "I went to Space Academy for this!", "You're scuffing my floors!", "Hold still, I'm trying to look cool!", "Ha! Missed me! ...Wait, did I miss you?"]));
        }
        // Now and then he ducks behind his chair for a bit.
        c.hideT -= dt;
        if (c.hideT <= 0) {
          c.hideT = 10 + Math.random() * 4;
          c.ducking = 2.5;
          say(pick(["You can't see me! I'm the chair!", "Time out! TIME OUT!"]));
        }
        if (c.ducking > 0) {
          c.ducking -= dt;
          const ch = SPOTS.chair;
          const bx = ch.x - 2.2 - m.pos.x;
          const bz = ch.z - m.pos.z;
          const bd = Math.hypot(bx, bz);
          m.ai.target = false;
          if (bd > 0.6) return mobs._go(m, dt, dist, bx / bd, bz / bd, (m.spec.chaseSpeed || 2.3) * 1.3, null, false);
          return mobs._go(m, dt, dist, 0, 0, 0, look, false);
        }
        // Strafing round the dais; three slow zaps a volley.
        const s = Math.floor(c.t / 2.6) % 2 ? 1 : -1;
        let gx = (-dz / d) * s * 0.7;
        let gz = (dx / d) * s * 0.7;
        if (d < 6) (gx -= dx / d), (gz -= dz / d);
        else if (d > 16) (gx += dx / d), (gz += dz / d);
        // (he stays on the bridge)
        if (m.pos.x < 174) gx += 1;
        c.volleyT -= dt;
        if (c.volleyT <= 0) {
          c.volley = 3;
          c.volleyT = 2.8 + Math.random();
          c.shotT = 0;
        }
        if (c.volley > 0) {
          c.shotT -= dt;
          if (c.shotT <= 0) {
            c.volley--;
            c.shotT = 0.28;
            this._zapT = 0;
            this.zap(m, { speed: 20, color: CAPTAIN_ZAP_COLOR, spread: 0.12, big: true });
          }
        }
        return mobs._go(m, dt, dist, gx, gz, (m.spec.speed || 1.2) * 1.2, look, true);
      }
      case "plead": {
        const lines = [
          [0, "Okay, okay! Truce! TRUCE!"],
          [2.8, "The keys are in the ignition! The steering is a bit sticky!"],
          [6, "Captain's log: I quit."],
        ];
        while (c.step < lines.length && c.t >= lines[c.step][0]) say(lines[c.step++][1]);
        c.state = "plead";
        if (c.t > 6.5) {
          c.phase = "flee";
          c.t = 0;
          c.state = "panic";
          this.level.onCaptainDown("surrender");
        }
        return mobs._go(m, dt, dist, 0, 0, 0, look, true);
      }
      case "flee": {
        // To the escape pod's hatch, then gone (js/ufo-interior.js launches it).
        c.state = "panic";
        const pod = SPOTS.pod;
        const dx = pod.x - m.pos.x;
        const dz = pod.z + 2 - m.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.5 || c.t > 9) {
          this.level.launchPod(m);
          c.removeMe = true;
          c.phase = "gone";
          return mobs._go(m, dt, dist, 0, 0, 0, null, false);
        }
        return mobs._go(m, dt, dist, dx / d, dz / d, (m.spec.chaseSpeed || 2.3) * 1.4, null, false);
      }
      default:
        return mobs._go(m, dt, dist, 0, 0, 0, null, false);
    }
  }
}
