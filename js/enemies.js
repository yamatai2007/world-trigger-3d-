// enemies.js — Procedural Trion soldiers with distinct silhouettes + AI.
// Marmod (burrow melee) / Bamster (charge) / Ilgar (flying bomber) / Rabbit (boss).
import * as THREE from 'three';
import { audio } from './audio.js?v=17';
import { groundHeightAt, getColliders } from './world.js?v=17';
import { getModel } from './models.js?v=17';
import { makeBlobShadow } from './effects.js?v=17';

// Player hurtbox (round-9): ONE consistent cylinder for every enemy-side
// damage test — radius 0.55, height 1.7 (see player.js PLAYER_HURT_R/H).
export const PLAYER_HURT_R = 0.55;
export const PLAYER_HURT_H = 1.7;
// F9 debug: visible wireframe hurtbox cylinders (main.js toggles this).
let HITBOX_DEBUG = false;
const DEBUG_ENEMIES = new Set();
export function setHitboxDebug(on) { HITBOX_DEBUG = on; for (const e of DEBUG_ENEMIES) if (e.debugBox) e.debugBox.visible = on; }

let NEXT_ID = 1;
const _grad = (() => { const t = new THREE.DataTexture(new Uint8Array([100, 165, 225, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const M = c => new THREE.MeshToonMaterial({ color: c, gradientMap: _grad });
function ol(mesh, sc = 1.05) { const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x0a1018, side: THREE.BackSide })); o.scale.setScalar(sc); mesh.add(o); return mesh; }
function bx(w, h, d, c, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
function sph(r, c, x, y, z, parent, w = 10, h = 8) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, w, h), M(c)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
// Fresnel rim shell (round-5 graphics): a slightly larger BackSide copy of
// each outlined main part, additive shader — glows only near the silhouette
// so Trion soldiers pop against the city, anime-style. One shared material.
// Round-14 toon conversion for GLB materials (same cel grammar as
// player.js): MeshStandardMaterial from Blender read as muddy brown
// boxes under the warm sun, so lit parts become MeshToonMaterial with
// the shared 4-step gradient and emissive Trion parts become flat
// MeshBasicMaterial. The Rabbit also gets BackSide outline hulls.
const HULL_MAT = new THREE.MeshBasicMaterial({ color: 0x0d1522, side: THREE.BackSide });
function toonMat(mt) {
  const e = mt.emissive, glow = e && (mt.emissiveIntensity || 0) > 0.05 && (e.r + e.g + e.b) > 0.05;
  if (glow) return new THREE.MeshBasicMaterial({ color: e.clone().multiplyScalar(Math.min(1.7, mt.emissiveIntensity || 1)) });
  // Round-17: Ilgar wing membranes — a whisper of translucency (0.96)
  // plus a warm emissive tint so the wings read as membrane, not plate.
  if (mt.name && mt.name.indexOf('ilgarWing') === 0) {
    return new THREE.MeshToonMaterial({ color: mt.color, gradientMap: _grad, transparent: true, opacity: 0.96, emissive: 0x2a1a05 });
  }
  const m2 = new THREE.MeshToonMaterial({ color: mt.color, gradientMap: _grad });
  if (mt.map) m2.map = mt.map; // round-17: keep any authored map
  if (mt.vertexColors) m2.vertexColors = true;
  return m2;
}
function addHull(o) {
  o.geometry.computeBoundingBox();
  const s = new THREE.Vector3(); o.geometry.boundingBox.getSize(s); s.multiply(o.scale);
  const c = [s.x, s.y, s.z].sort((a, b) => b - a);
  if (c[0] > 0.3 && c[1] > 0.11) {
    const hull = new THREE.Mesh(o.geometry, HULL_MAT);
    hull.scale.setScalar(1.05);
    hull.userData.hull = true;
    o.add(hull);
  }
}
function rimMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(color) } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0); gl_FragColor = vec4(c, f * 0.85); }',
    transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
  });
}
function addRimShells(group, color) {
  const mat = rimMaterial(color);
  const targets = [];
  group.traverse(o => { if (o.isMesh && o.children.some(ch => ch.isMesh && ch.material && ch.material.side === THREE.BackSide)) targets.push(o); });
  for (const m of targets) { const sh = new THREE.Mesh(m.geometry, mat); sh.scale.setScalar(1.07); m.add(sh); }
}

export class Enemy {
  constructor(scene, type, pos) {
    this.id = NEXT_ID++; this.type = type; this.scene = scene;
    this.group = new THREE.Group(); this.group.position.copy(pos); scene.add(this.group);
    this.pos = this.group.position; this.alive = true; this.flash = 0; this.stateT = Math.random() * 2;
    this.vel = new THREE.Vector3(); this.home = pos.clone();
    // Rebalanced after playtest (was: bail-out in 7-9s). Enemy DPS is now
    // budgeted: marmod 4dmg/2.9s cycle ≈1.4, bamster 8dmg/~6s ≈1.3,
    // ilgar 6dmg/3.6s ≈1.7 (telegraphed, avoidable), rabbit slash 12dmg/1.5s.
    // Combined with the 1-attacker engagement token (see update()), an idle
    // new player survives ~90s; a fighting player kills a marmod in ~4 hits.
    // hurtR / hurtH / hurtBaseY (round-9 hitbox overhaul): the explicit
    // hurtbox cylinder, derived from each model's ACTUAL dimensions —
    // marmod: low wide dome (body sphere r0.85 scaled 1.15/0.78/1.3, top
    // ~1.3) -> R1.05 H1.35. bamster: body box 2.6x1.7x3.6 + head/horn,
    // top ~2.9 -> R1.9 H2.9. ilgar: flying — core hangs ~1.1 below the
    // group origin, wing plane at origin -> R2.0, base -1.1, H1.6.
    // rabbit: slim 3m humanoid (torso half-width ~0.5, arms at ±0.68,
    // head top ~3.2; the old radius 1.35 made it hittable from absurd
    // range) -> R0.75 H3.2. `radius` stays as the movement/separation
    // radius only; ALL damage tests use hurt*.
    const stats = {
      marmod: { hp: 42, speed: 2.6, dmg: 4, radius: 0.85, aim: 0.6, score: 100, hurtR: 1.05, hurtH: 1.35, hurtBaseY: 0 },
      bamster: { hp: 120, speed: 2.2, dmg: 8, radius: 1.6, aim: 1.2, score: 250, hurtR: 1.9, hurtH: 2.9, hurtBaseY: 0 },
      ilgar: { hp: 60, speed: 5.2, dmg: 6, radius: 1.3, aim: 0.4, score: 300, hurtR: 2.0, hurtH: 1.6, hurtBaseY: -1.1 },
      rabbit: { hp: 620, speed: 5.4, dmg: 12, radius: 1.35, aim: 1.5, score: 2000, hurtR: 0.75, hurtH: 3.2, hurtBaseY: 0 },
    }[type];
    // Round-15 blob shadow (grounds the body; Ilgar's fades with altitude)
    this.blobR = { marmod: 1.25, bamster: 2.3, ilgar: 2.6, rabbit: 1.1 }[type];
    this.blob = makeBlobShadow(this.blobR, 0.34); scene.add(this.blob);
    this.blob.position.set(pos.x, 0.05, pos.z);
    this.mode = 'approach'; this.modeT = 0; this.windup = 0; this.flinchT = 0;
    this.wanderT = 0; this.wanderTarget = pos.clone(); // Bagworm-cloak wander (round-10)
    Object.assign(this, { maxHp: stats.hp, hp: stats.hp, speed: stats.speed, dmg: stats.dmg, radius: stats.radius, aimHeight: stats.aim, score: stats.score, hurtR: stats.hurtR, hurtH: stats.hurtH, hurtBaseY: stats.hurtBaseY });
    this.isBoss = type === 'rabbit'; this.flyY = type === 'ilgar' ? 8 + Math.random() * 3 : 0;
    this.buildModel();
    // F9 debug hurtbox: wireframe cylinder matching hurtR/hurtH/hurtBaseY.
    this.debugBox = new THREE.Mesh(
      new THREE.CylinderGeometry(this.hurtR, this.hurtR, this.hurtH, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff40ff, wireframe: true, transparent: true, opacity: 0.85, depthTest: false })
    );
    this.debugBox.position.y = this.hurtBaseY + this.hurtH / 2;
    this.debugBox.visible = HITBOX_DEBUG;
    this.group.add(this.debugBox);
    DEBUG_ENEMIES.add(this);
    // Trion-cube spawn-in (round-5): the body assembles from cubes over
    // ~0.6s (scale-up + cube sparks) and does not act during it. Spawns
    // happen inside the 3s grace window (or far away, for the boss), so
    // AI timing vs. the verified sim is unchanged.
    this.spawnT = 0.6; this.spawnFxT = 0;
    this.group.scale.setScalar(0.25);
  }
  buildModel() {
    // Round-11: prefer the Blender GLB when models.js has it loaded;
    // any problem (not loaded yet, incomplete rig) falls back to the
    // procedural build below — visuals only, stats/AI untouched.
    if (this.tryGLBModel()) { this.makeHpBar(); return; }
    // Anime palette (round-9, researched — docs/anime-reference.md):
    // canon body colors DIFFER per type (Weblio/Wikipedia): Bamster is
    // WHITE, Marmod is LIGHT GRAY, Ilgar is YELLOW, Rabbit (plain) is
    // white. Round 8's all-charcoal pass contradicted canon and is
    // corrected here; the glow stays YELLOW-GREEN Trion cores/eyes.
    const g = this.group, eye = new THREE.MeshBasicMaterial({ color: 0xc8ff4d });
    let dark = 0x14161c, shell = 0x23262e;
    if (this.type === 'marmod') { shell = 0x8f979e; dark = 0x3a3f46; }        // light gray body, darker limbs
    else if (this.type === 'bamster') { shell = 0xd9dde0; dark = 0xaeb4b8; }  // white body, light-gray limbs/head
    else if (this.type === 'ilgar') { shell = 0xd9a83c; dark = 0x8a6a24; }    // yellow body, brown-gold tips/fin
    const eyeAt = (x, y, z, s = 0.09) => { const e = new THREE.Mesh(new THREE.SphereGeometry(s, 8, 8), eye); e.position.set(x, y, z); g.add(e); };
    if (this.type === 'marmod') { // mole: low armored dome, drill claws, single eye band
      const body = ol(sph(0.85, shell, 0, 0.62, 0, g)); body.scale.set(1.15, 0.78, 1.3);
      for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.5, 6), M(0x9aa2ac)); sp.position.set((i % 2 ? 0.35 : -0.35), 1.05, -0.5 + (i >> 1) * 0.55); sp.rotation.x = -0.5; sp.castShadow = true; g.add(sp); } // back spikes
      bx(0.34, 0.05, 0.13, 0xc8ff4d, 0, 1.13, -0.3, g); // small rear core slit (round-16: the old 0.9x0.9 glow slab read as a cheese patch from above — matches the GLB redesign)
      bx(1.1, 0.22, 0.5, dark, 0, 0.95, 0.35, g);
      for (const s of [-1, 1]) { const claw = bx(0.16, 0.7, 0.3, 0x9aa2ac, s * 0.78, 0.42, 0.55, g); claw.rotation.x = 0.7; claw.rotation.z = s * 0.4; const leg = bx(0.22, 0.5, 0.22, dark, s * 0.5, 0.25, -0.5, g); void leg; }
      eyeAt(0, 0.78, 0.98, 0.13);
      this.animParts = { body };
    } else if (this.type === 'bamster') { // huge quadruped with horn + back plates
      const body = ol(bx(2.6, 1.7, 3.6, shell, 0, 1.7, 0, g)); body.rotation.x = 0.04;
      for (const sd of [-1, 1]) { bx(0.18, 1.2, 2.6, 0xc3c8cb, sd * 1.38, 1.7, 0, g); const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.8, 6), M(0x9aa2ac)); tusk.position.set(sd * 0.85, 1.1, 2.9); tusk.rotation.x = 1.9; g.add(tusk); } // side plates + tusks
      const tail = bx(0.3, 0.3, 1.4, dark, 0, 2, -2.4, g); tail.rotation.x = 0.5;
      for (let i = 0; i < 3; i++) bx(2.2 - i * 0.3, 0.35, 0.8, dark, 0, 2.7, -1 + i, g);
      const head = bx(1.5, 1.1, 1.4, dark, 0, 1.5, 2.2, g); void head;
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.6, 8), M(0x9aa2ac)); horn.position.set(0, 2.3, 2.9); horn.rotation.x = 1.1; horn.castShadow = true; g.add(horn);
      this.legs = [];
      for (const [x, z] of [[-1, 1.3], [1, 1.3], [-1, -1.3], [1, -1.3]]) this.legs.push(bx(0.5, 1.5, 0.5, dark, x, 0.75, z, g));
      eyeAt(-0.4, 1.7, 2.95, 0.11); eyeAt(0.4, 1.7, 2.95, 0.11);
      this.animParts = { body };
    } else if (this.type === 'ilgar') { // flying manta: wide wing, hanging core
      const wing = ol(bx(5.6, 0.22, 2.4, shell, 0, 0, 0, g)); wing.rotation.y = 0;
      bx(4.6, 0.1, 0.5, 0xc8ff4d, 0, 0.14, 0.8, g); // glowing wing stripe (yellow-green Trion)
      const tipL = bx(1.6, 0.18, 1.1, dark, -3.2, 0, -0.5, g); tipL.rotation.z = 0.25; const tipR = bx(1.6, 0.18, 1.1, dark, 3.2, 0, -0.5, g); tipR.rotation.z = -0.25;
      sph(0.62, dark, 0, -0.45, 0, g);
      eyeAt(0, -0.4, 0.55, 0.16);
      this.animParts = { wing };
    } else { // rabbit: tall white humanoid, long ears, core in chest — cleaner/brighter white (round-8), deeper red accents
      const white = 0xf5f8fb;
      const torso = ol(bx(0.95, 1.25, 0.55, white, 0, 1.75, 0, g));
      for (const sd of [-1, 1]) { bx(0.34, 0.2, 0.4, 0xc3ccd6, sd * 0.62, 2.32, 0, g); bx(0.17, 0.22, 0.12, 0xe8382a, sd * 0.2, 4.18, 0, g); } // shoulder pads + red ear tips
      sph(0.42, white, 0, 2.75, 0, g, 12, 10);
      for (const s of [-1, 1]) { const ear = bx(0.16, 1.15, 0.1, white, s * 0.2, 3.55, 0, g); ear.rotation.z = s * -0.14; }
      this.armL = bx(0.24, 1.25, 0.24, white, -0.68, 1.8, 0, g); this.armR = bx(0.24, 1.25, 0.24, white, 0.68, 1.8, 0, g);
      this.armL.geometry.translate(0, -0.5, 0); this.armR.geometry.translate(0, -0.5, 0);
      this.armL.position.y = 2.3; this.armR.position.y = 2.3;
      this.legL = bx(0.28, 1.1, 0.28, white, -0.26, 0.55, 0, g); this.legR = bx(0.28, 1.1, 0.28, white, 0.26, 0.55, 0, g);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.29), new THREE.MeshBasicMaterial({ color: 0xffd94d })); core.position.set(0, 1.9, 0.34); g.add(core); // emphasized glowing core
      eyeAt(-0.14, 2.8, 0.38, 0.07); eyeAt(0.14, 2.8, 0.38, 0.07);
      this.animParts = { torso };
    }
    // --- extra silhouette detail (graphics pass) ---
    const glowY = new THREE.MeshBasicMaterial({ color: 0xc8ff4d }); // yellow-green Trion glow (soldiers)
    if (this.type === 'marmod') {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 6), M(0x9aa2ac)); horn.position.set(0, 0.72, 1.05); horn.rotation.x = 1.25; g.add(horn); // nose drill
      const tail = bx(0.18, 0.18, 0.8, dark, 0, 0.5, -1.15, g); tail.rotation.x = -0.35;
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.09, 0.06), glowY); band.position.set(0, 0.86, 0.92); g.add(band); // glowing eye band
    } else if (this.type === 'bamster') {
      for (const sd of [-1, 1]) { bx(0.9, 0.5, 1.5, 0xc3c8cb, sd * 1.05, 2.85, 0.6, g); const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 2.2), glowY); st.position.set(sd * 1.5, 1.95, 0, g); g.add(st); } // shoulder armor + glow seams
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.9, 6), M(0x9aa2ac)); crest.position.set(0, 2.35, 2.2); crest.rotation.x = -0.3; g.add(crest);
    } else if (this.type === 'ilgar') {
      const fin = bx(0.16, 0.9, 0.7, dark, 0, 0.35, -1.35, g); fin.rotation.x = 0.3;
      bx(3.4, 0.08, 0.34, 0xc8ff4d, 0, -0.14, -0.7, g); // second wing stripe (underside)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 14), glowY); ring.position.set(0, -0.4, 0.58); g.add(ring); // eye ring
    } else {
      bx(0.8, 0.5, 0.1, 0xc3ccd6, 0, 0.95, 0.3, g); bx(0.8, 0.5, 0.1, 0xc3ccd6, 0, 0.95, -0.3, g); // waist cloth (front/back)
      const blade = bx(0.05, 0.85, 0.16, 0xffd94d, 0.78, 1.55, 0.28, g); blade.rotation.x = 0.5; // arm blade (glow)
      const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.065, 6, 16), new THREE.MeshBasicMaterial({ color: 0xffd94d })); coreRing.position.set(0, 1.9, 0.35); g.add(coreRing); // emphasized core ring
    }
    // HP bar sprite (canvas). FIX (playtest: "giant yellow bar across the
    // screen"): the old sprite used sizeAttenuation with a 1.9-3.4m scale, so
    // an enemy sticking to the player filled the screen with it. Now
    // sizeAttenuation:false with a small screen-fraction scale, and update()
    // only shows it when the enemy is damaged and within 20m.
    this.makeHpBar();
    addRimShells(g, this.isBoss ? 0xff6040 : 0xc8ff4d); // yellow-green Trion rim (red for the Rabbit)
  }
  // HP bar sprite (canvas) — shared by the procedural and GLB builds.
  makeHpBar() {
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 12;
    this.hpCtx = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv);
    this.hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
    this.hpSprite.scale.set(this.isBoss ? 0.12 : 0.08, this.isBoss ? 0.015 : 0.010, 1);
    this.hpSprite.visible = false;
    this.hpSprite.position.y = this.type === 'ilgar' ? 1.4 : this.type === 'bamster' ? 3.6 : this.type === 'rabbit' ? 4.4 : 1.8;
    this.group.add(this.hpSprite); this.drawHp();
  }
  // Round-11 GLB build: clone the Blender scene, clone its materials
  // (the hit-flash traverse mutates emissive per enemy, so instances
  // must not share), and wire the named rig nodes update() drives.
  // Returns false — leaving the group empty for the procedural build —
  // when the model is absent or a required node is missing.
  tryGLBModel() {
    const src = getModel(this.type);
    if (!src) return false;
    const clone = src.clone(true);
    const n = name => clone.getObjectByName(name);
    if (this.type === 'bamster') {
      const legs = ['legFL', 'legFR', 'legBL', 'legBR'].map(n);
      if (legs.some(l => !l) || !n('head')) return false;
      this.legs = legs; this.rigHead = n('head');
    } else if (this.type === 'rabbit') {
      if (!n('armL') || !n('armR') || !n('legL') || !n('legR')) return false;
      this.armL = n('armL'); this.armR = n('armR'); this.legL = n('legL'); this.legR = n('legR');
      this.rigEarL = n('earL'); this.rigEarR = n('earR');
    } else if (this.type === 'ilgar') {
      if (!n('wingL') || !n('wingR')) return false;
      this.rigWingL = n('wingL'); this.rigWingR = n('wingR');
    }
    clone.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (Array.isArray(o.material)) o.material = o.material.map(mt => mt && mt.clone ? mt.clone() : mt);
      else if (o.material && o.material.clone) o.material = o.material.clone();
      // Round-14: cel-convert the (cloned) materials; hulls on Rabbit only.
      if (Array.isArray(o.material)) o.material = o.material.map(mt => mt && mt.isMeshStandardMaterial ? toonMat(mt) : mt);
      else if (o.material && o.material.isMeshStandardMaterial) o.material = toonMat(o.material);
      if (this.type === 'rabbit' && !(o.material && o.material.isMeshBasicMaterial)) addHull(o);
      if (o.userData.hull) o.castShadow = false;
    });
    this.animParts = {};
    this.rigRoot = clone;
    this.usedGLB = true; // dispose() keeps the shared GLB geometry (see there)
    this.group.add(clone);
    return true;
  }
  drawHp() {
    const c = this.hpCtx; c.clearRect(0, 0, 96, 12);
    c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(0, 0, 96, 12);
    c.fillStyle = this.isBoss ? '#ff5040' : '#ffb03a'; c.fillRect(2, 3, 92 * Math.max(0, this.hp / this.maxHp), 6);
    this.hpSprite.material.map.needsUpdate = true;
  }
  takeDamage(dmg, dir, game, kb = 4) {
    if (!this.alive) return;
    const crit = Math.random() < 0.15; if (crit) dmg *= 1.6;
    this.hp -= dmg; this.flash = 0.09; this.flinchT = 0.12; this.drawHp(); // hit-flinch (round-9 anim): quick backward tilt, applied in update()
    game.onPlayerHitEnemy(this, dmg, crit);
    game.effects.damageNumber(this.pos.clone().setY(this.pos.y + this.aimHeight + 0.8), dmg, game.camera, crit ? 'crit' : '');
    const hitPos = this.pos.clone().setY(this.pos.y + this.aimHeight);
    game.effects.burst(hitPos, this.isBoss ? 0xffd94d : 0xc8ff4d, crit ? 10 : 5, 3, 0.4);
    game.effects.burst(hitPos, 0xe8fff0, crit ? 6 : 4, 2.2, 0.5, -4); // round-14 canon: damage leaks Trion — green-white cubes spray from the wound
    game.effects.shards(hitPos, crit ? 0xffd94d : 0xffe9b0, crit ? 7 : 4); // chunky cube shards on impact
    game.effects.buzz(10); // haptic tick on a landed hit (throttled inside)
    audio.hit();
    if (this.type !== 'bamster' && !this.isBoss) { this.vel.x += dir.x * kb; this.vel.z += dir.z * kb; }
    else if (this.isBoss) { this.vel.x += dir.x * kb * 0.25; this.vel.z += dir.z * kb * 0.25; }
    if (this.hp <= 0) this.die(game);
    else if (this.isBoss) game.ui.updateBossBar(this);
  }
  // Melee strike range (round-9): damage lands ONLY at the strike moment
  // of a wind-up, and only inside hurtR + playerR + 0.15 with a facing
  // check — no more contact damage or hitting through the enemy's back.
  strikeRange() { return this.hurtR + PLAYER_HURT_R + 0.15; }
  facingOk(dirToPlayer) { // enemy model faces +Z rotated by group.rotation.y
    const fx = Math.sin(this.group.rotation.y), fz = Math.cos(this.group.rotation.y);
    return fx * dirToPlayer.x + fz * dirToPlayer.z > 0.5; // within ±60°
  }
  // Enemy-vs-building collision (playtest: enemies clip INTO buildings).
  // One circle-vs-AABB push-out per frame AFTER all movement: the enemy
  // center is pushed out of every collider footprint it overlaps, but
  // only while it is below roof level (same y-rule as collidesAt), so
  // rooftop-height states are untouched. Cheap: ~57 AABBs, ground types.
  resolveBuildings(dirToPlayer, slideMax) {
    const p = this.pos, r = this.hurtR;
    for (const c of getColliders()) {
      if (p.y >= c.height - 1.2) continue;
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        p.x = cx + nx * r; p.z = cz + nz * r;
        // Wall-slide steering: grind-prevention — slide along the wall
        // toward whichever side the player is on, so the enemy rounds
        // the corner instead of pushing face-first into the wall forever.
        if (dirToPlayer && slideMax > 0) {
          let tx = -nz, tz = nx;
          if (tx * dirToPlayer.x + tz * dirToPlayer.z < 0) { tx = -tx; tz = -tz; }
          p.x += tx * slideMax; p.z += tz * slideMax;
        }
      }
      else { // center inside the footprint: exit along the shallowest side
        const l = p.x - c.minX, rt = c.maxX - p.x, b = p.z - c.minZ, tp = c.maxZ - p.z;
        const m = Math.min(l, rt, b, tp);
        if (m === l) p.x = c.minX - r; else if (m === rt) p.x = c.maxX + r; else if (m === b) p.z = c.minZ - r; else p.z = c.maxZ + r;
      }
    }
  }
  die(game) {
    this.alive = false;
    DEBUG_ENEMIES.delete(this);
    game.attackers?.delete(this.id);
    // Death = the Trion body loses cohesion and dissolves into cubes:
    // a fast spark burst plus slow, chunky gold/blue cubes drifting apart.
    const center = this.pos.clone().setY(this.pos.y + this.aimHeight);
    game.effects.coreFlash(center, this.isBoss ? 0xffd94d : 0xc8ff4d); // round-14: brief core flash as the body breaks
    game.effects.burst(center, 0x9fe8ff, this.isBoss ? 46 : 20, this.isBoss ? 8 : 5.5, 0.95);
    game.effects.cubeDissolve(center, 0xffcf3f, this.isBoss ? 22 : 12);
    game.effects.cubeDissolve(center, 0x9fe8ff, this.isBoss ? 10 : 5);
    game.effects.ring(this.pos, 0x9fe8ff, this.isBoss ? 7 : 3);
    game.effects.addHitstop(this.isBoss ? 0.22 : 0.07); game.effects.addShake(this.isBoss ? 0.6 : 0.2);
    game.effects.buzz(20, true); // kill confirmation tap
    audio.shatter(); if (this.isBoss) audio.explosion();
    game.onEnemyKilled(this);
    this.dispose();
  }
  // Round-13 leak fix: die() used to only remove the group, so every
  // death leaked the per-enemy materials (procedural M() materials,
  // rim ShaderMaterials, GLB material clones) plus the HP sprite's
  // canvas texture — a long mission accumulated them all. dispose()
  // releases them. GLB GEOMETRY is shared with the models.js registry
  // (Object3D.clone shares it) and is deliberately NOT disposed;
  // material.dispose() never disposes textures, so registry textures
  // are safe too — only the HP sprite's own canvas map is released.
  dispose() {
    if (this.disposed) return; this.disposed = true;
    if (this.blob) { if (this.blob.parent) this.blob.parent.remove(this.blob); this.blob.material.dispose(); this.blob = null; }
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.traverse(o => {
      if (!o.isMesh && !o.isSprite) return;
      if (!this.usedGLB && o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mt of mats) {
        if (!mt) continue;
        if (o === this.hpSprite && mt.map) mt.map.dispose();
        if (mt.dispose) mt.dispose();
      }
    });
  }
  update(dt, game) {
    if (!this.alive) return;
    if (this.blob) { // blob shadow tracks the surface below (see player.js)
      const gy = groundHeightAt(this.pos.x, this.pos.z, this.pos.y + 1);
      const h = Math.max(0, this.pos.y - gy);
      this.blob.position.set(this.pos.x, gy + 0.05, this.pos.z);
      const f = THREE.MathUtils.clamp(1.15 - h * 0.07, 0.3, 1);
      this.blob.material.opacity = 0.34 * f;
      this.blob.scale.setScalar(this.blobR * (1 + (1 - f) * 0.5));
    }
    // Spawn-in: assemble from Trion cubes over 0.6s; no AI while forming.
    if (this.spawnT > 0) {
      this.spawnT -= dt;
      const k = THREE.MathUtils.clamp(1 - this.spawnT / 0.6, 0, 1);
      const ease = 1 - Math.pow(1 - k, 3);
      this.group.scale.setScalar(0.25 + 0.75 * ease);
      this.spawnFxT -= dt;
      if (this.spawnFxT <= 0 && game.effects) {
        this.spawnFxT = 0.12;
        game.effects.burst(this.pos.clone().setY(this.pos.y + this.aimHeight + 0.4), 0xffcf3f, 3, 2.2, 0.45, -1.5);
      }
      if (this.spawnT <= 0) this.group.scale.setScalar(1);
      return;
    }
    const player = game.player, p = this.pos;
    this.stateT -= dt;
    if (this.modeT > 0) this.modeT -= dt;
    if (this.flash > 0) { this.flash -= dt; this.group.traverse(o => { if (o.isMesh && o.material.emissive) o.material.emissive.setHex(this.flash > 0 ? 0x664422 : 0x000000); }); }
    // Hit-flinch: quick backward tilt decaying over 0.12s (round-9 anim).
    if (this.flinchT > 0) { this.flinchT -= dt; const k = Math.max(0, this.flinchT / 0.12); this.group.rotation.x = (this.type === 'ilgar' ? -0.1 : -0.22) * k * k; }
    else if (this.group.rotation.x !== 0) this.group.rotation.x = 0;
    const toP = player.pos.clone().sub(p); toP.y = 0; const dist = toP.length(); const dir = dist > 0.01 ? toP.clone().normalize() : new THREE.Vector3();
    // Vertical melee gate (round-10, climbing): a player standing on a
    // roof more than ~2.2m above a ground soldier cannot be struck —
    // every strike below also requires vOk. (Ilgar bombs already test
    // the hurtbox height; player-side tests use hurtboxes too.)
    const vOk = Math.abs(player.pos.y - p.y) < 2.2;
    this.group.rotation.y = Math.atan2(dir.x, dir.z);
    const t = performance.now() / 1000;
    const grace = game.graceT > 0; // first 3s: enemies hold still, no attacks
    // GLB rig animation (round-11, COSMETIC ONLY — no position, damage
    // or timing effect): Ilgar wings flap, the Bamster's head drops
    // into its strike telegraphs, Rabbit ears sway. Procedural models
    // have no rigRoot and skip this.
    if (this.rigRoot) {
      if (this.type === 'ilgar' && this.rigWingL) {
        const f = Math.sin(t * 6 + this.id) * 0.16;
        this.rigWingL.rotation.z = f; this.rigWingR.rotation.z = -f;
      } else if (this.type === 'bamster' && this.rigHead) {
        const nod = (this.mode === 'windup' || this.mode === 'strikeWindup') ? 0.38
          : this.mode === 'charge' ? 0.22 : Math.sin(t * 1.8 + this.id) * 0.04;
        this.rigHead.rotation.x += (nod - this.rigHead.rotation.x) * Math.min(1, dt * 8);
      } else if (this.type === 'rabbit' && this.rigEarL) {
        const sway = Math.sin(t * 2.2 + this.id) * 0.06;
        this.rigEarL.rotation.x = sway; this.rigEarR.rotation.x = -sway;
      }
    }
    // Bagworm cloak (round-10): the player's Trion signature leaves the
    // radar picture — ground soldiers stop approaching/attacking and
    // wander around their home point; the Ilgar keeps a patrol circle
    // and never bombs. Tokens are released so engagement re-acquires
    // cleanly when the cloak drops.
    if (game.bagwormActive && !grace) {
      game.attackers?.delete(this.id);
      if (this.type === 'ilgar') {
        const a = t * 0.35 + this.id;
        p.x += (this.home.x + Math.cos(a) * 14 - p.x) * dt * 1.5;
        p.z += (this.home.z + Math.sin(a) * 14 - p.z) * dt * 1.5;
        const flyTarget = Math.max(this.flyY, groundHeightAt(p.x, p.z, 999) + 2.2);
        p.y += (flyTarget - p.y) * dt * 2;
        return;
      }
      this.windup = 0;
      if (this.mode === 'windup' || this.mode === 'charge' || this.mode === 'strikeWindup') this.mode = 'approach';
      this.wanderT -= dt;
      if (this.wanderT <= 0) {
        this.wanderT = 2 + Math.random() * 2;
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 4;
        this.wanderTarget.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
      }
      const wd = this.wanderTarget.clone().sub(p); wd.y = 0;
      if (wd.length() > 0.5) { wd.normalize(); this.group.rotation.y = Math.atan2(wd.x, wd.z); p.addScaledVector(wd, this.speed * 0.4 * dt); }
      if (this.type !== 'marmod') p.y = groundHeightAt(p.x, p.z, p.y + 1);
      p.x = THREE.MathUtils.clamp(p.x, -100, 100); p.z = THREE.MathUtils.clamp(p.z, -100, 100);
      this.resolveBuildings(dir, this.speed * dt * 0.75 + 0.01);
      return;
    }
    // HP bar: only when damaged, within 20m, and not burrow-hidden
    const buriedNow = this.type === 'marmod' && ((t * 0.35 + this.id * 0.23) % 1) < 0.42 && dist > 5;
    this.hpSprite.visible = this.hp < this.maxHp && dist < 20 && !buriedNow;
    if (this.type === 'ilgar') {
      // Flying: exempt from footprint push-out, but never sink into a
      // roof — the fly target is at least roofHeight + 2.2 over buildings.
      const flyTarget = Math.max(this.flyY + Math.sin(t * 1.3 + this.id) * 0.7, groundHeightAt(p.x, p.z, 999) + 2.2);
      p.y += (flyTarget - p.y) * dt * 2;
      if (!grace) {
        if (dist < 55 && dist > 10) { p.addScaledVector(dir, this.speed * dt); }
        else if (dist <= 10) { p.x += Math.sin(t * 0.7 + this.id) * dt * 3; p.z += Math.cos(t * 0.6 + this.id) * dt * 3; }
        if (this.stateT <= 0 && dist < 34) { // bombing: 1.1s telegraph ring, then blast
          this.stateT = 3.6;
          const target = player.pos.clone();
          const ringM = new THREE.Mesh(new THREE.RingGeometry(1.7, 2, 24), new THREE.MeshBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
          ringM.rotation.x = -Math.PI / 2; ringM.position.copy(target).y = groundHeightAt(target.x, target.z, 99) + 0.1; this.scene.add(ringM);
          setTimeout(() => {
            this.scene.remove(ringM); if (game.state !== 'playing') return;
            game.effects.burst(target.clone().setY(target.y + 0.6), 0xff8844, 26, 6, 0.6); game.effects.addShake(0.3); audio.explosion();
            // Damage ONLY inside the telegraphed ring (outer radius 2.0,
            // matching the RingGeometry(1.7, 2.0) visual) with the player
            // hurtbox height check — the old 2.2/2.2 sphere was sloppy.
            if (Math.hypot(player.pos.x - target.x, player.pos.z - target.z) < 2.0 && Math.abs(player.pos.y - target.y) < PLAYER_HURT_H) player.takeDamage(this.dmg, p, game);
          }, 1100);
        }
      }
      return;
    }
    // ground enemies: knockback friction + separation (never overlap the player)
    this.vel.x *= Math.max(0, 1 - dt * 6); this.vel.z *= Math.max(0, 1 - dt * 6);
    p.addScaledVector(this.vel, dt);
    if (dist < this.radius + 0.8 && dist > 0.01) { p.addScaledVector(dir, -(this.radius + 0.8 - dist)); }
    // Engagement tokens: at most 1 soldier may close in & attack until the
    // player has 2 kills, then 2. Others hold a ring at ~11m. Boss exempt.
    let holdRing = false;
    if (!this.isBoss && !grace) {
      if (dist < 15) {
        if (!game.attackers.has(this.id)) {
          if (game.attackers.size >= (game.kills >= 2 ? 2 : 1)) holdRing = true;
          else game.attackers.add(this.id);
        }
      } else game.attackers.delete(this.id);
    }
    if (!grace) {
      if (holdRing) {
        if (dist > 11.5) p.addScaledVector(dir, this.speed * 0.8 * dt);
        else { p.x += -dir.z * dt * 1.1; p.z += dir.x * dt * 1.1; } // slow orbit while waiting
      } else if (this.type === 'marmod') {
        const cycle = (t * 0.35 + this.id * 0.23) % 1;
        const buried = cycle < 0.42 && dist > 5;
        this.group.position.y = buried ? -0.85 : 0;
        const sp = buried ? this.speed * 1.55 : this.speed;
        if (dist < 46 && dist > 1.5) p.addScaledVector(dir, sp * dt);
        // attack: 0.5s wind-up (body rears up, visible) -> strike moment
        // -> 2.4s cooldown. Damage ONLY at the strike moment, inside
        // strikeRange (hurtR 1.05 + playerR 0.55 + 0.15 = 1.75) and facing.
        if (this.windup > 0) {
          this.windup -= dt;
          this.group.position.y = 0.35; // reared-up telegraph
          if (this.windup <= 0) { this.group.position.y = 0; if (dist <= this.strikeRange() && this.facingOk(dir) && vOk) player.takeDamage(this.dmg, p, game); this.stateT = 2.0; } // 2.0s cycle (round-9 tune: the tighter strike range slowed marmod DPS; idle death was 87.7s vs the 55-80s band)
        } else if (!buried && dist < 2.2 && this.stateT <= 0) this.windup = 0.5;
      } else if (this.type === 'bamster') {
        // Round-16 gait: DIAGONAL pairs (FL+BR / FR+BL) with small
        // per-leg phase detunes, so the four legs no longer swing in
        // two lockstep pairs; the amplitude eases with actual movement
        // (full stride in approach/charge, a creep in cooldown, still
        // when holding) instead of swinging in place out to 40m.
        const gaitPh = [0, Math.PI + 0.35, Math.PI - 0.3, 0.3]; // legFL, legFR, legBL, legBR
        const gaitTarget = this.mode === 'charge' ? 0.5
          : (this.mode === 'approach' && dist < 38 && dist > 2.9) ? 0.38
          : (this.mode === 'cooldown' && dist > 4) ? 0.16 : 0;
        this.gaitAmp = (this.gaitAmp || 0) + (gaitTarget - (this.gaitAmp || 0)) * Math.min(1, dt * 6);
        for (let i = 0; i < this.legs.length; i++) this.legs[i].rotation.x = Math.sin(t * 5 + this.id * 1.7 + gaitPh[i]) * this.gaitAmp;
        if (this.mode === 'windup') { // pawing the ground, head down: clear telegraph
          this.group.position.x += (Math.random() - .5) * 0.05; this.group.position.z += (Math.random() - .5) * 0.05;
          if (this.modeT <= 0) { this.mode = 'charge'; this.modeT = 0.6; this.chargeDir = dir.clone(); }
        } else if (this.mode === 'charge') {
          p.addScaledVector(this.chargeDir, 9.5 * dt);
          // The charge connects ONLY at strikeRange (hurtR 1.9 + 0.55 +
          // 0.15 = 2.6) and only if the player is in the charge's path.
          if (dist <= this.strikeRange() && this.chargeDir.dot(dir) > 0.5 && vOk) { player.takeDamage(this.dmg, p, game); this.mode = 'cooldown'; this.modeT = 1.8; this.stateT = 2.6; }
          else if (this.modeT <= 0) { this.mode = 'cooldown'; this.modeT = 1.4; }
        } else if (this.mode === 'strikeWindup') { // close strike telegraph: head drops 0.55s (round-9: was INSTANT contact damage)
          this.group.position.x += (Math.random() - .5) * 0.04; this.group.position.z += (Math.random() - .5) * 0.04;
          if (this.modeT <= 0) {
            if (dist <= this.strikeRange() && this.facingOk(dir) && vOk) player.takeDamage(this.dmg, p, game);
            this.mode = 'cooldown'; this.modeT = 1.6; this.stateT = 2.6;
          }
        } else if (this.mode === 'cooldown') {
          if (dist > 4) p.addScaledVector(dir, this.speed * 0.35 * dt);
          if (this.modeT <= 0) this.mode = 'approach';
        } else { // approach
          if (dist < 38 && dist > 2.9) p.addScaledVector(dir, this.speed * dt);
          if (dist <= 3.1 && this.stateT <= 0) { this.mode = 'strikeWindup'; this.modeT = 0.55; } // wind-up first — damage at the strike moment only
          else if (dist < 20 && dist > 5.5 && this.stateT <= -1.2) { this.mode = 'windup'; this.modeT = 0.75; audio.alarm(); }
        }
      } else if (this.type === 'rabbit') {
        const phase = this.hp < this.maxHp * 0.5 ? 1.35 : 1;
        // Round-16: stride amplitude eases with movement (it swung at
        // full 0.5 even standing in place) and the free arm counter-
        // swings gently; the strike arm (armR) is untouched.
        const rTarget = dist > 1.7 ? 0.5 : 0;
        this.gaitAmp = (this.gaitAmp || 0) + (rTarget - (this.gaitAmp || 0)) * Math.min(1, dt * 8);
        this.legL.rotation.x = Math.sin(t * 9 + this.id) * this.gaitAmp;
        this.legR.rotation.x = Math.sin(t * 9 + this.id + Math.PI) * this.gaitAmp;
        if (this.windup <= 0) this.armL.rotation.x = -Math.sin(t * 9 + this.id) * this.gaitAmp * 0.45;
        if (this.windup > 0) { // heavy slash telegraph: arm stays raised 0.45s
          this.windup -= dt;
          // Strike moment only, at strikeRange (hurtR 0.75 + 0.55 + 0.15
          // = 1.45) with facing — the old code hit from 3.6m away, far
          // outside this slim humanoid's actual body (round-9 ガバガバ fix).
          if (this.windup <= 0) { this.armR.rotation.x = 0; if (dist <= this.strikeRange() && this.facingOk(dir) && vOk) { player.takeDamage(this.dmg, p, game); game.effects.addShake(0.3); } }
        } else if (this.stateT <= 0) {
          this.stateT = 1.5 / phase;
          const roll = Math.random();
          if (dist > 6 && roll < 0.4) { // capture-cube volley: 3 shots, 6 dmg each
            for (let i = 0; i < 3; i++) setTimeout(() => { if (this.alive && game.state === 'playing') game.enemyShoot(this, 16, 6); }, i * 150);
            audio.shoot();
          } else if (dist > 2.0) { // blink dash toward player, landing inside slash range
            this.group.position.addScaledVector(dir, Math.min(dist - 1.4, 7));
            game.effects.afterimage(this.group, 0xffffff); audio.dash();
          } else { this.windup = 0.45; this.armR.rotation.x = -2.6; }
        }
        if (dist > 1.7) p.addScaledVector(dir, this.speed * phase * 0.55 * dt);
      }
    }
    if (this.type !== 'marmod') p.y = groundHeightAt(p.x, p.z, p.y + 1);
    else if (grace) this.group.position.y = 0;
    p.x = THREE.MathUtils.clamp(p.x, -100, 100); p.z = THREE.MathUtils.clamp(p.z, -100, 100);
    this.resolveBuildings(dir, this.speed * dt * 0.75 + 0.01); // ground types only (ilgar returned above): never end a frame inside a building, and slide around corners
  }
}

// Stage wave definitions live in save.js (STAGES, same [type, x, z]
// format); the default below is the Stage-1 wave, unchanged — all
// spawns >= 37m from the player start (0, 14); nearest (-34, 30) 37.6m.
export function spawnWave(scene, spots = [
  ['marmod', 30, -20], ['marmod', -34, 30], ['marmod', 40, 34], ['marmod', -44, -26],
  ['bamster', 52, -34], ['bamster', -54, 10], ['bamster', 16, 56],
  ['ilgar', -20, -52], ['ilgar', 58, 16], ['ilgar', 30, -62],
  ['marmod', 62, 40], ['marmod', -60, -48],
]) {
  return spots.map(([t, x, z]) => new Enemy(scene, t, new THREE.Vector3(x, 0, z)));
}
export function spawnBoss(scene, pos) { return new Enemy(scene, 'rabbit', pos ? pos.clone() : new THREE.Vector3(76, 0, -76)); }
