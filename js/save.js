// save.js — persistent save (localStorage 'wt3d_save_v1'): trigger loadout
// (canon 8 slots: main x4 + sub x4), rank points, stage records, unlocks.
// Pure data + logic: no game-module imports, so the Node sim can load it
// directly (localStorage access is guarded — absent in Node).
export const SAVE_KEY = 'wt3d_save_v1';

// ---- trigger catalog ------------------------------------------------------
// unlock: null = available from the start; {type:'stage'} / {type:'rank'}
// gate it. `text` is the condition shown in the editor for locked entries.
export const MAIN_TRIGGERS = [
  { id: 'asteroid', name: 'アステロイド', cost: 4, color: 0x66d9ff, kind: 'shot', desc: '分裂キューブ弾', unlock: null },
  { id: 'hound', name: 'ハウンド', cost: 6, color: 0xd8c8ff, kind: 'shot', desc: '追尾キューブ弾', unlock: { type: 'rank', rank: 'B', text: 'ランクBで解放' } },
  { id: 'viper', name: 'バイパー', cost: 5, color: 0x7dffce, kind: 'shot', desc: '曲射キューブ弾', unlock: { type: 'stage', stage: '2', text: 'Stage 2 クリアで解放' } },
  { id: 'meteor', name: 'メテオラ', cost: 9, color: 0xff7a4d, kind: 'shot', desc: '爆発キューブ弾（範囲ダメージ）', unlock: { type: 'rank', rank: 'A', text: 'ランクAで解放' } },
  { id: 'kogetsu', name: '弧月', cost: 3, color: 0xffe97a, kind: 'blade', desc: '黄金の刃', unlock: null },
  { id: 'scorpion', name: 'スコーピオン', cost: 2, color: 0x7dffb0, kind: 'blade', desc: '高速の薄刃', unlock: { type: 'stage', stage: '1', text: 'Stage 1 クリアで解放' } },
  { id: 'raygust', name: 'レイガスト', cost: 4, color: 0xff9a5c, kind: 'blade', desc: '変形する重装刃', unlock: { type: 'rank', rank: 'B', text: 'ランクBで解放' } },
];
// NOTE (round-12): Grasshopper is STANDARD EQUIPMENT now (user-approved
// canon deviation) — the double jump always works, so it left the sub
// pool entirely. Old saves carrying 'grasshopper' in a sub slot are
// migrated by sanitize(): the id is no longer in this pool, so the slot
// simply becomes null and everything else is preserved.
export const SUB_TRIGGERS = [
  { id: 'shield', name: 'シールド', cost: 0, color: 0xa9f2c6, kind: 'sub', desc: '六角バリアを展開', unlock: null },
  { id: 'bagworm', name: 'バグワーム', cost: 0, color: 0xd8dde2, kind: 'sub', desc: '4秒間レーダーから消える', unlock: { type: 'stage', stage: '3', text: 'Stage 3 クリアで解放' } },
  { id: 'senku', name: '旋空', cost: 0, color: 0xfff3b0, kind: 'sub', desc: '弧月の射程が伸びる（パッシブ）', unlock: { type: 'rank', rank: 'A', text: 'ランクAで解放' } },
];
export const ALL_TRIGGERS = [...MAIN_TRIGGERS, ...SUB_TRIGGERS];
export function triggerDef(id) { return ALL_TRIGGERS.find(t => t.id === id) || null; }
export function mainDef(id) { return MAIN_TRIGGERS.find(t => t.id === id) || null; }
export function subDef(id) { return SUB_TRIGGERS.find(t => t.id === id) || null; }

export function defaultLoadout() {
  // Grasshopper is standard equipment (round-12), so the default sub
  // side is just the Shield — the pad works with ANY loadout.
  return { main: ['asteroid', 'kogetsu', null, null], sub: ['shield', null, null, null] };
}
// Validate/repair a raw loadout object against the catalogs: unknown or
// duplicated ids drop to null, sides are padded to 4. Used for the live
// loadout AND for stored presets. (The ≥1-main guarantee is applied by
// sanitize()/applyPreset(), not here, so an all-null preset loadout can
// be told apart from a valid one.)
export function sanitizeLoadout(lo) {
  const fixSide = (arr, pool) => {
    const out = [null, null, null, null];
    if (Array.isArray(arr)) for (let i = 0; i < 4; i++) {
      const id = arr[i];
      if (id && pool.some(t => t.id === id) && !out.includes(id)) out[i] = id;
    }
    return out;
  };
  const src = lo && typeof lo === 'object' ? lo : {};
  return { main: fixSide(src.main, MAIN_TRIGGERS), sub: fixSide(src.sub, SUB_TRIGGERS) };
}

// ---- ranks ------------------------------------------------------------------
export const RANKS = [
  { id: 'C', min: 0 }, { id: 'B', min: 3000 }, { id: 'A', min: 9000 }, { id: 'S', min: 20000 },
];
export function rankFor(points) {
  let r = RANKS[0];
  for (const k of RANKS) if (points >= k.min) r = k;
  return r;
}
export function nextRank(points) {
  for (const k of RANKS) if (points < k.min) return k;
  return null;
}
const RANK_ORDER = { C: 0, B: 1, A: 2, S: 3 };

// ---- stages -------------------------------------------------------------------
// waves: arrays of [type, x, z] spawn spots (soldier phases). boss.count =
// rabbits; boss.escorts = marmods spawning beside the (first) rabbit.
export const STAGES = [
  {
    id: '1', name: 'Stage 1 三門市街地',
    waves: [[
      ['marmod', 30, -20], ['marmod', -34, 30], ['marmod', 40, 34], ['marmod', -44, -26],
      ['bamster', 52, -34], ['bamster', -54, 10], ['bamster', 16, 56],
      ['ilgar', -20, -52], ['ilgar', 58, 16], ['ilgar', 30, -62],
      ['marmod', 62, 40], ['marmod', -60, -48],
    ]],
    boss: { count: 1, escorts: 0 },
  },
  {
    id: '2', name: 'Stage 2 警戒区域',
    waves: [[
      ['marmod', 30, -20], ['marmod', -34, 30], ['marmod', 40, 34], ['marmod', -44, -26], ['marmod', 62, 40],
      ['bamster', 52, -34], ['bamster', -54, 10], ['bamster', 16, 56], ['bamster', -30, -58],
      ['ilgar', -20, -52], ['ilgar', 58, 16], ['ilgar', 30, -62], ['ilgar', -64, -8],
    ]],
    boss: { count: 1, escorts: 2 },
  },
  {
    id: '3', name: 'Stage 3 本部防衛',
    waves: [
      [
        ['marmod', 30, -20], ['marmod', -34, 30], ['marmod', 40, 34], ['marmod', -44, -26],
        ['bamster', 52, -34], ['bamster', -54, 10], ['bamster', 16, 56],
        ['ilgar', -20, -52], ['ilgar', 58, 16], ['ilgar', 30, -62],
      ],
      [
        ['marmod', 30, 30], ['marmod', -28, -24], ['marmod', 48, -8], ['marmod', 64, 18],
        ['bamster', -48, 34], ['bamster', 34, -48],
        ['ilgar', 12, -58], ['ilgar', -58, -30],
      ],
    ],
    boss: { count: 2, escorts: 0 },
  },
];
export function stageDef(id) { return STAGES.find(s => s.id === id) || STAGES[0]; }
export function isStageUnlocked(save, id) {
  if (id === '1') return true;
  if (id === '2') return !!save.stages['1']?.cleared;
  if (id === '3') return !!save.stages['2']?.cleared;
  return false;
}

// ---- loadout presets (round-12) ---------------------------------------------------
// Three named loadout snapshots stored in the save. `loadout: null`
// means "nothing saved in this slot yet". Names are user-editable in
// the editor (short free text, trimmed/capped here).
export const PRESET_COUNT = 3;
export function defaultPresets() {
  return Array.from({ length: PRESET_COUNT }, (_, i) => ({ name: '編成' + (i + 1), loadout: null }));
}
function sanitizePresets(raw) {
  const out = defaultPresets();
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < PRESET_COUNT; i++) {
    const p = raw[i];
    if (!p || typeof p !== 'object') continue;
    const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 12) : out[i].name;
    let loadout = null;
    if (p.loadout) {
      const lo = sanitizeLoadout(p.loadout);
      if (lo.main.some(Boolean)) loadout = lo; // a preset with no main trigger is treated as unsaved
    }
    out[i] = { name, loadout };
  }
  return out;
}
// Resolve a stored preset against the CURRENT unlock state: locked
// entries drop to null (reported in `dropped` so the UI can show a
// notice line). Returns null when the preset slot is empty.
export function applyPreset(save, idx) {
  const pr = save.presets && save.presets[idx];
  if (!pr || !pr.loadout) return null;
  const lo = sanitizeLoadout(pr.loadout);
  const dropped = [];
  for (const side of ['main', 'sub']) {
    for (let i = 0; i < 4; i++) {
      const id = lo[side][i];
      if (id && !isUnlocked(save, triggerDef(id))) { dropped.push(triggerDef(id).name); lo[side][i] = null; }
    }
  }
  if (!lo.main.some(Boolean)) lo.main[0] = 'asteroid'; // never strand the player (all mains locked away)
  return { loadout: lo, dropped };
}

// ---- save shape -----------------------------------------------------------------
export function defaultSave() {
  return { v: 1, loadout: defaultLoadout(), points: 0, stages: {}, presets: defaultPresets() };
}
function sanitize(save) {
  const d = defaultSave();
  if (!save || typeof save !== 'object') return d;
  d.loadout = sanitizeLoadout(save.loadout);
  if (!d.loadout.main.some(Boolean)) d.loadout.main = defaultLoadout().main; // never strand a player with no attack trigger
  d.points = Math.max(0, Math.floor(+save.points) || 0);
  if (save.stages && typeof save.stages === 'object') {
    for (const id of ['1', '2', '3']) {
      const st = save.stages[id];
      if (st) d.stages[id] = { cleared: !!st.cleared, bestScore: Math.max(0, Math.floor(+st.bestScore) || 0), bestRank: st.bestRank || null };
    }
  }
  d.presets = sanitizePresets(save.presets); // old saves (no presets field) get empty presets
  return d;
}
export function loadSave() {
  try {
    if (typeof localStorage === 'undefined') return defaultSave();
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    return sanitize(JSON.parse(raw));
  } catch { return defaultSave(); }
}
export function persistSave(save) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch { /* storage full/blocked: progression just won't persist */ }
}

// ---- unlocks ---------------------------------------------------------------------
export function isUnlocked(save, def) {
  if (!def || !def.unlock) return true;
  const u = def.unlock;
  if (u.type === 'stage') return !!save.stages[u.stage]?.cleared;
  if (u.type === 'rank') return RANK_ORDER[rankFor(save.points).id] >= RANK_ORDER[u.rank];
  return true;
}
export function unlockedIds(save) {
  return new Set(ALL_TRIGGERS.filter(t => isUnlocked(save, t)).map(t => t.id));
}

// ---- mission settlement -------------------------------------------------------------
// Mission evaluation letter (same formula the end screen has always used).
export function missionRankLetter(score, elapsed, damageTaken) {
  const adj = score - Math.floor(elapsed) * 5 - damageTaken * 2;
  return adj > 5200 ? 'S' : adj > 4200 ? 'A' : adj > 3000 ? 'B' : 'C';
}
// Apply a finished mission to the save (mutates save; caller persists).
// Returns everything the end screen / title need to report.
export function applyMissionResult(save, stageId, { score, elapsed = 0, damageTaken = 0, clear }) {
  const earned = score + (clear ? 1000 : 0) + (clear && damageTaken === 0 ? 500 : 0);
  const beforeIds = unlockedIds(save);
  const beforeStages = new Set(STAGES.filter(s => isStageUnlocked(save, s.id)).map(s => s.id));
  const rankBefore = rankFor(save.points).id;
  const letter = clear ? missionRankLetter(score, elapsed, damageTaken) : null;
  save.points += earned;
  if (clear) {
    const st = save.stages[stageId] || (save.stages[stageId] = { cleared: false, bestScore: 0, bestRank: null });
    st.cleared = true;
    if (score > st.bestScore) st.bestScore = score;
    if (!st.bestRank || RANK_ORDER[letter] > RANK_ORDER[st.bestRank]) st.bestRank = letter;
  }
  const rankAfter = rankFor(save.points).id;
  const newUnlocks = ALL_TRIGGERS.filter(t => !beforeIds.has(t.id) && isUnlocked(save, t)).map(t => t.name);
  const stageUnlocked = STAGES.filter(s => !beforeStages.has(s.id) && isStageUnlocked(save, s.id)).map(s => s.name);
  return {
    earned, letter, rankBefore, rankAfter,
    rankUp: RANK_ORDER[rankAfter] > RANK_ORDER[rankBefore],
    newUnlocks, stageUnlocked, totalPoints: save.points,
  };
}
