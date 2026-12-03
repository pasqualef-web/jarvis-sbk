// Le persone tenute dalla cassetta degli arrivi (lib/arrivi/cassetta.mjs), come una fonte in più per SBK incluso.
//
// Quando la persona preme «Tieni» su persone e fatti arrivati dal suo SBK, dal suo Jarvis o dai suoi md, entrano nei
// file che Jarvis dà a SBK (lib/sbk/ingresso.mjs, `scriviFilePerSbk`): alla preparazione dopo SBK li fonde con il resto,
// e la stessa email è la stessa persona. Qui solo la lettura e l'unione, senza dipendenze da ingresso.mjs.
//
// Regola: quello che l'assistente ha imparato dalle sue fonti non si sovrascrive mai. Una persona già nel registro
// prende dagli arrivi solo i campi che le mancano (azienda, ruolo, nome); una persona nuova entra con quello che c'è.
// Dei fatti passano a SBK solo azienda e ruolo (i soli campi che la sua porta per le sorgenti nuove conosce): gli
// altri restano nell'assistente (pagina «La tua memoria» e il cervello). Chi la persona ha dimenticato in «La tua
// memoria» non torna dagli arrivi.

import path from 'node:path';
import { leggiJson } from '../file.mjs';

const EMAIL = /^[^\s<>@,;|]+@[^\s<>@,;|]+\.[^\s<>@,;|]+$/;
const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const riga = (v, massimo) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, massimo) : '');

/** Gli attributi di un fatto che diventano campi di un contatto di SBK. */
const ATTRIBUTI = { azienda: 'azienda', company: 'azienda', organization: 'azienda', organizzazione: 'azienda', ruolo: 'ruolo', role: 'ruolo', title: 'ruolo', titolo: 'ruolo' };

/** La chiave di una persona come nel registro: l'email in minuscolo, oppure `nome:<nome in minuscolo>`. */
export function chiaveDi(valore) {
  const t = riga(valore, 200).toLowerCase();
  if (!t) return '';
  return EMAIL.test(t) ? t : `nome:${t}`;
}

/**
 * Le persone tenute, con azienda e ruolo presi anche dai fatti tenuti (`attributo` azienda/ruolo). Una per chiave.
 * @param {string} cartellaDati la cartella dati di Jarvis
 * @returns {{ nome: string, email: string, azienda: string, ruolo: string }[]}
 */
export function personePerSbk(cartellaDati) {
  const tenuti = leggiJson(path.join(cartellaDati, 'arrivi', 'tenuti.json'), null);
  const voci = Object.values(oggetto(tenuti?.voci) ?? {});
  const persone = new Map();
  const di = (chiave) => {
    if (!persone.has(chiave)) persone.set(chiave, { nome: '', email: chiave.startsWith('nome:') ? '' : chiave, azienda: '', ruolo: '' });
    return persone.get(chiave);
  };
  for (const v of voci) {
    if (v?.tipo !== 'persona') continue;
    const k = chiaveDi(v.email) || chiaveDi(v.nome);
    if (!k) continue;
    const p = di(k);
    p.nome ||= riga(v.nome, 120);
    p.email ||= EMAIL.test(riga(v.email, 200).toLowerCase()) ? riga(v.email, 200).toLowerCase() : '';
    p.azienda ||= riga(v.azienda, 120);
    p.ruolo ||= riga(v.ruolo, 120);
  }
  for (const v of voci) {
    if (v?.tipo !== 'fatto') continue;
    const campo = ATTRIBUTI[riga(v.attributo, 40).toLowerCase()];
    const valore = riga(v.valore, 120);
    const k = chiaveDi(v.persona);
    if (!campo || !valore || !k) continue;
    // un fatto su una persona che non è arrivata come persona: la si conosce dal fatto
    const p = di(k);
    if (k.startsWith('nome:')) p.nome ||= riga(v.persona, 120);
    p[campo] ||= valore;
  }
  return [...persone.values()].filter((p) => p.nome || p.email);
}

/**
 * Il registro di SBK con dentro anche le persone tenute dagli arrivi. Funzione pura: il registro non si cambia.
 * Una persona già nel registro (stessa email, o stesso nome se non ha email) prende solo i campi vuoti; le altre si
 * aggiungono. Le chiavi dimenticate (`dimenticati`, da lib/memoria.mjs) restano fuori.
 * @param {{ interazioni?: object, persone?: object }} registro
 * @param {{ nome: string, email: string, azienda: string, ruolo: string }[]} arrivate
 * @param {string[]} [dimenticati]
 */
export function registroConArrivi(registro, arrivate, dimenticati = []) {
  if (!Array.isArray(arrivate) || !arrivate.length) return registro;
  const tolte = new Set(dimenticati);
  const persone = { ...(oggetto(registro?.persone) ?? {}) };
  const perEmail = new Map();
  const perNome = new Map();
  for (const [k, p] of Object.entries(persone)) {
    if (p?.email) perEmail.set(String(p.email).toLowerCase(), k);
    if (k.includes('@')) perEmail.set(k, k);
    if (p?.nome) perNome.set(String(p.nome).toLowerCase(), k);
  }
  for (const a of arrivate) {
    const k = a.email ? a.email : a.nome ? `nome:${a.nome.toLowerCase()}` : '';
    if (!k || tolte.has(k) || (a.nome && tolte.has(`nome:${a.nome.toLowerCase()}`))) continue;
    const gia = (a.email && perEmail.get(a.email)) || (!a.email && a.nome && perNome.get(a.nome.toLowerCase())) || null;
    if (gia) {
      const p = persone[gia] ?? {};
      persone[gia] = { ...p, nome: p.nome || a.nome || '', email: p.email || a.email || '', azienda: p.azienda || a.azienda || '', ruolo: p.ruolo || a.ruolo || '' };
    } else {
      persone[k] = { nome: a.nome || '', email: a.email || '', azienda: a.azienda || '', ruolo: a.ruolo || '' };
    }
  }
  return { ...registro, persone };
}
