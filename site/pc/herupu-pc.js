/*
 * HERUPU PC — recebe ordens do HERUPU (servidor) e executa neste Windows.
 *
 * Quem abre a conexão é este PC; nenhuma porta fica aberta. Fechou a janela, desligou.
 * PERMISSÕES em %USERPROFILE%\.herupu-pc\config.json, só editáveis aqui no PC:
 *   "sempre" faz direto | "perguntar" mostra Sim/Não na tela | "nunca" recusa
 * "executar" (rodar comandos) nunca vira "sempre": cada comando aparece inteiro para você aprovar.
 * "piloto" (mouse e teclado): enviar, publicar, comprar, pagar, apagar, instalar e parecidos SEMPRE perguntam na tela do PC,
 *   mesmo com "sempre". Terminal, senha e banco são recusados aqui e no HERUPU.exe.
 * Arquivos só dentro da pasta de projetos (padrão %USERPROFILE%\HERUPU-Projetos).
 *
 * ACESSO TOTAL ("acesso": "total"): só o dono liga, num Sim/Não na tela DESTE PC (menu do ícone do HERUPU). O servidor não consegue ligar.
 *   Vale para todas as pastas, comandos e mouse/teclado, sem perguntar a cada vez.
 *   Continua perguntando: apagar, instalar, baixar por comando, enviar, publicar, comprar, pagar, mexer em proteção, registro, usuários, desligar.
 *   Continua recusado: senhas, chaves, cofres, perfis de navegador e esta configuração.
 *   As listas abaixo pegam o que é comum; não são uma cerca perfeita: um programa criado e rodado aqui pode fazer o que o seu usuário pode.
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");

const DIR = process.env.HERUPU_PC_DIR || path.join(os.homedir(), ".herupu-pc");
const ARQ = path.join(DIR, "config.json");
const PADRAO = {
  servidor: "https://ia.herupusistemas.com.br", token: "", projetos: path.join(os.homedir(), "HERUPU-Projetos"),
  permissoes: { abrir_programa: "sempre", abrir_site: "sempre", volume: "sempre", midia: "sempre", estado: "sempre", bloquear: "sempre", avisar: "sempre",
    escrever_arquivo: "sempre", ler_arquivo: "sempre", listar_arquivos: "sempre", tela: "perguntar", executar: "perguntar", piloto: "perguntar",
    procurar_arquivo: "sempre", mover_arquivo: "sempre", apagar_arquivo: "perguntar" },
};
function lerConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(ARQ, "utf8").replace(/^\uFEFF/, "")); }
  catch (e) { if (e.code !== "ENOENT") throw new Error("O arquivo de configuração está com erro: " + ARQ); }
  return Object.assign({}, PADRAO, c, { permissoes: Object.assign({}, PADRAO.permissoes, c.permissoes) });
}
function salvarConfig(c) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(ARQ, JSON.stringify(c, null, 2), { mode: 0o600 }); }

// PowerShell com script fixo: os dados entram por variável de ambiente, nunca dentro do comando
function ps(script, dados, limite = 30000) {
  return new Promise((ok, falha) => {
    const env = Object.assign({}, process.env);
    Object.entries(dados || {}).forEach(([k, v]) => { env["HP_" + k] = String(v); });
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; " + script],
      { env, timeout: limite, windowsHide: true, maxBuffer: 20 * 1024 * 1024 }, (e, saida, erro) => (e ? falha(new Error(String(erro || e.message).trim().split("\n")[0].slice(0, 300))) : ok(String(saida).trim())));
  });
}
// ---- janela do HERUPU (HERUPU.exe): permissões, aviso na tela, mouse e teclado
const JANELA = process.env.HERUPU_JANELA === "1";
const pedidos = new Map(); let numero = 0;
if (JANELA && require.main === module) {
  console.log = (...a) => console.error(...a); // a saída padrão é só para falar com o HERUPU.exe
  const rl = require("readline").createInterface({ input: process.stdin });
  rl.on("line", (l) => { try { const r = JSON.parse(l); if (r.evento === "acesso") { oferecerTotal(true).catch((e) => console.error(e.message)); return; } const p = pedidos.get(String(r.id)); if (!p) return; pedidos.delete(String(r.id)); if (r.erro) p.falha(Object.assign(new Error(r.erro), { parou: !!r.parou })); else p.ok(r.valor); } catch { /* linha estranha */ } });
  rl.on("close", () => process.exit(0)); // o HERUPU.exe fechou: desliga o acesso
}
let janela = (op, dados) => new Promise((ok, falha) => {
  if (!JANELA) return falha(new Error("Abra pelo ícone do HERUPU na área de trabalho para usar mouse e teclado."));
  const id = String(++numero); pedidos.set(id, { ok, falha });
  process.stdout.write(JSON.stringify(Object.assign({}, dados, { op, id })) + "\n");
});
const sem = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

async function confirmar(texto) {
  if (JANELA) return (await janela("confirmar", { texto }).catch(() => false)) === true;
  const r = await ps("(New-Object -ComObject WScript.Shell).Popup($env:HP_texto, 90, 'HERUPU pede permissao', 4 + 48 + 256 + 4096)", { texto }, 100000).catch(() => "");
  return r === "6"; // só o "Sim"; tempo esgotado ou Não = recusado
}

// caminho dentro da pasta de projetos (recusa .., outro disco e atalhos para fora)
function dentro(projeto, arquivo, raiz) {
  const nome = String(projeto || "").trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,60}$/u.test(nome)) throw new Error("Nome de projeto inválido.");
  fs.mkdirSync(raiz, { recursive: true });
  const base = path.join(fs.realpathSync(raiz), nome), alvo = path.resolve(base, String(arquivo || "."));
  const fora = (p) => p !== base && !p.startsWith(base + path.sep);
  if (fora(alvo) || /[:*?"<>|]/.test(path.relative(base, alvo))) throw new Error("Arquivo fora da pasta do projeto.");
  let existente = alvo;
  while (!fs.existsSync(existente)) existente = path.dirname(existente);
  const real = fs.realpathSync(existente);
  if (existente.startsWith(base) && fora(real)) throw new Error("Arquivo fora da pasta do projeto.");
  return { base, alvo };
}

// ------------------------------------------------------------ acesso total: qualquer pasta
const total = (c) => c.acesso === "total";
const PEDIR_TOTAL = "Isto precisa do acesso total. O Aécio liga no computador: botão direito no ícone do HERUPU, perto do relógio, opção Acesso total.";
const PASTAS = { "area de trabalho": "Desktop", desktop: "Desktop", documentos: "Documents", documents: "Documents", downloads: "Downloads", imagens: "Pictures", pictures: "Pictures", videos: "Videos", musicas: "Music", music: "Music" };
// nunca lê, muda nem usa em comando: segredos e a própria permissão
const COFRE = /(\.herupu-pc|herupu-pc[\\/](herupu-pc\.js|herupu\.(exe|cs)|navegador)|[\\/]\.(ssh|aws|gnupg|azure|kube|docker)([\\/]|$)|(^|[\\/\s"'])[^\\/\s"']*\.env(\.|\b)|cloud-keys|\b(id_rsa|id_ed25519|login data|web data|key4\.db|logins\.json|cookies)\b|[\\/]user data([\\/]|$)|microsoft[\\/](credentials|protect|vault)|system32[\\/]config|\.(kdbx|pfx|p12|pem|ppk|jks|keystore)\b|cmdkey|vaultcmd|mimikatz|procdump|wlan\s+.*key\s*=)/i;
const NOME_SECRETO = /\b(senhas?|passwords?|chaves?|keys?|tokens?|credenciais|credentials?|segredos?|secrets?)\b/;
const SISTEMA_WIN = /^[a-z]:\\(windows|program files|program files \(x86\)|programdata|\$|boot|recovery)|\\start menu\\programs\\startup|\\menu iniciar\\programas\\inicializar/i;
function lugar(a, c, chave = "caminho") { // devolve o caminho completo; sem acesso total só vale a pasta de projetos
  const pedido = String(a[chave] || "").trim();
  if (!pedido && a.projeto) return dentro(a.projeto, a.arquivo, c.projetos).alvo;
  if (!total(c)) throw new Error(PEDIR_TOTAL);
  if (!pedido || pedido.includes("\0") || /^(\\\\|\/\/)/.test(pedido)) throw new Error("Caminho inválido.");
  const [primeira, ...resto] = pedido.replace(/^~[\\/]?/, "").replace(/%userprofile%[\\/]?/i, "").split(/[\\/]/), nossa = PASTAS[sem(primeira)];
  let p = pedido;
  if (nossa) { const casa = path.join(os.homedir(), nossa), nuvem = path.join(os.homedir(), "OneDrive", nossa); p = path.join(fs.existsSync(casa) ? casa : nuvem, ...resto); }
  else if (!path.isAbsolute(p)) p = path.join(os.homedir(), primeira, ...resto);
  p = path.resolve(p);
  let existe = p; while (!fs.existsSync(existe) && path.dirname(existe) !== existe) existe = path.dirname(existe);
  const real = fs.existsSync(existe) ? path.join(fs.realpathSync(existe), path.relative(existe, p)) : p; // atalho não esconde o destino
  if (secreto(real) || secreto(p)) throw new Error("Aí ficam senhas ou chaves: não abro nem mexo.");
  return real;
}
const secreto = (p) => COFRE.test(p) || NOME_SECRETO.test(sem(path.basename(p)).replace(/[_\-.]+/g, " "));
// pergunta que ainda aparece mesmo com o acesso total ("" = faz direto)
const RISCO_CMD = new RegExp([
  "\\b(remove-item|clear-item|clear-content|clear-recyclebin|del|erase|rd|rmdir|rm|ri|unlink|rimraf|sdelete|truncate)\\b", "::delete|\\.delete\\(|\\bdelete\\b|rmsync|unlinksync|rmtree",
  "\\b(format(?!-(table|list|wide|custom|hex))|diskpart|clear-disk|initialize-disk|remove-partition|cipher|vssadmin|wbadmin|bcdedit|bootrec|mkfs)\\b", "robocopy.*\\/(mir|purge|move)",
  "\\breg(\\.exe)?\\s+(add|delete|import|restore)|\\bregedit|(set|new|remove)-item(property)?\\b.*\\bhk|\\bhk(lm|cu|cr|u)[:\\\\]|registry::",
  "\\b(netsh|(new|set|remove|disable)-netfirewall\\w*|(set|add|remove)-mppreference|windefend|mpcmdrun|set-executionpolicy|disable-\\w+|stop-service|set-service|sc(\\.exe)?\\s+(stop|config|delete|create))\\b",
  "\\b(takeown|icacls|cacls|set-acl|net1?(\\.exe)?\\s+(user|localgroup|share|stop)|(new|set|remove|add)-local\\w+|runas|schtasks|\\w+-scheduledtask|wmic)\\b|-verb\\b",
  "\\b(shutdown|restart-computer|stop-computer|logoff|taskkill|stop-process|kill|spps|tskill)\\b",
  "\\b(invoke-expression|iex|invoke-webrequest|iwr|invoke-restmethod|irm|curl|wget|certutil|bitsadmin|start-bitstransfer|mshta|rundll32|regsvr32|cscript|wscript)\\b|-e(nc|ncodedcommand|c)?\\s+[a-z0-9+/=]{20,}|frombase64|download(string|file|data)|net\\.webclient|httpclient",
  "\\b(msiexec|winget|choco|scoop|install|instalar|uninstall|install-\\w+|add-appxpackage|npx|pnpx)\\b|\\b(npm|pnpm|yarn|pip|pip3)\\s+(i|ci|add|publish)\\b",
  "\\b(send-mailmessage|smtp|ssh|scp|sftp|ftp|rsync|git\\s+(push|clean|reset)|gh|vercel|netlify|firebase)\\b"].join("|"), "i");
const comandoLimpo = (t) => String(t).replace(/[`^]/g, ""); // `r`m e d^el viram rm e del
function lerTexto(p) {
  const st = fs.statSync(p); if (st.isDirectory()) throw new Error("Isso é uma pasta. Use listar.");
  if (st.size > 5e6) throw new Error("Arquivo grande demais para ler (" + Math.round(st.size / 1e6) + " MB).");
  const b = fs.readFileSync(p); if (b.subarray(0, 4000).includes(0)) throw new Error("Esse arquivo não é de texto (" + (path.extname(p) || "sem extensão") + ", " + Math.round(st.size / 1024) + " KB).");
  return b.toString("utf8").slice(0, 18000);
}
function pergunta(tipo, a, c) {
  if (!total(c)) return "";
  if (tipo === "executar") return RISCO_CMD.test(comandoLimpo(a.comando)) ? `Rodar este comando? Ele pode apagar, instalar, baixar, enviar ou mudar o Windows.\n\n${a.comando}` : "";
  if (tipo === "apagar_arquivo") return `Mandar para a Lixeira?\n\n${lugar(a, c)}`;
  if (tipo === "escrever_arquivo" || tipo === "mover_arquivo") {
    const caminhos = tipo === "mover_arquivo" ? [lugar(a, c, "de"), lugar(a, c, "para")] : [lugar(a, c)];
    if (caminhos.some((p) => SISTEMA_WIN.test(p))) return `Mexer numa pasta do Windows?\n\n${caminhos.join("\n→ ")}`;
  }
  return "";
}

const ACOES = {
  async abrir_programa(a) {
    const lista = JSON.parse((await ps("ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name,AppID)")) || "[]");
    const q = sem(a.nome);
    if (!q) throw new Error("Falta o nome do programa.");
    const nota = (n) => (n === q ? 3 : n.startsWith(q) ? 2 : n.includes(q) ? 1 : 0);
    const p = lista.map((x) => ({ x, n: nota(sem(x.Name)) })).filter((y) => y.n).sort((b, c) => c.n - b.n || b.x.Name.length - c.x.Name.length)[0];
    if (!p) throw new Error("Não encontrei o programa " + a.nome + " no menu Iniciar.");
    await ps("Start-Process explorer.exe -ArgumentList ('shell:AppsFolder\\' + $env:HP_id)", { id: p.x.AppID });
    return "Abri " + p.x.Name + ".";
  },
  async abrir_site(a) {
    const u = new URL(String(a.url || ""));
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Só abro endereços http ou https.");
    await ps("Start-Process $env:HP_url", { url: u.href });
    return "Abri " + u.host + ".";
  },
  async volume(a) {
    const tecla = { aumentar: 175, diminuir: 174, mudo: 173 }[a.acao];
    if (!tecla) throw new Error("Volume: use aumentar, diminuir ou mudo.");
    await ps("$s=New-Object -ComObject WScript.Shell; 1..[int]$env:HP_n | ForEach-Object { $s.SendKeys([string][char][int]$env:HP_t) }", { t: tecla, n: tecla === 173 ? 1 : 5 });
    return "Volume ajustado.";
  },
  async midia(a) {
    const tecla = { pausar: 179, tocar: 179, proxima: 176, anterior: 177 }[a.acao];
    if (!tecla) throw new Error("Mídia: use tocar, pausar, proxima ou anterior.");
    await ps("(New-Object -ComObject WScript.Shell).SendKeys([string][char][int]$env:HP_t)", { t: tecla });
    return "Feito.";
  },
  async estado() {
    const gb = (n) => (n / 1073741824).toFixed(1) + " GB";
    let disco = "";
    try { const d = fs.statfsSync(os.homedir()); disco = `, disco livre ${gb(d.bavail * d.bsize)} de ${gb(d.blocks * d.bsize)}`; } catch { /* sem disco */ }
    return `${os.hostname()}: memória livre ${gb(os.freemem())} de ${gb(os.totalmem())}${disco}, ligado há ${Math.round(os.uptime() / 3600)} h.`;
  },
  async bloquear() { await ps("rundll32.exe user32.dll,LockWorkStation"); return "PC bloqueado."; },
  async avisar(a) {
    ps("[void](New-Object -ComObject WScript.Shell).Popup($env:HP_texto, 60, 'HERUPU', 64 + 4096)", { texto: String(a.texto || "").slice(0, 500) }, 70000).catch(() => {});
    return "Aviso mostrado.";
  },
  async tela() {
    const imagem = await ps("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; " +
      "[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $w=[Math]::Min(1400,$b.Width); $r=New-Object Drawing.Bitmap $i,$w,([int]($b.Height*$w/$b.Width)); " +
      "$m=New-Object IO.MemoryStream; $r.Save($m,[Drawing.Imaging.ImageFormat]::Jpeg); [Convert]::ToBase64String($m.ToArray())");
    return { texto: "Tela capturada.", imagem };
  },
  async escrever_arquivo(a, c) {
    const alvo = lugar(a, c);
    if (!a.caminho && alvo === dentro(a.projeto, ".", c.projetos).base) throw new Error("Falta o nome do arquivo.");
    if (fs.existsSync(alvo) && fs.statSync(alvo).isDirectory()) throw new Error("Já existe uma pasta com esse nome.");
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    if (fs.existsSync(alvo)) fs.copyFileSync(alvo, alvo + ".anterior"); // a versão antiga fica guardada
    fs.writeFileSync(alvo, String(a.conteudo || ""));
    return "Arquivo salvo: " + alvo;
  },
  async ler_arquivo(a, c) { return lerTexto(lugar(a, c)); },
  async mover_arquivo(a, c) { // mudar de lugar ou de nome; nunca por cima de outro
    const de = lugar(a, c, "de"); let para = lugar(a, c, "para");
    if (!fs.existsSync(de)) throw new Error("Não encontrei " + de);
    if (path.parse(de).root === de || de === os.homedir()) throw new Error("Essa pasta eu não movo.");
    if (fs.existsSync(para) && fs.statSync(para).isDirectory()) para = path.join(para, path.basename(de));
    if (fs.existsSync(para)) throw new Error("Já existe " + para + ". Escolha outro nome.");
    fs.mkdirSync(path.dirname(para), { recursive: true });
    try { fs.renameSync(de, para); } catch (e) { if (e.code !== "EXDEV") throw e; fs.cpSync(de, para, { recursive: true, errorOnExist: true, force: false }); return `Copiei para ${para}. O original continua em ${de}, porque é outro disco.`; }
    return `Movi para ${para}.`;
  },
  async apagar_arquivo(a, c) { // sempre Lixeira
    const p = lugar(a, c); if (!total(c)) throw new Error(PEDIR_TOTAL);
    if (!fs.existsSync(p)) throw new Error("Não encontrei " + p);
    if (path.dirname(p) === path.parse(p).root || path.dirname(path.dirname(p)) === path.parse(p).root || path.dirname(p) === os.homedir() && fs.statSync(p).isDirectory()) throw new Error("Essa pasta é importante demais: apague você mesmo.");
    await ps("Add-Type -AssemblyName Microsoft.VisualBasic; if (Test-Path -LiteralPath $env:HP_p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:HP_p,'OnlyErrorDialogs','SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:HP_p,'OnlyErrorDialogs','SendToRecycleBin') }", { p }, 60000);
    return "Mandei para a Lixeira: " + p;
  },
  async procurar_arquivo(a, c) {
    if (!total(c)) throw new Error(PEDIR_TOTAL);
    const partes = sem(a.nome).split(/[\s*]+/).filter(Boolean), raiz = a.pasta ? lugar({ caminho: a.pasta }, c) : os.homedir(), achados = [], fim = Date.now() + 25000;
    if (!partes.length) throw new Error("Falta o nome do arquivo.");
    const fila = [raiz]; let vistos = 0;
    while (fila.length && achados.length < 60 && Date.now() < fim) {
      const d = fila.shift(); let itens; try { itens = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; } // pasta sem permissão
      for (const e of itens) {
        const p = path.join(d, e.name); vistos++;
        if (/^(node_modules|appdata|\.git|\$recycle\.bin|windows)$/i.test(e.name) || secreto(p)) continue;
        if (partes.every((x) => sem(e.name).includes(x))) achados.push(p + (e.isDirectory() ? "\\" : ""));
        if (e.isDirectory()) fila.push(p);
      }
    }
    return (achados.join("\n") || "Não encontrei.") + `\n(${vistos} itens olhados em ${raiz}${fila.length ? "; parei antes de terminar" : ""})`;
  },
  async listar_arquivos(a, c) {
    if (a.caminho) {
      const p = lugar(a, c); if (!fs.existsSync(p)) throw new Error("Não encontrei " + p);
      const l = fs.readdirSync(p, { withFileTypes: true }).map((e) => { let s = ""; if (!e.isDirectory()) try { const t = fs.statSync(path.join(p, e.name)); s = ` (${Math.ceil(t.size / 1024)} KB, ${t.mtime.toLocaleDateString("pt-BR")})`; } catch { /* sem acesso */ } return e.name + (e.isDirectory() ? "\\" : s); });
      return p + ":\n" + (l.slice(0, 300).join("\n") || "(vazia)") + (l.length > 300 ? `\n… e mais ${l.length - 300}` : "");
    }
    if (!a.projeto) { fs.mkdirSync(c.projetos, { recursive: true }); return fs.readdirSync(c.projetos).join("\n") || "Nenhum projeto ainda."; }
    const { base } = dentro(a.projeto, ".", c.projetos), saida = [];
    if (!fs.existsSync(base)) return "Esse projeto não existe ainda.";
    (function ver(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (saida.length >= 200 || e.name === "node_modules" || e.name === ".git") continue;
        if (e.isDirectory()) ver(path.join(d, e.name)); else saida.push(path.relative(base, path.join(d, e.name)));
      }
    })(base);
    return saida.join("\n") || "Projeto vazio.";
  },
  executar(a, c) {
    const livre = total(c) && !a.projeto, base = livre ? (a.pasta ? lugar({ caminho: a.pasta }, c) : os.homedir()) : dentro(a.projeto, ".", c.projetos).base;
    if (!livre) fs.mkdirSync(base, { recursive: true });
    return new Promise((ok, falha) => {
      let saida = "";
      const win = process.platform === "win32";
      const p = livre && win ? spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + a.comando], { cwd: base, windowsHide: true })
        : spawn(String(a.comando), { cwd: base, shell: true, windowsHide: true });
      const junta = (d) => { if (saida.length < 60000) saida += d; };
      p.stdout.on("data", junta); p.stderr.on("data", junta);
      const relogio = setTimeout(() => {
        saida += "\n[parado: passou do limite de tempo]";
        if (win) execFile("taskkill", ["/pid", String(p.pid), "/t", "/f"], () => {}); else p.kill();
      }, livre ? 240000 : 45000);
      p.on("error", (e) => { clearTimeout(relogio); falha(e); });
      p.on("close", (cod) => { clearTimeout(relogio); ok(`Terminou com código ${cod}.\n` + saida.slice(-8000)); });
    });
  },
};

// ------------------------------------------------------------ piloto: mouse e teclado
const RISCO = /\b(enviar|envia|send|publicar|publique|postar|post|compartilhar|share|comentar|responder|reply|tweet|comprar|compre|buy|pagar|pagamento|pay|pix|finalizar|fechar pedido|checkout|order|encomendar|assinar|subscribe|contratar|transferir|transfer|sacar|excluir|apagar|deletar|delete|remover|remove|lixeira|esvaziar|descartar|discard|formatar|format|redefinir|restaurar|reset|desinstalar|uninstall|instalar|install|executar|run|abrir como|permitir|allow|autorizar|authorize|conceder|aceitar|aceito|accept|concordo|concordar|agree|confirmar|confirm|sair da conta|sign out|log ?out|desligar|reiniciar|shut ?down|restart|nao salvar|don.?t save|bloquear|denunciar|cancelar (assinatura|plano)|sim|yes|ligar|call|chamada|matricular|inscrever|salvar alteracoes)\b/;
const SECRETO = /\b(senha|password|passcode|cvv|cvc|cartao|card number|codigo de (seguranca|verificacao)|token|pin|chave (secreta|da api|privada)|api key)\b/;
// com o acesso total, estes deixam de perguntar sozinhos (só perguntam se a tela falar de algo sério)
const COMUM = /\b(executar|run|abrir como|confirmar|confirm|sim|yes|salvar alteracoes|cancelar (assinatura|plano)|reiniciar|restart|order|reply|responder|share|ligar|restaurar|redefinir|remover|remove)\b/g;
const SERIO = /\b(excluir|apagar|deletar|delete|remover|lixeira|permanente\w*|format\w*|pag\w*|pix|compra\w*|pedido|assinatura|transfer\w*|enviar|publicar|instalar|desinstalar|conta|firewall|antivirus|defender|seguranca|administrador|desligar)\b/;
const CONVERSA = /\b(whatsapp|telegram|messenger|instagram|facebook|direct|chat|gmail|outlook|teams|discord|slack|email|e-mail|mensagem|message|comentario|comment|publicacao|post)\b/;
const BUSCA = /\b(pesquis\w*|busca\w*|procur\w*|search|endereco|address|url|encontrar|find|filtr\w*)\b/;
const NAVEGADOR = /^(chrome|msedge|firefox|brave|opera|vivaldi)$/;
const LIVRES = /^(tab|shift\+tab|esc|cima|baixo|esquerda|direita|home|end|pageup|pagedown|espaco|f5|f11|ctrl\+(a|c|f|l|t|n|s|z|y|b|i|u|home|end|tab)|alt\+(esquerda|direita)|shift\+(cima|baixo|esquerda|direita|home|end)|[0-9a-z])$/;
const PERGUNTAR_TECLA = /^(enter|ctrl\+enter|delete|shift\+delete|backspace|ctrl\+v|ctrl\+x|ctrl\+w|ctrl\+p|alt\+f4)$/;
let sessao = null, relogioSessao = null, visao = null; // visao = última leitura da tela, feita aqui
async function encerrarPiloto() { clearTimeout(relogioSessao); if (!sessao) return; sessao = null; visao = null; await janela("fim").catch(() => {}); }
function risco(passo, livre) { // devolve a frase para perguntar, "" se é livre; lança erro se é proibido
  const itens = (visao && visao.itens) || [], it = itens.find((x) => x.n === Number(passo.n)), nome = it ? sem(it.nome) : "", foco = itens.find((x) => x.foco);
  const onde = `\n\nJanela: ${(visao && visao.janela) || "?"}`;
  if (passo.fazer === "clicar") {
    if (!it) throw new Error(`O item ${passo.n} não existe na última leitura.`);
    const arquivo = visao.programa === "explorer" && (passo.duplo || /\.(exe|msi|bat|cmd|ps1|vbs|js|lnk|reg)$/.test(nome));
    if (livre) {
      const resto = nome.replace(COMUM, " "), tela = sem([visao.janela, ...(visao.textos || [])].join(" "));
      const abre = visao.programa === "explorer" && /\.(exe|msi|bat|cmd|ps1|vbs|js|reg)$/.test(nome);
      return RISCO.test(resto) || abre || (RISCO.test(nome) && SERIO.test(tela + " " + nome)) ? `Posso clicar em “${it.nome}”?${onde}` : "";
    }
    return RISCO.test(nome) || arquivo ? `Posso ${passo.duplo ? "abrir" : "clicar em"} “${it.nome}”?${onde}` : "";
  }
  if (passo.fazer === "digitar") {
    if (typeof passo.texto !== "string" || !passo.texto || passo.texto.length > 4000) throw new Error("Texto vazio ou longo demais.");
    const alvo = passo.n ? it : foco;
    if (passo.n && !it) throw new Error(`O item ${passo.n} não existe na última leitura.`);
    if (alvo && (alvo.senha || SECRETO.test(sem(alvo.nome)))) throw new Error("Campo de senha, cartão ou código: quem digita é o Aécio.");
    return "";
  }
  if (passo.fazer === "tecla") {
    const t = sem(passo.teclas).replace(/\s+/g, "").replace(/control/g, "ctrl");
    passo.teclas = t;
    if (LIVRES.test(t)) return "";
    if (!PERGUNTAR_TECLA.test(t)) throw new Error("Não uso essa tecla: " + t);
    const escreve = passo.alvo || foco; // onde o cursor está
    if (t === "enter" && NAVEGADOR.test(visao && visao.programa) && escreve && BUSCA.test(sem(escreve.nome))) return "";
    if (t === "backspace" && foco && foco.tipo !== "item") return "";
    if (livre && !["ctrl+enter", "shift+delete"].includes(t)) {
      const manda = t === "enter" && CONVERSA.test(sem([visao && visao.janela, visao && visao.programa, escreve && escreve.nome].join(" ")));
      const apaga = t === "delete" && !(foco && /campo|texto|documento/.test(sem(foco.tipo)));
      const decide = t === "enter" && !(escreve && escreve.valor) && SERIO.test(sem([visao && visao.janela, escreve && escreve.nome].join(" ")));
      if (!manda && !apaga && !decide) return "";
    }
    return `Posso apertar ${t.toUpperCase()}?` + (escreve ? `\nNo campo: ${escreve.nome || "sem nome"}${escreve.valor || passo.escrito ? "\nTexto: " + String(passo.escrito || escreve.valor).slice(0, 400) : ""}` : "") + onde;
  }
  if (["rolar", "janela", "esperar", "abrir_programa", "abrir_site"].includes(passo.fazer)) return "";
  throw new Error("Ação desconhecida: " + passo.fazer);
}
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function pilotar(a, c, perguntar) {
  if (a.acao === "fim") { await encerrarPiloto(); return "Encerrado."; }
  if (a.acao === "iniciar") {
    await encerrarPiloto();
    const objetivo = String(a.objetivo || "").slice(0, 500);
    if (c.permissoes.piloto !== "sempre" && !(await perguntar("Posso usar o mouse e o teclado para fazer isto?\n\n" + objetivo + "\n\nO texto da janela aberta vai para a IA."))) throw new Error("Ninguém autorizou na tela do PC.");
    await janela("iniciar", { texto: objetivo });
    sessao = { fim: Date.now() + 15 * 60e3 };
  } else if (!sessao || Date.now() > sessao.fim) { await encerrarPiloto(); throw new Error("O trabalho com mouse e teclado não está aberto."); }
  clearTimeout(relogioSessao); relogioSessao = setTimeout(encerrarPiloto, 180000); // o servidor sumiu: solta o mouse
  const feito = []; let erro = "", ultimo = null, escrito = "";
  try {
    for (const p of (Array.isArray(a.passos) ? a.passos : []).slice(0, 6)) {
      try {
        if (p.fazer === "tecla") { p.alvo = ultimo; p.escrito = escrito; }
        const duvida = risco(p, total(c));
        if (duvida && !(await perguntar(duvida))) throw new Error("O Aécio não autorizou: " + duvida.split("\n")[0]);
        if (p.fazer === "clicar") { await janela("clicar", { n: p.n, duplo: !!p.duplo }); ultimo = visao.itens.find((x) => x.n === Number(p.n)); escrito = ""; await dorme(350); }
        else if (p.fazer === "digitar") { await janela("digitar", { n: Number(p.n) || 0, texto: p.texto, limpar: !!p.limpar }); if (p.n) ultimo = visao.itens.find((x) => x.n === Number(p.n)); escrito = p.texto; }
        else if (p.fazer === "tecla") { await janela("tecla", { teclas: p.teclas }); await dorme(p.teclas === "enter" ? 1200 : 200); if (/tab|esc|enter/.test(p.teclas)) { ultimo = null; escrito = ""; } }
        else if (p.fazer === "rolar") await janela("rolar", { quanto: Number(p.quanto) || 5 });
        else if (p.fazer === "janela") await janela("janela", { n: p.n });
        else if (p.fazer === "esperar") await dorme(Math.min(8, Number(p.segundos) || 2) * 1000);
        else { await ACOES[p.fazer](p, c); await dorme(2500); }
        feito.push(p.fazer);
        if (/^(janela|abrir_programa|abrir_site)$/.test(p.fazer)) break; // a tela é outra: olha de novo antes de continuar
      } catch (e) { if (e.parou) throw e; erro = e.message; break; }
    }
    await dorme(250); visao = await janela("ver");
  } catch (e) { if (e.parou) { await encerrarPiloto(); return JSON.stringify({ parou: true, erro: e.message }); } throw e; }
  return JSON.stringify({ feitos: feito.length, erro, tela: visao });
}

async function cumprir(ordem, c, perguntar = confirmar) {
  const { tipo } = ordem, args = ordem.args || {};
  if (tipo !== "piloto" && !Object.hasOwn(ACOES, tipo)) return { ok: false, texto: "Este PC não conhece essa ordem." };
  let regra = c.permissoes[tipo];
  if (total(c) && regra !== "nunca") regra = "sempre"; // o que é sério ainda pergunta, logo abaixo
  else if (tipo === "executar" && regra === "sempre") regra = "perguntar";
  if (regra !== "sempre" && regra !== "perguntar") return { ok: false, texto: "O dono não permite isso neste PC." };
  if (tipo === "executar") {
    const cmd = String(args.comando || "");
    if (!cmd.trim() || cmd.length > (total(c) ? 6000 : 600)) return { ok: false, texto: "Comando vazio ou longo demais para ser conferido na tela." };
    if (!args.projeto && !total(c)) return { ok: false, texto: PEDIR_TOTAL };
    if (COFRE.test(comandoLimpo(cmd))) return { ok: false, texto: "Esse comando mexe onde ficam senhas ou chaves: não rodo." };
  }
  try {
    const duvida = pergunta(tipo, args, c);
    if (duvida) { if (duvida.length > 2500) return { ok: false, texto: "Esse comando precisa da sua aprovação e é longo demais para caber na tela. Divida em partes." }; if (!(await perguntar(duvida))) return { ok: false, texto: "O Aécio não autorizou na tela do PC." }; }
  } catch (e) { return { ok: false, texto: e.message }; }
  if (tipo === "piloto") { try { return { ok: true, texto: await pilotar(args, c, perguntar) }; } catch (e) { return { ok: false, texto: e.message }; } }
  if (regra === "perguntar") {
    const oque = tipo === "tela" ? "Ver a sua tela agora? A imagem vai para a IA. Feche senhas e dados de clientes antes."
      : tipo === "executar" ? `Rodar este comando no projeto ${args.projeto}?\n\n${args.comando}` : `Permitir: ${tipo}?\n\n${JSON.stringify(args).slice(0, 600)}`;
    if (!(await perguntar(oque))) return { ok: false, texto: "Ninguém autorizou na tela do PC." };
  }
  try { const r = await ACOES[tipo](args, c); return typeof r === "string" ? { ok: true, texto: r } : Object.assign({ ok: true }, r); }
  catch (e) { return { ok: false, texto: e.message }; }
}

async function postar(c, rota, corpo, limite) {
  const r = await fetch(c.servidor.replace(/\/+$/, "") + "/api/pc/" + rota, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.token, "X-Herupu-Janela": JANELA ? "1" : "0", "X-Herupu-Acesso": total(lerConfig()) ? "total" : "projetos" }, body: JSON.stringify(corpo || {}), signal: AbortSignal.timeout(limite || 45000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || "servidor respondeu " + r.status), { status: r.status });
  return j;
}
let oferecendo = false;
async function oferecerTotal(peloMenu) { // só daqui, da tela do PC
  if (oferecendo) return; oferecendo = true;
  try {
    const c = lerConfig(), tem = total(c);
    if (tem) { if (peloMenu && await janela("confirmar", { sim: "Desligar", nao: "Continuar ligado", texto: "O acesso total está LIGADO.\n\nQuer desligar? O HERUPU volta a mexer só na pasta HERUPU-Projetos e a perguntar antes de cada comando." }) === true) c.acesso = "projetos"; else return; }
    else c.acesso = await janela("confirmar", { sim: "Ligar acesso total", nao: "Agora não",
      texto: "Ligar o ACESSO TOTAL do HERUPU neste computador?\n\nQuando você pedir, ele vai poder, sem perguntar a cada vez:\n•  ler, criar, mudar e mover arquivos em qualquer pasta sua\n•  rodar comandos do Windows\n•  ver a tela e usar o mouse e o teclado\n\nEle ainda pergunta antes de apagar, instalar, baixar por comando, enviar, publicar, comprar, pagar ou mexer nas proteções. Senhas e bancos ele não toca.\n\nO risco: a IA pode entender errado e estragar um arquivo. O que ela lê vai para a IA na internet. Tenha cópia do que é importante.\n\nVocê desliga quando quiser: botão direito no ícone do HERUPU, perto do relógio." }) === true ? "total" : "projetos";
    if (c.acesso === "total") { c.permissoes.piloto = "sempre"; c.permissoes.tela = "sempre"; } else if (tem) c.permissoes.tela = "perguntar";
    salvarConfig(c); console.log("Acesso: " + c.acesso);
    janela("estado", { texto: c.acesso === "total" ? "Ligado, com acesso total" : "Ligado ao HERUPU", balao: true, total: c.acesso === "total" }).catch(() => {});
  } finally { oferecendo = false; }
}
const hora = () => new Date().toLocaleTimeString("pt-BR");

async function principal() {
  const c = lerConfig();
  if (!/^https:\/\//.test(c.servidor) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(c.servidor)) throw new Error("O servidor precisa ser https.");
  if (!c.token) {
    if (JANELA) {
      let aviso = "Digite o código que aparece no HERUPU:\nAgentes, aba PC, botão Ligar um computador.";
      while (!c.token) {
        const codigo = await janela("codigo", { texto: aviso });
        if (!codigo) { janela("estado", { texto: "Falta ligar: abra o HERUPU de novo" }).catch(() => {}); await dorme(86400000); }
        try { c.token = (await postar(c, "parear", { codigo, nome: os.hostname() })).token; } catch (e) { aviso = e.message + "\n\nDigite o código:"; }
      }
    } else {
      const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
      const codigo = await new Promise((ok) => rl.question("Código mostrado na tela Agentes do HERUPU: ", ok));
      rl.close();
      c.token = (await postar(c, "parear", { codigo, nome: os.hostname() })).token;
    }
    salvarConfig(c);
    console.log("Computador ligado ao HERUPU.");
  }
  console.log("HERUPU PC funcionando. Pode minimizar. Fechar esta janela desliga o acesso.\nPermissões: " + ARQ);
  if (JANELA && !lerConfig().acesso) oferecerTotal().catch((e) => console.error(e.message)); // uma vez só; depois, pelo menu do ícone
  let espera = 2000, ligado = null;
  const estado = (sim) => { if (JANELA && ligado !== sim) { const primeira = ligado === null; ligado = sim; const t = total(lerConfig()); janela("estado", { texto: sim ? (t ? "Ligado, com acesso total" : "Ligado ao HERUPU") : "Sem ligação com o servidor", balao: primeira && sim, total: t }).catch(() => {}); } };
  for (;;) {
    try {
      const { ordem } = await postar(c, "esperar");
      espera = 2000; estado(true);
      if (!ordem) continue;
      const r = await cumprir(ordem, lerConfig());
      console.log(`${hora()} ${ordem.tipo}: ${r.ok ? "feito" : r.texto}`);
      await postar(c, "resultado", Object.assign({ id: ordem.id }, r));
    } catch (e) {
      if (e.status === 401) { const g = lerConfig(); g.token = ""; salvarConfig(g); throw e; }
      estado(false);
      console.log(`${hora()} sem ligação (${e.message}). Tentando de novo…`);
      await new Promise((ok) => setTimeout(ok, espera));
      espera = Math.min(espera * 2, 60000);
    }
  }
}
if (require.main === module) principal().catch((e) => { console.error("\n" + e.message); process.exitCode = 1; });
module.exports = { cumprir, dentro, RISCO_CMD, COFRE, PADRAO, _simular: (f) => { janela = f; } };
