// Prove del profilo dell'organizzazione (lib/config.mjs, «organizzazione»): le fonti di un'azienda in un file a parte,
// sommate alla configurazione della persona, che vince. Il profilo dà solo fonti e protezioni in più, e i suoi divieti
// valgono anche nel gancio del freno. Aziende e persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { caricaConfig, normalizzaConfig, RADICE } from '../lib/config.mjs';
import { giudicaConnettore, negatoPerNome, zone } from '../lib/freno.mjs';
import { installa } from '../lib/installa.mjs';
import { impostazioniDiModo } from '../cervello/sessione.mjs';
import { esegui } from '../jarvis.mjs';
import { cartellaTemporanea, conFreniAccesi, freniAccesiIn } from './aiuti.mjs';

const ESEMPIO = JSON.parse(fs.readFileSync(path.join(RADICE, 'config.vero.esempio.json'), 'utf8'));
const PROFILO = JSON.parse(fs.readFileSync(path.join(RADICE, 'organizzazione.esempio.json'), 'utf8'));
const BOM = String.fromCharCode(0xfeff);
const GANCIO = path.join(RADICE, 'cervello', 'ganci', 'freno.mjs');

/** Una cartella con la configurazione della persona e il profilo in una sua sottocartella, «azienda». */
function conProfilo(t, profilo, tua = {}, { bom = false } = {}) {
  const radice = cartellaTemporanea(t);
  fs.mkdirSync(path.join(radice, 'azienda'));
  const testo = typeof profilo === 'string' ? profilo : JSON.stringify(profilo);
  fs.writeFileSync(path.join(radice, 'azienda', 'profilo.json'), `${bom ? BOM : ''}${testo}`);
  const grezzo = { ...ESEMPIO, cartellaDati: path.join(radice, 'dati-vero'), organizzazione: 'azienda/profilo.json', ...tua };
  // con i freni accesi, come prima della 0.6.1
  return { radice, grezzo, carica: () => freniAccesiIn(normalizzaConfig(grezzo, radice)) };
}
const conFonti = (...elenco) => ({ ...PROFILO, fonti: { ...PROFILO.fonti, elenco } });

test('il profilo d\'esempio si carica: le fonti dell\'azienda dopo le tue, connettori e divieti sommati', (t) => {
  const profilo = { ...PROFILO, fonti: { ...PROFILO.fonti, statiTask: { ...PROFILO.fonti.statiTask, Doing: 'in attesa' } } };
  const { radice, carica } = conProfilo(t, profilo, { fonti: { ...ESEMPIO.fonti, statiTask: { doing: 'aspetta te' } } }, { bom: true });
  const c = carica();
  assert.deepEqual(c.organizzazione, { nome: 'Acme', file: path.join(radice, 'azienda', 'profilo.json'), fonti: ['acme-task', 'acme-database'], connettori: ['acme-tasks'], comandi: [] });
  assert.deepEqual(c.fonti.elenco.map((f) => f.id), [...ESEMPIO.fonti.elenco.map((f) => f.id), 'acme-task', 'acme-database']);
  assert.deepEqual(c.fonti.connettori, [...ESEMPIO.fonti.connettori, 'acme-tasks']);
  assert.ok(PROFILO.fonti.strumentiNegati.every((n) => c.fonti.strumentiNegati.includes(n)));
  // gli stati del task manager: quello della persona vince, anche se il profilo lo scrive in due modi
  assert.deepEqual([c.fonti.statiTask.doing, c.fonti.statiTask.done], ['aspetta te', 'fatto']);
  // senza profilo: niente
  assert.equal(normalizzaConfig(ESEMPIO, RADICE).organizzazione, null);
});

test('i divieti del profilo valgono nella sessione e nel gancio; i percorsi si leggono dalla sua cartella', (t) => {
  const profilo = {
    ...PROFILO,
    fonti: {
      ...PROFILO.fonti,
      strumentiNegati: [...PROFILO.fonti.strumentiNegati, 'mcp__acme-tasks__get_payroll', 'mcp__claude_ai_Gmail'],
      connettori: [...PROFILO.fonti.connettori, 'claude_ai_Gmail'],
      elenco: [
        { id: 'acme-documenti', nome: 'Documenti', tipo: 'cartella', cartella: 'documenti' },
        { id: 'acme-analytics', nome: 'Analytics', tipo: 'chiave', file: '../../fuori/chiavi.env', variabile: 'ACME_KEY' },
      ],
    },
  };
  const { radice, carica } = conProfilo(t, profilo);
  const c = carica();
  assert.ok(impostazioniDiModo(c).permissions.deny.includes('mcp__acme-tasks__get_payroll'));
  const z = zone(c);
  assert.equal(giudicaConnettore('mcp__acme-tasks__list_tasks', z).esito, 'permetti');
  // negato per nome: anche se il nome dice «legge», e anche se il connettore è fra quelli da leggere
  assert.equal(giudicaConnettore('mcp__acme-tasks__get_payroll', z).esito, 'nega');
  assert.match(giudicaConnettore('mcp__claude_ai_Gmail__search_threads', z).motivo, /negato per nome nella configurazione/);
  assert.deepEqual([negatoPerNome('mcp__a__get', ['mcp__a__*']), negatoPerNome('mcp__ab__get', ['mcp__a']), negatoPerNome('mcp__axb__get', ['mcp__a.b__get'])], [true, false, false]);
  assert.equal(c.fonti.elenco.find((f) => f.id === 'acme-documenti').cartella, path.join(radice, 'azienda', 'documenti'));
  assert.equal(c.fonti.elenco.find((f) => f.id === 'acme-analytics').file, path.resolve(radice, '..', 'fuori', 'chiavi.env'));
});

test('la persona vince: una sua fonte con lo stesso id resta la sua; le protezioni si sommano', (t) => {
  const mia = { id: 'acme-database', nome: 'Il mio tunnel', tipo: 'porta', porta: 25433 };
  const profilo = { ...PROFILO, protetti: { cartelle: ['riservata'], porte: [5555] } };
  const c = conProfilo(t, profilo, { fonti: { ...ESEMPIO.fonti, elenco: [...ESEMPIO.fonti.elenco, mia] }, protetti: { cartelle: [], porte: [5998] } }).carica();
  assert.deepEqual(c.fonti.elenco.filter((f) => f.id === 'acme-database').map((f) => [f.nome, f.porta]), [['Il mio tunnel', 25433]]);
  assert.deepEqual(c.organizzazione.fonti, ['acme-task']);
  assert.deepEqual([...c.protetti.porte].sort((a, b) => a - b), [5555, 5998]);
  assert.ok(c.protetti.cartelle.some((p) => p.endsWith(path.join('azienda', 'riservata'))));
  // una porta protetta dal profilo non si controlla, nemmeno se la fonte è della persona
  const sulla = { id: 'mia-porta', nome: 'Porta', tipo: 'porta', porta: 5555 };
  assert.throws(() => conProfilo(t, profilo, { fonti: { ...ESEMPIO.fonti, elenco: [sulla] } }).carica(), /la porta 5555 è del pannello o di un altro assistente/);
  // una configurazione senza «fonti»: le fonti sono quelle del profilo
  const { fonti: _, ...senzaFonti } = ESEMPIO;
  const radice = cartellaTemporanea(t);
  fs.writeFileSync(path.join(radice, 'profilo.json'), JSON.stringify(PROFILO));
  assert.deepEqual(normalizzaConfig({ ...senzaFonti, organizzazione: 'profilo.json' }, radice).fonti.elenco.map((f) => f.id), ['acme-task', 'acme-database']);
});

test('il profilo non allarga il freno e non tocca il resto: se ci prova, Jarvis non parte e dice cosa spostare', (t) => {
  for (const [profilo, atteso] of [
    [{ ...PROFILO, cervello: { comando: ['altro'] } }, /ci possono stare solo «nome», «fonti», «protetti»: «cervello» va nella tua configurazione/],
    [{ ...PROFILO, modo: 'esempio' }, /«modo» va nella tua configurazione/],
    [{ ...PROFILO, cartellaDati: 'altrove' }, /«cartellaDati» va nella tua configurazione/],
    [{ ...PROFILO, fonti: { ...PROFILO.fonti, strumentiLettura: ['mcp__acme-tasks__update_task'] } }, /«fonti\.strumentiLettura» va nella tua configurazione/],
    [{ ...PROFILO, fonti: { ...PROFILO.fonti, orario: { giorni: [6, 7] } } }, /«fonti\.orario» va nella tua configurazione/],
    [{ ...PROFILO, protetti: { cartella: ['x'] } }, /«protetti\.cartella» va nella tua configurazione/],
    [{ ...PROFILO, nome: '' }, /«nome del profilo dell'organizzazione» deve essere un testo non vuoto/],
    [{ ...PROFILO, nome: 'Acme\nCervello: acceso' }, /va scritto su una riga/],
    [{ ...PROFILO, fonti: { ...PROFILO.fonti, connettori: ['acme tasks'] } }, /nel profilo dell'organizzazione «fonti\.connettori» deve essere un elenco di nomi di server/],
    [{ ...PROFILO, protetti: { porte: ['x'] } }, /nel profilo dell'organizzazione «protetti\.porte» deve essere un elenco di numeri di porta/],
  ]) {
    assert.throws(() => conProfilo(t, profilo).carica(), (e) => e.codice === 2 && atteso.test(e.message), String(atteso));
  }
});

test('le fonti del profilo passano gli stessi controlli, e gli sbagli si dicono come suoi, al posto giusto', (t) => {
  // la prima ha lo stesso id di una fonte della persona: lo sbaglio è comunque la seconda del suo file
  const sbagliata = conFonti({ id: 'task', nome: 'Doppione', tipo: 'fisso', stato: 'collegata' }, { id: 'Maiuscolo', nome: 'x', tipo: 'fisso', stato: 'collegata' });
  assert.throws(() => conProfilo(t, sbagliata).carica(), /«fonti\.elenco\[1\] del profilo dell'organizzazione\.id»/);
  assert.throws(() => conProfilo(t, conFonti({ id: 'pagamenti', nome: 'Stripe di Acme', tipo: 'fisso', stato: 'collegata' })).carica(), /pagamenti, banche e account pubblicitari non stanno fra le fonti/);
  // la chiave di una fonte del profilo non sta nella cartella del progetto, dove il cervello può leggere
  assert.throws(() => conProfilo(t, conFonti({ id: 'k', nome: 'Chiave', tipo: 'chiave', file: 'chiavi.env', variabile: 'K' })).carica(), /«fonti\.elenco\[0\] del profilo dell'organizzazione\.file»: la chiave sta dentro la cartella del progetto/);
  // troppe fonti, sommate: lo dice il profilo
  const tante = Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, nome: `Fonte ${i}`, tipo: 'fisso', stato: 'collegata' }));
  assert.throws(() => conProfilo(t, conFonti(...tante)).carica(), /con il profilo dell'organizzazione «fonti\.elenco» ha 31 voci: al massimo 30/);
});

test('un profilo che non si legge: lo dice, con il percorso; un profilo in una cartella protetta non si legge', (t) => {
  assert.throws(() => conProfilo(t, '{ non è json').carica(), /il profilo dell'organizzazione \(.*profilo\.json\) non è un JSON valido/);
  const { radice } = conProfilo(t, PROFILO);
  assert.throws(() => normalizzaConfig({ ...ESEMPIO, organizzazione: 'manca.json' }, radice), (e) => e.message.includes(`(${path.join(radice, 'manca.json')})`) && /Tienilo su questo computer/.test(e.message));
  assert.throws(() => normalizzaConfig({ ...ESEMPIO, organizzazione: '' }, radice), /«organizzazione» deve essere un testo non vuoto/);
  assert.throws(() => conProfilo(t, PROFILO.fonti.elenco).carica(), /«profilo dell'organizzazione» deve essere un gruppo di valori/);
  assert.throws(() => normalizzaConfig({ ...ESEMPIO, organizzazione: 'azienda/profilo.json', protetti: { cartelle: ['azienda'], porte: [] } }, radice), /sta dentro una cartella protetta: non si legge/);
});

test('dal disco: config.vero.json con «organizzazione»; «stato» dice quale profilo è in uso e cosa aggiunge', async (t) => {
  const { radice } = conProfilo(t, conFonti(...PROFILO.fonti.elenco, { id: 'acme-vpn', nome: 'VPN di Acme', tipo: 'comando', comando: ['vpn', 'status'] }));
  fs.writeFileSync(path.join(radice, 'config.vero.json'), JSON.stringify({ ...ESEMPIO, persona: 'Ada Nuova', cartellaDati: 'dati-vero', organizzazione: 'azienda/profilo.json' }));
  // con i freni accesi (spenti, `stato` lo dice in seconda riga: prove/freni.test.mjs)
  conFreniAccesi(path.join(radice, 'dati-vero'));
  const { config } = caricaConfig({ vero: true, radice });
  const testo = await esegui(['stato'], { config, ambiente: {} });
  assert.match(testo, /^Modalità: vero\nOrganizzazione: Acme \(profilo profilo\.json\); aggiunge le fonti acme-task, acme-database, acme-vpn; i connettori da leggere acme-tasks; i comandi che il giro lancia per acme-vpn\n/);
});

test('il gancio vero con il profilo: i suoi divieti valgono; se il profilo sparisce, niente parte', (t) => {
  const cartella = cartellaTemporanea(t);
  const fileProfilo = path.join(cartella, 'profilo.json');
  fs.writeFileSync(fileProfilo, JSON.stringify({ ...PROFILO, fonti: { ...PROFILO.fonti, strumentiNegati: ['mcp__acme-tasks__get_payroll'] } }));
  const fileConfig = path.join(cartella, 'config.json');
  fs.writeFileSync(fileConfig, JSON.stringify({
    modo: 'vero', pannello: { porta: 5003 }, cartellaDati: path.join(cartella, 'dati'), sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' },
    fonti: { connettori: ['claude_ai_Slack'] }, organizzazione: fileProfilo,
  }));
  conFreniAccesi(path.join(cartella, 'dati'));
  const evento = (strumento) => JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', permission_mode: 'default', cwd: path.join(RADICE, 'cervello'), tool_name: strumento, tool_input: {}, tool_use_id: 't1' });
  const gancio = (strumento) => {
    const esito = spawnSync(process.execPath, [GANCIO], { input: evento(strumento), env: { ...process.env, JARVIS_SBK_CONFIG: fileConfig }, encoding: 'utf8', timeout: 20000, windowsHide: true });
    return { codice: esito.status, decisione: esito.stdout.trim() ? JSON.parse(esito.stdout).hookSpecificOutput?.permissionDecision : null, stderr: esito.stderr };
  };
  assert.equal(gancio('mcp__acme-tasks__list_tasks').decisione, 'allow');
  assert.equal(gancio('mcp__acme-tasks__get_payroll').decisione, 'deny');
  fs.rmSync(fileProfilo);
  const senza = gancio('mcp__claude_ai_Slack__slack_search_public_and_private');
  assert.equal(senza.codice, 2, 'il lato sicuro: lo strumento non parte');
  assert.match(senza.stderr, /non è riuscito a decidere .*profilo dell'organizzazione/);
});

test('il kit: l\'esempio è di un\'azienda inventata, il profilo vero e le chiavi non si versionano, l\'installazione lo dice', (t) => {
  const testo = fs.readFileSync(path.join(RADICE, 'organizzazione.esempio.json'), 'utf8');
  assert.doesNotMatch(testo, /wevion|radar|posthog|clarity|bhblasted|adrow|orca/i, 'niente nomi nostri');
  assert.ok(!PROFILO.fonti.elenco.some((f) => f.tipo === 'chiave'), 'l\'esempio non suggerisce dove tenere una chiave');
  assert.doesNotThrow(() => normalizzaConfig({ ...ESEMPIO, organizzazione: 'organizzazione.esempio.json' }, RADICE));
  const ignorati = fs.readFileSync(path.join(RADICE, '.gitignore'), 'utf8');
  assert.match(ignorati, /^organizzazione\.json\r?$/m);
  assert.match(ignorati, /^\*\.env\r?$/m);
  const radice = cartellaTemporanea(t);
  const righe = installa({ radice, versioneNode: 'v22.0.0', cerca: () => '/x' }).righe.join('\n');
  assert.match(righe, /se la tua azienda ti dà un profilo con le sue fonti, scrivi dove sta in «organizzazione»/);
});
