// (Round 23) The radio: music while you sit in any vehicle (driving or
// riding along), off on foot. The tracks stream from assets/music/radio/
// (an <audio> element: nothing is loaded until the first one plays). It
// fades in when you get in and out when you get out, and keeps its place
// for the session (the track and where in it, sessionStorage), so getting
// back in carries on. "♪ Artist – Title" shows at the bottom of the screen
// when a track starts or changes.
//
// Keys (in a vehicle; not in space, where the solar system uses them for
// its time warp): . next track, , previous, / radio on and off. Its volume
// is Settings > Audio > Car radio (and the master volume).
//
// The music is the player's own (AI-made, theirs to use: see PROGRESS.md
// Round 23.E).

export const RADIO_TRACKS = [
  { file: "uberchxrged.mp3", artist: "UFO FM", title: "Uberchxrged" },
  { file: "sxpra-drift.mp3", artist: "UFO FM", title: "SXPRA DRIFT" },
  { file: "warzone.mp3", artist: "UFO FM", title: "WARZONE" },
  { file: "kean-dysso-bad-and-boujee.mp3", artist: "KEAN DYSSO", title: "Bad and Boujee" },
  { file: "tr4x.mp3", artist: "UFO FM", title: "TR4X" },
  { file: "rampxge.mp3", artist: "UFO FM", title: "Rampxge" },
  { file: "wicked-angel.mp3", artist: "UFO FM", title: "Wicked Angel" },
  { file: "connection.mp3", artist: "UFO FM", title: "Connection" },
];
const BASE = new URL("../assets/music/radio/", import.meta.url).href;
const KEY = "ufo.radio";
const FADE_IN = 1.2; // seconds
const FADE_OUT = 0.8;
const SWITCH = 0.25;

function store() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export class Radio {
  // game: { vehicles, audio, gameState (getter), space }
  constructor(game) {
    this.game = game;
    this.el = null;
    this.on = true;
    this.index = Math.floor(Math.random() * RADIO_TRACKS.length);
    this.times = {}; // file -> seconds into it (this session)
    this.level = 0; // the fade (0..1)
    this.want = 0;
    this.switching = null; // { dir } while fading out to change track
    this.playing = false;
    this.started = 0; // tracks started (tests)
    this.error = "";
    this.nowText = "";
    this._load();
    this._label = null;
    this._labelT = 0;
    this._saveT = 0;
    this._key = (e) => this._onKey(e);
    window.addEventListener("keydown", this._key);
  }

  get track() {
    return RADIO_TRACKS[this.index];
  }

  // The track's line: "♪ Artist – Title".
  static label(t) {
    return t.artist ? `♪ ${t.artist} – ${t.title}` : `♪ ${t.title}`;
  }

  _load() {
    try {
      const s = JSON.parse(store()?.getItem(KEY) || "null");
      if (s && typeof s === "object") {
        if (Number.isInteger(s.i) && s.i >= 0 && s.i < RADIO_TRACKS.length) this.index = s.i;
        if (typeof s.on === "boolean") this.on = s.on;
        if (s.t && typeof s.t === "object") for (const [k, v] of Object.entries(s.t)) if (Number.isFinite(v)) this.times[k] = v;
      }
    } catch {}
  }

  _save() {
    if (this.el && this.track) this.times[this.track.file] = this.el.currentTime || 0;
    try {
      store()?.setItem(KEY, JSON.stringify({ i: this.index, on: this.on, t: this.times }));
    } catch {}
  }

  // The <audio> element (made on first use).
  _element() {
    if (this.el) return this.el;
    const el = new Audio();
    el.preload = "none";
    el.crossOrigin = "anonymous";
    el.volume = 0;
    el.addEventListener("ended", () => {
      this.times[this.track.file] = 0;
      this.next(1, true);
    });
    el.addEventListener("error", () => {
      this.error = `Can't play ${this.track?.file}`;
    });
    this.el = el;
    return el;
  }

  // Is the player in a vehicle (and somewhere the radio plays)?
  get inVehicle() {
    const g = this.game;
    if (!g.vehicles?.active) return false;
    if (g.space?.solar?.active || g.space?.view) return false;
    return g.gameState === undefined || g.gameState === "playing" || g.gameState === "paused" || g.gameState === "inventory";
  }

  _volume() {
    const v = this.game.audio?.volumes || {};
    const master = Number.isFinite(v.master) ? v.master : 0.3;
    const radio = Number.isFinite(v.radio) ? v.radio : 1;
    // (The master slider's 15-30% is the game's normal: the radio sits under the sounds.)
    return Math.max(0, Math.min(1, radio * Math.min(1, master * 2.6) * 0.75));
  }

  // Starts (or carries on with) the current track.
  _play(fromStart = false) {
    const el = this._element();
    const t = this.track;
    const src = BASE + t.file;
    if (el.dataset.file !== t.file) {
      el.dataset.file = t.file;
      el.src = src;
      const at = fromStart ? 0 : this.times[t.file] || 0;
      if (at > 0) {
        const seek = () => {
          try {
            el.currentTime = at;
          } catch {}
        };
        if (el.readyState >= 1) seek();
        else el.addEventListener("loadedmetadata", seek, { once: true });
      }
      this.started++;
      this._show(Radio.label(t));
    }
    this.playing = true;
    const p = el.play();
    if (p?.catch) {
      p.catch((e) => {
        // (No click or key yet: the browser waits for one. The next frame tries again.)
        this.playing = false;
        this.error = String(e?.name || e);
      });
    }
  }

  _pause() {
    if (!this.el) return;
    this.el.pause();
    this.playing = false;
    this._save();
  }

  // Next (dir 1) or previous (-1) track.
  next(dir = 1, auto = false) {
    if (this.el && this.track) this.times[this.track.file] = this.el.currentTime || 0;
    this.index = (this.index + dir + RADIO_TRACKS.length) % RADIO_TRACKS.length;
    const t = this.track;
    this.times[t.file] = 0;
    if (!this.on) this.on = true;
    if (this.el) this.el.dataset.file = "";
    if (this.inVehicle) {
      // A short dip, then the new one (from its start).
      if (this.el && !auto && this.level > 0.05) this.switching = { t: SWITCH };
      else this._play(true);
    } else this._show(Radio.label(t));
    this._save();
  }

  toggle(force) {
    this.on = force ?? !this.on;
    this._show(this.on ? Radio.label(this.track) : "♪ Radio off");
    if (this.on && this.inVehicle) this._play();
    this._save();
  }

  _onKey(e) {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code !== "Period" && e.code !== "Comma" && e.code !== "Slash") return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    const g = this.game;
    if (g.gameState !== undefined && g.gameState !== "playing") return;
    if (!this.inVehicle) return;
    e.preventDefault();
    if (e.code === "Slash") this.toggle();
    else this.next(e.code === "Period" ? 1 : -1);
  }

  // Every frame: the fades, in or out of a vehicle.
  update(dt) {
    const inside = this.inVehicle && this.on;
    // (Getting in: what's on, once more.)
    if (inside && !this._inside) {
      this._retryT = 0; // (straight away, not after the last try's wait)
      if (this.el?.dataset.file === this.track.file) this._show(Radio.label(this.track));
    }
    this._inside = inside;
    this.want = inside ? 1 : 0;
    if (this.switching) {
      this.switching.t -= dt;
      this.level = Math.max(0, this.level - dt / SWITCH);
      if (this.switching.t <= 0) {
        this.switching = null;
        if (inside) this._play(true);
      }
    } else if (inside) {
      if (!this.playing || this.el?.paused) {
        this._retryT = (this._retryT ?? 0) - dt;
        if (this._retryT <= 0) {
          this._retryT = 1;
          this._play();
        }
      }
      this.level = Math.min(1, this.level + dt / FADE_IN);
    } else if (this.level > 0) {
      this.level = Math.max(0, this.level - dt / FADE_OUT);
      if (this.level === 0) this._pause();
    } else if (this.playing) this._pause();
    if (this.el) {
      const v = this._volume() * this.level * this.level;
      if (Math.abs(this.el.volume - v) > 0.002) this.el.volume = v;
    }
    // (Its place, now and then: a reload in the same tab carries on.)
    this._saveT -= dt;
    if (this._saveT <= 0 && this.playing) {
      this._saveT = 3;
      this._save();
    }
    this._labelUpdate(dt);
  }

  // ---------- The now-playing line ----------

  _show(text) {
    this.nowText = text;
    const el = this._labelEl();
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    this._labelT = 4;
  }

  _labelEl() {
    if (this._label) return this._label;
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.id = "radio-now";
    document.body.appendChild(el);
    if (!document.getElementById("radio-style")) {
      const st = document.createElement("style");
      st.id = "radio-style";
      st.textContent = `#radio-now{position:fixed;left:50%;bottom:94px;transform:translate(-50%,8px);padding:6px 14px;border-radius:16px;background:rgba(8,10,16,.62);color:#f4f1ff;font:600 15px/1.2 system-ui,sans-serif;letter-spacing:.02em;pointer-events:none;opacity:0;transition:opacity .5s,transform .5s;z-index:40;white-space:nowrap;text-shadow:0 1px 2px #000}#radio-now.show{opacity:1;transform:translate(-50%,0)}body.hud-off #radio-now{display:none}`;
      document.head.appendChild(st);
    }
    this._label = el;
    return el;
  }

  _labelUpdate(dt) {
    if (this._labelT <= 0) return;
    this._labelT -= dt;
    if (this._labelT <= 0) this._label?.classList.remove("show");
  }

  dispose() {
    window.removeEventListener("keydown", this._key);
    this._pause();
    this._label?.remove();
  }
}
