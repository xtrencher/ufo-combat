// (Round 23) The camera views made easy to find and to use:
//   - P, an ordinary key that works on every keyboard, changes the view
//     like F5 (F5 is a brightness or media key on many laptops, and a
//     browser may reload the page with it): on foot first person / third
//     person behind / in front; in a vehicle its own views (a jet's chase /
//     cockpit, a helicopter's chase / gunner / cockpit, a UFO's chase /
//     cockpit / far / belly, a tank's chase / sight, a passenger's chase /
//     pilot's view / seat). (P is free: the radio has Comma, Period, Slash.)
//   - the vehicles' panels and info pages say "P / F5" wherever they said F5;
//   - a hint on the screen the first few times one gets into a vehicle
//     (and once on foot), naming the views;
//   - the skins (js/player-skins.js): the setting is applied to the
//     player's body, and the picker with its preview (js/skin-picker.js);
//   - a vehicle with an open seat (riderSeat()) shows the player sitting in it;
//   - the cockpits' interiors are hidden once their view is left
//     (js/cockpit.js, js/ufo-cockpit.js tick after the vehicles' update).
import { SkinPicker } from "./skin-picker.js";
import { validSkin } from "./skin-list.js";
import { tickCockpits } from "./cockpit.js";
import { tickUfoCockpits } from "./ufo-cockpit.js";
import { loadJSON, saveJSON } from "./storage.js";
import { seatedPose, unseat } from "./avatar-poses.js";

export const CAMERA_KEY = "KeyP";
export const CAMERA_KEY_NAME = "P";

// Whether a keydown is the camera key (not typed into a field, no Ctrl/Alt).
export function isCameraKey(e) {
  if (e.code !== CAMERA_KEY || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target;
  return !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable));
}

// "F5" in a help text or a key column, as "P / F5".
export function withCameraKey(text) {
  if (typeof text !== "string" || text.includes(`${CAMERA_KEY_NAME} / F5`)) return text;
  return text.replace(/\bF5\b/g, `${CAMERA_KEY_NAME} / F5`);
}

// The on-foot views' names.
export const FOOT_VIEWS = { first: "first person", behind: "third person (behind)", front: "third person (in front, facing you)" };

const HINT_CSS = `
#cam-hint { position: fixed; left: 50%; top: 63%; transform: translateX(-50%); z-index: 30; pointer-events: none;
  padding: 9px 16px; border-radius: 10px; background: rgba(12, 16, 24, 0.72); color: #e8f2ff; font: 15px/1.35 system-ui, sans-serif;
  text-align: center; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35); transition: opacity 0.5s; opacity: 0; max-width: min(92vw, 560px); }
#cam-hint.on { opacity: 1; }
#cam-hint kbd { display: inline-block; min-width: 1.4em; padding: 1px 6px; margin: 0 2px; border-radius: 5px; background: #e8f2ff; color: #101820; font: bold 14px/1.3 system-ui, sans-serif; }
#cam-hint small { opacity: 0.75; }
body.hud-off #cam-hint { display: none; }
`;

// How many times each hint has been shown (saved: the first few times only).
const HINTS_KEY = "camHints";
const HINT_TIMES = 4;

export class ViewHint {
  constructor() {
    this.counts = loadJSON(HINTS_KEY, null) || {};
    this.el = null;
    this._timer = 0;
    this.last = "";
  }

  _ensure() {
    if (this.el) return this.el;
    if (!document.getElementById("cam-hint-css")) {
      const st = document.createElement("style");
      st.id = "cam-hint-css";
      st.textContent = HINT_CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement("div");
    this.el.id = "cam-hint";
    document.body.appendChild(this.el);
    return this.el;
  }

  // Shows `html` for `seconds` (the first HINT_TIMES times for `key`; force: always).
  show(key, html, seconds = 7, force = false) {
    const n = this.counts[key] | 0;
    if (!force && n >= HINT_TIMES) return false;
    this.counts[key] = n + 1;
    try {
      saveJSON(HINTS_KEY, this.counts);
    } catch {}
    const el = this._ensure();
    el.innerHTML = html;
    el.classList.add("on");
    this.last = el.textContent;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => el.classList.remove("on"), seconds * 1000);
    return true;
  }

  hide() {
    clearTimeout(this._timer);
    this.el?.classList.remove("on");
  }

  // Getting into a vehicle (as its pilot or a passenger): its views.
  vehicle(v, seat = 0, passengerCams = ["chase", "pilot's view", "seat"]) {
    const modes = seat > 0 ? passengerCams : v.cameraModes || ["chase"];
    if (modes.length < 2) return false;
    const list = modes.map((m) => `<b>${m}</b>`).join(" · ");
    const cockpit = modes.includes("cockpit") ? "<br><small>The cockpit: first person, with the instruments and the HUD</small>" : "";
    return this.show(`v:${v.type}`, `<kbd>${CAMERA_KEY_NAME}</kbd> (or <kbd>F5</kbd>) changes the view: ${list}${cockpit}`);
  }

  // On foot (once in a while, early in a game).
  foot() {
    return this.show("foot", `<kbd>${CAMERA_KEY_NAME}</kbd> (or <kbd>F5</kbd>): third-person view <small>(behind you, in front, back to first person)</small>`, 6);
  }
}

// Wires the views into the game (main.js, after the vehicles' hooks are set).
export function installCameraViews({ player, vehicles, avatar, settingsPanel, getState = () => "playing" }) {
  // The skin: on the body, in the state sent online (player.skin), the picker.
  settingsPanel.on("skin", (v) => {
    player.skin = validSkin(v);
    avatar.setSkin(player.skin);
  });
  const picker = new SkinPicker(settingsPanel);
  const hint = new ViewHint();
  // The cockpits' interiors are hidden when their view was not drawn.
  const update = vehicles.update.bind(vehicles);
  let footT = 0;
  vehicles.update = (dt) => {
    update(dt);
    tickCockpits();
    tickUfoCockpits();
    // The on-foot hint, a few seconds into a game.
    if (footT >= 0 && getState() === "playing" && !vehicles.active) {
      footT += dt;
      if (footT > 5) {
        footT = -1;
        hint.foot();
      }
    }
  };
  // A vehicle with an open seat (`riderSeat(seat)`: { x, y, z, yaw } or
  // null): the player's body sits in it, in its skin, unless the view is
  // from the player's own eyes.
  const avUpdate = avatar.update.bind(avatar);
  let rideT = 0;
  avatar.update = (dt, pl, light, opts) => {
    const v = vehicles.active;
    const mode = v?.cameraModes?.[v.cameraMode] || "";
    const seat = v && !/cockpit|sight|gunner|scope/.test(mode) ? v.riderSeat?.(vehicles.seat | 0) : null;
    avUpdate(dt, pl, light, seat ? { ...opts, visible: !pl.dead } : opts);
    if (seat && avatar.root.visible) seatedPose(avatar, seat, (rideT += dt));
    else unseat(avatar); // (Round 24: upright and full size again)
  };
  const onEnter = vehicles.onEnter;
  vehicles.onEnter = (v) => {
    onEnter?.(v);
    hint.vehicle(v, vehicles.seat | 0);
  };
  return { picker, hint };
}
