// (Round 23) The cars in the game (js/vehicle-car.js is the car itself):
//   - parked Corvettes in random colours at the villages, the airports and
//     by the roads (by the open road where there are none), up to six
//     about; any of them can be taken (F), and is kept with the world once
//     driven (an untouched one goes when nobody is near; online: the host's);
//   - the pause menu's call-in (Creative), with a colour to pick;
//   - the gauges (speed, revs, gear, nitro) and the drift score on screen;
//   - drifts and jumps counted (stats: the car missions, js/mission-cars.js);
//   - the radio (js/radio.js), in every vehicle;
//   - the controls page's car section and the model's credit.
// installCars(game) is called once by main.js, after the helicopters.
import * as THREE from "three";
import { CAR_COLORS, CAR_COLOR_KEYS, randomCarColor, carEvents, loadCarModel, carModelState } from "./vehicle-car.js";
import { Radio, RADIO_TRACKS } from "./radio.js";
import { CONTROLS } from "./menu.js";
import { IS_SOLID, IS_LEAVES, IS_WET } from "./blocks.js";
import { WORLD_HEIGHT } from "./constants.js";
import { ASPHALT, ASPHALT_SLAB, ROAD_LINE, ROAD_LINE_SLAB } from "./content/roads.js"; // (Round 24)
const ROAD_BLOCKS = new Set([ASPHALT, ASPHALT_SLAB, ROAD_LINE, ROAD_LINE_SLAB]);

const MAX_PARKED = 6;
const DESPAWN = 700;
const SPAWN_EVERY = 3;

// The controls page: the car's keys, the radio and the model's credit.
const CAR_CONTROLS = [
  "Corvette C8 Z06 (car)",
  [
    ["W / S", "Throttle / brake; hold S at a standstill to reverse"],
    ["A / D", "Steer (the lock gets smaller with speed; a slide is caught for you)"],
    ["Space", "Handbrake: throw the tail out into a drift, then hold the throttle and steer into the slide"],
    ["Shift", "Nitro (blue flames; it refills by itself)"],
    ["R", "Back on its wheels (stuck or upside down)"],
    ["H", "Horn"],
    ["P / F5", "Camera: chase, far chase, cockpit, bumper; the mouse looks round"],
    ["Parked cars", "Corvettes stand at villages, airports and by the roads, in random colours: walk up and press F. A second player gets in as the passenger"],
    ["Radio (any vehicle)", ". next track, , previous, / on and off. Volume: Settings > Audio > Car radio"],
    ["Credits", "Corvette C8 Z06 model by RPMRender (Sketchfab, Standard licence). Radio music: the game's own"],
  ],
];

function groundTop(world, x, z) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  if (!world.getChunk(bx >> 4, bz >> 4)) return null;
  const start = Math.min(WORLD_HEIGHT - 1, (world.heightAt?.(bx, bz) ?? 120) + 6);
  for (let y = start; y >= 1; y--) {
    const id = world.getBlock(bx, y, bz);
    if (IS_WET[id]) return null;
    if (IS_SOLID[id] && !IS_LEAVES[id]) return { y: y + 1, id };
  }
  return null;
}

export class CarSystem {
  constructor(game) {
    this.game = game;
    this.vehicles = game.vehicles;
    this.world = game.world;
    this.spawnT = 2;
    this.keys = new Set(); // spots with a parked car now
    this.parkedOn = true;
    this.radio = new Radio(game);
    this.kindNext = 0;
    this.gaugeEl = null;
    this.driftEl = null;
    this.lastDrift = null;
    this.events = [];
    this._off = carEvents.on((type, car, data) => this._event(type, car, data));
    // (The model loads in the background now: the first car shows it sooner.)
    setTimeout(() => loadCarModel(), 4000);
  }

  get parked() {
    return this.vehicles.vehicles.filter((v) => v.isCar && v.parked && v.alive);
  }

  // ---------- Per frame ----------

  update(dt) {
    this.radio.update(dt);
    this._gauge();
    this._driftHud(dt);
    if (this.parkedOn) this._spawner(dt);
  }

  _host() {
    const mp = this.game.mp;
    return !mp?.active || !!this.game.net?.isHost;
  }

  _people() {
    const list = this.game.missions?.players?.();
    return list?.length ? list.map((p) => p.position) : [this.game.player.position];
  }

  _spawner(dt) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = SPAWN_EVERY;
    const veh = this.vehicles;
    if (!this._host() || veh.away || veh.here !== "overworld" || this.game.space?.solar?.active) return;
    if (this.world.dimInfo?.heightfield === false) return;
    // Untouched ones far from everybody go (their spot can have one again later).
    const people = this._people();
    for (const v of this.parked) {
      if (v.occupied || v.netOcc) continue;
      const near = people.some((p) => Math.hypot(p.x - v.pos.x, p.z - v.pos.z) < DESPAWN);
      if (!near) {
        this.keys.delete(v.spawnKey);
        veh.remove(v);
      }
    }
    if (this.parked.length >= MAX_PARKED) return;
    const p = people[Math.floor(Math.random() * people.length)];
    const kinds = ["village", "airport", "road"];
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[(this.kindNext + i) % kinds.length];
      if (this._spawnAt(kind, p)) {
        this.kindNext = (this.kindNext + i + 1) % kinds.length;
        return;
      }
    }
    this.kindNext = (this.kindNext + 1) % kinds.length;
  }

  // One parked car of `kind` near p: true if one was set out.
  _spawnAt(kind, p) {
    const T = this.world.terrain;
    if (kind === "village") {
      const v = T?.villages?.nearestVillage?.(p.x, p.z, 420);
      if (!v) return false;
      const key = `v:${Math.round(v.x)},${Math.round(v.z)}`;
      if (this.keys.has(key) || Math.hypot(v.x - p.x, v.z - p.z) < 25) return false;
      return !!this._parkNear(v.x, v.z, 12, 30, key);
    }
    if (kind === "airport") {
      const sites = T?.sites;
      const s = sites?.nearest?.(p.x, p.z, 650, "airport");
      if (!s) return false;
      const key = `a:${s.id ?? `${Math.round(s.x)},${Math.round(s.z)}`}`;
      if (this.keys.has(key)) return false;
      const c = sites.settlement?.(s) || { x: s.x, z: s.z };
      return !!this._parkNear(c.x, c.z, 20, 70, key, (x, z) => !sites.onRunway?.(x, z, 14));
    }
    // By a road (another part of the game may give the world roads), else
    // somewhere open: one spot a 300-block cell, a third of the cells.
    const a = Math.random() * Math.PI * 2;
    const d = 150 + Math.random() * 180;
    const x = p.x + Math.cos(a) * d;
    const z = p.z + Math.sin(a) * d;
    const roads = this.world.roads;
    if (roads?.nearest) {
      let r = null;
      try {
        r = roads.nearest(x, z, 200); // (js/roads.js: { x, z, heading, halfWidth, core, kind })
      } catch {}
      if (r && r.kind && r.kind !== "road") r = null; // (not on a bridge or in a tunnel)
      if (r && Number.isFinite(r.x) && Number.isFinite(r.z) && Number.isFinite(r.heading)) {
        const key = `r:${Math.round(r.x / 120)},${Math.round(r.z / 120)}`;
        if (this.keys.has(key)) return false;
        return !!this._parkBeside(r, key);
      }
    }
    const cx = Math.floor(x / 300);
    const cz = Math.floor(z / 300);
    const key = `o:${cx},${cz}`;
    const h = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0;
    if (h % 3 !== 0 || this.keys.has(key)) return false;
    return !!this._parkNear(x, z, 0, 18, key);
  }

  // (Round 24) A car beside the road at r (roads.nearest's point): on the
  // verge or a lay-by past it, parallel to the road, the whole car off the
  // asphalt (never in a lane), on level solid ground, not on a bridge or in a
  // tunnel: along the road a little either way, either side, nearest first.
  _parkBeside(r, key) {
    const roads = this.world.roads;
    const half = r.halfWidth;
    const fx = -Math.sin(r.heading);
    const fz = -Math.cos(r.heading);
    const sideSign = Math.random() < 0.5 ? 1 : -1;
    for (const along of [0, 9, -9, 18, -18, 30, -30]) {
      // (the road where the car would stand: its own heading there, on a bend too)
      const b = along ? roads.nearest(r.x + fx * along, r.z + fz * along, half + 6) : r;
      if (!b || b.kind !== "road" || !Number.isFinite(b.heading)) continue;
      const hx = -Math.sin(b.heading);
      const hz = -Math.cos(b.heading);
      for (const sd of [sideSign, -sideSign]) {
        for (const off of [1.45, 2.2, 3.3]) {
          // (the car is 2 wide: its near side `off - 1` past the asphalt's edge)
          const d = (half + off) * sd;
          const x = b.x - hz * d;
          const z = b.z + hx * d;
          // (the nearest road from there is this one, that far: not a junction, not another road's verge)
          const q = roads.nearest(x, z, half + 8);
          if (!q || q.kind !== "road" || q.edge !== b.edge || Math.abs(q.dist - Math.abs(d)) > 0.4) continue;
          const v = this._park(x, z, b.heading + (Math.random() < 0.5 ? 0 : Math.PI), key);
          if (v) return v;
        }
      }
    }
    return null;
  }

  // (Round 24) Whether a car at (x, z) heading yaw stands clear of every
  // road's asphalt (with a hand's width to spare): a parked car never blocks
  // a lane, by a road, in a village or at an airport.
  _offRoad(x, z, yaw) {
    const roads = this.world.roads;
    if (!roads?.nearest) return true;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const [lx, lz] of [[-1.05, -2.35], [1.05, -2.35], [-1.05, 2.35], [1.05, 2.35], [-1.05, 0], [1.05, 0], [0, 0]]) {
      let q = null;
      try {
        q = roads.nearest(x + lx * c + lz * s, z - lx * s + lz * c, 14);
      } catch {}
      if (q && q.dist <= (q.halfWidth ?? 4.5) + 0.3) return false;
    }
    return true;
  }

  // A car somewhere r0-r1 from (cx, cz): the car, or null.
  _parkNear(cx, cz, r0, r1, key, ok = null, color = null, tries = 10) {
    for (let i = 0; i < tries; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = r0 + Math.random() * (r1 - r0);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (ok && !ok(x, z)) continue;
      const v = this._park(x, z, Math.random() * Math.PI * 2, key, color);
      if (v) return v;
    }
    return null;
  }

  // A parked car at (x, z) heading yaw, on level dry ground with room: the car, or null.
  _park(x, z, yaw, key, color = null) {
    const w = this.world;
    const mid = groundTop(w, x, z);
    if (!mid) return null;
    if (!this._offRoad(x, z, yaw)) return null; // (Round 24: never on a road's asphalt)
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const [lx, lz] of [[-1.1, -2.4], [1.1, -2.4], [-1.1, 2.4], [1.1, 2.4], [0, -2.4], [0, 2.4], [-1.1, 0], [1.1, 0], [-1.1, -1.2], [1.1, -1.2], [-1.1, 1.2], [1.1, 1.2], [0, 0]]) {
      const g = groundTop(w, x + lx * c + lz * s, z - lx * s + lz * c);
      if (!g || Math.abs(g.y - mid.y) > 0.6) return null;
      if (ROAD_BLOCKS.has(g.id)) return null; // (Round 24: no wheel on a road's asphalt)
      // (Nothing solid over the body: a log, a wall, a roof.)
      for (let dy = 0; dy < 2; dy++) {
        const id = w.getBlock(Math.floor(x + lx * c + lz * s), Math.floor(g.y + dy), Math.floor(z - lx * s + lz * c));
        if (IS_SOLID[id] && !IS_LEAVES[id]) return null;
      }
    }
    // (Clear of other vehicles: the airports' parked aircraft, another car.)
    for (const v of this.vehicles.vehicles) if (Math.hypot(v.pos.x - x, v.pos.z - z) < (v.hitRadius ?? v.radius ?? 3) + 4) return null;
    const v = this.vehicles.create("car", { pos: [x, mid.y + 0.4, z], yaw, color: color || randomCarColor(), parked: true });
    if (!v) return null;
    v.parked = true;
    v.transient = true;
    v.keep = true;
    v.npc = true;
    v.spawnKey = key;
    if (key) this.keys.add(key);
    return v;
  }

  // ---------- Events: drifts, jumps ----------

  _local(car) {
    return car && car === this.vehicles.active && this.vehicles.seat === 0;
  }

  _event(type, car, data) {
    this.events.push({ type, id: car?.id, data, t: performance.now() });
    if (this.events.length > 50) this.events.shift();
    const stats = this.game.stats;
    const toast = this.game.toast;
    // (A jump counts for whoever drove it off the ramp, even if the landing wrecked the car.)
    if (!this._local(car) && !(type === "jump" && data?.driven)) return;
    if (type === "drift") {
      stats?.add?.("driftPoints", data.pts);
      this.lastDrift = { pts: data.pts, t: 2.2, combo: data.combo };
    } else if (type === "driftLost") {
      this.lastDrift = { pts: 0, t: 1.6, lost: true };
    } else if (type === "jump") {
      if (data.airtime >= 1 && data.dist >= 15) {
        stats?.add?.("carJumps");
        const lines = ["Hold my drink...", "NAILED IT!", "Did you see that?!", "Airborne Corvette!", "The insurance won't cover that."];
        toast?.(`${lines[Math.floor(Math.random() * lines.length)]} ${data.dist.toFixed(0)} m, ${data.airtime.toFixed(1)} s in the air`, 3);
      }
    }
  }

  // ---------- The gauges ----------

  _gaugeDom() {
    if (this.gaugeEl) return this.gaugeEl;
    const st = document.createElement("style");
    st.textContent = `
#car-gauge{position:fixed;right:22px;bottom:22px;width:190px;height:150px;pointer-events:none;z-index:30;font-family:system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;display:none}
#car-gauge svg{position:absolute;left:0;top:0}
#car-gauge .spd{position:absolute;left:0;right:0;top:52px;text-align:center;font:800 44px/1 system-ui,sans-serif;letter-spacing:-1px}
#car-gauge .unit{position:absolute;left:0;right:0;top:98px;text-align:center;font:600 12px system-ui;opacity:.8}
#car-gauge .gear{position:absolute;right:6px;top:4px;width:34px;height:34px;border-radius:8px;background:rgba(10,12,18,.7);border:2px solid rgba(255,255,255,.35);text-align:center;font:800 22px/30px system-ui}
#car-gauge .gear.hot{border-color:#ff5a3a;color:#ffd0c0}
#car-gauge .nitro{position:absolute;left:30px;right:30px;bottom:12px;height:7px;border-radius:4px;background:rgba(10,12,18,.6);overflow:hidden}
#car-gauge .nitro i{display:block;height:100%;background:linear-gradient(90deg,#3aa0ff,#8ff);width:0}
#car-gauge .nitro.on i{background:linear-gradient(90deg,#7cf,#fff)}
#car-gauge .nl{position:absolute;left:0;right:0;bottom:22px;text-align:center;font:600 10px system-ui;opacity:.7;letter-spacing:.1em}
#car-drift{position:fixed;left:50%;top:21%;transform:translateX(-50%);pointer-events:none;z-index:30;text-align:center;font:900 30px/1.05 system-ui,sans-serif;color:#ffe36b;text-shadow:0 2px 6px #000,0 0 18px rgba(255,140,0,.6);display:none;letter-spacing:.04em}
#car-drift small{display:block;font:700 15px system-ui;color:#fff}
#car-drift.lost{color:#ff7262}
body.hud-off #car-gauge,body.hud-off #car-drift{display:none!important}`;
    document.head.appendChild(st);
    const el = document.createElement("div");
    el.id = "car-gauge";
    // The rev arc: 240 degrees, the redline's red end.
    const R = 70;
    const cx = 95;
    const cy = 82;
    const arc = (a0, a1) => {
      const p = (a) => [cx + R * Math.cos(a), cy + R * Math.sin(a)];
      const [x0, y0] = p(a0);
      const [x1, y1] = p(a1);
      return `M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
    };
    const A0 = (150 * Math.PI) / 180;
    const A1 = (390 * Math.PI) / 180;
    const red = A0 + (A1 - A0) * (8250 / 9000);
    el.innerHTML = `<svg width="190" height="150"><path d="${arc(A0, A1)}" stroke="rgba(10,12,18,.55)" stroke-width="12" fill="none" stroke-linecap="round"/><path d="${arc(red, A1)}" stroke="rgba(255,60,40,.75)" stroke-width="12" fill="none"/><path class="rev" d="${arc(A0, A1)}" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" pathLength="1000" stroke-dasharray="0 1000"/></svg><div class="spd">0</div><div class="unit">km/h</div><div class="gear">1</div><div class="nl">NITRO</div><div class="nitro"><i></i></div>`;
    document.body.appendChild(el);
    this.gaugeEl = el;
    this._g = { rev: el.querySelector(".rev"), spd: el.querySelector(".spd"), gear: el.querySelector(".gear"), nitro: el.querySelector(".nitro"), bar: el.querySelector(".nitro i") };
    const d = document.createElement("div");
    d.id = "car-drift";
    document.body.appendChild(d);
    this.driftEl = d;
    return el;
  }

  _gauge() {
    const v = this.vehicles.active;
    const show = !!v?.isCar && v.alive && this.game.gameState === "playing";
    if (!show) {
      if (this.gaugeEl && this._shown) {
        this.gaugeEl.style.display = "none";
        this._shown = false;
      }
      return;
    }
    this._gaugeDom();
    if (!this._shown) {
      this.gaugeEl.style.display = "block";
      this._shown = true;
    }
    const sim = v.sim;
    const g = this._g;
    const spd = String(v.kmh);
    if (g.spd._t !== spd) g.spd.textContent = g.spd._t = spd;
    const gear = sim.gear < 0 ? "R" : String(sim.gear);
    if (g.gear._t !== gear) g.gear.textContent = g.gear._t = gear;
    g.gear.classList.toggle("hot", sim.rpm > 8250);
    const rev = Math.round(Math.min(1, sim.rpm / 9000) * 1000);
    if (g.rev._t !== rev) {
      g.rev._t = rev;
      g.rev.setAttribute("stroke-dasharray", `${rev} 1000`);
      g.rev.setAttribute("stroke", sim.rpm > 8250 ? "#ff6a4a" : "#fff");
    }
    const n = `${Math.round(sim.nitro * 100)}%`;
    if (g.bar._t !== n) g.bar.style.width = g.bar._t = n;
    g.nitro.classList.toggle("on", !!sim.nitroOn);
  }

  _driftHud(dt) {
    const v = this.vehicles.active;
    const el = this.driftEl;
    if (!el) return;
    let html = "";
    let lost = false;
    if (v?.isCar && v.drift?.t > 0.4 && this.vehicles.seat === 0) html = `DRIFT ${Math.round(v.drift.pts).toLocaleString("en-US")}<small>x${v.drift.combo.toFixed(1)}</small>`;
    else if (this.lastDrift && this.lastDrift.t > 0) {
      this.lastDrift.t -= dt;
      lost = !!this.lastDrift.lost;
      html = lost ? "DRIFT LOST<small>into the wall...</small>" : `+${this.lastDrift.pts.toLocaleString("en-US")}<small>drift points</small>`;
    }
    if (html !== this._driftHtml) {
      this._driftHtml = html;
      el.innerHTML = html;
      el.style.display = html ? "block" : "none";
    }
    el.classList.toggle("lost", lost);
  }

  // ---------- The pause menu's call-in: a colour to pick ----------

  _callInColours() {
    const btn = document.querySelector('#pause-callins [data-callin="corvette"]');
    if (!btn) return;
    const row = document.createElement("div");
    row.id = "car-colours";
    row.className = "car-colours";
    row.title = "The Corvette's colour (the call-in above and the Creative item)";
    const st = document.createElement("style");
    st.textContent = `.car-colours{display:flex;gap:6px;align-items:center;justify-content:center;margin:6px 0 2px;flex-wrap:wrap;font:600 12px system-ui;color:#cfd6e4}.car-colours button{width:22px;height:22px;border-radius:50%;border:2px solid rgba(255,255,255,.35);cursor:pointer;padding:0}.car-colours button.on{border-color:#fff;box-shadow:0 0 0 2px #6cf}.car-colours button.any{background:conic-gradient(#b3121a,#f0bd00,#2c8a3a,#1c4fc4,#b3121a)}`;
    document.head.appendChild(st);
    const label = document.createElement("span");
    label.textContent = "Corvette colour:";
    row.appendChild(label);
    const pick = (k) => {
      this.vehicles.carColorPick = k;
      for (const b of row.querySelectorAll("button")) b.classList.toggle("on", b.dataset.color === (k || "any"));
    };
    for (const k of ["any", ...CAR_COLOR_KEYS]) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.color = k;
      b.title = k === "any" ? "Random" : CAR_COLORS[k].name;
      if (k === "any") b.className = "any";
      else b.style.background = `#${CAR_COLORS[k].hex.toString(16).padStart(6, "0")}`;
      b.addEventListener("click", () => pick(k === "any" ? null : k));
      row.appendChild(b);
    }
    btn.closest(".callin-grid")?.after(row);
    pick(null);
  }

  dispose() {
    this._off?.();
    this.radio.dispose();
  }
}

export function installCars(game) {
  const veh = game.vehicles;
  if (veh.cars) return veh.cars;
  const cars = new CarSystem(game);
  veh.cars = cars;
  // The controls page (before "Game").
  if (!CONTROLS.some(([t]) => t === CAR_CONTROLS[0])) {
    const i = CONTROLS.findIndex(([t]) => t === "Game");
    CONTROLS.splice(i < 0 ? CONTROLS.length : i, 0, CAR_CONTROLS);
  }
  cars._callInColours();
  const update = veh.update.bind(veh);
  veh.update = (dt) => {
    update(dt);
    cars.update(dt);
  };
  return cars;
}

export { CAR_COLORS, CAR_COLOR_KEYS, RADIO_TRACKS, carModelState };
void THREE;
