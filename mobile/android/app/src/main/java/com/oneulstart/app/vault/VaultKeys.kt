package com.oneulstart.app.vault

import org.bouncycastle.crypto.digests.SHA256Digest
import org.bouncycastle.crypto.generators.HKDFBytesGenerator
import org.bouncycastle.crypto.hpke.HPKE
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.params.HKDFParameters
import org.bouncycastle.crypto.params.X25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Base64

/**
 * 휴대폰 금고 열쇠 — 암호 부분(안드로이드 프레임워크 없이 돌아서 JVM 단위 시험 VaultKeysTest 로 확인).
 * 아이폰 OneulVaultPlugin.swift(CryptoKit) · 작업 서버 lib/agent/vault-phone/runner-keys.ts 와 같은 구성:
 *   HKDF-SHA256(빈 소금) 정보 문자열 oneulstart.vault.v1.* → 계정 서명키(Ed25519) · 기록 열쇠(X25519) · 빌려주는 열쇠 · 장부 열쇠
 *   key_id = 서명 공개키 SHA-256 앞 8바이트(16진수 16자)
 *   허락(grant) = JSON 글을 계정 서명키로 서명 → 작업 서버 신원 공개키로 HPKE(RFC 9180 base, X25519 · HKDF-SHA256 · ChaCha20-Poly1305) 봉인, aad = 노드 이름
 */
object VaultInfo {
    const val ACCOUNT_SIGN = "oneulstart.vault.v1.account-sign"
    const val LOG = "oneulstart.vault.v1.log"
    const val LEND_RUNNER = "oneulstart.vault.v1.lend-runner"
    const val LEDGER = "oneulstart.vault.v1.ledger"
    const val RECORD = "oneulstart.vault.v1.record"
    const val GRANT_HPKE = "oneulstart.vault.v1.grant"
    const val PROOF_PREFIX = "oneulstart.vault.v1.account-proof\n"
    const val GRANT_PREFIX = "oneulstart.vault.v1.grant\n"
    const val REVOKE_PREFIX = "oneulstart.vault.v1.revoke\n"
}

private val b64 = Base64.getEncoder()
fun ByteArray.b64(): String = b64.encodeToString(this)

class VaultKeys(master: ByteArray) {
    init { require(master.size == 32) { "master must be 32 bytes" } }
    private val sign = Ed25519PrivateKeyParameters(derive(master, VaultInfo.ACCOUNT_SIGN), 0)
    val signPk: ByteArray = sign.generatePublicKey().encoded
    val logPk: ByteArray = X25519PrivateKeyParameters(derive(master, VaultInfo.LOG), 0).generatePublicKey().encoded
    val lendKey: ByteArray = derive(master, VaultInfo.LEND_RUNNER)
    val keyId: String = MessageDigest.getInstance("SHA-256").digest(signPk).copyOfRange(0, 8).joinToString("") { "%02x".format(it) }

    fun sign(message: String): ByteArray = Ed25519Signer().run { init(true, sign); val bytes = message.toByteArray(Charsets.UTF_8); update(bytes, 0, bytes.size); generateSignature() }

    /** 계정 공개키 등록 증명 — 계정 서명키로 계정 번호 서명 */
    fun proof(userId: String): ByteArray = sign(VaultInfo.PROOF_PREFIX + userId)

    companion object {
        fun derive(master: ByteArray, info: String): ByteArray {
            val out = ByteArray(32)
            HKDFBytesGenerator(SHA256Digest()).apply { init(HKDFParameters(master, ByteArray(0), info.toByteArray(Charsets.UTF_8))) }.generateBytes(out, 0, 32)
            return out
        }
    }
}

object VaultSeal {
    private fun hpke() = HPKE(HPKE.mode_base, HPKE.kem_X25519_SHA256, HPKE.kdf_HKDF_SHA256, HPKE.aead_CHACHA20_POLY1305)

    /** 받는 쪽 공개키(32바이트)로 봉인 — (enc, ct) */
    fun seal(recipientPk: ByteArray, info: String, aad: String, plain: ByteArray): Pair<ByteArray, ByteArray> {
        val suite = hpke()
        val out = suite.seal(suite.deserializePublicKey(recipientPk), info.toByteArray(Charsets.UTF_8), aad.toByteArray(Charsets.UTF_8), plain, null, null, null)
        return out[1] to out[0]
    }

    /** 시험용 — 받는 쪽 비밀키(32바이트)로 열기 */
    fun open(recipientSk: ByteArray, info: String, aad: String, enc: ByteArray, ct: ByteArray): ByteArray {
        val suite = hpke()
        val sk = X25519PrivateKeyParameters(recipientSk, 0)
        val pair = suite.deserializePrivateKey(recipientSk, sk.generatePublicKey().encoded)
        return suite.open(enc, pair, info.toByteArray(Charsets.UTF_8), aad.toByteArray(Charsets.UTF_8), ct, null, null, null)
    }
}

/** 작업 서버에 보내는 글 — 아이폰과 같은 칸 */
object VaultMessages {
    data class Sealed(val enc: String, val ct: String)

    /** 허락: 서명된 JSON 을 작업 서버 신원 공개키로 봉인. 기간은 1~30일(그 밖이면 30) */
    fun grant(keys: VaultKeys, userId: String, node: String, challenge: String, issuedAtMs: Long, days: Int, runnerPk: ByteArray): Sealed {
        val safeDays = if (days in 1..30) days else 30
        val grant = JSONObject()
            .put("v", 1).put("type", "grant").put("user_id", userId).put("node", node).put("challenge", challenge)
            .put("sign_pk", keys.signPk.b64()).put("log_pk", keys.logPk.b64()).put("custody", "runner")
            .put("user_key", keys.lendKey.b64()).put("not_after_ms", issuedAtMs + safeDays * 86_400_000L).put("policy", JSONObject())
        val text = grant.toString()
        val envelope = JSONObject().put("grant", text).put("sig", keys.sign(VaultInfo.GRANT_PREFIX + text).b64()).toString()
        val (enc, ct) = VaultSeal.seal(runnerPk, VaultInfo.GRANT_HPKE, node, envelope.toByteArray(Charsets.UTF_8))
        return Sealed(enc.b64(), ct.b64())
    }

    /** 끄기: 비밀이 없는 서명된 명령 — (글, 서명) */
    fun revoke(keys: VaultKeys, userId: String, atMs: Long): Pair<String, String> {
        val text = JSONObject().put("v", 1).put("type", "revoke").put("user_id", userId).put("at_ms", atMs).toString()
        return text to keys.sign(VaultInfo.REVOKE_PREFIX + text).b64()
    }
}
