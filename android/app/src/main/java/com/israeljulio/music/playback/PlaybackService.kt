package com.israeljulio.music.playback

import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.core.graphics.PathParser
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ShuffleOrder.DefaultShuffleOrder
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.israeljulio.music.MainActivity
import com.israeljulio.music.R
import com.israeljulio.music.library.Artwork
import com.israeljulio.music.library.Track
import java.util.concurrent.Executors
import kotlin.random.Random

/**
 * Owns the ExoPlayer and its media session, so music keeps playing with the screen off
 * or the app swiped away. The plugin binds to it only to start it, then drives [player]
 * directly (main thread only); the session still sees every change and keeps the
 * notification and lock screen in step.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {

    /** Called on the main thread by whoever shows the playback to the user; null when the app UI is gone. */
    interface Listener {
        fun onState()
        fun onHistory()
        fun onPlaybackError(id: String)
    }

    lateinit var player: ExoPlayer
        private set
    lateinit var store: PlaybackStore
        private set

    var listener: Listener? = null

    /** `false` plays videos as audio only. */
    var videoEnabled = true
        set(value) {
            if (field == value) return
            field = value
            applyVideoTracks()
            persist()
            postState()
        }

    // Not `foreground`: its setter would clash with Service.setForeground, hidden from the SDK but
    // final at runtime, and the service would fail to load.
    /** Whether the app is on screen. In the background the video track is let go, see [applyVideoTracks]. */
    var appOnScreen = false
        set(value) {
            if (field == value) return
            field = value
            applyVideoTracks()
        }

    /** Whether a video view is on screen. It always gets its picture, see [applyVideoTracks]. */
    var videoShown = false
        set(value) {
            if (field == value) return
            field = value
            applyVideoTracks()
        }

    /** Epoch milliseconds when playback pauses; 0 without a timer. */
    var sleepAt = 0L
        private set

    private lateinit var session: MediaSession
    private val handler = Handler(Looper.getMainLooper())

    // Every track that ever entered the queue, to persist it without going back to MediaStore.
    private val known = HashMap<String, Track>()

    private var failures = 0
    private var queueChanged = false
    private var stateQueued = false

    // Play time of the current item: time already played plus the running stretch.
    private var playedMs = 0L
    private var playingSince = 0L
    private var counted = false

    private val sleepRunnable = Runnable {
        sleepAt = 0
        player.pause()
        postState()
    }
    private val countRunnable = Runnable {
        counted = true
        playingSince = 0
        val id = player.currentMediaItem?.mediaId ?: return@Runnable
        store.recordPlay(id, System.currentTimeMillis())
        listener?.onHistory()
    }
    private val playerListener = PlayerListener()
    private val stateRunnable = Runnable {
        stateQueued = false
        listener?.onState()
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        store = PlaybackStore(this)
        player = ExoPlayer.Builder(this)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        store.load()?.let(::restore)
        applyVideoTracks()
        player.addListener(playerListener)

        val openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaSession.Builder(this, player)
            .setCallback(SessionCallback())
            .setSessionActivity(openApp)
            .setBitmapLoader(CacheBitmapLoader(ArtworkBitmapLoader(this)))
            .build()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.ic_notification) },
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        store.save(snapshot())
        store.close()
        // Nothing may touch the closed store while the player winds down.
        player.removeListener(playerListener)
        session.release()
        player.release()
        listener = null
        instance = null
        super.onDestroy()
    }

    fun currentTrack(): Track? = player.currentMediaItem?.let { known[it.mediaId] }

    /** The current item and those that follow in play order, capped. */
    fun queue(): List<Pair<Int, String>> {
        if (player.mediaItemCount == 0) return emptyList()
        val timeline = player.currentTimeline
        val items = ArrayList<Pair<Int, String>>()
        var index = player.currentMediaItemIndex
        while (index != C.INDEX_UNSET && items.size < MAX_QUEUE) {
            items.add(index to player.getMediaItemAt(index).mediaId)
            index = timeline.getNextWindowIndex(index, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
        }
        return items
    }

    /** Replaces the queue. [startIndex] -1 means the first item, or a random one when shuffling. */
    fun play(tracks: List<Track>, startIndex: Int, shuffle: Boolean) {
        if (tracks.isEmpty()) return
        remember(tracks)
        failures = 0
        val start = when {
            startIndex >= 0 -> startIndex.coerceAtMost(tracks.lastIndex)
            shuffle -> Random.nextInt(tracks.size)
            else -> 0
        }
        player.setMediaItems(tracks.map { it.toMediaItem() }, start, 0)
        player.shuffleModeEnabled = shuffle
        if (shuffle) shuffleFromCurrent()
        player.prepare()
        player.play()
    }

    fun playNext(tracks: List<Track>) {
        if (tracks.isEmpty()) return
        if (player.mediaItemCount == 0) return play(tracks, 0, false)
        remember(tracks)
        val current = player.currentMediaItemIndex
        player.addMediaItems(current + 1, tracks.map { it.toMediaItem() })
        // ExoPlayer scatters new items at random through the shuffle order.
        placeInShuffleOrder(current + 1, tracks.size, after = current)
    }

    fun addToQueue(tracks: List<Track>) {
        if (tracks.isEmpty()) return
        if (player.mediaItemCount == 0) return play(tracks, 0, false)
        remember(tracks)
        val first = player.mediaItemCount
        player.addMediaItems(tracks.map { it.toMediaItem() })
        placeInShuffleOrder(first, tracks.size, after = null)
    }

    fun removeAt(index: Int) {
        if (index in 0 until player.mediaItemCount) player.removeMediaItem(index)
    }

    fun skipTo(index: Int) {
        if (index !in 0 until player.mediaItemCount) return
        failures = 0
        player.seekToDefaultPosition(index)
        player.prepare()
        player.play()
    }

    fun resume() {
        if (player.mediaItemCount == 0) return
        failures = 0
        if (player.playbackState == Player.STATE_ENDED) {
            val first = if (player.shuffleModeEnabled) player.shuffleOrder.firstIndex else 0
            player.seekToDefaultPosition(first)
        }
        // IDLE after an error: the player gave up on the item and has to be prepared again.
        player.prepare()
        player.play()
    }

    fun next() {
        if (!player.hasNextMediaItem()) return
        failures = 0
        player.seekToNextMediaItem()
        player.prepare()
    }

    /** Restarts the item when it is past the first seconds, like the notification button does. */
    fun previous() {
        failures = 0
        player.seekToPrevious()
        player.prepare()
    }

    fun setShuffle(enabled: Boolean) {
        if (player.shuffleModeEnabled == enabled) return
        player.shuffleModeEnabled = enabled
        if (enabled) shuffleFromCurrent()
    }

    /** `minutes` of 0 cancels. */
    fun setSleepTimer(minutes: Double) {
        handler.removeCallbacks(sleepRunnable)
        if (minutes > 0) {
            val delay = (minutes * 60_000).toLong()
            sleepAt = System.currentTimeMillis() + delay
            handler.postDelayed(sleepRunnable, delay)
        } else {
            sleepAt = 0
        }
        postState()
    }

    /** Coalesces everything that happens in one main loop turn into a single [Listener.onState]. */
    private fun postState() {
        if (stateQueued) return
        stateQueued = true
        handler.post(stateRunnable)
    }

    private fun remember(tracks: List<Track>) {
        for (track in tracks) known[track.id] = track
    }

    private fun restore(snapshot: PlaybackStore.Snapshot) {
        remember(snapshot.tracks)
        val count = snapshot.tracks.size
        player.setMediaItems(snapshot.tracks.map { it.toMediaItem() }, snapshot.index.coerceIn(0, count - 1), snapshot.positionMs)
        player.repeatMode = snapshot.repeat
        player.shuffleModeEnabled = snapshot.shuffle
        if (snapshot.shuffleOrder.sortedArray().contentEquals(IntArray(count) { it })) {
            player.setShuffleOrder(DefaultShuffleOrder(snapshot.shuffleOrder, System.nanoTime()))
        }
        videoEnabled = snapshot.videoEnabled
        player.prepare()
    }

    private fun snapshot() = PlaybackStore.Snapshot(
        tracks = List(player.mediaItemCount) { known.getValue(player.getMediaItemAt(it).mediaId) },
        index = player.currentMediaItemIndex,
        positionMs = player.currentPosition,
        shuffleOrder = shuffleOrder().toIntArray(),
        shuffle = player.shuffleModeEnabled,
        repeat = player.repeatMode,
        videoEnabled = videoEnabled,
    )

    private fun persist() = store.save(snapshot())

    /**
     * Decides if the video track is decoded. Turning it on in the middle of a video reloads the
     * streams, a hitch that can be heard, so while one plays it only changes when the picture is
     * needed on screen or the user turns video off. Otherwise it waits for a moment when it is
     * free: playback paused, or the next item starting. Until then a video keeps being decoded
     * in the background, or stays as audio only in the app, without the view on screen.
     */
    private fun applyVideoTracks(itemStarted: Boolean = false) {
        val decoding = C.TRACK_TYPE_VIDEO !in player.trackSelectionParameters.disabledTrackTypes
        val decode = when {
            !videoEnabled -> false
            videoShown -> true
            itemStarted || !player.isPlaying -> appOnScreen
            else -> decoding
        }
        if (decode == decoding) return
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, !decode)
            .build()
    }

    private fun shuffleOrder(): List<Int> {
        val order = player.shuffleOrder
        val indices = ArrayList<Int>(order.length)
        var index = order.firstIndex
        while (index != C.INDEX_UNSET) {
            indices.add(index)
            index = order.getNextIndex(index)
        }
        return indices
    }

    // A random order could put the chosen song in the middle, and what comes before it would never play.
    private fun shuffleFromCurrent() {
        val current = player.currentMediaItemIndex
        val rest = (0 until player.mediaItemCount).filter { it != current }.shuffled()
        player.setShuffleOrder(DefaultShuffleOrder((listOf(current) + rest).toIntArray(), System.nanoTime()))
    }

    /** Moves the new items [first, first + count) right after [after] in the shuffle order, or to its end if null. */
    private fun placeInShuffleOrder(first: Int, count: Int, after: Int?) {
        if (!player.shuffleModeEnabled) return
        val fresh = first until first + count
        val order = shuffleOrder().filterNot { it in fresh }.toMutableList()
        order.addAll(if (after == null) order.size else order.indexOf(after) + 1, fresh.toList())
        player.setShuffleOrder(DefaultShuffleOrder(order.toIntArray(), System.nanoTime()))
    }

    private fun restartHistoryClock(itemChanged: Boolean) {
        handler.removeCallbacks(countRunnable)
        val now = SystemClock.uptimeMillis()
        if (playingSince != 0L) playedMs += now - playingSince
        playingSince = 0
        if (itemChanged) {
            playedMs = 0
            counted = false
        }
        if (player.isPlaying && !counted) {
            playingSince = now
            handler.postDelayed(countRunnable, COUNT_AFTER_MS - playedMs)
        }
    }

    private inner class PlayerListener : Player.Listener {
        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) queueChanged = true
        }

        override fun onEvents(player: Player, events: Player.Events) {
            if (player.playbackState == Player.STATE_READY) failures = 0
            // The handler's clock stops while the phone sleeps: a timer left over from a paused
            // session would otherwise go off in the middle of the next one.
            if (player.isPlaying && sleepAt != 0L && System.currentTimeMillis() >= sleepAt) setSleepTimer(0.0)
            val itemStarted = events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)
            if (itemStarted || events.contains(Player.EVENT_IS_PLAYING_CHANGED)) applyVideoTracks(itemStarted)
            if (itemStarted) {
                restartHistoryClock(itemChanged = true)
            } else if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
                restartHistoryClock(itemChanged = false)
            }
            val paused = !player.isPlaying && events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)
            if (queueChanged || paused || events.containsAny(
                    Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED,
                )
            ) {
                queueChanged = false
                persist()
            }
            if (events.containsAny(*STATE_EVENTS)) postState()
        }

        override fun onPlayerError(error: PlaybackException) {
            player.currentMediaItem?.let { listener?.onPlaybackError(it.mediaId) }
            // A run of broken files would otherwise spin through the whole queue (or forever with repeat on).
            if (++failures >= MAX_FAILURES || !player.hasNextMediaItem()) return
            player.seekToNextMediaItem()
            player.prepare()
        }
    }

    private inner class SessionCallback : MediaSession.Callback {
        // Reached only when the player has no item, e.g. the system asks to resume after the queue was cleared elsewhere.
        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            isForPlayback: Boolean,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val snapshot = store.load() ?: return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing to resume"))
            remember(snapshot.tracks)
            player.repeatMode = snapshot.repeat
            player.shuffleModeEnabled = snapshot.shuffle
            return Futures.immediateFuture(
                MediaSession.MediaItemsWithStartPosition(
                    snapshot.tracks.map { it.toMediaItem() },
                    snapshot.index.coerceIn(0, snapshot.tracks.lastIndex),
                    snapshot.positionMs,
                ),
            )
        }
    }

    companion object {
        private const val MAX_QUEUE = 200
        private const val MAX_FAILURES = 5
        private const val COUNT_AFTER_MS = 15_000L

        // What the page shows. Left out on purpose: tracks, surface size, metadata and the like.
        private val STATE_EVENTS = intArrayOf(
            Player.EVENT_TIMELINE_CHANGED,
            Player.EVENT_MEDIA_ITEM_TRANSITION,
            Player.EVENT_PLAYBACK_STATE_CHANGED,
            Player.EVENT_PLAY_WHEN_READY_CHANGED,
            Player.EVENT_IS_PLAYING_CHANGED,
            Player.EVENT_REPEAT_MODE_CHANGED,
            Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED,
            Player.EVENT_POSITION_DISCONTINUITY,
            Player.EVENT_PLAYER_ERROR,
        )

        /** Set while the service lives. Read it on the main thread only. */
        var instance: PlaybackService? = null
            private set

        private fun artworkUri(trackId: String): Uri = Uri.fromParts("music-art", trackId, null)

        private fun Track.toMediaItem() = MediaItem.Builder()
            .setMediaId(id)
            .setUri(uri)
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setArtist(artist.ifEmpty { null })
                    .setAlbumTitle(album.ifEmpty { null })
                    .setDurationMs(durationMs)
                    .setArtworkUri(artworkUri(id))
                    .setIsPlayable(true)
                    .setIsBrowsable(false)
                    .build(),
            )
            .build()
    }

    /**
     * Resolves `music-art:<trackId>` addresses with [Artwork] off the main thread, and
     * draws a placeholder for tracks without art so the notification is never bare.
     */
    private class ArtworkBitmapLoader(private val context: android.content.Context) : BitmapLoader {
        private val executor = MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor())
        private val placeholder by lazy { drawPlaceholder() }

        override fun supportsMimeType(mimeType: String) = mimeType.startsWith("image/")

        override fun decodeBitmap(data: ByteArray) = executor.submit<Bitmap> {
            requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size)) { "Undecodable image" }
        }

        override fun loadBitmap(uri: Uri) = executor.submit<Bitmap> {
            Artwork.load(context, requireNotNull(uri.schemeSpecificPart), ART_SIZE) ?: placeholder
        }

        private fun drawPlaceholder(): Bitmap {
            val bitmap = Bitmap.createBitmap(ART_SIZE, ART_SIZE, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val edge = ART_SIZE.toFloat()
            paint.shader = LinearGradient(0f, 0f, edge, edge, 0xFF8E5CF6.toInt(), 0xFF3B1A8C.toInt(), Shader.TileMode.CLAMP)
            canvas.drawRect(0f, 0f, edge, edge, paint)
            paint.shader = null
            paint.color = 0xE6FFFFFF.toInt()
            // The same note as the notification icon, centered at half the size.
            canvas.translate(edge / 4, edge / 4)
            canvas.scale(edge / 2 / 24, edge / 2 / 24)
            canvas.drawPath(PathParser.createPathFromPathData(NOTE_PATH), paint)
            return bitmap
        }

        private companion object {
            const val ART_SIZE = 512
            const val NOTE_PATH = "M12,3v10.55c-0.59,-0.34 -1.27,-0.55 -2,-0.55 -2.21,0 -4,1.79 -4,4s1.79,4 4,4 4,-1.79 4,-4V7h4V3h-6z"
        }
    }
}
