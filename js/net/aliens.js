// (Round 23) The new alien races online (js/alien-races.js). The races are
// mobs, so the mobs' own sync carries them (kind, position, the "charged"
// flag a Seer's sight line and a Brute's wind-up are drawn from). What the
// mobs' sync does not carry are the races' own shots, which the host's AI
// fires:
//   "alfx" (host to all) a batch of the shots since the last: ["l", ...] a
//          Saurian's plasma lob (its start and velocity: every machine flies
//          it, the host's blast is the one that hurts, synced as any blast),
//          ["o", ..., ref] a Jelly's homing orb and the ref of whom it hunts
//          (each machine judges its own player's hit, as the lasers do).
// An older peer has no handler and ignores them.
export class AlienSync {
  constructor(mp, fx) {
    this.mp = mp;
    this.net = mp.net;
    this.fx = fx;
    this._ev = [];
    this._t = 0;
    if (!fx) return;
    fx.onSend = (e) => {
      if (this.mp.active && this.net.isHost && this._ev.length < 60) this._ev.push(e);
    };
    fx.refOf = (o) => (o && this.mp.refOf ? this.mp.refOf(o) : 0) || 0;
    fx.resolve = (ref) => {
      const o = this.mp.resolveRef ? this.mp.resolveRef(ref) : null;
      if (!o) return null;
      // (A player's ref resolves to the local player or a remote avatar.)
      if (o.pos || o.getEyePosition || o.position) return o;
      return null;
    };
    this.net.on("alfx", (m) => {
      if (this.net.isHost || !Array.isArray(m.e)) return;
      for (const e of m.e.slice(0, 40)) this.fx.applyEvent(e);
    });
  }

  start() {}

  stop() {
    this._ev.length = 0;
  }

  update(dt) {
    if (!this.fx || !this.mp.active || !this.net.isHost) {
      this._ev.length = 0;
      return;
    }
    this._t -= dt;
    if (this._t > 0 || !this._ev.length) return;
    this._t = 0.1;
    this.net.broadcast({ t: "alfx", e: this._ev.splice(0, 40) });
  }
}
