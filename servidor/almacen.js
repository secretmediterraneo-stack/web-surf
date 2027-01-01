// Almacén de los secret spots y de las opiniones de cada spot: un Durable Object con SQLite, gratis y sin nada que crear en el panel de Cloudflare.
import { DurableObject } from 'cloudflare:workers';

const CAMPOS = 'id, creado, nombre, lat, lon, mira, notas, permiso, publicado';

export class Almacen extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS spots (
      id TEXT PRIMARY KEY, creado INTEGER NOT NULL, nombre TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, mira INTEGER NOT NULL,
      notas TEXT NOT NULL, permiso INTEGER NOT NULL, publicado INTEGER NOT NULL DEFAULT 0, usuario TEXT);
      CREATE INDEX IF NOT EXISTS spots_usuario ON spots (usuario);
      CREATE TABLE IF NOT EXISTS opiniones (spot TEXT NOT NULL, quien TEXT NOT NULL, gente INTEGER, local INTEGER, fecha INTEGER NOT NULL, PRIMARY KEY (spot, quien)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS opiniones_fecha ON opiniones (fecha);`);
    // La marea llegó después: el almacén publicado no tenía esa columna.
    if (!this.sql.exec('PRAGMA table_info(opiniones)').toArray().some(x => x.name === 'marea')) this.sql.exec('ALTER TABLE opiniones ADD COLUMN marea INTEGER');
    // Envíos recientes por conexión, solo en memoria: la IP no se guarda.
    this.recientes = new Map(); this.votos = new Map();
  }

  // Devuelve el id, o null si hay demasiados envíos.
  enviar(s, usuario, ip) {
    const ya = Date.now();
    for (const [k, v] of this.recientes) if (ya - v.at(-1) > 600000) this.recientes.delete(k);
    const suyos = (this.recientes.get(ip) || []).filter(x => ya - x < 600000);
    if (suyos.length >= 5) return null;
    if (this.sql.exec('SELECT COUNT(*) AS n FROM spots WHERE creado > ?', ya - 86400000).one().n >= 200) return null;
    this.recientes.set(ip, [...suyos, ya]);
    const id = crypto.randomUUID();
    this.sql.exec('INSERT INTO spots (id, creado, nombre, lat, lon, mira, notas, permiso, usuario) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, ya, s.nombre, s.lat, s.lon, s.mira, s.notas, s.permiso ? 1 : 0, usuario);
    return id;
  }

  // Para la página de revisar.
  todos() { return this.sql.exec(`SELECT ${CAMPOS} FROM spots ORDER BY creado DESC LIMIT 1000`).toArray(); }
  // Solo se publica lo que su autor ha dejado publicar.
  publicar(id, si) { this.sql.exec('UPDATE spots SET publicado = ? WHERE id = ? AND permiso = 1', si ? 1 : 0, id); }
  quitar(id) { this.sql.exec('DELETE FROM spots WHERE id = ?', id); }
  publicados() { return this.sql.exec('SELECT nombre, lat, lon, mira FROM spots WHERE publicado = 1 ORDER BY nombre LIMIT 2000').toArray().map(s => [s.nombre, s.lat, s.lon, s.mira]); }

  // Cuántos han dicho cada cosa: [[poca, normal, petado], [buen rollo, localismo], [baja, media, alta, todas]].
  opiniones(spot) {
    const r = [[0, 0, 0], [0, 0], [0, 0, 0, 0]];
    for (const x of this.sql.exec('SELECT gente, local, marea FROM opiniones WHERE spot = ?', spot)) [x.gente, x.local, x.marea].forEach((v, k) => { if (v != null) r[k][v]++; });
    return r;
  }
  // Devuelve el recuento nuevo, o null si hay demasiados envíos. Si no dice nada, la opinión se borra. Una web antigua no manda la marea: se deja la que hubiera.
  opinar(spot, quien, gente, local, ip, marea) {
    const ya = Date.now();
    for (const [k, v] of this.votos) if (ya - v.at(-1) > 600000) this.votos.delete(k);
    const suyos = (this.votos.get(ip) || []).filter(x => ya - x < 600000);
    if (suyos.length >= 40) return null;
    if (this.sql.exec('SELECT COUNT(*) AS n FROM opiniones WHERE fecha > ?', ya - 86400000).one().n >= 3000) return null;
    this.votos.set(ip, [...suyos, ya]);
    if (marea === undefined) marea = this.sql.exec('SELECT marea FROM opiniones WHERE spot = ? AND quien = ?', spot, quien).toArray()[0]?.marea ?? null;
    if (gente == null && local == null && marea == null) this.sql.exec('DELETE FROM opiniones WHERE spot = ? AND quien = ?', spot, quien);
    else this.sql.exec('INSERT OR REPLACE INTO opiniones (spot, quien, gente, local, marea, fecha) VALUES (?, ?, ?, ?, ?, ?)', spot, quien, gente, local, marea, ya);
    return this.opiniones(spot);
  }

  // Para pasar lo de la dirección antigua al almacén común (unir, en spots.js). Aquí no se borra nada.
  porCopiar() {
    if (this.ctx.storage.kv.get('copiado')) return null;
    return { spots: this.sql.exec('SELECT * FROM spots').toArray(), opiniones: this.sql.exec('SELECT * FROM opiniones').toArray() };
  }
  yaCopiado() { this.ctx.storage.kv.put('copiado', true); }
  recibir({ spots, opiniones }) {
    for (const s of spots) this.sql.exec('INSERT OR IGNORE INTO spots (id, creado, nombre, lat, lon, mira, notas, permiso, publicado, usuario) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      s.id, s.creado, s.nombre, s.lat, s.lon, s.mira, s.notas, s.permiso, s.publicado, s.usuario);
    for (const o of opiniones) this.sql.exec('INSERT OR IGNORE INTO opiniones (spot, quien, gente, local, marea, fecha) VALUES (?, ?, ?, ?, ?, ?)', o.spot, o.quien, o.gente, o.local, o.marea ?? null, o.fecha);
  }

  // Para las cuentas de usuario.
  deUsuario(usuario) { return this.sql.exec(`SELECT ${CAMPOS} FROM spots WHERE usuario = ? ORDER BY creado DESC`, usuario).toArray(); }
  borrar(id, usuario) { this.sql.exec('DELETE FROM spots WHERE id = ? AND usuario = ?', id, usuario); }
  olvidarUsuario(usuario) { this.sql.exec('DELETE FROM spots WHERE usuario = ?', usuario); }
}
