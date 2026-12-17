package com.israeljulio.music.subtitles

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.io.IOException
import java.nio.ByteOrder

object AudioDecoder {
    private const val TARGET_RATE = WhisperEngine.SAMPLE_RATE
    private const val TIMEOUT_US = 10_000L

    /**
     * Decodes the audio track of a local media file (song or video) to 16 kHz mono floats and hands it over
     * in consecutive chunks of [chunkMs] (the last one shorter). [onChunk] gets the chunk and its start time
     * in ms; returning false stops decoding. Throws IOException when the file has no decodable audio.
     * Takes the MediaStore address: scoped storage refuses to open media by its file path.
     */
    fun decode(context: Context, uri: Uri, chunkMs: Long, onChunk: (samples: FloatArray, startMs: Long) -> Boolean) {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            try {
                extractor.setDataSource(context, uri, null)
            } catch (e: Exception) {
                throw IOException("Cannot open this file", e)
            }
            var track = -1
            var format: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val f = extractor.getTrackFormat(i)
                if (f.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                    track = i; format = f; break
                }
            }
            if (track < 0 || format == null) throw IOException("No audio track")
            extractor.selectTrack(track)
            val mime = format.getString(MediaFormat.KEY_MIME)!!
            try {
                codec = MediaCodec.createDecoderByType(mime)
                codec.configure(format, null, null, 0)
                codec.start()
            } catch (e: Exception) {
                throw IOException("Cannot decode $mime", e)
            }
            run(codec, extractor, format, chunkMs, onChunk)
        } finally {
            try { codec?.stop() } catch (_: Exception) {}
            try { codec?.release() } catch (_: Exception) {}
            extractor.release()
        }
    }

    private fun run(
        codec: MediaCodec,
        extractor: MediaExtractor,
        inFormat: MediaFormat,
        chunkMs: Long,
        onChunk: (FloatArray, Long) -> Boolean,
    ) {
        var rate = inFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        var channels = inFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        var encoding = AudioFormat.ENCODING_PCM_16BIT

        val chunkSamples = (chunkMs * TARGET_RATE / 1000).toInt().coerceAtLeast(1)
        val chunk = FloatArray(chunkSamples)
        var filled = 0
        var chunkIndex = 0L // chunk start = chunkIndex * chunkSamples, sample-count based
        // Media time of the first decoded sample: videos may start their audio after 0.
        var baseMs = -1L

        // Linear resampler (rate <= 16 kHz): position of next output sample in input-sample units, carried across buffers.
        var pos = 0.0          // relative to the first sample of `prev`/current buffer
        var prev = 0f          // last mono sample of the previous buffer
        var havePrev = false
        // Box filter (rate > 16 kHz): averages the input frames each output sample covers, so highs do not alias.
        var acc = 0f
        var need = 0.0         // input-frame weight still missing for the current output sample

        fun emit(v: Float): Boolean {
            chunk[filled++] = v
            if (filled == chunkSamples) {
                val ok = onChunk(chunk.copyOf(), baseMs + chunkIndex * chunkSamples * 1000L / TARGET_RATE)
                chunkIndex++
                filled = 0
                return ok
            }
            return true
        }

        val info = MediaCodec.BufferInfo()
        var inputDone = false
        var outputDone = false
        var stopped = false

        while (!outputDone && !stopped) {
            if (!inputDone) {
                val idx = codec.dequeueInputBuffer(TIMEOUT_US)
                if (idx >= 0) {
                    val buf = codec.getInputBuffer(idx)!!
                    val size = extractor.readSampleData(buf, 0)
                    if (size < 0) {
                        codec.queueInputBuffer(idx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        codec.queueInputBuffer(idx, 0, size, extractor.sampleTime, 0)
                        extractor.advance()
                    }
                }
            }
            val out = codec.dequeueOutputBuffer(info, TIMEOUT_US)
            when {
                out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                    val f = codec.outputFormat
                    rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                    channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    encoding = if (f.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                        f.getInteger(MediaFormat.KEY_PCM_ENCODING)
                    } else {
                        AudioFormat.ENCODING_PCM_16BIT
                    }
                }
                out >= 0 -> {
                    val buf = codec.getOutputBuffer(out)
                    if (buf != null && info.size > 0) {
                        buf.position(info.offset)
                        buf.limit(info.offset + info.size)
                        val b = buf.order(ByteOrder.nativeOrder())
                        val bytes = when (encoding) {
                            AudioFormat.ENCODING_PCM_8BIT -> 1
                            AudioFormat.ENCODING_PCM_16BIT -> 2
                            AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
                            AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 4
                            else -> throw IOException("Unsupported PCM encoding")
                        }
                        if (baseMs < 0) baseMs = maxOf(0L, info.presentationTimeUs / 1000)
                        val frames = info.size / (bytes * channels)
                        val start = info.offset
                        val step = rate.toDouble() / TARGET_RATE
                        fun sample(at: Int): Float = when (encoding) {
                            AudioFormat.ENCODING_PCM_8BIT -> ((b.get(at).toInt() and 0xFF) - 128) / 128f
                            AudioFormat.ENCODING_PCM_16BIT -> b.getShort(at) / 32768f
                            AudioFormat.ENCODING_PCM_24BIT_PACKED -> {
                                val lo = if (b.order() == ByteOrder.LITTLE_ENDIAN) at else at + 2
                                val hi = if (b.order() == ByteOrder.LITTLE_ENDIAN) at + 2 else at
                                val v = (b.get(lo).toInt() and 0xFF) or ((b.get(at + 1).toInt() and 0xFF) shl 8) or (b.get(hi).toInt() shl 16)
                                v / 8388608f
                            }
                            AudioFormat.ENCODING_PCM_32BIT -> b.getInt(at) / 2147483648f
                            else -> b.getFloat(at)
                        }
                        fun mono(frame: Int): Float {
                            var sum = 0f
                            for (c in 0 until channels) sum += sample(start + (frame * channels + c) * bytes)
                            return sum / channels
                        }
                        for (f in 0 until frames) {
                            val cur = mono(f)
                            if (step > 1.0) {
                                if (need <= 0.0) need = step
                                var weight = 1.0
                                while (weight >= need - 1e-9) {
                                    acc += cur * need.toFloat()
                                    weight -= need
                                    val out = acc / step.toFloat()
                                    acc = 0f
                                    need = step
                                    if (!emit(out)) { stopped = true; break }
                                }
                                if (stopped) break
                                acc += cur * weight.toFloat()
                                need -= weight
                                continue
                            }
                            // Output sample at input position p between frame floor(p) and floor(p)+1.
                            // pos is relative to this buffer; frame -1 is `prev`.
                            if (!havePrev) {
                                // Very first sample: output it at position 0.
                                havePrev = true
                                prev = cur
                                if (!emit(cur)) { stopped = true; break }
                                pos = step
                                pos -= 1.0 // now relative to the next frame boundary (frame f+1 -> prev index)
                                continue
                            }
                            while (pos <= 0.0) {
                                val frac = (pos + 1.0).toFloat() // between prev (0) and cur (1)
                                if (!emit(prev + (cur - prev) * frac)) { stopped = true; break }
                                pos += step
                            }
                            if (stopped) break
                            prev = cur
                            pos -= 1.0
                        }
                    }
                    codec.releaseOutputBuffer(out, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                }
            }
        }
        if (!stopped && filled > 0) onChunk(chunk.copyOf(filled), baseMs + chunkIndex * chunkSamples * 1000L / TARGET_RATE)
    }
}
