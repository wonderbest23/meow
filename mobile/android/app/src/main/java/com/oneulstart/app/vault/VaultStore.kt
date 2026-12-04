package com.oneulstart.app.vault

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.google.android.gms.auth.blockstore.Blockstore
import com.google.android.gms.auth.blockstore.RetrieveBytesRequest
import com.google.android.gms.auth.blockstore.StoreBytesData
import com.google.android.gms.tasks.Tasks
import org.json.JSONObject
import java.security.KeyStore
import java.util.Base64
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 휴대폰 금고 마스터 키 보관(명세 03 3-1 · 06 3-1) — 아이폰 키체인(동기화 켬 · 처음 잠금 해제 뒤 접근)과 같은 자리.
 *   이 기기 사본: Android Keystore 의 꺼낼 수 없는 AES 열쇠로 감싸 앱 저장소에(가능하면 StrongBox, 없으면 일반 TEE)
 *   같은 구글 계정 기기로 옮기기: Google Block Store — 종단간 암호화가 될 때만(안드로이드 9 이상 · 화면 잠금 있음) 클라우드 백업을 켠다.
 *     안 되면 "이 기기에만 있어요"(cloudBackup=false)를 웹에 알려 준다.
 *   계정당 하나 · 묶인 계정이 다르면(account_mismatch) 남의 열쇠를 지우지 않는다.
 * 마스터 키는 이 파일 밖으로 나가지 않는다(플러그인은 VaultKeys 로 파생한 공개 값 · 봉인한 것만 웹에 준다).
 */
class VaultStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("oneul.vault", Context.MODE_PRIVATE)
    private val blockStore = Blockstore.getClient(context)

    companion object {
        const val BLOCK_KEY = "com.oneulstart.app.vault.master-key"
        private const val ALIAS = "oneul_vault_wrap"
    }

    private fun wrapKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        fun make(strongBox: Boolean): SecretKey {
            val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
                .apply { if (strongBox && Build.VERSION.SDK_INT >= 28) setIsStrongBoxBacked(true) }
                .build()
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
        }
        // StrongBox 가 없으면 예외가 난다 → 일반 TEE 로 다시 만든다(명세 06 3-1)
        return try { make(Build.VERSION.SDK_INT >= 28) } catch (_: Exception) { make(false) }
    }

    private fun seal(plain: ByteArray): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, wrapKey()) }
        val enc = Base64.getEncoder()
        return enc.encodeToString(cipher.iv) + "." + enc.encodeToString(cipher.doFinal(plain))
    }

    private fun unseal(text: String): ByteArray? = try {
        val (iv, ct) = text.split(".").map { Base64.getDecoder().decode(it) }
        Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, wrapKey(), GCMParameterSpec(128, iv)) }.doFinal(ct)
    } catch (_: Exception) { null }

    /** 이 기기에 있는 열쇠의 계정(없으면 null) */
    fun deviceUser(): String? = prefs.getString("user", null) ?: restore()?.first

    /** 그 계정의 마스터 키 — 이 기기 사본, 없으면 같은 구글 계정의 Block Store 에서(새 기기) */
    fun read(user: String): ByteArray? {
        if (prefs.getString("user", null) == user) prefs.getString("master", null)?.let { unseal(it) }?.takeIf { it.size == 32 }?.let { return it }
        val restored = restore() ?: return null
        return if (restored.first == user) restored.second else null
    }

    /** Block Store 에서 되살리기(다른 기기에서 같은 구글 계정으로 올린 것) — 찾으면 이 기기 사본도 만든다 */
    private fun restore(): Pair<String, ByteArray>? = try {
        val request = RetrieveBytesRequest.Builder().setKeys(listOf(BLOCK_KEY)).build()
        val data = Tasks.await(blockStore.retrieveBytes(request), 5, TimeUnit.SECONDS).blockstoreDataMap[BLOCK_KEY]?.bytes
        data?.let { JSONObject(String(it, Charsets.UTF_8)) }?.let { json ->
            val user = json.getString("u")
            val master = Base64.getDecoder().decode(json.getString("m"))
            if (master.size != 32) null else { keepLocal(user, master); user to master }
        }
    } catch (_: Exception) { null }

    private fun keepLocal(user: String, master: ByteArray) { prefs.edit().putString("user", user).putString("master", seal(master)).apply() }

    /** 등록이 끝난 뒤에만 쓴다(먼저 쓴 기기가 있으면 쓰지 않는다) — cloudBackup: 구글 계정 기기로 옮겨지나.
     *  replace: 같은 계정의 새 열쇠 만들기 · 옮겨 받기만 — 다른 계정의 열쇠는 덮지 않는다 */
    fun write(user: String, master: ByteArray, replace: Boolean = false): Pair<Boolean, Boolean> {
        val current = deviceUser()
        if (current != null && !(replace && current == user)) return false to false
        keepLocal(user, master)
        val e2e = try { Tasks.await(blockStore.isEndToEndEncryptionAvailable, 5, TimeUnit.SECONDS) } catch (_: Exception) { false }
        val payload = JSONObject().put("u", user).put("m", Base64.getEncoder().encodeToString(master)).toString().toByteArray(Charsets.UTF_8)
        val stored = try {
            Tasks.await(blockStore.storeBytes(StoreBytesData.Builder().setKey(BLOCK_KEY).setBytes(payload).setShouldBackupToCloud(e2e).build()), 5, TimeUnit.SECONDS)
            true
        } catch (_: Exception) { false }
        return true to (stored && e2e)
    }

    fun cloudBackup(): Boolean = try { Tasks.await(blockStore.isEndToEndEncryptionAvailable, 5, TimeUnit.SECONDS) } catch (_: Exception) { false }

    var days: Int
        get() = prefs.getInt("days", 0)
        set(value) { prefs.edit().putInt("days", value).apply() }
    var off: Boolean
        get() = prefs.getBoolean("off", false)
        set(value) { prefs.edit().putBoolean("off", value).apply() }
}
