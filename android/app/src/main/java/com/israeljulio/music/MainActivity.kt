package com.israeljulio.music

import android.os.Bundle
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity
import com.israeljulio.music.updates.AppUpdaterPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(AppUpdaterPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
