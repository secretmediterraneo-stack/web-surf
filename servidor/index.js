// Servidor de la web (Cloudflare Workers). Los archivos de public/ se sirven solos;
// aquí solo llegan las boyas, porque sus servidores no dejan que las lea otra web desde el navegador.
const ICATMAR = ['BUOY_CDCR_WAVE', 'BUOY_TORD_WAVE', 'BUOY_TARR_WAVE', 'BUOY_TORT_WAVE'];
// Diez minutos de caché, para no pedir de más. Los errores no se guardan.
const opciones = () => ({ cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 600, '300-599': 0 } }, signal: AbortSignal.timeout(10000) });
const json = texto => new Response(texto, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' } });

// Cataluña: ICATMAR e ICM-CSIC, CC BY 4.0.
async function boya(id) {
  if (!ICATMAR.includes(id)) return new Response('Boya desconocida', { status: 400 });
  const r = await fetch(`https://hebe.icm.csic.es/erddap/tabledap/${id}.json?time%2CVHM0_WAVE%2CVTPK_WAVE%2CVMDR_WAVE&time%3E%3Dnow-3hours`, opciones());
  return r.ok ? json(await r.text()) : new Response('Sin datos', { status: 502 });
}

// Estados Unidos y otros países: últimas medidas de la NOAA (dominio público).
// Devuelve [número, lat, lon, hora, altura, periodo, dirección] de las boyas que miden olas.
function leerNoaa(texto, ahora) {
  const v = x => (x === 'MM' ? null : +x);
  return texto.split('\n').filter(l => l && l[0] !== '#').map(l => l.trim().split(/\s+/))
    .map(c => [c[0], +c[1], +c[2], Date.UTC(c[3], c[4] - 1, c[5], c[6], c[7]) / 1000, v(c[11]), v(c[12]) || null, v(c[14])])
    .filter(b => b[4] != null && ahora - b[3] < 3 * 3600);
}
async function noaa() {
  const r = await fetch('https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt', opciones());
  return r.ok ? json(JSON.stringify(leerNoaa(await r.text(), Date.now() / 1000))) : new Response('Sin datos', { status: 502 });
}

export default {
  async fetch(peticion, entorno) {
    const u = new URL(peticion.url);
    try {
      if (u.pathname === '/api/boya') return await boya(u.searchParams.get('id'));
      if (u.pathname === '/api/noaa') return await noaa();
    } catch { return new Response('Sin datos', { status: 502 }); }
    return entorno.ASSETS.fetch(peticion);
  }
};
