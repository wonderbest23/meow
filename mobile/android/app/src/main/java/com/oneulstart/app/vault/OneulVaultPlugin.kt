package com.oneulstart.app.vault

import android.os.Build
import androidx.appcompat.app.AlertDialog
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.oneulstart.app.BuildConfig
import com.oneulstart.app.push.OneulLinks
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors

/** 작업 서버 신원 공개키 허용 목록(X25519, base64) — 아이폰 RUNNER_SEAL_KEYS 와 같은 목록. 비어 있으면 허락을 보내지 않는다 */
val RUNNER_SEAL_KEYS: Set<String> = emptySet()

/**
 * 휴대폰 금고 열쇠 — 아이폰 OneulVaultPlugin.swift 와 같은 이름 · 같은 칸 · 같은 순서(명세 03 3-1 ~ 3-4 · 06 3-2).
 *   state       이 휴대폰 열쇠의 key_id · 묶인 계정 · 구글 계정 기기로 옮겨지나(cloudBackup)
 *   prepareKey  열쇠가 없을 때만 새 마스터 키를 메모리에 만들고 공개키 · 증명을 돌려준다(웹이 계정에 등록 — 등록이 먼저)
 *   commitKey   등록이 끝난 뒤에만 보관(Keystore 사본 + Block Store)
 *   grant       작업 서버 도전값 → 서명한 허락을 HPKE 로 봉인. 켜기 · 기간 늘리기는 앱이 그린 확인 창 + 지문 · 얼굴(또는 화면 잠금)
 *   revoke      끄기 — 서명된 명령(확인 없이)
 * 마스터 키 · 빌린 열쇠는 웹으로 돌려주지 않는다. 우리 사이트에서 온 호출만 받는다.
 */
@CapacitorPlugin(name = "OneulVault")
class OneulVaultPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private var pending: Triple<String, ByteArray, String>? = null
    private val store by lazy { VaultStore(context) }

    private fun trusted(call: PluginCall, body: () -> Unit) {
        activity.runOnUiThread {
            if (!OneulLinks.isTrustedCaller(bridge.webView?.url, BuildConfig.DEBUG)) { call.reject("not_allowed"); return@runOnUiThread }
            worker.execute { try { body() } catch (_: Exception) { call.reject("vault_failed") } }
        }
    }
    private fun user(call: PluginCall): String? = call.getString("userId")?.takeIf { Regex("^[0-9a-f-]{36}$").matches(it) }

    @PluginMethod
    fun state(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        val keyId = store.read(user)?.let { VaultKeys(it).keyId }
        call.resolve(JSObject().put("deviceKeyId", keyId).put("deviceUser", store.deviceUser()).put("hpke", true).put("pinnedRunners", RUNNER_SEAL_KEYS.size).put("cloudBackup", store.cloudBackup()))
    }

    @PluginMethod
    fun prepareKey(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        if (store.deviceUser() != null) return@trusted call.reject("key_present")
        val master = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val keys = VaultKeys(master)
        pending = Triple(user, master, keys.keyId)
        call.resolve(JSObject().put("keyId", keys.keyId).put("signPk", keys.signPk.b64()).put("logPk", keys.logPk.b64()).put("proof", keys.proof(user).b64()))
    }

    @PluginMethod
    fun commitKey(call: PluginCall) = trusted(call) {
        val user = user(call)
        val waiting = pending
        if (user == null || waiting == null || waiting.first != user || waiting.third != call.getString("keyId")) return@trusted call.reject("nothing_pending")
        pending = null
        val (written, cloud) = store.write(user, waiting.second)
        if (written) call.resolve(JSObject().put("keyId", waiting.third).put("cloudBackup", cloud)) else call.reject("keychain_failed")
    }

    @PluginMethod
    fun grant(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        val challenge = call.getObject("challenge") ?: return@trusted call.reject("bad_request")
        val node = challenge.getString("node"); val nonce = challenge.getString("challenge"); val sealPk = challenge.getString("sealPk")
        val issued = challenge.optLong("issuedAtMs", -1)
        if (node == null || nonce == null || sealPk == null || issued < 0) return@trusted call.reject("bad_request")
        // 허락을 보낼 곳은 앱 안 허용 목록에서만 — 웹이 넘긴 공개키를 그대로 믿지 않는다(06 3-2)
        if (sealPk !in RUNNER_SEAL_KEYS) return@trusted call.reject("runner_not_pinned")
        val master = store.read(user) ?: return@trusted call.reject("key_absent")
        val keys = VaultKeys(master)
        val raw = call.getInt("days") ?: 30
        val days = if (raw in 1..30) raw else 30
        // 갱신(같거나 짧은 기간, 켜져 있음)은 묻지 않는다 · 켜기 · 기간 늘리기는 확인 창 + 생체
        val needsConfirm = store.days == 0 || store.off || days > store.days
        val seal = {
            val sealed = VaultMessages.grant(keys, user, node, nonce, issued, days, Base64.getDecoder().decode(sealPk))
            store.days = days; store.off = false
            call.resolve(JSObject().put("sealed", JSObject().put("enc", sealed.enc).put("ct", sealed.ct)).put("days", days))
        }
        if (!needsConfirm) seal() else activity.runOnUiThread { confirm(days) { ok -> if (ok) worker.execute { seal() } else call.reject("cancelled") } }
    }

    @PluginMethod
    fun revoke(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        val master = store.read(user) ?: return@trusted call.reject("key_absent")
        val (text, sig) = VaultMessages.revoke(VaultKeys(master), user, System.currentTimeMillis())
        store.off = true
        call.resolve(JSObject().put("revoke", text).put("sig", sig))
    }

    /** 앱이 직접 그리는 확인 창 → 지문 · 얼굴(또는 화면 잠금). 웹이 그린 단추로는 켜지지 않는다 */
    private fun confirm(days: Int, done: (Boolean) -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle("휴대폰 금고 허락")
            .setMessage("오늘창업 작업 서버가 ${days}일 동안 금고 열쇠를 빌려 써요. 앱을 열 때마다 기간이 다시 시작되고, 언제든 끌 수 있어요.")
            .setNegativeButton("취소") { _, _ -> done(false) }
            .setPositiveButton("허락") { _, _ -> biometric(done) }
            .setOnCancelListener { done(false) }
            .show()
    }

    private fun biometric(done: (Boolean) -> Unit) {
        val allowed = if (Build.VERSION.SDK_INT >= 30) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL
        val info = BiometricPrompt.PromptInfo.Builder().setTitle("휴대폰 금고 허락을 확인해요").setAllowedAuthenticators(allowed).build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(context), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(true)
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = done(false)
        }).authenticate(info)
    }
}
