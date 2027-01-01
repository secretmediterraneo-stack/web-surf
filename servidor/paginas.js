// Páginas que Google puede leer: una por playa (/playas/malvarrosa), una por provincia o país (/playas/mexico) y la lista (/playas).
// Son public/index.html con otro título y un texto propio, así que heredan cualquier cambio de diseño.
// La dirección de la web sale del enlace canonical de public/index.html: para cambiarla, basta con tocarlo allí.
import REGIONES from './paginas.json';

const RUMBOS = [['norte', 'tramontana'], ['noreste', 'gregal'], ['este', 'levante'], ['sureste', 'siroco'], ['sur', 'mediodía'], ['suroeste', 'lebeche'], ['oeste', 'poniente'], ['noroeste', 'mistral']];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rumbo = g => RUMBOS[Math.floor((g + 22.5) / 45) % 8];
const n = x => String(x).replace('.', ',');
const enlace = (ruta, texto) => `<a href="/playas/${ruta}">${esc(texto)}</a>`;
// Levante y poniente solo se usan en el Mediterráneo y el sur de España.
const viento = (g, r) => { const [a, b] = rumbo(g % 360); return r.vientos ? `${a} (${b})` : a; };

const TODAS = REGIONES.flatMap(r => r.playas.map(p => ({ ...p, region: r })));
const lejos = (a, b) => Math.hypot(a[1] - b[1], (a[2] - b[2]) * Math.cos(a[1] * Math.PI / 180)) * 111;
const vecinas = p => TODAS.filter(q => q.ruta !== p.ruta).map(q => [lejos(p.pico, q.pico), q]).filter(x => x[0] < 400).sort((a, b) => a[0] - b[0]).slice(0, 6).map(x => x[1]);

function textoClima({ años, umbral, dias, meses, rumbo: r, periodo }, mediterraneo) {
  const orden = MESES.map((m, k) => [meses[k], m]).sort((a, b) => b[0] - a[0]), tope = orden[0][0];
  const alto = umbral === 1 ? 'un metro' : `${n(umbral)} metros`;
  return `<h2>Cuándo hay olas</h2>
<p>En el mar frente a esta costa hay unos ${dias} días al año con olas de ${alto} o más${mediterraneo ? ' que vienen hacia la playa' : ''}. Los meses con más días son ${orden[0][1]}, ${orden[1][1]} y ${orden[2][1]}; el más tranquilo es ${orden[11][1]}. Lo habitual es que lleguen del ${RUMBOS[r][0]}, con un periodo de unos ${periodo} segundos.</p>
<ol class="meses" aria-label="Días al mes con olas de ${alto} o más">${meses.map((x, k) => `<li><b>${Math.round(x)}</b><i style="height:${Math.max(3, x / tope * 80).toFixed(0)}px"></i><abbr title="${MESES[k]}">${MESES[k][0].toUpperCase()}</abbr></li>`).join('')}</ol>
<p class="nota">Días de media al mes con olas de ${alto} o más, de ${años[0]} a ${años[1]}, según el modelo de olas de Open-Meteo a unos kilómetros de la costa. En la orilla la ola puede ser distinta.</p>`;
}

function textoPlaya(p) {
  const mira = p.pico[3], r = p.region, cerca = vecinas(p);
  return `<section id="sobre" class="sobre" lang="es">
<p class="migas"><a href="/">Secret Surf</a> › <a href="/playas">Playas</a> › ${enlace(r.ruta, r.nombre)}</p>
<h1>${esc(p.titulo)}</h1>
<p>${esc(p.donde)} Mira al ${rumbo(mira)[0]}. Arriba tienes la previsión de surf hora a hora para cinco días: altura de la ola, periodo, dirección, viento y marea.</p>
<h2>Qué viento le va bien</h2>
<p>El offshore, que sopla desde tierra y aquí es el del ${viento(mira + 180, r)}: peina la ola y la deja limpia. El del ${viento(mira, r)} entra de cara desde el mar y la desordena a partir de unos 13 km/h.</p>
${p.clima ? textoClima(p.clima, r.vientos) : ''}
${cerca.length ? `<h2>Otras playas cerca</h2>\n<ul class="enlaces">${cerca.map(q => `<li>${enlace(q.ruta, q.titulo)}</li>`).join('')}</ul>` : ''}
</section>`;
}

const textoRegion = r => `<section id="sobre" class="sobre" lang="es">
<p class="migas"><a href="/">Secret Surf</a> › <a href="/playas">Playas</a></p>
<h1>Previsión de surf en ${esc(r.en)}</h1>
<p>Olas, viento y marea hora a hora para cinco días. Elige una playa:</p>
<ul class="fichas">${r.playas.map(p => `<li>${enlace(p.ruta, p.nombre)}<p>${esc(p.donde.replace(` (${r.nombre}).`, '.'))} Viento bueno: ${viento(p.pico[3] + 180, r)}.</p></li>`).join('')}</ul>
<p class="nota">En la <a href="/">página principal</a> puedes buscar cualquier otra playa.</p>
</section>`;

const GRUPOS = [...new Set(REGIONES.map(r => r.grupo))];
const textoLista = () => `<section id="sobre" class="sobre" lang="es">
<p class="migas"><a href="/">Secret Surf</a></p>
<h1>Surf en España y América</h1>
<p>Previsión de olas, viento y marea de ${TODAS.length} playas, hora a hora y a cinco días.</p>
</section>`;
const textoTodas = () => `<section class="sobre" lang="es">
${GRUPOS.map(g => `<h2>${g}</h2><ul class="fichas">${REGIONES.filter(r => r.grupo === g).map(r => `<li>${enlace(r.ruta, r.nombre)}<p>${r.playas.map(p => enlace(p.ruta, p.nombre)).join(' · ')}</p></li>`).join('')}</ul>`).join('')}
</section>`;

const quitar = { element(e) { e.remove(); } };
const dato = x => JSON.stringify(x).replace(/</g, '\\u003c');

// Devuelve la respuesta, o null si la dirección no es de aquí.
export async function paginas(peticion, entorno) {
  const u = new URL(peticion.url), ruta = u.pathname;
  if (ruta !== '/robots.txt' && ruta !== '/sitemap.xml' && !/^\/playas(\/|$)/.test(ruta)) return null;
  if (peticion.method !== 'GET' && peticion.method !== 'HEAD') return new Response('Método no permitido', { status: 405 });
  if (ruta.startsWith('/playas') && ruta.endsWith('/')) return Response.redirect(u.origin + ruta.replace(/\/+$/, ''), 301);

  const inicio = await (await entorno.ASSETS.fetch(new URL('/', u))).text();
  const web = inicio.match(/<link rel="canonical" href="([^"]+?)\/?">/)?.[1] || u.origin;
  const cabeceras = tipo => ({ 'content-type': tipo + '; charset=utf-8', 'cache-control': 'public, max-age=600' });

  if (ruta === '/robots.txt') return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${web}/sitemap.xml\n`, { headers: cabeceras('text/plain') });
  if (ruta === '/sitemap.xml') {
    const l = ['/', '/playas', ...REGIONES.map(r => '/playas/' + r.ruta), ...TODAS.map(p => '/playas/' + p.ruta)];
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${l.map(x => `<url><loc>${web}${x}</loc></url>`).join('\n')}\n</urlset>\n`, { headers: cabeceras('application/xml') });
  }

  const cual = ruta.slice(8), lista = !cual, p = TODAS.find(x => x.ruta === cual), v = p ? p.region : REGIONES.find(x => x.ruta === cual);
  if (!v && !lista) return new Response('<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Página no encontrada</title><p>Esta página no existe. <a href="/">Ir a Secret Surf</a></p></html>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });

  const titulo = (p ? `${p.titulo}: olas, viento y surf hoy` : v ? `Surf en ${v.en}: olas y viento por playas` : 'Surf en España y América: previsión por playas') + ' | Secret Surf';
  const resumen = p
    ? `Previsión de surf hora a hora y a cinco días. ${p.titulo}: altura de la ola, periodo, viento y marea. Mira al ${rumbo(p.pico[3])[0]} y le va bien el viento del ${viento(p.pico[3] + 180, v)}.`
    : v ? `Previsión de olas y viento en ${v.playas.length} playas de surf en ${v.en}, hora a hora y a cinco días: ${v.playas.slice(0, 4).map(x => x.nombre).join(', ')}…`.replace(/^(.*en )1 playas(.*)$/, '$11 playa$2')
      : `Previsión de olas, viento y marea hora a hora en ${TODAS.length} playas de surf de España y ${REGIONES.filter(r => r.grupo !== 'España').length} países y territorios de América del Norte, América Central, el Caribe y América del Sur.`;
  const migas = [['Secret Surf', '/'], ['Playas', '/playas'], ...(v ? [[v.nombre, '/playas/' + v.ruta]] : []), ...(p ? [[p.titulo, ruta]] : [])];
  const ficha = [{ '@type': 'BreadcrumbList', itemListElement: migas.map(([name, x], k) => ({ '@type': 'ListItem', position: k + 1, name, item: web + x })) }];
  if (p) ficha.push({ '@type': 'Beach', name: p.titulo, url: web + ruta, geo: { '@type': 'GeoCoordinates', latitude: p.pico[1], longitude: p.pico[2] }, containedInPlace: { '@type': 'AdministrativeArea', name: v.nombre } });

  let r = new HTMLRewriter()
    .on('head', { element(e) { e.prepend('<base href="/">', { html: true }); e.append(`<script type="application/ld+json">${dato({ '@context': 'https://schema.org', '@graph': ficha })}</script>`, { html: true }); } })
    .on('title', { element(e) { e.setInnerContent(titulo); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute('content', resumen); } })
    .on('meta[name="claude:search"]', quitar)
    .on('link[rel="canonical"]', { element(e) { e.setAttribute('href', web + ruta); } });
  if (p) {
    // app.js abre la web en esta playa.
    r = r.on('head', { element(e) { e.append(`<script>window.PAGINA=${dato({ pico: p.pico, titulo })}</script>`, { html: true }); } })
      .on('#playa', { element(e) { e.setInnerContent(p.pico[0]); } })
      .on('#datos', { element(e) { e.after(textoPlaya(p), { html: true }); } });
  } else {
    for (const x of ['#fondo', 'header nav', '#usuario', '#tuyas', '#ahora', '#idioma', '#aviso', '#hoy', '#detalle', '#ficha', '#mapas', '#cerca', '#irPaises', '#contarSpot', '#actualidad', '#instalar', '#ajustes', 'dialog', 'script[src]']) r = r.on(x, quitar);
    if (lista) r = r.on('#paises .todas', quitar).on('#paises', { element(e) { e.after(textoTodas(), { html: true }); } });
    r = r.on('#datos', { element(e) { e.after(v ? textoRegion(v) : textoLista(), { html: true }); e.remove(); } });
  }
  return r.transform(new Response(inicio, { headers: cabeceras('text/html') }));
}
