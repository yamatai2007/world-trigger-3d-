// effects.js — Trion cube particles, slash arcs, shockwaves, damage numbers, hitstop/shake state.
import * as THREE from 'three';

const CUBE_GEO = new THREE.BoxGeometry(0.22, 0.22, 0.22);
const MAX_PARTICLES = 900;
// Round-13: the instanced cubes were capped, but rings / streaks /
// ghosts / damage-number DOM nodes were not — long fights accumulated
// them. Hard caps now; the oldest entry is disposed to make room.
const MAX_RINGS = 42, MAX_STREAKS = 60, MAX_GHOSTS = 10, MAX_DMG_NODES = 24, MAX_BEAMS = 24;
const BEAM_GEO = new THREE.CylinderGeometry(0.55, 0.9, 7.5, 12, 1, true);
// Round-17: particle instance colors are stored HDR-boosted so Trion
// sparks/shards/dissolve cubes exceed the bloom threshold (1.0) in the
// composer's linear buffer; on the plain path they simply read brighter.
const HDR_BOOST = 1.35;
const FLASH_GEO = new THREE.SphereGeometry(1, 12, 9);

// Round-15 blob shadows: characters read as "floating" under a high
// sun with one shadow-casting light; a soft dark disc under each body
// grounds them. One shared canvas texture + geometry; per-mesh material
// (opacity differs: flyers fade). Defensive: if canvas is unavailable
// (headless sim stubs), falls back to a flat dark circle.
let _blobTex = null; const _blobPlane = new THREE.PlaneGeometry(2, 2); const _blobCircle = new THREE.CircleGeometry(1, 24);
export function makeBlobShadow(radius, opacity = 0.34) {
  let m;
  try {
    if (!_blobTex) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const ctx = cv.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      g.addColorStop(0, 'rgba(8,10,14,0.9)'); g.addColorStop(0.7, 'rgba(8,10,14,0.42)'); g.addColorStop(1, 'rgba(8,10,14,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
      _blobTex = new THREE.CanvasTexture(cv);
    }
    m = new THREE.Mesh(_blobPlane, new THREE.MeshBasicMaterial({ map: _blobTex, transparent: true, opacity, depthWrite: false }));
  } catch {
    m = new THREE.Mesh(_blobCircle, new THREE.MeshBasicMaterial({ color: 0x0a0c10, transparent: true, opacity: opacity * 0.7, depthWrite: false }));
  }
  m.rotation.x = -Math.PI / 2; m.scale.setScalar(radius); m.renderOrder = 1;
  return m;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(CUBE_GEO, this.mat.clone(), MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.dummy = new THREE.Object3D();
    this.active = [];
    this.hitstop = 0; this.shake = 0; this.slowmo = 0; this.ghosts = [];
    this.flashEl = document.getElementById('flash');
    this.cutinEl = document.getElementById('cutin');
    this.cutinText = document.getElementById('cutin-text');
    this.layer = document.getElementById('damage-layer');
    this.rings = [];
    this.beams = []; // round-14: spawn pillars + death core flashes (shared geos)
    this.streaks = []; // speed lines (round-9): thin stretched boxes, own list
    this.particleScale = 1; // quality manager (main.js): 0.5 at the lowest step
  }
  setParticleScale(s) { this.particleScale = s; }
  pushRing(entry) {
    if (this.rings.length >= MAX_RINGS) { const old = this.rings.shift(); this.scene.remove(old.m); old.m.geometry.dispose(); old.m.material.dispose(); }
    this.rings.push(entry);
  }
  burst(pos, color = 0x9fe8ff, count = 16, speed = 5, life = 0.7, gravity = -9) {
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      if (this.active.length >= MAX_PARTICLES) break;
      const v = new THREE.Vector3((Math.random() - .5), Math.random() * .9, (Math.random() - .5)).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.active.push({ p: pos.clone(), v, life: life * (0.6 + Math.random() * 0.7), maxLife: life, color: new THREE.Color(color).multiplyScalar(HDR_BOOST), size: 0.6 + Math.random() * 0.9, gravity });
    }
  }
  trail(pos, color = 0x66d9ff) { this.burst(pos, color, 1, 0.4, 0.28, 0); }
  // Charge convergence (round-15): Trion motes spawn in a shell around
  // the forming cube and rush INWARD — the "gathering" read while a
  // shooter holds a charge. Velocity aims at the target with the speed
  // that arrives in ~0.25s; the particle dies about as it lands.
  converge(target, color = 0xc8ff4d, count = 2) {
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      if (this.active.length >= MAX_PARTICLES) break;
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), r = 0.7 + Math.random() * 0.7;
      const p = new THREE.Vector3(target.x + r * Math.sin(ph) * Math.cos(th), target.y + r * Math.cos(ph) * 0.7, target.z + r * Math.sin(ph) * Math.sin(th));
      const v = target.clone().sub(p).multiplyScalar(3.6 + Math.random() * 1.2);
      this.active.push({ p, v, life: 0.3, maxLife: 0.3, color: new THREE.Color(color).multiplyScalar(HDR_BOOST), size: 0.5 + Math.random() * 0.5, gravity: 0 });
    }
  }
  // Big, fast glowing cube shards for hit impacts (round-5 hit feel):
  // larger instances than burst() so a hit reads as solid Trion chunks.
  shards(pos, color = 0xffffff, count = 5, speed = 5.5) {
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      if (this.active.length >= MAX_PARTICLES) break;
      const v = new THREE.Vector3((Math.random() - .5), Math.random() * .85, (Math.random() - .5)).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      this.active.push({ p: pos.clone(), v, life: 0.42 * (0.7 + Math.random() * 0.6), maxLife: 0.42, color: new THREE.Color(color).multiplyScalar(HDR_BOOST), size: 1.35 + Math.random() * 1.1, gravity: -13 });
    }
  }
  // Trion-cube dissolve for enemy deaths: chunky cubes that pop outward
  // and drift up briefly before fading — the "body was made of cubes" look.
  cubeDissolve(pos, color = 0xffcf3f, count = 12) {
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      if (this.active.length >= MAX_PARTICLES) break;
      const v = new THREE.Vector3((Math.random() - .5), Math.random() * .95, (Math.random() - .5)).normalize().multiplyScalar(2.1 + Math.random() * 2.6);
      this.active.push({ p: pos.clone(), v, life: 0.85 * (0.7 + Math.random() * 0.6), maxLife: 0.85, color: new THREE.Color(color).multiplyScalar(HDR_BOOST), size: 1.6 + Math.random() * 1.5, gravity: -3.2 });
    }
  }
  // Tiny haptic taps (mobile only; no-op where navigator.vibrate is absent).
  // Non-forced calls are throttled so volleys don't turn into a buzz-saw.
  buzz(pattern, force = false) {
    const now = performance.now();
    if (!force && now - (this._buzzT || -1e9) < 70) return;
    this._buzzT = now;
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(pattern); } catch {}
  }
  pushBeam(entry) {
    if (this.beams.length >= MAX_BEAMS) { const old = this.beams.shift(); this.scene.remove(old.m); old.m.material.dispose(); }
    this.beams.push(entry);
  }
  // Round-14 canon: an enemy materializes under a pillar of light with
  // an expanding ground ring (the Gate-arrival read).
  spawnBeacon(pos, color = 0xbfefff) {
    const m = new THREE.Mesh(BEAM_GEO, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(pos.x, 3.75, pos.z);
    this.scene.add(m); this.pushBeam({ m, life: 0.85, maxLife: 0.85, grow: 0 });
    this.ring(pos, color, 3.4);
  }
  // Round-14 canon: the core flashes once, bright, as the body breaks.
  coreFlash(pos, color = 0xc8ff4d) {
    const m = new THREE.Mesh(FLASH_GEO, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.position.copy(pos); m.scale.setScalar(0.35);
    this.scene.add(m); this.pushBeam({ m, life: 0.3, maxLife: 0.3, grow: 5.2 });
  }
  ring(pos, color = 0x9fe8ff, maxR = 3) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    m.position.copy(pos); m.position.y = Math.max(0.06, pos.y); m.rotation.x = -Math.PI / 2;
    this.scene.add(m); this.pushRing({ m, r: 0.3, maxR, life: 0.4 });
  }
  // opts (round-9): linger = lifetime multiplier (Kogetsu's golden trail
  // hangs ~0.15s+), thin = tube-radius scale (Scorpion's arcs are much
  // thinner/faster), core = core-line color override.
  slashArc(pos, dir, color = 0xbffbff, range = 3.2, opts = {}) {
    const thin = opts.thin || 1, linger = opts.linger || 1;
    const geo = new THREE.TorusGeometry(range * 0.62, 0.15 * thin, 6, 24, Math.PI * 0.95);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    m.position.copy(pos); m.lookAt(pos.clone().add(dir)); m.rotateX(Math.PI / 2.4);
    this.scene.add(m); this.pushRing({ m, r: 1, maxR: 1.35, life: 0.18 * linger, fadeOnly: true });
    const glow = new THREE.Mesh(new THREE.TorusGeometry(range * 0.66, 0.4 * thin, 6, 24, Math.PI * 0.95), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }));
    glow.position.copy(pos); glow.lookAt(pos.clone().add(dir)); glow.rotateX(Math.PI / 2.4);
    this.scene.add(glow); this.pushRing({ m: glow, r: 1, maxR: 1.4, life: 0.22 * linger, fadeOnly: true });
    const core = new THREE.Mesh(new THREE.TorusGeometry(range * 0.6, 0.075 * thin, 6, 24, Math.PI * 0.95), new THREE.MeshBasicMaterial({ color: opts.core || 0xffffff, transparent: true, opacity: 1 }));
    core.position.copy(pos); core.lookAt(pos.clone().add(dir)); core.rotateX(Math.PI / 2.4);
    this.scene.add(core); this.pushRing({ m: core, r: 1, maxR: 1.3, life: 0.13 * linger, fadeOnly: true });
    // Round-15: a wide, faint ribbon that outlives the arc — the trail
    // the eye keeps after the cut (still capped by MAX_RINGS).
    const ribbon = new THREE.Mesh(new THREE.TorusGeometry(range * 0.64, 0.55 * thin, 6, 24, Math.PI * 0.95), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22 }));
    ribbon.position.copy(pos); ribbon.lookAt(pos.clone().add(dir)); ribbon.rotateX(Math.PI / 2.4);
    this.scene.add(ribbon); this.pushRing({ m: ribbon, r: 1, maxR: 1.32, life: 0.34 * linger, fadeOnly: true, oMul: 0.3 });
    const impact = pos.clone().add(dir.clone().multiplyScalar(range * 0.6));
    this.burst(impact, color, 10, 3, 0.35, 0);
    this.shards(impact, color, 5, 6); // bright cube shards kicked off the cut
  }
  // Speed lines: a fan of thin stretched boxes streaking along dir —
  // used for Scorpion's leg-blade strike (round-9).
  speedLines(pos, dir, color = 0xffffff, count = 5) {
    const geo = new THREE.BoxGeometry(0.035, 0.035, 1.15);
    const fwd = dir.clone(); fwd.y = 0; if (fwd.lengthSq() < 0.01) fwd.set(0, 0, 1); fwd.normalize();
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
    for (let i = 0; i < count; i++) {
      if (this.streaks.length >= MAX_STREAKS) { const old = this.streaks.shift(); this.scene.remove(old.m); old.m.geometry.dispose(); old.m.material.dispose(); }
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
      m.position.copy(pos).addScaledVector(side, (Math.random() - .5) * 1.5); m.position.y += (Math.random() - .5) * 0.5;
      m.lookAt(m.position.clone().add(fwd));
      this.scene.add(m); this.streaks.push({ m, life: 0.16, maxLife: 0.16, dir: fwd.clone() });
    }
  }
  damageNumber(worldPos, amount, camera, kind = '') {
    if (!this.layer) return;
    if (this.layer.children && this.layer.children.length >= MAX_DMG_NODES) this.layer.children[0].remove(); // cap live DOM nodes
    const v = worldPos.clone().project(camera);
    if (v.z > 1) return;
    const el = document.createElement('div');
    el.className = 'dmg ' + kind; el.textContent = Math.round(amount);
    el.style.left = ((v.x * 0.5 + 0.5) * innerWidth + (Math.random() * 24 - 12)) + 'px';
    el.style.top = ((-v.y * 0.5 + 0.5) * innerHeight) + 'px';
    this.layer.appendChild(el); setTimeout(() => el.remove(), 850);
  }
  afterimage(sourceGroup, color = 0x66d9ff) {
    // Cheap ghost: clone visible meshes as flat transparent silhouettes.
    const ghost = new THREE.Group();
    sourceGroup.updateMatrixWorld(true);
    sourceGroup.traverse(o => {
      if (o.isMesh) {
        const m = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34, depthWrite: false }));
        o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
        ghost.add(m);
      }
    });
    if (this.ghosts.length >= MAX_GHOSTS) { const old = this.ghosts.shift(); this.scene.remove(old.g); old.g.traverse(o => { if (o.isMesh) o.material.dispose(); }); }
    this.scene.add(ghost); this.ghosts.push({ g: ghost, life: 0.32 });
  }
  flash(opacity = 0.75) { if (this.flashEl) { this.flashEl.style.transition = 'none'; this.flashEl.style.opacity = opacity; requestAnimationFrame(() => { this.flashEl.style.transition = 'opacity .45s'; this.flashEl.style.opacity = 0; }); } }
  cutin(text) { if (this.cutinEl) { this.cutinText.textContent = text; this.cutinEl.classList.remove('hidden'); const el = this.cutinText; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; setTimeout(() => this.cutinEl.classList.add('hidden'), 920); } }
  addSlowmo(t) { this.slowmo = Math.max(this.slowmo, t); }
  addHitstop(t) { this.hitstop = Math.max(this.hitstop, t); }
  addShake(a) { this.shake = Math.max(this.shake, a); }
  update(dt) {
    // particles
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i]; a.life -= dt;
      if (a.life <= 0) { this.active.splice(i, 1); continue; }
      a.v.y += a.gravity * dt; a.p.addScaledVector(a.v, dt);
      if (a.p.y < 0.1) { a.p.y = 0.1; a.v.y *= -0.4; }
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const a = this.active[i];
      if (a) {
        this.dummy.position.copy(a.p);
        const s = a.size * (a.life / a.maxLife);
        this.dummy.scale.setScalar(Math.max(0.01, s));
        this.dummy.rotation.set(a.life * 3, a.life * 5, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        this.mesh.setColorAt(i, a.color);
      } else {
        this.dummy.position.set(0, -100, 0); this.dummy.scale.setScalar(0.001); this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life -= dt;
      if (!r.fadeOnly) { r.r += dt * 14; r.m.scale.setScalar(Math.min(r.maxR, r.r)); }
      r.m.material.opacity = Math.max(0, r.life * 2.2) * (r.oMul || 1);
      if (r.life <= 0) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    // beams / core flashes: fade out; flashes also expand
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]; b.life -= dt;
      const k = Math.max(0, b.life / b.maxLife);
      b.m.material.opacity = (b.grow ? 0.95 : 0.5) * k;
      if (b.grow) b.m.scale.setScalar(0.35 + (1 - k) * b.grow * 0.3);
      if (b.life <= 0) { this.scene.remove(b.m); b.m.material.dispose(); this.beams.splice(i, 1); }
    }
    // speed-line streaks: drift along their direction while fading
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const s = this.streaks[i]; s.life -= dt;
      s.m.position.addScaledVector(s.dir, dt * 7);
      s.m.material.opacity = Math.max(0, 0.9 * (s.life / s.maxLife));
      if (s.life <= 0) { this.scene.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); this.streaks.splice(i, 1); }
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.4);
    if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - dt);
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const gh = this.ghosts[i]; gh.life -= dt;
      gh.g.traverse(o => { if (o.isMesh) o.material.opacity = Math.max(0, gh.life); });
      if (gh.life <= 0) { this.scene.remove(gh.g); gh.g.traverse(o => { if (o.isMesh) o.material.dispose(); }); this.ghosts.splice(i, 1); } // ghost materials are per-ghost; geometries are borrowed from the source group and stay
    }
  }
}
