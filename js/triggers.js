// triggers.js — Canon 8-slot loadout (main x4 + sub x4, see save.js):
// the 4 HUD slots are the loadout's MAIN side; sub triggers are passive /
// utility (shield gate, bagworm cloak, senku passive). Grasshopper is
// standard equipment (round-12), no longer a slot at all.
// ROUND-12 COMBAT PRINCIPLE (user decision): ONE TRIGGER = ONE FUNCTION.
// There is no skill button, no burst/gauge — the attack input performs
// ONLY the active main trigger's single function, and depth comes from
// the loadout + Trion management. Shooter expression without extra
// moves: HOLDING attack charges the formed cube (bigger cube = more
// damage + more Trion + a slower, heavier shot); a tap fires the plain
// volley. It is still just "shooting" — never a named technique.
// Shooter patterns (Asteroid split / Hound homing / Viper curved /
// Meteor explosive), blade combos resolved here. All damage uses the
// round-9 hurtbox tests.
import * as THREE from 'three';
import { audio } from './audio.js?v=17';
import { MAIN_TRIGGERS, defaultLoadout, mainDef } from './save.js?v=17';
import { getColliders } from './world.js?v=17';

// Round-15 (user demand): shooter cubes must NOT pass through
// buildings. Segment-vs-AABB slab test against the world colliders —
// returns the earliest t in [0,1] the segment a->b enters any collider
// (padded by `pad`), or -1. Exported so main.js can give hostile
// projectiles the same treatment.
export function firstWallHit(a, b, pad = 0.15) {
  let best = -1;
  for (const c of getColliders()) {
    let t0 = 0, t1 = 1, hit = true;
    const axes = [
      [a.x, b.x - a.x, c.minX - pad, c.maxX + pad],
      [a.y, b.y - a.y, -pad, c.height + pad],
      [a.z, b.z - a.z, c.minZ - pad, c.maxZ + pad],
    ];
    for (const [o, d, mn, mx] of axes) {
      if (Math.abs(d) < 1e-9) { if (o < mn || o > mx) { hit = false; break; } continue; }
      let ta = (mn - o) / d, tb = (mx - o) / d;
      if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) { hit = false; break; }
    }
    if (hit && (best < 0 || t0 < best)) best = t0;
  }
  return best;
}

// Back-compat export: the main-pool catalog (ui.js used to import this).
export const TRIGGERS = MAIN_TRIGGERS;
const COMBO_MULT = [1, 1.15, 1.5]; // normal attack stages 1/2/3

export class TriggerSystem {
  constructor(scene, player, effects, game) {
    this.scene = scene; this.player = player; this.effects = effects; this.game = game;
    this.loadout = (game && game.loadout) || defaultLoadout();
    this.current = this.firstSlot(); // index into loadout.main (never a null slot)
    this.prevSlot = -1; // quick-swap memory: the main slot used before the current one
    this.atkCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.chargeT = 0; this.charging = false; // shooter cube charge 0..1 (round-12)
    this.projectiles = []; this.melees = [];
    this.bagwormT = 0; this.bagwormCd = 0; // cloak active time / cooldown
    this.shieldFixed = false; // round-15 canon: braced shield while standing still
    this._chargeFull = false; // full-charge pulse fired for this charge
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
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.6, 18, 12), new THREE.MeshBasicMaterial({ color: 0x8ff7b6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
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
    if (this.prevSlot >= 0 && (this.prevSlot === this.current || !this.loadout.main[this.prevSlot])) this.prevSlot = -1;
    this.cancelCharge();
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
    // Round-16 (canon): a SHOOTER's Trion cube forms in FRONT of the
    // raised palm — not down at the hip beside the body, where the
    // in-hand cluster used to sit. Shot clusters therefore hang on a
    // dedicated anchor in front of the chest (chest height, pushed
    // toward the facing/aim direction the body already turns to),
    // parented to the player's root so it follows position + yaw.
    // Blades keep the hand mount above. player.animate raises the
    // right palm to meet the cube while charging (chargePose).
    if (this.cubeGroup) this.cubeGroup.removeFromParent();
    this.cubeGroup = new THREE.Group();
    this.cubeGroup.position.set(0, 1.34, 0.62);
    p.group.add(this.cubeGroup);
    const mkCube = (build) => { const grp = new THREE.Group(); build(grp); grp.visible = false; this.cubeGroup.add(grp); return grp; };
    // Round-17: weapon/cube colors are authored HDR (>1) so they alone
    // cross the bloom threshold; on the plain path they clip to a hot,
    // near-white Trion read, which suits the glow grammar.
    const basic = (c, o = .8) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.5), transparent: true, opacity: o });
    const cubeCluster = (center, sat, s = 1) => (g => {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.26 * s, 0.26 * s, 0.26 * s), basic(center, .92)); g.add(c);
      for (const [ox, oy] of [[0.24, 0.1], [-0.24, 0.1], [0.1, -0.24], [-0.1, 0.26]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.13 * s, 0.13 * s, 0.13 * s), basic(sat, .9)); m.position.set(ox * s, oy * s, 0); g.add(m); }
    });
    this.weapons = {
      // Asteroid = a small CLUSTER of glowing cubes (center + 4 satellites)
      asteroid: mkCube(cubeCluster(0x9fe8ff, 0xcdf3ff)),
      // Hound = the same cube grammar in pale violet-white
      hound: mkCube(cubeCluster(0xd8c8ff, 0xf2ebff)),
      // Viper = mint-tinted cube cluster, slightly slimmer
      viper: mkCube(cubeCluster(0x7dffce, 0xd2ffe9, 0.9)),
      // Meteor = a bigger orange-red heavy cube cluster
      meteor: mkCube(cubeCluster(0xff7a4d, 0xffc38a, 1.35)),
      // Kogetsu (round-8): glowing yellow ENERGY blade — bright core spine
      // inside a golden blade, tip segment angled for a slight curve feel.
      kogetsu: mk(g => {
        // Round-15: with Jin as the player base, Kogetsu wears FUJIN's
        // colors (docs/jin-reference.md) — a near-black blade body with
        // one pale, bright edge strip. (Def color stays gold for UI.)
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.15, 0.19), basic(0x11141c, .97)); b.position.y = -0.62; g.add(b);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.55, 0.15), basic(0x11141c, .97)); tip.position.set(0, -1.38, 0.05); tip.rotation.x = 0.22; g.add(tip);
        const core = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.66, 0.1), basic(0xdff2ff, 1)); core.position.set(0, -0.86, 0); core.rotation.x = 0.06; g.add(core);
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
    // Instant switching (round-12): no lockout of any kind — this runs
    // the same mid-swing, mid-dash, mid-charge (the charge is cancelled).
    this.prevSlot = this.current;
    this.current = i; this.comboStage = 0; this.cancelCharge();
    this.refreshWeapon(); audio.switchTrig();
    this.game.ui?.centerMsg(this.def.name, 650);
  }
  // Quick-swap （入替, round-12): swap the active main trigger with the
  // previously used one — the two-weapon back-and-forth most fights
  // actually use, on one button (Q on PC). Empty/stale memory = a
  // no-op with a denied blip + a shake of the swap button.
  quickSwap() {
    const t = this.prevSlot;
    if (t < 0 || t === this.current || !this.loadout.main[t]) { this.game.ui?.denySwap?.(); return; }
    this.switchTo(t);
  }
  cancelCharge() {
    if (!this.charging) return;
    this.charging = false; this.chargeT = 0; this._chargeFull = false;
    const w = this.weapons && this.weapons[this.def.id];
    if (w && this.def.kind === 'shot') w.scale.setScalar(1);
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
  // The point every shot is aimed at: the CENTER OF THE HURTBOX
  // (round-12 aim fix). The old target (pos.y + aimHeight) sat near the
  // TOP of a flying Ilgar's hurtbox band and below a Bamster's — the
  // hurtbox center is the honest middle for every type, flyers included.
  aimPointOf(e) { return e.pos.clone().setY(e.pos.y + e.hurtBaseY + e.hurtH / 2); }
  aimDir(enemies) {
    const p = this.player, origin = p.pos.clone().setY(p.pos.y + 1.35);
    const lt = this.game.lockTarget;
    // Lock-on: aim at the target's actual 3D position INCLUDING height
    // (a locked Ilgar is aimed at its flying hurtbox, not the ground).
    if (lt && lt.alive) return this.aimPointOf(lt).sub(origin).normalize();
    // No lock-on in the real game: fire ALONG THE CAMERA — horizontal
    // from camYaw, elevation from camPitch (camPitch < 0 = camera low =
    // looking UP, up to the ~55° clamp). A narrow-cone snap remains: an
    // enemy whose hurtbox center sits almost exactly where you're
    // looking (dot >= 0.92, <= 34m) is aimed at dead-center, so looking
    // up at an Ilgar connects instead of spraying past it.
    if (typeof this.game.camPitch === 'number') {
      const yaw = typeof this.game.camYaw === 'number' ? this.game.camYaw : p.yaw;
      const el = THREE.MathUtils.clamp(-this.game.camPitch, -0.3, 0.96);
      const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el));
      let best = null, bestDot = 0.92;
      for (const e of enemies) {
        if (!e.alive) continue;
        const to = this.aimPointOf(e).sub(origin);
        const d = to.length();
        if (d > 34 || d < 0.01) continue;
        const dot = to.multiplyScalar(1 / d).dot(dir);
        if (dot > bestDot) { bestDot = dot; best = e; }
      }
      if (best) return this.aimPointOf(best).sub(origin).normalize();
      return dir;
    }
    // Fallback (headless sim / no camera pitch published): the old soft
    // assist — nearest enemy within 30m, aimed at its hurtbox center.
    let best = null, bestScore = 1e9;
    for (const e of enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(p.pos); if (d > 30) continue; const s = d - (e.isBoss ? 6 : 0); if (s < bestScore) { bestScore = s; best = e; } }
    if (best) return this.aimPointOf(best).sub(origin).normalize();
    return new THREE.Vector3(Math.sin(p.yaw), 0.06, Math.cos(p.yaw)).normalize();
  }
  spawnCube(pos, dir, speed, dmg, opts = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(opts.color || 0x9fe8ff).multiplyScalar(1.5), transparent: true, opacity: 0.95 }));
    if (opts.meshScale) mesh.scale.setScalar(opts.meshScale); // charged cubes / Meteor read visibly bigger
    mesh.position.copy(pos); this.scene.add(mesh);
    if (opts.cluster) { // Asteroid carrier reads as a CLUSTER of cubes before it splits (round-8)
      const satMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xcdf3ff).multiplyScalar(1.5), transparent: true, opacity: 0.9 });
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
      aoe: opts.aoe || 0, // Meteor: blast radius on impact (0 = single-target cube)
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
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.35), transparent: true, opacity: 0.95 }));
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
    if (def.kind === 'shot') {
      // Shooter (round-12): pressing attack only STARTS forming the
      // cube. The shot leaves on release (attackRelease) at whatever
      // charge accumulated — a tap is the standard volley, a hold is
      // the same shot with a bigger cube. Nothing is spent or fired
      // here; there is no second move hiding behind this trigger.
      if (this.atkCd > 0 || this.charging) return;
      if (p.trion < def.cost) { audio.hurt(); return; }
      if (this.bagwormT > 0) this.endBagworm(); // activating a trigger reveals the user (canon radar logic)
      this.charging = true; this.chargeT = 0; this._chargeFull = false;
      return;
    }
    // Blades: the tap combo, unchanged (one trigger, one function —
    // cutting — with its 3-stage swing rhythm).
    if (this.atkCd > 0) return;
    if (!p.spendTrion(def.cost)) { audio.hurt(); return; }
    if (this.bagwormT > 0) this.endBagworm(); // firing reveals the user (canon radar logic)
    if (this.comboWindow <= 0) this.comboStage = 0;
    const stage = this.comboStage; this.comboStage = (this.comboStage + 1) % 3; this.comboWindow = 0.9;
    const mult = COMBO_MULT[stage];
    p.attackPose = 1; p.attackSide = stage === 1 ? -1 : 1;
    p.attackT = 0; p.attackDur = def.id === 'scorpion' ? 0.22 : 0.34; // anticipation clock (round-9 anim; Scorpion is faster)
    // strong aim assist: face the locked-on (or nearest) enemy; melee lunges a step toward it
    const assist = this.assistTarget(enemies, 18);
    if (assist) this.faceTarget(assist);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    const senku = this.hasSub('senku');
    if (assist) {
      const range0 = def.id === 'kogetsu' ? (senku ? 6.4 : 4.4) : def.id === 'raygust' ? 4.0 : 3.6;
      if (assist.d > range0 + assist.e.hurtR && assist.d < 10) {
        const to = assist.e.pos.clone().sub(p.pos); to.y = 0; to.normalize();
        p.vel.x += to.x * 13; p.vel.z += to.z * 13;
      }
    }
    {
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
        // Fūjin colors (round-15): pale blue-white arcs, white core.
        this.effects.slashArc(origin, dir, 0x9fd0ff, range, { linger: 1.7, core: 0xffffff });
        if (stage === 2) this.spawnSlashWave(origin, dir, base * 0.8 * (senku ? 1.15 : 1), 0x9fd0ff, senku ? 1.25 : 1, senku ? { speed: 23, life: 0.55 } : {});
      } else if (def.id === 'scorpion') {
        this.effects.slashArc(origin, dir, def.color, range, { thin: 0.5, linger: 0.6 });
      } else this.effects.slashArc(origin, dir, def.color, range);
      audio.slash(def.id);
      // Melee hit test (round-9): per-swing registry (in update) + 120°
      // facing arc (half-angle PI/3) + hurtbox cylinder — was a 178° arc
      // with a generic radius and no vertical check （ガバガバ）.
      this.melees.push({ pos: p.pos.clone(), dir, range, dmg: base * mult, arc: Math.PI / 3, life: 0.12, color: def.color, kb: stage === 2 ? 9 : 4, bandLow, bandHigh });
    }
  }
  // Shooter release (round-12): the attack input was let go — the
  // formed cube leaves at the accumulated charge. Charge raises damage
  // (x1.0 -> x1.9), Trion cost (x1.0 -> x2.1) and cooldown, and slows
  // the shot slightly: a heavier cube, not a different technique. If
  // the full charge isn't affordable, the charge falls back to what
  // the Trion pool CAN pay for (down to a plain tap shot).
  attackRelease(enemies) {
    if (!this.charging) return;
    this.charging = false; this._chargeFull = false;
    const w = this.weapons[this.def.id]; if (w) w.scale.setScalar(1);
    let c = this.chargeT; this.chargeT = 0;
    const p = this.player, def = this.def;
    if (def.kind !== 'shot' || this.atkCd > 0) return;
    let cost = Math.round(def.cost * (1 + 1.1 * c));
    if (p.trion < cost) { c = Math.max(0, Math.min(c, (p.trion / def.cost - 1) / 1.1)); cost = Math.round(def.cost * (1 + 1.1 * c)); }
    if (!p.spendTrion(cost)) { audio.hurt(); return; }
    this.fireShot(enemies, c);
  }
  fireShot(enemies, c) {
    const p = this.player, def = this.def;
    const dmgMult = 1 + 0.9 * c;    // bigger cube = heavier hit
    const speedMult = 1 - 0.15 * c; // ...on a slower, weightier release
    const sizeMult = 1 + 0.55 * c;  // ...that visibly reads bigger
    p.attackPose = 1; p.attackSide = 1; p.attackT = 0; p.attackDur = 0.3;
    const assist = this.assistTarget(enemies, 34);
    // Facing: a locked-on target turns the body to it; free camera aim
    // faces the body down the camera; the headless fallback keeps the
    // old soft-assist facing.
    if (this.game.lockTarget && assist) this.faceTarget(assist);
    else if (typeof this.game.camPitch === 'number' && typeof this.game.camYaw === 'number') p.yaw = this.game.camYaw;
    else if (assist) this.faceTarget(assist);
    const dir = this.aimDir(enemies), origin = p.pos.clone().setY(p.pos.y + 1.35);
    if (def.id === 'asteroid') {
      this.atkCd = 0.34 * (1 + 0.35 * c);
      // Asteroid: one cube that visibly splits into a fan of bullets.
      // Round-12 retune: split 5 -> 6 (volley 35 -> 42 dmg). With the
      // skill/burst damage gone and tap-fire costing a frame per volley,
      // the canonical-seed sim fell to the band floor (9 kills@60 vs 12
      // in v10); +1 cube restores the headroom.
      this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.8)), dir, 30 * speedMult, 0, { life: 0.14, split: 6, splitDmg: 7 * dmgMult, cluster: true, meshScale: sizeMult });
      audio.shoot('asteroid');
    } else if (def.id === 'hound') {
      this.atkCd = 0.52 * (1 + 0.35 * c);
      // Hound: cubes lob up/forward, then STEER onto the target (canon:
      // tracking Asteroid variant). Lower per-cube damage, higher cost.
      // No assist target in range -> acquire the nearest enemy within 60m.
      const target = assist ? assist.e : (this.nearest(enemies, 60)?.e || null);
      // Canon guidance (round-15, docs/trigger-canon.md): with lock-on
      // the cubes are GAZE-guided (fast, accurate turns); without it
      // they fall back to Trion-reaction tracking (looser turns).
      const gazeGuided = !!(this.game.lockTarget && this.game.lockTarget.alive);
      for (let i = 0; i < 6; i++) {
        const d = dir.clone(); d.y += 0.55;
        const a = (i - 2.5) * 0.07, ca = Math.cos(a), sa = Math.sin(a);
        const nd = new THREE.Vector3(d.x * ca - d.z * sa, d.y, d.x * sa + d.z * ca).normalize();
        this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.6)), nd, 16 * speedMult, 5 * dmgMult, { life: 2.8, homing: target, turnRate: gazeGuided ? 8.5 : 5.0, color: 0xd8c8ff, meshScale: sizeMult });
      }
      audio.shoot('hound');
    } else if (def.id === 'viper') {
      this.atkCd = 0.38 * (1 + 0.35 * c);
      // Viper: cubes bend sideways for the first 0.5s (alternating), then
      // fly straight — shoots around cover (canon: preset trajectory).
      for (let i = 0; i < 5; i++) {
        const sign = i === 2 ? 0.25 : (i % 2 === 0 ? 1 : -1);
        const d = dir.clone(); d.x += (i - 2) * 0.03; d.z += (i - 2) * 0.02; d.normalize();
        this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.6)), d, 31 * speedMult, 6 * dmgMult, { life: 1.6, color: 0x7dffce, curve: sign === 0.25 ? 0.25 : 0.5, curveSign: sign < 0 ? -1 : 1, curveStrength: 16 * Math.abs(sign), meshScale: sizeMult });
      }
      audio.shoot('viper');
    } else if (def.id === 'meteor') {
      this.atkCd = 0.85 * (1 + 0.3 * c);
      // Meteor (round-12): ONE heavy explosive cube on a slow cycle.
      // Direct hit, ground burst or fuse end — it always detonates
      // (see explodeAoE): every hurtbox inside the radius takes damage,
      // falling off to 50% at the edge.
      this.spawnCube(origin.clone().add(dir.clone().multiplyScalar(0.8)), dir, 24 * speedMult, 26 * dmgMult, { life: 2.2, color: 0xff7a4d, aoe: 2.2 * (1 + 0.25 * c), meshScale: 1.9 * sizeMult });
      audio.shoot('meteor');
    }
  }
  // Meteor detonation: AoE against the round-9 hurtbox cylinders —
  // the blast distance is measured to the hurtbox SURFACE (horizontal
  // gap to the cylinder + vertical gap to its band), and damage falls
  // linearly from 100% at the surface to 50% at the radius edge.
  explodeAoE(pos, radius, dmg, enemies) {
    for (const e of enemies) {
      if (!e.alive) continue;
      const dh = Math.max(0, Math.hypot(pos.x - e.pos.x, pos.z - e.pos.z) - e.hurtR);
      const eBase = e.pos.y + e.hurtBaseY, eTop = eBase + e.hurtH;
      const dv = pos.y < eBase ? eBase - pos.y : pos.y > eTop ? pos.y - eTop : 0;
      const dist = Math.hypot(dh, dv);
      if (dist > radius) continue;
      const dir = e.pos.clone().sub(pos); dir.y = 0;
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1); dir.normalize();
      e.takeDamage(dmg * (1 - 0.5 * (dist / radius)), dir, this.game, 7);
    }
    this.effects.burst(pos, 0xff7a4d, 26, 7, 0.55, -4);
    this.effects.shards(pos, 0xffc38a, 8, 6.5);
    this.effects.ring(pos, 0xff9a5c, radius * 1.7);
    this.effects.addShake(0.3);
    audio.explosion();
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
      // Fixed shield (round-15): the hex wall burns visibly brighter —
      // the at-a-glance difference between braced and mobile shield.
      const fx = this.shieldFixed ? 1 : 0;
      this.shieldWall.material.opacity = 0.38 + Math.sin(performance.now() / 90) * 0.1 + fx * 0.22;
      this.shieldWall.userData.wire.material.opacity = fx ? 1 : 0.9;
      this.shieldDomeMat.opacity = fx ? 0.34 : 0.22;
    }
  }
  // Round-13 leak fix: projectile meshes/geometries/materials are
  // created per shot (spawnCube / spawnSlashWave) — removing them from
  // the scene without disposing leaked GPU resources every volley.
  disposeProjectile(pr) {
    for (const root of [pr.mesh, pr.glowMesh]) {
      if (!root) continue;
      this.scene.remove(root);
      root.traverse(o => {
        if (!o.isMesh) return;
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) if (m && m.dispose) m.dispose();
      });
    }
  }
  clearField() { // used by direct retry: remove all live projectiles/melees and reset state
    for (const pr of this.projectiles) this.disposeProjectile(pr);
    this.projectiles = []; this.melees = [];
    this.atkCd = 0; this.comboStage = 0; this.comboWindow = 0;
    this.cancelCharge();
    this.endBagworm(); this.bagwormCd = 0;
    this.current = this.firstSlot(); this.prevSlot = -1; this.refreshWeapon(); this.setShield(false);
  }
  update(dt, enemies) {
    if (this.atkCd > 0) this.atkCd -= dt;
    if (this.comboWindow > 0) { this.comboWindow -= dt; if (this.comboWindow <= 0) this.comboStage = 0; }
    // Shooter charge (round-12): while attack is held, the formed cube
    // grows over ~0.9s — the chest-front cluster swells and sheds Trion
    // sparks. The shot itself leaves on release (attackRelease).
    // Round-16: player.animate reads chargePose to raise the palm to
    // the forming cube.
    this.player.chargePose = this.charging;
    if (this.charging) {
      this.chargeT = Math.min(1, this.chargeT + dt / 0.9);
      const w = this.weapons[this.def.id];
      if (w) {
        w.scale.setScalar(1 + 0.7 * this.chargeT);
        const wp = new THREE.Vector3(); w.getWorldPosition(wp);
        if (Math.random() < 0.45) this.effects.trail(wp, 0xffe97a);
        // Round-15: Trion motes CONVERGE into the forming cube, and the
        // moment the charge tops out the cube pulses once (core flash).
        this.effects.converge(wp, this.def.color, 2);
        if (this.chargeT >= 1 && !this._chargeFull) { this._chargeFull = true; this.effects.coreFlash(wp, 0xc8ff4d); }
      }
    }
    // Bagworm timers + the game-level flag enemies read to lose track.
    if (this.bagwormCd > 0) this.bagwormCd -= dt;
    if (this.bagwormT > 0) { this.bagwormT -= dt; if (this.bagwormT <= 0) this.endBagworm(); }
    this.game.bagwormActive = this.bagwormT > 0;
    // Shield drains Trion while held (5/s) — visible cost + feedback, and it
    // drops automatically when Trion runs out. FIXED mode (round-15,
    // canon): standing (nearly) still braces the shield to the ground —
    // half the hold drain here, and player.takeDamage applies the
    // durability bonus (damage x0.11, damage drain x0.18).
    this.shieldFixed = this.player.shielding && Math.hypot(this.player.vel.x, this.player.vel.z) < 0.5;
    if (this.player.shielding) {
      this.player.trion = Math.max(0, this.player.trion - dt * (this.shieldFixed ? 2.5 : 5));
      if (this.player.trion <= 0) this.player.shielding = false;
      this.setShield(this.player.shielding);
    }
    // split handling + projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i]; pr.life -= dt;
      if (pr.split && pr.life <= 0) this.splitCarrier(pr);
      if (pr.life <= 0 || pr.mesh.position.y < 0) {
        // Meteor detonates wherever its flight ends (ground burst / fuse).
        if (pr.aoe) { const bp = pr.mesh.position.clone(); bp.y = Math.max(bp.y, 0.4); this.explodeAoE(bp, pr.aoe, pr.dmg, enemies); }
        this.disposeProjectile(pr); this.projectiles.splice(i, 1); continue;
      }
      // Homing (Hound): steer toward the target; if it died mid-flight,
      // re-acquire the nearest living enemy so the volley isn't wasted.
      if (pr.homing && !pr.homing.alive) {
        let best = null, bd = 34;
        for (const e of enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(pr.mesh.position); if (d < bd) { bd = d; best = e; } }
        pr.homing = best;
      }
      if (pr.homing && pr.homing.alive) { const want = this.aimPointOf(pr.homing).sub(pr.mesh.position).normalize().multiplyScalar(pr.vel.length()); pr.vel.lerp(want, Math.min(1, dt * (pr.turnRate || 4.2))); }
      // Viper curve: lateral bend force while curveT lasts, then straight
      // (velocity renormalized so the bend curves the path, not the speed).
      if (pr.curveT > 0 && pr.sideVec) { pr.vel.addScaledVector(pr.sideVec, pr.curveStrength * dt); pr.curveT -= dt; pr.vel.setLength(pr.speed); }
      pr.vel.y -= pr.gravity * dt;
      const prevPos = pr.mesh.position.clone();
      pr.mesh.position.addScaledVector(pr.vel, dt);
      // Round-15 wall sweep (user demand): clamp this step at the first
      // building the segment crosses — cubes NEVER pass through walls.
      // Slash waves (pure energy arcs) are exempt. The enemy test below
      // then only sees the path up to the wall face; if nothing there
      // consumed the cube, the wall outcome applies after the loop.
      // Viper keeps its canon trick: it may bend AROUND a building
      // (the curve steers before contact) — it just can't go through.
      let wallHit = false;
      if (!pr.wave) {
        const wt = firstWallHit(prevPos, pr.mesh.position, 0.15);
        if (wt >= 0) { pr.mesh.position.lerpVectors(prevPos, pr.mesh.position, wt); wallHit = true; }
      }
      if (pr.glowMesh) { pr.glowMesh.position.copy(pr.mesh.position); pr.mesh.material.opacity = Math.max(0, pr.life / 0.4) * 0.95; pr.glowMesh.material.opacity = Math.max(0, pr.life / 0.4) * 0.4; }
      else { pr.mesh.rotation.x += dt * 5; pr.mesh.rotation.y += dt * 7; }
      this.effects.trail(pr.mesh.position, pr.color || 0x3fb9ff); // cube trail in the shot's own color (Asteroid splits read as glowing cube streams)
      // Hit test vs the explicit hurtbox cylinder (round-9): horizontal
      // distance <= hurtR + projR(0.3) AND y inside [base, base+height]
      // (padded by projR). Replaces the old sphere-vs-aimHeight test with
      // its generic radius — the core of the ガバガバ complaint.
      let consumed = false;
      for (const e of enemies) {
        if (!e.alive) continue;
        if (pr.wave && pr.hitSet.has(e.id)) continue;
        const dx = pr.mesh.position.x - e.pos.x, dz = pr.mesh.position.z - e.pos.z;
        const rr = e.hurtR + (pr.wave ? 0.6 : 0.3);
        if (dx * dx + dz * dz > rr * rr) continue;
        const py = pr.mesh.position.y, eBase = e.pos.y + e.hurtBaseY - 0.3, eTop = eBase + e.hurtH + 0.6;
        if (py < eBase || py > eTop) continue;
        // Meteor: contact = detonation (the AoE pass does the damage).
        if (pr.aoe) { this.explodeAoE(pr.mesh.position.clone(), pr.aoe, pr.dmg, enemies); this.disposeProjectile(pr); this.projectiles.splice(i, 1); consumed = true; break; }
        // Asteroid carrier (dmg 0, split pending): on CONTACT it bursts
        // into its fan right there — previously the generic hit test
        // consumed it for 0 damage, so a point-blank enemy (inside the
        // split distance) made every volley silently vanish.
        if (pr.split) { this.splitCarrier(pr); this.disposeProjectile(pr); this.projectiles.splice(i, 1); consumed = true; break; }
        e.takeDamage(pr.dmg, pr.vel.clone().normalize(), this.game, pr.wave ? 8 : 4);
        // Round-15: impact bursts scale with damage — a charged cube or
        // a Hound hit must FEEL heavier than a tap Asteroid pellet.
        const nBurst = Math.round(THREE.MathUtils.clamp(3 + pr.dmg * 0.4, 5, 16));
        this.effects.burst(pr.mesh.position, 0xcdf3ff, nBurst, 2.5 + Math.min(3, pr.dmg * 0.08), 0.3, 0);
        if (pr.dmg >= 12) this.effects.shards(pr.mesh.position, 0xcdf3ff, 4, 5.5);
        if (pr.wave) { pr.hitSet.add(e.id); continue; } // waves pierce; cubes are consumed
        this.disposeProjectile(pr); this.projectiles.splice(i, 1); consumed = true; break;
      }
      // Wall outcome: the cube reached a building face unconsumed.
      if (!consumed && wallHit) {
        const wp = pr.mesh.position.clone();
        if (pr.aoe) this.explodeAoE(wp, pr.aoe, pr.dmg, enemies); // Meteor detonates ON the wall
        else if (pr.split) this.splitCarrier(pr); // the carrier bursts at the wall face
        else this.effects.burst(wp, pr.color, 6, 3, 0.3, 0);
        this.disposeProjectile(pr); this.projectiles.splice(i, 1);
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
        this.effects.addHitstop(0.05); // round-15: hitstop lands on CONTACT, never on a whiff
      }
      if (m.life <= 0) this.melees.splice(i, 1);
    }
  }
}
