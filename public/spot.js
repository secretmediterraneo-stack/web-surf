// «Cuéntanos tu secret spot»: se guarda en «Tus playas» de quien lo manda y llega en privado a quien lleva la web.
const Spot = (() => {
  const $ = id => document.getElementById(id);
  const TESELAS = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  let app, mapa = null, inicio = null, mira = -1, enviando = false, listo = false, sinEnviar = null;
  const t = k => app.t(k);
  const teselas = () => L.tileLayer(TESELAS, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });

  // Leaflet solo se baja al abrir el formulario o el mapa (mapa.js).
  let bajando = null;
  const cargarMapa = () => bajando || (bajando = bajarMapa().catch(e => { bajando = null; throw e; }));
  function bajarMapa() {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'mapa/leaflet.css'; document.head.append(css);
    return new Promise((si, no) => { const s = document.createElement('script'); s.src = 'mapa/leaflet.js'; s.onload = si; s.onerror = () => { s.remove(); no(); }; document.head.append(s); });
  }

  const decir = (x, mal) => { $('spotAviso').textContent = x || ''; $('spotAviso').classList.toggle('mal', !!mal); };

  function pintar() {
    $('spotNombre').placeholder = t('spotNombreEj');
    $('spotNotas').placeholder = t('spotNotasEj');
    $('spotCerrar').textContent = t('cerrar');
    $('spotMira').innerHTML = t('rumbos').map((r, k) => `<button type="button" data-g="${k * 45}" aria-pressed="${mira === k * 45}">${r}</button>`).join('') +
      `<button type="button" data-g="-1" aria-pressed="${mira < 0}">${t('spotNoSe')}</button>`;
  }

  async function abrir() {
    if (listo) { $('spotForm').reset(); mira = -1; listo = false; }
    $('spotForm').hidden = false; $('spotHecho').hidden = true;
    decir(''); pintar();
    $('spotDialogo').showModal();
    try {
      await cargarMapa();
      const p = app.pico();
      if (!mapa) {
        mapa = L.map('spotMapa', { zoomControl: true });
        teselas().addTo(mapa);
        inicio = null;
      }
      mapa.invalidateSize();
      if (!inicio || inicio.enviado) { inicio = { lat: p[1], lon: p[2] }; mapa.setView([p[1], p[2]], 13, { animate: false }); }
    } catch { decir(t('spotSinMapa'), true); }
  }

  function aqui() {
    if (!mapa) return;
    if (!navigator.geolocation) { decir(t('gpsNo'), true); return; }
    decir(t('gps'));
    navigator.geolocation.getCurrentPosition(g => {
      inicio = { lat: null }; // la posición del móvil vale sin mover el mapa
      mapa.setView([g.coords.latitude, g.coords.longitude], 17);
      decir('');
    }, () => decir(t('gpsNo'), true), { timeout: 15000, maximumAge: 60000, enableHighAccuracy: true });
  }

  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    const nombre = $('spotNombre').value.trim().replace(/\s+/g, ' ');
    if (!nombre) { decir(t('spotFaltaNombre'), true); $('spotNombre').focus(); return; }
    if (!mapa) { decir(t('spotSinMapa'), true); return; }
    const c = mapa.getCenter().wrap();
    if (inicio.lat != null && Motor.km(inicio.lat, inicio.lon, c.lat, c.lng) < 0.02) { decir(t('spotMueve'), true); return; }
    const s = { nombre, lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5), mira, notas: $('spotNotas').value.trim(), permiso: $('spotPermiso').checked };
    // Primero queda guardado en el móvil, aunque luego falle el envío.
    const p = [s.nombre, s.lat, s.lon, s.mira, 1];
    app.guardar(p, sinEnviar); sinEnviar = p;
    enviando = true; $('spotEnviar').disabled = true; decir(t('spotEnviando'));
    try {
      const r = await fetch('api/spots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw r.status;
      listo = true; sinEnviar = null; inicio = { enviado: true };
      $('spotForm').hidden = true; $('spotHecho').hidden = false; decir('');
      $('spotVer').onclick = () => { $('spotDialogo').close(); app.ver(p); };
      $('spotHazte').hidden = Cuenta.dentro();
      $('spotVer').focus();
    } catch (x) { decir(t(x === 429 ? 'spotMuchos' : 'spotFallo'), true); }
    enviando = false; $('spotEnviar').disabled = false;
  }

  function iniciar(a) {
    app = a;
    $('contarSpot').onclick = abrir;
    $('spotCerrar').onclick = () => $('spotDialogo').close();
    $('spotAqui').onclick = aqui;
    $('spotHazte').querySelector('button').onclick = () => { $('spotDialogo').close(); Cuenta.abrir(); };
    $('spotForm').onsubmit = enviar;
    $('spotMira').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      mira = +b.dataset.g; pintar();
      $('spotMira').querySelector('[aria-pressed=true]').focus();
    };
  }
  return { iniciar, cargarMapa, teselas };
})();
