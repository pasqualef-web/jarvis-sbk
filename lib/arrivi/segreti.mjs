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
// - utente e password dentro un indirizzo (`https://utente:password@host`: si toglie solo `utente:password`).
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
  /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/, // JWT
].map((f) => new RegExp(`${PRIMA}${f.source}${DOPO}`, 'g'));

/** `Bearer <token>` e `Basic <base64>`: si toglie il token, la parola resta. */
const INTESTAZIONE = /\b(Bearer|Basic)(\s+)(?=[A-Za-z0-9._~+/=-]*[0-9])([A-Za-z0-9._~+/=-]{16,})/g;

/** Un blocco di chiave privata, anche senza la riga di fine. */
const BLOCCO = /-----BEGIN [A-Z0-9 ]*KEY[A-Z ]*-----[\s\S]*?(?:-----END [A-Z0-9 ]*KEY[A-Z ]*-----|$)/g;

/** Utente e password in un indirizzo: `schema://utente:password@`. */
const INDIRIZZO = /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi;

/** Un nome (anche con le barre rovesciate davanti ai trattini bassi) seguito da `=`, ovunque nel testo. */
const VALORE = `(${SEGNO_RE}|"[^"\\n]*"|'[^'\\n]*'|<[^>\\n]*>|\\$\\{[^}\\n]*\\}|\\{\\{[^}\\n]*\\}\\}|[^\\s\`'",;)&]+)`;
const UGUALE = new RegExp(`(^|[\\s\`'"(?&])((?:export\\s+)?)([A-Za-z_][A-Za-z0-9_.\\\\-]*)(\\s*=\\s*)${VALORE}`, 'gm');
/** `nome: valore` con il valore come ultima cosa della riga (anche in un punto di elenco o fra virgolette). */
const DUE_PUNTI = new RegExp(`^(\\s*(?:[-*+]\\s+)?(?:export\\s+)?)(["']?)([A-Za-z_][A-Za-z0-9_.\\\\-]*)\\2(\\s*:\\s*)${VALORE}(\\s*,?\\s*(?:#.*)?)$`, 'gm');
/** `"nome": "valore"` (JSON), ovunque. */
const JSON_COPPIA = new RegExp(`(")([A-Za-z_][A-Za-z0-9_.\\\\-]*)("\\s*:\\s*)("(?:${SEGNO_RE}|[^"\\n]*)")`, 'g');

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
const COPPIE_SEGRETE = new Set(['api|key', 'access|key', 'private|key', 'client|secret', 'secret|key', 'auth|token', 'refresh|token', 'session|key', 'signing|key', 'encryption|key']);
/** Le parole che dicono «password» vera e propria: lì anche un numero corto è un segreto. */
const PAROLA_PASSWORD = /^(?:.*(?:password|passwd|passphrase)|pwd|pass|pin)$/;

/** Il nome dice «qui c'è un segreto»? */
function nomeSegreto(nome) {
  const parole = paroleDelNome(nome);
  if (parole.some((p) => PAROLA_SEGRETA.test(p))) return true;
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
    if (segnaposto(password, 'password')) return tutto;
    tolti += 1;
    return `${schema}${SEGNO}@`;
  });
  for (const formato of FORMATI) {
    t = t.replace(formato, () => {
      tolti += 1;
      return SEGNO;
    });
  }
  t = t.replace(INTESTAZIONE, (tutto, parola, spazio) => {
    tolti += 1;
    return `${parola}${spazio}${SEGNO}`;
  });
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
  return { testo: t, tolti };
}

/** Vero se nel testo c'è qualcosa che ha la forma di un segreto. */
export function haSegreti(testo) {
  return togliSegreti(testo).tolti > 0;
}
