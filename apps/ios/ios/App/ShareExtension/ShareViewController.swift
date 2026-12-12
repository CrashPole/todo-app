import UIKit
import UniformTypeIdentifiers

/// "Kuteos" in the share menu: keeps the shared link or text for the app, says so, and closes.
/// Nothing is sent from here: the next time Kuteos opens, it saves it and files it in Read.
class ShareViewController: UIViewController {
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        // Obsidian & Alabaster palette matching the app's light and dark themes.
        let surface = UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: 0x13 / 255.0, green: 0x13 / 255.0, blue: 0x16 / 255.0, alpha: 1)
            : UIColor(red: 0xFF / 255.0, green: 0xFF / 255.0, blue: 0xFF / 255.0, alpha: 1)
        }
        let ink = UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: 0xF5 / 255.0, green: 0xF5 / 255.0, blue: 0xF7 / 255.0, alpha: 1)
            : UIColor(red: 0x10 / 255.0, green: 0x10 / 255.0, blue: 0x12 / 255.0, alpha: 1)
        }
        let accent = UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: 0x8E / 255.0, green: 0x8E / 255.0, blue: 0x96 / 255.0, alpha: 1)
            : UIColor(red: 0x66 / 255.0, green: 0x66 / 255.0, blue: 0x6D / 255.0, alpha: 1)
        }
        let border = UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: 0xFF / 255.0, green: 0xFF / 255.0, blue: 0xFF / 255.0, alpha: 0.12)
            : UIColor(red: 0x10 / 255.0, green: 0x10 / 255.0, blue: 0x12 / 255.0, alpha: 0.10)
        }

        view.backgroundColor = UIColor.black.withAlphaComponent(0.32)
        let card = UIView()
        card.backgroundColor = surface
        card.layer.cornerRadius = 16
        card.layer.borderWidth = 1
        card.layer.borderColor = border.cgColor
        card.layer.shadowColor = UIColor.black.cgColor
        card.layer.shadowOpacity = 0.16
        card.layer.shadowRadius = 24
        card.layer.shadowOffset = CGSize(width: 0, height: 8)
        card.translatesAutoresizingMaskIntoConstraints = false

        let brand = UILabel()
        brand.text = "KUTEOS"
        brand.textColor = accent
        brand.textAlignment = .center
        brand.font = .systemFont(ofSize: 11, weight: .bold)
        brand.translatesAutoresizingMaskIntoConstraints = false

        label.text = "Saving to Kuteos…"
        label.textColor = ink
        label.numberOfLines = 0
        label.textAlignment = .center
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        label.translatesAutoresizingMaskIntoConstraints = false

        card.addSubview(brand)
        card.addSubview(label)
        view.addSubview(card)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            card.widthAnchor.constraint(lessThanOrEqualToConstant: 320),
            card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            brand.topAnchor.constraint(equalTo: card.topAnchor, constant: 20),
            brand.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 24),
            brand.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -24),
            label.topAnchor.constraint(equalTo: brand.bottomAnchor, constant: 8),
            label.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -22),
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
                ? "Saved. Kuteos files it in Read when you next open it."
                : nothing ? "There was nothing Kuteos could keep." : "Kuteos couldn't save this. Open Kuteos and paste it instead."
        }
        try? await Task.sleep(nanoseconds: 1_300_000_000)
        await MainActor.run { extensionContext?.completeRequest(returningItems: nil) }
    }
}
