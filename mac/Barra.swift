// La barra rapida dell'assistente installato sul Mac: una scorciatoia da qualunque programma (di serie Cmd+Maiusc+2)
// apre al centro dello schermo una finestrella tipo Spotlight per scrivere o dettare all'assistente. È un'altra vista
// dello stesso pannello: carica solo http://127.0.0.1:<porta>/barra (pannello/pubblico/barra.html), con lo stesso token,
// e parla con la stessa chat della finestra grande.
//
// - La scorciatoia si registra con RegisterEventHotKey (Carbon): il sistema avvisa l'app solo quando si preme proprio
//   quella combinazione. L'app non legge gli altri tasti e non chiede alla persona i permessi di Accessibilità o di
//   Monitoraggio dell'input (provato su macOS 27: un'app senza quei permessi la registra e la riceve). Le combinazioni
//   già del sistema (Impostazioni › Tastiera › Abbreviazioni) si leggono con CopySymbolicHotKeys e si rifiutano.
// - La finestrella è un NSPanel che non attiva l'app (.nonactivatingPanel): prende la tastiera senza portare davanti
//   la finestra grande, e quando si chiude il programma di prima è ancora quello attivo, com'era. Sta sopra le altre
//   finestre e anche sopra un'app a tutto schermo (.fullScreenAuxiliary), sullo schermo dove c'è il puntatore.
// - I ponti con la pagina rispondono solo alla pagina della barra (la cornice principale di
//   http://127.0.0.1:<porta>/barra, sulla porta dell'assistente): «barra» (chiudi, apri nell'assistente, altezza,
//   ricarica, pronta) e «voce» (lo stesso ponte della voce della chat grande, PonteVoce in Avviatore.swift).
// - La pagina grande cambia la scorciatoia con il ponte «scorciatoia» (stato, prendi, spegni, registra), che risponde
//   solo a lei, con lo stesso controllo del ponte della voce: la finestra glielo dà in `collegaImpostazioni`.
// - La scelta (accesa, quale scorciatoia) sta in <cartella dell'assistente>/dati/barra.json, scritta dal pannello
//   (lib/barra.mjs) quando la pagina la cambia; qui si legge soltanto, all'accensione. Senza il file vale quella di
//   serie, accesa.
//
// Questo file usa solo il blocco della voce di Avviatore.swift (PonteVoce, richiestaDallAssistente): le prove
// (prove/barra-mac.test.mjs) lo compilano con quel blocco e lo provano in un WebKit vero, senza mai mostrare niente.

import AppKit
import Carbon.HIToolbox
import WebKit

// ───────────────────────────── la scorciatoia: le regole ─────────────────────────────

/** I tasti che si possono usare, con il codice virtuale del Mac: lo stesso elenco di pannello/pubblico/barra-regole.js. */
let TASTI_DELLA_BARRA: [String: UInt32] = [
  "KeyA": 0x00, "KeyS": 0x01, "KeyD": 0x02, "KeyF": 0x03, "KeyH": 0x04, "KeyG": 0x05, "KeyZ": 0x06, "KeyX": 0x07, "KeyC": 0x08, "KeyV": 0x09,
  "IntlBackslash": 0x0a, "KeyB": 0x0b, "KeyQ": 0x0c, "KeyW": 0x0d, "KeyE": 0x0e, "KeyR": 0x0f, "KeyY": 0x10, "KeyT": 0x11,
  "Digit1": 0x12, "Digit2": 0x13, "Digit3": 0x14, "Digit4": 0x15, "Digit6": 0x16, "Digit5": 0x17, "Equal": 0x18, "Digit9": 0x19,
  "Digit7": 0x1a, "Minus": 0x1b, "Digit8": 0x1c, "Digit0": 0x1d, "BracketRight": 0x1e, "KeyO": 0x1f, "KeyU": 0x20, "BracketLeft": 0x21,
  "KeyI": 0x22, "KeyP": 0x23, "KeyL": 0x25, "KeyJ": 0x26, "Quote": 0x27, "KeyK": 0x28, "Semicolon": 0x29, "Backslash": 0x2a,
  "Comma": 0x2b, "Slash": 0x2c, "KeyN": 0x2d, "KeyM": 0x2e, "Period": 0x2f, "Space": 0x31, "Backquote": 0x32,
  "F1": 0x7a, "F2": 0x78, "F3": 0x63, "F4": 0x76, "F5": 0x60, "F6": 0x61, "F7": 0x62, "F8": 0x64, "F9": 0x65, "F10": 0x6d, "F11": 0x67,
  "F12": 0x6f, "F13": 0x69, "F14": 0x6b, "F15": 0x71, "F16": 0x6a, "F17": 0x40, "F18": 0x4f, "F19": 0x50, "F20": 0x5a,
]

/** I modificatori nell'ordine del Mac (⌃⌥⇧⌘), con la maschera di Carbon e il simbolo. */
let MODIFICATORI_DELLA_BARRA: [(nome: String, maschera: UInt32, simbolo: String)] = [
  ("ctrl", UInt32(controlKey), "⌃"), ("opt", UInt32(optionKey), "⌥"), ("maiusc", UInt32(shiftKey), "⇧"), ("cmd", UInt32(cmdKey), "⌘"),
]

/**
 * Le combinazioni che non si prendono mai, come in barra-regole.js (RISERVATE): del Mac o di ogni programma (copia,
 * incolla, annulla, salva, esci, Spotlight, istantanee dello schermo…).
 */
let RISERVATE_DELLA_BARRA: Set<String> = Set(Array("QWHMCVXZASFPNOTR").map { "cmd:Key\($0)" } + [
  "cmd:Space", "cmd:Comma", "cmd:Backquote", "cmd:Period", "ctrl:Space", "ctrl,cmd:Space", "opt,cmd:Space",
  "maiusc,cmd:KeyZ", "maiusc,cmd:Digit3", "maiusc,cmd:Digit4", "maiusc,cmd:Digit5", "maiusc,cmd:KeyQ",
  "ctrl,cmd:KeyQ", "ctrl,cmd:KeyF", "opt,cmd:KeyH", "opt,cmd:KeyD", "opt,cmd:KeyM", "opt,cmd:KeyW",
  "ctrl,maiusc,cmd:Digit3", "ctrl,maiusc,cmd:Digit4",
])

struct Scorciatoia: Equatable {
  let tasto: String
  /** In ordine: ctrl, opt, maiusc, cmd. */
  let modificatori: [String]

  var codice: UInt32 { TASTI_DELLA_BARRA[tasto] ?? 0 }
  var maschera: UInt32 { MODIFICATORI_DELLA_BARRA.filter { modificatori.contains($0.nome) }.reduce(0) { $0 | $1.maschera } }
  var etichetta: String {
    let tasti: [String: String] = ["Space": "Spazio", "Minus": "-", "Equal": "=", "BracketLeft": "[", "BracketRight": "]", "Backslash": "\\",
                                   "Semicolon": ";", "Quote": "'", "Comma": ",", "Period": ".", "Slash": "/", "Backquote": "`", "IntlBackslash": "<"]
    let nome = tasti[tasto] ?? ((tasto.hasPrefix("Key") || tasto.hasPrefix("Digit")) ? String(tasto.suffix(1)) : tasto)
    return MODIFICATORI_DELLA_BARRA.filter { modificatori.contains($0.nome) }.map(\.simbolo).joined() + nome
  }
  var perLaPagina: [String: Any] { ["tasto": tasto, "modificatori": modificatori, "etichetta": etichetta] }
}

/** Quella di serie: Cmd+Maiusc+2 (Cmd+2 da solo è dei browser, seconda scheda, e del Finder, vista elenco). */
let SCORCIATOIA_DI_SERIE = Scorciatoia(tasto: "Digit2", modificatori: ["maiusc", "cmd"])

/**
 * La scorciatoia da quello che arriva (il file della scelta o la pagina), se è ben fatta: un tasto dell'elenco, i
 * modificatori conosciuti, Cmd o Ctrl fra loro (con solo Maiusc o Opzione si scrive un carattere), non riservata.
 */
func scorciatoiaDa(tasto: Any?, modificatori: Any?) -> Scorciatoia? {
  guard let t = tasto as? String, TASTI_DELLA_BARRA[t] != nil,
        let m = modificatori as? [Any], m.count <= 4 else { return nil }
  let nomi = m.compactMap { $0 as? String }
  let conosciuti = MODIFICATORI_DELLA_BARRA.map(\.nome)
  guard nomi.count == m.count, nomi.allSatisfy(conosciuti.contains) else { return nil }
  let inOrdine = conosciuti.filter(nomi.contains)
  guard inOrdine.contains("cmd") || inOrdine.contains("ctrl") else { return nil }
  guard !RISERVATE_DELLA_BARRA.contains("\(inOrdine.joined(separator: ",")):\(t)") else { return nil }
  return Scorciatoia(tasto: t, modificatori: inOrdine)
}

/** La scelta salvata dal pannello in <cartella dell'assistente>/dati/barra.json; senza file, o storto, quella di serie accesa. */
func sceltaDellaBarra(_ casa: String) -> (accesa: Bool, scorciatoia: Scorciatoia) {
  let file = ((casa as NSString).appendingPathComponent("dati") as NSString).appendingPathComponent("barra.json")
  guard let dati = FileManager.default.contents(atPath: file), dati.count < 4096,
        let d = (try? JSONSerialization.jsonObject(with: dati)) as? [String: Any] else { return (true, SCORCIATOIA_DI_SERIE) }
  let accesa = (d["acceso"] as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() ? $0.boolValue : true } ?? true
  return (accesa, scorciatoiaDa(tasto: d["tasto"], modificatori: d["modificatori"]) ?? SCORCIATOIA_DI_SERIE)
}

/** Vero se la combinazione è già del sistema e accesa (Impostazioni › Tastiera › Abbreviazioni). Si legge soltanto. */
func delSistema(_ s: Scorciatoia) -> Bool {
  var elenco: Unmanaged<CFArray>?
  guard CopySymbolicHotKeys(&elenco) == noErr, let tutte = elenco?.takeRetainedValue() as? [[String: Any]] else { return false }
  let quattro = UInt32(cmdKey | shiftKey | optionKey | controlKey)
  return tutte.contains { d in
    guard (d[kHISymbolicHotKeyEnabled] as? Bool) == true, let codice = d[kHISymbolicHotKeyCode] as? Int,
          let mod = d[kHISymbolicHotKeyModifiers] as? Int else { return false }
    return UInt32(codice) == s.codice && UInt32(mod) & quattro == s.maschera
  }
}

/** Il segno che la persona ha già letto l'avviso della finestra chiusa: accanto a finestra.lock, nella cartella dell'app. */
func fileAvvisoFinestraChiusa(_ casa: String) -> String { (casa as NSString).appendingPathComponent("barra-avviso-letto") }

/**
 * La prima volta che la finestra grande si chiude e l'app resta accesa per la barra, l'app lo dice in una riga, così
 * la persona non pensa che sia rimasta appesa. Nil con la barra spenta, o se l'avviso l'ha già letto.
 */
func avvisoFinestraChiusa(casa: String, scorciatoia: Scorciatoia?) -> (titolo: String, testo: String)? {
  guard let s = scorciatoia, !FileManager.default.fileExists(atPath: fileAvvisoFinestraChiusa(casa)) else { return nil }
  return ("Resto acceso per la barra rapida", "\(s.etichetta) la apre da qualunque programma. Per chiudermi del tutto: Cmd+Q.")
}

func segnaAvvisoFinestraChiusa(_ casa: String) {
  try? FileManager.default.createDirectory(atPath: casa, withIntermediateDirectories: true)
  FileManager.default.createFile(atPath: fileAvvisoFinestraChiusa(casa), contents: Data(), attributes: [.posixPermissions: 0o600])
}

// ───────────────────────────── la scorciatoia nel sistema ─────────────────────────────

enum EsitoScorciatoia: Equatable {
  case presa
  case delSistema
  case rifiutata(OSStatus)
}

/** Il gestore di Carbon: arriva solo quando si preme una combinazione registrata da questa app. */
private let gestoreDellaScorciatoia: EventHandlerUPP = { _, evento, dati in
  guard let evento, let dati else { return OSStatus(eventNotHandledErr) }
  var id = EventHotKeyID()
  let esito = GetEventParameter(evento, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                                MemoryLayout<EventHotKeyID>.size, nil, &id)
  guard esito == noErr else { return esito }
  return Unmanaged<ScorciatoiaGlobale>.fromOpaque(dati).takeUnretainedValue().premuta(id) ? noErr : OSStatus(eventNotHandledErr)
}

/**
 * La scorciatoia globale: una sola alla volta. `prendi` registra la nuova prima di lasciare la vecchia, così se il
 * sistema la rifiuta resta quella di prima. Mentre la pagina ne registra una nuova (la persona preme i tasti) quella
 * accesa si sospende, se no la combinazione arriverebbe qui e non alla pagina; si riprende da sola dopo un minuto o
 * quando l'app passa in secondo piano.
 */
final class ScorciatoiaGlobale {
  static let firma: OSType = 0x4153_6272 // «ASbr»
  /** Quella scelta dalla persona e accesa (nil: spenta). */
  private(set) var scelta: Scorciatoia?
  private(set) var sospesa = false
  /** L'ultimo no del sistema, per la pagina («sistema» o il codice di Carbon). */
  private(set) var ultimoNo = ""
  private var ref: EventHotKeyRef?
  private(set) var idAttivo: UInt32 = 0
  private var prossimo: UInt32 = 1
  private var gestore: EventHandlerRef?
  private var ripresa: Timer?
  var quandoPremuta: () -> Void = {}

  var registrata: Bool { ref != nil }

  init() {
    var tipo = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(), gestoreDellaScorciatoia, 1, &tipo, Unmanaged.passUnretained(self).toOpaque(), &gestore)
  }

  deinit {
    togli()
    if let gestore { RemoveEventHandler(gestore) }
  }

  fileprivate func premuta(_ id: EventHotKeyID) -> Bool {
    guard id.signature == ScorciatoiaGlobale.firma, id.id == idAttivo, ref != nil else { return false }
    quandoPremuta()
    return true
  }

  private func registra(_ s: Scorciatoia) -> (OSStatus, EventHotKeyRef?, UInt32) {
    let numero = prossimo
    prossimo += 1
    var nuovo: EventHotKeyRef?
    let esito = RegisterEventHotKey(s.codice, s.maschera, EventHotKeyID(signature: ScorciatoiaGlobale.firma, id: numero), GetApplicationEventTarget(), 0, &nuovo)
    return (esito, nuovo, numero)
  }

  private func togli() {
    if let ref { UnregisterEventHotKey(ref) }
    ref = nil
    idAttivo = 0
  }

  /** Prende la combinazione: tutto o niente. Se non si può, resta accesa quella di prima (anche se era sospesa). */
  @discardableResult
  func prendi(_ s: Scorciatoia, controllaIlSistema: Bool = true) -> EsitoScorciatoia {
    ripresa?.invalidate()
    if controllaIlSistema && delSistema(s) {
      ultimoNo = "sistema"
      riprendi()
      return .delSistema
    }
    if s == scelta && ref != nil {
      sospesa = false
      ultimoNo = ""
      return .presa
    }
    if s == scelta { togli() } // la stessa, sospesa: due registrazioni uguali nella stessa app il sistema le rifiuta
    let (esito, nuovo, numero) = registra(s)
    guard esito == noErr, let nuovo else {
      ultimoNo = "\(esito)"
      riprendi()
      return .rifiutata(esito)
    }
    togli()
    ref = nuovo
    idAttivo = numero
    scelta = s
    sospesa = false
    ultimoNo = ""
    return .presa
  }

  /** Spegne: la combinazione torna libera per gli altri programmi. */
  func lascia() {
    ripresa?.invalidate()
    togli()
    scelta = nil
    sospesa = false
  }

  /** Mentre la pagina registra una combinazione nuova: quella accesa tace per al massimo un minuto. */
  func sospendi() {
    guard ref != nil else { return }
    togli()
    sospesa = true
    ripresa?.invalidate()
    ripresa = Timer.scheduledTimer(withTimeInterval: 60, repeats: false) { [weak self] _ in self?.riprendi() }
  }

  /** Rimette quella scelta, se era sospesa. */
  func riprendi() {
    ripresa?.invalidate()
    guard sospesa, ref == nil, let s = scelta else {
      sospesa = false
      return
    }
    sospesa = false
    let (esito, nuovo, numero) = registra(s)
    if esito == noErr, let nuovo {
      ref = nuovo
      idAttivo = numero
    } else {
      ultimoNo = "\(esito)"
    }
  }

  var perLaPagina: [String: Any] {
    var d: [String: Any] = ["ponte": true, "accesa": scelta != nil, "registrata": ref != nil, "sospesa": sospesa, "no": ultimoNo]
    if let scelta { d["scorciatoia"] = scelta.perLaPagina }
    return d
  }
}

// ───────────────────────────── le richieste dei ponti ─────────────────────────────

/** Vero solo per la pagina della barra: http://127.0.0.1:<porta>/barra (anche con un #), nient'altro. */
func indirizzoDellaBarra(_ indirizzo: String, porta: Int) -> Bool {
  guard porta > 0 else { return false }
  let base = "http://127.0.0.1:\(porta)/barra"
  return indirizzo == base || indirizzo.hasPrefix(base + "#")
}

/** Le sole richieste che la pagina della barra può fare al ponte «barra». */
enum RichiestaBarra: Equatable {
  case pronta
  case chiudi
  case ricarica
  case altezza(Int)
  case apri(String)
}

/** Un intero vero (non un sì o un no), da `minimo` a `massimo`. */
func interoDalla(_ valore: Any?, _ minimo: Int, _ massimo: Int) -> Int? {
  guard let n = valore as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
  let d = n.doubleValue
  guard d.rounded() == d, d >= Double(minimo), d <= Double(massimo) else { return nil }
  return Int(d)
}

/**
 * Dove la pagina grande può andare quando si apre dalla barra: solo la chat. Un'altra vista no: alcune fanno qualcosa
 * appena si aprono (con «#chiudi-finestra» l'app si chiuderebbe).
 */
let VISTE_DALLA_BARRA: Set<String> = ["#chat"]
func vistaDellaPagina(_ valore: Any?) -> String? {
  guard let s = valore as? String, VISTE_DALLA_BARRA.contains(s) else { return nil }
  return s
}

func leggiRichiestaBarra(_ corpo: Any) -> RichiestaBarra? {
  guard let d = corpo as? [String: Any], let cosa = d["cosa"] as? String else { return nil }
  switch cosa {
  case "pronta": return .pronta
  case "chiudi": return .chiudi
  case "ricarica": return .ricarica
  case "altezza": return interoDalla(d["valore"], 1, 4000).map { .altezza($0) }
  case "apri": return vistaDellaPagina(d["dove"]).map { .apri($0) }
  default: return nil
  }
}

/** Le sole richieste che la pagina grande può fare al ponte «scorciatoia». */
enum RichiestaScorciatoia: Equatable {
  case stato
  case prendi(Scorciatoia)
  case spegni
  case registra(Bool)
}

func leggiRichiestaScorciatoia(_ corpo: Any) -> RichiestaScorciatoia? {
  guard let d = corpo as? [String: Any], let cosa = d["cosa"] as? String else { return nil }
  switch cosa {
  case "stato": return .stato
  case "spegni": return .spegni
  case "prendi": return scorciatoiaDa(tasto: d["tasto"], modificatori: d["modificatori"]).map { .prendi($0) }
  case "registra":
    guard let si = d["acceso"] as? NSNumber, CFGetTypeID(si) == CFBooleanGetTypeID() else { return nil }
    return .registra(si.boolValue)
  default: return nil
  }
}

/**
 * Un ponte con la pagina: prima controlla chi chiama (`permessa`), poi `rispondi` legge la richiesta (nil: non è una di
 * quelle previste) e la fa.
 */
final class PonteDellaBarra: NSObject, WKScriptMessageHandlerWithReply {
  private let permessa: (WKScriptMessage) -> Bool
  private let rispondi: (Any) -> [String: Any]?

  init(permessa: @escaping (WKScriptMessage) -> Bool, rispondi: @escaping (Any) -> [String: Any]?) {
    self.permessa = permessa
    self.rispondi = rispondi
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard permessa(m) else {
      replyHandler(nil, "Richiesta non permessa.")
      return
    }
    guard let risposta = rispondi(m.body) else {
      replyHandler(nil, "Richiesta non valida.")
      return
    }
    replyHandler(risposta, nil)
  }
}

// ───────────────────────────── la finestrella ─────────────────────────────

/** Un pannello senza bordi che prende la tastiera senza attivare l'app. */
final class PannelloDellaBarra: NSPanel {
  var quandoEsc: () -> Void = {}

  override var canBecomeKey: Bool { true }
  override var canBecomeMain: Bool { false }

  // Esc che la pagina non ha preso (la pagina d'errore, per esempio): si chiude
  override func cancelOperation(_ sender: Any?) { quandoEsc() }

  // Taglia, copia, incolla, seleziona tutto, annulla e ripeti anche quando davanti c'è un altro programma (il suo menu
  // Modifica non è il nostro): vanno alla vista della pagina, come dal menu.
  override func performKeyEquivalent(with e: NSEvent) -> Bool {
    let mod = e.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting([.capsLock, .numericPad, .function])
    let tasto = e.charactersIgnoringModifiers?.lowercased() ?? ""
    var azione: Selector?
    if mod == .command {
      switch tasto {
      case "x": azione = #selector(NSText.cut(_:))
      case "c": azione = #selector(NSText.copy(_:))
      case "v": azione = #selector(NSText.paste(_:))
      case "a": azione = #selector(NSText.selectAll(_:))
      case "z": azione = Selector(("undo:"))
      default: break
      }
    } else if mod == [.command, .shift] && tasto == "z" {
      azione = Selector(("redo:"))
    }
    if let azione, NSApp.sendAction(azione, to: nil, from: self) { return true }
    return super.performKeyEquivalent(with: e)
  }
}

let LARGHEZZA_DELLA_BARRA: CGFloat = 680
let ALTEZZA_MINIMA_DELLA_BARRA: CGFloat = 60
let ALTEZZA_MASSIMA_DELLA_BARRA: CGFloat = 640

/** Dove va la barra: al centro, un po' più in alto come Spotlight, sullo schermo dove c'è il puntatore. */
func posizioneDellaBarra(altezza: CGFloat, area: NSRect) -> NSRect {
  let larghezza = min(LARGHEZZA_DELLA_BARRA, max(320, area.width - 48))
  let alta = min(max(altezza, ALTEZZA_MINIMA_DELLA_BARRA), min(ALTEZZA_MASSIMA_DELLA_BARRA, area.height * 0.8))
  let cima = area.maxY - area.height * 0.22
  return NSRect(x: (area.midX - larghezza / 2).rounded(), y: (cima - alta).rounded(), width: larghezza, height: alta)
}

/** L'area utile dello schermo dove c'è il puntatore (la posizione del puntatore si chiede, non si osserva). */
func areaDoveSiLavora() -> NSRect {
  let dove = NSEvent.mouseLocation
  let schermo = NSScreen.screens.first { NSMouseInRect(dove, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens.first
  return schermo?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
}

func paginaDellaBarraNonRisponde(_ titolo: String, _ testo: String) -> String {
  "<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\"><title>Barra rapida</title>" +
    "<style>html,body{margin:0;background:#131516;color:#eceeed;font:14px -apple-system,system-ui,sans-serif}" +
    "div{padding:18px 20px;line-height:1.5}b{font-weight:600}p{margin:4px 0 0;color:#b7bcba}</style></head>" +
    "<body><div><b>\(titolo)</b><p>\(testo)</p></div></body></html>"
}

/**
 * La barra rapida: la scorciatoia, la finestrella e la vista della pagina /barra. `apri` porta davanti la finestra
 * grande su una sua vista («Apri nell'assistente»). Le prove passano `presenta` e `area` per non mostrare mai niente.
 */
final class BarraRapida: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
  let casa: String
  let scorciatoia = ScorciatoiaGlobale()
  let pannello: PannelloDellaBarra
  let vista: WKWebView
  private(set) var voce: PonteVoce!
  private let apri: (String) -> Void
  private let presenta: (NSPanel) -> Void
  private let area: () -> NSRect
  private(set) var porta = 0
  private(set) var aperta = false
  /** La pagina /barra ha detto di essere pronta (dopo ogni caricamento). */
  private(set) var pronta = false
  private var altezza: CGFloat = ALTEZZA_MINIMA_DELLA_BARRA
  private var osservatori: [NSObjectProtocol] = []
  /** Quello che è successo, per le prove: le richieste arrivate dalla pagina e cosa ha fatto la barra. */
  var registro: (String) -> Void = { _ in }

  init(casa: String, apri: @escaping (String) -> Void,
       presenta: @escaping (NSPanel) -> Void = { $0.makeKeyAndOrderFront(nil) },
       area: @escaping () -> NSRect = areaDoveSiLavora) {
    self.casa = casa
    self.apri = apri
    self.presenta = presenta
    self.area = area
    pannello = PannelloDellaBarra(contentRect: NSRect(x: 0, y: 0, width: LARGHEZZA_DELLA_BARRA, height: ALTEZZA_MINIMA_DELLA_BARRA),
                                  styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
    let conf = WKWebViewConfiguration()
    // come la finestra grande: niente su disco, niente finestre aperte dalla pagina
    conf.websiteDataStore = .nonPersistent()
    conf.preferences.javaScriptCanOpenWindowsAutomatically = false
    vista = WKWebView(frame: NSRect(x: 0, y: 0, width: LARGHEZZA_DELLA_BARRA, height: ALTEZZA_MINIMA_DELLA_BARRA), configuration: conf)
    super.init()

    pannello.isFloatingPanel = true
    pannello.level = .modalPanel
    pannello.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
    pannello.hidesOnDeactivate = false
    pannello.becomesKeyOnlyIfNeeded = false
    pannello.worksWhenModal = true
    pannello.canHide = false
    pannello.isReleasedWhenClosed = false
    pannello.isMovable = false
    pannello.animationBehavior = .none
    pannello.isOpaque = false
    pannello.backgroundColor = .clear
    pannello.hasShadow = true
    pannello.title = "Barra rapida"
    pannello.delegate = self
    pannello.quandoEsc = { [weak self] in self?.nascondi() }

    // il microfono: lo stesso ponte della chat grande, solo per la pagina della barra
    voce = PonteVoce(permessa: { [weak self] m in self?.permessa(m) ?? false }, rimanda: { [weak self] e in self?.manda("assistente-voce", e) })
    conf.userContentController.addScriptMessageHandler(voce, contentWorld: .page, name: "voce")
    // finita la domanda dei permessi (che le ha preso il fuoco), la barra ancora aperta torna pronta per la tastiera
    voce.dopoLaDomanda = { [weak self] in
      guard let self, self.aperta, !self.pannello.isKeyWindow else { return }
      self.presenta(self.pannello)
      self.pannello.makeFirstResponder(self.vista)
    }
    let ponte = PonteDellaBarra(permessa: { [weak self] m in self?.permessa(m) ?? false },
                                rispondi: { [weak self] corpo in leggiRichiestaBarra(corpo).map { self?.fai($0) ?? ["ok": false] } })
    conf.userContentController.addScriptMessageHandler(ponte, contentWorld: .page, name: "barra")

    vista.navigationDelegate = self
    vista.uiDelegate = self
    vista.allowsLinkPreview = false
    vista.allowsBackForwardNavigationGestures = false
    vista.wantsLayer = true
    vista.layer?.cornerRadius = 14
    vista.layer?.masksToBounds = true
    pannello.contentView = vista

    scorciatoia.quandoPremuta = { [weak self] in self?.alterna() }
    // la persona sta registrando una scorciatoia nuova e passa a un altro programma: quella accesa torna subito
    osservatori.append(NotificationCenter.default.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
      self?.scorciatoia.riprendi()
    })
  }

  deinit {
    for o in osservatori { NotificationCenter.default.removeObserver(o) }
  }

  /** La barra è accesa (la sua scorciatoia è della persona): con la finestra grande chiusa l'app resta accesa. */
  var accesa: Bool { scorciatoia.scelta != nil }

  /** Cosa dire la prima volta che la finestra grande si chiude con la barra accesa (nil: niente). */
  var avvisoDaDare: (titolo: String, testo: String)? { avvisoFinestraChiusa(casa: casa, scorciatoia: scorciatoia.scelta) }
  func avvisoDato() { segnaAvvisoFinestraChiusa(casa) }

  /** L'assistente risponde su questa porta: carica la pagina /barra e prende la scorciatoia scelta. */
  func prepara(porta: Int) {
    self.porta = porta
    carica()
    let (accesa, s) = sceltaDellaBarra(casa)
    if accesa {
      let esito = scorciatoia.prendi(s)
      registro("scorciatoia \(s.etichetta): \(esito)")
    }
  }

  func carica() {
    guard porta > 0, let url = URL(string: "http://127.0.0.1:\(porta)/barra") else { return }
    pronta = false
    vista.load(URLRequest(url: url))
  }

  // ── chi può chiamare ──

  /** Solo la cornice principale della pagina /barra, sulla porta dell'assistente, in questa vista. */
  func permessa(_ m: WKScriptMessage) -> Bool {
    let o = m.frameInfo.securityOrigin
    return m.webView === vista && indirizzoDellaBarra(vista.url?.absoluteString ?? "", porta: porta) &&
      richiestaDallAssistente(protocollo: o.protocol, host: o.host, porta: o.port, principale: m.frameInfo.isMainFrame, portaAssistente: porta)
  }

  /** Un evento alla pagina della barra (il testo dettato, aperta o chiusa), solo se c'è ancora lei. */
  func manda(_ nome: String, _ evento: [String: Any]) {
    guard indirizzoDellaBarra(vista.url?.absoluteString ?? "", porta: porta) else { return }
    let codice = nome == "assistente-voce"
      ? "window.dispatchEvent(new CustomEvent('assistente-voce', { detail: evento }));"
      : "window.dispatchEvent(new CustomEvent('assistente-barra', { detail: evento }));"
    vista.callAsyncJavaScript(codice, arguments: ["evento": evento], in: nil, in: .page, completionHandler: nil)
  }

  private func fai(_ r: RichiestaBarra) -> [String: Any] {
    registro("ponte: \(r)")
    switch r {
    case .pronta:
      pronta = true
      if aperta { manda("assistente-barra", ["cosa": "mostrata"]) }
    case .chiudi:
      nascondi()
    case .ricarica:
      carica()
    case .altezza(let h):
      cambiaAltezza(CGFloat(h))
    case .apri(let dove):
      nascondi()
      apri(dove)
    }
    return ["ok": true]
  }

  // ── aperta e chiusa ──

  func alterna() {
    if aperta { nascondi() } else { mostra() }
  }

  func mostra() {
    if !pronta { carica() }
    aperta = true
    pannello.setFrame(posizioneDellaBarra(altezza: altezza, area: area()), display: false)
    presenta(pannello)
    pannello.makeFirstResponder(vista)
    pannello.invalidateShadow()
    registro("mostrata")
    manda("assistente-barra", ["cosa": "mostrata"])
  }

  func nascondi() {
    guard aperta else { return }
    aperta = false
    pannello.orderOut(nil)
    voce.annulla()
    registro("nascosta")
    manda("assistente-barra", ["cosa": "nascosta"])
  }

  /** La pagina dice quanto è alta: la finestrella la segue, con la cima ferma. */
  func cambiaAltezza(_ h: CGFloat) {
    let posto = area()
    let nuova = min(max(h, ALTEZZA_MINIMA_DELLA_BARRA), min(ALTEZZA_MASSIMA_DELLA_BARRA, posto.height * 0.8))
    altezza = nuova
    var f = pannello.frame
    if f.height == nuova { return }
    let cima = f.maxY
    f.size.height = nuova
    f.origin.y = cima - nuova
    pannello.setFrame(f, display: aperta)
    pannello.invalidateShadow()
    registro("altezza \(Int(nuova))")
  }

  // un clic fuori (o un altro programma davanti): si chiude. Non mentre il Mac chiede i permessi del microfono (la prima
  // volta): la sua domanda prende il fuoco, e chiudere la barra annullerebbe la dettatura
  func windowDidResignKey(_ notifica: Notification) {
    if voce.chiedePermessi { return }
    nascondi()
  }

  // ── la scorciatoia, dalla pagina grande ──

  /** Il ponte «scorciatoia» nella pagina grande, con lo stesso controllo del suo ponte della voce (`permessa`). */
  func collegaImpostazioni(_ c: WKUserContentController, permessa: @escaping (WKScriptMessage) -> Bool) {
    let ponte = PonteDellaBarra(permessa: permessa,
                                rispondi: { [weak self] corpo in leggiRichiestaScorciatoia(corpo).map { self?.impostazioni($0) ?? ["ok": false] } })
    c.addScriptMessageHandler(ponte, contentWorld: .page, name: "scorciatoia")
  }

  func impostazioni(_ r: RichiestaScorciatoia) -> [String: Any] {
    registro("impostazioni: \(r)")
    var esito: [String: Any] = ["ok": true]
    switch r {
    case .stato:
      break
    case .prendi(let s):
      switch scorciatoia.prendi(s) {
      case .presa: break
      case .delSistema: esito = ["ok": false, "errore": "sistema"]
      case .rifiutata(let codice): esito = ["ok": false, "errore": "rifiutata", "codice": Int(codice)]
      }
    case .spegni:
      nascondi()
      scorciatoia.lascia()
    case .registra(let si):
      if si { scorciatoia.sospendi() } else { scorciatoia.riprendi() }
    }
    return esito.merging(scorciatoia.perLaPagina) { a, _ in a }
  }

  // ── la pagina della barra e basta ──

  func webView(_ w: WKWebView, decidePolicyFor azione: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let dove = azione.request.url?.absoluteString ?? ""
    if indirizzoDellaBarra(dove, porta: porta) || dove == "about:blank" {
      decisionHandler(.allow)
      return
    }
    decisionHandler(.cancel)
    // un collegamento a una vista della pagina grande la apre lì; uno https nel browser di sempre; il resto niente
    let base = "http://127.0.0.1:\(porta)/"
    if porta > 0, dove.hasPrefix(base), let vista = vistaDellaPagina(String(dove.dropFirst(base.count))) {
      nascondi()
      apri(vista)
    } else if let url = azione.request.url, url.scheme?.lowercased() == "https", azione.navigationType == .linkActivated {
      nascondi()
      NSWorkspace.shared.open(url)
    }
  }

  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for azione: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    nil
  }

  func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) {
    pronta = false
    voce.annulla()
  }

  private func nonRisponde(_ errore: Error) {
    let e = errore as NSError
    if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
    if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
    vista.loadHTMLString(paginaDellaBarraNonRisponde("L'assistente non risponde", "Forse si è spento: riaprilo da Launchpad o dal Dock. Esc chiude questa barra."), baseURL: nil)
  }

  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError errore: Error) { nonRisponde(errore) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError errore: Error) { nonRisponde(errore) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
    voce.annulla()
    carica()
  }
}
