# Escribe servidor/paginas.json: junta paginas.txt (Comunitat Valenciana) y paginas-mas.txt (resto de zonas de habla española)
# con las playas de public/playas.json y los días de olas de Open-Meteo.
# Lo ya calculado se conserva: solo se piden datos de las playas nuevas. Si Open-Meteo corta por su límite diario,
# las que falten salen sin ese apartado; al volver a ejecutar el guion se completan.
# Uso: python3 herramientas/paginas.py [datos ya bajados, {"lat,lon": respuesta}]
import json, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / 'servidor/paginas.json'
AÑOS = (2024, 2025)
zonas = {z[0]: z[2] for z in json.loads((RAIZ / 'public/playas.json').read_text())['zonas']}
bajados = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else {}
hechos = {}
if DESTINO.exists():
    for r in json.loads(DESTINO.read_text()):
        for p in r['playas']:
            if p.get('clima'):
                hechos[tuple(p['pico'][1:4])] = p['clima']


def slug(s):
    s = unicodedata.normalize('NFD', s.lower())
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r"[\u0300-\u036f'’]", '', s)).strip('-')


def angulo(a, b):
    d = abs(a - b) % 360
    return min(d, 360 - d)


def resumir(d, mira, tope):
    """Días con olas que vienen a menos de `tope` grados del frente de la playa. El tamaño que se cuenta sube donde casi siempre hay un metro."""
    años = sorted({int(t[:4]) for t in d['time']})
    for umbral in (1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3):
        dias = [(t, g, p) for t, h, g, p in zip(d['time'], d['wave_height_max'], d['wave_direction_dominant'], d['wave_period_max'])
                if h is not None and g is not None and h >= umbral and angulo(g, mira) <= tope]
        if len(dias) / len(años) <= 220:
            break
    if len(dias) < 10 * len(años):
        return None
    meses, rumbos = [0] * 12, [0] * 8
    for t, g, _ in dias:
        meses[int(t[5:7]) - 1] += 1
        rumbos[int((g + 22.5) // 45) % 8] += 1
    ps = sorted(p for *_, p in dias if p is not None)
    return {'años': [años[0], años[-1]], 'umbral': umbral, 'dias': round(len(dias) / len(años)), 'meses': [round(m / len(años), 1) for m in meses],
            'rumbo': rumbos.index(max(rumbos)), 'periodo': round(ps[len(ps) // 2])}


sin_limite = len(sys.argv) < 2


def clima(pico, tope):
    global sin_limite
    if tuple(pico[1:4]) in hechos:
        return hechos[tuple(pico[1:4])]
    for k, d in bajados.items():
        a, b = map(float, k.split(','))
        if abs(a - pico[1]) < .025 and abs(b - pico[2]) < .03:
            return resumir(d, pico[3], tope)
    if not sin_limite:
        return None
    q = dict(latitude=pico[1], longitude=pico[2], daily='wave_height_max,wave_direction_dominant,wave_period_max',
             start_date=f'{AÑOS[0]}-01-01', end_date=f'{AÑOS[1]}-12-31', timezone='auto')
    try:
        with urllib.request.urlopen('https://marine-api.open-meteo.com/v1/marine?' + urllib.parse.urlencode(q), timeout=60) as r:
            bajados[f'{pico[1]},{pico[2]}'] = json.load(r)['daily']
    except urllib.error.HTTPError as e:
        print('Open-Meteo no da más datos por ahora:', e.code)
        sin_limite = False
        return None
    time.sleep(6)
    return clima(pico, tope)


def lineas(f):
    return [l.strip() for l in (RAIZ / 'herramientas' / f).read_text().splitlines() if l.strip() and l[0] != '#']


regiones = []
for l in lineas('paginas.txt'):
    if l[0] == '[':
        n = l[1:-1]
        regiones.append({'ruta': slug(n), 'nombre': n, 'en': n, 'grupo': 'España', 'vientos': True, 'playas': []})
        # El nombre valenciano de la zona en playas.json.
        suyas = [zonas[z] for z in ('Castelló', 'València', 'Alacant')]
        continue
    ruta, nombre, clave, _, donde = (c.strip() for c in l.split('|'))
    pico = next(p for z in suyas for p in z if p[0] == clave)
    regiones[-1]['playas'].append({'ruta': ruta, 'nombre': nombre, 'titulo': nombre, 'donde': donde, 'pico': pico})
for l in lineas('paginas-mas.txt'):
    c = [x.strip() for x in l.strip('[]').split('|')]
    if l[0] == '[':
        regiones.append({'ruta': slug(c[0]), 'nombre': c[0], 'en': c[1], 'grupo': c[2], 'vientos': len(c) > 4, 'playas': []})
        suyas = [zonas[z] for z in c[3].split(',')]
        continue
    r, (nombre, clave, lugar) = regiones[-1], c
    pico = next(p for z in suyas for p in z if p[0] == clave)
    r['playas'].append({'nombre': nombre, 'titulo': nombre if r['nombre'] in nombre else f"{nombre}, {r['nombre']}",
                        'donde': f'Está en {lugar}' + ('.' if r['nombre'] in lugar else f" ({r['nombre']})."), 'pico': pico})

usadas = {r['ruta'] for r in regiones} | {p['ruta'] for r in regiones for p in r['playas'] if 'ruta' in p}
for r in regiones:
    for p in r['playas']:
        if 'ruta' not in p:
            s = slug(p['nombre'])
            p['ruta'] = f"{s}-{r['ruta']}" if s in usadas else s
            assert p['ruta'] not in usadas, p
            usadas.add(p['ruta'])
        # En el Mediterráneo se descartan las olas que salen de tierra. En el océano la marejada dobla puntas y entra igual: se cuentan todas.
        p['clima'] = clima(p['pico'], 95 if r['vientos'] else 180)

j = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
DESTINO.write_text('[\n' + ',\n'.join(j({**r, 'playas': 0})[:-2] + '[\n' + ',\n'.join(j(p) for p in r['playas']) + '\n]}' for r in regiones) + '\n]\n')
todas = [p for r in regiones for p in r['playas']]
print(len(todas), 'páginas;', sum(not p['clima'] for p in todas), 'sin días de olas')
