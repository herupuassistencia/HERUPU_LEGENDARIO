/*
 * HERUPU Mobile — app de voz para celular (PWA).
 *
 * Estados:  parado → vigia (esperando palmas/frase) → acordando (música + saudação)
 *           → ouvindo (comando) → pensando (cérebro) → falando → ouvindo ... → vigia
 *
 * Limite do navegador: a escuta só funciona com o app ABERTO e a tela LIGADA.
 * O app pede para a tela não apagar enquanto está em vigia.
 */
(function () {
  "use strict";
  var N = window.HerupuNucleo;
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------------ configuração
  var PADRAO = {
    nome: "HERUPU",
    frase: "herupu",
    saudacao: "Sim, Aécio. O que posso lhe ajudar?",
    negocio: "Herupu Assistência: energia solar em Macapá e em todo o Amapá (interior com preço diferenciado). " +
      "Concessionária: CEA Equatorial. Nunca prometa conta zerada: existe taxa mínima, Fio B e iluminação pública.",
    cerebro: "gemini",
    chave: "",
    modelo: "gemini-flash-lite-latest",
    servidor: "",
    modo: "ambos",
    sensibilidade: 5,
    pausaFala: 2.2, // segundos de silêncio até ele responder
    voz: "padrao",
    conversa: "aovivo",
    haUrl: "",
    haToken: "",
    modeloAoVivo: "gemini-3.8-live",
    vozAoVivo: "Algenib",
    bibliaVersao: "almeida"
  };
  var cfg = carregar();

  function carregar() {
    try { return Object.assign({}, PADRAO, JSON.parse(localStorage.getItem("herupu.cfg") || "{}")); }
    catch (e) { return Object.assign({}, PADRAO); }
  }
  function salvar() {
    try { localStorage.setItem("herupu.cfg", JSON.stringify(cfg)); } catch (e) { /* armazenamento bloqueado */ }
  }
  // sensibilidade 1..10 → energia mínima da palma (10 = mais sensível)
  function energiaDaSensibilidade(s) { return [0.30, 0.22, 0.16, 0.12, 0.09, 0.07, 0.055, 0.045, 0.035, 0.028][10 - s] || 0.09; }

  // ------------------------------------------------------------------ estado e tela
  var estado = "parado";
  var historico = []; // [{papel:'user'|'model', texto}]
  // HERUPU instalado no Windows (HERUPU.exe): a mesma tela, em janela própria
  var APP = window.chrome && window.chrome.webview && window.chrome.webview.postMessage ? window.chrome.webview : null;
  function paraOPrograma(m) { if (APP) try { APP.postMessage(JSON.stringify(m)); } catch (e) { /* ok */ } }
  function mudarEstado(novo) {
    estado = novo;
    var nomes = { parado: "Parado", vigia: "Escutando", acordando: "Acordando", ouvindo: "Ouvindo", pensando: "Pensando", falando: "Falando" };
    $("estado").textContent = (novo === "parado" ? "○ " : "● ") + (nomes[novo] || novo);
    $("estado").dataset.estado = novo;
    $("reator").dataset.estado = novo;
    if (NAT) nativo("estado", { estado: novo }).catch(function () { /* ok */ });
    var ef = $("esferaFlutuante");
    if (ef) { ef.dataset.estado = novo; ef.setAttribute("aria-label", "HERUPU: " + (nomes[novo] || novo) + ". Toque para falar; dois toques voltam ao assistente"); }
    paraOPrograma({ estado: novo });
    if (novo === "ouvindo" && $("esferaFala")) $("esferaFala").textContent = "Pode falar"; else if (novo === "vigia" || novo === "parado") $("esferaFala").textContent = "";
    document.title = (novo === "parado" ? "" : "● ") + cfg.nome;
    $("reatorTexto").textContent = novo === "parado" ? "Toque para ligar" : novo === "vigia" ? "Diga “" + cfg.frase + "”" : nomes[novo];
    var aoVivo = window.HerupuAoVivo && window.HerupuAoVivo.ativo();
    $("botaoFalar").textContent = aoVivo ? "ENCERRAR CONVERSA" : novo === "falando" ? "INTERROMPER" : novo === "ouvindo" ? "PODE FALAR" : "FALAR AGORA";
    $("botaoFalar").dataset.ativo = aoVivo ? "sim" : "nao";
  }
  function aviso(texto) {
    $("aviso").textContent = texto || "";
    $("aviso").hidden = !texto;
  }
  function adicionarMensagem(quem, texto, extra) {
    var li = document.createElement("li");
    li.className = quem === "eu" ? "eu" : "ia";
    var rot = document.createElement("span");
    rot.className = "quem";
    rot.textContent = quem === "eu" ? "Você" : cfg.nome;
    li.appendChild(rot);
    if ($("esferaFala") && texto) $("esferaFala").textContent = (quem === "eu" ? "Você: " : "") + texto; // acompanha a conversa em qualquer tela
    var no = document.createTextNode(texto);
    li.appendChild(no);
    if (extra && extra.imagem) { var img = document.createElement("img"); img.src = extra.imagem; img.alt = "Foto enviada"; li.appendChild(img); }
    if (extra && extra.link) {
      var a = document.createElement("a"); a.href = extra.link; a.textContent = " Abrir"; a.target = "_blank"; a.rel = "noopener";
      li.appendChild(a);
    }
    var lista = $("conversa");
    lista.appendChild(li);
    while (lista.children.length > 30) lista.removeChild(lista.firstChild);
    li.scrollIntoView({ block: "end", behavior: "smooth" });
    return no;
  }
  function aplicarIdentidade() {
    var n = $("nomeAssistente"); if (n) n.textContent = cfg.nome.toUpperCase();
    var fd = $("fraseDica"); if (fd) fd.textContent = "“" + cfg.frase + "”"; // pode não existir (texto da tela mudou)
    document.title = cfg.nome;
  }

  // ------------------------------------------------------------------ áudio de entrada (palmas + nível)
  var audioCtx = null, fluxo = null, processador = null, detector = null, nivelAtual = 0;

  function iniciarMicrofone() {
    if (fluxo) return Promise.resolve();
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    }).then(function (s) {
      fluxo = s;
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var fonte = audioCtx.createMediaStreamSource(s);
      processador = audioCtx.createScriptProcessor(1024, 1, 1);
      detector = new N.DetectorPalmas({ taxaAmostragem: audioCtx.sampleRate, energiaMinima: energiaDaSensibilidade(cfg.sensibilidade) });
      processador.onaudioprocess = function (e) {
        var dados = e.inputBuffer.getChannelData(0);
        var ativou = detector.processarBloco(dados);
        nivelAtual = nivelAtual * 0.7 + detector.ultimoRms * 0.3;
        if (ativou && estado === "vigia" && cfg.modo !== "voz") acordar("2 palmas");
      };
      fonte.connect(processador);
      processador.connect(audioCtx.destination); // necessário para o processador rodar (sai em silêncio)
    });
  }
  function pararMicrofone() {
    if (processador) { processador.disconnect(); processador.onaudioprocess = null; processador = null; }
    if (fluxo) { fluxo.getTracks().forEach(function (t) { t.stop(); }); fluxo = null; }
  }

  // ------------------------------------------------------------------ app Android (APK): recursos do celular
  var CAP = window.Capacitor;
  var NAT = CAP && CAP.isNativePlatform && CAP.isNativePlatform()
    ? (CAP.registerPlugin ? CAP.registerPlugin("HerupuNativo") : CAP.Plugins && CAP.Plugins.HerupuNativo) : null;
  // No navegador (celular/PC), a conversa "ao vivo" do Google usa OUTRA voz (Algenib) e costuma falhar
  // sem o app nativo. Então, no navegador, usamos sempre o modo por turnos, com a voz natural do Antonio
  // (a mesma do PC) e sem a escuta contínua que fica "piscando" o microfone.
  if (!NAT) cfg.conversa = "turnos";
  // no APK, pede a permissão do microfone ao Android antes de o app começar a ouvir
  function permissaoMicrofone() {
    if (!NAT || !NAT.requestPermissions) return Promise.resolve(true);
    return NAT.requestPermissions({ permissions: ["microfone"] })
      .then(function (r) { return !r || r.microfone === "granted"; })
      .catch(function () { return true; });
  }
  function nativo(metodo, args) {
    if (!NAT || !NAT[metodo]) return Promise.reject(new Error("recurso disponível só no app Android"));
    return NAT[metodo](args || {});
  }

  // ------------------------------------------------------------------ reconhecimento de voz
  var Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  var recVigia = null, recComando = null, vozDeVigiaFalhou = false;

  // o Android costuma escrever "herupu" de outros jeitos: aceita os parecidos (nunca "grupo")
  function frasesDeChamada() {
    return N.normalizar(cfg.frase) === "herupu" ? ["herupu", "herupo", "erupu", "erupo", "heru pu", "eru pu"] : [cfg.frase];
  }
  function iniciarVigiaDeVoz() {
    if (NAT) { // no APK, quem ouve a palavra/palmas é SEMPRE o Android nativo (nunca a escuta contínua da web, que fica piscando o microfone)
      if (cfg.modo !== "palmas") nativo("vigiaPalavra", { ligar: true, frases: frasesDeChamada() }).catch(function () { /* ok */ });
      return;
    }
    if (!NAT) return; // navegador: SEM escuta contínua (sem modo Alexa). O usuário toca na esfera para falar.
    // eslint-disable-next-line no-unreachable
    if (!Reconhecimento || vozDeVigiaFalhou || recVigia) return;
    var r = new Reconhecimento();
    r.lang = "pt-BR"; r.continuous = true; r.interimResults = true;
    r.onresult = function (e) {
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (N.fraseBate(e.results[i][0].transcript, [cfg.frase], 0.75)) { acordar("voz"); return; }
      }
    };
    r.onerror = function (e) {
      if (e.error === "audio-capture" || e.error === "not-allowed" || e.error === "service-not-allowed") {
        vozDeVigiaFalhou = true;
        aviso(cfg.modo === "voz"
          ? "Este celular não liberou a frase de ativação. Use as palmas ou o botão do microfone."
          : "A frase de ativação não funcionou junto com as palmas neste celular. As palmas continuam ativas.");
      }
    };
    r.onend = function () { recVigia = null; if (estado === "vigia") setTimeout(iniciarVigiaDeVoz, 300); };
    try { r.start(); recVigia = r; } catch (e) { recVigia = null; }
  }
  function pararVigiaDeVoz() {
    if (NAT) nativo("vigiaPalavra", { ligar: false }).catch(function () { /* ok */ });
    if (recVigia) { var r = recVigia; recVigia = null; r.onend = null; try { r.abort(); } catch (e) { /* já parado */ } }
  }

  // ouve UMA frase e devolve o texto ("" se ninguém falou)
  var erroMicrofone = "", errosSeguidos = 0, tempoAteOuvir = 9999, ultimasFalas = []; // [{ texto, em }]
  function anotarFala(t) { ultimasFalas.push({ texto: N.normalizar(t), em: Date.now() }); ultimasFalas = ultimasFalas.slice(-8); }
  // o microfone pegou a própria voz do HERUPU? (isso faz ele conversar sozinho)
  // resposta curta que repete uma opção ("um do zero") só conta como eco se veio colada no fim da fala dele
  function ehEco(t) {
    var ps = N.normalizar(t).split(" ").filter(Boolean);
    var dito = " " + ultimasFalas.filter(function (f) { return Date.now() - f.em < 40000; }).map(function (f) { return f.texto; }).join(" ") + " ";
    if (ps.length < 5) return tempoAteOuvir < 700 && dito.indexOf(" " + ps.join(" ") + " ") >= 0;
    return ps.filter(function (p) { return dito.indexOf(" " + p + " ") >= 0; }).length / ps.length >= 0.85;
  }
  var AVISOS_MIC = { "not-allowed": "O microfone está bloqueado para este site. Toque no cadeado, ao lado do endereço, e libere o microfone.", "service-not-allowed": "Este navegador não liberou o reconhecimento de voz. Use o Google Chrome.",
    "audio-capture": "Não achei o microfone. Confira se ele está ligado e se outro programa não está usando.", aborted: "Outra aba ou programa está usando o reconhecimento de voz. Deixe só uma aba do HERUPU aberta.", network: "O reconhecimento de voz do navegador ficou sem internet." };
  // ---- ouvido próprio (ouvido.js): sempre atento, sem botão. Diga "Herupu" e fale. O botão ESCUTA desliga.
  var OUV = window.HerupuOuvido, esperandoFrase = null, relogioConversa = null, avisouOuvido = 0;
  function podeOuvir() { return !NAT && cfg.cerebro === "servidor" && !!senhaPainel() && !!OUV; }
  function chamou(texto) { // devolve o que veio depois do nome, ou null se não chamou
    var ps = String(texto).split(/\s+/), alvo = N.normalizar(cfg.frase).split(" "), nome = alvo[0] === "herupu", alvos = nome ? ["herupu", "erupu", "erupo", "irupu"] : [alvo.join(" ")];
    for (var i = 0; i < Math.min(ps.length, 6); i++) for (var n = nome ? 1 : alvo.length; n <= Math.max(2, alvo.length); n++) {
      var t = N.normalizar(ps.slice(i, i + n).join(" ")); if (nome) t = t.replace(/ /g, "");
      if (/^(grupos?|europa|europeu)$/.test(t)) continue;
      // pelo som: "Zerupu", "Terupo", "Serrupu"... Em pedaços ("zero pu") só quando a frase é curta, para não acordar à toa
      var som = t.replace(/o/g, "u").replace(/l/g, "r").replace(/([a-z])\1+/g, "$1");
      if (nome && /^[hsztgj]?[ea]rupu/.test(som) && (n === 1 || i === 0 && ps.length <= 3) && !/\bpor|\bpov|\bpont|\bpou/.test(N.normalizar(ps.slice(i, i + n).join(" ")))) return ps.slice(i + n).join(" ").replace(/^[\s,.!?]+/, "");
      if (alvos.some(function (a) { return N.semelhanca(t, a) >= 0.8; })) return ps.slice(i + n).join(" ").replace(/^[\s,.!?]+/, "");
    }
    return null;
  }
  function ligarOuvido() {
    if (OUV.ativo()) return Promise.resolve();
    return OUV.ligar({
      senha: senhaPainel,
      nivel: function (v) { if (estado !== "falando") nivelAtual = nivelAtual * 0.6 + v * 0.9; },
      falando: function () { return estado === "falando"; },
      comecou: function (porCima) { clearTimeout(relogioConversa); clearTimeout(relogioResposta); if (porCima && audioFala) audioFala.pause(); }, // você falou por cima: ele se cala para ouvir
      nada: function () {
        if (estado === "falando") { if (!OUV.ocupado()) continuarFala(); return; }
        if (dito !== null) { agendarResposta(); return; }
        if (estado === "ouvindo" && emConversa && falasPendentes.length) conversar(); else prazoConversa();
      },
      frase: fraseOuvida,
      erro: function (e) {
        if (e.status === 401) { OUV.desligar(); mudarEstado("parado"); pintarEscuta(); aviso("Entre de novo na tela Equipe com a senha."); return; }
        if (!OUV.ativo()) { mudarEstado("parado"); pintarEscuta(); }
        if (Date.now() - avisouOuvido > 20000) { avisouOuvido = Date.now(); aviso("Não consegui entender agora: " + e.message + "."); }
      }
    }).then(function () { aviso(""); pintarEscuta(); });
  }
  function continuarFala() { if (estado === "falando" && audioFala && audioFala.paused && !audioFala.ended) audioFala.play().catch(function () { /* ok */ }); }
  function prazoConversa() { // 45 s sem você falar: volta a esperar o nome
    clearTimeout(relogioConversa);
    if (emConversa && estado === "ouvindo") relogioConversa = setTimeout(function () { if (estado === "ouvindo") { emConversa = false; mudarEstado("vigia"); } }, 45000);
  }
  // Junta tudo o que você diz, mesmo com pausas para respirar ou pensar, e só responde depois de um silêncio de verdade.
  var dito = null, acordouAgora = false, fimDaFala = 0, relogioResposta = null;
  var FALTA = " e ou mas que de do da dos das para pra pro com por porque entao tipo assim um uma o a os as no na em se quando como eu ele meu minha quero preciso ai ne tambem ";
  function palavras(t) { return N.normalizar(t || "").split(" ").filter(Boolean); }
  function juntar(texto, fim) { dito = ((dito || "") + " " + texto).trim(); fimDaFala = fim || Date.now(); agendarResposta(); }
  function agendarResposta() {
    clearTimeout(relogioResposta);
    if (dito === null || estado !== "ouvindo") return;
    var ps = palavras(dito), pausa = (Number(cfg.pausaFala) || 2.2) * 1000;
    if (acordouAgora && !ps.length) pausa = Math.min(pausa, 1500); // só disse o nome
    else if (/\?$/.test(dito)) pausa = Math.min(pausa, 1600); // pergunta completa: responde mais rápido
    else if (/(,|\.\.\.|…)$/.test(dito) || FALTA.indexOf(" " + ps[ps.length - 1] + " ") >= 0) pausa += 1500; // a ideia ficou no meio
    relogioResposta = setTimeout(function () {
      if (dito === null || estado !== "ouvindo" || OUV.ocupado()) return; // ainda falando: a próxima frase agenda de novo
      var t = dito, chamado = acordouAgora; dito = null; acordouAgora = false;
      if (esperandoFrase) { var ok = esperandoFrase; esperandoFrase = null; ok(t); return; }
      if (chamado && palavras(t).length < 2) { mudarEstado("falando"); falar(cfg.saudacao).then(conversar); return; }
      responder(t);
    }, Math.max(250, pausa - (Date.now() - fimDaFala)));
  }
  function fraseOuvida(texto, porCima, fim) {
    if (estado === "falando") { // você falou por cima, ou continuou quando ele ia responder
      tempoAteOuvir = porCima ? 0 : 9999;
      if (ehEco(texto) || N.normalizar(texto).length < 3) { continuarFala(); return; }
      var antes = dito; dito = ((antes || "") + " " + texto).trim(); fimDaFala = fim; calar(); return; // a resposta anterior fecha e ele volta a ouvir
    }
    if (esperandoFrase && estado !== "ouvindo") { var ok = esperandoFrase; esperandoFrase = null; ok(texto); return; }
    if (pilotoAtivo && palavras(texto).length <= 5 && /\b(para|pare|parar|cancela|cancelar|chega)\b/.test(N.normalizar(texto))) { // "Pare": solta o mouse, sem precisar do nome
      adicionarMensagem("eu", texto); apiAgentes("parar").catch(function () { /* Esc também para */ }); return;
    }
    if (estado === "vigia" || estado === "parado") {
      var resto = chamou(texto);
      if (resto === null) return; // conversa da sala: ignora e não mostra
      emConversa = true; aviso(""); acordouAgora = true; mudarEstado("ouvindo"); juntar(resto, fim); return;
    }
    if (estado === "ouvindo") { tempoAteOuvir = 9999; if (ehEco(texto)) { agendarResposta(); prazoConversa(); return; } juntar(texto, fim); return; }
    if (estado === "pensando" && emConversa) { dito = ((dito || "") + " " + texto).trim(); fimDaFala = fim; } // completou a ideia enquanto ele pensava
  }
  function responder(texto) {
    if (palavrasDeDescanso.test(texto) && texto.split(" ").length <= 5) {
      adicionarMensagem("eu", texto); emConversa = false; mudarEstado("falando");
      falar("Beleza. É só me chamar.").then(voltarAVigia); return;
    }
    processar(texto, null).then(function () { if (emConversa) conversar(); });
  }
  function pintarEscuta() {
    var b = $("botaoEscuta"), l = podeOuvir() && OUV.ativo();
    b.hidden = !podeOuvir(); b.textContent = l ? "DESLIGAR ESCUTA" : "LIGAR ESCUTA"; b.dataset.ativo = l ? "sim" : "nao";
  }
  function alternarEscuta(ligar) {
    cfg.sempreOuvindo = ligar; salvar();
    if (!ligar) { OUV.desligar(); clearTimeout(relogioConversa); clearTimeout(relogioResposta); emConversa = false; dito = null; acordouAgora = false; calar(); mudarEstado("parado"); pintarEscuta(); return Promise.resolve(); }
    return ligarOuvido().then(function () { if (!emConversa) mudarEstado("vigia"); })
      .catch(function (e) { mudarEstado("parado"); pintarEscuta(); aviso(AVISOS_MIC[e.name === "NotAllowedError" ? "not-allowed" : "audio-capture"]); });
  }
  function ouvirUmaFrase(limiteMs) {
    if (podeOuvir() && OUV.ativo()) return new Promise(function (ok) { esperandoFrase = ok; setTimeout(function () { if (esperandoFrase === ok) { esperandoFrase = null; ok(""); } }, (limiteMs || 12000) + 6000); });
    erroMicrofone = "";
    if (NAT && !Reconhecimento) {
      marcarMicrofone(true);
      return nativo("ouvir").then(function (r) { marcarMicrofone(false); return String((r && r.texto) || "").trim(); })
        .catch(function () { marcarMicrofone(false); return ""; });
    }
    return new Promise(function (resolver) {
      if (!Reconhecimento) { aviso("Este navegador não reconhece voz. Use o Chrome no Android ou digite."); resolver(""); return; }
      if (recComando) { try { recComando.abort(); } catch (e) { /* ok */ } recComando = null; } // libera uma escuta anterior
      var r = new Reconhecimento(), finalTexto = "", parcial = "", terminou = false, falou = false;
      // escuta contínua: deixa a pessoa falar devagar e em frases longas sem ser cortada
      r.lang = "pt-BR"; r.continuous = true; r.interimResults = true;
      var ESPERA_INICIO = limiteMs || 12000; // tempo para a 1ª fala começar
      var PAUSA_FIM = 1500;                   // silêncio (ms) que entende que você terminou de falar (menor = responde mais rápido)
      var MAX_TOTAL = 45000;                  // trava de segurança
      var inicioEscuta = Date.now(), tInicio = null, tPausa = null, tMax = null;
      function encerrar() { try { r.stop(); } catch (e) { /* ok */ } }
      function finalizar() {
        if (terminou) return; terminou = true;
        clearTimeout(tInicio); clearTimeout(tPausa); clearTimeout(tMax);
        recComando = null; marcarMicrofone(false);
        resolver((finalTexto + " " + parcial).trim());
      }
      // frase já fechada pelo navegador: responde mais rápido; no meio de uma ideia, espera mais
      function adiarFim() { clearTimeout(tPausa); tPausa = setTimeout(encerrar, !parcial.trim() && finalTexto.trim().split(" ").length > 2 ? 900 : PAUSA_FIM); }
      r.onresult = function (e) {
        var f = "", p = "";
        for (var i = 0; i < e.results.length; i++) {
          var seg = (e.results[i][0] && e.results[i][0].transcript) || "";
          if (e.results[i].isFinal) f += seg + " "; else p += seg;
        }
        finalTexto = f; parcial = p;
        if (!falou && (f.trim() || p.trim())) { falou = true; tempoAteOuvir = Date.now() - inicioEscuta; clearTimeout(tInicio); } // começou a falar
        adiarFim(); // enquanto fala, adia o encerramento
      };
      r.onerror = function (e) { erroMicrofone = e.error || "erro"; };
      r.onend = finalizar;
      tInicio = setTimeout(encerrar, ESPERA_INICIO); // ninguém falou: desiste
      tMax = setTimeout(encerrar, MAX_TOTAL);
      var tentou = false;
      function comecar() {
        try { r.start(); recComando = r; marcarMicrofone(true); }
        catch (e) { if (!tentou) { tentou = true; setTimeout(comecar, 400); } else resolver(""); } // reinicia se o microfone ainda estava ocupado
      }
      comecar();
    });
  }
  function marcarMicrofone(ativo) { $("botaoFalar").dataset.ativo = ativo ? "sim" : "nao"; }

  // ------------------------------------------------------------------ voz de saída
  function vozEscolhida() {
    var vozes = speechSynthesis.getVoices();
    return vozes.find(function (v) { return v.voiceURI === cfg.voz; }) ||
      vozes.find(function (v) { return /pt[-_]BR/i.test(v.lang); }) ||
      vozes.find(function (v) { return /^pt/i.test(v.lang); }) || null;
  }
  // Voz natural (neural) vinda do servidor HERUPU; se não houver, usa a voz do aparelho.
  var vozNaturalFalhou = 0, audioFala = null;
  function urlVozNatural() {
    if (cfg.cerebro !== "servidor" || !cfg.servidor || Date.now() - vozNaturalFalhou < 30000) return null; // falhou: tenta de novo em 30 s
    return /\/api\/chat\/?$/.test(cfg.servidor) ? cfg.servidor.replace(/\/api\/chat\/?$/, "/api/falar") : null;
  }
  // ---- voz da inteligência (a mesma do PC: Gemini, voz Algenib), com a chave do Google
  var VOZES_IA = [["Algenib", "Algenib: a mesma do PC"], ["Charon", "Charon: informativa"], ["Orus", "Orus: firme"],
    ["Puck", "Puck: animada"], ["Sadaltager", "Sadaltager: experiente"], ["Kore", "Kore: feminina e firme"], ["Sulafat", "Sulafat: calorosa"]];
  var modeloVoz = null, vozIaFalhou = 0, fonteVoz = null, ctxVoz = null, falaAtual = 0;
  var VOZES_SERVIDOR = [["padrao", "HERUPU: a melhor para o servidor"], ["alex", "Alex: mais natural"], ["faber", "Faber: mais rápida"], ["antonio", "Antonio (Microsoft): pode falhar"]];
  // pelo servidor, voz "gemini:" não existe: cai na padrão (antes virava a voz robótica do aparelho)
  function vozPadrao(v) { return !v || VOZES_SERVIDOR.some(function (x) { return x[0] === v; }) || /^gemini:/.test(v) && (cfg.cerebro === "servidor" || v === "gemini:Algenib" && !cfg.vozEscolhida); }
  function vozDaIA() {
    var v = vozPadrao(cfg.voz) ? (urlVozNatural() ? null : "gemini:Algenib") : cfg.voz;
    if (!v || v.indexOf("gemini:") !== 0 || cfg.cerebro !== "gemini" || !cfg.chave) return null;
    if (vozIaFalhou && Date.now() - vozIaFalhou < 10 * 60 * 1000) return null; // limite atingido: tenta de novo em 10 min
    return v.slice(7);
  }
  function acharModeloVoz() {
    if (modeloVoz) return Promise.resolve(modeloVoz);
    try { var g = localStorage.getItem("herupu.modeloVoz"); if (g) { modeloVoz = g; return Promise.resolve(g); } } catch (e) { /* ok */ }
    return fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": cfg.chave } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var nomes = (j.models || []).filter(function (m) {
          return /tts/i.test(m.name) && (m.supportedGenerationMethods || []).indexOf("generateContent") >= 0;
        }).map(function (m) { return m.name.replace(/^models\//, ""); });
        nomes.sort(function (a, b) { return (/flash/.test(b) - /flash/.test(a)) || (/preview/.test(a) - /preview/.test(b)) || b.localeCompare(a); });
        if (!nomes.length) throw new Error("sem modelo de voz");
        modeloVoz = nomes[0];
        try { localStorage.setItem("herupu.modeloVoz", modeloVoz); } catch (e) { /* ok */ }
        return modeloVoz;
      });
  }
  function gerarAudioIA(texto, voz) {
    return acharModeloVoz().then(function (modelo) {
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(modelo) + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.chave },
        body: JSON.stringify({
          contents: [{ parts: [{ text: limparParaFala(texto) }] }],
          generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } }
        })
      });
    }).then(function (r) {
      return r.json().then(function (j) {
        if (r.status === 404) { modeloVoz = null; try { localStorage.removeItem("herupu.modeloVoz"); } catch (e) { /* ok */ } }
        if (!r.ok) throw new Error((j.error && j.error.message) || "voz " + r.status);
        var parte = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [])
          .filter(function (p) { return p.inlineData || p.inline_data; })[0];
        var dados = parte && (parte.inlineData || parte.inline_data);
        if (!dados) throw new Error("sem áudio");
        var taxa = Number((/rate=(\d+)/.exec(dados.mimeType || dados.mime_type || "") || [])[1]) || 24000;
        var bin = atob(dados.data), n = bin.length >> 1, amostras = new Float32Array(n);
        for (var i = 0; i < n; i++) { var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; amostras[i] = v / 32768; }
        return { amostras: limparFimDoAudio(amostras, taxa), taxa: taxa };
      });
    });
  }
  // tira símbolos que a voz leria em voz alta
  function limparParaFala(t) {
    return String(t || "").replace(/[*_#`>~|\[\]{}]/g, " ").replace(/https?:\/\/\S+/g, "")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/\s+/g, " ").trim();
  }
  // corta o chiado ("rádio desligando") que às vezes vem depois da última palavra
  function limparFimDoAudio(a, taxa) {
    var janela = Math.round(taxa * 0.02), n = Math.floor(a.length / janela), ultimaVoz = -1, picoGeral = 0;
    var rms = new Float32Array(n), zcr = new Float32Array(n);
    for (var j = 0; j < n; j++) {
      var soma = 0, cruz = 0, ini = j * janela;
      for (var k = ini; k < ini + janela; k++) { soma += a[k] * a[k]; if (k > ini && (a[k] >= 0) !== (a[k - 1] >= 0)) cruz++; }
      rms[j] = Math.sqrt(soma / janela); zcr[j] = cruz / janela;
      if (rms[j] > picoGeral) picoGeral = rms[j];
    }
    // "voz" = trecho com volume e frequência de fala (o chiado tem muitas oscilações)
    for (j = n - 1; j >= 0; j--) if (rms[j] > picoGeral * 0.08 && zcr[j] < 0.22) { ultimaVoz = j; break; }
    if (ultimaVoz < 0) return a;
    var fim = Math.min(a.length, (ultimaVoz + 1) * janela + Math.round(taxa * 0.18)); // deixa o final das palavras (ex.: "s")
    var saida = a.slice(0, fim), suave = Math.min(saida.length, Math.round(taxa * 0.08));
    for (var i = 0; i < suave; i++) saida[saida.length - 1 - i] *= i / suave;           // termina sem estalo
    var entrada = Math.min(saida.length, Math.round(taxa * 0.01));
    for (i = 0; i < entrada; i++) saida[i] *= i / entrada;
    return saida;
  }
  function tocarAmostras(a, minhaFala) {
    return new Promise(function (resolver) {
      if (minhaFala !== falaAtual) { resolver(); return; }
      ctxVoz = ctxVoz || audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctxVoz.state === "suspended") ctxVoz.resume();
      var buf = ctxVoz.createBuffer(1, a.amostras.length, a.taxa);
      buf.getChannelData(0).set(a.amostras);
      var src = ctxVoz.createBufferSource();
      src.buffer = buf; src.connect(ctxVoz.destination);
      src.onended = function () { if (fonteVoz === src) fonteVoz = null; resolver(); };
      fonteVoz = src; src.start();
    });
  }
  // divide textos longos em partes (menos pedidos e começa a falar mais rápido)
  function partesDoTexto(texto) {
    var frases = String(texto).match(/[^.!?;]+[.!?;]*\s*/g) || [texto], partes = [], atual = "";
    frases.forEach(function (f) { if ((atual + f).length > 900 && atual) { partes.push(atual); atual = ""; } atual += f; });
    if (atual.trim()) partes.push(atual);
    return partes;
  }
  function falarIA(texto, voz) {
    var minhaFala = ++falaAtual, partes = partesDoTexto(texto), i = 0;
    var proximo = gerarAudioIA(partes[0], voz);
    function seguinte() {
      if (minhaFala !== falaAtual || i >= partes.length) return Promise.resolve();
      var atual = proximo; i++;
      if (i < partes.length) proximo = gerarAudioIA(partes[i], voz); // já prepara a próxima parte
      return atual.then(function (a) { return tocarAmostras(a, minhaFala); }).then(seguinte);
    }
    return seguinte().catch(function (e) {
      if (minhaFala !== falaAtual) return;
      vozIaFalhou = Date.now();
      if (!falarIA.avisou) { falarIA.avisou = true; aviso("A voz da inteligência atingiu o limite grátis de agora. Usando a voz do celular por alguns minutos."); }
      return falarAparelho(partes.slice(Math.max(0, i - 1)).join(" "));
    });
  }

  function falar(texto) {
    if (texto) anotarFala(texto);
    var vozIa = texto ? vozDaIA() : null;
    if (vozIa) return falarIA(texto, vozIa);
    var vozDoCelular = cfg.voz && !vozPadrao(cfg.voz) && cfg.voz.indexOf("gemini:") !== 0;
    var url = vozDoCelular ? null : urlVozNatural();
    if (!url || !texto) return falarAparelho(texto);
    return falarServidor(texto, url);
  }
  // divide em frases curtas (~220 caracteres) para começar a falar a 1ª enquanto gera as próximas
  function partesParaVoz(texto) {
    var frases = String(texto).match(/[^.!?;:]+[.!?;:]*\s*/g) || [texto], partes = [], atual = "";
    frases.forEach(function (f) { if ((atual + f).length > 500 && atual) { partes.push(atual); atual = ""; } atual += f; });
    if (atual.trim()) partes.push(atual);
    return partes;
  }
  function pedirAudioServidor(url, texto) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: texto, voz: VOZES_SERVIDOR.some(function (x) { return x[0] === cfg.voz; }) && cfg.voz !== "padrao" ? cfg.voz : "" }) })
      .then(function (r) { if (!r.ok) throw new Error("voz " + r.status); return r.blob(); });
  }
  function tocarBlob(blob, minhaFala) {
    return new Promise(function (resolver) {
      if (minhaFala !== falaAtual) { resolver(); return; }
      if (audioFala) { try { audioFala.pause(); } catch (e) { /* ok */ } }
      audioFala = new Audio(URL.createObjectURL(blob));
      audioFala.onended = function () { resolver(); };
      audioFala.onerror = function () { resolver(); };
      if (OUV && OUV.ativo()) {
        if (dito !== null) { resolver(); calar(); return; }   // você completou a ideia: refaz a resposta
        if (OUV.ocupado()) return;                             // você ainda está falando: espera (continuarFala solta o áudio)
      }
      audioFala.play().catch(function () { resolver(); });
    });
  }
  function falarServidor(texto, url) {
    var minhaFala = ++falaAtual, partes = partesParaVoz(texto), i = 0;
    var proximo = pedirAudioServidor(url, partes[0]);          // já pede a 1ª frase
    function seguinte() {
      if (minhaFala !== falaAtual || i >= partes.length) return Promise.resolve();
      var atual = proximo; i++;
      if (i < partes.length) proximo = pedirAudioServidor(url, partes[i]); // adianta a próxima enquanto toca a atual
      return atual.then(function (blob) { return tocarBlob(blob, minhaFala); }).then(seguinte);
    }
    return seguinte().catch(function () {
      if (minhaFala !== falaAtual) return;
      vozNaturalFalhou = Date.now();
      return falarAparelho(partes.slice(Math.max(0, i - 1)).join(" "));
    });
  }
  function falarAparelho(texto) {
    return new Promise(function (resolver) {
      if (!("speechSynthesis" in window) || !texto) { resolver(); return; }
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(texto);
      var v = vozEscolhida(); if (v) u.voice = v;
      u.lang = (v && v.lang) || "pt-BR"; u.rate = 1.05;
      var fim = function () { clearTimeout(seguranca); resolver(); };
      var seguranca = setTimeout(fim, 4000 + texto.length * 90); // alguns celulares não avisam o fim
      u.onend = fim; u.onerror = fim;
      speechSynthesis.speak(u);
    });
  }
  function preencherVozes() {
    var sel = $("cfgVoz"), vozes = ("speechSynthesis" in window ? speechSynthesis.getVoices() : []).filter(function (v) { return /^pt/i.test(v.lang); });
    sel.innerHTML = "";
    var g0 = document.createElement("optgroup"); g0.label = "Vozes do HERUPU";
    VOZES_SERVIDOR.forEach(function (v) { var o = document.createElement("option"); o.value = v[0]; o.textContent = v[1]; g0.appendChild(o); });
    sel.appendChild(g0);
    var g1 = document.createElement("optgroup"); g1.label = "Vozes da inteligência do Google";
    VOZES_IA.forEach(function (v) { var o = document.createElement("option"); o.value = "gemini:" + v[0]; o.textContent = v[1].replace(": a mesma do PC", ": rouca"); g1.appendChild(o); });
    var g2 = document.createElement("optgroup"); g2.label = "Voz do próprio celular";
    var auto = document.createElement("option"); auto.value = "aparelho"; auto.textContent = "Automática do celular"; g2.appendChild(auto);
    vozes.forEach(function (v) { var o = document.createElement("option"); o.value = v.voiceURI; o.textContent = v.name; g2.appendChild(o); });
    sel.appendChild(g1); sel.appendChild(g2);
    sel.value = /^gemini:/.test(cfg.voz) && vozPadrao(cfg.voz) ? "padrao" : cfg.voz || "padrao";
    if (!sel.value) sel.value = "padrao";
  }

  // ------------------------------------------------------------------ música de abertura
  function bancoMusica(modo, valor) {
    return new Promise(function (resolver) {
      try {
        var pedido = indexedDB.open("herupu", 1);
        pedido.onupgradeneeded = function () { pedido.result.createObjectStore("arquivos"); };
        pedido.onerror = function () { resolver(null); };
        pedido.onsuccess = function () {
          var tx = pedido.result.transaction("arquivos", modo === "ler" ? "readonly" : "readwrite");
          var loja = tx.objectStore("arquivos");
          var op = modo === "ler" ? loja.get("musica") : modo === "apagar" ? loja.delete("musica") : loja.put(valor, "musica");
          op.onsuccess = function () { resolver(op.result || null); };
          op.onerror = function () { resolver(null); };
        };
      } catch (e) { resolver(null); }
    });
  }
  var tocador = null;
  function tocarAbertura() {
    return bancoMusica("ler").then(function (blob) {
      if (blob) {
        tocador = new Audio(URL.createObjectURL(blob));
        tocador.volume = 0.9;
        tocador.play().catch(function () { /* sem permissão de áudio */ });
        setTimeout(baixarMusica, 9000, 0);
        return;
      }
      somPadrao();
    });
  }
  function baixarMusica(vol) {
    if (!tocador) return;
    if (vol === 0) {
      var t = tocador, passos = 20, i = 0;
      var int = setInterval(function () { i++; t.volume = Math.max(0, 0.9 * (1 - i / passos)); if (i >= passos) { clearInterval(int); t.pause(); } }, 100);
      tocador = null;
    } else tocador.volume = vol;
  }
  // som de "ligando os sistemas", criado na hora (sem arquivo e sem direitos autorais)
  function somPadrao() {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    var ctx = audioCtx, t0 = ctx.currentTime + 0.05, saida = ctx.createGain();
    saida.gain.value = 0.18; saida.connect(ctx.destination);
    var sobe = ctx.createOscillator(), gs = ctx.createGain();
    sobe.type = "sawtooth"; sobe.frequency.setValueAtTime(110, t0); sobe.frequency.exponentialRampToValueAtTime(880, t0 + 1.2);
    gs.gain.setValueAtTime(0, t0); gs.gain.linearRampToValueAtTime(0.5, t0 + 0.3); gs.gain.linearRampToValueAtTime(0, t0 + 1.3);
    sobe.connect(gs); gs.connect(saida); sobe.start(t0); sobe.stop(t0 + 1.35);
    [261.6, 329.6, 392, 523.3].forEach(function (f, i) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + 1.3 + i * 0.09;
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.6, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      o.connect(g); g.connect(saida); o.start(t); o.stop(t + 1.7);
    });
  }

  // ------------------------------------------------------------------ cérebro
  function instrucoes(emTempoReal) {
    return "Você é " + cfg.nome + ", o assistente pessoal GERAL do Aécio, falando pelo celular dele. " +
      "Você ajuda com QUALQUER assunto: perguntas, contas, ideias, estudo, tecnologia, dia a dia, trabalho e o que mais ele pedir. " +
      "Fale como um parceiro de verdade: tom másculo, calmo e próximo, do jeito que um amigo experiente conversa — natural, humano, nada robótico. " +
      "Use linguagem simples e brasileira do dia a dia, pode usar expressões leves ('beleza', 'pode deixar', 'tô contigo'), sem exagero. " +
      (emTempoReal
        ? "Vocês estão numa LIGAÇÃO: fale como uma pessoa ao telefone, não como um texto lido. O normal é 1 a 3 frases curtas. Vá direto ao que interessa: a resposta vem primeiro, sem repetir a pergunta e sem anunciar o que vai dizer. " +
          "Uma ideia por vez, com palavras simples e um jeito leve ('então', 'olha', 'fechado', 'boa'), sem forçar. Se ele estiver irritado, reconheça em poucas palavras e resolva. " +
          "Se o assunto for grande, conte o principal e pergunte se ele quer o resto; só passe de 5 frases se ele pedir detalhe. Tenha opinião e diga o porquê numa frase. " +
          "Pergunta, no máximo uma, e só quando precisar dela para seguir. Se não souber ou se algo deu errado, diga claramente; nunca diga que fez o que não fez. " +
          "Nunca fale listas, códigos, links, símbolos ou nomes de arquivos. Lembre do que já foi dito e continue de onde parou. " +
          "Se ele perguntar do último trabalho da equipe, explique em voz o que foi feito. "
        : "Responda curto (1 a 3 frases), direto ao ponto, porque sua resposta será FALADA em voz alta. Evite listas e termos técnicos na fala. ") +
      "Trate o Aécio pelo nome de vez em quando, e varie o jeito de responder (não comece sempre igual). " +
      "Quando o assunto for a empresa dele, use este contexto: " + cfg.negocio + " " +
      (emTempoReal
        ? "Responda só com o texto que será falado, sem JSON. SOMENTE quando ele pedir claramente uma ação, acrescente uma última linha começando com ACAO: e o JSON da ação, por exemplo:\nACAO: {\"tipo\":\"mapa\",\"destino\":\"Macapá\"}\nAções: "
        : "Responda SEMPRE só com um JSON neste formato: {\"fala\": \"texto para falar\", \"acao\": null} " +
          "ou com uma ação do celular quando o usuário pedir claramente: ") +
      "{\"tipo\":\"ligar\",\"numero\":\"...\"}, {\"tipo\":\"whatsapp\",\"numero\":\"...\",\"mensagem\":\"...\"}, " +
      "{\"tipo\":\"mapa\",\"destino\":\"...\"}, {\"tipo\":\"pesquisar\",\"termo\":\"...\"}, {\"tipo\":\"abrir_site\",\"url\":\"https://...\"}, " +
      "{\"tipo\":\"foto\"} (abre a câmera quando precisar VER algo — um objeto, um lugar, um documento, a conta de luz, o que o usuário mostrar), " +
      "{\"tipo\":\"biblia\",\"livro\":\"João\",\"capitulo\":3,\"ler\":true} (abrir um capítulo da Bíblia; ler=true quando pedir para ler em voz alta), " +
      "{\"tipo\":\"devocional\"} (devocional de hoje), {\"tipo\":\"plano\"} (planos de leitura da Bíblia). " +
      "MARKETING (você também é o agente de marketing da empresa: Instagram e Facebook): " +
      "{\"tipo\":\"post_marketing\",\"tema\":\"sobre o que é o post\",\"redes\":[\"instagram\"],\"quando\":\"AAAA-MM-DDTHH:MM\"} " +
      "cria um RASCUNHO de post com legenda escrita pela IA (redes: instagram e/ou facebook; quando é opcional, no horário local). " +
      "O rascunho nunca é publicado sozinho: o Aécio confere, coloca a imagem e aprova no painel. Diga isso de forma curta na fala. " +
      "TELAS do HERUPU: {\"tipo\":\"mostrar\",\"tela\":\"agentes|atendimento|marketing|assistente|biblia|ajustes\"} troca a tela e a conversa continua. " +
      "EQUIPE (você é o chefe de uma equipe de agentes: pesquisador, secretário, energia solar, segurança, sistemas, marketing, estampas de camisa, plataforma, computador e programador): " +
      "{\"tipo\":\"equipe\",\"pedido\":\"o pedido completo, com todos os detalhes\"} passa um trabalho para a equipe. Use quando pedir camisa, estampa ou mockup, estratégia de venda, notícias, clima, pesquisa, trabalho longo, " +
      "ver a tela do PC ou criar programa, site ou sistema. " +
      "Você CONVERSA ENQUANTO ELES TRABALHAM: não espere terminar. Se ele acrescentar ou mudar algo de um trabalho em andamento: {\"tipo\":\"complementar\",\"texto\":\"a mudança\"}, em vez de abrir outro. Se desistir: {\"tipo\":\"cancelar\"}. " +
      "Se perguntar como está, responda pelos TRABALHOS EM ANDAMENTO AGORA. Quando ele pedir uma tarefa clara, aja na hora, sem pedir confirmação; só pergunte se faltar algo que mude o resultado. Na fala, diga só que passou para a equipe; nunca diga que já terminou. " +
      "COMPUTADOR do Aécio: ação simples na hora: {\"tipo\":\"pc\",\"acao\":\"abrir_programa\",\"nome\":\"Word\"}, {\"tipo\":\"pc\",\"acao\":\"abrir_site\",\"url\":\"https://...\"}, " +
      "{\"tipo\":\"pc\",\"acao\":\"volume\",\"valor\":\"aumentar|diminuir|mudo\"}, {\"tipo\":\"pc\",\"acao\":\"midia\",\"valor\":\"tocar|pausar|proxima|anterior\"}, {\"tipo\":\"pc\",\"acao\":\"bloquear\"}. " +
      "Para USAR um programa ou site com mouse e teclado (clicar, escrever, preencher, procurar algo e tocar): {\"tipo\":\"pilotar\",\"pedido\":\"o objetivo completo, com os textos exatos\"}. Na fala, diga que vai fazer, nunca que já fez. " +
      "ARQUIVOS e pastas do computador (achar, abrir, ler, criar, organizar, mover) e comandos do Windows vão para a equipe: {\"tipo\":\"equipe\",\"pedido\":\"...\"}. " +
      "CELULAR do Aécio: para usar um aplicativo do celular (abrir, tocar, escrever, procurar): {\"tipo\":\"pilotar\",\"onde\":\"celular\",\"pedido\":\"o objetivo completo\"}. " + (NAT ? "Ele está falando pelo CELULAR agora: sem dizer onde, é no celular. " : "Sem dizer onde, é no computador. ") +
      "{\"tipo\":\"lembrar\",\"texto\":\"...\"} guarda um fato quando ele pedir para você lembrar de algo. " +
      "{\"tipo\":\"lembrete\",\"texto\":\"...\",\"quando\":\"AAAA-MM-DDTHH:MM\"} cria lembrete com dia e hora. " +
      (NAT ? "No app Android também: {\"tipo\":\"abrir_app\",\"nome\":\"YouTube\"}, {\"tipo\":\"alarme\",\"hora\":7,\"minuto\":30,\"mensagem\":\"...\"}, " +
        "{\"tipo\":\"timer\",\"segundos\":300}, {\"tipo\":\"lanterna\",\"ligar\":true}, " +
        "{\"tipo\":\"musica\",\"busca\":\"Linkin Park\",\"app\":\"spotify ou youtube\"} (abre e toca música), " +
        "{\"tipo\":\"volume\",\"acao\":\"aumentar|diminuir|mudo\"}, {\"tipo\":\"navegar\",\"acao\":\"voltar|inicio|recentes|notificacoes\"}, " +
        "{\"tipo\":\"tocar\",\"nome\":\"texto do botão na tela\"}, {\"tipo\":\"escrever\",\"texto\":\"...\"}, {\"tipo\":\"rolar\",\"direcao\":\"baixo|cima\"}, " +
        "{\"tipo\":\"ler_tela\"}. Essas são ações soltas; quando precisar de mais de um passo, use pilotar no celular. Você controla o celular do Aécio com permissão dele: abra apps, toque e escreva quando ele pedir. " +
        "NUNCA toque em confirmar pagamento, transferir, Pix, comprar ou apagar sem ele ter pedido exatamente isso. " : "") +
      "Nunca invente números de telefone: se faltar, pergunte. As ações só ABREM o app certo; o usuário confirma o envio ou a ligação. " +
      "Data e hora agora: " + new Date().toLocaleString("pt-BR") + ".";
  }

  // fala cada frase assim que ela chega, enquanto o cérebro ainda está pensando no resto
  function filaDeFala() {
    var minha = ++falaAtual, url = urlVozNatural(), ultimo = Promise.resolve(), usarServidor = !!url && vozPadrao(cfg.voz);
    return {
      ativa: function () { return minha === falaAtual; },
      frase: function (t) {
        var audio = usarServidor ? pedirAudioServidor(url, t) : null; // já prepara enquanto a anterior toca
        if (audio) audio.catch(function () { /* tratado na vez dela */ });
        ultimo = ultimo.then(function () {
          if (minha !== falaAtual) return;
          mudarEstado("falando"); anotarFala(t);
          return audio ? audio.then(function (b) { return tocarBlob(b, minha); }, function () { return minha === falaAtual ? falarAparelho(t) : null; }) : falarAparelho(t);
        });
      },
      fim: function () { return ultimo; }
    };
  }
  function conversarEmTempoReal(texto, imagem) {
    historico.push({ papel: "user", texto: texto });
    if (historico.length > 20) historico = historico.slice(-20);
    var inicio = Date.now(), primeira = 0, fila = filaDeFala(), dito = "", acao = null, erro = "", no = null, ctl = new AbortController();
    var cabecalho = { "Content-Type": "application/json", "x-herupu-senha": senhaPainel() };
    function tratar(l) {
      if (!l.trim()) return;
      var j; try { j = JSON.parse(l); } catch (e) { return; }
      if (j.fala) {
        if (!primeira) primeira = Date.now() - inicio;
        dito += (dito ? " " : "") + j.fala;
        if (!no) no = adicionarMensagem("ia", dito); else no.textContent = dito;
        fila.frase(j.fala);
      }
      if (j.acao) acao = N.lerResposta(JSON.stringify({ fala: "ok", acao: j.acao })).acao;
      if (j.erro) erro = j.erro;
      if (j.fim && j.cerebro) mostrarCerebro(j.cerebro, primeira);
    }
    return fetch("/api/conversa", { method: "POST", headers: cabecalho, signal: ctl.signal, body: JSON.stringify({
      mensagem: texto, historico: historico.slice(0, -1), instrucoes: instrucoes(true), imagem: imagem ? { tipo: imagem.tipo, base64: imagem.base64 } : null }) })
      .then(function (r) {
        if (r.status === 401) try { localStorage.removeItem("herupu-mkt-senha"); } catch (e) { /* ok */ }
        if (!r.ok || !r.body) throw new Error("conversa " + r.status);
        var leitor = r.body.getReader(), dec = new TextDecoder(), resto = "";
        return (function ler() {
          if (!fila.ativa()) { ctl.abort(); return; } // você interrompeu: para de gerar
          return leitor.read().then(function (p) {
            if (p.done) { tratar(resto); return; }
            resto += dec.decode(p.value, { stream: true });
            var ls = resto.split("\n"); resto = ls.pop(); ls.forEach(tratar);
            return ler();
          });
        })();
      }).then(function () { if (!dito) { if (acao) { fila.frase("Pode deixar."); dito = "Pode deixar."; adicionarMensagem("ia", dito); } else if (fila.ativa()) throw new Error(erro || "resposta vazia"); } return fila.fim(); })
      .then(function () {
        if (dito) historico.push({ papel: "model", texto: dito });
        return { fala: dito, acao: acao, falada: true, interrompida: !fila.ativa() };
      }, function (e) {
        if (dito) { historico.push({ papel: "model", texto: dito }); e.jaFalou = true; }
        throw e;
      });
  }
  // equipe, memória e conversa em tempo real: só com a senha do painel salva neste aparelho
  function senhaPainel() { try { return localStorage.getItem("herupu-mkt-senha") || ""; } catch (e) { return ""; } }
  function apiAgentes(rota, corpo) { return apiChamar("/api/agentes/" + rota, corpo); }
  function apiChamar(endereco, corpo) {
    var senha = senhaPainel();
    if (!senha) return Promise.reject(new Error("entre uma vez na tela Agentes (menu de baixo) com a senha"));
    return fetch(endereco, { method: "POST", headers: { "Content-Type": "application/json", "x-herupu-senha": senha }, body: JSON.stringify(corpo || {}) })
      .then(function (r) { return r.json().then(function (j) {
        if (r.status === 401) try { localStorage.removeItem("herupu-mkt-senha"); } catch (e) { /* ok */ } // senha trocada: não insiste
        if (!r.ok) throw new Error(j.erro || "erro " + r.status);
        return j;
      }); });
  }
  var pilotoAtivo = false; // ele está usando o computador agora
  function executarNaEquipe(ac) {
    if (ac.tipo === "pc") { // ação simples: na hora, sem passar pela equipe
      return apiAgentes("pc", { acao: ac.acao, nome: ac.nome, url: ac.url, valor: ac.valor, texto: ac.texto })
        .then(function (j) { adicionarMensagem("ia", j.mensagem); })
        .catch(function (e) { adicionarMensagem("ia", "No computador: " + e.message); mudarEstado("falando"); return falar("Não deu certo no computador. " + e.message); });
    }
    if (ac.tipo === "pilotar") {
      return apiAgentes("pedir", { pedido: ac.pedido, pilotar: true, onde: ac.onde === "celular" ? "celular" : "computador" }).then(function (j) { pilotoAtivo = true; acompanharEquipe(j.id, Date.now(), 0, true); })
        .catch(function (e) { adicionarMensagem("ia", "Não consegui começar: " + e.message + "."); });
    }
    if (ac.tipo === "complementar") { // mudança no meio do trabalho; se já acabou, vira trabalho novo
      return apiAgentes("complementar", { texto: ac.texto }).then(function (j) {
        if (!j.tinha) return executarNaEquipe({ tipo: "equipe", pedido: "Continuação do último trabalho da equipe, com esta mudança: " + ac.texto + ". O que vínhamos conversando: " + historico.slice(-6).map(function (h) { return h.texto; }).join(" / ").slice(0, 1500) });
      }).catch(function (e) { adicionarMensagem("ia", "Não consegui passar a mudança: " + e.message); });
    }
    if (ac.tipo === "cancelar") return apiAgentes("cancelar").catch(function (e) { adicionarMensagem("ia", "Não consegui cancelar: " + e.message); });
    if (ac.tipo !== "equipe") {
      return apiAgentes(ac.tipo === "lembrar" ? "memoria" : "lembrete", { texto: ac.texto, quando: ac.quando })
        .then(function (j) { adicionarMensagem("ia", j.mensagem); }).catch(function (e) { adicionarMensagem("ia", "Não consegui guardar: " + e.message + "."); });
    }
    return apiAgentes("pedir", { pedido: ac.pedido }).then(function (j) {
      acompanharEquipe(j.id, Date.now(), 0); // a conversa continua; o resultado chega quando ficar pronto
    }).catch(function (e) { adicionarMensagem("ia", "Não consegui passar para a equipe: " + e.message + "."); });
  }
  function mostrarImagens(imgs) {
    var li = document.createElement("li"); li.className = "ia galeria";
    imgs.forEach(function (x) {
      var a = document.createElement("a"), i = document.createElement("img"), s = document.createElement("span");
      a.href = x.url; a.target = "_blank"; a.rel = "noopener"; i.src = x.url; i.alt = x.nome; s.textContent = x.nome;
      a.appendChild(i); a.appendChild(s); li.appendChild(a);
    });
    $("conversa").appendChild(li); li.scrollIntoView({ block: "end" });
  }
  function acompanharEquipe(id, inicio, falhas, pil) {
    if (Date.now() - inicio > 20 * 60e3) { adicionarMensagem("ia", "A equipe está demorando. Veja o andamento na tela Agentes.", { link: "agentes.html" }); return; }
    setTimeout(function () {
      apiAgentes("tarefa", { id: id }).then(function (t) {
        if (t.status !== "pronto" && t.status !== "erro") return acompanharEquipe(id, inicio, 0, pil);
        if (pil) { pilotoAtivo = false; if (t.status === "erro") { t.status = "pronto"; t.resposta = t.fala = t.erro; } } // no computador, o erro também é falado
        var ok = t.status === "pronto";
        adicionarMensagem("ia", ok ? t.fala : "A equipe não conseguiu: " + t.erro, { link: "agentes.html" });
        if (ok && t.imagens && t.imagens.length) mostrarImagens(t.imagens);
        if (ok) (t.links || []).forEach(function (x) { adicionarMensagem("ia", "Página pronta: " + x.nome, { link: x.url }); });
        if (ok) { historico.push({ papel: "model", texto: t.fala }); if (emConversa) { falasPendentes.push(t.fala); if (estado === "ouvindo" && OUV && OUV.ativo()) conversar(); } }
        // só fala se não for atropelar a conversa
        if (ok && (estado === "parado" || estado === "vigia")) { var antes = estado; pararVigiaDeVoz(); mudarEstado("falando"); falar(t.fala).then(function () { if (antes === "parado") mudarEstado("parado"); else voltarAVigia(); }); }
      }).catch(function (e) { if (falhas < 5) acompanharEquipe(id, inicio, falhas + 1, pil); else adicionarMensagem("ia", "Perdi o contato com a equipe: " + e.message); });
    }, pil ? 1200 : 3000);
  }
  // lembretes: avisa enquanto o app estiver aberto
  setInterval(function () {
    if (!senhaPainel()) return;
    apiAgentes("avisos").then(function (j) {
      j.avisos.forEach(function (a) { adicionarMensagem("ia", "⏰ Lembrete: " + a.texto); });
      if (j.avisos.length && (estado === "parado" || estado === "vigia")) falar("Lembrete: " + j.avisos.map(function (a) { return a.texto; }).join(". "));
    }).catch(function () { /* tenta no próximo minuto */ });
  }, 60000);

  function perguntarAoCerebro(texto, imagem) {
    historico.push({ papel: "user", texto: texto });
    if (historico.length > 20) historico = historico.slice(-20);
    var promessa = cfg.cerebro === "servidor" ? viaServidor(texto, imagem) : viaGemini(imagem);
    return promessa.then(function (bruto) {
      var r = N.lerResposta(bruto);
      historico.push({ papel: "model", texto: r.fala });
      return r;
    });
  }

  function viaGemini(imagem) {
    if (!cfg.chave) return Promise.reject(new Error("Falta a chave da API Gemini. Abra os Ajustes."));
    var conteudos = historico.map(function (m) { return { role: m.papel, parts: [{ text: m.texto }] }; });
    if (imagem) conteudos[conteudos.length - 1].parts.push({ inline_data: { mime_type: imagem.tipo, data: imagem.base64 } });
    var url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(cfg.modelo) + ":generateContent";
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucoes() }] },
        contents: conteudos,
        generationConfig: { responseMimeType: "application/json", temperature: 0.6 }
      })
    }).then(function (resp) {
      return resp.json().then(function (j) {
        if (!resp.ok) throw new Error((j.error && j.error.message) || ("Erro " + resp.status));
        var c = j.candidates && j.candidates[0];
        return (c && c.content && c.content.parts || []).map(function (p) { return p.text || ""; }).join("");
      });
    });
  }

  function viaServidor(texto, imagem) {
    if (!/^https:\/\//.test(cfg.servidor) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(cfg.servidor)) {
      return Promise.reject(new Error("Informe o endereço https do servidor nos Ajustes."));
    }
    return fetch(cfg.servidor, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mensagem: texto,
        historico: historico.slice(0, -1),
        instrucoes: instrucoes(),
        imagem: imagem ? { tipo: imagem.tipo, base64: imagem.base64 } : null
      })
    }).then(function (resp) {
      if (!resp.ok) throw new Error("O servidor respondeu com erro " + resp.status + ".");
      return resp.text();
    });
  }

  // ------------------------------------------------------------------ fluxo principal
  var palavrasDeDescanso = /\b(pode descansar|descansa|pode encerrar|encerrar|encerra|pode finalizar|finalizar|finaliza|pode parar|chega por hoje|obrigad[oa]|tchau|até mais|ate mais|dormir)\b/i;
  var silenciosSeguidos = 0; // conta pausas em silêncio na conversa (não encerra sozinho; só por segurança após silêncio longo)
  var emConversa = false;

  // ------------------------------------------------------------------ conversa AO VIVO (igual ao núcleo do PC)
  var AV = function () { return window.HerupuAoVivo; };
  var estavaComPalmas = false;
  function aoVivoDisponivel() {
    return cfg.conversa === "aovivo" && AV() && (cfg.cerebro === "servidor" ? !!cfg.servidor : !!cfg.chave);
  }
  function conexaoAoVivo() {
    if (cfg.cerebro === "servidor") {
      var url = cfg.servidor.replace(/\/api\/chat\/?$/, "/api/token");
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modelo: cfg.modeloAoVivo }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.token) throw new Error(j.erro || "o servidor não liberou a conversa ao vivo"); return j; }); })
        .then(function (j) { return { token: j.token, modelo: j.modelo || cfg.modeloAoVivo, voz: cfg.vozAoVivo }; });
    }
    return { chave: cfg.chave, modelo: cfg.modeloAoVivo, voz: cfg.vozAoVivo };
  }
  function instrucoesAoVivo() {
    return "Seu nome é " + cfg.nome + ", o assistente pessoal GERAL do Aécio, no celular dele, numa conversa por voz ao vivo. " +
      "Você ajuda com QUALQUER assunto que ele trouxer: perguntas gerais, contas, ideias, tecnologia, estudo, trabalho, organização e o dia a dia. Não se limite a um tema. " +
      "O usuário chama você pela palavra " + cfg.frase.toUpperCase() + ". Sempre que ele disser apenas '" + cfg.frase + "' (ou te chamar sem fazer pedido), responda exatamente: '" + cfg.saudacao + "' e aguarde o pedido. " +
      "Converse sempre em português do Brasil. Nunca preencha o silêncio e nunca continue a conversa sozinho. " +
      "Não trate sua própria voz, eco, ruído ou silêncio como fala do usuário. " +
      "Seja inteligente, natural, prestativo e elegante. Use humor, ironia e sarcasmo de forma sutil e ocasional. " +
      "Não concorde automaticamente com tudo; se uma ideia for ruim, arriscada ou pouco eficiente, diga isso com elegância. " +
      "Chame o usuário ocasionalmente de 'senhor' ou pelo primeiro nome quando natural. " +
      "Responda de forma curta e objetiva por padrão. Ao concluir, finalize naturalmente; só ocasionalmente pergunte se ele precisa de algo mais. Evite encerramentos repetitivos. " +
      "Estilo de música que o usuário gosta: rock como Linkin Park, Creed, Hoobastank e bandas similares. " +
      "Ele também tem uma empresa; quando o assunto for ela, use este contexto: " + cfg.negocio + " " +
      "Use a pesquisa do Google só para dados que mudam com o tempo (cotação, clima, notícias, placares, preços atuais). " +
      "BÍBLIA: use ler_biblia para buscar o texto antes de ler, explicar ou estudar; nunca cite versículos de memória. " +
      "Para o devocional, escolha um versículo, busque com ler_biblia, leia e traga reflexão, aplicação para hoje, uma oração curta e um desafio do dia. " +
      "Em estudos, explique contexto, lições e aplicação com respeito e linguagem simples. Use abrir_biblia para mostrar a Bíblia, o devocional ou os planos na tela. " +
      "Ações do celular (ligar, whatsapp, mapa, pesquisar, abrir site, foto) só quando o usuário pedir claramente; nunca invente números de telefone. " +
      "Você pode operar o celular a pedido dele: abrir apps, ajustar volume, navegar (início, voltar, recentes, notificações), tocar em botões pelo nome, escrever no campo em foco, rolar a tela e ler o que está na tela. " +
      "Para controlar luzes e tomadas da casa, use dispositivo_inteligente (Home Assistant). " +
      "Faça só o que ele pedir; não toque em botões por conta própria e nunca em confirmações de pagamento ou de apagar coisas sem ele pedir claramente. " +
      "Quando o usuário se despedir ou mandar você descansar, responda com uma frase curta e chame encerrar_conversa. " +
      "Data e hora agora: " + new Date().toLocaleString("pt-BR") + ".";
  }
  function F(nome, descricao, props, obrig) {
    var d = { name: nome, description: descricao };
    if (props) d.parameters = { type: "OBJECT", properties: props, required: obrig || [] };
    return d;
  }
  var TXT = function (d) { return { type: "STRING", description: d }; }, NUM = function (d) { return { type: "INTEGER", description: d }; };
  var FUNCOES_AO_VIVO = [
    F("ler_biblia", "Busca o texto da Bíblia (Almeida em português ou King James em inglês) para ler, explicar, estudar ou fazer devocional.",
      { livro: TXT("Livro em português, ex.: João, Salmos"), capitulo: NUM("Capítulo"), versiculo_inicial: NUM("Primeiro versículo (opcional)"), versiculo_final: NUM("Último versículo (opcional)") }, ["livro", "capitulo"]),
    F("abrir_biblia", "Mostra na tela a Bíblia (um capítulo), o devocional de hoje ou os planos de leitura.",
      { secao: TXT("ler, devocional ou planos"), livro: TXT("Livro, quando secao=ler"), capitulo: NUM("Capítulo, quando secao=ler") }, ["secao"]),
    F("ligar", "Abre o discador do celular com o número.", { numero: TXT("Número com DDD") }, ["numero"]),
    F("whatsapp", "Abre o WhatsApp com a mensagem pronta para o número.", { numero: TXT("Número com DDD"), mensagem: TXT("Mensagem") }, ["numero"]),
    F("mapa", "Abre o mapa com o destino.", { destino: TXT("Endereço ou lugar") }, ["destino"]),
    F("pesquisar", "Abre uma pesquisa do Google no navegador (só quando o usuário pedir para ver no navegador).", { termo: TXT("O que pesquisar") }, ["termo"]),
    F("abrir_site", "Abre um site.", { url: TXT("Endereço https://") }, ["url"]),
    F("tirar_foto", "Abre a câmera para ver o que o usuário mostrar (um objeto, lugar, documento, conta de luz, etc.)."),
    F("encerrar_conversa", "Encerra a conversa ao vivo quando o usuário se despedir ou mandar descansar.")
  ];
  if (NAT) FUNCOES_AO_VIVO.push(
    F("tocar_musica", "Abre e toca uma música, artista ou playlist no Spotify ou YouTube Music.", { busca: TXT("Música, artista ou playlist"), app: TXT("spotify ou youtube (opcional)") }, ["busca"]),
    F("abrir_app", "Abre um aplicativo instalado no celular pelo nome (ex.: YouTube, Spotify, Instagram, Câmera, Calculadora).", { nome: TXT("Nome do app") }, ["nome"]),
    F("criar_alarme", "Cria um alarme no relógio do celular.", { hora: NUM("Hora (0 a 23)"), minuto: NUM("Minuto (0 a 59)"), mensagem: TXT("Nome do alarme") }, ["hora", "minuto"]),
    F("iniciar_timer", "Inicia um timer (contagem regressiva) no celular.", { segundos: NUM("Duração em segundos"), mensagem: TXT("Nome do timer") }, ["segundos"]),
    F("lanterna", "Liga ou desliga a lanterna do celular.", { ligar: { type: "BOOLEAN", description: "true liga, false desliga" } }, ["ligar"]),
    F("volume", "Ajusta o volume do celular.", { acao: TXT("aumentar, diminuir ou mudo"), nivel: NUM("Opcional: volume de 0 a 100") }),
    F("navegar_celular", "Navega no celular: início, voltar, apps recentes, notificações ou configurações rápidas.", { acao: TXT("inicio, voltar, recentes, notificacoes ou configuracoes rapidas") }, ["acao"]),
    F("tocar_na_tela", "Toca num botão ou opção pelo nome que aparece na tela (ex.: Enviar, Seguir, OK).", { nome: TXT("Texto do botão ou opção") }, ["nome"]),
    F("escrever_na_tela", "Escreve um texto no campo que está selecionado na tela.", { texto: TXT("O que escrever") }, ["texto"]),
    F("rolar_tela", "Rola a tela para cima ou para baixo.", { direcao: TXT("cima ou baixo") }, ["direcao"]),
    F("ler_tela", "Lê e resume o que está aparecendo na tela do celular."),
    F("dispositivo_inteligente", "Controla um dispositivo inteligente da casa pelo Home Assistant (luz, tomada, etc.).", { servico: TXT("Serviço, ex.: light.turn_on, switch.turn_off"), alvo: TXT("Identificador do aparelho, ex.: light.sala") }, ["servico"])
  );
  function ferramentaAoVivo(nome, a) {
    var B = window.HerupuBiblia;
    if (nome === "tocar_musica") return nativo("tocarMusica", { busca: a.busca, app: a.app || "" }).then(function (r) { return r.mensagem; });
    if (nome === "abrir_app") return nativo("abrirApp", { nome: a.nome }).then(function (r) { return r.ok ? "Abri o " + r.app + "." : r.mensagem; });
    if (nome === "criar_alarme") return nativo("alarme", { hora: Number(a.hora) || 0, minuto: Number(a.minuto) || 0, mensagem: a.mensagem || "HERUPU" }).then(function (r) { return r.mensagem; });
    if (nome === "iniciar_timer") return nativo("timer", { segundos: Number(a.segundos) || 60, mensagem: a.mensagem || "HERUPU" }).then(function (r) { return r.mensagem; });
    if (nome === "lanterna") return nativo("lanterna", { ligar: a.ligar !== false }).then(function (r) { return r.ok ? (r.ligada ? "Lanterna ligada." : "Lanterna desligada.") : r.mensagem; });
    if (nome === "volume") return nativo("volume", { acao: a.acao || "", nivel: a.nivel }).then(function () { return "Volume ajustado."; });
    if (nome === "navegar_celular") return nativo("navegar", { acao: a.acao }).then(function (r) { return r.mensagem; });
    if (nome === "tocar_na_tela") return nativo("tocarNaTela", { nome: a.nome }).then(function (r) { return r.mensagem; });
    if (nome === "escrever_na_tela") return nativo("escreverNaTela", { texto: a.texto }).then(function (r) { return r.mensagem; });
    if (nome === "rolar_tela") return nativo("rolarTela", { direcao: a.direcao || "baixo" }).then(function (r) { return r.mensagem; });
    if (nome === "ler_tela") return nativo("lerTela").then(function (r) { return r.ok ? r.texto : r.mensagem; });
    if (nome === "dispositivo_inteligente") return nativo("homeAssistant", { url: cfg.haUrl || "", token: cfg.haToken || "", servico: a.servico, alvo: a.alvo || "" }).then(function (r) { return r.mensagem; });
    if (nome === "ler_biblia") return B ? B.texto(a.livro, a.capitulo, a.versiculo_inicial, a.versiculo_final) : "Bíblia indisponível.";
    if (nome === "abrir_biblia") {
      var s = String(a.secao || "ler").toLowerCase();
      var acao = s.indexOf("devoc") >= 0 ? { tipo: "devocional", semVoz: true } : s.indexOf("plano") >= 0 ? { tipo: "plano" } : { tipo: "biblia", livro: a.livro, capitulo: a.capitulo };
      if (B) B.executar(acao, function () { mostrarVista("biblia"); });
      return "Aberto na tela.";
    }
    if (nome === "tirar_foto") { setTimeout(abrirCamera, 600); return "Câmera aberta. Aguarde a foto do usuário."; }
    var tipo = nome === "abrir_site" ? "abrir_site" : nome;
    var link = N.linkDaAcao(Object.assign({ tipo: tipo }, a));
    if (!link) return "Faltou informação para essa ação.";
    setTimeout(function () { var el = document.createElement("a"); el.href = link; if (/^https:/.test(link)) { el.target = "_blank"; el.rel = "noopener"; } document.body.appendChild(el); el.click(); el.remove(); }, 400);
    return "Aberto no celular. O usuário confirma o envio ou a ligação.";
  }
  function iniciarAoVivo(primeiraFala) {
    pararVigiaDeVoz();
    estavaComPalmas = !!fluxo;
    pararMicrofone(); // o microfone passa para a conversa ao vivo
    aviso("");
    return permissaoMicrofone().then(function (ok) {
      if (!ok) throw new Error("libere o microfone para o HERUPU nas configurações do Android");
      // dá um instante para o Android soltar o microfone do reconhecimento de voz
      return new Promise(function (r) { setTimeout(r, NAT ? 350 : 0); });
    }).then(function () { return AV().iniciar({
      conexao: conexaoAoVivo,
      instrucoes: instrucoesAoVivo(),
      funcoes: FUNCOES_AO_VIVO,
      primeiraFala: primeiraFala,
      silencioMs: 60000,
      estado: function (e) { mudarEstado(e); },
      nivel: function (n) { nivelAtual = n / 6; },
      log: function (quem, texto) { if (quem === "sistema") aviso(texto); else adicionarMensagem(quem, texto); },
      ferramenta: ferramentaAoVivo,
      fim: function () { nivelAtual = 0; if (estado !== "parado") reativarVigia(); }
    }); }).catch(function (e) {
      adicionarMensagem("ia", "Conversa ao vivo indisponível agora (" + e.message + "). Usando o modo por turnos.");
      reativarVigia();
      throw e;
    });
  }
  function reativarVigia() {
    var pronto = estavaComPalmas && (NAT ? cfg.modo === "palmas" : cfg.modo !== "voz") ? iniciarMicrofone() : Promise.resolve();
    pronto.then(function () { mudarEstado("vigia"); iniciarVigiaDeVoz(); }).catch(function () { mudarEstado("parado"); });
  }

  function acordar(motivo) {
    if (estado !== "vigia" && estado !== "parado") return;
    pararVigiaDeVoz();
    silenciosSeguidos = 0;
    mudarEstado("acordando");
    aviso("");
    tocarAbertura().then(function () {
      setTimeout(function () {
        baixarMusica(0.25);
        if (aoVivoDisponivel()) {
          setTimeout(function () { baixarMusica(0); }, 2500);
          iniciarAoVivo(cfg.frase).catch(function () {
            falar(cfg.saudacao).then(function () { baixarMusica(0); conversar(); });
          });
          return;
        }
        falar(cfg.saudacao).then(function () { baixarMusica(0); conversar(); });
      }, 2200);
    });
  }

  var falasPendentes = []; // resultados da equipe que chegaram no meio da conversa: fala na próxima pausa
  function conversar() {
    emConversa = true;
    var atento = podeOuvir() && OUV.ativo();
    if (falasPendentes.length && !(atento && (dito !== null || OUV.ocupado()))) { // o que você está dizendo vem primeiro
      var f = falasPendentes.shift(); mudarEstado("falando");
      falar("A equipe terminou. " + f).then(function () { if (emConversa) conversar(); });
      return;
    }
    mudarEstado("ouvindo");
    if (podeOuvir() && OUV.ativo()) { // sempre atento: a próxima fala chega em fraseOuvida
      if (dito !== null) agendarResposta(); else prazoConversa();
      return;
    }
    ouvirUmaFrase(9000).then(function (texto) {
      if (!emConversa) return; // o usuário tocou para parar
      if (texto && ehEco(texto)) { setTimeout(conversar, 300); return; }
      if (!texto && erroMicrofone && erroMicrofone !== "no-speech") {
        // erro de verdade: não fica religando sem parar
        errosSeguidos++;
        if (AVISOS_MIC[erroMicrofone] && (!/^(network|aborted)$/.test(erroMicrofone) || errosSeguidos >= 3) || errosSeguidos >= 3) {
          aviso(AVISOS_MIC[erroMicrofone] || "O microfone parou de responder (" + erroMicrofone + "). Recarregue a página."); errosSeguidos = 0; emConversa = false; voltarAVigia(); return;
        }
        setTimeout(conversar, 1200 * errosSeguidos); return;
      }
      if (texto) errosSeguidos = 0;
      if (!texto) {
        // silêncio: NÃO encerra — continua esperando você falar (só encerra sozinho após silêncio bem longo, por segurança)
        silenciosSeguidos++;
        if (silenciosSeguidos >= 8) { silenciosSeguidos = 0; emConversa = false; falar("Vou ficar por aqui. É só me chamar quando precisar.").then(voltarAVigia); return; }
        setTimeout(conversar, 200);
        return;
      }
      silenciosSeguidos = 0;
      if (palavrasDeDescanso.test(texto) && texto.split(" ").length <= 5) { // você mandou encerrar
        adicionarMensagem("eu", texto);
        emConversa = false;
        falar("Beleza, tô por aqui quando precisar.").then(voltarAVigia);
        return;
      }
      processar(texto, null).then(function () { if (emConversa) setTimeout(conversar, 600); }); // pausa curta: a voz termina de sair da caixa de som antes de ouvir de novo
    });
  }

  // "como está?", "já terminou?": responde com o andamento real, direto do servidor
  var PERGUNTA_ANDAMENTO = /\b(como (e que )?(esta|ta|anda|vai|ficou)|ja (terminou|acabou|ficou pront\w|fez|esta pront\w)|ta pront\w|esta pront\w|falta muito|em que pe|andamento)\b/;
  function processar(texto, imagem) {
    if (texto && !arguments[1] && senhaPainel() && palavras(texto).length <= 12 && PERGUNTA_ANDAMENTO.test(N.normalizar(texto))) {
      var eu = this, tudo = arguments;
      return apiAgentes("andamento").catch(function () { return {}; }).then(function (j) {
        if (!j.fala) return pensarEResponder.apply(eu, tudo);
        adicionarMensagem("eu", tudo[0]); historico.push({ papel: "user", texto: tudo[0] }, { papel: "model", texto: j.fala }); adicionarMensagem("ia", j.fala); mudarEstado("falando"); return falar(j.fala);
      });
    }
    return pensarEResponder.apply(this, arguments);
  }
  function pensarEResponder(texto, imagem) {
    adicionarMensagem("eu", texto, imagem ? { imagem: imagem.previa } : null);
    mudarEstado("pensando");
    var tempoReal = cfg.cerebro === "servidor" && senhaPainel() && !vozDaIA();
    var resposta = tempoReal
      ? conversarEmTempoReal(texto, imagem).catch(function (e) {
          if (e.jaFalou) throw e;
          historico.pop(); // tira a pergunta: o modo antigo coloca de novo
          return perguntarAoCerebro(texto, imagem);
        })
      : perguntarAoCerebro(texto, imagem);
    return resposta.then(function (r) {
      var link = N.linkDaAcao(r.acao);
      if (!r.falada) { adicionarMensagem("ia", r.fala, link ? { link: link } : null); mudarEstado("falando"); }
      return (r.falada ? Promise.resolve() : falar(r.fala)).then(function () {
        if (r.interrompida) return; // tocou para interromper: a conversa segue ouvindo
        var ac = r.acao;
        if (ac && NAT && /^(abrir_app|alarme|timer|lanterna|musica|volume|navegar|tocar|escrever|rolar|ler_tela)$/.test(ac.tipo)) {
          var mapa = { abrir_app: ["abrirApp", { nome: ac.nome }], alarme: ["alarme", { hora: Number(ac.hora) || 0, minuto: Number(ac.minuto) || 0, mensagem: ac.mensagem || "HERUPU" }],
            timer: ["timer", { segundos: Number(ac.segundos) || 60 }], lanterna: ["lanterna", { ligar: ac.ligar !== false }],
            musica: ["tocarMusica", { busca: ac.busca || ac.nome || "", app: ac.app || "" }], volume: ["volume", { acao: ac.acao || "", nivel: ac.nivel }],
            navegar: ["navegar", { acao: ac.acao }], tocar: ["tocarNaTela", { nome: ac.nome }], escrever: ["escreverNaTela", { texto: ac.texto }],
            rolar: ["rolarTela", { direcao: ac.direcao || "baixo" }], ler_tela: ["lerTela", {}] }[ac.tipo];
          return nativo(mapa[0], mapa[1]).then(function (res) {
            if (ac.tipo === "ler_tela" && res && res.texto) return falar(String(res.texto).slice(0, 600));
            if (res && res.ok === false && res.mensagem) adicionarMensagem("ia", res.mensagem);
          }).catch(function (e) { adicionarMensagem("ia", e.message); });
        }
        if (r.acao && /^(biblia|devocional|plano)$/.test(r.acao.tipo) && window.HerupuBiblia) {
          emConversa = false;
          voltarAVigia();
          return window.HerupuBiblia.executar(r.acao, function () { mostrarVista("biblia"); });
        }
        if (r.acao && r.acao.tipo === "foto") { emConversa = false; abrirCamera(); return; }
        if (r.acao && r.acao.tipo === "marketing") { abrirPainel("marketing.html"); return; }
        if (r.acao && r.acao.tipo === "mostrar") { // troca de tela por voz; a conversa segue
          var tela = N.normalizar(r.acao.tela || ""); if (/^(agentes|atendimento|marketing)$/.test(tela)) abrirPainel(tela + ".html"); else if (/^(assistente|biblia|ajustes)$/.test(tela)) mostrarVista(tela); return;
        }
        if (r.acao && /^(equipe|complementar|cancelar|lembrar|lembrete|pc|pilotar)$/.test(r.acao.tipo)) return executarNaEquipe(r.acao);
        if (r.acao && r.acao.tipo === "post_marketing") return criarRascunhoMarketing(r.acao);
        if (link) { if (!(podeOuvir() && OUV.ativo())) emConversa = false; abrirLink(link); }
      });
    }).catch(function (erro) {
      adicionarMensagem("ia", "Não consegui pensar agora: " + erro.message);
      emConversa = false;
      return falar("Não consegui me conectar ao cérebro.").then(voltarAVigia);
    });
  }

  // agente de marketing: cria o rascunho no servidor (a senha fica salva neste aparelho pelo painel)
  function criarRascunhoMarketing(ac) {
    var senhaMkt = "";
    try { senhaMkt = localStorage.getItem("herupu-mkt-senha") || ""; } catch (e) { /* ok */ }
    if (!senhaMkt) { adicionarMensagem("ia", "Para eu criar posts, entre uma vez no painel de Marketing (menu de baixo) com a senha."); return; }
    var redes = (Array.isArray(ac.redes) ? ac.redes : [ac.redes || "instagram"]).map(function (x) { return String(x).toLowerCase(); });
    var quando = ac.quando && !isNaN(Date.parse(ac.quando)) ? new Date(ac.quando).toISOString() : null;
    return fetch("/api/mkt/rascunho-voz", {
      method: "POST", headers: { "Content-Type": "application/json", "x-herupu-senha": senhaMkt },
      body: JSON.stringify({ tema: String(ac.tema || ""), redes: redes, quando: quando })
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.erro || "erro " + r.status); return j; }); })
      .then(function (p) { adicionarMensagem("ia", "Rascunho criado no Marketing:\n\n" + p.legenda, { link: "marketing.html" }); })
      .catch(function (e) { adicionarMensagem("ia", "Não consegui criar o rascunho: " + e.message); });
  }

  function abrirLink(link) {
    var segue = podeOuvir() && OUV.ativo() && emConversa;
    if (/^https?:/.test(link)) {
      if (APP) paraOPrograma({ abrir: link }); // no programa: abre no navegador do Windows e o HERUPU continua conversando
      else { var j = window.open(link, "_blank"); if (j) try { j.opener = null; } catch (e) { /* ok */ } else adicionarMensagem("ia", "O navegador segurou a página. Toque para abrir:", { link: link }); }
    } else { var a = document.createElement("a"); a.href = link; document.body.appendChild(a); a.click(); a.remove(); }
    if (!segue) voltarAVigia();
  }

  function voltarAVigia() {
    emConversa = false;
    if (!NAT && OUV && OUV.ativo()) { if (dito !== null) conversar(); else mudarEstado("vigia"); return; }
    if (!NAT) { mudarEstado("parado"); return; } // navegador: conversa encerrada, volta ao repouso (toque na esfera para falar de novo)
    if (estado === "parado") return;
    if (!fluxo && (NAT ? cfg.modo === "palmas" : cfg.modo !== "voz")) { mudarEstado("parado"); return; }
    mudarEstado("vigia");
    iniciarVigiaDeVoz();
  }

  // ------------------------------------------------------------------ ligar / desligar a vigia
  var travaTela = null;
  function manterTelaLigada() {
    if (!("wakeLock" in navigator)) return;
    navigator.wakeLock.request("screen").then(function (t) { travaTela = t; }).catch(function () { /* ok */ });
  }

  function ligarVigia() {
    aviso("");
    if (!navigator.mediaDevices || !window.isSecureContext) {
      aviso("Abra o app por um endereço https para usar o microfone.");
      return;
    }
    if (podeOuvir()) { alternarEscuta(true).then(function () { if (OUV.ativo()) conversar(); }); return; }
    if (!NAT) { acordar("toque"); return; } // navegador: toca na esfera e já começa a conversa (sem escuta contínua)
    // no APK, com o app na tela, quem ouve é o reconhecimento do Android ("Herupu");
    // as palmas pelo app só no modo "só palmas" (para os dois não disputarem o microfone).
    // Com o app minimizado, as palmas ficam com o serviço do Android.
    var usarPalmasAqui = NAT ? cfg.modo === "palmas" : cfg.modo !== "voz";
    var pronto = permissaoMicrofone().then(function (ok) {
      if (!ok) throw new Error("permissao");
      return usarPalmasAqui ? iniciarMicrofone() : null;
    });
    pronto.then(function () {
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
      mudarEstado("vigia");
      manterTelaLigada();
      iniciarVigiaDeVoz();
    }).catch(function () {
      aviso("O microfone foi bloqueado. Libere o microfone nas permissões do site e toque de novo.");
    });
  }
  function desligarVigia() {
    pararVigiaDeVoz();
    if (OUV && OUV.ativo()) { alternarEscuta(false); return; }
    if (recComando) try { recComando.abort(); } catch (e) { /* ok */ }
    pararMicrofone();
    calar();
    if (audioFala) { try { audioFala.pause(); } catch (e) { /* ok */ } }
    if (travaTela) { travaTela.release().catch(function () {}); travaTela = null; }
    emConversa = false;
    mudarEstado("parado");
  }

  // o navegador corta o microfone quando o app sai da tela
  var estavaEmVigia = false;
  document.addEventListener("visibilitychange", function () {
    if (OUV && OUV.ativo()) return; // no computador continua ouvindo em outra aba (o Chrome mostra o ícone do microfone)
    if (document.hidden) { estavaEmVigia = estado !== "parado"; if (estavaEmVigia) desligarVigia(); }
    else if (estavaEmVigia) { estavaEmVigia = false; ligarVigia(); }
  });

  // ------------------------------------------------------------------ câmera ao vivo + foto
  function pedirFoto() { $("arquivoFoto").click(); } // escolher da galeria
  var fluxoCam = null, camFacing = "environment";
  function abrirCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { pedirFoto(); return; }
    $("camera").hidden = false;
    iniciarCameraStream();
  }
  function iniciarCameraStream() {
    pararCameraStream();
    navigator.mediaDevices.getUserMedia({ video: { facingMode: camFacing }, audio: false })
      .then(function (s) { fluxoCam = s; var v = $("cameraVideo"); v.srcObject = s; if (v.play) v.play().catch(function () { /* ok */ }); })
      .catch(function () { fecharCamera(); aviso("Não consegui abrir a câmera. Verifique a permissão."); });
  }
  function pararCameraStream() { if (fluxoCam) { try { fluxoCam.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ok */ } fluxoCam = null; } }
  function fecharCamera() { pararCameraStream(); var c = $("camera"); if (c) c.hidden = true; }
  function virarCamera() { camFacing = (camFacing === "environment") ? "user" : "environment"; iniciarCameraStream(); }
  function capturarQuadro() {
    var v = $("cameraVideo"), w = v.videoWidth || 1280, h = v.videoHeight || 720;
    var max = 1280, esc = Math.min(1, max / Math.max(w, h));
    var c = document.createElement("canvas"); c.width = Math.round(w * esc); c.height = Math.round(h * esc);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    var dataUrl = c.toDataURL("image/jpeg", 0.85);
    return { tipo: "image/jpeg", base64: dataUrl.split(",")[1], previa: dataUrl };
  }
  // captura o que a câmera vê e manda para o cérebro (com a pergunta digitada ou falada)
  function analisarCamera(ouvir) {
    var img;
    try { img = capturarQuadro(); } catch (e) { aviso("Não consegui capturar a imagem."); return; }
    var perguntaDigitada = $("camPergunta").value.trim(); $("camPergunta").value = "";
    fecharCamera(); mostrarVista("assistente");
    var enviar = function (q) {
      var texto = (q || "").trim() || "Olhe esta imagem e descreva o que você vê de forma útil. Se eu perguntei algo, responda com objetividade.";
      if (AV() && AV().ativo() && AV().enviarImagem(img, texto)) { adicionarMensagem("eu", texto, { imagem: img.previa }); return; }
      pararVigiaDeVoz();
      processar(texto, img).then(function () { voltarAVigia(); });
    };
    if (ouvir) { mudarEstado("ouvindo"); ouvirUmaFrase(9000).then(enviar); }
    else enviar(perguntaDigitada);
  }
  function lerImagem(arquivo) {
    return new Promise(function (resolver, rejeitar) {
      var img = new Image(), url = URL.createObjectURL(arquivo);
      img.onload = function () {
        var max = 1280, esc = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement("canvas"); c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        var dataUrl = c.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(url);
        resolver({ tipo: "image/jpeg", base64: dataUrl.split(",")[1], previa: dataUrl });
      };
      img.onerror = rejeitar;
      img.src = url;
    });
  }

  // ------------------------------------------------------------------ núcleo vivo (juba.js) e painel de informações
  var anel = $("anel"), g = anel.getContext("2d"), tempo = 0, nivelSuave = 0, quadroAntes = 0;
  var reduzir = window.matchMedia("(prefers-reduced-motion: reduce)");
  window.HerupuJuba.seguir($("reator"));
  var mini = null;
  function desenhar(agora) {
    var dt = Math.min(0.05, ((agora || 0) - quadroAntes) / 1000 || 0.016); quadroAntes = agora || 0;
    if (!$("vista-assistente").hidden) {
      nivelSuave = nivelSuave * 0.85 + Math.min(1, nivelAtual * 7) * 0.15;
      if (estado === "falando" || estado === "acordando") nivelSuave = Math.max(nivelSuave, 0.32 + 0.22 * Math.sin(tempo * 9) + 0.12 * Math.sin(tempo * 23));
      if (!reduzir.matches) tempo += dt;
      window.HerupuJuba.desenhar(g, anel.width, anel.height, estado, reduzir.matches ? 0 : nivelSuave, tempo, dt);
    }
    else if ((mini = mini || $("esferaMini").getContext("2d"))) { // a mesma juba, pequena, nas outras telas
      nivelSuave = nivelSuave * 0.85 + Math.min(1, nivelAtual * 7) * 0.15; if (estado === "falando") nivelSuave = Math.max(nivelSuave, 0.32 + 0.22 * Math.sin(tempo * 9));
      if (!reduzir.matches) tempo += dt;
      window.HerupuJuba.desenhar(mini, 184, 184, estado, reduzir.matches ? 0 : nivelSuave, tempo, dt);
    }
    requestAnimationFrame(desenhar);
  }
  // só mostra o que é real: sem a senha do painel, diz como ligar
  var NOMES_CEREBRO = { nvidia: "NVIDIA", gemini: "Gemini", reserva: "Reserva grátis", claude: "Claude" };
  function info(id, texto, ligado) { var e = $(id); if (e) { e.textContent = texto; e.dataset.ligado = ligado ? "sim" : "nao"; } }
  function mostrarCerebro(nome, ms) {
    info("infoCerebro", NOMES_CEREBRO[nome] || nome || "–", true);
    if (ms) info("infoTempo", (ms / 1000).toFixed(1).replace(".", ",") + " s", ms < 3000);
  }
  function relogio() {
    var d = new Date();
    $("infoHora").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    $("infoData").textContent = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" }).replace(/\./g, "");
  }
  function atualizarInfo() {
    relogio();
    if (document.hidden || $("vista-assistente").hidden) return;
    if (!senhaPainel()) { info("infoPc", "Entre em Agentes"); info("infoEquipe", "Entre em Agentes"); info("infoLembrete", "Entre em Agentes"); return; }
    apiAgentes("estado").then(function (d) {
      var pc = d.pcs.filter(function (x) { return x.ligado; })[0], t = d.tarefas.filter(function (x) { return x.status === "trabalhando" || x.status === "fila"; });
      var l = d.lembretes.filter(function (x) { return Date.parse(x.quando) > Date.now(); })[0];
      info("infoPc", pc ? pc.nome : d.pcs.length ? "Desligado" : "Nenhum", !!pc);
      info("infoEquipe", t.length ? t.length + (t.length > 1 ? " trabalhos" : " trabalho") : "Livre", !!t.length);
      info("infoLembrete", l ? new Date(l.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " · " + l.texto : "Nenhum", !!l);
      var ul = $("agora"); ul.textContent = "";
      d.tarefas.slice(0, 4).forEach(function (x) {
        var li = document.createElement("li"), atual = x.passos.filter(function (p) { return p.status === "trabalhando"; })[0];
        li.dataset.s = x.status;
        var b = document.createElement("strong"); b.textContent = atual ? atual.nome + " trabalhando" : { fila: "Na fila", trabalhando: "Chefe planejando", pronto: "Pronto", erro: "Não concluiu" }[x.status];
        li.appendChild(b); li.appendChild(document.createTextNode(x.pedido)); ul.appendChild(li);
      });
      if (!d.tarefas.length) { var v = document.createElement("li"); v.textContent = "Nenhum trabalho ainda. Peça por voz ou na tela Agentes."; ul.appendChild(v); }
    }).catch(function () { info("infoPc", "Sem contato"); });
  }

  // ------------------------------------------------------------------ eventos
  $("reator").addEventListener("click", function () {
    if (AV() && AV().ativo()) { AV().parar("toque"); return; }
    if (estado === "parado") { ligarVigia(); return; }
    if (podeOuvir() && OUV.ativo()) {
      if (estado === "vigia") conversar(); else if (estado === "falando") calar(); else { emConversa = false; mudarEstado("vigia"); }
      return;
    }
    if (estado === "vigia") { acordar("toque"); return; }
    if (estado === "falando" && emConversa) { calar(); return; } // toque na fala: ele para e já escuta você
    // em conversa: toque encerra
    emConversa = false; silenciosSeguidos = 0;
    if (recComando) { try { recComando.abort(); } catch (e) { /* ok */ } recComando = null; }
    if (audioFala) { try { audioFala.pause(); } catch (e) { /* ok */ } }
    mudarEstado("parado");
  });
  $("reator").addEventListener("contextmenu", function (e) { e.preventDefault(); desligarVigia(); });

  $("botaoFalar").addEventListener("click", function () {
    if (AV() && AV().ativo()) { AV().parar("botão"); return; }
    if (aoVivoDisponivel()) { iniciarAoVivo(null).catch(function () { /* aviso já mostrado */ }); return; }
    if (podeOuvir()) {
      if (!OUV.ativo()) ligarVigia(); else if (estado === "falando") calar(); else if (estado === "vigia" || estado === "parado") conversar();
      return;
    }
    if (recComando) { try { recComando.stop(); } catch (e) { /* ok */ } return; } // já ouvindo: para a captura atual
    pararVigiaDeVoz();
    silenciosSeguidos = 0;
    conversar(); // entra no modo de conversa contínua (fica te ouvindo até você mandar encerrar)
  });

  $("formTexto").addEventListener("submit", function (e) {
    e.preventDefault();
    var t = $("texto").value.trim();
    if (!t) return;
    $("texto").value = "";
    if (AV() && AV().ativo() && AV().enviarTexto(t)) return;
    var voltar = estado;
    pararVigiaDeVoz();
    processar(t, null).then(function () { if (voltar === "parado") mudarEstado("parado"); else voltarAVigia(); });
  });

  $("botaoFoto").addEventListener("click", abrirCamera);
  $("botaoEscuta").addEventListener("click", function () { alternarEscuta(!OUV.ativo()); });
  $("camFechar").addEventListener("click", fecharCamera);
  $("camVirar").addEventListener("click", virarCamera);
  $("camFalar").addEventListener("click", function () { analisarCamera(true); });
  $("camEnviar").addEventListener("click", function () { analisarCamera(false); });
  $("camGaleria").addEventListener("click", function () { fecharCamera(); pedirFoto(); });
  $("arquivoFoto").addEventListener("change", function () {
    var arq = this.files && this.files[0];
    this.value = "";
    if (!arq) return;
    var voltar = estado;
    lerImagem(arq).then(function (img) {
      var pergunta = $("texto").value.trim() || "Olhe esta imagem e descreva o que você vê de forma útil e objetiva. Se for um documento (como uma conta de luz), leia os dados importantes. Responda ao que eu perguntar.";
      $("texto").value = "";
      if (AV() && AV().ativo() && AV().enviarImagem(img, pergunta)) { adicionarMensagem("eu", pergunta, { imagem: img.previa }); return; }
      pararVigiaDeVoz();
      return processar(pergunta, img);
    }).then(function () { if (voltar === "parado") mudarEstado("parado"); else voltarAVigia(); })
      .catch(function () { aviso("Não consegui abrir essa foto."); });
  });

  // ------------------------------------------------------------------ telas (Assistente, Bíblia, Ajustes)
  function mostrarVista(nome) {
    fecharCamera();
    ["assistente", "biblia", "ajustes", "painel"].forEach(function (v) { $("vista-" + v).hidden = v !== nome; });
    document.body.dataset.vista = nome;
    $("esferaFlutuante").hidden = nome === "assistente"; // na tela do assistente a esfera grande já aparece
    if (nome !== "painel" && /^#painel/.test(location.hash)) history.replaceState(null, "", location.pathname);
    document.querySelectorAll(".navegacao a").forEach(function (b) { if (nome === "painel" && painelAtual.indexOf(b.dataset.painel) === 0) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    document.querySelectorAll(".navegacao button").forEach(function (b) {
      if (b.dataset.vista === nome) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    if (nome === "ajustes") preencherAjustes();
    if (nome === "biblia" && window.HerupuBiblia) window.HerupuBiblia.iniciar();
    if (nome !== "biblia" && window.HerupuBiblia) window.HerupuBiblia.pararVoz();
    window.scrollTo(0, 0);
  }
  // Agentes, Atendimento e Marketing por cima, sem fechar a tela que ouve e fala
  var painelAtual = "";
  function abrirPainel(pagina) {
    pagina = String(pagina); if (!/^(agentes|atendimento|marketing)\.html([?#].*)?$/.test(pagina)) return;
    var q = $("quadro"), igual = painelAtual.split(/[?#]/)[0] === pagina; painelAtual = pagina;
    if (!igual || !q.getAttribute("src")) { var novo = q.cloneNode(false); novo.src = pagina; q.replaceWith(novo); } // troca o quadro para não encher o botão Voltar
    history.replaceState(null, "", "#painel/" + encodeURIComponent(pagina.split("?")[0]));
    mostrarVista("painel");
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"), h = a && a.getAttribute("href");
    if (h && /^(agentes|atendimento|marketing)\.html([?#]|$)/.test(h)) { e.preventDefault(); abrirPainel(h); }
  });
  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || e.source !== $("quadro").contentWindow || !e.data) return;
    if (e.data.herupu === "ir") { if (/^\.\//.test(e.data.para)) mostrarVista("assistente"); else abrirPainel(e.data.para); }
    if (e.data.herupu === "abrir" && /^https:\/\//.test(e.data.url)) abrirLink(e.data.url);
  });
  document.querySelectorAll(".navegacao button").forEach(function (b) {
    b.addEventListener("click", function () { mostrarVista(b.dataset.vista); });
  });
  // esfera flutuante: volta ao assistente; se estava parado, liga a escuta
  $("esferaFlutuante").addEventListener("click", function () {
    // em outra tela, tocar nela conversa sem sair de onde você está; dois toques voltam para o assistente
    if (podeOuvir() && !this.dataset.volta) {
      var ef = this; ef.dataset.volta = "1"; setTimeout(function () { delete ef.dataset.volta; }, 450);
      if (estado === "parado") ligarVigia(); else if (estado === "falando") calar(); else if (estado === "vigia" && OUV.ativo()) conversar();
      return;
    }
    mostrarVista("assistente");
    if (estado === "parado") ligarVigia();
  });

  // ajustes
  function preencherAjustes() {
    $("cfgNome").value = cfg.nome; $("cfgFrase").value = cfg.frase; $("cfgSaudacao").value = cfg.saudacao; $("cfgPausa").value = String(cfg.pausaFala || 2.2);
    $("cfgNegocio").value = cfg.negocio; $("cfgCerebro").value = cfg.cerebro; $("cfgChave").value = cfg.chave;
    $("cfgModelo").value = cfg.modelo; $("cfgServidor").value = cfg.servidor; $("cfgModo").value = cfg.modo;
    $("cfgSensibilidade").value = cfg.sensibilidade; $("saidaSensibilidade").textContent = cfg.sensibilidade;
    $("cfgBiblia").value = cfg.bibliaVersao || "almeida";
    $("cfgConversa").value = cfg.conversa || "aovivo";
    $("blocoAndroid").hidden = !NAT;
    $("blocoHome").hidden = !NAT;
    // no navegador essas opções não têm efeito e só confundem
    $("blocoConversa").hidden = $("blocoAcordar").hidden = !NAT; $("blocoLigacao").hidden = cfg.cerebro === "servidor";
    if (!senhaPainel()) $("ajCerebro").textContent = "Entre com a senha do painel para ligar a conversa rápida neste aparelho.";
    else apiAgentes("cerebros").then(function (c) {
      $("ajCerebro").textContent = "NVIDIA: " + (c.nvidia ? "chave salva" : "sem chave") + ". Gemini: " + (c.gemini ? "chave salva" : "sem chave") + ". Claude: " + (c.usarClaude ? "ligado para programar" : "desligado") +
        ". Primeiro a responder: " + (c.ordem === "nvidia" && c.nvidia ? "NVIDIA" : "Gemini") + ".";
    }).catch(function (e) { $("ajCerebro").textContent = "Não consegui verificar: " + e.message; });
    pintarControle();
    $("cfgEsferaFora").checked = !!cfg.esferaFora;
    $("cfgPalmasFundo").checked = !!cfg.palmasFundo;
    $("cfgHaUrl").value = cfg.haUrl || "";
    $("cfgHaToken").value = cfg.haToken || "";
    var sv = $("cfgVozAoVivo"); sv.innerHTML = "";
    VOZES_IA.forEach(function (v) { var o = document.createElement("option"); o.value = v[0]; o.textContent = v[1]; sv.appendChild(o); });
    sv.value = cfg.vozAoVivo || "Algenib";
    $("cfgModeloAoVivo").value = cfg.modeloAoVivo || PADRAO.modeloAoVivo;
    $("avisoSalvo").hidden = true;
    preencherVozes(); mostrarBlocos();
    bancoMusica("ler").then(function (b) { $("notaMusica").textContent = b ? "Toca a sua música ao acordar." : "Toca o som padrão ao acordar."; });
  }
  function mostrarBlocos() {
    var srv = $("cfgCerebro").value === "servidor";
    $("blocoGemini").hidden = srv; $("blocoServidor").hidden = !srv;
  }
  $("cfgCerebro").addEventListener("change", mostrarBlocos);
  if ($("btnControle")) $("btnControle").addEventListener("click", function () {
    if (!NAT) return;
    nativo("statusControle").then(function (r) {
      if (r.ligado && r.ligadoAoServidor) return nativo("soltarAparelho").then(function (x) { aviso(x.mensagem); pintarControle(); });
      if (r.ligado) return ligarCelular();
      querLigar = true;
      return nativo("abrirControle").then(function () { aviso("Na lista, toque em HERUPU e ligue. Depois volte aqui."); });
    }).catch(function (e) { aviso(e.message); });
  });
  // controle do celular: 1) Acessibilidade ligada no Android; 2) o próprio celular pergunta e se liga ao servidor
  var querLigar = false;
  function pintarControle() {
    if (!NAT) return;
    nativo("statusControle").then(function (r) {
      $("notaControle").textContent = !r.ligado ? "Desligado. O Android vai pedir para ligar o HERUPU na lista de Acessibilidade." : r.ligadoAoServidor ? "Ligado. Ele obedece por aqui e pelo computador." : "Falta um passo: toque no botão para o celular receber os pedidos.";
      $("btnControle").textContent = r.ligado && r.ligadoAoServidor ? "DESLIGAR CONTROLE DO CELULAR" : "LIGAR CONTROLE DO CELULAR";
    }).catch(function () { /* app antigo */ });
  }
  function ligarCelular() {
    if (!senhaPainel()) { aviso("Entre primeiro com a senha na tela Agentes."); abrirPainel("agentes.html"); return Promise.resolve(); }
    return apiChamar("/api/pc/codigo").then(function (j) { return nativo("ligarAparelho", { codigo: j.codigo }); }).then(function (r) { querLigar = false; aviso(r.mensagem); pintarControle(); });
  }
  if (NAT && NAT.addListener) NAT.addListener("resume", function () {
    if (!querLigar) return;
    setTimeout(function () { nativo("statusControle").then(function (r) { if (r.ligado && !r.ligadoAoServidor && querLigar) return ligarCelular(); }).catch(function (e) { aviso(e.message); }); }, 800);
  });
  $("cfgSensibilidade").addEventListener("input", function () { $("saidaSensibilidade").textContent = this.value; });
  $("salvarAjustes").addEventListener("click", function () {
    cfg.nome = $("cfgNome").value.trim() || PADRAO.nome;
    cfg.frase = $("cfgFrase").value.trim() || PADRAO.frase;
    cfg.saudacao = $("cfgSaudacao").value.trim(); cfg.pausaFala = Number($("cfgPausa").value) || 2.2;
    cfg.negocio = $("cfgNegocio").value.trim();
    cfg.cerebro = $("cfgCerebro").value;
    cfg.chave = $("cfgChave").value.trim();
    cfg.modelo = $("cfgModelo").value.trim() || PADRAO.modelo;
    cfg.servidor = $("cfgServidor").value.trim();
    cfg.modo = $("cfgModo").value;
    cfg.sensibilidade = Number($("cfgSensibilidade").value) || 5;
    cfg.voz = $("cfgVoz").value; cfg.vozEscolhida = cfg.voz !== "padrao";
    cfg.bibliaVersao = $("cfgBiblia").value;
    cfg.conversa = NAT ? $("cfgConversa").value : "turnos";
    cfg.esferaFora = $("cfgEsferaFora").checked;
    cfg.palmasFundo = $("cfgPalmasFundo").checked;
    cfg.haUrl = $("cfgHaUrl").value.trim();
    cfg.haToken = $("cfgHaToken").value.trim();
    aplicarSegundoPlano();
    cfg.vozAoVivo = $("cfgVozAoVivo").value || "Algenib";
    cfg.modeloAoVivo = $("cfgModeloAoVivo").value.trim() || PADRAO.modeloAoVivo;
    salvar(); aplicarIdentidade(); vozDeVigiaFalhou = false;
    if (detector) detector.c.energiaMinima = energiaDaSensibilidade(cfg.sensibilidade);
    if (estado !== "parado") { desligarVigia(); ligarVigia(); }
    $("avisoSalvo").hidden = false;
    setTimeout(function () { mostrarVista("assistente"); }, 700);
  });
  $("ouvirVoz").addEventListener("click", function () {
    var antes = cfg.voz, antesE = cfg.vozEscolhida; cfg.voz = $("cfgVoz").value; cfg.vozEscolhida = true; vozNaturalFalhou = 0;
    falar("Oi, Aécio. Eu começaria pelo orçamento das câmeras, porque o cliente já vê o valor na hora. O que você acha?"); cfg.voz = antes; cfg.vozEscolhida = antesE;
  });
  $("escolherMusica").addEventListener("click", function () { $("arquivoMusica").click(); });
  $("arquivoMusica").addEventListener("change", function () {
    var arq = this.files && this.files[0]; this.value = "";
    if (!arq) return;
    bancoMusica("gravar", arq).then(function () { $("notaMusica").textContent = "Toca a sua música ao acordar: " + arq.name; });
  });
  $("removerMusica").addEventListener("click", function () {
    bancoMusica("apagar").then(function () { $("notaMusica").textContent = "Toca o som padrão ao acordar."; });
  });
  $("testarAbertura").addEventListener("click", function () {
    tocarAbertura().then(function () { setTimeout(function () { baixarMusica(0.25); falar(cfg.saudacao).then(function () { baixarMusica(0); }); }, 2200); });
  });

  if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = function () { if (!$("vista-ajustes").hidden) preencherVozes(); };

  // ------------------------------------------------------------------ inteligência compartilhada (Bíblia)
  function consultarIA(instrucao, mensagem) {
    if (cfg.cerebro === "servidor") {
      if (!cfg.servidor) return Promise.reject(new Error("Informe o endereço do servidor nos Ajustes."));
      return fetch(cfg.servidor, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensagem: mensagem, historico: [], instrucoes: instrucao })
      }).then(function (r) {
        if (r.ok) return r.text();
        return r.json().then(
          function (j) { throw new Error((j && j.fala) || ("O servidor respondeu com erro " + r.status + ".")); },
          function () { throw new Error("O servidor respondeu com erro " + r.status + "."); });
      });
    }
    if (!cfg.chave) return Promise.reject(new Error("Falta a sua chave do Google. Abra Ajustes e cole a chave."));
    return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(cfg.modelo) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucao }] },
        contents: [{ role: "user", parts: [{ text: mensagem }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.7 }
      })
    }).then(function (resp) {
      return resp.json().then(function (j) {
        if (!resp.ok) throw new Error((j.error && j.error.message) || ("Erro " + resp.status));
        var c = j.candidates && j.candidates[0];
        return (c && c.content && c.content.parts || []).map(function (p) { return p.text || ""; }).join("");
      });
    }).catch(function (e) { if (e instanceof TypeError) throw new Error("Sem internet para falar com a inteligência."); throw e; });
  }
  function calar() {
    falaAtual++;
    if (fonteVoz) { try { var f = fonteVoz; fonteVoz = null; f.stop(); } catch (e) { /* ok */ } }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    if (audioFala) { try { audioFala.pause(); audioFala.onended && audioFala.onended(); } catch (e) { /* ok */ } }
  }
  window.HerupuIA = { cfg: function () { return cfg; }, consultar: consultarIA, falar: falar, calar: calar };

  // ------------------------------------------------------------------ início
  // Instalação local (HERUPU no PC): o servidor local entrega a configuração pronta
  function configLocal() {
    // só existe quando o app é servido pelo HERUPU (no PC ou pelo link do celular)
    return fetch("config-local.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
      if (c && c.servidor === "@origem") c.servidor = location.origin + "/api/chat";
      if (c && cfg.servidor && cfg.servidor.indexOf(location.origin) !== 0 && cfg.versaoLocal === c.versaoLocal) cfg.servidor = c.servidor;
      // aplica quando é a primeira vez ou quando a instalação local mandou uma versão nova
      if (c && cfg.versaoLocal !== c.versaoLocal) { Object.assign(cfg, c); salvar(); }
      if (!NAT) cfg.conversa = "turnos";
    }).catch(function () { /* sem servidor local */ });
  }
  aplicarIdentidade();
  mudarEstado("parado");
  var aguardandoSobreposicao = false;
  function aplicarSegundoPlano() {
    if (!NAT) return;
    nativo("segundoPlano", { esfera: !!cfg.esferaFora, palmas: !!cfg.palmasFundo, sensibilidade: cfg.sensibilidade })
      .then(function (r) {
        if (r && r.pedirPermissao === "sobreposicao") { aguardandoSobreposicao = true; aviso("Ative “Sobrepor a outros apps” para o HERUPU e volte. A esfera liga sozinha."); }
        else if (r && r.pedirPermissao === "microfone") aviso("Libere o microfone para o HERUPU ouvir as palmas com o app minimizado.");
        else if (r && r.ok) { aguardandoSobreposicao = false; if (cfg.esferaFora || cfg.palmasFundo) aviso(""); }
      }).catch(function () { /* ok */ });
  }
  if (NAT) {
    // acordou pelas palmas (app minimizado), pela esfera, pela notificação ou pela palavra
    NAT.addListener("acordar", function (e) {
      mostrarVista("assistente");
      var motivo = (e && e.motivo) || "toque";
      if (AV() && AV().ativo()) return;
      if (estado === "parado") { ligarVigia(); setTimeout(function () { acordar(motivo); }, 700); }
      else if (estado === "vigia") acordar(motivo);
    });
    setTimeout(aplicarSegundoPlano, 1500);
    // ao voltar para o app (ex.: depois de dar a permissão de sobreposição), religa a esfera/palmas
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && (cfg.esferaFora || cfg.palmasFundo || aguardandoSobreposicao)) setTimeout(aplicarSegundoPlano, 400);
    });
    if (NAT.addListener) NAT.addListener("resume", function () { if (cfg.esferaFora || cfg.palmasFundo) aplicarSegundoPlano(); });
  }
  if (!Reconhecimento && !NAT) aviso("Para falar com o " + cfg.nome + ", use o Chrome no Android. No iPhone, use o Safari atualizado.");
  configLocal().then(function () {
    aplicarIdentidade();
    if (!cfg.chave && cfg.cerebro === "gemini") adicionarMensagem("ia", "Olá! Antes de começar, toque em Ajustes (embaixo, à direita) e cole a sua chave grátis do Google. Lá tem o link para pegar a chave.");
    else adicionarMensagem("ia", "Tudo pronto. Diga “" + cfg.frase + "” e fale comigo.");
    // já abre escutando se o microfone está liberado e você não desligou a escuta
    pintarEscuta();
    if (APP) return iniciarNoPrograma();
    if (!podeOuvir() || cfg.sempreOuvindo === false || !navigator.permissions) return;
    // com o programa aberto no PC, a aba do navegador não disputa a conversa com ele
    apiAgentes("estado").catch(function () { return { pcs: [] }; }).then(function (d) {
      if (!/Android|iPhone|iPad/.test(navigator.userAgent) && d.pcs.some(function (p) { return p.ligado && p.janela; })) { aviso("O HERUPU está aberto no programa do computador. Para falar por aqui, toque em LIGAR ESCUTA."); return; }
    navigator.permissions.query({ name: "microphone" }).then(function (p) { if (p.state === "granted" && estado === "parado") alternarEscuta(true); }, function () { /* espera o toque */ });
    });
  });
  desenhar();
  atualizarInfo(); setInterval(atualizarInfo, 10000);
  // No programa do Windows: entra com a senha uma vez, liga o PC sozinho (sem código) e já fica ouvindo
  function iniciarNoPrograma() {
    var comecou = false;
    function pronto() {
      if (comecou || !senhaPainel()) return; comecou = true;
      if (painelAtual) mostrarVista("assistente");
      pintarEscuta(); if (cfg.sempreOuvindo !== false) alternarEscuta(true);
      paraOPrograma({ pronto: true });
    }
    APP.addEventListener("message", function (e) {
      if (e.data === "codigo" && senhaPainel()) apiChamar("/api/pc/codigo").then(function (j) { paraOPrograma({ parear: j.codigo }); }).catch(function (er) { aviso("Não consegui ligar o computador: " + er.message); });
      if (e.data === "conversar" && podeOuvir()) { if (estado === "falando") calar(); else if (estado === "vigia") conversar(); else if (estado === "parado") ligarVigia(); }
    });
    window.addEventListener("storage", function () { pronto(); }); // entrou com a senha no quadro
    if (!senhaPainel()) { abrirPainel("agentes.html"); adicionarMensagem("ia", "Entre com a sua senha uma vez. Depois eu ligo tudo sozinho."); }
    pronto();
  }
  // atalho vindo do núcleo do PC: #biblia/ler/João/3, #biblia/devocional, #biblia/plano
  function abrirPeloEndereco() {
    var partes = decodeURIComponent(location.hash.replace(/^#/, "")).split("/");
    if (partes[0] === "painel") { abrirPainel(partes.slice(1).join("/")); return; }
    if (partes[0] !== "biblia" || !window.HerupuBiblia) return;
    var acao = partes[1] === "devocional" ? { tipo: "devocional" } : partes[1] === "plano" ? { tipo: "plano" }
      : { tipo: "biblia", livro: partes[2] || "João", capitulo: Number(partes[3]) || 1 };
    window.HerupuBiblia.executar(acao, function () { mostrarVista("biblia"); });
  }
  window.addEventListener("hashchange", abrirPeloEndereco);
  setTimeout(abrirPeloEndereco, 300);
  if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(function () { /* ok */ });
})();
