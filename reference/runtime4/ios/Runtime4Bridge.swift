//
//  Runtime4Bridge.swift
//  Reference implementation for the Open Mini Apps Runtime 4 contract.
//
//  This file is a starting point for Snapnote / MiniAppKit. It is not compiled
//  in the Open-Mini-Apps repository. Adapt the entry point to the host's
//  existing bridge and keep the result shapes from docs/native-data-bridge.md.
//
//  Requirements:
//  - Create the bridge on the main actor, once per mini-app session.
//  - Pass the host's approved capability list and the operations the installed
//    package declared. Only the intersection is exposed to JavaScript.
//  - Present from the mini-app's own view controller.
//  - Pass `userActivated` from the host's tap tracking (or from
//    navigator.userActivation.isActive) for the four operations that need it.
//

import Foundation
import UIKit
import QuickLook

@MainActor
public final class Runtime4Bridge: NSObject {

    // MARK: - Configuration

    public struct Configuration {
        public let appId: String
        public let appName: String
        /// Operations this host build is allowed to offer (for example the
        /// approved list on Snapnote).
        public let approvedCapabilities: Set<String>
        /// Operations the installed package declared in miniapp.json. The
        /// bridge refuses anything outside this set even if the host approved it.
        public let declaredCapabilities: Set<String>
        public let presenter: UIViewController

        public init(
            appId: String,
            appName: String,
            approvedCapabilities: Set<String>,
            declaredCapabilities: Set<String>,
            presenter: UIViewController
        ) {
            self.appId = appId
            self.appName = appName
            self.approvedCapabilities = approvedCapabilities
            self.declaredCapabilities = declaredCapabilities
            self.presenter = presenter
        }
    }

    public static let allCapabilities: Set<String> = [
        "files.export", "files.open", "share.compose", "haptics.play",
        "clipboard.read", "storage.local", "storage.secure",
    ]

    private let configuration: Configuration
    private let local: Runtime4LocalStorage
    private let secure: Runtime4SecureStorage
    private var sheetOpen = false
    private var pickerDelegate: DocumentPickerDelegate?
    private var previewDelegate: PreviewDelegate?
    private var previewItemSource: PreviewDataSource?

    public init(configuration: Configuration) {
        self.configuration = configuration
        self.local = Runtime4LocalStorage(appId: configuration.appId)
        self.secure = Runtime4SecureStorage(appId: configuration.appId)
        super.init()
    }

    /// The operations to put in `window.SnapnoteMiniApp.capabilities`.
    public func capabilities(declared: Set<String>) -> [String] {
        declared.intersection(configuration.approvedCapabilities)
            .intersection(configuration.declaredCapabilities)
            .sorted()
    }

    // MARK: - Entry point

    /// Dispatches one Runtime 4 call. The host returns this dictionary to
    /// JavaScript as the resolved value of the bridge Promise.
    public func handle(_ method: String, _ arguments: [String: Any], userActivated: Bool) async -> [String: Any] {
        let permission = Self.permission(for: method)
        guard configuration.approvedCapabilities.contains(permission),
              configuration.declaredCapabilities.contains(permission) else {
            return Self.unsupported
        }
        switch method {
        case "files.export":
            return await exportFile(arguments, userActivated: userActivated)
        case "files.open":
            return await openFile(arguments, userActivated: userActivated)
        case "share.compose":
            return await shareCompose(arguments, userActivated: userActivated)
        case "haptics.play":
            return playHaptic(arguments)
        case "clipboard.readText":
            return readClipboard(userActivated: userActivated)
        case "storage.local.get", "storage.local.set", "storage.local.remove",
             "storage.local.keys", "storage.local.clear":
            return handleLocal(method, arguments)
        case "storage.secure.get", "storage.secure.set", "storage.secure.remove",
             "storage.secure.clear":
            return handleSecure(method, arguments)
        default:
            return Self.error("invalid_argument")
        }
    }

    private static func permission(for method: String) -> String {
        if method.hasPrefix("storage.local.") { return "storage.local" }
        if method.hasPrefix("storage.secure.") { return "storage.secure" }
        switch method {
        case "files.export": return "files.export"
        case "files.open": return "files.open"
        case "share.compose": return "share.compose"
        case "haptics.play": return "haptics.play"
        case "clipboard.readText": return "clipboard.read"
        default: return method
        }
    }

    // MARK: - Results

    private static let unsupported: [String: Any] = ["status": "unsupported"]
    private static let cancelled: [String: Any] = ["status": "cancelled"]

    private static func ok(_ value: Any = [:]) -> [String: Any] {
        ["status": "ok", "value": value]
    }

    private static func denied(_ reason: String) -> [String: Any] {
        ["status": "denied", "reason": reason]
    }

    private static func error(_ code: String) -> [String: Any] {
        ["status": "error", "code": code]
    }

    private var isForeground: Bool {
        configuration.presenter.viewIfLoaded?.window != nil && UIApplication.shared.applicationState == .active
    }

    // MARK: - Files

    private struct ValidatedFile {
        let name: String
        let mimeType: String
        let data: Data
    }

    private struct FileValidationError: Error {
        let code: String
    }

    private static func failure(_ code: String) -> Result<ValidatedFile, FileValidationError> {
        .failure(FileValidationError(code: code))
    }

    private static let maxFileBytes = 10 * 1024 * 1024
    private static let maxShareFiles = 5
    private static let maxShareFileBytes = 5 * 1024 * 1024
    private static let maxShareTotalBytes = 15 * 1024 * 1024
    private static let allowedTypes: [String: Set<String>] = [
        "text/plain": ["txt"],
        "text/csv": ["csv"],
        "application/json": ["json"],
        "text/calendar": ["ics"],
        "text/markdown": ["md"],
        "application/pdf": ["pdf"],
        "image/png": ["png"],
        "image/jpeg": ["jpg", "jpeg"],
        "image/webp": ["webp"],
        "image/gif": ["gif"],
    ]

    private static func validateFile(_ args: [String: Any]) -> Result<ValidatedFile, FileValidationError> {
        guard let name = args["name"] as? String,
              let mimeType = args["mimeType"] as? String,
              let base64 = args["data"] as? String else {
            return failure("invalid_argument")
        }
        guard (1...128).contains(name.count),
              !name.contains("/"), !name.contains("\\"),
              !name.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
              let dot = name.lastIndex(of: ".") else {
            return failure("invalid_argument")
        }
        let ext = String(name[name.index(after: dot)...]).lowercased()
        guard let allowed = allowedTypes[mimeType], allowed.contains(ext) else {
            return failure("invalid_argument")
        }
        // Reject an oversized base64 string before decoding it. 10 MiB of
        // bytes is at most about 13.4 MiB of base64 text.
        guard base64.utf8.count <= (maxFileBytes * 4 / 3) + 8 else {
            return failure("too_large")
        }
        guard let data = Data(base64Encoded: base64, options: []), data.count <= maxFileBytes else {
            return failure("invalid_argument")
        }
        return .success(ValidatedFile(name: name, mimeType: mimeType, data: data))
    }

    private func exportFile(_ args: [String: Any], userActivated: Bool) async -> [String: Any] {
        guard isForeground else { return Self.denied("foreground_required") }
        guard userActivated else { return Self.denied("user_action_required") }
        guard !sheetOpen else { return Self.error("busy") }
        let file: ValidatedFile
        switch Self.validateFile(args) {
        case .failure(let failure): return Self.error(failure.code)
        case .success(let validated): file = validated
        }

        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("runtime4-\(UUID().uuidString)", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            return Self.error("unavailable")
        }
        let url = directory.appendingPathComponent(file.name)
        do {
            try file.data.write(to: url, options: .atomic)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            return Self.error("unavailable")
        }

        sheetOpen = true
        let picked = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
            let delegate = DocumentPickerDelegate { picked in continuation.resume(returning: picked) }
            self.pickerDelegate = delegate
            picker.delegate = delegate
            self.configuration.presenter.present(picker, animated: true)
        }
        sheetOpen = false
        pickerDelegate = nil
        try? FileManager.default.removeItem(at: directory)
        return picked ? Self.ok(["name": file.name]) : Self.cancelled
    }

    private func openFile(_ args: [String: Any], userActivated: Bool) async -> [String: Any] {
        guard isForeground else { return Self.denied("foreground_required") }
        guard userActivated else { return Self.denied("user_action_required") }
        guard !sheetOpen else { return Self.error("busy") }
        let file: ValidatedFile
        switch Self.validateFile(args) {
        case .failure(let failure): return Self.error(failure.code)
        case .success(let validated): file = validated
        }

        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("runtime4-\(UUID().uuidString)", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            return Self.error("unavailable")
        }
        let url = directory.appendingPathComponent(file.name)
        do {
            try file.data.write(to: url, options: .atomic)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            return Self.error("unavailable")
        }

        sheetOpen = true
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let preview = QLPreviewController()
            let item = PreviewItem(url: url, title: file.name)
            let source = PreviewDataSource(item: item)
            let delegate = PreviewDelegate { continuation.resume() }
            self.previewDelegate = delegate
            self.previewItemSource = source
            preview.dataSource = source
            preview.delegate = delegate
            self.configuration.presenter.present(preview, animated: true)
        }
        sheetOpen = false
        previewDelegate = nil
        previewItemSource = nil
        try? FileManager.default.removeItem(at: directory)
        return Self.ok()
    }

    // MARK: - Share

    private func shareCompose(_ args: [String: Any], userActivated: Bool) async -> [String: Any] {
        guard isForeground else { return Self.denied("foreground_required") }
        guard userActivated else { return Self.denied("user_action_required") }
        guard !sheetOpen else { return Self.error("busy") }

        let text = args["text"] as? String
        let urlString = args["url"] as? String
        let rawFiles = args["files"] as? [[String: Any]] ?? []

        if text == nil && urlString == nil && rawFiles.isEmpty {
            return Self.error("invalid_argument")
        }
        if let text, text.count > 50_000 {
            return Self.error("too_large")
        }
        var url: URL?
        if let urlString {
            guard urlString.count <= 2_048,
                  let parsed = URL(string: urlString),
                  parsed.scheme?.lowercased() == "https" else {
                return Self.error("invalid_argument")
            }
            url = parsed
        }
        guard rawFiles.count <= Self.maxShareFiles else { return Self.error("too_large") }

        var files: [ValidatedFile] = []
        var total = 0
        for raw in rawFiles {
            switch Self.validateFile(raw) {
            case .failure(let failure): return Self.error(failure.code)
            case .success(let file):
                guard file.data.count <= Self.maxShareFileBytes else { return Self.error("too_large") }
                total += file.data.count
                guard total <= Self.maxShareTotalBytes else { return Self.error("too_large") }
                files.append(file)
            }
        }

        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("runtime4-\(UUID().uuidString)", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            return Self.error("unavailable")
        }
        var urls: [URL] = []
        for file in files {
            let fileURL = directory.appendingPathComponent(file.name)
            do {
                try file.data.write(to: fileURL, options: .atomic)
                urls.append(fileURL)
            } catch {
                try? FileManager.default.removeItem(at: directory)
                return Self.error("unavailable")
            }
        }

        var items: [Any] = []
        if let text, !text.isEmpty { items.append(text) }
        if let url { items.append(url) }
        items.append(contentsOf: urls)

        sheetOpen = true
        let completed = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
            controller.completionWithItemsHandler = { _, completed, _, _ in
                continuation.resume(returning: completed)
            }
            if let popover = controller.popoverPresentationController {
                popover.sourceView = self.configuration.presenter.view
                popover.sourceRect = CGRect(
                    x: self.configuration.presenter.view.bounds.midX,
                    y: self.configuration.presenter.view.bounds.midY,
                    width: 0,
                    height: 0
                )
                popover.permittedArrowDirections = []
            }
            self.configuration.presenter.present(controller, animated: true)
        }
        sheetOpen = false
        try? FileManager.default.removeItem(at: directory)
        return completed ? Self.ok() : Self.cancelled
    }

    // MARK: - Haptics

    private func playHaptic(_ args: [String: Any]) -> [String: Any] {
        guard let style = args["style"] as? String else { return Self.error("invalid_argument") }
        switch style {
        case "light":
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "medium":
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "heavy":
            UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        case "success":
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "warning":
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "error":
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        case "selection":
            UISelectionFeedbackGenerator().selectionChanged()
        default:
            return Self.error("invalid_argument")
        }
        return Self.ok()
    }

    // MARK: - Clipboard

    private func readClipboard(userActivated: Bool) -> [String: Any] {
        guard isForeground else { return Self.denied("foreground_required") }
        guard userActivated else { return Self.denied("user_action_required") }
        guard UIPasteboard.general.hasStrings else {
            return Self.ok(["text": ""])
        }
        guard let text = UIPasteboard.general.string else {
            return Self.ok(["text": ""])
        }
        guard text.count <= 50_000 else { return Self.error("too_large") }
        return Self.ok(["text": text])
    }

    // MARK: - Storage

    private func key(from args: [String: Any]) -> String? {
        guard let key = args["key"] as? String,
              (1...128).contains(key.count),
              key.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil else {
            return nil
        }
        return key
    }

    private func handleLocal(_ method: String, _ args: [String: Any]) -> [String: Any] {
        do {
            switch method {
            case "storage.local.get":
                guard let key = key(from: args) else { return Self.error("invalid_argument") }
                let stored = try local.get(key: key)
                let value: Any = stored.map { $0 as Any } ?? NSNull()
                return Self.ok(["value": value])
            case "storage.local.set":
                guard let key = key(from: args),
                      let value = args["value"] as? String else {
                    return Self.error("invalid_argument")
                }
                try local.set(key: key, value: value)
                return Self.ok()
            case "storage.local.remove":
                guard let key = key(from: args) else { return Self.error("invalid_argument") }
                try local.remove(key: key)
                return Self.ok()
            case "storage.local.keys":
                return Self.ok(["keys": local.keys()])
            case "storage.local.clear":
                try local.clear()
                return Self.ok()
            default:
                return Self.error("invalid_argument")
            }
        } catch let error as Runtime4StorageError {
            return Self.error(error.code)
        } catch {
            return Self.error("unavailable")
        }
    }

    private func handleSecure(_ method: String, _ args: [String: Any]) -> [String: Any] {
        do {
            switch method {
            case "storage.secure.get":
                guard let key = key(from: args) else { return Self.error("invalid_argument") }
                let stored = try secure.get(key: key)
                let value: Any = stored.map { $0 as Any } ?? NSNull()
                return Self.ok(["value": value])
            case "storage.secure.set":
                guard let key = key(from: args),
                      let value = args["value"] as? String else {
                    return Self.error("invalid_argument")
                }
                try secure.set(key: key, value: value)
                return Self.ok()
            case "storage.secure.remove":
                guard let key = key(from: args) else { return Self.error("invalid_argument") }
                try secure.remove(key: key)
                return Self.ok()
            case "storage.secure.clear":
                try secure.clear()
                return Self.ok()
            default:
                return Self.error("invalid_argument")
            }
        } catch let error as Runtime4StorageError {
            return Self.error(error.code)
        } catch {
            return Self.error("unavailable")
        }
    }
}

// MARK: - Document picker

private final class DocumentPickerDelegate: NSObject, UIDocumentPickerDelegate {
    private let completion: (Bool) -> Void

    init(completion: @escaping (Bool) -> Void) {
        self.completion = completion
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        completion(true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        completion(false)
    }
}

// MARK: - Quick Look

private final class PreviewItem: NSObject, QLPreviewItem {
    let previewItemURL: URL?
    let previewItemTitle: String?

    init(url: URL, title: String) {
        self.previewItemURL = url
        self.previewItemTitle = title
    }
}

private final class PreviewDataSource: NSObject, QLPreviewControllerDataSource {
    private let item: QLPreviewItem

    init(item: QLPreviewItem) {
        self.item = item
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        item
    }
}

private final class PreviewDelegate: NSObject, QLPreviewControllerDelegate {
    private let completion: () -> Void

    init(completion: @escaping () -> Void) {
        self.completion = completion
    }

    func previewControllerDidDismiss(_ controller: QLPreviewController) {
        completion()
    }
}

// MARK: - Local storage

enum Runtime4StorageError: Error {
    case invalidArgument
    case tooLarge
    case quotaExceeded
    case unavailable

    var code: String {
        switch self {
        case .invalidArgument: return "invalid_argument"
        case .tooLarge: return "too_large"
        case .quotaExceeded: return "quota_exceeded"
        case .unavailable: return "unavailable"
        }
    }
}

final class Runtime4LocalStorage {
    static let maxKeys = 1_024
    static let maxValueBytes = 64 * 1024
    static let maxTotalBytes = 5 * 1024 * 1024

    private let fileURL: URL
    private let queue = DispatchQueue(label: "com.sobabear.runtime4.local")
    private var values: [String: String] = [:]

    init(appId: String) {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let directory = base.appendingPathComponent("Runtime4", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        self.fileURL = directory.appendingPathComponent("\(appId)-local.json")
        if let data = try? Data(contentsOf: fileURL),
           let decoded = try? JSONDecoder().decode([String: String].self, from: data) {
            self.values = decoded
        }
    }

    func get(key: String) throws -> String? {
        queue.sync { values[key] }
    }

    func set(key: String, value: String) throws {
        try queue.sync {
            let oldBytes = values[key]?.utf8.count ?? 0
            let newBytes = value.utf8.count
            guard newBytes <= Self.maxValueBytes else { throw Runtime4StorageError.tooLarge }
            if values[key] == nil && values.count >= Self.maxKeys {
                throw Runtime4StorageError.quotaExceeded
            }
            let total = values.reduce(0) { $0 + $1.value.utf8.count } - oldBytes + newBytes
            guard total <= Self.maxTotalBytes else { throw Runtime4StorageError.quotaExceeded }
            values[key] = value
            try save()
        }
    }

    func remove(key: String) throws {
        try queue.sync {
            values.removeValue(forKey: key)
            try save()
        }
    }

    func keys() -> [String] {
        queue.sync { values.keys.sorted() }
    }

    func clear() throws {
        try queue.sync {
            values.removeAll()
            try save()
        }
    }

    private func save() throws {
        do {
            let data = try JSONEncoder().encode(values)
            try data.write(to: fileURL, options: .atomic)
        } catch {
            throw Runtime4StorageError.unavailable
        }
    }
}

// MARK: - Secure storage

final class Runtime4SecureStorage {
    static let maxItems = 10
    static let maxValueBytes = 4 * 1024

    private let service: String
    private let queue = DispatchQueue(label: "com.sobabear.runtime4.secure")

    init(appId: String) {
        self.service = "runtime4.\(appId)"
    }

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
        ]
    }

    private func itemQuery(key: String) -> [String: Any] {
        var query = baseQuery
        query[kSecAttrAccount as String] = key
        return query
    }

    func get(key: String) throws -> String? {
        try queue.sync {
            var query = itemQuery(key: key)
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            if status == errSecItemNotFound { return nil }
            guard status == errSecSuccess, let data = result as? Data else {
                throw Runtime4StorageError.unavailable
            }
            guard let value = String(data: data, encoding: .utf8) else {
                throw Runtime4StorageError.unavailable
            }
            return value
        }
    }

    func set(key: String, value: String) throws {
        try queue.sync {
            guard value.utf8.count <= Self.maxValueBytes else {
                throw Runtime4StorageError.tooLarge
            }
            let exists = try contains(key: key)
            if !exists && count() >= Self.maxItems {
                throw Runtime4StorageError.quotaExceeded
            }
            SecItemDelete(itemQuery(key: key) as CFDictionary)
            var query = itemQuery(key: key)
            query[kSecValueData as String] = Data(value.utf8)
            query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let status = SecItemAdd(query as CFDictionary, nil)
            guard status == errSecSuccess else { throw Runtime4StorageError.unavailable }
        }
    }

    func remove(key: String) throws {
        try queue.sync {
            let status = SecItemDelete(itemQuery(key: key) as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else {
                throw Runtime4StorageError.unavailable
            }
        }
    }

    func clear() throws {
        try queue.sync {
            let status = SecItemDelete(baseQuery as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else {
                throw Runtime4StorageError.unavailable
            }
        }
    }

    private func contains(key: String) throws -> Bool {
        var query = itemQuery(key: key)
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        if status == errSecSuccess { return true }
        if status == errSecItemNotFound { return false }
        throw Runtime4StorageError.unavailable
    }

    private func count() -> Int {
        var query = baseQuery
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitAll
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return 0 }
        guard status == errSecSuccess else { return Self.maxItems }
        return (result as? [[String: Any]])?.count ?? 0
    }
}
