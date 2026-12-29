/* HERUPU — mantém um programa Python ligado (voz e ouvido), conversa por linhas JSON e religa se ele cair. */
"use strict";
const fs = require("fs");
const { spawn } = require("child_process");
const readline = require("readline");

module.exports = function criarAuxiliar({ nome, python, script, limiteMs = 30000 }) {
  const pedidos = new Map();
  let proc = null, info = null, n = 0, falhas = 0;
  const instalado = () => fs.existsSync(python);
  function ligar() {
    if (proc || !instalado()) return;
    const p = proc = spawn(python, [script], { stdio: ["pipe", "pipe", "pipe"], env: Object.assign({}, process.env, { PYTHONUNBUFFERED: "1" }) });
    let ultimo = "";
    p.stderr.on("data", (d) => { ultimo = (ultimo + d).slice(-400); });
    p.stdin.on("error", () => {});
    readline.createInterface({ input: p.stdout }).on("line", (l) => {
      let j; try { j = JSON.parse(l); } catch { return; }
      if (j.pronto) { info = j; falhas = 0; console.log(`[HERUPU] ${nome}: pronto`, JSON.stringify(j)); return; }
      const d = pedidos.get(j.id); if (!d) return;
      pedidos.delete(j.id); clearTimeout(d.t);
      if (j.erro) d.falha(new Error(j.erro)); else d.ok(j);
    });
    const caiu = () => {
      if (proc !== p) return;
      proc = null; info = null; console.log(`[HERUPU] ${nome}: parou.`, ultimo.trim().split("\n").pop());
      for (const d of pedidos.values()) { clearTimeout(d.t); d.falha(new Error(nome + " reiniciou")); } pedidos.clear();
      setTimeout(ligar, Math.min(300e3, 5000 * 2 ** falhas++)).unref();
    };
    p.on("error", caiu); p.on("exit", caiu);
  }
  function pedir(dados) {
    if (!info) return Promise.reject(new Error(nome + " não está pronto"));
    return new Promise((ok, falha) => {
      const id = ++n, t = setTimeout(() => { pedidos.delete(id); falha(new Error(nome + " demorou")); }, limiteMs);
      pedidos.set(id, { t, ok, falha });
      proc.stdin.write(JSON.stringify(Object.assign({ id }, dados)) + "\n");
    });
  }
  process.on("exit", () => { if (proc) proc.kill(); });
  ligar();
  return { pedir, info: () => info, instalado };
};
