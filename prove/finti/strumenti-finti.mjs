// GitHub e Sentry finti per le prove del server e del browser, davanti allo Slack e al calendario finti: un solo
// `fetch`, come quello che il lettore usa per tutte le fonti. Nessuna richiesta esce da questo computer. Persone,
// aziende e chiavi sono INVENTATE.

import { fetchFinto } from './dirette-finte.mjs';

export const GH = 'github_pat_11FINTOSERVER0123456789_chiavefintadelserverABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefgh';
export const SN = `sntryu_${'0123456789abcdef'.repeat(4)}`;
/** Un testo che i servizi finti mettono nelle risposte e che non deve mai arrivare alla pagina. */
export const SEGRETO = 'TESTO-CHE-NON-DEVE-USCIRE';

const json = (stato, corpo, intestazioni = {}) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json', ...intestazioni } });

/**
 * Su GitHub io sono octo-anna, con una PR aperta (la 7 di studio/sito, controlli rossi). Su Sentry l'organizzazione
 * «studio» ha 3 problemi aperti, uno nuovo.
 * @param {{ adesso?: Date }} [cosa]
 * @returns {{ chiamate: { host: string, percorso: string, metodo: string }[], prove: object }} `prove`: da passare al
 *   server come `collegamento.dirette`
 */
export function serviziFinti({ adesso = new Date() } = {}) {
  const altri = fetchFinto({ adesso });
  const chiamate = [];
  const fetch = async (url, opzioni = {}) => {
    const u = new URL(url);
    const auth = opzioni.headers?.authorization;
    if (u.host === 'api.github.com') {
      chiamate.push({ host: u.host, percorso: u.pathname, metodo: opzioni.method });
      if (auth !== `Bearer ${GH}`) return json(401, { message: 'Bad credentials' });
      if (u.pathname === '/user') return json(200, { login: 'octo-anna', name: 'Anna Verdi' });
      if (u.pathname === '/search/issues') {
        const mie = /review-requested/.test(u.searchParams.get('q')) ? [] : [{
          repository_url: 'https://api.github.com/repos/studio/sito', html_url: 'https://github.com/studio/sito/pull/7', number: 7,
          title: 'Nuova pagina dei prezzi', body: SEGRETO, user: { login: 'octo-anna' }, state: 'open', draft: false,
          updated_at: new Date(adesso.getTime() - 3600000).toISOString(), pull_request: { url: 'https://api.github.com/repos/studio/sito/pulls/7' },
        }];
        return json(200, { total_count: mie.length, incomplete_results: false, items: mie });
      }
      if (u.pathname === '/repos/studio/sito/pulls/7') return json(200, { number: 7, body: SEGRETO, draft: false, head: { sha: 'a'.repeat(40), ref: 'prezzi' } });
      if (/\/status$/.test(u.pathname)) return json(200, { state: 'failure', total_count: 1, statuses: [{ state: 'failure', context: 'ci', description: SEGRETO }] });
      return json(404, { message: 'Not Found' });
    }
    if (u.host === 'sentry.io') {
      chiamate.push({ host: u.host, percorso: u.pathname, metodo: opzioni.method });
      if (auth !== `Bearer ${SN}`) return json(401, { detail: 'Invalid token' });
      if (u.pathname === '/api/0/organizations/studio/') return json(200, { slug: 'studio', name: 'Studio Esempio' });
      if (u.pathname === '/api/0/organizations/studio/issues/') {
        return json(200, [{
          title: 'TypeError: prezzo è undefined', shortId: 'SITO-1', count: '42', userCount: 7, level: 'error',
          firstSeen: new Date(adesso.getTime() - 2 * 3600000).toISOString(), lastSeen: new Date(adesso.getTime() - 1800000).toISOString(),
          permalink: 'https://studio.sentry.io/issues/1/', project: { slug: 'sito' }, metadata: { value: SEGRETO },
        }], { 'x-hits': '3' });
      }
      return json(404, { detail: 'Not found' });
    }
    return altri.fetch(url, opzioni);
  };
  return { chiamate, prove: { ...altri.prove, fetch } };
}
