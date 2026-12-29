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
    noticias: ['Noticias de surf', 'Surf news'], fuentes: ['Fuentes', 'Sources'], idiomaOriginal: ['', 'Headlines are in their original language.'], cargando: ['Cargando…', 'Loading…'],
    sinNoticias: ['Ahora no se pueden cargar los titulares.', 'Headlines can’t be loaded right now.'],
    seleccion: ['Selección española', 'Spanish national team'], buscar: ['Más noticias de la selección', 'More team news'],
    instagram: ['Al día en Instagram', 'Latest on Instagram'], cuentas: [['Organismos', 'Marcas', 'Medios'], ['Organisations', 'Brands', 'Media']],
    cita: ['Próxima gran cita', 'Next big event']
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const enlace = (url, titulo, sub) => `<a href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(titulo)}</span><small>${esc(sub)}</small></a>`;
  const MEDIOS = [['DUKE Surf', 'https://dukesurf.com/'], ['Surf 30', 'https://www.surf30.net/'], ['ISA', 'https://isasurf.org/']];
  // Cuentas oficiales, tomadas de las webs de cada una. Instagram no deja leer sus publicaciones sin permiso: solo se enlazan.
  const CUENTAS = [
    [['WSL', 'wsl'], ['ISA', 'isasurfing'], ['FESurfing', 'fesurfing_']],
    [['Rip Curl', 'ripcurl'], ['Quiksilver', 'quiksilver'], ['Billabong', 'billabong_europe'], ['O’Neill', 'oneilleurope'], ['Pukas', 'pukassurf']],
    [['DUKE Surf', 'duke_surf'], ['Surf 30', 'surf30']]
  ];
  let lista = [], noticias = null, equipo = [], idioma = 0; // noticias: null cargando, [] sin titulares

  const titular = ([x, url, s, medio]) => `<a class="titular" href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(x)}</span><small><b>${esc(medio)}</b> · ${fecha(new Date(s * 1000).toISOString().slice(0, 10), { day: 'numeric', month: 'short' })}</small></a>`;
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
    $('noticias').innerHTML = `<h2>${t('noticias')}</h2>` +
      (noticias === null ? `<p>${t('cargando')}</p>` : noticias.map(titular).join('') || `<p>${t('sinNoticias')}</p>`) +
      `<p class="nota">${t('fuentes')}: ${MEDIOS.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join(' · ')}. ${t('idiomaOriginal')}</p>`;
    $('seleccion').innerHTML = `<h2>${t('seleccion')}</h2>` + (isa ? `<h3>${t('cita')}</h3>` + fila(isa) : '') + equipo.map(titular).join('') +
      enlace('https://news.google.com/search?q=' + encodeURIComponent('"selección española" surf') + '&hl=es&gl=ES&ceid=ES:es', t('buscar'), 'Google News');
    $('instagram').innerHTML = `<h2>${t('instagram')}</h2>` + CUENTAS.map((g, k) => `<h3>${t('cuentas')[k]}</h3><div class="cuentas">` +
      g.map(([n, c]) => `<a href="https://www.instagram.com/${c}/" target="_blank" rel="noopener"><b>${n}</b><small>@${c}</small></a>`).join('') + '</div>').join('');
  }
  const traer = u => fetch(u).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
  traer('campeonatos.json').then(x => { lista = x; pintar(idioma); }).catch(() => {});
  traer('api/noticias').then(x => { noticias = x; }, () => { noticias = []; }).then(() => pintar(idioma));
  traer('api/seleccion').then(x => { equipo = x; pintar(idioma); }).catch(() => {});
  return { pintar };
})();
