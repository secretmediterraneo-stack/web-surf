# Pasa herramientas/mareas.txt a public/fichas.json («marea» y «fuentes»), sin tocar lo demás. Uso: python3 herramientas/mareas.py
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / 'public/fichas.json'
# Se suman: 1 baja, 2 media, 4 alta, 8 subiendo, 16 bajando.
VALE = {'baja': 1, 'media': 2, 'alta': 4, 'todas': 7, 'subiendo': 8, 'bajando': 16}

playas = {}
for z in json.loads((RAIZ / 'public/playas.json').read_text())['zonas']:
    for nombre, la, lo, _ in z[2]:
        playas.setdefault((z[0], nombre), f'{la:.3f},{lo:.3f}')
fuentes, marea, faltan = [], {}, []
for l in (RAIZ / 'herramientas/mareas.txt').read_text().splitlines():
    if not l.strip() or l.startswith('#'):
        continue
    if l.startswith('='):
        fuentes.append([x.strip() for x in l[1:].split('|')])
        continue
    zona, nombre, cual = (x.strip() for x in l.split('|'))
    c = playas.get((zona, nombre))
    if not c:
        faltan.append(l)
        continue
    marea.setdefault(c, [sum(VALE[x] for x in cual.split()), len(fuentes) - 1])
if faltan:
    raise SystemExit('No están en playas.json:\n' + '\n'.join(faltan))
fichas = json.loads(DESTINO.read_text())
fichas.update(marea=marea, fuentes=fuentes)
DESTINO.write_text(json.dumps(fichas, ensure_ascii=False, separators=(',', ':')) + '\n')
print(len(marea), 'playas,', len(fuentes), 'fuentes')
