// Mapa de spots y ficha de cada uno. La ficha sale en la página («El spot») y dentro del mapa.
const Mapa = (() => {
  const $ = id => document.getElementById(id), M = Motor, en = M.en;
  const MAX = 45; // spots con previsión a la vez: Open-Meteo cuenta cada uno contra su límite diario
  const HORAS = 96, PASO = 3;
  let app, fichas = null, mapa = null, mini = null, puntos = null, capa = null, elegido = null, dentro = 0, visto = [], reloj = 0, corte = 0, estado = '';
  let mostrados = new Map(), viento = false, miniVista = false, abriendo = 0;
  const datos = new Map(), pidiendo = new Set(), anios = new Map();
  const t = k => app.t(k);

  const traerFichas = async () => fichas || (fichas = await fetch('fichas.json').then(r => { if (!r.ok) throw r.status; return r.json(); }));

  // ---- Consistencia: días con olas de un metro o más en el último año ----
  // En el Mediterráneo no se cuentan las olas que salen de tierra; en el océano la marejada dobla puntas y entra igual.
  const mediterraneo = p => p[1] > 30 && p[1] < 46 && p[2] > -5.6 && p[2] < 36.5 && !(p[1] > 42.6 && p[2] < 0.5);
  async function consistencia(p) {
    const c = app.clave(p), hoy = Date.now(), g = anios.get(c) || app.leer('anio', {})[c];
    if (g && hoy - g[1] < 30 * 864e5) return g[0];
    const dia = x => new Date(hoy - x * 864e5).toISOString().slice(0, 10);
    const r = await fetch('https://marine-api.open-meteo.com/v1/marine?' + new URLSearchParams({ latitude: p[1], longitude: p[2], daily: 'wave_height_max,wave_direction_dominant', start_date: dia(365), end_date: dia(1), timezone: 'auto' }), { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw r.status;
    const d = (await r.json()).daily, h = d.wave_height_max, hay = h.filter(x => x != null).length;
    if (hay < 300) throw new Error('sin datos');
    const n = h.filter((x, i) => x >= 1 && (!mediterraneo(p) || p[3] < 0 || M.angulo(d.wave_direction_dominant[i], p[3]) <= 95)).length;
    const dias = Math.round(n / hay * 365);
    anios.set(c, [dias, hoy]);
    // Se guardan las 60 últimas.
    app.poner('anio', Object.fromEntries([...Object.entries(app.leer('anio', {})).filter(x => x[0] !== c), [c, [dias, hoy]]].slice(-60)));
    return dias;
  }

  // ---- Ficha ----
  const fila = (k, valor, sub) => `<div><dt>${t(k)}</dt><dd><b>${valor}</b>${sub ? `<small>${sub}</small>` : ''}</dd></div>`;
  // Marea: lo que dice una guía (1 baja, 2 media, 4 alta, 8 subiendo, 16 bajando). Si no hay guía, lo dicen los surfistas.
  const OPCIONES = ['oGentes', 'oLocales', 'oMareas'];
  const guia = p => fichas?.marea?.[app.clave(p)];
  // El Mediterráneo sube y baja muy poco, menos junto a Gibraltar, en el golfo de Gabes y al norte del Adriático.
  const sinMarea = p => mediterraneo(p) && p[2] > -3.5 && !(p[1] < 35.5 && p[2] > 9.5 && p[2] < 11.6) && !(p[1] > 44.4 && p[2] > 12 && p[2] < 15);
  const preguntas = p => !fichas || guia(p) || sinMarea(p) ? [0, 1] : [0, 1, 2];
  function filaMarea(p) {
    const g = guia(p);
    if (g) {
      const n = t('oMareas'), s = g[0] & 7, va = g[0] & 24 ? t(g[0] & 8 ? 'fSubiendo' : 'fBajando') : '', [f, u] = fichas.fuentes[g[1]];
      const que = { 0: '', 1: n[0], 2: n[1], 3: t('fBajaMedia'), 4: n[2], 6: t('fMediaAlta'), 7: n[3] }[s];
      return fila('fMarea', que ? que + (va ? `, ${va}` : '') : va[0].toUpperCase() + va.slice(1), `${t('fSegun')} <a href="${app.esc(u)}" target="_blank" rel="noopener">${app.esc(f)}</a>`);
    }
    if (sinMarea(p)) return fila('fMarea', t('fDaIgual'), t('fSinMarea'));
    return secreto(p) ? '' : fila('fMarea', '…').replace('<dd>', '<dd data-op="2">');
  }
  function explicacion(p) {
    const c = app.clave(p), o = fichas?.orilla[c], pregunta = preguntas(p);
    return `<dl class="spot">${fila('fSuelo', o == null ? '–' : t('fSuelos')[o], o == null ? t('fSinDato') : '')}
      ${fila('fCons', '…').replace('<dd>', '<dd data-cons>')}
      ${p[3] < 0 ? '' : fila('fBueno', `${t('del')} ${app.rumbo((p[3] + 180) % 360)}`, `${t('fMira')} ${app.rumbo(p[3])}`)}
      ${filaMarea(p)}${secreto(p) ? '' : fila('oGente', '…').replace('<dd>', '<dd data-op="0">') + fila('fLocal', '…').replace('<dd>', '<dd data-op="1">')}</dl>${secreto(p) ? '' : `<details class="opina"><summary>${t('oOpina')}</summary>
      ${pregunta.map(g => [g, ['oCuanta', 'oRollo', 'oCual'][g]]).map(([g, k]) => `<p>${t(k)}</p><div role="group" aria-label="${t(k)}">${t(OPCIONES[g]).map((x, v) => `<button type="button" data-g="${g}" data-v="${v}" aria-pressed="false">${x}</button>`).join('')}</div>`).join('')}
      <p class="nota" data-dicho role="status">${t('oNota')}</p></details>`}`;
  }
  // ---- Opiniones de los surfistas ----
  // Un secret spot propio no se pregunta ni se envía: diría dónde está.
  const secreto = p => !!p[4];
  const recuentos = new Map();
  function ensenar(caja, c, r) {
    if (caja.dataset.c !== c) return;
    const mia = app.leer('opina', {})[c] || [];
    for (const x of caja.querySelectorAll('[data-op]')) {
      const g = +x.dataset.op, l = r?.[g] || [], total = l.reduce((a, b) => a + b, 0), max = Math.max(...l);
      // Con empate, lo más prudente: más gente, más localismo. En la marea no hay una más prudente: salen las empatadas.
      const n = t(OPCIONES[g]), gana = g === 2 ? n.filter((_, k) => l[k] === max).join(' / ') : n[l.lastIndexOf(max)];
      x.innerHTML = total ? `<b>${gana}</b><small>${t(total === 1 ? 'oSegunUno' : 'oSegun').replace('%a', max).replace('%b', total)}</small>` : `<b>–</b><small>${t(r ? 'oNadie' : 'oFallo')}</small>`;
    }
    caja.querySelectorAll('.opina button').forEach(b => b.setAttribute('aria-pressed', mia[b.dataset.g] === +b.dataset.v));
  }
  async function ponerOpiniones(caja, p) {
    if (secreto(p)) return;
    const c = app.clave(p); caja.dataset.c = c;
    if (!recuentos.has(c)) {
      try { const r = await fetch('api/opiniones?spot=' + c, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw r.status; const x = await r.json(); if (!recuentos.has(c)) recuentos.set(c, x); } catch { /* se enseña como fallo */ }
    }
    ensenar(caja, c, recuentos.get(c));
  }
  let opinando = false;
  async function opinar(caja, p, b) {
    if (opinando || secreto(p)) return;
    const c = app.clave(p), mias = app.leer('opina', {}), mia = [0, 1, 2].map(k => mias[c]?.[k] ?? null), g = +b.dataset.g, v = +b.dataset.v;
    const decir = k => { const x = caja.querySelector('[data-dicho]'); if (x && caja.dataset.c === c) x.textContent = t(k); };
    mia[g] = mia[g] === v ? null : v;
    let quien = app.leer('quien', null);
    if (!quien) app.poner('quien', quien = crypto.randomUUID());
    opinando = true; decir('oEnviando');
    try {
      const r = await fetch('api/opiniones', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spot: c, quien, gente: mia[0], local: mia[1], marea: mia[2] }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw r.status;
      recuentos.set(c, await r.json());
      app.poner('opina', { ...app.leer('opina', {}), [c]: mia });
      for (const x of [$('ficha'), $('mapaFicha')]) ensenar(x, c, recuentos.get(c));
      decir(mia[g] == null ? 'oQuitada' : 'oGracias');
    } catch (e) { decir(e === 429 ? 'oMuchos' : 'oNoVa'); }
    opinando = false;
  }
  async function ponerConsistencia(caja, p) {
    const c = app.clave(p); caja.dataset.c = c;
    let html;
    try {
      const n = await consistencia(p);
      html = `<b>${t('fNivelesCons')[n < 90 ? 0 : n < 200 ? 1 : 2]}</b><small>${n} ${t('fDias')}</small>`;
    } catch { html = `<b>–</b><small>${t('fSinDato')}</small>`; }
    const x = caja.querySelector('[data-cons]');
    if (x && caja.dataset.c === c) x.innerHTML = html;
  }
  // Abre la app de mapas del móvil con la ruta ya puesta.
  function ir(p) {
    const q = `${p[1]},${p[2]}`, manzana = /iPhone|iPad|Mac/.test(navigator.userAgent);
    const a = (u, n) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`;
    return `<details class="ir"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.500L22.500 12 12 22.500 1.500 12zM8.500 15.500v-3.500q0-1.500 1.500-1.500h4M12 7.500l3 3-3 3"/></svg>${t('fIr')}</summary><div>${manzana ? a(`https://maps.apple.com/?daddr=${q}&dirflg=d`, 'Apple Maps') : ''}${a(`https://www.google.com/maps/dir/?api=1&destination=${q}`, 'Google Maps')}${a(`https://waze.com/ul?ll=${q}&navigate=yes`, 'Waze')}</div></details>`;
  }

  // En la página, la ficha y el mapa pequeño se cargan al llegar a ellos.
  function pintar() {
    if (!app) return;
    const p = app.pico(), caja = $('ficha');
    if (mapa && $('mapaDialogo').open) { barra(); dibujar(); }
    if (caja.dataset.v === app.clave(p) + t('fIr') + !!fichas) return;
    caja.dataset.v = app.clave(p) + t('fIr') + !!fichas;
    $('fichaDatos').innerHTML = explicacion(p) + `<div class="acciones">${ir(p)}<button data-mapa>${t('fVerMapa')}</button></div>`;
    $('fichaMapaVer').setAttribute('aria-label', `${t('fVerMapa')}: ${p[0]}`);
    if (miniVista) llenar();
  }
  async function llenar() {
    const p = app.pico();
    ponerConsistencia($('ficha'), p); ponerOpiniones($('ficha'), p);
    if (!fichas) traerFichas().then(pintar).catch(() => {});
    try {
      await Spot.cargarMapa();
      if (!mini) {
        mini = L.map('fichaMapa', { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, tapHold: false });
        Spot.teselas().addTo(mini);
        mini.punto = L.marker([0, 0], { icon: chincheta(), interactive: false, keyboard: false }).addTo(mini);
      }
      const q = app.pico();
      mini.setView([q[1], q[2]], 14, { animate: false }); mini.punto.setLatLng([q[1], q[2]]);
    } catch { $('fichaMarco').hidden = true; }
  }
  const chincheta = () => L.divIcon({ className: 'chincheta', iconSize: [36, 48], iconAnchor: [18, 47], html: '<svg viewBox="0 0 24 32"><path d="M12 31C12 31 23 18.500 23 12A11 11 0 1 0 1 12C1 18.500 12 31 12 31z"/><circle cx="12" cy="12" r="4"/></svg>' });

  // ---- Qué spots se enseñan en cada zoom ----
  // Los que caben sin pisarse; al acercarse salen los demás. Primero los guardados y los primeros de cada zona, que son los más conocidos.
  const grupos = new Map();
  function queCaben(z, px) {
    const k = z + '/' + px;
    if (grupos.has(k)) return grupos.get(k);
    const casillas = new Map(), r = [], lado = 256 * 2 ** z;
    for (const p of puntos) {
      const s = Math.sin(p[1] * Math.PI / 180), x = (p[2] + 180) / 360 * lado, y = (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * lado;
      const cx = Math.floor(x / px), cy = Math.floor(y / px);
      let libre = true;
      for (let a = cx - 1; a <= cx + 1 && libre; a++) for (let b = cy - 1; b <= cy + 1 && libre; b++)
        libre = !(casillas.get(a + ',' + b) || []).some(q => Math.abs(q[0] - x) < px && Math.abs(q[1] - y) < px * .8);
      if (!libre) continue;
      const c = cx + ',' + cy;
      if (!casillas.has(c)) casillas.set(c, []);
      casillas.get(c).push([x, y]); r.push(p);
    }
    grupos.set(k, r);
    return r;
  }
  function visibles() {
    const b = mapa.getBounds(), z = mapa.getZoom();
    let r = [];
    for (const px of [62, 90, 130, 190, 280]) {
      r = queCaben(z, px).filter(p => b.contains([p[1], p[2]]));
      if (r.length <= MAX) break;
    }
    r = r.slice(0, MAX);
    if (elegido && !r.some(p => app.clave(p) === app.clave(elegido))) r.push(elegido);
    return r;
  }

  // ---- Webcams ----
  // Un toque abre la web de la webcam. `tapado` son los rectángulos ya ocupados, en píxeles desde el centro del mapa: la webcam se aparta a un lado, y si no cabe sale al acercarse. Entre webcams hay al menos `sep` píxeles, para no tapar el mapa.
  const CAMARA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h12a1.500 1.500 0 0 1 1.500 1.500v2.700L21.500 7v10l-5-3.200v2.700A1.500 1.500 0 0 1 15 18H3a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 3 6z"/></svg>';
  const LADOS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  function ponerCamaras(m, desde, tapado, aparta, sep) {
    const capaC = m.camaras || (m.camaras = L.layerGroup().addTo(m)), puestas = m.puestas || (m.puestas = new Map()), hay = new Set();
    if (m.getZoom() >= desde) {
      const b = m.getBounds(), otras = [], R = 19;
      for (const c of app.camaras()) {
        if (!b.contains([c.la, c.lo])) continue;
        const q = m.latLngToLayerPoint([c.la, c.lo]);
        const l = LADOS.find(([x, y]) => { const a = q.x + x * aparta[0], e = q.y + y * aparta[1]; return !tapado.some(o => Math.abs(a - o[0]) < R + o[2] && Math.abs(e - o[1]) < R + o[3]) && !otras.some(o => Math.hypot(a - o[0], e - o[1]) < sep); });
        if (!l) continue;
        const dx = l[0] * aparta[0], dy = l[1] * aparta[1], k = c.u + dx + ',' + dy;
        otras.push([q.x + dx, q.y + dy]); hay.add(k);
        if (puestas.has(k)) continue;
        const nombre = app.esc(`${t('mWebcam')}: ${c.n} (${c.f})`);
        const x = L.marker([c.la, c.lo], { interactive: false, keyboard: false, zIndexOffset: -500, icon: L.divIcon({ className: 'cam', iconSize: [0, 0], html: `<a href="${app.esc(c.u)}" target="_blank" rel="noopener" title="${nombre}" aria-label="${nombre}" style="left:${dx}px;top:${dy}px">${CAMARA}</a>` }) }).addTo(capaC);
        L.DomEvent.disableClickPropagation(x.getElement().firstChild);
        puestas.set(k, x);
      }
    }
    for (const [k, x] of puestas) if (!hay.has(k)) { capaC.removeLayer(x); puestas.delete(k); }
  }
  // En la ficha del mapa, las dos más cercanas.
  function camarasDe(p) {
    const l = app.camaras().map(c => [M.km(p[1], p[2], c.la, c.lo), c]).filter(x => x[0] < 10).sort((a, b) => a[0] - b[0]).slice(0, 2);
    return l.map(([k, c]) => `<a class="vercam" href="${app.esc(c.u)}" target="_blank" rel="noopener">${CAMARA}<span>${t('mWebcam')}: ${app.esc(c.n)}<small>${app.esc(c.f)}, ${t('mA')} ${app.num(k, k < 10 ? 1 : 0)} km</small></span></a>`).join('');
  }

  // ---- Previsión de los spots a la vista ----
  // Los que están a menos de unos 5 km comparten datos: los modelos no ven más fino.
  const casilla = p => Math.round(p[1] * 20) + ',' + Math.round(p[2] * 20);
  const fresco = c => { const x = datos.get(c); return x && Date.now() - x.ts < x.dura; };
  function de(p) {
    const x = datos.get(casilla(p))?.d;
    if (!x) return null;
    const y = app.media() ? M.combinar(x) : x;
    return { ...y, pico: p };
  }
  const instante = () => (Math.floor(Date.now() / 36e5) + dentro) * 3600;
  function momento(p) {
    const d = de(p);
    if (!d) return null;
    const i = Math.floor((instante() - d.mar.t) / 3600), h = en(d.mar.h, i);
    if (h == null) return null;
    return { d, i, h, dir: en(d.mar.d, i), per: en(d.mar.p, i), v: d.viento ? en(d.viento.v, i) : null, g: d.viento ? en(d.viento.d, i) : null, s: M.vientoEn(d, i), n: M.nota(d, i) };
  }
  async function pedir() {
    if (!$('mapaDialogo').open || Date.now() < corte) return;
    const faltan = new Map();
    for (const p of visto) { const c = casilla(p); if (!fresco(c) && !pidiendo.has(c)) faltan.set(c, p); }
    const lotes = [];
    for (const modelo of ['ewam', 'gwam']) {
      const l = [...faltan].filter(x => M.aleman(x[1]) === modelo);
      while (l.length) lotes.push(l.splice(0, 23));
    }
    if (!lotes.length) return;
    estado = 'cargando'; pie();
    lotes.flat().forEach(x => pidiendo.add(x[0]));
    let fallo = false;
    await Promise.all(lotes.map(async l => {
      try {
        const r = await M.comparar(l.map(x => x[1]));
        for (const [c, p] of l) {
          const d = r.find(x => x.pico === p) || null;
          // Sin viento se vuelve a pedir a los cinco minutos.
          datos.set(c, { d, ts: Date.now(), dura: d && !d.viento ? 3e5 : 36e5 });
        }
        dibujar();
      } catch { fallo = true; }
      l.forEach(x => pidiendo.delete(x[0]));
    }));
    // Si falla, probablemente es el límite de Open-Meteo: se espera antes de volver a pedir.
    if (fallo) corte = Date.now() + 6e4;
    estado = fallo ? 'fallo' : pidiendo.size ? 'cargando' : '';
    dibujar();
  }

  // ---- Dibujo ----
  function icono(p, m, sel) {
    // Sin pulsar «Añadir viento», en verde los que tienen viento bueno; los demás, en blanco.
    const bien = !viento && m?.s === 0;
    const nombre = `${p[0]}${m ? `, ${app.ola(m.h)} ${app.uOla()}` : ''}${m && (viento || bien) && m.s >= 0 ? `, ${t('vcal')[m.s]}` : ''}`;
    const html = !m ? '<i class="punto"></i>' : `<span class="ficho${viento ? ' con' : bien ? ' con bien' : ''}"${viento ? ` style="--c:${app.colorV(m.s)}"` : ''}><span>${app.flecha(m.dir)}${app.ola(m.h)}</span>${viento ? `<small>${m.v == null ? '–' : app.flecha(m.g) + app.vel(m.v)}</small>` : ''}</span>`;
    return [html + sel, nombre];
  }
  function dibujar() {
    if (!mapa || !puntos) return;
    visto = visibles();
    const hay = new Set();
    for (const p of visto) {
      const c = app.clave(p), sel = elegido && c === app.clave(elegido), m = momento(p), [html, nombre] = icono(p, m, sel ? '<b class="aqui"></b>' : '');
      hay.add(c);
      let x = mostrados.get(c);
      if (x && x.html === html && x.nombre === nombre) continue;
      if (!x) {
        x = { m: L.marker([p[1], p[2]], { riseOnHover: true }).on('click', () => tocar(p)) };
        mostrados.set(c, x);
      }
      const foco = x.m.getElement()?.contains(document.activeElement);
      x.html = html; x.nombre = nombre;
      x.m.options.title = nombre; x.m.options.alt = nombre;
      x.m.setIcon(L.divIcon({ className: 'pin', iconSize: [0, 0], html }));
      if (!capa.hasLayer(x.m)) capa.addLayer(x.m);
      x.m.setZIndexOffset(sel ? 5000 : 0);
      x.m.getElement()?.setAttribute('aria-label', nombre);
      if (foco) x.m.getElement()?.focus({ preventScroll: true });
    }
    for (const [c, x] of mostrados) if (!hay.has(c)) { capa.removeLayer(x.m); mostrados.delete(c); }
    ponerCamaras(mapa, 8, visto.map(p => { const q = mapa.latLngToLayerPoint([p[1], p[2]]); return momento(p) ? [q.x, q.y, 34, viento ? 27 : 17] : [q.x, q.y, 12, 12]; }), [54, 47], mapa.getZoom() < 11 ? 85 : 42);
    pie(); if (elegido) ahora();
  }

  const cuando = () => {
    if (!dentro) return t('mAhora');
    const x = new Date(instante() * 1000), hoy = new Date(), k = Math.round((new Date(x).setHours(12, 0, 0, 0) - new Date(hoy).setHours(12, 0, 0, 0)) / 864e5);
    const s = k === 0 ? t('hoy') : x.toLocaleDateString(app.idioma() ? 'en' : 'es', { weekday: 'long' });
    return `${s[0].toUpperCase()}${s.slice(1)}, ${app.hora(x.getHours())}`;
  };
  function barra() {
    $('mapaViento').innerHTML = t(viento ? 'mQuitarViento' : 'mViento');
    $('mapaViento').setAttribute('aria-pressed', viento);
    $('mapaLeyenda').innerHTML = viento ? t('cal').map((x, k) => `<span><i style="background:var(--v${k})"></i>${x}</span>`).join('') : `<span>${app.flecha(0)}${t('mFlecha')} (${app.uOla()})</span><span><i style="background:var(--v0)"></i>${t('vcal')[0]}</span>`;
    $('mapaLeyenda').innerHTML += `<span class="lcam">${CAMARA}${t('mWebcam')}</span>`;
    $('mapaCerrar').textContent = t('cerrar'); $('mapaYo').setAttribute('aria-label', t('cerca'));
    $('mapaHora').setAttribute('aria-label', t('mHora'));
  }
  function pie() {
    $('mapaCuando').textContent = cuando(); $('mapaHora').setAttribute('aria-valuetext', cuando());
    const l = visto.map(p => [p, momento(p)]).filter(x => x[1]), b = $('mapaMejor');
    const con = l.filter(x => x[1].v != null).sort((a, z) => z[1].n - a[1].n);
    b.disabled = true; b.onclick = null;
    if (estado === 'cargando' && !l.length) b.textContent = t('mCargando');
    else if (estado === 'fallo' && !l.length) b.textContent = t('mFallo');
    else if (!visto.length) b.textContent = t('mNada');
    else if (l.length && !con.length) b.textContent = t('mSinViento');
    else if (con.length && con[0][1].n < 1) b.textContent = t('mPlano');
    else if (con.length) {
      const [p, m] = con[0];
      b.innerHTML = `<span>${t('mMejor')}</span><b>${app.esc(p[0])}</b><span>${app.estrellas(m.d, m.i)}</span>`;
      b.disabled = false; b.onclick = () => tocar(p);
    } else b.textContent = '';
  }

  // ---- Ficha dentro del mapa ----
  function ahora() {
    const m = momento(elegido);
    $('mapaAhora').innerHTML = !m ? `<p>${t(estado === 'fallo' ? 'mFallo' : pidiendo.size ? 'mCargando' : 'mSinDatos')}</p>` :
      `<b class="alto">${app.ola(m.h)}<small> ${app.uOla()}</small></b><span>${app.flecha(m.dir)}${t('del')} ${app.rumbo(m.dir)}<br>${app.num(m.per, 0)} s</span><span class="vto" style="--c:${app.colorV(m.s)}">${m.v == null ? t('sinViento') : `${app.flecha(m.g)}${app.vel(m.v)} ${app.uVel()}<small>${t('vcal')[m.s]}</small>`}</span>${app.estrellas(m.d, m.i)}`;
  }
  function tocar(p, mover) {
    elegido = p;
    const f = $('mapaFicha');
    f.hidden = false;
    f.innerHTML = `<div class="tit"><h3 tabindex="-1">${app.esc(p[0])}</h3><button data-fuera aria-label="${t('cerrar')}">×</button></div><div id="mapaAhora"></div><div class="acciones">${ir(p)}<button data-ver>${t('mPrevision')}</button></div>${camarasDe(p)}${explicacion(p)}`;
    f.scrollTop = 0; ahora();
    // El mapa se encoge al salir la ficha: que el spot no quede debajo.
    mapa.invalidateSize({ pan: false });
    if (mover || !mapa.getBounds().pad(-.25).contains([p[1], p[2]])) mapa.setView([p[1], p[2]], mover || mapa.getZoom(), { animate: false });
    dibujar(); luego(); ponerConsistencia(f, p); ponerOpiniones(f, p);
    f.querySelector('h3').focus({ preventScroll: true });
  }
  function soltar() { elegido = null; $('mapaFicha').hidden = true; mapa.invalidateSize({ pan: false }); dibujar(); }
  const luego = () => { clearTimeout(reloj); reloj = setTimeout(pedir, 450); };

  // Con `p`, el mapa se abre en ese spot y con su ficha. Sin él, en la zona de la playa elegida.
  async function abrir(p) {
    const mio = ++abriendo, d = $('mapaDialogo');
    dentro = 0; $('mapaHora').value = 0; elegido = null; $('mapaFicha').hidden = true;
    barra(); d.showModal(); $('mapaMejor').disabled = true; $('mapaMejor').textContent = t('mCargando');
    try {
      const [z] = await Promise.all([app.zonas(), Spot.cargarMapa(), traerFichas().catch(() => {})]);
      if (mio !== abriendo || !d.open) return;
      // Los guardados van primero. Un secret spot propio solo sale aquí, en el móvil de quien lo guardó.
      const todos = [...app.fav().map(x => [-1, x]), [0, app.pico()], ...z.zonas.flatMap(x => x[2].map((y, k) => [k, y]))].sort((a, b) => a[0] - b[0]);
      const ya = new Set();
      puntos = todos.map(x => x[1]).filter(x => { const c = app.clave(x); return !ya.has(c) && ya.add(c); });
      grupos.clear();
      const c = app.pico();
      if (!mapa) {
        mapa = L.map('mapaGrande', { zoomControl: false, minZoom: 3, worldCopyJump: true, maxBounds: [[-75, -Infinity], [82, Infinity]] });
        L.control.zoom({ position: 'topright', zoomInTitle: '+', zoomOutTitle: '–' }).addTo(mapa);
        Spot.teselas().addTo(mapa);
        capa = L.layerGroup().addTo(mapa);
        mapa.setView([c[1], c[2]], 9, { animate: false });
        mapa.on('moveend', () => { dibujar(); luego(); });
        new ResizeObserver(() => mapa.invalidateSize({ pan: false })).observe($('mapaGrande'));
      } else { mapa.invalidateSize({ pan: false }); if (!p) mapa.setView([c[1], c[2]], 9, { animate: false }); }
      if (p) tocar(p, 13); else { dibujar(); luego(); }
    } catch { if (mio === abriendo) $('mapaMejor').textContent = t('spotSinMapa'); }
  }

  function yo() {
    if (!mapa) return;
    const b = $('mapaMejor'), no = () => { b.textContent = t('gpsNo'); b.disabled = true; };
    if (!navigator.geolocation) { no(); return; }
    b.textContent = t('gps'); b.disabled = true;
    navigator.geolocation.getCurrentPosition(g => {
      const l = [g.coords.latitude, g.coords.longitude];
      if (mapa.yo) mapa.yo.setLatLng(l); else mapa.yo = L.circleMarker(l, { radius: 9, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(mapa);
      if (elegido) soltar();
      mapa.setView(l, 10, { animate: false }); pie();
    }, no, { timeout: 15000, maximumAge: 300000 });
  }

  function iniciar(a) {
    app = a; viento = app.leer('mapaViento', false);
    $('mapaHora').max = HORAS; $('mapaHora').step = PASO;
    $('verMapa').onclick = () => abrir(app.pico());
    $('mapaSpots').onclick = () => abrir();
    $('mapaCerrar').onclick = () => $('mapaDialogo').close();
    $('mapaYo').onclick = yo;
    $('mapaViento').onclick = () => { viento = !viento; app.poner('mapaViento', viento); barra(); dibujar(); };
    $('mapaHora').oninput = e => { dentro = +e.target.value; dibujar(); };
    $('ficha').onclick = e => {
      const b = e.target.closest('.opina button');
      if (b) opinar($('ficha'), app.pico(), b); else if (e.target.closest('[data-mapa]')) abrir(app.pico());
    };
    $('mapaFicha').onclick = e => {
      const b = e.target.closest('.opina button');
      if (b) opinar($('mapaFicha'), elegido, b);
      else if (e.target.closest('[data-fuera]')) soltar();
      else if (e.target.closest('[data-ver]')) { const p = elegido, s = dentro ? instante() : null; $('mapaDialogo').close(); app.ver(p, s); }
    };
    new IntersectionObserver((l, o) => { if (l.some(x => x.isIntersecting)) { o.disconnect(); miniVista = true; llenar(); } }, { rootMargin: '100px' }).observe($('ficha'));
  }
  return { iniciar, pintar, abrir, chincheta, ponerCamaras };
})();
