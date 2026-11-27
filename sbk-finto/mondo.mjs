// SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati.
//
// mondo.mjs: il mondo di esempio.
// `creaMondo(adesso)` è una funzione pura: non legge e non scrive niente, e con la stessa ancora (nello stesso fuso
// orario) restituisce sempre lo stesso mondo. Tutte le date si calcolano dall'ancora, a ritroso o in avanti: nel
// codice non ci sono date fisse. Persone, aziende, email e fatti sono inventati: nessun dato reale.

import { createHash } from 'node:crypto';

/** Le fonti (livello L0) e il nome con cui un loro record compare nelle risposte. */
export const FONTI = ['email', 'calendar', 'slack', 'plaud', 'attio'];
export const TIPO_PER_FONTE = { email: 'email', calendar: 'calendar', slack: 'slack', plaud: 'recording', attio: 'note' };

const GIORNI_INGLESI = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PROPRIETARIO = { name: 'You', email: 'you@mail.example' };

const dueCifre = (numero) => String(numero).padStart(2, '0');

/** Data locale `AAAA-MM-GG`. */
export function dataLocale(quando) {
  return `${quando.getFullYear()}-${dueCifre(quando.getMonth() + 1)}-${dueCifre(quando.getDate())}`;
}

/** Istante in ISO UTC senza millesimi, come negli esempi del contratto (`2026-03-12T09:00:00Z`). */
export function isoBreve(quando) {
  return quando.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Primi caratteri esadecimali dello sha1 di un testo: serve per gli id stabili. */
export function impronta(testo, lunghezza = 6) {
  return createHash('sha1').update(testo, 'utf8').digest('hex').slice(0, lunghezza);
}

const AZIENDE = ['Acme', 'Globex', 'Initech', 'Contoso'];

// `da` e `a` dei ruoli: [anni rispetto all'anno dell'ancora, 'MM-GG'].
// `settimane`: contatti per settimana nelle ultime 18, dalla più vecchia alla più recente.
const DEFINIZIONI_PERSONE = [
  {
    nome: 'Mario Rossi', azienda: 'Acme', pronome: 'his', cerchia: 'active', punteggio: 72.4,
    conteggi: { email_threads: 41, meetings: 6, attio_notes: 3 },
    idFisso: 'person_3f9a1c',
    altriAlias: [
      { value: 'm.rossi@acme.example', source: 'attio', match: 'same name and domain' },
      { value: 'M. Rossi', source: 'calendar', match: 'same email address' },
    ],
    ruoli: [
      { value: 'Head of Partnerships', source: 'email signature', confidence: 0.88, da: [0, '01-01'] },
      { value: 'Sales lead', source: 'crm', confidence: 0.85, da: [-2, '03-01'], a: [-1, '12-31'], sostituitoDa: 'Head of Partnerships' },
    ],
    settimane: [1, 0, 2, 1, 1, 2, 0, 1, 2, 1, 3, 2, 1, 2, 3, 2, 4, 3],
  },
  {
    nome: 'Tom Baker', azienda: 'Acme', pronome: 'his', cerchia: 'active', punteggio: 51.3,
    conteggi: { email_threads: 12, meetings: 4, attio_notes: 1 },
    ruoli: [{ value: 'Operations Manager', source: 'email signature', confidence: 0.82, da: [-3, '05-01'] }],
    settimane: [0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 2, 1, 1],
  },
  {
    nome: 'Giulia Conti', azienda: 'Globex', pronome: 'her', cerchia: 'active', punteggio: 81.6,
    conteggi: { email_threads: 58, meetings: 11, attio_notes: 5 },
    altriAlias: [{ value: 'G. Conti', source: 'slack', match: 'same email address' }],
    ruoli: [
      { value: 'Head of Partnerships', source: 'email signature', confidence: 0.91, da: [-1, '10-01'] },
      { value: 'Partnerships Manager', source: 'crm', confidence: 0.84, da: [-2, '02-01'], a: [-1, '09-30'], sostituitoDa: 'Head of Partnerships' },
    ],
    settimane: [2, 1, 1, 2, 3, 1, 2, 2, 1, 3, 2, 2, 3, 2, 2, 3, 4, 5],
  },
  {
    nome: 'Marco Ferri', azienda: 'Globex', pronome: 'his', cerchia: 'active', punteggio: 47.9,
    conteggi: { email_threads: 9, meetings: 5, attio_notes: 2 },
    ruoli: [{ value: 'Legal Counsel', source: 'email signature', confidence: 0.86, da: [-2, '09-01'] }],
    settimane: [0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 2],
  },
  {
    nome: 'Emma Clarke', azienda: 'Globex', pronome: 'her', cerchia: 'active', punteggio: 33.2,
    conteggi: { email_threads: 7, meetings: 1, attio_notes: 1 },
    ruoli: [{ value: 'Procurement Lead', source: 'crm', confidence: 0.79, da: [-4, '04-01'] }],
    settimane: [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
  },
  {
    nome: 'Anna Greco', azienda: 'Initech', pronome: 'her', cerchia: 'active', punteggio: 58.7,
    conteggi: { email_threads: 23, meetings: 8, attio_notes: 2 },
    ruoli: [{ value: 'Program Manager', source: 'email signature', confidence: 0.87, da: [-1, '06-01'] }],
    settimane: [0, 0, 0, 0, 1, 1, 0, 2, 1, 1, 2, 1, 1, 2, 1, 1, 3, 0],
  },
  {
    nome: 'Paolo Riva', azienda: 'Initech', pronome: 'his', cerchia: 'sympathy', punteggio: 44.8,
    conteggi: { email_threads: 17, meetings: 5, attio_notes: 2 },
    ruoli: [{ value: 'Engineering Manager', source: 'email signature', confidence: 0.83, da: [-2, '11-01'] }],
    settimane: [0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1],
  },
  {
    nome: 'Noah Fischer', azienda: 'Initech', pronome: 'his', cerchia: 'active', punteggio: 12.5,
    conteggi: { email_threads: 2, meetings: 0, attio_notes: 1 },
    ruoli: [{ value: 'Chief Technology Officer', source: 'crm', confidence: 0.9, da: [-5, '01-01'] }],
    settimane: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  },
  {
    nome: 'Sara Gallo', azienda: 'Contoso', pronome: 'her', cerchia: 'affinity', punteggio: 39.4,
    conteggi: { email_threads: 14, meetings: 3, attio_notes: 1 },
    ruoli: [{ value: 'Marketing Director', source: 'email signature', confidence: 0.85, da: [-3, '02-01'] }],
    settimane: [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 2, 0, 0],
  },
  {
    nome: 'Luca Moretti', azienda: 'Contoso', pronome: 'his', cerchia: 'active', punteggio: 36.1,
    conteggi: { email_threads: 11, meetings: 2, attio_notes: 0 },
    ruoli: [{ value: 'Product Manager', source: 'email signature', confidence: 0.8, da: [-1, '03-01'] }],
    settimane: [0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0],
  },
  {
    nome: 'Davide Neri', azienda: 'Contoso', pronome: 'his', cerchia: 'active', punteggio: 22.7,
    conteggi: { email_threads: 6, meetings: 1, attio_notes: 0 },
    ruoli: [{ value: 'Finance Manager', source: 'email signature', confidence: 0.78, da: [-6, '09-01'] }],
    settimane: [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0],
  },
  {
    nome: 'Ines Duarte', azienda: 'Contoso', pronome: 'her', cerchia: 'sympathy', punteggio: 28.3,
    conteggi: { email_threads: 8, meetings: 2, attio_notes: 1 },
    ruoli: [{ value: 'Customer Success Lead', source: 'slack profile', confidence: 0.74, da: [-2, '05-01'] }],
    settimane: [0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1],
  },
  {
    nome: 'Lucia Bianchi', azienda: null, pronome: 'her', cerchia: 'affinity', punteggio: 55.2,
    conteggi: { email_threads: 26, meetings: 7, attio_notes: 0 },
    ruoli: [{ value: 'Independent advisor', source: 'email signature', confidence: 0.7, da: [-3, '01-01'] }],
    settimane: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0],
  },
  {
    nome: 'Chiara Fontana', azienda: null, pronome: 'her', cerchia: 'inner', punteggio: 68.9,
    conteggi: { email_threads: 37, meetings: 14, attio_notes: 0 },
    ruoli: [{ value: 'Angel investor', source: 'recording', confidence: 0.72, da: [-4, '06-01'] }],
    settimane: [2, 1, 1, 2, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0],
  },
  {
    nome: 'Kenji Mori', azienda: null, pronome: 'his', cerchia: 'active', punteggio: 19.6,
    conteggi: { email_threads: 5, meetings: 1, attio_notes: 0 },
    ruoli: [{ value: 'Freelance designer', source: 'email signature', confidence: 0.76, da: [-2, '01-01'] }],
    settimane: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0],
  },
  {
    nome: 'Elena Costa', azienda: null, pronome: 'her', cerchia: 'active', punteggio: 25.4,
    conteggi: { email_threads: 4, meetings: 0, attio_notes: 0 },
    ruoli: [{ value: 'Journalist', source: 'email signature', confidence: 0.81, da: [-3, '09-01'] }],
    settimane: [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0],
  },
];

/**
 * Costruisce il mondo di esempio ancorato a `adesso`.
 * «Oggi» è la data locale dell'ancora; ogni altra data è uno spostamento in giorni o in minuti da lì.
 */
export function creaMondo(adesso) {
  if (!(adesso instanceof Date) || Number.isNaN(adesso.getTime())) {
    throw new TypeError('creaMondo: serve una data valida come ancora');
  }
  // L'ancora si tronca al secondo: nei file gli istanti sono scritti senza millesimi.
  const ancora = new Date(Math.floor(adesso.getTime() / 1000) * 1000);

  // ---- Tempo -------------------------------------------------------------------------------------------------------
  const giorno = (spostamento, ore = 12, minuti = 0) =>
    new Date(ancora.getFullYear(), ancora.getMonth(), ancora.getDate() + spostamento, ore, minuti, 0, 0);
  const data = (spostamento) => dataLocale(giorno(spostamento));
  const nomeGiorno = (spostamento) => GIORNI_INGLESI[giorno(spostamento).getDay()];
  const fraMinuti = (minuti) => new Date(ancora.getTime() + minuti * 60_000);
  const anno = ancora.getFullYear();
  const oggi = data(0);
  const giorniAlVenerdi = (5 - giorno(0).getDay() + 7) % 7;

  // ---- Aziende e persone (livello L2) ------------------------------------------------------------------------------
  const aziende = AZIENDE.map((name) => {
    const domain = `${name.toLowerCase()}.example`;
    return { id: `company_${impronta(domain)}`, name, domain };
  });

  const schede = DEFINIZIONI_PERSONE.map((definizione) => {
    const [nome, cognome] = definizione.nome.toLowerCase().split(' ');
    const dominio = definizione.azienda ? `${definizione.azienda.toLowerCase()}.example` : 'mail.example';
    const email = `${nome}.${cognome}@${dominio}`;
    const aliases = [{ value: email, source: 'email', match: 'exact' }, ...(definizione.altriAlias ?? [])];
    return {
      ...definizione,
      id: definizione.idFisso ?? `person_${impronta(email)}`,
      email,
      aliases,
      emails: aliases.map((alias) => alias.value).filter((valore) => valore.includes('@')),
    };
  });
  if (new Set(schede.map((scheda) => scheda.id)).size !== schede.length) {
    throw new Error('creaMondo: due persone hanno lo stesso id');
  }

  const schedaDi = (nome) => {
    const scheda = schede.find((s) => s.nome === nome || s.aliases.some((alias) => alias.value === nome));
    if (!scheda) throw new Error(`creaMondo: persona sconosciuta «${nome}»`);
    return scheda;
  };
  const idDi = (nome) => schedaDi(nome).id;
  const contatto = (nome) => (nome === PROPRIETARIO.name ? { ...PROPRIETARIO } : { name: nome, email: schedaDi(nome).email });
  const senzaProprietario = (nomi) => nomi.filter((nome) => nome !== PROPRIETARIO.name);

  // ---- Record (livelli L0 e L1) ------------------------------------------------------------------------------------
  const record = [];
  const aggiungi = (quando, l1, grezzo) => {
    if (record.some((r) => r.l1.id === l1.id)) throw new Error(`creaMondo: id di record ripetuto ${l1.id}`);
    record.push({ quando, l1, grezzo });
    return l1.id;
  };
  const filo = (oggetto) => `thr_${impronta(`thread|${oggetto.replace(/^(Re: )+/i, '')}`)}`;

  const posta = (giorni, [ore, minuti], da, a, cc, oggetto, testo) => {
    const quando = giorno(giorni, ore, minuti);
    const id = `email_${impronta(`email|${oggetto}|${giorni}`)}`;
    return aggiungi(
      quando,
      { id, source: 'email', when: isoBreve(quando), who: da, title: oggetto, text: testo, people: senzaProprietario([da, ...a, ...cc]).map(idDi) },
      { id, thread_id: filo(oggetto), date: isoBreve(quando), from: contatto(da), to: a.map(contatto), cc: cc.map(contatto), subject: oggetto, body: testo },
    );
  };

  const evento = (chiave, quando, minuti, titolo, organizzatore, partecipanti, argomento, testo) => {
    const id = `evt_${impronta(`calendar|${titolo}|${chiave}`, 4)}`;
    const attendees = partecipanti.map(contatto);
    aggiungi(
      quando,
      { id, source: 'calendar', when: isoBreve(quando), who: organizzatore, title: titolo, text: testo, people: partecipanti.map(idDi) },
      {
        id,
        summary: titolo,
        start: isoBreve(quando),
        end: isoBreve(new Date(quando.getTime() + minuti * 60_000)),
        organizer: organizzatore === PROPRIETARIO.name ? { ...PROPRIETARIO } : { name: organizzatore, email: schedaDi(organizzatore).email },
        attendees,
        topic: argomento,
        description: testo,
      },
    );
    return { id, title: titolo, start: isoBreve(quando), minutes: minuti, topic: argomento, attendees };
  };

  const messaggio = (giorni, [ore, minuti], canale, autore, titolo, testo) => {
    const quando = giorno(giorni, ore, minuti);
    const id = `slack_${impronta(`slack|${titolo}|${giorni}|${autore}`)}`;
    return aggiungi(
      quando,
      { id, source: 'slack', when: isoBreve(quando), who: autore, title: titolo, text: testo, people: [idDi(autore)] },
      { id, channel: canale, ts: `${Math.floor(quando.getTime() / 1000)}.000000`, user: contatto(autore), thread: titolo, text: testo },
    );
  };

  const registrazione = (giorni, [ore, minuti], durata, titolo, presenti, testo) => {
    const quando = giorno(giorni, ore, minuti);
    const id = `rec_${impronta(`plaud|${titolo}|${giorni}`)}`;
    return aggiungi(
      quando,
      { id, source: 'plaud', when: isoBreve(quando), who: PROPRIETARIO.name, title: titolo, text: testo, people: presenti.map(idDi) },
      { id, title: titolo, recorded_at: isoBreve(quando), duration_minutes: durata, speakers: [PROPRIETARIO.name, ...presenti], transcript: testo },
    );
  };

  const nota = (giorni, [ore, minuti], oggetto, titolo, riguarda, testo) => {
    const quando = giorno(giorni, ore, minuti);
    const id = `note_${impronta(`attio|${titolo}|${giorni}`)}`;
    return aggiungi(
      quando,
      { id, source: 'attio', when: isoBreve(quando), who: PROPRIETARIO.name, title: titolo, text: testo, people: riguarda.map(idDi) },
      { id, parent_object: oggetto.tipo, parent_record: oggetto.nome, title: titolo, created_at: isoBreve(quando), created_by: PROPRIETARIO.name, content: testo },
    );
  };

  const TU = [PROPRIETARIO.name];

  // Acme: il pilota.
  const emailAmbitoPilota = posta(-13, [16, 20], 'Mario Rossi', TU, ['Tom Baker'], 'Re: pilot scope',
    'Confirming what we discussed: a six-week pilot on two sites, starting after we sign the order form. I would like weekly check-ins with Tom and me while the pilot runs.');
  nota(-12, [18, 0], { tipo: 'company', nome: 'Acme' }, 'Acme, pilot terms', ['Mario Rossi', 'Tom Baker'],
    'Deal: Acme pilot. Six weeks on two sites, order form pending signature. Champion: Mario Rossi. Site lead: Tom Baker.');
  evento('passato', giorno(-10, 15, 0), 45, 'Acme pilot review', 'M. Rossi', ['Mario Rossi', 'Tom Baker'], 'Acme pilot',
    'Review of the pilot scope with Acme: two sites, six weeks.');
  const registrazionePilota = registrazione(-10, [15, 0], 44, 'Acme pilot review', ['Mario Rossi', 'Tom Baker'],
    'Mario asked for weekly check-ins during the pilot. You agreed to send the first report on day 10. Tom Baker will prepare the two sites once the order form is signed.');
  registrazione(-6, [10, 30], 18, 'Acme pilot check-in', ['Mario Rossi'],
    'Short check-in on the order form. Mario Rossi: we can send you the pilot proposal by Friday. You will confirm the start date once it is signed.');
  const emailPilota = posta(-3, [9, 35], 'Mario Rossi', TU, [], 'Pilot, next steps',
    'Following up on the pilot: can you confirm the start date? Tom needs a week of notice to get the two sites ready. The order form is with our legal team and should be signed this week.');
  const messaggioPilota = messaggio(-2, [11, 45], '#acme', 'Mario Rossi', '#acme pilot thread',
    'Any news on the pilot start date? Tom is holding the two sites for us.');
  messaggio(-1, [10, 20], '#acme', 'Tom Baker', '#acme pilot thread',
    'Both sites are ready on our side. I just need the start date to book the crews.');
  nota(-45, [10, 0], { tipo: 'person', nome: 'Mario Rossi' }, 'Mario Rossi, new role', ['Mario Rossi'],
    'Mario moved from Sales lead to Head of Partnerships. He now owns the pilot decision.');

  // Globex: il rinnovo e il term sheet.
  posta(-17, [10, 15], 'Emma Clarke', TU, ['Giulia Conti'], 'Globex procurement checklist',
    'Before the renewal can be signed, procurement needs the updated vendor checklist and your insurance certificate. Please send both to me and copy Giulia.');
  nota(-15, [17, 30], { tipo: 'company', nome: 'Globex' }, 'Globex renewal, status', ['Giulia Conti', 'Marco Ferri', 'Emma Clarke'],
    'Deal: Globex renewal. The current contract ends in about six weeks and the term sheet is in negotiation. Contacts: Giulia Conti for partnerships, Marco Ferri for legal, Emma Clarke for procurement.');
  posta(-8, [11, 5], PROPRIETARIO.name, ['Giulia Conti'], ['Marco Ferri'], 'Globex renewal, draft term sheet',
    'Here is the draft term sheet for the renewal: 24 months, payment at net 30 and an annual price review. Happy to walk Marco through it on a call.');
  posta(-6, [15, 10], 'Giulia Conti', TU, [], 'Re: Globex renewal, draft term sheet',
    'Thanks, we are reviewing the draft with legal. Marco will collect our comments and I will send you a markup next week.');
  messaggio(-5, [16, 30], '#globex', 'Marco Ferri', '#globex renewal thread',
    'Legal comments on the term sheet are almost done. Giulia will send the markup once I sign off.');
  evento('passato', giorno(-3, 16, 0), 30, 'Globex terms call', 'Giulia Conti', ['Giulia Conti', 'Marco Ferri'], 'Globex term sheet',
    'Call with Globex on the open points of the term sheet.');
  const registrazioneGlobex = registrazione(-3, [16, 0], 31, 'Globex terms call', ['Giulia Conti', 'Marco Ferri'],
    'Giulia raised two points on the term sheet: payment terms at net 60 and a cap on the price increase at renewal. Marco Ferri asked for the revised pricing table. You said you would send it this week.');
  const emailMarkup = posta(-1, [21, 40], 'Giulia Conti', TU, ['Marco Ferri'], 'Term sheet markup',
    'Attached is our markup of the term sheet for the renewal. Two points are still open: we need payment terms at net 60 instead of net 30, and a 5% cap on the price increase at each renewal. Could you come back to us before our call?');

  // Initech: il rollout e la presentazione al CTO.
  const emailSicurezza = posta(-36, [17, 5], 'Noah Fischer', TU, ['Paolo Riva'], 'Security review, questions',
    'Before wave one I need written answers on data residency and single sign-on. Paolo can collect them and bring them to me.');
  const emailAccessi = posta(-22, [9, 50], 'Paolo Riva', TU, [], 'Initech rollout, access setup',
    'Single sign-on is configured on our test tenant and works for the pilot group. I still need the list of admin users from your side.');
  nota(-20, [12, 0], { tipo: 'company', nome: 'Initech' }, 'Initech rollout, stakeholders', ['Anna Greco', 'Paolo Riva', 'Noah Fischer'],
    'Deal: Initech rollout. Program manager: Anna Greco. Engineering: Paolo Riva. Noah Fischer, the CTO, signs off on security.');
  evento('passato', giorno(-13, 11, 0), 60, 'Initech rollout planning', 'Anna Greco', ['Anna Greco', 'Paolo Riva'], 'Initech rollout',
    'Planning session for the three waves of the rollout.');
  const registrazioneInitech = registrazione(-13, [11, 0], 58, 'Initech rollout planning', ['Anna Greco', 'Paolo Riva'],
    'Anna walked through the three waves of the rollout. Paolo flagged that the CTO, Noah Fischer, wants to review the security setup before wave one.');
  posta(-9, [12, 30], 'Anna Greco', TU, ['Paolo Riva'], 'Initech rollout plan v2',
    'Updated rollout plan attached: three waves, with a first wave of 40 users in the operations team. Paolo owns the access setup, I will keep the schedule.');
  messaggio(-7, [10, 10], '#initech', 'Anna Greco', '#initech rollout thread',
    'The wave one user list is final: 40 users from operations.');
  const emailCto = posta(-2, [14, 25], 'Paolo Riva', TU, [], 'Intro to our CTO',
    'I would be happy to introduce you to Noah Fischer, our CTO, before the rollout starts. Could you share two slots next week for a 30-minute call? He wants to go through the security setup before wave one.');

  // Contoso: rumore di fondo.
  posta(-27, [11, 20], 'Davide Neri', TU, [], 'Invoice for the workshop',
    "The invoice for last month's workshop has been approved. Payment goes out within 30 days of approval.");
  nota(-25, [16, 0], { tipo: 'company', nome: 'Contoso' }, 'Contoso, partnership status', ['Sara Gallo', 'Luca Moretti'],
    'Co-marketing with Contoso is on track after the webinar. Sara Gallo leads marketing, Luca Moretti owns the product roadmap.');
  evento('passato', giorno(-18, 14, 30), 45, 'Contoso quarterly check-in', PROPRIETARIO.name, ['Sara Gallo', 'Ines Duarte'], 'Contoso partnership',
    'Quarterly check-in with Contoso on co-marketing and shared customers.');
  posta(-16, [10, 40], 'Sara Gallo', TU, [], 'Contoso webinar recap',
    'Thank you for joining the panel. 180 people attended the webinar and the recording goes out this week. I will share the list of questions we did not get to.');
  posta(-11, [16, 45], 'Luca Moretti', TU, ['Ines Duarte'], 'Contoso roadmap preview',
    'Sharing the roadmap preview we discussed. The integrations API is planned for next quarter and Ines will run the early access group.');
  messaggio(-5, [9, 40], '#contoso', 'Ines Duarte', '#contoso partners thread',
    'Two of your customers asked about the onboarding guide. Can I share the draft with them?');

  // Persone senza azienda.
  posta(-62, [18, 30], 'Chiara Fontana', TU, [], 'Thoughts on your deck',
    'I read the deck twice. The pricing slide is the weak one: lead with the multi-year option and keep the cap simple.');
  evento('passato', giorno(-51, 13, 0), 90, 'Lunch with Chiara Fontana', PROPRIETARIO.name, ['Chiara Fontana'], 'Catching up',
    'Lunch and a walk through the plan for the year.');
  posta(-40, [8, 55], 'Chiara Fontana', TU, [], 'Intro to a founder',
    'I mentioned you to a founder who is building tooling for field teams. Tell me if you want the introduction and I will set it up.');
  registrazione(-31, [9, 0], 40, 'Coffee with Chiara Fontana', ['Chiara Fontana'],
    'Chiara suggested framing the Globex renewal around a multi-year option with a simple price cap. She offered to review the term sheet before it goes out.');
  posta(-21, [19, 15], 'Chiara Fontana', TU, [], 'Dinner next month?',
    "Lovely to catch up over coffee. Let's do dinner next month, I want to hear how the Acme pilot goes.");
  posta(-69, [15, 35], 'Lucia Bianchi', TU, [], 'Thanks for the intro',
    'Thank you for the introduction, we had a great first call. I owe you a coffee.');
  posta(-54, [10, 5], 'Lucia Bianchi', TU, [], 'Panel invitation',
    'I am putting together a panel on partnerships for the next meetup. Would you join as a speaker?');
  evento('passato', giorno(-38, 17, 0), 30, 'Call with Lucia Bianchi', PROPRIETARIO.name, ['Lucia Bianchi'], 'Panel on partnerships',
    'Call to prepare the panel on partnerships.');
  posta(-24, [13, 10], 'Lucia Bianchi', TU, [], 'Article you might like',
    'This piece on pilot programs made me think of your work with field teams. Would love to hear what you make of it.');
  posta(-19, [12, 15], 'Kenji Mori', TU, [], 'Logo options',
    'Three logo options attached, my favourite is the second one. Send me your notes and I will prepare the final files.');
  posta(-29, [9, 25], 'Elena Costa', TU, [], 'Interview request',
    'I am writing a piece on how small teams run pilots with large customers. Could I interview you for twenty minutes?');

  // Le riunioni in arrivo: due oggi, una domani alle 10 locali.
  const riunioneGlobex = evento('fra 12 minuti', fraMinuti(12), 30, 'Globex call', 'Giulia Conti', ['Giulia Conti', 'Marco Ferri'], 'Globex term sheet',
    'Call with Globex to close the two open points of the term sheet.');
  const riunioneAcme = evento('fra 50 minuti', fraMinuti(50), 45, 'Acme pilot review', 'M. Rossi', ['Mario Rossi', 'Tom Baker'], 'Acme pilot',
    'Review with Acme: start date of the pilot and site readiness.');
  const riunioneInitech = evento('domani', giorno(1, 10, 0), 30, 'Initech rollout sync', 'Anna Greco', ['Anna Greco', 'Paolo Riva'], 'Initech rollout',
    'Weekly sync on the Initech rollout before wave one.');
  const riunioni = [riunioneGlobex, riunioneAcme, riunioneInitech];

  record.sort((a, b) => a.quando.getTime() - b.quando.getTime() || (a.l1.id < b.l1.id ? -1 : 1));
  const recordPerId = new Map(record.map((r) => [r.l1.id, r]));
  const dataDelRecord = (id) => dataLocale(recordPerId.get(id).quando);

  // ---- Livello L3: relazioni e profili -----------------------------------------------------------------------------
  const passati = record.filter((r) => r.quando.getTime() <= ancora.getTime());
  const piuRecentiPrima = (a, b) => b.quando.getTime() - a.quando.getTime() || (a.l1.id < b.l1.id ? -1 : 1);

  const dataRelativa = ([anni, meseGiorno]) => `${anno + anni}-${meseGiorno}`;

  const impegni = {
    'Mario Rossi': [
      { text: 'Send the pilot proposal by Friday', by: 'Mario Rossi', due: data(giorniAlVenerdi), source: 'recording', quote: 'we can send you the pilot proposal by Friday', open: true },
      { text: 'Confirm the pilot start date', by: PROPRIETARIO.name, due: oggi, source: 'email', quote: 'can you confirm the start date?', open: true },
    ],
    'Giulia Conti': [
      { text: 'Reply on the two open points of the term sheet', by: PROPRIETARIO.name, due: oggi, source: 'email', quote: 'Could you come back to us before our call?', open: true },
    ],
    'Marco Ferri': [
      { text: 'Send the revised pricing table', by: PROPRIETARIO.name, due: data(2), source: 'recording', quote: 'You said you would send it this week', open: true },
    ],
    'Paolo Riva': [
      { text: 'Introduce you to Noah Fischer, the CTO', by: 'Paolo Riva', due: data(7), source: 'email', quote: 'I would be happy to introduce you to Noah Fischer, our CTO', open: true },
    ],
    'Lucia Bianchi': [
      { text: 'Join the panel on partnerships as a speaker', by: PROPRIETARIO.name, due: data(-38), source: 'email', quote: 'Would you join as a speaker?', open: false },
    ],
  };

  const relazioni = [];
  const profili = [];
  const conoscenzaPersone = [];
  const conoscenzaImpegni = [];
  // Il riassunto dei contatti nella forma che SBK vero scrive a ogni unione (exports/contacts-summary.json): il
  // pannello lo legge per l'elenco delle persone in memoria. Persone e numeri inventati, come tutto il resto.
  const nodi = [];
  for (const scheda of schede) {
    const suoi = passati.filter((r) => r.l1.people.includes(scheda.id)).sort(piuRecentiPrima);
    const contatti = suoi.filter((r) => r.l1.source !== 'attio');
    if (contatti.length === 0) throw new Error(`creaMondo: nessun contatto per ${scheda.nome}`);
    const fonti = new Set(suoi.map((r) => r.l1.source));
    nodi.push({
      email: scheda.email,
      name: scheda.nome,
      domain: scheda.email.split('@')[1],
      score: scheda.punteggio,
      // SBK vero non la scrive (il pannello la ricava dal punteggio): il sostituto sì, perché le sue cerchie
      // inventate non seguono le soglie e l'elenco deve dire la stessa cerchia della scheda
      circle: scheda.cerchia,
      email_msgs_sent: Math.ceil(scheda.conteggi.email_threads / 2),
      email_msgs_recv: Math.floor(scheda.conteggi.email_threads / 2),
      cal_events: scheda.conteggi.meetings,
      attio_notes_count: scheda.conteggi.attio_notes,
      source_count: fonti.size,
      first_contact: contatti.at(-1).quando.toISOString(),
      last_contact: contatti[0].quando.toISOString(),
    });
    relazioni.push({
      person_id: scheda.id,
      name: scheda.nome,
      circle: scheda.cerchia,
      score: scheda.punteggio,
      last_contact: dataLocale(contatti[0].quando),
      counts: { ...scheda.conteggi },
    });
    profili.push({
      id: scheda.id,
      name: scheda.nome,
      circle: scheda.cerchia,
      facts: scheda.ruoli.map((ruolo) => ({
        kind: 'role',
        value: ruolo.value,
        company: scheda.azienda,
        source: ruolo.source,
        confidence: ruolo.confidence,
        valid_from: dataRelativa(ruolo.da),
        valid_to: ruolo.a ? dataRelativa(ruolo.a) : null,
        superseded_by: ruolo.sostituitoDa ?? null,
      })),
      commitments: (impegni[scheda.nome] ?? []).map((impegno) => ({ ...impegno })),
      timeline: suoi.slice(0, 8).map((r) => ({ when: dataLocale(r.quando), source: TIPO_PER_FONTE[r.l1.source], title: r.l1.title })),
      weekly_contacts: [...scheda.settimane],
    });

    // La conoscenza nella forma che scrive SBK vero (knowledge/entities/person/<id>.json, letta da
    // lib/sbk/conoscenza.mjs): i fatti dalla posta, dal calendario e dalla porta. Un ruolo passato c'è, ma chiuso: il
    // pannello non lo mostra. La classe interna c'è, e non si mostra.
    const kid = `person_k${impronta(scheda.nome, 10)}`;
    const scritto = isoBreve(ancora);
    const fatto = (attribute, value, sourceType, altro = {}) => ({
      fact_id: `f_${impronta(`${kid}|${attribute}|${value}`, 12)}`, entity_id: kid, entity_type: 'person', attribute, value,
      confidence: 0.9, valid_from: null, valid_to: null, created_at: scritto, expired_at: null,
      source: { source_type: sourceType, source_file: `enriched/${sourceType}`, record_id: scheda.email }, superseded_by: null, ...altro,
    });
    const viaEmail = contatti.filter((r) => r.l1.source === 'email');
    const inRiunione = contatti.filter((r) => r.l1.source === 'calendar');
    const fattiNoti = [
      fatto('identity.name', scheda.nome, 'email'),
      fatto('contact.email', scheda.email, 'email'),
      ...(scheda.azienda ? [fatto('employment.company', scheda.azienda, 'jarvis', { confidence: 0.45 })] : []),
      fatto('identity.classe', 'persona', 'classificatore', { confidence: 0.8 }),
      ...scheda.ruoli.map((ruolo) => fatto('identity.headline', ruolo.value, 'jarvis', {
        confidence: 0.45, valid_from: dataRelativa(ruolo.da), valid_to: ruolo.a ? dataRelativa(ruolo.a) : null,
      })),
      fatto('communication.email_total', scheda.conteggi.email_threads, 'email'),
      ...(viaEmail.length ? [
        fatto('communication.email_first_contact', dataLocale(viaEmail.at(-1).quando), 'email'),
        fatto('communication.email_last_contact', dataLocale(viaEmail[0].quando), 'email'),
      ] : []),
      fatto('meeting.total_events', scheda.conteggi.meetings, 'calendar'),
      ...(inRiunione.length ? [
        fatto('meeting.first_meeting', dataLocale(inRiunione.at(-1).quando), 'calendar'),
        fatto('meeting.last_meeting', dataLocale(inRiunione[0].quando), 'calendar'),
      ] : []),
    ];
    for (const impegno of (impegni[scheda.nome] ?? []).filter((i) => i.open)) {
      const record = `jarvis:${impronta(`${scheda.nome}|${impegno.text}`, 12)}`;
      fattiNoti.push({ ...fatto('relationship.commitment', impegno.text, 'jarvis'), source: { source_type: 'jarvis', source_file: 'jarvis/processed/plugin-interactions.parquet', record_id: record } });
      const cid = `commitment_${impronta(record, 16)}`;
      const suo = (attribute, value) => ({ ...fatto(attribute, value, 'jarvis'), entity_id: cid, entity_type: 'commitment', source: { source_type: 'jarvis', source_file: 'jarvis/processed/plugin-interactions.parquet', record_id: record } });
      conoscenzaImpegni.push({
        entity_id: cid, entity_type: 'commitment', canonical_name: impegno.text, created_at: scritto, updated_at: scritto, version: 1,
        facts: [suo('identity.name', impegno.text), suo('commitment.status', 'open'), ...(impegno.due ? [suo('commitment.due_date', impegno.due)] : [])],
      });
    }
    conoscenzaPersone.push({ entity_id: kid, entity_type: 'person', canonical_name: scheda.nome, facts: fattiNoti, created_at: scritto, updated_at: scritto, version: 1 });
  }

  const persone = schede.map((scheda) => ({
    id: scheda.id,
    name: scheda.nome,
    company: scheda.azienda,
    emails: [...scheda.emails],
    aliases: scheda.aliases.map((alias) => ({ ...alias })),
  }));

  // ---- Raffreddamento ----------------------------------------------------------------------------------------------
  const freddo = (nome, giorniSolitI, giorniPassati, stato) => {
    const scheda = schedaDi(nome);
    return {
      person_id: scheda.id,
      name: scheda.nome,
      circle: scheda.cerchia,
      pronoun: scheda.pronome,
      ratio: Math.round((giorniPassati / giorniSolitI) * 10) / 10,
      state: stato,
      usual_gap_days: giorniSolitI,
      days_since_last_exchange: giorniPassati,
    };
  };
  const raffreddamento = {
    date: oggi,
    max_alerts: 5,
    note: 'closer circles fade slower',
    relationships: [
      freddo('Chiara Fontana', 10, 21, 'going cold'),
      freddo('Lucia Bianchi', 15, 24, 'cooling'),
      freddo('Paolo Riva', 10, 13, 'cooling'),
    ],
  };

  // ---- Email che aspettano risposta e bozze ------------------------------------------------------------------------
  const inAttesa = (idRecord) => {
    const { l1, grezzo } = recordPerId.get(idRecord);
    const scheda = schedaDi(l1.who);
    return {
      person_id: scheda.id,
      name: scheda.nome,
      from: scheda.email,
      subject: l1.title,
      received: dataDelRecord(idRecord),
      thread_id: grezzo.thread_id,
      record_id: idRecord,
    };
  };
  const emailInAttesa = [inAttesa(emailMarkup), inAttesa(emailPilota), inAttesa(emailCto)];

  const chiaveDi = (nome) => nome.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const risposta = (posizione, messaggi, paragrafi) => {
    const attesa = emailInAttesa[posizione];
    return {
      key: chiaveDi(attesa.name),
      person_id: attesa.person_id,
      name: attesa.name,
      to: attesa.from,
      subject: `Re: ${attesa.subject}`,
      needs_reply: true,
      order: posizione + 1,
      original: { subject: attesa.subject, received: attesa.received, thread_id: attesa.thread_id, record_id: attesa.record_id },
      grounded_in: messaggi,
      body: paragrafi,
    };
  };
  const riallaccio = (nome, messaggi, paragrafi) => {
    const scheda = schedaDi(nome);
    return {
      key: chiaveDi(nome),
      person_id: scheda.id,
      name: scheda.nome,
      to: scheda.email,
      subject: 'Catching up',
      needs_reply: false,
      order: null,
      original: null,
      grounded_in: messaggi,
      body: paragrafi,
    };
  };
  const bozze = [
    risposta(0, 14, [
      "Hi Giulia, thanks for the markup. On the two open points, here's where we land.",
      "We can move payment terms to net 60 if the renewal runs for 24 months. On the price increase, we can commit to the 5% cap at each renewal. I'll send Marco the revised pricing table today, so legal has everything before our call.",
    ]),
    risposta(1, 9, [
      'Hi Mario, thanks for following up, and sorry for the wait.',
      "We can start the pilot the Monday after the order form is signed, on the two sites Tom has prepared. As agreed, we'll hold weekly check-ins and send the first report on day 10. If that works for you, I'll send the invites today.",
    ]),
    risposta(2, 5, [
      "Hi Paolo, thank you for offering the introduction, I'd be glad to meet Noah before wave one.",
      "I can do Tuesday morning or Wednesday afternoon next week for a 30-minute call. I'll bring written answers to his questions on data residency and single sign-on. See you at the rollout sync tomorrow.",
    ]),
    riallaccio('Chiara Fontana', 6, [
      "Hi Chiara, it's been a few weeks and I've been meaning to write.",
      'The Acme pilot you asked about is close to starting: six weeks on two sites. Your advice on the multi-year option and the price cap is shaping the Globex renewal too. Are you free for that dinner one evening next week?',
    ]),
    riallaccio('Lucia Bianchi', 4, [
      'Hi Lucia, thanks again for the article on pilot programs, it stayed with me.',
      "I'd love to hear how the panel on partnerships went and what you're working on now. Do you have time for a call next week?",
    ]),
  ];

  // ---- Task del giorno ---------------------------------------------------------------------------------------------
  // Q1 solo con punteggio da 70 e scadenza entro tre giorni; da 50 in su il resto è Q2; sotto 50 è Q3 se scade
  // entro tre giorni, altrimenti Q4.
  const quadrante = (punteggio, giorniAllaScadenza) => {
    const urgente = giorniAllaScadenza <= 3;
    if (punteggio >= 70 && urgente) return 'Q1';
    if (punteggio >= 50) return 'Q2';
    return urgente ? 'Q3' : 'Q4';
  };
  const emailDelTask = (attesa) => ({ from: attesa.from, subject: attesa.subject, received: attesa.received, thread_id: attesa.thread_id });
  const definizioniTask = [
    { kind: 'meeting_prep', title: `Prep · Globex call, ${nomeGiorno(0)}`, score: 92, scadenza: 0, persona: 'Giulia Conti', source: 'calendar',
      why: 'Call with Globex in 12 minutes, two open points on the term sheet', meeting: riunioneGlobex },
    { kind: 'email_reply', title: 'Reply · Giulia Conti, term sheet', score: 88, scadenza: 0, persona: 'Giulia Conti', source: 'email',
      why: 'Markup received last night, Giulia wants an answer before the call', email: emailDelTask(emailInAttesa[0]) },
    { kind: 'meeting_prep', title: `Prep · Acme pilot review, ${nomeGiorno(0)}`, score: 84, scadenza: 0, persona: 'Mario Rossi', source: 'calendar',
      why: 'Review with Acme in 50 minutes, Mario is still waiting for the start date', meeting: riunioneAcme },
    { kind: 'email_reply', title: 'Reply · Mario Rossi, pilot next steps', score: 79, scadenza: 0, persona: 'Mario Rossi', source: 'email',
      why: 'Mario asked twice for the pilot start date, no reply yet', email: emailDelTask(emailInAttesa[1]) },
    { kind: 'email_reply', title: 'Reply · Paolo Riva, CTO intro', score: 71, scadenza: 1, persona: 'Paolo Riva', source: 'email',
      why: 'Paolo offered an intro to the CTO and asked for two slots next week', email: emailDelTask(emailInAttesa[2]) },
    { kind: 'action_item', title: 'Send · pricing table to Marco Ferri', score: 66, scadenza: 2, persona: 'Marco Ferri', source: 'recording',
      why: `Promised on ${nomeGiorno(-3)}'s call with Globex, legal is waiting for it` },
    { kind: 'slack_thread', title: 'Slack · #acme pilot thread', score: 64, scadenza: 1, persona: 'Tom Baker', source: 'slack',
      why: 'Mario and Tom asked for the pilot start date in #acme, no reply yet' },
    { kind: 'reconnect', title: 'Reconnect with Chiara Fontana', score: 58, scadenza: 4, persona: 'Chiara Fontana', source: 'decay',
      why: 'Inner circle, 21 days since the last exchange: twice her usual gap' },
    { kind: 'entity_review', title: 'Review merge · M. Rossi → Mario Rossi', score: 41, scadenza: 0, persona: 'Mario Rossi', source: 'identity',
      why: '"M. Rossi" (calendar) and "Mario Rossi" (email) share the same email address' },
    { kind: 'milestone', title: 'Milestone · Globex renewal in 30 days', score: 35, scadenza: 30, persona: 'Emma Clarke', source: 'crm',
      why: 'The current Globex contract ends in 30 days and the term sheet is still open' },
  ];
  const tasks = definizioniTask
    .map((definizione) => ({
      id: `task_${impronta(`${definizione.kind}|${definizione.title}`)}`,
      title: definizione.title,
      kind: definizione.kind,
      quadrant: quadrante(definizione.score, definizione.scadenza),
      score: definizione.score,
      due: data(definizione.scadenza),
      person: definizione.persona,
      person_id: idDi(definizione.persona),
      source: definizione.source,
      why: definizione.why,
      done: false,
      meeting: definizione.meeting ?? null,
      email: definizione.email ?? null,
    }))
    .sort((a, b) => b.score - a.score);
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw new Error('creaMondo: due task hanno lo stesso id');
  const task = { date: oggi, generated_at: isoBreve(new Date(ancora.getTime() - 3_600_000)), tasks };

  // ---- Brief -------------------------------------------------------------------------------------------------------
  // Le righe sono già spezzate come nell'esempio della pagina: cambiano solo la data e i giorni della settimana.
  const [annoOggi, meseOggi, giornoOggi] = oggi.split('-');
  const righeBrief = [
    `# Digest ${giornoOggi}/${meseOggi}/${annoOggi}`,
    '',
    '## TL;DR',
    'Globex sent a markup of the term sheet and wants an',
    `answer before ${nomeGiorno(0)}'s call. Mario Rossi has asked`,
    'about the Acme pilot twice and is still waiting.',
    '',
    '## Urgent',
    '- Globex terms. Giulia Conti sent a markup last night',
    `  (email) and raised the same two points on ${nomeGiorno(-3)}'s`,
    `  call (recording). Action: reply before ${nomeGiorno(0)}.`,
    '',
    "## Today's Stories",
    '- Acme pilot. Three messages across email and Slack,',
    '  no reply yet. Action: confirm the start date.',
    '- Initech intro. Paolo Riva offered to introduce you',
    '  to their CTO. Action: say yes, suggest two slots.',
    '',
    '## Relationships',
    '- Chiara Fontana (inner circle). Twice her usual gap.',
    '',
    '## Knowledge Updates',
    '- "M. Rossi" (calendar) and "Mario Rossi" (email) merged,',
    '  same email address.',
  ];
  const brief = { date: oggi, text: `${righeBrief.join('\n')}\n` };

  // ---- Risposte note per la ricerca --------------------------------------------------------------------------------
  // `all`: gruppi di parole; la domanda deve contenerne almeno una per ogni gruppo. Se più risposte corrispondono
  // vince quella che tocca più parole: «cosa resta aperto» batte così la risposta generica sullo stesso affare.
  const APERTO = ['open', 'still', 'pending', 'outstanding', 'missing', 'blocked', 'waiting'];
  const risposteNote = [
    {
      id: 'acme-pilot',
      all: [['acme'], ['pilot']],
      text: 'A six-week pilot on two sites, starting after Acme signs the order form. Mario asked for weekly check-ins; you agreed to send the first report on day 10',
      sources: [emailAmbitoPilota, registrazionePilota],
    },
    {
      id: 'globex-term-sheet',
      all: [['globex', 'giulia', 'markup'], ['term', 'sheet', 'markup', 'point', 'open', 'renewal']],
      text: `Giulia's markup leaves two points open: payment terms at net 60 instead of net 30, and a 5% cap on the price increase at each renewal. She raised the same two points on ${nomeGiorno(-3)}'s call`,
      sources: [emailMarkup, registrazioneGlobex],
    },
    {
      id: 'initech-cto',
      all: [['initech', 'paolo', 'noah'], ['cto', 'intro', 'introduction', 'introduce']],
      text: "Paolo Riva offered to introduce you to Noah Fischer, Initech's CTO, before the rollout starts. He asked for two slots next week for a 30-minute call; Noah wants to go through the security setup before wave one",
      sources: [emailCto, registrazioneInitech],
    },
    {
      id: 'acme-pilot-open',
      all: [['acme'], ['pilot'], APERTO],
      text: "The start date is still open: Mario asked for it twice, by email and in #acme, and Tom needs a week of notice to get the two sites ready. The order form is with Acme's legal team and is not signed yet",
      sources: [emailPilota, messaggioPilota],
    },
    {
      id: 'initech-rollout-open',
      all: [['initech'], ['rollout'], APERTO],
      text: 'Two things are open before wave one: Paolo still needs the list of admin users for the access setup, and Noah Fischer, the CTO, wants written answers on data residency and single sign-on',
      sources: [emailAccessi, emailSicurezza],
    },
  ];

  // La rete nella forma che scrive lo stadio del grafo di SBK vero (exports/network-graph.json, letta da
  // lib/sbk/rete.mjs): il proprietario e le persone inventate; dalle email un legame fra il proprietario e chi gli scrive
  // (o tutti, se scrive lui), e fra chi era nella stessa email; dalle riunioni (calendario e registrazioni) un legame fra chi c'era, senza il
  // proprietario, come la sorgente calendario di SBK. I gruppi seguono le aziende; chi fa da ponte è chi tocca più gruppi.
  const reteNodi = new Map([['p_owner', { person_id: 'p_owner', email: PROPRIETARIO.email, name: PROPRIETARIO.name, domain: PROPRIETARIO.email.split('@')[1], score: 100, source_count: 5, organization: '', is_internal: true, community: -1 }]]);
  for (const scheda of schede) {
    const gruppo = scheda.azienda ? AZIENDE.indexOf(scheda.azienda) : AZIENDE.length;
    reteNodi.set(scheda.id, { person_id: scheda.id, email: scheda.email, name: scheda.nome, domain: scheda.email.split('@')[1], score: scheda.punteggio, source_count: 3, organization: scheda.azienda ?? '', is_internal: false, community: gruppo });
  }
  const reteArchi = new Map();
  const arco = (a, b) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    const chiave = `${x}|${y}`;
    if (!reteArchi.has(chiave)) reteArchi.set(chiave, { source: x, target: y, weight: 0, email_msgs: 0, email_threads: 0, email_co_msgs: 0, email_co_threads: 0, cal_events: 0, tactiq_meetings: 0, slack_msgs: 0 });
    return reteArchi.get(chiave);
  };
  for (const r of passati) {
    const chi = [...new Set(r.l1.people)].filter((id) => reteNodi.has(id));
    if (r.l1.source === 'email') {
      // il proprietario si lega a chi gli scrive, oppure a tutti quelli a cui scrive lui; chi è solo in copia nelle
      // email degli altri si raggiunge attraverso di loro
      const mittente = r.l1.who === PROPRIETARIO.name ? null : schede.find((x) => x.nome === r.l1.who)?.id;
      for (const id of mittente ? [mittente] : chi) if (reteNodi.has(id)) arco('p_owner', id).email_msgs += 1;
      for (let i = 0; i < chi.length; i += 1) for (const altro of chi.slice(i + 1)) arco(chi[i], altro).email_co_msgs += 1;
    } else if (r.l1.source === 'calendar' || r.l1.source === 'plaud') {
      for (let i = 0; i < chi.length; i += 1) for (const altro of chi.slice(i + 1)) arco(chi[i], altro).cal_events += 1;
    } else if (r.l1.source === 'slack') {
      for (const id of chi) arco('p_owner', id).slack_msgs += 1;
    }
  }
  // Perché la pagina della rete abbia qualcosa da mostrare anche qui (tutto inventato): qualche riunione fra le persone
  // più importanti di aziende diverse, così qualcuno fa da ponte; e le tre persone meno importanti che si conoscono
  // anche con altri restano raggiungibili solo attraverso di loro.
  const capi = AZIENDE.map((azienda) => schede.filter((x) => x.azienda === azienda).sort((x, y) => y.punteggio - x.punteggio)[0]).filter(Boolean);
  for (let i = 0; i + 1 < capi.length; i += 1) arco(capi[i].id, capi[i + 1].id).cal_events += 2;
  const conAltri = (id) => [...reteArchi.values()].some((a) => (a.source === id || a.target === id) && a.source !== 'p_owner' && a.target !== 'p_owner');
  const lontani = [...schede].sort((x, y) => x.punteggio - y.punteggio).filter((x) => conAltri(x.id)).slice(0, 3);
  for (const x of lontani) reteArchi.delete(x.id < 'p_owner' ? `${x.id}|p_owner` : `p_owner|${x.id}`);
  for (const a of reteArchi.values()) a.weight = a.email_msgs + a.email_co_msgs + 3 * a.cal_events + a.slack_msgs;
  for (const [id, nodo] of reteNodi) {
    if (id === 'p_owner') continue;
    const gruppi = new Set([...reteArchi.values()].filter((a) => a.source === id || a.target === id).map((a) => reteNodi.get(a.source === id ? a.target : a.source).community).filter((g) => g >= 0));
    nodo.centrality = { pagerank: Math.round(nodo.score) / 1000, betweenness: Math.max(0, gruppi.size - 1) / 10 };
  }
  const rete = {
    generated: isoBreve(ancora),
    graph_version: 'stand-in',
    total_nodes: reteNodi.size,
    total_edges: reteArchi.size,
    communities: new Set([...reteNodi.values()].map((n) => n.community).filter((g) => g >= 0)).size,
    nodes: [...reteNodi.values()].sort((a, b) => b.score - a.score),
    edges: [...reteArchi.values()].sort((a, b) => b.weight - a.weight),
    org_nodes: [],
    org_edges: [],
    shadow_nodes: [],
    shadow_edges: [],
  };

  nodi.sort((a, b) => b.score - a.score);
  const giorniFa = (iso) => (ancora.getTime() - new Date(iso).getTime()) / 86400000;
  const riassunto = {
    generated: isoBreve(ancora),
    scoring_version: 'stand-in',
    total_contacts: nodi.length,
    sources: {},
    nodes: nodi,
    summary: {
      top_10: nodi.slice(0, 10).map((n) => ({ email: n.email, name: n.name, score: n.score, sources: n.source_count })),
      dormant_30d: nodi.filter((n) => giorniFa(n.last_contact) > 30).length,
      active_7d: nodi.filter((n) => giorniFa(n.last_contact) <= 7).length,
      calendar_only_contacts: 0,
    },
  };

  return {
    ancora: isoBreve(ancora),
    oggi,
    aziende,
    persone,
    riassunto,
    relazioni,
    profili,
    conoscenza: { persone: conoscenzaPersone, impegni: conoscenzaImpegni },
    rete,
    record: record.map((r) => ({ fonte: r.l1.source, l1: r.l1, grezzo: r.grezzo })),
    riunioni,
    emailInAttesa,
    bozze,
    raffreddamento,
    task,
    brief,
    risposteNote,
  };
}
