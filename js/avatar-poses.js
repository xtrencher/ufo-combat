// (Round 23) The player model's poses for the ways it moves, on top of its
// walk (js/mob-models.js PLAYER.animate) and the held-item poses
// (js/player-avatar.js _pose), for the third-person views (P / F5) and the
// other players online:
//   - sprinting: the body leans into it (the stride is longer: player-avatar.js);
//   - swimming: the body tips forward toward level, the arms sweep in a
//     breaststroke, the legs flutter (head above the water: upright, paddling);
//   - flying (Creative) fast: a slight lean, the arms back along the body,
//     the legs together and trailing;
//   - falling hard: the arms fly up and out.
// Everything eases in and out; nothing here moves the player, only the model.
// A pose that would fight an aimed weapon or a drawn bow leaves the arms be.

import * as THREE from "three"; // (Round 24: seatedPose's fit)

const ease = (from, to, k) => from + (to - from) * k;

export function motionPose(av, player, dt, dying, aiming) {
  const st = av._motion || (av._motion = { swim: 0, paddle: 0, fly: 0, lean: 0, fall: 0, t: 0 });
  st.t += dt;
  const P = av.model.parts;
  // (The walk never sets the left arm's roll: back to none, before any pose here.)
  P.armL.rotation.z = 0;
  const v = player.velocity;
  const hs = Math.hypot(v.x, v.z);
  const alive = !dying && !player.sleeping;
  const wet = alive && player.inWater && !player.onGround && !player.flying;
  const swimming = wet && hs > 1.2;
  const flying = alive && player.flying && !player.onGround && !player.inWater;
  const sprint = alive && player.sprinting && player.onGround && hs > 3 && !player.sneaking;
  const falling = alive && !wet && !flying && !player.onGround && v.y < -9;
  const k = Math.min(1, dt * 7);
  st.swim = ease(st.swim, swimming ? 1 : 0, k);
  st.paddle = ease(st.paddle, wet && !swimming ? 1 : 0, k);
  st.fly = ease(st.fly, flying ? Math.min(1, hs / 9) : 0, k);
  st.lean = ease(st.lean, sprint ? 1 : 0, Math.min(1, dt * 9));
  st.fall = ease(st.fall, falling ? 1 : 0, Math.min(1, dt * 5));

  // The whole body tips forward (swimming most, fast flight a little),
  // round the middle of the body rather than the feet.
  const tip = st.swim * 1.15 + st.fly * 0.35;
  av.model.tilt.rotation.x = tip;
  if (tip > 0.005) {
    const ry = av.root.rotation.y; // (the model faces +Z, turned by ry)
    const back = Math.sin(tip) * 0.85;
    av.root.position.x -= Math.sin(ry) * back;
    av.root.position.z -= Math.cos(ry) * back;
    av.root.position.y += (1 - Math.cos(tip)) * 0.75;
    P.head.rotation.x -= tip * 0.85; // (the head stays up, looking ahead)
  }
  // Sprinting: a lean into the run.
  if (st.lean > 0.005) {
    P.body.rotation.x += 0.16 * st.lean;
    P.head.rotation.x -= 0.16 * st.lean;
  }
  if (aiming) return;
  // Swimming: a breaststroke and a flutter kick.
  if (st.swim > 0.005) {
    const ph = st.t * 4.2;
    const s = Math.sin(ph);
    const sweep = Math.max(0, Math.cos(ph));
    P.armL.rotation.x = ease(P.armL.rotation.x, -2.7 + s * 0.35, st.swim);
    P.armR.rotation.x = ease(P.armR.rotation.x, -2.7 + s * 0.35, st.swim);
    P.armL.rotation.z = ease(P.armL.rotation.z, 0.2 + sweep * 0.9, st.swim);
    P.armR.rotation.z = ease(P.armR.rotation.z, -0.2 - sweep * 0.9, st.swim);
    P.legL.rotation.x = ease(P.legL.rotation.x, Math.sin(ph * 2.3) * 0.32, st.swim);
    P.legR.rotation.x = ease(P.legR.rotation.x, -Math.sin(ph * 2.3) * 0.32, st.swim);
  }
  // Treading water: the arms paddle at the sides.
  if (st.paddle > 0.005) {
    const s = Math.sin(st.t * 3.4);
    P.armL.rotation.z = ease(P.armL.rotation.z, 0.55 + s * 0.25, st.paddle);
    P.armR.rotation.z = ease(P.armR.rotation.z, -0.55 - s * 0.25, st.paddle);
    P.armL.rotation.x = ease(P.armL.rotation.x, -0.4 + s * 0.3, st.paddle);
    P.armR.rotation.x = ease(P.armR.rotation.x, -0.4 - s * 0.3, st.paddle);
    P.legL.rotation.x = ease(P.legL.rotation.x, Math.sin(st.t * 3.4 + 1) * 0.3, st.paddle);
    P.legR.rotation.x = ease(P.legR.rotation.x, -Math.sin(st.t * 3.4 + 1) * 0.3, st.paddle);
  }
  // Fast flight: arms back, legs trailing together.
  if (st.fly > 0.005) {
    P.armL.rotation.x = ease(P.armL.rotation.x, 0.45, st.fly);
    P.armR.rotation.x = ease(P.armR.rotation.x, 0.45, st.fly);
    P.armL.rotation.z = ease(P.armL.rotation.z, 0.18, st.fly);
    P.armR.rotation.z = ease(P.armR.rotation.z, -0.18, st.fly);
    P.legL.rotation.x = ease(P.legL.rotation.x, 0.22, st.fly);
    P.legR.rotation.x = ease(P.legR.rotation.x, 0.12, st.fly);
  }
  // Falling: the arms up and out, flailing a little.
  if (st.fall > 0.005) {
    const s = Math.sin(st.t * 9) * 0.25;
    P.armL.rotation.z = ease(P.armL.rotation.z, 1.1 + s, st.fall);
    P.armR.rotation.z = ease(P.armR.rotation.z, -1.1 + s, st.fall);
    P.armL.rotation.x = ease(P.armL.rotation.x, -0.5, st.fall);
    P.armR.rotation.x = ease(P.armR.rotation.x, -0.5, st.fall);
  }
}

// Sitting in an open seat (a vehicle with `riderSeat(seatIndex)` returning
// { x, y, z, yaw }: the hips' point and the way the seat faces, the
// player's yaw's sense): the legs out in front, the hands forward on the
// wheel or the bars, a little sway with the ride.
export function seatedPose(av, seat, t = 0) {
  if (seat.fit) return fittedSeat(av, seat, t); // (Round 24)
  const P = av.model.parts;
  av.root.position.set(seat.x, seat.y - 0.75, seat.z);
  av.root.rotation.set(0, (seat.yaw || 0) + Math.PI, 0);
  av.model.tilt.rotation.set(0, 0, 0);
  const sway = Math.sin(t * 1.7) * 0.03;
  P.body.rotation.set(0.05, 0, sway * 0.5);
  P.head.rotation.set(-0.05, 0, 0);
  P.legL.rotation.set(-1.42, 0.12, 0);
  P.legR.rotation.set(-1.42, -0.12, 0);
  P.armL.rotation.set(-0.95 + sway, 0, 0.12);
  P.armR.rotation.set(-0.95 - sway, 0, -0.12);
}

// (Round 24) A seat under a roof (a car's): seat.fit = { x, y, z: the hips'
// point in the vehicle's own frame (x right, y up, z back), recline (rad),
// scale (the most), roof(x, z): the cabin's ceiling in that frame, margin },
// seat.q: the vehicle's turn (with its pitch and roll). The body leans back
// into the seat (the head tipped forward again, the hands on the wheel, the
// legs out under the dash), further back if that keeps a tall hat in, and
// the whole figure is shrunk a little (only here) until every part's box
// (every corner: the head with its hat or helmet, the arms...) is under the roof: so no
// camera sees a head through it, in any skin. Worked out once a model and seat.
const _fm = new THREE.Matrix4();
const _fc = new THREE.Vector3();
const _fq = new THREE.Quaternion();
const _fy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _fh = new THREE.Vector3();

export function seatParts(P, recline, sway = 0) {
  P.body.rotation.set(-recline, 0, sway * 0.5);
  P.head.rotation.set(recline * 0.6, 0, 0);
  P.legL.rotation.set(-1.45 + recline * 0.15, 0.1, 0);
  P.legR.rotation.set(-1.45 + recline * 0.15, -0.1, 0);
  P.armL.rotation.set(-1.0 + recline * 0.8 + sway, 0, 0.14);
  P.armR.rotation.set(-1.0 + recline * 0.8 - sway, 0, -0.14);
}

// Every corner of every part's boxes (a hat's brim, a helmet, an antenna:
// the model's own vertices) as x, y from the hips, z in the model's frame.
export function partCorners(model, hipY) {
  const out = [];
  const seen = new Set();
  _fm.copy(model.root.matrixWorld).invert();
  for (const g of Object.values(model.parts)) {
    for (const m of g.children) {
      const a = m.isMesh && m.geometry?.attributes?.position;
      if (!a) continue;
      for (let i = 0; i < a.count; i++) {
        _fc.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).applyMatrix4(_fm);
        const key = `${Math.round(_fc.x * 100)},${Math.round(_fc.y * 100)},${Math.round(_fc.z * 100)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(_fc.x, _fc.y - hipY, _fc.z);
      }
    }
  }
  return out;
}

// { recline, scale, hipY } for a model in a seat (cached on the model).
export function seatFit(model, fit) {
  const cache = model.__seatFit || (model.__seatFit = new Map());
  let r = cache.get(fit);
  if (r) return r;
  const root = model.root;
  const pos = root.position.clone();
  const quat = root.quaternion.clone();
  const scl = root.scale.clone();
  const tilt = model.tilt.rotation.clone();
  const saved = Object.values(model.parts).map((g) => g.rotation.clone());
  const parent = root.parent;
  if (parent) parent.remove(root);
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.set(1, 1, 1);
  model.tilt.rotation.set(0, 0, 0);
  const hipY = 0.75 * (model.scale || 1);
  const margin = fit.margin ?? 0.03;
  const minS = fit.minScale ?? 0.6;
  for (const recline of [fit.recline, fit.recline + 0.15, fit.recline + 0.3]) {
    seatParts(model.parts, recline, 0);
    root.updateMatrixWorld(true);
    const c = partCorners(model, hipY);
    let s = fit.scale;
    for (; s > minS; s -= 0.01) {
      let ok = true;
      for (let i = 0; i < c.length && ok; i += 3) {
        // (the model faces +z, the vehicle's nose is -z: half a turn between them)
        const x = fit.x - c[i] * s;
        const z = fit.z - c[i + 2] * s;
        if (fit.y + c[i + 1] * s > fit.roof(x, z) - margin) ok = false;
      }
      if (ok) break;
    }
    s = Math.max(minS, s);
    if (!r || s > r.scale + 0.02) r = { recline, scale: s, hipY };
    if (s >= fit.scale - 1e-6) break;
  }
  root.position.copy(pos);
  root.quaternion.copy(quat);
  root.scale.copy(scl);
  model.tilt.rotation.copy(tilt);
  Object.values(model.parts).forEach((g, i) => g.rotation.copy(saved[i]));
  if (parent) parent.add(root);
  root.updateMatrixWorld(true);
  cache.set(fit, r);
  return r;
}

function fittedSeat(av, seat, t) {
  const f = seatFit(av.model, seat.fit);
  const root = av.root;
  if (seat.q) _fq.copy(seat.q).multiply(_fy);
  else _fq.setFromAxisAngle(_fh.set(0, 1, 0), (seat.yaw || 0) + Math.PI);
  root.quaternion.copy(_fq);
  root.scale.setScalar(f.scale);
  av.model.tilt.rotation.set(0, 0, 0);
  // (the hips on the seat's point)
  _fh.set(0, f.hipY * f.scale, 0).applyQuaternion(_fq);
  root.position.set(seat.x - _fh.x, seat.y - _fh.y, seat.z - _fh.z);
  seatParts(av.model.parts, f.recline, Math.sin(t * 1.7) * 0.02);
  av.__seated = true;
}

// (Round 24) Out of the seat: the body upright and full size again.
export function unseat(av) {
  if (!av.__seated) return;
  av.__seated = false;
  const root = av.root;
  root.scale.setScalar(1);
  root.rotation.set(0, root.rotation.y, 0);
}
