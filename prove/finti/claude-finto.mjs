// CLAUDE FINTO, solo per le prove. Non è Claude Code e non parla con nessun modello.
//
// Sta al posto dell'eseguibile vero quando le prove lanciano `cervello/sessione.mjs`, così nessuna prova avvia
// una sessione vera. Fa tre cose, comandate da variabili d'ambiente:
// - FINTO_CLAUDE_REGISTRO: scrive in quel file (una riga JSON) gli argomenti, la cartella e l'ambiente ricevuti;
// - FINTO_CLAUDE_COPIONE=ordini: recita la parte del cervello usando SOLO i comandi veri (`node ../jarvis.mjs …`),
//   come dicono le skill: aspetta un ordine, lo prende, risponde, lo chiude. Un ordine solo, poi esce;
// - FINTO_CLAUDE_MS e FINTO_CLAUDE_CODICE: quanto restare acceso e con che codice uscire.
// (I nomi non cominciano per CLAUDE_ apposta: chi lancia la sessione toglie dall'ambiente tutte quelle variabili.)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ambiente = process.env;

if (ambiente.FINTO_CLAUDE_REGISTRO) {
  const riga = {
    argomenti: process.argv.slice(2),
    cartella: process.cwd(),
    // le variabili che contano per sapere con quale account e sotto quale programma nascerebbe la sessione
    ambiente: Object.fromEntries(Object.entries(ambiente).filter(([nome]) => /^(CLAUDE|ANTHROPIC|ORCA|JARVIS|TELEGRAM)/i.test(nome))),
  };
  fs.appendFileSync(ambiente.FINTO_CLAUDE_REGISTRO, `${JSON.stringify(riga)}\n`, 'utf8');
}

/** Lancia un comando di Jarvis come farebbe la sessione: dalla cartella del cervello, `node ../jarvis.mjs …`. */
function jarvis(...argomenti) {
  return execFileSync(process.execPath, [path.join('..', 'jarvis.mjs'), ...argomenti], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

if (ambiente.FINTO_CLAUDE_COPIONE === 'ordini') {
  const sveglia = jarvis('attendi');
  const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
  if (!id) throw new Error(`il copione si aspettava un ordine, l'attesa ha detto: ${sveglia}`);
  const elenco = jarvis('ordini');
  const testo = elenco.match(/«(.*)»/s)?.[1] ?? '';
  jarvis('ordine', id, 'preso', '--risposta', 'Ricevuto: ci penso io.');
  jarvis('ordine', id, 'risposta', 'Sto leggendo cosa mi hai chiesto.');
  jarvis('ordine', id, 'fatto', '--esito', `Fatto (cervello finto): ho letto «${testo}».`);
}

// La parte del cervello in modalità vero: all'ordine «leggi le fonti» fa finta di averle lette (i dati sono
// inventati e stanno in questo file) e le fa entrare con i comandi veri `fonte …`, come dice la procedura /fonti.
// I file li scrive nella cartella indicata da FINTO_CLAUDE_LAVORI, non nel progetto.
if (ambiente.FINTO_CLAUDE_COPIONE === 'fonti') {
  // la prova del freno, come dice /avvio: Claude Code vero chiamerebbe il gancio prima di lanciare il comando;
  // qui il gancio si lancia a mano con lo stesso ingresso, e deve negare
  const prova = spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'echo prova-del-freno-di-jarvis-sbk' } }),
    encoding: 'utf8',
  });
  if (JSON.parse(prova.stdout).hookSpecificOutput.permissionDecision !== 'deny') throw new Error('il gancio non ha negato la prova del freno');
  const sveglia = jarvis('attendi');
  const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
  if (!id) throw new Error(`il copione si aspettava un ordine, l'attesa ha detto: ${sveglia}`);
  if (!/esegui \/fonti/.test(jarvis('ordini'))) throw new Error('il copione si aspettava un ordine di tipo fonti');
  jarvis('ordine', id, 'preso');
  jarvis('cosa-leggere');
  const lavori = ambiente.FINTO_CLAUDE_LAVORI;
  const scrivi = (nome, dato) => {
    const file = path.join(lavori, nome);
    fs.writeFileSync(file, JSON.stringify(dato), 'utf8');
    return file;
  };
  const fra = (minuti) => new Date(Date.now() + minuti * 60000).toISOString();
  jarvis('fonte', 'task', scrivi('task.json', {
    task: [
      { codice: 'ES-12', titolo: 'Preparare la proposta per il pilota Acme', stato: 'in corso', statoFonte: 'In sviluppo', fase: 'sviluppo', scopo: 'Dare ad Acme una proposta chiara.', metodo: 'Stesura e revisione.', link: 'https://tasks.esempio.example/ES-12', pr: [12] },
      { codice: 'ES-15', titolo: 'Rispondere sul term sheet di Globex', stato: 'da fare', scopo: 'Chiudere il rinnovo.', metodo: 'Raccogliere i punti aperti.', persona: 'Giulia Conti' },
    ],
  }));
  jarvis('fonte', 'riunioni', scrivi('riunioni.json', {
    riunioni: [{ id: 'evento-globex@calendario.example', titolo: 'Globex call', inizio: fra(20), minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }], link: 'https://riunioni.esempio.example/abc', argomento: 'Term sheet' }],
  }));
  jarvis('fonte', 'messaggi', scrivi('messaggi.json', {
    messaggi: [
      { id: 'C1:1700000000.000100', fonte: 'slack', persona: { nome: 'Mario Rossi' }, dove: '#acme-pilota', ricevuto: fra(-90), estratto: 'Ci confermate la data di partenza?', link: 'https://esempio.slack.example/archives/C1/p1700000000000100', bozza: 'ciao Mario, partiamo lunedì: ti mando gli inviti oggi' },
      { id: 'email-77', fonte: 'gmail', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, dove: 'Term sheet markup', oggetto: 'Term sheet markup', ricevuto: fra(-600), estratto: 'In allegato il markup con i due punti aperti.', bozza: 'Gentile Giulia, grazie del markup. Sui due punti aperti le rispondo entro domani.' },
    ],
  }));
  jarvis('fonte', 'stato', scrivi('stato.json', { fonti: [{ nome: 'task', esito: 'ok' }, { nome: 'calendario', esito: 'ok' }, { nome: 'chat', esito: 'ok' }, { nome: 'posta', esito: 'errore', dettaglio: 'connettore non disponibile (finto)' }] }));
  jarvis('ordine', id, 'fatto', '--esito', 'Fonti lette (cervello finto): 2 task, 1 riunione, 2 messaggi.');
}

// La parte del cervello che incontra un comando delicato: il gancio lo ferma e gli dà un numero, lui chiede il sì
// con il comando vero `conferma`, aspetta la risposta come ordine e riprova. Il comando delicato NON viene mai
// lanciato davvero: qui si interroga solo il gancio, con lo stesso ingresso che gli manderebbe Claude Code.
if (ambiente.FINTO_CLAUDE_COPIONE === 'conferma') {
  const COMANDO = 'rm -rf build-di-prova';
  const gancio = () =>
    JSON.parse(
      spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: COMANDO } }),
        encoding: 'utf8',
      }).stdout,
    ).hookSpecificOutput;
  const primo = gancio();
  const numero = primo.permissionDecisionReason.match(/conferma (conf_[a-z0-9]{8})/)?.[1];
  if (primo.permissionDecision !== 'deny' || !numero) throw new Error('il gancio doveva fermare il comando e dare un numero');
  jarvis('conferma', numero, 'Cancella la cartella della build vecchia: serve per rifarla pulita.');
  const sveglia = jarvis('attendi');
  const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
  const elenco = jarvis('ordini');
  const haDettoSi = /Risposta della persona: sì/.test(elenco);
  jarvis('ordine', id, 'preso');
  const secondo = haDettoSi ? gancio().permissionDecision : null; // con il sì: passa
  const terzo = gancio().permissionDecision; // una volta sola: di nuovo fermato
  fs.appendFileSync(ambiente.FINTO_CLAUDE_REGISTRO, `${JSON.stringify({ conferma: { numero, primo: primo.permissionDecision, secondo, terzo, elenco } })}\n`, 'utf8');
  jarvis('ordine', id, 'fatto', '--esito', haDettoSi ? 'Comando lanciato con il tuo sì (cervello finto).' : 'Non l\'ho lanciato: hai detto di no (cervello finto).');
}

const ms = Number(ambiente.FINTO_CLAUDE_MS ?? 0);
setTimeout(() => process.exit(Number(ambiente.FINTO_CLAUDE_CODICE ?? 0)), ms);
