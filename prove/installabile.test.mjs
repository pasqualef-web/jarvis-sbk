// Prove dell'installabile per Windows senza costruirlo: la configurazione che scrive `avvia.mjs --installato`, i passi
// «Per cominciare» dell'installato, e i file della cartella windows/ coerenti fra loro (porta, cartella, icona, Node
// controllato con l'impronta, icona di base valida). La prova vera (installa, primo avvio, benvenuto, disinstalla) si
// fa dopo la costruzione: README, «L'installabile per Windows».

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PORTA_INSTALLATO, preparaInstallato } from '../avvia.mjs';
import { RADICE, caricaConfig } from '../lib/config.mjs';
import { primoAvvio } from '../lib/primoavvio.mjs';
import { ico } from '../windows/icona.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const leggi = (f) => fs.readFileSync(path.join(RADICE, 'windows', f), 'utf8');

test('--installato: la configurazione nella cartella dell\'assistente, dati veri, senza SBK, la sua porta e l\'icona; mai riscritta', (t) => {
  const casa = path.join(cartellaTemporanea(t), 'Assistente AI');
  const file = preparaInstallato(casa);
  assert.equal(file, path.join(casa, 'config.json'));
  const { config } = caricaConfig({ file });
  assert.deepEqual([config.modo, config.installato, config.porta, config.sbk.tipo, config.taskManager.tipo], ['vero', true, PORTA_INSTALLATO, 'nessuno', 'nessuno']);
  assert.equal(config.cartellaDati, path.join(casa, 'dati'));
  assert.equal(config.icona, path.join(casa, 'assistente.ico'));
  assert.equal(config.nome, 'Assistente');
  // la porta non è quella di nessun altro pannello che può girare su questo PC
  assert.ok(![4977, 4990, 4991].includes(PORTA_INSTALLATO));
  // una configurazione che c'è già (magari cambiata a mano) non si tocca
  fs.writeFileSync(file, JSON.stringify({ modo: 'vero', installato: true, pannello: { porta: 4986 }, cartellaDati: path.join(casa, 'dati'), sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' } }));
  preparaInstallato(casa);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pannello.porta, 4986);
  // senza installabile il segno non c'è
  assert.equal(caricaConfig({ file: path.join(RADICE, 'config.esempio.json') }).config.installato, false);
});

test('--installato senza la cartella dell\'assistente non parte, e dice perché', () => {
  let uscita = '';
  try {
    execFileSync(process.execPath, [path.join(RADICE, 'avvia.mjs'), '--installato'], { env: { ...process.env, JARVIS_SBK_CASA: '', TELEGRAM_MCP_AUTOSTART: 'false' }, encoding: 'utf8', stdio: 'pipe', timeout: 20000 });
  } catch (e) {
    uscita = `${e.stdout}${e.stderr}`;
    assert.equal(e.status, 2);
  }
  assert.match(uscita, /«--installato» vuole in JARVIS_SBK_CASA il percorso completo della cartella dell'assistente/);
});

test('Per cominciare, nell\'installato: chi sei, una fonte collegata, la prima lettura; niente terminale né file da scrivere', () => {
  const config = { modo: 'vero', installato: true, persona: 'Tu', fonti: {}, sbk: { tipo: 'nessuno' } };
  const adesso = new Date('2026-03-12T09:00:00Z');
  const vuoto = primoAvvio({ config, dirette: { slack: { collegata: false }, posta: { collegata: false }, calendario: { collegata: false } }, adesso });
  assert.deepEqual(vuoto.passi.map((p) => [p.chiave, p.fatto]), [['persona', false], ['collega', false], ['lettura', false]]);
  assert.equal(vuoto.totale, 3);
  for (const p of vuoto.passi) assert.doesNotMatch(p.come, /config|node |README|terminale|--/, p.chiave);
  const collegata = primoAvvio({ config: { ...config, persona: 'Marta' }, dirette: { slack: { collegata: true, letta: null } }, adesso });
  assert.deepEqual(collegata.passi.map((p) => p.fatto), [true, true, false]);
  const letta = primoAvvio({ config: { ...config, persona: 'Marta' }, dirette: { calendario: { collegata: true, letta: '2026-03-12T08:00:00Z' } }, adesso });
  assert.equal(letta.fatti, 3);
  // senza lo stato delle fonti (non si legge): niente è fatto, ma niente si rompe
  assert.equal(primoAvvio({ config, dirette: null, adesso }).fatti, 0);
  // fuori dall'installato i passi restano quelli di sempre
  assert.equal(primoAvvio({ config: { ...config, installato: false }, adesso }).passi[0].come, 'scrivi il tuo nome in config.vero.json, alla voce «persona», e riaccendi');
});

test('i file dell\'installabile dicono le stesse cose: cartella, porta, icona, avviatore; solo per l\'utente, senza amministratore', () => {
  const iss = leggi('installabile.iss');
  const avviatore = leggi('Avviatore.cs');
  assert.match(iss, /^PrivilegesRequired=lowest$/m);
  assert.match(iss, /^DefaultDirName=\{autopf\}\\\{#AppName\}$/m);
  // nome e AppId di base sono quelli della 0.1.0: installata sopra, la aggiorna (la variante di prova li cambia)
  assert.match(iss, /^#ifndef AppName\r?\n\s+#define AppName "Assistente AI"\r?\n#endif$/m);
  assert.match(iss, /^#ifndef AppGuid\r?\n\s+#define AppGuid "5B0E2C7A-3F4D-4C1B-9E2A-7D6F1A8C4B90"\r?\n#endif$/m);
  assert.match(iss, /^#define AppExe "AssistenteAI\.exe"$/m);
  // l'icona del collegamento sta nella cartella dell'assistente, dove la scrive il pannello (config.icona)
  assert.equal((iss.match(/IconFilename: "\{localappdata\}\\\{#AppName\}\\assistente\.ico"/g) || []).length, 2);
  assert.match(iss, /Source: "\{#Cartella\}\\assistente\.ico"; DestDir: "\{localappdata\}\\\{#AppName\}"; Flags: onlyifdoesntexist/);
  // l'aggiornamento: prima di cambiare i file chiude la finestra e spegne il pannello con l'avviatore che c'è
  assert.match(iss, /function PrepareToInstall[\s\S]*ExpandConstant\('\{app\}\\\{#AppExe\}'\)[\s\S]*Exec\(Vecchio, '\/ferma'/);
  assert.doesNotMatch(iss, /PrepareToInstall[\s\S]*(DelTree|DeleteFile)/, 'l\'aggiornamento non cancella niente');
  // alla disinstallazione: prima si spegne il pannello, poi via anche configurazione, dati e fonti collegate
  assert.match(iss, /\[UninstallRun\](\r?\n;[^\n]*)*\r?\nFilename: "\{app\}\\\{#AppExe\}"; Parameters: "\/ferma"; Flags: runhidden waituntilterminated/);
  assert.match(iss, /\[UninstallDelete\]\r?\nType: filesandordirs; Name: "\{localappdata\}\\\{#AppName\}"/);
  // l'avviatore: stessa cartella, stessa porta di avvia.mjs, Node e kit dentro l'installazione, senza finestra
  assert.match(avviatore, /const string NomeCartella = "Assistente AI";/);
  assert.match(avviatore, new RegExp(`const int PortaDiBase = ${PORTA_INSTALLATO};`));
  assert.match(avviatore, /avvia\.mjs"\) \+ "\\" --installato"/);
  assert.match(avviatore, /p\.CreateNoWindow = true;/);
  assert.match(avviatore, /"\/ferma"/);
  // nessun indirizzo esterno nell'avviatore: apre solo la pagina locale
  assert.deepEqual([...avviatore.matchAll(/https?:\/\/[^"\s]+/g)].map((m) => m[0]).filter((u) => !u.startsWith('http://127.0.0.1:')), []);
  // la variante di prova ha cartella e porta sue: una prova vera non tocca mai l'assistente installato
  const prova = avviatore.match(/#if PROVA\r?\n\s+const string NomeCartella = "([^"]+)";\r?\n\s+const int PortaDiBase = (\d+);/);
  assert.ok(prova, 'la variante di prova');
  assert.notEqual(prova[1], 'Assistente AI');
  assert.ok(![4977, 4985, 4990, 4991].includes(Number(prova[2])), prova[2]);
});

test('la finestra: l\'assistente si apre in una finestra sua, mai in una scheda del browser, e l\'indirizzo locale non si vede', () => {
  const avviatore = leggi('Avviatore.cs');
  const finestra = leggi('Finestra.cs');
  // l'avviatore apre la finestra; nessun Process.Start della pagina col browser di sempre
  assert.match(avviatore, /return Finestra\.Apri\("http:\/\/127\.0\.0\.1:" \+ portaAperta \+ "\/", casa\);/);
  assert.doesNotMatch(avviatore, /new ProcessStartInfo\("http/);
  assert.match(avviatore, /Finestra\.Chiudi\(casa\);/, '/ferma chiude anche la finestra');
  // WebView2 senza barra di stato, strumenti per sviluppatori, password salvate e pagina d'errore del browser
  for (const r of [/IsStatusBarEnabled = false/, /AreDevToolsEnabled = false/, /IsPasswordAutosaveEnabled = false/, /IsGeneralAutofillEnabled = false/, /IsBuiltInErrorPageEnabled = false/]) assert.match(finestra, r);
  // il titolo è quello della pagina (il nome scelto), mai un indirizzo
  assert.match(finestra, /core\.DocumentTitleChanged \+=/);
  assert.match(finestra, /titolo\.Contains\("127\.0\.0\.1"\) \? "Assistente"/);
  // nella finestra si resta sulla pagina dell'assistente; i collegamenti verso fuori vanno nel browser, solo https
  assert.match(finestra, /e\.Cancel = true;\s+ApriFuori\(e\.Uri\);/);
  assert.match(finestra, /e\.Handled = true;\s+ApriFuori\(e\.Uri\);/);
  assert.match(finestra, /u\.Scheme != Uri\.UriSchemeHttps\) return;/);
  // il profilo della finestra sta nella cartella dell'assistente (la disinstallazione lo toglie con il resto)
  assert.match(finestra, /CoreWebView2Environment\.CreateAsync\(null, Path\.Combine\(casa, "finestra"\), opzioni\)/);
  // una sola finestra per cartella; senza WebView2, Edge in modalità applicazione (mai una scheda)
  assert.match(finestra, /new Mutex\(true, Nome\(casa\), out nuova\)/);
  assert.match(finestra, /"--app=\\"" \+ indirizzo/);
  // l'icona della finestra è quella del collegamento, e si aggiorna quando cambia
  assert.match(finestra, /new FileSystemWatcher\(casa, "assistente\.ico"\)/);
});

test('la costruzione: Node solo dal sito ufficiale e con la sua impronta, niente prove né configurazioni nel kit; lo script ha il BOM', () => {
  const grezzo = fs.readFileSync(path.join(RADICE, 'windows', 'costruisci.ps1'));
  assert.deepEqual([...grezzo.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'PowerShell 5.1 legge bene gli accenti solo con il BOM');
  const ps = grezzo.toString('utf8');
  assert.match(ps, /\$base = "https:\/\/nodejs\.org\/dist\/\$Node"/);
  assert.match(ps, /SHASUMS256\.txt/);
  assert.match(ps, /Get-FileHash \$fileZip -Algorithm SHA256/);
  assert.match(ps, /if \(\$calcolata -ne \$impronta\.ToLowerInvariant\(\)\)/);
  assert.match(ps, /ls-files -co --exclude-standard/, 'solo i file che git conosce: niente config.json, niente dati');
  assert.match(ps, /\$f -match '\^\(prove\|windows\)\/'/);
  assert.match(fs.readFileSync(path.join(RADICE, 'windows', '.gitignore'), 'utf8'), /^build\/$/m);
  assert.match(fs.readFileSync(path.join(RADICE, 'windows', '.gitignore'), 'utf8'), /^build-prova\/$/m);
  // WebView2: il pacchetto ufficiale, versione e impronta fissate, e ogni libreria firmata da Microsoft
  assert.match(ps, /^\$WebView2 = '\d+\.\d+\.\d+\.\d+'$/m);
  assert.match(ps, /^\$WebView2Impronta = '[0-9a-f]{64}'$/m);
  assert.match(ps, /https:\/\/api\.nuget\.org\/v3-flatcontainer\/microsoft\.web\.webview2\//);
  assert.match(ps, /\$firma\.Status -ne 'Valid' -or \$firma\.SignerCertificate\.Subject -notmatch '\^CN=Microsoft Corporation,'/);
  assert.match(ps, /\(Join-Path \$qui 'Avviatore\.cs'\) \(Join-Path \$qui 'Finestra\.cs'\)/);
});

test('l\'icona di base: un .ico con tre misure, ognuna un PNG quadrato', () => {
  const b = ico();
  assert.deepEqual([b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)], [0, 1, 3]);
  const lati = [];
  for (let n = 0; n < 3; n += 1) {
    const o = 6 + n * 16;
    const inizio = b.readUInt32LE(o + 12);
    const png = b.subarray(inizio, inizio + b.readUInt32LE(o + 8));
    assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20));
    lati.push(png.readUInt32BE(16));
  }
  assert.deepEqual(lati, [256, 48, 32]);
});
