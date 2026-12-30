// models.js — Round-11 GLB model registry (Blender-built assets in
// assets/, modeled by tools/model_*.py). Loading is BEST-EFFORT and
// fully asynchronous: main.js kicks off loadModels() after boot, the
// player swaps its model when the GLB arrives, and enemies pick the
// GLB at spawn time. ANY failure (offline first run, 404, parse error,
// no WebGL/importmap support) leaves the registry empty and every
// character keeps its procedural model — the game always boots.
//
// The GLTFLoader is pulled in with a DYNAMIC import on purpose: the
// Node sim harness imports player.js/enemies.js (and therefore this
// module) but never calls loadModels(), so the addon — and the whole
// 'three/addons/' specifier — is never touched outside the browser.
const FILES = {
  player: 'assets/player.glb',
  marmod: 'assets/marmod.glb',
  bamster: 'assets/bamster.glb',
  ilgar: 'assets/ilgar.glb',
  rabbit: 'assets/rabbit.glb',
};
const registry = {};
let promise = null;

// Synchronous accessor used by Player/Enemy construction. Returns the
// loaded gltf scene (callers clone it) or null when unavailable.
export function getModel(name) { return registry[name] || null; }

export function loadModels() {
  if (promise) return promise;
  promise = (async () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return registry;
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      await Promise.all(Object.entries(FILES).map(async ([name, url]) => {
        try {
          const gltf = await loader.loadAsync(url);
          if (gltf && gltf.scene) registry[name] = gltf.scene;
        } catch (e) { /* per-file fallback: procedural model stays */ }
      }));
    } catch (e) { /* loader unavailable: procedural models everywhere */ }
    return registry;
  })();
  return promise;
}
