// Mapa de swells. Los datos los prepara GitHub (.github/workflows/swells.yml) y los deja en la entrega «mapas» del repositorio;
// aquí se busca la pasada más reciente y se sirve cada momento por separado. El formato está explicado en herramientas/swells.py.
const ENTREGA = 'https://github.com/secretmediterraneo-stack/web-surf/releases/download/mapas/swells2-';
const H6 = 6 * 36e5;

// Un fallo suelto de GitHub se vuelve a intentar; un 404 es que esa pasada no está.
const trozo = (pasada, desde, hasta, dura, otra = true) => fetch(`${ENTREGA}${pasada}.bin`, {
  headers: { range: `bytes=${desde}-${hasta - 1}` }, signal: AbortSignal.timeout(15000),
  cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': dura, 404: 300, '500-599': 0 } }
}).then(async r => {
  if (!r.ok) {
    await r.body?.cancel();
    return otra && r.status !== 404 ? trozo(pasada, desde, hasta, dura, false) : null;
  }
  const b = await r.arrayBuffer();
  return r.status === 206 ? b : b.slice(desde, hasta);
});
// Una pasada no cambia nunca: su índice se queda en memoria.
const indices = new Map();
async function leerIndice(pasada) {
  if (indices.has(pasada)) return indices.get(pasada);
  const b = await trozo(pasada, 0, 4096, 86400);
  if (!b) return null;
  const v = new DataView(b), n = v.getUint32(4, true);
  if (v.getUint32(0) !== 0x53573031 || n > 4088) return null; // «SW01»
  const i = { ...JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))), base: 8 + n };
  if (indices.size > 8) indices.clear();
  indices.set(pasada, i);
  return i;
}

export async function swells(peticion) {
  const u = new URL(peticion.url);
  if (u.pathname !== '/api/swells') return null;
  const mal = (estado, x) => new Response(x, { status: estado });
  if (peticion.method !== 'GET') return mal(405, 'Método no permitido');
  const pasada = u.searchParams.get('pasada');
  if (pasada == null) {
    // Una pasada tarda unas cinco horas en estar lista. Se retrocede hasta dos días.
    for (let k = 0, t = Math.floor((Date.now() - 3 * 36e5) / H6) * H6; k < 8; k++, t -= H6) {
      const c = new Date(t).toISOString().replace(/\D/g, '').slice(0, 10), i = await leerIndice(c);
      if (i) return Response.json({ pasada: c, inicio: i.inicio, horas: i.horas, mallas: i.mallas }, { headers: { 'cache-control': 'public, max-age=600' } });
    }
    return mal(502, 'Sin datos');
  }
  const n = +u.searchParams.get('n');
  if (!/^\d{10}$/.test(pasada) || !Number.isInteger(n) || n < 0) return mal(400, 'Petición no válida');
  const i = await leerIndice(pasada);
  if (!i || n >= i.largos.length) return mal(404, 'Sin datos');
  const desde = i.base + i.largos.slice(0, n).reduce((a, b) => a + b, 0), b = await trozo(pasada, desde, desde + i.largos[n], 86400);
  if (!b) return mal(502, 'Sin datos');
  // Ya viene comprimido con gzip: el navegador lo abre solo.
  return new Response(b, { encodeBody: 'manual', headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': 'public, max-age=86400, immutable' } });
}
