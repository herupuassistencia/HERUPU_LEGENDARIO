/*
 * Contas da Meta (várias Páginas do Facebook + Instagram profissional ligado a cada uma).
 *
 * Os tokens ficam SÓ no servidor, em dados/contas-meta.json (permissão 600, pasta fora do Git).
 * O painel nunca recebe token: só apelido, @, Página, status e avisos.
 *
 * Migração: na primeira vez, a conexão antiga (dados/meta.json do botão "Conectar" ou
 * META_PAGE_ID / META_PAGE_TOKEN / META_IG_ID do .env) vira a conta 1 e fica como padrão.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// permissões pedidas no login da Meta (insights fica para o relatório continuar funcionando)
const PERMISSOES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic",
  "instagram_content_publish", "instagram_manage_comments", "business_management"];
const PERMISSOES_EXTRAS = ["instagram_manage_insights"];
const ESSENCIAIS = ["pages_show_list", "pages_manage_posts", "instagram_basic", "instagram_content_publish"];
const SEM = {
  instagram_manage_comments: "a aba Comentários e a resposta automática não funcionam nesta conta",
  pages_read_engagement: "o Facebook pode recusar alguns posts e o relatório fica incompleto",
  business_management: "Páginas que estão num Gerenciador de Negócios podem não aparecer no login",
};
const DIAS_AVISO = 14;

function traduzirErroMeta(e) {
  const msg = String(e.error_user_msg || e.message || "");
  if (e.code === 190) return "O token desta conta expirou ou foi revogado. Toque em Reconectar na conta (Ajustes).";
  if (e.code === 10 || e.code === 200) return "A Meta negou a permissão (" + msg + "). Reconecte a conta e aceite todas as permissões.";
  if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) return "Limite de uso da Meta atingido. Tente de novo mais tarde.";
  if (e.code === 9004 || /media/i.test(msg) && /download|fetch|uri/i.test(msg)) return "A Meta não conseguiu baixar a mídia. Confira se o endereço público (MKT_URL_PUBLICA) abre de fora.";
  return msg.slice(0, 300);
}
const usuarioLimpo = (u) => String(u || "").trim().replace(/^@+/, "").toLowerCase();

module.exports = function criarContas({ DIR_DADOS, V, env, URL_PUBLICA }) {
  const ARQ = path.join(DIR_DADOS, "contas-meta.json");
  const ARQ_ANTIGO = path.join(DIR_DADOS, "meta.json");
  let dados = { contas: [], padrao: "" };

  function salvar() {
    const tmp = ARQ + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(dados, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, ARQ);
    try { fs.chmodSync(ARQ, 0o600); } catch { /* ok */ }
  }
  const novoId = () => crypto.randomBytes(6).toString("hex");

  function apelidoPadrao(c) {
    if (usuarioLimpo(c.igUsuario) === "j_aecio_jr") return "Aécio (pessoal)";
    if (usuarioLimpo(c.igUsuario) === "herupuassistencia") return "HERUPU Assistência";
    if (usuarioLimpo(c.igUsuario) === "herupusistemas") return "HERUPU Sistemas";
    return c.pageNome || (c.igUsuario ? "@" + c.igUsuario : "Conta");
  }
  const tipoPadrao = (c) => usuarioLimpo(c.igUsuario) === "j_aecio_jr" ? "pessoal" : "empresa";

  // ------------------------------------------------------------ carregar + migrar a conexão antiga
  try { dados = Object.assign(dados, JSON.parse(fs.readFileSync(ARQ, "utf8"))); }
  catch {
    let antigo = null;
    try { antigo = JSON.parse(fs.readFileSync(ARQ_ANTIGO, "utf8")); } catch { /* sem conexão pelo botão */ }
    const c = antigo && antigo.pageToken
      ? { pageId: antigo.pageId, pageNome: antigo.pageNome, pageToken: antigo.pageToken, igId: antigo.igId, igUsuario: antigo.igUsuario, conectadoEm: antigo.conectadoEm }
      : (env("META_PAGE_TOKEN") || env("META_IG_TOKEN"))
        ? { pageId: env("META_PAGE_ID"), pageNome: "", pageToken: env("META_PAGE_TOKEN"), igId: env("META_IG_ID", env("META_IG_USER_ID")), igToken: env("META_IG_TOKEN"), igUsuario: "", conectadoEm: new Date().toISOString(), origem: ".env" }
        : null;
    if (c) {
      const conta = Object.assign({ id: novoId(), status: "sem_teste", statusMsg: "", migrada: true }, c);
      if (!conta.igUsuario) conta.igUsuario = "herupuassistencia"; // a conexão de hoje é a @herupuassistencia; o teste confirma
      conta.apelido = apelidoPadrao(conta); conta.tipo = tipoPadrao(conta);
      dados.contas.push(conta); dados.padrao = conta.id;
      console.log("[HERUPU] contas Meta: conexão antiga migrada como conta 1 (@" + conta.igUsuario + ")");
    }
    salvar();
  }

  const lista = () => dados.contas;
  const achar = (id) => dados.contas.find((c) => c.id === id) || null;
  const porUsuario = (u) => dados.contas.find((c) => usuarioLimpo(c.igUsuario) === usuarioLimpo(u)) || null;
  const padrao = () => achar(dados.padrao) || dados.contas.find((c) => c.tipo !== "pessoal") || dados.contas[0] || null;
  const pronta = (c) => Boolean(c && (c.pageToken || c.igToken) && (c.igId || c.pageId));

  function avisoExpira(c) {
    const lim = Date.now() + DIAS_AVISO * 864e5;
    const datas = [["o token", c.expiraEm], ["o acesso aos dados", c.acessoAte]].filter(([, d]) => d && Date.parse(d) < lim);
    if (!datas.length) return "";
    const [o, d] = datas.sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]))[0];
    const venceu = Date.parse(d) < Date.now();
    return (venceu ? "Venceu " : "Vence em " + new Date(d).toLocaleDateString("pt-BR") + " ") + o + ": toque em Reconectar.";
  }
  // o que o painel pode ver (nunca o token)
  function publico(c) {
    return {
      id: c.id, apelido: c.apelido, tipo: c.tipo || "empresa", padrao: padrao() === c,
      pagina: c.pageNome || "", pageId: c.pageId || "", instagram: c.igUsuario || "", temInstagram: Boolean(c.igId),
      conectadoEm: c.conectadoEm, status: c.status || "sem_teste", statusMsg: c.statusMsg || "", testadoEm: c.testadoEm || "",
      expiraEm: c.expiraEm || "", acessoAte: c.acessoAte || "", aviso: avisoExpira(c), faltando: c.faltando || [],
    };
  }

  // ------------------------------------------------------------ Graph API com o token da conta
  async function graph(conta, metodo, caminho, params = {}, opcoes = {}) {
    if (!conta) throw new Error("Nenhuma conta da Meta conectada (Ajustes → Contas).");
    const token = opcoes.ig ? (conta.igToken || conta.pageToken) : conta.pageToken;
    if (!token) throw new Error("A conta " + conta.apelido + " está sem token. Toque em Reconectar.");
    const host = opcoes.ig && /^IG/.test(token) ? "graph.instagram.com" : "graph.facebook.com";
    const url = new URL(`https://${host}/${V()}/${caminho}`);
    const corpo = new URLSearchParams();
    const alvo = metodo === "GET" ? url.searchParams : corpo;
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) alvo.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    alvo.append("access_token", token);
    const r = await fetch(url, { method: metodo, body: metodo === "GET" ? undefined : corpo, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const e = j.error || {};
      const erro = new Error(traduzirErroMeta(e) || `Meta respondeu ${r.status}`);
      erro.meta = e;
      if (e.code === 190) { conta.status = "erro"; conta.statusMsg = erro.message; salvar(); }
      throw erro;
    }
    return j;
  }
  async function pedir(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(traduzirErroMeta(j.error || {}) || "Meta " + r.status);
    return j;
  }
  const q = (o) => new URLSearchParams(o).toString();
  const base = () => `https://graph.facebook.com/${V()}`;

  // validade do token e permissões (precisa da chave do app)
  async function conferirToken(c) {
    if (!env("META_APP_ID") || !env("META_APP_SECRET") || !c.pageToken) return;
    const d = (await pedir(`${base()}/debug_token?` + q({ input_token: c.pageToken, access_token: env("META_APP_ID") + "|" + env("META_APP_SECRET") }))).data || {};
    if (d.is_valid === false) throw new Error("A Meta diz que o token desta conta não vale mais. Toque em Reconectar.");
    c.expiraEm = d.expires_at ? new Date(d.expires_at * 1000).toISOString() : ""; // 0 = token de Página sem validade
    c.acessoAte = d.data_access_expires_at ? new Date(d.data_access_expires_at * 1000).toISOString() : "";
    if (Array.isArray(d.scopes)) c.faltando = PERMISSOES.filter((p) => !d.scopes.includes(p));
  }
  async function testar(c) {
    try {
      if (c.pageId) {
        const pg = await graph(c, "GET", c.pageId, { fields: "name,instagram_business_account{id,username}" });
        c.pageNome = pg.name || c.pageNome;
        if (pg.instagram_business_account) { c.igId = pg.instagram_business_account.id; c.igUsuario = pg.instagram_business_account.username || c.igUsuario; }
      }
      if (c.igId) c.igUsuario = (await graph(c, "GET", c.igId, { fields: "username" }, { ig: true })).username || c.igUsuario;
      else throw new Error("Esta Página não tem Instagram profissional ligado.");
      await conferirToken(c);
      // só é "problema" se faltar permissão de PUBLICAR; as outras viram aviso do que deixa de funcionar
      const falta = c.faltando || [], essenciais = falta.filter((p) => ESSENCIAIS.includes(p)), extras = falta.filter((p) => !ESSENCIAIS.includes(p));
      c.status = essenciais.length ? "erro" : "ok";
      c.statusMsg = essenciais.length ? "Faltam permissões para publicar: " + essenciais.join(", ") + ". Toque em Reconectar e aceite todas."
        : extras.length ? "Publica normalmente. Sem a permissão " + extras.join(", ") + ": " + extras.map((p) => SEM[p] || "parte do painel não funciona").join("; ") + "." : "";
    } catch (e) { c.status = "erro"; c.statusMsg = e.message; }
    c.testadoEm = new Date().toISOString();
    salvar();
    return publico(c);
  }
  async function testarTodas() { for (const c of dados.contas) await testar(c); }
  setInterval(() => testarTodas().catch(() => {}), 12 * 3600e3).unref();
  setTimeout(() => testarTodas().catch(() => {}), 45e3).unref();

  // ------------------------------------------------------------ login da Meta: adicionar várias Páginas / reconectar uma
  const estados = new Map();   // state -> { validade, modo, contaId }
  const pendentes = new Map(); // escolha -> { validade, paginas (com tokens, só em memória) }
  const urlRetorno = () => URL_PUBLICA() + "/mkt/meta/retorno";
  function iniciar({ modo, contaId } = {}) {
    if (!env("META_APP_ID") || !env("META_APP_SECRET")) throw new Error("Falta a Chave Secreta do app da Meta (Ajustes → Chave Secreta) ou META_APP_ID no .env.");
    const state = crypto.randomBytes(16).toString("hex");
    estados.set(state, { validade: Date.now() + 10 * 60e3, modo: modo === "reconectar" ? "reconectar" : "adicionar", contaId: contaId || "" });
    const u = new URL(`https://www.facebook.com/${V()}/dialog/oauth`);
    u.searchParams.set("client_id", env("META_APP_ID"));
    u.searchParams.set("redirect_uri", urlRetorno());
    u.searchParams.set("state", state);
    // pede para a pessoa rever quais Páginas libera (senão a Meta repete as Páginas do login anterior)
    u.searchParams.set("auth_type", "rerequest");
    if (env("META_LOGIN_CONFIG_ID")) u.searchParams.set("config_id", env("META_LOGIN_CONFIG_ID"));
    else u.searchParams.set("scope", PERMISSOES.concat(PERMISSOES_EXTRAS).join(","));
    return u.toString();
  }
  async function paginasDoLogin(code) {
    const curto = await pedir(`${base()}/oauth/access_token?` + q({ client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), redirect_uri: urlRetorno(), code }));
    // token de usuário de longa duração: os tokens de Página tirados dele não expiram
    const longo = await pedir(`${base()}/oauth/access_token?` + q({ grant_type: "fb_exchange_token", client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), fb_exchange_token: curto.access_token }));
    let paginas = [], url = `${base()}/me/accounts?` + q({ fields: "id,name,access_token,instagram_business_account{id,username}", limit: "100", access_token: longo.access_token });
    for (let i = 0; url && i < 5; i++) { const j = await pedir(url); paginas = paginas.concat(j.data || []); url = j.paging && j.paging.next; }
    if (!paginas.length) throw new Error("Nenhuma Página do Facebook foi liberada no login. Refaça e, na tela da Meta, toque em Editar acesso e marque as Páginas.");
    return paginas;
  }
  // devolve { tipo: "escolher", escolha } ou { tipo: "reconectado", conta }
  async function receberRetorno(u) {
    const st = estados.get(u.searchParams.get("state") || "");
    estados.delete(u.searchParams.get("state") || "");
    if (!st || Date.now() > st.validade) throw new Error("O pedido de conexão expirou. Toque de novo no botão.");
    if (u.searchParams.get("error")) throw new Error("A conexão foi cancelada na Meta.");
    const paginas = await paginasDoLogin(u.searchParams.get("code") || "");
    if (st.modo === "reconectar") {
      const c = achar(st.contaId);
      if (!c) throw new Error("Essa conta não existe mais no painel.");
      const pg = paginas.find((p) => p.id === c.pageId) || (c.igId && paginas.find((p) => p.instagram_business_account && p.instagram_business_account.id === c.igId));
      if (!pg) throw new Error(`A Página "${c.pageNome || c.apelido}" não veio no login. Toque em Reconectar e, na Meta, em Editar acesso, marque essa Página.`);
      Object.assign(c, { pageId: pg.id, pageNome: pg.name, pageToken: pg.access_token, igToken: "", conectadoEm: new Date().toISOString() });
      if (pg.instagram_business_account) { c.igId = pg.instagram_business_account.id; c.igUsuario = pg.instagram_business_account.username || c.igUsuario; }
      salvar(); await testar(c);
      return { tipo: "reconectado", conta: c };
    }
    const escolha = crypto.randomBytes(12).toString("hex");
    pendentes.set(escolha, { validade: Date.now() + 15 * 60e3, paginas });
    return { tipo: "escolher", escolha };
  }
  function pendente(escolha) {
    const p = pendentes.get(String(escolha || ""));
    if (!p || Date.now() > p.validade) throw new Error("A lista de Páginas expirou. Toque em Adicionar conta de novo.");
    return p.paginas.map((pg) => {
      const ig = pg.instagram_business_account;
      const ja = dados.contas.find((c) => c.pageId === pg.id);
      return { pageId: pg.id, pagina: pg.name, instagram: ig ? ig.username || "" : "", temInstagram: Boolean(ig), jaAdicionada: Boolean(ja),
        apelido: ja ? ja.apelido : apelidoPadrao({ pageNome: pg.name, igUsuario: ig && ig.username }) };
    });
  }
  function adicionar(escolha, itens) {
    const p = pendentes.get(String(escolha || ""));
    if (!p || Date.now() > p.validade) throw new Error("A lista de Páginas expirou. Toque em Adicionar conta de novo.");
    const feitas = [];
    for (const it of [].concat(itens || [])) {
      const pg = p.paginas.find((x) => x.id === String(it.pageId || ""));
      if (!pg) continue;
      if (!pg.instagram_business_account) throw new Error(`A Página "${pg.name}" não tem Instagram profissional ligado. Ligue o Instagram a ela primeiro.`);
      const ig = pg.instagram_business_account;
      let c = dados.contas.find((x) => x.pageId === pg.id);
      if (!c) { c = { id: novoId(), tipo: "" }; dados.contas.push(c); }
      Object.assign(c, { pageId: pg.id, pageNome: pg.name, pageToken: pg.access_token, igToken: "", igId: ig.id, igUsuario: ig.username || "", conectadoEm: new Date().toISOString(), status: "sem_teste", statusMsg: "" });
      c.apelido = String(it.apelido || "").trim().slice(0, 40) || c.apelido || apelidoPadrao(c);
      if (!c.tipo) c.tipo = tipoPadrao(c);
      feitas.push(c);
    }
    if (!feitas.length) throw new Error("Marque pelo menos uma Página com Instagram.");
    if (!achar(dados.padrao)) dados.padrao = (feitas.find((c) => c.tipo !== "pessoal") || feitas[0]).id;
    pendentes.delete(String(escolha));
    salvar();
    return feitas;
  }
  function remover(id) {
    const c = achar(id);
    if (!c) throw new Error("Conta não encontrada.");
    dados.contas = dados.contas.filter((x) => x !== c);
    if (dados.padrao === id) dados.padrao = (dados.contas.find((x) => x.tipo !== "pessoal") || dados.contas[0] || {}).id || "";
    salvar();
  }
  function definirPadrao(id) {
    const c = achar(id);
    if (!c) throw new Error("Conta não encontrada.");
    if (c.tipo === "pessoal") throw new Error("A conta pessoal não pode ser a padrão (o piloto cairia nela). Escolha uma conta da empresa.");
    dados.padrao = id; salvar();
  }
  function editar(id, { apelido, tipo }) {
    const c = achar(id);
    if (!c) throw new Error("Conta não encontrada.");
    if (typeof apelido === "string" && apelido.trim()) c.apelido = apelido.trim().slice(0, 40);
    if (tipo === "pessoal" || tipo === "empresa") {
      c.tipo = tipo;
      if (tipo === "pessoal" && dados.padrao === id) dados.padrao = (dados.contas.find((x) => x.tipo !== "pessoal") || {}).id || id;
    }
    salvar();
    return publico(c);
  }

  return { lista, achar, porUsuario, padrao, pronta, publico, graph, testar, testarTodas, iniciar, receberRetorno, pendente, adicionar, remover, definirPadrao, editar, usuarioLimpo, traduzirErroMeta, PERMISSOES };
};
