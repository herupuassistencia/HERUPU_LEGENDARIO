/*
 * Conta Google PRO (herupuassistencia@gmail.com) como recurso de criação do agente de marketing.
 *
 * - TEXTO: a chave do Gemini criada nessa conta (aistudio.google.com/apikey) vira o primeiro cérebro do
 *   marketing (roteiros, legendas, textos de cada conta). Se falhar, cai nas IAs grátis de sempre.
 * - IMAGEM: tenta gerar fundos novos com o modelo de imagem do Gemini (Nano Banana). A cota grátis da API
 *   costuma ser ZERO para imagem: quando o Google responde "limit: 0", a geração se desliga sozinha por 24 h
 *   e o piloto usa os modelos do Drive / Pexels, sem custo. Use chave de projeto SEM faturamento: assim nunca cobra.
 * - Vídeo do Flow/Veo: o plano PRO não tem API para os créditos do Flow. O caminho é o Drive (gdrive.js):
 *   o que você gera no Flow e salva nas pastas do Drive entra sozinho como modelo.
 *
 * A chave fica só no servidor, em dados/gemini-pro.json (permissão 600).
 */
"use strict";
const fs = require("fs");
const path = require("path");

const BASE = "https://generativelanguage.googleapis.com/v1beta";

module.exports = function criarGeminiPro({ DIR_DADOS }) {
  const ARQ = path.join(DIR_DADOS, "gemini-pro.json");
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch { /* ainda sem chave */ }
  const salvar = () => fs.writeFileSync(ARQ, JSON.stringify(cfg, null, 1), { mode: 0o600 });
  const chave = () => cfg.chave || "";
  const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

  // ------------------------------------------------------------ modelos que a chave enxerga
  let modelos = { em: 0, texto: [], imagem: [] };
  async function descobrir(forcar) {
    if (!chave()) return modelos;
    if (!forcar && Date.now() - modelos.em < 6 * 3600e3 && modelos.texto.length) return modelos;
    const lista = [];
    let token = "";
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${BASE}/models?pageSize=200` + (token ? "&pageToken=" + token : ""), { headers: { "x-goog-api-key": chave() }, signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error("O Google recusou a chave do Gemini: " + ((j.error && j.error.message) || r.status));
      lista.push(...(j.models || []));
      token = j.nextPageToken; if (!token) break;
    }
    const gera = lista.filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, ""));
    const pesoTexto = (n) => (/^gemini-flash-latest$/.test(n) ? 0 : /^gemini-2\.5-flash$/.test(n) ? 1 : /flash-lite/.test(n) ? 3 : /flash/.test(n) ? 2 : 4);
    const texto = gera.filter((n) => /^gemini/.test(n) && !/image|tts|audio|live|embed|robotics|computer|native|thinking-exp|learnlm/.test(n))
      .filter((n) => /flash/.test(n)).sort((a, b) => pesoTexto(a) - pesoTexto(b));
    // imagem: modelos "…image…" que respondem por generateContent (Imagen usa :predict e é pago: fica de fora)
    const imagem = gera.filter((n) => /image/.test(n) && /^gemini/.test(n)).sort((a, b) => (/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0));
    modelos = { em: Date.now(), texto: texto.slice(0, 6), imagem: imagem.slice(0, 4) };
    return modelos;
  }

  async function salvarChave(nova) {
    // tira espaços, quebras e aspas que vêm junto ao copiar no celular; quem confere de verdade é o Google
    nova = String(nova || "").replace(/[\s"'`]+/g, "").replace(/^(GEMINI_API_KEY=|key=)/i, "");
    if (nova.length < 20 || nova.length > 300 || !/^[A-Za-z0-9_.\-]+$/.test(nova)) throw new Error("Não reconheci a chave. Em aistudio.google.com/apikey toque no ícone de copiar ao lado da chave e cole aqui (sem o nome nem o projeto).");
    const antes = cfg.chave;
    cfg.chave = nova;
    try { await descobrir(true); } catch (e) { cfg.chave = antes; throw e; }
    cfg.em = new Date().toISOString();
    cfg.imagem = {}; // chave nova: tenta imagem de novo
    salvar();
    return estado();
  }
  function remover() { cfg = {}; modelos = { em: 0, texto: [], imagem: [] }; salvar(); }

  // ------------------------------------------------------------ texto (mesmo formato do chamarCerebro)
  let textoPausadoAte = 0;
  async function texto(pedido) {
    if (!chave()) return { ok: false, erro: "sem chave da conta PRO" };
    if (Date.now() < textoPausadoAte) return { ok: false, erro: "cota do Gemini PRO esgotada (pausado)" };
    let ms;
    try { ms = (await descobrir()).texto; } catch (e) { return { ok: false, erro: e.message }; }
    let erro = "sem modelo de texto";
    for (const modelo of ms.length ? ms : ["gemini-flash-latest", "gemini-2.5-flash"]) {
      try {
        const r = await fetch(`${BASE}/models/${modelo}:generateContent`, {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": chave() },
          body: JSON.stringify(pedido), signal: AbortSignal.timeout(45000),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          const t = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
          if (t.trim()) { cfg.ultimoTexto = { modelo, em: new Date().toISOString() }; return { ok: true, texto: t, modelo }; }
        }
        erro = `${modelo} ${r.status}: ${(j.error && j.error.message) || ""}`.slice(0, 200);
      } catch (e) { erro = `${modelo}: ${e.message}`; }
    }
    if (/ 429:/.test(erro)) { textoPausadoAte = Date.now() + 3600e3; erro += " — pausado por 1 h"; }
    console.log("[HERUPU] Gemini PRO (texto) falhou, usando as IAs grátis:", erro);
    return { ok: false, erro };
  }

  // ------------------------------------------------------------ imagem (fundos limpos, sem texto)
  const img = () => (cfg.imagem = cfg.imagem || {});
  function imagemDisponivel() {
    const i = img();
    if (!chave()) return { ok: false, motivo: "sem a chave da conta PRO" };
    if (i.bloqueadoAte && Date.now() < Date.parse(i.bloqueadoAte)) return { ok: false, motivo: i.motivo || "pausada" };
    return { ok: true };
  }
  function bloquear(horas, motivo) {
    Object.assign(img(), { bloqueadoAte: new Date(Date.now() + horas * 3600e3).toISOString(), motivo });
    salvar();
    console.log("[HERUPU] Gemini PRO (imagem) pausado por " + horas + " h:", motivo);
  }
  // devolve { buffer, mime, modelo } ou null (sem cota / sem modelo): quem chama usa os modelos de sempre
  async function imagem(prompt, proporcao = "4:5") {
    if (!imagemDisponivel().ok) return null;
    let ms;
    try { ms = (await descobrir()).imagem; } catch (e) { bloquear(1, e.message); return null; }
    if (!ms.length) { bloquear(24, "a chave não enxerga nenhum modelo de imagem do Gemini"); return null; }
    let ultimo = "";
    for (const modelo of ms) {
      for (const comProporcao of [true, false]) {
        const generationConfig = Object.assign({ responseModalities: ["TEXT", "IMAGE"] }, comProporcao ? { imageConfig: { aspectRatio: proporcao } } : {});
        let r, j;
        try {
          r = await fetch(`${BASE}/models/${modelo}:generateContent`, {
            method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": chave() },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig }), signal: AbortSignal.timeout(120000),
          });
          j = await r.json().catch(() => ({}));
        } catch (e) { ultimo = e.message; break; }
        if (r.ok) {
          const parte = (j?.candidates?.[0]?.content?.parts || []).find((p) => (p.inlineData || p.inline_data || {}).data);
          if (!parte) { ultimo = modelo + ": respondeu sem imagem"; break; }
          const d = parte.inlineData || parte.inline_data;
          const i = img();
          i.dia === hoje() ? i.hoje = (i.hoje || 0) + 1 : Object.assign(i, { dia: hoje(), hoje: 1 });
          i.ultima = { modelo, em: new Date().toISOString() }; i.bloqueadoAte = ""; i.motivo = "";
          salvar();
          return { buffer: Buffer.from(d.data, "base64"), mime: d.mimeType || d.mime_type || "image/png", modelo };
        }
        const msg = String((j.error && j.error.message) || r.status);
        ultimo = `${modelo} ${r.status}: ${msg}`.slice(0, 240);
        if (r.status === 429) {
          if (/limit:\s*0\b/.test(msg)) { ultimo = "a cota grátis da API do Gemini não inclui geração de imagem (limit: 0)"; break; } // tenta o próximo modelo
          bloquear(1, "limite de imagens atingido agora: " + msg.slice(0, 120)); return null;
        }
        if (r.status === 400 && comProporcao) continue; // modelo antigo não aceita imageConfig: tenta sem
        break;
      }
    }
    bloquear(24, ultimo || "nenhum modelo de imagem respondeu");
    return null;
  }

  function estado() {
    const d = imagemDisponivel(), i = img();
    return {
      chave: Boolean(chave()), chaveFim: chave() ? chave().slice(-4) : "", em: cfg.em || "",
      modeloTexto: modelos.texto[0] || "", ultimoTexto: cfg.ultimoTexto || null,
      imagem: { disponivel: d.ok, motivo: d.motivo || "", modelos: modelos.imagem, hoje: i.dia === hoje() ? i.hoje || 0 : 0, ultima: i.ultima || null, voltaEm: i.bloqueadoAte || "" },
    };
  }
  function liberarImagem() { cfg.imagem = Object.assign(img(), { bloqueadoAte: "", motivo: "" }); salvar(); }

  if (chave()) setTimeout(() => descobrir().catch(() => {}), 20e3).unref();
  return { salvarChave, remover, texto, imagem, imagemDisponivel, estado, liberarImagem, temChave: () => Boolean(chave()), chave };
};
