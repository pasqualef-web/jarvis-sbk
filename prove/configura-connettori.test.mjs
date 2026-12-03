// Prove di M3 e B5 della revisione (WV-197): i connettori del Claude della persona in «Configurati da solo».
// - `claude mcp list` controlla i connettori uno per uno e fa partire per un momento quelli che sono programmi sul
//   computer: il passo si fa solo con la spunta (`connettori: true`), di serie no, e senza non si lancia niente;
// - allo scadere si chiude tutto il gruppo di processi, non solo `claude`: i programmi che ha fatto partire muoiono con
//   lui (un `claude` finto che lascia un figlio vivo);
// - il nome di un connettore che contiene una chiave non la porta né nella proposta né nella pagina.
// Tutto inventato: nessun Claude vero, nessun connettore vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { eseguiMcpList } from '../lib/collega/connettori.mjs';
import { cerca, propostaPerLaPagina } from '../lib/configura/cerca.mjs';
import { leggiAvanzamento } from '../lib/configura/avanzamento.mjs';
import { azioneConfigura, ultimoLavoro } from '../lib/configura/pannello.mjs';
import { cartellaTemporanea } from './aiuti.mjs';
import { casaInventata, strumenti } from './finti/casa-configura.mjs';

const aspetta = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un `comeClaude` che conta quante volte lo si chiama (e quante volte parte `claude mcp list`). */
function claudeCheConta(uscita = 'Checking MCP server health…\n\nclaude.ai Slack: https://mcp.slack.com/mcp - ✓ Connected\n') {
  const conti = { comeClaude: 0, mcpList: 0 };
  const esegui = (programma, argomenti, opzioni, fatto) => {
    conti.mcpList += 1;
    setImmediate(() => fatto(null, uscita, ''));
    return { kill() {} };
  };
  return { conti, comeClaude: async () => { conti.comeClaude += 1; return { programma: '/finto/claude', primi: [], cartella: null, ambiente: {}, esegui }; } };
}

const passoConnettori = (cartellaDati) => leggiAvanzamento(cartellaDati)?.passi?.find((p) => p.id === 'connettori');

test('senza la spunta i connettori non si guardano: niente Claude, niente `claude mcp list`, il passo dice saltato', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const finto = claudeCheConta();
  const p = await cerca({ config: casa.config, ...opzioni, comeClaude: finto.comeClaude, connettori: false });
  assert.deepEqual(finto.conti, { comeClaude: 0, mcpList: 0 }, 'non si lancia niente');
  assert.equal(p.voci.filter((v) => v.tipo === 'connettore').length, 0);
  const passo = passoConnettori(casa.config.cartellaDati);
  assert.equal(passo.stato, 'saltato');
  assert.equal(passo.frase, 'non guardati: hai scelto di saltarli');
  // non è un «non riuscito»: nel riassunto non compare fra quello che è andato storto
  const a = leggiAvanzamento(casa.config.cartellaDati);
  assert.ok(!JSON.stringify(a.riassunto.nonRiusciti).includes('connettori'));
  // il resto della ricerca c'è
  assert.ok(p.voci.some((v) => v.id === 'md-claude'));
});

test('con la spunta i connettori si guardano', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const finto = claudeCheConta();
  const p = await cerca({ config: casa.config, ...opzioni, comeClaude: finto.comeClaude, connettori: true });
  assert.deepEqual(finto.conti, { comeClaude: 1, mcpList: 1 });
  assert.equal(p.voci.filter((v) => v.tipo === 'connettore').length, 1);
  assert.equal(passoConnettori(casa.config.cartellaDati).stato, 'fatto');
});

test('dalla pagina: «cerca» senza `connettori` non li guarda, con `true` sì, con un valore che non è sì/no è un errore', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const senza = claudeCheConta();
  await azioneConfigura({ config: casa.config, corpo: { azione: 'cerca' }, strumenti: { ...opzioni, comeClaude: senza.comeClaude } });
  await ultimoLavoro();
  assert.deepEqual(senza.conti, { comeClaude: 0, mcpList: 0 }, 'di serie no');
  assert.equal(passoConnettori(casa.config.cartellaDati).stato, 'saltato');

  const no = claudeCheConta();
  await azioneConfigura({ config: casa.config, corpo: { azione: 'cerca', connettori: false }, strumenti: { ...opzioni, comeClaude: no.comeClaude } });
  await ultimoLavoro();
  assert.deepEqual(no.conti, { comeClaude: 0, mcpList: 0 });

  for (const valore of ['si', 1, 'true', null, {}]) {
    await assert.rejects(azioneConfigura({ config: casa.config, corpo: { azione: 'cerca', connettori: valore }, strumenti: opzioni }), (e) => e.http === 400 && /sì o no/.test(e.message), JSON.stringify(valore));
  }

  const si = claudeCheConta();
  await azioneConfigura({ config: casa.config, corpo: { azione: 'cerca', connettori: true }, strumenti: { ...opzioni, comeClaude: si.comeClaude } });
  await ultimoLavoro();
  assert.deepEqual(si.conti, { comeClaude: 1, mcpList: 1 });
});

test('allo scadere si chiude tutto il gruppo: `claude` e i programmi che ha fatto partire', { skip: process.platform === 'win32' ? 'su Windows chiude taskkill /T' : false }, async (t) => {
  const cartella = cartellaTemporanea(t, 'configura-connettori-');
  // un `claude` finto che fa partire un «connettore» (un processo che resta vivo) e poi non finisce mai
  const finto = path.join(cartella, 'claude-finto.sh');
  fs.writeFileSync(finto, '#!/bin/sh\n/bin/sleep 30 &\necho $! > "$CARTELLA_PROVA/figlio.pid"\necho $$ > "$CARTELLA_PROVA/claude.pid"\nwait\n', { mode: 0o755 });
  const pid = (nome) => {
    try {
      return Number(fs.readFileSync(path.join(cartella, nome), 'utf8').trim()) || null;
    } catch {
      return null;
    }
  };
  const vivo = (p) => {
    try {
      process.kill(p, 0);
      return true;
    } catch (e) {
      return e.code !== 'ESRCH';
    }
  };
  t.after(() => {
    for (const p of [pid('figlio.pid'), pid('claude.pid')]) {
      if (p && vivo(p)) try { process.kill(p, 'SIGKILL'); } catch { /* già chiuso */ }
    }
  });
  const ascoltiPrima = process.listenerCount('exit');
  const esito = await eseguiMcpList({ programma: finto, cartella, ambiente: { PATH: '/usr/bin:/bin', CARTELLA_PROVA: cartella }, tempoMs: 500, margineMs: 300 });
  assert.equal(esito.errore, 'tempo');
  const figlio = pid('figlio.pid');
  const claude = pid('claude.pid');
  assert.ok(figlio && claude, 'il finto ha fatto partire il suo figlio');
  // chiusi tutti e due (un processo appena ucciso può restare un attimo prima che lo raccolgano)
  for (let i = 0; i < 40 && (vivo(figlio) || vivo(claude)); i += 1) await aspetta(50);
  assert.equal(vivo(claude), false, '`claude` chiuso');
  assert.equal(vivo(figlio), false, 'il programma che aveva fatto partire è chiuso anche lui');
  // nessun ascolto lasciato sull'uscita del pannello
  assert.equal(process.listenerCount('exit'), ascoltiPrima);
});

test('quando finisce da solo, `claude mcp list` non lascia ascolti sull\'uscita del pannello', async () => {
  const ascoltiPrima = process.listenerCount('exit');
  const esegui = (programma, argomenti, opzioni, fatto) => {
    setTimeout(() => fatto(null, 'Checking MCP server health…\n', ''), 20);
    return { pid: 999999, kill() {} };
  };
  const esito = await eseguiMcpList({ programma: '/finto/claude', esegui });
  assert.equal(esito.errore, null);
  assert.equal(process.listenerCount('exit'), ascoltiPrima);
});

test('il lanciatore nel gruppo risponde come prima: l\'elenco, un\'uscita con errore, un Claude che non c\'è', { skip: process.platform === 'win32' ? 'su Windows è execFile' : false }, async (t) => {
  const cartella = cartellaTemporanea(t, 'configura-connettori-');
  const buono = path.join(cartella, 'claude-buono.sh');
  fs.writeFileSync(buono, '#!/bin/sh\necho "$1 $2"\necho "claude.ai Slack: https://mcp.slack.com/mcp - ✓ Connected"\n', { mode: 0o755 });
  const rotto = path.join(cartella, 'claude-rotto.sh');
  fs.writeFileSync(rotto, '#!/bin/sh\necho "mezzo elenco"\necho "errore" >&2\nexit 3\n', { mode: 0o755 });
  const ambiente = { PATH: '/usr/bin:/bin' };
  const ok = await eseguiMcpList({ programma: buono, cartella, ambiente });
  assert.equal(ok.errore, null);
  assert.equal(ok.uscita, 'mcp list\nclaude.ai Slack: https://mcp.slack.com/mcp - ✓ Connected\n');
  const male = await eseguiMcpList({ programma: rotto, cartella, ambiente });
  assert.deepEqual(male, { uscita: 'mezzo elenco\n', errore: 'fallito' });
  const manca = await eseguiMcpList({ programma: path.join(cartella, 'non-esiste'), cartella, ambiente });
  assert.deepEqual(manca, { uscita: '', errore: 'claude' });
});

test('B5: il nome di un connettore con dentro una chiave non la porta né nella proposta né nella pagina', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const CHIAVE = 'sk_live_ZzFintaB5Chiave0123456789abcdefXYZ';
  const finto = claudeCheConta(`Checking MCP server health…\n\nstripe ${CHIAVE}: https://mcp.stripe.com/mcp - ✓ Connected\n`);
  const p = await cerca({ config: casa.config, ...opzioni, comeClaude: finto.comeClaude, connettori: true });
  const voce = p.voci.find((v) => v.tipo === 'connettore');
  assert.ok(voce, 'il connettore c\'è');
  assert.match(voce.nome, /^stripe /);
  const pezzo = CHIAVE.slice(8, 20).toLowerCase();
  assert.ok(!JSON.stringify(p).toLowerCase().includes(pezzo), 'nella proposta nessun pezzo della chiave (nemmeno nell\'id)');
  const file = fs.readFileSync(path.join(casa.config.cartellaDati, 'configura-proposta.json'), 'utf8').toLowerCase();
  assert.ok(!file.includes(pezzo), 'nel file della proposta nemmeno');
  const pagina = JSON.stringify(propostaPerLaPagina(casa.config.cartellaDati)).toLowerCase();
  assert.ok(!pagina.includes(pezzo), 'nella pagina nemmeno');
  // una proposta scritta prima della correzione: la pagina toglie comunque la chiave dal nome
  const vecchia = JSON.parse(fs.readFileSync(path.join(casa.config.cartellaDati, 'configura-proposta.json'), 'utf8'));
  vecchia.voci.find((v) => v.tipo === 'connettore').nome = `stripe ${CHIAVE}`;
  fs.writeFileSync(path.join(casa.config.cartellaDati, 'configura-proposta.json'), JSON.stringify(vecchia));
  assert.ok(!JSON.stringify(propostaPerLaPagina(casa.config.cartellaDati)).includes(CHIAVE.slice(8, 20)));
});
