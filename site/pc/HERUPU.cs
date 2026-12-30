// HERUPU para Windows: ícone perto do relógio, janelas de permissão e as "mãos" (mouse e teclado).
// Compilado no próprio PC pelo instalador, com o compilador que já vem no Windows (C# 5).
// Conversa com herupu-pc.js por linhas JSON. As regras do que pode ou não ficam no herupu-pc.js;
// aqui ficam as travas que não dependem de ninguém: janelas protegidas, campo de senha, Esc ou mouse para parar.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

static class Win {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint c);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(PONTO p);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RET r);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out PONTO p);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] i, int t);
    public delegate bool Enumerar(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(Enumerar f, IntPtr l);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int t);
    public delegate IntPtr Gancho(int c, IntPtr w, IntPtr l);
    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetWindowsHookEx(int id, Gancho f, IntPtr m, uint t);
    [DllImport("user32.dll")] public static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr h, int c, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandle(string n);
    [StructLayout(LayoutKind.Sequential)] public struct PONTO { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RET { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSE { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] public struct TECLA { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] public struct UNIAO { [FieldOffset(0)] public MOUSE m; [FieldOffset(0)] public TECLA k; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint tipo; public UNIAO u; }

    public static string Titulo(IntPtr h) { var s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
    public static string Classe(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
    public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
    public static string Processo(IntPtr h) { try { return Process.GetProcessById((int)Pid(h)).ProcessName.ToLowerInvariant(); } catch { return ""; } }
    static void Enviar(params INPUT[] i) {
        if (SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(INPUT))) != i.Length) throw new Exception("O Windows não deixou usar o mouse ou o teclado nesta janela.");
    }
    static INPUT Tec(ushort vk, ushort scan, uint f) { var i = new INPUT(); i.tipo = 1; i.u.k.vk = vk; i.u.k.scan = scan; i.u.k.flags = f; return i; }
    static INPUT Mou(uint f, int d) { var i = new INPUT(); i.tipo = 0; i.u.m.flags = f; i.u.m.data = unchecked((uint)d); return i; }
    static bool Estendida(ushort v) { return v >= 0x21 && v <= 0x2E; }
    public static void Teclas(List<ushort> vs) {
        var l = new List<INPUT>();
        foreach (var v in vs) l.Add(Tec(v, 0, Estendida(v) ? 1u : 0u));
        for (int i = vs.Count - 1; i >= 0; i--) l.Add(Tec(vs[i], 0, Estendida(vs[i]) ? 3u : 2u));
        Enviar(l.ToArray());
    }
    public static void Letra(char c) { Enviar(Tec(0, c, 4), Tec(0, c, 6)); }
    public static void Clique() { Enviar(Mou(2, 0), Mou(4, 0)); }
    public static void Roda(int n) { Enviar(Mou(0x800, n * 120)); }
    public static void Mover(int x, int y) {
        PONTO p; GetCursorPos(out p);
        for (int i = 1; i <= 14; i++) { double t = i / 14.0; t = t * t * (3 - 2 * t); SetCursorPos((int)(p.X + (x - p.X) * t), (int)(p.Y + (y - p.Y) * t)); Thread.Sleep(12); }
    }
}

class Piloto {
    class Item { public AutomationElement el; public string nome; public string tipo; public IntPtr janela; }
    // terminais, registro, segurança e cofres de senha: nunca
    static readonly Regex PROCESSOS = new Regex(@"^(cmd|powershell.*|pwsh|windowsterminal|wt|conhost|openconsole|wsl|bash|mintty|putty|termius|regedit|mmc|taskmgr|consent|logonui|credentialuibroker|sechealthui|secpol|1password|bitwarden|keepass.*|herupu)$");
    static readonly Regex TITULOS = new Regex(@"(prompt de comando|powershell|editor do registro|gerenciador de (senhas|credenciais)|password manager|passwords|\.herupu-pc|herupu pede permiss|internet banking|banco do brasil|bradesco|\bita[uú]\b|nubank|santander|caixa econ|internet banking caixa|\bsicoob\b|\bsicredi\b|banco inter|mercado pago|picpay|pagseguro|pagbank|paypal|\bbinance\b)", RegexOptions.IgnoreCase);
    readonly List<Item> itens = new List<Item>();
    readonly List<IntPtr> janelas = new List<IntPtr>();
    IntPtr vista;
    public static bool Protegida(IntPtr h) {
        if (h == IntPtr.Zero) return false;
        string p = Win.Processo(h), t = Win.Titulo(h);
        return p == "" || PROCESSOS.IsMatch(p) || TITULOS.IsMatch(t) || (p == "explorer" && Win.Classe(h) == "#32770" && Regex.IsMatch(t, "^(Executar|Run)$"));
    }
    static string Curto(string s, int n) { s = Regex.Replace(s ?? "", @"\s+", " ").Trim(); return s.Length > n ? s.Substring(0, n) + "…" : s; }
    static readonly Dictionary<int, string> TIPOS = new Dictionary<int, string> {
        { ControlType.Button.Id, "botão" }, { ControlType.Edit.Id, "campo" }, { ControlType.Document.Id, "documento" }, { ControlType.ComboBox.Id, "seleção" }, { ControlType.Hyperlink.Id, "link" },
        { ControlType.ListItem.Id, "item" }, { ControlType.MenuItem.Id, "menu" }, { ControlType.CheckBox.Id, "caixa" }, { ControlType.RadioButton.Id, "opção" }, { ControlType.TabItem.Id, "aba" },
        { ControlType.TreeItem.Id, "pasta" }, { ControlType.SplitButton.Id, "botão" }, { ControlType.DataItem.Id, "linha" }, { ControlType.Slider.Id, "controle" }, { ControlType.Spinner.Id, "número" } };

    public Dictionary<string, object> Ver() {
        var r = new Dictionary<string, object>();
        itens.Clear(); janelas.Clear();
        IntPtr h = vista = Win.GetForegroundWindow();
        var js = new List<object>();
        Win.EnumWindows(delegate(IntPtr w, IntPtr l) {
            int oculta; string t = Win.Titulo(w);
            if (!Win.IsWindowVisible(w) || t == "" || t == "Program Manager" || Win.GetWindow(w, 4) != IntPtr.Zero) return true;
            if (Win.DwmGetWindowAttribute(w, 14, out oculta, 4) == 0 && oculta != 0) return true;
            if (Protegida(w)) return true;
            janelas.Add(w); js.Add(Curto(t, 80)); return janelas.Count < 25;
        }, IntPtr.Zero);
        r["janelas"] = js;
        if (h == IntPtr.Zero) { r["janela"] = ""; return r; }
        if (Protegida(h)) { r["janela"] = "(janela protegida: não posso ver nem mexer)"; r["protegida"] = true; return r; }
        r["janela"] = Curto(Win.Titulo(h), 160); r["programa"] = Win.Processo(h);
        var alvos = new List<IntPtr>(); alvos.Add(h);
        uint pid = Win.Pid(h);
        Win.EnumWindows(delegate(IntPtr w, IntPtr l) { // menus e caixinhas abertas pelo mesmo programa
            if (w != h && Win.IsWindowVisible(w) && Win.Pid(w) == pid && (Win.Classe(w) == "#32768" || Win.GetWindow(w, 4) == h)) alvos.Insert(0, w);
            return alvos.Count < 5;
        }, IntPtr.Zero);
        var lista = new List<object>(); var textos = new List<string>();
        for (int volta = 0; volta < 2; volta++) {
            foreach (var a in alvos) Ler(a, lista, textos);
            if (lista.Count > 6) break; // navegador liga a leitura da página só depois do primeiro pedido
            if (volta == 0) { Thread.Sleep(900); itens.Clear(); lista.Clear(); textos.Clear(); }
        }
        r["itens"] = lista; r["textos"] = textos;
        return r;
    }
    void Ler(IntPtr h, List<object> lista, List<string> textos) {
        var cr = new CacheRequest();
        foreach (var p in new AutomationProperty[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty,
            AutomationElement.IsEnabledProperty, AutomationElement.HasKeyboardFocusProperty, AutomationElement.HelpTextProperty, ValuePattern.ValueProperty }) cr.Add(p);
        var filtro = new AndCondition(Automation.ControlViewCondition, new PropertyCondition(AutomationElement.IsOffscreenProperty, false));
        cr.TreeFilter = Automation.ControlViewCondition;
        AutomationElementCollection todos = null; Exception erro = null;
        var fio = new Thread(delegate() { try { using (cr.Activate()) todos = AutomationElement.FromHandle(h).FindAll(TreeScope.Descendants, filtro); } catch (Exception e) { erro = e; } });
        fio.IsBackground = true; fio.SetApartmentState(ApartmentState.MTA); fio.Start();
        if (!fio.Join(12000)) throw new Exception("A janela demorou demais para responder.");
        if (erro != null) throw new Exception("Não consegui ler esta janela.");
        var vistos = new HashSet<string>();
        foreach (AutomationElement e in todos) {
            var c = e.Cached; var q = c.BoundingRectangle; string nome = Curto(c.Name, 90), tipo;
            if (q.IsEmpty || q.Width < 3 || q.Height < 3) continue;
            if (TIPOS.TryGetValue(c.ControlType.Id, out tipo)) {
                if (!c.IsEnabled || itens.Count >= 140) continue;
                if (nome == "") nome = Curto(c.HelpText, 90);
                bool escreve = tipo == "campo" || tipo == "documento" || tipo == "seleção";
                if (nome == "" && !escreve) continue;
                string valor = "";
                if (escreve && !c.IsPassword) { var v = e.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string; valor = Curto(v, 300); }
                var it = new Item(); it.el = e; it.nome = c.Name; it.tipo = tipo; it.janela = h; itens.Add(it);
                var d = new Dictionary<string, object>(); d["n"] = itens.Count; d["tipo"] = tipo; d["nome"] = nome;
                if (valor != "") d["valor"] = valor;
                if (c.IsPassword) d["senha"] = true;
                if (c.HasKeyboardFocus) d["foco"] = true;
                lista.Add(d); vistos.Add(nome);
            } else if (c.ControlType == ControlType.Text && textos.Count < 90) {
                string t = Curto(c.Name, 220);
                if (t.Length > 1 && vistos.Add(t)) textos.Add(t);
            }
        }
    }
    void Conferir() {
        IntPtr h = Win.GetForegroundWindow();
        if (Protegida(h)) throw new Exception("Esta janela é protegida: não mexo em terminal, senha ou banco.");
        if (h != vista && Win.Pid(h) != Win.Pid(vista)) throw new Exception("A janela da frente mudou. Olhe a tela de novo.");
    }
    Item Pegar(int n) { if (n < 1 || n > itens.Count) throw new Exception("O item " + n + " não existe na última leitura da tela."); return itens[n - 1]; }
    public void Clicar(int n, bool duplo) {
        Conferir(); var it = Pegar(n); System.Windows.Rect q; string nome;
        try { q = it.el.Current.BoundingRectangle; nome = it.el.Current.Name; } catch { throw new Exception("O item " + n + " sumiu. Olhe a tela de novo."); }
        if (q.IsEmpty || nome != it.nome) throw new Exception("O item " + n + " mudou. Olhe a tela de novo.");
        var p = new Win.PONTO(); p.X = (int)(q.X + q.Width / 2); p.Y = (int)(q.Y + q.Height / 2);
        IntPtr dono = Win.GetAncestor(Win.WindowFromPoint(p), 2);
        if (dono != Win.GetAncestor(it.janela, 2) && Win.Pid(dono) != Win.Pid(it.janela) && Win.Processo(dono) != "applicationframehost") throw new Exception("O item " + n + " está atrás de outra janela.");
        Win.Mover(p.X, p.Y); Program.Parou(); Win.Clique(); if (duplo) { Thread.Sleep(90); Win.Clique(); }
    }
    static bool CampoFocado() {
        AutomationElement f; try { f = AutomationElement.FocusedElement; } catch { return false; }
        if (f == null) return false;
        if (f.Current.IsPassword) throw new Exception("Campo de senha: quem digita é você.");
        var t = f.Current.ControlType; object v;
        if (t == ControlType.Edit || t == ControlType.Document || t == ControlType.ComboBox) return true;
        return f.TryGetCurrentPattern(ValuePattern.Pattern, out v) && !((ValuePattern)v).Current.IsReadOnly;
    }
    public void Digitar(int n, string texto, bool limpar) {
        if (n > 0) { Clicar(n, false); Thread.Sleep(250); }
        Conferir();
        if (!CampoFocado()) throw new Exception("O cursor não está em um campo de texto.");
        if (limpar) { Win.Teclas(new List<ushort> { 0x11, 0x41 }); Thread.Sleep(60); }
        foreach (char c in texto.Replace("\r", "")) {
            Program.Parou();
            if (Win.GetForegroundWindow() != vista && Win.Pid(Win.GetForegroundWindow()) != Win.Pid(vista)) throw new Exception("A janela mudou enquanto eu digitava. Parei.");
            if (c == '\n') Win.Teclas(new List<ushort> { 0x10, 0x0D }); else Win.Letra(c); // quebra de linha sem enviar
            Thread.Sleep(8);
        }
    }
    static readonly Dictionary<string, ushort> NOMES = new Dictionary<string, ushort> { { "ctrl", 0x11 }, { "shift", 0x10 }, { "alt", 0x12 }, { "enter", 0x0D }, { "tab", 9 }, { "esc", 0x1B }, { "espaco", 0x20 }, { "backspace", 8 }, { "delete", 0x2E },
        { "cima", 0x26 }, { "baixo", 0x28 }, { "esquerda", 0x25 }, { "direita", 0x27 }, { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 }, { "f2", 0x71 }, { "f5", 0x74 }, { "f11", 0x7A } };
    public void Tecla(string combinacao) {
        Conferir(); var l = new List<ushort>();
        foreach (var p in combinacao.Split('+')) {
            ushort v;
            if (NOMES.TryGetValue(p, out v)) l.Add(v);
            else if (p.Length == 1 && ((p[0] >= 'a' && p[0] <= 'z') || (p[0] >= '0' && p[0] <= '9'))) l.Add((ushort)char.ToUpperInvariant(p[0]));
            else throw new Exception("Tecla desconhecida: " + p);
        }
        Program.Parou(); Win.Teclas(l);
    }
    public void Rolar(int n) {
        Conferir(); Win.RET r; Win.GetWindowRect(vista, out r); Win.Mover((r.L + r.R) / 2, (r.T + r.B) / 2); Program.Parou();
        n = Math.Max(-15, Math.Min(15, n)); for (int i = 0; i < Math.Abs(n); i++) { Win.Roda(-Math.Sign(n)); Thread.Sleep(40); }
    }
    public void Janela(int n) {
        if (n < 1 || n > janelas.Count) throw new Exception("Essa janela não existe na última leitura.");
        IntPtr h = janelas[n - 1]; if (Protegida(h)) throw new Exception("Janela protegida.");
        if (Win.IsIconic(h)) Win.ShowWindow(h, 9);
        Win.Teclas(new List<ushort> { 0x12 }); Win.SetForegroundWindow(h); Thread.Sleep(400); vista = h;
        if (Win.GetForegroundWindow() != h) throw new Exception("Não consegui trazer essa janela para a frente.");
    }
}

class Faixa : Form { // aviso no alto da tela enquanto o HERUPU usa o mouse
    readonly Label l = new Label();
    public Faixa() {
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; BackColor = Color.FromArgb(4, 16, 38); Opacity = 0.93; Size = new Size(640, 46);
        l.Dock = DockStyle.Fill; l.ForeColor = Color.FromArgb(57, 255, 136); l.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold); l.TextAlign = ContentAlignment.MiddleCenter; Controls.Add(l);
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x08000000 | 0x80 | 0x20 | 0x8; return c; } }
    public void Mostrar(string t) {
        l.Text = "HERUPU usando o computador · Esc ou mexa o mouse para parar" + (t == "" ? "" : "\n" + (t.Length > 80 ? t.Substring(0, 80) + "…" : t));
        var a = Screen.PrimaryScreen.WorkingArea; Location = new Point(a.Left + (a.Width - Width) / 2, a.Top + 6); if (!Visible) Show();
    }
}

class Pergunta : Form { // Sim/Não com tempo; fechar ou esperar demais = Não
    public Pergunta(string texto, string sim, string nao, int segundos, TextBox caixa) {
        Text = "HERUPU pede permissão"; TopMost = true; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Font = new Font("Segoe UI", 11f); Padding = new Padding(16);
        var p = new FlowLayoutPanel(); p.FlowDirection = FlowDirection.TopDown; p.AutoSize = true; p.AutoSizeMode = AutoSizeMode.GrowAndShrink; p.WrapContents = false;
        var l = new Label(); l.Text = texto; l.AutoSize = true; l.MaximumSize = new Size(560, 0); l.Margin = new Padding(4, 4, 4, 14); l.UseMnemonic = false; p.Controls.Add(l);
        if (caixa != null) { caixa.Width = 260; caixa.CharacterCasing = CharacterCasing.Upper; caixa.Font = new Font("Consolas", 16f); p.Controls.Add(caixa); }
        var b = new FlowLayoutPanel(); b.AutoSize = true; b.Margin = new Padding(0, 14, 0, 0);
        var s = new Button(); s.Text = sim; s.AutoSize = true; s.Padding = new Padding(14, 4, 14, 4); s.DialogResult = DialogResult.Yes; s.Enabled = caixa != null;
        var n = new Button(); n.Text = nao; n.AutoSize = true; n.Padding = new Padding(14, 4, 14, 4); n.DialogResult = DialogResult.No;
        b.Controls.Add(s); b.Controls.Add(n); p.Controls.Add(b); Controls.Add(p); CancelButton = n; if (caixa != null) AcceptButton = s;
        var t = new System.Windows.Forms.Timer(); t.Interval = 700; int passou = 0;
        t.Tick += delegate { s.Enabled = true; passou += 700; if (passou > segundos * 1000) { DialogResult = DialogResult.No; Close(); } }; // o Sim demora um instante: evita aceitar sem querer
        Shown += delegate { t.Start(); Activate(); if (caixa != null) caixa.Focus(); else n.Focus(); }; FormClosed += delegate { t.Dispose(); };
    }
}

// A janela do HERUPU: a mesma tela do servidor, em programa próprio. Só o endereço do HERUPU roda aqui dentro;
// qualquer outro site abre no navegador do Windows.
class Tela : Form {
    public const string SITE = "https://ia.herupusistemas.com.br";
    public WebView2 web; public bool Sair; bool avisou; FormWindowState antes = FormWindowState.Normal;
    public event Action<Dictionary<string, object>> Mensagem;
    public Tela() {
        Text = "HERUPU"; BackColor = Color.FromArgb(3, 10, 20); StartPosition = FormStartPosition.CenterScreen; MinimumSize = new Size(420, 560);
        var a = Screen.PrimaryScreen.WorkingArea; Size = new Size(Math.Min(1180, a.Width - 60), Math.Min(820, a.Height - 40)); Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormClosing += delegate(object o, FormClosingEventArgs e) { // o X só esconde: ele continua ouvindo na esfera flutuante
            if (Sair || e.CloseReason != CloseReason.UserClosing) return;
            e.Cancel = true; Hide(); if (!avisou) { avisou = true; Program.Balao("Continuo aqui, ouvindo. Para desligar de vez: ícone perto do relógio, Sair."); }
        };
    }
    static bool Nosso(string u) { Uri x; return Uri.TryCreate(u, UriKind.Absolute, out x) && x.Scheme == "https" && x.Host == new Uri(SITE).Host; }
    public static void Fora(string u) { Uri x; if (Uri.TryCreate(u, UriKind.Absolute, out x) && (x.Scheme == "https" || x.Scheme == "http")) try { Process.Start(x.AbsoluteUri); } catch { } }
    public async Task Iniciar() {
        web = new WebView2(); web.Dock = DockStyle.Fill; web.DefaultBackgroundColor = BackColor; Controls.Add(web);
        var op = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
        var amb = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "navegador"), op);
        await web.EnsureCoreWebView2Async(amb);
        var c = web.CoreWebView2; c.Settings.AreDevToolsEnabled = false; c.Settings.IsStatusBarEnabled = false; c.Settings.IsPasswordAutosaveEnabled = false;
        c.PermissionRequested += delegate(object o, CoreWebView2PermissionRequestedEventArgs e) {
            bool ok = Nosso(e.Uri) && (e.PermissionKind == CoreWebView2PermissionKind.Microphone || e.PermissionKind == CoreWebView2PermissionKind.Camera || e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead);
            e.State = ok ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        };
        c.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; Fora(e.Uri); };
        c.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e) { if (!Nosso(e.Uri) && e.Uri != "about:blank") { e.Cancel = true; Fora(e.Uri); } };
        c.NavigationCompleted += delegate(object o, CoreWebView2NavigationCompletedEventArgs e) { if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) { Program.Registrar("Página não abriu: " + e.WebErrorStatus); Depois(15000, delegate { c.Navigate(SITE + "/"); }); } }; // sem internet: tenta de novo
        c.ProcessFailed += delegate(object o, CoreWebView2ProcessFailedEventArgs e) { Program.Registrar("A tela falhou: " + e.ProcessFailedKind); if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Depois(1500, delegate { c.Reload(); }); };
        c.WebMessageReceived += delegate(object o, CoreWebView2WebMessageReceivedEventArgs e) {
            if (!Nosso(e.Source)) return;
            try { var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(e.TryGetWebMessageAsString()); if (d != null && Mensagem != null) Mensagem(d); } catch { }
        };
        c.Navigate(SITE + "/");
    }
    static void Depois(int ms, Action f) { var t = new System.Windows.Forms.Timer(); t.Interval = ms; t.Tick += delegate { t.Dispose(); try { f(); } catch { } }; t.Start(); }
    public void Dizer(string m) { try { if (web != null && web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsString(m); } catch { } }
    protected override void OnResize(EventArgs e) { base.OnResize(e); if (WindowState != FormWindowState.Minimized) antes = WindowState; }
    public void Trazer() { if (!Visible) Show(); if (WindowState == FormWindowState.Minimized) WindowState = antes; Activate(); }
}

class Esfera : Form { // a juba, pequena, por cima dos outros programas: um toque conversa, dois abrem, arrastar muda de lugar
    string estado = "parado"; double fase; readonly System.Windows.Forms.Timer relogio = new System.Windows.Forms.Timer(); Point pegou; bool arrastou;
    public event Action Tocar; public event Action Abrir;
    readonly System.Windows.Forms.Timer umToque = new System.Windows.Forms.Timer();
    public Esfera() {
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; Size = new Size(104, 104); BackColor = Color.FromArgb(3, 14, 30); DoubleBuffered = true; Cursor = Cursors.Hand; Text = "HERUPU esfera";
        var r = new System.Drawing.Drawing2D.GraphicsPath(); r.AddEllipse(0, 0, 103, 103); Region = new Region(r);
        var a = Screen.PrimaryScreen.WorkingArea; Location = new Point(a.Right - 124, a.Bottom - 124);
        relogio.Interval = 60; relogio.Tick += delegate { fase += estado == "pensando" ? 0.35 : 0.14; Invalidate(); };
        umToque.Interval = SystemInformation.DoubleClickTime; umToque.Tick += delegate { umToque.Stop(); if (Tocar != null) Tocar(); };
        MouseDown += delegate(object o, MouseEventArgs e) { pegou = e.Location; arrastou = false; };
        MouseMove += delegate(object o, MouseEventArgs e) { if (e.Button == MouseButtons.Left && (arrastou || Math.Abs(e.X - pegou.X) + Math.Abs(e.Y - pegou.Y) > 6)) { arrastou = true; Location = new Point(Left + e.X - pegou.X, Top + e.Y - pegou.Y); } };
        MouseClick += delegate(object o, MouseEventArgs e) { if (!arrastou && e.Button == MouseButtons.Left) umToque.Start(); };
        MouseDoubleClick += delegate { umToque.Stop(); if (Abrir != null) Abrir(); };
        VisibleChanged += delegate { relogio.Enabled = Visible; };
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x08000000 | 0x80; return c; } }
    public void Estado(string e) { estado = e; Invalidate(); }
    protected override void OnPaint(PaintEventArgs e) {
        var g = e.Graphics; g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; float c = 52; bool vivo = estado != "parado", forte = estado == "ouvindo" || estado == "falando";
        for (int i = 0; i < 54; i++) {
            double a = i * Math.PI * 2 / 54, onda = Math.Sin(fase * 2 + i * 1.7) * (forte ? 6 : 2), f = 33 + (i * 37 % 11) + (forte ? 4 : 0) + onda;
            using (var p = new Pen(vivo ? (i % 3 == 0 ? Color.FromArgb(220, 60, 140, 255) : Color.FromArgb(220, 57, 255, 136)) : Color.FromArgb(120, 110, 130, 150), 1.4f))
                g.DrawLine(p, c + (float)Math.Cos(a) * 21, c + (float)Math.Sin(a) * 21, c + (float)Math.Cos(a + 0.12) * (float)f, c + (float)Math.Sin(a + 0.12) * (float)f);
        }
        using (var b = new SolidBrush(vivo ? Color.FromArgb(31, 95, 214) : Color.FromArgb(50, 60, 75))) g.FillEllipse(b, c - 18, c - 18, 36, 36);
        using (var b = new SolidBrush(Color.FromArgb(estado == "ouvindo" ? 255 : 120, 125, 255, 180))) g.FillEllipse(b, c - 7, c - 7, 14, 14);
    }
}

static class Program {
    static readonly string PASTA = AppDomain.CurrentDomain.BaseDirectory;
    static Process node; static NotifyIcon icone; static Faixa faixa; static Control ui; static bool saindo; static Tela tela; static Esfera esfera; static volatile bool semTela, pedindoCodigo;
    static readonly System.Collections.Concurrent.BlockingCollection<string> codigos = new System.Collections.Concurrent.BlockingCollection<string>();
    public static void Balao(string t) { try { icone.ShowBalloonTip(5000, "HERUPU", t, ToolTipIcon.Info); } catch { } }
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static readonly Piloto piloto = new Piloto();
    static volatile bool parado, ativo, perguntando; static double andou;
    static IntPtr gTecla, gMouse; static Win.Gancho fTecla, fMouse;
    static MenuItem mEstado, mTotal; static readonly object escrita = new object();

    public static void Parou() { if (parado) throw new OperationCanceledException("Você parou o HERUPU."); }
    public static void Registrar(string t) {
        try { string a = Path.Combine(PASTA, "registro.txt"); if (File.Exists(a) && new FileInfo(a).Length > 400000) File.Delete(a); lock (json) File.AppendAllText(a, DateTime.Now.ToString("dd/MM HH:mm:ss ") + t + "\r\n", Encoding.UTF8); } catch { }
    }
    // Só durante um trabalho: percebe o Esc e o SEU mouse. Nenhuma tecla é guardada.
    static void Ganchos(bool ligar) {
        if (gTecla != IntPtr.Zero) { Win.UnhookWindowsHookEx(gTecla); gTecla = IntPtr.Zero; }
        if (gMouse != IntPtr.Zero) { Win.UnhookWindowsHookEx(gMouse); gMouse = IntPtr.Zero; }
        if (!ligar) return;
        andou = 0; IntPtr m = Win.GetModuleHandle(null);
        fTecla = delegate(int c, IntPtr w, IntPtr l) {
            if (c >= 0 && !perguntando && Marshal.ReadInt32(l) == 0x1B && (Marshal.ReadInt32(l, 8) & 0x10) == 0) parado = true;
            return Win.CallNextHookEx(IntPtr.Zero, c, w, l);
        };
        fMouse = delegate(int c, IntPtr w, IntPtr l) {
            if (c >= 0 && !perguntando && (int)w == 0x200) {
                bool nosso = (Marshal.ReadInt32(l, 12) & 1) != 0; int x = Marshal.ReadInt32(l), y = Marshal.ReadInt32(l, 4);
                if (!nosso) { Win.PONTO p; Win.GetCursorPos(out p); andou += Math.Min(60, Math.Abs(x - p.X) + Math.Abs(y - p.Y)); if (andou > 160) parado = true; }
            }
            return Win.CallNextHookEx(IntPtr.Zero, c, w, l);
        };
        gTecla = Win.SetWindowsHookEx(13, fTecla, m, 0); gMouse = Win.SetWindowsHookEx(14, fMouse, m, 0);
        if (gTecla == IntPtr.Zero || gMouse == IntPtr.Zero) { Ganchos(false); throw new Exception("Não consegui ligar o botão de parar. Por segurança, não vou mexer."); }
    }
    static void Encerrar() { ativo = false; Ganchos(false); faixa.Hide(); Flutuar(); }
    // a esfera aparece quando a janela não está na tela, e some enquanto ele usa o mouse
    static void Flutuar() { if (esfera == null) return; bool sim = !ativo && !saindo && !semTela && tela != null && (!tela.Visible || tela.WindowState == FormWindowState.Minimized); if (sim != esfera.Visible) { if (sim) esfera.Show(); else esfera.Hide(); } }
    static string PedirCodigo(string texto) { // com a janela: a própria tela, já com a senha, gera o código sozinha
        string c; if (!semTela) { while (codigos.TryTake(out c)) { } pedindoCodigo = true; ui.BeginInvoke(new Action(delegate { mEstado.Text = "Entre com a senha na janela"; if (tela != null) tela.Dizer("codigo"); })); }
        while (!semTela && !saindo) if (codigos.TryTake(out c, 1000)) { pedindoCodigo = false; Thread.Sleep(500); return c; }
        return NaTela<string>(delegate { var t = new TextBox(); using (var p = new Pergunta(texto, "Ligar", "Cancelar", 900, t)) return p.ShowDialog() == DialogResult.Yes ? t.Text : ""; });
    }
    static T NaTela<T>(Func<T> f) { return (T)ui.Invoke(f); }
    static string S(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; }
    static int I(Dictionary<string, object> d, string k) { int n; return int.TryParse(S(d, k), out n) ? n : 0; }
    static bool B(Dictionary<string, object> d, string k) { return S(d, k).ToLowerInvariant() == "true"; }

    static bool Confirmar(string texto, string sim, string nao, int seg) {
        IntPtr antes = Win.GetForegroundWindow(); perguntando = true;
        try { return NaTela<bool>(delegate { using (var p = new Pergunta(texto, sim, nao, seg, null)) return p.ShowDialog() == DialogResult.Yes; }); }
        finally { Thread.Sleep(250); Win.SetForegroundWindow(antes); Thread.Sleep(250); andou = 0; perguntando = false; }
    }
    static object Cumprir(Dictionary<string, object> d) {
        switch (S(d, "op")) {
            case "confirmar": return Confirmar(S(d, "texto"), S(d, "sim") == "" ? "Sim" : S(d, "sim"), S(d, "nao") == "" ? "Não" : S(d, "nao"), 90);
            case "codigo": return PedirCodigo(S(d, "texto"));
            case "estado": NaTela<bool>(delegate { string t = S(d, "texto"); mEstado.Text = t; if (d.ContainsKey("total")) mTotal.Checked = B(d, "total"); icone.Text = "HERUPU: " + (t.Length > 50 ? t.Substring(0, 50) : t); if (B(d, "balao")) icone.ShowBalloonTip(4000, "HERUPU", t, ToolTipIcon.Info); return true; }); return true;
            case "iniciar": parado = false; NaTela<bool>(delegate { Ganchos(true); ativo = true; if (tela != null && tela.Visible) tela.WindowState = FormWindowState.Minimized; Flutuar(); faixa.Mostrar(S(d, "texto")); return true; }); Thread.Sleep(350); return true;
            case "fim": NaTela<bool>(delegate { Encerrar(); return true; }); return true;
        }
        if (!ativo) throw new Exception("O trabalho não foi iniciado."); Parou();
        switch (S(d, "op")) {
            case "ver": return piloto.Ver();
            case "clicar": piloto.Clicar(I(d, "n"), B(d, "duplo")); break;
            case "digitar": piloto.Digitar(I(d, "n"), S(d, "texto"), B(d, "limpar")); break;
            case "tecla": piloto.Tecla(S(d, "teclas")); break;
            case "rolar": piloto.Rolar(I(d, "quanto")); break;
            case "janela": piloto.Janela(I(d, "n")); break;
            default: throw new Exception("Ordem desconhecida.");
        }
        return true;
    }
    static void Mandar(byte[] b) { lock (escrita) { node.StandardInput.BaseStream.Write(b, 0, b.Length); node.StandardInput.BaseStream.Flush(); } }
    static void Ouvir() { // ordens do herupu-pc.js, uma por vez
        string linha;
        while ((linha = node.StandardOutput.ReadLine()) != null) {
            if (!linha.StartsWith("{")) { Registrar(linha); continue; }
            var r = new Dictionary<string, object>();
            try { var d = json.Deserialize<Dictionary<string, object>>(linha); r["id"] = S(d, "id"); r["valor"] = Cumprir(d); }
            catch (OperationCanceledException e) { r["erro"] = e.Message; r["parou"] = true; }
            catch (Exception e) { r["erro"] = (e is System.Reflection.TargetInvocationException && e.InnerException != null ? e.InnerException : e).Message; }
            byte[] b = Encoding.UTF8.GetBytes(json.Serialize(r) + "\n");
            try { Mandar(b); } catch { break; }
        }
        if (saindo) return;
        Registrar("O herupu-pc.js fechou. Abrindo de novo em 10 segundos.");
        try { NaTela<bool>(delegate { Encerrar(); mEstado.Text = "Reiniciando..."; return true; }); } catch { return; }
        Thread.Sleep(10000); if (!saindo) Abrir();
    }
    static void Abrir() {
        string exe = Path.Combine(Environment.GetEnvironmentVariable("ProgramW6432") ?? "", "nodejs", "node.exe");
        var i = new ProcessStartInfo(File.Exists(exe) ? exe : "node", "\"" + Path.Combine(PASTA, "herupu-pc.js") + "\"");
        i.WorkingDirectory = PASTA; i.UseShellExecute = false; i.CreateNoWindow = true; i.RedirectStandardInput = i.RedirectStandardOutput = i.RedirectStandardError = true;
        i.StandardOutputEncoding = i.StandardErrorEncoding = Encoding.UTF8; i.EnvironmentVariables["HERUPU_JANELA"] = "1";
        try {
            node = Process.Start(i); node.ErrorDataReceived += delegate(object o, DataReceivedEventArgs e) { if (e.Data != null) Registrar(e.Data); }; node.BeginErrorReadLine();
            var t = new Thread(Ouvir); t.IsBackground = true; t.SetApartmentState(ApartmentState.MTA); t.Start();
        } catch (Exception e) { Registrar(e.Message); MessageBox.Show("Não consegui abrir o Node.js. Instale pelo site nodejs.org e abra o HERUPU de novo.", "HERUPU"); }
    }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static async void AbrirTela(bool escondida) {
        try {
            tela = new Tela(); esfera = new Esfera(); IntPtr h = esfera.Handle;
            tela.Mensagem += delegate(Dictionary<string, object> d) {
                if (S(d, "estado") != "") esfera.Estado(S(d, "estado"));
                if (S(d, "abrir") != "") Tela.Fora(S(d, "abrir"));
                if (S(d, "parear") != "" && pedindoCodigo) codigos.Add(S(d, "parear"));
                if (B(d, "pronto") && pedindoCodigo) tela.Dizer("codigo");
            };
            esfera.Tocar += delegate { tela.Dizer("conversar"); }; esfera.Abrir += delegate { tela.Trazer(); };
            tela.Resize += delegate { Flutuar(); }; tela.VisibleChanged += delegate { Flutuar(); };
            tela.Show(); await tela.Iniciar(); Registrar("Janela aberta.");
            if (escondida) tela.WindowState = FormWindowState.Minimized;
        } catch (Exception e) { SemTela(e); }
    }
    static void SemTela(Exception e) { // sem o componente da Microsoft: usa o Edge em modo de programa
        semTela = true; Registrar("A janela própria não abriu: " + e.Message);
        try { if (tela != null) { tela.Sair = true; tela.Close(); } if (esfera != null) esfera.Hide(); } catch { }
        try { Process.Start("msedge.exe", "--app=https://ia.herupusistemas.com.br/ --autoplay-policy=no-user-gesture-required"); } catch { Process.Start("https://ia.herupusistemas.com.br/"); }
    }
    static void MostrarTela() { if (tela != null && !semTela) tela.Trazer(); else Process.Start("https://ia.herupusistemas.com.br/"); }
    static void Sair() { saindo = true; try { if (tela != null) { tela.Sair = true; tela.Close(); } if (esfera != null) esfera.Close(); } catch { } try { Ganchos(false); icone.Visible = false; } catch { } try { if (node != null && !node.HasExited) node.Kill(); } catch { } Application.Exit(); }

    [STAThread] static void Main() {
        bool novo; using (var m = new Mutex(true, "HERUPU-PC-unico", out novo)) {
            var chamar = new EventWaitHandle(false, EventResetMode.AutoReset, "HERUPU-PC-mostrar");
            if (!novo) { chamar.Set(); return; } // já aberto: traz a janela
            Win.SetProcessDPIAware(); Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); json.MaxJsonLength = 40000000;
            ui = new Control(); IntPtr criar = ui.Handle; faixa = new Faixa();
            mEstado = new MenuItem("Ligando..."); mEstado.Enabled = false;
            mTotal = new MenuItem("Acesso total ao computador...", delegate { try { Mandar(Encoding.UTF8.GetBytes("{\"evento\":\"acesso\"}\n")); } catch { } });
            icone = new NotifyIcon(); icone.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); icone.Text = "HERUPU"; icone.Visible = true;
            icone.ContextMenu = new ContextMenu(new MenuItem[] { mEstado, new MenuItem("-"),
                new MenuItem("Parar o trabalho agora", delegate { parado = true; }),
                mTotal,
                new MenuItem("Abrir o HERUPU", delegate { MostrarTela(); }),
                new MenuItem("Ver o registro", delegate { try { Process.Start(Path.Combine(PASTA, "registro.txt")); } catch { } }),
                new MenuItem("Sair (desliga o acesso)", delegate { Sair(); }) });
            icone.DoubleClick += delegate { MostrarTela(); };
            var espera = new Thread(delegate() { while (true) { chamar.WaitOne(); try { ui.BeginInvoke(new Action(MostrarTela)); } catch { } } }); espera.IsBackground = true; espera.Start();
            bool escondida = Array.IndexOf(Environment.GetCommandLineArgs(), "/oculto") > 0;
            Registrar("HERUPU aberto."); try { AbrirTela(escondida); } catch (Exception e) { SemTela(e); } Abrir(); Application.Run();
        }
    }
}
