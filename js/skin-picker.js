// (Round 23) The skin picker: under the "Player skin" row of Settings >
// Gameplay, a turning preview of the chosen skin (walking on the spot,
// looking about), arrows to step through the skins, its name and a line
// about it. The choice is the "skin" setting (js/settings.js), saved the
// moment it changes like every other setting. The preview has its own small
// WebGL canvas, drawn only while it is on the screen.
import * as THREE from "three";
import { createMobModel } from "./mob-models.js";
import { skinKind } from "./player-skins.js";
import { SKINS, skinInfo, validSkin } from "./skin-list.js";

const CSS = `
.skin-picker { display: grid; grid-template-columns: 34px 1fr 34px; align-items: center; gap: 6px; margin: 6px 0 10px; }
.skin-picker canvas { width: 100%; max-width: 220px; height: 240px; justify-self: center; border-radius: 10px;
  background: radial-gradient(ellipse at 50% 85%, rgba(120, 170, 255, 0.28), rgba(20, 26, 40, 0.65) 70%); }
.skin-picker button { height: 44px; font-size: 18px; padding: 0; }
.skin-picker .skin-name { grid-column: 1 / 4; text-align: center; font-weight: bold; font-size: 16px; }
.skin-picker .skin-blurb { grid-column: 1 / 4; text-align: center; margin-top: -2px; }
.skin-picker .skin-dots { grid-column: 1 / 4; display: flex; justify-content: center; gap: 5px; flex-wrap: wrap; }
.skin-picker .skin-dots span { width: 8px; height: 8px; border-radius: 50%; background: rgba(255, 255, 255, 0.25); cursor: pointer; }
.skin-picker .skin-dots span.on { background: #7fd0ff; }
`;

// One model of a skin for the preview: the game's model, its skin texture
// on a plain lit material (the game's own shader wants the world's light).
const _mats = new Map();
function previewModel(id) {
  const kind = skinKind(id);
  const model = createMobModel(kind);
  let mat = _mats.get(kind);
  if (!mat) {
    const tex = model.meshes[0]?.material?.uniforms?.uMap?.value || null;
    mat = new THREE.MeshLambertMaterial({ map: tex });
    _mats.set(kind, mat);
  }
  for (const m of model.meshes) m.material = mat;
  return model;
}

export class SkinPicker {
  // settingsPanel: js/settings.js SettingsPanel (the "skin" setting).
  constructor(settingsPanel) {
    this.panel = settingsPanel;
    this.id = validSkin(settingsPanel.get("skin"));
    this.renderer = null;
    this.model = null;
    this.modelId = null;
    this.visible = false;
    this._raf = 0;
    this._t = 0;
    this._last = 0;
    this._build();
    settingsPanel.on("skin", (v) => this.show(v));
  }

  _build() {
    const select = document.getElementById("skin");
    const row = select?.closest(".row");
    if (!row) return;
    if (!document.getElementById("skin-picker-css")) {
      const st = document.createElement("style");
      st.id = "skin-picker-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const box = document.createElement("div");
    box.className = "skin-picker";
    box.id = "skin-picker";
    box.innerHTML = `<button class="btn secondary skin-prev" type="button" title="Previous skin">&#9664;</button><canvas width="440" height="480"></canvas><button class="btn secondary skin-next" type="button" title="Next skin">&#9654;</button><div class="skin-name"></div><div class="hint skin-blurb"></div><div class="skin-dots"></div>`;
    // (After the row's hint, if it has one.)
    const after = row.nextElementSibling?.classList.contains("hint") ? row.nextElementSibling : row;
    after.after(box);
    this.el = box;
    this.canvas = box.querySelector("canvas");
    this.nameEl = box.querySelector(".skin-name");
    this.blurbEl = box.querySelector(".skin-blurb");
    this.dots = box.querySelector(".skin-dots");
    for (const s of SKINS) {
      const d = document.createElement("span");
      d.title = s.name;
      d.addEventListener("click", () => this.choose(s.id));
      this.dots.appendChild(d);
    }
    const step = (k) => {
      const i = SKINS.findIndex((s) => s.id === this.id);
      this.choose(SKINS[(i + k + SKINS.length) % SKINS.length].id);
    };
    box.querySelector(".skin-prev").addEventListener("click", () => step(-1));
    box.querySelector(".skin-next").addEventListener("click", () => step(1));
    this._text();
    // Drawn only while on the screen (the settings page is open on its tab).
    if (typeof IntersectionObserver === "function") {
      new IntersectionObserver((es) => {
        this.visible = es.some((e) => e.isIntersecting);
        if (this.visible) this._start();
      }).observe(this.canvas);
    }
  }

  // Picks a skin (saved by the settings).
  choose(id) {
    this.panel.set("skin", validSkin(id));
  }

  show(id) {
    this.id = validSkin(id);
    this._text();
  }

  _text() {
    if (!this.el) return;
    const s = skinInfo(this.id);
    this.nameEl.textContent = s.name;
    this.blurbEl.textContent = s.blurb;
    [...this.dots.children].forEach((d, i) => d.classList.toggle("on", SKINS[i].id === this.id));
  }

  _start() {
    if (this._raf) return;
    if (!this.renderer) {
      try {
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, powerPreference: "low-power" });
      } catch {
        return; // (no second WebGL context here: the row still works)
      }
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(this.canvas.width, this.canvas.height, false);
      this.scene = new THREE.Scene();
      this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(2, 3, 4);
      this.scene.add(sun);
      const rim = new THREE.DirectionalLight(0x9fc8ff, 1.2);
      rim.position.set(-3, 2, -3);
      this.scene.add(rim);
      this.cam = new THREE.PerspectiveCamera(30, this.canvas.width / this.canvas.height, 0.1, 50);
      this.cam.position.set(0, 1.25, 5.2);
      this.cam.lookAt(0, 1.05, 0);
    }
    this._last = performance.now();
    const tick = () => {
      this._raf = 0;
      if (!this.visible) return;
      this.render();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  // One frame of the preview (also for tests: returns the skin shown).
  render() {
    if (!this.renderer) return null;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    this._t += dt;
    if (this.modelId !== this.id) {
      if (this.model) this.scene.remove(this.model.root);
      this.model = previewModel(this.id);
      this.modelId = this.id;
      this.scene.add(this.model.root);
    }
    const t = this._t;
    this.model.root.rotation.y = t * 0.9;
    this.model.animate({ walkPhase: t * 5, walk: 0.45, headPitch: Math.sin(t * 0.7) * 0.15, headYaw: Math.sin(t * 0.5) * 0.35, swing: 1, sneak: false, aim: null, kick: 0, draw: 0 });
    this.renderer.render(this.scene, this.cam);
    return this.modelId;
  }
}
