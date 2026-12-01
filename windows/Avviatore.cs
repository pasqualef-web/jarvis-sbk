// L'avviatore dell'assistente installato con l'installabile per Windows. È il programma del collegamento sul Desktop:
// se il pannello non è acceso lo accende (Node e il kit stanno dentro l'installazione, nessuna finestra nera) e poi
// apre l'assistente nella sua finestra (Finestra.cs: WebView2, senza barra degli indirizzi né schede). Se la finestra
// è già aperta la porta davanti. Prima di aprirla controlla che sulla porta risponda davvero l'assistente: con una
// sfida casuale a cui risponde solo chi conosce il segreto della cartella dell'assistente (dati\.token); a un altro
// programma sulla stessa porta non apre niente. Con /ferma chiude la finestra e spegne il pannello: lo usano l'aggiornamento e la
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

    enum Chi { Nessuno, Assistente, Altro }

    // Il segreto del pannello, nella cartella dei dati dell'assistente (dati\.token): lo scrive il pannello quando si
    // accende. Lo conoscono solo il pannello e chi può leggere quella cartella.
    static string Segreto(string casa)
    {
        try
        {
            string t = File.ReadAllText(Path.Combine(Path.Combine(casa, "dati"), ".token")).Trim();
            return Regex.IsMatch(t, "^[0-9a-f]{64}$") ? t : null;
        }
        catch (Exception)
        {
            return null;
        }
    }

    static string Esadecimale(byte[] b)
    {
        return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
    }

    static bool Uguali(string a, string b)
    {
        if (a.Length != b.Length) return false;
        int diversi = 0;
        for (int i = 0; i < a.Length; i++) diversi |= a[i] ^ b[i];
        return diversi == 0;
    }

    // Chi risponde sulla porta: l'assistente, un altro programma o nessuno. L'assistente lo dimostra rispondendo a una
    // sfida casuale con una prova (HMAC-SHA256) fatta con il segreto della sua cartella. Il segreto non viaggia mai:
    // un altro programma che occupa la porta non lo impara e non sa rispondere.
    static Chi ChiRisponde(int porta, string casa)
    {
        byte[] caso = new byte[24];
        using (RandomNumberGenerator generatore = RandomNumberGenerator.Create()) generatore.GetBytes(caso);
        string sfida = Esadecimale(caso);
        string testo;
        try
        {
            HttpWebRequest richiesta = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + porta + "/api/ping?sfida=" + sfida);
            // la prima richiesta di un processo appena partito, con il computer carico, può metterci un po'
            richiesta.Timeout = 4000;
            richiesta.ReadWriteTimeout = 4000;
            richiesta.Proxy = null;
            richiesta.AllowAutoRedirect = false;
            using (HttpWebResponse risposta = (HttpWebResponse)richiesta.GetResponse())
            using (StreamReader lettore = new StreamReader(risposta.GetResponseStream(), Encoding.UTF8))
            {
                if ((int)risposta.StatusCode != 200) return Chi.Altro;
                char[] pezzo = new char[4096];
                int letti = lettore.ReadBlock(pezzo, 0, pezzo.Length);
                testo = new string(pezzo, 0, letti);
            }
        }
        catch (WebException e)
        {
            // una risposta con un errore: sulla porta c'è qualcuno, ma non è l'assistente
            if (e.Response != null)
            {
                e.Response.Close();
                return Chi.Altro;
            }
            return Chi.Nessuno;
        }
        catch (Exception)
        {
            return Chi.Nessuno;
        }
        string segreto = Segreto(casa);
        Match prova = Regex.Match(testo, "\"prova\"\\s*:\\s*\"([0-9a-f]{64})\"");
        if (segreto == null || !prova.Success) return Chi.Altro;
        using (HMACSHA256 h = new HMACSHA256(Encoding.ASCII.GetBytes(segreto)))
        {
            string attesa = Esadecimale(h.ComputeHash(Encoding.UTF8.GetBytes("assistente-ping:" + sfida)));
            return Uguali(attesa, prova.Groups[1].Value) ? Chi.Assistente : Chi.Altro;
        }
    }

    static void Avvisa(string frase)
    {
        System.Windows.Forms.MessageBox.Show(frase, "Assistente", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Warning);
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
            // il pannello si spegne da solo entro un momento: si aspetta che sulla porta non risponda più lui
            int porta = Porta(casa);
            for (int i = 0; i < 40 && ChiRisponde(porta, casa) == Chi.Assistente; i++) Thread.Sleep(250);
            return 0;
        }

        Directory.CreateDirectory(casa);
        // l'icona del collegamento sul Desktop: se nella cartella dell'assistente non c'è, quella di base
        string icona = Path.Combine(casa, "assistente.ico");
        string iconaDiBase = Path.Combine(app, "assistente.ico");
        if (!File.Exists(icona) && File.Exists(iconaDiBase)) File.Copy(iconaDiBase, icona);

        bool senzaFinestra = Opzione(argomenti, "/senza-browser");
        int portaAperta = Porta(casa);
        Chi chi = ChiRisponde(portaAperta, casa);
        if (chi == Chi.Nessuno)
        {
            // Si accende il pannello e si aspetta che risponda lui. Si smette di aspettare anche se sulla porta risponde
            // un altro programma, o se il pannello appena acceso si è già chiuso (per esempio perché la porta è
            // occupata): allora si guarda un'ultima volta chi c'è.
            Process pannello = null;
            try
            {
                pannello = Node(app, casa, "\"" + Path.Combine(kit, "avvia.mjs") + "\" --installato");
            }
            catch (Exception)
            {
                pannello = null; // Node non parte: lo dice il controllo qui sotto
            }
            for (int i = 0; i < 120; i++)
            {
                Thread.Sleep(250);
                portaAperta = Porta(casa);
                chi = ChiRisponde(portaAperta, casa);
                if (chi != Chi.Nessuno) break;
                if (pannello == null || pannello.HasExited)
                {
                    chi = ChiRisponde(portaAperta, casa);
                    break;
                }
            }
            if (pannello != null) pannello.Dispose();
        }
        if (chi != Chi.Assistente)
        {
            // sulla porta c'è un altro programma (o l'assistente non si è acceso): non si apre niente, così nessuno
            // può farsi passare per l'assistente e farsi dare le credenziali
            if (!senzaFinestra)
            {
                Avvisa(chi == Chi.Altro
                    ? "Sulla porta " + portaAperta + " risponde un altro programma, non l'assistente: per sicurezza non apro niente. Chiudi quel programma (o riavvia il computer) e riapri l'assistente."
                    : "L'assistente non si è acceso. Riprova fra poco; se succede ancora, riavvia il computer.");
            }
            return 1;
        }
        if (senzaFinestra) return 0;
        // la finestra dell'assistente, mai una scheda del browser; resta aperta finché la persona non la chiude
        return Finestra.Apri("http://127.0.0.1:" + portaAperta + "/", casa);
    }
}
