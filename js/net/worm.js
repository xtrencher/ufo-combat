// (Round 23) The giant worm online (js/worm.js). The host runs it:
//   "worm"    (host to all, ~7 a second while one is about) every worm: id,
//             seed (the same model), its head's position and motion, the
//             phase and its time, its health, the mouth, every weak point's
//             health, where it will come up, how far it has sunk. A guest's
//             copy follows the head and lays its body along the same path;
//             each machine judges its own player's swallow, the jaws, the
//             shockwaves (the colossi's rules).
//   "wormhit" (guest to host) the guest's hit on part `w` of worm `c` for
//             `a` (h: heavy; w -2: a blast at p, a its radius).
// The acid it spits goes as the colossi's globs (js/net/colossi.js), the
// creatures it swallows as the creatures' sync removes them, the craters
// as the world's edits.
const STATE_INTERVAL = 0.14;

export class WormSync {
  constructor(mp, worms) {
    this.mp = mp;
    this.net = mp.net;
    this.game = mp.game;
    this.w = worms;
    this._t = 0;
    this._had = false;
    if (!worms) return;
    worms.onGuestHit = (id, idx, amount, heavy, at) => {
      if (this.mp.active && this.net.isClient) this.net.toHost({ t: "wormhit", c: id, w: idx, a: Math.round(amount * 10) / 10, h: heavy ? 1 : 0, ...(at ? { p: at } : {}) });
    };
    this.net.on("worm", (m) => {
      if (this.net.isHost || !this.w.puppets) return;
      if ((this.game.world?.dim ?? "overworld") !== "overworld") {
        if (this.w.list.length) this.w.clear();
        return;
      }
      this.w.applyNet(m.l);
    });
    this.net.on("wormhit", (m) => {
      if (!this.net.isHost || !Number.isFinite(m.w) || !Number.isFinite(m.a)) return;
      this.w.applyGuestHit(m.c, m.w, m.a, !!m.h, m.p);
    });
  }

  start() {
    const w = this.w;
    if (!w) return;
    if (this.net.isHost) w.puppets = false;
    else {
      w.clear();
      w.puppets = true;
    }
  }

  stop() {
    const w = this.w;
    if (!w) return;
    if (w.puppets) {
      w.clear();
      w.puppets = false;
    }
  }

  update(dt) {
    const w = this.w;
    if (!w || !this.mp.active || !this.net.isHost) return;
    this._t -= dt;
    if (this._t > 0) return;
    this._t = STATE_INTERVAL;
    if (!w.list.length) {
      if (this._had) {
        this._had = false;
        this.net.broadcast({ t: "worm", l: [] });
      }
      return;
    }
    this._had = true;
    this.net.broadcast({ t: "worm", l: w.netState() });
  }
}
