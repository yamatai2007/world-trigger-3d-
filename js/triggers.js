// triggers.js — Trigger set with faithful patterns + 3-stage normal combos,
// per-trigger skills, and a Burst (Full Attack). Projectiles & melee resolved here.
import * as THREE from 'three';
import { audio } from './audio.js?v=8';

export const TRIGGERS = [
  { id: 'asteroid', name: 'アステロイド', key: '1', cost: 4, color: 0x66d9ff, kind: 'shot' },
  { id: 'kogetsu', name: '弧月', key: '2', cost: 3, color: 0xffe97a, kind: 'blade' },
  { id: 'scorpion', name: 'スコーピオン', key: '3', cost: 2, color: 0x7dffb0, kind: 'blade' },
  { id: 'raygust', name: 'レイガスト', key: '4', cost: 4, color: 0xff9a5c, kind: 'blade' },
];
const COMBO_MULT = [1, 1.15, 1.5]; // normal attack stages 1/2/3

export class TriggerSystem {
  constructor(scene, player, effects, game) {
    this.scene = scene; this.player = player; this.effects = effects; this.game = game;
    this.current = 0; this.atkCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.skillCd = 0; this.skillCdMax = 6; this.projectiles = []; this.melees = [];
    this.buildWeaponMeshes();
    // Shield visual (playtest defect: tapping shield showed nothing).
    // Rebuilt as an unmissable group: a hexagonal barrier wall in front of
    // the player (solid + wireframe hex overlay, pulsing) plus a faint dome.
    this.shieldGroup = new THREE.Group();
    // Anime shield color (round-8): PALE GREEN-WHITE hexagonal plates,
    // not blue — a bright mint wall + near-white hex wireframe + green dome.
    const wallMat = new THREE.MeshBasicMaterial({ color: 0xa9f2c6, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    this.shieldWall = new THREE.Mesh(new THREE.CircleGeometry(1.3, 6), wallMat);
    this.shieldWall.position.set(0, 0, 1.05);
    const wire = new THREE.Mesh(new THREE.CircleGeometry(1.32, 6), new THREE.MeshBasicMaterial({ color: 0xeafff0, transparent: true, opacity: 0.9, wireframe: true, depthWrite: false }));
    wire.position.copy(this.shieldWall.position);
    this.shieldWall.userData.wire = wire;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.6, 18, 12), new THREE.MeshBasicMaterial({ color: 0x8ff7b6, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    this.shieldGroup.add(this.shieldWall, wire, dome);
    this.shieldGroup.visible = false;
    scene.add(this.shieldGroup);
    this.shieldMesh = this.shieldGroup; // legacy alias
  }
  buildWeaponMeshes() {
    const p = this.player;
    const mk = (build) => { const grp = new THREE.Group(); build(grp); grp.visible = false; p.model.armR.add(grp); grp.position.set(0, -0.58, 0.08); return grp; };
    const basic = (c, o = .8) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o });
    this.weapons = {
      // Asteroid in hand = a small CLUSTER of glowing cubes (center + 4 satellites)
      asteroid: mk(g => {
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), basic(0x9fe8ff, .92)); g.add(c);
        for (const [ox, oy] of [[0.24, 0.1], [-0.24, 0.1], [0.1, -0.24], [-0.1, 0.26]]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), basic(0xcdf3ff, .9)); s.position.set(ox, oy, 0); g.add(s); }
      }),
      // Kogetsu (round-8): glowing yellow ENERGY blade — bright core spine
      // inside a golden blade, tip segment angled for a slight curve feel.
      kogetsu: mk(g => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.15, 0.19), basic(0xffd94d, .95)); b.position.y = -0.62; g.add(b);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.55, 0.15), basic(0xffd94d, .95)); tip.position.set(0, -1.38, 0.05); tip.rotation.x = 0.22; g.add(tip);
        const core = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.62, 0.07), basic(0xfffbe8, 1)); core.position.set(0, -0.86, 0); core.rotation.x = 0.06; g.add(core);
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.09), new THREE.MeshLambertMaterial({ color: 0x222a38 })); g.add(h);
      }),
      // Scorpion: thinner, quicker blade
      scorpion: mk(g => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.95, 0.09), basic(0x7dffb0, .95)); b.position.y = -0.5; g.add(b); const core = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.9, 0.035), basic(0xeafff0, 1)); core.position.y = -0.5; g.add(core); }),
      // Raygust: orange blade + hexagonal guard plate (its shield-form colors)
      raygust: mk(g => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.05, 0.46), basic(0xff9a5c, .95)); b.position.y = -0.55; g.add(b);
        const core = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.0, 0.2), basic(0xffe3c2, 1)); core.position.y = -0.55; g.add(core);
        const guard = new THREE.Mesh(new THREE.CircleGeometry(0.17, 6), basic(0xffb37a, .95)); guard.position.y = -0.06; guard.rotation.x = Math.PI / 2; g.add(guard);
      }),
    };
    this.refreshWeapon();
  }
  refreshWeapon() { for (const k in this.weapons) this.weapons[k].visible = TRIGGERS[this.current].id === k; }
  get def() { return TRIGGERS[this.current]; }
  switchTo(i) {
    if (i === this.current || i < 0 || i > 3) return;
    this.current = i; this.comboStage = 0; this.refreshWeapon(); audio.switchTrig();
    this.game.ui.centerMsg(this.def.name, 650);
  }
  cycle() { this.switchTo((this.current + 1) % TRIGGERS.length); }
  nearest(enemies, maxDist) {
    const p = this.player; let best = null, bd = maxDist;
    for (const e of enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = e; } }
    return best ? { e: best, d: bd } : null;
  }
  faceTarget(t) { const p = this.player; p.yaw = Math.atan2(t.e.pos.x - p.pos.x, t.e.pos.z - p.pos.z); }
  // Lock-on (round-5): when game.lockTarget is set, it wins over the
  // nearest-enemy assist (with a little range slack so a locked target at
  // the edge of acquisition range still gets homed on).
  assistTarget(enemies, maxDist) {
    const lt = this.game.lockTarget;
    if (lt && lt.alive) { const d = lt.pos.distanceTo(this.player.pos); if (d <= maxDist + 8) return { e: lt, d }; }
    return this.nearest(enemies, maxDist);
  }
  aimDir(enemies) {
    // soft aim assist: nearest enemy within 26 and in front-ish, else facing dir
    const p = this.player, origin = p.pos.clone().setY(p.pos.y + 1.35);
    const lt = this.game.lockTarget;
    if (lt && lt.alive) return lt.pos.clone().setY(lt.pos.y + lt.aimHeight).sub(origin).normalize();
    let best = null, bestScore = 1e9;
    for (const e of enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(p.pos); if (d > 30) continue; const s = d - (e.isBoss ? 6 : 0); if (s < bestScore) { bestScore = s; best = e; } }
    if (best) return best.pos.clone().setY(best.pos.y + best.aimHeight).sub(origin).normalize();
    return new THREE.Vector3(Math.sin(p.yaw), 0.06, Math.cos(p.yaw)).normalize();
  }
  spawnCube(pos, dir, speed, dmg, opts = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: opts.color || 0x9fe8ff, transparent: true, opacity: 0.95 }));
    mesh.position.copy(pos); this.scene.add(mesh);
    if (opts.cluster) { // Asteroid carrier reads as a CLUSTER of cubes before it splits (round-8)
      const satMat = new THREE.MeshBasicMaterial({ color: 0xcdf3ff, transparent: true, opacity: 0.9 });
      for (const [ox, oy, oz] of [[0.26, 0.12, 0], [-0.26, -0.1, 0.08], [0.08, 0.26, -0.1], [-0.1, -0.26, -0.06]]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), satMat); s.position.set(ox, oy, oz); mesh.add(s);
      }
    }
    this.projectiles.push({ mesh, vel: dir.clone().multiplyScalar(speed), dmg, life: opts.life || 1.6, friendly: true, homing: opts.homing || null, split: opts.split || 0, gravity: opts.gravity || 0, size: 1.35 });
  }
  attack(enemies) {
    const p = this.player, def = this.def;
    if (this.atkCd > 0) return;
    if (!p.spendTrion(def.cost)) { audio.hurt(); return; }
    if (this.comboWindow <= 0) this.comboStage = 0;
    const stage = this.comboStage; this.comboStage = (this.comboStage + 1) % 3; this.comboWindow = 0.9;
    const mult = COMBO_MULT[stage];
    p.attackPose = 1; p.attackSide = stage === 1 ? -1 : 1;
    // strong aim assist: face the locked-on (or nearest) enemy; melee lunges a step toward it
    const assist = this.assistTarget(enemies, def.kind === 'shot' ? 34 : 18);
    if (assist) this.faceTarget(assist);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    if (assist && def.kind !== 'shot') {
      const range0 = def.id === 'kogetsu' ? 4.4 : def.id === 'raygust' ? 4.0 : 3.6;
      if (assist.d > range0 + assist.e.radius && assist.d < 10) {
        const to = assist.e.pos.clone().sub(p.pos); to.y = 0; to.normalize();
        p.vel.x += to.x * 13; p.vel.z += to.z * 13;
      }
    }
    if (def.kind === 'shot') {
      this.atkCd = 0.34;
      // Asteroid: one cube that visibly splits into a fan of bullets (stage3 = wider)
      const n = stage === 2 ? 7 : 5;
      this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.8)), dir, 30, 0, { life: 0.14, split: n, splitDmg: 7 * mult, cluster: true });
      audio.shoot();
    } else {
      const range = def.id === 'kogetsu' ? 4.4 : def.id === 'raygust' ? 4.0 : 3.6;
      const base = def.id === 'scorpion' ? 8 : def.id === 'raygust' ? 13 : 12;
      this.atkCd = def.id === 'scorpion' ? 0.24 : 0.4;
      if (def.id === 'scorpion' && stage === 2) { // third stage: blade erupts from the leg — low sweep
        this.effects.slashArc(p.pos.clone().setY(p.pos.y + 0.5), new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)), def.color, range);
      } else this.effects.slashArc(origin, dir, def.color, range);
      audio.slash();
      this.melees.push({ pos: p.pos.clone(), dir, range, dmg: base * mult, arc: 1.55, life: 0.12, color: def.color, kb: stage === 2 ? 9 : 4 });
      if (stage === 2) this.effects.addHitstop(0.045);
    }
  }
  skill(enemies) {
    const p = this.player, def = this.def;
    if (this.skillCd > 0 || !p.spendTrion(18)) return;
    this.skillCd = this.skillCdMax; const sk = this.assistTarget(enemies, 34); if (sk) this.faceTarget(sk);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    p.attackPose = 1; p.attackSide = 1;
    if (def.id === 'asteroid') { // Hound: homing volley
      const target = enemies.filter(e => e.alive).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0] || null;
      for (let i = 0; i < 8; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * .5; d.y += 0.25 + Math.random() * .3; d.z += (Math.random() - .5) * .5; this.spawnCube(origin, d.normalize(), 20, 9, { life: 2.4, homing: target, color: 0xffd94d }); }
      audio.shoot();
    } else if (def.id === 'kogetsu') { // Senkuu: extended long slash
      this.effects.slashArc(origin, dir, 0xfff3b0, 8.5); audio.slash();
      this.melees.push({ pos: p.pos.clone(), dir, range: 9, dmg: 30, arc: 0.75, life: 0.12, color: 0xffe97a, kb: 12 });
      this.effects.addHitstop(0.07); this.effects.addShake(0.18);
    } else if (def.id === 'scorpion') { // dashing double strike (air combo friendly)
      p.vel.x += Math.sin(p.yaw) * 17; p.vel.z += Math.cos(p.yaw) * 17; if (!p.onGround) p.vel.y = Math.max(p.vel.y, 2);
      this.effects.afterimage(p.group, 0x7dffb0); audio.dash();
      this.melees.push({ pos: p.pos.clone(), dir, range: 3.4, dmg: 17, arc: 1.5, life: 0.14, color: 0x7dffb0, kb: 6 });
    } else { // Raygust Thruster: forward burst + wide slash
      p.vel.x += Math.sin(p.yaw) * 21; p.vel.z += Math.cos(p.yaw) * 21;
      this.effects.burst(origin, 0xff9a5c, 14, 4, 0.4, 0); audio.explosion();
      this.melees.push({ pos: p.pos.clone(), dir, range: 3.8, dmg: 24, arc: 1.5, life: 0.12, color: 0xff9a5c, kb: 13 });
      this.effects.addShake(0.2);
    }
    this.game.ui.updateSkillIcons(this);
  }
  burst(enemies) {
    const p = this.player;
    if (p.burst < 100) return;
    p.burst = 0;
    this.effects.cutin('FULL ATTACK — ' + this.def.name.toUpperCase());
    this.effects.flash(0.8); this.effects.addSlowmo(0.55); this.effects.addShake(0.5);
    audio.explosion(); audio.bailout();
    const origin = p.pos.clone().setY(p.pos.y + 1.4), dir = this.aimDir(enemies);
    // Meteor of split cubes + radial slash waves
    for (let i = 0; i < 26; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * 1.1; d.y += (Math.random() - .3) * .7; d.z += (Math.random() - .5) * 1.1; this.spawnCube(origin, d.normalize(), 26 + Math.random() * 10, 11, { life: 1.8, color: 0xffe97a }); }
    this.melees.push({ pos: p.pos.clone(), dir, range: 8, dmg: 55, arc: Math.PI, life: 0.2, color: 0xffe97a, kb: 16 });
    this.effects.ring(p.pos, 0xffe97a, 8); this.effects.burst(origin, 0xffe97a, 42, 8, 0.9, 0);
  }
  setShield(on) {
    const p = this.player; p.shielding = on && p.trion > 0.5;
    this.shieldGroup.visible = p.shielding;
    if (p.shielding) {
      this.shieldGroup.position.set(p.pos.x, p.pos.y + 1.1, p.pos.z);
      this.shieldGroup.rotation.y = p.yaw;
      const pulse = 1 + Math.sin(performance.now() / 90) * 0.045; // breathing pulse so it reads as "active"
      this.shieldWall.scale.setScalar(pulse);
      this.shieldWall.userData.wire.scale.setScalar(pulse);
      this.shieldWall.material.opacity = 0.38 + Math.sin(performance.now() / 90) * 0.1;
    }
  }
  clearField() { // used by direct retry: remove all live projectiles/melees and reset state
    for (const pr of this.projectiles) this.scene.remove(pr.mesh);
    this.projectiles = []; this.melees = [];
    this.atkCd = 0; this.skillCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.current = 0; this.refreshWeapon(); this.setShield(false);
  }
  update(dt, enemies) {
    if (this.atkCd > 0) this.atkCd -= dt;
    if (this.skillCd > 0) this.skillCd -= dt;
    if (this.comboWindow > 0) { this.comboWindow -= dt; if (this.comboWindow <= 0) this.comboStage = 0; }
    // Shield drains Trion while held (5/s) — visible cost + feedback, and it
    // drops automatically when Trion runs out.
    if (this.player.shielding) {
      this.player.trion = Math.max(0, this.player.trion - dt * 5);
      if (this.player.trion <= 0) this.player.shielding = false;
      this.setShield(this.player.shielding);
    }
    // split handling + projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i]; pr.life -= dt;
      if (pr.split && pr.life <= 0) {
        for (let s = 0; s < pr.split; s++) {
          const d = pr.vel.clone().normalize(); const a = (s - (pr.split - 1) / 2) * 0.09;
          const nd = new THREE.Vector3(d.x * Math.cos(a) - d.z * Math.sin(a), d.y + (Math.random() - .5) * .04, d.x * Math.sin(a) + d.z * Math.cos(a));
          this.spawnCube(pr.mesh.position, nd.normalize(), 34, pr.splitDmg || 7, { life: 1.5 });
        }
        this.effects.burst(pr.mesh.position, 0x9fe8ff, 6, 2, 0.3, 0);
      }
      if (pr.life <= 0 || pr.mesh.position.y < 0) { this.scene.remove(pr.mesh); this.projectiles.splice(i, 1); continue; }
      if (pr.homing && pr.homing.alive) { const want = pr.homing.pos.clone().setY(pr.homing.pos.y + pr.homing.aimHeight).sub(pr.mesh.position).normalize().multiplyScalar(pr.vel.length()); pr.vel.lerp(want, dt * 4.2); }
      pr.vel.y -= pr.gravity * dt;
      pr.mesh.position.addScaledVector(pr.vel, dt);
      pr.mesh.rotation.x += dt * 5; pr.mesh.rotation.y += dt * 7;
      this.effects.trail(pr.mesh.position, 0x3fb9ff);
      for (const e of enemies) {
        if (!e.alive) continue;
        if (pr.mesh.position.distanceTo(e.pos.clone().setY(e.pos.y + e.aimHeight)) < e.radius + 0.95) {
          e.takeDamage(pr.dmg, pr.vel.clone().normalize(), this.game);
          this.scene.remove(pr.mesh); this.projectiles.splice(i, 1); break;
        }
      }
    }
    // melee arcs
    for (let i = this.melees.length - 1; i >= 0; i--) {
      const m = this.melees[i]; m.life -= dt;
      for (const e of enemies) {
        if (!e.alive || m['hit_' + e.id]) continue;
        const to = e.pos.clone().sub(m.pos); to.y = 0; const dist = to.length();
        if (dist < m.range + e.radius) {
          const ang = Math.acos(THREE.MathUtils.clamp(to.normalize().dot(new THREE.Vector3(m.dir.x, 0, m.dir.z).normalize()), -1, 1));
          if (ang < m.arc || m.arc >= Math.PI) { m['hit_' + e.id] = 1; e.takeDamage(m.dmg, m.dir, this.game, m.kb); }
        }
      }
      if (m.life <= 0) this.melees.splice(i, 1);
    }
  }
}
