// Prove delle funzioni di sbk-contenitore/prepara.py che lanciano gli stadi gratuiti di SBK, con un SBK finto: uno
// script al posto della conoscenza che dice cosa ha ricevuto e fa quello che gli chiede la prova. Niente Docker, niente
// SBK vero, nessuna persona.
//
// Serve un Python con pandas (prepara.py lo importa): si accende con JARVIS_SBK_PYTHON, lo stesso della prova dal vivo.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { RADICE } from '../lib/config.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const PYTHON = process.env.JARVIS_SBK_PYTHON;

const CONOSCENZA_FINTA = `import json, os, sys, time
from pathlib import Path
dati = Path(os.environ["SBK_DATA_ROOT"])
nomi = ["SBK_ALLOW_SPEND", "SBK_CONSENTI_SPESA", "SBK_SPESA_STADI", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
        "SBK_REGISTRO", "SBK_IGNOTO", "SBK_RELAZIONE", "SBK_ORGANIZZAZIONE", "SBK_ARCHIVIO", "SBK_CHIAVI_ANTHROPIC", "SBK_DATA_ROOT",
        "PYTHON_DOTENV_DISABLED"]
(dati / "ambiente.json").write_text(json.dumps({"argomenti": sys.argv[1:], **{n: os.environ.get(n) for n in nomi}}))
scenario = (Path(__file__).resolve().parents[2] / "scenario.txt").read_text().strip()
if scenario == "conio":
    print("COINING GATE RED - nome composto")
    sys.exit(1)
if scenario == "rotto":
    print("Traceback: qualcosa non va")
    sys.exit(1)
if scenario == "lento":
    time.sleep(20)
persone = dati / "knowledge" / "entities" / "person"
persone.mkdir(parents=True, exist_ok=True)
(persone / "person_a.json").write_text(json.dumps({"facts": [{"attribute": "identity.name"}, {"attribute": "x", "superseded_by": "f2"}, {"attribute": "y", "expired_at": "2026"}, "non un fatto"]}))
(persone / "person_b.json").write_text("[]")
impegni = dati / "knowledge" / "entities" / "commitment"
impegni.mkdir(parents=True, exist_ok=True)
(impegni / "commitment_1.json").write_text("{}")
`;

const GUIDA = `import importlib.util, json, sys, tarfile
from pathlib import Path
prepara_py, sbk, scenari = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
spec = importlib.util.spec_from_file_location("prepara", prepara_py)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
m.SBK = sbk
m.TEMPO_PASSO = 3
uscite = {}
veri = m.GRATUITI
m.GRATUITI = [("cattivo", "tools/cross-source/xs-l3-extract.py", [])]
try:
    m.controlla_elenchi()
    uscite["vietato"] = None
except m.Fermo as motivo:
    uscite["vietato"] = str(motivo)
m.GRATUITI = veri
m.controlla_elenchi()
m.DATI.mkdir(parents=True, exist_ok=True)
for nome in ["xs-l2-merge", "knowledge-extract", "un-altro-di-sbk"]:
    (m.DATI / f"{nome}.pid").write_text("7")
uscite["pidTolti"] = m.togli_pid_rimasti()
uscite["pidRestati"] = sorted(p.name for p in m.DATI.glob("*.pid"))
# un passo di un giro di prima ancora acceso: il suo blocco (.locks/<nome>.lock) è preso da qualcun altro
(m.DATI / ".locks").mkdir(parents=True, exist_ok=True)
(m.DATI / ".locks" / "xs-l2-merge.lock").write_text("")
(m.DATI / ".locks" / "knowledge-extract.lock").write_text("")
class FcntlFinto:
    LOCK_EX, LOCK_NB, LOCK_UN = 2, 4, 8
    @staticmethod
    def flock(fd, operazione):
        if "xs-l2-merge" in fd.name and operazione & 4:
            raise BlockingIOError()
sys.modules["fcntl"] = FcntlFinto
uscite["accesi"] = m.passi_ancora_accesi()
(m.DATI / ".locks" / "xs-l2-merge.lock").unlink()
uscite["accesiDopo"] = m.passi_ancora_accesi()
del sys.modules["fcntl"]
copie = m.DATI / "backups-compaction"
for i, scenario in enumerate(scenari):
    if scenario == "ok-dopo-una-copia-a-meta":
        (copie / "jarvis-knowledge-20260101T000000000000Z.tar.gz.tmp").write_text("a meta")
        scenario = "ok"
    (sbk / "scenario.txt").write_text(scenario)
    ambiente = m.DATI / "ambiente.json"
    ambiente.unlink(missing_ok=True)
    uscite[f"{i}:{scenario}"] = {"stadi": m.lancia_gratuiti(), "conta": m.conta_gratuiti(), "ambiente": json.loads(ambiente.read_text()) if ambiente.exists() else None}
# il grafo: sul PC si salta per scelta; nel container, se mancano i pacchetti, si salta per quello
(sbk / "scenario.txt").write_text("ok")
uscite["grafoSulPc"] = m.lancia_gratuiti()[1]
m.sul_pc = lambda: False
m.SERVONO = {"grafo": ("modulo_che_non_esiste_davvero",)}
uscite["grafoSenzaPacchetti"] = m.lancia_gratuiti()[1]
uscite["copie"] = sorted(p.name for p in copie.iterdir())
ultima = sorted(copie.glob("jarvis-knowledge-*.tar.gz"))[-1]
with tarfile.open(ultima) as archivio:
    uscite["nellUltimaCopia"] = sorted(n for n in archivio.getnames() if n.endswith(".json"))
print(json.dumps(uscite))
`;

test('gli stadi gratuiti di prepara.py con un SBK finto: ambiente pulito, nome composto, tempo scaduto, .pid, copie, vietati', { skip: PYTHON ? false : 'si accende con JARVIS_SBK_PYTHON (un Python con pandas)' }, (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-prepara-py-');
  const sbk = path.join(cartella, 'sbk');
  fs.mkdirSync(path.join(sbk, 'tools', 'cross-source'), { recursive: true });
  fs.writeFileSync(path.join(sbk, 'tools', 'cross-source', 'xs-l2-knowledge-extract.py'), CONOSCENZA_FINTA);
  const guida = path.join(cartella, 'guida.py');
  fs.writeFileSync(guida, GUIDA);
  const scenari = ['ok', 'conio', 'rotto', 'lento', 'ok-dopo-una-copia-a-meta'];
  const uscita = execFileSync(PYTHON, [guida, path.join(RADICE, 'sbk-contenitore', 'prepara.py'), sbk, ...scenari], {
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
    // quello che non deve mai arrivare agli stadi, e una sentinella spenta che deve tornare a «blocco»
    env: { ...process.env, SBK_DATA_ROOT: path.join(cartella, 'dati'), SBK_CONFIG: path.join(cartella, 'dati', 'sbk.config.json'), SBK_ALLOW_SPEND: '1', SBK_CONSENTI_SPESA: 'si', SBK_SPESA_STADI: 'l3_extract', ANTHROPIC_API_KEY: 'chiave-finta', SBK_IGNOTO: 'ombra', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  });
  const u = JSON.parse(uscita.trim().split('\n').pop());

  // uno script vietato nell'elenco: non parte niente
  assert.match(u.vietato, /^lo script tools\/cross-source\/xs-l3-extract\.py non si lancia nel container/);
  // via solo i .pid dei passi lanciati da qui
  assert.deepEqual([u.pidTolti, u.pidRestati], [2, ['un-altro-di-sbk.pid']]);
  // un passo di prima con il blocco ancora preso: il giro non parte; libero (o senza file), sì
  assert.deepEqual([u.accesi, u.accesiDopo], [['xs-l2-merge'], []]);

  const ok = u['0:ok'];
  // il grafo vuole networkx e scipy: nel Python di SBK sul PC non ci sono, si salta dicendolo
  // il grafo sul PC si salta per scelta (lo strato non l'ha provato); nel container, se mancano networkx e scipy
  assert.deepEqual(ok.stadi.map(({ nome, codice, saltato }) => [nome, codice, saltato ?? null]), [['conoscenza', 0, null], ['grafo', 0, 'sul PC non è ancora provato, gira nel container']]);
  assert.equal(u.grafoSulPc.saltato, 'sul PC non è ancora provato, gira nel container');
  assert.deepEqual([u.grafoSenzaPacchetti.nome, u.grafoSenzaPacchetti.saltato], ['grafo', 'mancano modulo_che_non_esiste_davvero']);
  assert.deepEqual(ok.conta, { conoscenza: { persone: 2, fatti: 1, impegni: 1 } }, 'solo i fatti validi, un profilo che non è un oggetto non ferma il conto');
  assert.deepEqual(ok.ambiente, {
    argomenti: ['--incremental'],
    SBK_ALLOW_SPEND: null, SBK_CONSENTI_SPESA: null, SBK_SPESA_STADI: null, ANTHROPIC_API_KEY: null, ANTHROPIC_AUTH_TOKEN: null,
    SBK_REGISTRO: 'blocco', SBK_IGNOTO: 'blocco', SBK_RELAZIONE: 'blocco', SBK_ORGANIZZAZIONE: 'blocco', SBK_ARCHIVIO: 'blocco',
    SBK_CHIAVI_ANTHROPIC: 'spente', SBK_DATA_ROOT: path.join(cartella, 'dati'),
    // il .env del codice di SBK non si legge (lo carica xs_l3_common, che il grafo importa)
    PYTHON_DOTENV_DISABLED: '1',
  });

  // uscita 1 con «COINING GATE RED»: fatta, con un avviso; uscita 1 senza (anche se la riga c'è più su nel registro,
  // dal giro di prima): non riuscita
  assert.deepEqual(u['1:conio'].stadi.slice(0, 1).map(({ codice, avviso }) => [codice, avviso]), [[1, 'nome composto']]);
  assert.deepEqual(u['2:rotto'].stadi.slice(0, 1).map(({ codice, avviso }) => [codice, avviso ?? null]), [[1, null]]);
  // non finita in tempo: un esito, non un errore che fa saltare il resto
  const lento = u['3:lento'].stadi[0];
  assert.deepEqual([lento.codice, /^non è finito entro/.test(lento.errore)], [-1, true]);

  // una copia prima di ogni giro con la conoscenza già scritta (4 su 5), si tengono le ultime 3, la copia a metà sparisce
  assert.equal(u.copie.length, 3, u.copie.join(', '));
  assert.ok(u.copie.every((n) => /^jarvis-knowledge-\d{8}T\d{12}Z\.tar\.gz$/.test(n)), u.copie.join(', '));
  assert.deepEqual(u.nellUltimaCopia, ['knowledge/entities/commitment/commitment_1.json', 'knowledge/entities/person/person_a.json', 'knowledge/entities/person/person_b.json']);
});
