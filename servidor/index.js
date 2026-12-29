import { boya } from './boya.js';

// Los archivos de public/ los sirve Cloudflare directamente. Aquí solo llega lo demás.
export default {
  fetch(peticion) {
    if (new URL(peticion.url).pathname === '/api/boya') return boya(peticion);
    return new Response('No encontrado', { status: 404 });
  }
};
