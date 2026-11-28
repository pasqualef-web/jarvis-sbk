#!/bin/sh
# Installazione di Jarvis SBK su Mac: controlla che ci sia Node 22 o più, poi lascia fare a Jarvis
# («node jarvis.mjs installa»). Non installa niente da solo e non mette niente all'avvio del computer.
# Su Mac non è provato: su questo PC non c'è un Mac. Uso: sh installa.sh [--nome "Nome Cognome"] [--crea]
if ! command -v node >/dev/null 2>&1; then
  echo "Node non c'è. Installalo (serve la 22 o più): brew install node"
  exit 1
fi
if [ "$(node -p "process.versions.node.split('.')[0]")" -lt 22 ]; then
  echo "Node è troppo vecchio: serve la 22 o più. Aggiornalo: brew upgrade node"
  exit 1
fi
exec node "$(dirname "$0")/jarvis.mjs" installa "$@"
