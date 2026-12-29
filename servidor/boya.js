// La boya de ICATMAR no deja que la lea directamente otra web (contesta 403), así que la pide el servidor.
const BOYAS = ['BUOY_CDCR_WAVE', 'BUOY_TORD_WAVE', 'BUOY_TARR_WAVE', 'BUOY_TORT_WAVE'];
export async function boya(peticion) {
  const id = new URL(peticion.url).searchParams.get('id');
  if (!BOYAS.includes(id)) return new Response('Boya desconocida', { status: 400 });
  let r, texto;
  try {
    // Diez minutos de caché en Cloudflare, para no pedir de más a ICATMAR. Los errores no se guardan.
    r = await fetch(`https://hebe.icm.csic.es/erddap/tabledap/${id}.json?time%2CVHM0_WAVE%2CVTPK_WAVE%2CVMDR_WAVE&time%3E%3Dnow-3hours`,
      { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 600, '300-599': 0 } }, signal: AbortSignal.timeout(10000) });
    texto = await r.text();
  } catch { return new Response('Sin datos', { status: 502 }); }
  if (!r.ok) return new Response(`Sin datos (ICATMAR ${r.status})`, { status: 502 });
  return new Response(texto, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } });
}
