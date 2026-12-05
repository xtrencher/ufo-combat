// (Round 23) Nori online (js/companion.js). The host runs her: she is one of
// its creatures (net/entities.js sends where she is, her health, her faint),
// and this module sends the rest a few times a second: her mood, her pose,
// her face, the gesture she makes, the vehicle and seat she rides in (her
// seat comes from the host's seats table, net/seats.js: the one after the
// players'), who carries her, what she looks at. Each guest places her from
// those itself (in a seat of its own copy of the vehicle, on the back of its
// own drawing of the carrier). Her voice and her signs go as events. A
// guest's H (or right click) on her, and a Creative guest's call-in, are
// asked of the host.
// Messages (older peers have no handler and ignore them):
//   "cmp"  { id, s, p, f, g, gs, n, se, c, l }   her state (host, ~8 a second; 1 a second when she is not about)
//   "cmpe" { k: "v" | "e" | "h", a }             her voice, an emote, a burst of hearts (host)
//   "cmpi" { w: "use" | "summon" }               a guest's interaction (to the host)
import { HOST_PID } from "./session.js";

const RATE = 0.125;
const IDLE_RATE = 1;

export class CompanionSync {
  constructor(mp, companion) {
    this.mp = mp;
    this.net = mp.net;
    this.c = companion;
    this.t = 0;
    this.idle = 0;
    this._last = "";
    companion.sync = this;
    const on = (t, fn) => this.net.on(t, (m, from) => {
      if (m && typeof m === "object") fn(m, from);
    });
    on("cmp", (m, from) => {
      if (from !== HOST_PID || this.net.isHost) return;
      this.c.net = m;
    });
    on("cmpe", (m, from) => {
      if (from !== HOST_PID || this.net.isHost) return;
      this.c.onNetEvent(String(m.k), m.a);
    });
    on("cmpi", (m, from) => {
      if (!this.net.isHost || !from) return;
      if (m.w === "use") this.c.interact(from);
      else if (m.w === "summon") {
        const r = this.mp.players.get(from);
        if (r?.creative && !r.dead) this.c.summon(from);
      }
    });
  }

  start() {
    this.t = 0;
    this._last = "";
    if (!this.net.isHost) {
      // (A guest: the host's Nori, not this page's own.)
      this.c._removeMob?.();
      this.c.net = null;
    }
  }

  stop() {
    // (Offline again: a guest's copy went with the host's creatures.)
    this.c.net = null;
    if (this.c.m?.net) this.c.m = null;
  }

  update(dt) {
    if (!this.net.isHost) return;
    this.idle += dt;
    if ((this.t -= dt) > 0) return;
    this.t = RATE;
    const st = this.c.netState();
    const key = JSON.stringify(st);
    // (Unchanged: once a second.)
    if (key === this._last && this.idle < IDLE_RATE) return;
    this._last = key;
    this.idle = 0;
    this.net.broadcast({ t: "cmp", ...st });
  }

  playerJoined() {
    this._last = "";
  }

  // The host: her voice or a sign, for the guests.
  event(k, a) {
    if (!this.mp.active || !this.net.isHost) return;
    this.net.broadcast({ t: "cmpe", k, a });
  }

  // A guest: asks the host.
  ask(w) {
    if (!this.mp.active || this.net.isHost) return;
    this.net.toHost({ t: "cmpi", w });
  }
}
