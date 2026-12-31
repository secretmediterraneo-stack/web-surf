# Escribe public/tierra.json: el contorno de los continentes para el mapa de swells, de Natural Earth 1:50m (dominio público).
# Uso: python3 herramientas/tierra.py land-50m.json   (del paquete de npm world-atlas)
# Cada contorno es una lista de números: lon, lat del primer punto y después lo que cambia cada uno, en cincuentavos de grado.
import json, sys
from pathlib import Path

t = json.loads(Path(sys.argv[1]).read_text())
(ex, ey), (ox, oy) = t['transform']['scale'], t['transform']['translate']
arcos = []
for a in t['arcs']:
    x = y = 0; l = []
    for dx, dy in a:
        x += dx; y += dy; l.append((round((x * ex + ox) * 50), round((y * ey + oy) * 50)))
    arcos.append(l)
salida = []
for g in t['objects']['land']['geometries']:
    for poligono in g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]:
        for anillo in poligono:
            p = []
            for i in anillo:
                l = arcos[i] if i >= 0 else arcos[~i][::-1]
                p += [q for k, q in enumerate(l) if not (p and q == p[-1])]
            if len(set(p)) < 4: continue
            r = [*p[0]]
            for a, b in zip(p, p[1:]):
                # Al cruzar la línea de cambio de fecha se sigue de largo; el borde de abajo de la Antártida sí da la vuelta entera.
                dx = b[0] - a[0]
                if abs(dx) > 9000 and max(a[1], b[1]) > -4400: dx -= 18000 if dx > 0 else -18000
                if a != b: r += [dx, b[1] - a[1]]
            # Que quede en su sitio y no una vuelta más allá: como mucho pasa de los 180° por el este.
            x = [r[0]]
            for dx in r[2::2]: x.append(x[-1] + dx)
            if min(x) < -9000: r[0] += 18000
            salida.append(r)
Path(__file__).resolve().parent.parent.joinpath('public/tierra.json').write_text(json.dumps(salida, separators=(',', ':')))
print(len(salida), sum(map(len, salida)) // 2)
