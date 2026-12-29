/*
 * HERUPU — o núcleo vivo: esfera azul de pontos com uma juba de circuitos verde neon (a juba do Leão HERUPU).
 * Cada estado muda o desenho: parado (apagado), escutando (respira), ouvindo (fios abrem com a sua voz),
 * pensando (pulsos correm pelos circuitos) e falando (a juba vibra). Os fios se inclinam para o dedo ou o mouse.
 */
(function () {
  "use strict";
  var TAU = Math.PI * 2, FIOS = 126, PONTOS = 260, fios = [], pontos = [], i;
  // sorteio fixo: a juba é sempre a mesma, em qualquer aparelho
  var semente = 7;
  function sorte() { semente = (semente * 16807) % 2147483647; return semente / 2147483647; }
  for (i = 0; i < FIOS; i++) {
    var a = (i / FIOS) * TAU + (sorte() - 0.5) * 0.09;
    // mais cheia em cima e dos lados, curta embaixo (como a barba)
    var cheia = 0.62 + 0.38 * Math.pow((1 - Math.sin(a)) / 2, 0.7);
    fios.push({ a: a, c: cheia * (0.72 + sorte() * 0.42), curva: (sorte() - 0.5) * 0.9, fase: sorte() * TAU, no: i % 6 === 0 || i % 6 === 1 && i % 4 === 1, grosso: 1.3 + sorte() * 2.1, vel: 0.5 + sorte() * 0.8 });
  }
  for (i = 0; i < PONTOS; i++) { // pontos bem distribuídos numa esfera
    var y = 1 - (2 * (i + 0.5)) / PONTOS, r = Math.sqrt(1 - y * y), t = i * 2.39996;
    pontos.push({ x: Math.cos(t) * r, y: y, z: Math.sin(t) * r, f: sorte() * TAU });
  }
  var lento = 0, leve = false; // aparelho fraco: desenha metade dos fios sozinho
  var suave = { luz: 0.3, abre: 0, corre: 0.2, gira: 0 }, alvo = { x: 0, y: 0 }, olho = { x: 0, y: 0 };
  var MODOS = { // luz, abertura, velocidade dos pulsos, giro
    parado: [0.34, 0, 0.12, 0.10], vigia: [0.72, 0.05, 0.3, 0.18], acordando: [1, 0.30, 1.4, 0.9],
    ouvindo: [1, 0.12, 0.5, 0.25], pensando: [0.95, 0.02, 2.4, 1.3], falando: [1, 0.10, 0.9, 0.4]
  };

  function desenhar(g, w, h, estado, nivel, tempo, dt) {
    if (!leve) { lento = lento * 0.97 + dt * 0.03; if (tempo > 3 && lento > 0.034) leve = true; }
    var m = MODOS[estado] || MODOS.vigia, k = Math.min(1, dt * 4);
    suave.luz += (m[0] - suave.luz) * k; suave.abre += (m[1] + nivel * 0.34 - suave.abre) * Math.min(1, dt * 12);
    suave.corre += (m[2] - suave.corre) * k; suave.gira += m[3] * dt;
    olho.x += (alvo.x - olho.x) * k; olho.y += (alvo.y - olho.y) * k;
    var cx = w / 2, cy = h * 0.5, R = Math.min(w, h) * 0.165, L = suave.luz, resp = 1 + Math.sin(tempo * 1.7) * 0.02;
    g.clearRect(0, 0, w, h);

    // clarão de fundo
    var c = g.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 2.9);
    c.addColorStop(0, "rgba(28,104,255," + 0.34 * L + ")"); c.addColorStop(0.5, "rgba(24,220,130," + 0.16 * L + ")"); c.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = c; g.fillRect(0, 0, w, h);

    // aro de marcação
    g.lineWidth = 1.2;
    for (i = 0; i < 72; i++) {
      var an = (i / 72) * TAU + suave.gira * 0.12, r1 = R * 2.78, r2 = r1 + (i % 6 ? 5 : 12);
      g.strokeStyle = i % 6 ? "rgba(70,140,255," + 0.28 * L + ")" : "rgba(57,255,136," + 0.6 * L + ")";
      g.beginPath(); g.moveTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1); g.lineTo(cx + Math.cos(an) * r2, cy + Math.sin(an) * r2); g.stroke();
    }

    // juba
    g.globalCompositeOperation = "lighter"; g.lineCap = "round";
    fios.forEach(function (f, n) {
      if (leve && n % 2) return;
      var onda = Math.sin(tempo * f.vel * 1.6 + f.fase) * 0.10 + Math.sin(tempo * 7 * f.vel + f.fase * 3) * nivel * 0.16;
      var dx = Math.cos(f.a), dy = Math.sin(f.a), puxa = 0.16 * (dx * olho.x + dy * olho.y);
      var comp = R * (1.32 * f.c + suave.abre * (1.1 + f.vel) + puxa) * resp, px = -dy, py = dx, lado = (f.curva + onda) * comp * 0.62;
      var x0 = cx + dx * R * 0.96, y0 = cy + dy * R * 0.96, x2 = cx + dx * (R + comp) + px * lado * 0.7 + olho.x * R * 0.12, y2 = cy + dy * (R + comp) + py * lado * 0.7 + olho.y * R * 0.12;
      var x1 = cx + dx * (R + comp * 0.5) - px * lado, y1 = cy + dy * (R + comp * 0.5) - py * lado;
      var cor = g.createLinearGradient(x0, y0, x2, y2);
      cor.addColorStop(0, "rgba(40,120,255," + 0.75 * L + ")"); cor.addColorStop(0.3, "rgba(24,225,140," + 0.8 * L + ")"); cor.addColorStop(1, "rgba(57,255,136," + (f.no ? 1 : 0.6) * L + ")");
      g.strokeStyle = cor; g.lineWidth = f.grosso * (1 + nivel * 0.8);
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2); g.stroke();
      if (f.no) { // argola na ponta, como as da juba do Leão
        g.lineWidth = 2.4; g.strokeStyle = "rgba(120,255,175," + 0.95 * L + ")";
        g.beginPath(); g.arc(x2 + dx * 4, y2 + dy * 4, 5.2 + nivel * 2.5, 0, TAU); g.stroke();
      }
      var p = (tempo * suave.corre * f.vel * 0.5 + f.fase) % 1, q = 1 - p; // pulso correndo pelo fio
      g.fillStyle = "rgba(200,255,225," + Math.sin(p * Math.PI) * Math.min(1, 0.25 + suave.corre * 0.4) * L + ")";
      g.beginPath(); g.arc(q * q * x0 + 2 * q * p * x1 + p * p * x2, q * q * y0 + 2 * q * p * y1 + p * p * y2, 1.9, 0, TAU); g.fill();
    });

    // esfera de pontos
    var cg = Math.cos(suave.gira), sg = Math.sin(suave.gira), inc = 0.35 + olho.y * 0.4, ci = Math.cos(inc), si = Math.sin(inc);
    var bola = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.05);
    bola.addColorStop(0, "rgba(150,200,255," + (0.42 + nivel * 0.4) * L + ")"); bola.addColorStop(0.35, "rgba(35,105,255," + 0.38 * L + ")"); bola.addColorStop(1, "rgba(10,40,120,0)");
    g.fillStyle = bola; g.beginPath(); g.arc(cx, cy, R * 1.05, 0, TAU); g.fill();
    pontos.forEach(function (o, n) {
      if (leve && n % 2) return;
      var x = o.x * cg - o.z * sg, z = o.x * sg + o.z * cg, y = o.y * ci - z * si; z = o.y * si + z * ci;
      var rr = R * (0.94 + Math.sin(tempo * 3 + o.f) * (0.02 + nivel * 0.10)), prof = (z + 1) / 2;
      g.fillStyle = "rgba(" + (prof > 0.8 ? "190,230,255," : "70,145,255,") + (0.15 + prof * 0.8) * L + ")";
      g.beginPath(); g.arc(cx + x * rr, cy + y * rr, 0.8 + prof * 1.7, 0, TAU); g.fill();
    });
    g.globalCompositeOperation = "source-over";
  }
  function seguir(el) {
    el.addEventListener("pointermove", function (e) {
      var b = el.getBoundingClientRect();
      alvo.x = Math.max(-1, Math.min(1, ((e.clientX - b.left) / b.width) * 2 - 1)); alvo.y = Math.max(-1, Math.min(1, ((e.clientY - b.top) / b.height) * 2 - 1));
    });
    ["pointerleave", "pointercancel"].forEach(function (n) { el.addEventListener(n, function () { alvo.x = alvo.y = 0; }); });
  }
  window.HerupuJuba = { desenhar: desenhar, seguir: seguir };
})();
