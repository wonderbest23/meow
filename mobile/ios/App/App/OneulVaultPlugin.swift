import UIKit
import Capacitor
import CryptoKit
import LocalAuthentication
import Security

/*
 * 휴대폰 금고 열쇠 — 마스터 키는 이 휴대폰이 만들고 키체인에만 둔다. 서버(lib/agent/vault-phone)는 공개키와 봉인된 것만 받는다.
 * 근거: 명세 03 3-1 ~ 3-4(참고 앱 금고) · 06 3-1 · 3-2 · 4-2(길 C). 정보 문자열은 우리 것(작업 서버 runner-keys.ts 와 같다).
 *   state       이 휴대폰 키체인의 key_id 와 묶인 계정(공개 값만)
 *   prepareKey  키가 없을 때만 새 마스터 키를 메모리에 만들고 공개키 · 증명을 돌려준다 — 웹이 계정에 등록한다(등록이 먼저)
 *   commitKey   등록이 끝난 뒤에만 키체인에 쓴다(동기화 켬 · 처음 잠금 해제 뒤 접근). 두 기기가 동시에 만들면 진 쪽은 쓰지 않는다
 *   grant       작업 서버 도전값을 받아 허락을 만들고 계정 서명키로 서명 → 작업 서버 신원 공개키로 HPKE 봉인. 봉인된 것만 웹에 준다
 *               신원 공개키는 앱 안 허용 목록(RUNNER_SEAL_KEYS)에 있을 때만. 켜기 · 기간 늘리기는 앱이 그린 확인 창 + Face ID
 *   revoke      끄기 — 비밀이 없는 서명된 명령(확인 없이 바로)
 * 마스터 키 · 빌린 열쇠 · 비밀 열쇠는 웹으로 돌려주지 않는다. 우리 사이트에서 온 호출만 받는다.
 *   resetKey    새 열쇠 만들기(명세 06 7-1 · 7-3) — 앱이 그린 경고 창 + Face ID 뒤 메모리에, 계정 replace 등록 뒤 commitKey 가 바꿔 쓴다
 *   transfer*   새 기기로 옮기기(명세 06 7-2 · 03 3-7) — 구현(다른 길): 해시 약속 + X25519 + 6자리 코드(VaultTransfer.swift).
 *               새 휴대폰이 코드를 보여 주고 열쇠를 가진 옛 휴대폰이 입력 · 확인한 뒤에만 봉인한다.
 *               문구 대입: 23 문서 C-8 · 생체 창 제목 '본인 확인'. 창 모양은 운영체제 확인 창(A-8 카드에 가장 가까운 네이티브 부품).
 */

/// 작업 서버 신원 공개키 허용 목록(X25519, base64) — 사장님이 작업 서버 릴리스마다 만든 공개키를 여기에 올린다. 비어 있으면 허락을 보내지 않는다
let RUNNER_SEAL_KEYS: Set<String> = []

enum VaultInfo {
    static let accountSign = "oneulstart.vault.v1.account-sign"
    static let log = "oneulstart.vault.v1.log"
    static let lendRunner = "oneulstart.vault.v1.lend-runner"
    static let ledger = "oneulstart.vault.v1.ledger"
    static let record = "oneulstart.vault.v1.record"
    static let grantHpke = "oneulstart.vault.v1.grant"
    static let proofPrefix = "oneulstart.vault.v1.account-proof\n"
    static let grantPrefix = "oneulstart.vault.v1.grant\n"
    static let revokePrefix = "oneulstart.vault.v1.revoke\n"
}

struct VaultKeys {
    let sign: Curve25519.Signing.PrivateKey
    let logPk: Data
    let lendKey: SymmetricKey
    let keyId: String

    init(master: SymmetricKey) throws {
        func derive(_ info: String) -> SymmetricKey { HKDF<SHA256>.deriveKey(inputKeyMaterial: master, salt: Data(), info: Data(info.utf8), outputByteCount: 32) }
        sign = try Curve25519.Signing.PrivateKey(rawRepresentation: derive(VaultInfo.accountSign).withUnsafeBytes { Data($0) })
        logPk = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: derive(VaultInfo.log).withUnsafeBytes { Data($0) }).publicKey.rawRepresentation
        lendKey = derive(VaultInfo.lendRunner)
        keyId = SHA256.hash(data: sign.publicKey.rawRepresentation).prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}

enum VaultKeychain {
    static let service = "com.oneulstart.app.vault.master-key"

    static func read(user: String) -> SymmetricKey? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: user,
                                    kSecAttrSynchronizable as String: kSecAttrSynchronizableAny, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, data.count == 32 else { return nil }
        return SymmetricKey(data: data)
    }

    /// 아무 계정이든 이 휴대폰에 있는 열쇠의 계정 — 로그인 계정과 다르면 account_mismatch(남의 열쇠를 지우지 않는다)
    static func anyUser() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecAttrSynchronizable as String: kSecAttrSynchronizableAny, kSecReturnAttributes as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let attrs = out as? [String: Any] else { return nil }
        return attrs[kSecAttrAccount as String] as? String
    }

    /// 새 열쇠 만들기 · 옮겨 받기 전에 그 계정의 예전 항목을 지운다(SecItemAdd 는 덮어쓰지 않는다)
    static func delete(user: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: user,
                                    kSecAttrSynchronizable as String: kSecAttrSynchronizableAny]
        SecItemDelete(query as CFDictionary)
    }

    static func write(user: String, master: SymmetricKey) -> Bool {
        let data = master.withUnsafeBytes { Data($0) }
        let add: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: user,
                                  kSecAttrSynchronizable as String: true, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock, kSecValueData as String: data]
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }
}

public class OneulVaultPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OneulVaultPlugin"
    public let jsName = "OneulVault"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepareKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "commitKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "grant", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "revoke", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transferStart", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transferCode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transferAccept", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transferApprove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transferSeal", returnType: CAPPluginReturnPromise),
    ]
    /// 등록을 기다리는 새 마스터 키(메모리에만) — 계정 등록이 성공해야 키체인에 쓴다
    private var pendingMaster: (user: String, key: SymmetricKey, keyId: String, replace: Bool)?
    /// 새 휴대폰 쪽 옮기기(메모리에만) — 임시 X25519 비밀키 · 받은 옛 휴대폰 공개키
    private var receiving: (user: String, sk: Curve25519.KeyAgreement.PrivateKey, id: String?, commit: String?, pkA: String?)?
    /// 옛 휴대폰 쪽 옮기기(메모리에만) — 승인한 옮기기 번호 · 임시 비밀키. 숫자 입력은 한 번만(틀리면 지운다)
    private var sending: (user: String, id: String, sk: Curve25519.KeyAgreement.PrivateKey)?
    private static let daysKey = "oneul.vault.days"
    private static let offKey = "oneul.vault.off"

    private func trusted(_ call: CAPPluginCall) -> Bool {
        if OneulLinks.isTrustedCaller(bridge?.webView?.url) { return true }
        call.reject("not_allowed")
        return false
    }
    private static func user(_ call: CAPPluginCall) -> String? {
        guard let user = call.getString("userId"), user.range(of: "^[0-9a-f-]{36}$", options: .regularExpression) != nil else { return nil }
        return user
    }

    @objc func state(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call) else { call.reject("bad_request"); return }
        let deviceUser = VaultKeychain.anyUser()
        let keyId = VaultKeychain.read(user: user).flatMap { try? VaultKeys(master: $0).keyId }
        call.resolve(["deviceKeyId": keyId as Any, "deviceUser": deviceUser as Any, "hpke": Self.hpkeAvailable(), "pinnedRunners": RUNNER_SEAL_KEYS.count])
    }

    @objc func prepareKey(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call) else { call.reject("bad_request"); return }
        // 만들기는 이 휴대폰에 열쇠가 없을 때만(계정 쪽 absent 확인은 웹이 GET 상태로 먼저 — 등록이 409 면 쓰지 않는다)
        guard VaultKeychain.anyUser() == nil else { call.reject("key_present"); return }
        do {
            let master = SymmetricKey(size: .bits256)
            let keys = try VaultKeys(master: master)
            let proof = try keys.sign.signature(for: Data((VaultInfo.proofPrefix + user).utf8))
            pendingMaster = (user, master, keys.keyId, false)
            call.resolve(["keyId": keys.keyId, "signPk": keys.sign.publicKey.rawRepresentation.base64EncodedString(), "logPk": keys.logPk.base64EncodedString(), "proof": proof.base64EncodedString()])
        } catch { call.reject("key_failed") }
    }

    @objc func commitKey(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let pending = pendingMaster, pending.user == user, pending.keyId == call.getString("keyId") else { call.reject("nothing_pending"); return }
        pendingMaster = nil
        if pending.replace {
            VaultKeychain.delete(user: user)
            // 새 열쇠 — 예전 허락은 서버가 껐다. 다음 허락은 확인 창 + Face ID 를 다시 거친다
            UserDefaults.standard.set(true, forKey: Self.offKey)
        }
        VaultKeychain.write(user: user, master: pending.key) ? call.resolve(["keyId": pending.keyId]) : call.reject("keychain_failed")
    }

    /// 새 열쇠 만들기(명세 06 7-1 · 7-3) — 앱이 그린 경고 창 + Face ID 뒤에 새 마스터 키를 메모리에. 웹이 계정에 replace 로 등록한 뒤 commitKey 가 바꿔 쓴다
    @objc func resetKey(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call) else { call.reject("bad_request"); return }
        if let other = VaultKeychain.anyUser(), other != user { call.reject("account_mismatch"); return }
        DispatchQueue.main.async {
            self.ask(title: "새 열쇠 만들기", message: "새 열쇠를 만들면 저장된 연결을 다시 하셔야 해요. 오늘창업도 되살릴 수 없어요.", yes: "새 열쇠 만들기", reason: "본인 확인") { ok in
                guard ok else { call.reject("cancelled"); return }
                do {
                    let master = SymmetricKey(size: .bits256)
                    let keys = try VaultKeys(master: master)
                    let proof = try keys.sign.signature(for: Data((VaultInfo.proofPrefix + user).utf8))
                    self.pendingMaster = (user, master, keys.keyId, true)
                    call.resolve(["keyId": keys.keyId, "signPk": keys.sign.publicKey.rawRepresentation.base64EncodedString(), "logPk": keys.logPk.base64EncodedString(), "proof": proof.base64EncodedString(), "replace": true])
                } catch { call.reject("key_failed") }
            }
        }
    }

    /* 새 기기로 옮기기(명세 06 7-2) — 차례는 lib/agent/vault-phone/transfer.ts, 암호는 VaultTransfer.swift */

    /// 새 휴대폰 1 — 이 휴대폰에 열쇠가 없을 때만 임시 키를 만들고 약속(공개키 해시)만 돌려준다
    @objc func transferStart(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call) else { call.reject("bad_request"); return }
        guard VaultKeychain.read(user: user) == nil else { call.reject("key_present"); return }
        if let other = VaultKeychain.anyUser(), other != user { call.reject("account_mismatch"); return }
        let sk = Curve25519.KeyAgreement.PrivateKey()
        receiving = (user, sk, nil, nil, nil)
        call.resolve(["commit": VaultTransfer.commit(sk.publicKey.rawRepresentation)])
    }

    /// 새 휴대폰 2 — 옛 휴대폰 공개키를 받은 뒤에야 내 공개키를 열고, 화면에 보여 줄 6자리 숫자를 계산한다
    @objc func transferCode(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let id = call.getString("id"), let commit = call.getString("commit"), let pkA = call.getString("pkA"),
              let pending = receiving, pending.user == user, VaultTransfer.commit(pending.sk.publicKey.rawRepresentation) == commit,
              Data(base64Encoded: pkA)?.count == 32 else { call.reject("nothing_pending"); return }
        let pkB = pending.sk.publicKey.rawRepresentation.base64EncodedString()
        receiving = (user, pending.sk, id, commit, pkA)
        call.resolve(["pkB": pkB, "code": VaultTransfer.code(VaultTransfer.transcriptHash(id: id, commit: commit, pkA: pkA, pkB: pkB))])
    }

    /// 새 휴대폰 3 — 봉인을 열어, 열쇠의 key_id 가 계정에 등록된 key_id 와 같을 때만 키체인에 쓴다
    @objc func transferAccept(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let nonce = call.getString("nonce"), let ct = call.getString("ct"), let accountKeyId = call.getString("accountKeyId"),
              let pending = receiving, pending.user == user, let id = pending.id, let commit = pending.commit, let pkA = pending.pkA else { call.reject("nothing_pending"); return }
        receiving = nil
        guard let master = try? VaultTransfer.open(id: id, commit: commit, skB: pending.sk, pkA: pkA, nonce: nonce, ct: ct), let keys = try? VaultKeys(master: SymmetricKey(data: master)) else { call.reject("open_failed"); return }
        guard keys.keyId == accountKeyId else { call.reject("key_mismatch"); return }
        VaultKeychain.delete(user: user)
        UserDefaults.standard.set(true, forKey: Self.offKey)
        VaultKeychain.write(user: user, master: SymmetricKey(data: master)) ? call.resolve(["keyId": keys.keyId]) : call.reject("keychain_failed")
    }

    /// 옛 휴대폰 1 — 앱이 그린 확인 창 + Face ID. 승인하면 임시 공개키를 돌려준다
    @objc func transferApprove(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let id = call.getString("id"), id.range(of: "^[0-9a-f-]{36}$", options: .regularExpression) != nil else { call.reject("bad_request"); return }
        guard VaultKeychain.read(user: user) != nil else { call.reject("key_absent"); return }
        DispatchQueue.main.async {
            self.ask(title: "새 기기를 승인할까요?", message: "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요.", yes: "승인", reason: "본인 확인") { ok in
                guard ok else { call.reject("declined"); return }
                let sk = Curve25519.KeyAgreement.PrivateKey()
                self.sending = (user, id, sk)
                call.resolve(["pkA": sk.publicKey.rawRepresentation.base64EncodedString()])
            }
        }
    }

    /// 옛 휴대폰 2 — 새 휴대폰 화면의 6자리 숫자를 앱이 그린 창에 입력받아, 같을 때만 봉인을 만든다(한 번만 — 틀리면 처음부터)
    @objc func transferSeal(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let id = call.getString("id"), let commit = call.getString("commit"), let pkB = call.getString("pkB"),
              let pending = sending, pending.user == user, pending.id == id else { call.reject("nothing_pending"); return }
        guard let master = VaultKeychain.read(user: user) else { call.reject("key_absent"); return }
        DispatchQueue.main.async {
            let alert = UIAlertController(title: "6자리 코드", message: "다른 기기에 표시된 코드를 입력하세요.\n이 코드는 누구에게도 알리지 마세요. 오늘창업은 이 코드를 묻지 않아요.", preferredStyle: .alert)
            alert.addTextField { field in field.keyboardType = .numberPad; field.textContentType = .oneTimeCode; field.placeholder = "6자리 코드" }
            alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in self.sending = nil; call.reject("cancelled") })
            alert.addAction(UIAlertAction(title: "보내기", style: .default) { _ in
                self.sending = nil
                let typed = (alert.textFields?.first?.text ?? "").filter(\.isNumber)
                let sealed = try? VaultTransfer.seal(id: id, commit: commit, skA: pending.sk, pkB: pkB, typed: typed, master: master.withUnsafeBytes { Data($0) })
                guard let result = sealed ?? nil else { call.reject("wrong_code"); return }
                call.resolve(["sealed": ["nonce": result.nonce, "ct": result.ct]])
            })
            self.bridge?.viewController?.present(alert, animated: true)
        }
    }

    /// 앱이 그린 확인 창 → Face ID(또는 기기 암호)
    private func ask(title: String, message: String, yes: String, reason: String, done: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in done(false) })
        alert.addAction(UIAlertAction(title: yes, style: .default) { _ in
            LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in DispatchQueue.main.async { done(ok) } }
        })
        bridge?.viewController?.present(alert, animated: true)
    }

    static func hpkeAvailable() -> Bool {
        if #available(iOS 17.0, *) { return true }
        return false
    }

    @objc func grant(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call), let challenge = call.getObject("challenge"),
              let node = challenge["node"] as? String, let nonce = challenge["challenge"] as? String,
              let issued = (challenge["issuedAtMs"] as? NSNumber)?.int64Value, let sealPk = challenge["sealPk"] as? String else { call.reject("bad_request"); return }
        // 허락을 보낼 곳은 앱 안 허용 목록에서만 — 웹이 넘긴 공개키를 그대로 믿지 않는다(06 3-2)
        guard RUNNER_SEAL_KEYS.contains(sealPk) else { call.reject("runner_not_pinned"); return }
        guard let master = VaultKeychain.read(user: user), let keys = try? VaultKeys(master: master) else { call.reject("key_absent"); return }
        let raw = call.getInt("days") ?? 30
        let days = (1...30).contains(raw) ? raw : 30
        let current = UserDefaults.standard.integer(forKey: Self.daysKey)
        let wasOff = UserDefaults.standard.bool(forKey: Self.offKey)
        // 갱신(같거나 짧은 기간, 켜져 있음)은 묻지 않는다 · 켜기 · 기간 늘리기는 확인 창 + Face ID
        let needsConfirm = current == 0 || wasOff || days > current
        let seal = {
            guard #available(iOS 17.0, *) else { call.reject("hpke_unavailable"); return }
            do {
                let grant: [String: Any] = [
                    "v": 1, "type": "grant", "user_id": user, "node": node, "challenge": nonce,
                    "sign_pk": keys.sign.publicKey.rawRepresentation.base64EncodedString(), "log_pk": keys.logPk.base64EncodedString(), "custody": "runner",
                    "user_key": keys.lendKey.withUnsafeBytes { Data($0) }.base64EncodedString(), "not_after_ms": issued + Int64(days) * 86_400_000, "policy": [String: Any](),
                ]
                let grantText = String(decoding: try JSONSerialization.data(withJSONObject: grant), as: UTF8.self)
                let sig = try keys.sign.signature(for: Data((VaultInfo.grantPrefix + grantText).utf8))
                let envelope = try JSONSerialization.data(withJSONObject: ["grant": grantText, "sig": sig.base64EncodedString()])
                guard let pkData = Data(base64Encoded: sealPk) else { call.reject("bad_runner_key"); return }
                var sender = try HPKE.Sender(recipientKey: try Curve25519.KeyAgreement.PublicKey(rawRepresentation: pkData), ciphersuite: .Curve25519_SHA256_ChachaPoly, info: Data(VaultInfo.grantHpke.utf8))
                let ct = try sender.seal(envelope, authenticating: Data(node.utf8))
                UserDefaults.standard.set(days, forKey: Self.daysKey)
                UserDefaults.standard.set(false, forKey: Self.offKey)
                call.resolve(["sealed": ["enc": sender.encapsulatedKey.base64EncodedString(), "ct": ct.base64EncodedString()], "days": days])
            } catch { call.reject("grant_failed") }
        }
        guard needsConfirm else { seal(); return }
        DispatchQueue.main.async { self.confirm(days: days) { ok in ok ? seal() : call.reject("cancelled") } }
    }

    @objc func revoke(_ call: CAPPluginCall) {
        guard trusted(call), let user = Self.user(call) else { call.reject("bad_request"); return }
        guard let master = VaultKeychain.read(user: user), let keys = try? VaultKeys(master: master) else { call.reject("key_absent"); return }
        do {
            let body: [String: Any] = ["v": 1, "type": "revoke", "user_id": user, "at_ms": Int64(Date().timeIntervalSince1970 * 1000)]
            let text = String(decoding: try JSONSerialization.data(withJSONObject: body), as: UTF8.self)
            let sig = try keys.sign.signature(for: Data((VaultInfo.revokePrefix + text).utf8))
            UserDefaults.standard.set(true, forKey: Self.offKey)
            call.resolve(["revoke": text, "sig": sig.base64EncodedString()])
        } catch { call.reject("revoke_failed") }
    }

    /// 앱이 직접 그리는 확인 창 → Face ID(또는 기기 암호). 웹이 그린 단추로는 켜지지 않는다
    private func confirm(days: Int, done: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "휴대폰 금고 허락", message: "오늘창업 작업 서버가 \(days)일 동안 금고 열쇠를 빌려 써요. 앱을 열 때마다 기간이 다시 시작되고, 언제든 끌 수 있어요.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in done(false) })
        alert.addAction(UIAlertAction(title: "허락", style: .default) { _ in
            let context = LAContext()
            context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "휴대폰 금고 허락을 확인해요") { ok, _ in DispatchQueue.main.async { done(ok) } }
        })
        bridge?.viewController?.present(alert, animated: true)
    }
}
