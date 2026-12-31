# Escribe public/fichas.json: de qué es cada playa de public/playas.json (arena, cantos, roca), según la etiqueta «surface» de OpenStreetMap (ODbL).
# Es lo que hay en la playa, no el fondo donde rompe la ola. Las playas sin etiqueta no salen.
# «localismo» se escribe a mano y el guion lo conserva: {"lat,lon": nivel}, con 0 bajo, 1 medio y 2 alto; solo con información fiable.
# Uso: python3 herramientas/orillas.py [respuesta ya bajada, .tsv]
import collections, json, math, re, sys, unicodedata, urllib.parse, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / 'public/fichas.json'
CONSULTA = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?n (geof:centroid(?w) AS ?c) WHERE { ?x osmkey:natural "beach" . ?x osmkey:surface ?s .
?x geo:hasGeometry/geo:asWKT ?w . OPTIONAL { ?x osmkey:name ?n } }'''
# 0 arena, 1 cantos o grava, 2 roca, 3 arena y piedras.
TIPOS = {'sand': 0, 'fine_sand': 0, 'pebblestone': 1, 'gravel': 1, 'fine_gravel': 1, 'shingle': 1, 'pebbles': 1, 'stone': 1, 'cobblestone': 1, 'unhewn_cobblestone': 1,
         'rock': 2, 'rocky': 2, 'rocks': 2, 'bare_rock': 2, 'sand/gravel/stones': 3, 'sand;rock': 3, 'sand;gravel': 3, 'sand;pebblestone': 3}
# Palabras que no distinguen una playa de otra.
COMUNES = {'playa', 'platja', 'praia', 'plage', 'beach', 'cala', 'de', 'del', 'la', 'el', 'les', 'los', 'las', 'els', 'the', 'of', 'da', 'do', 'des', 'du', 'l', 'd', 'a', 'o'}


def palabras(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(c))
    return set(re.findall(r'\w+', s)) - COMUNES


def km(a, b, c, d):
    return math.hypot(a - c, (b - d) * math.cos(math.radians(a))) * 111.2


pide = urllib.request.Request('https://qlever.dev/api/osm-planet', data=urllib.parse.urlencode({'query': CONSULTA}).encode(), headers={'Accept': 'text/tab-separated-values'})
texto = Path(sys.argv[1]).read_text() if len(sys.argv) > 1 else urllib.request.urlopen(pide, timeout=60).read().decode()
casillas = collections.defaultdict(list)
for l in texto.splitlines()[1:]:
    s, n, c = l.split('\t')
    s, m = s.strip('"'), re.search(r'POINT\(([-\d.eE]+) ([-\d.eE]+)\)', c)
    if s in TIPOS and m:
        lo, la = map(float, m.groups())
        casillas[int(la // .05), int(lo // .05)].append((la, lo, TIPOS[s], palabras(n)))

orilla = {}
for z in json.loads((RAIZ / 'public/playas.json').read_text())['zonas']:
    for nombre, la, lo, _ in z[2]:
        a, b, suyo, cerca = int(la // .05), int(lo // .05), palabras(nombre), []
        for x in range(a - 1, a + 2):
            for y in range(b - 1, b + 2):
                for la2, lo2, t, n in casillas.get((x, y), ()):
                    d = km(la, lo, la2, lo2)
                    igual = bool(n and suyo and (n <= suyo or suyo <= n))
                    # Con el mismo nombre vale hasta 2 km; sin él, tiene que ser el mismo sitio.
                    if d < (2 if igual else .2):
                        cerca.append((not igual, d, t))
        if cerca:
            orilla[f'{la:.3f},{lo:.3f}'] = min(cerca)[2]

antes = json.loads(DESTINO.read_text()) if DESTINO.exists() else {}
DESTINO.write_text(json.dumps({'localismo': antes.get('localismo', {}), 'orilla': orilla}, ensure_ascii=False, separators=(',', ':')) + '\n')
print(len(orilla), collections.Counter(orilla.values()))
