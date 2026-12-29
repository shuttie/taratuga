import * as THREE from 'three';
import { glowTexture, glowSprite } from './world.js';

const MAX = 420;
const WHITE = new THREE.Color(0xffffff);

export class Fx {
  constructor(scene) {
    this.scene = scene;
    // tumbling stone chips
    this.chips = [];
    this.chipMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8 }), MAX);
    this.chipMesh.frustumCulled = false;
    this.chipMesh.castShadow = true;
    for (let i = 0; i < MAX; i++) this.chipMesh.setColorAt(i, WHITE); // allocates the colour buffer before first compile
    this.chipMesh.count = 0;
    scene.add(this.chipMesh);

    // glowing sparks
    this.sparks = [];
    this.sGeo = new THREE.BufferGeometry();
    this.sPos = new Float32Array(MAX * 3);
    this.sCol = new Float32Array(MAX * 3);
    this.sGeo.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3));
    this.sGeo.setAttribute('color', new THREE.BufferAttribute(this.sCol, 3));
    const pm = (size, o) => new THREE.PointsMaterial({ size, map: glowTexture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...o });
    this.sPts = new THREE.Points(this.sGeo, pm(0.34));
    this.sPts.frustumCulled = false;
    scene.add(this.sPts);

    // dust that drifts around the camera
    const n = 260, dp = new Float32Array(n * 3), dc = new Float32Array(n * 3).fill(0.5);
    for (let i = 0; i < n * 3; i++) dp[i] = Math.random() * 24;
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    this.dust = new THREE.Points(dg, pm(0.07, { opacity: 0.55 }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);

    this.rings = [];
    this.flashes = [];
    this.shake = 0;
    this.d = new THREE.Object3D();
    this.c = new THREE.Color();
  }

  chipsAt(p, color, n = 10, speed = 4, size = 0.16) {
    for (let i = 0; i < n && this.chips.length < MAX; i++) {
      const a = Math.random() * 6.28, s = speed * (0.3 + Math.random());
      this.chips.push({
        p: new THREE.Vector3(p.x + (Math.random() - 0.5) * 0.6, p.y + (Math.random() - 0.5) * 0.6, p.z + (Math.random() - 0.5) * 0.6),
        v: new THREE.Vector3(Math.cos(a) * s, 1.5 + Math.random() * speed, Math.sin(a) * s),
        r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, 0), s: size * (0.4 + Math.random()),
        c: new THREE.Color(color).multiplyScalar(0.7 + Math.random() * 0.5), life: 1 + Math.random() * 0.7,
      });
    }
  }

  sparksAt(p, color, n = 14, speed = 4, life = 0.6, gravity = 5) {
    for (let i = 0; i < n && this.sparks.length < MAX; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.3 + Math.random()));
      const l = life * (0.5 + Math.random());
      this.sparks.push({ p: new THREE.Vector3().copy(p), v, c: new THREE.Color(color), life: l, max: l, g: gravity });
    }
  }

  // Flat ring on the ground: an expanding shock, or a filling warning circle.
  ring(p, color, r0, r1, dur, { warn = false, width = 0.35 } = {}) {
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - width / Math.max(r1, 0.5), 1, 56),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(p.x, 0.09, p.z);
    this.scene.add(m);
    const r = { m, r0, r1, dur, t: 0, warn };
    if (warn) {
      r.fill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }));
      r.fill.rotation.x = -Math.PI / 2;
      r.fill.position.set(p.x, 0.08, p.z);
      this.scene.add(r.fill);
    }
    this.rings.push(r);
    return r;
  }

  flash(p, color, size = 2.5, dur = 0.14) {
    const s = glowSprite(color, size, 1);
    s.position.copy(p);
    this.scene.add(s);
    this.flashes.push({ s, t: 0, dur, size });
  }

  kick(a) { this.shake = Math.min(1, Math.max(this.shake, a)); }

  update(dt, focus, t) {
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const D = this.d;
    this.chips = this.chips.filter((k) => (k.life -= dt) > 0);
    this.chips.forEach((k, i) => {
      k.v.y -= 16 * dt;
      k.p.addScaledVector(k.v, dt);
      if (k.p.y < k.s * 0.5) { k.p.y = k.s * 0.5; k.v.y *= -0.35; k.v.x *= 0.6; k.v.z *= 0.6; }
      k.r.x += k.v.x * dt * 3;
      k.r.y += k.v.z * dt * 3;
      D.position.copy(k.p);
      D.rotation.set(k.r.x, k.r.y, 0);
      D.scale.setScalar(k.s * Math.min(1, k.life * 3));
      D.updateMatrix();
      this.chipMesh.setMatrixAt(i, D.matrix);
      this.chipMesh.setColorAt(i, k.c);
    });
    this.chipMesh.count = this.chips.length;
    this.chipMesh.instanceMatrix.needsUpdate = true;
    this.chipMesh.instanceColor.needsUpdate = true;

    this.sparks = this.sparks.filter((k) => (k.life -= dt) > 0);
    this.sparks.forEach((k, i) => {
      k.v.y -= k.g * dt;
      k.v.multiplyScalar(1 - dt * 1.5);
      k.p.addScaledVector(k.v, dt);
      if (k.p.y < 0.05) { k.p.y = 0.05; k.v.y *= -0.4; }
      const f = k.life / k.max;
      this.sPos.set([k.p.x, k.p.y, k.p.z], i * 3);
      this.sCol.set([k.c.r * f * 1.6, k.c.g * f * 1.6, k.c.b * f * 1.6], i * 3);
    });
    this.sGeo.setDrawRange(0, this.sparks.length);
    this.sGeo.attributes.position.needsUpdate = true;
    this.sGeo.attributes.color.needsUpdate = true;

    this.rings = this.rings.filter((r) => {
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      if (r.warn) {
        r.m.scale.setScalar(r.r1);
        r.fill.scale.setScalar(Math.max(0.01, r.r1 * k));
        r.m.material.opacity = 0.75;
      } else {
        r.m.scale.setScalar(Math.max(0.01, r.r0 + (r.r1 - r.r0) * k));
        r.m.material.opacity = 1 - k * k;
      }
      if (k < 1) return true;
      for (const m of [r.m, r.fill]) if (m) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
      return false;
    });

    this.flashes = this.flashes.filter((f) => {
      f.t += dt;
      const k = f.t / f.dur;
      f.s.material.opacity = Math.max(0, 1 - k);
      f.s.scale.setScalar(f.size * (0.6 + k * 0.6));
      if (k < 1) return true;
      this.scene.remove(f.s);
      f.s.material.dispose();
      return false;
    });

    const a = this.dust.geometry.attributes.position, arr = a.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] += Math.sin(t * 0.4 + i) * dt * 0.25;
      arr[i + 1] += Math.cos(t * 0.3 + i) * dt * 0.12;
      arr[i] = focus.x - 12 + ((((arr[i] - focus.x + 12) % 24) + 24) % 24);
      arr[i + 1] = ((arr[i + 1] % 6) + 6) % 6;
      arr[i + 2] = focus.z - 12 + ((((arr[i + 2] - focus.z + 12) % 24) + 24) % 24);
    }
    a.needsUpdate = true;
  }
}

// Ribbon that follows the pick's edge during a swing.
export class Trail {
  constructor(scene, n = 16) {
    this.n = n;
    this.pts = [];
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 6);
    const g = this.geo = new THREE.BufferGeometry(), idx = [];
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(dt, on, tip, inner, color) {
    if (on) this.pts.unshift({ a: tip.getWorldPosition(new THREE.Vector3()), b: inner.getWorldPosition(new THREE.Vector3()), t: 0 });
    for (const p of this.pts) p.t += dt;
    this.pts = this.pts.filter((p) => p.t < 0.16).slice(0, this.n);
    this.geo.setDrawRange(0, Math.max(0, this.pts.length - 1) * 6);
    this.pts.forEach((p, i) => {
      const f = 1 - p.t / 0.16;
      this.pos.set([p.a.x, p.a.y, p.a.z, p.b.x, p.b.y, p.b.z], i * 6);
      this.col.set([color.r * f, color.g * f, color.b * f, color.r * f * 0.08, color.g * f * 0.08, color.b * f * 0.08], i * 6);
    });
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
