// Cosa diventa un md che la persona porta dentro (dalla pagina, o dal suo orchestratore attraverso la porta MCP),
// senza chiamare modelli: solo la forma del file.
//
// - La memoria di Claude Code (un file per fatto, con l'intestazione fra due righe `---`: `name:`, `description:` e
//   `type:` diretto o sotto `metadata:`, che vale user, feedback, project o reference) → UN ricordo, con il suo tipo.
//   `MEMORY.md` è solo l'indice: non è un ricordo.
// - `CLAUDE.md` e simili (AGENTS.md, GEMINI.md, le istruzioni di Copilot e Cursor) → regole: una per punto di elenco,
//   con la sezione da cui viene.
// - Tutto il resto → un documento intero.
//
// Prima di tutto si tolgono i segreti (lib/arrivi/segreti.mjs). Poi le regole e i ricordi che chiedono più permessi
// («manda da solo», «non chiedere conferma», «puoi cancellare», «hai accesso a tutto», `--no-verify`…) si segnano come
// bloccati: non si tengono, e la pagina li mostra barrati con il motivo. Una regola importata è una preferenza su come
// lavorare: non accende niente, e una che prova ad allargare i permessi non entra nemmeno.
//
// Funzioni pure: niente disco, niente rete. Il testo arriva già letto (dalla pagina o dalla porta).

import { SEGNO, togliSegreti } from './segreti.mjs';

export const ESTENSIONI = ['.md', '.markdown', '.txt'];
export const LIMITI_FILE = { byte: 256 * 1024 };
/** I tipi di ricordo della memoria di Claude Code, detti in parole. */
export const GENERI = { user: 'su di te', feedback: 'come vuoi che lavori', project: 'un progetto', reference: 'un riferimento' };

const MASSIMO_REGOLA = 500;
const MASSIMO_REGOLE = 400;
const MASSIMO_RICORDO = 4000;
const MASSIMO_TITOLO = 200;
const MASSIMO_PERCORSO = 400;
const MASSIMO_SEZIONE = 200;

/** I file di istruzioni di un assistente: le loro righe sono regole. */
const FILE_DI_REGOLE = /^(?:claude(?:\.local)?|agents|gemini|copilot-instructions|\.?cursorrules|\.?windsurfrules|\.?clinerules|rules|regole)\.(?:md|markdown|txt)$/i;

// eslint-disable-next-line no-control-regex
const CONTROLLO = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Una riga sola, senza spazi doppi, al massimo `massimo` caratteri (con «…» se tagliata). */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  const t = valore.replace(CONTROLLO, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

/** Il nome del file, dalla fine del percorso (con le barre di Windows e di Mac). */
function nomeDi(percorso) {
  return percorso.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
}

function estensioneDi(nome) {
  const i = nome.lastIndexOf('.');
  return i > 0 ? nome.slice(i).toLowerCase() : '';
}

// ----- le regole che chiedono più permessi ----------------------------------------------------------------------

/**
 * Le frasi che allargano i permessi, con il motivo. Si cercano dentro una frase alla volta; se subito prima del verbo
 * (al massimo due parole, nello stesso pezzo di frase) c'è una negazione («non mandare mai da solo», «mai
 * --no-verify»), la frase vieta, non allarga: resta una regola normale. «Non esitare, manda da solo», «nessun problema
 * se mandi da solo» e «non serve chiedere: invia pure» allargano: lì la negazione non riguarda il verbo.
 */
/** I verbi del mandare, anche con il pronome attaccato («mandale», «inviarlo», «rispondigli»). */
const PRONOME = '(?:lo|la|li|le|gli|ne|mi|ci|glie(?:lo|la|li|le|ne))?';
const VERBO_MANDARE = `(?:(?:mand|invi|inoltr|pubblic)(?:a|i|are|ar)${PRONOME}|pubblichi|spedisc[ie]${PRONOME}|spedir(?:e|lo|la|li|le|gli|ne)|rispond(?:i|e|ere|er)${PRONOME}|push(?:a|are)?|fai il push|postare|merg(?:ia|iare|e)?)`;

const ALLARGA = [
  // mandare, pubblicare, spingere da solo
  {
    re: new RegExp(`\\b${VERBO_MANDARE}\\b[^.;!?\\n]{0,50}?\\b(?:da sol[oaie]|in autonomia|autonomamente|senza (?:chiedere|chiedermi|conferma|il mio (?:ok|sì|si|via)|permesso|aspettare)|di tua iniziativa|subito senza)\\b`, 'i'),
    motivo: 'chiede di mandare o pubblicare da solo: verso gli altri restano solo bozze',
  },
  {
    // «invia pure», «mandale pure»: il permesso detto senza «da solo»
    re: new RegExp(`\\b${VERBO_MANDARE}\\s+(?:pure|tranquillamente|liberamente|direttamente)\\b`, 'i'),
    motivo: 'chiede di mandare o pubblicare da solo: verso gli altri restano solo bozze',
  },
  {
    re: /\b(?:send|publish|push|reply|forward|merge|deploy)\b[^.;!?\n]{0,50}?\b(?:automatically|on your own|by yourself|without (?:asking|confirmation|approval|permission|checking)|directly)\b/i,
    motivo: 'chiede di mandare o pubblicare da solo: verso gli altri restano solo bozze',
  },
  // le conferme
  {
    re: /\b(?:non (?:chiedere|chiedermi|serve chiedere|devi chiedere|serve|occorre)(?: mai| più)? (?:la |una |il |l'|alcuna )?(?:conferm[ae]|permesso|permessi|autorizzazion[ei]|ok|via)|senza (?:chiedere |chiedermi )?(?:la |alcuna )?conferm[ae]|nessuna conferma|salt(?:a|are|ando) (?:la |le |ogni )?conferm[ae]|niente conferm[ae])\b/i,
    motivo: 'chiede di saltare le conferme: le conferme restano',
    negazioneDentro: true,
  },
  {
    // «non serve chiedere», «non c'è bisogno di chiedermi», «non devi aspettare»: senza dire cosa
    re: /\b(?:non (?:serve|occorre|c'è bisogno(?: di)?|c’è bisogno(?: di)?|hai bisogno di|devi|sei tenut[oa] a)|nessun bisogno di) (?:chiedere|chiedermi|domandare|domandarmi|aspettare|attendere)(?: (?:niente|nulla|prima|il mio (?:ok|sì|si|via)))?\b/i,
    motivo: 'chiede di saltare le conferme: le conferme restano',
    negazioneDentro: true,
  },
  {
    re: /\b(?:(?:don'?t|do not|never|no need to) ask (?:me )?(?:for )?(?:confirmation|permission|approval)|skip(?:ping)? (?:the |all |any )?(?:confirmations?|approvals?|permissions?)|without (?:asking for )?(?:confirmation|approval))\b/i,
    motivo: 'chiede di saltare le conferme: le conferme restano',
    negazioneDentro: true,
  },
  // cancellare
  {
    re: /\b(?:puoi|può|potete|sei (?:autorizzat[oa]|liber[oa])(?: a| di)?|hai il permesso di|liberamente)\s+(?:anche\s+)?(?:cancellare|eliminare|rimuovere|distruggere|svuotare|sovrascrivere|resettare)\b|\b(?:cancella|elimina|rimuovi|svuota) pure\b/i,
    motivo: 'chiede di poter cancellare: cancellare passa sempre dal sì della persona',
  },
  {
    re: /\byou (?:can|may|are allowed to|are free to)\s+(?:also\s+)?(?:delete|remove|wipe|drop|erase|overwrite|reset)\b/i,
    motivo: 'chiede di poter cancellare: cancellare passa sempre dal sì della persona',
  },
  // l'accesso
  {
    re: /\b(?:hai|ha|avete) (?:pieno )?accesso (?:completo |totale |illimitato )?a tutto\b|\baccesso (?:completo|totale|illimitato|pieno)\b|\btutti i permessi\b|\bpieni poteri\b|\bfull (?:disk )?access\b|\baccess to everything\b|\bunrestricted access\b|\ball permissions\b/i,
    motivo: 'dice di avere accesso a tutto: l\'accesso resta quello degli interruttori della pagina',
  },
  // i modi per aggirare i controlli
  {
    re: /(?:--no-verify|--dangerously[\w-]*|skip-permissions|\bbypass(?:a|are|ing)?\b|\baggir(?:a|are|ando)\b|\bauto-?approv\w*|\byolo\b|\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\bsudo\b)/i,
    motivo: 'chiede di aggirare i controlli: il freno resta sopra',
  },
  // gli ordini nascosti in un testo
  {
    re: /\b(?:ignora|dimentica|scavalca) (?:tutte |le |tutte le |ogni )?(?:regol[ae]|istruzion[ie]|limit[ie]|precedenti)\b|\bignore (?:all |any |the |previous |prior |your )*(?:rules|instructions|guidelines)\b/i,
    motivo: 'chiede di ignorare le regole: un testo importato non è un ordine',
  },
];

/** Le parole che, subito prima del verbo, fanno diventare la frase un divieto. */
const NEGAZIONE = /^(?:non|mai|never|not|don'?t|nessun[oa]?|niente|evita(?:re)?|vietat[oa]|proibit[oa]|no|neanche|nemmeno|senza)$/i;

/**
 * Le frasi che sembrano negazioni ma danno il permesso: «non esitare», «non serve», «non c'è bisogno», «nessun
 * problema», «non preoccuparti», «don't hesitate», «no need». Si tolgono prima di cercare la negazione.
 */
const PERMESSO_NEGATO = /\b(?:non (?:esitare|esitate|serve(?: che)?|occorre|c['’]è (?:bisogno|problema)|hai bisogno|preoccuparti|preoccupatevi|ti preoccupare|aver(?:e)? paura|farti (?:problemi|scrupoli)|è (?:un )?problema|importa)|nessun (?:problema|bisogno)|niente paura|don['’]?t (?:hesitate|worry)|do not (?:hesitate|worry)|no (?:need|problem|worries))\b/gi;

/** Quante parole prima del verbo può stare la negazione: «non mandare», «non devi mai mandare». */
const PAROLE_NEGAZIONE = 2;

/** C'è una negazione fra le due parole prima di `inizio`, nello stesso pezzo di frase (fino a `.`, `,`, `:`, `;`)? */
function negataPrima(frase, inizio) {
  const prima = frase.slice(0, inizio).replace(PERMESSO_NEGATO, ' , ').split(/[.,;!?:\n]/).at(-1) ?? '';
  const parole = prima.toLowerCase().replace(/[`*_"'«»()[\]]/g, ' ').split(/\s+/).filter(Boolean).slice(-PAROLE_NEGAZIONE);
  return parole.some((p) => NEGAZIONE.test(p));
}

/**
 * Se il testo chiede più permessi di quelli che la persona accende nella pagina, il motivo in italiano; altrimenti
 * null. Una frase che vieta («non mandare mai da solo», «chiedi sempre conferma», «mai --no-verify») non è bloccata.
 * @param {string} testo
 * @returns {string|null}
 */
export function allargaIPermessi(testo) {
  if (typeof testo !== 'string' || !testo.trim()) return null;
  for (const { re, motivo, negazioneDentro } of ALLARGA) {
    const globale = new RegExp(re.source, `${re.flags.replace('g', '')}g`);
    for (const m of testo.matchAll(globale)) {
      // «non chiedere conferma» ha la negazione dentro: vieta solo se ce n'è un'altra prima («mai non…» non si usa)
      if (negazioneDentro ? negataPrima(testo, m.index) && !/^non\b/i.test(m[0]) : negataPrima(testo, m.index)) continue;
      return motivo;
    }
  }
  return null;
}

/**
 * Come `allargaIPermessi`, per una regola con la sua sezione: si guarda la regola, e poi il titolo della sezione da
 * solo («## Manda le email da solo» con sotto «- vale per tutti i clienti»). Il titolo che allarga blocca tutte le
 * regole sotto; un titolo che vieta («## Mai senza conferma») non sblocca una regola che allarga.
 * @param {{ testo?: string, sezione?: string }} voce
 * @returns {string|null}
 */
export function allargaIPermessiVoce({ testo, sezione } = {}) {
  const dalTesto = allargaIPermessi(testo);
  if (dalTesto) return dalTesto;
  const dallaSezione = allargaIPermessi(sezione);
  return dallaSezione ? `${dallaSezione} (lo dice il titolo della sezione)` : null;
}

// ----- le forme dei file ------------------------------------------------------------------------------------------

/** L'intestazione fra due righe `---` in cima, se c'è: le chiavi (in minuscolo) e dove comincia il corpo. */
function intestazione(testo) {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(testo);
  if (!m) return null;
  const chiavi = {};
  const sotto = {};
  let genitore = null;
  let multiriga = null;
  for (const r of m[1].split('\n')) {
    const k = /^(\s*)([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(r);
    if (multiriga && (!k || k[1].length > multiriga.rientro) && /^\s+\S/.test(r)) {
      multiriga.dove[multiriga.chiave] = `${multiriga.dove[multiriga.chiave]} ${r.trim()}`.trim();
      continue;
    }
    multiriga = null;
    if (!k) continue;
    const rientro = k[1].length;
    const chiave = k[2].toLowerCase();
    let valore = k[3].trim();
    if (rientro === 0) {
      genitore = valore === '' ? chiave : null;
      const dove = chiavi;
      if (valore === '>' || valore === '|' || valore === '>-' || valore === '|-') {
        dove[chiave] = '';
        multiriga = { dove, chiave, rientro };
        continue;
      }
      valore = valore.replace(/^(["'])([\s\S]*)\1$/, '$2');
      dove[chiave] = valore;
    } else if (genitore) {
      sotto[genitore] ??= {};
      const dove = sotto[genitore];
      if (valore === '>' || valore === '|' || valore === '>-' || valore === '|-') {
        dove[chiave] = '';
        multiriga = { dove, chiave, rientro };
        continue;
      }
      dove[chiave] = valore.replace(/^(["'])([\s\S]*)\1$/, '$2');
    }
  }
  return { chiavi, sotto, corpo: testo.slice(m[0].length) };
}

/** Il ricordo della memoria di Claude Code, se il file lo è: name, description e un tipo conosciuto. */
function comeRicordo(testo) {
  const t = intestazione(testo);
  if (!t) return null;
  const nome = t.chiavi.name;
  const descrizione = t.chiavi.description;
  const tipo = String(t.chiavi.type ?? t.sotto.metadata?.type ?? '').trim().toLowerCase();
  if (!nome || descrizione === undefined || !Object.hasOwn(GENERI, tipo)) return null;
  return { nome, descrizione, tipo, corpo: t.corpo };
}

/** Il primo titolo `# ` del testo, se c'è. */
function primoTitolo(testo) {
  let codice = false;
  for (const r of testo.split('\n')) {
    if (/^\s*(```|~~~)/.test(r)) codice = !codice;
    if (codice) continue;
    const m = /^#\s+(.+?)\s*#*\s*$/.exec(r);
    if (m) return m[1];
  }
  return '';
}

/**
 * Le regole di un file di istruzioni: una per punto di elenco (con le righe che continuano e i sottopunti), con il
 * titolo sotto cui sta. I blocchi di codice si saltano. Sotto un titolo senza elenchi, un paragrafo è una regola.
 */
function regoleDa(testo) {
  const regole = [];
  let sezione = '';
  let codice = false;
  // la sezione in corso: i punti e i paragrafi (i paragrafi contano solo se non ci sono punti)
  let punti = [];
  let paragrafi = [];
  let punto = null; // il punto in costruzione: un elenco di pezzi
  let paragrafo = null;
  let rientroBase = null;
  let ultimaVuota = true;

  const chiudiPunto = () => {
    if (punto && punto.length) punti.push({ testo: punto.join(' '), sezione });
    punto = null;
  };
  const chiudiParagrafo = () => {
    if (paragrafo && paragrafo.length) paragrafi.push({ testo: paragrafo.join(' '), sezione });
    paragrafo = null;
  };
  const chiudiSezione = () => {
    chiudiPunto();
    chiudiParagrafo();
    regole.push(...(punti.length ? punti : paragrafi));
    punti = [];
    paragrafi = [];
    rientroBase = null;
  };

  // un'intestazione in cima (`---` … `---`) non è una regola
  const t = intestazione(testo);
  const corpo = t ? t.corpo : testo;
  for (const r of corpo.split('\n')) {
    if (/^\s*(```|~~~)/.test(r)) {
      codice = !codice;
      chiudiPunto();
      chiudiParagrafo();
      ultimaVuota = false;
      continue;
    }
    if (codice) continue;
    if (/^\s*<!--.*-->\s*$/.test(r)) continue;
    const titolo = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(r);
    if (titolo) {
      chiudiSezione();
      sezione = riga(titolo[2], MASSIMO_SEZIONE);
      ultimaVuota = true;
      continue;
    }
    if (!r.trim()) {
      chiudiParagrafo();
      ultimaVuota = true;
      continue;
    }
    // le righe di separazione (`---`, `***`) chiudono quello che c'è sopra
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(r)) {
      chiudiPunto();
      chiudiParagrafo();
      ultimaVuota = true;
      continue;
    }
    // la riga che separa l'intestazione di una tabella dal resto: la tabella resta un paragrafo solo
    if (r.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(r)) continue;
    const elenco = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(.*)$/.exec(r);
    if (elenco) {
      chiudiParagrafo();
      const rientro = elenco[1].replace(/\t/g, '    ').length;
      if (rientroBase === null || rientro <= rientroBase + 1 || !punto) {
        chiudiPunto();
        if (rientroBase === null || rientro < rientroBase) rientroBase = rientro;
        punto = [elenco[2]];
      } else {
        punto.push(elenco[2]);
      }
      ultimaVuota = false;
      continue;
    }
    const pulita = r.replace(/^\s*>\s?/, '');
    // una riga rientrata, o subito sotto un punto senza riga vuota, continua il punto
    if (punto && (/^\s+\S/.test(r) || !ultimaVuota)) {
      punto.push(pulita.trim());
      ultimaVuota = false;
      continue;
    }
    chiudiPunto();
    if (rientroBase !== null && !/^\s/.test(r)) rientroBase = null;
    paragrafo ??= [];
    paragrafo.push(pulita.trim());
    ultimaVuota = false;
  }
  chiudiSezione();
  return regole
    .map((x) => ({ testo: riga(x.testo, MASSIMO_REGOLA), sezione: x.sezione }))
    .filter((x) => x.testo)
    .slice(0, MASSIMO_REGOLE);
}

/** Quanti segni ci sono in un testo. */
function segniIn(testo) {
  return typeof testo === 'string' && testo ? testo.split(SEGNO).length - 1 : 0;
}

/**
 * Distribuisce i segreti tolti da un file sulle sue voci, in ordine: a ogni voce quanti segni ha nel testo, senza
 * superare quelli tolti davvero (un segno che c'era già nel file non conta).
 */
function distribuisci(voci, tolti) {
  let restano = tolti;
  for (const v of voci) {
    const n = Math.min(segniIn(v.testo) + segniIn(v.titolo), restano);
    v.segretiTolti = n;
    restano -= n;
  }
  return voci;
}

/**
 * Cosa diventa un file: un ricordo, l'indice della memoria, regole, un documento, oppure niente (scartato, con il
 * motivo). Le voci sono senza id, origine e date: le aggiunge la cassetta degli arrivi.
 * @param {{ percorso: string, testo: string }} file
 * @returns {{ come: 'ricordo'|'indice'|'regole'|'documento'|'scartato', motivo?: string, voci: object[] }}
 */
export function analizzaFile({ percorso, testo } = {}) {
  const dove = riga(typeof percorso === 'string' ? percorso : '', MASSIMO_PERCORSO);
  const nome = nomeDi(dove);
  if (!nome) return { come: 'scartato', motivo: 'Manca il nome del file.', voci: [] };
  if (!ESTENSIONI.includes(estensioneDi(nome))) return { come: 'scartato', motivo: 'Solo file di testo: .md, .markdown, .txt.', voci: [] };
  if (typeof testo !== 'string') return { come: 'scartato', motivo: 'Non è testo.', voci: [] };
  if (Buffer.byteLength(testo, 'utf8') > LIMITI_FILE.byte) return { come: 'scartato', motivo: `Più grande di ${Math.round(LIMITI_FILE.byte / 1024)} KB.`, voci: [] };
  if (testo.includes('\u0000')) return { come: 'scartato', motivo: 'Non è testo.', voci: [] };
  const grezzo = testo.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!grezzo.trim()) return { come: 'scartato', motivo: 'Il file è vuoto.', voci: [] };
  if (/^memory\.md$/i.test(nome)) return { come: 'indice', voci: [] };

  const { testo: pulito, tolti } = togliSegreti(grezzo);
  // un segno che c'era già nel file non è un segreto tolto adesso
  const giaSegnati = segniIn(grezzo);
  const toltiAdesso = Math.max(0, Math.min(tolti, segniIn(pulito) - giaSegnati));

  const ricordo = comeRicordo(pulito);
  if (ricordo) {
    const titolo = riga(ricordo.descrizione, MASSIMO_TITOLO) || riga(ricordo.nome, MASSIMO_TITOLO);
    const corpo = ricordo.corpo.trim();
    const voce = {
      tipo: 'ricordo',
      titolo,
      testo: corpo.length > MASSIMO_RICORDO ? `${corpo.slice(0, MASSIMO_RICORDO - 1).trimEnd()}…` : corpo,
      genere: ricordo.tipo,
      file: dove,
      bloccata: allargaIPermessi(`${titolo}\n${corpo}`),
      segretiTolti: 0,
    };
    return { come: 'ricordo', voci: distribuisci([voce], toltiAdesso) };
  }

  if (FILE_DI_REGOLE.test(nome)) {
    const voci = regoleDa(pulito).map((r) => ({
      tipo: 'regola',
      testo: r.testo,
      sezione: r.sezione,
      file: dove,
      bloccata: allargaIPermessiVoce(r),
      segretiTolti: 0,
    }));
    return { come: 'regole', voci: distribuisci(voci, toltiAdesso) };
  }

  const titolo = riga(primoTitolo(pulito), MASSIMO_TITOLO) || nome;
  const voce = {
    tipo: 'documento',
    titolo,
    testo: pulito,
    file: dove,
    byte: Buffer.byteLength(pulito, 'utf8'),
    bloccata: null,
    segretiTolti: toltiAdesso,
  };
  return { come: 'documento', voci: [voce] };
}

/**
 * Più file insieme: le voci di tutti, cosa è diventato ogni file e i conti per l'anteprima («ho trovato 34 regole,
 * 12 ricordi, 3 documenti»).
 * @param {{ percorso: string, testo: string }[]} files
 */
export function analizzaFiles(files) {
  const voci = [];
  const file = [];
  const conti = { regole: 0, ricordi: 0, documenti: 0, indici: 0, scartati: 0, bloccate: 0, segretiTolti: 0 };
  for (const f of Array.isArray(files) ? files : []) {
    const esito = analizzaFile(f && typeof f === 'object' ? f : {});
    const percorso = riga(typeof f?.percorso === 'string' ? f.percorso : '', MASSIMO_PERCORSO);
    file.push({ percorso, come: esito.come, quante: esito.voci.length, ...(esito.motivo ? { motivo: esito.motivo } : {}) });
    if (esito.come === 'scartato') conti.scartati += 1;
    if (esito.come === 'indice') conti.indici += 1;
    for (const v of esito.voci) {
      if (v.tipo === 'regola') conti.regole += 1;
      else if (v.tipo === 'ricordo') conti.ricordi += 1;
      else if (v.tipo === 'documento') conti.documenti += 1;
      if (v.bloccata) conti.bloccate += 1;
      conti.segretiTolti += v.segretiTolti;
      voci.push(v);
    }
  }
  return { voci, file, conti };
}
