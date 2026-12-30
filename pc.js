/*
 * HERUPU — ligação com os computadores (HERUPU PC).
 *
 * O PC é quem abre a conexão com o servidor e fica esperando ordens; o servidor nunca entra no PC.
 * - Ligar um PC: o painel gera um código de uso único (10 min); o PC troca o código por um token só dele.
 * - Aqui fica guardado apenas o resumo (hash) do token, em dados/pcs.json.
 * - Celular: o app HERUPU do Android usa a mesma ligação (tipo "celular"); quem confere risco e pergunta é o próprio celular.
 * - Quem decide o que é permitido é o PC: executar programas e ver a tela pedem um "Sim" na tela dele.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TIPOS_PC = ["abrir_programa", "abrir_site", "volume", "midia", "estado", "bloquear", "avisar", "tela", "escrever_arquivo", "ler_arquivo", "listar_arquivos", "executar", "piloto", "procurar_arquivo", "mover_arquivo", "apagar_arquivo"];
const TIPOS_CELULAR = ["piloto", "abrir_programa", "abrir_site", "volume", "estado", "avisar"];
const resumo = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem letras que se confundem

module.exports = function criarPc({ enviarJson, lerCorpo, autorizado, DIR_DADOS, esperaMs = 25000 }) {
  const ARQ = path.join(DIR_DADOS, "pcs.json");
  fs.mkdirSync(DIR_DADOS, { recursive: true });
  let pcs = [];
  try { pcs = JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch { /* nenhum PC ligado ainda */ }
  const salvar = () => { fs.writeFileSync(ARQ + ".tmp", JSON.stringify(pcs, null, 1), { mode: 0o600 }); fs.renameSync(ARQ + ".tmp", ARQ); };
  const codigos = new Map();   // código -> validade
  const erros = new Map();     // ip -> { n, ate }
  const filas = new Map();     // id do PC -> ordens esperando
  const esperando = new Map(); // id do PC -> função que entrega a ordem na hora
  const pendentes = new Map(); // id da ordem -> { pc, ok }
  const visto = new Map();     // id do PC -> última conexão

  const ligado = (p) => Date.now() - (visto.get(p.id) || 0) < esperaMs + 20000 || [...pendentes.values()].some((d) => d.pc === p.id && d.entregue);
  const acesso = new Map();    // o que o dono liberou naquele aparelho (só informação; quem confere é o aparelho)
  const comJanela = new Set(); // PCs com o programa HERUPU aberto (a aba do navegador não disputa a conversa)
  const publico = () => pcs.map((p) => ({ id: p.id, nome: p.nome, ligado: ligado(p), janela: comJanela.has(p.id), tipo: p.tipo || "pc", acesso: acesso.get(p.id) || "", desde: p.em }));
  const doTipo = (tipo) => pcs.filter((p) => (p.tipo || "pc") === tipo);
  const escolher = (id, tipo) => (id ? pcs.find((p) => p.id === id) : doTipo(tipo).find(ligado) || doTipo(tipo).slice(-1)[0]);

  function comando(tipo, args, pcId, limiteMs = 150000, aparelho = "pc") {
    const cel = aparelho === "celular";
    return new Promise((ok, falha) => {
      if (!(cel ? TIPOS_CELULAR : TIPOS_PC).includes(tipo)) return falha(new Error(cel ? "Isso o celular ainda não faz." : "Ordem desconhecida para o PC."));
      const p = escolher(pcId, aparelho);
      if (cel && !p) return falha(new Error("O celular não está ligado. No aplicativo HERUPU do celular, abra Ajustes e toque em Ligar controle do celular."));
      if (cel && !ligado(p)) return falha(new Error("O celular " + p.nome + " está sem internet ou com o controle desligado."));
      if (!p) return falha(new Error("Nenhum computador ligado ao HERUPU. Abra a tela Agentes e toque em Ligar um computador."));
      if (!ligado(p)) return falha(new Error(`O computador ${p.nome} está desligado ou sem o HERUPU PC aberto.`));
      const ordem = { id: crypto.randomBytes(12).toString("hex"), tipo, args: args && typeof args === "object" ? args : {} };
      const relogio = setTimeout(() => {
        pendentes.delete(ordem.id);
        filas.set(p.id, (filas.get(p.id) || []).filter((o) => o.id !== ordem.id)); // não executa atrasada
        falha(new Error((cel ? "O celular" : "O computador") + " não respondeu a tempo."));
      }, limiteMs);
      const marcar = () => { const d = pendentes.get(ordem.id); if (d) d.entregue = true; };
      Object.defineProperty(ordem, "marcar", { value: marcar });
      pendentes.set(ordem.id, { pc: p.id, ok: (r) => { clearTimeout(relogio); pendentes.delete(ordem.id); ok(r); } });
      const entregar = esperando.get(p.id);
      if (entregar) entregar(ordem); else filas.set(p.id, (filas.get(p.id) || []).concat(ordem));
    });
  }
  const temPcLigado = () => doTipo("pc").some(ligado);

  function pcDoToken(req) {
    const t = String(req.headers.authorization || "").replace(/^Bearer /, "");
    if (t.length < 32) return null;
    const h = Buffer.from(resumo(t));
    return pcs.find((p) => crypto.timingSafeEqual(Buffer.from(p.hash), h)) || null;
  }

  async function tratar(req, res, url) {
    const rota = url.slice("/api/pc/".length);
    // ---- lado do computador
    if (rota === "parear") {
      const c = JSON.parse((await lerCorpo(req, 4096)) || "{}");
      const ip = String(req.headers["x-real-ip"] || req.socket.remoteAddress || "");
      const e = erros.get(ip);
      if (e && e.n >= 6 && Date.now() < e.ate) return enviarJson(res, 429, { erro: "Muitas tentativas. Espere 15 minutos." });
      const codigo = String(c.codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const validade = codigos.get(codigo);
      if (!validade || validade < Date.now()) {
        erros.set(ip, { n: (e && Date.now() < e.ate ? e.n : 0) + 1, ate: Date.now() + 15 * 60e3 });
        return enviarJson(res, 401, { erro: "Código errado ou vencido. Gere outro na tela Agentes." });
      }
      codigos.delete(codigo); erros.delete(ip);
      const token = crypto.randomBytes(32).toString("hex");
      const p = { id: crypto.randomBytes(8).toString("hex"), nome: String(c.nome || "Computador").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 40) || "Computador", hash: resumo(token), em: new Date().toISOString() };
      if (c.tipo === "celular") { p.tipo = "celular"; pcs = pcs.filter((x) => !(x.tipo === "celular" && x.nome === p.nome)); } // reinstalou o app: troca a ligação antiga
      pcs.push(p); salvar();
      return enviarJson(res, 200, { token, nome: p.nome });
    }
    if (rota === "esperar" || rota === "resultado") {
      const p = pcDoToken(req);
      if (!p) return enviarJson(res, 401, { erro: "Este computador não está mais autorizado. Ligue de novo pela tela Agentes." });
      visto.set(p.id, Date.now()); if (req.headers["x-herupu-janela"] === "1") comJanela.add(p.id); else comJanela.delete(p.id);
      acesso.set(p.id, req.headers["x-herupu-acesso"] === "total" ? "total" : "");
      if (rota === "resultado") {
        const c = JSON.parse((await lerCorpo(req, 12 * 1024 * 1024)) || "{}");
        const d = pendentes.get(String(c.id || ""));
        if (d && d.pc === p.id) d.ok({ ok: Boolean(c.ok), texto: String(c.texto || "").slice(0, 20000), imagem: typeof c.imagem === "string" ? c.imagem : "" });
        return enviarJson(res, 200, { ok: true });
      }
      const fila = filas.get(p.id) || [];
      if (fila.length) { const o = fila.shift(); filas.set(p.id, fila); o.marcar(); return enviarJson(res, 200, { ordem: o }); }
      let feito = false;
      const responder = (ordem) => {
        if (feito) return; feito = true; clearTimeout(relogio);
        if (esperando.get(p.id) === responder) esperando.delete(p.id);
        visto.set(p.id, Date.now());
        if (ordem) ordem.marcar();
        enviarJson(res, 200, { ordem: ordem || null });
      };
      const relogio = setTimeout(() => responder(null), esperaMs);
      const antigo = esperando.get(p.id);
      esperando.set(p.id, responder);
      if (antigo) antigo(null);
      res.on("close", () => { if (!feito) { feito = true; clearTimeout(relogio); if (esperando.get(p.id) === responder) esperando.delete(p.id); } });
      return;
    }
    // ---- lado do dono (painel), com senha
    const auth = autorizado(req);
    if (!auth.ok) return enviarJson(res, auth.status, { erro: auth.erro });
    const c = JSON.parse((await lerCorpo(req, 512 * 1024)) || "{}");
    if (rota === "lista") return enviarJson(res, 200, { pcs: publico() });
    if (rota === "codigo") {
      for (const [k, v] of codigos) if (v < Date.now()) codigos.delete(k);
      const codigo = Array.from({ length: 8 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join("");
      codigos.set(codigo, Date.now() + 10 * 60e3);
      return enviarJson(res, 200, { codigo, minutos: 10 });
    }
    if (rota === "remover") {
      const id = String(c.id || "");
      pcs = pcs.filter((p) => p.id !== id); salvar();
      const e = esperando.get(id); if (e) e(null);
      filas.delete(id); visto.delete(id);
      return enviarJson(res, 200, { pcs: publico() });
    }
    return enviarJson(res, 404, { erro: "Rota não encontrada." });
  }
  function rotear(req, res, url) {
    if (!url.startsWith("/api/pc/")) return false;
    if (req.method !== "POST") { enviarJson(res, 405, { erro: "Use POST." }); return true; }
    tratar(req, res, url).catch((e) => { if (!res.headersSent) enviarJson(res, 400, { erro: e instanceof SyntaxError ? "Pedido inválido." : e.message }); });
    return true;
  }
  return { rotear, comando, publico, temPcLigado };
};
