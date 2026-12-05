// (Round 23) Swallowed by a UFO: sometimes (SWALLOW_CHANCE of the abductions
// that reach the ship, never in a world's first minutes; the UFOs settings'
// "Swallowed by a UFO" row: sometimes / always / never) the player isn't
// lost to the tractor beam: they wake up INSIDE the ship. A small saucer,
// impossibly huge inside (js/ufo-interior-level.js: a pocket dimension), and
// a short, silly story level:
//   wake-up   a fade from white, a ringing in the ears, blurry eyes clearing,
//             on the operating table (the crew is stunned stiff and talking);
//   escape the lab -> find the weapon locker (the ZAP-O-MATIC 3000: a laser
//             blaster for a player who has none) -> fight through to the
//             bridge (the gravity hall: platforms, a lift; its gravity field
//             makes falls gentle) -> Captain Zorgax (a short, silly boss)
//             -> seize the controls (F at the console);
//   ending    a flash of white and the player is back over the Overworld
//             where they were taken, flying THAT saucer (js/vehicle-ufo.js,
//             the cockpit view if it has one), theirs to keep.
// The crew (js/ufo-interior-crew.js) is frozen until the shooting starts,
// then panics, hides and pleads; a few zap back for 1 point. The look:
// js/ufo-interior-scene.js. The engine's hum, the ringing, the crew's chirps:
// here (Web Audio).
//
// Saves: nothing of the level is kept. A save made inside is a save on the
// ground where the player was taken (with a "was it a dream?" on the next
// load); a guest's things too (playerData). Dying inside respawns as
// anywhere (the Overworld); the level is over. Online: the swallowed player
// plays it on their own machine (a dimension of its own: the others see them
// vanish, and later see the saucer they fly, shared as any piloted UFO); the
// other players are not touched. The companion (js/companion.js, when there
// is one with the player): she wakes on the next table, sits beside the
// player at the controls and rides along in the saucer.
import * as THREE from "three";
import { UFO_DIM, UFO_DIM_CODE, FY, DECK, HALL, BRIDGE, SPOTS, LIFTS, JARS, JAR_R, JAR_RADIUS, LAB, BOUNDS, roomAt } from "./ufo-interior-level.js";
import { UfoInteriorScene } from "./ufo-interior-scene.js";
import { UfoCrew } from "./ufo-interior-crew.js";
import { ITEM } from "./content/base.js";
import { itemInfo } from "./items.js";

export const SWALLOW_CHANCE = 0.35;
export const SWALLOW_MIN_PLAY = 180; // seconds of play in a world before it can happen
const OVERWORLD = "overworld";
const WAKE_TIME = 7.5;
const FIELD_FALL = 7; // blocks/s: the gravity hall's field holds a fall to this

const STORY = {
  lab: "Escape the lab",
  locker: "Find a weapon locker",
  bridge: "Fight your way to the bridge",
  boss: "Captain Zorgax",
  controls: "Seize the controls (F)",
};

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
    this.force = null; // tests: true/false overrides the dice once
    this.stats = { started: 0, finished: 0, lastChance: null };
    this._sayQueue = [];
    this._bubbles = [];
    this._ui = null;
    this._sound = null;
    this._dream = false;
    this.events = []; // (for the tests: the story's beats as they happen)
    if (this.dims) this.dims.onChange.push((dim, from) => this._dimChanged(dim, from));
    if (typeof window !== "undefined") window.addEventListener("keydown", (e) => this._key(e));
  }

  get inside() {
    return this.dims?.dim === UFO_DIM;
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
  }

  // ---------- Per frame (main.js, at the end of the step) ----------

  update(dt, running) {
    if (this._dream && running && this.game.gameState === "playing") {
      this._dream = false;
      this.game.toast?.("You wake up on the ground with a splitting headache. Cows? A saucer? Was it all a dream?", 6);
    }
    // In the ship's dimension without a level (a respawn next to a friend in
    // it, a level cut short): back to the Overworld.
    if (!this.active) {
      if (this.inside && !this.dims.pending && running && !this.player.dead) this._bail();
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
      this.crew?.update(dt);
      this._world(dt);
      this._story(dt);
    }
    this._ui && this._updateBubbles();
    this._fadeUi(dt);
  }

  // Arrived in the ship: the decoration, the crew, the wake-up.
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
    this.crew.spawnAll();
    this.crew.spawnCaptain();
    this.scene?.setDoor("lab", false);
    this.scene?.setDoor("hall", false);
    this.scene?.setDoor("bridge", false);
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
    // The companion wakes on the next table.
    const c = this._companion();
    if (c) {
      try {
        const T2 = SPOTS.table2;
        c.sitAt(new THREE.Vector3(T2.x, T2.y, T2.z), T2.yaw);
      } catch (err) {
        console.warn("MINECLAUDE: the companion couldn't come along", err);
      }
    }
    this._event("wake");
  }

  _companion() {
    const c = this.game.companion;
    if (!c || typeof c !== "object") return null;
    if (c.active === false || c.present === false || c.dismissed || c.dead) return null;
    return c;
  }

  // The ship's own rules: the doors, the jars and the engine to bump into,
  // the gravity hall's field and lifts, the bounds.
  _world(dt) {
    const p = this.player;
    const pos = p.position;
    if (!p.enabled || p.vehicle) return;
    // Out of the ship (dug through? glitched?): back to the last safe spot.
    if (pos.x < BOUNDS.x0 || pos.x > BOUNDS.x1 || pos.z < BOUNDS.z0 || pos.z > BOUNDS.z1 || pos.y < BOUNDS.y0 || pos.y > BOUNDS.y1) {
      const s = this._checkpoint || SPOTS.table;
      p.position.set(s.x, s.y, s.z);
      p.velocity.set(0, 0, 0);
      p._airborneMaxY = null;
      this.game.toast?.("The ship's field puts you back. Nice try.", 2.5);
      return;
    }
    // The doors: closed ones are a wall of force.
    for (const [name, s] of [["lab", SPOTS.labDoor], ["hall", SPOTS.hallDoor], ["bridge", SPOTS.bridgeDoor]]) {
      if (this.scene ? this.scene.doorOpen(name) : this.beats?.[`${name}Door`]) continue;
      if (Math.abs(pos.z - s.z) > s.w / 2 + 0.6 || pos.y > FY + s.h + 0.5 || pos.y < FY - 1.5) continue;
      const side = (this._doorSide ||= {})[name] ?? Math.sign(pos.x - s.x) ?? -1;
      if (Math.abs(pos.x - s.x) < 1.4) {
        const want = s.x + (side < 0 ? -1.4 : 1.4);
        if (Math.sign(pos.x - s.x) !== side || Math.abs(pos.x - s.x) < 1.4) pos.x = want;
        if (p.velocity.x * side < 0) p.velocity.x = 0;
      } else this._doorSide[name] = Math.sign(pos.x - s.x);
    }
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
    if (p.onGround && !lifted && pos.y >= FY - 0.2 && pos.y < FY + 13) this._checkpoint = { x: pos.x, y: pos.y + 0.05, z: pos.z };
  }

  // ---------- The story ----------

  _story(dt) {
    const p = this.player;
    const pos = p.position;
    const B = this.beats;
    const S = this.scene;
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
      if (!B.w1 && t > 3.2) (B.w1 = 1), crewSay(2, "Zorp, the specimen is AWAKE.");
      if (!B.w2 && t > 4.8) (B.w2 = 1), crewSay(0, "Act natural. ACT NATURAL.");
      if (!B.w3 && t > 6.3) (B.w3 = 1), crewSay(1, "Who forgot to lock the table again?");
      if (t >= WAKE_TIME) {
        this._white(0);
        this._blur(0);
        p.enabled = true;
        p.pitch = 0;
        this.phase = "lab";
        this._objective(STORY.lab);
        this._event("lab");
        this._sounds()?.stopRing();
        if (!B.w4) (B.w4 = 1), crewSay(2, "...Blorg.");
      }
      return;
    }
    if (!B.w5 && this.phase === "lab" && this.t > 2) (B.w5 = 1), crewSay(1, "It was ONE time!");
    // The lab's door opens as the specimen comes near ("automatic doors: who designed this?").
    if (!B.labDoor && pos.x > 8.5 && Math.abs(pos.z) < 6) {
      B.labDoor = 1;
      S?.setDoor("lab", true);
      this._sounds()?.door();
      crewSay(0, "Oh no. The doors are AUTOMATIC.");
    }
    if (this.phase === "lab" && pos.x > LAB.wall + 1) {
      this.phase = "locker";
      this._objective(STORY.locker);
      this._event("corridor");
    }
    // The weapon locker.
    const L = SPOTS.locker;
    if (!B.locker && Math.hypot(pos.x - L.x, pos.z - (L.z + 0.6)) < 3.4 && Math.abs(pos.y - FY) < 2) {
      B.locker = 1;
      B.lockerT = this.t;
      S?.openLocker();
      this._sounds()?.door();
    }
    if (B.locker === 1 && this.t - B.lockerT > 0.9) {
      B.locker = 2;
      this._giveWeapon();
      S?.takeGun();
      S?.setDoor("hall", true);
      this._sounds()?.alarm();
      this.say(null, "Attention crew: the specimen has the ZAP-O-MATIC. Please... remain calm.", { who: "Ship's computer", pa: true });
      this.phase = "bridge";
      this._objective(STORY.bridge, "The gravity lifts go up. Falling is fine: the field catches you.");
      this._event("weapon");
    }
    // The bridge door opens as you come near it; walking in starts the captain.
    if (!B.bridgeDoor && B.locker === 2 && pos.x > HALL.x1 - 14 && pos.y > FY - 1 && pos.y < FY + 4) {
      B.bridgeDoor = 1;
      S?.setDoor("bridge", true);
      this._sounds()?.door();
    }
    if (!B.boss && B.bridgeDoor && pos.x > BRIDGE.x + 1.5) {
      B.boss = 1;
      this.phase = "boss";
      this._objective(STORY.boss, "Silly, not hard. Zap him till he gives up.");
      this._event("boss");
      this._bossBar(true);
      if (this.crew?.captain && !this.crew.captain.m.dead) this.crew.startCaptain();
      else this.onCaptainDown("missing");
    }
    if (this.phase === "boss") this._bossBar(true);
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

  // The ZAP-O-MATIC 3000: a laser blaster for a player who has none; a
  // snack for one who has.
  _giveWeapon() {
    const inv = this.game.inventory;
    const has = inv?.slots?.some((s) => s && s.id === ITEM.LASER_BLASTER);
    if (!has && inv) {
      const left = inv.add(ITEM.LASER_BLASTER, 1);
      if (left === 0) {
        const i = inv.slots.findIndex((s) => s && s.id === ITEM.LASER_BLASTER);
        if (i >= 0 && i < 9) inv.selected = i;
        this.game.toast?.("You got the ZAP-O-MATIC 3000 (a laser blaster)!", 4);
        this.gaveWeapon = true;
      } else this.game.toast?.("The ZAP-O-MATIC won't fit in your pockets. Shame.", 3);
    } else if (inv) {
      if (ITEM.GOLDEN_APPLE && itemInfo(ITEM.GOLDEN_APPLE)) inv.add(ITEM.GOLDEN_APPLE, 1);
      this.game.toast?.("Already armed? The locker has a space snack for you instead.", 4);
      this.gaveWeapon = false;
    }
    this.game.audio?.playPickup?.();
  }

  // The crew's word: the fight starts / the captain is beaten.
  onCaptainFight() {
    this._event("fight");
    this._sounds()?.alarm();
    this.crew?.alarm(new THREE.Vector3(BRIDGE.x + 15, FY, 0), 40);
  }

  onCaptainDown(how) {
    if (this.beats.captainDown) return;
    this.beats.captainDown = 1;
    this._event(`captain_${how}`);
    this._bossBar(false);
    this.phase = "controls";
    this._objective(STORY.controls, "The console in front of the captain's chair.");
    if (how === "ko") this.say(null, "Attention crew: the captain has been... promoted to floor.", { who: "Ship's computer", pa: true });
    this.scene?.setDoor("bridge", true);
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
    this.say(null, "Attention crew: the specimen is now the captain. Please be nice to the specimen.", { who: "Ship's computer", pa: true });
    const pl = SPOTS.pilot;
    const p = this.player;
    p.position.set(pl.x, pl.y, pl.z);
    p.yaw = pl.yaw;
    p.pitch = 0;
    p.velocity.set(0, 0, 0);
    p.enabled = false;
    const c = this._companion();
    if (c) {
      try {
        c.sitAt(new THREE.Vector3(SPOTS.copilot.x, SPOTS.copilot.y, SPOTS.copilot.z), SPOTS.copilot.yaw);
      } catch (err) {
        console.warn("MINECLAUDE: the companion couldn't sit down", err);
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
    const c = this._companion();
    if (c && v) {
      try {
        c.board(v);
      } catch (err) {
        console.warn("MINECLAUDE: the companion couldn't board the saucer", err);
      }
    }
    this._event(v ? "piloting" : "no_saucer");
    g.toast?.(v ? "You stole a flying saucer! It's yours now. (F gets out, F5 the view)" : "You made it out!", 5);
    this._sounds()?.whoosh();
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
    this.crew?.clear();
    this.crew = null;
    this.scene?.dispose();
    this.scene = null;
    this._sound?.stopAll();
    this._bossBar(false);
    this._objective("");
    this._hint("");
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
  // they were taken, in the Overworld (main.js playerState: after dims).
  saveOverride() {
    if (!this.active && !this.inside) return null;
    const r = this.ret;
    if (!r) return { dim: undefined, pos: null, ufoInt: { dream: 1 } };
    return { dim: undefined, pos: [Math.round(r.x * 1000) / 1000, Math.round(r.y * 1000) / 1000, Math.round(r.z * 1000) / 1000], ufoInt: { dream: 1 } };
  }

  // A guest's things kept by the host (main.js playerData).
  guestOverride() {
    if (!this.active && !this.inside) return null;
    const r = this.ret;
    return { dim: undefined, pos: r ? [Math.round(r.x * 1000) / 1000, null, Math.round(r.z * 1000) / 1000] : null };
  }

  load(saved) {
    if (saved && typeof saved === "object" && saved.dream) this._dream = true;
  }

  // ---------- Input ----------

  _key(e) {
    if (e.code !== "KeyF" || e.repeat || !this.active || this.phase !== "controls") return;
    if (this.game.gameState !== "playing") return;
    this._fPressed = true;
  }

  // ---------- Talking ----------

  // A line: a speech bubble over `m` (a creature, or null: a subtitle only),
  // and the subtitle at the bottom. opts: who, captain, pa, self, short.
  say(m, text, opts = {}) {
    if (!text) return;
    this._ensureUi();
    const who = opts.who || "";
    const colour = opts.self ? "#cde" : opts.pa ? "#9cf" : opts.captain ? "#fc6" : "#9f9";
    const ui = this._ui;
    if (!opts.short || !m) {
      this._sayQueue.push({ who, text, colour, t: Math.min(4.5, 1.8 + text.length * 0.045), italic: !!opts.self });
      if (this._sayQueue.length > 3) this._sayQueue.splice(0, this._sayQueue.length - 3);
    }
    if (m) {
      const b = el("div", `position:fixed;left:0;top:0;transform:translate(-50%,-100%);max-width:240px;padding:5px 9px;border-radius:10px;background:rgba(250,255,250,0.92);color:#123;font:600 13px sans-serif;text-align:center;pointer-events:none;z-index:6;box-shadow:0 2px 6px rgba(0,0,0,0.4);border:2px solid ${opts.captain ? "#c90" : "#4a6"}`, ui.bubbles);
      b.textContent = text;
      const tail = el("div", `position:absolute;left:50%;bottom:-8px;margin-left:-6px;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${opts.captain ? "#c90" : "#4a6"}`, b);
      void tail;
      this._bubbles.push({ el: b, m, until: performance.now() + Math.min(5000, 2200 + text.length * 50) });
      if (this._bubbles.length > 5) this._bubbles.shift().el.remove();
    }
    this._sounds()?.chirp(opts.captain ? 0.7 : opts.pa ? 1.6 : 1 + Math.random() * 0.5, text.length);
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
    const bubbles = el("div", "position:fixed;inset:0;pointer-events:none;z-index:6;overflow:hidden");
    bubbles.id = "ufoi-bubbles";
    this._ui = { white, obj, sub, hint, boss, bubbles, subT: 0, cur: null };
    return this._ui;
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
    if (on && c) ui.boss.querySelector(".b").style.width = `${Math.max(0, (c.m.health / c.m.maxHealth) * 100).toFixed(1)}%`;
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
// doors, the alarm, the lifts.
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

export { UFO_DIM, roomAt, DECK };
