// sw.js — offline app shell.
// Round-3 fix: the old cache-first handler could serve a MIX of old and
// new files after an update (e.g. new index.html with old js modules),
// which can break the ES module graph and silently kill the start
// button on returning players' devices. Strategy now:
//  - HTML / JS / CSS: NETWORK-FIRST (fresh code whenever online, cache
//    only as an offline fallback), so a deployed build is picked up
//    whole, never mixed. Module URLs also carry ?v=17 (see index.html /
//    js imports), so even a cached entry can never pair a v7 page with
//    pre-v7 modules.
//  - vendor/, icons and assets/*.glb (round-11 Blender models; immutable
//    within a build, versioned by the cache name): cache-first for
//    speed and full offline play. If a GLB is missing from the cache
//    AND the network, models.js simply keeps the procedural models.
const CACHE = 'trigger-on-v17';
const ASSETS = [
  './', './index.html', './manifest.webmanifest',
  './css/style.css',
  './js/main.js', './js/player.js', './js/triggers.js', './js/enemies.js',
  './js/world.js', './js/effects.js', './js/audio.js', './js/ui.js', './js/save.js',
  './js/models.js',
  './assets/player.glb', './assets/marmod.glb', './assets/bamster.glb',
  './assets/ilgar.glb', './assets/rabbit.glb',
  './vendor/three.module.js',
  './vendor/addons/loaders/GLTFLoader.js',
  './vendor/addons/utils/BufferGeometryUtils.js',
  // Round-17 post-processing chain (bloom) — precached so offline
  // play keeps the composer path too.
  './vendor/addons/postprocessing/EffectComposer.js',
  './vendor/addons/postprocessing/Pass.js',
  './vendor/addons/postprocessing/RenderPass.js',
  './vendor/addons/postprocessing/ShaderPass.js',
  './vendor/addons/postprocessing/UnrealBloomPass.js',
  './vendor/addons/postprocessing/OutputPass.js',
  './vendor/addons/postprocessing/MaskPass.js',
  './vendor/addons/shaders/CopyShader.js',
  './vendor/addons/shaders/LuminosityHighPassShader.js',
  './vendor/addons/shaders/OutputShader.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/icon.svg'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
function isCode(url) {
  return url.origin === self.location.origin &&
    (url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('/'));
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (isCode(url)) {
    // network-first: fresh code wins; fall back to cache when offline
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }
  // cache-first for vendor/, icons and everything else
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
