// (Round 23) The giant burrowing worm's model (js/worm.js moves it): an
// original design, not any film's creature. A long armoured body of ringed
// segments (a dark, plated back, a pale ribbed belly), a ring of bony hoops
// round every segment that flexes as the muscle waves run down it, a row of
// spines along the back, six glowing VENTS along its flanks (weak points),
// and the head: a collar, then a mouth of four armoured PETALS that open
// like a flower (each lined with hooked teeth, pink flesh inside), rings of
// BRISTLES turning slowly in the throat, and at the back of the throat a
// glowing THROAT (the main weak point).
//
// Cheap to draw: the body's segments, hoops and spines are three
// InstancedMeshes (one draw each, whatever the length); the head is a few
// meshes with merged geometry; nothing casts shadows. Far off the spines
// and the bristles are hidden (setWormLod).
import * as THREE from "three";

const cache = new Map();
export const BULGE_MAX = 260; // the mound's blocks at most

// Merges non-indexed geometries, each with one colour (vertex colours).
function merge(parts) {
  let n = 0;
  for (const [g] of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of parts) {
    const a = g.attributes.position.array;
    pos.set(a, o * 3);
    const cc = g.attributes.color?.array;
    for (let i = 0; i < g.attributes.position.count; i++) {
      if (cc) col.set([cc[i * 3], cc[i * 3 + 1], cc[i * 3 + 2]], (o + i) * 3);
      else col.set(c, (o + i) * 3);
    }
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

// A small seeded random (the same worm everywhere).
function rand(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- The body ----------

// One segment: a barrel along +Z (z -0.5 to 0.5, radius 1 at the middle),
// plated on the back (dark, with a seam between plates), pale and ribbed
// underneath, a darker groove where it meets the next.
export function segmentGeometry() {
  let g = cache.get("seg");
  if (g) return g;
  const radial = 22;
  const rings = 6;
  g = new THREE.CylinderGeometry(1, 1, 1, radial, rings, true);
  g.rotateX(Math.PI / 2); // along Z
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(x, y); // 0 on top
    const back = Math.cos(a); // 1 on the back, -1 underneath
    // The barrel: fuller in the middle, pinched at the ends (the grooves).
    let k = 0.86 + 0.14 * Math.cos(z * Math.PI);
    // The plates on the back stand proud of the belly; a seam down the middle.
    if (back > 0.15) k += 0.07 * Math.min(1, (back - 0.15) * 3) - 0.035 * Math.max(0, 1 - Math.abs(a) * 10);
    // The belly's small ribs.
    if (back < -0.2) k += 0.025 * Math.sin(z * Math.PI * 6);
    pos.setXYZ(i, x * k, y * k, z);
    const groove = Math.abs(z) > 0.42 ? 0.55 : 1;
    let r;
    let gg;
    let b;
    if (back > 0.15) {
      // Plates: a dark umber, mottled, lighter at their edges.
      const edge = 0.85 + 0.25 * Math.abs(z) * 2;
      r = 0.32 * edge;
      gg = 0.27 * edge;
      b = 0.22 * edge;
    } else {
      // The belly: pale, a little pink.
      const t = Math.min(1, (0.15 - back) * 1.6);
      r = 0.32 + 0.33 * t;
      gg = 0.27 + 0.2 * t;
      b = 0.22 + 0.14 * t;
    }
    col[i * 3] = r * groove;
    col[i * 3 + 1] = gg * groove;
    col[i * 3 + 2] = b * groove;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  cache.set("seg", g);
  return g;
}

// A bony hoop round a segment (in the XY plane, so it rings a body along Z),
// open underneath (a horseshoe: the belly is soft).
export function hoopGeometry() {
  let g = cache.get("hoop");
  if (g) return g;
  g = new THREE.TorusGeometry(1, 0.075, 5, 26, Math.PI * 1.45);
  g.rotateZ(Math.PI / 2 - Math.PI * 0.725); // centred on the back (+Y)
  cache.set("hoop", g);
  return g;
}

// A spine on the back: a hooked cone (up +Y, leaning back -Z).
export function spineGeometry() {
  let g = cache.get("spine");
  if (g) return g;
  g = new THREE.ConeGeometry(1, 1, 5, 3);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) - y * y * 0.6);
  }
  g.computeVertexNormals();
  cache.set("spine", g);
  return g;
}

// ---------- The head ----------

const PETALS = 4;

// A petal in its hinge's frame: the mouth looks down +Z; the closed petal
// covers 90 degrees of a cone round the axis, centred on +Y; its hinge is
// the X axis through (0, R, 0) (y here is from the hinge). Hooked teeth
// stand on its inner face and its edges.
function petalGeometry(R, L, seed) {
  const key = `petal:${R}:${L}`;
  let g = cache.get(key);
  if (g) return g;
  const rnd = rand(seed);
  const nu = 9;
  const nv = 8;
  const shell = [];
  const span = Math.PI / PETALS - 0.02;
  // Points on the petal: u along (0 base - 1 tip), v across (-1 - 1).
  const P = (u, v, inset = 0) => {
    const rho = R * Math.pow(1 - u, 0.85) * (1 - inset) + 0.3 * (1 - u);
    const th = v * span * (1 - u * 0.25);
    // A slight dome: the petal bulges outward in the middle.
    const bulge = 1 + 0.12 * Math.sin(Math.PI * u) * (1 - v * v);
    const x = Math.sin(th) * rho * bulge;
    const y = Math.cos(th) * rho * bulge - R;
    const z = u * L;
    return [x, y, z];
  };
  const tri = (a, b, c) => shell.push(...a, ...b, ...c);
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const u0 = i / nu;
      const u1 = (i + 1) / nu;
      const v0 = -1 + (2 * j) / nv;
      const v1 = -1 + (2 * (j + 1)) / nv;
      const a = P(u0, v0);
      const b = P(u0, v1);
      const c = P(u1, v1);
      const d = P(u1, v0);
      // (Wound so the front faces look outward.)
      tri(a, c, b);
      tri(a, d, c);
    }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(shell, 3));
  // Teeth: rows of hooked cones on the inner face, pointing in and back.
  const teeth = [];
  const toothAt = (u, v, s) => {
    const p = P(u, v, 0.02);
    const t = new THREE.ConeGeometry(0.5 * s, 2.6 * s, 5).toNonIndexed();
    t.translate(0, 1.3 * s, 0);
    // Point inward (toward the axis: -y in the closed frame), raked back.
    const inward = new THREE.Vector3(-p[0], -(p[1] + R), 0).normalize();
    const dir = inward.multiplyScalar(0.8).add(new THREE.Vector3(0, 0, -0.55)).normalize();
    t.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    t.translate(p[0], p[1], p[2]);
    teeth.push([t, [0.86 + rnd() * 0.08, 0.8 + rnd() * 0.06, 0.66]]);
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) toothAt(0.12 + i * 0.2, -0.75 + j * 0.37 + (i % 2) * 0.18, 1.25 - i * 0.22);
  for (let i = 0; i < 6; i++) {
    toothAt(0.08 + i * 0.15, -0.97, 0.9 - i * 0.1);
    toothAt(0.08 + i * 0.15, 0.97, 0.9 - i * 0.1);
  }
  const tg = merge(teeth);
  g = { shell: sg.toNonIndexed ? sg : sg, teeth: tg };
  sg.computeVertexNormals();
  cache.set(key, g);
  return g;
}

// A ring of bristles in the throat: thin cones from radius r pointing to
// the axis and back (the throat's teeth), in the XY plane.
function bristleRing(r, n, len, seed) {
  const rnd = rand(seed);
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.1;
    const c = new THREE.ConeGeometry(0.28, len * (0.8 + rnd() * 0.4), 4).toNonIndexed();
    c.translate(0, len * 0.5, 0);
    const dir = new THREE.Vector3(-Math.sin(a), -Math.cos(a), -0.6).normalize();
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    c.translate(Math.sin(a) * r, Math.cos(a) * r, 0);
    parts.push([c, [0.2 + rnd() * 0.05, 0.08, 0.08]]);
  }
  return merge(parts);
}

// ---------- Materials ----------

let mats = null;
export function wormMaterials() {
  if (mats) return mats;
  mats = {
    body: new THREE.MeshLambertMaterial({ vertexColors: true }),
    hoop: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.55, 0.5, 0.42) }),
    spine: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.26, 0.21, 0.17) }),
    petal: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.36, 0.3, 0.25), side: THREE.FrontSide }),
    flesh: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.62, 0.17, 0.2), emissive: new THREE.Color(0.12, 0.01, 0.02), side: THREE.BackSide }),
    teeth: new THREE.MeshLambertMaterial({ vertexColors: true }),
    gullet: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.3, 0.05, 0.07), emissive: new THREE.Color(0.25, 0.02, 0.03), side: THREE.BackSide }),
    bristle: new THREE.MeshLambertMaterial({ vertexColors: true }),
    throat: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 1.4, 0.5) }),
    vent: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 1.8, 0.3) }),
    hot: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 2.5) }),
    dead: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.06, 0.05, 0.05) }),
    bulge: new THREE.MeshLambertMaterial({ color: new THREE.Color(0.8, 0.7, 0.5) }),
  };
  return mats;
}

// ---------- Building one ----------

// The worm's meshes in `group`: the body (n segments), the head, the vents.
// R: the head's radius; returns the parts js/worm.js moves.
export function buildWorm(group, n, R, seed) {
  const M = wormMaterials();
  const seg = new THREE.InstancedMesh(segmentGeometry(), M.body, n);
  const hoops = new THREE.InstancedMesh(hoopGeometry(), M.hoop, n);
  const spines = new THREE.InstancedMesh(spineGeometry(), M.spine, n * 2);
  for (const m of [seg, hoops, spines]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }
  // The head: the collar and the petals, the gullet and bristles, the throat.
  const head = new THREE.Group();
  group.add(head);
  const collarG = new THREE.CylinderGeometry(R * 1.02, R * 0.94, R * 0.5, 22, 1, true);
  collarG.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarG, M.petal);
  collar.position.z = -R * 0.2;
  head.add(collar);
  const gulletG = new THREE.CylinderGeometry(R * 0.95, R * 0.55, R * 1.4, 18, 1, true);
  gulletG.rotateX(-Math.PI / 2);
  const gullet = new THREE.Mesh(gulletG, M.gullet);
  gullet.position.z = -R * 0.65;
  head.add(gullet);
  const L = R * 1.45;
  const petals = [];
  for (let i = 0; i < PETALS; i++) {
    const rot = new THREE.Group(); // round the axis
    rot.rotation.z = (i / PETALS) * Math.PI * 2 + Math.PI / 4;
    head.add(rot);
    const hinge = new THREE.Group(); // the hinge (opens by turning on X)
    hinge.position.set(0, R, 0);
    rot.add(hinge);
    const pg = petalGeometry(R, L, seed + i);
    const outer = new THREE.Mesh(pg.shell, M.petal);
    const inner = new THREE.Mesh(pg.shell, M.flesh);
    const teeth = new THREE.Mesh(pg.teeth, M.teeth);
    hinge.add(outer, inner, teeth);
    petals.push({ rot, hinge, teeth, phase: i * 1.7 });
  }
  // Bristle rings deep in the throat (they turn, each its own way).
  const bristles = [];
  for (let i = 0; i < 3; i++) {
    const r = R * (0.88 - i * 0.16);
    const ring = new THREE.Mesh(bristleRing(r, 18 - i * 3, R * (0.42 - i * 0.07), seed + 40 + i), M.bristle);
    ring.position.z = -R * (0.15 + i * 0.38);
    head.add(ring);
    bristles.push(ring);
  }
  const throat = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), M.throat);
  throat.position.z = -R * 1.1;
  throat.scale.setScalar(R * 0.34);
  head.add(throat);
  // Six vents (glowing spiracles) on the flanks.
  const vents = [];
  for (let i = 0; i < 6; i++) {
    const v = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), M.vent);
    group.add(v);
    vents.push(v);
  }
  // The ground heaving over it while it burrows: a mound of blocks (2 by 2,
  // heaped and jostling, the ground's own colour), js/worm.js stacks them.
  const bulge = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), M.bulge.clone(), BULGE_MAX);
  bulge.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bulge.frustumCulled = false;
  bulge.count = 0;
  bulge.visible = false;
  group.add(bulge);
  return { seg, hoops, spines, head, collar, petals, bristles, throat, vents, bulge, L };
}

// Far off: no spines, no bristles, fewer things to draw.
export function setWormLod(parts, lod) {
  if (parts._lod === lod) return;
  parts._lod = lod;
  parts.spines.visible = lod === 0;
  for (const b of parts.bristles) b.visible = lod === 0;
  for (const p of parts.petals) p.teeth.visible = lod === 0;
}
