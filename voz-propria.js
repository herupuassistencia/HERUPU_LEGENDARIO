/*
 * HERUPU — voz própria (ferramentas/voz.py): mantém o programa de voz ligado, faz uma frase por vez e guarda as últimas.
 * Instalação: bash ferramentas/instalar-voz.sh. Sem ela, o servidor continua com a voz Antonio (Microsoft).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const readline = require("readline");

module.exports = function criarVoz({ PYTHON = process.env.HERUPU_VOZ_PYTHON || "/opt/herupu-voz/venv/bin/python" } = {}) {
  const pedidos = new Map(), guardadas = new Map();
  let proc = null, info = null, n = 0, falhas = 0;
  const instalada = () => fs.existsSync(PYTHON);
  function ligar() {
    if (proc || !instalada()) return;
    const p = spawn(PYTHON, [path.join(__dirname, "ferramentas", "voz.py")], { stdio: ["pipe", "pipe", "pipe"], env: Object.assign({}, process.env, { PYTHONUNBUFFERED: "1" }) });
    proc = p;
    p.stderr.on("data", (d) => { const t = String(d).trim(); if (/indispon|Error|erro/i.test(t)) console.log("[HERUPU] voz:", t.slice(0, 300)); });
    p.stdin.on("error", () => {});
    readline.createInterface({ input: p.stdout }).on("line", (l) => {
      let j; try { j = JSON.parse(l); } catch { return; }
      if (j.pronto) { info = j; falhas = 0; console.log(`[HERUPU] voz própria pronta: ${j.padrao} (velocidade ${j.razao})`); return; }
      const d = pedidos.get(j.id); if (!d) return;
      pedidos.delete(j.id); clearTimeout(d.t);
      if (j.erro) d.falha(new Error(j.erro)); else d.ok(Buffer.from(j.mp3, "base64"));
    });
    const caiu = () => {
      if (proc !== p) return;
      proc = null; info = null;
      for (const d of pedidos.values()) { clearTimeout(d.t); d.falha(new Error("a voz reiniciou")); } pedidos.clear();
      setTimeout(ligar, Math.min(300e3, 5000 * 2 ** falhas++)).unref();
    };
    p.on("error", caiu); p.on("exit", caiu);
  }
  function falar(texto, voz = "") {
    const chave = voz + "|" + texto, pronta = guardadas.get(chave);
    if (pronta) return Promise.resolve(pronta);
    if (!info) return Promise.reject(new Error("voz própria não está pronta"));
    return new Promise((ok, falha) => {
      const id = ++n;
      const t = setTimeout(() => { pedidos.delete(id); falha(new Error("a voz demorou")); }, 30000);
      pedidos.set(id, { t, falha, ok: (b) => { guardadas.set(chave, b); if (guardadas.size > 200) guardadas.delete(guardadas.keys().next().value); ok(b); } });
      proc.stdin.write(JSON.stringify({ id, texto, voz }) + "\n");
    });
  }
  process.on("exit", () => { if (proc) proc.kill(); });
  ligar();
  return { falar, pronta: () => Boolean(info), estado: () => ({ instalada: instalada(), pronta: Boolean(info), padrao: info ? info.padrao : "", vozes: info ? info.vozes : [], razao: info ? info.razao : null }) };
};
