package com.oneulstart.app.vault

import android.os.Build
import android.text.InputType
import android.widget.EditText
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
 *   resetKey    새 열쇠 만들기 — 앱이 그린 경고 창 + 생체 뒤 새 마스터 키를 메모리에(웹이 replace 로 등록한 뒤 commitKey 가 바꿔 쓴다)
 *   transfer*   새 휴대폰으로 옮기기(명세 06 7-2 — 차례 lib/agent/vault-phone/transfer.ts, 암호 VaultTransfer.kt)
 *               새 휴대폰: transferStart(약속) → transferCode(공개키 · 6자리 숫자) → transferAccept(열어서 key_id 가 같을 때만 보관)
 *               옛 휴대폰: transferApprove(확인 창 + 생체 → 임시 공개키) → transferSeal(숫자 입력 창 — 같을 때만 봉인, 한 번만)
 * 마스터 키 · 빌린 열쇠는 웹으로 돌려주지 않는다. 우리 사이트에서 온 호출만 받는다.
 */
@CapacitorPlugin(name = "OneulVault")
class OneulVaultPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private var pending: Triple<String, ByteArray, String>? = null
    private var pendingReplace = false
    /** 새 휴대폰 쪽 옮기기(메모리에만) — 계정 · 임시 비밀키 · 번호 · 약속 · 옛 휴대폰 공개키 */
    private data class Receiving(val user: String, val sk: ByteArray, val id: String? = null, val commit: String? = null, val pkA: String? = null)
    private var receiving: Receiving? = null
    /** 옛 휴대폰 쪽 옮기기(메모리에만) — 숫자 입력은 한 번만(틀리면 지운다) */
    private var sending: Triple<String, String, ByteArray>? = null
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
        pending = Triple(user, master, keys.keyId); pendingReplace = false
        call.resolve(JSObject().put("keyId", keys.keyId).put("signPk", keys.signPk.b64()).put("logPk", keys.logPk.b64()).put("proof", keys.proof(user).b64()))
    }

    @PluginMethod
    fun commitKey(call: PluginCall) = trusted(call) {
        val user = user(call)
        val waiting = pending
        if (user == null || waiting == null || waiting.first != user || waiting.third != call.getString("keyId")) return@trusted call.reject("nothing_pending")
        pending = null
        // 새 열쇠 — 예전 허락은 서버가 껐다. 다음 허락은 확인 창 + 생체를 다시 거친다
        val replace = pendingReplace
        if (replace) { store.off = true; pendingReplace = false }
        val (written, cloud) = store.write(user, waiting.second, replace)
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

    @PluginMethod
    fun resetKey(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        val other = store.deviceUser()
        if (other != null && other != user) return@trusted call.reject("account_mismatch")
        activity.runOnUiThread {
            ask("새 열쇠 만들기", "새 열쇠를 만들면 저장된 연결을 다시 하셔야 해요. 오늘창업도 되살릴 수 없어요.", "새 열쇠 만들기", "본인 확인") { ok ->
                if (!ok) return@ask call.reject("cancelled")
                worker.execute {
                    val master = ByteArray(32).also { SecureRandom().nextBytes(it) }
                    val keys = VaultKeys(master)
                    pending = Triple(user, master, keys.keyId); pendingReplace = true
                    call.resolve(JSObject().put("keyId", keys.keyId).put("signPk", keys.signPk.b64()).put("logPk", keys.logPk.b64()).put("proof", keys.proof(user).b64()).put("replace", true))
                }
            }
        }
    }

    @PluginMethod
    fun transferStart(call: PluginCall) = trusted(call) {
        val user = user(call) ?: return@trusted call.reject("bad_request")
        if (store.read(user) != null) return@trusted call.reject("key_present")
        val other = store.deviceUser()
        if (other != null && other != user) return@trusted call.reject("account_mismatch")
        val sk = VaultTransfer.newSecret()
        receiving = Receiving(user, sk)
        call.resolve(JSObject().put("commit", VaultTransfer.commit(VaultTransfer.publicOf(sk))))
    }

    @PluginMethod
    fun transferCode(call: PluginCall) = trusted(call) {
        val user = user(call); val id = call.getString("id"); val commit = call.getString("commit"); val pkA = call.getString("pkA")
        val waiting = receiving
        if (user == null || id == null || commit == null || pkA == null || waiting == null || waiting.user != user || VaultTransfer.commit(VaultTransfer.publicOf(waiting.sk)) != commit) return@trusted call.reject("nothing_pending")
        if ((try { Base64.getDecoder().decode(pkA) } catch (_: IllegalArgumentException) { null })?.size != 32) return@trusted call.reject("nothing_pending")
        val pkB = VaultTransfer.publicOf(waiting.sk).b64()
        receiving = waiting.copy(id = id, commit = commit, pkA = pkA)
        call.resolve(JSObject().put("pkB", pkB).put("code", VaultTransfer.code(VaultTransfer.transcriptHash(id, commit, pkA, pkB))))
    }

    @PluginMethod
    fun transferAccept(call: PluginCall) = trusted(call) {
        val user = user(call); val nonce = call.getString("nonce"); val ct = call.getString("ct"); val accountKeyId = call.getString("accountKeyId")
        val waiting = receiving
        if (user == null || nonce == null || ct == null || accountKeyId == null || waiting == null || waiting.user != user || waiting.id == null || waiting.commit == null || waiting.pkA == null) return@trusted call.reject("nothing_pending")
        receiving = null
        val master = try { VaultTransfer.open(waiting.id, waiting.commit, waiting.sk, waiting.pkA, nonce, ct) } catch (_: Exception) { return@trusted call.reject("open_failed") }
        val keys = VaultKeys(master)
        // 받은 열쇠가 계정에 등록된 열쇠와 다르면 보관하지 않는다
        if (keys.keyId != accountKeyId) return@trusted call.reject("key_mismatch")
        store.off = true
        val (written, cloud) = store.write(user, master, replace = true)
        if (written) call.resolve(JSObject().put("keyId", keys.keyId).put("cloudBackup", cloud)) else call.reject("keychain_failed")
    }

    @PluginMethod
    fun transferApprove(call: PluginCall) = trusted(call) {
        val user = user(call); val id = call.getString("id")?.takeIf { Regex("^[0-9a-f-]{36}$").matches(it) }
        if (user == null || id == null) return@trusted call.reject("bad_request")
        if (store.read(user) == null) return@trusted call.reject("key_absent")
        activity.runOnUiThread {
            ask("새 기기를 승인할까요?", "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요.", "승인", "본인 확인") { ok ->
                if (!ok) return@ask call.reject("declined")
                val sk = VaultTransfer.newSecret()
                sending = Triple(user, id, sk)
                call.resolve(JSObject().put("pkA", VaultTransfer.publicOf(sk).b64()))
            }
        }
    }

    @PluginMethod
    fun transferSeal(call: PluginCall) = trusted(call) {
        val user = user(call); val id = call.getString("id"); val commit = call.getString("commit"); val pkB = call.getString("pkB")
        val waiting = sending
        if (user == null || id == null || commit == null || pkB == null || waiting == null || waiting.first != user || waiting.second != id) return@trusted call.reject("nothing_pending")
        val master = store.read(user) ?: return@trusted call.reject("key_absent")
        activity.runOnUiThread {
            val field = EditText(activity).apply { inputType = InputType.TYPE_CLASS_NUMBER; hint = "6자리 코드" }
            AlertDialog.Builder(activity)
                .setTitle("6자리 코드")
                .setMessage("다른 기기에 표시된 코드를 입력하세요.\n이 코드는 누구에게도 알리지 마세요. 오늘창업은 이 코드를 묻지 않아요.")
                .setView(field)
                .setNegativeButton("취소") { _, _ -> sending = null; call.reject("cancelled") }
                .setPositiveButton("보내기") { _, _ ->
                    sending = null
                    val typed = field.text.toString().filter { it.isDigit() }
                    worker.execute {
                        val sealed = VaultTransfer.seal(id, commit, waiting.third, pkB, typed, master)
                        if (sealed == null) call.reject("wrong_code") else call.resolve(JSObject().put("sealed", JSObject().put("nonce", sealed.first).put("ct", sealed.second)))
                    }
                }
                .setOnCancelListener { sending = null; call.reject("cancelled") }
                .show()
        }
    }

    /** 앱이 그린 확인 창 → 지문 · 얼굴(또는 화면 잠금) */
    private fun ask(title: String, message: String, yes: String, reason: String, done: (Boolean) -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage(message)
            .setNegativeButton("취소") { _, _ -> done(false) }
            .setPositiveButton(yes) { _, _ -> biometric(reason, done) }
            .setOnCancelListener { done(false) }
            .show()
    }

    /** 앱이 직접 그리는 확인 창 → 지문 · 얼굴(또는 화면 잠금). 웹이 그린 단추로는 켜지지 않는다 */
    private fun confirm(days: Int, done: (Boolean) -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle("휴대폰 금고 허락")
            .setMessage("오늘창업 작업 서버가 ${days}일 동안 금고 열쇠를 빌려 써요. 앱을 열 때마다 기간이 다시 시작되고, 언제든 끌 수 있어요.")
            .setNegativeButton("취소") { _, _ -> done(false) }
            .setPositiveButton("허락") { _, _ -> biometric("휴대폰 금고 허락을 확인해요", done) }
            .setOnCancelListener { done(false) }
            .show()
    }

    private fun biometric(reason: String, done: (Boolean) -> Unit) {
        val allowed = if (Build.VERSION.SDK_INT >= 30) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL
        val info = BiometricPrompt.PromptInfo.Builder().setTitle(reason).setAllowedAuthenticators(allowed).build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(context), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(true)
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = done(false)
        }).authenticate(info)
    }
}
