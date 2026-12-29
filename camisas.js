/*
 * HERUPU — camisas: monta a arte (vetor, fundo transparente, pronta para estampa) e o mockup frente e costas.
 * Tudo desenhado aqui com SVG e fontes livres (OFL, em marca/fontes): sem gerador de imagem, sem custo e sem limite.
 * Também aplica uma arte enviada pelo Aécio (foto mandada na conversa).
 */
"use strict";
const path = require("path");
const fs = require("fs");
const { Resvg } = require("@resvg/resvg-js");

const DIR = path.join(__dirname, "marca", "fontes");
const FONTES = fs.readdirSync(DIR).map((f) => path.join(DIR, f)).concat(path.join(__dirname, "marca", "Poppins-Bold.ttf"));
const TIPOS = { impacto: ["Anton", 0.47], moderna: ["Bebas Neue", 0.41], classica: ["Cinzel", 0.76], forte: ["Archivo Black", 0.70] };
const CORES = { preta: ["#17181b", "#2b2d32"], branca: ["#f4f4f1", "#d5d6d4"], azul: ["#123a86", "#1f55b8"], verde: ["#0f4a33", "#1a6b4b"], vinho: ["#5a1424", "#7e2136"], areia: ["#d9c8a9", "#bca985"], cinza: ["#777b82", "#92969d"] };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const curto = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);
const cor = (c, p) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : p);

// símbolos em uma caixa de 400 x 400; a = cor principal, b = destaque
const raios = (b, r1, r2, n, w) => Array.from({ length: n }, (_, i) => { const g = (i / n) * Math.PI * 2, r = i % 2 ? r2 * 0.86 : r2; return `<line x1="${200 + Math.cos(g) * r1}" y1="${200 + Math.sin(g) * r1}" x2="${200 + Math.cos(g) * r}" y2="${200 + Math.sin(g) * r}" stroke="${b}" stroke-width="${w}" stroke-linecap="round"/>`; }).join("");
const CRUZ = (x, y, h, c) => `<path fill="${c}" d="M${x - h * 0.065} ${y}h${h * 0.13}v${h * 0.27}h${h * 0.24}v${h * 0.13}h${-h * 0.24}v${h * 0.6}h${-h * 0.13}v${-h * 0.6}h${-h * 0.24}v${-h * 0.13}h${h * 0.24}z"/>`;
const SIMBOLOS = {
  cruz: (a, b) => raios(b, 118, 192, 36, 5) + CRUZ(200, 40, 320, a),
  coroa: (a, b) => {
    let s = "";
    for (let k = 0; k < 3; k++) { let d = ""; for (let i = 0; i <= 120; i++) { const g = (i / 120) * Math.PI * 2, r = 158 + Math.sin(g * 9 + k * 2.1) * 13; d += (i ? "L" : "M") + (200 + Math.cos(g) * r).toFixed(1) + " " + (200 + Math.sin(g) * r * 0.94).toFixed(1); } s += `<path d="${d}z" fill="none" stroke="${k === 1 ? b : a}" stroke-width="8"/>`; }
    for (let i = 0; i < 26; i++) { const g = (i / 26) * Math.PI * 2 + 0.1, x = 200 + Math.cos(g) * 164, y = 200 + Math.sin(g) * 154, t = g + (i % 2 ? 0.55 : -0.55), f = i % 3 ? 32 : -26; s += `<path d="M${x} ${y}l${Math.cos(t) * f} ${Math.sin(t) * f}" stroke="${a}" stroke-width="6" stroke-linecap="round"/>`; }
    return s + CRUZ(200, 108, 190, b);
  },
  monte: (a, b) => `<circle cx="200" cy="168" r="112" fill="${b}"/><path fill="${a}" d="M8 340L128 214l40 40 62-74 162 160z"/>${CRUZ(228, 62, 128, a)}${CRUZ(300, 146, 78, a)}${CRUZ(160, 158, 72, a)}<path d="M20 366h360M60 388h280" stroke="${b}" stroke-width="7" stroke-linecap="round"/>`,
  peixe: (a, b) => `<path d="M34 200C104 84 236 84 372 282M34 200c70 116 202 116 338-82" fill="none" stroke="${a}" stroke-width="22" stroke-linecap="round"/>${CRUZ(170, 148, 104, b)}`,
  pomba: (a, b) => raios(b, 150, 194, 24, 5) + `<path fill="${a}" d="M66 236c34 4 60-6 82-30-34-22-54-60-52-112 40 14 74 40 96 76 14-36 44-64 88-80-2 50-16 88-42 116 22-8 46-4 58 14l36 10-34 14c-8 44-50 74-104 72l-40 34-10-38c-36-12-62-38-78-76z"/><circle cx="288" cy="230" r="6" fill="${b}"/>`,
  chama: (a, b) => `<path fill="${a}" d="M206 24c22 62 98 98 98 196 0 80-52 140-108 140S92 306 92 232c0-52 30-82 48-118 12 24 22 36 38 44 4-52 10-92 28-134z"/><path fill="${b}" d="M202 176c12 38 48 56 48 104 0 42-26 72-54 72s-52-26-52-66c0-34 22-52 32-74 8 12 14 18 20 22 0-24 0-40 6-58z"/>`,
};
const LISTA_SIMBOLOS = Object.keys(SIMBOLOS);

function linhas(t, max) { const o = []; let l = ""; for (const p of t.split(" ")) { if ((l + " " + p).trim().length > max && l) { o.push(l); l = p; } else l = (l + " " + p).trim(); } if (l) o.push(l); return o; }

// devolve { miolo, altura } numa largura de 1000
function arte(l, a, b, foto) {
  if (l.usar_foto && foto) return { altura: 1000, miolo: `<image href="data:${foto.tipo};base64,${foto.base64}" x="0" y="0" width="1000" height="1000" preserveAspectRatio="xMidYMid meet"/>` };
  const [fam, larg] = TIPOS[l.fonte] || TIPOS.impacto;
  let y = 0, s = "";
  if (SIMBOLOS[l.simbolo]) { s += `<g transform="translate(260 0) scale(1.2)">${SIMBOLOS[l.simbolo](a, b)}</g>`; y = 500; }
  const t = curto(l.titulo, 60).toUpperCase();
  if (t) {
    const ls = linhas(t, t.length > 26 ? 14 : t.length > 12 ? 11 : 14).slice(0, 5);
    for (const x of ls) { const tam = Math.min(330, 960 / (Math.max(3, x.length) * larg)); y += tam * 0.98; s += `<text x="500" y="${y}" text-anchor="middle" font-family="${fam}" font-weight="${fam === "Cinzel" ? 800 : 400}" font-size="${tam}" fill="${a}">${esc(x)}</text>`; }
    y += 24;
  }
  const d = curto(l.destaque, 40);
  if (d) { const tam = Math.min(210, 940 / (Math.max(4, d.length) * 0.40)); y += tam * 0.92; s += `<text x="500" y="${y}" text-anchor="middle" font-family="Great Vibes" font-size="${tam}" fill="${b}">${esc(d)}</text>`; y += tam * 0.34; }
  for (const x of linhas(curto(l.apoio, 140), 34).slice(0, 4)) { y += 62; s += `<text x="500" y="${y}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="46" fill="${a}">${esc(x)}</text>`; }
  const r = curto(l.referencia, 40).toUpperCase();
  if (r) { y += 84; s += `<path d="M150 ${y - 16}h${340 - r.length * 13}M${510 + r.length * 13} ${y - 16}h${340 - r.length * 13}" stroke="${b}" stroke-width="5"/><text x="500" y="${y}" text-anchor="middle" font-family="Bebas Neue" font-size="56" letter-spacing="4" fill="${b}">${esc(r)}</text>`; }
  return { miolo: s, altura: Math.max(200, y + 30) };
}
const vazio = (l) => !l || !(l.usar_foto || SIMBOLOS[l.simbolo] || l.titulo || l.destaque || l.apoio);

// uma camisa numa caixa de 900 x 1000
function camisa(costas, base, clara, dobra) {
  const gola = costas ? "M345 78C390 104 510 104 555 78" : "M345 78C372 176 528 176 555 78";
  const corpo = `M345 78C300 92 236 116 190 142C140 176 92 268 44 392L186 462L222 398C230 560 226 760 214 926C360 958 540 958 686 926C674 760 670 560 678 398L714 462L856 392C808 268 760 176 710 142C664 116 600 92 555 78${costas ? "C510 104 390 104 345 78" : "C528 176 372 176 345 78"}Z`;
  return `<path d="${corpo}" fill="url(#tecido)" stroke="${dobra}" stroke-width="3"/>
    <path d="M222 398C216 330 206 262 190 214M678 398C684 330 694 262 710 214" fill="none" stroke="${dobra}" stroke-width="4" opacity=".7"/>
    <path d="M240 520C262 640 250 800 262 910M660 520C640 640 652 800 638 910M330 880C420 846 520 902 600 868" fill="none" stroke="${dobra}" stroke-width="9" opacity=".22" stroke-linecap="round"/>
    <path d="M218 872C360 904 540 904 682 872" fill="none" stroke="${dobra}" stroke-width="3" opacity=".5"/>
    <path d="${gola}" fill="none" stroke="${clara}" stroke-width="24" stroke-linecap="round"/><path d="${gola}" fill="none" stroke="${dobra}" stroke-width="3" opacity=".6"/>`;
}
const png = (svg, largura) => Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: largura }, font: { fontFiles: FONTES, loadSystemFonts: false, defaultFontFamily: "Poppins" } }).render().asPng());

function criar(pedido, foto) {
  const base = Object.hasOwn(CORES, pedido.cor) ? pedido.cor : "preta", claro = base === "branca" || base === "areia";
  const [c1, c2] = CORES[base], a = cor(pedido.cor_principal, claro ? "#17181b" : "#ffffff"), b = cor(pedido.cor_destaque, claro ? "#9a6b12" : "#e9b949"), dobra = claro ? "#9b9b96" : "#07080a";
  const lados = [["frente", pedido.frente], ["costas", pedido.costas]].map(([nome, l]) => ({ nome, l: l && typeof l === "object" ? l : {} }));
  if (lados.some((x) => x.l.usar_foto) && !foto) throw new Error("Ele ainda não mandou a arte. Peça para enviar a imagem pelo botão Câmera.");
  if (lados.every((x) => vazio(x.l))) throw new Error("Faltou dizer a arte da frente ou das costas.");
  const artes = [];
  const corpo = lados.map(({ nome, l }, i) => {
    let estampa = "";
    if (!vazio(l)) {
      const ar = arte(l, a, b, foto), peq = l.tamanho === "peito", w = peq ? 150 : Math.min(370, 520 * 1000 / ar.altura);
      estampa = `<svg x="${peq ? 505 : 450 - w / 2}" y="${peq ? 250 : 225}" width="${w}" height="${w * ar.altura / 1000}" viewBox="0 0 1000 ${ar.altura}">${ar.miolo}</svg>`;
      artes.push({ nome, png: png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${ar.altura}" width="1000" height="${ar.altura}">${ar.miolo}</svg>`, 3500) });
    }
    return `<g transform="translate(${60 + i * 940} 40)"><ellipse cx="450" cy="958" rx="300" ry="22" fill="#000" opacity=".16"/>${camisa(i === 1, c1, c2, dobra)}${estampa}<text x="450" y="1040" text-anchor="middle" font-family="Bebas Neue" font-size="44" letter-spacing="8" fill="#3f4753">${nome.toUpperCase()}</text></g>`;
  }).join("");
  const mock = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1960 1120" width="1960" height="1120"><defs><linearGradient id="tecido" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset=".45" stop-color="${c1}"/><stop offset="1" stop-color="${c1}"/></linearGradient>
    <linearGradient id="chao" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef1f4"/><stop offset="1" stop-color="#cfd6dd"/></linearGradient></defs><rect width="1960" height="1120" fill="url(#chao)"/>${corpo}</svg>`;
  return { mockup: png(mock, 1960), artes };
}
module.exports = { criar, SIMBOLOS: LISTA_SIMBOLOS, CORES: Object.keys(CORES), FONTES: Object.keys(TIPOS) };
