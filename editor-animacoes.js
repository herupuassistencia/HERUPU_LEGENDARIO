/*
 * HERUPU LEGENDÁRIO — Editor IA: animações dos comandos /animar.
 * Cada animação é um desenho SVG calculado quadro a quadro (t vai de 0 a 1),
 * transformado em PNG pelo resvg e em vídeo pelo ffmpeg. Grátis, sem navegador e sem Claude.
 *
 *   /animar mapa-rota   mapa com a rota do técnico até o cliente + cartão "a caminho"
 *   /animar jornal      página de jornal com a manchete e uma foto do próprio vídeo
 *   /animar lista       título + itens entrando um a um (separe com ;)
 *   /animar desmonta    vista explodida: camadas se separando, cada uma com nome (separe com ;)
 *   /animar pagina-3d   celular inclinado mostrando a cena do vídeo, com frase por cima
 */
"use strict";
const fs = require("fs"), path = require("path");
const { spawn } = require("child_process");
const { Resvg } = require("@resvg/resvg-js");

const W = 1080, H = 1920, FPS = 30;
const VERDE = "#22c55e", NOITE = "#0b1020";
const FONTES = ["Poppins-Bold.ttf", "Poppins-ExtraBold.ttf", "Poppins-SemiBold.ttf"].map((f) => path.join(__dirname, "marca", f)).filter((f) => fs.existsSync(f));
const lerBase64 = (arq) => { try { return "data:image/jpeg;base64," + fs.readFileSync(path.join(__dirname, "marca", arq)).toString("base64"); } catch { return ""; } };
const LEAO = lerBase64("leao.jpg");

const lim = (x) => Math.max(0, Math.min(1, x));
const faixa = (t, a, b) => lim((t - a) / (b - a));
const suave = (x) => 1 - Math.pow(1 - lim(x), 3);                 // desacelera no fim
const mola = (x) => { x = lim(x); return 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2); }; // passa um pouco e volta
const esc = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function quebrar(texto, max) {
  const linhas = []; let atual = "";
  for (const p of String(texto || "").split(/\s+/).filter(Boolean)) {
    if ((atual + " " + p).trim().length > max && atual) { linhas.push(atual); atual = p; } else atual = (atual + " " + p).trim();
  }
  if (atual) linhas.push(atual);
  return linhas;
}
// "Título: item 1; item 2; item 3" -> { titulo, itens }
function partes(texto) {
  let t = String(texto || "").trim(), titulo = "";
  const m = t.match(/^([^:;|]{2,60}):\s*(.+)$/);
  if (m) { titulo = m[1].trim(); t = m[2]; }
  let itens = t.split(/\s*[;|\n]\s*/).map((x) => x.trim()).filter(Boolean);
  if (itens.length === 1 && /,/.test(itens[0])) itens = itens[0].split(/\s*,\s*/).filter(Boolean);
  return { titulo, itens };
}
const estilo = `<style>.b{font-family:Poppins;font-weight:800}.s{font-family:Poppins;font-weight:600}</style>`;
const selo = (op = 1) => LEAO ? `<g opacity="${op}"><clipPath id="sl"><rect x="60" y="70" width="92" height="92" rx="22"/></clipPath>
  <image href="${LEAO}" x="60" y="70" width="92" height="92" clip-path="url(#sl)"/><text x="172" y="130" class="b" font-size="40" fill="#fff">HERUPU</text></g>` : "";
const svg = (corpo, fundo = NOITE) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${estilo}<rect width="100%" height="100%" fill="${fundo}"/>${corpo}</svg>`;

// ------------------------------------------------------------ mapa-rota
const ROTA = [[180, 1560], [180, 1300], [420, 1300], [420, 780], [660, 780], [660, 520], [900, 520], [900, 300]];
const trechos = ROTA.slice(1).map((p, i) => Math.hypot(p[0] - ROTA[i][0], p[1] - ROTA[i][1]));
const TOTAL = trechos.reduce((a, b) => a + b, 0);
function pontoNaRota(p) {
  let d = p * TOTAL;
  for (let i = 0; i < trechos.length; i++) {
    if (d <= trechos[i]) { const a = ROTA[i], b = ROTA[i + 1], f = d / trechos[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
    d -= trechos[i];
  }
  return ROTA[ROTA.length - 1];
}
function mapaRota(t, { texto }) {
  const { titulo, itens } = partes(String(texto || "").replace(/\s*·\s*/g, ";"));
  const linha1 = titulo || itens[0] || "Técnico a caminho", linha2 = titulo ? itens.join(" · ") : itens.slice(1).join(" · ");
  const p = suave(faixa(t, 0.08, 0.7)), zoom = 1 + 0.07 * t, [mx, my] = pontoNaRota(p);
  let ruas = "";
  for (const y of [260, 520, 780, 1040, 1300, 1560, 1800]) ruas += `<line x1="-200" y1="${y}" x2="1280" y2="${y}" stroke="#1c2a45" stroke-width="30"/>`;
  for (const x of [180, 420, 660, 900]) ruas += `<line x1="${x}" y1="-200" x2="${x}" y2="2100" stroke="#1c2a45" stroke-width="30"/>`;
  const parques = `<rect x="215" y="555" width="170" height="190" rx="14" fill="#123628"/><rect x="695" y="1075" width="170" height="190" rx="14" fill="#123628"/><rect x="455" y="1335" width="170" height="190" rx="14" fill="#123628"/>`;
  const rio = `<path d="M-50 980 C 250 900, 450 1120, 700 1000 S 1050 900, 1150 960" stroke="#13324d" stroke-width="70" fill="none"/>`;
  const pts = ROTA.map((q) => q.join(",")).join(" ");
  const fim = ROTA[ROTA.length - 1], pino = mola(faixa(t, 0.66, 0.8));
  const card = suave(faixa(t, 0.55, 0.78)), cy = 1960 - 470 * card;
  const l2 = quebrar(linha2, 34).slice(0, 2).map((l, i) => `<text x="250" y="${cy + 190 + i * 50}" class="s" font-size="38" fill="#475569">${esc(l)}</text>`).join("");
  const l1 = quebrar(linha1, 22).slice(0, 2).map((l, i) => `<text x="250" y="${cy + 110 + i * 60}" class="b" font-size="54" fill="${NOITE}">${esc(l)}</text>`).join("");
  return svg(`<g transform="translate(540 960) scale(${zoom}) translate(-540 -960)">${rio}${ruas}${parques}
    <polyline points="${pts}" fill="none" stroke="${VERDE}" stroke-opacity=".25" stroke-width="40" stroke-linejoin="round" stroke-dasharray="${TOTAL}" stroke-dashoffset="${TOTAL * (1 - p)}"/>
    <polyline points="${pts}" fill="none" stroke="${VERDE}" stroke-width="16" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${TOTAL}" stroke-dashoffset="${TOTAL * (1 - p)}"/>
    <circle cx="${ROTA[0][0]}" cy="${ROTA[0][1]}" r="20" fill="#fff"/>
    <g transform="translate(${fim[0]} ${fim[1]}) scale(${pino})"><path d="M0 0 C -46 -60, -46 -120, 0 -120 C 46 -120, 46 -60, 0 0 Z" fill="#ef4444"/><circle cx="0" cy="-82" r="18" fill="#fff"/></g>
    <circle cx="${mx}" cy="${my}" r="26" fill="#fff" stroke="${VERDE}" stroke-width="10"/></g>
    ${selo(suave(faixa(t, 0, 0.15)))}
    <rect x="60" y="${cy}" width="960" height="${l2 ? 300 : 230}" rx="40" fill="#fff"/>
    <circle cx="160" cy="${cy + 120}" r="56" fill="${VERDE}"/><path d="M135 ${cy + 120} l18 18 l36 -38" stroke="#fff" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    ${l1}${l2}`, "#0e1626");
}

// ------------------------------------------------------------ jornal
function jornal(t, { texto, foto }) {
  const entra = suave(faixa(t, 0, 0.3)), ang = -7 + 5 * entra, dy = 1500 * (1 - entra);
  const linhas = quebrar(texto || "Novidade HERUPU", 17).slice(0, 3);
  const marca = suave(faixa(t, 0.35, 0.65));
  let y = 560, manchete = "";
  linhas.forEach((l, i) => {
    if (i === 0) manchete += `<rect x="140" y="${y - 70}" width="${Math.min(800, l.length * 44 + 30) * marca}" height="86" fill="${VERDE}" opacity=".55"/>`;
    manchete += `<text x="150" y="${y}" class="b" font-size="74" fill="#111">${esc(l)}</text>`; y += 88;
  });
  const fy = y + 20, fh = 1560 - fy;
  const imagem = foto ? `<clipPath id="fj"><rect x="150" y="${fy}" width="780" height="${fh}" rx="6"/></clipPath>
    <image href="${foto}" x="150" y="${fy}" width="780" height="${fh}" preserveAspectRatio="xMidYMid slice" clip-path="url(#fj)"/>`
    : `<rect x="150" y="${fy}" width="780" height="${fh}" fill="#d9d2c3"/>${LEAO ? `<image href="${LEAO}" x="390" y="${fy + fh / 2 - 150}" width="300" height="300"/>` : ""}`;
  let colunas = "";
  for (let i = 0; i < 4; i++) colunas += `<rect x="150" y="${1590 + i * 26}" width="${780 - (i % 2) * 140}" height="12" rx="6" fill="#c9c1b0"/>`;
  return svg(`<g transform="translate(0 ${dy}) rotate(${ang} 540 960)">
    <rect x="96" y="246" width="900" height="1480" fill="#000" opacity=".35"/>
    <rect x="90" y="230" width="900" height="1480" fill="#f4efe4"/>
    <text x="540" y="350" text-anchor="middle" class="b" font-size="80" fill="#111">JORNAL HERUPU</text>
    <line x1="150" y1="385" x2="930" y2="385" stroke="#111" stroke-width="4"/>
    <text x="150" y="425" class="s" font-size="26" fill="#555">EDIÇÃO ESPECIAL</text><text x="930" y="425" text-anchor="end" class="s" font-size="26" fill="#555">HERUPU ASSISTÊNCIA</text>
    <line x1="150" y1="445" x2="930" y2="445" stroke="#111" stroke-width="2"/>
    ${manchete}${imagem}${colunas}</g>`, "#141414");
}

// ------------------------------------------------------------ lista
function lista(t, { texto }) {
  let { titulo, itens } = partes(texto);
  if (!titulo && itens.length > 1) { titulo = itens.shift(); }
  itens = itens.slice(0, 5);
  const n = Math.max(1, itens.length), fade = suave(faixa(t, 0, 0.15));
  let y = 720, corpo = "";
  quebrar(titulo, 18).slice(0, 2).forEach((l, i) => { corpo += `<text x="90" y="${380 + i * 86}" class="b" font-size="76" fill="#fff" opacity="${fade}">${esc(l)}</text>`; });
  itens.forEach((item, i) => {
    const a = 0.15 + i * (0.6 / n), e = suave(faixa(t, a, a + 0.18)), dx = 90 * (1 - e);
    const ls = quebrar(item, 24).slice(0, 2);
    corpo += `<g opacity="${e}" transform="translate(${dx} 0)"><circle cx="130" cy="${y - 18}" r="40" fill="${VERDE}"/>
      <path d="M112 ${y - 18} l12 12 l26 -28" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      ${ls.map((l, k) => `<text x="200" y="${y + k * 62}" class="b" font-size="54" fill="#fff">${esc(l)}</text>`).join("")}</g>`;
    y += 120 + (ls.length - 1) * 62;
  });
  return svg(`<defs><radialGradient id="g" cx="80%" cy="10%" r="90%"><stop offset="0" stop-color="#123a2a"/><stop offset=".55" stop-color="${NOITE}"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${selo(fade)}${corpo}`);
}

// ------------------------------------------------------------ desmonta (vista explodida)
const CORES = [VERDE, "#3b82f6", "#f59e0b", "#ef4444", "#a855f7"];
function desmonta(t, { texto }) {
  let { titulo, itens } = partes(texto);
  if (!itens.length) itens = ["Legenda", "Efeitos", "Som", "Cortes", "Bruto"];
  itens = itens.slice(0, 5);
  const n = itens.length, e = suave(faixa(t, 0.12, 0.6)), cx = 400, gap = 230, rot = faixa(t, 0.5, 1);
  let camadas = "", rotulos = "";
  for (let i = n - 1; i >= 0; i--) {
    const cy = 1040 + (i - (n - 1) / 2) * (14 + (gap - 14) * e), cor = CORES[i % CORES.length];
    camadas += `<polygon points="${cx},${cy - 105 + 26} ${cx + 250},${cy + 26} ${cx},${cy + 105 + 26} ${cx - 250},${cy + 26}" fill="#000" opacity=".45"/>
      <polygon points="${cx},${cy - 105} ${cx + 250},${cy} ${cx},${cy + 105} ${cx - 250},${cy}" fill="${cor}" fill-opacity=".9" stroke="#fff" stroke-opacity=".5" stroke-width="3"/>`;
    const op = suave(faixa(t, 0.45 + i * 0.06, 0.62 + i * 0.06));
    rotulos += `<g opacity="${op}"><line x1="${cx + 250}" y1="${cy}" x2="${700}" y2="${cy}" stroke="#fff" stroke-opacity=".6" stroke-width="3"/>
      <text x="720" y="${cy - 14}" class="s" font-size="30" fill="${VERDE}">0${i + 1}</text>
      ${quebrar(itens[i], 13).slice(0, 2).map((l, k) => `<text x="720" y="${cy + 30 + k * 50}" class="b" font-size="46" fill="#fff">${esc(l)}</text>`).join("")}</g>`;
  }
  const tit = quebrar(titulo || "Por dentro", 20).slice(0, 2).map((l, i) => `<text x="540" y="${300 + i * 80}" text-anchor="middle" class="b" font-size="70" fill="#fff">${esc(l)}</text>`).join("");
  return svg(`${selo(suave(faixa(t, 0, 0.15)))}<g opacity="${suave(faixa(t, 0, 0.2))}">${tit}</g>
    <g transform="rotate(${-3 + 3 * rot} 540 1040)">${camadas}</g>${rotulos}`, "#121212");
}

// ------------------------------------------------------------ pagina-3d (celular inclinado)
function pagina3d(t, { texto, foto }) {
  const e = suave(faixa(t, 0, 0.45)), sk = -20 + 12 * e, rt = -12 + 8 * e, sc = 0.78 + 0.22 * e, sobe = 260 * (1 - e);
  const tela = foto ? `<clipPath id="tp"><rect x="-250" y="-470" width="500" height="940" rx="40"/></clipPath>
    <image href="${foto}" x="-250" y="-470" width="500" height="940" preserveAspectRatio="xMidYMid slice" clip-path="url(#tp)"/>`
    : `<rect x="-250" y="-470" width="500" height="940" rx="40" fill="#1e293b"/>${LEAO ? `<image href="${LEAO}" x="-120" y="-120" width="240" height="240"/>` : ""}`;
  const op = suave(faixa(t, 0.25, 0.55));
  const frase = quebrar(texto || "Veja funcionando", 18).slice(0, 3).map((l, i) => `<text x="540" y="${300 + i * 84}" text-anchor="middle" class="b" font-size="72" fill="#fff">${esc(l)}</text>`).join("");
  return svg(`<defs><radialGradient id="g" cx="50%" cy="60%" r="70%"><stop offset="0" stop-color="#145c43"/><stop offset=".75" stop-color="${NOITE}"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${selo(op)}<g opacity="${op}">${frase}</g>
    <ellipse cx="560" cy="1720" rx="${300 * sc}" ry="46" fill="#000" opacity=".45"/>
    <g transform="translate(540 ${1130 + sobe}) rotate(${rt}) skewY(${sk}) scale(${sc})">
      <rect x="-280" y="-500" width="560" height="1000" rx="66" fill="#05070d" stroke="#334155" stroke-width="6"/>${tela}
      <rect x="-70" y="-488" width="140" height="22" rx="11" fill="#05070d"/></g>`);
}

// ------------------------------------------------------------ frase (palavras entrando uma a uma; *palavra* sai em verde)
function frase(t, { texto }) {
  const palavras = String(texto || "HERUPU").split(/\s+/).filter(Boolean).slice(0, 18);
  const linhas = []; let atual = [];
  for (const p of palavras) { if ((atual.join(" ") + " " + p).replace(/\*/g, "").length > 14 && atual.length) { linhas.push(atual); atual = []; } atual.push(p); }
  if (atual.length) linhas.push(atual);
  const n = palavras.length, tam = linhas.length > 4 ? 84 : 100, y0 = 960 - (linhas.length - 1) * tam * 0.6;
  let k = 0, corpo = "";
  linhas.forEach((ls, li) => {
    const pals = ls.map((p) => {
      const e = suave(faixa(t, 0.05 + (k++ / n) * 0.5, 0.05 + (k / n) * 0.5 + 0.12)), verde = /^\*.+\*[.,!?]?$/.test(p);
      return `<tspan fill="${verde ? VERDE : "#fff"}" fill-opacity="${e}">${esc(p.replace(/\*/g, ""))} </tspan>`;
    }).join("");
    corpo += `<text x="540" y="${y0 + li * tam * 1.2}" text-anchor="middle" class="b" font-size="${tam}">${pals}</text>`;
  });
  const zoom = 1 + 0.05 * t;
  return svg(`<defs><radialGradient id="g" cx="50%" cy="50%" r="75%"><stop offset="0" stop-color="#145c43"/><stop offset=".7" stop-color="${NOITE}"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${selo(suave(faixa(t, 0, 0.15)))}<g transform="translate(540 960) scale(${zoom}) translate(-540 -960)">${corpo}</g>`);
}

const MODELOS = { "mapa-rota": mapaRota, jornal, lista, desmonta, "pagina-3d": pagina3d, frase };
const NOMES = Object.keys(MODELOS);

// grava a animação como MP4 (sem som), 1080x1920, 30 quadros por segundo
function gravar(tipo, dados, destino, segundos = 3) {
  const modelo = MODELOS[tipo];
  if (!modelo) return Promise.reject(new Error("Animação desconhecida: " + tipo + ". Use: " + NOMES.join(", ")));
  const total = Math.round(segundos * FPS);
  return new Promise((ok, falha) => {
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS), destino]);
    let erro = "";
    ff.stderr.on("data", (d) => { erro += d; });
    ff.on("error", falha);
    ff.on("close", (c) => c === 0 ? ok(destino) : falha(new Error("ffmpeg (animação): " + erro.slice(0, 200))));
    (async () => {
      for (let i = 0; i < total; i++) {
        const quadro = new Resvg(modelo(i / (total - 1), dados), { font: { fontFiles: FONTES, loadSystemFonts: false, defaultFontFamily: "Poppins" } }).render().asPng();
        if (!ff.stdin.write(quadro)) await new Promise((r) => ff.stdin.once("drain", r));
      }
      ff.stdin.end();
    })().catch((e) => { ff.kill(); falha(e); });
  });
}

module.exports = { gravar, NOMES, quadroSvg: (tipo, t, dados) => MODELOS[tipo](t, dados) };
