//
//  Runtime5Bridge.swift
//  Reference skeleton for the Open Mini Apps Runtime 5 contract.
//
//  This file is a starting point for Snapnote / MiniAppKit. It is not compiled
//  in the Open-Mini-Apps repository. It does the parts every host must get
//  right: gating, taps, the foreground rule, argument checks and limits, the
//  one-sheet rule, lifecycle, and the result shapes from
//  docs/native-device-bridge.md. The calls into the system frameworks are
//  marked TODO and return `unavailable` until the host fills them in.
//
//  Requirements:
//  - Create the bridge on the main actor, once per mini-app session.
//  - Pass the host's approved capability list and the operations the installed
//    package declared. Only the intersection (minus what this device cannot
//    run) is exposed to JavaScript.
//  - Present from the mini-app's own view controller.
//  - Pass `userActivated` from the host's tap tracking (or from
//    navigator.userActivation.isActive).
//  - Call `setActive(false)` when the app is paused and `setActive(true)` when
//    it resumes, and `close()` when the page reloads or the app closes.
//

import Foundation
import UIKit
import CoreLocation

@MainActor
public final class Runtime5Bridge: NSObject {

    // MARK: - Configuration

    public struct Configuration {
        public let appId: String
        public let appName: String
        /// Operations this host build is allowed to offer (the approved list).
        public let approvedCapabilities: Set<String>
        /// Operations the installed package declared in miniapp.json.
        public let declaredCapabilities: Set<String>
        /// The https origins the package declared in `network`, listed on the
        /// consent sheet.
        public let networkOrigins: [String]
        public let presenter: UIViewController

        public init(
            appId: String,
            appName: String,
            approvedCapabilities: Set<String>,
            declaredCapabilities: Set<String>,
            networkOrigins: [String],
            presenter: UIViewController
        ) {
            self.appId = appId
            self.appName = appName
            self.approvedCapabilities = approvedCapabilities
            self.declaredCapabilities = declaredCapabilities
            self.networkOrigins = networkOrigins
            self.presenter = presenter
        }
    }

    public static let allCapabilities: Set<String> = [
        "location.current", "location.watch", "notifications.schedule",
        "scanner.scanCode", "scanner.scanDocument", "text.recognize",
        "speech.speak", "contacts.pick", "torch.set", "sensors.watch",
    ]

    /// Sends a `location`, `sensor` or `notification` event to the page.
    public var emit: ((_ name: String, _ payload: [String: Any]) -> Void)?

    /// Return false for an operation this device cannot run (no torch, no
    /// DataScanner support, no compass). It is then left out of `capabilities`.
    public var deviceSupports: (_ permission: String) -> Bool = { _ in true }

    private let configuration: Configuration
    private var sheetOpen = false
    private var active = true
    private var watch: LocationRequest?
    private var sensors: [String: Int] = [:]   // type -> intervalMs
    private var torchOn = false
    private var speaking = false

    public init(configuration: Configuration) {
        self.configuration = configuration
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

    /// Dispatches one Runtime 5 call. The host returns this dictionary to
    /// JavaScript as the resolved value of the bridge Promise.
    public func handle(_ method: String, _ arguments: [String: Any], userActivated: Bool) async -> [String: Any] {
        guard let permission = Self.permission(for: method),
              configuration.approvedCapabilities.contains(permission),
              configuration.declaredCapabilities.contains(permission),
              deviceSupports(permission) else {
            return Self.unsupported
        }
        if Self.needsForeground(method, arguments), !isForeground {
            return Self.denied("foreground_required")
        }
        if Self.needsTap(method, arguments), !userActivated {
            return Self.denied("user_action_required")
        }
        do {
            switch method {
            case "location.getCurrent":
                return try await getCurrent(Args.location(arguments))
            case "location.watch":
                return try await startWatch(Args.watch(arguments))
            case "location.stopWatch":
                stopWatch(forget: true)
                return Self.ok()
            case "notifications.schedule":
                return try await schedule(Args.reminder(arguments, now: Date()))
            case "notifications.cancel":
                return try await cancelReminder(Args.reminderId(arguments))
            case "notifications.list":
                return try await listReminders()
            case "scanner.scanCode":
                return try await withSheet { try await self.scanCode(Args.codeFormats(arguments)) }
            case "scanner.scanDocument":
                return try await withSheet { try await self.scanDocument(Args.documentPages(arguments)) }
            case "text.recognize":
                return try await recognize(file: Args.handle(arguments), languages: Args.languages(arguments))
            case "speech.speak":
                return try await speak(Args.speech(arguments))
            case "speech.stop":
                stopSpeech()
                return Self.ok()
            case "contacts.pick":
                return try await withSheet { try await self.pickContact(Args.contactField(arguments)) }
            case "torch.set":
                return try setTorch(Args.torch(arguments))
            case "sensors.watch":
                return try startSensor(Args.sensor(arguments))
            case "sensors.stop":
                stopSensor(type: try Args.sensorType(arguments), forget: true)
                return Self.ok()
            default:
                return Self.unsupported
            }
        } catch let failure as Failure {
            return failure.result
        } catch {
            return Self.error("unavailable")
        }
    }

    /// The permission a method belongs to, or nil for an unknown method.
    private static func permission(for method: String) -> String? {
        switch method {
        case "location.getCurrent": return "location.current"
        case "location.watch", "location.stopWatch": return "location.watch"
        case "notifications.schedule", "notifications.cancel", "notifications.list": return "notifications.schedule"
        case "scanner.scanCode": return "scanner.scanCode"
        case "scanner.scanDocument": return "scanner.scanDocument"
        case "text.recognize": return "text.recognize"
        case "speech.speak", "speech.stop": return "speech.speak"
        case "contacts.pick": return "contacts.pick"
        case "torch.set": return "torch.set"
        case "sensors.watch", "sensors.stop": return "sensors.watch"
        default: return nil
        }
    }

    /// Taps: the scanners, the contact picker, speech, and the torch only when it turns on.
    private static func needsTap(_ method: String, _ args: [String: Any]) -> Bool {
        switch method {
        case "scanner.scanCode", "scanner.scanDocument", "contacts.pick", "speech.speak":
            return true
        case "torch.set":
            return Args.isTrue(args["on"])
        default:
            return false
        }
    }

    /// Foreground: anything that opens system UI, uses hardware or reads
    /// location. Stopping, reminders and text recognition work any time.
    private static func needsForeground(_ method: String, _ args: [String: Any]) -> Bool {
        switch method {
        case "location.getCurrent", "location.watch", "sensors.watch",
             "scanner.scanCode", "scanner.scanDocument", "contacts.pick", "speech.speak":
            return true
        case "torch.set":
            return Args.isTrue(args["on"])
        default:
            return false
        }
    }

    // MARK: - Results

    private static let unsupported: [String: Any] = ["status": "unsupported"]
    private static let cancelled: [String: Any] = ["status": "cancelled"]

    private static func ok(_ value: Any = [:]) -> [String: Any] { ["status": "ok", "value": value] }
    private static func denied(_ code: String) -> [String: Any] { ["status": "denied", "code": code] }
    private static func error(_ code: String) -> [String: Any] { ["status": "error", "code": code] }

    /// A failure that ends a call with a ready-made result.
    struct Failure: Error {
        let result: [String: Any]
        static func error(_ code: String) -> Failure { Failure(result: ["status": "error", "code": code]) }
        static func denied(_ code: String) -> Failure { Failure(result: ["status": "denied", "code": code]) }
    }

    private var isForeground: Bool {
        configuration.presenter.viewIfLoaded?.window != nil && UIApplication.shared.applicationState == .active
    }

    /// One system sheet at a time: the scanners, the contact picker and the
    /// consent sheet all go through here. A second call is `busy`.
    private func withSheet(_ body: () async throws -> [String: Any]) async throws -> [String: Any] {
        guard !sheetOpen else { throw Failure.error("busy") }
        sheetOpen = true
        defer { sheetOpen = false }
        return try await body()
    }

    // MARK: - Consent

    private static func consentKey(_ appId: String, _ group: String) -> String {
        "miniapp.consent.\(appId).\(group)"
    }

    /// Shows the host's own sheet before the first system prompt for this
    /// mini-app and group ("location" or "reminders"). Both answers are
    /// remembered: after Don't Allow every call in the group is
    /// `denied: permission_denied` with no sheet, until the person turns access
    /// on in the mini-app's info screen (`setConsent`). The sheet names the app,
    /// says what it will get, and adds "It can send data to: <origins>" when
    /// `networkOrigins` is not empty.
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
        // TODO host: present a UIAlertController titled with
        // `configuration.appName`, with Allow and Don't Allow, and resolve with
        // the answer. Strings come from the host's localization, never a
        // literal host name.
        return false
    }

    /// For the mini-app's info screen: turn a group on or off at any time.
    /// Turning reminders off also removes the app's pending reminders.
    public static func setConsent(_ allowed: Bool, group: String, for appId: String) {
        UserDefaults.standard.set(allowed, forKey: consentKey(appId, group))
        if !allowed && group == "reminders" {
            // TODO host: remove every pending request whose identifier starts with
            // "miniapp.<appId>." from UNUserNotificationCenter.
        }
    }

    /// Removes remembered consent and reminders when the mini-app is uninstalled.
    public static func removeAll(for appId: String) {
        for group in ["location", "reminders"] {
            UserDefaults.standard.removeObject(forKey: consentKey(appId, group))
        }
        // TODO host: remove every pending request whose identifier starts with
        // "miniapp.<appId>." from UNUserNotificationCenter.
    }

    // MARK: - Location

    private struct LocationRequest {
        var precise: Bool
        var distanceFilter: Double
    }

    private func getCurrent(_ request: Args.CurrentLocation) async throws -> [String: Any] {
        try await requireConsent("location")
        // TODO host: CLLocationManager.requestWhenInUseAuthorization(); if the
        // status is denied or restricted throw Failure.denied("permission_denied").
        // For precise on reduced accuracy call
        // requestTemporaryFullAccuracyAuthorization(withPurposeKey: "MiniAppPreciseLocation").
        // Take a cached fix no older than request.maxAgeMs, else request one and
        // throw Failure.error("timeout") after request.timeoutMs. Map the fix
        // with Args.locationValue(_:precise:).
        return Self.error("unavailable")
    }

    private func startWatch(_ request: Args.Watch) async throws -> [String: Any] {
        try await requireConsent("location")
        stopWatch(forget: false)   // one watch per app: a new call replaces the old one
        watch = LocationRequest(precise: request.precise, distanceFilter: request.distanceFilter)
        // TODO host: authorize as in getCurrent, then startUpdatingLocation()
        // with distanceFilter. Reply ok once updates start, and emit("location", …).
        // On an authorization change to denied, emit one
        // ["error": "permission_denied"] event and stopWatch(forget: true).
        return Self.error("unavailable")
    }

    private func stopWatch(forget: Bool) {
        // TODO host: stopUpdatingLocation()
        if forget { watch = nil }
    }

    // MARK: - Reminders

    /// 16 pending per mini-app and 32 for all mini-apps. Replacing an
    /// existing id does not count as new.
    static func canSchedule(appPending: Int, allPending: Int, replacing: Bool) -> Bool {
        replacing || (appPending < 16 && allPending < 32)
    }

    private func schedule(_ reminder: Args.Reminder) async throws -> [String: Any] {
        try await requireConsent("reminders")
        // TODO host: requestAuthorization(options: [.alert, .sound]); refused ->
        // Failure.denied("permission_denied"). Count pending requests with the
        // prefix "miniapp.<appId>." and "miniapp.", check canSchedule, else
        // Failure.error("limit_reached"). Add a UNNotificationRequest with
        // identifier "miniapp.<appId>.<id>", subtitle = configuration.appName,
        // threadIdentifier "miniapp.<appId>", userInfo with the app id and id,
        // and a UNCalendarNotificationTrigger (repeats: daily or weekly).
        return Self.error("unavailable")
    }

    private func cancelReminder(_ id: String) async throws -> [String: Any] {
        // TODO host: removePendingNotificationRequests(withIdentifiers: ["miniapp.<appId>.<id>"])
        return Self.error("unavailable")
    }

    private func listReminders() async throws -> [String: Any] {
        // TODO host: this app's pending requests as { id, at, repeat }.
        return Self.error("unavailable")
    }

    /// Call from the host's single notification delegate when a `miniapp.`
    /// reminder is tapped and this mini-app is open, after `ready()`.
    public func deliverReminderTap(id: String) {
        emit?("notification", ["id": id])
    }

    // MARK: - Scanners, OCR, contacts

    private func scanCode(_ formats: [String]) async throws -> [String: Any] {
        // TODO host: DataScannerViewController (recognizedDataTypes: [.barcode(symbologies:)]),
        // camera access first; refused -> Failure.denied("permission_denied").
        // The first recognized item ends it: ok({ text, format }); closing it is cancelled.
        return Self.error("unavailable")
    }

    private func scanDocument(_ maxPages: Int) async throws -> [String: Any] {
        // TODO host: VNDocumentCameraViewController, pages rendered into a PDF
        // with UIGraphicsPDFRenderer, registered in the media handle store as
        // application/pdf. ok({ file: handle, pageCount }); closing it is cancelled.
        return Self.error("unavailable")
    }

    private func recognize(file: String, languages: [String]) async throws -> [String: Any] {
        // TODO host: look the handle up in the media handle store (unknown or
        // foreign -> invalid_argument, a video -> wrong_media_type), run
        // VNRecognizeTextRequest(.accurate) with recognitionLanguages when given,
        // and map each observation's box with Args.topLeftBox(_:).
        return Self.error("unavailable")
    }

    private func pickContact(_ field: String) async throws -> [String: Any] {
        // TODO host: CNContactPickerViewController with displayedPropertyKeys and a
        // predicateForSelectionOfProperty for `field`; no Contacts permission.
        // Selecting a property ends it: ok({ name, value }); closing it is cancelled.
        return Self.error("unavailable")
    }

    // MARK: - Speech, torch, sensors

    private func speak(_ speech: Args.Speech) async throws -> [String: Any] {
        stopSpeech()   // a new speak replaces the current one (it resolves cancelled)
        speaking = true
        // TODO host: AVSpeechSynthesizer with the language voice and rate. Await
        // the delegate: didFinish -> ok(), didCancel -> cancelled.
        speaking = false
        return Self.error("unavailable")
    }

    private func stopSpeech() {
        // TODO host: stopSpeaking(at: .immediate); the pending speak resolves cancelled.
        speaking = false
    }

    private func setTorch(_ torch: Args.Torch) throws -> [String: Any] {
        // TODO host: AVCaptureDevice torch, lockForConfiguration, setTorchModeOn(level:)
        // or torchMode = .off. Reply ok({ on, level }) with level 1 when strength
        // cannot be set. Another app using the camera -> Failure.error("unavailable").
        torchOn = torch.on
        return Self.error("unavailable")
    }

    private func startSensor(_ sensor: Args.Sensor) throws -> [String: Any] {
        sensors[sensor.type] = sensor.intervalMs
        // TODO host: heading -> CLLocationManager.startUpdatingHeading(); motion ->
        // CMMotionManager.deviceMotionUpdateInterval and startDeviceMotionUpdates.
        // emit("sensor", …) with the shapes in docs/native-device-bridge.md.
        return Self.error("unavailable")
    }

    private func stopSensor(type: String, forget: Bool) {
        // TODO host: stop that sensor's updates.
        if forget { sensors[type] = nil }
    }

    // MARK: - Lifecycle

    /// Pause stops the watch, the sensors, speech and the torch. Resume
    /// restarts the watch and the sensors only; speech and the torch stay off.
    public func setActive(_ isActive: Bool) {
        guard isActive != active else { return }
        active = isActive
        if isActive {
            // TODO host: restart the location watch with `watch` and every
            // sensor in `sensors` at its interval. Do not ask for anything new.
        } else {
            stopWatch(forget: false)
            for type in sensors.keys { stopSensor(type: type, forget: false) }
            stopSpeech()
            if torchOn {
                // TODO host: turn the torch off.
                torchOn = false
            }
        }
    }

    /// The page reloaded or the app closed: end everything and forget the options.
    public func close() {
        stopWatch(forget: true)
        for type in sensors.keys { stopSensor(type: type, forget: true) }
        stopSpeech()
        if torchOn {
            // TODO host: turn the torch off.
            torchOn = false
        }
    }
}

// MARK: - Arguments

/// Argument parsing and limits, kept apart from the system frameworks so it can
/// be unit-tested. Every failure is `invalid_argument`. Nothing is coerced: a
/// boolean is not a number, a number is not a string, and an explicit null is
/// not an omitted argument.
enum Args {
    struct CurrentLocation { let precise: Bool; let maxAgeMs: Int; let timeoutMs: Int }
    struct Watch { let precise: Bool; let distanceFilter: Double }
    struct Reminder { let id: String; let title: String; let body: String; let at: Date; let repeats: String }
    struct Speech { let text: String; let language: String?; let rate: Double }
    struct Torch { let on: Bool; let level: Double }
    struct Sensor { let type: String; let intervalMs: Int }

    private static let invalid = Runtime5Bridge.Failure.error("invalid_argument")

    // MARK: Typed readers

    /// A JSON number. A JSON boolean also bridges to NSNumber, so it is checked out.
    private static func number(_ raw: Any) -> Double? {
        guard let value = raw as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() else { return nil }
        return value.doubleValue.isFinite ? value.doubleValue : nil
    }

    /// A JSON boolean. 0 and 1 are numbers, not booleans.
    private static func boolean(_ raw: Any) -> Bool? {
        guard let value = raw as? NSNumber, CFGetTypeID(value) == CFBooleanGetTypeID() else { return nil }
        return value.boolValue
    }

    /// True only for a JSON `true`; used to decide taps before the arguments are parsed.
    static func isTrue(_ raw: Any?) -> Bool {
        guard let raw, let value = boolean(raw) else { return false }
        return value
    }

    /// Text: trimmed, counted in UTF-16 code units, no control characters. Line
    /// breaks pass only where `lineBreaks` is true (reminder `body`, speech `text`).
    private static func text(_ raw: Any?, _ range: ClosedRange<Int>, lineBreaks: Bool = false) throws -> String {
        guard let raw, let string = raw as? String else { throw invalid }
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard range.contains(trimmed.utf16.count) else { throw invalid }
        for scalar in trimmed.unicodeScalars where scalar.properties.generalCategory == .control {
            if lineBreaks && (scalar == "\n" || scalar == "\r") { continue }
            throw invalid
        }
        return trimmed
    }

    private static func languageTag(_ raw: Any) throws -> String {
        guard let tag = raw as? String,
              tag.range(of: "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$", options: .regularExpression) != nil else { throw invalid }
        return tag
    }

    private static func int(_ args: [String: Any], _ key: String, _ range: ClosedRange<Int>, default value: Int) throws -> Int {
        guard let raw = args[key] else { return value }
        guard let number = number(raw), number == number.rounded(),
              number >= Double(range.lowerBound), number <= Double(range.upperBound) else { throw invalid }
        return Int(number)
    }

    private static func double(_ args: [String: Any], _ key: String, _ range: ClosedRange<Double>, default value: Double) throws -> Double {
        guard let raw = args[key] else { return value }
        guard let number = number(raw), range.contains(number) else { throw invalid }
        return number
    }

    private static func precise(_ args: [String: Any]) throws -> Bool {
        guard let raw = args["accuracy"] else { return false }
        switch raw as? String {
        case "approximate"?: return false
        case "precise"?: return true
        default: throw invalid
        }
    }

    // MARK: Parsers

    static func location(_ args: [String: Any]) throws -> CurrentLocation {
        CurrentLocation(
            precise: try precise(args),
            maxAgeMs: try int(args, "maxAgeMs", 0...600_000, default: 0),
            timeoutMs: try int(args, "timeoutMs", 1_000...30_000, default: 15_000)
        )
    }

    static func watch(_ args: [String: Any]) throws -> Watch {
        Watch(precise: try precise(args), distanceFilter: try double(args, "distanceFilter", 5.0...1_000.0, default: 10))
    }

    static func reminderId(_ args: [String: Any]) throws -> String {
        guard let id = args["id"] as? String,
              id.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil else { throw invalid }
        return id
    }

    /// `title` 1-64 (required, no line breaks); `body` 0-240 (optional, line breaks allowed).
    static func reminder(_ args: [String: Any], now: Date) throws -> Reminder {
        let id = try reminderId(args)
        let title = try text(args["title"], 1...64)
        let body = try args["body"] == nil ? "" : text(args["body"], 0...240, lineBreaks: true)
        guard let rawAt = args["at"], let at = number(rawAt) else { throw invalid }
        let date = Date(timeIntervalSince1970: at / 1_000)
        guard date >= now.addingTimeInterval(60), date <= now.addingTimeInterval(366 * 86_400) else { throw invalid }
        var repeats = "none"
        if let raw = args["repeat"] {
            guard let value = raw as? String, ["none", "daily", "weekly"].contains(value) else { throw invalid }
            repeats = value
        }
        return Reminder(id: id, title: title, body: body, at: date, repeats: repeats)
    }

    static func codeFormats(_ args: [String: Any]) throws -> [String] {
        let all = ["qr", "ean13", "ean8", "upce", "code128", "code39", "pdf417", "aztec", "datamatrix"]
        guard let raw = args["formats"] else { return all }
        guard let formats = raw as? [String], !formats.isEmpty, formats.allSatisfy(all.contains) else { throw invalid }
        return formats
    }

    static func documentPages(_ args: [String: Any]) throws -> Int {
        try int(args, "maxPages", 1...20, default: 10)
    }

    static func handle(_ args: [String: Any]) throws -> String {
        guard let file = args["file"] as? String, !file.isEmpty else { throw invalid }
        return file
    }

    static func languages(_ args: [String: Any]) throws -> [String] {
        guard let raw = args["languages"] else { return [] }
        guard let list = raw as? [Any] else { throw invalid }
        return try list.map(languageTag)
    }

    /// `text` 1-4,000 (line breaks allowed); `language` a BCP-47 tag; `rate` 0.5-2.
    static func speech(_ args: [String: Any]) throws -> Speech {
        let text = try text(args["text"], 1...4_000, lineBreaks: true)
        var language: String?
        if let raw = args["language"] { language = try languageTag(raw) }
        return Speech(text: text, language: language, rate: try double(args, "rate", 0.5...2.0, default: 1))
    }

    static func contactField(_ args: [String: Any]) throws -> String {
        guard let field = args["field"] as? String, field == "phone" || field == "email" else { throw invalid }
        return field
    }

    static func torch(_ args: [String: Any]) throws -> Torch {
        guard let raw = args["on"], let on = boolean(raw) else { throw invalid }
        return Torch(on: on, level: try double(args, "level", 0.1...1.0, default: 1))
    }

    static func sensorType(_ args: [String: Any]) throws -> String {
        guard let type = args["type"] as? String, type == "heading" || type == "motion" else { throw invalid }
        return type
    }

    static func sensor(_ args: [String: Any]) throws -> Sensor {
        Sensor(type: try sensorType(args), intervalMs: try int(args, "intervalMs", 50...1_000, default: 100))
    }

    /// Vision boxes have a bottom-left origin; the contract uses top-left.
    static func topLeftBox(_ rect: CGRect) -> [String: Double] {
        ["x": rect.minX, "y": 1 - rect.maxY, "width": rect.width, "height": rect.height]
    }

    /// The Location value. Optional fields are left out when the fix has no valid value.
    static func locationValue(_ fix: CLLocation, precise: Bool) -> [String: Any] {
        var value: [String: Any] = [
            "latitude": fix.coordinate.latitude,
            "longitude": fix.coordinate.longitude,
            "accuracy": fix.horizontalAccuracy,
            "timestamp": Int(fix.timestamp.timeIntervalSince1970 * 1_000),
            "precise": precise,
        ]
        if fix.verticalAccuracy >= 0 {
            value["altitude"] = fix.altitude
            value["altitudeAccuracy"] = fix.verticalAccuracy
        }
        if fix.speed >= 0 { value["speed"] = fix.speed }
        if fix.course >= 0 { value["course"] = fix.course }
        return value
    }
}
