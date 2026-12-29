/*
 * HERUPU — Agente de Marketing.
 *
 * Publica no Instagram e no Facebook pelas APIs oficiais da Meta (sem navegador, sem Claude),
 * guarda a fila de posts, publica sozinho no horário aprovado, lê comentários, sugere
 * respostas com a IA grátis do HERUPU e monta o relatório da semana.
 *
 * Variáveis no .env:
 *   MKT_SENHA         senha do painel de marketing (obrigatória — sem ela o módulo fica desligado)
 *   META_PAGE_ID      ID da Página do Facebook
 *   META_PAGE_TOKEN   token de acesso da Página (de longa duração)
 *   META_IG_ID        ID da conta do Instagram profissional ligada à Página (aceita também META_IG_USER_ID)
 *   META_IG_TOKEN     opcional: token próprio do Instagram (se começar com "IG", usa graph.instagram.com)
 *   META_GRAPH_VERSAO versão da Graph API (padrão v23.0)
 *   MKT_URL_PUBLICA   endereço público deste servidor (padrão https://ia.herupusistemas.com.br)
 *
 * Em vez de colar tokens, dá para conectar pelo botão "Conectar Instagram/Facebook" do painel
 * (login da Meta). Para isso o .env precisa de META_APP_ID, META_APP_SECRET e, se houver,
 * META_LOGIN_CONFIG_ID (os mesmos do app da Central), e o endereço
 *   https://ia.herupusistemas.com.br/mkt/meta/retorno
 * cadastrado como "URI de redirecionamento OAuth válido" no app da Meta.
 *
 * VÁRIAS CONTAS: cada conta = Página do Facebook + Instagram profissional ligado a ela (contas-meta.js).
 * Os tokens ficam só em dados/contas-meta.json (permissão 600). A conexão antiga (dados/meta.json ou
 * META_* do .env) vira a conta 1, padrão, na primeira vez que o servidor sobe com esta versão.
 * Cada post escolhe as contas; cada segmento do piloto tem as suas (Piloto → Onde cada segmento publica).
 *
 * Os dados ficam em dados/marketing.json e as imagens em dados/midia/ (tudo fora do Git).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { PRODUTOS, PLAYBOOK, FORMATOS } = require("./estrategia");

module.exports = function criarMarketing({ chamarCerebro: cerebroGratis, enviarJson: enviarJsonBase, lerCorpo, TIPOS, falarMp3 }) {
  // pedidos demorados (diagnóstico, kit, IA…) passam do limite de 60 s do proxy (erro 504):
  // depois de 25 s a resposta vira uma "tarefa" que o painel consulta até terminar
  const tarefas = new Map();
  function enviarJson(res, status, corpo) {
    if (res && res.__tarefa) { Object.assign(res.__tarefa, { feito: true, status, corpo }); return; }
    return enviarJsonBase(res, status, corpo);
  }
  const DIR_DADOS = path.join(__dirname, "dados");
  const DIR_MIDIA = path.join(DIR_DADOS, "midia");
  const ARQ = path.join(DIR_DADOS, "marketing.json");
  fs.mkdirSync(DIR_MIDIA, { recursive: true });
  let estudio = null;
  const drive = require("./gdrive")({ DIR_DADOS, URL_PUBLICA: () => (process.env.MKT_URL_PUBLICA || "https://ia.herupusistemas.com.br").replace(/\/+$/, "") });
  const tiktok = require("./tiktok")({ DIR_DADOS, DIR_MIDIA, URL_PUBLICA: () => (process.env.MKT_URL_PUBLICA || "https://ia.herupusistemas.com.br").replace(/\/+$/, "") });
  try { estudio = require("./estudio")({ DIR_MIDIA, falarMp3 }); } catch (e) { console.log("[HERUPU] estúdio indisponível:", e.message); }

  // chave secreta do app colada pelo painel (guardada só no servidor)
  const ARQ_APP = path.join(DIR_DADOS, "meta-app.json");
  try {
    const a = JSON.parse(fs.readFileSync(ARQ_APP, "utf8"));
    if (a.segredo) process.env.META_APP_SECRET = a.segredo;
    if (a.appId && !process.env.META_APP_ID) process.env.META_APP_ID = a.appId;
    if (a.configId && !process.env.META_LOGIN_CONFIG_ID) process.env.META_LOGIN_CONFIG_ID = a.configId;
  } catch { /* ainda não colada */ }
  async function salvarSegredoApp(segredo) {
    segredo = String(segredo || "").replace(/\s+/g, "");
    if (!/^[0-9a-f]{32}$/.test(segredo)) throw new Error("Isso não parece a Chave Secreta: ela tem 32 caracteres, só números e letras de a até f. Confira se não copiou o ID do app.");
    const appId = env("META_APP_ID");
    if (!appId) throw new Error("Falta META_APP_ID no .env.");
    const r = await fetch(`https://graph.facebook.com/${V()}/oauth/access_token?` + new URLSearchParams({ client_id: appId, client_secret: segredo, grant_type: "client_credentials" }), { signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error("A Meta recusou essa Chave Secreta. Copie de novo em Configurações do app → Básico → Mostrar.");
    fs.writeFileSync(ARQ_APP, JSON.stringify({ appId, configId: env("META_LOGIN_CONFIG_ID"), segredo, em: new Date().toISOString() }), { mode: 0o600 });
    process.env.META_APP_SECRET = segredo;
  }

  const env = (k, padrao = "") => process.env[k] || padrao;
  const SENHA = () => env("MKT_SENHA");
  const V = () => env("META_GRAPH_VERSAO", env("META_GRAPH_VERSION", "v23.0"));
  if (!process.env.META_IG_ID && process.env.META_IG_USER_ID) process.env.META_IG_ID = process.env.META_IG_USER_ID;
  const URL_PUBLICA = () => env("MKT_URL_PUBLICA", "https://ia.herupusistemas.com.br").replace(/\/+$/, "");
  // várias contas da Meta (Página + Instagram). Tokens só no servidor: dados/contas-meta.json
  const contas = require("./contas-meta")({ DIR_DADOS, V, env, URL_PUBLICA });
  const metaPronta = () => contas.lista().some(contas.pronta);
  const G = (conta, ...a) => contas.graph(conta, ...a);
  // conta Google PRO: a chave do Gemini dela é o primeiro cérebro do marketing; se falhar, as IAs grátis de sempre
  const gpro = require("./gemini-pro")({ DIR_DADOS });
  async function chamarCerebro(pedido) {
    if (gpro.temChave()) { const r = await gpro.texto(pedido); if (r.ok) return r; }
    return cerebroGratis(pedido);
  }
  const IG = { ig: true };

  const CONTEXTO_PADRAO =
    "HERUPU é uma plataforma de atendimento por aplicativo, em lançamento nacional. " +
    "Técnicos e prestadores de serviço (eletricista, encanador, refrigeração, energia solar, segurança eletrônica, " +
    "informática, pedreiro, limpeza de piscina e outros) se cadastram de graça e recebem chamados de clientes perto deles. " +
    "Mais de 100 tipos de serviço em 13 áreas. O técnico vê o problema e a distância e decide se aceita. " +
    "O valor do serviço é combinado direto entre técnico e cliente. " +
    "Cadastro do técnico: tecnico.herupusistemas.com.br. App do cliente: cliente.herupusistemas.com.br. " +
    "Chamada principal: seja o primeiro na sua cidade. Mascote e marca: o leão HERUPU. " +
    "Instagram @herupuassistencia. WhatsApp (96) 98415-3280.";
  const KIT_PADRAO = [
    "Como faço o cadastro? -> É grátis: tecnico.herupusistemas.com.br (link na bio).",
    "Tem mensalidade / quanto custa? -> O cadastro é grátis.",
    "Funciona na minha cidade? -> O lançamento é nacional; quem se cadastra primeiro sai na frente na sua cidade.",
    "Quem define o preço? -> O valor do serviço você combina direto com o cliente.",
    "Sou cliente, como peço um técnico? -> Pelo app do cliente: cliente.herupusistemas.com.br.",
    "Dúvida mais específica -> Chama no WhatsApp (96) 98415-3280.",
  ].join("\n");

  // ------------------------------------------------------------ dados
  function carregar() {
    try { return JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch { return {}; }
  }
  let db = Object.assign({ posts: [], respondidos: {}, config: {}, links: {} }, carregar());
  db.config = Object.assign({ contexto: CONTEXTO_PADRAO, kit: KIT_PADRAO, autoResponder: false }, db.config);
  function salvar() {
    const tmp = ARQ + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, ARQ);
  }
  const novoId = () => crypto.randomBytes(8).toString("hex");
  const acharPost = (id) => db.posts.find((p) => p.id === id);
  // posts antigos (uma conta só): passam para a conta 1, sem perder o "já publicado" de cada rede
  (function migrarPosts() {
    const c1 = contas.padrao();
    let mudou = false;
    for (const p of db.posts) {
      if (p.contas) continue;
      p.contas = c1 ? [c1.id] : []; mudou = true;
      if (!c1) continue;
      for (const rede of ["instagram", "facebook"]) {
        const r = p.resultados && p.resultados[rede];
        if (!r) continue;
        p.resultados[rede + ":" + c1.id] = Object.assign({ rede, contaId: c1.id, conta: "@" + c1.igUsuario, apelido: c1.apelido }, r);
        delete p.resultados[rede];
      }
      if (p.resultados && p.resultados.aviso) { p.aviso = p.resultados.aviso.erro || p.aviso; delete p.resultados.aviso; }
    }
    if (mudou) salvar();
  })();

  // ------------------------------------------------------------ segurança (senha + limite de tentativas)
  const tentativas = new Map(); // ip -> { n, ate }
  function senhaConfere(dada) {
    if (db.senha && db.senha.sal) {
      const h = crypto.scryptSync(String(dada), db.senha.sal, 32);
      const certo = Buffer.from(db.senha.hash, "hex");
      return h.length === certo.length && crypto.timingSafeEqual(h, certo);
    }
    const a = Buffer.from(String(dada)), b = Buffer.from(SENHA());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function autorizado(req) {
    const senha = SENHA() || (db.senha && db.senha.hash);
    if (!senha) return { ok: false, status: 503, erro: "Agente de marketing desligado: falta MKT_SENHA no .env do servidor." };
    const ip = String(req.headers["x-real-ip"] || req.socket.remoteAddress || "");
    const t = tentativas.get(ip);
    if (t && t.n >= 8 && Date.now() < t.ate) return { ok: false, status: 429, erro: "Muitas tentativas. Espere 15 minutos." };
    if (senhaConfere(req.headers["x-herupu-senha"] || "")) { tentativas.delete(ip); return { ok: true }; }
    const n = (t && Date.now() < t.ate ? t.n : 0) + 1;
    tentativas.set(ip, { n, ate: Date.now() + 15 * 60e3 });
    return { ok: false, status: 401, erro: "Senha do marketing incorreta." };
  }

  // ------------------------------------------------------------ Graph API (Meta), sempre com o token de UMA conta
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const arroba = (c) => c ? (c.igUsuario ? "@" + c.igUsuario : c.apelido) : "conta removida";

  async function esperarContainer(conta, id) {
    for (let i = 0; i < 30; i++) {
      const j = await G(conta, "GET", id, { fields: "status_code,status" }, IG);
      if (j.status_code === "FINISHED") return;
      if (j.status_code === "ERROR" || j.status_code === "EXPIRED") throw new Error("O Instagram recusou a mídia: " + (j.status || j.status_code));
      await dormir(3000);
    }
    throw new Error("O Instagram demorou demais para processar a mídia.");
  }

  // collaborators = convite de Collab (feed e Reels). Se a Meta recusar o convite, publica sem ele e guarda o motivo.
  async function publicarInstagram(post, conta, legenda, collabs) {
    const ig = conta.igId;
    if (!ig) throw new Error("A conta " + conta.apelido + " não tem Instagram ligado.");
    const urls = post.midias.map((m) => URL_PUBLICA() + "/midia/" + m.arquivo).slice(0, 10);
    let avisoCollab = "", usouCollab = false;
    const criar = async (params, comCollab) => {
      if (!comCollab || !collabs.length) return (await G(conta, "POST", `${ig}/media`, params, IG)).id;
      try { const id = (await G(conta, "POST", `${ig}/media`, Object.assign({}, params, { collaborators: collabs }), IG)).id; usouCollab = true; return id; }
      catch (e) {
        const id = (await G(conta, "POST", `${ig}/media`, params, IG)).id; // sem o convite deu certo: o problema era o Collab
        avisoCollab = "publicado sem o Collab (" + collabs.map((u) => "@" + u).join(", ") + "): " + e.message;
        return id;
      }
    };
    let criacao;
    if (post.video) {
      criacao = await criar({ media_type: "REELS", video_url: URL_PUBLICA() + "/midia/" + post.video.arquivo, caption: legenda, share_to_feed: "true" }, true);
      for (let i = 0; i < 40; i++) { // vídeo demora mais para processar
        const st = await G(conta, "GET", criacao, { fields: "status_code,status" }, IG);
        if (st.status_code === "FINISHED") break;
        if (st.status_code === "ERROR") throw new Error("O Instagram recusou o vídeo: " + (st.status || ""));
        await dormir(5000);
      }
    } else if (!urls.length) throw new Error("O Instagram exige pelo menos uma imagem.");
    else if (urls.length === 1) {
      criacao = await criar({ image_url: urls[0], caption: legenda }, true);
    } else {
      const filhos = [];
      for (const u of urls) filhos.push(await criar({ image_url: u, is_carousel_item: "true" }, false));
      for (const f of filhos) await esperarContainer(conta, f);
      criacao = await criar({ media_type: "CAROUSEL", children: filhos.join(","), caption: legenda }, true);
    }
    if (!post.video) await esperarContainer(conta, criacao);
    const pub = await G(conta, "POST", `${ig}/media_publish`, { creation_id: criacao }, IG);
    let link = "";
    try { link = (await G(conta, "GET", pub.id, { fields: "permalink" }, IG)).permalink || ""; } catch { /* sem link */ }
    return { id: pub.id, link, avisoCollab, collab: usouCollab ? collabs : [] };
  }

  async function publicarFacebook(post, conta, legenda) {
    const pg = conta.pageId;
    if (!pg) throw new Error("A conta " + conta.apelido + " não tem Página do Facebook.");
    const urls = post.midias.map((m) => URL_PUBLICA() + "/midia/" + m.arquivo).slice(0, 10);
    let j;
    if (post.video) j = await G(conta, "POST", `${pg}/videos`, { file_url: URL_PUBLICA() + "/midia/" + post.video.arquivo, description: legenda });
    else if (!urls.length) j = await G(conta, "POST", `${pg}/feed`, { message: legenda });
    else if (urls.length === 1) j = await G(conta, "POST", `${pg}/photos`, { url: urls[0], message: legenda });
    else {
      const ids = [];
      for (const u of urls) ids.push((await G(conta, "POST", `${pg}/photos`, { url: u, published: "false" })).id);
      const params = { message: legenda };
      ids.forEach((id, i) => { params[`attached_media[${i}]`] = { media_fbid: id }; });
      j = await G(conta, "POST", `${pg}/feed`, params);
    }
    const idPost = j.post_id || j.id;
    return { id: idPost, link: idPost ? "https://www.facebook.com/" + idPost : "" };
  }

  const PUBLICADORES = { instagram: publicarInstagram, facebook: publicarFacebook, tiktok: (p) => tiktok.publicar(p) };
  const redeMeta = (r) => r === "instagram" || r === "facebook";

  // resultados por conta: chave "instagram:<conta>" e "facebook:<conta>"; o TikTok continua com uma conta só ("tiktok")
  async function publicar(post) {
    post.status = "publicando"; post.resultados = post.resultados || {}; post.legendasUsadas = post.legendasUsadas || {}; salvar();
    let falhou = false;
    const agora = () => new Date().toISOString();
    if (post.redes.some(redeMeta)) await prepararLegendas(post).catch(() => {}); // erro de uma conta fica em post.erroLegendas
    // checa repetição uma vez por conta, antes de qualquer rede (assim o IG publicado não trava o FB da mesma conta)
    const bloqueio = {};
    for (const cid of post.redes.some(redeMeta) ? post.contas || [] : []) {
      if (post.redes.filter(redeMeta).every((r) => post.resultados[r + ":" + cid] && post.resultados[r + ":" + cid].ok)) continue;
      const leg = legendaPara(post, cid);
      bloqueio[cid] = !leg ? (post.erroLegendas && post.erroLegendas[cid]) || "sem texto para esta conta" : await repeticaoPara(post, cid, leg, "publicar").catch(() => "");
    }
    for (const rede of post.redes) {
      if (rede === "tiktok") {
        if (post.resultados.tiktok && post.resultados.tiktok.ok) continue; // já foi: nunca publica repetido
        try {
          const teto = cfgP().tiktokPorDia || 15, dia = diaBR(Date.now());
          const feitosHoje = db.posts.filter((q) => q !== post && q.resultados && q.resultados.tiktok && q.resultados.tiktok.ok && diaBR(Date.parse(q.resultados.tiktok.em)) === dia).length;
          if (feitosHoje >= teto) throw new Error(`limite de ${teto} vídeos por dia no TikTok atingido (regra do TikTok para posts pela API). Sai amanhã se você tocar em Tentar de novo.`);
          const r = await PUBLICADORES.tiktok(post);
          post.resultados.tiktok = { ok: true, id: r.id, link: r.link, em: agora(), rede: "tiktok" };
          if (r.privado) post.resultados.tiktok.aviso = "saiu PRIVADO (app do TikTok ainda sem auditoria)";
        } catch (e) { falhou = true; post.resultados.tiktok = { ok: false, erro: e.message, em: agora(), rede: "tiktok" }; console.log("[HERUPU] marketing: falha no tiktok:", e.message); }
        salvar(); continue;
      }
      if (!(post.contas || []).length) { falhou = true; post.resultados[rede] = { ok: false, erro: "Nenhuma conta da Meta escolhida (Ajustes → Contas).", em: agora(), rede }; continue; }
      for (const cid of post.contas) {
        const chave = rede + ":" + cid;
        if (post.resultados[chave] && post.resultados[chave].ok) continue;
        const conta = contas.achar(cid);
        const base = { em: agora(), rede, contaId: cid, conta: arroba(conta), apelido: conta ? conta.apelido : "" };
        try {
          if (!conta) throw new Error("Essa conta foi removida do painel.");
          if (!contas.pronta(conta)) throw new Error("A conta " + conta.apelido + " não está conectada (Ajustes → Contas → Reconectar).");
          if (bloqueio[cid]) throw new Error(bloqueio[cid]);
          const legenda = limitarHashtags(legendaPara(post, cid));
          const r = rede === "instagram" ? await publicarInstagram(post, conta, legenda, collabsPara(post, conta)) : await publicarFacebook(post, conta, legenda);
          post.resultados[chave] = Object.assign(base, { ok: true, id: r.id, link: r.link });
          if (r.collab && r.collab.length) post.resultados[chave].collab = r.collab.map((u) => "@" + u);
          if (r.avisoCollab) post.resultados[chave].aviso = r.avisoCollab;
          post.legendasUsadas[cid] = legenda;
        } catch (e) {
          falhou = true;
          post.resultados[chave] = Object.assign(base, { ok: false, erro: e.message });
          console.log(`[HERUPU] marketing: falha no ${rede} ${base.conta}:`, e.message);
        }
        salvar();
      }
    }
    post.status = falhou ? "erro" : "publicado";
    post.atualizadoEm = agora();
    salvar();
    return post;
  }

  // ------------------------------------------------------------ agendador (a cada minuto)
  let trabalhando = false;
  async function rodarAgenda() {
    if (trabalhando || !(SENHA() || db.senha)) return;
    trabalhando = true;
    try {
      const agora = Date.now();
      const vencidos = db.posts.filter((p) => p.status === "aprovado" && p.quando && Date.parse(p.quando) <= agora);
      for (const p of vencidos) {
        await publicar(p).catch((e) => console.log("[HERUPU] agenda:", e.message));
      }
      if (db.config.autoResponder && metaPronta() && (!db.ultimaRonda || agora - db.ultimaRonda > 10 * 60e3)) {
        db.ultimaRonda = agora;
        await responderSozinho().catch((e) => console.log("[HERUPU] auto-resposta:", e.message));
      }
    } finally { trabalhando = false; }
  }
  // posts que ficaram "publicando" (servidor reiniciou no meio): volta para aprovado, sem repetir as redes que já foram
  db.posts.filter((p) => p.status === "publicando").forEach((p) => { p.status = "aprovado"; });
  setInterval(rodarAgenda, 60e3).unref();
  setTimeout(rodarAgenda, 15e3).unref();

  // ------------------------------------------------------------ IA (legendas e respostas)
  async function iaJson(sistema, texto, temperatura = 0.8) {
    const r = await chamarCerebro({
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: "user", parts: [{ text: texto }] }],
      generationConfig: { responseMimeType: "application/json", temperature: temperatura },
    });
    if (!r.ok) throw new Error("A IA não respondeu agora (" + (r.erro || "sem detalhe") + ").");
    const bruto = String(r.texto || "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const a = bruto.indexOf("{"), b = bruto.lastIndexOf("}");
    try { return JSON.parse(bruto.slice(a, b + 1)); } catch { throw new Error("A IA respondeu num formato inesperado. Tente de novo."); }
  }

  const ESTILO =
    "Escreva em português do Brasil, tom humano e direto, sem cara de IA. " +
    "Não use as palavras 'Descubra', 'Transforme', 'Revolucione', nem travessão longo. Poucos emojis (no máximo 2). " +
    "Nunca invente números, preços, promoções ou promessas que não estejam no contexto.";

  async function gerarLegenda({ tema, rede, extra }) {
    const recentes = (await legendasJaPublicadas().catch(() => [])).slice(0, 12).map((x) => "- " + String(x.texto).split("\n")[0].slice(0, 120)).join("\n");
    const sistema =
      "Você é o social media da empresa, especialista em conteúdo que viraliza. " + ESTILO + " Contexto da empresa: " + db.config.contexto + "\n" + PRODUTOS + "\n" + PLAYBOOK + "\n" +
      "Formato da legenda: 1ª linha é um gancho de no máximo 10 palavras; depois 3 a 6 linhas curtas de valor; " +
      "uma chamada para ação clara; no fim 3 a 5 hashtags relevantes. O app HERUPU é NACIONAL (todo o Brasil): não limite a Macapá, exceto em posts de energia solar e de segurança eletrônica. " +
      (rede === "facebook" ? "Para Facebook pode ser um pouco mais explicativa e com o link escrito por extenso. " : "No Instagram, o link vai como 'link na bio'. ") +
      "NUNCA repita conteúdo: use gancho, ângulo e informação diferentes destes posts já publicados (primeiras linhas):\n" + (recentes || "(nenhum ainda)") + "\n" +
      "Responda só com JSON: {\"legenda\": \"...\", \"ideia_imagem\": \"descrição curta da arte ideal\"}";
    const j = await iaJson(sistema, `Tema do post: ${tema}\n${extra ? "Observações: " + extra : ""}`);
    return { legenda: String(j.legenda || "").trim().slice(0, 2200), ideia_imagem: String(j.ideia_imagem || "").trim() };
  }

  async function analisarMidia({ imagens, tema, duracaoVideo }) {
    const arquivos = [].concat(imagens || []).filter((a) => /^[a-f0-9]{24}\.(jpg|png)$/.test(a) && fs.existsSync(path.join(DIR_MIDIA, a))).slice(0, 5);
    if (!arquivos.length) throw new Error("Anexe uma imagem ou um vídeo primeiro.");
    const recentes = (await legendasJaPublicadas().catch(() => [])).slice(0, 15).map((x) => "- " + String(x.texto).split("\n")[0].slice(0, 110)).join("\n");
    const segmentos = Object.entries(FOCOS).filter(([k]) => k !== "misto").map(([k, v]) => `${k} = ${v}`).join("\n");
    const sistema =
      "Você é o social media da HERUPU, especialista em alcance NACIONAL e conteúdo que viraliza no Instagram, Facebook e TikTok. " + ESTILO +
      " Contexto da empresa: " + db.config.contexto + "\n" + PRODUTOS + "\n" + PLAYBOOK + "\n" +
      "Você vai OLHAR a mídia anexada (" + (duracaoVideo ? `quadros de um vídeo de ${duracaoVideo} s` : arquivos.length > 1 ? `${arquivos.length} imagens de um carrossel` : "uma imagem") + ") e montar o post completo em cima do que aparece nela. " +
      "Descreva o que viu de verdade; não invente o que não está na mídia.\n" +
      "Escolha o segmento que mais combina:\n" + segmentos + "\n" +
      "ALCANCE NACIONAL: escreva para o Brasil todo. Coloque na legenda, de forma natural, 2 ou 3 palavras-chave que as pessoas digitam na busca do Instagram e do TikTok (ex.: 'eletricista', 'app para técnico', 'chamado de serviço'). " +
      "Não limite a Macapá. Só em energia solar e segurança eletrônica o atendimento é em Macapá e no Amapá: aí cite isso só na chamada final, mas mantenha gancho e hashtags nacionais.\n" +
      "Legenda: 1ª linha = gancho de até 10 palavras que para a rolagem; depois 3 a 5 linhas curtas de valor ligadas à imagem; chamada para ação clara (link na bio / WhatsApp (96) 98415-3280 / app). Sem hashtags dentro da legenda.\n" +
      "Hashtags: exatamente 5 (o Instagram aceita no máximo 5): 2 amplas nacionais do nicho, 2 de nicho específico do serviço mostrado e 1 da marca (#herupu). Sem acentos, sem espaços.\n" +
      "NUNCA repita: gancho e ângulo diferentes destes posts já publicados:\n" + (recentes || "(nenhum ainda)") + "\n" +
      "Responda só com JSON: {\"o_que_vi\": \"1 frase\", \"foco\": \"chave do segmento\", \"tema\": \"assunto em poucas palavras\", \"gancho\": \"...\", \"legenda\": \"...\", " +
      "\"hashtags\": [\"#...\"], \"formato\": \"imagem|carrossel|reels\", \"horario\": \"melhor horário de Brasília para postar, ex. 19:30\", \"dica\": \"1 dica curta para essa mídia render mais\"}";
    const partes = arquivos.map((a) => ({ inline_data: { mime_type: /\.png$/.test(a) ? "image/png" : "image/jpeg", data: fs.readFileSync(path.join(DIR_MIDIA, a)).toString("base64") } }));
    partes.push({ text: "Monte o post para esta mídia." + (tema ? " Observação do dono: " + tema : "") });
    const r = await chamarCerebro({
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: "user", parts: partes }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.85 },
    });
    if (!r.ok) throw new Error("A IA não conseguiu olhar a mídia agora (" + (r.erro || "sem detalhe") + "). Tente de novo em 1 minuto.");
    const bruto = String(r.texto || "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    let j; try { j = JSON.parse(bruto.slice(bruto.indexOf("{"), bruto.lastIndexOf("}") + 1)); } catch { throw new Error("A IA respondeu num formato inesperado. Tente de novo."); }
    const tags = [].concat(j.hashtags || []).map((t) => "#" + String(t).replace(/^#+/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase())
      .filter((t, i, a) => t.length > 2 && a.indexOf(t) === i).slice(0, 5);
    const legenda = String(j.legenda || "").replace(/(^|\s)#\S+/g, "").trim();
    return {
      o_que_vi: String(j.o_que_vi || "").slice(0, 300), foco: FOCOS[j.foco] ? j.foco : "tecnicos", tema: String(j.tema || "").slice(0, 300),
      gancho: String(j.gancho || legenda.split("\n")[0] || "").slice(0, 300), hashtags: tags,
      legenda: (legenda + (tags.length ? "\n\n" + tags.join(" ") : "")).slice(0, 2200),
      formato: duracaoVideo ? "reels" : arquivos.length > 1 ? "carrossel" : "imagem",
      horario: /^\d{1,2}:\d{2}$/.test(String(j.horario || "").trim()) ? String(j.horario).trim() : "", dica: String(j.dica || "").slice(0, 300),
    };
  }

  async function sugerirResposta(comentario, legendaDoPost) {
    const sistema =
      "Você responde comentários no Instagram da empresa. " + ESTILO + " Contexto: " + db.config.contexto + " " +
      "Kit de respostas aprovado pelo dono (use como base, sem copiar robótico):\n" + db.config.kit + "\n" +
      "Regras: resposta curta (1 a 2 frases), educada, chamando a pessoa para o próximo passo quando houver interesse. " +
      "Se for crítica ou reclamação, responda com calma e convide para o WhatsApp. Se for spam ou ofensa, devolva resposta vazia. " +
      "Responda só com JSON: {\"resposta\": \"...\", \"tipo\": \"duvida|interesse|elogio|reclamacao|spam|outro\"}";
    const j = await iaJson(sistema, `Post: ${String(legendaDoPost || "").slice(0, 300)}\nComentário: ${comentario}`, 0.5);
    return { resposta: String(j.resposta || "").trim().slice(0, 600), tipo: String(j.tipo || "outro") };
  }

  // ------------------------------------------------------------ comentários (de todas as contas)
  async function comentariosPendentes() {
    const prontas = contas.lista().filter(contas.pronta).filter((c) => c.igId);
    if (!prontas.length) throw new Error("Nenhuma conta do Instagram conectada (Ajustes → Contas).");
    const saida = [];
    for (const conta of prontas) {
      const eu = contas.usuarioLimpo(conta.igUsuario);
      let midias = [];
      try { midias = (await G(conta, "GET", `${conta.igId}/media`, { fields: "id,caption,permalink,timestamp,comments_count", limit: 15 }, IG)).data || []; }
      catch (e) { console.log("[HERUPU] comentários", arroba(conta), e.message); continue; }
      for (const m of midias.filter((x) => x.comments_count > 0)) {
        const cs = (await G(conta, "GET", `${m.id}/comments`, { fields: "id,text,username,timestamp,replies{username}", limit: 50 }, IG)).data || [];
        for (const c of cs) {
          if (contas.usuarioLimpo(c.username) === eu || db.respondidos[c.id]) continue;
          if ((c.replies && c.replies.data || []).some((r) => contas.usuarioLimpo(r.username) === eu)) continue;
          saida.push({ id: c.id, texto: c.text, usuario: c.username, quando: c.timestamp, post: (m.caption || "").slice(0, 120), link: m.permalink,
            contaId: conta.id, conta: arroba(conta), pessoal: conta.tipo === "pessoal" });
        }
      }
    }
    return saida.sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
  }
  async function responderComentario(contaId, id, texto) {
    const conta = contas.achar(contaId) || contas.padrao();
    await G(conta, "POST", `${id}/replies`, { message: texto }, IG);
    db.respondidos[id] = new Date().toISOString();
    salvar();
  }
  async function responderSozinho() {
    // a conta pessoal nunca responde sozinha com o kit da empresa
    const lista = (await comentariosPendentes()).filter((c) => !c.pessoal);
    for (const c of lista.slice(0, 10)) {
      const s = await sugerirResposta(c.texto, c.post);
      if (!s.resposta || s.tipo === "spam" || s.tipo === "reclamacao") continue; // reclamação fica para o dono
      await responderComentario(c.contaId, c.id, s.resposta);
      await dormir(4000);
    }
  }

  // ------------------------------------------------------------ relatório (por conta; padrão = conta padrão)
  async function relatorio(contaId) {
    const conta = (contaId && contas.achar(contaId)) || contas.padrao();
    if (!conta || !conta.igId) throw new Error("Nenhuma conta do Instagram conectada (Ajustes → Contas).");
    const ig = conta.igId;
    const dadosConta = await G(conta, "GET", ig, { fields: "username,followers_count,media_count" }, IG);
    const midias = (await G(conta, "GET", `${ig}/media`, { fields: "id,caption,timestamp,like_count,comments_count,permalink,media_type", limit: 20 }, IG)).data || [];
    let erroMetricas = "";
    for (const m of midias) {
      m.alcance = null;
      for (const metricas of ["views,reach,saved,shares", "reach,saved,shares", "reach", "views"]) {
        try {
          const ins = (await G(conta, "GET", `${m.id}/insights`, { metric: metricas }, IG)).data || [];
          for (const i of ins) m[{ reach: "alcance", saved: "salvos", shares: "compartilhamentos", views: "visualizacoes" }[i.name] || i.name] = i.values && i.values[0] ? i.values[0].value : i.total_value && i.total_value.value;
          break;
        } catch (e) { erroMetricas = erroMetricas || e.message; }
      }
      m.caption = (m.caption || "").slice(0, 90);
    }
    const semAlcance = midias.length && midias.every((m) => m.alcance == null);
    return { conta: dadosConta, contaId: conta.id, apelido: conta.apelido, midias, avisoMetricas: semAlcance ? "A Meta não liberou alcance/visualizações: " + erroMetricas : "" };
  }

  // ------------------------------------------------------------ estrategista viral
  function resumoParaIA(rel) {
    if (!rel) return "(sem dados de desempenho agora)";
    const linhas = rel.midias.slice(0, 15).map((m) =>
      `- ${String(m.timestamp).slice(0, 10)} ${m.media_type}: curtidas ${m.like_count || 0}, coment. ${m.comments_count || 0}` +
      (m.alcance != null ? `, alcance ${m.alcance}` : "") + (m.visualizacoes != null ? `, views ${m.visualizacoes}` : "") +
      (m.compartilhamentos != null ? `, compart. ${m.compartilhamentos}` : "") + ` | "${m.caption}"`);
    return `Conta @${rel.conta.username}: ${rel.conta.followers_count || 0} seguidores, ${rel.conta.media_count || 0} posts.\n` + linhas.join("\n");
  }
  function resumoLinks() {
    const l = Object.entries(db.links || {}).map(([c, x]) => `- ${x.nome} (/r/${c}): ${x.total || 0} cliques`);
    return l.length ? l.join("\n") : "(nenhum link rastreável criado ainda)";
  }
  async function diagnostico(contaId) {
    let rel = null; try { rel = await relatorio(contaId); } catch { /* sem dados */ }
    const sistema = "Você é um estrategista de crescimento orgânico em Instagram e TikTok, direto e honesto. " + ESTILO + "\n" + PRODUTOS + "\n" + PLAYBOOK +
      "\nAnalise os números reais abaixo, sem inventar dados. Responda só com JSON: " +
      "{\"resumo\": \"2 frases sinceras sobre a situação\", \"problemas\": [\"até 5 causas prováveis\"], \"acoes\": [\"5 ações concretas para os próximos 7 dias, em ordem de impacto\"], \"metas\": [\"3 metas medíveis para 30 dias\"]}";
    const j = await iaJson(sistema, "DESEMPENHO DO INSTAGRAM:\n" + resumoParaIA(rel) + "\n\nLINKS RASTREÁVEIS:\n" + resumoLinks(), 0.4);
    return { resumo: String(j.resumo || ""), problemas: [].concat(j.problemas || []).map(String), acoes: [].concat(j.acoes || []).map(String), metas: [].concat(j.metas || []).map(String) };
  }
  const FOCOS = {
    tecnicos: "captar TÉCNICOS para o app HERUPU Técnico em todo o Brasil (público: prestadores de serviço autônomos)",
    clientes: "captar CLIENTES para pedirem técnicos pelo app HERUPU Cliente",
    solar: "vender energia solar da HERUPU em Macapá e no Amapá",
    seguranca: "vender SEGURANÇA ELETRÔNICA da HERUPU (câmeras/CFTV, alarmes, cerca elétrica, interfone, controle de acesso) em Macapá e no Amapá",
    programacao: "vender PROGRAMAÇÃO DE SISTEMAS da HERUPU: sistemas, aplicativos, sites, automações e assistentes de IA sob medida para empresas de todo o Brasil",
    sistemas: "vender o HERUPU SISTEMAS para malharias e comunicação visual (teste grátis 7 dias)",
    misto: "crescimento geral da marca, priorizando a captação de técnicos",
  };
  const FOCOS_APP = ["tecnicos", "clientes", "misto"];
  // tom da conta pessoal do fundador
  const TOM_PESSOAL = "ESTA É A CONTA PESSOAL DO FUNDADOR, Aécio (@j_aecio_jr). Escreva em PRIMEIRA PESSOA, com tom de fundador contando o bastidor " +
    "(\"eu criei\", \"bastidor\", \"hoje eu\", \"o que aprendi\"), humano e verdadeiro, sem cara de anúncio. A empresa aparece como o que ele construiu; " +
    "a chamada final convida para conhecer a conta da empresa (que entra como Collab no post).";
  function sistemaRoteiro({ foco, n, formato, pessoal }) {
    if (pessoal) return sistemaRoteiro({ foco, n, formato }) + "\n" + TOM_PESSOAL + " Gancho, falas do Reel e legenda também em primeira pessoa do fundador.";
    const alvo = FOCOS[foco] || FOCOS.tecnicos;
    const doApp = FOCOS_APP.includes(foco) || !FOCOS[foco];
    const link = Object.keys(db.links || {}).find((c) => db.links[c].foco === foco) || "";
    return "Você é o estrategista e roteirista de conteúdo viral da HERUPU. " + ESTILO + "\n" + PRODUTOS + "\n" + PLAYBOOK +
      `\nObjetivo: ${alvo}.` +
      (formato ? `\nCrie ${n} post${n > 1 ? "s" : ""} no formato ${formato}, diferente${n > 1 ? "s entre si e" : ""} dos já publicados. ` : `\nCrie ${n} posts DIFERENTES entre si e diferentes dos já publicados. Pelo menos metade em formato reels. `) +
      "Misture objetivos: alcance (compartilhável), salvamento (útil), conversão (cadastro). Pense como o público pensa." +
      (link ? ` Na conversão, use o link rastreável ia.herupusistemas.com.br/r/${link}.` : "") +
      "\nPara reels: 3 a 6 cenas (7 a 25 s no total, gancho no primeiro segundo, final que dá vontade de rever ou mandar para alguém). " +
      (doApp ? "PENSE EM CONVERSÃO, não em encher o feed: cada Reel é uma MINI-HISTÓRIA com personagem, tensão e virada, mostrando o app HERUPU funcionando. " +
      "Estruturas que convertem: (1) Dor real → pedido no app → técnico recebe o chamado → a caminho → resolvido + avaliação → chamada; " +
      "(2) POV do técnico parado sem cliente → celular toca com chamado perto → ele aceita → 'seja o primeiro da sua cidade'; " +
      "(3) Antes x depois (cliente esperando dias por indicação x técnico chegando em minutos); (4) Erro/mito do ofício que gera comentário, fechando com o app. " :
      "PENSE EM CONVERSÃO: cada Reel é uma MINI-HISTÓRIA real do serviço deste segmento (problema do cliente → a HERUPU resolve → resultado), " +
      "ou um erro/mito comum que gera comentário, ou um antes x depois. Fale SÓ deste segmento, sem citar o app de chamados. " +
      "Neste segmento use apenas cenas do tipo video (não use tipos app_). ") +
      "Cada cena é um objeto: tipo = video (filmagem real) | app_pedido (tela do cliente pedindo) | app_chamado (celular do técnico com novo chamado) | app_mapa (técnico a caminho no mapa) | app_avaliacao (serviço concluído 5 estrelas); " +
      "tela = texto curto que aparece no vídeo (máx. 8 palavras); fala = o que o narrador diz (natural, como gente falando, sem instruções); " +
      "visual = o que aparece; busca = (só tipo video) 2 a 4 palavras EM INGLÊS bem visuais para achar a filmagem num banco de vídeos (ex.: \"air conditioner dripping water\", \"electrician walking to house\"); " +
      "flow = (só tipo video) prompt completo, em português, para gerar essa cena no Google Flow/Veo em vídeo vertical 9:16 realista: descreva o cenário, a ação, a câmera e a luz; " +
      "quando o Leão HERUPU aparecer, descreva-o SEMPRE igual: leão humanoide realista, juba verde com detalhes de circuito, pelagem dourada, camisa polo azul com a logo HERUPU no peito, calça preta, postura confiante; " +
      "se houver fala, escreva entre aspas a frase exata em português do Brasil, voz masculina, uma única vez, sem repetir palavras. " +
      "Use o Leão HERUPU como personagem em pelo menos uma cena de video (é a marca registrada e o que mais deu visualização). " +
      "servico e local = (tipos app_) serviço e bairro/cidade realistas de QUALQUER parte do Brasil, variando a cada Reel (ex.: \"Ar-condicionado pingando\", \"Moema, São Paulo\" ou \"Boa Viagem, Recife\"). " + (doApp ? "Use pelo menos 2 cenas de app em cada Reel. " : "") +
      "Para carrossel: o texto de cada slide (slide 1 = gancho, último = chamada). " +
      "Para imagem/story: o texto da arte. " +
      "\nResponda só com JSON: {\"posts\": [{\"dia\": 1, \"horario\": \"18:30\", \"formato\": \"reels|carrossel|imagem|story\", \"objetivo\": \"alcance|salvamento|conversao\", " +
      "\"titulo\": \"nome curto\", \"gancho\": \"primeira frase/tela\", \"roteiro\": [\"texto do slide/arte\"], \"cenas\": [{\"tipo\": \"video|app_pedido|app_chamado|app_mapa|app_avaliacao\", \"tela\": \"...\", \"fala\": \"...\", \"visual\": \"...\", \"busca\": \"...\", \"servico\": \"...\", \"local\": \"...\", \"flow\": \"...\"}], " +
      "\"ideia_arte\": \"o que gravar ou desenhar, com o leão HERUPU quando fizer sentido\", \"legenda\": \"legenda pronta com CTA e 3 a 5 hashtags\"}]}";
  }
  function postDoItem(x, quando, foco) {
    const p = limparPost({ tema: String(x.titulo || x.gancho || "").slice(0, 300), legenda: String(x.legenda || ""), redes: ["instagram"], quando });
    p.formato = FORMATOS.includes(x.formato) ? x.formato : "imagem";
    p.objetivo = String(x.objetivo || "");
    p.gancho = String(x.gancho || "").slice(0, 300);
    p.cenas = [].concat(x.cenas || []).filter((c) => c && typeof c === "object").slice(0, 8).map((c) => ({
      tipo: /^(video|app_pedido|app_chamado|app_mapa|app_avaliacao)$/.test(c.tipo) && (FOCOS_APP.includes(foco) || !/^app_/.test(c.tipo)) ? c.tipo : "video",
      tela: String(c.tela || "").slice(0, 90), fala: String(c.fala || "").slice(0, 300), visual: String(c.visual || "").slice(0, 200), busca: String(c.busca || "").slice(0, 60),
      servico: String(c.servico || "").slice(0, 40), local: String(c.local || "").slice(0, 30), flow: String(c.flow || "").slice(0, 1200) }));
    p.roteiro = [].concat(x.roteiro || []).map((t) => String(t).slice(0, 400)).slice(0, 12);
    if (!p.roteiro.length && p.cenas.length) p.roteiro = p.cenas.map((c) => `${c.tela} — fala: ${c.fala} (${c.visual})`);
    p.ideiaImagem = String(x.ideia_arte || "").slice(0, 500);
    p.origem = "plano"; p.foco = foco;
    const rota = resolverRota(foco);
    if (rota.contas.length) p.contas = rota.contas;
    return p;
  }
  async function planoDaSemana({ foco, quantidade, inicio }) {
    const n = Math.min(Math.max(Number(quantidade) || 7, 3), 10);
    let rel = null; try { rel = await relatorio(); } catch { /* sem dados */ }
    const ja = (await legendasJaPublicadas().catch(() => [])).slice(0, 20).map((x) => "- " + String(x.texto).split("\n")[0].slice(0, 100)).join("\n");
    const sistema = sistemaRoteiro({ foco, n });
    const j = await iaJson(sistema, "Desempenho recente:\n" + resumoParaIA(rel) + "\n\nJá publicados (não repetir):\n" + (ja || "(nenhum)"), 0.9);
    const lista = [].concat(j.posts || []).slice(0, n);
    if (!lista.length) throw new Error("A IA não devolveu o plano. Tente de novo.");
    const base = inicio && !isNaN(Date.parse(inicio)) ? new Date(inicio) : new Date(Date.now() + 864e5);
    const criados = [];
    lista.forEach((x, i) => {
      const dia = Math.min(Math.max(Number(x.dia) || i + 1, 1), 14) - 1;
      const [hh, mm] = String(x.horario || "18:30").split(":").map((v) => Number(v) || 0);
      // horário de Brasília (UTC-3), mesmo com o servidor em outro fuso
      const b3 = new Date(base.getTime() - 3 * 3600e3);
      const quando = new Date(Date.UTC(b3.getUTCFullYear(), b3.getUTCMonth(), b3.getUTCDate() + dia, hh + 3, mm));
      const p = postDoItem(x, quando.toISOString(), foco);
      db.posts.push(p); criados.push(p);
    });
    salvar();
    return criados;
  }

  // ------------------------------------------------------------ links rastreáveis (/r/codigo)
  function hojeLocal() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
  function contarClique(codigo, res) {
    const l = db.links[codigo];
    if (!l) { res.writeHead(302, { Location: "https://tecnico.herupusistemas.com.br" }); return res.end(); }
    l.total = (l.total || 0) + 1;
    l.dias = l.dias || {}; l.dias[hojeLocal()] = (l.dias[hojeLocal()] || 0) + 1;
    salvar();
    const u = new URL(l.destino);
    if (!u.searchParams.has("utm_source")) { u.searchParams.set("utm_source", "herupu"); u.searchParams.set("utm_campaign", codigo); }
    res.writeHead(302, { Location: u.toString(), "Cache-Control": "no-store" });
    res.end();
  }
  function criarLink({ nome, destino, codigo, foco }) {
    let u;
    try { u = new URL(String(destino || "")); } catch { throw new Error("Endereço de destino inválido. Use https://..."); }
    if (u.protocol !== "https:") throw new Error("O destino precisa começar com https://");
    const cod = String(codigo || nome || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || crypto.randomBytes(3).toString("hex");
    if (db.links[cod]) throw new Error("Já existe um link com o código " + cod + ".");
    db.links[cod] = { nome: String(nome || cod).slice(0, 80), destino: u.toString(), foco: FOCOS[foco] ? foco : "", total: 0, dias: {}, criadoEm: new Date().toISOString() };
    salvar();
    return cod;
  }

  // ------------------------------------------------------------ mídia
  function salvarMidia(base64, tipo) {
    const ext = { "image/jpeg": "jpg", "image/png": "png" }[tipo];
    if (!ext) throw new Error("Envie a imagem em JPG ou PNG.");
    const dados = Buffer.from(base64, "base64");
    if (dados.length < 100) throw new Error("Imagem vazia.");
    const arquivo = crypto.randomBytes(12).toString("hex") + "." + ext;
    fs.writeFileSync(path.join(DIR_MIDIA, arquivo), dados);
    return { id: arquivo.split(".")[0], arquivo, url: "/midia/" + arquivo };
  }
  // vídeo do post enviado direto: mantém o SOM, encaixa em 9:16 sem cortar (faixas escuras), até 3 min
  function padronizarVideoPost(entrada, destino, pronto) {
    require("child_process").execFile("ffmpeg", ["-y", "-loglevel", "error", "-i", entrada, "-t", "180",
      "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x07070b,fps=30,setsar=1,format=yuv420p",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "128k",
      "-movflags", "+faststart", destino], { timeout: 600000 }, pronto);
  }
  // tira 3 fotos do vídeo (começo, meio e fim) para a IA entender o conteúdo
  async function quadrosDoVideo(arquivoMp4) {
    const ent = path.join(DIR_MIDIA, arquivoMp4), dur = estudio ? await estudio.duracao(ent).catch(() => 10) : 10, saida = [];
    for (const fr of [0.12, 0.5, 0.85]) {
      const arq = crypto.randomBytes(12).toString("hex") + ".jpg";
      await new Promise((ok) => require("child_process").execFile("ffmpeg", ["-y", "-loglevel", "error", "-ss", String((dur * fr).toFixed(2)), "-i", ent,
        "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "4", path.join(DIR_MIDIA, arq)], { timeout: 60000 }, () => ok()));
      if (fs.existsSync(path.join(DIR_MIDIA, arq))) saida.push(arq);
    }
    return { quadros: saida, duracao: Math.round(dur) };
  }
  function receberVideoPost(req, res) {
    const auth = autorizado(req);
    if (!auth.ok) return enviarJson(res, auth.status, { erro: auth.erro });
    const arq = crypto.randomBytes(12).toString("hex") + ".mp4", bruto = path.join(DIR_MIDIA, arq + ".envio"), destino = path.join(DIR_MIDIA, arq);
    const out = fs.createWriteStream(bruto); let tam = 0, cancelado = false;
    req.on("data", (d) => { tam += d.length; if (tam > 300 * 1024 * 1024 && !cancelado) { cancelado = true; req.destroy(); out.destroy(); fs.rm(bruto, () => {}); enviarJson(res, 413, { erro: "Vídeo maior que 300 MB." }); } });
    req.pipe(out);
    out.on("finish", () => {
      if (cancelado) return;
      if (tam < 1000) { fs.rm(bruto, () => {}); return enviarJson(res, 400, { erro: "Arquivo vazio." }); }
      padronizarVideoPost(bruto, destino, (e) => {
        fs.rm(bruto, () => {});
        if (e) { fs.rm(destino, () => {}); return enviarJson(res, 400, { erro: "Não consegui abrir esse vídeo. Envie em MP4 ou MOV." }); }
        quadrosDoVideo(arq).then((q) => enviarJson(res, 200, { video: { arquivo: arq, url: "/midia/" + arq }, quadros: q.quadros, duracao: q.duracao }))
          .catch(() => enviarJson(res, 200, { video: { arquivo: arq, url: "/midia/" + arq }, quadros: [], duracao: 0 }));
      });
    });
  }
  // TikTok só aceita vídeo: transforma as imagens do post num vídeo curto narrado, fechando com o Leão HERUPU
  async function videoTiktokDasImagens(p) {
    if (!estudio || p.video || (p.videoTiktok && p.videoTiktok.arquivo) || !p.midias.length) return;
    const gancho = limparLinha(p.gancho || String(p.legenda || "").split("\n")[0]).replace(/#\S+/g, "").slice(0, 160);
    const cenas = p.midias.slice(0, 5).map((m, i) => ({ tela: "", fala: i === 0 ? gancho : "", modelo: { arquivo: m.arquivo, inteira: true } }));
    const v = await montarReel(p, { cenas, soTiktok: true });
    v.daImagem = true; v.de = p.midias.map((m) => m.arquivo).join(",");
  }
  function servirMidia(res, url) {
    const nome = path.basename(url);
    if (!/^[a-f0-9]{24}\.(jpg|png|mp4)$/.test(nome)) { res.writeHead(404); return res.end(); }
    fs.readFile(path.join(DIR_MIDIA, nome), (err, d) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TIPOS[path.extname(nome)], "Cache-Control": "public, max-age=604800" });
      res.end(d);
    });
  }

  // ------------------------------------------------------------ posts
  function limparPost(entrada, existente) {
    const p = existente || { id: novoId(), criadoEm: new Date().toISOString(), status: "rascunho", resultados: {} };
    if (entrada.redes) p.redes = entrada.redes.filter((r) => PUBLICADORES[r]);
    if (!p.redes || !p.redes.length) p.redes = ["instagram"];
    if (typeof entrada.legenda === "string") {
      const nova = limitarHashtags(entrada.legenda.slice(0, 2200));
      if (nova !== p.legenda) p.legendas = {}; // texto mudou: as versões das outras contas são refeitas
      p.legenda = nova;
    }
    // contas da Meta (Página + Instagram) onde o post sai; padrão = conta padrão
    if (Array.isArray(entrada.contas)) {
      const novas = [...new Set(entrada.contas.map(String))].filter((id) => contas.achar(id)).slice(0, 10);
      if (JSON.stringify(novas) !== JSON.stringify(p.contas || [])) p.legendas = {};
      p.contas = novas;
    }
    if (!p.contas || !p.contas.length) p.contas = contas.padrao() ? [contas.padrao().id] : [];
    if (entrada.collab !== undefined) p.collab = limparCollab(entrada.collab);
    if (!p.collab) p.collab = [];
    if (typeof entrada.tema === "string") p.tema = entrada.tema.slice(0, 300);
    if (Array.isArray(entrada.midias)) p.midias = entrada.midias.filter((m) => m && /^[a-f0-9]{24}\.(jpg|png)$/.test(m.arquivo)).slice(0, 10)
      .map((m) => ({ arquivo: m.arquivo, url: "/midia/" + m.arquivo }));
    if (!p.midias) p.midias = [];
    // vídeo enviado direto pelo Aécio (Reel / TikTok); null tira o vídeo
    if (entrada.video === null) { p.video = null; if (p.formato === "reels") p.formato = p.midias.length > 1 ? "carrossel" : "imagem"; }
    else if (entrada.video && /^[a-f0-9]{24}\.mp4$/.test(entrada.video.arquivo || "") && fs.existsSync(path.join(DIR_MIDIA, entrada.video.arquivo))) {
      if (!p.video || p.video.arquivo !== entrada.video.arquivo) { p.video = { arquivo: entrada.video.arquivo, url: "/midia/" + entrada.video.arquivo, proprio: true }; p.videoTiktok = null; }
    }
    if (typeof entrada.foco === "string" && FOCOS[entrada.foco]) p.foco = entrada.foco;
    if (p.videoTiktok && p.videoTiktok.daImagem && p.videoTiktok.de !== p.midias.map((m) => m.arquivo).join(",")) p.videoTiktok = null; // imagens mudaram: refaz o vídeo do TikTok
    if (entrada.quando !== undefined) p.quando = entrada.quando && !isNaN(Date.parse(entrada.quando)) ? new Date(entrada.quando).toISOString() : null;
    if (p.legenda === undefined) p.legenda = "";
    if (typeof entrada.formato === "string" && FORMATOS.includes(entrada.formato)) p.formato = entrada.formato;
    if (p.video && p.video.proprio) p.formato = "reels";
    p.atualizadoEm = new Date().toISOString();
    return p;
  }
  // ------------------------------------------------------------ nunca repetir conteúdo (por conta e entre contas)
  const normalizar = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/#\S+/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9 ]/g, " ");
  const palavras = (t) => new Set(normalizar(t).split(/\s+/).filter((w) => w.length > 2));
  function parecido(a, b) {
    const A = palavras(a), B = palavras(b);
    if (A.size < 4 || B.size < 4) return 0;
    let comum = 0; A.forEach((w) => { if (B.has(w)) comum++; });
    return comum / Math.min(A.size, B.size);
  }
  const diaBR = (ms) => new Date(Number(ms) - 3 * 3600e3).toISOString().slice(0, 10);
  const dataBR = (ms) => new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  // no máximo 5 hashtags por post (as que passarem saem do texto)
  function limitarHashtags(texto, max = 5) {
    let n = 0;
    return String(texto || "").replace(/(^|\s)#[\p{L}\p{N}_]+/gu, (m) => (++n <= max ? m : "")).replace(/[ \t]+\n/g, "\n").replace(/[ \t]+$/, "");
  }
  function limparCollab(v) {
    return [...new Set([].concat(v || []).join(" ").split(/[\s,;]+/).map(contas.usuarioLimpo).filter((u) => /^[a-z0-9._]{1,30}$/.test(u)))].slice(0, 3);
  }
  // texto de cada conta: a 1ª conta usa a legenda; as outras recebem uma versão reescrita (o mesmo texto não sai em duas contas)
  function legendaPara(p, cid) {
    const ids = p.contas || [];
    if (!ids.length || ids[0] === cid) return p.legenda || "";
    return (p.legendas || {})[cid] || "";
  }
  async function gerarVariante(p, conta, outras) {
    const pessoal = conta.tipo === "pessoal";
    const sistema = "Você reescreve legendas de redes sociais. " + ESTILO + (pessoal ? " " + TOM_PESSOAL : "") +
      ` Reescreva a legenda abaixo para publicar na conta @${conta.igUsuario} (${conta.apelido}). Mesma mensagem, mesma chamada para ação e mesmos links/contatos, ` +
      "mas com OUTRO gancho, outra ordem e outras palavras: não pode parecer o mesmo texto. No máximo 5 hashtags, no fim. Responda só com JSON: {\"legenda\": \"...\"}";
    for (let t = 0; t < 3; t++) {
      const j = await iaJson(sistema, "Legenda original:\n" + p.legenda, 0.9 + t * 0.05).catch(() => ({}));
      const txt = limitarHashtags(String(j.legenda || "").trim()).slice(0, 2200);
      if (txt && outras.every((o) => parecido(o, txt) < 0.6)) return txt;
    }
    throw new Error("A IA não conseguiu escrever um texto diferente para " + arroba(conta) + " agora. Tente de novo em 1 minuto.");
  }
  async function prepararLegendas(p) {
    p.legendas = p.legendas || {}; p.erroLegendas = {};
    const ids = p.contas || [];
    for (const cid of ids.slice(1)) {
      if (p.legendas[cid]) continue;
      const conta = contas.achar(cid);
      if (!conta || !p.legenda) continue;
      try { p.legendas[cid] = await gerarVariante(p, conta, ids.map((x) => legendaPara(p, x)).filter(Boolean)); }
      catch (e) { p.erroLegendas[cid] = e.message; }
    }
    salvar();
    const erros = Object.values(p.erroLegendas);
    if (erros.length) throw new Error(erros[0]);
  }
  // histórico: o que já saiu em cada conta (local + legendas lidas do Instagram de cada conta)
  const cacheIG = {}; // contaId -> { em, lista }
  async function historico() {
    const h = [];
    for (const p of db.posts) for (const [k, r] of Object.entries(p.resultados || {})) {
      const cid = k.split(":")[1];
      if (!r || !r.ok || !cid) continue;
      h.push({ postId: p.id, contaId: cid, texto: (p.legendasUsadas || {})[cid] || legendaPara(p, cid) || p.legenda, em: Date.parse(r.em) || Date.parse(p.atualizadoEm),
        midias: (p.midias || []).map((m) => m.arquivo), onde: "post publicado em " + (r.conta || "outra conta") + " em " + dataBR(Date.parse(r.em) || Date.now()) });
    }
    for (const c of contas.lista().filter(contas.pronta).filter((x) => x.igId)) {
      const cc = cacheIG[c.id];
      if (!cc || Date.now() - cc.em > 10 * 60e3) {
        try {
          const d = (await G(c, "GET", `${c.igId}/media`, { fields: "id,caption,timestamp", limit: 40 }, IG)).data || [];
          cacheIG[c.id] = { em: Date.now(), lista: d.map((m) => ({ mediaId: m.id, contaId: c.id, texto: m.caption || "", em: Date.parse(m.timestamp), onde: "post do Instagram " + arroba(c) + " em " + dataBR(Date.parse(m.timestamp)) })) };
        } catch { if (!cc) cacheIG[c.id] = { em: Date.now() - 8 * 60e3, lista: [] }; } // sem acesso agora: usa só o histórico local
      }
      h.push(...cacheIG[c.id].lista);
    }
    return h.sort((a, b) => b.em - a.em);
  }
  async function legendasJaPublicadas() { return historico(); }
  // modo "aprovar" também olha os posts já agendados; "publicar" olha só o que já saiu
  async function repeticaoPara(p, cid, texto, modo) {
    const conta = contas.achar(cid), nome = arroba(conta);
    const dia = diaBR(modo === "aprovar" && p.quando ? Date.parse(p.quando) : Date.now());
    const idsDoPost = new Set(Object.values(p.resultados || {}).map((r) => r && r.id).filter(Boolean));
    for (const x of await historico()) {
      if (x.postId === p.id || (x.mediaId && idsDoPost.has(x.mediaId))) continue;
      const sim = parecido(texto, x.texto) >= 0.7;
      if (sim && x.contaId === cid) return `${nome}: essa legenda é quase igual a um ${x.onde}. Para não repetir conteúdo, mude o texto (ou gere outro com a IA).`;
      if (sim && diaBR(x.em) === dia) return `${nome}: o mesmo texto já saiu no mesmo dia (${x.onde}). Mude o texto ou publique em outro dia.`;
    }
    for (const c2 of p.contas || []) {
      if (c2 === cid) continue;
      const outro = legendaPara(p, c2);
      if (outro && parecido(outro, texto) >= 0.7) return `${nome} e ${arroba(contas.achar(c2))} ficariam com o mesmo texto no mesmo dia. Gere a versão de cada conta de novo.`;
    }
    const imgs = new Set((p.midias || []).map((m) => m.arquivo));
    if (imgs.size && db.posts.some((q) => q !== p && (q.midias || []).length === imgs.size && q.midias.every((m) => imgs.has(m.arquivo)) &&
      Object.entries(q.resultados || {}).some(([k, r]) => r && r.ok && k.endsWith(":" + cid)))) return `${nome}: essas mesmas imagens já foram publicadas nessa conta. Use uma arte nova.`;
    const outrosDoDia = db.posts.filter((q) => q !== p && (q.contas || []).includes(cid) && (
      Object.entries(q.resultados || {}).some(([k, r]) => r && r.ok && k.endsWith(":" + cid) && diaBR(Date.parse(r.em)) === dia) ||
      (modo === "aprovar" && q.status === "aprovado" && q.quando && diaBR(Date.parse(q.quando)) === dia)));
    if (conta && conta.tipo === "pessoal" && outrosDoDia.length) return `${nome} é a conta pessoal: limite de 1 post por dia (já tem um em ${dia.split("-").reverse().join("/")}).`;
    if (modo === "aprovar") for (const q of outrosDoDia.filter((x) => x.status === "aprovado")) {
      if (parecido(legendaPara(q, cid), texto) >= 0.7) return `${nome}: já tem um post agendado quase igual nesse dia.`;
    }
    if (modo === "aprovar") for (const q of db.posts.filter((x) => x !== p && x.status === "aprovado" && x.quando && diaBR(Date.parse(x.quando)) === dia)) {
      for (const c2 of (q.contas || []).filter((x) => x !== cid)) if (parecido(legendaPara(q, c2), texto) >= 0.7) return `${nome}: o mesmo texto já está agendado em ${arroba(contas.achar(c2))} nesse dia.`;
    }
    return "";
  }
  async function repeticoes(p, modo) {
    if (!p.redes.some(redeMeta)) {
      // só TikTok: mantém a trava antiga de legenda repetida
      for (const x of await historico()) if (x.postId !== p.id && parecido(p.legenda, x.texto) >= 0.7) return "Essa legenda é quase igual a um " + x.onde + ".";
      return "";
    }
    for (const cid of p.contas || []) {
      const leg = legendaPara(p, cid);
      if (!leg) return (p.erroLegendas && p.erroLegendas[cid]) || `Falta o texto de ${arroba(contas.achar(cid))}.`;
      const r = await repeticaoPara(p, cid, leg, modo);
      if (r) return r;
    }
    return "";
  }
  // Collab: o que o post pedir + na conta pessoal, sempre a conta da empresa do segmento
  function collabsPara(p, conta) {
    let l = (p.collab || []).slice();
    if (conta.tipo === "pessoal") {
      const empresa = contas.achar(resolverRota(p.foco || "tecnicos").contas[0]);
      if (empresa) l = [contas.usuarioLimpo(empresa.igUsuario)].concat(l);
    }
    const eu = contas.usuarioLimpo(conta.igUsuario);
    return [...new Set(l)].filter((u) => u && u !== eu).slice(0, 3);
  }

  function problemasDoPost(p) {
    const lista = [];
    if (!p.legenda.trim()) lista.push("falta a legenda");
    if (p.redes.some(redeMeta) && !(p.contas || []).length) lista.push("escolha pelo menos uma conta do Instagram/Facebook (conecte em Ajustes → Contas)");
    if (p.redes.some(redeMeta) && (p.contas || []).some((id) => !contas.achar(id))) lista.push("uma das contas escolhidas foi removida: edite o post");
    if (p.redes.includes("instagram") && !p.midias.length && !p.video) lista.push("o Instagram exige imagem ou vídeo (toque em ✦ Gerar arte ou ✦ Gerar Reel)");
    if (p.redes.includes("instagram") && p.midias.some((m) => !/\.jpg$/.test(m.arquivo))) lista.push("o Instagram só aceita JPG");
    if (p.formato === "reels" && !p.video) lista.push("é um Reel: toque em ✦ Gerar Reel para o agente montar o vídeo com narração");
    if (p.redes.includes("tiktok") && !p.video && !p.videoTiktok) lista.push("o TikTok só publica vídeo: anexe um vídeo ou uma imagem (a imagem vira vídeo sozinha ao aprovar)");
    if (p.formato === "story") lista.push("é um story: publique pelo app do Instagram (a API não agenda stories com figurinhas)");
    return lista;
  }

  // ------------------------------------------------------------ conectar pela Meta (login): várias Páginas, ver contas-meta.js
  function paginaRetorno(res, ok, texto, extra) {
    const destino = "/marketing.html?meta=" + (ok ? "ok" : "erro") + "&msg=" + encodeURIComponent(texto) + (extra || "");
    res.writeHead(302, { Location: destino, "Cache-Control": "no-store" });
    res.end();
  }
  async function retornoMeta(req, res) {
    try {
      const r = await contas.receberRetorno(new URL(req.url, "http://x"));
      if (r.tipo === "reconectado") return paginaRetorno(res, true, `Conta ${r.conta.apelido} reconectada (Página ${r.conta.pageNome}${r.conta.igUsuario ? ", Instagram @" + r.conta.igUsuario : ""}).`);
      return paginaRetorno(res, true, "Login feito. Agora marque as contas que quer adicionar (Ajustes).", "&escolha=" + r.escolha);
    } catch (e) {
      console.log("[HERUPU] conexão Meta:", e.message);
      return paginaRetorno(res, false, e.message);
    }
  }

  // ------------------------------------------------------------ estúdio (arte e Reel), usado pelo painel e pelo piloto
  const limparLinha = (t) => String(t).replace(/^\s*(\d+[-–]?\d*\s*s?:|slide\s*\d+:|cena\s*\d+:)\s*/i, "").trim();
  const roteiroDe = (p) => (p.roteiro && p.roteiro.length ? p.roteiro : [p.gancho || p.tema || p.legenda.split("\n")[0]]).filter(Boolean);
  const CHAMADAS = { clientes: "Peça seu técnico pelo app", solar: "Chama no WhatsApp", seguranca: "Orçamento no WhatsApp", programacao: "Orçamento no WhatsApp", sistemas: "Teste grátis · link na bio" };
  const chamadaDe = (p) => CHAMADAS[p.foco] || "Cadastro grátis · link na bio";
  async function montarArte(p, modelo) {
    const roteiro = roteiroDe(p);
    const titulo = limparLinha(p.gancho || roteiro[0] || p.tema);
    const dados = { titulo, destaque: "", texto: roteiro.slice(p.gancho ? 0 : 1, 4).map(limparLinha).join(" · ").slice(0, 220), chamada: chamadaDe(p) };
    const m = modelo ? await estudio.arteModelo(modelo, Object.assign({}, dados, { texto: dados.texto.slice(0, 120) })) : await estudio.arte(dados);
    p.midias = (p.midias || []).concat([m]).slice(-10);
    return m;
  }
  function cenasDe(p) {
    const roteiro = roteiroDe(p);
    return (p.cenas && p.cenas.length) ? p.cenas : roteiro.slice(0, 7).map((t) => {
      const txt = limparLinha(t), fala = (txt.match(/fala:\s*(.+)$/i) || [])[1] || txt.replace(/texto:\s*/i, "");
      const tela = ((txt.match(/texto(?: na tela)?:\s*([^—|]+)/i) || [])[1] || txt).split(/fala:/i)[0].slice(0, 90);
      return { tela: tela.trim(), fala: fala.trim().slice(0, 300) };
    });
  }
  const ASSINATURAS = { clientes: "Técnico perto de você pelo app", solar: "Energia solar com quem entende", seguranca: "Segurança eletrônica com quem entende", programacao: "Seu sistema do seu jeito", sistemas: "Sua empresa organizada de verdade" };
  async function montarReel(p, opcoes = {}) {
    const cenas = opcoes.cenas || cenasDe(p);
    const v = await estudio.reel(cenas, p.foco === "clientes" ? "Peça pelo app HERUPU" : chamadaDe(p),
      { pexels: db.config.pexels || env("PEXELS_KEY"), pixabay: db.config.pixabay || env("PIXABAY_KEY") }, ASSINATURAS[p.foco] || "Seja o primeiro da sua cidade");
    if (opcoes.soTiktok) { p.videoTiktok = v; return v; }
    p.video = v; p.formato = "reels";
    return v;
  }

  // ------------------------------------------------------------ banco de modelos (imagens e vídeos que o Aécio já criou)
  db.modelos = db.modelos || [];
  // pronta = arte que já tem texto (entra inteira como cena do Reel, nunca recebe texto por cima)
  function registrarModelo(arquivo, nome, tipo, foco, pronta) {
    const m = { arquivo, url: "/midia/" + arquivo, tipo, nome: String(nome || "").slice(0, 80), foco: FOCOS[foco] ? foco : "todos", pronta: Boolean(pronta) && tipo === "imagem", usos: 0, criadoEm: new Date().toISOString() };
    db.modelos.push(m); salvar();
    return m;
  }
  // escolhe o modelo menos usado (sorteio entre os empatados), para variar o fundo a cada post
  // modelos marcados com o segmento do post vêm primeiro; depois os de "todos". Nunca usa modelo de outro segmento.
  function escolherModelo(tipo, foco, pronta = false) {
    const ok = (m) => m.tipo === tipo && Boolean(m.pronta) === pronta && fs.existsSync(path.join(DIR_MIDIA, m.arquivo));
    let lista = db.modelos.filter((m) => ok(m) && foco && m.foco === foco);
    if (!lista.length) lista = db.modelos.filter((m) => ok(m) && (m.foco || "todos") === "todos");
    if (!lista.length) return null;
    const menor = Math.min(...lista.map((m) => m.usos || 0));
    const cand = lista.filter((m) => (m.usos || 0) === menor);
    const m = cand[Math.floor(Math.random() * cand.length)];
    m.usos = (m.usos || 0) + 1; m.ultimoUso = new Date().toISOString();
    return m;
  }
  // ------------------------------------------------------------ FICHAS + ESCOLHA POR ASSUNTO (dez/2026)
  // Antes o fundo era sorteado só pelo segmento, e a imagem não batia com o texto. Agora:
  // 1) a IA olha cada modelo uma vez e escreve uma "ficha" do que aparece nele;
  // 2) para cada post, a IA escolhe os modelos cuja ficha combina com o assunto (ou nenhum);
  // 3) sem modelo que combine, a cena usa a busca do roteiro (banco grátis) ou o fundo da marca, nunca uma imagem aleatória.
  const quadroDe = (entrada, segundo, destino) => new Promise((ok) => require("child_process").execFile("ffmpeg",
    ["-y", "-loglevel", "error", "-ss", String(segundo), "-i", entrada, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", destino], { timeout: 60000 }, (e) => ok(!e && fs.existsSync(destino))));
  async function duracaoDe(arq) {
    return new Promise((ok) => require("child_process").execFile("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", arq], { timeout: 30000 },
      (e, out) => ok(e ? 0 : Number(String(out).trim()) || 0)));
  }
  // imagens (base64) para a IA olhar: a própria imagem, ou quadros de um vídeo
  async function quadrosParaIA(arquivo, n = 1) {
    const ent = path.join(DIR_MIDIA, path.basename(arquivo));
    if (!fs.existsSync(ent)) return [];
    if (!/\.mp4$/i.test(ent)) {
      const tmp = path.join(DIR_MIDIA, "tmp-" + crypto.randomBytes(6).toString("hex") + ".jpg");
      const ok = await quadroDe(ent, 0, tmp);
      const dado = ok ? fs.readFileSync(tmp) : fs.readFileSync(ent); if (ok) fs.rm(tmp, () => {});
      return [{ inline_data: { mime_type: "image/jpeg", data: dado.toString("base64") } }];
    }
    const dur = await duracaoDe(ent) || 6, partes = [];
    for (let i = 0; i < n; i++) {
      const tmp = path.join(DIR_MIDIA, "tmp-" + crypto.randomBytes(6).toString("hex") + ".jpg");
      if (await quadroDe(ent, ((dur * (i + 1)) / (n + 1)).toFixed(2), tmp)) { partes.push({ inline_data: { mime_type: "image/jpeg", data: fs.readFileSync(tmp).toString("base64") } }); fs.rm(tmp, () => {}); }
    }
    return partes;
  }
  async function olharJson(sistema, partes, pedido) {
    const r = await chamarCerebro({
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: "user", parts: partes.concat([{ text: pedido }]) }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
    });
    if (!r.ok) throw new Error(r.erro || "IA indisponível");
    const b = String(r.texto || "");
    return JSON.parse(b.slice(b.indexOf("{"), b.lastIndexOf("}") + 1));
  }
  let fichasOcupado = false;
  async function fazerFichas(max = 6) {
    if (fichasOcupado) return 0;
    fichasOcupado = true; let feitas = 0;
    try {
      const pend = db.modelos.filter((m) => !m.ficha && (m.fichaFalhas || 0) < 3 && fs.existsSync(path.join(DIR_MIDIA, m.arquivo))).slice(0, max);
      for (const m of pend) {
        try {
          const partes = await quadrosParaIA(m.arquivo, 1);
          if (!partes.length) throw new Error("sem quadro");
          const j = await olharJson("Você cataloga imagens e vídeos de um banco de mídia de uma empresa de serviços (energia solar, segurança eletrônica, elétrica, técnicos, sistemas). Descreva só o que aparece de verdade.",
            partes, (m.tipo === "video" ? "Estes são quadros de um vídeo. " : "") +
            "Responda só JSON: {\"ficha\": \"até 30 palavras: o que aparece (pessoas, objetos, equipamentos, lugar, ação, se tem texto escrito)\", \"assunto\": \"2 a 5 palavras-chave\"}");
          m.ficha = (String(j.ficha || "").trim() + (j.assunto ? " | " + String(j.assunto).trim() : "")).slice(0, 300);
          if (!j.ficha) throw new Error("ficha vazia");
          feitas++;
        } catch (e) { m.fichaFalhas = (m.fichaFalhas || 0) + 1; console.log("[HERUPU] ficha do modelo:", e.message); }
        salvar();
      }
    } finally { fichasOcupado = false; }
    if (feitas) console.log(`[HERUPU] fichas: ${feitas} modelo(s) catalogado(s).`);
    return feitas;
  }
  // só de madrugada (0h às 6h de Brasília), 1 por vez: não disputa a IA grátis com o chat durante o dia
  const madrugada = () => { const h = new Date(Date.now() - 3 * 3600e3).getUTCHours(); return h >= 0 && h < 6; };
  setInterval(() => { if (madrugada()) fazerFichas(1).catch(() => {}); }, 3 * 60e3).unref();

  // a IA escolhe, entre os modelos do segmento (com ficha), os que combinam com ESTE post. Nada combina = lista vazia.
  async function combinarModelos(p, foco, nCenas) {
    const vazio = { geral: [], cenas: [], vitrine: null };
    const ok = (m) => m.ficha && fs.existsSync(path.join(DIR_MIDIA, m.arquivo)) && (m.foco === foco || (m.foco || "todos") === "todos");
    const cand = db.modelos.filter(ok).sort((a, b) => (a.usos || 0) - (b.usos || 0)).slice(0, 60);
    if (!cand.length) return vazio;
    const lista = cand.map((m, i) => `${i}: [${m.pronta ? "arte pronta com texto" : m.tipo}] ${m.ficha}`).join("\n");
    const cenas = cenasDe(p).slice(0, nCenas || 7).map((c, i) => `cena ${i}: tela "${c.tela || ""}" · fala "${c.fala || ""}"${c.visual ? " · visual: " + c.visual : ""}`).join("\n");
    try {
      const j = await iaJson(
        "Você é o editor de arte da HERUPU. Escolha fundos que mostram EXATAMENTE o assunto do post. Seja rigoroso: " +
        "se a imagem mostra outro serviço, outro equipamento ou outro assunto, NÃO escolha. É melhor não usar nenhuma do que usar uma que confunde.",
        `POST\nAssunto: ${p.tema || ""}\nGancho: ${p.gancho || ""}\nIdeia da arte: ${p.ideiaImagem || ""}\nLegenda (início): ${String(p.legenda || "").slice(0, 300)}\n` +
        (nCenas ? `Cenas do Reel:\n${cenas}\n` : "") + `\nMODELOS DISPONÍVEIS:\n${lista}\n\n` +
        "Responda só JSON: {\"geral\": [números das mídias (não 'arte pronta') que combinam com o post, melhor primeiro; [] se nenhuma], " +
        "\"cenas\": [para cada cena, o número da mídia (não 'arte pronta') que combina com AQUELA cena, ou null], \"vitrine\": número de uma 'arte pronta' do mesmo assunto, ou null}", 0.2);
      const pega = (n) => (Number.isInteger(n) && cand[n]) ? cand[n] : null;
      return {
        geral: [].concat(j.geral || []).map(pega).filter((m) => m && !m.pronta),
        cenas: [].concat(j.cenas || []).map(pega).map((m) => (m && !m.pronta ? m : null)),
        vitrine: (() => { const m = pega(j.vitrine); return m && m.pronta ? m : null; })(),
      };
    } catch (e) { console.log("[HERUPU] combinar modelos:", e.message); return vazio; }
  }
  const usarModelo = (m) => { if (m) { m.usos = (m.usos || 0) + 1; m.ultimoUso = new Date().toISOString(); } return m; };

  // FISCAL: a IA olha a mídia pronta e diz se combina com o texto. Reprovou = fica como rascunho.
  async function fiscalizar(p) {
    const partes = [];
    if (p.video && p.video.arquivo) partes.push(...await quadrosParaIA(p.video.arquivo, 3));
    for (const m of (p.midias || []).slice(0, 2)) partes.push(...await quadrosParaIA(m.arquivo, 1));
    if (!partes.length) return { ok: true, nota: 10, problema: "" };
    const j = await olharJson("Você é o fiscal de qualidade das postagens da HERUPU (marca com o Leão HERUPU, cores azul e verde). Seja exigente: o dono prefere não publicar a publicar algo que confunde.",
      partes, `Texto do post — gancho: "${p.gancho || p.tema || ""}". Legenda: "${String(p.legenda || "").slice(0, 400)}".\n` +
      "Confira: (1) as imagens mostram o assunto do texto? (2) o texto escrito na arte está legível e sem palavras erradas? (3) há algo estranho (pessoa deformada, marca de outra empresa, imagem de outro serviço)?\n" +
      "Responda só JSON: {\"nota\": 0 a 10, \"combina\": true/false, \"problema\": \"o que está errado, em 1 frase, ou vazio\"}");
    const nota = Number(j.nota) || 0;
    return { ok: j.combina === true && nota >= 7, nota, problema: String(j.problema || "").slice(0, 200) };
  }
  // padroniza em MP4 vertical 1080x1920, sem som (a narração entra depois), até 60 s
  function padronizarVideo(entrada, destino, pronto) {
    require("child_process").execFile("ffmpeg", ["-y", "-loglevel", "error", "-i", entrada, "-t", "60", "-an",
      "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuv420p",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-movflags", "+faststart", destino], { timeout: 300000 }, pronto);
  }
  const padronizarVideoP = (e, d) => new Promise((ok, falha) => padronizarVideo(e, d, (err) => err ? falha(new Error("vídeo não abriu")) : ok()));
  const paraJpg = (e, d) => new Promise((ok, falha) => require("child_process").execFile("ffmpeg", ["-y", "-loglevel", "error", "-i", e,
    "-vf", "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease", "-frames:v", "1", "-q:v", "3", d], { timeout: 120000 }, (err) => err ? falha(new Error("imagem não abriu")) : ok()));

  // ------------------------------------------------------------ Google Drive: modelos vêm das pastas do Drive; o que o piloto cria vai para o Drive
  let sincronizando = false;
  async function sincronizarDrive() {
    if (sincronizando || !drive.conectado()) return null;
    sincronizando = true;
    let novos = 0, removidos = 0, falhas = 0;
    try {
      const lista = await drive.arquivosDasPastas();
      const ids = new Set(lista.map((f) => f.id));
      // apagado/movido no Drive: sai dos modelos
      const antes = db.modelos.length;
      db.modelos = db.modelos.filter((m) => !m.driveId || ids.has(m.driveId)); removidos = antes - db.modelos.length;
      for (const f of lista) {
        const c = drive.classificar(f.caminho, f.name, f.tipo);
        const ja = db.modelos.find((m) => m.driveId === f.id);
        if (ja && ja.md5 === (f.md5Checksum || ja.md5)) { ja.foco = c.foco; ja.pronta = c.pronta; ja.nome = f.name; continue; }
        try {
          const tmp = path.join(DIR_MIDIA, crypto.randomBytes(8).toString("hex") + ".drive");
          await drive.baixar(f.id, tmp);
          const arq = crypto.randomBytes(12).toString("hex") + (f.tipo === "video" ? ".mp4" : ".jpg");
          try { await (f.tipo === "video" ? padronizarVideoP : paraJpg)(tmp, path.join(DIR_MIDIA, arq)); } finally { fs.rm(tmp, () => {}); }
          if (ja) db.modelos = db.modelos.filter((m) => m !== ja);
          const m = registrarModelo(arq, f.name, f.tipo, c.foco, c.pronta);
          Object.assign(m, { driveId: f.id, md5: f.md5Checksum || "", caminho: f.caminho.join(" / ") });
          novos++;
        } catch (e) { falhas++; console.log("[HERUPU] drive:", f.name, e.message); }
      }
      salvar();
      drive.anotarSincronia(falhas ? falhas + " arquivo(s) não abriram" : "");
      if (novos || removidos) logPiloto(`Drive: ${novos} modelo(s) novo(s), ${removidos} removido(s).`);
      return { novos, removidos, falhas, total: db.modelos.filter((m) => m.driveId).length };
    } catch (e) {
      drive.anotarSincronia(e.message); throw e;
    } finally { sincronizando = false; }
  }
  setInterval(() => sincronizarDrive().catch((e) => console.log("[HERUPU] drive:", e.message)), 6 * 3600e3).unref();
  setTimeout(() => sincronizarDrive().catch(() => {}), 90e3).unref();
  // guarda no Drive as mídias de um post (Reel, vídeo do TikTok e artes)
  async function salvarNoDrive(p) {
    if (!drive.conectado() || db.config.salvarDrive === false) return;
    const quando = new Date(Date.parse(p.quando || p.criadoEm) - 3 * 3600e3).toISOString().slice(0, 16).replace("T", " ").replace(":", "h");
    const base = `${quando} - ${p.foco || "post"} - ${String(p.gancho || p.tema || "").replace(/[\/:*?"<>|]/g, "").slice(0, 50)}`;
    const itens = [];
    if (p.video) itens.push([p.video.arquivo, base + " - reel.mp4", "video/mp4"]);
    if (p.videoTiktok) itens.push([p.videoTiktok.arquivo, base + " - tiktok.mp4", "video/mp4"]);
    (p.midias || []).forEach((m, i) => itens.push([m.arquivo, base + ` - arte ${i + 1}.jpg`, "image/jpeg"]));
    p.drive = p.drive || {};
    for (const [arq, nome, mime] of itens) {
      if (p.drive[arq]) continue;
      try { p.drive[arq] = await drive.enviar(path.join(DIR_MIDIA, arq), nome, mime); } catch (e) { console.log("[HERUPU] drive (salvar):", e.message); }
    }
    salvar();
  }

  // ------------------------------------------------------------ fundos novos com o Gemini da conta PRO (Nano Banana), sem texto
  const CENAS_FUNDO = {
    tecnicos: "técnico brasileiro de manutenção (eletricista ou refrigeração) trabalhando numa casa, uniforme azul, ferramentas, expressão confiante",
    clientes: "família brasileira em casa aliviada depois de um conserto, celular na mão, sala iluminada",
    solar: "telhado de casa no norte do Brasil (Macapá) com painéis solares sob sol forte, céu azul, vegetação amazônica ao fundo",
    seguranca: "câmera de segurança instalada na fachada de uma casa brasileira moderna, fim de tarde, portão e muro",
    programacao: "mesa de escritório moderna com notebook mostrando um painel de sistema com gráficos, ambiente de empresa, luz azulada",
  };
  async function fundoGemini(foco, p, proporcao) {
    const g = db.config.gemini || {};
    if (g.fundos === false || !gpro.imagemDisponivel().ok) return null;
    if (gpro.estado().imagem.hoje >= (g.porDia || 4)) return null;
    const assunto = p ? [p.ideiaImagem, p.gancho, p.tema].filter(Boolean).map((t) => String(t).slice(0, 220)).join(" / ") : "";
    // o ASSUNTO do post manda na cena; a cena do segmento é só o ambiente de apoio
    const prompt = `Foto realista, formato vertical ${proporcao}, para servir de FUNDO de um post de rede social. ` +
      (assunto ? `A foto precisa mostrar claramente ESTE assunto: ${assunto}. Ambiente de apoio (use só se combinar com o assunto): ${CENAS_FUNDO[foco] || CENAS_FUNDO.tecnicos}. `
        : `Cena: ${CENAS_FUNDO[foco] || CENAS_FUNDO.tecnicos}. `) +
      "Pessoas brasileiras reais, luz natural, cores com azul e verde. Deixe a parte de cima mais limpa e escura para receber um título. " +
      "PROIBIDO: qualquer texto, letra, número, placa legível, marca d'água, logotipo ou marca de empresa na imagem.";
    const r = await gpro.imagem(prompt, proporcao);
    if (!r) return null;
    const tmp = path.join(DIR_MIDIA, "tmp-" + crypto.randomBytes(8).toString("hex") + (/png/.test(r.mime) ? ".png" : ".jpg"));
    const arq = crypto.randomBytes(12).toString("hex") + ".jpg";
    fs.writeFileSync(tmp, r.buffer);
    try { await paraJpg(tmp, path.join(DIR_MIDIA, arq)); } finally { fs.rm(tmp, () => {}); }
    const m = registrarModelo(arq, "Gemini PRO · " + (foco || "marca"), "imagem", foco, false);
    m.origem = "gemini"; m.ficha = ("feita para: " + assunto).slice(0, 300); m.usos = 1; m.ultimoUso = new Date().toISOString(); salvar();
    logPiloto(`fundo novo criado com o Gemini (${r.modelo}) para ${foco}.`);
    return m;
  }

  // ------------------------------------------------------------ KIT DE CRIAÇÃO: prompts para Flow/Veo e Gemini/Nano Banana + legendas prontas
  // O agente não consegue usar os créditos do Google (Flow, Nano Banana do app): ele entrega o que colar lá e nas redes.
  const LEAO_DESC = "Leão HERUPU (mascote da marca): leão humanoide realista, juba verde com detalhes de circuito, pelagem dourada, " +
    "camisa polo azul com a logo HERUPU no peito, calça preta, postura confiante";
  const NOMES_FOCO_KIT = { tecnicos: "Captar técnicos", clientes: "Captar clientes", solar: "Energia solar", seguranca: "Segurança eletrônica", programacao: "Programação de sistemas", sistemas: "HERUPU SISTEMAS", misto: "Marca em geral" };
  db.kits = db.kits || [];
  function tagsLimpas(lista, texto) {
    const daLegenda = String(texto || "").match(/#[\p{L}\p{N}_]+/gu) || [];
    return [].concat(lista || [], daLegenda).map((t) => "#" + String(t).replace(/^#+/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase())
      .filter((t, i, a) => t.length > 2 && a.indexOf(t) === i).slice(0, 5);
  }
  const semTags = (t) => String(t || "").replace(/(^|\s)#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const comTags = (t, tags) => (semTags(t) + (tags.length ? "\n\n" + tags.join(" ") : "")).slice(0, 2200);
  function sistemaKit({ foco, pessoal, contaAlvo, empresaCollab }) {
    return "Você é o diretor de criação e social media da HERUPU, especialista em conteúdo que viraliza no Instagram, Facebook e TikTok com alcance NACIONAL. " + ESTILO + "\n" +
      "Contexto: " + db.config.contexto + "\n" + PRODUTOS + "\n" + PLAYBOOK + "\n" +
      `Objetivo do segmento: ${FOCOS[foco] || FOCOS.tecnicos}. Conta onde vai sair: ${contaAlvo || "conta da empresa"}.\n` +
      (pessoal ? TOM_PESSOAL + (empresaCollab ? ` Sugira convidar ${empresaCollab} como Collab.` : "") + "\n" : "") +
      "Você NÃO cria a mídia: você escreve os PROMPTS para a pessoa colar nas ferramentas do Google e as LEGENDAS prontas para colar nas redes.\n" +
      "VÍDEO (Google Flow / Veo): cada cena é UM clipe de 8 segundos, vertical 9:16, realista. O prompt de cada cena é completo e independente (a ferramenta não lembra da cena anterior): " +
      "personagem, cenário brasileiro, ação, movimento de câmera, luz, clima. Se houver fala, escreva a frase exata entre aspas, em português do Brasil, voz masculina natural, dita uma vez. " +
      "Não peça texto escrito na tela (o texto entra depois na edição). 3 a 5 cenas, gancho forte na cena 1, a última cena com o " + LEAO_DESC + " fazendo a chamada. " +
      "Sempre que o Leão aparecer, descreva-o exatamente assim. Também escreva 'video_unico': um prompt só, de 8 s, que resume o Reel inteiro (para quem tem poucos créditos).\n" +
      "IMAGEM (Gemini / Nano Banana / Whisk): formato 4:5 (1080x1350), estilo foto realista ou 3D de marca, cores azul e verde. TODA imagem tem o " + LEAO_DESC + " (em cena ou em destaque num canto). " +
      "Inclua no prompt o título da arte entre aspas, em português, curto (até 6 palavras), em letras grandes e legíveis; e também devolva esse título em 'texto' (para corrigir no Canva se a IA errar letras). " +
      "Reels: 1 imagem de CAPA. Imagem: 1. Carrossel: 3 a 6 (slide 1 = gancho, último = chamada).\n" +
      "LEGENDAS: 'legenda_instagram' (gancho de até 10 palavras na 1ª linha, 3 a 5 linhas curtas de valor, chamada clara, 'link na bio' ou WhatsApp (96) 98415-3280); " +
      "'legenda_facebook' (um pouco mais explicativa, com o link escrito por extenso quando houver); 'legenda_tiktok' (curta, 1 a 3 linhas, gancho + chamada). " +
      "Coloque nas legendas, de forma natural, 2 ou 3 palavras-chave que o público digita na busca. Não limite a Macapá (só solar e segurança atendem em Macapá/Amapá: cite só na chamada). " +
      "NÃO escreva hashtags dentro das legendas: devolva à parte em 'hashtags', EXATAMENTE 5 (2 amplas nacionais do nicho, 2 de nicho do serviço mostrado, 1 da marca #herupu), sem acento.\n" +
      "Responda só com JSON: {\"itens\": [{\"titulo\": \"nome curto\", \"objetivo\": \"alcance|salvamento|conversao\", \"formato\": \"reels|imagem|carrossel\", \"horario\": \"melhor horário de Brasília, ex. 19:30\", " +
      "\"gancho\": \"...\", \"cenas\": [{\"tela\": \"texto curto para pôr na edição\", \"fala\": \"...\", \"prompt\": \"prompt do Flow\"}], \"video_unico\": \"...\", " +
      "\"imagens\": [{\"prompt\": \"prompt do Gemini\", \"texto\": \"título da arte\"}], \"legenda_instagram\": \"...\", \"legenda_facebook\": \"...\", \"legenda_tiktok\": \"...\", \"hashtags\": [\"#...\"], \"dica\": \"1 dica de edição/postagem\"}]}";
  }
  const novoIdKit = () => crypto.randomBytes(5).toString("hex");
  // ------------------------------------------------------------ KIT VITRINE (TikTok Shop afiliado, dez/2026)
  // Roteiro de vídeo com MOVIMENTO e FALA (o TikTok Shop pune imagem parada), legenda, status do WhatsApp e falas para a live.
  db.vitrine = db.vitrine || [];
  async function kitVitrine({ produto, detalhes, temProduto, quantidade }) {
    produto = String(produto || "").trim().slice(0, 200);
    if (!produto) throw new Error("Escreva o nome do produto.");
    const n = Math.min(Math.max(Number(quantidade) || 3, 1), 3);
    const ja = db.vitrine.filter((k) => k.produto.toLowerCase() === produto.toLowerCase()).flatMap((k) => k.itens.map((i) => "- " + i.gancho)).slice(0, 15).join("\n");
    const sistema =
      "Você é roteirista de vídeos que VENDEM no TikTok Shop, para o Aécio (@jaeciojr), técnico de segurança eletrônica e automação em Macapá-AP, " +
      "que vende como AFILIADO câmeras de segurança e itens de casa inteligente. O diferencial dele: é técnico de verdade, instala isso no dia a dia. " +
      "Mascote da marca: o " + LEAO_DESC + " (pode abrir ou fechar o vídeo, nunca o vídeo inteiro).\n" +
      "REGRAS DO TIKTOK SHOP (obrigatórias): vídeo com movimento real e fala, NUNCA imagem parada ou slide; o produto aparece de verdade nas mãos/instalado; " +
      "nada de promessa exagerada ou falsa ('100% seguro', 'nunca falha', 'o mais barato do Brasil'), nada de preço fixo (muda toda hora: diga 'veja o preço no carrinho'), " +
      "NUNCA mande sair do TikTok (sem WhatsApp, sem link externo, sem 'chama no direct para comprar'); a compra é pelo carrinho laranja.\n" +
      (temProduto ? "Ele TEM o produto em mãos: filme unboxing, instalação, teste real, visão noturna, app no celular.\n"
        : "Ele AINDA NÃO TEM o produto: use tela do app/celular, ele falando para a câmera com o produto da vitrine na tela, situações do dia a dia de técnico, e sugira pedir amostra grátis.\n") +
      "Cada vídeo: 15 a 35 s, vertical, gancho que prende nos 2 primeiros segundos, 4 a 7 cenas curtas, chamada final 'toque no carrinho laranja'. " +
      "Ângulos diferentes entre os vídeos: problema→solução, demonstração/teste, opinião de técnico, comparativo, unboxing, erro comum de instalação.\n" +
      "Responda só JSON: {\"itens\": [{\"titulo\": \"...\", \"angulo\": \"...\", \"duracao\": \"ex. 25 s\", \"gancho\": \"fala dos 2 primeiros segundos\", " +
      "\"cenas\": [{\"tempo\": \"0-2s\", \"filmar\": \"o que filmar e como (close, mão, tela do celular...)\", \"tela\": \"texto curto na tela\", \"fala\": \"o que ele fala\"}], " +
      "\"legenda_tiktok\": \"1 a 3 linhas com 2 ou 3 palavras de busca e a chamada do carrinho\", \"hashtags\": [\"5 hashtags sem acento\"], " +
      "\"status_whatsapp\": \"texto curto para o status do WhatsApp, com [LINK] onde vai o link do produto no TikTok Shop\", " +
      "\"live\": [\"3 frases para falar desse produto numa live\"], \"cuidado\": \"1 coisa que ele NÃO deve dizer ou mostrar\"}]}";
    const j = await iaJson(sistema, `Produto da vitrine: ${produto}\n${detalhes ? "Detalhes/observações: " + String(detalhes).slice(0, 600) + "\n" : ""}` +
      (ja ? "Ganchos já usados para este produto (NÃO repetir):\n" + ja + "\n" : "") + `Crie ${n} vídeo(s) com ângulos diferentes.`, 0.9);
    const itens = [].concat(j.itens || []).slice(0, n).map((x) => ({
      id: novoIdKit(), titulo: String(x.titulo || "").slice(0, 80), angulo: String(x.angulo || "").slice(0, 60), duracao: String(x.duracao || "").slice(0, 20),
      gancho: String(x.gancho || "").slice(0, 200),
      cenas: [].concat(x.cenas || []).slice(0, 8).map((c) => ({ tempo: String(c.tempo || "").slice(0, 15), filmar: String(c.filmar || "").slice(0, 300), tela: String(c.tela || "").slice(0, 90), fala: String(c.fala || "").slice(0, 300) })),
      tiktok: comTags(x.legenda_tiktok || "", tagsLimpas(x.hashtags, x.legenda_tiktok)),
      status: String(x.status_whatsapp || "").slice(0, 700), live: [].concat(x.live || []).map((t) => String(t).slice(0, 250)).slice(0, 4),
      cuidado: String(x.cuidado || "").slice(0, 250),
    })).filter((i) => i.cenas.length);
    if (!itens.length) throw new Error("A IA não devolveu o roteiro agora. Tente de novo em 1 minuto.");
    const k = { id: novoIdKit(), produto, criadoEm: new Date().toISOString(), itens };
    db.vitrine.unshift(k); db.vitrine = db.vitrine.slice(0, 40); salvar();
    return k;
  }
  // monta o kit: n itens do segmento, legendas para cada conta da rota (textos diferentes) e TikTok
  async function kitCriacao({ foco, formato, quantidade, contaId, base }) {
    const FORMS = ["reels", "imagem", "carrossel"];
    const segs = SEGMENTOS_PILOTO;
    const n = Math.min(Math.max(Number(quantidade) || 1, 1), 5);
    const alvoFoco = (i) => foco === "rodizio" ? segs[(Math.floor(Date.now() / 864e5) + i) % segs.length] : (FOCOS[foco] ? foco : "tecnicos");
    const alvoForm = (i) => formato === "misto" ? FORMS[i % 3] : (FORMS.includes(formato) ? formato : "reels");
    const ja = (await historico().catch(() => [])).slice(0, 20).map((x) => x.texto)
      .concat(db.kits.slice(0, 10).flatMap((k) => k.itens.map((i) => i.gancho)))
      .map((t) => "- " + String(t || "").split("\n")[0].slice(0, 100)).filter((t) => t.length > 3).join("\n");
    const itens = [];
    // agrupa por segmento para cada chamada da IA ter um contexto só
    const grupos = {};
    for (let i = 0; i < n; i++) { const f = alvoFoco(i); (grupos[f] = grupos[f] || []).push(alvoForm(i)); }
    for (const [f, forms] of Object.entries(grupos)) {
      const contaEscolhida = contaId ? contas.achar(contaId) : null;
      const ids = contaEscolhida ? [contaEscolhida.id] : resolverRota(f).contas;
      const alvo = ids.map((i) => contas.achar(i)).filter(Boolean);
      const pessoal = Boolean(contaEscolhida && contaEscolhida.tipo === "pessoal");
      const empresa = pessoal ? contas.achar(resolverRota(f).contas[0]) : null;
      const pedido = (base ? "POST JÁ EXISTENTE (mantenha o assunto, o gancho e a ideia; só escreva os prompts e melhore as legendas):\n" + base + "\n\n" : "") +
        "Não repita gancho nem assunto destes (já publicados ou já sugeridos):\n" + (ja || "(nenhum)") + "\n\n" +
        `Crie ${forms.length} ${forms.length > 1 ? "itens diferentes entre si" : "item"}, nestes formatos e nesta ordem: ${forms.join(", ")}.`;
      const j = await iaJson(sistemaKit({ foco: f, pessoal, contaAlvo: alvo.map(arroba).join(" e ") || "conta da empresa", empresaCollab: empresa ? arroba(empresa) : "" }), pedido, 0.9);
      const lista = [].concat(j.itens || j.posts || []).slice(0, forms.length);
      if (!lista.length) throw new Error("A IA não devolveu o kit agora. Tente de novo em 1 minuto.");
      for (let k = 0; k < lista.length; k++) {
        const x = lista[k] || {}, form = FORMS.includes(x.formato) ? x.formato : forms[k];
        const tags = tagsLimpas(x.hashtags, [x.legenda_instagram, x.legenda_facebook, x.legenda_tiktok].join(" "));
        if (!tags.includes("#herupu") && tags.length) tags[tags.length - 1] = "#herupu";
        const ig = comTags(x.legenda_instagram || x.legenda || "", tags);
        const legendas = [];
        for (const c of (alvo.length ? alvo : [null])) {
          let texto = ig;
          if (legendas.length && c) texto = await gerarVariante({ legenda: ig }, c, legendas.map((l) => l.instagram)).catch(() => ig);
          legendas.push({ contaId: c ? c.id : "", conta: c ? arroba(c) : "", apelido: c ? c.apelido : "", instagram: limitarHashtags(texto),
            facebook: legendas.length ? limitarHashtags(texto) : comTags(x.legenda_facebook || x.legenda_instagram || "", tags) });
        }
        itens.push({
          id: novoIdKit(), foco: f, formato: form, titulo: String(x.titulo || "").slice(0, 80), objetivo: String(x.objetivo || ""), horario: String(x.horario || "").slice(0, 5),
          gancho: String(x.gancho || "").slice(0, 200), dica: String(x.dica || "").slice(0, 300),
          cenas: form === "reels" ? [].concat(x.cenas || []).slice(0, 6).map((c) => ({ tela: String(c.tela || "").slice(0, 90), fala: String(c.fala || "").slice(0, 300), prompt: String(c.prompt || c.flow || "").slice(0, 1500) })).filter((c) => c.prompt) : [],
          videoUnico: form === "reels" ? String(x.video_unico || "").slice(0, 1500) : "",
          imagens: [].concat(x.imagens || []).slice(0, form === "carrossel" ? 6 : 1).map((im) => ({ prompt: String(im.prompt || "").slice(0, 1500), texto: String(im.texto || "").slice(0, 80) })).filter((im) => im.prompt),
          legendas, tiktok: comTags(x.legenda_tiktok || x.legenda_instagram || "", tags), hashtags: tags,
          collab: pessoal && empresa ? arroba(empresa) : "", pessoal,
        });
      }
    }
    return itens;
  }
  function guardarKit(itens, origem) {
    const k = { id: novoIdKit(), criadoEm: new Date().toISOString(), origem, itens };
    db.kits.unshift(k); db.kits = db.kits.slice(0, 30); salvar();
    return k;
  }
  // kit de um post que já existe (piloto sem mídia própria, ou pedido no card)
  async function kitDoPost(p) {
    const base = [p.gancho && "Gancho: " + p.gancho, p.tema && "Tema: " + p.tema, (p.roteiro || []).length && "Roteiro: " + p.roteiro.join(" | "), p.legenda && "Legenda atual: " + p.legenda]
      .filter(Boolean).join("\n").slice(0, 2500);
    const unicaConta = (p.contas || []).length === 1 ? p.contas[0] : "";
    const [item] = await kitCriacao({ foco: p.foco || "tecnicos", formato: p.formato === "carrossel" || p.formato === "imagem" ? p.formato : "reels", quantidade: 1, contaId: unicaConta, base });
    p.kit = item; p.atualizadoEm = new Date().toISOString(); salvar();
    return item;
  }

  function receberModeloVideo(req, res) {
    const auth = autorizado(req);
    if (!auth.ok) return enviarJson(res, auth.status, { erro: auth.erro });
    const q = new URL(req.url, "http://x").searchParams, nomeOriginal = q.get("nome") || "vídeo", focoModelo = q.get("foco") || "todos";
    const arq = crypto.randomBytes(12).toString("hex") + ".mp4", bruto = path.join(DIR_MIDIA, arq + ".envio"), destino = path.join(DIR_MIDIA, arq);
    const out = fs.createWriteStream(bruto); let tam = 0, cancelado = false;
    req.on("data", (d) => { tam += d.length; if (tam > 300 * 1024 * 1024 && !cancelado) { cancelado = true; req.destroy(); out.destroy(); fs.rm(bruto, () => {}); enviarJson(res, 413, { erro: "Vídeo maior que 300 MB." }); } });
    req.pipe(out);
    out.on("finish", () => {
      if (cancelado) return;
      if (tam < 1000) { fs.rm(bruto, () => {}); return enviarJson(res, 400, { erro: "Arquivo vazio." }); }
      padronizarVideo(bruto, destino, (e) => {
        fs.rm(bruto, () => {});
        if (e) { fs.rm(destino, () => {}); return enviarJson(res, 400, { erro: "Não consegui abrir esse vídeo. Envie em MP4 ou MOV." }); }
        enviarJson(res, 200, registrarModelo(arq, nomeOriginal, "video", focoModelo, false));
      });
    });
  }

  // ------------------------------------------------------------ PILOTO AUTOMÁTICO: cria e publica sozinho N posts por dia
  const PILOTO_PADRAO = {
    ligado: false, aprovacao: "auto", redes: ["instagram", "facebook", "tiktok"],
    horarios: [
      { hora: "09:00", formato: "ambos", foco: "rodizio" },
      { hora: "13:00", formato: "ambos", foco: "rodizio" },
      { hora: "19:30", formato: "ambos", foco: "rodizio" },
    ],
    rodizio: ["tecnicos", "clientes", "solar", "seguranca", "programacao"],
  };
  // onde cada segmento publica. "@usuario" = conta ainda não conectada (cai na padrão e registra aviso até ser conectada)
  const SEGMENTOS_PILOTO = ["tecnicos", "clientes", "solar", "seguranca", "programacao"];
  const ROTAS_PADRAO = {
    solar: { contas: ["@herupuassistencia"], tiktok: true }, seguranca: { contas: ["@herupuassistencia"], tiktok: true },
    tecnicos: { contas: ["@herupusistemas"], tiktok: true }, clientes: { contas: ["@herupusistemas"], tiktok: true }, programacao: { contas: ["@herupusistemas"], tiktok: true },
  };
  // conta pessoal do fundador: desligada por padrão, 1 post por dia, tom de fundador, sempre com Collab da empresa
  const PESSOAL_PADRAO = { ligado: false, conta: "", hora: "20:00", formato: "reels", segmentos: SEGMENTOS_PILOTO.slice(), tiktok: false };
  db.config.piloto = Object.assign({}, PILOTO_PADRAO, db.config.piloto || {});
  db.config.piloto.rotas = Object.assign({}, ROTAS_PADRAO, db.config.piloto.rotas || {});
  db.config.piloto.pessoal = Object.assign({}, PESSOAL_PADRAO, db.config.piloto.pessoal || {});
  // pedido do Aécio (nov/2026): TODAS as postagens também no TikTok (Reels e artes, que viram vídeo narrado). Feito uma vez.
  if (!db.config.piloto.tiktokEmTudo) {
    const pc = db.config.piloto;
    if (!pc.redes.includes("tiktok")) pc.redes.push("tiktok");
    for (const r of Object.values(pc.rotas)) r.tiktok = true;
    pc.tiktokArtes = true; pc.tiktokEmTudo = new Date().toISOString();
  }
  if (typeof db.config.piloto.tiktokPorDia !== "number") db.config.piloto.tiktokPorDia = 15; // teto do TikTok para posts pela API
  // versão anterior (1 post por horário, foco fixo): passa para arte + Reel em rodízio dos segmentos
  if (!db.config.piloto.rodizio) Object.assign(db.config.piloto, { rodizio: PILOTO_PADRAO.rodizio, horarios: PILOTO_PADRAO.horarios });
  if (!db.config.piloto.semArteTiktok) { db.config.piloto.tiktokArtes = false; db.config.piloto.semArteTiktok = new Date().toISOString(); }
  if (typeof db.config.piloto.umPorDia !== "boolean") db.config.piloto.umPorDia = true; // 1 segmento por dia
  db.piloto = db.piloto || { tentativas: {}, log: [] };
  const cfgP = () => db.config.piloto;
  function resolverRota(foco) {
    const r = (cfgP().rotas || {})[foco] || ROTAS_PADRAO[foco] || { contas: [], tiktok: true };
    const ids = [], faltando = [];
    for (const ref of r.contas || []) {
      const c = String(ref).startsWith("@") ? contas.porUsuario(ref) : contas.achar(ref);
      if (c && c.tipo !== "pessoal" && contas.pronta(c)) { if (!ids.includes(c.id)) ids.push(c.id); }
      else if (!(c && c.tipo === "pessoal")) faltando.push(String(ref).startsWith("@") ? ref : c ? arroba(c) : "uma conta removida");
    }
    let aviso = "";
    const pd = contas.padrao();
    if (!ids.length && pd && contas.pronta(pd)) {
      ids.push(pd.id);
      if (faltando.length) aviso = `${faltando.join(", ")} ainda não está conectada: vai na conta padrão ${arroba(pd)}.`;
    } else if (faltando.length) aviso = `${faltando.join(", ")} não está conectada: vai só em ${ids.map((i) => arroba(contas.achar(i))).join(", ")}.`;
    return { contas: ids, tiktok: r.tiktok !== false, aviso, pedidas: (r.contas || []).slice() };
  }
  function contaPessoal() {
    const c = contas.achar(cfgP().pessoal.conta);
    return c && c.tipo === "pessoal" ? c : contas.lista().find((x) => x.tipo === "pessoal") || null;
  }
  const FORMATOS_PILOTO = ["ambos", "reels", "imagem", "carrossel"];
  function logPiloto(texto) {
    db.piloto.log.unshift({ em: new Date().toISOString(), texto: String(texto).slice(0, 300) });
    db.piloto.log = db.piloto.log.slice(0, 40); salvar();
    console.log("[HERUPU] piloto:", texto);
  }
  // horário de Brasília (UTC-3) -> ISO
  function isoBrasilia(dataLocal, hora) {
    const [a, m, d] = dataLocal.split("-").map(Number), [hh, mm] = hora.split(":").map(Number);
    return new Date(Date.UTC(a, m - 1, d, hh + 3, mm)).toISOString();
  }
  // vagas dos próximos 2 dias que ainda não têm post do piloto
  function vagasAbertas() {
    const c = cfgP(), vagas = [];
    const rod = (c.rodizio || []).filter((f) => FOCOS[f]);
    for (const desloc of [0, 1]) {
      const dia = new Date(Date.now() - 3 * 3600e3 + desloc * 864e5).toISOString().slice(0, 10);
      const nDia = Math.floor(Date.parse(dia) / 864e5);
      c.horarios.forEach((h, i) => {
        // rodízio: cada horário do dia pega o próximo segmento da lista, e a lista continua no dia seguinte
        // umPorDia: todos os horários do dia são do MESMO segmento (pedido do Aécio, dez/2026); no outro dia, o próximo
        const idxRod = c.umPorDia !== false ? nDia : nDia * c.horarios.length + i;
        const foco = h.foco === "rodizio" ? (rod.length ? rod[idxRod % rod.length] : "tecnicos") : (FOCOS[h.foco] ? h.foco : "tecnicos");
        const formato = FORMATOS_PILOTO.includes(h.formato) ? h.formato : "reels";
        // "ambos": o Reel sai no horário e a arte 5 min depois (a arte vai só para Instagram e Facebook)
        const itens = formato === "ambos"
          ? [{ sufixo: "|reel", formato: "reels", min: 0 }, { sufixo: "|arte", formato: "imagem", min: 5, semTiktok: true }]
          : [{ sufixo: "", formato, min: 0 }];
        if (c.tiktokArtes !== false) itens.forEach((it) => { it.semTiktok = false; }); // artes também vão para o TikTok (como vídeo)
        for (const it of itens) {
          const quando = new Date(Date.parse(isoBrasilia(dia, h.hora)) + it.min * 60e3).toISOString();
          if (Date.parse(quando) < Date.now() + 35 * 60e3) continue; // perto demais: não dá tempo de montar o Reel
          const vaga = dia + " " + h.hora + it.sufixo;
          if (db.posts.some((p) => p.vaga === vaga)) continue;
          if ((db.piloto.tentativas[vaga] || 0) >= 4) continue; // desistiu dessa vaga (não gasta IA à toa)
          vagas.push({ vaga, quando, formato: it.formato, foco, semTiktok: Boolean(it.semTiktok) });
        }
      });
    }
    // conta pessoal: no máximo 1 por dia, só se estiver ligada
    const ps = c.pessoal, cp = contaPessoal();
    if (ps && ps.ligado && cp && contas.pronta(cp)) {
      const segs = (ps.segmentos || []).filter((f) => FOCOS[f]);
      for (const desloc of [0, 1]) {
        const dia = new Date(Date.now() - 3 * 3600e3 + desloc * 864e5).toISOString().slice(0, 10);
        const vaga = dia + " pessoal";
        const quando = isoBrasilia(dia, ps.hora || "20:00");
        if (!segs.length || Date.parse(quando) < Date.now() + 35 * 60e3) continue;
        if (db.posts.some((p) => p.vaga === vaga)) continue;
        if ((db.piloto.tentativas[vaga] || 0) >= 4) continue;
        // já tem post seu na conta pessoal nesse dia: respeita o limite de 1 por dia
        if (db.posts.some((p) => (p.contas || []).includes(cp.id) && p.status !== "rascunho" && diaBR(Date.parse(p.quando || p.atualizadoEm)) === dia)) continue;
        const foco = segs[Math.floor(Date.parse(dia) / 864e5) % segs.length];
        vagas.push({ vaga, quando, formato: ["reels", "imagem", "carrossel"].includes(ps.formato) ? ps.formato : "reels", foco, pessoal: cp.id, semTiktok: !ps.tiktok });
      }
    }
    return vagas.sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
  }
  async function criarPostDaVaga(v) {
    db.piloto.tentativas[v.vaga] = (db.piloto.tentativas[v.vaga] || 0) + 1; salvar();
    const ja = (await legendasJaPublicadas().catch(() => [])).slice(0, 25)
      .concat(db.posts.filter((p) => p.origem === "piloto" && p.status !== "publicado").map((p) => ({ texto: p.legenda })))
      .map((x) => "- " + String(x.texto).split("\n")[0].slice(0, 100)).join("\n");
    const j = await iaJson(sistemaRoteiro({ foco: v.foco, n: 1, formato: v.formato, pessoal: Boolean(v.pessoal) }),
      "Já publicados ou já na fila (NÃO repetir gancho nem assunto):\n" + (ja || "(nenhum)") + `\n\nCrie 1 post no formato ${v.formato}.`, 0.95);
    const x = [].concat(j.posts || [])[0];
    if (!x || !x.legenda) throw new Error("a IA não devolveu o post");
    x.formato = v.formato;
    const p = postDoItem(x, v.quando, v.foco);
    p.origem = "piloto"; p.vaga = v.vaga;
    const rota = resolverRota(v.foco);
    // TikTok: uma conta só, ligado ou desligado por segmento; a conta pessoal só vai se você ligar "também no TikTok"
    p.redes = cfgP().redes.filter((r) => PUBLICADORES[r] && !(r === "tiktok" && (v.semTiktok || (!v.pessoal && !rota.tiktok))));
    // TikTok só recebe Reel de verdade; arte parada virando "vídeo" é punida pelo TikTok Shop
    if (v.formato !== "reels" && cfgP().tiktokArtes === false) p.redes = p.redes.filter((r) => r !== "tiktok");
    if (!p.redes.length) p.redes = ["instagram"];
    const avisos = [];
    if (v.pessoal) {
      p.contas = [v.pessoal]; p.pessoal = true;
      const empresa = contas.achar(rota.contas[0]);
      p.collab = empresa ? [contas.usuarioLimpo(empresa.igUsuario)] : [];
    } else {
      p.contas = rota.contas;
      if (rota.aviso) { avisos.push(rota.aviso); logPiloto(`${v.vaga}: aviso de conta — ${rota.aviso}`); }
    }
    // fundo novo da conta Google PRO (Gemini), se houver cota; senão os modelos do Drive/painel
    const novo = await fundoGemini(v.foco, p, v.formato === "reels" ? "9:16" : "4:5").catch(() => null);
    // fundos que COMBINAM com o assunto (a IA leu as fichas dos modelos); sem combinação = fundo da marca, nunca sorteio
    const nCenas = v.formato === "reels" ? cenasDe(p).length : roteiroDe(p).length;
    const comb = await combinarModelos(p, v.foco, nCenas);
    const fila = comb.geral.slice();
    const proximo = (preferido) => usarModelo(preferido || fila.shift() || null);
    const fundoProprio = Boolean(novo) || comb.geral.length > 0 || comb.cenas.some(Boolean);
    let falhaMidia = "";
    try {
    if (!estudio) throw new Error("estúdio indisponível no servidor (ffmpeg)");
    // mídia: modelos do Aécio como fundo, texto e narração sempre novos
    if (v.formato === "reels") {
      let usouNovo = false;
      const cenas = cenasDe(p).map((c, i) => {
        if (/^app_/.test(c.tipo || "")) return c;
        if (novo && !usouNovo) { usouNovo = true; return Object.assign({}, c, { modelo: { arquivo: novo.arquivo, inicio: 0 } }); }
        // só o modelo que a IA ligou a ESTA cena; sem ele, a cena usa a busca do roteiro (banco grátis) ou o fundo da marca
        const m = usarModelo(comb.cenas[i] || null);
        return m ? Object.assign({}, c, { modelo: { arquivo: m.arquivo, inicio: m.tipo === "video" ? Math.random() * 8 : 0 } }) : c;
      });
      // arte pronta só entra se for do MESMO assunto
      const pronta = usarModelo(comb.vitrine);
      if (pronta) cenas.splice(Math.max(cenas.length - 1, 1), 0, { tela: "", fala: "", modelo: { arquivo: pronta.arquivo, inteira: true } });
      await montarReel(p, { cenas });
    } else {
      const roteiro = roteiroDe(p);
      const slides = v.formato === "carrossel" ? Math.min(Math.max(roteiro.length, 3), 6) : 1;
      const daFila = () => { let m; while ((m = fila.shift())) if (m.tipo === "imagem") return usarModelo(m); return null; };
      if (slides === 1) await montarArte(p, (novo || daFila() || {}).arquivo);
      else for (let i = 0; i < slides; i++) {
        const m = i === 0 && novo ? novo : daFila();
        const d = { titulo: limparLinha(roteiro[i] || p.gancho), destaque: "", texto: "", chamada: i === slides - 1 ? chamadaDe(p) : "" };
        p.midias.push(m ? await estudio.arteModelo(m.arquivo, d) : await estudio.arte(d));
      }
      // TikTok só aceita vídeo: a arte vira um vídeo curto narrado
      if (p.redes.includes("tiktok")) {
        const cenas = roteiro.slice(0, 4).map((t, i) => {
          const m = proximo(comb.cenas[i]);
          const txt = limparLinha(t);
          return Object.assign({ tela: txt.slice(0, 80), fala: txt }, i === 0 && p.gancho ? { tela: p.gancho.slice(0, 80), fala: p.gancho } : {},
            m ? { modelo: { arquivo: m.arquivo, inicio: m.tipo === "video" ? Math.random() * 20 : 0 } } : {});
        });
        await montarReel(p, { cenas, soTiktok: true });
      }
    }
    } catch (e) { falhaMidia = e.message; } // não conseguiu montar a mídia: o post fica como rascunho com os prompts para criar no Google
    if (falhaMidia || !fundoProprio) {
      p.precisaCriacao = falhaMidia ? "O agente não conseguiu montar a mídia (" + falhaMidia + "). Crie no Google com os prompts abaixo e anexe em Editar."
        : "Sem fundo próprio deste segmento: a mídia usou fundo genérico. Para ficar melhor, crie no Google com os prompts abaixo e troque em Editar.";
      await kitDoPost(p).catch((e) => console.log("[HERUPU] kit do piloto:", e.message));
    }
    p.legenda = limitarHashtags(p.legenda);
    if (p.redes.some(redeMeta) && p.contas.length > 1) await prepararLegendas(p).catch(() => {});
    const prob = problemasDoPost(p).filter((t) => !/story/.test(t));
    const rep = await repeticoes(p, "aprovar").catch(() => "");
    // fiscal de qualidade: a IA olha a mídia pronta; reprovou (ou não conseguiu olhar) = espera sua aprovação
    let fiscal = { ok: false, problema: "" };
    if (!falhaMidia) { try { fiscal = await fiscalizar(p); } catch (e) { fiscal = { ok: false, problema: "o fiscal não conseguiu conferir (" + e.message + ")" }; } }
    p.fiscal = fiscal;
    if (!fiscal.ok && !falhaMidia) prob.push("fiscal" + (fiscal.nota != null ? " (nota " + fiscal.nota + ")" : "") + ": " + (fiscal.problema || "a imagem não combina com o texto"));
    p.status = cfgP().aprovacao === "auto" && !prob.length && !rep ? "aprovado" : "rascunho";
    if (falhaMidia) prob.push("sem mídia: crie com os prompts do card");
    if (prob.length || rep) avisos.unshift(rep || prob.join(", "));
    if (avisos.length) p.aviso = "Piloto: " + avisos.join(" · ");
    db.posts.push(p); salvar();
    salvarNoDrive(p).catch(() => {});
    logPiloto(`${v.vaga}: ${v.formato} de ${v.foco} em ${p.contas.map((i) => arroba(contas.achar(i))).join(" + ") || "sem conta Meta"} criado${p.status === "aprovado" ? " e agendado" : " (esperando sua aprovação)"} — "${String(p.gancho || p.tema).slice(0, 60)}"` +
      (p.fiscal && !p.fiscal.ok && p.fiscal.problema ? ` · fiscal: ${p.fiscal.problema}` : p.fiscal && p.fiscal.nota != null ? ` · fiscal nota ${p.fiscal.nota}` : ""));
    return p;
  }
  let pilotoOcupado = false;
  async function rodarPiloto(forcar) {
    if (pilotoOcupado || !(cfgP().ligado || forcar) || !(SENHA() || db.senha)) return null;
    pilotoOcupado = true;
    try {
      const v = vagasAbertas()[0];
      if (!v) return null;
      return await criarPostDaVaga(v);
    } catch (e) {
      logPiloto("não consegui criar o próximo post (" + e.message + "). Tento de novo em 10 min.");
      throw e;
    } finally { pilotoOcupado = false; }
  }
  // a cada 10 min: completa a fila de hoje e de amanhã, um post por vez (Reel leva ~2 min)
  setInterval(() => rodarPiloto().catch(() => {}), 10 * 60e3).unref();
  setTimeout(() => rodarPiloto().catch(() => {}), 60e3).unref();
  function estadoPiloto() {
    const fila = db.posts.filter((p) => p.origem === "piloto" && ["rascunho", "aprovado", "publicando"].includes(p.status))
      .sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando)).slice(0, 8)
      .map((p) => ({ id: p.id, quando: p.quando, formato: p.formato, foco: p.foco, status: p.status, gancho: p.gancho || p.tema, redes: p.redes, aviso: p.aviso || "",
        contas: (p.contas || []).map((i) => arroba(contas.achar(i))), pessoal: Boolean(p.pessoal) }));
    const rotas = {};
    for (const f of SEGMENTOS_PILOTO) { const r = resolverRota(f); rotas[f] = { contas: r.contas.map((i) => arroba(contas.achar(i))), aviso: r.aviso, tiktok: r.tiktok }; }
    const cp = contaPessoal();
    return { config: cfgP(), fila, log: db.piloto.log.slice(0, 12), ocupado: pilotoOcupado, vagas: vagasAbertas().length, rotas, contaPessoal: cp ? contas.publico(cp) : null };
  }
  // post feito à mão (com a mídia do Aécio) entra no próximo horário livre do piloto, no lugar do post que a IA criaria
  async function encaixarNoPiloto(p) {
    const vagas = vagasAbertas();
    if (!vagas.length) throw new Error("Não há horário livre do piloto hoje nem amanhã. Agende numa data e hora.");
    const querReel = Boolean(p.video);
    const v = vagas.find((x) => (x.formato === "reels") === querReel) || vagas[0];
    p.vaga = v.vaga; p.quando = v.quando; p.origem = "piloto"; p.foco = p.foco || v.foco;
    if (p.redes.includes("tiktok")) await videoTiktokDasImagens(p);
    const prob = problemasDoPost(p);
    if (prob.length) { delete p.vaga; throw new Error("Antes de colocar no piloto: " + prob.join(", ") + "."); }
    if (p.redes.some(redeMeta)) await prepararLegendas(p).catch(() => {});
    const rep = await repeticoes(p, "aprovar");
    if (rep) { delete p.vaga; throw new Error(rep); }
    p.status = "aprovado"; p.aviso = ""; p.atualizadoEm = new Date().toISOString(); salvar();
    salvarNoDrive(p).catch(() => {});
    logPiloto(`${v.vaga}: post seu (${p.video ? "vídeo" : p.midias.length + " imagem(ns)"}) encaixado — "${String(p.gancho || p.tema || p.legenda.split("\n")[0]).slice(0, 60)}"`);
    return p;
  }
  function salvarPiloto(c) {
    const atual = cfgP();
    if (typeof c.ligado === "boolean") atual.ligado = c.ligado;
    if (typeof c.tiktokArtes === "boolean") atual.tiktokArtes = c.tiktokArtes;
    if (c.aprovacao === "auto" || c.aprovacao === "revisar") atual.aprovacao = c.aprovacao;
    if (Array.isArray(c.redes)) { const r = c.redes.filter((x) => PUBLICADORES[x]); if (!r.length) throw new Error("Marque pelo menos uma rede."); atual.redes = r; }
    if (Array.isArray(c.horarios)) {
      const h = c.horarios.filter((x) => x && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.hora)).slice(0, 6)
        .map((x) => ({ hora: x.hora, formato: FORMATOS_PILOTO.includes(x.formato) ? x.formato : "ambos", foco: FOCOS[x.foco] || x.foco === "rodizio" ? x.foco : "rodizio" }));
      if (!h.length) throw new Error("Coloque pelo menos um horário.");
      if (new Set(h.map((x) => x.hora)).size !== h.length) throw new Error("Há dois horários iguais.");
      atual.horarios = h.sort((a, b) => a.hora.localeCompare(b.hora));
    }
    if (Array.isArray(c.rodizio)) {
      const r = c.rodizio.filter((f) => FOCOS[f]);
      if (!r.length) throw new Error("Marque pelo menos um segmento no rodízio.");
      atual.rodizio = r;
    }
    if (c.rotas && typeof c.rotas === "object") {
      const novas = {};
      for (const f of SEGMENTOS_PILOTO) {
        const x = c.rotas[f];
        if (!x || typeof x !== "object") continue;
        const refs = [...new Set([].concat(x.contas || []).map(String))].filter((v) => {
          if (/^@[a-z0-9._]{1,30}$/.test(v)) return true;
          const ct = contas.achar(v);
          return ct && ct.tipo !== "pessoal"; // a conta pessoal tem regra própria (bloco Conta pessoal)
        }).slice(0, 5);
        if (!refs.length) throw new Error(`Escolha pelo menos uma conta para ${({ tecnicos: "Captar técnicos", clientes: "Captar clientes", solar: "Energia solar", seguranca: "Segurança eletrônica", programacao: "Programação de sistemas" })[f]}.`);
        novas[f] = { contas: [...new Set(refs.map((v) => { const ct = contas.achar(v); return ct && ct.igUsuario ? "@" + contas.usuarioLimpo(ct.igUsuario) : v; }))], tiktok: x.tiktok !== false };
      }
      atual.rotas = Object.assign({}, atual.rotas, novas);
    }
    if (c.pessoal && typeof c.pessoal === "object") {
      const ps = Object.assign({}, atual.pessoal);
      if (typeof c.pessoal.ligado === "boolean") ps.ligado = c.pessoal.ligado;
      if (typeof c.pessoal.conta === "string") ps.conta = c.pessoal.conta;
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(c.pessoal.hora || "")) ps.hora = c.pessoal.hora;
      if (["reels", "imagem", "carrossel"].includes(c.pessoal.formato)) ps.formato = c.pessoal.formato;
      if (typeof c.pessoal.tiktok === "boolean") ps.tiktok = c.pessoal.tiktok;
      if (Array.isArray(c.pessoal.segmentos)) ps.segmentos = c.pessoal.segmentos.filter((f) => SEGMENTOS_PILOTO.includes(f));
      if (ps.ligado) {
        const cp = contas.achar(ps.conta);
        if (!cp || cp.tipo !== "pessoal") { const outra = contas.lista().find((x) => x.tipo === "pessoal"); if (!outra) throw new Error("Para ligar a conta pessoal no piloto, adicione antes o @j_aecio_jr em Ajustes → Contas."); ps.conta = outra.id; }
        if (!ps.segmentos.length) throw new Error("Marque pelo menos um segmento para a conta pessoal.");
      }
      atual.pessoal = ps;
    }
    // horário trocado: libera as vagas que desistiram
    db.piloto.tentativas = {};
    salvar();
    return estadoPiloto();
  }

  // rascunho pedido por voz ou pela equipe de agentes: nunca publica sozinho
  async function criarRascunho({ tema, redes, quando }) {
    tema = String(tema || "").trim().slice(0, 500);
    if (!tema) throw new Error("Falta o tema do post.");
    const g = await gerarLegenda({ tema, rede: (redes || [])[0] });
    const p = limparPost({ tema, legenda: g.legenda, redes, quando: quando || null });
    p.origem = "voz"; p.ideiaImagem = g.ideia_imagem;
    db.posts.push(p); salvar();
    return p;
  }

  // ------------------------------------------------------------ rotas
  async function tratar(req, res, url) {
    const auth = autorizado(req);
    if (!auth.ok) return enviarJson(res, auth.status, { erro: auth.erro });
    const corpo = req.method === "POST" ? JSON.parse((await lerCorpo(req, 12 * 1024 * 1024)) || "{}") : {};
    if (url === "/api/mkt/tarefa") {
      const t = tarefas.get(String(corpo.id || ""));
      if (!t) return enviarJson(res, 404, { erro: "Essa tarefa não existe mais (o servidor pode ter reiniciado). Tente de novo." });
      if (!t.feito) return enviarJson(res, 200, { aguarde: t.id });
      tarefas.delete(t.id);
      return enviarJson(res, t.status, t.corpo);
    }

    if (url === "/api/mkt/estado") {
      return enviarJson(res, 200, {
        meta: metaPronta(), contas: contas.lista().map(contas.publico),
        gemini: Object.assign(gpro.estado(), { fundos: (db.config.gemini || {}).fundos !== false, porDia: (db.config.gemini || {}).porDia || 4 }),
        podeConectar: Boolean(env("META_APP_ID") && env("META_APP_SECRET")),
        temAppId: Boolean(env("META_APP_ID")),
        urlPublica: URL_PUBLICA(), config: Object.assign({}, db.config, { pexels: db.config.pexels ? "configurada" : "", pixabay: db.config.pixabay || env("PIXABAY_KEY") ? "configurada" : "" }),
        tiktok: tiktok.estado(), piloto: estadoPiloto(), modelos: db.modelos, google: Object.assign(drive.estado(), { sincronizando, salvarDrive: db.config.salvarDrive !== false }),
        posts: db.posts.slice().sort((a, b) => Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm)).slice(0, 200)
          .map((p) => Object.assign({}, p, { problemas: problemasDoPost(p) })),
      });
    }
    if (url === "/api/mkt/midia") return enviarJson(res, 200, salvarMidia(String(corpo.base64 || ""), String(corpo.tipo || "")));
    if (url === "/api/mkt/salvar") {
      const existente = corpo.id ? acharPost(corpo.id) : null;
      if (existente && ["publicando", "publicado"].includes(existente.status)) return enviarJson(res, 409, { erro: "Esse post já foi publicado e não pode ser alterado." });
      const p = limparPost(corpo, existente);
      if (existente && existente.status === "aprovado") p.status = "rascunho"; // mudou: precisa aprovar de novo
      if (!existente) db.posts.push(p);
      salvar();
      return enviarJson(res, 200, Object.assign({}, p, { problemas: problemasDoPost(p) }));
    }
    if (url === "/api/mkt/acao") {
      const p = acharPost(String(corpo.id || ""));
      if (!p) return enviarJson(res, 404, { erro: "Post não encontrado." });
      const acao = String(corpo.acao || "");
      if (acao === "excluir") {
        if (p.status === "publicando") return enviarJson(res, 409, { erro: "Está publicando agora. Espere terminar." });
        db.posts = db.posts.filter((x) => x !== p); salvar(); return enviarJson(res, 200, { ok: true });
      }
      if (acao === "duplicar") {
        const c = limparPost({ redes: p.redes, legenda: p.legenda, tema: p.tema, midias: p.midias, quando: null, contas: p.contas, collab: p.collab });
        c.foco = p.foco;
        db.posts.push(c); salvar(); return enviarJson(res, 200, c);
      }
      if (acao === "desaprovar" && p.status === "aprovado") { p.status = "rascunho"; salvar(); return enviarJson(res, 200, p); }
      if ((acao === "aprovar" || acao === "publicar") && p.redes.includes("tiktok")) { await videoTiktokDasImagens(p); salvar(); }
      const prob = problemasDoPost(p);
      if (prob.length) return enviarJson(res, 400, { erro: "Antes de aprovar: " + prob.join(", ") + "." });
      if (acao === "aprovar" || acao === "publicar") {
        // versão do texto para cada conta extra (o mesmo texto não sai em duas contas no mesmo dia)
        if (p.redes.some(redeMeta)) { try { await prepararLegendas(p); } catch (e) { return enviarJson(res, 502, { erro: e.message }); } }
        // "tentar de novo": as contas que já saíram são puladas; a checagem vale só para as que faltam
        const rep = p.status === "erro" ? "" : await repeticoes(p, acao === "aprovar" ? "aprovar" : "publicar");
        if (rep) return enviarJson(res, 409, { erro: rep });
      }
      if (acao === "aprovar") {
        if (!p.quando) return enviarJson(res, 400, { erro: "Escolha a data e hora, ou use Publicar agora." });
        p.status = "aprovado"; salvar(); return enviarJson(res, 200, p);
      }
      if (acao === "publicar") {
        if (p.status === "publicando") return enviarJson(res, 409, { erro: "Já está publicando." });
        if (p.status === "publicado") return enviarJson(res, 409, { erro: "Esse post já foi publicado." });
        const r = await publicar(p);
        return enviarJson(res, 200, r);
      }
      return enviarJson(res, 400, { erro: "Ação desconhecida." });
    }
    if (url === "/api/mkt/analisar") {
      const imagens = [].concat(corpo.quadros || [], (corpo.midias || []).map((m) => m && m.arquivo));
      return enviarJson(res, 200, await analisarMidia({ imagens, tema: String(corpo.tema || "").slice(0, 400), duracaoVideo: Number(corpo.duracao) || ((corpo.quadros || []).length ? 1 : 0) }));
    }
    if (url === "/api/mkt/piloto/encaixar") {
      const p = acharPost(String(corpo.id || ""));
      if (!p) return enviarJson(res, 404, { erro: "Post não encontrado." });
      if (["publicado", "publicando"].includes(p.status)) return enviarJson(res, 409, { erro: "Esse post já foi publicado." });
      return enviarJson(res, 200, await encaixarNoPiloto(p));
    }
    if (url === "/api/mkt/legenda") return enviarJson(res, 200, await gerarLegenda({ tema: String(corpo.tema || "").slice(0, 500), rede: corpo.rede, extra: String(corpo.extra || "").slice(0, 500) }));
    if (url === "/api/mkt/rascunho-voz") {
      if (!String(corpo.tema || "").trim()) return enviarJson(res, 400, { erro: "Falta o tema do post." });
      return enviarJson(res, 200, await criarRascunho(corpo));
    }
    if (url === "/api/mkt/comentarios") return enviarJson(res, 200, { comentarios: await comentariosPendentes() });
    if (url === "/api/mkt/sugerir") return enviarJson(res, 200, await sugerirResposta(String(corpo.texto || "").slice(0, 1000), String(corpo.post || "")));
    if (url === "/api/mkt/responder") {
      const texto = String(corpo.texto || "").trim().slice(0, 1000);
      if (!texto) return enviarJson(res, 400, { erro: "Resposta vazia." });
      await responderComentario(String(corpo.conta || ""), String(corpo.id || ""), texto);
      return enviarJson(res, 200, { ok: true });
    }
    if (url === "/api/mkt/ignorar") { db.respondidos[String(corpo.id || "")] = "ignorado"; salvar(); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/relatorio") return enviarJson(res, 200, await relatorio(String(corpo.conta || "")));
    if (url === "/api/mkt/arte" || url === "/api/mkt/reel") {
      if (!estudio) return enviarJson(res, 503, { erro: "Estúdio indisponível no servidor (rode: npm install e apt-get install -y ffmpeg fonts-montserrat)." });
      const p = acharPost(String(corpo.id || ""));
      if (!p) return enviarJson(res, 404, { erro: "Post não encontrado." });
      if (["publicando", "publicado"].includes(p.status)) return enviarJson(res, 409, { erro: "Post já publicado." });
      if (url === "/api/mkt/arte") await montarArte(p); else await montarReel(p);
      salvarNoDrive(p).catch(() => {});
      if (p.status === "aprovado") p.status = "rascunho";
      p.atualizadoEm = new Date().toISOString(); salvar();
      return enviarJson(res, 200, Object.assign({}, p, { problemas: problemasDoPost(p) }));
    }
    if (url === "/api/mkt/piloto") return enviarJson(res, 200, corpo && Object.keys(corpo).length ? salvarPiloto(corpo) : estadoPiloto());
    if (url === "/api/mkt/piloto/agora") {
      if (pilotoOcupado) return enviarJson(res, 409, { erro: "O piloto já está montando um post. Espere uns 2 minutos." });
      const p = await rodarPiloto(true);
      return enviarJson(res, 200, { post: p, piloto: estadoPiloto(), msg: p ? "" : "A fila de hoje e amanhã já está completa." });
    }
    if (url === "/api/mkt/modelo") {
      const m = salvarMidia(String(corpo.base64 || ""), String(corpo.tipo || ""));
      return enviarJson(res, 200, registrarModelo(m.arquivo, corpo.nome, "imagem", corpo.foco, corpo.pronta === true));
    }
    if (url === "/api/mkt/modelo-excluir") {
      const md = db.modelos.find((m) => m.arquivo === String(corpo.arquivo || ""));
      if (md && md.driveId) return enviarJson(res, 400, { erro: "Esse modelo vem do Google Drive: apague ou mova o arquivo lá no Drive e ele sai daqui na próxima sincronização." }); db.modelos = db.modelos.filter((m) => m.arquivo !== String(corpo.arquivo || "")); salvar(); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/google/chaves") { drive.salvarChaves(corpo); return enviarJson(res, 200, drive.estado()); }
    if (url === "/api/mkt/google/iniciar") return enviarJson(res, 200, { url: drive.iniciar() });
    if (url === "/api/mkt/google/desconectar") { drive.desconectar(); return enviarJson(res, 200, drive.estado()); }
    if (url === "/api/mkt/google/sincronizar") {
      if (sincronizando) return enviarJson(res, 409, { erro: "Já está sincronizando com o Drive. Espere um pouco." });
      return enviarJson(res, 200, await sincronizarDrive());
    }
    if (url === "/api/mkt/google/pasta") return enviarJson(res, 200, { pastas: await drive.adicionarPasta(corpo.link) });
    if (url === "/api/mkt/google/pasta-excluir") return enviarJson(res, 200, { pastas: drive.removerPasta(String(corpo.id || "")) });
    if (url === "/api/mkt/google/salvar") { db.config.salvarDrive = Boolean(corpo.ligado); salvar(); return enviarJson(res, 200, { ok: true }); }
    // ---- kit de criação (prompts + legendas para copiar e colar)
    if (url === "/api/mkt/kit") {
      const itens = await kitCriacao({ foco: String(corpo.foco || "rodizio"), formato: String(corpo.formato || "reels"), quantidade: corpo.quantidade, contaId: String(corpo.conta || "") });
      return enviarJson(res, 200, guardarKit(itens, "painel"));
    }
    if (url === "/api/mkt/kits") return enviarJson(res, 200, { kits: db.kits });
    if (url === "/api/mkt/vitrine") return enviarJson(res, 200, await kitVitrine({ produto: corpo.produto, detalhes: corpo.detalhes, temProduto: Boolean(corpo.temProduto), quantidade: corpo.quantidade }));
    if (url === "/api/mkt/vitrines") return enviarJson(res, 200, { kits: db.vitrine });
    if (url === "/api/mkt/vitrine-excluir") { db.vitrine = db.vitrine.filter((k) => k.id !== String(corpo.id || "")); salvar(); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/kit-excluir") { db.kits = db.kits.filter((k) => k.id !== String(corpo.id || "")); salvar(); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/kit-post") {
      const p = acharPost(String(corpo.id || ""));
      if (!p) return enviarJson(res, 404, { erro: "Post não encontrado." });
      return enviarJson(res, 200, await kitDoPost(p));
    }
    // "Já criei": vira rascunho com legenda, contas, segmento e formato; a pessoa anexa a mídia criada no Google
    if (url === "/api/mkt/kit-usar") {
      const k = db.kits.find((x) => x.id === String(corpo.kit || ""));
      const it = k && k.itens.find((x) => x.id === String(corpo.item || ""));
      if (!it) return enviarJson(res, 404, { erro: "Esse item do kit não existe mais." });
      const ids = it.legendas.map((l) => l.contaId).filter((id) => contas.achar(id));
      const p = limparPost({ tema: it.titulo || it.gancho, legenda: (it.legendas[0] || {}).instagram || it.tiktok, redes: ["instagram", "facebook", "tiktok"], contas: ids, collab: it.collab || [], formato: it.formato, quando: null });
      p.foco = it.foco; p.gancho = it.gancho; p.origem = "kit"; p.kit = it;
      p.legendas = {}; it.legendas.slice(1).forEach((l) => { if (l.contaId && ids.includes(l.contaId)) p.legendas[l.contaId] = l.instagram; });
      db.posts.push(p); salvar();
      return enviarJson(res, 200, Object.assign({}, p, { problemas: problemasDoPost(p) }));
    }
    // ---- conta Google PRO (Gemini)
    if (url === "/api/mkt/gemini/chave") return enviarJson(res, 200, await gpro.salvarChave(corpo.chave));
    if (url === "/api/mkt/gemini/remover") { gpro.remover(); return enviarJson(res, 200, gpro.estado()); }
    if (url === "/api/mkt/gemini/config") {
      db.config.gemini = Object.assign({}, db.config.gemini, typeof corpo.fundos === "boolean" ? { fundos: corpo.fundos } : {},
        Number(corpo.porDia) >= 1 && Number(corpo.porDia) <= 20 ? { porDia: Math.round(Number(corpo.porDia)) } : {});
      salvar(); return enviarJson(res, 200, { ok: true });
    }
    if (url === "/api/mkt/gemini/testar") {
      if (!gpro.temChave()) return enviarJson(res, 400, { erro: "Cole primeiro a chave do Gemini da conta PRO." });
      const t = await gpro.texto({ contents: [{ role: "user", parts: [{ text: "Responda só: ok" }] }] });
      gpro.liberarImagem();
      const foco = FOCOS[corpo.foco] ? corpo.foco : "solar";
      const m = await fundoGemini(foco, null, "4:5").catch((e) => { console.log("[HERUPU] gemini teste:", e.message); return null; });
      const e = gpro.estado();
      return enviarJson(res, 200, { texto: t.ok ? "ok (" + t.modelo + ")" : "falhou: " + t.erro, imagem: m ? "ok" : "indisponível: " + (e.imagem.motivo || "sem cota"), modelo: m, estado: e });
    }
    if (url === "/api/mkt/tiktok/chaves") { tiktok.salvarChaves(corpo); return enviarJson(res, 200, tiktok.estado()); }
    if (url === "/api/mkt/tiktok/iniciar") return enviarJson(res, 200, { url: tiktok.iniciar() });
    if (url === "/api/mkt/tiktok/desconectar") { tiktok.desconectar(); return enviarJson(res, 200, tiktok.estado()); }
    if (url === "/api/mkt/diagnostico") return enviarJson(res, 200, await diagnostico(String(corpo.conta || "")));
    if (url === "/api/mkt/plano") return enviarJson(res, 200, { posts: await planoDaSemana({ foco: corpo.foco, quantidade: corpo.quantidade, inicio: corpo.inicio }) });
    if (url === "/api/mkt/links") return enviarJson(res, 200, { links: db.links, base: URL_PUBLICA() + "/r/" });
    if (url === "/api/mkt/link") return enviarJson(res, 200, { codigo: criarLink(corpo) });
    if (url === "/api/mkt/link-excluir") { delete db.links[String(corpo.codigo || "")]; salvar(); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/meta/segredo") { await salvarSegredoApp(corpo.segredo); return enviarJson(res, 200, { ok: true }); }
    if (url === "/api/mkt/meta/iniciar") return enviarJson(res, 200, { url: contas.iniciar({ modo: corpo.modo, contaId: String(corpo.conta || "") }) });
    // ---- contas da Meta (o painel nunca recebe token)
    if (url === "/api/mkt/contas/pendentes") return enviarJson(res, 200, { paginas: contas.pendente(corpo.escolha) });
    if (url === "/api/mkt/contas/adicionar") {
      const feitas = contas.adicionar(corpo.escolha, corpo.itens);
      for (const c of feitas) await contas.testar(c);
      return enviarJson(res, 200, { contas: contas.lista().map(contas.publico), adicionadas: feitas.map(contas.publico) });
    }
    if (url === "/api/mkt/contas/testar") {
      const c = contas.achar(String(corpo.id || ""));
      if (!c) return enviarJson(res, 404, { erro: "Conta não encontrada." });
      return enviarJson(res, 200, await contas.testar(c));
    }
    if (url === "/api/mkt/contas/remover") {
      const id = String(corpo.id || "");
      const agendados = db.posts.filter((p) => p.status === "aprovado" && (p.contas || []).includes(id)).length;
      const saindo = contas.achar(id);
      // rotas que apontavam para o id passam a apontar para o @ (voltam sozinhas se a conta for adicionada de novo)
      if (saindo && saindo.igUsuario) for (const r of Object.values(cfgP().rotas || {})) r.contas = (r.contas || []).map((x) => x === id ? "@" + contas.usuarioLimpo(saindo.igUsuario) : x);
      salvar();
      contas.remover(id);
      return enviarJson(res, 200, { ok: true, aviso: agendados ? agendados + " post(s) agendado(s) usavam essa conta: edite-os para escolher outra." : "" });
    }
    if (url === "/api/mkt/contas/padrao") { contas.definirPadrao(String(corpo.id || "")); return enviarJson(res, 200, { contas: contas.lista().map(contas.publico) }); }
    if (url === "/api/mkt/contas/editar") return enviarJson(res, 200, contas.editar(String(corpo.id || ""), { apelido: corpo.apelido, tipo: corpo.tipo }));
    if (url === "/api/mkt/senha") {
      const nova = String(corpo.nova || "");
      if (nova.length < 6) return enviarJson(res, 400, { erro: "A senha nova precisa ter pelo menos 6 caracteres." });
      const sal = crypto.randomBytes(16).toString("hex");
      db.senha = { sal, hash: crypto.scryptSync(nova, sal, 32).toString("hex"), em: new Date().toISOString() };
      salvar();
      return enviarJson(res, 200, { ok: true });
    }
    if (url === "/api/mkt/config") {
      if (typeof corpo.contexto === "string") db.config.contexto = corpo.contexto.slice(0, 4000) || CONTEXTO_PADRAO;
      if (typeof corpo.kit === "string") db.config.kit = corpo.kit.slice(0, 4000) || KIT_PADRAO;
      if (typeof corpo.autoResponder === "boolean") db.config.autoResponder = corpo.autoResponder;
      if (typeof corpo.pexels === "string" && corpo.pexels.trim()) db.config.pexels = corpo.pexels.trim().slice(0, 100);
      if (typeof corpo.pixabay === "string" && corpo.pixabay.trim()) {
        const k = corpo.pixabay.replace(/[\s"'`]+/g, "");
        if (!/^[0-9]+-[0-9a-f]{20,40}$/i.test(k)) throw new Error("Essa não parece a chave do Pixabay (é um número, um traço e letras, ex.: 12345678-abc123…). Copie em pixabay.com/api/docs, no campo key.");
        const t = await fetch("https://pixabay.com/api/videos/?" + new URLSearchParams({ key: k, q: "solar panel", per_page: "3" }), { signal: AbortSignal.timeout(15000) }).catch(() => null);
        if (!t || !t.ok) throw new Error("O Pixabay recusou essa chave" + (t ? " (" + t.status + ")" : "") + ". Confira se copiou inteira.");
        db.config.pixabay = k;
      }
      salvar();
      return enviarJson(res, 200, Object.assign({}, db.config, { pexels: db.config.pexels ? "configurada" : "", pixabay: db.config.pixabay ? "configurada" : "" }));
    }
    // editor de vídeo IA (editor.js)
    if (url.startsWith("/api/mkt/editor/")) {
      if (!editor) return enviarJson(res, 503, { erro: "Editor indisponível no servidor (rode: apt-get install -y ffmpeg e npm install)." });
      if (url === "/api/mkt/editor/lista") return enviarJson(res, 200, { trabalhos: editor.lista(), trilhas: editor.listarTrilhas(), animacoes: editor.animacoes });
      if (url === "/api/mkt/editor/estado") {
        const t = editor.estado(corpo.id);
        return t ? enviarJson(res, 200, t) : enviarJson(res, 404, { erro: "Edição não encontrada." });
      }
      if (url === "/api/mkt/editor/refazer") return enviarJson(res, 200, editor.refazer(String(corpo.id || ""), corpo.comandos, corpo.opcoes));
      if (url === "/api/mkt/editor/gerar") return enviarJson(res, 200, editor.gerar(corpo.tema, corpo.segundos, corpo.comandos, corpo.opcoes));
      if (url === "/api/mkt/editor/sugerir") return enviarJson(res, 200, { temas: await editor.sugerirTemas(corpo.foco) });
      if (url === "/api/mkt/editor/trilha-excluir") return enviarJson(res, 200, { trilhas: editor.excluirTrilha(corpo.nome) });
    }
    return enviarJson(res, 404, { erro: "rota de marketing desconhecida" });
  }

  // envio de clipe de vídeo para uma cena: POST /api/mkt/clipe?id=POST&cena=N (corpo = o arquivo de vídeo)
  function receberClipe(req, res) {
    const auth = autorizado(req);
    if (!auth.ok) return enviarJson(res, auth.status, { erro: auth.erro });
    const u = new URL(req.url, "http://x"), p = acharPost(u.searchParams.get("id") || ""), n = Number(u.searchParams.get("cena"));
    if (!p || !p.cenas || !p.cenas[n]) return enviarJson(res, 404, { erro: "Post ou cena não encontrado." });
    const arq = crypto.randomBytes(12).toString("hex") + ".mp4", destino = path.join(DIR_MIDIA, arq);
    const out = fs.createWriteStream(destino); let tam = 0, cancelado = false;
    req.on("data", (d) => { tam += d.length; if (tam > 300 * 1024 * 1024 && !cancelado) { cancelado = true; req.destroy(); out.destroy(); fs.rm(destino, () => {}); enviarJson(res, 413, { erro: "Vídeo maior que 300 MB." }); } });
    req.pipe(out);
    out.on("finish", () => {
      if (cancelado) return;
      if (tam < 1000) { fs.rm(destino, () => {}); return enviarJson(res, 400, { erro: "Arquivo vazio." }); }
      p.cenas[n].clipe = arq; p.video = null; p.atualizadoEm = new Date().toISOString(); salvar();
      enviarJson(res, 200, { ok: true, clipe: arq });
    });
  }
  // editor de vídeo IA: corta pausas, legenda palavra por palavra, zoom, trilha, /animar e Leão HERUPU
  let editor = null;
  try { editor = require("./editor")({ DIR_DADOS, DIR_MIDIA, iaJson, falarMp3, buscarBanco: estudio && estudio.buscarBanco,
    chavesBanco: () => ({ pexels: db.config.pexels || env("PEXELS_KEY"), pixabay: db.config.pixabay || env("PIXABAY_KEY") }), contexto: () => db.config.contexto || CONTEXTO_PADRAO }); } catch (e) { console.log("[HERUPU] editor indisponível:", e.message); }
  function rotaEditorArquivo(req, res, tipo) {
    const auth = autorizado(req);
    if (!auth.ok) { req.resume(); return enviarJson(res, auth.status, { erro: auth.erro }); }
    if (!editor) { req.resume(); return enviarJson(res, 503, { erro: "Editor indisponível no servidor." }); }
    if (tipo === "video") editor.receberVideo(req, res, enviarJson); else editor.receberTrilha(req, res, enviarJson);
  }
  function rotear(req, res, url) {
    if (req.method === "POST" && url === "/api/mkt/editor/enviar") { rotaEditorArquivo(req, res, "video"); return true; }
    if (req.method === "POST" && url === "/api/mkt/editor/trilha") { rotaEditorArquivo(req, res, "trilha"); return true; }
    if (req.method === "POST" && url === "/api/mkt/clipe") { receberClipe(req, res); return true; }
    if (req.method === "POST" && url === "/api/mkt/modelo-video") { receberModeloVideo(req, res); return true; }
    if (req.method === "POST" && url === "/api/mkt/video-post") { receberVideoPost(req, res); return true; }
    if (req.method === "GET" && url === "/mkt/google/retorno") {
      drive.receberRetorno(new URL(req.url, "http://x"))
        .then((c) => { sincronizarDrive().catch((e) => console.log("[HERUPU] drive:", e.message)); paginaRetorno(res, true, "Google Drive conectado" + (c.email ? ": " + c.email : "") + ". Buscando as artes do Drive…"); })
        .catch((e) => paginaRetorno(res, false, e.message));
      return true;
    }
    if (req.method === "GET" && url === "/mkt/tiktok/retorno") {
      tiktok.receberRetorno(new URL(req.url, "http://x"))
        .then((c) => paginaRetorno(res, true, "TikTok conectado" + (c.usuario ? ": " + c.usuario : "")))
        .catch((e) => paginaRetorno(res, false, e.message));
      return true;
    }
    if (req.method === "GET" && url.startsWith("/midia/")) { servirMidia(res, url); return true; }
    if (req.method === "GET" && /^\/r\/[a-z0-9-]{1,30}$/.test(url)) { contarClique(url.slice(3), res); return true; }
    if (req.method === "GET" && url === "/mkt/meta/retorno") {
      retornoMeta(req, res).catch((e) => paginaRetorno(res, false, e.message));
      return true;
    }
    if (!url.startsWith("/api/mkt/")) return false;
    const falha = (alvo) => (e) => {
      console.log("[HERUPU] marketing:", e.message);
      enviarJson(alvo, e instanceof SyntaxError ? 400 : 502, { erro: e instanceof SyntaxError ? "Pedido inválido." : e.message });
    };
    if (req.method !== "POST" || url === "/api/mkt/tarefa") { tratar(req, res, url).catch(falha(res)); return true; }
    // POST: responde normal se terminar em 25 s; senão devolve 202 + id e o painel consulta /api/mkt/tarefa
    const t = { id: crypto.randomBytes(12).toString("hex"), feito: false, criada: Date.now() };
    const falso = { __tarefa: t };
    const fim = tratar(req, falso, url).catch(falha(falso));
    Promise.race([fim, new Promise((ok) => setTimeout(ok, Number(process.env.MKT_TAREFA_MS) || 25000))]).then(() => {
      if (t.feito) return enviarJsonBase(res, t.status, t.corpo);
      tarefas.set(t.id, t);
      for (const [id, x] of tarefas) if (Date.now() - x.criada > 30 * 60e3) tarefas.delete(id);
      enviarJsonBase(res, 202, { aguarde: t.id });
    });
    return true;
  }

  return { rotear, autorizado, chaveGemini: () => gpro.chave(), chamarCerebro, criarRascunho, salvarMidia, publicar, rodarAgenda, rodarPiloto, _db: () => db };
};
