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
    escrever_arquivo: "sempre", ler_arquivo: "sempre", listar_arquivos: "sempre", tela: "perguntar", executar: "perguntar", piloto: "perguntar" },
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
  rl.on("line", (l) => { try { const r = JSON.parse(l), p = pedidos.get(String(r.id)); if (!p) return; pedidos.delete(String(r.id)); if (r.erro) p.falha(Object.assign(new Error(r.erro), { parou: !!r.parou })); else p.ok(r.valor); } catch { /* linha estranha */ } });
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
    const { base, alvo } = dentro(a.projeto, a.arquivo, c.projetos);
    if (alvo === base) throw new Error("Falta o nome do arquivo.");
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    if (fs.existsSync(alvo)) fs.copyFileSync(alvo, alvo + ".anterior"); // a versão antiga fica guardada
    fs.writeFileSync(alvo, String(a.conteudo || ""));
    return "Arquivo salvo: " + alvo;
  },
  async ler_arquivo(a, c) { return fs.readFileSync(dentro(a.projeto, a.arquivo, c.projetos).alvo, "utf8").slice(0, 18000); },
  async listar_arquivos(a, c) {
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
    const { base } = dentro(a.projeto, ".", c.projetos);
    fs.mkdirSync(base, { recursive: true });
    return new Promise((ok, falha) => {
      let saida = "";
      const p = spawn(String(a.comando), { cwd: base, shell: true, windowsHide: true });
      const junta = (d) => { if (saida.length < 60000) saida += d; };
      p.stdout.on("data", junta); p.stderr.on("data", junta);
      const relogio = setTimeout(() => {
        saida += "\n[parado: passou do limite de tempo]";
        if (process.platform === "win32") execFile("taskkill", ["/pid", String(p.pid), "/t", "/f"], () => {}); else p.kill();
      }, 45000);
      p.on("error", (e) => { clearTimeout(relogio); falha(e); });
      p.on("close", (cod) => { clearTimeout(relogio); ok(`Terminou com código ${cod}.\n` + saida.slice(-8000)); });
    });
  },
};

// ------------------------------------------------------------ piloto: mouse e teclado
const RISCO = /\b(enviar|envia|send|publicar|publique|postar|post|compartilhar|share|comentar|responder|reply|tweet|comprar|compre|buy|pagar|pagamento|pay|pix|finalizar|fechar pedido|checkout|order|encomendar|assinar|subscribe|contratar|transferir|transfer|sacar|excluir|apagar|deletar|delete|remover|remove|lixeira|esvaziar|descartar|discard|formatar|format|redefinir|restaurar|reset|desinstalar|uninstall|instalar|install|executar|run|abrir como|permitir|allow|autorizar|authorize|conceder|aceitar|aceito|accept|concordo|concordar|agree|confirmar|confirm|sair da conta|sign out|log ?out|desligar|reiniciar|shut ?down|restart|nao salvar|don.?t save|bloquear|denunciar|cancelar (assinatura|plano)|sim|yes|ligar|call|chamada|matricular|inscrever|salvar alteracoes)\b/;
const SECRETO = /\b(senha|password|passcode|cvv|cvc|cartao|card number|codigo de (seguranca|verificacao)|token|pin|chave (secreta|da api|privada)|api key)\b/;
const BUSCA = /\b(pesquis\w*|busca\w*|procur\w*|search|endereco|address|url|encontrar|find|filtr\w*)\b/;
const NAVEGADOR = /^(chrome|msedge|firefox|brave|opera|vivaldi)$/;
const LIVRES = /^(tab|shift\+tab|esc|cima|baixo|esquerda|direita|home|end|pageup|pagedown|espaco|f5|f11|ctrl\+(a|c|f|l|t|n|s|z|y|b|i|u|home|end|tab)|alt\+(esquerda|direita)|shift\+(cima|baixo|esquerda|direita|home|end)|[0-9a-z])$/;
const PERGUNTAR_TECLA = /^(enter|ctrl\+enter|delete|shift\+delete|backspace|ctrl\+v|ctrl\+x|ctrl\+w|ctrl\+p|alt\+f4)$/;
let sessao = null, relogioSessao = null, visao = null; // visao = última leitura da tela, feita aqui
async function encerrarPiloto() { clearTimeout(relogioSessao); if (!sessao) return; sessao = null; visao = null; await janela("fim").catch(() => {}); }
function risco(passo) { // devolve a frase para perguntar, "" se é livre; lança erro se é proibido
  const itens = (visao && visao.itens) || [], it = itens.find((x) => x.n === Number(passo.n)), nome = it ? sem(it.nome) : "", foco = itens.find((x) => x.foco);
  const onde = `\n\nJanela: ${(visao && visao.janela) || "?"}`;
  if (passo.fazer === "clicar") {
    if (!it) throw new Error(`O item ${passo.n} não existe na última leitura.`);
    const arquivo = visao.programa === "explorer" && (passo.duplo || /\.(exe|msi|bat|cmd|ps1|vbs|js|lnk|reg)$/.test(nome));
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
        const pergunta = risco(p);
        if (pergunta && !(await perguntar(pergunta))) throw new Error("O Aécio não autorizou: " + pergunta.split("\n")[0]);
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
  if (tipo === "executar" && regra === "sempre") regra = "perguntar";
  if (regra !== "sempre" && regra !== "perguntar") return { ok: false, texto: "O dono não permite isso neste PC." };
  if (tipo === "executar" && (!String(args.comando || "").trim() || String(args.comando).length > 600)) return { ok: false, texto: "Comando vazio ou longo demais para ser conferido na tela." };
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
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.token, "X-Herupu-Janela": JANELA ? "1" : "0" }, body: JSON.stringify(corpo || {}), signal: AbortSignal.timeout(limite || 45000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || "servidor respondeu " + r.status), { status: r.status });
  return j;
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
      c.permissoes.piloto = (await janela("confirmar", { sim: "Pode trabalhar sozinho", nao: "Perguntar a cada trabalho",
        texto: "Quando você pedir, posso usar o mouse e o teclado sem perguntar a cada trabalho?\n\nDe qualquer jeito, sempre vou perguntar antes de enviar, publicar, comprar, pagar, apagar ou instalar. E nunca mexo em senha, banco ou terminal." }).catch(() => false)) === true ? "sempre" : "perguntar";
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
  let espera = 2000, ligado = null;
  const estado = (sim) => { if (JANELA && ligado !== sim) { const primeira = ligado === null; ligado = sim; janela("estado", { texto: sim ? "Ligado ao HERUPU" : "Sem ligação com o servidor", balao: primeira && sim }).catch(() => {}); } };
  for (;;) {
    try {
      const { ordem } = await postar(c, "esperar");
      espera = 2000; estado(true);
      if (!ordem) continue;
      const r = await cumprir(ordem, lerConfig());
      console.log(`${hora()} ${ordem.tipo}: ${r.ok ? "feito" : r.texto}`);
      await postar(c, "resultado", Object.assign({ id: ordem.id }, r));
    } catch (e) {
      if (e.status === 401) { c.token = ""; salvarConfig(c); throw e; }
      estado(false);
      console.log(`${hora()} sem ligação (${e.message}). Tentando de novo…`);
      await new Promise((ok) => setTimeout(ok, espera));
      espera = Math.min(espera * 2, 60000);
    }
  }
}
if (require.main === module) principal().catch((e) => { console.error("\n" + e.message); process.exitCode = 1; });
module.exports = { cumprir, dentro, PADRAO, _simular: (f) => { janela = f; } };
