// Servidor de la web (Cloudflare Workers). Los archivos de public/ se sirven solos;
// aquí llegan los usuarios (cuentas.js), los secret spots, y las boyas y las noticias, porque sus servidores no dejan que las lea otra web desde el navegador.
import { paginas } from './paginas.js';
import { cuentas, usuarioDe } from './cuentas.js';
import { spots } from './spots.js';
import { opiniones } from './opiniones.js';
import { swells } from './swells.js';
export { Cuentas } from './cuentas.js';
export { Almacen } from './almacen.js';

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

// Titulares de los canales RSS públicos de cada medio: solo título, enlace y fecha.
// [nombre, principio de sus enlaces, canal, cuántos se enseñan]
const SURF30 = 'https://www.surf30.net/feeds/posts/default';
const MEDIOS = [
  ['DUKE Surf', 'https://dukesurf.com/', 'https://dukesurf.com/feed/', 3],
  ['Surf 30', 'https://www.surf30.net/', SURF30 + '?alt=rss&max-results=8', 3],
  ['ISA', 'https://isasurf.org/', 'https://isasurf.org/feed/', 2]
];
const SELECCION = [['Surf 30', 'https://www.surf30.net/', SURF30 + '/-/Selecci%C3%B3n%20espa%C3%B1ola%20de%20Surf?alt=rss&max-results=4', 3]];
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const texto = s => s.replace(/<!\[CDATA\[|\]\]>/g, '')
  .replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, n, k) => { const c = h ? parseInt(h, 16) : +n; return k ? ENT[k] ?? m : c <= 0x10ffff ? String.fromCodePoint(c) : ''; }).trim();
export function leerRss(xml, [medio, web, , cuantos]) {
  return xml.split(/<item[\s>]/, 13).slice(1).map(x => {
    const v = k => texto(x.match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`))?.[1] || '');
    return [v('title'), v('link'), Date.parse(v('pubDate')) / 1000, medio];
  }).filter(n => n[0] && !/^inocentada/i.test(n[0]) && n[1].startsWith(web) && n[2]).slice(0, cuantos);
}
// Si un medio falla, salen los demás.
async function noticias(medios) {
  const l = await Promise.all(medios.map(async m => {
    try { const r = await fetch(m[2], opciones()); return r.ok ? leerRss(await r.text(), m) : []; } catch { return []; }
  }));
  const n = l.flat().sort((a, b) => b[2] - a[2]);
  return n.length ? json(JSON.stringify(n)) : new Response('Sin datos', { status: 502 });
}

export default {
  async fetch(peticion, entorno, ctx) {
    const u = new URL(peticion.url);
    if (/^\/api\/cuenta(\/|$)/.test(u.pathname)) return cuentas(peticion, entorno, ctx);
    try {
      if (u.pathname === '/api/boya') return await boya(u.searchParams.get('id'));
      if (u.pathname === '/api/noaa') return await noaa();
      if (u.pathname === '/api/noticias') return await noticias(MEDIOS);
      if (u.pathname === '/api/seleccion') return await noticias(SELECCION);
      const s = await swells(peticion) || await opiniones(peticion, entorno) || await spots(peticion, entorno, () => usuarioDe(peticion, ctx));
      if (s) return s;
    } catch { return new Response('Sin datos', { status: 502 }); }
    return await paginas(peticion, entorno) || entorno.ASSETS.fetch(peticion);
  }
};
