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
