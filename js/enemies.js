// enemies.js — Procedural Trion soldiers with distinct silhouettes + AI.
// Marmod (burrow melee) / Bamster (charge) / Ilgar (flying bomber) / Rabbit (boss).
import * as THREE from 'three';
import { audio } from './audio.js';
import { groundHeightAt } from './world.js';

let NEXT_ID = 1;
const _grad = (() => { const t = new THREE.DataTexture(new Uint8Array([100, 165, 225, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const M = c => new THREE.MeshToonMaterial({ color: c, gradientMap: _grad });
function ol(mesh, sc = 1.05) { const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x0a1018, side: THREE.BackSide })); o.scale.setScalar(sc); mesh.add(o); return mesh; }
function bx(w, h, d, c, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
function sph(r, c, x, y, z, parent, w = 10, h = 8) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, w, h), M(c)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }

export class Enemy {
  constructor(scene, type, pos) {
    this.id = NEXT_ID++; this.type = type; this.scene = scene;
    this.group = new THREE.Group(); this.group.position.copy(pos); scene.add(this.group);
    this.pos = this.group.position; this.alive = true; this.flash = 0; this.stateT = Math.random() * 2;
    this.vel = new THREE.Vector3(); this.home = pos.clone();
    const stats = {
      marmod: { hp: 42, speed: 4.6, dmg: 9, radius: 0.85, aim: 0.6, score: 100 },
      bamster: { hp: 120, speed: 3.1, dmg: 16, radius: 1.6, aim: 1.2, score: 250 },
      ilgar: { hp: 60, speed: 5.2, dmg: 10, radius: 1.3, aim: 0.4, score: 300 },
      rabbit: { hp: 620, speed: 6.4, dmg: 20, radius: 1.35, aim: 1.5, score: 2000 },
    }[type];
    Object.assign(this, { maxHp: stats.hp, hp: stats.hp, speed: stats.speed, dmg: stats.dmg, radius: stats.radius, aimHeight: stats.aim, score: stats.score });
    this.isBoss = type === 'rabbit'; this.flyY = type === 'ilgar' ? 8 + Math.random() * 3 : 0;
    this.buildModel();
  }
  buildModel() {
    const g = this.group, dark = 0x2c313a, shell = 0x49505c, eye = new THREE.MeshBasicMaterial({ color: 0xffcf3f });
    const eyeAt = (x, y, z, s = 0.09) => { const e = new THREE.Mesh(new THREE.SphereGeometry(s, 8, 8), eye); e.position.set(x, y, z); g.add(e); };
    if (this.type === 'marmod') { // mole: low armored dome, drill claws, single eye band
      const body = ol(sph(0.85, shell, 0, 0.62, 0, g)); body.scale.set(1.15, 0.78, 1.3);
      for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.5, 6), M(0xd8dde2)); sp.position.set((i % 2 ? 0.35 : -0.35), 1.05, -0.5 + (i >> 1) * 0.55); sp.rotation.x = -0.5; sp.castShadow = true; g.add(sp); } // back spikes
      bx(0.9, 0.1, 0.9, 0xffcf3f, 0, 1.02, -0.1, g); // glowing back plate
      bx(1.1, 0.22, 0.5, dark, 0, 0.95, 0.35, g);
      for (const s of [-1, 1]) { const claw = bx(0.16, 0.7, 0.3, 0xd8dde2, s * 0.78, 0.42, 0.55, g); claw.rotation.x = 0.7; claw.rotation.z = s * 0.4; const leg = bx(0.22, 0.5, 0.22, dark, s * 0.5, 0.25, -0.5, g); void leg; }
      eyeAt(0, 0.78, 0.98, 0.13);
      this.animParts = { body };
    } else if (this.type === 'bamster') { // huge quadruped with horn + back plates
      const body = ol(bx(2.6, 1.7, 3.6, shell, 0, 1.7, 0, g)); body.rotation.x = 0.04;
      for (const sd of [-1, 1]) { bx(0.18, 1.2, 2.6, 0x39424e, sd * 1.38, 1.7, 0, g); const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.8, 6), M(0xd8dde2)); tusk.position.set(sd * 0.85, 1.1, 2.9); tusk.rotation.x = 1.9; g.add(tusk); } // side plates + tusks
      const tail = bx(0.3, 0.3, 1.4, dark, 0, 2, -2.4, g); tail.rotation.x = 0.5;
      for (let i = 0; i < 3; i++) bx(2.2 - i * 0.3, 0.35, 0.8, dark, 0, 2.7, -1 + i, g);
      const head = bx(1.5, 1.1, 1.4, dark, 0, 1.5, 2.2, g); void head;
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.6, 8), M(0xd8dde2)); horn.position.set(0, 2.3, 2.9); horn.rotation.x = 1.1; horn.castShadow = true; g.add(horn);
      this.legs = [];
      for (const [x, z] of [[-1, 1.3], [1, 1.3], [-1, -1.3], [1, -1.3]]) this.legs.push(bx(0.5, 1.5, 0.5, dark, x, 0.75, z, g));
      eyeAt(-0.4, 1.7, 2.95, 0.11); eyeAt(0.4, 1.7, 2.95, 0.11);
      this.animParts = { body };
    } else if (this.type === 'ilgar') { // flying manta: wide wing, hanging core
      const wing = ol(bx(5.6, 0.22, 2.4, shell, 0, 0, 0, g)); wing.rotation.y = 0;
      bx(4.6, 0.1, 0.5, 0xffcf3f, 0, 0.14, 0.8, g); // glowing wing stripe
      const tipL = bx(1.6, 0.18, 1.1, dark, -3.2, 0, -0.5, g); tipL.rotation.z = 0.25; const tipR = bx(1.6, 0.18, 1.1, dark, 3.2, 0, -0.5, g); tipR.rotation.z = -0.25;
      sph(0.62, dark, 0, -0.45, 0, g);
      eyeAt(0, -0.4, 0.55, 0.16);
      this.animParts = { wing };
    } else { // rabbit: tall white humanoid, long ears, core in chest
      const white = 0xe9edf2;
      const torso = ol(bx(0.95, 1.25, 0.55, white, 0, 1.75, 0, g));
      for (const sd of [-1, 1]) { bx(0.34, 0.2, 0.4, 0xb9c2cc, sd * 0.62, 2.32, 0, g); bx(0.17, 0.22, 0.12, 0xff5544, sd * 0.2, 4.18, 0, g); } // shoulder pads + red ear tips
      sph(0.42, white, 0, 2.75, 0, g, 12, 10);
      for (const s of [-1, 1]) { const ear = bx(0.16, 1.15, 0.1, white, s * 0.2, 3.55, 0, g); ear.rotation.z = s * -0.14; }
      this.armL = bx(0.24, 1.25, 0.24, white, -0.68, 1.8, 0, g); this.armR = bx(0.24, 1.25, 0.24, white, 0.68, 1.8, 0, g);
      this.armL.geometry.translate(0, -0.5, 0); this.armR.geometry.translate(0, -0.5, 0);
      this.armL.position.y = 2.3; this.armR.position.y = 2.3;
      this.legL = bx(0.28, 1.1, 0.28, white, -0.26, 0.55, 0, g); this.legR = bx(0.28, 1.1, 0.28, white, 0.26, 0.55, 0, g);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24), new THREE.MeshBasicMaterial({ color: 0xffcf3f })); core.position.set(0, 1.9, 0.33); g.add(core);
      eyeAt(-0.14, 2.8, 0.38, 0.07); eyeAt(0.14, 2.8, 0.38, 0.07);
      this.animParts = { torso };
    }
    // HP bar sprite (canvas)
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 12;
    this.hpCtx = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv);
    this.hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    this.hpSprite.scale.set(this.isBoss ? 3.4 : 1.9, 0.24, 1);
    this.hpSprite.position.y = this.type === 'ilgar' ? 1.4 : this.type === 'bamster' ? 3.6 : this.type === 'rabbit' ? 4.4 : 1.8;
    g.add(this.hpSprite); this.drawHp();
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
    this.hp -= dmg; this.flash = 0.09; this.drawHp();
    game.onPlayerHitEnemy(this, dmg, crit);
    game.effects.damageNumber(this.pos.clone().setY(this.pos.y + this.aimHeight + 0.8), dmg, game.camera, crit ? 'crit' : '');
    game.effects.burst(this.pos.clone().setY(this.pos.y + this.aimHeight), 0xffcf3f, crit ? 10 : 5, 3, 0.4);
    audio.hit();
    if (this.type !== 'bamster' && !this.isBoss) { this.vel.x += dir.x * kb; this.vel.z += dir.z * kb; }
    else if (this.isBoss) { this.vel.x += dir.x * kb * 0.25; this.vel.z += dir.z * kb * 0.25; }
    if (this.hp <= 0) this.die(game);
    else if (this.isBoss) game.ui.updateBossBar(this);
  }
  die(game) {
    this.alive = false;
    game.effects.burst(this.pos.clone().setY(this.pos.y + this.aimHeight), 0x9fe8ff, this.isBoss ? 70 : 30, this.isBoss ? 8 : 5.5, 0.95);
    game.effects.burst(this.pos.clone().setY(this.pos.y + this.aimHeight), 0xffcf3f, 18, 4, 0.7);
    game.effects.ring(this.pos, 0x9fe8ff, this.isBoss ? 7 : 3);
    game.effects.addHitstop(this.isBoss ? 0.22 : 0.07); game.effects.addShake(this.isBoss ? 0.6 : 0.2);
    audio.shatter(); if (this.isBoss) audio.explosion();
    game.onEnemyKilled(this);
    this.scene.remove(this.group);
  }
  update(dt, game) {
    if (!this.alive) return;
    const player = game.player, p = this.pos;
    this.stateT -= dt;
    if (this.flash > 0) { this.flash -= dt; this.group.traverse(o => { if (o.isMesh && o.material.emissive) o.material.emissive.setHex(this.flash > 0 ? 0x664422 : 0x000000); }); }
    const toP = player.pos.clone().sub(p); toP.y = 0; const dist = toP.length(); const dir = dist > 0.01 ? toP.clone().normalize() : new THREE.Vector3();
    this.group.rotation.y = Math.atan2(dir.x, dir.z);
    const t = performance.now() / 1000;
    if (this.type === 'ilgar') {
      p.y += ((this.flyY + Math.sin(t * 1.3 + this.id) * 0.7) - p.y) * dt * 2;
      if (dist < 55 && dist > 10) { p.addScaledVector(dir, this.speed * dt); }
      else if (dist <= 10) { p.x += Math.sin(t * 0.7 + this.id) * dt * 3; p.z += Math.cos(t * 0.6 + this.id) * dt * 3; }
      if (this.stateT <= 0 && dist < 30) { // bombing run: telegraphed explosion at player feet
        this.stateT = 2.6;
        const target = player.pos.clone();
        const ringM = new THREE.Mesh(new THREE.RingGeometry(1.7, 2, 24), new THREE.MeshBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
        ringM.rotation.x = -Math.PI / 2; ringM.position.copy(target).y = groundHeightAt(target.x, target.z, 99) + 0.1; this.scene.add(ringM);
        setTimeout(() => {
          this.scene.remove(ringM); if (game.state !== 'playing') return;
          game.effects.burst(target.clone().setY(target.y + 0.6), 0xff8844, 26, 6, 0.6); game.effects.addShake(0.3); audio.explosion();
          if (player.pos.distanceTo(target) < 2.4 && Math.abs(player.pos.y - target.y) < 2.2) player.takeDamage(this.dmg, p, game);
        }, 800);
      }
      return;
    }
    // ground enemies: friction + movement
    this.vel.x *= Math.max(0, 1 - dt * 6); this.vel.z *= Math.max(0, 1 - dt * 6);
    p.addScaledVector(this.vel, dt);
    if (this.type === 'marmod') {
      // burrow cycle: sink, move fast underground, pop up near player
      const cycle = (t * 0.35 + this.id * 0.23) % 1;
      const buried = cycle < 0.42 && dist > 5;
      this.group.position.y = buried ? -0.85 : 0;
      this.hpSprite.visible = !buried;
      const sp = buried ? this.speed * 1.9 : this.speed;
      if (dist < 46 && dist > 1.4) p.addScaledVector(dir, sp * dt);
      if (!buried && dist < 1.9 && this.stateT <= 0) { this.stateT = 1.1; player.takeDamage(this.dmg, p, game); }
    } else if (this.type === 'bamster') {
      for (let i = 0; i < this.legs.length; i++) this.legs[i].rotation.x = Math.sin(t * 5 + i * Math.PI) * (dist < 40 ? 0.4 : 0);
      if (this.stateT <= -2.2 && dist < 26 && dist > 6) { this.stateT = 1.0; audio.alarm(); } // wind-up
      if (this.stateT > 0 && this.stateT < 1.0 && dist > 3) { p.addScaledVector(dir, 13.5 * dt); if (dist < 3.4) { player.takeDamage(this.dmg, p, game); this.stateT = -2.2; } }
      else { if (dist < 40 && dist > 3.2) p.addScaledVector(dir, this.speed * dt); if (this.stateT <= -2.2 + 0.01) this.stateT = -2.2 + Math.random(); if (this.stateT < -3.4) this.stateT = 0.5; }
      if (this.stateT <= 0 && this.stateT > -2.2 && dist <= 3.4) { player.takeDamage(this.dmg, p, game); this.stateT = -1.4; }
    } else if (this.type === 'rabbit') {
      const phase = this.hp < this.maxHp * 0.5 ? 1.35 : 1;
      this.legL.rotation.x = Math.sin(t * 9) * 0.5; this.legR.rotation.x = Math.sin(t * 9 + Math.PI) * 0.5;
      if (this.stateT <= 0) {
        this.stateT = 1.15 / phase;
        const roll = Math.random();
        if (dist > 5 && roll < 0.45) { // capture cube volley
          for (let i = 0; i < 4; i++) setTimeout(() => { if (this.alive && game.state === 'playing') { game.enemyShoot(this, 15, 11); } }, i * 130);
          audio.shoot();
        } else if (dist > 3) { // blink dash toward player
          this.group.position.addScaledVector(dir, Math.min(dist - 2, 9));
          game.effects.afterimage(this.group, 0xffffff); audio.dash();
        } else { // heavy slash
          this.armR.rotation.x = -2.4; setTimeout(() => { if (this.armR) this.armR.rotation.x = 0; }, 220);
          player.takeDamage(this.dmg, p, game); game.effects.addShake(0.3);
        }
      }
      if (dist > 2.4) p.addScaledVector(dir, this.speed * phase * 0.55 * dt);
    }
    if (this.type !== 'marmod') p.y = groundHeightAt(p.x, p.z, p.y + 1); // marmod controls its own y for the burrow cycle
    p.x = THREE.MathUtils.clamp(p.x, -100, 100); p.z = THREE.MathUtils.clamp(p.z, -100, 100);
  }
}

export function spawnWave(scene) {
  const spots = [
    ['marmod', 18, -12], ['marmod', -22, 20], ['marmod', 34, 26], ['marmod', -38, -30],
    ['bamster', 44, -38], ['bamster', -48, 6], ['bamster', 12, 48],
    ['ilgar', -16, -44], ['ilgar', 52, 12], ['ilgar', 24, -56],
    ['marmod', 58, 44], ['marmod', -58, -52],
  ];
  return spots.map(([t, x, z]) => new Enemy(scene, t, new THREE.Vector3(x, 0, z)));
}
export function spawnBoss(scene) { return new Enemy(scene, 'rabbit', new THREE.Vector3(76, 0, -76)); }
