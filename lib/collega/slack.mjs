// Slack della persona, letto con la sua chiave utente (`xoxp-…`). Solo in lettura.
//
// La persona crea nel suo spazio di lavoro una piccola app dal manifest qui sotto (`MANIFEST_SLACK`): ha solo
// permessi di lettura, nessun bot, nessun permesso di scrivere. Installata, Slack le dà lo «User OAuth Token», che
// comincia con `xoxp-`. Con quella chiave qui si chiamano SOLO i metodi di lettura di un elenco chiuso
// (`METODI_PERMESSI`): un metodo fuori elenco (per esempio `chat.postMessage`) non parte. L'unica eccezione è
// `auth.revoke`, che revoca la chiave stessa quando la persona preme «Scollega» (`revocaSlack`).
//
// L'API di Slack restituisce anche il testo dei messaggi (i permessi `*:history` lo danno): il codice lo scarta appena
// arriva (`soloChiQuando`) e tiene solo chi, quando e dove (il nome del canale). Il testo e i file non si salvano e non
// si restituiscono mai. La chiave va solo a slack.com e non finisce mai in un errore o in quello che si restituisce.
//
// Unica eccezione, separata e da chiedere apposta: `mieiMessaggiSlack`, solo per `node jarvis.mjs stile campioni`
// (imparare come scrive la persona, se lei lo ha acceso in «Come scrivo»). Tiene il testo dei SOLI messaggi scritti
// dalla persona stessa, accorciato, e lo restituisce senza salvarlo; quello degli altri si scarta come sempre.

import { ErroreJarvis } from '../errori.mjs';

const BASE = 'https://slack.com/api';
const GIORNO = 86400000;
const TEMPO_MS = 30000;
const TENTATIVI = 5;
const MASSIMO_ATTESA_S = 120;
const MASSIMO_MESSAGGI = 3000;
const MASSIMO_PER_CONVERSAZIONE = 1000;
const MASSIMO_THREAD = 150;
const MASSIMO_PAGINE_UTENTI = 50;
const MASSIMO_PAGINE_CONVERSAZIONI = 20;
const MASSIMO_RICERCHE_UTENTI = 100;
const EMAIL = /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/;

/** I permessi dell'app: solo lettura. */
export const PERMESSI_SLACK = Object.freeze([
  'channels:read', 'channels:history', 'groups:read', 'groups:history', 'im:read', 'im:history', 'mpim:read', 'mpim:history', 'users:read', 'users:read.email',
]);

/** I soli metodi dell'API di Slack che si possono chiamare: tutti di lettura. */
export const METODI_PERMESSI = Object.freeze([
  'auth.test', 'users.list', 'users.info', 'users.conversations', 'conversations.history', 'conversations.replies', 'conversations.info', 'conversations.members', 'team.info',
]);
const PERMESSI = new Set(METODI_PERMESSI);

/**
 * L'unico metodo che non è di lettura: `auth.revoke`, che revoca la chiave stessa (non tocca messaggi, canali o
 * persone). Parte solo da `revocaSlack`, quando la persona preme «Scollega»: il permesso è un simbolo che non esce da
 * questo file, quindi `chiamaSlack` non lo può chiamare.
 */
export const METODO_REVOCA = 'auth.revoke';
const PERMESSO_REVOCA = Symbol('revoca');

function congela(oggetto) {
  for (const v of Object.values(oggetto)) if (v && typeof v === 'object') congela(v);
  return Object.freeze(oggetto);
}

/**
 * Il manifest dell'app da creare in Slack («Create New App» → «From a manifest»): permessi utente di sola lettura,
 * nessun bot, nessun permesso di scrittura.
 */
export const MANIFEST_SLACK = congela({
  display_information: {
    name: 'Assistente (sola lettura)',
    description: 'Legge chi ti scrive e con chi parli, per il tuo assistente. Solo lettura: non scrive niente.',
  },
  oauth_config: { scopes: { user: [...PERMESSI_SLACK] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
});

/**
 * Il manifest come testo JSON, da incollare in Slack. L'app prende il nome dell'assistente scelto dalla persona;
 * Slack vuole al massimo 35 caratteri, quindi un nome lungo si accorcia.
 */
export function manifestSlack(nome = 'Assistente') {
  const suffisso = ' (sola lettura)';
  const pulito = riga(typeof nome === 'string' ? nome : '', 60) || 'Assistente';
  const nomeApp = (pulito.length + suffisso.length > 35 ? pulito.slice(0, 35 - suffisso.length).trim() : pulito) + suffisso;
  return JSON.stringify({ ...MANIFEST_SLACK, display_information: { ...MANIFEST_SLACK.display_information, name: nomeApp } }, null, 2);
}

const RALLENTA = 'Slack chiede di rallentare: riprova fra qualche minuto.';

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

const pausa = (ms) => new Promise((risolvi) => setTimeout(risolvi, ms));

function controllaToken(token) {
  const t = typeof token === 'string' ? token.trim() : '';
  if (!t) throw new ErroreJarvis('Incolla la chiave di Slack: lo «User OAuth Token» della tua app, che comincia con xoxp-.');
  if (/^xoxb-/.test(t)) throw new ErroreJarvis('Questa è la chiave del bot (xoxb-): serve quella dell\'utente, lo «User OAuth Token», che comincia con xoxp-.');
  if (/^xapp-/.test(t)) throw new ErroreJarvis('Questa è la chiave dell\'app (xapp-): serve lo «User OAuth Token», che comincia con xoxp-.');
  // solo la chiave dell'utente (xoxp-): con una chiave che non è della persona (auth.test darebbe un altro utente) «il
  // messaggio non è mio» non vorrebbe dire «è di un collega» (`risposta:` in lib/invii.mjs). Oggi non succede per questo
  if (!/^xoxp-[A-Za-z0-9-]{20,300}$/.test(t)) throw new ErroreJarvis('La chiave di Slack non ha la forma giusta: lo «User OAuth Token» comincia con xoxp- ed è tutto attaccato, senza spazi.');
  return t;
}

/** La chiave va solo a slack.com (o, per le prove, a 127.0.0.1). */
function controllaBase(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new ErroreJarvis('La chiave di Slack si manda solo a slack.com.');
  }
  const slack = url.protocol === 'https:' && (url.hostname === 'slack.com' || url.hostname.endsWith('.slack.com')) && !url.port;
  const diProva = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((!slack && !diProva) || url.username || url.password || url.search || url.hash) throw new ErroreJarvis('La chiave di Slack si manda solo a slack.com.');
  return url.href.replace(/\/+$/, '');
}

function erroreSlack(corpo, stato) {
  const codice = typeof corpo?.error === 'string' ? corpo.error.replace(/[^a-z_.]/gi, '').slice(0, 60) : '';
  let messaggio;
  if (['invalid_auth', 'not_authed', 'account_inactive', 'no_permission'].includes(codice)) {
    messaggio = 'Slack non accetta questa chiave: copia di nuovo lo «User OAuth Token» (comincia con xoxp-) dalla pagina della tua app, alla voce «OAuth & Permissions».';
  } else if (['token_revoked', 'token_expired', 'app_uninstalled'].includes(codice)) {
    messaggio = 'La chiave di Slack non vale più (l\'app è stata tolta o reinstallata): installa di nuovo l\'app nello spazio di lavoro e copia la chiave nuova.';
  } else if (codice === 'missing_scope') {
    const serve = typeof corpo?.needed === 'string' && /^[a-z:.,_]{1,200}$/.test(corpo.needed) ? corpo.needed.split(',').join('», «') : '';
    messaggio = `Alla chiave di Slack manca ${serve ? `il permesso «${serve}»` : 'un permesso di lettura'}: crea l'app dal manifest (ha già tutti i permessi di lettura) oppure aggiungilo in «OAuth & Permissions» fra gli «User Token Scopes», poi reinstalla l'app e copia la chiave nuova.`;
  } else if (codice === 'ratelimited') {
    messaggio = RALLENTA;
  } else {
    messaggio = `Slack ha risposto con un errore («${codice || `codice ${stato}`}»).`;
  }
  const errore = new ErroreJarvis(messaggio);
  errore.slack = codice;
  return errore;
}

/** Una chiamata all'API di Slack, con la risposta e le intestazioni. Rifà la chiamata quando Slack chiede di aspettare. */
async function chiamata(metodo, parametri, { token, fetch = globalThis.fetch, base = BASE, aspetta = pausa, tempoMs = TEMPO_MS, tentativi = TENTATIVI, [PERMESSO_REVOCA]: revoca = false } = {}) {
  const permesso = typeof metodo === 'string' && (PERMESSI.has(metodo) || (revoca === true && metodo === METODO_REVOCA));
  if (!permesso) {
    throw new ErroreJarvis(`Il metodo di Slack «${riga(String(metodo), 40)}» non è permesso: da Slack si legge soltanto.`);
  }
  const radice = controllaBase(base);
  const chiave = controllaToken(token);
  if (typeof fetch !== 'function') throw new ErroreJarvis('Slack non risponde: controlla la connessione a internet e riprova.');
  const url = new URL(`${radice}/${metodo}`);
  for (const [k, v] of Object.entries(parametri ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  for (let tentativo = 0; ; tentativo += 1) {
    let risposta;
    try {
      risposta = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(tempoMs), headers: { authorization: `Bearer ${chiave}`, accept: 'application/json' } });
    } catch (e) {
      throw new ErroreJarvis(e?.name === 'TimeoutError' ? 'Slack non ha risposto in tempo: riprova fra poco.' : 'Slack non risponde: controlla la connessione a internet e riprova.');
    }
    const attesa = () => Math.min(Math.max(Math.ceil(Number(risposta.headers.get('retry-after'))) || 1, 1), MASSIMO_ATTESA_S) * 1000;
    if (risposta.status === 429) {
      await risposta.body?.cancel().catch(() => {});
      if (tentativo >= tentativi) throw new ErroreJarvis(RALLENTA);
      await aspetta(attesa());
      continue;
    }
    let corpo;
    try {
      corpo = await risposta.json();
    } catch {
      throw new ErroreJarvis(`Slack ha risposto in un modo che non capisco (codice ${risposta.status}).`);
    }
    if (corpo?.ok === true) return { corpo, intestazioni: risposta.headers };
    if (corpo?.error === 'ratelimited' && tentativo < tentativi) {
      await aspetta(attesa());
      continue;
    }
    throw erroreSlack(corpo, risposta.status);
  }
}

/**
 * Chiama un metodo di lettura dell'API di Slack e restituisce la risposta. Un metodo fuori da `METODI_PERMESSI` non
 * parte. Quando Slack chiede di aspettare (HTTP 429), si aspetta quanto dice (`aspetta`, sostituibile nelle prove).
 */
export async function chiamaSlack(metodo, parametri = {}, opzioni = {}) {
  return (await chiamata(metodo, parametri, opzioni)).corpo;
}

/**
 * Prova il collegamento: controlla la forma della chiave, chiama `auth.test` e, se Slack dice quali permessi ha la
 * chiave, controlla che ci siano tutti quelli di lettura del manifest.
 * @returns {Promise<{ ok: true, squadra: string, utente: string, idUtente: string }>}
 */
export async function provaSlack({ token, fetch = globalThis.fetch, base = BASE, aspetta = pausa } = {}) {
  const { corpo, intestazioni } = await chiamata('auth.test', {}, { token, fetch, base, aspetta });
  const scope = intestazioni.get('x-oauth-scopes');
  if (scope !== null) {
    const avuti = new Set(scope.split(',').map((s) => s.trim()));
    const manca = PERMESSI_SLACK.filter((s) => !avuti.has(s));
    if (manca.length) throw erroreSlack({ error: 'missing_scope', needed: manca.join(',') });
  }
  return { ok: true, squadra: riga(corpo.team, 120), utente: riga(corpo.user, 120), idUtente: riga(corpo.user_id, 40) };
}

/** I codici di Slack che dicono che la chiave non vale già più: per revocarla non serve altro. */
const GIA_FUORI = new Set(['token_revoked', 'token_expired', 'invalid_auth', 'not_authed', 'account_inactive', 'app_uninstalled']);

/**
 * Revoca la chiave presso Slack (`auth.revoke`): da quel momento non vale più, per nessuno, anche se qualcuno ne ha una
 * copia. Una chiamata sola, senza ritentare. Non lancia mai: `revocata` è vero se Slack l'ha revocata o se non valeva
 * già più, falso se Slack non si è raggiunto (allora la persona la toglie a mano, dai passi della pagina).
 * @returns {Promise<{ revocata: boolean }>}
 */
export async function revocaSlack({ token, fetch = globalThis.fetch, base = BASE, aspetta = pausa, tempoMs = 10000 } = {}) {
  try {
    const { corpo } = await chiamata(METODO_REVOCA, {}, { token, fetch, base, aspetta, tempoMs, tentativi: 0, [PERMESSO_REVOCA]: true });
    return { revocata: corpo.revoked === true };
  } catch (e) {
    return { revocata: GIA_FUORI.has(e?.slack) };
  }
}

function utenteDa(u) {
  const email = String(u?.profile?.email ?? '').trim().toLowerCase();
  return {
    nome: riga(u?.profile?.real_name || u?.real_name || u?.profile?.display_name || u?.name || '', 120),
    email: EMAIL.test(email) ? email : '',
    bot: Boolean(u?.is_bot || u?.is_app_user || u?.id === 'USLACKBOT'),
  };
}

// i messaggi scritti da una persona; gli altri (entrate, uscite, cambi di nome, bot) non sono conversazioni
const TIPI_DI_PERSONA = new Set([undefined, 'thread_broadcast', 'file_share', 'me_message']);

/** Di un messaggio si tiene solo questo: chi, quando, e il suo thread. Mai il testo, mai i file. */
function soloChiQuando(m) {
  return {
    ts: typeof m?.ts === 'string' ? m.ts : '',
    user: typeof m?.user === 'string' ? m.user : '',
    subtype: typeof m?.subtype === 'string' ? m.subtype : undefined,
    bot: Boolean(m?.bot_id),
    thread: typeof m?.thread_ts === 'string' ? m.thread_ts : '',
    risposte: Number.isInteger(m?.reply_count) ? m.reply_count : 0,
    chiRisponde: Array.isArray(m?.reply_users) ? m.reply_users.filter((x) => typeof x === 'string') : [],
  };
}

/**
 * Legge i messaggi delle ultime `settimane` settimane nelle conversazioni della persona (canali pubblici e privati,
 * messaggi diretti, gruppi), al massimo `massimoConversazioni`, le più attive prima. Nella forma dello storico per
 * SBK (`normalizzaStorico`), con `fonte: 'slack'`:
 * - il messaggio di un altro: verso «ricevuto», la persona è chi l'ha scritto;
 * - un mio messaggio diretto: «inviato», la persona è l'altro;
 * - un mio messaggio in un canale: «inviato» verso chi scrive nello stesso thread; senza thread si salta. In un
 *   gruppo, senza thread, verso gli altri che ci hanno scritto.
 * Il titolo è «#canale», «Messaggio diretto» o «Gruppo». Bot ed entrate nei canali si saltano.
 * @returns {Promise<{ messaggi: object[], persone: { nome: string, email: string }[], io: { email: string, nome: string } }>}
 */
export async function leggiSlack({ token, settimane = 4, adesso = new Date(), fetch = globalThis.fetch, base = BASE, avanzamento = () => {}, massimoConversazioni = 60, aspetta = pausa } = {}) {
  if (typeof settimane !== 'number' || !(settimane > 0) || settimane > 104) throw new ErroreJarvis('Le settimane da leggere vanno da 1 a 104.');
  if (!Number.isInteger(massimoConversazioni) || massimoConversazioni < 1 || massimoConversazioni > 1000) throw new ErroreJarvis('Le conversazioni da leggere vanno da 1 a 1000.');
  const chiama = (metodo, parametri) => chiamaSlack(metodo, parametri, { token, fetch, base, aspetta });
  const chi = await chiama('auth.test');
  const mio = typeof chi.user_id === 'string' ? chi.user_id : '';

  avanzamento({ fatti: 0, totale: 0, fase: 'persone' });
  const utenti = new Map();
  let cursore = '';
  for (let pagina = 0; pagina < MASSIMO_PAGINE_UTENTI; pagina += 1) {
    const r = await chiama('users.list', { limit: 200, cursor: cursore });
    for (const u of Array.isArray(r.members) ? r.members : []) if (typeof u?.id === 'string') utenti.set(u.id, utenteDa(u));
    cursore = r.response_metadata?.next_cursor ?? '';
    if (!cursore) break;
  }
  let ricerche = 0;
  const utente = async (id) => {
    if (!id) return null;
    if (utenti.has(id)) return utenti.get(id);
    if (ricerche >= MASSIMO_RICERCHE_UTENTI) return null;
    ricerche += 1;
    try {
      const u = utenteDa((await chiama('users.info', { user: id })).user);
      utenti.set(id, u);
      return u;
    } catch (e) {
      if (e?.slack === 'user_not_found' || e?.slack === 'user_not_visible') {
        utenti.set(id, null);
        return null;
      }
      throw e;
    }
  };
  const ioUtente = utenti.get(mio);
  const io = { email: ioUtente?.email ?? '', nome: ioUtente?.nome || riga(chi.user, 120) };

  avanzamento({ fatti: 0, totale: 0, fase: 'conversazioni' });
  const tutte = [];
  cursore = '';
  for (let pagina = 0; pagina < MASSIMO_PAGINE_CONVERSAZIONI; pagina += 1) {
    const r = await chiama('users.conversations', { types: 'public_channel,private_channel,mpim,im', exclude_archived: true, limit: 200, cursor: cursore });
    tutte.push(...(Array.isArray(r.channels) ? r.channels : []).filter((c) => typeof c?.id === 'string'));
    cursore = r.response_metadata?.next_cursor ?? '';
    if (!cursore) break;
  }
  // via i messaggi diretti con un bot o con sé stessi: lì non ci sono persone
  const buone = tutte.filter((c) => !c.is_archived && !(c.is_im && (!c.user || c.user === mio || utenti.get(c.user)?.bot)));
  const attivita = (c) => Number(c.latest?.ts ?? 0) * 1000 || Number(c.updated ?? 0) || Number(c.created ?? 0) * 1000;
  const piuAttive = (a, b) => attivita(b) - attivita(a) || Number(b.priority ?? 0) - Number(a.priority ?? 0);
  const dirette = buone.filter((c) => c.is_im || c.is_mpim).sort(piuAttive);
  const canali = buone.filter((c) => !c.is_im && !c.is_mpim).sort(piuAttive);
  // un terzo almeno ai canali, se ci sono; il resto ai messaggi diretti e ai gruppi
  const quotaCanali = Math.min(canali.length, Math.max(massimoConversazioni - dirette.length, Math.floor(massimoConversazioni / 3)));
  const scelte = [...dirette.slice(0, massimoConversazioni - quotaCanali), ...canali.slice(0, quotaCanali)];

  const oldest = ((adesso.getTime() - settimane * 7 * GIORNO) / 1000).toFixed(6);
  const messaggi = [];
  const persone = new Map();
  let thread = 0;
  const quando = (ts) => {
    const n = Number(ts);
    return Number.isFinite(n) && n > 0 ? new Date(Math.round(n * 1000)).toISOString() : null;
  };
  const daPersona = (m) => m.ts && m.user && !m.bot && TIPI_DI_PERSONA.has(m.subtype);
  const aggiungi = (c, m, verso, chiSono) => {
    const ts = quando(m.ts);
    const elenco = chiSono.filter(Boolean).filter((p) => p.nome || p.email);
    if (!ts || elenco.length === 0 || messaggi.length >= MASSIMO_MESSAGGI) return;
    const titolo = c.is_im ? 'Messaggio diretto' : c.is_mpim ? 'Gruppo' : `#${riga(c.name ?? '', 80) || c.id}`;
    messaggi.push({ id: `${c.id}:${m.ts}`, fonte: 'slack', quando: ts, verso, persone: elenco.map((p) => ({ nome: p.nome, email: p.email })), titolo });
    for (const p of elenco) {
      const k = p.email || `nome:${p.nome.toLowerCase()}`;
      if (!persone.has(k)) persone.set(k, { nome: p.nome, email: p.email });
    }
  };
  const altri = async (ids) => {
    const fuori = [];
    for (const id of [...new Set(ids)].filter((x) => x && x !== mio).slice(0, 20)) {
      const u = await utente(id);
      if (u && !u.bot) fuori.push(u);
    }
    return fuori;
  };
  const pagine = async (metodo, parametri) => {
    const voci = [];
    let dopo = '';
    for (let pagina = 0; pagina < 50 && voci.length < MASSIMO_PER_CONVERSAZIONE; pagina += 1) {
      const r = await chiama(metodo, { ...parametri, limit: 200, cursor: dopo });
      voci.push(...(Array.isArray(r.messages) ? r.messages : []).map(soloChiQuando));
      dopo = r.has_more ? r.response_metadata?.next_cursor ?? '' : '';
      if (!dopo) break;
    }
    return voci.slice(0, MASSIMO_PER_CONVERSAZIONE);
  };

  for (let i = 0; i < scelte.length && messaggi.length < MASSIMO_MESSAGGI; i += 1) {
    const c = scelte[i];
    avanzamento({ fatti: i, totale: scelte.length, fase: 'messaggi' });
    let storia;
    try {
      storia = (await pagine('conversations.history', { channel: c.id, oldest })).filter(daPersona);
    } catch (e) {
      // una conversazione che non si può leggere (tolta, o non ci sei più dentro) si salta
      if (['channel_not_found', 'not_in_channel', 'is_archived', 'access_denied'].includes(e?.slack)) continue;
      throw e;
    }
    const lAltro = c.is_im ? await utente(c.user) : null;
    const autoriDelGruppo = c.is_mpim ? storia.map((m) => m.user) : [];
    for (const m of storia) {
      const autore = await utente(m.user);
      if (autore?.bot) continue;
      // nel thread: chi l'ha aperto e chi risponde
      const delThread = [m.user, ...m.chiRisponde];
      if (m.user !== mio) aggiungi(c, m, 'ricevuto', [autore]);
      else if (c.is_im) aggiungi(c, m, 'inviato', [lAltro]);
      else if (m.chiRisponde.some((x) => x !== mio)) aggiungi(c, m, 'inviato', await altri(delThread));
      else if (c.is_mpim) aggiungi(c, m, 'inviato', await altri(autoriDelGruppo));

      // le risposte nei thread dove la persona c'è: chi le scrive, e a chi risponde lei
      const sonoNelThread = m.user === mio || m.chiRisponde.includes(mio);
      if (m.risposte > 0 && sonoNelThread && (!m.thread || m.thread === m.ts) && thread < MASSIMO_THREAD) {
        thread += 1;
        let risposte;
        try {
          risposte = (await pagine('conversations.replies', { channel: c.id, ts: m.ts, oldest })).filter((r) => daPersona(r) && r.ts !== m.ts);
        } catch (e) {
          if (['thread_not_found', 'channel_not_found', 'not_in_channel'].includes(e?.slack)) continue;
          throw e;
        }
        const nelThread = [m.user, ...m.chiRisponde, ...risposte.map((r) => r.user)];
        for (const r of risposte) {
          if (r.subtype === 'thread_broadcast') continue; // è già nella storia del canale
          if (r.user !== mio) {
            const chiScrive = await utente(r.user);
            if (!chiScrive?.bot) aggiungi(c, r, 'ricevuto', [chiScrive]);
          } else aggiungi(c, r, 'inviato', c.is_im ? [lAltro] : await altri(nelThread));
        }
      }
    }
  }
  avanzamento({ fatti: scelte.length, totale: scelte.length, fase: 'fatto' });
  messaggi.sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : 0));
  return { messaggi, persone: [...persone.values()].slice(0, 2000), io };
}

// ----- la strada separata per imparare come scrive la persona ----------------------------------------------------

/**
 * Di un messaggio si tiene il testo SOLO se l'ha scritto la persona stessa (`mio`), come persona e non come bot. Per
 * tutti gli altri `null`: il loro testo non si guarda nemmeno.
 */
function soloSeMio(m, mio) {
  if (!mio || m?.user !== mio || m?.bot_id || !TIPI_DI_PERSONA.has(typeof m?.subtype === 'string' ? m.subtype : undefined)) return null;
  const ts = typeof m.ts === 'string' ? m.ts : '';
  const testo = typeof m.text === 'string' ? m.text.slice(0, 8000) : '';
  return ts && testo.trim() ? { ts, testo } : null;
}

/**
 * Il testo di un messaggio di Slack reso leggibile e senza dati in più: le righe citate (`>`, il testo di un altro)
 * vanno via; le menzioni diventano «@Nome», i canali «#nome», i collegamenti «[link]», gli indirizzi email «[email]»,
 * il codice, anche in linea, «[codice]» (può contenere chiavi). A capo tenuti (al massimo uno vuoto), il resto
 * compresso; poi accorciato a `caratteri` con «…».
 */
export function testoSlackPulito(testo, nomi = new Map(), caratteri = 400) {
  let t = String(testo ?? '').replace(/\r\n?/g, '\n');
  // una citazione in Slack è una riga che comincia con «>», che l'API scrive «&gt;»
  t = t.split('\n').filter((r) => !/^\s*(&gt;|>)/.test(r)).join('\n');
  t = t.replace(/```[\s\S]*?```/g, ' [codice] ').replace(/`[^`\n]+`/g, '[codice]');
  t = t.replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => (nomi.get(id) ? `@${nomi.get(id)}` : '@qualcuno'));
  t = t.replace(/<#[A-Z0-9]+\|([^>]*)>/g, (_, nome) => `#${nome}`).replace(/<#[A-Z0-9]+>/g, '#canale');
  t = t.replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, '@$1').replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g, (_, nome) => (nome ? nome : '@gruppo'));
  t = t.replace(/<mailto:[^>]*>/gi, '[email]').replace(/<[a-z][a-z0-9+.-]*:[^>]*>/gi, '[link]');
  t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  t = t.replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, '[link]').replace(/[^\s<>@,;:"()[\]]+@[^\s<>@,;:"()[\]]+\.[a-z]{2,}/gi, '[email]');
  // eslint-disable-next-line no-control-regex
  t = t.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f\u2028\u2029]/g, ' ').split('\n').map((r) => r.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const lettere = Array.from(t);
  return lettere.length > caratteri ? `${lettere.slice(0, caratteri - 1).join('').trimEnd()}…` : t;
}

/**
 * La strada SEPARATA, solo per `node jarvis.mjs stile campioni` (l'assistente impara come scrive la persona, e solo se
 * lei lo ha acceso in «Come scrivo»): il testo dei soli messaggi scritti dalla persona stessa negli ultimi `giorni`,
 * gli ultimi `massimo`, ognuno accorciato a `caratteri`. Il testo dei messaggi degli altri si scarta appena arriva,
 * come in `leggiSlack`: non si guarda. Stessi metodi di sola lettura di sempre (`METODI_PERMESSI`). Niente si salva:
 * il testo esiste solo nel valore restituito.
 * Si leggono le `massimoConversazioni` conversazioni più attive (messaggi diretti, gruppi e canali, non quelle con sé
 * stessi) e, dove la persona risponde in un thread, al massimo 10 thread.
 * @returns {Promise<{ messaggi: { quando: string, dove: string, testo: string }[] }>} dal più recente
 */
export async function mieiMessaggiSlack({ token, massimo = 40, giorni = 30, caratteri = 400, adesso = new Date(), fetch = globalThis.fetch, base = BASE, aspetta = pausa, massimoConversazioni = 20 } = {}) {
  if (!Number.isInteger(massimo) || massimo < 1 || massimo > 100) throw new ErroreJarvis('I messaggi da leggere vanno da 1 a 100.');
  if (!Number.isInteger(giorni) || giorni < 1 || giorni > 90) throw new ErroreJarvis('I giorni da leggere vanno da 1 a 90.');
  if (!Number.isInteger(caratteri) || caratteri < 50 || caratteri > 2000) throw new ErroreJarvis('I caratteri per messaggio vanno da 50 a 2000.');
  if (!Number.isInteger(massimoConversazioni) || massimoConversazioni < 1 || massimoConversazioni > 100) throw new ErroreJarvis('Le conversazioni da leggere vanno da 1 a 100.');
  const chiama = (metodo, parametri) => chiamaSlack(metodo, parametri, { token, fetch, base, aspetta });
  const mio = (await chiama('auth.test')).user_id;
  if (typeof mio !== 'string' || !mio) throw new ErroreJarvis('Slack non dice chi sei: scollega e ricollega Slack.');

  // i nomi servono solo per dire a chi è andato un messaggio diretto e per le menzioni: si chiedono uno per uno
  const nomi = new Map();
  let ricerche = 0;
  const nomeDi = async (id) => {
    if (!id) return '';
    if (nomi.has(id)) return nomi.get(id);
    if (ricerche >= 40) return '';
    ricerche += 1;
    let nome = '';
    try {
      const u = (await chiama('users.info', { user: id })).user;
      nome = riga(u?.profile?.real_name || u?.real_name || u?.profile?.display_name || u?.name || '', 80);
    } catch (e) {
      if (e?.slack !== 'user_not_found' && e?.slack !== 'user_not_visible') throw e;
    }
    nomi.set(id, nome);
    return nome;
  };

  const tutte = [];
  let cursore = '';
  for (let pagina = 0; pagina < 5; pagina += 1) {
    const r = await chiama('users.conversations', { types: 'public_channel,private_channel,mpim,im', exclude_archived: true, limit: 200, cursor: cursore });
    tutte.push(...(Array.isArray(r.channels) ? r.channels : []).filter((c) => typeof c?.id === 'string' && !c.is_archived && !(c.is_im && (!c.user || c.user === mio))));
    cursore = r.response_metadata?.next_cursor ?? '';
    if (!cursore) break;
  }
  const attivita = (c) => Number(c.latest?.ts ?? 0) * 1000 || Number(c.updated ?? 0) || Number(c.created ?? 0) * 1000;
  const scelte = tutte.sort((a, b) => attivita(b) - attivita(a) || Number(b.priority ?? 0) - Number(a.priority ?? 0)).slice(0, massimoConversazioni);

  const oldest = ((adesso.getTime() - giorni * GIORNO) / 1000).toFixed(6);
  const trovati = new Map(); // `canale:ts` → { ts, testo, c, nelThread }
  let thread = 0;
  const tieni = (c, m, nelThread) => {
    const k = `${c.id}:${m.ts}`;
    if (!trovati.has(k)) trovati.set(k, { ...m, c, nelThread });
  };
  for (const c of scelte) {
    let storia;
    try {
      storia = (await chiama('conversations.history', { channel: c.id, oldest, limit: 200 })).messages;
    } catch (e) {
      if (['channel_not_found', 'not_in_channel', 'is_archived', 'access_denied'].includes(e?.slack)) continue;
      throw e;
    }
    for (const m of Array.isArray(storia) ? storia : []) {
      const mioQui = soloSeMio(m, mio);
      if (mioQui) tieni(c, mioQui, false);
      // un thread dove la persona ha risposto: le sue risposte, e solo quelle
      const risponde = Array.isArray(m?.reply_users) && m.reply_users.includes(mio) && Number.isInteger(m?.reply_count) && m.reply_count > 0;
      if (risponde && typeof m.ts === 'string' && thread < 10) {
        thread += 1;
        let risposte;
        try {
          risposte = (await chiama('conversations.replies', { channel: c.id, ts: m.ts, oldest, limit: 200 })).messages;
        } catch (e) {
          if (['thread_not_found', 'channel_not_found', 'not_in_channel'].includes(e?.slack)) continue;
          throw e;
        }
        for (const r of Array.isArray(risposte) ? risposte : []) {
          const mia = r?.ts !== m.ts ? soloSeMio(r, mio) : null;
          if (mia) tieni(c, mia, true);
        }
      }
    }
  }

  const ultimi = [...trovati.values()].sort((a, b) => Number(b.ts) - Number(a.ts)).slice(0, massimo);
  const messaggi = [];
  for (const m of ultimi) {
    for (const id of new Set([...m.testo.matchAll(/<@([A-Z0-9]+)/g)].map((x) => x[1]))) await nomeDi(id);
    const c = m.c;
    let dove;
    if (c.is_im) {
      const nome = await nomeDi(c.user);
      dove = nome ? `messaggio diretto a ${nome}` : 'messaggio diretto';
    } else if (c.is_mpim) {
      dove = 'in un gruppo';
    } else {
      dove = `in #${riga(c.name ?? '', 80) || 'canale'}`;
    }
    const quando = new Date(Math.round(Number(m.ts) * 1000));
    const testo = testoSlackPulito(m.testo, nomi, caratteri);
    if (testo && !Number.isNaN(quando.getTime())) messaggi.push({ quando: quando.toISOString(), dove: m.nelThread ? `${dove}, in un thread` : dove, testo });
  }
  return { messaggi };
}
