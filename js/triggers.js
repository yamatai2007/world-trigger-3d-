// triggers.js — Canon 8-slot loadout (main x4 + sub x4, see save.js):
// the 4 HUD slots are the loadout's MAIN side; sub triggers are passive /
// utility (shield gate, grasshopper gate, bagworm cloak, senku passive).
// Shooter patterns (Asteroid split / Hound homing / Viper curved), blade
// combos, per-trigger skills, and Burst (Full Attack) resolved here.
// All damage uses the round-9 hurtbox tests.
import * as THREE from 'three';
import { audio } from './audio.js?v=11';
import { MAIN_TRIGGERS, defaultLoadout, mainDef } from './save.js?v=11';

// Back-compat export: the main-pool catalog (ui.js used to import this).
export const TRIGGERS = MAIN_TRIGGERS;
const COMBO_MULT = [1, 1.15, 1.5]; // normal attack stages 1/2/3

export class TriggerSystem {
  constructor(scene, player, effects, game) {
    this.scene = scene; this.player = player; this.effects = effects; this.game = game;
    this.loadout = (game && game.loadout) || defaultLoadout();
    this.current = this.firstSlot(); // index into loadout.main (never a null slot)
    this.atkCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.skillCd = 0; this.skillCdMax = 6; this.projectiles = []; this.melees = [];
    this.bagwormT = 0; this.bagwormCd = 0; // cloak active time / cooldown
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
    this.shieldDomeMat = dome.material; // round-9: Raygust shield-form recolors wall+wire+dome together
    this.shieldGroup.add(this.shieldWall, wire, dome);
    this.shieldGroup.visible = false;
    scene.add(this.shieldGroup);
    this.shieldMesh = this.shieldGroup; // legacy alias
  }
  // ---- loadout ----
  firstSlot() { const i = this.loadout.main.findIndex(id => !!id); return i >= 0 ? i : 0; }
  get def() { return mainDef(this.loadout.main[this.current]) || MAIN_TRIGGERS[0]; }
  hasSub(id) { return this.loadout.sub.includes(id); }
  setLoadout(lo) {
    this.loadout = lo;
    if (!this.loadout.main[this.current]) this.current = this.firstSlot();
    this.comboStage = 0;
    if (this.bagwormT > 0 && !this.hasSub('bagworm')) this.endBagworm();
    this.refreshWeapon();
  }
  buildWeaponMeshes() {
    const p = this.player;
    // Round-11: on the GLB rig the weapons mount on the model's
    // weaponMount node (child of armR2, sitting in the hand, grip axis
    // along the forearm) with no offset; the procedural arm takes the
    // mesh at its hand point (0, -0.58, 0.08) as before.
    const mount = p.model.weaponMount || null;
    const mk = (build) => { const grp = new THREE.Group(); build(grp); grp.visible = false; if (mount) mount.add(grp); else { p.model.armR.add(grp); grp.position.set(0, -0.58, 0.08); } return grp; };
    const basic = (c, o = .8) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o });
    const cubeCluster = (center, sat, s = 1) => (g => {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.26 * s, 0.26 * s, 0.26 * s), basic(center, .92)); g.add(c);
      for (const [ox, oy] of [[0.24, 0.1], [-0.24, 0.1], [0.1, -0.24], [-0.1, 0.26]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.13 * s, 0.13 * s, 0.13 * s), basic(sat, .9)); m.position.set(ox * s, oy * s, 0); g.add(m); }
    });
    this.weapons = {
      // Asteroid in hand = a small CLUSTER of glowing cubes (center + 4 satellites)
      asteroid: mk(cubeCluster(0x9fe8ff, 0xcdf3ff)),
      // Hound in hand = the same cube grammar in pale violet-white
      hound: mk(cubeCluster(0xd8c8ff, 0xf2ebff)),
      // Viper in hand = mint-tinted cube cluster, slightly slimmer
      viper: mk(cubeCluster(0x7dffce, 0xd2ffe9, 0.9)),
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
  refreshWeapon() {
    const id = this.def.id;
    for (const k in this.weapons) this.weapons[k].visible = id === k;
    // Senku (sub option): Kogetsu's blade visibly lengthens while equipped.
    if (this.weapons.kogetsu) this.weapons.kogetsu.scale.set(1, this.hasSub('senku') ? 1.45 : 1, 1);
  }
  switchTo(i) {
    if (i < 0 || i > 3) return;
    if (!this.loadout.main[i]) { this.game.ui?.centerMsg('空きスロット', 600); return; }
    if (i === this.current) return;
    this.current = i; this.comboStage = 0; this.refreshWeapon(); audio.switchTrig();
    this.game.ui?.centerMsg(this.def.name, 650);
  }
  cycle() { for (let k = 1; k <= 4; k++) { const i = (this.current + k) % 4; if (this.loadout.main[i]) { this.switchTo(i); return; } } }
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
    // Viper curve: a horizontal side vector + how long the bend applies.
    let sideVec = null;
    if (opts.curve) { const d = dir.clone(); d.y = 0; if (d.lengthSq() < 0.01) d.set(0, 0, 1); d.normalize(); sideVec = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(opts.curveSign || 1); }
    this.projectiles.push({
      mesh, vel: dir.clone().multiplyScalar(speed), speed, dmg, life: opts.life || 1.6, friendly: true,
      homing: opts.homing || null, turnRate: opts.turnRate || 4.2,
      split: opts.split || 0, gravity: opts.gravity || 0, size: 1.35,
      color: opts.color || 0x9fe8ff, splitDmg: opts.splitDmg || 0,
      sideVec, curveT: opts.curve || 0, curveStrength: opts.curveStrength || 0,
    });
  }
  // Asteroid carrier detonation: the cluster bursts into its fan of
  // bullets (used on fuse expiry AND on contact — see the hit test).
  splitCarrier(pr) {
    for (let s = 0; s < pr.split; s++) {
      const d = pr.vel.clone().normalize(); const a = (s - (pr.split - 1) / 2) * 0.09;
      const nd = new THREE.Vector3(d.x * Math.cos(a) - d.z * Math.sin(a), d.y + (Math.random() - .5) * .04, d.x * Math.sin(a) + d.z * Math.cos(a));
      this.spawnCube(pr.mesh.position, nd.normalize(), 34, pr.splitDmg || 7, { life: 1.5, color: pr.color });
    }
    this.effects.burst(pr.mesh.position, 0x9fe8ff, 6, 2, 0.3, 0);
  }
  // Kogetsu slash wave (round-9; Senku-flavored): a flat glowing crescent
  // that TRAVELS forward, piercing — each enemy is hit at most once by a
  // given wave (own registry), tested against hurtboxes. Senku (round-10)
  // boosts speed / reach via opts.
  spawnSlashWave(pos, dir, dmg, color = 0xffe97a, scale = 1, opts = {}) {
    const geo = new THREE.TorusGeometry(1.05 * scale, 0.13 * scale, 6, 22, Math.PI * 0.85);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    mesh.position.copy(pos); mesh.lookAt(pos.clone().add(dir)); mesh.rotateX(Math.PI / 2.4);
    this.scene.add(mesh);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(1.12 * scale, 0.3 * scale, 6, 22, Math.PI * 0.85), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4 }));
    glow.position.copy(pos); glow.lookAt(pos.clone().add(dir)); glow.rotateX(Math.PI / 2.4);
    this.scene.add(glow);
    const flat = dir.clone(); flat.y = 0; if (flat.lengthSq() < 0.01) flat.set(0, 0, 1); flat.normalize();
    this.projectiles.push({ mesh, glowMesh: glow, vel: flat.multiplyScalar(opts.speed || 15), dmg, life: opts.life || 0.4, friendly: true, wave: true, hitSet: new Set(), color });
  }
  // ---- Bagworm (sub): 4s radar cloak, 12s cooldown. Attacking drops it. ----
  toggleBagworm() {
    if (!this.hasSub('bagworm')) return;
    if (this.bagwormT > 0) { this.endBagworm(); return; }
    if (this.bagwormCd > 0) { this.game.ui?.centerMsg('バグワーム再使用まで ' + Math.ceil(this.bagwormCd) + '秒', 700); return; }
    if (!this.player.spendTrion(10)) return;
    this.bagwormT = 4; this.bagwormCd = 12;
    this.player.setCloak(true);
    audio.switchTrig();
    this.game.ui?.centerMsg('バグワーム', 700);
  }
  endBagworm() {
    if (this.bagwormT <= 0) return;
    this.bagwormT = 0;
    this.player.setCloak(false);
  }
  attack(enemies) {
    const p = this.player, def = this.def;
    if (this.atkCd > 0) return;
    if (!p.spendTrion(def.cost)) { audio.hurt(); return; }
    if (this.bagwormT > 0) this.endBagworm(); // firing reveals the user (canon radar logic)
    if (this.comboWindow <= 0) this.comboStage = 0;
    const stage = this.comboStage; this.comboStage = (this.comboStage + 1) % 3; this.comboWindow = 0.9;
    const mult = COMBO_MULT[stage];
    p.attackPose = 1; p.attackSide = stage === 1 ? -1 : 1;
    p.attackT = 0; p.attackDur = def.id === 'scorpion' ? 0.22 : 0.34; // anticipation clock (round-9 anim; Scorpion is faster)
    // strong aim assist: face the locked-on (or nearest) enemy; melee lunges a step toward it
    const assist = this.assistTarget(enemies, def.kind === 'shot' ? 34 : 18);
    if (assist) this.faceTarget(assist);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    const senku = this.hasSub('senku');
    if (assist && def.kind !== 'shot') {
      const range0 = def.id === 'kogetsu' ? (senku ? 6.4 : 4.4) : def.id === 'raygust' ? 4.0 : 3.6;
      if (assist.d > range0 + assist.e.hurtR && assist.d < 10) {
        const to = assist.e.pos.clone().sub(p.pos); to.y = 0; to.normalize();
        p.vel.x += to.x * 13; p.vel.z += to.z * 13;
      }
    }
    if (def.id === 'asteroid') {
      this.atkCd = 0.34;
      // Asteroid: one cube that visibly splits into a fan of bullets (stage3 = wider)
      const n = stage === 2 ? 7 : 5;
      this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.8)), dir, 30, 0, { life: 0.14, split: n, splitDmg: 7 * mult, cluster: true });
      audio.shoot('asteroid');
    } else if (def.id === 'hound') {
      this.atkCd = 0.52;
      // Hound: cubes lob up/forward, then STEER onto the target (canon:
      // tracking Asteroid variant). Lower per-cube damage, higher cost.
      // No assist target in range -> acquire the nearest enemy within 60m.
      const target = assist ? assist.e : (this.nearest(enemies, 60)?.e || null);
      for (let i = 0; i < 6; i++) {
        const d = dir.clone(); d.y += 0.55;
        const a = (i - 2.5) * 0.07, ca = Math.cos(a), sa = Math.sin(a);
        const nd = new THREE.Vector3(d.x * ca - d.z * sa, d.y, d.x * sa + d.z * ca).normalize();
        this.spawnCube(origin, nd, 16, 5 * mult, { life: 2.8, homing: target, turnRate: 5.5, color: 0xd8c8ff });
      }
      audio.shoot('hound');
    } else if (def.id === 'viper') {
      this.atkCd = 0.38;
      // Viper: cubes bend sideways for the first 0.5s (alternating), then
      // fly straight — shoots around cover (canon: preset trajectory).
      for (let i = 0; i < 5; i++) {
        const sign = i === 2 ? 0.25 : (i % 2 === 0 ? 1 : -1);
        const d = dir.clone(); d.x += (i - 2) * 0.03; d.z += (i - 2) * 0.02; d.normalize();
        this.spawnCube(origin, d, 31, 6 * mult, { life: 1.6, color: 0x7dffce, curve: sign === 0.25 ? 0.25 : 0.5, curveSign: sign < 0 ? -1 : 1, curveStrength: 16 * Math.abs(sign) });
      }
      audio.shoot('viper');
    } else {
      const range = def.id === 'kogetsu' ? (senku ? 6.4 : 4.4) : def.id === 'raygust' ? 4.0 : 3.6;
      const base = def.id === 'scorpion' ? 8 : def.id === 'raygust' ? 13 : 12;
      this.atkCd = def.id === 'scorpion' ? 0.24 : 0.4;
      // Per-weapon slash language (round-9, anime): Kogetsu = long golden
      // arc whose bright core LINGERS; Scorpion = much thinner, faster
      // arcs; its 3rd-stage leg blade gets a low arc + speed lines;
      // Kogetsu's 3rd stage releases a traveling slash wave (Senku).
      const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      let bandLow = 0.25, bandHigh = 2.15;
      if (def.id === 'scorpion' && stage === 2) { // blade erupts from the leg — low sweep
        this.effects.slashArc(p.pos.clone().setY(p.pos.y + 0.5), fwd, def.color, range, { thin: 0.5, linger: 0.6 });
        this.effects.speedLines(p.pos.clone().setY(p.pos.y + 0.6), fwd, 0xd8ffe9, 5);
        bandLow = 0; bandHigh = 1.3; // the leg sweep only connects low
      } else if (def.id === 'kogetsu') {
        this.effects.slashArc(origin, dir, def.color, range, { linger: 1.7, core: 0xfffbe8 });
        if (stage === 2) this.spawnSlashWave(origin, dir, base * 0.8 * (senku ? 1.15 : 1), 0xffe97a, senku ? 1.25 : 1, senku ? { speed: 23, life: 0.55 } : {});
      } else if (def.id === 'scorpion') {
        this.effects.slashArc(origin, dir, def.color, range, { thin: 0.5, linger: 0.6 });
      } else this.effects.slashArc(origin, dir, def.color, range);
      audio.slash(def.id);
      // Melee hit test (round-9): per-swing registry (in update) + 120°
      // facing arc (half-angle PI/3) + hurtbox cylinder — was a 178° arc
      // with a generic radius and no vertical check （ガバガバ）.
      this.melees.push({ pos: p.pos.clone(), dir, range, dmg: base * mult, arc: Math.PI / 3, life: 0.12, color: def.color, kb: stage === 2 ? 9 : 4, bandLow, bandHigh });
      if (stage === 2) this.effects.addHitstop(0.045);
    }
  }
  skill(enemies) {
    const p = this.player, def = this.def;
    if (this.skillCd > 0 || !p.spendTrion(18)) return;
    this.skillCd = this.skillCdMax; const sk = this.assistTarget(enemies, 34); if (sk) this.faceTarget(sk);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    p.attackPose = 1; p.attackSide = 1; p.attackT = 0; p.attackDur = 0.4;
    if (def.id === 'asteroid') { // Split barrage: three splitting carriers + a direct fan
      for (let i = 0; i < 3; i++) { const d = dir.clone(); d.x += (i - 1) * 0.2; d.y += 0.1; this.spawnCube(origin, d.normalize(), 28, 0, { life: 0.16, split: 6, splitDmg: 8, cluster: true }); }
      for (let i = 0; i < 10; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * .7; d.y += (Math.random() - .3) * .4; d.z += (Math.random() - .5) * .7; this.spawnCube(origin, d.normalize(), 30, 6, { life: 1.5 }); }
      audio.shoot('asteroid');
    } else if (def.id === 'hound') { // Homing swarm: a dozen steering cubes
      const target = sk ? sk.e : (this.nearest(enemies, 60)?.e || null);
      for (let i = 0; i < 12; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * .6; d.y += 0.35 + Math.random() * .35; d.z += (Math.random() - .5) * .6; this.spawnCube(origin, d.normalize(), 18, 7, { life: 3, homing: target, turnRate: 6, color: 0xd8c8ff }); }
      audio.shoot('hound');
    } else if (def.id === 'viper') { // Spiral barrage: strong alternating bends
      for (let i = 0; i < 14; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const d = dir.clone(); d.x += (Math.random() - .5) * .25; d.y += (Math.random() - .2) * .3; d.z += (Math.random() - .5) * .25;
        this.spawnCube(origin, d.normalize(), 30, 6, { life: 1.8, color: 0x7dffce, curve: 0.55, curveSign: sign, curveStrength: 22 });
      }
      audio.shoot('viper');
    } else if (def.id === 'kogetsu') { // Senkuu: extended long slash
      const senku = this.hasSub('senku');
      const range = senku ? 11 : 8.5;
      this.effects.slashArc(origin, dir, 0xfff3b0, range); audio.slash('kogetsu');
      this.melees.push({ pos: p.pos.clone(), dir, range: range + 0.5, dmg: senku ? 34 : 30, arc: 0.75, life: 0.12, color: 0xffe97a, kb: 12 });
      this.effects.addHitstop(0.07); this.effects.addShake(0.18);
    } else if (def.id === 'scorpion') { // dashing double strike (air combo friendly)
      p.vel.x += Math.sin(p.yaw) * 17; p.vel.z += Math.cos(p.yaw) * 17; if (!p.onGround) p.vel.y = Math.max(p.vel.y, 2);
      this.effects.afterimage(p.group, 0x7dffb0); audio.dash();
      this.melees.push({ pos: p.pos.clone(), dir, range: 3.4, dmg: 17, arc: Math.PI / 3, life: 0.14, color: 0x7dffb0, kb: 6 });
    } else { // Raygust Thruster: forward burst + wide slash
      p.vel.x += Math.sin(p.yaw) * 21; p.vel.z += Math.cos(p.yaw) * 21;
      this.effects.burst(origin, 0xff9a5c, 14, 4, 0.4, 0); audio.explosion();
      this.melees.push({ pos: p.pos.clone(), dir, range: 3.8, dmg: 24, arc: Math.PI / 3, life: 0.12, color: 0xff9a5c, kb: 13 });
      this.effects.addShake(0.2);
    }
    this.game.ui?.updateSkillIcons(this);
  }
  burst(enemies) {
    const p = this.player, def = this.def;
    if (p.burst < 100) return;
    p.burst = 0;
    if (this.bagwormT > 0) this.endBagworm();
    this.effects.cutin('FULL ATTACK — ' + def.name.toUpperCase());
    this.effects.flash(0.8); this.effects.addSlowmo(0.55); this.effects.addShake(0.5);
    audio.explosion(); audio.bailout();
    p.attackT = 0; p.attackDur = 0.45; p.attackSide = 1;
    const origin = p.pos.clone().setY(p.pos.y + 1.4), dir = this.aimDir(enemies);
    const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    // FULL ATTACK is the GRAND VERSION OF THE EQUIPPED TRIGGER
    // (round-9; hound/viper added round-10) — follows the active MAIN
    // trigger; sub triggers (bagworm/senku) have no burst of their own.
    if (def.id === 'asteroid') { // Cube barrage: a dense volley + splitting carriers
      for (let i = 0; i < 30; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * 1.0; d.y += (Math.random() - .3) * .6; d.z += (Math.random() - .5) * 1.0; this.spawnCube(origin, d.normalize(), 27 + Math.random() * 9, 9, { life: 1.7, color: 0xffe97a }); }
      for (let i = 0; i < 3; i++) { const d = dir.clone(); d.x += (i - 1) * 0.22; d.y += 0.12; this.spawnCube(origin, d.normalize(), 28, 0, { life: 0.16, split: 6, splitDmg: 8, cluster: true, color: 0xffe97a }); }
      this.effects.ring(p.pos, 0xffe97a, 8);
    } else if (def.id === 'hound') { // Homing swarm FULL: two dozen steering cubes
      const sk = this.assistTarget(enemies, 40);
      const target = sk ? sk.e : (this.nearest(enemies, 60)?.e || null);
      for (let i = 0; i < 24; i++) { const d = dir.clone(); d.x += (Math.random() - .5) * 1.1; d.y += 0.3 + Math.random() * .6; d.z += (Math.random() - .5) * 1.1; this.spawnCube(origin, d.normalize(), 19, 7, { life: 3.2, homing: target, turnRate: 6, color: 0xe6daff }); }
      this.effects.ring(p.pos, 0xd8c8ff, 8);
      audio.shoot('hound');
    } else if (def.id === 'viper') { // Spiral FULL: a double helix of bending cubes
      for (let i = 0; i < 26; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const d = dir.clone(); d.x += (Math.random() - .5) * .5; d.y += (Math.random() - .25) * .45; d.z += (Math.random() - .5) * .5;
        this.spawnCube(origin, d.normalize(), 30, 7, { life: 1.9, color: 0x7dffce, curve: 0.6, curveSign: sign, curveStrength: 26 });
      }
      this.effects.ring(p.pos, 0x7dffce, 8);
      audio.shoot('viper');
    } else if (def.id === 'kogetsu') { // Giant Senku: one huge traveling slash wave + a close radial cut
      const senku = this.hasSub('senku');
      this.spawnSlashWave(origin, dir, 46, 0xffe97a, 2.6, senku ? { speed: 26, life: 0.6 } : {});
      this.effects.slashArc(origin, dir, 0xffe97a, 9, { linger: 2, core: 0xfffbe8 });
      this.melees.push({ pos: p.pos.clone(), dir, range: 5, dmg: 30, arc: Math.PI, life: 0.2, color: 0xffe97a, kb: 16 });
      this.effects.addHitstop(0.09);
    } else if (def.id === 'scorpion') { // Thousand-sting fan: five thin arcs + strikes fanned across the front
      for (const a of [-0.52, -0.26, 0, 0.26, 0.52]) {
        const d = new THREE.Vector3(fwd.x * Math.cos(a) - fwd.z * Math.sin(a), 0, fwd.x * Math.sin(a) + fwd.z * Math.cos(a));
        this.effects.slashArc(origin, d, 0x7dffb0, 4.6, { thin: 0.5, linger: 0.8 });
        this.melees.push({ pos: p.pos.clone(), dir: d, range: 4.2, dmg: 16, arc: Math.PI / 3, life: 0.14, color: 0x7dffb0, kb: 6 });
      }
      this.effects.speedLines(origin, fwd, 0xd8ffe9, 8);
      this.effects.afterimage(p.group, 0x7dffb0);
    } else { // Raygust Thruster FULL: jet charge + huge orange arc + shield-form flash
      p.vel.x += fwd.x * 24; p.vel.z += fwd.z * 24; p.iframes = Math.max(p.iframes, 0.35);
      this.effects.slashArc(origin, dir, 0xff9a5c, 6, { linger: 1.4, core: 0xffe3c2 });
      this.melees.push({ pos: p.pos.clone(), dir, range: 5, dmg: 42, arc: Math.PI / 2.2, life: 0.18, color: 0xff9a5c, kb: 17 });
      this.effects.burst(origin, 0xff9a5c, 30, 7, 0.8, 0); this.effects.ring(p.pos, 0xff9a5c, 6);
    }
    this.effects.burst(origin, 0xffe97a, 20, 8, 0.9, 0);
  }
  setShield(on) {
    const p = this.player;
    // Shield is a SUB trigger now: without it in the loadout the shield
    // button does nothing at all.
    if (!this.hasSub('shield')) { p.shielding = false; this.shieldGroup.visible = false; return; }
    p.shielding = on && p.trion > 0.5;
    this.shieldGroup.visible = p.shielding;
    if (p.shielding) {
      // Raygust as the ACTIVE MAIN trigger -> the shield IS Raygust's
      // shield form (round-9): orange hex plates (its guard-plate colors)
      // with a green dome — canon shield-mode reads green, the plate
      // form reads Raygust orange.
      const ray = this.def.id === 'raygust';
      this.shieldWall.material.color.setHex(ray ? 0xffc38a : 0xa9f2c6);
      this.shieldWall.userData.wire.material.color.setHex(ray ? 0xffe3c2 : 0xeafff0);
      this.shieldDomeMat.color.setHex(ray ? 0xa8e063 : 0x8ff7b6);
      this.shieldGroup.position.set(p.pos.x, p.pos.y + 1.1, p.pos.z);
      this.shieldGroup.rotation.y = p.yaw;
      const pulse = 1 + Math.sin(performance.now() / 90) * 0.045; // breathing pulse so it reads as "active"
      this.shieldWall.scale.setScalar(pulse);
      this.shieldWall.userData.wire.scale.setScalar(pulse);
      this.shieldWall.material.opacity = 0.38 + Math.sin(performance.now() / 90) * 0.1;
    }
  }
  clearField() { // used by direct retry: remove all live projectiles/melees and reset state
    for (const pr of this.projectiles) { this.scene.remove(pr.mesh); if (pr.glowMesh) this.scene.remove(pr.glowMesh); }
    this.projectiles = []; this.melees = [];
    this.atkCd = 0; this.skillCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.endBagworm(); this.bagwormCd = 0;
    this.current = this.firstSlot(); this.refreshWeapon(); this.setShield(false);
  }
  update(dt, enemies) {
    if (this.atkCd > 0) this.atkCd -= dt;
    if (this.skillCd > 0) this.skillCd -= dt;
    if (this.comboWindow > 0) { this.comboWindow -= dt; if (this.comboWindow <= 0) this.comboStage = 0; }
    // Bagworm timers + the game-level flag enemies read to lose track.
    if (this.bagwormCd > 0) this.bagwormCd -= dt;
    if (this.bagwormT > 0) { this.bagwormT -= dt; if (this.bagwormT <= 0) this.endBagworm(); }
    this.game.bagwormActive = this.bagwormT > 0;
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
      if (pr.split && pr.life <= 0) this.splitCarrier(pr);
      if (pr.life <= 0 || pr.mesh.position.y < 0) { this.scene.remove(pr.mesh); if (pr.glowMesh) this.scene.remove(pr.glowMesh); this.projectiles.splice(i, 1); continue; }
      // Homing (Hound): steer toward the target; if it died mid-flight,
      // re-acquire the nearest living enemy so the volley isn't wasted.
      if (pr.homing && !pr.homing.alive) {
        let best = null, bd = 34;
        for (const e of enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(pr.mesh.position); if (d < bd) { bd = d; best = e; } }
        pr.homing = best;
      }
      if (pr.homing && pr.homing.alive) { const want = pr.homing.pos.clone().setY(pr.homing.pos.y + pr.homing.aimHeight).sub(pr.mesh.position).normalize().multiplyScalar(pr.vel.length()); pr.vel.lerp(want, Math.min(1, dt * (pr.turnRate || 4.2))); }
      // Viper curve: lateral bend force while curveT lasts, then straight
      // (velocity renormalized so the bend curves the path, not the speed).
      if (pr.curveT > 0 && pr.sideVec) { pr.vel.addScaledVector(pr.sideVec, pr.curveStrength * dt); pr.curveT -= dt; pr.vel.setLength(pr.speed); }
      pr.vel.y -= pr.gravity * dt;
      pr.mesh.position.addScaledVector(pr.vel, dt);
      if (pr.glowMesh) { pr.glowMesh.position.copy(pr.mesh.position); pr.mesh.material.opacity = Math.max(0, pr.life / 0.4) * 0.95; pr.glowMesh.material.opacity = Math.max(0, pr.life / 0.4) * 0.4; }
      else { pr.mesh.rotation.x += dt * 5; pr.mesh.rotation.y += dt * 7; }
      this.effects.trail(pr.mesh.position, pr.color || 0x3fb9ff); // cube trail in the shot's own color (Asteroid splits read as glowing cube streams)
      // Hit test vs the explicit hurtbox cylinder (round-9): horizontal
      // distance <= hurtR + projR(0.3) AND y inside [base, base+height]
      // (padded by projR). Replaces the old sphere-vs-aimHeight test with
      // its generic radius — the core of the ガバガバ complaint.
      for (const e of enemies) {
        if (!e.alive) continue;
        if (pr.wave && pr.hitSet.has(e.id)) continue;
        const dx = pr.mesh.position.x - e.pos.x, dz = pr.mesh.position.z - e.pos.z;
        const rr = e.hurtR + (pr.wave ? 0.6 : 0.3);
        if (dx * dx + dz * dz > rr * rr) continue;
        const py = pr.mesh.position.y, eBase = e.pos.y + e.hurtBaseY - 0.3, eTop = eBase + e.hurtH + 0.6;
        if (py < eBase || py > eTop) continue;
        // Asteroid carrier (dmg 0, split pending): on CONTACT it bursts
        // into its fan right there — previously the generic hit test
        // consumed it for 0 damage, so a point-blank enemy (inside the
        // split distance) made every volley silently vanish.
        if (pr.split) { this.splitCarrier(pr); this.scene.remove(pr.mesh); if (pr.glowMesh) this.scene.remove(pr.glowMesh); this.projectiles.splice(i, 1); break; }
        e.takeDamage(pr.dmg, pr.vel.clone().normalize(), this.game, pr.wave ? 8 : 4);
        this.effects.burst(pr.mesh.position, 0xcdf3ff, 5, 2.5, 0.3, 0); // small cube burst on impact
        if (pr.wave) { pr.hitSet.add(e.id); continue; } // waves pierce; cubes are consumed
        this.scene.remove(pr.mesh); this.projectiles.splice(i, 1); break;
      }
    }
    // Raygust Thruster (round-9): dashing with Raygust equipped vents a
    // glowing thruster trail behind the player.
    if (this.def.id === 'raygust' && this.player.dashTime > 0) {
      const bp = this.player.pos.clone().setY(this.player.pos.y + 0.9);
      this.effects.trail(bp, 0xff9a5c);
      this.effects.burst(bp, 0xffb37a, 1, 0.8, 0.25, 0);
    }
    // melee arcs — hit test (round-9): per-swing registry (each swing hits
    // each enemy at most once) + horizontal range vs hurtR + vertical
    // overlap with the hurtbox + facing arc (m.arc half-angle; PI = radial).
    for (let i = this.melees.length - 1; i >= 0; i--) {
      const m = this.melees[i]; m.life -= dt;
      const mDirH = new THREE.Vector3(m.dir.x, 0, m.dir.z); if (mDirH.lengthSq() < 0.01) mDirH.set(0, 0, 1); mDirH.normalize();
      const bandLow = m.pos.y + (m.bandLow !== undefined ? m.bandLow : 0.25);
      const bandHigh = m.pos.y + (m.bandHigh !== undefined ? m.bandHigh : 2.15);
      for (const e of enemies) {
        if (!e.alive || m['hit_' + e.id]) continue;
        const toX = e.pos.x - m.pos.x, toZ = e.pos.z - m.pos.z;
        const dist = Math.hypot(toX, toZ);
        if (dist > m.range + e.hurtR) continue;
        const eBase = e.pos.y + e.hurtBaseY, eTop = eBase + e.hurtH;
        if (eTop < bandLow || eBase > bandHigh) continue; // e.g. no more hitting a flying Ilgar from the ground
        if (m.arc < Math.PI && dist > 0.01) {
          const dot = (toX / dist) * mDirH.x + (toZ / dist) * mDirH.z;
          if (Math.acos(THREE.MathUtils.clamp(dot, -1, 1)) > m.arc) continue; // behind / outside the swing
        }
        m['hit_' + e.id] = 1; e.takeDamage(m.dmg, m.dir, this.game, m.kb);
      }
      if (m.life <= 0) this.melees.splice(i, 1);
    }
  }
}
