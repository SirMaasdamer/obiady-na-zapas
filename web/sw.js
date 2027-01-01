// Service worker: aplikacja otwiera się także bez internetu (dane z ostatniego wczytania są w IndexedDB).
// Klucz domu z adresu (?dom=…) nie trafia do serwera strony: przy otwieraniu aplikacji pobieramy ją bez parametrów,
// a w pamięci podręcznej zapisujemy tylko poprawne odpowiedzi.
const CACHE = 'domownik-v47';
const SHELL = ['./', 'app.js', 'dane.js', 'obrazki.js', 'theme.js', 'logic.js', 'receipt.js', 'config.js', 'manifest.webmanifest', 'manifest-android.webmanifest',
  'vendor/supabase/supabase.mjs', 'vendor/fonts/PlusJakartaSans.woff2', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const SCOPE = new URL('./', self.location).pathname;
// pliki udostępnione do aplikacji z menu „Udostępnij” (Android) czekają tu, aż strona je odbierze
const SHARE = 'domownik-udostepnione';

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== SHARE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

const save = (key, r) => { if (r.ok && (r.type === 'basic' || r.type === 'default')) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return r; };
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method === 'POST' && u.origin === location.origin && u.pathname === SCOPE + 'udostepnij') { e.respondWith(shareIn(req)); return; }
  if (req.method !== 'GET' || u.origin !== location.origin) return; // Supabase zawsze z sieci
  if (req.mode === 'navigate' && (u.pathname === SCOPE || u.pathname === SCOPE + 'index.html')) {
    // strona aplikacji: zawsze ta sama, bez ?dom=… (GitHub Pages trzyma pliki 10 minut, więc „no-cache”)
    e.respondWith(fetch(SCOPE, { cache: 'no-cache' })
      .then(r => save(SCOPE, r.redirected ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers }) : r))
      .catch(() => caches.match(SCOPE).then(r => r || Response.error())));
    return;
  }
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => save(req, r))
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || Response.error())));
});

// Android: e-paragon udostępniony z aplikacji sklepu („Udostępnij” → Domownik). Plik zostaje tylko w telefonie:
// odkładamy go do pamięci podręcznej i otwieramy aplikację, która sama go odczyta (jak przy „+ Paragon”).
async function shareIn(req) {
  try {
    const fd = await req.formData(), files = fd.getAll('plik').filter(f => f && typeof f !== 'string' && f.size > 0 && f.size < 20e6).slice(0, 10);
    const c = await caches.open(SHARE);
    for (const k of await c.keys()) await c.delete(k);
    await Promise.all(files.map((f, i) => c.put(`${SCOPE}__udostepnione/${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'paragon') } }))));
  } catch (err) { console.warn('udostępnianie', err); }
  return Response.redirect(SCOPE + '?udostepnione=1#wydatki', 303);
}

// Powiadomienia push (poranne: zadania na dziś, obiad z planu, zamrażarka)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Domownik', { body: d.body || '', tag: d.tag || 'domownik', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './#dzis' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './#dzis', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({ go: new URL(url).hash.slice(1) || 'dzis' }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
