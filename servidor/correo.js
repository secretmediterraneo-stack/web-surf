// Correos de las cuentas: confirmar la dirección y cambiar la contraseña. Salen del Gmail de Secret Surf por SMTP, gratis (unos 500 al día).
// Hace falta el secreto CORREO_CLAVE, una contraseña de aplicación de Google, en el Worker secret-surf. Nunca en el repositorio.
import { connect } from 'cloudflare:sockets';

const DESDE = 'secretmediterraneo@gmail.com', ESPERA = 20000;
const aB64 = s => { const b = new TextEncoder().encode(s); let x = ''; for (const c of b) x += String.fromCharCode(c); return btoa(x); };
const lineas = s => aB64(s).replace(/(.{76})(?=.)/g, '$1\r\n');

// Una dirección, sin nada que pueda colarse en las cabeceras del correo.
export function correoValido(x) {
  const s = String(x ?? '').trim();
  return s.length <= 254 && /^[\w.!#$%&'*+/=?^`{|}~-]{1,64}@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(s) ? s : null;
}

// Abre la conexión, entra con la cuenta y llama a f con una función que manda una orden y comprueba la respuesta.
async function sesion(entorno, f) {
  // CORREO_HOST solo se usa para probar en local, con un servidor de mentira.
  const [hostname, port] = (entorno.CORREO_HOST || 'smtp.gmail.com:465').split(':');
  const s = connect({ hostname, port: +port }, { secureTransport: entorno.CORREO_HOST ? 'off' : 'on', allowHalfOpen: false });
  const lee = s.readable.getReader(), escribe = s.writable.getWriter(), txt = new TextDecoder();
  let resto = '', reloj;
  const respuesta = async () => {
    for (;;) {
      const m = resto.match(/^(?:\d{3}-.*\r?\n)*(\d{3}) .*\r?\n/);
      if (m) { resto = resto.slice(m[0].length); return +m[1]; }
      const { value, done } = await lee.read();
      if (done) throw new Error('smtp: conexión cerrada');
      resto += txt.decode(value, { stream: true });
    }
  };
  const orden = async (x, espera, que) => {
    if (x != null) await escribe.write(new TextEncoder().encode(x + '\r\n'));
    const c = await respuesta();
    if (c !== espera) throw Object.assign(new Error(`smtp: ${que} ${c}`), { codigo: c });
  };
  try {
    await Promise.race([new Promise((_, no) => { reloj = setTimeout(() => no(new Error('smtp: sin respuesta')), ESPERA); }), (async () => {
      await orden(null, 220, 'saludo');
      await orden('EHLO secret-surf.pages.dev', 250, 'ehlo');
      await orden('AUTH PLAIN ' + aB64(`\0${DESDE}\0${entorno.CORREO_CLAVE.replace(/\s/g, '')}`), 235, 'entrar');
      await f(orden);
      await orden('QUIT', 221, 'salir').catch(() => {}); // el correo ya está aceptado
    })()]);
  } finally { clearTimeout(reloj); await s.close().catch(() => {}); }
}

// Comprueba la contraseña sin mandar nada.
export const probarCorreo = entorno => sesion(entorno, async () => {});

export function enviarCorreo(entorno, { para, asunto, texto, html }) {
  const raya = crypto.randomUUID(), parte = (tipo, x) => `--${raya}\r\nContent-Type: ${tipo}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lineas(x)}\r\n`;
  const mensaje = [`From: Secret Surf <${DESDE}>`, `To: <${para}>`, `Subject: =?UTF-8?B?${aB64(asunto)}?=`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@secret-surf.pages.dev>`, 'Auto-Submitted: auto-generated', 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${raya}"`, '',
    parte('text/plain', texto) + parte('text/html', html) + `--${raya}--`].join('\r\n');
  return sesion(entorno, async orden => {
    await orden(`MAIL FROM:<${DESDE}>`, 250, 'de');
    await orden(`RCPT TO:<${para}>`, 250, 'para');
    await orden('DATA', 354, 'datos');
    await orden(mensaje + '\r\n.', 250, 'mensaje');
  });
}
