/* App shell cache plus map tiles the driver has actually viewed.
   OpenStreetMap tile policy: one truck, no bulk prefetch, cache what was seen.
   Shell URLs resolve against this script. On GitHub Pages the script is
   /Snow-ops/sw.js (capital S), so the cache stays under that directory. */
var SHELL = 'snow-ops-shell-v2';
var TILES = 'snow-ops-tiles-v1';
var BASE = new URL('./', self.location);
var SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './config.js',
  './css/app.css',
  './js/logic.js',
  './js/db.js',
  './js/api.js',
  './js/sync.js',
  './js/map-view.js',
  './js/driver.js',
  './js/office.js',
  './js/app.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png',
  './vendor/leaflet/images/marker-shadow.png',
  './vendor/leaflet/images/layers.png',
  './vendor/leaflet/images/layers-2x.png',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png'
].map(function (file) { return new URL(file, BASE).href; });

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(SHELL).then(function (cache) { return cache.addAll(SHELL_FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key !== SHELL && key !== TILES; }).map(function (key) { return caches.delete(key); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.hostname === 'tile.openstreetmap.org') {
    event.respondWith(tile(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(function (response) {
      var copy = response.clone();
      caches.open(SHELL).then(function (cache) { cache.put(new URL('./index.html', BASE).href, copy); });
      return response;
    }).catch(function () { return caches.match(new URL('./index.html', BASE).href); }));
    return;
  }
  event.respondWith(caches.match(request).then(function (cached) {
    var fresh = fetch(request).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(SHELL).then(function (cache) { cache.put(request, copy); });
      }
      return response;
    }).catch(function () { return cached; });
    return cached || fresh;
  }));
});

function tile(request) {
  return caches.open(TILES).then(function (cache) {
    return cache.match(request).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (response) {
        if (response && response.ok) {
          cache.put(request, response.clone());
          cache.keys().then(function (keys) {
            if (keys.length > 400) cache.delete(keys[0]);
          });
        }
        return response;
      }).catch(function () { return hit || Response.error(); });
    });
  });
}
