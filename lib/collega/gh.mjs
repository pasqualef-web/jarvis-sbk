// GitHub nell'assistente installato con il `gh` già collegato su questo computer: la strada accanto al token
// («fine-grained») nella scheda di GitHub. Accende quello che prima si scriveva a mano in configurazione,
// `fonti.github = { attivo: true, comando: [<percorso di gh>] }`: le PR le legge il giro con `gh`, sempre e solo in
// lettura (lib/github.mjs, che controlla ogni comando prima di lanciarlo).
//
// Una strada alla volta: con `gh` acceso il token, se c'è, resta salvato ma non si usa; collegando di nuovo il token
// (`/api/diretta`) `gh` si spegne. Se la configurazione della persona ha già `fonti.github` acceso, vince lei e da qui
// non si cambia niente.
//
// Il file nella cartella dati: github-gh.json  { acceso, comando: [percorso di gh], chi, dal }

import { execFile } from 'node:child_process';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';

export const FILE_GH = 'github-gh.json';
const ACCOUNT = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

const istante = (valore) => (typeof valore === 'string' && !Number.isNaN(Date.parse(valore)) ? new Date(valore).toISOString() : null);

function pulito(grezzo) {
  const o = oggetto(grezzo);
  const comando = Array.isArray(o?.comando) && o.comando.length === 1 && typeof o.comando[0] === 'string' && path.isAbsolute(o.comando[0]) ? [o.comando[0]] : null;
  return {
    acceso: o?.acceso === true && Boolean(comando),
    comando,
    chi: typeof o?.chi === 'string' && ACCOUNT.test(o.chi) ? o.chi : '',
    dal: istante(o?.dal),
  };
}

/** La scelta come sta nel file, pulita. */
export function leggiGh(cartellaDati) {
  return pulito(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_GH), null) : null);
}

function salva(cartellaDati, nuovo) {
  if (!cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return pulito(aggiornaJson(path.join(cartellaDati, FILE_GH), {}, () => pulito(nuovo)));
}

/** L'account dall'uscita di `gh auth status` («Logged in to github.com account nome» o, nei gh di prima, «as nome»). */
export function accountDa(uscita) {
  const m = String(uscita ?? '').match(/Logged in to github\.com (?:account|as) ([A-Za-z0-9-]+)/);
  return m && ACCOUNT.test(m[1]) ? m[1] : '';
}

/**
 * C'è `gh` ed è entrato in github.com? Lancia `gh auth status --hostname github.com` (non cambia niente e non stampa
 * il token), con un tempo massimo. Torna anche l'account, se `gh` lo dice.
 * @returns {Promise<{ esito: 'ok'|'fuori'|'manca'|'errore', chi?: string, messaggio: string }>}
 */
export function provaGh({ programma, ambiente = process.env, esegui = execFile, tempoMs = 20000 }) {
  return new Promise((risolvi) => {
    if (!programma) {
      risolvi({ esito: 'manca', messaggio: 'Su questo computer non trovo gh, il programma di GitHub: usa la strada «Con un token tuo».' });
      return;
    }
    let finito = false;
    const fine = (esito) => {
      if (finito) return;
      finito = true;
      clearTimeout(scadenza);
      risolvi(esito);
    };
    let figlio = null;
    const scadenza = setTimeout(() => {
      try {
        figlio?.kill('SIGKILL');
      } catch {
        // già chiuso
      }
      fine({ esito: 'errore', messaggio: 'gh non ha risposto in tempo: riprova fra poco.' });
    }, tempoMs);
    scadenza.unref?.();
    try {
      figlio = esegui(programma, ['auth', 'status', '--hostname', 'github.com'], { env: ambiente, windowsHide: true, maxBuffer: 256 * 1024, encoding: 'utf8' }, (errore, uscita, sbagli) => {
        const tutto = `${uscita ?? ''}\n${sbagli ?? ''}`;
        if (errore?.code === 'ENOENT') {
          fine({ esito: 'manca', messaggio: 'Su questo computer non trovo gh, il programma di GitHub: usa la strada «Con un token tuo».' });
          return;
        }
        if (errore) {
          fine({ esito: 'fuori', messaggio: 'gh c\'è, ma non è entrato in GitHub (o il login è scaduto): usa la strada «Con un token tuo», oppure entra con gh e premi di nuovo.' });
          return;
        }
        const chi = accountDa(tutto);
        fine({ esito: 'ok', chi, messaggio: `gh è entrato in GitHub${chi ? ` con l'account ${chi}` : ''}.` });
      });
    } catch {
      fine({ esito: 'manca', messaggio: 'Non riesco a far partire gh su questo computer: usa la strada «Con un token tuo».' });
    }
  });
}

/** Accende la strada con `gh` (dopo una `provaGh` andata bene). */
export function usaGh(cartellaDati, { programma, chi = '' }, adesso = new Date()) {
  if (!programma || !path.isAbsolute(programma)) throw new ErroreJarvis('Non trovo il percorso di gh.', { http: 400 });
  return salva(cartellaDati, { acceso: true, comando: [programma], chi, dal: adesso.toISOString() });
}

/** Spegne la strada con `gh`: le PR non si leggono più con gh (il token, se c'è, torna a leggerle). */
export function smettiGh(cartellaDati) {
  const prima = leggiGh(cartellaDati);
  return salva(cartellaDati, { ...prima, acceso: false });
}

/**
 * Mette la scelta nella configurazione già letta (la cambia sul posto). La configurazione della persona vince: se ha
 * già `fonti.github` acceso, non si tocca. Si può chiamare di nuovo dopo un cambio: riparte da quella della persona.
 */
export function applicaGh(config, scelta = null) {
  if (!config?.fonti?.github) return config;
  if (!oggetto(config.githubDellaPersona)) config.githubDellaPersona = { ...config.fonti.github };
  const suo = config.githubDellaPersona;
  const s = config.installato === true && config.modo === 'vero' ? scelta ?? leggiGh(config.cartellaDati) : null;
  if (s?.acceso && suo.attivo !== true) {
    config.fonti.github = { attivo: true, comando: [...s.comando] };
    config.githubDalPannello = true;
  } else {
    config.fonti.github = { ...suo, comando: Array.isArray(suo.comando) ? [...suo.comando] : suo.comando };
    config.githubDalPannello = false;
  }
  return config;
}

/**
 * Per la pagina (solo nell'assistente installato): se `gh` c'è su questo computer, se la strada è accesa (dal
 * pannello o dalla configurazione) e con quale account.
 */
export function ghPerLaPagina(config, { trovato }) {
  const s = leggiGh(config.cartellaDati);
  const daConfigurazione = config.githubDellaPersona?.attivo === true || (config.fonti?.github?.attivo === true && config.githubDalPannello !== true);
  return {
    trovato: trovato === true,
    acceso: config.fonti?.github?.attivo === true,
    daConfigurazione,
    chi: config.githubDalPannello === true ? s.chi : '',
    dal: config.githubDalPannello === true ? s.dal : null,
  };
}
