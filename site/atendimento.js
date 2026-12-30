/* HERUPU — painel do atendimento: três funcionários, conversas, preços, agenda e ligação com o WhatsApp */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, CHAVE = "herupu-mkt-senha", senha = "", d = null, aberta = "", filtro = "todas", relogio = null, assinatura = "", preenchido = false;
  try { senha = localStorage.getItem(CHAVE) || ""; } catch (e) { /* sem armazenamento */ }
  var ETI = { novo: "NOVO", curioso: "SÓ CURIOSO", pronto: "PRONTO PRA FECHAR", cliente: "JÁ É CLIENTE" }, NOME = { comercial: "Comercial", negociacao: "Negociação", clientes: "Clientes" };
  var SEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"], COR = { comercial: "#39ff88", negociacao: "#ffd35c", clientes: "#5a97ff" };
  function el(t, a, f) {
    var n = document.createElement(t);
    Object.keys(a || {}).forEach(function (k) { if (a[k] === null || a[k] === undefined) return; if (k === "texto") n.textContent = a[k]; else if (k === "classe") n.className = a[k]; else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2), a[k]); else n.setAttribute(k, a[k]); });
    (f || []).forEach(function (x) { if (x) n.appendChild(x); }); return n;
  }
  function aviso(t) { $("aviso").textContent = t || ""; $("aviso").hidden = !t; }
  function api(rota, corpo) {
    return fetch("/api/atendimento/" + rota, { method: "POST", headers: { "Content-Type": "application/json", "x-herupu-senha": senha }, body: JSON.stringify(corpo || {}) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.status === 401) { senha = ""; try { localStorage.removeItem(CHAVE); } catch (e) { /* ok */ } mostrar(false); }
      if (!r.ok) throw new Error(j.erro || "Erro " + r.status); return j; }); });
  }
  function fazer(p, dito) { aviso(""); return p.then(function (j) { if (dito) aviso(dito); assinatura = ""; return atualizar().then(function () { return j; }); }).catch(function (e) { aviso(e.message); }); }
  function mostrar(s) { $("login").hidden = s; $("painel").hidden = !s; }
  function hora(iso) { return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Belem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  function boneco(cor) { // bonequinho simples de headset
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 48 48"); s.setAttribute("aria-hidden", "true");
    [["rect", { x: 10, y: 30, width: 28, height: 18, rx: 8, fill: cor }], ["circle", { cx: 24, cy: 18, r: 11, fill: "#e8b98c" }], ["path", { d: "M12 17a12 12 0 0 1 24 0l-4-4H16z", fill: "#12233f" }], ["path", { d: "M11 18a13 13 0 0 1 26 0", fill: "none", stroke: "#dfe9f7", "stroke-width": 2.5 }],
      ["rect", { x: 8, y: 16, width: 5, height: 9, rx: 2.5, fill: "#dfe9f7" }], ["rect", { x: 35, y: 16, width: 5, height: 9, rx: 2.5, fill: "#dfe9f7" }], ["circle", { cx: 20, cy: 18, r: 1.6, fill: "#12233f" }], ["circle", { cx: 28, cy: 18, r: 1.6, fill: "#12233f" }], ["path", { d: "M20 23q4 3 8 0", fill: "none", stroke: "#12233f", "stroke-width": 1.6 }]]
      .forEach(function (x) { var n = document.createElementNS("http://www.w3.org/2000/svg", x[0]); Object.keys(x[1]).forEach(function (k) { n.setAttribute(k, x[1][k]); }); s.appendChild(n); });
    return s;
  }
  function passa(c) { return filtro === "todas" || (filtro === "voce" ? c.precisa || c.rascunho : filtro === "sem" ? c.semResposta : c.etiqueta === filtro); }
  function pintar() {
    var z = d.whatsapp; $("ligacao").textContent = z.ligado ? "● LIGADO" : "○ DESLIGADO"; $("ligacao").dataset.estado = z.ligado ? "ligado" : "parado";
    $("time").textContent = ""; d.agentes.forEach(function (a) { $("time").appendChild(el("div", { classe: "func", "data-vivo": a.agora ? "sim" : "nao" }, [boneco(COR[a.id]), el("div", {}, [el("strong", { texto: a.nome }), el("span", { texto: a.agora ? a.agora.fazendo + " · " + a.agora.quem : a.conversas + (a.conversas === 1 ? " conversa" : " conversas") })])])); });
    var fs = [["todas", "Todas"], ["voce", "Precisam de você"], ["sem", "Sem resposta"], ["pronto", "Pronto pra fechar"], ["curioso", "Só curioso"], ["cliente", "Já é cliente"]], guarda = filtro;
    $("filtros").textContent = ""; fs.forEach(function (f) { filtro = f[0]; var n = d.conversas.filter(passa).length; $("filtros").appendChild(el("button", { type: "button", "aria-pressed": String(guarda === f[0]), texto: f[1] + " " + n, onclick: function () { filtro = f[0]; pintar(); } })); }); filtro = guarda;
    var l = $("lista"), v = d.conversas.filter(passa); l.textContent = ""; if (!v.length) l.appendChild(el("p", { classe: "nota", texto: "Nenhuma conversa aqui." }));
    v.forEach(function (c) { l.appendChild(el("button", { type: "button", classe: "linha", "aria-current": String(c.id === aberta), onclick: function () { aberta = c.id; assinatura = ""; $("duas").dataset.aberta = "sim"; pintar(); abrir(); } }, [
      el("div", { classe: "t" }, [el("span", { texto: c.nome }), el("time", { texto: c.ultima ? hora(c.ultima.em) : "" })]), el("div", { classe: "p", texto: c.ultima ? c.ultima.texto : "" }),
      el("span", { classe: "tag", "data-t": c.etiqueta, texto: ETI[c.etiqueta] }), c.precisa ? el("span", { classe: "tag", "data-t": "precisa", texto: "PRECISA DE VOCÊ" }) : c.rascunho ? el("span", { classe: "tag", texto: "RESPOSTA PRONTA" }) : c.pausado ? el("span", { classe: "tag", texto: "COM VOCÊ" }) : c.pensando ? el("span", { classe: "tag", texto: "ESCREVENDO…" }) : null])); });
    $("precos").textContent = ""; d.tabela.forEach(function (t) { $("precos").appendChild(el("div", { classe: "preco" }, [el("div", {}, [el("strong", { texto: t.nome }), el("div", { classe: "nota", texto: dinheiro(t.preco) + (t.inclui ? " · " + t.inclui : "") })]), el("button", { type: "button", classe: "apagar", texto: "Apagar", onclick: function () { fazer(api("tabela-excluir", { id: t.id })); } })])); });
    if (!d.tabela.length) $("precos").appendChild(el("p", { classe: "nota", texto: "Nenhum preço ainda. Cadastre os serviços que você mais vende." }));
    $("agenda").textContent = ""; d.agenda.forEach(function (a) { $("agenda").appendChild(el("div", { classe: "preco" }, [el("div", {}, [el("strong", { texto: hora(a.quando) + " · " + a.nome }), el("div", { classe: "nota", texto: a.servico })]), el("button", { type: "button", classe: "apagar", texto: "Desmarcar", onclick: function () { fazer(api("agenda-excluir", { id: a.id }), "Desmarcado aqui. Avise o cliente."); } })])); });
    if (!d.agenda.length) $("agenda").appendChild(el("p", { classe: "nota", texto: "Nenhum horário marcado." }));
    $("zapEstado").textContent = z.ligado ? "Ligado." : "Falta: " + [z.phoneId ? "" : "identificador do número", z.segredo ? "" : "chave secreta", z.token ? "" : "token"].filter(Boolean).join(", ") + "."; $("zapUrl").textContent = location.origin + "/api/whatsapp"; $("zapVer").textContent = z.verificar;
    if (!preenchido) { // só na primeira vez, para não apagar o que você está digitando
      preenchido = true; var c = d.config; $("modo").value = c.modo; $("regras").value = c.regras; $("aIni").value = c.inicio; $("aFim").value = c.fim; $("aDur").value = c.duracao; $("zFone").value = z.phoneId;
      SEM.forEach(function (n, i) { var k = el("input", { type: "checkbox", value: i }); k.checked = c.dias.indexOf(i) >= 0; var r = el("label", {}, [k]); r.appendChild(document.createTextNode(" " + n)); $("dias").appendChild(r); });
    }
  }
  function dinheiro(n) { return "R$ " + Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function cartao(id, msg) { var i = el("img", { alt: "Orçamento" }); api("orcamento", { id: id, msg: msg }).then(function (j) { i.src = "data:image/png;base64," + j.png; }).catch(function () { i.remove(); }); return i; }
  function abrir() {
    if (!aberta) return Promise.resolve();
    return api("conversa", { id: aberta }).then(function (j) {
      var c = j.conversa, r = c.rascunhoCompleto, a = JSON.stringify([c.id, c.msgs.length, r && r.em, c.precisa, c.pausado, c.pensando, c.etiqueta, c.agente]); if (a === assinatura) return; assinatura = a;
      var q = $("conversa"); q.textContent = "";
      q.appendChild(el("button", { type: "button", classe: "apagar", id: "voltar", texto: "‹ Conversas", onclick: function () { aberta = ""; $("duas").dataset.aberta = "nao"; pintar(); } }));
      q.appendChild(el("h2", { classe: "titulo-secao", texto: c.nome })); q.appendChild(el("p", { classe: "nota", texto: (c.canal === "whatsapp" ? "+" + c.fone : "Teste") + " · " + NOME[c.agente] + (c.resumo ? " · " + c.resumo : "") }));
      var t = el("div", { classe: "chat" }); c.msgs.forEach(function (m) { t.appendChild(el("div", { classe: "b", "data-de": m.de }, [el("span", { texto: m.texto }), m.orcamento ? cartao(c.id, m.id) : null, el("small", { texto: (m.de === "aecio" ? "Você · " : m.agente ? NOME[m.agente] + " · " : "") + hora(m.em) + (m.horario ? " · marcou " + hora(m.horario) : "") + (m.falhou ? " · " + m.falhou : "") })])); }); q.appendChild(t);
      if (c.precisa) q.appendChild(el("p", { classe: "precisa", texto: c.precisa })); if (!c.aberta) q.appendChild(el("p", { classe: "nota", texto: "Passaram 24 horas da última mensagem dele. Pelo WhatsApp oficial só dá para responder quando ele escrever de novo." }));
      if (r) {
        var x = el("textarea", { rows: 4, "aria-label": "Resposta preparada" }); x.value = r.texto; var env = el("button", { type: "button", classe: "botao principal", texto: "ENVIAR", onclick: function () { env.disabled = true; fazer(api("enviar", { id: c.id, rascunho: r.em, texto: x.value })).then(function () { env.disabled = false; }); } });
        q.appendChild(el("div", { classe: "rasc", "data-alerta": r.alertas.length ? "sim" : "nao" }, [el("p", { classe: "nota", texto: (r.retorno ? "Retorno sugerido por " : "Resposta preparada por ") + NOME[r.agente] + (r.horario ? ". Ao enviar, marca " + hora(r.horario) : "") }), x, r.orcamento ? cartao(c.id) : null,
          el("div", { classe: "fila" }, [env, el("button", { type: "button", classe: "botao", texto: "OUTRA RESPOSTA", onclick: function () { fazer(api("refazer", { id: c.id })); } }), el("button", { type: "button", classe: "botao", texto: "DESCARTAR", onclick: function () { fazer(api("descartar", { id: c.id })); } })])]));
      } else {
        if (c.pensando) q.appendChild(el("p", { classe: "nota", texto: NOME[c.agente] + " está escrevendo…" }));
        var y = el("textarea", { rows: 2, "aria-label": "Escrever para o cliente", placeholder: "Escrever você mesmo" }); q.appendChild(el("div", { classe: "rasc" }, [y, el("div", { classe: "fila" }, [el("button", { type: "button", classe: "botao", texto: "ENVIAR", onclick: function () { fazer(api("enviar", { id: c.id, texto: y.value })); } })])]));
      }
      q.appendChild(el("div", { classe: "fila" }, [el("button", { type: "button", classe: "botao", texto: c.pausado ? "DEVOLVER PARA ELES" : "ASSUMIR A CONVERSA", onclick: function () { fazer(api("assumir", { id: c.id, sim: !c.pausado })); } }),
        el("button", { type: "button", classe: "apagar", texto: "Apagar conversa", onclick: function () { if (confirm("Apagar esta conversa do HERUPU? Não dá para desfazer.")) { aberta = ""; $("duas").dataset.aberta = "nao"; q.textContent = ""; fazer(api("apagar", { id: c.id })); } } })]));
      t.scrollTop = t.scrollHeight;
    }).catch(function (e) { aviso(e.message); });
  }
  function atualizar() {
    clearTimeout(relogio);
    return api("estado").then(function (j) { d = j; mostrar(true); pintar(); return abrir(); }).catch(function (e) { if (senha) aviso(e.message); })
      .then(function () { if (senha) relogio = setTimeout(atualizar, document.hidden ? 20000 : 4000); });
  }
  function aba(nome) { document.querySelectorAll("[data-aba]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.aba === nome)); }); document.querySelectorAll("[data-vista]").forEach(function (v) { v.hidden = v.dataset.vista !== nome; }); }
  document.querySelectorAll("[data-aba]").forEach(function (b) { b.addEventListener("click", function () { aba(b.dataset.aba); }); });
  function form(id, f) { $(id).addEventListener("submit", function (e) { e.preventDefault(); f(this); }); }
  form("formLogin", function () { senha = $("senha").value; aviso(""); api("estado").then(function () { try { localStorage.setItem(CHAVE, senha); } catch (e) { /* ok */ } $("senha").value = ""; atualizar(); }).catch(function (e) { aviso(e.message); }); });
  form("formPreco", function (f) { fazer(api("tabela", { nome: $("pNome").value, preco: $("pPreco").value, inclui: $("pInclui").value }).then(function () { f.reset(); })); });
  form("formAgenda", function () { fazer(api("config", { dias: Array.prototype.filter.call($("dias").querySelectorAll("input"), function (i) { return i.checked; }).map(function (i) { return i.value; }), inicio: $("aIni").value, fim: $("aFim").value, duracao: $("aDur").value }), "Horários salvos."); });
  form("formModo", function () {
    var m = $("modo").value; if (m === "automatico" && d.config.modo !== m && !confirm("Eles vão responder seus clientes sem você conferir antes. Ligar?")) { $("modo").value = d.config.modo; return; }
    fazer(api("config", { modo: m, regras: $("regras").value }), "Salvo.");
  });
  form("formTeste", function (f) { api("testar", { texto: $("teste").value }).then(function (j) { f.reset(); aberta = j.id; assinatura = ""; $("duas").dataset.aberta = "sim"; aba("conversas"); return atualizar(); }).catch(function (e) { aviso(e.message); }); });
  form("formZap", function () { var c = { phoneId: $("zFone").value, segredo: $("zSeg").value, token: $("zTok").value }; $("zSeg").value = $("zTok").value = ""; aviso("Testando…"); api("whatsapp", c).then(function (j) { aviso(j.numero ? "WhatsApp ligado: " + j.numero : "Salvo."); return atualizar(); }).catch(function (e) { aviso(e.message); }); });
  if (senha) atualizar(); else mostrar(false);
})();
