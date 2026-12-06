import ImageIO
import UIKit
import UniformTypeIdentifiers

/// 공유 확장 — 사진 앱 · 브라우저 · 파일 앱의 '공유' → 오늘창업. 받은 것을 앱 묶음 폴더에 두기만 하고(OneulShareIn.save) 공유 창을 닫는다.
/// 앱을 열면 대화 화면이 입력칸으로 꺼낸다(보내지 않음 — 보내는 것은 손님). 확장은 앱을 바로 열 수 없어(애플 규칙) 짧은 한 줄을 보인 뒤 닫는다.
/// 받는 것: 글 · 링크(하나) · 사진 · 파일(각 20개까지 — Info.plist). 동영상은 받지 않는다(우리 AI 가 읽지 못함 — lib/talk/attach.ts)
/// 규칙 · 숫자: lib/talk/share-in.ts · App/OneulShareIn.swift(앱과 함께 쓰는 파일)
final class ShareViewController: UIViewController {
    private let note = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
        let card = UIView()
        card.backgroundColor = .systemBackground
        card.layer.cornerRadius = 16
        card.translatesAutoresizingMaskIntoConstraints = false
        note.text = "오늘창업에 넣는 중이에요"
        note.font = .preferredFont(forTextStyle: .body)
        note.adjustsFontForContentSizeCategory = true
        note.numberOfLines = 0
        note.textAlignment = .center
        note.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(note)
        view.addSubview(card)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 32),
            note.topAnchor.constraint(equalTo: card.topAnchor, constant: 20),
            note.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -20),
            note.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 20),
            note.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -20),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { @MainActor in
            let saved = await collect()
            note.text = saved ? "받았어요. 오늘창업을 열면 대화 입력칸에 있어요." : "넣을 수 있는 것이 없어요."
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
        }
    }

    /// 받은 것을 모두 읽어 묶음 폴더에 둔다
    private func collect() async -> Bool {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        var texts: [String] = []
        var items: [OneulShareIn.Item] = []
        var more = 0
        for provider in providers {
            if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                if items.count >= OneulShareIn.count { more += 1; continue }
                items.append(await image(provider, index: items.count))
            } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL { texts.append(url.absoluteString) }
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                texts.append(text)
            } else if let type = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .data) == true }) {
                if items.count >= OneulShareIn.count { more += 1; continue }
                items.append(await file(provider, type: type, index: items.count))
            }
        }
        return OneulShareIn.save(texts: texts, items: items, more: more)
    }

    /// 사진 — 파일 주소 · 바이트 · 풀린 사진 어느 것으로 와도 긴 변 1568px JPEG 로. 원본이 20MB 를 넘으면 이름 · 크기만
    private func image(_ provider: NSItemProvider, index: Int) async -> OneulShareIn.Item {
        let loaded = try? await provider.loadItem(forTypeIdentifier: UTType.image.identifier)
        var name = provider.suggestedName ?? "photo-\(index + 1)"
        var raw = 0
        var data: Data?
        if let url = loaded as? URL {
            name = url.lastPathComponent
            raw = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            if raw <= OneulShareIn.imageRawBytes, let source = CGImageSourceCreateWithURL(url as CFURL, nil) { data = OneulShareIn.shrink(source: source) }
        } else if let bytes = loaded as? Data {
            raw = bytes.count
            if raw <= OneulShareIn.imageRawBytes, let source = CGImageSourceCreateWithData(bytes as CFData, nil) { data = OneulShareIn.shrink(source: source) }
        } else if let picture = loaded as? UIImage {
            data = OneulShareIn.shrink(image: picture)
            raw = data?.count ?? 0
        }
        let base = (name as NSString).deletingPathExtension
        return data != nil
            ? OneulShareIn.Item(name: "\(base.isEmpty ? "photo" : base).jpg", mediaType: "image/jpeg", size: data!.count, data: data)
            : OneulShareIn.Item(name: name, mediaType: "image/jpeg", size: raw, data: nil)
    }

    /// 파일 — 5MB 까지 그대로, 넘으면 이름 · 크기만. 형식은 파일 형식 이름에서(웹이 받는 형식인지 본다)
    private func file(_ provider: NSItemProvider, type: String, index: Int) async -> OneulShareIn.Item {
        let mediaType = UTType(type)?.preferredMIMEType ?? ""
        return await withCheckedContinuation { done in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                guard let url else { done.resume(returning: OneulShareIn.Item(name: provider.suggestedName ?? "file-\(index + 1)", mediaType: mediaType, size: 0, data: nil)); return }
                let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                let data = size <= OneulShareIn.fileBytes ? try? Data(contentsOf: url) : nil
                done.resume(returning: OneulShareIn.Item(name: url.lastPathComponent, mediaType: mediaType, size: size, data: data))
            }
        }
    }
}
