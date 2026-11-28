#!/bin/bash
# Instalace Oka (aplikace agentury maveb) – stačí spustit jednou:
#   curl -fsSL https://raw.githubusercontent.com/marekkotrous/agentura-maveb-hub/main/install.sh | bash
set -euo pipefail

RAW="https://raw.githubusercontent.com/marekkotrous/agentura-maveb-hub/main"
CIL="$HOME/Applications/Oko.app"
STARA="$HOME/Applications/maveb Hub.app"
TMP="$(mktemp -d)"

echo "Stahuji Oko…"
curl -fsSL "$RAW/app/launcher.js?t=$(date +%s)" -o "$TMP/launcher.js"

mkdir -p "$HOME/Applications"
rm -rf "$CIL" "$STARA"
osacompile -l JavaScript -o "$CIL" "$TMP/launcher.js"

# ikona aplikace (pokud je v repozitáři)
if curl -fsSL "$RAW/app/ikona.icns" -o "$TMP/ikona.icns" 2>/dev/null; then
	cp "$TMP/ikona.icns" "$CIL/Contents/Resources/applet.icns"
	touch "$CIL"
fi

rm -rf "$TMP"
echo "Hotovo. Aplikace je ve složce Aplikace ve tvé domovské složce: $CIL"
open -R "$CIL"
