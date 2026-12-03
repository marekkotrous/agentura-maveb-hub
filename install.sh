#!/bin/bash
# Instalace Eyes Hub (aplikace agentury maveb) – stačí spustit jednou:
#   curl -fsSL -H "Accept: application/vnd.github.raw" https://api.github.com/repos/marekkotrous/agentura-maveb-hub/contents/install.sh | bash
set -euo pipefail

API="https://api.github.com/repos/marekkotrous/agentura-maveb-hub/contents"
H="Accept: application/vnd.github.raw"
CIL="$HOME/Applications/Eyes Hub.app"
STARE=("$HOME/Applications/maveb Hub.app" "$HOME/Applications/Oko.app")
TMP="$(mktemp -d)"

echo "Stahuji Eyes Hub…"
curl -fsSL -H "$H" "$API/app/launcher.js?ref=main" -o "$TMP/launcher.js"

mkdir -p "$HOME/Applications"
rm -rf "$CIL" "${STARE[@]}"
osacompile -l JavaScript -s -o "$CIL" "$TMP/launcher.js"

# ikona aplikace (pokud je v repozitáři)
if curl -fsSL -H "$H" "$API/app/ikona.icns?ref=main" -o "$TMP/ikona.icns" 2>/dev/null; then
	cp "$TMP/ikona.icns" "$CIL/Contents/Resources/applet.icns"
	touch "$CIL"
fi

rm -rf "$TMP"
echo "Hotovo. Aplikace je ve složce Aplikace ve tvé domovské složce: $CIL"
open -R "$CIL"
