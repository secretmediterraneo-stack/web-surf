# Junta paginas.txt con las playas de public/playas.json y cuatro años de olas de Open-Meteo, y escribe servidor/paginas.json.
# Uso: python3 herramientas/paginas.py [copia de datos ya bajados.json]
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DESDE, HASTA = '2022-01-01', '2025-12-31'
zonas = json.loads((RAIZ / 'public/playas.json').read_text())['zonas']
# Solo Castellón, Valencia y Alicante, para no confundir nombres repetidos.
picos = {p[0]: p for z in zonas if z[1] in ('Castellón', 'Valencia', 'Alicante') for p in z[2]}
copia = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/tmp/olas.json')
olas = json.loads(copia.read_text()) if copia.exists() else {}


def bajar(p):
    q = dict(latitude=p[1], longitude=p[2], daily='wave_height_max,wave_direction_dominant,wave_period_max', start_date=DESDE, end_date=HASTA, timezone='Europe/Madrid')
    with urllib.request.urlopen('https://marine-api.open-meteo.com/v1/marine?' + urllib.parse.urlencode(q), timeout=60) as r:
        return json.load(r)['daily']


def angulo(a, b):
    d = abs(a - b) % 360
    return min(d, 360 - d)


def clima(d, mira):
    """Días con olas de 1 m o más que entran en la playa: media al año, por mes, y de dónde y con qué periodo llegan."""
    años = int(HASTA[:4]) - int(DESDE[:4]) + 1
    dias = [(t, g, p) for t, h, g, p in zip(d['time'], d['wave_height_max'], d['wave_direction_dominant'], d['wave_period_max'])
            if h is not None and g is not None and h >= 1 and angulo(g, mira) <= 95]
    meses, rumbos = [0] * 12, [0] * 8
    for t, g, _ in dias:
        meses[int(t[5:7]) - 1] += 1
        rumbos[int((g + 22.5) // 45) % 8] += 1
    ps = sorted(p for *_, p in dias if p is not None)
    return {'dias': round(len(dias) / años), 'meses': [round(m / años, 1) for m in meses], 'rumbo': rumbos.index(max(rumbos)), 'periodo': round(ps[len(ps) // 2])}


provincias = []
for l in (RAIZ / 'herramientas/paginas.txt').read_text().splitlines():
    if l.startswith('['):
        provincias.append({'nombre': l[1:-1], 'playas': []})
    elif '|' in l and not l.startswith('#'):
        ruta, nombre, clave, municipio, donde = (c.strip() for c in l.split('|'))
        pico = picos[clave]
        if ruta not in olas:
            olas[ruta] = bajar(pico)
            copia.write_text(json.dumps(olas))
            time.sleep(3)
        provincias[-1]['playas'].append({'ruta': ruta, 'nombre': nombre, 'municipio': municipio, 'donde': donde, 'pico': pico, **clima(olas[ruta], pico[3])})

rutas = [p['ruta'] for v in provincias for p in v['playas']]
assert len(rutas) == len(set(rutas)), 'direcciones repetidas'
(RAIZ / 'servidor/paginas.json').write_text(json.dumps(provincias, ensure_ascii=False, indent=1).replace('\n     ', ' ').replace('\n    ]', ']') + '\n')
print(len(rutas), 'páginas')
