import { WORLD_HEIGHT } from "./constants.js";
import * as THREE from "three";
import { World, SEA_LEVEL } from "./world.js";
import { Player, MAX_HEALTH, MAX_AIR } from "./player.js";
import { boxInSolid } from "./physics.js"; // (Round 17: a reload's stuck test)
import { UI, isMobileDevice, MODE_HINTS } from "./ui.js";
import { BLOCK, BLOCK_INFO, IS_WET } from "./blocks.js";
import { Audio } from "./audio.js";
import { Sky, DAY_LENGTH, dayLength } from "./sky.js";
import { loadEdits, saveEdits, loadSettings, saveSettings, setActiveSeed, setStorageFullHandler, loadPlayer, savePlayer, loadBootRecord, saveBootRecord, loadJSON, saveJSON, hasSavedWorld, hasSavedEdits, lastEditsBytes, loadWorldRecord, saveWorldRecord } from "./storage.js";
import { EffectsSystem } from "./effects.js";
import { PostFX } from "./postfx.js";
import { PRESETS, PRESET_ORDER, DEFAULT_PRESET, applyPreset, normalizePreset, lowerPreset, resolvePreset, GFX_OPTIONS } from "./graphics.js";
import { farViewOf } from "./graphics.js"; // (Round 17: the far view)
import { AutoTune } from "./autotune.js";
import { normalizeSettings, DEFAULT_SETTINGS, SCHEMA, SettingsPanel, AUDIO_CATEGORIES, DIFFICULTY_DAMAGE, formatHours } from "./settings.js";
import { PlayerAvatar } from "./player-avatar.js";
import { BIOME_NAMES } from "./biomes.js";
import { worldUniforms } from "./shaders.js";
import { Inventory, HOTBAR_SIZE, makeStack, encodeStack } from "./inventory.js";
import { itemInfo, SURVIVAL_LOADOUT, CREATIVE_LOADOUT, ITEM, MOD_ITEMS, canHarvest } from "./items.js";
const ITEM_GOLDEN_APPLE = ITEM.GOLDEN_APPLE;
import { IconCache } from "./slot-view.js";
import { Hud, debugFacing } from "./hud.js";
import { InventoryScreen } from "./inventory-ui.js";
import { Furnaces } from "./furnace.js";
import { BrewingStands, PotionThrows } from "./brewing.js";
import { BrewingSync } from "./net/brewing.js";
import { armorLevel, thornsDamage, isEnchanted } from "./enchant.js";
import { ItemEntities } from "./entities.js";
import { HeldItem } from "./held-item.js";
import { Interaction } from "./interaction.js";
import { MobManager, specOf } from "./mobs.js";
import { TradeScreen } from "./trading.js";
import { isUnderwater, surfaceHeight } from "./water.js";
import { FallingBlocks } from "./falling.js";
import { Signs, SignSync } from "./signs.js";
import { DecorSim } from "./decor-sim.js";
import { WaterSim } from "./watersim.js";
import { NatureSim } from "./nature-sim.js";
import { Weather } from "./weather.js";
import { WeatherFx } from "./weather-fx.js";
import { WeatherSync } from "./net/weather.js";
import { Spawners } from "./structures.js";
import { RedstoneSim } from "./redstone-sim.js";
import { Gadgets, GadgetSync } from "./gadgets.js"; // (Round 12)
import { IS_STORAGE } from "./chests.js";
import { WeaponSystem, RAIL_DAMAGE_UFO, RAIL_CHARGE } from "./weapons.js";
import { LaserBolts, sweptBox } from "./lasers.js";
import { BulletHoles } from "./decals.js";
import { GRENADE_RADIUS, explosionScale, effectsQuality } from "./effects.js";
import { LodSystem } from "./lod.js";
import { DistantStructures } from "./distant.js";
import { GrassField } from "./grass.js";
import { UnderwaterMotes } from "./motes.js";
import { MenuScreens, MenuFlyover, MenuPerf, renderControls, MENU_TIPS, SURVIVAL_TIPS } from "./menu.js";
import { MouseChord, Binoculars } from "./binoculars.js";
import { Mods } from "./mods.js";
import { VehicleManager } from "./vehicles.js";
import "./vehicle-ufo.js";
import { JET_TYPES } from "./vehicle-jet.js";
import { Radar } from "./radar.js";
import { FighterHud } from "./fighter-hud.js";
import { voice } from "./voice.js";
import { EnemyJetManager } from "./enemy-jets.js";
import { AirportManager } from "./airports.js";
import { AirTraffic } from "./air-traffic.js"; // (Round 23)
import { SquadDirector } from "./enemy-squads.js"; // (Round 23)
import { Progress, MISSIONS, ACT_NAMES, rollLoot, rollArmorDrop, alienColour } from "./progression.js";
import { MissionDirector } from "./missions.js";
import { airRules } from "./mission-air.js"; // (Round 24: the Aces missions' rules for the jets)
import { MissionBoard } from "./mission-board.js"; // (Round 16: the mission board replaces the classified run)
import { renderBoard, trackerHtml } from "./mission-ui.js";
import { installGround } from "./tanks.js"; // (Round 13: tanks, AA vehicles, missile launchers)
import { installHelis, heliMissionId } from "./helis.js"; // (Round 14: the helicopters, the aliens' gunships)
import { installCars } from "./cars.js"; // (Round 23: the Corvette, parked cars, the radio)
import { SupplyCrates } from "./crates.js";
import { NukeSystem } from "./nuke.js";
import { HackSystem } from "./hacks.js"; // (Round 15)
import { HacksUI } from "./hacks-ui.js";
import { UfoManager } from "./ufos.js";
import { UFO_DESIGNS, UFO_DESIGN_NAMES, createUfoModel } from "./ufo-models.js";
import { createJetModel } from "./jet-model.js";
import { createB2Model } from "./b2-model.js";
import { createSR71Model } from "./sr71-model.js"; // (Round 16)
import { TractorBeam } from "./tractor-beam.js";
import { Stats, formatPlayTime } from "./stats.js";
import { DEATH_MESSAGES, isPlayerCause, boltCause, pilotCause, baseCause, BYPASSES_ARMOR } from "./damage.js";
import { FullscreenControl } from "./fullscreen.js";
import { NetSession, normalizeRoomCode } from "./net/session.js";
import { bootJoin, inviteUrl, hideBootJoin } from "./net/boot-join.js";
import { Multiplayer } from "./net/multiplayer.js";
import { roomMode, playerModeOf } from "./net/rules.js";
import { setWorldType, worldType, isVanilla, vanillaRules, missionsLayer, terrainGenOf, terrainGen, terrainOptions, normalizeWorldType, newWorldType, worldLabel, WORLD_TYPE_NAMES } from "./worldtype.js";
import { goUrl, takeGo } from "./menu-go.js";
import { XpOrbs, killXp, rollXp, wholeXp, deathXp, resetXp } from "./xp.js";
import { Sleep } from "./sleep.js";
import { oreXp, protectedDamage, nightVisionFactor } from "./survival.js";
import { LIB } from "./content/base.js";
import { shieldRaised, shieldInOffhand } from "./content/items-vanilla.js";
import { DimensionManager, loadDimensionEdits, savedDimension, END_PLATFORM } from "./dimensions.js";
import { UfoInterior } from "./ufo-interior.js"; // (Round 23: swallowed by a UFO)
import { DIMS, scaleBetween } from "./dim-registry.js"; // (Round 18: the teleports)
import { NetherPortals } from "./portal.js";
import { NetherAtmosphere } from "./nether-fx.js";
import { EndGame } from "./dragon.js";
import { SpaceSystem } from "./space.js"; // (Round 15: the rocket, orbit, the Moon and Mars)
import { Transport } from "./boats.js"; // (Round 12: boats and minecarts)
import { TransportSync } from "./net/transport.js";
import { GroundSync } from "./net/ground.js"; // (Round 13)
import { HeliSync } from "./net/heli.js"; // (Round 14)
import { CanyonRun, canyonParams, menuUrl } from "./canyon.js"; // (Round 15: the canyon run)
import { installCanyonMenu } from "./menu-canyon.js";
import { WorldLock } from "./world-lock.js"; // (Round 17: one tab per world)
import { StorageUI } from "./storage-ui.js"; // (Round 20: a full storage's warning, the saved worlds)
import { ColossusManager, colossusAimTargets } from "./colossi.js"; // (Round 21: the giant horror creatures)
import { ColossusSync } from "./net/colossi.js"; // (Round 21)
import { installCompanion } from "./companion.js"; // (Round 23: Nori)
import { CompanionSync } from "./net/companion.js"; // (Round 23)
import { installCameraViews, isCameraKey, FOOT_VIEWS } from "./camera-views.js"; // (Round 23: P for the views, cockpits, skins)
import { bindAlienRaces, ALIEN_RACES, ALIEN_RACE_LIST, spawnAlien, pickAlienRace } from "./alien-races.js"; // (Round 23: the alien races' registry)
import { AlienSync } from "./net/aliens.js"; // (Round 23)
import { WormManager, wormAimTargets } from "./worm.js"; // (Round 23: the giant worm)
import { WormSync } from "./net/worm.js"; // (Round 23)

// ---------- Seed ----------
// ?seed=N opens that world. Without it, the last world played is loaded
// (the main menu offers to continue it); on a first visit, a random one.
function parseSeedFromURL() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("seed");
  if (raw !== null && raw !== "" && !Number.isNaN(Number(raw))) {
    return Math.abs(Math.floor(Number(raw))) >>> 0;
  }
  const last = loadJSON("last");
  if (last && Number.isInteger(last.seed) && last.seed >= 0) return last.seed >>> 0;
  return randomSeed();
}

function randomSeed() {
  return Math.floor(Math.random() * 2147483647) >>> 0;
}

// ---------- Startup ----------
// index.html shows a loading message until the game has started, and any
// error before that (see __ufoBoot there).
function bootDone() {
  window.__ufoBoot?.done();
}
function bootFail(title, help, detail) {
  window.__ufoBoot?.fail(title, help, detail);
}

// ---------- Mobile guard ----------
if (isMobileDevice()) {
  bootDone();
  document.getElementById("mobile-block").classList.remove("hidden");
  throw new Error("UFO COMBAT: mobile device detected, game not started.");
}

// ---------- Multiplayer: joining ----------
// ?join=CODE (an invite link, or the Join screen): connect to the host before
// anything is built, since its welcome carries the world's seed. A guest's
// session never reads or writes the guest's own saved worlds.
const net = new NetSession();
const JOIN_PARAM = new URLSearchParams(window.location.search).get("join");
const joinWelcome = JOIN_PARAM !== null ? await bootJoin(net, normalizeRoomCode(JOIN_PARAM)) : null;
const GUEST = !!joinWelcome;
// (Round 15) The canyon run's page (?canyon=, js/canyon.js): its course is
// the seed, and none of the player's worlds is read or written.
const CANYON = GUEST ? null : canyonParams();
const SEED = GUEST ? Number(joinWelcome.seed) >>> 0 : CANYON ? CANYON.seed : parseSeedFromURL();
// (Round 17) This tab has the world now: another tab with it open stops
// saving it (its save would undo this one's progress: js/world-lock.js).
const worldLock = GUEST || CANYON ? null : new WorldLock(SEED, () => worldTakenElsewhere());
worldLock?.claim();

// ---------- World type ----------
// (Round 11) A Missions world (the UFO war) or a Survival world (vanilla),
// known before the world is built (a Survival world's terrain has no
// airports or cities): the save's (an old save without one is Missions),
// else what "New world" picked for this seed (?type= in its link, or the
// last-world record), else (Round 12) Survival, the default (a ?seed= link
// without a type: Missions, as before). A guest plays the host's.
// (A saved player: position, inventory, ...; a guest's session reads none.)
const savedPlayer = GUEST || CANYON ? null : loadPlayer(SEED);
function newWorldPick() {
  const params = new URLSearchParams(window.location.search);
  const last = loadJSON("last");
  const lastHere = last && last.seed === SEED ? last : null;
  const type = params.get("type") ?? lastHere?.type;
  const mode = params.get("mode") ?? lastHere?.mode;
  return { type: newWorldType(type, { link: params.has("seed") }), mode: mode === "creative" ? "creative" : "survival" };
}
const NEW_PICK = savedPlayer || GUEST ? null : CANYON ? { type: "survival", mode: "creative" } : newWorldPick();
// (Round 12) Reloaded into a world picked on the main menu: straight into the
// game (menu-go.js; the end of this file). Read at once: it leaves the address.
const GO = GUEST ? null : takeGo(SEED);
// (Round 13) And its terrain's generator: a Missions world saved before
// Round 13 (no "gen" in its save; edits without a saved player too) keeps
// the old terrain; a guest's is the host's (an older host's: the old one).
// (The world's own record, storage.js, when its player save is missing: a
// world whose player save failed keeps its type and terrain.)
const WORLD_REC = GUEST || CANYON ? null : loadWorldRecord(SEED);
let worldRecorded = !!WORLD_REC;
const WORLD_TYPE = GUEST ? joinWelcome.worldType : savedPlayer ? savedPlayer.worldType : WORLD_REC?.type ?? NEW_PICK.type;
setWorldType(WORLD_TYPE, { gen: terrainGenOf(WORLD_TYPE, GUEST ? joinWelcome.gen : savedPlayer?.gen ?? WORLD_REC?.gen, { old: GUEST || !!savedPlayer || hasSavedEdits(SEED) }) });

// ---------- Renderer / scene / camera ----------
const canvas = document.getElementById("game-canvas");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
} catch (err) {
  bootFail(
    "WebGL couldn't start",
    "The browser couldn't set up WebGL for the 3D view. Check that hardware acceleration is turned on in the browser's settings, update the browser and the graphics driver, then restart the browser completely: after a graphics driver crash, browsers keep WebGL turned off for a while.",
    String(err?.message || err)
  );
  throw err;
}
if (!renderer.capabilities.isWebGL2) {
  bootDone();
  document.getElementById("webgl-block").classList.remove("hidden");
  throw new Error("UFO COMBAT: WebGL 2 is required.");
}
// The graphics driver can drop the WebGL context (a frame that took far too
// long, a driver crash); nothing can be drawn after that (see onGraphicsLost).
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  onGraphicsLost();
});
renderer.setSize(window.innerWidth, window.innerHeight);
// Used only when post-processing is off (Low preset); otherwise the
// composite pass tone-maps with the same ACES curve.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.info.autoReset = false; // reset once per frame, so the F3 stats cover every pass

const scene = new THREE.Scene();

// ---------- Settings ----------
// Chunks. Beyond each preset's detail distance, terrain is drawn as
// simplified level-of-detail tiles (see lod.js).
const DEFAULT_RENDER_DISTANCE = 15;
const MIN_RENDER_DISTANCE = 2;
const MAX_RENDER_DISTANCE = 256; // (Round 3: was 100) beyond the detail area it is all cheap LOD tiles
// The saved settings are read first, before any default, graphics preset
// or menu value is applied: everything below starts from them, and they
// always win. (normalizeSettings validates every value, falls back to the
// default for anything missing or broken, and upgrades older versions.)
setActiveSeed(SEED);
const SETTINGS_OPTIONS = {
  presets: PRESET_ORDER,
  defaultPreset: DEFAULT_PRESET,
  minRenderDistance: MIN_RENDER_DISTANCE,
  maxRenderDistance: MAX_RENDER_DISTANCE,
  isOverride: (key, value) => !!GFX_OPTIONS[key]?.choices.some(([c]) => c === value),
};
const settings = normalizeSettings(loadSettings(), SETTINGS_OPTIONS);
// Written back at once in the current format (and in its reserved slot, see storage.js).
let settingsSaveWarned = false;
function persistSettings() {
  if (!saveSettings(settings) && !settingsSaveWarned) {
    settingsSaveWarned = true;
    setTimeout(() => toast?.("Browser storage is full: your settings can't be saved. Free some space (site data) to keep them.", 8), 0);
  }
}
setStorageFullHandler(({ evicted, ok }) => {
  if (ok && evicted.length) setTimeout(() => toast?.(`Browser storage was full: the saved block changes of ${evicted.length} other world${evicted.length > 1 ? "s" : ""} were removed to keep your settings.`, 8), 0);
});
persistSettings();
// (Round 12) Automatic graphics (js/autotune.js): while the player hasn't
// chosen their own, its level goes into the settings here, before anything
// below reads them, and it steps down in play while the frame rate is low.
const autotune = new AutoTune(settings, { save: () => persistSettings(), lastBoot: loadBootRecord() });

function clampRenderDistance(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_RENDER_DISTANCE;
  return Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, n));
}

let renderDistance = clampRenderDistance(settings.renderDistance ?? DEFAULT_RENDER_DISTANCE);
// The distance actually drawn (chunks): the setting, boosted while flying a
// jet or UFO high above the ground (see updateAltitudeView).
let viewRD = renderDistance;
// ?graphics=low|medium|high|ultra picks the graphics preset (and keeps it),
// e.g. to get going again on a computer that struggles with the default.
// Like picking a preset in the menu, it clears individual graphics options.
const urlGraphics = new URLSearchParams(window.location.search).get("graphics");
const urlPreset = PRESET_ORDER.includes(urlGraphics) ? urlGraphics : null;
if (urlPreset) settings.gfxOverrides = {};
let graphicsPreset = normalizePreset(urlPreset ?? settings.graphics);
// Safe start: if the last start never got as far as drawing the world at
// this preset (the tab hung, or the graphics driver gave up, typically while
// compiling the shaders of a heavy preset), this one steps down a level for
// this session only. The step-down is NEVER written into the saved settings
// (`graphicsLowered` keeps setGraphics from persisting it, and the saved
// individual options stay untouched): the player's chosen graphics survive a
// bad start, a sleeping laptop, or a reload during shader compilation. Only
// picking a preset (or options) again in a menu changes what's saved.
let startNotice = autotune.bootNotice; // (Round 12: the automatic graphics' own safe start)
let graphicsLowered = false;
const lastBoot = loadBootRecord();
if (!urlPreset && lastBoot && lastBoot.ok === false && lastBoot.preset === graphicsPreset && lowerPreset(graphicsPreset) !== graphicsPreset) {
  graphicsPreset = lowerPreset(graphicsPreset);
  graphicsLowered = true;
  startNotice = `The last start didn't get as far as showing the world, so graphics are lowered to ${PRESETS[graphicsPreset].label} for this session. Your saved graphics setting is unchanged; pick a preset in Settings to keep a different one.`;
}
// The preset with the user's individual graphics options applied (a lowered
// start ignores them, since they could keep the heavy features on).
let activePreset = resolvePreset(graphicsPreset, graphicsLowered ? {} : settings.gfxOverrides);


// Built-in three.js materials (debris, particles) use this fog; the world's
// own shaders use the shared uniforms in shaders.js (same distances).
scene.fog = new THREE.Fog(0x9fc3e8, 60, 150);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.layers.enableAll(); // world, water and effects (postfx.js splits them into passes when needed)

// Fog ends at the render distance; the far plane reaches past it (and past
// the sky dome) so distant terrain isn't clipped before it has faded out.
function updateViewDistance() {
  const end = (viewRD - 0.3) * 16;
  const start = end * 0.72;
  worldUniforms.uFog.value.set(start, end, 0.0024, 0.0);
  scene.fog.near = start;
  scene.fog.far = end;
  camera.far = Math.max(1000, viewRD * 16 * 1.3 + 100);
  camera.updateProjectionMatrix();
}
updateViewDistance();

// The light rig never changes shape at runtime (adding/removing lights would
// force every lit material to recompile): one shadow-casting directional
// light (sun or moon), one hemisphere light for built-in materials.
const hemiLight = new THREE.HemisphereLight(0xbfd6ff, 0x3a3228, 1);
scene.add(hemiLight);
hemiLight.layers.enableAll(); // lights shine in every render pass (see layers.js)
const sunLight = new THREE.DirectionalLight(0xffffff, 1);
sunLight.layers.enableAll();
scene.add(sunLight);
scene.add(sunLight.target);
// Two more sun shadow cascades (larger, coarser maps). They give no light
// of their own; only their shadow maps are used (see SUN_SHADOW in shaders.js).
const cascadeLights = [1, 2].map(() => {
  const light = new THREE.DirectionalLight(0xffffff, 0);
  light.layers.enableAll();
  scene.add(light);
  scene.add(light.target);
  return light;
});

const postfx = new PostFX(renderer);
const drawingSize = new THREE.Vector2();
let held = null;
function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.getDrawingBufferSize(drawingSize);
  postfx.setSize(drawingSize.x, drawingSize.y);
  if (held) held.resize(camera.aspect);
}
window.addEventListener("resize", onResize);

// ---------- World ----------
// (sites: false: no airports or cities in a Survival world's terrain; Round
// 13: vanilla, the vanilla terrain, in every world but an old Missions save:
// worldtype.js terrainOptions. The generators in the workers and the LOD get
// the same options from the world.)
const world = new World(scene, SEED, terrainOptions());
// (Round 17: the canyon run reads no saved edits: every run starts on a fresh canyon, js/canyon.js)
if (!GUEST && !CANYON) world.loadEdits(loadEdits(SEED));
// (Round 12) The Nether's and the End's edits (js/dimensions.js), kept aside until the player goes there.
if (!GUEST && !CANYON) loadDimensionEdits(world, SEED);
// (Round 11) Concrete powder against water, and the colours of blocks that
// share a tile (js/decor-sim.js: before the LOD system reads them).
const decorSim = new DecorSim(world);
// (Perf) Terrain generation off the main thread, in a worker or two (the
// streaming's heaviest part; world.js). ?genWorkers=0 keeps it on the main thread.
{
  const want = new URLSearchParams(window.location.search).get("genWorkers");
  const cores = navigator.hardwareConcurrency || 4;
  // (Round 17: the canyon run streams a long corridor at a jet's speed: more workers, up to 6, where the cores are there)
  const n = want !== null ? Math.max(0, Math.min(CANYON ? 8 : 4, Math.floor(Number(want)) || 0)) : CANYON ? Math.max(2, Math.min(6, cores - 1)) : Math.max(1, Math.min(2, cores - 2));
  if (n > 0) world.enableGenWorkers(n);
  // (Meshing goes to the same workers; ?meshWorkers=0 keeps it here.)
  world.meshInWorkers = new URLSearchParams(window.location.search).get("meshWorkers") !== "0";
}
postfx.setWaterMaterial(world.materials.water);
world.meshOptions.fancyLeaves = activePreset.fancyLeaves; // before the first chunks are meshed
// Decides which chunks are meshed and shown, and draws the land beyond them.
const lod = new LodSystem(scene, world, SEED);
lod.configure({ renderDistance, detailDistance: activePreset.detailDistance });
// 3D grass blades near the player (High/Ultra).
const grass = new GrassField(scene, world);
// Airports, cities and villages seen from far away, and airport lights at night (Round 8).
const distant = new DistantStructures({ scene, world, material: lod.material });
distant.zones = () => nuke.zones;

// Plans chunk streaming and LOD tiles around a position (cheap when nothing changed).
let canyonRun = null; // (Round 15: the canyon run streams its own course, js/canyon.js)
function streamAround(x, z) {
  if (canyonRun?.stream(x, z)) return;
  lod.plan(x, z);
  world.ensureChunksAround(x, z, lod.worldPlan);
}

let pendingSave = false;
let lastSaveTime = 0;
world.onEdit = () => {
  pendingSave = true;
};

// Encoded form of each edited chunk, reused between saves so only chunks
// changed since the last save get re-encoded.
const encodedEditCache = new Map();

const [spawnX, spawnZ] = world.terrain.spawnColumn();

const savedPos = Array.isArray(savedPlayer?.pos) && savedPlayer.pos.length === 3 && savedPlayer.pos.every(Number.isFinite) ? savedPlayer.pos : null;
const startX = savedPos ? savedPos[0] : spawnX + 0.5;
const startZ = savedPos ? savedPos[2] : spawnZ + 0.5;

// Synchronously generate just the chunks right around the start so the
// player never falls through unloaded terrain; everything else out to the
// full render distance streams in over the next frames (while the start
// menu is showing), instead of freezing the page for seconds at startup.
const INITIAL_SYNC_RADIUS = 2;
// (Round 12: a save made in the Nether or the End gets its own ground once
// the world is there, dims.init below, not the Overworld's at that place.)
if (!CANYON && savedDimension(savedPlayer) === "overworld") {
  world.prepareArea(startX, startZ, INITIAL_SYNC_RADIUS);
  streamAround(startX, startZ);
}

// Main-thread milliseconds per frame spent generating/meshing chunks. Larger
// while a menu is open (nothing to keep smooth), smaller while playing.
const STREAM_BUDGET_PLAYING_MS = 5;
const STREAM_BUDGET_WORKERS_MS = 3.5;
const STREAM_BUDGET_MENU_MS = 14;

// ---------- Player, inventory, HUD ----------
const ui = new UI();
ui.renderDistanceInput.min = String(MIN_RENDER_DISTANCE);
ui.renderDistanceInput.max = String(MAX_RENDER_DISTANCE);
ui.renderDistanceInput.value = String(renderDistance);
ui.renderDistanceValueEl.textContent = String(renderDistance);
ui.graphicsSelect.value = graphicsPreset;

// Sub-screens of the main and pause menus (settings, mods, controls, stats).
const screens = new MenuScreens();
// The settings screen (tabs, rows built from the schema in settings.js).
const settingsPanel = new SettingsPanel(settings, persistSettings);
// Per-weapon explosion-size multipliers.
for (const kind of ["grenade", "bazooka", "airstrike"]) settingsPanel.on(`explosionScale.${kind}`, (v) => (explosionScale[kind] = v));

const player = new Player(camera, world, canvas);
// (Online the world goes on behind the main menu: the host's body waiting
// there can't be hurt, or it would die and drop everything before playing.)
const playerDamage = player.damage.bind(player);
player.damage = (amount, cause, opts) => (gameState === "start" ? false : playerDamage(amount, cause, opts));
const inventory = new Inventory();
const audio = new Audio();
const sky = new Sky(scene, sunLight, hemiLight, cascadeLights);
const effects = new EffectsSystem(scene, world, audio);
const icons = new IconCache(world.tileCanvases);
const hud = new Hud({ icons, inventory });
const entities = new ItemEntities(scene, world);
grass.items = () => entities.items; // (Round 12: no grass grows over a dropped item)
held = new HeldItem(world.atlas);
held.resize(camera.aspect);
const interaction = new Interaction({ scene, world, player, inventory, entities, audio, effects, held });
const invScreen = new InventoryScreen({ icons, inventory, audio });
interaction.onCut = (x, y, z, n) => {
  if (n[1] > 0 && grass.density > 0) grass.clear(x, z, 1.2);
};
const mobs = new MobManager({ scene, world, player, entities, audio, effects, sky });
// The player's own body, drawn in the third-person camera modes (F5).
const avatar = new PlayerAvatar(scene, world.atlas);
// (Round 11) Survival worlds: experience orbs (local to whoever caused them,
// online too: js/xp.js) and beds (the spawn point and skipping the night:
// js/sleep.js). Other code gives XP through LIB.giveXp and the building
// part's bed calls LIB.onBedUse.
const xp = new XpOrbs({ scene, world, player, audio });
xp.enabled = vanillaRules();
const sleep = new Sleep({
  player,
  sky,
  world,
  mobs,
  toast: (t, s) => toast(t, s),
  players: () => (mpLate?.active ? mpLate.players.active() : []),
  everyone: () => (mpLate?.active ? mpLate.players.all() : []), // (Round 12: the sleepers are the Overworld's, wherever this player is)
  online: () => !!mpLate?.active,
  isHost: () => !!mpLate?.isHost,
  inGame: () => gameState !== "start", // (a host on the main menu isn't one of the sleepers)
  // (The host's clock jumped: everyone gets it now, not at the next 2 s update.)
  sendTime: () => net.broadcast({ t: "time", time: sky.time, scale: sky.timeScale ?? 1, locked: !!sky.locked, ts: net.time }),
  onSpawnSet: () => (playerDirty = true),
  onSkip: () => {
    playerDirty = true;
    weather.clearAfterSleep(); // (Round 11: a night slept through ends the rain)
  },
  thundering: () => weather.isThundering, // (a bed works in a thunderstorm)
  // (Round 13) A Missions world's night mission: nobody sleeps it away.
  noRest: () => (missionDirector.enabled && (missionDirector.mission?.event === "night" || missionDirector.mission?.event === "swarm") ? "You may not rest now; the invasion goes on tonight" : null),
});
LIB.onBedUse = (ctx) => sleep.useBed(ctx);
// XP points at (x, y, z) (default: the player): a whole number of them, a
// fraction being the chance of one more (smelting's 0.7 an ingot).
LIB.giveXp = (amount, x, y, z) => {
  if (!vanillaRules() || player.dead) return;
  const p = player.position;
  xp.spawn(Number.isFinite(x) ? x : p.x, Number.isFinite(y) ? y : p.y + 1, Number.isFinite(z) ? z : p.z, wholeXp(amount));
};
const falling = new FallingBlocks(scene, world);
const waterSim = new WaterSim(world);
world.waterSim = waterSim; // (a bucket tells flowing water from a source: js/content/items-vanilla.js)
// (Round 11) Flowing lava and fire (js/nature-sim.js): lava runs for this
// player's own edits, like the water; fire is the host's (enabled below,
// once the multiplayer exists).
const natureSim = new NatureSim(world);
// (Round 11) A Survival world's weather (js/weather.js; drawn and heard
// through js/weather-fx.js; the host's online: js/net/weather.js), and the
// monster spawners of its dungeons and mineshafts (js/structures.js).
const weather = new Weather({ world, player, mobs, dayLength: dayLength(), difficulty: () => difficulty() });
const weatherFx = new WeatherFx({ scene, weather, audio, sky });
weather.onStrike = (x, y, z) => weatherFx.strike(x, y, z);
natureSim.fire.rainingAt = (x, y, z) => weather.nearRain(x, y, z);
const spawners = new Spawners({ world, mobs, effects });
// (Round 11) Redstone and TNT (js/redstone-sim.js): the host's, like the fire
// (enabled below, once the multiplayer exists); every player draws primed TNT.
const redstone = new RedstoneSim({ scene, world, effects, audio, entities, mobs, player, players: () => (mpLate?.active ? mpLate.players.active() : []) });
const decals = new BulletHoles(scene, world);
// Laser bolts (the blaster; later UFOs and aliens), with scorch marks.
const scorches = new BulletHoles(scene, world, { kind: "scorch" });
const lasers = new LaserBolts({ scene, world, effects, decals: scorches, audio });
lasers.listener = () => effects.listener;
lasers.holes = decals; // (the pistol's bullets leave bullet holes)
const bloodColor = new THREE.Color(0.45, 0.04, 0.04);
// (one reused filter for the creature test below, reading the bolt being cast)
let castBolt = null;
const boltHitsMob = (m) => !m.isRemotePlayer && m !== castBolt.source && !(castBolt.owner === "alien" && (m.spec.alien || m.spec.sentry)) && !(m.friendly && fromPlayer(castBolt.owner)); // (Round 24: the player's bolts pass a friendly by: Nori in the UFO's level)
lasers.addProvider({
  // (Online, a bolt fired on another machine never hits creatures here: its shooter or the host judged that.)
  ignores: (b) => b.mirror,
  raycast(origin, dir, maxDist, bolt) {
    castBolt = bolt;
    const hit = mobs.raycast(origin, dir, maxDist, boltHitsMob);
    if (!hit) return null;
    return {
      distance: hit.distance,
      hit(b, point, d) {
        // (Round 9: an alien's, a UFO's or a fighter's bolt is no player's kill.)
        const mine = fromPlayer(b.owner);
        if (mobs.shoot(hit.mob, b.damage, d, b.kb ?? 2.5, mine) && mine) hud.hitMarker?.();
        for (let i = 0; i < 6; i++) effects.debris.spawn(point.x, point.y, point.z, (Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3, 0.05, bloodColor, 0.5);
      },
    };
  },
});
const weapons = new WeaponSystem({ scene, world, player, effects, audio, mobs, held, decals, inventory, lasers });
settingsPanel.on("weapons.blasterColor", (v) => (weapons.blasterColor = v));
for (const k of ["count", "spread", "delay", "angle", "speed"]) settingsPanel.on(`weapons.airstrike.${k}`, (v) => (weapons.airstrike.config[k] = v));
// The Mods switch (see mods.js); applied once the saved inventory is loaded.
const mods = new Mods({ inventory, weapons, lasers, entities });

// ---------- Vehicles, UFOs, stats ----------
const stats = new Stats();
const vehicles = new VehicleManager({ scene, world, player, effects, audio, lasers, mobs, inventory, entities });
vehicles.cameraRef = camera;
const ufos = new UfoManager({ scene, world, player, effects, audio, lasers, mobs, vehicles, sky, camera });
mobs.lasers = lasers;
// (Round 21) The colossi (js/colossi.js): every weapon that hits UFOs hits
// their parts (ufos.extras); the jets' missiles lock onto their weak points
// (the adapter colossusAimTargets, vehicle-jet.js _lockables).
const colossi = new ColossusManager({ scene, world, camera, effects, audio, ufos, vehicles, player, lasers });
// (Round 23) The giant worm (js/worm.js): it uses the colossi's shared parts; its weak points lock on too.
const worms = new WormManager({ scene, world, camera, effects, audio, ufos, vehicles, player, mobs, colossi });
vehicles.extraLockables = () => [...colossusAimTargets(colossi), ...wormAimTargets(worms)]; // (Round 23: and the worm's)
// (Round 23) The alien races (js/alien-races.js): their shots and sight lines; spawnAlien(race, pos) for missions and levels.
const alienFx = bindAlienRaces(mobs, { scene, effects, audio, world, player, vehicles });
const alienRaces = { ALIEN_RACES, list: ALIEN_RACE_LIST, spawnAlien, pickAlienRace, fx: alienFx };

// UFOs: activity and the advanced options.
for (const k of ["activity", "spawnChance", "maxCount", "aggression", "detection", "beamLift", "sizes", "nightMultiplier", "toughness"]) {
  settingsPanel.on(`ufos.${k}`, (v) => (ufos.config[k] = v));
}
// Your UFO: speed range, ghost mode, beam lifting blocks.
vehicles.config.ufo = { minSpeed: 2, maxSpeed: 300, ghost: false, beamBlocks: true, dash: 1, dashTime: 0.25 };
settingsPanel.on("vehicles.ufoTopSpeed", (v) => (vehicles.config.ufo.maxSpeed = v));
settingsPanel.on("vehicles.ufoMinSpeed", (v) => (vehicles.config.ufo.minSpeed = v));
settingsPanel.on("vehicles.ufoGhost", (v) => (vehicles.config.ufo.ghost = v));
// G while piloting switches it (the Settings row follows).
// G in a UFO switches ghost mode in every mode. (Round 8 fix: the setting is a
// Creative rule, fixed at "off" in Survival, so the key did nothing there,
// and "Steal the ship" needs it: the key now switches the ship itself too.)
vehicles.onGhostToggle = (v) => {
  // (Saved only where it is the player's own Creative setting: not Survival's
  // default, nor a guest's host rule.)
  if (!settingsPanel.survival && !settingsPanel.hostRules) settingsPanel.set("vehicles.ufoGhost", v);
  vehicles.config.ufo.ghost = v;
};
settingsPanel.on("vehicles.ufoDash", (v) => (vehicles.config.ufo.dash = v));
settingsPanel.on("vehicles.ufoDashTime", (v) => (vehicles.config.ufo.dashTime = v));
settingsPanel.on("vehicles.beamBlocks", (v) => (vehicles.config.ufo.beamBlocks = v));
// The jet: speed, thrust, turn rate, stall speed, flight assist, arrival.
vehicles.config.jet = { maxSpeed: 300, accel: 1, turnRate: 1, stallSpeed: 42, assist: true, airborne: false, aimAssist: true };
settingsPanel.on("vehicles.jetMaxSpeed", (v) => {
  vehicles.config.jet.maxSpeed = v;
  ufos.jetMaxSpeed = v;
});
settingsPanel.on("vehicles.jetAccel", (v) => (vehicles.config.jet.accel = v));
settingsPanel.on("vehicles.jetTurn", (v) => (vehicles.config.jet.turnRate = v));
settingsPanel.on("vehicles.jetStall", (v) => (vehicles.config.jet.stallSpeed = v));
settingsPanel.on("vehicles.jetAssist", (v) => (vehicles.config.jet.assist = v));
settingsPanel.on("vehicles.jetAimAssist", (v) => (vehicles.config.jet.aimAssist = v));
settingsPanel.on("vehicles.jetAutoAim", (v) => (vehicles.config.jet.autoAim = v));
settingsPanel.on("vehicles.voiceCallouts", (v) => (voice.enabled = v !== false));
voice.attach({ audio, stats, ufos, listener: effects.listener });
// Airports and cities (sites.js): aircraft parked on the aprons, runways to call the jet to.
const airports = new AirportManager({ sites: world.terrain.sites, vehicles, world, player, mobs });
// Enemy jets (patrolling neutral, hostile once provoked).
const enemyJets = new EnemyJetManager({ vehicles, ufos, player, world });
// (Round 23) Other aircraft: friendly traffic and wingmen (air-traffic.js), the enemy's squads (enemy-squads.js).
const airTraffic = new AirTraffic({ scene, world, vehicles, airports, player });
const squads = new SquadDirector({ enemyJets, vehicles, player });
enemyJets.onDown = (jet, cause) => {
  // (Only the player's kills count: a jet shot down by a UFO it attacked isn't.)
  if (!jet.downedByOther) {
    stats.add("enemyJetsDown");
    if (jet.hijacked) stats.add("hijackedDown"); // (the missions' count: a friendly patrol fighter isn't one)
    if (hooks.onEnemyJetDown) hooks.onEnemyJetDown(jet, cause);
  }
};
const hooks = {}; // late-bound game hooks (progression), see below
settingsPanel.on("vehicles.enemyJets", (v) => (enemyJets.config.count = v));
// The nuke dropped from the jet.
const nuke = new NukeSystem({ scene, world, effects, audio });
vehicles.nuke = nuke;
vehicles.ufos = ufos;
vehicles.lod = lod; // (the UFO dash never outruns the land that is drawn)
settingsPanel.on("weapons.nukeSize", (v) => (nuke.config.size = v));
settingsPanel.on("weapons.nukeIntensity", (v) => (nuke.config.intensity = v));
nuke.onDetonate = (center, R, info = {}) => {
  if (!info.mini) hooks.onNuke?.(center, R); // (Round 20: a jet's mini-nuke is no mission's big bomb)
  if (!info.mirror) stats.add("nukes");
  // (Round 9) Another player's nuke, with the host's PvP rule off: it doesn't
  // hurt you or your aircraft (like their other blasts; its crater and the
  // mission's credit still count).
  if (info.mirror && info.by && info.by !== net.pid && !mp.pvpAllowed()) return;
  // Damage reach: the crater grows with the nuke's size, the reach of the blast on creatures,
  // ships and you only slowly (a size-96 nuke does not kill across 250 blocks).
  // (Online, another player's nuke only hurts this player and their vehicle here.)
  const Rd = 44 * Math.pow(R / 44, 0.45);
  if (!info.mirror) {
    mobs.explosion(center, Math.max(R * 1.2, Rd * 1.4), true);
    ufos.explosion(center, Rd * 2.2, true);
    vehicles.explosion(center, Rd * 1.6);
  } else if (vehicles.active) {
    // (Only within the blast's reach on it, as explosionOn measures it: a
    // nuke far away doesn't make the bomber the one who brought you down.)
    const v = vehicles.active;
    if (info.by && info.by !== net.pid && vehicles.blastDistance(v, center) < Rd * 1.6 * 1.8) {
      vehicles.active.lastHitByPid = info.by;
      vehicles.active.lastHitByT = performance.now();
    }
    vehicles.explosionOn(vehicles.active, center, Rd * 1.6, "explosion_other");
  }
  // The player: deadly within about twice the crater radius, thrown far.
  if (!player.dead && !player.vehicle) {
    const off = player.position.clone().sub(center);
    const d = off.length();
    if (d < Rd * 2.6) {
      const f = 1 - d / (Rd * 2.6);
      // (Another player's nuke: theirs, in the death message. Round 9.)
      const src = info.mirror && info.by && info.by !== net.pid ? `nuke@${info.by}` : "nuke";
      if (player.damage(Math.ceil(70 * f * f + 2), src, { pierce: true })) {
        lastBlastHitTime = performance.now();
        lastBlastSource = src;
      }
      off.y = Math.max(off.y, 0) + d * 0.3;
      player.applyImpulse(off.normalize().multiplyScalar(40 * f));
    }
  }
};
vehicles.onMissileHit = () => stats.add("missilesHit");
vehicles.onNukeDropped = () => {};
vehicles.miniNukeRefusal = () => (CANYON ? "No nukes on the canyon run" : null); // (Round 20: the jets' mini-nuke, vehicle-jet.js)
settingsPanel.on("sensitivity", (v) => (vehicles.mouseSensitivity = v));
settingsPanel.on("invertY", (v) => (vehicles.invertY = v));

// What bullets, rockets, grenades, lasers and meteors can hit besides
// blocks and creatures: UFOs, and vehicles.
const fromPlayer = (owner) => owner === "player" || owner === "playerufo" || owner === "jet";
const hullSparkColor = new THREE.Color(2.2, 1.6, 0.8);
function ufoHitFx(point) {
  for (let i = 0; i < 6; i++) effects.glow.spawn({ x: point.x, y: point.y, z: point.z, vx: (Math.random() - 0.5) * 8, vy: Math.random() * 5, vz: (Math.random() - 0.5) * 8, life: 0.3, size0: 0.14, size1: 0.03, color0: hullSparkColor, gravity: 0.5, drag: 2 });
}
const ufoTarget = {
  raycast(origin, dir, maxDist) {
    const h = ufos.raycast(origin, dir, maxDist);
    if (!h) return null;
    return {
      distance: h.distance,
      hit(damage, d, point) {
        ufos.damage(h.ufo, damage, true, point);
        audio.playUfoHit(point.distanceTo(effects.listener));
        hud.hitMarker?.();
      },
    };
  },
  sphereHit: (p, r) => !!ufos.sphereHit(p, r),
};
const vehicleTarget = {
  raycast(origin, dir, maxDist) {
    const h = vehicles.raycast(origin, dir, maxDist, vehicles.active);
    return h && { distance: h.distance, hit: (damage) => h.vehicle.damage(damage, "player") && hud.hitMarker?.() };
  },
  sphereHit: (p, r) => {
    const v = vehicles.sphereHit(p, r);
    return !!v && v !== vehicles.active;
  },
};
weapons.targets.push(ufoTarget, vehicleTarget);
// (Round 19) What the UFOs see coming besides bullets and bolts (js/ufo-mischief.js
// dodging): the bazooka's rockets, and the railgun charging (its beam is instant).
ufos.threatSources.push((see) => {
  for (const r of weapons.rockets) see(r.pos, r.vel, r, !!r.target);
});
ufos.items = entities; // (and the items lying about: a UFO may snatch one)
ufos.aimCharge = () => (weapons.rail.charging ? Math.max(0.01, (1 - (weapons.held?.charge || 0)) * RAIL_CHARGE) : 0);
weapons.onHit = () => hud.hitMarker?.(); // (a gun, rail or arrow hit on a creature)
// The railgun's beam goes through everything: every UFO and vehicle on the line.
weapons.pierce.push({
  all(origin, dir, range) {
    const out = [];
    const seen = new Set();
    for (let i = 0; i < 24; i++) {
      const h = ufos.raycast(origin, dir, range, (u) => !seen.has(u));
      if (!h) break;
      seen.add(h.ufo);
      out.push({
        distance: h.distance,
        hit(damage, d, point) {
          ufos.damage(h.ufo, RAIL_DAMAGE_UFO, true, point);
          audio.playUfoHit(point.distanceTo(effects.listener));
          hud.hitMarker?.();
        },
      });
    }
    // Every vehicle on the line (Round 8: it used to stop at the first).
    if (vehicles.enabled) {
      for (const v of vehicles.vehicles) {
        if (!v.alive || v === vehicles.active) continue;
        const t = v.raycast(origin, dir, range);
        if (t !== null) out.push({ distance: t, hit: (damage) => v.damage(damage, "player") });
      }
    }
    return out;
  },
});
// What the bazooka can lock onto: UFOs, vehicles and creatures.
weapons.getLockables = () => {
  const list = [];
  for (const u of ufos.ufos) {
    if (u.state === "gone" || u.falling) continue;
    list.push({ ref: u, radius: u.radius, center: (o) => o.copy(u.pos), alive: () => u.state !== "gone" && !u.falling });
  }
  for (const v of vehicles.vehicles) {
    if (!v.alive || v === vehicles.active || !vehicles.enabled) continue;
    list.push({ ref: v, radius: v.hitRadius ?? v.radius, center: (o) => o.copy(v.pos), alive: () => v.alive });
  }
  for (const m of mobs.mobs) {
    if (m.dead) continue;
    list.push({ ref: m, radius: Math.max(m.spec.r, m.spec.h * 0.4), center: (o) => o.set(m.pos.x, m.pos.y + m.spec.h * 0.5, m.pos.z), alive: () => !m.dead });
  }
  return list;
};
// Armor worn: it turns away 4% of the damage per defense point (up to 80%
// with a full diamond set) and wears out as it takes hits. It does nothing
// against the environment (falls, drowning, the void, starving) or crashes
// and the nuke.
// (Round 11: vanilla's own, damage.js BYPASSES_ARMOR: burning, suffocation, poison...)
const ARMOR_PASS = new Set([...BYPASSES_ARMOR, "jet_crash", "jet_down", "ufo_down", "abducted", "nuke"]);
// (Round 11) Then the Protection enchantments (survival.js protectedDamage:
// Protection, Fire, Blast, Projectile Protection, Feather Falling on falls,
// also against what armor points don't stop), and Thorns strikes back.
let hitFrom = null; // (the last filtered hit's source point)
player.damageFilter = (amount, cause, from) => {
  if (player.creative) return amount;
  hitFrom = from; // (for Thorns, in armorWear: only a hit that lands strikes back)
  if (ARMOR_PASS.has(cause)) return protectedDamage(amount, cause, inventory.armor);
  if (shieldBlocks(amount, from)) return 0;
  const red = inventory.armorReduction();
  return protectedDamage(red <= 0 ? amount : Math.max(1, Math.round(amount * (1 - red))), cause, inventory.armor);
};
// Thorns on the armor worn: a creature's blow (from: where it stands) may
// cost it 1-4 damage; the piece wears 2 more.
const THORNS_CAUSES = new Set(["zombie", "skeleton_melee", "spider", "enderman", "slime", "iron_golem", "wolf", "husk", "drowned", "cave_spider", "zombie_villager", "zombified_piglin", "piglin", "hoglin", "zoglin", "blaze", "magma_cube", "wither_skeleton", "endermite", "silverfish"]); // (Round 12)
function thorns(cause, from) {
  if (!from || !THORNS_CAUSES.has(cause) || !armorLevel(inventory.armor, "thorns")) return;
  const dmg = thornsDamage(inventory.armor, Math.random, (i, n) => {
    const s = inventory.armor[i];
    if (s?.dur === undefined) return;
    s.dur -= n;
    if (s.dur <= 0) inventory.armor[i] = null;
  });
  markInventoryChanged();
  if (!dmg) return;
  let best = null;
  let bestD = 2.5;
  for (const m of mobs.mobs) {
    if (m.dead) continue;
    const d = Math.hypot(m.pos.x - from.x, m.pos.z - from.z);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  if (!best) return;
  best.invulnerable = 0;
  mobs._hurt(best, dmg, null, 0, true);
}
// (Round 11) A raised shield (js/content/items-vanilla.js) turns away a hit
// from in front (vanilla: the half the player faces): a blow, an arrow, a
// shot; not a witch's potion or the world's hurts (they come from nowhere).
// It wears by 1 + the damage for a hit of 3 or more, as vanilla's.
function shieldBlocks(amount, from) {
  if (!from || !shieldRaised(player, inventory)) return false;
  const f = player.getForwardVector();
  if ((from.x - player.position.x) * f.x + (from.z - player.position.z) * f.z <= 0) return false;
  audio.playBreak?.("wood");
  player.shieldBlockedAt = performance.now() / 1000; // (js/mobs.js: the attacker is pushed back)
  const wear = 1 + Math.floor(amount);
  if (amount >= 3 && (shieldInOffhand(inventory) ? inventory.damageOffhand(wear) : inventory.damageSelected(wear))) audio.playToolBreak();
  markInventoryChanged();
  return true;
}
// (Worn only by the hits that land: Player.damage calls this after the hurt
// grace time has let the hit through.)
player.armorWear = (amount, cause) => {
  if (player.creative) return;
  const from = hitFrom;
  hitFrom = null;
  thorns(cause, from); // (as vanilla's: only for the hits that land)
  if (ARMOR_PASS.has(cause) || inventory.armorReduction() <= 0) return;
  const broken = inventory.damageArmor(Math.max(1, Math.floor(amount / 4)));
  if (broken.length) {
    for (const n of broken) toast(`Your ${n} broke!`, 2.5);
    audio.playClick?.();
  }
  markInventoryChanged();
};
weapons.airstrike.targets.push(ufoTarget);
lasers.addProvider({
  ignores: (b) => ((b.owner === "ufo" || b.owner === "enemyjet") && !b.friendlyFire) || b.mirror,
  raycast(origin, dir, maxDist, bolt) {
    const h = ufos.raycast(origin, dir, maxDist, (u) => u !== bolt.source);
    if (!h) return null;
    return {
      distance: h.distance,
      hit(b, point) {
        ufos.damage(h.ufo, b.damage, fromPlayer(b.owner), point, b.owner === "rogue" ? b.source : null);
        ufoHitFx(point);
        audio.playUfoHit(point.distanceTo(effects.listener));
        if (fromPlayer(b.owner)) hud.hitMarker?.();
      },
    };
  },
});
// Vehicles: tested in each vehicle's own frame of motion (a jet moves
// several blocks a frame), with the bolt's glow counting as part of it, so
// a bolt that visibly reaches a vehicle always hits it.
lasers.addProvider({
  // Online: another machine's bolt only hits our own vehicle here (an AI's
  // shot is judged by the player it is aimed at); another player's shots
  // were judged by them. Our own shots hit the other players' vehicles (and
  // the claim goes to them); the host's AI never hits them here.
  ignores: (b) => b.mirror && fromPlayer(b.owner),
  raycast(origin, dir, maxDist, bolt, dt) {
    if (!vehicles.enabled) return null;
    const step = Math.max(maxDist, bolt.step ?? maxDist);
    let best = null;
    for (const v of vehicles.vehicles) {
      if (!v.alive || v === bolt.source) continue;
      if (bolt.mirror ? v !== vehicles.active : v.puppet && !fromPlayer(bolt.owner)) continue;
      // (An aircraft by its real shape, hitboxes.js; a ship by a sphere.)
      const t = v.sweptRaycast(origin, dir, step, bolt.radius * 2, dt);
      if (t !== null && t <= maxDist && (!best || t < best.distance)) best = { vehicle: v, distance: t };
    }
    if (!best) return null;
    const h = best;
    return {
      distance: h.distance,
      hit: (b) => {
        const mine = fromPlayer(b.owner);
        // (A puppet, another player's aircraft or the host's fighter, shows the marker itself.)
        if (h.vehicle.damage(b.damage, mine ? "player" : boltCause(b)) && mine && !b.mirror && !h.vehicle.puppet) hud.hitMarker?.();
      },
    };
  },
});
// Enemy bolts hit the player on foot.
const playerBoxMin = new THREE.Vector3();
const playerBoxMax = new THREE.Vector3();
lasers.addProvider({
  ignores: (b) => fromPlayer(b.owner),
  raycast(origin, dir, maxDist, bolt, dt) {
    if (player.dead || player.vehicle) return null;
    // The body, grown by the bolt's glowing halo: a bolt that visibly
    // touches you hits you. Tested while you move (sprinting sideways
    // doesn't let a bolt slip through between two frames; dodging early
    // still works because the shot flies where you were going to be).
    const p = player.position;
    const pad = 0.12 + (bolt.radius ?? 0.1) * 2.2;
    playerBoxMin.set(p.x - 0.35 - pad, p.y - pad * 0.5, p.z - 0.35 - pad);
    playerBoxMax.set(p.x + 0.35 + pad, p.y + 1.85 + pad, p.z + 0.35 + pad);
    const step = Math.max(maxDist, bolt.step ?? maxDist);
    const t = sweptBox(origin, dir, step, playerBoxMin, playerBoxMax, player.velocity, dt);
    if (t === null || t > maxDist) return null;
    return {
      distance: t,
      hit(b, point, d) {
        // Every shot that reaches you hurts (no grace time between shots).
        if (player.damage(b.damage, boltCause(b), { projectile: true, from: point.clone().addScaledVector(d, -4) })) player.applyImpulse(new THREE.Vector3(d.x * 3, 1.5, d.z * 3));
      },
    };
  },
});
// Online, another player's bolt or bullet seen here: its shooter judged the
// hit, but it still stops (and sparks) at whatever it visibly struck instead
// of flying on and pocking the wall behind. (No damage: hit does nothing.)
let mirrorBy = null;
const mirrorHitsMob = (m) => !(m.isRemotePlayer && m.pid === mirrorBy);
const noHit = () => {};
lasers.addProvider({
  ignores: (b) => !(b.mirror && fromPlayer(b.owner)),
  raycast(origin, dir, maxDist, bolt, dt) {
    let best = null;
    mirrorBy = bolt.by;
    const m = mobs.raycast(origin, dir, maxDist, mirrorHitsMob); // (the other players too, with PvP on)
    if (m) best = m.distance;
    const u = ufos.raycast(origin, dir, best ?? maxDist);
    if (u && u.distance <= (best ?? maxDist)) best = u.distance;
    const step = Math.max(maxDist, bolt.step ?? maxDist);
    if (vehicles.enabled) {
      for (const v of vehicles.vehicles) {
        if (!v.alive || (v.netOcc && v.netOcc === bolt.by)) continue; // (never the shooter's own aircraft: the gun sits inside it)
        const t = v.sweptRaycast(origin, dir, step, bolt.radius * 2, dt);
        if (t !== null && t <= (best ?? maxDist)) best = t;
      }
    }
    if (!player.dead && !player.vehicle && !player.creative && mp.pvpAllowed()) {
      // (This player, as the shooter saw them: only with PvP on, like the stand-ins there.)
      const p = player.position;
      const pad = 0.12 + (bolt.radius ?? 0.1) * 2.2;
      playerBoxMin.set(p.x - 0.35 - pad, p.y - pad * 0.5, p.z - 0.35 - pad);
      playerBoxMax.set(p.x + 0.35 + pad, p.y + 1.85 + pad, p.z + 0.35 + pad);
      const t = sweptBox(origin, dir, step, playerBoxMin, playerBoxMax, player.velocity, dt);
      if (t !== null && t <= (best ?? maxDist)) best = t;
    }
    return best === null ? null : { distance: best, hit: noHit };
  },
});
// The UFO cannon's bolts (and big enemy ones) blow small holes. (A bolt from
// another machine online: its blast arrives from there.)
lasers.onBlast = (point, bolt) => {
  if (!bolt.mirror) effects.explode(point, { radius: bolt.blast, source: bolt.owner === "playerufo" ? "ufocannon" : /^alien_red/.test(bolt.cause || "") ? "alien_plasma" : "ufo_blast" });
};

// Messages across the middle of the screen.
const toastEl = document.getElementById("hud-toast");
let toastTimer = null;
function toast(text, seconds = 3) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), seconds * 1000);
}
vehicles.onMessage = (t) => toast(t);
let lastAlarmToast = -99;
mobs.onAlarm = () => {
  const now = performance.now() / 1000;
  if (now - lastAlarmToast > 20) toast("Restricted area! Guards are firing!", 3);
  lastAlarmToast = now;
};
ufos.onMessage = (t) => toast(t, 2.5);
vehicles.onAbduct = () => stats.add("animalsAbducted");
// A UFO shot down by a player. (Online the host also counts the other
// players' kills for the shared missions: `mine` false, `inJet` theirs; the
// loot is everyone's own, see lootFor.)
function ufoKilled(u, { mine = true, inJet = vehicles.active?.type === "jet" } = {}) {
  const add = mine ? (k) => stats.add(k) : (k) => stats.addWorld(k);
  add("ufosDown");
  if (!player.creative && progress.enabled) add("ufosDownSurvival"); // (the loot tier's count: Creative kills don't raise it)
  if (u.size === "mothership" || u.size === "giant") add("ufosDownBig");
  if (u.S.idx >= 2) add("ufosDownLarge");
  if (inJet) add("ufosDownByJet");
  hooks.onUfoDown?.(u, mine);
  if (mine) audio.playNotice();
}
// The loot of a kill, for this player (Survival): what falls out gets better
// as the missions go on. kind: "ufo" (detail: its size), "alien", "zombie",
// "guard", "skeleton", "enemyjet". into: straight into the hold (a ship
// swallowed by this player's tractor beam).
function lootFor(kind, detail, at, { into = false, leaderDrop = null } = {}) {
  if (player.creative || player.dead) return;
  const pos = at.isVector3 ? at : new THREE.Vector3(at[0], at[1], at[2]);
  if (kind === "ufo") {
    if (!mods.enabled) return;
    const loot = rollLoot("ufo", detail, progressTier(), ownedItems());
    if (into) giveLoot(loot);
    else dropLoot(loot, pos);
  } else if (kind === "enemyjet") {
    if (!mods.enabled) return;
    const loot = rollLoot("enemyjet", null, progressTier(), ownedItems());
    if (into) giveLoot(loot);
    else dropLoot(loot, pos.clone().setY(Math.max(pos.y - 2, 3)));
  } else if (kind === "alien") {
    if (!mods.enabled) return;
    // (A mission patrol's leader drops its weapon however it dies: mobs.onLeaderDown below.)
    void leaderDrop;
    dropLoot(rollLoot("alien", detail, progressTier(), ownedItems()), pos);
    dropArmor(detail, pos);
  } else if (kind === "guard" || kind === "zombie") dropArmor(kind, pos);
  else if (kind === "skeleton") {
    dropLoot(rollLoot("skeleton", null, progressTier(), ownedItems()), pos);
    dropArmor("skeleton", pos);
  }
}
ufos.onShotDown = (u, byPlayer) => {
  if (byPlayer) {
    ufoKilled(u);
    lootFor("ufo", u.size, u.pos, { into: u.absorbed });
  }
};
ufos.onAbductPlayer = (u) => {
  if (game.ufoInterior?.tryStart(u)) return; // (Round 23: sometimes they wake up inside the ship, js/ufo-interior.js)
  stats.add("abducted");
  player.damage(9999, "abducted", { pierce: true });
};
ufos.onEscape = () => {
  stats.add("abductionsSurvived");
  toast("You broke free of the beam!", 2.5);
};
// A creature sometimes drops a piece of armor (never in Creative).
function dropArmor(who, at) {
  const worn = new Set();
  for (const a of inventory.armor) if (a) worn.add(a.id);
  const drop = rollArmorDrop(who, progressTier(), worn);
  if (drop.length) dropLoot(drop, at);
}
// A creature killed by a player (online, `mine` false: another player's
// kill, counted for the shared missions by the host).
function mobKilled(m, { mine = true } = {}) {
  const add = mine ? (k) => stats.add(k) : (k) => stats.addWorld(k);
  // (Round 11) A Survival world: the killer's XP orbs (online, a guest's kill
  // reaches here on the guest's own machine, as m: its kind and place).
  if (mine && vanillaRules() && m.pos) xp.spawn(m.pos.x, m.pos.y + 0.5, m.pos.z, killXp(m, m.spec && "hostile" in m.spec ? null : specOf(m.kind)));
  if (m.spec.alien) add("aliensKilled");
  else if (m.kind === "guard") add("guardsKilled");
  else if (m.kind === "zombie") add("zombiesKilled");
  else if (m.kind === "skeleton") add("skeletonsKilled");
  else add("mobsKilled");
}
// What a killed creature leaves for a player: the loot kind and detail.
function mobLootKind(m) {
  if (isVanilla()) return null; // (Round 11) a Survival world's creatures drop their own vanilla things (mobs.js), not the missions' loot
  if (m.spec.alien) return ["alien", alienColour(m.kind)];
  if (m.kind === "guard" || m.kind === "zombie") return [m.kind, null];
  // Skeletons drop their bow (if you don't have one yet): a plain
  // block-game item, so with mods off too.
  if (m.kind === "skeleton") return ["skeleton", null];
  return null;
}
// (Round 8) A mission patrol's leader always drops the weapon it carries,
// however it dies (shot, blown up, drowned, killed by another player or by
// its own kind) and whoever is near, while some player still lacks it. The
// drop never despawns and the mission marks it until someone picks it up.
// Runs where the creature is real (single player, the host online), so
// exactly one drops, shared with everyone.
mobs.onLeaderDown = (m) => {
  if (player.creative || !mods.enabled || ownedItems().has(m.leaderDrop)) return;
  const it = entities.spawn(m.leaderDrop, 1, new THREE.Vector3(m.pos.x, m.pos.y + 1, m.pos.z), new THREE.Vector3(0, 4, 0), { keep: true, pickupDelay: 0.8 });
  if (it) missionDirector.leaderDropped(it);
};
mobs.onKill = (m, byPlayer) => {
  if (!byPlayer) return;
  mobKilled(m);
  const lk = mobLootKind(m);
  if (lk) lootFor(lk[0], lk[1], new THREE.Vector3(m.pos.x, m.pos.y + 0.6, m.pos.z), { leaderDrop: m.leaderDrop });
};

// ---------- Test hook: putting a jet on a strip ----------
// (Only for the test suites: a jet on a flat strip nearby, or in the air.)
let playerJet = null;
let lastJetCall = -99;
// Runway search for the jet call-in: a straight, flat, dry, tree-free strip.
// Column tops are cached per search (scanning down from a little above the
// terrain height instead of from the sky keeps it cheap).
let runwayTops = null;
function columnTop(x, z) {
  const key = x * 65536 + z;
  let h = runwayTops.get(key);
  if (h !== undefined) return h;
  h = -1;
  for (let y = Math.min(WORLD_HEIGHT - 1, world.heightAt(x, z) + 24); y >= 0; y--) {
    if (world.isSolidAt(x, y, z)) {
      h = y;
      break;
    }
  }
  runwayTops.set(key, h);
  return h;
}
function stripOk(x0, z0, dx, dz, len) {
  const h0 = columnTop(Math.floor(x0), Math.floor(z0));
  if (h0 < 0) return -1;
  const sideX = -dz;
  const sideZ = dx;
  // (Level to within a block under the wheels and under the wingtips, which
  // reach 6.4 blocks out: a two-block rise there would clip a wing.)
  for (let t = -8; t <= len; t += 4) {
    for (const s of [-7, 0, 7]) {
      const x = Math.floor(x0 + dx * t + sideX * s);
      const z = Math.floor(z0 + dz * t + sideZ * s);
      if (!world.getChunk(x >> 4, z >> 4)) return -1;
      const h = columnTop(x, z);
      if (h < 0 || h - h0 > 1 || h0 - h > (s === 0 ? 1 : 3)) return -1;
      const top = world.getBlock(x, h, z);
      if (BLOCK_INFO[top]?.leaves || BLOCK_INFO[top]?.log || IS_WET[world.getBlock(x, h + 1, z)]) return -1;
    }
  }
  return h0;
}
function findRunway() {
  const p = player.position;
  runwayTops = new Map();
  try {
    for (let r = 8; r <= 72; r += 4) {
      const n = Math.max(12, Math.round(r * 0.8));
      for (let a = 0; a < n; a++) {
        const ang = (a / n) * Math.PI * 2 + r;
        const sx = p.x + Math.cos(ang) * r;
        const sz = p.z + Math.sin(ang) * r;
        for (let h = 0; h < 8; h++) {
          const yaw = (h / 8) * Math.PI * 2;
          const y = stripOk(sx, sz, -Math.sin(yaw), -Math.cos(yaw), 140); // the ground roll is ~120 blocks
          if (y >= 0) return { x: Math.floor(sx) + 0.5, y: y + 1, z: Math.floor(sz) + 0.5, yaw };
        }
      }
    }
    return null;
  } finally {
    runwayTops = null;
  }
}
// Survival: fighter jets (calling one, and the ones parked at airports) are
// part of the mission chain: they become available with "Take to the air"
// (a jet on day one would skip the whole curve). Creative: always.
// (Round 10: by mission id: each run has its own order, see progression.js.)
function jetLocked() {
  return !player.creative && chainLocks() && !progress.reached("wings");
}
// "...mission 12 ("Take to the air")": where it is in this run.
const missionRef = (id) => {
  // (Round 16) On the mission board: a win in the vehicle's category opens it.
  if (progress.board) return { wings: "a win in an Air mission", salvage: 'a win in "Salvage" or "Steal the ship"', sunburn: 'a win in "Operation Sunburn"' }[id] || "a mission win";
  const m = progress.missionById(id);
  return m ? `mission ${m.n + 1} ("${m.title}")` : "a later mission";
};
const jetLockedText = () => `Fighter jets join the fight with ${missionRef("wings")}. ${progress.board ? "Press M for the mission board." : "Esc > Missions shows the way there."}`;
// UFOs (wrecks and the ones in airport hangars) can be boarded from the
// "Salvage" mission on; before that the player fights on foot.
function ufoLocked() {
  return !player.creative && chainLocks() && !progress.reached("salvage");
}
const ufoLockedText = () => `You can't fly alien ships yet: that comes with ${missionRef("salvage")}.`;
// The B-2 (and so the nuke) is Operation Sunburn's: before it the bomber
// stays parked (a nuke on any squad would skip the missions in between).
function b2Locked() {
  return !player.creative && chainLocks() && !progress.reached("sunburn");
}
const b2LockedText = () => `The B-2 bomber and its nuke come with ${missionRef("sunburn")}.`;
vehicles.canBoard = (v) =>
  v.type === "jet" && jetLocked() ? jetLockedText() : v.type === "jet" && v.jetType === "b2" && b2Locked() ? b2LockedText() : v.type === "ufo" && ufoLocked() ? ufoLockedText() : null;
// Patrol fighters (they hunt UFOs) join the sky with the player's own jets.
// (Round 13: a Missions world's, with its Mods on; never a Survival world's.)
enemyJets.allowed = () => missionsLayer() && mods.enabled && !jetLocked();
// (Round 6: there is no calling in a jet any more. Jets are taken from the
// airports, where they are parked. `callJet` below is only a test hook,
// exposed on window.__voxelands; no key, item or menu reaches it.)
let lastJetType = "f22";
function callJet(force = false, type = lastJetType) {
  if (!mods.enabled || player.dead || gameState !== "playing") return;
  if (!force && jetLocked()) {
    toast(jetLockedText(), 4);
    return;
  }
  if (vehicles.active) {
    toast("Get out of your vehicle first (F).", 2);
    return;
  }
  // Only a double press is ignored. Calling again always replaces the old
  // jet, whatever state it is in (parked, flying on unmanned after an
  // eject, wrecked): the player has just told us they want a new one, and
  // the old "on its way" cooldown made a second call look like it did
  // nothing.
  if (!force && ufos.time - lastJetCall < 1.5) return;
  lastJetCall = ufos.time;
  removePlayerJets();
  const cfg = vehicles.config.jet;
  // An airport's runway if one is near (a long, flat, marked strip), else any flat strip.
  const rw = cfg.airborne ? null : airports.runwayNear(player.position.x, player.position.z, 700);
  const strip = rw ? { x: rw.x, y: rw.y, z: rw.z, yaw: rw.yaw, airport: rw.site } : cfg.airborne ? null : findRunway();
  const spawnAirborne = () => {
    const p = player.position;
    const ground = Math.max(world.heightAt(Math.floor(p.x), Math.floor(p.z)), 24);
    const jet = vehicles.create("jet", { jetType: type, pos: [p.x, Math.min(200, Math.max(ground + 70, p.y + 45)), p.z], yaw: player.yaw, airborne: true, speed: cfg.maxSpeed * 0.62, throttle: 0.75 });
    jet.keep = true;
    jet.isPlayerJet = true;
    vehicles.enter(jet);
    return jet;
  };
  if (strip) {
    playerJet = vehicles.create("jet", { jetType: type, pos: [strip.x, strip.y + 1.35, strip.z], yaw: strip.yaw });
    playerJet.keep = true; // never evicted by the vehicle cap
    playerJet.isPlayerJet = true;
    jetWatchT = 2.5;
    const dir = Math.round(((Math.atan2(strip.x - player.position.x, -(strip.z - player.position.z)) * 180) / Math.PI + 360) % 360);
    const away = Math.round(Math.hypot(strip.x - player.position.x, strip.z - player.position.z));
    const jn = JET_TYPES[type]?.name ?? "jet";
    toast(strip.airport ? `Your ${jn} is waiting on the runway of the ${strip.airport.kind === "city" ? "city's airport" : "airport"}, ${away} blocks away (heading ${dir}\u00b0): walk up and press F` : `Your ${jn} has landed ${away} blocks away (heading ${dir}\u00b0): walk up and press F`, 4);
  } else {
    playerJet = spawnAirborne();
    stats.add("takeoffs"); // (already in the air: that counts as a takeoff)
    toast(cfg.airborne ? "Your jet: you're in the air!" : "No flat ground nearby: your jet arrives in the air, with you in it!", 3.5);
  }
  jetSpawnAirborne = spawnAirborne;
  audio.playNotice();
}
// Every jet the player called in that nobody is sitting in goes away
// (Round 9: and a Creative call-in's UFO).
function removePlayerJets() {
  for (const v of [...vehicles.vehicles]) if (!v.occupied && !v.puppet && ((v.type === "jet" && (v === playerJet || v.isPlayerJet)) || v.calledIn)) vehicles.remove(v);
  playerJet = null;
}

// (Round 9) Creative call-ins (the pause menu): straight into the air, at the
// controls of an F-22, an F-16, the B-2, the SR-71 (Round 16) or a random UFO. The last one called
// in that nobody sits in goes. Online the aircraft is shared like any other
// player's (net/vehicles.js), for the host and guests alike.
function callIn(kind) {
  if (!player.creative || player.dead || gameState === "start" || gameState === "dead" || mp.mode === "dogfight") return false;
  // (Round 13: a Survival world's Creative too; never in the Nether or the End, nor a Missions world with the Mods off.)
  // (Round 16 follow-up) Out in space the craft can't be swapped: land first.
  if (kind === "warp") kind = "ufo"; // (the old Warp Saucer button: any UFO warps now)
  if (space.solar?.active) {
    // (a UFO swaps in right here; anything else needs ground)
    if (kind !== "ufo") {
      toast("Only a UFO can be called in out in space: land first for the others.", 4);
      return false;
    }
    const design = UFO_DESIGNS[Math.floor(Math.random() * UFO_DESIGNS.length)];
    const radius = [4, 5.5, 7, 9, 12][Math.floor(Math.random() * 5)];
    const nv = space.solar.swapCraft((pos) => vehicles.create("ufo", { design, seed: Math.floor(Math.random() * 1e6), radius, pos, yaw: player.yaw }));
    if (!nv) {
      toast("Not now: wait until the arrival is over.", 3);
      return false;
    }
    nv.keep = true;
    nv.calledIn = true;
    audio.playNotice();
    toast(`${UFO_DESIGN_NAMES[nv.design] || "UFO"}: you're in! J: warp drive (faster than light).`, 4);
    return true;
  }
  const why = vehicles.summonRefusal({ seatedOk: true });
  if (why) {
    toast(`${why}.`, 3);
    return false;
  }
  if (vehicles.active) vehicles.exit({ force: true });
  // (Round 13) A ground vehicle (the tanks, the missile truck): parked on the
  // ground a few blocks ahead, the player straight in it.
  const groundDef = VehicleManager.summons[kind];
  if (groundDef && (!groundDef.alt || groundDef.ground)) {
    // (The first open spot ahead, then round about: trees and houses are in the way now and then.)
    const p0 = player.position;
    const say = vehicles.onMessage;
    let gv = null;
    let last = "";
    vehicles.onMessage = (t) => (last = t);
    for (const d of [9, 14, 20, 28]) {
      for (const a of [0, 0.6, -0.6, 1.3, -1.3, 2.2, -2.2, Math.PI]) {
        const yaw = player.yaw + a;
        const gx = p0.x - Math.sin(yaw) * d;
        const gz = p0.z - Math.cos(yaw) * d;
        // (Round 15: under a roof, the Nether's, the height map is the highest ledge: from the player's level.)
        const gy = world.dimInfo?.ceiling ? p0.y : Math.max(world.heightAt(Math.floor(gx), Math.floor(gz)), SEA_LEVEL) + 1;
        gv = vehicles.summonOnGround(kind, { x: gx, y: gy, z: gz });
        if (gv) break;
      }
      if (gv) break;
    }
    vehicles.onMessage = say;
    if (!gv) {
      toast(`${last || "No room here"}.`, 3);
      return false;
    }
    vehicles.enter(gv);
    audio.playNotice();
    toast(`${gv.name}: you're in!`, 3);
    return true;
  }
  const p = player.position;
  const ground = Math.max(world.heightAt(Math.floor(p.x), Math.floor(p.z)), SEA_LEVEL);
  // (Round 15) Under the Nether's roof: the open air above the player (vehicles.skyY), or no room.
  const skyY = (want) => vehicles.skyY(p, want, 8);
  if (skyY(kind === "ufo" ? 200 : 215) === null) {
    toast("No room to fly here: find a bigger cavern.", 3);
    return false;
  }
  removePlayerJets();
  let v;
  if (kind === "ufo") {
    const design = UFO_DESIGNS[Math.floor(Math.random() * UFO_DESIGNS.length)];
    const radius = [4, 5.5, 7, 9, 12][Math.floor(Math.random() * 5)];
    v = vehicles.create("ufo", { design, seed: Math.floor(Math.random() * 1e6), radius, pos: [p.x, skyY(Math.min(200, Math.max(ground + 40 + radius, p.y + 30))), p.z], yaw: player.yaw });
  } else if (kind === "warp") {
    // (Round 16) The Warp Saucer (js/warp-saucer.js): a UFO with a warp drive, for space.
    v = vehicles.create("ufo", { ...VehicleManager.summons.warp.data(), pos: [p.x, skyY(Math.min(200, Math.max(ground + 46, p.y + 30))), p.z], yaw: player.yaw });
  } else {
    if (!JET_TYPES[kind]) return false;
    const cfg = vehicles.config.jet;
    const alt = kind === "b2" ? 100 : 75;
    v = vehicles.create("jet", { jetType: kind, pos: [p.x, skyY(Math.min(215, Math.max(ground + alt, p.y + 45))), p.z], yaw: player.yaw, airborne: true, speed: cfg.maxSpeed * 0.62 * (JET_TYPES[kind].speed ?? 1), throttle: 0.75 });
    if (v) v.isPlayerJet = true;
  }
  if (!v) return false;
  v.keep = true; // (never evicted by the vehicle cap)
  v.calledIn = true;
  if (v.type === "jet") playerJet = v;
  vehicles.enter(v);
  audio.playNotice();
  toast(kind === "ufo" ? `${UFO_DESIGN_NAMES[v.design] || "UFO"}: you're in the air! J: jump to space and warp (faster than light).` : `${JET_TYPES[kind].name}: you're in the air!`, 3); // (Round 16: the Warp Saucer's)
  return true;
}
// The call-ins show in the pause menu in Creative only (Round 13: in a
// Survival world's too: its Creative has the aircraft).
function refreshCallIns() {
  document.getElementById("pause-callins")?.classList.toggle("hidden", !player.creative || mp.mode === "dogfight");
  refreshTeleports(); // (Round 18)
}
for (const b of document.querySelectorAll("#pause-callins [data-callin]")) {
  b.addEventListener("click", () => {
    if (callIn(b.dataset.callin)) requestLock();
  });
}
// ---------- (Round 18) Creative's one-click teleports ----------
// The pause menu's Creative part (#pause-teleports): home (the Overworld's
// spawn, the bed if there is one), the Nether (at a portal of yours near
// where you are, else safe ground), the End (its obsidian platform), the
// Moon, Mars, Mercury and Venus (the last landing there, else the middle of
// the map, on solid ground). The dimensions engine's own travel (the
// loading screen, the safe spot): online each player goes alone, as
// through a portal (the host's room stays where it is). A vehicle you sit
// in comes along when it fits there (an aircraft in the air above you, a
// ground vehicle parked beside you, you back at the controls); else it
// stays where it was and you arrive on foot.
const TELEPORT_DIMS = ["overworld", "nether", "end", "moon", "mars", "mercury", "venus"];
let teleportCarry = null; // { v, data, dim }: the vehicle going along, until the arrival
// Why there is no teleporting in this world (the buttons' tooltip), or null.
function teleportUnavailable() {
  if (!dims.enabled || CANYON) return "This world has no other dimensions";
  return null;
}
// Why not just now, or null.
function teleportRefusal() {
  const no = teleportUnavailable();
  if (no) return no;
  if (!player.creative) return "Teleports are Creative's";
  if (gameState === "start" || player.dead || gameState === "dead") return "Not now";
  if (mp.mode === "dogfight") return "Not in a dogfight";
  if (space.solar?.active) return "Not out in space: land first (or fly there)";
  if (dims.pending || teleportCarry) return "Already on the way";
  return null;
}
// (A vehicle that can go along: yours, whole, not a rocket or an alien machine.)
function canCarry(v) {
  return !!v && v.alive && !v.puppet && !v.enemy && !v.unusable && ["jet", "ufo", "heli", "tank", "tel", "aapark"].includes(v.type);
}
function teleportTo(dim) {
  const why = teleportRefusal();
  if (why) {
    toast(`${why}.`, 3);
    return false;
  }
  if (!TELEPORT_DIMS.includes(dim) || !DIMS[dim]) return false;
  const v = vehicles.active;
  if (v) {
    const locked = vehicles.exitLocked?.();
    if (locked) {
      toast(locked, 3);
      return false;
    }
  }
  const carry = canCarry(v) ? { v, data: v.serialize(), dim } : null;
  if (v) vehicles.exit({ force: true });
  const ok = teleportTravel(dim);
  if (!ok) {
    if (v && v.alive && !vehicles.active) vehicles.enter(v);
    toast("The teleport didn't work here.", 3);
    return false;
  }
  teleportCarry = carry;
  toast(`To ${DIMS[dim].name}...`, 2);
  return true;
}
// The travel itself (the dimensions engine), from where the player is.
function teleportTravel(dim) {
  const here = dims.dim;
  const p = player.position;
  if (dim === "overworld") return dims.toSpawn();
  if (dim === "end") return dims.travel("end", END_PLATFORM.x + 0.5, END_PLATFORM.y + 1, END_PLATFORM.z + 0.5, { place: "endPlatform", yaw: Math.PI / 2 });
  if (dim === "nether") {
    // (From the Overworld or the Nether: where you are; from anywhere else: home's spot.)
    const s = { x: spawnX, z: spawnZ };
    const from = here === "overworld" || here === "nether" ? here : "overworld";
    const bx = from === here ? p.x : s.x + 0.5;
    const bz = from === here ? p.z : s.z + 0.5;
    const x = scaleBetween(from, "nether", bx);
    const z = scaleBetween(from, "nether", bz);
    const y = here === "nether" ? Math.max(34, Math.min(110, p.y)) : 64;
    // (A portal of yours there, found as vanilla's search would: you come out of it.)
    const found = dims.nearestPortal("nether", x, y, z, 128);
    if (found) return dims.travel("nether", found[0] + 0.5, found[1], found[2] + 0.5, { place: "portal", kind: "nether", found: true });
    return dims.travel("nether", x, y, z, { place: "safe" });
  }
  // The planets: the last landing there, else the map's middle; on its ground.
  const site = space.sites?.[dim];
  const x = site ? site[0] + 0.5 : 0.5;
  const z = site ? site[2] + 0.5 : 0.5;
  const y = world.terrainOf(dim).heightAt(Math.floor(x), Math.floor(z)) + 1;
  return dims.travel(dim, x, Number.isFinite(y) ? y : 80, z, { place: "safe" });
}
// Each frame: the vehicle that went along is set down once the player is there.
function updateTeleportCarry() {
  const c = teleportCarry;
  if (!c || dims.pending) return;
  teleportCarry = null;
  if (player.dead || dims.dim !== c.dim || vehicles.active || !vehicles.has(c.v) || !c.v.alive) return;
  const nv = carriedVehicle(c);
  if (!nv) {
    toast(`No room for the ${c.v.name} here: it stayed where it was.`, 4);
    return;
  }
  vehicles.remove(c.v);
  vehicles._addSummoned(nv);
  vehicles.enter(nv);
}
// The vehicle made again here from its data: an aircraft in the air above
// the player (a UFO hovering, a jet flying), a ground vehicle (or a
// helicopter) on open ground beside them; null if it fits nowhere.
function carriedVehicle(c) {
  const cls = VehicleManager.types[c.data.type];
  if (!cls) return null;
  const p = player.position;
  const yaw = player.yaw;
  const data = { ...c.data, yaw };
  delete data.q;
  delete data.dim;
  delete data.airborne;
  delete data.parkKey;
  const make = (x, y, z, extra = {}) => {
    const v = new cls(vehicles, { ...data, ...extra, pos: [x, y, z] });
    v.dim = vehicles.here;
    return v;
  };
  const roof = !!world.dimInfo?.ceiling;
  if (c.data.type === "jet" || c.data.type === "ufo") {
    const base = roof ? p.y : vehicles.groundBelow(p.x, WORLD_HEIGHT - 1, p.z);
    const want = Math.min(210, Math.max(base + (c.data.type === "jet" ? 60 : 30), p.y + 30));
    const y = vehicles.skyY(p, want, 8);
    if (y !== null) {
      const v = c.data.type === "jet" ? make(p.x, y, p.z, { airborne: true, speed: (vehicles.config.jet?.maxSpeed || 200) * 0.62, throttle: 0.75 }) : make(p.x, y, p.z);
      if (vehicles._roomFor(v, yaw)) {
        if (v.type === "jet") {
          v.vel.copy(v.forward(new THREE.Vector3())).multiplyScalar(v.cfg.maxSpeed * 0.62);
          v.throttle = 0.75;
        }
        v._place?.();
        return v;
      }
      v.dispose();
    }
  }
  // On the ground beside the player: the first open spot round about.
  for (const d of [7, 10, 14, 19, 25]) {
    for (const a of [0, 0.7, -0.7, 1.5, -1.5, 2.3, -2.3, Math.PI]) {
      const gx = p.x - Math.sin(yaw + a) * d;
      const gz = p.z - Math.cos(yaw + a) * d;
      if (!world.getChunk(Math.floor(gx) >> 4, Math.floor(gz) >> 4)) continue;
      const g = vehicles.groundBelow(gx, roof ? p.y + 4 : WORLD_HEIGHT - 1, gz);
      if (g <= 0 || Math.abs(g - p.y) > 10) continue;
      if (IS_WET[world.getBlock(Math.floor(gx), Math.floor(g - 1), Math.floor(gz))]) continue;
      const v = make(gx, g, gz);
      v.pos.y = g + (v.bottom || 0) + (v.type === "jet" ? 0 : 0.3);
      if (v.type === "jet" && typeof v._contacts === "function") {
        const ct = v._contacts(yaw);
        if (ct) v.pos.y = Math.max(v.pos.y, ct.centerY);
      }
      if (!vehicles._roomFor(v, yaw)) {
        v.dispose();
        continue;
      }
      v.settle?.(true);
      v._place?.();
      return v;
    }
  }
  return null;
}
function refreshTeleports() {
  const box = document.getElementById("pause-teleports");
  if (!box) return;
  const no = teleportUnavailable();
  for (const b of box.querySelectorAll("[data-teleport]")) {
    b.disabled = !!no;
    b.title = no || b.dataset.tip || "";
  }
  // (A disabled button shows no tooltip in every browser: the row says it too.)
  box.title = no || "";
}
for (const b of document.querySelectorAll("#pause-teleports [data-teleport]")) {
  b.dataset.tip = b.title;
  b.addEventListener("click", () => {
    if (teleportTo(b.dataset.teleport)) requestLock();
  });
}
// A jet that is destroyed right after landing on its strip (something in the
// way we didn't see) is replaced by one in the air, so a call never ends
// with no jet at all.
let jetWatchT = 0;
let jetSpawnAirborne = null;
function updateJetWatch(dt) {
  if (jetWatchT <= 0) return;
  jetWatchT -= dt;
  if (playerJet && !playerJet.alive && !vehicles.active && !player.dead && jetSpawnAirborne) {
    jetWatchT = 0;
    removePlayerJets();
    playerJet = jetSpawnAirborne();
    toast("Your jet had to be replaced: it arrives in the air.", 3);
  }
}

// Entering and leaving vehicles.
vehicles.onEnter = (v) => {
  if (v.type === "jet" && !v.isEnemyJet && !vehicles.restoring) stats.add("jetsCalled"); // ("Jets flown"; not a reload's return to the seat)
  airports.boarded(v);
  chord.reset();
  interaction.release();
  weapons.cancel();
  player.mouseCapture = (e) => vehicles.mouseMove(e.movementX, e.movementY);
  document.body.classList.add("in-vehicle");
  if (v.boardedWreck) {
    stats.add("ufosBoarded");
    v.boardedWreck = false;
  }
  playerDirty = true;
};
vehicles.onExit = () => {
  player.mouseCapture = null;
  document.body.classList.remove("in-vehicle");
  vehicles.releaseAll();
  player.syncCamera();
  playerDirty = true;
};
// (Round 23) P (or F5) for the views, the hints, the cockpits' upkeep, the skins.
const cameraViews = installCameraViews({ player, vehicles, avatar, settingsPanel, getState: () => gameState });
vehicles.onPilotKilled = (cause, v) => {
  // (Online: shot down by another player lately, or crashed while they were on your tail.)
  if (v.lastHitByPid && v.lastHitByPid !== net.pid && performance.now() - (v.lastHitByT ?? 0) < 12000) {
    player.damage(9999, `pvp@${v.lastHitByPid}`, { pierce: true });
    return;
  }
  // (Round 9: the message names what brought it down: a fighter, a UFO, fire from the ground, a crash.)
  player.damage(9999, pilotCause(v.type, cause), { pierce: true });
};
vehicles.onPilotHurt = () => {
  hud.hurt();
  audio.playHurt();
};
interaction.weapons = weapons;
interaction.combat = mobs;
// (Round 11) Using creatures with what's in hand (shears, a bucket, food,
// bones, a villager's trades: mobs.js useMob), and the trade screen beside
// the inventory (js/trading.js; it closes with the inventory screen).
mobs.inventory = inventory;
interaction.onUseMob = (mob, stack) => (mob.isTransport ? transport.use(mob, stack) : mobs.useMob(mob, stack)); // (Round 12: a boat or a minecart under the crosshair)
const trading = new TradeScreen({ icons, inventory, audio, mobs, player });
trading.onChange = () => markInventoryChanged();
trading.onDrop = (stack) => interaction.throwStack(stack);
trading.onCloseRequest = () => closeInventory();
mobs.onTrade = (session) => {
  if (gameState !== "playing") return false;
  trading.open(session);
  openInventory("inventory");
  if (gameState === "inventory") return true;
  trading.close();
  return false;
};

// A brand new game (mods on) starts with its loadout: Survival basic gear
// (everything else is loot), Creative every weapon, filling the hotbar
// first. It always wins those slots in a new world; a world that started with
// mods off gets it (in free slots) the first time it's played with mods on.
// (Round 9: that is the only time anything is given. Switching between
// Creative and Survival never touches the inventory: see setMode.)
// (Round 11: a Survival world starts empty-handed, like vanilla.)
let loadoutGiven = false;
function fillStartingWeapons(fresh) {
  if (loadoutGiven || !mods.enabled || isVanilla()) return;
  loadoutGiven = true;
  (player.creative ? CREATIVE_LOADOUT : SURVIVAL_LOADOUT).forEach((entry, i) => {
    const [id, n] = Array.isArray(entry) ? entry : [entry, 1];
    if (fresh && i < HOTBAR_SIZE) inventory.slots[i] = makeStack(id, n);
    else if (!inventory.slots.some((s) => s && s.id === id)) inventory.add(id, n);
  });
}

if (savedPlayer) {
  player.setMode(savedPlayer.mode);
  if (savedPos) {
    player.position.set(savedPos[0], savedPos[1], savedPos[2]);
    // Stuck in terrain (e.g. edits lost)? Stand on top instead.
    // Saved high in the air (under a parachute, which isn't saved)? Down on
    // the ground, not a deadly fall. (Saved seated, vehicles.load at the end
    // puts the player back in the seat.)
    // (The sea's surface counts as ground: a swimmer stays up there.)
    const top = world.surfaceY(Math.floor(savedPos[0]), Math.floor(savedPos[2]));
    // (Round 17: stuck means the body inside a block's real shape, not standing
    // on a slab, stairs or a bed, which sent the player up onto the roof; and
    // a body just inside one is freed upward first, a few blocks at most.)
    let stuck = boxInSolid(world, player.position, player.bodyRadius, player.bodyHeight);
    for (let dy = 1; stuck && dy <= 3; dy++) {
      player.position.y = Math.floor(savedPos[1]) + dy;
      stuck = boxInSolid(world, player.position, player.bodyRadius, player.bodyHeight);
    }
    if (stuck || (!player.creative && top >= 0 && savedPos[1] > Math.max(top, SEA_LEVEL) + 3)) {
      player.spawnAt(Math.floor(savedPos[0]), Math.floor(savedPos[2]));
    }
  } else {
    player.spawnAt(spawnX, spawnZ);
  }
  if (Number.isFinite(savedPlayer.yaw)) player.yaw = savedPlayer.yaw;
  if (Number.isFinite(savedPlayer.pitch)) player.pitch = Math.max(-1.55, Math.min(1.55, savedPlayer.pitch));
  if (Number.isFinite(savedPlayer.health)) player.health = Math.max(1, Math.min(MAX_HEALTH, savedPlayer.health));
  if (Number.isFinite(savedPlayer.air)) player.air = Math.max(0, Math.min(MAX_AIR, savedPlayer.air));
  if (Number.isFinite(savedPlayer.absorb)) player.absorption = Math.max(0, Math.min(20, savedPlayer.absorb));
  inventory.load(savedPlayer.inv);
  inventory.loadArmor(savedPlayer.armor);
  if (Number.isInteger(savedPlayer.sel)) inventory.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, savedPlayer.sel));
  // (A save from another day length, e.g. a Survival world's from a 600 s day, keeps its hour.)
  if (Number.isFinite(savedPlayer.time)) {
    const old = Number(savedPlayer.dayLen) || DAY_LENGTH;
    sky.time = ((savedPlayer.time * dayLength()) / old) % dayLength();
  }
  // Worlds from before the loadout flag existed already had their weapons.
  // (An older save's "survivalStash", the inventory set aside in Creative,
  // is no longer used: the inventory a save has is the one it keeps.)
  loadoutGiven = savedPlayer.loadout !== false;
  // (Round 11) The hunger, effects, XP and bed (an older save: full and none; Round 13: in both world types).
  if (vanillaRules()) {
    player.loadSurvival(savedPlayer.surv);
    sleep.load(savedPlayer.bed);
    weather.load(savedPlayer.weather);
  }
  nuke.loadZones(savedPlayer.blastZones);
  entities.load(savedPlayer.items); // (Round 17: the items lying in the world, a death's too)
  waterSim.loadMeta(savedPlayer.water);
} else {
  // (A new world made from the Creative choice starts in Creative.)
  if (NEW_PICK?.mode === "creative") player.setMode("creative");
  // (A new Survival world starts at vanilla's tick 0, 6:00: a whole day to punch
  // trees and build a shelter; a Missions world keeps its 17:50 golden hour.)
  if (isVanilla()) sky.setHours(6);
  player.spawnAt(spawnX, spawnZ);
}
let newWorld = !savedPlayer;
mods.load(savedPlayer?.modStash);
mods.onChange((on) => {
  ufos.setEnabled(ufosHere() && (on || planetHere()));
  vehicles.setEnabled(on); // (Round 15: in every dimension; the Missions layer's rest out of the Overworld, vehicles.away)
  if (!on) mobs.removeKind("alien");
});
// (A Survival world: Mods off for that world, whatever the setting, which is
// left as it is for the Missions worlds.)
mods.set(settings.mods && !isVanilla(), { initial: true });
// (Round 18) A Survival world: its Mods are off for good, but the hand
// weapons are Creative's there too (its palette's Weapons tab has every
// one): taken from the palette they stay in the inventory, in either mode,
// and fire (as a vehicle item placed there does). None are crafted, looted
// or dropped there: crafting, chests and loot still ask itemAllowed.
function keepSurvivalWorldWeapons() {
  if (!isVanilla()) return;
  weapons.enabled = true;
  if (mods.stash.length) mods.restoreItems();
}
keepSurvivalWorldWeapons();
stats.loadWorld(savedPlayer?.stats);

// ---------- Missions, loot, supply crates ----------
const progress = new MissionBoard(); // (Round 16: a Progress with the mission board on top)
progress.load(savedPlayer?.missions, stats.world);
const progressTier = () => progress.tier(stats.world);
const myItems = () => {
  const set = new Set();
  for (const s of inventory.slots) if (s) set.add(s.id);
  for (const a of inventory.armor) if (a) set.add(a.id);
  return set;
};
// What loot rolls count as "already owned". Online it is what *every* player
// has (js/net/coop.js): loot is shared, so a weapon a friend still lacks can
// drop from your kill for them to pick up, and the group ends up equipped alike.
let mpLate = null; // (the multiplayer facade, made further down)
let transport = null; // (Round 12: the boats and minecarts, made further down)
const ownedItems = () => (mpLate?.active && mpLate.coop?.groupOwned ? new Set(mpLate.coop.groupOwned) : myItems());
// (Round 10) Chests (js/chests.js): a village chest's loot follows the
// chain's tier and what you have; their contents are saved with the world.
const chests = interaction.chests;
chests.getTier = progressTier;
chests.getOwned = ownedItems;
chests.load(savedPlayer?.chests);
mobs.loadKept(savedPlayer?.mobs);
invScreen.chests = chests;
invScreen.onCloseRequest = () => closeInventory();
interaction.onOpenChest = (x, y, z) => {
  invScreen.chestPos = [x, y, z];
  openInventory("chest");
};
// (Round 11) Furnaces (js/furnace.js): they smelt while their ground is
// loaded, saved with the world like the chests. The crafting table's and the
// furnace's screens open from their blocks (js/content/containers.js).
const furnaces = new Furnaces({ world, scene, effects }); // (Round 12: and the campfires' food and smoke)
furnaces.onDrop = chests.onDrop;
furnaces.load(savedPlayer?.furnaces);
invScreen.furnaces = furnaces;
invScreen.world = world;
interaction.onOpenScreen = (kind, x, y, z) => {
  invScreen.screenPos = [x, y, z];
  openInventory(kind);
};
// (Round 11) Brewing stands (js/brewing.js: saved with the world like the
// furnaces) and thrown bottles: splash potions, the bottle o' enchanting.
// The enchanting table and the anvil spend the player's levels.
const brewing = new BrewingStands({ world });
brewing.onDrop = chests.onDrop;
brewing.onBrewed = () => audio.playSplash?.();
brewing.load(savedPlayer?.brewing);
invScreen.brewing = brewing;
invScreen.player = player;
invScreen.onEnchanted = () => markInventoryChanged();
const potionThrows = new PotionThrows({ scene, world, player, effects, audio, mobs });
// (Round 11) Signs (js/signs.js): their text, saved with the world like the
// chests. Placing one, or a right click on one, opens its editor, which
// takes the controls as the inventory screen does.
const signs = new Signs({ scene, world });
signs.load(savedPlayer?.signs);
signs.onOpen = () => {
  if (gameState !== "playing" || mp.dogfight?.watching) return false;
  chord.reset();
  interaction.release();
  vehicles.releaseAll();
  gameState = "inventory";
  document.exitPointerLock();
  return true;
};
signs.onClose = () => {
  if (gameState !== "inventory") return;
  gameState = "paused";
  requestLock();
};
signs.inGame = () => gameState === "inventory";
// (Round 12) Hoppers, droppers, dispensers, item frames and armor stands
// (js/gadgets.js): what they hold, saved with the world like the chests;
// their screen is the chest's ("box").
const gadgets = new Gadgets({ scene, world, entities, chests, furnaces, brewing, mobs, player, inventory, audio, effects, redstone });
gadgets.onDrop = chests.onDrop;
gadgets.onInventory = () => markInventoryChanged();
gadgets.load(savedPlayer?.gadgets);
invScreen.boxes = gadgets;
gadgets.isChestStore = (id) => IS_STORAGE[id] === 1; // (barrels and shulker boxes too: their items are the Chests store's, js/chests.js)
// Items fall out of a wreck, a fallen alien, an enemy jet: pick them up.
function dropLoot(list, at) {
  for (const [id, n] of list) {
    entities.spawn(id, n, new THREE.Vector3(at.x + (Math.random() - 0.5) * 1.5, at.y + 0.6, at.z + (Math.random() - 0.5) * 1.5), new THREE.Vector3((Math.random() - 0.5) * 4, 4 + Math.random() * 3, (Math.random() - 0.5) * 4));
  }
  if (list.length) stats.add("lootDropped", list.length);
}
// Loot that goes straight into the hold (a ship swallowed by the player's tractor beam).
function giveLoot(list) {
  for (const [id, n] of list) {
    const left = inventory.add(id, n);
    if (left > 0) entities.spawn(id, left, player.position.clone().add(new THREE.Vector3(0, 1, 0)));
  }
  if (list.length) {
    stats.add("lootDropped", list.length);
    toast(`Into the hold: ${list.map(([id, n]) => `${n > 1 ? `${n} x ` : ""}${itemInfo(id)?.name ?? "item"}`).join(", ")}`, 3);
  }
}
hooks.onEnemyJetDown = (jet) => {
  lootFor("enemyjet", null, jet.pos, { into: !!jet.absorbedBy });
};
const crates = new SupplyCrates({ scene, world, player, effects, audio, inventory, entities, progress, stats });
crates.getTier = progressTier;
// (The first crate is the "Supply drop" mission's; after that they come by themselves.)
crates.randomAllowed = () => !progress.enabled || progress.isDone("supply");
crates.onMessage = (t) => toast(t, 5);
// The mission director: sets up each mission in the world and points the marker at its target.
const missionDirector = new MissionDirector({ progress, stats, ufos, mobs, crates, vehicles, enemyJets, airports, terrain: world.terrain, player, sky, toast, weapons, effects, audio, world });
missionDirector.entities = entities;
// (Round 21) The colossus missions (js/mission-colossi.js); their stats and messages.
missionDirector.colossi = colossi;
colossi.onStat = (k, n = 1) => stats.add(k, n);
colossi.onMessage = (t, s) => (missionDirector.toast || toast)(t, s); // (online the host's go to everyone: js/net/coop.js wraps it)
colossi.onLocalMessage = (t, s) => toast(t, s);
// (Round 23) The worm: the mission's, and a rare roaming one in deserts and plains
// (Survival or a Missions world, the Overworld, with UFOs about, no other mission running).
missionDirector.worms = worms;
worms.onStat = (k, n = 1) => stats.add(k, n);
worms.activity = () => (ufos.enabled === false ? 0 : (ufos.config.activity ?? 0.5) / 0.5);
worms.busy = () => !!(missionDirector.enabled && missionDirector.mission && missionDirector.mission.id !== "worm");
// (Round 13) The ground war (js/tanks.js): enemy tanks, AA vehicles and missile launchers, the
// bases' parked tanks, the shells and ballistic missiles. It runs right after the vehicles each frame.
const ground = installGround({ scene, camera, world, player, vehicles, effects, audio, lasers, ufos, mobs, crates, stats, progress, missions: missionDirector, airports, toast, hud, mods });
ground.voice = voice; // (Round 13: the pilot's callouts, js/voice.js)
// (Round 14) The helicopters (js/helis.js): the aliens' gunships, ours parked at the airports and bases, locked until their mission.
const helis = installHelis({ world, player, vehicles, crates, stats, progress, missions: missionDirector, airports, toast, mods });
// (Round 23) The cars (js/cars.js, js/vehicle-car.js): parked Corvettes, the gauges, the drift score, the radio.
const cars = installCars({ world, player, vehicles, audio, effects, stats, toast, missions: missionDirector, get mp() { return mp; }, net, get space() { return space; }, get gameState() { return gameState; } });
// (Round 10) A mission's loot (the crash site's wreck): what a wreck of that
// size gives, at the spot, for whoever gets there (online the host's items are everyone's).
missionDirector.dropLoot = (kind, detail, at) => {
  if (mods.enabled && !player.creative) dropLoot(rollLoot(kind, detail, progressTier(), ownedItems()), at);
};
progress.hold = () => !!progress.mission?.squad && missionDirector.holding();
// (A leader's weapon still on the ground when the game was saved: set out
// again, and the mission waits for it as before.)
for (const d of Array.isArray(savedPlayer?.leaderDrops) ? savedPlayer.leaderDrops : []) {
  if (!Array.isArray(d) || !Number.isInteger(d[0]) || !d.slice(1, 4).every(Number.isFinite) || ownedItems().has(d[0])) continue;
  const it = entities.spawn(d[0], 1, new THREE.Vector3(d[1], d[2], d[3]), new THREE.Vector3(0, 0, 0), { keep: true, pickupDelay: 0 });
  if (it) missionDirector.leaderDropped(it);
}
hooks.onUfoDown = (u, mine) => missionDirector.ufoDown(u, mine);
// (Round 24) An Aces mission's rules for the jets (guns only, the lead pip): the host's director or a guest's mirror.
vehicles.airRules = () => airRules(progress.mission, missionDirector.enabled || !!progress.mirror);
mobs.onWake = () => missionDirector.crewAwake();
hooks.onNuke = (center, R) => missionDirector.nukeDetonated(center, R);
vehicles.onTakeoff = () => stats.add("takeoffs");
progress.onStart = (m) => {
  // (Round 16: a board mission starts at once, when picked.)
  if (progress.board) toast(`${m.retry ? `MISSION (try ${m.retry + 1})` : "MISSION"}: ${m.title}. ${m.text}`, 8); // (Round 17: a retry says so)
  else setTimeout(() => toast(`NEW MISSION ${m.n + 1}/${progress.total}: ${m.title}. ${m.text}`, 7), 6500);
};
// (Round 16) A board mission lost: why, and the way to retry.
// (Round 21) Stop / resume the missions (Shift+M, the setting); the board has its buttons.
function toggleMissionChain(on = !progress.auto) {
  if (player.creative && on) {
    toast("Missions run in the Missions game mode: switch to it in the pause menu first.", 3);
    return;
  }
  progress.setAuto(on);
  toast(on ? "MISSIONS RESUMED: the next one starts right away (Shift+M stops them)." : "MISSIONS STOPPED: none start until you resume them (Shift+M, or M: the board).", 4);
}
settingsPanel.on("missionChain", (v) => {
  if (progress.board && !GUEST && progress.auto !== (v !== false)) progress.setAuto(v !== false);
}, { now: false });
if (settings.missionChain === false && !GUEST) progress.auto = false;
progress.onFail = (m, why) => {
  toast(`MISSION FAILED: ${m.title}. ${why} ${progress.failNote?.() ?? "Press M to retry."}`, 7); // (Round 17: retried by itself, or the next one)
  audio.playNotice?.();
};
// (Round 16) The director calls in the jet a mission gives you (see callJet).
missionDirector.callJet = (type) => {
  if (gameState !== "playing" || vehicles.active || player.dead) return false;
  // (A runway close by, or straight into the air: never a long walk to a far airport.)
  const cfg = vehicles.config.jet;
  const was = cfg.airborne;
  cfg.airborne = was || !airports.runwayNear(player.position.x, player.position.z, 200);
  try {
    callJet(true, type);
  } finally {
    cfg.airborne = was;
  }
  return true;
};
// (testFlags.noMissions: the older test suites check UFO features without the mission chain.)
const testFlags = { noMissions: false };
worms.testFlags = testFlags; // (Round 23: testFlags.noWorm, no roaming worm)
// (Online Dogfight: no missions or supply drops while it lasts.)
let survivalPaused = false;
let progressOffAt = null; // (the mission stats when the chain went off)
// (Round 13) A Missions world's layer (UFOs, missions, supply drops, the
// aircraft) is the Overworld's: off while this player is in the Nether or
// the End (dims.onChange below), back on the way home.
function missionsHere() {
  return (world.dim ?? "overworld") === "overworld";
}
// (Round 18) The UFOs (not the rest of the layer) are on the planets too;
// still none in the Nether, the End or the canyon.
function ufosHere() {
  return ["overworld", "moon", "mars", "mercury", "venus"].includes(world.dim ?? "overworld");
}
// (Round 18) The planets have their UFOs in every world (Creative and Survival
// worlds too, whose Mods are off): only the activity setting's Off stops them.
function planetHere() {
  return ["moon", "mars", "mercury", "venus"].includes(world.dim);
}
// (Round 15) The mission chain's locks on the vehicles (jets, the B-2, UFOs,
// helicopters): while the chain runs, and in the Nether and the End too,
// where it only pauses (vehicles are in every dimension now). Never in Creative.
function chainLocks() {
  return progress.enabled || (!missionsHere() && mods.enabled && !player.creative && !survivalPaused && !isVanilla() && !testFlags.noMissions);
}
helis.locked = () => !player.creative && chainLocks() && !progress.reached(heliMissionId(progress));
// (Round 16) On the mission board the helicopters' lock said how to open it.
// (Round 18) No locks on boarding any more: every vehicle (the airports'
// jets and UFOs, the B-2, the helicopters, the bases' tanks) is boarded in
// every mode and world, whatever the mission chain has reached. The locks
// above still hold back what the chain brings by itself (patrol fighters,
// a jet called by the test hook).
vehicles.canBoard = () => null;
function refreshSurvivalSystems() {
  // (Missions, loot and supply drops are a Missions world's: never in a Survival world.)
  const on = mods.enabled && !player.creative && !survivalPaused && !isVanilla() && missionsHere();
  settingsPanel.setSurvival(!player.creative);
  crates.enabled = on;
  const wasOn = progress.enabled;
  progress.enabled = on && !testFlags.noMissions;
  // (Kills made while the chain is off, e.g. in Creative, don't count toward
  // the mission: its base moves on by what was added meanwhile.)
  if (wasOn && !progress.enabled) progressOffAt = progress._pick(stats.world);
  else if (!wasOn && progress.enabled && progressOffAt) {
    const now = progress._pick(stats.world);
    for (const k in now) progress.base[k] = (progress.base[k] ?? 0) + now[k] - (progressOffAt[k] ?? 0);
    progressOffAt = null;
  }
  // (A guest follows the host's mission chain: js/net/coop.js.)
  missionDirector.enabled = on && !testFlags.noMissions && !GUEST;
  if (!on) crates.clear();
}
mods.onChange(refreshSurvivalSystems);
refreshSurvivalSystems();
// (Saved in Creative: the counts from when the chain went off, not from this load.)
if (progressOffAt && savedPlayer?.missionsOff && typeof savedPlayer.missionsOff === "object") {
  for (const k in progressOffAt) if (Number.isFinite(savedPlayer.missionsOff[k])) progressOffAt[k] = savedPlayer.missionsOff[k];
}
progress.onComplete = (m) => {
  giveMissionReward(m);
  // (Round 10: the mission flagged final, wherever the run has it: always last.)
  if (m.final) setTimeout(showVictory, 2500);
};
// (Round 9) The last mission won: the victory screen (online, for everyone:
// js/net/coop.js), with this world's numbers. The game goes on behind it.
function showVictory() {
  const el = document.getElementById("victory-screen");
  if (!el || !el.classList.contains("hidden")) return;
  const w = stats.world;
  // (A guest keeps no world stats: only this visit's numbers, said so.)
  const rows = [
    ...(GUEST ? [] : [["Missions completed", w.missionsDone]]),
    ["UFOs shot down", w.ufosDown],
    ["Motherships and titans", w.ufosDownBig],
    ["Aliens killed", w.aliensKilled],
    ["Fighters shot down", w.enemyJetsDown],
    ["Deaths", w.deaths],
    ["Play time", formatPlayTime(w.playTime || 0)],
  ];
  document.getElementById("victory-stats").innerHTML = (GUEST ? `<div class="head">Your numbers this session</div>` : "") + rows.map(([k, n]) => `<div>${k}</div><div class="num">${n}</div>`).join("");
  el.classList.remove("hidden");
  audio.playNotice?.();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
document.getElementById("victory-btn").addEventListener("click", () => {
  document.getElementById("victory-screen").classList.add("hidden");
  if (gameState === "paused") requestLock();
});
// A finished mission's reward, into the inventory. (Online every player gets it.)
function giveMissionReward(m) {
  stats.add("missionsDone");
  const owned = ownedItems();
  const names = [];
  for (const [id, n] of m.reward) {
    // A weapon you already have becomes golden apples instead.
    const isWeapon = !!itemInfo(id)?.weapon;
    const give = isWeapon && owned.has(id) ? [ITEM_GOLDEN_APPLE, 2] : [id, n];
    const left = inventory.add(give[0], give[1]);
    if (left > 0) entities.spawn(give[0], left, player.position.clone().add(new THREE.Vector3(0, 1, 0)));
    names.push(`${give[1] > 1 ? `${give[1]} x ` : ""}${itemInfo(give[0])?.name ?? "item"}`);
  }
  toast(`MISSION COMPLETE: ${m.title}. Reward: ${names.join(", ")}`, 6);
  audio.playMissionDone?.();
  markInventoryChanged();
  playerDirty = true;
}

// ---------- Mods screen ----------
const modsCheckbox = document.getElementById("mods-enabled");
modsCheckbox.checked = settings.mods && !isVanilla();
// (Round 11) A Survival world is vanilla: the switch shows off and locked,
// with a note; the setting itself stays the player's, for Missions worlds.
if (isVanilla()) {
  modsCheckbox.disabled = true;
  const note = document.getElementById("mods-world-note");
  if (note) {
    note.textContent = `This is a Survival world (normal Minecraft): Mods are off here. Your Mods setting (${settings.mods ? "on" : "off"}) is kept for your Missions worlds.`;
    note.classList.remove("hidden");
  }
  document.getElementById("mods-tools")?.classList.add("hidden");
}
function refreshModsPills() {
  for (const id of ["settings-mods-state"]) {
    const el = document.getElementById(id);
    el.textContent = mods.enabled ? "ON" : "OFF";
    el.classList.toggle("on", mods.enabled);
  }
}
refreshModsPills();
// (persist false: for the moment only, e.g. a Dogfight's; the setting saved stays the player's.)
// (A mod item held on the inventory screen's cursor goes into the stash with
// the rest when Mods go off: the screen would put it back into a slot.)
function stashCursorMod() {
  const c = invScreen.cursor;
  if (!c || !MOD_ITEMS.has(c.id)) return;
  mods.stash.push({ slot: -1, id: c.id, count: c.count, dur: c.dur });
  invScreen.cursor = null;
}
function setModsEnabled(on, persist = true) {
  if (persist) {
    settings.mods = on;
    persistSettings();
  }
  // (A Survival world: the setting is saved, the world stays without Mods.)
  if (isVanilla()) on = false;
  modsCheckbox.checked = on;
  if (!on) stashCursorMod();
  mods.set(on);
  keepSurvivalWorldWeapons(); // (Round 18)
  if (on && gameState !== "start") fillStartingWeapons(false);
  markInventoryChanged();
  refreshModsPills();
}
modsCheckbox.addEventListener("change", () => setModsEnabled(modsCheckbox.checked));

// Creative tools on the Mods screen: spawn your own UFO (any shape and
// size) to fly, or summon an enemy UFO nearby.
const modsTools = document.getElementById("mods-tools");
modsTools.innerHTML = `
  <div class="subhead">Spawn a UFO to fly (Creative, in game)</div>
  <div class="row"><label for="spawn-ufo-size">Size</label><select id="spawn-ufo-size">
    <option value="4">Small</option><option value="7" selected>Medium</option><option value="14">Large</option><option value="36">Mothership</option></select></div>
  <div class="spawn-grid" id="spawn-ufo-grid"></div>
  <div class="subhead">Summon an enemy UFO (Creative, in game)</div>
  <div class="spawn-grid"><button class="btn" id="summon-ufo">Random UFO</button><button class="btn" id="summon-ufo-attack">One that attacks</button><button class="btn" id="summon-ufo-crash">A crashed one</button></div>
  <div id="mods-tools-note" class="hint"></div>`;
const spawnGrid = document.getElementById("spawn-ufo-grid");
for (const design of UFO_DESIGNS) {
  const b = document.createElement("button");
  b.className = "btn";
  b.textContent = UFO_DESIGN_NAMES[design];
  b.addEventListener("click", () => creativeSpawnUfo(design));
  spawnGrid.appendChild(b);
}
function creativeToolCheck() {
  const note = document.getElementById("mods-tools-note");
  if (isVanilla()) note.textContent = "Not in a Survival world: no UFOs there.";
  else if (!mods.enabled) note.textContent = "Switch mods on first.";
  else if (gameState === "start") note.textContent = "Start playing first: these place things in front of you.";
  else if (!player.creative) note.textContent = "Only in Creative mode (switch it in the pause menu).";
  else return true;
  return false;
}
function inFront(dist, up) {
  const f = player.getForwardVector();
  f.y = 0;
  f.normalize();
  return player.position.clone().addScaledVector(f, dist).add(new THREE.Vector3(0, up, 0));
}
function creativeSpawnUfo(design) {
  // (Round 13: a ship to fly is Creative's in a Survival world too: the vehicles' own check.)
  const why = gameState === "start" ? "Start playing first: these place things in front of you." : vehicles.summonRefusal();
  if (why) {
    document.getElementById("mods-tools-note").textContent = why;
    return;
  }
  const radius = Number(document.getElementById("spawn-ufo-size").value) || 7;
  const pos = inFront(radius + 5, radius * 0.5 + 2);
  const v = vehicles.create("ufo", { design, seed: Math.floor(Math.random() * 1e6), radius, pos: [pos.x, pos.y, pos.z], yaw: player.yaw });
  if (v) toast(`${UFO_DESIGN_NAMES[design]} ready: walk up to it and press F`, 3);
  screens.closeAll();
  requestLock();
}
// (Online the UFOs are the host's: a guest's summons are asked of the host.)
for (const [id, kind, dist, up] of [["summon-ufo", "roam", 60, 30], ["summon-ufo-attack", "attack", 70, 30], ["summon-ufo-crash", "crash", 30, 25]]) {
  document.getElementById(id).addEventListener("click", () => {
    if (!creativeToolCheck()) return;
    const at = inFront(dist, up).toArray();
    if (mp.isClient) mp.coop.summon(kind, at);
    else game.summonUfo(kind, at);
    screens.closeAll();
    requestLock();
  });
}
ui.setWorldType(worldType());
ui.setModeShown(player.mode);
ui.showStartMenu(SEED);
ui.setPlayLabel(savedPlayer ? "Continue" : "Play");
document.getElementById("world-state").textContent = `(${savedPlayer ? "saved" : "new"} ${worldLabel(worldType(), player.mode)})`;
// (Round 11) No missions in a Survival world: no Missions button in its pause menu.
document.getElementById("pause-missions-btn").classList.toggle("hidden", isVanilla());
if (GUEST) {
  // A guest's main menu: into the host's game (the host picks the mode; no new worlds from here).
  ui.setPlayLabel("Join the game");
  document.body.classList.add("mp-guest");
  for (const id of ["new-world-btn", "menu-mp-btn"]) document.getElementById(id).classList.add("hidden");
  document.querySelector("#start-menu .mode-cards")?.classList.add("hidden");
  document.querySelector("#start-menu .mode-select-row")?.classList.add("hidden");
  document.getElementById("world-state").textContent = `(${joinWelcome.hostNick || "the host"}'s world, room ${net.code})`;
  document.getElementById("main-menu-btn").textContent = "Leave game";
  document.getElementById("copy-link-btn").textContent = "Copy invite link";
  // (Until the host's world has arrived.)
  ui.playBtn.disabled = true;
  ui.setPlayLabel("Receiving the world...");
}
// The main menu's background: a slow flyover with a UFO drifting by.
const flyover = new MenuFlyover(scene, world, { effects, audio });
flyover.setCenter(player.position);
// Shoot it: click the saucer that flies by (a few hits and it blows up).
const menuScoreEl = document.getElementById("menu-score");
const menuScoreN = document.getElementById("menu-score-n");
const menuUfoHint = document.getElementById("menu-ufo-hint");
flyover.onScore = (n) => {
  menuScoreN.textContent = String(n);
  menuScoreEl.classList.remove("hidden");
};
const menuNdc = (e) => {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)];
};
ui.startMenuEl.addEventListener("mousedown", (e) => {
  if (gameState !== "start" || e.target !== ui.startMenuEl || e.button !== 0) return;
  audio.ensureStarted();
  const [nx, ny] = menuNdc(e);
  const r = flyover.shoot(nx, ny);
  if (!r) audio.playRicochet?.(30); // a miss: a whiz past
});
ui.startMenuEl.addEventListener("mousemove", (e) => {
  if (gameState !== "start") return;
  const [nx, ny] = menuNdc(e);
  ui.startMenuEl.classList.toggle("aim-ufo", e.target === ui.startMenuEl && flyover.hovering(nx, ny));
});
// The frame rate readout, the advice for slow computers, and rotating tips.
const menuPerf = new MenuPerf({
  fpsEl: document.getElementById("menu-fps"),
  recEl: document.getElementById("fps-recommend"),
  recTextEl: document.getElementById("fps-recommend-text"),
  recBtn: document.getElementById("fps-recommend-apply"),
  tipEl: document.getElementById("menu-tip"),
  tips: isVanilla() ? SURVIVAL_TIPS : MENU_TIPS,
  onApply: (preset) => {
    if (!PRESET_ORDER.includes(preset)) {
      document.getElementById("fps-recommend").classList.add("hidden");
      return;
    }
    ui.startGraphicsSelect.value = preset;
    ui.startGraphicsSelect.dispatchEvent(new Event("change", { bubbles: true }));
  },
});
// (Round 12) The flyover's UFOs and the tips follow the world type the menu
// shows (this one, or the picked card's).
ui.onShownType = (type) => {
  flyover.setUfos(type === "missions");
  menuPerf.setTips(type === "missions" ? MENU_TIPS : SURVIVAL_TIPS);
};
held.setItem(inventory.selectedStack?.id ?? 0, true);

// The inventory as saved: a stack held on the inventory screen's cursor goes
// into a free slot of the copy (close() puts it back; a save before that,
// e.g. the tab closed, would lose it).
function serializeInvWithCursor() {
  const inv = inventory.serialize();
  // (Round 11: and what is in a crafting grid.)
  for (const c of invScreen.heldStacks()) {
    const i = inv.indexOf(0);
    if (i < 0) break;
    inv[i] = encodeStack(c); // (Round 11: with its tag)
  }
  return inv;
}

function playerState() {
  // A dead player is saved as respawned: their items were dropped in the world.
  const p = player.dead ? null : player.position;
  // (Watching a Dogfight: Creative only for the flight; the things kept aside are the player's.)
  const kept = mp.dogfight?.keptInventory;
  return {
    worldType: worldType(),
    gen: terrainGen(), // (Round 13: the terrain's generator, worldtype.js)
    mode: kept ? "survival" : player.mode,
    pos: p ? [round3(p.x), round3(p.y), round3(p.z)] : null,
    yaw: round3(player.yaw),
    pitch: round3(player.pitch),
    health: player.dead ? MAX_HEALTH : player.health,
    air: player.dead ? MAX_AIR : round3(player.air),
    absorb: player.dead ? 0 : player.absorption,
    // (Round 11) A Survival world: food, effects, XP (a dead player: as respawned) and the bed.
    surv: vanillaRules() && !player.dead ? player.serializeSurvival() : undefined,
    bed: vanillaRules() ? sleep.serialize() : undefined,
    weather: vanillaRules() ? weather.serialize() : undefined, // (Round 11) the rain and thunder's cycle
    inv: kept ? kept.slots : serializeInvWithCursor(),
    armor: kept ? kept.armor : inventory.serializeArmor(),
    sel: kept ? kept.sel : inventory.selected,
    time: round3(sky.time),
    dayLen: dayLength(), // (the day the time is on: a Survival world's is vanilla's 1200 s)
    modStash: mods.serialize(),
    loadout: loadoutGiven,
    missions: progress.serialize(),
    chests: chests.serialize(),
    furnaces: furnaces.serialize(),
    brewing: brewing.serialize(), // (Round 11)
    signs: signs.serialize(),
    transport: transport?.serialize(), // (Round 12) the boats and minecarts (every dimension's), and the one the player sits in
    gadgets: gadgets.serialize(), // (Round 12)
    mobs: dims.overworld("mobs", () => mobs.serializeKept({ pending: true })), // (Round 11) bred, fed, shorn or tame animals (a Survival world) (Round 17: those not back yet too)
    vehicles: vehicles.serialize(),
    stats: stats.world,
    blastZones: nuke.serializeZones(),
    items: entities.serialize(), // (Round 17: the items lying in the world, every dimension's; they were lost on a reload)
    xpOrbs: xp.orbs.length ? { d: dims.dim, o: xp.serialize() } : undefined, // (Round 17: the experience orbs here, and where "here" is)
    // (Flowing water's cells: without them a reload turns each into a source.)
    // (Round 12: the Overworld's, wherever the player is; the other dimensions' are in `dims`.)
    water: dims.overworld("water", () => (waterSim.meta.size ? savedWaterMeta() : undefined)),
    leaderDrops: progress.mission?.squad ? missionDirector.serializeDrops() : undefined,
    missionsOff: progressOffAt || undefined, // (saved in Creative: what the mission counts had reached)
    ...dims.serialize(), // (Round 12) the dimension the player is in, the other dimensions' state
    ...space.serialize(), // (Round 15) the landing sites; mid-trip: back at the pad it left from
    end: endGame.serialize(), // (Round 12) the dragon's fight (js/dragon.js)
    ...game.ufoInterior?.saveOverride(), // (Round 23: inside the swallowing UFO: saved on the ground where it happened)
  };
}

// (The flow cells' list is rebuilt only when WaterSim's metaVersion moved, not
// with every 5 s save; without that counter it is rebuilt each time.)
let waterMetaList = null;
let waterMetaVersion;
function savedWaterMeta() {
  const ver = waterSim.metaVersion;
  if (!waterMetaList || ver === undefined || ver !== waterMetaVersion) {
    // (A Survival world's flows reach 7 blocks, about three times the cells: a bigger cap.)
    waterMetaList = waterSim.serializeMeta(vanillaRules() ? 12000 : 3000);
    waterMetaVersion = ver;
  }
  return waterMetaList;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

let playerDirty = false;
let lastPlayerSave = 0;

let saveFailWarned = false; // (the storage-full toast: once a session)
let restoredFromCache = false; // (Round 20: see "pageshow")
let nextEditTry = 0; // (storage full: the edits' next try, see flushSave)
// `force`: try the edits even while backing off (leaving, a menu's save).
function flushSave(force = true) {
  // A guest in someone else's game saves nothing (the host keeps the world).
  // (Round 15: nor does the canyon run: the player's worlds stay as they were.)
  // (Round 17: nor a tab whose world was opened in another tab since: that one saves it now.)
  // (Round 20: nor a page back from the back-forward cache, being reloaded: its world is an old one.)
  if (restoredFromCache) return;
  if (GUEST || CANYON || worldLock?.superseded) {
    pendingSave = false;
    dims.clearDirty();
    lastSaveTime = lastPlayerSave = performance.now();
    stats.save(); // (a guest's own all-worlds totals)
    return;
  }
  let failed = false;
  // (Round 13) The world's own small record first (its type and terrain,
  // storage.js), once: it fits where a player save may not.
  if (!worldRecorded) worldRecorded = saveWorldRecord(SEED, { type: worldType(), gen: terrainGen() });
  if (pendingSave && (force || performance.now() >= nextEditTry)) {
    // (A failed save keeps the edits: the cache holds them all for the next try.)
    // (Round 12: every dimension's that changed, js/dimensions.js.)
    editsFailing = !dims.saveEdits(SEED, encodedEditCache);
    failed = editsFailing;
    pendingSave = failed;
    // (Storage full: the next try in about 30 s, not the whole edit set with
    // every player save.)
    if (failed) nextEditTry = performance.now() + 30000;
    // (A big world's edits take a while to rewrite: about every 10 s while
    // things keep changing, e.g. flowing water. Leaving the page still saves at once.)
    else if (lastEditsBytes > 256 * 1024) nextEditTry = performance.now() + 8000;
  }
  lastSaveTime = performance.now();
  stats.save();
  if (!newWorld || playerDirty) {
    // (Round 20) A part of the state that can't be written (a bug) must not
    // stop this save every 5 s, nor the frame it runs in: said once.
    let state = null;
    try {
      state = playerState();
    } catch (err) {
      if (!stateErrorSaid) console.error("UFO COMBAT: the player's state couldn't be saved", err);
      stateErrorSaid = true;
    }
    const ok = !!state && savePlayer(SEED, state);
    if (state) playerSaveFailed = !ok;
    if (!ok) failed = true;
    playerDirty = !ok;
    newWorld = false;
    lastPlayerSave = performance.now();
  }
  // (Round 20) A full storage keeps a warning up (over the death screen too)
  // with a way to free space (js/storage-ui.js), not one toast a session;
  // the next save that fits takes it away. Edits still waiting for their
  // next try count as failing.
  if (storageUi?.report(!editsFailing && !playerSaveFailed) === "recovered") toast("Saved: there is room again and the world is being saved.", 4);
  else if (failed && !saveFailWarned && (editsFailing || playerSaveFailed)) {
    saveFailWarned = true;
    toast("Browser storage is full: this world can't be saved. Free some space (Free space, at the top).", 8);
  }
}
let editsFailing = false;
let playerSaveFailed = false;
let stateErrorSaid = false;
const storageUi = new StorageUI({
  seed: SEED,
  guest: GUEST || CANYON,
  audio,
  onFreed: () => {
    // (Room again: everything saved now, the edits' back-off over.)
    nextEditTry = 0;
    playerDirty = true;
    flushSave();
  },
});

// (Round 17) The world was opened in another tab (js/world-lock.js): this
// one has stopped saving it; it says so, and "Play here" reloads it from
// the save (taking the world back the same way).
function worldTakenElsewhere() {
  if (document.pointerLockElement) document.exitPointerLock();
  interaction.release();
  vehicles.releaseAll();
  player.keys?.clear?.();
  document.getElementById("world-elsewhere")?.classList.remove("hidden");
}
document.getElementById("world-elsewhere-here")?.addEventListener("click", () => {
  const url = new URL(window.location.href);
  url.searchParams.set("seed", String(SEED));
  window.location.href = url.toString();
});

// Leaving the page mid-game (e.g. Ctrl+W while sprinting with Ctrl) asks
// for confirmation first; the world is saved either way.
// A page closed or reloaded while it was still responsive (e.g. during shader
// compilation, or from a background tab that never drew a frame) is not a
// failed start: only a hang or a driver crash, which never gets here, is.
window.addEventListener("pagehide", () => {
  if (!graphicsLost && (!graphicsReady || framesSinceReady < 3)) saveBootRecord({ preset: graphicsPreset, ok: true });
});
// (Round 20: on the death screen too: dead is still mid-game.)
window.addEventListener("beforeunload", (e) => {
  try {
    flushSave();
  } catch (err) {
    console.error("UFO COMBAT: the save on leaving failed", err);
  }
  if ((gameState === "playing" || gameState === "inventory" || gameState === "dead") && !leavingToMenu) {
    e.preventDefault();
    e.returnValue = "";
  }
});
// (Round 20) Back on this page through the browser's Back / Forward with the
// page kept as it was (the back-forward cache): its world is the one it had
// then, older than the save made since (on another page, or by this world
// further on). Playing it on would save that old world over the new one: the
// page is loaded again, from the save.
// (Nothing of the old world is saved on the way: flushSave checks restoredFromCache.)
window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  restoredFromCache = true;
  leavingToMenu = true;
  location.reload();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSave();
});

function markInventoryChanged() {
  playerDirty = true;
  hud.refreshHotbar();
  held.setItem(inventory.selectedStack?.id ?? 0);
}

interaction.onChange = markInventoryChanged;
interaction.onMessage = (t) => toast(t, 2.5);
// (Round 11) A block the player broke: mining's bit of hunger and, in a
// Survival world, an ore's XP (its def's `xp`; only when the tool harvests
// it, as vanilla). An attack that lands costs a little hunger too.
interaction.onBlockBroken = (x, y, z, id, tool, silk) => {
  player.addExhaustion(0.005);
  const spec = oreXp(id);
  // (Round 11: an ore taken whole with Silk Touch gives no experience, as vanilla.)
  if (spec != null && vanillaRules() && !silk && canHarvest(id, tool)) xp.spawn(x + 0.5, y + 0.5, z + 0.5, rollXp(spec));
};
interaction.onAttack = () => player.addExhaustion(0.1);
weapons.onChange = markInventoryChanged;
weapons.onMessage = (t) => toast(t, 1.6);
invScreen.onChange = markInventoryChanged;
invScreen.onDrop = (stack) => interaction.throwStack(stack);
world.onBlockPopped = (x, y, z, id, natural) => interaction.blockPopped(x, y, z, id, natural);
falling.onBreak = (x, y, z, id) => interaction.blockPopped(x, y, z, id);

entities.onPickup = (item) => {
  if (player.dead) return item.count;
  const left = inventory.add(item.id, item.count, item.dur, item.tag);
  if (left < item.count) {
    audio.playPickup();
    markInventoryChanged();
  }
  return left;
};

// (Round 17) A dropped item burnt up in lava or fire (js/entities.js): a puff of smoke and a fizz.
const burnSmoke = new THREE.Color(0.32, 0.31, 0.3);
entities.onBurn = (it) => {
  const p = it.pos;
  for (let i = 0; i < 5; i++) effects.smoke.spawn({ x: p.x + (Math.random() - 0.5) * 0.4, y: p.y + 0.3, z: p.z + (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * 0.6, vy: 1.2 + Math.random(), vz: (Math.random() - 0.5) * 0.6, life: 0.9, size0: 0.25, size1: 0.8, color0: burnSmoke, alpha: 0.5, drag: 1.5 });
  const d = p.distanceTo(player.position);
  if (d < 24) audio.playDistant(d * 0.6, () => audio.playFizz());
};

player.onFlightToggle = (enabled) => audio.playFlightToggle(enabled);

// ---------- Damage, death and respawn ----------
// Online, another player's explosive carries their id ("grenade@3"): the
// message names them ("Blown up by Bob's grenade"). The host's AI (a UFO
// crash, an enemy missile) keeps its own message.
const PLAYER_WEAPONS = { grenade: "grenade", bazooka: "bazooka rocket", airstrike: "airstrike", ufocannon: "UFO cannon", nuke: "nuke", missile: "missile", cannon: "cannon" };
function deathMessage(cause) {
  if (typeof cause === "string" && /^pk@\d+$/.test(cause)) return `Killed by ${mp.playerName(Number(cause.slice(3)))}`;
  // (Round 9 fix: checked before the general "@" rule below, which read it as plain "pvp".)
  if (typeof cause === "string" && /^pvp@\d+$/.test(cause)) return `Shot down by ${mp.playerName(Number(cause.slice(4)))}`;
  if (typeof cause === "string" && cause.includes("@")) {
    const m = /^([a-z_]+?)@(\d+)(_fall)?$/.exec(cause);
    if (m) {
      const [, src, pid, fall] = m;
      const name = mp.playerName(Number(pid));
      if (Number(pid) === net.pid) return DEATH_MESSAGES[src + (fall || "")] || src;
      if (PLAYER_WEAPONS[src]) return fall ? `Sent flying by ${name}'s ${PLAYER_WEAPONS[src]}` : src === "nuke" ? `Caught in ${name}'s nuke` : `Blown up by ${name}'s ${PLAYER_WEAPONS[src]}`;
      return DEATH_MESSAGES[src + (fall || "")] || DEATH_MESSAGES[src] || src;
    }
  }
  // (A "_fall" with no message of its own, e.g. "missile_fall": the blast's.)
  return DEATH_MESSAGES[cause] || DEATH_MESSAGES[baseCause(cause)] || cause || "You died";
}
let lastBlastHitTime = -Infinity;
let lastBlastSource = "grenade";
let deathCause = null;

player.onHurt = (amount, cause) => {
  hud.hurt();
  audio.playHurt();
  playerDirty = true;
};

// (Round 20) Each step of a death on its own: one that throws (a vehicle, a
// trip, a dimension's state) never keeps the death screen away or the save
// from being made; it is reported in the console.
function deathStep(fn) {
  try {
    fn();
  } catch (err) {
    console.error("UFO COMBAT: an error while dying (the death goes on)", err);
  }
}
player.onDeath = (cause) => {
  deathStep(() => stats.add("deaths"));
  // (Round 20) Dead out in space: back to the world first (the craft where it
  // left it). It stayed "in space" before: the respawn drew space, the world idle.
  deathStep(() => space.busy && space.abort());
  deathStep(() => vehicles.active && vehicles.exit({ force: true }));
  deathStep(() => vehicles.parachute.close(player));
  // A fall right after being launched by an explosion was the explosive's doing.
  if (cause === "fall" && performance.now() - lastBlastHitTime < 6000) cause = `${lastBlastSource}_fall`;
  deathCause = cause;
  deathStep(() => audio.playDeath());
  deathStep(() => invScreen.isOpen && invScreen.close());
  deathStep(() => chord.reset());
  deathStep(() => interaction.release());
  // (Dogfight: nothing to drop, and back in a jet in a moment, mouse and all.)
  if (!mp.dogfight?.live) deathStep(dropEverything);
  gameState = "dead";
  clickToPlay.classList.add("hidden"); // (it sits above the death screen)
  hud.showDeath(deathMessage(cause));
  deathStep(() => mp.playerDied?.(cause, deathMessage(cause)));
  if (document.pointerLockElement === canvas && !mp.dogfight?.live) document.exitPointerLock();
  playerDirty = true;
  // (Round 20) Saved at once, as respawned with the things on the ground:
  // whatever the page does next (a reload, a crash, the tab closed), the
  // death costs nothing more than in the game.
  deathStep(() => flushSave());
};

// Everything in the inventory spills out where the player died.
function dropEverything() {
  const at = player.position.clone();
  at.y += 0.8;
  // (Online they land in everyone's world: a friend can bring them back.)
  mp.items.share(() => {
    for (const s of [...inventory.slots, ...inventory.armor, inventory.offhand]) {
      if (!s) continue;
      const vel = new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5);
      entities.spawn(s.id, s.count, at, vel, { dur: s.dur, tag: s.tag, pickupDelay: 2 });
    }
  });
  inventory.clear();
  markInventoryChanged();
  // (Round 11) 7 XP a level (at most 100) as orbs, the rest lost.
  if (vanillaRules()) {
    xp.spawn(at.x, at.y, at.z, deathXp(player));
    resetXp(player);
  }
}

// The column nearest the world spawn with open air (not water) above solid
// ground: a crater may have flooded the original spot.
function safeSpawnColumn() {
  for (let r = 0; r <= 24; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = spawnX + dx;
        const z = spawnZ + dz;
        const top = world.surfaceY(x, z);
        if (top >= 0 && world.getBlock(x, top + 1, z) === BLOCK.AIR && world.getBlock(x, top + 2, z) === BLOCK.AIR) return [x, z];
      }
    }
  }
  return [spawnX, spawnZ];
}

// (Round 9) During a mission (Survival): a random safe spot around the
// mission's location (online, the host's mission: net/coop.js), or null
// (the world spawn).
function missionRespawnSpot() {
  if (player.creative || mp.mode === "dogfight") return null;
  const place = mp.active && net.isClient ? mp.coop?.respawnPlace?.() : missionDirector.respawnPlace();
  return place ? missionDirector.safeSpotAround(place, place.r) : null;
}

// Back in the game after a death: at `at` ([x, z], e.g. next to a friend),
// else around the current mission, else at the world spawn.
function respawn(at = null) {
  if (gameState !== "dead") return;
  // (Killed before ever entering the game: the room's mode and the loadout first.)
  if (!entered) {
    enterGame();
    ui.hideStartMenu();
    flyover.hide();
  }
  hud.hideDeath();
  // (Round 20) A respawn that throws on the way (a dimension, a mission's
  // spot, a bed) still brings the player back, at the world spawn; failing
  // that too, the death screen comes back (it used to vanish, the player
  // left dead with no button: only a reload, the main menu, got out).
  try {
    respawnPlace(at);
  } catch (err) {
    console.error("UFO COMBAT: the respawn failed; back at the world spawn instead", err);
    try {
      if (dims.dim !== "overworld") dims.enterNow("overworld");
      if (player.dead) player.revive();
      world.prepareArea(spawnX + 0.5, spawnZ + 0.5, INITIAL_SYNC_RADIUS);
      player.spawnAt(...safeSpawnColumn());
    } catch (err2) {
      console.error("UFO COMBAT: the respawn failed", err2);
      hud.showDeath(deathMessage(deathCause));
      return;
    }
  }
  streamAround(player.position.x, player.position.z);
  deathCause = null;
  // (Online the UFOs only give this player a moment: the others are still
  // fighting. Round 9: a guest's moment too, which the host's UFOs grant.)
  if (mp.active) {
    if (net.isHost) player.graceUntil = ufos.time + 8;
    else mp.coop?.respawned?.();
  } else ufos.playerRespawned();
  playerDirty = true;
  gameState = "paused";
  audio.ensureStarted();
  // (Still holding the mouse, e.g. a Dogfight respawn: straight back in.)
  if (document.pointerLockElement === canvas) {
    gameState = "playing";
    player.enabled = true;
    ui.showHud(true);
  } else requestLock();
}
// The respawn's place: the dimension, then a friend's spot, the mission's, the bed or the world spawn.
function respawnPlace(at) {
  dims.cancelTravel(); // (Round 20: dead on a travel's loading screen)
  // (Round 12) Back in the Overworld (vanilla), unless next to a friend in this dimension.
  dims.enterNow(Array.isArray(at) ? dims.dim : dims.respawnDimension());
  const spot = Array.isArray(at) ? at : missionRespawnSpot();
  // (Round 11) A Survival world: at the bed, if it is still there with room to stand.
  let bedSpot = null;
  if (!spot && sleep.spawn) {
    world.prepareArea(sleep.spawn[0] + 0.5, sleep.spawn[2] + 0.5, INITIAL_SYNC_RADIUS);
    bedSpot = sleep.respawnSpot();
    if (bedSpot === false) toast("Your home bed was missing or obstructed", 4);
  }
  if (!bedSpot) world.prepareArea(spot ? spot[0] : spawnX + 0.5, spot ? spot[1] : spawnZ + 0.5, INITIAL_SYNC_RADIUS);
  player.revive();
  if (bedSpot) {
    player.position.copy(bedSpot);
    player.velocity.set(0, 0, 0);
    player.knockback.set(0, 0, 0);
    player.resetFall();
  } else if (spot && Number.isFinite(spot[2])) {
    // (Round 12: [x, z, y], a floor found near a friend under the Nether's roof)
    player.position.set(spot[0], spot[2], spot[1]);
    player.velocity.set(0, 0, 0);
    player.knockback.set(0, 0, 0);
    player.resetFall();
  } else if (spot) player.spawnAt(Math.floor(spot[0]), Math.floor(spot[1]));
  else player.spawnAt(...safeSpawnColumn());
  player.yaw = 0;
  player.pitch = 0;
  player.syncCamera();
}
hud.respawnBtn.addEventListener("click", () => respawn());

// Explosions hurt (lethally up close) and shove the player away from the
// blast center with an upward kick, falling off with distance and scaled
// by the size of the blast (a bazooka rocket is 5 grenades wide).
effects.onExplosion = (center, radius, source, info = {}) => {
  // (Round 9) Who caused it: a player's weapon (credit, the PvP rule, their
  // name in a death message) or the world and its AI (a UFO's blast, a
  // crash, an enemy missile, a meteor: nobody's kill, always hurts).
  const byPlayer = isPlayerCause(source);
  // Online, another machine's explosion (info.mirror) only hurts this player and
  // their own vehicle here: what it did to creatures, UFOs and other vehicles
  // was judged where it went off.
  // (Round 9: a guest's world blast, its own aircraft blowing up, reaches the
  // host's creatures and UFOs too, as nobody's kill: the guest's copies of
  // them make no claim for it.)
  const worldBlastHere = !info.mirror || (!byPlayer && net.isHost && mp.active);
  if (worldBlastHere) mobs.explosion(center, radius, byPlayer, source, info);
  // The blast takes the plants with it (the burnt ring too), so none are left floating over the crater.
  if (grass.density > 0 && center.distanceTo(player.position) < 90) grass.clear(center.x, center.z, Math.min(radius + 2.5, 30));
  if (worldBlastHere) ufos.explosion(center, radius, byPlayer);
  if (!info.mirror) {
    // (The aircraft you fly takes a world blast under its real cause, for the
    // pilot's death message: hurtByBlast leaves a seated player alone.)
    for (const v of vehicles.vehicles) vehicles.explosionOn(v, center, radius, byPlayer ? "explosion" : v === vehicles.active ? source : "explosion_other");
    return hurtByBlast(center, radius, source);
  }
  // Another player's blast: their name in the message, and with the host's
  // PvP rule off it doesn't hurt you or your vehicle. (The AI's blasts, which
  // the host sends, always do; Round 9 fix: they used to be stopped by the
  // rule too, and named the host as their cause.)
  const other = info.by && info.by !== net.pid;
  if (other && byPlayer) {
    if (!mp.pvpAllowed()) return;
    source = `${source}@${info.by}`;
    if (vehicles.active && center.distanceTo(vehicles.active.pos) < radius * 2.5) {
      vehicles.active.lastHitByPid = info.by;
      vehicles.active.lastHitByT = performance.now();
    }
  }
  if (vehicles.active) vehicles.explosionOn(vehicles.active, center, radius, byPlayer ? (other ? "explosion_other" : "explosion") : source);
  hurtByBlast(center, radius, source);
};
// (A Survival world's creeper and TNT hurt as vanilla's, by their power;
// the mod weapons keep the grenade curve below.)
const VANILLA_BLAST_POWER = { creeper: 3, tnt: 4, bed: 5, end_crystal: 6, ghast: 1, end_respawn: 5 }; // (Round 12: a bed in the Nether or the End, a ghast's fireball, the dragon's respawn rebuilding a pillar)
// What a blast does to this player on foot: damage close in, and a shove.
function hurtByBlast(center, radius, source) {
  // (Seated, the blast already hit the vehicle: Player.damage would hand it
  // the same hit a second time.)
  if (player.vehicle) return;
  const size = Math.sqrt(radius / GRENADE_RADIUS);
  const offset = player.position.clone();
  offset.y += 0.9; // body center
  offset.sub(center);
  const dist = offset.length();
  const hurtReach = radius * 1.8;
  const power = vanillaRules() ? VANILLA_BLAST_POWER[source] : 0;
  if (power) {
    // vanilla: from the blast to the feet, reach 2 x power (exposure taken as 1)
    const q = 1 - player.position.distanceTo(center) / (2 * power);
    if (q > 0 && !player.dead) {
      let dmg = Math.floor(((q * q + q) / 2) * 7 * 2 * power + 1);
      // (TNT isn't a mob's cause, so its difficulty is applied here; a creeper's is in Player.damage)
      if (source === "tnt" || source === "bed" || source === "end_crystal" || source === "end_respawn") {
        const s = player.mobDamageScale;
        dmg = s <= 0 ? 0 : Math.max(1, Math.round(dmg * s));
      }
      if (dmg > 0 && player.damage(dmg, source, { from: center })) {
        lastBlastHitTime = performance.now();
        lastBlastSource = source;
      }
    }
  } else if (dist < hurtReach && !player.dead) {
    const dmg = Math.floor(30 * size * Math.pow(1 - dist / hurtReach, 1.3));
    if (dmg > 0 && player.damage(dmg, source, { from: center })) {
      lastBlastHitTime = performance.now();
      lastBlastSource = source;
    }
  }
  const reach = radius * 2.2;
  if (dist >= reach || player.dead) return;
  const strength = Math.min(40, (1 - dist / reach) * 22 * size);
  if (dist < 1e-3) offset.set(0, 1, 0);
  offset.normalize();
  offset.y = Math.max(offset.y, 0) + 0.45;
  offset.normalize().multiplyScalar(strength);
  offset.y = Math.min(offset.y, 13 * Math.min(size, 1.6));
  player.applyImpulse(offset);
  if (!player.creative) {
    lastBlastHitTime = performance.now();
    lastBlastSource = source;
  }
}

// ---------- Game mode ----------
function setMode(mode) {
  player.setMode(mode);
  refreshSurvivalSystems();
  ui.setModeShown(player.mode);
  // (Round 9) The inventory is never touched by a switch, either way: what
  // you have stays (things taken in Creative included), nothing is added or
  // taken away, online too (the host's switch is everyone's: net/rules.js).
  playerDirty = true;
  refreshCallIns();
  // (An open inventory shows the new mode's: no Creative palette in Survival.)
  if (invScreen.isOpen) invScreen.open(invScreen.kind, player.creative);
}


ui.modeSelect.addEventListener("change", () => {
  // (Online the room's mode is the host's pick for everyone, as in the pause
  // menu: a local switch would clear the host's crates for every guest.)
  if (mp.active) {
    if (mp.isHost) mp.rules.setMode(ui.modeSelect.value);
    ui.setModeShown(player.mode);
    return;
  }
  setMode(ui.modeSelect.value);
});
ui.pauseModeSelect.addEventListener("change", () => {
  // Online only the host picks the mode (for everyone).
  if (mp.active) {
    if (mp.isHost) mp.rules.setMode(ui.pauseModeSelect.value);
    else {
      ui.pauseModeSelect.value = player.mode;
      toast("The host picks the game mode.", 2.5);
    }
    return;
  }
  setMode(ui.pauseModeSelect.value);
});

// ---------- Graphics ----------
const allWorldMaterials = [world.materials.opaque, world.materials.cutout, world.materials.water, world.materials.cutoutDepth, world.materials.lava, lod.material, grass.material];

// userPick: the player chose this in a menu (so it is remembered, ending any
// session-only step-down). Internal re-applies (resolution changes, the
// start-up call) don't overwrite a saved preset while the session is lowered.
function setGraphics(name, { adoptRenderDistance = false, keepOverrides = true, userPick = false } = {}) {
  graphicsPreset = normalizePreset(name);
  if (userPick) {
    graphicsLowered = false;
    autotune.chosen(); // (Round 12: the player's own choice ends the automatic graphics)
  }
  if (!keepOverrides) settings.gfxOverrides = {};
  const preset = applyPreset(graphicsPreset, {
    overrides: graphicsLowered ? {} : settings.gfxOverrides,
    renderer,
    postfx,
    sunLight,
    sky,
    atlas: world.atlas,
    materials: allWorldMaterials,
    chunkMaterials: world.materials,
    onResize,
    resolutionScale: settings.perf.resolution,
  });
  activePreset = preset;
  lod.configure({ detailDistance: settings.perf.detailDistance > 0 ? settings.perf.detailDistance : preset.detailDistance });
  grass.configure({ level: preset.grass });
  weatherFx.setQuality(graphicsPreset); // (no rain or snow drawn on Low)
  world.setMeshOptions({ fancyLeaves: preset.fancyLeaves });
  // A preset suggests a render distance; it is adopted only while the player
  // hasn't set one of their own (see PROGRESS.md, "Settings persistence").
  if (adoptRenderDistance === "force" || (adoptRenderDistance && !settings.renderDistanceCustom)) {
    settings.renderDistanceCustom = false;
    setRenderDistance(preset.renderDistance);
  }
  ui.startGraphicsSelect.value = graphicsPreset;
  showGraphicsChoice();
  refreshGfxOptions();
  if (!graphicsLowered) {
    settings.graphics = graphicsPreset;
    persistSettings();
  }
  prepareGraphics();
}

// The preset row and its hint: Auto while the tuner picks (Round 12, js/autotune.js).
function showGraphicsChoice() {
  ui.graphicsSelect.value = autotune.on ? "auto" : graphicsPreset;
  ui.graphicsHintEl.textContent = `${autotune.on ? `${autotune.describe()} ` : ""}${describePreset(activePreset)}`;
}

// ---------- Shader preparation ----------
// Compiling the shaders can take a long time on some systems (High and Ultra
// especially, and e.g. on Windows, where browsers translate them for
// Direct3D). Drawn straight away, the first frame would compile them all at
// once, and the page would show nothing, not even the start menu, until that
// was done (or the graphics driver gave up). So the menu goes up first, the
// shaders compile in the background (KHR_parallel_shader_compile, where the
// browser has it) while the world streams in, and the world is drawn once
// they're ready. The same happens after switching presets.
let graphicsReady = false;
let framesSinceReady = 0;
let prepareToken = 0;
const PREPARE_SLOW_MS = 12000; // then suggest a lower preset
const PREPARE_TIMEOUT_MS = 120000; // then draw anyway (shaders compile on first use)
// Stand-ins for the world materials that may have nothing in the scene yet
// (distant tiles arrive from a worker, water and leaves may not be near).
const shaderStandIns = new THREE.Group();
{
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  for (const m of [world.materials.opaque, world.materials.cutout, world.materials.water, world.materials.lava, lod.material, grass.material]) {
    shaderStandIns.add(new THREE.Mesh(g, m));
  }
}

// Warm up the new materials' shaders with the others (see prepareGraphics),
// so the first UFO, beam or jet doesn't stall a frame compiling them.
{
  const warm = new THREE.Group();
  // (The B-2 too: every airport parks one, and its windscreen is a shader of its own.)
  warm.add(createUfoModel("saucer", 1, { castShadow: false }).root, createJetModel().root, createJetModel(1, { type: "f16" }).root, createB2Model().root, createSR71Model().root);
  const beam = new TractorBeam(warm);
  beam.mesh.visible = true;
  beam.pool.visible = true;
  shaderStandIns.add(warm);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Starts compiling the shaders of everything in `root`, for the render
// target currently set (it decides their output format). With parallel
// compilation the promise resolves once they're ready without ever blocking
// the page; without it, they compile in order and the first draw waits for
// whatever isn't done yet.
function compileScene(root, cam) {
  if (renderer.extensions.has("KHR_parallel_shader_compile")) return renderer.compileAsync(root, cam);
  renderer.compile(root, cam);
  return Promise.resolve();
}

// Compiles the shaders this preset draws with, for the targets they draw
// into. Resolves when they're ready.
function compileShaders() {
  const post = activePreset.post;
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(post ? postfx.sceneRT : null);
  scene.add(shaderStandIns);
  const jobs = [compileScene(scene, camera), compileScene(held.scene, held.camera)];
  scene.remove(shaderStandIns);
  renderer.setRenderTarget(prev);
  if (post) jobs.push(postfx.compileAsync(compileScene));
  return Promise.all(jobs);
}

async function prepareGraphics() {
  const token = ++prepareToken;
  graphicsReady = false;
  ui.setPreparing(true);
  saveBootRecord({ preset: graphicsPreset, ok: false }); // until the world has been drawn
  // Let the menu reach the screen before any heavy GPU work.
  await nextFrame();
  await nextFrame();
  if (token !== prepareToken || graphicsLost) return;
  const slow = setTimeout(() => {
    ui.setStartNotice(`${startNotice ? `${startNotice} ` : ""}Preparing the graphics is taking a while; on a slower computer, pick a lower setting.`);
  }, PREPARE_SLOW_MS);
  try {
    await Promise.race([compileShaders(), delay(PREPARE_TIMEOUT_MS)]);
  } catch (err) {
    console.warn("UFO COMBAT: shader warm-up failed, compiling on first use instead", err);
  }
  clearTimeout(slow);
  if (token !== prepareToken || graphicsLost) return;
  ui.setStartNotice(startNotice);
  ui.setPreparing(false);
  graphicsReady = true;
  framesSinceReady = 0;
}

function describePreset(p) {
  const parts = [];
  if (p.cascades.length === 0) parts.push("no shadows");
  else parts.push(`${p.cascades.length > 1 ? `${p.cascades.length}-cascade` : "basic"} ${p.shadowQuality === 3 ? "soft " : ""}sun shadows`);
  if (p.normalMap) parts.push(p.pom ? "3D parallax textures" : "normal-mapped textures");
  if (p.water !== "simple") parts.push(p.water === "ssr" ? "reflective, refractive water" : "refractive water");
  if (p.grass) parts.push("3D grass");
  parts.push(p.post ? "HDR bloom & color grading" : "no post-processing");
  if (p.godRays) parts.push("light shafts");
  if (p.caustics) parts.push("water caustics");
  return `${parts.join(", ")}. Full detail to about ${p.detailDistance + 2} chunks, then simplified terrain. Suggested render distance: ${p.renderDistance}.`;
}

function setRenderDistance(value) {
  renderDistance = clampRenderDistance(value);
  viewRD = renderDistance;
  ui.renderDistanceInput.value = String(renderDistance);
  ui.renderDistanceValueEl.textContent = String(renderDistance);
  updateViewDistance();
  lod.configure({ renderDistance: viewRD });
  settings.renderDistance = renderDistance;
  persistSettings();
}

// ---------- Settings menu ----------

// Individual graphics options: one select per option. The value shown is
// what's in effect (the preset's, unless overridden).
const gfxSelects = {};
const gfxOptionsEl = document.getElementById("gfx-options");
for (const [key, opt] of Object.entries(GFX_OPTIONS)) {
  const row = document.createElement("div");
  row.className = "row";
  const label = document.createElement("label");
  label.textContent = opt.label;
  label.htmlFor = `gfx-${key}`;
  const select = document.createElement("select");
  select.id = `gfx-${key}`;
  for (const [value, text] of opt.choices) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    select.appendChild(o);
  }
  select.addEventListener("change", () => {
    const presetValue = opt.get(resolvePreset(graphicsPreset, {}));
    if (select.value === presetValue) delete settings.gfxOverrides[key];
    else settings.gfxOverrides[key] = select.value;
    setGraphics(graphicsPreset, { userPick: true });
  });
  row.append(label, select);
  gfxOptionsEl.appendChild(row);
  gfxSelects[key] = select;
}

function refreshGfxOptions() {
  for (const [key, opt] of Object.entries(GFX_OPTIONS)) gfxSelects[key].value = opt.get(activePreset);
  document.getElementById("gfx-custom-badge").classList.toggle("hidden", Object.keys(settings.gfxOverrides).length === 0);
}

document.getElementById("gfx-reset-btn").addEventListener("click", () => setGraphics(graphicsPreset, { keepOverrides: false, userPick: true }));

setGraphics(graphicsPreset);

// Picking a preset (in the pause or the start menu) also applies its
// suggested render distance (the slider can still be changed afterwards) and
// clears individual overrides.
for (const select of [ui.graphicsSelect, ui.startGraphicsSelect]) {
  select.addEventListener("change", () => {
    if (select.value === "auto") autotune.enable(); // (Round 12)
    else setGraphics(select.value, { adoptRenderDistance: true, keepOverrides: false, userPick: true });
  });
}

const fpsEl = document.getElementById("fps-counter");
settingsPanel.on("showFps", (v) => {
  fpsEl.style.display = v ? "" : "none";
  document.body.classList.toggle("fps-on", !!v); // (the online chip moves below it)
});

// Controls.
settingsPanel.on("fov", (v) => (player.baseFov = v));
settingsPanel.on("sensitivity", (v) => (player.mouseSensitivity = v));
settingsPanel.on("invertY", (v) => (player.invertY = v));

// Audio: a volume slider per category.
const audioOptionsEl = document.getElementById("audio-options");
const volumeSliders = {};
for (const [key, label] of AUDIO_CATEGORIES) {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML = `<label>${label}</label><input type="range" id="vol-${key}" min="0" max="1" step="0.01" /><span id="vol-${key}-value" class="val"></span>`;
  audioOptionsEl.appendChild(row);
  audio.setVolume(key, settings.volume[key]);
  volumeSliders[key] = SettingsPanel.range(`vol-${key}`, settings.volume[key], (v) => `${Math.round(v * 100)}%`, (v) => {
    settings.volume[key] = v;
    audio.setVolume(key, v);
    persistSettings();
  });
}
settingsPanel.onReset("audio", () => {
  for (const [key] of AUDIO_CATEGORIES) {
    const dv = DEFAULT_SETTINGS.volume[key] ?? 1;
    settings.volume[key] = dv;
    audio.setVolume(key, dv);
    volumeSliders[key].set(dv);
  }
});

// Gameplay: difficulty, creature spawning, time of day.
// (Online as a guest the host's difficulty applies: see js/net/rules.js.)
let hostDifficulty = null;
const difficulty = () => hostDifficulty ?? settings.difficulty;
function applyDifficulty() {
  player.mobDamageScale = DIFFICULTY_DAMAGE[difficulty()] ?? 1;
  player.difficulty = difficulty(); // (Round 11: starving's floor, Peaceful's full food)
  mobs.spawning = settingsPanel.effective("mobSpawning");
  mobs.hostileSpawning = difficulty() !== "peaceful";
  if (difficulty() === "peaceful") mobs.removeHostiles();
}
settingsPanel.on("difficulty", applyDifficulty);
settingsPanel.on("mobSpawning", applyDifficulty);
settingsPanel.on("timeLocked", (v) => (sky.locked = v));
// Zombies: spawn rate (up to an apocalypse), cap and toughness.
for (const k of ["spawnRate", "max", "health", "damage", "daylight"]) {
  settingsPanel.on(`zombies.${k}`, (v) => {
    mobs.zombies[k] = v;
    if (k === "max") mobs.trimZombies();
  });
}
const timeSlider = SettingsPanel.range("time-of-day", sky.hours, formatHours, (v) => {
  sky.setHours(v);
  playerDirty = true;
});

// Graphics: "Reset to defaults" goes back to Auto (Round 12: in an automated
// browser, the default preset, its render distance, and no individual overrides).
settingsPanel.onReset("video", () => {
  if (autotune.automated) setGraphics(DEFAULT_PRESET, { adoptRenderDistance: "force", keepOverrides: false, userPick: true });
  else autotune.enable();
});

// Performance: full-detail distance, far-terrain quality, resolution scale
// and effects detail, plus one-click presets for different computers.
const LOD_QUALITY = { low: 0.55, medium: 1, high: 1.5, ultra: 2, extreme: 3 };
function applyDetailDistance() {
  const d = settings.perf.detailDistance;
  lod.configure({ detailDistance: d > 0 ? d : activePreset.detailDistance });
}
settingsPanel.on("perf.detailDistance", applyDetailDistance);
settingsPanel.on("perf.lodQuality", (v) => lod.configure({ quality: LOD_QUALITY[v] ?? 1 }));
settingsPanel.on("perf.resolution", () => setGraphics(graphicsPreset), { now: false });
settingsPanel.on("perf.effects", (v) => (effectsQuality.scale = { low: 0.35, medium: 0.65, high: 1 }[v] ?? 1));
settingsPanel.on("perf.farView", () => (altViewT = 0), { now: false }); // (Round 17: the far view, updateAltitudeView)

const PERF_PRESETS = {
  potato: { label: "Potato", hint: "Old laptops", graphics: "low", renderDistance: 7, detail: 3, lod: "low", resolution: 0.7, effects: "low" },
  balanced: { label: "Balanced", hint: "Most PCs", graphics: "medium", renderDistance: 12, detail: 0, lod: "medium", resolution: 1, effects: "medium" },
  beautiful: { label: "Beautiful", hint: "Gaming PCs", graphics: "high", renderDistance: 20, detail: 0, lod: "high", resolution: 1, effects: "high" },
  max: { label: "Max", hint: "High-end GPUs", graphics: "ultra", renderDistance: 32, detail: 10, lod: "ultra", resolution: 1, effects: "high" },
  extreme: { label: "Extreme", hint: "Powerful PCs", graphics: "ultra", renderDistance: 72, detail: 14, lod: "extreme", resolution: 1, effects: "high" },
};
const perfPresetsEl = document.getElementById("perf-presets");
// (Round 12) Auto: the best this PC runs smoothly (js/autotune.js).
{
  const btn = document.createElement("button");
  btn.className = "btn";
  btn.dataset.preset = "auto";
  btn.innerHTML = "Auto<small>Best for this PC</small>";
  btn.addEventListener("click", () => autotune.enable());
  perfPresetsEl.appendChild(btn);
}
for (const [key, p] of Object.entries(PERF_PRESETS)) {
  const btn = document.createElement("button");
  btn.className = "btn";
  btn.dataset.preset = key;
  btn.innerHTML = `${p.label}<small>${p.hint}</small>`;
  btn.addEventListener("click", () => applyPerfPreset(key));
  perfPresetsEl.appendChild(btn);
}
function applyPerfPreset(key) {
  const p = PERF_PRESETS[key];
  if (!p) return;
  settings.perf.resolution = p.resolution; // applied by setGraphics below
  settingsPanel.set("perf.detailDistance", p.detail);
  settingsPanel.set("perf.lodQuality", p.lod);
  settingsPanel.set("perf.effects", p.effects);
  settingsPanel.set("perf.resolution", p.resolution);
  setGraphics(p.graphics, { keepOverrides: false, userPick: true });
  // (A performance preset is a whole set, render distance included.)
  settings.renderDistanceCustom = false;
  setRenderDistance(p.renderDistance);
  refreshPerfPresets();
}
function refreshPerfPresets() {
  for (const btn of perfPresetsEl.children) {
    const p = PERF_PRESETS[btn.dataset.preset];
    const match = !p ? autotune.on : !autotune.on && p.graphics === graphicsPreset && p.renderDistance === renderDistance && p.detail === settings.perf.detailDistance && p.lod === settings.perf.lodQuality && p.resolution === settings.perf.resolution && p.effects === settings.perf.effects && Object.keys(settings.gfxOverrides).length === 0;
    btn.classList.toggle("active", match);
  }
}
// (Round 12) A level of the automatic graphics put into effect: not the
// player's choice, the tuner stays on (js/autotune.js).
function applyAutoLevel(lv) {
  graphicsLowered = false;
  settings.perf.resolution = lv.resolution; // applied by setGraphics below
  settingsPanel.set("perf.detailDistance", lv.detail);
  settingsPanel.set("perf.lodQuality", lv.lod);
  settingsPanel.set("perf.effects", lv.effects);
  settingsPanel.set("perf.resolution", lv.resolution);
  setGraphics(lv.graphics, { keepOverrides: false });
  settings.renderDistanceCustom = false;
  setRenderDistance(lv.renderDistance);
  refreshPerfPresets();
}
const fpsRecommendEl = document.getElementById("fps-recommend");
autotune.attach({
  apply: applyAutoLevel,
  toast,
  online: () => mp.active,
  // (a burst of chunks streaming in: a load, a teleport, a new render distance)
  busy: () => (world.genQueue?.length ?? 0) + (world.meshQueue?.length ?? 0) > 24 || lod.busy > 16,
  refresh: () => {
    showGraphicsChoice();
    refreshPerfPresets();
    // (The main menu's "lower graphics" advice is the tuner's job while it is on.)
    if (autotune.on) fpsRecommendEl.classList.add("hidden");
    menuPerf.recEl = autotune.on ? null : fpsRecommendEl;
  },
  panel: settingsPanel,
});
autotune.hooks.refresh();

// Another tab of the game changed the settings: take them over here too, so
// this tab never writes its older copy back over them.
window.addEventListener("storage", (e) => {
  if (e.key !== "ufocombat_v1_settings" || !e.newValue) return;
  let fresh;
  try {
    fresh = normalizeSettings(JSON.parse(e.newValue), SETTINGS_OPTIONS);
  } catch (err) {
    return;
  }
  for (const entry of SCHEMA) settingsPanel.adopt(entry.key, getSettingPath(fresh, entry.key));
  for (const [k] of AUDIO_CATEGORIES) {
    if (settings.volume[k] === fresh.volume[k]) continue;
    settings.volume[k] = fresh.volume[k];
    audio.setVolume(k, fresh.volume[k]);
    volumeSliders[k].set(fresh.volume[k]);
  }
  settings.renderDistanceCustom = fresh.renderDistanceCustom;
  if (fresh.renderDistance !== renderDistance) {
    renderDistance = clampRenderDistance(fresh.renderDistance);
    viewRD = renderDistance;
    settings.renderDistance = renderDistance;
    ui.renderDistanceInput.value = String(renderDistance);
    ui.renderDistanceValueEl.textContent = String(renderDistance);
    updateViewDistance();
    lod.configure({ renderDistance: viewRD });
  }
  if (fresh.mods !== settings.mods) setModsEnabled(fresh.mods);
  autotune.adopt(fresh.autoGraphics); // (Round 12)
  fullscreen.adopt(fresh.fullscreen); // (Round 12: the setting; going fullscreen still takes a click here)
  const gfxChanged = fresh.graphics !== settings.graphics || JSON.stringify(fresh.gfxOverrides) !== JSON.stringify(settings.gfxOverrides);
  if (gfxChanged && !graphicsLowered) {
    settings.gfxOverrides = { ...fresh.gfxOverrides };
    setGraphics(fresh.graphics);
  }
});
function getSettingPath(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

settingsPanel.onReset("performance", () => {
  if (autotune.automated) setGraphics(graphicsPreset);
  else autotune.enable(); // (Round 12: the default is Auto)
  refreshPerfPresets();
});
screens.onOpen["settings-screen"] = () => {
  refreshPerfPresets();
  timeSlider.set(Math.round(sky.hours * 20) / 20);
};

// ---------- Lost graphics device ----------
// After the WebGL context is lost nothing can be drawn: save, step the
// graphics preset down for the next start, and ask for a reload.
let graphicsLost = false;
function onGraphicsLost() {
  if (graphicsLost) return;
  graphicsLost = true;
  graphicsReady = false;
  const lower = lowerPreset(graphicsPreset);
  const hadOverrides = Object.keys(settings.gfxOverrides).length > 0;
  // The saved settings are left alone, and so is the next start: a sleeping
  // laptop, a GPU switch or a driver reset also loses the context, and the
  // next start used to come up one preset lower with the player's own
  // graphics options ignored, which looked exactly like "my settings were
  // reset". (A start that really hangs is still caught by the safe start:
  // its boot record stays not-ok until the world has been drawn.)
  playerDirty = true;
  flushSave();
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById("gpu-lost-preset").textContent = PRESETS[lower].label;
  document.getElementById("gpu-lost-reset").classList.toggle("hidden", !hadOverrides);
  document.getElementById("gpu-lost").classList.remove("hidden");
}
document.getElementById("gpu-lost-reload").addEventListener("click", () => location.reload());
// The player's choice: the next start runs one step lower, for that session
// only (the safe start); the saved settings are not touched.
document.getElementById("gpu-lost-lower").addEventListener("click", () => {
  saveBootRecord({ preset: graphicsPreset, ok: false });
  location.reload();
});

// ---------- Game state / pointer lock ----------
// "start": title menu. "playing": pointer locked, in control. "paused":
// pause menu (or waiting for the pointer to lock again). "inventory": an
// inventory/crafting screen is open (the world keeps running). "dead": the
// death screen.
let gameState = "start";

function requestLock() {
  const result = canvas.requestPointerLock();
  // Newer browsers return a promise that rejects if the lock is refused
  // (e.g. right after Esc); the pause menu then offers to resume.
  if (result && typeof result.catch === "function") result.catch(() => showPause());
  // (Round 12) The Fullscreen setting: this click into the game is the one a page needs to go fullscreen.
  fullscreen.applySetting();
}

function showPause() {
  if (gameState === "start" || gameState === "dead" || gameState === "inventory") return;
  if (document.pointerLockElement === canvas) return;
  // (The online session just ended, or a Dogfight's results are up: their own
  // screen says what now, and its buttons take the mouse.)
  if (mp.ended || !document.getElementById("mp-results").classList.contains("hidden")) {
    if (!mp.ended) {
      gameState = "paused";
      player.enabled = mp.active;
      chord.reset();
      interaction.release();
      vehicles.releaseAll();
      player.keys?.clear?.();
      ui.hidePauseMenu();
      return;
    }
    gameState = "paused";
    player.enabled = false;
    ui.showHud(false);
    return;
  }
  gameState = "paused";
  // (Online the world goes on: the player still falls, swims and can be hurt, just without controls.)
  player.enabled = mp.active;
  chord.reset();
  audio.setJetEngine(0, false, 0, false);
  interaction.release();
  // (A button let go in another window never reaches the page: online the
  // vehicle would keep firing behind the menu.)
  vehicles.releaseAll();
  ui.showHud(false);
  refreshCallIns();
  ui.copyLinkBtn.textContent = mp.active ? "Copy invite link" : "Copy world link";
  ui.showPauseMenu(SEED, renderDistance);
}

// Into the game from the main menu (or, for a guest, straight from joining).
let entered = false; // enterGame has run (respawn checks it)
function enterGame() {
  entered = true;
  voice.clear(); // (Round 13: no callout left over in the browser's speech queue)
  // Online the room decides the mode (Dogfight plays by Survival's rules, in a jet).
  setMode(mp.active ? playerModeOf(mp.mode) : ui.modeSelect.value);
  fillStartingWeapons(newWorld);
  markInventoryChanged();
  if (!GUEST && !CANYON) {
    saveJSON("last", { seed: SEED, type: worldType() });
    rememberWorld();
  }
}

ui.playBtn.addEventListener("click", () => {
  audio.ensureStarted();
  // (Round 11: the other type's card was picked: into that world instead.)
  if (worldPick) {
    // (A saved Missions world opens in its own mode: the Missions card stands for both.)
    openWorld(worldPick.seed, worldPick.type, worldPick.type === "missions" && worldPick.seed !== null ? null : worldPick.mode);
    return;
  }
  enterGame();
  requestLock();
});

// ---------- World types on the main menu (Round 11) ----------
// The last world of each type played ("worlds": { missions, survival } seeds):
// the card of the other type opens it again, or makes a new one.
let worldPick = null; // { type, seed (null: a new world) }: the other type's card
function rememberWorld() {
  if (GUEST) return;
  const rec = loadJSON("worlds") || {};
  if (rec[worldType()] === SEED) return;
  rec[worldType()] = SEED;
  saveJSON("worlds", rec);
}
function rememberedWorld(type) {
  const seed = loadJSON("worlds")?.[type];
  if (!Number.isInteger(seed) || seed < 0 || seed === SEED || !hasSavedWorld(seed)) return null;
  return normalizeWorldType(loadPlayer(seed)?.worldType) === type ? seed : null;
}
if (savedPlayer) rememberWorld(); // (a world from before Round 11 is remembered as it is opened)
// (Round 12) A card is a world type and a mode: Creative is a Survival world's.
function pickWorld(type, mode = "survival") {
  // (Online the room plays this world.)
  if (type && mp.active) {
    toast("The room plays this world: close the room first (Multiplayer), or change the room's mode in its lobby.", 3.5);
    return;
  }
  mode = mode === "creative" ? "creative" : "survival";
  worldPick = type ? { type, mode, seed: rememberedWorld(type) } : null;
  const name = WORLD_TYPE_NAMES[type];
  const inCreative = mode === "creative" ? " in Creative" : "";
  const where = !worldPick ? "" : worldPick.seed !== null ? `Opens your ${name} world (seed ${worldPick.seed})${inCreative} where you left it.` : `Makes a new ${name} world${inCreative} ("New world" below picks its seed).`;
  ui.setPick(worldPick && { type, mode, hint: `${where} ${MODE_HINTS[mode === "creative" ? "creative" : type]}` });
  ui.setPlayLabel(worldPick ? `${worldPick.seed !== null ? "Continue" : "New"} ${mode === "creative" ? "Creative" : name} world` : savedPlayer ? "Continue" : "Play");
}
ui.onPickType = pickWorld;
// Into another world: this one saved, then the page reloads into that one (a
// new world's type and mode go along in its link). A seed that already has a
// saved world opens it as it is, in its own type. (Round 12) The reload goes
// straight into the game, in `mode` (null: the world's own), and opens a room
// in `hostMode` there when the Multiplayer screen asked for one (menu-go.js).
function openWorld(seed, type, mode = "survival", hostMode = null) {
  if (seed === null) seed = randomSeed();
  // (This very world, never played and made again as another type: nothing
  // of it to keep, and a save now would make it its old type again.)
  if (seed !== SEED || entered) flushSave();
  const fresh = !hasSavedWorld(seed);
  saveJSON("last", fresh ? { seed, type, mode } : { seed });
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("seed", String(seed));
  if (fresh) {
    url.searchParams.set("type", type);
    if (mode === "creative") url.searchParams.set("mode", "creative");
  }
  goUrl(url, mode, hostMode);
  window.location.href = url.toString();
}

// A guest lands in the host's world as soon as it has arrived: no main menu.
// (The browser only captures the mouse after a click: "Click to play".)
const clickToPlay = document.getElementById("click-to-play");
function enterAsGuest() {
  if (gameState !== "start") return;
  enterGame();
  ui.hideStartMenu();
  screens.closeAll();
  flyover.hide();
  gameState = "paused";
  player.enabled = true;
  ui.showHud(true);
  clickToPlay.classList.remove("hidden");
}
clickToPlay.addEventListener("click", () => {
  clickToPlay.classList.add("hidden");
  audio.ensureStarted();
  requestLock();
});

// ---------- Menu buttons ----------
const openScreen = (id) => screens.show(id, gameState === "start" ? "start-menu" : "pause-menu");
for (const [btn, id] of [
  ["menu-settings-btn", "settings-screen"],
  ["pause-settings-btn", "settings-screen"],
  // (Round 8: Mods and the key list are reached from Settings.)
  ["settings-mods-btn", "mods-screen"],
  ["settings-keys-btn", "controls-screen"],
  ["pause-stats-btn", "stats-screen"],
  ["pause-missions-btn", "missions-screen"],
  ["new-world-btn", "new-world-screen"],
]) {
  document.getElementById(btn).addEventListener("click", () => {
    audio.ensureStarted();
    audio.playClick();
    openScreen(id);
  });
}
renderControls(document.getElementById("controls-list"));

// New world: an optional seed, then reload into it (the page is built
// around one world's seed).
const newSeedInput = document.getElementById("new-seed");
const newSeedNote = document.getElementById("new-seed-note");
function parseSeedInput() {
  const raw = newSeedInput.value.trim();
  if (raw === "") return null;
  if (/^-?\d+$/.test(raw)) return Math.abs(Number(raw)) % 2147483647;
  // Any text works as a seed too (hashed to a number).
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647;
}
newSeedInput.addEventListener("input", () => {
  const seed = parseSeedInput();
  const old = seed !== null && hasSavedWorld(seed) ? loadPlayer(seed) : null;
  newSeedNote.textContent = old ? `You already have a ${worldLabel(old.worldType, old.mode)} with seed ${seed}: it will be continued where you left it.` : "";
});
// (Round 11) Its type. (Round 12) Survival (the default), Creative (a
// Survival world, in Creative: plain Minecraft) or Missions (the mods add-on;
// its own Creative, with every mod item and the call-ins, is in its pause menu).
const NEW_TYPE_HINTS = {
  survival: "A Survival world: normal Minecraft. You start with nothing; no UFOs, missions, airports, cities or mod weapons. (Creative is in its pause menu too.)",
  creative: "A Survival world in Creative: every block, flight, no damage, in plain Minecraft. The pause menu switches it to Survival any time.",
  missions: "A Missions world: the normal world (everything a Survival world has) with the mods on top: the UFO war, with airports and cities, missions, loot, supply drops, vehicles and the mod weapons. (Its Creative, with every mod item and the call-ins, is in its pause menu.)",
};
let newType = "survival";
function pickNewType(t) {
  newType = NEW_TYPE_HINTS[t] ? t : "survival";
  for (const b of document.querySelectorAll("[data-nwtype]")) b.classList.toggle("active", b.dataset.nwtype === newType);
  document.getElementById("new-type-hint").textContent = NEW_TYPE_HINTS[newType];
}
for (const b of document.querySelectorAll("[data-nwtype]")) b.addEventListener("click", () => pickNewType(b.dataset.nwtype));
// (Opened: the card picked on the main menu.)
screens.onOpen["new-world-screen"] = () => pickNewType(worldPick ? (worldPick.mode === "creative" ? "creative" : worldPick.type) : isVanilla() && player.creative ? "creative" : worldType());
pickNewType(worldType());
document.getElementById("new-world-create").addEventListener("click", () => {
  // (A seed that already has a world: continued as it is, in its own mode.)
  const seed = parseSeedInput() ?? randomSeed();
  openWorld(seed, newType === "missions" ? "missions" : "survival", hasSavedWorld(seed) ? null : newType === "creative" ? "creative" : "survival");
});

// Back to the main menu: save and reload this world's page (the menu
// then offers to continue it).
document.getElementById("main-menu-btn").addEventListener("click", () => {
  // (Round 15) From the canyon run: back to the menu (nothing to save).
  if (CANYON) {
    leavingToMenu = true;
    window.location.href = menuUrl();
    return;
  }
  if (GUEST) {
    mp.leave();
    return;
  }
  if (mp.isHost && net.playerCount > 1 && !window.confirm("Going to the main menu closes the room: everyone else is sent back to their own worlds. Go?")) return;
  playerDirty = true;
  flushSave();
  leavingToMenu = true;
  const url = new URL(window.location.href);
  url.searchParams.set("seed", String(SEED));
  window.location.href = url.toString();
});
let leavingToMenu = false;

// Fullscreen button, F11 / Alt+Enter and the Keyboard Lock API (js/fullscreen.js).
// (Round 20: dead too: a sprint's Ctrl held as R reloads the gun, at the
// moment of death, reloaded the page, to the main menu.)
const fullscreen = new FullscreenControl({ isInGame: () => gameState === "playing" || gameState === "inventory" || gameState === "dead", settings, save: persistSettings });
// With the keyboard locked (fullscreen in Chromium) Esc reaches the page as a
// key press and the browser no longer drops the pointer lock itself: do it here.
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && !e.repeat && fullscreen.keyboardLocked && gameState === "playing" && document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
});

// Esc steps back out of a sub-screen.
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && screens.open) {
    e.preventDefault();
    screens.back();
  }
});

ui.resumeBtn.addEventListener("click", () => {
  audio.ensureStarted();
  requestLock();
});

document.addEventListener("pointerlockchange", () => {
  const locked = document.pointerLockElement === canvas;
  document.body.classList.toggle("pointer-locked", locked);
  player.setLocked(locked);
  if (locked) {
    // (Dead, e.g. a guest killed behind "Click to play": stay dead, so the
    // Respawn button still works; respawn() sees the lock held. The mouse is
    // let go, as onDeath does, so the button can be clicked.)
    if (gameState === "dead") {
      clickToPlay.classList.add("hidden");
      if (!mp.dogfight?.live) document.exitPointerLock();
      return;
    }
    gameState = "playing";
    player.enabled = true;
    clickToPlay.classList.add("hidden");
    ui.hideStartMenu();
    ui.hidePauseMenu();
    screens.closeAll();
    flyover.hide();
    ui.showHud(true);
  } else if (gameState === "playing" || gameState === "paused") {
    showPause();
  }
});
document.addEventListener("pointerlockerror", () => showPause());

function openInventory(kind) {
  // (Watching a Dogfight: no palette, no things to take.)
  if (gameState !== "playing" || mp.dogfight?.watching) return;
  chord.reset();
  interaction.release();
  vehicles.releaseAll();
  gameState = "inventory";
  invScreen.open(kind, player.creative);
  document.exitPointerLock();
}

function closeInventory() {
  if (gameState !== "inventory") return;
  invScreen.close();
  gameState = "paused";
  requestLock();
}

ui.renderDistanceInput.addEventListener("input", () => {
  autotune.chosen(); // (Round 12: and the automatic graphics stop)
  settings.renderDistanceCustom = true; // the player's own choice: presets keep it from now on
  setRenderDistance(ui.renderDistanceInput.value);
});

ui.copyLinkBtn.addEventListener("click", () => {
  if (mp.active) {
    navigator.clipboard?.writeText(inviteUrl(net.code)).catch(() => {});
    toast("Invite link copied", 2);
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("seed", String(SEED));
  // (Round 11: the type too, for a friend who makes this world from the link.)
  if (isVanilla()) url.searchParams.set("type", "survival");
  else url.searchParams.delete("type");
  url.searchParams.delete("mode");
  navigator.clipboard?.writeText(url.toString()).catch(() => {});
  toast("World link copied", 2);
});

// ---------- Keyboard ----------
const DIGIT_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"];

function selectSlot(i) {
  inventory.selected = ((i % HOTBAR_SIZE) + HOTBAR_SIZE) % HOTBAR_SIZE;
  interaction.eating = 0;
  interaction._stopMining(); // (a held button starts again with the new tool's speed, drops and wear)
  weapons.cancel();
  markInventoryChanged();
}

window.addEventListener("keydown", (e) => {
  if (gameState === "inventory") {
    // (F1 / F3 / F5 stay cancelled here too: F5 would reload the page.)
    if (e.code === "F1" || e.code === "F3" || e.code === "F5") {
      e.preventDefault();
      return;
    }
    // (Key repeat: the held E that opened the screen must not close it, nor
    // a held digit swap the slots back and forth.)
    if (e.repeat && (e.code === "KeyE" || e.code === "Escape" || e.code.startsWith("Digit"))) {
      e.preventDefault();
      return;
    }
    if (e.code === "KeyE" || e.code === "Escape") {
      e.preventDefault();
      closeInventory();
    } else if (invScreen.handleKey(e.code, e.ctrlKey)) {
      e.preventDefault();
    }
    return;
  }
  // F1 / F3 / F5 would otherwise open help, find, or reload the page.
  // (Round 23) P changes the view as F5 does (F5 is a media key on many laptops).
  if (e.code === "F1" || e.code === "F3" || e.code === "F5" || isCameraKey(e)) {
    e.preventDefault();
    if (gameState !== "playing" || e.repeat) return;
    if (e.code === "F1") toggleHud();
    else if (e.code === "F3") toggleDebug();
    else if (vehicles.active) toast(`Camera: ${vehicles.cycleCamera()}`, 1.2); // (Round 18: a passenger's cameras too)
    else toast(`Camera: ${FOOT_VIEWS[player.cycleCamera()]}`, 1.2); // (Round 23: say which)
    return;
  }
  if (gameState !== "playing") return;
  // (Round 21) Shift+M: stop the missions (or resume them), on foot or flying.
  if (e.code === "KeyM" && e.shiftKey && !e.repeat && progress.board && !isVanilla()) {
    toggleMissionChain();
    return;
  }
  // In a vehicle the keys fly it (it reads the held keys itself); only F
  // (get out) and its own key presses are handled here.
  if (vehicles.active) {
    if (!e.repeat) vehicles.keyDown(e.code);
    if (e.code === "KeyF" && !e.repeat) vehicles.toggle();
    if (e.code === "KeyI" && !e.repeat) vehicles.toggleInfo();
    return;
  }
  const idx = DIGIT_CODES.indexOf(e.code);
  if (idx !== -1) selectSlot(idx);
  if (e.repeat) return;
  if (mp.dogfight?.watching) return; // (only watching: no dropping, reloading or inventory)
  if (player.sleeping) return; // (Round 11: in bed, Shift gets up first)
  if (e.code === "KeyE") openInventory("inventory");
  else if (e.code === "KeyM" && progress.board && !isVanilla()) {
    // (Round 16) M: the mission board (a Missions world).
    const show = () => setTimeout(() => gameState === "paused" && screens.show("missions-screen", "pause-menu"), 0);
    if (document.pointerLockElement) document.addEventListener("pointerlockchange", show, { once: true });
    document.exitPointerLock();
    if (!document.pointerLockElement) show();
  }
  else if (e.code === "KeyQ") interaction.dropSelected(e.ctrlKey);
  else if (e.code === "KeyF") {
    // (Round 13) F boards a vehicle in reach that this player may fly (in a
    // Survival world: in Creative); otherwise it swaps the hands.
    if (vehicles.wantsF()) vehicles.toggle();
    else if (vanillaRules() && inventory.swapOffhand()) markInventoryChanged();
  }
  else if (e.code === "KeyR") {
    // Reload the weapon in hand early.
    const kind = itemInfo(inventory.selectedStack?.id)?.weapon?.kind;
    if (kind) weapons.startReload(kind);
  }
});

// F1: hide the whole HUD (and the item in hand) for clean screenshots.
let hudHidden = false;
function toggleHud() {
  hudHidden = !hudHidden;
  document.body.classList.toggle("hud-off", hudHidden);
}

// F3: a debug overlay (position, chunk, biome, light, time, rendering stats).
const debugEl = document.getElementById("debug-overlay");
let debugShown = false;
let debugTimer = 0;
function toggleDebug() {
  debugShown = !debugShown;
  debugEl.classList.toggle("hidden", !debugShown);
  debugTimer = 0;
}

// F3: the nearest airport or city (a jet needs a runway: J calls one to it).
function airportLine(p) {
  const a = airports.nearest(airports.far(3500)); // (Round 21: farther in a world of big airports)
  if (!a) return `Airports: none within ${Math.round(airports.far(3500))} blocks`;
  const dx = a.site.x - p.x;
  const dz = a.site.z - p.z;
  const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) / 45) % 8];
  return `Nearest ${a.site.kind === "city" ? "city (with airport)" : "airport"}: ${Math.round(a.dist)} blocks ${dir}  (${a.site.x}, ${a.site.z})`;
}

function updateDebug(dt, frameTime) {
  if (!debugShown) return;
  debugTimer -= dt;
  if (debugTimer > 0) return;
  debugTimer = 0.25;
  const p = player.position;
  const bx = Math.floor(p.x);
  const by = Math.floor(p.y);
  const bz = Math.floor(p.z);
  const light = world.lightAt(p.x, p.y + 0.5, p.z);
  const biomeId = world.terrain?.biomeAt ? world.terrain.biomeAt(bx, bz) : null;
  const biome = BIOME_NAMES[biomeId] ?? biomeId ?? "?";
  const info = renderer.info;
  const target = interaction.target;
  const lines = [
    `MINECLAUDE  ${Math.round(1 / Math.max(1e-3, frameTime))} fps  (sim ${perf.simMs.toFixed(1)} ms, draw ${perf.renderMs.toFixed(1)} ms)  (${graphicsPreset}${Object.keys(settings.gfxOverrides).length ? ", custom" : ""})`,
    `XYZ: ${p.x.toFixed(2)} / ${p.y.toFixed(2)} / ${p.z.toFixed(2)}`,
    `Block: ${bx} ${by} ${bz}   Chunk: ${bx >> 4} ${bz >> 4}  (in chunk ${bx & 15} ${bz & 15})`,
    debugFacing(player.yaw, player.pitch),
    `Biome: ${biome}   Light: sky ${light.sky}, block ${light.block}`,
    `Time: ${formatHours(sky.hours)}${sky.locked ? " (locked)" : ""}${vanillaRules() ? `   Weather: ${weather.kind}` : ""}   Camera: ${["first person", "behind", "in front"][player.cameraMode]}`,
    `World: ${worldType()}   Mode: ${player.mode}${player.flying ? ", flying" : ""}   Difficulty: ${settings.difficulty}${settings.mobSpawning ? "" : ", no spawning"}`,
    ...(vanillaRules() ? [`Food: ${player.food} (saturation ${player.saturation.toFixed(1)}, exhaustion ${player.exhaustion.toFixed(2)})   XP: level ${player.xpLevel} + ${Math.round(player.xpProgress * 100)}% (${player.xpTotal} in all)   Orbs: ${xp.orbs.length}${sleep.spawn ? `   Bed: ${sleep.spawn.join(" ")}` : ""}`] : []),
    `Chunks: ${world.chunks.size} loaded   LOD tiles: ${lod.tiles.size}   Render distance: ${renderDistance}${viewRD !== renderDistance ? ` (${viewRD} at altitude)` : ""}`,
    `Mobs: ${mobs.mobs.length} (zombies ${mobs.countKind("zombie")})   Items: ${entities.items.length}   Plants: ${activePreset.grass ? grass.count ?? 0 : 0}`,
    `UFOs: ${ufos.count} (max ${ufos.maxCount})   Vehicles: ${vehicles.vehicles.length}${vehicles.active ? ` (in ${vehicles.active.name})` : ""}   Mods: ${mods.enabled ? "on" : "off"}`,
    airportLine(p),
    `Draw calls: ${info.render.calls}   Triangles: ${info.render.triangles}   Geometries: ${info.memory.geometries}   Textures: ${info.memory.textures}`,
  ];
  if (target && target.block) lines.push(`Looking at: ${target.block.join(" ")}  (${BLOCK_INFO[target.id]?.name ?? target.id})`);
  debugEl.textContent = lines.join("\n");
}

canvas.addEventListener("wheel", (e) => {
  if (gameState !== "playing") return;
  // (Ctrl is sprint and the UFO's boost: Ctrl+wheel must not zoom the page.)
  if (e.ctrlKey) e.preventDefault();
  if (vehicles.active) {
    vehicles.wheel(e.deltaY);
    return;
  }
  // (A sideways swipe or tilt wheel has no deltaY: no slot change.)
  if (!e.deltaY) return;
  selectSlot(inventory.selected + Math.sign(e.deltaY));
}, { passive: false });

// ---------- Mouse ----------
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// Presses go through the chord detector: both buttons together are the
// binoculars (see binoculars.js), and never mine, place or fire.
const binoculars = new Binoculars(player, world);
settingsPanel.on("binocularZoom", (v) => {
  binoculars.strength = v;
  if (binoculars.active) binoculars.set(true);
});
const chord = new MouseChord({
  press: (button) => interaction.mouseDown(button),
  release: (button) => interaction.mouseUp(button),
  zoom: (on) => binoculars.set(on),
});

// (The mouse's back / forward side buttons would leave the page mid-game.)
// (Round 20: on the death screen and the pause menu too, which have the
// mouse free. A thumb on the back button there left the page for the
// previous one, a main menu, without a word: "dead, and thrown to the menu".)
const isSideButton = (e) => (e.button === 3 || e.button === 4) && gameState !== "start";
document.addEventListener("mousedown", (e) => {
  if (isSideButton(e)) e.preventDefault();
  if (gameState !== "playing") return;
  if (e.button === 1) e.preventDefault();
  if (vehicles.active) {
    vehicles.mouseDown(e.button);
    return;
  }
  if (mp.dogfight?.watching) return; // (no mining or placing in the shared world)
  if (player.sleeping) return; // (Round 11: in bed, hands off; Shift gets up)
  chord.down(e.button);
});

document.addEventListener("mouseup", (e) => {
  if (isSideButton(e)) e.preventDefault();
  vehicles.mouseUp(e.button);
  chord.up(e.button);
});

canvas.addEventListener("click", () => {
  if (gameState === "paused") requestLock();
});

// ---------- Rendering state ----------
const sunWorldPos = new THREE.Vector3();
const lookDir = new THREE.Vector3();
let eyeAdaptation = 1;
let underwater = false;
let waterSurfaceY = 0; // the water surface above the eye, while under water
let dawnDusk = 0; // 1 around sunrise and sunset
let eyeSkyLight = 1; // sky light at the eye (0-1): no light shafts in dark flooded caves
const refractedSun = new THREE.Vector3(0, 1, 0);
const underwaterRayColor = new THREE.Color();
// Drifting particles in the water around the camera.
const motes = new UnderwaterMotes(scene);
let heldLight = { sky: 15, block: 0 };

function updateEnvironment(dt) {
  // The view's position: the eyes, or the third-person camera.
  const eye = player.thirdPerson || gameState === "start" || vehicles.active ? camera.position.clone() : player.getEyePosition();
  lookDir.copy(player.getForwardVector());
  // (The single-player pause menu freezes the world: the time of day too.
  // Wind, water and clouds still move behind it.)
  const timeScale = sky.timeScale;
  if (gameState === "paused" && !mp.active) sky.timeScale = 0;
  sky.update(dt, eye, lookDir);
  sky.timeScale = timeScale;
  worldUniforms.uTime.value += dt;

  // Under water (below the drawn, waving surface): murky blue fog and a
  // tinted, wobbly screen.
  underwater = isUnderwater(world, eye.x, eye.y, eye.z, worldUniforms.uTime.value, worldUniforms.uWaveStrength.value);
  worldUniforms.uUnderwater.value = underwater ? 1 : 0;
  const eyeLight = world.lightAt(eye.x, eye.y, eye.z);
  heldLight = eyeLight;
  const wl = Math.max(0.15, (eyeLight.sky / 15) * sky.daylight + 0.1);
  worldUniforms.uWaterFogColor.value.setRGB(0.03 * wl, 0.135 * wl, 0.15 * wl); // teal murk
  eyeSkyLight = eyeLight.sky / 15;
  // (Round 12) The eye's sky light, eased, for the world shaders: no sky
  // haze or mist in the air of a cave (shaders.js uEyeSky).
  worldUniforms.uEyeSky.value += (eyeSkyLight - worldUniforms.uEyeSky.value) * Math.min(1, dt * 3);
  if (underwater) {
    // The surface above (for the light shafts), and sunlight bent into the water.
    let y = Math.floor(eye.y);
    while (y < WORLD_HEIGHT - 1 && IS_WET[world.getBlock(eye.x, y + 1, eye.z)]) y++;
    waterSurfaceY = surfaceHeight(y, eye.x, eye.z, worldUniforms.uTime.value, worldUniforms.uWaveStrength.value);
    const L = worldUniforms.uLightDir.value;
    const h = Math.hypot(L.x, L.z);
    const hr = h / 1.33;
    refractedSun.set(h > 1e-4 ? (L.x / h) * hr : 0, Math.sqrt(Math.max(0, 1 - hr * hr)), h > 1e-4 ? (L.z / h) * hr : 0);
  }
  motes.update(eye, worldUniforms.uTime.value, underwater, wl, drawingSize.y || window.innerHeight);
  weatherFx.update(dt, eye); // (Round 11: rain, snow, lightning, their sounds)

  // Low mist over the water, thickest around sunrise and sunset.
  const e = worldUniforms.uSunDir.value.y;
  dawnDusk = Math.exp(-((e / 0.2) ** 2));
  const mist = activePreset.mist;
  worldUniforms.uMist.value.set(mist * (0.003 + 0.022 * dawnDusk + 0.006 * worldUniforms.uNight.value), 2.5 + 3 * dawnDusk, 1, SEA_LEVEL + 0.9);

  // Eye adaptation: brighten gradually in dark places (caves, at night), less
  // so when a torch is nearby.
  const ambient = Math.max((eyeLight.sky / 15) * (0.25 + 0.75 * sky.daylight), (eyeLight.block / 15) * 0.9);
  const target = 1 + (1 - ambient) * 0.45;
  eyeAdaptation += (target - eyeAdaptation) * Math.min(1, dt * 1.5);
  // (Round 11) Night Vision (the world shader's light floor) and Respiration (the helmet's).
  // (Round 12: and the dimension's darkest light, js/dim-registry.js lightFloor.)
  worldUniforms.uNightVision.value = Math.max(nightVisionFactor(player), dims.lightFloor);
  player.respiration = armorLevel(inventory.armor, "respiration");

  scene.fog.color.copy(sky.horizonColor);
}

// (Perf) A creature well out of view casts no shadow this frame: its shadow
// can't reach the screen (the margin covers long dawn and dusk shadows), and
// each creature is 6-9 shadow draws, one per moving part. Every creature in
// view keeps its shadow, so nothing on screen changes.
const _castFrustum = new THREE.Frustum();
const _castMatrix = new THREE.Matrix4();
const _castSphere = new THREE.Sphere();
function cullCreatureShadows() {
  if (!renderer.shadowMap.enabled || !activePreset.cascades?.length) return;
  camera.updateMatrixWorld();
  _castMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _castFrustum.setFromProjectionMatrix(_castMatrix);
  const sunY = Math.max(0.1, worldUniforms.uLightDir.value.y);
  for (const m of mobs.mobs) {
    const meshes = m.model?.meshes;
    if (!meshes) continue;
    const h = m.spec?.h || 1;
    _castSphere.center.set(m.pos.x, m.pos.y + h * 0.5, m.pos.z);
    _castSphere.radius = h + Math.min(24, h / sunY) + 2;
    const cast = _castFrustum.intersectsSphere(_castSphere);
    if (m.castsShadow === cast) continue;
    m.castsShadow = cast;
    for (const mesh of meshes) mesh.castShadow = cast;
    m.carryMesh?.traverse((o) => o.isMesh && (o.castShadow = cast));
  }
}

function renderFrame() {
  // (Round 15) In orbit and on the way to a planet: space's own scene, drawn instead of the world.
  if (space.view) return space.render(renderer, activePreset.post ? postfx : null);
  // (Round 12) Out of the sky's sight (a cave) the time of day doesn't change the exposure.
  const exposure = THREE.MathUtils.lerp(1, sky.exposure, worldUniforms.uEyeSky.value) * eyeAdaptation;
  const preset = activePreset;
  cullCreatureShadows();
  sky.material.uniforms.uWriteSkyMask.value = preset.post ? 1 : 0;
  // The item in hand is drawn on top of the world (fresh depth buffer).
  const showHeld = (gameState === "playing" || gameState === "inventory") && !player.thirdPerson && !hudHidden && !binoculars.active && !vehicles.active;
  const overlay = showHeld ? { scene: held.scene, camera: held.camera } : null;
  if (preset.post) {
    sunWorldPos.copy(camera.position).addScaledVector(worldUniforms.uSunDir.value, 400);
    const sunUp = THREE.MathUtils.smoothstep(worldUniforms.uSunDir.value.y, -0.02, 0.12);
    postfx.render(
      scene,
      camera,
      {
        exposure,
        sunWorldPos,
        sunColor: worldUniforms.uSunGlowColor.value,
        // Sunbeams: stronger and wider in the low, hazy light of dawn and dusk.
        raysStrength: underwater ? 0 : (0.85 + 0.7 * dawnDusk) * sunUp,
        raysSpread: 8 - 4.5 * dawnDusk,
        underwaterRays: underwater ? 1.6 * sky.daylight * eyeSkyLight : 0,
        underwaterLight: refractedSun,
        underwaterColor: underwaterRayColor.setRGB(0.55, 0.9, 0.95).multiply(worldUniforms.uLightColor.value),
        surfaceY: waterSurfaceY,
        underwater,
        night: worldUniforms.uNight.value,
        bloomStrength: 0.11,
        time: worldUniforms.uTime.value,
      },
      overlay
    );
  } else {
    renderer.toneMappingExposure = exposure;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    if (overlay) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(overlay.scene, overlay.camera);
      renderer.autoClear = true;
    }
  }
}

// ---------- Debug / test hook ----------
// Exposes live game objects so the headless smoke test (tools/smoke-test.mjs)
// can verify behavior like movement direction, and for poking at the game
// from the browser dev console. Not used by any game code. (Also available
// under its old name, __voxelands, which the older tests use.)
// Frame timing (F3 and the performance tests): exponential averages of the
// main-thread simulation time and the time spent issuing draw calls.
const perf = { simMs: 0, renderMs: 0, maxSimMs: 0 };

// ---------- Multiplayer ----------
// (See js/net/: the session, and one module per part of the game that is
// shared online. Everything goes through this facade.)
const game = {
  THREE,
  // (Round 17) The graphics preset and the render distance (the canyon run's view follows them, js/canyon.js).
  get graphics() {
    return graphicsPreset;
  },
  get renderDistance() {
    return renderDistance;
  },
  SEED,
  GUEST,
  joinWelcome,
  // (Round 11) "missions" | "survival" (worldtype.js; fixed for the page).
  get worldType() {
    return worldType();
  },
  isVanilla,
  world,
  scene,
  camera,
  player,
  inventory,
  entities,
  interaction,
  effects,
  audio,
  sky,
  mobs,
  weapons,
  lasers,
  nuke,
  enemyJets,
  airports,
  airTraffic, // (Round 23)
  squads, // (Round 23)
  vehicles,
  ufos,
  stats,
  progress,
  missions: missionDirector,
  colossi, // (Round 21)
  alienRaces, // (Round 23)
  worms, // (Round 23)
  crates,
  mods,
  settings,
  settingsPanel,
  screens,
  ui,
  hud,
  avatar,
  held,
  falling,
  waterSim,
  natureSim,
  redstone,
  xp,
  sleep,
  toast,
  setMode,
  respawn,
  requestLock,
  flushSave,
  dropLoot,
  giveLoot,
  rollLoot,
  lootFor,
  giveMissionReward,
  showVictory,
  callIn,
  teleportTo, // (Round 18: the pause menu's teleports)
  deathMessage,
  // Online: a player's things (the host keeps a guest's between visits).
  playerData() {
    const p = player.position;
    // (Flying or under a parachute: only the column, the aircraft isn't
    // brought back on a rejoin; applyPlayerData puts them on the ground.)
    const air = vehicles.active || player.parachute || space.busy; // (Round 15: on a trip through space)
    const kept = mp.dogfight?.keptInventory;
    return { inv: kept ? kept.slots : serializeInvWithCursor(), armor: kept ? kept.armor : inventory.serializeArmor(), modStash: mods.serialize(), sel: kept ? kept.sel : inventory.selected, health: player.dead ? MAX_HEALTH : player.health, absorb: player.dead ? 0 : player.absorption, pos: player.dead ? null : [round3(p.x), air ? null : round3(p.y), round3(p.z)], loadout: loadoutGiven, surv: vanillaRules() && !player.dead ? player.serializeSurvival() : undefined, bed: vanillaRules() ? sleep.serialize() : undefined, dim: dims.dim !== "overworld" ? dims.dim : undefined, ...game.ufoInterior?.guestOverride() }; // (Round 23)
  },
  applyPlayerData(d) {
    if (!d || typeof d !== "object") return;
    inventory.load(d.inv);
    inventory.loadArmor(d.armor);
    // (Mod items put away while the host had Mods off: kept with the rest.)
    mods.load(d.modStash);
    if (mods.enabled) mods.restoreItems();
    else mods.stashItems();
    if (Number.isInteger(d.sel)) inventory.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, d.sel));
    if (Number.isFinite(d.health)) player.health = Math.max(1, Math.min(MAX_HEALTH, d.health));
    if (Number.isFinite(d.absorb)) player.absorption = Math.max(0, Math.min(20, d.absorb));
    // (Round 11) The guest's food, XP and bed, kept by the host (Round 13: in both world types).
    if (vanillaRules()) {
      player.loadSurvival(d.surv);
      sleep.load(d.bed);
    }
    loadoutGiven = d.loadout !== false;
    // (Things of their own: a loadout still owed goes into free slots, not over them.)
    newWorld = false;
    markInventoryChanged();
    // (A height high above the ground there, e.g. data saved mid-flight, is
    // dropped: on the ground of that column instead of a deadly fall.)
    if (Array.isArray(d.pos) && d.pos.length === 3 && Number.isFinite(d.pos[0]) && Number.isFinite(d.pos[2])) {
      const [x, y, z] = d.pos;
      dims.enterNow(d.dim); // (Round 12: the dimension they were in)
      world.prepareArea(x, z, INITIAL_SYNC_RADIUS);
      const top = world.surfaceY(Math.floor(x), Math.floor(z));
      // (Round 12: under a roof every floor is under the top one: the height kept.)
      game.teleport(x, Number.isFinite(y) && (world.dimInfo.ceiling || (top >= 0 && y <= Math.max(top, SEA_LEVEL) + 3)) ? y : null, z);
    }
  },
  // Puts this player at (x, z) (on the ground there, or at height y if given and free).
  teleport(x, y, z) {
    world.prepareArea(x, z, INITIAL_SYNC_RADIUS);
    // (Round 17: the body against the blocks' real shapes: on a slab or stairs it isn't stuck, not sent up onto the roof.)
    const stuck = y === null || boxInSolid(world, new THREE.Vector3(x, y, z), player.bodyRadius, player.bodyHeight);
    // (Round 12) Under a roof (the Nether): the floor nearest that height, not the topmost cavern's.
    const roof = stuck && world.dimInfo.ceiling ? dims.safeSpot(x, y ?? 64, z, 6) : null;
    if (roof) {
      player.position.set(roof.x, roof.y, roof.z);
      player.velocity.set(0, 0, 0);
    } else if (stuck) player.spawnAt(Math.floor(x), Math.floor(z));
    else {
      player.position.set(x, y, z);
      player.velocity.set(0, 0, 0);
    }
    player.resetFall?.();
    streamAround(player.position.x, player.position.z);
    player.syncCamera();
  },
  // Respawn next to (x, z) instead of the world spawn (online: near a friend).
  respawnNear(x, z, y) {
    if (gameState !== "dead") return;
    // (Round 12) Under a roof (the Nether): a floor near the friend's height (y), not the topmost cavern's.
    if (world.dimInfo.ceiling && Number.isFinite(y)) {
      world.prepareArea(x, z, 1);
      const s = dims.safeSpot(x, y, z, 3);
      if (s) return respawn([s.x, s.z, s.y]);
    }
    let best = null;
    for (let r = 2; r <= 6 && !best; r++) {
      for (let k = 0; k < 8 && !best; k++) {
        const a = (k / 8) * Math.PI * 2;
        const cx = Math.floor(x + Math.cos(a) * r);
        const cz = Math.floor(z + Math.sin(a) * r);
        world.prepareArea(cx, cz, 1);
        const top = world.surfaceY(cx, cz);
        if (top > 0 && !IS_WET[world.getBlock(cx, top, cz)] && world.getBlock(cx, top + 1, cz) === BLOCK.AIR && world.getBlock(cx, top + 2, cz) === BLOCK.AIR) best = [cx, cz];
      }
    }
    respawn(best ? [best[0] + 0.5, best[1] + 0.5] : [x, z]);
  },
  // Dogfight online: missions and supply drops stop (and come back after).
  setSurvivalPaused(on) {
    survivalPaused = !!on;
    refreshSurvivalSystems();
  },
  // The creative tools' "summon a UFO" (a guest asks the host: js/net/coop.js).
  summonUfo(kind, pos) {
    const at = new THREE.Vector3(pos[0], pos[1], pos[2]);
    if (kind === "attack") {
      const u = ufos.spawn({ pos: at, size: "small" });
      u.state = "react";
      u.reaction = "counter";
      u.timer = 6;
      u.lastSeen = ufos.time;
    } else if (kind === "crash") {
      const u = ufos.spawn({ pos: at, size: "medium" });
      ufos.damage(u, 99999, true);
    } else ufos.spawn({ pos: at });
  },
  ufoKilled,
  mobKilled,
  mobLootKind,
  hooks,
  furnaces,
  trading,
  progressTier,
  ownedItems,
  myItems,
  markInventoryChanged,
  spawn: { x: spawnX, z: spawnZ },
  get gameState() {
    return gameState;
  },
  get difficulty() {
    return difficulty();
  },
  // A guest: the host's difficulty (null: our own again).
  setHostDifficulty(d) {
    hostDifficulty = d;
    const sel = document.getElementById("difficulty");
    if (sel) sel.disabled = d !== null;
    applyDifficulty();
  },
  // The host's Mods switch (a guest's own setting is not touched).
  setModsFromHost(on) {
    modsCheckbox.disabled = true;
    if (isVanilla()) on = false; // (the host's Survival world: no Mods, as for the host)
    if (mods.enabled === on) return;
    if (!on) stashCursorMod();
    mods.set(on);
    keepSurvivalWorldWeapons(); // (Round 18)
    if (on && gameState !== "start") fillStartingWeapons(false);
    markInventoryChanged();
    refreshModsPills();
  },
  setModsEnabled,
  get timeSlider() {
    return timeSlider;
  },
  grass,
  // A guest: the host's world and game state are in.
  onStateLoaded() {
    ui.playBtn.disabled = false;
    ui.setPlayLabel("Join the game");
    refreshPlayLabels();
    hideBootJoin();
    if (GUEST) enterAsGuest();
  },
  // A step of the game while the tab is hidden (the background clock).
  backgroundStep() {
    const ft = clock.getDelta();
    simulate(Math.min(ft, MAX_DT), ft);
  },
  // Back to the controls after a screen that took the mouse (a click on its button).
  resumePlay() {
    clickToPlay.classList.add("hidden");
    audio.ensureStarted();
    if (gameState === "paused" || gameState === "playing") requestLock();
  },
  // The mouse is free (a screen closed without a click): "Click to play".
  showClickToPlay() {
    if (gameState === "paused" && document.pointerLockElement !== canvas) {
      ui.hidePauseMenu();
      clickToPlay.classList.remove("hidden");
    }
  },
  // A room closed from its lobby (net/ui.js): back to the menu under it,
  // which closeAll leaves hidden.
  showMenuAfterLeave() {
    if (gameState === "start") ui.showStartMenu(SEED);
    else if (gameState === "paused") showPause();
  },
  // Leaving the page on purpose (no "are you sure" prompt).
  allowUnload() {
    leavingToMenu = true;
  },
  // (Round 12) A room in a world of the other type (the Multiplayer screen's
  // card): into that world (the last one of the type, else a new one), whose
  // page opens the room as it starts (menu-go.js).
  hostInWorld(type, mode) {
    if (GUEST || mp.active) return;
    type = normalizeWorldType(type);
    openWorld(rememberedWorld(type), type, playerModeOf(mode), mode);
  },
  // A room was opened from a menu: the game mode follows the room's.
  hostStarted(mode) {
    // (Dogfight plays by Survival's rules: a Creative host's pilot could never die.)
    const pm = roomMode(mode, worldType()) ? playerModeOf(mode) : null;
    // (The room plays this world: no other world picked on the main menu.)
    if (worldPick) pickWorld(null);
    if (pm) {
      ui.modeSelect.value = pm;
      ui.pauseModeSelect.value = pm;
      if (gameState !== "start") setMode(pm);
    }
    refreshPlayLabels();
  },
  // The session ended under a guest (the host left, the connection dropped).
  leftOnline() {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    if (gameState === "playing" || gameState === "inventory") gameState = "paused";
    ui.hidePauseMenu();
    ui.showHud(false);
  },
};
const mp = new Multiplayer(net, game);
mpLate = mp;
// (Round 11) Brewing stands (the host's) and thrown bottles online (js/net/brewing.js).
mp.brewing = mp.addModule(new BrewingSync(mp, { brewing, throws: potionThrows }));
mp.addModule(new WeatherSync(mp, weather)); // (Round 11: the host's weather and bolts)
mp.addModule(new SignSync(mp, signs)); // (Round 11: the signs' text online)
mp.addModule(new GadgetSync(mp, gadgets)); // (Round 12: the boxes', frames' and stands' things online)
// (Round 12) The dimensions: the Nether and the End, the travel, their saves and their online part (js/dimensions.js).
const dims = new DimensionManager(game, { lod, distant, signs, brewing, potionThrows, spawners, weather, invScreen, streamAround, mp });
game.dims = dims;
// (Round 13) The Missions layer stays in the Overworld (missionsHere).
dims.onChange.push(() => {
  // (Round 18: UFOs on the planets too; the last dimension's go, its crews and
  // beam with them. A guest's puppets go by DimSync, js/dimensions.js.)
  if (!ufos.puppets) ufos.clear();
  if ((world.dim ?? "overworld") !== "overworld") colossi.clear(); // (Round 21: they are the Overworld's)
  alienFx.clear(); // (Round 23)
  if ((world.dim ?? "overworld") !== "overworld") worms.clear(); // (Round 23)
  ufos.setEnabled(ufosHere() && (mods.enabled || planetHere()));
  ufos.arrive(); // (Round 18: a planet's first ships in sight soon after landing)
  refreshSurvivalSystems();
  game._viewJump = true; // (Round 17: the new dimension's view distance at once, updateAltitudeView)
});
if (dims.sync) mp.addModule(dims.sync);
// (Round 12) Boats and minecarts (js/boats.js, js/minecarts.js: the rails' redstone too), saved with the world, online (js/net/transport.js).
transport = new Transport(game, { dims, mp, invScreen, chests, openInventory: (kind) => openInventory(kind), closeInventory: () => closeInventory() });
transport.load(savedPlayer?.transport);
game.transport = transport;
mp.addModule(new TransportSync(mp, transport));
mp.addModule(new GroundSync(mp, ground)); // (Round 13: the ground war's shots, missiles and kills)
mp.addModule(new HeliSync(mp, helis)); // (Round 14: the gunships' kills, a helicopter's flares)
mp.addModule(new ColossusSync(mp, colossi)); // (Round 21: the host's colossi, a guest's hits)
// (Round 23) Nori, a companion: H to interact, a Creative call-in, her setting (js/companion.js; online js/net/companion.js).
const companion = installCompanion(game, { mp, transport: () => transport, interaction, settings, settingsPanel });
game.companion = companion;
mp.addModule(new CompanionSync(mp, companion));
mp.addModule(new AlienSync(mp, alienFx)); // (Round 23: the alien races' shots)
mp.addModule(new WormSync(mp, worms)); // (Round 23: the host's worm, a guest's hits)
interaction.combat = transport.combat(mobs); // (hitting them, aiming at them)
// (Round 12) The Nether: its portals (lit, broken, the way through and back), the respawn anchor, its biomes' fog and air.
const netherPortals = new NetherPortals(game, dims);
const netherAir = new NetherAtmosphere(game, dims);
game.netherPortals = netherPortals;
// (Round 12) The End: the dragon's fight, the crystals, the portals' starfield, eyes of ender, gateways (js/dragon.js).
const endGame = new EndGame(game, { dims, mp, renderer });
endGame.load(savedPlayer?.end);
game.endGame = endGame;
// (Round 15) Space: the rocket's trip to orbit, the Moon and Mars, their skies and rules (js/space.js, js/rocket.js).
const space = new SpaceSystem(game, { dims, mp, renderer });
game.space = space;
// (Round 23) Swallowed by a UFO: the story level inside the ship (js/ufo-interior.js).
const ufoInterior = new UfoInterior(game, { dims, mp });
ufoInterior.load(savedPlayer?.ufoInt);
game.ufoInterior = ufoInterior;
// (Round 12: the host's dimension the host's; another dimension the guest's who simulates it there, js/dimensions.js.)
natureSim.fire.enabled = () => dims.simulatesWorld(); // (a guest's fires burn at the host; the results arrive as edits)
redstone.enabled = () => dims.simulatesWorld(); // (a guest's levers and buttons reach the host as edits; the results come back as edits)
gadgets.simulates = () => dims.simulatesWorld(); // (Round 12: scaffolding's distance)
// (Round 12: told by whoever simulates the dimension, the host or a guest where the host is not; "rs" carries its dimension, a peer elsewhere drops it.)
redstone.send = (m) => mp.active && dims.simulatesWorld() && net.toAll(m); // (primed TNT and the circuits' sounds, for the others there)
net.on("rs", (m, from) => {
  if (from !== net.pid && !dims.simulatesWorld()) redstone.onMessage(m);
});
// No solid block placed inside another player (it would shove them out on
// their screen). Their newest position, with a little margin for its age.
interaction.othersOverlap = (bx, by, bz) => {
  if (!mp.active) return false;
  const r = 0.4;
  for (const o of mp.players.active()) {
    if (o.dead || o.vehicleNid) continue;
    const p = o.interp.last ? o.livePos : o.position;
    if (bx + 1 > p.x - r && bx < p.x + r && bz + 1 > p.z - r && bz < p.z + r && by + 1 > p.y - 0.1 && by < p.y + 1.9) return true;
  }
  return false;
};
// The lobby's Play button: into the game (or back into it).
function refreshPlayLabels() {
  const lobbyPlay = document.getElementById("mp-lobby-play");
  lobbyPlay.textContent = gameState === "start" ? (GUEST ? "Join the game" : "Play") : "Resume";
}
document.getElementById("mp-lobby-play").addEventListener("click", () => {
  screens.closeAll();
  if (gameState === "start") ui.playBtn.click();
  else {
    audio.ensureStarted();
    requestLock();
  }
});
screens.onOpen["mp-lobby"] = ((prev) => () => {
  prev?.();
  refreshPlayLabels();
})(screens.onOpen["mp-lobby"]);

window.__ufo = window.__voxelands = {
  THREE,
  companion, // (Round 23)
  get worldType() {
    return worldType();
  },
  mp,
  net,
  world,
  player,
  camera,
  scene,
  renderer,
  effects,
  sky,
  postfx,
  inventory,
  entities,
  interaction,
  furnaces,
  brewing, // (Round 11)
  potionThrows,
  trading,
  invScreen,
  mobs,
  falling,
  signs,
  decorSim,
  waterSim,
  natureSim,
  redstone,
  gadgets, // (Round 12)
  weather,
  weatherFx,
  spawners,
  dims, // (Round 12)
  get canyon() {
    return canyonRun; // (Round 15)
  },
  get transport() {
    return transport; // (Round 12)
  },
  netherPortals, // (Round 12)
  netherAir,
  endGame, // (Round 12)
  space, // (Round 15)
  weapons,
  lasers,
  nuke,
  enemyJets,
  airports,
  airTraffic, // (Round 23)
  squads, // (Round 23)
  sites: world.terrain.sites,
  ground, // (Round 13)
  helis, // (Round 14)
  cars, // (Round 23)
  progress,
  crates,
  missions: missionDirector,
  colossi, // (Round 21)
  alienRaces, // (Round 23)
  worms, // (Round 23)
  testFlags,
  MISSIONS,
  dropLoot,
  rollLoot,
  perf,
  callJet,
  findRunway,
  vehicles,
  ufos,
  stats,
  toast,
  mods,
  setModsEnabled,
  chord,
  binoculars,
  decals,
  scorches,
  audio,
  lod,
  grass,
  autotune, // (Round 12)
  distant,
  motes,
  streamAround,
  water: { isUnderwater, surfaceHeight },
  hud,
  held,
  avatar,
  cameraViews, // (Round 23)
  xp,
  sleep,
  settings,
  settingsPanel,
  screens,
  flyover,
  toggleHud,
  toggleDebug,
  uniforms: worldUniforms,
  spawn: { x: spawnX, z: spawnZ },
  setGraphics,
  setRenderDistance,
  setMode,
  respawn,
  flushSave,
  // Renders one frame and returns simple statistics of the image (mean and
  // standard deviation of luminance, share of near-black pixels). Read back
  // synchronously right after rendering, while the drawing buffer is valid.
  // Renders a frame and returns the average [r, g, b] (0-255) of a 5x5
  // pixel box at each [x, y] (0-1, from the top left).
  samplePixels(points) {
    renderFrame();
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(4);
    return points.map(([sx, sy]) => {
      const sum = [0, 0, 0];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = Math.min(w - 1, Math.max(0, Math.round(sx * w) + dx));
          const y = Math.min(h - 1, Math.max(0, Math.round((1 - sy) * h) + dy));
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          for (let k = 0; k < 3; k++) sum[k] += px[k] / 25;
        }
      }
      return sum.map(Math.round);
    });
  },
  captureStats() {
    renderFrame();
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let sum = 0;
    let sum2 = 0;
    let black = 0;
    const n = w * h;
    for (let i = 0; i < px.length; i += 4) {
      const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      sum += l;
      sum2 += l * l;
      if (l < 0.02) black++;
    }
    const mean = sum / n;
    return { mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), blackFraction: black / n, width: w, height: h };
  },
  get graphics() {
    return graphicsPreset;
  },
  get gameState() {
    return gameState;
  },
  get renderDistance() {
    return renderDistance;
  },
  debugViewRD: () => viewRD,
  get deathCause() {
    return deathCause;
  },
  get graphicsReady() {
    return graphicsReady;
  },
};

// ---------- Stats overlay, hit marker, stats screen ----------
const statsOverlayEl = document.getElementById("stats-overlay");
let statsOverlayT = 0;
settingsPanel.on("statsOverlay", (v) => {
  statsOverlayEl.classList.toggle("hidden", !v);
  document.body.classList.toggle("stats-on", !!v); // (the mission tracker moves below it)
});
const beamOverlayEl = document.getElementById("beam-overlay");
let beamWarned = false;
function updateBeamFeedback() {
  const held = !!ufos.beamingPlayer && gameState === "playing";
  beamOverlayEl.classList.toggle("show", held);
  if (held && !beamWarned) toast("TRACTOR BEAM! Run out of the light, or shoot the UFO!", 3);
  beamWarned = held;
}
// The jet's lock box (on the target) and nose marker (where it points).
const lockBoxEl = document.getElementById("lock-box");
// The salvo spiral: an Archimedean spiral, 2.75 turns from the middle out.
const spiralEl = lockBoxEl.querySelector(".lb-spiral");
{
  let d = "";
  for (let i = 0; i <= 160; i++) {
    const t = i / 160;
    const a = t * Math.PI * 2 * 2.75;
    const r = 8 + t * 40;
    d += `${i ? "L" : "M"}${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  }
  spiralEl.querySelector("path").setAttribute("d", d);
}
const salvoGlowEl = document.getElementById("salvo-glow");
const jetNoseEl = document.getElementById("jet-nose");
const jetAimEl = document.getElementById("jet-aim");
const missileWarnEl = document.getElementById("missile-warn");
const missileWarnTextEl = missileWarnEl.querySelector(".mw-text");
const _lockV = new THREE.Vector3();
const fighterHud = new FighterHud(document.getElementById("fighter-hud"));
function updateJetOverlay() {
  const v = vehicles.driving; // (Round 18: not a passenger's: the sights are the pilot's)
  const o = (v?.type === "jet" || v?.type === "ufo" || v?.type === "heli") && v.overlay && gameState === "playing" && !hudHidden ? v.overlay(camera) : null;
  const place = (el, p) => {
    el.style.left = `${((p.x + 1) / 2) * window.innerWidth}px`;
    el.style.top = `${((1 - p.y) / 2) * window.innerHeight}px`;
  };
  let lock = o?.lock;
  // The bazooka's lock-on box, on foot.
  if (!lock && !v && gameState === "playing" && !hudHidden && weapons.lock.held && weapons.lock.target) {
    const l = weapons.lock;
    const p = l.target.center(_lockV).project(camera);
    if (p.z < 1) lock = { x: p.x, y: p.y, locked: l.locked, progress: l.progress };
  }
  // (Round 13) The targeting symbols and the warnings: js/fighter-hud.js.
  lockBoxEl.classList.add("hidden");
  salvoGlowEl.style.opacity = "0";
  missileWarnEl.classList.add("hidden");
  fighterHud.update({ vehicle: v, camera, overlay: o, lock: o?.hud ? null : lock });
  jetNoseEl.classList.toggle("hidden", !o?.nose || v.cameraModes[v.cameraMode] === "cockpit");
  if (o?.nose) place(jetNoseEl, o.nose);
  jetAimEl.classList.toggle("hidden", !o?.aim);
  if (o?.aim) place(jetAimEl, o.aim);
}
// The aircraft radar (Round 8, js/radar.js): bottom right while flying.
const radar = new Radar(document.getElementById("radar"));
let radarT = 0;
let radarDt = 0;
function updateRadar(dt) {
  const v = vehicles.active;
  const on = !!v && (v.type === "jet" || v.type === "ufo" || v.type === "heli") && gameState === "playing" && !hudHidden;
  radar.show(on);
  if (!on) return;
  radarT -= dt;
  radarDt += dt;
  if (radarT > 0) return;
  radarT = 1 / 30;
  const pos = v.pos;
  const fwd = v.forward ? v.forward(_lockV) : _lockV.set(-Math.sin(v.yaw ?? 0), 0, -Math.cos(v.yaw ?? 0));
  const heading = Math.atan2(-fwd.x, -fwd.z);
  const R = radar.range * 1.05;
  const contacts = [];
  const headingOf = (o) => {
    if (o.forward) {
      const f = o.forward(_radarV);
      return Math.atan2(-f.x, -f.z);
    }
    return o.vel && o.vel.lengthSq() > 1 ? Math.atan2(-o.vel.x, -o.vel.z) : 0;
  };
  for (const u of ufos.ufos) {
    if (u.state === "gone" || u.falling || Math.hypot(u.pos.x - pos.x, u.pos.z - pos.z) > R) continue;
    contacts.push({ kind: "ufo", x: u.pos.x, z: u.pos.z, size: u.S?.idx ?? 1, boss: !!u.boss });
  }
  for (const o of vehicles.vehicles) {
    if (o === v || !o.alive) continue;
    if (Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) > R) continue;
    if (o.isEnemyJet || o.isGunship) contacts.push({ kind: "jet", x: o.pos.x, z: o.pos.z, heading: headingOf(o) });
    // Enemy missiles coming at us.
    for (const m of o.missiles || []) if ((m.target?.ref === v || m.target?.ref === player) && m.pos) contacts.push({ kind: "missile", x: m.pos.x, z: m.pos.z });
  }
  for (const p of vehicles.remoteMissiles?.(v) || []) contacts.push({ kind: "missile", x: p.x, z: p.z });
  if (mp.active) {
    for (const r of mp.players.active()) {
      if (r.dead) continue;
      const rv = r.vehicle;
      const at = rv ? rv.pos : r.position;
      if (Math.hypot(at.x - pos.x, at.z - pos.z) > R) continue;
      contacts.push({ kind: "player", x: at.x, z: at.z, air: !!rv, heading: rv ? headingOf(rv) : 0, color: r.color });
    }
  }
  for (const s of world.terrain.sites?.withinCached(pos.x, pos.z, radar.range * 2.5) ?? []) {
    if (s.kind !== "airport" && s.kind !== "city") continue;
    const [ux, uz] = world.terrain.sites.dirU(s);
    contacts.push({ kind: "airport", x: s.x, z: s.z, heading: Math.atan2(-ux, -uz), size: (s.half ?? 300) * 2 });
  }
  const t = missionDirector.target;
  if (t && progress.mission && !player.creative) contacts.push({ kind: "mission", x: t.pos.x, z: t.pos.z });
  radar.draw(radarDt, { pos, heading, contacts });
  radarDt = 0;
}
const _radarV = new THREE.Vector3();

// The mission marker: a diamond over the current mission's target (with its
// name and distance), or an arrow at the edge of the screen pointing to it.
const missionMarkerEl = document.getElementById("mission-marker");
const missionMarkerLabel = missionMarkerEl.querySelector(".mm-label");
const _mm = new THREE.Vector3();
function updateMissionMarker(show) {
  const t = show ? missionDirector.target : null;
  missionMarkerEl.classList.toggle("hidden", !t);
  if (!t) return;
  _mm.copy(t.pos);
  _mm.y += 2;
  const d = Math.round(_mm.distanceTo(camera.position));
  _mm.project(camera);
  const W = window.innerWidth;
  const H = window.innerHeight;
  let x = ((_mm.x + 1) / 2) * W;
  let y = ((1 - _mm.y) / 2) * H;
  const behind = _mm.z > 1;
  const off = behind || x < 30 || x > W - 30 || y < 30 || y > H - 30;
  if (off) {
    // Clamp to the screen edge, pointing the way to turn.
    let ax = x - W / 2;
    let ay = y - H / 2;
    if (behind) {
      ax = -ax;
      ay = -ay;
      if (Math.abs(ay) < 1 && Math.abs(ax) < 1) ay = H;
    }
    const k = Math.min((W / 2 - 40) / Math.max(1e-3, Math.abs(ax)), (H / 2 - 50) / Math.max(1e-3, Math.abs(ay)));
    x = W / 2 + ax * k;
    y = H / 2 + ay * k;
    missionMarkerEl.style.setProperty("--a", `${Math.atan2(ay, ax) + Math.PI / 2}rad`);
  }
  missionMarkerEl.classList.toggle("edge", off);
  missionMarkerEl.style.left = `${x}px`;
  missionMarkerEl.style.top = `${y}px`;
  const text = `${t.label} ${d}m`;
  if (missionMarkerLabel.textContent !== text) missionMarkerLabel.textContent = text;
}
// The boss bar (the Overlord and the Dreadnought): name, health, the shield state.
const bossBarEl = document.getElementById("boss-bar");
const bossNameEl = bossBarEl.querySelector(".bb-name");
const bossFillEl = bossBarEl.querySelector(".bb-fill");
const bossNoteEl = bossBarEl.querySelector(".bb-note");
function updateBossBar(show) {
  const b = show ? missionDirector.bossInfo : null;
  bossBarEl.classList.toggle("hidden", !b);
  if (!b) return;
  // (Round 9: the boss's own name; the bar always read "THE OVERLORD".)
  const name = b.name || "THE OVERLORD";
  if (bossNameEl.textContent !== name) bossNameEl.textContent = name;
  bossBarEl.classList.toggle("shielded", b.shield);
  bossBarEl.classList.toggle("final", b.final);
  bossFillEl.style.width = `${(b.health * 100).toFixed(1)}%`;
  const note = b.note || (b.shield ? `SHIELD UP: ${b.pylons} pylon${b.pylons === 1 ? "" : "s"} left` : b.final ? "NO SHIELD: FINISH IT" : `SHIELD DOWN: ${Math.ceil(b.downT)} s`); // (Round 21: a colossus's own note)
  if (bossNoteEl.textContent !== note) bossNoteEl.textContent = note;
}
// The mission tracker (Survival): the current mission, its objectives, and
// the way to a supply crate that is on the ground.
const missionEl = document.getElementById("mission-tracker");
let missionT = 0;
let missionSig = "";
// (On a guest the labels and the note come from the host: never markup.)
const escHtml = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function updateMissions(dt) {
  const show = gameState === "playing" && crates.enabled && !hudHidden;
  ufos.difficulty = player.creative ? 0.5 : progress.difficulty(stats.world);
  // (Online the host's missions go on while its pause menu is open.)
  // (A guest's tracker shows the host's director: js/net/coop.js.)
  // (Also behind the inventory and the death screen, where the world goes
  // on: the night mission's time-lapse to dusk must go on.)
  if (!GUEST && (gameState === "playing" || gameState === "inventory" || gameState === "dead" || (mp.active && mp.isHost && gameState !== "start"))) missionDirector.update(dt);
  else if (!GUEST) missionDirector.idle(); // (a dusk's time-lapse waits at normal speed behind the menu)
  updateMissionMarker(show);
  updateBossBar(show);
  // (Missions complete even with the HUD hidden.)
  missionT -= dt;
  const tick = missionT <= 0;
  if (tick) {
    missionT = 0.4;
    progress.update(stats.world);
  }
  if (!show) {
    if (!missionEl.classList.contains("hidden")) missionEl.classList.add("hidden");
    return;
  }
  if (!tick && !missionEl.classList.contains("hidden")) return;
  const m = progress.mission;
  const parts = [];
  // (Round 16) The mission board's tracker: js/mission-ui.js.
  if (progress.board) parts.push(trackerHtml({ board: progress, stats: stats.world, target: missionDirector.target, pos: player.position, note: m ? missionDirector.note() : "" }));
  else if (m) {
    parts.push(`<div class="mt-head"><span class="mt-title">${escHtml(m.title)}</span><span class="mt-step">MISSION ${progress.completed + 1}/${progress.total}</span></div><div class="mt-text">${escHtml(m.text)}</div>`);
    for (const o of progress.objectives(stats.world)) {
      const val = Number(o.value) || 0;
      const goal = Number(o.goal) || 1;
      parts.push(`<div class="mt-obj${val >= goal ? " done" : ""}">${val >= goal ? "\u2714" : "\u25CB"} ${escHtml(o.label)}: ${val}/${goal}</div>`);
      parts.push(`<div class="mt-bar"><div style="width:${Math.round((val / goal) * 100)}%"></div></div>`);
    }
    const t = missionDirector.target;
    if (t) {
      const dx = t.pos.x - player.position.x;
      const dz = t.pos.z - player.position.z;
      const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) / 45) % 8];
      parts.push(`<div class="mt-target">\u25C6 ${escHtml(t.label)}: ${Math.round(Math.hypot(dx, dz))} blocks ${dir}</div>`);
    }
    const note = missionDirector.note();
    if (note) parts.push(`<div class="mt-note">${escHtml(note)}</div>`);
    // (Round 10: what comes next is a surprise; only a new act is announced.)
    const next = progress.missionAt(progress.completed + 1);
    if (next) parts.push(`<div class="mt-next">Next: ${next.act > m.act ? `classified (${escHtml(ACT_NAMES[next.act] || "")})` : "classified"} (Esc > Missions for the list)</div>`);
  } else {
    parts.push(`<div class="mt-title">ALL MISSIONS COMPLETE</div><div class="mt-text">The invasion is over: the sky stays as tough as it gets. Esc > Missions shows what you did.</div>`);
  }
  const c = crates.nearest(player.position.x, player.position.z);
  if (c) {
    const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((Math.atan2(c.dx, -c.dz) * 180) / Math.PI + 360) / 45) % 8];
    parts.push(`<div class="mt-crate">Supply crate: ${Math.round(c.dist)} blocks ${dir}</div>`);
  }
  const html = parts.join("");
  if (html !== missionSig) {
    missionSig = html;
    missionEl.innerHTML = html;
  }
  missionEl.classList.remove("hidden");
}
// First-time hints: short tips at the moments they're useful (once per
// session each).
const hintsShown = new Set();
let hintT = 0;
function hint(key, text, seconds = 5) {
  if (hintsShown.has(key)) return;
  hintsShown.add(key);
  toast(text, seconds);
}
function updateHints(dt) {
  if (gameState !== "playing" || !mods.enabled) return;
  hintT -= dt;
  if (hintT > 0) return;
  hintT = 0.5;
  if (stats.world.playTime < 20) hint("welcome", player.creative ? "Weapons are in slots 1-9. Esc > Call in puts you straight in the air in a jet, the B-2 or a UFO. Hold both mouse buttons for binoculars." : progress.board && !isVanilla() ? "You have a sword, a pickaxe and apples. Your first mission starts in a moment, the next ones by themselves (M: the mission board). The tracker (top right) and the yellow marker show the way. Hold both mouse buttons for binoculars." /* (Round 17) */ : "You have a sword, a pickaxe and apples. Follow your mission (top right, and the yellow marker). Hold both mouse buttons for binoculars.", 6);
  const v = vehicles.active;
  if (v?.type === "jet") hint("jet", `Mouse steers, W/S throttle, Shift afterburner (double tap: latch it on).${v.armed === false ? " X switches the right button: the recon camera, the MINI-NUKE, the NOSE LASER (a click: a burst)." : " Tap right click: a missile straight ahead; hold it to lock on. X (or 1-4) switches the right button: missiles, super missile, MINI-NUKE, NOSE LASER (a click: a burst)."}`, 9); // (Round 17: the latch, the super missile; Round 20: the mini-nuke, the laser)
  else if (v?.type === "ufo") hint("ufo", "WASD + Space/Shift fly, wheel: speed. LMB: the ship's weapon, hold RMB: beam, hold R: streak.", 6);
  else if (v?.type === "heli") hint("heli", "Wait for the rotor, then Space lifts off. W/S tilt, A/D turn, Q/E sidestep; the mouse aims. LMB gun, RMB rockets, X: Hellfires, C flares.", 7);
  if (!v && ufos.lastHum < 260) hint("ufo-sighted", "A UFO! If its blue beam catches you, run out of the light (or shoot it down).", 5);
  if (!v && mobs.countKind("alien") > 0 && !ufoInterior.active) hint("aliens", "Aliens! Their lasers hurt: keep moving, and hit back (bow, sword, or better).", 5); // (Round 23: not the ship's crew)
  if (!v && itemInfo(inventory.selectedStack?.id)?.weapon?.kind === "bow") hint("bow", "The bow: hold right click to draw (a full draw in a second), let go to shoot. Arrows drop with distance.", 5);
  if (!v && itemInfo(inventory.selectedStack?.id)?.armor) hint("armor", "Armor: right click to put it on (or drag it into an armor slot in the inventory). It turns away a share of the damage.", 6);
  const wk = itemInfo(inventory.selectedStack?.id)?.weapon?.kind;
  if (!v && wk && weapons.status(wk)?.mag > 1) hint("reload", "Guns have magazines: they reload by themselves when empty, or press R.", 4);
}
function updateStatsOverlay(dt) {
  statsOverlayT -= dt;
  if (statsOverlayT > 0 || !settings.statsOverlay) return;
  statsOverlayT = 0.5;
  statsOverlayEl.textContent = `UFOs shot down: ${stats.world.ufosDown}  \u00b7  ${stats.format("playTime", stats.world.playTime)}`;
}
const hitMarkerEl = document.getElementById("hit-marker");
let hitMarkerTimer = null;
hud.hitMarker = () => {
  hitMarkerEl.classList.remove("fade");
  hitMarkerEl.classList.add("show");
  clearTimeout(hitMarkerTimer);
  hitMarkerTimer = setTimeout(() => {
    hitMarkerEl.classList.remove("show");
    hitMarkerEl.classList.add("fade");
  }, 90);
};
screens.onOpen["stats-screen"] = () => stats.renderTable(document.getElementById("stats-table"));
// The mission list (pause menu): the run so far, done and current (with its
// progress) in full, and what each one gave. (Round 10) The missions still
// to come are classified: how many there are, and the next act's name when
// the current act is about to end.
screens.onOpen["missions-screen"] = () => {
  const el = document.getElementById("missions-list");
  // (Round 16) The mission board: js/mission-ui.js. Starting one goes straight back to the game.
  if (progress.board) {
    const again = () => screens.onOpen["missions-screen"]();
    const go = (why) => {
      if (why) toast(why, 4);
      else if (!GUEST) requestLock();
      again();
    };
    renderBoard(el, {
      board: progress,
      stats: stats.world,
      creative: player.creative,
      guest: GUEST,
      onStart: (id) => go(player.creative ? "Missions run in the Missions game mode: switch to it in the pause menu first." : progress.begin(id, stats.world)),
      onRetry: () => go(player.creative ? "Missions run in the Missions game mode: switch to it in the pause menu first." : progress.retry(stats.world)),
      onAbandon: () => {
        progress.abandon();
        again();
      },
      // (Round 17) The automatic flow: start what comes next now, or pause / resume it.
      onNext: () => go(player.creative ? "Missions run in the Missions game mode: switch to it in the pause menu first." : progress.startNext(stats.world)),
      onAuto: (on) => {
        progress.setAuto(on);
        again();
      },
    });
    return;
  }
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const reward = (r) => r.map(([id, n]) => `${n > 1 ? `${n} x ` : ""}${itemInfo(id)?.name ?? "item"}`).join(", ");
  const intro = player.creative ? `<p class="hint">Missions run in the Missions mode (switch the game mode in the pause menu). Creative is free play.</p>` : "";
  const list = progress.list(stats.world);
  let act = 0;
  const rows = [];
  for (const m of list) {
    if (m.state === "locked") continue;
    if (m.act !== act) {
      act = m.act;
      rows.push(`<div class="ml-act" style="margin:10px 0 4px;font-weight:700;color:#ffd45a;letter-spacing:0.5px">${esc(ACT_NAMES[act] || "")}</div>`);
    }
    const mark = m.state === "done" ? "\u2714" : m.n;
    const obj = m.objectives ? m.objectives.map((o) => `<div class="ml-obj">${o.value >= o.goal ? "\u2714" : "\u25CB"} ${esc(o.label)}: ${o.value}/${o.goal}</div>`).join("") : "";
    const state = m.state === "current" ? " (current)" : " (done)";
    rows.push(`<div class="ml-item ${m.state}"><div class="ml-n">${mark}</div><div class="ml-title">${esc(m.title)}${state}</div><div class="ml-text">${esc(m.text)}</div><div class="ml-reward">Reward: ${esc(reward(m.reward))}</div>${obj}</div>`);
  }
  const left = list.filter((m) => m.state === "locked");
  if (left.length) {
    const cur = list.find((m) => m.state === "current");
    const nextAct = cur && left[0].act > cur.act ? ACT_NAMES[left[0].act] : "";
    rows.push(`<div class="ml-item locked"><div class="ml-n">?</div><div class="ml-title">${left.length} more mission${left.length === 1 ? "" : "s"}: classified</div><div class="ml-text">${nextAct ? `Coming up next: ${esc(nextAct)}.` : "Each playthrough has its own: you'll find out as you go."}</div></div>`);
  }
  el.innerHTML = intro + rows.join("");
};

// Altitude-aware view distance: flying a jet or UFO high above the ground you
// can (and want to) see much farther, so the far terrain (cheap, simplified
// tiles beyond the detail area) reaches out to 2-3x the setting, growing with
// height above the ground and capped per graphics preset. It changes in steps
// of two chunks, at most twice a second, so it never re-plans every frame.
const ALT_VIEW_MAX = { low: 1.6, medium: 2.2, high: 2.9, ultra: 3.4 };
let altViewT = 0;
function updateAltitudeView(dt) {
  altViewT -= dt;
  if (altViewT > 0 && !game._viewJump) return;
  altViewT = 0.5;
  let target = renderDistance;
  // (Round 17) The planets' longer view (js/dim-registry.js viewScale, minView:
  // the Moon's airless view the longest), and the far view (Settings,
  // Performance: graphics.js FAR_VIEW): flying high, the far land keeps
  // growing with the height, out to `top` chunks on Far and Extreme.
  const dimInfo = world.dimInfo;
  if (dimInfo?.viewScale) target = Math.max(dimInfo.minView || 0, Math.round(renderDistance * dimInfo.viewScale));
  const fv = farViewOf(settings.perf.farView, graphicsPreset);
  const v = vehicles.active;
  if (v && (v.type === "jet" || v.type === "ufo" || v.type === "heli" || v.type === "rocket")) {
    const ground = Math.max(world.heightAt(Math.floor(v.pos.x), Math.floor(v.pos.z)), SEA_LEVEL);
    const t = THREE.MathUtils.clamp((v.pos.y - ground - 20) / 140, 0, 1);
    const boost = 1 + ((ALT_VIEW_MAX[graphicsPreset] ?? 2.2) - 1) * t;
    const t2 = THREE.MathUtils.clamp((v.pos.y - ground - 160) / 1800, 0, 1); // (Round 17: higher still)
    target = Math.round(target * boost * (1 + (fv.high - 1) * t2));
    // (and never less than a few times the height above the ground: the land seen well past what is straight below)
    if (fv.perHeight) target = Math.max(target, Math.round(((v.pos.y - ground) * fv.perHeight) / 16));
  }
  target = Math.min(Math.max(MAX_RENDER_DISTANCE, fv.top), target);
  if (target === viewRD) {
    game._viewJump = false;
    return;
  }
  // (Round 17: steps that grow with the view, so a far view arrives in seconds; at once after a change of dimension)
  const stepMax = game._viewJump ? Infinity : Math.max(2, Math.round(viewRD * 0.15));
  game._viewJump = false;
  const next = viewRD + THREE.MathUtils.clamp(target - viewRD, -stepMax, stepMax);
  if (Math.abs(next - viewRD) < 1) return;
  viewRD = next;
  updateViewDistance();
  lod.configure({ renderDistance: viewRD });
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
const MAX_DT = 0.05;

// One step of the game: everything but drawing. (In a hidden tab during a
// multiplayer game the background clock calls it without animate().)
let loopsQuiet = false; // (the looping sounds were stopped for a frozen world)
// Where random ticks happen (world.randomTick): around this player and,
// hosting, around every guest (in the chunks loaded here).
const tickCenters = [];
function randomTickCenters() {
  tickCenters.length = 0;
  tickCenters.push(player.position);
  if (mp.active) for (const r of mp.players.active()) tickCenters.push(r.position);
  return tickCenters;
}
function simulate(dt, frameTime) {
  // The world keeps running behind the inventory and death screens; only
  // the pause and start menus freeze it. Online nothing pauses: the pause
  // menu just takes your hands off the controls (a guest who hasn't clicked
  // into the game yet, or a host still on the main menu, sees the world go on
  // behind the menu).
  const online = mp.active;
  // (Round 12) Alone, the world also waits while a new graphics level's
  // shaders compile, as nothing is drawn meanwhile (online it can't: there
  // the automatic graphics wait for a moment out of play, js/autotune.js).
  const running = (graphicsReady || online) && (gameState === "playing" || gameState === "inventory" || gameState === "dead" || (online && (gameState === "paused" || gameState === "start")));
  if (running) {
    if (gameState !== "start") {
      player.update(dt);
      xp.update(dt); // (Round 11: XP orbs, Survival worlds)
    }
    // (Round 11) Beds: a host still on the main menu skips the night for its sleeping guests.
    sleep.update(dt);
    if (player.stepEvent) audio.playFootstep(BLOCK_INFO[player.stepBlock]?.sound);
    if (player.splashEvent) audio.playSplash();
    // Vehicles (the seated player rides along) and UFOs.
    vehicles.night = worldUniforms.uNight.value;
    vehicles.update(dt);
    if (missionsHere()) {
      enemyJets.update(dt);
      squads.update(dt); // (Round 23)
      airports.update(dt);
    }
    airTraffic.update(dt, missionsHere()); // (Round 23: off, and cleared, away from the overworld)
    crates.update(dt);
    furnaces.update(dt);
    brewing.update(dt); // (Round 11)
    potionThrows.update(dt);
    signs.update(dt, camera.position);
    updateJetWatch(dt);
    if (vehicles.active) vehicles.updateCamera(camera, dt);
    updateAltitudeView(dt);
    ufos.viewDistance = viewRD * 16;
    vehicles.viewRange = viewRD * 16;
    weapons.viewRange = viewRD * 16;
    weapons.fairBullets = mp.active && mp.pvpAllowed();
    ufos.update(dt);
    colossi.update(dt); // (Round 21)
    alienFx.update(dt); // (Round 23)
    worms.update(dt); // (Round 23)
    nuke.update(dt, vehicles.active ? camera.position : player.getEyePosition(), sky.daylight);
    effects.listener.copy(vehicles.active ? camera.position : player.getEyePosition());
    effects.update(dt);
    effects.shake.apply(camera);
    entities.update(dt, player);
    mobs.update(dt);
    transport.update(dt); // (Round 12: boats and minecarts; after the creatures, so those riding sit in them)
    falling.update(dt);
    waterSim.update();
    natureSim.update(dt);
    // (Round 11) The weather and the monster spawners: the host's (or a single
    // player's); a guest's weather fades to the host's, its spawners only flicker.
    weather.update(dt, randomTickCenters());
    spawners.update(dt, randomTickCenters(), !mobs.puppets); // (Round 12: wherever this game's creatures are its own)
    redstone.update(dt); // (Round 11: redstone ticks; primed TNT falling and going off)
    gadgets.update(dt, camera.position); // (Round 12: hoppers, dispensers' shots, frames and stands drawn)
    // (Round 11) Random ticks (crops, saplings, fire: js/content/index.js), near
    // every player; the host simulates them, a guest gets the results as edits.
    if (dims.simulatesWorld()) world.randomTick(dt, randomTickCenters()); // (Round 12: js/dimensions.js)
    // A drawn throw is dropped if the grenade leaves the hand (thrown away, swapped).
    if (weapons.charging && itemInfo(inventory.selectedStack?.id)?.weapon?.kind !== "grenade") weapons.cancel();
    weapons.update(dt);
    lasers.update(dt);
    loopsQuiet = false;
  } else if (gameState !== "start" && !loopsQuiet) {
    // (A frozen world, e.g. the single-player pause or the respawn wait: the
    // looping sounds hold their last volume unless they are told to stop.)
    loopsQuiet = true;
    audio.setMinigun(0, false);
    audio.setUfoHum(0, 0);
    audio.setJetEngine(0, false, 0, false);
  }
  if (gameState === "start") {
    flyover.update(dt, camera, worldUniforms.uNight.value);
    effects.listener.copy(camera.position);
    if (!running) effects.update(dt);
    // (Not the hidden tab's background clock, nor the gap on coming back:
    // either would read as a low frame rate and advise lower graphics.)
    if (document.visibilityState !== "hidden" && !skipMenuPerfFrame) menuPerf.update(frameTime, graphicsPreset);
    skipMenuPerfFrame = false;
    menuUfoHint.classList.toggle("hidden", !(flyover.ufoVisible && flyover.score === 0));
  } else if (running) {
    // (the view follows the player: see above)
  } else if (vehicles.active) {
    vehicles.updateCamera(camera, 0); // keep the view behind the menus sensible
  } else {
    player.syncCamera(); // keep the view behind the menus sensible
  }
  // (Round 16) Out in space (js/space.js worldIdle) the voxel world isn't drawn: nothing streamed, meshed or planned far off.
  const worldIdle = space.worldIdle;
  if (!worldIdle) streamAround(player.position.x, player.position.z);
  // (Perf: with the terrain generated in workers the main thread only lights
  // and meshes, so a smaller share of the frame still streams faster than before.)
  // (The menu's larger share only while the world is frozen or on the main
  // menu: behind the inventory, the death screen or an online pause it goes on.)
  // (Round 17: the canyon run's own share while flying, by the graphics preset: canyonRun.streamBudget)
  if (!worldIdle) world.processQueues(running && gameState !== "start" ? canyonRun?.streamBudget ?? (world.genInWorkers ? STREAM_BUDGET_WORKERS_MS : STREAM_BUDGET_PLAYING_MS) : STREAM_BUDGET_MENU_MS);
  if (!worldIdle) lod.update();
  // (High over the ground in an aircraft the plants below are specks: not
  // refilled as it races along, not drawn.)
  const gv = vehicles.active;
  grass.update(player.position, { suspended: !!gv && gv.pos.y - world.heightAt(Math.floor(gv.pos.x), Math.floor(gv.pos.z)) > grass.radius * 2 });
  distant.viewRange = viewRD * 16;
  distant.night = worldUniforms.uNight.value;
  distant.update(dt, camera);

  chord.update();
  binoculars.update(dt, gameState === "playing");
  interaction.updateTarget(gameState === "playing" && !vehicles.active && !player.sleeping);
  vehicles.updateHud(dt, gameState === "playing");
  // (Play time is wall-clock: not the step clamped for the physics.)
  stats.tick(Math.min(frameTime, 1), gameState === "playing");
  updateBeamFeedback();
  updateJetOverlay();
  updateRadar(dt);
  updateHints(dt);
  updateMissions(dt);
  updateStatsOverlay(dt);
  if (gameState === "playing" && !player.sleeping) interaction.update(dt);
  if (gameState === "inventory") invScreen.refresh();

  const now = performance.now();
  if (pendingSave && now - lastSaveTime > 2000 && now >= nextEditTry) flushSave(false);
  if (running && now - lastPlayerSave > 5000) {
    playerDirty = true;
    flushSave(false);
  }
  updateEnvironment(dt);
  hud.update(dt, player);
  hud.setWeaponStatus(gameState === "playing" && !vehicles.active ? weapons.status(itemInfo(inventory.selectedStack?.id)?.weapon?.kind) : null);
  hud.setAttackCharge(gameState === "playing" ? mobs.charge(interaction.tool) : 1);
  hud.setThrowCharge(gameState === "playing" ? weapons.charge : 0);
  ui.setScoped(gameState === "playing" && weapons.scoped);
  held.setItem(inventory.selectedStack?.id ?? 0); // follows the selected slot (no-op when unchanged)
  held.setOffhand(inventory.offhand?.id ?? 0);
  held.setGlint?.(isEnchanted(inventory.selectedStack)); // (Round 11)
  held.visible = !player.sleeping; // (Round 11: no hand in bed)
  held.update(dt, player, heldLight, camera, interaction.eating);
  player.usingItem = gameState === "playing" && (interaction.eating > 0 || weapons.bow.drawing || shieldRaised(player, inventory));
  // (Round 12: lit where the body stands, not at the third-person camera; the armor, the off hand, eating.)
  avatar.update(dt, player, player.thirdPerson ? world.lightAt(player.position.x, player.position.y + 1, player.position.z) : heldLight, { visible: player.thirdPerson && gameState !== "start" && !vehicles.active && !player.sleeping, swing: held.swingProgress, heldId: inventory.selectedStack?.id ?? 0, bowDraw: held.bowDraw, shots: held.shots ?? 0, armor: inventory.armor, offhandId: inventory.offhand?.id ?? 0, eating: interaction.eating > 0 });
  transport.poseAvatar(avatar); // (Round 12: seated in a boat or a minecart)
  companion.update(dt, running && gameState !== "start"); // (Round 23: Nori, after the avatar: she rides on its back)
  updateDebug(dt, frameTime);
  endGame.update(dt); // (Round 12: the End's fight, the portals' starfield, eyes of ender)
  dims.update(dt); // (Round 12: portals, a travel's arrival)
  updateTeleportCarry(); // (Round 18: a vehicle that went along with a teleport)
  space.update(dt); // (Round 15: the rocket's trip, the planets' skies and air)
  ufoInterior.update(dt, running && gameState === "playing"); // (Round 23)
  netherPortals.update(dt); // (Round 12: the nether portals, js/portal.js)
  netherAir.update(dt);
  mp.update(dt);
  canyonRun?.update(dt, running); // (Round 15: the canyon run, js/canyon.js)
  hacks.update(dt, running && gameState !== "start"); // (Round 15: js/hacks.js)
}

let lastFrozenRender = 0;
// (The first frame back on a hidden tab spans the whole time away: not a frame rate.)
let skipMenuPerfFrame = false;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") skipMenuPerfFrame = true;
});
function animate() {
  requestAnimationFrame(animate);
  const frameStart = performance.now();
  const frameTime = clock.getDelta();
  const dt = Math.min(frameTime, MAX_DT) * hacks.timeWarp; // simulation step (clamped after hitches; Round 15: the hacks' bullet time)
  simulate(dt, frameTime);

  ui.updateFps(frameTime); // real frame time, so slow frames aren't hidden by the clamp
  // (Round 12) The automatic graphics watch the frame rate in play (js/autotune.js).
  autotune.update(frameTime, gameState === "playing" && graphicsReady && document.visibilityState !== "hidden");
  const simEnd = performance.now();
  const simMs = simEnd - frameStart;
  perf.simMs += (simMs - perf.simMs) * 0.1;
  perf.maxSimMs = Math.max(perf.maxSimMs, simMs);
  // (Behind the frozen single-player pause menu a few frames a second do:
  // enough to show a settings change, without the GPU working flat out.)
  const frozen = gameState === "paused" && !mp.active;
  if (graphicsReady && (!frozen || frameStart - lastFrozenRender > 100)) {
    lastFrozenRender = frameStart;
    renderer.info.reset(); // counted over all of a frame's passes (debug overlay)
    renderFrame();
    perf.renderMs += (performance.now() - simEnd - perf.renderMs) * 0.1;
    // A few frames in, the GPU has finished drawing the first ones: this
    // preset works here (see the safe start above).
    if (++framesSinceReady === 3) saveBootRecord({ preset: graphicsPreset, ok: true });
  }
}

// (Round 15) The Creative hacks (js/hacks.js) and their screen (js/hacks-ui.js).
const hacks = new HackSystem({ player, world, scene, camera, effects, weapons, interaction, mobs, ufos, vehicles, nuke, sky, audio, avatar, mp, net, seed: SEED, getState: () => gameState, toast, sendTime: () => mp.active && net.isHost && net.broadcast({ t: "time", time: sky.time, scale: sky.timeScale ?? 1, locked: !!sky.locked, ts: net.time }) });
new HacksUI(hacks, { openScreen, screens, audio });
window.__voxelands.hacks = hacks;
window.__voxelands.ufoInterior = ufoInterior; // (Round 23: the tests' handle)

// Vehicles last: the player may have saved while seated in one.
if (savedPlayer?.vehicles) vehicles.load(savedPlayer.vehicles);
// (Round 12) A save made in the Nether or the End: the world goes there now.
dims.init(savedPlayer);
// (Round 17) After the dimension the save was made in is back (a save made
// dead there comes back in the respawn's dimension: its orbs stay behind).
if (savedPlayer?.xpOrbs?.d === dims.dim) xp.load(savedPlayer.xpOrbs.o);
space.init(savedPlayer?.space); // (Round 15: the landing sites; a trip cut short: the rocket back on its pad)
// (Round 15) The canyon run's page: into its course (js/canyon.js); any
// other page: the main menu's canyon screen (js/menu-canyon.js).
if (CANYON) {
  const go = (url) => {
    leavingToMenu = true;
    window.location.href = url;
  };
  canyonRun = new CanyonRun(game, CANYON, { enter: enterAsGuest, leave: () => go(menuUrl()), go });
  canyonRun.init();
} else if (!GUEST) {
  installCanyonMenu({ screens, audio, toast, beforeLeave: () => entered && flushSave(), refusal: () => (mp.active ? "The canyon run is single player: close the room first (Multiplayer)." : null) });
}
animate();
ui.setStartNotice(startNotice);
bootDone();
worldLock?.ready(); // (Round 17: a takeover heard while starting is shown now)
// (Round 12) Reloaded into a world picked on the main menu (or for a room the
// Multiplayer screen asked for there): straight into the game, in the mode
// picked, one click to take the mouse ("Click to play", as a guest's join).
if (CANYON) canyonRun.start();
else if (GO) {
  if (GO.mode) ui.setModeShown(GO.mode);
  enterAsGuest();
  if (GO.host) mp.ui.hostNow(GO.host);
}
// A guest: the world is built, now the game state comes from the host.
if (GUEST) mp.startGuest();
