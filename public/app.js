{
const $ = id => document.getElementById(id);
const M = Motor, en = M.en;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const leer = (k, x) => { try { const v = localStorage.getItem('mar.' + k); return v ? JSON.parse(v) : x; } catch { return x; } };
const poner = (k, v) => { try { localStorage.setItem('mar.' + k, JSON.stringify(v)); } catch { /* sin espacio o bloqueado: sigue sin guardar */ } };

// La vista previa trae una copia fija de los datos (muestra.js); la web publicada no.
const muestra = window.MUESTRA || null;
const clave = p => p[1].toFixed(3) + ',' + p[2].toFixed(3);

// Páginas de una playa (/playas/malvarrosa): el servidor dice cuál es. Están en español salvo que se haya elegido inglés.
let pagina = window.PAGINA || null;
let idioma = leer('idioma', pagina ? 0 : (navigator.language || 'es').toLowerCase().startsWith('es') ? 0 : 1);
let pies = leer('pies', false);
let media = leer('media', true); // combinar los modelos de olas; false = previsión normal de Open-Meteo
let pico = leer('pico', null);
let fav = leer('fav', []);
let crudo = null, d = null, dia = 0, sel = null, turno = 0, quiero = null, cargando = false, zonas = null, enlaces = null, visto = null;
if (muestra) {
  fav = Object.values(muestra.playas).map(x => x.pico);
  if (!pico || !muestra.playas[clave(pico)]) pico = fav[0];
}
if (pagina) { pico = pagina.pico; poner('pico', pico); }
if (!pico) pico = ['La Malva-rosa', 39.475, -0.323, 95];

const t = k => TEXTOS[k][idioma];
const doce = () => idioma === 1 && !!new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions().hour12;
const num = (v, dec) => v == null ? '–' : (idioma ? Number(v).toFixed(dec) : Number(v).toFixed(dec).replace('.', ','));
const ola = h => h == null ? '–' : pies ? num(h * 3.281, h * 3.281 < 9.95 ? 1 : 0) : num(h, 1);
const uOla = () => pies ? 'ft' : 'm';
const vel = v => num(v == null ? null : pies ? v / 1.609 : v, 0);
const uVel = () => pies ? 'mph' : 'km/h';
const grados = c => c == null ? '–' : num(pies ? c * 1.8 + 32 : c, 0) + '°';
const rumbo = g => g == null ? '' : t('rumbos')[Math.floor((g + 22.5) / 45) % 8];
const hora = k => { k = ((k % 24) + 24) % 24; return doce() ? (k % 12 || 12) + (k < 12 ? 'am' : 'pm') : k + 'h'; };
const local = s => new Date((s + d.mar.o) * 1000);
const reloj = s => { const x = local(s), h = x.getUTCHours(), m = String(x.getUTCMinutes()).padStart(2, '0'); return doce() ? `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}` : `${h}:${m}`; };
// Hacia dónde va la ola o el viento: el dato dice de dónde viene.
const flecha = g => g == null ? '' : `<svg class="fl" viewBox="-10 -10 20 20" aria-hidden="true"><path transform="rotate(${(+g + 180) % 360})" d="M0-9L6.500 7 0 3.500-6.500 7z"/></svg>`;
const fuerzaEn = i => M.fuerza(d, i);
// A partir de 100, de diez en diez: más detalle sería fingir precisión.
const numF = f => num(f != null && f >= 100 ? Math.round(f / 10) * 10 : f, 0);
// Cuatro rayas, tantas llenas como fuerza tenga la ola.
const rayasF = f => `<span class="rayas" aria-hidden="true">${[0, 1, 2, 3].map(k => `<i${k <= M.nivelFuerza(f) ? ' class="si"' : ''}></i>`).join('')}</span>`;
const estrellas = (x, i) => {
  const [n, sin] = M.estrellas(x, i);
  return `<span class="est" role="img" aria-label="${n} ${t('estrellas')}">${[0, 1, 2, 3, 4].map(k => `<svg viewBox="0 0 24 24" aria-hidden="true"${k < n ? ' class="si"' : k < sin ? ' class="casi"' : ''}><path d="M12 2l3 6.600 7.100.900-5.200 4.900 1.300 7.100-6.200-3.500-6.200 3.500 1.300-7.100L1.900 9.500 9 8.600z"/></svg>`).join('')}</span>`;
};
const colorV = s => `var(--v${s < 0 ? 9 : s})`;
const colorN = n => `var(--v${n >= 4.5 ? 0 : n >= 2.5 ? 1 : 2})`;

function ahoraS() {
  const n = Date.now() / 1000;
  return muestra && d && n > d.mar.t + (M.DIAS - 1) * 86400 ? d.ts : n;
}
const indiceAhora = () => M.indice(d.mar.t, d.mar.h.length, ahoraS());
const medianoche = () => Math.floor(indiceAhora() / 24) * 24;
const hayDia = k => en(d.mar.h, medianoche() + k * 24 + 12) != null;

function nombreDia(k, largo) {
  if (k === 0) return t('hoy');
  const x = local(d.mar.t + (medianoche() + k * 24 + 12) * 3600);
  const s = x.toLocaleDateString(idioma ? 'en' : 'es', { weekday: largo ? 'long' : 'short', timeZone: 'UTC' }).replace('.', '');
  return s[0].toUpperCase() + s.slice(1) + ' ' + x.getUTCDate();
}

// ---- Foto de la cabecera: según la luz y el tamaño de la ola de la hora elegida ----
let fondo = '';
function cualFondo(i) {
  if (!d) return 'atardecer';
  const base = Math.floor(i / 24) * 24, luz = M.horasLuz(d, base), k = i - base, h = en(d.mar.h, i) || 0;
  if (k < luz[0] || k > luz[1]) return 'noche';
  if (k <= luz[0] + 1) return 'amanecer';
  if (k >= luz[1] - 1) return 'atardecer';
  return h < 0.6 ? 'calma' : h < 1.5 ? 'ola' : 'tubo';
}
function escena(i) {
  if (!d && cargando) return; // enseguida se sabrá qué foto toca
  const url = `fondos/${cualFondo(i)}.webp`;
  if (url === fondo) return;
  fondo = url;
  const im = new Image();
  im.alt = ''; im.src = url;
  // Entra ya descargada, encima de la anterior. Sin conexión se queda la que hubiera.
  im.decode().then(() => {
    if (fondo !== url) return;
    const viejas = [...$('fondo').children];
    $('fondo').append(im);
    im.offsetWidth; im.className = 'ver';
    setTimeout(() => viejas.forEach(v => v.remove()), 900);
  }).catch(() => { if (fondo === url) fondo = ''; });
}

// Dial de rumbos: marcas en el borde, de donde vienen el viento y la ola; arco azul, el lado del mar.
function brujula(i, s) {
  const mira = d.pico[3], o = en(d.mar.d, i), v = d.viento ? en(d.viento.d, i) : null, r = t('rumbos');
  const giro = (g, x) => `<g transform="rotate(${g})">${x}</g>`;
  let rayas = '';
  for (let g = 0; g < 360; g += 10) if (g % 90) rayas += `<path transform="rotate(${g})" d="M0-55V${g % 30 ? -51 : -47}"/>`;
  const letra = (x, y, k) => `<text x="${x}" y="${y}">${r[k]}</text>`;
  return `<svg class="brujula" viewBox="-72 -72 144 144" aria-hidden="true"><circle r="61" fill="#edf2f5" stroke="#c3cfd6"/>
    ${mira >= 0 ? giro(mira, '<path d="M-61 0A61 61 0 0 1 61 0" fill="none" stroke="var(--mar)" stroke-width="5"/>') : ''}
    <g stroke="#526a76" stroke-width="1.500">${rayas}</g><g class="cardinal">${letra(0, -44, 0)}${letra(48, 5.5, 2)}${letra(0, 55, 4)}${letra(-48, 5.5, 6)}</g>
    ${v == null ? '' : giro(v, `<path d="M0 0L-13-57A58 58 0 0 1 13-57z" fill="${colorV(s)}" opacity=".35"/>`)}<circle r="30" fill="#fff" stroke="#c3cfd6"/>
    ${o == null ? '' : giro(o, '<path d="M-8-70H8L0-54z" fill="var(--tinta)" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/>')}
    ${v == null ? '' : giro(v, `<path d="M-9-71H9L0-52z" fill="${colorV(s)}" stroke="var(--tinta)" stroke-width="1.500"/>`)}
    <text class="lectura" y="8">${v == null ? '–' : Math.round(v) % 360 + '°'}</text></svg>`;
}
const claves = (i, s) => {
  const o = en(d.mar.d, i), v = d.viento ? en(d.viento.d, i) : null, g = x => x == null ? '–' : `${Math.round(x) % 360}° ${rumbo(x)}`;
  return `<p class="claves"><span><i style="--c:${colorV(s)}"></i>${t('viento')} <b>${g(v)}</b></span><span><i class="hueca"></i>${t('ola')} <b>${g(o)}</b></span>${d.pico[3] >= 0 ? `<span><i class="mar"></i>${t('mar')}</span>` : ''}</p>`;
};
// Diez segmentos, uno por punto.
const anillo = n => `<div class="anillo" style="--c:${colorN(n)}"><svg viewBox="-50 -50 100 100" aria-hidden="true">${Array.from({ length: 10 }, (_, k) => `<circle${k < Math.round(n) ? ' class="arco"' : ''} r="44" pathLength="100" stroke-dasharray="7.800 92.200" transform="rotate(${k * 36 - 86})"/>`).join('')}</svg><b>${n.toFixed(0)}</b><small>${t('nota')}</small></div>`;
const ICONOS = {
  marea: 'M2 9q2.500-3 5 0t5 0 5 0 5 0M2 15q2.500-3 5 0t5 0 5 0 5 0', agua: 'M12 3q6.500 8 6.500 12a6.500 6.500 0 0 1-13 0Q5.500 11 12 3z',
  traje: 'M9 3L4.500 6 3 14l2.500.500L7.500 10 7 21h4l1-7 1 7h4l-.500-11 2 4.500L21 14l-1.500-8L15 3q-3 2.500-6 0z', banador: 'M5 4h14l1.500 15H13l-1-8-1 8H3.500zM5 8h14',
  aire: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8', ocaso: 'M3 18h18M7 18a5 5 0 0 1 10 0M12 4v5M9.500 7l2.500 2.500L14.500 7M4 12l1.500 1M20 12l-1.500 1'
};
// Qué ponerse según el agua en °C, redondeada como se enseña: [desde, texto].
const ROPA = [[22, 'banador'], [17, 'n32'], [12, 'n43'], [8, 'n54'], [-9, 'n65']];
const ropa = c => {
  if (c == null) return '';
  const k = ROPA.find(x => Math.round(c) >= x[0])[1], [que, extra] = t(k);
  return `<p class="ropa">${icono(k === 'banador' ? 'banador' : 'traje')}<span>${t('ponte')}</span><b>${que}</b>${extra ? `<small>${extra}</small>` : ''}</p>`;
};
const icono = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[k]}"/></svg>`;

function pintarAhora() {
  const i = sel, m = d.mar, v = d.viento, base = Math.floor(i / 24) * 24, esAhora = i === indiceAhora();
  const n = M.nota(d, i), f = fuerzaEn(i), s = M.vientoEn(d, i), fin = M.horasLuz(d, base)[1];
  let hasta = i - base;
  while (hasta < fin && M.vientoEn(d, base + hasta + 1) === s) hasta++;
  const niv = en(m.n, i), sig = en(m.n, i + 1), ocaso = v ? en(v.p, base / 24) : null;
  const prox = M.extremos(m.n, i + 1, i + 15)[0];
  const sube = niv != null && sig != null ? (prox ? prox.s > 0 : sig >= niv) : null;
  const casilla = (k, rotulo, valor) => `<div>${icono(k)}<span>${rotulo}</span><b>${valor}</b></div>`;
  $('ahora').innerHTML = `<p class="cuando">${nombreDia(dia, true)}, ${esAhora ? t('ahora') + ' ' + reloj(ahoraS()) : hora(i - base)}</p>
  <div class="grande"><div class="alto">${ola(en(m.h, i))}<small>${uOla()}</small></div><div class="nota5">${anillo(n)}${estrellas(d, i)}</div></div>
  <div class="linea"><span>${num(en(m.p, i), 0)} s</span><span>${flecha(en(m.d, i))}${t('del')} ${rumbo(en(m.d, i))}</span>${f == null ? '' : `<span class="energia">${rayasF(f)}${numF(f)} kJ<small>${t('fuerzas')[M.nivelFuerza(f)]}</small></span>`}</div>`;
  $('detalle').innerHTML = `<div class="viento" style="--c:${colorV(s)}">${brujula(i, s)}<div>${s < 0 ? `<p>${t('sinViento')}</p>` : `<p class="fuerza">${vel(en(v.v, i))}<small> ${uVel()} ${rumbo(en(v.d, i))}</small></p><p class="cal">${t('vcal')[s]}</p><p>${[hasta < fin && hasta > i - base ? `${t('hasta')} ${hora(hasta)}` : '', en(v.r, i) != null ? `${t('rachas')} ${vel(en(v.r, i))}` : ''].filter(Boolean).join(' · ')}</p>`}</div>${claves(i, s)}</div>
  <div class="pie">${casilla('marea', sube == null ? t('marea') : t(sube ? 'mareaSube' : 'mareaBaja'), prox ? t(prox.s > 0 ? 'alta' : 'baja') + ' ' + hora(prox.i) : '–')}${casilla('agua', t('agua'), grados(en(m.a, i)))}${casilla('aire', t('aire'), grados(v && en(v.a, i)))}${casilla('ocaso', t('ocaso'), ocaso ? reloj(ocaso) : '–')}${ropa(en(m.a, i))}</div>`;
  escena(i);
}

function pintarDias() {
  let html = '', tope = 0.6;
  for (let i = medianoche(); i < medianoche() + M.DIAS * 24; i++) tope = Math.max(tope, en(d.mar.h, i) || 0);
  for (let k = 0; k < M.DIAS; k++) {
    if (!hayDia(k)) continue;
    const base = medianoche() + k * 24, mejor = M.mejorHora(d, base, k ? 0 : Math.min(indiceAhora() - base, M.horasLuz(d, base)[1])), n = M.nota(d, mejor), [a, b] = M.tramo(d, base);
    let minis = '';
    for (let x = a; x <= b; x++) minis += `<i style="--c:${colorV(M.vientoEn(d, base + x))};height:${Math.max(8, (en(d.mar.h, base + x) || 0) / tope * 100).toFixed(0)}%"></i>`;
    html += `<button data-i="${mejor}" data-k="${k}" aria-pressed="${k === dia}"><span>${nombreDia(k)}</span><span class="bola" style="--c:${colorN(n)}">${n.toFixed(0)}</span>${estrellas(d, mejor)}<b>${ola(en(d.mar.h, mejor))}<small> ${uOla()}</small></b><span>${hora(mejor)}</span><span class="minis" aria-hidden="true">${minis}</span></button>`;
  }
  $('dias').innerHTML = html;
}

// ---- La tabla: todas las horas de todos los días, una columna por hora ----
const PASO = 58, ALTO = 128; // ancho de cada hora y alto de la curva de la marea; los mismos que en estilo.css
const rumbo16 = g => {
  if (g == null) return '–';
  const k = Math.round(g / 22.5) % 16, r = t('rumbos');
  if (k % 2 === 0) return r[k / 2];
  // NNE, ENE…: primero el punto cardinal más cercano y luego el intermedio.
  const a = (k - 1) / 2, b = (a + 1) % 8;
  return a % 2 ? r[b] + r[a] : r[a] + r[b];
};
// Las horas que se enseñan de un día. El último puede venir cortado.
function horasDia(k) {
  const base = medianoche() + k * 24, [a, b] = M.tramo(d, base);
  let fin = b;
  while (fin > a && en(d.mar.h, base + fin) == null) fin--;
  return [base, a, fin];
}
const irA = (el, suave) => { const c = $('horas'); c.scrollTo({ left: c.scrollLeft + el.getBoundingClientRect().left - c.getBoundingClientRect().left, behavior: suave && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' }); };

function pintarHoras(mover) {
  const ahora = indiceAhora(), m = d.mar, v = d.viento, antes = $('horas').scrollLeft;
  $('titHoras').textContent = t('horas');
  $('leyenda').innerHTML = t('leyenda') + ' ' + t('cal').map((x, k) => `<span><i style="background:var(--v${k})"></i>${x}</span>`).join('');
  $('rotulos').innerHTML = ['', '', t('notaDe'), `${t('ola')} (${uOla()})`, t('viene'), t('periodo'), `${t('fuerza')} (kJ)`, `${t('viento')} (${uVel()})`, t('viene'), t('rachasFila'), t('tipoFila'), `${t('marea')} (${uOla()})`].map(x => `<span>${x}</span>`).join('');
  const dias = Array.from({ length: M.DIAS }, (_, k) => k).filter(hayDia).map(k => [k, ...horasDia(k)]);
  // La misma escala todos los días, para poder compararlos. Mínimo 0,6 m, para que con poca ola también se vean las barras.
  let tope = 0.6;
  for (const [, base, a, b] of dias) for (let x = a; x <= b; x++) tope = Math.max(tope, en(m.h, base + x) || 0);
  const ns = (m.n || []).filter(x => x != null), bajo = Math.min(...ns), rango = Math.max(.4, Math.max(...ns) - bajo);
  const nivel = x => num((x - bajo) * (pies ? 3.281 : 1), 1);
  $('carril').innerHTML = dias.map(([k, base, a, b]) => {
    const luz = M.horasLuz(d, base);
    let html = '';
    for (let x = a; x <= b; x++) {
      const i = base + x, h = en(m.h, i), f = fuerzaEn(i), s = M.vientoEn(d, i), tipo = v ? M.tipoViento(d.pico, en(v.d, i)) : -1;
      html += `<button class="h${x < luz[0] || x > luz[1] ? ' osc' : ''}${i < ahora ? ' pasada' : ''}" data-i="${i}" data-k="${k}" aria-pressed="${i === sel}" style="--c:${colorV(s)}">
      <span class="hora">${hora(x)}</span><span class="pts"><b>${M.nota(d, i).toFixed(0)}</b>${estrellas(d, i)}</span>
      <span class="barra">${ola(h)}<i style="--a:${Math.max(8, (h || 0) / tope * 84).toFixed(0)}px"></i></span><span class="dir">${flecha(en(m.d, i))}${rumbo16(en(m.d, i))}</span>
      <span class="per">${num(en(m.p, i), 0)} s</span><span class="ene f${M.nivelFuerza(f)}">${numF(f)}</span>
      <span class="aire">${v ? flecha(en(v.d, i)) + vel(en(v.v, i)) : '–'}</span><span class="rum">${rumbo16(v && en(v.d, i))}</span><span class="rac">${vel(v && en(v.r, i))}</span><span class="tipo">${tipo < 0 ? '–' : t('tiposC')[tipo]}</span>
      <span class="niv">${en(m.n, i) == null ? '–' : nivel(m.n[i])}</span></button>`;
    }
    return `<div class="d" data-k="${k}"><h3><span>${nombreDia(k, true)}</span></h3><div class="hs">${html}${curva(base, a, b, bajo, rango, nivel)}</div></div>`;
  }).join('');
  pintarTira(dias, tope);
  const el = $('horas').querySelector('[aria-pressed=true]');
  if (mover && el) irA(el); else $('horas').scrollLeft = antes;
  diaVisto = -1; marcarDia();
}

// Curva de la marea de un día, con la hora y la altura de cada pleamar y bajamar.
function curva(base, a, b, bajo, rango, nivel) {
  const n = d.mar.n, W = (b - a + 1) * PASO, pts = [];
  for (let k = a; k <= b; k++) if (en(n, base + k) != null) pts.push([k, n[base + k]]);
  if (pts.length < 2) return '';
  const X = k => (k - a + .5) * PASO, Y = h => ALTO - 23 - (h - bajo) / rango * 54;
  // Hasta los bordes del día, para que la curva no se corte a media columna.
  const borde = (k, c) => en(n, base + k) == null ? [] : [[c, (n[base + k] + n[base + (k < a ? a : b)]) / 2]];
  const todo = [...borde(a - 1, a - .5), ...pts, ...borde(b + 1, b + .5)];
  const l = todo.map(([k, h]) => `${X(k).toFixed(1)} ${Y(h).toFixed(1)}`).join('L');
  const marcas = M.extremos(n, base + a, base + b).map(({ i, s }) => {
    const [x, h] = M.punta(n, i), px = X(x - base), tx = Math.max(34, Math.min(W - 34, px)), y = Y(h);
    // De diez en diez minutos: con un dato por hora no se puede afinar más.
    const r = reloj(d.mar.t + Math.round(x * 6) * 600);
    return `<circle cx="${px.toFixed(1)}" cy="${y.toFixed(1)}" r="5"/><text x="${tx.toFixed(1)}" y="${(y - 27).toFixed(1)}"><tspan class="hm">${r}</tspan><tspan x="${tx.toFixed(1)}" dy="16">${t(s > 0 ? 'alta' : 'baja')} ${nivel(h)}</tspan></text>`;
  }).join('');
  return `<svg class="curva" width="${W}" height="${ALTO}" aria-hidden="true"><path d="M${X(todo[0][0])} ${ALTO}L${l}L${X(todo[todo.length - 1][0])} ${ALTO}z" fill="#0077b6" opacity=".2"/><path d="M${l}" fill="none" stroke="#0091d5" stroke-width="3" stroke-linejoin="round"/>${marcas}</svg>`;
}

// Los días de un vistazo, encima de la tabla: la altura de la ola y el color del viento cada dos horas.
function pintarTira(dias, tope) {
  $('tira').innerHTML = dias.map(([k, base, a, b]) => {
    let minis = '';
    const [ini, fin] = M.horasLuz(d, base);
    for (let x = ini; x <= Math.min(fin, b); x += 2) minis += `<i style="--c:${colorV(M.vientoEn(d, base + x))};height:${Math.max(8, (en(d.mar.h, base + x) || 0) / tope * 100).toFixed(0)}%"></i>`;
    const [dd, nn] = k ? nombreDia(k).split(' ') : [t('hoy'), local(d.mar.t + (base + 12) * 3600).getUTCDate()];
    return `<button data-k="${k}"><span>${dd} <b>${nn}</b></span><span class="minis" aria-hidden="true">${minis}</span></button>`;
  }).join('');
}
// En la tira queda marcado el día que se ve en la tabla.
let diaVisto = -1;
function marcarDia() {
  const c = $('horas').getBoundingClientRect(), al = [...$('carril').children];
  const x = al.filter(y => y.getBoundingClientRect().left <= c.left + c.width / 3).pop() || al[0];
  if (!x || +x.dataset.k === diaVisto) return;
  diaVisto = +x.dataset.k;
  const tira = $('tira');
  for (const b of tira.children) b.toggleAttribute('aria-current', +b.dataset.k === diaVisto);
  const b = tira.querySelector('[aria-current]');
  if (b) tira.scrollLeft = b.offsetLeft - (tira.clientWidth - b.offsetWidth) / 2;
}
$('horas').addEventListener('scroll', () => { if (d) marcarDia(); }, { passive: true });
$('tira').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const caja = $('carril').querySelector(`.d[data-k="${b.dataset.k}"]`);
  // Hoy, desde la hora que es.
  irA((b.dataset.k === '0' && caja.querySelector('.h:not(.pasada)')) || caja, true);
};

// El viento de la hora elegida según cada modelo. Es para comparar: la nota usa el viento de la tabla.
function pintarVientos() {
  const w = d.vientos, i = w && w.t === d.mar.t ? sel : -1;
  const fs = i < 0 ? [] : w.v.map((x, k) => [k, en(x, i), en(w.d[k], i)]).filter(x => x[1] != null);
  $('vientos').hidden = fs.length < 2;
  if (fs.length < 2) return;
  const tope = Math.max(20, ...fs.map(x => x[1])), base = Math.floor(i / 24) * 24;
  $('vientos').innerHTML = `<h2>${t('vientos')}</h2><p>${nombreDia(dia, true)}, ${hora(i - base)} (${uVel()})</p>` + fs.map(([k, v, g]) =>
    `<div class="modelo"><span>${t('paises')[k]}</span><i style="width:${Math.max(4, v / tope * 100)}%;background:${colorV(M.semaforo(M.tipoViento(d.pico, g), v))}"></i><b>${vel(v)} ${flecha(g)}</b></div>`).join('');
}

// ---- Comparar playas cercanas a la hora elegida ----
// Las distancias salen de donde estás si has usado «Cerca de mí»; si no, de la playa elegida.
let origen = null, comp = null, compEstado = '', compVista = false, compTodas = false;
let orden = leer('ordenComp', 1);
const lejos = k => (k = pies ? k / 1.609 : k, (k < 1 ? '< 1' : num(k, 0)) + (pies ? ' mi' : ' km'));
const claveComp = () => origen.lat.toFixed(2) + ',' + origen.lon.toFixed(2);
const compVale = () => comp && comp.c === claveComp() && Date.now() - comp.ts < 3600000 && comp.l[0]?.mar.h.length >= M.DIAS * 24 && comp.l.some(x => clave(x.pico) === clave(pico));

async function cargarComparacion() {
  if (muestra || !d || !compVista || compEstado === 'cargando' || compVale()) return;
  const c = claveComp(), mio = pico;
  comp = null; compEstado = 'cargando'; pintarComparar();
  try {
    const z = await traerZonas(), fijas = [mio, ...fav.filter(f => clave(f) !== clave(mio))];
    const l = await M.comparar(M.vecinas(z.zonas.flatMap(x => x[2]), fijas, origen.lat, origen.lon), M.DIAS);
    compEstado = '';
    // Si faltó el viento, se vuelve a pedir a los cinco minutos.
    if (l.length) { comp = { c, ts: Date.now() - (l.some(x => x.viento) ? 0 : 3300000), l }; poner('comp', comp); } else compEstado = 'fallo';
  } catch { compEstado = 'fallo'; }
  // Mientras llegaban los datos se pudo elegir otra playa.
  if (c !== claveComp() || clave(mio) !== clave(pico)) { compEstado = ''; cargarComparacion(); }
  pintarComparar();
}

function pintarComparar() {
  const caja = $('comparar');
  caja.hidden = !!muestra;
  if (muestra) return;
  const cab = `<h2>${t('comparar')}</h2><p>${nombreDia(dia, true)}, ${sel === indiceAhora() ? t('ahora') : hora(sel % 24)}</p>`;
  if (!compVale()) {
    caja.innerHTML = cab + (compEstado === 'fallo' ? `<p>${t('falloComparar')} <button data-otra>${t('reintentar')}</button></p>` : `<p>${t('comparando')}</p>`);
    return;
  }
  const instante = d.mar.t + sel * 3600;
  const filasC = comp.l.map(x => {
    // La playa que se está viendo usa los mismos datos que el resto de la página.
    const suya = clave(x.pico) === clave(pico), y = suya ? d : media ? M.combinar(x) : x, i = Math.floor((instante - y.mar.t) / 3600);
    const v = y.viento ? en(y.viento.v, i) : null, g = y.viento ? en(y.viento.d, i) : null;
    return { p: x.pico, y, i, v, g, suya, h: en(y.mar.h, i), k: M.km(origen.lat, origen.lon, x.pico[1], x.pico[2]), n: M.nota(y, i), s: M.vientoEn(y, i), tipo: M.tipoViento(x.pico, g) };
  }).filter(x => x.h != null);
  const porK = (a, b) => a.k - b.k, peor = x => x.s < 0 ? 9 : x.s;
  filasC.sort([porK, (a, b) => b.n - a.n || porK(a, b), (a, b) => peor(a) - peor(b) || b.tipo - a.tipo || porK(a, b)][orden]);
  const off = filasC.filter(x => x.tipo === 2).sort(porK)[0], hayViento = filasC.some(x => x.v != null);
  const fila = x => `<button class="cp" data-c="${clave(x.p)}"${x.suya ? ' aria-current="true"' : ''}>
    <span class="nom"><b>${esc(x.p[0])}</b><small>${lejos(x.k)}${origen.gps ? ' ' + t('aTuLado') : ''}${x.suya ? ', ' + t('estas') : ''}</small></span>${estrellas(x.y, x.i)}
    <span class="alt">${ola(x.h)}<small> ${uOla()}</small></span><span class="vto" style="--c:${colorV(x.s)}">${x.v == null ? '–' : `${flecha(x.g)}${vel(x.v)}<small>${x.tipo < 0 ? uVel() : t('tipos')[x.tipo]}</small>`}</span></button>`;
  caja.innerHTML = cab + (off ? `<div class="off"><h3>${t('masOffshore')}</h3>${fila(off)}</div>` : hayViento ? `<p class="off">${t('noOffshore')}</p>` : `<p class="off">${t('sinViento')}</p>`) +
    `<div class="ord" role="group" aria-label="${t('orden')}">${t('ordenes').map((x, k) => `<button data-o="${k}" aria-pressed="${k === orden}">${x}</button>`).join('')}</div>` +
    (compTodas ? filasC : filasC.slice(0, 6)).map(fila).join('') +
    (filasC.length > 6 ? `<button class="mas" data-mas>${t(compTodas ? 'verMenos' : 'verTodas')}</button>` : '') + `<p class="nota">${t('notaComparar')}</p>`;
}

$('comparar').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.c) {
    const x = comp.l.find(y => clave(y.pico) === b.dataset.c);
    if (b.dataset.c === clave(pico)) { scrollTo(0, 0); return; }
    // Se queda la hora que se estaba comparando.
    if (x) elegir(x.pico, origen, sel === indiceAhora() ? null : d.mar.t + sel * 3600);
    return;
  }
  if (b.dataset.o) { orden = +b.dataset.o; poner('ordenComp', orden); }
  else if ('mas' in b.dataset) compTodas = !compTodas;
  else { compEstado = ''; cargarComparacion(); return; }
  pintarComparar();
  const q = b.dataset.o ? `[data-o="${orden}"]` : '[data-mas]';
  $('comparar').querySelector(q)?.focus({ preventScroll: true });
};

// Cada webcam de enlaces.json: nombre, fuente, dirección, latitud y longitud.
const FUENTES = [['Nuvoler', 'https://www.nuvoler.com/'], ['Camaramar', 'https://www.camaramar.com/webcam/'], ['Comunitat Valenciana', 'https://www.comunitatvalenciana.com/es/']];
const camaras = () => (enlaces?.webcams || []).map(x => ({ n: x[0], f: FUENTES[x[1]][0], u: FUENTES[x[1]][1] + x[2], la: x[3], lo: x[4] }));
// Boyas y webcams de otras webs, de más cerca a más lejos.
function pintarDirecto() {
  const b = d.boya, [, la, lo] = d.pico;
  const cerca = (l, y, x, tope, n) => (l || []).map(c => [M.km(la, lo, c[y], c[x]), c]).filter(c => c[0] < tope).sort((p, q) => p[0] - q[0]).slice(0, n);
  const enlace = (url, titulo, sub) => `<a href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(titulo)}</span><small>${esc(sub)}</small></a>`;
  const bs = cerca(enlaces?.boyas, 2, 3, 120, 2), cs = cerca(enlaces?.webcams, 3, 4, 25, 5);
  $('boya').innerHTML = `<h2>${t('directo')}</h2>` +
    (b ? `<div><span class="gran">${ola(b.h)}<small> ${uOla()}</small></span><span class="dato">${b.p == null ? '' : num(b.p, 0) + ' s '}${b.d == null ? '' : `${flecha(b.d)} ${t('del')} ${rumbo(b.d)}`}</span></div>
    <p>${t('boyaDe')} ${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.n)}</a>` : esc(b.n)}, ${t('medida')} ${reloj(b.z)}. ${t('previsto')}: ${ola(en(d.mar.h, indiceAhora()))} ${uOla()}. ${esc(b.f || 'ICATMAR')}</p>` : '') +
    (bs.length ? `<h3>${t('graficas')}</h3>` + bs.map(([k, x]) => enlace(`https://portus.puertos.es/PortusData/rtChart?station=${x[0]}&params=Hm0&locale=${idioma ? 'en' : 'es'}`, x[1], `Puertos del Estado, ${lejos(k)}`)).join('') : '') +
    `<h3>${t('webcams')}</h3>` + cs.map(([k, x]) => enlace(FUENTES[x[1]][1] + x[2], x[0], `${FUENTES[x[1]][0]}, ${lejos(k)}`)).join('') +
    enlace(`https://www.windy.com/-Webcams/webcams?${la.toFixed(3)},${lo.toFixed(3)},11`, t('mapaCams'), 'Windy');
}

function pintarExtra() {
  const md = d.modelos;
  const i = md ? M.indice(md.t, 120, ahoraS()) : -1, hs = i < 0 ? [] : md.f.map(f => en(f, i)), hay = hs.filter(h => h != null);
  $('modelos').hidden = hay.length < 2;
  if (hay.length < 2) return;
  const dif = Math.max(...hay) - Math.min(...hay), tope = Math.max(1, ...hay), s = dif <= .25 ? 0 : dif <= .6 ? 1 : 2;
  $('modelos').innerHTML = `<h2>${t('modelos')}</h2><p><span class="cal" style="--c:var(--v${s})">${t('coinciden')[s]}</span></p>` +
    hs.map((h, k) => h == null ? '' : `<div class="modelo"><span>${t('paises')[k]}</span><i style="width:${Math.max(4, h / tope * 100)}%"></i><b>${ola(h)} ${uOla()}</b></div>`).join('') + `<p style="margin-top:8px">${t('ahoraMismo')}</p>`;
}

function avisar(texto, repetir) {
  $('aviso').hidden = !texto;
  $('aviso').textContent = texto || '';
  if (repetir) { const b = document.createElement('button'); b.textContent = t('reintentar'); b.onclick = () => cargar(); $('aviso').append(b); }
}
const avisoFijo = () => muestra ? avisar(`${t('muestra')} ${new Date(muestra.ts * 1000).toLocaleString(idioma ? 'en' : 'es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.${muestra.vientoEjemplo ? ' ' + t('muestraViento') : ''}`) : avisar('');

function pintarFijo() {
  document.documentElement.lang = idioma ? 'en' : 'es';
  // Google abre la web en inglés: el título solo se traduce si alguien ha elegido el idioma.
  document.title = pagina ? pagina.titulo : TEXTOS.titulo[leer('idioma', 0)];
  document.querySelectorAll('[data-t]').forEach(x => { x.textContent = t(x.dataset.t); });
  Actualidad.pintar(idioma);
  $('playa').textContent = pico[0];
  if (!muestra) { Mapa.pintar(); Swells.pintar(); }
  $('verMapa').setAttribute('aria-label', `${t('fVerMapa')}: ${pico[0]}`);
  $('abrir').setAttribute('aria-label', `${t('elegir')}: ${pico[0]}`);
  $('idioma').textContent = idioma ? 'ES' : 'EN';
  $('idioma').setAttribute('aria-label', idioma ? 'Cambiar a español' : 'Switch to English');
  $('media').textContent = t(media ? 'mediaSi' : 'mediaNo');
  $('unidades').textContent = pies ? 'ft, mph, °F' : 'm, km/h, °C';
  $('busca').placeholder = t('buscar'); $('busca').setAttribute('aria-label', t('buscar')); $('cerrar').textContent = t('cerrar');
  const g = fav.some(f => clave(f) === clave(pico));
  $('guardar').setAttribute('aria-pressed', g); $('guardar').setAttribute('aria-label', t(g ? 'quitar' : 'guardar'));
  Cuenta.pintar();
}

function pintar(mover) {
  pintarFijo();
  for (const x of ['hoy', 'detalle', 'datos']) $(x).hidden = !d;
  if (!d) { $('ahora').innerHTML = cargando ? `<p class="cuando">${t('cargando')}</p>` : ''; escena(12); return; }
  pintarAhora(); pintarDias(); pintarHoras(mover); pintarComparar(); pintarExtra(); pintarDirecto(); pintarVientos();
  cargarComparacion();
}

function entrar(nuevo) {
  crudo = nuevo;
  d = media ? M.combinar(nuevo) : nuevo;
  // Datos guardados de hace días: ya no llegan hasta hoy.
  if (indiceAhora() < 0 || !hayDia(0)) { d = null; return false; }
  dia = 0; sel = indiceAhora();
  const [a, b] = M.tramo(d, medianoche());
  sel = Math.max(medianoche() + a, Math.min(medianoche() + b, sel));
  if (quiero != null) {
    const i = M.indice(d.mar.t, d.mar.h.length, quiero), k = Math.floor((i - medianoche()) / 24);
    if (i >= 0 && k >= 0 && hayDia(k)) { dia = k; sel = i; }
  }
  return true;
}

async function cargar() {
  const mio = ++turno, c = clave(pico);
  cargando = true; visto = Date.now();
  const previo = muestra ? muestra.playas[c] : leer('d.' + c, null);
  const hayPrevio = (!d || clave(d.pico) !== c) ? (d = null, !!previo && entrar(previo)) : true;
  avisoFijo(); pintar(true);
  if (muestra) { cargando = false; if (!hayPrevio) avisar(t('muestraNo')); return; }
  try {
    const nuevo = await M.cargar(pico);
    if (mio !== turno) return;
    cargando = false;
    // Si esta vez falla el viento, sigue valiendo el último del mismo día.
    if (!nuevo.viento && d && d.viento && d.mar.t === nuevo.mar.t) nuevo.viento = d.viento;
    guardarDatos(c, nuevo);
    const antes = hayPrevio && d ? { dia, sel, t: d.mar.t, eraAhora: dia === 0 && sel === indiceAhora() } : null;
    entrar(nuevo);
    if (antes && !antes.eraAhora && d && antes.t === d.mar.t) { dia = antes.dia; sel = antes.sel; }
    quiero = null;
    pintar(!antes);
  } catch (e) {
    if (mio !== turno) return;
    cargando = false; pintar(false);
    if (e.sinMar) avisar(t('sinMar'));
    else avisar(d ? `${t('viejo')} ${reloj(d.ts)}.` : t('fallo'), true);
  }
}

// Guarda las ocho últimas playas, para poder abrirlas sin conexión.
function guardarDatos(c, x) {
  const orden = [c, ...leer('orden', []).filter(y => y !== c)];
  orden.splice(8).forEach(y => { try { localStorage.removeItem('mar.d.' + y); } catch { /* bloqueado */ } });
  poner('orden', orden); poner('d.' + c, x);
}

function elegir(p, desde, instante = null) {
  origen = desde || { lat: p[1], lon: p[2] }; quiero = instante;
  // Al cambiar de playa, la dirección y el texto de la página ya no corresponden.
  if (pagina && clave(p) !== clave(pico)) { pagina = null; $('sobre')?.remove(); history.replaceState(null, '', '/'); }
  pico = p; poner('pico', p);
  if ($('buscador').open) $('buscador').close();
  scrollTo(0, 0);
  cargar();
}

// ---- Buscador de playas ----
let filas = [], otras = null;
// Sin acentos ni apóstrofos: el iPhone los escribe curvos.
const plano = s => s.normalize('NFD').replace(/[\u0300-\u036f'’‘ʻʼ`]/g, '').toLowerCase();
async function traerZonas() {
  if (!zonas) {
    const r = await fetch('playas.json');
    if (!r.ok) throw new Error('playas ' + r.status);
    const z = await r.json();
    // Secret spots publicados. Si fallan, la lista sale igual.
    const s = muestra ? [] : await fetch('api/spots', { signal: AbortSignal.timeout(4000) }).then(x => x.ok ? x.json() : []).catch(() => []);
    if (s.length) { z.grupos.push(['Secret spots', z.zonas.length, 1, 'Secret spots']); z.zonas.push(['Secret spots', 'Secret spots', s]); }
    zonas = z;
  }
  return zonas;
}
// El resto de playas del mundo (OpenStreetMap). Pesa bastante: solo se baja al buscar por nombre.
let mundo = null, puntos = null;
async function traerMundo() {
  if (mundo || muestra) return;
  mundo = [];
  try {
    const r = await fetch('mundo.json');
    if (!r.ok) throw new Error('mundo ' + r.status);
    mundo = (await r.json()).map(p => [plano(p[0]), p]);
    if ($('busca').value) pintarLista();
  } catch { mundo = null; }
}
// Dónde está una playa sin zona: la de la lista que le queda más cerca.
function juntoA(p) {
  puntos = puntos || zonas.zonas.flatMap(z => z[2].map(x => [x, z]));
  let menos = Infinity, m;
  for (const x of puntos) { const k = M.km(p[1], p[2], x[0][1], x[0][2]); if (k < menos) { menos = k; m = x; } }
  return `${num(pies ? menos / 1.609 : menos, 0)} ${pies ? 'mi' : 'km'} ${t('desde')} ${m[0][0]}, ${m[1][idioma]}`;
}
const boton = (p, sub) => { filas.push(p); return `<button data-p="${filas.length - 1}"><span>${esc(p[0])}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`; };

function pintarLista() {
  const q = plano($('busca').value.trim());
  filas = [];
  let html = '';
  if (q) {
    const r = [];
    for (const [es, ing, ps] of zonas.zonas) {
      const z = plano(es + ' ' + ing).includes(q);
      for (const p of ps) { const n = plano(p[0]); if (z || n.includes(q)) r.push([n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2, p, idioma ? ing : es]); }
    }
    r.sort((a, b) => a[0] - b[0]);
    html = r.slice(0, 400).map(x => boton(x[1], x[2])).join('');
    if (q.length > 2 && mundo) {
      const o = mundo.filter(x => x[0].includes(q)).map(([n, p]) => [n.startsWith(q) ? 0 : 1, M.km(pico[1], pico[2], p[1], p[2]), p]);
      o.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      if (o.length) html += `<h3>${t('otras')}</h3>` + o.slice(0, 60).map(x => boton(x[2], juntoA(x[2]))).join('');
    }
    html = html || `<p>${t('ninguna')}</p>`;
  } else {
    if (fav.length) html += `<h3>${t('favoritas')}</h3>` + fav.map(p => boton(p, p[4] ? '🤫' : '')).join('');
    html += otras === null ? `<button class="mas" id="mas">${t('mas')} ${esc(pico[0])}</button>` : otras === 0 ? `<p>${t('buscando')}</p>` :
      typeof otras === 'string' ? `<p>${esc(otras)}</p>` : `<h3>${t('mas')} ${esc(pico[0])}</h3>` + otras.map(p => boton(p, num(M.km(pico[1], pico[2], p[1], p[2]) / (pies ? 1.609 : 1), 0) + (pies ? ' mi' : ' km'))).join('');
    html += '<h3></h3>' + gruposOrden().map(([es, ini, n, ing]) => `<details name="g"><summary>${esc(idioma ? ing : es)}</summary><div>` +
      zonas.zonas.slice(ini, ini + n).map((z, k) => `<details data-z="${ini + k}"><summary>${esc(idioma ? z[1] : z[0])}</summary><div></div></details>`).join('') + '</div></details>').join('');
  }
  $('lista').innerHTML = html;
}

// En español, primero las zonas donde se habla.
const HISPANOS = ['América del Sur', 'México, América Central y Caribe', 'España'];
const gruposOrden = () => idioma ? zonas.grupos : [...zonas.grupos].sort((a, b) => HISPANOS.indexOf(b[0]) - HISPANOS.indexOf(a[0]));

async function abrirBuscador() {
  $('busca').value = ''; otras = null;
  $('lista').innerHTML = `<p>${t('buscando')}</p>`;
  $('buscador').showModal();
  try { await traerZonas(); pintarLista(); } catch { $('lista').innerHTML = `<p>${t('fallo')}</p>`; }
}

// Las playas de una zona se dibujan al abrirla.
$('lista').addEventListener('toggle', e => {
  const z = e.target.dataset?.z;
  if (z == null || !e.target.open || e.target.lastElementChild.childElementCount) return;
  e.target.lastElementChild.innerHTML = zonas.zonas[z][2].map(p => boton(p)).join('');
}, true);

$('lista').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id !== 'mas') { elegir(filas[b.dataset.p]); return; }
  if (muestra) { otras = t('muestraNo'); pintarLista(); return; }
  otras = 0; pintarLista();
  try { const r = await M.masPlayas(pico[1], pico[2]); otras = r.length ? r : t('nadaCerca'); } catch { otras = t('fallo'); }
  if (!$('busca').value) pintarLista();
});
$('busca').oninput = () => { if (zonas) { pintarLista(); if ($('busca').value.trim().length > 2) traerMundo(); } };
$('abrir').onclick = abrirBuscador;
$('cerrar').onclick = () => $('buscador').close();

// La posición no sale del móvil: solo se usa para buscar la playa más cercana.
$('cerca').onclick = () => {
  if (muestra) { avisar(t('muestraGps')); return; }
  if (!navigator.geolocation) { avisar(t('gpsNo')); return; }
  avisar(t('gps'));
  navigator.geolocation.getCurrentPosition(async g => {
    try {
      const z = await traerZonas(), p = M.masCercana([...fav, ...z.zonas.flatMap(x => x[2])], g.coords.latitude, g.coords.longitude);
      if (p) elegir(p, { lat: g.coords.latitude, lon: g.coords.longitude, gps: true }); else avisar(t('gpsLejos'));
    } catch { avisar(t('fallo')); }
  }, () => avisar(t('gpsNo')), { timeout: 15000, maximumAge: 300000 });
};

$('dias').onclick = e => { const b = e.target.closest('button'); if (b) { dia = +b.dataset.k; sel = +b.dataset.i; pintar(true); scrollTo(0, 0); } }; // las horas del día están arriba
$('horas').onclick = e => {
  const b = e.target.closest('.h');
  if (!b) return;
  sel = +b.dataset.i; dia = +b.dataset.k;
  $('horas').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', false);
  b.setAttribute('aria-pressed', true);
  pintarAhora(); pintarDias(); pintarComparar(); pintarVientos();
};
$('guardar').onclick = () => {
  const c = clave(pico), g = fav.some(f => clave(f) === c);
  ponerFav(g ? fav.filter(f => clave(f) !== c) : [...fav, pico]);
  Cuenta.cambio(pico, !g);
};
function ponerFav(l) { fav = l; if (!muestra) poner('fav', fav); pintarFijo(); }
Cuenta.iniciar({ $, t, esc, leer, poner, clave, elegir, ponerFav, muestra, fav: () => fav, pico: () => pico });
$('idioma').onclick = () => { idioma = 1 - idioma; poner('idioma', idioma); if (d) avisoFijo(); pintar(true); };
$('media').onclick = () => {
  media = !media; poner('media', media);
  if (d) d = media ? M.combinar(crudo) : crudo;
  pintar(false);
};
$('unidades').onclick = () => { pies = !pies; poner('pies', pies); pintar(true); };


// Al volver a la app, datos nuevos si han pasado 30 minutos.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !cargando && Date.now() - visto > 1800000) cargar(); });
addEventListener('online', () => { if (!cargando) cargar(); });

let instalador = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalador = e; $('botonInstalar').hidden = false; });
$('botonInstalar').onclick = () => { if (instalador) instalador.prompt(); instalador = null; $('botonInstalar').hidden = true; };
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) $('instalar').hidden = true;
if (!muestra && 'serviceWorker' in navigator) {
  // En la primera visita la foto llega antes que sw.js: se vuelve a pedir para que quede guardada.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (fondo) fetch(fondo).catch(() => {}); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

Spot.iniciar({
  t, pico: () => pico, ver: p => elegir(p),
  // `antes` es el mismo spot guardado en un envío que falló: se cambia por el nuevo.
  guardar: (p, antes) => {
    ponerFav([...fav.filter(f => clave(f) !== clave(p) && !(antes && clave(f) === clave(antes))), p]);
    if (antes && clave(antes) !== clave(p)) Cuenta.cambio(antes, false);
    Cuenta.cambio(p, true);
  }
});

if (muestra) for (const x of ['ficha', 'verMapa', 'mapas']) $(x).hidden = true;
else {
  Swells.iniciar({ t, esc, num, ola, uOla, rumbo, hora, flecha, camaras, pico: () => pico, idioma: () => idioma });
  Mapa.iniciar({
    t, clave, esc, num, ola, uOla, vel, uVel, rumbo, hora, flecha, estrellas, colorV, leer, poner, camaras,
    pico: () => pico, fav: () => fav, media: () => media, idioma: () => idioma, zonas: traerZonas, ver: (p, instante) => elegir(p, null, instante)
  });
}

origen = { lat: pico[1], lon: pico[2] };
comp = muestra ? null : leer('comp', null);
// Solo se piden las playas de alrededor al llegar a esa parte de la página: Open-Meteo tiene un límite diario.
new IntersectionObserver((l, o) => { if (l.some(x => x.isIntersecting)) { o.disconnect(); compVista = true; cargarComparacion(); } }, { rootMargin: '150px' }).observe($('comparar'));

fetch('enlaces.json').then(r => r.ok ? r.json() : null).then(x => { enlaces = x; if (d) pintarDirecto(); }).catch(() => {});
cargar();
}
