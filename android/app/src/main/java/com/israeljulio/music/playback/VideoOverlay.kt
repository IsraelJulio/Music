package com.israeljulio.music.playback

import android.app.Activity
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.GestureDetector
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.TextureView
import android.widget.FrameLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import com.israeljulio.music.R

/**
 * The one video surface of the app. Embedded, it floats over the WebView at the frame the
 * page asks for; in fullscreen it moves into a black container above everything, with
 * Media3's own controls. It is a texture view, which is what allows rounded corners.
 */
@OptIn(UnstableApi::class)
class VideoOverlay(
    private val activity: Activity,
    private val webView: View,
    private val host: Host,
) {
    interface Host {
        /** The embedded video was tapped. */
        fun onTap()

        /** The fullscreen mode was left, by the controller's own button or by [exitFullscreen]. */
        fun onFullscreenExited()

        /** Whether a video view is on screen now, see [visible]. */
        fun onVisibleChanged()
    }

    /** CSS pixels relative to the viewport. */
    class Frame(val x: Double, val y: Double, val width: Double, val height: Double, val radius: Double)

    private val parent = webView.parent as ViewGroup
    private val content = activity.findViewById<ViewGroup>(android.R.id.content)
    private val view = LayoutInflater.from(activity).inflate(R.layout.video_overlay, parent, false) as PlayerView
    private val density = activity.resources.displayMetrics.density

    private var frame: Frame? = null
    private var container: FrameLayout? = null
    private var previousOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    private var radiusPx = 0f
    private var captionText: String? = null

    // Not clickable, so touches reach the player controls below it.
    private val caption = TextView(activity).apply {
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
        gravity = Gravity.CENTER
        maxLines = 3
        ellipsize = TextUtils.TruncateAt.END
        val pad = (8 * density).toInt()
        setPadding(pad * 2, pad, pad * 2, pad)
        background = GradientDrawable().apply {
            setColor(0x99000000.toInt())
            cornerRadius = 8 * density
        }
        visibility = View.GONE
    }

    val fullscreen get() = container != null

    /** Whether a video view is on screen, embedded or fullscreen. */
    val visible get() = frame != null || fullscreen

    init {
        view.useController = false
        view.setBackgroundColor(Color.BLACK)
        view.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, radiusPx)
        }
        // Without the controller PlayerView ignores touches, so a tap is detected here.
        val taps = GestureDetector(activity, object : GestureDetector.SimpleOnGestureListener() {
            // Claiming the touch down is what makes the rest of the gesture arrive here.
            override fun onDown(event: MotionEvent) = true

            override fun onSingleTapUp(event: MotionEvent): Boolean {
                host.onTap()
                return true
            }
        })
        view.setOnTouchListener { _, event -> frame != null && !fullscreen && taps.onTouchEvent(event) }
        parent.addView(view)
        layoutEmbedded()
    }

    fun bind(player: Player?) {
        view.player = player
    }

    /** `null` hides it. Hidden, the view is GONE, so it takes no touches. */
    fun setFrame(frame: Frame?) {
        val wasVisible = visible
        this.frame = frame
        if (!fullscreen) layoutEmbedded()
        if (wasVisible != visible) host.onVisibleChanged()
    }

    /** Fullscreen is a 90 degree turn of the screen only for [landscape] videos. */
    fun enterFullscreen(landscape: Boolean) {
        if (fullscreen) return
        val wasVisible = visible
        parent.removeView(view)
        val black = FrameLayout(activity).apply {
            setBackgroundColor(Color.BLACK)
            addView(view, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
            // After the player, so it is drawn above it; the bottom margin keeps it clear of the controls.
            addView(
                caption,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply {
                    bottomMargin = (48 * density).toInt()
                    marginStart = (24 * density).toInt()
                    marginEnd = (24 * density).toInt()
                },
            )
        }
        container = black
        updateCaption()
        content.addView(black, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        view.visibility = View.VISIBLE
        view.alpha = 1f
        view.clipToOutline = false
        view.translationX = 0f
        view.translationY = 0f
        view.useController = true
        view.setFullscreenButtonState(true)
        view.setFullscreenButtonClickListener { exitFullscreen() }
        previousOrientation = activity.requestedOrientation
        activity.requestedOrientation =
            if (landscape) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        WindowInsetsControllerCompat(activity.window, black).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        if (wasVisible != visible) host.onVisibleChanged()
    }

    fun exitFullscreen() {
        val black = container ?: return
        container = null
        view.setFullscreenButtonClickListener(null)
        view.useController = false
        black.removeView(view)
        black.removeView(caption)
        content.removeView(black)
        parent.addView(view)
        layoutEmbedded()
        activity.requestedOrientation = previousOrientation
        WindowInsetsControllerCompat(activity.window, activity.window.decorView).show(WindowInsetsCompat.Type.systemBars())
        host.onFullscreenExited()
        host.onVisibleChanged()
    }

    /** The caption of the playing video, drawn in fullscreen only; the page shows it itself when embedded. */
    fun setCaption(text: String?) {
        captionText = text
        updateCaption()
    }

    private fun updateCaption() {
        val text = captionText
        caption.text = text.orEmpty()
        caption.visibility = if (fullscreen && !text.isNullOrBlank()) View.VISIBLE else View.GONE
    }

    /** The screen stays on while a video is on screen and playing. */
    fun setKeepScreenOn(keepOn: Boolean) {
        view.keepScreenOn = keepOn
    }

    fun release() {
        if (fullscreen) exitFullscreen()
        view.player = null
        parent.removeView(view)
    }

    private fun layoutEmbedded() {
        val frame = frame
        if (frame == null) {
            hide()
            return
        }
        radiusPx = (frame.radius * density).toFloat()
        view.layoutParams = view.layoutParams.apply {
            width = (frame.width * density).toInt()
            height = (frame.height * density).toInt()
        }
        // The frame is relative to the page, and the WebView need not start at the corner of its parent.
        view.translationX = webView.left + (frame.x * density).toFloat()
        view.translationY = webView.top + (frame.y * density).toFloat()
        view.clipToOutline = true
        view.invalidateOutline()
        view.alpha = 1f
        view.visibility = View.VISIBLE
    }

    /**
     * A texture view makes its surface only when drawn, and keeps it while GONE. A video decoded
     * before the view first appears would have no surface, and some phones then show black until
     * the next key frame. So until it has one the hidden view stays drawn, as one clear pixel.
     */
    private fun hide() {
        val texture = view.videoSurfaceView as? TextureView
        if (texture == null || texture.isAvailable) {
            view.visibility = View.GONE
            return
        }
        view.layoutParams = view.layoutParams.apply {
            width = 1
            height = 1
        }
        view.translationX = webView.left.toFloat()
        view.translationY = webView.top.toFloat()
        view.alpha = 0f
        view.visibility = View.VISIBLE
        view.postDelayed({ if (frame == null && !fullscreen) hide() }, SURFACE_CHECK_MS)
    }

    private companion object {
        const val SURFACE_CHECK_MS = 200L
    }
}
