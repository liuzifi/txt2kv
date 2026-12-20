package app.text2kv

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.text2kv.data.Settings
import app.text2kv.ui.AppScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Transparent bars let the page surface paint the gesture area without a system scrim band.
        val transparent=android.graphics.Color.TRANSPARENT
        enableEdgeToEdge(
            statusBarStyle=SystemBarStyle.auto(transparent,transparent),
            navigationBarStyle=SystemBarStyle.auto(transparent,transparent)
        )
        val repo=(application as Text2KvApp).repository
        setContent {
            val settings by repo.preferences.flow.collectAsStateWithLifecycle(Settings())
            val dark=when(settings.theme) { "dark" -> true; "light" -> false; else -> isSystemInDarkTheme() }
            SideEffect {
                if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.Q) {
                    window.isNavigationBarContrastEnforced=false
                    window.isStatusBarContrastEnforced=false
                }
                WindowCompat.getInsetsController(window,window.decorView).apply {
                    isAppearanceLightStatusBars=!dark
                    isAppearanceLightNavigationBars=!dark
                }
            }
            MaterialTheme(colorScheme=if(dark) darkColorScheme(primary=Color(0xFF9CCAFF)) else lightColorScheme(primary=Color(0xFF1764C0))) {
                AppScreen(repo,settings,dark)
            }
        }
    }
}
