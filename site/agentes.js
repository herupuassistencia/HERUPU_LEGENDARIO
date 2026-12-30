/* HERUPU — painel da equipe de agentes */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var CHAVE = "herupu-mkt-senha", senha = "", dados = null, relogio = null, abertos = {};
  try { senha = localStorage.getItem(CHAVE) || ""; } catch (e) { /* sem armazenamento */ }

  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "texto") n.textContent = attrs[k]; else if (k === "classe") n.className = attrs[k];
      else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]);
    });
    (filhos || []).forEach(function (f) { if (f) n.appendChild(f); });
    return n;
  }
  function aviso(t) { $("aviso").textContent = t || ""; $("aviso").hidden = !t; }
  function api(rota, corpo) {
    return fetch("/api/" + rota, { method: "POST", headers: { "Content-Type": "application/json", "x-herupu-senha": senha }, body: JSON.stringify(corpo || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { senha = ""; try { localStorage.removeItem(CHAVE); } catch (e) { /* ok */ } clearTimeout(relogio); mostrar(false); }
        if (!r.ok) throw new Error(j.erro || "Erro " + r.status);
        return j;
      }); });
  }
  function mostrar(dentro) { $("login").hidden = dentro; $("painel").hidden = !dentro; }
  function data(iso) { return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Belem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  function lista(id, itens, vazio) { var c = $(id); c.textContent = ""; if (!itens.length) c.appendChild(el("p", { classe: "nota", texto: vazio })); itens.forEach(function (i) { c.appendChild(i); }); }
  function apagar(rota, corpo, pergunta) {
    return el("button", { type: "button", classe: "apagar", texto: "Apagar", onclick: function () {
      if (pergunta && !confirm(pergunta)) return;
      api(rota, corpo).then(atualizar).catch(function (e) { aviso(e.message); });
    } });
  }
  var NOMES = { fila: "na fila", trabalhando: "trabalhando…", pronto: "pronto", erro: "não concluiu" };

  function pintar() {
    lista("tarefas", dados.tarefas.map(function (t) {
      var det = t.passos.some(function (p) { return p.resultado; }) ? el("details", {}, [el("summary", { texto: "Ver o trabalho de cada um" })].concat(t.passos.filter(function (p) { return p.resultado; })
        .map(function (p) { return el("p", { texto: p.nome + (p.cerebro ? " [" + p.cerebro + "]" : "") + (p.usou.length ? " (" + p.usou.join(", ") + ")" : "") + ":\n" + p.resultado }); }))) : null;
      if (det) { det.open = !!abertos[t.id]; det.addEventListener("toggle", function () { abertos[t.id] = det.open; }); }
      return el("article", { classe: "item" }, [
        el("strong", { texto: t.pedido }), el("div", { classe: "nota", texto: data(t.em) + " · " + NOMES[t.status] }),
        el("ul", { classe: "passos" }, t.passos.map(function (p) { return el("li", { "data-s": p.status, texto: (p.status === "pronto" ? "✓ " : p.status === "erro" ? "✕ " : "○ ") + p.nome + ": " + NOMES[p.status] }); })),
        t.resposta || t.erro ? el("p", { texto: t.resposta || t.erro }) : null,
        t.status === "erro" ? el("button", { classe: "botao", type: "button", texto: "TENTAR DE NOVO", onclick: function () { this.disabled = true; api("agentes/pedir", { pedido: t.pedido, pilotar: !!t.direto, onde: t.onde }).then(atualizar).catch(function (e) { aviso(e.message); }); } }) : null,
          t.links && t.links.length ? el("div", {}, t.links.map(function (x) { return el("a", { classe: "botao", href: x.url, target: "_blank", rel: "noopener", texto: "ABRIR: " + x.nome }); })) : null,
          t.imagens && t.imagens.length ? el("div", { classe: "galeria" }, t.imagens.map(function (x) { return el("a", { href: x.url, target: "_blank", rel: "noopener" }, [el("img", { src: x.url, alt: x.nome, loading: "lazy" }), el("span", { texto: x.nome })]); })) : null, det]);
    }), "Nenhum pedido ainda.");
    lista("agentes", dados.agentes.map(function (a) { return el("div", { classe: "item" }, [el("strong", { texto: a.nome }), el("div", { classe: "nota", texto: a.funcao })]); }), "");
    var grupos = {}; dados.conhecimento.forEach(function (c) { (grupos[c.grupo] = grupos[c.grupo] || []).push(c); });
    lista("conhecimento", Object.keys(grupos).map(function (g) {
      var c = grupos[g][grupos[g].length - 1], a = dados.agentes.filter(function (x) { return x.id === c.agente; })[0], titulo = c.titulo.replace(/ \(\d+\/\d+\)$/, "");
      return el("div", { classe: "item" }, [el("strong", { texto: titulo }), el("div", { classe: "nota", texto: a ? a.nome : "Toda a equipe" }), el("p", { texto: c.texto.slice(0, 180) + (c.texto.length > 180 || grupos[g].length > 1 ? "…" : "") }), apagar("agentes/conhecimento-excluir", { grupo: g }, "Apagar “" + titulo + "”?")]);
    }), "Nada ensinado ainda. Comece pelos seus preços e serviços.");
    lista("memoria", dados.memoria.map(function (m) { return el("div", { classe: "item" }, [el("div", { texto: m.texto }), apagar("agentes/memoria-excluir", { id: m.id })]); }), "Nada guardado ainda.");
    lista("lembretes", dados.lembretes.map(function (l) { return el("div", { classe: "item" }, [el("strong", { texto: data(l.quando) + (Date.parse(l.quando) < Date.now() ? " · já passou" : "") }), el("div", { texto: l.texto }), apagar("agentes/lembrete-excluir", { id: l.id })]); }), "Nenhum lembrete.");
    lista("pcs", dados.pcs.map(function (p) { return el("div", { classe: "item" }, [el("strong", { texto: (p.tipo === "celular" ? "Celular: " : "") + p.nome }), el("div", { classe: "nota", texto: p.ligado ? "● Ligado agora" + (p.tipo === "celular" ? "" : p.acesso === "total" ? " · acesso total" : " · só a pasta de projetos") : "○ Desligado" }), apagar("pc/remover", { id: p.id }, "Tirar o acesso de " + p.nome + "?")]); }), "Nenhum computador ligado.");
    if (!$("sAgente").options.length) [{ id: "todos", nome: "Toda a equipe" }].concat(dados.agentes).forEach(function (a) { $("sAgente").appendChild(el("option", { value: a.id, texto: a.nome })); });
  }
  function atualizar() {
    clearTimeout(relogio);
    return api("agentes/estado").then(function (d) {
      dados = d; mostrar(true); pintar();
      var ativo = d.tarefas.some(function (t) { return t.status === "fila" || t.status === "trabalhando"; });
      relogio = setTimeout(function () { atualizar().catch(function () { /* mostrado no próximo toque */ }); }, ativo ? 3000 : 15000);
    }, function (e) { if (senha) relogio = setTimeout(function () { atualizar().catch(function () {}); }, 15000); throw e; });
  }
  function formulario(id, rota, corpo, depois) {
    $(id).addEventListener("submit", function (e) {
      e.preventDefault(); aviso("");
      var b = this.querySelector("button"); b.disabled = true;
      api(rota, corpo()).then(function () { depois(); return atualizar(); }).catch(function (x) { aviso(x.message); }).then(function () { b.disabled = false; });
    });
  }
  formulario("formPedido", "agentes/pedir", function () { return { pedido: $("pedido").value }; }, function () { $("pedido").value = ""; });
  formulario("formSaber", "agentes/conhecimento", function () { return { agente: $("sAgente").value, titulo: $("sTitulo").value, texto: $("sTexto").value }; }, function () { $("sTitulo").value = $("sTexto").value = ""; });
  formulario("formMemoria", "agentes/memoria", function () { return { texto: $("mTexto").value }; }, function () { $("mTexto").value = ""; });
  formulario("formLembrete", "agentes/lembrete", function () { return { texto: $("lTexto").value, quando: $("lQuando").value }; }, function () { $("lTexto").value = ""; });
  // ---- cérebros
  function pintarCerebro(c) {
    $("cOrdem").value = c.ordem; $("cModeloNvidia").value = c.modeloNvidia; $("cModeloGemini").value = c.modeloGemini;
    $("cNvidiaFim").textContent = c.nvidia ? "(salva " + c.nvidia + ")" : ""; $("cClaudeFim").textContent = c.claude ? "(salva " + c.claude + ")" : "";
    $("cGemini").textContent = c.gemini ? "Gemini: chave já configurada no servidor." : "Gemini: sem chave. Configure em Marketing → Ajustes → Conta Google PRO.";
    $("cModeloClaude").value = c.modeloClaude; $("cTeto").value = c.tetoClaude; $("cUsar").checked = c.usarClaude;
    $("cGasto").textContent = "Gasto estimado neste mês: US$ " + c.gastoClaude.toFixed(2) + " de US$ " + c.tetoClaude + ".";
    $("cNvidia").value = $("cClaude").value = "";
  }
  function salvarCerebro(form, corpo) {
    form.addEventListener("submit", function (e) {
      e.preventDefault(); aviso("");
      api("agentes/cerebros-salvar", corpo()).then(function (c) { pintarCerebro(c); aviso("Salvo."); }).catch(function (x) { aviso(x.message); });
    });
  }
  salvarCerebro($("formCerebro"), function () { var c = { ordem: $("cOrdem").value, modeloNvidia: $("cModeloNvidia").value.trim(), modeloGemini: $("cModeloGemini").value.trim() }; if ($("cNvidia").value) c.nvidia = $("cNvidia").value; return c; });
  salvarCerebro($("formClaude"), function () { var c = { modeloClaude: $("cModeloClaude").value, tetoClaude: $("cTeto").value, usarClaude: $("cUsar").checked }; if ($("cClaude").value) c.claude = $("cClaude").value; return c; });
  document.querySelector("[data-aba=cerebro]").addEventListener("click", function () { api("agentes/cerebros").then(pintarCerebro).catch(function (e) { aviso(e.message); }); });
  $("testarCerebros").addEventListener("click", function () {
    var b = this; b.disabled = true; aviso(""); $("testes").textContent = "Perguntando aos dois…";
    api("agentes/cerebros-testar").then(function (j) {
      lista("testes", j.testes.map(function (t) { return el("div", { classe: "item" }, [el("strong", { texto: t.cerebro === "nvidia" ? "NVIDIA" : "Gemini" }),
        el("div", { classe: "nota", texto: t.erro ? "Não respondeu: " + t.erro : "Começou em " + (t.comecou / 1000).toFixed(1) + " s, terminou em " + (t.total / 1000).toFixed(1) + " s" }), t.texto ? el("p", { texto: t.texto }) : null]); }), "");
    }).catch(function (e) { $("testes").textContent = ""; aviso(e.message); }).then(function () { b.disabled = false; });
  });
  $("novoPc").addEventListener("click", function () {
    aviso(""); api("pc/codigo").then(function (j) { $("codigo").textContent = j.codigo.slice(0, 4) + "-" + j.codigo.slice(4); $("caixaCodigo").hidden = false; }).catch(function (e) { aviso(e.message); });
  });
  $("formLogin").addEventListener("submit", function (e) {
    e.preventDefault(); aviso(""); senha = $("senha").value;
    atualizar().then(function () { $("senha").value = ""; try { localStorage.setItem(CHAVE, senha); } catch (x) { /* ok */ } }).catch(function (x) { aviso(x.message); });
  });
  document.querySelectorAll("[data-aba]").forEach(function (b) { b.addEventListener("click", function () {
    document.querySelectorAll("[data-aba]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });
    document.querySelectorAll("[data-vista]").forEach(function (v) { v.hidden = v.dataset.vista !== b.dataset.aba; });
  }); });
  if (location.hash === "#cerebro") document.querySelector("[data-aba=cerebro]").click();
  if (senha) atualizar().catch(function (e) { aviso(e.message); }); else mostrar(false);
})();
