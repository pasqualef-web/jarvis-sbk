// «La tua memoria»: quello che l'assistente ha imparato sulle persone e sugli argomenti, da quello che la persona
// collega e fa. Sta tutto nella sua cartella dati, sul suo PC:
// - il registro delle interazioni (`sbk-ingresso/registro.json`: chi, quando, su cosa; mai il testo), scritto dalle
//   letture delle fonti dirette e dal cervello;
// - le schede delle persone (`persone.json`), quelle preparate dal cervello.
//
// Dalla pagina si vede e si cancella: una persona, un argomento, oppure tutto. «Dimentica» toglie davvero quello che
// c'è (le righe del registro, la scheda) e segna la persona o l'argomento fra i dimenticati
// (`memoria-dimenticati.json`), così le letture di dopo non lo rimettono: il registro scarta da sé i dimenticati
// (vedi `senzaDimenticati`, usata da lib/sbk/ingresso.mjs). «Dimentica tutto» svuota registro e schede e ricomincia
// (chi è stato dimenticato apposta resta dimenticato).

import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, leggiJson, scriviJson } from './file.mjs';
import { scriviFilePerSbk } from './sbk/ingresso.mjs';

const FILE_DIMENTICATI = 'memoria-dimenticati.json';
const MASSIMO_DIMENTICATI = 2000;
const MASSIMO_PERSONE = 300;
const MASSIMO_ARGOMENTI = 60;
const EMAIL = /^[^\s<>@,;|]+@[^\s<>@,;|]+\.[^\s<>@,;|]+$/;
// i titoli che non dicono niente su cosa si fa
const GENERICI = new Set(['riunione', 'call', 'meeting', 'chiamata', 'sync', 'catch up', 'catch-up', '1:1', 'one on one', 'messaggio diretto', 'messaggio di gruppo', 'gruppo']);

const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const riga = (v, massimo = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, massimo) : '');

function cartellaIngresso(cartellaDati) {
  return path.join(cartellaDati, 'sbk-ingresso');
}

/** La chiave con cui una persona sta nel registro: l'email in minuscolo, oppure `nome:<nome in minuscolo>`. */
export function chiavePersona(valore) {
  const t = riga(valore, 200).toLowerCase();
  if (!t) return '';
  if (t.startsWith('nome:')) return t.length > 5 ? t : '';
  return EMAIL.test(t) ? t : `nome:${t}`;
}

/** Un argomento come si confronta: minuscolo, senza «Re:» e «Fwd:» davanti. */
export function chiaveArgomento(valore) {
  return riga(valore, 200).replace(/^((re|r|fw|fwd|i|inoltra)\s*:\s*)+/i, '').toLowerCase();
}

/** Le persone e gli argomenti dimenticati. */
export function leggiDimenticati(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE_DIMENTICATI), null);
  const testi = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
  return { persone: testi(dato?.persone), argomenti: testi(dato?.argomenti) };
}

function segnaDimenticato(cartellaDati, tipo, chiave) {
  aggiornaJson(path.join(cartellaDati, FILE_DIMENTICATI), { persone: [], argomenti: [] }, (prima) => {
    const dimenticati = { persone: Array.isArray(prima?.persone) ? prima.persone : [], argomenti: Array.isArray(prima?.argomenti) ? prima.argomenti : [] };
    if (!dimenticati[tipo].includes(chiave)) dimenticati[tipo] = [...dimenticati[tipo], chiave].slice(-MASSIMO_DIMENTICATI);
    return dimenticati;
  });
}

/**
 * Toglie dalle interazioni (e dalle persone) da mettere nel registro quelle dimenticate: una persona dimenticata
 * esce dai partecipanti, e un'interazione che resta senza nessuno, o che è di un argomento dimenticato, non entra.
 * Funzione pura.
 * @param {{ interazioni: object, persone: object }} ora
 * @param {{ persone: string[], argomenti: string[] }} dimenticati
 */
export function senzaDimenticati(ora, dimenticati) {
  const persone = new Set(dimenticati?.persone ?? []);
  const argomenti = new Set(dimenticati?.argomenti ?? []);
  if (!persone.size && !argomenti.size) return ora;
  const interazioni = {};
  for (const [k, i] of Object.entries(oggetto(ora?.interazioni) ?? {})) {
    if (!oggetto(i)) continue;
    if (argomenti.has(chiaveArgomento(i.title))) continue;
    const partecipanti = (Array.isArray(i.participants) ? i.participants : []).filter((p) => typeof p === 'string' && !persone.has(chiavePersona(p)));
    if (Array.isArray(i.participants) && i.participants.length && !partecipanti.length) continue;
    interazioni[k] = Array.isArray(i.participants) ? { ...i, participants: partecipanti } : i;
  }
  const tenutePersone = {};
  for (const [k, p] of Object.entries(oggetto(ora?.persone) ?? {})) {
    if (persone.has(chiavePersona(k)) || persone.has(chiavePersona(p?.email)) || persone.has(chiavePersona(p?.nome))) continue;
    tenutePersone[k] = p;
  }
  return { ...ora, interazioni, persone: tenutePersone };
}

/**
 * La memoria come la mostra la pagina: le persone (con quante volte compaiono e se c'è una scheda) e gli argomenti
 * (canali, riunioni che tornano, oggetti delle email che tornano), più i conti. Solo chi, quando e su cosa.
 * @param {string} cartellaDati
 * @param {{ io?: { nomi?: string[], email?: string[] } }} [cosa] chi è la persona stessa: non compare fra le persone
 */
export function memoriaPerLaPagina(cartellaDati, { io = {} } = {}) {
  const dato = leggiJson(path.join(cartellaIngresso(cartellaDati), 'registro.json'), null);
  const interazioni = oggetto(dato?.interazioni) ?? {};
  const schedeRegistro = oggetto(dato?.persone) ?? {};
  const schede = oggetto(leggiJson(path.join(cartellaDati, 'persone.json'), null)?.persone) ?? {};
  const mie = new Set([...(io.email ?? []), ...(io.nomi ?? [])].map(chiavePersona).filter(Boolean));
  // la stessa persona può stare nel registro con l'email: si riconosce anche dal nome
  const mieiNomi = new Set((io.nomi ?? []).map((n) => riga(n, 120).toLowerCase()).filter(Boolean));

  const persone = new Map();
  const persona = (chiave) => {
    if (!persone.has(chiave)) persone.set(chiave, { chiave, nome: '', email: chiave.startsWith('nome:') ? '' : chiave, volte: 0, scheda: false });
    return persone.get(chiave);
  };
  for (const [k, s] of Object.entries(schedeRegistro)) {
    const chiave = chiavePersona(k);
    if (chiave && !mie.has(chiave)) persona(chiave).nome ||= riga(s?.nome, 120);
  }
  // le schede di chi è stato dimenticato non si mostrano, da qualunque parte siano arrivate
  const dimenticate = new Set(leggiDimenticati(cartellaDati).persone);
  for (const s of Object.values(schede)) {
    const chiave = chiavePersona(s?.email) || chiavePersona(s?.nome);
    if (!chiave || mie.has(chiave)) continue;
    if (dimenticate.has(chiavePersona(s?.email)) || dimenticate.has(chiavePersona(s?.nome))) continue;
    const p = persona(chiave);
    p.nome ||= riga(s?.nome, 120);
    p.scheda = true;
  }
  const argomenti = new Map();
  const quante = { riunioni: 0, messaggi: 0 };
  for (const i of Object.values(interazioni)) {
    if (!oggetto(i)) continue;
    if (i.kind === 'meeting') quante.riunioni += 1;
    else if (i.kind === 'message') quante.messaggi += 1;
    for (const p of Array.isArray(i.participants) ? i.participants : []) {
      const chiave = chiavePersona(p);
      if (chiave && !mie.has(chiave)) persona(chiave).volte += 1;
    }
    const titolo = riga(i.title, 200);
    const chiave = chiaveArgomento(titolo);
    if (!chiave || GENERICI.has(chiave)) continue;
    const a = argomenti.get(chiave) ?? { chiave, testo: titolo.replace(/^((re|r|fw|fwd|i|inoltra)\s*:\s*)+/i, ''), volte: 0, canale: titolo.startsWith('#') };
    a.volte += 1;
    argomenti.set(chiave, a);
  }
  for (const p of persone.values()) {
    if (!p.nome && p.chiave.startsWith('nome:')) p.nome = p.chiave.slice(5);
  }
  const elencoPersone = [...persone.values()]
    .filter((p) => (p.volte > 0 || p.scheda) && !mieiNomi.has(p.nome.toLowerCase()))
    .sort((a, b) => b.volte - a.volte || (a.nome || a.email).localeCompare(b.nome || b.email, 'it'));
  // un argomento conta se è un canale, o se torna almeno due volte
  const elencoArgomenti = [...argomenti.values()]
    .filter((a) => a.canale || a.volte >= 2)
    .sort((a, b) => b.volte - a.volte || a.testo.localeCompare(b.testo, 'it'))
    .map(({ chiave, testo, volte }) => ({ chiave, testo, volte }));
  const dimenticati = leggiDimenticati(cartellaDati);
  return {
    persone: elencoPersone.slice(0, MASSIMO_PERSONE).map(({ chiave, nome, email, volte, scheda }) => ({ chiave, nome, email, volte, scheda })),
    personeTotali: elencoPersone.length,
    argomenti: elencoArgomenti.slice(0, MASSIMO_ARGOMENTI),
    argomentiTotali: elencoArgomenti.length,
    quante,
    dimenticati: dimenticati.persone.length + dimenticati.argomenti.length,
    vuota: elencoPersone.length === 0 && elencoArgomenti.length === 0 && quante.riunioni + quante.messaggi === 0,
  };
}

function aggiornaRegistro(cartellaDati, cambia) {
  const file = path.join(cartellaIngresso(cartellaDati), 'registro.json');
  if (!fs.existsSync(file)) return;
  const registro = aggiornaJson(file, { interazioni: {}, persone: {} }, (prima) => {
    const v = { interazioni: oggetto(prima?.interazioni) ?? {}, persone: oggetto(prima?.persone) ?? {} };
    return { ...(oggetto(prima) ?? {}), ...cambia(v) };
  });
  // i file che SBK legge si rifanno subito dal registro pulito: quello che è stato tolto esce anche da lì
  scriviFilePerSbk(cartellaIngresso(cartellaDati), registro);
}

/** Toglie una persona dalla memoria: dalle interazioni del registro, dalle sue schede, e non la rimette più. */
export function dimenticaPersona(cartellaDati, valore) {
  const chiave = chiavePersona(valore);
  if (!chiave) throw new ErroreJarvis('Quale persona? Manca il nome o l\'email.', { http: 400 });
  segnaDimenticato(cartellaDati, 'persone', chiave);
  // il nome della scheda va dimenticato insieme all'email (nel registro la stessa persona può stare in tutti e due i modi)
  const schedeFile = path.join(cartellaDati, 'persone.json');
  const nomi = new Set();
  if (fs.existsSync(schedeFile)) {
    aggiornaJson(schedeFile, { persone: {} }, (prima) => {
      const schede = { ...(oggetto(prima?.persone) ?? {}) };
      for (const [k, s] of Object.entries(schede)) {
        if (chiavePersona(s?.email) === chiave || chiavePersona(s?.nome) === chiave || chiavePersona(k) === chiave) {
          if (s?.nome) nomi.add(chiavePersona(s.nome));
          delete schede[k];
        }
      }
      return { ...(oggetto(prima) ?? {}), persone: schede };
    });
  }
  const regDato = leggiJson(path.join(cartellaIngresso(cartellaDati), 'registro.json'), null);
  for (const s of Object.values(oggetto(regDato?.persone) ?? {})) {
    if (chiavePersona(s?.email) === chiave && s?.nome) nomi.add(chiavePersona(s.nome));
  }
  for (const n of nomi) segnaDimenticato(cartellaDati, 'persone', n);
  aggiornaRegistro(cartellaDati, (v) => senzaDimenticati(v, { persone: [chiave, ...nomi], argomenti: [] }));
  return { chiave };
}

/** Toglie un argomento: le interazioni con quel titolo (o quell'oggetto) escono dal registro, e non tornano. */
export function dimenticaArgomento(cartellaDati, valore) {
  const chiave = chiaveArgomento(valore);
  if (!chiave) throw new ErroreJarvis('Quale argomento? Manca il testo.', { http: 400 });
  segnaDimenticato(cartellaDati, 'argomenti', chiave);
  aggiornaRegistro(cartellaDati, (v) => senzaDimenticati(v, { persone: [], argomenti: [chiave] }));
  return { chiave };
}

/**
 * Dimentica tutto: svuota il registro e le schede, e toglie i file per SBK che ne derivano. L'elenco dei dimenticati
 * resta: chi hai tolto apposta non torna. Le fonti collegate restano collegate: alla lettura dopo ricomincia a imparare.
 */
export function dimenticaTutto(cartellaDati, adesso = new Date()) {
  const cartella = cartellaIngresso(cartellaDati);
  if (fs.existsSync(cartella)) {
    scriviJson(path.join(cartella, 'registro.json'), { aggiornato: adesso.toISOString(), interazioni: {}, persone: {} });
    for (const nome of fs.readdirSync(cartella)) {
      if (nome !== 'registro.json' && nome.endsWith('.json')) fs.rmSync(path.join(cartella, nome), { force: true });
    }
  }
  if (fs.existsSync(path.join(cartellaDati, 'persone.json'))) scriviJson(path.join(cartellaDati, 'persone.json'), { aggiornato: adesso.toISOString(), persone: {} });
  return { fatto: true };
}
