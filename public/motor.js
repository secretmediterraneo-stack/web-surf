// Cálculos y fuentes de datos, pasados de la app de Garmin (Datos.mc, Picos.mc y Util.mc).
// Un pico es [nombre, latitud, longitud, hacia dónde mira la playa en grados (-1 si no se sabe)].
const Motor = (() => {
  const MAR = 'https://marine-api.open-meteo.com/v1/marine';
  const AIRE = 'https://api.open-meteo.com/v1/forecast';
  // Las boyas no dejan que las lea otra web: las pide servidor/index.js.
  const BOYAS = 'api/boya?id=';
  const NOAA = 'api/noaa';
  const OSM = 'https://cdn.jsdelivr.net/gh/andresbravog/surf-spots@76dd23922f3d552a6b82c0c0d3186307146860b6/data/';
  // Hasta donde llegan juntos la ola, el periodo y la marea en Open-Meteo.
  const DIAS = 10;
  // Mismo orden que TEXTOS.paises.
  const VIENTOS = ['icon_seamless', 'meteofrance_seamless', 'ecmwf_ifs025', 'gfs_seamless'];

  const en = (serie, i) => (serie && i >= 0 && i < serie.length ? serie[i] : null);
  const rad = g => g * Math.PI / 180;

  function km(lat1, lon1, lat2, lon2) {
    const a = Math.sin(rad(lat2 - lat1) / 2), b = Math.sin(rad(lon2 - lon1) / 2);
    const h = a * a + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * b * b;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  // Diferencia entre dos rumbos, de 0 a 180 grados.
  function angulo(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }

  // 2 terral, 1 lateral, 0 de mar, -1 si no se sabe.
  function tipoViento(pico, dir) {
    if (dir == null || pico[3] < 0) return -1;
    const d = angulo(dir, pico[3]);
    return d <= 60 ? 0 : d >= 135 ? 2 : 1;
  }

  // Viento para surfear: 0 bueno, 1 regular, 2 malo, -1 sin dato. v en km/h.
  function semaforo(t, v) {
    if (v == null) return -1;
    if (v < 8) return 0;
    if (t === 2) return v < 35 ? 0 : v < 50 ? 1 : 2;
    if (t === 0) return v < 13 ? 1 : 2;
    return v < 18 ? 1 : 2;
  }

  function vientoEn(d, i) {
    if (!d.viento) return -1;
    return semaforo(tipoViento(d.pico, en(d.viento.d, i)), en(d.viento.v, i));
  }

  // Nota de 0 a 10: tamaño (hasta 5), periodo (hasta 3) y viento (hasta 2).
  function nota(d, i) {
    const { mar, viento, pico } = d;
    const h = en(mar.h, i);
    if (h == null || h < 0.3) return 0;
    let n = h < 1.2 ? (h - 0.2) * 5 : h < 2.5 ? 5 : h < 4 ? 5 - (h - 2.5) * 2 : 1;
    const p = en(mar.p, i);
    if (p != null && p > 4) n += p > 8 ? 3 : (p - 4) * 0.75;
    const o = en(mar.d, i);
    // Si la ola viene de tierra o muy cruzada, a la playa llega mucho menos.
    if (o != null && pico[3] >= 0 && angulo(o, pico[3]) > 95) n *= 0.4;
    const v = viento ? en(viento.v, i) : null;
    if (v != null) {
      const t = tipoViento(pico, en(viento.d, i));
      if (v < 8) n += 2;
      else if (t === 2) n += v < 28 ? 2 : 0.5;
      else if (t === 0) n += v < 14 ? 0.5 : v < 22 ? -1 : -2.5;
      else n += v < 12 ? 1 : v < 18 ? 0 : -1.5;
      // Con mal viento el día nunca sale en verde.
      if (n > 4 && semaforo(t, v) === 2) n = 4;
    }
    return Math.max(0, Math.min(10, n));
  }

  // Estrellas sobre 5: las que hay y las que habría sin el viento en contra (como en Magicseaweed).
  function estrellas(d, i) {
    const n = Math.round(nota(d, i) / 2);
    if (!d.viento || en(d.viento.v, i) == null) return [n, n];
    return [n, Math.max(n, Math.round(nota({ ...d, viento: { v: d.viento.v.map(() => 0), d: [] } }, i) / 2))];
  }

  // Fuerza de la ola en kJ, en la escala de Surfline: 4,4 pies y 17 s son 680 kJ; 1 pie y 10 s, 12 kJ.
  // Eso da 1,3 × altura² × periodo de pico²; Open-Meteo da el periodo medio, unas 1,19 veces menor: 1,3 × 1,19² = 1,85.
  // Si la ola llega de lado o de tierra (más de 60 grados), a la playa entra menos: baja hasta una quinta parte a 120.
  function fuerza(d, i) {
    const h = en(d.mar.h, i), p = en(d.mar.p, i), o = en(d.mar.d, i);
    if (h == null || p == null) return null;
    const g = o == null || d.pico[3] < 0 ? 0 : angulo(o, d.pico[3]);
    return 1.85 * h * h * p * p * Math.max(0.2, Math.min(1, 1 - (g - 60) / 75));
  }

  // Cortes de las guías de Surf-Forecast. 0 floja, 1 media, 2 alta, 3 muy alta, -1 sin dato.
  const nivelFuerza = f => f == null ? -1 : f < 100 ? 0 : f < 300 ? 1 : f < 1000 ? 2 : 3;

  // Hora local, con minutos, de amanecer ('s') u ocaso ('p') del día que empieza en base.
  function horaSol(d, clave, base) {
    const t = d.viento ? en(d.viento[clave], base / 24) : null;
    return t == null ? null : (t - d.mar.t) / 3600 - base;
  }

  // Primera y última hora en punto con luz.
  function horasLuz(d, base) {
    const sale = horaSol(d, 's', base), pone = horaSol(d, 'p', base);
    if (sale == null || pone == null) return [8, 18];
    const a = Math.max(0, Math.ceil(sale)), b = Math.min(23, Math.trunc(pone));
    return b - a < 4 ? [8, 18] : [a, b];
  }

  // Horas que se enseñan: con luz, una antes y dos después.
  function tramo(d, base) {
    const [a, b] = horasLuz(d, base);
    return [Math.max(0, a - 1), Math.min(23, b + 2)];
  }

  function mejorHora(d, base, desde = 0) {
    const [a, b] = horasLuz(d, base);
    const ini = Math.max(desde, a);
    let mejor = base + ini;
    for (let k = ini; k <= b; k++) if (nota(d, base + k) > nota(d, mejor)) mejor = base + k;
    return mejor;
  }

  // Posición de un momento en una serie horaria que empieza en t0; -1 si está fuera.
  function indice(t0, n, ahora) {
    const i = Math.floor((ahora - t0) / 3600);
    return i === -1 ? 0 : i >= 0 && i < n ? i : -1;
  }

  // Horas de marea alta (s = 1) y baja (s = -1) entre dos posiciones. Se alternan siempre,
  // y los vaivenes de menos de 4 cm no cuentan.
  function extremos(n, ini, fin) {
    const r = [];
    if (!n) return r;
    let hi = -1, lo = -1, s = 0;
    n.forEach((x, k) => {
      if (x == null) return;
      if (hi < 0 || x > n[hi]) hi = k;
      if (lo < 0 || x < n[lo]) lo = k;
      if (s >= 0 && n[hi] - x >= 0.04) { if (hi > 0) r.push({ i: hi, s: 1 }); s = -1; lo = k; hi = k; }
      else if (s <= 0 && x - n[lo] >= 0.04) { if (lo > 0) r.push({ i: lo, s: -1 }); s = 1; hi = k; lo = k; }
    });
    return r.filter(e => e.i >= ini && e.i <= fin);
  }

  // Momento de la pleamar o bajamar, en horas con decimales, y su altura: la parábola que pasa por la hora y sus vecinas.
  function punta(n, i) {
    const a = en(n, i - 1), b = n[i], c = en(n, i + 1);
    if (a == null || c == null) return [i, b];
    const k = a - 2 * b + c, x = k ? Math.max(-.5, Math.min(.5, (a - c) / (2 * k))) : 0;
    return [i + x, b - (a - c) * x / 4];
  }

  const LISTA_BOYAS = [
    ['BUOY_CDCR_WAVE', 'Cap de Creus', 42.321, 3.350],
    ['BUOY_TORD_WAVE', 'Tordera', 41.600, 2.770],
    ['BUOY_TARR_WAVE', 'Tarragona', 41.076, 1.347],
    ['BUOY_TORT_WAVE', 'Cap Tortosa', 40.715, 0.985]];

  // Boya de ICATMAR a menos de 70 km, o null.
  function boyaCerca(lat, lon) {
    const [b] = LISTA_BOYAS.map(x => [km(lat, lon, x[2], x[3]), x]).sort((x, y) => x[0] - y[0]);
    return b[0] < 70 ? b[1] : null;
  }

  async function json(url, params) {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 20000);
    try {
      const r = await fetch(params ? url + '?' + new URLSearchParams(params) : url, { signal: corte.signal });
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { codigo: r.status });
      return await r.json();
    } finally { clearTimeout(reloj); }
  }

  // El modelo alemán tiene una versión fina para Europa y otra para todo el mundo.
  const aleman = p => (p[1] > 30.5 && p[1] < 66 && p[2] > -10.5 && p[2] < 42 ? 'ewam' : 'gwam');
  // Donde llega AROME (1,5 km), ve mejor las brisas de costa.
  const hayFino = p => p[1] > 37.6 && p[1] < 46 && p[2] > -11.8 && p[2] < 15.8;

  // Descarga todo lo de una playa. Sin mar no hay previsión; lo demás puede faltar.
  async function cargar(pico) {
    const base = { latitude: pico[1].toFixed(4), longitude: pico[2].toFixed(4), timeformat: 'unixtime', timezone: 'auto' };
    const nada = () => null;
    const cercaDe = lista => lista.map(x => [km(pico[1], pico[2], x[1], x[2]), x]).filter(x => x[0] < 100).sort((x, y) => x[0] - y[0])[0];
    const b = boyaCerca(pico[1], pico[2]);
    const [m, v, f, md, by, vs] = await Promise.all([
      json(MAR, { ...base, hourly: 'wave_height,wave_period,wave_direction,sea_surface_temperature,sea_level_height_msl', forecast_days: DIAS }),
      json(AIRE, { ...base, hourly: 'wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m', daily: 'sunrise,sunset', cell_selection: 'nearest', forecast_days: DIAS }).catch(nada),
      hayFino(pico) ? json(AIRE, { ...base, hourly: 'wind_speed_10m,wind_direction_10m', models: 'meteofrance_seamless', cell_selection: 'nearest', forecast_days: 2 }).catch(nada) : null,
      json(MAR, { ...base, hourly: 'wave_height', models: aleman(pico) + ',meteofrance_wave,ecmwf_wam,ncep_gfswave016', forecast_days: DIAS }).catch(nada),
      b ? json(BOYAS + b[0]).catch(nada) : json(NOAA).catch(nada),
      json(AIRE, { ...base, hourly: 'wind_speed_10m,wind_direction_10m', models: VIENTOS.join(), cell_selection: 'nearest', forecast_days: DIAS }).catch(nada)]);

    const h = m.hourly;
    if (!h || !h.wave_height || h.wave_height[0] == null) throw Object.assign(new Error('sin mar'), { sinMar: true });
    const d = {
      pico, ts: Math.floor(Date.now() / 1000), viento: null, vientos: null, modelos: null, boya: null,
      mar: { o: m.utc_offset_seconds, t: h.time[0], h: h.wave_height, p: h.wave_period, d: h.wave_direction, a: h.sea_surface_temperature, n: h.sea_level_height_msl }
    };
    if (v && v.hourly) {
      const w = v.hourly;
      d.viento = { t: w.time[0], v: w.wind_speed_10m, r: w.wind_gusts_10m, d: w.wind_direction_10m, a: w.temperature_2m, s: v.daily?.sunrise, p: v.daily?.sunset };
      if (f && f.hourly && f.hourly.time[0] === d.viento.t) {
        f.hourly.wind_speed_10m.forEach((x, i) => {
          const g = f.hourly.wind_direction_10m[i];
          if (x != null && g != null && i < d.viento.v.length) { d.viento.v[i] = x; d.viento.d[i] = g; }
        });
      }
    }
    if (md && md.hourly) {
      const w = md.hourly;
      d.modelos = { t: w.time[0], f: [aleman(pico), 'meteofrance_wave', 'ecmwf_wam', 'ncep_gfswave016'].map(x => w['wave_height_' + x]) };
    }
    if (vs && vs.hourly) {
      const w = vs.hourly;
      d.vientos = { t: w.time[0], v: VIENTOS.map(x => w['wind_speed_10m_' + x]), d: VIENTOS.map(x => w['wind_direction_10m_' + x]) };
    }
    const fila = b && by && by.table && by.table.rows.filter(x => x[1] > 0).pop(); // a veces la boya manda una fila de ceros por error
    if (fila) d.boya = { f: 'ICATMAR', n: b[1], z: Date.parse(fila[0]) / 1000, h: fila[1], p: fila[2], d: fila[3] };
    // Fuera de Cataluña, la boya de la NOAA más cercana: [número, lat, lon, hora, altura, periodo, dirección].
    const lejos = !b && by && Array.isArray(by) ? cercaDe(by) : null;
    if (lejos) d.boya = { f: 'NOAA', n: lejos[1][0], z: lejos[1][3], h: lejos[1][4], p: lejos[1][5], d: lejos[1][6], u: 'https://www.ndbc.noaa.gov/station_page.php?station=' + lejos[1][0] };
    return d;
  }

  // Media de los modelos de olas, hora a hora. Hacen falta dos por lo menos; si no, queda la previsión normal.
  function combinar(d) {
    const md = d.modelos;
    if (!md || md.t !== d.mar.t) return d;
    const h = d.mar.h.map((x, i) => {
      const v = md.f.map(f => en(f, i)).filter(y => y != null);
      return v.length > 1 ? v.reduce((a, b) => a + b) / v.length : x;
    });
    return { ...d, mar: { ...d.mar, h } };
  }

  // Las 30 playas de OpenStreetMap más cercanas. Al servidor solo llega el cuadrado de 2 grados.
  async function masPlayas(lat, lon) {
    const c = x => Math.floor(x / 2) * 2;
    let filas;
    try { filas = await json(`${OSM}${c(lat)}_${c(lon)}.json`); }
    catch (e) { if (e.codigo === 404) return []; throw e; }
    return filas.map(f => {
      const g = Math.trunc(Math.atan2((f[5] - f[3]) * Math.cos(rad(f[2])), f[4] - f[2]) * 180 / Math.PI);
      return [String(f[0]), +f[2], +f[3], g < 0 ? g + 360 : g];
    }).sort((a, b) => km(lat, lon, a[1], a[2]) - km(lat, lon, b[1], b[2])).slice(0, 30);
  }

  // Playas para comparar: repartidas hasta 100 km. Las muy juntas y que miran al mismo lado tienen
  // la misma previsión, así que solo va la más cercana. `fijas` entran siempre.
  function vecinas(lista, fijas, lat, lon, max = 20) {
    const a = p => km(lat, lon, p[1], p[2]);
    const cerca = lista.filter(p => p[3] >= 0).map(p => [a(p), p]).filter(x => x[0] <= 100).sort((x, y) => x[0] - y[0]);
    const ini = fijas.filter(p => a(p) <= 100).slice(0, 8);
    let r = ini;
    for (let f = 1; f < 40; f *= 1.25) {
      r = [...ini];
      for (const [k, p] of cerca) {
        const hueco = (1.5 + k * 0.1) * f;
        if (r.every(q => { const x = km(p[1], p[2], q[1], q[2]); return x > hueco || (x > hueco * 0.4 && q[3] >= 0 && angulo(p[3], q[3]) > 45); })) r.push(p);
        if (r.length > max) break;
      }
      if (r.length <= max) break;
    }
    return r.slice(0, max);
  }

  // Olas y viento de varias playas en dos peticiones, con los mismos modelos que cargar().
  async function comparar(playas, dias = 5) {
    const base = { latitude: playas.map(p => p[1].toFixed(4)).join(), longitude: playas.map(p => p[2].toFixed(4)).join(), timeformat: 'unixtime', timezone: 'auto', forecast_days: dias };
    const olas = [aleman(playas[0]), 'meteofrance_wave', 'ecmwf_wam', 'ncep_gfswave016'];
    const [m, v] = await Promise.all([
      json(MAR, { ...base, hourly: 'wave_height,wave_period,wave_direction', models: 'best_match,' + olas }),
      json(AIRE, { ...base, hourly: 'wind_speed_10m,wind_direction_10m', models: 'best_match,meteofrance_seamless', cell_selection: 'nearest' }).catch(() => null)]);
    const lista = x => (x ? Array.isArray(x) ? x : [x] : []), ms = lista(m), vs = lista(v);
    // La previsión normal llega como «..._best_match» o «..._marine_best_match», según la fuente.
    const normal = (h, k) => h[Object.keys(h).find(x => x.startsWith(k + '_') && x.endsWith('best_match'))];
    return playas.map((pico, n) => {
      const h = ms[n]?.hourly, w = vs[n]?.hourly, alto = h && normal(h, 'wave_height');
      if (!alto || alto[0] == null) return null;
      const d = { pico, viento: null, mar: { t: h.time[0], h: alto, p: normal(h, 'wave_period'), d: normal(h, 'wave_direction') }, modelos: { t: h.time[0], f: olas.map(x => h['wave_height_' + x]) } };
      if (w && w.time[0] === d.mar.t) {
        const fv = w.wind_speed_10m_meteofrance_seamless, fd = w.wind_direction_10m_meteofrance_seamless;
        const fino = i => i < 48 && hayFino(pico) && en(fv, i) != null && en(fd, i) != null;
        d.viento = { v: normal(w, 'wind_speed_10m').map((x, i) => fino(i) ? fv[i] : x), d: normal(w, 'wind_direction_10m').map((x, i) => fino(i) ? fd[i] : x) };
      }
      return d;
    }).filter(Boolean);
  }

  // La playa más cercana de una lista, o null si todas están a más de 100 km.
  function masCercana(lista, lat, lon) {
    let mejor = null, menos = 100;
    for (const p of lista) { const x = km(lat, lon, p[1], p[2]); if (x < menos) { menos = x; mejor = p; } }
    return mejor;
  }

  return { DIAS, aleman, en, km, angulo, tipoViento, semaforo, vientoEn, nota, estrellas, fuerza, nivelFuerza, horaSol, horasLuz, tramo, mejorHora, indice, extremos, punta, boyaCerca, cargar, combinar, masPlayas, masCercana, vecinas, comparar };
})();
if (typeof module !== 'undefined') module.exports = Motor;
