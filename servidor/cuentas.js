// Usuarios de la web: nombre, contraseña y playas favoritas. La contraseña se recupera con un enlace por correo o con un código.
// La contraseña no llega aquí: el navegador manda el resultado de PBKDF2 (600.000 vueltas, public/cuenta.js) y se guarda su huella con sal.
// Las cuentas creadas con llave de acceso (passkey) siguen valiendo; pueden ponerse contraseña con la sesión abierta o con su código.
// Todo vive en un Durable Object con SQLite, que Cloudflare crea solo al publicar. Incluido en el plan gratis.
import { DurableObject } from 'cloudflare:workers';
import { almacen as almacenSpots } from './spots.js';
import { correoValido, enviarCorreo, probarCorreo } from './correo.js';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';

const DIA = 86400000, SESION = 365 * DIA, RETO = 10 * 60000, MAX_PLAYAS = 100, MAX_INTENTOS = 60, MAX_POR_USUARIO = 20, MAX_CORREOS_DIA = 300;
const WEB = 'https://secret-surf.pages.dev/';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const alAzar = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const huella = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
// Código de recuperación: 16 letras y números sin los que se confunden (80 bits). Solo se guarda su huella.
const LETRAS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codigoNuevo = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => LETRAS[x % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
const huellaCodigo = c => huella('codigo:' + String(c).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'));
const clave = p => p[1].toFixed(3) + ',' + p[2].toFixed(3);
class Fallo extends Error { constructor(estado, que) { super(que); this.estado = estado; } }
function nombreLimpio(x) {
  const n = String(x ?? '').normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!n || [...n].length > 30) throw new Fallo(400, 'nombre');
  return n;
}
// Lo que llega por contraseña: 32 bytes en base64url.
const claveValida = x => { if (typeof x !== 'string' || !/^[\w-]{43}$/.test(x)) throw new Fallo(400, 'clave'); return x; };
// Compara sin que el tiempo diga en qué letra se ha parado.
function iguales(a, b) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

// Una playa es [nombre, latitud, longitud, hacia dónde mira]; -1 si no se sabe. Los secret spots llevan además un 1.
function playa(p) {
  if (!Array.isArray(p) || typeof p[0] !== 'string' || !p[0].trim() || ![p[1], p[2]].every(Number.isFinite) || Math.abs(p[1]) > 90 || Math.abs(p[2]) > 180) throw new Fallo(400, 'playa');
  return [p[0].trim().slice(0, 100), p[1], p[2], Number.isFinite(p[3]) ? p[3] : -1, ...(p[4] === 1 ? [1] : [])];
}
const lista = l => { if (!Array.isArray(l)) throw new Fallo(400, 'playas'); return l.slice(0, MAX_PLAYAS).map(playa); };

const galletas = (sesion, dura) => [`__Host-sesion=${sesion}; Path=/; Max-Age=${dura}; Secure; HttpOnly; SameSite=Lax`,
  // Solo le dice a la web que hay sesión, para no preguntar al servidor en cada visita anónima.
  `cuenta=${dura ? 1 : ''}; Path=/; Max-Age=${dura}; Secure; SameSite=Lax`];
function responder(datos, estado = 200, cookies = []) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  cookies.forEach(c => h.append('set-cookie', c));
  return new Response(JSON.stringify(datos), { status: estado, headers: h });
}

// Un correo corto: párrafos y botones [texto, enlace].
const seguro = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
function carta(para, asunto, partes) {
  return { para, asunto: 'Secret Surf: ' + asunto.charAt(0).toLowerCase() + asunto.slice(1),
    texto: partes.map(x => Array.isArray(x) ? x.join(':\n') : x).join('\n\n') + '\n',
    html: `<div style="font:18px/1.45 system-ui,sans-serif;color:#071c27;max-width:520px;margin:0 auto;padding:20px"><p style="font-size:24px;font-weight:700;margin:0 0 16px">Secret Surf</p>${partes.map(x => Array.isArray(x)
      ? `<p style="margin:22px 0"><a href="${seguro(x[1])}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#071c27;color:#fff;font-weight:700;text-decoration:none">${seguro(x[0])}</a></p>` : `<p>${seguro(x)}</p>`).join('')}</div>` };
}

export class Cuentas extends DurableObject {
  intentos = new Map(); // por IP y solo en memoria: nunca se guarda

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, playas TEXT NOT NULL, creado INTEGER NOT NULL, codigo TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS usuarios_codigo ON usuarios (codigo);
      CREATE TABLE IF NOT EXISTS claves (usuario TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, sal TEXT NOT NULL, huella TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS correos (usuario TEXT PRIMARY KEY, correo TEXT NOT NULL COLLATE NOCASE, confirmado INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS correos_correo ON correos (correo);
      CREATE TABLE IF NOT EXISTS enlaces (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, tipo TEXT NOT NULL, correo TEXT NOT NULL, caduca INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS llaves (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, publica TEXT NOT NULL, contador INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS llaves_usuario ON llaves (usuario);
      CREATE TABLE IF NOT EXISTS sesiones (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, caduca INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sesiones_usuario ON sesiones (usuario);
      CREATE INDEX IF NOT EXISTS sesiones_caduca ON sesiones (caduca);
      CREATE TABLE IF NOT EXISTS retos (id TEXT PRIMARY KEY, usuario TEXT, nombre TEXT, caduca INTEGER NOT NULL, codigo TEXT);
      CREATE INDEX IF NOT EXISTS retos_caduca ON retos (caduca);`);
  }

  una(q, ...v) { return this.sql.exec(q, ...v).toArray()[0]; }
  usuario(id) {
    const u = this.una('SELECT nombre, playas FROM usuarios WHERE id = ?', id), c = this.una('SELECT correo, confirmado FROM correos WHERE usuario = ?', id);
    return u && { nombre: u.nombre, playas: JSON.parse(u.playas), conClave: !!this.una('SELECT 1 FROM claves WHERE usuario = ?', id), correo: c?.correo || '', confirmado: !!c?.confirmado };
  }

  async fetch(peticion) {
    try { return await this.atender(peticion, new URL(peticion.url)); }
    catch (e) {
      if (e instanceof Fallo) return responder({ error: e.message }, e.estado);
      console.error(e);
      return responder({ error: 'servidor' }, 500);
    }
  }

  async atender(peticion, u) {
    const que = `${peticion.method} ${u.pathname.slice('/api/cuenta'.length)}`;
    // Otra web no puede actuar en nombre de quien tiene la sesión abierta.
    if (peticion.method !== 'GET' && peticion.headers.get('origin') !== u.origin) throw new Fallo(403, 'origen');
    let cuerpo = {};
    if (peticion.method === 'POST') {
      const s = await peticion.text();
      if (s.length > 60000) throw new Fallo(413, 'grande');
      try { cuerpo = JSON.parse(s || '{}'); } catch { throw new Fallo(400, 'json'); }
      if (!cuerpo || typeof cuerpo !== 'object') throw new Fallo(400, 'json');
    }
    if (que === 'POST /reto') return await this.reto(peticion, u, cuerpo);
    if (que === 'POST /alta') return await this.alta(u, cuerpo);
    if (que === 'POST /entrar') return await this.entrar(u, cuerpo);
    if (que === 'POST /nueva') return await this.nueva(peticion, cuerpo);
    if (que === 'POST /clave') return await this.conClave(peticion, cuerpo);
    if (que === 'POST /recuperar') return await this.recuperar(peticion, cuerpo);
    if (que === 'GET /opciones') return responder({ correo: await this.hayCorreo() });
    if (que === 'POST /olvidada') return await this.olvidada(peticion, cuerpo);
    if (que === 'POST /confirmar') {
      this.limitar(peticion);
      const e = await this.verEnlace(cuerpo.enlace, 'confirmar');
      this.sql.exec('UPDATE correos SET confirmado = 1 WHERE usuario = ? AND correo = ?', e.usuario, e.correo);
      return responder({ correo: e.correo });
    }

    const s = await this.sesion(peticion.headers.get('cookie'));
    if (que === 'POST /salir') {
      if (s) this.sql.exec('DELETE FROM sesiones WHERE id = ?', s.id);
      return responder({}, 200, galletas('', 0));
    }
    if (!s) return responder({ error: 'sesion' }, 401, galletas('', 0));
    if (que === 'GET ') return responder(this.usuario(s.usuario), 200, s.cookies);
    if (que === 'POST /codigo') {
      const codigo = codigoNuevo();
      this.sql.exec('UPDATE usuarios SET codigo = ? WHERE id = ?', await huellaCodigo(codigo), s.usuario);
      return responder({ codigo }, 200, s.cookies);
    }
    if (que === 'POST /playas') return this.cambiar(s, cuerpo);
    if (que === 'POST /ponerClave') {
      if (this.una('SELECT 1 FROM claves WHERE usuario = ?', s.usuario)) throw new Fallo(409, 'yaTiene');
      const n = nombreLimpio(cuerpo.usuario), c = await this.huellaClave(claveValida(cuerpo.clave));
      this.ctx.storage.transactionSync(() => this.guardarClave(s.usuario, n, c));
      return responder(this.usuario(s.usuario), 200, s.cookies);
    }
    if (que === 'POST /correo') {
      const c = correoValido(cuerpo.correo);
      if (!c) throw new Fallo(400, 'correo');
      if (!await this.hayCorreo()) throw new Fallo(503, 'sinCorreo');
      this.limitar(peticion);
      await this.ponerCorreo(s.usuario, c, cuerpo.idioma);
      return responder(this.usuario(s.usuario), 200, s.cookies);
    }
    if (que === 'DELETE ') {
      this.ctx.storage.transactionSync(() => {
        for (const t of ['llaves', 'claves', 'sesiones', 'correos', 'enlaces']) this.sql.exec(`DELETE FROM ${t} WHERE usuario = ?`, s.usuario);
        this.sql.exec('DELETE FROM usuarios WHERE id = ?', s.usuario);
      });
      return responder({}, 200, galletas('', 0));
    }
    throw new Fallo(404, 'ruta');
  }

  limitar(peticion, quien = 'ip ' + (peticion.headers.get('cf-connecting-ip') || ''), max = MAX_INTENTOS) {
    const ahora = Date.now();
    for (const [k, v] of this.intentos) if (v.hasta < ahora) this.intentos.delete(k);
    const n = this.intentos.get(quien) || { veces: 0, hasta: ahora + RETO };
    if (++n.veces > max) throw new Fallo(429, 'intentos');
    this.intentos.set(quien, n);
  }

  async huellaClave(clave, sal = alAzar(16)) { return { sal, huella: await huella(sal + ':' + clave) }; }
  // Dentro de una transacción. Dos usuarios no pueden llamarse igual, tampoco cambiando mayúsculas.
  guardarClave(id, nombre, c) {
    const login = nombre.toLowerCase();
    if (this.una('SELECT 1 FROM claves WHERE login = ? AND usuario <> ?', login, id)) throw new Fallo(409, 'ocupado');
    this.sql.exec('INSERT OR REPLACE INTO claves VALUES (?, ?, ?, ?)', id, login, c.sal, c.huella);
    this.sql.exec('UPDATE usuarios SET nombre = ? WHERE id = ?', nombre, id);
  }

  // El correo solo se pide si se puede enviar: hay clave y Gmail la acepta. Se vuelve a mirar cada día, o a los dos minutos si falló.
  async hayCorreo() {
    if (!this.env.CORREO_CLAVE) return false;
    const x = await this.ctx.storage.get('correo');
    if (x && Date.now() - x.cuando < (x.va ? DIA : 120000)) return x.va;
    const va = await probarCorreo(this.env).then(() => true, e => { console.error(e); return false; });
    await this.ctx.storage.put('correo', { va, cuando: Date.now() });
    return va;
  }
  async enviar(correo) {
    this.limitar(null, 'correo ' + correo.para.toLowerCase(), 4);
    const dia = Math.floor(Date.now() / DIA), x = await this.ctx.storage.get('enviados'), n = x?.dia === dia ? x.n : 0;
    if (n >= MAX_CORREOS_DIA) throw new Fallo(429, 'correos');
    await this.ctx.storage.put('enviados', { dia, n: n + 1 });
    await enviarCorreo(this.env, correo);
  }
  // Del enlace solo se guarda la huella. El secreto va detrás de #, que no llega a ningún servidor.
  async enlaceNuevo(usuario, tipo, correo, dura) {
    const secreto = alAzar(32);
    this.sql.exec('DELETE FROM enlaces WHERE caduca < ?', Date.now());
    this.sql.exec('INSERT INTO enlaces VALUES (?, ?, ?, ?, ?)', await huella('enlace:' + secreto), usuario, tipo, correo, Date.now() + dura);
    return `${WEB}#${tipo}=${secreto}`;
  }
  async verEnlace(secreto, tipo) {
    const e = this.una('SELECT * FROM enlaces WHERE id = ? AND tipo = ? AND caduca > ?', await huella('enlace:' + secreto), tipo, Date.now());
    if (!e) throw new Fallo(404, 'enlace');
    return e;
  }
  async ponerCorreo(id, correo, idioma) {
    const antes = this.una('SELECT correo, confirmado FROM correos WHERE usuario = ?', id);
    if (antes?.correo === correo && antes.confirmado) return;
    this.sql.exec('INSERT OR REPLACE INTO correos VALUES (?, ?, 0)', id, correo);
    // Los enlaces mandados a la dirección anterior dejan de valer.
    this.sql.exec('DELETE FROM enlaces WHERE usuario = ? AND correo <> ?', id, correo);
    const en = idioma === 'en', nombre = this.usuario(id).nombre, url = await this.enlaceNuevo(id, 'confirmar', correo, 7 * DIA);
    await this.enviar(carta(correo, en ? 'Confirm your email' : 'Confirma tu correo', [
      en ? `Hi, ${nombre}:` : `Hola, ${nombre}:`,
      en ? 'Tap the button to confirm that this is your email. We will only use it to help you recover your password.' : 'Toca el botón para confirmar que este es tu correo. Solo lo usaremos para que puedas recuperar la contraseña.',
      [en ? 'Confirm my email' : 'Confirmar mi correo', url],
      en ? 'If you have not signed up to Secret Surf, ignore this message.' : 'Si no te has hecho usuario de Secret Surf, no hagas caso a este mensaje.']));
  }

  // Responde lo mismo exista o no la cuenta, para no decir a nadie quién es usuario.
  async olvidada(peticion, { quien, idioma }) {
    if (typeof quien !== 'string' || !quien.trim() || quien.length > 254) throw new Fallo(400, 'nombre');
    if (!await this.hayCorreo()) throw new Fallo(503, 'sinCorreo');
    this.limitar(peticion);
    const c = correoValido(quien), en = idioma === 'en';
    const l = this.sql.exec(`SELECT u.id, u.nombre, c.correo FROM correos c JOIN usuarios u ON u.id = c.usuario LEFT JOIN claves k ON k.usuario = u.id
      WHERE k.login = ? OR c.correo = ? ORDER BY c.confirmado DESC, u.creado DESC LIMIT 5`, quien.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().toLowerCase(), c || '').toArray();
    const mandar = async () => {
      const para = l[0].correo, botones = [];
      for (const x of l.filter(x => x.correo.toLowerCase() === para.toLowerCase())) botones.push([(en ? 'New password for ' : 'Contraseña nueva para ') + x.nombre, await this.enlaceNuevo(x.id, 'clave', para, 3600000)]);
      await this.enviar(carta(para, en ? 'Recover your password' : 'Recupera tu contraseña', [
        en ? 'Tap the button to set a new password. The link works for one hour and only once.' : 'Toca el botón para poner una contraseña nueva. El enlace vale durante una hora y una sola vez.',
        ...botones,
        en ? 'If you did not ask for it, ignore this message: your password has not changed.' : 'Si no lo has pedido, no hagas caso a este mensaje: tu contraseña no ha cambiado.']));
    };
    if (l.length) this.ctx.waitUntil(mandar().catch(e => console.error(e)));
    return responder({});
  }

  async nueva(peticion, { usuario, clave, playas, correo, idioma }) {
    const l = lista(playas), n = nombreLimpio(usuario);
    claveValida(clave);
    const c0 = correoValido(correo);
    // Obligatorio en cuanto se pueden enviar correos.
    if (!c0 && (correo || await this.hayCorreo())) throw new Fallo(400, 'correo');
    this.limitar(peticion);
    const id = alAzar(16), s = await this.sesionNueva(), codigo = codigoNuevo(), h = await huellaCodigo(codigo), c = await this.huellaClave(clave);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO usuarios VALUES (?, ?, ?, ?, ?)', id, n, JSON.stringify(l), Date.now(), h);
      this.guardarClave(id, n, c);
      this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, id, s.caduca);
    });
    if (!c0) return responder({ ...this.usuario(id), codigo }, 200, s.cookies);
    // Con correo no hace falta enseñar el código. Si el envío falla, la ficha deja repetirlo.
    this.sql.exec('INSERT INTO correos VALUES (?, ?, 0)', id, c0);
    this.ctx.waitUntil(this.ponerCorreo(id, c0, idioma).catch(e => console.error(e)));
    return responder(this.usuario(id), 200, s.cookies);
  }

  async conClave(peticion, { usuario, clave, playas }) {
    const l = lista(playas), login = nombreLimpio(usuario).toLowerCase();
    claveValida(clave);
    this.limitar(peticion);
    this.limitar(peticion, 'usuario ' + login, MAX_POR_USUARIO);
    const k = this.una('SELECT * FROM claves WHERE login = ?', login), c = await this.huellaClave(clave, k?.sal), s = await this.sesionNueva();
    if (!k || !iguales(k.huella, c.huella)) throw new Fallo(403, 'claveMala');
    this.intentos.delete('usuario ' + login);
    this.sql.exec('DELETE FROM sesiones WHERE caduca < ?', Date.now());
    this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, k.usuario, s.caduca);
    this.aplicar(k.usuario, l, []);
    return responder(this.usuario(k.usuario), 200, s.cookies);
  }

  // Vale el código o el enlace del correo. Solo con eso dice de quién es. Con contraseña nueva, la cambia: el código se gasta y lo anterior deja de valer, por si lo tiene otra persona.
  async recuperar(peticion, { codigo, enlace, usuario, clave, playas }) {
    this.limitar(peticion);
    const e = enlace !== undefined && await this.verEnlace(enlace, 'clave');
    const x = e ? this.una('SELECT id, nombre, codigo FROM usuarios WHERE id = ?', e.usuario) : this.una('SELECT id, nombre, codigo FROM usuarios WHERE codigo = ?', await huellaCodigo(codigo));
    if (!x) throw new Fallo(404, e ? 'enlace' : 'codigo');
    const viejo = x.codigo;
    if (clave === undefined) return responder({ nombre: x.nombre });
    const l = lista(playas), n = nombreLimpio(usuario), c = await this.huellaClave(claveValida(clave)), s = await this.sesionNueva(), otro = codigoNuevo(), h = await huellaCodigo(otro);
    this.ctx.storage.transactionSync(() => {
      if (!this.una('UPDATE usuarios SET codigo = ? WHERE id = ? AND codigo = ? RETURNING id', h, x.id, viejo)) throw new Fallo(404, 'codigo');
      if (e) {
        if (!this.una('DELETE FROM enlaces WHERE id = ? RETURNING id', e.id)) throw new Fallo(404, 'enlace');
        this.sql.exec('UPDATE correos SET confirmado = 1 WHERE usuario = ? AND correo = ?', x.id, e.correo);
      }
      for (const t of ['llaves', 'sesiones', 'enlaces']) this.sql.exec(`DELETE FROM ${t} WHERE usuario = ?`, x.id);
      this.guardarClave(x.id, n, c);
      this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, x.id, s.caduca);
      this.aplicar(x.id, l, []);
    });
    return responder({ ...this.usuario(x.id), ...(e ? {} : { codigo: otro }) }, 200, s.cookies);
  }

  // Con nombre, para hacerse usuario; con código, para recuperar la cuenta con una llave nueva; sin nada, para entrar.
  async reto(peticion, u, { nombre, codigo }) {
    this.limitar(peticion);
    const ahora = Date.now();

    let opciones, id = null, limpio = null, h = null;
    if (codigo !== undefined) {
      h = await huellaCodigo(codigo);
      const x = this.una('SELECT id, nombre FROM usuarios WHERE codigo = ?', h);
      if (!x) throw new Fallo(404, 'codigo');
      id = x.id; limpio = x.nombre;
    } else if (nombre !== undefined) {
      limpio = String(nombre).replace(/[\p{C}\s]+/gu, ' ').trim();
      if (!limpio || [...limpio].length > 30) throw new Fallo(400, 'nombre');
      id = alAzar(16);
    }
    if (id) {
      opciones = await generateRegistrationOptions({
        rpName: 'Secret Surf', rpID: u.hostname, userID: deB64(id), userName: limpio, userDisplayName: limpio, attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' }
      });
    } else opciones = await generateAuthenticationOptions({ rpID: u.hostname, userVerification: 'preferred' });
    this.sql.exec('DELETE FROM retos WHERE caduca < ?', ahora);
    this.sql.exec('INSERT INTO retos VALUES (?, ?, ?, ?, ?)', opciones.challenge, id, limpio, ahora + RETO, h);
    return responder(opciones);
  }

  // Cada reto vale una sola vez.
  gastarReto(credencial, alta) {
    let r;
    try { r = JSON.parse(new TextDecoder().decode(deB64(credencial.response.clientDataJSON))).challenge; } catch { throw new Fallo(400, 'credencial'); }
    const x = typeof r === 'string' && this.una('DELETE FROM retos WHERE id = ? RETURNING *', r);
    if (!x || x.caduca < Date.now() || !!x.usuario !== alta) throw new Fallo(400, 'reto');
    return x;
  }

  async alta(u, { credencial, playas }) {
    const l = lista(playas), reto = this.gastarReto(credencial, true);
    let v;
    try {
      v = await verifyRegistrationResponse({ response: credencial, expectedChallenge: reto.id, expectedOrigin: u.origin, expectedRPID: u.hostname, requireUserVerification: false });
    } catch { throw new Fallo(400, 'credencial'); }
    if (!v.verified) throw new Fallo(400, 'credencial');
    const c = v.registrationInfo.credential, s = await this.sesionNueva(), codigo = codigoNuevo(), h = await huellaCodigo(codigo);
    this.ctx.storage.transactionSync(() => {
      if (this.una('SELECT 1 FROM llaves WHERE id = ?', c.id)) throw new Fallo(409, 'credencial');
      if (reto.codigo) {
        // Recuperar: el código se gasta, y las llaves y sesiones anteriores dejan de valer por si el móvil perdido lo tiene otra persona.
        if (!this.una('UPDATE usuarios SET codigo = ? WHERE id = ? AND codigo = ? RETURNING id', h, reto.usuario, reto.codigo)) throw new Fallo(404, 'codigo');
        for (const t of ['llaves', 'sesiones']) this.sql.exec(`DELETE FROM ${t} WHERE usuario = ?`, reto.usuario);
        this.aplicar(reto.usuario, l, []);
      } else this.sql.exec('INSERT INTO usuarios VALUES (?, ?, ?, ?, ?)', reto.usuario, reto.nombre, JSON.stringify(l), Date.now(), h);
      this.sql.exec('INSERT INTO llaves VALUES (?, ?, ?, ?)', c.id, reto.usuario, b64(c.publicKey), c.counter);
      this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, reto.usuario, s.caduca);
    });
    return responder({ ...this.usuario(reto.usuario), codigo }, 200, s.cookies);
  }

  // Las playas que hubiera en el aparato se suman a las de la cuenta.
  async entrar(u, { credencial, playas }) {
    const l = lista(playas), reto = this.gastarReto(credencial, false);
    const k = typeof credencial.id === 'string' && this.una('SELECT * FROM llaves WHERE id = ?', credencial.id);
    if (!k) throw new Fallo(404, 'desconocido');
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: credencial, expectedChallenge: reto.id, expectedOrigin: u.origin, expectedRPID: u.hostname, requireUserVerification: false,
        credential: { id: k.id, publicKey: deB64(k.publica), counter: k.contador }
      });
    } catch { throw new Fallo(400, 'credencial'); }
    if (!v.verified) throw new Fallo(400, 'credencial');
    const s = await this.sesionNueva();
    if (!this.usuario(k.usuario)) throw new Fallo(404, 'desconocido');
    this.sql.exec('UPDATE llaves SET contador = ? WHERE id = ?', v.authenticationInfo.newCounter, k.id);
    this.sql.exec('DELETE FROM sesiones WHERE caduca < ?', Date.now());
    this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, k.usuario, s.caduca);
    this.aplicar(k.usuario, l, []);
    return responder(this.usuario(k.usuario), 200, s.cookies);
  }

  async sesionNueva() {
    const secreto = alAzar(32);
    return { id: await huella(secreto), caduca: Date.now() + SESION, cookies: galletas(secreto, SESION / 1000) };
  }
  async quien(cookie) {
    const s = await this.sesion(cookie);
    return s && { id: s.usuario, nombre: this.usuario(s.usuario).nombre };
  }
  async sesion(cookie) {
    const secreto = (cookie || '').match(/(?:^|;\s*)__Host-sesion=([\w-]+)/)?.[1];
    if (!secreto) return null;
    const id = await huella(secreto), s = this.una('SELECT * FROM sesiones WHERE id = ? AND caduca > ?', id, Date.now());
    if (!s) return null;
    // Quien la usa no tiene que volver a entrar cada año.
    if (s.caduca - Date.now() < SESION - 30 * DIA) {
      this.sql.exec('UPDATE sesiones SET caduca = ? WHERE id = ?', Date.now() + SESION, id);
      s.cookies = galletas(secreto, SESION / 1000);
    }
    return s;
  }

  // Llegan solo los cambios, no la lista entera: así dos aparatos no se pisan.
  aplicar(usuario, mas, menos) {
    const antes = this.usuario(usuario).playas, m = new Map(antes.map(p => [clave(p), p]));
    menos.forEach(c => m.delete(c));
    mas.forEach(p => { if (!m.has(clave(p))) m.set(clave(p), p); });
    const l = [...m.values()].slice(0, MAX_PLAYAS);
    if (JSON.stringify(l) !== JSON.stringify(antes)) this.sql.exec('UPDATE usuarios SET playas = ? WHERE id = ?', JSON.stringify(l), usuario);
  }
  cambiar(s, { mas = [], menos = [] }) {
    if (!Array.isArray(menos) || menos.length > MAX_PLAYAS * 2) throw new Fallo(400, 'playas');
    this.aplicar(s.usuario, lista(mas), menos);
    return responder(this.usuario(s.usuario), 200, s.cookies);
  }
}

// Los datos se guardan en la Unión Europea. Al probar en local no existe esa opción.
function almacen(peticion, ctx) {
  const todas = new URL(peticion.url).hostname === 'localhost' ? ctx.exports.Cuentas : ctx.exports.Cuentas.jurisdiction('eu');
  return todas.getByName('todas');
}

export async function cuentas(peticion, entorno, ctx) {
  // Solo hay usuarios en la dirección definitiva, secret-surf.pages.dev. Las de workers.dev mandan allí (public/cuenta.js).
  const u = new URL(peticion.url), que = `${peticion.method} ${u.pathname.slice('/api/cuenta'.length)}`;
  if (/^(web|secret)-surf\.secretmediterraneo\.workers\.dev$/.test(u.hostname)) return new Response('Aquí no', { status: 404 });
  if (!['GET /spots', 'POST /spots', 'DELETE '].includes(que)) return almacen(peticion, ctx).fetch(peticion);

  // Los secret spots que ha mandado cada usuario están en otro almacén (almacen.js).
  if (que !== 'GET /spots' && peticion.headers.get('origin') !== u.origin) return responder({ error: 'origen' }, 403);
  const yo = await usuarioDe(peticion, ctx);
  if (!yo) return responder({ error: 'sesion' }, 401, galletas('', 0));
  const db = almacenSpots(entorno, u.hostname);
  if (que === 'DELETE ') {
    // Primero los spots: si algo falla, la cuenta sigue ahí y se puede repetir.
    await db.olvidarUsuario(yo.id);
    return almacen(peticion, ctx).fetch(peticion);
  }
  if (que === 'POST /spots') {
    const { borrar } = await peticion.json().catch(() => null) || {};
    if (typeof borrar !== 'string') return responder({ error: 'datos' }, 400);
    await db.borrar(borrar, yo.id);
  }
  return responder((await db.deUsuario(yo.id)).map(({ id, nombre, lat, lon, notas, publicado }) => ({ id, nombre, lat, lon, notas, publicado: !!publicado })));
}

// Quién hace la petición: { id, nombre }, o null si no ha entrado.
export async function usuarioDe(peticion, ctx) {
  const cookie = peticion.headers.get('cookie');
  return cookie?.includes('__Host-sesion=') ? await almacen(peticion, ctx).quien(cookie) : null;
}
