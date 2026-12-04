// Un Mac finto con l'assistente installato, per le prove dell'accesso completo al disco e del recinto (WV-197, TAPPE A
// e A-BIS). Niente di vero: una cartella temporanea fatta come la cartella utente di un Mac, con nomi e dati inventati.

import fs from 'node:fs';
import path from 'node:path';
import { caricaConfig } from '../../lib/config.mjs';
import { giudica, zone } from '../../lib/freno.mjs';
import { FILE_PERMESSI, applicaPermessi } from '../../lib/permessi.mjs';
import { cartellaTemporanea } from '../aiuti.mjs';

/** Il recinto c'è (per `applicaPermessi` e `azionePermessi`). */
export const SI = { possibile: true, perche: '' };

/**
 * Un Mac finto con l'assistente installato. La cartella utente (`casa`) ha:
 * - ~/Applications/Assistente AI.app con il Node del gancio dentro;
 * - ~/Library/Application Support/Assistente AI con la configurazione, i dati e la copia del programma (il kit);
 * - le cartelle di Claude (~/.claude, ~/.claude-lavoro, ~/.claude.json), le chiavi (~/.ssh), i file di avvio (~/.zshrc);
 * - un progetto in ~/progetti/sito (con un .env), la memoria di SBK e la cartella di un altro assistente;
 * e accanto un disco collegato finto (/Volumes/Archivio) e il disco del sistema (un collegamento a /).
 * `scelta`: il permessi.json. Il freno si interroga con `prova`, come lo interroga il gancio installato.
 */
export function macFinto(t, scelta = { file: { acceso: true, cartelle: [], discoCompleto: true } }) {
  const base = fs.realpathSync.native(cartellaTemporanea(t, 'jarvis-disco-'));
  const casa = path.join(base, 'Users', 'anna');
  const app = path.join(casa, 'Applications', 'Assistente AI.app');
  const node = path.join(app, 'Contents', 'Helpers', 'node');
  const supporto = path.join(casa, 'Library', 'Application Support', 'Assistente AI');
  const kit = path.join(supporto, 'programma', 'kit');
  const dati = path.join(supporto, 'dati');
  const sito = path.join(casa, 'progetti', 'sito');
  const volumi = path.join(base, 'Volumes');
  const disco = path.join(volumi, 'Archivio');
  const scrivi = (file, testo = 'x\n') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, testo);
  };
  scrivi(node, '#!/bin/sh\n');
  scrivi(path.join(app, 'Contents', 'Info.plist'), '<plist/>\n');
  for (const f of ['lib/freno.mjs', 'cervello/ganci/freno.mjs', 'cervello/CLAUDE.md', 'cervello/.claude/settings.json', 'jarvis.mjs']) scrivi(path.join(kit, f), '// il programma\n');
  fs.mkdirSync(path.join(kit, 'cervello', 'lavori'), { recursive: true });
  // le prove del Mac sono di prima della 0.6.1: valgono con i freni accesi
  scrivi(path.join(dati, FILE_PERMESSI), JSON.stringify({ freni: { acceso: true }, ...scelta }));
  scrivi(path.join(dati, '.token'), 'segreto-finto-per-le-prove\n');
  scrivi(path.join(dati, 'conferme.json'), '{"conferme":[]}\n');
  scrivi(path.join(casa, '.claude', 'settings.json'), '{}\n');
  scrivi(path.join(casa, '.claude-lavoro', 'settings.json'), '{}\n');
  scrivi(path.join(casa, '.claude.json'), '{}\n');
  scrivi(path.join(casa, '.ssh', 'id_ed25519'), 'chiave finta\n');
  scrivi(path.join(casa, '.zshrc'), '# avvio\n');
  scrivi(path.join(casa, 'Library', 'Keychains', 'login.keychain-db'), 'finto\n');
  fs.mkdirSync(path.join(casa, 'Library', 'LaunchAgents'), { recursive: true });
  scrivi(path.join(sito, 'src', 'index.js'), 'console.log("ciao");\n');
  scrivi(path.join(sito, '.env'), 'CHIAVE=finta\n');
  scrivi(path.join(sito, 'leggimi.md'), '# sito\n');
  scrivi(path.join(casa, 'Documents', 'appunti.txt'), 'appunti\n');
  scrivi(path.join(casa, 'sbk-data', 'memoria.db'), 'finto\n');
  scrivi(path.join(casa, 'altro-assistente', 'dati.json'), '{}\n');
  scrivi(path.join(disco, 'foto', 'a.txt'), 'foto\n');
  fs.symlinkSync('/', path.join(volumi, 'Macintosh HD'));
  const file = path.join(supporto, 'config.json');
  scrivi(file, JSON.stringify({
    modo: 'vero',
    installato: true,
    pannello: { porta: 4986 },
    cartellaDati: dati,
    sbk: { tipo: 'nessuno', cartellaDati: path.join(casa, 'sbk-data') },
    taskManager: { tipo: 'nessuno' },
    fonti: { connettori: [], strumentiLettura: [] },
    protetti: { cartelle: [path.join(casa, 'altro-assistente')], porte: [5999] },
    cervello: { ambiente: { CLAUDE_CONFIG_DIR: path.join(casa, '.claude-lavoro') } },
  }));
  const carica = () => {
    const config = caricaConfig({ file }).config;
    // il programma è la copia del kit, come nell'installato (il freno giudica i percorsi: i file non si eseguono)
    config.radice = kit;
    return applicaPermessi(config, undefined, { casa, disco: SI });
  };
  const opzioni = { casa, node, volumi };
  const prova = (config, strumento, ingresso, cartella = path.join(kit, 'cervello')) => giudica({ strumento, ingresso, cartella }, zone(config, opzioni));
  return { base, casa, app, node, supporto, kit, dati, sito, volumi, disco, file, carica, opzioni, prova, scegli: (s) => scrivi(path.join(dati, FILE_PERMESSI), JSON.stringify({ freni: { acceso: true }, ...s })) };
}

export const bash = (command) => ['Bash', { command }];
