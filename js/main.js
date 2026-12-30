// main.js — game glue: renderer/camera, input (PC + touch, any orientation),
// mission phases, hostile projectiles, bail out, hitstop/slow-mo timescale.
import * as THREE from 'three';
import { buildWorld, BOSS_POS, groundHeightAt, collidesAt } from './world.js';
import { Player } from './player.js';
import { TriggerSystem } from './triggers.js';
import { spawnWave, spawnBoss } from './enemies.js';
import { Effects } from './effects.js';
import { UI } from './ui.js';
import { audio } from './audio.js';

const canvas = document.getElementById('game-canvas');
const quality = () => (document.querySelector('input[name="quality"]:checked')?.value || 'high');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);

const game = {
  state: 'title', phase: 'soldiers', camYaw: Math.PI, score: 0, kills: 0, targetKills: 12,
  elapsed: 0, damageTaken: 0, enemies: [], boss: null, hostile: [],
  camera, scene,
  onPlayerHitEnemy(e, dmg) { this.score += Math.round(dmg); this.player.registerHit(dmg); },
  onEnemyKilled(e) {
    this.score += e.score; this.kills++;
    if (e.isBoss) { this.phase = 'done'; setTimeout(() => this.finish(true), 900); }
    else if (this.kills >= this.targetKills && this.phase === 'soldiers') this.startBossPhase();
  },
  startBossPhase() {
    this.phase = 'boss'; this.boss = spawnBoss(scene); this.enemies.push(this.boss);
    this.ui.centerMsg('⚠ ラービット出現', 2200); audio.alarm();
    this.ui.updateBossBar(this.boss);
  },
  enemyShoot(from, speed, dmg) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshBasicMaterial({ color: 0xffcf3f }));
    mesh.position.copy(from.pos).y += from.aimHeight; scene.add(mesh);
    const dir = this.player.pos.clone().setY(this.player.pos.y + 1.1).sub(mesh.position).normalize();
    this.hostile.push({ mesh, vel: dir.multiplyScalar(speed), dmg, life: 3 });
  },
  bailOut(manual = true) {
    if (this.state !== 'playing') return;
    this.state = 'ended'; audio.bailout();
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 30, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    pillar.position.copy(this.player.pos).y += 15; scene.add(pillar);
    this.effects.ring(this.player.pos, 0x9fe8ff, 3);
    setTimeout(() => this.ui.showEnd(false, this), 700);
  },
  finish(clear) { if (this.state !== 'playing') return; this.state = 'ended'; this.ui.showEnd(clear, this); },
};
window.__game = game;

let world, effects, ui;
function initWorld() {
  const q = quality();
  renderer.setPixelRatio(q === 'high' ? Math.min(devicePixelRatio, 2) : 1);
  renderer.shadowMap.enabled = q === 'high';
  world = buildWorld(scene, q);
  effects = new Effects(scene); game.effects = effects;
  game.player = new Player(scene, effects);
  ui = new UI(); game.ui = ui;
  game.triggers = new TriggerSystem(scene, game.player, effects, game);
}
initWorld();

// ---------- input ----------
const input = { x: 0, z: 0, sprint: false };
const keys = {};
let attackHeld = false, shieldHeld = false;
addEventListener('keydown', e => {
  if (e.repeat) return; keys[e.code] = true;
  if (game.state !== 'playing') return;
  const p = game.player, t = game.triggers;
  if (e.code === 'Space') { e.preventDefault(); p.jump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') p.tryDash(currentMoveDir());
  if (e.code === 'KeyJ') attackHeld = true;
  if (e.code === 'KeyF') shieldHeld = true;
  if (e.code === 'KeyK') t.skill(game.enemies);
  if (e.code === 'KeyL') t.burst(game.enemies);
  if (e.code === 'KeyG') p.tryGrasshopper();
  if (e.code === 'KeyR') game.bailOut(true);
  if (e.code === 'KeyE') t.cycle();
  if (e.code.startsWith('Digit')) { const n = +e.code.slice(5); if (n >= 1 && n <= 4) t.switchTo(n - 1); }
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyJ') attackHeld = false; if (e.code === 'KeyF') shieldHeld = false; });
function currentMoveDir() {
  const v = new THREE.Vector3(input.x, 0, input.z);
  if (v.lengthSq() < 0.01) v.set(Math.sin(game.player.yaw), 0, Math.cos(game.player.yaw));
  return v.normalize();
}
function pollKeys() {
  joy.x += (joy.tx - joy.x) * 0.35; joy.z += (joy.tz - joy.z) * 0.35; // smooth acceleration
  if (Math.abs(joy.x) < 0.01) joy.x = 0; if (Math.abs(joy.z) < 0.01) joy.z = 0;
  input.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  input.z = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + joy.z;
  const l = Math.hypot(input.x, input.z); if (l > 1) { input.x /= l; input.z /= l; }
  input.sprint = !!keys.KeyW && !!keys.ShiftLeft && false; // sprint reserved; dash covers burst speed
}
// camera: manual drag OR auto-follow behind the player (drag is optional)
let camYaw = Math.PI, camPitch = 0.32, dragging = false, lastPX = 0, lastPY = 0, lastDragT = -10;
const camPos = new THREE.Vector3(0, 4, 24);
canvas.addEventListener('pointerdown', e => { lastPX = e.clientX; lastPY = e.clientY; if (e.pointerType === 'mouse') { dragging = true; canvas.setPointerCapture(e.pointerId); if (e.button === 0 && game.state === 'playing') attackHeld = true; } });
canvas.addEventListener('pointermove', e => {
  if (!dragging || e.pointerType !== 'mouse') return;
  const dx = e.clientX - lastPX, dy = e.clientY - lastPY; lastPX = e.clientX; lastPY = e.clientY;
  if (Math.abs(dx) + Math.abs(dy) > 2) lastDragT = perfNow();
  camYaw -= dx * 0.0052; camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.004, -0.12, 1.05);
});
// touch camera drag: right half of the screen, handled in the joy-zone pointer logic below
addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') return; dragging = false; if (!keys.KeyJ) attackHeld = false; });
addEventListener('pointercancel', () => { dragging = false; });
document.addEventListener('contextmenu', e => { if (game.state === 'playing') e.preventDefault(); });
document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());
function perfNow() { return performance.now() / 1000; }

// ---- dynamic-origin joystick: appears where the left thumb lands ----
const joy = { x: 0, z: 0, tx: 0, tz: 0 };
const joyZone = document.getElementById('joy-zone'), joyBase = document.getElementById('joy-base'), joyKnob = document.getElementById('joy-knob');
let joyId = null, joyCX = 0, joyCY = 0;
const JOY_R = 62, JOY_DEAD = 0.16;
joyZone.addEventListener('pointerdown', e => {
  if (joyId !== null) return;
  joyId = e.pointerId; joyCX = e.clientX; joyCY = e.clientY;
  joyBase.style.left = joyCX + 'px'; joyBase.style.top = joyCY + 'px';
  joyBase.classList.add('active'); joyKnob.style.transform = 'translate(-50%,-50%)';
  joyZone.setPointerCapture(joyId); e.preventDefault();
});
joyZone.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
const joyEnd = e => { if (e.pointerId !== joyId) return; joyId = null; joy.tx = joy.tz = 0; joyBase.classList.remove('active'); };
joyZone.addEventListener('pointerup', joyEnd); joyZone.addEventListener('pointercancel', joyEnd);
function moveJoy(e) {
  let dx = (e.clientX - joyCX) / JOY_R, dy = (e.clientY - joyCY) / JOY_R;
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
  lastDragT = perfNow(); camYaw -= dx * 0.006; camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.004, -0.12, 1.05);
});
const camTouchEnd = e => { if (e.pointerId === camTouchId) camTouchId = null; };
canvas.addEventListener('pointerup', camTouchEnd); canvas.addEventListener('pointercancel', camTouchEnd);

function bindHold(id, down, up) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch {} down(); });
  if (up) { el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up); }
  el.addEventListener('contextmenu', e => e.preventDefault());
}
bindHold('btn-attack', () => attackHeld = true, () => attackHeld = false);
bindHold('btn-jump', () => game.state === 'playing' && game.player.jump());
bindHold('btn-dash', () => game.state === 'playing' && game.player.tryDash(currentMoveDir()));
bindHold('btn-switch', () => game.state === 'playing' && game.triggers.cycle());
bindHold('btn-shield', () => shieldHeld = true, () => shieldHeld = false);
bindHold('btn-bail', () => game.state === 'playing' && game.bailOut(true));
bindHold('btn-skill', () => game.state === 'playing' && game.triggers.skill(game.enemies));
bindHold('btn-burst', () => game.state === 'playing' && game.triggers.burst(game.enemies));
if (matchMedia('(pointer: coarse)').matches) document.getElementById('touch-controls').classList.remove('hidden');

// ---------- flow ----------
document.getElementById('start-btn').addEventListener('click', () => {
  audio.init();
  document.getElementById('title-screen').classList.add('hidden');
  startMission();
});
document.getElementById('retry-btn').addEventListener('click', () => location.reload());
const pauseBtn = document.getElementById('pause-btn');
function togglePause() {
  if (game.state === 'playing') { game.state = 'paused'; pauseBtn.textContent = '▶'; ui.centerMsg('一時停止中', 60000); }
  else if (game.state === 'paused') { game.state = 'playing'; pauseBtn.textContent = '⏸'; ui.centerMsg('再開！', 600); }
}
pauseBtn.addEventListener('click', togglePause);
addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); });
const hint = { step: 0, t: 0, done: false };
function startMission() {
  game.state = 'playing'; game.enemies = spawnWave(scene);
  game.targetKills = game.enemies.length;
  ui.showHud(); ui.centerMsg('トリガーオン！', 1500);
  ui.setHint('① 左側を触って移動しよう');
}
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ---------- loop ----------
const clock = new THREE.Clock();
let prevHp = 100;
let fpsAcc = 0, fpsN = 0, qLevel = 0;
const QSTEPS = [Math.min(devicePixelRatio || 1, 2), 1.5, 1.2, 1];
function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  // hitstop freezes the world briefly; slow-mo scales time
  if (effects.hitstop > 0) effects.hitstop -= rawDt;
  const timeScale = effects.hitstop > 0 ? 0 : (effects.slowmo > 0 ? 0.32 : 1);
  const dt = rawDt * timeScale;
  const t = clock.elapsedTime;
  if (world?.userData.update) world.userData.update(t);
  if (game.state === 'playing' && dt > 0) {
    game.elapsed += dt;
    pollKeys();
    if (attackHeld) game.triggers.attack(game.enemies);
    game.triggers.setShield(shieldHeld);
    game.player.update(dt, input, camYaw);
    game.triggers.update(dt, game.enemies);
    for (const e of game.enemies) e.update(dt, game);
    game.enemies = game.enemies.filter(e => e.alive || e.isBoss === false ? e.alive : false);
    // hostile projectiles
    for (let i = game.hostile.length - 1; i >= 0; i--) {
      const h = game.hostile[i]; h.life -= dt; h.mesh.position.addScaledVector(h.vel, dt);
      effects.trail(h.mesh.position, 0xffcf3f);
      if (h.mesh.position.distanceTo(game.player.pos.clone().setY(game.player.pos.y + 1.1)) < 1) { game.player.takeDamage(h.dmg, h.mesh.position, game); h.life = 0; }
      if (h.life <= 0) { scene.remove(h.mesh); game.hostile.splice(i, 1); }
    }
    if (game.player.hp < prevHp) game.damageTaken += prevHp - game.player.hp;
    prevHp = game.player.hp;
    ui.update(game);
  }
  // hint sequence: move -> attack -> skill, then fade away
  if (game.state === 'playing' && !hint.done) {
    hint.t += rawDt;
    const moved = Math.hypot(input.x, input.z) > 0.3 || Math.hypot(game.player.vel.x, game.player.vel.z) > 2;
    if (hint.step === 0 && moved) { hint.step = 1; ui.setHint('② 敵に近づいて「攻撃」を連打！'); }
    else if (hint.step === 1 && (game.kills > 0 || game.player.combo >= 3)) { hint.step = 2; ui.setHint('③ 「スキル」も使ってみよう（緑のボタン）'); }
    else if (hint.step === 2 && game.triggers.skillCd > 0) { hint.done = true; ui.setHint('矢印が次の敵を指しているよ →'); setTimeout(() => ui.setHint(null), 2600); }
    else if (hint.t > 45) { hint.done = true; ui.setHint(null); }
  }
  // FPS auto quality: step down pixel ratio / shadows if the device struggles
  fpsAcc += rawDt; fpsN++;
  if (fpsAcc >= 2.5) {
    const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (game.state === 'playing' && fps < 38 && qLevel < QSTEPS.length - 1) {
      qLevel++; renderer.setPixelRatio(QSTEPS[qLevel]);
      if (qLevel >= QSTEPS.length - 1) renderer.shadowMap.enabled = false;
      ui.centerMsg('画質を自動調整しました', 900);
    }
  }
  effects.update(rawDt);
  // camera: auto-follow behind the player while moving (manual drag wins for 2.5s),
  // smoothed position, shortened/raised when a building would block the view
  if (game.player) {
    const p = game.player.pos, pl = game.player;
    const moving = Math.hypot(pl.vel.x, pl.vel.z) > 2.2 && perfNow() - lastDragT > 2.5;
    if (moving && game.state === 'playing') {
      let dy = pl.yaw - camYaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      camYaw += dy * Math.min(1, rawDt * 1.6);
      camPitch += (0.30 - camPitch) * Math.min(1, rawDt * 0.8);
    }
    game.camYaw = camYaw;
    let dist = 7.2;
    let cx = 0, cz = 0, cy = 0;
    for (const d of [7.2, 5.6, 4.2, 3.0]) {
      dist = d;
      cx = p.x - Math.sin(camYaw) * Math.cos(camPitch) * dist;
      cz = p.z - Math.cos(camYaw) * Math.cos(camPitch) * dist;
      cy = p.y + 2.6 + Math.sin(camPitch) * 4.5;
      const floorY = groundHeightAt(cx, cz, cy + 30) + 1.0;
      if (!collidesAt(cx, cz, cy - 0.4) && cy >= floorY) break;
      if (d === 3.0) cy = Math.max(cy, floorY);
    }
    const targetFov = game.player.dashTime > 0 ? 74 : 62;
    camera.fov += (targetFov - camera.fov) * Math.min(1, rawDt * 9); camera.updateProjectionMatrix();
    const shake = effects.shake;
    camPos.x += (cx - camPos.x) * Math.min(1, rawDt * 10);
    camPos.y += (cy - camPos.y) * Math.min(1, rawDt * 10);
    camPos.z += (cz - camPos.z) * Math.min(1, rawDt * 10);
    camera.position.set(camPos.x + (Math.random() - .5) * shake * 0.5, camPos.y + (Math.random() - .5) * shake * 0.5, camPos.z);
    camera.lookAt(p.x, p.y + 1.6, p.z);
  }
  renderer.render(scene, camera);
}
animate();
