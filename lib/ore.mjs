// Ore e date. Le ore si scrivono sempre in ISO UTC; il «giorno» è quello locale della persona.

/** La data locale di un istante, come `AAAA-MM-GG`. */
export function giornoLocale(istante = new Date()) {
  const d = istante instanceof Date ? istante : new Date(istante);
  const due = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
}

/** L'ora locale di un istante, come `HH:MM`. */
export function oraLocale(istante) {
  const d = istante instanceof Date ? istante : new Date(istante);
  const due = (n) => String(n).padStart(2, '0');
  return `${due(d.getHours())}:${due(d.getMinutes())}`;
}

/** Vero se il testo è una data `AAAA-MM-GG` che esiste davvero. */
export function eGiorno(testo) {
  if (typeof testo !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(testo)) return false;
  const d = new Date(`${testo}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === testo;
}

/** Quanti giorni interi passano da `da` ad `a` (date `AAAA-MM-GG`); negativo se `a` viene prima. */
export function giorniFra(da, a) {
  const uno = new Date(`${da}T12:00:00Z`).getTime();
  const due = new Date(`${a}T12:00:00Z`).getTime();
  return Math.round((due - uno) / 86400000);
}

/** Un istante ISO valido, oppure `null`. */
export function istanteValido(valore) {
  if (typeof valore !== 'string' || valore.length > 40) return null;
  const d = new Date(valore);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Numeri scritti all'italiana: 72.4 diventa «72,4». */
export function numero(valore) {
  return String(valore).replace('.', ',');
}

/** Un elenco di nomi in una frase: «A», «A e B», «A, B e C». */
export function elenco(nomi) {
  if (nomi.length <= 1) return nomi.join('');
  return `${nomi.slice(0, -1).join(', ')} e ${nomi[nomi.length - 1]}`;
}
