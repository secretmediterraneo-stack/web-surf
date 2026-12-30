// Almacén de los secret spots: un Durable Object con SQLite, gratis y sin nada que crear en el panel de Cloudflare.
import { DurableObject } from 'cloudflare:workers';

const CAMPOS = 'id, creado, nombre, lat, lon, mira, notas, permiso, publicado';

export class Almacen extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS spots (
      id TEXT PRIMARY KEY, creado INTEGER NOT NULL, nombre TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, mira INTEGER NOT NULL,
      notas TEXT NOT NULL, permiso INTEGER NOT NULL, publicado INTEGER NOT NULL DEFAULT 0, usuario TEXT);
      CREATE INDEX IF NOT EXISTS spots_usuario ON spots (usuario);`);
    // Envíos recientes por conexión, solo en memoria: la IP no se guarda.
    this.recientes = new Map();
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

  // Para las cuentas de usuario.
  deUsuario(usuario) { return this.sql.exec(`SELECT ${CAMPOS} FROM spots WHERE usuario = ? ORDER BY creado DESC`, usuario).toArray(); }
  borrar(id, usuario) { this.sql.exec('DELETE FROM spots WHERE id = ? AND usuario = ?', id, usuario); }
  olvidarUsuario(usuario) { this.sql.exec('DELETE FROM spots WHERE usuario = ?', usuario); }
}
