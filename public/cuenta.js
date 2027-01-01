// Usuario y playas favoritas: la sección «Tus playas» y la ficha de la cuenta. El servidor está en servidor/cuentas.js.
// Sin usuario, las playas se guardan solo en el aparato. Con usuario, además, en su cuenta.
const Cuenta = (() => {
  // Las direcciones de workers.dev no tienen usuarios: los mandan a la definitiva, con las playas que ya tuvieran guardadas.
  const VIEJA = /^(web|secret)-surf\.secretmediterraneo\.workers\.dev$/.test(location.hostname), NUEVA = 'https://secret-surf.pages.dev/';
  let w = null, yo = null, spots = [], error = '', nota = '', borrando = false, recuperando = false, codigo = '', ocupado = false, escrito = '', enviando = false;
  const $ = id => document.getElementById(id);

  const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function api(metodo, ruta, datos) {
    const r = await fetch('/api/cuenta' + ruta, { method: metodo, body: datos && JSON.stringify(datos), signal: AbortSignal.timeout(15000) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(x.error || 'servidor'), { estado: r.status });
    return x;
  }

  // Los cambios pendientes sobreviven sin conexión: { clave: playa } para añadir, { clave: 0 } para quitar.
  const pendientes = () => w.leer('pend', {});
  function mostrar(cuenta) {
    yo = { nombre: cuenta.nombre }; w.poner('yo', yo);
    // Si se ha tocado algo mientras contestaba el servidor, manda lo tocado.
    const p = pendientes(), l = cuenta.playas.filter(x => !(w.clave(x) in p));
    w.ponerFav([...l, ...Object.values(p).filter(Boolean)]);
  }
  function fuera() { yo = null; spots = []; codigo = ''; w.poner('yo', null); w.poner('pend', {}); pintar(); }

  async function sincronizar() {
    if (!yo || enviando) return;
    enviando = true;
    try {
      let p;
      do {
        p = pendientes();
        const cs = Object.keys(p);
        const r = cs.length ? await api('POST', '/playas', { mas: cs.filter(c => p[c]).map(c => p[c]), menos: cs.filter(c => !p[c]) }) : await api('GET', '');
        const q = pendientes();
        cs.forEach(c => { if (JSON.stringify(q[c]) === JSON.stringify(p[c])) delete q[c]; });
        w.poner('pend', q);
        mostrar(r);
      } while (Object.keys(pendientes()).length);
    } catch (e) { if (e.estado === 401) fuera(); } // sin conexión: se vuelve a intentar al volver
    enviando = false;
  }

  function cambio(playa, dentro) {
    if (!yo) return;
    w.poner('pend', { ...pendientes(), [w.clave(playa)]: dentro ? playa : 0 });
    sincronizar();
  }

  // datos: { nombre } para hacerse usuario, { codigo } para recuperar la cuenta, {} para entrar.
  async function llave(datos) {
    const o = await api('POST', '/reto', datos);
    o.challenge = deB64(o.challenge);
    const alta = 'nombre' in datos || 'codigo' in datos;
    for (const k of ['excludeCredentials', 'allowCredentials']) if (o[k]) o[k] = o[k].map(c => ({ ...c, id: deB64(c.id) }));
    if (alta) o.user.id = deB64(o.user.id);
    const c = await (alta ? navigator.credentials.create({ publicKey: o }) : navigator.credentials.get({ publicKey: o }));
    const r = c.response, si = x => x ? b64(x) : undefined;
    const credencial = {
      id: c.id, rawId: b64(c.rawId), type: c.type, clientExtensionResults: {},
      response: alta ? { clientDataJSON: b64(r.clientDataJSON), attestationObject: b64(r.attestationObject) }
        : { clientDataJSON: b64(r.clientDataJSON), authenticatorData: b64(r.authenticatorData), signature: b64(r.signature), userHandle: si(r.userHandle) }
    };
    const x = await api('POST', alta ? '/alta' : '/entrar', { credencial, playas: w.fav().slice(0, 100) });
    codigo = x.codigo || ''; recuperando = false; escrito = '';
    mostrar(x);
  }

  async function hacer(f) {
    if (ocupado) return;
    ocupado = true; error = nota = ''; ficha();
    try { await f(); } catch (e) {
      error = e.estado === 429 ? 'esperaPoco' : e.message === 'desconocido' ? 'noExiste' : e.message === 'codigo' ? 'codigoMalo' : e.message === 'nombre' ? 'faltaNombre' : ['NotAllowedError', 'AbortError'].includes(e.name) ? 'noEntra' : 'falloCuenta';
      if (e.estado === 401) fuera();
    }
    ocupado = false; ficha();
  }

  function ficha() {
    const { t, esc } = w, no = ocupado ? ' disabled' : '';
    $('cuentaTit').textContent = t('cuenta'); $('cerrarCuenta').textContent = t('cerrar');
    const pie = `<p class="error" role="alert">${error ? t(error) : ''}</p>${nota ? `<p class="nota" role="status">${t(nota)}</p>` : ''}`;
    const privado = `<p class="nota"><a href="/privacidad">${t('privacidad')}</a></p>`;
    if (yo && codigo) {
      $('cuentaFicha').innerHTML = `<h3>${t('tuCodigo')}</h3><p>${t('codigoPara')}</p><p class="codigo">${codigo}</p><button class="boton" data-que="guardarCodigo">${t(navigator.share ? 'codigoGuardar' : 'codigoCopiar')}</button><button class="boton claro" data-que="codigoListo">${t('codigoListo')}</button>${pie}`;
      return;
    }
    if (!yo && recuperando) {
      $('cuentaFicha').innerHTML = `<h3>${t('recuperar')}</h3><p>${t('recuperarComo')}</p><form><label>${t('elCodigo')}<input name="codigo" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(escrito)}"></label><button class="boton"${no}>${t('recuperarYa')}</button></form>
        <button class="boton claro" data-que="noRecuperar"${no}>${t('cancelar')}</button>${pie}${privado}`;
      return;
    }
    if (!yo) {
      $('cuentaFicha').innerHTML = `<h3>${t('hazte')}</h3><p>${t('sinClave')}</p>` + (window.PublicKeyCredential
        ? `<form><label>${t('tuNombre')}<input name="nombre" maxlength="30" autocomplete="nickname" value="${esc(escrito)}"></label><button class="boton"${no}>${t('crear')}</button></form>
        <button class="boton claro" data-que="entrar"${no}>${t('yaTengo')}</button><button class="enlace" data-que="recuperar"${no}>${t('recuperar')}</button>${pie}` : `<p class="error">${t('sinLlaves')}</p>`) + `<h4>${t('hazteSpot')} 🤫</h4><p>${t('hazteSpotComo')}</p>` + privado;
      return;
    }
    const suyos = new Set(spots.map(s => w.clave([0, s.lat, s.lon]))), l = w.fav().map((p, k) => [p, k]).filter(([p]) => !suyos.has(w.clave(p)));
    $('cuentaFicha').innerHTML = `<h3>${t('hola')}, ${esc(yo.nombre)}</h3><p>${t(l.length || spots.length ? 'otroAparato' : 'tocaEstrella')}</p>
      <ul>${l.map(([p, k]) => `<li><span>${esc(p[0])}${p[4] ? ' 🤫' : ''}</span><button data-quitar="${k}" aria-label="${t('quitarEsta')}: ${esc(p[0])}">${t('quitarEsta')}</button></li>`).join('')}</ul>${spots.length ? `<h4>${t('tusSpots')} 🤫</h4><p>${t('spotsPrivados')}</p><ul>${spots.map((s, k) => `<li><span>${esc(s.nombre)}${s.publicado ? `<small>${t('spotPublicado')}</small>` : ''}${s.notas ? `<small>${esc(s.notas)}</small>` : ''}</span><button data-spot="${k}" aria-label="${t('quitarSpot')}: ${esc(s.nombre)}"${no}>${t('quitarSpot')}</button></li>`).join('')}</ul>` : ''}${pie}
      <button class="boton claro" data-que="otroCodigo"${no}>${t('otroCodigo')}</button><button class="boton" data-que="salir"${no}>${t('salir')}</button>` + (borrando
        ? `<p class="error">${t('borrarSeguro')}</p><button class="boton peligro" data-que="borrarSi"${no}>${t('borrarSi')}</button><button class="boton claro" data-que="cancelar">${t('cancelar')}</button>`
        : `<button class="boton claro" data-que="borrar"${no}>${t('borrar')}</button>`) + privado;
  }

  const ACCIONES = {
    entrar: () => hacer(async () => { await llave({}); await traerSpots(); }),
    // Antes de salir se guarda lo pendiente. Las playas se quitan de este aparato y siguen en la cuenta.
    salir: () => hacer(async () => {
      await sincronizar();
      if (yo && Object.keys(pendientes()).length) throw new Error('pendiente');
      await api('POST', '/salir', {}); fuera(); w.ponerFav([]);
    }),
    recuperar: () => { recuperando = true; escrito = error = nota = ''; ficha(); },
    noRecuperar: () => { recuperando = false; escrito = error = ''; ficha(); },
    otroCodigo: () => hacer(async () => { codigo = (await api('POST', '/codigo', {})).codigo; }),
    guardarCodigo: async () => {
      const x = `${w.t('codigoTexto')}: ${codigo}`;
      try {
        if (navigator.share) await navigator.share({ text: x }); else await navigator.clipboard.writeText(x);
        error = ''; nota = navigator.share ? '' : 'codigoCopiado';
      } catch (e) { if (e.name === 'AbortError') return; nota = ''; error = 'codigoAMano'; }
      ficha();
    },
    codigoListo: () => { codigo = error = nota = ''; ficha(); traerSpots(); },
    borrar: () => { borrando = true; ficha(); },
    cancelar: () => { borrando = false; ficha(); },
    borrarSi: () => hacer(async () => { await api('DELETE', ''); borrando = false; fuera(); nota = 'borrada'; })
  };

  // Los spots mandados con la cuenta se leen al abrir la ficha.
  async function traerSpots() {
    if (!yo) return;
    try { const l = await api('GET', '/spots'); if (yo) { spots = l; ficha(); } } catch (e) { if (e.estado === 401) fuera(); }
  }
  const borrarSpot = s => hacer(async () => {
    spots = await api('POST', '/spots', { borrar: s.id });
    const p = w.fav().find(x => w.clave(x) === w.clave([0, s.lat, s.lon]));
    if (p) { w.ponerFav(w.fav().filter(x => x !== p)); cambio(p, false); }
  });

  function abrir() {
    if (VIEJA) { location.href = enlace(); return; }
    error = nota = escrito = ''; borrando = recuperando = false; ficha(); $('cuenta').showModal(); traerSpots();
  }
  const enlace = () => NUEVA + (w.fav().length ? '#playas=' + encodeURIComponent(JSON.stringify(w.fav())) : '');

  // «Tus playas», en la portada.
  function pintar() {
    if (!w) return;
    const { t, esc } = w, l = w.fav(), actual = w.clave(w.pico());
    $('usuario').hidden = !!w.muestra;
    $('usuario').className = yo ? 'dentro' : '';
    $('usuario').setAttribute('aria-label', yo ? `${t('cuenta')}: ${yo.nombre}` : t('hazte'));
    $('tuyas').hidden = !!w.muestra;
    $('tuyas').innerHTML = `<h2>${t('favoritas')}</h2>${l.length ? `<div class="chips">${l.map((p, k) => `<button data-p="${k}" aria-pressed="${w.clave(p) === actual}">${esc(p[0])}${p[4] ? ' 🤫' : ''}</button>`).join('')}</div>` : `<p>${t('tocaEstrella')}</p>`}${yo ? '' : `<button class="boton" data-abrir>${t('hazte')}</button>`}`;
    if ($('cuenta').open && !ocupado) ficha();
  }

  // Playas que llegan de una dirección antigua en el propio enlace.
  function recibir() {
    if (!location.hash.startsWith('#playas=')) return;
    try {
      const l = JSON.parse(decodeURIComponent(location.hash.slice(8))).filter(p => Array.isArray(p) && typeof p[0] === 'string' && Number.isFinite(p[1]) && Number.isFinite(p[2]) && Math.abs(p[1]) <= 90 && Math.abs(p[2]) <= 180)
        .slice(0, 100).map(p => [p[0].slice(0, 100), p[1], p[2], Number.isFinite(p[3]) ? p[3] : -1, ...(p[4] === 1 ? [1] : [])]);
      const tengo = new Set(w.fav().map(w.clave)), nuevas = l.filter(p => !tengo.has(w.clave(p)));
      w.ponerFav([...w.fav(), ...nuevas]);
      nuevas.forEach(p => cambio(p, true));
    } catch { /* enlace cortado */ }
    history.replaceState(null, '', location.pathname);
  }

  function iniciar(web) {
    w = web;
    $('tuyas').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.p) w.elegir(w.fav()[b.dataset.p]); else abrir(); };
    $('usuario').onclick = abrir;
    $('cerrarCuenta').onclick = () => $('cuenta').close();
    $('cuentaFicha').oninput = e => { escrito = e.target.value; };
    $('cuentaFicha').onsubmit = e => { e.preventDefault(); const x = escrito.trim(); if (x) hacer(() => llave(recuperando ? { codigo: x } : { nombre: x })); else { error = recuperando ? 'codigoMalo' : 'faltaNombre'; ficha(); } };
    $('cuentaFicha').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.que) ACCIONES[b.dataset.que]();
      else if (b.dataset.spot) borrarSpot(spots[b.dataset.spot]);
      else if (b.dataset.quitar) { const p = w.fav()[b.dataset.quitar]; w.ponerFav(w.fav().filter(x => x !== p)); cambio(p, false); }
    };
    if (w.muestra || VIEJA) return;
    // La galleta «cuenta» dura más que lo guardado por la web, que Safari puede borrar a los siete días.
    if (/(^|;\s*)cuenta=1/.test(document.cookie)) yo = w.leer('yo', null) || { nombre: '' };
    recibir();
    sincronizar();
    addEventListener('online', sincronizar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  }
  return { iniciar, pintar, cambio, abrir, dentro: () => !!yo };
})();
