#!/usr/bin/env python3
"""Doplní podpis do manifest.json: python3 nastroje/podepsat.py <podpis v base64>

Podepisuje se text 'eyes-hub\\n<verze>\\n<sha256>\\n' soukromým klíčem (ECDSA P-256, SHA-256),
který je jen na Markově Macu ve složce „Eyes Hub podpis“:
  printf 'eyes-hub\\n%s\\n%s\\n' VERZE SHA | openssl dgst -sha256 -sign podpis-soukromy.pem | base64
Bez platného podpisu aplikace aktualizaci nenainstaluje.
"""
import json, pathlib, sys, subprocess, base64, tempfile, os
KOREN = pathlib.Path(__file__).resolve().parent.parent
MANIFEST = KOREN / 'manifest.json'
m = json.loads(MANIFEST.read_text())
if len(sys.argv) < 2:
    print('eyes-hub\n%s\n%s\n' % (m['verze'], m['sha256']), end='')
    sys.exit(0)
podpis = sys.argv[1].strip()
# kontrola podpisu veřejným klíčem ještě před uložením
with tempfile.TemporaryDirectory() as d:
    open(os.path.join(d, 't'), 'w').write('eyes-hub\n%s\n%s\n' % (m['verze'], m['sha256']))
    open(os.path.join(d, 's'), 'wb').write(base64.b64decode(podpis))
    r = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(KOREN / 'nastroje' / 'podpis-verejny.pem'), '-signature', os.path.join(d, 's'), os.path.join(d, 't')], capture_output=True, text=True)
    if 'Verified OK' not in r.stdout:
        sys.exit('Podpis nesouhlasí: ' + r.stdout + r.stderr)
out = {'verze': m['verze'], 'soubor': m['soubor'], 'sha256': m['sha256'], 'podpis': podpis, 'historie': m['historie']}
MANIFEST.write_text(json.dumps(out, ensure_ascii=False, indent='\t') + '\n')
print('podepsáno', m['verze'])
