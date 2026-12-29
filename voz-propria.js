/*
 * HERUPU — voz própria (ferramentas/voz.py), com as últimas frases guardadas.
 * Instalação: bash ferramentas/instalar-voz.sh. Sem ela, o servidor continua com a voz Antonio (Microsoft).
 */
"use strict";
const path = require("path");
module.exports = function criarVoz({ PYTHON = process.env.HERUPU_VOZ_PYTHON || "/opt/herupu-voz/venv/bin/python" } = {}) {
  const guardadas = new Map(), aux = require("./auxiliar")({ nome: "voz", python: PYTHON, script: path.join(__dirname, "ferramentas", "voz.py") });
  async function falar(texto, voz = "") {
    const chave = voz + "|" + texto;
    if (guardadas.has(chave)) return guardadas.get(chave);
    const b = Buffer.from((await aux.pedir({ texto, voz })).mp3, "base64");
    guardadas.set(chave, b); if (guardadas.size > 200) guardadas.delete(guardadas.keys().next().value);
    return b;
  }
  const estado = () => { const i = aux.info(); return { instalada: aux.instalado(), pronta: Boolean(i), padrao: i ? i.padrao : "", vozes: i ? i.vozes : [], razao: i ? i.razao : null }; };
  return { falar, pronta: () => Boolean(aux.info()), estado };
};
