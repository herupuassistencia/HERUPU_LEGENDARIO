/* HERUPU — Agentes, Atendimento e Marketing abrem DENTRO da tela principal, para a conversa por voz não parar.
   Aberta sozinha, a página volta para dentro do HERUPU. Dentro dele, os links "Assistente" e entre painéis avisam a tela principal. */
(function () {
  "use strict";
  var dentro = window.top !== window.self;
  if (!dentro) {
    if (!/[?&]sozinha=1/.test(location.search)) location.replace("./#painel/" + encodeURIComponent(location.pathname.split("/").pop() + location.search + location.hash));
    return;
  }
  document.documentElement.classList.add("dentro");
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"); if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    var h = a.getAttribute("href"); if (h.charAt(0) === "#" || !/^(\.\/|agentes\.html|atendimento\.html|marketing\.html)/.test(h)) return;
    e.preventDefault(); parent.postMessage({ herupu: "ir", para: h }, location.origin);
  });
  // login da Meta, Google e TikTok não abre dentro de outra página: vai para uma aba própria
  window.HerupuIrPara = function (url) { if (!window.open(url, "_blank", "noopener")) parent.postMessage({ herupu: "abrir", url: url }, location.origin); };
})();
