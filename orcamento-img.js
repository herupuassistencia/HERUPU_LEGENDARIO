/* HERUPU — cartão de orçamento em PNG. Os valores chegam prontos e conferidos (atendimento.js): aqui só desenha. */
"use strict";
const path = require("path");
const fs = require("fs");
const { Resvg } = require("@resvg/resvg-js");
const F = path.join(__dirname, "marca");
const FONTES = [path.join(F, "Poppins-Bold.ttf"), path.join(F, "fontes", "BebasNeue-Regular.ttf"), path.join(F, "fontes", "ArchivoBlack-Regular.ttf")].filter((f) => fs.existsSync(f))
  .concat(fs.readdirSync(path.join(F, "fontes")).filter((f) => /\.ttf$/.test(f)).map((f) => path.join(F, "fontes", f)));
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const reais = (n) => "R$ " + Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function linhas(t, max) { const o = []; let l = ""; for (const p of String(t).split(/\s+/)) { if ((l + " " + p).trim().length > max && l) { o.push(l); l = p; } else l = (l + " " + p).trim(); } if (l) o.push(l); return o; }
module.exports = function orcamentoPng({ numero, cliente, itens, total, validade }) {
  let y = 330, s = "";
  for (const i of itens) {
    const ls = linhas((i.qtd > 1 ? i.qtd + "x " : "") + i.nome, 34);
    ls.forEach((l, k) => { s += `<text x="70" y="${y + k * 40}" font-size="30" fill="#0b1c33">${esc(l)}</text>`; });
    s += `<text x="1010" y="${y}" font-size="30" text-anchor="end" fill="#0b1c33">${reais(i.subtotal)}</text>`;
    y += ls.length * 40;
    for (const l of linhas(i.inclui || "", 58).slice(0, 3)) { s += `<text x="70" y="${y}" font-size="22" fill="#5a6b80">${esc(l)}</text>`; y += 32; }
    s += `<path d="M70 ${y}h940" stroke="#d5dde7" stroke-width="2"/>`; y += 56;
  }
  const h = y + 250;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${h}" viewBox="0 0 1080 ${h}" font-family="Poppins" font-weight="700"><rect width="1080" height="${h}" fill="#fff"/><rect width="1080" height="180" fill="#0d3b8f"/><rect y="180" width="1080" height="10" fill="#25c56a"/>
  <text x="70" y="112" font-size="62" letter-spacing="6" fill="#fff">HERUPU</text><text x="1010" y="82" font-size="28" text-anchor="end" fill="#fff">ORÇAMENTO ${esc(numero)}</text><text x="1010" y="122" font-size="24" text-anchor="end" fill="#bcd3ff">válido até ${esc(validade)}</text>
  <text x="70" y="256" font-size="28" fill="#5a6b80">Para: ${esc(String(cliente).slice(0, 40))}</text>${s}
  <text x="70" y="${y + 40}" font-size="34" fill="#0b1c33">Total</text><text x="1010" y="${y + 48}" font-size="60" text-anchor="end" fill="#0d3b8f">${reais(total)}</text>
  <text x="70" y="${y + 130}" font-size="22" fill="#5a6b80">Sujeito à confirmação na visita técnica.</text><text x="70" y="${y + 166}" font-size="22" fill="#5a6b80">Macapá, Amapá · WhatsApp (96) 98415-3280</text></svg>`;
  return Buffer.from(new Resvg(svg, { font: { fontFiles: [...new Set(FONTES)], loadSystemFonts: false, defaultFontFamily: "Poppins" } }).render().asPng());
};
module.exports.reais = reais;
