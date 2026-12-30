// Páginas que Google puede leer: una por playa (/playas/malvarrosa) y una por provincia (/playas/valencia).
// Son public/index.html con otro título y un texto propio, así que heredan cualquier cambio de diseño.
// La dirección de la web sale del enlace canonical de public/index.html: para cambiarla, basta con tocarlo allí.
import PROVINCIAS from './paginas.json';

const RUMBOS = [['norte', 'tramontana'], ['noreste', 'gregal'], ['este', 'levante'], ['sureste', 'siroco'], ['sur', 'mediodía'], ['suroeste', 'lebeche'], ['oeste', 'poniente'], ['noroeste', 'mistral']];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const rumbo = g => RUMBOS[Math.floor((g + 22.5) / 45) % 8];
const minus = s => s[0].toLowerCase() + s.slice(1);
const enlace = (ruta, texto) => `<a href="/playas/${ruta}">${esc(texto)}</a>`;

const TODAS = PROVINCIAS.flatMap(v => v.playas.map(p => ({ ...p, provincia: v })));
const rutaDe = v => plano(v.nombre);

function vecinas(p) {
  const lejos = q => Math.hypot(q.pico[1] - p.pico[1], (q.pico[2] - p.pico[2]) * 0.77);
  return TODAS.filter(q => q.ruta !== p.ruta).sort((a, b) => lejos(a) - lejos(b)).slice(0, 5);
}

function textoPlaya(p) {
  const mira = p.pico[3], mar = rumbo(mira), tierra = rumbo((mira + 180) % 360);
  const orden = MESES.map((m, k) => [p.meses[k], m]).sort((a, b) => b[0] - a[0]);
  const tope = orden[0][0], flojo = orden[11], n = x => String(x).replace('.', ',');
  return `<section id="sobre" lang="es">
<p class="migas"><a href="/">Secret Surf</a> › ${enlace(rutaDe(p.provincia), p.provincia.nombre)}</p>
<h1>${esc(p.nombre)}</h1>
<p>${esc(p.donde)} Mira al ${mar[0]}. Arriba tienes la previsión de surf hora a hora para cinco días: altura de la ola, periodo, dirección, viento y marea.</p>
<h2>Qué viento le va bien</h2>
<p>El de tierra, que aquí es el del ${tierra[0]} (${tierra[1]}): peina la ola y la deja limpia. El del ${mar[0]} (${mar[1]}) entra de cara desde el mar y la desordena a partir de unos 13 km/h.</p>
<h2>Cuándo hay olas</h2>
<p>En el mar frente a esta costa hay unos ${p.dias} días al año con olas de un metro o más que vienen hacia la playa. Los meses con más días son ${orden[0][1]}, ${orden[1][1]} y ${orden[2][1]}; el más tranquilo es ${flojo[1]}. Lo habitual es que lleguen del ${RUMBOS[p.rumbo][0]}, con un periodo de unos ${p.periodo} segundos.</p>
<ol class="meses" aria-label="Días al mes con olas de un metro o más">${p.meses.map((x, k) => `<li><b>${n(Math.round(x))}</b><i style="height:${Math.max(3, x / tope * 80).toFixed(0)}px"></i><abbr title="${MESES[k]}">${MESES[k][0].toUpperCase()}</abbr></li>`).join('')}</ol>
<p class="nota">Días de media al mes, de 2022 a 2025, según el modelo de olas de Open-Meteo a unos kilómetros de la costa. En la orilla la ola suele ser más pequeña.</p>
<h2>Playas cercanas con página propia</h2>
<ul class="enlaces">${vecinas(p).map(q => `<li>${enlace(q.ruta, q.nombre)}</li>`).join('')}</ul>
</section>`;
}

const textoProvincia = v => `<section id="sobre" lang="es">
<p class="migas"><a href="/">Secret Surf</a></p>
<h1>Previsión de surf en las playas de ${v.nombre}</h1>
<p>Olas, viento y marea hora a hora para cinco días. Están ordenadas de norte a sur.</p>
<ul class="fichas">${v.playas.map(p => `<li>${enlace(p.ruta, p.nombre)}<p>${esc(p.donde)} Viento bueno: ${rumbo((p.pico[3] + 180) % 360)[1]}.</p></li>`).join('')}</ul>
<p>Otras provincias: ${PROVINCIAS.filter(x => x !== v).map(x => enlace(rutaDe(x), x.nombre)).join(' · ')}</p>
<p class="nota">En la <a href="/">página principal</a> puedes buscar cualquier otra playa.</p>
</section>`;

const poner = html => ({ element(e) { e.after(html, { html: true }); } });
const quitar = { element(e) { e.remove(); } };
const dato = x => JSON.stringify(x).replace(/</g, '\\u003c');

// Devuelve la respuesta, o null si la dirección no es de aquí.
export async function paginas(peticion, entorno) {
  const u = new URL(peticion.url), ruta = u.pathname;
  if (ruta !== '/robots.txt' && ruta !== '/sitemap.xml' && !/^\/playas(\/|$)/.test(ruta)) return null;
  if (peticion.method !== 'GET' && peticion.method !== 'HEAD') return new Response('Método no permitido', { status: 405 });
  if (/^\/playas\/?$/.test(ruta)) return Response.redirect(u.origin + '/', 302);
  if (ruta.startsWith('/playas/') && ruta.endsWith('/')) return Response.redirect(u.origin + ruta.replace(/\/+$/, ''), 301);

  const inicio = await (await entorno.ASSETS.fetch(new URL('/', u))).text();
  const web = inicio.match(/<link rel="canonical" href="([^"]+?)\/?">/)?.[1] || u.origin;
  const cabeceras = tipo => ({ 'content-type': tipo + '; charset=utf-8', 'cache-control': 'public, max-age=600' });

  if (ruta === '/robots.txt') return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${web}/sitemap.xml\n`, { headers: cabeceras('text/plain') });
  if (ruta === '/sitemap.xml') {
    const l = ['/', ...PROVINCIAS.map(v => '/playas/' + rutaDe(v)), ...TODAS.map(p => '/playas/' + p.ruta)];
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${l.map(x => `<url><loc>${web}${x}</loc></url>`).join('\n')}\n</urlset>\n`, { headers: cabeceras('application/xml') });
  }

  const cual = ruta.slice(8), p = TODAS.find(x => x.ruta === cual), v = p ? p.provincia : PROVINCIAS.find(x => rutaDe(x) === cual);
  if (!v) return new Response('<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Página no encontrada</title><p>Esta página no existe. <a href="/">Ir a Secret Surf</a></p></html>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });

  const titulo = p ? `${p.nombre}: olas, viento y surf hoy | Secret Surf` : `Surf en ${v.nombre}: olas y viento por playas | Secret Surf`;
  const resumen = p
    ? `Previsión de olas para la ${minus(p.nombre)}, hora a hora y a cinco días: altura, periodo, viento y marea. Mira al ${rumbo(p.pico[3])[0]} y le va bien el viento de ${rumbo((p.pico[3] + 180) % 360)[1]}.`
    : `Previsión de olas y viento en ${v.playas.length} playas de la provincia de ${v.nombre}, de norte a sur, hora a hora y a cinco días.`;
  const migas = [['Secret Surf', '/'], [v.nombre, '/playas/' + rutaDe(v)], ...(p ? [[p.nombre, ruta]] : [])];
  const ficha = [{ '@type': 'BreadcrumbList', itemListElement: migas.map(([name, x], k) => ({ '@type': 'ListItem', position: k + 1, name, item: web + x })) }];
  if (p) ficha.push({ '@type': 'Beach', name: p.nombre, url: web + ruta, geo: { '@type': 'GeoCoordinates', latitude: p.pico[1], longitude: p.pico[2] }, containedInPlace: { '@type': 'AdministrativeArea', name: v.nombre } });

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
      .on('#datos', poner(textoPlaya(p)));
  } else {
    for (const x of ['#fondo', 'header nav', '#ahora', '#idioma', '#aviso', '#cerca', '#actualidad', '#instalar', '#ajustes', 'dialog', 'script[src]']) r = r.on(x, quitar);
    r = r.on('#datos', { element(e) { e.after(textoProvincia(v), { html: true }); e.remove(); } });
  }
  return r.transform(new Response(inicio, { headers: cabeceras('text/html') }));
}
