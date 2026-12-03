#!/usr/bin/env python3
"""Vydání nové verze: python3 nastroje/vydat.py 1.1.0 pridano:"Text" upraveno:"Text" ...

Spočítá kontrolní součet app/hub.js a zapíše verzi a změny do manifest.json,
ze kterého si aplikace bere aktualizace (Centrum aktualizací).
"""
import datetime
import hashlib
import json
import pathlib
import sys

KOREN = pathlib.Path(__file__).resolve().parent.parent
MANIFEST = KOREN / 'manifest.json'
HUB = KOREN / 'app' / 'hub.js'
DIST = KOREN / 'dist' / 'hub.js'

verze = sys.argv[1]
zmeny = []
for a in sys.argv[2:]:
    typ, text = a.split(':', 1)
    assert typ in ('pridano', 'upraveno', 'opraveno'), typ
    zmeny.append([typ, text])

# sestavení: HTML rozhraní se vloží do dist/hub.js (spouštěč stahuje jen jeden soubor)
import re
zdroj = HUB.read_text()
def vloz(mt):
    return json.dumps((KOREN / 'app' / 'ui' / mt.group(1)).read_text(), ensure_ascii=False)
sestaveno = re.sub(r'/\*UI:([\w.-]+)\*/ null', vloz, zdroj)
import base64
def vlozB64(mt):
    return json.dumps(base64.b64encode((KOREN / 'app' / mt.group(1)).read_bytes()).decode())
def vlozTxt(mt):
    return json.dumps((KOREN / 'app' / mt.group(1)).read_text(), ensure_ascii=False)
sestaveno = re.sub(r'/\*TXT:([\w./-]+)\*/ null', vlozTxt, sestaveno)
sestaveno = re.sub(r'/\*B64:([\w./-]+)\*/ null', vlozB64, sestaveno)
DIST.parent.mkdir(exist_ok=True)
DIST.write_text(sestaveno)

m = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {'historie': []}
m['historie'] = [h for h in m['historie'] if h['verze'] != verze]
m['historie'].insert(0, {'verze': verze, 'datum': datetime.date.today().isoformat(), 'zmeny': zmeny})
m['verze'] = verze
m['soubor'] = 'dist/hub.js'
m['sha256'] = hashlib.sha256(DIST.read_bytes()).hexdigest()
out = {'verze': m['verze'], 'soubor': m['soubor'], 'sha256': m['sha256'], 'historie': m['historie']}
MANIFEST.write_text(json.dumps(out, ensure_ascii=False, indent='\t') + '\n')
print('manifest.json →', verze, m['sha256'][:12])
print('POZOR: verzi je ještě potřeba podepsat (nastroje/podepsat.py), jinak ji aplikace nenainstaluje.')
