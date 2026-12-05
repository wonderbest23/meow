import CryptoKit
import Foundation

/// 새 휴대폰으로 금고 열쇠 옮기기 — 암호 계산(CryptoKit · Foundation 만, 화면 없음).
/// 작업 서버 기준 구현 lib/agent/vault-phone/transfer-crypto.ts · 안드로이드 VaultTransfer.kt 와 같은 값을 낸다
/// (scripts/phone-vault-transfer.test.ts 가 macOS swift 로 이 파일을 돌려 scripts/fixtures/phone-vault-transfer-ios.json 과 대조).
/// 구현(다른 길): CryptoKit 에 PAKE 가 없어 해시 약속 + X25519 + 6자리 확인 숫자. 대입: ZRTP · Bluetooth 숫자 비교와 같은 짜임.
///   commit = SHA256(pkB) · 기록 해시 = SHA256(접두 \n 번호 \n commit \n pkA \n pkB) · 숫자 = 앞 4바이트 % 1,000,000
///   봉인 = ChaCha20-Poly1305(HKDF-SHA256(X25519, salt = 기록 해시, info = SEAL_INFO), aad = 기록 해시)
enum VaultTransfer {
    static let prefix = "oneulstart.vault.v1.transfer"
    static let sealInfo = "oneulstart.vault.v1.transfer-seal"

    static func commit(_ pkB: Data) -> String { Data(SHA256.hash(data: pkB)).base64EncodedString() }

    static func transcriptHash(id: String, commit: String, pkA: String, pkB: String) -> Data {
        Data(SHA256.hash(data: Data([prefix, id, commit, pkA, pkB].joined(separator: "\n").utf8)))
    }

    static func code(_ hash: Data) -> String {
        let b = [UInt8](hash.prefix(4))
        let value = (UInt32(b[0]) << 24) | (UInt32(b[1]) << 16) | (UInt32(b[2]) << 8) | UInt32(b[3])
        return String(format: "%06u", value % 1_000_000)
    }

    /// 6자리 숫자 비교 — 걸리는 시간이 같게(앞자리부터 끊지 않는다)
    static func codeEqual(_ a: String, _ b: String) -> Bool {
        let x = Array(a.utf8), y = Array(b.utf8)
        guard x.count == 6, y.count == 6, x.allSatisfy({ $0 >= 48 && $0 <= 57 }), y.allSatisfy({ $0 >= 48 && $0 <= 57 }) else { return false }
        var diff: UInt8 = 0
        for i in 0..<6 { diff |= x[i] ^ y[i] }
        return diff == 0
    }

    static func sealKey(_ sk: Curve25519.KeyAgreement.PrivateKey, peer: Data, hash: Data) throws -> SymmetricKey {
        let shared = try sk.sharedSecretFromKeyAgreement(with: try Curve25519.KeyAgreement.PublicKey(rawRepresentation: peer))
        return shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: hash, sharedInfo: Data(sealInfo.utf8), outputByteCount: 32)
    }

    /// 옛 휴대폰 — 약속이 맞고, 사람이 입력한 숫자가 이 휴대폰의 숫자와 같을 때만 봉인. 아니면 nil(아무것도 내보내지 않는다)
    static func seal(id: String, commit: String, skA: Curve25519.KeyAgreement.PrivateKey, pkB: String, typed: String, master: Data, nonce: ChaChaPoly.Nonce = ChaChaPoly.Nonce()) throws -> (nonce: String, ct: String)? {
        guard let pkBData = Data(base64Encoded: pkB), pkBData.count == 32, Self.commit(pkBData) == commit else { return nil }
        let hash = transcriptHash(id: id, commit: commit, pkA: skA.publicKey.rawRepresentation.base64EncodedString(), pkB: pkB)
        guard codeEqual(code(hash), typed) else { return nil }
        let box = try ChaChaPoly.seal(master, using: try sealKey(skA, peer: pkBData, hash: hash), nonce: nonce, authenticating: hash)
        return (Data(box.nonce).base64EncodedString(), (box.ciphertext + box.tag).base64EncodedString())
    }

    /// 새 휴대폰 — 봉인을 열어 마스터 키(32바이트)
    static func open(id: String, commit: String, skB: Curve25519.KeyAgreement.PrivateKey, pkA: String, nonce: String, ct: String) throws -> Data {
        guard let pkAData = Data(base64Encoded: pkA), let nonceData = Data(base64Encoded: nonce), let ctData = Data(base64Encoded: ct), nonceData.count == 12, ctData.count == 48 else { throw CryptoKitError.incorrectParameterSize }
        let hash = transcriptHash(id: id, commit: commit, pkA: pkA, pkB: skB.publicKey.rawRepresentation.base64EncodedString())
        let box = try ChaChaPoly.SealedBox(nonce: try ChaChaPoly.Nonce(data: nonceData), ciphertext: ctData.prefix(32), tag: ctData.suffix(16))
        return try ChaChaPoly.open(box, using: try sealKey(skB, peer: pkAData, hash: hash), authenticating: hash)
    }
}
