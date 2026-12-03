// L'imbracatura delle prove della barra rapida (prove/barra-mac.test.mjs): si compila con il blocco della voce di
// mac/Avviatore.swift e con mac/Barra.swift, e prova la barra vera in un WebKit vero, SENZA MAI MOSTRARE NIENTE: l'app
// non può venire davanti (.prohibited), la finestrella non si presenta mai (la funzione che la mostrerebbe è sostituita),
// le pagine stanno in viste che non sono in nessuna finestra visibile. Le uniche combinazioni registrate nel sistema
// sono ⌃⌥⇧⌘F19 e ⌃⌥⇧⌘F18, per pochi istanti, e si tolgono subito. Nessun tasto mandato al sistema: la «pressione»
// della scorciatoia è un evento di Carbon mandato a questa stessa app.
//
//   --modo regole --casa <cartella>                      le regole, la scelta su file, la scorciatoia nel sistema
//   --modo pagina --casa <cartella> --porta N --foto F    la pagina /barra e Personalizza, con il pannello di prova
//
// L'ultima riga è «RISULTATO {json}»: { falliti: [...], ... }.

import AppKit
import Carbon.HIToolbox
import WebKit

var risultato: [String: Any] = [:]
var falliti: [String] = []
var registro: [String] = []
func controlla(_ vero: Bool, _ cosa: String) { if !vero { falliti.append(cosa) } }

let argomenti = CommandLine.arguments
func argomento(_ nome: String) -> String {
  guard let i = argomenti.firstIndex(of: nome), i + 1 < argomenti.count else { return "" }
  return argomenti[i + 1]
}
let modo = argomento("--modo")
let casa = argomento("--casa")
let porta = Int(argomento("--porta")) ?? 0
let foto = argomento("--foto")

func finisci() -> Never {
  risultato["falliti"] = falliti
  risultato["registro"] = registro
  let dati = (try? JSONSerialization.data(withJSONObject: risultato, options: [.sortedKeys])) ?? Data("{\"falliti\":[\"risultato non scrivibile\"]}".utf8)
  print("RISULTATO " + String(decoding: dati, as: UTF8.self))
  fflush(stdout)
  exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let F19 = Scorciatoia(tasto: "F19", modificatori: ["ctrl", "opt", "maiusc", "cmd"])
let F18 = Scorciatoia(tasto: "F18", modificatori: ["ctrl", "opt", "maiusc", "cmd"])

// ───────────────────────────── le regole ─────────────────────────────

func provaRegole() {
  // la scorciatoia: ben fatta, in ordine, mai senza Cmd o Ctrl, mai riservata
  controlla(scorciatoiaDa(tasto: "Digit2", modificatori: ["cmd", "maiusc"]) == SCORCIATOIA_DI_SERIE, "Cmd+Maiusc+2 in ordine")
  controlla(SCORCIATOIA_DI_SERIE.etichetta == "⇧⌘2", "etichetta di serie")
  controlla(F19.etichetta == "⌃⌥⇧⌘F19", "etichetta F19")
  controlla(Scorciatoia(tasto: "Space", modificatori: ["ctrl", "opt"]).etichetta == "⌃⌥Spazio", "etichetta Spazio")
  controlla(scorciatoiaDa(tasto: "Digit2", modificatori: ["cmd"]) != nil, "Cmd+2 si può")
  controlla(scorciatoiaDa(tasto: "Digit2", modificatori: [String]()) == nil, "senza modificatori no")
  controlla(scorciatoiaDa(tasto: "Digit2", modificatori: ["maiusc"]) == nil, "solo Maiusc no")
  controlla(scorciatoiaDa(tasto: "KeyE", modificatori: ["opt"]) == nil, "solo Opzione no")
  controlla(scorciatoiaDa(tasto: "KeyQ", modificatori: ["cmd"]) == nil, "Cmd+Q no")
  controlla(scorciatoiaDa(tasto: "Space", modificatori: ["cmd"]) == nil, "Cmd+Spazio no")
  controlla(scorciatoiaDa(tasto: "Digit3", modificatori: ["maiusc", "cmd"]) == nil, "Cmd+Maiusc+3 no")
  controlla(scorciatoiaDa(tasto: "Enter", modificatori: ["cmd"]) == nil, "tasto sconosciuto no")
  controlla(scorciatoiaDa(tasto: "KeyK", modificatori: ["cmd", "super"]) == nil, "modificatore sconosciuto no")
  controlla(scorciatoiaDa(tasto: 2, modificatori: ["cmd"]) == nil, "tasto non scritto no")
  controlla(scorciatoiaDa(tasto: "KeyK", modificatori: "cmd") == nil, "modificatori non in elenco no")
  // i codici del Mac: 2 è 0x13, F19 è 0x50; Cmd+Maiusc nella maschera di Carbon
  controlla(SCORCIATOIA_DI_SERIE.codice == 0x13 && SCORCIATOIA_DI_SERIE.maschera == UInt32(cmdKey | shiftKey), "codice e maschera di ⇧⌘2")

  // la scelta su file, come la scrive il pannello (lib/barra.mjs)
  let dati = (casa as NSString).appendingPathComponent("dati")
  try? FileManager.default.createDirectory(atPath: dati, withIntermediateDirectories: true)
  let file = (dati as NSString).appendingPathComponent("barra.json")
  try? FileManager.default.removeItem(atPath: file)
  var scelta = sceltaDellaBarra(casa)
  controlla(scelta.accesa && scelta.scorciatoia == SCORCIATOIA_DI_SERIE, "senza file: accesa, quella di serie")
  try? Data("{\"acceso\":false,\"tasto\":\"KeyK\",\"modificatori\":[\"ctrl\",\"opt\"]}".utf8).write(to: URL(fileURLWithPath: file))
  scelta = sceltaDellaBarra(casa)
  controlla(!scelta.accesa && scelta.scorciatoia.etichetta == "⌃⌥K", "il file del pannello: spenta, ⌃⌥K")
  try? Data("{\"acceso\":\"forse\",\"tasto\":\"KeyQ\",\"modificatori\":[\"cmd\"]}".utf8).write(to: URL(fileURLWithPath: file))
  scelta = sceltaDellaBarra(casa)
  controlla(scelta.accesa && scelta.scorciatoia == SCORCIATOIA_DI_SERIE, "un file storto vale quella di serie")
  try? Data("niente json".utf8).write(to: URL(fileURLWithPath: file))
  scelta = sceltaDellaBarra(casa)
  controlla(scelta.accesa && scelta.scorciatoia == SCORCIATOIA_DI_SERIE, "un file rovinato vale quella di serie")

  // l'avviso della prima volta che la finestra si chiude con la barra accesa: una volta sola, mai con la barra spenta
  let avviso = avvisoFinestraChiusa(casa: casa, scorciatoia: SCORCIATOIA_DI_SERIE)
  controlla(avviso?.titolo == "Resto acceso per la barra rapida" && avviso?.testo == "⇧⌘2 la apre da qualunque programma. Per chiudermi del tutto: Cmd+Q.", "l'avviso della finestra chiusa")
  controlla(avvisoFinestraChiusa(casa: casa, scorciatoia: nil) == nil, "con la barra spenta nessun avviso")
  segnaAvvisoFinestraChiusa(casa)
  controlla(avvisoFinestraChiusa(casa: casa, scorciatoia: SCORCIATOIA_DI_SERIE) == nil, "letto una volta, non torna")
  controlla(FileManager.default.fileExists(atPath: (casa as NSString).appendingPathComponent("barra-avviso-letto")), "il segno accanto a finestra.lock")

  // le richieste della pagina della barra
  controlla(leggiRichiestaBarra(["cosa": "pronta"]) == .pronta, "pronta")
  controlla(leggiRichiestaBarra(["cosa": "chiudi"]) == .chiudi, "chiudi")
  controlla(leggiRichiestaBarra(["cosa": "ricarica"]) == .ricarica, "ricarica")
  controlla(leggiRichiestaBarra(["cosa": "altezza", "valore": 300]) == .altezza(300), "altezza")
  controlla(leggiRichiestaBarra(["cosa": "altezza", "valore": 2.5]) == nil, "altezza con la virgola")
  controlla(leggiRichiestaBarra(["cosa": "altezza", "valore": true]) == nil, "altezza sì o no")
  controlla(leggiRichiestaBarra(["cosa": "altezza", "valore": 0]) == nil, "altezza zero")
  controlla(leggiRichiestaBarra(["cosa": "altezza", "valore": 99999]) == nil, "altezza enorme")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "#chat"]) == .apri("#chat"), "apri la chat")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "#chiudi-finestra"]) == nil, "dalla barra non si chiude l'app")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "#impostazioni"]) == nil, "dalla barra si apre solo la chat")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "#persona/Anna%20Rossi"]) == nil, "nemmeno una vista con un nome")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "javascript:alert(1)"]) == nil, "apri con codice")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "https://esempio.example"]) == nil, "apri un sito")
  controlla(leggiRichiestaBarra(["cosa": "apri", "dove": "#chat/<b>"]) == nil, "apri con segni strani")
  controlla(leggiRichiestaBarra(["cosa": "esci"]) == nil, "richiesta sconosciuta")
  controlla(leggiRichiestaBarra("chiudi") == nil, "richiesta non in un oggetto")

  // le richieste della pagina grande al ponte della scorciatoia
  controlla(leggiRichiestaScorciatoia(["cosa": "stato"]) == .stato, "stato")
  controlla(leggiRichiestaScorciatoia(["cosa": "spegni"]) == .spegni, "spegni")
  controlla(leggiRichiestaScorciatoia(["cosa": "prendi", "tasto": "F19", "modificatori": ["cmd", "maiusc", "opt", "ctrl"]]) == .prendi(F19), "prendi")
  controlla(leggiRichiestaScorciatoia(["cosa": "prendi", "tasto": "KeyC", "modificatori": ["cmd"]]) == nil, "prendi Cmd+C")
  controlla(leggiRichiestaScorciatoia(["cosa": "registra", "acceso": true]) == .registra(true), "registra")
  controlla(leggiRichiestaScorciatoia(["cosa": "registra", "acceso": 1]) == nil, "registra con un numero")
  controlla(leggiRichiestaScorciatoia(["cosa": "leggi-tasti"]) == nil, "richiesta sconosciuta alla scorciatoia")

  // l'indirizzo della barra: solo /barra, sulla porta dell'assistente
  controlla(indirizzoDellaBarra("http://127.0.0.1:4986/barra", porta: 4986), "la barra")
  controlla(indirizzoDellaBarra("http://127.0.0.1:4986/barra#x", porta: 4986), "la barra con #")
  controlla(!indirizzoDellaBarra("http://127.0.0.1:4986/barra2", porta: 4986), "un'altra pagina che comincia uguale")
  controlla(!indirizzoDellaBarra("http://127.0.0.1:4986/barra?x=1", porta: 4986), "con una domanda")
  controlla(!indirizzoDellaBarra("http://127.0.0.1:4986/", porta: 4986), "la pagina grande")
  controlla(!indirizzoDellaBarra("http://127.0.0.1:4985/barra", porta: 4986), "un'altra porta")
  controlla(!indirizzoDellaBarra("http://localhost:4986/barra", porta: 4986), "localhost")
  controlla(!indirizzoDellaBarra("http://127.0.0.1:0/barra", porta: 0), "porta non ancora nota")

  // dove va: al centro, un po' in alto, larga 680, alta quanto serve fino a 640
  let area = NSRect(x: 0, y: 0, width: 1440, height: 900)
  controlla(posizioneDellaBarra(altezza: 100, area: area) == NSRect(x: 380, y: 602, width: 680, height: 100), "posizione")
  controlla(posizioneDellaBarra(altezza: 5000, area: area).height == 640, "altezza massima")
  controlla(posizioneDellaBarra(altezza: 10, area: area).height == 60, "altezza minima")
  controlla(posizioneDellaBarra(altezza: 100, area: NSRect(x: 1440, y: 0, width: 400, height: 300)).width == 352, "schermo piccolo")

  // ── la scorciatoia nel sistema: solo combinazioni improbabili, tolte subito ──
  controlla(!delSistema(F19) && !delSistema(F18), "F19 e F18 con tutti i modificatori non sono del Mac")
  let sistema = ["⌘Spazio": delSistema(Scorciatoia(tasto: "Space", modificatori: ["cmd"])),
                 "⇧⌘3": delSistema(Scorciatoia(tasto: "Digit3", modificatori: ["maiusc", "cmd"])),
                 "⇧⌘4": delSistema(Scorciatoia(tasto: "Digit4", modificatori: ["maiusc", "cmd"])),
                 "⇧⌘2": delSistema(SCORCIATOIA_DI_SERIE)]
  risultato["delSistema"] = sistema
  controlla(sistema["⇧⌘2"] == false, "⇧⌘2 non è del Mac")

  let g = ScorciatoiaGlobale()
  var premute = 0
  g.quandoPremuta = { premute += 1 }
  controlla(g.prendi(F19) == .presa && g.registrata && g.scelta == F19, "presa F19")
  // la pressione, come la manda il sistema: un evento di Carbon a questa app (nessun tasto vero)
  func premi(firma: OSType, id: UInt32) -> OSStatus {
    var evento: EventRef?
    CreateEvent(nil, OSType(kEventClassKeyboard), UInt32(kEventHotKeyPressed), 0, EventAttributes(kEventAttributeNone), &evento)
    guard let evento else { return -1 }
    var chi = EventHotKeyID(signature: firma, id: id)
    SetEventParameter(evento, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), MemoryLayout<EventHotKeyID>.size, &chi)
    let esito = SendEventToEventTarget(evento, GetApplicationEventTarget())
    ReleaseEvent(evento)
    return esito
  }
  controlla(premi(firma: ScorciatoiaGlobale.firma, id: g.idAttivo) == noErr && premute == 1, "la pressione arriva alla barra")
  controlla(premi(firma: 0x4F54_4852, id: g.idAttivo) != noErr && premute == 1, "una combinazione di un altro non conta")
  let vecchio = g.idAttivo
  controlla(g.prendi(F18) == .presa && g.scelta == F18 && g.registrata, "presa F18 al posto di F19")
  controlla(premi(firma: ScorciatoiaGlobale.firma, id: vecchio) != noErr && premute == 1, "quella di prima non arriva più")
  // F19 la prende un altro (qui, per finta, questa stessa app): il sistema dice di no e resta F18
  var altro: EventHotKeyRef?
  let occupata = RegisterEventHotKey(F19.codice, F19.maschera, EventHotKeyID(signature: 0x4F54_4852, id: 1), GetApplicationEventTarget(), 0, &altro)
  controlla(occupata == noErr, "F19 occupata per la prova")
  let no = g.prendi(F19)
  risultato["rifiutata"] = "\(no)"
  controlla(no == .rifiutata(OSStatus(eventHotKeyExistsErr)), "il sistema rifiuta una combinazione già presa")
  controlla(g.scelta == F18 && g.registrata, "resta quella di prima")
  if let altro { UnregisterEventHotKey(altro) }
  // mentre la pagina registra: sospesa, poi ripresa
  g.sospendi()
  controlla(!g.registrata && g.sospesa, "sospesa")
  controlla(premi(firma: ScorciatoiaGlobale.firma, id: g.idAttivo) != noErr && premute == 1, "sospesa non arriva")
  g.riprendi()
  controlla(g.registrata && !g.sospesa && g.scelta == F18, "ripresa")
  g.lascia()
  controlla(!g.registrata && g.scelta == nil, "spenta: la combinazione torna libera")
  // e libera davvero: adesso la prende un altro
  var dopo: EventHotKeyRef?
  controlla(RegisterEventHotKey(F18.codice, F18.maschera, EventHotKeyID(signature: 0x4F54_4852, id: 2), GetApplicationEventTarget(), 0, &dopo) == noErr, "F18 di nuovo libera")
  if let dopo { UnregisterEventHotKey(dopo) }
  risultato["premute"] = premute
}

// ───────────────────────────── la pagina vera ─────────────────────────────

@MainActor func js(_ w: WKWebView, _ codice: String, _ valori: [String: Any] = [:]) async -> Any? {
  await withCheckedContinuation { (c: CheckedContinuation<Any?, Never>) in
    w.callAsyncJavaScript(codice, arguments: valori, in: nil, in: .page) { r in
      switch r {
      case .success(let v): c.resume(returning: v)
      case .failure(let e): c.resume(returning: "errore: \(e.localizedDescription)")
      }
    }
  }
}

@MainActor func pausa(_ secondi: Double) async {
  try? await Task.sleep(nanoseconds: UInt64(secondi * 1_000_000_000))
}

@MainActor func aspetta(_ secondi: Double, _ condizione: () async -> Bool) async -> Bool {
  let fine = Date().addingTimeInterval(secondi)
  while Date() < fine {
    if await condizione() { return true }
    await pausa(0.25)
  }
  return await condizione()
}

/** Una finestra mai mostrata, fuori dallo schermo, per tenere una vista come in una finestra vera. */
@MainActor func finestraNascosta(_ vista: NSView) -> NSPanel {
  let f = NSPanel(contentRect: NSRect(x: -40000, y: -40000, width: vista.frame.width, height: vista.frame.height),
                  styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
  f.contentView = vista
  return f
}

@MainActor func fotografa(_ vista: WKWebView, _ file: String) async -> Bool {
  let immagine: NSImage? = await withCheckedContinuation { c in vista.takeSnapshot(with: nil) { img, _ in c.resume(returning: img) } }
  guard let immagine, let tiff = immagine.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
        let png = bitmap.representation(using: .png, properties: [:]) else { return false }
  return (try? png.write(to: URL(fileURLWithPath: file))) != nil
}

final class Caricata: NSObject, WKNavigationDelegate {
  var finite = 0
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { finite += 1 }
}

@MainActor func provaPagina() async {
  var aperte: [String] = []
  var presentate = 0
  let barra = BarraRapida(casa: casa, apri: { aperte.append($0) }, presenta: { _ in presentate += 1 },
                          area: { NSRect(x: 0, y: 0, width: 1440, height: 900) })
  barra.registro = { registro.append($0) }
  barra.prepara(porta: porta)
  controlla(!barra.accesa && !barra.scorciatoia.registrata, "la scelta del file (spenta): nessuna scorciatoia registrata")
  controlla(await aspetta(30) { barra.pronta }, "la pagina /barra dice di essere pronta")
  controlla(barra.vista.url?.absoluteString == "http://127.0.0.1:\(porta)/barra", "carica solo /barra")

  // aperta: la finestrella non si presenta mai (presenta è finta) e non è visibile
  barra.mostra()
  controlla(barra.aperta && presentate == 1 && !barra.pannello.isVisible, "aperta senza mostrare niente")
  controlla(barra.pannello.styleMask.contains(.nonactivatingPanel) && barra.pannello.level == .modalPanel, "finestrella che non attiva l'app, sopra le altre")
  controlla(barra.pannello.collectionBehavior.contains(.fullScreenAuxiliary) && barra.pannello.collectionBehavior.contains(.canJoinAllSpaces), "anche sulle app a tutto schermo")
  controlla(!barra.pannello.hidesOnDeactivate && !barra.pannello.canBecomeMain && barra.pannello.canBecomeKey, "prende la tastiera, non diventa la finestra principale")
  controlla(barra.pannello.frame.width == 680 && barra.pannello.frame.minX == 380, "al centro dello schermo")
  let pagina = await js(barra.vista, """
    return {
      classe: document.body.className,
      token: (document.querySelector('meta[name="jarvis-token"]')?.content || '').length > 10,
      tema: document.documentElement.dataset.tema,
      microfono: Boolean(document.querySelector('.br-casella .bottone-voce')),
      fuoco: document.activeElement?.id || '',
      tasti: document.getElementById('br-tasti').textContent,
      segnaposto: document.getElementById('br-testo').placeholder,
      ponteScorciatoia: typeof window.webkit.messageHandlers.scorciatoia,
    };
    """) as? [String: Any] ?? [:]
  risultato["pagina"] = pagina
  controlla(pagina["classe"] as? String == "barra-rapida" && pagina["token"] as? Bool == true, "la pagina con il suo token")
  controlla(pagina["microfono"] as? Bool == true, "il microfono della chat, nella barra")
  controlla(pagina["fuoco"] as? String == "br-testo", "il campo è pronto")
  controlla(pagina["ponteScorciatoia"] as? String == "undefined", "la barra non vede il ponte della scorciatoia")

  // scrive e manda con Invio: al cervello finto, la risposta torna nella barra
  let mandato = await js(barra.vista, """
    const campo = document.getElementById('br-testo');
    campo.value = testo;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    return true;
    """, ["testo": "Che riunioni ho oggi? (prova della barra)"])
  controlla(mandato as? Bool == true, "scritto e mandato")
  var pensa = false
  var ultimo: [String: Any] = [:]
  let risposta = await aspetta(120) {
    ultimo = await js(barra.vista, """
      const r = document.getElementById('br-risposte');
      return { testo: r.textContent, pensa: Boolean(document.getElementById('br-pensa')), visibile: !r.hidden,
               campo: document.getElementById('br-testo').value, errore: document.getElementById('br-errore').textContent };
      """) as? [String: Any] ?? [:]
    if ultimo["pensa"] as? Bool == true { pensa = true }
    return (ultimo["testo"] as? String ?? "").contains("Fatto (cervello finto)")
  }
  risultato["risposta"] = ultimo
  risultato["pensaVisto"] = pensa
  controlla(risposta, "la risposta del cervello finto arriva nella barra")
  controlla(ultimo["visibile"] as? Bool == true && ultimo["campo"] as? String == "", "risposta visibile, campo vuoto, barra ancora aperta")
  controlla(barra.aperta, "dopo l'invio la barra resta aperta")
  // la foto, dalla vista (non dallo schermo)
  await pausa(0.6)
  risultato["foto"] = await fotografa(barra.vista, foto)
  risultato["altezza"] = Int(barra.pannello.frame.height)
  controlla(barra.pannello.frame.height > 120, "la finestrella si è allungata con la risposta")

  // il ponte della barra: solo le richieste previste
  let ponte = await js(barra.vista, """
    const b = window.webkit.messageHandlers.barra;
    const esiti = {};
    const prova = async (nome, corpo) => { try { esiti[nome] = await b.postMessage(corpo); } catch (e) { esiti[nome] = 'no: ' + e.message; } };
    await prova('altezzaStorta', { cosa: 'altezza', valore: 2.5 });
    await prova('sconosciuta', { cosa: 'leggi-tasti' });
    await prova('apriCodice', { cosa: 'apri', dove: 'javascript:alert(1)' });
    await prova('apriSito', { cosa: 'apri', dove: 'https://esempio.example' });
    await prova('altezza', { cosa: 'altezza', valore: 300 });
    const voce = window.webkit.messageHandlers.voce;
    try { const s = await voce.postMessage({ cosa: 'stato', lingua: 'it-IT' }); esiti.voce = Object.keys(s).sort().join(','); } catch (e) { esiti.voce = 'no: ' + e.message; }
    return esiti;
    """) as? [String: Any] ?? [:]
  risultato["ponte"] = ponte
  for nome in ["altezzaStorta", "sconosciuta", "apriCodice", "apriSito"] {
    controlla(ponte[nome] as? String == "no: Richiesta non valida.", "il ponte rifiuta \(nome)")
  }
  controlla((ponte["altezza"] as? [String: Any])?["ok"] as? Bool == true && barra.pannello.frame.height == 300, "l'altezza chiesta dalla pagina")
  controlla(ponte["voce"] as? String == "app,disponibile,microfono,riconoscimento,sulComputer", "il ponte della voce risponde alla barra")
  controlla(aperte.isEmpty && barra.aperta, "niente aperto dalle richieste storte")

  // un'altra vista con la stessa pagina e gli stessi ponti: non è la barra, i ponti non le rispondono
  let caricata = Caricata()
  let altra = WKWebView(frame: NSRect(x: 0, y: 0, width: 680, height: 200), configuration: barra.vista.configuration)
  altra.navigationDelegate = caricata
  let tenuta = finestraNascosta(altra)
  altra.load(URLRequest(url: URL(string: "http://127.0.0.1:\(porta)/barra")!))
  controlla(await aspetta(30) { caricata.finite > 0 }, "l'altra vista ha caricato")
  let estranea = await js(altra, """
    const esiti = {};
    for (const [nome, ponte, corpo] of [['barra', 'barra', { cosa: 'chiudi' }], ['voce', 'voce', { cosa: 'stato', lingua: 'it-IT' }]]) {
      try { esiti[nome] = await window.webkit.messageHandlers[ponte].postMessage(corpo); } catch (e) { esiti[nome] = 'no: ' + e.message; }
    }
    return esiti;
    """) as? [String: Any] ?? [:]
  risultato["estranea"] = estranea
  controlla(estranea["barra"] as? String == "no: Richiesta non permessa." && estranea["voce"] as? String == "no: Richiesta non permessa.", "un'altra vista non usa i ponti")
  controlla(barra.aperta, "la barra resta aperta: la richiesta dell'altra vista non conta")
  altra.stopLoading()
  tenuta.contentView = nil

  // la barra va solo su /barra: la pagina grande no, una vista della pagina grande si apre nella finestra grande
  _ = await js(barra.vista, "location.href = 'http://127.0.0.1:' + location.port + '/'; return true;")
  await pausa(1)
  controlla(barra.vista.url?.absoluteString == "http://127.0.0.1:\(porta)/barra" && aperte.isEmpty, "la barra non carica la pagina grande")
  _ = await js(barra.vista, "location.href = 'http://127.0.0.1:' + location.port + '/#chat'; return true;")
  controlla(await aspetta(5) { aperte == ["#chat"] }, "un collegamento alla chat si apre nella finestra grande")
  controlla(!barra.aperta && barra.vista.url?.absoluteString == "http://127.0.0.1:\(porta)/barra", "e la barra si chiude, restando su /barra")

  // «Apri nell'assistente»: il clic vero sul collegamento
  barra.mostra()
  _ = await js(barra.vista, "document.getElementById('br-apri').click(); return true;")
  controlla(await aspetta(5) { aperte == ["#chat", "#chat"] && !barra.aperta }, "«Apri nell'assistente» porta alla chat grande e chiude la barra")
  // Esc chiude; la stessa scorciatoia apre e chiude
  barra.mostra()
  _ = await js(barra.vista, "document.getElementById('br-testo').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); return true;")
  controlla(await aspetta(5) { !barra.aperta }, "Esc chiude la barra")
  barra.alterna()
  controlla(barra.aperta, "la scorciatoia la apre")
  barra.alterna()
  controlla(!barra.aperta && !barra.pannello.isVisible, "e la richiude")
  controlla(presentate == 4, "presentata solo con la funzione finta (\(presentate))")

  // ── Personalizza nella pagina grande, con il ponte della scorciatoia ──
  let conf = WKWebViewConfiguration()
  conf.websiteDataStore = .nonPersistent()
  let caricataGrande = Caricata()
  var grande: WKWebView!
  barra.collegaImpostazioni(conf.userContentController, permessa: { m in
    let o = m.frameInfo.securityOrigin
    return m.webView === grande && richiestaDallAssistente(protocollo: o.protocol, host: o.host, porta: o.port, principale: m.frameInfo.isMainFrame, portaAssistente: porta)
  })
  grande = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 860), configuration: conf)
  grande.navigationDelegate = caricataGrande
  let tenutaGrande = finestraNascosta(grande)
  grande.load(URLRequest(url: URL(string: "http://127.0.0.1:\(porta)/#personalizza")!))
  let cambia = "document.querySelector('[data-k=\"barra-rapida\"] [data-azione=\"barra-cambia\"]')"
  controlla(await aspetta(40) { await js(grande, "return Boolean(\(cambia));") as? Bool == true }, "la voce «La barra rapida» in Personalizza, con il ponte")
  let sezione = { await js(grande, "return document.querySelector('[data-k=\"barra-rapida\"]')?.textContent || '';") as? String ?? "" }
  risultato["sezionePrima"] = await sezione()
  controlla(await js(grande, "return typeof window.webkit.messageHandlers.barra;") as? String == "undefined", "la pagina grande non vede il ponte della barra")

  // cambia: si preme ⌃⌥⇧⌘F19 (un evento della pagina, nessun tasto al sistema)
  _ = await js(grande, "\(cambia).click(); return true;")
  controlla(await aspetta(10) { await sezione().contains("Premi adesso la combinazione nuova") }, "in ascolto della combinazione")
  let premi = { (code: String, mod: String) in
    await js(grande, "window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ code, key: code, bubbles: true, cancelable: true }, JSON.parse(mod)))); return true;", ["code": code, "mod": mod])
  }
  // una del Mac: si dice, e si continua ad ascoltare
  _ = await premi("Digit3", "{\"metaKey\":true,\"shiftKey\":true}")
  controlla(await aspetta(10) { await sezione().contains("è del Mac o serve in tutti i programmi") }, "⇧⌘3 rifiutata nella pagina")
  controlla(!barra.scorciatoia.registrata, "e il Mac non l'ha mai vista")
  _ = await premi("F19", "{\"ctrlKey\":true,\"altKey\":true,\"shiftKey\":true,\"metaKey\":true}")
  controlla(await aspetta(20) { await sezione().contains("Accesa: ⌃⌥⇧⌘F19") }, "⌃⌥⇧⌘F19 presa e salvata")
  risultato["sezioneDopo"] = await sezione()
  controlla(barra.scorciatoia.registrata && barra.scorciatoia.scelta == F19 && barra.accesa, "registrata nel sistema dall'app")
  // registrata davvero: un altro che la chiede adesso si sente dire di no (dalla stessa app: il sistema non lo dice fra app diverse)
  var prova: EventHotKeyRef?
  controlla(RegisterEventHotKey(F19.codice, F19.maschera, EventHotKeyID(signature: 0x4F54_4852, id: 3), GetApplicationEventTarget(), 0, &prova) == OSStatus(eventHotKeyExistsErr), "F19 occupata dalla barra")
  if let prova { UnregisterEventHotKey(prova) }

  // spegni: la combinazione torna libera
  _ = await js(grande, "document.querySelector('[data-k=\"barra-rapida\"] [data-azione=\"barra-spegni\"]').click(); return true;")
  controlla(await aspetta(20) { await sezione().contains("Spenta: la combinazione ⌃⌥⇧⌘F19") }, "spenta dalla pagina")
  controlla(!barra.scorciatoia.registrata && !barra.accesa, "tolta dal sistema")
  risultato["sezioneSpenta"] = await sezione()
  grande.stopLoading()
  tenutaGrande.contentView = nil
  barra.scorciatoia.lascia()
}

switch modo {
case "regole":
  provaRegole()
  finisci()
case "pagina":
  DispatchQueue.main.asyncAfter(deadline: .now() + 300) {
    falliti.append("tempo scaduto")
    finisci()
  }
  Task { @MainActor in
    await provaPagina()
    finisci()
  }
  app.run()
default:
  falliti.append("modo sconosciuto")
  finisci()
}
