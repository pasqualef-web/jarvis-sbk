// L'avviatore dell'assistente installato con l'installabile per Windows. È il programma del collegamento sul Desktop:
// se il pannello non è acceso lo accende (Node e il kit stanno dentro l'installazione, nessuna finestra nera) e poi
// apre l'assistente nella sua finestra (Finestra.cs: WebView2, senza barra degli indirizzi né schede). Se la finestra
// è già aperta la porta davanti. Con /ferma chiude la finestra e spegne il pannello: lo usano l'aggiornamento e la
// disinstallazione prima di toccare i file. Con /senza-browser accende senza aprire la finestra: serve alle prove.
// Con /cifra e /decifra fa da cassaforte per il pannello (lib/cassaforte.mjs): legge base64 dal canale d'ingresso e
// scrive base64, cifrato o decifrato con DPAPI per l'utente corrente di Windows. Non accende niente.
//
// Configurazione e dati stanno in %LOCALAPPDATA%\Assistente AI (oppure nella cartella in JARVIS_SBK_CASA, se c'è).
// Si compila con il compilatore C# che c'è in ogni Windows (.NET Framework 4), insieme a Finestra.cs e alle librerie
// di WebView2: vedi costruisci.ps1. Con il simbolo PROVA (costruisci.ps1 -Prova) cartella e porta sono quelle di
// prova, così una prova vera non tocca mai un assistente già installato sullo stesso PC.

using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

[assembly: AssemblyTitle("Assistente AI")]
[assembly: AssemblyProduct("Assistente AI")]
[assembly: AssemblyDescription("Accende l'assistente e apre la sua pagina")]
// la versione la scrive costruisci.ps1 (Versione.cs), dalla versione dell'installabile

static class Avviatore
{
#if PROVA
    const string NomeCartella = "Assistente AI Prova";
    const int PortaDiBase = 4986;
#else
    const string NomeCartella = "Assistente AI";
    const int PortaDiBase = 4985;
#endif

    static string Casa()
    {
        string scelta = Environment.GetEnvironmentVariable("JARVIS_SBK_CASA");
        if (!string.IsNullOrEmpty(scelta) && Path.IsPathRooted(scelta)) return scelta;
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), NomeCartella);
    }

    // La porta scritta nella configurazione dell'assistente; prima del primo avvio vale quella di base.
    static int Porta(string casa)
    {
        try
        {
            string testo = File.ReadAllText(Path.Combine(casa, "config.json"));
            Match m = Regex.Match(testo, "\"porta\"\\s*:\\s*(\\d{2,5})");
            if (m.Success) return int.Parse(m.Groups[1].Value);
        }
        catch (Exception)
        {
            // niente configurazione ancora: la scrive il pannello al primo avvio
        }
        return PortaDiBase;
    }

    static bool Risponde(int porta)
    {
        try
        {
            HttpWebRequest richiesta = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + porta + "/api/ping");
            richiesta.Timeout = 1500;
            richiesta.Proxy = null;
            using (HttpWebResponse risposta = (HttpWebResponse)richiesta.GetResponse())
            {
                return (int)risposta.StatusCode == 200;
            }
        }
        catch (Exception)
        {
            return false;
        }
    }

    // Node dentro l'installazione, con il kit, senza finestra. L'uscita non si raccoglie: l'avviatore finisce subito.
    static Process Node(string app, string casa, string argomenti)
    {
        ProcessStartInfo p = new ProcessStartInfo(Path.Combine(Path.Combine(app, "node"), "node.exe"), argomenti);
        p.WorkingDirectory = Path.Combine(app, "kit");
        p.UseShellExecute = false;
        p.CreateNoWindow = true;
        p.EnvironmentVariables["JARVIS_SBK_CASA"] = casa;
        p.EnvironmentVariables["JARVIS_SBK_CONFIG"] = Path.Combine(casa, "config.json");
        return Process.Start(p);
    }

    static bool Opzione(string[] argomenti, string nome)
    {
        foreach (string a in argomenti) if (string.Equals(a, nome, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    // Lo stesso pezzo in più che usa lib/cassaforte.mjs (ENTROPIA): un sigillo si apre sia qui sia con PowerShell.
    const string Entropia = "Assistente AI - credenziali - 1";

    // DPAPI per l'utente corrente: base64 dentro, base64 fuori. 0 se riesce, 2 se no (e niente in uscita).
    static int Cassaforte(bool cifra)
    {
        try
        {
            string dentro;
            using (StreamReader lettore = new StreamReader(Console.OpenStandardInput(), Encoding.ASCII)) dentro = lettore.ReadToEnd().Trim();
            byte[] dati = Convert.FromBase64String(dentro);
            byte[] entropia = Encoding.UTF8.GetBytes(Entropia);
            byte[] fuori = cifra
                ? ProtectedData.Protect(dati, entropia, DataProtectionScope.CurrentUser)
                : ProtectedData.Unprotect(dati, entropia, DataProtectionScope.CurrentUser);
            byte[] testo = Encoding.ASCII.GetBytes(Convert.ToBase64String(fuori));
            using (Stream uscita = Console.OpenStandardOutput()) uscita.Write(testo, 0, testo.Length);
            return 0;
        }
        catch (Exception)
        {
            return 2;
        }
    }

    [STAThread]
    static int Main(string[] argomenti)
    {
        if (Opzione(argomenti, "/cifra")) return Cassaforte(true);
        if (Opzione(argomenti, "/decifra")) return Cassaforte(false);

        string app = AppDomain.CurrentDomain.BaseDirectory;
        string kit = Path.Combine(app, "kit");
        string casa = Casa();

        if (Opzione(argomenti, "/ferma"))
        {
            // prima la finestra (tiene aperti dei file nella cartella dell'assistente), poi il pannello
            Finestra.Chiudi(casa);
            if (!File.Exists(Path.Combine(casa, "config.json"))) return 0;
            using (Process p = Node(app, casa, "\"" + Path.Combine(kit, "ferma.mjs") + "\""))
            {
                p.WaitForExit(20000);
            }
            // il pannello si spegne da solo entro un momento: si aspetta che la porta non risponda più
            int porta = Porta(casa);
            for (int i = 0; i < 40 && Risponde(porta); i++) Thread.Sleep(250);
            return 0;
        }

        Directory.CreateDirectory(casa);
        // l'icona del collegamento sul Desktop: se nella cartella dell'assistente non c'è, quella di base
        string icona = Path.Combine(casa, "assistente.ico");
        string iconaDiBase = Path.Combine(app, "assistente.ico");
        if (!File.Exists(icona) && File.Exists(iconaDiBase)) File.Copy(iconaDiBase, icona);

        int portaAperta = Porta(casa);
        if (!Risponde(portaAperta))
        {
            Node(app, casa, "\"" + Path.Combine(kit, "avvia.mjs") + "\" --installato").Dispose();
            for (int i = 0; i < 80; i++)
            {
                Thread.Sleep(250);
                portaAperta = Porta(casa);
                if (Risponde(portaAperta)) break;
            }
        }
        if (Opzione(argomenti, "/senza-browser")) return Risponde(portaAperta) ? 0 : 1;
        // la finestra dell'assistente, mai una scheda del browser; resta aperta finché la persona non la chiude
        return Finestra.Apri("http://127.0.0.1:" + portaAperta + "/", casa);
    }
}
