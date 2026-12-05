package com.oneulstart.app

import com.oneulstart.app.vault.VaultKeys
import com.oneulstart.app.vault.VaultTransfer
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.util.Base64

/**
 * 안드로이드 금고 옮기기 암호가 작업 서버 기준 구현(transfer-crypto.ts) · 아이폰(VaultTransfer.swift)과 같은 값을 내는지.
 * 입력 · 기대값은 scripts/fixtures/phone-vault-transfer.json(시험 전용 값, 비밀 아님). 결과는 build/phone-vault-transfer-android.json 에 써서
 * scripts/fixtures/phone-vault-transfer-android.json 으로 옮기면 scripts/phone-vault-transfer.test.ts 가 대조한다.
 */
class VaultTransferTest {
    private val fixture = JSONObject(File("../../../scripts/fixtures/phone-vault-transfer.json").readText())
    private val expect = fixture.getJSONObject("expect")
    private fun b(key: String) = Base64.getDecoder().decode(fixture.getString(key))
    private val id = fixture.getString("id")

    @Test fun sameValuesAsServerAndIphone() {
        val pkA = VaultTransfer.publicOf(b("skA")).let { Base64.getEncoder().encodeToString(it) }
        val pkB = VaultTransfer.publicOf(b("skB")).let { Base64.getEncoder().encodeToString(it) }
        assertEquals(expect.getString("pkA"), pkA)
        assertEquals(expect.getString("pkB"), pkB)
        val commit = VaultTransfer.commit(VaultTransfer.publicOf(b("skB")))
        assertEquals(expect.getString("commit"), commit)
        val code = VaultTransfer.code(VaultTransfer.transcriptHash(id, commit, pkA, pkB))
        assertEquals(expect.getString("code"), code)
        val sealed = VaultTransfer.seal(id, commit, b("skA"), pkB, code, b("master"), b("nonce"))!!
        assertEquals(expect.getString("ct"), sealed.second)
        val opened = VaultTransfer.open(id, commit, b("skB"), pkA, sealed.first, sealed.second)
        assertArrayEquals(b("master"), opened)
        assertEquals(expect.getString("keyId"), VaultKeys(opened).keyId)
        val wrong = if (code == "000000") "000001" else "000000"
        val refused = VaultTransfer.seal(id, commit, b("skA"), pkB, wrong, b("master")) == null
        File("build/phone-vault-transfer-android.json").writeText(JSONObject()
            .put("platform", "android").put("pkA", pkA).put("pkB", pkB).put("commit", commit).put("code", code)
            .put("wrongCodeRefused", refused).put("nonce", sealed.first).put("ct", sealed.second)
            .put("opened", Base64.getEncoder().encodeToString(opened)).toString(2) + "\n")
    }

    @Test fun refusesWrongCodeAndWrongCommit() {
        val pkB = Base64.getEncoder().encodeToString(VaultTransfer.publicOf(b("skB")))
        val commit = expect.getString("commit")
        val code = expect.getString("code")
        assertNull(VaultTransfer.seal(id, commit, b("skA"), pkB, if (code == "123456") "654321" else "123456", b("master")))
        assertNull(VaultTransfer.seal(id, commit, b("skA"), pkB, "12345", b("master")))
        // 약속과 다른 공개키(가운데서 바꿔 끼움)면 숫자가 맞아도 봉인하지 않는다
        val other = Base64.getEncoder().encodeToString(VaultTransfer.publicOf(ByteArray(32) { 9 }))
        assertNull(VaultTransfer.seal(id, commit, b("skA"), other, code, b("master")))
    }

    @Test fun otherTranscriptCannotOpen() {
        val pkA = expect.getString("pkA")
        assertThrows(Exception::class.java) { VaultTransfer.open("11111111-aaaa-4aaa-8aaa-333333333333", expect.getString("commit"), b("skB"), pkA, expect.getString("nonce"), expect.getString("ct")) }
    }
}
