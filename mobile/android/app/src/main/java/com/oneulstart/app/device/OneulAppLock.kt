package com.oneulstart.app.device

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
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
 * '앱을 열 때 확인': 처음 열 때와 뒤에 있다가 다시 앞으로 올 때. 잠긴 동안은 이미 있는 시작 화면 그림(splash)으로 가린다
 * (잠긴 앱 화면은 참고 앱에서 못 봄 — 새 모양을 만들지 않는다). 판단은 AppLockRules.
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
        val view = FrameLayout(activity).apply {
            setBackgroundColor(Color.BLACK)
            isClickable = true
            contentDescription = "앱 잠금 — 눌러서 풀기"
            addView(ImageView(activity).apply { setImageResource(R.drawable.splash); scaleType = ImageView.ScaleType.CENTER_CROP }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            setOnClickListener { needsAuth = true; unlockIfNeeded(activity) }
        }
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
        val info = BiometricPrompt.PromptInfo.Builder().setTitle("앱 잠금을 풀어요").setAllowedAuthenticators(allowed).build()
        BiometricPrompt(host, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { authenticating = false; remove() }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { authenticating = false }
        }).authenticate(info)
    }

    private fun remove() {
        cover?.let { (it.parent as? ViewGroup)?.removeView(it) }
        cover = null
    }
}
