// Mapa de swells lejanos: el modelo de olas de la NOAA para los próximos ocho días. Cómo llegan los datos: servidor/swells.js.
const Swells = (() => {
  const $ = id => document.getElementById(id), RAD = Math.PI / 180, VACIO = 255;
  // Un solo tono de claro a oscuro para cada medida; no se usan verde, amarillo ni rojo, que en esta web son el viento.
  const ESCALAS = [
    { tope: 80, marcas: [0, 2, 4, 6, 8], tonos: ['#e4f2f8', '#a9d6ea', '#5faed3', '#1f7db0', '#0b4f80', '#072b4d'] },
    { tope: 200, marcas: [0, 5, 10, 15, 20], tonos: ['#f5effa', '#dfccee', '#bf9adf', '#955fc4', '#66309a', '#35105c'] }
  ];
  let app, mapa = null, lienzo = null, tierra = null, info = null, modo = 0, n = 0, primero = 0, cuadro = null, punto = null, marca = null, pin = null;
  let pedido = 0, tocando = false, reloj = 0, pendiente = false, abriendo = 0;
  const cuadros = new Map();
  const t = k => app.t(k);

  // Tabla de 255 colores por escala, para no calcularlos en cada píxel.
  const tablas = ESCALAS.map(({ tope, tonos }) => {
    const rgb = tonos.map(x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16))), r = new Uint8Array(256 * 3);
    for (let v = 0; v < 256; v++) {
      const a = Math.min(v / tope, 1) * (rgb.length - 1), i = Math.min(Math.floor(a), rgb.length - 2);
      for (let c = 0; c < 3; c++) r[v * 3 + c] = rgb[i][c] + (rgb[i + 1][c] - rgb[i][c]) * (a - i);
    }
    return r;
  });

  // ---- Datos ----
  async function traerInfo() {
    if (info && Date.now() - info.ts < 36e5) return;
    const r = await fetch('api/swells', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw r.status;
    const x = await r.json();
    if (x.pasada !== info?.pasada) { cuadros.clear(); cuadro = null; }
    info = { ...x, ts: Date.now() };
  }
  // Cada momento pesa unos 90 kB y solo se baja al verlo. Quedan guardados mientras la web está abierta.
  function traer(k) {
    if (!cuadros.has(k)) {
      const mio = cuadros, pedir = () => fetch(`api/swells?pasada=${info.pasada}&n=${k}`, { signal: AbortSignal.timeout(30000) });
      const p = pedir().then(r => r.ok ? r : pedir()).then(async r => {
        if (!r.ok) throw r.status;
        const b = new Uint8Array(await r.arrayBuffer());
        let o = 0;
        return info.mallas.map(([norte, oeste, paso, filas, cols]) => {
          const l = filas * cols, m = { norte, oeste, paso, filas, cols, vuelta: cols * paso === 360, h: b.subarray(o, o + l), p: b.subarray(o + l, o + 2 * l), d: b.subarray(o + 2 * l, o + 3 * l) };
          o += 3 * l;
          return m;
        }).reverse(); // La de más detalle, primero.
      });
      mio.set(k, p); p.catch(() => { if (mio.get(k) === p) mio.delete(k); });
    }
    return cuadros.get(k);
  }
  async function traerTierra() {
    if (tierra) return;
    const r = await fetch('tierra.json');
    if (!r.ok) throw r.status;
    const c = new Path2D();
    for (const a of await r.json()) {
      let x = a[0], y = a[1];
      c.moveTo(equis(x / 50), igriega(y / 50));
      for (let i = 2; i < a.length; i += 2) c.lineTo(equis((x += a[i]) / 50), igriega((y += a[i + 1]) / 50));
      c.closePath();
    }
    tierra = c;
  }
  // Proyección de los mapas de internet (Mercator), con el mundo entero entre 0 y 256.
  const equis = lon => (lon + 180) / 360 * 256;
  const igriega = lat => { const s = Math.sin(Math.max(-85.050, Math.min(85.050, lat)) * RAD); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };
  const latitud = y => (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y / 256))) - Math.PI / 2) / RAD;

  const girar = lon => ((lon + 180) % 360 + 360) % 360 - 180;
  const dentroDe = (m, lat, lon) => m.vuelta ? lat <= m.norte && lat >= m.norte - (m.filas - 1) * m.paso : lat <= m.norte && lat >= m.norte - (m.filas - 1) * m.paso && lon >= m.oeste && lon <= m.oeste + (m.cols - 1) * m.paso;
  // Valor suavizado entre los cuatro puntos vecinos; los que son tierra no cuentan. -1 si no hay mar.
  function valor(m, plano, lat, lon) {
    const y = (m.norte - lat) / m.paso, x = (lon - m.oeste) / m.paso, y0 = Math.floor(y), x0 = Math.floor(x), fy = y - y0, fx = x - x0;
    let s = 0, w = 0;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const yy = y0 + a, xx = m.vuelta ? (x0 + b) % m.cols : x0 + b;
      if (yy >= m.filas || xx >= m.cols) continue;
      const i = yy * m.cols + xx, q = (a ? fy : 1 - fy) * (b ? fx : 1 - fx);
      if (m.h[i] !== VACIO) { s += plano[i] * q; w += q; }
    }
    return w > .001 ? s / w : -1;
  }
  // Swell en un punto: el dato del modelo más cercano, sin mezclar direcciones. null si no hay.
  function enPunto(lat, lon) {
    lon = girar(lon);
    const m = cuadro?.find(z => dentroDe(z, lat, lon));
    if (!m) return null;
    const y = (m.norte - lat) / m.paso, x = (lon - m.oeste) / m.paso;
    let mejor = null, lejos = 9;
    for (let a = Math.floor(y) - 1; a <= Math.floor(y) + 2; a++) for (let b = Math.floor(x) - 1; b <= Math.floor(x) + 2; b++) {
      if (a < 0 || a >= m.filas || (!m.vuelta && (b < 0 || b >= m.cols))) continue;
      const i = a * m.cols + (m.vuelta ? (b + m.cols) % m.cols : b), l = Math.hypot(a - y, b - x);
      if (m.h[i] !== VACIO && l < lejos && l < 1.500) { lejos = l; mejor = i; }
    }
    return mejor == null ? null : { h: m.h[mejor] / 10, p: m.p[mejor] / 10, d: m.d[mejor] % 120 * 3, viento: m.d[mejor] >= 120 };
  }

  // ---- Dibujo ----
  const dibujar = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(() => { pendiente = false; pintarMapa(); }); } };
  let borrador = null;
  function pintarMapa() {
    if (!mapa || !$('swellDialogo').open || !tierra) return;
    const { x: an, y: al } = mapa.getSize(), dpr = Math.min(devicePixelRatio || 1, 2), c = lienzo.getContext('2d');
    if (!an || !al) return;
    if (lienzo.width !== Math.round(an * dpr) || lienzo.height !== Math.round(al * dpr)) {
      lienzo.width = Math.round(an * dpr); lienzo.height = Math.round(al * dpr); lienzo.style.width = an + 'px'; lienzo.style.height = al + 'px';
    }
    L.DomUtil.setPosition(lienzo, mapa.containerPointToLayerPoint([0, 0]));
    const esc = 2 ** mapa.getZoom(), o = mapa.project(mapa.containerPointToLatLng([0, 0]), mapa.getZoom()), ox = o.x, oy = o.y;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#dfe5e8'; c.fillRect(0, 0, an, al);
    if (cuadro) { colorear(c, an, al, esc, ox, oy); flechas(c, an, al, esc, ox, oy); }
    // Una vuelta de más por cada lado: Siberia pasa de los 180°.
    for (let k = Math.floor(ox / (256 * esc)) - 1; k * 256 * esc < ox + an; k++) {
      c.setTransform(dpr * esc, 0, 0, dpr * esc, dpr * (k * 256 * esc - ox), -dpr * oy);
      c.fillStyle = '#fff'; c.fill(tierra, 'evenodd');
      c.strokeStyle = '#071c27'; c.lineWidth = 1.100 / esc; c.lineJoin = 'round'; c.stroke(tierra);
    }
  }
  const PX = 3;
  function colorear(c, an, al, esc, ox, oy) {
    const w = Math.ceil(an / PX) + 1, h = Math.ceil(al / PX) + 1, tabla = tablas[modo];
    borrador = borrador || document.createElement('canvas');
    borrador.width = w; borrador.height = h;
    const b = borrador.getContext('2d'), im = b.createImageData(w, h), px = im.data;
    const lons = Array.from({ length: w }, (_, i) => girar((ox + (i + .5) * PX) / (256 * esc) * 360 - 180));
    for (let j = 0, k = 0; j < h; j++) {
      const lat = latitud((oy + (j + .5) * PX) / esc);
      for (let i = 0; i < w; i++, k += 4) {
        const lon = lons[i];
        let m = null;
        for (const z of cuadro) if (dentroDe(z, lat, lon)) { m = z; break; }
        const v = m ? valor(m, modo ? m.p : m.h, lat, lon) : -1;
        if (v < 0) continue;
        const q = Math.round(v) * 3;
        px[k] = tabla[q]; px[k + 1] = tabla[q + 1]; px[k + 2] = tabla[q + 2]; px[k + 3] = 255;
      }
    }
    b.putImageData(im, 0, 0);
    c.imageSmoothingEnabled = true; c.drawImage(borrador, 0, 0, w * PX, h * PX);
  }
  // Las flechas van pegadas al mar: al mover el mapa se mueven con él.
  function flechas(c, an, al, esc, ox, oy) {
    const cada = 44;
    for (let y = Math.floor(oy / cada) * cada; y < oy + al + cada; y += cada) for (let x = Math.floor(ox / cada) * cada; x < ox + an + cada; x += cada) {
      const s = enPunto(latitud(y / esc), x / (256 * esc) * 360 - 180);
      if (!s || s.h < .2) continue;
      const oscuro = (modo ? s.p / 20 : s.h / 8) > .42, g = Math.min(.75 + s.h / 7, 1.500);
      c.save();
      c.translate(x - ox, y - oy); c.rotate((s.d + 180) * RAD); c.scale(g, g);
      c.beginPath(); c.moveTo(0, -10); c.lineTo(6, 3); c.lineTo(0, -.5); c.lineTo(-6, 3); c.closePath();
      c.moveTo(0, -.5); c.lineTo(0, 9);
      c.fillStyle = c.strokeStyle = oscuro ? '#fff' : '#071c27'; c.lineWidth = 2.200; c.fill(); c.stroke();
      c.restore();
    }
  }

  // ---- Textos ----
  const instante = () => (info.inicio + info.horas[n] * 3600) * 1000;
  function cuando() {
    const x = new Date(instante()), dia = q => new Date(q).setHours(12, 0, 0, 0), hoy = dia(x) === dia(Date.now());
    const s = hoy ? t('hoy') : x.toLocaleDateString(app.idioma() ? 'en' : 'es', { weekday: 'long', day: 'numeric' });
    return `${s[0].toUpperCase()}${s.slice(1)}, ${app.hora(x.getHours())}`;
  }
  function textos() {
    $('swellCerrar').textContent = t('cerrar');
    $('swellModo').setAttribute('aria-label', t('sModo'));
    $('swellModo').querySelectorAll('button').forEach((b, k) => { b.textContent = t(k ? 'sPeriodo' : 'sAltura'); b.setAttribute('aria-pressed', modo === k); });
    $('swellPlaya').textContent = t(cerca() ? 'sOceano' : 'sPlaya');
    $('swellHora').setAttribute('aria-label', t('mHora'));
    $('swellPlay').setAttribute('aria-label', t(tocando ? 'sParar' : 'sPlay'));
    $('swellPlay').querySelector('path').setAttribute('d', tocando ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 3.500v17L21 12z');
    const e = ESCALAS[modo], u = modo ? 's' : app.uOla();
    $('swellLeyenda').innerHTML = `${t(modo ? 'sPeriodoNota' : 'sAlturaNota')}<i style="background:linear-gradient(90deg,${e.tonos})"></i><div>${e.marcas.map((x, k) => `<span>${modo || app.uOla() === 'm' ? x : Math.round(x * 3.281)}${k === e.marcas.length - 1 ? '+ ' + u : ''}</span>`).join('')}</div>`;
    if (!info) return;
    $('swellCuando').textContent = cuando(); $('swellHora').setAttribute('aria-valuetext', cuando());
    const p = app.pico(), s = cuadro && (punto ? enPunto(punto.lat, punto.lng) : enPunto(p[1], p[2]));
    $('swellDato').innerHTML = !cuadro ? '' : `${punto ? t('sAqui') : `${t('sFrente')} ${app.esc(p[0])}`}<b>${!s ? t('mSinDatos') : s.h < .05 ? t('sNada') : `<span>${app.ola(s.h)} ${app.uOla()}</span><span>${app.num(s.p, 0)} s</span><span>${app.flecha(s.d)}${t('del')} ${app.rumbo(s.d)}</span>${s.viento ? `<small>${t('sViento')}</small>` : ''}`}</b>`;
  }
  // Cerca de la costa, también las webcams.
  const camaras = () => { const q = mapa.latLngToLayerPoint(pin.getLatLng()); Mapa.ponerCamaras(mapa, 5, [[q.x, q.y - 23, 18, 24]], [0, 0], 64); };
  const avisar = k => { $('swellAviso').textContent = k ? t(k) : ''; };

  // ---- Tiempo ----
  async function poner(k) {
    const mio = ++pedido;
    n = k; $('swellHora').value = k; textos();
    const lento = setTimeout(() => avisar('sCargando'), 250);
    try {
      const c = await traer(k);
      if (mio !== pedido) return false;
      cuadro = c; avisar(''); textos(); dibujar();
      return true;
    } catch {
      if (mio === pedido) { cuadro = null; avisar('sFallo'); textos(); dibujar(); }
      return false;
    } finally { clearTimeout(lento); }
  }
  function parar() { tocando = false; clearTimeout(reloj); if (app) textos(); }
  async function paso() {
    if (!tocando) return;
    const fin = info.horas.length - 1, k = n >= fin ? primero : n + 1, ya = Date.now();
    for (let i = k + 1; i <= Math.min(k + 3, fin); i++) traer(i).catch(() => {});
    if (!await poner(k)) { if (tocando) parar(); return; }
    if (tocando) reloj = setTimeout(paso, Math.max(0, (k === fin ? 1500 : 450) - (Date.now() - ya)));
  }

  // ---- Mapa ----
  const cerca = () => !!mapa && mapa.getZoom() >= 5;
  function encuadrar(acercar) {
    const p = app.pico();
    if (acercar) { mapa.setView([p[1], p[2]], 6, { animate: false }); return; }
    // De lejos se enseña el océano: en España y alrededores, el Atlántico; en los demás sitios, hacia donde mira la playa.
    const europa = p[1] > 27 && p[1] < 62 && p[2] > -20 && p[2] < 20;
    const c = europa ? [44, -22] : p[3] < 0 ? [p[1], p[2]] : [Math.max(-55, Math.min(60, p[1] + 14 * Math.cos(p[3] * RAD))), p[2] + 20 * Math.sin(p[3] * RAD)];
    mapa.setView(c, 3, { animate: false });
  }
  async function abrir() {
    const mio = ++abriendo, d = $('swellDialogo');
    parar(); punto = null; d.showModal(); textos(); avisar('sCargando');
    $('swellPlay').disabled = $('swellHora').disabled = true;
    try {
      await Promise.all([Spot.cargarMapa(), traerTierra(), traerInfo()]);
      if (mio !== abriendo || !d.open) return;
      if (!mapa) {
        mapa = L.map('swellMapa', { zoomControl: false, zoomAnimation: false, fadeAnimation: false, inertia: true, minZoom: 2, maxZoom: 8, worldCopyJump: true, maxBounds: [[-80, -Infinity], [82, Infinity]] });
        L.control.zoom({ position: 'topright', zoomInTitle: '+', zoomOutTitle: '–' }).addTo(mapa);
        mapa.attributionControl.setPrefix(false).addAttribution('<a href="https://polar.ncep.noaa.gov/waves/">NOAA GFS-Wave</a> · <a href="https://www.naturalearthdata.com">Natural Earth</a>');
        lienzo = L.DomUtil.create('canvas', '', mapa.getPane('overlayPane'));
        encuadrar();
        pin = L.marker([0, 0], { icon: Mapa.chincheta(), keyboard: false }).on('click', () => { punto = null; marca.remove(); textos(); }).addTo(mapa);
        marca = L.circleMarker([0, 0], { radius: 9, color: '#fff', weight: 3, fillColor: '#071c27', fillOpacity: 1, interactive: false });
        mapa.on('move zoom viewreset resize', dibujar).on('zoomend', textos).on('moveend', camaras);
        mapa.on('click', e => { punto = e.latlng; marca.setLatLng(punto).addTo(mapa); textos(); });
        new ResizeObserver(() => mapa.invalidateSize({ pan: false })).observe($('swellMapa'));
      } else { mapa.invalidateSize({ pan: false }); marca.remove(); encuadrar(); }
      pin.setLatLng([app.pico()[1], app.pico()[2]]); camaras();
      // Se empieza en el momento más cercano a ahora.
      const horas = (Date.now() / 1000 - info.inicio) / 3600;
      primero = info.horas.reduce((a, h, k) => Math.abs(h - horas) < Math.abs(info.horas[a] - horas) ? k : a, 0);
      Object.assign($('swellHora'), { min: primero, max: info.horas.length - 1 });
      dibujar();
      $('swellPlay').disabled = $('swellHora').disabled = false;
      await poner(primero);
    } catch { if (mio === abriendo) avisar('sFallo'); }
  }

  function pintar() { if (app && $('swellDialogo').open) { textos(); dibujar(); } }
  function iniciar(a) {
    app = a;
    $('mapaSwells').onclick = abrir;
    $('swellCerrar').onclick = () => $('swellDialogo').close();
    $('swellDialogo').addEventListener('close', () => { abriendo++; pedido++; parar(); avisar(''); });
    $('swellModo').onclick = e => { const b = e.target.closest('button'); if (b) { modo = +b.dataset.m; textos(); dibujar(); } };
    $('swellPlaya').onclick = () => { if (mapa) { punto = null; marca.remove(); encuadrar(!cerca()); textos(); } };
    $('swellHora').oninput = e => { parar(); poner(+e.target.value); };
    $('swellPlay').onclick = () => { if (tocando) { parar(); return; } tocando = true; textos(); paso(); };
  }
  return { iniciar, pintar };
})();
