// Menus around the game: the main menu (Round 8: Play with the mode and
// "New world", Multiplayer, Settings; Mods and the key list are in
// Settings) over a slow camera flyover of the world (Round 12: with a UFO
// drifting across the sky only for a Missions world), and the sub-screens
// shared by the main menu and the pause menu (settings, mods, controls,
// stats). Opening a sub-screen hides the menu it came from; Back (or Esc)
// returns to it.
import * as THREE from "three";
import { createUfoModel, randomUfoSpec } from "./ufo-models.js";
import { missionsLayer } from "./worldtype.js";

// The controls reference: [section, [[keys, action], ...]].
export const CONTROLS = [
  ["On foot", [
    ["W A S D", "Move"],
    ["Mouse", "Look around"],
    ["Space", "Jump / swim up (double-tap to fly in Creative)"],
    ["Ctrl or double-tap W", "Sprint"],
    ["Shift", "Sneak (won't walk off edges) / fly down"],
    ["Left click", "Mine a block / attack (hold to keep mining)"],
    ["Right click", "Place a block / use / eat / fire the weapon in hand"],
    ["Both mouse buttons (hold)", "Binoculars: a strong zoom (strength in Settings > Controls)"],
    ["1-9 / mouse wheel", "Pick a hotbar slot"],
    ["E", "Inventory (all items in Creative)"],
    ["Q", "Drop the held item (whole stack with Ctrl)"],
    ["M", "The mission board (a Missions world): what comes next, start one now, stop the missions, retry or abandon one"], // (Round 17: the missions come by themselves)
    ["Shift+M", "Stop the missions (they come one after another, no waiting) or resume them; also while flying"], // (Round 21)
    ["Middle click", "Pick the targeted block (Creative)"],
    ["F11 or Alt+Enter", "Fullscreen (or the Fullscreen button on the main and pause menus; Settings > Graphics > Fullscreen keeps it on). In Chrome and Edge fullscreen also locks the keyboard, so Ctrl+W, Ctrl+R and the like reach the game instead of closing or reloading the page; hold Esc to leave fullscreen then"],
  ]],
  ["Weapons (Mods on)", [
    ["Grenade", "Hold right click to charge, release to throw"],
    ["Pistol", "Right click fires"],
    ["Bazooka", "Right click fires; hold with a target near the crosshair to lock on, release to launch a homing rocket"],
    ["Railgun", "Hold right click ~1 s to charge: one beam through everything (blocks, creatures, UFOs)"],
    ["Laser minigun", "Hold right click: the barrels spin up, then a huge stream of laser bolts"],
    ["Bow", "Hold right click to draw (about 1 s for full power), let go to shoot"],
    ["Armor", "Right click a piece in hand to put it on (or use the four armor slots in the inventory): it turns away damage and wears out"],
    ["R", "Reload the weapon in hand (magazines reload by themselves when empty)"],
    ["Machine gun", "Hold right click for automatic fire"],
    ["Sniper rifle", "Right click scopes in and out, left click fires"],
    ["Laser blaster", "Right click fires (hold for repeat); color in Settings > Weapons"],
    ["Airstrike", "Aim the laser, right click: meteors rain down after a delay"],
  ]],
  ["Vehicles (Mods on)", [
    ["F", "Board a vehicle nearby / get out (in the air: eject with a parachute)"],
    ["Airports", "Jets are not called in: walk to a jet parked at an airport (F3 shows the nearest) and press F to climb in"],
    ["P (or F5)", "Change the view: a jet or plane chase / cockpit (first person, with its instruments, HUD and gun cross), a helicopter chase / gunner / cockpit, a UFO chase / cockpit (from its bridge) / far / belly, a tank chase / sight; a passenger chase / pilot's view / seat"], // (Round 23: P, as F5 is a media key on many laptops)
    ["I", "Stats and controls of the vehicle you are in"],
  ]],
  ["Your UFO", [
    ["Mouse", "Look and steer"],
    ["W / S", "Fly along the view / back"],
    ["A / D", "Sideways"],
    ["Space / Shift", "Up / down"],
    ["Mouse wheel", "Cruising speed (slow hover to extremely fast)"],
    ["Ctrl or double-tap W (hold)", "Boost"],
    ["Left click", "The ship's own weapon, the way its kind fights (rapid bursts, heavy plasma, a spread fan, charged shots, a sweeping beam, seekers or pulse bolts; all aimed at the crosshair)"],
    ["Right click (hold)", "Tractor beam: any altitude; a bigger ship also pulls in and swallows smaller UFOs and enemy jets"],
    ["T (hold)", "Lock-on: after 3 s a salvo of homing laser bolts leaves the ship (let go earlier to cancel)"],
    ["R", "Teleport dash: the ship streaks along the view in a split second; hold R to keep streaking (no distance limit). Distance and travel time, or off, in Settings > Vehicles"],
    ["B", "Superweapon: after a short charge, a huge laser straight down"],
    ["G", "Ghost mode on / off: fly through terrain, burning a tunnel"],
    ["P (or F5)", "Views: chase / cockpit (first person from the bridge under the dome: the crosshair is the aim, every weapon works) / far / belly"], // (Round 23)
  ]],
  ["Fighter jet, B-2 bomber and SR-71", [
    ["Mouse", "Steer (flight assist: fly toward the crosshair)"],
    ["W / S", "Throttle up / down (a takeoff roll takes about 175 blocks, 130 in the F-16, 270 in the B-2, 300 in the SR-71: use a runway)"],
    ["Shift", "Afterburner while held (much more thrust and a higher top speed); double tap Shift to latch it on, double tap again (or S) to let it go"], // (Round 17: the latch)
    ["X (or 1 / 2 / 3 / 4)", "Switch the right button's weapon: normal missiles / the SUPER MISSILE (one at a time, slow, a huge blast, 14 s to reload; locks like a missile) / the MINI-NUKE / the NOSE LASER. The HUD shows which, its reload, ammo or charge"], // (Round 17: the heavy missile; Round 20: the mini-nuke, the laser)
    ["Mini-nuke (X or 3)", "A small tactical nuke on a missile, in every jet (1-2 aboard, the B-2 4): right click launches it (hold to lock). It arms after 1.6 s (a hit sooner is a dud), then a flash, a mushroom cloud and a crater about 35 blocks in radius. Its blast hurts you too within about 95 blocks: fire from far off (DANGER CLOSE on the HUD). One more every 90 s, or land and stop to rearm"], // (Round 20)
    ["Nose laser (X or 4)", "Right click: a short, hard laser burst from under the nose (55 damage, 1,200 blocks), then 0.8 s to recharge (held: one a second). It bends a little onto a UFO or enemy aircraft close to the nose (blue corner ticks show which); a burst on a block burns a small hole"], // (Round 20; Round 21: bursts, aim assist)
    ["A / D", "Roll (hold for a full 360; let go and it stops cleanly)"],
    ["Q / E", "Rudder (yaw)"],
    ["Space (hold)", "Air brakes: panels (F-16) or control surfaces (F-22) open, the jet sheds speed very fast and turns much tighter; too slow and it stalls. On the ground: wheel brakes"],
    ["Left click", "Autocannon (aims a little for you; overheats: watch the heat bar). The B-2 and the SR-71 have none. While a lock is building or locked: cancels it (nothing fires)"],
    ["Right click", "Unguided missile, straight ahead"],
    ["Right click (hold)", "Missile lock on the UFO or enemy aircraft nearest the view centre (ones attacking you first), even behind you; once it starts on a target it never switches to another. Release after 1 s: one missile; keep holding while a spiral closes in around the target for a salvo (4 from the F-22, 2 from the F-16; the B-2 fires one at a time). You keep full control while the camera looks at the target. The view follows the target until the hit; right click brings it back. Let go before LOCKED: nothing fires"],
    ["Both mouse buttons (hold)", "Free look from where you are looking now; the aircraft holds its attitude"],
    ["Radar", "Bottom right while flying: UFOs (red diamonds), enemy aircraft (orange), other players, airports (white bars), missiles coming at you (blinking red), the mission (yellow star)"],
    ["Roll away", "A close enemy missile misses, narrowly, when you roll more than about 90 degrees (it needs a few seconds before it works again)"],
    ["Scrapes", "A light touch of the ground, a tree or a building with a wingtip, the tail or the belly (shallow and slow) only scrapes: sparks and a little damage, no bounce. The nose, a steep angle or a fast hit still crashes"], // (Round 17)
    ["C", "Flares: fool missiles and seeking shots"],
    ["B", "B-2 only: drop the big nuke (it falls on a parachute: get clear!)"],
    ["SR-71", "No missiles or cannon, the fastest thing with wings: Mach 1.7 low down, Mach 3.2 high up (above about 1,800 blocks, its ceiling about 3,500); slow to turn and roll. Right click: a reconnaissance photo (counts every UFO, aircraft and alien vehicle within 3,000 blocks); X switches to its mini-nuke and nose laser"],
    ["F", "Get out on the ground, eject in the air"],
  ]],
  // (Round 22) The other aircraft: the jet's controls, plus their own.
  ["A-10, F-35B, Su-57, F-14, P-51 and AC-130", [
    ["V", "The aircraft's special: the F-35B's HOVER, the F-14's WINGS (auto / forward / back), the AC-130's ORBIT"],
    ["F-35B hover (V)", "Below about 330 km/h: the nozzle swivels down, the lift fan opens. Space up, Shift down, W / S forward / back, Q / E sideways, the mouse turns (and lifts the nose a little to aim). Lands and takes off straight up and down; V again flies on the wings (the lift fan carries it until they do). Stealthy: enemy fighters lock on late, the UFOs' aim is poor"],
    ["A-10", "Slow and very tough, short takeoffs. Left click: the GAU-8 (a huge 30 mm gatling: BRRRT). X / 1-5: Maverick missiles, rockets (a pair a click, hold for a ripple), bombs (the HUD's pipper shows where they land), the mini-nuke, the laser"],
    ["Su-57", "Thrust vectoring: the most agile, still turning when slow; its flight control keeps the wing flying, but with the air brakes open (Space) the nose goes wherever you pull it, past the stall (a cobra, a post-stall turn). The fastest fighter (Mach 1.35)"],
    ["F-14", "Swing wings: forward (20 degrees) slow, sweeping back to 68 with speed (V overrides). Phoenix missiles: lock from much farther, a salvo of six. Two seats"],
    ["P-51", "A WWII propeller fighter: six .50 calibre guns (left click), bombs and rockets (X); Shift is war emergency power. It sits tail down: the tail comes up on the takeoff roll"],
    ["AC-130", "A gunship (ten seats), four turboprops. V circles the point under the crosshair (or the locked target), the view the gunner's: the mouse aims, left click the 25 mm, right click the 40 mm / 105 mm (X), missiles, the mini-nuke or the laser; V or A / D breaks off. Out of the orbit the guns fire out of the left side, down"],
  ]],
  ["Game", [
    ["Esc", "Pause menu (settings, mods, missions, stats)"],
    ["F1", "Hide the HUD"],
    ["F3", "Debug info"],
    ["P (or F5)", "Camera: first person / third person behind / in front (facing you); in a vehicle, its views"], // (Round 23)
    ["Tab (hold, online)", "Scoreboard: players, pings, Dogfight kills"],
  ]],
];

// Extra sections added later (vehicles fill in their own controls).
export function renderControls(el, extra = []) {
  const sections = [...CONTROLS, ...extra];
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  el.innerHTML = sections
    .map(([title, rows]) => `<h3>${esc(title)}</h3><table>${rows.map(([k, a]) => `<tr><td>${esc(k)}</td><td>${esc(a)}</td></tr>`).join("")}</table>`)
    .join("");
}

export class MenuScreens {
  constructor() {
    this.stack = []; // ids of the screens under the current one
    this.current = null;
    this.onOpen = {}; // id -> fn() (refresh contents when shown)
    for (const btn of document.querySelectorAll(".back-btn")) btn.addEventListener("click", () => this.back());
  }

  get open() {
    return this.current !== null;
  }

  // Shows sub-screen `id` over `from` (the element id of the menu it was
  // opened from, which is hidden meanwhile).
  show(id, from) {
    if (this.current) {
      document.getElementById(this.current).classList.add("hidden");
      this.stack.push(this.current);
    } else if (from) {
      document.getElementById(from).classList.add("hidden");
      this.stack.push(from);
    }
    this.current = id;
    document.getElementById(id).classList.remove("hidden");
    this.onOpen[id]?.();
  }

  back() {
    if (!this.current) return false;
    document.getElementById(this.current).classList.add("hidden");
    const prev = this.stack.pop() || null;
    if (prev) document.getElementById(prev).classList.remove("hidden");
    // Only sub-screens are "current"; the start and pause menus are not.
    this.current = prev && prev !== "start-menu" && prev !== "pause-menu" ? prev : null;
    if (!this.current) this.stack.length = 0;
    return true;
  }

  // Closes every sub-screen without showing what was under them.
  closeAll() {
    if (this.current) document.getElementById(this.current).classList.add("hidden");
    for (const id of this.stack) if (id !== "start-menu" && id !== "pause-menu") document.getElementById(id).classList.add("hidden");
    this.stack.length = 0;
    this.current = null;
  }
}

// Tips shown (one at a time, rotating) at the bottom of the main menu.
// (Round 11) The tips for a Missions world (the UFO war), then a Survival
// world's (vanilla), and the ones about both.
export const MENU_TIPS = [
  "Missions starts with a sword: skeletons drop bows, supply crates bring guns, alien leaders carry alien weapons.",
  "Every Missions game draws its own campaign: four acts from small to big, the missions shuffled within them. What comes next is classified.",
  "Supply crates drop by parachute with orange smoke: walk up to open one.",
  "Hold the right mouse button with the bazooka to lock on; release for a homing rocket.",
  "The railgun's beam goes through everything: blocks, creatures and UFOs.",
  "Jets wait at airports: walk up to one and press F (F3 shows the nearest). In Creative, Esc > Call in puts you straight in the air.",
  "In the jet, tap right click for an unguided missile, or hold it to lock: 1 second for one, until the spiral closes for a salvo. Left click cancels a lock.",
  "Only the B-2 bomber carries the nuke: find one at an airport (it is the big flying wing).",
  "The SR-71 Blackbird is unarmed but nothing catches it: climb above 1,800 blocks for Mach 3. Some airports have one on the runway.",
  "Press C in the jet for flares: they fool missiles and seeking shots.",
  "In a fighter, X switches to the SUPER MISSILE: one huge blast, then a long reload. Double tap Shift to latch the afterburner on.", // (Round 17)
  "Every jet carries a MINI-NUKE (X or 3) and a NOSE LASER (X or 4, hold right click). Launch the mini-nuke from far off: its blast reaches you too.", // (Round 20)
  "The F-35B can hover: slow down and press V, then land anywhere (Space / Shift up and down).", // (Round 22)
  "The AC-130 gunship circles a target with V: its side guns stay on it, the mouse aims.", // (Round 22)
  "The A-10's left click is the GAU-8: nothing on the ground survives a burst. Its bombs land where the HUD's pipper is.", // (Round 22)
  "Press I in any vehicle for its stats and controls.",
  "A UFO shot down over land may crash in one piece: board it with F and fly it yourself (in Missions from the Salvage mission).",
  "In your own UFO: R dashes you forward (hold it to keep going), B fires a huge laser straight down.",
  "Armor drops from aliens, guards and zombies now and then: put it on with a right click. Better material, less damage taken.",
  "Golden apples add extra hearts on top of your health.",
  "UFOs are mostly peaceful: they turn hostile if you shoot them or stare at them too long.",
  "Patrol fighters hunt UFOs and leave you alone, unless you shoot at one of them.",
  "Want plain Minecraft? The Survival card makes a Survival world: no UFOs, no missions, no mod weapons.",
  "Multiplayer works in every mode: Multiplayer > Host a game, and pick Survival, Creative, Missions or Dogfight.",
  "Settings > Graphics > Fullscreen: in fullscreen, Ctrl+W can't close the page while you sprint (Chrome and Edge).",
];
export const SURVIVAL_TIPS = [
  "A Survival world is normal Minecraft: you start with nothing. Punch a tree for wood.",
  "Esc > Game mode switches a Survival world to Creative and back: it stays a Survival world.",
  "The Missions card is the mods add-on: the UFO war, with missions, loot, supply drops and vehicles, in a world of its own.",
  "Creatures come out at night: build a shelter before the first dusk.",
  "Multiplayer works in every mode: Multiplayer > Host a game, and friends join with the room code.",
  "Settings > Graphics > Fullscreen: in fullscreen, Ctrl+W can't close the page while you sprint (Chrome and Edge).",
];

// The main menu's frame rate readout and its low-FPS advice: a live counter,
// and after a few seconds of measuring, a suggestion to lower the graphics
// preset if the menu itself runs poorly.
export class MenuPerf {
  constructor({ fpsEl, recEl, recTextEl, recBtn, tipEl, onApply, tips = MENU_TIPS }) {
    this.fpsEl = fpsEl;
    this.tips = tips.length ? tips : MENU_TIPS;
    this.recEl = recEl;
    this.recTextEl = recTextEl;
    this.recBtn = recBtn;
    this.tipEl = tipEl;
    this.onApply = onApply;
    this.preset = "ultra";
    this.suggest = null;
    this.reset();
    this._tip = Math.floor(Math.random() * this.tips.length);
    this._tipT = 0;
    // (the Low notice has no preset to apply: its OK just closes it)
    if (recBtn) recBtn.addEventListener("click", () => {
      if (this.suggest) this.onApply?.(this.suggest);
      else this.recEl?.classList.add("hidden");
    });
  }

  reset() {
    this.time = 0;
    this.frames = 0;
    this.acc = 0;
    this.samples = [];
    this.fps = 0;
    this.suggest = null;
    this.judged = false; // (judged once per preset; a dismissed notice stays closed)
    if (this.recEl) this.recEl.classList.add("hidden");
  }

  // (Round 12) The tips for the world type the menu shows (it follows the
  // picked card): a tip of the new set at once.
  setTips(tips) {
    if (!tips?.length || tips === this.tips) return;
    this.tips = tips;
    this._tip = Math.floor(Math.random() * tips.length);
    this._tipT = 0;
  }

  // The preset to suggest for a measured frame rate, or null when it is fine
  // (about 40 FPS is the goal; each step down is roughly 1.5x faster).
  static recommend(preset, fps, order = ["low", "medium", "high", "ultra"]) {
    const i = order.indexOf(preset);
    if (i <= 0 || !(fps > 0) || fps >= 40) return null;
    const steps = Math.max(1, Math.ceil(Math.log(40 / fps) / Math.log(1.5)));
    const j = Math.max(0, i - steps);
    return j < i ? order[j] : null;
  }

  update(dt, preset) {
    if (preset !== this.preset) {
      this.preset = preset;
      this.reset();
    }
    this.time += dt;
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.5) {
      this.fps = this.frames / this.acc;
      this.frames = 0;
      this.acc = 0;
      if (this.fpsEl) {
        const f = Math.round(this.fps);
        this.fpsEl.textContent = `FPS ${f}`;
        this.fpsEl.classList.toggle("warn", f < 40 && f >= 24);
        this.fpsEl.classList.toggle("bad", f < 24);
      }
      // After a warm-up (shaders and chunks settling), measure for a few seconds.
      if (this.time > 3 && !this.judged && this.samples.length < 8) this.samples.push(this.fps);
      if (!this.judged && this.samples.length === 8 && this.recEl) {
        this.judged = true;
        const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
        const rec = MenuPerf.recommend(this.preset, avg);
        if (rec) {
          this.suggest = rec;
          const name = rec[0].toUpperCase() + rec.slice(1);
          this.recTextEl.textContent = `The menu runs at only ${Math.round(avg)} FPS on ${this.preset[0].toUpperCase() + this.preset.slice(1)}. ${name} graphics will run much smoother.`;
          this.recBtn.textContent = `Use ${name}`;
          this.recEl.classList.remove("hidden");
        } else if (this.preset === "low" && avg < 30) {
          this.recTextEl.textContent = `Only ${Math.round(avg)} FPS even on Low: try a smaller render distance in Settings.`;
          this.recBtn.textContent = "OK";
          this.recEl.classList.remove("hidden");
        }
      }
    }
    // Rotate the tips.
    this._tipT -= dt;
    if (this._tipT <= 0 && this.tipEl) {
      this._tipT = 8;
      this.tipEl.textContent = `Tip: ${this.tips[this._tip % this.tips.length]}`;
      this._tip++;
    }
  }
}

// The main menu's animated background: the camera glides in a slow circle
// high over the start of the world, looking out over the land, while a UFO
// (a different one each time: saucers, spheres, all sorts) crosses the sky.
// It can be shot: click it (a few hits and it blows up, then the next one
// comes by sooner). (Round 12) The UFOs only for a Missions world (the menu
// shows Survival and Creative as plain Minecraft): setUfos, as the menu's
// cards change; switched on, one flies in, switched off, it climbs away.
export class MenuFlyover {
  constructor(scene, world, { effects = null, audio = null, ufos = missionsLayer() } = {}) {
    this.world = world;
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.ufos = !!ufos;
    this._leaving = 0; // > 0: seconds the UFO in the sky has been flying off
    this.time = 0;
    this.center = new THREE.Vector3();
    this.ufo = null;
    this.radius = 5.5;
    this.health = 4;
    this.score = 0;
    this.onScore = null; // (n) => void
    this.dead = false;
    this._from = new THREE.Vector3();
    this._to = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._camera = null;
    this._passT = -1; // seconds into the current pass (< 0: waiting)
    this._gap = 4; // seconds until the next pass starts
    this._boost = 0;
    this._flash = 0;
    this._ray = new THREE.Ray();
    this._sphere = new THREE.Sphere();
    this._pt = new THREE.Vector3();
    this._c = { hot: new THREE.Color(4, 2.6, 1), dark: new THREE.Color(0.18, 0.17, 0.16), light: new THREE.Color(0.55, 0.53, 0.5), hull: new THREE.Color(0.55, 0.62, 0.7) };
    this.active = false;
  }

  setCenter(v) {
    this.center.copy(v);
  }

  // (Round 12) UFOs over the menu, or none (a Survival world shown).
  setUfos(on) {
    on = !!on;
    if (on === this.ufos) return;
    this.ufos = on;
    if (on) {
      // (One flies in shortly; one still flying off comes back as the next pass.)
      if (this._passT < 0) this._gap = Math.min(this._gap, 1.5);
    } else if (this._passT >= 0 && this.ufoVisible) {
      this._leaving = 1e-3;
    } else {
      this._passT = -1;
      if (this.ufo) this.ufo.root.visible = false;
    }
  }

  _groundAt(x, z) {
    const y = this.world.surfaceY(Math.floor(x), Math.floor(z));
    return y >= 0 ? y : this.world.heightAt(Math.floor(x), Math.floor(z));
  }

  // A fresh saucer (or sphere, or ...) for the next pass.
  _newUfo() {
    if (this.ufo) {
      this.scene.remove(this.ufo.root);
      this.ufo.dispose?.();
    }
    this.radius = 4 + Math.random() * 3.5;
    this.ufo = createUfoModel(randomUfoSpec(Math.random), this.radius, { castShadow: false });
    this.ufo.root.visible = false;
    this.scene.add(this.ufo.root);
    this.health = 4;
    this.dead = false;
  }

  update(dt, camera, night = 0) {
    this.active = true;
    this._camera = camera;
    this.time += dt;
    const t = this.time;
    const R = 30;
    const a = t * 0.028;
    const c = this.center;
    const x = c.x + Math.cos(a) * R;
    const z = c.z + Math.sin(a) * R;
    // Keep well above whatever is below and around.
    let ground = this._groundAt(x, z);
    for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) ground = Math.max(ground, this._groundAt(x + dx, z + dz));
    const targetY = Math.max(ground, c.y) + 16 + Math.sin(t * 0.13) * 3;
    if (!this._camY) this._camY = targetY;
    this._camY += (targetY - this._camY) * Math.min(1, dt * 0.6);
    camera.position.set(x, this._camY, z);
    // Look along the circle and a little outward, gently down at the land.
    const ahead = a + 0.55;
    this._look.set(c.x + Math.cos(ahead) * R * 2.2, this._camY - 12, c.z + Math.sin(ahead) * R * 2.2);
    camera.rotation.order = "YXZ";
    const d = this._look.clone().sub(camera.position);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    camera.rotation.set(pitch, yaw, Math.sin(t * 0.2) * 0.02);
    camera.updateMatrixWorld(true);

    // A UFO crosses the view: a pass lasts ~22 s, with a few seconds between.
    const DUR = 22;
    if (this._passT < 0 && this.ufos) {
      this._gap -= dt;
      if (this._gap <= 0) {
        this._newUfo();
        const fwd = this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        this._dir = this._dir === 1 ? -1 : 1;
        const base = camera.position.clone().addScaledVector(fwd, 85 + Math.random() * 25);
        this._from.copy(base).addScaledVector(right, -150 * this._dir).add(new THREE.Vector3(0, 4 + Math.random() * 8, 0));
        this._to.copy(base).addScaledVector(right, 150 * this._dir).add(new THREE.Vector3(0, 14 + Math.random() * 10, 0));
        this._passT = 0;
      }
    }
    const ufo = this.ufo;
    if (this._passT >= 0 && ufo) {
      this._boost = Math.max(0, this._boost - dt);
      this._flash = Math.max(0, this._flash - dt * 4);
      this._passT += dt * (1 + this._boost * 1.2);
      // (Flying off: faster along its way, and up and out of the sky.)
      if (this._leaving > 0) {
        this._leaving += dt;
        this._passT += dt * 1.5;
      }
      const u = this._passT / DUR;
      if (u > 1 || this._leaving > 4) {
        this._passT = -1;
        this._gap = this._leaving > 0 && this.ufos ? 1.5 : 5 + Math.random() * 3;
        this._leaving = 0;
        ufo.root.visible = false;
      } else {
        ufo.root.visible = !this.dead;
        // Slow in the middle (it pauses to "look"), faster at the ends.
        const s = u + Math.sin(u * Math.PI * 2) * -0.08;
        ufo.root.position.lerpVectors(this._from, this._to, s);
        ufo.root.position.y += Math.sin(t * 1.3) * 1.2 + this._leaving * this._leaving * 7;
        ufo.body.rotation.z = Math.sin(t * 0.9) * 0.08 + this._boost * 0.25;
        ufo.body.rotation.y = t * 0.8;
        ufo.light.flash?.setRGB(this._flash * 0.9, this._flash * 0.25, 0);
        ufo.animate(t, { night: 0.35 + 0.65 * night, damage: 1 - this.health / 4, angry: this._boost > 0 ? 1 : 0 });
      }
    }
  }

  get ufoVisible() {
    return !!this.ufo && this.ufo.root.visible && !this.dead && this._leaving === 0;
  }

  // Whether a screen point (normalized device coordinates) is over the UFO.
  hovering(ndcX, ndcY) {
    return !!this._hit(ndcX, ndcY);
  }

  _hit(ndcX, ndcY) {
    if (!this.ufoVisible || !this._camera) return null;
    const cam = this._camera;
    const dir = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize();
    this._ray.set(cam.position, dir);
    // A little forgiving: it is a small target far away.
    this._sphere.set(this.ufo.root.position, this.radius * 1.5 + 2);
    return this._ray.intersectSphere(this._sphere, this._pt);
  }

  // Fire at a screen point. Returns { hit, killed } (or null when the shot missed).
  // (Round 12) No UFOs over this menu: nothing to shoot at, not even a miss
  // ({ hit: false }: no whiz past either).
  shoot(ndcX, ndcY) {
    if (!this.ufos) return { hit: false, killed: false };
    const at = this._hit(ndcX, ndcY);
    if (!at) return null;
    const fx = this.effects;
    const p = this.ufo.root.position;
    this.health--;
    this._flash = 1;
    this._boost = 1.6; // it jinks away
    if (fx) {
      for (let i = 0; i < 10; i++) fx.glow.spawn({ x: at.x, y: at.y, z: at.z, vx: (Math.random() - 0.5) * 12, vy: Math.random() * 8, vz: (Math.random() - 0.5) * 12, life: 0.35, size0: 0.5, size1: 0.08, color0: this._c.hot, gravity: 0.4, drag: 2 });
    }
    this.audio?.playUfoHit?.(70);
    if (this.health > 0) return { hit: true, killed: false };
    // Down: it blows up (light, sparks, smoke, hull pieces) and the next one comes sooner.
    this.dead = true;
    this.ufo.root.visible = false;
    this.score++;
    this._passT = -1;
    this._gap = 3;
    if (fx) {
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2;
        const e = (Math.random() - 0.5) * Math.PI;
        const sp = 5 + Math.random() * 20;
        fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp, life: 0.5 + Math.random() * 0.7, size0: 1.5 + Math.random() * 2.5, size1: 0.2, color0: this._c.hot, gravity: 0.3, drag: 1.4 });
      }
      for (let i = 0; i < 16; i++) fx.smoke.spawn({ x: p.x + (Math.random() - 0.5) * 3, y: p.y + (Math.random() - 0.5) * 3, z: p.z + (Math.random() - 0.5) * 3, vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5, vz: (Math.random() - 0.5) * 5, life: 2 + Math.random() * 1.5, size0: 1.5, size1: 7, color0: this._c.dark, color1: this._c.light, alpha: 0.6, drag: 1 });
      for (let i = 0; i < 16; i++) fx.debris.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 22, (Math.random() - 0.3) * 18, (Math.random() - 0.5) * 22, 0.3 + Math.random() * 0.4, this._c.hull, 2 + Math.random() * 2);
      if (fx.flashLight) {
        fx.flashLight.position.copy(p);
        fx.flashLight.distance = 90;
        fx._flashPower = 500;
        fx._flashTime = 0;
      }
    }
    this.audio?.playExplosion?.(70);
    if (this.onScore) this.onScore(this.score);
    return { hit: true, killed: true };
  }

  hide() {
    this.active = false;
    if (this.ufo) this.ufo.root.visible = false;
  }
}
