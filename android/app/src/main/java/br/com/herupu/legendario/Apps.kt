package br.com.herupu.legendario

import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject
import java.text.Normalizer

/** Achar e abrir aplicativos, e a lista do que o HERUPU nunca abre nem mexe. */
object Apps {
  fun norm(t: CharSequence?) = Normalizer.normalize((t ?: "").toString().lowercase().trim(), Normalizer.Form.NFD).replace(Regex("\\p{M}"), "")
  private val ATALHOS = mapOf(
    "navegador" to "com.android.chrome", "internet" to "com.android.chrome", "chrome" to "com.android.chrome",
    "tiktok" to "com.zhiliaoapp.musically", "instagram" to "com.instagram.android", "insta" to "com.instagram.android",
    "whatsapp" to "com.whatsapp", "zap" to "com.whatsapp", "whatsapp business" to "com.whatsapp.w4b",
    "youtube" to "com.google.android.youtube", "youtube music" to "com.google.android.apps.youtube.music",
    "spotify" to "com.spotify.music", "facebook" to "com.facebook.katana", "gmail" to "com.google.android.gm",
    "maps" to "com.google.android.apps.maps", "mapa" to "com.google.android.apps.maps", "termius" to "com.server.auditor.ssh.client")
  // bancos, carteiras, cofres de senha, códigos de acesso e terminais
  private val PACOTE = Regex("bank|banco|bradesco|nubank|nu\\.production|itau|santander|caixa|gabba|intermedium|picpay|mercadopago|pagseguro|pagbank|c6|sicoob|sicredi|wallet|walletnfcrel|paypal|binance|bitso|coinbase|authenticator|azure\\.authenticator|authy|bitwarden|1password|onepassword|lastpass|keepass|dashlane|termux|server\\.auditor|juicessh")
  private val NOME = Regex("\\b(banco|bank|nubank|itau|bradesco|caixa|santander|inter|picpay|mercado pago|pagbank|c6|sicoob|sicredi|carteira|wallet|paypal|authenticator|autenticador|bitwarden|1password|termius|termux)\\b")

  fun protegido(ctx: Context, pacote: String): Boolean {
    if (pacote.isEmpty() || pacote == ctx.packageName) return false
    if (PACOTE.containsMatchIn(pacote.lowercase())) return true
    return NOME.containsMatchIn(norm(rotulo(ctx, pacote)))
  }
  /** Site de banco ou pagamento aberto no navegador (lê o endereço na barra). */
  fun siteProtegido(raiz: android.view.accessibility.AccessibilityNodeInfo?): Boolean {
    val r = raiz ?: return false; val p = (r.packageName ?: "").toString()
    for (id in listOf("url_bar", "location_bar_edit_text", "mozac_browser_toolbar_url_view", "omnibarTextInput")) for (n in r.findAccessibilityNodeInfosByViewId("$p:id/$id")) {
      val casa = (n.text ?: "").toString().lowercase().substringAfter("://").substringBefore("/").substringBefore(" ")
      if (casa.contains('.') && (PACOTE.containsMatchIn(casa) || Regex("(^|\\.)(bb|inter|stone|cielo|infinitepay|asaas|stripe)\\.").containsMatchIn(casa))) return true
    }
    return false
  }
  fun rotulo(ctx: Context, pacote: String) = try { ctx.packageManager.run { getApplicationLabel(getApplicationInfo(pacote, 0)).toString() } } catch (e: Exception) { pacote }

  fun abrir(ctx: Context, nomePedido: String): JSONObject {
    fun ok(m: String) = JSONObject().put("ok", true).put("mensagem", m)
    fun falha(m: String) = JSONObject().put("ok", false).put("mensagem", m)
    val n = norm(nomePedido).removePrefix("o ").removePrefix("a ")
    if (n.isEmpty()) return falha("Faltou o nome do aplicativo.")
    val pm = ctx.packageManager
    val lista = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.activityInfo.packageName to norm(it.loadLabel(pm)) }
    val pacote = ATALHOS[n]?.takeIf { p -> lista.any { it.first == p } }
      ?: lista.firstOrNull { it.second == n }?.first
      ?: lista.filter { it.second.contains(n) || (it.second.length > 3 && n.contains(it.second)) }.minByOrNull { Math.abs(it.second.length - n.length) }?.first
    if (pacote == null) {
      if (n.contains("navegador") || n.contains("internet")) { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return ok("Abri o navegador.").put("app", "navegador") }
      return falha("Não achei o app \"$nomePedido\" no celular.")
    }
    if (protegido(ctx, pacote)) return falha("Banco, pagamento, senhas e terminal você abre pessoalmente.")
    ctx.startActivity((pm.getLaunchIntentForPackage(pacote) ?: return falha("Esse app não abre por aqui.")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    val r = rotulo(ctx, pacote); return ok("Abri o $r.").put("app", r)
  }
}
