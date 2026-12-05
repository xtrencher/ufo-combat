// (Round 23) The colossi's ground attacks' shared parts: the warnings, the
// shockwaves and the acid pools (js/colossi.js starts them; the giant worm,
// js/worm.js, uses them too). The owner: the colossi "can barely damage me".
// The new attacks hit hard, so each one is announced first:
//   a WARNING: a red ring on the ground where it will land (filling up as
//     the blow comes) and a pillar of light over it, seen from the air;
//   a SHOCKWAVE: a ring of dust running out from the impact along the
//     ground. It hurts what it passes under that is on the ground (a player
//     on foot, a tank, a car): JUMP OVER IT (a player in the air at the
//     moment it passes is spared), or be far enough out (it weakens);
//   an ACID POOL: a glowing puddle that burns whoever stands in it.
// Every machine draws them and judges its own player and vehicle (as the
// colossi's other attacks are judged); nothing here is sent online: the
// attacks that start them are (the attack's number, time and aim), so each
// machine makes the same ones.
//
// Cheap: shared geometry, a handful of meshes in pools (8 warnings, 8
// waves, 14 pools at most), no shadows.
import * as THREE from "three";

const MAX_WARN = 8;
const MAX_WAVE = 8;
const MAX_POOL = 14;
const _a = new THREE.Vector3();

// Ground vehicles take this much more (a tank's 400 health against a player's 20).
export const GROUND_VEHICLE_MUL = 3;

function ringGeo(inner) {
  const g = new THREE.RingGeometry(inner, 1, 48, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

export class ColossusHazards {
  constructor(mgr) {
    this.mgr = mgr;
    this.group = new THREE.Group();
    this.group.name = "colossus-hazards";
    mgr.scene.add(this.group);
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false };
    this.mats = {
      warn: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 0.1), opacity: 0.85, ...add }),
      fill: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.12, 0.05), opacity: 0.35, ...add }),
      pillar: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.3, 0.1), opacity: 0.3, ...add }),
      wave: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.75, 0.55, 0.38), opacity: 0.4, ...add }),
      pool: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 2.6, 0.2), opacity: 0.7, ...add }),
    };
    this.geo = {
      ring: ringGeo(0.9),
      disc: new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
      wave: (() => {
        // A low wall of dust (open cylinder), wider at the foot.
        const g = new THREE.CylinderGeometry(0.97, 1, 1, 48, 1, true);
        g.translate(0, 0.5, 0);
        return g;
      })(),
      pillar: (() => {
        const g = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
        g.translate(0, 0.5, 0);
        return g;
      })(),
    };
    this.warns = new Map(); // key -> { ring, fill, pillar, seen }
    this.waves = [];
    this.pools = [];
    this._dustC = new THREE.Color(0.5, 0.44, 0.36);
    this.count = { waves: 0, pools: 0, waveHits: 0, poolHits: 0 }; // (tests)
  }

  // ---------- Warnings (drawn every frame they are asked for) ----------

  // A warning ring at p (radius r), k: 0-1 how near the blow is.
  warn(key, p, r, k) {
    let w = this.warns.get(key);
    if (!w) {
      if (this.warns.size >= MAX_WARN) return;
      w = {
        ring: new THREE.Mesh(this.geo.ring, this.mats.warn),
        fill: new THREE.Mesh(this.geo.disc, this.mats.fill),
        pillar: new THREE.Mesh(this.geo.pillar, this.mats.pillar),
      };
      for (const m of [w.ring, w.fill, w.pillar]) {
        m.frustumCulled = false;
        m.renderOrder = 5;
        this.group.add(m);
      }
      this.warns.set(key, w);
    }
    w.seen = true;
    const y = this.mgr.groundAt(p.x, p.z) + 0.7;
    const pulse = 1 + 0.06 * Math.sin(this.mgr.time * (12 + k * 20));
    w.ring.position.set(p.x, y, p.z);
    w.ring.scale.setScalar(r * pulse);
    w.fill.position.set(p.x, y - 0.1, p.z);
    w.fill.scale.setScalar(Math.max(0.01, r * Math.min(1, k)));
    w.pillar.position.set(p.x, y, p.z);
    w.pillar.scale.set(r * 0.18, 60 + 80 * k, r * 0.18);
  }

  // ---------- Shockwaves ----------

  // A ring running out from p to maxR at `speed`, hurting `dmg` (at its
  // start; half at its edge) whatever on the ground it passes under.
  wave(p, maxR, speed, dmg, o = {}) {
    if (this.waves.length >= MAX_WAVE) this._endWave(this.waves.shift());
    const mesh = new THREE.Mesh(this.geo.wave, this.mats.wave);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const y = this.mgr.groundAt(p.x, p.z);
    this.waves.push({ p: new THREE.Vector3(p.x, y, p.z), r: o.r0 ?? 4, maxR, speed, dmg, mesh, hit: false, h: o.height ?? 3.2, cause: o.cause || "colossus", dustT: 0 });
    this.count.waves++;
  }

  _endWave(w) {
    this.group.remove(w.mesh);
  }

  // ---------- Acid pools ----------

  pool(p, r, life, dps, cause = "colossus") {
    if (this.pools.length >= MAX_POOL) this._endPool(this.pools.shift());
    const mesh = new THREE.Mesh(this.geo.disc, this.mats.pool);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    const y = this.mgr.groundAt(p.x, p.z);
    this.pools.push({ p: new THREE.Vector3(p.x, y, p.z), r, life, max: life, dps, mesh, tick: 0, cause });
    this.count.pools++;
  }

  _endPool(q) {
    this.group.remove(q.mesh);
  }

  // ---------- This machine's player ----------

  // Is the local target on the ground (and how high over it)? Aircraft never.
  _grounded(lt) {
    if (!lt || lt.air) return null;
    const p = lt.ref === this.mgr.player ? this.mgr.player.position : lt.pos;
    const gy = this.mgr.groundAt(p.x, p.z);
    const over = p.y - gy;
    return { x: p.x, z: p.z, over, vehicle: lt.ref !== this.mgr.player };
  }

  _hurt(lt, g, dmg, cause, from, shove = 0) {
    const n = Math.max(1, Math.round(dmg * (g.vehicle ? GROUND_VEHICLE_MUL : 1)));
    const imp = shove ? _a.set(g.x - from.x, 0, g.z - from.z).normalize().multiplyScalar(shove).setY(shove * 0.45) : null;
    this.mgr.hurtLocal(lt, n, cause, imp);
  }

  update(dt) {
    // Warnings not asked for this frame go.
    for (const [k, w] of this.warns) {
      if (w.seen) {
        w.seen = false;
        continue;
      }
      for (const m of [w.ring, w.fill, w.pillar]) this.group.remove(m);
      this.warns.delete(k);
    }
    if (!this.waves.length && !this.pools.length) return;
    const lt = this.mgr.localTarget();
    const g = this._grounded(lt);
    const fx = this.mgr.effects;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      const r0 = w.r;
      w.r += w.speed * dt;
      const fade = 1 - w.r / w.maxR;
      w.mesh.position.copy(w.p);
      w.mesh.scale.set(w.r, w.h * (0.4 + fade), w.r);
      // Dust thrown up along the ring.
      w.dustT -= dt;
      if (fx?.smoke && w.dustT <= 0) {
        w.dustT = 0.07;
        const n = Math.min(10, 3 + Math.round(w.r / 12));
        for (let k = 0; k < n; k++) {
          const a = Math.random() * Math.PI * 2;
          const x = w.p.x + Math.cos(a) * w.r;
          const z = w.p.z + Math.sin(a) * w.r;
          fx.smoke.spawn({ x, y: this.mgr.groundAt(x, z) + 0.5, z, vx: Math.cos(a) * 6, vy: 2 + Math.random() * 3, vz: Math.sin(a) * 6, life: 1.1, size0: 1.6, size1: 4.5, color0: this._dustC, alpha: 0.5 * Math.max(0.3, fade), drag: 1.6 });
        }
      }
      // Passing under this machine's player: on the ground (not jumping) it hurts.
      if (g && !w.hit) {
        const d = Math.hypot(g.x - w.p.x, g.z - w.p.z);
        if (d >= r0 - 1.5 && d <= w.r + 1.5) {
          w.hit = true;
          if (g.over < 1.1 || g.vehicle) {
            this.count.waveHits++;
            this._hurt(lt, g, w.dmg * (0.5 + 0.5 * fade), w.cause, w.p, 9);
            this.mgr.shake?.(0.35);
          } else this.mgr.say?.("Jumped the shockwave!", 1.5, true);
        }
      }
      if (w.r >= w.maxR) {
        this._endWave(w);
        this.waves.splice(i, 1);
      }
    }
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const q = this.pools[i];
      q.life -= dt;
      const k = Math.min(1, q.life / 1.5, (q.max - q.life) * 4 + 0.2);
      q.mesh.position.set(q.p.x, q.p.y + 0.45, q.p.z);
      q.mesh.scale.setScalar(q.r * (0.9 + 0.1 * Math.sin(this.mgr.time * 5 + i)) * Math.max(0.05, k));
      if (fx?.glow && Math.random() < dt * 6) fx.glow.spawn({ x: q.p.x + (Math.random() - 0.5) * q.r, y: q.p.y + 0.8, z: q.p.z + (Math.random() - 0.5) * q.r, vx: 0, vy: 2.5, vz: 0, life: 0.7, size0: 0.8, size1: 0.1, color0: this.mats.pool.color, alpha: 0.7 });
      if (g && g.over < 1.6) {
        q.tick -= dt;
        if (Math.hypot(g.x - q.p.x, g.z - q.p.z) < q.r && q.tick <= 0) {
          q.tick = 0.5;
          this.count.poolHits++;
          this._hurt(lt, g, q.dps * 0.5, q.cause, q.p, 0);
        }
      }
      if (q.life <= 0) {
        this._endPool(q);
        this.pools.splice(i, 1);
      }
    }
  }

  clear() {
    for (const w of this.waves) this._endWave(w);
    for (const q of this.pools) this._endPool(q);
    for (const [, w] of this.warns) for (const m of [w.ring, w.fill, w.pillar]) this.group.remove(m);
    this.waves.length = 0;
    this.pools.length = 0;
    this.warns.clear();
  }

  get busy() {
    return this.waves.length + this.pools.length + this.warns.size > 0;
  }
}
