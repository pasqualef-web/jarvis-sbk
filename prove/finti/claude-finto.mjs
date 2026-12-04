// CLAUDE FINTO, solo per le prove. Non è Claude Code e non parla con nessun modello.
//
// Sta al posto dell'eseguibile vero quando le prove lanciano `cervello/sessione.mjs`, così nessuna prova avvia
// una sessione vera. Fa tre cose, comandate da variabili d'ambiente:
// - FINTO_CLAUDE_REGISTRO: scrive in quel file (una riga JSON) gli argomenti, la cartella e l'ambiente ricevuti;
// - FINTO_CLAUDE_COPIONE=ordini: recita la parte del cervello usando SOLO i comandi veri (`node ../jarvis.mjs …`),
//   come dicono le skill: aspetta un ordine, lo prende, risponde, lo chiude. Un ordine solo, poi esce;
// - FINTO_CLAUDE_MS e FINTO_CLAUDE_CODICE: quanto restare acceso e con che codice uscire;
// - FINTO_CLAUDE_PRIMA_MS: quanto restare fermo prima di fare qualunque cosa, come Claude Code vero che aspetta le
//   risposte alle sue domande della prima volta («Is this a project you trust?»). Senza FINTO_CLAUDE_FRENO né un
//   copione non dà MAI un segno di vita (il gancio non gira): con FINTO_CLAUDE_MS=0 è il cervello chiuso da «No, exit»;
// - FINTO_CLAUDE_ERRORE (per esempio rate_limit): il primo turno finisce per un errore dell'API, come con il limite
//   d'uso: chiama il gancio degli errori (`StopFailure`) come Claude Code vero, senza nessuno strumento prima.
// (I nomi non cominciano per CLAUDE_ apposta: chi lancia la sessione toglie dall'ambiente tutte quelle variabili.)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ambiente = process.env;

// `claude auth status --json`: il login, come lo dice Claude Code (prima del registro: chi lancia la sessione lo chiede
// sempre, e le prove contano solo le sessioni). FINTO_CLAUDE_LOGIN: «no» (mai entrati), «scaduto», altrimenti entrato.
// Con un account inventato (CLAUDE_CONFIG_DIR che porta a una cartella di prova con «finto-login.json», solo LETTO:
// { "login": "si"|"no"|"scaduto", "email": "…" }) risponde per quell'account, con la mail come Claude Code vero.
if (process.argv[2] === 'auth' && process.argv[3] === 'status') {
  let account = null;
  try {
    if (ambiente.CLAUDE_CONFIG_DIR) account = JSON.parse(fs.readFileSync(path.join(ambiente.CLAUDE_CONFIG_DIR, 'finto-login.json'), 'utf8'));
  } catch {
    account = null;
  }
  const login = account?.login ?? ambiente.FINTO_CLAUDE_LOGIN ?? 'si';
  const dentro = login !== 'no';
  const scade = login === 'scaduto' ? '2020-01-01T00:00:00.000Z' : dentro ? '2999-01-01T00:00:00.000Z' : null;
  const email = account?.email ?? ambiente.FINTO_CLAUDE_EMAIL;
  process.stdout.write(`${JSON.stringify({ loggedIn: dentro, authMethod: dentro ? 'claude.ai' : 'none', loginExpiresAt: scade, ...(dentro && email ? { email } : {}) }, null, 2)}\n`);
  process.exit(dentro ? 0 : 1);
}

if (ambiente.FINTO_CLAUDE_REGISTRO) {
  const riga = {
    argomenti: process.argv.slice(2),
    cartella: process.cwd(),
    // le variabili che contano per sapere con quale account e sotto quale programma nascerebbe la sessione
    ambiente: Object.fromEntries(Object.entries(ambiente).filter(([nome]) => /^(CLAUDE|ANTHROPIC|ORCA|JARVIS|TELEGRAM)/i.test(nome))),
  };
  fs.appendFileSync(ambiente.FINTO_CLAUDE_REGISTRO, `${JSON.stringify(riga)}\n`, 'utf8');
}

// `claude mcp list`: l'elenco dei connettori con il loro stato, come lo stampa Claude Code. FINTO_CLAUDE_MCP lo
// sostituisce (anche vuoto: nessun connettore); di base c'è un Wevion Task finto, collegato. Nessuna rete.
if (process.argv[2] === 'mcp' && process.argv[3] === 'list') {
  process.stdout.write('Checking MCP server health...\n\n');
  process.stdout.write(`${ambiente.FINTO_CLAUDE_MCP ?? 'wevion: https://tasks.esempio.example/api/mcp (HTTP) - ✓ Connected'}\n`);
  process.exit(0);
}

/** Lancia un comando di Jarvis come farebbe la sessione: dalla cartella del cervello, `node ../jarvis.mjs …`. */
function jarvis(...argomenti) {
  return execFileSync(process.execPath, [path.join('..', 'jarvis.mjs'), ...argomenti], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// fermo come alle domande della prima volta: niente gancio, niente comandi (un'attesa vera, senza girare a vuoto)
const prima = Number(ambiente.FINTO_CLAUDE_PRIMA_MS ?? 0);
if (prima > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, prima);

// il primo turno finito per un errore dell'API (il limite d'uso): Claude Code vero chiama il gancio `StopFailure`, con
// il tipo d'errore e l'ultimo messaggio; nessuno strumento, quindi nessun segno di vita
if (ambiente.FINTO_CLAUDE_ERRORE) {
  spawnSync(process.execPath, [path.join('ganci', 'errore.mjs')], {
    input: JSON.stringify({ hook_event_name: 'StopFailure', error: ambiente.FINTO_CLAUDE_ERRORE, last_assistant_message: 'You\'ve hit your session limit · resets 3pm' }),
    encoding: 'utf8',
  });
}

// Un copione è un cervello che lavora: Claude Code vero passa dal gancio del freno a ogni strumento, e il gancio lascia
// il segno di vita (cervello-vivo.json). Qui il gancio si chiama una volta con un comando che passa (`ordini`), prima
// del copione; la prova del freno (FINTO_CLAUDE_FRENO e i copioni che la fanno) lo lascia già da sé.
if (ambiente.FINTO_CLAUDE_COPIONE && ambiente.FINTO_CLAUDE_FRENO !== '1') {
  spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'node ../jarvis.mjs ordini' } }),
    encoding: 'utf8',
  });
}

// FINTO_CLAUDE_FRENO=1: prima la prova del freno, come dice /avvio (Claude Code vero chiama il gancio da solo; qui si
// lancia a mano, con lo stesso ingresso). Serve dove gli ordini arrivano solo con il freno verificato (modalità vero).
if (ambiente.FINTO_CLAUDE_FRENO === '1') {
  const prova = spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'echo prova-del-freno-di-jarvis-sbk' } }),
    encoding: 'utf8',
  });
  if (JSON.parse(prova.stdout).hookSpecificOutput.permissionDecision !== 'deny') throw new Error('il gancio non ha negato la prova del freno');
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

// La parte del cervello dell'assistente installato con il task manager collegato: prende gli ordini uno dopo l'altro
// finché non lo spengono. A un ordine «fonti» fa come dice /fonti: `cosa-leggere`, poi chiede al gancio il permesso
// per gli strumenti di Wevion Task (deve passare la lettura e fermarsi la scrittura: l'esito va nel registro), «legge»
// due task inventati e li passa con `fonte task` e `fonte stato`. A un ordine della chat risponde come il copione
// «ordini». I file li scrive in FINTO_CLAUDE_LAVORI.
if (ambiente.FINTO_CLAUDE_COPIONE === 'taskmanager') {
  const gancio = (strumento) => {
    const r = spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: strumento, tool_input: {} }),
      encoding: 'utf8',
    });
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? 'nessuna' : 'nessuna';
  };
  const registra = (dato) => {
    if (ambiente.FINTO_CLAUDE_REGISTRO) fs.appendFileSync(ambiente.FINTO_CLAUDE_REGISTRO, `${JSON.stringify(dato)}\n`, 'utf8');
  };
  for (;;) {
    const sveglia = jarvis('attendi');
    const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
    if (!id) continue;
    const elenco = jarvis('ordini');
    if (/esegui \/fonti/.test(elenco)) {
      jarvis('ordine', id, 'preso');
      const cosa = jarvis('cosa-leggere');
      const permessi = Object.fromEntries(['list_tasks', 'get_task', 'config', 'team_workload', 'list_releases', 'create_task', 'update_task', 'add_comment', 'delete_task']
        .map((t) => [t, gancio(`mcp__wevion__${t}`)]));
      registra({ taskmanager: { cosaLeggere: cosa, permessi } });
      const lavori = ambiente.FINTO_CLAUDE_LAVORI;
      const scrivi = (nome, dato) => {
        const file = path.join(lavori, nome);
        fs.writeFileSync(file, JSON.stringify(dato), 'utf8');
        return file;
      };
      const domani = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      jarvis('fonte', 'task', scrivi('task.json', {
        task: [
          { codice: 'ES-21', titolo: 'Preparare la demo per il cliente Acme', stato: 'in corso', statoFonte: 'Doing', fase: 'Sviluppo', scopo: 'Mostrare ad Acme il flusso nuovo.', metodo: 'Dati di prova e una prova completa.', scadenza: domani, persona: 'Anna Verdi', link: 'https://tasks.esempio.example/task/ES-21' },
          { codice: 'ES-22', titolo: 'Collegare il pagamento del fornitore', stato: 'in attesa', statoFonte: 'Waiting', fase: 'Integrazione', scopo: 'Far partire i pagamenti automatici.', metodo: 'Le chiavi del fornitore, poi la prova.', blocco: 'aspetta le chiavi dal fornitore', persona: 'Anna Verdi' },
        ],
      }));
      jarvis('fonte', 'stato', scrivi('stato.json', { fonti: [{ nome: 'task', esito: 'ok' }] }));
      jarvis('ordine', id, 'fatto', '--esito', 'Fonti lette (cervello finto): 2 task dal task manager.');
    } else {
      const testo = elenco.match(/«(.*)»/s)?.[1] ?? '';
      jarvis('ordine', id, 'preso', '--risposta', 'Ricevuto: ci penso io.');
      jarvis('ordine', id, 'fatto', '--esito', `Fatto (cervello finto): ho letto «${testo}».`);
    }
  }
}

// La parte del cervello che legge lo storico per SBK (procedura /storico): fa la prova del freno, aspetta l'ordine,
// «legge» calendario e posta (dati inventati, in questo file) e li passa con il comando vero `fonte storico`, a due
// pezzi. Nei file mette apposta anche dei testi che NON devono arrivare da nessuna parte.
if (ambiente.FINTO_CLAUDE_COPIONE === 'storico') {
  const prova = spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'echo prova-del-freno-di-jarvis-sbk' } }),
    encoding: 'utf8',
  });
  if (JSON.parse(prova.stdout).hookSpecificOutput.permissionDecision !== 'deny') throw new Error('il gancio non ha negato la prova del freno');
  const sveglia = jarvis('attendi');
  const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
  const elenco = jarvis('ordini');
  if (!id || !/· storico ·/.test(elenco) || !/MAI il testo/.test(elenco)) throw new Error(`il copione si aspettava un ordine «storico», ha visto: ${elenco}`);
  jarvis('ordine', id, 'preso');
  const lavori = ambiente.FINTO_CLAUDE_LAVORI;
  const scrivi = (nome, dato) => {
    const file = path.join(lavori, nome);
    fs.writeFileSync(file, JSON.stringify(dato), 'utf8');
    return file;
  };
  const fa = (giorni) => new Date(Date.now() - giorni * 86400000).toISOString();
  jarvis('fonte', 'storico', scrivi('storico-calendario.json', {
    riunioni: [
      { id: 'evento-1@calendario.example', titolo: 'Globex term sheet', inizio: fa(10), minuti: 30, descrizione: 'TESTO-CHE-NON-DEVE-ENTRARE', partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' }] },
      { id: 'evento-2@calendario.example', titolo: 'Acme pilot review', inizio: fa(3), minuti: 45, partecipanti: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }] },
    ],
  }));
  jarvis('fonte', 'storico', scrivi('storico-posta.json', {
    messaggi: [
      { id: 'm-1', fonte: 'gmail', verso: 'ricevuto', quando: fa(9), titolo: 'Markup', corpo: 'TESTO-CHE-NON-DEVE-ENTRARE', persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
      { id: 'm-2', fonte: 'gmail', verso: 'inviato', quando: fa(8), titolo: 'Re: Markup', persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
      { id: 'C9:1700000000.000200', fonte: 'slack', verso: 'ricevuto', quando: fa(2), titolo: 'Messaggio diretto', testo: 'TESTO-CHE-NON-DEVE-ENTRARE', persone: [{ nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example' }] },
    ],
    persone: [{ nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO' }],
  }));
  jarvis('ordine', id, 'fatto', '--esito', 'Storico per SBK (cervello finto): 2 riunioni, 3 messaggi, 1 persona.');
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

// La parte del cervello che scrive come vuole la persona e impara come scrive («Come scrivo», procedure /fonti e
// /stile): chiede al gancio vero se i comandi `stile` passano senza conferma, legge le regole prima di una bozza (come
// dice il passo 4 di /fonti), chiede i campioni e propone una regola. Quello che ha letto lo scrive nel registro
// (FINTO_CLAUDE_REGISTRO), per la prova. Nessuna fonte vera: la prova non collega né Slack né la posta.
if (ambiente.FINTO_CLAUDE_COPIONE === 'stile') {
  // prima la prova del freno, come dice /avvio: senza, i messaggi della persona non si leggono
  const prova = spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'echo prova-del-freno-di-jarvis-sbk' } }),
    encoding: 'utf8',
  });
  if (JSON.parse(prova.stdout).hookSpecificOutput.permissionDecision !== 'deny') throw new Error('il gancio non ha negato la prova del freno');
  const decisione = (comando) => JSON.parse(
    spawnSync(process.execPath, [path.join('ganci', 'freno.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: comando } }),
      encoding: 'utf8',
    }).stdout,
  ).hookSpecificOutput.permissionDecision;
  const persona = 'Giulia Conti <giulia.conti@globex.example>';
  const regola = 'Saluta con «ciao» e il nome, senza «Gentile».';
  const da = '3 tuoi messaggi su Slack fra il 10/3 e il 12/3 (cervello finto)';
  const freno = {
    regole: decisione(`node ../jarvis.mjs stile --persona "${persona}"`),
    campioni: decisione('node ../jarvis.mjs stile campioni'),
    proponi: decisione(`node ../jarvis.mjs stile proponi --regola "${regola}" --da "${da}"`),
  };
  const regole = jarvis('stile', '--persona', persona);
  const campioni = jarvis('stile', 'campioni');
  const proposta = jarvis('stile', 'proponi', '--regola', regola, '--da', da);
  fs.appendFileSync(ambiente.FINTO_CLAUDE_REGISTRO, `${JSON.stringify({ stile: { freno, regole, campioni, proposta } })}\n`, 'utf8');
}

const ms = Number(ambiente.FINTO_CLAUDE_MS ?? 0);
setTimeout(() => process.exit(Number(ambiente.FINTO_CLAUDE_CODICE ?? 0)), ms);
