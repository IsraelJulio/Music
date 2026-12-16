package com.israeljulio.music

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import com.israeljulio.music.library.MediaLibrary
import com.israeljulio.music.library.Track
import com.israeljulio.music.playback.PlaybackService
import com.israeljulio.music.playback.VideoOverlay
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The bridge behind `MusicPlugin` in music.plugin.ts. The playback itself lives in
 * [PlaybackService]; this class connects to start it, then drives its player directly.
 * Every command waits for that connection instead of failing, and runs on the main thread.
 */
@CapacitorPlugin(name = "Music")
class MusicPlugin : Plugin(), PlaybackService.Listener, VideoOverlay.Host {

    private val mainHandler = Handler(Looper.getMainLooper())

    // MediaStore scans can take seconds; the plugin's own thread must stay free for playback commands.
    private val worker = Executors.newSingleThreadExecutor()

    private lateinit var library: MediaLibrary
    private lateinit var overlay: VideoOverlay
    private lateinit var permissionRequest: ActivityResultLauncher<Array<String>>
    private val pendingAccess = ArrayList<PluginCall>()
    private var controller: ListenableFuture<MediaController>? = null
    private var activityStarted = false
    private val stopVideo = Runnable { PlaybackService.instance?.videoShown = activityStarted && overlay.visible }

    override fun load() {
        library = MediaLibrary(context)
        library.observe { notifyListeners("libraryChanged", JSObject()) }
        overlay = VideoOverlay(activity, bridge.webView, this)
        permissionRequest = bridge.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            library.invalidate()
            // Denied or not, the answer is what the user ended up with.
            val access = access()
            pendingAccess.forEach { it.resolve(access) }
            pendingAccess.clear()
        }
        connect()
    }

    override fun handleOnStart() {
        activityStarted = true
        PlaybackService.instance?.let(::updateVideoShown)
    }

    override fun handleOnStop() {
        activityStarted = false
        PlaybackService.instance?.let(::updateVideoShown)
    }

    override fun handleOnDestroy() {
        mainHandler.removeCallbacks(stopVideo)
        PlaybackService.instance?.takeIf { it.listener === this }?.let {
            it.listener = null
            it.videoShown = false
        }
        overlay.release()
        library.stopObserving()
        controller?.let { MediaController.releaseFuture(it) }
        controller = null
        worker.shutdown()
    }

    // --- Library and permissions ---

    @PluginMethod
    fun getAccess(call: PluginCall) {
        call.resolve(access())
    }

    @PluginMethod
    fun requestAccess(call: PluginCall) {
        activity.runOnUiThread {
            val missing = listOfNotNull(
                MediaLibrary.AUDIO_PERMISSION.takeUnless { library.hasAudio },
                MediaLibrary.VIDEO_PERMISSION.takeUnless { library.hasVideo },
                MediaLibrary.SELECTED_VIDEO_PERMISSION.takeUnless { library.hasVideo },
            ).distinct()
            if (missing.isEmpty()) {
                call.resolve(access())
                return@runOnUiThread
            }
            // A second request while the dialog is open just waits for the same answer.
            val dialogOpen = pendingAccess.isNotEmpty()
            pendingAccess.add(call)
            if (!dialogOpen) permissionRequest.launch(missing.toTypedArray())
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            call.resolve()
        } catch (error: Exception) {
            call.reject("Tela de configurações indisponível", "SETTINGS_UNAVAILABLE", error)
        }
    }

    @PluginMethod
    fun getLibrary(call: PluginCall) {
        worker.execute {
            try {
                val tracks = JSArray()
                library.load().forEach { tracks.put(it.toJson()) }
                call.resolve(JSObject().put("tracks", tracks))
            } catch (error: Exception) {
                call.reject("Falha ao ler a biblioteca", "LIBRARY_FAILED", error)
            }
        }
    }

    @PluginMethod
    fun getHistory(call: PluginCall) {
        query(call) { service ->
            val plays = JSObject()
            for ((id, stats) in service.store.history()) {
                plays.put(id, JSObject().put("count", stats.count).put("lastAt", stats.lastAt))
            }
            JSObject().put("plays", plays)
        }
    }

    // --- Playback ---

    @PluginMethod
    fun getState(call: PluginCall) {
        query(call, ::stateJson)
    }

    @PluginMethod
    fun getQueue(call: PluginCall) {
        query(call) { service ->
            val items = JSArray()
            for ((index, id) in service.queue()) items.put(JSObject().put("index", index).put("id", id))
            JSObject().put("items", items)
        }
    }

    @PluginMethod
    fun play(call: PluginCall) {
        val ids = call.ids() ?: return call.reject("ids é obrigatório")
        val startIndex = call.number("startIndex")?.toInt() ?: -1
        val shuffle = call.getBoolean("shuffle", false) == true
        withTracks(call, ids) { service, tracks ->
            // Unknown ids drop out of the queue, so the requested position moves with them.
            val start = if (startIndex < 0) -1 else tracks.take(startIndex).count { it != null }
            service.play(tracks.filterNotNull(), start, shuffle)
        }
    }

    @PluginMethod
    fun playNext(call: PluginCall) {
        val ids = call.ids() ?: return call.reject("ids é obrigatório")
        withTracks(call, ids) { service, tracks -> service.playNext(tracks.filterNotNull()) }
    }

    @PluginMethod
    fun addToQueue(call: PluginCall) {
        val ids = call.ids() ?: return call.reject("ids é obrigatório")
        withTracks(call, ids) { service, tracks -> service.addToQueue(tracks.filterNotNull()) }
    }

    @PluginMethod
    fun removeFromQueue(call: PluginCall) {
        val index = call.number("index")?.toInt() ?: return call.reject("index é obrigatório")
        command(call) { it.removeAt(index) }
    }

    @PluginMethod
    fun skipTo(call: PluginCall) {
        val index = call.number("index")?.toInt() ?: return call.reject("index é obrigatório")
        command(call) { it.skipTo(index) }
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        command(call) { it.resume() }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        command(call) { it.player.pause() }
    }

    @PluginMethod
    fun next(call: PluginCall) {
        command(call) { it.next() }
    }

    @PluginMethod
    fun previous(call: PluginCall) {
        command(call) { it.previous() }
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        val positionMs = call.number("positionMs")?.toLong() ?: return call.reject("positionMs é obrigatório")
        command(call) { it.player.seekTo(positionMs) }
    }

    @PluginMethod
    fun setShuffle(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) == true
        command(call) { it.setShuffle(enabled) }
    }

    @PluginMethod
    fun setRepeat(call: PluginCall) {
        val mode = when (call.getString("mode")) {
            "all" -> Player.REPEAT_MODE_ALL
            "one" -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
        command(call) { it.player.repeatMode = mode }
    }

    @PluginMethod
    fun setVideoEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", true) == true
        command(call) { it.videoEnabled = enabled }
    }

    @PluginMethod
    fun setSleepTimer(call: PluginCall) {
        val minutes = call.number("minutes") ?: 0.0
        command(call) { it.setSleepTimer(minutes) }
    }

    // --- Video ---

    @PluginMethod
    fun setVideoFrame(call: PluginCall) {
        // The page sends `null` to hide the video, which getObject reports as null.
        val frame = call.getObject("frame")?.let {
            VideoOverlay.Frame(it.optDouble("x"), it.optDouble("y"), it.optDouble("width"), it.optDouble("height"), it.optDouble("radius"))
        }
        command(call) { overlay.setFrame(frame) }
    }

    @PluginMethod
    fun enterFullscreen(call: PluginCall) {
        command(call, ::enterFullscreen)
    }

    @PluginMethod
    fun exitFullscreen(call: PluginCall) {
        command(call) { overlay.exitFullscreen() }
    }

    // --- Service events ---

    override fun onState() {
        val service = PlaybackService.instance ?: return
        val player = service.player
        val isVideo = service.currentTrack()?.video == true
        if (overlay.fullscreen && (!isVideo || player.playbackState == Player.STATE_ENDED)) overlay.exitFullscreen()
        overlay.setKeepScreenOn(overlay.visible && service.videoEnabled && isVideo && player.isPlaying)
        notifyListeners("state", stateJson(service))
    }

    override fun onHistory() {
        notifyListeners("history", JSObject())
    }

    override fun onPlaybackError(id: String) {
        notifyListeners("playbackError", JSObject().put("id", id))
    }

    // --- Video overlay events ---

    override fun onTap() {
        PlaybackService.instance?.let(::enterFullscreen)
    }

    override fun onFullscreenExited() {
        notifyListeners("fullscreen", JSObject().put("active", false))
    }

    override fun onVisibleChanged() {
        PlaybackService.instance?.let {
            updateVideoShown(it)
            onState()
        }
    }

    // --- Internals ---

    private fun access() = JSObject().put("audio", library.hasAudio).put("video", library.hasVideo)

    private fun enterFullscreen(service: PlaybackService) {
        val track = service.currentTrack()?.takeIf { it.video } ?: return
        if (overlay.fullscreen) return
        overlay.enterFullscreen(isLandscape(service, track))
        notifyListeners("fullscreen", JSObject().put("active", true))
    }

    // The decoded size is the one the user sees (rotation applied); MediaStore's is the raw file size.
    private fun isLandscape(service: PlaybackService, track: Track): Boolean {
        val size = service.player.videoSize
        return if (size.width > 0 && size.height > 0) {
            size.width * size.pixelWidthHeightRatio >= size.height
        } else {
            track.width >= track.height
        }
    }

    private fun updateVideoShown(service: PlaybackService) {
        mainHandler.removeCallbacks(stopVideo)
        // Coming back reloads the streams and can be heard, so a menu that covers the video for
        // a moment does not stop it. With the activity stopped nobody sees it: stop right away.
        if (activityStarted && service.videoShown && !overlay.visible) mainHandler.postDelayed(stopVideo, HIDDEN_VIDEO_MS)
        else service.videoShown = activityStarted && overlay.visible
    }

    private fun stateJson(service: PlaybackService): JSObject {
        val player = service.player
        val track = service.currentTrack()
        val duration = if (player.duration != C.TIME_UNSET) player.duration else track?.durationMs ?: 0L
        return JSObject()
            .put("id", track?.id ?: JSONObject.NULL)
            .put("index", player.currentMediaItemIndex)
            .put("count", player.mediaItemCount)
            .put("playing", player.isPlaying || (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING))
            .put("buffering", player.playbackState == Player.STATE_BUFFERING)
            .put("positionMs", player.currentPosition)
            .put("durationMs", duration)
            .put("shuffle", player.shuffleModeEnabled)
            .put(
                "repeat",
                when (player.repeatMode) {
                    Player.REPEAT_MODE_ALL -> "all"
                    Player.REPEAT_MODE_ONE -> "one"
                    else -> "off"
                },
            )
            .put("videoEnabled", service.videoEnabled)
            .put("sleepAt", service.sleepAt)
    }

    /** Starts (or finds) the service through a controller. The controller only keeps it bound. */
    private fun connect(): ListenableFuture<MediaController> {
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val future = MediaController.Builder(context, token)
            .setListener(object : MediaController.Listener {
                override fun onDisconnected(controller: MediaController) {
                    this@MusicPlugin.controller = null
                }
            })
            .buildAsync()
        controller = future
        future.addListener({
            val service = PlaybackService.instance
            if (service == null) {
                // Connection failed: let the next command try again instead of failing for good.
                controller = null
            } else {
                service.listener = this
                overlay.bind(service.player)
                updateVideoShown(service)
            }
        }, ContextCompat.getMainExecutor(context))
        return future
    }

    /** Runs [block] on the main thread once the service is up. */
    private fun withService(call: PluginCall, block: (PlaybackService) -> Unit) {
        mainHandler.post {
            val connection = controller ?: connect()
            connection.addListener({
                val service = PlaybackService.instance
                if (service == null) {
                    call.reject("Serviço de reprodução indisponível", "SERVICE_UNAVAILABLE")
                } else {
                    try {
                        block(service)
                    } catch (error: Exception) {
                        call.reject(error.message, error)
                    }
                }
            }, ContextCompat.getMainExecutor(context))
        }
    }

    private fun command(call: PluginCall, block: (PlaybackService) -> Unit) {
        withService(call) {
            block(it)
            call.resolve()
        }
    }

    private fun query(call: PluginCall, block: (PlaybackService) -> JSObject) {
        withService(call) { call.resolve(block(it)) }
    }

    /**
     * Looks the ids up in the library, then runs [block] with one entry per id (`null` when it is not on the phone).
     * The lookup happens here, on the plugin's thread, which keeps commands in the order the page sent them.
     */
    private fun withTracks(call: PluginCall, ids: List<String>, block: (PlaybackService, List<Track?>) -> Unit) {
        val tracks = try {
            library.find(ids)
        } catch (error: Exception) {
            return call.reject("Falha ao ler a biblioteca", "LIBRARY_FAILED", error)
        }
        command(call) { block(it, tracks) }
    }

    private fun PluginCall.ids(): List<String>? {
        val array = data.optJSONArray("ids") ?: return null
        return List(array.length()) { array.getString(it) }
    }

    // JS numbers arrive as Int, Long or Double depending on their value; getInt and friends accept only some.
    private fun PluginCall.number(name: String) = (data.opt(name) as? Number)?.toDouble()

    private companion object {
        const val HIDDEN_VIDEO_MS = 10_000L
    }
}
