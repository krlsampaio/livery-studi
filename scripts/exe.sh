#!/usr/bin/env bash
# Junta dist/Livery Studio num .exe só. Precisa do NSIS (apt install nsis). Demora uns 8 minutos.
set -euo pipefail
cd "$(dirname "$0")/.."
VER=$(node -p 'require("./package.json").version')
makensis -V2 -INPUTCHARSET UTF8 "-DROOT=$PWD" "-DAPP=$PWD/dist/Livery Studio" "-DVER=$VER" "-DID=$VER-$(sha256sum dist/web/app.js | cut -c1-8)" "-DOUT=$PWD/dist/Livery_Studio.exe" scripts/portable.nsi
echo "Pronto em dist/Livery_Studio.exe"
