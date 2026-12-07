// 아이폰 금고 옮기기 암호가 작업 서버 기준 구현과 같은 값을 내는지 — macOS 에서:
//   swiftc mobile/ios/App/App/VaultTransfer.swift scripts/vault-transfer-ios/main.swift -o <임시>/vt && <임시>/vt scripts/fixtures/phone-vault-transfer.json > scripts/fixtures/phone-vault-transfer-ios.json
// 입력은 시험 전용 값(비밀 아님). 결과 파일을 scripts/phone-vault-transfer.test.ts 가 대조한다.
import CryptoKit
import Foundation

let input = try JSONSerialization.jsonObject(with: try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
func bytes(_ key: String) -> Data { Data(base64Encoded: input[key] as! String)! }
let id = input["id"] as! String
let skA = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: bytes("skA"))
let skB = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: bytes("skB"))
let pkA = skA.publicKey.rawRepresentation.base64EncodedString(), pkB = skB.publicKey.rawRepresentation.base64EncodedString()
let commit = VaultTransfer.commit(skB.publicKey.rawRepresentation)
let code = VaultTransfer.code(VaultTransfer.transcriptHash(id: id, commit: commit, pkA: pkA, pkB: pkB))
let wrong = code == "000000" ? "000001" : "000000"
let refused = try VaultTransfer.seal(id: id, commit: commit, skA: skA, pkB: pkB, typed: wrong, master: bytes("master")) == nil
let sealed = try VaultTransfer.seal(id: id, commit: commit, skA: skA, pkB: pkB, typed: code, master: bytes("master"), nonce: try ChaChaPoly.Nonce(data: bytes("nonce")))!
let opened = try VaultTransfer.open(id: id, commit: commit, skB: skB, pkA: pkA, nonce: sealed.nonce, ct: sealed.ct)
let out: [String: Any] = ["platform": "ios", "pkA": pkA, "pkB": pkB, "commit": commit, "code": code, "wrongCodeRefused": refused, "nonce": sealed.nonce, "ct": sealed.ct, "opened": opened.base64EncodedString()]
print(String(decoding: try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys, .prettyPrinted]), as: UTF8.self))
