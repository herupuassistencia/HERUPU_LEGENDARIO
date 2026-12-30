/* Agente de Marketing — painel */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var CHAVE_SENHA = "herupu-mkt-senha";
  var senha = "";
  try { senha = localStorage.getItem(CHAVE_SENHA) || ""; } catch (e) { /* sem armazenamento */ }

  var estado = { posts: [], filtro: "todos", editando: null, midias: [], video: null, quadros: [], duracao: 0, foco: "", contas: [], contasPost: null, escolha: "" };

  // ------------------------------------------------------------ utilidades
  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "texto") n.textContent = attrs[k];
      else if (k === "classe") n.className = attrs[k];
      else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(typeof f === "string" ? document.createTextNode(f) : f); });
    return n;
  }
  function aviso(texto, alvo) {
    var a = $(alvo || "avisoGeral");
    a.textContent = texto || "";
    a.hidden = !texto;
    if (texto && !alvo) window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // pedidos longos voltam 202 { aguarde: id }: o painel consulta a tarefa até terminar (evita o erro 504 do proxy)
  function api(caminho, corpo) {
    return pedir(caminho, corpo).then(function (j) { return j && j.aguarde ? esperarTarefa(j.aguarde, Date.now()) : j; });
  }
  function esperarTarefa(id, inicio) {
    if (Date.now() - inicio > 10 * 60e3) return Promise.reject(new Error("Demorou demais. Confira o resultado daqui a pouco."));
    return new Promise(function (ok) { setTimeout(ok, 3000); })
      .then(function () { return pedir("tarefa", { id: id }); })
      .then(function (j) { return j && j.aguarde ? esperarTarefa(id, inicio) : j; });
  }
  function pedir(caminho, corpo) {
    return fetch("/api/mkt/" + caminho, {
      method: corpo ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "x-herupu-senha": senha },
      body: corpo ? JSON.stringify(corpo) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { sair(); throw new Error(j.erro || "Senha incorreta."); }
        if (!r.ok) throw new Error(j.erro || ("Erro " + r.status));
        return j;
      });
    });
  }
  function ocupado(botao, texto) {
    var antes = botao.textContent;
    botao.disabled = true; botao.textContent = texto;
    return function () { botao.disabled = false; botao.textContent = antes; };
  }
  function dataBonita(iso) {
    if (!iso) return "sem data";
    return new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  function paraCampoData(iso) {
    if (!iso) return "";
    var d = new Date(iso), z = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "T" + z(d.getHours()) + ":" + z(d.getMinutes());
  }

  // ------------------------------------------------------------ login
  function sair() {
    senha = "";
    try { localStorage.removeItem(CHAVE_SENHA); } catch (e) { /* ok */ }
    $("telaPainel").hidden = true; $("telaLogin").hidden = false;
  }
  $("formLogin").addEventListener("submit", function (e) {
    e.preventDefault();
    senha = $("senha").value.trim();
    if (!senha) return;
    carregar().then(function () {
      try { localStorage.setItem(CHAVE_SENHA, senha); } catch (e2) { /* ok */ }
      $("senha").value = "";
      abrirEscolha();
    }).catch(function (err) { aviso(err.message, "avisoLogin"); });
  });
  $("btnSair").addEventListener("click", sair);

  // ------------------------------------------------------------ carregar estado
  function carregar() {
    return api("estado").then(function (j) {
      $("telaLogin").hidden = true; $("telaPainel").hidden = false; aviso("", "avisoLogin");
      estado.posts = j.posts || [];
      estado.contas = j.contas || [];
      var c = $("conexao"); c.textContent = "";
      var boas = estado.contas.filter(function (x) { return x.status !== "erro"; });
      c.appendChild(el("span", { classe: estado.contas.length && boas.length === estado.contas.length ? "ok" : "falta",
        texto: estado.contas.length ? "● " + estado.contas.length + " conta(s) Instagram/Facebook" + (boas.length < estado.contas.length ? " · " + (estado.contas.length - boas.length) + " com problema" : "") : "○ Instagram/Facebook não conectado" }));
      var avisos = estado.contas.filter(function (x) { return x.aviso; });
      if (avisos.length) c.appendChild(el("span", { classe: "falta", texto: "  · ⚠ " + avisos.length + " conta(s) precisam reconectar logo (veja em Ajustes)" }));
      $("statusMeta").textContent = estado.contas.length ? "" : "Nenhuma conta conectada ainda.";
      $("btnConectarMeta").hidden = !j.podeConectar;
      if (!estado.contas.length) $("blocoSegredo").open = !j.podeConectar;
      if (!j.podeConectar) $("statusMeta").textContent += " Para adicionar contas, cole a Chave Secreta do app da Meta (abaixo) ou coloque META_APP_ID e META_APP_SECRET no .env.";
      desenharContas(); desenharContasPost(); desenharRelConta();
      c.appendChild(document.createTextNode("   "));
      c.appendChild(el("span", { classe: j.tiktok && j.tiktok.conectado ? "ok" : "falta", texto: j.tiktok && j.tiktok.conectado ? "● TikTok conectado" : "○ TikTok não conectado" }));
      if (!j.meta || !(j.tiktok && j.tiktok.conectado)) c.appendChild(el("span", { texto: "  · conecte em Ajustes" }));
      desenharTiktok(j.tiktok || {}); desenharGoogle(j.google); desenharGemini(j.gemini);
      estado.piloto = j.piloto; estado.modelos = j.modelos || [];
      desenharPiloto(); desenharModelos();
      $("cfgContexto").value = j.config.contexto || "";
      $("cfgKit").value = j.config.kit || "";
      $("cfgAuto").checked = !!j.config.autoResponder;
      $("cfgPexels").placeholder = j.config.pexels ? "Chave configurada ✔ (cole outra para trocar)" : "Cole a chave do Pexels (se tiver)";
      $("cfgPixabay").placeholder = j.config.pixabay ? "Chave configurada ✔ (cole outra para trocar)" : "Cole a chave do Pixabay";
      desenharPosts();
    });
  }

  // ------------------------------------------------------------ abas
  function abrirAba(nome) {
    document.querySelectorAll(".mkt-abas button").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.aba === nome ? "true" : "false"); });
    ["posts", "piloto", "criar", "editor", "estrategia", "novo", "comentarios", "relatorio", "ajustes"].forEach(function (a) { $("aba-" + a).hidden = a !== nome; });
    aviso("");
  }
  document.querySelectorAll(".mkt-abas button").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.dataset.aba === "novo" && !estado.editando) limparEditor();
      abrirAba(b.dataset.aba);
    });
  });
  document.querySelectorAll("#filtros button").forEach(function (b) {
    b.addEventListener("click", function () {
      estado.filtro = b.dataset.filtro;
      document.querySelectorAll("#filtros button").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      desenharPosts();
    });
  });

  // ------------------------------------------------------------ lista de posts
  var NOMES_STATUS = { rascunho: "Rascunho", aprovado: "Agendado", publicando: "Publicando…", publicado: "Publicado", erro: "Com erro" };
  function desenharPosts() {
    var lista = $("listaPosts"); lista.textContent = "";
    var posts = estado.posts.filter(function (p) { return estado.filtro === "todos" || p.status === estado.filtro; });
    if (estado.filtro === "aprovado") posts.sort(function (a, b) { return Date.parse(a.quando) - Date.parse(b.quando); });
    if (!posts.length) { lista.appendChild(el("p", { classe: "mkt-vazio", texto: "Nenhum post aqui. Crie um na aba Novo, ou peça por voz ao assistente: “cria um post sobre…”." })); return; }
    posts.forEach(function (p) {
      var card = el("article", { classe: "mkt-card" }, [
        el("div", { classe: "topo-card" }, [
          el("span", {}, [el("span", { classe: "selo selo-" + p.status, texto: NOMES_STATUS[p.status] || p.status }),
            p.formato ? el("span", { classe: "selo selo-formato", texto: p.formato + (p.objetivo ? " · " + p.objetivo : "") }) : null]),
          el("span", { classe: "quando", texto: p.redes.join(" + ") + (p.redes.some(redeMeta) ? " · " + nomesContas(p.contas) : "") + " · " + dataBonita(p.quando) })
        ])
      ]);
      if (p.midias.length) card.appendChild(el("div", { classe: "miniaturas" }, p.midias.map(function (m, i) {
        return el("img", { src: m.url, alt: "Arte " + (i + 1) + " (toque para ampliar)", loading: "lazy", style: "cursor:zoom-in", onclick: function () { verArtes(p.midias, i); } });
      })));
      if (p.gancho) card.appendChild(el("p", { classe: "gancho", texto: "Gancho: " + p.gancho }));
      if (p.cenas && p.cenas.length) card.appendChild(el("details", {}, [el("summary", { texto: "Cenas do Reel (" + p.cenas.length + ")" }),
        el("ol", {}, p.cenas.map(function (c, n) {
          var itens = [el("strong", { texto: c.tela }), el("div", { texto: "🎙 " + c.fala }), el("div", { classe: "nota", texto: "🎬 " + c.visual })];
          if (c.flow) itens.push(el("button", { classe: "botao", type: "button", texto: "Copiar prompt do Flow", onclick: function (ev) {
            (navigator.clipboard ? navigator.clipboard.writeText(c.flow) : Promise.reject()).then(function () { ev.target.textContent = "Copiado ✔ (cole no Flow)"; }, function () { aviso(c.flow); });
          } }));
          if (c.tipo === "video" && p.status !== "publicado") {
            var arq = el("input", { type: "file", accept: "video/*", hidden: "" });
            var rot = el("label", { classe: "botao" }, [c.clipe ? "Clipe enviado ✔ (trocar)" : "Enviar clipe desta cena", arq]);
            arq.addEventListener("change", function () {
              var f = arq.files[0]; if (!f) return;
              rot.firstChild.textContent = "Enviando… 0%";
              var x = new XMLHttpRequest();
              x.open("POST", "/api/mkt/clipe?id=" + encodeURIComponent(p.id) + "&cena=" + n);
              x.setRequestHeader("x-herupu-senha", senha);
              x.upload.onprogress = function (ev) { if (ev.lengthComputable) rot.firstChild.textContent = "Enviando… " + Math.round(ev.loaded / ev.total * 100) + "%"; };
              x.onload = function () { if (x.status === 200) { aviso("✔ Clipe da cena " + (n + 1) + " enviado. Depois de enviar os clipes, toque em ✦ Gerar Reel."); carregar(); } else { var j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* ok */ } aviso(j.erro || (x.status === 413 ? "Vídeo grande demais para o servidor (ajuste do nginx pendente)." : "Erro " + x.status)); rot.firstChild.textContent = "Enviar clipe desta cena"; } };
              x.onerror = function () { aviso("Falha no envio. Tente de novo."); };
              x.send(f);
            });
            itens.push(rot);
          }
          return el("li", {}, itens);
        }))]));
      else if (p.roteiro && p.roteiro.length) card.appendChild(el("details", {}, [el("summary", { texto: p.formato === "reels" ? "Roteiro do Reel" : "Texto dos slides / da arte" }),
        el("ol", {}, p.roteiro.map(function (t) { return el("li", { texto: t }); })),
        p.ideiaImagem ? el("p", { classe: "nota", texto: "Arte/gravação: " + p.ideiaImagem }) : null]));
      card.appendChild(el("div", { classe: "texto", texto: p.legenda || "(sem legenda)" }));
      if (p.collab && p.collab.length) card.appendChild(el("p", { classe: "nota", texto: "Collab: " + p.collab.map(function (u) { return "@" + u; }).join(", ") }));
      var outrasLegendas = Object.keys(p.legendas || {}).filter(function (id) { return p.legendas[id]; });
      if (outrasLegendas.length) card.appendChild(el("details", {}, [el("summary", { texto: "Texto de cada conta (" + (outrasLegendas.length + 1) + ")" })].concat(outrasLegendas.map(function (id) {
        return el("div", {}, [el("strong", { texto: nomesContas([id]) }), el("div", { classe: "texto", texto: p.legendas[id] })]);
      }))));
      Object.keys(p.resultados || {}).forEach(function (chave) {
        var r = p.resultados[chave]; if (!r || typeof r !== "object") return;
        var rede = r.rede || chave.split(":")[0];
        var nome = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" }[rede] || rede;
        var quem = r.conta ? " " + r.conta : "";
        var linha = el("p", { classe: "resultado " + (r.ok ? "ok" : "falha") }, [nome + quem + ": " + (r.ok ? "publicado " + (r.collab ? "com Collab " + r.collab.join(", ") + " " : "") + (r.aviso ? "(" + r.aviso + ") " : "") : "com erro: " + r.erro + " ")]);
        if (r.ok && r.link) linha.appendChild(el("a", { href: r.link, target: "_blank", rel: "noopener", texto: "ver post" }));
        card.appendChild(linha);
      });
      if (p.problemas && p.problemas.length && p.status !== "publicado") card.appendChild(el("p", { classe: "problemas", texto: "Falta: " + p.problemas.join(", ") }));
      if (p.precisaCriacao && p.status !== "publicado") card.appendChild(el("p", { classe: "problemas", texto: "✦ " + p.precisaCriacao }));
      if (p.kit) {
        var dk = el("details", { classe: "mkt-kit-post" }, [el("summary", { texto: "✦ Prompts para criar no Google + legendas" }), desenharItemKit(p.kit, {})]);
        if (p.precisaCriacao && p.status !== "publicado") dk.open = true;
        card.appendChild(dk);
      }
      var acoes = el("div", { classe: "acoes" });
      if (p.aviso && p.status !== "publicado") card.appendChild(el("p", { classe: "problemas", texto: p.aviso }));
      if (p.origem === "piloto") card.querySelector(".topo-card span").appendChild(el("span", { classe: "selo selo-formato", texto: "🤖 piloto" }));
      if (p.videoTiktok && !p.video) card.appendChild(el("details", {}, [el("summary", { texto: "Vídeo para o TikTok" }), el("video", { src: p.videoTiktok.url, controls: "", playsinline: "", preload: "none", style: "width:100%;max-height:420px;border-radius:10px;background:#000" })]));
      if (p.video) card.appendChild(el("video", { src: p.video.url, controls: "", playsinline: "", preload: "metadata", style: "width:100%;max-height:420px;border-radius:10px;margin:8px 0;background:#000" }));
      if (p.status !== "publicado" && p.status !== "publicando") {
        acoes.appendChild(el("button", { classe: "botao principal", type: "button", texto: "✦ Gerar arte", onclick: function (e) { gerarMidia(p, "arte", e.target); } }));
        acoes.appendChild(el("button", { classe: "botao principal", type: "button", texto: "✦ Gerar Reel", onclick: function (e) { gerarMidia(p, "reel", e.target); } }));
        if (!(p.problemas && p.problemas.length)) acoes.appendChild(el("button", { classe: "botao principal", type: "button", texto: "▶ Publicar agora", onclick: function (e) {
          if (confirmarNoBotao(e.target, "Toque de novo para publicar")) publicarAgora(p, e.target);
        } }));
        acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Editar", onclick: function () { editar(p); } }));
        if (!p.kit) acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "✦ Prompts p/ criar no Google", onclick: function (e) {
          var v = ocupado(e.target, "Escrevendo os prompts…");
          api("kit-post", { id: p.id }).then(function () { aviso("✔ Prompts prontos no card (toque em “Prompts para criar no Google”)."); return carregar(); }).catch(function (err) { aviso(err.message); }).then(v);
        } }));
      }
      if (p.status === "aprovado") acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Tirar da agenda", onclick: function (e) { acao(p, "desaprovar", e.target); } }));
      if (p.status === "erro") acoes.appendChild(el("button", { classe: "botao principal", type: "button", texto: "Tentar de novo", onclick: function (e) { publicarAgora(p, e.target); } }));
      acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Duplicar", onclick: function (e) { acao(p, "duplicar", e.target); } }));
      if (p.status !== "publicando") acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Excluir", onclick: function (e) {
        if (confirmarNoBotao(e.target, "Toque de novo para excluir")) acao(p, "excluir", e.target);
      } }));
      card.appendChild(acoes);
      lista.appendChild(card);
    });
  }
  // confirmação no próprio botão: o 1º toque muda o texto, o 2º (em até 8 s) confirma. Sem rolar a tela.
  function confirmarNoBotao(botao, texto) {
    if (botao.dataset.confirmar && Date.now() - Number(botao.dataset.confirmar) < 8000) { botao.textContent = botao.dataset.original; delete botao.dataset.confirmar; return true; }
    botao.dataset.original = botao.textContent;
    botao.dataset.confirmar = String(Date.now()); botao.textContent = texto;
    setTimeout(function () { if (botao.dataset.confirmar) { delete botao.dataset.confirmar; botao.textContent = botao.dataset.original; } }, 8000);
    return false;
  }
  // confirmação sem diálogo do navegador: segundo toque em até 4 s confirma
  var pendente = null;
  function confirmar(texto) {
    if (pendente && pendente.texto === texto && Date.now() - pendente.em < 4000) { pendente = null; return true; }
    pendente = { texto: texto, em: Date.now() };
    aviso(texto + " Toque de novo para confirmar.");
    return false;
  }
  function gerarMidia(p, tipo, botao) {
    var volta = ocupado(botao, tipo === "reel" ? "Montando o Reel (até 2 min)…" : "Criando a arte…");
    api(tipo, { id: p.id }).then(function () { aviso(tipo === "reel" ? "✔ Reel pronto. Assista no card e aprove." : "✔ Arte criada e anexada ao post."); return carregar(); })
      .catch(function (e) { aviso(e.message); }).then(volta);
  }
  function acao(p, nome, botao) {
    var volta = ocupado(botao, "…");
    return api("acao", { id: p.id, acao: nome }).then(function () { aviso(""); return carregar(); })
      .catch(function (e) { aviso(e.message); }).then(volta);
  }
  function publicarAgora(p, botao) {
    var volta = ocupado(botao, "Publicando…");
    return api("acao", { id: p.id, acao: "publicar" }).then(function (r) {
      aviso(r.status === "publicado" ? "Publicado com sucesso." : "Terminou com erro em alguma rede. Veja no card.");
      return carregar().then(function () { abrirAba("posts"); });
    }).catch(function (e) { aviso(e.message); }).then(volta);
  }

  // ------------------------------------------------------------ editor
  function limparEditor() {
    estado.editando = null; estado.midias = []; estado.video = null; estado.quadros = []; estado.duracao = 0; estado.foco = "";
    $("sugestaoIA").hidden = true; $("notaVideo").hidden = true;
    $("tituloEditor").textContent = "NOVO POST";
    $("tema").value = ""; $("legenda").value = ""; $("quando").value = "";
    $("redeInstagram").checked = true; $("redeFacebook").checked = true; $("redeTiktok").checked = true;
    estado.contasPost = null; $("collab").value = ""; desenharContasPost();
    $("ideiaImagem").hidden = true;
    $("formato").value = "imagem"; desenharRoteiro(null);
    contar(); desenharMidias();
  }
  function desenharRoteiro(p) {
    var box = $("roteiroEditor"); box.textContent = "";
    box.hidden = !(p && ((p.roteiro && p.roteiro.length) || p.gancho));
    if (box.hidden) return;
    if (p.gancho) box.appendChild(el("p", { classe: "gancho", texto: "Gancho: " + p.gancho }));
    if (p.roteiro && p.roteiro.length) box.appendChild(el("ol", {}, p.roteiro.map(function (t) { return el("li", { texto: t }); })));
  }
  function editar(p) {
    estado.editando = p.id; estado.midias = p.midias.slice();
    estado.video = p.video ? { arquivo: p.video.arquivo, url: p.video.url } : null; estado.quadros = []; estado.duracao = 0; estado.foco = p.foco || "";
    $("sugestaoIA").hidden = true; $("notaVideo").hidden = true;
    $("tituloEditor").textContent = "EDITAR POST";
    $("tema").value = p.tema || ""; $("legenda").value = p.legenda || "";
    $("quando").value = paraCampoData(p.quando);
    $("redeInstagram").checked = p.redes.indexOf("instagram") >= 0;
    $("redeFacebook").checked = p.redes.indexOf("facebook") >= 0;
    $("redeTiktok").checked = p.redes.indexOf("tiktok") >= 0;
    estado.contasPost = (p.contas || []).slice(); desenharContasPost();
    $("collab").value = (p.collab || []).map(function (u) { return "@" + u; }).join(", ");
    $("formato").value = p.formato || "imagem"; desenharRoteiro(p);
    $("ideiaImagem").hidden = !p.ideiaImagem;
    if (p.ideiaImagem) $("ideiaImagem").textContent = "Ideia de imagem: " + p.ideiaImagem;
    contar(); desenharMidias(); abrirAba("novo");
  }
  function contar() { $("contador").textContent = $("legenda").value.length; }
  $("legenda").addEventListener("input", contar);
  $("btnLimpar").addEventListener("click", limparEditor);

  function dadosDoEditor() {
    var redes = [];
    if ($("redeInstagram").checked) redes.push("instagram");
    if ($("redeFacebook").checked) redes.push("facebook");
    if ($("redeTiktok").checked) redes.push("tiktok");
    return {
      id: estado.editando || undefined, redes: redes, tema: $("tema").value.trim(), legenda: $("legenda").value,
      contas: contasMarcadas(), collab: $("collab").value,
      midias: estado.midias, video: estado.video, foco: estado.foco || undefined, formato: estado.video ? "reels" : $("formato").value, quando: $("quando").value ? new Date($("quando").value).toISOString() : null
    };
  }
  function salvarEditor() {
    var d = dadosDoEditor();
    if (!d.redes.length) return Promise.reject(new Error("Marque pelo menos uma rede."));
    if ((d.redes.indexOf("instagram") >= 0 || d.redes.indexOf("facebook") >= 0) && !d.contas.length) return Promise.reject(new Error("Marque pelo menos uma conta (ou conecte em Ajustes → Contas)."));
    return api("salvar", d).then(function (p) { estado.editando = p.id; return p; });
  }
  $("btnSalvar").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Salvando…");
    salvarEditor().then(function () { aviso("Rascunho salvo."); return carregar(); }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnAprovar").addEventListener("click", function (e) {
    if (!$("quando").value) { aviso("Escolha a data e a hora antes de agendar."); return; }
    if (new Date($("quando").value).getTime() < Date.now() - 60000) { aviso("Essa data já passou. Escolha um horário futuro ou use Publicar agora."); return; }
    var volta = ocupado(e.target, "Agendando…");
    salvarEditor().then(function (p) { return api("acao", { id: p.id, acao: "aprovar" }); })
      .then(function (p) { aviso("Aprovado. Publica sozinho em " + dataBonita(p.quando) + "."); limparEditor(); return carregar().then(function () { abrirAba("posts"); }); })
      .catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnPublicarJa").addEventListener("click", function (e) {
    if (!confirmarNoBotao(e.target, "Toque de novo para publicar")) return;
    var botao = e.target;
    salvarEditor().then(function (p) { limparEditor(); return publicarAgora(p, botao); }).catch(function (err) { aviso(err.message); });
  });
  $("btnGerar").addEventListener("click", function (e) {
    var tema = $("tema").value.trim();
    if (!tema) { aviso("Escreva primeiro sobre o que é o post."); return; }
    var volta = ocupado(e.target, "Escrevendo…");
    api("legenda", { tema: tema, rede: $("redeInstagram").checked ? "instagram" : "facebook" }).then(function (j) {
      $("legenda").value = j.legenda; contar();
      $("ideiaImagem").hidden = !j.ideia_imagem;
      $("ideiaImagem").textContent = j.ideia_imagem ? "Ideia de imagem: " + j.ideia_imagem : "";
      aviso("");
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });

  // ------------------------------------------------------------ imagens (ajusta para o Instagram e envia)
  function desenharMidias(carregando) {
    var box = $("midias"); box.textContent = "";
    estado.midias.forEach(function (m, i) {
      box.appendChild(el("figure", {}, [
        el("img", { src: m.url, alt: "" }),
        el("button", { type: "button", "aria-label": "Remover imagem", texto: "×", onclick: function () { estado.midias.splice(i, 1); desenharMidias(); } })
      ]));
    });
    if (estado.video) box.appendChild(el("figure", { classe: "video" }, [
      el("video", { src: estado.video.url, muted: "", playsinline: "", preload: "metadata", controls: "" }),
      el("button", { type: "button", "aria-label": "Remover vídeo", texto: "×", onclick: function () { estado.video = null; estado.quadros = []; estado.duracao = 0; if ($("formato").value === "reels") $("formato").value = estado.midias.length > 1 ? "carrossel" : "imagem"; desenharMidias(); } })
    ]));
    for (var k = 0; k < (carregando || 0); k++) box.appendChild(el("figure", { classe: "carregando", texto: "enviando…" }));
  }
  function prepararImagem(arquivo) {
    return new Promise(function (ok, falha) {
      var url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight, razao = w / h;
        // Instagram aceita de 4:5 (0,8) até 1,91:1. Fora disso, completa as bordas com fundo escuro.
        var cw = w, ch = h;
        if (razao < 0.8) cw = Math.round(h * 0.8);
        if (razao > 1.91) ch = Math.round(w / 1.91);
        var escala = Math.min(1, 1440 / Math.max(cw, ch));
        var tela = document.createElement("canvas");
        tela.width = Math.round(cw * escala); tela.height = Math.round(ch * escala);
        var cx = tela.getContext("2d");
        cx.fillStyle = "#07070b"; cx.fillRect(0, 0, tela.width, tela.height);
        var dw = w * escala, dh = h * escala;
        cx.drawImage(img, (tela.width - dw) / 2, (tela.height - dh) / 2, dw, dh);
        var qualidade = 0.9;
        (function tentar() {
          var dados = tela.toDataURL("image/jpeg", qualidade).split(",")[1];
          if (dados.length > 900000 && qualidade > 0.5) { qualidade -= 0.1; return tentar(); }
          ok(dados);
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("Não consegui abrir essa imagem.")); };
      img.src = url;
    });
  }
  $("arquivos").addEventListener("change", function (e) {
    var arquivos = Array.prototype.slice.call(e.target.files || [], 0, 10 - estado.midias.length);
    e.target.value = "";
    if (!arquivos.length) return;
    var faltam = arquivos.length;
    desenharMidias(faltam);
    arquivos.reduce(function (p, arq) {
      return p.then(function () {
        return prepararImagem(arq).then(function (b64) { return api("midia", { base64: b64, tipo: "image/jpeg" }); })
          .then(function (m) { estado.midias.push(m); faltam--; desenharMidias(faltam); })
          .catch(function (err) { faltam--; desenharMidias(faltam); aviso(err.message); });
      });
    }, Promise.resolve()).then(function () {
      if (estado.midias.length > 1 && !estado.video) $("formato").value = "carrossel";
      if (estado.midias.length && !$("legenda").value.trim()) analisar($("btnAnalisar"));
    });
  });

  // ------------------------------------------------------------ vídeo próprio (Reel / TikTok), com o som original
  $("arquivoVideo").addEventListener("change", function (e) {
    var f = (e.target.files || [])[0]; e.target.value = "";
    if (!f) return;
    var nota = $("notaVideo"); nota.hidden = false; nota.textContent = "Enviando o vídeo…";
    desenharMidias(1);
    var x = new XMLHttpRequest();
    x.open("POST", "/api/mkt/video-post");
    x.setRequestHeader("x-herupu-senha", senha);
    x.upload.onprogress = function (ev) { if (ev.lengthComputable) nota.textContent = "Enviando o vídeo: " + Math.round(ev.loaded / ev.total * 100) + "%" + (ev.loaded === ev.total ? " · ajustando para 9:16 (pode levar 1 min)…" : ""); };
    x.onload = function () {
      var j = {}; try { j = JSON.parse(x.responseText); } catch (er) { /* ok */ }
      if (x.status !== 200) { desenharMidias(); nota.textContent = ""; nota.hidden = true; aviso(j.erro || (x.status === 413 ? "Vídeo grande demais para o servidor (falta o ajuste do nginx)." : "Erro " + x.status)); return; }
      estado.video = j.video; estado.quadros = j.quadros || []; estado.duracao = j.duracao || 0;
      $("formato").value = "reels";
      $("redeInstagram").checked = true; $("redeFacebook").checked = true; $("redeTiktok").checked = true;
      nota.textContent = "Vídeo pronto" + (j.duracao ? " (" + j.duracao + " s)" : "") + ". Vai como Reel no Instagram e Facebook e como vídeo no TikTok.";
      desenharMidias();
      if (!$("legenda").value.trim() || confirm("Quer que a IA reescreva a legenda olhando esse vídeo?")) analisar($("btnAnalisar"));
    };
    x.onerror = function () { desenharMidias(); nota.hidden = true; aviso("Falha no envio do vídeo. Confira a internet e tente de novo."); };
    x.send(f);
  });

  // ------------------------------------------------------------ IA olha a mídia e entrega o post pronto
  var NOMES_FOCO = { tecnicos: "Captação de técnicos", clientes: "Captação de clientes", solar: "Energia solar", seguranca: "Segurança eletrônica", programacao: "Programação de sistemas", sistemas: "HERUPU Sistemas" };
  function analisar(botao) {
    if (!estado.midias.length && !estado.quadros.length) { aviso(estado.video ? "Esse vídeo foi salvo antes: anexe de novo para a IA olhar." : "Anexe uma imagem ou um vídeo primeiro."); return; }
    var volta = ocupado(botao, "A IA está olhando a mídia…");
    var box = $("sugestaoIA"); box.hidden = false; box.textContent = "Olhando a mídia e escrevendo a legenda…";
    api("analisar", { midias: estado.video ? [] : estado.midias, quadros: estado.video ? estado.quadros : [], duracao: estado.video ? estado.duracao : 0, tema: $("tema").value.trim() })
      .then(function (j) {
        $("legenda").value = j.legenda; contar();
        if (j.tema) $("tema").value = j.tema;
        estado.foco = j.foco || estado.foco;
        $("formato").value = estado.video ? "reels" : j.formato;
        $("redeInstagram").checked = true; $("redeFacebook").checked = true; $("redeTiktok").checked = true;
        box.textContent = "";
        [["O que a IA viu", j.o_que_vi], ["Segmento", NOMES_FOCO[j.foco] || j.foco], ["Hashtags (alcance nacional)", (j.hashtags || []).join(" ")],
         ["Melhor horário", j.horario ? j.horario + " (Brasília)" : ""], ["Dica", j.dica]].forEach(function (l) {
          if (!l[1]) return;
          box.appendChild(el("b", { texto: l[0] })); box.appendChild(el("span", { texto: l[1] }));
        });
        if (j.horario && !$("quando").value) {
          var h = j.horario.split(":"), d = new Date(); d.setHours(Number(h[0]), Number(h[1]), 0, 0);
          if (d.getTime() < Date.now() + 15 * 60000) d.setDate(d.getDate() + 1);
          $("quando").value = paraCampoData(d.toISOString());
        }
        aviso("Legenda pronta. Confira e toque em Publicar agora, Aprovar e agendar ou Colocar no piloto.");
      }).catch(function (err) { box.hidden = true; aviso(err.message); }).then(volta);
  }
  $("btnAnalisar").addEventListener("click", function (e) { analisar(e.target); });
  $("btnPiloto").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Encaixando no piloto…");
    salvarEditor().then(function (p) { return api("piloto/encaixar", { id: p.id }); })
      .then(function (p) { aviso("No piloto: publica sozinho em " + dataBonita(p.quando) + "."); limparEditor(); return carregar().then(function () { abrirAba("posts"); }); })
      .catch(function (err) { aviso(err.message); }).then(volta);
  });

  // ------------------------------------------------------------ comentários
  $("btnComentarios").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Buscando…");
    var lista = $("listaComentarios"); lista.textContent = "";
    api("comentarios").then(function (j) {
      if (!j.comentarios.length) { lista.appendChild(el("p", { classe: "mkt-vazio", texto: "Nenhum comentário esperando resposta." })); return; }
      j.comentarios.forEach(function (c) {
        var caixa = el("textarea", { rows: "3", placeholder: "Sua resposta" });
        var card = el("article", { classe: "mkt-card" }, [
          el("div", {}, [el("span", { classe: "autor", texto: "@" + c.usuario }), " · " + dataBonita(c.quando) + " · em " + c.conta]),
          el("div", { classe: "texto", texto: c.texto }),
          el("div", { classe: "contexto", texto: "No post: " + (c.post || "") }),
          caixa
        ]);
        var acoes = el("div", { classe: "acoes" }, [
          el("button", { classe: "botao", type: "button", texto: "✦ Sugerir resposta", onclick: function (ev) {
            var v = ocupado(ev.target, "Pensando…");
            api("sugerir", { texto: c.texto, post: c.post }).then(function (s) { caixa.value = s.resposta || ""; if (!s.resposta) aviso("A IA achou que é spam ou não precisa de resposta."); })
              .catch(function (err) { aviso(err.message); }).then(v);
          } }),
          el("button", { classe: "botao principal", type: "button", texto: "Responder", onclick: function (ev) {
            if (!caixa.value.trim()) { aviso("Escreva ou gere a resposta primeiro."); return; }
            var v = ocupado(ev.target, "Enviando…");
            api("responder", { conta: c.contaId, id: c.id, texto: caixa.value }).then(function () { card.remove(); aviso("Resposta enviada para @" + c.usuario + "."); })
              .catch(function (err) { aviso(err.message); v(); });
          } }),
          el("button", { classe: "botao", type: "button", texto: "Ignorar", onclick: function () { api("ignorar", { id: c.id }).then(function () { card.remove(); }); } })
        ]);
        if (c.link) acoes.appendChild(el("a", { classe: "botao", href: c.link, target: "_blank", rel: "noopener", texto: "Abrir post" }));
        card.appendChild(acoes);
        lista.appendChild(card);
      });
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });

  // ------------------------------------------------------------ relatório
  $("btnRelatorio").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Calculando…");
    var lista = $("listaRelatorio"); lista.textContent = ""; $("resumoConta").textContent = "";
    api("relatorio", { conta: $("relConta").value }).then(function (j) {
      var soma = { alcance: 0, curtidas: 0, comentarios: 0 };
      var semana = Date.now() - 7 * 864e5;
      j.midias.forEach(function (m) {
        if (Date.parse(m.timestamp) >= semana) { soma.alcance += m.alcance || 0; soma.curtidas += m.like_count || 0; soma.comentarios += m.comments_count || 0; }
      });
      $("resumoConta").appendChild(el("p", { classe: "nota", texto: "@" + j.conta.username + " · " + (j.conta.followers_count || 0) + " seguidores · " + (j.conta.media_count || 0) + " posts" }));
      $("resumoConta").appendChild(el("div", { classe: "mkt-metricas" }, [
        el("div", {}, [el("strong", { texto: j.avisoMetricas ? "–" : String(soma.alcance) }), "alcance 7 dias"]),
        el("div", {}, [el("strong", { texto: String(soma.curtidas) }), "curtidas"]),
        el("div", {}, [el("strong", { texto: String(soma.comentarios) }), "comentários"]),
        el("div", {}, [el("strong", { texto: String(j.midias.filter(function (m) { return Date.parse(m.timestamp) >= semana; }).length) }), "posts"])
      ]));
      if (j.avisoMetricas) $("resumoConta").appendChild(el("p", { classe: "problemas", texto: j.avisoMetricas }));
      j.midias.forEach(function (m) {
        var card = el("article", { classe: "mkt-card" }, [
          el("div", { classe: "topo-card" }, [el("span", { classe: "quando", texto: dataBonita(m.timestamp) + " · " + (m.media_type || "").toLowerCase() }),
            el("a", { href: m.permalink, target: "_blank", rel: "noopener", texto: "abrir" })]),
          el("div", { classe: "texto", texto: m.caption || "" }),
          el("div", { classe: "mkt-metricas" }, [
            el("div", {}, [el("strong", { texto: m.visualizacoes != null ? String(m.visualizacoes) : m.alcance == null ? "–" : String(m.alcance) }), m.visualizacoes != null ? "views" : "alcance"]),
            el("div", {}, [el("strong", { texto: String(m.like_count || 0) }), "curtidas"]),
            el("div", {}, [el("strong", { texto: String(m.comments_count || 0) }), "coment."]),
            el("div", {}, [el("strong", { texto: m.salvos == null ? "–" : String(m.salvos) }), "salvos"])
          ])
        ]);
        lista.appendChild(card);
      });
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });

  // ------------------------------------------------------------ ajustes
  $("btnSalvarCfg").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Salvando…");
    api("config", { contexto: $("cfgContexto").value, kit: $("cfgKit").value, autoResponder: $("cfgAuto").checked, pexels: $("cfgPexels").value, pixabay: $("cfgPixabay").value })
      .then(function () { $("cfgPexels").value = ""; $("cfgPixabay").value = ""; aviso("Ajustes salvos."); return carregar(); }).catch(function (err) { aviso(err.message); }).then(volta);
  });

  // ------------------------------------------------------------ estratégia
  function lista(titulo, itens) {
    if (!itens || !itens.length) return null;
    return el("div", {}, [el("h3", { texto: titulo }), el("ul", {}, itens.map(function (t) { return el("li", { texto: t }); }))]);
  }
  $("btnDiagnostico").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Analisando os números…");
    var out = $("saidaDiagnostico"); out.textContent = "";
    api("diagnostico", {}).then(function (d) {
      out.appendChild(el("div", { classe: "mkt-diag" }, [el("p", { texto: d.resumo }), lista("O QUE ESTÁ TRAVANDO", d.problemas), lista("FAZER NOS PRÓXIMOS 7 DIAS", d.acoes), lista("METAS PARA 30 DIAS", d.metas)]));
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnPlano").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Criando o plano (pode levar 1 minuto)…");
    api("plano", { foco: $("planoFoco").value, quantidade: Number($("planoQtd").value) }).then(function (j) {
      aviso("✔ " + j.posts.length + " rascunhos criados com roteiro. Revise em Posts → Rascunhos, coloque a arte/vídeo e aprove.");
      return carregar().then(function () {
        estado.filtro = "rascunho";
        document.querySelectorAll("#filtros button").forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.filtro === "rascunho" ? "true" : "false"); });
        desenharPosts(); abrirAba("posts");
      });
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  function carregarLinks() {
    return api("links").then(function (j) {
      var box = $("listaLinks"); box.textContent = "";
      var cods = Object.keys(j.links || {});
      if (!cods.length) { box.appendChild(el("p", { classe: "nota", texto: "Nenhum link ainda. Crie um para a bio do Instagram (ex.: bio-tecnicos)." })); return; }
      cods.forEach(function (c) {
        var l = j.links[c], url = j.base + c;
        var hoje = Object.keys(l.dias || {}).sort().slice(-1)[0];
        box.appendChild(el("div", { classe: "mkt-link" }, [
          el("div", {}, [el("div", { texto: l.nome }), el("code", { texto: url })]),
          el("div", { style: "text-align:right" }, [el("strong", { texto: String(l.total || 0) }), el("div", { classe: "nota", texto: "cliques" + (hoje ? " · último dia " + hoje.split("-").reverse().slice(0, 2).join("/") + ": " + l.dias[hoje] : "") }),
            el("button", { classe: "botao", type: "button", texto: "Copiar", onclick: function (ev) {
              (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { ev.target.textContent = "Copiado"; }, function () { aviso(url); });
            } })])
        ]));
      });
    }).catch(function (err) { aviso(err.message); });
  }
  $("btnLink").addEventListener("click", function (e) {
    var nome = $("linkNome").value.trim();
    if (!nome) { aviso("Dê um nome ao link (ex.: bio-tecnicos)."); return; }
    var op = $("linkDestino").selectedOptions[0];
    var volta = ocupado(e.target, "Criando…");
    api("link", { nome: nome, destino: op.value, foco: op.dataset.foco }).then(function (j) { $("linkNome").value = ""; aviso("Link criado: /r/" + j.codigo); return carregarLinks(); })
      .catch(function (err) { aviso(err.message); }).then(volta);
  });
  document.querySelector('[data-aba="estrategia"]').addEventListener("click", carregarLinks);

  $("btnConectarMeta").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Abrindo a Meta…");
    api("meta/iniciar", { modo: "adicionar" }).then(function (j) { (window.HerupuIrPara || function (u) { location.href = u; })(j.url); if (window.HerupuIrPara) volta(); }).catch(function (err) { aviso(err.message); volta(); });
  });
  $("btnSegredo").addEventListener("click", function (e) {
    var v = $("segredoMeta").value.trim();
    if (!v) { aviso("Cole a Chave Secreta primeiro."); return; }
    var volta = ocupado(e.target, "Conferindo com a Meta…");
    api("meta/segredo", { segredo: v }).then(function () {
      $("segredoMeta").value = ""; $("blocoSegredo").open = false;
      aviso("✔ Chave Secreta conferida e salva. Agora toque em + ADICIONAR CONTA."); return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnTrocarSenha").addEventListener("click", function (e) {
    var nova = $("senhaNova").value;
    if (nova.length < 6) { aviso("A senha nova precisa ter pelo menos 6 caracteres."); return; }
    var volta = ocupado(e.target, "Trocando…");
    api("senha", { nova: nova }).then(function () {
      senha = nova; try { localStorage.setItem(CHAVE_SENHA, nova); } catch (e2) { /* ok */ }
      $("senhaNova").value = ""; aviso("Senha trocada. Use a nova senha nos outros aparelhos.");
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });


  // ------------------------------------------------------------ ver arte em tela cheia (zoom de pinça no celular)
  function verArtes(midias, inicio) {
    var fundo = el("div", { style: "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.95);overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y pinch-zoom;padding:56px 0 24px" });
    var fechar = function () { fundo.remove(); document.body.style.overflow = ""; };
    var btn = el("button", { type: "button", "aria-label": "Fechar", texto: "✕ Fechar", style: "position:fixed;top:10px;right:10px;z-index:10000;padding:8px 14px;border-radius:999px;border:0;background:#22c55e;color:#0b1020;font-weight:800;font-size:16px", onclick: fechar });
    fundo.appendChild(btn);
    midias.forEach(function (m, i) {
      if (midias.length > 1) fundo.appendChild(el("p", { texto: "Arte " + (i + 1) + " de " + midias.length, style: "color:#94a3b8;text-align:center;margin:14px 0 6px;font-size:14px" }));
      var img = el("img", { src: m.url, alt: "Arte " + (i + 1), style: "display:block;width:100%;max-width:1080px;margin:0 auto;height:auto" });
      // toque duplo: alterna 100% / 200% para ler texto pequeno
      img.addEventListener("dblclick", function () { var g = img.style.width === "200%"; img.style.width = g ? "100%" : "200%"; img.style.maxWidth = g ? "1080px" : "none"; });
      fundo.appendChild(img);
      if (i === inicio) setTimeout(function () { img.scrollIntoView(); }, 50);
    });
    fundo.appendChild(el("a", { href: midias[inicio].url, target: "_blank", rel: "noopener", texto: "Abrir a imagem original (para baixar ou dar zoom)", style: "display:block;text-align:center;color:#60a5fa;margin:18px" }));
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { fechar(); document.removeEventListener("keydown", esc); } });
    document.body.style.overflow = "hidden";
    document.body.appendChild(fundo);
  }

  // ------------------------------------------------------------ piloto automático
  var SEGMENTOS = { tecnicos: "Captar técnicos", clientes: "Captar clientes", solar: "Energia solar", seguranca: "Segurança eletrônica", programacao: "Programação de sistemas" };
  var NOMES_FOCO = Object.assign({ rodizio: "Rodízio dos segmentos" }, SEGMENTOS, { sistemas: "HERUPU SISTEMAS", misto: "Marca em geral" });
  var NOMES_FORMATO = { ambos: "Arte + Reel", reels: "Só Reel", imagem: "Só arte", carrossel: "Carrossel" };
  function selecao(opcoes, valor) {
    var s = el("select");
    Object.keys(opcoes).forEach(function (k) { var o = el("option", { value: k, texto: opcoes[k] }); if (k === valor) o.selected = true; s.appendChild(o); });
    return s;
  }
  function linhaHorario(h) {
    var hora = el("input", { type: "time", value: h.hora || "12:00" });
    var linha = el("div", { classe: "mkt-horario", style: "display:grid;grid-template-columns:90px 1fr 1fr 36px;gap:6px;margin:6px 0;align-items:center" }, [
      hora, selecao(NOMES_FORMATO, h.formato || "ambos"), selecao(NOMES_FOCO, h.foco || "rodizio"),
      el("button", { type: "button", classe: "botao", "aria-label": "Tirar horário", texto: "×", onclick: function () { linha.remove(); } })
    ]);
    return linha;
  }
  function desenharPiloto() {
    var pl = estado.piloto; if (!pl) return;
    var c = pl.config;
    $("pilotoLigado").checked = !!c.ligado;
    $("pilotoAprovacao").value = c.aprovacao;
    $("pilotoIG").checked = c.redes.indexOf("instagram") >= 0;
    $("pilotoFB").checked = c.redes.indexOf("facebook") >= 0;
    $("pilotoTT").checked = c.redes.indexOf("tiktok") >= 0;
    $("pilotoTTArtes").checked = c.tiktokArtes !== false;
    $("pilotoTTNota").textContent = "O TikTok aceita até " + (c.tiktokPorDia || 15) + " vídeos por dia pela API; o que passar disso fica com erro e sai no \"Tentar de novo\".";
    var box = $("pilotoHorarios");
    if (!box.dataset.mexido) { box.textContent = ""; c.horarios.forEach(function (h) { box.appendChild(linhaHorario(h)); }); }
    var rbox = $("pilotoRodizio");
    if (!rbox.dataset.mexido) {
      rbox.textContent = "";
      Object.keys(SEGMENTOS).forEach(function (k) {
        var cb = el("input", { type: "checkbox", value: k }); cb.checked = (c.rodizio || []).indexOf(k) >= 0;
        rbox.appendChild(el("label", { classe: "linha-check" }, [cb, " " + SEGMENTOS[k]]));
      });
    }
    desenharRotas(pl);
    var porDia = c.horarios.reduce(function (t, h) { return t + (h.formato === "ambos" ? 2 : 1); }, 0);
    var st = $("pilotoStatus"); st.textContent = "";
    st.appendChild(el("span", { classe: c.ligado ? "ok" : "falta", texto: c.ligado ? "● Ligado: " + porDia + " posts por dia em " + c.horarios.length + " horários" : "○ Desligado" }));
    if (pl.ocupado) st.appendChild(el("span", { texto: "  · montando um post agora…" }));
    else if (c.ligado && pl.vagas) st.appendChild(el("span", { texto: "  · " + pl.vagas + " na fila para montar (um a cada 10 min)" }));
    var fila = $("pilotoFila"); fila.textContent = "";
    if (!pl.fila.length) fila.appendChild(el("p", { classe: "nota", texto: c.ligado ? "Nada na fila ainda. O primeiro post fica pronto em poucos minutos." : "Ligue o piloto e salve." }));
    pl.fila.forEach(function (p) {
      fila.appendChild(el("div", { classe: "mkt-link" }, [
        el("div", {}, [el("div", { texto: dataBonita(p.quando) + " · " + ({ reels: "Reel", imagem: "Arte", carrossel: "Carrossel" }[p.formato] || p.formato) + " · " + (NOMES_FOCO[p.foco] || p.foco || "") + ((p.contas || []).length ? " · " + p.contas.join(" + ") : "") + (p.pessoal ? " (pessoal)" : "") }), el("div", { classe: "nota", texto: p.gancho || "" }),
          p.aviso ? el("div", { classe: "problemas", texto: p.aviso }) : null]),
        el("span", { classe: "selo selo-" + p.status, texto: NOMES_STATUS[p.status] || p.status })
      ]));
    });
    var log = $("pilotoLog"); log.textContent = "";
    pl.log.forEach(function (l) { log.appendChild(el("li", { texto: dataBonita(l.em) + ": " + l.texto })); });
  }
  // onde cada segmento publica (contas da empresa + TikTok ligado/desligado) e a conta pessoal
  function desenharRotas(pl) {
    var c = pl.config, box = $("pilotoRotas");
    if (!box.dataset.mexido) {
      box.textContent = "";
      var empresas = estado.contas.filter(function (x) { return x.tipo !== "pessoal"; });
      Object.keys(SEGMENTOS).forEach(function (f) {
        var rota = (c.rotas || {})[f] || { contas: [], tiktok: true };
        var marcados = rota.contas || [];
        var opcoes = empresas.map(function (x) { return { valor: x.instagram ? "@" + x.instagram : x.id, nome: x.apelido + (x.instagram ? " (@" + x.instagram + ")" : ""), marcado: marcados.indexOf(x.id) >= 0 || marcados.indexOf("@" + x.instagram) >= 0 }; });
        // "@usuario" pedido que ainda não está conectado continua marcado (vai na padrão até conectar)
        marcados.filter(function (r) { return r.charAt(0) === "@" && !empresas.some(function (x) { return "@" + x.instagram === r; }); })
          .forEach(function (r) { opcoes.push({ valor: r, nome: r + " (ainda não conectada → vai na padrão)", marcado: true }); });
        var linha = el("div", { classe: "mkt-rota", "data-foco": f }, [el("strong", { texto: SEGMENTOS[f] }), el("span", { classe: "nota", texto: " · Publicar em:" })]);
        var grupo = el("div", { classe: "mkt-redes" });
        opcoes.forEach(function (o) {
          var cb = el("input", { type: "checkbox", value: o.valor, "data-tipo": "conta" }); cb.checked = o.marcado;
          grupo.appendChild(el("label", { classe: "linha-check" }, [cb, " " + o.nome]));
        });
        var tt = el("input", { type: "checkbox", "data-tipo": "tiktok" }); tt.checked = rota.tiktok !== false;
        grupo.appendChild(el("label", { classe: "linha-check" }, [tt, " TikTok"]));
        linha.appendChild(grupo);
        var r = (pl.rotas || {})[f];
        if (r && r.aviso) linha.appendChild(el("p", { classe: "problemas", texto: "⚠ " + r.aviso }));
        box.appendChild(linha);
      });
    }
    var ps = c.pessoal || {}, cp = pl.contaPessoal;
    $("pilotoPessoalNota").textContent = (cp ? "Conta: " + cp.apelido + " (@" + cp.instagram + "). " : "Nenhuma conta pessoal conectada ainda (Ajustes → Contas). ") +
      "Desligada por padrão. Quando ligada: no máximo 1 post por dia, tom de fundador em primeira pessoa (\"eu criei\", bastidor) e sempre com convite de Collab para a conta da empresa do segmento.";
    var pbox = $("pilotoPessoal");
    if (!pbox.dataset.mexido) {
      $("pessoalLigado").checked = !!ps.ligado; $("pessoalLigado").disabled = !cp;
      $("pessoalHora").value = ps.hora || "20:00"; $("pessoalFormato").value = ps.formato || "reels"; $("pessoalTiktok").checked = !!ps.tiktok;
      var sb = $("pessoalSegmentos"); sb.textContent = "";
      Object.keys(SEGMENTOS).forEach(function (k) {
        var cb = el("input", { type: "checkbox", value: k }); cb.checked = (ps.segmentos || []).indexOf(k) >= 0;
        sb.appendChild(el("label", { classe: "linha-check" }, [cb, " " + SEGMENTOS[k]]));
      });
    }
  }
  $("pilotoRotas").addEventListener("change", function () { $("pilotoRotas").dataset.mexido = "1"; });
  $("pilotoPessoal").addEventListener("change", function () { $("pilotoPessoal").dataset.mexido = "1"; });
  $("pilotoRodizio").addEventListener("change", function () { $("pilotoRodizio").dataset.mexido = "1"; });
  $("pilotoHorarios").addEventListener("input", function () { $("pilotoHorarios").dataset.mexido = "1"; });
  $("pilotoHorarios").addEventListener("change", function () { $("pilotoHorarios").dataset.mexido = "1"; });
  $("btnMaisHorario").addEventListener("click", function () {
    $("pilotoHorarios").dataset.mexido = "1";
    $("pilotoHorarios").appendChild(linhaHorario({ hora: "16:00", formato: "ambos", foco: "rodizio" }));
  });
  $("btnSalvarPiloto").addEventListener("click", function (e) {
    var redes = [];
    if ($("pilotoIG").checked) redes.push("instagram");
    if ($("pilotoFB").checked) redes.push("facebook");
    if ($("pilotoTT").checked) redes.push("tiktok");
    var horarios = Array.prototype.map.call($("pilotoHorarios").children, function (l) {
      var c = l.querySelectorAll("input,select");
      return { hora: c[0].value, formato: c[1].value, foco: c[2].value };
    });
    var rodizio = Array.prototype.filter.call($("pilotoRodizio").querySelectorAll("input"), function (x) { return x.checked; }).map(function (x) { return x.value; });
    var rotas = {};
    Array.prototype.forEach.call($("pilotoRotas").querySelectorAll(".mkt-rota"), function (l) {
      rotas[l.dataset.foco] = {
        contas: Array.prototype.filter.call(l.querySelectorAll('input[data-tipo="conta"]'), function (x) { return x.checked; }).map(function (x) { return x.value; }),
        tiktok: l.querySelector('input[data-tipo="tiktok"]').checked
      };
    });
    var pessoal = { ligado: $("pessoalLigado").checked, tiktok: $("pessoalTiktok").checked, hora: $("pessoalHora").value, formato: $("pessoalFormato").value,
      conta: estado.piloto && estado.piloto.contaPessoal ? estado.piloto.contaPessoal.id : "",
      segmentos: Array.prototype.filter.call($("pessoalSegmentos").querySelectorAll("input"), function (x) { return x.checked; }).map(function (x) { return x.value; }) };
    var corpo = { tiktokArtes: $("pilotoTTArtes").checked, ligado: $("pilotoLigado").checked, aprovacao: $("pilotoAprovacao").value, redes: redes, horarios: horarios, rodizio: rodizio, pessoal: pessoal };
    if (Object.keys(rotas).length) corpo.rotas = rotas;
    var volta = ocupado(e.target, "Salvando…");
    api("piloto", corpo).then(function (pl) {
      delete $("pilotoHorarios").dataset.mexido; delete $("pilotoRodizio").dataset.mexido; delete $("pilotoRotas").dataset.mexido; delete $("pilotoPessoal").dataset.mexido;
      estado.piloto = pl; desenharPiloto();
      aviso(pl.config.ligado ? "✔ Piloto ligado. Ele monta os posts de hoje e amanhã sozinho, um a cada 10 minutos." : "Piloto salvo (desligado).");
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnPilotoAgora").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Criando roteiro e mídia (até 3 min)…");
    api("piloto/agora", {}).then(function (j) {
      aviso(j.post ? "✔ Post criado para " + dataBonita(j.post.quando) + (j.post.status === "aprovado" ? " e já agendado." : ". Ele espera sua aprovação em Posts.") : j.msg);
      return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  document.querySelector('[data-aba="piloto"]').addEventListener("click", function () { carregar().catch(function () { /* ok */ }); });

  // ------------------------------------------------------------ modelos
  function desenharModelos() {
    var box = $("listaModelos"); box.textContent = "";
    var img = 0, vid = 0, prontas = 0;
    (estado.modelos || []).forEach(function (m) {
      if (m.tipo === "video") vid++; else if (m.pronta) prontas++; else img++;
      box.appendChild(el("figure", { title: m.nome + " · " + (SEGMENTOS[m.foco] || "qualquer segmento") + " · usado " + (m.usos || 0) + "x" }, [
        m.foco && m.foco !== "todos" ? el("span", { style: "position:absolute;left:3px;bottom:3px;font-size:10px;background:rgba(0,0,0,.75);color:#fff;padding:1px 5px;border-radius:6px", texto: (SEGMENTOS[m.foco] || "").split(" ")[0] }) : null,
        m.driveId ? el("span", { style: "position:absolute;right:3px;bottom:3px;font-size:10px;background:#1a73e8;color:#fff;padding:1px 5px;border-radius:6px", texto: "Drive" }) : null,
        m.pronta ? el("span", { style: "position:absolute;left:3px;top:3px;font-size:10px;background:#22c55e;color:#0b1020;padding:1px 5px;border-radius:6px;font-weight:700", texto: "pronta" }) : null,
        m.tipo === "video" ? el("video", { src: m.url, muted: "", playsinline: "", preload: "metadata", controls: "" }) : el("img", { src: m.url, alt: "", loading: "lazy", style: "cursor:zoom-in", onclick: function () { verArtes([m], 0); } }),
        el("button", { type: "button", "aria-label": "Tirar modelo", texto: "×", onclick: function (ev) {
          if (!confirmarNoBotao(ev.target, "?")) return;
          api("modelo-excluir", { arquivo: m.arquivo }).then(carregar).catch(function (err) { aviso(err.message); });
        } })
      ]));
    });
    $("notaModelos").textContent = img + " fundos, " + prontas + " artes prontas e " + vid + " vídeos. " + (img + vid ? "" : "Sem modelos, o piloto usa as artes da HERUPU e os vídeos do Pexels.");
  }
  $("modeloImagens").addEventListener("change", function (e) {
    var arqs = Array.prototype.slice.call(e.target.files || [], 0, 30); e.target.value = "";
    var n = 0;
    arqs.reduce(function (p, a) {
      return p.then(function () {
        $("notaModelos").textContent = "Enviando imagem " + (++n) + " de " + arqs.length + "…";
        return prepararModelo(a).then(function (b64) { return api("modelo", { base64: b64, tipo: "image/jpeg", nome: a.name, foco: $("modeloFoco").value, pronta: $("modeloPronta").checked }); }).catch(function (err) { aviso(err.message); });
      });
    }, Promise.resolve()).then(carregar);
  });
  // modelo de imagem: só reduz e converte para JPG (o enquadramento é feito no servidor)
  function prepararModelo(arquivo) {
    return new Promise(function (ok, falha) {
      var url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var esc = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
        var t = document.createElement("canvas"); t.width = Math.round(img.naturalWidth * esc); t.height = Math.round(img.naturalHeight * esc);
        t.getContext("2d").drawImage(img, 0, 0, t.width, t.height);
        ok(t.toDataURL("image/jpeg", 0.88).split(",")[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("Não consegui abrir " + arquivo.name)); };
      img.src = url;
    });
  }
  $("modeloVideos").addEventListener("change", function (e) {
    var arqs = Array.prototype.slice.call(e.target.files || [], 0, 10); e.target.value = "";
    var n = 0;
    arqs.reduce(function (p, f) {
      return p.then(function () {
        n++;
        return new Promise(function (ok) {
          var x = new XMLHttpRequest();
          x.open("POST", "/api/mkt/modelo-video?nome=" + encodeURIComponent(f.name) + "&foco=" + encodeURIComponent($("modeloFoco").value));
          x.setRequestHeader("x-herupu-senha", senha);
          x.upload.onprogress = function (ev) { if (ev.lengthComputable) $("notaModelos").textContent = "Vídeo " + n + " de " + arqs.length + ": enviando " + Math.round(ev.loaded / ev.total * 100) + "%" + (ev.loaded === ev.total ? " · ajustando para 9:16…" : ""); };
          x.onload = function () {
            if (x.status !== 200) { var j = {}; try { j = JSON.parse(x.responseText); } catch (er) { /* ok */ } aviso(j.erro || (x.status === 413 ? "Vídeo grande demais para o servidor (falta o ajuste do nginx)." : "Erro " + x.status)); }
            ok();
          };
          x.onerror = function () { aviso("Falha no envio de " + f.name + "."); ok(); };
          x.send(f);
        });
      });
    }, Promise.resolve()).then(carregar);
  });

  // ------------------------------------------------------------ TikTok
  function desenharTiktok(t) {
    $("redirTiktok").textContent = t.redirect || "";
    $("statusTiktok").textContent = t.conectado
      ? "Conectado" + (t.usuario ? " como " + t.usuario : "") + " desde " + dataBonita(t.em) + "." + (t.privado ? " Os vídeos saem PRIVADOS até o app do TikTok passar na auditoria." : "")
      : (t.chaves ? "Chaves salvas (" + (t.origemChave === "painel" ? "coladas aqui" : "do servidor") + ", começa com " + t.chaveInicio + "…). Toque em Conectar TikTok." : "Primeiro cole as chaves do app do TikTok (abaixo).");
    $("btnConectarTiktok").hidden = !t.chaves || t.conectado;
    $("blocoTiktok").querySelector("summary").textContent = t.chaves ? "Trocar chaves do app do TikTok (ex.: chaves do Sandbox)" : "Chaves do app do TikTok";
    $("btnDesconectarTiktok").hidden = !t.conectado;
    if (!t.chaves) $("blocoTiktok").open = true;
  }
  $("btnChavesTiktok").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Salvando…");
    api("tiktok/chaves", { chave: $("ttChave").value, segredo: $("ttSegredo").value }).then(function () {
      $("ttChave").value = ""; $("ttSegredo").value = ""; $("blocoTiktok").open = false;
      aviso("✔ Chaves salvas. Agora toque em CONECTAR TIKTOK."); return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnConectarTiktok").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Abrindo o TikTok…");
    api("tiktok/iniciar", {}).then(function (j) { (window.HerupuIrPara || function (u) { location.href = u; })(j.url); if (window.HerupuIrPara) volta(); }).catch(function (err) { aviso(err.message); volta(); });
  });
  $("btnDesconectarTiktok").addEventListener("click", function (e) {
    if (!confirmarNoBotao(e.target, "Toque de novo para desconectar")) return;
    api("tiktok/desconectar", {}).then(carregar).catch(function (err) { aviso(err.message); });
  });


  // ------------------------------------------------------------ Google Drive
  function desenharGoogle(gg) {
    if (!gg) return;
    $("redirGoogle").textContent = gg.redirect || "";
    $("statusGoogle").textContent = gg.conectado
      ? "Conectado" + (gg.email ? " como " + gg.email : "") + ". " + (gg.sincronizando ? "Sincronizando agora…" : gg.ultimaSincronia ? "Última busca no Drive: " + dataBonita(gg.ultimaSincronia) + "." : "") + (gg.avisoSincronia ? " Aviso: " + gg.avisoSincronia : "")
      : (gg.chaves ? "Chaves salvas. Toque em Conectar Google Drive." : "Primeiro cole as chaves do Google (abaixo).");
    if (gg.conectado && gg.email && !/^herupuassistencia@gmail\.com$/i.test(gg.email)) $("statusGoogle").textContent += " ⚠ Para usar o que você cria no Flow/Gemini da conta PRO, conecte com herupuassistencia@gmail.com.";
    $("btnConectarGoogle").hidden = !gg.chaves || gg.conectado;
    $("blocoGooglePastas").hidden = !gg.conectado;
    if (!gg.chaves) $("blocoGoogle").open = true;
    $("cfgSalvarDrive").checked = !!gg.salvarDrive;
    var box = $("listaPastasGoogle"); box.textContent = "";
    (gg.pastas || []).forEach(function (p) {
      box.appendChild(el("div", { classe: "mkt-link" }, [el("div", { texto: "📁 " + p.nome }),
        el("button", { classe: "botao", type: "button", texto: "Tirar", onclick: function (ev) {
          if (!confirmarNoBotao(ev.target, "Tirar?")) return;
          api("google/pasta-excluir", { id: p.id }).then(carregar).catch(function (err) { aviso(err.message); });
        } })]));
    });
  }
  $("btnCopiarRedirGoogle").addEventListener("click", function (e) { copiar($("redirGoogle").textContent, e.target); });
  $("btnChavesGoogle").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Salvando…");
    api("google/chaves", { clientId: $("gId").value, clientSecret: $("gSegredo").value }).then(function () {
      $("gId").value = ""; $("gSegredo").value = ""; $("blocoGoogle").open = false; aviso("✔ Chaves do Google salvas. Agora toque em CONECTAR GOOGLE DRIVE."); return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnConectarGoogle").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Abrindo o Google…");
    api("google/iniciar", {}).then(function (j) { (window.HerupuIrPara || function (u) { location.href = u; })(j.url); if (window.HerupuIrPara) volta(); }).catch(function (err) { aviso(err.message); volta(); });
  });
  $("btnSincronizarGoogle").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Buscando no Drive (pode levar alguns minutos)…");
    api("google/sincronizar", {}).then(function (r) {
      aviso("✔ Drive: " + r.novos + " novo(s), " + r.removidos + " removido(s). " + r.total + " modelos vindos do Drive." + (r.falhas ? " " + r.falhas + " arquivo(s) não abriram." : "")); return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnPastaGoogle").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Conferindo a pasta…");
    api("google/pasta", { link: $("linkPastaGoogle").value }).then(function () { $("linkPastaGoogle").value = ""; aviso("Pasta adicionada. Toque em Sincronizar agora."); return carregar(); })
      .catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("cfgSalvarDrive").addEventListener("change", function () { api("google/salvar", { ligado: $("cfgSalvarDrive").checked }).catch(function (err) { aviso(err.message); }); });
  $("btnDesconectarGoogle").addEventListener("click", function (e) {
    if (!confirmarNoBotao(e.target, "Toque de novo para desconectar")) return;
    api("google/desconectar", {}).then(carregar).catch(function (err) { aviso(err.message); });
  });

  // ------------------------------------------------------------ kit de criação: prompts + legendas, tudo com copiar
  function copiar(texto, botao) {
    var feito = function () { var a = botao.dataset.rotulo || botao.textContent; botao.dataset.rotulo = a; botao.textContent = "Copiado ✔"; setTimeout(function () { botao.textContent = a; }, 1800); };
    var reserva = function () {
      var t = document.createElement("textarea"); t.value = texto; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.top = "0"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, texto.length);
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      t.remove(); if (ok) feito(); else aviso("Não consegui copiar sozinho: segure o texto e copie.");
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texto).then(feito, reserva); else reserva();
  }
  function blocoCopia(rotulo, texto, extra) {
    if (!texto) return null;
    return el("div", { classe: "mkt-copia" }, [
      el("div", { classe: "rotulo" }, [el("strong", { texto: rotulo }), extra ? el("span", { classe: "nota", texto: " " + extra }) : null]),
      el("pre", { texto: texto }),
      el("button", { classe: "botao", type: "button", texto: "Copiar", onclick: function (e) { copiar(texto, e.target); } })
    ]);
  }
  var NOMES_FORM_KIT = { reels: "Reel", imagem: "Imagem", carrossel: "Carrossel" };
  function textoTodoKit(it) {
    var t = ["== " + (it.titulo || it.gancho) + " (" + (NOMES_FORM_KIT[it.formato] || it.formato) + ") =="];
    if (it.gancho) t.push("Gancho: " + it.gancho);
    (it.cenas || []).forEach(function (c, i) { t.push("\n[Flow · cena " + (i + 1) + "] " + c.prompt + (c.tela ? "\nTexto na tela: " + c.tela : "")); });
    if (it.videoUnico) t.push("\n[Flow · vídeo único] " + it.videoUnico);
    (it.imagens || []).forEach(function (im, i) { t.push("\n[Gemini · imagem " + (i + 1) + "] " + im.prompt + (im.texto ? "\nTítulo da arte: " + im.texto : "")); });
    (it.legendas || []).forEach(function (l) { t.push("\n[Instagram " + (l.conta || "") + "]\n" + l.instagram + "\n\n[Facebook " + (l.conta || "") + "]\n" + l.facebook); });
    if (it.tiktok) t.push("\n[TikTok]\n" + it.tiktok);
    return t.join("\n");
  }
  function desenharItemKit(it, op) {
    var box = el("article", { classe: "mkt-card mkt-kit" }, [
      el("div", { classe: "topo-card" }, [
        el("span", {}, [el("span", { classe: "selo selo-formato", texto: NOMES_FORM_KIT[it.formato] || it.formato }), it.objetivo ? el("span", { classe: "selo selo-formato", texto: it.objetivo }) : null]),
        el("span", { classe: "quando", texto: (NOMES_FOCO[it.foco] || it.foco || "") + (it.horario ? " · postar " + it.horario : "") })
      ]),
      it.titulo ? el("strong", { texto: it.titulo }) : null,
      it.gancho ? el("p", { classe: "gancho", texto: "Gancho: " + it.gancho }) : null
    ]);
    if ((it.cenas || []).length) {
      box.appendChild(el("h4", { texto: "🎬 Vídeo no Google Flow / Veo · 9:16 · 8 s por cena" }));
      box.appendChild(el("p", { classe: "nota", texto: "Gere cada cena no Flow, junte na ordem e ponha o texto de tela na edição (CapCut/Canva)." }));
      it.cenas.forEach(function (c, i) { box.appendChild(blocoCopia("Cena " + (i + 1), c.prompt, (c.tela ? "· tela: “" + c.tela + "”" : "") + (c.fala ? " · fala: “" + c.fala + "”" : ""))); });
      box.appendChild(el("button", { classe: "botao", type: "button", texto: "Copiar todas as cenas", onclick: function (e) {
        copiar(it.cenas.map(function (c, i) { return "Cena " + (i + 1) + ": " + c.prompt; }).join("\n\n"), e.target);
      } }));
      box.appendChild(blocoCopia("Vídeo único (poucos créditos)", it.videoUnico));
    }
    if ((it.imagens || []).length) {
      box.appendChild(el("h4", { texto: "🖼 Imagem no Gemini / Nano Banana · 4:5" }));
      it.imagens.forEach(function (im, i) {
        box.appendChild(blocoCopia(it.formato === "carrossel" ? "Slide " + (i + 1) : it.formato === "reels" ? "Capa do Reel" : "Imagem", im.prompt, im.texto ? "· título: “" + im.texto + "” (se a IA errar letras, corrija no Canva)" : ""));
      });
    }
    box.appendChild(el("h4", { texto: "📝 Legendas prontas (até 5 hashtags)" }));
    (it.legendas || []).forEach(function (l) {
      box.appendChild(blocoCopia("Instagram " + (l.conta || ""), l.instagram));
      box.appendChild(blocoCopia("Facebook " + (l.conta || ""), l.facebook));
    });
    box.appendChild(blocoCopia("TikTok", it.tiktok));
    if ((it.hashtags || []).length) box.appendChild(blocoCopia("Só as hashtags", it.hashtags.join(" ")));
    if (it.collab) box.appendChild(el("p", { classe: "nota", texto: "Collab: convide " + it.collab + " ao publicar." }));
    if (it.dica) box.appendChild(el("p", { classe: "nota", texto: "Dica: " + it.dica }));
    var acoes = el("div", { classe: "acoes" }, [el("button", { classe: "botao", type: "button", texto: "Copiar tudo", onclick: function (e) { copiar(textoTodoKit(it), e.target); } })]);
    if (op.kitId) acoes.appendChild(el("button", { classe: "botao principal", type: "button", texto: "Já criei → anexar e agendar", onclick: function (e) {
      var v = ocupado(e.target, "…");
      api("kit-usar", { kit: op.kitId, item: it.id }).then(function (p) {
        estado.posts.unshift(p); editar(p);
        aviso("Rascunho criado com a legenda e as contas. Agora anexe " + (it.formato === "reels" ? "o vídeo" : it.formato === "carrossel" ? "as imagens" : "a imagem") + " que você criou e toque em Aprovar ou Colocar no piloto.");
      }).catch(function (err) { aviso(err.message); }).then(v);
    } }));
    box.appendChild(acoes);
    return box;
  }
  function desenharKits(kits) {
    var box = $("listaKits"); box.textContent = "";
    if (!kits.length) { box.appendChild(el("p", { classe: "nota", texto: "Nenhum kit ainda." })); return; }
    kits.forEach(function (k) {
      var d = el("details", {}, [el("summary", { texto: dataBonita(k.criadoEm) + " · " + k.itens.length + " ite" + (k.itens.length > 1 ? "ns" : "m") + ": " + k.itens.map(function (i) { return i.titulo || i.gancho; }).join(" / ").slice(0, 90) })]);
      d.addEventListener("toggle", function () { if (d.open && d.children.length === 1) k.itens.forEach(function (it) { d.appendChild(desenharItemKit(it, { kitId: k.id })); }); });
      box.appendChild(d);
    });
  }
  function carregarKits() { return api("kits").then(function (j) { desenharKits(j.kits || []); }).catch(function (err) { aviso(err.message); }); }
  function desenharKitConta() {
    var sel = $("kitConta"), antes = sel.value; sel.textContent = "";
    sel.appendChild(el("option", { value: "", texto: "Pelas rotas do segmento (Piloto)" }));
    estado.contas.forEach(function (x) { var o = el("option", { value: x.id, texto: x.apelido + (x.instagram ? " (@" + x.instagram + ")" : "") }); if (x.id === antes) o.selected = true; sel.appendChild(o); });
  }
  $("btnKit").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Escrevendo prompts e legendas (até 1 min)…");
    var out = $("saidaKit"); out.textContent = "";
    api("kit", { foco: $("kitFoco").value, formato: $("kitFormato").value, quantidade: Number($("kitQtd").value), conta: $("kitConta").value }).then(function (k) {
      k.itens.forEach(function (it) { out.appendChild(desenharItemKit(it, { kitId: k.id })); });
      aviso("✔ Kit pronto: copie os prompts no Flow/Gemini e as legendas nas redes.");
      out.scrollIntoView({ behavior: "smooth" });
      return carregarKits();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  document.querySelector('[data-aba="criar"]').addEventListener("click", function () { desenharKitConta(); carregarKits(); });

  // ------------------------------------------------------------ kit vitrine (TikTok Shop afiliado)
  function textoTodoVitrine(it) {
    var t = ["== " + (it.titulo || it.gancho) + " · " + (it.angulo || "") + " · " + (it.duracao || "") + " ==", "Gancho: " + it.gancho];
    (it.cenas || []).forEach(function (c, i) { t.push("\nCena " + (i + 1) + " (" + c.tempo + ")\nFilmar: " + c.filmar + (c.tela ? "\nTela: " + c.tela : "") + (c.fala ? "\nFala: " + c.fala : "")); });
    t.push("\n[Legenda TikTok]\n" + it.tiktok);
    if (it.status) t.push("\n[Status WhatsApp]\n" + it.status);
    return t.join("\n");
  }
  function desenharItemVitrine(it, k) {
    var box = el("article", { classe: "mkt-card mkt-kit" }, [
      el("div", { classe: "topo-card" }, [
        el("span", {}, [el("span", { classe: "selo selo-formato", texto: it.angulo || "vídeo" }), it.duracao ? el("span", { classe: "selo selo-formato", texto: it.duracao }) : null]),
        el("span", { classe: "quando", texto: k.produto })
      ]),
      it.titulo ? el("strong", { texto: it.titulo }) : null,
      el("p", { classe: "gancho", texto: "Gancho (2 s): " + it.gancho })
    ]);
    box.appendChild(el("h4", { texto: "🎬 Cenas para filmar" }));
    (it.cenas || []).forEach(function (c, i) {
      box.appendChild(el("div", { classe: "mkt-copia" }, [
        el("div", { classe: "rotulo" }, [el("strong", { texto: "Cena " + (i + 1) + " · " + c.tempo })]),
        el("p", { texto: "📱 Filmar: " + c.filmar }),
        c.tela ? el("p", { texto: "🔤 Tela: " + c.tela }) : null,
        c.fala ? el("p", { texto: "🗣 Fala: " + c.fala }) : null
      ]));
    });
    box.appendChild(blocoCopia("Legenda do TikTok", it.tiktok, "· marque o produto no carrinho ao postar"));
    box.appendChild(blocoCopia("Status do WhatsApp", it.status, "· troque [LINK] pelo link do produto"));
    if ((it.live || []).length) box.appendChild(blocoCopia("Falas para a live", it.live.join("\n")));
    if (it.cuidado) box.appendChild(el("p", { classe: "nota", texto: "⚠ Cuidado: " + it.cuidado }));
    box.appendChild(el("div", { classe: "acoes" }, [el("button", { classe: "botao", type: "button", texto: "Copiar roteiro todo", onclick: function (e) { copiar(textoTodoVitrine(it), e.target); } })]));
    return box;
  }
  function carregarVitrine() {
    return api("vitrines").then(function (j) {
      var box = $("listaVitrine"); box.textContent = "";
      var kits = j.kits || [];
      if (!kits.length) { box.appendChild(el("p", { classe: "nota", texto: "Nenhum roteiro ainda." })); return; }
      kits.forEach(function (k) {
        var d = el("details", {}, [el("summary", { texto: dataBonita(k.criadoEm) + " · " + k.produto + " · " + k.itens.length + " vídeo(s)" })]);
        d.addEventListener("toggle", function () { if (d.open && d.children.length === 1) k.itens.forEach(function (it) { d.appendChild(desenharItemVitrine(it, k)); }); });
        box.appendChild(d);
      });
    }).catch(function (err) { aviso(err.message); });
  }
  $("btnVitrine").addEventListener("click", function (e) {
    var produto = $("vitProduto").value.trim();
    if (!produto) return aviso("Escreva o nome do produto da vitrine.");
    var volta = ocupado(e.target, "Escrevendo os roteiros (até 1 min)…");
    var out = $("saidaVitrine"); out.textContent = "";
    api("vitrine", { produto: produto, detalhes: $("vitDetalhes").value, temProduto: $("vitTem").checked, quantidade: Number($("vitQtd").value) }).then(function (k) {
      k.itens.forEach(function (it) { out.appendChild(desenharItemVitrine(it, k)); });
      aviso("✔ Roteiros prontos: filme as cenas e use a legenda no TikTok.");
      out.scrollIntoView({ behavior: "smooth" });
      return carregarVitrine();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  document.querySelector('[data-aba="criar"]').addEventListener("click", carregarVitrine);

  // ------------------------------------------------------------ conta Google PRO (Gemini)
  function desenharGemini(g) {
    if (!g) return;
    var im = g.imagem || {};
    $("statusGemini").textContent = !g.chave ? "Sem chave: o agente usa as IAs grátis de sempre." :
      "Chave salva (…" + g.chaveFim + ")" + (g.modeloTexto ? " · texto com " + g.modeloTexto : "") + ". Fundos com imagem: " +
      (im.disponivel ? "liberados" + (im.hoje ? " · " + im.hoje + " hoje" : "") : "pausados (" + (im.motivo || "sem cota") + ")" + (im.voltaEm ? ", tenta de novo em " + dataBonita(im.voltaEm) : "")) + ".";
    $("blocoGemini").querySelector("summary").textContent = g.chave ? "Trocar a chave do Gemini" : "Colar a chave do Gemini";
    if (!g.chave) $("blocoGemini").open = true;
    $("btnGeminiRemover").hidden = !g.chave;
    $("geminiFundos").checked = g.fundos !== false;
    $("geminiPorDia").value = String(g.porDia || 4);
  }
  $("btnGeminiChave").addEventListener("click", function (e) {
    var v = $("geminiChave").value.trim(); if (!v) { aviso("Cole a chave primeiro."); return; }
    var volta = ocupado(e.target, "Conferindo com o Google…");
    api("gemini/chave", { chave: v }).then(function () { $("geminiChave").value = ""; $("blocoGemini").open = false; aviso("✔ Chave do Gemini da conta PRO salva. Toque em TESTAR."); return carregar(); })
      .catch(function (err) { aviso(err.message); }).then(volta);
  });
  function salvarGeminiCfg() { api("gemini/config", { fundos: $("geminiFundos").checked, porDia: Number($("geminiPorDia").value) }).catch(function (err) { aviso(err.message); }); }
  $("geminiFundos").addEventListener("change", salvarGeminiCfg);
  $("geminiPorDia").addEventListener("change", salvarGeminiCfg);
  $("btnGeminiTestar").addEventListener("click", function (e) {
    var volta = ocupado(e.target, "Testando (até 1 min)…");
    api("gemini/testar", { foco: "solar" }).then(function (r) {
      aviso("Texto: " + r.texto + " · Imagem: " + (r.imagem === "ok" ? "✔ fundo criado (está em Piloto → Meus modelos)" : r.imagem));
      if (r.modelo) verArtes([r.modelo], 0);
      return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnGeminiRemover").addEventListener("click", function (e) {
    if (!confirmarNoBotao(e.target, "Toque de novo para remover")) return;
    api("gemini/remover", {}).then(carregar).catch(function (err) { aviso(err.message); });
  });

  // ------------------------------------------------------------ contas de Instagram/Facebook
  function redeMeta(r) { return r === "instagram" || r === "facebook"; }
  function contaPorId(id) { return estado.contas.filter(function (x) { return x.id === id; })[0]; }
  function nomesContas(ids) {
    return (ids || []).map(function (id) { var x = contaPorId(id); return x ? (x.instagram ? "@" + x.instagram : x.apelido) : "conta removida"; }).join(" + ") || "sem conta";
  }
  var NOMES_STATUS_CONTA = { ok: "● funcionando", erro: "● com problema", sem_teste: "○ ainda não testada" };
  function desenharContas() {
    var box = $("listaContas"); box.textContent = "";
    estado.contas.forEach(function (x) {
      var nome = el("input", { type: "text", value: x.apelido, "aria-label": "Apelido da conta", maxlength: "40" });
      var pessoal = el("input", { type: "checkbox" }); pessoal.checked = x.tipo === "pessoal";
      var card = el("article", { classe: "mkt-card" }, [
        el("div", { classe: "topo-card" }, [
          el("strong", { texto: (x.instagram ? "@" + x.instagram : "(sem Instagram)") + (x.padrao ? "  ★ padrão" : "") }),
          el("span", { classe: "selo " + (x.status === "ok" ? "selo-publicado" : x.status === "erro" ? "selo-erro" : "selo-rascunho"), texto: NOMES_STATUS_CONTA[x.status] || x.status })
        ]),
        el("p", { classe: "nota", texto: "Página: " + (x.pagina || "?") + " · conectada em " + dataBonita(x.conectadoEm) + (x.testadoEm ? " · testada em " + dataBonita(x.testadoEm) : "") +
          (x.acessoAte ? " · acesso aos dados até " + new Date(x.acessoAte).toLocaleDateString("pt-BR") : "") }),
        x.statusMsg ? el("p", { classe: "problemas", texto: x.statusMsg }) : null,
        x.aviso ? el("p", { classe: "problemas", texto: "⚠ " + x.aviso }) : null,
        el("label", { texto: "Apelido" }), nome,
        el("label", { classe: "linha-check" }, [pessoal, " Conta pessoal (fundador): fora do piloto, 1 post por dia, sempre com Collab"])
      ]);
      var acoes = el("div", { classe: "acoes" });
      acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Salvar nome", onclick: function (ev) {
        var v = ocupado(ev.target, "…");
        api("contas/editar", { id: x.id, apelido: nome.value, tipo: pessoal.checked ? "pessoal" : "empresa" }).then(function () { aviso("Conta atualizada."); return carregar(); }).catch(function (err) { aviso(err.message); }).then(v);
      } }));
      acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Testar conexão", onclick: function (ev) {
        var v = ocupado(ev.target, "Testando…");
        api("contas/testar", { id: x.id }).then(function (r) { aviso(r.status === "ok" ? "✔ " + r.apelido + " funcionando." : "✖ " + r.apelido + ": " + r.statusMsg); return carregar(); }).catch(function (err) { aviso(err.message); }).then(v);
      } }));
      acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Reconectar", onclick: function (ev) {
        var v = ocupado(ev.target, "Abrindo a Meta…");
        api("meta/iniciar", { modo: "reconectar", conta: x.id }).then(function (j) { (window.HerupuIrPara || function (u) { location.href = u; })(j.url); if (window.HerupuIrPara) volta(); }).catch(function (err) { aviso(err.message); v(); });
      } }));
      if (!x.padrao && x.tipo !== "pessoal") acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Definir como padrão", onclick: function (ev) {
        var v = ocupado(ev.target, "…");
        api("contas/padrao", { id: x.id }).then(function () { aviso(x.apelido + " agora é a conta padrão."); return carregar(); }).catch(function (err) { aviso(err.message); }).then(v);
      } }));
      acoes.appendChild(el("button", { classe: "botao", type: "button", texto: "Remover", onclick: function (ev) {
        if (!confirmarNoBotao(ev.target, "Toque de novo para remover")) return;
        api("contas/remover", { id: x.id }).then(function (r) { aviso("Conta removida." + (r.aviso ? " " + r.aviso : "")); return carregar(); }).catch(function (err) { aviso(err.message); });
      } }));
      card.appendChild(acoes);
      box.appendChild(card);
    });
  }
  // campo "Contas" do editor (múltipla escolha); novo post começa com a conta padrão
  function desenharContasPost() {
    var box = $("contasPost"); if (!box) return;
    var marcadas = estado.contasPost || estado.contas.filter(function (x) { return x.padrao; }).map(function (x) { return x.id; });
    box.textContent = "";
    if (!estado.contas.length) { box.appendChild(el("span", { classe: "nota", texto: "Nenhuma conta conectada (Ajustes → Contas)." })); return; }
    estado.contas.forEach(function (x) {
      var cb = el("input", { type: "checkbox", value: x.id }); cb.checked = marcadas.indexOf(x.id) >= 0;
      cb.addEventListener("change", function () { estado.contasPost = contasMarcadas(); });
      box.appendChild(el("label", { classe: "linha-check" }, [cb, " " + x.apelido + (x.instagram ? " (@" + x.instagram + ")" : "") + (x.tipo === "pessoal" ? " · pessoal" : "")]));
    });
  }
  function contasMarcadas() {
    return Array.prototype.filter.call($("contasPost").querySelectorAll("input"), function (x) { return x.checked; }).map(function (x) { return x.value; });
  }
  function desenharRelConta() {
    var sel = $("relConta"), antes = sel.value; sel.textContent = "";
    estado.contas.filter(function (x) { return x.instagram; }).forEach(function (x) {
      var o = el("option", { value: x.id, texto: x.apelido + " (@" + x.instagram + ")" });
      if (antes ? x.id === antes : x.padrao) o.selected = true;
      sel.appendChild(o);
    });
  }
  // depois do login da Meta: lista as Páginas para marcar quais entram
  function abrirEscolha() {
    if (!estado.escolha) return;
    abrirAba("ajustes");
    api("contas/pendentes", { escolha: estado.escolha }).then(function (j) {
      var box = $("listaEscolha"); box.textContent = "";
      j.paginas.forEach(function (pg) {
        var cb = el("input", { type: "checkbox", value: pg.pageId }); cb.checked = pg.temInstagram && !pg.jaAdicionada; cb.disabled = !pg.temInstagram;
        var ap = el("input", { type: "text", value: pg.apelido, maxlength: "40", "aria-label": "Apelido" });
        box.appendChild(el("div", { classe: "mkt-card", "data-page": pg.pageId }, [
          el("label", { classe: "linha-check" }, [cb, " " + pg.pagina + (pg.instagram ? " · @" + pg.instagram : "") + (pg.jaAdicionada ? " (já está no painel: atualiza o token)" : "")]),
          pg.temInstagram ? ap : el("p", { classe: "problemas", texto: "Sem Instagram profissional ligado a esta Página. Ligue o Instagram a ela (Configurações da Página → Contas vinculadas) e faça o login de novo." })
        ]));
      });
      $("blocoEscolha").hidden = false;
      $("blocoEscolha").scrollIntoView({ behavior: "smooth" });
    }).catch(function (err) { estado.escolha = ""; aviso(err.message); });
  }
  $("btnAdicionarMarcadas").addEventListener("click", function (e) {
    var itens = Array.prototype.filter.call($("listaEscolha").querySelectorAll("[data-page]"), function (d) { var cb = d.querySelector('input[type="checkbox"]'); return cb.checked && !cb.disabled; })
      .map(function (d) { var ap = d.querySelector('input[type="text"]'); return { pageId: d.dataset.page, apelido: ap ? ap.value : "" }; });
    if (!itens.length) { aviso("Marque pelo menos uma conta."); return; }
    var volta = ocupado(e.target, "Adicionando e testando…");
    api("contas/adicionar", { escolha: estado.escolha, itens: itens }).then(function (j) {
      estado.escolha = ""; $("blocoEscolha").hidden = true;
      aviso("✔ " + j.adicionadas.map(function (x) { return x.apelido + (x.status === "ok" ? "" : " (com problema: " + x.statusMsg + ")"); }).join(", ") + " no painel.");
      delete $("pilotoRotas").dataset.mexido;
      return carregar();
    }).catch(function (err) { aviso(err.message); }).then(volta);
  });
  $("btnCancelarEscolha").addEventListener("click", function () { estado.escolha = ""; $("blocoEscolha").hidden = true; });

  // volta do login da Meta / TikTok / Google
  (function () {
    var q = new URLSearchParams(location.search);
    if (!q.get("meta")) return;
    history.replaceState(null, "", "marketing.html");
    if (q.get("escolha")) estado.escolha = q.get("escolha");
    setTimeout(function () { aviso((q.get("meta") === "ok" ? "✔ " : "✖ ") + (q.get("msg") || "")); }, 300);
  })();

  // ------------------------------------------------------------ editor de vídeo IA
  var ED_ATUAL = "herupu-editor-atual";
  var ed = { atual: null, timer: null };
  function edOpcoes() {
    return { cortarPausas: $("edCortar").checked, legenda: $("edLegenda").checked, zoom: $("edZoom").checked, final: $("edFinal").checked,
      corLegenda: $("edCor").value, trilha: $("edTrilha").value, chamada: $("edChamada").value.trim() };
  }
  function edNota(texto) { var n = $("edNota"); n.hidden = !texto; n.textContent = texto || ""; }
  function edSegundos(s) { return s >= 60 ? Math.floor(s / 60) + " min " + (s % 60) + " s" : s + " s"; }
  function edMostrar(t) {
    ed.atual = t;
    try { localStorage.setItem(ED_ATUAL, t.id); } catch (e) { /* ok */ }
    if (t.status === "pronto" && t.video) {
      edNota("");
      $("edResultado").hidden = false;
      if ($("edVideo").getAttribute("src") !== t.video.url) $("edVideo").src = t.video.url;
      $("edBaixar").href = t.video.url;
      $("edResumo").textContent = "Pronto: de " + edSegundos(t.duracaoBruto || 0) + " para " + edSegundos(t.duracaoFinal || 0) +
        (t.cortes ? " · " + t.cortes + " cortes" : "") + (t.gancho ? " · gancho: " + t.gancho : "") + ((t.avisos || []).length ? "\n⚠ " + t.avisos.join("\n⚠ ") : "") +
        (t.roteiro && t.roteiro.length ? "\n\nRoteiro narrado:\n" + t.roteiro.map(function (f, i) { return (i + 1) + ". " + f; }).join("\n") : "");
    } else if (t.status === "erro") {
      $("edResultado").hidden = true;
      edNota("✖ Não deu certo: " + (t.erro || "erro desconhecido") + ". Ajuste os comandos e toque em Refazer, ou envie o vídeo de novo.");
      if (t.video) $("edResultado").hidden = false;
    } else {
      $("edResultado").hidden = true;
      edNota("⏳ " + (t.etapa || "Na fila") + "… (1 minuto de vídeo leva alguns minutos. Pode sair desta tela: a edição continua no servidor.)");
    }
  }
  function edAcompanhar(id) {
    clearTimeout(ed.timer);
    pedir("editor/estado", { id: id }).then(function (t) {
      edMostrar(t);
      if (t.status === "fila" || t.status === "processando" || t.status === "enviando") ed.timer = setTimeout(function () { edAcompanhar(id); }, 4000);
      else edCarregar();
    }).catch(function (err) { edNota(err.message); });
  }
  function edCarregar() {
    return pedir("editor/lista").then(function (j) {
      var sel = $("edTrilha"), antes = sel.value;
      sel.textContent = "";
      sel.appendChild(el("option", { value: "auto", texto: j.trilhas.length ? "Automática (sorteia das minhas trilhas)" : "Automática (criada pela IA)" }));
      sel.appendChild(el("option", { value: "nenhuma", texto: "Sem trilha" }));
      j.trilhas.forEach(function (n) { sel.appendChild(el("option", { value: n, texto: n })); });
      if ([].some.call(sel.options, function (o) { return o.value === antes; })) sel.value = antes;
      var box = $("edTrilhas"); box.textContent = "";
      if (!j.trilhas.length) box.appendChild(el("p", { classe: "nota", texto: "Nenhuma trilha ainda." }));
      j.trilhas.forEach(function (n) {
        box.appendChild(el("div", { classe: "mkt-ed-trilha" }, [el("span", { texto: "♪ " + n }), el("button", { type: "button", texto: "Excluir", onclick: function () {
          if (!confirm("Excluir a trilha " + n + "?")) return;
          api("editor/trilha-excluir", { nome: n }).then(edCarregar).catch(function (err) { aviso(err.message); });
        } })]));
      });
      var at = $("edAtalhos");
      if (!at.childNodes.length) (j.animacoes || []).forEach(function (n) {
        at.appendChild(el("button", { type: "button", texto: "+ " + n, onclick: function () {
          var c = $("edComandos"); c.value = (c.value.trim() ? c.value.trim() + "\n" : "") + "/animar " + n + " "; c.focus();
        } }));
      });
      var lista = $("edLista"); lista.textContent = "";
      if (!j.trabalhos.length) lista.appendChild(el("p", { classe: "nota", texto: "Nenhum vídeo editado ainda." }));
      j.trabalhos.forEach(function (t) {
        var titulo = t.modo === "gerado" ? "✦ " + (t.tema || "Vídeo da IA") : "🎬 Vídeo enviado";
        var nomeStatus = { pronto: "✔ Pronto", erro: "✖ Erro", fila: "⏳ Na fila", processando: "⏳ " + (t.etapa || "Editando"), enviando: "⏳ Recebendo" }[t.status] || t.status;
        lista.appendChild(el("div", { classe: "mkt-ed-item" }, [
          t.quadros && t.quadros[0] ? el("img", { src: "/midia/" + t.quadros[0], alt: "" }) : null,
          el("div", { classe: "info" }, [el("b", { texto: nomeStatus }), el("br"), document.createTextNode(titulo), el("br"), document.createTextNode(dataBonita(t.criadoEm) + (t.duracaoFinal ? " · " + edSegundos(t.duracaoFinal) : ""))]),
          el("button", { type: "button", texto: "Abrir", onclick: function () {
            $("edComandos").value = t.comandos || ""; edMostrar(t); window.scrollTo({ top: 0, behavior: "smooth" });
            if (t.status !== "pronto" && t.status !== "erro") edAcompanhar(t.id);
          } })
        ]));
      });
    });
  }
  $("edSugerir").addEventListener("click", function () {
    var volta = ocupado($("edSugerir"), "A IA está pensando nos temas…");
    api("editor/sugerir", { foco: $("edTema").value.trim() }).then(function (j) {
      var box = $("edTemas"); box.textContent = "";
      (j.temas || []).forEach(function (tema) {
        box.appendChild(el("button", { type: "button", texto: tema, onclick: function () { $("edTema").value = tema; } }));
      });
    }).catch(function (err) { edNota(err.message); }).then(volta);
  });
  $("edGerar").addEventListener("click", function () {
    var tema = $("edTema").value.trim();
    if (tema.length < 3) { edNota("Escreva o tema do vídeo (ou toque em Sugerir temas)."); $("edTema").focus(); return; }
    clearTimeout(ed.timer); $("edResultado").hidden = true;
    var volta = ocupado($("edGerar"), "Começando…");
    api("editor/gerar", { tema: tema, segundos: Number($("edDuracao").value), comandos: $("edComandos").value, opcoes: edOpcoes() })
      .then(function (t) { edMostrar(t); edAcompanhar(t.id); edCarregar(); $("edPainelResultado").scrollIntoView({ behavior: "smooth" }); })
      .catch(function (err) { edNota(err.message); }).then(volta);
  });
  $("edArquivo").addEventListener("change", function (e) {
    var f = (e.target.files || [])[0]; e.target.value = "";
    if (!f) return;
    clearTimeout(ed.timer); $("edResultado").hidden = true; edNota("Enviando o vídeo…");
    var x = new XMLHttpRequest();
    x.open("POST", "/api/mkt/editor/enviar?comandos=" + encodeURIComponent($("edComandos").value) + "&opcoes=" + encodeURIComponent(JSON.stringify(edOpcoes())));
    x.setRequestHeader("x-herupu-senha", senha);
    x.upload.onprogress = function (ev) { if (ev.lengthComputable) edNota("Enviando o vídeo: " + Math.round(ev.loaded / ev.total * 100) + "%"); };
    x.onload = function () {
      var j = {}; try { j = JSON.parse(x.responseText); } catch (er) { /* ok */ }
      if (x.status !== 200) { edNota(j.erro || (x.status === 413 ? "Vídeo grande demais para o servidor (confira o client_max_body_size do nginx)." : "Erro " + x.status)); return; }
      edMostrar(j); edAcompanhar(j.id); edCarregar();
    };
    x.onerror = function () { edNota("Falha no envio. Confira a internet e tente de novo."); };
    x.send(f);
  });
  $("edRefazer").addEventListener("click", function () {
    if (!ed.atual) return;
    api("editor/refazer", { id: ed.atual.id, comandos: $("edComandos").value, opcoes: edOpcoes() })
      .then(function (t) { edMostrar(t); edAcompanhar(t.id); })
      .catch(function (err) { edNota(err.message); });
  });
  $("edCriarPost").addEventListener("click", function () {
    var t = ed.atual;
    if (!t || !t.video) return;
    limparEditor();
    estado.video = t.video; estado.quadros = t.quadros || []; estado.duracao = t.duracaoFinal || 0;
    $("formato").value = "reels";
    $("redeInstagram").checked = true; $("redeFacebook").checked = true; $("redeTiktok").checked = true;
    if (t.legenda) $("legenda").value = t.legenda;
    $("tema").value = t.tema || t.gancho || "";
    var nota = $("notaVideo"); nota.hidden = false; nota.textContent = "Vídeo do Editor IA (" + edSegundos(t.duracaoFinal || 0) + "). Vai como Reel no Instagram e Facebook e como vídeo no TikTok.";
    contar(); desenharMidias(); abrirAba("novo");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("edArquivoTrilha").addEventListener("change", function (e) {
    var f = (e.target.files || [])[0]; e.target.value = "";
    if (!f) return;
    var nome = f.name.replace(/\.[^.]+$/, "");
    edNota("Enviando a música…");
    var x = new XMLHttpRequest();
    x.open("POST", "/api/mkt/editor/trilha?nome=" + encodeURIComponent(nome));
    x.setRequestHeader("x-herupu-senha", senha);
    x.onload = function () {
      var j = {}; try { j = JSON.parse(x.responseText); } catch (er) { /* ok */ }
      edNota(x.status === 200 ? "✔ Trilha adicionada." : (j.erro || "Erro " + x.status));
      edCarregar();
    };
    x.onerror = function () { edNota("Falha no envio da música."); };
    x.send(f);
  });
  document.querySelector('[data-aba="editor"]').addEventListener("click", function () {
    edCarregar().catch(function (err) { aviso(err.message); });
    var id = ""; try { id = localStorage.getItem(ED_ATUAL) || ""; } catch (e) { /* ok */ }
    if (id && !ed.atual) edAcompanhar(id);
  });

  // ------------------------------------------------------------ início
  if (senha) carregar().then(abrirEscolha).catch(function (err) { sair(); aviso(err.message, "avisoLogin"); });
  else { $("telaLogin").hidden = false; }
  setInterval(function () { if (senha && !$("aba-posts").hidden && !document.querySelector("[data-confirmar]") && !document.querySelector(".mkt-card button:disabled")) carregar().catch(function () { /* ok */ }); }, 60000);
})();
