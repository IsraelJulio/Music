package com.israeljulio.music.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.roundToInt

/** Cover art of a track, rendered once per size and kept as JPEG in the cache folder. */
object Artwork {
    private const val MAX_CACHE_BYTES = 48L * 1024 * 1024
    private const val TRIM_EVERY_WRITES = 64

    private val writes = AtomicInteger()

    /** `null` when the track has no art. */
    fun load(context: Context, trackId: String, size: Int): Bitmap? =
        file(context, trackId, size)?.let { BitmapFactory.decodeFile(it.path) }

    /** The cached JPEG, rendered first if needed. `null` when the track has no art. Safe from any thread. */
    fun file(context: Context, trackId: String, size: Int): File? {
        val modified = modifiedAt(context, trackId) ?: return null
        val folder = File(context.cacheDir, "art").apply { mkdirs() }
        // The modification time makes a changed file miss the cache; stale entries age out in trim().
        val cached = File(folder, "${trackId}_${size}_$modified.jpg")
        if (cached.exists()) {
            cached.setLastModified(System.currentTimeMillis())
            return cached
        }
        val bitmap = render(context, trackId, size) ?: return null
        // Written aside and renamed, so a parallel request never reads half a file.
        val partial = File.createTempFile("art", ".tmp", folder)
        try {
            partial.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
            if (!partial.renameTo(cached)) return null
        } finally {
            partial.delete()
            bitmap.recycle()
        }
        if (writes.incrementAndGet() % TRIM_EVERY_WRITES == 0) trim(folder)
        return cached
    }

    private fun modifiedAt(context: Context, trackId: String): Long? = try {
        context.contentResolver.query(
            MediaLibrary.uri(trackId), arrayOf(MediaStore.MediaColumns.DATE_MODIFIED), null, null, null,
        )?.use { if (it.moveToFirst()) it.getLong(0) else null }
    } catch (_: SecurityException) {
        null
    }

    /** Missing art is normal (no embedded picture, deleted file), so every failure here means "none". */
    private fun render(context: Context, trackId: String, size: Int): Bitmap? = try {
        val raw = if (Build.VERSION.SDK_INT >= 29) {
            context.contentResolver.loadThumbnail(MediaLibrary.uri(trackId), Size(size, size), null)
        } else {
            retrieve(context, trackId)
        }
        raw?.let { fit(it, size) }
    } catch (_: Exception) {
        null
    }

    private fun retrieve(context: Context, trackId: String): Bitmap? {
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, MediaLibrary.uri(trackId))
            if (trackId.startsWith('v')) return retriever.frameAtTime
            val picture = retriever.embeddedPicture ?: return null
            return BitmapFactory.decodeByteArray(picture, 0, picture.size)
        } finally {
            retriever.release()
        }
    }

    private fun fit(bitmap: Bitmap, size: Int): Bitmap {
        val scale = size.toFloat() / max(bitmap.width, bitmap.height)
        if (scale >= 1f) return bitmap
        return Bitmap.createScaledBitmap(
            bitmap, (bitmap.width * scale).roundToInt().coerceAtLeast(1), (bitmap.height * scale).roundToInt().coerceAtLeast(1), true,
        )
    }

    /** Drops the least recently used files once the folder outgrows the limit. */
    private fun trim(folder: File) {
        val files = folder.listFiles() ?: return
        var total = files.sumOf { it.length() }
        if (total <= MAX_CACHE_BYTES) return
        for (file in files.sortedBy { it.lastModified() }) {
            if (total <= MAX_CACHE_BYTES * 3 / 4) break
            total -= file.length()
            file.delete()
        }
    }
}
