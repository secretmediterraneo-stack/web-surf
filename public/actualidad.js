// Campeonatos y noticias. Las fechas están en campeonatos.json: [inicio, fin, circuito, lugar es, lugar en, país es, país en];
// circuito 0 Championship Tour, 1 Challenger Series, 2 Mundial ISA por selecciones.
// Las condiciones de la WSL y de la Federación Española (FESURF) no permiten copiar sus textos: no se leen sus webs.
const Actualidad = (() => {
  const TX = {
    campeonatos: ['Campeonatos', 'Contests'], ahora: ['En juego ahora', 'On now'], proximo: ['El próximo', 'Next up'],
    manana: ['Empieza mañana', 'Starts tomorrow'], faltan: [n => `Faltan ${n} días`, n => `In ${n} days`],
    todos: ['Ver los demás', 'See the rest'],
    circuitos: [['Mundial WSL', 'Segunda división de la WSL', 'Mundial ISA, por selecciones'], ['WSL Championship Tour', 'WSL Challenger Series', 'ISA World Surfing Games, national teams']],
    plazo: ['Son los días reservados: se compite cuando hay buenas olas.', 'These are the booked days: they compete when the waves are good.'],
    noticias: ['Noticias de DUKE Surf', 'DUKE Surf news'], castellano: ['', 'In Spanish'], cargando: ['Cargando…', 'Loading…'],
    sinNoticias: ['Ahora no se pueden cargar los titulares.', 'Headlines can’t be loaded right now.'], masDuke: ['Más en DUKE Surf', 'More on DUKE Surf'],
    seleccion: ['Selección española', 'Spanish national team'], buscar: ['Últimas noticias', 'Latest news'], espana: ['España en DUKE Surf', 'Spain on DUKE Surf'],
    cita: ['Próxima gran cita', 'Next big event']
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const enlace = (url, titulo, sub) => `<a href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(titulo)}</span><small>${esc(sub)}</small></a>`;
  let lista = [], noticias = null, idioma = 0; // noticias: null cargando, [] sin titulares

  const dias = s => Date.parse(s + 'T00:00Z') / 864e5;
  function hoy() { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5; }
  const fecha = (s, o) => new Date(s + 'T00:00Z').toLocaleDateString(idioma ? 'en-GB' : 'es', { ...o, timeZone: 'UTC' }).replace('.', '');
  function fechas([a, b]) {
    const m = s => fecha(s, { month: 'short' }), d = s => +s.slice(8);
    return a.slice(0, 7) === b.slice(0, 7) ? [`${d(a)}–${d(b)}`, m(a)] : [`<span>${d(a)} ${m(a)}</span><span>${d(b)} ${m(b)}</span>`, ''];
  }
  function fila(c, grande) {
    const t = k => TX[k][idioma], [n, m] = fechas(c), falta = dias(c[0]) - hoy();
    const estado = falta <= 0 ? t('ahora') : falta === 1 ? t('manana') : t('faltan')(falta);
    return `<div class="camp c${c[2]}${grande ? ' primero' : ''}"><p class="dia"><b>${n}</b>${m}</p><div>${grande ? `<p class="estado">${falta <= 0 ? '' : t('proximo') + ' · '}${estado}</p>` : ''}<h3>${esc(c[3 + idioma])}</h3><p>${esc(c[5 + idioma])} · ${t('circuitos')[c[2]]}</p></div></div>`;
  }
  function pintar(i) {
    idioma = i;
    const t = k => TX[k][idioma], v = lista.filter(c => dias(c[1]) >= hoy()), isa = v.find(c => c[2] === 2);
    const resto = v.slice(4), abierto = document.querySelector('#campeonatos details')?.open;
    const $ = id => document.getElementById(id);
    $('campeonatos').hidden = !v.length;
    $('campeonatos').innerHTML = `<h2>${t('campeonatos')}</h2>` + v.slice(0, 4).map((c, k) => fila(c, !k)).join('') +
      (resto.length ? `<details${abierto ? ' open' : ''}><summary>${t('todos')} (${resto.length})</summary>${resto.map(c => fila(c)).join('')}</details>` : '') +
      `<p class="nota">${t('plazo')} <a href="https://www.worldsurfleague.com/" target="_blank" rel="noopener">World Surf League</a> · <a href="https://isasurf.org/" target="_blank" rel="noopener">ISA</a></p>`;
    $('noticias').innerHTML = `<h2>${t('noticias')}</h2>${t('castellano') ? `<p>${t('castellano')}</p>` : ''}` +
      (noticias === null ? `<p>${t('cargando')}</p>` : noticias.length ? noticias.map(([x, url, s]) => enlace(url, x, new Date(s * 1000).toLocaleDateString(idioma ? 'en-GB' : 'es', { day: 'numeric', month: 'short' }).replace('.', ''))).join('') : `<p>${t('sinNoticias')}</p>`) +
      enlace('https://dukesurf.com/', t('masDuke'), 'dukesurf.com');
    $('seleccion').innerHTML = `<h2>${t('seleccion')}</h2>` + (isa ? `<h3>${t('cita')}</h3>` + fila(isa) : '') +
      enlace('https://news.google.com/search?q=' + encodeURIComponent('"selección española" surf') + '&hl=es&gl=ES&ceid=ES:es', t('buscar'), 'Google News') +
      enlace('https://dukesurf.com/espana/', t('espana'), 'dukesurf.com');
  }
  const traer = u => fetch(u).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
  traer('campeonatos.json').then(x => { lista = x; pintar(idioma); }).catch(() => {});
  traer('api/noticias').then(x => { noticias = x; }, () => { noticias = []; }).then(() => pintar(idioma));
  return { pintar };
})();
