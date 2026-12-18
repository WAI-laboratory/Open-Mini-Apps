//
//  Runtime6Bridge.swift
//  Reference skeleton for the Open Mini Apps Runtime 6 contract.
//
//  This file is a starting point for Snapnote / MiniAppKit. It is not compiled
//  in the Open-Mini-Apps repository. It covers the six Runtime 6 permissions
//  from docs/native-input-bridge.md: launch.context, share.appLink,
//  launch.openApp, files.pick, audio.record and audio.transcribe. Runtime 2-5
//  operations stay in their own bridges; the host routes each call to the
//  bridge that owns its method.
//
//  It does the parts every host must get right: gating, taps, the foreground
//  rule, argument checks and limits, the one-sheet rule, consent for the
//  microphone, launch context storage, the link format, lifecycle, and the
//  result shapes. Calls into UIKit, UniformTypeIdentifiers, AVFoundation and
//  Speech are marked TODO and return `unavailable` until the host fills them in.
//
//  Requirements:
//  - Create the bridge on the main actor, once per mini-app session.
//  - Pass the host's approved capability list, the operations the installed
//    package declared, and the app's canonical public page URL.
//  - Pass the LaunchContext the host received before the page loaded (a link,
//    a share or another app's handoff). Call `deliverLaunch` for a handoff that
//    arrives while the app is open, after the page has called ready().
//  - Call `setActive(false)` on pause, `setActive(true)` on resume, `close()`
//    when the page reloads or the app closes, and `removeAll(for:)` on uninstall.
//

import Foundation
import UIKit

@MainActor
public final class Runtime6Bridge: NSObject {

    // MARK: - Configuration

    public struct Configuration {
        public let appId: String
        public let appName: String
        /// The app's canonical public page, e.g. https://sobabear.com/mini-apps/my-app.
        public let canonicalURL: String
        /// Operations this host build is allowed to offer (the approved list).
        public let approvedCapabilities: Set<String>
        /// Operations the installed package declared in miniapp.json.
        public let declaredCapabilities: Set<String>
        /// The LaunchContext from the link, share or handoff that opened the app.
        public let launchContext: [String: Any]
        public let presenter: UIViewController

        public init(
            appId: String,
            appName: String,
            canonicalURL: String,
            approvedCapabilities: Set<String>,
            declaredCapabilities: Set<String>,
            launchContext: [String: Any] = ["source": "open"],
            presenter: UIViewController
        ) {
            self.appId = appId
            self.appName = appName
            self.canonicalURL = canonicalURL
            self.approvedCapabilities = approvedCapabilities
            self.declaredCapabilities = declaredCapabilities
            self.launchContext = launchContext
            self.presenter = presenter
        }
    }

    public static let allCapabilities: Set<String> = [
        "launch.context", "share.appLink", "launch.openApp",
        "files.pick", "audio.record", "audio.transcribe",
    ]

    private static let allowedTypes: [String] = [
        "application/pdf", "text/plain", "text/csv", "text/markdown", "application/json",
        "image/jpeg", "image/png", "image/webp", "image/heic",
        "audio/mp4", "audio/mpeg", "audio/wav",
    ]

    /// Sends a `launch` event to the page.
    public var emit: ((_ name: String, _ payload: [String: Any]) -> Void)?

    /// Return false for an operation this device cannot run (no on-device
    /// speech recognizer). It is then left out of `capabilities`.
    public var deviceSupports: (_ permission: String) -> Bool = { _ in true }

    /// Opens the target mini-app with the validated LaunchContext. Return
    /// false when the target is not installed, not offered to this host, or
    /// cannot receive the handoff. The host pauses the caller.
    public var openAppHandler: ((_ id: String, _ context: [String: Any]) -> Bool)?

    private let configuration: Configuration
    private var context: [String: Any]
    private var sheetOpen = false
    private var active = true
    private var transcribing = false
    private var recording = false

    public init(configuration: Configuration) {
        self.configuration = configuration
        self.context = configuration.launchContext
        super.init()
    }

    /// The operations to put in `window.SnapnoteMiniApp.capabilities`.
    public func capabilities() -> [String] {
        Self.allCapabilities
            .intersection(configuration.approvedCapabilities)
            .intersection(configuration.declaredCapabilities)
            .filter(deviceSupports)
            .sorted()
    }

    // MARK: - Entry point

    /// Dispatches one Runtime 6 call. The host routes Runtime 2-5 methods to
    /// their bridges and sends this bridge the six Runtime 6 operations.
    public func handle(_ method: String, _ arguments: [String: Any], userActivated: Bool) async -> [String: Any] {
        guard let permission = Self.permission(for: method),
              configuration.approvedCapabilities.contains(permission),
              configuration.declaredCapabilities.contains(permission),
              deviceSupports(permission) else {
            return Self.unsupported
        }
        if Self.needsForeground(method), !isForeground {
            return Self.denied("foreground_required")
        }
        if Self.needsTap(method), !userActivated {
            return Self.denied("user_action_required")
        }
        do {
            switch method {
            case "launch.getContext":
                return Self.ok(context)
            case "share.appLink":
                return try appLink(Args.linkPayload(arguments))
            case "launch.openApp":
                return try openApp(Args.openApp(arguments, ownId: configuration.appId))
            case "files.pick":
                return try await withSheet { try await self.pickFiles(Args.filesPick(arguments)) }
            case "audio.record":
                return try await recordAudio(Args.record(arguments))
            case "audio.transcribe":
                return try await transcribe(Args.transcribe(arguments))
            default:
                return Self.unsupported
            }
        } catch let failure as Failure {
            return failure.result
        } catch {
            return Self.error("unavailable")
        }
    }

    private static func permission(for method: String) -> String? {
        switch method {
        case "launch.getContext": return "launch.context"
        case "share.appLink": return "share.appLink"
        case "launch.openApp": return "launch.openApp"
        case "files.pick": return "files.pick"
        case "audio.record": return "audio.record"
        case "audio.transcribe": return "audio.transcribe"
        default: return nil
        }
    }

    /// Opening another app, picking files and recording need a tap.
    private static func needsTap(_ method: String) -> Bool {
        ["launch.openApp", "files.pick", "audio.record"].contains(method)
    }

    /// Those three also need the app on screen. Reading the context, building
    /// a link and transcribing an existing handle work any time the page runs.
    private static func needsForeground(_ method: String) -> Bool {
        needsTap(method)
    }

    // MARK: - Results

    private static let unsupported: [String: Any] = ["status": "unsupported"]
    private static let cancelled: [String: Any] = ["status": "cancelled"]

    private static func ok(_ value: Any = [:]) -> [String: Any] { ["status": "ok", "value": value] }
    private static func denied(_ code: String) -> [String: Any] { ["status": "denied", "code": code] }
    private static func error(_ code: String) -> [String: Any] { ["status": "error", "code": code] }

    struct Failure: Error {
        let result: [String: Any]
        static func error(_ code: String) -> Failure { Failure(result: ["status": "error", "code": code]) }
        static func denied(_ code: String) -> Failure { Failure(result: ["status": "denied", "code": code]) }
    }

    private var isForeground: Bool {
        configuration.presenter.viewIfLoaded?.window != nil && UIApplication.shared.applicationState == .active
    }

    /// One system sheet at a time: the picker, the recording screen and the
    /// consent sheet all go through here. A second call is `busy`.
    private func withSheet(_ body: () async throws -> [String: Any]) async throws -> [String: Any] {
        guard !sheetOpen else { throw Failure.error("busy") }
        sheetOpen = true
        defer { sheetOpen = false }
        return try await body()
    }

    // MARK: - Launch context and links

    /// Updates the current context for a handoff that arrived while the app is
    /// open and emits `launch`. The host must call this only after the page has
    /// called ready(), and only for a payload routed to this app.
    public func deliverLaunch(_ context: [String: Any]) {
        self.context = context
        emit?("launch", context)
    }

    private func appLink(_ payload: Args.LinkPayload) throws -> [String: Any] {
        guard let path = payload.path else {
            if payload.params == nil || payload.params!.isEmpty { return Self.ok(["url": configuration.canonicalURL]) }
            return try encodeLink(path: nil, params: payload.params)
        }
        return try encodeLink(path: path, params: payload.params)
    }

    private func encodeLink(path: String?, params: [String: Any]?) throws -> [String: Any] {
        var body: [String: Any] = [:]
        if let path { body["path"] = path }
        if let params, !params.isEmpty { body["params"] = params }
        if body.isEmpty { return Self.ok(["url": configuration.canonicalURL]) }
        guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]),
              data.count <= 1024 else { throw Failure.error("invalid_argument") }
        var token = data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
        while token.hasSuffix("=") { token.removeLast() }
        return Self.ok(["url": "\(configuration.canonicalURL)?launch=\(token)"])
    }

    private func openApp(_ request: Args.AppHandoff) throws -> [String: Any] {
        let context = request.context(source: "app")
        guard openAppHandler?(request.id, context) == true else {
            throw Failure.error("unavailable")
        }
        return Self.ok()
    }

    // MARK: - Consent

    private static func consentKey(_ appId: String, _ group: String) -> String {
        "miniapp.consent.\(appId).\(group)"
    }

    /// Shows the host's own sheet before the first system microphone prompt.
    /// Allow and Don't Allow are remembered per mini-app. After Don't Allow,
    /// every call resolves denied / permission_denied with no sheet until the
    /// person turns the microphone group on in the mini-app's info screen.
    private func requireConsent(_ group: String) async throws {
        let key = Self.consentKey(configuration.appId, group)
        switch UserDefaults.standard.object(forKey: key) as? Bool {
        case true?: return
        case false?: throw Failure.denied("permission_denied")
        case nil: break
        }
        guard !sheetOpen else { throw Failure.error("busy") }
        sheetOpen = true
        defer { sheetOpen = false }
        let allowed = await presentConsentSheet(group)
        UserDefaults.standard.set(allowed, forKey: key)
        guard allowed else { throw Failure.denied("permission_denied") }
    }

    private func presentConsentSheet(_ group: String) async -> Bool {
        // TODO host: present the host's consent sheet titled with
        // `configuration.appName`, saying it will record audio. Allow and
        // Don't Allow. No network origins line: a recording app is offline.
        return false
    }

    /// For the mini-app's info screen: turn the microphone group on or off.
    /// Turning it off stops an active recording (cancelled) and denies later calls.
    public static func setConsent(_ allowed: Bool, group: String, for appId: String) {
        UserDefaults.standard.set(allowed, forKey: consentKey(appId, group))
        if !allowed && group == "microphone" {
            // TODO host: stop the active recording screen and resolve its call cancelled.
        }
    }

    /// Removes remembered consent when the mini-app is uninstalled. The host
    /// also removes its Runtime 5 groups and shared and recorded copies.
    public static func removeAll(for appId: String) {
        for group in ["microphone"] {
            UserDefaults.standard.removeObject(forKey: consentKey(appId, group))
        }
        // TODO host: delete this app's shared and recorded media handles.
    }

    // MARK: - Files

    private func pickFiles(_ request: Args.FilesPick) async throws -> [String: Any] {
        // TODO host: UIDocumentPickerViewController(forOpeningContentTypes:
        // request.types.map(UTType.init(mimeType:)), asCopy: true), allowsMultipleSelection
        // = request.limit > 1. Over `request.limit` selections -> Failure.error("limit_reached").
        // Copy chosen files into the media handle store as temporary copies; read
        // display name, size, image dimensions or audio duration; enforce 96 MiB
        // per file and the 12-handle / 192 MiB session limits (file_too_large,
        // session_limit). A file type not in request.types -> unsupported_format.
        // Reply ok(["files": [descriptor…]]); closing the picker is cancelled.
        return Self.error("unavailable")
    }

    // MARK: - Audio

    private func recordAudio(_ request: Args.Record) async throws -> [String: Any] {
        try await requireConsent("microphone")
        return try await withSheet {
            // TODO host: request AVAudioApplication.requestRecordPermission (iOS 17+);
            // refused -> Failure.denied("permission_denied"). Present a recording
            // screen naming the app, with elapsed time, Stop and Cancel, and record
            // AAC in an .m4a with AVAudioRecorder into the media handle store.
            // Stop at request.maxDurationMs and reply ok(["file": handle,
            // "mimeType": "audio/mp4", "sizeBytes": n, "durationMs": ms]). Cancel,
            // pause or interruption -> cancelled and delete the file. A stop before
            // any audio was captured -> Failure.error("unavailable").
            self.recording = true
            defer { self.recording = false }
            return Self.error("unavailable")
        }
    }

    private func transcribe(_ request: Args.Transcribe) async throws -> [String: Any] {
        guard !transcribing else { throw Failure.error("busy") }
        transcribing = true
        defer { transcribing = false }
        // TODO host: look the handle up in the media handle store (unknown or
        // foreign -> invalid_argument, non-audio -> wrong_media_type). Use
        // SFSpeechRecognizer(locale:) with supportsOnDeviceRecognition; when false
        // leave audio.transcribe out of capabilities. Request speech authorization
        // on first use; refused -> Failure.denied("permission_denied"). Run
        // SFSpeechURLRecognitionRequest with requiresOnDeviceRecognition = true and
        // shouldReportPartialResults = false, and map SFSpeechRecognitionResult to
        // ok(["text": …, "segments": [["text": …, "startMs": …, "endMs": …]]]).
        return Self.error("unavailable")
    }

    // MARK: - Lifecycle

    /// Pause stops an active recording, which resolves cancelled. Nothing else
    /// started by Runtime 6 runs in the background.
    public func setActive(_ isActive: Bool) {
        guard isActive != active else { return }
        active = isActive
        if !isActive {
            if recording {
                // TODO host: stop the recording screen and resolve its call cancelled.
                recording = false
            }
        }
    }

    /// The app closed: clear the launch context. Shared copies and recordings
    /// are released with the media session.
    public func close() {
        if recording {
            // TODO host: stop the recording screen and resolve its call cancelled.
            recording = false
        }
        context = ["source": "open"]
    }
}

// MARK: - Arguments

/// Argument parsing and limits, kept apart from the system frameworks so it can
/// be unit-tested. Every failure is `invalid_argument`. Nothing is coerced: a
/// boolean is not a number, a number is not a string, and an explicit null is
/// not an omitted argument.
enum Args {
    struct LinkPayload { let path: String?; let params: [String: Any]? }
    struct AppHandoff {
        let id: String
        let path: String?
        let params: [String: Any]?
        func context(source: String) -> [String: Any] {
            var out: [String: Any] = ["source": source]
            if let path { out["path"] = path }
            if let params { out["params"] = params }
            return out
        }
    }
    struct FilesPick { let types: [String]; let limit: Int }
    struct Record { let maxDurationMs: Int }
    struct Transcribe { let file: String; let language: String? }

    private static let invalid = Runtime6Bridge.Failure.error("invalid_argument")
    private static let allowedTypes: Set<String> = [
        "application/pdf", "text/plain", "text/csv", "text/markdown", "application/json",
        "image/jpeg", "image/png", "image/webp", "image/heic",
        "audio/mp4", "audio/mpeg", "audio/wav",
    ]
    private static let appIdPattern = "^[a-z][a-z0-9-]{0,30}(\\.[a-z0-9][a-z0-9-]{0,30}){2,4}$"
    private static let keyPattern = "^[A-Za-z0-9_-]{1,32}$"
    private static let segmentPattern = "^[A-Za-z0-9._-]{1,32}$"
    private static let languagePattern = "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$"

    /// A JSON number. A JSON boolean also bridges to NSNumber, so it is checked out.
    private static func number(_ raw: Any) -> Double? {
        guard let value = raw as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() else { return nil }
        return value.doubleValue.isFinite ? value.doubleValue : nil
    }

    /// A whole JSON number in a closed range. Missing optional arguments get `fallback`.
    private static func integer(_ raw: Any?, _ range: ClosedRange<Int>, fallback: Int? = nil) throws -> Int {
        guard let raw else {
            if let fallback { return fallback }
            throw invalid
        }
        guard let value = number(raw), value.rounded() == value, range.contains(Int(value)) else { throw invalid }
        return Int(value)
    }

    private static func text(_ raw: Any?, _ range: ClosedRange<Int>, lineBreaks: Bool = false) throws -> String {
        guard let raw, let string = raw as? String else { throw invalid }
        guard range.contains(string.utf16.count) else { throw invalid }
        for scalar in string.unicodeScalars where scalar.properties.generalCategory == .control {
            if lineBreaks && (scalar == "\n" || scalar == "\r") { continue }
            throw invalid
        }
        return string
    }

    private static func pathValue(_ raw: Any?) throws -> String {
        guard let path = raw as? String, (1...128).contains(path.utf16.count), path.hasPrefix("/") else { throw invalid }
        let parts = path.dropFirst().split(separator: "/", omittingEmptySubsequences: false)
        guard (1...8).contains(parts.count) else { throw invalid }
        for part in parts {
            guard part != ".", part != "..",
                  part.range(of: segmentPattern, options: .regularExpression) != nil else { throw invalid }
        }
        return path
    }

    private static func paramsValue(_ raw: Any?) throws -> [String: Any] {
        guard let dict = raw as? [String: Any], dict.count <= 16 else { throw invalid }
        var out: [String: Any] = [:]
        for (key, value) in dict {
            guard key.range(of: keyPattern, options: .regularExpression) != nil else { throw invalid }
            if let string = value as? String {
                guard string.utf16.count <= 256 else { throw invalid }
                for scalar in string.unicodeScalars where scalar.properties.generalCategory == .control { throw invalid }
                out[key] = string
            } else if let value = number(value) {
                out[key] = value
            } else if let value = value as? NSNumber, CFGetTypeID(value) == CFBooleanGetTypeID() {
                out[key] = value.boolValue
            } else {
                throw invalid
            }
        }
        return out
    }

    static func linkPayload(_ arguments: [String: Any]) throws -> LinkPayload {
        let path = arguments["path"] == nil ? nil : try pathValue(arguments["path"])
        let params = arguments["params"] == nil ? nil : try paramsValue(arguments["params"])
        var body: [String: Any] = [:]
        if let path { body["path"] = path }
        if let params { body["params"] = params }
        if !body.isEmpty {
            guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]),
                  data.count <= 1024 else { throw invalid }
        }
        return LinkPayload(path: path, params: params)
    }

    static func openApp(_ arguments: [String: Any], ownId: String) throws -> AppHandoff {
        guard let id = arguments["id"] as? String,
              id.range(of: appIdPattern, options: .regularExpression) != nil,
              id != ownId else { throw invalid }
        let payload = try linkPayload(arguments)
        return AppHandoff(id: id, path: payload.path, params: payload.params)
    }

    static func filesPick(_ arguments: [String: Any]) throws -> FilesPick {
        let limit = try integer(arguments["limit"], 1...5, fallback: 1)
        var types: [String] = Array(allowedTypes).sorted()
        if let raw = arguments["types"] {
            guard let list = raw as? [String], !list.isEmpty, list.count <= allowedTypes.count else { throw invalid }
            for type in list where !allowedTypes.contains(type) { throw invalid }
            guard Set(list).count == list.count else { throw invalid }
            types = list
        }
        return FilesPick(types: types, limit: limit)
    }

    static func record(_ arguments: [String: Any]) throws -> Record {
        let maxDurationMs = try integer(arguments["maxDurationMs"], 1_000...600_000, fallback: 120_000)
        return Record(maxDurationMs: maxDurationMs)
    }

    static func transcribe(_ arguments: [String: Any]) throws -> Transcribe {
        let file = try text(arguments["file"], 1...256)
        var language: String? = nil
        if let raw = arguments["language"] {
            guard let tag = raw as? String, (2...35).contains(tag.utf16.count),
                  tag.range(of: languagePattern, options: .regularExpression) != nil else { throw invalid }
            language = tag
        }
        return Transcribe(file: file, language: language)
    }
}
