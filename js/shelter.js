// (Round 23) The player: "mobs must not attack the player while they are
// inside a tank". Whether a player (the local one, or a remote one as the
// host's creatures see them: net/entities.js AiProxy) sits inside a closed,
// armoured vehicle: the creatures (js/mobs.js) neither pick them as a
// target nor go on fighting them; they leave them be as if they weren't
// there. A vehicle says so with `enclosed` (the tanks and the AA vehicle:
// js/vehicle-tank.js GroundVehicle; not the open missile truck, the jets,
// the helicopters or the UFOs, which keep the old rules: the aliens shoot
// at an aircraft, a zombie at a truck's cab).
export function sheltered(t) {
  const v = t?.vehicle;
  return !!(v && v.enclosed && v.alive !== false);
}
