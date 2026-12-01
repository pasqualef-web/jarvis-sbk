; L'installabile per Windows dell'assistente (Inno Setup 6, gratuito). Lo compila costruisci.ps1:
;   ISCC /DAppVersion=0.1.0 installabile.iss
; Installa solo per l'utente, senza diritti di amministratore, in %LOCALAPPDATA%\Programs\Assistente AI: l'avviatore,
; Node (preso dal sito ufficiale) e il kit. Crea il collegamento nel menu Start e, se lo lasci scelto, sul Desktop, con
; l'icona che sta nella cartella dell'assistente: quando nel pannello scegli un'icona, il pannello riscrive quel file.
; Configurazione e dati stanno in %LOCALAPPDATA%\Assistente AI. La disinstallazione spegne il pannello e toglie tutto,
; anche i dati e le fonti collegate.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#define AppName "Assistente AI"
#define AppExe "AssistenteAI.exe"
#define AppGuid "5B0E2C7A-3F4D-4C1B-9E2A-7D6F1A8C4B90"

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
SetupIconFile=build\assistente.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
OutputDir=build
OutputBaseFilename=Assistente-AI-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
ShowLanguageDialog=no
CloseApplications=no
RestartApplications=no

[Languages]
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
Name: "desktop"; Description: "Metti l'assistente sul Desktop"

[Files]
Source: "build\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; l'icona del collegamento: nella cartella dell'assistente, dove il pannello la riscrive quando ne scegli un'altra
Source: "build\assistente.ico"; DestDir: "{localappdata}\{#AppName}"; Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{localappdata}\{#AppName}\assistente.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{localappdata}\{#AppName}\assistente.ico"; Tasks: desktop

[Run]
; alla fine dell'installazione si apre l'assistente, con il benvenuto (non nelle installazioni silenziose)
Filename: "{app}\{#AppExe}"; Description: "Apri l'assistente"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; prima di togliere i file si spegne il pannello, che li sta usando
Filename: "{app}\{#AppExe}"; Parameters: "/ferma"; Flags: runhidden waituntilterminated; RunOnceId: "SpegniAssistente"

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\{#AppName}"
