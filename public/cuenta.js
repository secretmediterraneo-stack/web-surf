// Usuario y playas favoritas: la sección «Tus playas» y la ficha de la cuenta. El servidor está en servidor/cuentas.js.
// Sin usuario, las playas se guardan solo en el aparato. Con usuario, además, en su cuenta.
const Cuenta = (() => {
  // Las direcciones de workers.dev no tienen usuarios: los mandan a la definitiva, con las playas que ya tuvieran guardadas.
  const VIEJA = /^(web|secret)-surf\.secretmediterraneo\.workers\.dev$/.test(location.hostname), NUEVA = 'https://secret-surf.pages.dev/';
  let w = null, yo = null, spots = [], error = '', nota = '', borrando = false, codigo = '', ocupado = false, enviando = false;
  // Sin usuario, la ficha enseña una de estas pantallas: 'alta', 'entrar', 'olvidada' (pide el correo), 'recuperar' (pide el código) o 'nueva' (contraseña nueva).
  let cambiando = false, pantalla = 'alta', escrito = {}, conCorreo = false; // conCorreo: el servidor puede enviar correos
  const $ = id => document.getElementById(id);

  const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const limpio = x => x.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim();
  // La contraseña no sale del aparato: se manda el resultado de 600.000 vueltas de PBKDF2. Cambiar algo de aquí deja fuera a quien ya tenga cuenta.
  async function derivar(usuario, clave) {
    const c = new TextEncoder(), k = await crypto.subtle.importKey('raw', c.encode(clave.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: c.encode('secret-surf:' + limpio(usuario).toLowerCase()), iterations: 600000 }, k, 256));
  }

  async function api(metodo, ruta, datos) {
    const r = await fetch('/api/cuenta' + ruta, { method: metodo, body: datos && JSON.stringify(datos), signal: AbortSignal.timeout(15000) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(x.error || 'servidor'), { estado: r.status });
    return x;
  }

  // Los cambios pendientes sobreviven sin conexión: { clave: playa } para añadir, { clave: 0 } para quitar.
  const pendientes = () => w.leer('pend', {});
  function mostrar(cuenta) {
    yo = { nombre: cuenta.nombre, conClave: cuenta.conClave, correo: cuenta.correo, confirmado: cuenta.confirmado }; w.poner('yo', yo);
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

  // Lo que hace el botón principal de cada pantalla.
  const ENVIAR = {
    alta: () => conClave('/nueva'),
    entrar: () => conClave('/clave'),
    recuperar: async () => { const x = await api('POST', '/recuperar', { codigo: escrito.codigo }); escrito = { codigo: escrito.codigo, usuario: x.nombre }; pantalla = 'nueva'; },
    nueva: () => conClave('/recuperar'),
    poner: () => conClave('/ponerClave'),
    correo: async () => { mostrar(await api('POST', '/correo', { correo: suCorreo(), idioma: document.documentElement.lang })); cambiando = false; nota = yo.confirmado ? '' : 'correoEnviado'; },
    olvidada: async () => { const quien = limpio(escrito.quien || ''); if (!quien) throw new Error('nombre'); await api('POST', '/olvidada', { quien, idioma: document.documentElement.lang }); nota = 'enlaceEnviado'; }
  };
  function suCorreo() { const c = (escrito.correo || '').trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) throw new Error('correo'); return c; }
  async function conClave(ruta) {
    const usuario = limpio(escrito.usuario || ''), { clave = '', codigo: con, enlace } = escrito, alta = ruta === '/nueva' && conCorreo;
    if (!usuario) throw new Error('nombre');
    if (!clave || (ruta !== '/clave' && clave.length < 8)) throw new Error(ruta === '/clave' ? 'claveMala' : 'corta');
    const correo = alta ? { correo: suCorreo(), idioma: document.documentElement.lang } : {};
    const x = await api('POST', ruta, { usuario, ...correo, clave: await derivar(usuario, clave), playas: w.fav().slice(0, 100), ...(ruta === '/recuperar' ? enlace ? { enlace } : { codigo: con } : {}) });
    codigo = x.codigo || ''; pantalla = 'alta'; escrito = {};
    mostrar(x);
    if (alta) nota = 'correoEnviado';
    if (!codigo) await traerSpots();
  }

  const ERRORES = { desconocido: 'noExiste', codigo: 'codigoMalo', nombre: 'faltaNombre', claveMala: 'claveMala', corta: 'claveCorta', ocupado: 'ocupado', correo: 'correoMalo', enlace: 'enlaceMalo' };
  async function hacer(f) {
    if (ocupado) return;
    ocupado = true; error = nota = ''; ficha();
    try { await f(); } catch (e) {
      error = e.estado === 429 ? 'esperaPoco' : ERRORES[e.message] || 'falloCuenta';
      if (error === 'claveMala' && /@/.test(escrito.usuario)) error = 'usaUsuario';
      if (error === 'correoMalo' && !conCorreo) mirarCorreo();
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
    const campoUsuario = `<label>${t('tuUsuario')}<input name="usuario" maxlength="30" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"></label>`;
    const campoClave = nueva => `<label>${t(nueva ? 'claveNueva' : 'clave')}<input name="clave" type="password" maxlength="200" autocomplete="${nueva ? 'new' : 'current'}-password"></label>${nueva ? `<p class="nota">${t('claveComo')}</p>` : ''}`;
    const campoCorreo = `<label>${t('correo')}<input name="correo" type="email" inputmode="email" maxlength="254" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false"></label>`;
    const enviar = k => `<button class="boton"${no}>${t(ocupado ? 'unMomento' : k)}</button>`;
    if (!yo) {
      const enlaceA = (p, k, clase = 'enlace') => `<button class="${clase}" type="button" data-ir="${p}"${no}>${t(k)}</button>`;
      $('cuentaFicha').innerHTML = {
        alta: () => `<h3>${t('hazte')}</h3><p>${t('gratis')}</p><form>${campoUsuario}${conCorreo ? `${campoCorreo}<p class="nota">${t('correoPara')}</p>` : ''}${campoClave(true)}${pie}${enviar('crear')}</form>${enlaceA('entrar', 'yaTengo', 'boton claro')}<h4>${t('hazteSpot')} 🤫</h4><p>${t('hazteSpotComo')}</p>`,
        entrar: () => `<h3>${t('entrar')}</h3><form>${campoUsuario}${campoClave(false)}${pie}${enviar('entrar')}</form>${enlaceA(conCorreo ? 'olvidada' : 'recuperar', 'olvidada')}${enlaceA('alta', 'sinCuenta')}`,
        olvidada: () => `<h3>${t('recuperar')}</h3><p>${t('olvidadaComo')}</p><form><label>${t('usuarioOCorreo')}<input name="quien" maxlength="254" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"></label>${pie}${enviar('enviarEnlace')}</form>${enlaceA('recuperar', 'tengoCodigo')}${enlaceA('entrar', 'cancelar')}`,
        recuperar: () => `<h3>${t('recuperar')}</h3><p>${t('recuperarComo')}</p><form><label>${t('elCodigo')}<input name="codigo" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>${pie}${enviar('seguir')}</form>${enlaceA('entrar', 'cancelar')}`,
        nueva: () => `<h3>${t('ponNueva')}</h3><p>${t(escrito.enlace ? 'ponNuevaEnlace' : 'ponNuevaComo')}</p><form>${campoUsuario}${campoClave(true)}${pie}${enviar('guardarClave')}</form>${enlaceA('entrar', 'cancelar')}`
      }[pantalla]() + privado;
      rellenar();
      return;
    }
    const formCorreo = p => `<p>${t(p)}</p><form data-de="correo">${campoCorreo}${enviar('guardarCorreo')}</form>`;
    const suCorreoHtml = !conCorreo ? '' : !yo.correo ? `<h4>${t('ponCorreo')}</h4>${formCorreo('correoPara')}` : cambiando ? `<h4>${t('correo')}</h4>${formCorreo('correoPara')}`
      : `<h4>${t('correo')}</h4><p>${esc(yo.correo)}${yo.confirmado ? '' : '. ' + t('sinConfirmar')}</p>${yo.confirmado ? '' : `<button class="enlace" data-que="otraVez"${no}>${t('otraVez')}</button>`}<button class="enlace" data-que="cambiarCorreo"${no}>${t('cambiarCorreo')}</button>`;
    const suyos = new Set(spots.map(s => w.clave([0, s.lat, s.lon]))), l = w.fav().map((p, k) => [p, k]).filter(([p]) => !suyos.has(w.clave(p)));
    $('cuentaFicha').innerHTML = `<h3>${t('hola')}, ${esc(yo.nombre)}</h3><p>${t(l.length || spots.length ? 'otroAparato' : 'tocaEstrella')}</p>${pie}${suCorreoHtml}
      <ul>${l.map(([p, k]) => `<li><span>${esc(p[0])}${p[4] ? ' 🤫' : ''}</span><button data-quitar="${k}" aria-label="${t('quitarEsta')}: ${esc(p[0])}">${t('quitarEsta')}</button></li>`).join('')}</ul>${spots.length ? `<h4>${t('tusSpots')} 🤫</h4><p>${t('spotsPrivados')}</p><ul>${spots.map((s, k) => `<li><span>${esc(s.nombre)}${s.publicado ? `<small>${t('spotPublicado')}</small>` : ''}${s.notas ? `<small>${esc(s.notas)}</small>` : ''}</span><button data-spot="${k}" aria-label="${t('quitarSpot')}: ${esc(s.nombre)}"${no}>${t('quitarSpot')}</button></li>`).join('')}</ul>` : ''}${yo.conClave === false ? `<h4>${t('ponClave')}</h4><p>${t('ponClaveComo')}</p><form data-de="poner">${campoUsuario}${campoClave(true)}${enviar('guardarClave')}</form>` : ''}
      <button class="boton claro" data-que="otroCodigo"${no}>${t('otroCodigo')}</button><button class="boton" data-que="salir"${no}>${t('salir')}</button>` + (borrando
        ? `<p class="error">${t('borrarSeguro')}</p><button class="boton peligro" data-que="borrarSi"${no}>${t('borrarSi')}</button><button class="boton claro" data-que="cancelar">${t('cancelar')}</button>`
        : `<button class="boton claro" data-que="borrar"${no}>${t('borrar')}</button>`) + privado;
    if (yo.conClave === false) escrito.usuario ??= yo.nombre;
    rellenar();
  }
  // Lo escrito se vuelve a poner al repintar, sin pasar la contraseña por el HTML.
  function rellenar() { $('cuentaFicha').querySelectorAll('form input').forEach(x => { x.value = escrito[x.name] || ''; x.disabled = ocupado; }); }
  function ir(p) { pantalla = p; escrito = { usuario: escrito.usuario }; error = nota = ''; ficha(); $('cuentaFicha').scrollTop = 0; }

  const ACCIONES = {
    // Antes de salir se guarda lo pendiente. Las playas se quitan de este aparato y siguen en la cuenta.
    salir: () => hacer(async () => {
      await sincronizar();
      if (yo && Object.keys(pendientes()).length) throw new Error('pendiente');
      await api('POST', '/salir', {}); fuera(); w.ponerFav([]);
    }),
    otraVez: () => { escrito.correo = yo.correo; hacer(ENVIAR.correo); },
    cambiarCorreo: () => { cambiando = true; escrito.correo = yo.correo; error = nota = ''; ficha(); },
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
    error = nota = ''; escrito = {}; pantalla = 'alta'; borrando = cambiando = false; ficha(); $('cuenta').showModal(); traerSpots(); mirarCorreo();
  }
  const mirarCorreo = () => api('GET', '/opciones').then(x => { if (x.correo !== conCorreo) { conCorreo = x.correo; if (!ocupado) ficha(); } }).catch(() => {});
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

  // Enlaces de los correos: #confirmar=… y #clave=…
  function deCorreo() {
    const [, que, secreto] = location.hash.match(/^#(confirmar|clave)=([\w-]+)$/) || [];
    if (!que) return;
    history.replaceState(null, '', location.pathname);
    abrir();
    if (que === 'confirmar') hacer(async () => { await api('POST', '/confirmar', { enlace: secreto }); nota = 'correoConfirmado'; if (yo) mostrar(await api('GET', '')); });
    else hacer(async () => {
      const x = await api('POST', '/recuperar', { enlace: secreto });
      // Quien abre este enlace quiere otra contraseña aunque aquí siga la sesión abierta.
      if (yo) { await sincronizar(); await api('POST', '/salir', {}); fuera(); }
      escrito = { enlace: secreto, usuario: x.nombre }; pantalla = 'nueva';
    });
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
    $('cuentaFicha').oninput = e => { escrito[e.target.name] = e.target.value; };
    $('cuentaFicha').onsubmit = e => { e.preventDefault(); Object.assign(escrito, Object.fromEntries(new FormData(e.target))); hacer(ENVIAR[e.target.dataset.de || pantalla]); };
    $('cuentaFicha').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ir) ir(b.dataset.ir);
      else if (b.dataset.que) ACCIONES[b.dataset.que]();
      else if (b.dataset.spot) borrarSpot(spots[b.dataset.spot]);
      else if (b.dataset.quitar) { const p = w.fav()[b.dataset.quitar]; w.ponerFav(w.fav().filter(x => x !== p)); cambio(p, false); }
    };
    if (w.muestra || VIEJA) return;
    // La galleta «cuenta» dura más que lo guardado por la web, que Safari puede borrar a los siete días.
    if (/(^|;\s*)cuenta=1/.test(document.cookie)) yo = w.leer('yo', null) || { nombre: '' };
    recibir();
    sincronizar();
    deCorreo(); addEventListener('hashchange', deCorreo);
    addEventListener('online', sincronizar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  }
  return { iniciar, pintar, cambio, abrir, dentro: () => !!yo };
})();
