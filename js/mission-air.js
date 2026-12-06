// (Round 24.D) The Aces missions: aircraft missions with their own rules,
// targets and scores (the director's part; the missions are registered in
// js/mission-catalog.js, Round 24 block). missions.js calls
// airMission(director) twice a second while one runs ("air" event),
// airMissionFrame(director, dt) every frame, airCleanup(director) when it
// ends, airUfoDown(director, ufo, mine) for a UFO a player shot down, and
// airNetObjects / airDrawNet for what a guest must see online.
//
//   target_practice  "Target Practice" (P-51): a course of hoops against the
//                    clock (each one adds time), balloons to pop beside it.
//   guns_only        "Guns Only" (F-16): no missiles, a weak aim assist;
//                    the HUD's lead pip shows where to put the rounds.
//   strafing_run     "Strafing Run" (A-10): landing parties march on a
//                    village; cut them down before they get there.
//   beam_breaker     "Abduction Interrupt" (F-35B): abductor ships beam up
//                    the livestock and the villagers (jamming missile locks
//                    on the way in); down them, mid-beam if need be.
//   canyon_chase     "Canyon Chase" (Su-57): a courier ship flees down a
//                    canyon (generator 5; elsewhere the lowest valleys);
//                    stay low (flak above the rim), guns only (jammed).
//   mothership_down  "Mothership" (F-14): a shielded mothership creeps on a
//                    town; shoot out the emitters on its rim, then the hull.
//   ace_of_aces      "Ace of Aces" (F-22): waves of UFOs and hijacked
//                    fighters, an ace among them; combos, wave bonuses.
//
// Every one gives its aircraft (the board's jetType, missions.js _provide),
// waits until somebody flies, and fails when every aircraft flown is down.
// The score (airScore) counts what you did, a time bonus on a win.
//
// The balloons, the emitters and the mines are UFO-like parts the weapons
// hit (ufos.extras, as the colossi's: the cannon, missiles, lasers), lock
// targets (vehicles.extraLockables) and HUD lead-pip targets. A guest's
// bullets reach them on the host (the mirrored bolts: PROVIDER below); a
// guest's missiles don't.
import * as THREE from "three";
import { SEA_LEVEL } from "./constants.js";
import { canyonField } from "./terrain-v3.js";

export const AIR_MISSIONS = ["target_practice", "guns_only", "strafing_run", "beam_breaker", "canyon_chase", "mothership_down", "ace_of_aces"];

const FUNNY = {
  target_practice: ["Mind the balloons. They're rented.", "Through the hoops, not into them.", "The instructor is watching. He's eating popcorn."],
  guns_only: ["Missiles are for people who can't shoot.", "Guns only. Like the old days. The old days were scary.", "Lead the target. No, more than that."],
  strafing_run: ["BRRRRRT.", "The A-10 has an opinion about landing parties.", "Low and slow. Well, low."],
  beam_breaker: ["Hands off the cows.", "Nobody beams up a cow on our watch.", "The farmers have filed a complaint. With you."],
  canyon_chase: ["Stay low. The rim has flak.", "The courier has the plans. You have a cannon.", "Walls are not your friends."],
  mothership_down: ["It's big. It's slow. It's shielded. Rude.", "Pop the emitters, pop the ship.", "It's heading for the town. The town would rather it didn't."],
  ace_of_aces: ["Everyone wants to be an ace. Today you find out.", "Waves of them. Bring friends.", "Their best pilot wants a word. With a laser."],
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const fmt = (n) => Math.round(n).toLocaleString("en-US");
function clock(s) {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const PLAYER_OWNERS = new Set(["jet", "player", "playerufo"]);
const GUN_SPEED = { gau8: 760, m2: 700, side25: 820 };
const BALLOON_COLORS = [0xff3b3b, 0xffd23a, 0x3b8bff, 0x45d65a, 0xff6ad5, 0xff9a2a];
const HOVER = 20; // an abductor's height over its prey's ground
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1);

// The director running an Aces mission now (the host's, or offline); null otherwise.
let ACTIVE = null;
// A guest's copy of the host's parts (for the lead pip and the lock): from airDrawNet.
const NET = { src: null, t: 0, seen: 0, parts: [], hoops: [] };
const hooked = new WeakSet();

function variant(d) {
  return d.mission?.variant ?? 0;
}

function ground(d, x, z) {
  return Math.max(d.terrain.heightAt(Math.floor(x), Math.floor(z)), SEA_LEVEL);
}

// The aircraft flown now (online, the host's: every player's).
function jetsOf(d) {
  const out = [];
  if (d.pilotJets) {
    for (const j of d.pilotJets()) if (j?.alive) out.push(j);
  } else {
    const a = d.vehicles.active;
    if (a?.type === "jet" && a.alive && !a.isEnemyJet) out.push(a);
  }
  return out;
}

function nearestJet(jets, p) {
  let best = null;
  let bd = Infinity;
  for (const j of jets) {
    const dd = j.pos.distanceTo(p);
    if (dd < bd) {
      bd = dd;
      best = j;
    }
  }
  return [best, bd];
}

function raySphere(o, dir, c, r, maxD) {
  const ox = o.x - c.x;
  const oy = o.y - c.y;
  const oz = o.z - c.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  let t = -b - Math.sqrt(disc);
  if (t < 0) t = cc < 0 ? 0 : -1;
  return t >= 0 && t <= maxD ? t : -1;
}

// A blast to look at (no damage: an emitter, a mine, a balloon).
function boom(d, pos, size = 1, color = null) {
  const fx = d.effects;
  if (!fx) return;
  const c = color || (boom._c ||= new THREE.Color(5, 2.2, 0.6));
  const n = Math.round(14 * size);
  for (let i = 0; i < n; i++) {
    fx.glow.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-1, 1) * 9 * size, vy: rand(-1, 1) * 9 * size, vz: rand(-1, 1) * 9 * size, life: rand(0.25, 0.6), size0: 0.9 * size, size1: 0.15, color0: c, drag: 2.5 });
  }
  const s0 = (boom._s0 ||= new THREE.Color(0.25, 0.24, 0.23));
  const s1 = (boom._s1 ||= new THREE.Color(0.5, 0.5, 0.5));
  if (size >= 1) fx.smoke?.spawn?.({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 1, vz: 0, life: 1.6, size0: 1.5 * size, size1: 4 * size, color0: s0, color1: s1, alpha: 0.5, drag: 1 });
  const ears = fx.listener;
  if (size >= 1) d.audio?.playExplosion?.(ears ? pos.distanceTo(ears) : 0, Math.min(2, size * 0.6));
  else d.audio?.playFlarePop?.();
}

// ---------- Score ----------

function award(d, stat, n, pts, mine = true, label = "") {
  const st = d.state;
  if (stat && n) (mine ? d.stats.add(stat, n) : d.stats.addWorld(stat, n));
  if (pts > 0) {
    st.score = (st.score || 0) + pts;
    (mine ? d.stats.add("airScore", pts) : d.stats.addWorld("airScore", pts));
    st.flash = { text: `+${fmt(pts)}${label ? ` ${label}` : ""}`, t: 2.2 };
  }
  finishCheck(d);
}

// Every objective met: the time bonus and the final score (once).
function finishCheck(d) {
  const st = d.state;
  if (st.finished || !d.mission) return;
  const objs = d.progress.objectives(d.stats.world);
  if (!objs.length || !objs.every((o) => o.value >= o.goal)) return;
  st.finished = true;
  const left = Math.max(0, d.progress.active?.left ?? 0);
  const bonus = Math.round(left) * 10;
  st.score = (st.score || 0) + bonus;
  if (bonus) d.stats.add("airScore", bonus);
  d.toast?.(`${d.mission.title}: done! Score ${fmt(st.score)} (time bonus +${fmt(bonus)}).`, 6);
}

function setNote(d, text) {
  const st = d.state;
  const f = st.flash ? ` · ${st.flash.text}` : "";
  st.note = `${text} · Score ${fmt(st.score || 0)}${f}`;
}

// ---------- The parts the weapons hit (ufos.extras) ----------

function makePart(kind, pos, radius, hp, name, onKill) {
  const p = { kind, airPart: true, pos, vel: new THREE.Vector3(), radius, hitHalfHeight: radius, hitRadius: radius, state: "alive", falling: false, hp, maxHp: hp, boss: true, bossName: name, hostile: true, size: "small", flash: 0 };
  p.hit = (amount, mine) => {
    if (p.state === "gone" || !(amount > 0)) return false;
    p.hp -= amount;
    p.flash = 0.15;
    if (p.hp <= 0) {
      p.state = "gone";
      if (ACTIVE) onKill(ACTIVE, p, mine);
    }
    return true;
  };
  // (Only the players' weapons: an alien's stray bolt doesn't pop a balloon.)
  p.extDamage = (amount, byPlayer) => (byPlayer ? p.hit(amount, true) : false);
  return p;
}

function liveParts(st) {
  const out = st._parts || (st._parts = []);
  out.length = 0;
  for (const list of [st.balloons, st.emitters, st.mines]) if (list) for (const p of list) if (p.state !== "gone") out.push(p);
  return out;
}

const EXTRAS = {
  raycast(origin, dir, maxDist, filter = null) {
    const d = ACTIVE;
    if (!d || d.mission?.event !== "air") return null;
    let best = null;
    let bd = maxDist;
    for (const p of d.state._parts || []) {
      if (p.state === "gone" || (filter && !filter(p))) continue;
      const t = raySphere(origin, dir, p.pos, p.radius, bd);
      if (t >= 0) {
        bd = t;
        best = p;
      }
    }
    return best ? { ufo: best, distance: bd } : null;
  },
  sphereHit(pos, r) {
    const d = ACTIVE;
    if (!d || d.mission?.event !== "air") return null;
    for (const p of d.state._parts || []) if (p.state !== "gone" && p.pos.distanceTo(pos) < p.radius + r) return p;
    return null;
  },
  explosion(center, radius, byPlayer = true) {
    const d = ACTIVE;
    if (!d || !byPlayer || d.mission?.event !== "air") return;
    for (const p of [...(d.state._parts || [])]) {
      const dd = Math.max(0, p.pos.distanceTo(center) - p.radius);
      const reach = radius * 1.8;
      if (dd < reach) p.hit(Math.floor(40 * Math.sqrt(radius / 7) * (1 - dd / reach) + 4), true);
    }
  },
};

// The bolts the UFOs' provider leaves out: a guest's bullets (mirrored on
// the host) on the parts; and on the host's own, Strafing Run's troops get
// a bigger target (a jet's rounds pass a running alien by easily).
const PROVIDER = {
  ignores: (b) => !ACTIVE || !PLAYER_OWNERS.has(b.owner),
  raycast(origin, dir, maxDist, bolt) {
    const d = ACTIVE;
    if (!d || d.mission?.event !== "air") return null;
    let best = null;
    let bd = maxDist;
    if (bolt.mirror) {
      for (const p of d.state._parts || []) {
        if (p.state === "gone") continue;
        const t = raySphere(origin, dir, p.pos, p.radius, bd);
        if (t >= 0) {
          bd = t;
          best = { part: p };
        }
      }
    }
    if (!bolt.mirror && bolt.owner === "jet" && d.state.troops?.length) {
      const R = 2 + (bolt.source?.spec?.gun === "gau8" ? 1 : 0);
      for (const m of d.state.troops) {
        if (m.dead) continue;
        const t = raySphere(origin, dir, _w.set(m.pos.x, m.pos.y + m.spec.h * 0.5, m.pos.z), R + m.spec.r, bd);
        if (t >= 0) {
          bd = t;
          best = { mob: m };
        }
      }
    }
    if (!best) return null;
    const h = best;
    return {
      distance: bd,
      hit(b, point, dd) {
        if (h.part) h.part.hit(b.damage, false);
        else if (h.mob && !h.mob.dead) d.mobs.shoot(h.mob, b.damage, dd, 1.5, true);
      },
    };
  },
};

// The parts as lock and lead-pip targets (the host's; a guest's from the net).
function aimTargets() {
  const d = ACTIVE;
  let list = null;
  if (d && d.mission?.event === "air") list = d.state._parts;
  else if (performance.now() - NET.seen < 1200) list = NET.parts;
  if (!list?.length) return [];
  const out = [];
  for (const p of list) if (p.state !== "gone") out.push({ kind: "ufo", ref: p, weight: 1.15, attacking: false });
  return out;
}

function hook(d) {
  const ufos = d.ufos;
  if (ufos && !hooked.has(ufos)) {
    hooked.add(ufos);
    (ufos.extras ||= []).push(EXTRAS);
    ufos.lasers?.addProvider?.(PROVIDER);
  }
  const veh = d.vehicles;
  if (veh && !hooked.has(veh)) {
    hooked.add(veh);
    const prev = veh.extraLockables;
    veh.extraLockables = () => {
      const base = prev ? prev() : [];
      const mine = aimTargets();
      return mine.length ? base.concat(mine) : base;
    };
  }
}

// ---------- The rules (the jets read them: vehicles.airRules, main.js) ----------

// The gun's lead pip: where to aim so the rounds meet the target nearest
// the nose (within about 26 degrees and 1,300 blocks). { pos, lead, dist,
// radius, name, inRange } or null.
const _pf = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _pd = new THREE.Vector3();
export function leadPip(jet) {
  if (!jet || jet.isEnemyJet || jet.freeLook || !jet._lockables) return null;
  const fwd = jet.forward(_pf);
  let best = null;
  let bestAng = 0.45;
  let bestDist = 0;
  for (const t of jet._lockables()) {
    const r = t.ref;
    if (!r) continue;
    if (t.kind === "ufo" && (r.falling || r.state === "gone")) continue;
    if ((t.kind === "jet" || t.kind === "vehicle") && !r.alive) continue;
    jet._targetPos(t, _pt);
    _pd.copy(_pt).sub(jet.pos);
    const dist = _pd.length();
    if (dist < 25 || dist > 1300) continue;
    const ang = _pd.divideScalar(dist).angleTo(fwd);
    if (ang < bestAng) {
      bestAng = ang;
      best = t;
      bestDist = dist;
    }
  }
  if (!best) return null;
  const sp = (GUN_SPEED[jet.spec?.gun] || 700) + Math.max(0, jet.vel.dot(fwd));
  const tv = jet._targetVel ? jet._targetVel(best) : best.ref.vel;
  const pos = jet._targetPos(best, new THREE.Vector3());
  const lead = pos.clone();
  let dist = bestDist;
  for (let k = 0; k < 3; k++) {
    lead.copy(pos);
    if (tv) lead.addScaledVector(tv, dist / sp);
    dist = lead.distanceTo(jet.pos);
  }
  const r = best.ref;
  const name = best.kind === "ufo" ? (r.airPart ? r.bossName : "UFO") : best.kind === "jet" ? "BANDIT" : "TARGET";
  return { pos, lead, dist: bestDist, radius: (best.kind === "ufo" ? r.radius : r.hitRadius ?? r.radius) || 3, name, inRange: bestDist < 900 };
}

const RULES = {
  target_practice: { pip: leadPip },
  guns_only: { gunsOnly: true, pip: leadPip, assistCone: 0.04, gunsMsg: "GUNS ONLY: no missiles on this one. Lead the target (the pip)." },
  strafing_run: null,
  beam_breaker: { pip: leadPip },
  canyon_chase: { gunsOnly: true, pip: leadPip, assistCone: 0.06, gunsMsg: "MISSILES JAMMED by the courier: guns only." },
  mothership_down: { pip: leadPip },
  ace_of_aces: { pip: leadPip },
};

// The current mission's rules for the jets ({ gunsOnly, pip, assistCone,
// gunsMsg }) or null. on: the chain runs here (the director, or a guest's mirror).
export function airRules(m, on) {
  if (!on || !m || m.event !== "air") return null;
  return RULES[m.id] || null;
}

// ---------- The view: hoops, balloons, emitters, mines ----------

class AirView {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = "air-mission";
    scene.add(this.group);
    this.seen = 0;
    const mk = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      m.count = 0;
      for (let i = 0; i < n; i++) m.setColorAt(i, _c.set(0xffffff));
      m.onBeforeRender = () => {
        if (performance.now() - this.seen > 700) this.group.visible = false;
      };
      this.group.add(m);
      return m;
    };
    this.hoops = mk(new THREE.TorusGeometry(1, 0.075, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), 16);
    this.balloons = mk(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), 40);
    this.emitters = mk(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 12);
    this.mines = mk(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x551100 }), 24);
    this.n = { hoops: 0, balloons: 0, emitters: 0, mines: 0 };
    this.t = 0;
  }

  begin(dt = 0) {
    this.t += dt;
    for (const k in this.n) this.n[k] = 0;
  }

  _put(key, pos, q, sx, sy, sz, color) {
    const m = this[key];
    const i = this.n[key];
    if (i >= m.instanceMatrix.count) return;
    _s.set(sx, sy, sz);
    m.setMatrixAt(i, _m.compose(pos, q, _s));
    m.setColorAt(i, color);
    this.n[key] = i + 1;
  }

  hoop(pos, normal, r, next) {
    _q.setFromUnitVectors(Z, normal);
    const pulse = next ? 1 + 0.06 * Math.sin(this.t * 6) : 1;
    this._put("hoops", pos, _q, r * pulse, r * pulse, r, _c.setRGB(next ? 1.6 : 0.35, next ? 1.15 : 0.85, next ? 0.25 : 1.2));
  }

  balloon(pos, r, color, flash = 0) {
    _q.identity();
    _c.set(color);
    if (flash > 0) _c.setRGB(1.5, 1.5, 1.5);
    this._put("balloons", pos, _q, r, r * 1.18, r, _c);
  }

  emitter(pos, r, flash = 0) {
    _q.setFromAxisAngle(_v.set(0, 1, 0), this.t * 2.5);
    const k = 0.75 + 0.25 * Math.sin(this.t * 8);
    this._put("emitters", pos, _q, r, r * 1.4, r, flash > 0 ? _c.setRGB(2, 2, 2) : _c.setRGB(0.3 * k, 1.6 * k, 0.6 * k));
  }

  mine(pos, r) {
    _q.setFromAxisAngle(_v.set(0.3, 1, 0.2).normalize(), this.t * 1.7);
    const blink = Math.sin(this.t * 10) > 0.3;
    this._put("mines", pos, _q, r, r, r, blink ? _c.setRGB(1.6, 0.15, 0.1) : _c.setRGB(0.35, 0.32, 0.3));
  }

  end() {
    let any = false;
    for (const k in this.n) {
      const m = this[k];
      m.count = this.n[k];
      if (m.count) {
        any = true;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    if (any) {
      this.seen = performance.now();
      this.group.visible = true;
    } else this.group.visible = false;
  }

  clear() {
    for (const k in this.n) this[k].count = 0;
    this.group.visible = false;
  }
}

function viewOf(d) {
  if (!d._airView && d.vehicles?.scene) d._airView = new AirView(d.vehicles.scene);
  return d._airView;
}

// ---------- The director's half-second check ----------

export function airMission(d) {
  const m = d.mission;
  if (!m) return;
  hook(d);
  ACTIVE = d;
  const st = d.state;
  st.score ??= 0;
  const jets = jetsOf(d);
  st.flownJets ||= [];
  for (const j of jets) if (!st.flownJets.includes(j)) st.flownJets.push(j);
  if (!st.told && jets.length) {
    st.told = true;
    d.toast?.(`${pick(FUNNY[m.id] || FUNNY.ace_of_aces)} ${m.brief || ""}`.trim(), 5);
  }
  if (jets.length) {
    st.flown = true;
    st.lostT = 0;
  } else {
    // (Nobody in an aircraft: the mission waits; one flown and lost: it fails.)
    // (Or the one called in, waiting on a runway close by.)
    const parked = st.flownJets.find((j) => j.alive && d.vehicles.vehicles.includes(j)) || d.vehicles.vehicles.find((j) => j.type === "jet" && j.isPlayerJet && j.alive && !j.occupied);
    if (parked) {
      d._setTarget(parked, "Your aircraft: F to get in");
      setNote(d, st.flown ? "Get back in your aircraft!" : "Get in your aircraft.");
      st.lostT = 0;
      return;
    }
    if (!st.flown) {
      d.target = null;
      setNote(d, "Your aircraft is on its way...");
      return;
    }
    st.lostT = (st.lostT || 0) + 0.5;
    setNote(d, "Your aircraft is down...");
    if (st.lostT >= 1.5) d._fail("Your aircraft went down.");
    return;
  }
  switch (m.id) {
    case "target_practice":
      targetPractice(d, jets);
      break;
    case "guns_only":
      gunsOnly(d, jets);
      break;
    case "strafing_run":
      strafingRun(d, jets);
      break;
    case "beam_breaker":
      beamBreaker(d, jets);
      break;
    case "canyon_chase":
      canyonChase(d, jets);
      break;
    case "mothership_down":
      mothership(d, jets);
      break;
    case "ace_of_aces":
      aceOfAces(d, jets);
      break;
    default:
      d.target = null;
  }
}

// Every frame (missions.js): what can't wait for the half-second check.
export function airMissionFrame(d, dt) {
  const m = d.mission;
  if (!m || m.event !== "air") return;
  hook(d);
  ACTIVE = d;
  const st = d.state;
  if (st.flash && (st.flash.t -= dt) <= 0) st.flash = null;
  const view = viewOf(d);
  view?.begin(dt);
  const jets = jetsOf(d);
  switch (m.id) {
    case "target_practice":
      practiceFrame(d, dt, jets, view);
      break;
    case "guns_only":
      gunsFrame(d, dt);
      break;
    case "strafing_run":
      strafeFrame(d, dt);
      break;
    case "beam_breaker":
      beamFrame(d, dt);
      break;
    case "canyon_chase":
      chaseFrame(d, dt, jets, view);
      break;
    case "mothership_down":
      motherFrame(d, dt, jets, view);
      break;
  }
  view?.end();
  liveParts(st);
}

// ---------- Target Practice ----------

function setupCourse(d, jet) {
  const st = d.state;
  const v = variant(d);
  const n = Math.max(1, d._remaining(0));
  const nb = Math.max(0, d._remaining(1));
  const f = jet.forward(_v);
  let a = Math.atan2(f.z, f.x);
  let prev = jet.pos.clone();
  const course = [];
  let turn = Math.random() < 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const dist = i === 0 ? 340 : rand(260, 330);
    if (i > 0) {
      a += turn * rand(0.35, 0.75);
      if (Math.random() < 0.6) turn = -turn;
    }
    const x = prev.x + Math.cos(a) * dist;
    const z = prev.z + Math.sin(a) * dist;
    let gmax = 0;
    for (let k = 1; k <= 6; k++) gmax = Math.max(gmax, ground(d, prev.x + ((x - prev.x) * k) / 6, prev.z + ((z - prev.z) * k) / 6));
    // (And clear of the ground round it: no hill right behind a hoop.)
    let near = 0;
    for (let k = 0; k < 8; k++) near = Math.max(near, ground(d, x + Math.cos((k * Math.PI) / 4) * 70, z + Math.sin((k * Math.PI) / 4) * 70));
    const y = Math.max(ground(d, x, z) + rand(45, 80), gmax + 35, near + 30);
    const pos = new THREE.Vector3(x, y, z);
    course.push({ pos, normal: pos.clone().sub(prev).normalize(), r: v === 2 ? 11 : 16 });
    prev = pos;
  }
  st.course = course;
  st.hoop = 0;
  // The balloons, along the legs (beside them, above or below).
  st.balloons = [];
  const wind = Math.random() * Math.PI * 2;
  for (let k = 0; k < nb; k++) {
    const i = k % n;
    const A = i === 0 ? jet.pos : course[i - 1].pos;
    const B = course[i].pos;
    const t = rand(0.3, 0.8);
    const side = (Math.random() < 0.5 ? -1 : 1) * rand(25, 55);
    const hx = B.x - A.x;
    const hz = B.z - A.z;
    const L = Math.hypot(hx, hz) || 1;
    const base = new THREE.Vector3(A.x + hx * t - (hz / L) * side, A.y + (B.y - A.y) * t + rand(-12, 15), A.z + hz * t + (hx / L) * side);
    base.y = Math.max(base.y, ground(d, base.x, base.z) + 18);
    const p = makePart("balloon", base.clone(), 2.6, 5, "BALLOON", popBalloon);
    p.base = base;
    p.color = BALLOON_COLORS[k % BALLOON_COLORS.length];
    p.colorIdx = k % BALLOON_COLORS.length;
    p.phase = Math.random() * Math.PI * 2;
    p.move = v === 1 ? "drift" : v === 3 && k % 2 === 1 ? "circle" : null;
    p.wind = wind;
    st.balloons.push(p);
  }
  st.clock = v === 2 ? 30 : 35;
  st.prevPos = new Map();
  d.toast?.(`Through the hoops in order (the gold one, marked): each adds time to the course clock. Pop the balloons beside the course too: the pip shows where to shoot.`, 6);
}

function popBalloon(d, p, mine) {
  const st = d.state;
  st.clock = (st.clock ?? 0) + 3;
  boom(d, p.pos, 0.6, new THREE.Color(p.color).multiplyScalar(3));
  award(d, "balloonsPopped", 1, 50, mine, "pop! +3 s");
}

function targetPractice(d, jets) {
  const st = d.state;
  if (!st.course) setupCourse(d, jets[0]);
  const n = st.course.length;
  const left = st.balloons.filter((b) => b.state !== "gone");
  if (st.hoop < n) d._setTarget(st.course[st.hoop].pos, `Hoop ${st.hoop + 1}/${n}`);
  else if (left.length) {
    const [j] = nearestJet(jets, left[0].pos);
    left.sort((a, b) => a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos));
    d._setTarget(left[0], `Balloon (${left.length} left)`);
  } else d.target = null;
  const nb = d._remaining(1);
  setNote(d, `Course clock ${clock(st.clock)} · hoop ${Math.min(st.hoop + 1, n)}/${n}${nb ? ` · ${nb} balloon${nb === 1 ? "" : "s"} to pop` : ""}`);
}

function practiceFrame(d, dt, jets, view) {
  const st = d.state;
  if (!st.course) return;
  const v = variant(d);
  const n = st.course.length;
  // The hoops: crossing the next one's plane inside the ring (any aircraft).
  if (st.hoop < n) {
    const h = st.course[st.hoop];
    for (const j of jets) {
      const prev = st.prevPos.get(j);
      if (prev) {
        const s0 = _v.copy(prev).sub(h.pos).dot(h.normal);
        const s1 = _w.copy(j.pos).sub(h.pos).dot(h.normal);
        if (s0 < 0 && s1 >= 0) {
          const k = s0 / (s0 - s1);
          const px = prev.x + (j.pos.x - prev.x) * k - h.pos.x;
          const py = prev.y + (j.pos.y - prev.y) * k - h.pos.y;
          const pz = prev.z + (j.pos.z - prev.z) * k - h.pos.z;
          const off = Math.hypot(px, py, pz);
          if (off < h.r) {
            st.hoop++;
            const add = v === 2 ? 9 : 12; // (a miss and a go-round costs about one hoop's time)
            st.clock += add;
            const bull = off < h.r * 0.33;
            d.audio?.playSalvoPip?.(Math.min(3, st.hoop % 4), 4);
            award(d, "hoopsFlown", 1, bull ? 150 : 100, j === d.vehicles.active || !j.puppet, `${bull ? "BULLSEYE" : "hoop"} +${add} s`);
            break;
          } else if (off < h.r * 4 && st.t - (st.missT ?? -99) > 2) {
            st.missT = st.t;
            d.toast?.("Missed the hoop! Come around and fly through it.", 2.5);
          }
        }
      }
      st.prevPos.set(j, (prev || new THREE.Vector3()).copy(j.pos));
    }
  }
  // The clock (it stops once the course and the balloons are done).
  if (!st.finished && jets.length) {
    st.clock -= dt;
    if (st.clock <= 0) {
      d._fail("The course clock ran out.");
      return;
    }
  }
  // The balloons: bobbing, drifting (variant 1), circling (variant 3).
  for (const b of st.balloons) {
    if (b.state === "gone") continue;
    const t = st.t + b.phase;
    const ox = b.move === "drift" ? Math.cos(b.wind) * Math.sin(t * 0.16) * 35 : b.move === "circle" ? Math.cos(t * 0.55) * 16 : 0;
    const oz = b.move === "drift" ? Math.sin(b.wind) * Math.sin(t * 0.16) * 35 : b.move === "circle" ? Math.sin(t * 0.55) * 16 : 0;
    const was = _v.copy(b.pos);
    b.pos.set(b.base.x + ox, b.base.y + Math.sin(t * 0.9) * 1.2, b.base.z + oz);
    if (dt > 0) b.vel.copy(b.pos).sub(was).divideScalar(dt);
    b.flash = Math.max(0, b.flash - dt);
    view?.balloon(b.pos, b.radius, b.color, b.flash);
  }
  for (let i = st.hoop; i < Math.min(n, st.hoop + 4); i++) view?.hoop(st.course[i].pos, st.course[i].normal, st.course[i].r, i === st.hoop);
}

// ---------- Guns Only ----------

// Jousting passes for a mission's fighter (each 0.5 s tick): a fighter's
// usual pass (it sits 40-90 off the jet) is a knife fight a gun can't win;
// here each pass runs out wide (lo-hi off, mostly ahead or abeam of the
// nearest aircraft) and turns back in, so the pilot gets a head-on or
// crossing shot every few seconds, and a breather between.
function joust(u, jets, now, lo = 160, hi = 300) {
  if (u.falling || u.state !== "attack" || !jets.length) return;
  u.passT = 99;
  if (!u.pass || (u._airPassT ?? 0) <= now) {
    const [j] = nearestJet(jets, u.pos);
    const f = j.forward(_v);
    const a = Math.atan2(f.z, f.x) + rand(-1.6, 1.6);
    u.pass = new THREE.Vector3(Math.cos(a), rand(-0.15, 0.3), Math.sin(a)).normalize().multiplyScalar(rand(lo, hi));
    u._airPassT = now + rand(3.5, 6);
  }
}

function gunsOnly(d, jets) {
  const st = d.state;
  const v = variant(d);
  st.ufos = (st.ufos || []).filter((u) => d._alive(u));
  const left = d._remaining(0);
  const want = Math.min(left, (v === 2 ? 3 : 2) + d.groupN - 1);
  st.spawnT = (st.spawnT ?? 0) - 0.5;
  if (st.ufos.length < want && st.spawnT <= 0) {
    st.spawnT = st.ufos.length ? 3 : 0.5;
    const j = pick(jets);
    const u = d._spawnUfo({ size: Math.random() < 0.65 ? "small" : "medium", personality: "fighter" }, rand(650, 850), false, j.pos);
    if (u) {
      u.airRole = "guns";
      d._keepTarget(u);
      d._leash(u, 500, 420);
      d.ufos.anger(u, 999);
      u.hostile = true;
      if (v === 1) {
        u.dodgeSkill = rand(0.65, 0.85);
        u.dodgeReact = rand(0.06, 0.12);
        u.airAce = true;
      } else u.dodgeSkill = rand(0.35, 0.6);
      if (v === 3) u.airRegen = true;
      st.ufos.push(u);
    }
  }
  for (const u of st.ufos) {
    d._leash(u, 500, 420);
    if (u.state === "leave") d._keepTarget(u);
    joust(u, jets, st.t);
  }
  const p = jets[0].pos;
  const near = st.ufos.slice().sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
  if (near) d._setTarget(near, `UFO (guns only)${st.ufos.length > 1 ? ` · ${st.ufos.length}` : ""}`);
  else d.target = null;
  setNote(d, `${left} to shoot down with the guns${v === 3 ? " · their hulls mend: keep the pressure on" : ""}`);
}

function gunsFrame(d, dt) {
  const st = d.state;
  for (const u of st.ufos || []) {
    if (!u.airRegen || u.falling) continue;
    if (u._airH === undefined || u.health < u._airH - 0.01) u._airHitT = st.t;
    if (st.t - (u._airHitT ?? 0) > 3 && u.health < u.maxHealth) {
      u.health = Math.min(u.maxHealth, u.health + u.maxHealth * 0.1 * dt);
      if (Math.random() < dt * 6) d.effects?.glow.spawn({ x: u.pos.x + rand(-1, 1) * u.radius, y: u.pos.y, z: u.pos.z + rand(-1, 1) * u.radius, vy: 2, life: 0.5, size0: 0.8, size1: 0.1, color0: (gunsFrame._c ||= new THREE.Color(0.4, 2.5, 1)), alpha: 0.8 });
    }
    u._airH = u.health;
  }
}

// ---------- Strafing Run ----------

function strafingRun(d, jets) {
  const st = d.state;
  const v = variant(d);
  if (!st.village) {
    const place = d._raidPlace(jets[0].pos);
    st.village = new THREE.Vector3(place.x, place.y ?? ground(d, place.x, place.z), place.z);
    st.placeName = place.name === "Village" ? "the village" : place.name === "Airport" ? "the airport" : "the outpost";
    const a = Math.random() * Math.PI * 2;
    const zone = (aa) => {
      const r = rand(120, 150);
      const x = st.village.x + Math.cos(aa) * r;
      const z = st.village.z + Math.sin(aa) * r;
      return new THREE.Vector3(x, ground(d, x, z), z);
    };
    st.zones = [zone(a)];
    if (v === 3) st.zones.push(zone(a + Math.PI));
    st.troops = [];
    st.drops = [];
    st.leaks = 0;
    st.maxLeaks = v === 3 ? 5 : 4;
    st.waveT = 30;
    st.wave = 0;
    st.kills = 0;
    d.toast?.(`Landing parties are coming down near ${st.placeName} (marked) and marching on it. Strafe them before they get there: ${st.maxLeaks} through and it's lost.`, 6);
  }
  // The dead (counted) and the gone.
  st.troops = st.troops.filter((m) => {
    if (m.dead) {
      const tough = (m.maxHealth ?? 0) >= 60;
      award(d, "strafeKills", 1, tough ? 150 : 75, true, tough ? "brute" : "");
      return false;
    }
    return d.mobs.mobs.includes(m);
  });
  // The dropships go once they've landed their party.
  st.drops = st.drops.filter((s) => {
    if (!d._alive(s.u)) return false;
    if (st.t - s.t > 10) {
      d.ufos._leave(s.u);
      return false;
    }
    return true;
  });
  // The next wave: when this one is thinned out, or after a while.
  const left = d._remaining(0);
  st.waveT += 0.5;
  const alive = st.troops.length;
  if (left > alive && (alive <= 2 || st.waveT >= 35) && st.waveT >= 5) {
    const zone = st.zones[st.wave % st.zones.length];
    const n = Math.min(left - alive + 2, (v === 1 ? 8 : 6) + d.groupN - 1);
    let kinds = d._waveKinds();
    if (v === 2) kinds = ["alien_red", ...kinds.slice(1), "alien_red"];
    let made = 0;
    for (let i = 0; i < n; i++) {
      const m = d._spawnAlien(kinds[i % kinds.length], 6 + (i % 3) * 3, zone);
      if (!m) continue;
      m.marchTo = st.village;
      m.airTroop = true;
      m.persist = true;
      m.missionTarget = true;
      st.troops.push(m);
      made++;
    }
    if (made) {
      st.waveT = 0;
      st.wave++;
      const s = d._dropship(zone, kinds[0]);
      if (s) st.drops.push({ u: s, t: st.t });
      d.toast?.(`Landing party ${st.wave}: ${made} aliens on the ground, marching on ${st.placeName}!`, 3.5);
    } else st.waveT = 30; // (its ground isn't loaded yet: again in a few seconds)
  }
  // The marker: the party closest to the village.
  let near = null;
  let nd = Infinity;
  for (const m of st.troops) {
    const dd = Math.hypot(m.pos.x - st.village.x, m.pos.z - st.village.z);
    if (dd < nd) {
      nd = dd;
      near = m;
    }
  }
  if (near) d._setTarget(near, `Landing party (${st.troops.length}) · ${Math.round(nd)} m from ${st.placeName}`);
  else d._setTarget(st.village, `${st.placeName[0].toUpperCase()}${st.placeName.slice(1)}`);
  setNote(d, `${left} to cut down · ${st.leaks}/${st.maxLeaks} through to ${st.placeName}`);
}

function strafeFrame(d) {
  const st = d.state;
  if (!st.troops?.length) return;
  for (const m of st.troops) {
    if (m.dead) continue;
    if (Math.hypot(m.pos.x - st.village.x, m.pos.z - st.village.z) < 18) {
      const i = d.mobs.mobs.indexOf(m);
      d.mobs._abductFx?.(m);
      if (i >= 0) d.mobs._remove(i);
      m.leaked = true;
      st.leaks++;
      d.audio?.playNotice?.();
      if (st.leaks >= st.maxLeaks) {
        d._fail("The landing parties overran the village.");
        return;
      }
      d.toast?.(`A landing party reached ${st.placeName}! (${st.leaks}/${st.maxLeaks})`, 3);
    }
  }
  st.troops = st.troops.filter((m) => !m.leaked);
}

// ---------- Abduction Interrupt (beam_breaker) ----------

function findPrey(d, c, r) {
  let best = null;
  let bd = r;
  for (const m of d.mobs.mobs) {
    if (m.dead || m.net || m.isRemotePlayer || m.spec.hostile || m.spec.flies || m.abductedBy || (m.airPrey && d._alive(m.airPrey)) || !(m.spec.village || m.spec.breed)) continue;
    const dd = Math.hypot(m.pos.x - c.x, m.pos.z - c.z);
    if (dd < bd) {
      bd = dd;
      best = m;
    }
  }
  if (best) return best;
  // (None about: livestock is set out, where the ground is loaded.)
  const w = d.mobs.world;
  for (let k = 0; k < 12; k++) {
    const a = Math.random() * Math.PI * 2;
    const rr = rand(10, 70);
    const x = Math.floor(c.x + Math.cos(a) * rr);
    const z = Math.floor(c.z + Math.sin(a) * rr);
    if (!w?.getChunk(x >> 4, z >> 4)) continue;
    const top = w.surfaceY(x, z);
    if (top < 2) continue;
    const m = d.mobs.spawn(pick(["cow", "cow", "sheep", "pig"]), x + 0.5, top + 1, z + 0.5);
    if (m) {
      m.persist = true;
      return m;
    }
  }
  return null;
}

function beamBreaker(d, jets) {
  const st = d.state;
  const v = variant(d);
  if (!st.place) {
    const place = d._raidPlace(jets[0].pos);
    st.place = new THREE.Vector3(place.x, place.y ?? ground(d, place.x, place.z), place.z);
    st.placeName = place.name === "Village" ? "the village" : place.name === "Airport" ? "the airport" : "the farm";
    st.ships = [];
    st.lowering = [];
    st.escorts = [];
    st.taken = 0;
    st.maxTaken = v === 3 ? 2 : 3;
    st.shipT = 0;
    d.toast?.(`Abductor ships are coming for the livestock and the people at ${st.placeName} (marked). They jam your missiles on the way in (guns!); beaming, the jammer's off. ${st.maxTaken} taken and the mission fails.`, 6);
  }
  st.ships = st.ships.filter((s) => {
    if (d._alive(s.u)) return true;
    if (s.prey?.airPrey === s.u) s.prey.airPrey = null; // (free for the next one)
    return false;
  });
  const left = d._remaining(0);
  const want = Math.min(left, (v === 2 ? 3 : 2) + d.groupN - 1);
  st.shipT -= 0.5;
  if (st.ships.length < want && st.shipT <= 0) {
    st.shipT = st.ships.length ? 6 : 1;
    const a = Math.random() * Math.PI * 2;
    const r = rand(650, 850);
    const x = st.place.x + Math.cos(a) * r;
    const z = st.place.z + Math.sin(a) * r;
    const u = d.ufos.spawn({ size: "small", design: "saucer_domed", style: "abductor", pos: { x, y: ground(d, x, z) + 70, z }, hidden: true });
    if (u) {
      u.airRole = "abductor";
      u.noLock = true;
      u.peaceful = true;
      u.errand = true;
      d._keepTarget(u);
      u.dodgeMul = 0.6;
      u.blinkT = 1e9;
      u.maxHealth = u.health = Math.round(260 * (d.ufos.groupHealth ?? 1)); // (two missiles, or a good burst)
      u.state = "trick";
      u.trick = "land";
      u.timer = 1e9;
      u.tripSpeed = 55; // (in fast: most are caught at the beam, not on the way)
      u.crashPlan = { crew: 0 };
      u.waypoint = new THREE.Vector3(st.place.x, st.place.y + HOVER + 10, st.place.z);
      st.ships.push({ u, prey: null, phase: "approach", lift: 0 });
    }
  }
  for (const s of st.ships) {
    const u = s.u;
    if (u.state !== "trick" || u.trick !== "land") {
      u.state = "trick";
      u.trick = "land";
      u.timer = 1e9;
    }
    if (!s.prey || s.prey.dead || !d.mobs.mobs.includes(s.prey)) {
      if (s.prey) s.prey.airPrey = null;
      s.prey = findPrey(d, st.place, 160);
      if (s.prey) s.prey.airPrey = u;
      s.phase = "approach";
      u.scriptBeam = false;
    }
  }
  // A ship over the place with nothing (seen) to beam takes someone out of
  // sight after 20 s (the creatures far from the pilot aren't about: staying
  // away is no way to save them).
  for (const s of [...st.ships]) {
    const near = Math.hypot(s.u.pos.x - st.place.x, s.u.pos.z - st.place.z) < 60;
    s.idleT = !s.prey && near ? (s.idleT || 0) + 0.5 : 0;
    if (s.idleT >= 20 && taken(d, s, `An abductor took someone at ${st.placeName} out of sight!`)) return;
  }
  // The escorts (variant 3).
  if (v === 3) {
    st.escorts = st.escorts.filter((u) => d._alive(u));
    st.escortT = (st.escortT ?? 2) - 0.5;
    if (st.escorts.length < 1 + Math.floor(d.groupN / 2) && st.escortT <= 0) {
      st.escortT = 20;
      const u = d._spawnUfo({ size: "small", personality: "fighter" }, 350, true, st.place);
      if (u) {
        u.airRole = "escort";
        d._keepTarget(u);
        u.home = st.place.clone();
        u.tether = 260;
        d.ufos.anger(u, 999);
        st.escorts.push(u);
      }
    }
    for (const e of st.escorts) joust(e, jets, st.t);
  }
  // The marker: the ship furthest into its beam, else the nearest.
  const beaming = st.ships.filter((s) => s.phase === "beam").sort((a, b) => b.lift - a.lift)[0];
  const j = jets[0];
  const target = beaming?.u || st.ships.map((s) => s.u).sort((a, b) => a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos))[0];
  if (target) d._setTarget(target, beaming ? `ABDUCTION! ${Math.round(beaming.lift * 100)}%` : `Abductor (${st.ships.length})`);
  else d._setTarget(st.place, st.placeName);
  setNote(d, `${left} abductor${left === 1 ? "" : "s"} to stop · ${st.taken}/${st.maxTaken} taken`);
}

// A ship got its catch (s): away it goes, counted; true when that lost the mission.
function taken(d, s, msg) {
  const st = d.state;
  const u = s.u;
  u.scriptBeam = false;
  u.beam?.set(false);
  u.airRole = null;
  u.noLock = false;
  if (s.prey?.airPrey === u) s.prey.airPrey = null;
  d._releaseShip(u);
  st.ships.splice(st.ships.indexOf(s), 1);
  st.taken++;
  d.audio?.playNotice?.();
  if (st.taken >= st.maxTaken) {
    d._fail(`The abductors took ${st.taken} from ${st.placeName}.`);
    return true;
  }
  d.toast?.(`${msg} (${st.taken}/${st.maxTaken})`, 3);
  return false;
}

function beamFrame(d, dt) {
  const st = d.state;
  if (!st.ships) return;
  const v = variant(d);
  const lift = HOVER / (v === 1 ? 11 : 16);
  for (const s of [...st.ships]) {
    const u = s.u;
    const m = s.prey;
    if (!d._alive(u)) continue;
    // (The jammer: no missile lock on the way in; over the place, or beaming, it's off.)
    u.noLock = s.phase !== "beam" && Math.hypot(u.pos.x - st.place.x, u.pos.z - st.place.z) > 150;
    u.landed = s.phase === "beam" ? u.landed : false;
    if (!m || m.dead || !d.mobs.mobs.includes(m)) {
      if (s.phase === "beam") {
        u.scriptBeam = false;
        u.beam?.set(false);
      }
      continue;
    }
    const bottom = u.info.bottom * u.radius;
    if (s.phase === "approach") {
      s.gy = m.pos.y;
      u.waypoint.set(m.pos.x, m.pos.y + HOVER + bottom, m.pos.z);
      if (u.pos.distanceTo(u.waypoint) < 5) {
        s.phase = "beam";
        s.ax = m.pos.x;
        s.az = m.pos.z;
        s.lift = 0;
        u.scriptBeam = true;
        u.tripSpeed = 6;
        if (st.t - (st.beamToldT ?? -99) > 8) {
          st.beamToldT = st.t;
          d.toast?.(`An abductor is beaming one up at ${st.placeName}! Shoot it down!`, 3);
        }
      }
    } else {
      u.waypoint.set(s.ax, s.gy + HOVER + bottom, s.az);
      const beam = d.ufos._getBeam(u);
      beam.set(true, _v.set(u.pos.x, u.pos.y - bottom, u.pos.z), s.gy, 4.5);
      m.beamLift = lift;
      m.stagger = Math.max(m.stagger || 0, 0.3);
      m.knock.x += (u.pos.x - m.pos.x) * 0.05;
      m.knock.z += (u.pos.z - m.pos.z) * 0.05;
      m.peakY = null;
      s.lift = Math.max(0, Math.min(1, (m.pos.y - s.gy) / HOVER));
      if (m.pos.y + m.spec.h >= u.pos.y - bottom - 0.5) {
        d.mobs._abductFx?.(m);
        const i = d.mobs.mobs.indexOf(m);
        if (i >= 0) d.mobs._remove(i);
        if (taken(d, s, "One taken!")) return;
      }
    }
  }
  // The freed ones come down gently.
  st.lowering = (st.lowering || []).filter((m) => !m.dead && d.mobs.mobs.includes(m) && !m.onGround);
  for (const m of st.lowering) {
    m.beamLift = -2.5;
    m.peakY = null;
  }
}

// ---------- Canyon Chase ----------

// A canyon near `from` (generator 5): its floor's line, 40 blocks a point,
// at least 600 long (they are rare and short outside canyon country: the
// chase goes on out of its end along the valleys); [{ x, z, floor, rim,
// canyon: true }] or null.
export function canyonPath(d, from) {
  const T = d.terrain;
  if (!T?.options?.terrainV3 || !T._baseInfoV3 || !T.noise) return null;
  const n = T.noise;
  // (A deep one to start in; along it, as long as it stays a canyon.)
  const ok = (x, z, loose = false) => {
    const i = T._baseInfoV3(x, z);
    return i.canyon && i.canyonA > (loose ? 0.35 : 0.6) && i.canyon.d < i.canyon.half * (loose ? 1.3 : 1) && i.canyonRim - i.height > (loose ? 12 : 25) ? i : null;
  };
  const grad = (x, z) => {
    const f = canyonField(n, x, z);
    return [f, (canyonField(n, x + 2, z) - f) / 2, (canyonField(n, x, z + 2) - f) / 2];
  };
  const trace = (x, z, sign, maxLen) => {
    const pts = [];
    let dx = 0;
    let dz = 0;
    for (let s = 0; s < maxLen; s += 40) {
      for (let it = 0; it < 2; it++) {
        const [f, gx, gz] = grad(x, z);
        const g2 = gx * gx + gz * gz;
        if (g2 < 1e-12) break;
        const step = Math.max(-30, Math.min(30, f / Math.sqrt(g2)));
        x -= (step * gx) / Math.sqrt(g2);
        z -= (step * gz) / Math.sqrt(g2);
      }
      const i = ok(x, z, true);
      if (!i) break;
      pts.push({ x, z, floor: Math.max(i.height, SEA_LEVEL), rim: i.canyonRim, canyon: true });
      const [, gx, gz] = grad(x, z);
      let tx = -gz;
      let tz = gx;
      const L = Math.hypot(tx, tz) || 1;
      tx /= L;
      tz /= L;
      if (pts.length === 1) {
        tx *= sign;
        tz *= sign;
      } else if (tx * dx + tz * dz < 0) {
        tx = -tx;
        tz = -tz;
      }
      dx = tx;
      dz = tz;
      x += tx * 40;
      z += tz * 40;
    }
    return pts;
  };
  let tries = 0;
  for (let r = 300; r <= 4000; r += 100) {
    const steps = Math.max(6, Math.round((2 * Math.PI * r) / 100));
    const a0 = Math.random() * Math.PI * 2;
    for (let k = 0; k < steps; k++) {
      const a = a0 + (k / steps) * Math.PI * 2;
      const x = from.x + Math.cos(a) * r;
      const z = from.z + Math.sin(a) * r;
      if (Math.abs(canyonField(n, x, z)) > 0.25) continue;
      if (!ok(x, z)) continue;
      const fwd = trace(x, z, 1, 3600);
      const back = trace(x, z, -1, 1200);
      const path = [...back.slice(1).reverse(), ...fwd];
      if (path.length * 40 >= 600) {
        // (The courier starts at the end nearer to you.)
        const a1 = path[0];
        const b1 = path[path.length - 1];
        if (Math.hypot(b1.x - from.x, b1.z - from.z) < Math.hypot(a1.x - from.x, a1.z - from.z)) path.reverse();
        return path.slice(0, 95);
      }
      if (++tries > 40) return null;
      k += 3; // (the next try a little further round)
    }
  }
  return null;
}

// Elsewhere: the lowest way across the land (the valleys), 4,800 blocks.
// (From a canyon's end: on from there, the way it went.)
function lowPath(d, from, count = 100, heading = null) {
  const pts = [];
  let a = heading ?? Math.random() * Math.PI * 2;
  let x = from.x + (heading === null ? Math.cos(a) * 350 : 0);
  let z = from.z + (heading === null ? Math.sin(a) * 350 : 0);
  for (let i = 0; i < count; i++) {
    let best = null;
    for (const da of [-0.45, -0.22, 0, 0.22, 0.45]) {
      const aa = a + da;
      const nx = x + Math.cos(aa) * 48;
      const nz = z + Math.sin(aa) * 48;
      const h = ground(d, nx, nz) + ground(d, nx + Math.cos(aa) * 60, nz + Math.sin(aa) * 60) * 0.5 + Math.abs(da) * 8;
      if (!best || h < best.h) best = { aa, nx, nz, h };
    }
    a = best.aa;
    x = best.nx;
    z = best.nz;
    const g = ground(d, x, z);
    pts.push({ x, z, floor: g, rim: g + 40 });
  }
  return pts;
}

function canyonChase(d, jets) {
  const st = d.state;
  const v = variant(d);
  if (!st.path) {
    const raw = canyonPath(d, jets[0].pos);
    st.inCanyon = !!raw;
    let pts = raw;
    if (raw && raw.length < 100) {
      const a = raw[raw.length - 1];
      const b = raw[raw.length - 2];
      pts = raw.concat(lowPath(d, a, 100 - raw.length, Math.atan2(a.z - b.z, a.x - b.x)));
    } else if (!raw) pts = lowPath(d, jets[0].pos);
    st.path = pts.map((p) => ({ p: new THREE.Vector3(p.x, p.floor + 14, p.z), floor: p.floor, ceil: Math.max(p.floor + 55, p.rim + 22) }));
    st.k = 0;
    st.phase = "wait";
    st.mines = [];
    st.escorts = [];
    st.high = new Map();
    const s0 = st.path[0].p;
    const u = d.ufos.spawn({ size: "medium", design: "saucer_disc", pos: { x: s0.x, y: s0.y, z: s0.z }, hidden: true });
    u.airRole = "courier";
    u.peaceful = true;
    u.errand = true;
    d._keepTarget(u);
    u.dodgeMul = 0;
    u.noDodge = true;
    u.blinkT = 1e9;
    u.crashPlan = { crew: 0 };
    u.maxHealth = u.health = Math.round((v === 3 ? 1000 : 700) * (d.ufos.groupHealth ?? 1));
    u.state = "trick";
    u.trick = "land";
    u.timer = 1e9;
    u.tripSpeed = 30;
    u.waypoint = s0.clone();
    st.courier = u;
    d.toast?.(`An alien courier is waiting ${st.inCanyon ? "in a canyon" : "down in the valleys"} (marked). It runs when you close in: chase it down ${st.inCanyon ? "the canyon" : "low"}. It jams your missiles; above the ${st.inCanyon ? "rim" : "ridges"} there's flak.`, 7);
  }
  const u = st.courier;
  if (!d._alive(u)) {
    d.target = null;
    return;
  }
  if (u.state !== "trick" || u.trick !== "land") {
    u.state = "trick";
    u.trick = "land";
    u.timer = 1e9;
  }
  const [j, dist] = nearestJet(jets, u.pos);
  if (st.phase === "wait" && dist < 700) {
    st.phase = "run";
    d.toast?.("It's running! Stay on it!", 3);
  }
  if (st.phase === "run") {
    // Lost: nobody within 1,500 blocks for 8 s.
    st.farT = dist > 1500 ? (st.farT || 0) + 0.5 : 0;
    if (st.farT >= 8) {
      d._fail("You lost the courier.");
      return;
    }
    // The rear gunner.
    st.gunT = (st.gunT ?? 2) - 0.5;
    if (st.gunT <= 0 && dist < 450) {
      st.gunT = v === 3 ? 1.5 : 2.5;
      d.ufos._fireAt(u, j.pos, j.vel, 2, j);
    }
    // Variant 2: two escorts flying with it.
    if (v === 2) {
      st.escorts = st.escorts.filter((e) => d._alive(e));
      if (!st.escortsSent) {
        st.escortsSent = true;
        for (let i = 0; i < 2; i++) {
          const e = d.ufos.spawn({ size: "small", pos: { x: u.pos.x + rand(-30, 30), y: u.pos.y + 25, z: u.pos.z + rand(-30, 30) }, hidden: true, personality: "fighter" });
          if (!e) continue;
          e.airRole = "escort";
          d._keepTarget(e);
          e.tether = 140;
          d.ufos.anger(e, 999);
          st.escorts.push(e);
        }
      }
      for (const e of st.escorts) {
        (e.home ||= new THREE.Vector3()).copy(u.pos);
        joust(e, jets, st.t);
      }
    }
  }
  d._setTarget(u, st.phase === "wait" ? "The courier (waiting)" : "The courier");
  const pct = Math.round((st.k / Math.max(1, st.path.length - 1)) * 100);
  const hp = Math.round((u.health / u.maxHealth) * 100);
  setNote(d, st.phase === "wait" ? `The courier waits: ${Math.round(dist)} m` : `Courier ${hp}% · ${Math.round(dist)} m · ${pct}% of the way out${st.flakWarn ? " · FLAK: get low!" : ""}`);
}

function chaseFrame(d, dt, jets, view) {
  const st = d.state;
  const u = st.courier;
  if (!st.path || !u) return;
  const v = variant(d);
  const path = st.path;
  if (d._alive(u)) {
    u.landed = false;
    if (st.phase === "wait") {
      u.waypoint.copy(path[0].p);
      u.tripSpeed = 30;
    } else {
      while (st.k < path.length - 1 && Math.hypot(u.pos.x - path[st.k].p.x, u.pos.z - path[st.k].p.z) < 45) st.k++;
      if (st.k >= path.length - 1 && Math.hypot(u.pos.x - path[st.k].p.x, u.pos.z - path[st.k].p.z) < 45) {
        d._fail("The courier got away.");
        return;
      }
      u.waypoint.copy(path[Math.min(path.length - 1, st.k + 1)].p);
      // (Rubber bands: it slows for a pursuer far behind, speeds up with one on its tail.)
      const [, dist] = nearestJet(jets, u.pos);
      const base = v === 3 ? 100 : 80; // (a jet's easy cruise: one sits on its tail without overshooting)
      u.tripSpeed = base * (dist > 650 ? 0.7 : dist < 160 ? 1.12 : 1);
      // Variant 1: mines dropped behind it.
      if (v === 1) {
        st.mineT = (st.mineT ?? 3) - dt;
        if (st.mineT <= 0) {
          st.mineT = 3.2;
          const p = makePart("mine", u.pos.clone().addScaledVector(u.vel.lengthSq() > 1 ? _v.copy(u.vel).normalize() : _v.set(0, 0, 0), -14), 2.4, 3, "MINE", (dd, m, mine) => {
            boom(dd, m.pos, 1);
            award(dd, null, 0, 25, mine, "mine");
          });
          p.t = st.t;
          st.mines.push(p);
        }
      }
    }
  }
  // The mines: one close to an aircraft goes off.
  if (st.mines?.length) {
    for (const m of st.mines) {
      if (m.state === "gone") continue;
      if (st.t - m.t > 30) {
        m.state = "gone";
        continue;
      }
      for (const j of jets) {
        if (j.pos.distanceTo(m.pos) < 11) {
          m.state = "gone";
          boom(d, m.pos, 1.4);
          if (j === d.vehicles.active) j.damage?.(30, "mine");
          break;
        }
      }
      if (m.state !== "gone") view?.mine(m.pos, m.radius);
    }
    st.mines = st.mines.filter((m) => m.state !== "gone");
  }
  // The flak above the rim (the aircraft flown here; a guest's is judged on its own machine).
  st.flakWarn = false;
  for (const j of jets) {
    let best = path[0];
    let bd = Infinity;
    for (const p of path) {
      const dd = (p.p.x - j.pos.x) ** 2 + (p.p.z - j.pos.z) ** 2;
      if (dd < bd) {
        bd = dd;
        best = p;
      }
    }
    const t = j.pos.y > best.ceil && Math.sqrt(bd) < 400 ? (st.high.get(j) || 0) + dt : 0;
    st.high.set(j, t);
    if (t > 2) {
      st.flakWarn = true;
      if (j === d.vehicles.active) {
        st.flakT = (st.flakT ?? 0) - dt;
        if (st.flakT <= 0) {
          st.flakT = 0.6;
          const at = _w.copy(j.pos).addScaledVector(j.vel, 0.15).add(_v.set(rand(-9, 9), rand(-5, 6), rand(-9, 9)));
          boom(d, at, 0.9, (chaseFrame._c ||= new THREE.Color(3, 1.6, 0.5)));
          j.damage?.(8, "flak");
          if (st.t - (st.flakToldT ?? -99) > 4) {
            st.flakToldT = st.t;
            d.toast?.(`FLAK! Get back down ${st.inCanyon ? "into the canyon" : "low"}!`, 2);
          }
        }
      }
    }
  }
}

// ---------- Mothership ----------

function mothership(d, jets) {
  const st = d.state;
  const v = variant(d);
  if (!st.town) {
    const place = d._raidPlace(jets[0].pos);
    st.town = new THREE.Vector3(place.x, place.y ?? ground(d, place.x, place.z), place.z);
    st.townName = place.name === "Village" ? "the town" : place.name === "Airport" ? "the airport" : "the outpost";
    st.swarm = [];
    st.enemy = [];
  }
  if (!st.ship && !st.shipDone) {
    const [j] = nearestJet(jets, st.town);
    // (From the far side of the town from you, 1,700 blocks out.)
    const a = Math.atan2(st.town.z - j.pos.z, st.town.x - j.pos.x) + rand(-0.6, 0.6);
    const x = st.town.x + Math.cos(a) * 1700;
    const z = st.town.z + Math.sin(a) * 1700;
    const u = d.ufos.spawn({ size: "mothership", pos: { x, y: ground(d, x, z) + 140, z }, hidden: true });
    if (!u) return;
    u.airRole = "mothership";
    u.peaceful = true;
    u.errand = true;
    d._keepTarget(u);
    u.dodgeMul = 0;
    u.noDodge = true;
    u.blinkT = 1e9;
    u.maxHealth = u.health = Math.round(2600 * (d.ufos.groupHealth ?? 1));
    u.shield = true;
    u.shieldMsg = "The shield holds! Shoot out the emitters on its rim first.";
    u.state = "trick";
    u.trick = "land";
    u.timer = 1e9;
    u.tripSpeed = v === 2 ? 10 : 7;
    u.waypoint = new THREE.Vector3(st.town.x, st.town.y + 140, st.town.z);
    st.ship = u;
    st.airBoss = true;
    st.ringA = 0;
    const N = v === 3 ? 8 : 6;
    const hp = Math.round(150 * (d.ufos.groupHealth ?? 1));
    st.emitters = [];
    for (let i = 0; i < N; i++) {
      const p = makePart("emitter", u.pos.clone(), 3.2, hp, "EMITTER", (dd, e, mine) => {
        boom(dd, e.pos, 1.6);
        award(dd, "emittersDown", 1, 200, mine, "emitter");
      });
      p.i = i;
      p.fireT = rand(1, 4);
      st.emitters.push(p);
    }
    d.toast?.(`A mothership is creeping in on ${st.townName} (marked). Its shield holds against everything: shoot out the ${N} emitters on its rim, then bring the hull down. If it reaches ${st.townName}, it's over.`, 7);
  }
  const u = st.ship;
  if (!d._alive(u)) {
    d.bossInfo = null;
    d.target = null;
    return;
  }
  if (u.state !== "trick" || u.trick !== "land") {
    u.state = "trick";
    u.trick = "land";
    u.timer = 1e9;
  }
  const toTown = Math.hypot(u.pos.x - st.town.x, u.pos.z - st.town.z);
  if (toTown < 120) {
    d._fail(`The mothership reached ${st.townName}.`);
    return;
  }
  const up = st.emitters.filter((e) => e.state !== "gone");
  if (!up.length && u.shield) {
    u.shield = false;
    d.toast?.("SHIELD DOWN! Hit the hull with everything you've got!", 4);
    d.audio?.playNotice?.();
  }
  // The swarm: small fighters round it (respawning), variant 1 hijacked fighters too.
  st.swarm = st.swarm.filter((s) => d._alive(s));
  st.swarmT = (st.swarmT ?? 3) - 0.5;
  if (st.swarm.length < 3 + d.groupN - 1 && st.swarmT <= 0) {
    st.swarmT = 10;
    const s = d.ufos.spawn({ size: "small", personality: "fighter", pos: { x: u.pos.x + rand(-60, 60), y: u.pos.y - 20, z: u.pos.z + rand(-60, 60) }, hidden: true });
    if (s) {
      s.airRole = "swarm";
      d._keepTarget(s);
      s.tether = 380;
      d.ufos.anger(s, 999);
      st.swarm.push(s);
    }
  }
  for (const s of st.swarm) {
    (s.home ||= new THREE.Vector3()).copy(u.pos);
    joust(s, jets, st.t);
  }
  if (v === 1) {
    st.enemy = st.enemy.filter((e) => e.alive && d.vehicles.vehicles.includes(e));
    st.jetT = (st.jetT ?? 8) - 0.5;
    if (st.enemy.length < 1 + (d.groupN > 1 ? 1 : 0) && st.jetT <= 0) {
      st.jetT = 30;
      const e = d.enemyJets.spawn({ hostile: true, dist: 900, center: jets[0].pos });
      if (e) {
        e.mission = true;
        st.enemy.push(e);
      }
    }
    for (const e of st.enemy) e.provoked = Math.max(e.provoked || 0, 30);
  }
  d.bossInfo = { name: "MOTHERSHIP", health: Math.max(0, u.health / u.maxHealth), shield: !!u.shield, pylons: up.length, downT: 0, final: !u.shield, note: u.shield ? `SHIELD UP: ${up.length} emitter${up.length === 1 ? "" : "s"} left · ${Math.round(toTown)} m from ${st.townName}` : `SHIELD DOWN · ${Math.round(toTown)} m from ${st.townName}` };
  if (u.shield) {
    const [j] = nearestJet(jets, u.pos);
    up.sort((a, b) => a.pos.distanceTo(j.pos) - b.pos.distanceTo(j.pos));
    d._setTarget(up[0], `Shield emitter (${up.length} left)`);
  } else d._setTarget(u, "MOTHERSHIP: the hull is open");
  setNote(d, u.shield ? `${up.length} emitter${up.length === 1 ? "" : "s"} to shoot out · ${Math.round(toTown)} m from ${st.townName}` : `Bring the mothership down! ${Math.round(toTown)} m from ${st.townName}`);
}

const EMIT_COLOR = new THREE.Color(0.45, 5, 0.9);
function motherFrame(d, dt, jets, view) {
  const st = d.state;
  const u = st.ship;
  if (!u || !d._alive(u) || !st.emitters) return;
  u.landed = false;
  st.ringA += dt * 0.12;
  const N = st.emitters.length;
  const R = u.radius * 1.02;
  for (const e of st.emitters) {
    const a = st.ringA + (e.i / N) * Math.PI * 2;
    const was = _v.copy(e.pos);
    e.pos.set(u.pos.x + Math.cos(a) * R, u.pos.y - u.radius * 0.04, u.pos.z + Math.sin(a) * R);
    if (dt > 0) e.vel.copy(e.pos).sub(was).divideScalar(dt);
    if (e.state === "gone") continue;
    e.flash = Math.max(0, e.flash - dt);
    view?.emitter(e.pos, e.radius, e.flash);
    // It fires on the nearest aircraft in range.
    e.fireT -= dt;
    if (e.fireT <= 0) {
      e.fireT = rand(2.6, 4.2);
      const [j, dist] = nearestJet(jets, e.pos);
      if (j && dist < 650) {
        const speed = 300;
        const aim = _w.copy(j.pos).addScaledVector(j.vel, (dist / speed) * 0.9).add(_v.set(rand(-3, 3), rand(-3, 3), rand(-3, 3)));
        const dir = aim.sub(e.pos).normalize();
        d.ufos.lasers?.fire({ from: e.pos.clone(), dir: dir.clone(), color: EMIT_COLOR, speed, damage: 5, owner: "ufo", source: u, range: 800, radius: 0.28, length: 7, sound: dist < 300 });
      }
    }
  }
  if (u.shield) d.drawShield(u);
}

// ---------- Ace of Aces ----------

const ACE_WAVES = [
  { s: 3 },
  { s: 2, m: 1 },
  { s: 2, j: 2 },
  { s: 2, m: 1, j: 2 },
  { s: 2, ace: 1 },
  { s: 2, m: 1, j: 2, ace: 1 },
];
const ACE_POINTS = { small: 100, medium: 250, ace: 1000, jet: 300 };

function aceKill(d, kind, mine) {
  const st = d.state;
  st.combo = st.t - (st.lastKillT ?? -99) < 5 ? Math.min(3, (st.combo || 1) + 0.5) : 1;
  st.lastKillT = st.t;
  const pts = Math.round(ACE_POINTS[kind] * st.combo);
  award(d, null, 0, pts, mine, st.combo > 1 ? `x${st.combo} COMBO` : kind === "ace" ? "THE ACE" : "");
  if (kind === "ace") d.toast?.("Their ace is down! Who's the ace now?", 3);
}

function aceOfAces(d, jets) {
  const st = d.state;
  const v = variant(d);
  st.members ||= [];
  st.breakT ??= 2;
  // The hijacked fighters: down (counted) or gone.
  st.members = st.members.filter((x) => {
    if (x.isEnemyJet) {
      if (!x.alive) {
        aceKill(d, "jet", true);
        return false;
      }
      if (!d.vehicles.vehicles.includes(x)) return false;
      x.provoked = Math.max(x.provoked || 0, 30);
      // (A hijacked fighter carries one missile: once it's off, guns only.
      // Two at once otherwise take an F-22 out from 1,500 blocks.)
      if (x.missileT > 0.5) x._airFired = true;
      if (x._airFired && x.ai) x.ai.missileT = Math.max(x.ai.missileT, 99);
      return true;
    }
    if (!d._alive(x)) return false;
    d._leash(x, 600, 500);
    joust(x, jets, st.t, x.aceKind === "ace" ? 110 : 150, x.aceKind === "ace" ? 220 : 300); // (the ace closer in)
    return true;
  });
  const waves = v === 3 ? [1, 2, 3, 4] : v === 2 ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4];
  if (st.inWave && !st.members.length) {
    // Cleared: the bonus, a breather, a patch-up.
    st.inWave = false;
    st.cleared = (st.cleared || 0) + 1;
    const bonus = 500 * st.cleared;
    for (const j of jets) if (j.maxHealth) j.health = Math.min(j.maxHealth, j.health + j.maxHealth * 0.15);
    st.breakT = v === 3 ? 0.5 : 6;
    award(d, "aceWaves", 1, bonus, true, `wave ${st.cleared} cleared`);
    if (d._remaining(0) > 0) d.toast?.(`Wave ${st.cleared} cleared! +${fmt(bonus)}${v === 3 ? "" : " · a breather and a patch-up"}`, 3);
  }
  if (!st.inWave && d._remaining(0) > 0) {
    st.breakT -= 0.5;
    if (st.breakT <= 0) {
      const w = ACE_WAVES[waves[Math.min(waves.length - 1, st.cleared || 0)]];
      const j = pick(jets);
      const spawnU = (size, ace = false) => {
        const u = d._spawnUfo({ size, personality: "fighter" }, rand(700, 900), false, j.pos);
        if (!u) return;
        u.airRole = "ace";
        u.aceKind = ace ? "ace" : size;
        d._keepTarget(u);
        d._leash(u, 600, 500);
        d.ufos.anger(u, 999);
        u.hostile = true;
        if (ace) {
          u.maxHealth = u.health = Math.round(u.maxHealth * 2.5);
          u.dodgeSkill = 0.85;
          u.dodgeReact = 0.05;
          u.laserKey = "red";
        }
        st.members.push(u);
      };
      for (let i = 0; i < (w.s || 0) + d.groupN - 1; i++) spawnU("small");
      for (let i = 0; i < (w.m || 0); i++) spawnU("medium");
      for (let i = 0; i < (w.ace || 0); i++) spawnU("medium", true);
      const nj = Math.min(4, (w.j || 0) + (v === 1 ? 1 : 0));
      for (let i = 0; i < nj; i++) {
        const e = d.enemyJets.spawn({ hostile: true, dist: 900, center: j.pos, quiet: i > 0 });
        if (!e) continue;
        e.mission = true;
        e.provoked = 60;
        if (e.ai) e.ai.missileT = 5 + i * 7; // (their one missile each, staggered: never two at once)
        st.members.push(e);
      }
      st.inWave = st.members.length > 0;
      if (st.inWave) d.toast?.(`Wave ${(st.cleared || 0) + 1}${w.ace ? ": their ACE is with them" : ""}!`, 3);
    }
  }
  const p = jets[0].pos;
  const near = st.members.slice().sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
  if (near) d._setTarget(near, `${near.isEnemyJet ? "Hijacked fighter" : near.aceKind === "ace" ? "THE ACE" : "UFO"} · wave ${(st.cleared || 0) + 1} (${st.members.length} left)`);
  else d.target = null;
  const combo = st.combo > 1 && st.t - (st.lastKillT ?? -99) < 5 ? ` · COMBO x${st.combo}` : "";
  setNote(d, st.inWave ? `Wave ${(st.cleared || 0) + 1}: ${st.members.length} left${combo}` : d._remaining(0) > 0 ? `Next wave in ${Math.max(0, Math.ceil(st.breakT))} s` : "All waves cleared!");
}

// ---------- Hooks from missions.js ----------

// A UFO shot down by a player (mine: false for another player's kill, online).
export function airUfoDown(d, u, mine = true) {
  if (d.mission?.event !== "air" || !u.airRole) return;
  const st = d.state;
  switch (u.airRole) {
    case "guns":
      award(d, "gunKills", 1, u.airAce ? 250 : 150, mine, "guns kill");
      break;
    case "abductor": {
      const s = st.ships?.find((x) => x.u === u);
      const mid = s?.phase === "beam";
      if (s) {
        if (s.prey) {
          s.prey.airPrey = null;
          if (mid) (st.lowering ||= []).push(s.prey);
        }
        st.ships.splice(st.ships.indexOf(s), 1);
      }
      u.scriptBeam = false;
      award(d, "abducteesSaved", 1, mid ? 300 : 200, mine, mid ? "SAVED mid-beam" : "abductor");
      break;
    }
    case "courier": {
      const pct = st.path ? 1 - st.k / Math.max(1, st.path.length - 1) : 0;
      award(d, "couriersDown", 1, 1500 + Math.round(pct * 1000), mine, "the courier");
      for (const e of st.escorts || []) if (d._alive(e)) d.ufos._leave(e);
      break;
    }
    case "mothership":
      st.shipDone = true;
      d.bossInfo = null;
      for (const s of st.swarm || []) if (d._alive(s)) d.ufos.damage(s, 99999, true);
      award(d, "mothershipsDown", 1, 2000, mine, "THE MOTHERSHIP");
      d.toast?.("THE MOTHERSHIP IS DOWN!", 5);
      break;
    case "ace":
      aceKill(d, u.aceKind || "small", mine);
      break;
    case "escort":
    case "swarm":
      award(d, null, 0, 50, mine, "");
      break;
  }
}

// The mission is over (any way): its ships, troops and fighters go.
export function airCleanup(d) {
  if (ACTIVE === d) ACTIVE = null;
  d._airView?.clear();
  const st = d.state;
  if (!st) return;
  const ships = [...(st.ufos || []), ...(st.ships || []).map((s) => s.u), ...(st.escorts || []), ...(st.swarm || []), ...(st.members || []).filter((x) => !x.isEnemyJet), st.courier, st.ship].filter(Boolean);
  for (const u of ships) {
    u.scriptBeam = false;
    u.shield = false;
    u.noLock = false;
    u.airRole = null;
    if (d._alive(u)) d._releaseShip(u);
  }
  for (const s of st.ships || []) if (s.prey) s.prey.airPrey = null;
  for (const e of [...(st.enemy || []), ...(st.members || []).filter((x) => x.isEnemyJet)]) if (d.vehicles.vehicles.includes(e)) d.vehicles.remove(e);
  for (const m of st.troops || []) {
    const i = d.mobs.mobs.indexOf(m);
    if (i >= 0 && !m.dead) d.mobs._remove(i);
  }
  st.troops = [];
  st.ufos = st.ships = st.escorts = st.swarm = st.members = st.enemy = null;
  st.balloons = st.emitters = st.mines = null;
  if (st._parts) st._parts.length = 0;
  st.courier = st.ship = null;
  if (st.airBoss) {
    st.airBoss = false;
    d.bossInfo = null;
  }
}

// ---------- Online ----------

const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;

// What a guest must see (missions.js netObjects): the next hoops, the
// balloons, the emitters (with their motion), the mines, the shield.
export function airNetObjects(d) {
  const st = d.state;
  const o = {};
  if (st.course && st.hoop < st.course.length) o.h = st.course.slice(st.hoop, st.hoop + 4).map((h) => [r1(h.pos.x), r1(h.pos.y), r1(h.pos.z), r3(h.normal.x), r3(h.normal.y), r3(h.normal.z), h.r]);
  const b = (st.balloons || []).filter((p) => p.state !== "gone");
  if (b.length) o.b = b.slice(0, 40).map((p) => [r1(p.pos.x), r1(p.pos.y), r1(p.pos.z), p.colorIdx | 0]);
  const e = (st.emitters || []).filter((p) => p.state !== "gone");
  if (e.length) o.e = e.slice(0, 12).map((p) => [r1(p.pos.x), r1(p.pos.y), r1(p.pos.z), r1(p.vel.x), r1(p.vel.y), r1(p.vel.z)]);
  const n = (st.mines || []).filter((p) => p.state !== "gone");
  if (n.length) o.n = n.slice(0, 24).map((p) => [r1(p.pos.x), r1(p.pos.y), r1(p.pos.z)]);
  if (st.ship && st.ship.shield && d._alive(st.ship)) o.s = [r1(st.ship.pos.x), r1(st.ship.pos.y), r1(st.ship.pos.z), r1(st.ship.radius), r1(st.ship.vel.x), r1(st.ship.vel.y), r1(st.ship.vel.z)];
  return Object.keys(o).length ? { air: o } : null;
}

const finite = (a, n) => Array.isArray(a) && a.length >= n && a.slice(0, n).every(Number.isFinite);

// A guest draws them (missions.js drawNetObjects), and keeps them as lead-pip targets.
export function airDrawNet(d, o, dt) {
  hook(d);
  const view = viewOf(d);
  if (!view || !o) return;
  if (o !== NET.src) {
    NET.src = o;
    NET.t = 0;
    NET.parts = [];
    for (const e of Array.isArray(o.b) ? o.b.slice(0, 40) : []) {
      if (!finite(e, 3)) continue;
      const p = makePart("balloon", new THREE.Vector3(e[0], e[1], e[2]), 2.6, 1, "BALLOON", () => {});
      p.color = BALLOON_COLORS[(e[3] | 0) % BALLOON_COLORS.length];
      NET.parts.push(p);
    }
    for (const e of Array.isArray(o.e) ? o.e.slice(0, 12) : []) {
      if (!finite(e, 6)) continue;
      const p = makePart("emitter", new THREE.Vector3(e[0], e[1], e[2]), 3.2, 1, "EMITTER", () => {});
      p.base = p.pos.clone();
      p.vel.set(e[3], e[4], e[5]);
      NET.parts.push(p);
    }
  } else NET.t += dt;
  NET.seen = performance.now();
  view.begin(dt);
  const hs = Array.isArray(o.h) ? o.h.slice(0, 4) : [];
  hs.forEach((h, i) => {
    if (!finite(h, 7)) return;
    view.hoop(_s.set(h[0], h[1], h[2]).clone(), _w.set(h[3], h[4], h[5]).normalize().clone(), Math.max(4, Math.min(30, h[6])), i === 0);
  });
  for (const p of NET.parts) {
    if (p.kind === "balloon") view.balloon(p.pos, p.radius, p.color);
    else {
      const k = Math.min(NET.t, 1.5);
      p.pos.copy(p.base).addScaledVector(p.vel, k);
      view.emitter(p.pos, p.radius);
    }
  }
  for (const e of Array.isArray(o.n) ? o.n.slice(0, 24) : []) if (finite(e, 3)) view.mine(_v.set(e[0], e[1], e[2]), 2.4);
  view.end();
  if (finite(o.s, 4)) {
    const k = Math.min(NET.t, 1.5);
    const s = (NET.shield ||= { pos: new THREE.Vector3(), radius: 30 });
    s.pos.set(o.s[0] + (o.s[4] || 0) * k, o.s[1] + (o.s[5] || 0) * k, o.s[2] + (o.s[6] || 0) * k);
    s.radius = Math.max(5, Math.min(60, o.s[3]));
    d.drawShield(s);
  }
}
