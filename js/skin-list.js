// (Round 23) The player skins one can choose (Settings > Gameplay > Your
// look): their ids, names and a line about each. Plain data, no three.js,
// so js/settings.js can validate the saved choice with it. The models
// themselves are painted in js/player-skins.js.
export const SKINS = [
  { id: "default", name: "Wayfarer", blurb: "The classic: auburn hair, moss-green tunic, satchel strap" },
  { id: "military", name: "Soldier", blurb: "Woodland camo, a combat helmet and a plate carrier with pouches" },
  { id: "cool", name: "Cool Guy", blurb: "Sunglasses, a black leather jacket over a white tee, jeans and sneakers" },
  { id: "muscle", name: "Muscle Guy", blurb: "Huge arms, a white tank top, a sweatband and gym shorts" },
  { id: "astronaut", name: "Astronaut", blurb: "A white space suit, a gold-visored helmet and a life-support pack" },
  { id: "scientist", name: "Scientist", blurb: "A long lab coat, wild white hair, goggles and pens in the pocket" },
  { id: "ninja", name: "Ninja", blurb: "Black wraps, a red headband and a katana on the back" },
  { id: "pilot", name: "Pilot", blurb: "A sage flight suit, a flight helmet, a harness and a G-suit" },
  { id: "cowboy", name: "Cowboy", blurb: "A wide hat, a plaid shirt and vest, a bandana, chaps and boots" },
  { id: "robot", name: "Robot", blurb: "Riveted steel plates, glowing eyes, chest lights and an antenna" },
  { id: "alien", name: "Alien", blurb: "Green skin, huge black eyes, antennae and a silver suit" },
];

export const SKIN_IDS = SKINS.map((s) => s.id);

export function skinInfo(id) {
  return SKINS.find((s) => s.id === id) || SKINS[0];
}

// A saved or received skin id, made safe (anything unknown is the default).
export function validSkin(id) {
  return SKIN_IDS.includes(id) ? id : "default";
}
