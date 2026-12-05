// (Round 16) The mission board's catalog: which missions are on the board,
// in which category and difficulty tier, what vehicle each one gives you,
// how long it may take, and what it pays. Pure data and small helpers (no
// DOM, no three.js): js/mission-board.js plays it, js/missions.js (the
// director) sets each mission up in the world.
//
// The board replaces Round 10's classified campaign (a fixed run of 27-31
// missions, one after another, that you could not choose from). Now:
//   - every mission sits in a category (Infantry, Ground, Air, Helicopter,
//     UFO war, Defense) and a tier (Recruit, Veteran, Elite);
//   - Recruit missions are open from the start; a category's Veteran ones
//     open when you win one of its Recruit missions, its Elite ones when you
//     win one of its Veteran missions (the finale wants the Overlord down);
//   - the tier sets the sky (how many and how tough the UFOs are), the loot
//     and the reward, so a mission plays the same whenever you pick it;
//   - a mission gives you the vehicle it needs (a tank, a jet, a
//     helicopter, an AA vehicle) near you, and winning it unlocks that kind
//     of vehicle for free play;
//   - every mission has a time limit (and some their own ways to fail: a
//     convoy lost, a base overrun); a failed one can be retried at once;
//   - (Round 17) the missions come by themselves again, in AUTO_ORDER
//     below, a short break between them; a failed one is retried by
//     itself, and after a few failures the next one comes. The board is
//     the overview, and a way to skip ahead or to pause the flow.
//   - (Round 21) no break: the next one starts after a 3 s result, until
//     the player stops them; and a seventh category, the Colossi: giant
//     horror creatures to fight from a jet (js/colossi.js).
//
// Missions left off the board (from the Round 10 pool): "The crew" (it only
// worked straight after First contact), "UFO slayer" (twenty-five UFOs: a
// grind, no new play), "Take to the air" (with the jet handed to you it was
// over in five seconds; Touchdown teaches flying and landing instead) and
// "Falling stars" (a time-lapse to the night, then a fetch round: the
// board keeps one night mission per tier instead; see PROGRESS.md, Round 16
// audit). They are still in the pool (old runs, the tests), just not on the
// board.
import { ITEM } from "./items.js";
import * as ID from "./content/ids.js";
import { registerMission, curveAt } from "./progression.js";
import { STAT_LABELS } from "./stats.js";

// ---------- The new missions (Round 16) ----------

// Their stats (stats.js keeps every stat listed in STAT_LABELS).
for (const e of [
  ["trucksDelivered", "Trucks escorted home (mission)"],
  ["raidDown", "Air raiders shot down (mission)"],
  ["attackersDown", "Airport attackers destroyed (mission)"],
  // (Round 21) The colossi (js/colossi.js, js/mission-colossi.js).
  ["colossiDown", "Colossi brought down"],
  ["striderDown", "Striders brought down"],
  ["weeperDown", "Watchers killed"],
  ["hiveDown", "Hive Mothers killed"],
  ["weeperBeaten", "Watchers blinded or killed (mission)"],
  ["watcherEyes", "Watcher eyes put out"],
  ["parasitesDown", "Parasites shot down"],
  ["weakPointsDown", "Colossus weak points destroyed"],
  ["wormDown", "Giant worms killed"], // (Round 23)
  // (Round 23) The car missions (js/mission-cars.js, js/cars.js).
  ["driftPoints", "Drift points"],
  ["carJumps", "Big car jumps"],
  ["deliveryCheckpoints", "Delivery checkpoints (mission)"],
  ["getawayEscapes", "Getaways made (mission)"],
]) if (!STAT_LABELS.some(([k]) => k === e[0])) STAT_LABELS.push(e);

const R = (sizes, health, damage, aggression, max, rate, crew = { alien: 1 }) => ({ sizes, health, damage, aggression, max, rate, crew });
const MID_SKY = R({ small: 3, medium: 3, large: 0.5 }, 0.85, 0.8, 0.8, 2, 0.02, { alien: 2, alien_gray: 1 });

registerMission({
  id: "escort",
  title: "Convoy escort",
  text: "Three of our supply trucks have to get through to the base (marked). Escort them in the tank waiting for you: hijacked tanks lie in ambush along the road and go for the trucks first. The trucks wait for you if you fall behind. Lose too many and the mission fails.",
  objectives: [{ stat: "trucksDelivered", goal: 2, label: "Trucks delivered" }],
  event: "escort",
  act: [3, 4], optional: true,
  twists: { 1: "An enemy gunship joins the ambush.", 2: "A longer road, three ambushes.", 3: "Heavy Tigers lie in wait." },
  tier: 3,
  rules: MID_SKY,
  sky: { max: 1, rate: 0.01 },
});

registerMission({
  id: "air_raid",
  title: "Air raid",
  text: "An alien air raid is coming in on this position. Man the AA vehicle (marked: F to get in, the mouse aims, left click fires the guns) and shoot the raiders down before they wreck the place. Every raider over the position wears it down: if it falls, the mission fails.",
  objectives: [{ stat: "raidDown", goal: 6, goals: [6, 6, 8, 5], label: "Raiders shot down", scale: "group" }],
  event: "aaraid",
  act: [3, 4], optional: true,
  twists: { 1: "The second wave brings a hijacked fighter.", 2: "More of them, in bigger waves.", 3: "Fewer raiders, but tougher ships." },
  tier: 3,
  rules: MID_SKY,
  sky: { max: 1, rate: 0.008 },
});

registerMission({
  id: "airport_defense",
  title: "Airport defense",
  text: "The aliens are throwing everything at our airport (marked): tank columns on the ground, gunships and UFOs in the air. Hold it: an attack helicopter and an AA vehicle wait for you there. Every attacker that reaches the airport wears it down: if it falls, the mission fails.",
  objectives: [{ stat: "attackersDown", goal: 8, goals: [8, 8, 10, 7], label: "Attackers destroyed", scale: "group" }],
  event: "apdefense",
  act: [3, 4], optional: true,
  twists: { 1: "Their gunships come in pairs.", 2: "The columns are led by Tigers.", 3: "A large UFO leads the last wave." },
  tier: 4,
  rules: MID_SKY,
  sky: { max: 1, rate: 0.008 },
});

// ---------- (Round 21) The colossi ----------
// Giant horror creatures (js/colossi.js), fought from a jet the mission
// calls in (an F-22: two mini-nukes, super missiles). The sky stays clear of
// UFOs: the fight is with the colossus. No goal grows with the group (the
// creatures' health does, as the UFOs' does).

const COLOSSUS_SKY = { max: 0, rate: 0 };

registerMission({
  id: "long_legs",
  title: "Long Legs",
  text: "Something enormous is walking toward the town (ringed): a Strider, a small black body slung between six impossibly long legs. Your jet is called in. Shoot out its glowing knees (three bring it down) or crack the armour round the sac hanging under it (super missile, mini-nuke) and burst the sac. Fly between its legs to trip it. Keep away from its tendrils and the acid it spits. If it reaches the town, the mission fails.",
  objectives: [{ stat: "striderDown", goal: 1, label: "Strider brought down" }],
  event: "colossus",
  colossi: ["strider"],
  jetType: "f22",
  act: [3, 4], optional: true,
  twists: { 1: "It walks faster.", 2: "It starts closer to the town.", 3: "A tougher one." },
  tier: 3,
  rules: MID_SKY,
  sky: COLOSSUS_SKY,
});

registerMission({
  id: "watcher",
  title: "The Watcher",
  text: "A gaunt thing taller than the hills is hunting your jet with seven red eyes. Blind it: shoot the eyes out (they are tough, but take triple damage while it charges its eye beam). It swats aircraft out of the sky and screeches (engines stall): lure its swat into the ground by flying low, and its hand sticks there, wrist and eyes wide open. Or crack its chest plates with heavy weapons and burst the heart.",
  objectives: [{ stat: "weeperBeaten", goal: 1, label: "The Watcher blinded (or killed)" }],
  event: "colossus",
  colossi: ["weeper"],
  jetType: "f22",
  act: [3, 4], optional: true,
  twists: { 1: "It charges its beam faster.", 2: "It comes closer.", 3: "A tougher one." },
  tier: 4,
  rules: MID_SKY,
  sky: COLOSSUS_SKY,
});

registerMission({
  id: "nest",
  title: "Nest",
  text: "A Hive Mother, a bloated spider the size of a hill, is launching swarms of flying parasites from the glowing egg sacs on its back. They chase aircraft: flares lure them, the afterburner and tight turns shake them, the cannon and the laser pick them off. Shoot a sac as it glows white to open (triple damage: its brood dies inside), crack the carapace over its heart with heavy weapons, and kill it.",
  objectives: [
    { stat: "hiveDown", goal: 1, label: "Hive Mother killed" },
    { stat: "parasitesDown", goal: 20, label: "Parasites shot down" },
  ],
  event: "colossus",
  colossi: ["hive"],
  jetType: "f22",
  act: [3, 4], optional: true,
  twists: { 1: "Bigger broods.", 2: "It sits closer.", 3: "A tougher one." },
  tier: 4,
  rules: MID_SKY,
  sky: COLOSSUS_SKY,
});

registerMission({
  id: "colossi",
  title: "Colossi",
  text: "Two of them at once. Everything you have learnt: knees, eyes, sacs, the armour only heavy weapons crack. Bring both down.",
  objectives: [{ stat: "colossiDown", goal: 2, label: "Colossi brought down" }],
  event: "colossus",
  jetType: "f22",
  act: 4, optional: true, bonus: 5,
  twists: { 1: "A Strider and a Hive Mother.", 2: "A Watcher and a Hive Mother.", 3: "A Strider and a tougher Watcher." },
  tier: 5,
  rules: MID_SKY,
  sky: { max: 0, rate: 0 },
});

// (Round 23) The giant worm (js/worm.js; its mission's set-up in js/mission-colossi.js).
registerMission({
  id: "worm",
  title: "The Worm",
  text: "Something three hundred blocks long is swimming under the ground: watch for the earth heaving over it. When the ground splits in a red ring it is coming up: get clear, it swallows what stands there. Its hide is armour. Shoot its THROAT while the mouth is open and the six glowing VENTS on its flanks while they are out of the ground; a vent destroyed or a hard hit in the throat stuns it, lying on the surface (double damage). A jet is called in and a tank waits for you. Hurt, it rears up and spits acid; enraged, it leaps at low aircraft.",
  objectives: [{ stat: "wormDown", goal: 1, label: "The Worm killed" }],
  event: "colossus",
  colossi: [],
  worm: true,
  jetType: "f22",
  act: [3, 4], optional: true,
  twists: { 1: "It swims faster.", 2: "It starts closer.", 3: "A tougher one." },
  tier: 4,
  rules: MID_SKY,
  sky: COLOSSUS_SKY,
});

// ---------- (Round 23) The car missions ----------
// A Corvette (js/vehicle-car.js) is set out near you; js/mission-cars.js
// does the rest. A calm sky: the fun is on the ground.

const CAR_SKY = { max: 0, rate: 0 };

registerMission({
  id: "hold_my_drink",
  title: "Hold my drink",
  text: "Somebody built a wooden ramp in the middle of nowhere (marked). There's a Corvette right here. You know what has to happen. Floor it (Shift: nitro) and fly: a second in the air and fifteen metres count.",
  objectives: [{ stat: "carJumps", goal: 1, goals: [1, 1, 2, 1], label: "Big jumps" }],
  event: "car",
  act: [1, 2], optional: true,
  twists: { 1: "A steeper ramp.", 2: "Do it twice. For the camera.", 3: "Less time on the clock." },
  tier: 1,
  rules: MID_SKY,
  sky: CAR_SKY,
});

registerMission({
  id: "drift_king",
  title: "Drift King",
  text: "The general wants to see some style. Get the Corvette sideways: Space (the handbrake) throws the tail out, then hold the throttle and steer into the slide. The longer the slide, the bigger the multiplier; a wall loses the lot.",
  objectives: [{ stat: "driftPoints", goal: 12000, goals: [12000, 15000, 10000, 20000], label: "Drift points" }],
  event: "car",
  act: [1, 2], optional: true,
  twists: { 1: "The general is harder to impress.", 2: "A shorter show.", 3: "The general is VERY hard to impress." },
  tier: 1,
  rules: MID_SKY,
  sky: CAR_SKY,
});

registerMission({
  id: "delivery_rush",
  title: "Delivery Rush",
  text: "A pizza for the general (it has pineapple; don't ask). Drive it through every checkpoint before the clock runs out: each one adds time. Roads are faster, hills are slower, trees are walls.",
  objectives: [{ stat: "deliveryCheckpoints", goal: 6, goals: [6, 8, 6, 5], label: "Checkpoints" }],
  event: "car",
  act: [2, 3], optional: true,
  twists: { 1: "More stops.", 2: "Less time between them.", 3: "Fewer stops, further apart." },
  tier: 2,
  rules: MID_SKY,
  sky: CAR_SKY,
});

registerMission({
  id: "getaway",
  title: "Getaway",
  text: "You 'borrowed' a Corvette and a hijacked gunship wants it back. Get to the airport far off (marked) in one piece: it's faster than you over the trees, you're faster on the straights. Weave, use the nitro, don't stop.",
  objectives: [{ stat: "getawayEscapes", goal: 1, label: "Made it to the airport" }],
  event: "car",
  act: [2, 3], optional: true,
  twists: { 1: "Two gunships.", 2: "A head start for them.", 3: "A faster, tougher gunship." },
  tier: 2,
  rules: MID_SKY,
  sky: CAR_SKY,
});

// ---------- Categories and tiers ----------

export const CATEGORIES = [
  { id: "foot", name: "Infantry", blurb: "On foot: your weapons come from these (the bow, the pistol, the alien guns)." },
  { id: "ground", name: "Ground war", blurb: "Tanks: you get one. Tank battles, convoys, a base to take back." },
  { id: "air", name: "Air", blurb: "Fighter jets: one is called in for you. Dogfights, strikes, the B-2." },
  { id: "heli", name: "Helicopter", blurb: "Attack and transport helicopters: one waits for you." },
  { id: "ufo", name: "UFO war", blurb: "Bring their ships down, stop the abductions, face the Overlord." },
  { id: "defense", name: "Defense", blurb: "Hold out: air raids, an airport under attack, nights under siege." },
  { id: "colossus", name: "Colossi", blurb: "Giant horrors walk the land (Round 21): bring them down from your jet. Find their weak points." },
  { id: "cars", name: "Cars", blurb: "A Corvette and a bad idea (Round 23): ramps, drifts, deliveries, a getaway." },
];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const TIERS = [null, { name: "Recruit", stars: 1 }, { name: "Veteran", stars: 2 }, { name: "Elite", stars: 3 }];
// What each tier plays like (the place in the classic 28-mission curve: its
// sky, its loot tier), and its time limit by default (seconds).
const TIER_PLACE = [0, 6, 14, 22];
const TIER_LIMIT = [0, 600, 720, 900];

const A = ITEM.APPLE;
const G = ITEM.GOLDEN_APPLE;
// Rewards by tier (the first win; a repeat pays the first line only). Food
// and golden apples keep you fighting; iron, diamonds and emeralds are what
// the vanilla world's crafting, enchanting and trading need.
const TIER_REWARD = [
  null,
  [[G, 1], [ID.BREAD, 4], [ID.IRON_INGOT, 4]],
  [[G, 3], [ID.COOKED_BEEF, 6], [ID.DIAMOND, 2]],
  [[G, 6], [ID.COOKED_BEEF, 8], [ID.DIAMOND, 5], [ID.EMERALD, 4]],
];

// The vehicles a win unlocks for free play (Missions world, outside Creative).
export const VEHICLE_NAMES = { tank: "tanks", jet: "fighter jets", heli: "helicopters", ufo: "alien ships", b2: "the B-2 bomber", car: "the Corvette" }; // (Round 23: the car)

// The board. id: the mission (progression.js MISSIONS, or registered above);
// cat, tier; vehicle: what it gives you (and unlocks); limit: seconds (a
// tier's default otherwise); loot: its loot tier when the leader's weapon
// needs it (see progression.js ALIEN_WEAPONS); needs: ids to win first;
// bonus: golden apples on top.
export const BOARD = [
  // Infantry
  { id: "skeleton", cat: "foot", tier: 1, limit: 420, brief: "Kill a skeleton and take its bow." },
  { id: "supply", cat: "foot", tier: 1, limit: 420, brief: "Reach the supply crate: a pistol inside." },
  { id: "landing", cat: "foot", tier: 1, brief: "A UFO lands its crew: kill them." },
  { id: "first_contact", cat: "foot", tier: 1, needs: ["supply"], brief: "Shoot down a scout UFO from the ground." },
  { id: "patrol", cat: "foot", tier: 2, loot: 2, brief: "Wipe out a green patrol; its leader drops a laser blaster." },
  { id: "grays", cat: "foot", tier: 2, loot: 3, brief: "Wipe out a gray squad; its leader drops a laser minigun." },
  { id: "hold_line", cat: "foot", tier: 2, brief: "Hold the radio beacon while squads drop in." },
  { id: "crash_site", cat: "foot", tier: 2, brief: "Hold a UFO crash site, then loot the wreck." },
  { id: "reds", cat: "foot", tier: 3, loot: 4, brief: "Wipe out red brutes; their leader drops a railgun." },
  { id: "fortress", cat: "foot", tier: 3, brief: "Storm an alien fortress: kill ten." },
  // Ground war
  { id: "tank_battle", cat: "ground", tier: 1, vehicle: "tank", brief: "Tank against tanks: knock out a hijacked platoon." },
  { id: "escort", cat: "ground", tier: 2, vehicle: "tank", limit: 900, brief: "Escort three supply trucks through ambushes." },
  { id: "stop_launch", cat: "ground", tier: 2, vehicle: "jet", brief: "Destroy missile launchers before they fire." },
  { id: "base_assault", cat: "ground", tier: 3, vehicle: "tank", bonus: 2, brief: "Take back a base held by tanks, AA and launchers." },
  // Air
  { id: "touchdown", cat: "air", tier: 1, vehicle: "jet", brief: "Fly your jet to an airport and land it; then clear the squad." },
  { id: "dogfight", cat: "air", tier: 1, vehicle: "jet", brief: "Shoot down two UFOs from your jet." },
  { id: "air_superiority", cat: "air", tier: 2, vehicle: "jet", brief: "Shoot down a hijacked fighter hunting you." },
  { id: "convoy", cat: "air", tier: 2, vehicle: "jet", jetType: "a10", brief: "Destroy an enemy convoy from the air." }, // (Round 22: the A-10, the tank killer)
  { id: "air_defense", cat: "air", tier: 2, vehicle: "jet", jetType: "a10", brief: "Take out AA vehicles guarding the area." }, // (Round 22)
  { id: "scramble", cat: "air", tier: 3, vehicle: "jet", brief: "A wing of hijacked fighters: shoot down three." },
  { id: "sunburn", cat: "air", tier: 3, vehicle: "b2", limit: 1200, bonus: 3, brief: "Fly the B-2 to the alien base and nuke it." },
  // Helicopter
  { id: "air_cav", cat: "heli", tier: 1, vehicle: "heli", brief: "Knock out a tank column from an attack helicopter." },
  { id: "medevac", cat: "heli", tier: 2, vehicle: "heli", limit: 900, brief: "Fly out to a downed crew and bring them home." },
  { id: "gunship_hunt", cat: "heli", tier: 2, vehicle: "heli", brief: "Shoot down enemy gunships." },
  // UFO war
  { id: "scout_hunter", cat: "ufo", tier: 1, needs: ["supply"], brief: "Shoot down three UFOs, any way you like." },
  { id: "village", cat: "ufo", tier: 1, needs: ["supply"], brief: "Shoot down the raiders burning a village." },
  { id: "salvage", cat: "ufo", tier: 2, vehicle: "ufo", brief: "Down a UFO in one piece and board it." },
  { id: "abductors", cat: "ufo", tier: 2, brief: "Stop the abductor UFOs emptying a village." },
  { id: "rescue", cat: "ufo", tier: 2, vehicle: "jet", brief: "Shoot down the carriers before they get away." },
  { id: "big_game", cat: "ufo", tier: 2, vehicle: "jet", bonus: 1, brief: "Bring down a large UFO." },
  { id: "sabotage", cat: "ufo", tier: 3, brief: "Destroy the signal beacons calling in UFOs." },
  { id: "steal", cat: "ufo", tier: 3, vehicle: "ufo", limit: 1200, bonus: 2, brief: "Steal an alien ship from a guarded bunker." },
  { id: "titan", cat: "ufo", tier: 3, vehicle: "jet", bonus: 3, limit: 1200, brief: "Bring down a titan." },
  { id: "overlord", cat: "ufo", tier: 3, bonus: 6, limit: 1200, brief: "Boss: the shielded Overlord mothership." },
  { id: "armada", cat: "ufo", tier: 3, bonus: 10, limit: 1500, needs: ["overlord"], brief: "The finale: the Dreadnought and its fleet." },
  // Defense
  { id: "air_raid", cat: "defense", tier: 1, vehicle: "aa", brief: "Man the AA vehicle against an air raid." },
  { id: "evac", cat: "defense", tier: 1, limit: 480, brief: "Reach the shelter before the bombardment." },
  { id: "long_night", cat: "defense", tier: 2, limit: 900, brief: "Survive a night of landing parties." },
  { id: "hunted", cat: "defense", tier: 2, brief: "Abductor ships hunt you: hold out." },
  { id: "airport_defense", cat: "defense", tier: 3, vehicle: "heli", limit: 900, bonus: 2, brief: "Hold the airport against a combined attack." },
  { id: "swarm", cat: "defense", tier: 3, limit: 1080, bonus: 1, brief: "A night of swarms: survive and shoot down eight." },
  // (Round 21) Colossi
  { id: "long_legs", cat: "colossus", tier: 1, vehicle: "jet", limit: 840, bonus: 1, brief: "A Strider walks on a town: bring it down from your jet." },
  { id: "watcher", cat: "colossus", tier: 2, vehicle: "jet", limit: 900, bonus: 2, brief: "Blind the Watcher: put out its seven eyes." },
  { id: "nest", cat: "colossus", tier: 2, vehicle: "jet", limit: 900, bonus: 2, brief: "Kill the Hive Mother and shoot down its parasite swarm." },
  { id: "colossi", cat: "colossus", tier: 3, vehicle: "jet", limit: 1320, bonus: 5, brief: "Two colossi at once." },
  { id: "worm", cat: "colossus", tier: 2, vehicle: "jet", limit: 960, bonus: 2, brief: "A giant worm under the plains: kill it from a jet or a tank." }, // (Round 23)
  // (Round 23) Cars
  { id: "hold_my_drink", cat: "cars", tier: 1, vehicle: "car", limit: 360, brief: "A ramp, a Corvette, a bad idea: jump it." },
  { id: "drift_king", cat: "cars", tier: 1, vehicle: "car", limit: 480, brief: "Score drift points: sideways is the only way." },
  { id: "delivery_rush", cat: "cars", tier: 2, vehicle: "car", limit: 600, brief: "Rush a pizza through the checkpoints against the clock." },
  { id: "getaway", cat: "cars", tier: 2, vehicle: "car", limit: 600, bonus: 1, brief: "Outrun a gunship to a far airport." },
];
export const BOARD_BY_ID = new Map(BOARD.map((e) => [e.id, e]));

// (Round 17) The order the missions come in by themselves (the player asked
// for the automatic flow back: one mission after another, nothing to pick).
// Recruit missions first, then Veteran, then Elite; within a tier the
// categories take turns, so foot, tank, jet, helicopter, UFO and defense
// missions alternate, and every mission comes after what opens it (a
// category's Recruit win before its Veteran ones, Supply drop before the
// ones that need its pistol, the Overlord before the Armada: the finale
// last). The board (M) can still start any open one out of turn.
export const AUTO_ORDER = [
  // Recruit
  // (Round 21: the colossi early: Long Legs the eighth, right after the first jet mission)
  // (Round 23: the car missions among them)
  "skeleton", "supply", "landing", "first_contact", "scout_hunter", "tank_battle", "touchdown", "long_legs", "air_cav", "hold_my_drink", "air_raid", "dogfight", "drift_king", "village", "evac",
  // Veteran
  // (Round 23: The Worm after Salvage; the car missions among them)
  "patrol", "escort", "watcher", "air_superiority", "salvage", "worm", "medevac", "long_night", "nest", "delivery_rush", "hold_line", "stop_launch", "convoy", "getaway", "abductors", "gunship_hunt", "hunted", "grays", "air_defense", "rescue", "crash_site", "big_game",
  // Elite
  "reds", "base_assault", "scramble", "colossi", "sabotage", "airport_defense", "fortress", "steal", "sunburn", "swarm", "titan", "overlord", "armada",
];

// The classic curve's place for a tier (its sky rules and loot tier).
export function tierCurve(tier) {
  return curveAt(TIER_PLACE[Math.max(1, Math.min(3, tier))], 28);
}

export function limitFor(e) {
  return e?.limit ?? TIER_LIMIT[e?.tier ?? 1];
}

// A board mission's reward: the tier's (a repeat: only its first line), its bonus on top.
export function rewardFor(e, repeat = false) {
  const base = TIER_REWARD[e?.tier ?? 1] || TIER_REWARD[1];
  const out = (repeat ? base.slice(0, 1) : base).map(([id, n]) => [id, n]);
  if (e?.bonus && !repeat) out[0][1] += e.bonus;
  return out;
}

// Career ranks by wins.
const RANKS = [[0, "Private"], [3, "Corporal"], [6, "Sergeant"], [10, "Lieutenant"], [15, "Captain"], [21, "Major"], [28, "Colonel"], [36, "General"]];
export function rankFor(wins) {
  let r = RANKS[0][1];
  for (const [n, name] of RANKS) if (wins >= n) r = name;
  return r;
}

// Is board mission `e` open, given the ids won? Returns null when it is, or why not.
export function lockReason(e, won) {
  if (!e) return "Unknown mission.";
  for (const n of e.needs || []) if (!won.has(n)) return `Win "${titleOf(n)}" first.`;
  if (e.tier <= 1) return null;
  const below = BOARD.filter((x) => x.cat === e.cat && x.tier === e.tier - 1);
  if (below.some((x) => won.has(x.id))) return null;
  return `Win a ${TIERS[e.tier - 1].name} ${CATEGORY_BY_ID[e.cat].name} mission first.`;
}

let titles = null;
export function setTitles(fn) {
  titles = fn;
}
function titleOf(id) {
  return titles?.(id) || id;
}
