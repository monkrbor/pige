// Pigé sans internet. Le réseau d'abord, pour avoir la dernière version ; la copie gardée ici s'il est coupé ou trop lent.
const CACHE = 'pige-1', FICHIERS = ['./', 'app.js', 'ias.js', 'lire-pdf.js', 'ecrire-pdf.js', 'revision.js', 'exemple.js', 'icone.png', 'manifest.webmanifest'];
addEventListener('install', (e) => { skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS))); });
addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), chezNous = u.origin === location.origin;
  if (e.request.method !== 'GET' || !(chezNous || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return; // les demandes aux IA ne passent jamais par ici
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), garde = await cache.match(e.request, { ignoreSearch: chezNous });
    const reseau = fetch(e.request, chezNous ? { cache: 'no-cache' } : {}).then((r) => {
      if ((r.ok || r.type === 'opaque') && !r.redirected && !(chezNous && u.search)) cache.put(e.request, r.clone()).catch(() => {}); // une adresse avec « ?code= » (retour de connexion) n'est pas gardée
      return r;
    });
    return garde ? Promise.race([reseau.catch(() => garde), new Promise((ok) => setTimeout(ok, 4000, garde))]) : reseau;
  })());
});
