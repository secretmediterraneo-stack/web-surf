// Lo que no es un archivo de public/ (boyas, opiniones, spots, páginas de playas) lo responde el proyecto secret-surf de Workers.
// La marca corta el bucle si alguna vez el enlace apuntara a este mismo proyecto.
export default {
  fetch(peticion, entorno) {
    if (!entorno.SERVIDOR) return new Response('No disponible en las pruebas', { status: 503 });
    if (peticion.headers.has('x-desde-pages')) return new Response('Bucle', { status: 508 });
    const p = new Request(peticion);
    p.headers.set('x-desde-pages', '1');
    return entorno.SERVIDOR.fetch(p);
  }
};
