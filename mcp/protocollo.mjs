// Il protocollo MCP della porta, senza dipendenze: JSON-RPC 2.0 su stdio, un messaggio per riga.
//
// Qui c'è solo il protocollo (presentazione, ping, elenchi, chiamate, errori): cosa fanno gli strumenti e i prompt lo
// decide chi crea il server (mcp/strumenti.mjs, mcp/prompt.mjs). Verificato sulla CLI vera (Claude Code 2.1.335, 3/12):
// prima manda `server/discover` (una versione nuova del protocollo, 2026-07-28); a un «metodo sconosciuto» ripiega su
// `initialize` con `protocolVersion: "2025-11-25"`, poi `notifications/initialized` e `tools/list`.
//
// Limiti: una riga più lunga di MASSIMO_RIGA si scarta (con un errore senza id), e nessun messaggio d'errore porta il
// testo ricevuto.

/** Le versioni del protocollo che la porta conosce, dalla più recente. */
export const VERSIONI = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** Il messaggio più grande che si accetta: 4 MB. */
export const MASSIMO_RIGA = 4 * 1024 * 1024;

export const ERRORI = Object.freeze({
  analisi: -32700,
  richiesta: -32600,
  metodo: -32601,
  parametri: -32602,
  interno: -32603,
});

/** Una risposta d'errore JSON-RPC. */
function sbagliato(id, codice, messaggio) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code: codice, message: messaggio } };
}

const oggetto = (v) => v && typeof v === 'object' && !Array.isArray(v);
const idValido = (id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));

/** Un errore dei parametri: lo lancia chi gestisce uno strumento o un prompt sconosciuto. */
export class ErroreParametri extends Error {}

/**
 * Il server, senza trasporto: `gestisci(messaggio)` dà la risposta (o null per una notifica). Si prova senza stdio.
 * @param {object} cosa
 * @param {{ name: string, version: string, title?: string }} cosa.info
 * @param {string} [cosa.istruzioni]
 * @param {(ctx) => object[]} cosa.strumenti l'elenco degli strumenti (name, description, inputSchema, annotations)
 * @param {(nome: string, argomenti: object, ctx) => Promise<object>} cosa.chiama il risultato di tools/call
 * @param {(ctx) => object[]} cosa.prompt l'elenco dei prompt
 * @param {(nome: string, argomenti: object, ctx) => Promise<object>} cosa.prendiPrompt il risultato di prompts/get
 */
export function creaServer({ info, istruzioni = '', strumenti, chiama, prompt, prendiPrompt }) {
  const ctx = { client: null, versione: null, iniziato: false };

  async function gestisci(m) {
    if (!oggetto(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') {
      return sbagliato(oggetto(m) && idValido(m.id) ? m.id : null, ERRORI.richiesta, 'Richiesta JSON-RPC non valida.');
    }
    const notifica = !('id' in m);
    if (!notifica && !idValido(m.id)) return sbagliato(null, ERRORI.richiesta, 'Identificativo della richiesta non valido.');
    const parametri = m.params === undefined ? {} : m.params;
    if (!oggetto(parametri)) return notifica ? null : sbagliato(m.id, ERRORI.parametri, 'I parametri devono essere un oggetto.');

    if (notifica) {
      // notifications/initialized, notifications/cancelled e le altre: nessuna risposta
      if (m.method === 'notifications/initialized') ctx.iniziato = true;
      return null;
    }
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    try {
      switch (m.method) {
        case 'initialize': {
          const chiesta = typeof parametri.protocolVersion === 'string' ? parametri.protocolVersion : null;
          ctx.versione = chiesta && VERSIONI.includes(chiesta) ? chiesta : VERSIONI[0];
          const c = oggetto(parametri.clientInfo) ? parametri.clientInfo : {};
          ctx.client = {
            name: typeof c.name === 'string' ? c.name.replace(/[^\w .@/+-]/g, '').slice(0, 60) : '',
            version: typeof c.version === 'string' ? c.version.replace(/[^\w .+-]/g, '').slice(0, 30) : '',
          };
          return ok({
            protocolVersion: ctx.versione,
            capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
            serverInfo: info,
            ...(istruzioni ? { instructions: istruzioni } : {}),
          });
        }
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: strumenti(ctx) });
        case 'tools/call': {
          if (typeof parametri.name !== 'string') return sbagliato(m.id, ERRORI.parametri, 'Manca il nome dello strumento.');
          const argomenti = parametri.arguments === undefined || parametri.arguments === null ? {} : parametri.arguments;
          if (!oggetto(argomenti)) return sbagliato(m.id, ERRORI.parametri, 'Gli argomenti devono essere un oggetto.');
          return ok(await chiama(parametri.name, argomenti, ctx));
        }
        case 'prompts/list':
          return ok({ prompts: prompt(ctx) });
        case 'prompts/get': {
          if (typeof parametri.name !== 'string') return sbagliato(m.id, ERRORI.parametri, 'Manca il nome del prompt.');
          const argomenti = parametri.arguments === undefined || parametri.arguments === null ? {} : parametri.arguments;
          if (!oggetto(argomenti)) return sbagliato(m.id, ERRORI.parametri, 'Gli argomenti devono essere un oggetto.');
          return ok(await prendiPrompt(parametri.name, argomenti, ctx));
        }
        default:
          return sbagliato(m.id, ERRORI.metodo, 'Metodo non disponibile.');
      }
    } catch (e) {
      if (e instanceof ErroreParametri) return sbagliato(m.id, ERRORI.parametri, e.message);
      return sbagliato(m.id, ERRORI.interno, 'Errore interno della porta.');
    }
  }

  /** Una riga ricevuta: la risposta da scrivere (o null). */
  async function riga(testo) {
    const t = testo.trim();
    if (!t) return null;
    let m;
    try {
      m = JSON.parse(t);
    } catch {
      return sbagliato(null, ERRORI.analisi, 'Il messaggio non è un JSON valido.');
    }
    // i lotti (JSON-RPC batch) non fanno parte di MCP dal 2025-06-18: si rifiutano
    if (Array.isArray(m)) return sbagliato(null, ERRORI.richiesta, 'I lotti di richieste non sono accettati.');
    return gestisci(m);
  }

  return { gestisci, riga, ctx };
}

/**
 * Collega il server a stdin e stdout. Le richieste si servono una alla volta, nell'ordine in cui arrivano.
 * @param {{ riga: (t: string) => Promise<object|null> }} server
 * @param {{ ingresso?: NodeJS.ReadableStream, uscita?: NodeJS.WritableStream, fine?: () => void }} [dove]
 */
export function avviaStdio(server, { ingresso = process.stdin, uscita = process.stdout, fine = () => process.exit(0) } = {}) {
  let resto = '';
  let scarta = false;
  let coda = Promise.resolve();
  const scrivi = (risposta) => {
    if (!risposta) return;
    try {
      uscita.write(`${JSON.stringify(risposta)}\n`);
    } catch {
      // chi ci ha lanciato se n'è andato
    }
  };
  const servi = (testo) => {
    coda = coda.then(() => server.riga(testo)).then(scrivi, () => scrivi(sbagliato(null, ERRORI.interno, 'Errore interno della porta.')));
  };
  ingresso.setEncoding?.('utf8');
  ingresso.on('data', (pezzo) => {
    let dati = resto + pezzo;
    resto = '';
    let a;
    while ((a = dati.indexOf('\n')) >= 0) {
      const testo = dati.slice(0, a);
      dati = dati.slice(a + 1);
      if (scarta) {
        // la fine di una riga troppo lunga: si butta
        scarta = false;
        continue;
      }
      if (testo.length > MASSIMO_RIGA) {
        scrivi(sbagliato(null, ERRORI.richiesta, `Messaggio troppo grande: al massimo ${MASSIMO_RIGA / 1024 / 1024} MB per volta.`));
        continue;
      }
      servi(testo);
    }
    if (dati.length > MASSIMO_RIGA) {
      if (!scarta) scrivi(sbagliato(null, ERRORI.richiesta, `Messaggio troppo grande: al massimo ${MASSIMO_RIGA / 1024 / 1024} MB per volta.`));
      scarta = true;
      dati = '';
    }
    resto = dati;
  });
  ingresso.on('end', () => {
    if (resto.trim() && !scarta) servi(resto);
    coda.finally(fine);
  });
  uscita.on?.('error', () => fine());
}
