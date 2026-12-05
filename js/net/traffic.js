// (Round 23) The air traffic online (js/air-traffic.js): the host flies it
// (its spawns see every player, the wingmen join any of them) and each guest
// draws the host's aircraft near them, as the enemy fighters are drawn
// (js/net/entities.js): a fast "ts" a few times a second with the state of
// every aircraft within TRAFFIC_RANGE of that guest (its type, paint and
// role in each: a guest that missed one, or cleared its own on a trip to
// another dimension, makes it again from the next), "trem" when one goes
// (and a puppet not heard of for STALE seconds goes too). A guest's own
// spawning is off while the session lasts; the puppets are interpolated
// (js/net/interp.js) a little in the past.
import { Interp } from "./interp.js";

export const TRAFFIC_RANGE = 3000; // blocks from a guest within which they get an aircraft
const RATE = 6; // states a second
const KEEP = 1.15; // (hysteresis: an aircraft already sent is kept a little farther)
const STALE = 3; // s without a state: a guest's puppet goes

export class TrafficSync {
  constructor(mp) {
    this.mp = mp;
    this.game = mp.game;
    this.net = mp.net;
    this.known = new Map(); // (host) pid -> Set of ids the guest has
    this._t = 0;
    const net = this.net;
    net.on("trem", (m) => this._onRem(m));
    net.on("ts", (m) => this._onState(m));
  }

  get traffic() {
    return this.game.airTraffic;
  }

  start() {
    const T = this.traffic;
    if (!T) return;
    if (this.net.isHost) {
      T.targets = () => this.mp.entities.targets();
      T.puppets = false;
    } else {
      T.clear();
      T.puppets = true;
    }
  }

  stop() {
    const T = this.traffic;
    if (!T) return;
    T.targets = null;
    if (T.puppets) T.clear();
    T.puppets = false;
    this.known.clear();
  }

  playerLeft(p) {
    this.known.delete(p.pid);
  }

  update(dt) {
    const T = this.traffic;
    if (!this.mp.active || !T) return;
    if (!this.net.isHost) {
      // (A guest: puppets the host stopped telling about go.)
      const now = this.net.time;
      for (const p of [...T.planes]) if (p.puppet && now - (p.heard ?? now) > STALE) T.remove(p);
      return;
    }
    this._t -= dt;
    if (this._t > 0) return;
    this._t = 1 / RATE;
    const ts = Math.round(this.net.time * 1000) / 1000;
    for (const [pid, link] of this.net.links) {
      if (!link.ready) continue;
      const who = this.mp.entities.proxy(pid);
      const at = who && !who.dead ? (who.vehicle ? who.vehicle.pos : who.position) : null;
      const had = this.known.get(pid) || new Set();
      const states = [];
      const now = new Set();
      for (const p of T.planes) {
        const d = at ? p.pos.distanceTo(at) : Infinity;
        if (d > TRAFFIC_RANGE * (had.has(p.id) ? KEEP : 1)) continue;
        now.add(p.id);
        const s = p.netState();
        s.push(p.type, p.paint, p.role);
        states.push(s);
      }
      const rem = [...had].filter((id) => !now.has(id));
      this.known.set(pid, now);
      if (rem.length) this.net.send(pid, { t: "trem", r: rem });
      if (states.length) this.net.send(pid, { t: "ts", ts, s: states }, { fast: true });
    }
  }

  // ---------- A guest ----------

  _onRem(m) {
    const T = this.traffic;
    if (!T || this.net.isHost || !Array.isArray(m.r)) return;
    for (const id of m.r) {
      const p = T.byId(id);
      if (p) T.remove(p);
    }
  }

  _onState(m) {
    const T = this.traffic;
    if (!T || !T.puppets || this.net.isHost || !Array.isArray(m.s) || !Number.isFinite(m.ts)) return;
    const now = this.net.time;
    for (const s of m.s) {
      if (!Array.isArray(s) || s.length < 15 || !s.slice(0, 12).every(Number.isFinite)) continue;
      let p = T.byId(s[0]);
      if (!p) {
        p = T.puppet(s[0], String(s[12]), String(s[13]), String(s[14]));
        p.interp = new Interp({ angles: [], quats: ["q"], snap: 200 });
        p.netStep = (dt) => this._drive(p, dt);
      }
      p.heard = now;
      // (The velocity, for extrapolating a late state: along the nose at its speed.)
      const [qx, qy, qz, qw] = [s[4], s[5], s[6], s[7]];
      const fx = -2 * (qx * qz + qw * qy);
      const fy = -2 * (qy * qz - qw * qx);
      const fz = -(1 - 2 * (qx * qx + qy * qy));
      p.interp.push({ ts: m.ts, p: [s[1], s[2], s[3]], q: [qx, qy, qz, qw], v: [fx * s[8], fy * s[8], fz * s[8]], sp: s[8], g: s[9], th: s[10], og: s[11] }, now);
    }
  }

  _drive(p, dt) {
    const st = p.interp.sample(this.net.time);
    if (!st) return;
    p.netOk = true;
    p.pos.fromArray(st.p);
    p.q.set(st.q[0], st.q[1], st.q[2], st.q[3]);
    p.speed = st.sp;
    p.gear = st.g;
    p.throttle = st.th;
    p.onGround = st.og > 0.5;
    p.age += dt;
  }
}
