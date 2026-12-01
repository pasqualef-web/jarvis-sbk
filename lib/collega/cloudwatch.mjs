// Gli allarmi di CloudWatch (AWS) della persona, letti con le chiavi di accesso di un utente IAM di sola lettura.
//
// La persona crea in AWS un utente con la policy gestita `CloudWatchReadOnlyAccess` (solo letture) e gli crea una
// chiave di accesso: un ID (comincia con AKIA) e una chiave segreta. Con quelle qui si chiamano SOLO due azioni di
// lettura, di un elenco chiuso (`AZIONI_PERMESSE`): `sts:GetCallerIdentity` (chi sono: l'account e l'utente; non chiede
// permessi) e `cloudwatch:DescribeAlarms` (gli allarmi e il loro stato). Un'azione fuori elenco non parte.
//
// Le richieste si firmano con AWS Signature Version 4, scritta qui con `node:crypto` (niente SDK): `firmaSigV4`.
// - STS si chiama con l'API Query: una GET con `Action=GetCallerIdentity`. La documentazione dice che risponde in XML;
//   `chiediJson` chiede JSON. Se arriva JSON se ne leggono l'account e l'utente; se arriva XML con un 2xx, AWS ha
//   comunque accettato le chiavi, e la prova va avanti senza il nome (`chi` dice solo la regione).
// - CloudWatch si chiama con il protocollo AWS JSON 1.0 (la documentazione di DescribeAlarms è in JSON, e CloudWatch lo
//   accetta in tutte le regioni): un POST a «/» con `X-Amz-Target: GraniteServiceVersion20100801.DescribeAlarms`. È un
//   POST perché il protocollo è fatto così, ma l'azione legge e basta.
// La rete passa solo da `chiediJson` di web.mjs: https, mai verso la rete interna, un tempo massimo.
//
// La chiave segreta non viaggia mai: serve solo a calcolare la firma. Né lei né l'ID finiscono in un errore o nel
// riassunto.

import crypto from 'node:crypto';
import { ErroreJarvis } from '../errori.mjs';
import { chiediJson, CODICI, erroreDiRete } from './web.mjs';

/** Ogni quanti minuti al massimo si rileggono gli allarmi: abbastanza spesso per vederli, con poche chiamate (2-10 a lettura). */
export const MINIMO_MINUTI = 15;

/** I soli computer a cui si parla: STS e CloudWatch della regione scelta. */
export const HOST_PERMESSI = Object.freeze(['sts.{regione}.amazonaws.com', 'monitoring.{regione}.amazonaws.com']);

/** Le sole azioni che si possono chiamare: tutte di lettura. */
export const AZIONI_PERMESSE = Object.freeze(['sts:GetCallerIdentity', 'cloudwatch:DescribeAlarms']);

/** La policy gestita da AWS da dare all'utente: solo letture di CloudWatch. */
export const POLICY_CONSIGLIATA = 'CloudWatchReadOnlyAccess';

const SERVIZI = Object.freeze({
  // API Query: GET con Action e Version
  sts: { host: 'sts', firma: 'sts', versione: '2011-06-15' },
  // AWS JSON 1.0: POST a «/» con il nome dell'azione in X-Amz-Target
  cloudwatch: { host: 'monitoring', firma: 'monitoring', bersaglio: 'GraniteServiceVersion20100801' },
});
const PERMESSE = new Set(AZIONI_PERMESSE);
const ALGORITMO = 'AWS4-HMAC-SHA256';
const MASSIMO_VOCI = 20;
const PAGINE_ALLARMI = 5;
const PAGINE_CONTEGGI = 5;
const PER_PAGINA = 100;
const STATI = Object.freeze({ ALARM: 'allarme', OK: 'ok', INSUFFICIENT_DATA: 'datiInsufficienti' });

const NON_RISPONDE = 'AWS non risponde: controlla la connessione a internet e la regione, poi riprova.';
const RALLENTA = 'AWS chiede di rallentare: riprova fra qualche minuto.';
const PERMESSO = `Le chiavi funzionano, ma all'utente manca il permesso di leggere gli allarmi («cloudwatch:DescribeAlarms»): in AWS, nella pagina dell'utente in «IAM», aggiungi la policy «${POLICY_CONSIGLIATA}» con «Add permissions» → «Attach policies directly».`;

// ----- testi e numeri puliti -------------------------------------------------------------------------------------

/** Una riga di testo sicura: senza caratteri di controllo (anche quelli che girano il verso del testo), accorciata. */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

/** Un istante di AWS (secondi dal 1970 nel JSON, o una data ISO) in ISO; `null` se non si legge. */
function istante(valore) {
  let ms = null;
  if (typeof valore === 'number' && Number.isFinite(valore)) ms = valore > 1e11 ? valore : valore * 1000;
  else if (typeof valore === 'string' && valore.trim()) ms = /^\d+(\.\d+)?(e\d+)?$/i.test(valore.trim()) ? Number(valore) * 1000 : Date.parse(valore);
  if (!Number.isFinite(ms) || ms < Date.UTC(2000, 0, 1) || ms > Date.UTC(2200, 0, 1)) return null;
  return new Date(Math.round(ms)).toISOString();
}

// ----- la firma (AWS Signature Version 4) ------------------------------------------------------------------------

const sha256 = (dati) => crypto.createHash('sha256').update(dati, 'utf8').digest('hex');
const hmac = (chiave, dati) => crypto.createHmac('sha256', chiave).update(dati, 'utf8').digest();

/** La codifica di AWS (RFC 3986): restano solo A-Z a-z 0-9 - _ . ~, il resto diventa %XY in maiuscolo. */
export function codificaAws(testo) {
  return encodeURIComponent(String(testo)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** `20150830T123600Z`: la data e l'ora della firma, in UTC. */
function dataAws(quando) {
  return quando.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

/**
 * La chiave con cui si firma, derivata dalla chiave segreta: HMAC-SHA256 a catena di giorno, regione, servizio e
 * «aws4_request». Vale solo quel giorno, per quella regione e quel servizio.
 * @param {string} chiaveSegreta
 * @param {string} giorno `AAAAMMGG`
 * @param {string} regione per esempio `eu-west-1`
 * @param {string} servizio il nome di firma: `sts`, `monitoring`, `iam`…
 * @returns {Buffer}
 */
export function chiaveDiFirma(chiaveSegreta, giorno, regione, servizio) {
  const kGiorno = hmac(`AWS4${chiaveSegreta}`, giorno);
  const kRegione = hmac(kGiorno, regione);
  const kServizio = hmac(kRegione, servizio);
  return hmac(kServizio, 'aws4_request');
}

/**
 * Firma una richiesta con AWS Signature Version 4 e restituisce le intestazioni da aggiungere (`authorization`,
 * `x-amz-date`), più i passi intermedi (per le prove). Si firmano `host`, `x-amz-date` e le `intestazioni` date.
 * Senza token di sessione: le chiavi sono quelle fisse di un utente IAM.
 * @param {object} cosa
 * @param {string} [cosa.metodo] di base GET
 * @param {string} cosa.url l'indirizzo intero, con la query
 * @param {Record<string, string>} [cosa.intestazioni] altre intestazioni da firmare
 * @param {string} [cosa.corpo] il corpo (vuoto per una GET)
 * @param {string} cosa.idChiave
 * @param {string} cosa.chiaveSegreta
 * @param {string} cosa.regione
 * @param {string} cosa.servizio il nome di firma del servizio
 * @param {Date} [cosa.quando] l'ora della firma: AWS rifiuta una firma di più di 5 minuti fa
 * @returns {{ authorization: string, 'x-amz-date': string, richiestaCanonica: string, daFirmare: string, firma: string }}
 */
export function firmaSigV4({ metodo = 'GET', url, intestazioni = {}, corpo = '', idChiave, chiaveSegreta, regione, servizio, quando = new Date() }) {
  const u = new URL(url);
  const data = dataAws(quando);
  const giorno = data.slice(0, 8);
  const testa = {};
  for (const [nome, valore] of Object.entries(intestazioni)) testa[nome.toLowerCase().trim()] = String(valore).trim().replace(/\s+/g, ' ');
  testa.host = u.host;
  testa['x-amz-date'] = data;
  const nomi = Object.keys(testa).sort();
  const canoniche = nomi.map((n) => `${n}:${testa[n]}\n`).join('');
  const firmate = nomi.join(';');
  // il percorso: ogni pezzo codificato (qui si usa solo «/», quello dell'API Query)
  const percorso = u.pathname.split('/').map((pezzo) => codificaAws(decodeURIComponent(pezzo))).join('/') || '/';
  const coppie = [...u.searchParams].map(([k, v]) => [codificaAws(k), codificaAws(v)]);
  coppie.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const query = coppie.map(([k, v]) => `${k}=${v}`).join('&');
  const richiestaCanonica = [metodo.toUpperCase(), percorso, query, canoniche, firmate, sha256(corpo)].join('\n');
  const ambito = `${giorno}/${regione}/${servizio}/aws4_request`;
  const daFirmare = [ALGORITMO, data, ambito, sha256(richiestaCanonica)].join('\n');
  const firma = crypto.createHmac('sha256', chiaveDiFirma(chiaveSegreta, giorno, regione, servizio)).update(daFirmare, 'utf8').digest('hex');
  return {
    authorization: `${ALGORITMO} Credential=${idChiave}/${ambito}, SignedHeaders=${firmate}, Signature=${firma}`,
    'x-amz-date': data,
    richiestaCanonica,
    daFirmare,
    firma,
  };
}

// ----- le credenziali --------------------------------------------------------------------------------------------

const REGIONE = /^[a-z]{2,4}(-[a-z]+)+-\d{1,2}$/;

/**
 * Le credenziali pulite dai campi incollati dalla persona: `idChiave` (l'«Access key ID», AKIA e 16 lettere o cifre),
 * `chiaveSegreta` (la «Secret access key», 40 caratteri) e `regione` (per esempio `eu-west-1`; va bene anche scritta
 * come la mostra la console, «Europe (Ireland) eu-west-1»). Se manca qualcosa o non ha la forma giusta, un
 * ErroreJarvis (http 400) che dice cosa fare, senza mai la chiave dentro.
 * @param {{ idChiave?: string, chiaveSegreta?: string, regione?: string }} campi
 * @returns {{ idChiave: string, chiaveSegreta: string, regione: string }}
 */
export function credenzialiCloudwatch(campi) {
  const c = campi && typeof campi === 'object' ? campi : {};
  const id = typeof c.idChiave === 'string' ? c.idChiave.trim() : '';
  const segreta = typeof c.chiaveSegreta === 'string' ? c.chiaveSegreta.trim() : '';
  const testoRegione = typeof c.regione === 'string' ? c.regione.trim().toLowerCase() : '';
  const mancano = [!id && 'l\'ID della chiave di accesso («Access key ID»)', !segreta && 'la chiave segreta («Secret access key»)', !testoRegione && 'la regione (per esempio eu-west-1)'].filter(Boolean);
  if (mancano.length) throw new ErroreJarvis(`Per collegare CloudWatch ${mancano.length > 1 ? 'mancano' : 'manca'} ${mancano.join(', ').replace(/, ([^,]*)$/, ' e $1')}.`, { http: 400 });
  if (/^ASIA/.test(id)) throw new ErroreJarvis('Questa è una chiave temporanea (comincia con ASIA): serve la chiave di accesso fissa di un utente IAM, che comincia con AKIA.', { http: 400 });
  if (/^AKIA/.test(segreta) || (/^[A-Za-z0-9/+]{40}$/.test(id) && !/^AKIA/.test(id))) throw new ErroreJarvis('Sembra che l\'ID e la chiave segreta siano scambiati: l\'ID della chiave di accesso comincia con AKIA, la chiave segreta è lunga 40 caratteri.', { http: 400 });
  if (!/^AKIA[A-Z0-9]{16}$/.test(id)) throw new ErroreJarvis('L\'ID della chiave di accesso non ha la forma giusta: comincia con AKIA ed è lungo 20 caratteri, lettere maiuscole e cifre, senza spazi.', { http: 400 });
  if (!/^[A-Za-z0-9/+]{40}$/.test(segreta)) throw new ErroreJarvis('La chiave segreta non ha la forma giusta: è lunga 40 caratteri (lettere, cifre, / e +), senza spazi. Si vede una volta sola, quando si crea la chiave: se non l\'hai salvata, creane una nuova.', { http: 400 });
  // la regione: anche scritta come nella console, «Europe (Ireland) eu-west-1»
  const trovata = /(?:^|[\s(])([a-z]{2,4}(?:-[a-z]+)+-\d{1,2})(?=$|[\s)])/.exec(testoRegione)?.[1] ?? '';
  if (!REGIONE.test(trovata)) throw new ErroreJarvis('La regione non ha la forma giusta: si scrive come eu-west-1 o us-east-1 (la vedi in alto a destra nella console di AWS).', { http: 400 });
  if (/^(cn-|eusc-)|-iso/.test(trovata)) throw new ErroreJarvis('Le regioni della Cina, del cloud sovrano europeo e quelle isolate hanno indirizzi a parte: qui si collegano solo le regioni normali di AWS.', { http: 400 });
  return { idChiave: id, chiaveSegreta: segreta, regione: trovata };
}

// ----- le chiamate -----------------------------------------------------------------------------------------------

/**
 * Il codice d'errore di AWS, solo lettere: dall'intestazione `x-amzn-query-error` («AccessDenied;Sender», la mandano i
 * servizi JSON nati dall'API Query), dal `__type` del JSON 1.0 («…#AccessDeniedException») o da `Error.Code`.
 */
function codiceAws(json, intestazione) {
  const daTesta = typeof intestazione === 'string' ? intestazione.split(';')[0] : '';
  const grezzo = daTesta || (json?.__type ?? json?.code ?? json?.Error?.Code ?? json?.ErrorResponse?.Error?.Code ?? '');
  return typeof grezzo === 'string' ? grezzo.split('#').pop().split(':')[0].replace(/[^A-Za-z.]/g, '').slice(0, 60) : '';
}

function messaggioAws(json) {
  const m = json?.message ?? json?.Message ?? json?.Error?.Message ?? json?.ErrorResponse?.Error?.Message ?? '';
  return typeof m === 'string' ? m : '';
}

function erroreAws(stato, json, intestazione) {
  const codice = codiceAws(json, intestazione);
  const testo = messaggioAws(json);
  let messaggio;
  let http = 400;
  if (['InvalidClientTokenId', 'UnrecognizedClientException', 'InvalidAccessKeyId'].includes(codice)) {
    messaggio = 'AWS non riconosce questa chiave di accesso: ricopia l\'ID (comincia con AKIA) e controlla in «IAM» → «Users» → «Security credentials» che la chiave sia «Active». Se la regione è una di quelle da attivare, controlla che sia attiva per il tuo account.';
  } else if (['SignatureDoesNotMatch', 'IncompleteSignature', 'InvalidSignatureException'].includes(codice)) {
    messaggio = /expired|time|skew/i.test(testo)
      ? 'AWS rifiuta la firma perché l\'orologio di questo computer non è giusto: controlla la data e l\'ora (impostale in automatico) e riprova.'
      : 'AWS non accetta la chiave segreta: non corrisponde all\'ID. Ricopiala tutta, senza spazi; se non l\'hai salvata quando hai creato la chiave, crea una chiave nuova.';
  } else if (['RequestExpired', 'RequestTimeTooSkewed'].includes(codice)) {
    messaggio = 'AWS rifiuta la richiesta perché l\'orologio di questo computer non è giusto: controlla la data e l\'ora (impostale in automatico) e riprova.';
  } else if (['AccessDenied', 'AccessDeniedException', 'UnauthorizedOperation', 'AuthorizationError'].includes(codice)) {
    messaggio = PERMESSO;
  } else if (['ExpiredToken', 'ExpiredTokenException'].includes(codice)) {
    messaggio = 'La chiave di AWS è scaduta: crea una chiave di accesso nuova per l\'utente e incollala qui.';
  } else if (['OptInRequired', 'AuthFailure'].includes(codice)) {
    messaggio = 'Questa regione non è attiva per il tuo account AWS: scegli la regione dove hai i tuoi allarmi (per esempio eu-west-1).';
  } else if (['Throttling', 'ThrottlingException', 'RequestLimitExceeded', 'TooManyRequestsException'].includes(codice) || stato === 429) {
    messaggio = RALLENTA;
    http = 429;
  } else if (stato === 403 || stato === 401) {
    messaggio = 'AWS non accetta queste chiavi: ricopia l\'ID e la chiave segreta, controlla che la chiave sia «Active» e che data e ora di questo computer siano giuste.';
  } else if (stato === 400 && !codice) {
    messaggio = 'AWS ha rifiutato la richiesta: ricopia l\'ID e la chiave segreta e controlla che data e ora di questo computer siano giuste.';
  } else if (stato >= 500) {
    messaggio = `AWS ha un problema in questo momento (codice ${stato}): riprova più tardi.`;
    http = 502;
  } else {
    messaggio = `AWS ha risposto con un errore («${codice || `codice ${stato}`}»).`;
    http = 502;
  }
  const errore = new ErroreJarvis(messaggio, { http });
  errore.aws = codice;
  return errore;
}

function erroreRete(e) {
  if (e?.code === CODICI.interno) return new ErroreJarvis('L\'indirizzo di AWS porta a questo computer o alla rete interna, non a internet: non ci si collega. Controlla la rete o il DNS di questo computer.', { http: 400 });
  if (e?.code === CODICI.tempo) return new ErroreJarvis('AWS non ha risposto in tempo: riprova fra qualche minuto.', { http: 504 });
  if (e?.code === CODICI.json) return new ErroreJarvis('AWS ha risposto in un formato che non capisco: riprova più tardi.', { http: 502 });
  if (e?.code === CODICI.grande) return new ErroreJarvis('AWS ha mandato una risposta troppo grande: non la leggo.', { http: 502 });
  if (e?.code === CODICI.rimando) return new ErroreJarvis('AWS ha risposto rimandando a un\'altra pagina: controlla la regione.', { http: 502 });
  return new ErroreJarvis(NON_RISPONDE, { http: 502 });
}

/** Vero se l'errore è quello di una risposta riuscita (2xx) ma non in JSON: per STS, che risponde in XML. */
const rispostaXml = (e) => e?.aws === 'risposta-non-json';

/**
 * Una chiamata ad AWS, firmata, solo per le azioni di `AZIONI_PERMESSE`:
 * - STS: GET dell'API Query, con `Action`, `Version` e i parametri; restituisce il «…Result» del JSON;
 * - CloudWatch: POST del protocollo JSON 1.0 a «/», con i parametri nel corpo; restituisce il JSON.
 */
async function chiamaAws({ servizio, azione, parametri = {}, credenziali, fetch, risolvi, tempoMs }) {
  if (!PERMESSE.has(`${servizio}:${azione}`)) throw new ErroreJarvis(`L'azione di AWS «${riga(String(servizio), 20)}:${riga(String(azione), 40)}» non è permessa: da AWS si legge soltanto.`, { http: 400 });
  const { idChiave, chiaveSegreta, regione } = credenzialiCloudwatch(credenziali);
  const s = SERVIZI[servizio];
  const url = new URL(`https://${s.host}.${regione}.amazonaws.com/`);
  let metodo = 'GET';
  let corpo = '';
  let firmate = {};
  if (s.versione) {
    url.searchParams.set('Action', azione);
    url.searchParams.set('Version', s.versione);
    for (const [k, v] of Object.entries(parametri)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  } else {
    metodo = 'POST';
    corpo = JSON.stringify(Object.fromEntries(Object.entries(parametri).filter(([, v]) => v !== undefined && v !== null && v !== '')));
    firmate = { 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': `${s.bersaglio}.${azione}` };
  }
  const firma = firmaSigV4({ metodo, url: url.href, intestazioni: firmate, corpo, idChiave, chiaveSegreta, regione, servizio: s.firma, quando: new Date() });
  let risposta;
  try {
    risposta = await chiediJson({
      url: url.href,
      metodo,
      intestazioni: { ...firmate, authorization: firma.authorization, 'x-amz-date': firma['x-amz-date'] },
      corpo: metodo === 'POST' ? corpo : null,
      fetch,
      risolvi,
      tempoMs,
    });
  } catch (e) {
    // STS risponde in XML (lo dice la documentazione): con un 2xx le chiavi sono buone, ma il corpo non si legge
    if (e?.code === CODICI.json && servizio === 'sts') throw Object.assign(new ErroreJarvis('AWS ha risposto in XML.', { http: 502 }), { aws: 'risposta-non-json' });
    if (erroreDiRete(e)) throw erroreRete(e);
    throw e;
  }
  if (risposta.stato !== 200) throw erroreAws(risposta.stato, risposta.json, risposta.intestazione('x-amzn-query-error'));
  const risultato = s.versione ? risposta.json?.[`${azione}Response`]?.[`${azione}Result`] : risposta.json;
  if (!risultato || typeof risultato !== 'object' || Array.isArray(risultato)) throw new ErroreJarvis('AWS ha risposto in un formato che non capisco: riprova più tardi.', { http: 502 });
  return risultato;
}

// ----- prova e lettura -------------------------------------------------------------------------------------------

/** Il nome dell'utente IAM (o del ruolo) dall'ARN: `arn:aws:iam::123456789012:user/squadra/lettore` → `lettore`. */
function nomeDaArn(arn) {
  if (typeof arn !== 'string') return '';
  const risorsa = arn.split(':').slice(5).join(':');
  const pezzi = risorsa.split('/').filter(Boolean);
  if (pezzi[0] === 'assumed-role') return riga(pezzi[1] ?? '', 64);
  return riga(pezzi[pezzi.length - 1] ?? '', 64);
}

/**
 * Prova il collegamento: prima `cloudwatch:DescribeAlarms` con un solo allarme (le chiavi e il permesso di leggere gli
 * allarmi; CloudWatch risponde in JSON, con un codice d'errore preciso), poi `sts:GetCallerIdentity` (chi è: l'account
 * e l'utente). Se non va, un ErroreJarvis con una frase che dice cosa fare (chiave sbagliata, chiave segreta sbagliata,
 * orologio, permesso, regione, AWS che non risponde), mai con le chiavi dentro. `fetch` e `risolvi` servono solo alle
 * prove.
 * @returns {Promise<{ chi: string }>} per esempio «utente lettore-allarmi, account 123456789012 (eu-west-1)»
 */
export async function provaCloudwatch({ credenziali, fetch, risolvi, tempoMs } = {}) {
  const c = credenzialiCloudwatch(credenziali);
  await chiamaAws({ servizio: 'cloudwatch', azione: 'DescribeAlarms', parametri: { MaxRecords: 1 }, credenziali: c, fetch, risolvi, tempoMs });
  let io = {};
  try {
    io = await chiamaAws({ servizio: 'sts', azione: 'GetCallerIdentity', credenziali: c, fetch, risolvi, tempoMs });
  } catch (e) {
    // le chiavi vanno (2xx), ma la risposta è in XML: si va avanti senza il nome dell'utente
    if (!rispostaXml(e)) throw e;
  }
  const account = typeof io.Account === 'string' && /^\d{12}$/.test(io.Account) ? io.Account : '';
  const nome = nomeDaArn(io.Arn);
  const chi = [nome && `utente ${nome}`, account && `account ${account}`].filter(Boolean).join(', ');
  return { chi: `${chi || 'AWS'} (${c.regione})` };
}

function allarmeDa(a, tipo) {
  const metrica = tipo === 'metrica'
    ? riga([a?.Namespace, a?.MetricName].filter((x) => typeof x === 'string' && x).join(' '), 120)
    : '';
  return {
    nome: riga(a?.AlarmName, 120) || 'Senza nome',
    tipo,
    stato: typeof a?.StateValue === 'string' && Object.hasOwn(STATI, a.StateValue) ? a.StateValue : '',
    dal: istante(a?.StateUpdatedTimestamp),
    motivo: riga(a?.StateReason, 200),
    metrica,
  };
}

const elenco = (v) => (Array.isArray(v) ? v : []);

/**
 * Legge gli allarmi di CloudWatch della regione, in sola lettura (`DescribeAlarms`, allarmi su metriche, composti e su
 * log): prima quelli in stato ALARM, poi quanti allarmi ci sono in ogni stato. Due passi (`avanzamento` dice a che punto
 * è: «allarmi», poi «conteggi»).
 *
 * Il riassunto, piccolo e senza segreti:
 * - `regione`: la regione letta (`eu-west-1`);
 * - `inAllarme`: quanti allarmi sono in stato ALARM (contati fino a 500);
 * - `allarmi`: al massimo 20, i più recenti prima, ognuno `{ nome, tipo: 'metrica'|'composto'|'log', stato: 'ALARM',
 *   dal, motivo, metrica }` (`dal`: da quando è in quello stato, ISO o `null`; `motivo`: il «StateReason» di AWS, al
 *   massimo 200 caratteri; `metrica`: «AWS/EC2 CPUUtilization», vuota se l'allarme non è su una metrica);
 * - `conteggi`: `{ allarme, ok, datiInsufficienti, tutti }`, quanti allarmi in ogni stato (fino a 500);
 * - `completo`: falso se gli allarmi erano più di quelli letti (i numeri sono «almeno»);
 * - `letto`: quando (ISO).
 * @returns {Promise<{ riassunto: { regione: string, inAllarme: number, allarmi: object[], conteggi: { allarme: number, ok: number, datiInsufficienti: number, tutti: number }, completo: boolean, letto: string } }>}
 */
export async function leggiCloudwatch({ credenziali, adesso = new Date(), fetch, risolvi, tempoMs, avanzamento = () => {} } = {}) {
  const c = credenzialiCloudwatch(credenziali);
  // senza AlarmTypes AWS dà solo gli allarmi su metriche
  const tipi = { AlarmTypes: ['MetricAlarm', 'CompositeAlarm', 'LogAlarm'] };
  const pagine = async (parametri, massimo) => {
    const voci = [];
    let dopo = '';
    let finito = false;
    for (let pagina = 0; pagina < massimo; pagina += 1) {
      const r = await chiamaAws({ servizio: 'cloudwatch', azione: 'DescribeAlarms', parametri: { ...tipi, ...parametri, MaxRecords: PER_PAGINA, NextToken: dopo }, credenziali: c, fetch, risolvi, tempoMs });
      voci.push(
        ...elenco(r.MetricAlarms).map((a) => allarmeDa(a, 'metrica')),
        ...elenco(r.CompositeAlarms).map((a) => allarmeDa(a, 'composto')),
        ...elenco(r.LogAlarms).map((a) => allarmeDa(a, 'log')),
      );
      dopo = typeof r.NextToken === 'string' && r.NextToken.length <= 4096 ? r.NextToken : '';
      if (!dopo) {
        finito = true;
        break;
      }
    }
    return { voci, finito };
  };

  avanzamento({ fatti: 0, totale: 2, fase: 'allarmi' });
  const inAllarme = await pagine({ StateValue: 'ALARM' }, PAGINE_ALLARMI);
  avanzamento({ fatti: 1, totale: 2, fase: 'conteggi' });
  const tutti = await pagine({}, PAGINE_CONTEGGI);
  avanzamento({ fatti: 2, totale: 2, fase: 'fatto' });

  const conteggi = { allarme: 0, ok: 0, datiInsufficienti: 0, tutti: tutti.voci.length };
  for (const a of tutti.voci) if (STATI[a.stato]) conteggi[STATI[a.stato]] += 1;
  const allarmi = inAllarme.voci
    .filter((a) => a.stato === 'ALARM')
    .sort((x, y) => (y.dal ?? '').localeCompare(x.dal ?? '') || x.nome.localeCompare(y.nome))
    .slice(0, MASSIMO_VOCI);
  return {
    riassunto: {
      regione: c.regione,
      inAllarme: inAllarme.voci.filter((a) => a.stato === 'ALARM').length,
      allarmi,
      conteggi,
      completo: inAllarme.finito && tutti.finito,
      letto: adesso.toISOString(),
    },
  };
}
