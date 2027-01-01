// Usuarios de la web: nombre, contraseña y playas favoritas. Sin correo: la cuenta se recupera con un código.
// La contraseña no llega aquí: el navegador manda el resultado de PBKDF2 (600.000 vueltas, public/cuenta.js) y se guarda su huella con sal.
// Las cuentas creadas con llave de acceso (passkey) siguen valiendo; pueden ponerse contraseña con la sesión abierta o con su código.
// Todo vive en un Durable Object con SQLite, que Cloudflare crea solo al publicar. Incluido en el plan gratis.
import { DurableObject } from 'cloudflare:workers';
import { almacen as almacenSpots } from './spots.js';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';

const DIA = 86400000, SESION = 365 * DIA, RETO = 10 * 60000, MAX_PLAYAS = 100, MAX_INTENTOS = 60, MAX_POR_USUARIO = 20;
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

export class Cuentas extends DurableObject {
  intentos = new Map(); // por IP y solo en memoria: nunca se guarda

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, playas TEXT NOT NULL, creado INTEGER NOT NULL, codigo TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS usuarios_codigo ON usuarios (codigo);
      CREATE TABLE IF NOT EXISTS claves (usuario TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, sal TEXT NOT NULL, huella TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS llaves (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, publica TEXT NOT NULL, contador INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS llaves_usuario ON llaves (usuario);
      CREATE TABLE IF NOT EXISTS sesiones (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, caduca INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sesiones_usuario ON sesiones (usuario);
      CREATE INDEX IF NOT EXISTS sesiones_caduca ON sesiones (caduca);
      CREATE TABLE IF NOT EXISTS retos (id TEXT PRIMARY KEY, usuario TEXT, nombre TEXT, caduca INTEGER NOT NULL, codigo TEXT);
      CREATE INDEX IF NOT EXISTS retos_caduca ON retos (caduca);`);
  }

  una(q, ...v) { return this.sql.exec(q, ...v).toArray()[0]; }
  usuario(id) { const u = this.una('SELECT nombre, playas FROM usuarios WHERE id = ?', id); return u && { nombre: u.nombre, playas: JSON.parse(u.playas), conClave: !!this.una('SELECT 1 FROM claves WHERE usuario = ?', id) }; }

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
    if (que === 'DELETE ') {
      this.ctx.storage.transactionSync(() => {
        for (const t of ['llaves', 'claves', 'sesiones']) this.sql.exec(`DELETE FROM ${t} WHERE usuario = ?`, s.usuario);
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

  async nueva(peticion, { usuario, clave, playas }) {
    const l = lista(playas), n = nombreLimpio(usuario);
    claveValida(clave);
    this.limitar(peticion);
    const id = alAzar(16), s = await this.sesionNueva(), codigo = codigoNuevo(), h = await huellaCodigo(codigo), c = await this.huellaClave(clave);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO usuarios VALUES (?, ?, ?, ?, ?)', id, n, JSON.stringify(l), Date.now(), h);
      this.guardarClave(id, n, c);
      this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, id, s.caduca);
    });
    return responder({ ...this.usuario(id), codigo }, 200, s.cookies);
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

  // Solo con el código dice de quién es. Con contraseña nueva, la cambia: el código se gasta y lo anterior deja de valer, por si lo tiene otra persona.
  async recuperar(peticion, { codigo, usuario, clave, playas }) {
    this.limitar(peticion);
    const viejo = await huellaCodigo(codigo), x = this.una('SELECT id, nombre FROM usuarios WHERE codigo = ?', viejo);
    if (!x) throw new Fallo(404, 'codigo');
    if (clave === undefined) return responder({ nombre: x.nombre });
    const l = lista(playas), n = nombreLimpio(usuario), c = await this.huellaClave(claveValida(clave)), s = await this.sesionNueva(), otro = codigoNuevo(), h = await huellaCodigo(otro);
    this.ctx.storage.transactionSync(() => {
      if (!this.una('UPDATE usuarios SET codigo = ? WHERE id = ? AND codigo = ? RETURNING id', h, x.id, viejo)) throw new Fallo(404, 'codigo');
      for (const t of ['llaves', 'sesiones']) this.sql.exec(`DELETE FROM ${t} WHERE usuario = ?`, x.id);
      this.guardarClave(x.id, n, c);
      this.sql.exec('INSERT INTO sesiones VALUES (?, ?, ?)', s.id, x.id, s.caduca);
      this.aplicar(x.id, l, []);
    });
    return responder({ ...this.usuario(x.id), codigo: otro }, 200, s.cookies);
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
