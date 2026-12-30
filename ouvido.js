/*
 * HERUPU — ouvido: POST /api/ouvir (senha do painel). Corpo: áudio cru 16 kHz, 16 bits, mono, até 30 s.
 * O áudio é transcrito na memória deste servidor e descartado: não é gravado nem enviado a nenhuma IA.
 */
"use strict";
const path = require("path");
module.exports = function criarOuvido({ autorizado, enviarJson, PYTHON = process.env.HERUPU_VOZ_PYTHON || "/opt/herupu-voz/venv/bin/python" }) {
  const aux = require("./auxiliar")({ nome: "ouvido", python: PYTHON, script: path.join(__dirname, "ferramentas", "ouvir.py"), limiteMs: 20000 });
  let naFila = 0;
  function rotear(req, res, url) {
    if (url !== "/api/ouvir") return false;
    const auth = autorizado(req);
    if (!auth.ok) { enviarJson(res, auth.status, { erro: auth.erro }); req.resume(); return true; }
    if (req.method !== "POST") { enviarJson(res, 405, { erro: "Use POST." }); return true; }
    const partes = []; let tam = 0;
    req.on("data", (p) => { tam += p.length; if (tam > 960e3) { enviarJson(res, 413, { erro: "Fala longa demais." }); req.destroy(); } else partes.push(p); });
    req.on("error", () => {});
    req.on("end", async () => {
      if (tam < 6400) return enviarJson(res, 200, { texto: "" });
      if (naFila >= 4) return enviarJson(res, 429, { erro: "Muita fala ao mesmo tempo." });
      naFila++; const t0 = Date.now();
      try { const r = await aux.pedir({ pcm: Buffer.concat(partes).toString("base64") }); enviarJson(res, 200, { texto: r.texto, ms: Date.now() - t0 }); }
      catch (e) { enviarJson(res, 503, { erro: e.message }); } finally { naFila--; }
    });
    return true;
  }
  return { rotear, transcrever: async (pcm) => (await aux.pedir({ pcm: pcm.toString("base64") })).texto, pronto: () => Boolean(aux.info()) };
};
