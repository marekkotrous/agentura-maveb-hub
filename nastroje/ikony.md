# Ikony

Ikony jsou Material Symbols Rounded od Googlu (licence Apache 2.0). Do `app/ui/aplikace.html` je vložená jen
podmnožina použitých ikon (soubor `app/ui/fonty/material-symbols-rounded-subset.woff2`, base64 v `@font-face`),
takže fungují i bez internetu a nic se nestahuje.

V HTML se ikona zapisuje kódem znaku: `<span class="ms">&#xe145;</span>` (add).

| Ikona | Kód |
|---|---|
| add | e145 |
| refresh | e5d5 |
| settings | e8b8 |
| space_dashboard | e66b |
| system_update_alt | e8d7 |
| inbox | e156 |
| open_in_new | e895 |
| calendar_today | e935 |
| check | e5ca |
| chat_bubble | e0ca |
| sell | e54e |
| mail | e0be |
| call | e0b0 |
| search | e8b6 |
| person | e7fd |
| expand_more | e5cf |
| language | e894 |
| dark_mode | e51c |
| light_mode | e518 |
| contrast | eb37 |
| left_panel_close | f717 |
| left_panel_open | f716 |
| group | e7ef |
| receipt_long | ef6e |
| folder_open | e2c8 |
| arrow_back | e5c4 |
| warning | e002 |
| bedtime | e1f9 |
| trending_up | e8e5 |
| payments | ef63 |
| schedule | e192 |
| expand_less | e5ce |
| speed | e9e4 |
| notifications | e7f4 |
| done_all | e877 |
| timer | e425 |
| check_circle | e86c |

Přidání ikony: z balíčku npm `material-symbols` vzít `material-symbols-rounded.woff2`, zjistit kód ikony
(harfbuzz – název ikony je ligatura), a fonttools `instancer` (GRAD=0, opsz=20, wght 400–600, FILL 0–1)
+ `subset` s `unicodes` všech použitých kódů. Výsledek uložit do `fonty/` a znovu vložit base64 do HTML.
