import UIKit
import UniformTypeIdentifiers

/// "Kuteos" in the share menu: keeps the shared link or text for the app, says so, and closes.
/// Nothing is sent from here: the next time Kuteos opens, it is in the dump box to check and send.
class ShareViewController: UIViewController {
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
        let card = UIView()
        card.backgroundColor = .systemBackground
        card.layer.cornerRadius = 16
        card.translatesAutoresizingMaskIntoConstraints = false
        label.text = "Saving to Kuteos…"
        label.numberOfLines = 0
        label.textAlignment = .center
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        label.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(label)
        view.addSubview(card)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            card.widthAnchor.constraint(lessThanOrEqualToConstant: 320),
            card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            label.topAnchor.constraint(equalTo: card.topAnchor, constant: 24),
            label.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -24),
            label.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 24),
            label.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -24),
        ])
        Task { await save() }
    }

    private func save() async {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        var title = items.first?.attributedTitle?.string
        var texts: [String] = []
        var url: String?
        if let content = items.first?.attributedContentText?.string { texts.append(content) }
        for provider in items.flatMap({ $0.attachments ?? [] }) {
            if url == nil, provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let found = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
               !found.isFileURL {
                url = found.absoluteString
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let found = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                texts.append(found)
            }
        }
        // Some apps send only text with the link inside it; the web app finds it there.
        var seen = Set<String>()
        let text = texts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && $0 != url && seen.insert($0).inserted }
            .joined(separator: "\n")
        if title == text { title = nil }
        let nothing = url == nil && text.isEmpty
        let saved = !nothing && SharedQueue.add(title: title, text: text, url: url)
        await MainActor.run {
            label.text = saved
                ? "Saved. It will be in the dump box when you open Kuteos."
                : nothing ? "There was nothing Kuteos could keep." : "Kuteos couldn't save this. Open Kuteos and paste it instead."
        }
        try? await Task.sleep(nanoseconds: 1_300_000_000)
        await MainActor.run { extensionContext?.completeRequest(returningItems: nil) }
    }
}
