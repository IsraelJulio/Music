package com.israeljulio.music.library

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import java.io.ByteArrayInputStream

/**
 * Serves `https://localhost/_art_/<trackId>?s=<px>` straight from [Artwork], so the page
 * can use plain `<img>` tags. Everything else is Capacitor's own handling.
 */
class ArtworkWebViewClient(bridge: Bridge) : BridgeWebViewClient(bridge) {

    // Runs on a WebView IO thread; Artwork.file is safe from any thread.
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        val segments = url.pathSegments
        if (url.scheme != "https" || url.host != "localhost" || segments.size != 2 || segments[0] != "_art_") {
            return super.shouldInterceptRequest(view, request)
        }
        val id = segments[1]
        val size = url.getQueryParameter("s")?.toIntOrNull()?.coerceIn(16, 1024) ?: 256
        val file = if (ID.matches(id)) Artwork.file(view.context, id, size) else null
        if (file == null) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        return WebResourceResponse(
            "image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "max-age=86400"), file.inputStream(),
        )
    }

    private companion object {
        val ID = Regex("[av]\\d{1,18}")
    }
}
