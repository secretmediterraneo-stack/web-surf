// Prepara pages/web para Cloudflare Pages: copia public/ y añade el servidor mínimo que pasa lo demás a Workers.
import { cpSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const aqui = x => new URL(x, import.meta.url);
rmSync(aqui('web'), { recursive: true, force: true });
cpSync(aqui('../public'), aqui('web'), { recursive: true });
cpSync(aqui('servidor.js'), aqui('web/_worker.js'));
// Lo que está en public/ se sirve directamente: así es gratis y sin límite. El resto pasa por el servidor.
const archivos = readdirSync(aqui('../public'), { withFileTypes: true }).map(f => `/${f.name}${f.isDirectory() ? '/*' : ''}`);
writeFileSync(aqui('web/_routes.json'), JSON.stringify({ version: 1, include: ['/*'], exclude: ['/', ...archivos] }));
