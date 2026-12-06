import Foundation
import ImageIO
import UIKit

/// 다른 앱에서 공유 받기 — 공유 확장(OneulShare)이 받은 것을 앱 묶음 폴더(App Group)에 잠깐 두고, 앱의 대화 화면(로그인 뒤에만 그려짐)이 꺼낸다(OneulDevice.takeShared).
/// 보내지 않는다 — 네트워크 없음, 입력칸에 넣는 것까지(보내는 것은 손님).
/// 규칙 · 숫자는 lib/talk/share-in.ts SHARE_IN 한 곳 — 여기 숫자는 따라 적고 scripts/share-in.test.ts 가 같은지 본다.
///   사진   원본 20MB 까지 읽어 긴 변 1568px JPEG(0.85)로 줄여 둔다(heic · 사진 방향 반영). 못 풀면 이름 · 크기만
///   파일   하나 5MB 까지 그대로, 넘으면 이름 · 크기만 · 모두 6MB 를 넘는 것부터는 over 표시 · 20개까지, 넘는 수는 more
///   두는 시간  한 시간 — 지난 것은 꺼낼 때 · 앱이 앞으로 올 때 지운다. 새로 받으면 앞의 것을 바꿔 둔다
/// 이 파일은 앱과 확장이 함께 쓴다 — 확장에서 못 쓰는 앱 전용 기능(UIApplication.shared 등)은 쓰지 않는다
enum OneulShareIn {
    static let group = "group.com.oneulstart.app"
    static let holdMs: Double = 3600000
    static let imageRawBytes = 20971520
    static let fileBytes = 5242880
    static let totalBytes = 6291456
    static let count = 20
    static let imageEdge: CGFloat = 1568
    // 글은 입력칸 상한(2000자)보다 넉넉히 둔다 — 자르기와 '글이 길어…' 한 줄은 웹(planSharedIn)이 한 곳에서 한다
    static let textChars = 20000

    struct Item {
        let name: String
        let mediaType: String
        let size: Int
        let data: Data?
    }

    static var folder: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("share-in", isDirectory: true) }
    private static var manifest: URL? { folder?.appendingPathComponent("share-in.json") }

    /// 확장이 부른다 — 받은 글 · 파일을 둔다(앞의 것은 바꿔 둠). 둔 것이 없으면 false
    @discardableResult
    static func save(texts: [String], items: [Item], more: Int) -> Bool {
        guard let folder, let manifest else { return false }
        let kept = texts.map { String($0.prefix(textChars)) }.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.prefix(count)
        if kept.isEmpty && items.isEmpty && more == 0 { return false }
        try? FileManager.default.removeItem(at: folder)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var files: [[String: Any]] = []
        var total = 0
        for (index, item) in items.prefix(count).enumerated() {
            var entry: [String: Any] = ["name": item.name, "mediaType": item.mediaType, "size": item.size]
            if let data = item.data {
                entry["size"] = data.count
                if total + data.count > totalBytes { entry["over"] = true }
                else if (try? data.write(to: folder.appendingPathComponent("f\(index)"))) != nil { entry["file"] = "f\(index)"; total += data.count }
            }
            files.append(entry)
        }
        let body: [String: Any] = ["at": Date().timeIntervalSince1970 * 1000, "texts": Array(kept), "files": files, "more": more]
        guard let json = try? JSONSerialization.data(withJSONObject: body) else { return false }
        // 한 번에 놓는다(.atomic) — 앱이 쓰는 도중에 꺼내 반쪽을 읽는 일이 없게
        return (try? json.write(to: manifest, options: .atomic)) != nil
    }

    /// 앱이 부른다 — 한 시간 안이면 받은 것(파일은 base64 로 실어), 아니면 nil. 어느 쪽이든 지운다
    static func take() -> [String: Any]? {
        guard let folder, let manifest, let raw = try? Data(contentsOf: manifest) else { return nil }
        defer { try? FileManager.default.removeItem(at: folder) }
        guard var body = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any],
              let at = body["at"] as? Double, Date().timeIntervalSince1970 * 1000 - at <= holdMs else { return nil }
        body["files"] = (body["files"] as? [[String: Any]] ?? []).map { entry -> [String: Any] in
            var out = entry
            if let name = entry["file"] as? String, let data = try? Data(contentsOf: folder.appendingPathComponent(name)) { out["data"] = data.base64EncodedString() }
            out.removeValue(forKey: "file")
            return out
        }
        return body
    }

    /// 앱이 앞으로 왔을 때(SceneDelegate) — 둔 것이 있으면 기기 부품에 알린다(대화 화면이면 신호, 아니면 대화 화면을 연다). 한 시간 지난 것은 지운다
    static func arrivedIfPending() {
        guard let folder, let manifest, FileManager.default.fileExists(atPath: manifest.path) else { return }
        if let date = (try? FileManager.default.attributesOfItem(atPath: manifest.path))?[.modificationDate] as? Date, Date().timeIntervalSince(date) * 1000 > holdMs {
            try? FileManager.default.removeItem(at: folder)
            return
        }
        NotificationCenter.default.post(name: .oneulShareIn, object: nil)
    }

    /// 사진 파일 · 바이트 → 긴 변 1568px JPEG. 원본을 통째로 풀지 않는다(확장의 메모리 한도) — ImageIO 축소판, 사진 방향 반영
    static func shrink(source: CGImageSource) -> Data? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: imageEdge,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return jpeg(UIImage(cgImage: image))
    }

    /// 이미 풀린 사진(UIImage) → 긴 변 1568px JPEG
    static func shrink(image: UIImage) -> Data? {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return nil }
        let scale = min(1, imageEdge / max(size.width, size.height))
        return jpeg(image, size: CGSize(width: max(1, (size.width * scale).rounded()), height: max(1, (size.height * scale).rounded())))
    }

    /// 투명한 곳은 흰 바탕으로 깔고 JPEG(0.85) — 웹 첨부와 같은 값
    private static func jpeg(_ image: UIImage, size: CGSize? = nil) -> Data? {
        let target = size ?? image.size
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = true
        let drawn = UIGraphicsImageRenderer(size: target, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: target))
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        return drawn.jpegData(compressionQuality: 0.85)
    }
}

extension Notification.Name {
    static let oneulShareIn = Notification.Name("oneulShareIn")
}
