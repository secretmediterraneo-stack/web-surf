// Lo que dicen los surfistas de cada spot: cuánta gente suele haber (0 poca, 1 normal, 2 petado), si hay localismo (0 buen rollo, 1 localismo) y con qué marea va mejor (0 baja, 1 media, 2 alta, 3 todas).
// Una opinión por móvil y spot; se puede cambiar o quitar. No se guardan la IP ni el identificador del móvil, solo una huella distinta en cada spot.
import { almacen, unir } from './spots.js';

const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
// La misma clave que usa la web: latitud y longitud con tres decimales.
const esSpot = x => typeof x === 'string' && /^-?\d{1,2}\.\d{3},-?\d{1,3}\.\d{3}$/.test(x) && Math.abs(+x.split(',')[0]) <= 90 && Math.abs(+x.split(',')[1]) <= 180;
const voto = (x, tope) => x === null || (Number.isInteger(x) && x >= 0 && x <= tope);

// Devuelve la respuesta, o null si la dirección no es de aquí.
export async function opiniones(peticion, entorno) {
  const u = new URL(peticion.url);
  if (u.pathname !== '/api/opiniones') return null;
  await unir(entorno, u.hostname);
  const db = almacen(entorno, u.hostname);
  if (peticion.method === 'GET') {
    const spot = u.searchParams.get('spot');
    return esSpot(spot) ? json(await db.opiniones(spot)) : json({ error: 'datos' }, 400);
  }
  if (peticion.method !== 'POST') return new Response('Método no permitido', { status: 405 });
  if (peticion.headers.get('origin') !== u.origin) return json({ error: 'origen' }, 403);
  if (+(peticion.headers.get('content-length') || 9999) > 500) return json({ error: 'largo' }, 413);
  const x = await peticion.json().catch(() => null);
  if (!esSpot(x?.spot) || !voto(x.gente, 2) || !voto(x.local, 1) || (x.marea !== undefined && !voto(x.marea, 3)) || typeof x.quien !== 'string' || !/^[0-9a-f-]{36}$/.test(x.quien)) return json({ error: 'datos' }, 400);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x.quien + ' ' + x.spot)));
  const quien = Array.from(h.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  const r = await db.opinar(x.spot, quien, x.gente, x.local, peticion.headers.get('cf-connecting-ip') || '', x.marea);
  return r ? json(r) : json({ error: 'muchos' }, 429);
}
