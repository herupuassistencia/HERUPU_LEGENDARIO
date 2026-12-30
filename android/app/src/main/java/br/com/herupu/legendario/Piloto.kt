package br.com.herupu.legendario

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.view.*
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Usa o celular em vários passos: lê a tela com itens numerados, toca, escreve e rola.
 * O servidor só PEDE. É aqui que se confere o risco, se pergunta Sim/Não na tela e se recusa banco, senha e cofre.
 * Enquanto trabalha aparece uma faixa com o botão PARAR.
 */
class Piloto(private val s: Acessibilidade) {
  class Parou : Exception("Você tocou em parar.")
  private class Item(val no: AccessibilityNodeInfo, val nome: String, val tipo: String, val senha: Boolean, val pacote: String)

  private val main = Handler(Looper.getMainLooper())
  private val wm = s.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private var itens = listOf<Item>()
  private var titulo = ""
  private var textos = listOf<String>()
  @Volatile private var parado = false
  @Volatile private var ativo = false
  private var faixa: View? = null
  private var fim = 0L
  private val solta = Runnable { encerrar() } // o servidor sumiu: encerra sozinho

  private val RISCO = Regex("\\b(enviar|envia|send|publicar|publique|postar|post|compartilhar|share|comentar|responder|reply|comprar|compre|buy|pagar|pagamento|pay|pix|finalizar|checkout|encomendar|assinar|subscribe|contratar|transferir|transfer|sacar|excluir|apagar|deletar|delete|remover|remove|lixeira|esvaziar|descartar|discard|formatar|redefinir|restaurar|reset|desinstalar|uninstall|instalar|install|atualizar tudo|permitir|allow|autorizar|conceder|aceitar|aceito|accept|concordo|concordar|agree|confirmar|confirm|sair da conta|sign out|log ?out|desligar|reiniciar|bloquear|denunciar|ligar para|chamada|chamar|call|sim|yes|gravar mensagem de voz|encaminhar|forward|seguir|curtir|desativar|limpar dados|forcar parada)\\b")
  private val SECRETO = Regex("\\b(senha|password|passcode|cvv|cvc|cartao|numero do cartao|codigo de (seguranca|verificacao|acesso|confirmacao)|verification code|token|pin|chave (secreta|pix))\\b")
  private val BUSCA = Regex("\\b(pesquis\\w*|busca\\w*|procur\\w*|search|endereco|address|url)\\b")
  private val CODIGO = Regex("(?i)(c[oó]digo|code|token|senha|pin)[^\\n]{0,60}?\\b\\d[\\d\\s-]{2,9}\\d\\b")

  // ------------------------------------------------------------ ordens
  fun cumprir(a: JSONObject): JSONObject {
    when (a.optString("acao")) {
      "fim" -> { encerrar(); return JSONObject().put("texto", "Encerrado.") }
      "iniciar" -> {
        encerrar()
        if ((s.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked) throw Exception("O celular está bloqueado. Desbloqueie e peça de novo.")
        parado = false; ativo = true; fim = SystemClock.uptimeMillis() + 15 * 60000L
        mostrarFaixa(a.optString("objetivo").take(80))
      }
      else -> if (!ativo || SystemClock.uptimeMillis() > fim) { encerrar(); throw Exception("O trabalho no celular não está aberto.") }
    }
    main.removeCallbacks(solta); main.postDelayed(solta, 180000)
    var feitos = 0; var erro = ""
    try {
      val passos = a.optJSONArray("passos") ?: JSONArray()
      for (i in 0 until minOf(passos.length(), 5)) {
        conferir()
        val p = passos.getJSONObject(i)
        try { val mudou = passo(p); feitos++; if (mudou) break } catch (e: Parou) { throw e } catch (e: Exception) { erro = e.message ?: "não deu certo"; break }
      }
      dormir(500)
      return JSONObject().put("feitos", feitos).put("erro", erro).put("tela", ver())
    } catch (e: Parou) { encerrar(); return JSONObject().put("parou", true).put("erro", e.message) }
  }
  private fun conferir() { if (parado || !ativo) throw Parou() }
  private fun dormir(ms: Long) { var t = 0L; while (t < ms) { conferir(); Thread.sleep(minOf(100L, ms - t)); t += 100 } }
  fun encerrar() { ativo = false; main.removeCallbacks(solta); main.post { faixa?.let { try { wm.removeView(it) } catch (e: Exception) {} }; faixa = null } }

  // ------------------------------------------------------------ ler a tela
  private fun raiz(): AccessibilityNodeInfo? {
    val js = try { s.windows } catch (e: Exception) { emptyList<AccessibilityWindowInfo>() }
    // janela de aplicativo (ou aviso do sistema) que está recebendo o toque; nunca a nossa faixa
    val j = js.firstOrNull { it.isActive && it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && it.type != AccessibilityWindowInfo.TYPE_INPUT_METHOD }
      ?: js.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
    return j?.root ?: s.rootInActiveWindow
  }
  private fun recusar(pacote: String) { if (Apps.protegido(s, pacote) || Apps.siteProtegido(raiz())) throw Exception("Aqui é banco, pagamento, senha ou terminal: eu não olho nem mexo. Volte para outro app.") }
  private fun proprio(n: AccessibilityNodeInfo): String = (n.text?.takeIf { !n.isShowingHintText } ?: n.contentDescription ?: n.hintText ?: "").toString().replace(Regex("\\s+"), " ").trim()
  private fun juntar(n: AccessibilityNodeInfo, saida: StringBuilder, fundo: Int) {
    if (fundo > 6 || saida.length > 140) return
    for (i in 0 until n.childCount) { val f = n.getChild(i) ?: continue; val t = proprio(f); if (t.isNotEmpty() && !f.isPassword) saida.append(if (saida.isEmpty()) "" else " · ").append(t); juntar(f, saida, fundo + 1) }
  }
  private fun nomear(n: AccessibilityNodeInfo): String {
    val t = if (n.isEditable) (n.hintText ?: n.contentDescription ?: n.viewIdResourceName?.substringAfterLast('/')?.replace('_', ' ') ?: "campo").toString() else proprio(n)
    if (t.isNotEmpty()) return t.take(140)
    val b = StringBuilder(); juntar(n, b, 0)
    return b.toString().ifEmpty { n.viewIdResourceName?.substringAfterLast('/')?.replace('_', ' ') ?: "" }.take(140)
  }
  private fun ver(): JSONObject {
    val r = raiz() ?: return JSONObject().put("janela", "sem leitura").put("itens", JSONArray()).put("textos", JSONArray()).put("janelas", JSONArray())
    val pacote = (r.packageName ?: "").toString()
    if (Apps.protegido(s, pacote) || Apps.siteProtegido(r)) { itens = listOf(); titulo = "app protegido"; textos = listOf()
      return JSONObject().put("janela", "App protegido (banco, senha ou terminal): não posso ler nem mexer. Use a tecla inicio.").put("programa", "protegido").put("itens", JSONArray()).put("textos", JSONArray()).put("janelas", JSONArray()) }
    val tela = Rect(0, 0, s.resources.displayMetrics.widthPixels, s.resources.displayMetrics.heightPixels + 200)
    val novos = mutableListOf<Item>(); val soltos = LinkedHashSet<String>(); val area = Rect()
    fun andar(n: AccessibilityNodeInfo, fundo: Int, dentro: Boolean) {
      if (fundo > 45 || novos.size >= 110) return
      n.getBoundsInScreen(area)
      val aparece = n.isVisibleToUser && Rect.intersects(area, tela) && !area.isEmpty
      var clicavel = false
      if (aparece && n.isEnabled) {
        val tipo = when { n.isEditable -> "campo"; n.isCheckable -> if (n.isChecked) "chave ligada" else "chave desligada"; n.isClickable -> "botão"; else -> "" }
        if (tipo.isNotEmpty()) { val nome = nomear(n); if (nome.isNotEmpty() || n.isEditable) { novos.add(Item(n, nome, tipo, n.isPassword, pacote)); clicavel = true } }
      }
      if (aparece && !clicavel && !n.isEditable && !n.isPassword) { val t = proprio(n); if (t.isNotEmpty() && !dentro && soltos.size < 90) soltos.add(t.take(400)) }
      for (i in 0 until n.childCount) n.getChild(i)?.let { andar(it, fundo + 1, dentro || clicavel) }
    }
    andar(r, 0, false)
    itens = novos; textos = soltos.map { CODIGO.replace(it, "[código oculto]") }; titulo = Apps.rotulo(s, pacote)
    val lista = JSONArray()
    itens.forEachIndexed { i, x ->
      val o = JSONObject().put("n", i + 1).put("tipo", x.tipo).put("nome", CODIGO.replace(x.nome, "[código oculto]"))
      if (x.senha || SECRETO.containsMatchIn(Apps.norm(x.nome)) && x.tipo == "campo") o.put("senha", true)
      else if (x.no.isEditable && !x.no.isShowingHintText && !x.no.text.isNullOrEmpty()) o.put("valor", x.no.text.toString().take(200))
      if (x.no.isFocused && x.no.isEditable) o.put("foco", true)
      lista.put(o)
    }
    return JSONObject().put("janela", titulo).put("programa", pacote).put("itens", lista).put("textos", JSONArray(textos)).put("janelas", JSONArray())
  }

  // ------------------------------------------------------------ agir
  private fun item(p: JSONObject): Item {
    val x = itens.getOrNull(p.optInt("n") - 1) ?: throw Exception("O item ${p.optInt("n")} não existe na última leitura.")
    recusar(x.pacote); recusar((raiz()?.packageName ?: "").toString())
    if (!x.no.refresh() || !x.no.isVisibleToUser) throw Exception("A tela mudou. Leia de novo.")
    val agora = nomear(x.no); if (agora != x.nome) throw Exception("Esse item mudou. Leia de novo.")
    return x
  }
  private fun autorizar(pergunta: String) { if (!perguntar(pergunta)) { conferir(); throw Exception("O Aécio não autorizou: $pergunta") } }
  private fun escrito(): String = itens.filter { it.tipo == "campo" && !it.senha }.mapNotNull { x -> x.no.refresh(); if (x.no.isShowingHintText) null else x.no.text?.toString()?.takeIf { it.isNotBlank() } }.joinToString("\n").take(300)

  private fun passo(p: JSONObject): Boolean { // devolve true quando a tela muda e é preciso ler de novo
    when (val f = p.optString("fazer")) {
      "clicar", "segurar" -> {
        val x = item(p)
        if (x.tipo == "campo" && (x.senha || SECRETO.containsMatchIn(Apps.norm(x.nome)))) throw Exception("Campo de senha, cartão ou código: quem digita é o Aécio.")
        val n = Apps.norm(x.nome)
        if (RISCO.containsMatchIn(n)) { val t = escrito(); autorizar("Posso tocar em “${x.nome.take(120)}” no $titulo?" + if (t.isNotEmpty()) "\n\nTexto escrito: $t" else ""); item(p) }
        tocar(x.no, f == "segurar"); dormir(900); return true
      }
      "digitar" -> {
        val x = if (p.optInt("n") > 0) item(p) else itens.firstOrNull { it.no.refresh() && it.no.isFocused && it.no.isEditable } ?: throw Exception("Diga em qual campo escrever.")
        recusar((raiz()?.packageName ?: "").toString())
        if (!x.no.isEditable) throw Exception("Esse item não é um campo de texto.")
        if (x.senha || x.no.isPassword || SECRETO.containsMatchIn(Apps.norm(x.nome))) throw Exception("Campo de senha, cartão ou código: quem digita é o Aécio.")
        val t = p.optString("texto"); if (t.isEmpty() || t.length > 4000) throw Exception("Texto vazio ou longo demais.")
        val antes = if (p.optBoolean("limpar", false) || x.no.isShowingHintText) "" else (x.no.text ?: "").toString()
        x.no.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val b = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, antes + t) }
        if (!x.no.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) { tocar(x.no, false); dormir(500); if (!x.no.refresh() || !x.no.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) throw Exception("O campo não aceitou o texto.") }
        dormir(350)
      }
      "tecla" -> {
        val t = Apps.norm(p.optString("teclas"))
        if (t == "enter") {
          if (Build.VERSION.SDK_INT < 30) throw Exception("Este Android não tem o enter por aqui: toque no botão da tela.")
          recusar((raiz()?.packageName ?: "").toString())
          val x = itens.firstOrNull { it.no.refresh() && it.no.isFocused && it.no.isEditable } ?: throw Exception("Nenhum campo está com o cursor.")
          if (!BUSCA.containsMatchIn(Apps.norm(x.nome + " " + (x.no.viewIdResourceName ?: "")))) autorizar("Posso apertar ENTER no $titulo?\n\nTexto escrito: ${(x.no.text ?: "").toString().take(300)}")
          if (!x.no.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) throw Exception("O enter não funcionou aqui.")
        } else {
          val g = when { t.startsWith("volt") || t == "esc" -> AccessibilityService.GLOBAL_ACTION_BACK; t.startsWith("inicio") || t == "home" -> AccessibilityService.GLOBAL_ACTION_HOME
            t.startsWith("recent") -> AccessibilityService.GLOBAL_ACTION_RECENTS; t.startsWith("notific") -> AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS; else -> throw Exception("Não uso essa tecla: $t") }
          s.performGlobalAction(g)
        }
        dormir(900); return true
      }
      "rolar" -> {
        val r = raiz() ?: throw Exception("Sem tela para rolar."); recusar((r.packageName ?: "").toString())
        val q = p.optInt("quanto", 1); val d = s.resources.displayMetrics; val x = d.widthPixels / 2f; val a = d.heightPixels * 0.72f; val b = d.heightPixels * 0.30f
        repeat(minOf(4, Math.max(1, Math.abs(q)))) { gesto(Path().apply { if (q >= 0) { moveTo(x, a); lineTo(x, b) } else { moveTo(x, b); lineTo(x, a) } }, 350); dormir(450) }
        return true
      }
      "abrir_programa" -> { val r = Apps.abrir(s, p.optString("nome")); if (!r.optBoolean("ok")) throw Exception(r.optString("mensagem")); dormir(2500); return true }
      "abrir_site" -> { site(p.optString("url")); dormir(3000); return true }
      "esperar" -> dormir(minOf(8, Math.max(1, p.optInt("segundos", 2))) * 1000L)
      else -> throw Exception("Ação desconhecida: $f")
    }
    return false
  }
  fun site(u: String) {
    val uri = Uri.parse(u); if (uri.scheme != "https" && uri.scheme != "http") throw Exception("Só abro endereços http ou https.")
    s.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
  private fun tocar(n: AccessibilityNodeInfo, longo: Boolean) {
    var x: AccessibilityNodeInfo? = n; var v = 0
    while (x != null && !(if (longo) x.isLongClickable else x.isClickable) && v++ < 4) x = x.parent
    if (x != null && (if (longo) x.isLongClickable else x.isClickable) && x.performAction(if (longo) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK)) return
    val r = Rect(); n.getBoundsInScreen(r); if (r.isEmpty) throw Exception("Não deu para tocar nesse item.")
    gesto(Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()); lineTo(r.exactCenterX() + 1, r.exactCenterY()) }, if (longo) 700 else 60)
  }
  private fun gesto(c: Path, ms: Long) {
    conferir(); val t = CountDownLatch(1); var ok = false
    val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(c, 0, ms)).build()
    val foi = s.dispatchGesture(g, object : AccessibilityService.GestureResultCallback() {
      override fun onCompleted(d: GestureDescription?) { ok = true; t.countDown() }
      override fun onCancelled(d: GestureDescription?) { t.countDown() }
    }, main)
    if (!foi || !t.await(4, TimeUnit.SECONDS) || !ok) throw Exception("O toque não funcionou.")
  }

  // ------------------------------------------------------------ faixa e pergunta (por cima de qualquer app)
  private fun dp(v: Int) = (v * s.resources.displayMetrics.density).toInt()
  private fun caixa() = LinearLayout(s).apply { background = GradientDrawable().apply { setColor(Color.rgb(6, 18, 34)); cornerRadius = dp(16).toFloat(); setStroke(dp(2), Color.rgb(37, 197, 106)) }; setPadding(dp(14), dp(8), dp(14), dp(8)) }
  private fun janela(altura: Int, onde: Int) = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, altura, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT).apply { gravity = onde; y = dp(34); horizontalMargin = 0.03f }
  private fun mostrarFaixa(texto: String) = main.post {
    val c = caixa().apply { gravity = Gravity.CENTER_VERTICAL }
    c.addView(TextView(s).apply { text = "HERUPU no controle: $texto"; setTextColor(Color.WHITE); textSize = 13f; maxLines = 2 }, LinearLayout.LayoutParams(0, -2, 1f))
    c.addView(Button(s).apply { text = "PARAR"; setTextColor(Color.WHITE); setBackgroundColor(Color.rgb(190, 40, 40)); setOnClickListener { parado = true } })
    try { wm.addView(c, janela(-2, Gravity.TOP)); faixa = c } catch (e: Exception) { ativo = false } // sem o botão de parar, não trabalha
  }
  private val PERGUNTA_S = 60L
  fun perguntar(texto: String, sim: String = "Sim", nao: String = "Não"): Boolean {
    val t = CountDownLatch(1); var resposta = false; var v: View? = null
    main.post {
      val c = caixa().apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(18), dp(20), dp(14)) }
      c.addView(TextView(s).apply { text = "HERUPU pede permissão"; setTextColor(Color.rgb(37, 197, 106)); textSize = 13f })
      c.addView(TextView(s).apply { text = texto; setTextColor(Color.WHITE); textSize = 17f; setPadding(0, dp(8), 0, dp(14)); maxLines = 16 })
      val l = LinearLayout(s).apply { gravity = Gravity.END }
      l.addView(Button(s).apply { text = nao; setOnClickListener { t.countDown() } })
      // o Sim demora um instante: evita aceitar sem querer
      l.addView(Button(s).apply { text = sim; isEnabled = false; setOnClickListener { resposta = true; t.countDown() }; main.postDelayed({ isEnabled = true }, 700) })
      c.addView(l)
      try { wm.addView(c, janela(-2, Gravity.CENTER).apply { y = 0 }); v = c } catch (e: Exception) { t.countDown() }
    }
    var falta = PERGUNTA_S * 10
    while (falta-- > 0 && !t.await(100, TimeUnit.MILLISECONDS)) if (ativo && parado) break
    main.post { v?.let { try { wm.removeView(it) } catch (e: Exception) {} } }
    Thread.sleep(250)
    return resposta && !parado
  }
}
