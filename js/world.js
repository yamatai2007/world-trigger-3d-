// world.js — Mikado City: streets, toon buildings w/ rooftops, Border HQ, river+bridge,
// forbidden zone, mountains, lamps. Exports colliders + ground-height helpers.
import * as THREE from 'three';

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

const _grad = (() => { const t = new THREE.DataTexture(new Uint8Array([100, 165, 225, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
function toon(color, opts = {}) { return new THREE.MeshToonMaterial({ color, gradientMap: _grad, ...opts }); }
function noiseTexture(base, flecks, n = 2600, size = 256) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d'); c.fillStyle = base; c.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) { c.fillStyle = flecks[(Math.random() * flecks.length) | 0]; c.globalAlpha = 0.12 + Math.random() * 0.3; const w = 1 + Math.random() * 5; c.fillRect(Math.random() * size, Math.random() * size, w, w * (0.4 + Math.random())); }
  c.globalAlpha = 0.16; c.strokeStyle = flecks[0];
  for (let i = 0; i < 7; i++) { c.beginPath(); let x = Math.random() * size, y = Math.random() * size; c.moveTo(x, y); for (let j = 0; j < 4; j++) { x += (Math.random() - .5) * 60; y += (Math.random() - .5) * 60; c.lineTo(x, y); } c.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function box(w, h, d, color, x, y, z, parent, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  m.position.set(x, y, z); if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  parent.add(m); return m;
}

export function buildWorld(scene, quality) {
  const world = new THREE.Group(); scene.add(world);
  // Sky / fog / time-of-day lighting (late afternoon)
  scene.background = new THREE.Color(0x87b8dd); // dome covers it; kept as fallback
  scene.fog = new THREE.Fog(0x9dbfd8, 55, quality === 'high' ? 210 : 150);
  { // gradient sky dome (warm horizon -> blue zenith)
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
    const c = cv.getContext('2d'); const gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#3d6ea8'); gr.addColorStop(0.45, '#87b8dd'); gr.addColorStop(0.72, '#cfe3ee'); gr.addColorStop(0.88, '#ffd9a3'); gr.addColorStop(1, '#ffb37a');
    c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(430, 20, 12), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }));
    world.add(dome);
  }
  const sun = new THREE.DirectionalLight(0xffe3b3, 1.55);
  sun.position.set(60, 90, 35);
  if (quality === 'high') { sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -110; sun.shadow.camera.right = 110; sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110; sun.shadow.camera.far = 260; sun.shadow.bias = -0.0006; }
  scene.add(sun); scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x3a4a3a, 0.75));
  // Sun disc + clouds (fake sky interest)
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: 0xfff2c4, fog: false }));
  sunDisc.position.set(150, 150, 90); sunDisc.lookAt(0, 0, 0); world.add(sunDisc);
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, fog: false });
  for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.SphereGeometry(6 + Math.random() * 8, 8, 6), cloudMat); c.scale.y = 0.32; c.position.set((Math.random() - .5) * 380, 62 + Math.random() * 26, (Math.random() - .5) * 380); world.add(c); }

  // Ground: asphalt-ish with slightly reflective sheen plane + grass margins
  const asphaltTex = noiseTexture('#596068', ['#454b52', '#6d757e', '#3c4148', '#7b838c']); asphaltTex.repeat.set(26, 26);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshStandardMaterial({ color: 0xbfc5cc, map: asphaltTex, roughness: 0.55, metalness: 0.25 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; world.add(ground);
  const grassTex = noiseTexture('#4d7a44', ['#3e6536', '#5d8c50', '#699c58']); grassTex.repeat.set(30, 30);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshToonMaterial({ color: 0xd8e6d0, map: grassTex, gradientMap: _grad }));
  grass.rotation.x = -Math.PI / 2; grass.position.y = -0.03; world.add(grass);
  // Streets grid (dark strips + center lines)
  const roadMat = toon(0x33373d), lineMat = new THREE.MeshBasicMaterial({ color: 0xd8d8c8 });
  for (let i = -3; i <= 3; i++) {
    for (const rot of [0, 1]) {
      const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 7), roadMat);
      road.rotation.x = -Math.PI / 2; road.rotation.z = rot ? Math.PI / 2 : 0;
      road.position.set(rot ? i * 28 : 0, 0.02, rot ? 0 : i * 28); road.receiveShadow = true; world.add(road);
      for (let d = -95; d < 95; d += 8) { const l = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.35), lineMat); l.rotation.x = -Math.PI / 2; l.rotation.z = rot ? Math.PI / 2 : 0; l.position.set(rot ? i * 28 : d, 0.04, rot ? d : i * 28); world.add(l); }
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
  const winMat = new THREE.MeshBasicMaterial({ color: 0xbfd9e8 });
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    if ((gx === 0 && gz === 0) || (gx === 3 && gz === -3) || gx === -3) continue; // plaza / boss zone / river side
    const cx = gx * 28 + (rnd() - .5) * 4, cz = gz * 28 + (rnd() - .5) * 4;
    const w = 11 + rnd() * 6, d = 11 + rnd() * 6, h = 8 + rnd() * 22;
    const b = box(w, h, d, palette[(rnd() * palette.length) | 0], cx, h / 2, cz, world);
    box(w + 0.5, 0.6, d + 0.5, 0x707880, cx, h + 0.3, cz, world); // roof lip
    if (rnd() > 0.45) box(2.4, 1.4, 2.4, 0x889098, cx + (rnd() - .5) * w * .5, h + 1.2, cz, world); // rooftop unit
    const rows = Math.min(7, (h / 3.4) | 0);
    for (let r = 0; r < rows; r++) for (let cIdx = 0; cIdx < 3; cIdx++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.1), winMat);
      win.position.set(cx - w / 2 + (cIdx + 0.5) * (w / 3), 2.2 + r * 3.2, cz + d / 2 + 0.06); world.add(win);
    }
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, height: h });
    void b;
  }
  // Border HQ (landmark, north): big base + tower + glowing emblem ring
  const hq = new THREE.Group(); hq.position.set(0, 0, -78); world.add(hq);
  box(34, 12, 16, 0xd4d9de, 0, 6, 0, hq); box(12, 30, 12, 0xc2c9d2, 0, 15, 0, hq);
  const emblem = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.5, 10, 32), new THREE.MeshBasicMaterial({ color: 0x53d9ff }));
  emblem.position.set(0, 24, 6.4); hq.add(emblem); world.userData.emblem = emblem;
  colliders.push({ minX: -17, maxX: 17, minZ: -86, maxZ: -70, height: 12 });
  colliders.push({ minX: -6, maxX: 6, minZ: -84, maxZ: -72, height: 30 });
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
  // Trees
  for (let i = 0; i < 40; i++) {
    const x = (rnd() - .5) * 180, z = (rnd() - .5) * 180; if (Math.abs(x % 28) < 5 || Math.abs(z % 28) < 5) continue;
    box(0.4, 2.2, 0.4, 0x6b4a2e, x, 1.1, z, world, false);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.9, 8, 6), toon(0x3f7040)); leaf.position.set(x, 3.6, z); leaf.castShadow = true; world.add(leaf);
  }
  world.userData.update = (t) => {
    water.material.opacity = 0.86 + Math.sin(t * 1.4) * 0.06;
    water.position.y = 0.06 + Math.sin(t * 0.9) * 0.03;
    emblem.rotation.z = t * 0.4;
  };
  return world;
}
export const BOSS_POS = new THREE.Vector3(76, 0, -76);
export const SPAWN_POS = new THREE.Vector3(0, 0, 14);
