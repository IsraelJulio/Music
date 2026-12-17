package com.israeljulio.music

import android.os.Bundle
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity
import com.israeljulio.music.library.ArtworkWebViewClient
import com.israeljulio.music.subtitles.SubtitlesPlugin
import com.israeljulio.music.updates.AppUpdaterPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(AppUpdaterPlugin::class.java)
        registerPlugin(MusicPlugin::class.java)
        registerPlugin(SubtitlesPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Replaces Capacitor's client with one that extends it, adding the cover art addresses.
        bridge.webViewClient = ArtworkWebViewClient(bridge)
    }
}
