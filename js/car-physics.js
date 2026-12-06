// (Round 23) The Corvette's driving model: a planar "bicycle" model with the
// load on each axle, tyres with a falling slip curve, an engine with a
// torque curve and an 8-speed automatic. Pure maths (no three.js, no world):
// js/vehicle-car.js feeds it the controls and the ground's grip, and moves
// the car with what it returns (the height, the walls and the water are
// its own). Units: metres (1 block), seconds, kg, N.
//
// Body frame: x forward, y left, yaw rate r positive turning left (the
// game's yaw grows to the left: forward is (-sin yaw, 0, -cos yaw)).
//   u   forward speed (m/s; negative backing up)
//   v   sideways speed (positive: to the left)
//   r   yaw rate (rad/s; positive: turning left)
//
// The feel (what the tests hold it to): 0-100 km/h in about 3 s, about
// 300 km/h flat out, a tight turn-in at low speed and a calm wheel at
// 250 (speed-sensitive steering), power oversteer with the traction
// control off (it is on with the wheel near the middle), the handbrake
// throws the tail out, a counter-steer assist that catches the slide.

export const CAR_SPEC = {
  name: "Corvette C8 Z06",
  mass: 1560,
  a: 1.56, // front axle ahead of the centre of mass (40/60)
  b: 1.04, // rear axle behind it
  h: 0.45, // centre of mass height
  track: 1.58,
  wheelR: 0.34,
  Iz: 2350, // yaw inertia
  gears: [2.91, 1.76, 1.22, 0.89, 0.72, 0.62, 0.51, 0.37],
  reverse: 2.92,
  reverseMax: 9.7, // (Round 24) m/s (35 km/h): backing up is a crawl, not a second top speed
  spinBeta: 0.72, // (Round 24) rad: past this slide the yaw that would deepen it is damped...
  maxBeta: 1.05, // ...and the slide never goes past this (about 60 degrees): a drift, never a spin
  final: 5.56,
  eff: 0.86,
  idle: 950,
  redline: 8600,
  limiter: 8700,
  upRpm: 8250,
  downRpm: 2800,
  // Torque (N m) by rpm: the flat-plane 5.5 V8.
  torque: [[0, 260], [1000, 330], [2000, 420], [3000, 480], [4000, 540], [5000, 585], [6300, 624], [7000, 615], [8000, 580], [8600, 545], [9200, 380]],
  drag: 0.55, // aero: F = drag * v^2
  rollA: 120, // rolling resistance: A + B v
  rollB: 6,
  downforce: 0.55, // N per (m/s)^2, 40/60
  mu: 1.4, // tyre grip (dry tarmac; the ground scales it)
  gripF: 0.97, // (275 front tyres, 345 rears: a little understeer, stable flat out)
  gripR: 1.12,
  handbrakeLat: 0.6, // the rears' cornering grip with the handbrake on
  driftLoss: 0.42, // the rears' side grip lost in a drift at full throttle
  brakeG: 1.15,
  steerMax: 0.6, // rad at a standstill
  steerFade: 12, // m/s where the lock halves
  steerRate: 3.2, // input units a second (out), x1.8 back to the middle
  shiftTime: 0.13,
  nitroBoost: 1.45,
  nitroDrain: 0.22,
  nitroFill: 0.06,
  gravity: 14, // (a little more than Earth's: it lands like a car in a block world)
};

const G = 9.81;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function torqueAt(spec, rpm) {
  const t = spec.torque;
  if (rpm <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (rpm <= t[i][0]) {
      const [r0, a] = t[i - 1];
      const [r1, b] = t[i];
      return a + ((b - a) * (rpm - r0)) / (r1 - r0);
    }
  }
  return t[t.length - 1][1];
}

// A tyre's lateral force for slip angle alpha (rad), as a share of the most
// it can give: rises to a peak near 10 degrees, falls off past it (a slide).
function slipCurve(alpha) {
  return Math.sin(1.45 * Math.atan(11 * alpha));
}

export class CarSim {
  constructor(spec = CAR_SPEC) {
    this.spec = spec;
    this.L = spec.a + spec.b;
    this.u = 0;
    this.v = 0;
    this.r = 0;
    this.steer = 0; // the wheel (-1 right .. 1 left), slewed toward the input
    this.delta = 0; // the front wheels' angle (rad)
    this.gear = 1; // 1-8, -1 reverse
    this.rpm = spec.idle;
    this.shiftT = 0; // torque cut while a shift goes through
    this.shiftCool = 0;
    this.stopT = 0; // held "back" at a standstill (into reverse)
    this.nitro = 1;
    this.nitroOn = false;
    this.ax = 0; // body accelerations (smoothed): the weight transfer, the body's pitch and roll
    this.ay = 0;
    this.spin = 0; // rear wheelspin (0..)
    this.slideF = 0; // how much each axle slides (0..1): smoke, skid marks, the screech
    this.slideR = 0;
    this.throttle = 0; // as applied (after the reverse swap, the cuts)
    this.braking = 0;
    this.handbrake = false;
    this.drift = 0; // (0..1) a drift going on (see step)
    this.hbSlide = false; // (Round 24) a slide the handbrake began (see the spin-outs in step)
    this.limiterT = 0;
    this.stalled = false; // (a flooded engine: js/vehicle-car.js)
    this.onShift = null; // (up: bool) => void, a shift went through
    this.wheelSpinF = 0; // wheel angular positions (rad), for drawing
    this.wheelSpinR = 0;
  }

  get speed() {
    return Math.hypot(this.u, this.v);
  }

  get kmh() {
    return Math.abs(this.u) * 3.6;
  }

  // The body's slip angle (rad): how far the car points away from where it goes.
  get beta() {
    return Math.atan2(this.v, Math.max(Math.abs(this.u), 1));
  }

  ratio(g = this.gear) {
    const S = this.spec;
    return (g < 0 ? S.reverse : S.gears[g - 1]) * S.final;
  }

  // The engine's speed the wheels turn it at in gear g.
  wheelRpm(g = this.gear, u = this.u) {
    return ((Math.abs(u) / this.spec.wheelR) * this.ratio(g) * 60) / (2 * Math.PI);
  }

  _shift(to) {
    if (to === this.gear) return;
    const up = to > this.gear;
    this.gear = to;
    this.shiftT = this.spec.shiftTime;
    this.shiftCool = 0.45;
    this.onShift?.(up, to);
  }

  // The automatic: up near the redline (sooner on a light throttle), down
  // when the revs sag (sooner under braking), a kick-down for a full throttle.
  _gearbox(dt, throttle, brake) {
    const S = this.spec;
    this.shiftCool = Math.max(0, this.shiftCool - dt);
    if (this.gear < 1 || this.shiftCool > 0) return;
    const wr = this.wheelRpm();
    const up = throttle > 0.6 ? S.upRpm : 3000 + throttle * 6000;
    if (this.gear < S.gears.length && wr > up && this.wheelRpm(this.gear + 1) > 2300) {
      this._shift(this.gear + 1);
      return;
    }
    const down = brake > 0.2 ? 4200 : throttle > 0.85 ? 4600 : S.downRpm;
    if (this.gear > 1 && wr < down && this.wheelRpm(this.gear - 1) < S.upRpm - 900) this._shift(this.gear - 1);
  }

  // One step. ctl: { throttle 0..1 (W), brake 0..1 (S), steer -1..1 (A
  // positive), handbrake, nitro }; env: { grip (the ground's, 1 tarmac),
  // ground (wheels on it), drag (extra, water), slope (m/s^2 down the hill
  // along the car: gravity's pull) }.
  step(dt, ctl, env = {}) {
    const S = this.spec;
    const m = S.mass;
    const grounded = env.ground !== false;
    const grip = (env.grip ?? 1) * S.mu;
    // ---- Controls: W / S swap in reverse; S held at a standstill backs up.
    const fwd = clamp(ctl.throttle || 0, 0, 1);
    const back = clamp(ctl.brake || 0, 0, 1);
    if (Math.abs(this.u) < 0.8 && grounded) {
      if (this.gear >= 1 && back > 0 && fwd === 0) {
        this.stopT += dt;
        if (this.stopT > 0.22 || this.u < -0.3) {
          this.gear = -1;
          this.stopT = 0;
          this.onShift?.(false, -1);
        }
      } else if (this.gear === -1 && fwd > 0 && back === 0) {
        this.gear = 1;
        this.stopT = 0;
        this.onShift?.(true, 1);
      } else this.stopT = 0;
    } else this.stopT = 0;
    const rev = this.gear === -1;
    let throttle = rev ? back : fwd;
    let brake = rev ? fwd : back;
    // (Moving the other way than the gear: the pedal that pulls is a brake first.)
    if (!rev && this.u < -0.8 && fwd > 0) {
      brake = Math.max(brake, fwd);
      throttle = 0;
    }
    if (rev && this.u > 0.8 && back > 0) {
      brake = Math.max(brake, back);
      throttle = 0;
    }
    this.handbrake = !!ctl.handbrake;
    if (this.stalled) throttle = 0;
    // (Round 24) Reverse eases off toward its top speed (it went 70 km/h backwards).
    if (rev) throttle *= clamp((S.reverseMax - Math.max(0, -this.u)) / 2.5, 0, 1);
    // ---- Steering: speed-sensitive lock, slewed, the counter-steer assist.
    const want = clamp(ctl.steer || 0, -1, 1);
    const rate = S.steerRate * (Math.abs(want) < Math.abs(this.steer) || want * this.steer < 0 ? 1.8 : 1);
    this.steer += clamp(want - this.steer, -rate * dt, rate * dt);
    const au = Math.abs(this.u);
    const lock = S.steerMax / (1 + Math.max(0, au - 3) / S.steerFade);
    const ab0 = Math.abs(this.beta);
    // (Past about 35 degrees of slide the wheel's input fades: the assist
    // has it, so a drift held too long goes wide instead of spinning.)
    const fade = this.u > 4 && grounded ? clamp(1 - (ab0 - 0.6) * 3, 0, 1) : 1;
    let delta = this.steer * lock * fade;
    if (grounded && this.u > 4) {
      // (Toward where the car is going: catches a slide; less while the player steers.)
      const k = Math.abs(want) < 0.1 || fade < 1 ? 0.75 : this.drift > 0 ? 0.3 : 0.4;
      delta += clamp(this.beta, -0.7, 0.7) * k;
    }
    this.delta = clamp(delta, -0.65, 0.65);
    // ---- Gearbox and engine.
    if (!rev) this._gearbox(dt, throttle, brake);
    this.shiftT = Math.max(0, this.shiftT - dt);
    const ratio = this.ratio();
    const wr = this.wheelRpm();
    const launch = this.gear === 1 || rev ? S.idle + throttle * 3600 : 0;
    let target = Math.max(wr * (1 + this.spin * 0.6), launch, S.idle);
    if (!grounded) target = S.idle + throttle * (S.limiter - S.idle); // (wheels in the air: the revs flare)
    target = Math.min(target, S.limiter + 60);
    this.rpm += (target - this.rpm) * Math.min(1, dt * (this.shiftT > 0 ? 9 : 16));
    let cut = this.shiftT > 0 ? 0.15 : 1;
    if (this.rpm >= S.limiter) {
      this.limiterT = 0.06;
    }
    if (this.limiterT > 0) {
      this.limiterT -= dt;
      cut = 0;
    }
    // Nitro: on with the throttle, while the tank lasts.
    this.nitroOn = !!ctl.nitro && throttle > 0.1 && !rev && this.nitro > 0.02 && grounded;
    if (this.nitroOn) this.nitro = Math.max(0, this.nitro - S.nitroDrain * dt);
    else if (!ctl.nitro) this.nitro = Math.min(1, this.nitro + S.nitroFill * dt);
    const torque = torqueAt(S, this.rpm) * throttle * cut * (this.nitroOn ? S.nitroBoost : 1);
    let drive = ((torque * ratio * S.eff) / S.wheelR) * (rev ? -1 : 1);
    if (this.handbrake) drive = 0;
    // ---- Loads on the axles: weight, the transfer, downforce.
    const L = this.L;
    const df = S.downforce * this.u * this.u;
    let fzF = (m * G * S.b) / L - (m * this.ax * S.h) / L + df * 0.4;
    let fzR = (m * G * S.a) / L + (m * this.ax * S.h) / L + df * 0.6;
    fzF = Math.max(0.12 * m * G, fzF);
    fzR = Math.max(0.12 * m * G, fzR);
    if (!grounded) {
      fzF = 0;
      fzR = 0;
    }
    const capF = grip * S.gripF * fzF;
    const capR = grip * S.gripR * fzR;
    // ---- Longitudinal: drive (rear), brakes (ABS), the handbrake.
    const dir = this.u > 0.05 ? 1 : this.u < -0.05 ? -1 : 0;
    let fxF = 0;
    let fxR = 0;
    let bF = 0;
    let bR = 0;
    if (brake > 0 && grounded) {
      const B = brake * S.brakeG * m * G;
      bF = Math.min(B * 0.62, capF * 0.96);
      bR = Math.min(B * 0.38, capR * 0.96);
    }
    // (Off the throttle in gear: the engine holds it back a little.)
    if (throttle < 0.05 && !this.handbrake && grounded && Math.abs(this.u) > 1) bR += 420 + Math.abs(this.u) * 6;
    // Traction control with the wheel near the middle (and no handbrake): no wheelspin.
    const tc = Math.abs(this.steer) < 0.28 && !this.handbrake;
    this.spin = 0;
    let rearSlideLong = 0;
    if (Math.abs(drive) > capR * 0.97 && grounded) {
      if (tc) drive = Math.sign(drive) * capR * 0.97;
      else {
        this.spin = Math.min(3, Math.abs(drive) / Math.max(1, capR) - 0.97);
        drive = Math.sign(drive) * capR * 0.9;
        rearSlideLong = 0.9;
      }
    }
    fxR += drive;
    if (dir !== 0) {
      fxF -= dir * bF;
      fxR -= dir * bR;
    }
    if (this.handbrake && grounded && Math.abs(this.u) > 0.5) {
      fxR -= dir * capR * 0.5;
      rearSlideLong = Math.max(rearSlideLong, 0.5);
    }
    // ---- Lateral: slip angles in each tyre's frame (it works backing up too).
    const sF = Math.sin(this.delta);
    const cF = Math.cos(this.delta);
    const vyF = this.v + S.a * this.r;
    const vyR = this.v - S.b * this.r;
    const txF = this.u * cF + vyF * sF; // (the front tyre's own frame)
    const tyF = -this.u * sF + vyF * cF;
    const den = (vx) => Math.max(Math.abs(vx), 2.2);
    const alphaF = Math.atan2(-tyF, den(txF));
    const alphaR = Math.atan2(-vyR, den(this.u));
    // What is left of each tyre's grip for cornering (the friction circle).
    const latCapF = Math.sqrt(Math.max(0, capF * capF - fxF * fxF));
    let latCapR = Math.sqrt(Math.max(0, capR * capR - fxR * fxR));
    if (this.handbrake) latCapR *= S.handbrakeLat;
    if (rearSlideLong > 0) latCapR = Math.min(latCapR, capR * Math.sqrt(1 - rearSlideLong * rearSlideLong) + capR * 0.12);
    // A drift: started with the handbrake (or wheelspin with the wheel
    // turned), held with the throttle (the spinning rears give less side
    // grip the more it is on), over when the throttle comes off or the car
    // straightens: the grip comes back and the assist catches it.
    const ab = Math.abs(this.beta);
    if (grounded && au > 7 && (this.handbrake || (this.spin > 0.05 && Math.abs(this.steer) > 0.4) || (this.drift > 0.3 && ab > 0.1 && throttle > 0.25 && Math.abs(want) > 0.1))) this.drift = Math.min(1, this.drift + dt * 4); // (Round 24: held with the wheel too: let go of it and the grip comes back)
    else this.drift = Math.max(0, this.drift - dt * 2.5);
    if (this.drift > 0 && !this.handbrake) latCapR *= 1 - S.driftLoss * this.drift * throttle * clamp((0.8 - ab) / 0.3, 0, 1);
    const fyFt = latCapF * slipCurve(alphaF);
    const fyR = latCapR * slipCurve(alphaR);
    // The front tyre's forces back into the body frame.
    const fxFb = fxF * cF - fyFt * sF;
    const fyFb = fxF * sF + fyFt * cF;
    this.slideF = grounded ? clamp((Math.abs(alphaF) - 0.12) * 4, 0, 1) * clamp(au / 6, 0, 1) : 0;
    this.slideR = grounded ? clamp(Math.max((Math.abs(alphaR) - 0.11) * 4, rearSlideLong, this.spin * 0.8), 0, 1) * clamp((au + this.spin * 8) / 6, 0, 1) : 0;
    // ---- Resistance: air (and water), rolling.
    const sp = Math.hypot(this.u, this.v);
    const dragK = S.drag + (env.drag || 0);
    let fxD = -dragK * sp * this.u;
    let fyD = -dragK * sp * this.v;
    if (grounded && Math.abs(this.u) > 0.05) fxD -= Math.sign(this.u) * (S.rollA + S.rollB * Math.abs(this.u));
    // The hill: gravity's pull along the car.
    const slope = grounded ? (env.slope || 0) * m : 0;
    // ---- Integrate.
    const Fx = fxFb + fxR + fxD + slope;
    const Fy = fyFb + fyR + fyD;
    const du = Fx / m + this.v * this.r;
    const dv = Fy / m - this.u * this.r;
    const dr = grounded ? (S.a * fyFb - S.b * fyR) / S.Iz : -this.r * 0.6;
    const u0 = this.u;
    this.u += du * dt;
    this.v += dv * dt;
    this.r += dr * dt;
    // (Brakes and drag stop the car; they never push it backwards.)
    if (dir !== 0 && throttle < 0.05 && Math.sign(this.u) !== Math.sign(u0) && brake + (this.handbrake ? 1 : 0) > 0) this.u = 0;
    if (grounded && Math.abs(this.u) < 0.3 && throttle < 0.05 && Math.abs(slope) < m * 2.5) this.u *= Math.max(0, 1 - dt * 8);
    // (Round 24) No spin-outs: past spinBeta of slide the yaw that deepens it
    // fades (the car turns no further into the slide than it is going), and
    // the slide never passes maxBeta: the side speed beyond it is scrubbed.
    // A slide begun on the handbrake is the player's own (donuts, Drift
    // King's circles): it is left be until that drift is over.
    if (this.handbrake && grounded) this.hbSlide = true;
    else if (this.drift <= 0) this.hbSlide = false; // (the drift over: the wheel let go, the throttle off)
    if (grounded && this.u > 4 && !this.hbSlide) {
      const bt = this.beta;
      const over = clamp((Math.abs(bt) - S.spinBeta) / 0.3, 0, 1);
      if (over > 0 && this.r * bt < 0) this.r *= Math.max(0, 1 - dt * 9 * over);
      const vMax = Math.tan(S.maxBeta) * this.u;
      if (Math.abs(this.v) > vMax) this.v = Math.sign(this.v) * vMax;
    }
    // Slow: the tyres simply roll where they point (no slip-angle jitter).
    if (grounded && au < 3.5) {
      const w = 1 - au / 3.5;
      const rk = (this.u * Math.tan(this.delta)) / L;
      const k = Math.min(1, dt * 14 * w);
      this.r += (rk - this.r) * k;
      if (!this.handbrake) this.v -= this.v * k;
    }
    // Body accelerations (the weight transfer, the body's pitch and roll).
    const k = Math.min(1, dt * 10);
    this.ax += ((grounded ? Fx / m : 0) - this.ax) * k;
    this.ay += ((grounded ? Fy / m : 0) - this.ay) * k;
    // The wheels turning (drawn).
    const R = S.wheelR;
    this.wheelSpinF += (grounded ? txF / R : 0) * dt;
    const locked = this.handbrake && grounded;
    this.wheelSpinR += locked ? 0 : ((this.u + Math.sign(drive || 1) * this.spin * 6) / R) * dt;
    this.throttle = throttle;
    this.braking = brake;
    return this;
  }
}
