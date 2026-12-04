package com.oneulstart.app

import com.oneulstart.app.vault.VaultKeys
import com.oneulstart.app.vault.VaultMessages
import com.oneulstart.app.vault.VaultSeal
import com.oneulstart.app.vault.b64
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.params.X25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64

/**
 * 안드로이드 금고 암호가 작업 서버(lib/agent/vault-phone/runner-keys.ts) · 아이폰(CryptoKit)과 같은 값을 내는지.
 * 기대값은 작업 서버 코드로 만든 것(마스터 키 = 1..32, 받는 쪽 비밀키 = 200..169 — 시험 전용 값, 비밀 아님).
 * 반대 방향(안드로이드가 봉인 → 작업 서버가 연다)은 이 시험이 쓴 파일을 scripts/fixtures/phone-vault-hpke-android.json 으로 옮겨 scripts/phone-vault.test.ts 가 연다.
 */
class VaultKeysTest {
    private val master = ByteArray(32) { (it + 1).toByte() }
    private val recipientSk = ByteArray(32) { (200 - it).toByte() }
    private fun d(text: String) = Base64.getDecoder().decode(text)

    @Test fun derivesSameKeysAsServer() {
        val keys = VaultKeys(master)
        assertEquals("FmZTi1mNNfzQSM6iNW1t3uzQe4geHf0gRvkvvDtiTaw=", keys.signPk.b64())
        assertEquals("pYjrOuytyjmr1EFO705FzcnLF3xN2swWNsTWKlN7NQg=", keys.logPk.b64())
        assertEquals("ExHn5KimfNqOZL9dpGbg5WQIw+VfZgnm/f3lSKNKI2Q=", keys.lendKey.b64())
        assertEquals("a1c0fcfc91fe4077", keys.keyId)
        // Ed25519 서명은 결정적 — 작업 서버와 같은 증명
        assertEquals("6Py8fRmmRy+QA922ELvMZnOav7n0uKdDDusI4LEUcUzm7Va0hvQJs53bqO9cqds7IQj6UozN5eDInVcZ76VNCA==", keys.proof("11111111-aaaa-4aaa-8aaa-111111111111").b64())
    }

    @Test fun opensServerSealedHpke() {
        val plain = VaultSeal.open(recipientSk, "oneulstart.vault.v1.grant", "seoul-1", d("NbSX1HctXBiN0mokNyeCBqOQ3OX6k+Ne8Yk69US1mHo="), d("UvEQhddYxO+7JiUJrZIotmCJfvAmgVsx+ad14Lm6FFAmjg=="))
        assertEquals("{\"grant\":\"시험\"}", String(plain, Charsets.UTF_8))
    }

    @Test fun grantIsSignedAndSealedForRunner() {
        val keys = VaultKeys(master)
        val runnerPk = X25519PrivateKeyParameters(recipientSk, 0).generatePublicKey().encoded
        assertEquals("ja/P7q6QRe6aeNeKmfzzLneB5EHrBzCWw0K44tzDthI=", runnerPk.b64())
        val sealed = VaultMessages.grant(keys, "11111111-aaaa-4aaa-8aaa-111111111111", "seoul-1", "nonce-1", 1_000L, 45, runnerPk)
        val envelope = JSONObject(String(VaultSeal.open(recipientSk, "oneulstart.vault.v1.grant", "seoul-1", d(sealed.enc), d(sealed.ct)), Charsets.UTF_8))
        val grantText = envelope.getString("grant")
        val grant = JSONObject(grantText)
        assertEquals(1_000L + 30 * 86_400_000L, grant.getLong("not_after_ms")) // 30일 넘는 기간은 30일
        assertEquals("runner", grant.getString("custody"))
        assertEquals(keys.lendKey.b64(), grant.getString("user_key"))
        val verifier = Ed25519Signer().apply { init(false, Ed25519PublicKeyParameters(keys.signPk, 0)); val m = ("oneulstart.vault.v1.grant\n" + grantText).toByteArray(); update(m, 0, m.size) }
        assertTrue("계정 서명키로 서명", verifier.verifySignature(d(envelope.getString("sig"))))
        // 작업 서버 시험이 열어 볼 파일(aad 가 다르면 안 열린다는 것은 서버 시험이 본다)
        File("build/phone-vault-hpke-android.json").writeText(JSONObject()
            .put("note", "시험 전용 열쇠(비밀 아님) — 안드로이드(BouncyCastle) HPKE 로 봉인한 허락을 작업 서버 코드가 여는지")
            .put("recipientSk", recipientSk.b64()).put("info", "oneulstart.vault.v1.grant").put("aad", "seoul-1")
            .put("enc", sealed.enc).put("ct", sealed.ct).put("signPk", keys.signPk.b64()).toString(2))
    }

    @Test fun revokeIsSigned() {
        val keys = VaultKeys(master)
        val (text, sig) = VaultMessages.revoke(keys, "11111111-aaaa-4aaa-8aaa-111111111111", 5L)
        assertEquals("revoke", JSONObject(text).getString("type"))
        val verifier = Ed25519Signer().apply { init(false, Ed25519PublicKeyParameters(keys.signPk, 0)); val m = ("oneulstart.vault.v1.revoke\n" + text).toByteArray(); update(m, 0, m.size) }
        assertTrue(verifier.verifySignature(d(sig)))
    }
}
