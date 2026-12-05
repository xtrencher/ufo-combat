// (Round 23) The car missions' set-up in the world (the director's part; the
// missions are registered in js/mission-catalog.js, the car is
// js/vehicle-car.js, the parked cars and the counting js/cars.js).
// missions.js calls carMission(director) twice a second while one runs
// ("car" event), carMissionFrame(director, dt) every frame, and
// carCleanup(director) when it ends.
//
//   hold_my_drink  "Hold my drink": a wooden ramp is built ahead of you;
//                  hit it fast and fly (1+ s in the air, 15+ m).
//   drift_king     "Drift King": score drift points (sideways at speed;
//                  the combo grows the longer the slide; a wall loses it).
//   delivery_rush  "Delivery Rush": a pizza for the general, through
//                  checkpoints against the clock (each one adds time).
//   getaway        "Getaway": a hijacked gunship hunts your car; get to the
//                  far airport (marked) in one piece.
//
// Each one gives the players a Corvette near them (marked until somebody
// gets in), like the other missions give their vehicle.
import * as THREE from "three";
import { BLOCK } from "./blocks.js";
import { SEA_LEVEL, WORLD_HEIGHT } from "./constants.js";
import { IS_SOLID, IS_LEAVES } from "./blocks.js";
import { randomCarColor } from "./vehicle-car.js";

const OAK_SLAB = 1125; // (content/ids.js: the bottom half)
const RAMP_LEN = 14;
const RAMP_W = 5;

const FUNNY = {
  hold_my_drink: ["Hold my drink. Watch this.", "Somebody built a ramp. It would be rude not to.", "Physics is more of a suggestion."],
  drift_king: ["Tyres are a consumable.", "If you're not sideways, you're doing it wrong.", "The tyre shop sends its thanks."],
  delivery_rush: ["A pizza for the general. It has pineapple. Don't ask.", "Thirty minutes or it's free. The general doesn't do free.", "Extra cheese, extra speed."],
  getaway: ["Floor it. The gunship has a grudge.", "They want their car back. Whoever 'they' are.", "Nobody said the getaway would be subtle."],
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function inCar(p) {
  const v = p?.vehicle;
  return !!(v && v.isCar && v.alive);
}

// The car of somebody driving one now (or null).
function anyCar(d) {
  for (const p of d._people()) if (inCar(p)) return p.vehicle;
  return null;
}

// Mission cars: one each (two at most) near the players until one is boarded.
function provideCars(d) {
  const st = d.state;
  st.cars = (st.cars || []).filter((v) => v.alive && d.vehicles.vehicles.includes(v));
  const people = d._people();
  if (people.some(inCar)) {
    st.boarded = true;
    return;
  }
  const cars = d.vehicles.cars;
  const want = Math.min(2, people.length);
  st.carT = (st.carT ?? 0) - 0.5;
  if (st.cars.length < want && st.carT <= 0 && cars) {
    st.carT = 6;
    for (const p of people) {
      if (st.cars.length >= want) break;
      if (st.cars.some((v) => v.pos.distanceTo(p.position) < 40)) continue;
      const v = cars._parkNear(p.position.x, p.position.z, 7, 18, null, null, st.color || (st.color = randomCarColor()), 24) || cars._parkNear(p.position.x, p.position.z, 18, 40, null, null, st.color, 24);
      if (!v) continue;
      v.parked = false;
      v.npc = false;
      v.missionCar = true;
      v.transient = true;
      v.keep = true;
      if (d.mission?.id === "getaway") {
        v.maxHealth = 700;
        v.health = 700;
      }
      st.cars.push(v);
    }
    if (st.cars.length && !st.toldCar) {
      st.toldCar = true;
      d.toast?.(`Your Corvette is here (marked): F to get in. ${pick(FUNNY[d.mission.id] || FUNNY.drift_king)}`, 5);
    }
  }
  const near = st.cars.slice().sort((a, b) => a.pos.distanceTo(people[0].position) - b.pos.distanceTo(people[0].position))[0];
  if (near) d._setTarget(near, "Your Corvette: F to get in");
}

export function carMission(d) {
  const m = d.mission;
  const st = d.state;
  if (!m) return;
  provideCars(d);
  const car = anyCar(d);
  if (!car) {
    if (!st.cars?.length) d.target = null;
    st.note = "Get in the Corvette.";
    return;
  }
  switch (m.id) {
    case "hold_my_drink":
      holdMyDrink(d, car);
      break;
    case "drift_king":
      driftKing(d, car);
      break;
    case "delivery_rush":
      deliveryRush(d, car);
      break;
    case "getaway":
      getaway(d, car);
      break;
  }
}

// ---------- Hold my drink: the ramp ----------

function groundAt(world, x, z) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  if (!world.getChunk(bx >> 4, bz >> 4)) return null;
  for (let y = Math.min(WORLD_HEIGHT - 1, (world.heightAt?.(bx, bz) ?? 120) + 4); y >= 1; y--) {
    const id = world.getBlock(bx, y, bz);
    if (IS_SOLID[id] && !IS_LEAVES[id]) return y + 1;
  }
  return null;
}

// A straight run along one of the four axes from near the car: 50 blocks
// of run-up, the ramp, 60 of landing, all fairly level. { x, z, dx, dz, y } or null.
function rampSite(d, car) {
  const w = d.world;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // (The way the car points first.)
  const f = car.forward(new THREE.Vector3());
  dirs.sort((a, b) => b[0] * f.x + b[1] * f.z - (a[0] * f.x + a[1] * f.z));
  for (const start of [40, 70, 25]) {
    for (const [dx, dz] of dirs) {
      const x0 = Math.floor(car.pos.x + dx * start) + 0.5;
      const z0 = Math.floor(car.pos.z + dz * start) + 0.5;
      const y0 = groundAt(w, x0, z0);
      if (y0 === null || y0 <= SEA_LEVEL) continue;
      let ok = true;
      for (let s = -45; s <= RAMP_LEN + 50 && ok; s += 3) {
        for (const side of [-2, 0, 2]) {
          const x = x0 + dx * s + dz * side;
          const z = z0 + dz * s + dx * side;
          const y = groundAt(w, x, z);
          if (y === null || Math.abs(y - y0) > (s > RAMP_LEN ? 4 : 1.5)) {
            ok = false;
            break;
          }
        }
      }
      if (ok) return { x: x0, z: z0, dx, dz, y: y0 };
    }
  }
  return null;
}

function buildRamp(d, site, big) {
  const w = d.world;
  const list = [];
  const placed = [];
  const rise = big ? 0.75 : 0.5;
  for (let i = 0; i < RAMP_LEN; i++) {
    const h = (i + 1) * rise;
    const full = Math.floor(h);
    const half = h - full >= 0.5;
    for (let s = -Math.floor(RAMP_W / 2); s <= Math.floor(RAMP_W / 2); s++) {
      const x = Math.floor(site.x + site.dx * i + site.dz * s);
      const z = Math.floor(site.z + site.dz * i + site.dx * s);
      const g = groundAt(w, x + 0.5, z + 0.5) ?? site.y;
      const top = site.y + full;
      for (let y = Math.min(g, site.y); y < top; y++) {
        if (w.getBlock(x, y, z) !== BLOCK.AIR && IS_SOLID[w.getBlock(x, y, z)]) continue;
        list.push(x, y, z, BLOCK.PLANKS);
        placed.push([x, y, z, BLOCK.PLANKS]);
      }
      if (half) {
        list.push(x, top, z, OAK_SLAB);
        placed.push([x, top, z, OAK_SLAB]);
      }
      // (Clear the air over it: no tall grass or flowers in the way.)
      for (let y = top + (half ? 1 : 0); y < top + 3; y++) {
        const id = w.getBlock(x, y, z);
        if (id !== BLOCK.AIR && !IS_SOLID[id]) list.push(x, y, z, BLOCK.AIR);
      }
    }
  }
  if (list.length) w.setBlocks(list);
  const topH = RAMP_LEN * rise;
  return { placed, lip: new THREE.Vector3(site.x + site.dx * (RAMP_LEN - 0.5), site.y + topH, site.z + site.dz * (RAMP_LEN - 0.5)), foot: new THREE.Vector3(site.x - site.dx * 2, site.y, site.z - site.dz * 2) };
}

function holdMyDrink(d, car) {
  const st = d.state;
  const v = d.mission.variant ?? 0;
  if (!st.ramp && !st.rampTried) {
    const site = rampSite(d, car);
    if (!site) {
      st.rampT = (st.rampT ?? 0) + 0.5;
      // (Nowhere level enough: any jump will do; a hill or a cliff edge.)
      if (st.rampT > 6) {
        st.rampTried = true;
        d.toast?.("No flat ground for a ramp here: find a cliff or a hill and send it (1 s in the air, 15 m)!", 5);
      }
      st.note = "Looking for somewhere flat for the ramp...";
      return;
    }
    st.ramp = buildRamp(d, site, v === 1);
    d.toast?.(`${pick(FUNNY.hold_my_drink)} The ramp (marked): floor it, Shift for nitro!`, 5);
  }
  if (st.ramp) d._setTarget(st.ramp.foot, "The ramp: floor it!");
  else d.target = null;
  st.note = `Speed ${car.kmh} km/h. Get 1 s of air and 15 m off the ramp.`;
}

// ---------- Drift King ----------

function driftKing(d, car) {
  const st = d.state;
  if (!st.told) {
    st.told = true;
    d.toast?.(`${pick(FUNNY.drift_king)} Handbrake (Space) to throw it sideways, hold the throttle and steer into the slide. Long slides multiply; walls cost the combo.`, 6);
    // (Somewhere wide and flat: the nearest airport's apron, if there is one.)
    const s = d.terrain?.sites?.nearest?.(car.pos.x, car.pos.z, 900, "airport");
    if (s) {
      const c = d.terrain.sites.settlement?.(s) || s;
      st.pad = new THREE.Vector3(c.x, c.groundY ?? s.y ?? car.pos.y, c.z);
    }
  }
  if (st.pad && car.pos.distanceTo(st.pad) > 90) d._setTarget(st.pad, "Wide open tarmac");
  else d.target = null;
  const left = d._remaining(0);
  const now = Math.round(car.drift?.pts || 0);
  st.note = `${left.toLocaleString("en-US")} drift points to go${now ? ` (this slide: ${now.toLocaleString("en-US")})` : ""}.`;
}

// ---------- Delivery Rush ----------

// Checkpoints across dry land from c: n of them, gap blocks apart.
function deliveryRoute(d, c, n, gap) {
  const T = d.terrain;
  const roads = d.world.roads;
  const dry = (x, z) => (T?.heightAt ? T.heightAt(Math.floor(x), Math.floor(z)) : d.world.heightAt(Math.floor(x), Math.floor(z))) > SEA_LEVEL + 1;
  const pts = [];
  let x = c.x;
  let z = c.z;
  let a = Math.random() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    let found = null;
    for (let k = 0; k < 16 && !found; k++) {
      const aa = a + (Math.random() - 0.5) * (k < 8 ? 1.4 : 3.5);
      const r = gap * (0.8 + Math.random() * 0.4);
      let tx = x + Math.cos(aa) * r;
      let tz = z + Math.sin(aa) * r;
      // (A road nearby, if the world has them: on it.)
      try {
        const rd = roads?.nearest?.(tx, tz);
        const rx = rd?.x ?? rd?.pos?.x;
        const rz = rd?.z ?? rd?.pos?.z;
        if (Number.isFinite(rx) && Number.isFinite(rz) && Math.hypot(rx - tx, rz - tz) < gap * 0.4) {
          tx = rx;
          tz = rz;
        }
      } catch {}
      let ok = dry(tx, tz);
      for (let s = 0.25; s < 1 && ok; s += 0.25) ok = dry(x + (tx - x) * s, z + (tz - z) * s);
      if (ok) {
        found = [tx, tz];
        a = aa;
      }
    }
    if (!found) {
      a += Math.PI * 0.7;
      found = [x + Math.cos(a) * gap * 0.6, z + Math.sin(a) * gap * 0.6];
    }
    [x, z] = found;
    const y = T?.heightAt ? T.heightAt(Math.floor(x), Math.floor(z)) + 1 : c.y;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return pts;
}

// A checkpoint's gate: a ring of light on the ground and a beam up from it.
function gateMesh(scene) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.35, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.85, depthWrite: false }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.4;
  g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  beam.position.y = 30;
  g.add(beam);
  g.name = "delivery-gate";
  scene.add(g);
  return g;
}

function deliveryRush(d, car) {
  const st = d.state;
  const v = d.mission.variant ?? 0;
  if (!st.route) {
    const n = d._remaining(0) || 6;
    const gap = v === 3 ? 240 : 180;
    st.route = deliveryRoute(d, car.pos, n, gap);
    st.cp = 0;
    st.left = 30 + gap / (v === 2 ? 26 : 20);
    st.gate = gateMesh(d.vehicles.scene);
    st.lastPos = car.pos.clone();
    d.toast?.(`${pick(FUNNY.delivery_rush)} Through the checkpoints (marked) before the clock runs out.`, 5);
  }
  const p = st.route[st.cp];
  if (!p) return;
  // (The gate's height: the ground there, once its chunk is in.)
  const gy = groundAt(d.world, p.x, p.z);
  if (gy !== null) p.y = gy;
  st.gate.position.copy(p);
  d._setTarget(p, `Checkpoint ${st.cp + 1}/${st.route.length}`);
  const sec = Math.max(0, Math.ceil(st.left));
  st.note = `Checkpoint ${st.cp + 1} of ${st.route.length} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} left · ${Math.round(Math.hypot(p.x - car.pos.x, p.z - car.pos.z))} m`;
}

// Every frame: the checkpoints (a fast car crosses one between two checks).
function deliveryFrame(d, dt) {
  const st = d.state;
  if (!st.route || st.cp >= st.route.length) return;
  st.left -= dt;
  const p = st.route[st.cp];
  for (const q of d._people()) {
    if (!inCar(q)) continue;
    const car = q.vehicle;
    const a = car === d.vehicles.active ? st.lastPos || car.pos : car.pos;
    // (Closest approach along the step this frame.)
    const bx = car.pos.x - a.x;
    const bz = car.pos.z - a.z;
    const L2 = bx * bx + bz * bz;
    const t = L2 > 1e-6 ? Math.max(0, Math.min(1, ((p.x - a.x) * bx + (p.z - a.z) * bz) / L2)) : 0;
    const dist = Math.hypot(a.x + bx * t - p.x, a.z + bz * t - p.z);
    if (dist < 10 && Math.abs(car.pos.y - p.y) < 12) {
      st.cp++;
      d.stats.add("deliveryCheckpoints");
      d.audio?.playNotice?.();
      if (st.cp < st.route.length) {
        const next = st.route[st.cp];
        const add = 8 + Math.hypot(next.x - p.x, next.z - p.z) / ((d.mission.variant ?? 0) === 2 ? 26 : 20);
        st.left += add;
        d.toast?.(`Checkpoint! +${Math.round(add)} s`, 1.6);
      } else d.toast?.("Pizza delivered. The general says it's cold. It isn't. Well done.", 4);
      break;
    }
  }
  const act = d.vehicles.active;
  if (act?.isCar) (st.lastPos ||= new THREE.Vector3()).copy(act.pos);
  if (st.left <= 0 && st.cp < st.route.length) d._fail("The pizza got cold.");
}

// ---------- Getaway ----------

function getaway(d, car) {
  const st = d.state;
  const v = d.mission.variant ?? 0;
  if (!st.dest) {
    const sites = d.terrain?.sites;
    let best = null;
    for (const s of sites?.within?.(car.pos.x, car.pos.z, 2000) || []) {
      if (s.kind !== "airport") continue;
      const dd = Math.hypot(s.x - car.pos.x, s.z - car.pos.z);
      if (dd < 650) continue;
      if (!best || dd < best.d) best = { s, d: dd };
    }
    if (best) {
      const c = sites.settlement?.(best.s) || best.s;
      st.dest = new THREE.Vector3(c.x, c.groundY ?? best.s.y ?? car.pos.y, c.z);
      st.destName = "the airport";
      st.destR = 70;
    } else {
      // (No airport far enough: a field 900 blocks off, the getaway plane waiting.)
      const a = Math.random() * Math.PI * 2;
      const x = car.pos.x + Math.cos(a) * 900;
      const z = car.pos.z + Math.sin(a) * 900;
      st.dest = new THREE.Vector3(x, (d.terrain?.heightAt?.(Math.floor(x), Math.floor(z)) ?? car.pos.y) + 1, z);
      st.destName = "the pickup field";
      st.destR = 40;
    }
    st.ships = [];
    st.shipT = v === 2 ? 0.5 : 6; // (variant 2: a head start for them)
    d.toast?.(`${pick(FUNNY.getaway)} Get to ${st.destName} (marked) before the gunship turns your Corvette into modern art.`, 6);
  }
  // The hunters.
  const hw = d.helis || d.vehicles.helis;
  st.ships = (st.ships || []).filter((u) => u.alive && d.vehicles.vehicles.includes(u));
  const want = v === 1 ? 2 : 1;
  st.shipT -= 0.5;
  if (hw && st.ships.length < want && st.shipT <= 0) {
    st.shipT = 25;
    const g = hw.spawnNear(car.pos, v === 2 && !st.ships.length ? 260 : 420, { force: true });
    if (g) {
      g.mission = true;
      g.chaseSpeed = v === 3 ? 64 : 56; // (js/helis.js: how fast it closes in on you)
      if (v === 3) {
        g.maxHealth = g.health = 330;
      }
      st.ships.push(g);
    }
  }
  d._setTarget(st.dest, st.destName === "the airport" ? "Getaway: the airport" : "Getaway: the pickup");
  const dist = Math.hypot(st.dest.x - car.pos.x, st.dest.z - car.pos.z);
  st.note = `${Math.round(dist)} m to ${st.destName}. Car ${Math.round((car.health / car.maxHealth) * 100)}%.`;
  // Made it: anybody in a car at the destination.
  for (const q of d._people()) {
    if (!inCar(q)) continue;
    if (Math.hypot(st.dest.x - q.vehicle.pos.x, st.dest.z - q.vehicle.pos.z) < st.destR && !st.escaped) {
      st.escaped = true;
      d.stats.add("getawayEscapes");
      d.toast?.("You made it! The getaway jet is fuelled. It's a crop duster. Never mind.", 5);
      break;
    }
  }
}

// Every frame (missions.js): what can't wait for the half-second check.
export function carMissionFrame(d, dt) {
  const m = d.mission;
  if (!m || m.event !== "car") return;
  if (m.id === "delivery_rush") deliveryFrame(d, dt);
  // The getaway car lost: the mission with it (once it has been driven).
  if (m.id === "getaway" && d.state.boarded && !anyCar(d)) {
    const st = d.state;
    st.cars = (st.cars || []).filter((v) => v.alive && d.vehicles.vehicles.includes(v));
    if (!st.cars.length && st.dest && !st.escaped) d._fail("Your getaway car got turned into modern art.");
  }
}

// The mission is over (any way): the ramp comes down, the gate and the
// gunships go, an empty mission car is just a parked car now.
export function carCleanup(d) {
  const st = d.state;
  if (!st) return;
  if (st.ramp?.placed?.length && d.world) {
    const list = [];
    for (const [x, y, z, id] of st.ramp.placed) if (d.world.getBlock(x, y, z) === id) list.push(x, y, z, BLOCK.AIR);
    if (list.length) d.world.setBlocks(list);
    st.ramp = null;
  }
  if (st.gate) {
    st.gate.parent?.remove(st.gate);
    st.gate.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    st.gate = null;
  }
  for (const u of st.ships || []) if (d.vehicles.vehicles.includes(u)) d.vehicles.remove(u);
  st.ships = [];
  for (const v of st.cars || []) {
    if (!v.alive) continue;
    v.missionCar = false;
    if (!v.occupied && !v.netOcc) {
      v.parked = true; // (js/cars.js takes it away once nobody is near)
      v.npc = true;
    } else v.transient = false;
  }
  st.cars = [];
}
