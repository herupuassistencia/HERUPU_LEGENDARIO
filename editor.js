/*
 * HERUPU LEGENDÁRIO — Editor de vídeo IA (estilo "EDIT IA"), tudo no servidor, grátis e sem Claude.
 *
 * O Aécio grava o vídeo bruto no celular e envia pelo painel de Marketing (aba Editor). O LEGENDÁRIO:
 *   1. ajusta para 9:16 (1080x1920, 30 qps)
 *   2. transcreve com o tempo de cada palavra (faster-whisper, ferramentas/transcrever.py)
 *   3. corta as pausas e silêncios (ffmpeg silencedetect)
 *   4. pede à IA grátis o gancho, a legenda do post, os trechos de zoom e o texto das animações
 *   5. legenda palavra por palavra (palavra falada em destaque), zoom nos cortes, selo HERUPU,
 *      gancho no início e as animações dos comandos /animar (editor-animacoes.js)
 *   6. trilha de fundo que abaixa quando há voz + cena final com o Leão HERUPU
 *   7. entrega o MP4 em dados/midia/ e 3 quadros para o post
 *
 * Comandos (campo "Comandos" do painel, um por linha):
 *   /animar mapa-rota 0:12 Técnico a caminho · Chega em 15 min
 *   /animar jornal HERUPU chega ao Brasil inteiro
 *   /animar lista Por que instalar câmeras: Proteção 24h; Ver pelo celular; Alarme no app
 *   /animar desmonta Sistema solar: Placas; Inversor; Cabos; Quadro
 *   /animar pagina-3d Peça o técnico pelo app
 *   sem trilha · sem cortes · sem zoom · sem legenda · sem leão · legenda amarela
 *   gancho: Seu celular pode te dar serviço hoje
 *   chamada: Baixe o HERUPU Técnico
 *
 * Variáveis no .env (opcionais):
 *   EDITOR_PYTHON          python com faster-whisper (padrão /opt/herupu-whisper/bin/python3, depois python3)
 *   EDITOR_WHISPER_MODELO  tiny | base | small | medium (padrão small)
 *   EDITOR_SILENCIO_DB     limite de silêncio em dB (padrão -35)
 *   EDITOR_SILENCIO_SEG    pausa mínima para cortar, em segundos (padrão 0.5)
 */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { execFile } = require("child_process");
const { Resvg } = require("@resvg/resvg-js");
const animacoes = require("./editor-animacoes");

const MARCA = path.join(__dirname, "marca");
const FONTES = ["Poppins-Bold.ttf", "Poppins-ExtraBold.ttf", "Poppins-SemiBold.ttf"].map((f) => path.join(MARCA, f)).filter((f) => fs.existsSync(f));
const b64 = (arq) => { try { return "data:image/jpeg;base64," + fs.readFileSync(path.join(MARCA, arq)).toString("base64"); } catch { return ""; } };
const LEAO = b64("leao.jpg"), MASCOTE = b64("mascote.jpg");
const png = (svg) => new Resvg(svg, { font: { fontFiles: FONTES, loadSystemFonts: false, defaultFontFamily: "Poppins" } }).render().asPng();
const esc = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hex = () => crypto.randomBytes(12).toString("hex");
function quebrar(texto, max) {
  const linhas = []; let atual = "";
  for (const p of String(texto || "").split(/\s+/).filter(Boolean)) {
    if ((atual + " " + p).trim().length > max && atual) { linhas.push(atual); atual = p; } else atual = (atual + " " + p).trim();
  }
  if (atual) linhas.push(atual);
  return linhas;
}
const ffmpeg = (args, timeout = 20 * 60e3) => new Promise((ok, falha) => execFile("ffmpeg", ["-y", "-loglevel", "error", ...args],
  { timeout, maxBuffer: 64 * 1024 * 1024 }, (e, _o, err) => e ? falha(new Error("ffmpeg: " + String(err || e.message).slice(-300))) : ok()));
const sondar = (args) => new Promise((ok) => execFile("ffprobe", ["-v", "error", ...args], (e, o) => ok(String(o || "").trim())));
const duracao = async (arq) => Number(await sondar(["-show_entries", "format=duration", "-of", "csv=p=0", arq])) || 0;
const temAudio = async (arq) => Boolean(await sondar(["-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", arq]));
const ts = (s) => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = (s % 60).toFixed(2).padStart(5, "0"); return `${h}:${String(m).padStart(2, "0")}:${x}`; };

// trilha de fundo gerada no próprio servidor (acordes suaves + batida leve), quando não há músicas enviadas
function gerarTrilha(destino, segundos) {
  const tons = [[220, 174.61, 261.63, 196], [196, 261.63, 220, 174.61], [233.08, 174.61, 207.65, 155.56]][Math.floor(Math.random() * 3)];
  const r = `if(eq(floor(mod(t,8)/2),0),${tons[0]},if(eq(floor(mod(t,8)/2),1),${tons[1]},if(eq(floor(mod(t,8)/2),2),${tons[2]},${tons[3]})))`;
  const e = `0.10*(sin(2*PI*${r}*t)+0.5*sin(2*PI*1.5*${r}*t)+0.35*sin(2*PI*2*${r}*t)+0.25*sin(2*PI*0.5*${r}*t))*(0.75+0.25*sin(2*PI*0.5*t))*min(1,mod(t,2)*6)` +
    `+0.55*sin(2*PI*52*t)*exp(-14*mod(t,0.5))+0.04*(2*random(0)-1)*exp(-45*mod(t+0.25,0.5))`;
  return ffmpeg(["-f", "lavfi", "-i", `aevalsrc=exprs='${e}|${e}':s=44100:d=${Math.ceil(segundos + 2)}`,
    "-af", "lowpass=f=4500,aecho=0.8:0.6:60:0.25,volume=0.9,afade=t=in:d=0.5", "-c:a", "libmp3lame", "-b:a", "160k", destino], 3 * 60e3).then(() => destino);
}

const PADRAO = { cortarPausas: true, legenda: true, corLegenda: "verde", zoom: true, trilha: "auto", logo: true, final: true, gancho: "", chamada: "Fale com a HERUPU", animacoes: [] };
const CORES_ASS = { verde: "&H005EC522&", amarela: "&H0015CCFA&", branca: "&H00FFFFFF&" };

// texto do campo "Comandos" -> opções
function lerComandos(texto, base) {
  const op = Object.assign({}, PADRAO, base || {}, { animacoes: [...((base && base.animacoes) || [])] });
  for (const bruta of String(texto || "").split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const a = linha.match(/^\/?animar\s+([a-z0-9-]+)\s*(.*)$/i);
    if (a) {
      const tipo = a[1].toLowerCase(); let resto = a[2].trim(), em = null;
      const t = resto.match(/^(?:aos?\s+|em\s+)?(?:(\d{1,2}):(\d{2})|(\d+(?:[.,]\d+)?)\s*s(?:eg(?:undos?)?)?)\b\s*(.*)$/i);
      if (t) { em = t[3] ? Number(t[3].replace(",", ".")) : Number(t[1]) * 60 + Number(t[2]); resto = t[4].trim(); }
      if (animacoes.NOMES.includes(tipo)) op.animacoes.push({ tipo, em, texto: resto.slice(0, 200) });
      else throw new Error(`Animação "${tipo}" não existe. Use: ${animacoes.NOMES.join(", ")}.`);
      continue;
    }
    const l = linha.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    let m;
    if ((m = linha.match(/^gancho\s*:\s*(.+)$/i))) op.gancho = m[1].trim().slice(0, 80);
    else if ((m = linha.match(/^chamada\s*:\s*(.+)$/i))) op.chamada = m[1].trim().slice(0, 40);
    else if (/sem trilha|sem musica/.test(l)) op.trilha = "nenhuma";
    else if (/sem cortes?|sem pausas?|nao cort/.test(l)) op.cortarPausas = false;
    else if (/sem zoom/.test(l)) op.zoom = false;
    else if (/sem legenda/.test(l)) op.legenda = false;
    else if (/sem (leao|final)/.test(l)) op.final = false;
    else if (/sem (logo|selo)/.test(l)) op.logo = false;
    else if ((m = l.match(/legenda (verde|amarela|branca)/))) op.corLegenda = m[1];
    else if ((m = l.match(/^trilha\s*:?\s*(.+)$/))) op.trilha = m[1].trim();
  }
  return op;
}

// pausas detectadas -> trechos falados que ficam (com um respiro de 0,12 s nas bordas)
function trechosFalados(silencios, dur, cortar) {
  if (!cortar || !silencios.length) return [{ s: 0, e: dur }];
  const respiro = 0.12, ficam = [];
  let ini = 0;
  for (const [a, b] of silencios) {
    const fim = Math.min(dur, a + respiro);
    if (fim - ini > 0.25) ficam.push({ s: ini, e: fim });
    ini = Math.max(ini, b - respiro);
  }
  if (dur - ini > 0.25) ficam.push({ s: ini, e: dur });
  const juntos = [];
  for (const t of ficam) {
    const u = juntos[juntos.length - 1];
    if (u && t.s - u.e < 0.08) u.e = t.e; else juntos.push(Object.assign({}, t));
  }
  while (juntos.length > 150) { // vídeo muito picotado: junta os trechos com a menor pausa entre eles
    let k = 0, menor = Infinity;
    for (let i = 1; i < juntos.length; i++) if (juntos[i].s - juntos[i - 1].e < menor) { menor = juntos[i].s - juntos[i - 1].e; k = i; }
    juntos[k - 1].e = juntos[k].e; juntos.splice(k, 1);
  }
  return juntos.length ? juntos : [{ s: 0, e: dur }];
}
// tempo do vídeo bruto <-> tempo do vídeo editado
function paraEditado(t, trechos) {
  let acc = 0;
  for (const tr of trechos) { if (t >= tr.s && t <= tr.e) return acc + (t - tr.s); acc += tr.e - tr.s; }
  return null;
}
function paraBruto(t, trechos) {
  let acc = 0;
  for (const tr of trechos) { const d = tr.e - tr.s; if (t <= acc + d) return tr.s + (t - acc); acc += d; }
  return trechos.length ? trechos[trechos.length - 1].e : 0;
}
function inicioDoTrecho(n, trechos) { let acc = 0; for (let i = 0; i < Math.min(n, trechos.length); i++) acc += trechos[i].e - trechos[i].s; return acc; }

// legenda palavra por palavra (.ass): blocos de até 3 palavras, a palavra falada em destaque
function legendaAss(palavras, cor) {
  const destaque = CORES_ASS[cor] || CORES_ASS.verde, branca = cor === "branca";
  const limpa = (p) => p.replace(/[{}\\]/g, "").replace(/[,.;:…]+$/g, "").toUpperCase();
  const blocos = []; let atual = [];
  palavras.forEach((w, i) => {
    const ant = palavras[i - 1];
    const quebra = atual.length >= 3 || (atual.length && (w.i - ant.f > 0.4 || /[.!?…]$/.test(ant.p) || (atual.map((x) => x.p).join(" ") + " " + w.p).length > 20));
    if (quebra) { blocos.push(atual); atual = []; }
    atual.push(w);
  });
  if (atual.length) blocos.push(atual);
  const linhas = [];
  blocos.forEach((bl, b) => {
    const prox = blocos[b + 1];
    bl.forEach((w, k) => {
      const ini = w.i;
      let fim = k < bl.length - 1 ? bl[k + 1].i : w.f + 0.25;
      if (prox) fim = Math.min(fim, prox[0].i);
      if (fim - ini < 0.05) fim = ini + 0.05;
      const txt = bl.map((x, j) => j === k && !branca ? `{\\c${destaque}\\fscx108\\fscy108}${limpa(x.p)}{\\c&H00FFFFFF&\\fscx100\\fscy100}` : limpa(x.p)).join(" ");
      linhas.push(`Dialogue: 0,${ts(ini)},${ts(fim)},L,,0,0,0,,${txt}`);
    });
  });
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: L,Poppins,86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,7,3,2,70,70,540,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${linhas.join("\n")}
`;
}

// camadas por cima do vídeo (fundo transparente)
const svgSelo = () => `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><style>.m{font-family:Poppins;font-size:40px;font-weight:800;fill:#fff;paint-order:stroke;stroke:#000;stroke-width:6px}</style>
  <clipPath id="r"><rect x="60" y="70" width="92" height="92" rx="22"/></clipPath>${LEAO ? `<image href="${LEAO}" x="60" y="70" width="92" height="92" clip-path="url(#r)"/>` : ""}<text x="172" y="130" class="m">HERUPU</text></svg>`;
function svgGancho(texto) {
  const ls = quebrar(texto, 16).slice(0, 3); let y = 330, t = "";
  for (const l of ls) { t += `<text x="540" y="${y}" text-anchor="middle" class="t">${esc(l)}</text>`; y += 104; }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><style>.t{font-family:Poppins;font-size:90px;font-weight:800;fill:#fff;paint-order:stroke;stroke:#000;stroke-width:12px;stroke-linejoin:round}</style>
    <rect x="70" y="240" width="940" height="${ls.length * 104 + 50}" rx="28" fill="#22c55e" opacity=".9"/>${t}</svg>`;
}
function svgFinal(chamada) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">
  <style>.c{font-family:Poppins;font-size:52px;font-weight:800;fill:#0b1020}.m{font-family:Poppins;font-size:50px;font-weight:800;fill:#22c55e;letter-spacing:6px}</style>
  <defs><radialGradient id="g" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#145c43"/><stop offset=".7" stop-color="#0b1020"/></radialGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  ${MASCOTE ? `<image href="${MASCOTE}" x="140" y="300" width="800" height="1300" preserveAspectRatio="xMidYMax meet"/>` : ""}
  <text x="540" y="250" text-anchor="middle" class="m">LEÃO HERUPU</text>
  <rect x="80" y="1660" width="920" height="130" rx="28" fill="#22c55e"/><text x="540" y="1745" text-anchor="middle" class="c">${esc(chamada)}</text></svg>`;
}

module.exports = function criarEditor({ DIR_DADOS, DIR_MIDIA, iaJson, falarMp3, buscarBanco, chavesBanco, contexto }) {
  const DIR = path.join(DIR_DADOS, "editor"), DIR_TRILHAS = path.join(DIR, "trilhas"), ARQ = path.join(DIR, "trabalhos.json");
  fs.mkdirSync(DIR_TRILHAS, { recursive: true });
  let trabalhos = [];
  try { trabalhos = JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch { /* primeira vez */ }
  const salvar = () => fs.writeFileSync(ARQ, JSON.stringify(trabalhos.slice(0, 30), null, 1));
  const achar = (id) => trabalhos.find((t) => t.id === id);
  const pasta = (t) => path.join(DIR, t.id);
  const publico = (t) => t && { id: t.id, status: t.status, etapa: t.etapa, avisos: t.avisos, erro: t.erro, criadoEm: t.criadoEm, terminouEm: t.terminouEm,
    comandos: t.comandos, video: t.video, quadros: t.quadros, legenda: t.legenda, gancho: t.gancho, duracaoBruto: t.duracaoBruto, duracaoFinal: t.duracaoFinal, cortes: t.cortes,
    modo: t.modo || "enviado", tema: t.tema, roteiro: t.roteiro ? t.roteiro.cenas.map((c) => c.fala) : null };

  // fila: um vídeo por vez (o servidor não tem placa de vídeo)
  let fila = Promise.resolve();
  const enfileirar = (t) => { t.status = "fila"; t.etapa = "Na fila"; salvar(); fila = fila.then(() => processar(t)).catch(() => { /* registrado no trabalho */ }); };
  for (const t of trabalhos) if (["fila", "processando"].includes(t.status) && (t.modo === "gerado" || fs.existsSync(path.join(pasta(t), "bruto")))) enfileirar(t);

  const etapa = (t, texto) => { t.etapa = texto; salvar(); console.log("[HERUPU] editor", t.id.slice(0, 6), texto); };

  async function transcrever(t, wav) {
    const cache = path.join(pasta(t), "transcricao.json");
    if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, "utf8"));
    const py = [process.env.EDITOR_PYTHON, "/opt/herupu-whisper/bin/python3", "python3"].filter(Boolean).find((p) => p === "python3" || fs.existsSync(p));
    const args = [path.join(__dirname, "ferramentas", "transcrever.py"), wav, process.env.EDITOR_WHISPER_MODELO || "small"];
    if (t.roteiro) { const ref = path.join(pasta(t), "roteiro.txt"); fs.writeFileSync(ref, t.roteiro.cenas.map((c) => c.fala).join(" ")); args.push(ref); }
    const r = await new Promise((ok) => execFile(py, args,
      { timeout: 30 * 60e3, maxBuffer: 32 * 1024 * 1024 }, (e, o, err) => ok(e ? { erro: String(err || e.message).split("\n").filter(Boolean).pop() } : { saida: o })));
    if (r.erro) throw new Error(r.erro);
    const j = JSON.parse(r.saida);
    fs.writeFileSync(cache, JSON.stringify(j));
    return j;
  }
  async function silencios(wav) {
    const db = process.env.EDITOR_SILENCIO_DB || "-35", seg = process.env.EDITOR_SILENCIO_SEG || "0.5";
    const saida = await new Promise((ok) => execFile("ffmpeg", ["-hide_banner", "-i", wav, "-af", `silencedetect=noise=${db}dB:d=${seg}`, "-f", "null", "-"],
      { timeout: 5 * 60e3, maxBuffer: 32 * 1024 * 1024 }, (_e, _o, err) => ok(String(err || ""))));
    const lista = []; let ini = null;
    for (const l of saida.split("\n")) {
      const a = l.match(/silence_start:\s*([\d.]+)/), b = l.match(/silence_end:\s*([\d.]+)/);
      if (a) ini = Number(a[1]);
      if (b && ini !== null) { lista.push([ini, Number(b[1])]); ini = null; }
    }
    if (ini !== null) lista.push([ini, Infinity]);
    return lista;
  }
  function escolherTrilha(op) {
    if (op.trilha === "nenhuma") return null;
    const todas = fs.readdirSync(DIR_TRILHAS).filter((f) => /\.mp3$/.test(f));
    if (!todas.length) return null;
    const pedida = todas.find((f) => f === op.trilha || f === op.trilha + ".mp3");
    return path.join(DIR_TRILHAS, pedida || todas[Math.floor(Math.random() * todas.length)]);
  }

  async function processar(t) {
    const d = pasta(t), bruto = path.join(d, "bruto"), norm = path.join(d, "norm.mp4"), wav = path.join(d, "audio.wav");
    t.status = "processando"; t.avisos = []; t.erro = null; salvar();
    try {
      const op = lerComandos(t.comandos, t.opcoes);
      if (t.modo === "gerado") {
        op.cortarPausas = false; op.zoom = false;
        if (!fs.existsSync(bruto)) await montarGerado(t, bruto);
        if (!(t.opcoes && t.opcoes.chamada) && t.roteiro && t.roteiro.chamada) op.chamada = t.roteiro.chamada;
      }
      // 1. 9:16
      if (!fs.existsSync(norm)) {
        etapa(t, "Ajustando o vídeo para 9:16");
        const som = await temAudio(bruto);
        await ffmpeg(["-i", bruto, ...(som ? [] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]), "-t", "180",
          "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuv420p",
          ...(som ? [] : ["-map", "0:v", "-map", "1:a", "-shortest"]),
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "192k", norm]);
        await ffmpeg(["-i", norm, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav]);
      }
      const dur = await duracao(norm);
      t.duracaoBruto = Math.round(dur);
      if (t.duracaoBruto >= 180) t.avisos.push("Vídeo maior que 3 min: usei só os 3 primeiros minutos.");

      // 2. transcrição
      let palavras = [];
      if (op.legenda || op.animacoes.length || op.zoom) {
        etapa(t, "Ouvindo o vídeo (transcrição)");
        try { palavras = (await transcrever(t, wav)).palavras || []; }
        catch (e) { t.avisos.push("Sem legenda: a transcrição falhou (" + e.message.slice(0, 120) + "). Confira a instalação do faster-whisper."); }
      }

      // 3. pausas
      etapa(t, "Cortando as pausas");
      const sil = (await silencios(wav)).map(([a, b]) => [a, Math.min(b, dur)]);
      const trechos = trechosFalados(sil, dur, op.cortarPausas);
      const durFinal = trechos.reduce((s, x) => s + x.e - x.s, 0);
      t.cortes = Math.max(0, trechos.length - 1);
      const palavrasEd = [];
      for (const w of palavras) {
        // palavra que começa um pouco antes do corte conta para o trecho em que ela termina
        const tr = trechos.find((x) => w.i >= x.s && w.i <= x.e) || trechos.find((x) => w.f > x.s + 0.05 && w.i < x.e);
        if (!tr) continue;
        const ini = Math.max(w.i, tr.s), i = paraEditado(ini, trechos);
        palavrasEd.push({ p: w.p, i, f: i + Math.max(0.05, Math.min(w.f, tr.e) - ini) });
      }

      // 4. IA: gancho, legenda do post, zoom e textos das animações
      etapa(t, "IA escolhendo gancho, zoom e textos");
      const textoTrecho = (tr) => palavras.filter((w) => w.f > tr.s + 0.05 && w.i < tr.e).map((w) => w.p).join(" ");
      let plano = {};
      if (t.modo === "gerado") plano = { gancho: t.roteiro.gancho, legenda: t.roteiro.legenda };
      else if (palavras.length) {
        try {
          plano = await iaJson(
            "Você é o editor de Reels da HERUPU (energia solar, segurança eletrônica, serviços técnicos e a plataforma de chamados com técnicos no Brasil todo). " +
            "Recebe a transcrição de um vídeo gravado pelo dono, dividida em trechos numerados. Escreva em português do Brasil, tom humano e direto, sem inventar números ou promessas. " +
            "Responda só JSON: {\"gancho\": \"frase curta para a tela nos 3 primeiros segundos, até 6 palavras\", \"legenda\": \"legenda do post com chamada e até 5 hashtags\", " +
            "\"zoom\": [números dos trechos com as frases mais fortes, no máximo um terço deles], " +
            "\"animacoes\": [{\"n\": índice da animação pedida, \"trecho\": número do trecho onde ela entra, \"texto\": \"texto da animação\"}]}. " +
            "Formato do texto por animação: mapa-rota = \"Título · detalhe\"; jornal = manchete curta; lista e desmonta = \"Título: item; item; item\" (até 5 itens curtos); pagina-3d = frase curta.",
            "Trechos:\n" + trechos.map((tr, i) => `${i}: ${textoTrecho(tr) || "(sem fala)"}`).join("\n").slice(0, 9000) +
            "\n\nAnimações pedidas: " + JSON.stringify(op.animacoes.map((a, n) => ({ n, tipo: a.tipo, texto: a.texto || "(escreva)", tempo: a.em === null ? "(escolha o trecho)" : a.em }))),
            0.6);
        } catch (e) { t.avisos.push(e.message.slice(0, 120) + " Segui com o padrão (zoom alternado, textos dos comandos)."); }
      }
      t.gancho = op.gancho || String(plano.gancho || "").slice(0, 80);
      t.legenda = String(plano.legenda || "").slice(0, 2200);
      let zoom = new Set();
      if (op.zoom && trechos.length > 1) {
        const pedidos = (Array.isArray(plano.zoom) ? plano.zoom : []).map(Number).filter((n) => n >= 0 && n < trechos.length);
        zoom = new Set(pedidos.length ? pedidos : trechos.map((_, i) => i).filter((i) => i % 2 === 1)); // sem IA: alterna a cada corte
      }

      // 5. animações /animar
      const insertos = [];
      if (op.animacoes.length) {
        etapa(t, "Desenhando as animações");
        const doPlano = Array.isArray(plano.animacoes) ? plano.animacoes : [];
        const DUR = 3;
        op.animacoes.forEach((a, n) => {
          const p = doPlano.find((x) => Number(x.n) === n) || {};
          let ini = a.em !== null && a.em !== undefined ? a.em
            : Number.isInteger(Number(p.trecho)) ? inicioDoTrecho(Number(p.trecho), trechos) + 0.2
              : (durFinal * (n + 1)) / (op.animacoes.length + 1);
          insertos.push({ tipo: a.tipo, texto: a.texto || String(p.texto || "").slice(0, 200), ini, dur: DUR });
        });
        insertos.sort((a, b) => a.ini - b.ini);
        let livre = 0.6;
        for (const ins of insertos) { ins.ini = Math.max(ins.ini, livre); livre = ins.ini + ins.dur + 0.4; }
        for (let k = insertos.length - 1; k >= 0; k--) {
          if (insertos[k].ini + insertos[k].dur > durFinal - 0.3) { t.avisos.push(`A animação ${insertos[k].tipo} não coube no fim do vídeo e ficou de fora.`); insertos.splice(k, 1); }
        }
        for (const [k, ins] of insertos.entries()) {
          let foto = "";
          if (/jornal|pagina-3d/.test(ins.tipo)) {
            const jpg = path.join(d, `foto${k}.jpg`);
            await ffmpeg(["-ss", paraBruto(ins.ini + 1, trechos).toFixed(2), "-i", norm, "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "4", jpg]).catch(() => { /* sem foto */ });
            if (fs.existsSync(jpg)) foto = "data:image/jpeg;base64," + fs.readFileSync(jpg).toString("base64");
          }
          ins.arquivo = path.join(d, `anim${k}.mp4`);
          await animacoes.gravar(ins.tipo, { texto: ins.texto, foto }, ins.arquivo, ins.dur);
        }
      }

      // 6. montagem: cortes + zoom + legenda + selo + gancho + animações
      etapa(t, `Montando (${trechos.length} trechos, ${insertos.length} animações)`);
      const entradas = ["-i", norm], grafo = [];
      trechos.forEach((tr, i) => {
        const z = zoom.has(i) ? ",scale=1242:2208,crop=1080:1920" : "";
        const len = tr.e - tr.s;
        grafo.push(`[0:v]trim=start=${tr.s.toFixed(3)}:end=${tr.e.toFixed(3)},setpts=PTS-STARTPTS${z}[v${i}]`);
        grafo.push(`[0:a]atrim=start=${tr.s.toFixed(3)}:end=${tr.e.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, len - 0.03).toFixed(3)}:d=0.03[a${i}]`);
      });
      grafo.push(trechos.map((_, i) => `[v${i}][a${i}]`).join("") + `concat=n=${trechos.length}:v=1:a=1[vc][voz]`);
      let atual = "vc", n = 1;
      if (op.legenda && palavrasEd.length) {
        const ass = path.join(d, "legenda.ass");
        fs.writeFileSync(ass, legendaAss(palavrasEd, op.corLegenda));
        grafo.push(`[${atual}]ass=filename=${ass}:fontsdir=${MARCA}[vs]`); atual = "vs";
      }
      if (op.logo) {
        const p = path.join(d, "selo.png"); fs.writeFileSync(p, png(svgSelo())); entradas.push("-i", p);
        grafo.push(`[${atual}][${n}:v]overlay=0:0[vl]`); atual = "vl"; n++;
      }
      if (t.gancho) {
        const p = path.join(d, "gancho.png"); fs.writeFileSync(p, png(svgGancho(t.gancho))); entradas.push("-i", p);
        grafo.push(`[${atual}][${n}:v]overlay=0:0:enable='between(t,0,2.8)'[vg]`); atual = "vg"; n++;
      }
      insertos.forEach((ins, k) => {
        entradas.push("-itsoffset", ins.ini.toFixed(3), "-i", ins.arquivo);
        grafo.push(`[${atual}][${n}:v]overlay=0:0:eof_action=pass:enable='between(t,${ins.ini.toFixed(3)},${(ins.ini + ins.dur).toFixed(3)})'[vi${k}]`);
        atual = `vi${k}`; n++;
      });
      grafo.push(`[${atual}]setsar=1,format=yuv420p[vout]`);
      const script = path.join(d, "grafo.txt"), principal = path.join(d, "principal.mp4");
      fs.writeFileSync(script, grafo.join(";\n"));
      await ffmpeg([...entradas, "-filter_complex_script", script, "-map", "[vout]", "-map", "[voz]", "-r", "30",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "192k", principal]);

      // 7. Leão HERUPU no fim + trilha + volume padrão de Reels
      etapa(t, "Trilha, Leão HERUPU e acabamento");
      const partes = ["-i", principal], g2 = [];
      let blocos = 1;
      if (op.final) {
        const p = path.join(d, "final.png"), fim = path.join(d, "final.mp4");
        fs.writeFileSync(p, png(svgFinal(op.chamada || PADRAO.chamada)));
        await ffmpeg(["-loop", "1", "-i", p, "-f", "lavfi", "-t", "2.6", "-i", "anullsrc=r=44100:cl=stereo",
          "-vf", "scale=2160:3840,zoompan=z='min(zoom+0.0008,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=78:s=1080x1920:fps=30,setsar=1,format=yuv420p",
          "-t", "2.6", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-shortest", fim]);
        partes.push("-i", fim); blocos = 2;
      }
      g2.push(Array.from({ length: blocos }, (_, i) => `[${i}:v][${i}:a]`).join("") + `concat=n=${blocos}:v=1:a=1[v][vz]`);
      const total = durFinal + (op.final ? 2.6 : 0);
      let trilha = escolherTrilha(op);
      if (!trilha && op.trilha !== "nenhuma") trilha = await gerarTrilha(path.join(d, "trilha.mp3"), total).catch(() => null);
      if (trilha) {
        partes.push("-stream_loop", "-1", "-i", trilha);
        g2.push(`[vz]asplit=2[vz1][vz2];[${blocos}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.32[m];` +
          `[m][vz1]sidechaincompress=threshold=0.03:ratio=10:attack=15:release=350[md];` +
          `[vz2][md]amix=inputs=2:duration=first:dropout_transition=0,volume=2,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[mix]`);
      } else g2.push(`[vz]anull[mix]`);
      g2.push(`[mix]loudnorm=I=-15:TP=-1.5:LRA=11,aresample=44100[a]`);
      const arq = hex() + ".mp4";
      await ffmpeg([...partes, "-filter_complex", g2.join(";"), "-map", "[v]", "-map", "[a]", "-t", total.toFixed(2),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "160k", "-movflags", "+faststart", path.join(DIR_MIDIA, arq)]);

      // 8. quadros para a IA do post e prévia
      const quadros = [];
      for (const fr of [0.15, 0.5, 0.8]) {
        const q = hex() + ".jpg";
        await ffmpeg(["-ss", (durFinal * fr).toFixed(2), "-i", path.join(DIR_MIDIA, arq), "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "4", path.join(DIR_MIDIA, q)]).catch(() => { /* ok */ });
        if (fs.existsSync(path.join(DIR_MIDIA, q))) quadros.push(q);
      }
      if (t.video && t.video.arquivo) fs.rm(path.join(DIR_MIDIA, t.video.arquivo), () => {}); // refeito: apaga a versão anterior
      Object.assign(t, { status: "pronto", etapa: "Pronto", video: { arquivo: arq, url: "/midia/" + arq }, quadros, duracaoFinal: Math.round(total), terminouEm: new Date().toISOString() });
      salvar();
      limparAntigos();
    } catch (e) {
      Object.assign(t, { status: "erro", etapa: "Erro", erro: e.message.slice(0, 400) });
      salvar();
      console.log("[HERUPU] editor erro:", e.message);
    }
  }
  // ------------------------------------------------------------ vídeo 100% gerado pela IA (sem enviar vídeo nem música)
  async function montarGerado(t, destino) {
    if (!falarMp3) throw new Error("Voz do Antonio indisponível no servidor.");
    const d = pasta(t), chaves = chavesBanco ? chavesBanco() : {}, temBanco = Boolean(buscarBanco && (chaves.pixabay || chaves.pexels));
    if (!t.roteiro) {
      etapa(t, "IA escrevendo o roteiro");
      const seg = t.duracaoAlvo || 30, nCenas = Math.max(4, Math.round(seg / 6)), palavras = Math.round(seg * 2.3);
      const r = await iaJson(
        (contexto ? contexto() + "\n" : "") +
        "Você é o roteirista de Reels da HERUPU (empresa de Macapá-AP: energia solar, segurança eletrônica, controle de acesso, automação, elétrica, TI e sistemas, " +
        "e a plataforma de chamados com técnicos no Brasil todo). Escreva em português do Brasil, fala natural para ser narrada, sem cara de IA, " +
        "sem inventar preços, números ou promessas que não estejam no contexto. O Leão HERUPU é a marca. " +
        "Responda só JSON: {\"gancho\": \"até 6 palavras para a tela nos 3 primeiros segundos\", \"legenda\": \"legenda do post com chamada e até 5 hashtags\", " +
        "\"chamada\": \"chamada final curta, até 30 caracteres\", \"cenas\": [{\"fala\": \"o que o narrador diz (1 ou 2 frases)\", \"visual\": \"...\", \"texto\": \"...\", \"busca\": \"...\"}]}. " +
        `Faça ${nCenas} cenas e cerca de ${palavras} palavras de fala no total. A primeira cena é o gancho (prende nos 2 primeiros segundos); a última chama para a ação. ` +
        "Visual de cada cena (varie, não repita o mesmo seguido): " +
        (temBanco ? "\"video\" = vídeo real de banco grátis, com \"busca\" em inglês descrevendo a cena (ex.: electrician working house); use em pelo menos 2 cenas; " : "") +
        "\"frase\" = palavras grandes na tela, \"texto\" curto com 1 palavra-chave entre *asteriscos*; " +
        "\"mapa-rota\" = mapa com técnico a caminho, \"texto\" = \"Título · detalhe\"; \"lista\" = \"Título: item; item; item\"; " +
        "\"desmonta\" = partes de algo se separando, \"Título: parte; parte; parte\"; \"jornal\" = manchete curta; \"pagina-3d\" = celular com o app, frase curta.",
        `Tema do vídeo: ${t.tema}`, 0.85);
      const cenas = (Array.isArray(r.cenas) ? r.cenas : []).filter((c) => c && typeof c.fala === "string" && c.fala.trim()).slice(0, 12)
        .map((c) => ({ fala: c.fala.trim().slice(0, 300), visual: String(c.visual || "frase"), texto: String(c.texto || "").slice(0, 200), busca: String(c.busca || "").slice(0, 80) }));
      if (cenas.length < 2) throw new Error("A IA não devolveu um roteiro válido. Toque em Gerar de novo.");
      t.roteiro = { gancho: String(r.gancho || "").slice(0, 80), legenda: String(r.legenda || "").slice(0, 2200), chamada: String(r.chamada || "").slice(0, 40), cenas };
      salvar();
    }
    const partes = [];
    for (const [i, c] of t.roteiro.cenas.entries()) {
      etapa(t, `Narrando e desenhando as cenas (${i + 1}/${t.roteiro.cenas.length})`);
      const voz = path.join(d, `g${i}.mp3`), visual = path.join(d, `gv${i}.mp4`), cena = path.join(d, `g${i}.mp4`);
      try { fs.writeFileSync(voz, await falarMp3(c.fala)); } catch (e) { throw new Error("A voz do Antonio não respondeu agora (" + e.message.slice(0, 80) + "). Tente de novo em instantes."); }
      const dur = (await duracao(voz)) + 0.35;
      let feito = false;
      if (c.visual === "video" && temBanco && c.busca) {
        const f = await buscarBanco(c.busca, chaves, d, i).catch(() => null);
        if (f && f.tipo === "video") {
          await ffmpeg(["-stream_loop", "-1", "-i", f.arq, "-t", dur.toFixed(2), "-an", "-vf",
            "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,eq=brightness=-0.05,format=yuv420p",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", visual]).then(() => { feito = true; }).catch(() => { /* usa animação */ });
        } else if (f && f.tipo === "foto") {
          const fr = Math.ceil(dur * 30);
          await ffmpeg(["-loop", "1", "-i", f.arq, "-t", dur.toFixed(2), "-vf",
            `scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,zoompan=z='min(zoom+0.0009,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${fr}:s=1080x1920:fps=30,setsar=1,format=yuv420p`,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", visual]).then(() => { feito = true; }).catch(() => { /* usa animação */ });
        }
      }
      if (!feito) {
        const tipo = animacoes.NOMES.includes(c.visual) && c.visual !== "video" ? c.visual : "frase";
        await animacoes.gravar(tipo, { texto: c.texto || c.fala, foto: "" }, visual, dur);
      }
      await ffmpeg(["-i", visual, "-i", voz, "-filter_complex", "[1:a]aresample=44100,apad[a]", "-map", "0:v", "-map", "[a]", "-t", dur.toFixed(2),
        "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "192k", cena]);
      partes.push(cena);
    }
    const lista = path.join(d, "cenas.txt");
    fs.writeFileSync(lista, partes.map((p) => `file '${p}'`).join("\n"));
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", "-f", "mp4", destino]);
  }
  function gerar(tema, segundos, comandos, opcoes) {
    tema = String(tema || "").trim().slice(0, 300);
    if (tema.length < 3) throw new Error("Escreva o tema do vídeo (ex.: o nome do serviço ou do chamado).");
    const c = String(comandos || "").slice(0, 3000);
    lerComandos(c, opcoes || {});
    const t = { id: hex(), criadoEm: new Date().toISOString(), modo: "gerado", tema, duracaoAlvo: [30, 45, 60].includes(Number(segundos)) ? Number(segundos) : 30,
      status: "fila", etapa: "Na fila", avisos: [], comandos: c, opcoes: limparOpcoes(opcoes) };
    fs.mkdirSync(pasta(t), { recursive: true });
    trabalhos.unshift(t); enfileirar(t);
    return publico(t);
  }
  async function sugerirTemas(foco) {
    const r = await iaJson((contexto ? contexto() + "\n" : "") +
      "Você cria pautas de Reels para a HERUPU (energia solar, segurança eletrônica, controle de acesso, automação, elétrica, TI, sistemas e a plataforma de chamados com técnicos no Brasil todo). " +
      "Responda só JSON: {\"temas\": [6 temas curtos e diferentes entre si, cada um com até 12 palavras, com potencial de alcance e que levem a cliente ou técnico novo]}.",
      "Foco pedido: " + (String(foco || "").slice(0, 200) || "variado, misturando captação de técnicos, captação de clientes e os serviços da HERUPU"), 1);
    return (Array.isArray(r.temas) ? r.temas : []).map((x) => String(x).slice(0, 120)).filter(Boolean).slice(0, 6);
  }

  function limparAntigos() {
    for (const t of trabalhos.slice(20)) fs.rm(pasta(t), { recursive: true, force: true }, () => {});
    trabalhos = trabalhos.slice(0, 20); salvar();
  }

  // POST /api/mkt/editor/enviar?comandos=...  (corpo = o arquivo de vídeo)
  function receberVideo(req, res, enviarJson) {
    const u = new URL(req.url, "http://x");
    const comandos = String(u.searchParams.get("comandos") || "").slice(0, 3000);
    let opcoes;
    try { opcoes = JSON.parse(u.searchParams.get("opcoes") || "{}"); lerComandos(comandos, opcoes); }
    catch (e) { req.resume(); return enviarJson(res, 400, { erro: e.message }); }
    const t = { id: hex(), criadoEm: new Date().toISOString(), status: "enviando", etapa: "Recebendo o vídeo", avisos: [], comandos, opcoes: limparOpcoes(opcoes) };
    fs.mkdirSync(pasta(t), { recursive: true });
    const destino = path.join(pasta(t), "bruto"), out = fs.createWriteStream(destino);
    let tam = 0, cancelado = false;
    req.on("data", (p) => { tam += p.length; if (tam > 600 * 1024 * 1024 && !cancelado) { cancelado = true; req.destroy(); out.destroy(); fs.rm(pasta(t), { recursive: true, force: true }, () => {}); enviarJson(res, 413, { erro: "Vídeo maior que 600 MB." }); } });
    req.pipe(out);
    out.on("finish", () => {
      if (cancelado) return;
      if (tam < 1000) { fs.rm(pasta(t), { recursive: true, force: true }, () => {}); return enviarJson(res, 400, { erro: "Arquivo vazio." }); }
      trabalhos.unshift(t); enfileirar(t);
      enviarJson(res, 200, publico(t));
    });
  }
  function limparOpcoes(o) {
    const op = {};
    for (const k of ["cortarPausas", "legenda", "zoom", "logo", "final"]) if (typeof (o || {})[k] === "boolean") op[k] = o[k];
    if (CORES_ASS[(o || {}).corLegenda]) op.corLegenda = o.corLegenda;
    if (typeof (o || {}).trilha === "string") op.trilha = o.trilha.slice(0, 80);
    if (typeof (o || {}).chamada === "string" && o.chamada.trim()) op.chamada = o.chamada.trim().slice(0, 40);
    return op;
  }
  // refaz com outros comandos/opções, sem enviar o vídeo de novo (a transcrição fica guardada)
  function refazer(id, comandos, opcoes) {
    const t = achar(id);
    if (!t || !(fs.existsSync(path.join(pasta(t), "bruto")) || (t.modo === "gerado" && fs.existsSync(pasta(t))))) throw new Error("Esse vídeo não está mais no servidor. Envie ou gere de novo.");
    if (["fila", "processando"].includes(t.status)) throw new Error("Esse vídeo ainda está sendo editado.");
    const c = typeof comandos === "string" ? comandos.slice(0, 3000) : t.comandos;
    lerComandos(c, opcoes || {});
    t.comandos = c; if (opcoes) t.opcoes = limparOpcoes(opcoes);
    enfileirar(t);
    return publico(t);
  }

  // trilhas (músicas sem direitos autorais) em dados/editor/trilhas
  function receberTrilha(req, res, enviarJson) {
    const u = new URL(req.url, "http://x");
    const nome = String(u.searchParams.get("nome") || "trilha").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trilha";
    const tmp = path.join(DIR, hex() + ".envio"), out = fs.createWriteStream(tmp);
    let tam = 0, cancelado = false;
    req.on("data", (p) => { tam += p.length; if (tam > 40 * 1024 * 1024 && !cancelado) { cancelado = true; req.destroy(); out.destroy(); fs.rm(tmp, () => {}); enviarJson(res, 413, { erro: "Música maior que 40 MB." }); } });
    req.pipe(out);
    out.on("finish", () => {
      if (cancelado) return;
      const destino = path.join(DIR_TRILHAS, nome + ".mp3");
      ffmpeg(["-i", tmp, "-vn", "-t", "600", "-ac", "2", "-ar", "44100", "-b:a", "160k", destino], 5 * 60e3)
        .then(() => enviarJson(res, 200, { trilhas: listarTrilhas() }))
        .catch(() => enviarJson(res, 400, { erro: "Não consegui ler essa música. Envie MP3 ou M4A." }))
        .finally(() => fs.rm(tmp, () => {}));
    });
  }
  const listarTrilhas = () => fs.readdirSync(DIR_TRILHAS).filter((f) => /\.mp3$/.test(f)).map((f) => f.replace(/\.mp3$/, ""));
  function excluirTrilha(nome) { const f = path.join(DIR_TRILHAS, path.basename(String(nome || "")) + ".mp3"); if (fs.existsSync(f)) fs.rmSync(f); return listarTrilhas(); }

  return {
    receberVideo, receberTrilha, refazer, listarTrilhas, excluirTrilha, gerar, sugerirTemas,
    estado: (id) => publico(achar(String(id || ""))),
    lista: () => trabalhos.slice(0, 20).map(publico),
    animacoes: animacoes.NOMES, lerComandos,
  };
};
module.exports.lerComandos = lerComandos;
module.exports.trechosFalados = trechosFalados;
