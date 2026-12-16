// Il server del pannello. Ascolta solo su 127.0.0.1, dà alla pagina lo stato letto dai file e scrive su file
// le azioni della persona. Fuori chiede solo la scheda di una persona a SBK, in sola lettura, attraverso
// l'adattatore. Comandi ne lancia solo due, e solo dalla configurazione, mai dalla pagina: il controllo innocuo di
// una fonte («Verifica adesso») e la finestra con il login ufficiale di una fonte («Avvia il collegamento»), dove
// il login lo fa la persona. In più, solo sul Mac e solo con un indirizzo fisso, `open` sulla pagina «Accesso completo al
// disco» delle Impostazioni di sistema, quando la persona preme il tasto in «Cosa può fare»: la apre e basta, non cambia
// niente. E il tunnel del database a richiesta (lib/collega/tunnel.mjs): il comando che la persona ha scritto nella scheda
// del Database, senza shell, solo quando serve una lettura e la porta non risponde; si chiude dopo 5 minuti senza
// letture e quando il pannello si spegne. Le regole di sicurezza stanno in docs/CONTRATTO.md.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { frenoVerificato, statoCervello } from '../lib/cervello.mjs';
import { leggiCollegamenti, verificaFonte } from '../lib/collegamenti.mjs';
import { apriTerminale as apriTerminaleVero } from '../lib/terminale.mjs';
import { rispondiRichiesta } from '../lib/conferme.mjs';
import { ErroreJarvis, ErroreSbk } from '../lib/errori.mjs';
import { leggiStatoFonti, leggiTaskFonti, ultimiTaskFonti } from '../lib/fonti.mjs';
import { leggiRegistro, riassuntoDalDisco, storiaDaRegistro } from '../lib/sbk/ingresso.mjs';
import { primoAvvio } from '../lib/primoavvio.mjs';
import { conoscenzaDi, leggiConoscenza } from '../lib/sbk/conoscenza.mjs';
import { leggiRete, presentazioniPer, riassuntoRete } from '../lib/sbk/rete.mjs';
import { riunioniConSbk, sbkPerRiunioni } from '../lib/sbk/riunioni.mjs';
import { mattinoDaSbk } from '../lib/sbk/mattino.mjs';
import { avvisiDaJarvis } from '../lib/sbk/avvisi.mjs';
import { azioneMemoriaSbk, statoMemoriaSbk } from '../lib/sbk/collega-sbk.mjs';
import { arricchisciScheda, leggiMemoria, voceDellaMemoria } from '../lib/sbk/memoria.mjs';
import { cervelloPartito, leggiErroreCervello, leggiSveglia, leggiVita } from '../lib/sveglia.mjs';
import { giornoLocale } from '../lib/ore.mjs';
import { applicaAspetto, baseDi, icoDaPagina, leggiScelte, salvaScelte, scriviIconaDesktop } from '../lib/aspetto.mjs';
import { capito, collegataNelFile, creaLettoreDiretto, credenzialiDi, ioDalleDirette, provaDiretta, scollegaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import { azioneTunnel, creaGestoreTunnel, tunnelPerLaPagina } from '../lib/collega/tunnel.mjs';
import { prDalRiassunto } from '../lib/collega/github.mjs';
import { servizio } from '../lib/collega/servizi.mjs';
import { manifestSlack } from '../lib/collega/slack.mjs';
import {
  accendiCervello, ambienteDelCervello, chiediSpegnimentoCervello, claudeCodePronto, claudeCodeQui, comandoPerEntrare, fraseNonCollegato, loginClaudeCode,
  problemaCervello,
} from '../lib/accensione.mjs';
import { dimenticaArgomento, dimenticaPersona, dimenticaTutto, memoriaPerLaPagina } from '../lib/memoria.mjs';
import { arriviPerLaPagina, azioneArrivi } from '../lib/arrivi/pagina.mjs';
import { azioneStile, stilePerLaPagina } from '../lib/stile.mjs';
import { CONNETTORI, FONTI_CON_CLAUDE, applicaConnettori, chiediLettura, conClaude, conStradeClaude, connettoriPerLaPagina, ioDaiConnettori, leggiConnettori, scollegaConnettore, segnaVerifica, storiaDaiConnettori, verificaConnettore } from '../lib/collega/connettori.mjs';
import { diCosaSiOccupa } from '../lib/sbk/occupazioni.mjs';
import { azionePermessi, leggiPermessi, permessiPerLaPagina } from '../lib/permessi.mjs';
import { annullaInvio, applicaInvii, controlloreSlack, inviiPerLaPagina, inviiPuliti, maturaInvii, ricontrollaSlack, slackChiaveRotta, strumentiDiInvio } from '../lib/invii.mjs';
import { azioneSuMisura, chiudiOrdiniDi, suMisuraPerLaPagina, togliDallaHome } from '../lib/sumisura.mjs';
import { COMANDO_AGGIUNGI, TASK_MANAGER, applicaTaskManager, connettoreTask, fraseConnettoreMancante, leggiSceltaTask, provaConnettoreTask, salvaSceltaTask } from '../lib/collega/taskmanager.mjs';
import { RADICE, inviiDaFonti } from '../lib/config.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';
import { aRichiestaPerLaPagina, accendiARichiesta, applicaARichiesta, guardaConnettori, riprovaARichiesta, spegniARichiesta } from '../lib/collega/altri.mjs';
import { applicaGh, ghPerLaPagina, leggiGh, provaGh, smettiGh, usaGh } from '../lib/collega/gh.mjs';
import { ambientePulito } from '../cervello/sessione.mjs';
import { accountNellaConfigurazione, nomeCartella, testoPerAltraSessione } from '../lib/account-claude.mjs';
import { leggiJson, scriviJson } from '../lib/file.mjs';
import {
  cartelleAccount, chiaveDi, daRiprovare, ERRORI_LIMITE, ERRORI_LOGIN, FILE_CAMBIO, fermoFino, leggiLimiti, liberaSeLavora, prossimaRiprova, provaAccount,
  quandoTorna, RIPROVA_MS, scegliProssimo, assicuraFiducia, leggiRicordate, percheBreve, ricordaCartella, scriviAccount, scriviCambioAutomatico,
  segnaLimite, segnaRiprovato, togliLimite,
} from '../lib/scegli-account.mjs';
import { aspettoPieno } from './pubblico/aspetto.js';
// «Configurati da solo» e la barra del sync (lib/configura/): lo stato per la pagina e le azioni della persona
import { azioneConfigura, configuraPerLaPagina } from '../lib/configura/pannello.mjs';
import { MASSIMO_CORPO_MESSAGGIO, leggiImmagine, mandaMessaggio, togliTutteLeImmagini } from '../lib/immagini.mjs';
// la barra rapida dell'app per Mac (lib/barra.mjs): la sua scelta e la sua pagina (/barra)
import { azioneBarra, barraPerLaPagina } from '../lib/barra.mjs';

const PUBBLICO = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pubblico');
const MASSIMO_CORPO = 64 * 1024;
// sul Mac le frasi dicono «il Terminale» dove su Windows dicono «PowerShell»
const SU_MAC = process.platform === 'darwin';
const TERMINALE = SU_MAC ? 'il Terminale' : 'PowerShell';
const TIPI = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const SEGNAPOSTO_TOKEN = '<meta name="jarvis-token" content="">';
/** La pagina «Privacy e sicurezza → Accesso completo al disco» delle Impostazioni di sistema del Mac. */
export const INDIRIZZO_ACCESSO_DISCO = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles';

/** Apre un indirizzo delle Impostazioni di sistema con `open`, senza shell. Solo indirizzi che cominciano così. */
function apriImpostazioniVero(indirizzo) {
  if (!String(indirizzo).startsWith('x-apple.systempreferences:')) throw new ErroreJarvis('Indirizzo non permesso.', { http: 400 });
  return new Promise((risolvi, rifiuta) => {
    execFile('/usr/bin/open', [indirizzo], { timeout: 15000, windowsHide: true }, (errore) => {
      if (errore) rifiuta(new ErroreJarvis('Non riesco ad aprire le Impostazioni di sistema: aprile tu, da Privacy e sicurezza → Accesso completo al disco.', { http: 500 }));
      else risolvi();
    });
  });
}

const INTESTAZIONI = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function csp(nonce) {
  return [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self'",
    // blob: per le immagini della chat, che la pagina chiede con il token (GET /api/immagine)
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * La risposta del ping a una sfida: la prova che chi risponde è il pannello di questa cartella. È un HMAC-SHA256 della
 * sfida fatto con il segreto del pannello (`dati/.token`): la sa fare solo chi conosce il segreto, e il segreto non
 * viaggia mai. La chiedono l'avviatore dell'installato (prima di aprire la finestra) e `ferma.mjs` (prima di spegnere).
 * Senza sfida, o con una sfida storta (non da 32 a 128 cifre esadecimali), niente prova. Il pid non si dice più a chi
 * chiede: `ferma.mjs` lo legge dalla cartella dei dati.
 */
export function provaPing(segreto, sfida) {
  if (!segreto || typeof sfida !== 'string' || !/^[0-9a-f]{32,128}$/.test(sfida)) return {};
  return { prova: crypto.createHmac('sha256', segreto).update(`assistente-ping:${sfida}`).digest('hex') };
}

/** Il file con cui si chiede lo spegnimento: lo scrive anche ferma.mjs, lo guarda `guardaLoSpegnimento` (avvia.mjs). */
const RICHIESTA_SPEGNIMENTO = 'ferma.richiesta';

/**
 * Chiede lo spegnimento come `ferma.mjs`: un file nella cartella dei dati. Il processo acceso con `avvia.mjs` lo vede
 * entro mezzo secondo e spegne tutto: pannello, giro e riletture delle fonti.
 */
export function chiediSpegnimento(cartellaDati, adesso = new Date()) {
  fs.mkdirSync(cartellaDati, { recursive: true });
  fs.writeFileSync(path.join(cartellaDati, RICHIESTA_SPEGNIMENTO), `${adesso.toISOString()}\n`, 'utf8');
}

/** Dopo quante ore senza la pagina aperta il pannello si spegne da solo: solo nell'assistente installato; 0 = mai. */
export function oreSenzaPagina(config) {
  return config.installato === true && Number.isInteger(config.spegniDopoOre) && config.spegniDopoOre > 0 ? config.spegniDopoOre : 0;
}

/**
 * Lo spegnimento da solo dell'assistente installato. «La pagina è aperta» vuol dire che arrivano richieste con il token
 * giusto: la pagina chiede lo stato ogni 3 secondi, ogni 15 con la finestra nascosta o ridotta a icona (dove il browser
 * può rallentare i timer fino a uno al minuto). Se per `ore` ore non ne arriva nessuna, chiede lo spegnimento.
 * Conta solo il tempo a computer acceso: un controllo arrivato molto dopo il precedente (il computer ha dormito)
 * aggiunge al massimo tre passi, così al risveglio la pagina aperta ha il tempo di farsi vedere. Il timer non tiene
 * acceso il processo.
 * @param {object} cosa
 * @param {number} cosa.ore dopo quante ore senza la pagina; 0 = mai (e niente timer)
 * @param {() => void} cosa.chiedi chiede lo spegnimento; se non riesce, si riprova al controllo dopo
 * @param {() => Date} [cosa.orologio]
 * @param {number} [cosa.ogniMs] ogni quanto si controlla
 * @returns {{ visto: () => void, controlla: () => boolean, ferma: () => void }}
 */
export function creaSpegnimentoDaSolo({ ore, chiedi, orologio = () => new Date(), ogniMs = 60000 }) {
  const limite = ore > 0 ? ore * 3600000 : 0;
  let senzaPagina = 0; // il tempo passato senza la pagina, a computer acceso
  let contatoFino = orologio().getTime();
  let chiesto = false;
  const timer = limite ? setInterval(() => controlla(), ogniMs) : null;
  timer?.unref?.();

  /** È arrivata una richiesta con il token giusto: la pagina è aperta. */
  function visto() {
    senzaPagina = 0;
    contatoFino = orologio().getTime();
  }

  /** Il controllo di ogni passo: vero se ha chiesto lo spegnimento. */
  function controlla() {
    if (!limite || chiesto) return false;
    const ora = orologio().getTime();
    senzaPagina += Math.min(Math.max(ora - contatoFino, 0), 3 * ogniMs);
    contatoFino = ora;
    if (senzaPagina < limite) return false;
    try {
      chiedi();
    } catch {
      return false; // la cartella è occupata per un attimo: si riprova al controllo dopo
    }
    chiesto = true;
    return true;
  }

  return { visto, controlla, ferma: () => clearInterval(timer) };
}

/**
 * Le riunioni con quello che SBK sa dei partecipanti (tu escluso, anche per il nome in configurazione); senza SBK, o
 * se qualcosa non si legge, come sono.
 */
function riunioniSicure(riunioni, letto) {
  if (!letto || letto.mancano === null || !riunioni.length) return riunioni;
  try {
    return riunioniConSbk(riunioni, letto.sbkDati);
  } catch {
    return riunioni;
  }
}

/** I file di SBK che servono a riunioni e mattino, letti una volta per richiesta. `null` senza SBK. */
function sbkSicuro(config, adesso) {
  if (config.sbk.tipo !== 'comando') return null;
  try {
    return sbkPerRiunioni(config, adesso);
  } catch {
    return { sbkDati: {}, mancano: null };
  }
}

/**
 * Il mattino secondo SBK (lib/sbk/mattino.mjs), solo con SBK e solo finché non c'è il riassunto di oggi (quello di
 * ieri resta in `giorno.json` finché il cervello non scrive il nuovo). Le riunioni arrivano già con il loro `sbk`
 * (riunioniSicure, tenuto in memoria): non si ricalcola. `null` se non c'è niente da dire o se qualcosa non si legge.
 */
function mattinoSicuro({ letto, giornoDiOggi, riunioni, bozze, raffreddamento, adesso }) {
  if (!letto || letto.mancano === null || giornoDiOggi) return null;
  try {
    return mattinoDaSbk({ riunioni, bozze, raffreddamento, sbk: letto.sbkDati, mancano: letto.mancano, adesso });
  } catch {
    return null;
  }
}

/** I passi del primo avvio (lib/primoavvio.mjs), solo in modalità vero; se qualcosa non si legge, niente. */
function primoAvvioSicuro({ config, dati, memoria, adesso }) {
  if (config.modo !== 'vero') return null;
  try {
    return primoAvvio({ config, statoFonti: leggiStatoFonti(dati), registro: riassuntoDalDisco(config), memoria, dirette: direttePerLaPagina(config), adesso });
  } catch {
    return null;
  }
}

/** Il riassunto della rete di SBK per la vista «Rete»: se il file non si legge, la pagina lo dice; mai un errore qui. */
function reteSicura(config) {
  try {
    return riassuntoRete(leggiRete(config));
  } catch {
    return { assente: true, errore: 'La rete di SBK non si legge adesso.' };
  }
}

/**
 * Compone lo stato che la pagina chiede con `GET /api/tutto`.
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati
 * @param {() => { prossimo?: string|null, inCorso?: boolean }} [cosa.info] quello che sa chi tiene acceso il giro
 * @param {() => Date} [cosa.orologio]
 */
export function componiTutto({ config, dati, info = () => ({}), orologio = () => new Date(), claude = claudeCodeVisto, connettore = connettoreVisto, gh = ghVisto, fileConfig = process.env.JARVIS_SBK_CONFIG, tunnel = null, elenco = claude === claudeCodeVisto ? elencoAccountVisto : () => [] }) {
  // c'è Claude Code su questo computer, ed è collegato all'account che userà il cervello? Con quale account, e (solo
  // nell'installato) la frase da dire a un'altra sessione di Claude Code per fargli usare il suo
  const claudeCode = conAccount(claude(config), config, fileConfig, elenco);
  const adesso = orologio();
  const oggi = giornoLocale(adesso);
  const domani = giornoLocale(new Date(adesso.getTime() + 86400000));
  const stato = dati.leggiStato();
  const dirette = direttePerLaPagina(config);
  const connettori = connettoriSicuri(config, adesso);
  // GitHub collegato dal pannello: le PR vengono da lì (se non le legge già il cervello con la configurazione)
  const prDaGithub = config.fonti.github.attivo !== true && dirette?.github?.collegata === true;
  const vivo = info() ?? {};
  const giorno = dati.leggiGiorno();
  const giornoDiOggi = giorno?.giorno?.data === oggi;

  const riunioni = dati
    .leggiRiunioni()
    .filter((r) => new Date(r.inizio).getTime() + r.minuti * 60000 > adesso.getTime())
    .filter((r) => [oggi, domani].includes(giornoLocale(new Date(r.inizio))))
    .map((r) => ({ ...r, traMinuti: Math.round((new Date(r.inizio).getTime() - adesso.getTime()) / 60000) }));
  const memoria = leggiMemoria(config);
  // con SBK, ogni riunione porta quello che SBK sa di chi c'è (lib/sbk/riunioni.mjs); serve anche al mattino
  const letto = sbkSicuro(config, adesso);
  const riunioniSbk = riunioniSicure(riunioni, letto);

  const bozze = dati
    .leggiBozze()
    .filter((b) => b.stato === 'pronta' || giornoLocale(new Date(b.aggiornata)) === oggi)
    .sort((a, b) => Number(a.stato !== 'pronta') - Number(b.stato !== 'pronta') || (a.creata < b.creata ? -1 : 1));

  const persone = Object.values(dati.leggiPersone())
    .map((p) => ({ nome: p.nome, email: p.email ?? null, azienda: p.azienda ?? null, punteggio: p.punteggio ?? null, ultimoContatto: p.ultimoContatto ?? null }))
    .sort((a, b) => (b.punteggio ?? -1) - (a.punteggio ?? -1) || a.nome.localeCompare(b.nome));

  const raffreddamento = dati.leggiRaffreddamento();
  const errori = (stato.giro?.passi ?? []).filter((p) => p.esito === 'errore').map((p) => `${p.nome}: ${p.errore}`);
  // le scelte della persona (nomi, colori, icona, home, benvenuto) sopra i valori della configurazione;
  // `desktop`: c'è un collegamento sul Desktop che prende la stessa icona
  const aspetto = { ...aspettoPieno(leggiScelte(config.cartellaDati), baseDi(config)), desktop: Boolean(config.icona) };

  return {
    adesso: adesso.toISOString(),
    modo: config.modo,
    nome: aspetto.assistente,
    persona: config.persona,
    accento: aspetto.colori.accento,
    aspetto,
    // ogni quanto si rileggono le fonti (per i riquadri che lo dicono, come i messaggi di Slack)
    aggiornamento: { fontiMinuti: config.fonti.minuti },
    sbk: { tipo: config.sbk.tipo, finto: config.sbk.finto, ok: stato.sbk?.ok !== false, ...(stato.sbk?.ok === false ? { errore: stato.sbk.errore } : {}) },
    giro: {
      ultimo: stato.giro?.fine ?? null,
      prossimo: vivo.prossimo ?? null,
      inCorso: vivo.inCorso === true,
      esito: stato.giro?.esito ?? null,
      errori,
      ogniMinuti: config.giro.minuti,
      minutiPrimaRiunione: config.giro.minutiPrimaRiunione,
    },
    giorno: giorno ? { ...giorno.giorno, aggiornato: giorno.aggiornato } : null,
    // in modalità vero, i passi per cominciare (lib/primoavvio.mjs); null fuori dalla modalità vero
    primoAvvio: primoAvvioSicuro({ config, dati, memoria, adesso }),
    // gli avvisi di SBK (lib/sbk/avvisi.mjs): preparazione, dati vecchi, impegni, disco; senza SBK nessuno
    avvisi: avvisiDaJarvis({ config, dati, adesso }),
    // con SBK e senza il riassunto di oggi: il mattino secondo SBK (lib/sbk/mattino.mjs)
    mattino: mattinoSicuro({ letto, giornoDiOggi, riunioni: riunioniSbk, bozze, raffreddamento, adesso }),
    riunioni: riunioniSbk,
    bozze,
    task: dati.leggiTask(),
    decisioni: dati.leggiDecisioni().filter((d) => d.stato === 'aperta'),
    raffreddamento: raffreddamento ? { aggiornato: raffreddamento.aggiornato, righe: raffreddamento.righe, avvisi: raffreddamento.avvisi ?? null } : null,
    persone,
    chat: dati.chat(200),
    ordini: { aperti: dati.ordiniAperti().length },
    // `fermo`: il cervello acceso che non prende gli ordini (lib/sveglia.mjs), con il motivo se si sa; altrimenti null
    // `vivo` (solo acceso): partito davvero, cioè con un segno di vita da questa accensione; `altroAccount`: è partito
    // con un account diverso da quello scritto adesso nella configurazione (cambiato a cervello acceso)
    cervello: { ...statoCervello(dati), ...partenzaPerLaPagina(config, dati), inCoda: dati.ordiniPerCervello({ tutti: true }).length, freno: frenoVerificato(dati), fermo: leggiSveglia(dati, statoCervello(dati), adesso), ...problemaPerLaPagina(config, dati, claudeCode) },
    // solo in modalità vero hanno qualcosa dentro
    pr: prDaGithub ? prDalRiassunto(dirette.github.riassunto) : dati.leggiPr(),
    sessioni: dati.leggiSessioni(),
    fonti: config.modo === 'vero' ? leggiStatoFonti(dati) : null,
    // le fonti a cui la persona si deve collegare, dall'elenco della configurazione; `null` se l'elenco non c'è
    collegamenti: leggiCollegamenti({ config, dati, stato }),
    // la memoria di SBK: le persone che conosce (dal riassunto che scrive lui); `null` se il pannello non ha SBK
    memoria,
    // la rete di SBK (gruppi, ponti, legami forti, chi si raggiunge solo attraverso altri); `null` senza SBK
    rete: reteSicura(config),
    // le PR si leggono da GitHub solo se la configurazione lo dice: senza, il riquadro «Le tue PR» non si offre
    prAttive: config.modo === 'vero' && (config.fonti.github.attivo === true || dirette?.github?.collegata === true),
    // Slack, posta e calendario collegati dal pannello (lib/collega/dirette.mjs): stato, chi, avanzamento della
    // lettura. Mai una credenziale: quelle restano nel file del server.
    dirette,
    // le impostazioni dell'app di Slack da incollare (solo lettura): non c'è niente di segreto
    manifestSlack: manifestSicuro(config),
    // cosa ha capito dalle letture: le persone con cui lavori di più e di cosa ti occupi (provvisorio). Solo con i
    // dati veri: con quelli di esempio il registro è del sostituto
    capito: config.modo === 'vero' ? capitoSicuro(config) : null,
    // c'è Claude Code su questo computer, ed è collegato a un account? Il cervello lo usa: il benvenuto dice cosa
    // aggiunge e come averlo; nell'assistente installato si accende dalla pagina
    claudeCode,
    // «La tua memoria»: quello che ha imparato su persone e argomenti (solo con i dati veri)
    tuaMemoria: config.modo === 'vero' ? memoriaSicura(config) : null,
    // «Come scrivo» (lib/stile.mjs): le regole per le bozze, le proposte, l'interruttore e dove sta il file; null se
    // adesso non si legge
    stile: stilePerLaPagina(config.cartellaDati),
    // «Cosa può fare» (lib/permessi.mjs): gli interruttori della persona e le cartelle di lavoro; solo con i dati veri
    permessi: permessiSicuri(config),
    // «Inviati da me» (lib/invii.mjs): gli invii automatici in attesa (con «Annulla») e quelli partiti; null in esempio
    invii: inviiSicuri(config, adesso),
    // il tunnel del database a richiesta (lib/collega/tunnel.mjs): il comando salvato, se è aperto da qui, l'ultimo
    // errore (senza segreti). Solo con i dati veri
    tunnel: config.modo === 'vero' ? tunnelSicuro(config, tunnel) : null,
    // «Su misura» (lib/sumisura.mjs): gli adattamenti approvati dalla persona, le proposte del cervello, le richieste
    // per chi fa il programma e dove sta il file; null se adesso non si legge
    suMisura: suMisuraPerLaPagina(config.cartellaDati, { dati, adesso }),
    // il task manager attraverso il connettore del Claude Code della persona: solo nell'assistente
    // installato, dove si collega dalla pagina «Collega»; null altrove
    taskManager: config.modo === 'vero' && config.installato === true ? taskManagerPerLaPagina(config, dati, connettore) : null,
    // «Memoria SBK» in Collega (lib/sbk/collega-sbk.mjs): SBK incluso nell'assistente installato, acceso o spento, quante
    // persone conosce, l'ultima preparazione passo per passo; null fuori dall'installato con SBK incluso
    memoriaSbk: config.modo === 'vero' ? statoMemoriaSbk({ config, dati, adesso }) : null,
    // «Il tuo SBK, il tuo Jarvis, i tuoi md» in Collega (lib/arrivi/pagina.mjs): la porta MCP, la cassetta degli arrivi,
    // quello che la persona ha tenuto; solo con i dati veri
    arrivi: config.modo === 'vero' ? arriviPerLaPagina(config, { fileConfig }) : null,
    // Slack, posta e calendario «con Claude» (lib/collega/connettori.mjs): la scelta, l'ultima verifica, l'ultima
    // lettura del cervello e la storia letta. Solo nell'assistente installato con i dati veri: fuori la voce non c'è
    ...(connettori ? { connettori } : {}),
    // gli altri connettori del Claude della persona, accesi «a richiesta» (lib/collega/altri.mjs), e GitHub con il `gh`
    // di questo computer (lib/collega/gh.mjs): solo nell'assistente installato con i dati veri
    ...(connettori ? { altriConnettori: altriSicuri(config), githubGh: ghSicuro(config, gh) } : {}),
    // solo nell'assistente installato (fuori la voce non c'è): la pagina mostra «Spegni» e dice dopo quante ore senza
    // la finestra aperta il pannello si spegne da solo (0 = mai)
    ...(config.installato === true ? { installato: { spegniDopoOre: oreSenzaPagina(config) } } : {}),
    // solo sul Mac (altrove la voce non c'è): la pagina parla di Dock, Launchpad e Terminale al posto di menu Start e
    // PowerShell
    ...(SU_MAC ? { mac: true } : {}),
    // «Configurati da solo» (lib/configura/pannello.mjs): l'avanzamento dell'ultimo sync, del pannello o della porta MCP;
    // null con i dati di esempio
    configura: configuraPerLaPagina(config, adesso),
    // la barra rapida (lib/barra.mjs): solo sul Mac, dove l'app la registra; altrove la voce non c'è
    ...(SU_MAC ? { barra: barraPerLaPagina(config) } : {}),
  };
}

/** Il tunnel per la pagina: un file rovinato non ferma il resto del pannello. */
function tunnelSicuro(config, gestore) {
  try {
    return tunnelPerLaPagina(config.cartellaDati, gestore);
  } catch {
    return null;
  }
}

/** «Cosa può fare» per la pagina: un file rovinato non ferma il resto del pannello (la pagina dice che non si legge). */
function permessiSicuri(config) {
  try {
    // i canali che qui possono esistere si guardano adesso (un connettore collegato dopo l'accensione conta subito)
    const fonti = inviiDaFonti(config);
    return permessiPerLaPagina(config, { possibili: strumentiDiInvio(config, fonti), slackConChiave: fonti.slackConChiave });
  } catch {
    return null;
  }
}

/** «Inviati da me» (lib/invii.mjs): in attesa, con i secondi che mancano e «Annulla», e la storia. Solo con i dati veri. */
function inviiSicuri(config, adesso) {
  if (config.modo !== 'vero') return null;
  try {
    return inviiPerLaPagina(config.cartellaDati, inviiPuliti(leggiPermessi(config.cartellaDati).invii), adesso);
  } catch {
    return null;
  }
}

// Claude Code per la pagina: c'è, ed è collegato all'account che userà il cervello? Lo si chiede a Claude Code
// (`claude auth status` con l'ambiente del cervello, lib/accensione.mjs: non usa il piano) al massimo una volta ogni 20
// secondi, in sottofondo: la pagina ha subito l'ultima risposta. La prima volta, finché Claude Code non ha risposto,
// valgono i file (com'era prima). I pulsanti che ne hanno bisogno lo richiedono adesso (`claudeCodeAdesso`).
// Finché non è collegato la risposta si richiede ogni 5 secondi (la persona sta entrando, la pagina deve accorgersene
// presto); poi ogni 20.
let claudeVisto = { quando: 0, valore: null, inCorso: null };
const OGNI_COLLEGATO_MS = 20000;
const OGNI_DA_COLLEGARE_MS = 5000;
function perLaPagina(c, config) {
  return {
    trovato: c.trovato === true,
    collegato: c.collegato === true,
    ...(typeof c.email === 'string' && c.email ? { email: c.email } : {}),
    ...(c.trovato === true && c.collegato !== true ? { motivo: c.motivo === 'scaduto' ? 'scaduto' : 'mai', comando: comandoPerEntrare(config?.cervello?.ambiente ?? {}) } : {}),
  };
}

/**
 * Con quale account parte il cervello (la cartella di `cervello.ambiente`, o quella di serie), per la pagina. La frase
 * per l'altra sessione porta la cartella dell'assistente (quella della configurazione) quando non è l'app per Mac.
 */
function conAccount(c, config, fileConfig = process.env.JARVIS_SBK_CONFIG, elenco = elencoAccountVisto) {
  if (!c || typeof c !== 'object') return c;
  const cartella = typeof config?.cervello?.ambiente?.CLAUDE_CONFIG_DIR === 'string' && config.cervello.ambiente.CLAUDE_CONFIG_DIR ? config.cervello.ambiente.CLAUDE_CONFIG_DIR : null;
  const installato = config?.installato === true;
  return {
    ...c,
    account: {
      cartella: nomeCartella(cartella, casaDi(process.env)),
      diSerie: !cartella,
      // nell'installato: gli account di Claude Code di questo computer, da scegliere con un clic, e il cambio da solo
      ...(installato ? { elenco: elencoConStato(config, elenco(config)), automatico: config.cervello?.cambioAutomatico === true, ...ultimoCambioPerLaPagina(config) } : {}),
    },
    ...(installato
      ? { altraSessione: testoPerAltraSessione({ casa: process.env.JARVIS_SBK_CASA || (fileConfig ? path.dirname(fileConfig) : undefined) }) }
      : {}),
  };
}

// Gli account di Claude Code di questo computer, per la pagina: chi sono (`claude auth status`, che non usa il piano) e
// fino a quando sono fermi. Si chiede in sottofondo, al massimo una volta al minuto: la pagina mostra l'ultima risposta.
let elencoVisto = { quando: 0, valore: [], inCorso: null };
const OGNI_ELENCO_MS = 60_000;

/** Claude Code con un altro account (null = quello di serie): il programma, i suoi primi argomenti e l'ambiente. */
function claudeConAccount(config, cartella) {
  const suo = { ...(config?.cervello?.ambiente ?? {}) };
  for (const nome of Object.keys(suo)) if (nome.toLowerCase() === 'claude_config_dir') delete suo[nome];
  if (cartella) suo.CLAUDE_CONFIG_DIR = cartella;
  const ambiente = ambientePulito(process.env, process.env.JARVIS_SBK_CONFIG ?? '', suo);
  // come claudeCodePronto (lib/accensione.mjs): il programma di «cervello.comando», e per «claude» anche ~/.local/bin
  const [nome, ...primi] = config?.cervello?.comando ?? ['claude'];
  let programma = null;
  try {
    programma = trovaProgramma(nome, { ambiente, piattaforma: process.platform });
  } catch {
    programma = null;
  }
  if (!programma && nome === 'claude') programma = claudeCodeQui({ ambiente, casa: casaDi(ambiente) }).programma;
  return { programma, primi, ambiente, cartella: path.join(RADICE, 'cervello') };
}

/** Il login di un account, chiesto a Claude Code (non usa il piano). */
async function loginAccount(config, account) {
  return loginClaudeCode(claudeConAccount(config, account.cartella));
}

// le email degli account viste dall'ultimo `claude auth status` (elenco, «Usa questo», cambio da solo): per le frasi
const emailViste = new Map();
const ricordaEmail = (chiave, login) => {
  if (login?.email) emailViste.set(chiave, login.email);
  return login;
};

/** Il nome di un account per le frasi: la sua email se la sappiamo, altrimenti la cartella. */
function nomeAccount(chiave) {
  if (emailViste.has(chiave)) return emailViste.get(chiave);
  return chiave === 'di-serie' ? '~/.claude' : nomeCartella(chiave, casaDi(process.env));
}

/** «alle 14:20», oppure «il 17/12 alle 14:00» se non è oggi. */
function quandoInParole(d, adesso = new Date()) {
  const x = new Date(d);
  const ora = x.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return x.toDateString() === adesso.toDateString() ? `alle ${ora}` : `il ${x.getDate()}/${x.getMonth() + 1} alle ${ora}`;
}

function elencoAccountVisto(config) {
  const ora = Date.now();
  if (ora - elencoVisto.quando >= OGNI_ELENCO_MS && !elencoVisto.inCorso) {
    elencoVisto.quando = ora;
    elencoVisto.inCorso = elencoAccountAdesso(config).catch(() => null).finally(() => { elencoVisto.inCorso = null; });
  }
  return elencoVisto.valore;
}

/** L'elenco per la pagina: quale usa adesso il cervello e fino a quando gli altri sono fermi. */
function elencoConStato(config, elenco) {
  if (!Array.isArray(elenco)) return [];
  const limiti = config?.cartellaDati ? leggiLimiti(config.cartellaDati) : {};
  const inUso = chiaveDi(config?.cervello?.ambiente?.CLAUDE_CONFIG_DIR);
  return elenco.map((a) => {
    ricordaEmail(a.chiave, a);
    const fino = fermoFino(limiti, a.chiave);
    return { ...a, inUso: a.chiave === inUso, ...(fino ? { fermoFino: fino.toISOString(), perche: percheBreve(limiti[a.chiave]?.perche) } : {}) };
  });
}

const testoCorto = (t) => (typeof t === 'string' ? t.slice(0, 160) : '');

/**
 * Gli account di questo computer, con quella della configurazione ricordata se sta fuori da `~/.claude-qualcosa` (per
 * esempio la cartella di una sessione di Orca scelta con «--usa-questo-claude»): così resta in elenco dopo un cambio.
 */
function cartelleDelComputer(config) {
  const casa = casaDi(process.env);
  const configurata = config?.cervello?.ambiente?.CLAUDE_CONFIG_DIR ?? null;
  if (config?.cartellaDati) {
    try {
      ricordaCartella(config.cartellaDati, configurata, casa);
    } catch {
      // al prossimo giro
    }
  }
  return cartelleAccount({ casaUtente: casa, configurata, ricordate: config?.cartellaDati ? leggiRicordate(config.cartellaDati) : [] });
}

async function elencoAccountAdesso(config) {
  const casa = casaDi(process.env);
  const cartelle = cartelleDelComputer(config);
  const valore = [];
  for (const a of cartelle) {
    const l = ricordaEmail(a.chiave, await loginAccount(config, a).catch(() => ({ collegato: null, motivo: 'sconosciuto' })));
    valore.push({
      chiave: a.chiave,
      nome: nomeVisibile(a.cartella, casa),
      collegato: l.collegato === true,
      motivo: l.motivo,
      ...(l.email ? { email: l.email } : {}),
    });
  }
  elencoVisto.valore = valore;
  elencoVisto.quando = Date.now();
  return valore;
}

/** La cartella di un account per la pagina: quella di un profilo di Orca (un percorso lunghissimo) si dice a parole. */
function nomeVisibile(cartella, casa) {
  if (!cartella) return '~/.claude';
  if (/[\\/]orca[\\/]claude-profiles[\\/]/.test(cartella)) return 'profilo di Orca';
  return nomeCartella(cartella, casa);
}

/** Dimentica l'elenco: la prossima pagina lo richiede (un account è cambiato o è appena entrato). */
function dimenticaElenco() {
  elencoVisto.quando = 0;
}

/** L'ultimo cambio di account fatto da solo, per la pagina: solo se è di oggi. */
function ultimoCambioPerLaPagina(config) {
  if (!config?.cartellaDati) return {};
  const c = leggiJson(path.join(config.cartellaDati, FILE_CAMBIO), null);
  if (!c || !(Date.parse(c.quando) > Date.now() - 12 * 3_600_000)) return {};
  // detto di un altro account: il cervello nel frattempo è passato a un altro (per esempio con «--usa-questo-claude»)
  if (typeof c.account === 'string' && c.account !== chiaveDi(config?.cervello?.ambiente?.CLAUDE_CONFIG_DIR)) return {};
  return { ultimoCambio: { quando: c.quando, testo: testoCorto(c.testo) } };
}

/** Dimentica l'ultima risposta di Claude Code: la prossima pagina la richiede subito (l'account è cambiato). */
function dimenticaClaudeVisto() {
  claudeVisto = { quando: 0, valore: null, inCorso: null };
}

function claudeCodeVisto(config) {
  const ora = Date.now();
  const ogni = claudeVisto.valore?.collegato === true ? OGNI_COLLEGATO_MS : OGNI_DA_COLLEGARE_MS;
  // fuori dall'installato il cervello si accende dal terminale e la pagina guarda solo se Claude Code c'è: bastano i
  // file, senza lanciare niente
  const installato = config?.installato === true;
  if (!claudeVisto.valore || (!installato && ora - claudeVisto.quando >= ogni)) {
    let valore = { trovato: false, collegato: false };
    try {
      const ambiente = ambienteDelCervelloPer(config);
      valore = perLaPagina(claudeCodeQui({ ambiente, casa: casaDi(ambiente) }), config);
    } catch {
      // resta «non trovato»
    }
    claudeVisto.valore = valore;
    if (!installato) claudeVisto.quando = ora;
  }
  if (installato && ora - claudeVisto.quando >= ogni && !claudeVisto.inCorso) {
    claudeVisto.quando = ora;
    claudeVisto.inCorso = claudeCodeAdesso(config).catch(() => null).finally(() => { claudeVisto.inCorso = null; });
  }
  return claudeVisto.valore;
}

/** Claude Code adesso, per i pulsanti: programma, collegato e perché no. Aggiorna anche quello che vede la pagina. */
async function claudeCodeAdesso(config) {
  const ambiente = ambienteDelCervelloPer(config);
  const c = await claudeCodePronto({ comando: config?.cervello?.comando ?? ['claude'], ambiente, casa: casaDi(ambiente), cartella: path.join(RADICE, 'cervello') });
  claudeVisto.valore = perLaPagina(c, config);
  claudeVisto.quando = Date.now();
  return c;
}

/**
 * Il cervello acceso, per la pagina: se è partito davvero (`vivo`: Claude Code ha superato le sue domande della prima
 * volta e il gancio ha lasciato un segno di vita) e, se l'account è cambiato mentre era acceso, con quale è partito.
 * Con il cervello spento niente. Un segno di prima della 0.6.0 non dice l'account: allora non si dice niente.
 */
function partenzaPerLaPagina(config, dati) {
  try {
    const stato = statoCervello(dati);
    if (!stato.acceso) return {};
    const fuori = { vivo: cervelloPartito(dati, stato) === true };
    const segno = dati.leggiCervello();
    if (segno && Object.hasOwn(segno, 'account')) {
      const scritto = config?.cervello?.ambiente?.CLAUDE_CONFIG_DIR;
      const adesso = typeof scritto === 'string' && scritto.trim() ? scritto : null;
      if ((segno.account ?? null) !== adesso) fuori.altroAccount = { cartella: nomeCartella(segno.account, casaDi(process.env)) };
    }
    return fuori;
  } catch {
    return {};
  }
}

/**
 * Perché il cervello non è partito l'ultima volta (lo scrive cervello/sessione.mjs: oggi, Claude Code non collegato).
 * Si mostra solo a cervello spento, e un login che nel frattempo è tornato a posto non si mostra più.
 */
function problemaPerLaPagina(config, dati, claudeCode) {
  try {
    if (statoCervello(dati).acceso) return {};
    const p = problemaCervello(config.cartellaDati);
    if (!p) return {};
    if (p.motivo.startsWith('login') && claudeCode?.collegato === true) return {};
    return { problema: p };
  } catch {
    return {};
  }
}

// Il connettore del task manager nel Claude Code della persona: si riguarda al massimo ogni 20 secondi (il file di
// Claude Code può essere grande). Solo nome e tipo: indirizzo e token non escono da lib/collega/taskmanager.mjs.
let connettoreTenuto = { quando: 0, valore: { trovato: false, server: null, tipo: null } };

/**
 * L'ambiente con cui il cervello lancia Claude Code (cervello/sessione.mjs: senza le variabili CLAUDE_* del pannello,
 * con quelle di `cervello.ambiente`): la prova e il connettore guardano lo stesso Claude Code che leggerà i task.
 */
function ambienteDelCervelloPer(config) {
  return ambientePulito(process.env, process.env.JARVIS_SBK_CONFIG ?? '', config?.cervello?.ambiente ?? {});
}
const casaDi = (ambiente) => (process.platform === 'win32' ? ambiente.USERPROFILE : ambiente.HOME) || os.homedir();

/** Il connettore come lo vede il Claude Code del cervello. */
function connettoreDelCervello(config) {
  const ambiente = ambienteDelCervelloPer(config);
  return connettoreTask({ ambiente, casa: casaDi(ambiente), cartella: path.join(RADICE, 'cervello') });
}

function connettoreVisto(config) {
  const ora = Date.now();
  if (ora - connettoreTenuto.quando < 20000) return connettoreTenuto.valore;
  let valore = { trovato: false, server: null, tipo: null };
  try {
    valore = connettoreDelCervello(config);
  } catch {
    // resta «non trovato»
  }
  connettoreTenuto = { quando: ora, valore };
  return valore;
}
function dimenticaConnettore() {
  connettoreTenuto = { quando: 0, valore: connettoreTenuto.valore };
}

/**
 * Il task manager per la pagina: la scelta, il connettore, l'ultima prova e l'ultima lettura del cervello (quanti
 * task, quando, com'è andata). Niente di segreto: il token non passa mai di qui.
 */
function taskManagerPerLaPagina(config, dati, connettore) {
  try {
    const scelta = leggiSceltaTask(config.cartellaDati);
    let c = { trovato: false, server: null };
    try {
      c = connettore(config) ?? c;
    } catch {
      // resta «non trovato»
    }
    // conta solo quello che è successo dopo il collegamento: una lettura di un collegamento di prima non vale
    const dal = Date.parse(scelta.dal ?? '');
    const dopoIlCollegamento = (quando) => Number.isFinite(Date.parse(quando ?? '')) && (!Number.isFinite(dal) || Date.parse(quando) >= dal);
    const stato = leggiStatoFonti(dati);
    const voce = (stato?.voci ?? []).find((v) => v && v.nome === 'task') ?? null;
    let lettura = voce && dopoIlCollegamento(stato.aggiornato)
      ? { quando: stato.aggiornato, esito: typeof voce.esito === 'string' ? voce.esito : null, dettaglio: typeof voce.dettaglio === 'string' ? voce.dettaglio.slice(0, 300) : null, quanti: leggiTaskFonti(dati).length }
      : null;
    // i task entrati dopo l'ultimo «com'è andata» del cervello (fonti-stato.json), o senza: è quella l'ultima lettura,
    // riuscita, all'ora in cui sono entrati (un errore di prima non resta sopra i task nuovi)
    const ultimi = ultimiTaskFonti(dati);
    if (ultimi && dopoIlCollegamento(ultimi.aggiornato) && (!lettura || Date.parse(ultimi.aggiornato) > Date.parse(lettura.quando))) {
      lettura = { quando: ultimi.aggiornato, esito: 'ok', dettaglio: null, quanti: ultimi.quanti };
    }
    return {
      acceso: scelta.acceso,
      server: scelta.server,
      dal: scelta.dal,
      prova: scelta.prova,
      connettore: { trovato: c.trovato === true, server: c.trovato ? c.server : null, nomeStrano: typeof c.nomeStrano === 'string' ? c.nomeStrano : null },
      nome: TASK_MANAGER.nome,
      prodotto: TASK_MANAGER.prodotto,
      comando: COMANDO_AGGIUNGI,
      lettura: scelta.acceso ? lettura : null,
    };
  } catch {
    return null;
  }
}

// La memoria si rilegge solo quando i suoi file cambiano: il registro può avere migliaia di righe.
const memorieTenute = new Map();
function memoriaSicura(config) {
  try {
    const impronta = ['sbk-ingresso/registro.json', 'persone.json', 'memoria-dimenticati.json'].map((nome) => {
      try {
        const s = fs.statSync(path.join(config.cartellaDati, nome));
        return `${s.mtimeMs}:${s.size}`;
      } catch {
        return '-';
      }
    }).join('|');
    const tenuta = memorieTenute.get(config.cartellaDati);
    if (tenuta?.impronta === impronta) return tenuta.valore;
    const valore = memoriaPerLaPagina(config.cartellaDati, { io: ioDaiConnettori(config.cartellaDati, ioDalleDirette(config.cartellaDati, config)) });
    memorieTenute.set(config.cartellaDati, { impronta, valore });
    return valore;
  } catch {
    return null;
  }
}

function direttePerLaPagina(config) {
  try {
    // Slack, posta e calendario collegati «con Claude» stanno sopra quelli con la chiave: lib/collega/connettori.mjs
    return conStradeClaude(statoDirette(config.cartellaDati), config);
  } catch {
    return null;
  }
}

/** Le fonti «con Claude» per la pagina: solo nell'assistente installato, con i dati veri; null altrove. */
function connettoriSicuri(config, adesso = new Date()) {
  if (config.modo !== 'vero' || config.installato !== true) return null;
  try {
    return connettoriPerLaPagina(config, adesso);
  } catch {
    return null;
  }
}

function altriSicuri(config) {
  try {
    return aRichiestaPerLaPagina(config);
  } catch {
    return null;
  }
}

function ghSicuro(config, gh) {
  try {
    return ghPerLaPagina(config, { trovato: Boolean(gh(config)) });
  } catch {
    return null;
  }
}

/** Il percorso di `gh` su questo computer (o null), guardato al massimo una volta al minuto: la pagina chiede spesso. */
const ghTenuto = { quando: 0, valore: null };
function ghVisto() {
  const ora = Date.now();
  if (ora - ghTenuto.quando < 60000) return ghTenuto.valore;
  let valore = null;
  try {
    valore = trovaProgramma('gh');
  } catch {
    valore = null;
  }
  ghTenuto.quando = ora;
  ghTenuto.valore = valore;
  return valore;
}

function manifestSicuro(config) {
  try {
    return manifestSlack(config.nome);
  } catch {
    return null;
  }
}

function capitoSicuro(config) {
  try {
    const registro = leggiRegistro(config);
    const io = ioDaiConnettori(config.cartellaDati, ioDalleDirette(config.cartellaDati, config));
    const c = capito({ registro, io });
    if (!c || typeof c !== 'object') return c;
    // accanto a `capito()` (che non cambia): di cosa si occupa ognuno (lib/sbk/occupazioni.mjs), e a che punto è la
    // storia delle fonti «con Claude» (provvisorio finché non è letta tutta)
    let occupazioni = [];
    let storia = null;
    try {
      occupazioni = diCosaSiOccupa(registro, { io, massimoPersone: 6 }).filter((p) => p.temi.length > 0);
      storia = config.installato === true ? storiaDaiConnettori(config.cartellaDati) : null;
    } catch {
      occupazioni = [];
    }
    return { ...c, occupazioni, storia };
  } catch {
    return null;
  }
}

function uguali(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Accende il server del pannello.
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati
 * @param {object} cosa.sbk l'adattatore, usato solo per leggere la scheda di una persona
 * @param {object} [cosa.giro] il giro, usato solo per ricalcolare l'elenco dei task dopo un'azione
 * @param {() => object} [cosa.info]
 * @param {() => void} [cosa.dopoAzione] chiamata dopo ogni ordine scritto, per svegliare l'esecutore
 * @param {() => Date} [cosa.orologio]
 * @param {object} [cosa.collegamento] al posto delle cose vere, per le prove: `{ apriTerminale, prove }` (le prove
 *   non aprono mai una finestra di login vera e non lanciano i controlli veri)
 * @returns {Promise<{ porta: number, indirizzo: string, token: string, chiudi: () => Promise<void>, spegnimento: { controlla: () => boolean } }>}
 *   `spegnimento`: lo spegnimento da solo dell'installato (creaSpegnimentoDaSolo); le prove fanno i controlli a mano
 */
export async function avviaServer({ config, dati, sbk, giro, info, dopoAzione = () => {}, orologio = () => new Date(), collegamento = {} }) {
  let token = '';
  let porta = config.porta;
  const origine = () => `http://127.0.0.1:${porta}`;
  const schede = new Map(); // nome in minuscolo → { quando, promessa }
  let schedeInCorso = 0;
  const apriTerminale = collegamento.apriTerminale ?? apriTerminaleVero;
  // le Impostazioni di sistema del Mac (nelle prove, una finta: nessuna finestra si apre)
  const apriImpostazioni = collegamento.apriImpostazioni ?? apriImpostazioniVero;
  const verificheInCorso = new Set(); // id delle fonti che si stanno controllando adesso
  const finestreAperte = new Map(); // id della fonte → quando si è aperta l'ultima finestra di login
  const ATTESA_FINESTRA_MS = 15000;
  // Slack, posta e calendario: chi legge, una lettura per fonte alla volta. `collegamento.dirette` sono le
  // finte delle prove (fetch, server della posta, calendario su 127.0.0.1): le prove non escono mai dal computer.
  // il tunnel del database a richiesta: solo il pannello lo lancia (nelle prove, `collegamento.tunnel` cambia il timer
  // e i tempi). Prima di ogni lettura del database del pannello (prova, «Rileggi») si chiama `assicura`
  const tunnel = creaGestoreTunnel({ cartellaDati: config.cartellaDati, ...(collegamento.tunnel ?? {}) });
  const proveDirette = { ...(collegamento.dirette ?? {}), tunnel: (credenziali) => tunnel.assicura(credenziali) };
  // una fonte collegata «con Claude» la legge il cervello: la lettura diretta la salta, anche se la chiave è salvata
  // e GitHub acceso con `gh` (dal pannello o dalla configurazione) lo legge il giro: il token, se c'è, si salta
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: proveDirette, salta: (id) => conClaude(config.cartellaDati, id) || (id === 'github' && config.fonti.github.attivo === true) });
  const trovaGh = collegamento.trovaGh ?? ghVisto;
  // nell'assistente installato, senza la pagina aperta per un po' il pannello si spegne da solo (nasce dopo l'ascolto)
  let spegnimento = null;
  // L'account di Claude Code del cervello si può cambiare da fuori: «--usa-questo-claude» (lib/account-claude.mjs)
  // scrive solo `cervello.ambiente.CLAUDE_CONFIG_DIR` nel file della configurazione. Il pannello, che la legge solo
  // all'avvio, rilegge SOLO quella voce quando il file cambia (a ogni richiesta della pagina, al più ogni 2 secondi):
  // niente riavvio, e nessun'altra voce cambia mentre è acceso.
  const fileDellaConfig = collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG;
  const rileggiOgniMs = Number.isFinite(collegamento.rileggiAccountMs) ? collegamento.rileggiAccountMs : 2000;
  let segnoConfig = null;
  let guardatoConfig = 0;
  function rileggiAccount() {
    if (config.installato !== true || !fileDellaConfig) return false;
    const ora = Date.now();
    if (ora - guardatoConfig < rileggiOgniMs) return false;
    guardatoConfig = ora;
    let info;
    try {
      info = fs.statSync(fileDellaConfig);
    } catch {
      return false;
    }
    const segno = `${info.mtimeMs}:${info.size}`;
    if (segno === segnoConfig) return false;
    segnoConfig = segno;
    const letto = accountNellaConfigurazione(fileDellaConfig);
    if (letto === undefined) return false;
    const prima = typeof config.cervello.ambiente.CLAUDE_CONFIG_DIR === 'string' ? config.cervello.ambiente.CLAUDE_CONFIG_DIR : null;
    if (letto === prima) return false;
    if (letto) config.cervello.ambiente.CLAUDE_CONFIG_DIR = letto;
    else delete config.cervello.ambiente.CLAUDE_CONFIG_DIR;
    dimenticaClaudeVisto();
    dimenticaConnettore();
    return true;
  }

  // L'account del cervello scelto dalla pagina («Usa questo») o cambiato da solo quando il suo finisce il limite
  // (lib/scegli-account.mjs). Un cambio alla volta. Nelle prove: `collegamento.loginAccount`, `collegamento.provaAccount`,
  // `collegamento.cartelleAccount`, `collegamento.chiudiFinestre`, `collegamento.attesaCambioMs` e
  // `collegamento.riprovaAccountMs` al posto delle cose vere (nessuna prova lancia Claude Code né tocca il Terminale).
  let cambioInCorso = false;
  const loginDi = async (account) => ricordaEmail(account.chiave, await (collegamento.loginAccount ?? ((a) => loginAccount(config, a)))(account));
  const provaDi = (account) => (collegamento.provaAccount ?? ((a) => provaAccount(claudeConAccount(config, a.cartella))))(account);
  const elencoCartelle = () => (collegamento.cartelleAccount ?? (() => cartelleDelComputer(config)))();
  const attesaCambioMs = Number.isFinite(collegamento.attesaCambioMs) ? collegamento.attesaCambioMs : 1000;
  // dopo l'errore del limite si aspetta un poco: se il cervello continua a lavorare, il limite non era del suo account
  const attesaErroreMs = Number.isFinite(collegamento.attesaErroreMs) ? collegamento.attesaErroreMs : 2 * 60_000;
  // con tutti gli account fermi e il cervello che aspetta, ogni quanto si riprovano quelli segnati (lib/scegli-account.mjs)
  const riprovaMs = Number.isFinite(collegamento.riprovaAccountMs) ? collegamento.riprovaAccountMs : RIPROVA_MS;
  const pausa = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });
  const fileCambio = () => path.join(config.cartellaDati, FILE_CAMBIO);
  const inUsoOra = () => chiaveDi(config.cervello.ambiente.CLAUDE_CONFIG_DIR);
  const oraCorta = (d) => new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

  /** Sul Mac chiude le finestre del Terminale dei cervelli di prima rimaste con «[Processo completato]». */
  function chiudiFinestreFinite() {
    if (collegamento.chiudiFinestre) return collegamento.chiudiFinestre();
    if (!SU_MAC) return undefined;
    const titolo = `${config.nome} - cervello`.replace(/["\\]/g, '');
    execFile('osascript', ['-e', `tell application "Terminal"
  repeat with w in (every window)
    try
      if (name of w contains "${titolo}") and not (busy of selected tab of w) then close w
    end try
  end repeat
end tell`], { timeout: 15000 }, () => {});
    return undefined;
  }

  /**
   * Il cervello passa all'account: lo scrive nella configurazione e, se il cervello è acceso, lo spegne e lo riaccende
   * (la sessione rilegge la configurazione all'accensione).
   * @returns {Promise<{ riacceso: boolean }>}
   */
  async function passaAAccount(account) {
    const fileConfig = collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG;
    if (!fileConfig) throw new ErroreJarvis('Non so dov\'è la configurazione dell\'assistente.', { http: 500 });
    try {
      assicuraFiducia({ cartella: account.cartella, cartellaCervello: path.join(RADICE, 'cervello'), casaUtente: casaDi(process.env) });
    } catch {
      // al massimo Claude Code lo chiede nella finestra del cervello
    }
    scriviAccount(fileConfig, account.cartella);
    if (account.cartella) config.cervello.ambiente.CLAUDE_CONFIG_DIR = account.cartella;
    else delete config.cervello.ambiente.CLAUDE_CONFIG_DIR;
    dimenticaClaudeVisto();
    dimenticaConnettore();
    dimenticaElenco();
    if (!statoCervello(dati).acceso) return { riacceso: false };
    chiediSpegnimentoCervello(config.cartellaDati, orologio());
    for (let i = 0; i < 45 && statoCervello(dati).acceso; i++) await pausa(attesaCambioMs);
    if (statoCervello(dati).acceso) throw new ErroreJarvis('Il cervello non si spegne: chiudi la sua finestra, poi accendilo da qui.', { http: 409 });
    await pausa(attesaCambioMs * 2);
    const c = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
    if (!c.collegato) throw new ErroreJarvis(fraseNonCollegato(c, { terminale: TERMINALE, comando: comandoPerEntrare(config.cervello.ambiente) }), { http: 409 });
    await accendiCervello({ config, fileConfig, apriTerminale });
    chiudiFinestreFinite();
    return { riacceso: true };
  }

  /** «Usa questo» dalla pagina: controlla subito che l'account ci sia e sia entrato, poi cambia in sottofondo. */
  async function usaAccount(chiave) {
    if (cambioInCorso) throw new ErroreJarvis('Sto già cambiando account: aspetta qualche secondo.', { http: 429 });
    const account = elencoCartelle().find((a) => a.chiave === chiave);
    if (!account) throw new ErroreJarvis('Questo account non c\'è più su questo computer.', { http: 400 });
    if (chiaveDi(config.cervello.ambiente.CLAUDE_CONFIG_DIR) === chiave) return 'Il cervello usa già questo account.';
    const l = await loginDi(account);
    if (l?.collegato !== true) {
      const comando = account.cartella ? `CLAUDE_CONFIG_DIR="${account.cartella}" claude auth login` : 'claude auth login';
      throw new ErroreJarvis(`Con questo account ${l?.motivo === 'scaduto' ? 'il login è scaduto' : 'non sei entrato'}: rifallo con «${comando}» nel ${SU_MAC ? 'Terminale' : 'PowerShell'}, poi riprova.`, { http: 409 });
    }
    // mentre si chiedeva il login può essere partito il cambio da solo: un cambio alla volta
    if (cambioInCorso) throw new ErroreJarvis('Sto già cambiando account: aspetta qualche secondo.', { http: 429 });
    const nome = l.email ?? nomeAccount(chiave);
    const acceso = statoCervello(dati).acceso;
    cambioInCorso = true;
    passaAAccount(account)
      .then(() => scriviJson(fileCambio(), { quando: orologio().toISOString(), testo: `Alle ${oraCorta(orologio())} hai scelto ${nome}${acceso ? ': il cervello è ripartito con questo account.' : '.'}`, account: chiave, ...(acceso ? { inProva: { chiave, dal: orologio().toISOString() } } : {}) }))
      .catch((e) => scriviJson(fileCambio(), { quando: orologio().toISOString(), testo: `Non sono riuscito a passare a ${nome}: ${e?.message ?? 'errore'}`, account: inUsoOra() }))
      .finally(() => { cambioInCorso = false; dimenticaElenco(); dopoAzione(); });
    return acceso ? `Passo a ${nome}: il cervello si spegne e riparte con questo account fra qualche secondo.` : `Fatto: il cervello partirà con ${nome}.`;
  }

  function notifica(testo) {
    if (collegamento.chiudiFinestre || !SU_MAC) return; // nelle prove e fuori dal Mac niente avvisi
    const t = String(testo).replace(/["\\]/g, '').slice(0, 220);
    execFile('osascript', ['-e', `display notification "${t}" with title "${String(config.nome).replace(/["\\]/g, '')}"`], { timeout: 10000 }, () => {});
  }

  /**
   * L'account con cui lavora la sessione accesa, se è segnato fermo ma dopo il segno ha usato ancora uno strumento: il
   * limite è tornato prima dell'ora segnata (successo due volte il 16/12: il cervello lavorava e la pagina diceva
   * «fermo»). Il segno si toglie e la pagina lo dice. Vale anche con il cambio da solo spento: il segno lo mostra la
   * pagina comunque.
   */
  function liberaAccountCheLavora(stato, errore) {
    const segno = dati.leggiCervello();
    const chiave = chiaveDi(segno && Object.hasOwn(segno, 'account') ? segno.account : config.cervello.ambiente.CLAUDE_CONFIG_DIR);
    if (!liberaSeLavora(config.cartellaDati, { chiave, dal: stato.dal, vita: leggiVita(dati), errore: errore?.quando ?? null, adesso: orologio() })) return;
    const prima = leggiJson(fileCambio(), null);
    scriviJson(fileCambio(), {
      quando: orologio().toISOString(),
      testo: `Alle ${oraCorta(orologio())} ${nomeAccount(chiave)} è tornato prima dell'ora segnata: il cervello lavora di nuovo con questo account.`,
      account: chiave,
      ...(prima?.inProva ? { inProva: prima.inProva } : {}),
    });
    dimenticaElenco();
    dopoAzione();
  }

  /**
   * Il cambio da solo, ogni minuto («cervello.cambioAutomatico»): se il cervello acceso si è fermato per il limite d'uso
   * (o il login) del suo account, passa al primo account che risponde a una domanda di prova. Se il cervello non parte
   * con l'account nuovo entro 5 minuti, quell'account si lascia stare per un'ora e si prova il prossimo. Se sono fermi
   * tutti, ogni `riprovaMs` riprova quelli segnati, senza aspettare l'ora segnata.
   */
  async function passoCambioAccount() {
    if (cambioInCorso) return;
    const stato = statoCervello(dati);
    if (!stato.acceso) return;
    const errore = leggiErroreCervello(dati);
    liberaAccountCheLavora(stato, errore);
    if (config.cervello?.cambioAutomatico !== true) return;
    const adesso = orologio();
    const attuale = chiaveDi(config.cervello.ambiente.CLAUDE_CONFIG_DIR);
    const cambio = leggiJson(fileCambio(), null);
    if (cambio?.inProva) {
      if (cambio.inProva.chiave === attuale && !cervelloPartito(dati, stato)) {
        if (adesso.getTime() - Date.parse(cambio.inProva.dal) < 5 * 60_000) return;
        segnaLimite(config.cartellaDati, attuale, new Date(adesso.getTime() + 3_600_000), 'il cervello non è partito in 5 minuti');
        return cambiaDaSolo(attuale, 'non faceva partire il cervello (fermo da 5 minuti)', null);
      }
      scriviJson(fileCambio(), { quando: cambio.quando, testo: cambio.testo, ...(typeof cambio.account === 'string' ? { account: cambio.account } : {}) });
    }
    if (!errore || ![...ERRORI_LIMITE, ...ERRORI_LOGIN].includes(errore.errore)) return;
    if (!(Date.parse(errore.quando) >= Date.parse(stato.dal))) return; // un errore di prima di questa accensione
    // il limite di un aiutante (un altro modello, per esempio) non ferma il cervello: se dopo l'errore ha usato ancora
    // uno strumento (il segno di vita del gancio), il suo account funziona e non si cambia niente. Successo davvero il
    // 16/12: «You've hit your 5-hour limit» alle 12:34 e il cervello su t2 ha lavorato fino a sera
    const vita = Date.parse(leggiVita(dati) ?? '');
    if (Number.isFinite(vita) && vita > Date.parse(errore.quando) + 5000) return;
    if (adesso.getTime() - Date.parse(errore.quando) < attesaErroreMs) return;
    const login = ERRORI_LOGIN.includes(errore.errore);
    const perche = login ? 'aveva perso il login' : 'aveva finito il limite';
    // lo stesso errore già visto (tutti gli account erano fermi): si riprova quando uno è tornato, oppure, ogni
    // `riprovaMs`, quelli segnati da almeno tanto (un limite può tornare prima dell'ora segnata); l'account attuale non
    // si segna di nuovo (il suo «resets 2:20pm» letto dopo le 14:20 vorrebbe dire domani)
    if (cambio?.erroreVisto === errore.quando) {
      const limiti = leggiLimiti(config.cartellaDati);
      const elenco = elencoCartelle();
      if (elenco.every((a) => fermoFino(limiti, a.chiave, adesso)) && !elenco.some((a) => daRiprovare(limiti, a.chiave, adesso, riprovaMs))) return;
      return cambiaDaSolo(attuale, perche, fermoFino(limiti, attuale, adesso), errore.quando);
    }
    const torna = Date.parse(errore.torna);
    const fino = login ? new Date(adesso.getTime() + 6 * 3_600_000) : Number.isFinite(torna) && torna > adesso.getTime() ? new Date(torna) : quandoTorna(errore.messaggio, adesso) ?? new Date(adesso.getTime() + 3_600_000);
    segnaLimite(config.cartellaDati, attuale, fino, login ? 'login scaduto' : 'limite d\'uso finito');
    return cambiaDaSolo(attuale, perche, fino, errore.quando);
  }

  async function cambiaDaSolo(attuale, perche, fino, quandoErrore = null) {
    cambioInCorso = true;
    try {
      const elenco = elencoCartelle();
      const limiti = leggiLimiti(config.cartellaDati);
      // se nessuno è libero si riprovano anche i fermi segnati (o riprovati) da almeno `riprovaMs`, uno alla volta
      const { scelto, scartati } = await scegliProssimo({
        elenco, attuale, limiti, adesso: orologio(), login: loginDi, prova: provaDi, riprova: (a) => daRiprovare(limiti, a.chiave, orologio(), riprovaMs),
      });
      for (const s of scartati) {
        if (s.riprovato) segnaRiprovato(config.cartellaDati, s.chiave, orologio());
        else segnaLimite(config.cartellaDati, s.chiave, s.fino, s.perche, orologio());
      }
      // ha appena risposto alla prova: il suo segno, se ne aveva uno, non vale più
      const eraFermo = Boolean(scelto && fermoFino(limiti, scelto.chiave, orologio()));
      if (scelto) togliLimite(config.cartellaDati, scelto.chiave);
      // per la frase: l'email dell'account di prima, se ancora non la sappiamo (`claude auth status` non usa il piano)
      const prima = elenco.find((a) => a.chiave === attuale);
      if (prima && !emailViste.has(attuale)) await loginDi(prima).catch(() => null);
      const da = nomeAccount(attuale);
      if (!scelto) {
        const primo = prossimaRiprova(leggiLimiti(config.cartellaDati), elenco, orologio(), riprovaMs);
        const testo = `Alle ${oraCorta(orologio())} tutti gli account erano fermi: riprovo da solo ${primo ? quandoInParole(primo, orologio()) : 'fra un\'ora'}.`;
        const ultimo = leggiJson(fileCambio(), null);
        if (!quandoErrore || ultimo?.erroreVisto !== quandoErrore) notifica(testo);
        scriviJson(fileCambio(), { quando: orologio().toISOString(), testo, account: attuale, ...(quandoErrore ? { erroreVisto: quandoErrore } : {}) });
        return;
      }
      const a = nomeAccount(scelto.chiave);
      await passaAAccount(scelto);
      const testo = scelto.chiave === attuale
        ? `Alle ${oraCorta(orologio())} ${a} funziona di nuovo${eraFermo ? ' prima dell\'ora segnata' : ''}: il cervello è ripartito con lo stesso account.`
        : `Alle ${oraCorta(orologio())} sono passato da ${da} a ${a}: ${da} ${perche}${fino ? ` (torna ${quandoInParole(fino, orologio())})` : ''}${eraFermo ? `, e ${a} è tornato prima dell'ora segnata` : ''}.`;
      scriviJson(fileCambio(), { quando: orologio().toISOString(), testo, account: scelto.chiave, inProva: { chiave: scelto.chiave, dal: orologio().toISOString() } });
      notifica(testo);
    } catch (e) {
      scriviJson(fileCambio(), { quando: orologio().toISOString(), testo: `Alle ${oraCorta(orologio())} non sono riuscito a cambiare account: ${e?.message ?? 'errore'}`, account: inUsoOra(), ...(quandoErrore ? { erroreVisto: quandoErrore } : {}) });
    } finally {
      cambioInCorso = false;
      dimenticaElenco();
      dopoAzione();
    }
  }
  const timerAccount = config.installato === true && config.modo === 'vero'
    ? setInterval(() => { passoCambioAccount().catch(() => {}); }, collegamento.passoAccountMs ?? 60_000)
    : null;
  timerAccount?.unref?.();

  // nell'installato il login di Claude Code si chiede subito, in sottofondo: la prima pagina ha già la risposta di
  // Claude Code e non quella dei file (che sul Mac può dire «collegato» a login scaduto)
  if (config.installato === true && !collegamento.claudeCode) {
    try {
      claudeCodeVisto(config);
    } catch {
      // la pagina lo richiede comunque
    }
  }

  function rispondi(res, codice, corpo, intestazioni = {}) {
    const testo = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    res.writeHead(codice, {
      ...INTESTAZIONI,
      'Content-Type': typeof corpo === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(testo),
      ...intestazioni,
    });
    res.end(testo);
  }
  const errore = (res, codice, frase) => rispondi(res, codice, { errore: frase });

  function tokenGiusto(req) {
    const dato = req.headers['x-jarvis-token'];
    if (!token || typeof dato !== 'string' || dato.length !== token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(dato), Buffer.from(token));
  }

  /** Legge il corpo JSON. Oltre il limite continua a leggere e scarta, così la risposta 413 arriva intera. */
  function leggiCorpo(req, massimo = MASSIMO_CORPO) {
    return new Promise((resolve, reject) => {
      const pezzi = [];
      let lunghezza = 0;
      let troppo = false;
      req.on('data', (pezzo) => {
        lunghezza += pezzo.length;
        if (lunghezza > massimo) troppo = true;
        else pezzi.push(pezzo);
      });
      req.on('error', reject);
      req.on('end', () => {
        if (troppo) return reject(new ErroreJarvis('La richiesta è troppo grande.', { http: 413 }));
        try {
          const dato = JSON.parse(Buffer.concat(pezzi).toString('utf8') || '{}');
          if (!dato || typeof dato !== 'object' || Array.isArray(dato)) throw new Error('non è un oggetto');
          return resolve(dato);
        } catch {
          return reject(new ErroreJarvis('La richiesta non è un JSON valido.'));
        }
      });
    });
  }

  // la pagina del pannello (index.html) e quella della barra rapida (barra.html): lo stesso token, la stessa CSP
  function pagina(res, nome = 'index.html') {
    let html;
    try {
      html = fs.readFileSync(path.join(PUBBLICO, nome), 'utf8');
    } catch {
      return errore(res, 500, 'La pagina del pannello non c\'è.');
    }
    if (!html.includes(SEGNAPOSTO_TOKEN)) return errore(res, 500, 'Nella pagina manca il posto per il token.');
    const nonce = crypto.randomBytes(16).toString('base64');
    html = html.replace(SEGNAPOSTO_TOKEN, `<meta name="jarvis-token" content="${token}">`).replace(/<script\b/g, `<script nonce="${nonce}"`);
    return rispondi(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp(nonce) });
  }

  function statico(res, nome) {
    // un solo livello, nomi semplici, estensioni da una lista chiusa: il percorso non si decodifica mai
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(nome) || nome.includes('..')) return errore(res, 404, 'Non trovato.');
    const tipo = TIPI[path.extname(nome).toLowerCase()];
    if (!tipo) return errore(res, 404, 'Non trovato.');
    const file = path.join(PUBBLICO, nome);
    let contenuto;
    try {
      if (!fs.statSync(file).isFile()) return errore(res, 404, 'Non trovato.');
      contenuto = fs.readFileSync(file);
    } catch {
      return errore(res, 404, 'Non trovato.');
    }
    res.writeHead(200, { ...INTESTAZIONI, 'Cache-Control': 'no-cache', 'Content-Type': tipo, 'Content-Length': contenuto.length });
    return res.end(contenuto);
  }

  /**
   * La scheda di una persona: chiesta a SBK al momento, tenuta in memoria per cinque minuti.
   * Senza SBK (modalità vero) è quella provvisoria che il cervello ha già preparato, se c'è: il server non la cerca.
   */
  async function schedaDi(nome) {
    const chiave = nome.toLowerCase();
    if (config.sbk.tipo !== 'comando') {
      const pronta = dati.leggiPersone()[chiave];
      if (pronta) return pronta;
      throw new ErroreJarvis(`Non ho ancora una scheda di «${nome}». Chiedila in chat («chi è ${nome}»): la prepara il cervello cercando nelle fonti.`, { http: 404 });
    }
    const tenuta = schede.get(chiave);
    if (tenuta && orologio().getTime() - tenuta.quando < 5 * 60000) return tenuta.promessa;
    if (schedeInCorso >= 3) throw new ErroreJarvis('Sto già cercando altre persone: riprova fra un momento.', { http: 429 });
    schedeInCorso += 1;
    const promessa = sbk
      .persona(nome)
      .then((trovata) => {
        // con SBK vero la scheda di `lookup` si completa con la sua memoria (cerchia, canali, primo contatto) e con
        // la storia da quello che Jarvis gli ha dato: tutto letto da file, senza lanciare altro
        const persona = config.sbk.contratto === 'cli'
          ? arricchisciScheda(trovata, {
            voce: voceDellaMemoria(leggiMemoria(config), trovata),
            storia: storiaDaRegistro(leggiRegistro(config), trovata, orologio()),
          })
          : trovata;
        dati.ricordaPersona(persona);
        // quello che SBK ha estratto su di lei (lo stadio «conoscenza»): letto dai suoi file, solo per la scheda, non
        // si copia nei dati di Jarvis. Il campo c'è solo se SBK sa qualcosa di lei.
        let conoscenza = null;
        let presentazioni = null;
        try {
          conoscenza = conoscenzaDi(leggiConoscenza(config, orologio()), persona);
        } catch {
          conoscenza = null; // la scheda resta quella di sempre
        }
        // chi può presentartela, dalla rete di SBK (lib/sbk/rete.mjs): letta dai suoi file, solo per la scheda
        try {
          presentazioni = presentazioniPer(leggiRete(config), persona);
        } catch {
          presentazioni = null;
        }
        return { ...persona, ...(conoscenza ? { conoscenza } : {}), ...(presentazioni ? { presentazioni } : {}) };
      })
      .catch((errore) => {
        // SBK vero non conosce la persona (o non ha ancora i dati): se il cervello ne ha già preparata una
        // provvisoria cercando nelle fonti, si mostra quella, che lo dice da sé
        if (config.sbk.contratto === 'cli' && errore instanceof ErroreSbk && ['non-trovato', 'non-disponibile'].includes(errore.tipo)) {
          const provvisoria = dati.leggiPersone()[chiave];
          if (provvisoria?.provvisoria) return provvisoria;
          throw new ErroreJarvis(`SBK non conosce «${nome}». Chiedila in chat («chi è ${nome}»): la cerca il cervello nelle fonti.`, { http: 404 });
        }
        throw errore;
      })
      .finally(() => {
        schedeInCorso -= 1;
      });
    schede.set(chiave, { quando: orologio().getTime(), promessa });
    promessa.catch(() => schede.delete(chiave));
    if (schede.size > 200) schede.delete(schede.keys().next().value);
    return promessa;
  }

  async function apiPersona(res, indirizzo) {
    const nome = (indirizzo.searchParams.get('nome') ?? '').trim();
    if (!nome || nome.length > 200) return errore(res, 400, 'Scrivi il nome della persona da cercare.');
    const persona = await schedaDi(nome);
    const riguarda = (altro) => uguali(altro, persona.nome) || (persona.email && uguali(altro, persona.email));
    return rispondi(res, 200, {
      persona,
      collegati: {
        bozze: dati.leggiBozze().filter((b) => riguarda(b.persona?.nome) || riguarda(b.persona?.email)).map((b) => b.id),
        task: dati.leggiTask().filter((t) => riguarda(t.persona)).map((t) => t.id),
        riunioni: dati.leggiRiunioni().filter((r) => r.partecipanti.some((p) => riguarda(p.nome) || riguarda(p.email))).map((r) => r.id),
      },
    });
  }

  function ricalcola() {
    try {
      giro?.ricalcolaTask();
    } catch {
      // l'elenco si rifà al prossimo giro
    }
  }

  /**
   * Il clic su una fonte nel pannello: «verifica» rifà adesso il controllo, «avvia» apre la finestra con il login
   * ufficiale. La pagina manda solo l'id: cosa lanciare lo dice la configurazione.
   */
  async function apiFonte(res, corpo) {
    const fonte = typeof corpo.id === 'string' ? config.fonti.elenco.find((f) => f.id === corpo.id) : null;
    if (!fonte) throw new ErroreJarvis('Questa fonte non è nell\'elenco.', { http: 404 });

    if (corpo.azione === 'avvia') {
      if (!fonte.avvia) throw new ErroreJarvis(`Per «${fonte.nome}» non c'è un comando di collegamento: segui i passi della scheda.`, { http: 409 });
      const prima = finestreAperte.get(fonte.id);
      if (prima && orologio().getTime() - prima < ATTESA_FINESTRA_MS) {
        throw new ErroreJarvis('La finestra del collegamento si è appena aperta: cercala fra le finestre aperte.', { http: 429 });
      }
      finestreAperte.set(fonte.id, orologio().getTime());
      try {
        const aperta = await apriTerminale({ comando: fonte.avvia, titolo: `${config.nome} - ${fonte.nome}` });
        return rispondi(res, 200, { ok: true, messaggio: `Si è aperta una finestra con «${aperta.comando}»: finisci lì il login, poi premi «Verifica adesso».` });
      } catch (sbaglio) {
        finestreAperte.delete(fonte.id);
        throw sbaglio;
      }
    }

    if (corpo.azione !== 'verifica') throw new ErroreJarvis('Su una fonte puoi chiedere «verifica» oppure «avvia».');
    if (fonte.tipo === 'fisso') throw new ErroreJarvis('È una fonte di esempio: il suo stato è scritto nella configurazione.', { http: 409 });
    if (fonte.tipo === 'sbk') {
      dati.creaOrdine({ tipo: 'giro' });
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: 'Parte un giro: lo stato di SBK si aggiorna appena finisce.' });
    }
    if (fonte.tipo === 'cervello') {
      if (config.modo !== 'vero') throw new ErroreJarvis('Le fonti del cervello si rileggono solo in modalità vero.', { http: 409 });
      if (!statoCervello(dati).acceso) {
        throw new ErroreJarvis('Il cervello è spento: è lui che legge questa fonte. Accendilo, poi premi di nuovo «Verifica adesso».', { http: 409 });
      }
      dati.creaOrdine({ tipo: 'fonti' }); // ce n'è al massimo uno aperto: premere più volte non ne fa altri
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: 'Ho chiesto al cervello di rileggere le fonti: lo stato si aggiorna appena ha finito.' });
    }
    if (verificheInCorso.has(fonte.id)) throw new ErroreJarvis('Sto già controllando questa fonte.', { http: 429 });
    verificheInCorso.add(fonte.id);
    try {
      const esito = await verificaFonte({ dati, fonte, adesso: orologio(), prove: collegamento.prove });
      const frase = esito.stato === 'collegata' ? `${fonte.nome}: collegata.` : `${fonte.nome}: non ancora.${esito.dettaglio ? ` ${esito.dettaglio}` : ''}`;
      return rispondi(res, 200, { ok: true, stato: esito.stato, messaggio: frase });
    } finally {
      verificheInCorso.delete(fonte.id);
    }
  }

  /**
   * Slack, posta o calendario: «prova» (la prova vera del collegamento; se va, le credenziali restano nella cartella
   * dati e parte la prima lettura, in sottofondo), «rileggi», «scollega». Solo con i dati veri. Nella risposta mai
   * una credenziale: solo una frase.
   */
  async function apiDiretta(res, corpo) {
    const id = typeof corpo.id === 'string' ? corpo.id : '';
    if (config.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non si collega niente di vero: lo fai nell\'assistente con i tuoi dati.', { http: 400 });
    if (corpo.azione === 'prova') {
      const esito = await provaDiretta({ cartellaDati: config.cartellaDati, id, campi: corpo.campi, adesso: orologio(), prove: proveDirette });
      // collegata con la chiave: l'ultima strada collegata vince, quella «con Claude» si spegne (quello letto resta)
      if (FONTI_CON_CLAUDE.includes(id) && conClaude(config.cartellaDati, id)) {
        scollegaConnettore(config.cartellaDati, id);
        applicaConnettori(config);
        applicaARichiesta(config);
      }
      // GitHub con il token: la strada con `gh` accesa dal pannello si spegne (una strada alla volta)
      if (id === 'github' && leggiGh(config.cartellaDati).acceso) {
        smettiGh(config.cartellaDati);
        applicaGh(config);
      }
      // in sottofondo: la pagina vede l'avanzamento a ogni aggiornamento
      Promise.resolve().then(() => lettore.leggi(id, { settimane: 4 })).catch(() => {});
      // gli strumenti di lavoro leggono lo stato di adesso, non le ultime settimane; il database solo l'elenco delle
      // tabelle (i dati li legge quando glieli chiedi)
      const poi = servizio(id)?.aRichiesta
        ? 'Leggo l\'elenco delle tabelle e delle colonne (solo i nomi): poi chiedimi in chat il dato che ti serve.'
        : servizio(id) ? 'Ho cominciato la prima lettura.' : 'Ho cominciato a leggere le ultime 4 settimane.';
      return rispondi(res, 200, { ok: true, messaggio: `${esito.messaggio} ${poi}` });
    }
    if (corpo.azione === 'rileggi') {
      // collegata «con Claude»: la rilegge il cervello
      if (conClaude(config.cartellaDati, id)) return apiConnettore(res, { id, azione: 'rileggi' });
      const s = statoDirette(config.cartellaDati)?.[id];
      if (s?.collegata !== true) throw new ErroreJarvis('Questa fonte non è collegata.', { http: 400 });
      // si chiede subito, così un «non ancora» (i limiti di uno strumento di lavoro) arriva alla pagina; la lettura
      // va avanti in sottofondo
      lettore.leggi(id, { settimane: 1 }).catch(() => {});
      return rispondi(res, 200, { ok: true, messaggio: servizio(id)?.aRichiesta ? 'Rileggo l\'elenco delle tabelle.' : 'riassunto' in s ? 'Rileggo adesso.' : 'Rileggo l\'ultima settimana.' });
    }
    if (corpo.azione === 'scollega') {
      // Slack: la chiave si revoca presso Slack; posta e calendario: la frase dice cosa vale ancora, la pagina mostra
      // i passi per revocarlo
      const esito = await scollegaDiretta({ cartellaDati: config.cartellaDati, id, prove: proveDirette });
      return rispondi(res, 200, { ok: true, messaggio: esito.messaggio, revocata: esito.revocata });
    }
    throw new ErroreJarvis('Sulla fonte puoi fare «prova», «rileggi» oppure «scollega».', { http: 400 });
  }

  /**
   * Il cervello dell'assistente installato, dalla pagina: «accendi» apre la finestra con la sessione del Claude Code di
   * chi lo usa (solo se c'è ed è collegato); «spegni» chiede alla sessione di chiudersi. Fuori dall'installato il
   * cervello si accende dal terminale, come sempre.
   */
  async function apiCervello(res, corpo) {
    rileggiAccount();
    if (config.installato !== true) {
      throw new ErroreJarvis('Da qui il cervello si accende solo nell\'assistente installato: dal terminale, «node avvia.mjs --cervello».', { http: 409 });
    }
    if (corpo.azione === 'spegni') {
      const acceso = statoCervello(dati).acceso;
      if (acceso) chiediSpegnimentoCervello(config.cartellaDati, orologio());
      // sul Mac, con le impostazioni di base del Terminale, la finestra resta aperta con «[Processo completato]»
      const finestra = SU_MAC ? 'fra un momento si ferma, poi chiudi pure la sua finestra del Terminale' : 'la sua finestra si chiude fra un momento';
      return rispondi(res, 200, { ok: true, messaggio: acceso ? `Spengo il cervello: ${finestra}.` : 'Il cervello era già spento.' });
    }
    // «Ho fatto, ricontrolla»: Claude Code adesso, con l'account scritto adesso nella configurazione
    if (corpo.azione === 'ricontrolla') {
      rileggiAccount();
      const c = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
      // `trovato`: la pagina mostra la frase solo se non è cambiato niente (con Claude Code trovato si vede già il caso nuovo)
      return rispondi(res, 200, { ok: true, trovato: c.trovato === true, messaggio: !c.trovato ? 'Claude Code ancora non c\'è su questo computer.' : c.collegato ? 'Claude Code c\'è, e sei entrato.' : c.motivo === 'scaduto' ? 'Claude Code c\'è, ma il login è scaduto.' : 'Claude Code c\'è, ma non sei ancora entrato con il tuo account.' });
    }
    // «Entra adesso»: Claude Code nel Terminale con l'account e l'ambiente del cervello (cervello/entra-in-claude.mjs)
    if (corpo.azione === 'entra') {
      rileggiAccount();
      const c = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
      if (!c.trovato) throw new ErroreJarvis('Claude Code non c\'è su questo computer: prima installalo, poi «Ho fatto, ricontrolla».', { http: 409 });
      if (c.collegato) return rispondi(res, 200, { ok: true, messaggio: 'Sei già entrato: puoi accendere il cervello.' });
      await apriTerminale({
        comando: [process.execPath, path.join('cervello', 'entra-in-claude.mjs')],
        cartella: RADICE,
        titolo: `${config.nome} - entra in Claude`,
        finale: null,
        ambiente: ambienteDelCervello(process.env, { fileConfig: collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG }),
      });
      return rispondi(res, 200, { ok: true, messaggio: `Si apre ${TERMINALE} con Claude Code: entra con il tuo account. Questa pagina se ne accorge da sola.` });
    }
    // «Usa questo» accanto a un account dell'elenco: il cervello passa a quell'account (se è acceso, riparte)
    if (corpo.azione === 'account') {
      if (typeof corpo.chiave !== 'string' || !corpo.chiave) throw new ErroreJarvis('Quale account?', { http: 400 });
      return rispondi(res, 200, { ok: true, messaggio: await usaAccount(corpo.chiave) });
    }
    // «Cambia da solo quando un account finisce il limite»: acceso o spento
    if (corpo.azione === 'automatico') {
      const fileConfig = collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG;
      if (!fileConfig) throw new ErroreJarvis('Non so dov\'è la configurazione dell\'assistente.', { http: 500 });
      const acceso = corpo.acceso === true;
      scriviCambioAutomatico(fileConfig, acceso);
      config.cervello.cambioAutomatico = acceso;
      return rispondi(res, 200, { ok: true, messaggio: acceso ? 'Quando un account finisce il limite, passo da solo al primo che funziona.' : 'Cambio da solo spento: l\'account lo scegli tu.' });
    }
    if (corpo.azione !== 'accendi') throw new ErroreJarvis('Sul cervello puoi fare «accendi», «spegni», «entra», «ricontrolla», «account» oppure «automatico».', { http: 400 });
    if (statoCervello(dati).acceso) throw new ErroreJarvis('Il cervello è già acceso.', { http: 409 });
    // chiesto adesso, con l'ambiente del cervello (la cartella dell'account di «cervello.ambiente» compresa)
    const claude = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
    if (!claude.trovato) throw new ErroreJarvis('Claude Code non c\'è su questo computer: installalo, entra con il tuo account e poi riprova.', { http: 409 });
    if (!claude.collegato) throw new ErroreJarvis(fraseNonCollegato(claude, { terminale: TERMINALE, comando: comandoPerEntrare(config.cervello.ambiente) }), { http: 409 });
    await accendiCervello({ config, fileConfig: collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG, apriTerminale });
    return rispondi(res, 200, { ok: true, messaggio: 'Accendo il cervello: si apre la sua finestra. Per spegnerlo, «Spegni il cervello» qui oppure chiudi quella finestra.' });
  }

  /**
   * Il task manager dell'assistente installato: «prova» controlla il connettore nel Claude Code della
   * persona con `claude mcp list` (senza usare il piano) e, se risponde, lo segna collegato; «rileggi» chiede al
   * cervello di rileggere i task; «scollega» smette di farli entrare. I task li legge sempre il cervello, solo con
   * gli strumenti di lettura (lib/collega/taskmanager.mjs). Nelle prove: `collegamento.claudeCode` (con
   * `programma`), `collegamento.connettoreTask` e `collegamento.esegui` al posto delle cose vere.
   */
  let provaTaskInCorso = false;
  async function apiTaskManager(res, corpo) {
    if (config.modo !== 'vero' || config.installato !== true) {
      throw new ErroreJarvis('Da qui il task manager si collega solo nell\'assistente installato: fuori si sceglie nella configurazione («taskManager»: «fonti»).', { http: 409 });
    }
    if (corpo.azione === 'scollega') {
      applicaTaskManager(config, salvaSceltaTask(config.cartellaDati, (s) => { s.acceso = false; }));
      // applicaTaskManager riparte dai suoi valori di base: i connettori «con Claude» si rimettono sopra
      applicaConnettori(config);
      ricalcola();
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: `Task manager scollegato: i task di ${TASK_MANAGER.prodotto} non entrano più. Nel tuo Claude Code il connettore resta com'è.` });
    }
    if (corpo.azione === 'rileggi') {
      if (!leggiSceltaTask(config.cartellaDati).acceso) throw new ErroreJarvis('Il task manager non è collegato.', { http: 400 });
      if (!statoCervello(dati).acceso) {
        throw new ErroreJarvis('I task li legge il cervello, che adesso è spento: accendilo in Personalizza («Il cervello»), poi premi di nuovo «Rileggi adesso».', { http: 409 });
      }
      dati.creaOrdine({ tipo: 'fonti' }); // ce n'è al massimo uno aperto: premere più volte non ne fa altri
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: 'Ho chiesto al cervello di rileggere i tuoi task: la pagina si aggiorna appena ha finito.' });
    }
    if (corpo.azione !== 'prova') throw new ErroreJarvis('Sul task manager puoi fare «prova», «rileggi» oppure «scollega».', { http: 400 });
    return rispondi(res, 200, { ok: true, messaggio: await collegaTaskManager() });
  }

  /** «Collega» del task manager (dalla sua scheda, o da «Collega quello che ho scelto»): la frase, oppure un errore. */
  async function collegaTaskManager() {
    if (config.modo !== 'vero' || config.installato !== true) {
      throw new ErroreJarvis('Da qui il task manager si collega solo nell\'assistente installato.', { http: 409 });
    }
    if (provaTaskInCorso) throw new ErroreJarvis('Sto già provando il collegamento.', { http: 429 });
    provaTaskInCorso = true;
    try {
      const claude = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
      if (!claude.trovato) {
        throw new ErroreJarvis('Il task manager lo leggo con il tuo Claude Code, che su questo computer non c\'è: installalo (Personalizza, «Il cervello»), entra con il tuo account e riprova.', { http: 409 });
      }
      if (!claude.collegato) {
        throw new ErroreJarvis(fraseNonCollegato(claude, { terminale: TERMINALE, comando: comandoPerEntrare(config.cervello.ambiente) }), { http: 409 });
      }
      const cartella = path.join(RADICE, 'cervello');
      dimenticaConnettore();
      const c = (collegamento.connettoreTask ?? (() => connettoreDelCervello(config)))();
      // il connettore si prova con lo stesso Claude Code che leggerà i task: quello del cervello, come lo trova
      // cervello/sessione.mjs
      const [nome, ...primi] = config.cervello.comando;
      let programma = null;
      try {
        programma = trovaProgramma(nome) ?? (nome === 'claude' ? claudeCodeQui().programma : null);
      } catch {
        programma = null;
      }
      const risultato = c.trovato
        ? await provaConnettoreTask({ programma, primi, server: c.server, cartella, ambiente: ambienteDelCervelloPer(config), esegui: collegamento.esegui })
        : { esito: 'manca', messaggio: fraseConnettoreMancante(c) };
      const ok = risultato.esito === 'ok';
      const quando = orologio().toISOString();
      const scelta = salvaSceltaTask(config.cartellaDati, (s) => {
        s.prova = { quando, esito: risultato.esito, messaggio: risultato.messaggio };
        if (ok) {
          if (!s.acceso || s.server !== c.server) s.dal = quando;
          s.acceso = true;
          s.server = c.server;
        }
      });
      applicaTaskManager(config, scelta);
      applicaConnettori(config);
      dopoAzione();
      if (!ok) throw new ErroreJarvis(risultato.messaggio, { http: 400 });
      let seguito = 'I task li legge il cervello: accendilo (Personalizza, «Il cervello») e la prima lettura parte da sola.';
      if (statoCervello(dati).acceso) {
        dati.creaOrdine({ tipo: 'fonti' });
        seguito = 'Il cervello legge i tuoi task adesso.';
      }
      return `Task manager collegato. ${seguito}`;
    } finally {
      provaTaskInCorso = false;
    }
  }

  /**
   * Slack, posta e calendario «con Claude», nell'assistente installato: «verifica» controlla il connettore
   * ufficiale nel Claude della persona con `claude mcp list` (senza usare il piano e senza vedere chiavi) e, se è
   * collegato, sceglie questa strada; «rileggi» chiede al cervello una lettura adesso; «scollega» spegne la strada
   * (quello già letto resta, la chiave se c'è torna a leggere). Le letture le fa sempre il cervello, solo con gli
   * strumenti di lettura (lib/collega/connettori.mjs). Nelle prove: `collegamento.claudeCode` (con `programma`) e
   * `collegamento.esegui` al posto delle cose vere.
   */
  const verificheConnettori = new Set();
  async function apiConnettore(res, corpo) {
    if (config.modo !== 'vero' || config.installato !== true) {
      throw new ErroreJarvis('Da qui Slack, la posta e il calendario si collegano «con Claude» solo nell\'assistente installato.', { http: 409 });
    }
    const id = typeof corpo.id === 'string' && FONTI_CON_CLAUDE.includes(corpo.id) ? corpo.id : null;
    if (!id) throw new ErroreJarvis('Fonte sconosciuta: «con Claude» si collegano Slack, la posta (Gmail) e il calendario (Google Calendar).', { http: 400 });
    const nome = CONNETTORI[id].nome;
    if (corpo.azione === 'scollega') {
      scollegaConnettore(config.cartellaDati, id);
      applicaConnettori(config);
      applicaARichiesta(config);
      dopoAzione();
      const chiave = statoDirette(config.cartellaDati)?.[id]?.collegata === true;
      return rispondi(res, 200, { ok: true, messaggio: `${nome} non lo leggo più con Claude. Quello che ho già letto resta.${chiave ? ' La tua chiave è ancora salvata: da adesso rileggo con quella.' : ''} Nel tuo Claude il connettore resta com'è.` });
    }
    if (corpo.azione === 'rileggi') {
      if (!conClaude(config.cartellaDati, id)) throw new ErroreJarvis(`${nome} non è collegato con Claude.`, { http: 400 });
      if (!statoCervello(dati).acceso) {
        throw new ErroreJarvis(`${nome} con Claude lo legge il cervello, che adesso è spento: accendilo in Personalizza («Il cervello»), poi premi di nuovo «Rileggi adesso».`, { http: 409 });
      }
      const bloccato = leggiConnettori(config.cartellaDati)[id].blocco;
      chiediLettura(config.cartellaDati, id, orologio());
      dati.creaOrdine({ tipo: 'fonti' }); // ce n'è al massimo uno aperto
      dopoAzione();
      // «Riprova» su un connettore da autorizzare è la stessa cosa: una lettura chiesta adesso, che dice se ora si usa
      return rispondi(res, 200, { ok: true, messaggio: bloccato
        ? `Riprovo ${nome}: il cervello guarda di nuovo il connettore. Se adesso si può usare la scheda diventa «collegata», se no te lo dice qui.`
        : `Ho chiesto al cervello di rileggere ${nome}: la scheda si aggiorna appena ha finito.` });
    }
    if (corpo.azione !== 'verifica') throw new ErroreJarvis(`Su ${nome} con Claude puoi fare «verifica», «rileggi» oppure «scollega».`, { http: 400 });
    return rispondi(res, 200, { ok: true, messaggio: await verificaConClaude(id) });
  }

  /**
   * «Collega» di Slack, posta o calendario «con Claude» (dalla scheda, o da «Collega quello che ho scelto»): controlla
   * il connettore con `claude mcp list` e, se c'è, sceglie questa strada. La frase, oppure un errore.
   */
  async function verificaConClaude(id) {
    if (config.modo !== 'vero' || config.installato !== true || !FONTI_CON_CLAUDE.includes(id)) {
      throw new ErroreJarvis('Da qui Slack, la posta e il calendario si collegano «con Claude» solo nell\'assistente installato.', { http: 409 });
    }
    const nome = CONNETTORI[id].nome;
    if (verificheConnettori.has(id)) throw new ErroreJarvis('Sto già verificando il connettore.', { http: 429 });
    verificheConnettori.add(id);
    try {
      const claude = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
      if (!claude.trovato) {
        throw new ErroreJarvis(`${nome} con Claude lo leggo con il tuo Claude Code, che su questo computer non c'è: installalo (Personalizza, «Il cervello»), entra con il tuo account e riprova.`, { http: 409 });
      }
      if (!claude.collegato) {
        throw new ErroreJarvis(fraseNonCollegato(claude, { terminale: TERMINALE, comando: comandoPerEntrare(config.cervello.ambiente) }), { http: 409 });
      }
      // lo stesso Claude Code e lo stesso ambiente che userà il cervello (come per il task manager)
      const [comando, ...primi] = config.cervello.comando;
      let programma = claude.programma ?? null;
      if (!programma) {
        try {
          programma = trovaProgramma(comando) ?? (comando === 'claude' ? claudeCodeQui().programma : null);
        } catch {
          programma = null;
        }
      }
      const risultato = await verificaConnettore({ id, programma, primi, cartella: path.join(RADICE, 'cervello'), ambiente: ambienteDelCervelloPer(config), esegui: collegamento.esegui });
      segnaVerifica(config.cartellaDati, id, risultato, orologio());
      applicaConnettori(config);
      applicaARichiesta(config);
      dopoAzione();
      if (risultato.esito !== 'ok') throw new ErroreJarvis(risultato.messaggio, { http: 400 });
      // «Connected» in `claude mcp list` vuol dire che il connettore risponde, non che l'accesso sia stato dato: se si può
      // usare lo dice la prima lettura (ACCESSO in lib/collega/connettori.mjs)
      let seguito = 'Lo provo alla prima lettura, che fa il cervello: accendilo (Personalizza, «Il cervello») e parte da sola.';
      if (statoCervello(dati).acceso) {
        dati.creaOrdine({ tipo: 'fonti' });
        seguito = id === 'calendario'
          ? 'Lo provo adesso con la prima lettura: prima le riunioni di oggi e dei prossimi giorni e l\'ultima settimana, poi a fette le altre tre.'
          : 'Lo provo adesso con la prima lettura: prima l\'ultima settimana, poi a fette le altre tre.';
      }
      const chiave = statoDirette(config.cartellaDati)?.[id]?.collegata === true ? ' La tua chiave resta salvata ma non la uso: se non ti serve più, scollegala dalla strada «Con una chiave tua».' : '';
      return `${nome}: il connettore «${risultato.nome}» c'è nel tuo Claude. ${seguito} Se l'accesso non è ancora stato dato, la scheda ti dice come darlo.${chiave}`;
    } finally {
      verificheConnettori.delete(id);
    }
  }

  /** Il Claude Code del cervello, pronto per `claude mcp list`: lo stesso programma e lo stesso ambiente. */
  async function claudeDelCervello(perche) {
    const claude = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
    if (!claude.trovato) {
      throw new ErroreJarvis(`${perche} con il tuo Claude Code, che su questo computer non c'è: installalo (Personalizza, «Il cervello»), entra con il tuo account e riprova.`, { http: 409 });
    }
    if (!claude.collegato) {
      throw new ErroreJarvis(fraseNonCollegato(claude, { terminale: TERMINALE, comando: comandoPerEntrare(config.cervello.ambiente) }), { http: 409 });
    }
    const [comando, ...primi] = config.cervello.comando;
    let programma = claude.programma ?? null;
    if (!programma) {
      try {
        programma = trovaProgramma(comando) ?? (comando === 'claude' ? claudeCodeQui().programma : null);
      } catch {
        programma = null;
      }
    }
    return { programma, primi, cartella: path.join(RADICE, 'cervello'), ambiente: ambienteDelCervelloPer(config), esegui: collegamento.esegui };
  }

  /**
   * «Gli altri connettori del tuo Claude» (lib/collega/altri.mjs): «guarda» (l'elenco vero, da `claude mcp list`,
   * senza chiamare il modello), «accendi» e «spegni» uno di claude.ai come fonte a richiesta. Solo nell'assistente
   * installato con i dati veri.
   */
  let guardaInCorso = false;
  async function apiAltriConnettori(res, corpo) {
    if (config.modo !== 'vero' || config.installato !== true) {
      throw new ErroreJarvis('Gli altri connettori del tuo Claude si accendono solo nell\'assistente installato.', { http: 409 });
    }
    if (corpo.azione === 'accendi') {
      const { nome } = accendiARichiesta(config.cartellaDati, corpo.server, orologio());
      applicaARichiesta(config);
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: `«${nome}» acceso, a richiesta: lo consulto solo quando me lo chiedi in chat o serve per un brief, sempre e solo in lettura. Nessuna lettura periodica. Se l'accesso non è ancora stato dato, me ne accorgo la prima volta che lo uso e qui ti dico come darlo.` });
    }
    if (corpo.azione === 'spegni') {
      const { nome } = spegniARichiesta(config.cartellaDati, corpo.server);
      applicaARichiesta(config);
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: `«${nome}» spento: da adesso non lo uso più. Nel tuo Claude il connettore resta com'è.` });
    }
    if (corpo.azione === 'riprova') {
      const { nome } = riprovaARichiesta(config.cartellaDati, corpo.server);
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: `Va bene: «${nome}» lo riprovo la prossima volta che serve, in chat o in un brief. Se l'accesso manca ancora, te lo dico qui.` });
    }
    if (corpo.azione !== 'guarda') throw new ErroreJarvis('Sugli altri connettori puoi fare «guarda», «accendi», «spegni» oppure «riprova».', { http: 400 });
    if (guardaInCorso) throw new ErroreJarvis('Sto già guardando i connettori del tuo Claude.', { http: 429 });
    guardaInCorso = true;
    try {
      const comeLanciare = await claudeDelCervello('Gli altri connettori li vedo');
      const esito = await guardaConnettori({ cartellaDati: config.cartellaDati, serverTask: config.taskManager?.server ?? null, adesso: orologio(), ...comeLanciare });
      if (!esito.ok) throw new ErroreJarvis(esito.messaggio, { http: 400 });
      applicaARichiesta(config);
      dopoAzione();
      return rispondi(res, 200, { ok: true, messaggio: esito.messaggio });
    } finally {
      guardaInCorso = false;
    }
  }

  /**
   * GitHub con il `gh` già collegato su questo computer (lib/collega/gh.mjs): «usa» (controlla che `gh` ci sia e sia
   * entrato, poi accende la strada) e «smetti». Solo nell'assistente installato con i dati veri.
   */
  async function apiGithubGh(res, corpo) {
    if (config.modo !== 'vero' || config.installato !== true) {
      throw new ErroreJarvis('La strada con gh si accende solo nell\'assistente installato.', { http: 409 });
    }
    if (config.githubDellaPersona?.attivo === true) {
      throw new ErroreJarvis('GitHub è già acceso nella tua configurazione («fonti.github»): da qui non lo cambio.', { http: 409 });
    }
    if (corpo.azione === 'smetti') {
      smettiGh(config.cartellaDati);
      applicaGh(config);
      dopoAzione();
      const token = statoDirette(config.cartellaDati)?.github?.collegata === true;
      return rispondi(res, 200, { ok: true, messaggio: `Non leggo più GitHub con gh.${token ? ' Il tuo token è ancora salvato: da adesso le PR le leggo con quello.' : ''}` });
    }
    if (corpo.azione !== 'usa') throw new ErroreJarvis('Sulla strada con gh puoi fare «usa» oppure «smetti».', { http: 400 });
    const programma = trovaGh(config);
    const prova = await provaGh({ programma, esegui: collegamento.eseguiGh });
    if (prova.esito !== 'ok') throw new ErroreJarvis(prova.messaggio, { http: 400 });
    usaGh(config.cartellaDati, { programma, chi: prova.chi }, orologio());
    applicaGh(config);
    dopoAzione();
    const token = statoDirette(config.cartellaDati)?.github?.collegata === true ? ' Il tuo token resta salvato ma non lo uso: se non ti serve più, scollegalo dalla strada «Con un token tuo».' : '';
    return rispondi(res, 200, { ok: true, messaggio: `GitHub collegato con gh${prova.chi ? ` (account ${prova.chi})` : ''}: le PR arrivano nel riquadro «Le tue PR» al prossimo giro, sempre e solo in lettura.${token}` });
  }

  /**
   * Per «Configurati da solo»: gh come lo trova il pannello, `claude mcp list` con lo stesso Claude Code e lo stesso
   * ambiente del cervello (come la verifica dei connettori), e le prove delle fonti della pagina (`proveDirette`: per il
   * database accendono prima il tunnel, se la persona l'ha scritto). Nelle prove `collegamento.configura` cambia la casa
   * e il resto.
   */
  function strumentiConfigura() {
    const comeClaude = async () => {
      const claude = await (collegamento.claudeCode ?? claudeCodeAdesso)(config);
      // perché no, con i due casi separati: Claude Code non c'è, oppure c'è ma non si è entrati (o il login è scaduto)
      if (!claude.trovato) return { programma: null, perche: 'manca' };
      if (!claude.collegato) return { programma: null, perche: claude.motivo === 'scaduto' ? 'scaduto' : 'mai' };
      const [comando, ...primi] = config.cervello.comando;
      let programma = claude.programma ?? null;
      if (!programma) {
        try {
          programma = trovaProgramma(comando) ?? (comando === 'claude' ? claudeCodeQui().programma : null);
        } catch {
          programma = null;
        }
      }
      return programma ? { programma, primi, cartella: path.join(RADICE, 'cervello'), ambiente: ambienteDelCervelloPer(config), esegui: collegamento.esegui } : null;
    };
    // i connettori scelti in «Collega quello che ho scelto»: la stessa strada del loro «Collega»
    const collegaConnettore = (gestito) => (gestito === 'task' ? collegaTaskManager() : verificaConClaude(gestito));
    return { trovaGh, eseguiGh: collegamento.eseguiGh, comeClaude, collegaConnettore, prove: proveDirette, ...(collegamento.configura ?? {}) };
  }

  /**
   * Un'immagine della chat, solo per la pagina dell'assistente (con il token, come le altre richieste): il tipo è quello
   * letto dai byte, e la risposta non si può eseguire né incorniciare.
   */
  function apiImmagine(res, indirizzo) {
    const trovata = leggiImmagine(config.cartellaDati, indirizzo.searchParams.get('id'));
    if (!trovata) return errore(res, 404, 'Questa immagine non c\'è più.');
    res.writeHead(200, {
      ...INTESTAZIONI,
      'Content-Type': trovata.mime,
      'Content-Length': trovata.byte.length,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': 'inline',
    });
    return res.end(trovata.byte);
  }

  async function apiPost(req, res, percorso) {
    // le scelte di aspetto possono portare un'immagine piccola (l'icona propria, già rimpicciolita dalla pagina)
    // e l'importazione dei md porta il testo dei file (lib/arrivi/pagina.mjs: al massimo 2 MB per volta), e un
    // messaggio della chat le sue immagini (lib/immagini.mjs)
    const corpo = await leggiCorpo(req, percorso === '/api/aspetto' ? 4 * MASSIMO_CORPO : percorso === '/api/arrivi' ? 48 * MASSIMO_CORPO : percorso === '/api/messaggio' ? MASSIMO_CORPO_MESSAGGIO : MASSIMO_CORPO);
    if (percorso === '/api/fonte') return apiFonte(res, corpo);
    if (percorso === '/api/diretta') return apiDiretta(res, corpo);
    // «Come scrivo»: le regole scritte dalla persona, l'interruttore, le proposte approvate o rifiutate da lei
    if (percorso === '/api/stile') return rispondi(res, 200, azioneStile(config.cartellaDati, corpo, orologio()));
    // «Su misura»: approvare, correggere, rifiutare, annullare, togliere. Solo da qui: il cervello può solo proporre
    if (percorso === '/api/su-misura') {
      const { tolti, ...esito } = azioneSuMisura(config.cartellaDati, corpo, orologio(), { negati: config.fonti.strumentiNegati });
      // quello che non vale più non resta in coda per il cervello
      chiudiOrdiniDi(dati, tolti);
      // e un riquadro su misura annullato esce dalla home
      togliDallaHome(config.cartellaDati, tolti);
      return rispondi(res, 200, { ...esito, suMisura: suMisuraPerLaPagina(config.cartellaDati, { dati, adesso: orologio() }) });
    }
    if (percorso === '/api/aspetto') {
      // l'icona del collegamento sul Desktop, se l'installabile ne ha messo uno: la pagina la manda disegnata. Si
      // controlla prima di salvare, così un'icona sbagliata non lascia le scelte a metà.
      const ico = config.icona && corpo.ico !== undefined ? icoDaPagina(corpo.ico) : null;
      const scelte = salvaScelte(config.cartellaDati, corpo);
      applicaAspetto(config, scelte);
      const desktop = ico ? scriviIconaDesktop(config, ico) : false;
      return rispondi(res, 200, { ok: true, desktop, aspetto: { ...aspettoPieno(scelte, baseDi(config)), desktop: Boolean(config.icona) } });
    }
    if (percorso === '/api/messaggio') {
      // il testo e le immagini (controllate e salvate con un nome del pannello: lib/immagini.mjs)
      const ordine = mandaMessaggio({ dati, cartellaDati: config.cartellaDati, corpo });
      dopoAzione();
      return rispondi(res, 200, { ok: true, ordine: ordine.id });
    }
    if (percorso === '/api/decisione') {
      if (typeof corpo.id !== 'string') throw new ErroreJarvis('Manca la domanda a cui rispondi.');
      const decisione = dati.rispondiDecisione(corpo.id, corpo.risposta);
      // la conferma di un comando: il sì si segna QUI, nel server, quando la persona preme il pulsante. È l'unico
      // posto da cui un comando delicato può diventare «approvato»: il cervello non ha un comando per farlo.
      const conferma = decisione.tipo === 'conferma' && decisione.richiesta;
      if (conferma) rispondiRichiesta(dati, decisione.richiesta, corpo.risposta === 'si', orologio());
      // in chat resta scritto a cosa si è risposto: per una conferma è il comando, non la domanda uguale per tutte
      const aCosa = conferma ? String(decisione.comando ?? '').replace(/\s+/g, ' ').slice(0, 200) : decisione.domanda;
      dati.aggiungiMessaggio({ da: 'tu', testo: `${corpo.risposta === 'si' ? (conferma ? 'Sì, una volta' : 'Sì') : 'No'} · ${aCosa}` });
      dati.creaOrdine({ tipo: 'decisione', decisione: { id: decisione.id, risposta: corpo.risposta } });
      ricalcola();
      dopoAzione();
      return rispondi(res, 200, { ok: true });
    }
    if (percorso === '/api/bozza') {
      dati.azioneBozza(corpo.id, corpo.azione, corpo.testo);
      ricalcola();
      return rispondi(res, 200, { ok: true });
    }
    if (percorso === '/api/task') {
      if (!['fatto', 'riapri'].includes(corpo.azione)) throw new ErroreJarvis('Sul task puoi dire «fatto» oppure «riapri».');
      dati.segnaTask(corpo.id, corpo.azione === 'fatto');
      ricalcola();
      return rispondi(res, 200, { ok: true });
    }
    if (percorso === '/api/giro') {
      dati.creaOrdine({ tipo: 'giro' });
      dopoAzione();
      return rispondi(res, 200, { ok: true });
    }
    // il tunnel del database: la pagina salva o toglie il comando e lo chiude; `node jarvis.mjs db` chiede di aprirlo
    // prima di una lettura (solo il comando salvato, solo se la porta non risponde)
    if (percorso === '/api/tunnel') {
      if (config.modo !== 'vero') throw new ErroreJarvis('Il tunnel del database c\'è solo con i tuoi dati veri.', { http: 409 });
      if (corpo.azione === 'apri' && !collegataNelFile(config.cartellaDati, 'database')) return rispondi(res, 200, { ok: true, aperto: false, lanciato: false });
      const credenziali = corpo.azione === 'apri' ? credenzialiDi(config.cartellaDati, 'database') : null;
      const esito = await azioneTunnel({ cartellaDati: config.cartellaDati, corpo, gestore: tunnel, credenziali, adesso: orologio() });
      return rispondi(res, 200, { ...esito, tunnel: tunnelPerLaPagina(config.cartellaDati, tunnel) });
    }
    // «Cosa può fare»: gli interruttori e le cartelle di lavoro. Solo da qui, con il token: il cervello non ci arriva
    if (percorso === '/api/permessi') {
      // sul Mac: apre la pagina «Accesso completo al disco» delle Impostazioni di sistema, dove la persona dà
      // l'accesso al Terminale. Un indirizzo fisso, senza shell: non cambia nessuna impostazione da solo
      if (corpo.azione === 'apri-impostazioni-disco') {
        if (process.platform !== 'darwin' && !collegamento.apriImpostazioni) throw new ErroreJarvis('Questo tasto c\'è solo sul Mac.', { http: 409 });
        await apriImpostazioni(INDIRIZZO_ACCESSO_DISCO);
        return rispondi(res, 200, { ok: true, messaggio: 'Ho aperto le Impostazioni di sistema su «Accesso completo al disco»: accendi Terminale, se vuoi che lavori anche nelle cartelle che macOS protegge.' });
      }
      const esito = azionePermessi(config, corpo, orologio());
      // gli strumenti del task manager negati per nome dipendono da «Aggiornare i miei task»
      applicaTaskManager(config);
      // applicaTaskManager riparte dai suoi valori di base: i connettori «con Claude» si rimettono sopra
      applicaConnettori(config);
      // e per ultimi gli strumenti che inviano dei canali accesi (lib/invii.mjs): gli altri li rimettono negati
      applicaInvii(config, inviiDaFonti(config));
      return rispondi(res, 200, esito);
    }
    // «Inviati da me»: «Annulla» su un invio automatico che aspetta. Solo da qui, con il token: il cervello non ci arriva
    if (percorso === '/api/invii') {
      if (corpo.azione !== 'annulla' || typeof corpo.id !== 'string') throw new ErroreJarvis('Azione non valida.', { http: 400 });
      const esito = annullaInvio(config.cartellaDati, corpo.id, orologio());
      if (esito === 'non-trovato') throw new ErroreJarvis('Questo invio non c\'è più: ricarica la pagina.', { http: 404 });
      if (esito !== 'annullato') throw new ErroreJarvis(esito === 'inviato' ? 'Troppo tardi: questo invio è già partito.' : 'Questo invio non aspetta più: ricarica la pagina.', { http: 409 });
      return rispondi(res, 200, { ok: true, messaggio: 'Annullato: non parte. Lo trovi in «Inviati da me», fra quelli annullati.', invii: inviiSicuri(config, orologio()) });
    }
    if (percorso === '/api/cervello') return apiCervello(res, corpo);
    if (percorso === '/api/taskmanager') return apiTaskManager(res, corpo);
    if (percorso === '/api/connettore') return apiConnettore(res, corpo);
    if (percorso === '/api/altri-connettori') return apiAltriConnettori(res, corpo);
    if (percorso === '/api/github-gh') return apiGithubGh(res, corpo);
    // «Configurati da solo» (lib/configura/pannello.mjs): solo dalla pagina, con il token
    if (percorso === '/api/configura') return rispondi(res, 200, await azioneConfigura({ config, corpo, adesso: orologio(), strumenti: strumentiConfigura(), dopo: dopoAzione }));
    // la barra rapida dell'app per Mac: accesa, spenta, la scorciatoia (lib/barra.mjs)
    if (percorso === '/api/barra') return rispondi(res, 200, azioneBarra(config, corpo));
    // «Memoria SBK» in Collega: prepara adesso, accendi, spegni, chi sei. La preparazione gira in sottofondo
    if (percorso === '/api/memoria-sbk') {
      const { promessa, ...esito } = azioneMemoriaSbk({ config, dati, corpo, adesso: orologio() });
      promessa?.then(() => dopoAzione());
      dopoAzione();
      return rispondi(res, 200, esito);
    }
    // «Il tuo SBK, il tuo Jarvis, i tuoi md»: importare i md, tenere, scartare, dimenticare, gli interruttori della porta
    if (percorso === '/api/arrivi') return rispondi(res, 200, azioneArrivi({ config, corpo, adesso: orologio() }));
    if (percorso === '/api/memoria') {
      if (config.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio la memoria è quella di prova: qui non si cancella niente.', { http: 400 });
      if (corpo.azione === 'dimentica-persona') dimenticaPersona(config.cartellaDati, corpo.chiave);
      else if (corpo.azione === 'dimentica-argomento') dimenticaArgomento(config.cartellaDati, corpo.chiave);
      else if (corpo.azione === 'dimentica-tutto') {
        dimenticaTutto(config.cartellaDati, orologio());
        // anche le immagini mandate in chat
        togliTutteLeImmagini(config.cartellaDati);
      }
      else throw new ErroreJarvis('Sulla memoria puoi fare «dimentica-persona», «dimentica-argomento» oppure «dimentica-tutto».', { http: 400 });
      return rispondi(res, 200, { ok: true, messaggio: corpo.azione === 'dimentica-tutto' ? 'Ho dimenticato tutto.' : 'Dimenticato.' });
    }
    if (percorso === '/api/spegni') {
      // Solo nell'assistente installato, che si riaccende dal collegamento sul Desktop o dal menu Start. Nel kit da
      // terminale il pannello può essere quello sempre acceso, con il cervello: lì si spegne da dove si è acceso.
      if (config.installato !== true) {
        throw new ErroreJarvis('Da qui non mi spengo: spegnimi da dove mi hai acceso (Ctrl+C nel terminale, oppure «node ferma.mjs»).', { http: 409 });
      }
      // La richiesta si scrive prima della risposta, così se non si scrive la pagina lo sa. La risposta parte comunque
      // prima dello spegnimento: avvia.mjs guarda il file ogni mezzo secondo e chiude il server solo dopo.
      try {
        chiediSpegnimento(config.cartellaDati, orologio());
      } catch {
        throw new ErroreJarvis('Non riesco a spegnermi adesso: riprova fra un momento.', { http: 500 });
      }
      return rispondi(res, 200, { ok: true, messaggio: 'Mi spengo.' });
    }
    return errore(res, 404, 'Non trovato.');
  }

  async function gestisci(req, res) {
    // 1. Host esatto: contro chi punta un nome qualunque a 127.0.0.1
    const host = req.headers.host;
    if (host !== `127.0.0.1:${porta}` && host !== `localhost:${porta}`) return errore(res, 403, 'Richiesta non permessa.');

    // req.url non si decodifica: si usa solo per separare il percorso dalla query
    const indirizzo = new URL(req.url, origine());
    const percorso = indirizzo.pathname;
    const api = percorso.startsWith('/api/');

    // 2. una pagina di un altro sito non può chiamare le API
    const sito = req.headers['sec-fetch-site'];
    if (api && sito !== undefined && sito !== 'same-origin' && sito !== 'none') return errore(res, 403, 'Richiesta non permessa.');

    // 3. metodi
    if (req.method !== 'GET' && req.method !== 'POST') return errore(res, 405, 'Metodo non permesso.');

    if (req.method === 'GET') {
      if (percorso === '/api/ping') return rispondi(res, 200, { jarvis: 'sbk', ...provaPing(token, indirizzo.searchParams.get('sfida')) });
      if (api) {
        if (!tokenGiusto(req)) return errore(res, 403, 'Manca il permesso: ricarica la pagina.');
        spegnimento?.visto(); // una richiesta con il token giusto: la pagina è aperta
        if (percorso === '/api/tutto') rileggiAccount();
        if (percorso === '/api/tutto') return rispondi(res, 200, componiTutto({ config, dati, info, orologio, gh: trovaGh, tunnel, fileConfig: collegamento.fileConfig ?? process.env.JARVIS_SBK_CONFIG, ...(collegamento.claudeCode ? { claude: collegamento.claudeCode } : {}), ...(collegamento.elencoAccount ? { elenco: collegamento.elencoAccount } : {}), ...(collegamento.connettoreTask ? { connettore: collegamento.connettoreTask } : {}) }));
        if (percorso === '/api/persona') return apiPersona(res, indirizzo);
        if (percorso === '/api/immagine') return apiImmagine(res, indirizzo);
        return errore(res, 404, 'Non trovato.');
      }
      if (percorso === '/' || percorso === '/index.html') return pagina(res);
      if (percorso === '/barra') return pagina(res, 'barra.html');
      return statico(res, percorso.slice(1));
    }

    // 4. POST: origine e tipo di contenuto, poi il token, e solo allora si legge il corpo
    if (!api) return errore(res, 404, 'Non trovato.');
    if (req.headers.origin !== origine() && req.headers.origin !== `http://localhost:${porta}`) return errore(res, 403, 'Richiesta non permessa.');
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return errore(res, 415, 'La richiesta deve essere in JSON.');
    if (!tokenGiusto(req)) return errore(res, 403, 'Manca il permesso: ricarica la pagina.');
    // il tunnel lo chiede anche `node jarvis.mjs db`, non solo la pagina: quella richiesta non dice che la pagina è aperta
    if (percorso !== '/api/tunnel') spegnimento?.visto();
    return apiPost(req, res, percorso);
  }

  const server = http.createServer((req, res) => {
    gestisci(req, res).catch((sbaglio) => {
      if (res.headersSent) return res.end();
      if (sbaglio instanceof ErroreJarvis) return errore(res, sbaglio.http, sbaglio.message);
      console.error('[pannello] errore inatteso:', sbaglio?.message ?? sbaglio);
      return errore(res, 500, 'Errore del pannello.');
    });
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;

  await new Promise((resolve, reject) => {
    server.once('error', (sbaglio) => {
      if (sbaglio.code === 'EADDRINUSE') {
        reject(new ErroreJarvis(`La porta ${config.porta} è già occupata: il pannello è già acceso, oppure la usa un altro programma.`));
      } else {
        reject(sbaglio);
      }
    });
    server.listen(config.porta, '127.0.0.1', resolve);
  });
  porta = server.address().port;
  // il token nasce solo dopo che l'ascolto è riuscito: una seconda copia non lo rigenera
  token = dati.leggiOCreaToken();
  const filePid = path.join(dati.cartella, 'pannello.pid');
  fs.writeFileSync(filePid, `${process.pid}\n`, 'utf8');
  // fuori dall'installato (o con 0 ore) non c'è nessun timer: non si spegne mai da solo
  spegnimento = creaSpegnimentoDaSolo({ ore: oreSenzaPagina(config), orologio, chiedi: () => chiediSpegnimento(config.cartellaDati, orologio()) });

  // Slack, posta e calendario: le riletture ogni tanto, solo con i dati veri (la prima lettura parte dalla prova)
  if (config.modo === 'vero') lettore.programma();

  // «Come mando i messaggi» (lib/invii.mjs): ogni pochi secondi, solo con il pannello acceso, gli invii automatici con
  // l'attesa finita (e non annullati) diventano «pronti» e il cervello riceve l'ordine di mandarli. A pannello spento
  // non parte niente: l'attesa riparte quando si riaccende
  const accesoDa = orologio();
  // Slack: prima che un invio diventi pronto, chi è nella conversazione si ricontrolla con la chiave di sola lettura
  const slackPerInvii = () => {
    if (collegamento.slackInvii !== undefined) return collegamento.slackInvii;
    let salvata = false;
    try {
      salvata = Boolean(collegataNelFile(config.cartellaDati, 'slack'));
      return salvata ? controlloreSlack({ token: credenzialiDi(config.cartellaDati, 'slack').token }) : null;
    } catch {
      // la chiave è salvata ma non si apre: non vale come «nessuna chiave», l'invio resta bozza
      return salvata ? slackChiaveRotta() : null;
    }
  };
  let ricontrollo = null;
  const passoInvii = async () => {
    if (ricontrollo) return;
    try {
      ricontrollo = ricontrollaSlack({ cartellaDati: config.cartellaDati, slack: slackPerInvii, conversazioni: inviiPuliti(leggiPermessi(config.cartellaDati).invii).conversazioni }, orologio());
      await ricontrollo;
    } catch {
      // ci riprova al passo dopo: senza ricontrollo l'invio Slack non diventa pronto
    } finally {
      ricontrollo = null;
    }
    try {
      const esito = maturaInvii({
        cartellaDati: config.cartellaDati,
        scelte: inviiPuliti(leggiPermessi(config.cartellaDati).invii),
        acceso: accesoDa,
        ordina: (voce) => {
          try {
            return dati.creaOrdine({ tipo: 'invio', invio: voce.id }).id;
          } catch {
            return null;
          }
        },
      }, orologio());
      if (esito.pronti.length) dopoAzione();
    } catch {
      // un file rovinato o occupato: ci riprova al passo dopo
    }
  };
  const timerInvii = config.modo === 'vero' ? setInterval(passoInvii, collegamento.passoInviiMs ?? 5000) : null;
  timerInvii?.unref?.();

  async function chiudi() {
    if (timerInvii) clearInterval(timerInvii);
    if (timerAccount) clearInterval(timerAccount);
    spegnimento.ferma();
    // il tunnel aperto da qui si chiude sempre con il pannello (con i programmi che ha lanciato)
    await tunnel.ferma().catch(() => {});
    await lettore.ferma().catch(() => {});
    try {
      if (fs.readFileSync(filePid, 'utf8').trim() === String(process.pid)) fs.rmSync(filePid, { force: true });
    } catch {
      // il file non c'è più
    }
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  return { porta, indirizzo: origine(), token, chiudi, spegnimento: { controlla: spegnimento.controlla } };
}
