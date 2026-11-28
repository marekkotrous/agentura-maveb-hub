# Eyes Hub

Interní aplikace agentury maveb pro Mac. Založí nový projekt na jedno spuštění:

1. přidělí další číslo zakázky (`0264-26`) a zapíše ho do tabulky *Čísla projektů.xlsx*,
2. založí projekt ve Freelu ze šablony, přiřadí mu klienta (podle IČO z Fakturoidu) a budget,
3. zkopíruje vzorovou složku na SharePoint (`0264-26-IVAR-CS-nazev-projektu`) a odkaz připne do Freela.

## Instalace

V Terminálu jednou spusť:

```bash
curl -fsSL -H "Accept: application/vnd.github.raw" https://api.github.com/repos/marekkotrous/agentura-maveb-hub/contents/install.sh | bash
```

Aplikace se objeví v `~/Applications/Eyes Hub.app`. Při prvním spuštění projde průvodce nastavením (Freelo, Fakturoid, Microsoft 365, tabulka). Klíče a hesla se ukládají do Klíčenky macOS, ne do tohoto repozitáře.

## Aktualizace

Aplikace při každém spuštění zkontroluje `manifest.json`. Když je nová verze, ukáže **Centrum aktualizací** se seznamem změn a jedním kliknutím se aktualizuje. Ručně ho otevřeš z hlavní nabídky.

## Pro vývoj

- `app/launcher.js` – spouštěč (kompiluje se jen při instalaci, mění se výjimečně)
- `app/hub.js` – celá aplikace, stahuje se aktualizací
- `manifest.json` – aktuální verze, kontrolní součet a historie změn
- Vydání verze: upravit `app/hub.js`, pak `python3 nastroje/vydat.py 1.1.0 pridano:"…" opraveno:"…"`.
- Podpis (povinný od 1.20.0): `python3 nastroje/podepsat.py` vypíše text k podpisu; podepíše se na Markově Macu ve složce „Eyes Hub podpis“
  (`printf 'eyes-hub\n%s\n%s\n' VERZE SHA | openssl dgst -sha256 -sign podpis-soukromy.pem | base64`)
  a výsledek se vloží přes `python3 nastroje/podepsat.py <podpis>`. Teprve pak commit a push do `main`.
  Nepodepsanou aktualizaci aplikace odmítne. Veřejný klíč: `nastroje/podpis-verejny.pem`.

Data a klíče zůstávají jen na Macu uživatele: `~/Library/Application Support/maveb Hub/nastaveni.json` (bez hesel) a Klíčenka (služba `cz.maveb.hub`).
