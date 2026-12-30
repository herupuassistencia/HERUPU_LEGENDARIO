package br.com.herupu.legendario

import android.content.Context
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Liga este celular ao HERUPU do servidor, para ele obedecer também quando você pede do computador.
 * É o celular que abre a conexão e espera; nada entra sozinho. Só funciona com a Acessibilidade ligada.
 */
class Ligacao(private val s: Acessibilidade) {
  companion object {
    private const val SERVIDOR = "https://ia.herupusistemas.com.br/api/pc/"
    private fun guarda(c: Context) = c.getSharedPreferences("ligacao", Context.MODE_PRIVATE)
    fun temToken(c: Context) = !guarda(c).getString("token", "").isNullOrEmpty()
    fun soltar(c: Context) = guarda(c).edit().remove("token").apply()
    private fun postar(rota: String, token: String, corpo: JSONObject): Pair<Int, JSONObject> {
      val c = URL(SERVIDOR + rota).openConnection() as HttpURLConnection
      try {
        c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 12000; c.readTimeout = 45000; c.instanceFollowRedirects = false
        c.setRequestProperty("Content-Type", "application/json"); if (token.isNotEmpty()) c.setRequestProperty("Authorization", "Bearer $token")
        c.outputStream.use { it.write(corpo.toString().toByteArray()) }
        val cod = c.responseCode
        val t = (if (cod in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
        return cod to (try { JSONObject(t) } catch (e: Exception) { JSONObject() })
      } finally { c.disconnect() }
    }
    /** Troca o código de uso único (gerado pela tela já com a sua senha) por uma chave só deste celular. */
    fun parear(c: Context, codigo: String) {
      val (cod, j) = postar("parear", "", JSONObject().put("codigo", codigo).put("tipo", "celular").put("nome", "${Build.MANUFACTURER} ${Build.MODEL}".take(40)))
      if (cod != 200 || j.optString("token").length < 32) throw Exception(j.optString("erro", "O servidor não aceitou o código."))
      guarda(c).edit().putString("token", j.getString("token")).apply()
    }
  }

  val piloto = Piloto(s)
  @Volatile private var vivo = true
  private val fio = Thread({ rodar() }, "herupu-ligacao").apply { isDaemon = true; start() }
  fun acordar() = fio.interrupt()
  fun fechar() { vivo = false; piloto.encerrar(); fio.interrupt() }

  private fun rodar() {
    var espera = 2000L
    while (vivo) {
      val token = guarda(s).getString("token", "") ?: ""
      if (token.isEmpty()) { dormir(60000); continue }
      try {
        val (cod, j) = postar("esperar", token, JSONObject())
        if (cod == 401) { soltar(s); continue }
        if (cod != 200) throw Exception("servidor $cod")
        espera = 2000L
        val o = j.optJSONObject("ordem") ?: continue
        val r = try { JSONObject().put("ok", true).put("texto", cumprir(o.optString("tipo"), o.optJSONObject("args") ?: JSONObject())) }
          catch (e: Exception) { JSONObject().put("ok", false).put("texto", e.message ?: "não deu certo") }
        postar("resultado", token, r.put("id", o.optString("id")))
      } catch (e: Exception) { dormir(espera); espera = minOf(espera * 2, 60000L) }
    }
  }
  private fun dormir(ms: Long) { try { Thread.sleep(ms) } catch (e: InterruptedException) { /* acordado */ } }

  private fun cumprir(tipo: String, a: JSONObject): String = when (tipo) {
    "piloto" -> piloto.cumprir(a).toString()
    "abrir_programa" -> Apps.abrir(s, a.optString("nome")).let { if (it.optBoolean("ok")) it.optString("mensagem") else throw Exception(it.optString("mensagem")) }
    "abrir_site" -> { piloto.site(a.optString("url")); "Abri o endereço no celular." }
    "volume" -> {
      val am = s.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val d = when (a.optString("acao")) { "aumentar" -> AudioManager.ADJUST_RAISE; "diminuir" -> AudioManager.ADJUST_LOWER; "mudo" -> AudioManager.ADJUST_MUTE; else -> throw Exception("Volume: aumentar, diminuir ou mudo.") }
      repeat(if (d == AudioManager.ADJUST_MUTE) 1 else 3) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, d, AudioManager.FLAG_SHOW_UI) }; "Volume do celular ajustado."
    }
    "estado" -> "${Build.MODEL}: bateria em ${(s.getSystemService(Context.BATTERY_SERVICE) as BatteryManager).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)} por cento."
    "avisar" -> { android.os.Handler(android.os.Looper.getMainLooper()).post { android.widget.Toast.makeText(s, a.optString("texto").take(300), android.widget.Toast.LENGTH_LONG).show() }; "Aviso mostrado." }
    else -> throw Exception("O celular não conhece essa ordem.")
  }
}
