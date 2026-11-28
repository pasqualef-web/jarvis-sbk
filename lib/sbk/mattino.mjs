// Il mattino secondo SBK: quello che SBK sa per oggi, messo insieme da Jarvis senza modello e senza cervello.
// - Riunioni: quante oggi, la prima, e chi è nuovo per te (lib/sbk/riunioni.mjs).
// - Risposte da dare: quante, e quante da persone vicine (cerchia stretta o di simpatia, dalla memoria di SBK).
// - Impegni: quelli che la conoscenza di SBK ha in scadenza entro due giorni o scaduti da non più di 30.
// - Relazioni: chi si raffredda (il calcolo di SBK che il giro salva già).
// È la stessa idea del briefing del mattino di SBK (tools/briefing/br-daily-briefing.py: agenda, email da rispondere,
// follow-up), con i dati che Jarvis ha. Nel pannello sta in «Il giorno» finché il cervello non ha scritto il riassunto
// di oggi; il cervello lo legge con `node jarvis.mjs mattino` e ci parte.

import { giornoLocale, oraLocale } from '../ore.mjs';
import { sbkDellaRiunione, voceSicura } from './riunioni.mjs';

const CERCHIE = { inner: 'cerchia stretta', sympathy: 'cerchia di simpatia', affinity: 'cerchia di affinità', active: 'cerchia attiva' };
const VICINE = new Set(['inner', 'sympathy']);
const MASSIMO_NOMI = 5;
const MASSIMO_IMPEGNI = 3;
const GIORNI_DI_SCADUTI = 30;
const GIORNO = 86400000;

const plurale = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
const elenco = (v) => (Array.isArray(v) ? v : []);
const minuscolo = (x) => (typeof x === 'string' ? x.trim().toLowerCase() : '');
const cerchia = (c) => (typeof c === 'string' && Object.hasOwn(CERCHIE, c.toLowerCase()) ? CERCHIE[c.toLowerCase()] : null);

/** «a, b e c». */
export function elencoE(cose) {
  return cose.length > 1 ? `${cose.slice(0, -1).join(', ')} e ${cose.at(-1)}` : cose.join('');
}

/** I primi cinque nomi, e quanti altri. */
function elencoNomi(nomi) {
  if (nomi.length <= MASSIMO_NOMI) return elencoE(nomi);
  const altri = nomi.length - MASSIMO_NOMI;
  return `${nomi.slice(0, MASSIMO_NOMI).join(', ')} e ${altri === 1 ? 'un\'altra' : `altre ${altri}`}`;
}

/** Il giorno `AAAA-MM-GG` spostato di `n` giorni (a mezzogiorno UTC: niente sorprese con l'ora legale). */
function piuGiorni(giorno, n) {
  return new Date(Date.parse(`${giorno}T12:00:00Z`) + n * GIORNO).toISOString().slice(0, 10);
}

function quandoScade(scadenza, oggi) {
  if (scadenza < oggi) return `scaduto il ${scadenza}`;
  if (scadenza === oggi) return 'entro oggi';
  return scadenza === piuGiorni(oggi, 1) ? 'entro domani' : `entro il ${scadenza}`;
}

/**
 * Gli impegni della conoscenza di SBK in scadenza entro `giorni` giorni, e quelli scaduti da non più di 30 (SBK oggi
 * non chiude gli impegni: più vecchi sono rumore). Lo stesso impegno in più profili conta una volta; i profili del
 * proprietario no. Funzione pura.
 * @param {{ conoscenza?: object|null, proprie?: string[], nomiMiei?: string[] }} sbk
 * @returns {{ prossimi: { persona, titolo, scadenza }[], scaduti: { persona, titolo, scadenza }[] }} i prossimi dal più
 *   vicino, gli scaduti dal più recente
 */
export function impegniInScadenza(sbk, { oggi, giorni }) {
  const mie = new Set(elenco(sbk?.proprie).map(minuscolo));
  const mieiNomi = new Set(elenco(sbk?.nomiMiei).map(minuscolo));
  const limite = piuGiorni(oggi, giorni);
  const daQuando = piuGiorni(oggi, -GIORNI_DI_SCADUTI);
  const visti = new Set();
  const impegni = [];
  for (const profilo of elenco(sbk?.conoscenza?.profili)) {
    if (!profilo || typeof profilo.nome !== 'string') continue;
    if (mieiNomi.has(minuscolo(profilo.nome)) || elenco(profilo.email).some((e) => mie.has(minuscolo(e)))) continue;
    for (const i of elenco(profilo.impegni)) {
      if (typeof i?.titolo !== 'string' || typeof i.scadenza !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(i.scadenza)) continue;
      if (i.scadenza > limite || i.scadenza < daQuando) continue;
      const chiave = `${i.titolo.toLowerCase()}|${i.scadenza}`;
      if (visti.has(chiave)) continue;
      visti.add(chiave);
      impegni.push({ persona: profilo.nome, titolo: i.titolo, scadenza: i.scadenza });
    }
  }
  return {
    prossimi: impegni.filter((i) => i.scadenza >= oggi).sort((a, b) => a.scadenza.localeCompare(b.scadenza) || a.persona.localeCompare(b.persona)),
    scaduti: impegni.filter((i) => i.scadenza < oggi).sort((a, b) => b.scadenza.localeCompare(a.scadenza) || a.persona.localeCompare(b.persona)),
  };
}

/** I primi tre impegni in una riga: «Giulia Conti, «Send the deck» entro oggi; … (e altri 2).» */
export function righeImpegni(impegni, oggi) {
  const righe = impegni.slice(0, MASSIMO_IMPEGNI).map((i) => `${i.persona}, «${i.titolo}» ${quandoScade(i.scadenza, oggi)}`);
  const altri = impegni.length - MASSIMO_IMPEGNI;
  return `${righe.join('; ')}${altri > 0 ? ` (e ${altri === 1 ? 'un altro' : `altri ${altri}`})` : ''}.`;
}

/**
 * Il mattino secondo SBK. Funzione pura. `null` se non c'è niente da dire.
 * @param {object} cosa
 * @param {object[]} [cosa.riunioni] le riunioni (contano quelle di oggi non finite); se una ha già `sbk`
 *   (lib/sbk/riunioni.mjs, riunioniConSbk) si usa quello, senza ricalcolarlo
 * @param {object[]} [cosa.bozze] le bozze del pannello (contano quelle «pronta»: le risposte da dare)
 * @param {{ righe: object[] }|null} [cosa.raffreddamento]
 * @param {object} [cosa.sbk] memoria, conoscenza, rete, proprie, nomiMiei (come per lib/sbk/riunioni.mjs)
 * @param {string[]} [cosa.mancano] le parti di SBK non ancora preparate (sbkPerRiunioni): «nuova» vale meno
 * @param {Date} cosa.adesso
 * @returns {null | { voci: { chiave: string, titolo: string, testo: string }[] }}
 */
export function mattinoDaSbk({ riunioni = [], bozze = [], raffreddamento = null, sbk = {}, mancano = [], adesso }) {
  const oggi = giornoLocale(adesso);
  const dati = sbk ?? {};
  const voci = [];

  // le riunioni di oggi non ancora finite, e chi è nuovo per te
  const diOggi = elenco(riunioni)
    .filter((r) => r && typeof r.inizio === 'string' && typeof r.titolo === 'string' && giornoLocale(new Date(r.inizio)) === oggi)
    .filter((r) => new Date(r.inizio).getTime() + (Number(r.minuti) || 0) * 60000 > adesso.getTime())
    .sort((a, b) => (a.inizio < b.inizio ? -1 : 1));
  if (diOggi.length) {
    const prima = diOggi[0];
    const nuove = new Map(); // email o nome → nome: due omonimi con email diverse sono due persone
    let conosciute = 0;
    // «nuova per te» vuol dire qualcosa solo se SBK ha dei dati: senza, non si dice niente di chi c'è
    const conDati = Boolean(dati.memoria?.persone?.length || dati.conoscenza?.profili?.length || (dati.rete && !dati.rete.assente && dati.rete.persone));
    for (const r of conDati ? diOggi : []) {
      for (const p of (r.sbk ?? sbkDellaRiunione(r, dati))?.persone ?? []) {
        if (p.come !== 'nuova') conosciute += 1;
        else nuove.set(p.email ?? `nome:${p.nome.toLowerCase()}`, p.nome);
      }
    }
    const ora = oraLocale(new Date(prima.inizio));
    let testo = diOggi.length === 1
      ? `1 riunione oggi, alle ${ora} («${prima.titolo}»).`
      : `${diOggi.length} riunioni oggi, la prima alle ${ora} («${prima.titolo}»).`;
    if (nuove.size) {
      testo += ` ${nuove.size === 1 ? 'Nuova' : 'Nuove'} per te: ${elencoNomi([...nuove.values()])}.`;
      if (mancano.length) testo += ` SBK non ha ancora preparato ${elencoE(mancano)}: ${nuove.size === 1 ? 'potrebbe non esserlo' : 'potrebbero non esserlo'}.`;
    } else if (conosciute) testo += ' Chi c\'è lo conosci già, secondo SBK.';
    voci.push({ chiave: 'riunioni', titolo: 'Riunioni', testo });
  }

  // le risposte da dare, e quante da persone vicine
  const pronte = elenco(bozze).filter((b) => b?.stato === 'pronta' && b.persona && typeof b.persona.nome === 'string' && b.persona.nome.trim());
  if (pronte.length) {
    const vicine = new Map(); // email o nome → «nome (cerchia)»
    let daVicine = 0;
    for (const b of pronte) {
      const email = minuscolo(b.persona.email).includes('@') ? minuscolo(b.persona.email) : null;
      const voce = voceSicura(dati.memoria, { nome: b.persona.nome, email });
      if (!voce || !VICINE.has(voce.cerchia)) continue;
      daVicine += 1;
      vicine.set(email ?? `nome:${b.persona.nome.toLowerCase()}`, `${b.persona.nome.trim()} (${CERCHIE[voce.cerchia]})`);
    }
    const quante = plurale(pronte.length, 'risposta da dare', 'risposte da dare');
    let testo = `${quante}.`;
    if (daVicine) {
      const chi = elencoNomi([...vicine.values()]);
      if (daVicine === pronte.length) testo = `${quante}, ${pronte.length === 1 ? 'da una persona vicina' : 'tutte da persone vicine'}: ${chi}.`;
      else testo = `${quante}, di cui ${daVicine === 1 ? 'una da una persona vicina' : `${daVicine} da persone vicine`}: ${chi}.`;
    }
    voci.push({ chiave: 'rispondere', titolo: 'Da rispondere', testo });
  }

  // gli impegni della conoscenza in scadenza entro due giorni, poi gli scaduti
  const { prossimi, scaduti } = impegniInScadenza(dati, { oggi, giorni: 2 });
  if (prossimi.length || scaduti.length) {
    voci.push({
      chiave: 'impegni',
      titolo: scaduti.length ? `Impegni, ${scaduti.length} ${scaduti.length === 1 ? 'scaduto' : 'scaduti'}` : 'Impegni in scadenza',
      testo: righeImpegni([...prossimi, ...scaduti], oggi),
    });
  }

  // chi si raffredda, prima i freddi
  const freddi = elenco(raffreddamento?.righe).filter((r) => r && typeof r.nome === 'string' && r.nome.trim())
    .sort((a, b) => Number(b.livello === 'freddo') - Number(a.livello === 'freddo') || (Number(b.rapporto) || 0) - (Number(a.rapporto) || 0));
  if (freddi.length) {
    const nomi = freddi.map((r) => (cerchia(r.cerchia) ? `${r.nome.trim()} (${cerchia(r.cerchia)})` : r.nome.trim()));
    voci.push({ chiave: 'relazioni', titolo: freddi.length === 1 ? 'Si raffredda' : 'Si raffreddano', testo: `${elencoNomi(nomi)}.` });
  }

  return voci.length ? { voci } : null;
}

/** Le righe per il cervello (`node jarvis.mjs mattino`). */
export function righeMattino(mattino, oggi) {
  if (!mattino) return [`Il mattino secondo SBK (${oggi}): niente da dire per oggi.`];
  return [`Il mattino secondo SBK (${oggi}):`, ...mattino.voci.map((v) => `- ${v.titolo}: ${v.testo}`)];
}
