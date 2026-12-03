// I segreti in un testo che arriva da fuori (un md importato, un fatto mandato dalla porta MCP): prima di salvare
// qualunque cosa, il pannello toglie quello che ha la forma di una chiave o di una password e mette al suo posto un
// segno (`SEGNO`), contando quanti ne ha tolti. Il valore tolto non va da nessuna parte: non nel risultato, non in un
// errore, non nel registro.
//
// Cosa si riconosce:
// - i formati noti dei token (Anthropic, OpenAI, GitHub, GitLab, Slack, AWS, Google, PostHog, Sentry, Shopify, npm,
//   PyPI, Hugging Face, Stripe, i JWT, le intestazioni `Bearer …` e `Basic …`);
// - i blocchi `-----BEGIN … KEY-----` fino al loro `-----END … KEY-----` (o fino in fondo, se la fine manca);
// - le assegnazioni a un nome che dice «segreto» (PASSWORD, TOKEN, SECRET, API_KEY, ACCESS_KEY, PRIVATE_KEY,
//   CLIENT_SECRET, AUTH, CREDENTIAL…) con un valore vero: `NOME=valore` (anche con `export`, le virgolette e le barre
//   rovesciate davanti ai trattini bassi che mettono certi editor), `nome: valore` a fine riga, `"nome": "valore"`;
// - utente e password dentro un indirizzo (`https://utente:password@host`: si toglie solo `utente:password`);
// - un nome segreto fra backtick seguito dal valore fra backtick, anche a metà riga (`` `DB_PASSWORD`: `…` (nota) ``);
// - le tabelle markdown: la colonna che si chiama «password», «token»… e la riga che comincia con un nome segreto;
// - la prosa «la password del server è X», solo se X ha la forma di una credenziale (almeno 6 caratteri, con una
//   cifra o un simbolo: «la password è quella di sempre» resta);
// - i webhook di Slack (`hooks.slack.com/services/…`) e le chiavi di Mailgun (`key-` e 32 esadecimali); `Bearer` anche
//   con un token senza cifre (da 20 caratteri, con maiuscole e minuscole o un simbolo); `pw` e `psw` come ultima parola
//   di un nome (`DB_PW=`, `psw:`); la password di un indirizzo fino all'ultima `@`, anche con `/` o `@` dentro;
// - le sequenze casuali senza nome: da 32 caratteri in su (anche l'`AccountKey` di Azure, 88) con almeno 3 maiuscole, 3 minuscole e 3 cifre che cambiano
//   spesso (una chiave lo fa, un percorso o un nome di file no), e le chiavi segrete di AWS (circa 40 caratteri con
//   `/` o `+`). Gli sha dei commit e gli uuid (esadecimali) restano.
//
// I segnaposto (`<…>`, `xxx`, `…`, `${VAR}`, `$VAR`, `{{…}}`, `***`) restano: non sono segreti. Rifatta su un testo
// già pulito non toglie niente (il segno non ha la forma di un segreto). Funzioni pure.

export const SEGNO = '[segreto tolto]';

const SEGNO_RE = SEGNO.replace(/[[\]]/g, '\\$&');

/** Davanti a un token non ci deve essere una lettera, una cifra, `_` o `-`: «task-…» non è «sk-…». */
const PRIMA = '(?<![A-Za-z0-9_-])';
/** Dopo un token non continua una lettera o una cifra. */
const DOPO = '(?![A-Za-z0-9])';

/** I formati noti dei token, dal più preciso al più largo. */
const FORMATI = [
  /sk-ant-[A-Za-z0-9_-]{20,}/, // Anthropic
  /sk-proj-[A-Za-z0-9_-]{20,}/, // OpenAI, chiavi di progetto
  /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/, // Stripe
  /sk-[A-Za-z0-9]{20,}/, // OpenAI e simili
  /gh[pousr]_[A-Za-z0-9]{30,}/, // GitHub
  /github_pat_[A-Za-z0-9_]{40,}/, // GitHub, a grana fine
  /glpat-[A-Za-z0-9_-]{20,}/, // GitLab
  /xox[a-z]-[A-Za-z0-9-]{10,}/, // Slack
  /xapp-[A-Za-z0-9-]{10,}/, // Slack, a livello di app
  /(?:AKIA|ASIA)[A-Z0-9]{16}/, // AWS, l'ID della chiave
  /AIza[0-9A-Za-z_-]{35}/, // Google
  /ph[xc]_[A-Za-z0-9]{20,}/, // PostHog
  /sntry[su]_[A-Za-z0-9+/=_-]{20,}/, // Sentry
  /shp[a-z]{2}_[A-Za-z0-9]{20,}/, // Shopify
  /npm_[A-Za-z0-9]{20,}/, // npm
  /pypi-[A-Za-z0-9_-]{20,}/, // PyPI
  /hf_[A-Za-z0-9]{20,}/, // Hugging Face
  /whsec_[A-Za-z0-9+/=]{20,}/, // firme dei webhook
  /(?:https?:\/\/)?hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9_/-]{20,}/, // webhook di Slack
  /key-[0-9a-z]{32}/, // Mailgun
  /GOCSPX-[A-Za-z0-9_-]{20,}/, // Google, il segreto di un client OAuth
  /SG\.[A-Za-z0-9_-]{16,32}\.[A-Za-z0-9_-]{30,50}/, // SendGrid
  /ntn_[A-Za-z0-9]{30,}/, // Notion
  /secret_[A-Za-z0-9]{40,}/, // Notion, le integrazioni di prima
  /\d{6,12}:[A-Za-z0-9_-]{30,45}/, // il token di un bot Telegram
  /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/, // JWT
].map((f) => new RegExp(`${PRIMA}${f.source}${DOPO}`, 'g'));

/**
 * `Bearer <token>` e `Basic <base64>`: si toglie il token, la parola resta. Un token con una cifra da 16 caratteri; senza
 * cifre da 20, se mescola maiuscole e minuscole o ha un simbolo («Bearer authenticationmechanism» è una parola).
 */
/** `Bearer` seguito da 16 o più caratteri da token, anche senza cifre: meglio togliere una parola lunga in più. */
const BEARER = /\b(Bearer)(\s+)([A-Za-z0-9._~+/-]{16,}=*)(?![A-Za-z0-9._~+/=-])/g;
const INTESTAZIONE = /\b(Bearer|Basic)(\s+)((?=[A-Za-z0-9._~+/=-]*[0-9])[A-Za-z0-9._~+/=-]{16,}|(?=[A-Za-z0-9._~+/=-]*[A-Z])(?=[A-Za-z0-9._~+/=-]*[a-z])[A-Za-z0-9._~+/=-]{20,}|(?=[A-Za-z0-9._~+/=-]*[._~+/=-])[A-Za-z0-9._~+/=-]{20,})(?![A-Za-z0-9._~+/=-])/g;

/** Un blocco di chiave privata, anche senza la riga di fine. */
const BLOCCO = /-----BEGIN [A-Z0-9 ]*KEY[A-Z ]*-----[\s\S]*?(?:-----END [A-Z0-9 ]*KEY[A-Z ]*-----|$)/g;

/** Utente e password in un indirizzo: `schema://utente:password@`; la password va fino all'ULTIMA `@` (ci può stare una `/` o una `@`). */
const INDIRIZZO = /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):((?:[^\s@]{0,128}@){0,3}[^\s@]{1,128})@(?=[^\s@/?#]{1,253}(?:[/?#\s)\]>"'`,;]|$))/gi;

/** Un nome (anche con le barre rovesciate davanti ai trattini bassi) seguito da `=`, ovunque nel testo. */
const VALORE = `(${SEGNO_RE}|"[^"\\n]*"|'[^'\\n]*'|<[^>\\n]*>|\\$\\{[^}\\n]*\\}|\\{\\{[^}\\n]*\\}\\}|[^\\s\`'",;)&]+)`;
const UGUALE = new RegExp(`(^|[\\s\`'"(?&;])((?:export\\s+)?)([A-Za-z_][A-Za-z0-9_.\\\\-]*)(\\s*=\\s*)${VALORE}`, 'gm');
/** `nome: valore` con il valore come ultima cosa della riga (anche in un punto di elenco o fra virgolette). */
const DUE_PUNTI = new RegExp(`^(\\s*(?:[-*+]\\s+)?(?:export\\s+)?)(["']?)([A-Za-z_][A-Za-z0-9_.\\\\-]*)\\2(\\s*:\\s*)${VALORE}(\\s*,?\\s*(?:#.*)?)$`, 'gm');
/** `"nome": "valore"` (JSON), ovunque. */
const JSON_COPPIA = new RegExp(`(")([A-Za-z_][A-Za-z0-9_.\\\\-]*)("\\s*:\\s*)("(?:${SEGNO_RE}|[^"\\n]*)")`, 'g');

/** La classe di un carattere: maiuscola, minuscola, cifra, altro. */
function classe(c) {
  if (c >= 'A' && c <= 'Z') return 'M';
  if (c >= 'a' && c <= 'z') return 'm';
  if (c >= '0' && c <= '9') return 'c';
  return '';
}

/** Quante volte, fra due caratteri vicini, si passa da maiuscola a minuscola a cifra: tante in una chiave, poche in un nome. */
function cambi(t) {
  let n = 0;
  for (let i = 1; i < t.length; i += 1) {
    const a = classe(t[i - 1]);
    const b = classe(t[i]);
    if (a && b && a !== b) n += 1;
  }
  return n;
}

const conta = (t, re) => (t.match(re) ?? []).length;

/** Una sequenza di 32-64 caratteri senza nome accanto (dopo i formati noti): una chiave se sembra a caso. */
const CASUALE = /(?<![A-Za-z0-9+/_.-])[A-Za-z0-9+/_-]{32,}(?![A-Za-z0-9+/_-])/g;

function sembraUnaChiave(t) {
  const maiuscole = conta(t, /[A-Z]/g);
  const minuscole = conta(t, /[a-z]/g);
  const cifre = conta(t, /[0-9]/g);
  const soglia = Math.max(8, Math.floor(t.length / 4));
  // una chiave vera usa tanti caratteri diversi: «Fint0Fint0…» o un nome ripetuto no
  if (new Set(t).size < Math.max(12, Math.min(24, Math.floor(t.length / 3)))) return false;
  if (maiuscole >= 3 && minuscole >= 3 && cifre >= 3 && cambi(t) >= soglia) return true;
  // la chiave segreta di AWS: circa 40 caratteri in base64, con `/` o `+`, anche con una cifra sola
  return t.length >= 36 && t.length <= 44 && /[/+]/.test(t) && !/[_-]/.test(t) && maiuscole >= 3 && minuscole >= 3 && cifre >= 1 && cambi(t) >= soglia;
}

/** Quello che, a metà di una frase, ha una cifra o un simbolo ma non è una credenziale. */
const NON_CREDENZIALE = [
  /segreto(?: tolto)?\]?/i, // il segno, anche spezzato
  /^[A-Za-z_][A-Za-z0-9_]*=/, // un'assegnazione: la guarda UGUALE
  /^(?:~|\.{1,2})?\//, // un percorso
  /:\/\//, // un indirizzo
  /^[\w.-]+\.(?:md|markdown|txt|json|env|ya?ml|toml|ini|pem|key|crt|js|mjs|cjs|ts|py|sh|zsh|plist|dmg|pkg|zip)$/i, // un file
  /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/, // una data
  /^\d{1,2}[:.]\d{2}$/, // un'ora
  /^v?\d+(?:\.\d+){1,3}$/, // una versione
  /^1password$/i, // dove sta, non cos'è
];

/** Un valore che ha la forma di una credenziale, a metà di una frase: almeno 6 caratteri, con una cifra o un simbolo. */
function formaDiCredenziale(v) {
  return v.length >= 6 && v.length <= 200 && /[^A-Za-zÀ-ÿ]/.test(v) && !NON_CREDENZIALE.some((re) => re.test(v));
}

/** Il punto (o la virgola, i due punti) che chiude la frase non è del valore: resta dopo il segno. */
function finePunto(valore) {
  const m = /[.,;:]+$/.exec(valore);
  return m && m.index > 0 ? [valore.slice(0, m.index), m[0]] : [valore, ''];
}

/** Un nome segreto fra backtick (o in grassetto), `:` o `=`, e il valore fra backtick, anche a metà riga. */
const FRA_BACKTICK = /(`|\*\*)([A-Za-z_][A-Za-z0-9_.\\ -]{0,60}?)\1(\s*[:=]\s*)`([^`\n]+)`/g;

/** Un nome segreto (fra backtick, in grassetto o no) con `:`/`=` e il valore senza niente attorno, a metà riga. */
const A_META = /(^|[\s(])(`|\*\*)?([A-Za-z_][A-Za-z0-9_.\\-]{1,60})\2(\s*[:=]\s*)([^\s`'",;)]+)(?=[\s,;)]|$)/gm;

/** «la password (del server) è X», «la password del db: X», «il token è X», «the password is X». */
const IN_PROSA = /\b((?:password|passwd|passphrase|pwd|token|secret|segreto(?! tolto\])|chiave(?:\s+(?:segreta|api|privata))?|api\s*key)\b[^.\n:=]{0,40}?(?:\s(?:è|e'|é|sono|is|vale)\s*:?|\s*[:=])\s*)(["'«`]?)([^\s"'»`]+)\2(?=[\s.,;!?)»]|$)/gi;

/** Le righe di una tabella markdown. */
const RIGA_TABELLA = /^\s*\|.*\|\s*$/;
const SEPARATORE_TABELLA = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function celle(r) {
  return r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
}

/** Toglie i segreti dalle tabelle markdown: la colonna con un nome segreto, e la cella dopo un nome segreto. */
function togliDalleTabelle(testo, conta) {
  const righe = testo.split('\n');
  for (let i = 0; i < righe.length; i += 1) {
    if (!RIGA_TABELLA.test(righe[i])) continue;
    // un blocco di righe di tabella
    let fine = i;
    while (fine + 1 < righe.length && RIGA_TABELLA.test(righe[fine + 1])) fine += 1;
    const conIntestazione = i + 1 <= fine && SEPARATORE_TABELLA.test(righe[i + 1]);
    const colonne = conIntestazione ? celle(righe[i]).map((c) => nomeSegreto(c.trim().replace(/[`*]/g, '')) && /^[\w\s.\\-]{1,60}$/.test(c.trim().replace(/[`*]/g, ''))) : [];
    for (let j = conIntestazione ? i + 2 : i; j <= fine; j += 1) {
      if (SEPARATORE_TABELLA.test(righe[j])) continue;
      const pezzi = celle(righe[j]);
      let cambiata = false;
      for (let k = 0; k < pezzi.length; k += 1) {
        const valore = pezzi[k].trim().replace(/^`([^`]*)`$/, '$1');
        const nomeQui = k > 0 ? pezzi[k - 1].trim().replace(/[`*]/g, '') : '';
        const segreta = colonne[k] || (k > 0 && /^[\w.\\-]{1,60}$/.test(nomeQui) && nomeSegreto(nomeQui));
        if (!segreta || !valore || segnaposto(valore, 'password')) continue;
        // una cella in prosa (con spazi, senza cifre né simboli) non è una password
        if (/\s/.test(valore) && !formaDiCredenziale(valore.replace(/\s+/g, ''))) continue;
        pezzi[k] = pezzi[k].replace(pezzi[k].trim(), SEGNO);
        conta();
        cambiata = true;
      }
      if (cambiata) righe[j] = righe[j].replace(/^(\s*\|?)[\s\S]*?(\|?\s*)$/, (tutto, apre, chiude) => `${apre}${pezzi.join('|')}${chiude}`);
    }
    i = fine;
  }
  return righe.join('\n');
}

/** Le parole di un nome: `DB_PASSWORD`, `dbPassword`, `api-key`, `AUTH\_TOKEN` → db, password / api, key / auth, token. */
function paroleDelNome(nome) {
  return nome
    .replace(/\\/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p.toLowerCase());
}

const PAROLA_SEGRETA = /^(?:.*(?:password|passwd|passphrase|secret|token|apikey|accesskey|privatekey|clientsecret|credential)s?|pwd|pass|auth)$/;
const COPPIE_SEGRETE = new Set(['api|key', 'access|key', 'private|key', 'client|secret', 'secret|key', 'auth|token', 'refresh|token', 'session|key', 'signing|key', 'encryption|key', 'account|key', 'sas|token']);
/** `pw` e `psw` dicono «password» solo come ultima parola del nome (`DB_PW`, `psw`): `PW_TIMEOUT` no. */
const PAROLA_PW = /^(?:pw|psw)$/;
/** Le parole che dicono «password» vera e propria: lì anche un numero corto è un segreto. */
const PAROLA_PASSWORD = /^(?:.*(?:password|passwd|passphrase)|pwd|pass|pin|pw|psw)$/;

/** Il nome dice «qui c'è un segreto»? */
function nomeSegreto(nome) {
  const parole = paroleDelNome(nome);
  if (parole.some((p) => PAROLA_SEGRETA.test(p))) return true;
  if (parole.length && PAROLA_PW.test(parole.at(-1))) return true;
  for (let i = 0; i + 1 < parole.length; i += 1) {
    if (COPPIE_SEGRETE.has(`${parole[i]}|${parole[i + 1]}`)) return true;
  }
  return false;
}

/** Un valore che non è un segreto: vuoto, un segnaposto, un sì/no, il segno stesso. */
function segnaposto(valore, nome) {
  const v = valore.replace(/^(["'])([\s\S]*)\1$/, '$2').trim();
  if (!v || v === SEGNO) return true;
  if (/^<[^>]*>$/.test(v) || /^\$\{[^}]*\}$/.test(v) || /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v) || /^\{\{[^}]*\}\}$/.test(v)) return true;
  if (/^(?:x{3,}|X{3,}|\*{3,}|…+|\.{3,}|-+)$/.test(v)) return true;
  if (/^(?:true|false|null|none|nil|yes|no|on|off|undefined)$/i.test(v)) return true;
  // un numero corto (MAX_TOKENS=4096, TOKEN_TTL=3600) non è un segreto, salvo che il nome dica «password»
  if (/^\d{1,6}$/.test(v) && !paroleDelNome(nome).some((p) => PAROLA_PASSWORD.test(p))) return true;
  return false;
}

/** Il valore tolto, con le sue virgolette rimesse attorno al segno. */
const UGUALE_LUNGO = /(^|[\s`'"(?&;])((?:export\s+)?)([A-Za-z_][A-Za-z0-9_.\\-]*)(\s*=\s*)([^\s`'"<>]+)/gm;
const DUE_PUNTI_LUNGO = /^(\s*(?:[-*+]\s+)?(?:export\s+)?)(["']?)([A-Za-z_][A-Za-z0-9_.\\-]*)\2(\s*:\s*)([^\s`'"<>]+)(\s*(?:#.*)?)$/gm;

function valoriLunghi(testo, tolti) {
  let fuori = '';
  let da = 0;
  let n = tolti;
  UGUALE_LUNGO.lastIndex = 0;
  for (let m = UGUALE_LUNGO.exec(testo); m; m = UGUALE_LUNGO.exec(testo)) {
    const [tutto, prima, esporta, nome, uguale, valore] = m;
    const dopoIlNome = m.index + prima.length + esporta.length + nome.length + uguale.length;
    // nei parametri di un indirizzo (`?token=…&vista=…`) la `&` separa davvero: lì vale la regola corta
    if (prima === '?' || prima === '&' || !/[&;,)]/.test(valore) || !nomeSegreto(nome) || segnaposto(valore.replace(/[&;,)].*$/, ''), nome) || valore.startsWith(SEGNO)) {
      UGUALE_LUNGO.lastIndex = Math.max(dopoIlNome, m.index + 1);
      continue;
    }
    fuori += `${testo.slice(da, m.index)}${prima}${esporta}${nome}${uguale}${SEGNO}`;
    da = m.index + tutto.length;
    n += 1;
  }
  let t = fuori + testo.slice(da);
  t = t.replace(DUE_PUNTI_LUNGO, (tutto, prima, virgoletta, nome, duePunti, valore, coda) => {
    if (!/[&;,)]/.test(valore) || !nomeSegreto(nome) || segnaposto(valore, nome) || valore.startsWith(SEGNO)) return tutto;
    n += 1;
    return `${prima}${virgoletta}${nome}${virgoletta}${duePunti}${SEGNO}${coda}`;
  });
  return { testo: t, tolti: n };
}

function alPosto(valore) {
  const m = /^(["'])[\s\S]*\1$/.exec(valore);
  return m ? `${m[1]}${SEGNO}${m[1]}` : SEGNO;
}

/**
 * Toglie da un testo quello che ha la forma di una chiave o di una password, e mette `SEGNO` al suo posto.
 * @param {string} testo
 * @returns {{ testo: string, tolti: number }}
 */
export function togliSegreti(testo) {
  if (typeof testo !== 'string' || !testo) return { testo: typeof testo === 'string' ? testo : '', tolti: 0 };
  let tolti = 0;
  let t = testo;
  t = t.replace(BLOCCO, () => {
    tolti += 1;
    return SEGNO;
  });
  t = t.replace(INDIRIZZO, (tutto, schema, utente, password) => {
    // `host:8080/percorso?x=a@b`: dopo i due punti c'è una porta, non una password
    if (segnaposto(password, 'password') || /^\d{1,5}(?:[/?#]|$)/.test(password)) return tutto;
    tolti += 1;
    return `${schema}${SEGNO}@`;
  });
  for (const formato of FORMATI) {
    t = t.replace(formato, () => {
      tolti += 1;
      return SEGNO;
    });
  }
  t = t.replace(BEARER, (tutto, parola, spazio) => {
    tolti += 1;
    return `${parola}${spazio}${SEGNO}`;
  });
  t = t.replace(INTESTAZIONE, (tutto, parola, spazio) => {
    tolti += 1;
    return `${parola}${spazio}${SEGNO}`;
  });
  t = t.replace(CASUALE, (tutto) => {
    if (!sembraUnaChiave(tutto)) return tutto;
    tolti += 1;
    return SEGNO;
  });
  // un nome da segreto senza virgolette: il valore va fino allo spazio (o alla fine della riga), anche oltre `&`, `;`,
  // `,` e `)`, che altrimenti lascerebbero in chiaro il resto della password. Un nome che non è da segreto non si
  // salta: si ricomincia a cercare subito dopo il suo `=` (`host=x;password=…`)
  ({ testo: t, tolti } = valoriLunghi(t, tolti));
  t = t.replace(UGUALE, (tutto, prima, esporta, nome, uguale, valore) => {
    if (!nomeSegreto(nome) || segnaposto(valore, nome)) return tutto;
    tolti += 1;
    return `${prima}${esporta}${nome}${uguale}${alPosto(valore)}`;
  });
  t = t.replace(DUE_PUNTI, (tutto, prima, virgoletta, nome, duePunti, valore, coda) => {
    if (!nomeSegreto(nome) || segnaposto(valore, nome)) return tutto;
    tolti += 1;
    return `${prima}${virgoletta}${nome}${virgoletta}${duePunti}${alPosto(valore)}${coda}`;
  });
  t = t.replace(JSON_COPPIA, (tutto, apre, nome, mezzo, valore) => {
    if (!nomeSegreto(nome) || segnaposto(valore, nome)) return tutto;
    tolti += 1;
    return `${apre}${nome}${mezzo}"${SEGNO}"`;
  });
  t = t.replace(FRA_BACKTICK, (tutto, segno, nome, mezzo, valore) => {
    if (!nomeSegreto(nome) || segnaposto(valore, nome)) return tutto;
    tolti += 1;
    return `${segno}${nome}${segno}${mezzo}\`${SEGNO}\``;
  });
  t = t.replace(A_META, (tutto, prima, segno = '', nome, mezzo, grezzo) => {
    const [valore, fine] = finePunto(grezzo);
    if (!nomeSegreto(nome) || segnaposto(valore, nome) || !formaDiCredenziale(valore)) return tutto;
    tolti += 1;
    return `${prima}${segno}${nome}${segno}${mezzo}${SEGNO}${fine}`;
  });
  t = t.replace(IN_PROSA, (tutto, prima, virgoletta, grezzo) => {
    const [valore, fine] = virgoletta ? [grezzo, ''] : finePunto(grezzo);
    if (segnaposto(valore, 'password') || !formaDiCredenziale(valore)) return tutto;
    tolti += 1;
    return `${prima}${virgoletta}${SEGNO}${virgoletta}${fine}`;
  });
  t = togliDalleTabelle(t, () => {
    tolti += 1;
  });
  return { testo: t, tolti };
}

/** Vero se nel testo c'è qualcosa che ha la forma di un segreto. */
export function haSegreti(testo) {
  return togliSegreti(testo).tolti > 0;
}
