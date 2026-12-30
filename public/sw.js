// Guarda la web para abrirla sin conexión. La previsión la guarda app.js.
// Al cambiar cualquier archivo, sube el número.
const V = 'mar-11';
const ARCHIVOS = ['./', 'estilo.css', 'motor.js', 'textos.js', 'actualidad.js', 'app.js', 'campeonatos.json', 'playas.json', 'enlaces.json', 'manifest.webmanifest',
  'fuentes/saira-semi-condensed-latin-500-normal.woff2', 'fuentes/saira-semi-condensed-latin-700-normal.woff2', 'iconos/192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || new URL(e.request.url).pathname.includes('/api/')) return;
  // La lista del mundo no se baja de golpe: se guarda la primera vez que se usa.
  const mundo = e.request.url.endsWith('/mundo.json');
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(n => {
    if (mundo && n.ok) { const c = n.clone(); e.waitUntil(caches.open(V).then(x => x.put(e.request, c))); }
    return n;
  })));
});
