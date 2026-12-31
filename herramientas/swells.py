# Prepara los datos del mapa de swells a partir del modelo de olas GFS-Wave de la NOAA (dominio público).
# Lo ejecuta GitHub cuatro veces al día (.github/workflows/swells.yml). Uso: python3 herramientas/swells.py carpeta [AAAAMMDDHH]
# En cada punto queda el swell con más energía (altura² × periodo²) de los tres que separa el modelo. Donde no hay ninguno queda el mar de viento, marcado.
#
# Si cambia el formato, cambia también el nombre del archivo (swells2-) aquí, en swells.yml y en servidor/swells.js.
# Archivo: "SW01", tamaño del índice (uint32), índice en JSON y los momentos uno detrás de otro, cada uno comprimido con gzip.
# Cada momento son las mallas de MALLAS, y cada malla tres planos de un byte por punto: altura (dm), periodo (décimas de segundo) y
# dirección de la que viene (en pasos de 3°, más 120 si es mar de viento). 255 en altura es tierra, hielo o sin datos.
import datetime as dt, gzip, json, re, struct, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import eccodes, numpy as np

BASE = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{d}/{h}/wave/gridded/gfswave.t{h}z.global.0p25.f{f:03d}.grib2'
HORAS = range(0, 193, 6)
# [latitud del borde norte, longitud del borde oeste, paso, filas, columnas]. La primera es el mundo entero; la segunda, España y el Mediterráneo con más detalle.
MALLAS = [[80, -180, 1, 159, 360], [46, -20, .25, 73, 229]]
VACIO = 255


def bajar(url, rango=None):
    for intento in range(4):
        try:
            p = urllib.request.Request(url, headers={'Range': 'bytes=%s-%s' % rango} if rango else {})
            with urllib.request.urlopen(p, timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404) or intento == 3:
                raise
        except OSError:
            if intento == 3:
                raise
        time.sleep(3 * (intento + 1))


def ultima():
    """La última pasada del modelo que ya está completa."""
    t = dt.datetime.now(dt.timezone.utc)
    t = t.replace(hour=t.hour // 6 * 6, minute=0, second=0, microsecond=0)
    for _ in range(8):
        try:
            bajar(BASE.format(d=t.strftime('%Y%m%d'), h=t.strftime('%H'), f=HORAS[-1]) + '.idx')
            return t
        except urllib.error.HTTPError:
            t -= dt.timedelta(hours=6)
    raise SystemExit('No hay ninguna pasada completa')


def campo(datos):
    g = eccodes.codes_new_from_message(datos)
    try:
        eccodes.codes_set(g, 'missingValue', 9999)
        esperado = {'Ni': 1440, 'Nj': 721, 'latitudeOfFirstGridPointInDegrees': 90, 'longitudeOfFirstGridPointInDegrees': 0, 'jScansPositively': 0}
        for k, v in esperado.items():
            if eccodes.codes_get(g, k) != v:
                raise SystemExit(f'La malla de la NOAA ha cambiado: {k}')
        v = eccodes.codes_get_values(g).reshape(721, 1440)
    finally:
        eccodes.codes_release(g)
    return np.where(v >= 9998, np.nan, v)


def momento(url):
    lineas = [l.split(':') for l in bajar(url + '.idx').decode().split('\n') if l]
    donde = {}
    for i, l in enumerate(lineas):
        n = re.match(r'(\d) in sequence', l[4])
        if n and l[3] in ('SWELL', 'SWPER', 'SWDIR'):
            k = l[3], int(n[1])
        elif l[3] in ('WVHGT', 'WVPER', 'WVDIR'):
            k = l[3], 0
        else:
            continue
        donde[k] = (l[1], int(lineas[i + 1][1]) - 1 if i + 1 < len(lineas) else '')
    c = {k: campo(bajar(url, r)) for k, r in donde.items()}
    if len(c) != 12:
        raise SystemExit(f'Faltan datos en {url}')
    h, p, d = (np.stack([c[k, n] for n in (1, 2, 3)]) for k in ('SWELL', 'SWPER', 'SWDIR'))
    bien = np.isfinite(h) & np.isfinite(p) & np.isfinite(d)
    e = np.where(bien, h * h * p * p, -1)
    cual = e.argmax(0)[None]
    h, p, d = (np.take_along_axis(x, cual, 0)[0] for x in (h, p, d))
    # Sin swell separado (en mitad de un temporal, por ejemplo): el mar de viento, que es donde nacen los swells.
    vh, vp, vd = (c[k, 0] for k in ('WVHGT', 'WVPER', 'WVDIR'))
    swell = e.max(0) >= 0
    viento = ~swell & np.isfinite(vh) & np.isfinite(vp) & np.isfinite(vd)
    h, p, d = (np.where(viento, a, b) for a, b in ((vh, h), (vp, p), (vd, d)))
    return h, p, d, swell | viento, viento


def ensanchar(planos, vuelta):
    """Copia los puntos de mar una casilla hacia la costa, para que el color llegue hasta la orilla (la tierra se dibuja encima)."""
    h = planos[0]
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
        movidos = [np.roll(x, (dy, dx), (0, 1)) for x in planos]
        m = movidos[0]
        if dy: m[0 if dy > 0 else -1] = VACIO
        if dx and not vuelta: m[:, 0 if dx > 0 else -1] = VACIO
        if (dy, dx) == (0, 1): r = [x.copy() for x in planos]
        toca = (r[0] == VACIO) & (m != VACIO)
        for a, b in zip(r, movidos): a[toca] = b[toca]
    return r


def empaquetar(h, p, d, mar, viento):
    trozos = []
    for norte, oeste, paso, filas, columnas in MALLAS:
        y = ((90 - norte + np.arange(filas) * paso) * 4).round().astype(int)
        x = ((oeste + np.arange(columnas) * paso) * 4).round().astype(int) % 1440
        s = np.ix_(y, x)
        m = mar[s]
        con = lambda v, tope: np.where(m, np.clip(np.nan_to_num(v[s]).round(), 0, tope), VACIO).astype(np.uint8)
        planos = [con(h * 10, 254), con(p * 10, 254), con((d % 360) / 3, 120) % 120 + viento[s] * np.uint8(120)]
        planos[2][~m] = 0
        trozos += [x.tobytes() for x in ensanchar(planos, columnas * paso == 360)]
    return gzip.compress(b''.join(trozos), 9, mtime=0)


def main():
    carpeta = Path(sys.argv[1])
    t = dt.datetime.strptime(sys.argv[2], '%Y%m%d%H').replace(tzinfo=dt.timezone.utc) if len(sys.argv) > 2 else ultima()
    destino = carpeta / f'swells2-{t:%Y%m%d%H}.bin'
    with ThreadPoolExecutor(4) as grupo:
        cuadros = list(grupo.map(lambda f: empaquetar(*momento(BASE.format(d=t.strftime('%Y%m%d'), h=t.strftime('%H'), f=f))), HORAS))
    indice = json.dumps({'inicio': int(t.timestamp()), 'horas': list(HORAS), 'mallas': MALLAS, 'largos': [len(c) for c in cuadros]}, separators=(',', ':')).encode()
    carpeta.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(b'SW01' + struct.pack('<I', len(indice)) + indice + b''.join(cuadros))
    print(destino)


main()
