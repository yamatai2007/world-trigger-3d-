// player.js — Anime-proportioned Border agent (procedural, no bones):
// parts are pivot groups animated in code: idle / run / dash lean / jump / attack poses.
// Toon Lambert materials + BackSide outline shells on main parts.
import * as THREE from 'three';
import { groundHeightAt, collidesAt, WORLD_SIZE } from './world.js?v=17';
import { audio } from './audio.js?v=17';
import { getModel } from './models.js?v=17';
import { makeBlobShadow } from './effects.js?v=17';

// Player hurtbox (round-9): ONE consistent cylinder used by every
// enemy-side damage test (enemy melee strikes, Ilgar bombs, hostile
// projectiles) — radius 0.55, height 1.7. Mirrored in enemies.js.
export const PLAYER_HURT_R = 0.55;
export const PLAYER_HURT_H = 1.7;
const GRASS_PAD_GEO = new THREE.BoxGeometry(1.15, 0.07, 1.15); // shared: Grasshopper pads

const _grad = (() => { const t = new THREE.DataTexture(new Uint8Array([100, 165, 225, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const M = (c, o = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: _grad, ...o });
const GLOW = c => new THREE.MeshBasicMaterial({ color: c });
function outlined(mesh, scale = 1.045) {
  const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x0a1420, side: THREE.BackSide }));
  o.scale.setScalar(scale); mesh.add(o); return mesh;
}
function part(geo, color, x, y, z, parent, outline = false) {
  const m = new THREE.Mesh(geo, M(color)); m.position.set(x, y, z); m.castShadow = true;
  if (outline) outlined(m); parent.add(m); return m;
}

export function buildAgentModel() {
  const g = new THREE.Group();
  // Jin Yuichi palette (round-15, docs/jin-reference.md): Tamakoma
  // BLUE jersey, black sleeve stripes, white T-shirt, DARK BROWN pants,
  // black boots, reddish-brown swept-back hair.
  const suit = 0x2e6bc4, trim = 0x22508f, accent = 0x14161c, skin = 0xf2c9a4, hairC = 0x6e4530;
  const hips = new THREE.Group(); hips.position.y = 1.04; g.add(hips); // heroic proportions: longer legs, smaller head
  part(new THREE.BoxGeometry(0.42, 0.24, 0.26), 0x4b3524, 0, 0, 0, hips, true); // pelvis (pants)
  const torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso);
  part(new THREE.BoxGeometry(0.5, 0.56, 0.3), suit, 0, 0.3, 0, torso, true); // jacket torso
  part(new THREE.BoxGeometry(0.52, 0.14, 0.32), trim, 0, 0.52, 0, torso); // stand collar (darker blue)
  part(new THREE.BoxGeometry(0.13, 0.12, 0.05), 0xf2f3f0, 0, 0.47, 0.145, torso); // white T-shirt at the collar
  part(new THREE.BoxGeometry(0.022, 0.5, 0.02), accent, 0, 0.26, 0.158, torso); // front zipper line
  part(new THREE.BoxGeometry(0.52, 0.06, 0.31), trim, 0, 0.03, 0, torso); // jersey hem band
  for (const sd of [-1, 1]) { // black stripe OVER the shoulder (into the sleeve stripe)
    const st = part(new THREE.BoxGeometry(0.1, 0.05, 0.3), accent, sd * 0.3, 0.6, 0, torso);
    st.rotation.z = sd * -0.18;
  }
  const headG = new THREE.Group(); headG.position.y = 0.72; torso.add(headG);
  part(new THREE.SphereGeometry(0.185, 18, 14), skin, 0, 0.13, 0, headG, true); // face (smaller head = heroic proportions)
  // Spiky anime hair (round-8): a thin cap plus a CLUSTER of tapered cones —
  // fringe spikes falling over the forehead, top spikes swept up/back, and
  // back spikes pointing down, like the anime's sharp hair silhouettes.
  const hairTop = part(new THREE.SphereGeometry(0.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hairC, 0, 0.175, -0.015, headG);
  hairTop.scale.set(1, 0.92, 1);
  const hairMat = M(hairC);
  const spike = (x, y, z, rx, rz, len = 0.24, rad = 0.062) => {
    const s = new THREE.Mesh(new THREE.ConeGeometry(rad, len, 5), hairMat);
    s.position.set(x, y, z); s.rotation.set(rx, 0, rz); s.castShadow = true; headG.add(s); return s;
  };
  // fringe: swept UP and BACK off the forehead (Jin's comb-back)
  spike(-0.11, 0.27, 0.13, -0.45, 0.18, 0.27); spike(0, 0.285, 0.14, -0.6, 0, 0.29); spike(0.11, 0.27, 0.13, -0.45, -0.18, 0.27);
  // top: swept up and back
  spike(-0.12, 0.36, -0.02, -0.55, 0.5, 0.27); spike(0.02, 0.39, -0.05, -0.7, -0.1, 0.3); spike(0.13, 0.35, -0.03, -0.5, -0.5, 0.26); spike(-0.03, 0.37, 0.07, -0.25, 0.2, 0.24);
  // back: two spikes pointing down the neck
  spike(-0.1, 0.16, -0.17, -2.6, 0.2, 0.26); spike(0.1, 0.16, -0.17, -2.6, -0.2, 0.26);
  for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.07, 0.28, 0.13), hairC, s * 0.185, 0.02, 0.02, headG); // side locks
  part(new THREE.CylinderGeometry(0.018, 0.032, 0.17, 6), hairC, 0.05, 0.4, 0, headG).rotation.z = -0.4; // ahoge-like tuft
  // turquoise bridgeless sunglasses pushed UP on the forehead (Jin's mark)
  const lensMat = new THREE.MeshLambertMaterial({ color: 0x2f8f86 });
  for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.07, 0.018), lensMat); l.position.set(s * 0.062, 0.325, 0.125); l.rotation.x = -0.25; headG.add(l); }
  // eyes: BLUE irises (Jin), relaxed under the hairline
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2b5ca8 });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(0.042, 0.062), eyeMat); e.position.set(s * 0.07, 0.115, 0.186); headG.add(e); }
  // arms (pivot at shoulder) with uniform sleeves + hands
  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(side * 0.33, 0.52, 0); torso.add(sh);
    part(new THREE.BoxGeometry(0.15, 0.52, 0.17), suit, 0, -0.24, 0, sh, true);
    part(new THREE.SphereGeometry(0.075, 10, 8), skin, 0, -0.56, 0, sh);
    part(new THREE.BoxGeometry(0.16, 0.08, 0.18), trim, 0, -0.47, 0, sh); // jersey cuff (darker blue)
    part(new THREE.BoxGeometry(0.018, 0.46, 0.1), accent, side * 0.082, -0.24, 0, sh); // THE black sleeve stripe
    const emb = new THREE.Mesh(new THREE.CircleGeometry(0.052, 16), new THREE.MeshBasicMaterial({ color: 0x63c7dc }));
    emb.position.set(side * 0.086, -0.1, 0); emb.rotation.y = side * Math.PI / 2; sh.add(emb); // Tamakoma emblem
    return sh;
  }
  function leg(side) { // longer legs (round-8 heroic proportions): thigh + shin reach ~0.99 below the hip pivot
    const hip = new THREE.Group(); hip.position.set(side * 0.13, -0.06, 0); hips.add(hip);
    part(new THREE.BoxGeometry(0.17, 0.56, 0.19), 0x4b3524, 0, -0.28, 0, hip, true); // dark brown pants
    part(new THREE.BoxGeometry(0.18, 0.46, 0.2), 0x17181c, 0, -0.77, 0, hip); // black boot shaft
    part(new THREE.BoxGeometry(0.19, 0.1, 0.3), 0x17181c, 0, -0.94, 0.04, hip); // black boot
    return hip;
  }
  const refs = { group: g, hips, torso, head: headG, armL: arm(-1), armR: arm(1), legL: leg(-1), legR: leg(1) };
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  // Fresnel rim shells (round-5): additive BackSide copies of the outlined
  // main parts, glowing cyan only at the silhouette — the agent pops
  // against the city like in anime key art. Added after the shadow pass so
  // the shells themselves never cast.
  const rimMat = new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(0x53d9ff) } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0); gl_FragColor = vec4(c, f * 0.8); }',
    transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
  });
  const rimTargets = [];
  g.traverse(o => { if (o.isMesh && o.children.some(ch => ch.isMesh && ch.material && ch.material.side === THREE.BackSide)) rimTargets.push(o); });
  for (const m of rimTargets) { const sh = new THREE.Mesh(m.geometry, rimMat); sh.scale.setScalar(1.07); m.add(sh); }
  return refs;
}

// Round-14 toon conversion for GLB materials: Blender exports
// MeshStandardMaterial, which under the warm sun read as muddy
// near-black boxes (the "Minecraft" verdict). Converted here to the
// same cel grammar as the procedural model: MeshToonMaterial with the
// shared 4-step gradient for lit parts, flat MeshBasicMaterial for the
// emissive Trion glow parts, plus a BackSide outline hull (dark navy)
// on every substantial part so the silhouette pops like anime key art.
const HULL_MAT = new THREE.MeshBasicMaterial({ color: 0x0d1522, side: THREE.BackSide });

// Round-17: Jin's jersey fabric print, generated ONCE at runtime and
// applied to the GLB's lathe-turned jacketBody (which carries UVs
// since this round: u wraps the body — front 0.75, back 0.25 — and v
// runs hem 0 -> neck 1). Near-white luminance art: the toon material's
// blue multiplies it, so seams read as shading and the Tamakoma ring
// print on the back reads as a pale transfer print. Deliberately NOT
// baked into the GLB: keeps the asset small and the Node GLB harness
// texture-free.
let _jacketTex = null;
function jacketTexture() {
  if (_jacketTex) return _jacketTex;
  try { return makeJacketTexture(); } catch (e) { return null; } // a texture failure must never break the model swap
}
function makeJacketTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = '#eef1f4'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) { c.fillStyle = Math.random() > 0.5 ? '#e2e7ec' : '#f8fafc'; c.globalAlpha = 0.35; c.fillRect(Math.random() * 512, Math.random() * 512, 1.6, 3.2); }
  c.globalAlpha = 1;
  c.strokeStyle = 'rgba(120,134,150,0.16)'; c.lineWidth = 1;
  for (let x = 0; x < 512; x += 7) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke(); }
  c.strokeStyle = 'rgba(52,66,84,0.5)'; c.lineWidth = 2.4;
  for (const y of [26, 38, 512 - 38, 512 - 26]) { c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke(); }
  c.setLineDash([7, 5]); c.lineWidth = 1.6; c.strokeStyle = 'rgba(52,66,84,0.4)';
  for (const y of [47, 512 - 47]) { c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke(); }
  c.setLineDash([]);
  // front placket shading (u 0.75 -> x 384): soft dark strip under the zipper
  const gr = c.createLinearGradient(368, 0, 400, 0);
  gr.addColorStop(0, 'rgba(40,52,68,0)'); gr.addColorStop(0.5, 'rgba(40,52,68,0.30)'); gr.addColorStop(1, 'rgba(40,52,68,0)');
  c.fillStyle = gr; c.fillRect(368, 30, 32, 452);
  // Tamakoma ring print on the back (u 0.25 -> x 128, v 0.66 -> y 174).
  // Deep-navy print: a white print washed out tone-on-tone against the
  // multiplied blue (verified in the round-17 back-view screenshot).
  c.strokeStyle = 'rgba(13,27,48,0.88)'; c.lineWidth = 9;
  c.beginPath(); c.arc(128, 174, 37, 0, Math.PI * 2); c.stroke();
  c.fillStyle = 'rgba(13,27,48,0.88)';
  c.beginPath(); c.moveTo(128, 150); c.lineTo(152, 174); c.lineTo(128, 198); c.lineTo(104, 174); c.closePath(); c.fill();
  c.fillStyle = 'rgba(250,252,255,0.9)';
  c.beginPath(); c.moveTo(128, 162); c.lineTo(140, 174); c.lineTo(128, 186); c.lineTo(116, 174); c.closePath(); c.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  _jacketTex = t; return t;
}

function toonifyGLB(root, withHulls) {
  root.traverse(o => {
    if (!o.isMesh || o.userData.hull) return;
    const mt = o.material;
    if (mt && mt.isMeshStandardMaterial) {
      const e = mt.emissive, glow = e && (mt.emissiveIntensity || 0) > 0.05 && (e.r + e.g + e.b) > 0.05;
      if (glow) {
        o.material = new THREE.MeshBasicMaterial({ color: e.clone().multiplyScalar(Math.min(1.7, mt.emissiveIntensity || 1)) });
        o.userData.glow = true;
      } else {
        const m2 = new THREE.MeshToonMaterial({ color: mt.color, gradientMap: _grad });
        if (mt.map) m2.map = mt.map; // round-17: keep any authored map
        if (o.name === 'jacketBody') { const jt = jacketTexture(); if (jt) m2.map = jt; } // round-17 fabric print
        o.material = m2;
      }
    }
    if (withHulls && !o.userData.glow) {
      o.geometry.computeBoundingBox();
      const s = new THREE.Vector3(); o.geometry.boundingBox.getSize(s); s.multiply(o.scale);
      const c = [s.x, s.y, s.z].sort((a, b) => b - a);
      if (c[0] > 0.28 && c[1] > 0.1) {
        const hull = new THREE.Mesh(o.geometry, HULL_MAT);
        hull.scale.setScalar(1.055);
        hull.userData.hull = true;
        o.add(hull);
      }
    }
  });
}

// Round-11 GLB rig adapter: maps the Blender model's named nodes
// (tools/model_player.py) onto the same refs shape buildAgentModel()
// returns, plus the two-segment joints (armL2/legL2/...) and the
// weaponMount that triggers.js attaches weapons to. Returns null when
// any required node is missing — the caller keeps the procedural model.
export function buildGLBRefs(root) {
  const n = name => root.getObjectByName(name);
  const refs = {
    group: root, glb: true,
    hips: n('hips'), torso: n('torso'), head: n('head'),
    armL: n('armL1'), armR: n('armR1'), legL: n('legL1'), legR: n('legR1'),
    armL2: n('armL2'), armR2: n('armR2'), legL2: n('legL2'), legR2: n('legR2'),
    weaponMount: n('weaponMount'),
  };
  for (const k of ['hips', 'torso', 'head', 'armL', 'armR', 'legL', 'legR', 'armL2', 'armR2', 'legL2', 'legR2', 'weaponMount']) {
    if (!refs[k]) return null;
  }
  return refs;
}

export class Player {
  constructor(scene, effects) {
    this.effects = effects;
    const m = buildAgentModel();
    this.model = m;
    // Round-11: this.group is a stable wrapper; the visible model
    // (procedural today, GLB after swapToGLB) lives inside it, so the
    // cloak cone / debug hurtbox / position / rotation / squash scale
    // all survive a model swap untouched.
    this.group = new THREE.Group();
    this.modelGroup = m.group;
    this.group.add(m.group);
    this.usingGLB = false;
    scene.add(this.group);
    // Round-15 blob shadow: a soft disc that grounds the body (the real
    // shadow map alone left the agent reading as floating).
    this.blob = makeBlobShadow(0.85, 0.36); scene.add(this.blob);
    // Bagworm cloak mesh (toggled visual)
    this.cloak = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.7, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0xd8dde2, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    this.cloak.position.y = 1.05; this.cloak.visible = false; this.group.add(this.cloak);
    // F9 debug hurtbox: wireframe cylinder matching PLAYER_HURT_R/H.
    this.hurtR = PLAYER_HURT_R; this.hurtH = PLAYER_HURT_H;
    this.debugBox = new THREE.Mesh(
      new THREE.CylinderGeometry(PLAYER_HURT_R, PLAYER_HURT_R, PLAYER_HURT_H, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x40c8ff, wireframe: true, transparent: true, opacity: 0.85, depthTest: false })
    );
    this.debugBox.position.y = PLAYER_HURT_H / 2; this.debugBox.visible = false;
    this.group.add(this.debugBox);
    this.grassPads = []; // live Grasshopper pads {m, life} — faded in update()
    // Grasshopper is STANDARD EQUIPMENT (round-12, user-approved canon
    // deviation): the double jump / pad always works, with any loadout
    // or none. There is deliberately no gate flag anymore.
    this.climbing = false; this.climbDir = { x: 0, z: 1 }; // wall climb state (round-10)
    this.cloaked = false; // Bagworm cloak visual state (round-10)
    this.squashT = 0;    // landing squash timer (round-9 anim)
    this.attackT = 1e9; this.attackDur = 0.34; // attack anticipation/follow-through clock (round-9 anim)
    this.swingAmp = 0;   // smoothed run-swing amplitude (round-16 anim)
    this.chargePose = false; // triggers.update sets this while a shooter cube charges (round-16)
    this.reset(new THREE.Vector3(0, 0, 14));
    this.maxHp = 100; this.maxTrion = 100;
    this.hp = this.maxHp; this.trion = this.maxTrion;
    this.combo = 0; this.comboTimer = 0; this.maxCombo = 0;
    this.iframes = 0; this.hurtCd = 0; this.shielding = false;
    this.attackPose = 0; this.attackSide = 1;
  }
  setHitboxDebug(on) { if (this.debugBox) this.debugBox.visible = on; }
  // Round-11: swap the procedural body for the Blender GLB once
  // models.js has it. Weapons are children of the OLD model's arm, so
  // the caller (main.js) must re-run TriggerSystem.buildWeaponMeshes()
  // after a successful swap. Returns false (keeping the procedural
  // model) when the GLB is missing or its rig is incomplete.
  swapToGLB() {
    if (this.usingGLB) return false;
    const src = getModel('player');
    if (!src) return false;
    const clone = src.clone(true);
    const refs = buildGLBRefs(clone);
    if (!refs) return false;
    toonifyGLB(clone, true); // round-14: cel materials + outline hulls
    clone.traverse(o => { if (o.isMesh && !o.userData.hull) o.castShadow = true; });
    this.group.remove(this.modelGroup);
    this.group.add(clone);
    this.modelGroup = clone;
    this.model = refs;
    this.usingGLB = true;
    if (this.cloaked) this.setCloak(true); // re-apply cloak fade to the new materials
    return true;
  }
  // Bagworm (round-10): the white cloak cone goes on and the Trion body
  // turns semi-transparent — the agent visually leaves the radar picture.
  setCloak(on) {
    this.cloaked = on;
    if (this.cloak) this.cloak.visible = on;
    this.group.traverse(o => {
      if (!o.isMesh || o === this.cloak || o === this.debugBox) return;
      const mt = o.material;
      // GLB materials are MeshStandardMaterial (round-11); the cloak
      // fade applies to them too. ShaderMaterials (rim shells) excluded.
      if (mt && (mt.isMeshToonMaterial || mt.isMeshLambertMaterial || mt.isMeshStandardMaterial)) { mt.transparent = on; mt.opacity = on ? 0.38 : 1; }
    });
  }
  reset(pos) {
    this.group.position.copy(pos);
    this.vel = new THREE.Vector3(); this.yaw = Math.PI; this.onGround = true;
    this.climbing = false;
    if (this.cloaked) this.setCloak(false);
    this.jumps = 0; this.dashCd = 0; this.dashTime = 0; this.grassCd = 0; this.runPhase = 0; this.iframes = 0; this.hurtCd = 0; this.shielding = false;
    this.squashT = 0; this.attackT = 1e9; this.swingAmp = 0; this._atkPose = null; this.chargePose = false; this.group.scale.set(1, 1, 1);
    if (this.grassPads) { for (const gp of this.grassPads) if (gp.m.parent) gp.m.parent.remove(gp.m); this.grassPads = []; }
    if (this.hp !== undefined) { this.hp = this.maxHp; this.trion = this.maxTrion; this.combo = 0; }
  }
  get pos() { return this.group.position; }
  spendTrion(n) { if (this.trion < n) return false; this.trion -= n; return true; }
  registerHit(dmg) { this.combo++; this.comboTimer = 2.4; this.maxCombo = Math.max(this.maxCombo, this.combo); }
  takeDamage(dmg, fromPos, game) {
    if (this.iframes > 0 || game.state !== 'playing') return false;
    if (game.graceT > 0) return false; // 3s grace period after sortie: no enemy damage
    // Shield FIXED mode (round-15, canon): braced while standing still
    // (state computed in triggers.update) — damage and Trion drain are
    // roughly halved again vs. the mobile shield.
    if (this.shielding && this.trion > 0) { const fixed = !!(game && game.triggers && game.triggers.shieldFixed); dmg *= fixed ? 0.11 : 0.22; this.trion = Math.max(0, this.trion - dmg * (fixed ? 0.18 : 0.35)); this.effects.burst(this.pos.clone().setY(this.pos.y + 1.2), 0xa9ffd0, 5, 2.5, 0.3, 0); audio.shieldUp(); }
    this.hp -= dmg; this.iframes = 0.45; this.combo = 0;
    this.effects.damageNumber(this.pos.clone().setY(this.pos.y + 2.1), dmg, game.camera, 'hurt');
    // Round-14 canon: a wounded Trion body leaks Trion — green-white
    // cubes spray from the hit, not orange sparks.
    this.effects.burst(this.pos.clone().setY(this.pos.y + 1.1), 0xd8ffe9, 7, 3.2, 0.5, -5);
    this.effects.burst(this.pos.clone().setY(this.pos.y + 1.1), 0xffffff, 3, 2.4, 0.4, -5);
    this.effects.addShake(0.22); audio.hurt();
    this.effects.buzz(30, true); // hurt thump (mobile haptics)
    if (fromPos && game.ui?.showDamageDir) game.ui.showDamageDir(fromPos, game); // red edge chevron toward the attacker
    if (fromPos) { const kb = this.pos.clone().sub(fromPos); kb.y = 0; kb.normalize().multiplyScalar(5.5); this.vel.x += kb.x; this.vel.z += kb.z; }
    if (this.hp <= 0) { this.hp = 0; game.bailOut(false); }
    return true;
  }
  tryDash(inputDir) {
    if (this.dashCd > 0) return;
    this.climbing = false; // dashing breaks a wall climb (round-10)
    this.dashCd = 0.85; this.dashTime = 0.22; this.iframes = Math.max(this.iframes, 0.3);
    const d = inputDir.lengthSq() > 0 ? inputDir.clone() : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.vel.x = d.x * 26; this.vel.z = d.z * 26;
    this.effects.afterimage(this.group, 0x66d9ff);
    setTimeout(() => this.effects.afterimage(this.group, 0x3fb9ff), 60);
    audio.dash();
  }
  // Grasshopper pad (round-9, anime: the pads are BLUE floating
  // platforms, one-use, fading right after the bounce — round-8 had a
  // green cylinder on a wall-clock timer). Flat glowing square plate,
  // faded/sunk over 0.38s of game time in update().
  spawnGrassPad(s = 1) {
    const pad = new THREE.Mesh(GRASS_PAD_GEO, new THREE.MeshBasicMaterial({ color: 0x53d9ff, transparent: true, opacity: 0.95 }));
    pad.scale.setScalar(s);
    pad.position.set(this.pos.x, this.pos.y + 0.35, this.pos.z);
    (this.group.parent || this.group).add(pad);
    this.grassPads.push({ m: pad, life: 0.38, maxLife: 0.38 });
  }
  tryGrasshopper() {
    // Standard equipment (round-12) and UNLIMITED (round-13, user's
    // call): no loadout gate, NO Trion cost, NO cooldown — the pad
    // boost is always available, exactly like the double jump below.
    this.vel.y = 13.5; this.jumps = 1; this.onGround = false;
    this.spawnGrassPad(1);
    this.effects.ring(this.pos, 0x53d9ff, 1.6); audio.jump();
  }
  update(dt, input, camYaw) {
    const speedBase = this.dashTime > 0 ? 0 : 8.6;
    const move = new THREE.Vector3(input.x, 0, input.z);
    const moving = move.lengthSq() > 0.001;
    // Camera-relative world move direction, hoisted (round-10) so the
    // wall-climb check uses the same vector as locomotion.
    // input.x = strafe-right, input.z = forward (joystick up / W). Camera
    // sits at player - (sinYaw, cosYaw)*dist and looks toward
    // +(sinYaw, cosYaw), so forward = (sin, cos) and right = (-cos, sin).
    // (The pre-round-2 formula negated both axes — the "joystick doesn't
    // move" root cause.)
    let wx = 0, wz = 0;
    if (moving) {
      const mv = move.clone().normalize();
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      wx = sin * mv.z - cos * mv.x; wz = cos * mv.z + sin * mv.x;
    }
    const p = this.pos;
    // ---- wall climb (round-10): holding move TOWARD a building wall
    // (grounded or airborne) starts a climb at 2.2 m/s, Trion drain 2/s
    // (regen is paused below, so the net is exactly -2/s). Reaching the
    // top edge steps the player onto the roof; jump = wall jump (jump()).
    if (!this.climbing && moving && this.dashTime <= 0 && this.trion > 1) {
      const ax = p.x + wx * 0.55, az = p.z + wz * 0.55;
      if (collidesAt(ax, az, p.y + 0.25) && groundHeightAt(ax, az, 1e5) > p.y + 1.0) {
        this.climbing = true; this.climbDir = { x: wx, z: wz };
        // Wall contact refreshes the air jump (round-13): touching a
        // wall gives the double jump back, like landing does.
        this.jumps = Math.min(this.jumps, 1);
      }
    }
    if (this.climbing) {
      const toward = moving ? (wx * this.climbDir.x + wz * this.climbDir.z) : 0;
      if (toward < 0.3) this.climbing = false; // released / turned away: let go
      else {
        this.vel.x = this.climbDir.x * 1.0; this.vel.z = this.climbDir.z * 1.0; // press into the wall
        this.vel.y = 2.2;
        this.trion = Math.max(0, this.trion - 2 * dt);
        if (this.trion <= 0) this.climbing = false;
        const ty = Math.atan2(this.climbDir.x, this.climbDir.z); // face the wall
        let dy2 = ty - this.yaw; while (dy2 > Math.PI) dy2 -= Math.PI * 2; while (dy2 < -Math.PI) dy2 += Math.PI * 2;
        this.yaw += dy2 * Math.min(1, dt * 10);
      }
    }
    if (!this.climbing && moving && this.dashTime <= 0) {
      const targetYaw = Math.atan2(wx, wz);
      let dy = targetYaw - this.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * Math.min(1, dt * 14);
      const accel = this.onGround ? 60 : 26;
      this.vel.x += wx * accel * dt; this.vel.z += wz * accel * dt;
      const h = Math.hypot(this.vel.x, this.vel.z), cap = speedBase * (input.sprint ? 1.35 : 1);
      if (h > cap && this.dashTime <= 0) { this.vel.x *= cap / h; this.vel.z *= cap / h; }
    } else if (!this.climbing && this.onGround && this.dashTime <= 0) { this.vel.x *= Math.max(0, 1 - dt * 10); this.vel.z *= Math.max(0, 1 - dt * 10); }
    if (this.dashTime > 0) this.dashTime -= dt;
    if (this.dashCd > 0) this.dashCd -= dt;
    if (this.grassCd > 0) this.grassCd -= dt;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
    if (!this.climbing) this.trion = Math.min(this.maxTrion, this.trion + dt * 3.2); // no regen while climbing: net drain is the stated 2/s
    // gravity + integrate with building collision / rooftops
    if (!this.climbing) { this.vel.y -= 26 * dt; if (this.vel.y < -34) this.vel.y = -34; }
    const nx = p.x + this.vel.x * dt, nz = p.z + this.vel.z * dt;
    if (!collidesAt(nx, p.z, p.y)) p.x = THREE.MathUtils.clamp(nx, -104, 104);
    if (!collidesAt(p.x, nz, p.y)) p.z = THREE.MathUtils.clamp(nz, -104, 104);
    if (p.y < -8) { p.set(0, 0, 14); this.vel.set(0, 0, 0); this.climbing = false; } // fell out of the world: respawn at plaza
    // Climb top edge: the wall ahead is gone (feet within step reach of
    // the roof) -> step onto the roof and stand.
    if (this.climbing) {
      const ax = p.x + this.climbDir.x * 0.55, az = p.z + this.climbDir.z * 0.55;
      const roofH = groundHeightAt(ax, az, 1e5);
      if (!collidesAt(ax, az, p.y + 0.25)) {
        if (roofH > p.y - 0.3 && roofH <= p.y + 1.6) {
          p.x += this.climbDir.x * 0.75; p.z += this.climbDir.z * 0.75; p.y = roofH;
          this.vel.set(this.vel.x * 0.2, 0, this.vel.z * 0.2);
          this.climbing = false; this.onGround = true; this.jumps = 0;
        } else this.climbing = false; // wall ended sideways (corner): drop
      }
    }
    p.y += this.vel.y * dt;
    const wasGround = this.onGround, vyBefore = this.vel.y;
    const g = groundHeightAt(p.x, p.z, p.y + 0.6);
    if (p.y <= g) { p.y = g; this.vel.y = 0; this.onGround = true; this.jumps = 0; if (!wasGround && vyBefore < -8) this.squashT = 0.12; } // hard landing -> squash (round-9 anim)
    else if (p.y > g + 0.05) this.onGround = false;
    // Grasshopper pads: fade + sink, then remove (game-time, not wall-clock)
    for (let i = this.grassPads.length - 1; i >= 0; i--) {
      const gp = this.grassPads[i]; gp.life -= dt;
      if (gp.life <= 0) { if (gp.m.parent) gp.m.parent.remove(gp.m); gp.m.material.dispose(); this.grassPads.splice(i, 1); continue; }
      gp.m.material.opacity = 0.95 * (gp.life / gp.maxLife); gp.m.position.y -= dt * 0.35;
    }
    this.group.rotation.y = this.yaw;
    this.animate(dt, moving, input);
  }
  jump() {
    if (this.climbing) { // wall jump: kick off the wall, away from it (round-10)
      this.climbing = false;
      this.vel.y = 10.5; this.vel.x = -this.climbDir.x * 9; this.vel.z = -this.climbDir.z * 9;
      this.jumps = 1; this.onGround = false; audio.jump();
      this.effects.ring(this.pos, 0x9fe8ff, 1.1);
      return;
    }
    if (this.onGround) { this.vel.y = 11.4; this.jumps = 1; this.onGround = false; audio.jump(); this.effects.ring(this.pos, 0x9fe8ff, 1.1); }
    else if (this.jumps < 2) {
      // Double jump IS the Grasshopper pad — and Grasshopper is standard
      // equipment (round-12), so this is always available.
      this.vel.y = 10.4; this.jumps = 2; audio.jump(); this.spawnGrassPad(0.8); this.effects.burst(this.pos.clone(), 0x53d9ff, 7, 2, 0.35, 0); // double jump bounces off a Grasshopper pad (anime)
    }
  }
  animate(dt, moving, input) {
    const m = this.model, t = performance.now() / 1000;
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.runPhase += dt * (4 + hSpeed * 1.35);
    // Round-16 anim: the stride amplitude is a SMOOTHED state, eased
    // toward its speed-driven target — legs and arms glide in and out
    // of the run cycle instead of snapping between run and standstill.
    const swingTarget = Math.min(1, hSpeed / 8) * 0.85;
    this.swingAmp += (swingTarget - this.swingAmp) * Math.min(1, dt * 9);
    const swing = this.swingAmp;
    const ph = this.runPhase;
    m.legL.rotation.x = Math.sin(ph) * swing;
    m.legR.rotation.x = Math.sin(ph + Math.PI) * swing;
    // Attack pose (round-9 anim, round-16 timing): anticipation ->
    // strike -> follow-through, driven by attackT/attackDur (set by
    // triggers.attack/fireShot). The wind-up is a fixed ~80ms of
    // smoothstep anticipation (the arm cocks BACK), then an ease-out
    // cubic drives the strike through; when the pose clock ends, the
    // strike's end pose DECAYS exponentially into the locomotion pose
    // (~0.16s) instead of snapping back. Purely visual — melee hit
    // registration lives in triggers.attack and is unchanged.
    const wu = Math.min(0.36, 0.08 / this.attackDur); // wind-up fraction (~80ms)
    if (this.attackT < this.attackDur) {
      this.attackT += dt;
      const u = Math.min(1, this.attackT / this.attackDur), side = this.attackSide;
      let armX, armZ, twist, strikeK;
      if (u < wu) { const w = u / wu, e = w * w * (3 - 2 * w); armX = 0.85 * e * side; armZ = 0.55 * e * side; twist = -0.3 * e * side; strikeK = 0; }
      else { const s = (u - wu) / (1 - wu), e = 1 - Math.pow(1 - s, 3); armX = (0.85 - 3.1 * e) * side; armZ = (0.55 - 1.35 * e) * side; twist = (-0.3 + 0.95 * e) * side; strikeK = e; }
      m.armR.rotation.x = armX; m.armR.rotation.z = armZ;
      m.armL.rotation.x = -0.9 * strikeK;
      m.torso.rotation.y = twist;
      this._atkPose = { armX, armZ, twist, armL: -0.9 * strikeK }; // follow-through residue
      this.attackPose = 1 - u; // legacy mirror for any other reader
    } else {
      m.armL.rotation.x = moving ? Math.sin(ph + Math.PI) * swing * 0.8 : Math.sin(t * 1.7) * 0.05;
      m.armR.rotation.x = moving ? Math.sin(ph) * swing * 0.8 : Math.sin(t * 1.7 + 1) * 0.05;
      m.armR.rotation.z = 0; m.torso.rotation.y *= 0.8;
      if (this._atkPose) { // follow-through: blend the strike's tail out
        const d = Math.exp(-dt / 0.055), ap = this._atkPose;
        ap.armX *= d; ap.armZ *= d; ap.twist *= d; ap.armL *= d;
        m.armR.rotation.x += ap.armX; m.armR.rotation.z += ap.armZ;
        m.armL.rotation.x += ap.armL; m.torso.rotation.y += ap.twist;
        if (Math.abs(ap.armX) < 0.01 && Math.abs(ap.twist) < 0.01) this._atkPose = null;
      }
    }
    if (this.shielding) { m.armL.rotation.x = -1.35; m.armL.rotation.z = 0.5; }
    // vertical / dash lean + idle breathing
    const targetPitch = this.dashTime > 0 ? 0.42 : (!this.onGround ? (this.vel.y > 0 ? -0.12 : 0.18) : Math.min(0.3, hSpeed * 0.02));
    m.hips.rotation.x += (targetPitch - m.hips.rotation.x) * Math.min(1, dt * 10);
    // Idle breathing, plus a gentle double-step bob while running (round-16).
    const runBob = this.onGround ? Math.abs(Math.sin(ph)) * 0.05 * Math.min(1, swing / 0.85) : 0;
    m.hips.position.y = 1.04 + runBob + (this.onGround && hSpeed < 0.5 ? Math.sin(t * 1.7) * 0.02 : 0);
    // Run lean (round-9 anim): torso pitches forward with speed (arms
    // already swing in the branches above); eases back at idle.
    const runLean = (moving || hSpeed > 0.6) ? Math.min(0.22, hSpeed * 0.02) : 0;
    m.torso.rotation.x += (runLean - m.torso.rotation.x) * Math.min(1, dt * 8);
    // Landing squash: scale y dips to ~0.93 and recovers over 0.12s.
    if (this.squashT > 0) { this.squashT -= dt; const k = Math.max(0, this.squashT / 0.12); this.group.scale.set(1 + 0.035 * k, 1 - 0.07 * k, 1 + 0.035 * k); if (this.squashT <= 0) this.group.scale.set(1, 1, 1); }
    m.head.rotation.x = this.onGround ? 0 : THREE.MathUtils.clamp(-this.vel.y * 0.012, -0.25, 0.3);
    // Two-segment rig extras (round-11 GLB): knees fold as each leg
    // swings through, elbows stay softly bent and cock back on the
    // attack wind-up before snapping straight through the strike. The
    // procedural model has no *2 refs and skips all of this.
    if (m.armL2 && !this.climbing) {
      // Round-16: knee flexion follows a smoothstepped sine lobe — the
      // old max(0, sin) had a velocity kink at lift-off and touch-down.
      const knee = x => { const s = Math.sin(x); return s <= 0 ? 0 : s * s * (3 - 2 * s); };
      m.legL2.rotation.x = knee(ph - 1.05) * swing * 1.15;
      m.legR2.rotation.x = knee(ph + Math.PI - 1.05) * swing * 1.15;
      m.armL2.rotation.x = -0.38 - Math.max(0, Math.sin(ph)) * swing * 0.4;
      m.armR2.rotation.x = -0.38 - Math.max(0, Math.sin(ph + Math.PI)) * swing * 0.4;
      if (this.attackT < this.attackDur) {
        const u = Math.min(1, this.attackT / this.attackDur);
        m.armR2.rotation.x = u < wu ? 0.55 * (u / wu) : 0.55 * (1 - (u - wu) / (1 - wu)) - 0.12;
      }
      if (this.shielding) m.armL2.rotation.x = -0.55;
    }
    // Shooter charge (round-16): the right palm raises in front of the
    // chest to meet the forming cube (triggers.js cubeGroup); the left
    // arm braces lightly. Climbing (below) still wins if both apply.
    if (this.chargePose && !this.climbing) {
      m.armR.rotation.x = -1.28; m.armR.rotation.z = -0.12;
      m.armL.rotation.x = -0.5;
      if (m.armR2) m.armR2.rotation.x = -0.45;
    }
    // Climb pose (round-11): both hands reach up the wall in alternation,
    // knees bent against it, chest pressed in — driven on the shared
    // refs, so it reads on the procedural and GLB rigs alike.
    if (this.climbing) {
      const reach = Math.sin(t * 3.4);
      m.armL.rotation.x = -2.75 + reach * 0.35; m.armL.rotation.z = 0.12;
      m.armR.rotation.x = -2.75 - reach * 0.35; m.armR.rotation.z = -0.12;
      m.legL.rotation.x = -0.85 + reach * 0.28;
      m.legR.rotation.x = -0.85 - reach * 0.28;
      m.torso.rotation.x = 0.14;
      if (m.armL2) { m.armL2.rotation.x = -0.5; m.armR2.rotation.x = -0.5; m.legL2.rotation.x = 0.95; m.legR2.rotation.x = 0.95; }
    } else {
      m.armL.rotation.z *= 0.8; // ease out the climb pose's side tilt
    }
    // Blob shadow tracks the surface under the player; it shrinks and
    // fades with height (jumps, Grasshopper pads, roof runs).
    if (this.blob) {
      const gy = groundHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.6);
      const h = Math.max(0, this.pos.y - gy);
      this.blob.position.set(this.pos.x, gy + 0.04, this.pos.z);
      const f = THREE.MathUtils.clamp(1.15 - h * 0.07, 0.3, 1);
      this.blob.material.opacity = 0.36 * f;
      this.blob.scale.setScalar(0.85 * (1 + (1 - f) * 0.5));
    }
    // iframe flicker
    this.group.visible = !(this.iframes > 0.28 && ((t * 24) | 0) % 2 === 0);
  }
}
