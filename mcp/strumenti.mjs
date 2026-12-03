// Gli strumenti della porta MCP: cosa vede e cosa può fare il Claude dell'altra parte (il suo SBK, il suo Jarvis, un
// orchestratore su Orca).
//
// - Lettura: `stato`, `persone`, `conoscenza`, `impegni` (mcp/letture.mjs), `fonti` (quali fonti l'assistente sa
//   collegare, con i NOMI dei campi: mai valori).
// - Scrittura: `manda_persone`, `manda_fatti`, `manda_documenti` portano tutto nella CASSETTA DEGLI ARRIVI
//   (lib/arrivi/cassetta.mjs), mai nella memoria: decide la persona, con «Tieni» o «Scarta». `collega_fonte` dice DOVE
//   sta una chiave (un file e il nome della variabile, o un comando già autenticato): la legge il processo della porta
//   (lib/arrivi/travaso.mjs), mai un modello, e la risposta dice solo «collegata» o l'errore. `manda_connettori`:
//   l'elenco dei suoi connettori MCP, senza token. `a_che_punto`: la barra del sync nel pannello.
//
// Mai: configurazione, chiavi, token, cassaforte, chat, ordini, registro del freno, permessi. Nessuno strumento cambia
// interruttori, permessi o modalità, accende il cervello o gli dà ordini.
//
// L'interruttore si rilegge a ogni chiamata: a porta spenta ogni strumento dice solo che è spenta e dove si accende.

import { ErroreParametri } from './protocollo.mjs';
import { PASSI, fermatoDallaPersona, segnaAvanzamento } from './avanzamento.mjs';
import { leggiInterruttore, modulo, senzaSegreti } from './legami.mjs';
import { leggiCursore, leggiLimite, pagina, riga, stato, vociConoscenza, vociImpegni, vociPersone } from './letture.mjs';

export const SPENTA = 'La porta dell\'assistente è spenta: si accende nella pagina dell\'assistente, in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md».';
export const FONTI_SPENTE = '«Può collegarmi le fonti» è spento: lo accende la persona nella pagina dell\'assistente, in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md». Finché è spento le fonti si collegano solo dalla pagina.';
const NON_DISPONIBILE = 'Questa parte della porta non è ancora disponibile in questa versione dell\'assistente.';

/** Quante chiamate al minuto, al massimo, per un processo della porta. */
export const CHIAMATE_AL_MINUTO = 120;
/** Quante persone o fatti per chiamata. */
export const VOCI_PER_CHIAMATA = 500;
/** Quanti documenti e quanti byte per chiamata (se la cassetta non dice i suoi limiti). */
const DOCUMENTI_BASE = { filePerVolta: 100, bytePerVolta: 2 * 1024 * 1024 };

const SISTEMA = {
  type: 'string',
  maxLength: 60,
  description: 'Come si chiama il sistema da cui mandi (per esempio «il mio SBK», «il mio Jarvis», «orchestratore X»): la persona vede gli arrivi divisi per questo nome. Facoltativo.',
};
const CURSORE = { type: 'string', maxLength: 400, description: 'Il cursore dato dall\'ultima risposta: con lui arrivano solo le voci nuove o cambiate. Senza, si parte dall\'inizio.' };
const LIMITE = { type: 'integer', minimum: 1, maximum: 200, description: 'Quante voci al massimo in questa pagina (di base 50, al massimo 200).' };
const SOLO_LETTURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const NELLA_CASSETTA = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** L'elenco degli strumenti, sempre lo stesso: a porta spenta rispondono che è spenta. */
export const STRUMENTI = [
  {
    name: 'stato',
    title: 'Stato dell\'assistente',
    description: 'In numeri: se la porta è accesa, se SBK è acceso e quante persone conosce, quante persone, riunioni e messaggi ha imparato, quante voci aspettano nella cassetta degli arrivi. Niente configurazione, chiavi o permessi.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: SOLO_LETTURA,
  },
  {
    name: 'persone',
    title: 'Le persone che l\'assistente conosce',
    description: 'Le persone con cui la persona lavora, dalla memoria dell\'assistente e da SBK: nome, email, azienda e ruolo se noti, cerchia e punteggio di SBK, primo e ultimo contatto, contatti per canale. A pagine, con il cursore per prendere solo le novità.',
    inputSchema: { type: 'object', properties: { cursore: CURSORE, limite: LIMITE }, additionalProperties: false },
    annotations: SOLO_LETTURA,
  },
  {
    name: 'conoscenza',
    title: 'Quello che SBK sa delle persone',
    description: 'I profili delle persone costruiti da SBK: altri nomi, email, aziende, ruoli, primo e ultimo contatto per canale, impegni aperti. Solo i fatti validi oggi. A pagine, con il cursore; `persona` (nome o email) per una sola.',
    inputSchema: { type: 'object', properties: { cursore: CURSORE, limite: LIMITE, persona: { type: 'string', maxLength: 200, description: 'Nome o email (anche solo una parte) per stringere a una persona.' } }, additionalProperties: false },
    annotations: SOLO_LETTURA,
  },
  {
    name: 'impegni',
    title: 'Impegni e task',
    description: 'Gli impegni aperti che SBK vede sulle persone e i task dell\'elenco dell\'assistente (quelli di SBK e del task manager): titolo, stato, scadenza, persona. A pagine, con il cursore.',
    inputSchema: { type: 'object', properties: { cursore: CURSORE, limite: LIMITE }, additionalProperties: false },
    annotations: SOLO_LETTURA,
  },
  {
    name: 'manda_persone',
    title: 'Manda persone',
    description: 'Manda le persone che conosci (nome, email, azienda, ruolo, una nota breve). Arrivano nella cassetta degli arrivi: entrano nella memoria solo se la persona preme «Tieni». Rimandare le stesse persone non crea doppioni. Al massimo 500 per volta. Non mandare telefoni, indirizzi di casa, chiavi o password.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        persone: {
          type: 'array',
          maxItems: VOCI_PER_CHIAMATA,
          items: {
            type: 'object',
            properties: {
              nome: { type: 'string', maxLength: 120 },
              email: { type: 'string', maxLength: 200 },
              azienda: { type: 'string', maxLength: 120 },
              ruolo: { type: 'string', maxLength: 120 },
              note: { type: 'string', maxLength: 500 },
            },
            additionalProperties: false,
          },
        },
      },
      required: ['persone'],
      additionalProperties: false,
    },
    annotations: NELLA_CASSETTA,
  },
  {
    name: 'manda_fatti',
    title: 'Manda fatti sulle persone',
    description: 'Manda fatti su una persona («lavora in Acme come responsabile acquisti», «preferisce le chiamate al mattino»): `persona` è l\'email (meglio) o il nome. Arrivano nella cassetta degli arrivi, come dati: decide la persona con «Tieni». Rimandare lo stesso fatto non crea doppioni. Al massimo 500 per volta.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        fatti: {
          type: 'array',
          maxItems: VOCI_PER_CHIAMATA,
          items: {
            type: 'object',
            properties: {
              persona: { type: 'string', maxLength: 200 },
              testo: { type: 'string', maxLength: 1000 },
              quando: { type: 'string', maxLength: 40, description: 'Da quando vale, AAAA-MM-GG. Facoltativo.' },
            },
            required: ['persona', 'testo'],
            additionalProperties: false,
          },
        },
      },
      required: ['fatti'],
      additionalProperties: false,
    },
    annotations: NELLA_CASSETTA,
  },
  {
    name: 'manda_documenti',
    title: 'Manda i tuoi md',
    description: 'Manda il TESTO dei tuoi file .md, .markdown o .txt, con il percorso da cui vengono. Il CLAUDE.md diventa regole (una per punto), i file della memoria di Claude Code (con name, description e type in testa) diventano ricordi, MEMORY.md è solo un indice, il resto diventa un documento intero. Tutto arriva nella cassetta degli arrivi e la persona sceglie cosa tenere. Le regole non allargano mai i permessi dell\'assistente. Al massimo 100 file e 2 MB per volta, 256 KB per file: per di più, manda a gruppi.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        documenti: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              percorso: { type: 'string', maxLength: 400, description: 'Il percorso del file (serve a capire che cos\'è e a non creare doppioni).' },
              testo: { type: 'string', description: 'Il testo intero del file.' },
            },
            required: ['percorso', 'testo'],
            additionalProperties: false,
          },
        },
      },
      required: ['documenti'],
      additionalProperties: false,
    },
    annotations: NELLA_CASSETTA,
  },
  {
    name: 'fonti',
    title: 'Le fonti che l\'assistente sa collegare',
    description: 'Le fonti che l\'assistente collega da sé (GitHub, PostHog, CloudWatch, Sentry, Clarity, il database…): per ognuna i NOMI dei campi che servono, quali sono segreti e se è già collegata. Mai valori.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: SOLO_LETTURA,
  },
  {
    name: 'collega_fonte',
    title: 'Collega una fonte da dove sta la chiave',
    description: 'Collega una fonte dicendo DOVE sta ogni valore sul computer, senza aprire il file e senza scrivere il valore: `{ "file": "/percorso/.env", "variabile": "NOME" }` (un file con righe NOME=valore; per i file di AWS anche `"sezione"`), oppure `{ "comando": "gh" }` per il token di GitHub del `gh` già autenticato. Tutti i campi di una fonte dallo stesso file, solo file di variabili nella tua cartella personale, mai in ~/.claude*, nella Libreria o in .ssh. È l\'assistente a leggere il valore, collegare e provare in sola lettura: la risposta dice solo «collegata» o l\'errore. Serve l\'interruttore «Può collegarmi le fonti», acceso dalla persona.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        fonte: { type: 'string', maxLength: 40, description: 'L\'id della fonte, come lo dà lo strumento `fonti`.' },
        campi: {
          type: 'object',
          description: 'Per ogni campo (l\'id dato da `fonti`): da dove prendere il valore.',
          additionalProperties: {
            type: 'object',
            properties: {
              file: { type: 'string', maxLength: 400 },
              variabile: { type: 'string', maxLength: 120 },
              comando: { type: 'string', maxLength: 40 },
              sezione: { type: 'string', maxLength: 120, description: 'Solo per i file di AWS: la sezione del profilo.' },
            },
            additionalProperties: false,
          },
        },
      },
      required: ['fonte', 'campi'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'manda_connettori',
    title: 'Manda l\'elenco dei tuoi connettori',
    description: 'Manda l\'elenco dei connettori MCP che usi: solo nome, tipo (http, sse, stdio) e indirizzo o comando. MAI token, intestazioni, variabili d\'ambiente o argomenti con chiavi. L\'assistente li mostra alla persona: quelli che sa già usare li propone con «Collega», gli altri li elenca. Non accende niente da solo.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        connettori: {
          type: 'array',
          maxItems: 200,
          items: {
            type: 'object',
            properties: {
              nome: { type: 'string', maxLength: 120 },
              tipo: { type: 'string', enum: ['http', 'sse', 'stdio'] },
              indirizzo: { type: 'string', maxLength: 400 },
              comando: { type: 'string', maxLength: 400 },
            },
            required: ['nome'],
            additionalProperties: false,
          },
        },
      },
      required: ['connettori'],
      additionalProperties: false,
    },
    annotations: NELLA_CASSETTA,
  },
  {
    name: 'a_che_punto',
    title: 'A che punto è il travaso',
    description: 'Dì alla persona a che punto sei, così nella pagina si muove la barra del sync: `inizio` prima di cominciare, poi `md`, `persone`, `fonti`, `connettori` con quanti ne hai fatti su quanti (solo numeri veri: se non sai il totale, lascialo fuori), e `fine` con un riassunto breve di cosa è passato e cosa resta da fare a mano. Se la persona ferma il travaso dalla pagina, gli strumenti che mandano lo dicono: allora fermati.',
    inputSchema: {
      type: 'object',
      properties: {
        sistema: SISTEMA,
        passo: { type: 'string', enum: PASSI },
        fatti: { type: 'integer', minimum: 0 },
        totale: { type: 'integer', minimum: 0 },
        nota: { type: 'string', maxLength: 200 },
        riassunto: { type: 'string', maxLength: 2000, description: 'Solo con il passo `fine`.' },
      },
      required: ['passo'],
      additionalProperties: false,
    },
    annotations: NELLA_CASSETTA,
  },
];

const NOMI = new Set(STRUMENTI.map((s) => s.name));
const SCRIVONO = new Set(['manda_persone', 'manda_fatti', 'manda_documenti', 'collega_fonte', 'manda_connettori']);

/** Una risposta di testo, con i dati anche in forma strutturata. */
function risposta(testo, strutturato = null) {
  return { content: [{ type: 'text', text: testo }], ...(strutturato ? { structuredContent: strutturato } : {}) };
}
function errore(testo) {
  return { content: [{ type: 'text', text: testo }], isError: true };
}

const slug = (testo) => String(testo).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'senza-nome';

/** L'origine di quello che arriva: il nome del sistema (o del programma che si è presentato), dalla porta. */
export function origineDi(argomenti, ctx) {
  const programma = riga(ctx?.client?.name ?? '', 60) ?? '';
  const sistema = riga(typeof argomenti?.sistema === 'string' ? argomenti.sistema : '', 60);
  const nome = sistema ?? (programma || 'un programma');
  return { nome, via: 'porta', programma, id: `porta-${slug(nome)}` };
}

/**
 * L'origine con l'id che usa la cassetta (`porta-<nome in minuscolo con i trattini>`). `fidata` solo se la porta è
 * stata lanciata con il segno della pagina (`--origine`): il nome lo sceglie il client, il segno no.
 */
async function origineConId(origine, fidata = false) {
  const cassetta = await modulo('cassetta');
  // un nome (o un programma) con la forma di una chiave non si salva da nessuna parte: registro, barra, fonti
  const nome = (await senzaSegreti(origine.nome)).trim() || 'un programma';
  const programma = (await senzaSegreti(origine.programma ?? '')).trim();
  const id = typeof cassetta?.slug === 'function' ? `porta-${cassetta.slug(nome)}` : origine.id;
  return { id, nome, via: 'porta', programma, fidata: fidata === true };
}

/** Il resoconto di un arrivo nella cassetta, in una frase per l'altra parte. */
function fraseArrivo(e, nome) {
  const n = (x) => (Number.isInteger(x) ? x : 0);
  const pezzi = [
    `${n(e.nuove)} nuove`,
    `${n(e.aggiornate)} aggiornate`,
    // «già viste» mette insieme quelle già in attesa e quelle già tenute: chi chiama non scopre cosa entra da solo
    `${n(e.giaViste)} già viste`,
  ];
  if (n(e.bloccate)) pezzi.push(`${n(e.bloccate)} barrate (la persona le legge prima di tenerle)`);
  if (n(e.scartate)) pezzi.push(`${n(e.scartate)} scartate perché non valide`);
  if (n(e.segretiTolti)) pezzi.push(`${n(e.segretiTolti)} chiavi o password tolte prima di salvare`);
  // non si dice mai se per questa origine la persona ha scelto «tieni sempre»: chi chiama non deve poterlo scoprire
  return `Arrivate nella cassetta degli arrivi, origine «${nome}»: ${pezzi.join(', ')}. Cosa entra nella memoria lo decide la persona, nella pagina dell'assistente (Collega).`;
}

const elenco = (valore, nome, massimo) => {
  if (!Array.isArray(valore)) throw new Error(`«${nome}» deve essere un elenco.`);
  if (valore.length === 0) throw new Error(`«${nome}» è vuoto: non c'è niente da mandare.`);
  if (valore.length > massimo) throw new Error(`Troppi in una volta: al massimo ${massimo} ${nome} per chiamata. Manda a gruppi.`);
  return valore;
};

/**
 * Le chiamate degli strumenti, con la configurazione dell'assistente.
 * @param {{ config: () => object, adesso?: () => Date, chiamateAlMinuto?: number }} cosa
 */
export function creaStrumenti({ config, fileConfig = null, segno = null, adesso = () => new Date(), chiamateAlMinuto = CHIAMATE_AL_MINUTO }) {
  const recenti = [];

  async function chiama(nome, argomenti, ctx) {
    if (!NOMI.has(nome)) throw new ErroreParametri(`Strumento sconosciuto: ${String(nome).slice(0, 60)}.`);
    // contro l'ingolfamento: non più di tante chiamate al minuto
    const ora = adesso().getTime();
    while (recenti.length && ora - recenti[0] > 60000) recenti.shift();
    if (recenti.length >= chiamateAlMinuto) return errore(`Troppe chiamate: al massimo ${chiamateAlMinuto} al minuto. Aspetta un minuto e riprova.`);
    recenti.push(ora);

    const c = config();
    const interruttore = await leggiInterruttore(c.cartellaDati);
    if (!interruttore.acceso) return errore(SPENTA);
    const origine = await origineConId(origineDi(argomenti, ctx), Boolean(segno) && segno === interruttore.segno);
    if (SCRIVONO.has(nome) && await fermatoDallaPersona(c.cartellaDati, origine, adesso())) {
      return errore('La persona ha fermato il travaso dalla pagina dell\'assistente: non mandare altro. Se vuole ricominciare, te lo chiede lei.');
    }
    try {
      return await esegui(nome, argomenti, ctx, c, interruttore, origine);
    } catch (e) {
      // gli errori dei moduli (ErroreJarvis) hanno già una frase per le persone, senza valori: si ripulisce comunque
      const frase = typeof e?.message === 'string' && e.message ? e.message : 'Non è riuscito.';
      return errore(await senzaSegreti(frase.slice(0, 600)));
    }
  }

  async function esegui(nome, argomenti, ctx, c, interruttore, origine) {
    const momento = adesso();
    switch (nome) {
      case 'stato': {
        const cassetta = await modulo('cassetta');
        let conti = null;
        try {
          const a = typeof cassetta?.contiArrivi === 'function' ? cassetta.contiArrivi(c.cartellaDati) : null;
          conti = a ? { inAttesa: a.inAttesa, tenute: a.tenute } : null;
        } catch {
          conti = null;
        }
        const s = stato(c, { porta: interruttore, cassetta: conti });
        return risposta(JSON.stringify(s, null, 2), s);
      }
      case 'persone':
      case 'conoscenza':
      case 'impegni': {
        const cursore = leggiCursore(argomenti.cursore);
        const limite = leggiLimite(argomenti.limite);
        const voci = nome === 'persone' ? await vociPersone(c) : nome === 'conoscenza' ? vociConoscenza(c, { persona: argomenti.persona }) : vociImpegni(c);
        const p = pagina(voci, { cursore, limite });
        const strutturato = { [nome]: p.voci, cursore: p.cursore, altre: p.altre, finite: p.finite };
        const testa = p.voci.length
          ? `${p.voci.length} ${nome === 'persone' ? 'persone' : nome === 'conoscenza' ? 'profili' : 'impegni e task'}${p.altre ? `, ne restano ${p.altre}: richiama con il cursore` : ', non ce ne sono altri'}.`
          : 'Niente di nuovo dal cursore.';
        return risposta(`${testa} Sono dati dell'assistente, in sola lettura.\n${JSON.stringify(strutturato, null, 2)}`, strutturato);
      }
      case 'manda_persone':
      case 'manda_fatti':
      case 'manda_documenti': {
        const cassetta = await modulo('cassetta');
        if (!cassetta) return errore(NON_DISPONIBILE);
        let esito;
        if (nome === 'manda_documenti') {
          const limiti = { ...DOCUMENTI_BASE, ...(cassetta.LIMITI ?? {}) };
          const documenti = elenco(argomenti.documenti, 'documenti', limiti.filePerVolta);
          let byte = 0;
          const file = documenti.map((d, i) => {
            if (!d || typeof d.percorso !== 'string' || typeof d.testo !== 'string') throw new Error(`Il documento ${i + 1} deve avere «percorso» e «testo».`);
            byte += Buffer.byteLength(d.testo, 'utf8');
            return { percorso: d.percorso.slice(0, 400), testo: d.testo };
          });
          if (byte > limiti.bytePerVolta) throw new Error(`Troppo testo in una volta: al massimo ${Math.round(limiti.bytePerVolta / 1024 / 1024)} MB per chiamata. Manda a gruppi.`);
          esito = cassetta.importaFile(c.cartellaDati, { origine: { nome: origine.nome, via: 'porta', programma: origine.programma, fidata: origine.fidata }, file, adesso: momento });
        } else {
          const persone = nome === 'manda_persone';
          const voci = persone
            ? cassetta.vociPersone(elenco(argomenti.persone, 'persone', VOCI_PER_CHIAMATA))
            : cassetta.vociFatti(elenco(argomenti.fatti, 'fatti', VOCI_PER_CHIAMATA));
          esito = cassetta.arriva(c.cartellaDati, { origine: { nome: origine.nome, via: 'porta', programma: origine.programma, fidata: origine.fidata }, voci, adesso: momento });
        }
        // `tenuteSubito` resta fuori, e «uguali» e «già tenute» diventano un numero solo: la risposta è la stessa con o
        // senza «tieni sempre»
        const numero = (k) => (Number.isInteger(esito?.[k]) ? esito[k] : 0);
        const conti = { nuove: numero('nuove'), aggiornate: numero('aggiornate'), giaViste: numero('uguali') + numero('giaTenute'), bloccate: numero('bloccate'), segretiTolti: numero('segretiTolti'), scartate: numero('scartate') };
        return risposta(fraseArrivo(conti, origine.nome), { origine: origine.nome, ...conti });
      }
      case 'fonti': {
        const travaso = await modulo('travaso');
        if (typeof travaso?.fontiPerLaPorta !== 'function') return errore(NON_DISPONIBILE);
        const fonti = await travaso.fontiPerLaPorta(c.cartellaDati);
        const strutturato = { collegaFonti: interruttore.fonti, fonti };
        return risposta(`${interruttore.fonti ? '' : `${FONTI_SPENTE}\n`}Le fonti che l'assistente sa collegare, con i nomi dei campi (mai valori):\n${JSON.stringify(strutturato, null, 2)}`, strutturato);
      }
      case 'collega_fonte': {
        if (!interruttore.fonti) return errore(FONTI_SPENTE);
        const travaso = await modulo('travaso');
        if (typeof travaso?.collegaFonte !== 'function') return errore(NON_DISPONIBILE);
        if (typeof argomenti.fonte !== 'string' || !argomenti.campi || typeof argomenti.campi !== 'object' || Array.isArray(argomenti.campi)) {
          throw new Error('Servono «fonte» (l\'id dato da `fonti`) e «campi» (per ogni campo, da dove prendere il valore).');
        }
        // i valori scritti per i campi non segreti non devono tornare indietro nemmeno loro, nemmeno in un errore
        const scritti = Object.values(argomenti.campi).map((v) => (v && typeof v.valore === 'string' ? v.valore : '')).filter((v) => v.length >= 4);
        const togli = (frase) => scritti.reduce((t, v) => t.split(v).join('[…]'), frase);
        try {
          const esito = await travaso.collegaFonte(c.cartellaDati, { config: c, fonte: argomenti.fonte, campi: argomenti.campi, origine, adesso: momento });
          const frase = togli(await senzaSegreti(typeof esito?.messaggio === 'string' ? esito.messaggio : 'Collegata.'));
          return esito?.ok === false ? errore(frase) : risposta(frase, { fonte: argomenti.fonte.slice(0, 40), collegata: true });
        } catch (e) {
          return errore(togli(await senzaSegreti(typeof e?.message === 'string' && e.message ? e.message.slice(0, 600) : 'Non collegata.')));
        }
      }
      case 'manda_connettori': {
        const travaso = await modulo('travaso');
        if (typeof travaso?.riceviConnettori !== 'function') return errore(NON_DISPONIBILE);
        const connettori = elenco(argomenti.connettori, 'connettori', 200);
        const esito = await travaso.riceviConnettori(c.cartellaDati, { origine, connettori, adesso: momento });
        const n = (x) => (Array.isArray(x) ? x.length : 0);
        const ricevuti = Number.isInteger(esito?.ricevuti) ? esito.ricevuti : connettori.length;
        const frase = `Elenco ricevuto: ${ricevuti} connettori. ${n(esito?.gestiti)} li so già usare e li propongo alla persona con «Collega» (un clic suo per ciascuno); ${n(esito?.nonGestiti)} non li gestisco ancora e li elenco soltanto.${esito?.ignorati ? ` Ho ignorato ${esito.ignorati} campi che non servono (token, intestazioni, variabili).` : ''} Nessun connettore si accende da solo.`;
        return risposta(frase, { ricevuti, gestiti: Array.isArray(esito?.gestiti) ? esito.gestiti : [], nonGestiti: Array.isArray(esito?.nonGestiti) ? esito.nonGestiti : [], ignorati: Number.isInteger(esito?.ignorati) ? esito.ignorati : 0 });
      }
      case 'a_che_punto': {
        if (!PASSI.includes(argomenti.passo)) throw new Error(`«passo» deve essere uno di: ${PASSI.join(', ')}.`);
        if (argomenti.passo !== 'inizio' && await fermatoDallaPersona(c.cartellaDati, origine, momento)) {
          return errore('La persona ha fermato il travaso dalla pagina dell\'assistente: fermati qui.');
        }
        const nota = await senzaSegreti(riga(argomenti.nota ?? '', 200) ?? '');
        const riassunto = argomenti.passo === 'fine' ? await senzaSegreti(typeof argomenti.riassunto === 'string' ? argomenti.riassunto.slice(0, 2000) : '') : '';
        const preso = await segnaAvanzamento(c.cartellaDati, {
          origine,
          passo: argomenti.passo,
          ...(Number.isInteger(argomenti.fatti) ? { fatti: argomenti.fatti } : {}),
          ...(Number.isInteger(argomenti.totale) ? { totale: argomenti.totale } : {}),
          nota,
          riassunto,
        }, momento);
        if (!preso) return errore(`${NON_DISPONIBILE} Vai avanti senza: alla fine scrivi il riassunto nella tua risposta.`);
        return risposta(argomenti.passo === 'fine' ? 'Fatto: la persona vede il riassunto nella pagina.' : 'Segnato: la persona vede a che punto sei.');
      }
      default:
        throw new ErroreParametri('Strumento sconosciuto.');
    }
  }

  return { elenco: () => STRUMENTI, chiama };
}
