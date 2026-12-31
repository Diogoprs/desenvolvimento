#!/bin/sh
# Roda os testes no Google Chrome, sem abrir janela. Uso: sh testar.sh
# Se o Chrome estiver em outro lugar: CHROME="/caminho/do/chrome" sh testar.sh
cd "$(dirname "$0")" || exit 1
if command -v cygpath >/dev/null; then PASTA=$(cygpath -m "$PWD"); else PASTA=$PWD; fi
CHROME=${CHROME:-"/c/Program Files/Google/Chrome/Application/chrome.exe"}
# Perfil separado: os testes apagam os dados do navegador usado.
abrir() { "$CHROME" --headless=new --disable-gpu --allow-file-access-from-files --user-data-dir="$PASTA/.perfil-teste" --virtual-time-budget=15000 --window-size=1300,900 --dump-dom "file:///$PASTA/$1" 2>/dev/null; }

SAIDA=$(abrir testes.html)
echo "$SAIDA" | grep -o "RESULTADO: [0-9][^<]*" || echo "SEM RESULTADO (erro de carga)"
echo "$SAIDA" | grep -o "FALHA: [^'&<][^&<]*" | head -40
abrir "testes/ponta-a-ponta.html#rodar" | grep -o "E2E: [0-9][^<]*\|FALHA [0-9][^<]*\|ERRO [A-Z][^<]*" || echo "E2E SEM RESULTADO"
