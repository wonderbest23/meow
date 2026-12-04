package com.oneulstart.app.vault

import org.bouncycastle.crypto.agreement.X25519Agreement
import org.bouncycastle.crypto.digests.SHA256Digest
import org.bouncycastle.crypto.generators.HKDFBytesGenerator
import org.bouncycastle.crypto.modes.ChaCha20Poly1305
import org.bouncycastle.crypto.params.AEADParameters
import org.bouncycastle.crypto.params.HKDFParameters
import org.bouncycastle.crypto.params.KeyParameter
import org.bouncycastle.crypto.params.X25519PrivateKeyParameters
import org.bouncycastle.crypto.params.X25519PublicKeyParameters
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * 새 휴대폰으로 금고 열쇠 옮기기 — 암호 계산(프레임워크 없이 → JVM 단위 시험 VaultTransferTest).
 * 작업 서버 기준 구현 lib/agent/vault-phone/transfer-crypto.ts · 아이폰 VaultTransfer.swift 와 같은 값.
 * 구현(다른 길): PAKE 대신 해시 약속 + X25519 + 6자리 확인 숫자. 대입: ZRTP · Bluetooth 숫자 비교와 같은 짜임.
 *   commit = SHA256(pkB) · 기록 해시 = SHA256(접두 \n 번호 \n commit \n pkA \n pkB) · 숫자 = 앞 4바이트 % 1,000,000
 *   봉인 = ChaCha20-Poly1305(HKDF-SHA256(X25519, salt = 기록 해시, info = SEAL_INFO), aad = 기록 해시)
 */
object VaultTransfer {
    const val PREFIX = "oneulstart.vault.v1.transfer"
    const val SEAL_INFO = "oneulstart.vault.v1.transfer-seal"
    private val enc = Base64.getEncoder()
    private val dec = Base64.getDecoder()
    private fun sha256(data: ByteArray) = MessageDigest.getInstance("SHA-256").digest(data)

    fun newSecret(): ByteArray = ByteArray(32).also { SecureRandom().nextBytes(it) }
    fun publicOf(sk: ByteArray): ByteArray = X25519PrivateKeyParameters(sk, 0).generatePublicKey().encoded
    fun commit(pkB: ByteArray): String = enc.encodeToString(sha256(pkB))
    fun transcriptHash(id: String, commit: String, pkA: String, pkB: String): ByteArray =
        sha256(listOf(PREFIX, id, commit, pkA, pkB).joinToString("\n").toByteArray(Charsets.UTF_8))

    fun code(hash: ByteArray): String {
        val value = ((hash[0].toLong() and 0xff) shl 24) or ((hash[1].toLong() and 0xff) shl 16) or ((hash[2].toLong() and 0xff) shl 8) or (hash[3].toLong() and 0xff)
        return "%06d".format(value % 1_000_000)
    }

    /** 6자리 숫자 비교 — 걸리는 시간이 같게 */
    fun codeEqual(a: String, b: String): Boolean {
        val digits = Regex("^\\d{6}$")
        if (!digits.matches(a) || !digits.matches(b)) return false
        return MessageDigest.isEqual(a.toByteArray(), b.toByteArray())
    }

    private fun sealKey(sk: ByteArray, peer: ByteArray, hash: ByteArray): ByteArray {
        val shared = ByteArray(32)
        X25519Agreement().apply { init(X25519PrivateKeyParameters(sk, 0)) }.calculateAgreement(X25519PublicKeyParameters(peer, 0), shared, 0)
        val out = ByteArray(32)
        HKDFBytesGenerator(SHA256Digest()).apply { init(HKDFParameters(shared, hash, SEAL_INFO.toByteArray(Charsets.UTF_8))) }.generateBytes(out, 0, 32)
        return out
    }

    private fun aead(encrypt: Boolean, key: ByteArray, nonce: ByteArray, hash: ByteArray, input: ByteArray): ByteArray {
        val cipher = ChaCha20Poly1305().apply { init(encrypt, AEADParameters(KeyParameter(key), 128, nonce, hash)) }
        val out = ByteArray(cipher.getOutputSize(input.size))
        val n = cipher.processBytes(input, 0, input.size, out, 0)
        cipher.doFinal(out, n)
        return out
    }

    /** 옛 휴대폰 — 약속이 맞고 사람이 입력한 숫자가 같을 때만 봉인(nonce, ct). 아니면 null */
    fun seal(id: String, commit: String, skA: ByteArray, pkB: String, typed: String, master: ByteArray, nonce: ByteArray = ByteArray(12).also { SecureRandom().nextBytes(it) }): Pair<String, String>? {
        val pkBBytes = try { dec.decode(pkB) } catch (_: IllegalArgumentException) { return null }
        if (pkBBytes.size != 32 || commit(pkBBytes) != commit) return null
        val hash = transcriptHash(id, commit, enc.encodeToString(publicOf(skA)), pkB)
        if (!codeEqual(code(hash), typed)) return null
        return enc.encodeToString(nonce) to enc.encodeToString(aead(true, sealKey(skA, pkBBytes, hash), nonce, hash, master))
    }

    /** 새 휴대폰 — 봉인을 열어 마스터 키(32바이트). 안 열리면 던진다 */
    fun open(id: String, commit: String, skB: ByteArray, pkA: String, nonce: String, ct: String): ByteArray {
        val nonceBytes = dec.decode(nonce); val ctBytes = dec.decode(ct)
        require(nonceBytes.size == 12 && ctBytes.size == 48) { "transfer seal shape" }
        val hash = transcriptHash(id, commit, pkA, enc.encodeToString(publicOf(skB)))
        return aead(false, sealKey(skB, dec.decode(pkA), hash), nonceBytes, hash, ctBytes)
    }
}
