/*
 * HERUPU — cérebros: NVIDIA, Gemini, Claude (opcional) e as IAs grátis de reserva.
 *
 * - conversar(): resposta em tempo real, frase por frase, para a voz começar antes de o texto acabar.
 * - gerar(): resposta inteira (JSON) para a equipe de agentes, no mesmo formato do chamarCerebro.
 *
 * NVIDIA: a chave do build.nvidia.com é de TESTE (termos da NVIDIA). Por isso ela só atende o dono, aqui na conversa
 * e nos agentes; o marketing e qualquer atendimento a cliente continuam fora dela.
 * Claude: PAGO por uso, desligado por padrão, com teto mensal em dólar conferido antes de cada pedido.
 * As chaves ficam só no servidor, em dados/cerebros.json (permissão 600).
 */
"use strict";
const fs = require("fs");
const path = require("path");

const U = {
  nvidia: process.env.NVIDIA_URL || "https://integrate.api.nvidia.com/v1",
  gemini: process.env.GEMINI_URL || "https://generativelanguage.googleapis.com/v1beta",
  claude: process.env.CLAUDE_URL || "https://api.anthropic.com/v1",
};
const PRECO = { "claude-sonnet-5-6": [2, 10], "claude-opus-5-6": [4, 20] }; // US$ por milhão de tokens [entrada, saída], dez/2026
const PADRAO = { nvidia: "", claude: "", ordem: "nvidia", modeloNvidia: "nvidia/nemotron-3.5-lightning-30b-a3b", modeloGemini: "gemini-3.8-flash",
  usarClaude: false, modeloClaude: "claude-sonnet-5-6", tetoClaude: 5, gasto: {} };
const MAX_CLAUDE = 16000;

module.exports = function criarCerebros({ DIR_DADOS, reserva, chaveGemini }) {
  const ARQ = path.join(DIR_DADOS, "cerebros.json");
  fs.mkdirSync(DIR_DADOS, { recursive: true });
  let cfg = Object.assign({}, PADRAO);
  if (fs.existsSync(ARQ)) Object.assign(cfg, JSON.parse(fs.readFileSync(ARQ, "utf8")));
  const salvar = () => { fs.writeFileSync(ARQ + ".tmp", JSON.stringify(cfg, null, 1), { mode: 0o600 }); fs.renameSync(ARQ + ".tmp", ARQ); };
  const mes = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
  const gasto = () => cfg.gasto[mes()] || 0;
  let geminiSemMinimo = false; // alguns modelos não aceitam pensar "o mínimo"
  const pausa = {}; // cérebro -> até quando pular (limite estourado)

  const textoDe = (c) => (c.parts || []).map((p) => p.text || "").join("\n");
  const imagemDe = (c) => (c.parts || []).map((p) => p.inline_data).find(Boolean);
  const temImagem = (p) => p.contents.some(imagemDe);
  const sistemaDe = (p) => (p.systemInstruction ? textoDe(p.systemInstruction) : "");

  function montar(quem, pedido, corrente) {
    if (quem === "nvidia") return { url: U.nvidia + "/chat/completions", headers: { Authorization: "Bearer " + cfg.nvidia }, corpo: {
      model: cfg.modeloNvidia, stream: corrente, max_tokens: corrente ? 1500 : 8000, temperature: (pedido.generationConfig || {}).temperature ?? 0.6,
      reasoning_effort: "none", // sem isso o Nemotron gasta a resposta pensando e demora
      messages: [{ role: "system", content: sistemaDe(pedido) }].concat(pedido.contents.map((c) => ({ role: c.role === "model" ? "assistant" : "user", content: textoDe(c) }))) } };
    if (quem === "gemini") return { url: `${U.gemini}/models/${cfg.modeloGemini}:${corrente ? "streamGenerateContent?alt=sse" : "generateContent"}`, headers: { "x-goog-api-key": chaveGemini() },
      corpo: Object.assign({}, pedido, { generationConfig: Object.assign({}, pedido.generationConfig, { thinkingConfig: { thinkingLevel: corrente && !geminiSemMinimo ? "minimal" : "low" } }) }) };
    return { url: U.claude + "/messages", headers: { "x-api-key": cfg.claude, "anthropic-version": "2023-06-01" }, corpo: {
      model: cfg.modeloClaude, max_tokens: MAX_CLAUDE, system: sistemaDe(pedido),
      messages: pedido.contents.map((c) => ({ role: c.role === "model" ? "assistant" : "user", content: textoDe(c) })) } };
  }
  const pronto = (q) => (q === "nvidia" ? Boolean(cfg.nvidia) : Boolean(chaveGemini())) && !(pausa[q] > Date.now());
  const ordem = (pedido) => (cfg.ordem === "gemini" ? ["gemini", "nvidia"] : ["nvidia", "gemini"]).filter((q) => pronto(q) && !(q === "nvidia" && temImagem(pedido)));

  async function chamar(quem, pedido, corrente, sinal) {
    const m = montar(quem, pedido, corrente);
    const r = await fetch(m.url, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, m.headers), body: JSON.stringify(m.corpo), signal: sinal });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      if (quem === "gemini" && corrente && r.status === 400 && !geminiSemMinimo) { geminiSemMinimo = true; return chamar(quem, pedido, corrente, sinal); }
      if (r.status === 429) pausa[quem] = Date.now() + 60e3;
      throw Object.assign(new Error(`${quem} ${r.status}: ${String((j.error && j.error.message) || j.detail || j.title || "").slice(0, 160)}`), { status: r.status });
    }
    return r;
  }

  // ------------------------------------------------------------ Claude (pago): só com chave, ligado e dentro do teto
  async function claude(pedido) {
    const [pe, ps] = PRECO[cfg.modeloClaude];
    const tamanho = sistemaDe(pedido).length + pedido.contents.reduce((n, c) => n + textoDe(c).length, 0);
    const pior = (tamanho / 2 * pe + MAX_CLAUDE * ps) / 1e6; // estimativa folgada: 2 letras por token e resposta no tamanho máximo
    if (gasto() + pior > cfg.tetoClaude) throw new Error(`teto do Claude neste mês (US$ ${cfg.tetoClaude}) quase no fim`);
    cfg.gasto[mes()] = gasto() + pior; salvar(); // reserva antes; acerta com o uso real depois
    let real = pior;
    try {
      const j = await (await chamar("claude", pedido, false, AbortSignal.timeout(240000))).json();
      const u = j.usage || {};
      if (u.input_tokens != null) real = ((u.input_tokens + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1) * pe + (u.output_tokens || 0) * ps) / 1e6;
      if (j.stop_reason === "max_tokens") throw new Error("a resposta ficou grande demais; divida o pedido");
      return (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    } catch (e) { if (e.status) real = 0; throw e; } // recusado pela API: não cobra
    finally { cfg.gasto[mes()] = Math.max(0, gasto() - pior + real); salvar(); }
  }

  // ------------------------------------------------------------ resposta inteira (equipe)
  async function gerar(pedido, { programar = false } = {}) {
    let erro = "";
    if (programar && cfg.usarClaude && cfg.claude) {
      try { const t = await claude(pedido); if (t.trim()) return { ok: true, texto: t, cerebro: "claude" }; }
      catch (e) { erro = e.message; console.log("[HERUPU] Claude não respondeu, usando os outros:", erro); }
    }
    for (const q of ordem(pedido)) {
      try {
        const j = await (await chamar(q, pedido, false, AbortSignal.timeout(90000))).json();
        const t = q === "nvidia" ? j.choices?.[0]?.message?.content || "" : (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
        const cortou = q === "nvidia" ? j.choices?.[0]?.finish_reason === "length" : j.candidates?.[0]?.finishReason === "MAX_TOKENS";
        if (t.trim()) return { ok: true, texto: t, cerebro: q, aviso: erro, cortou };
        erro = q + " devolveu vazio";
      } catch (e) { erro = e.message; console.log("[HERUPU] cérebro:", erro); }
    }
    return Object.assign({ cerebro: "reserva" }, await reserva(pedido));
  }

  // ------------------------------------------------------------ conversa em tempo real
  // chama aoTexto(pedaço) conforme chega. Se um cérebro não começar em poucos segundos, passa para o próximo.
  async function conversar(pedido, aoTexto, cancelado) {
    for (const q of ordem(pedido)) {
      const ctl = new AbortController();
      const parar = () => ctl.abort();
      cancelado.addEventListener("abort", parar, { once: true });
      let relogio = setTimeout(parar, temImagem(pedido) ? 15000 : 7000), saiu = false;
      try {
        const r = await chamar(q, pedido, true, ctl.signal);
        const dec = new TextDecoder(); let resto = "";
        for await (const parte of r.body) {
          resto += dec.decode(parte, { stream: true });
          const linhas = resto.split(/\r?\n/); resto = linhas.pop();
          for (const l of linhas) {
            if (!l.startsWith("data:") || l.includes("[DONE]")) continue;
            let j; try { j = JSON.parse(l.slice(5)); } catch { continue; }
            const t = q === "nvidia" ? j.choices?.[0]?.delta?.content || "" : (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
            if (!t) continue;
            saiu = true; clearTimeout(relogio); relogio = setTimeout(parar, 20000);
            aoTexto(t);
          }
        }
        if (saiu) return { ok: true, cerebro: q };
      } catch (e) {
        if (cancelado.aborted) return { ok: false, erro: "cancelado" };
        console.log("[HERUPU] conversa:", q, e.name === "AbortError" ? "demorou" : e.message);
        if (saiu) return { ok: true, cerebro: q, cortou: true }; // já falou uma parte: não recomeça com outro
      } finally { clearTimeout(relogio); cancelado.removeEventListener("abort", parar); }
    }
    const r = await reserva(pedido);
    if (!r.ok) return { ok: false, erro: r.erro };
    aoTexto(r.texto); return { ok: true, cerebro: "reserva" };
  }

  // ------------------------------------------------------------ ajustes
  const estado = () => ({ nvidia: cfg.nvidia ? "…" + cfg.nvidia.slice(-4) : "", gemini: Boolean(chaveGemini()), claude: cfg.claude ? "…" + cfg.claude.slice(-4) : "", ordem: cfg.ordem,
    modeloNvidia: cfg.modeloNvidia, modeloGemini: cfg.modeloGemini, usarClaude: cfg.usarClaude, modeloClaude: cfg.modeloClaude, tetoClaude: cfg.tetoClaude, gastoClaude: Number(gasto().toFixed(3)) });
  function configurar(c) {
    const chave = (v, re, qual) => { v = String(v).replace(/[\s"']+/g, ""); if (v && !re.test(v)) throw new Error("Isso não parece a chave " + qual + "."); return v; };
    const novo = Object.assign({}, cfg);
    if (c.nvidia !== undefined) novo.nvidia = chave(c.nvidia, /^nvapi-[\w-]{20,}$/, "da NVIDIA (começa com nvapi-)");
    if (c.claude !== undefined) novo.claude = chave(c.claude, /^sk-ant-[\w-]{20,}$/, "do Claude (começa com sk-ant-)");
    if (["nvidia", "gemini"].includes(c.ordem)) novo.ordem = c.ordem;
    for (const k of ["modeloNvidia", "modeloGemini"]) if (c[k]) { if (!/^[\w./-]{3,100}$/.test(c[k]) || c[k].includes("..")) throw new Error("Nome de modelo inválido."); novo[k] = c[k]; }
    if (Object.hasOwn(PRECO, c.modeloClaude || "")) novo.modeloClaude = c.modeloClaude;
    if (c.tetoClaude !== undefined) { const t = Number(c.tetoClaude); if (!(t >= 1 && t <= 100)) throw new Error("O teto precisa ficar entre 1 e 100 dólares."); novo.tetoClaude = t; }
    if (c.usarClaude !== undefined) { if (c.usarClaude && !novo.claude) throw new Error("Cole a chave do Claude antes de ligar."); novo.usarClaude = Boolean(c.usarClaude); }
    if (!novo.claude) novo.usarClaude = false;
    cfg = novo; delete pausa.nvidia; delete pausa.gemini; salvar();
    return estado();
  }
  // compara os grátis com a mesma pergunta: tempo até começar a falar e o que cada um respondeu
  async function testar() {
    const pedido = { systemInstruction: { parts: [{ text: "Você é o HERUPU. Responda em português do Brasil, falando, em 2 frases curtas." }] },
      contents: [{ role: "user", parts: [{ text: "Tenho uma empresa de energia solar e câmeras em Macapá. Que ideia simples pode trazer clientes esta semana?" }] }] };
    const saida = [];
    for (const q of ["nvidia", "gemini"]) {
      if (!(q === "nvidia" ? cfg.nvidia : chaveGemini())) { saida.push({ cerebro: q, erro: "sem chave" }); continue; }
      const t0 = Date.now(); let primeiro = 0, texto = "";
      try {
        const r = await chamar(q, pedido, true, AbortSignal.timeout(30000)); const dec = new TextDecoder(); let resto = "";
        for await (const p of r.body) { resto += dec.decode(p, { stream: true }); const ls = resto.split(/\r?\n/); resto = ls.pop();
          for (const l of ls) { if (!l.startsWith("data:") || l.includes("[DONE]")) continue; let j; try { j = JSON.parse(l.slice(5)); } catch { continue; }
            const t = q === "nvidia" ? j.choices?.[0]?.delta?.content || "" : (j.candidates?.[0]?.content?.parts || []).filter((x) => !x.thought).map((x) => x.text || "").join("");
            if (t && !primeiro) primeiro = Date.now() - t0; texto += t; } }
        saida.push(texto ? { cerebro: q, comecou: primeiro, total: Date.now() - t0, texto: texto.slice(0, 800) } : { cerebro: q, erro: "respondeu vazio" });
      } catch (e) { saida.push({ cerebro: q, erro: e.name === "TimeoutError" ? "demorou mais de 30 s" : e.message }); }
    }
    return saida;
  }
  return { gerar, conversar, configurar, estado, testar };
};
