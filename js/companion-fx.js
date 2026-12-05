// (Round 23) Nori's voice and her little signs: short synthesized chirps
// and blips (WebAudio, no recorded voice: a soft triangle wave through two
// vowel formants, a quick pitch glide, a touch of vibrato), and floating
// emotes over her head (a heart, a note, "!", "?", sweat drops) and bursts of
// hearts and a poof of smoke for the game's effects.
import * as THREE from "three";

// Each sound: a list of blips { f0, f1 (Hz), d (s), at (s), v (0-1), vowel }.
const SOUNDS = {
  hi: [{ f0: 620, f1: 760, d: 0.09, at: 0, vowel: "i" }, { f0: 820, f1: 980, d: 0.13, at: 0.11, vowel: "a" }],
  chirp: [{ f0: 760, f1: 1020, d: 0.08, at: 0, vowel: "i" }],
  giggle: [0, 1, 2, 3, 4].map((i) => ({ f0: 980 - i * 45, f1: 860 - i * 45, d: 0.055, at: i * 0.085, v: 0.85, vowel: i % 2 ? "i" : "e", vib: 0.04 })),
  laugh: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ f0: 1050 - i * 40, f1: 900 - i * 50, d: 0.05, at: i * 0.075 + (i > 3 ? 0.04 : 0), v: 0.8, vowel: "a", vib: 0.05 })),
  yay: [{ f0: 700, f1: 880, d: 0.08, at: 0, vowel: "e" }, { f0: 880, f1: 1250, d: 0.2, at: 0.1, vowel: "a", vib: 0.03 }],
  eep: [{ f0: 1300, f1: 880, d: 0.12, at: 0, v: 1, vowel: "i" }],
  ouch: [{ f0: 1100, f1: 700, d: 0.09, at: 0, v: 1, vowel: "a" }, { f0: 760, f1: 620, d: 0.12, at: 0.1, v: 0.7, vowel: "u" }],
  faint: [{ f0: 900, f1: 820, d: 0.16, at: 0, vowel: "a", vib: 0.05 }, { f0: 820, f1: 380, d: 0.75, at: 0.17, vowel: "a", vib: 0.06 }],
  hmm: [{ f0: 520, f1: 600, d: 0.1, at: 0, vowel: "u" }, { f0: 600, f1: 760, d: 0.14, at: 0.12, vowel: "u" }],
  wee: [{ f0: 760, f1: 1350, d: 0.35, at: 0, vowel: "i", vib: 0.04 }],
  aww: [{ f0: 760, f1: 540, d: 0.3, at: 0, vowel: "a", vib: 0.03 }],
  hop: [{ f0: 640, f1: 900, d: 0.07, at: 0, vowel: "e" }, { f0: 900, f1: 1150, d: 0.08, at: 0.09, vowel: "i" }],
};
const VOWELS = { a: [900, 1500], e: [600, 2300], i: [420, 2700], u: [380, 1000] };
export const VOICE_KINDS = Object.keys(SOUNDS);

export class CompanionVoice {
  constructor(audio) {
    this.audio = audio;
    this.played = []; // (tests: the last sounds, newest last)
    this._last = new Map();
  }

  // A sound from `dist` blocks away (quieter, none beyond 40).
  play(kind, dist = 0) {
    const list = SOUNDS[kind];
    if (!list) return false;
    this.played.push(kind);
    if (this.played.length > 30) this.played.shift();
    const a = this.audio;
    const ctx = a?.ctx;
    if (!ctx || !(dist < 40)) return false;
    const now = ctx.currentTime;
    if (now - (this._last.get(kind) ?? -9) < 0.25) return false;
    this._last.set(kind, now);
    const gain = Math.min(1, 1.15 / (1 + Math.max(0, dist) / 7));
    const out = a.buses?.creatures || a.master;
    if (!out) return false;
    const pitch = 1; // (her own voice: a fixed register)
    for (const b of list) this._blip(ctx, out, b, now + b.at, gain * (b.v ?? 0.75), pitch);
    return true;
  }

  _blip(ctx, out, b, t, v, pitch) {
    const d = b.d;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * 0.32), t + Math.min(0.018, d * 0.3));
    env.gain.setValueAtTime(Math.max(0.0002, v * 0.32), t + d * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + d);
    env.connect(out);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(b.f0 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(b.f1 * pitch, t + d);
    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(b.f0 * pitch * 2, t);
    osc2.frequency.exponentialRampToValueAtTime(b.f1 * pitch * 2, t + d);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    if (b.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 9;
      const depth = ctx.createGain();
      depth.gain.value = b.f0 * b.vib;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + d + 0.02);
    }
    const [f1, f2] = VOWELS[b.vowel] || VOWELS.a;
    const mixIn = ctx.createGain();
    mixIn.gain.value = 1;
    osc.connect(mixIn);
    osc2.connect(g2).connect(mixIn);
    for (const [f, g] of [[f1, 1.1], [f2, 0.7]]) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = 3;
      const fg = ctx.createGain();
      fg.gain.value = g;
      mixIn.connect(bp).connect(fg).connect(env);
    }
    // (and a little of the plain tone: a soft, round sound)
    const dry = ctx.createGain();
    dry.gain.value = 0.35;
    mixIn.connect(dry).connect(env);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + d + 0.03);
    osc2.stop(t + d + 0.03);
  }
}

// ---------- Emotes ----------

const GLYPHS = {
  heart: { ch: "♥", color: "#ff5c8a", stroke: "#7a1030" },
  note: { ch: "♪", color: "#6fb6ff", stroke: "#123a66" },
  notes: { ch: "♫", color: "#9b8cff", stroke: "#2a1f6b" },
  bang: { ch: "!", color: "#ffd84a", stroke: "#6b4a00" },
  ask: { ch: "?", color: "#9fe3ff", stroke: "#124a66" },
  sweat: { ch: "💧", color: "#7fc8ff", stroke: "#1a4a77" },
  sparkle: { ch: "✦", color: "#fff3a8", stroke: "#7a6a10" },
  zzz: { ch: "z", color: "#d0d8ff", stroke: "#303a66" },
};
export const EMOTES = Object.keys(GLYPHS);
const _tex = new Map();
function glyphTexture(kind) {
  let t = _tex.get(kind);
  if (t) return t;
  const g = GLYPHS[kind] || GLYPHS.heart;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d");
  x.font = "bold 50px sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.lineWidth = 7;
  x.strokeStyle = g.stroke;
  x.strokeText(g.ch, 32, 35);
  x.fillStyle = g.color;
  x.fillText(g.ch, 32, 35);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _tex.set(kind, t);
  return t;
}

// Floating signs and bursts in the world (sprites, faded out as they rise).
export class EmoteLayer {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = [];
    this.shown = []; // (tests: the last emotes shown, newest last)
  }

  // A sign over a point: drifts up and fades (follow: a () => position it keeps over).
  emote(kind, pos, { follow = null, size = 0.5, life = 1.6, vx = 0, vy = 0.55, vz = 0 } = {}) {
    this.shown.push(kind);
    if (this.shown.length > 40) this.shown.shift();
    const mat = new THREE.SpriteMaterial({ map: glyphTexture(kind), transparent: true, depthWrite: false, fog: false });
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(size);
    s.position.copy(pos);
    s.renderOrder = 5;
    this.group.add(s);
    this.list.push({ s, t: 0, life, follow, off: new THREE.Vector3(), v: new THREE.Vector3(vx, vy, vz), size });
  }

  // A small burst of hearts (a game won, a hug).
  hearts(pos, n = 5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.emote("heart", pos, { size: 0.22 + Math.random() * 0.15, life: 0.9 + Math.random() * 0.6, vx: Math.cos(a) * 0.6, vy: 0.9 + Math.random() * 0.8, vz: Math.sin(a) * 0.6 });
    }
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      e.t += dt;
      if (e.t >= e.life) {
        this.group.remove(e.s);
        e.s.material.dispose();
        this.list.splice(i, 1);
        continue;
      }
      e.off.addScaledVector(e.v, dt);
      e.v.multiplyScalar(Math.exp(-dt * 1.2));
      if (e.follow) {
        const p = e.follow();
        if (p) e.s.position.copy(p).add(e.off);
      } else e.s.position.addScaledVector(e.v, dt);
      const k = e.t / e.life;
      // A pop in, a bob, then a fade.
      const pop = Math.min(1, e.t / 0.12);
      e.s.scale.setScalar(e.size * (0.6 + 0.4 * pop) * (1 + Math.sin(e.t * 9) * 0.04));
      e.s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    }
  }

  clear() {
    for (const e of this.list) {
      this.group.remove(e.s);
      e.s.material.dispose();
    }
    this.list.length = 0;
  }
}
