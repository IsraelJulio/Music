package com.israeljulio.music.updates

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Baixa o APK publicado e o entrega ao instalador do Android. Fora da loja o
 * Android nunca instala em silêncio: a pessoa confirma na tela do sistema, e ele
 * recusa um APK assinado por outra chave. O sha256 só garante que o arquivo
 * chegou inteiro antes de ir para o instalador.
 */
@CapacitorPlugin(name = "AppUpdater")
class AppUpdaterPlugin : Plugin() {

    /** O Android pede, uma vez, a liberação de "instalar apps desconhecidos" para este app. */
    @PluginMethod
    fun canInstall(call: PluginCall) {
        call.resolve(JSObject().put("allowed", context.packageManager.canRequestPackageInstalls()))
    }

    @PluginMethod
    fun openInstallSettings(call: PluginCall) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            call.resolve()
        } catch (error: Exception) {
            call.reject("Tela de permissão indisponível", "SETTINGS_UNAVAILABLE", error)
        }
    }

    @PluginMethod
    fun downloadAndInstall(call: PluginCall) {
        val url = call.getString("url")
        val sha256 = call.getString("sha256")?.lowercase()
        if (url.isNullOrBlank() || !url.startsWith("https://") || sha256.isNullOrBlank()) {
            call.reject("URL ou sha256 inválido", "INVALID_RELEASE")
            return
        }
        Thread {
            try {
                val apk = download(url, sha256)
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
                val intent = Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.runOnUiThread {
                    try {
                        context.startActivity(intent)
                        call.resolve()
                    } catch (error: Exception) {
                        call.reject("Instalador indisponível", "INSTALLER_UNAVAILABLE", error)
                    }
                }
            } catch (error: ChecksumMismatch) {
                call.reject("O arquivo chegou corrompido", "CHECKSUM_MISMATCH")
            } catch (error: Exception) {
                call.reject("Falha ao baixar", "DOWNLOAD_FAILED", error)
            }
        }.start()
    }

    private class ChecksumMismatch : Exception()

    /** Grava em cache/updates, a única pasta que o FileProvider expõe, e avisa o progresso. */
    private fun download(url: String, sha256: String): File {
        val folder = File(context.cacheDir, "updates").apply { mkdirs() }
        folder.listFiles()?.forEach { it.delete() }
        val target = File(folder, "update.apk")
        // O GitHub redireciona para outro host, também em https: o HttpURLConnection segue sozinho.
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        try {
            check(connection.responseCode in 200..299) { "HTTP_${connection.responseCode}" }
            val total = connection.contentLengthLong
            val digest = MessageDigest.getInstance("SHA-256")
            var received = 0L
            var lastPercent = -1
            connection.inputStream.use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        received += read
                        val percent = if (total > 0) ((received * 100) / total).toInt() else -1
                        if (percent != lastPercent) {
                            lastPercent = percent
                            notifyListeners("progress", JSObject().put("percent", percent))
                        }
                    }
                }
            }
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            if (actual != sha256) {
                target.delete()
                throw ChecksumMismatch()
            }
            return target
        } finally {
            connection.disconnect()
        }
    }
}
