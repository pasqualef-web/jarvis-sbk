// L'avviatore dell'assistente installato con l'installabile per Mac: il programma dell'app «Assistente AI»
// (l'equivalente di windows/Avviatore.cs e windows/Finestra.cs). Doppio clic sull'app:
// - se il pannello non è acceso lo accende (Node e il kit stanno dentro l'app, nessuna finestra del Terminale);
// - poi apre l'assistente in una finestra sua (WKWebView, il motore di Safari che c'è in ogni Mac): niente barra degli
//   indirizzi né schede, il nome scelto nel titolo, l'icona scelta nel Dock. L'indirizzo locale non si vede da nessuna
//   parte; i collegamenti verso fuori (Slack, Google) si aprono nel browser di sempre; la finestra non salva niente su
//   disco (né password, né moduli, né pagine).
// Prima di aprire la finestra controlla che sulla porta risponda davvero l'assistente: con una sfida casuale a cui
// risponde solo chi conosce il segreto della cartella dell'assistente (dati/.token); a un altro programma sulla stessa
// porta non apre niente. Un secondo doppio clic porta davanti la finestra già aperta: mai un doppione.
// Il microfono della chat passa da qui: il ponte della voce (più sotto) trascrive con il riconoscimento vocale del Mac
// e risponde solo alla pagina dell'assistente.
// La barra rapida (mac/Barra.swift): una scorciatoia da qualunque programma (di serie Cmd+Maiusc+2) apre una
// finestrella tipo Spotlight sulla stessa chat. Con la barra accesa, chiudere la finestra non chiude l'app: resta nel
// Dock e la scorciatoia funziona ancora (Cmd+Q, «Spegni» e l'installabile la chiudono del tutto).
//
// Opzioni (per l'installabile e per le prove, non per chi lo usa):
//   --ferma            chiude la finestra e spegne il pannello: lo usa l'installabile prima di cambiare i file
//   --senza-finestra   accende il pannello senza aprire la finestra (esce con 0 se risponde l'assistente)
//   --usa-questo-claude  fa usare all'assistente l'account di Claude Code della sessione che lo lancia (la pagina dà la
//                      frase da dire a un'altra sessione di Claude Code, con questo comando dentro): risponde in una riga
//
// Configurazione e dati stanno in ~/Library/Application Support/Assistente AI (oppure nella cartella in
// JARVIS_SBK_CASA, se c'è): l'app non ci scrive dentro e un'app nuova sopra la vecchia non li tocca. Il kit si copia da
// dentro l'app in <cartella dell'assistente>/programma/kit alla prima accensione di ogni versione: il cervello lavora
// in cervello/lavori, e il pacchetto firmato dell'app non si deve mai cambiare. Con il simbolo PROVA
// (mac/costruisci.sh --prova) cartella, porta e nome sono quelli di prova: una prova vera non tocca mai un assistente
// già installato sullo stesso Mac.
//
// Si compila con swiftc degli Strumenti da riga di comando di Apple (gratuiti): vedi mac/costruisci.sh.

import AppKit
import AVFoundation
import CryptoKit
import Darwin
import Speech
import WebKit

#if PROVA
let NOME_CARTELLA = "Assistente AI Prova"
let PORTA_DI_BASE = 4986
#else
let NOME_CARTELLA = "Assistente AI"
let PORTA_DI_BASE = 4985
#endif

// ───────────────────────────── cartelle e file ─────────────────────────────

let fm = FileManager.default

func unisci(_ base: String, _ pezzi: String...) -> String {
  pezzi.reduce(base) { ($0 as NSString).appendingPathComponent($1) }
}

/** La cartella dell'assistente: configurazione, dati, icona, la copia del kit. */
func cartellaAssistente() -> String {
  if let scelta = ProcessInfo.processInfo.environment["JARVIS_SBK_CASA"], scelta.hasPrefix("/") { return scelta }
  let supporto = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.path
    ?? unisci(NSHomeDirectory(), "Library", "Application Support")
  return unisci(supporto, NOME_CARTELLA)
}

let APP = Bundle.main.bundleURL.path
let NODE = unisci(APP, "Contents", "Helpers", "node")
let KIT_NELL_APP = unisci(APP, "Contents", "Resources", "kit")
let ICONA_DI_BASE = unisci(APP, "Contents", "Resources", "assistente.ico")

/** Versione e commit di questa app: se la copia del kit ne ha un'altra, si rifà. */
func timbro() -> String {
  let info = Bundle.main.infoDictionary ?? [:]
  let versione = info["CFBundleShortVersionString"] as? String ?? "?"
  let commit = info["AssistenteCommit"] as? String ?? "?"
  return "\(versione) \(commit)"
}

func leggi(_ file: String) -> String? {
  try? String(contentsOfFile: file, encoding: .utf8)
}

func primo(_ testo: String, _ schema: String) -> String? {
  guard let r = try? NSRegularExpression(pattern: schema),
        let m = r.firstMatch(in: testo, range: NSRange(testo.startIndex..., in: testo)),
        m.numberOfRanges > 1, let g = Range(m.range(at: 1), in: testo) else { return nil }
  return String(testo[g])
}

/** La porta scritta nella configurazione dell'assistente; prima del primo avvio vale quella di base. */
func porta(_ casa: String) -> Int {
  if let testo = leggi(unisci(casa, "config.json")), let p = primo(testo, "\"porta\"\\s*:\\s*(\\d{2,5})"), let n = Int(p) { return n }
  return PORTA_DI_BASE
}

/** Il segreto del pannello (dati/.token): lo scrive il pannello quando si accende. */
func segreto(_ casa: String) -> String? {
  guard let t = leggi(unisci(casa, "dati", ".token"))?.trimmingCharacters(in: .whitespacesAndNewlines),
        t.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else { return nil }
  return t
}

func esadecimale<S: Sequence>(_ b: S) -> String where S.Element == UInt8 {
  b.map { String(format: "%02x", $0) }.joined()
}

func uguali(_ a: String, _ b: String) -> Bool {
  let x = Array(a.utf8), y = Array(b.utf8)
  if x.count != y.count { return false }
  var diversi: UInt8 = 0
  for i in 0..<x.count { diversi |= x[i] ^ y[i] }
  return diversi == 0
}

// ───────────────────────────── chi risponde sulla porta ─────────────────────────────

enum Chi { case nessuno, assistente, altro }

/** Nessun rimando: chi risponde con un rimando non è l'assistente. */
final class SenzaRimandi: NSObject, URLSessionTaskDelegate {
  func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse,
                  newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

/**
 * Chi risponde sulla porta: l'assistente, un altro programma o nessuno. L'assistente lo dimostra rispondendo a una
 * sfida casuale con una prova (HMAC-SHA256) fatta con il segreto della sua cartella. Il segreto non viaggia mai.
 */
func chiRisponde(_ porta: Int, _ casa: String) -> Chi {
  var caso = [UInt8](repeating: 0, count: 24)
  guard SecRandomCopyBytes(kSecRandomDefault, caso.count, &caso) == errSecSuccess else { return .nessuno }
  let sfida = esadecimale(caso)
  let conf = URLSessionConfiguration.ephemeral
  conf.connectionProxyDictionary = [:]
  // la prima richiesta di un processo appena partito, con il computer carico, può metterci un po'
  conf.timeoutIntervalForRequest = 4
  conf.timeoutIntervalForResource = 4
  conf.urlCache = nil
  let sessione = URLSession(configuration: conf, delegate: SenzaRimandi(), delegateQueue: nil)
  defer { sessione.invalidateAndCancel() }
  var dati: Data?
  var risposta: URLResponse?
  let fatto = DispatchSemaphore(value: 0)
  sessione.dataTask(with: URL(string: "http://127.0.0.1:\(porta)/api/ping?sfida=\(sfida)")!) { d, r, _ in
    dati = d
    risposta = r
    fatto.signal()
  }.resume()
  if fatto.wait(timeout: .now() + 5) == .timedOut { return .nessuno }
  // nessuna risposta HTTP: sulla porta non c'è nessuno
  guard let http = risposta as? HTTPURLResponse else { return .nessuno }
  // una risposta con un errore o un rimando: sulla porta c'è qualcuno, ma non è l'assistente
  if http.statusCode != 200 { return .altro }
  let testo = String(decoding: (dati ?? Data()).prefix(4096), as: UTF8.self)
  guard let s = segreto(casa), let prova = primo(testo, "\"prova\"\\s*:\\s*\"([0-9a-f]{64})\"") else { return .altro }
  let codice = HMAC<SHA256>.authenticationCode(for: Data("assistente-ping:\(sfida)".utf8), using: SymmetricKey(data: Data(s.utf8)))
  return uguali(esadecimale(codice), prova) ? .assistente : .altro
}

// ───────────────────────────── Node, senza finestre ─────────────────────────────

/**
 * Il PATH dei programmi lanciati dall'app. Un'app aperta dal Finder ha solo le cartelle di sistema: davanti va il Node
 * dell'app (il gancio del cervello e i suoi comandi `node ../jarvis.mjs …` lo trovano), poi le cartelle dove di solito
 * stanno Claude Code (`~/.local/bin`), Homebrew e i programmi installati a mano (gh, aws…).
 */
func percorsoProgrammi(_ prima: String?) -> String {
  let casa = NSHomeDirectory()
  var cartelle = [unisci(APP, "Contents", "Helpers"), unisci(casa, ".local", "bin"), "/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin"]
  cartelle += (prima ?? "/usr/bin:/bin:/usr/sbin:/sbin").split(separator: ":").map(String.init)
  for sistema in ["/usr/bin", "/bin", "/usr/sbin", "/sbin"] where !cartelle.contains(sistema) { cartelle.append(sistema) }
  var viste = Set<String>()
  return cartelle.filter { !$0.isEmpty && viste.insert($0).inserted }.joined(separator: ":")
}

// ───────────────────────────── l'ambiente di Installer: inizio
// Aperta dal postinstall dell'installabile, l'app eredita l'ambiente dello script di Installer: un TMPDIR dentro
// PKInstallSandbox, che il Mac cancella a fine installazione (con quello il pannello non apre il tunnel del database
// né le sue cartelle di lavoro), e le variabili dell'installatore. Il postinstall apre già l'app con l'ambiente di un
// doppio clic; questa è la seconda cintura, perché l'app si può aprire da qualunque parte. Solo Foundation: la prova
// (prove/installatore-ambiente.test.mjs) compila questo blocco da solo.

/** Le variabili che Installer mette negli script del pacchetto: all'app e al pannello non servono. */
func variabileDellInstallatore(_ nome: String) -> Bool {
  ["SCRIPT_NAME", "PACKAGE_PATH", "INSTALL_PKG_SESSION_ID", "SHARED_INSTALLER_TEMP", "COMMAND_LINE_INSTALL"].contains(nome)
    || nome.hasPrefix("INSTALLER_")
}

/** La cartella temporanea della persona, quella che il Mac dà a un'app aperta dal Finder (nil se non la dice). */
func cartellaTemporaneaDellUtente() -> String? {
  let lunghezza = confstr(_CS_DARWIN_USER_TEMP_DIR, nil, 0)
  guard lunghezza > 0 else { return nil }
  var spazio = [CChar](repeating: 0, count: lunghezza)
  guard confstr(_CS_DARWIN_USER_TEMP_DIR, &spazio, lunghezza) > 0 else { return nil }
  let cartella = String(cString: spazio)
  return cartella.isEmpty ? nil : cartella
}

func cartellaCheEsiste(_ percorso: String) -> Bool {
  var cartella: ObjCBool = false
  return FileManager.default.fileExists(atPath: percorso, isDirectory: &cartella) && cartella.boolValue
}

/**
 * L'ambiente senza quello che lascia Installer: niente variabili dell'installatore e un TMPDIR che esiste. Se TMPDIR
 * manca o la sua cartella non c'è più, quella della persona; se il Mac non la dice, nessuno (Node usa /tmp).
 */
func ambienteSenzaInstallatore(_ ambiente: [String: String], temporanea: () -> String? = cartellaTemporaneaDellUtente) -> [String: String] {
  var pulito = ambiente.filter { !variabileDellInstallatore($0.key) }
  if let attuale = pulito["TMPDIR"], !attuale.isEmpty, cartellaCheEsiste(attuale) { return pulito }
  if let sua = temporanea(), cartellaCheEsiste(sua) { pulito["TMPDIR"] = sua } else { pulito.removeValue(forKey: "TMPDIR") }
  return pulito
}

/** Lo stesso per l'app: la finestra, i processi di WebKit e i programmi che apre. */
func ripulisciAmbienteDellApp() {
  let prima = ProcessInfo.processInfo.environment
  let dopo = ambienteSenzaInstallatore(prima)
  for nome in prima.keys where dopo[nome] == nil { unsetenv(nome) }
  for (nome, valore) in dopo where prima[nome] != valore { setenv(nome, valore, 1) }
}
// ───────────────────────────── l'ambiente di Installer: fine

/**
 * Lancia Node dell'app con il kit, in una sessione sua (resta acceso quando l'app si chiude) e senza ereditare niente
 * dall'avviatore: niente terminale, l'uscita va persa come su Windows. Torna il pid, o nil se non parte. L'ambiente è
 * quello dell'app senza quello che lascia Installer (vedi sopra).
 */
func lanciaNode(_ argomenti: [String], casa: String, kit: String) -> pid_t? {
  var ambiente = ambienteSenzaInstallatore(ProcessInfo.processInfo.environment)
  ambiente["PATH"] = percorsoProgrammi(ambiente["PATH"])
  ambiente["JARVIS_SBK_CASA"] = casa
  ambiente["JARVIS_SBK_CONFIG"] = unisci(casa, "config.json")
  let righe = ambiente.map { "\($0.key)=\($0.value)" }
  let tutti = [NODE] + argomenti

  var azioni: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&azioni)
  defer { posix_spawn_file_actions_destroy(&azioni) }
  posix_spawn_file_actions_addopen(&azioni, 0, "/dev/null", O_RDONLY, 0)
  posix_spawn_file_actions_addopen(&azioni, 1, "/dev/null", O_WRONLY, 0)
  posix_spawn_file_actions_addopen(&azioni, 2, "/dev/null", O_WRONLY, 0)
  posix_spawn_file_actions_addchdir_np(&azioni, kit)
  var attributi: posix_spawnattr_t?
  posix_spawnattr_init(&attributi)
  defer { posix_spawnattr_destroy(&attributi) }
  // una sessione sua, e nessun altro file aperto dell'avviatore (la serratura della finestra resta sua)
  posix_spawnattr_setflags(&attributi, Int16(POSIX_SPAWN_SETSID | POSIX_SPAWN_CLOEXEC_DEFAULT))

  let argv = tutti.map { strdup($0) } + [nil]
  let envp = righe.map { strdup($0) } + [nil]
  defer {
    argv.forEach { free($0) }
    envp.forEach { free($0) }
  }
  var pid: pid_t = 0
  let esito = posix_spawn(&pid, NODE, &azioni, &attributi, argv, envp)
  return esito == 0 ? pid : nil
}

/**
 * «--usa-questo-claude»: lo script del kit dentro l'app (usa-questo-claude.mjs), con il Node dell'app, l'ambiente di
 * chi lo lancia (è lì l'account di Claude Code da usare: CLAUDE_CONFIG_DIR) e la cartella dell'assistente. La risposta,
 * una riga, va nel terminale di chi l'ha lanciato; l'uscita è quella dello script. Niente finestra, niente pannello.
 */
func usaQuestoClaude(_ casa: String) -> Int32 {
  var ambiente = ambienteSenzaInstallatore(ProcessInfo.processInfo.environment)
  ambiente["PATH"] = percorsoProgrammi(ambiente["PATH"])
  ambiente["JARVIS_SBK_CASA"] = casa
  let p = Process()
  p.executableURL = URL(fileURLWithPath: NODE)
  p.arguments = [unisci(KIT_NELL_APP, "usa-questo-claude.mjs")]
  p.currentDirectoryURL = URL(fileURLWithPath: KIT_NELL_APP)
  p.environment = ambiente
  do {
    try p.run()
  } catch {
    print("Non fatto: non riesco a far partire il programma dell'assistente.")
    return 1
  }
  p.waitUntilExit()
  return p.terminationStatus
}

/** Vero se il processo figlio è finito (e lo raccoglie). */
func finito(_ pid: pid_t) -> Bool {
  var stato: Int32 = 0
  return waitpid(pid, &stato, WNOHANG) == pid
}

func pausa(_ secondi: Double) {
  Thread.sleep(forTimeInterval: secondi)
}

/**
 * Aspetta finché `ancora` è vero, al massimo `volte` pause da `ogni` secondi. (Non `for … where`: in Swift quel `where`
 * salta il giro ma non ferma il ciclo, e l'attesa durava sempre fino in fondo.)
 */
func aspetta(_ volte: Int, ogni: Double, finché ancora: () -> Bool) {
  var giri = 0
  while giri < volte && ancora() {
    pausa(ogni)
    giri += 1
  }
}

/** Spegne il pannello con `ferma.mjs` (che fa lo stesso controllo della sfida) e aspetta che sulla porta non ci sia più. */
func spegniPannello(_ casa: String, kit: String) {
  guard fm.fileExists(atPath: unisci(casa, "config.json")) else { return }
  if let pid = lanciaNode([unisci(kit, "ferma.mjs")], casa: casa, kit: kit) {
    aspetta(200, ogni: 0.1) { !finito(pid) }
  }
  aspetta(40, ogni: 0.25) { chiRisponde(porta(casa), casa) == .assistente }
}

// ───────────────────────────── il kit fuori dall'app ─────────────────────────────

/**
 * La copia del kit in <cartella dell'assistente>/programma/kit, della versione di questa app. Se c'è quella di una
 * versione di prima, prima si spegne il pannello acceso con quella, poi il kit si sostituisce tutto (un file che la
 * versione nuova non ha più non resta), come fa l'installabile per Windows con {app}\kit. Configurazione e dati non si
 * toccano: stanno fuori da `programma`.
 */
func preparaKit(_ casa: String) -> String? {
  let programma = unisci(casa, "programma")
  let kit = unisci(programma, "kit")
  let fileTimbro = unisci(programma, "versione.txt")
  let mio = timbro()
  if leggi(fileTimbro)?.trimmingCharacters(in: .whitespacesAndNewlines) == mio, fm.fileExists(atPath: unisci(kit, "avvia.mjs")) {
    return kit
  }
  if fm.fileExists(atPath: unisci(kit, "ferma.mjs")), chiRisponde(porta(casa), casa) == .assistente {
    spegniPannello(casa, kit: kit)
  }
  do {
    try fm.createDirectory(atPath: programma, withIntermediateDirectories: true)
    let nuovo = unisci(programma, "kit.nuovo")
    if fm.fileExists(atPath: nuovo) { try fm.removeItem(atPath: nuovo) }
    try fm.copyItem(atPath: KIT_NELL_APP, toPath: nuovo)
    if fm.fileExists(atPath: kit) { try fm.removeItem(atPath: kit) }
    try fm.moveItem(atPath: nuovo, toPath: kit)
    try "\(mio)\n".write(toFile: fileTimbro, atomically: true, encoding: .utf8)
    return kit
  } catch {
    return nil
  }
}

#if PROVA
/**
 * La variante di prova scrive la sua configurazione prima della prima accensione, con la sua porta: senza,
 * `avvia.mjs --installato` scriverebbe quella dell'assistente vero. Gli stessi campi di `preparaInstallato`.
 */
func configurazioneDiProva(_ casa: String) {
  let file = unisci(casa, "config.json")
  if fm.fileExists(atPath: file) { return }
  let grezzo: [String: Any] = [
    "modo": "vero", "installato": true, "pannello": ["porta": PORTA_DI_BASE], "cartellaDati": unisci(casa, "dati"),
    "icona": unisci(casa, "assistente.ico"), "sbk": ["incluso": true, "cartellaDati": unisci(casa, "sbk")],
    "taskManager": ["tipo": "nessuno"],
  ]
  if let dati = try? JSONSerialization.data(withJSONObject: grezzo, options: [.prettyPrinted, .sortedKeys]) {
    try? dati.write(to: URL(fileURLWithPath: file))
  }
}
#endif

/**
 * Accende il pannello se non è acceso e aspetta che risponda lui (al massimo 30 secondi). Si smette di aspettare anche
 * se sulla porta risponde un altro programma, o se il pannello appena acceso si è già chiuso (per esempio perché la
 * porta è occupata): allora si guarda un'ultima volta chi c'è.
 */
func accendi(_ casa: String) -> (chi: Chi, porta: Int) {
  try? fm.createDirectory(atPath: casa, withIntermediateDirectories: true)
  // l'icona del Dock: se nella cartella dell'assistente non c'è, quella di base (il pannello la riscrive quando ne scegli un'altra)
  let icona = unisci(casa, "assistente.ico")
  if !fm.fileExists(atPath: icona) { try? fm.copyItem(atPath: ICONA_DI_BASE, toPath: icona) }
  #if PROVA
  configurazioneDiProva(casa)
  #endif
  guard let kit = preparaKit(casa) else { return (.nessuno, porta(casa)) }
  var aperta = porta(casa)
  var chi = chiRisponde(aperta, casa)
  if chi == .nessuno {
    let pannello = lanciaNode([unisci(kit, "avvia.mjs"), "--installato"], casa: casa, kit: kit)
    for _ in 0..<120 {
      pausa(0.25)
      aperta = porta(casa)
      chi = chiRisponde(aperta, casa)
      if chi != .nessuno { break }
      if pannello == nil || finito(pannello!) {
        chi = chiRisponde(aperta, casa)
        break
      }
    }
  }
  return (chi, aperta)
}

// ───────────────────────────── una sola finestra per cartella ─────────────────────────────

/** I nomi di sistema di questa cartella dell'assistente: «mostrati» e «chiuditi». */
func nomeSegnale(_ casa: String, _ cosa: String) -> Notification.Name {
  let impronta = esadecimale(SHA256.hash(data: Data(casa.utf8)).prefix(8))
  return Notification.Name("\(Bundle.main.bundleIdentifier ?? "assistente").\(impronta).\(cosa)")
}

/** La serratura della finestra: un file nella cartella dell'assistente, con dentro il pid della finestra aperta. */
func fileSerratura(_ casa: String) -> String { unisci(casa, "finestra.lock") }

/** Prende la serratura; nil se la tiene già un'altra finestra di questa cartella. */
func prendiSerratura(_ casa: String) -> Int32? {
  try? fm.createDirectory(atPath: casa, withIntermediateDirectories: true)
  let fd = open(fileSerratura(casa), O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
  if fd < 0 { return nil }
  if flock(fd, LOCK_EX | LOCK_NB) != 0 {
    close(fd)
    return nil
  }
  ftruncate(fd, 0)
  let pid = "\(getpid())\n"
  _ = pid.withCString { write(fd, $0, strlen($0)) }
  return fd
}

/** Vero se una finestra di questa cartella è aperta (qualcuno tiene la serratura). */
func finestraAperta(_ casa: String) -> Bool {
  let fd = open(fileSerratura(casa), O_RDONLY | O_CLOEXEC)
  if fd < 0 { return false }
  defer { close(fd) }
  if flock(fd, LOCK_SH | LOCK_NB) != 0 { return true }
  flock(fd, LOCK_UN)
  return false
}

/**
 * Chiude la finestra aperta per questa cartella, se c'è, e aspetta che sia chiusa (al massimo 10 secondi). Se il
 * segnale non arriva (l'installabile gira fuori dalla sessione della persona), si ferma il processo della finestra:
 * solo se è proprio questa app.
 */
func chiudiFinestra(_ casa: String) {
  if !finestraAperta(casa) { return }
  DistributedNotificationCenter.default().postNotificationName(nomeSegnale(casa, "chiudi"), object: nil, userInfo: nil, deliverImmediately: true)
  aspetta(40, ogni: 0.25) { finestraAperta(casa) }
  guard finestraAperta(casa),
        let testo = leggi(fileSerratura(casa))?.trimmingCharacters(in: .whitespacesAndNewlines), let pid = pid_t(testo), pid > 1 else { return }
  var percorso = [CChar](repeating: 0, count: 4096)
  guard proc_pidpath(pid, &percorso, UInt32(percorso.count)) > 0,
        URL(fileURLWithPath: String(cString: percorso)).lastPathComponent == URL(fileURLWithPath: Bundle.main.executablePath ?? "").lastPathComponent else { return }
  kill(pid, SIGTERM)
  aspetta(40, ogni: 0.25) { finestraAperta(casa) }
}

// ───────────────────────────── la voce: inizio ─────────────────────────────
//
// Il ponte della voce fra la pagina e il riconoscimento vocale del Mac (il framework Speech di Apple). La pagina
// (pannello/pubblico/voce.js) chiede «stato», «ascolta», «ferma» o «annulla» con window.webkit.messageHandlers.voce;
// il ponte rimanda il testo parziale e quello finale con l'evento «assistente-voce». Risponde solo alla pagina
// dell'assistente (la cornice principale, http://127.0.0.1 sulla sua porta) e solo a queste quattro richieste: non legge
// né dice altro del sistema. L'audio va dal microfono al riconoscimento in memoria: non si scrive in nessun file.
// Riconosce sul computer quando il Mac lo permette per quella lingua (lo chiede esplicitamente:
// requiresOnDeviceRecognition); se no passa dal servizio di dettatura di Apple, e la pagina lo dice prima del primo uso.
// I permessi (microfono e riconoscimento vocale) li chiede il sistema la prima volta che si preme il microfono, con le
// frasi dell'Info.plist (mac/costruisci.sh); se la persona dice di no, la pagina spiega dove si ridanno. Il programma
// non cambia mai le impostazioni del sistema.
// Questo blocco non usa niente del resto del file: prove/voce.test.mjs lo compila da solo e ne prova le regole.

/** Vero solo per la pagina dell'assistente: la cornice principale, http://127.0.0.1 sulla porta dell'assistente. */
func richiestaDallAssistente(protocollo: String, host: String, porta: Int, principale: Bool, portaAssistente: Int) -> Bool {
  principale && portaAssistente > 0 && protocollo == "http" && host == "127.0.0.1" && porta == portaAssistente
}

/** Le sole richieste che la pagina può fare al ponte della voce. */
enum RichiestaVoce: Equatable {
  case stato(lingua: String)
  case ascolta(lingua: String, sessione: Int)
  case ferma(sessione: Int)
  case annulla(sessione: Int)
}

/** La lingua chiesta dalla pagina, solo nella forma «it» o «it-IT»: ogni altra cosa vale l'italiano. */
func linguaDellaVoce(_ valore: Any?) -> String {
  guard let s = valore as? String, s.utf8.count <= 6, s.range(of: "^[a-z]{2,3}(-[A-Z]{2})?$", options: .regularExpression) != nil else { return "it-IT" }
  return s
}

/** Il numero della sessione, come lo manda la pagina: un intero da 1 a un miliardo (non un sì o un no). */
func sessioneDellaVoce(_ valore: Any?) -> Int? {
  guard let n = valore as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
  let d = n.doubleValue
  guard d.rounded() == d, d >= 1, d <= 1_000_000_000 else { return nil }
  return Int(d)
}

/** La richiesta della pagina, se è una delle quattro e ben fatta; nil per tutto il resto. */
func leggiRichiestaVoce(_ corpo: Any) -> RichiestaVoce? {
  guard let d = corpo as? [String: Any], let cosa = d["cosa"] as? String else { return nil }
  switch cosa {
  case "stato":
    return .stato(lingua: linguaDellaVoce(d["lingua"]))
  case "ascolta":
    guard let s = sessioneDellaVoce(d["sessione"]) else { return nil }
    return .ascolta(lingua: linguaDellaVoce(d["lingua"]), sessione: s)
  case "ferma":
    guard let s = sessioneDellaVoce(d["sessione"]) else { return nil }
    return .ferma(sessione: s)
  case "annulla":
    guard let s = sessioneDellaVoce(d["sessione"]) else { return nil }
    return .annulla(sessione: s)
  default:
    return nil
  }
}

/** Che cosa dire alla pagina di un errore del riconoscimento: niente parlato, dettatura spenta, o un altro. */
func erroreDellaVoce(dominio: String, codice: Int) -> String {
  if dominio == "kAFAssistantErrorDomain" && codice == 1110 { return "niente" }
  if (dominio == "kLSRErrorDomain" && codice == 201) || (dominio == "kAFAssistantErrorDomain" && codice == 1700) { return "spento" }
  return "riconoscimento"
}

func permessoScritto(_ s: AVAuthorizationStatus) -> String {
  switch s {
  case .authorized: return "si"
  case .notDetermined: return "da-chiedere"
  default: return "no"
  }
}

func permessoScritto(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
  switch s {
  case .authorized: return "si"
  case .notDetermined: return "da-chiedere"
  default: return "no"
  }
}

/** Il riconoscimento per quella lingua, solo se è proprio quella (senza, il sistema ripiega sulla lingua della dettatura). */
func riconoscitoreDellaVoce(_ lingua: String) -> SFSpeechRecognizer? {
  guard let r = SFSpeechRecognizer(locale: Locale(identifier: lingua)) else { return nil }
  let base = { (t: String) in t.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? t }
  return base(r.locale.identifier) == base(lingua) ? r : nil
}

final class PonteVoce: NSObject, WKScriptMessageHandlerWithReply {
  /** Dice se il messaggio arriva dalla pagina dell'assistente: lo sa la finestra, che conosce la sua porta. */
  private let permessa: (WKScriptMessage) -> Bool
  /** Rimanda un evento alla pagina (la finestra lo manda solo se c'è ancora la pagina dell'assistente). */
  private let rimanda: ([String: Any]) -> Void
  private var sessione = 0
  private var riconoscitore: SFSpeechRecognizer?
  private var richiesta: SFSpeechAudioBufferRecognitionRequest?
  private var compito: SFSpeechRecognitionTask?
  private var motore: AVAudioEngine?
  private var limite: Timer?
  /** Vero mentre il Mac chiede alla persona i permessi del microfono o della dettatura (la prima volta). */
  private(set) var chiedePermessi = false
  /** Chiamata quando la persona ha risposto alla domanda dei permessi (la barra rapida torna davanti). */
  var dopoLaDomanda: (() -> Void)?

  init(permessa: @escaping (WKScriptMessage) -> Bool, rimanda: @escaping ([String: Any]) -> Void) {
    self.permessa = permessa
    self.rimanda = rimanda
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard permessa(m) else {
      replyHandler(nil, "Richiesta non permessa.")
      return
    }
    guard let r = leggiRichiestaVoce(m.body) else {
      replyHandler(nil, "Richiesta non valida.")
      return
    }
    switch r {
    case .stato(let lingua):
      replyHandler(stato(lingua), nil)
    case let .ascolta(lingua, s):
      ascolta(lingua, s) { replyHandler($0, nil) }
    case .ferma(let s):
      if s == sessione { ferma() }
      replyHandler(["ok": true], nil)
    case .annulla(let s):
      if s == sessione { annulla() }
      replyHandler(["ok": true], nil)
    }
  }

  /** Cosa c'è, senza chiedere niente alla persona: il riconoscimento per la lingua, se resta sul computer, i permessi. */
  private func stato(_ lingua: String) -> [String: Any] {
    let r = riconoscitoreDellaVoce(lingua)
    return [
      "disponibile": r != nil,
      "sulComputer": r?.supportsOnDeviceRecognition ?? false,
      "microfono": permessoScritto(AVCaptureDevice.authorizationStatus(for: .audio)),
      "riconoscimento": permessoScritto(SFSpeechRecognizer.authorizationStatus()),
      "app": Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "Assistente AI",
    ]
  }

  private func ascolta(_ lingua: String, _ nuova: Int, risposta: @escaping ([String: Any]) -> Void) {
    annulla() // una sessione sola alla volta
    sessione = nuova
    chiediPermessi { errore in
      // nel frattempo la pagina ha annullato, o ha chiesto un'altra sessione
      guard self.sessione == nuova else {
        risposta(["ok": false, "errore": "annullata"])
        return
      }
      if let errore {
        self.sessione = 0
        risposta(["ok": false, "errore": errore])
        return
      }
      risposta(self.avvia(lingua, nuova))
    }
  }

  /**
   * Il microfono, poi il riconoscimento vocale: se la persona non ha ancora risposto, li chiede il sistema (una volta
   * sola, con le frasi dell'Info.plist); se ha detto di no, non si chiede più e la pagina spiega dove si ridanno.
   */
  private func chiediPermessi(_ fatto: @escaping (String?) -> Void) {
    let qui: (String?) -> Void = { e in
      DispatchQueue.main.async {
        if self.chiedePermessi {
          self.chiedePermessi = false
          self.dopoLaDomanda?()
        }
        fatto(e)
      }
    }
    let riconoscimento = {
      switch SFSpeechRecognizer.authorizationStatus() {
      case .authorized: qui(nil)
      case .notDetermined:
        self.chiedePermessi = true
        SFSpeechRecognizer.requestAuthorization { s in qui(s == .authorized ? nil : "permesso-riconoscimento") }
      default: qui("permesso-riconoscimento")
      }
    }
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized:
      riconoscimento()
    case .notDetermined:
      chiedePermessi = true
      AVCaptureDevice.requestAccess(for: .audio) { si in
        if si { DispatchQueue.main.async { riconoscimento() } } else { qui("permesso-microfono") }
      }
    default:
      qui("permesso-microfono")
    }
  }

  private func avvia(_ lingua: String, _ s: Int) -> [String: Any] {
    guard let r = riconoscitoreDellaVoce(lingua) else {
      sessione = 0
      return ["ok": false, "errore": "lingua"]
    }
    guard r.isAvailable else {
      sessione = 0
      return ["ok": false, "errore": "non-disponibile"]
    }
    let sulComputer = r.supportsOnDeviceRecognition
    let richiesta = SFSpeechAudioBufferRecognitionRequest()
    richiesta.shouldReportPartialResults = true
    // sul computer quando si può: chiesto esplicitamente, così l'audio non esce dal Mac
    richiesta.requiresOnDeviceRecognition = sulComputer
    richiesta.addsPunctuation = true
    richiesta.taskHint = .dictation
    let motore = AVAudioEngine()
    let ingresso = motore.inputNode
    let formato = ingresso.outputFormat(forBus: 0)
    guard formato.sampleRate > 0, formato.channelCount > 0 else {
      sessione = 0
      return ["ok": false, "errore": "microfono"]
    }
    // l'audio passa solo da qui: dal microfono al riconoscimento, in memoria
    ingresso.installTap(onBus: 0, bufferSize: 1024, format: formato) { buffer, _ in richiesta.append(buffer) }
    motore.prepare()
    do {
      try motore.start()
    } catch {
      ingresso.removeTap(onBus: 0)
      sessione = 0
      return ["ok": false, "errore": "microfono"]
    }
    riconoscitore = r
    self.richiesta = richiesta
    self.motore = motore
    compito = r.recognitionTask(with: richiesta) { [weak self] risultato, errore in
      let testo = risultato?.bestTranscription.formattedString
      let chiuso = risultato?.speechRecognitionMetadata != nil
      let finale = risultato?.isFinal ?? false
      let e: (String, Int)? = errore.map { (($0 as NSError).domain, ($0 as NSError).code) }
      DispatchQueue.main.async { self?.risultato(s, testo: testo, chiuso: chiuso, finale: finale, errore: e) }
    }
    // al massimo un minuto e mezzo per volta, anche se la pagina non chiede di smettere
    limite = Timer.scheduledTimer(withTimeInterval: 90, repeats: false) { [weak self] _ in
      if self?.sessione == s { self?.ferma() }
    }
    return ["ok": true, "sulComputer": sulComputer]
  }

  private func risultato(_ s: Int, testo: String?, chiuso: Bool, finale: Bool, errore: (String, Int)?) {
    guard s == sessione, compito != nil else { return }
    if let testo {
      rimanda(["sessione": s, "tipo": "testo", "testo": testo, "chiuso": chiuso && !finale, "finale": finale])
    }
    if let (dominio, codice) = errore {
      rimanda(["sessione": s, "tipo": "errore", "errore": erroreDellaVoce(dominio: dominio, codice: codice), "codice": "\(dominio) \(codice)"])
    }
    if errore != nil || finale {
      chiudi()
      sessione = 0
      rimanda(["sessione": s, "tipo": "fine"])
    }
  }

  /** Smette di ascoltare: il microfono si spegne subito, il riconoscimento finisce con quello che ha sentito. */
  private func ferma() {
    guard compito != nil else { return }
    spegniMicrofono()
    richiesta?.endAudio()
    let s = sessione
    // il testo finale arriva di solito subito; se non arriva, si chiude lo stesso con quello che c'è
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
      guard let self, self.sessione == s, self.compito != nil else { return }
      self.compito?.cancel()
      self.chiudi()
      self.sessione = 0
      self.rimanda(["sessione": s, "tipo": "fine"])
    }
  }

  /** Smette senza dare niente alla pagina: la pagina se n'è andata, o ha annullato (Esc). */
  func annulla() {
    sessione = 0
    compito?.cancel()
    chiudi()
  }

  private func spegniMicrofono() {
    guard let m = motore else { return }
    m.stop()
    m.inputNode.removeTap(onBus: 0)
    motore = nil
  }

  private func chiudi() {
    spegniMicrofono()
    limite?.invalidate()
    limite = nil
    compito = nil
    richiesta = nil
    riconoscitore = nil
  }
}

// ───────────────────────────── la voce: fine ─────────────────────────────

// ───────────────────────────── la finestra ─────────────────────────────

let SFONDO = NSColor(srgbRed: 11 / 255, green: 12 / 255, blue: 13 / 255, alpha: 1)

func paginaNostra(_ titolo: String, _ testo: String) -> String {
  "<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\"><title>Assistente</title>" +
    "<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0b0c0d;color:#eceeed;" +
    "font:15px -apple-system,system-ui,sans-serif}div{max-width:460px;text-align:center;line-height:1.6}" +
    "p{color:#b7bcba}</style></head><body><div><h1 style=\"font-size:18px;font-weight:600\">\(titolo)</h1>" +
    "<p>\(testo)</p></div></body></html>"
}

final class Assistente: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
  let casa: String
  var finestra: NSWindow!
  var pagina: WKWebView!
  var origine = ""
  var indirizzo = ""
  /** La porta della pagina dell'assistente: il ponte della voce risponde solo a lei (0 finché non è aperta). */
  var portaPagina = 0
  var voce: PonteVoce!
  var osservatori: [NSKeyValueObservation] = []
  var oraIcona: Date?
  var controlloIcona: Timer?
  /** La barra rapida (mac/Barra.swift): la scorciatoia e la sua finestrella. */
  var barra: BarraRapida!
  /** Si sta riaccendendo il pannello (riaccendiSeSpento): una volta sola alla volta. */
  var riaccendendo = false

  init(casa: String) {
    self.casa = casa
  }

  func applicationDidFinishLaunching(_ notifica: Notification) {
    costruisciMenu()
    barra = BarraRapida(casa: casa, apri: { [weak self] dove in self?.apriNellaPagina(dove) })
    apriFinestra()
    caricaIcona()
    // la pagina riscrive il file dell'icona quando ne scegli un'altra: il Dock la riprende
    controlloIcona = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in self?.caricaIcona() }
    let centro = DistributedNotificationCenter.default()
    centro.addObserver(forName: nomeSegnale(casa, "mostra"), object: nil, queue: .main) { [weak self] _ in self?.portaDavanti() }
    centro.addObserver(forName: nomeSegnale(casa, "chiudi"), object: nil, queue: .main) { [weak self] _ in self?.chiudiTutto() }
    NSApp.activate(ignoringOtherApps: true)
    let casa = self.casa
    DispatchQueue.global(qos: .userInitiated).async {
      let (chi, porta) = accendi(casa)
      DispatchQueue.main.async { self.acceso(chi, porta) }
    }
  }

  // con la barra accesa l'app resta nel Dock anche a finestra chiusa, così la scorciatoia funziona ancora
  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { !(barra?.accesa ?? false) }

  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    portaDavanti()
    return true
  }

  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

  func acceso(_ chi: Chi, _ porta: Int) {
    if chi != .assistente {
      // sulla porta c'è un altro programma (o l'assistente non si è acceso): non si apre niente, così nessuno può
      // farsi passare per l'assistente e farsi dare le credenziali
      let avviso = NSAlert()
      avviso.alertStyle = .warning
      avviso.messageText = "Assistente"
      avviso.informativeText = chi == .altro
        ? "Sulla porta \(porta) risponde un altro programma, non l'assistente: per sicurezza non apro niente. Chiudi quel programma (o riavvia il computer) e riapri l'assistente."
        : "L'assistente non si è acceso. Riprova fra poco; se succede ancora, riavvia il computer."
      avviso.runModal()
      NSApp.terminate(nil)
      return
    }
    origine = "http://127.0.0.1:\(porta)"
    indirizzo = origine + "/"
    portaPagina = porta
    pagina.load(URLRequest(url: URL(string: indirizzo)!))
    barra.prepara(porta: porta)
  }

  // La misura di base è grande quanto basta perché la home abbia quattro colonne, entro il 92% dello schermo. La
  // misura e il posto scelti dalla persona si ritrovano alla riapertura (li tiene macOS, per questa app).
  func apriFinestra() {
    let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let misura = NSSize(width: min(1600, area.width * 0.92), height: min(1000, area.height * 0.92))
    finestra = NSWindow(contentRect: NSRect(origin: .zero, size: misura), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    finestra.title = "Assistente"
    finestra.backgroundColor = SFONDO
    finestra.minSize = NSSize(width: 720, height: 480)
    finestra.isRestorable = false
    finestra.isReleasedWhenClosed = false
    finestra.delegate = self
    finestra.center()
    finestra.setFrameAutosaveName("Finestra")

    let conf = WKWebViewConfiguration()
    // niente su disco: né cache delle pagine, né moduli, né password
    conf.websiteDataStore = .nonPersistent()
    conf.preferences.javaScriptCanOpenWindowsAutomatically = false
    // il microfono della chat: il ponte della voce, solo per la pagina dell'assistente
    voce = PonteVoce(permessa: { [weak self] m in self?.richiestaVocePermessa(m) ?? false },
                     rimanda: { [weak self] e in self?.rimandaVoce(e) })
    conf.userContentController.addScriptMessageHandler(voce, contentWorld: .page, name: "voce")
    // la scorciatoia della barra rapida, da Personalizza: lo stesso controllo del ponte della voce
    barra.collegaImpostazioni(conf.userContentController, permessa: { [weak self] m in self?.richiestaVocePermessa(m) ?? false })
    pagina = WKWebView(frame: .zero, configuration: conf)
    pagina.navigationDelegate = self
    pagina.uiDelegate = self
    pagina.allowsLinkPreview = false        // l'anteprima di un collegamento mostrerebbe l'indirizzo
    pagina.allowsBackForwardNavigationGestures = false
    if #available(macOS 12.0, *) { pagina.underPageBackgroundColor = SFONDO }
    finestra.contentView = pagina
    osservatori.append(pagina.observe(\.title, options: [.new]) { [weak self] vista, _ in
      let titolo = (vista.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      self?.finestra.title = titolo.isEmpty || titolo.lowercased().hasPrefix("http") || titolo.contains("127.0.0.1") ? "Assistente" : titolo
    })
    // Dopo «Spegni» la pagina va su «#chiudi-finestra»: la finestra si chiude da qui, solo per la pagina dell'assistente.
    osservatori.append(pagina.observe(\.url, options: [.new]) { [weak self] vista, _ in
      guard let self, let dove = vista.url?.absoluteString else { return }
      if self.nostro(dove), dove.hasSuffix("#chiudi-finestra") { DispatchQueue.main.async { self.chiudiTutto() } }
    })
    pagina.loadHTMLString(paginaNostra("Accendo l'assistente…", "Un momento: la prima volta può metterci qualche secondo."), baseURL: nil)
    finestra.makeKeyAndOrderFront(nil)
  }

  func portaDavanti() {
    if finestra.isMiniaturized { finestra.deminiaturize(nil) }
    finestra.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    riaccendiSeSpento()
  }

  /**
   * Riaperta dal Dock o da Launchpad con il pannello spento (fermato da fuori o caduto) e l'app rimasta accesa per la
   * barra rapida: si riaccende come all'avvio, poi si ricaricano la pagina e la barra. Se sulla porta risponde un altro
   * programma non si carica niente, come all'avvio.
   */
  func riaccendiSeSpento() {
    guard portaPagina > 0, !riaccendendo else { return }
    riaccendendo = true
    let casa = self.casa
    DispatchQueue.global(qos: .userInitiated).async {
      let spento = chiRisponde(porta(casa), casa) == .nessuno
      let (chi, aperta) = spento ? accendi(casa) : (Chi.assistente, porta(casa))
      DispatchQueue.main.async {
        self.riaccendendo = false
        guard spento, chi == .assistente, aperta == self.portaPagina else { return }
        self.ricarica()
        self.barra.carica()
      }
    }
  }

  /** Dopo «Spegni», o quando l'installabile chiede di chiudere: la finestra e l'app, anche con la barra accesa. */
  func chiudiTutto() {
    finestra.close()
    NSApp.terminate(nil)
  }

  /** «Apri nell'assistente» dalla barra rapida: la finestra davanti, sulla vista chiesta (se c'è la pagina dell'assistente). */
  func apriNellaPagina(_ dove: String) {
    if nostro(pagina.url?.absoluteString ?? "") {
      pagina.callAsyncJavaScript("if (location.hash !== dove) location.hash = dove;", arguments: ["dove": dove], in: nil, in: .page, completionHandler: nil)
    }
    portaDavanti()
  }

  func caricaIcona() {
    let file = unisci(casa, "assistente.ico")
    let ora = (try? fm.attributesOfItem(atPath: file)[.modificationDate]) as? Date
    if ora == nil || ora == oraIcona { return }
    oraIcona = ora
    if let immagine = NSImage(contentsOfFile: file) { NSApp.applicationIconImage = immagine }
  }

  func nostro(_ uri: String) -> Bool {
    !origine.isEmpty && (uri == origine || uri.hasPrefix(origine + "/"))
  }

  /** Il ponte della voce risponde solo alla cornice principale della pagina dell'assistente, in questa finestra. */
  func richiestaVocePermessa(_ m: WKScriptMessage) -> Bool {
    let o = m.frameInfo.securityOrigin
    return m.webView === pagina && nostro(pagina.url?.absoluteString ?? "") &&
      richiestaDallAssistente(protocollo: o.protocol, host: o.host, porta: o.port, principale: m.frameInfo.isMainFrame, portaAssistente: portaPagina)
  }

  /** Il testo dettato torna alla pagina, solo se nella finestra c'è ancora la pagina dell'assistente. */
  func rimandaVoce(_ evento: [String: Any]) {
    guard nostro(pagina.url?.absoluteString ?? "") else { return }
    pagina.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('assistente-voce', { detail: evento }));",
                               arguments: ["evento": evento], in: nil, in: .page, completionHandler: nil)
  }

  // La pagina cambia (ricaricata, un'altra pagina) o la finestra si chiude: il microfono si spegne.
  func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) { voce.annulla() }
  func windowWillClose(_ notifica: Notification) { voce.annulla() }

  // La prima volta che la finestra si chiude e l'app resta accesa per la barra rapida, lo dice in una riga (Cmd+Q la
  // chiude). Cmd+Q, «Spegni» e l'installabile non passano da qui.
  func windowShouldClose(_ w: NSWindow) -> Bool {
    guard let avviso = barra?.avvisoDaDare else { return true }
    let a = NSAlert()
    a.messageText = avviso.titolo
    a.informativeText = avviso.testo
    a.addButton(withTitle: "Ho capito")
    a.beginSheetModal(for: w) { [weak self] _ in
      self?.barra.avvisoDato()
      w.close()
    }
    return false
  }

  /** I collegamenti verso fuori nel browser di sempre: solo https. */
  func apriFuori(_ url: URL?) {
    guard let url, url.scheme?.lowercased() == "https" else { return }
    NSWorkspace.shared.open(url)
  }

  // Nella finestra si resta sulla pagina dell'assistente (e sulle pagine nostre); il resto va nel browser di sempre.
  func webView(_ w: WKWebView, decidePolicyFor azione: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let dove = azione.request.url?.absoluteString ?? ""
    if nostro(dove) || dove == "about:blank" || dove.hasPrefix("data:") {
      decisionHandler(.allow)
      return
    }
    decisionHandler(.cancel)
    apriFuori(azione.request.url)
  }

  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for azione: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    apriFuori(azione.request.url)
    return nil
  }

  // La pagina chiede di chiudere la finestra (window.close(), dopo «Spegni»): solo per la pagina dell'assistente.
  func webViewDidClose(_ w: WKWebView) {
    if nostro(w.url?.absoluteString ?? "") { chiudiTutto() }
  }

  // Il pannello non risponde (spento mentre la finestra era aperta): una pagina nostra al posto di quella d'errore.
  func nonRisponde(_ errore: Error) {
    let e = errore as NSError
    if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
    if e.domain == "WebKitErrorDomain" && e.code == 102 { return } // fermata da noi (un collegamento verso fuori)
    pagina.loadHTMLString(paginaNostra("L'assistente non risponde", "Forse si è spento. Chiudi questa finestra e riapri l'assistente da Launchpad o con Spotlight (Cmd+Spazio, poi scrivi il suo nome)."), baseURL: nil)
  }

  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError errore: Error) { nonRisponde(errore) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError errore: Error) { nonRisponde(errore) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
    voce.annulla()
    ricarica()
  }

  // I riquadri della pagina (avvisi, conferme) e la scelta di un file: senza, nella finestra non comparirebbero.
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage messaggio: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = NSAlert()
    a.messageText = finestra.title
    a.informativeText = messaggio
    a.beginSheetModal(for: finestra) { _ in completionHandler() }
  }

  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage messaggio: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert()
    a.messageText = finestra.title
    a.informativeText = messaggio
    a.addButton(withTitle: "OK")
    a.addButton(withTitle: "Annulla")
    a.beginSheetModal(for: finestra) { r in completionHandler(r == .alertFirstButtonReturn) }
  }

  func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt domanda: String, defaultText: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
    let a = NSAlert()
    a.messageText = finestra.title
    a.informativeText = domanda
    let campo = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
    campo.stringValue = defaultText ?? ""
    a.accessoryView = campo
    a.addButton(withTitle: "OK")
    a.addButton(withTitle: "Annulla")
    a.beginSheetModal(for: finestra) { r in completionHandler(r == .alertFirstButtonReturn ? campo.stringValue : nil) }
  }

  // Il selettore dei file della pagina («Scegli…»): uno solo, per tutti i campi. Una cartella solo se la pagina la chiede
  // (`webkitdirectory`: la apre WebKit e dà alla pagina i file di dentro). Nessun filtro sul tipo qui (il selettore di
  // WebKit non dice quale campo chiede): ogni campo controlla da sé quello che riceve (l'icona in Personalizza; le
  // immagini della chat dai primi byte, in immagini.js e di nuovo nel server; i md in arrivi.js e nella cassetta).
  func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let scelta = NSOpenPanel()
    scelta.allowsMultipleSelection = p.allowsMultipleSelection
    scelta.canChooseDirectories = p.allowsDirectories
    scelta.canChooseFiles = !p.allowsDirectories
    scelta.beginSheetModal(for: finestra) { r in completionHandler(r == .OK ? scelta.urls : nil) }
  }

  @objc func ricarica() {
    if nostro(pagina.url?.absoluteString ?? "") { pagina.reload() } else if !indirizzo.isEmpty { pagina.load(URLRequest(url: URL(string: indirizzo)!)) }
  }

  func costruisciMenu() {
    let nome = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "Assistente"
    let barra = NSMenu()
    func voce(_ menu: NSMenu, _ titolo: String, _ azione: Selector?, _ tasto: String, _ modi: NSEvent.ModifierFlags = .command) {
      let v = NSMenuItem(title: titolo, action: azione, keyEquivalent: tasto)
      v.keyEquivalentModifierMask = modi
      menu.addItem(v)
    }
    func sotto(_ titolo: String, _ riempi: (NSMenu) -> Void) {
      let m = NSMenu(title: titolo)
      riempi(m)
      let v = NSMenuItem(title: titolo, action: nil, keyEquivalent: "")
      v.submenu = m
      barra.addItem(v)
    }
    sotto(nome) { m in
      voce(m, "Informazioni su \(nome)", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), "")
      m.addItem(.separator())
      voce(m, "Nascondi \(nome)", #selector(NSApplication.hide(_:)), "h")
      voce(m, "Nascondi altre", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option])
      voce(m, "Mostra tutte", #selector(NSApplication.unhideAllApplications(_:)), "")
      m.addItem(.separator())
      voce(m, "Esci da \(nome)", #selector(NSApplication.terminate(_:)), "q")
    }
    sotto("Modifica") { m in
      voce(m, "Annulla", Selector(("undo:")), "z")
      voce(m, "Ripeti", Selector(("redo:")), "z", [.command, .shift])
      m.addItem(.separator())
      voce(m, "Taglia", #selector(NSText.cut(_:)), "x")
      voce(m, "Copia", #selector(NSText.copy(_:)), "c")
      voce(m, "Incolla", #selector(NSText.paste(_:)), "v")
      voce(m, "Seleziona tutto", #selector(NSText.selectAll(_:)), "a")
    }
    sotto("Vista") { m in
      let v = NSMenuItem(title: "Ricarica", action: #selector(ricarica), keyEquivalent: "r")
      v.target = self
      m.addItem(v)
    }
    sotto("Finestra") { m in
      voce(m, "Riduci nel Dock", #selector(NSWindow.performMiniaturize(_:)), "m")
      voce(m, "Ingrandisci", #selector(NSWindow.performZoom(_:)), "")
      voce(m, "Chiudi", #selector(NSWindow.performClose(_:)), "w")
    }
    NSApp.mainMenu = barra
  }
}

// ───────────────────────────── l'inizio ─────────────────────────────

// prima di tutto: l'ambiente di Installer (se l'ha aperta il postinstall) non passa né all'app né al pannello
ripulisciAmbienteDellApp()

let argomenti = Array(CommandLine.arguments.dropFirst())
let casa = cartellaAssistente()

if argomenti.contains("--ferma") {
  // prima la finestra, poi il pannello (con il kit copiato; se non c'è, quello dentro l'app)
  chiudiFinestra(casa)
  let copia = unisci(casa, "programma", "kit")
  spegniPannello(casa, kit: fm.fileExists(atPath: unisci(copia, "ferma.mjs")) ? copia : KIT_NELL_APP)
  exit(0)
}

if argomenti.contains("--senza-finestra") {
  exit(accendi(casa).chi == .assistente ? 0 : 1)
}

if argomenti.contains("--usa-questo-claude") {
  exit(usaQuestoClaude(casa))
}

// Una finestra sola per cartella: se è già aperta, la si porta davanti e basta.
guard let serratura = prendiSerratura(casa) else {
  DistributedNotificationCenter.default().postNotificationName(nomeSegnale(casa, "mostra"), object: nil, userInfo: nil, deliverImmediately: true)
  exit(0)
}

let app = NSApplication.shared
let assistente = Assistente(casa: casa)
app.delegate = assistente
app.setActivationPolicy(.regular)
app.run()
_ = serratura
