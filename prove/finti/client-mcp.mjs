// Un client MCP di prova che parla stdio con la porta vera (`node mcp/porta.mjs --config …`), come farebbe il Claude
// dell'altra parte: una richiesta JSON-RPC per riga, le risposte prese per id. Tiene tutte le righe ricevute (per
// cercarci dentro un segreto) e quello che la porta scrive su stderr.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RADICE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PORTA = path.join(RADICE, 'mcp', 'porta.mjs');

/** L'ambiente di questo processo senza i segni del cervello (la porta lancia da lì rifiuterebbe di partire). */
export function ambienteSenzaCervello(extra = {}) {
  const e = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^JARVIS_SBK_(SESSIONE|CONFIG)$/i.test(k)) e[k] = v;
  return { ...e, ...extra };
}

/**
 * Lancia la porta e dà il client.
 * @param {{ config: string, ambiente?: object, argomenti?: string[] }} cosa
 */
export function apriClient({ config, ambiente = ambienteSenzaCervello(), argomenti = null }) {
  const figlio = spawn(process.execPath, [PORTA, ...(argomenti ?? ['--config', config])], { env: ambiente, stdio: ['pipe', 'pipe', 'pipe'] });
  const attese = new Map();
  const righe = [];
  const senzaId = [];
  let errori = '';
  let resto = '';
  let prossimo = 1;
  const uscita = new Promise((risolvi) => figlio.on('exit', (codice) => risolvi(codice)));
  figlio.stderr.setEncoding('utf8');
  figlio.stderr.on('data', (t) => {
    errori += t;
  });
  figlio.stdout.setEncoding('utf8');
  figlio.stdout.on('data', (pezzo) => {
    resto += pezzo;
    let a;
    while ((a = resto.indexOf('\n')) >= 0) {
      const riga = resto.slice(0, a);
      resto = resto.slice(a + 1);
      if (!riga.trim()) continue;
      righe.push(riga);
      const m = JSON.parse(riga);
      const chi = attese.get(m.id);
      if (chi) {
        attese.delete(m.id);
        chi(m);
      } else senzaId.push(m);
    }
  });
  figlio.stdin.on('error', () => {});

  const client = {
    figlio,
    righe,
    senzaId,
    uscita,
    stderr: () => errori,
    /** Una richiesta: la risposta intera ({ result } o { error }). */
    richiesta(method, params, { tempoMs = 15000 } = {}) {
      const id = prossimo++;
      return new Promise((risolvi, rifiuta) => {
        const timer = setTimeout(() => {
          attese.delete(id);
          rifiuta(new Error(`nessuna risposta a ${method} in ${tempoMs} ms`));
        }, tempoMs);
        attese.set(id, (m) => {
          clearTimeout(timer);
          risolvi(m);
        });
        figlio.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })}\n`);
      });
    },
    notifica(method, params) {
      figlio.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })}\n`);
    },
    /** Scrive una riga così com'è (per le prove degli errori). */
    scrivi(testo) {
      figlio.stdin.write(testo);
    },
    /** La prossima risposta senza id (gli errori di analisi), entro il tempo. */
    async prossimaSenzaId(tempoMs = 5000) {
      const fine = Date.now() + tempoMs;
      while (Date.now() < fine) {
        if (senzaId.length) return senzaId.shift();
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('nessuna risposta senza id');
    },
    /** La presentazione, come la fa Claude Code (verificato: prima `server/discover`, poi `initialize`). */
    async presentati({ versione = '2025-11-25', nome = 'claude-code' } = {}) {
      const scoperta = await client.richiesta('server/discover', { _meta: {} });
      const r = await client.richiesta('initialize', { protocolVersion: versione, capabilities: {}, clientInfo: { name: nome, version: '9.9.9' } });
      client.notifica('notifications/initialized');
      return { scoperta, init: r };
    },
    /** Una chiamata a uno strumento: il risultato ({ content, structuredContent, isError }). */
    async strumento(name, args = {}) {
      const r = await client.richiesta('tools/call', { name, arguments: args });
      if (r.error) throw Object.assign(new Error(r.error.message), { codice: r.error.code });
      return r.result;
    },
    async chiudi() {
      figlio.stdin.end();
      const t = setTimeout(() => figlio.kill(), 5000);
      const codice = await uscita;
      clearTimeout(t);
      return codice;
    },
  };
  return client;
}

/** Il testo di un risultato di uno strumento. */
export const testoDi = (r) => (r?.content ?? []).map((c) => c.text ?? '').join('\n');
