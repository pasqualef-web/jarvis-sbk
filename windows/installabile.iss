; L'installabile per Windows dell'assistente (Inno Setup 6, gratuito). Lo compila costruisci.ps1:
;   ISCC /DAppVersion=0.1.1 installabile.iss
; Installa solo per l'utente, senza diritti di amministratore, in %LOCALAPPDATA%\Programs\Assistente AI: l'avviatore
; con la sua finestra (WebView2), Node (preso dal sito ufficiale) e il kit. Crea il collegamento nel menu Start e, se
; lo lasci scelto, sul Desktop, con l'icona che sta nella cartella dell'assistente: quando nel pannello scegli
; un'icona, il pannello riscrive quel file. Configurazione e dati stanno in %LOCALAPPDATA%\Assistente AI.
; Installato sopra una versione di prima la aggiorna: prima chiude la finestra e spegne il pannello, poi cambia i file
; del programma; configurazione, dati e fonti collegate restano. La disinstallazione spegne il pannello e toglie tutto,
; anche i dati e le fonti collegate.
; costruisci.ps1 -Prova passa nome, AppId, cartella e uscita della variante di prova.

#ifndef AppVersion
  #define AppVersion "0.1.10"
#endif
#ifndef AppName
  #define AppName "Assistente AI"
#endif
#ifndef AppGuid
  #define AppGuid "5B0E2C7A-3F4D-4C1B-9E2A-7D6F1A8C4B90"
#endif
#ifndef Cartella
  #define Cartella "build"
#endif
#ifndef Uscita
  #define Uscita "Assistente-AI-Setup-" + AppVersion
#endif
#define AppExe "AssistenteAI.exe"

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppName}
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
VersionInfoDescription=Installazione di {#AppName}
DefaultDirName={autopf}\{#AppName}
PrivilegesRequired=lowest
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
UsePreviousAppDir=yes
WizardStyle=modern
SetupIconFile={#Cartella}\assistente.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
OutputDir={#Cartella}
OutputBaseFilename={#Uscita}
Compression=lzma2/max
SolidCompression=yes
ShowLanguageDialog=no
CloseApplications=no
RestartApplications=no
; Node e la finestra sono a 64 bit
ArchitecturesAllowed=x64compatible

[Languages]
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
Name: "desktop"; Description: "Metti l'assistente sul Desktop"

[InstallDelete]
; aggiornando, il kit si sostituisce tutto: un file che la versione nuova non ha più (per esempio una cartella tolta dal
; kit) non deve restare. Nel kit non ci sono dati della persona: quelli stanno in {localappdata}\{#AppName}
Type: filesandordirs; Name: "{app}\kit"

[Files]
Source: "{#Cartella}\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; l'icona del collegamento: nella cartella dell'assistente, dove il pannello la riscrive quando ne scegli un'altra
Source: "{#Cartella}\assistente.ico"; DestDir: "{localappdata}\{#AppName}"; Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{localappdata}\{#AppName}\assistente.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{localappdata}\{#AppName}\assistente.ico"; Tasks: desktop

[Run]
; alla fine dell'installazione si apre l'assistente, nella sua finestra (non nelle installazioni silenziose)
Filename: "{app}\{#AppExe}"; Description: "Apri l'assistente"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; prima di togliere i file si chiude la finestra e si spegne il pannello, che li stanno usando
Filename: "{app}\{#AppExe}"; Parameters: "/ferma"; Flags: runhidden waituntilterminated; RunOnceId: "SpegniAssistente"

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\{#AppName}"

[Code]
// Un aggiornamento sopra una versione già installata: prima di cambiare i file si chiude la finestra e si spegne il
// pannello con l'avviatore che c'è (anche quello della 0.1.0 sa spegnere il pannello), così nessun file è occupato.
// Configurazione e dati non si toccano.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Vecchio: String;
  Codice: Integer;
begin
  Result := '';
  Vecchio := ExpandConstant('{app}\{#AppExe}');
  if FileExists(Vecchio) then
    Exec(Vecchio, '/ferma', '', SW_HIDE, ewWaitUntilTerminated, Codice);
end;

// Finita la disinstallazione: le credenziali sono tolte da questo computer, ma presso i servizi valgono finché la
// persona non le revoca. Gli stessi passi della pagina dopo «Scollega» (REVOCHE in pannello/pubblico/viste.js) e del
// README. Nelle disinstallazioni silenziose non si mostra.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
    MsgBox('{#AppName} è stato tolto da questo computer, con i suoi dati e le credenziali che avevi collegato.' + #13#10 + #13#10 +
      'Presso i servizi però quelle credenziali valgono finché non le togli tu:' + #13#10 + #13#10 +
      '- Slack: su api.slack.com/apps apri l''app dell''assistente e, in fondo a «Basic Information», premi «Delete App».' + #13#10 + #13#10 +
      '- Posta: con Gmail, su myaccount.google.com/apppasswords elimina la password per le app creata per l''assistente; con iCloud, su account.apple.com, «Password specifiche per le app».' + #13#10 + #13#10 +
      '- Calendario: con Google Calendar, nelle impostazioni del calendario, accanto a «Indirizzo segreto in formato iCal», premi «Reimposta»; con Outlook, in «Pubblica un calendario», «Reimposta i collegamenti».' + #13#10 + #13#10 +
      '- Strumenti di lavoro: cancella il token o la chiave creata per l''assistente. GitHub: «Developer settings», «Fine-grained tokens»; Clarity: «Settings», «Data Export»; Sentry: «User settings», «Personal Tokens»; PostHog: «Settings», «Personal API keys»; AWS: in IAM, l''utente, «Security credentials», «Access keys».' + #13#10 + #13#10 +
      'Per una fonte che non avevi collegato non serve niente.', mbInformation, MB_OK);
end;
