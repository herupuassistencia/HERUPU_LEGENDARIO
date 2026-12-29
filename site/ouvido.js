/*
 * HERUPU — ouvido do navegador: escuta sem parar, percebe quando você fala e manda só a fala para o servidor transcrever.
 * Usa o microfone com cancelamento de eco. Não depende do reconhecimento de voz do Chrome. Há sempre um botão visível para desligar.
 */
(function () {
  "use strict";
  var ctx = null, fluxo = null, no = null, op = null, ligado = false;
  var piso = 0.004, bloco = [], tamBloco = 0, antes = [], fala = null, calado = 0, altos = 0, enviando = 0;
  var CODIGO = "class C extends AudioWorkletProcessor{process(e){const c=e[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('herupu-captura',C)";

  function para16k(blocos, taxa) {
    var n = blocos.reduce(function (s, b) { return s + b.length; }, 0), tudo = new Float32Array(n), p = 0;
    blocos.forEach(function (b) { tudo.set(b, p); p += b.length; });
    var passo = taxa / 16000, m = Math.floor(n / passo), saida = new Int16Array(m);
    for (var i = 0; i < m; i++) { // média das amostras: reduz a taxa sem criar chiado
      var a = Math.floor(i * passo), z = Math.max(a + 1, Math.floor((i + 1) * passo)), s = 0, q = 0;
      for (var k = a; k < z && k < n; k++) { s += tudo[k]; q++; }
      saida[i] = Math.max(-1, Math.min(1, s / (q || 1))) * 32767;
    }
    return saida;
  }
  function analisar(b) {
    var s = 0, i; for (i = 0; i < b.length; i++) s += b[i] * b[i];
    var v = Math.sqrt(s / b.length), falando = op.falando(), dur = b.length / ctx.sampleRate;
    op.nivel(v);
    // enquanto ele fala, só uma voz bem clara e seguida interrompe
    var limiar = Math.max(falando ? 0.02 : 0.006, piso * (falando ? 6 : 3.2)), alto = v > limiar;
    if (!fala) {
      if (!alto) piso = Math.min(0.03, piso * 0.97 + v * 0.03);
      antes.push(b); while (antes.length * dur > 0.5) antes.shift();
      altos = alto ? altos + 1 : Math.max(0, altos - 1);
      if (altos * dur >= (falando ? 0.35 : 0.10)) { fala = { blocos: antes, voz: altos * dur, total: 0, porCima: falando }; antes = []; altos = 0; calado = 0; op.comecou(falando); }
      return;
    }
    fala.blocos.push(b); fala.total += dur;
    if (v > limiar * 0.7) { calado = 0; fala.voz += dur; } else calado += dur;
    if (calado >= (fala.voz < 0.7 ? 0.6 : 0.85) || fala.total > 27) {
      var f = fala, calado2 = calado; fala = null; calado = 0;
      if (f.total > 27 && f.voz > 25) piso = Math.min(0.03, v); // ruído contínuo: reaprende o silêncio
      if (f.voz < 0.22) { op.nada(f.porCima); return; }
      f.fim = Date.now() - calado2 * 1000; enviar(f);
    }
  }
  function enviar(f) {
    if (enviando >= 4) { op.nada(f.porCima); return; }
    enviando++;
    fetch("/api/ouvir", { method: "POST", headers: { "Content-Type": "application/octet-stream", "x-herupu-senha": op.senha() }, body: para16k(f.blocos, ctx.sampleRate).buffer })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error(j.erro || "erro " + r.status), { status: r.status }); return j; }); })
      .then(function (j) { enviando--; if (!ligado) return; if (j.texto && /[a-zà-ú0-9]/i.test(j.texto)) op.frase(j.texto, f.porCima, f.fim); else op.nada(f.porCima); },
        function (e) { enviando--; if (ligado) { op.nada(f.porCima); op.erro(e); } });
  }
  function ligar(opcoes) {
    if (ligado) return Promise.resolve();
    op = opcoes;
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).then(function (s) {
      fluxo = s; ctx = new (window.AudioContext || window.webkitAudioContext)();
      s.getAudioTracks()[0].onended = function () { desligar(); op.erro(new Error("o microfone foi desconectado")); };
      return ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([CODIGO], { type: "text/javascript" })));
    }).then(function () {
      no = new AudioWorkletNode(ctx, "herupu-captura", { numberOfOutputs: 1 });
      no.port.onmessage = function (e) {
        if (!ligado) return;
        bloco.push(e.data); tamBloco += e.data.length;
        if (tamBloco < 1024) return;
        var b = new Float32Array(tamBloco), p = 0; bloco.forEach(function (x) { b.set(x, p); p += x.length; });
        bloco = []; tamBloco = 0; analisar(b);
      };
      ctx.createMediaStreamSource(fluxo).connect(no); no.connect(ctx.destination); // o nó não gera som
      ligado = true; piso = 0.004; fala = null; antes = [];
      if (ctx.state === "suspended") return Promise.race([ctx.resume(), new Promise(function (r) { setTimeout(r, 800); })]);
    }).then(function () {
      if (ctx.state === "running") return;
      var acordar = function () { if (ctx) ctx.resume(); };
      document.addEventListener("pointerdown", acordar, { once: true }); document.addEventListener("keydown", acordar, { once: true });
    }).catch(function (e) { desligar(); throw e; });
  }
  function desligar() {
    ligado = false; fala = null;
    if (fluxo) fluxo.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
    if (ctx) ctx.close().catch(function () { /* ok */ });
    ctx = fluxo = no = null;
  }
  window.HerupuOuvido = { ligar: ligar, desligar: desligar, ativo: function () { return ligado; }, ocupado: function () { return ligado && (!!fala || enviando > 0); }, rodando: function () { return !!(ligado && ctx && ctx.state === "running"); } };
})();
