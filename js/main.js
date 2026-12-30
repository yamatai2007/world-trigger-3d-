// main.js — game glue: renderer/camera, input (PC + touch, any orientation),
// mission phases, hostile projectiles, bail out, hitstop/slow-mo timescale.
import * as THREE from 'three';
import { buildWorld, BOSS_POS } from './world.js';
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
  state: 'title', phase: 'soldiers', score: 0, kills: 0, targetKills: 12,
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
  input.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  input.z = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + joy.z;
  const l = Math.hypot(input.x, input.z); if (l > 1) { input.x /= l; input.z /= l; }
  input.sprint = !!keys.KeyW && !!keys.ShiftLeft && false; // sprint reserved; dash covers burst speed
}
// camera orbit by drag (mouse or touch on canvas)
let camYaw = Math.PI, camPitch = 0.32, dragging = false, lastPX = 0, lastPY = 0;
canvas.addEventListener('pointerdown', e => { dragging = true; lastPX = e.clientX; lastPY = e.clientY; canvas.setPointerCapture(e.pointerId); if (e.pointerType === 'mouse' && e.button === 0 && game.state === 'playing') attackHeld = true; });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  const dx = e.clientX - lastPX, dy = e.clientY - lastPY; lastPX = e.clientX; lastPY = e.clientY;
  // only rotate when drag is meaningful (clicks without move still attack)
  camYaw -= dx * 0.0052; camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.004, -0.15, 1.1);
});
addEventListener('pointerup', () => { dragging = false; attackHeld = keys.KeyJ || false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
// touch joystick
const joy = { x: 0, z: 0 };
const joyEl = document.getElementById('joystick'), knob = document.getElementById('joystick-knob');
let joyId = null;
joyEl.addEventListener('pointerdown', e => { joyId = e.pointerId; joyEl.setPointerCapture(joyId); moveJoy(e); });
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
joyEl.addEventListener('pointerup', () => { joyId = null; joy.x = joy.z = 0; knob.style.transform = 'translate(-50%,-50%)'; });
function moveJoy(e) {
  const r = joyEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  joy.x = dx; joy.z = -dy;
  knob.style.transform = `translate(calc(-50% + ${dx * 32}px), calc(-50% + ${dy * 32}px))`;
}
function bindHold(id, down, up) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); down(); });
  if (up) { el.addEventListener('pointerup', up); el.addEventListener('pointerleave', up); }
}
bindHold('btn-attack', () => attackHeld = true, () => attackHeld = false);
bindHold('btn-jump', () => game.state === 'playing' && game.player.jump());
bindHold('btn-dash', () => game.state === 'playing' && game.player.tryDash(currentMoveDir()));
bindHold('btn-switch', () => game.state === 'playing' && game.triggers.cycle());
bindHold('btn-shield', () => shieldHeld = true, () => shieldHeld = false);
bindHold('btn-bail', () => game.bailOut(true));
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
function startMission() {
  game.state = 'playing'; game.enemies = spawnWave(scene);
  game.targetKills = game.enemies.length;
  ui.showHud(); ui.centerMsg('トリガーオン！', 1500);
}
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ---------- loop ----------
const clock = new THREE.Clock();
let prevHp = 100;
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
  effects.update(rawDt);
  // camera: orbit follow + dash FOV kick + shake
  if (game.player) {
    const p = game.player.pos;
    const dist = 7.2, h = 2.6 + Math.sin(camPitch) * 4.5;
    const cx = p.x - Math.sin(camYaw) * Math.cos(camPitch) * dist;
    const cz = p.z - Math.cos(camYaw) * Math.cos(camPitch) * dist;
    const targetFov = game.player.dashTime > 0 ? 74 : 62;
    camera.fov += (targetFov - camera.fov) * Math.min(1, rawDt * 9); camera.updateProjectionMatrix();
    const shake = effects.shake;
    camera.position.set(cx + (Math.random() - .5) * shake * 0.5, p.y + h, cz + (Math.random() - .5) * shake * 0.5);
    camera.lookAt(p.x, p.y + 1.6, p.z);
  }
  renderer.render(scene, camera);
}
animate();
