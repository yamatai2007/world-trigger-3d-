// ui.js — HUD updates, minimap, trigger slots, skill icons, messages, end screens.
import { defaultLoadout, mainDef } from './save.js?v=10';

export class UI {
  constructor() {
    this.el = id => document.getElementById(id);
    this.hud = this.el('hud'); this.hpFill = this.el('hp-fill'); this.trionFill = this.el('trion-fill');
    this.hpText = this.el('hp-text'); this.trionText = this.el('trion-text');
    this.objective = this.el('objective'); this.comboEl = this.el('combo'); this.comboCount = this.el('combo-count');
    this.score = this.el('score'); this.timer = this.el('timer');
    this.slots = this.el('trigger-slots'); this.bossBar = this.el('boss-bar'); this.bossFill = this.el('boss-fill');
    this.center = this.el('center-msg'); this.vignette = this.el('vignette');
    this.burstFill = this.el('burst-fill'); this.burstText = this.el('burst-text');
    this.burstPct = this.el('burst-pct'); // % label on the touch burst button itself (round-6)
    this.skillIcons = this.el('skill-icons');
    this.minimap = this.el('minimap').getContext('2d');
    this.nav = this.el('nav-marker'); this.navArrow = this.el('nav-arrow'); this.navText = this.el('nav-text');
    this.dmgDir = this.el('dmg-dir'); this.dmgDirTimer = null;
    this.hintEl = this.el('hint');
    this.buildSlots(); this.buildSkillIcons();
    this.msgTimer = null;
  }
  buildSlots() {
    // The 4 HUD slots ARE the loadout's MAIN side (round-10): empty
    // slots render dimmed and unselectable; filled ones behave as before.
    // Single-line slots (playtest: name+cost wrapped to 2 lines of tiny text)
    const lo = (window.__game && window.__game.loadout) || defaultLoadout();
    this.slots.innerHTML = lo.main.map((id, i) => {
      const t = id ? mainDef(id) : null;
      return t
        ? `<div class="slot" data-i="${i}"><b>${t.name}</b><span class="cost">${t.cost}</span></div>`
        : `<div class="slot empty" data-i="${i}"><b>—</b><span class="cost">空き</span></div>`;
    }).join('');
    this.slots.querySelectorAll('.slot').forEach(s => s.addEventListener('pointerdown', e => { e.preventDefault(); window.__game?.triggers.switchTo(+s.dataset.i); }));
  }
  buildSkillIcons() {
    this.skillIcons.innerHTML = `<div class="sk-ico" id="sk-skill">スキル<div class="cd hidden"></div></div><div class="sk-ico burst" id="sk-burst">必殺</div>`;
    this.skSkillCd = this.skillIcons.querySelector('#sk-skill .cd');
    this.skBurst = this.skillIcons.querySelector('#sk-burst');
  }
  updateSkillIcons(trig) {
    const cd = Math.max(0, trig.skillCd);
    if (this.skSkillCd) { this.skSkillCd.classList.toggle('hidden', cd <= 0); this.skSkillCd.textContent = cd > 0 ? cd.toFixed(0) : ''; }
  }
  showHud() { this.hud.classList.remove('hidden'); }
  setHint(text) { if (!this.hintEl) return; if (!text) { this.hintEl.classList.add('hidden'); return; } this.hintEl.textContent = text; this.hintEl.classList.remove('hidden'); }
  updateNav(game) {
    // Edge-of-screen navigation marker (playtest defect: the old version was
    // a small pill at top-center and was effectively invisible in play).
    // Now: the target is projected to screen space; if it is on screen the
    // marker floats above it pointing down, otherwise a LARGE arrow is
    // clamped to the screen edge pointing at it, always with a distance pill.
    if (!this.nav) return;
    let target = null, label = '';
    if (game.phase === 'boss' && game.boss?.alive) { target = game.boss.pos; label = 'ラービット'; }
    else { let bd = 1e9; for (const e of game.enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(game.player.pos); if (d < bd) { bd = d; target = e.pos; } } label = '次の敵'; }
    if (!target || !game.camera) { this.nav.classList.add('hidden'); return; }
    this.nav.classList.remove('hidden');
    const dist = Math.hypot(target.x - game.player.pos.x, target.z - game.player.pos.z);
    const v = target.clone(); v.y += 3.0; v.project(game.camera);
    const W = innerWidth, H = innerHeight;
    let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    const behind = v.z > 1;
    let mx, my, dx, dy;
    if (!behind && sx > 80 && sx < W - 80 && sy > 130 && sy < H - 150) {
      mx = sx; my = sy - 58; dx = 0; dy = 1; // on screen: hover above the enemy, point down at it
    } else {
      dx = sx - W / 2; dy = sy - H / 2;
      if (behind) { dx = -dx; dy = -dy; }
      const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const rx = W / 2 - 86, ry = H / 2 - 118; // edge inset; top inset keeps clear of boss bar / timer
      const s = Math.min(rx / Math.max(Math.abs(dx), 1e-4), ry / Math.max(Math.abs(dy), 1e-4));
      mx = W / 2 + dx * s; my = Math.max(124, H / 2 + dy * s);
      if (my > H - 150) my = H - 150;
    }
    this.nav.style.left = mx + 'px'; this.nav.style.top = my + 'px';
    this.navArrow.style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
    this.navText.textContent = dist < 7 ? `${label} が近い！` : `${label} ${Math.round(dist)}m`;
  }
  // Damage-direction indicator (round-5): a red chevron on a ring around
  // screen center, rotated toward the damage source relative to the
  // camera. Forward = up; +angle rotates clockwise toward screen-right,
  // matching world right = (-cosYaw, sinYaw) vs forward = (sinYaw, cosYaw).
  showDamageDir(fromPos, game) {
    if (!this.dmgDir || !fromPos || !game.player) return;
    const p = game.player.pos;
    const dx = fromPos.x - p.x, dz = fromPos.z - p.z;
    const len = Math.hypot(dx, dz); if (len < 0.01) return;
    const yaw = game.camYaw ?? Math.PI;
    const f = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / len;
    const r = (dx * -Math.cos(yaw) + dz * Math.sin(yaw)) / len;
    this.dmgDir.style.transform = `rotate(${Math.atan2(r, f)}rad)`;
    this.dmgDir.style.opacity = '1';
    clearTimeout(this.dmgDirTimer);
    this.dmgDirTimer = setTimeout(() => { this.dmgDir.style.opacity = '0'; }, 800); // ~0.8s on screen, then CSS fade
  }
  centerMsg(text, ms = 1400) {
    this.center.textContent = text; this.center.classList.remove('hidden');
    clearTimeout(this.msgTimer); this.msgTimer = setTimeout(() => this.center.classList.add('hidden'), ms);
  }
  updateBossBar(boss) { this.bossBar.classList.remove('hidden'); this.bossFill.style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%'; }
  hideBossBar() { this.bossBar.classList.add('hidden'); }
  update(game) {
    const p = game.player;
    this.hpFill.style.width = (p.hp / p.maxHp * 100) + '%'; this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    this.trionFill.style.width = (p.trion / p.maxTrion * 100) + '%'; this.trionText.textContent = `${Math.floor(p.trion)}`;
    this.burstFill.style.width = p.burst + '%'; this.burstText.textContent = Math.floor(p.burst) + '%';
    if (this.burstPct) this.burstPct.textContent = Math.floor(p.burst) + '%';
    this.skBurst?.classList.toggle('ready', p.burst >= 100);
    document.getElementById('btn-burst')?.classList.toggle('ready', p.burst >= 100);
    document.getElementById('btn-shield')?.classList.toggle('on', !!p.shielding);
    document.getElementById('btn-lock')?.classList.toggle('on', !!game.lockTarget);
    const bwBtn = document.getElementById('btn-bagworm');
    if (bwBtn) { bwBtn.classList.toggle('on', !!game.bagwormActive); bwBtn.classList.toggle('cd', (game.triggers?.bagwormCd || 0) > 0 && !game.bagwormActive); }
    // Radial cooldown/gauge sweeps on the touch buttons (round-5): the
    // skill button's dark wedge shrinks as its cooldown runs out; the
    // burst button's wedge is the UN-filled part of the burst gauge.
    const skBtn = document.getElementById('btn-skill');
    if (skBtn) skBtn.style.setProperty('--cd', Math.max(0, Math.min(1, game.triggers.skillCd / (game.triggers.skillCdMax || 6))).toFixed(3));
    const buBtn = document.getElementById('btn-burst');
    if (buBtn) buBtn.style.setProperty('--cd', Math.max(0, 1 - p.burst / 100).toFixed(3));
    this.vignette.classList.toggle('lowhp', p.hp < 30 && game.state === 'playing');
    this.comboEl.classList.toggle('hidden', p.combo < 2); this.comboCount.textContent = p.combo;
    this.score.textContent = game.score;
    const s = Math.floor(game.elapsed); this.timer.textContent = `${String(s / 60 | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    this.slots.querySelectorAll('.slot').forEach((s, i) => s.classList.toggle('active', i === game.triggers.current));
    this.updateSkillIcons(game.triggers);
    const waveNote = game.waveTotal > 1 ? `（WAVE ${Math.min((game.waveIndex || 0) + 1, game.waveTotal)} / ${game.waveTotal}）` : '';
    this.objective.innerHTML = game.graceT > 0
      ? `⚠ 敵が接近中… あと <b>${Math.ceil(game.graceT)}</b> 秒は安全`
      : game.phase === 'boss'
      ? `⚠ 警戒区域：ラービットを撃破せよ${game.bossesAlive > 1 ? `（残り ${game.bossesAlive} 体）` : ''}`
      : `ミッション：トリオン兵を撃破 <b>${game.kills} / ${game.targetKills}</b> ${waveNote}${game.kills >= game.targetKills ? '<br>→ 北東の警戒区域へ進め' : ''}`;
    this.updateNav(game);
    this.drawMinimap(game);
  }
  drawMinimap(game) {
    const c = this.minimap, S = 140, half = 100;
    c.clearRect(0, 0, S, S);
    c.fillStyle = 'rgba(6,26,44,.9)'; c.fillRect(0, 0, S, S);
    c.strokeStyle = 'rgba(120,200,255,.25)';
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(S * i / 4, 0); c.lineTo(S * i / 4, S); c.stroke(); c.beginPath(); c.moveTo(0, S * i / 4); c.lineTo(S, S * i / 4); c.stroke(); }
    const px = (x) => (x + half) / (half * 2) * S, pz = (z) => (z + half) / (half * 2) * S;
    c.fillStyle = '#ff5544'; c.fillRect(px(52), pz(-100), px(100) - px(52), pz(-52) - pz(-100)); // forbidden zone
    c.fillStyle = '#53d9ff'; c.fillRect(px(-17), pz(-86), px(17) - px(-17), 8); // HQ
    for (const e of game.enemies) { if (!e.alive) continue; c.fillStyle = e.isBoss ? '#ff2222' : '#ffb03a'; c.beginPath(); c.arc(px(e.pos.x), pz(e.pos.z), e.isBoss ? 5 : 3, 0, 7); c.fill(); }
    const p = game.player; c.save(); c.translate(px(p.pos.x), pz(p.pos.z)); c.rotate(Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)) * -1 + Math.PI);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -6); c.lineTo(4, 5); c.lineTo(-4, 5); c.closePath(); c.fill(); c.restore();
  }
  showEnd(clear, game, result = null) {
    const el = this.el('end-screen'); el.classList.remove('hidden');
    this.el('end-title').textContent = clear ? 'MISSION CLEAR' : 'BAIL OUT';
    let rank = '-';
    if (clear) { const score = game.score - Math.floor(game.elapsed) * 5 - game.damageTaken * 2; rank = score > 5200 ? 'S' : score > 4200 ? 'A' : score > 3000 ? 'B' : 'C'; }
    this.el('rank').textContent = clear ? rank : '—';
    const lines = [
      game.stage ? `ステージ ${game.stage.name}` : '',
      `スコア ${game.score}`,
      `タイム ${this.timer.textContent}`,
      `最大コンボ ${game.player.maxCombo}`,
      `被ダメージ ${Math.round(game.damageTaken)}`,
    ];
    // Progression settlement (round-10): points earned, rank-up, unlocks.
    if (result) {
      lines.push(`獲得ポイント +${result.earned}（累計 ${result.totalPoints} pt）`);
      if (result.rankUp) lines.push(`🎉 ランクアップ！ ${result.rankBefore} → ${result.rankAfter}`);
      else lines.push(`現在ランク ${result.rankAfter}`);
      for (const n of result.newUnlocks) lines.push(`🔓 トリガー解放：${n}`);
      for (const n of result.stageUnlocked) lines.push(`🔓 ステージ解放：${n}`);
    }
    this.el('end-stats').textContent = lines.filter(Boolean).join('\n');
  }
}
