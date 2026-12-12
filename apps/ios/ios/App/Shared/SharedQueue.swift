import Foundation

/// Links and text shared into Kuteos from other apps, waiting for the app to pick them up.
///
/// The Share Extension adds to the queue and the app takes everything out when it opens or
/// comes back to the front. Both read the same App Group, named in their Info.plist.
enum SharedQueue {
    private static let key = "kuteos.shared"
    /// Older shares are dropped past this, so a forgotten queue can't grow without end.
    private static let limit = 20

    private static var defaults: UserDefaults? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "KuteosAppGroup") as? String,
              !group.isEmpty else { return nil }
        return UserDefaults(suiteName: group)
    }

    /// Adds one share. Returns false if the App Group isn't available.
    @discardableResult
    static func add(title: String?, text: String?, url: String?) -> Bool {
        guard let defaults = defaults else { return false }
        var item: [String: String] = ["at": ISO8601DateFormatter().string(from: Date())]
        if let title = title, !title.isEmpty { item["title"] = title }
        if let text = text, !text.isEmpty { item["text"] = text }
        if let url = url, !url.isEmpty { item["url"] = url }
        var items = defaults.array(forKey: key) as? [[String: String]] ?? []
        items.append(item)
        defaults.set(Array(items.suffix(limit)), forKey: key)
        return true
    }

    /// Everything waiting, oldest first, and empties the queue.
    static func takeAll() -> [[String: String]] {
        guard let defaults = defaults else { return [] }
        let items = defaults.array(forKey: key) as? [[String: String]] ?? []
        defaults.removeObject(forKey: key)
        return items
    }
}
