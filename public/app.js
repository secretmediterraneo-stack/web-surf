{
const $ = id => document.getElementById(id);
const M = Motor, en = M.en;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const leer = (k, x) => { try { const v = localStorage.getItem('mar.' + k); return v ? JSON.parse(v) : x; } catch { return x; } };
const poner = (k, v) => { try { localStorage.setItem('mar.' + k, JSON.stringify(v)); } catch { /* sin espacio o bloqueado: sigue sin guardar */ } };

// La vista previa trae una copia fija de los datos (muestra.js); la web publicada no.
const muestra = window.MUESTRA || null;
const clave = p => p[1].toFixed(3) + ',' + p[2].toFixed(3);

let idioma = leer('idioma', (navigator.language || 'es').toLowerCase().startsWith('es') ? 0 : 1);
let pies = leer('pies', false);
let media = leer('media', true); // combinar los modelos de olas; false = previsión normal de Open-Meteo
let pico = leer('pico', null);
let fav = leer('fav', []);
let crudo = null, d = null, dia = 0, sel = null, turno = 0, cargando = false, zonas = null, enlaces = null, visto = null;
if (muestra) {
  fav = Object.values(muestra.playas).map(x => x.pico);
  if (!pico || !muestra.playas[clave(pico)]) pico = fav[0];
}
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

// ---- Escena: el mar sube con la ola y el cielo cambia con la luz ----
function escena(i) {
  const caja = $('cielo'), W = caja.clientWidth, H = caja.clientHeight;
  if (!W) return;
  const base = Math.floor(i / 24) * 24, luz = d ? M.horasLuz(d, base) : [8, 18], k = i - base;
  const noche = !!d && (k < luz[0] || k > luz[1]);
  caja.classList.toggle('noche', noche);
  document.querySelector('meta[name=theme-color]').content = noche ? '#0a1638' : '#ff9d5c';
  const h = d ? en(d.mar.h, i) || 0 : 0.6, amp = Math.min(30, 5 + h * 11), mar = H - 112;
  const onda = (y, a, l, f, c) => {
    let p = `M0 ${H}`;
    for (let x = 0; x <= W + 12; x += 12) p += `L${x} ${(y - a * (Math.sin(x / l + f) + .35 * Math.sin(2 * x / l + 2 * f + .8))).toFixed(1)}`;
    return `<path d="${p}L${W + 12} ${H}z" fill="${c}"/>`;
  };
  const av = Math.max(0, Math.min(1, (k - luz[0]) / (luz[1] - luz[0])));
  const sx = W * (.12 + .76 * av), sy = mar - 24 - Math.sin(av * Math.PI) * (H * .34);
  const r = Math.min(44, W * .1), px = W > 700 ? W * .72 : W * .83, py = mar - amp * .5 - 22;
  const T = pts => pts.map(l => 'M' + l.map(([a, b]) => `${a * 30} ${b * 30}`).join('L')).join('');
  const cuerpo = noche ? '' : `<g id="surf"><g transform="translate(${px} ${py})"><path d="M-31 15L-18 19 18 22 32 15 18 26-18 24z" fill="#fff"/><g fill="none" stroke="#062330" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="6.500" d="${T([[[.02, -.4], [-.18, .05]], [[-.18, .05], [.3, .2], [.32, .6]], [[-.18, .05], [-.5, .28], [-.42, .6]]])}"/><path stroke-width="4.800" d="${T([[[.02, -.4], [.42, -.3], [.8, -.42]], [[.02, -.4], [-.42, -.42], [-.75, -.18]]])}"/></g><circle cx="4" cy="-22" r="6" fill="#062330"/></g></g>`;
  $('escena').setAttribute('viewBox', `0 0 ${W} ${H}`);
  $('escena').innerHTML = (noche ? `<path transform="translate(${W * .88} ${mar - 62})" d="M-8-26A28 28 0 1 0 26 12 24 24 0 0 1-8-26z" fill="#dfe6ff"/>` : `<circle cx="${sx}" cy="${sy}" r="${r}" fill="#fff3cf"/>`) +
    onda(mar - 6, amp * .6, 70, 1.200, noche ? '#29527c' : '#38b3c4') + onda(mar + 8, amp * .8, 92, 3.400, noche ? '#153c62' : '#138ba3') + cuerpo +
    onda(mar + 24, amp * .7, 78, 5.200, noche ? '#0c2c4c' : '#0a6680') + onda(mar + 54, 7, 64, 2, '#06303f');
}

function pintarAhora() {
  const i = sel, m = d.mar, v = d.viento, base = Math.floor(i / 24) * 24, esAhora = i === indiceAhora();
  const n = M.nota(d, i), s = M.vientoEn(d, i), fin = M.horasLuz(d, base)[1];
  let hasta = i - base;
  while (hasta < fin && M.vientoEn(d, base + hasta + 1) === s) hasta++;
  const niv = en(m.n, i), sig = en(m.n, i + 1), ocaso = v ? en(v.p, base / 24) : null;
  const prox = M.extremos(m.n, i + 1, i + 15)[0];
  $('ahora').innerHTML = `<p class="cuando">${nombreDia(dia, true)}, ${esAhora ? t('ahora') + ' ' + reloj(ahoraS()) : hora(i - base)}</p>
  <div class="grande"><div class="alto">${ola(en(m.h, i))}<small>${uOla()}</small></div><div class="bola" style="--c:${colorN(n)}">${n.toFixed(0)}<small>${t('nota')}</small></div></div>
  <div class="linea"><span>${num(en(m.p, i), 0)} s</span><span>${flecha(en(m.d, i))}${t('del')} ${rumbo(en(m.d, i))}</span></div>
  <div class="viento" style="--c:${colorV(s)}">${s < 0 ? t('sinViento') : `${flecha(en(v.d, i))}<span>${vel(en(v.v, i))} ${uVel()} ${rumbo(en(v.d, i))}<br><small>${t('vcal')[s]}${hasta < fin && hasta > i - base ? ` ${t('hasta')} ${hora(hasta)}` : ''}${en(v.r, i) != null ? ` · ${t('rachas')} ${vel(en(v.r, i))}` : ''}</small></span>`}</div>
  <div class="pie">
    <div><span>${t('marea')}${niv != null && sig != null ? ' ' + t((prox ? prox.s > 0 : sig >= niv) ? 'subiendo' : 'bajando') : ''}</span><b>${prox ? t(prox.s > 0 ? 'alta' : 'baja') + ' ' + hora(prox.i) : '–'}</b></div>
    <div><span>${t('agua')}</span><b>${grados(en(m.a, i))}</b></div><div><span>${t('aire')}</span><b>${grados(v && en(v.a, i))}</b></div>
    <div><span>${t('ocaso')}</span><b>${ocaso ? reloj(ocaso) : '–'}</b></div></div>`;
  escena(i);
}

function pintarDias() {
  let html = '';
  for (let k = 0; k < M.DIAS; k++) {
    if (!hayDia(k)) continue;
    const base = medianoche() + k * 24, mejor = M.mejorHora(d, base, k ? 0 : Math.min(indiceAhora() - base, M.horasLuz(d, base)[1])), n = M.nota(d, mejor);
    html += `<button data-i="${mejor}" data-k="${k}" aria-pressed="${k === dia}"><span>${nombreDia(k)}</span><span class="bola" style="--c:${colorN(n)}">${n.toFixed(0)}</span><b>${ola(en(d.mar.h, mejor))}<small> ${uOla()}</small></b><span>${hora(mejor)}</span></button>`;
  }
  $('dias').innerHTML = html;
}

function pintarHoras(mover) {
  const base = medianoche() + dia * 24, [a, b] = M.tramo(d, base), luz = M.horasLuz(d, base), ahora = indiceAhora(), m = d.mar, v = d.viento;
  $('titHoras').textContent = `${t('horas')}, ${idioma ? nombreDia(dia, true) : nombreDia(dia, true).toLowerCase()}`;
  $('leyenda').innerHTML = t('leyenda') + ' ' + t('cal').map((x, k) => `<span><i style="background:var(--v${k})"></i>${x}</span>`).join('');
  $('rotulos').innerHTML = [`${t('ola')} (${uOla()})`, '', t('periodo'), t('viene'), `${t('viento')} (${uVel()})`, `${t('marea')} (${uOla()})`].map(x => `<span>${x}</span>`).join('');
  // Escala mínima de 0,6 m, para que con poca ola también se vean las barras.
  let tope = 0.6;
  for (let k = a; k <= b; k++) tope = Math.max(tope, en(m.h, base + k) || 0);
  const bajo = Math.min(...(m.n || []).filter(x => x != null));
  let html = '';
  for (let k = a; k <= b; k++) {
    const i = base + k, h = en(m.h, i), s = M.vientoEn(d, i), osc = k < luz[0] || k > luz[1];
    html += `<button class="h${osc ? ' osc' : ''}${i < ahora ? ' pasada' : ''}" data-i="${i}" aria-pressed="${i === sel}" style="--c:${colorV(s)}">
    <span class="barra">${ola(h)}<i style="--a:${Math.max(8, (h || 0) / tope * 122).toFixed(0)}px"></i></span><span class="hora">${hora(k)}</span><span class="per">${num(en(m.p, i), 0)} s</span>
    <span class="dir">${flecha(en(m.d, i))}${rumbo(en(m.d, i))}</span><span class="aire">${v ? flecha(en(v.d, i)) + vel(en(v.v, i)) : '–'}</span><span class="niv">${en(m.n, i) == null ? '–' : num((en(m.n, i) - bajo) * (pies ? 3.281 : 1), 1)}</span></button>`;
  }
  $('horas').innerHTML = `<div id="carril">${html}<svg id="curva" aria-hidden="true"></svg></div>`;
  curva(base, a, b);
  const el = $('horas').querySelector('[aria-pressed=true]');
  if (mover && el) $('horas').scrollLeft = el.offsetLeft - 62;
}

function curva(base, a, b) {
  const n = d.mar.n, W = $('carril').clientWidth, paso = W / (b - a + 1), pts = [];
  for (let k = a; k <= b; k++) if (en(n, base + k) != null) pts.push([k, n[base + k]]);
  if (pts.length < 2) return;
  const ys = pts.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
  // Mínimo 40 cm de escala, para no exagerar la marea del Mediterráneo.
  const rango = Math.max(.4, hi - lo), medio = (hi + lo) / 2;
  const X = k => (k - a + .5) * paso, Y = h => 40 - (h - medio) / rango * 32;
  const l = pts.map(([k, h]) => `${X(k).toFixed(1)} ${Y(h).toFixed(1)}`).join('L');
  const marcas = M.extremos(n, base + a, base + b).map(({ i, s }) => `<circle cx="${X(i - base)}" cy="${Y(n[i])}" r="5" fill="${i === sel ? '#00738c' : '#fff'}"/><text x="${X(i - base)}" y="${Y(n[i]) - 10}" text-anchor="middle" font-size="16" fill="${i === sel ? '#062330' : '#fff'}">${t(s > 0 ? 'alta' : 'baja')}</text>`).join('');
  $('curva').innerHTML = `<path d="M${X(pts[0][0])} 66L${l}L${X(pts[pts.length - 1][0])} 66z" fill="#19c8d8" opacity=".25"/><path d="M${l}" fill="none" stroke="#19c8d8" stroke-width="3.500" stroke-linejoin="round"/>${marcas}`;
}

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

// Boyas y webcams de otras webs, de más cerca a más lejos.
function pintarDirecto() {
  const b = d.boya, [, la, lo] = d.pico;
  const cerca = (l, y, x, tope, n) => (l || []).map(c => [M.km(la, lo, c[y], c[x]), c]).filter(c => c[0] < tope).sort((p, q) => p[0] - q[0]).slice(0, n);
  const lejos = k => (k = pies ? k / 1.609 : k, (k < 1 ? '< 1' : num(k, 0)) + (pies ? ' mi' : ' km'));
  const enlace = (url, titulo, sub) => `<a href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(titulo)}</span><small>${esc(sub)}</small></a>`;
  const FUENTES = [['Nuvoler', 'https://www.nuvoler.com/'], ['Camaramar', 'https://www.camaramar.com/webcam/'], ['Comunitat Valenciana', 'https://www.comunitatvalenciana.com/es/']];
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
  $('modelos').innerHTML = `<h2>${t('modelos')}</h2><p style="color:var(--v${s});font-size:24px">${t('coinciden')[s]}</p>` +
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
  document.title = t('titulo');
  document.querySelectorAll('[data-t]').forEach(x => { x.textContent = t(x.dataset.t); });
  Actualidad.pintar(idioma);
  $('playa').textContent = pico[0];
  $('abrir').setAttribute('aria-label', `${t('elegir')}: ${pico[0]}`);
  $('idioma').textContent = idioma ? 'ES' : 'EN';
  $('idioma').setAttribute('aria-label', idioma ? 'Cambiar a español' : 'Switch to English');
  $('media').textContent = t(media ? 'mediaSi' : 'mediaNo');
  $('unidades').textContent = pies ? 'ft, mph, °F' : 'm, km/h, °C';
  $('busca').placeholder = t('buscar'); $('busca').setAttribute('aria-label', t('buscar')); $('cerrar').textContent = t('cerrar');
  const g = fav.some(f => clave(f) === clave(pico));
  $('guardar').setAttribute('aria-pressed', g); $('guardar').setAttribute('aria-label', t(g ? 'quitar' : 'guardar'));
}

function pintar(mover) {
  pintarFijo();
  $('datos').hidden = !d;
  if (!d) { $('ahora').innerHTML = cargando ? `<p class="cuando">${t('cargando')}</p>` : ''; escena(12); return; }
  pintarAhora(); pintarDias(); pintarHoras(mover); pintarExtra(); pintarDirecto(); pintarVientos();
}

function entrar(nuevo) {
  crudo = nuevo;
  d = media ? M.combinar(nuevo) : nuevo;
  // Datos guardados de hace días: ya no llegan hasta hoy.
  if (indiceAhora() < 0 || !hayDia(0)) { d = null; return false; }
  dia = 0; sel = indiceAhora();
  const [a, b] = M.tramo(d, medianoche());
  sel = Math.max(medianoche() + a, Math.min(medianoche() + b, sel));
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

function elegir(p) {
  pico = p; poner('pico', p);
  if ($('buscador').open) $('buscador').close();
  scrollTo(0, 0);
  cargar();
}

// ---- Buscador de playas ----
let filas = [], otras = null;
const plano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
async function traerZonas() {
  if (!zonas) {
    const r = await fetch('playas.json');
    if (!r.ok) throw new Error('playas ' + r.status);
    zonas = await r.json();
  }
  return zonas;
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
    html = r.slice(0, 80).map(x => boton(x[1], x[2])).join('') || `<p>${t('ninguna')}</p>`;
  } else {
    if (fav.length) html += `<h3>${t('favoritas')}</h3>` + fav.map(p => boton(p)).join('');
    html += otras === null ? `<button class="mas" id="mas">${t('mas')} ${esc(pico[0])}</button>` : otras === 0 ? `<p>${t('buscando')}</p>` :
      typeof otras === 'string' ? `<p>${esc(otras)}</p>` : `<h3>${t('mas')} ${esc(pico[0])}</h3>` + otras.map(p => boton(p, num(M.km(pico[1], pico[2], p[1], p[2]) / (pies ? 1.609 : 1), 0) + (pies ? ' mi' : ' km'))).join('');
    html += '<h3></h3>' + zonas.grupos.map(([es, ini, n, ing]) => `<details name="g"><summary>${esc(idioma ? ing : es)}</summary><div>` +
      zonas.zonas.slice(ini, ini + n).map((z, k) => `<details data-z="${ini + k}"><summary>${esc(idioma ? z[1] : z[0])}</summary><div></div></details>`).join('') + '</div></details>').join('');
  }
  $('lista').innerHTML = html;
}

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
$('busca').oninput = () => zonas && pintarLista();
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
      if (p) elegir(p); else avisar(t('gpsLejos'));
    } catch { avisar(t('fallo')); }
  }, () => avisar(t('gpsNo')), { timeout: 15000, maximumAge: 300000 });
};

$('dias').onclick = e => { const b = e.target.closest('button'); if (b) { dia = +b.dataset.k; sel = +b.dataset.i; pintar(true); } };
$('horas').onclick = e => {
  const b = e.target.closest('.h');
  if (!b) return;
  sel = +b.dataset.i;
  const x = $('horas').scrollLeft;
  pintarAhora(); pintarHoras(false); pintarVientos();
  $('horas').scrollLeft = x;
  $('horas').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
};
$('guardar').onclick = () => {
  const c = clave(pico), g = fav.some(f => clave(f) === c);
  fav = g ? fav.filter(f => clave(f) !== c) : [...fav, pico];
  if (!muestra) poner('fav', fav);
  pintarFijo();
};
$('idioma').onclick = () => { idioma = 1 - idioma; poner('idioma', idioma); if (d) avisoFijo(); pintar(true); };
$('media').onclick = () => {
  media = !media; poner('media', media);
  if (d) d = media ? M.combinar(crudo) : crudo;
  pintar(false);
};
$('unidades').onclick = () => { pies = !pies; poner('pies', pies); pintar(true); };

let ancho = 0;
const ro = new ResizeObserver(() => { const w = $('cielo').clientWidth; escena(d ? sel : 12); if (w === ancho) return; ancho = w; if (d) pintarHoras(true); });
ro.observe($('cielo'));

// Al volver a la app, datos nuevos si han pasado 30 minutos.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !cargando && Date.now() - visto > 1800000) cargar(); });
addEventListener('online', () => { if (!cargando) cargar(); });

let instalador = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalador = e; $('botonInstalar').hidden = false; });
$('botonInstalar').onclick = () => { if (instalador) instalador.prompt(); instalador = null; $('botonInstalar').hidden = true; };
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) $('instalar').hidden = true;
if (!muestra && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

fetch('enlaces.json').then(r => r.ok ? r.json() : null).then(x => { enlaces = x; if (d) pintarDirecto(); }).catch(() => {});
cargar();
}
