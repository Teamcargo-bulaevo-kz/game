// Офлайн-кэш: после первого открытия игра запускается без интернета
const CACHE = 'step-sniper-v74';
const FILES = ['./', './index.html', './css/style.css', './js/game.js', './js/battle.js', './js/voice.js', './js/sounds.js', './js/campaign.js', './js/match.js', './js/ops.js', './js/cockpit.js', './js/hud.js', './js/three.min.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
