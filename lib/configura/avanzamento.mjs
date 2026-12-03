// L'avanzamento di un sync: «Configurati da solo» (la ricerca del pannello e i collegamenti dopo il sì) e il travaso
// dal Jarvis dell'altra parte attraverso la porta MCP. Un modulo a parte perché lo usano due processi diversi: il
// pannello e la porta (un processo suo, lanciato dal Claude dell'altra parte). Tutti e due scrivono nello stesso file
// della cartella dati; la pagina lo legge con lo stato e mostra la barra, in Configura e in alto, da ogni pagina.
//
// Mai una barra finta:
// - la barra conta i PASSI veri (i tuoi md, gli strumenti, le chiavi, i connettori…): un passo è fatto quando chi
//   lavora lo dice, non quando passa del tempo;
// - dentro un passo, «fatti su totale» solo se chi lavora sa il totale (12 md su 41). Se non lo sa (sto guardando le
//   cartelle) il passo ha `totale: null` e la pagina scrive la frase, senza percentuali;
// - alla fine il riassunto lo scrive chi ha lavorato: cosa è entrato, cosa aspetta il «Tieni», cosa non è riuscito e
//   perché. Niente di inventato qui.
//
// Un sync alla volta. Uno che non si aggiorna da più di ATTESA_MS (il processo è caduto, il computer ha dormito) vale
// «interrotto» e non tiene ferma la barra. «Ferma» lo chiede la pagina: chi lavora lo guarda fra un pezzo e l'altro
// (`fermato()`) e chiude con lo stato «fermato».
//
// Il file nella cartella dati (il cervello non la legge):
//   configura-avanzamento.json  { id, origine, chi, stato, iniziato, aggiornato, finito, fermaChiesto,
//                                 passi: [{ id, titolo, stato, fatti, totale, frase }],
//                                 riassunto: { entrati, aspettano, nonRiusciti, saltati?, note } | null }
// Nessun valore di una chiave ci deve entrare: i testi sono corti e chi chiama scrive solo nomi e numeri. Per sicurezza
// le frasi passano comunque da `senzaChiavi` (toglie quello che ha la forma di un token).

import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, idCasuale, leggiJson } from '../file.mjs';

export const FILE_AVANZAMENTO = 'configura-avanzamento.json';
/** Dopo quanto tempo senza aggiornamenti un sync «in corso» vale interrotto. */
export const ATTESA_MS = 5 * 60000;
/** Ogni quanto, al massimo, si scrive un conteggio (i passi che cominciano e finiscono si scrivono sempre). */
const PASSO_SCRITTURA_MS = 250;
/** Ogni quanto, al massimo, chi lavora rilegge il file per sapere se qualcuno ha chiesto di fermare. */
const PASSO_LETTURA_MS = 250;
const MASSIMO_PASSI = 12;
const MASSIMO_VOCI = 40;

export const ORIGINI = Object.freeze(['pannello', 'porta']);
const STATI_PASSO = ['attesa', 'in-corso', 'fatto', 'saltato', 'errore'];
const STATI = ['in-corso', 'finito', 'fermato', 'errore'];
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

const istante = (valore) => (typeof valore === 'string' && !Number.isNaN(Date.parse(valore)) ? new Date(valore).toISOString() : null);
const intero = (valore) => (Number.isInteger(valore) && valore >= 0 ? valore : null);

// i formati noti dei token e delle chiavi: se una frase ne contiene uno, al suo posto va un segno
const FORME_DI_CHIAVI = [
  /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{16,}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{8,}/g,
  /\b(?:phx|phc|sk|pk|rk)_[A-Za-z0-9_-]{12,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bsntrys_[A-Za-z0-9_=+/-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/g,
  /-----BEGIN [A-Z ]*KEY-----/g,
  // una sequenza lunga di lettere e cifre mescolate: troppo simile a una chiave per stare in una frase
  /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}\b/g,
];

/** Toglie da un testo quello che ha la forma di una chiave. */
export function senzaChiavi(testo) {
  let t = String(testo ?? '');
  for (const forma of FORME_DI_CHIAVI) t = t.replace(forma, '[tolto]');
  return t;
}

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = senzaChiavi(valore.replace(/[\x00-\x1f\x7f]/g, ' ')).replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

function passoPulito(p) {
  const o = oggetto(p);
  if (!o || typeof o.id !== 'string' || !ID.test(o.id)) return null;
  const totale = intero(o.totale);
  const fatti = intero(o.fatti);
  return {
    id: o.id,
    titolo: riga(o.titolo, 80) || o.id,
    stato: STATI_PASSO.includes(o.stato) ? o.stato : 'attesa',
    // i conteggi valgono solo se si sa il totale; mai più fatti del totale
    totale,
    fatti: totale === null ? fatti : Math.min(fatti ?? 0, totale),
    frase: riga(o.frase, 200) || null,
  };
}

function vociPulite(lista, conPerche = false) {
  if (!Array.isArray(lista)) return [];
  return lista
    .map((v) => {
      const o = oggetto(v);
      if (!o) return null;
      const cosa = riga(o.cosa, 120);
      if (!cosa) return null;
      const voce = { cosa };
      if (intero(o.quanti) !== null) voce.quanti = o.quanti;
      if (conPerche) voce.perche = riga(o.perche, 300) || 'non so perché';
      return voce;
    })
    .filter(Boolean)
    .slice(0, MASSIMO_VOCI);
}

function riassuntoPulito(r) {
  const o = oggetto(r);
  if (!o) return null;
  return {
    entrati: vociPulite(o.entrati),
    aspettano: vociPulite(o.aspettano),
    nonRiusciti: vociPulite(o.nonRiusciti, true),
    // le voci che si potevano scegliere e non sono state scelte (dopo «Collega quello che ho scelto»)
    ...(Array.isArray(o.saltati) ? { saltati: vociPulite(o.saltati) } : {}),
    note: (Array.isArray(o.note) ? o.note : []).map((n) => riga(n, 300)).filter(Boolean).slice(0, 10),
  };
}

function pulito(grezzo) {
  const o = oggetto(grezzo);
  if (!o || typeof o.id !== 'string' || !/^[a-z0-9]{6,32}$/.test(o.id)) return null;
  const passi = (Array.isArray(o.passi) ? o.passi : []).map(passoPulito).filter(Boolean).slice(0, MASSIMO_PASSI);
  return {
    id: o.id,
    origine: ORIGINI.includes(o.origine) ? o.origine : 'pannello',
    chi: riga(o.chi, 80) || 'Configurati da solo',
    stato: STATI.includes(o.stato) ? o.stato : 'errore',
    iniziato: istante(o.iniziato),
    aggiornato: istante(o.aggiornato),
    finito: istante(o.finito),
    fermaChiesto: o.fermaChiesto === true,
    passi,
    riassunto: riassuntoPulito(o.riassunto),
  };
}

const fileDi = (cartellaDati) => {
  if (typeof cartellaDati !== 'string' || !cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return path.join(cartellaDati, FILE_AVANZAMENTO);
};

/** Vero se il sync è ancora vivo: «in corso» e aggiornato da poco. */
function vivo(a, adesso) {
  if (!a || a.stato !== 'in-corso') return false;
  const ultimo = Date.parse(a.aggiornato ?? a.iniziato ?? '');
  return Number.isFinite(ultimo) && adesso.getTime() - ultimo <= ATTESA_MS;
}

/**
 * L'avanzamento per la pagina (e per la porta, che lo può dire a chi travasa). `null` se non è mai partito niente.
 * `stato` «interrotto»: era in corso ma non si aggiorna più. `passiFatti`/`passiTotali` contano i passi veri; `ora`
 * è il passo in corso (con i suoi conteggi, se si sanno).
 */
export function leggiAvanzamento(cartellaDati, adesso = new Date()) {
  const a = pulito(leggiJson(fileDi(cartellaDati), null));
  if (!a) return null;
  const stato = a.stato === 'in-corso' && !vivo(a, adesso) ? 'interrotto' : a.stato;
  const chiusi = a.passi.filter((p) => ['fatto', 'saltato', 'errore'].includes(p.stato)).length;
  const ora = stato === 'in-corso' ? a.passi.find((p) => p.stato === 'in-corso') ?? null : null;
  return { ...a, stato, inCorso: stato === 'in-corso', passiFatti: chiusi, passiTotali: a.passi.length, ora };
}

/** Vero se adesso c'è un sync in corso (di chiunque). */
export function syncInCorso(cartellaDati, adesso = new Date()) {
  return leggiAvanzamento(cartellaDati, adesso)?.inCorso === true;
}

/**
 * La pagina chiede di fermare il sync in corso. Chi lavora lo vede alla prossima occhiata (`fermato()`), finisce il
 * pezzo che sta facendo (non lascia niente a metà) e chiude con «fermato».
 * @returns {boolean} vero se c'era un sync in corso a cui chiederlo
 */
export function chiediFermo(cartellaDati, adesso = new Date()) {
  let chiesto = false;
  aggiornaJson(fileDi(cartellaDati), null, (prima) => {
    const a = pulito(prima);
    if (!a || !vivo(a, adesso)) return undefined;
    chiesto = true;
    return { ...a, fermaChiesto: true };
  });
  return chiesto;
}

/**
 * Comincia un sync e dà a chi lavora i comandi per far avanzare la barra. Un sync alla volta: se ce n'è già uno vivo
 * lancia un ErroreJarvis (409) che dice chi lo sta facendo.
 * @param {object} cosa
 * @param {string} cosa.cartellaDati
 * @param {'pannello'|'porta'} cosa.origine chi lavora: il pannello (Configurati da solo) o la porta MCP (il travaso)
 * @param {string} [cosa.chi] come si chiama in pagina («Configurati da solo», «il Jarvis di Anna»)
 * @param {{ id: string, titolo: string }[]} cosa.passi i passi, in ordine
 * @param {() => Date} [cosa.orologio]
 */
export function creaAvanzamento({ cartellaDati, origine, chi = 'Configurati da solo', passi, orologio = () => new Date() }) {
  const file = fileDi(cartellaDati);
  if (!ORIGINI.includes(origine)) throw new ErroreJarvis('Origine del sync sconosciuta.', { http: 500 });
  const elenco = (Array.isArray(passi) ? passi : []).map((p) => passoPulito({ ...p, stato: 'attesa', fatti: null, totale: null, frase: null })).filter(Boolean);
  if (!elenco.length || elenco.length > MASSIMO_PASSI || new Set(elenco.map((p) => p.id)).size !== elenco.length) {
    throw new ErroreJarvis('I passi del sync non vanno.', { http: 500 });
  }
  const id = idCasuale(12);
  const inizio = orologio();
  aggiornaJson(file, null, (prima) => {
    const vecchio = pulito(prima);
    if (vecchio && vivo(vecchio, inizio)) {
      throw new ErroreJarvis(`C'è già un sync in corso (${vecchio.chi}): aspetta che finisca, oppure fermalo.`, { http: 409 });
    }
    return { id, origine, chi: riga(chi, 80) || 'Configurati da solo', stato: 'in-corso', iniziato: inizio.toISOString(), aggiornato: inizio.toISOString(), finito: null, fermaChiesto: false, passi: elenco, riassunto: null };
  });

  let chiuso = false;
  let ultimaScrittura = 0;
  let ultimaLettura = 0;
  let fermoVisto = false;
  // i cambi rimandati dal limite di scritture: si scrivono con il prossimo cambio, o da soli poco dopo. Mai persi.
  const rimandati = [];
  let timer = null;

  // cambia il file solo se è ancora il nostro sync (un altro, partito dopo che il nostro era «interrotto», non si tocca)
  function cambia(fn, { sempre = true } = {}) {
    if (chiuso) return;
    const ora = orologio();
    if (!sempre && ora.getTime() - ultimaScrittura < PASSO_SCRITTURA_MS) {
      rimandati.push(fn);
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          if (rimandati.length) cambia(() => {});
        }, PASSO_SCRITTURA_MS);
        timer.unref?.();
      }
      return;
    }
    ultimaScrittura = ora.getTime();
    const tutti = [...rimandati.splice(0), fn];
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    aggiornaJson(file, null, (prima) => {
      const a = pulito(prima);
      if (!a || a.id !== id) {
        chiuso = true;
        return undefined;
      }
      if (a.fermaChiesto) fermoVisto = true;
      for (const f of tutti) f(a);
      a.aggiornato = ora.toISOString();
      return a;
    });
  }

  function suPasso(idPasso, fn) {
    return (a) => {
      const p = a.passi.find((x) => x.id === idPasso);
      if (p) fn(p);
    };
  }

  const comandi = {
    id,
    /** Comincia un passo. `totale`: quanti pezzi ha, se si sa (altrimenti null); `frase`: cosa sto facendo. */
    passo(idPasso, { totale = null, frase = null } = {}) {
      cambia(suPasso(idPasso, (p) => {
        p.stato = 'in-corso';
        p.totale = intero(totale);
        p.fatti = p.totale === null ? null : 0;
        p.frase = riga(frase, 200) || null;
      }));
    },
    /** Quanti pezzi del passo sono fatti (e, se si è saputo solo adesso, il totale). Scritto al massimo 4 volte al secondo. */
    conta(idPasso, fatti, totale = undefined) {
      const ultimo = totale !== undefined && intero(totale) !== null && fatti >= totale;
      cambia(suPasso(idPasso, (p) => {
        if (totale !== undefined) p.totale = intero(totale);
        if (p.totale !== null) p.fatti = Math.min(intero(fatti) ?? 0, p.totale);
      }), { sempre: ultimo });
    },
    /** Cambia la frase del passo («sto guardando le cartelle dei progetti…»). */
    frase(idPasso, frase) {
      cambia(suPasso(idPasso, (p) => {
        p.frase = riga(frase, 200) || null;
      }), { sempre: false });
    },
    fatto(idPasso, { frase = null } = {}) {
      cambia(suPasso(idPasso, (p) => {
        p.stato = 'fatto';
        if (p.totale !== null) p.fatti = p.totale;
        p.frase = riga(frase, 200) || null;
      }));
    },
    saltato(idPasso, perche = '') {
      cambia(suPasso(idPasso, (p) => {
        p.stato = 'saltato';
        p.frase = riga(perche, 200) || null;
      }));
    },
    errore(idPasso, perche = '') {
      cambia(suPasso(idPasso, (p) => {
        p.stato = 'errore';
        p.frase = riga(perche, 200) || 'non è riuscito';
      }));
    },
    /** Vero se la pagina ha chiesto di fermare. Rilegge il file al massimo 4 volte al secondo. */
    fermato() {
      if (fermoVisto || chiuso) return fermoVisto;
      const ora = orologio().getTime();
      if (ora - ultimaLettura < PASSO_LETTURA_MS) return false;
      ultimaLettura = ora;
      const a = pulito(leggiJson(file, null));
      if (!a || a.id !== id) return false;
      fermoVisto = a.fermaChiesto;
      return fermoVisto;
    },
    /**
     * Chiude il sync con il riassunto vero. `stato`: «finito» (di base, oppure «fermato» se la pagina l'ha chiesto),
     * «errore» se si è fermato per un problema. I passi rimasti a metà o mai cominciati restano come sono: la pagina
     * li mostra come non fatti.
     */
    fine({ riassunto = null, stato = null } = {}) {
      cambia((a) => {
        a.stato = STATI.includes(stato) && stato !== 'in-corso' ? stato : a.fermaChiesto || fermoVisto ? 'fermato' : 'finito';
        a.finito = orologio().toISOString();
        for (const p of a.passi) if (p.stato === 'in-corso') p.stato = a.stato === 'errore' ? 'errore' : 'saltato';
        a.riassunto = riassuntoPulito(riassunto) ?? { entrati: [], aspettano: [], nonRiusciti: [], note: [] };
      });
      chiuso = true;
    },
  };
  return comandi;
}
