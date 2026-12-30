// player.js — Anime-proportioned Border agent (procedural, no bones):
// parts are pivot groups animated in code: idle / run / dash lean / jump / attack poses.
// Toon Lambert materials + BackSide outline shells on main parts.
import * as THREE from 'three';
import { groundHeightAt, collidesAt, WORLD_SIZE } from './world.js?v=7';
import { audio } from './audio.js?v=7';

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
  const suit = 0x232c3d, accent = 0xe8b13a, skin = 0xf2c9a4, hairC = 0x3a2c22;
  const hips = new THREE.Group(); hips.position.y = 0.98; g.add(hips);
  part(new THREE.BoxGeometry(0.42, 0.24, 0.26), suit, 0, 0, 0, hips, true); // pelvis
  const torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso);
  part(new THREE.BoxGeometry(0.5, 0.56, 0.3), suit, 0, 0.3, 0, torso, true); // jacket torso
  part(new THREE.BoxGeometry(0.52, 0.14, 0.32), accent, 0, 0.52, 0, torso); // collar band
  part(new THREE.BoxGeometry(0.2, 0.34, 0.05), 0xf0f3f6, 0, 0.3, 0.16, torso); // chest panel
  // glowing chest emblem (Border-style diamond) + gold trim lines
  const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.085), GLOW(0x53d9ff)); emblem.position.set(0, 0.38, 0.2); torso.add(emblem);
  part(new THREE.BoxGeometry(0.52, 0.045, 0.31), accent, 0, 0.06, 0, torso);
  part(new THREE.BoxGeometry(0.44, 0.07, 0.28), 0x11161f, 0, -0.06, 0, torso); // belt
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.02), GLOW(0xffd94d)); buckle.position.set(0, -0.06, 0.15); torso.add(buckle);
  part(new THREE.BoxGeometry(0.3, 0.42, 0.14), 0x1a2230, 0, 0.28, -0.22, torso, true); // backpack / trigger holder case
  const packLight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.02), GLOW(0x53d9ff)); packLight.position.set(0, 0.42, -0.3); torso.add(packLight);
  for (const sd of [-1, 1]) { // shoulder pads with accent edge
    part(new THREE.BoxGeometry(0.24, 0.12, 0.26), 0x2e394d, sd * 0.36, 0.6, 0, torso, true);
    part(new THREE.BoxGeometry(0.24, 0.04, 0.26), accent, sd * 0.36, 0.67, 0, torso);
  }
  // neck scarf (accent) + belt pouches + back glow strip: small parts that break up the "boxes" look
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.055, 8, 16), M(accent)); scarf.position.set(0, 0.66, 0); scarf.rotation.x = Math.PI / 2 - 0.25; torso.add(scarf);
  for (const sd of [-1, 1]) part(new THREE.BoxGeometry(0.11, 0.14, 0.07), 0x39465c, sd * 0.3, -0.06, 0.14, torso, true); // belt pouches
  const backStrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.02), GLOW(0x53d9ff)); backStrip.position.set(0, 0.28, -0.3); torso.add(backStrip);
  part(new THREE.BoxGeometry(0.54, 0.05, 0.33), 0xf0f3f6, 0, 0.44, 0, torso); // chest panel top trim
  const headG = new THREE.Group(); headG.position.y = 0.72; torso.add(headG);
  part(new THREE.SphereGeometry(0.21, 18, 14), skin, 0, 0.14, 0, headG, true); // face
  // hair: cap + fringe + side locks + ahoge-like top tuft
  const hairTop = part(new THREE.SphereGeometry(0.225, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hairC, 0, 0.19, -0.015, headG);
  hairTop.scale.set(1, 0.92, 1);
  part(new THREE.BoxGeometry(0.4, 0.13, 0.1), hairC, 0, 0.26, 0.17, headG);
  for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.07, 0.3, 0.14), hairC, s * 0.2, 0.02, 0.02, headG);
  part(new THREE.CylinderGeometry(0.02, 0.035, 0.18, 6), hairC, 0.05, 0.42, 0, headG).rotation.z = -0.4;
  for (const [hx, hz, rz] of [[-0.12, -0.05, 0.5], [0.1, -0.1, -0.45], [0, 0.08, 0.15]]) { // hair spikes
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6), M(hairC)); spike.position.set(hx, 0.42, hz); spike.rotation.z = rz; headG.add(spike);
  }
  const hairBand = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.018, 6, 20, Math.PI), GLOW(0xe8b13a)); hairBand.position.set(0, 0.2, 0.01); hairBand.rotation.x = 0.5; headG.add(hairBand);
  // forehead guard plate with glowing slit (side-effect visor vibe)
  part(new THREE.BoxGeometry(0.34, 0.07, 0.06), 0x2e394d, 0, 0.3, 0.18, headG);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.02), GLOW(0x53d9ff)); visor.position.set(0, 0.3, 0.22); headG.add(visor);
  // eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1c2f4a });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.075), eyeMat); e.position.set(s * 0.078, 0.13, 0.2); headG.add(e); }
  // arms (pivot at shoulder) with uniform sleeves + hands
  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(side * 0.33, 0.52, 0); torso.add(sh);
    part(new THREE.BoxGeometry(0.15, 0.52, 0.17), suit, 0, -0.24, 0, sh, true);
    part(new THREE.SphereGeometry(0.075, 10, 8), skin, 0, -0.56, 0, sh);
    part(new THREE.BoxGeometry(0.16, 0.1, 0.18), accent, 0, -0.05, 0, sh);
    part(new THREE.BoxGeometry(0.19, 0.2, 0.21), 0x39465c, 0, -0.42, 0, sh, true); // forearm guard
    const wristGlow = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.045, 0.19), GLOW(0x53d9ff)); wristGlow.position.set(0, -0.33, 0); sh.add(wristGlow); // trion wrist band
    return sh;
  }
  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(side * 0.13, -0.06, 0); hips.add(hip);
    part(new THREE.BoxGeometry(0.17, 0.52, 0.19), suit, 0, -0.26, 0, hip, true);
    part(new THREE.BoxGeometry(0.18, 0.42, 0.2), 0x171d29, 0, -0.72, 0, hip);
    part(new THREE.BoxGeometry(0.21, 0.16, 0.23), accent, 0, -0.52, 0, hip); // knee/shin accent
    const shinGlow = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.04, 0.21), GLOW(0x53d9ff)); shinGlow.position.set(0, -0.66, 0); hip.add(shinGlow);
    part(new THREE.BoxGeometry(0.19, 0.1, 0.3), 0xe8ecf0, 0, -0.95, 0.04, hip); // shoe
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

export class Player {
  constructor(scene, effects) {
    this.effects = effects;
    const m = buildAgentModel();
    this.model = m; this.group = m.group;
    scene.add(this.group);
    // Bagworm cloak mesh (toggled visual)
    this.cloak = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.7, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0xd8dde2, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    this.cloak.position.y = 1.05; this.cloak.visible = false; this.group.add(this.cloak);
    this.reset(new THREE.Vector3(0, 0, 14));
    this.maxHp = 100; this.maxTrion = 100;
    this.hp = this.maxHp; this.trion = this.maxTrion;
    this.burst = 0; this.combo = 0; this.comboTimer = 0; this.maxCombo = 0;
    this.iframes = 0; this.hurtCd = 0; this.shielding = false;
    this.attackPose = 0; this.attackSide = 1;
  }
  reset(pos) {
    this.group.position.copy(pos);
    this.vel = new THREE.Vector3(); this.yaw = Math.PI; this.onGround = true;
    this.jumps = 0; this.dashCd = 0; this.dashTime = 0; this.grassCd = 0; this.runPhase = 0; this.iframes = 0; this.hurtCd = 0; this.shielding = false;
    if (this.hp !== undefined) { this.hp = this.maxHp; this.trion = this.maxTrion; this.burst = 0; this.combo = 0; }
  }
  get pos() { return this.group.position; }
  spendTrion(n) { if (this.trion < n) return false; this.trion -= n; return true; }
  addBurst(n) { this.burst = Math.min(100, this.burst + n); }
  registerHit(dmg) { this.combo++; this.comboTimer = 2.4; this.maxCombo = Math.max(this.maxCombo, this.combo); this.addBurst(2.2 + dmg * 0.04); }
  takeDamage(dmg, fromPos, game) {
    if (this.iframes > 0 || game.state !== 'playing') return false;
    if (game.graceT > 0) return false; // 3s grace period after sortie: no enemy damage
    if (this.shielding && this.trion > 0) { dmg *= 0.22; this.trion = Math.max(0, this.trion - dmg * 0.35); this.effects.burst(this.pos.clone().setY(this.pos.y + 1.2), 0x7fe8ff, 5, 2.5, 0.3, 0); audio.shieldUp(); }
    this.hp -= dmg; this.iframes = 0.45; this.combo = 0;
    this.effects.damageNumber(this.pos.clone().setY(this.pos.y + 2.1), dmg, game.camera, 'hurt');
    this.effects.burst(this.pos.clone().setY(this.pos.y + 1.1), 0xff8866, 9, 3.4, 0.45);
    this.effects.addShake(0.22); audio.hurt();
    this.effects.buzz(30, true); // hurt thump (mobile haptics)
    if (fromPos && game.ui?.showDamageDir) game.ui.showDamageDir(fromPos, game); // red edge chevron toward the attacker
    if (fromPos) { const kb = this.pos.clone().sub(fromPos); kb.y = 0; kb.normalize().multiplyScalar(5.5); this.vel.x += kb.x; this.vel.z += kb.z; }
    if (this.hp <= 0) { this.hp = 0; game.bailOut(false); }
    return true;
  }
  tryDash(inputDir) {
    if (this.dashCd > 0) return;
    this.dashCd = 0.85; this.dashTime = 0.22; this.iframes = Math.max(this.iframes, 0.3);
    const d = inputDir.lengthSq() > 0 ? inputDir.clone() : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.vel.x = d.x * 26; this.vel.z = d.z * 26;
    this.effects.afterimage(this.group, 0x66d9ff);
    setTimeout(() => this.effects.afterimage(this.group, 0x3fb9ff), 60);
    audio.dash();
  }
  tryGrasshopper() {
    if (this.grassCd > 0 || !this.spendTrion(6)) return;
    this.grassCd = 1.6; this.vel.y = 13.5; this.jumps = 1; this.onGround = false;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 6), new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.9 }));
    pad.position.copy(this.pos).y += 0.4; this.group.parent.add(pad);
    setTimeout(() => this.group.parent.remove(pad), 350);
    this.effects.ring(this.pos, 0x7dffb0, 1.6); audio.jump();
  }
  update(dt, input, camYaw) {
    const speedBase = this.dashTime > 0 ? 0 : 8.6;
    const move = new THREE.Vector3(input.x, 0, input.z);
    const moving = move.lengthSq() > 0.001;
    if (moving && this.dashTime <= 0) {
      move.normalize();
      // Camera-relative transform. input.x = strafe-right, input.z = forward
      // (joystick up / W). Camera sits at player - (sinYaw, cosYaw)*dist and
      // looks toward +(sinYaw, cosYaw), so forward = (sin, cos) and
      // right = (-cos, sin). The previous formula negated both axes, so
      // "up" ran the character INTO the camera (and into the building
      // behind the spawn) — the root cause of the "joystick doesn't move" report.
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      const wx = sin * move.z - cos * move.x, wz = cos * move.z + sin * move.x;
      const targetYaw = Math.atan2(wx, wz);
      let dy = targetYaw - this.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * Math.min(1, dt * 14);
      const accel = this.onGround ? 60 : 26;
      this.vel.x += wx * accel * dt; this.vel.z += wz * accel * dt;
      const h = Math.hypot(this.vel.x, this.vel.z), cap = speedBase * (input.sprint ? 1.35 : 1);
      if (h > cap && this.dashTime <= 0) { this.vel.x *= cap / h; this.vel.z *= cap / h; }
    } else if (this.onGround && this.dashTime <= 0) { this.vel.x *= Math.max(0, 1 - dt * 10); this.vel.z *= Math.max(0, 1 - dt * 10); }
    if (this.dashTime > 0) this.dashTime -= dt;
    if (this.dashCd > 0) this.dashCd -= dt;
    if (this.grassCd > 0) this.grassCd -= dt;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
    this.trion = Math.min(this.maxTrion, this.trion + dt * 3.2);
    // gravity + integrate with building collision / rooftops
    this.vel.y -= 26 * dt; if (this.vel.y < -34) this.vel.y = -34;
    const p = this.pos;
    const nx = p.x + this.vel.x * dt, nz = p.z + this.vel.z * dt;
    if (!collidesAt(nx, p.z, p.y)) p.x = THREE.MathUtils.clamp(nx, -104, 104);
    if (!collidesAt(p.x, nz, p.y)) p.z = THREE.MathUtils.clamp(nz, -104, 104);
    if (p.y < -8) { p.set(0, 0, 14); this.vel.set(0, 0, 0); } // fell out of the world: respawn at plaza
    p.y += this.vel.y * dt;
    const g = groundHeightAt(p.x, p.z, p.y + 0.6);
    if (p.y <= g) { p.y = g; this.vel.y = 0; this.onGround = true; this.jumps = 0; } else if (p.y > g + 0.05) this.onGround = false;
    this.group.rotation.y = this.yaw;
    this.animate(dt, moving, input);
  }
  jump() {
    if (this.onGround) { this.vel.y = 11.4; this.jumps = 1; this.onGround = false; audio.jump(); this.effects.ring(this.pos, 0x9fe8ff, 1.1); }
    else if (this.jumps < 2) { this.vel.y = 10.4; this.jumps = 2; audio.jump(); this.effects.burst(this.pos.clone(), 0x9fe8ff, 7, 2, 0.35, 0); }
  }
  animate(dt, moving, input) {
    const m = this.model, t = performance.now() / 1000;
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.runPhase += dt * (4 + hSpeed * 1.35);
    const swing = Math.min(1, hSpeed / 8) * 0.85;
    const ph = this.runPhase;
    m.legL.rotation.x = moving || hSpeed > 0.6 ? Math.sin(ph) * swing : 0;
    m.legR.rotation.x = moving || hSpeed > 0.6 ? Math.sin(ph + Math.PI) * swing : 0;
    // attack pose overrides right arm (set by triggers via this.attackPose 0..1 timer)
    if (this.attackPose > 0) {
      this.attackPose = Math.max(0, this.attackPose - dt * 3.4);
      const k = Math.sin(this.attackPose * Math.PI);
      m.armR.rotation.x = -2.1 * k * this.attackSide; m.armR.rotation.z = -0.7 * k * this.attackSide;
      m.armL.rotation.x = 0.8 * k;
      m.torso.rotation.y = 0.5 * k * this.attackSide;
    } else {
      m.armL.rotation.x = moving ? Math.sin(ph + Math.PI) * swing * 0.8 : Math.sin(t * 1.7) * 0.05;
      m.armR.rotation.x = moving ? Math.sin(ph) * swing * 0.8 : Math.sin(t * 1.7 + 1) * 0.05;
      m.armR.rotation.z = 0; m.torso.rotation.y *= 0.8;
    }
    if (this.shielding) { m.armL.rotation.x = -1.35; m.armL.rotation.z = 0.5; }
    // vertical / dash lean + idle breathing
    const targetPitch = this.dashTime > 0 ? 0.42 : (!this.onGround ? (this.vel.y > 0 ? -0.12 : 0.18) : Math.min(0.3, hSpeed * 0.02));
    m.hips.rotation.x += (targetPitch - m.hips.rotation.x) * Math.min(1, dt * 10);
    m.hips.position.y = 0.98 + (this.onGround && hSpeed < 0.5 ? Math.sin(t * 1.7) * 0.02 : 0);
    m.head.rotation.x = this.onGround ? 0 : THREE.MathUtils.clamp(-this.vel.y * 0.012, -0.25, 0.3);
    // iframe flicker
    this.group.visible = !(this.iframes > 0.28 && ((t * 24) | 0) % 2 === 0);
  }
}
