package com.oneulstart.app.device

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import android.graphics.Color
import android.os.Build
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.oneulstart.app.R

/**
 * 앱 잠금(명세 10 의 12-3 실측) — 앱 자체 비밀번호 없이 기기 잠금(지문 · 얼굴 · PIN)을 빌려 쓴다.
 * '앱을 열 때 확인': 처음 열 때와 뒤에 있다가 다시 앞으로 올 때. 잠긴 동안은 잠긴 앱 화면으로 가린다 — 구현(앱 코드): 23 문서 C-1
 * (바탕 surfaceScreen · 자물쇠 방패 44 · 제목 17 semibold · 캡슐 [잠금 해제] 높이 44 · 좌우 32 · 16 semibold · 세로 간격 24 · 인증 창 '본인 확인'). 판단은 AppLockRules.
 */
object OneulAppLock {
    private const val PREFS = "oneul.device"
    private const val KEY = "appLock"
    private var cover: FrameLayout? = null
    private var needsAuth = false
    private var authenticating = false

    fun enabled(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)
    fun save(context: Context, on: Boolean) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply()

    fun deviceSecure(context: Context): Boolean = (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceSecure

    /** 처음 열 때 · 뒤로 갈 때 */
    fun lock(activity: Activity) {
        if (!AppLockRules.lockOnBackground(enabled(activity), authenticating)) return
        needsAuth = true
        if (cover != null) return
        val view = lockedView(activity) { needsAuth = true; unlockIfNeeded(activity) }
        activity.addContentView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        cover = view
    }

    /** 앞으로 왔을 때 — 한 번 묻는다. 취소하면 가린 채로 두고, 가린 화면을 누르면 다시 묻는다 */
    fun unlockIfNeeded(activity: Activity) {
        when (AppLockRules.onForeground(cover != null, needsAuth, authenticating, deviceSecure(activity))) {
            AppLockRules.Foreground.NONE -> return
            AppLockRules.Foreground.RELEASE -> { needsAuth = false; save(activity, false); remove() }
            AppLockRules.Foreground.ASK -> ask(activity)
        }
    }

    private fun ask(activity: Activity) {
        val host = activity as? FragmentActivity ?: return
        needsAuth = false
        authenticating = true
        val allowed = if (Build.VERSION.SDK_INT >= 30) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL
        val info = BiometricPrompt.PromptInfo.Builder().setTitle("본인 확인").setAllowedAuthenticators(allowed).build()
        BiometricPrompt(host, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { authenticating = false; remove() }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { authenticating = false }
        }).authenticate(info)
    }

    /** 잠긴 앱 화면(23 문서 C-1 값) — 밝음/어두움: 바탕 #FFFFFF/#101114 · 글 #000000/#F4F5F7 · 단추 글 #FFFFFF/#101114 */
    fun lockedView(activity: Activity, onUnlock: () -> Unit): FrameLayout {
        val dark = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val screen = if (dark) 0xFF101114.toInt() else Color.WHITE
        val ink = if (dark) 0xFFF4F5F7.toInt() else Color.BLACK
        val dp = activity.resources.displayMetrics.density
        val px = { v: Int -> (v * dp).toInt() }
        val column = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            addView(ImageView(activity).apply { setImageResource(R.drawable.ic_lock_shield); setColorFilter(ink) }, LinearLayout.LayoutParams(px(44), px(44)))
            addView(TextView(activity).apply {
                text = "오늘창업이 잠겨 있어요"; textSize = 17f; setTypeface(typeface, Typeface.BOLD); setTextColor(ink); gravity = Gravity.CENTER
                setPadding(px(32), 0, px(32), 0)
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = px(24) })
            addView(TextView(activity).apply {
                text = "잠금 해제"; textSize = 16f; setTypeface(typeface, Typeface.BOLD); setTextColor(screen); gravity = Gravity.CENTER
                setPadding(px(32), 0, px(32), 0)
                background = GradientDrawable().apply { setColor(ink); cornerRadius = px(22).toFloat() }
                isClickable = true
                setOnClickListener { onUnlock() }
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(44)).apply { topMargin = px(24) })
        }
        return FrameLayout(activity).apply {
            setBackgroundColor(screen)
            isClickable = true
            contentDescription = "오늘창업이 잠겨 있어요"
            addView(column, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        }
    }

    private fun remove() {
        cover?.let { (it.parent as? ViewGroup)?.removeView(it) }
        cover = null
    }
}
