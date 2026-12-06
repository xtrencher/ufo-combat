// (Round 23; Round 24: PROTECT NORI) Swallowed by a UFO: sometimes
// (SWALLOW_CHANCE of the abductions that reach the ship, never in a world's
// first minutes; the UFOs settings' "Swallowed by a UFO" row: sometimes /
// always / never) the player isn't lost to the tractor beam: they wake up
// INSIDE the ship. A small saucer, impossibly huge inside
// (js/ufo-interior-level.js: a pocket dimension), and a hard little level:
//   wake-up   a fade from white, a ringing in the ears, blurry eyes clearing,
//             on the operating table, Nori on the next one (always: she is
//             brought along, or turns up, whether she was with the player or
//             not); the crew is stunned stiff for a moment, talking;
//   the fight PROTECT NORI (her health bar on screen): the lab -> the
//             corridor -> the armory (the weapon locker: the ZAP-O-MATIC 3000
//             and the Splatter-Zapper, on loan) -> the gravity hall -> the
//             high bridge -> Captain Zorgax (a boss with phases, adds and the
//             bridge's floor grid) -> seize the controls (F at the console).
//             The aliens fight for real (js/ufo-interior-crew.js: every
//             race's real weapon, at Nori as well as the player); Nori keeps
//             close and hides behind cover (js/ufo-interior-mission.js).
//             Each story beat is a checkpoint (STAGES): if Nori goes down, or
//             the player does, a short dramatic beat and both start that beat
//             again (nothing of the player's own is lost: the level catches
//             the blow that would have killed them). Medkits heal Nori (H by
//             her), health packs the player, ammo cells the shotgun.
//   ending    a flash of white and the player is back over the Overworld
//             where they were taken, flying THAT saucer (js/vehicle-ufo.js,
//             the cockpit view if it has one), theirs to keep; Nori rides along.
// The look: js/ufo-interior-scene.js. The engine's hum, the ringing, the
// crew's chirps: here (Web Audio).
//
// Saves: nothing of the level is kept. A save made inside is a save on the
// ground where the player was taken (with a "was it a dream?" on the next
// load: the ship's loaned weapons gone, the player's own things back); a
// guest's things too (playerData). Dying inside some other way (a pierce)
// respawns as anywhere (the Overworld); the level is over. Online: the
// swallowed player plays it on their own machine (a dimension of its own:
// the others see them vanish, and later see the saucer they fly, shared as
// any piloted UFO); the other players are not touched.
import * as THREE from "three";
import { UFO_DIM, UFO_DIM_CODE, FY, DECK, HALL, BRIDGE, SPOTS, LIFTS, JARS, JAR_R, JAR_RADIUS, LAB, BOUNDS, roomAt, STAGES } from "./ufo-interior-level.js";
import { UfoInteriorScene } from "./ufo-interior-scene.js";
import { UfoCrew } from "./ufo-interior-crew.js";
import { NoriEscort, Pickups, Loadout, GridHazard, NORI_HP, MEDKIT_HEAL, MEDKIT_MAX, HEALTH_PACK, SHELLS, isLoan } from "./ufo-interior-mission.js";
import { alienFx } from "./alien-races.js";
import { makeStack } from "./inventory.js";

export const SWALLOW_CHANCE = 0.35;
export const SWALLOW_MIN_PLAY = 180; // seconds of play in a world before it can happen
const OVERWORLD = "overworld";
const WAKE_TIME = 7.5;
const FIELD_FALL = 7; // blocks/s: the gravity hall's field holds a fall to this
const INTRO_STUN = 3.5; // seconds the lab's crew stays stunned after the player is up
const DOWN_TIME = 2.8; // the failure's beat, before the checkpoint
const START_MEDKITS = 1;
const LOCKER_MEDKITS = 2;
const DOORS = [["lab", SPOTS.labDoor], ["hall", SPOTS.hallDoor], ["bridge", SPOTS.bridgeDoor]];
const ENTER_LINES = ["Security team, reporting!", "Reinforcements! Sorry we're late!", "Who called security? Oh. Us.", "There they are! Get them!", "Back on the table, specimens!"];
const pick = (l) => l[Math.floor(Math.random() * l.length)];

function el(tag, css, parent = document.body) {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export class UfoInterior {
  // game: main.js's game object; extra: { dims, mp, net }.
  constructor(game, extra = {}) {
    this.game = game;
    this.dims = extra.dims || game.dims;
    this.mp = extra.mp || null;
    this.player = game.player;
    this.active = false;
    this.phase = "idle";
    this.t = 0;
    this.ret = null; // where it happened: { x, y, z, ground, ufo: { spec, radius, style, pos, yaw } }
    this.scene = null;
    this.crew = null;
    this.nori = null;
    this.pickups = null;
    this.loadout = null;
    this.grid = null;
    this.force = null; // tests: true/false overrides the dice once
    this.godPlayer = false; // tests: the player takes no damage (Nori does)
    this.stats = { started: 0, finished: 0, lastChance: null };
    this._sayQueue = [];
    this._bubbles = [];
    this._ui = null;
    this._sound = null;
    this._dream = false;
    this.events = []; // (for the tests: the story's beats as they happen)
    this.beats = {};
    this._resetMission();
    if (this.dims) this.dims.onChange.push((dim, from) => this._dimChanged(dim, from));
    if (typeof window !== "undefined") window.addEventListener("keydown", (e) => this._key(e));
    this._hook();
  }

  get inside() {
    return this.dims?.dim === UFO_DIM;
  }
  get lifting() {
    return !!this._lifting;
  }
  get stageId() {
    return this.stage?.id || null;
  }

  _resetMission() {
    this.stageIdx = -1;
    this.stage = null;
    this.stageT = 0;
    this.gs = {};
    this.signals = {};
    this.flags = {}; // (kept across a checkpoint: the locker opened)
    this.opened = new Map(); // stage index -> the group ids spawned before it began
    this.doorsOpen = { lab: false, hall: false, bridge: false };
    this._doorT = {};
    this.cleared = false;
    this.medkits = 0;
    this.snapshot = null;
    this.downing = false;
    this.downT = 0;
    this.downWhy = null;
    this.noriOn = false;
    this._introT = 0;
    this._toasts = new Map();
    this.mission = {
      fails: { nori: 0, player: 0 },
      restarts: 0,
      playerHits: 0,
      playerDamage: 0,
      medkitsUsed: 0,
      noriDamage: 0,
      healthTaken: 0,
      groups: 0,
      stageAt: {},
      clearedAt: {},
      drops: 0,
    };
  }

  // ---------- The dice ----------

  // The chance an abduction now swallows the player (0-1), with why not.
  chance() {
    const g = this.game;
    let mode = "normal";
    try {
      mode = g.settingsPanel?.get?.("ufos.swallow") ?? "normal";
    } catch {
      mode = "normal";
    }
    if (this.force === true) mode = "always";
    if (this.force === false || mode === "never") return { p: 0, why: "off" };
    const p = this.player;
    const d = this.dims;
    if (this.active) return { p: 0, why: "already inside" };
    if (!d?.enabled || d.dim !== OVERWORLD || d.pending) return { p: 0, why: "not in the Overworld" };
    if (p.creative || p.dead || p.vehicle) return { p: 0, why: "creative, dead or seated" };
    if (g.mods && !g.mods.enabled) return { p: 0, why: "mods off" };
    if (this.mp?.mode === "dogfight") return { p: 0, why: "dogfight" };
    if (mode === "always") return { p: 1, why: "always" };
    const played = g.stats?.world?.playTime ?? 0;
    if (played < SWALLOW_MIN_PLAY) return { p: 0, why: "too early in the world" };
    return { p: SWALLOW_CHANCE, why: "normal" };
  }

  // From the UFOs' abduction (main.js ufos.onAbductPlayer): true if the
  // player was swallowed (no death then).
  tryStart(u) {
    const c = this.chance();
    this.stats.lastChance = c;
    if (this.force !== null && this.force !== undefined) this.force = null;
    if (!(c.p > 0) || Math.random() >= c.p) return false;
    return this.start(u);
  }

  // Into the ship. u: the swallowing UFO (or null: a saucer of a random kind).
  start(u = null) {
    const p = this.player;
    const d = this.dims;
    if (this.active || !d?.enabled || d.pending || p.vehicle || p.dead) return false;
    const pos = p.position;
    const w = this.game.world;
    let ground = pos.y;
    try {
      const top = w.surfaceY?.(Math.floor(pos.x), Math.floor(pos.z));
      if (Number.isFinite(top) && top >= 0) ground = top + 1;
    } catch {
      // (the column isn't loaded: where they stand)
    }
    const up = u?.pos ? u.pos.clone() : pos.clone().setY(pos.y + 20);
    this.ret = {
      x: pos.x,
      y: ground,
      z: pos.z,
      ufo: {
        spec: u?.spec ? { design: u.spec.design, seed: u.spec.seed | 0, glow: !!u.spec.glow } : null,
        design: u?.design || "saucer",
        radius: Math.max(3, Math.min(12, u?.radius || 5)),
        style: u?.style,
        pos: [up.x, Math.max(up.y, ground + 14), up.z],
        yaw: p.yaw,
      },
    };
    // The ship that took them flies off (it is theirs, later).
    if (u && !u.net && u.state !== "gone" && !u.missionTarget) {
      u.noLeave = true;
      try {
        this.game.ufos?._leave?.(u);
      } catch {
        u.state = "gone";
      }
    }
    p.velocity.set(0, 0, 0);
    const T = SPOTS.table;
    if (!d.travel(UFO_DIM, T.x, T.y, T.z, { place: "exact", yaw: T.yaw })) {
      this.ret = null;
      return false;
    }
    this.active = true;
    this.phase = "entering";
    this.t = 0;
    this.beats = {};
    this.stats.started++;
    this.events.length = 0;
    this._resetMission();
    this._event("swallowed");
    this._ensureUi();
    this._white(1, 0.25);
    this._blur(16);
    this._sounds()?.whoosh();
    this.game.stats?.add?.("ufoSwallowed");
    return true;
  }

  _event(name) {
    this.events.push({ name, t: Math.round(this.t * 100) / 100 });
    if (this.events.length > 200) this.events.shift();
  }

  // ---------- Per frame (main.js, at the end of the step) ----------

  update(dt, running) {
    if (this._dream && running && this.game.gameState === "playing") {
      this._dream = false;
      this._purgeLoans(this._dreamStash);
      this._dreamStash = null;
      this.game.toast?.("You wake up on the ground with a splitting headache. Cows? A saucer? Was it all a dream?", 6);
    }
    // In the ship's dimension without a level (a respawn next to a friend in
    // it, a level cut short): back to the Overworld.
    if (!this.active) {
      if (this.inside && !this.dims.pending && running && !this.player.dead) this._bail();
      if (running) this._afterward(dt);
      this._fadeUi(dt);
      return;
    }
    this.t += dt;
    this._sound?.update(dt, this);
    if (this.phase === "entering") {
      if (this.dims.pending) return;
      if (!this.inside) return this._abort();
      this._arrive();
      return;
    }
    if (this.phase === "leaving") return this._leaving(dt);
    if (!this.inside) return;
    const p = this.player;
    if (p.dead) {
      this.phase = "dead";
      this._ui && (this._ui.obj.style.opacity = "0");
      return;
    }
    this.scene?.update(dt, this.game.camera);
    if (running) {
      this.nori?.own?.update(dt, true);
      this.crew?.update(dt);
      if (this.phase === "down") this._downStep(dt);
      else {
        this._world(dt);
        this._story(dt);
        this.grid?.update(dt);
      }
      this.pickups?.update(dt);
      this.loadout?.update(dt);
      this._orbHits();
      this._hud(dt);
    }
    this._ui && this._updateBubbles();
    this._fadeUi(dt);
  }

  // Arrived in the ship: the decoration, Nori, the crew, the wake-up.
  _arrive() {
    const g = this.game;
    this.phase = "wake";
    this.t = 0;
    try {
      this.scene = new UfoInteriorScene(g);
    } catch (err) {
      console.error("MINECLAUDE: the UFO's inside could not be built", err);
      this.scene = null;
    }
    this.crew = new UfoCrew(this);
    this.nori = new NoriEscort(this);
    this.pickups = new Pickups(this);
    this.loadout = new Loadout(this);
    this.grid = new GridHazard(this);
    for (const [name] of DOORS) this.scene?.setDoor(name, false);
    this._installDrops();
    const p = this.player;
    const T = SPOTS.table;
    p.position.set(T.x, T.y, T.z);
    p.velocity.set(0, 0, 0);
    p.yaw = T.yaw;
    p.pitch = 1.4;
    p._airborneMaxY = null;
    p.enabled = false;
    this._white(1, 0);
    this._blur(16);
    this._sounds()?.ring();
    this._sounds()?.humOn();
    // Nori wakes on the next table (always: brought along, or here anyway).
    const T2 = SPOTS.table2;
    this.noriOn = this.nori.place(T2, { sit: true, yaw: T2.yaw });
    if (!this.noriOn) console.warn("MINECLAUDE: Nori couldn't be placed in the ship");
    // The lab's crew, stunned stiff (the comic wake-up); the captain on his bridge.
    const S0 = STAGES[0];
    const pre = new Set();
    for (const grp of S0.groups) {
      if (grp.when !== "start" || grp.via !== "post") continue;
      this._spawnGroup(S0, grp, { state: "intro", silent: true });
      pre.add(grp.id);
    }
    this.opened.set(0, pre);
    this._spawnCaptain();
    this.medkits = START_MEDKITS;
    this.pickups.setStage(S0);
    this._missionUi(true);
    this._event("wake");
  }

  _spawnCaptain() {
    if (!this.crew) return;
    if (this.crew.captain && !this.crew.captain.m.dead && !this.crew.captain.m.removed) return;
    this.crew.captain = null;
    this.crew.spawnCaptain();
  }

  _companion() {
    const c = this.game.companion;
    if (!c || typeof c !== "object") return null;
    if (c.active === false || c.present === false || c.dismissed || c.dead) return null;
    return c;
  }

  // The level's hooks into the game (once; idle while there is no level).
  _hook() {
    const g = this.game;
    const p = this.player;
    // The blow that would kill the player: the level's failure instead (nothing lost).
    if (p) {
      const prev = p.damageFilter;
      p.damageFilter = (amount, cause, from) => {
        let a = prev ? prev(amount, cause, from) : amount;
        if (!this.active || !this.inside || a <= 0) return a;
        if (/saurian/.test(cause || "")) a *= 0.6; // (the grenades' blasts: a little gentler in here)
        this.mission.playerHits++;
        this.mission.playerDamage += a;
        if (this.downing || this.phase === "leaving" || this.godPlayer) return 0;
        if (this.phase === "fight" && a >= p.health + (p.absorption || 0) - 0.01) {
          this._fail("player");
          return 0;
        }
        return a;
      };
    }
    // The Splatter-Zapper (a loaned laser blaster): a pump of nine pellets per click.
    const w = g.weapons;
    if (w?.press && !w._ufoiWrapped) {
      w._ufoiWrapped = true;
      const press = w.press.bind(w);
      w.press = (kind) => {
        if (this.active && this.inside && kind === "blaster" && this.loadout?.holdingScatter()) {
          if (w.enabled !== false && !this.downing) this.loadout.fireScatter();
          return;
        }
        return press(kind);
      };
    }
    // The closed doors stop bolts (both ways).
    g.lasers?.addProvider?.({
      ignores: () => !this.active || !this.inside,
      raycast: (o, d, maxDist) => {
        let best = null;
        for (const [name, s] of DOORS) {
          if (this._doorIsOpen(name) || Math.abs(d.x) < 1e-6) continue;
          const t = (s.x - o.x) / d.x;
          if (t < 0 || t > maxDist) continue;
          const y = o.y + d.y * t;
          const z = o.z + d.z * t;
          if (Math.abs(z - s.z) > s.w / 2 + 0.4 || y < FY - 0.5 || y > FY + s.h + 0.4) continue;
          if (!best || t < best.distance) best = { distance: t, hit: () => {} };
        }
        return best;
      },
    });
    // Blasts in here break nothing (the hull); a grenade is a little gentler on Nori.
    const fx = g.effects;
    if (fx?.explode && !fx._ufoiWrapped) {
      fx._ufoiWrapped = true;
      const explode = fx.explode.bind(fx);
      fx.explode = (pos, opts = {}) => {
        if (!this.active || !this.inside) return explode(pos, opts);
        const n = this.nori?.m;
        const before = n && !n.dead ? n.health : null;
        const r = explode(pos, { ...opts, carve: false });
        if (before !== null && !n.dead && n.health < before && /saurian/.test(opts.source || "")) n.health += (before - n.health) * 0.4;
        return r;
      };
    }
  }

  // The crew drop nothing of the overworld's (a health pack or an ammo cell now and then instead).
  _installDrops() {
    const mobs = this.game.mobs;
    if (!mobs || this._dropsHook) return;
    const prev = mobs.keepDrops;
    const fn = (m) => (m.crew ? false : prev ? prev(m) : true);
    mobs.keepDrops = fn;
    // (nor the missions' loot for every crew member shot: 60-odd a level; the captain's, yes)
    const prevKill = mobs.onKill;
    const kill = (m, byPlayer) => (m.crew && m.crew !== this.crew?.captain ? undefined : prevKill?.(m, byPlayer));
    mobs.onKill = kill;
    this._dropsHook = { fn, prev, kill, prevKill };
  }
  _removeDrops() {
    const mobs = this.game.mobs;
    const h = this._dropsHook;
    if (!h) return;
    if (mobs.keepDrops === h.fn) mobs.keepDrops = h.prev;
    if (mobs.onKill === h.kill) mobs.onKill = h.prevKill;
    this._dropsHook = null;
  }

  _doorIsOpen(name) {
    if (this.scene) return this.scene.doorOpen(name);
    return !!this.doorsOpen[name] || (this._doorT[name] ?? 0) > 0;
  }

  // The ship's own rules: the doors, the jars and the engine to bump into,
  // the gravity hall's field and lifts, the bounds.
  _world(dt) {
    const p = this.player;
    const pos = p.position;
    // The crew stay behind closed doors as well.
    if (this.crew) {
      for (const c of this.crew.list) {
        if (c.m.dead || c.m.removed || c.state === "enter") continue;
        this._doorClamp(c.m.pos, c.m.vel, (c.doorSide ||= {}));
      }
    }
    if (!p.enabled || p.vehicle) return;
    // Out of the ship (dug through? glitched?): back to the last safe spot.
    if (pos.x < BOUNDS.x0 || pos.x > BOUNDS.x1 || pos.z < BOUNDS.z0 || pos.z > BOUNDS.z1 || pos.y < BOUNDS.y0 || pos.y > BOUNDS.y1) {
      const s = this._safe || this.stage?.cp || SPOTS.table;
      p.position.set(s.x, s.y, s.z);
      p.velocity.set(0, 0, 0);
      p._airborneMaxY = null;
      this.game.toast?.("The ship's field puts you back. Nice try.", 2.5);
      return;
    }
    // The doors: closed ones are a wall of force.
    this._doorClamp(pos, p.velocity, (this._doorSide ||= {}));
    // The jars and the engine core: solid cylinders.
    const pushOut = (cx, cz, r, y0, y1) => {
      if (pos.y > y1 || pos.y + 1.8 < y0) return;
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d = Math.hypot(dx, dz);
      const R = r + 0.35;
      if (d < R && d > 1e-4) {
        pos.x = cx + (dx / d) * R;
        pos.z = cz + (dz / d) * R;
      }
    };
    if (pos.x < LAB.wall) for (const [a] of JARS) pushOut(LAB.x + Math.cos(a) * JAR_R, LAB.z + Math.sin(a) * JAR_R, JAR_RADIUS + 0.1, FY, FY + 4.3);
    const E = SPOTS.engine;
    pushOut(E.x, E.z, E.r * 0.6, E.y0, E.y1);
    // The gravity hall: a fall is held to a gentle drift (no fall damage);
    // the lifts carry whoever stands in them up.
    const inHall = pos.x > HALL.x0 - 0.5 && pos.x < HALL.x1 + 0.5;
    if (inHall) {
      if (p.velocity.y < -FIELD_FALL) p.velocity.y = -FIELD_FALL;
      if (p.velocity.y < 0) p._airborneMaxY = null;
    }
    let lifted = false;
    for (const l of LIFTS) {
      const d = Math.hypot(pos.x - l.x, pos.z - l.z);
      if (d > l.r || pos.y < l.y0 - 0.6 || pos.y > l.y1 + 0.5) continue;
      lifted = true;
      const top = pos.y > l.y1 - 1.2;
      p.beamLift = top ? 1.2 : 7;
      const k = top ? 0.5 : 0.25;
      const tx = top ? l.exit.x : l.x;
      const tz = top ? l.exit.z : l.z;
      p.beamPull.set((tx - pos.x) * k * dt * 10, 0, (tz - pos.z) * k * dt * 10);
      p._airborneMaxY = null;
      if (!this._lifting) {
        this._lifting = true;
        this._sounds()?.lift();
      }
    }
    if (!lifted) this._lifting = false;
    // A safe spot to come back to (on a floor, not in a lift).
    if (p.onGround && !lifted && pos.y >= FY - 0.2 && pos.y < FY + 13) this._safe = { x: pos.x, y: pos.y + 0.05, z: pos.z };
  }

  // Keeps pos on its side of each closed door (side: where it was last seen).
  _doorClamp(pos, vel, side) {
    for (const [name, s] of DOORS) {
      if (this._doorIsOpen(name)) {
        side[name] = undefined;
        continue;
      }
      if (Math.abs(pos.z - s.z) > s.w / 2 + 0.6 || pos.y > FY + s.h + 0.5 || pos.y < FY - 1.5) continue;
      let sd = side[name] ?? (Math.sign(pos.x - s.x) || -1);
      // Far on the other side all at once: a teleport (a checkpoint), not a walk through.
      if (Math.abs(pos.x - s.x) > 4 && Math.sign(pos.x - s.x) !== sd) sd = Math.sign(pos.x - s.x);
      if (Math.abs(pos.x - s.x) < 1.4 || Math.sign(pos.x - s.x) !== sd) {
        pos.x = s.x + (sd < 0 ? -1.4 : 1.4);
        if (vel && vel.x * sd < 0) vel.x = 0;
      }
      side[name] = sd;
    }
  }

  // ---------- The story ----------

  _story(dt) {
    const p = this.player;
    const pos = p.position;
    const B = this.beats;
    const crewSay = (i, text) => {
      const c = this.crew?.list[i];
      if (c && !c.m.dead) {
        c.said++;
        this.say(c.m, text, { who: c.name });
      }
    };
    if (this.phase === "wake") {
      // Fade from white, the ringing, the blur clearing; lying on the table, then sitting up.
      const t = this.t;
      this._white(Math.max(0, 1 - Math.max(0, t - 0.4) / 2.8));
      this._blur(Math.max(0, 16 * (1 - Math.max(0, t - 0.8) / 4.2)));
      const up = THREE.MathUtils.smoothstep(t, 4.6, 6.6);
      const T = SPOTS.table;
      p.position.set(T.x, T.y, T.z);
      p.velocity.set(0, 0, 0);
      p.pitch = 1.4 * (1 - up) + Math.sin(t * 0.9) * 0.04 * (1 - up);
      p.yaw = T.yaw + Math.sin(t * 0.6) * 0.15 * (1 - up);
      p.syncCamera?.();
      if (!B.think && t > 1.2) (B.think = 1), this.say(null, "...ugh. Where am I? Why is everything humming?", { who: "You", self: true });
      if (!B.w1 && t > 3.2) (B.w1 = 1), crewSay(2, "Zorp, the specimens are AWAKE. Both of them.");
      if (!B.w2 && t > 4.8) (B.w2 = 1), crewSay(0, "Act natural. ACT NATURAL.");
      if (!B.w3 && t > 6.3) (B.w3 = 1), crewSay(1, "Who forgot to lock the tables again?");
      if (t >= WAKE_TIME) {
        this._white(0);
        this._blur(0);
        p.enabled = true;
        p.pitch = 0;
        this.phase = "fight";
        this._sounds()?.stopRing();
        this.nori?.standUp();
        this.nori?.say("wake", true);
        this.loadout?.giveLab();
        this._introT = INTRO_STUN;
        this._beginStage(0);
        this._event("lab");
        B.trayT = this.t + 2.2;
      }
      return;
    }
    if (this.phase === "fight") this._fight(dt);
    // The controls.
    if (this.phase === "controls") {
      const pl = SPOTS.pilot;
      const near = Math.hypot(pos.x - pl.x, pos.z - pl.z) < 3.2 && Math.abs(pos.y - FY) < 2;
      this._hint(near ? "Press F to seize the controls" : "");
      if (near && (this._fPressed || this.t - (B.nearT ?? (B.nearT = this.t)) > 6)) this.seize();
      if (!near) B.nearT = this.t;
      this._fPressed = false;
    }
  }

  // The fight, stage by stage.
  _fight(dt) {
    const p = this.player;
    const pos = p.position;
    const B = this.beats;
    const crew = this.crew;
    const S = this.stage;
    if (!S || !crew) return;
    this.stageT += dt;
    crew.dmgScale = S.dmg;
    crew.limits.player = S.tokens[0];
    crew.limits.nori = S.tokens[1];
    if (this._introT > 0 && (this._introT -= dt) <= 0) crew.wakeUp("lab");
    if (B.trayT && this.t > B.trayT) {
      B.trayT = 0;
      this.nori?.say("tray", true);
    }
    // Nori down: the mission fails.
    if (this.noriOn && this.nori?.c && !this.nori.alive) return this._fail("nori");
    // A later stage's beat reached (the next checkpoint).
    for (let i = STAGES.length - 1; i > this.stageIdx; i--) {
      if (this._entered(STAGES[i], pos)) {
        this._beginStage(i);
        return;
      }
    }
    // The stage's groups: in when their moment comes.
    for (const grp of S.groups) {
      if (this.gs[grp.id]?.spawned) continue;
      if (this._due(grp)) this._spawnGroup(S, grp);
    }
    // Cleared?
    if (!this.cleared && S.id !== "boss" && S.groups.every((grp) => this.gs[grp.id]?.spawned) && this._aliveIn(S.id) === 0) this._clearStage();
    // The weapon locker.
    const L = SPOTS.locker;
    if (!this.flags.locker && Math.hypot(pos.x - L.x, pos.z - (L.z + 0.6)) < 3.4 && Math.abs(pos.y - FY) < 2) {
      this.flags.locker = 1;
      B.lockerT = this.t;
      this.scene?.openLocker();
      this._sounds()?.door();
    }
    if (this.flags.locker === 1 && this.t - B.lockerT > 0.9) {
      this.flags.locker = 2;
      this.loadout?.giveLocker();
      this.scene?.takeGun();
      const got = Math.min(MEDKIT_MAX, this.medkits + LOCKER_MEDKITS) - this.medkits;
      this.medkits += got;
      this.game.toast?.(`The ZAP-O-MATIC 3000 (a raygun) and the Splatter-Zapper (a shotgun: R reloads)${got ? ` + ${got} medkit${got > 1 ? "s" : ""}` : ""}!`, 5);
      this.game.audio?.playPickup?.();
      this._sounds()?.alarm();
      this.say(null, "Attention crew: the specimen has the ZAP-O-MATIC. All security to the armory!", { who: "Ship's computer", pa: true });
      this._signal("locker");
      this._event("weapon");
    }
    // The doors opened for the crew close again behind them.
    for (const name of Object.keys(this._doorT)) {
      if (this.doorsOpen[name]) {
        delete this._doorT[name];
        continue;
      }
      this._doorT[name] -= dt;
      if (this._doorT[name] > 0) continue;
      const s = DOORS.find((d) => d[0] === name)[1];
      const busy = crew.list.some((c) => !c.m.dead && !c.m.removed && c.state === "enter" && Math.abs(c.m.pos.x - s.x) < 3) || Math.abs(pos.x - s.x) < 1.6;
      if (busy && this._doorT[name] > -6) continue;
      delete this._doorT[name];
      this.scene?.setDoor(name, false);
      this._sounds()?.door();
    }
    if (S.id === "boss") this._bossBar(true);
  }

  _entered(S, pos) {
    const e = S.enter;
    if (!e) return false;
    if (e.y !== undefined) return pos.y >= e.y && pos.x >= e.x0 && pos.x <= e.x1;
    return pos.x >= e.x && pos.y > FY - 3 && pos.y < FY + 8;
  }

  // A group's moment: start, an event, or the group before it thinned out / time / the player's way.
  _due(grp) {
    const w = grp.when;
    if (w === "start") return true;
    if (w.event) {
      const s = this.signals[w.event];
      if (s !== undefined) return this.stageT >= s + 0.6;
      return !!this.flags[w.event] && this.stageT > 3; // (after a restart: the alarm again)
    }
    if (w.x !== undefined && this.player.position.x >= w.x) return true;
    if (w.after) {
      const st = this.gs[w.after];
      if (!st?.spawned) return false;
      if (this._aliveIn(this.stage.id, w.after) <= (w.left ?? 0)) return true;
      if (w.or !== undefined && this.stageT - st.t >= w.or) return true;
      return false;
    }
    return w.or !== undefined && this.stageT >= w.or;
  }

  _aliveIn(stage, group = null) {
    if (!this.crew) return 0;
    return this.crew.alive((c) => c.stage === stage && (!group || c.group === group) && c !== this.crew.captain).length;
  }

  _signal(name) {
    this.signals[name] = this.stageT;
    this._event(name);
  }

  // A stage's posted crew, there before the stage begins (the door ahead opened).
  _openStage(i) {
    if (i < 0 || i >= STAGES.length || this.opened.has(i)) return;
    const S = STAGES[i];
    const pre = new Set();
    for (const grp of S.groups) {
      if (grp.when !== "start" || grp.via !== "post") continue;
      this._spawnGroup(S, grp, { silent: true });
      pre.add(grp.id);
    }
    this.opened.set(i, pre);
  }

  // A beat of the story: its checkpoint, its crew, its pickups.
  _beginStage(i, restart = false) {
    const S = STAGES[i];
    this.stageIdx = i;
    this.stage = S;
    this.stageT = 0;
    this.signals = {};
    this.cleared = false;
    if (!restart) this._openStage(i);
    const pre = this.opened.get(i) || new Set();
    this.gs = {};
    for (const grp of S.groups) this.gs[grp.id] = pre.has(grp.id) ? { spawned: true, t: 0 } : { spawned: false, t: 0 };
    for (const grp of S.groups) if (grp.when === "start" && !this.gs[grp.id].spawned) this._spawnGroup(S, grp);
    this.snapshot = { medkits: this.medkits, shells: this.loadout?.snapshot() };
    this.pickups?.setStage(S);
    this._objective(S.objective, S.sub);
    this.mission.stageAt[S.id] ??= Math.round(this.t * 10) / 10;
    this._event(`stage_${S.id}`);
    if (S.id === "boss") {
      // The bridge seals behind the player; the captain's speech.
      this.doorsOpen.bridge = false;
      this.scene?.setDoor("bridge", false);
      this._sounds()?.door();
      this._bossBar(true);
      this.nori?.say("boss", true);
      this._event("boss");
      if (this.crew?.captain && !this.crew.captain.m.dead) this.crew.startCaptain();
      else this.onCaptainDown("missing");
    } else this.grid?.stop();
  }

  // Every hostile of the stage down: the way on.
  _clearStage() {
    const S = this.stage;
    this.cleared = true;
    this.mission.clearedAt[S.id] = Math.round(this.t * 10) / 10;
    this._event(`clear_${S.id}`);
    this._objective(S.clearObjective, S.id === "armory" && !this.flags.locker ? "Grab the weapons first!" : "");
    this.nori?.say("clear");
    const door = { lab: "lab", armory: "hall", hall2: "bridge" }[S.id];
    if (door) this._openDoor(door);
    this._openStage(this.stageIdx + 1);
  }

  _openDoor(name) {
    this.doorsOpen[name] = true;
    delete this._doorT[name];
    this.scene?.setDoor(name, true);
    this._sounds()?.door();
    this._event(`door_${name}`);
  }

  // A door opened for the crew's way in (it closes behind them).
  _crewDoor(name) {
    if (this.doorsOpen[name]) return;
    this.scene?.setDoor(name, true);
    this._doorT[name] = 5;
    this._sounds()?.door();
  }

  // A group of the crew in (o: { state, silent }).
  _spawnGroup(S, grp, o = {}) {
    if (!this.crew) return;
    this.gs[grp.id] = { spawned: true, t: this.stageT };
    const via = grp.via || "post";
    const door = via.startsWith("door:") ? via.slice(5) : null;
    if (door) this._crewDoor(door);
    let first = null;
    for (const [kind, x, y, z, tactic, bias, name] of grp.list) {
      const c = this.crew.spawn(kind, x, y, z, { name, stage: S.id, group: grp.id, tactic, noriBias: bias, state: o.state || (door ? "enter" : "fight"), rally: grp.rally || (door ? [x - 8, 0] : null) });
      if (!c) continue;
      first ||= c;
      if (via !== "post" && !door) this._arrivalFx(c.m, via);
    }
    this.mission.groups++;
    this._event(`group_${S.id}_${grp.id}`);
    if (!o.silent && via !== "post" && first) {
      this.say(first.m, pick(ENTER_LINES), { who: first.name || "Crew" });
      if (via === "hatch" || door) this._sounds()?.alarm();
    }
  }

  // A vent, a lift's light, a hatch: a puff where one comes in.
  _arrivalFx(m, via) {
    const fx = this.game.effects;
    if (!fx?.glow) return;
    const col = via === "vent" ? { r: 1.4, g: 1.4, b: 1.6 } : via === "hatch" ? { r: 3, g: 1.6, b: 0.4 } : { r: 0.6, g: 2.4, b: 3 };
    for (let i = 0; i < 14; i++) fx.glow.spawn({ x: m.pos.x + (Math.random() - 0.5), y: m.pos.y + Math.random() * 2, z: m.pos.z + (Math.random() - 0.5), vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 3, life: 0.6, size0: 0.4, size1: 0.05, color0: col, alpha: 0.85, drag: 2 });
  }

  // ---------- Failing, and the checkpoint ----------

  _fail(why) {
    if (this.phase !== "fight" || this.downing) return;
    this.phase = "down";
    this.downing = true;
    this.downT = 0;
    this.downWhy = why;
    this.mission.fails[why]++;
    this._event(`fail_${why}`);
    if (this.crew) this.crew.hold = true;
    this.grid?.stop();
    const p = this.player;
    p.velocity.set(0, 0, 0);
    p.enabled = false;
    p.keys?.clear?.();
    const ui = this._ensureUi();
    if (ui) {
      ui.downT.textContent = why === "nori" ? "NORI IS DOWN!" : "YOU'RE DOWN!";
      ui.downS.textContent = why === "nori" ? `Protect her! Back to the checkpoint: ${this.stage?.label || "the lab"}.` : `Back to the checkpoint: ${this.stage?.label || "the lab"}. Nothing of yours is lost.`;
      ui.down.style.display = "flex";
    }
    if (why === "nori") this.say(null, "Nori...? NORI!", { who: "You", self: true });
    else this.say(null, "...everything's spinning...", { who: "You", self: true });
    this._sounds()?.down();
  }

  _downStep(dt) {
    this.downT += dt;
    const p = this.player;
    p.velocity.set(0, 0, 0);
    const ui = this._ui;
    if (ui) ui.down.style.opacity = String(Math.min(1, this.downT / 0.9));
    this._blur(Math.min(5, this.downT * 3));
    if (this.downT >= DOWN_TIME) this._restart();
  }

  // Back to the stage's checkpoint: the player and Nori whole, its crew afresh.
  _restart() {
    const i = Math.max(0, this.stageIdx);
    const S = STAGES[i];
    const crew = this.crew;
    crew.clear();
    crew.hold = false;
    this._spawnCaptain();
    for (const k of [...this.opened.keys()]) if (k >= i) this.opened.delete(k);
    this.grid?.stop();
    this._bossBar(false);
    // (the shots in flight go too)
    const fx = alienFx();
    if (fx?.shots) {
      for (const s of fx.shots) fx._end?.(s, false);
      fx.shots.length = 0;
    }
    for (const [name] of DOORS) this.scene?.setDoor(name, !!this.doorsOpen[name]);
    this._doorT = {};
    this._doorSide = {};
    const p = this.player;
    const cp = S.cp;
    p.position.set(cp.x, cp.y, cp.z);
    p.velocity.set(0, 0, 0);
    p.yaw = cp.yaw;
    p.pitch = 0;
    p._airborneMaxY = null;
    p.health = 20;
    p.enabled = true;
    p.syncCamera?.();
    this._safe = { x: cp.x, y: cp.y, z: cp.z };
    if (this.noriOn) this.noriOn = this.nori.place(S.nori, { sit: false, yaw: cp.yaw });
    const snap = this.snapshot || { medkits: START_MEDKITS };
    this.medkits = Math.max(snap.medkits, 1);
    this.loadout?.restore(snap.shells);
    this.downing = false;
    this.downWhy = null;
    this.phase = "fight";
    this._introT = 0;
    this.mission.restarts++;
    this._beginStage(i, true);
    this._event("restart");
    this._blur(0);
    if (this._ui) {
      this._ui.down.style.opacity = "0";
      this._ui.down.style.display = "none";
    }
    this.game.toast?.(`Checkpoint: ${S.label}. Keep Nori alive!`, 3);
  }

  // ---------- The pickups, the medkits ----------

  takePickup(kind) {
    const p = this.player;
    if (kind === "health") {
      if (p.health >= 20) return false;
      p.health = Math.min(20, p.health + HEALTH_PACK);
      this.mission.healthTaken++;
      this.game.audio?.playPickup?.();
      return true;
    }
    if (kind === "med") {
      if (this.medkits >= MEDKIT_MAX) {
        this.toastOnce(`Medkits full (${MEDKIT_MAX}): use one on Nori (H by her)`);
        return false;
      }
      this.medkits++;
      this.game.toast?.(`A medkit for Nori (${this.medkits}): H by her to use it`, 2.5);
      this.game.audio?.playPickup?.();
      return true;
    }
    if (kind === "ammo") {
      const lo = this.loadout;
      if (!lo || (!lo.has.scatter && !lo.has.ray)) return false;
      const got = lo.has.scatter ? lo.addShells(SHELLS.cell) : 0;
      if (lo.has.ray) lo.overcharge();
      if (!got && !lo.has.ray) return false;
      this.game.toast?.(`Ammo cell: ${got ? `+${got} shells` : ""}${got && lo.has.ray ? ", " : ""}${lo.has.ray ? "the raygun overcharged" : ""}`, 2);
      this.game.audio?.playPickup?.();
      return true;
    }
    return false;
  }

  // H by Nori (or a right click on her): a medkit.
  useMedkit() {
    const n = this.nori;
    if (!n?.m || n.m.dead || this.phase !== "fight") return null;
    if (n.m.health >= n.m.maxHealth) {
      this.toastOnce("Nori is fine. Save the medkits!");
      return "full";
    }
    if (this.medkits <= 0) {
      this.toastOnce("No medkits left: look for a white box with a red cross");
      return "none";
    }
    this.medkits--;
    n.heal(MEDKIT_HEAL);
    n.say("healed", true);
    n.c?._emote?.("heart");
    this.mission.medkitsUsed++;
    this._event("medkit");
    this.game.audio?.playPickup?.();
    return "healed";
  }

  inCombat() {
    if (this._combatT === this.t) return this._combat;
    this._combatT = this.t;
    this._combat = !!this.crew && this.crew.list.some((c) => !c.m.dead && !c.m.removed && (c.state === "fight" || c.state === "enter") && !(c === this.crew.captain && c.phase === "waiting"));
    return this._combat;
  }

  onNoriHurt(d) {
    this.mission.noriDamage += d;
    this._noriFlash = 0.35;
  }

  onCrewDown(c) {
    // A drop now and then: a health pack, an ammo cell (once the locker's shotgun is had).
    if (!this.pickups || c === this.crew?.captain) return;
    const r = Math.random();
    const boss = this.stage?.id === "boss";
    const p = c.m.pos;
    let kind = null;
    if (r < (boss ? 0.25 : 0.18)) kind = "health";
    else if (r < (boss ? 0.5 : 0.32) && this.loadout?.has.scatter) kind = "ammo";
    if (!kind) return;
    this.pickups.add(kind, p.x, Math.max(FY, Math.floor(p.y + 0.01)), p.z, 0, true);
    this.mission.drops++;
  }

  toastOnce(text, secs = 2.5) {
    const now = this.t;
    if ((this._toasts.get(text) ?? -99) > now - 5) return;
    this._toasts.set(text, now);
    this.game.toast?.(text, secs);
  }

  flashHint(text, secs = 2) {
    this._flashHint = { text, until: this.t + secs };
  }

  // The Medusoids' orbs sent at Nori (the races' code hits only a player).
  _orbHits() {
    const fx = alienFx();
    const n = this.nori;
    const m = n?.m;
    if (!fx?.shots || !m || m.dead) return;
    for (let i = fx.shots.length - 1; i >= 0; i--) {
      const s = fx.shots[i];
      if (s.kind !== "orb" || s.mirror) continue;
      const dx = s.pos.x - m.pos.x;
      const dy = s.pos.y - (m.pos.y + 1);
      const dz = s.pos.z - m.pos.z;
      if (dx * dx + dy * dy * 0.5 + dz * dz > 0.9 * 0.9) continue;
      n.hurt(s.dmg, "alien_jelly", s.pos);
      fx._end(s, true);
      fx.shots.splice(i, 1);
    }
  }

  // ---------- The captain ----------

  // The crew's word: the fight starts / a phase / the captain is beaten.
  onCaptainFight() {
    this._event("fight");
    this._sounds()?.alarm();
  }

  onCaptainPhase(phase) {
    this._event(`captain_${phase}`);
    if (phase === "shield1" || phase === "shield2") this._signal(phase);
    if (phase === "shield2") {
      this.grid?.start({ warn: 2.2, gap: 3.6 });
      this._event("grid");
    } else if (phase === "p3") this.grid?.start({ warn: 1.8, gap: 2.8 });
    else if (phase === "plead") {
      this.grid?.stop();
      this.crew?.retreat();
    }
  }

  onCaptainDown(how) {
    if (this.beats.captainDown) return;
    this.beats.captainDown = 1;
    this._event(`captain_${how}`);
    this._bossBar(false);
    this.grid?.stop();
    this.crew?.retreat();
    this.phase = "controls";
    this.cleared = true;
    this.mission.clearedAt.boss = Math.round(this.t * 10) / 10;
    this._objective(STAGES[STAGES.length - 1].clearObjective, "The console in front of the captain's chair. Nori takes the other seat.");
    if (how === "ko") this.say(null, "Attention crew: the captain has been... promoted to floor.", { who: "Ship's computer", pa: true });
    this.nori?.say("clear", true);
    this._openDoor("bridge");
  }

  launchPod(m) {
    this.scene?.launchPod(m);
    this._sounds()?.whoosh();
    this._event("pod");
  }

  // F at the console (or standing there a while): the ship is yours.
  seize() {
    if (this.phase !== "controls") return false;
    this.phase = "leaving";
    this.t = 0;
    this._event("seize");
    this._hint("");
    this._objective("");
    this._missionUi(false);
    this.say(null, "Attention crew: the specimen is now the captain. Please be nice to the specimen.", { who: "Ship's computer", pa: true });
    const pl = SPOTS.pilot;
    const p = this.player;
    p.position.set(pl.x, pl.y, pl.z);
    p.yaw = pl.yaw;
    p.pitch = 0;
    p.velocity.set(0, 0, 0);
    p.enabled = false;
    // Nori sits beside the player at the controls.
    const C = SPOTS.copilot;
    if (this.nori && this.noriOn) this.nori.place(C, { sit: true, yaw: C.yaw });
    else {
      const c = this._companion();
      if (c) {
        try {
          c.sitAt(new THREE.Vector3(C.x, C.y, C.z), C.yaw);
        } catch (err) {
          console.warn("MINECLAUDE: the companion couldn't sit down", err);
        }
      }
    }
    this._sounds()?.powerUp();
    return true;
  }

  // The flight out: white, the Overworld where it happened, the saucer around the player.
  _leaving(dt) {
    const t = this.t;
    const p = this.player;
    const d = this.dims;
    if (!this._outT) {
      // the white rises; then the trip (under it)
      if (this.inside) {
        this.scene?.update(dt, this.game.camera);
        this.nori?.own?.update(dt, true);
        this._updateBubbles();
        p.velocity.set(0, 0, 0);
        p.pitch = Math.min(0.25, t * 0.2);
        p.syncCamera?.();
      }
      this._white(Math.min(1, t / 1.6));
      this._blur(Math.min(6, t * 4));
      if (t >= 1.7 && this.inside && !d.pending) {
        const u = this.ret?.ufo;
        const at = u?.pos || [p.position.x, 90, p.position.z];
        p.enabled = true;
        // (the ship's weapons stay in the ship; Nori is herself again, and comes along)
        this.loadout?.returnAll();
        this.nori?.release();
        if (!d.travel(OVERWORLD, at[0], at[1], at[2], { place: "exact", yaw: u?.yaw ?? p.yaw })) return;
        this._outT = 0.001;
      }
      return;
    }
    if (d.pending || this.inside) return;
    if (this._outT === 0.001) {
      this._outT = t;
      this._boardSaucer();
    }
    const k = (t - this._outT) / 1.8;
    this._white(Math.max(0, 1 - k));
    this._blur(Math.max(0, 6 * (1 - k * 1.5)));
    if (k >= 1) {
      this._white(0);
      this._blur(0);
      this._finish();
    }
  }

  _boardSaucer() {
    const g = this.game;
    const vm = g.vehicles;
    const u = this.ret?.ufo || {};
    const p = this.player;
    const w = g.world;
    let y = p.position.y;
    try {
      const ground = w.heightAt(Math.floor(p.position.x), Math.floor(p.position.z));
      y = Math.max(y, ground + (u.radius || 5) + 10);
    } catch {
      // (keep it)
    }
    const data = { spec: u.spec || undefined, design: u.design, radius: u.radius || 5, style: u.style, pos: [p.position.x, y, p.position.z], yaw: u.yaw ?? p.yaw, health: undefined };
    let v = null;
    try {
      v = vm?.create("ufo", data);
      if (v) {
        v.stolen = true;
        v.keep = true;
        vm.enter(v);
        // (Round 23) The cockpit's first-person view when the saucer has one, else its default.
        const modes = v.cameraModes || [];
        const fp = modes.findIndex((m) => /cockpit|first|fp|pilot|inside/i.test(m));
        if (typeof v.setCameraMode === "function" && fp >= 0) v.setCameraMode(modes[fp]);
        else if (fp >= 0) v.cameraMode = fp;
      }
    } catch (err) {
      console.error("MINECLAUDE: the stolen saucer couldn't be boarded", err);
    }
    this.saucer = v;
    // Nori into the other seat (now, or as soon as she is back with the player).
    if (v) this._noriBoard = { v, t: 8 };
    this._tryNoriBoard();
    this._event(v ? "piloting" : "no_saucer");
    g.toast?.(v ? "You stole a flying saucer! It's yours now. (F gets out, F5 the view)" : "You made it out!", 5);
    this._sounds()?.whoosh();
  }

  _tryNoriBoard() {
    const b = this._noriBoard;
    if (!b) return;
    const c = this._companion();
    if (!b.v || b.v.alive === false || b.t <= 0) {
      this._noriBoard = null;
      return;
    }
    if (!c || !c.m || c.m.dead || !c.authority) return;
    if (c.state === "ride") {
      this._noriBoard = null;
      this._event("nori_rides");
      return;
    }
    try {
      if (c.board(b.v, { now: true })) {
        this._noriBoard = null;
        this._event("nori_rides");
      }
    } catch (err) {
      console.warn("MINECLAUDE: Nori couldn't board the saucer", err);
      this._noriBoard = null;
    }
  }

  // After the level (outside it): Nori boarding the stolen saucer; stray loans gone.
  _afterward(dt) {
    if (this._noriBoard) {
      this._noriBoard.t -= dt;
      this._tryNoriBoard();
    }
    this._loanT = (this._loanT ?? 0) - dt;
    if (this._loanT <= 0) {
      this._loanT = 2;
      const inv = this.game.inventory;
      if (inv?.slots?.some((s) => isLoan(s)) || isLoan(inv?.offhand)) this._purgeLoans(null);
    }
  }

  // The ship's loaned weapons out of the inventory (a save from inside, a
  // level cut short); stash: [slot, id, count, dur, tag] of the player's own things to give back.
  _purgeLoans(stash) {
    const inv = this.game.inventory;
    if (!inv?.slots) return;
    for (let i = 0; i < inv.slots.length; i++) if (isLoan(inv.slots[i])) inv.slots[i] = null;
    if (isLoan(inv.offhand)) inv.offhand = null;
    for (const s of stash || []) {
      if (!Array.isArray(s)) continue;
      const [slot, id, count, dur, tag] = s;
      if (!inv.slots[slot]) inv.slots[slot] = makeStack(id, count, dur ?? undefined, tag ?? undefined);
      else inv.add(id, count, dur ?? undefined, tag ?? undefined);
    }
  }

  _finish() {
    this.stats.finished++;
    this.game.stats?.add?.("ufosStolen");
    this._event("done");
    this._end();
  }

  // The level is over (finished, died, cut short): everything of it goes.
  _end() {
    this.active = false;
    this.phase = "idle";
    this._outT = 0;
    this._cleanup();
  }

  _cleanup() {
    this.loadout?.returnAll();
    this.loadout = null;
    this.nori?.release();
    this.nori = null;
    this.crew?.clear();
    this.crew = null;
    this.pickups?.dispose();
    this.pickups = null;
    this.grid?.dispose();
    this.grid = null;
    this._removeDrops();
    this.scene?.dispose();
    this.scene = null;
    this._sound?.stopAll();
    this._bossBar(false);
    this._objective("");
    this._missionUi(false);
    this._hint("");
    this.downing = false;
    if (this._ui) {
      this._ui.down.style.display = "none";
      this._ui.down.style.opacity = "0";
    }
    this._sayQueue.length = 0;
    for (const b of this._bubbles) b.el.remove();
    this._bubbles.length = 0;
    if (this.player.enabled === false && !this.dims.pending && this.game.gameState === "playing") this.player.enabled = true;
    // (the pocket's edits, if any, are forgotten: the next swallowing starts it afresh)
    try {
      const w = this.game.world;
      if (w.dim !== UFO_DIM) w._bags?.delete?.(UFO_DIM);
    } catch {
      // (nothing kept)
    }
  }

  // A change of dimension: out of the ship by any other way than the ending
  // (death's respawn, a teleport): the level is over.
  _dimChanged(dim, from) {
    if (from === UFO_DIM && dim !== UFO_DIM) this._rescueItems();
    if (from === UFO_DIM && dim !== UFO_DIM && this.active && this.phase !== "leaving") {
      const died = this.player.dead || this.phase === "dead";
      this._end();
      this._white(0);
      this._blur(0);
      if (died) this.game.toast?.("The aliens dumped you back on Earth. Rude.", 4);
    } else if (from === UFO_DIM && this.phase === "leaving") {
      // (the decoration and crew go now; the white stays for the ending)
      this.crew?.clear();
      this.crew = null;
      this.pickups?.dispose();
      this.pickups = null;
      this.grid?.dispose();
      this.grid = null;
      this._removeDrops();
      this.scene?.dispose();
      this.scene = null;
      for (const b of this._bubbles) b.el.remove();
      this._bubbles.length = 0;
      this._sound?.humOff();
    }
  }

  // Things dropped inside (a death's) would wait forever in a ship that is
  // never there again: they fall where the player was taken.
  _rescueItems() {
    const items = this.game.entities?.items;
    const r = this.ret;
    if (!items || !r) return;
    let n = 0;
    for (const it of items) {
      if (it.dim !== UFO_DIM_CODE) continue;
      it.dim = 0;
      it.pos.set(r.x + (Math.random() - 0.5) * 2, r.y + 1 + Math.random(), r.z + (Math.random() - 0.5) * 2);
      it.vel.set(0, 0, 0);
      it.onGround = false;
      n++;
    }
    if (n) this._event("items_rescued");
  }

  _abort() {
    this._end();
    this._white(0);
    this._blur(0);
  }

  // In the ship with no level running: home.
  _bail() {
    if (this._bailing) return;
    this._bailing = true;
    const r = this.ret;
    const s = this.game.spawn || { x: 0, z: 0 };
    const ok = r ? this.dims.travel(OVERWORLD, r.x, r.y, r.z, { place: "safe" }) : this.dims.toSpawn?.() ?? this.dims.travel(OVERWORLD, s.x + 0.5, 80, s.z + 0.5, { place: "safe" });
    setTimeout(() => (this._bailing = false), 1000);
    return ok;
  }

  // ---------- Saves ----------

  // What the player's save says instead while inside: on the ground where
  // they were taken, in the Overworld (main.js playerState: after dims);
  // the player's own things moved aside for a loaned weapon (given back on the load).
  saveOverride() {
    if (!this.active && !this.inside) return null;
    const r = this.ret;
    const stash = this.loadout?.stashData() || [];
    const ufoInt = stash.length ? { dream: 1, stash } : { dream: 1 };
    if (!r) return { dim: undefined, pos: null, ufoInt };
    return { dim: undefined, pos: [Math.round(r.x * 1000) / 1000, Math.round(r.y * 1000) / 1000, Math.round(r.z * 1000) / 1000], ufoInt };
  }

  // A guest's things kept by the host (main.js playerData).
  guestOverride() {
    if (!this.active && !this.inside) return null;
    const r = this.ret;
    return { dim: undefined, pos: r ? [Math.round(r.x * 1000) / 1000, null, Math.round(r.z * 1000) / 1000] : null };
  }

  load(saved) {
    if (saved && typeof saved === "object" && saved.dream) {
      this._dream = true;
      this._dreamStash = Array.isArray(saved.stash) ? saved.stash : null;
    }
  }

  // ---------- Input ----------

  _key(e) {
    if (e.repeat || !this.active || this.game.gameState !== "playing") return;
    if (e.code === "KeyF" && this.phase === "controls") this._fPressed = true;
    else if (e.code === "KeyR" && this.phase === "fight" && this.loadout?.holdingScatter()) this.loadout.reload();
    else if (e.code === "KeyH" && this.phase === "fight" && this.nori?.own) {
      // (a guest's own Nori: the companion module's H goes to the host's)
      const m = this.nori.m;
      if (m && m.pos.distanceTo(this.player.position) < 3.6) this.useMedkit();
    }
  }

  // ---------- Talking ----------

  // A line: a speech bubble over `m` (a creature, or null: a subtitle only),
  // and the subtitle at the bottom. opts: who, captain, pa, self, short, nori.
  say(m, text, opts = {}) {
    if (!text) return;
    this._ensureUi();
    const who = opts.who || "";
    const colour = opts.self ? "#cde" : opts.pa ? "#9cf" : opts.captain ? "#fc6" : opts.nori ? "#f9c" : "#9f9";
    const edge = opts.captain ? "#c90" : opts.nori ? "#e6a" : "#4a6";
    const ui = this._ui;
    if (!ui) return;
    if (!opts.short || !m) {
      this._sayQueue.push({ who, text, colour, t: Math.min(4.5, 1.8 + text.length * 0.045), italic: !!opts.self });
      if (this._sayQueue.length > 3) this._sayQueue.splice(0, this._sayQueue.length - 3);
    }
    if (m) {
      const b = el("div", `position:fixed;left:0;top:0;transform:translate(-50%,-100%);max-width:240px;padding:5px 9px;border-radius:10px;background:rgba(250,255,250,0.92);color:#123;font:600 13px sans-serif;text-align:center;pointer-events:none;z-index:6;box-shadow:0 2px 6px rgba(0,0,0,0.4);border:2px solid ${edge}`, ui.bubbles);
      b.textContent = text;
      const tail = el("div", `position:absolute;left:50%;bottom:-8px;margin-left:-6px;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${edge}`, b);
      void tail;
      this._bubbles.push({ el: b, m, until: performance.now() + Math.min(5000, 2200 + text.length * 50) });
      if (this._bubbles.length > 5) this._bubbles.shift().el.remove();
    }
    if (!opts.nori) this._sounds()?.chirp(opts.captain ? 0.7 : opts.pa ? 1.6 : 1 + Math.random() * 0.5, text.length);
    this.lastLine = text;
  }

  busyTalking() {
    return this._sayQueue.length > 1;
  }

  _updateBubbles() {
    const cam = this.game.camera;
    const now = performance.now();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const v = new THREE.Vector3();
    for (let i = this._bubbles.length - 1; i >= 0; i--) {
      const b = this._bubbles[i];
      const m = b.m;
      if (now > b.until || m.removed) {
        b.el.remove();
        this._bubbles.splice(i, 1);
        continue;
      }
      v.set(m.pos.x, m.pos.y + (m.spec?.h || 1.7) * (m.model?.scale ?? 1) + 0.45, m.pos.z);
      const d = v.distanceTo(cam.position);
      v.project(cam);
      const on = v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && d < 40;
      b.el.style.display = on ? "block" : "none";
      if (on) {
        b.el.style.left = `${((v.x + 1) / 2) * W}px`;
        b.el.style.top = `${((1 - v.y) / 2) * H}px`;
        b.el.style.opacity = String(Math.min(1, (b.until - now) / 400));
      }
    }
  }

  // ---------- On screen ----------

  _ensureUi() {
    if (this._ui || typeof document === "undefined") return this._ui;
    const white = el("div", "position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:95;transition:none");
    white.id = "ufoi-white";
    const obj = el("div", "position:fixed;top:60px;right:16px;max-width:min(340px,46%);padding:8px 16px;border-radius:8px;background:rgba(10,20,40,0.72);border:1px solid rgba(120,255,230,0.6);color:#bff;font:700 17px sans-serif;letter-spacing:1px;text-align:right;pointer-events:none;z-index:7;opacity:0;transition:opacity 0.5s");
    obj.id = "ufoi-objective";
    const sub = el("div", "position:fixed;bottom:110px;left:50%;transform:translateX(-50%);max-width:70%;padding:6px 14px;border-radius:6px;background:rgba(0,0,0,0.6);color:#eee;font:600 16px sans-serif;text-align:center;pointer-events:none;z-index:7;opacity:0;transition:opacity 0.25s");
    sub.id = "ufoi-sub";
    const hint = el("div", "position:fixed;bottom:160px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:6px;background:rgba(40,30,0,0.7);color:#fd6;font:700 18px sans-serif;pointer-events:none;z-index:7;display:none");
    hint.id = "ufoi-hint";
    const boss = el("div", "position:fixed;top:24px;left:50%;transform:translateX(-50%);width:min(420px,70%);pointer-events:none;z-index:7;display:none;text-align:center;color:#fc6;font:700 14px sans-serif;text-shadow:1px 1px 0 #000");
    boss.id = "ufoi-boss";
    boss.innerHTML = '<div class="n">CAPTAIN ZORGAX</div><div style="height:10px;margin-top:3px;border:1px solid #fc6;background:rgba(0,0,0,0.5)"><div class="b" style="height:100%;width:100%;background:linear-gradient(90deg,#f80,#fd4)"></div></div>';
    // (Round 24) The mission: Nori's health, the medkits, the hostiles, the shells.
    const mission = el("div", "position:fixed;top:60px;left:16px;width:min(230px,42%);padding:8px 12px;border-radius:8px;background:rgba(40,8,30,0.74);border:1px solid rgba(255,140,200,0.7);color:#fde;font:700 13px sans-serif;pointer-events:none;z-index:7;display:none");
    mission.id = "ufoi-mission";
    mission.innerHTML =
      '<div style="letter-spacing:2px;color:#f9c;font-size:14px">PROTECT NORI</div>' +
      '<div class="nbw" style="height:12px;margin:5px 0 3px;border:1px solid #f8b;background:rgba(0,0,0,0.55)"><div id="ufoi-nori-bar" style="height:100%;width:100%;background:linear-gradient(90deg,#f37,#fae)"></div></div>' +
      '<div style="display:flex;justify-content:space-between"><span>Nori</span><span class="hp">40 / 40</span></div>' +
      '<div style="margin-top:4px;color:#fcd;font-weight:600">Medkits: <b class="mk">0</b> <span style="opacity:0.75">(H by her)</span></div>' +
      '<div style="color:#fcd;font-weight:600">Hostiles: <b class="ho">0</b></div>' +
      '<div class="sh" style="color:#fcd;font-weight:600;display:none">Shells: <b class="sv">0</b> <span style="opacity:0.75">(R reloads)</span></div>';
    const down = el("div", "position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(60,0,10,0.55) 0%,rgba(20,0,4,0.92) 75%);color:#fdd;pointer-events:none;z-index:90;opacity:0;text-align:center;font-family:sans-serif");
    down.id = "ufoi-down";
    const downT = el("div", "font:900 44px sans-serif;letter-spacing:4px;color:#f6a;text-shadow:0 0 18px #f04", down);
    const downS = el("div", "margin-top:10px;font:600 17px sans-serif;color:#fcd", down);
    const bubbles = el("div", "position:fixed;inset:0;pointer-events:none;z-index:6;overflow:hidden");
    bubbles.id = "ufoi-bubbles";
    this._ui = { white, obj, sub, hint, boss, mission, down, downT, downS, bubbles, subT: 0, cur: null };
    return this._ui;
  }

  _missionUi(on) {
    const ui = this._ensureUi();
    if (!ui) return;
    ui.mission.style.display = on ? "block" : "none";
  }

  // The mission's panel, every frame.
  _hud(dt) {
    const ui = this._ui;
    if (!ui) return;
    if (this._flashHint) {
      if (this.t < this._flashHint.until && this.phase === "fight") this._hint(this._flashHint.text);
      else {
        this._flashHint = null;
        this._hint("");
      }
    }
    if (ui.mission.style.display === "none") return;
    const n = this.nori;
    const hp = n?.m && !n.m.dead ? n.m.health : 0;
    const max = n?.maxHp || NORI_HP;
    const k = Math.max(0, Math.min(1, hp / max));
    const bar = ui.mission.querySelector("#ufoi-nori-bar");
    bar.style.width = `${(k * 100).toFixed(1)}%`;
    this._noriFlash = Math.max(0, (this._noriFlash || 0) - dt);
    bar.style.background = this._noriFlash > 0 ? "#fff" : k < 0.35 ? "linear-gradient(90deg,#c01,#f45)" : "linear-gradient(90deg,#f37,#fae)";
    ui.mission.querySelector(".hp").textContent = `${Math.ceil(hp)} / ${max}`;
    ui.mission.querySelector(".mk").textContent = String(this.medkits);
    ui.mission.querySelector(".ho").textContent = String(this.crew ? this.crew.alive((c) => c.state === "fight" || c.state === "enter").filter((c) => !(c === this.crew.captain && c.phase === "waiting")).length : 0);
    const lo = this.loadout;
    const sh = ui.mission.querySelector(".sh");
    if (lo?.has.scatter) {
      sh.style.display = "block";
      sh.querySelector(".sv").textContent = lo.reloadT > 0 ? `reloading... (${lo.reserve})` : `${lo.mag} / ${lo.reserve}`;
    } else sh.style.display = "none";
  }

  _white(k, seconds = 0) {
    const ui = this._ensureUi();
    if (!ui) return;
    ui.white.style.transition = seconds > 0 ? `opacity ${seconds}s` : "none";
    ui.white.style.opacity = String(Math.max(0, Math.min(1, k)));
    this.whiteness = k;
  }

  _blur(px) {
    const c = this.game.renderer?.domElement || document.querySelector("canvas");
    if (!c) return;
    const v = px > 0.2 ? `blur(${px.toFixed(1)}px)` : "";
    if (c.style.filter !== v) c.style.filter = v;
  }

  _objective(text, sub = "") {
    const ui = this._ensureUi();
    if (!ui) return;
    if (!text) {
      ui.obj.style.opacity = "0";
      this.objective = "";
      return;
    }
    ui.obj.innerHTML = `<div style="font-size:12px;color:#7dd;letter-spacing:2px">OBJECTIVE</div>${text.toUpperCase()}${sub ? `<div style="font:500 13px sans-serif;color:#cee;letter-spacing:0;margin-top:2px">${sub}</div>` : ""}`;
    ui.obj.style.opacity = "1";
    this.objective = text;
    this._sounds()?.beat();
  }

  _hint(text) {
    const ui = this._ui;
    if (!ui) return;
    ui.hint.textContent = text;
    ui.hint.style.display = text ? "block" : "none";
  }

  _bossBar(on) {
    const ui = this._ui;
    if (!ui) return;
    ui.boss.style.display = on ? "block" : "none";
    const c = this.crew?.captain;
    if (on && c) {
      ui.boss.querySelector(".b").style.width = `${Math.max(0, (c.m.health / c.m.maxHealth) * 100).toFixed(1)}%`;
      ui.boss.querySelector(".n").textContent = c.shielded ? "CAPTAIN ZORGAX - SHIELDED: TAKE OUT HIS CREW" : c.phase === "p3" ? "CAPTAIN ZORGAX - ENRAGED" : "CAPTAIN ZORGAX";
    }
  }

  // The subtitles' queue.
  _fadeUi(dt) {
    const ui = this._ui;
    if (!ui) return;
    ui.subT -= dt;
    if (ui.subT <= 0) {
      const next = this._sayQueue.shift();
      if (next) {
        ui.sub.innerHTML = "";
        const w = el("b", `color:${next.colour}`, ui.sub);
        w.textContent = next.who ? `${next.who}: ` : "";
        const tx = el("span", next.italic ? "font-style:italic" : "", ui.sub);
        tx.textContent = next.text;
        ui.sub.style.opacity = "1";
        ui.subT = next.t;
      } else if (ui.sub.style.opacity !== "0") ui.sub.style.opacity = "0";
    }
  }

  // ---------- Sounds ----------

  _sounds() {
    if (this._sound) return this._sound;
    const a = this.game.audio;
    if (!a?.ctx) return null;
    this._sound = new InteriorSounds(a);
    return this._sound;
  }
}

// The level's sounds, made on the spot (Web Audio): the ringing in the ears,
// the engine's hum (louder near the core), the crew's chirping voices, the
// doors, the alarm, the lifts, the grid's zap, the failure's sting.
class InteriorSounds {
  constructor(audio) {
    this.audio = audio;
    this.ctx = audio.ctx;
    this.out = audio.buses?.creatures || audio.master;
    this.hum = null;
    this.ringing = null;
  }

  _gain(v, out = this.out) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(out);
    return g;
  }

  _noise(seconds) {
    const n = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  ring() {
    this.stopRing();
    const t = this.ctx.currentTime;
    const g = this._gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 6.5);
    const oscs = [3150, 3185, 6300].map((f, i) => {
      const o = this.ctx.createOscillator();
      o.frequency.value = f;
      const og = this.ctx.createGain();
      og.gain.value = i === 2 ? 0.15 : 0.5;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 6.6);
      return o;
    });
    this.ringing = { g, oscs };
  }

  stopRing() {
    if (!this.ringing) return;
    const t = this.ctx.currentTime;
    try {
      this.ringing.g.gain.cancelScheduledValues(t);
      this.ringing.g.gain.setTargetAtTime(0, t, 0.2);
    } catch {
      // (already stopped)
    }
    this.ringing = null;
  }

  humOn() {
    if (this.hum) return;
    const t = this.ctx.currentTime;
    const g = this._gain(0);
    g.gain.setTargetAtTime(0.05, t, 1.5);
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 260;
    lp.connect(g);
    const a = this.ctx.createOscillator();
    a.type = "sawtooth";
    a.frequency.value = 46;
    const b = this.ctx.createOscillator();
    b.type = "sine";
    b.frequency.value = 92.5;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.35;
    const lg = this.ctx.createGain();
    lg.gain.value = 3;
    lfo.connect(lg).connect(a.frequency);
    a.connect(lp);
    b.connect(lp);
    for (const o of [a, b, lfo]) o.start(t);
    this.hum = { g, oscs: [a, b, lfo], lp };
  }

  humOff() {
    if (!this.hum) return;
    const t = this.ctx.currentTime;
    this.hum.g.gain.setTargetAtTime(0, t, 0.4);
    for (const o of this.hum.oscs) o.stop(t + 2);
    this.hum = null;
  }

  // Louder and brighter near the engine core.
  update(dt, level) {
    this._bubbleT = (this._bubbleT ?? 1) - dt;
    const p = level.player.position;
    if (this.hum) {
      const E = SPOTS.engine;
      const d = Math.hypot(p.x - E.x, p.z - E.z);
      const near = Math.max(0, 1 - d / 70);
      const v = level.inside ? 0.045 + near * 0.16 : 0;
      this.hum.g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.3);
      this.hum.lp.frequency.setTargetAtTime(220 + near * 500, this.ctx.currentTime, 0.3);
    }
    // the jars' and tubes' bubbling, in the lab and the corridor
    if (this._bubbleT <= 0 && level.inside && p.x < 46) {
      this._bubbleT = 0.15 + Math.random() * 0.5;
      this.blip(300 + Math.random() * 500, 0.012, 0.05);
    }
  }

  blip(f, v = 0.03, dur = 0.06, type = "sine") {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.8, t + dur);
    const g = this._gain(0);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // An alien voice: a quick babble of squeaky blips.
  chirp(pitch = 1, len = 20) {
    const n = Math.max(3, Math.min(9, Math.round(len / 7)));
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.075;
      const o = this.ctx.createOscillator();
      o.type = i % 2 ? "square" : "triangle";
      const f = (500 + Math.random() * 700) * pitch;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 0.6 : 1.6), t + 0.06);
      const g = this._gain(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.025, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.08);
    }
  }

  whoosh() {
    const t = this.ctx.currentTime;
    const src = this._noise(1.4);
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(200, t);
    bp.frequency.exponentialRampToValueAtTime(3000, t + 1.1);
    const g = this._gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
    src.connect(bp).connect(g);
    src.start(t);
  }

  door() {
    const t = this.ctx.currentTime;
    const src = this._noise(0.6);
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2500, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.5);
    const g = this._gain(0);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(lp).connect(g);
    src.start(t);
    this.blip(900, 0.03, 0.12, "sine");
  }

  alarm() {
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = "square";
    const g = this._gain(0);
    for (let i = 0; i < 3; i++) {
      const t = t0 + i * 0.7;
      o.frequency.setValueAtTime(420, t);
      o.frequency.linearRampToValueAtTime(820, t + 0.6);
      g.gain.setValueAtTime(0.035, t);
      g.gain.linearRampToValueAtTime(0.0001, t + 0.65);
    }
    o.connect(g);
    o.start(t0);
    o.stop(t0 + 2.2);
  }

  // The floor grid's discharge: a crackle.
  zap() {
    const t = this.ctx.currentTime;
    const src = this._noise(0.5);
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const g = this._gain(0);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(hp).connect(g);
    src.start(t);
    this.blip(120, 0.06, 0.3, "sawtooth");
  }

  // A failure: a falling, sour sting.
  down() {
    const t = this.ctx.currentTime;
    for (const [f, d] of [[392, 0], [370, 0.28], [311, 0.56]]) {
      const o = this.ctx.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(f, t + d);
      o.frequency.exponentialRampToValueAtTime(f * 0.94, t + d + 0.5);
      const g = this._gain(0);
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.07, t + d + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + (d > 0.5 ? 1.2 : 0.5));
      o.connect(g);
      o.start(t + d);
      o.stop(t + d + 1.3);
    }
  }

  lift() {
    this.blip(200, 0.05, 0.5, "sine");
  }

  beat() {
    this.blip(660, 0.04, 0.12, "triangle");
    setTimeout(() => this.blip(990, 0.04, 0.16, "triangle"), 110);
  }

  powerUp() {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(60, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 1.6);
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1200;
    const g = this._gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    o.connect(lp).connect(g);
    o.start(t);
    o.stop(t + 1.8);
  }

  stopAll() {
    this.stopRing();
    this.humOff();
  }
}

export { UFO_DIM, roomAt, DECK, BRIDGE };
