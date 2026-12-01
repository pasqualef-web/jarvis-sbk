// Dove Jarvis si collega per conto della persona: il server della posta (IMAP) e l'indirizzo del calendario (iCal).
//
// Chi incolla il server della posta o l'indirizzo del calendario sceglie a quale computer Jarvis si collega da qui.
// Se quel computer è nella rete interna (questo stesso computer, il router, una stampante, un servizio dell'ufficio,
// i dati di una macchina nel cloud su 169.254.169.254), Jarvis farebbe da ponte verso posti che da fuori non si
// vedono. Per questo ci si collega solo a indirizzi pubblici di internet.
//
// - Un indirizzo scritto come IP (anche nelle forme strane, 127.1, 0x7f000001, [::ffff:127.0.0.1]) si controlla
//   PRIMA di collegarsi: con un IP la connessione non chiede niente al DNS.
// - Un nome si risolve UNA volta sola, dentro la connessione: `lookupControllata` chiede al DNS tutti gli indirizzi
//   del nome, rifiuta se anche uno solo non è pubblico e dà alla connessione proprio quelli controllati. Così il nome
//   non può cambiare indirizzo fra il controllo e la connessione (il «DNS rebinding»).
//
// Gli errori di qui non sono frasi per la persona: hanno un `code` (`CODICE_INTERNO`, o quello del DNS) e chi li
// riceve (posta, calendario) li traduce nelle sue frasi. Non contengono mai il nome o l'indirizzo.

import dns from 'node:dns';
import net from 'node:net';

/** Il `code` dell'errore per un indirizzo che non è pubblico. */
export const CODICE_INTERNO = 'ERR_JARVIS_INDIRIZZO_INTERNO';

/** L'errore per un indirizzo che non è pubblico: senza l'indirizzo dentro. */
export function erroreInterno() {
  return Object.assign(new Error('L\'indirizzo non è su internet: non ci si collega.'), { code: CODICE_INTERNO });
}

function nonTrovato() {
  return Object.assign(new Error('Il nome non ha indirizzi.'), { code: 'ENOTFOUND' });
}

// ----- gli IP --------------------------------------------------------------------------------------------------

/** I blocchi IPv4 che non sono internet pubblico: [inizio, bit della rete]. */
const BLOCCHI_IPV4 = [
  ['0.0.0.0', 8], // «questa rete»: non specificato
  ['10.0.0.0', 8], // privati (RFC 1918)
  ['100.64.0.0', 10], // CGNAT, la rete condivisa dei fornitori (RFC 6598)
  ['127.0.0.0', 8], // questo computer (loopback)
  ['169.254.0.0', 16], // link-local: anche i dati delle macchine nel cloud, 169.254.169.254
  ['172.16.0.0', 12], // privati (RFC 1918)
  ['192.0.0.0', 24], // riservati ai protocolli (IETF)
  ['192.0.2.0', 24], // documentazione (TEST-NET-1)
  ['192.88.99.0', 24], // il vecchio relay 6to4: riservato
  ['192.168.0.0', 16], // privati (RFC 1918)
  ['198.18.0.0', 15], // prove di carico: riservati
  ['198.51.100.0', 24], // documentazione (TEST-NET-2)
  ['203.0.113.0', 24], // documentazione (TEST-NET-3)
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // riservati, fino a 255.255.255.255 (broadcast)
].map(([base, bit]) => {
  const inizio = numeroIpv4(base);
  return { inizio, fine: inizio + 2 ** (32 - bit) - 1 };
});

/** Un IPv4 scritto `a.b.c.d` come numero (0 … 2^32-1); `null` se non lo è. */
function numeroIpv4(testo) {
  if (!net.isIPv4(testo)) return null;
  return testo.split('.').reduce((n, pezzo) => n * 256 + Number(pezzo), 0);
}

function ipv4Pubblico(numero) {
  return !BLOCCHI_IPV4.some((b) => numero >= b.inizio && numero <= b.fine);
}

/** Gli otto gruppi da 16 bit di un IPv6 già valido (senza zona), anche con l'IPv4 in fondo; `null` se non si leggono. */
function gruppiIpv6(testo) {
  let t = testo;
  const coda4 = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(t);
  if (coda4) {
    const n = numeroIpv4(coda4[2]);
    if (n === null) return null;
    t = `${coda4[1]}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`;
  }
  const lati = t.split('::');
  if (lati.length > 2) return null;
  const pezzi = (s) => (s === '' ? [] : s.split(':'));
  const testa = pezzi(lati[0]);
  const coda = lati.length === 2 ? pezzi(lati[1]) : [];
  const mancano = 8 - testa.length - coda.length;
  if (lati.length === 2 ? mancano < 1 : mancano !== 0) return null;
  const tutti = [...testa, ...new Array(lati.length === 2 ? mancano : 0).fill('0'), ...coda];
  if (!tutti.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return tutti.map((g) => parseInt(g, 16));
}

function ipv6Pubblico(g) {
  const zeri = (da, a) => g.slice(da, a).every((x) => x === 0);
  const ipv4 = (alto, basso) => ipv4Pubblico(alto * 65536 + basso);
  // un IPv4 dentro un IPv6 vale come quell'IPv4: ::ffff:a.b.c.d (mappato), 64:ff9b::a.b.c.d (NAT64), 2002:aabb:ccdd:: (6to4)
  if (zeri(0, 5) && g[5] === 0xffff) return ipv4(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && zeri(2, 6)) return ipv4(g[6], g[7]);
  if (g[0] === 0x2002) return ipv4(g[1], g[2]);
  // internet è solo 2000::/3. Fuori: ::, ::1, ::a.b.c.d (il vecchio «compatibile»), 100::/64, 64:ff9b:1::/48,
  // fc00::/7 (privati), fe80::/10 (link-local), fec0::/10 (site-local), ff00::/8 (multicast) e il resto riservato
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && g[1] < 0x0200) return false; // 2001::/23: riservati ai protocolli (anche Teredo, 2001::/32)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // 2001:db8::/32: documentazione
  if (g[0] === 0x3fff && g[1] < 0x1000) return false; // 3fff::/20: documentazione
  return true;
}

/**
 * Vero se `testo` è un IP (v4 o v6, anche fra quadre) di internet pubblico. Falso per gli indirizzi di questo
 * computer, della rete interna, riservati, di documentazione, multicast, per un IPv6 con la zona (`fe80::1%3`) e per
 * tutto ciò che non è un IP.
 */
export function ipPubblico(testo) {
  if (typeof testo !== 'string') return false;
  let t = testo.trim().toLowerCase();
  if (t.startsWith('[') && t.endsWith(']')) t = t.slice(1, -1);
  const tipo = net.isIP(t);
  if (tipo === 4) return ipv4Pubblico(numeroIpv4(t));
  if (tipo !== 6 || t.includes('%')) return false;
  const gruppi = gruppiIpv6(t);
  return gruppi ? ipv6Pubblico(gruppi) : false;
}

/**
 * Se il nome di un computer è in realtà un IP, l'IP (in minuscolo, senza quadre); altrimenti `null`. Riconosce anche
 * le forme che i programmi leggono comunque come un IPv4: 127.1, 0x7f.0.0.1, 2130706433, 0177.0.0.1.
 */
export function ipScritto(nome) {
  if (typeof nome !== 'string') return null;
  let h = nome.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (net.isIP(h)) return h;
  if (!/^[0-9a-fx.]+$/.test(h)) return null;
  try {
    const letto = new URL(`http://${h}/`).hostname;
    return net.isIPv4(letto) ? letto : null;
  } catch {
    return null;
  }
}

// ----- i nomi --------------------------------------------------------------------------------------------------

/** Il DNS vero: tutti gli indirizzi del nome, come li dà il sistema. */
export function risolviDns(nome) {
  return dns.promises.lookup(nome, { all: true });
}

/**
 * Gli indirizzi di un nome, risolto UNA volta (con `risolvi`, il DNS vero se non si passa), solo se sono TUTTI
 * pubblici. Un IP scritto non si risolve: si controlla e basta.
 * Errori: `CODICE_INTERNO` se anche un solo indirizzo non è pubblico; `ENOTFOUND` se non ce n'è nessuno; quelli del
 * DNS così come sono.
 * @param {string} nome
 * @param {{ risolvi?: (nome: string) => Promise<{ address: string, family?: number }[]> }} [opzioni] `risolvi` solo per le prove
 * @returns {Promise<{ address: string, family: 4|6 }[]>}
 */
export async function risolviPubblici(nome, { risolvi = risolviDns } = {}) {
  if (typeof nome !== 'string' || !nome.trim()) throw nonTrovato();
  const ip = ipScritto(nome);
  const trovati = ip ? [{ address: ip }] : await risolvi(nome);
  if (!Array.isArray(trovati) || trovati.length === 0) throw nonTrovato();
  const indirizzi = [];
  for (const trovato of trovati) {
    const address = typeof trovato?.address === 'string' ? trovato.address.toLowerCase() : '';
    const family = net.isIP(address);
    if (!family || !ipPubblico(address)) throw erroreInterno();
    if (!indirizzi.some((a) => a.address === address)) indirizzi.push({ address, family });
  }
  return indirizzi;
}

const pulito = (nome) => String(nome ?? '').trim().toLowerCase().replace(/\.$/, '');

/**
 * Una `lookup` per `net`, `tls` e `http(s)` che dà SOLO questi indirizzi, e solo per questo nome. Gli indirizzi devono
 * essere già controllati: di solito la si usa attraverso `lookupControllata`. Va bene con `all: true` (Node ≥ 20 la
 * chiama così, per provare IPv4 e IPv6) e senza, e con la famiglia chiesta (4 o 6).
 */
export function lookupFissa(nome, indirizzi) {
  const atteso = pulito(nome);
  const lista = indirizzi.map(({ address, family }) => ({ address, family }));
  return function lookup(host, opzioni, richiama) {
    if (typeof opzioni === 'function') {
      richiama = opzioni;
      opzioni = {};
    }
    const o = typeof opzioni === 'number' ? { family: opzioni } : opzioni ?? {};
    const famiglia = o.family === 'IPv4' ? 4 : o.family === 'IPv6' ? 6 : Number(o.family) || 0;
    const scelti = pulito(host) === atteso ? lista.filter((a) => famiglia === 0 || a.family === famiglia) : [];
    process.nextTick(() => {
      if (scelti.length === 0) richiama(nonTrovato());
      else if (o.all) richiama(null, scelti.map((a) => ({ ...a })));
      else richiama(null, scelti[0].address, scelti[0].family);
    });
  };
}

/**
 * La `lookup` da passare a `tls.connect` e a `https.request`: risolve il nome una volta sola (`risolviPubblici`) e dà
 * alla connessione proprio gli indirizzi controllati. Se uno non è pubblico la connessione non parte: il suo errore ha
 * `code` uguale a `CODICE_INTERNO`.
 * @param {{ risolvi?: (nome: string) => Promise<{ address: string, family?: number }[]> }} [opzioni] `risolvi` solo per le prove
 */
export function lookupControllata({ risolvi = risolviDns } = {}) {
  return function lookup(host, opzioni, richiama) {
    if (typeof opzioni === 'function') {
      richiama = opzioni;
      opzioni = {};
    }
    risolviPubblici(host, { risolvi }).then(
      (indirizzi) => lookupFissa(host, indirizzi)(host, opzioni, richiama),
      (e) => process.nextTick(richiama, e),
    );
  };
}
