// Slack e calendario finti per le prove del server e del browser: un solo `fetch` che risponde come l'API di Slack
// e come un calendario iCal. Nessuna richiesta esce da questo computer. Persone e aziende inventate.

import { PERMESSI_SLACK } from '../../lib/collega/slack.mjs';

export const TOKEN = 'xoxp-1111111111-2222222222-3333333333-chiavefintaperilserver01';
export const PEZZO_CAL = 'segreto-del-calendario-9f8e7d';
export const INDIRIZZO = `https://calendario.example/privato/${PEZZO_CAL}/basic.ics`;

const json = (corpo) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json', 'x-oauth-scopes': PERMESSI_SLACK.join(',') } });
const ical = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/**
 * Io sono Anna. Su Slack Giulia mi ha scritto un'ora fa e aspetta; con Marco ho già risposto; nel canale
 * #progetto-alfa scrivono tutti e due. Nel calendario, fra due ore, «Revisione progetto alfa» con Giulia.
 * @param {{ adesso?: Date }} [cosa] l'ora da cui contano «un'ora fa» e «fra due ore»
 */
export function fetchFinto({ adesso = new Date() } = {}) {
  const ts = (ore) => ((adesso.getTime() - ore * 3600000) / 1000).toFixed(6);
  const UTENTI = [
    { id: 'U0', name: 'anna', profile: { real_name: 'Anna Verdi', email: 'anna.verdi@studio.example' } },
    { id: 'U1', name: 'giulia', profile: { real_name: 'Giulia Conti', email: 'giulia.conti@globex.example' } },
    { id: 'U2', name: 'marco', profile: { real_name: 'Marco Ferri', email: 'marco.ferri@globex.example' } },
  ];
  const STORIE = {
    C1: [{ ts: ts(5), user: 'U1', text: 'x' }, { ts: ts(6), user: 'U2', text: 'x' }, { ts: ts(30), user: 'U1', text: 'x' }],
    D1: [{ ts: ts(1), user: 'U1', text: 'x' }],
    D2: [{ ts: ts(2), user: 'U0', text: 'x' }, { ts: ts(3), user: 'U2', text: 'x' }],
  };
  const inizio = new Date(Math.ceil((adesso.getTime() + 2 * 3600000) / 60000) * 60000);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Lavoro',
    'BEGIN:VEVENT', 'UID:alfa@calendario.example', `DTSTART:${ical(inizio)}`, 'DURATION:PT30M', 'SUMMARY:Revisione progetto alfa',
    'ATTENDEE;CN=Giulia Conti:mailto:giulia.conti@globex.example', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const chiamate = [];
  const fetch = async (url, opzioni = {}) => {
    chiamate.push(String(url));
    if (String(url).startsWith('https://calendario.example/')) {
      return new Response(String(url) === INDIRIZZO ? ics : '', { status: String(url) === INDIRIZZO ? 200 : 404, headers: { 'content-type': 'text/calendar' } });
    }
    const u = new URL(url);
    const metodo = u.pathname.split('/').pop();
    if (opzioni.headers?.authorization !== `Bearer ${TOKEN}`) return json({ ok: false, error: 'invalid_auth' });
    if (metodo === 'auth.test') return json({ ok: true, team: 'Studio Esempio', user: 'anna', user_id: 'U0' });
    if (metodo === 'users.list') return json({ ok: true, members: UTENTI, response_metadata: { next_cursor: '' } });
    if (metodo === 'users.conversations') {
      return json({ ok: true, channels: [{ id: 'C1', name: 'progetto-alfa', is_channel: true }, { id: 'D1', is_im: true, user: 'U1' }, { id: 'D2', is_im: true, user: 'U2' }], response_metadata: { next_cursor: '' } });
    }
    if (metodo === 'conversations.history') return json({ ok: true, messages: STORIE[u.searchParams.get('channel')] ?? [], has_more: false });
    if (metodo === 'auth.revoke') return json({ ok: true, revoked: true });
    return json({ ok: true, messages: [], has_more: false });
  };
  // la base di Slack è su 127.0.0.1, dove non ascolta niente: anche per sbaglio nessuna richiesta esce da qui
  return { fetch, chiamate, prove: { fetch, base: 'http://127.0.0.1:9/api', aspetta: async () => {}, passoMs: 0 } };
}
