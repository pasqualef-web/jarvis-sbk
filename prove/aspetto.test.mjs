// Prove delle scelte di aspetto: le regole pure (colori che si leggono, griglia della home, nomi, immagini) e il file
// nella cartella dati che le tiene.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FORME, MASSIMO_RIQUADRI, MISURE, PALETTE, PROPOSTA, RIQUADRI, TEMI, aspettoPieno, caselleVuote, coloriDi, contrasto,
  homePulita, immagineBuona, leggibile, nomePulito, nomeRiquadro, posiziona, svgForma, testoSopra,
} from '../pannello/pubblico/aspetto.js';
import { applicaAspetto, controllaCambi, leggiScelte, pngInIco, salvaScelte } from '../lib/aspetto.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

test('ogni colore proposto si legge su ognuno degli sfondi dei due temi, e anche un colore qualunque diventa leggibile', () => {
  for (const tema of Object.values(TEMI)) {
    for (const p of PALETTE) {
      const { accento, suAccento } = coloriDi(p.id, tema.id);
      for (const sfondo of tema.sfondi) assert.ok(contrasto(accento, sfondo) >= 4.5, `${p.id} su ${tema.id} ${sfondo}: ${contrasto(accento, sfondo).toFixed(2)}`);
      // il testo sopra un pulsante pieno di quel colore si legge anche lui
      assert.ok(contrasto(suAccento, accento) >= 4.5, `testo su ${p.id} (${tema.id})`);
    }
  }
  // un colore scuro sul tema scuro si schiarisce, uno chiaro sul tema chiaro si scurisce, finché si legge
  for (const [colore, tema] of [['#000080', 'scuro'], ['#ffff00', 'chiaro'], ['#808080', 'scuro'], ['#808080', 'chiaro']]) {
    const buono = leggibile(colore, tema);
    for (const sfondo of TEMI[tema].sfondi) assert.ok(contrasto(buono, sfondo) >= 4.5, `${colore} su ${tema}`);
  }
  assert.equal(leggibile('#22c55e', 'scuro'), '#22c55e', 'un colore che si legge già resta com\'è');
  // quello che non è un colore diventa il primo della tavolozza; un tema sconosciuto vale come lo scuro
  assert.equal(leggibile('rosso', 'scuro'), PALETTE[0].scuro);
  assert.deepEqual(coloriDi('verde', 'toString'), coloriDi('verde', 'scuro'));
  assert.equal(testoSopra('#ffffff'), '#06130b');
  assert.equal(testoSopra('#1d4ed8'), '#ffffff');
});

test('le forme dell\'icona: un SVG decorativo, senza niente che arrivi da fuori', () => {
  assert.ok(FORME.length >= 4);
  for (const f of FORME) {
    const svg = svgForma(f.id);
    assert.match(svg, /^<svg class="forma" viewBox="0 0 32 32" width="32" height="32" focusable="false" aria-hidden="true">/);
    assert.doesNotMatch(svg, /href|url\(|<script|on[a-z]+=|style=/i, f.id);
  }
  assert.equal(svgForma('inventata'), svgForma(FORME[0].id));
});

test('l\'immagine propria: solo PNG, WebP o JPEG in base64 e piccola', () => {
  assert.equal(immagineBuona('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(immagineBuona('data:image/webp;base64,UklGRg=='), true);
  assert.equal(immagineBuona('data:image/jpeg;base64,/9j/4AAQ'), true);
  for (const no of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/gif;base64,R0lGOD', 'https://esempio.example/a.png', 'data:image/png;base64,<script>',
    `data:image/png;base64,${'A'.repeat(70000)}`, null, 12, {}]) {
    assert.equal(immagineBuona(no), false, String(no).slice(0, 40));
  }
});

test('i nomi: una riga, lettere e numeri, al massimo 30 caratteri; il resto non passa', () => {
  assert.equal(nomePulito('  Orsa  '), 'Orsa');
  assert.equal(nomePulito('Marta  Ricci'), 'Marta Ricci');
  assert.equal(nomePulito('D\'Amico'), 'D\'Amico');
  assert.equal(nomePulito('Zoë-2'), 'Zoë-2');
  for (const no of ['', ' ', '<b>x</b>', '-x', '"Orsa"', 'x'.repeat(31), 'a/b', 12, null]) assert.equal(nomePulito(no), '', String(no));
  assert.equal(nomePulito('due\nrighe'), 'due righe', 'gli a capo diventano spazi: resta una riga');
});

test('la griglia della home: l\'ordine dell\'elenco è l\'ordine di lettura, i buchi restano, niente si sovrappone', () => {
  const q = (tipo, misura) => ({ tipo, misura });
  // frase larga, riunioni alto, chat alto, decidere largo: la proposta su quattro colonne
  assert.deepEqual(posiziona(PROPOSTA).map((x) => [x.tipo, x.riga, x.colonna, x.larghezza, x.altezza]),
    [['frase', 1, 1, 2, 1], ['riunioni', 1, 3, 1, 2], ['chat', 1, 4, 1, 2], ['decidere', 2, 1, 2, 1]]);
  // spostare un riquadro grande «prima» o «dopo» si vede sempre (non torna dove era)
  const a = posiziona([q('frase', 'piccolo'), q('giorno', 'grande'), q('task', 'piccolo')]);
  const b = posiziona([q('giorno', 'grande'), q('frase', 'piccolo'), q('task', 'piccolo')]);
  assert.deepEqual(a.map((x) => `${x.tipo} ${x.riga}:${x.colonna}`), ['frase 1:1', 'giorno 1:2', 'task 1:4']);
  assert.deepEqual(b.map((x) => `${x.tipo} ${x.riga}:${x.colonna}`), ['giorno 1:1', 'frase 1:3', 'task 1:4']);
  // su due colonne un riquadro più largo si stringe alla griglia; nessuna casella è occupata due volte
  for (const colonne of [2, 4]) {
    for (let giro = 0; giro < 200; giro += 1) {
      const scelti = RIQUADRI.filter((_, i) => (giro * 7 + i * 3) % 5 !== 0).map((r, i) => q(r.id, MISURE[(giro + i) % MISURE.length].id));
      const messi = posiziona(scelti, colonne);
      const occupate = new Set();
      for (const x of messi) {
        assert.ok(x.colonna + x.larghezza - 1 <= colonne);
        for (let y = x.riga; y < x.riga + x.altezza; y += 1) {
          for (let c = x.colonna; c < x.colonna + x.larghezza; c += 1) {
            assert.equal(occupate.has(`${y}:${c}`), false, `${colonne} colonne, giro ${giro}: ${x.tipo} su ${y}:${c}`);
            occupate.add(`${y}:${c}`);
          }
        }
      }
      // le caselle vuote sono proprio quelle che restano
      const vuote = caselleVuote(messi, colonne);
      for (const v of vuote) assert.equal(occupate.has(`${v.riga}:${v.colonna}`), false);
    }
  }
  // la home vuota: due righe di zone con il «+»
  assert.equal(caselleVuote([], 4).length, 8);
  assert.equal(caselleVuote([], 2).length, 4);
});

test('la home salvata si ripulisce: riquadri conosciuti, una volta sola, misura che c\'è, al massimo sedici', () => {
  assert.deepEqual(homePulita([{ tipo: 'frase', misura: 'largo' }, { tipo: 'frase', misura: 'alto' }, { tipo: 'inventato', misura: 'largo' },
    { tipo: 'chat', misura: 'enorme' }, null, 'x', { tipo: '__proto__' }, { tipo: 'constructor', misura: 'largo' }]),
  [{ tipo: 'frase', misura: 'largo' }, { tipo: 'chat', misura: 'alto' }]);
  assert.deepEqual(homePulita('non un elenco'), []);
  assert.ok(homePulita(RIQUADRI.map((r) => ({ tipo: r.id, misura: 'piccolo' }))).length <= MASSIMO_RIQUADRI);
  assert.equal(nomeRiquadro('chat', 'Orsa'), 'Chat con Orsa');
  // nel catalogo ogni riquadro ha un nome, una riga che dice a cosa serve e una misura con cui entra
  for (const r of RIQUADRI) {
    assert.ok(r.nome && r.serve && MISURE.some((m) => m.id === r.misura), r.id);
    assert.doesNotMatch(r.serve, /memoria|SBK|Jarvis/, r.id);
  }
});

test('l\'aspetto pieno: senza scelte i valori neutri, e quello che non va si ignora', () => {
  assert.deepEqual(aspettoPieno({}, { nome: 'Assistente', persona: 'Tu', accento: '#22c55e' }), {
    assistente: 'Assistente', sceltoNome: false, persona: '', tema: 'scuro', accento: 'verde', colori: coloriDi('verde', 'scuro'),
    icona: { forma: FORME[0].id, immagine: null }, home: { composta: false, riquadri: [] }, benvenuto: { fatto: false, chiuso: false },
  });
  const strane = aspettoPieno({ assistente: '<b>', tema: 'toString', accento: 'constructor', icona: { forma: 'x', immagine: 'javascript:1' },
    home: { composta: 'sì', riquadri: 'x' }, benvenuto: { fatto: 'sì' } }, { nome: 'Assistente', accento: 'rosso' });
  assert.deepEqual([strane.assistente, strane.tema, strane.accento, strane.icona, strane.home, strane.benvenuto],
    ['Assistente', 'scuro', PALETTE[0].id, { forma: FORME[0].id, immagine: null }, { composta: false, riquadri: [] }, { fatto: false, chiuso: false }]);
  // un accento della configurazione che non è fra quelli proposti resta, reso leggibile
  assert.equal(aspettoPieno({}, { accento: '#123456' }).accento, '#123456');
  assert.ok(contrasto(aspettoPieno({}, { accento: '#123456' }).colori.accento, TEMI.scuro.sfondi[0]) >= 4.5);
});

test('i cambi si controllano tutti prima di salvare, si sommano a quelli di prima e il campo dell\'icona non si salva', () => {
  const prima = { assistente: 'Orsa', tema: 'chiaro', icona: { forma: 'rombo', immagine: 'data:image/png;base64,AAAA' } };
  assert.deepEqual(controllaCambi(prima, { accento: 'rosa', icona: { immagine: null }, ico: 'data:image/png;base64,AAAA' }),
    { assistente: 'Orsa', tema: 'chiaro', accento: 'rosa', icona: { forma: 'rombo' } });
  assert.deepEqual(controllaCambi(prima, { assistente: '' }), { tema: 'chiaro', icona: prima.icona });
  assert.deepEqual(controllaCambi({}, { benvenuto: { chiuso: true } }), { benvenuto: { chiuso: true } });
  assert.deepEqual(controllaCambi({ benvenuto: { chiuso: true } }, { benvenuto: { fatto: true, altro: 1 } }), { benvenuto: { chiuso: true, fatto: true } });
  for (const cattivi of [null, [], 'x', { tema: 'blu' }, { home: { riquadri: 'x' } }, { home: null }, { icona: [] }, { benvenuto: 'sì' }]) {
    assert.throws(() => controllaCambi(prima, cattivi), (e) => e.http === 400 && typeof e.message === 'string', JSON.stringify(cattivi));
  }
});

test('le scelte stanno in aspetto.json nella cartella dati; la configurazione le prende tenendo da parte quelle di base', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ cartellaDati: 'dati', persona: 'Tu' }, cartella);
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  assert.deepEqual(leggiScelte(config.cartellaDati), {});
  assert.equal(config.nome, 'Assistente');
  salvaScelte(config.cartellaDati, { assistente: 'Orsa', persona: 'Marta' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'aspetto.json'), 'utf8')), { assistente: 'Orsa', persona: 'Marta' });
  applicaAspetto(config);
  assert.deepEqual([config.nome, config.persona, config.base.nome, config.base.persona], ['Orsa', 'Marta', 'Assistente', 'Tu']);
  // tolto il nome, si torna a quello di base (non a quello scelto prima)
  salvaScelte(config.cartellaDati, { assistente: '', persona: '' });
  applicaAspetto(config);
  assert.deepEqual([config.nome, config.persona], ['Assistente', 'Tu']);
  // un file rovinato vale come nessuna scelta
  fs.writeFileSync(path.join(config.cartellaDati, 'aspetto.json'), '[1, 2');
  assert.deepEqual(leggiScelte(config.cartellaDati), {});
});

test('l\'icona del Desktop nella configurazione: un file .ico, mai dentro una cartella protetta', (t) => {
  const cartella = cartellaTemporanea(t);
  assert.equal(normalizzaConfig({}, cartella).icona, null);
  assert.equal(normalizzaConfig({ icona: 'icona/assistente.ico' }, cartella).icona, path.join(cartella, 'icona', 'assistente.ico'));
  assert.throws(() => normalizzaConfig({ icona: 'icona/assistente.png' }, cartella), /«icona» è il file \.ico/);
  const protetta = path.join(cartella, 'protetta');
  assert.throws(() => normalizzaConfig({ icona: path.join(protetta, 'a.ico'), protetti: { cartelle: [protetta], porte: [] } }, cartella), /cartella protetta/);
});

test('un PNG diventa un .ico con il PNG dentro così com\'è; il resto si ferma', () => {
  const png = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(256, 16);
  png.writeUInt32BE(256, 20);
  const ico = pngInIco(png);
  assert.deepEqual([...ico.subarray(0, 8)], [0, 0, 1, 0, 1, 0, 0, 0], '256 si scrive 0');
  assert.equal(ico.readUInt32LE(14), png.length);
  assert.equal(ico.readUInt32LE(18), 22);
  assert.ok(ico.subarray(22).equals(png));
  assert.throws(() => pngInIco(Buffer.from('non un png, abbastanza lungo')), /deve essere un PNG/);
  assert.throws(() => pngInIco('x'), /deve essere un PNG/);
});
