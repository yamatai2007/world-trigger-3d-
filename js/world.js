// world.js — Mikado City: streets, toon buildings w/ rooftops, Border HQ, river+bridge,
// forbidden zone, mountains, lamps. Exports colliders + ground-height helpers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const WORLD_SIZE = 190; // playable half-extent ~ +/-95
const colliders = []; // {minX,maxX,minZ,maxZ,height}
export function getColliders() { return colliders; }
export function groundHeightAt(x, z, y) {
  let g = 0;
  for (const c of colliders) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y >= c.height - 1.2) g = Math.max(g, c.height);
  return g;
}
export function collidesAt(x, z, y) {
  for (const c of colliders) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y < c.height - 1.2) return true;
  return false;
}
// Camera safety: a point is blocked if it sits inside a building footprint
// (with a small margin) below roof level + clearance. Used to pull the
// camera toward the player instead of rendering the inside of a building.
export function camBlockedAt(x, z, y) {
  for (const c of colliders) if (x > c.minX - 0.3 && x < c.maxX + 0.3 && z > c.minZ - 0.3 && z < c.maxZ + 0.3 && y < c.height + 0.6) return true;
  return false;
}

const _grad = (() => { const t = new THREE.DataTexture(new Uint8Array([100, 165, 225, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
function toon(color, opts = {}) { return new THREE.MeshToonMaterial({ color, gradientMap: _grad, ...opts }); }
function noiseTexture(base, flecks, n = 2600, size = 256, wear = false) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d'); c.fillStyle = base; c.fillRect(0, 0, size, size);
  if (wear) { // round-17: large soft wear patches (oil stains / patched asphalt) under the grain
    for (let i = 0; i < 9; i++) {
      const x = Math.random() * size, y = Math.random() * size, r = 26 + Math.random() * 60;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() > 0.45;
      gr.addColorStop(0, dark ? 'rgba(38,42,48,0.20)' : 'rgba(228,232,238,0.13)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
  }
  for (let i = 0; i < n; i++) { c.fillStyle = flecks[(Math.random() * flecks.length) | 0]; c.globalAlpha = 0.12 + Math.random() * 0.3; const w = 1 + Math.random() * 5; c.fillRect(Math.random() * size, Math.random() * size, w, w * (0.4 + Math.random())); }
  c.globalAlpha = 0.16; c.strokeStyle = flecks[0];
  for (let i = 0; i < 7; i++) { c.beginPath(); let x = Math.random() * size, y = Math.random() * size; c.moveTo(x, y); for (let j = 0; j < 4; j++) { x += (Math.random() - .5) * 60; y += (Math.random() - .5) * 60; c.lineTo(x, y); } c.stroke(); }
  c.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Round-17 road texture: near-white luminance art (the toon color
// multiplies it, keeping the tuned road tone) — grain + wear, white
// edge lines, and the center dash DRAWN IN. This replaces the ~350
// individual dash planes the old loop spawned (one per 8m per road).
function roadTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const c = cv.getContext('2d');
  c.fillStyle = '#d9d9d9'; c.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 5; i++) { // wear blotches
    const x = Math.random() * 256, y = Math.random() * 64, r = 18 + Math.random() * 34;
    const gr = c.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(52,56,62,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  for (let i = 0; i < 1500; i++) { c.fillStyle = Math.random() > 0.5 ? '#c4c4c4' : '#ececec'; c.globalAlpha = 0.25; c.fillRect(Math.random() * 256, Math.random() * 64, 1.6, 1.6); }
  c.globalAlpha = 1;
  c.fillStyle = '#f4f4ec'; c.fillRect(0, 2, 256, 3); c.fillRect(0, 59, 256, 3); // edge lines (both sides: texture is symmetric)
  c.fillStyle = '#f7f3da'; c.fillRect(28, 29, 92, 6); // center dash (one per ~7.7m tile)
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// Round-17 sidewalk texture: concrete with tile seams (same
// luminance-multiply convention as the road).
function walkTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 32;
  const c = cv.getContext('2d');
  c.fillStyle = '#dedede'; c.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 420; i++) { c.fillStyle = Math.random() > 0.5 ? '#c9c9c9' : '#efefef'; c.globalAlpha = 0.3; c.fillRect(Math.random() * 128, Math.random() * 32, 1.4, 1.4); }
  c.globalAlpha = 1; c.fillStyle = '#a8a8a8';
  c.fillRect(0, 0, 2, 32); c.fillRect(64, 0, 2, 32); // cross seams (tile every ~1.25m at repeat 80)
  c.fillRect(0, 15, 128, 2); // longitudinal seam
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// Round-17 plaza tiles (fountain plaza + HQ forecourt): large stone
// tiles with grout lines and per-tile tone jitter.
function plazaTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const cell = 64;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 208 + ((Math.random() * 22) | 0);
    c.fillStyle = `rgb(${v},${v - 3},${v - 10})`; c.fillRect(x * cell, y * cell, cell, cell);
    for (let i = 0; i < 60; i++) { c.fillStyle = Math.random() > 0.5 ? '#c6c6c6' : '#e8e8e8'; c.globalAlpha = 0.25; c.fillRect(x * cell + Math.random() * cell, y * cell + Math.random() * cell, 1.6, 1.6); }
  }
  c.globalAlpha = 1; c.fillStyle = '#9aa0a6';
  for (let i = 0; i <= 4; i++) { c.fillRect(i * cell - 1, 0, 3, 256); c.fillRect(0, i * cell - 1, 256, 3); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// Round-17 merged-prop helper: many small boxes -> ONE mesh (one draw
// call). Entries: [w, h, d, x, y, z] or [w, h, d, x, y, z, rotY].
function mergedBoxes(list, material, shadow = false) {
  const geos = list.map(([w, h, d, x, y, z, ry]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return g;
  });
  const m = new THREE.Mesh(mergeGeometries(geos), material);
  m.castShadow = shadow; m.receiveShadow = true;
  for (const g of geos) g.dispose();
  return m;
}
function box(w, h, d, color, x, y, z, parent, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  m.position.set(x, y, z); if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  parent.add(m); return m;
}

export function buildWorld(scene, quality) {
  const world = new THREE.Group(); scene.add(world);
  // Sky / fog / time-of-day lighting — SUNSET anime grade (round-8):
  // deep blue zenith -> pink band -> orange horizon, warm-tinted sun.
  scene.background = new THREE.Color(0xf2a56b); // dome covers it; kept as fallback
  scene.fog = new THREE.Fog(0xecc9a3, 55, quality === 'high' ? 215 : 160); // round-17: slightly deeper fog = more depth falloff
  { // gradient sky dome (orange-pink horizon -> blue zenith)
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
    const c = cv.getContext('2d'); const gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#3a6ea8'); gr.addColorStop(0.42, '#93bde0'); gr.addColorStop(0.64, '#e5bccd'); gr.addColorStop(0.8, '#ffd6a3'); gr.addColorStop(0.92, '#ffab72'); gr.addColorStop(1, '#ff955c');
    c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(430, 20, 12), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }));
    world.add(dome);
  }
  const sun = new THREE.DirectionalLight(0xffc182, 2.0); // longer, warmer directional tint
  sun.position.set(60, 90, 35);
  // Round-13 perf: shadow map 2048 -> 1024 and the static frustum
  // tightened from +/-110 to the town core (+/-80, far 240) — crisper
  // texel density where the fighting actually happens, half the
  // shadow-render cost. main.js toggles sun.castShadow per quality.
  if (quality === 'high') { sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -80; sun.shadow.camera.right = 80; sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80; sun.shadow.camera.far = 240; sun.shadow.bias = -0.0006; }
  scene.add(sun); scene.add(new THREE.HemisphereLight(0xfff3e0, 0x6b7280, 1.3));
  world.userData.sun = sun;
  // Sun disc + clouds (fake sky interest)
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(11, 24), new THREE.MeshBasicMaterial({ color: 0xffe9b8, fog: false }));
  sunDisc.position.set(150, 150, 90); sunDisc.lookAt(0, 0, 0); world.add(sunDisc);
  // Round-17: sun GLOW — two soft radial sprites along the sun
  // direction (wide haze + hot core) so the light source reads in the
  // sky instead of a lone hard disc. Additive, fog-exempt, and their
  // colors stay <= 1.0 so they never trip the bloom threshold.
  const glowTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,244,214,0.95)'); gr.addColorStop(0.35, 'rgba(255,214,150,0.45)'); gr.addColorStop(1, 'rgba(255,190,120,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (const [dist, size, op] of [[392, 210, 0.55], [388, 84, 0.8]]) {
    const sm = new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: op, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const sp = new THREE.Sprite(sm);
    sp.position.set(60, 90, 35).normalize().multiplyScalar(dist);
    sp.scale.set(size, size, 1);
    world.add(sp);
  }
  // Soft billboard clouds (round-5): canvas-painted puff sprites that
  // drift slowly across the sky (userData.update wraps them around).
  const cloudTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const c = cv.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const x = 34 + Math.random() * 188, y = 48 + Math.random() * 36, r = 20 + Math.random() * 30;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const clouds = [];
  for (let i = 0; i < 14; i++) { // round-17: more clouds, wider height band, per-cloud opacity (own material each)
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.5 + Math.random() * 0.4, depthWrite: false, fog: false }));
    const w = 48 + Math.random() * 40;
    s.scale.set(w, w * 0.36, 1);
    s.position.set((Math.random() - .5) * 400, 42 + Math.random() * 58, (Math.random() - .5) * 400);
    s.userData.bx = s.position.x; s.userData.sp = 0.5 + Math.random() * 0.8; // drift speed (units/s)
    world.add(s); clouds.push(s);
  }
  world.userData.clouds = clouds;

  // Ground: asphalt-ish with slightly reflective sheen plane + grass margins
  const asphaltTex = noiseTexture('#787f88', ['#646a72', '#8b929b', '#585e66', '#99a0a9'], 2600, 256, true); asphaltTex.repeat.set(26, 26); asphaltTex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshStandardMaterial({ color: 0xe9edf2, map: asphaltTex, roughness: 0.92, metalness: 0.0 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; world.add(ground);
  const grassTex = noiseTexture('#4d7a44', ['#3e6536', '#5d8c50', '#699c58']); grassTex.repeat.set(30, 30);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshToonMaterial({ color: 0xd8e6d0, map: grassTex, gradientMap: _grad }));
  grass.rotation.x = -Math.PI / 2; grass.position.y = -0.03; world.add(grass);
  // Streets grid (round-17: textured asphalt — grain, wear, edge
  // lines and center dashes are IN the texture now; the old loop's
  // ~350 separate dash planes are gone, a straight draw-call saving)
  const roadTex = roadTexture(); roadTex.repeat.set(26, 1);
  const roadMat = new THREE.MeshToonMaterial({ color: 0x565d66, map: roadTex, gradientMap: _grad });
  const walkTex = walkTexture(); walkTex.repeat.set(80, 1);
  const walkMat = new THREE.MeshToonMaterial({ color: 0xa7adb5, map: walkTex, gradientMap: _grad });
  for (let i = -3; i <= 3; i++) {
    for (const rot of [0, 1]) {
      const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 7), roadMat);
      road.rotation.x = -Math.PI / 2; road.rotation.z = rot ? Math.PI / 2 : 0;
      road.position.set(rot ? i * 28 : 0, 0.02, rot ? 0 : i * 28); road.receiveShadow = true; world.add(road);
      for (const sd of [-1, 1]) { // sidewalk strips flanking the asphalt
        const walk = new THREE.Mesh(new THREE.PlaneGeometry(200, 1.5), walkMat);
        walk.rotation.x = -Math.PI / 2; walk.rotation.z = rot ? Math.PI / 2 : 0;
        walk.position.set(rot ? i * 28 + sd * 4.25 : 0, 0.03, rot ? 0 : i * 28 + sd * 4.25); walk.receiveShadow = true; world.add(walk);
      }
    }
  }
  // River (west) with reflective-looking water + bridge
  const water = new THREE.Mesh(new THREE.PlaneGeometry(26, 420), new THREE.MeshStandardMaterial({ color: 0x2d6f9f, roughness: 0.12, metalness: 0.65, transparent: true, opacity: 0.92 }));
  water.rotation.x = -Math.PI / 2; water.position.set(-118, 0.06, 0); world.add(water);
  world.userData.water = water;
  box(30, 1.2, 10, 0x8a8f96, -118, 0.6, 0, world);
  for (const s of [-1, 1]) box(30, 3.4, 0.7, 0xb0483e, -118, 2.4, s * 4.6, world);

  // Buildings: blocks between streets, varied heights/colors, rooftop props + window strips
  const palette = [0xb8bcc2, 0x9fb4c4, 0xc7b299, 0xa8b8a0, 0xc2c8d4, 0xb09a8c];
  // Round-15: windows carry a drawn FRAME + mullions (canvas texture)
  // so they read as inset windows instead of flat color chips — the
  // same three shared materials dress every window plane in the city.
  function windowTexture(pane, frame) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 84;
    const c = cv.getContext('2d');
    c.fillStyle = frame; c.fillRect(0, 0, 128, 84);
    c.fillStyle = pane; c.fillRect(9, 9, 110, 66);
    const gr = c.createLinearGradient(0, 9, 0, 75); gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)');
    c.fillStyle = gr; c.fillRect(9, 9, 110, 66);
    c.fillStyle = frame; c.fillRect(60, 9, 8, 66); c.fillRect(9, 38, 110, 7); // mullions
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3; c.strokeRect(9, 9, 110, 66);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const winMat = new THREE.MeshBasicMaterial({ map: windowTexture('#bfd9e8', '#5d6a76') });
  const winLitMat = new THREE.MeshBasicMaterial({ map: windowTexture('#ffe2a0', '#6b5a41') }); // warm lit windows (late-afternoon offices)
  const winDarkMat = new THREE.MeshBasicMaterial({ map: windowTexture('#27384a', '#39434e') });
  const buildingFaces = []; // {x,z,d,h} south faces, for shop signs below
  const rooftops = []; // {x,z,w,d,h} flat-building roofs, for the round-15 props pass
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Round-17: per-building hue/lightness jitter so identical palette
  // entries stop reading as clones. Uses its OWN seeded RNG — NOT the
  // layout rnd() stream: consuming layout rolls here shifted every
  // building in the city (caught by the sim proofs, which probe fixed
  // coordinates). The layout must stay byte-stable.
  let hueSeed = 987654321;
  const hueRnd = () => (hueSeed = (hueSeed * 16807) % 2147483647) / 2147483647;
  function varyHue(hex) {
    const col = new THREE.Color(hex);
    col.offsetHSL((hueRnd() - .5) * 0.035, (hueRnd() - .5) * 0.05, (hueRnd() - .5) * 0.06);
    return col.getHex();
  }
  // Round-17 balconies: slab + railing boxes are COLLECTED here during
  // the building loop and merged into two meshes after it (2 draw
  // calls for every balcony in the city).
  const balconySlabs = [], balconyRails = [];
  // Pitched-roof HOUSES (round-8): Japanese residential Mikado City — a
  // house is a low box + two sloped roof slabs + triangle gables, in a few
  // body/roof color variants. Collider height = ridge height, footprint =
  // body footprint, registered exactly like the flat buildings.
  const houseBodies = [0xe6ddc8, 0xd9c9a8, 0xcfd4d8, 0xb9c6cf, 0xe2cfc0];
  const houseRoofs = [0x3d4654, 0x7a4636, 0x35504e, 0x54443a];
  function buildHouse(cx, cz, w, d) {
    const wallH = 4.3 + rnd() * 0.7, bw = w * 0.82, bd = d * 0.82;
    const bodyC = varyHue(houseBodies[(rnd() * houseBodies.length) | 0]), roofC = houseRoofs[(rnd() * houseRoofs.length) | 0];
    box(bw, wallH, bd, bodyC, cx, wallH / 2, cz, world);
    const rise = 2.4 + rnd() * 0.5, run = bd / 2 + 0.55;
    const slabLen = Math.hypot(run, rise), ang = Math.atan2(rise, run);
    const slabP = box(bw + 1.0, 0.14, slabLen, roofC, cx, wallH + rise / 2, cz + run / 2, world); slabP.rotation.x = ang;
    const slabM = box(bw + 1.0, 0.14, slabLen, roofC, cx, wallH + rise / 2, cz - run / 2, world); slabM.rotation.x = -ang;
    const gableShape = new THREE.Shape(); gableShape.moveTo(-bw / 2, 0); gableShape.lineTo(bw / 2, 0); gableShape.lineTo(0, rise); gableShape.closePath();
    const gableGeo = new THREE.ShapeGeometry(gableShape);
    const gableMat = toon(bodyC, { side: THREE.DoubleSide });
    for (const sd of [-1, 1]) { const gb = new THREE.Mesh(gableGeo, gableMat); gb.position.set(cx, wallH, cz + sd * bd / 2); gb.castShadow = true; world.add(gb); }
    for (const sd of [-1, 1]) { const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.0), rnd() > 0.5 ? winLitMat : winDarkMat); win.position.set(cx + sd * bw * 0.25, 2.5, cz + bd / 2 + 0.06); world.add(win); }
    box(0.95, 1.9, 0.08, 0x5a4632, cx, 0.95, cz + bd / 2 + 0.04, world, false); // front door
    if (rnd() > 0.5) box(0.5, 1.2, 0.5, 0x8a7a6a, cx + bw * 0.28, wallH + rise - 0.2, cz, world, false); // chimney
    colliders.push({ minX: cx - bw / 2, maxX: cx + bw / 2, minZ: cz - bd / 2, maxZ: cz + bd / 2, height: wallH + rise });
  }
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    if ((gx === 0 && gz === 0) || (gx === 3 && gz === -3) || gx === -3) continue; // plaza / boss zone / river side
    const cx = gx * 28 + (rnd() - .5) * 4, cz = gz * 28 + (rnd() - .5) * 4;
    const w = 11 + rnd() * 6, d = 11 + rnd() * 6, h = 8 + rnd() * 22;
    if (rnd() > 0.55 && h < 20) { buildHouse(cx, cz, w, d); continue; } // residential blocks become houses
    const b = box(w, h, d, varyHue(palette[(rnd() * palette.length) | 0]), cx, h / 2, cz, world);
    box(w + 0.5, 0.6, d + 0.5, 0x707880, cx, h + 0.3, cz, world); // roof lip
    if (rnd() > 0.45) box(2.4, 1.4, 2.4, 0x889098, cx + (rnd() - .5) * w * .5, h + 1.2, cz, world); // rooftop unit
    // (Balconies are generated AFTER this loop from rooftops[] with a
    // dedicated RNG — rolling for them here would shift the layout
    // stream; see the balcony block below.)
    const rows = Math.min(7, (h / 3.4) | 0);
    for (let r = 0; r < rows; r++) for (let cIdx = 0; cIdx < 3; cIdx++) {
      const roll = rnd();
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.1), roll > 0.72 ? winLitMat : roll > 0.4 ? winMat : winDarkMat);
      win.position.set(cx - w / 2 + (cIdx + 0.5) * (w / 3), 2.2 + r * 3.2, cz + d / 2 + 0.06); world.add(win);
    }
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, height: h });
    buildingFaces.push({ x: cx, z: cz + d / 2, w, h });
    rooftops.push({ x: cx, z: cz, w, d, h });
    void b;
  }
  // Round-17 balconies: south faces of taller flat blocks, generated
  // from rooftops[] with a DEDICATED rng (layout stream untouched),
  // merged into two meshes total.
  {
    let bSeed = 13579;
    const brnd = () => (bSeed = (bSeed * 16807) % 2147483647) / 2147483647;
    for (const r of rooftops) {
      if (r.h < 11 || brnd() < 0.45) continue;
      const levels = r.h >= 17 && brnd() > 0.5 ? [5.6, 8.8] : [5.6 + brnd() * 2.4];
      for (const ly of levels) {
        const bx2 = r.x + (brnd() - .5) * r.w * 0.44, bz2 = r.z + r.d / 2;
        balconySlabs.push([1.9, 0.12, 0.72, bx2, ly, bz2 + 0.36]);
        balconyRails.push([1.9, 0.05, 0.05, bx2, ly + 0.55, bz2 + 0.70]);
        balconyRails.push([0.05, 0.05, 0.72, bx2 - 0.93, ly + 0.55, bz2 + 0.36]);
        balconyRails.push([0.05, 0.05, 0.72, bx2 + 0.93, ly + 0.55, bz2 + 0.36]);
        for (const px of [-0.9, -0.3, 0.3, 0.9]) balconyRails.push([0.045, 0.55, 0.045, bx2 + px, ly + 0.28, bz2 + 0.70]);
      }
    }
    if (balconySlabs.length) {
      world.add(mergedBoxes(balconySlabs, toon(0x8f979e), true));
      world.add(mergedBoxes(balconyRails, toon(0x3f464e)));
    }
  }
  // Round-15 rooftop dressing (VISUAL ONLY — colliders unchanged, and
  // a separate seeded RNG so the layout sequence above is untouched):
  // AC units with fan discs, water tanks on the tall blocks, antennas.
  let seed2 = 1234567; const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
  for (const r of rooftops) {
    const n = 1 + ((rnd2() * 2) | 0);
    for (let i = 0; i < n; i++) {
      const px = r.x + (rnd2() - .5) * Math.max(2, r.w - 4), pz = r.z + (rnd2() - .5) * Math.max(2, r.d - 4);
      const kind = rnd2();
      if (kind < 0.5) { // AC unit + fan disc
        box(1.5, 0.8, 1.1, 0x9aa2ab, px, r.h + 0.7, pz, world, false);
        const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 14), toon(0x565e66)); fan.position.set(px, r.h + 1.14, pz); world.add(fan);
      } else if (kind < 0.78 && r.h > 16) { // water tank
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.7, 14), toon(0x8b939c)); tank.position.set(px, r.h + 1.45, pz); tank.castShadow = true; world.add(tank);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.5, 14), toon(0x6e767f)); cap.position.set(px, r.h + 2.55, pz); world.add(cap);
      } else { // antenna mast
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.6, 6), toon(0x4c545c)); mast.position.set(px, r.h + 1.6, pz); world.add(mast);
        box(1.1, 0.06, 0.06, 0x4c545c, px, r.h + 2.5, pz, world, false);
      }
    }
  }
  // Shop signs on a handful of south faces (canvas-texture billboards)
  // Round-17: the list grows — 薬局 / 本屋 / カラオケ / 銀行 join, so more
  // faces carry a readable storefront sign.
  const signTexts = [['三門市', '#1c4d7a'], ['BORDER', '#0d2f4a'], ['カフェ', '#6b4226'], ['書店', '#33523a'], ['ラーメン', '#7a2e22'], ['コンビニ', '#1f6b4a'], ['病院', '#5a6270'], ['駅前通り', '#444c66'], ['薬局', '#7a4a8c'], ['本屋', '#274b63'], ['カラオケ', '#8c2e4a'], ['銀行', '#3a4a6b']];
  function signTexture(text, bg) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const c = cv.getContext('2d'); c.fillStyle = bg; c.fillRect(0, 0, 256, 64);
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 4; c.strokeRect(4, 4, 248, 56);
    c.fillStyle = '#fff'; c.font = '900 34px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 128, 34);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  signTexts.forEach(([txt, bg], i) => {
    const f = buildingFaces[(i * 5 + 2) % buildingFaces.length]; if (!f) return;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(7, f.w * 0.7), 1.6), new THREE.MeshBasicMaterial({ map: signTexture(txt, bg) }));
    sign.position.set(f.x, Math.min(f.h * 0.62, 7.5), f.z + 0.1); world.add(sign);
    const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(Math.min(7, f.w * 0.7), 0.12, 0.06), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
    glowStrip.position.set(f.x, Math.min(f.h * 0.62, 7.5) + 0.95, f.z + 0.08); world.add(glowStrip);
  });
  // Crosswalks near the central plaza
  const cwMat = new THREE.MeshBasicMaterial({ color: 0xe8e8e0 });
  for (const [ox, oz, rot] of [[0, 12, 0], [0, -12, 0], [12, 0, 1], [-12, 0, 1], [28, 12, 0], [-28, -12, 0]]) {
    for (let s = -2; s <= 2; s++) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 3.2), cwMat);
      stripe.rotation.x = -Math.PI / 2; if (rot) stripe.rotation.z = Math.PI / 2;
      stripe.position.set(ox + (rot ? 0 : s * 1.5), 0.045, oz + (rot ? s * 1.5 : 0)); world.add(stripe);
    }
  }
  // Round-17 plaza paving: stone tiles under the fountain plaza and
  // on the HQ forecourt (one shared texture/material, two planes).
  {
    const pTex = plazaTexture(); pTex.repeat.set(3, 3);
    const pMat = new THREE.MeshToonMaterial({ color: 0xd6dade, map: pTex, gradientMap: _grad });
    const plaza = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), pMat);
    plaza.rotation.x = -Math.PI / 2; plaza.position.set(11.5, 0.04, 11.5); plaza.receiveShadow = true; world.add(plaza);
    const hqFore = new THREE.Mesh(new THREE.PlaneGeometry(17, 7.5), pMat);
    hqFore.rotation.x = -Math.PI / 2; hqFore.position.set(0, 0.04, -61.5); hqFore.receiveShadow = true; world.add(hqFore);
  }
  // Plaza fountain (SE quadrant of the central block) + benches + vending machines
  const fbase = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.3, 0.6, 18), toon(0x9aa4ae)); fbase.position.set(12, 0.3, 12); fbase.castShadow = true; world.add(fbase);
  const fwater = new THREE.Mesh(new THREE.CircleGeometry(2.7, 18), new THREE.MeshStandardMaterial({ color: 0x3f8fc2, roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.9 }));
  fwater.rotation.x = -Math.PI / 2; fwater.position.set(12, 0.62, 12); world.add(fwater);
  box(0.5, 1.6, 0.5, 0x9aa4ae, 12, 1.3, 12, world);
  const fbowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.7, 0.35, 12), toon(0x9aa4ae)); fbowl.position.set(12, 2.2, 12); world.add(fbowl);
  colliders.push({ minX: 8.8, maxX: 15.2, minZ: 8.8, maxZ: 15.2, height: 0.6 });
  world.userData.fountain = fwater;
  for (const [bx2, bz2, ry] of [[5, 12, Math.PI / 2], [19, 12, -Math.PI / 2], [12, 5, 0], [12, 19, Math.PI], [-12, -6, Math.PI / 2], [-6, -14, 0]]) {
    const bench = new THREE.Group(); bench.position.set(bx2, 0, bz2); bench.rotation.y = ry; world.add(bench);
    box(1.9, 0.1, 0.5, 0x7a5a3a, 0, 0.48, 0, bench, false); box(1.9, 0.5, 0.09, 0x7a5a3a, 0, 0.85, -0.24, bench, false);
    box(0.09, 0.48, 0.45, 0x3c4148, -0.8, 0.24, 0, bench, false); box(0.09, 0.48, 0.45, 0x3c4148, 0.8, 0.24, 0, bench, false);
  }
  // Vending machines (round-17: 8 machines, merged into 4 draw calls —
  // one body mesh + one emissive-front mesh per front color). Every
  // spot was probed against the real collider set (clearance to the
  // nearest collider in brackets): the round-8 originals turned out
  // to sit half-buried in the block-(1,0) building face (face x=22.03
  // vs machine center x=22), so the east pair moved out to x=21.
  {
    const spots = [
      [4, 19.0, 0x53d9ff], [-4, 19.0, 0xff6a5c], // [3.5m] [3.6m] north block face
      [21, -4.2, 0xffd94d], [21, -2.8, 0x53d9ff], // [1.0m] [1.0m] east face pair
      [5.6, 12, 0xff6a5c], [-5.6, -12, 0xffd94d], // [1.8m] [1.8m] central street
      [7.6, -22.5, 0x53d9ff], [-21, -1.4, 0xff6a5c], // [2.7m] [1.35m] south / west
    ];
    world.add(mergedBoxes(spots.map(([vx, vz]) => [1.05, 2, 0.75, vx, 1, vz]), toon(0x39424e), true));
    const byColor = new Map();
    for (const [vx, vz, col] of spots) { if (!byColor.has(col)) byColor.set(col, []); byColor.get(col).push([vx, vz]); }
    for (const [col, list] of byColor) {
      const geos = list.map(([vx, vz]) => { const g = new THREE.PlaneGeometry(0.8, 1.5); g.translate(vx, 1.05, vz + 0.39); return g; });
      const fronts = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({ color: col }));
      world.add(fronts);
      for (const g of geos) g.dispose();
    }
  }
  // Border HQ (landmark, north): big base + tower + glowing emblem ring
  const hq = new THREE.Group(); hq.position.set(0, 0, -78); world.add(hq);
  box(34, 12, 16, 0xd4d9de, 0, 6, 0, hq); box(12, 30, 12, 0xc2c9d2, 0, 15, 0, hq);
  const emblem = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.5, 10, 32), new THREE.MeshBasicMaterial({ color: 0x53d9ff }));
  emblem.position.set(0, 24, 6.4); hq.add(emblem); world.userData.emblem = emblem;
  { // Big BORDER emblem sign on the HQ base front (round-8): canvas texture
    // with an emblem circle + diamond and the word BORDER, so the landmark
    // reads instantly from across the plaza.
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
    const c = cv.getContext('2d');
    c.fillStyle = '#0d2f4a'; c.fillRect(0, 0, 1024, 256);
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 8; c.strokeRect(10, 10, 1004, 236);
    c.strokeStyle = '#53d9ff'; c.lineWidth = 10; c.beginPath(); c.arc(150, 128, 82, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#53d9ff'; c.beginPath(); c.moveTo(150, 66); c.lineTo(196, 128); c.lineTo(150, 190); c.lineTo(104, 128); c.closePath(); c.fill();
    c.fillStyle = '#ffffff'; c.font = '900 118px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('BORDER', 280, 118);
    c.fillStyle = '#9fd8ef'; c.font = '700 40px sans-serif'; c.fillText('三門市支部  MIKADO CITY BRANCH', 284, 200);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(21, 5.25), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(0, 6, 8.15); hq.add(sign);
    const signGlow = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.14, 0.08), new THREE.MeshBasicMaterial({ color: 0x53d9ff }));
    signGlow.position.set(0, 8.85, 8.1); hq.add(signGlow);
  }
  colliders.push({ minX: -17, maxX: 17, minZ: -86, maxZ: -70, height: 12 });
  colliders.push({ minX: -6, maxX: 6, minZ: -84, maxZ: -72, height: 30 });
  // HQ presence: perimeter wall + gate glow, antenna + blinking beacon, searchlight cones
  box(15.5, 2.6, 0.5, 0x8a939c, -12.25, 1.3, -66, world); box(15.5, 2.6, 0.5, 0x8a939c, 12.25, 1.3, -66, world); // front wall with a gate gap at center
  box(0.5, 2.6, 20, 0x8a939c, -20, 1.3, -76, world); box(0.5, 2.6, 20, 0x8a939c, 20, 1.3, -76, world);
  colliders.push({ minX: -20, maxX: -4.5, minZ: -66.3, maxZ: -65.7, height: 2.6 });
  colliders.push({ minX: 4.5, maxX: 20, minZ: -66.3, maxZ: -65.7, height: 2.6 });
  for (const sd of [-1, 1]) { const gp = box(0.6, 4.6, 0.6, 0x5a646e, sd * 4.5, 2.3, -66, world); void gp; const gl = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 8), new THREE.MeshBasicMaterial({ color: 0x53d9ff })); gl.position.set(sd * 4.5, 4.9, -66); world.add(gl); }
  box(0.18, 9, 0.18, 0x5a646e, 3.5, 34, -78, world); // antenna on the tower
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4444 }));
  beacon.position.set(3.5, 39, -78); world.add(beacon); world.userData.beacon = beacon;
  const coneMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const sd of [-1, 1]) { const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 17, 12, 1, true), coneMat); cone.position.set(sd * 13, 8.5, -64); cone.rotation.z = sd * 0.5; world.add(cone); }
  // Forbidden zone (NE): cracked dark ground, red gate pillars, warning ring
  const fz = new THREE.Mesh(new THREE.CircleGeometry(24, 28), toon(0x3c363e));
  fz.rotation.x = -Math.PI / 2; fz.position.set(76, 0.05, -76); fz.receiveShadow = true; world.add(fz);
  const gateMat = new THREE.MeshBasicMaterial({ color: 0xff4444 });
  for (const [x, z] of [[58, -58], [94, -58], [58, -94], [94, -94]]) { const p = box(1.2, 9, 1.2, 0x552222, x, 4.5, z, world); const tip = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), gateMat); tip.position.set(x, 9.4, z); world.add(tip); void p; }
  const bossRing = new THREE.Mesh(new THREE.RingGeometry(13.4, 14, 40), new THREE.MeshBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
  bossRing.rotation.x = -Math.PI / 2; bossRing.position.set(76, 0.09, -76); world.add(bossRing);
  // Distant mountains + outer wall
  const mMat = toon(0x6d84a0);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const m = new THREE.Mesh(new THREE.ConeGeometry(26 + rnd() * 18, 26 + rnd() * 22, 5), mMat); m.position.set(Math.cos(a) * 240, 10, Math.sin(a) * 240); world.add(m); }
  // Street lamps (emissive dots; real point lights only a few for perf)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    box(0.22, 4.6, 0.22, 0x444a50, i * 28 + 5, 2.3, j * 28 + 5, world, false);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), lampMat); bulb.position.set(i * 28 + 5, 4.8, j * 28 + 5); world.add(bulb);
  }
  // Street props (round-17, merged): guardrails, planters, bus stops.
  // All visual-only (low street furniture; no new colliders — the
  // collider set stays exactly as verified). Guardrail + planter
  // bodies merge into one mesh each.
  {
    const railBoxes = [];
    const railSegX = (x0, x1, z) => { // segment along X at fixed z
      railBoxes.push([x1 - x0, 0.07, 0.05, (x0 + x1) / 2, 0.78, z], [x1 - x0, 0.06, 0.04, (x0 + x1) / 2, 0.45, z]);
      for (let px = x0 + 0.4; px < x1; px += 2.2) railBoxes.push([0.07, 0.8, 0.07, px, 0.4, z]);
    };
    const railSegZ = (z0, z1, x) => { // segment along Z at fixed x
      railBoxes.push([0.05, 0.07, z1 - z0, x, 0.78, (z0 + z1) / 2], [0.04, 0.06, z1 - z0, x, 0.45, (z0 + z1) / 2]);
      for (let pz = z0 + 0.4; pz < z1; pz += 2.2) railBoxes.push([0.07, 0.8, 0.07, x, 0.4, pz]);
    };
    railSegX(5, 18, 3.9); railSegZ(5, 18, 3.9); // fountain-plaza corner guard
    railSegX(-8, -1.2, -57.4); railSegX(1.2, 8, -57.4); // HQ forecourt edge (gap at the street axis)
    railSegZ(-56, -44, 5.2); railSegZ(-56, -44, -5.2); // HQ approach street
    world.add(mergedBoxes(railBoxes, toon(0xb9c0c7)));
    const planterSpots = [[5.2, 5.2], [18.6, 5.2], [5.2, 18.6], [18.6, 18.6], [8.6, -58.4], [-10.5, -58.4]]; // HQ-west spot probed: 2.4m clearance (the -8.6 spot clipped a parked-car collider)
    world.add(mergedBoxes(planterSpots.map(([px, pz]) => [1.7, 0.55, 0.7, px, 0.28, pz]), toon(0x9aa0a4), true));
    world.add(mergedBoxes(planterSpots.map(([px, pz]) => [1.5, 0.34, 0.54, px, 0.68, pz]), toon(0x3f7040)));
    // Bus stops: pole + roof (merged) and a shared two-sided sign.
    const busTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 160;
      const c = cv.getContext('2d');
      c.fillStyle = '#f2f4f6'; c.fillRect(0, 0, 128, 160);
      c.fillStyle = '#1c4d7a'; c.fillRect(0, 0, 128, 52);
      c.fillStyle = '#fff'; c.font = '900 30px sans-serif'; c.textAlign = 'center'; c.fillText('バス停', 64, 38);
      c.fillStyle = '#22303c'; c.font = '700 19px sans-serif'; c.fillText('三門市バス', 64, 84);
      c.font = '600 15px sans-serif'; c.fillStyle = '#5a6672'; c.fillText('駅前・本部前', 64, 110);
      c.fillStyle = '#1c4d7a'; c.fillRect(14, 128, 100, 5);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const poleGeos = [], signGeos = [];
    for (const [bx2, bz2, ry] of [[10.8, -5.15, 0], [-10.8, 5.15, Math.PI]]) {
      const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8); pole.translate(bx2, 1.35, bz2); poleGeos.push(pole);
      const roof = new THREE.BoxGeometry(1.25, 0.05, 0.55); if (ry) roof.rotateY(ry); roof.translate(bx2, 2.72, bz2); poleGeos.push(roof);
      const sign = new THREE.PlaneGeometry(0.95, 1.15); if (ry) sign.rotateY(ry); sign.translate(bx2, 2.05, bz2); signGeos.push(sign);
    }
    const poles = new THREE.Mesh(mergeGeometries(poleGeos), toon(0x4c545c)); world.add(poles);
    const signs = new THREE.Mesh(mergeGeometries(signGeos), new THREE.MeshBasicMaterial({ map: busTex, side: THREE.DoubleSide }));
    world.add(signs);
    for (const g of [...poleGeos, ...signGeos]) g.dispose();
  }
  // Utility poles + sagging power lines (round-8): the classic Japanese
  // residential streetscape. Poles line both sides of the central street;
  // lines are quadratic-bezier sags between pole tops (+ 2 cross spans).
  // Poles get small AABB colliders, registered like buildings.
  {
    const poleMat = toon(0x4a4038);
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 6.6, 6);
    const crossGeo = new THREE.BoxGeometry(1.7, 0.12, 0.12);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x14171c });
    const poleTops = { '-5.4': [], '5.4': [] };
    for (const sx of [-5.4, 5.4]) for (const pz of [-70, -42, -14, 14, 42, 70]) {
      const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.set(sx, 3.3, pz); pole.castShadow = true; world.add(pole);
      const cross = new THREE.Mesh(crossGeo, poleMat); cross.position.set(sx, 6.0, pz); world.add(cross);
      colliders.push({ minX: sx - 0.2, maxX: sx + 0.2, minZ: pz - 0.2, maxZ: pz + 0.2, height: 6.6 });
      poleTops[String(sx)].push(pz);
    }
    const sagLine = (a, b, sag) => {
      const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= sag;
      const pts = new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(10);
      world.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    };
    for (const sx of [-5.4, 5.4]) { const zs = poleTops[String(sx)]; for (let i = 0; i + 1 < zs.length; i++) sagLine(new THREE.Vector3(sx, 6.05, zs[i]), new THREE.Vector3(sx, 6.05, zs[i + 1]), 0.75); }
    for (const cz2 of [-14, 42]) sagLine(new THREE.Vector3(-5.4, 6.05, cz2), new THREE.Vector3(5.4, 6.05, cz2), 0.85); // spans across the street
  }
  // Trees (round-14: 2-3 offset canopy blobs + hue variance per tree)
  const treeGreens = [0x3f7040, 0x4c8148, 0x386636].map(c => toon(c));
  for (let i = 0; i < 40; i++) {
    const x = (rnd() - .5) * 180, z = (rnd() - .5) * 180; if (Math.abs(x % 28) < 5 || Math.abs(z % 28) < 5) continue;
    box(0.4, 2.2, 0.4, 0x6b4a2e, x, 1.1, z, world, false);
    const gm = treeGreens[i % treeGreens.length];
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.9, 8, 6), gm); leaf.position.set(x, 3.6, z); leaf.castShadow = true; world.add(leaf);
    const leaf2 = new THREE.Mesh(new THREE.SphereGeometry(1.25, 8, 6), gm); leaf2.position.set(x + 0.9, 3.0, z + 0.4); leaf2.castShadow = true; world.add(leaf2);
    const leaf3 = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), gm); leaf3.position.set(x - 0.8, 3.3, z - 0.5); world.add(leaf3);
  }
  // Town density (round-10): parked cars + a street-tree row along the
  // central streets. Placed AFTER every rnd() consumer above, so the
  // seeded building layout is untouched; positions were verified against
  // the real collider set (probe: no overlap with buildings/HQ/poles).
  // Geometries/materials are shared — 19 cars x 6 meshes + 14 trees x 3.
  {
    const carBodyGeo = new THREE.BoxGeometry(1.8, 0.55, 4.3);
    const carCabinGeo = new THREE.SphereGeometry(1, 14, 10); // round-14: rounded glass cabin dome
    const carWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
    const carGlassMat = toon(0x27384a), carWheelMat = toon(0x1c1f24);
    const carMats = [0xc23b2e, 0x2e5fc2, 0xd8d8d8, 0x3a3f45, 0xe0a52e].map(c => toon(c));
    const addCar = (x, z, alongX, ci) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); if (alongX) g.rotation.y = Math.PI / 2;
      const body = new THREE.Mesh(carBodyGeo, carMats[ci % carMats.length]); body.position.y = 0.58; body.castShadow = true; g.add(body);
      const cabin = new THREE.Mesh(carCabinGeo, carGlassMat); cabin.scale.set(0.82, 0.32, 1.05); cabin.position.set(0, 0.82, -0.2); cabin.castShadow = true; g.add(cabin);
      for (const [wx, wz] of [[-0.85, 1.45], [0.85, 1.45], [-0.85, -1.45], [0.85, -1.45]]) {
        const w = new THREE.Mesh(carWheelGeo, carWheelMat); w.rotation.z = Math.PI / 2; w.position.set(wx, 0.34, wz); g.add(w);
      }
      world.add(g);
      const hx = alongX ? 2.15 : 0.9, hz = alongX ? 0.9 : 2.15;
      colliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, height: 1.05 });
    };
    let ci = 0;
    for (const sx of [-2.9, 2.9]) for (const cz of [-44, 2, 40, 68]) addCar(sx, cz, false, ci++);
    for (const cz of [-10]) addCar(-2.9, cz, false, ci++);
    for (const cx of [-41, -12, 13, 41, 70]) addCar(cx, 25.1, true, ci++);
    for (const cx of [-42, -14, 12, 42, 70]) addCar(cx, -25.1, true, ci++);
    // Street trees: a deliberate row flanking the central street
    // (interleaved with the pole line at x=+-5.4), trunk colliders.
    const trunkGeo = new THREE.BoxGeometry(0.42, 2.6, 0.42);
    const trunkMat = toon(0x6b4a2e);
    const canopyGeo = new THREE.SphereGeometry(1.9, 8, 6), canopy2Geo = new THREE.SphereGeometry(1.3, 8, 6);
    const leafMat = toon(0x3f7040), leafMat2 = toon(0x4c8148);
    const addTree = (x, z) => {
      const tr = new THREE.Mesh(trunkGeo, trunkMat); tr.position.set(x, 1.3, z); tr.castShadow = true; world.add(tr);
      const c1 = new THREE.Mesh(canopyGeo, leafMat); c1.position.set(x, 3.9, z); c1.castShadow = true; world.add(c1);
      const c2 = new THREE.Mesh(canopy2Geo, leafMat2); c2.position.set(x + 0.8, 3.1, z + 0.5); world.add(c2);
      colliders.push({ minX: x - 0.26, maxX: x + 0.26, minZ: z - 0.26, maxZ: z + 0.26, height: 2.6 });
    };
    for (const sx of [-6.8, 6.8]) for (const tz of [-56, -42, -14, 0, 14, 42, 70]) addTree(sx, tz);
  }
  world.userData.update = (t) => {
    water.material.opacity = 0.86 + Math.sin(t * 1.4) * 0.06;
    water.position.y = 0.06 + Math.sin(t * 0.9) * 0.03;
    emblem.rotation.z = t * 0.4;
    if (world.userData.beacon) world.userData.beacon.visible = (t % 1.4) < 0.9; // aviation beacon blink
    if (world.userData.fountain) world.userData.fountain.material.opacity = 0.82 + Math.sin(t * 2.2) * 0.08;
    if (world.userData.clouds) for (const cl of world.userData.clouds) cl.position.x = ((cl.userData.bx + t * cl.userData.sp + 230) % 460) - 230; // slow drift, wrapped
  };
  return world;
}
export const BOSS_POS = new THREE.Vector3(76, 0, -76);
export const SPAWN_POS = new THREE.Vector3(0, 0, 14);
