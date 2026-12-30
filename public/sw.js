// Guarda la web para abrirla sin conexión. La previsión la guarda app.js.
// Al cambiar cualquier archivo, sube el número.
const V = 'mar-10';
const ARCHIVOS = ['./', 'estilo.css', 'motor.js', 'textos.js', 'actualidad.js', 'app.js', 'campeonatos.json', 'playas.json', 'enlaces.json', 'manifest.webmanifest',
  'fuentes/barlow-condensed-latin-600-normal.woff2', 'fuentes/barlow-condensed-latin-800-normal.woff2', 'iconos/192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || new URL(e.request.url).pathname.includes('/api/')) return;
  // Las fotos de fondo y la lista del mundo no se bajan de golpe: se guardan la primera vez que se usan.
  const foto = e.request.url.includes('/fondos/') || e.request.url.endsWith('/mundo.json');
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(n => {
    if (foto && n.ok) { const c = n.clone(); e.waitUntil(caches.open(V).then(x => x.put(e.request, c))); }
    return n;
  })));
});
