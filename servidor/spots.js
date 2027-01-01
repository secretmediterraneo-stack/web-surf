// «Cuéntanos tu secret spot»: recibir los spots, revisarlos en privado y servir los publicados.
// La página /revisar pide una clave que va en el propio enlace, detrás de #, y no llega a los registros del servidor.
// Aquí solo está su huella (SHA-256). Para cambiar la clave: genera otra al azar, de 32 bytes, y pon su huella.
const HUELLA = 'cf292d33f1ab28f576fa9929e4fe74b6172fbfa0c13e151d2a7e3d19e2284381';

const json = (x, status = 200, cache = 'no-store') => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache } });
const limpio = (x, n) => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n) : '';
const numero = (x, a, b) => typeof x === 'number' && x >= a && x <= b;

// La dirección antigua usa el almacén de la buena, para que las dos tengan los mismos spots y opiniones.
const ANTIGUA = 'web-surf.secretmediterraneo.workers.dev';
// En la UE; en local no existe esa opción.
const abrir = (almacenes, host) => (host === 'localhost' || host === '127.0.0.1' ? almacenes : almacenes.jurisdiction('eu')).getByName('spots');
export const almacen = (entorno, host) => abrir(host === ANTIGUA ? entorno.COMUN : entorno.ALMACEN, host);
// Lo que se guardó en la antigua antes de unirlas se copia una sola vez. Hay que esperarla antes de usar almacen().
let copiado = false;
export async function unir(entorno, host) {
  if (host !== ANTIGUA || copiado) return;
  const suyo = abrir(entorno.ALMACEN, host), datos = await suyo.porCopiar();
  if (datos) { await abrir(entorno.COMUN, host).recibir(datos); await suyo.yaCopiado(); }
  copiado = true;
}

export function leerSpot(x) {
  const s = { nombre: limpio(x?.nombre, 60).replace(/\s+/g, ' '), lat: x?.lat, lon: x?.lon, mira: x?.mira ?? -1, notas: limpio(x?.notas, 600), permiso: x?.permiso === true };
  if (!s.nombre || !numero(s.lat, -90, 90) || !numero(s.lon, -180, 180) || !Number.isInteger(s.mira) || !numero(s.mira, -1, 359)) return null;
  s.lat = +s.lat.toFixed(5); s.lon = +s.lon.toFixed(5);
  return s;
}

async function esRoque(peticion) {
  const clave = peticion.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clave)));
  const buena = Uint8Array.from(HUELLA.match(/../g), x => parseInt(x, 16));
  return crypto.subtle.timingSafeEqual(h, buena);
}

// Devuelve la respuesta, o null si la dirección no es de aquí.
export async function spots(peticion, entorno, quien) {
  const u = new URL(peticion.url), que = u.pathname, metodo = peticion.method;
  if (que === '/revisar') return new Response(PAGINA, { headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" } });
  if (que !== '/api/spots' && que !== '/api/revisar') return null;
  await unir(entorno, u.hostname);
  const db = almacen(entorno, u.hostname);

  if (que === '/api/spots' && metodo === 'GET') return json(await db.publicados(), 200, 'public, max-age=600');
  if (que === '/api/spots' && metodo === 'POST') {
    if (peticion.headers.get('origin') !== u.origin) return json({ error: 'origen' }, 403);
    if (+(peticion.headers.get('content-length') || 9999) > 8000) return json({ error: 'largo' }, 413);
    const s = leerSpot(await peticion.json().catch(() => null));
    if (!s) return json({ error: 'datos' }, 400);
    // El usuario sale de su sesión, nunca del formulario. Sin cuenta, null.
    const id = await db.enviar(s, (await quien())?.id ?? null, peticion.headers.get('cf-connecting-ip') || '');
    return id ? json({ id }, 201) : json({ error: 'muchos' }, 429);
  }
  if (que === '/api/revisar') {
    if (!await esRoque(peticion)) return json({ error: 'clave' }, 401);
    if (metodo === 'GET') return json(await db.todos());
    if (metodo === 'POST') {
      const x = await peticion.json().catch(() => null);
      if (typeof x?.id !== 'string') return json({ error: 'datos' }, 400);
      if (x.accion === 'publicar' || x.accion === 'ocultar') await db.publicar(x.id, x.accion === 'publicar');
      else if (x.accion === 'borrar') await db.quitar(x.id);
      else return json({ error: 'datos' }, 400);
      return json(await db.todos());
    }
  }
  return new Response('Método no permitido', { status: 405 });
}

const PAGINA = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Revisar secret spots</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:680px;padding:20px 16px 48px;font:18px/1.4 system-ui,sans-serif;color:#071c27;background:#fff}
h1{font-size:30px;line-height:1.1;margin:0 0 6px}h2{font-size:24px;margin:0;overflow-wrap:anywhere}p{margin:6px 0;overflow-wrap:anywhere;white-space:pre-line}
article{border:1px solid #c3cfd6;border-radius:14px;padding:16px;margin-top:14px}.gris{color:#435a66}.publicado{border:2px solid #1fb257}
a{color:#005f87;font-weight:700;display:inline-block;padding:6px 0}.botones{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
button{font:inherit;font-weight:700;min-height:48px;padding:0 18px;border-radius:12px;border:2px solid #071c27;background:#fff;color:#071c27;cursor:pointer}button.si{background:#071c27;color:#fff}button.no{border-color:#b3261e;color:#b3261e}
</style></head><body><h1>Secret spots 🤫</h1><p id="estado" class="gris" role="status">Cargando…</p><main id="lista"></main>
<script>
const G = x => document.getElementById(x);
let clave = location.hash.slice(1);
try { if (clave) localStorage.setItem('revisar', clave); else clave = localStorage.getItem('revisar') || ''; } catch {}
if (location.hash) history.replaceState(null, '', location.pathname);
const RUMBOS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
function el(tipo, texto, clase) { const e = document.createElement(tipo); if (texto) e.textContent = texto; if (clase) e.className = clase; return e; }
async function pedir(cuerpo) {
  try {
    const r = await fetch('/api/revisar', { method: cuerpo ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + clave, 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) });
    if (r.status === 401) { G('estado').textContent = 'Abre esta página con tu enlace privado completo.'; return; }
    if (!r.ok) throw 0;
    pintar(await r.json());
  } catch { G('estado').textContent = 'No se pudo conectar. Vuelve a intentarlo.'; }
}
function pintar(l) {
  const n = l.filter(s => s.permiso && !s.publicado).length;
  G('estado').textContent = l.length ? l.length + (l.length === 1 ? ' spot recibido' : ' spots recibidos') + '. Por publicar: ' + n + '.' : 'Todavía no ha llegado ninguno.';
  G('lista').replaceChildren(...l.map(s => {
    const a = el('article', '', s.publicado ? 'publicado' : ''), b = el('div', '', 'botones');
    const boton = (t, accion, clase) => { const x = el('button', t, clase); x.onclick = () => { x.disabled = true; pedir({ id: s.id, accion }); }; b.append(x); return x; };
    a.append(el('h2', s.nombre), el('p', new Date(s.creado).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' }) + (s.mira >= 0 ? '. Mira al ' + RUMBOS[Math.round(s.mira / 45) % 8] : ''), 'gris'));
    if (s.notas) a.append(el('p', s.notas));
    const m = el('a', 'Ver en el mapa ↗'); m.href = 'https://www.google.com/maps?t=k&q=' + s.lat + ',' + s.lon; m.target = '_blank'; m.rel = 'noopener noreferrer'; a.append(m);
    a.append(el('p', s.publicado ? '✅ Publicado en la web' : s.permiso ? 'Se puede publicar' : '🤫 Quiere que siga en secreto: no se puede publicar'));
    if (s.publicado) boton('Quitar de la web', 'ocultar'); else if (s.permiso) boton('Publicar', 'publicar', 'si');
    const d = el('button', 'Borrar', 'no');
    d.onclick = () => { if (d.dataset.seguro) { d.disabled = true; pedir({ id: s.id, accion: 'borrar' }); } else { d.dataset.seguro = 1; d.textContent = '¿Seguro? Borrar'; } };
    b.append(d); a.append(b); return a;
  }));
}
pedir();
</script></body></html>`;
