// main.js — game glue: renderer/camera, input (PC + touch, any orientation),
// mission phases, hostile projectiles, bail out, hitstop/slow-mo timescale.
import * as THREE from 'three';
import { buildWorld, BOSS_POS, groundHeightAt, collidesAt, camBlockedAt } from './world.js?v=17';
import { Player } from './player.js?v=17';
import { TriggerSystem, firstWallHit } from './triggers.js?v=17';
import { spawnWave, spawnBoss, setHitboxDebug, PLAYER_HURT_R, PLAYER_HURT_H } from './enemies.js?v=17';
import { Effects } from './effects.js?v=17';
import { UI } from './ui.js?v=17';
import { audio } from './audio.js?v=17';
import { loadSave, persistSave, applyMissionResult, stageDef, isStageUnlocked, rankFor, nextRank, isUnlocked, applyPreset, sanitizeLoadout, MAIN_TRIGGERS, SUB_TRIGGERS } from './save.js?v=17';
import { loadModels, getModelStatus } from './models.js?v=17';

const canvas = document.getElementById('game-canvas');
// Round-13 quality setting: 自動 / 高 / 低， persisted in localStorage
// ('wt3d_quality', default auto). The title radios mirror the stored
// value; changing them saves + applies immediately.
const QKEY = 'wt3d_quality';
let qualityMode = 'auto';
try { const s = localStorage.getItem(QKEY); if (s === 'auto' || s === 'high' || s === 'low') qualityMode = s; } catch {}
const quality = () => qualityMode;
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  // Top-level throw here would kill the whole module before any listener
  // attaches (the round-3 "start button is dead" symptom). Surface it via
  // the inline diagnostics banner, then rethrow so the fallback script's
  // 6s boot check offers the self-healing reload.
  if (typeof window.__showDiag === 'function') window.__showDiag('WebGLを初期化できませんでした: ' + ((e && e.message) || e));
  throw e;
}
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = false; // round-17: manual per-frame reset in animate() so draw calls can be measured across the composer passes
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);

const game = {
  state: 'title', phase: 'soldiers', camYaw: Math.PI, score: 0, kills: 0, targetKills: 12,
  elapsed: 0, damageTaken: 0, enemies: [], boss: null, hostile: [],
  graceT: 0, attackers: new Set(), // grace period timer + engagement-token holders
  lockTarget: null, // lock-on target (round-5); marker + attack homing only — the camera NEVER follows it (round-7)
  // round-10: progression / stages / loadout state
  save: null, loadout: null, selectedStage: '1', stage: null,
  waveIndex: 0, waveKills: 0, waveTarget: 0, waveTotal: 1,
  bossesAlive: 0, boss2Spawned: true, bossPhaseT: 0,
  settled: false, lastResult: null, bagwormActive: false,
  camera, scene,
  onPlayerHitEnemy(e, dmg) { this.score += Math.round(dmg); this.player.registerHit(dmg); },
  onEnemyKilled(e) {
    this.score += e.score; this.kills++;
    if (e.isBoss) {
      this.bossesAlive--;
      if (this.bossesAlive > 0) { // another Rabbit still stands: retarget the boss bar
        this.boss = this.enemies.find(x => x.isBoss && x.alive) || null;
        if (this.boss) this.ui.updateBossBar(this.boss);
        return;
      }
      // Stage 3: if the first Rabbit died before the second spawned,
      // the mission is NOT over — tickBoss brings the second one in.
      if (stageDef(this.selectedStage).boss.count >= 2 && !this.boss2Spawned) return;
      this.phase = 'done'; setTimeout(() => this.finish(true), 900);
      return;
    }
    if (this.phase === 'soldiers') {
      this.waveKills++;
      if (this.waveKills >= this.waveTarget) {
        const def = stageDef(this.selectedStage);
        if (this.waveIndex + 1 < def.waves.length) {
          this.waveIndex++; this.spawnCurrentWave();
          this.ui.centerMsg('⚠ 増援接近 — WAVE ' + (this.waveIndex + 1), 1800); audio.alarm();
        } else this.startBossPhase();
      }
    }
  },
  spawnCurrentWave() {
    const def = stageDef(this.selectedStage);
    const fresh = spawnWave(scene, def.waves[this.waveIndex]);
    this.enemies.push(...fresh);
    for (const e of fresh) this.effects.spawnBeacon(e.pos); // round-14: Gate-arrival light pillar + ring
    this.waveKills = 0; this.waveTarget = fresh.length; this.waveTotal = def.waves.length;
  },
  tickBoss(dt) { // Stage-3 second Rabbit: first at 50% HP, or 20s into the boss phase, or at once if the first died early
    if (this.phase !== 'boss' || this.boss2Spawned) return;
    if (stageDef(this.selectedStage).boss.count < 2) return;
    this.bossPhaseT += dt;
    const first = this.enemies.find(x => x.isBoss && x.alive);
    if (!first || first.hp <= first.maxHp * 0.5 || this.bossPhaseT >= 20) {
      this.boss2Spawned = true;
      const b2 = spawnBoss(scene, new THREE.Vector3(64, 0, -84));
      this.enemies.push(b2); this.bossesAlive++;
      this.effects.spawnBeacon(b2.pos, 0xffd94d);
      this.ui.centerMsg('⚠ ラービット増援！', 2200); audio.alarm();
    }
  },
  settleMission(clear) { // points / unlocks / stage records — applied exactly once per mission
    if (this.settled) return this.lastResult;
    this.settled = true;
    this.lastResult = applyMissionResult(this.save, this.selectedStage, { score: this.score, elapsed: this.elapsed, damageTaken: this.damageTaken, clear });
    persistSave(this.save);
    refreshTitleMeta();
    return this.lastResult;
  },
  startBossPhase() {
    const def = stageDef(this.selectedStage);
    this.phase = 'boss'; this.bossPhaseT = 0; this.boss2Spawned = def.boss.count < 2;
    this.boss = spawnBoss(scene, BOSS_POS); this.enemies.push(this.boss); this.bossesAlive = 1;
    this.effects.spawnBeacon(BOSS_POS, 0xffd94d);
    if (def.boss.escorts > 0) { // Stage 2: Marmod guards beside the Rabbit
      const esc = spawnWave(scene, [['marmod', 69, -69], ['marmod', 83, -83]].slice(0, def.boss.escorts));
      this.enemies.push(...esc);
      for (const e of esc) this.effects.spawnBeacon(e.pos);
    }
    this.ui.centerMsg('⚠ ラービット出現', 2200); audio.alarm();
    this.ui.updateBossBar(this.boss);
  },
  enemyShoot(from, speed, dmg) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffcf3f).multiplyScalar(1.35) })); // HDR: hostile Trion cubes bloom too (round-17)
    mesh.position.copy(from.pos).y += from.aimHeight; scene.add(mesh);
    const dir = this.player.pos.clone().setY(this.player.pos.y + 1.1).sub(mesh.position).normalize();
    this.hostile.push({ mesh, vel: dir.multiplyScalar(speed), dmg, life: 3 });
  },
  bailOut(manual = true) {
    if (this.state !== 'playing') return;
    this.state = 'ended'; audio.bailout();
    document.getElementById('touch-controls').classList.add('hidden');
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 30, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    pillar.position.copy(this.player.pos).y += 15; scene.add(pillar);
    this.effects.ring(this.player.pos, 0x9fe8ff, 3);
    this.effects.burst(this.player.pos.clone().setY(this.player.pos.y + 1.1), 0x9fe8ff, 16, 3.5, 0.9, 3); // Trion cube sparks rising with the pillar
    this.effects.cubeDissolve(this.player.pos.clone().setY(this.player.pos.y + 1.1), 0x53d9ff, 8);
    const res = this.settleMission(false);
    setTimeout(() => this.ui.showEnd(false, this, res), 700);
  },
  finish(clear) { if (this.state !== 'playing') return; this.state = 'ended'; document.getElementById('touch-controls').classList.add('hidden'); const res = this.settleMission(clear); this.ui.showEnd(clear, this, res); },
};
window.__game = game;
// Round-14 screenshot hook state (?shot=1 only — see the bottom of this
// file). Declared here so animate() can read them from its first frame.
let shotFreeze = false, shotCam = null;
// Progression save (round-10): loadout + rank points + stage records.
game.save = loadSave();
game.loadout = game.save.loadout;
game.stage = stageDef(game.selectedStage);

let world, effects, ui;
// Dynamic-resolution state (auto mode only): pixel-ratio steps from
// the device's best down to 1. Steps change at most every 2s; stepping
// back up additionally needs 4s of sustained >57fps (hysteresis, so
// the ratio never oscillates frame to frame).
const PR_STEPS = [Math.min(devicePixelRatio || 1, 2), 1.5, 1.25, 1];
let prLevel = 0, prLastStep = 0, prUpTime = 0, emaFps = 60, displayFps = 60;
function applyQuality() {
  const sun = world?.userData?.sun;
  if (qualityMode === 'high') {
    renderer.setPixelRatio(PR_STEPS[0]);
    if (sun) sun.castShadow = true;
    effects?.setParticleScale(1);
  } else if (qualityMode === 'low') {
    renderer.setPixelRatio(1);
    if (sun) sun.castShadow = false;
    effects?.setParticleScale(0.5);
  } else { // auto: restore the top step; the loop below adapts from there
    prLevel = 0; prLastStep = perfNow(); prUpTime = 0;
    renderer.setPixelRatio(PR_STEPS[0]);
    if (sun) sun.castShadow = true;
    effects?.setParticleScale(1);
  }
  // Round-17: subtle per-quality color grade via exposure (the bloom
  // policy rides along — see the post-processing block below).
  renderer.toneMappingExposure = qualityMode === 'high' ? 1.27 : qualityMode === 'low' ? 1.15 : 1.22;
  updateBloomPolicy();
  syncPostSize();
}
// ---------- post-processing: UnrealBloom (round-17) ----------
// EffectComposer + UnrealBloomPass + OutputPass, vendored under
// vendor/addons/ (three r160, matching the core). Loaded with a
// DYNAMIC import (same pattern as models.js GLTFLoader) so the Node
// sim never touches it and ANY failure — import, constructor, WebGL
// quirk — leaves `composer` null and the game renders exactly as
// before on the plain path. The bloom threshold sits at 1.0: only
// HDR values ABOVE 1.0 bloom, which in this scene means the Trion
// emissives (GLB glow parts are multiplied up to 1.7x in the toon
// conversion, weapon/projectile colors are authored >1 in
// triggers.js, effect instance colors are HDR-boosted in
// effects.js). The town's lit surfaces and the sky stay at/below 1.0
// in the pass's luminance test and do not wash out.
// Policy: 高 = bloom on; 自動 = on, but disabled while dynamic
// resolution sits at its lowest step; 低 = off (plain path).
let composer = null, bloomPass = null, bloomOn = false;
function updateBloomPolicy() {
  bloomOn = !!composer && qualityMode !== 'low' &&
    !(qualityMode === 'auto' && prLevel >= PR_STEPS.length - 1);
}
function syncPostSize() {
  if (!composer) return;
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  if (bloomPass) { // bloom internally at HALF resolution (the pass's own mip chain blurs from there)
    const pr = renderer.getPixelRatio();
    bloomPass.setSize(Math.max(2, Math.round(innerWidth * pr / 2)), Math.max(2, Math.round(innerHeight * pr / 2)));
  }
}
async function initPost() {
  try {
    const [ec, rp, ub, op] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'),
      import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
    ]);
    const c = new ec.EffectComposer(renderer);
    c.addPass(new rp.RenderPass(scene, camera));
    const b = new ub.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.45, 1.0);
    c.addPass(b);
    c.addPass(new op.OutputPass());
    composer = c; bloomPass = b;
    syncPostSize();
    updateBloomPolicy();
  } catch (e) {
    composer = null; bloomPass = null; bloomOn = false;
    console.warn('post-processing unavailable — plain renderer path:', e);
  }
}
function initWorld() {
  const q = quality();
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // richer late-afternoon color
  renderer.toneMappingExposure = 1.22;
  renderer.setPixelRatio(q === 'low' ? 1 : PR_STEPS[0]); // pixel ratio capped at min(dpr, 2)
  renderer.shadowMap.enabled = q !== 'low';
  world = buildWorld(scene, q === 'low' ? 'low' : 'high');
  effects = new Effects(scene); game.effects = effects;
  game.player = new Player(scene, effects);
  ui = new UI(); game.ui = ui;
  game.triggers = new TriggerSystem(scene, game.player, effects, game);
  applyQuality();
}
initWorld();
initPost(); // round-17 bloom: async, best-effort (plain path on any failure)
// Quality radios: reflect the stored mode, persist + apply on change.
document.querySelectorAll('input[name="quality"]').forEach(r => {
  r.checked = r.value === qualityMode;
  r.addEventListener('change', () => {
    if (!r.checked) return;
    qualityMode = r.value;
    try { localStorage.setItem(QKEY, qualityMode); } catch {}
    applyQuality();
  });
});

// Round-11 GLB models (Blender, assets/*.glb): load in the background.
// When the player model lands, swap it in and re-mount the weapons on
// the new rig; enemies check the registry at spawn time. Any failure
// keeps the procedural models — boot never waits on this.
function refreshModelStatus() {
  const el = document.getElementById('model-status');
  if (!el) return;
  const s = getModelStatus();
  el.textContent = s === 'glb' ? 'モデル: 新型（Blenderモデル）'
    : s === 'partial' ? 'モデル: 新型（一部旧型）'
    : s === 'fallback' ? 'モデル: 旧型（読込失敗）'
    : 'モデル: 読込中…';
}
refreshModelStatus();
loadModels()
  .then(() => { refreshModelStatus(); if (game.player && game.player.swapToGLB() && game.triggers) game.triggers.buildWeaponMeshes(); })
  .catch(() => refreshModelStatus());

// ---------- input ----------
const input = { x: 0, z: 0, sprint: false };
const keys = {};
let attackHeld = false, shieldHeld = false;
let hitboxDebug = false; // F9: show wireframe hurtboxes (round-9 tuning aid)
addEventListener('keydown', e => {
  if (e.code === 'F9') { // works in any state, incl. title
    e.preventDefault();
    hitboxDebug = !hitboxDebug;
    setHitboxDebug(hitboxDebug);
    if (game.player) game.player.setHitboxDebug(hitboxDebug);
    if (game.state === 'playing') ui.centerMsg(hitboxDebug ? '当たり判定表示 ON' : '当たり判定表示 OFF', 800);
    return;
  }
  if (e.code === 'Tab') e.preventDefault(); // Tab is lock-on: never move focus
  if (e.repeat) return; keys[e.code] = true;
  if (game.state !== 'playing') return;
  const p = game.player, t = game.triggers;
  if (e.code === 'Tab') { toggleLockOn(); return; }
  if (e.code === 'KeyQ') { t.quickSwap(); return; } // 入替 (round-12): swap with the previously used main trigger
  if (e.code === 'Space') { e.preventDefault(); p.jump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') p.tryDash(currentMoveDir());
  if (e.code === 'KeyJ') attackHeld = true;
  if (e.code === 'KeyF') shieldHeld = true;
  if (e.code === 'KeyG') p.tryGrasshopper();
  if (e.code === 'KeyC') t.toggleBagworm();
  if (e.code === 'KeyR') game.bailOut(true);
  if (e.code === 'KeyE') t.cycle();
  if (e.code.startsWith('Digit')) { const n = +e.code.slice(5); if (n >= 1 && n <= 4) t.switchTo(n - 1); }
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyJ') attackHeld = false; if (e.code === 'KeyF') shieldHeld = false; });
function currentMoveDir() {
  // Same camera-relative convention as Player.update: x = strafe-right, z = forward.
  const v = new THREE.Vector3(input.x, 0, input.z);
  if (v.lengthSq() < 0.01) return new THREE.Vector3(Math.sin(game.player.yaw), 0, Math.cos(game.player.yaw));
  const s = Math.sin(camYaw), c = Math.cos(camYaw);
  return new THREE.Vector3(s * v.z - c * v.x, 0, c * v.z + s * v.x).normalize();
}
function pollKeys() {
  joy.x += (joy.tx - joy.x) * 0.35; joy.z += (joy.tz - joy.z) * 0.35; // smooth acceleration
  if (Math.abs(joy.x) < 0.01) joy.x = 0; if (Math.abs(joy.z) < 0.01) joy.z = 0;
  input.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  input.z = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + joy.z;
  const l = Math.hypot(input.x, input.z); if (l > 1) { input.x /= l; input.z /= l; }
  input.sprint = !!joy.sprint; // joystick pushed to its edge = sprint (round-5); keyboard keeps dash on Shift
}
// camera: MANUAL DRAG ONLY (round-7 playtest: "視線が勝手に動くのやめて").
// camYaw/camPitch change only in the two drag handlers below (mouse drag,
// right-half touch drag) and at mission (re)start. Nothing auto-rotates
// the view: no recenter, no follow-behind, no lock-on tracking.
let camYaw = Math.PI, camPitch = 0.32, dragging = false, lastPX = 0, lastPY = 0;
const camPos = new THREE.Vector3(0, 4, 24);
canvas.addEventListener('pointerdown', e => { lastPX = e.clientX; lastPY = e.clientY; if (e.pointerType === 'mouse') { dragging = true; canvas.setPointerCapture(e.pointerId); if (e.button === 0 && game.state === 'playing') attackHeld = true; } });
canvas.addEventListener('pointermove', e => {
  if (!dragging || e.pointerType !== 'mouse') return;
  const dx = e.clientX - lastPX, dy = e.clientY - lastPY; lastPX = e.clientX; lastPY = e.clientY;
  // Pitch clamp (round-12 aim fix): the DOWNWARD end is unchanged
  // (0.85), but the range now extends to -0.95 so the camera can drop
  // below the player and LOOK UP ~55° at flying enemies. Still 100%
  // manual — only this drag handler (and its touch twin) writes it.
  camYaw -= dx * 0.0052; camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.004, -0.95, 0.85);
});
// touch camera drag: right half of the screen, handled in the joy-zone pointer logic below
addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') return; dragging = false; if (!keys.KeyJ) attackHeld = false; });
addEventListener('pointercancel', () => { dragging = false; });
document.addEventListener('contextmenu', e => { if (game.state === 'playing') e.preventDefault(); });
document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());
function perfNow() { return performance.now() / 1000; }
// Round-13 leak fix: enemy shots create a fresh geometry + material
// per shot (enemyShoot) — release them on removal, don't just detach.
function disposeHostile(h) { scene.remove(h.mesh); h.mesh.geometry.dispose(); h.mesh.material.dispose(); }

// ---- dynamic-origin joystick: appears where the left thumb lands ----
const joy = { x: 0, z: 0, tx: 0, tz: 0, sprint: false };
const joyZone = document.getElementById('joy-zone'), joyBase = document.getElementById('joy-base'), joyKnob = document.getElementById('joy-knob');
let joyId = null, joyCX = 0, joyCY = 0;
const JOY_R = 62, JOY_DEAD = 0.16;
// Round-13: belt-and-braces for the switching fix — a touch that begins
// on a trigger slot must never start the joystick, even if layering
// changes again. (With the z-index fix the slot receives the event
// first; this rect check makes the intent explicit and testable.)
function slotAtPoint(x, y) {
  const wrap = document.getElementById('trigger-slots');
  if (!wrap || wrap.offsetParent === null) return false;
  for (const s of wrap.children) {
    const r = s.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return false;
}
joyZone.addEventListener('pointerdown', e => {
  if (slotAtPoint(e.clientX, e.clientY)) return;
  if (joyId !== null) return;
  joyId = e.pointerId; joyCX = e.clientX; joyCY = e.clientY;
  joyBase.style.left = joyCX + 'px'; joyBase.style.top = joyCY + 'px';
  joyBase.classList.add('active'); joyKnob.style.transform = 'translate(-50%,-50%)';
  joyZone.setPointerCapture(joyId); e.preventDefault();
});
joyZone.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
const joyEnd = e => { if (e.pointerId !== joyId) return; joyId = null; joy.tx = joy.tz = 0; joy.sprint = false; joyKnob.classList.remove('sprint'); joyBase.classList.remove('active'); };
joyZone.addEventListener('pointerup', joyEnd); joyZone.addEventListener('pointercancel', joyEnd);
function moveJoy(e) {
  let dx = (e.clientX - joyCX) / JOY_R, dy = (e.clientY - joyCY) / JOY_R;
  const rawM = Math.hypot(dx, dy); // unclamped magnitude: past the rim = sprint
  joy.sprint = rawM > 0.92;
  joyKnob.classList.toggle('sprint', joy.sprint);
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  const m = Math.hypot(dx, dy);
  if (m < JOY_DEAD) { joy.tx = 0; joy.tz = 0; } else { const sc = (m - JOY_DEAD) / (1 - JOY_DEAD) / (m || 1); joy.tx = dx * sc; joy.tz = -dy * sc; }
  joyKnob.style.transform = `translate(calc(-50% + ${dx * 38}px), calc(-50% + ${dy * 38}px))`;
}
// right-half touch drag = optional camera
let camTouchId = null, camLX = 0, camLY = 0;
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' || game.state !== 'playing') return;
  if (e.clientX > innerWidth * 0.42 && camTouchId === null) { camTouchId = e.pointerId; camLX = e.clientX; camLY = e.clientY; }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== camTouchId) return;
  const dx = e.clientX - camLX, dy = e.clientY - camLY; camLX = e.clientX; camLY = e.clientY;
  camYaw -= dx * 0.006; camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.004, -0.95, 0.85); // up-look range, same as mouse (round-12)
});
const camTouchEnd = e => { if (e.pointerId === camTouchId) camTouchId = null; };
canvas.addEventListener('pointerup', camTouchEnd); canvas.addEventListener('pointercancel', camTouchEnd);

function bindHold(id, down, up) {
  const el = document.getElementById(id);
  // .pressed gives tactile scale feedback even while pointer capture keeps
  // the finger tracked outside the button (where :active stops applying).
  const release = e => { el.classList.remove('pressed'); if (up) up(e); };
  el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('pressed'); try { el.setPointerCapture(e.pointerId); } catch {} down(); });
  if (up) { el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release); el.addEventListener('lostpointercapture', release); }
  else { const off = () => el.classList.remove('pressed'); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off); }
  el.addEventListener('contextmenu', e => e.preventDefault());
}
// Lock-on (round-5): nearest enemy within 25m gets marked; attacks home
// to it (triggers.assistTarget/aimDir). Round-7: the camera no longer
// tracks the target — lock-on is marker + homing only.
// Tapping again, target death, or drifting past 35m clears it.
function toggleLockOn() {
  if (game.state !== 'playing') return;
  if (game.lockTarget) { game.lockTarget = null; ui.centerMsg('ロックオン解除', 700); return; }
  const t = game.triggers.nearest(game.enemies, 25);
  if (t) { game.lockTarget = t.e; ui.centerMsg('ロックオン！', 800); audio.switchTrig(); }
  else ui.centerMsg('近くに敵がいない', 800);
}
bindHold('btn-attack', () => attackHeld = true, () => attackHeld = false);
bindHold('btn-jump', () => game.state === 'playing' && game.player.jump());
bindHold('btn-dash', () => game.state === 'playing' && game.player.tryDash(currentMoveDir()));
// Round-7 declutter: no bindHold for btn-switch / btn-bail — those buttons
// were removed from the DOM (bindHold would throw on the null element).
// Trigger switching lives on the trigger slots (and E / 1-4 on PC);
// bail-out lives in the pause panel (and R on PC).
bindHold('btn-shield', () => shieldHeld = true, () => shieldHeld = false);
bindHold('btn-lock', () => toggleLockOn());
bindHold('btn-bagworm', () => game.state === 'playing' && game.triggers.toggleBagworm());
// 入替 (round-12) sits where the skill button used to be: quick-swap to
// the previously used main trigger. (Skill/burst buttons are GONE —
// one trigger = one function.)
bindHold('btn-swap', () => game.state === 'playing' && game.triggers.quickSwap());
// Lock-on marker: a spinning gold diamond hovering over the target.
const lockMarker = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), new THREE.MeshBasicMaterial({ color: 0xffd94d }));
lockMarker.visible = false; scene.add(lockMarker);
// Touch controls stay hidden until the mission starts, so the joystick zone
// can never sit over the title/end overlays and eat the first tap.

// ---------- flow ----------
// Start flow (round-3 playtest: the button could die permanently).
// Old code set started=true FIRST and called audio.init() BEFORE hiding
// the title, so any throw in between left the title up forever and every
// later tap was a no-op. Now: hide the title FIRST, audio is best-effort,
// and a startMission() failure is surfaced on screen and resets `started`
// so the user can retry. The inline fallback script in index.html may
// also call window.__startGame or set window.__startRequested before
// this module finishes loading.
let started = false;
function showStartError(msg) {
  const b = document.getElementById('start-error');
  if (b) { b.textContent = msg; b.classList.remove('hidden'); }
  if (typeof window.__showDiag === 'function') window.__showDiag(msg);
}
function startGame() {
  if (started) return; started = true;
  document.getElementById('title-screen').classList.add('hidden'); // FIRST: the tap always has a visible effect
  try { audio.init(); } catch (e) { console.error('audio.init failed (continuing without audio):', e); }
  try { startMission(); }
  catch (e) {
    console.error('startMission failed:', e);
    started = false; // never leave a permanent dead state
    document.getElementById('title-screen').classList.remove('hidden');
    const btn = document.getElementById('start-btn'); if (btn) btn.textContent = 'トリガーオン — 出撃';
    showStartError('開始に失敗しました: ' + ((e && e.message) || e) + ' — もう一度タップしてください');
  }
}
window.__startGame = startGame;
const startBtn = document.getElementById('start-btn');
startBtn.addEventListener('pointerup', e => { e.preventDefault(); startGame(); });
startBtn.addEventListener('click', startGame);
// Direct retry (playtest defect: "もう一度出撃" only reloaded to the title).
// Resets the whole mission state in place and starts immediately.
// Wrapped so a failure cannot strand the user on a dead end screen: on
// error it falls back to the title screen with `started` reset.
document.getElementById('retry-btn').addEventListener('click', () => {
  try {
    for (const e of game.enemies) e.dispose();
    game.enemies = []; game.boss = null;
    for (const h of game.hostile) disposeHostile(h);
    game.hostile = [];
    game.triggers.clearField();
    game.score = 0; game.kills = 0; game.elapsed = 0; game.damageTaken = 0; game.phase = 'soldiers';
    game.attackers = new Set(); game.lockTarget = null;
    game.player.reset(new THREE.Vector3(0, 0, 14));
    prevHp = 100; camYaw = Math.PI; camPitch = 0.32; camPos.set(0, 4, 24);
    hint.step = 0; hint.t = 0; hint.done = false;
    ui.hideBossBar();
    document.getElementById('end-screen').classList.add('hidden');
    startMission();
  } catch (e) {
    console.error('retry failed:', e);
    game.state = 'title'; started = false;
    document.getElementById('end-screen').classList.add('hidden');
    document.getElementById('title-screen').classList.remove('hidden');
    const btn = document.getElementById('start-btn'); if (btn) btn.textContent = 'トリガーオン — 出撃';
    showStartError('再出撃に失敗しました: ' + ((e && e.message) || e) + ' — 出撃ボタンからもう一度どうぞ');
  }
});
const pauseBtn = document.getElementById('pause-btn');
const pausePanel = document.getElementById('pause-panel');
// Pause panel (round-7): pausing opens a small panel with 再開 /
// ベイルアウト instead of just a center message — bail-out moved here
// from the removed always-visible 脱出 button.
function togglePause() {
  try {
    if (game.state === 'playing') { game.state = 'paused'; pauseBtn.textContent = '▶'; pausePanel.classList.remove('hidden'); updatePauseFps(); }
    else if (game.state === 'paused') { game.state = 'playing'; pauseBtn.textContent = '⏸'; pausePanel.classList.add('hidden'); ui.centerMsg('再開！', 600); }
  } catch (e) { console.error('togglePause failed:', e); } // state/text are set before any UI call, so no dead state
}
pauseBtn.addEventListener('click', togglePause);
document.getElementById('pause-resume-btn').addEventListener('click', () => { if (game.state === 'paused') togglePause(); });
document.getElementById('pause-bail-btn').addEventListener('click', () => {
  if (game.state !== 'paused') return;
  pausePanel.classList.add('hidden'); pauseBtn.textContent = '⏸';
  game.state = 'playing'; // bailOut() only fires from 'playing'; it drives the normal end screen
  game.bailOut(true);
});
// Return to title (user request: there was no way back to the title
// mid-game). Settles the mission through the SAME path as bail-out —
// settleMission(false): points / stage records applied exactly once
// (the `settled` flag makes the end-screen call a no-op), no clear
// bonus — then clears the field (same cleanup as direct retry) and
// reopens the title with stage select / rank / loadout refreshed from
// the save. Wired in the pause panel AND on the end screen, which
// previously offered only 再出撃. The main HUD gains no new buttons.
function backToTitle() {
  game.settleMission(false);
  for (const e of game.enemies) e.dispose();
  game.enemies = []; game.boss = null; game.bossesAlive = 0;
  for (const h of game.hostile) disposeHostile(h);
  game.hostile = [];
  game.triggers.clearField();
  game.score = 0; game.kills = 0; game.elapsed = 0; game.damageTaken = 0; game.phase = 'soldiers';
  game.attackers = new Set(); game.lockTarget = null; game.bagwormActive = false;
  game.player.reset(new THREE.Vector3(0, 0, 14));
  prevHp = 100; camYaw = Math.PI; camPitch = 0.32; camPos.set(0, 4, 24);
  hint.step = 0; hint.t = 0; hint.done = false;
  ui.hideBossBar();
  ui.hud.classList.add('hidden');
  document.getElementById('touch-controls').classList.add('hidden');
  document.getElementById('end-screen').classList.add('hidden');
  pausePanel.classList.add('hidden'); pauseBtn.textContent = '⏸';
  game.state = 'title'; started = false;
  const btn = document.getElementById('start-btn'); if (btn) btn.textContent = 'トリガーオン — 出撃';
  document.getElementById('title-screen').classList.remove('hidden');
  refreshTitleMeta();
}
document.getElementById('pause-title-btn').addEventListener('click', () => { if (game.state === 'paused') backToTitle(); });
document.getElementById('end-title-btn').addEventListener('click', () => { if (game.state === 'ended') backToTitle(); });
addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); });
// ---------- title: rank line / stage select / loadout editor (round-10) ----------
function refreshTitleMeta() {
  if (!game.save) return;
  const pts = game.save.points, r = rankFor(pts), nx = nextRank(pts);
  const rankLine = document.getElementById('rank-line');
  if (rankLine) rankLine.textContent = `ランク ${r.id} — ${pts} pt` + (nx ? `（あと ${nx.min - pts} pt でランク ${nx.id}）` : '（最高ランク到達）');
  document.querySelectorAll('.stage-btn').forEach(b => {
    const id = b.dataset.stage;
    const unlocked = isStageUnlocked(game.save, id);
    const st = game.save.stages[id];
    b.disabled = !unlocked;
    b.classList.toggle('selected', game.selectedStage === id);
    b.classList.toggle('locked', !unlocked);
    const sub = b.querySelector('.stage-sub');
    if (sub) sub.textContent = !unlocked
      ? '🔒 ' + (id === '2' ? 'Stage 1 クリアで解放' : 'Stage 2 クリアで解放')
      : st?.cleared ? `クリア済み — ベスト ${st.bestScore} / ランク ${st.bestRank || '-'}`
      : '未クリア';
  });
  // Sub-trigger buttons exist only while the trigger is equipped.
  const bw = document.getElementById('btn-bagworm');
  if (bw) bw.style.display = game.loadout.sub.includes('bagworm') ? '' : 'none';
  const sh = document.getElementById('btn-shield');
  if (sh) sh.style.display = game.loadout.sub.includes('shield') ? '' : 'none';
  // Preset quick-apply (round-12): one tap on the title applies a saved
  // loadout preset (locked entries drop to null with a notice).
  const pq = document.getElementById('preset-quick');
  if (pq && game.save.presets) {
    pq.innerHTML = game.save.presets.map((pr, i) =>
      `<button type="button" class="preset-btn" data-i="${i}" ${pr.loadout ? '' : 'disabled'}>${pr.name}${pr.loadout ? '' : '（未保存）'}</button>`).join('');
    pq.querySelectorAll('.preset-btn').forEach(b => b.addEventListener('click', () => applyPresetQuick(+b.dataset.i)));
  }
}
function applyPresetQuick(i) {
  const res = applyPreset(game.save, i);
  const msg = document.getElementById('preset-msg');
  if (!res) { if (msg) msg.textContent = 'そのプリセットはまだ保存されていません'; return; }
  game.save.loadout = res.loadout;
  game.loadout = res.loadout;
  persistSave(game.save);
  applyLoadout();
  if (msg) msg.textContent = `プリセット「${game.save.presets[i].name}」を適用しました` +
    (res.dropped.length ? `（未解放のため外れたトリガー：${res.dropped.join('、')}）` : '');
}
document.querySelectorAll('.stage-btn').forEach(b => b.addEventListener('click', () => {
  const id = b.dataset.stage;
  if (!isStageUnlocked(game.save, id)) return;
  game.selectedStage = id; game.stage = stageDef(id);
  refreshTitleMeta();
}));
// Loadout editor: tap a slot, then pick from that side's pool. Locked
// triggers show 🔒 + their condition and cannot be picked; a trigger
// already set in another slot of the same side is disabled (no dupes).
let loDraft = null, loSel = null, loPresetSel = 0;
const loPanel = document.getElementById('loadout-panel');
function renderEditor() {
  const err = document.getElementById('lo-error'); if (err) err.textContent = '';
  const renderSide = (elId, side) => {
    const el = document.getElementById(elId);
    const pool = side === 'main' ? MAIN_TRIGGERS : SUB_TRIGGERS;
    el.innerHTML = loDraft[side].map((id, i) => {
      const t = id ? pool.find(x => x.id === id) : null;
      const sel = loSel && loSel.side === side && loSel.idx === i ? ' sel' : '';
      return `<button type="button" class="lo-slot${t ? '' : ' empty'}${sel}" data-i="${i}">${t ? t.name : '（空き）'}</button>`;
    }).join('');
    el.querySelectorAll('.lo-slot').forEach(b => b.addEventListener('click', () => { loSel = { side, idx: +b.dataset.i }; renderEditor(); }));
  };
  renderSide('lo-main-slots', 'main'); renderSide('lo-sub-slots', 'sub');
  const picker = document.getElementById('lo-picker');
  if (!loSel) { picker.innerHTML = '<div class="lo-hint">スロットを選ぶと、セットできるトリガーが表示されます</div>'; }
  else {
    const pool = loSel.side === 'main' ? MAIN_TRIGGERS : SUB_TRIGGERS;
    const cur = loDraft[loSel.side][loSel.idx];
    let html = pool.map(t => {
      const un = isUnlocked(game.save, t);
      const used = cur !== t.id && loDraft[loSel.side].includes(t.id);
      return `<button type="button" class="lo-opt" data-id="${t.id}" ${(!un || used) ? 'disabled' : ''}>${un ? '' : '🔒 '}${t.name}<span>${t.desc}${un ? (used ? ' — セット済み' : '') : ' — ' + (t.unlock?.text || '')}</span></button>`;
    }).join('');
    html += '<button type="button" class="lo-opt clear" data-id="">（外す）<span>スロットを空ける</span></button>';
    picker.innerHTML = html;
    picker.querySelectorAll('.lo-opt').forEach(b => b.addEventListener('click', () => { loDraft[loSel.side][loSel.idx] = b.dataset.id || null; renderEditor(); }));
  }
  const note = document.getElementById('lo-note');
  if (note) {
    const notes = ['※ グラスホッパーは標準装備です（二段ジャンプは常に使えます）'];
    if (!loDraft.sub.includes('shield')) notes.push('※ シールド未セット：盾ボタンは使えません');
    if (loDraft.sub.includes('senku') && !loDraft.main.includes('kogetsu')) notes.push('※ 旋空は弧月をメインにセットしたときだけ効きます');
    note.textContent = notes.join('\n');
  }
  // Preset tabs (round-12): the selected preset's name shows in the
  // name field (unless the user is mid-typing in it).
  const tabs = document.getElementById('lo-presets');
  if (tabs && game.save.presets) {
    tabs.innerHTML = game.save.presets.map((pr, i) =>
      `<button type="button" class="lo-slot${i === loPresetSel ? ' sel' : ''}" data-i="${i}">${pr.name}${pr.loadout ? '' : '（空）'}</button>`).join('');
    tabs.querySelectorAll('.lo-slot').forEach(b => b.addEventListener('click', () => { loPresetSel = +b.dataset.i; renderEditor(); }));
    const nameIn = document.getElementById('lo-preset-name');
    if (nameIn && document.activeElement !== nameIn) nameIn.value = game.save.presets[loPresetSel].name;
  }
}
document.getElementById('lo-preset-save').addEventListener('click', () => {
  const msg = document.getElementById('lo-preset-msg');
  if (!loDraft.main.some(Boolean)) { if (msg) msg.textContent = 'メインに攻撃トリガーを1つ以上セットしてから保存してください'; return; }
  const nameIn = document.getElementById('lo-preset-name');
  const name = (nameIn.value || '').trim().slice(0, 12) || ('編成' + (loPresetSel + 1));
  game.save.presets[loPresetSel] = { name, loadout: sanitizeLoadout(loDraft) };
  persistSave(game.save);
  if (msg) msg.textContent = `プリセット「${name}」に現在の編成を保存しました`;
  renderEditor(); refreshTitleMeta();
});
document.getElementById('lo-preset-apply').addEventListener('click', () => {
  const msg = document.getElementById('lo-preset-msg');
  const res = applyPreset(game.save, loPresetSel);
  if (!res) { if (msg) msg.textContent = 'そのプリセットはまだ保存されていません'; return; }
  loDraft = { main: [...res.loadout.main], sub: [...res.loadout.sub] };
  loSel = null;
  if (msg) msg.textContent = `プリセット「${game.save.presets[loPresetSel].name}」を編成に読み込みました` +
    (res.dropped.length ? `（未解放のため外れたトリガー：${res.dropped.join('、')}）` : '');
  renderEditor();
});
function applyLoadout() {
  game.triggers.setLoadout(game.loadout);
  ui.buildSlots();
  refreshTitleMeta();
}
document.getElementById('loadout-btn').addEventListener('click', () => {
  loDraft = { main: [...game.loadout.main], sub: [...game.loadout.sub] };
  loSel = null;
  const pm = document.getElementById('lo-preset-msg'); if (pm) pm.textContent = '';
  renderEditor();
  loPanel.classList.remove('hidden');
});
document.getElementById('lo-close-btn').addEventListener('click', () => loPanel.classList.add('hidden'));
document.getElementById('lo-save-btn').addEventListener('click', () => {
  const err = document.getElementById('lo-error');
  const all = [...loDraft.main, ...loDraft.sub].filter(Boolean);
  if (new Set(all).size !== all.length) { err.textContent = '同じトリガーを複数セットできません'; return; }
  if (!loDraft.main.some(Boolean)) { err.textContent = 'メインに攻撃トリガーを1つ以上セットしてください'; return; }
  game.save.loadout = { main: [...loDraft.main], sub: [...loDraft.sub] };
  game.loadout = game.save.loadout;
  persistSave(game.save);
  applyLoadout();
  loPanel.classList.add('hidden');
  ui.centerMsg('トリガーセットを保存しました', 900);
});
refreshTitleMeta();

const hint = { step: 0, t: 0, done: false };
function startMission() {
  const def = stageDef(game.selectedStage);
  game.stage = def;
  game.state = 'playing'; game.phase = 'soldiers';
  game.waveIndex = 0; game.settled = false; game.lastResult = null;
  game.bossesAlive = 0; game.boss = null; game.boss2Spawned = def.boss.count < 2; game.bossPhaseT = 0;
  game.enemies = [];
  game.spawnCurrentWave();
  game.targetKills = def.waves.reduce((n, w) => n + w.length, 0); // total soldiers across all waves
  game.graceT = 3; // 3 seconds: enemies approach but cannot damage the player
  game.attackers = new Set(); game.lockTarget = null;
  if (matchMedia('(pointer: coarse)').matches) document.getElementById('touch-controls').classList.remove('hidden');
  ui.showHud(); ui.centerMsg(def.name + ' — トリガーオン！', 1500);
  ui.setHint('① 左側を触って移動しよう');
}
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); syncPostSize(); }
addEventListener('resize', resize); resize();

// ---------- loop ----------
const clock = new THREE.Clock();
let prevHp = 100;
let prevAttackHeld = false;
let fpsAcc = 0;
// FPS readout lives ONLY in the pause panel (round-13) — the user's
// own perf check without HUD clutter.
function updatePauseFps() {
  const el = document.getElementById('pause-fps');
  if (!el || pausePanel.classList.contains('hidden')) return;
  const modeLabel = qualityMode === 'auto' ? `自動（解像度 x${PR_STEPS[prLevel]}）` : qualityMode === 'high' ? '高' : '低';
  el.textContent = `FPS: ${displayFps} / 画質: ${modeLabel}`;
}
function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.1); // 0.1 clamp: Node sim verified AI/physics/projectiles stay stable at dt=0.1, and slow devices dilate half as much as with 0.05
  // hitstop freezes the world briefly; slow-mo scales time
  if (effects.hitstop > 0) effects.hitstop -= rawDt;
  const timeScale = effects.hitstop > 0 ? 0 : (effects.slowmo > 0 ? 0.32 : 1);
  const dt = rawDt * timeScale;
  const t = clock.elapsedTime;
  if (world?.userData.update) world.userData.update(t);
  if (game.state === 'playing' && dt > 0) {
    game.elapsed += dt;
    if (game.graceT > 0) game.graceT -= dt;
    pollKeys();
    if (attackHeld) game.triggers.attack(game.enemies);
    // Shooter charge release (round-12): the falling edge of the attack
    // input — from ANY source (touch button, mouse, J key) — fires the
    // formed cube at its accumulated charge.
    if (prevAttackHeld && !attackHeld) game.triggers.attackRelease(game.enemies);
    prevAttackHeld = attackHeld;
    game.triggers.setShield(shieldHeld);
    game.player.update(dt, input, camYaw);
    game.triggers.update(dt, game.enemies);
    game.tickBoss(dt);
    if (!shotFreeze) for (const e of game.enemies) e.update(dt, game);
    game.enemies = game.enemies.filter(e => e.alive || e.isBoss === false ? e.alive : false);
    if (game.lockTarget && (!game.lockTarget.alive || game.lockTarget.pos.distanceTo(game.player.pos) > 35)) game.lockTarget = null; // lock drops on death / out of range
    // hostile projectiles
    for (let i = game.hostile.length - 1; i >= 0; i--) {
      const h = game.hostile[i]; h.life -= dt;
      const hPrev = h.mesh.position.clone();
      h.mesh.position.addScaledVector(h.vel, dt);
      // Round-15: hostile cubes are blocked by buildings too — the same
      // segment sweep as the player's shots (triggers.firstWallHit);
      // they burst on the wall face instead of flying through.
      const wt = firstWallHit(hPrev, h.mesh.position, 0.15);
      if (wt >= 0) { h.mesh.position.lerpVectors(hPrev, h.mesh.position, wt); effects.burst(h.mesh.position, 0xffcf3f, 6, 3, 0.3, 0); h.life = 0; }
      effects.trail(h.mesh.position, 0xffcf3f);
      // Hostile hit test (round-9): distance to the player's TORSO SEGMENT
      // (vertical line x/z = player pos, y in [0.3, PLAYER_HURT_H]) must be
      // <= PLAYER_HURT_R + projR(0.25) — was a 1.0 sphere around one point.
      const pp = game.player.pos, hp = h.mesh.position;
      if (Math.hypot(hp.x - pp.x, hp.z - pp.z) < PLAYER_HURT_R + 0.25 && hp.y > pp.y + 0.3 - 0.25 && hp.y < pp.y + PLAYER_HURT_H + 0.25) { game.player.takeDamage(h.dmg, h.mesh.position, game); h.life = 0; }
      if (h.life <= 0) { disposeHostile(h); game.hostile.splice(i, 1); }
    }
    if (game.player.hp < prevHp) game.damageTaken += prevHp - game.player.hp;
    prevHp = game.player.hp;
    ui.update(game);
  }
  // hint sequence: move -> attack -> trigger switching, then fade away
  if (game.state === 'playing' && !hint.done) {
    hint.t += rawDt;
    const moved = Math.hypot(input.x, input.z) > 0.3 || Math.hypot(game.player.vel.x, game.player.vel.z) > 2;
    if (hint.step === 0 && moved) { hint.step = 1; ui.setHint('② 敵に近づいて「攻撃」を連打！（シューターは長押しで大きな弾）'); }
    else if (hint.step === 1 && (game.kills > 0 || game.player.combo >= 3)) { hint.step = 2; hint.slot0 = game.triggers.current; ui.setHint('③ 「入替」ボタンや下のスロットでトリガーを切り替えよう'); }
    else if (hint.step === 2 && game.triggers.current !== hint.slot0) { hint.done = true; ui.setHint('矢印が次の敵を指しているよ →'); setTimeout(() => ui.setHint(null), 2600); }
    else if (hint.t > 45) { hint.done = true; ui.setHint(null); }
  }
  // FPS tracking + dynamic resolution (round-13, auto mode only).
  // EMA over frame times; steps at most every 2s; down when sustained
  // <45fps, up only after 4s sustained >57fps (hysteresis). The lowest
  // step also drops shadows and halves effect particle counts. Fixed
  // 高/低 modes never move. Gameplay timing is untouched — only the
  // renderer's pixel ratio / shadow toggle change.
  if (rawDt > 0) emaFps += ((1 / rawDt) - emaFps) * 0.05;
  fpsAcc += rawDt;
  if (fpsAcc >= 0.5) { displayFps = Math.round(emaFps); fpsAcc = 0; updatePauseFps(); }
  if (qualityMode === 'auto' && game.state === 'playing') {
    const now = perfNow();
    if (emaFps > 57) prUpTime += rawDt; else prUpTime = 0;
    if (now - prLastStep >= 2) {
      if (emaFps < 45 && prLevel < PR_STEPS.length - 1) {
        prLevel++; prLastStep = now; prUpTime = 0;
        renderer.setPixelRatio(PR_STEPS[prLevel]);
        if (prLevel >= PR_STEPS.length - 1) { if (world?.userData?.sun) world.userData.sun.castShadow = false; effects.setParticleScale(0.5); }
        updateBloomPolicy(); syncPostSize(); // round-17: lowest step also drops bloom (auto policy)
        ui.centerMsg('画質を自動調整しました', 900);
      } else if (emaFps > 57 && prUpTime >= 4 && prLevel > 0) {
        prLevel--; prLastStep = now; prUpTime = 0;
        renderer.setPixelRatio(PR_STEPS[prLevel]);
        if (world?.userData?.sun) world.userData.sun.castShadow = true;
        if (prLevel < PR_STEPS.length - 1) effects.setParticleScale(1);
        updateBloomPolicy(); syncPostSize();
      }
    }
  }
  effects.update(rawDt);
  // Camera (round-7): the view direction NEVER moves on its own — camYaw /
  // camPitch are written only by the drag handlers. What remains here is
  // position-only work: the camera translates with the player, its desired
  // distance is shortened when the endpoint is inside a building, and after
  // smoothing the position is resolved AGAIN (pulled toward the player
  // anchor while inside geometry) so it can never sit inside a building
  // rendering black. (Removed this round: the auto-recenter lerp behind
  // the player and the lock-on camera yaw assist.)
  if (game.player) {
    const p = game.player.pos;
    // Lock-on diamond marker: hover + spin above the target.
    const lt2 = game.lockTarget && game.lockTarget.alive && game.state === 'playing' ? game.lockTarget : null;
    lockMarker.visible = !!lt2;
    if (lt2) {
      lockMarker.position.set(lt2.pos.x, lt2.pos.y + lt2.aimHeight + 1.8 + Math.sin(perfNow() * 5) * 0.16, lt2.pos.z);
      lockMarker.rotation.y += rawDt * 3.2;
    }
    game.camYaw = camYaw;
    game.camPitch = camPitch; // triggers.js aims free shots along the camera (round-12)
    let cx = 0, cz = 0, cy = 0;
    for (const d of [7.2, 5.6, 4.2, 3.0, 2.2]) {
      cx = p.x - Math.sin(camYaw) * Math.cos(camPitch) * d;
      cz = p.z - Math.cos(camYaw) * Math.cos(camPitch) * d;
      cy = p.y + 2.6 + Math.sin(camPitch) * 4.5;
      if (!camBlockedAt(cx, cz, cy)) break;
    }
    const targetFov = game.player.dashTime > 0 ? 74 : 62;
    camera.fov += (targetFov - camera.fov) * Math.min(1, rawDt * 9); camera.updateProjectionMatrix();
    const shake = effects.shake;
    const snap = dragging || camTouchId !== null ? 16 : 10; // track faster while the user is dragging
    camPos.x += (cx - camPos.x) * Math.min(1, rawDt * snap);
    camPos.y += (cy - camPos.y) * Math.min(1, rawDt * snap);
    camPos.z += (cz - camPos.z) * Math.min(1, rawDt * snap);
    // resolve: never render from inside a building / under the ground
    const anchor = new THREE.Vector3(p.x, p.y + 2.3, p.z);
    let guard = 0;
    while (guard++ < 10 && camBlockedAt(camPos.x, camPos.z, camPos.y)) camPos.lerp(anchor, 0.4);
    if (camBlockedAt(camPos.x, camPos.z, camPos.y)) camPos.copy(anchor);
    const minY = groundHeightAt(camPos.x, camPos.z, camPos.y + 60) + 0.55;
    if (camPos.y < minY && !camBlockedAt(camPos.x, camPos.z, minY)) camPos.y = minY;
    if (camPos.y < 0.55) camPos.y = 0.55;
    camera.position.set(camPos.x + (Math.random() - .5) * shake * 0.5, camPos.y + (Math.random() - .5) * shake * 0.5, camPos.z);
    camera.lookAt(p.x, p.y + 1.6, p.z);
  }
  if (shotCam) { camera.position.copy(shotCam.pos); camera.lookAt(shotCam.look); } // ?shot=1 stills only
  // Round-17: bloom path when the composer is live and policy allows;
  // otherwise the exact pre-r17 plain render. info.reset() pairs with
  // autoReset=false (set once below) so __shot.drawCalls() can report
  // a whole frame's calls, composer passes included.
  renderer.info.reset();
  if (composer && bloomOn) composer.render();
  else renderer.render(scene, camera);
}
animate();

// Module fully booted (listeners attached, loop running). Tell the inline
// fallback script in index.html, and honor a start tap that arrived while
// this module was still loading.
window.__moduleBooted = true;
if (window.__startRequested) startGame();

// ---------- round-14 screenshot hook (?shot=1 ONLY) ----------
// Inert in normal play (no query param, no window.__shot). The headless
// screenshot harness uses it to: start a mission instantly, freeze the
// soldiers mid-scene, stage a one-of-each line-up beside the player, and
// pin the camera for close-ups. Purely a visual-review aid for stills.
if (new URLSearchParams(location.search).get('shot') === '1') {
  window.__shot = {
    game,
    status: () => getModelStatus(),
    drawCalls: () => renderer.info.render.calls,
    post: () => ({ composer: !!composer, bloomOn, quality: qualityMode }),
    usingGLB: () => !!(game.player && game.player.usingGLB),
    start: () => startGame(),
    freeze: (v = true) => { shotFreeze = v; },
    cam: (x, y, z, lx, ly, lz) => { shotCam = { pos: new THREE.Vector3(x, y, z), look: new THREE.Vector3(lx, ly, lz) }; },
    camOff: () => { shotCam = null; },
    lineup: () => {
      const P = game.player.pos;
      const fresh = spawnWave(scene, [
        ['marmod', P.x - 4.6, P.z - 3.4],
        ['rabbit', P.x - 1.6, P.z - 4.4],
        ['bamster', P.x + 3.4, P.z - 4.0],
        ['ilgar', P.x + 0.8, P.z - 5.4],
      ]);
      for (const e of fresh) {
        if (e.type === 'ilgar') e.pos.y = 5.4;
        e.spawnT = 0; e.group.scale.setScalar(1);
        e.group.rotation.y = Math.atan2(P.x - e.pos.x, P.z - e.pos.z); // face the player
        game.enemies.push(e);
      }
      shotFreeze = true;
      return fresh.length;
    },
  };
}
