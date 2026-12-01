// La finestra dell'assistente installato: una finestra sua, con WebView2 dentro (il motore di Edge che c'è in Windows
// 11), senza barra degli indirizzi e senza schede. Il titolo è il nome scelto nella pagina, l'icona quella del
// collegamento sul Desktop (si aggiorna quando nella pagina ne scegli un'altra). L'indirizzo locale del pannello non
// si vede da nessuna parte: niente barra di stato sui collegamenti, niente pagina d'errore del browser (al suo posto
// una pagina nostra), niente strumenti per sviluppatori. I collegamenti verso fuori (Slack, Google…) si aprono nel
// browser di sempre. Il browser non ricorda password e moduli: le credenziali restano solo al pannello.
//
// Una sola finestra per cartella dell'assistente: un secondo clic sul collegamento porta davanti quella aperta.
// `AssistenteAI.exe /ferma` la chiude. Se WebView2 manca (un Windows vecchio senza runtime), si apre Edge in modalità
// applicazione, con un profilo suo nella cartella dell'assistente: mai una scheda normale del browser.
// Si compila insieme ad Avviatore.cs (vedi costruisci.ps1), con le librerie ufficiali Microsoft di WebView2.

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Finestra
{
    // I nomi di sistema di questa cartella dell'assistente: la finestra già aperta, «mostrati», «chiuditi».
    static string Nome(string casa)
    {
        using (SHA256 h = SHA256.Create())
        {
            byte[] b = h.ComputeHash(Encoding.UTF8.GetBytes(casa.TrimEnd('\\').ToLowerInvariant()));
            return "Local\\AssistenteAI-" + BitConverter.ToString(b, 0, 8).Replace("-", "");
        }
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr valore);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    // Apre la finestra (o porta davanti quella già aperta) e resta finché la finestra non si chiude.
    public static int Apri(string indirizzo, string casa)
    {
        bool nuova;
        using (Mutex unica = new Mutex(true, Nome(casa), out nuova))
        {
            if (!nuova)
            {
                EventWaitHandle mostra;
                if (EventWaitHandle.TryOpenExisting(Nome(casa) + "-mostra", out mostra)) using (mostra) mostra.Set();
                return 0;
            }
            if (!RuntimePresente()) return ApriConEdge(indirizzo, casa) ? 0 : 1;
            try
            {
                // nitida anche sugli schermi ad alta risoluzione
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware();
            }
            catch (Exception)
            {
                // Windows vecchio: va bene anche così
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (EventWaitHandle mostra = new EventWaitHandle(false, EventResetMode.AutoReset, Nome(casa) + "-mostra"))
            using (EventWaitHandle chiudi = new EventWaitHandle(false, EventResetMode.AutoReset, Nome(casa) + "-chiudi"))
            using (Vista vista = new Vista(indirizzo, casa, mostra, chiudi))
            {
                Application.Run(vista);
            }
            unica.ReleaseMutex();
            return 0;
        }
    }

    // Chiude la finestra aperta per questa cartella, se c'è, e aspetta che sia chiusa (al massimo 10 secondi).
    public static void Chiudi(string casa)
    {
        EventWaitHandle chiudi;
        if (!EventWaitHandle.TryOpenExisting(Nome(casa) + "-chiudi", out chiudi)) return;
        using (chiudi) chiudi.Set();
        Mutex unica;
        if (!Mutex.TryOpenExisting(Nome(casa), out unica)) return;
        using (unica)
        {
            try
            {
                if (unica.WaitOne(10000)) unica.ReleaseMutex();
            }
            catch (AbandonedMutexException)
            {
                // la finestra si è chiusa senza lasciarlo: va bene così
            }
        }
    }

    static bool RuntimePresente()
    {
        try
        {
            return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString());
        }
        catch (Exception)
        {
            return false;
        }
    }

    // Senza WebView2: Edge in modalità applicazione (una finestra senza barra degli indirizzi), con un profilo suo.
    static bool ApriConEdge(string indirizzo, string casa)
    {
        string[] posti = {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe"),
        };
        foreach (string edge in posti)
        {
            if (!File.Exists(edge)) continue;
            string profilo = Path.Combine(casa, "finestra-edge");
            ProcessStartInfo p = new ProcessStartInfo(edge, "--app=\"" + indirizzo + "\" --user-data-dir=\"" + profilo + "\" --no-first-run --no-default-browser-check");
            p.UseShellExecute = false;
            Process.Start(p).Dispose();
            return true;
        }
        MessageBox.Show("Per aprire l'assistente serve Microsoft Edge WebView2, che c'è in ogni Windows 11. Installalo dal sito di Microsoft («WebView2 Runtime») e riapri l'assistente.", "Assistente", MessageBoxButtons.OK, MessageBoxIcon.Information);
        return false;
    }

    // L'icona della finestra e della barra delle applicazioni, dal file del collegamento. Nel file ci sono immagini PNG
    // di più misure (le scrive il pannello): si prende quella più vicina a 48 pixel e se ne fa un'icona da 32.
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icona);

    public static Icon Icona(string file, out IntPtr maniglia)
    {
        maniglia = IntPtr.Zero;
        try
        {
            byte[] b = File.ReadAllBytes(file);
            if (b.Length < 22 || BitConverter.ToUInt16(b, 0) != 0 || BitConverter.ToUInt16(b, 2) != 1) return null;
            int quante = BitConverter.ToUInt16(b, 4);
            int scelta = -1;
            int distanza = int.MaxValue;
            for (int i = 0; i < quante && 6 + i * 16 + 16 <= b.Length; i++)
            {
                int lato = b[6 + i * 16] == 0 ? 256 : b[6 + i * 16];
                if (Math.Abs(lato - 48) < distanza) { distanza = Math.Abs(lato - 48); scelta = i; }
            }
            if (scelta < 0) return null;
            int dimensione = BitConverter.ToInt32(b, 6 + scelta * 16 + 8);
            int inizio = BitConverter.ToInt32(b, 6 + scelta * 16 + 12);
            if (inizio < 0 || dimensione <= 8 || inizio + dimensione > b.Length) return null;
            bool png = b[inizio] == 0x89 && b[inizio + 1] == 0x50 && b[inizio + 2] == 0x4e && b[inizio + 3] == 0x47;
            if (!png) return new Icon(new MemoryStream(b), 32, 32);
            using (MemoryStream flusso = new MemoryStream(b, inizio, dimensione))
            using (Image immagine = Image.FromStream(flusso))
            using (Bitmap piccola = new Bitmap(immagine, new Size(32, 32)))
            {
                maniglia = piccola.GetHicon();
                return Icon.FromHandle(maniglia);
            }
        }
        catch (Exception)
        {
            return null;
        }
    }

    public static void Libera(IntPtr maniglia)
    {
        if (maniglia != IntPtr.Zero) DestroyIcon(maniglia);
    }
}

// La finestra vera: un WebView2 che occupa tutto.
class Vista : Form
{
    readonly string indirizzo;
    readonly string origine;
    readonly string casa;
    readonly WebView2 pagina;
    readonly FileSystemWatcher guardaIcona;
    readonly Thread ascolto;
    readonly EventWaitHandle mostra;
    readonly EventWaitHandle chiudi;
    volatile bool finita;
    IntPtr maniglia = IntPtr.Zero;

    public Vista(string indirizzo, string casa, EventWaitHandle mostra, EventWaitHandle chiudi)
    {
        this.indirizzo = indirizzo;
        this.origine = new Uri(indirizzo).GetLeftPart(UriPartial.Authority);
        this.casa = casa;
        this.mostra = mostra;
        this.chiudi = chiudi;

        Text = "Assistente";
        BackColor = Color.FromArgb(11, 12, 13);
        // La misura in punti dello schermo, come la vede la pagina: con lo schermo ingrandito (125%, 150%…) i pixel
        // sono di più. Di base grande quanto basta perché la home abbia quattro colonne (sotto le 860 della pagina
        // passa a due, e lì i riquadri non si spostano), entro il 92% dello schermo. La misura e il posto scelti dalla
        // persona si ritrovano alla riapertura.
        float scala = 1f;
        using (Graphics g = CreateGraphics()) scala = Math.Max(1f, g.DpiX / 96f);
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min((int)(1600 * scala), area.Width * 92 / 100), Math.Min((int)(1000 * scala), area.Height * 92 / 100));
        MinimumSize = new Size((int)(720 * scala), (int)(480 * scala));
        StartPosition = FormStartPosition.CenterScreen;
        RiprendiPosto();
        CaricaIcona();

        pagina = new WebView2();
        pagina.Dock = DockStyle.Fill;
        pagina.DefaultBackgroundColor = Color.FromArgb(11, 12, 13);
        Controls.Add(pagina);
        Load += Prepara;

        // la pagina riscrive il file dell'icona quando ne scegli un'altra: la finestra la riprende
        guardaIcona = new FileSystemWatcher(casa, "assistente.ico");
        guardaIcona.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size;
        guardaIcona.Changed += IconaCambiata;
        guardaIcona.Created += IconaCambiata;
        guardaIcona.Renamed += IconaCambiata;
        guardaIcona.EnableRaisingEvents = true;

        ascolto = new Thread(Ascolta);
        ascolto.IsBackground = true;
        ascolto.Start();
    }

    void CaricaIcona()
    {
        IntPtr nuova;
        Icon icona = Finestra.Icona(Path.Combine(casa, "assistente.ico"), out nuova);
        if (icona == null) return;
        Icon = icona;
        Finestra.Libera(maniglia);
        maniglia = nuova;
    }

    void IconaCambiata(object mittente, FileSystemEventArgs e)
    {
        if (finita) return;
        try
        {
            // il file si scrive in un attimo: si aspetta un momento e si riprende
            BeginInvoke(new Action(delegate
            {
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                t.Interval = 400;
                t.Tick += delegate { t.Stop(); t.Dispose(); CaricaIcona(); };
                t.Start();
            }));
        }
        catch (Exception)
        {
            // la finestra si sta chiudendo
        }
    }

    // Un secondo clic sul collegamento («mostrati») o /ferma («chiuditi»).
    void Ascolta()
    {
        WaitHandle[] segnali = { mostra, chiudi };
        while (!finita)
        {
            try
            {
                int quale = WaitHandle.WaitAny(segnali, 1000);
                if (quale == WaitHandle.WaitTimeout || finita) continue;
                if (quale == 0) BeginInvoke(new Action(PortaDavanti));
                else BeginInvoke(new Action(Close));
            }
            catch (Exception)
            {
                return; // la finestra si sta chiudendo
            }
        }
    }

    void PortaDavanti()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        TopMost = true;
        TopMost = false;
    }

    async void Prepara(object mittente, EventArgs e)
    {
        try
        {
            CoreWebView2EnvironmentOptions opzioni = new CoreWebView2EnvironmentOptions();
            opzioni.Language = "it";
            CoreWebView2Environment ambiente = await CoreWebView2Environment.CreateAsync(null, Path.Combine(casa, "finestra"), opzioni);
            await pagina.EnsureCoreWebView2Async(ambiente);
        }
        catch (Exception)
        {
            MessageBox.Show(this, "Non riesco ad aprire la finestra dell'assistente. Chiudila e riaprila dal collegamento sul Desktop.", "Assistente", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
            return;
        }
        CoreWebView2 core = pagina.CoreWebView2;
        CoreWebView2Settings s = core.Settings;
        s.IsStatusBarEnabled = false;          // passando su un collegamento non compare l'indirizzo
        s.AreDevToolsEnabled = false;
        s.IsPasswordAutosaveEnabled = false;   // le credenziali non finiscono nel browser
        s.IsGeneralAutofillEnabled = false;
        s.AreHostObjectsAllowed = false;
        s.IsWebMessageEnabled = false;
        s.IsBuiltInErrorPageEnabled = false;   // la pagina d'errore del browser mostrerebbe l'indirizzo
        core.DocumentTitleChanged += delegate
        {
            string titolo = (core.DocumentTitle ?? "").Trim();
            Text = titolo.Length == 0 || titolo.StartsWith("http", StringComparison.OrdinalIgnoreCase) || titolo.Contains("127.0.0.1") ? "Assistente" : titolo;
        };
        core.NavigationStarting += Navigazione;
        core.NewWindowRequested += NuovaFinestra;
        core.NavigationCompleted += Arrivata;
        core.WindowCloseRequested += ChiusuraChiesta;
        core.SourceChanged += IndirizzoCambiato;
        core.Navigate(indirizzo);
    }

    bool Nostro(string uri)
    {
        return uri != null && (uri == origine || uri.StartsWith(origine + "/", StringComparison.Ordinal));
    }

    static void ApriFuori(string uri)
    {
        Uri u;
        if (!Uri.TryCreate(uri, UriKind.Absolute, out u) || u.Scheme != Uri.UriSchemeHttps) return;
        ProcessStartInfo p = new ProcessStartInfo(u.AbsoluteUri);
        p.UseShellExecute = true;
        try
        {
            Process.Start(p);
        }
        catch (Exception)
        {
            // niente browser predefinito: non si apre
        }
    }

    // Nella finestra si resta sulla pagina dell'assistente; il resto va nel browser di sempre.
    void Navigazione(object mittente, CoreWebView2NavigationStartingEventArgs e)
    {
        if (Nostro(e.Uri) || e.Uri.StartsWith("data:", StringComparison.Ordinal) || e.Uri == "about:blank") return;
        e.Cancel = true;
        ApriFuori(e.Uri);
    }

    void NuovaFinestra(object mittente, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        ApriFuori(e.Uri);
    }

    // La pagina chiede di chiudere la finestra (window.close(), dopo «Spegni»): si chiude, ma solo per la pagina
    // dell'assistente. Si chiude appena finito l'evento, non dentro.
    void ChiusuraChiesta(object mittente, object e)
    {
        if (Nostro(pagina.CoreWebView2.Source)) BeginInvoke(new Action(Close));
    }

    // Dopo «Spegni» la pagina va su «#chiudi-finestra»: il motore della finestra ignora window.close() quando nella
    // cronologia ci sono più pagine (i cambi di vista con «#»), così la finestra si chiude da qui. Solo per la pagina
    // dell'assistente, e senza aprire altri canali fra la pagina e il programma.
    void IndirizzoCambiato(object mittente, CoreWebView2SourceChangedEventArgs e)
    {
        string dove = pagina.CoreWebView2.Source;
        if (Nostro(dove) && dove.EndsWith("#chiudi-finestra", StringComparison.Ordinal)) BeginInvoke(new Action(Close));
    }

    // Il pannello non risponde (spento mentre la finestra era aperta): una pagina nostra, che riprova da sola.
    void Arrivata(object mittente, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (e.IsSuccess || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
        string html = "<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\"><title>Assistente</title>" +
            "<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0b0c0d;color:#eceeed;" +
            "font:15px 'Segoe UI',system-ui,sans-serif}div{max-width:460px;text-align:center;line-height:1.6}" +
            "p{color:#b7bcba}</style></head><body><div><h1 style=\"font-size:18px;font-weight:600\">L'assistente non risponde</h1>" +
            "<p>Forse si è spento. Chiudi questa finestra e riaprilo dal collegamento sul Desktop o dal menu Start.</p></div></body></html>";
        pagina.CoreWebView2.NavigateToString(html);
    }

    // Dove e quanto grande era la finestra l'ultima volta: «x y larghezza altezza grande» in finestra.txt, nella cartella
    // dell'assistente. Si usa solo se cade su uno schermo che c'è ancora.
    string FilePosto()
    {
        return Path.Combine(casa, "finestra.txt");
    }

    void RiprendiPosto()
    {
        try
        {
            string[] v = File.ReadAllText(FilePosto()).Trim().Split(' ');
            if (v.Length != 5) return;
            Rectangle r = new Rectangle(int.Parse(v[0]), int.Parse(v[1]), int.Parse(v[2]), int.Parse(v[3]));
            if (r.Width < MinimumSize.Width || r.Height < MinimumSize.Height) return;
            foreach (Screen s in Screen.AllScreens)
            {
                Rectangle comune = Rectangle.Intersect(s.WorkingArea, r);
                if (comune.Width < 200 || comune.Height < 150) continue;
                StartPosition = FormStartPosition.Manual;
                Bounds = r;
                if (v[4] == "1") WindowState = FormWindowState.Maximized;
                return;
            }
        }
        catch (Exception)
        {
            // niente posto salvato, o rovinato: la misura di base
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        try
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            File.WriteAllText(FilePosto(), r.X + " " + r.Y + " " + r.Width + " " + r.Height + " " + (WindowState == FormWindowState.Maximized ? "1" : "0"));
        }
        catch (Exception)
        {
            // non si salva: la prossima volta la misura di base
        }
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        finita = true;
        guardaIcona.EnableRaisingEvents = false;
        guardaIcona.Dispose();
        base.OnFormClosed(e);
        Finestra.Libera(maniglia);
        maniglia = IntPtr.Zero;
    }
}
