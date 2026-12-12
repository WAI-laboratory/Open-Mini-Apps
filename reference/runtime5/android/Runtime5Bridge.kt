//
//  Runtime5Bridge.kt
//  Reference skeleton for the Open Mini Apps Runtime 5 contract.
//
//  This file is a starting point for OpenMiniApp for Android. It is not compiled
//  in the Open-Mini-Apps repository. It does the parts every host must get
//  right: gating, taps, the foreground rule, argument checks and limits, the
//  one-sheet rule, lifecycle, and the result shapes from
//  docs/native-device-bridge.md. The calls into Android and Google Play
//  services are marked TODO and return `unavailable` until the host fills them in.
//
//  Requirements:
//  - Construct the bridge in Activity.onCreate, before the activity is STARTED,
//    because the real implementation registers activity-result launchers.
//  - Pass the host's approved capability list and the operations the installed
//    package declared. Only the intersection (minus what this device cannot
//    run, such as the scanners without Google Play services) is exposed to
//    JavaScript.
//  - Pass `userActivated` from the host's tap tracking (or from
//    navigator.userActivation.isActive).
//  - Call setActive(false) from onPause and setActive(true) from onResume, and
//    close() when the page reloads or the activity finishes.
//

package com.sobabear.openminiapp.runtime5

import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import kotlin.coroutines.cancellation.CancellationException
import org.json.JSONArray
import org.json.JSONObject

class Runtime5Bridge(
    private val activity: ComponentActivity,
    private val appId: String,
    private val appName: String,
    private val approvedCapabilities: Set<String>,
    private val declaredCapabilities: Set<String>,
    /** The https origins the package declared in `network`, listed on the consent dialog. */
    private val networkOrigins: List<String>,
    /** Return false for an operation this device cannot run (no torch, no Google Play services for a scanner). */
    private val deviceSupports: (permission: String) -> Boolean = { true },
    /** Sends a `location`, `sensor` or `notification` event to the page. */
    private val emit: (name: String, payload: JSONObject) -> Unit = { _, _ -> },
) {
    companion object {
        val ALL_CAPABILITIES = setOf(
            "location.current", "location.watch", "notifications.schedule",
            "scanner.scanCode", "scanner.scanDocument", "text.recognize",
            "speech.speak", "contacts.pick", "torch.set", "sensors.watch",
        )

        private val CODE_FORMATS = listOf(
            "qr", "ean13", "ean8", "upce", "code128", "code39", "pdf417", "aztec", "datamatrix",
        )
        private val ID_PATTERN = Regex("^[A-Za-z0-9_-]{1,64}$")
        private val LANGUAGE_TAG = Regex("^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$")

        private const val MAX_APP_REMINDERS = 16
        private const val MAX_ALL_REMINDERS = 32

        /** 16 pending per mini-app and 32 for all mini-apps. Replacing an existing id does not count as new. */
        fun canSchedule(appPending: Int, allPending: Int, replacing: Boolean): Boolean =
            replacing || (appPending < MAX_APP_REMINDERS && allPending < MAX_ALL_REMINDERS)

        /** ML Kit gives pixel boxes; the contract wants 0-1 with a top-left origin. */
        fun normalizedBox(left: Int, top: Int, right: Int, bottom: Int, width: Int, height: Int): JSONObject =
            JSONObject()
                .put("x", left.toDouble() / width)
                .put("y", top.toDouble() / height)
                .put("width", (right - left).toDouble() / width)
                .put("height", (bottom - top).toDouble() / height)
    }

    private class Failure(val result: JSONObject) : Exception()

    private var sheetOpen = false
    private var active = true
    private var watch: WatchRequest? = null
    private val sensors = HashMap<String, Int>() // type -> intervalMs
    private var torchOn = false

    private data class WatchRequest(val precise: Boolean, val distanceFilter: Double)

    /** The operations to put in `window.SnapnoteMiniApp.capabilities`. */
    fun capabilities(): List<String> =
        ALL_CAPABILITIES
            .filter { it in approvedCapabilities && it in declaredCapabilities && deviceSupports(it) }
            .sorted()

    // MARK: Entry point

    /**
     * Dispatches one Runtime 5 call. Return this JSON object to JavaScript as
     * the resolved value of the bridge Promise.
     */
    suspend fun handle(method: String, args: JSONObject, userActivated: Boolean): JSONObject {
        val permission = permissionFor(method)
        if (permission == null ||
            permission !in approvedCapabilities ||
            permission !in declaredCapabilities ||
            !deviceSupports(permission)
        ) {
            return unsupported()
        }
        if (needsForeground(method, args) && !isForeground()) return denied("foreground_required")
        if (needsTap(method, args) && !userActivated) return denied("user_action_required")
        return try {
            when (method) {
                "location.getCurrent" -> getCurrent(location(args))
                "location.watch" -> startWatch(watchArgs(args))
                "location.stopWatch" -> { stopWatch(forget = true); ok() }
                "notifications.schedule" -> schedule(reminder(args, System.currentTimeMillis()))
                "notifications.cancel" -> cancelReminder(reminderId(args))
                "notifications.list" -> listReminders()
                "scanner.scanCode" -> withSheet { scanCode(codeFormats(args)) }
                "scanner.scanDocument" -> withSheet { scanDocument(documentPages(args)) }
                "text.recognize" -> recognize(handleOf(args), languages(args))
                "speech.speak" -> speak(speech(args))
                "speech.stop" -> { stopSpeech(); ok() }
                "contacts.pick" -> withSheet { pickContact(contactField(args)) }
                "torch.set" -> setTorch(torch(args))
                "sensors.watch" -> startSensor(sensor(args))
                "sensors.stop" -> { stopSensor(sensorType(args), forget = true); ok() }
                else -> unsupported()
            }
        } catch (failure: Failure) {
            failure.result
        } catch (cancelled: CancellationException) {
            // A cancelled coroutine must stay cancelled, never turn into a result.
            throw cancelled
        } catch (_: Exception) {
            error("unavailable")
        }
    }

    /** The permission a method belongs to, or null for an unknown method. */
    private fun permissionFor(method: String): String? = when (method) {
        "location.getCurrent" -> "location.current"
        "location.watch", "location.stopWatch" -> "location.watch"
        "notifications.schedule", "notifications.cancel", "notifications.list" -> "notifications.schedule"
        "scanner.scanCode" -> "scanner.scanCode"
        "scanner.scanDocument" -> "scanner.scanDocument"
        "text.recognize" -> "text.recognize"
        "speech.speak", "speech.stop" -> "speech.speak"
        "contacts.pick" -> "contacts.pick"
        "torch.set" -> "torch.set"
        "sensors.watch", "sensors.stop" -> "sensors.watch"
        else -> null
    }

    /** Taps: the scanners, the contact picker, speech, and the torch only when it turns on. */
    private fun needsTap(method: String, args: JSONObject): Boolean = when (method) {
        "scanner.scanCode", "scanner.scanDocument", "contacts.pick", "speech.speak" -> true
        "torch.set" -> args.opt("on") == true
        else -> false
    }

    /**
     * Foreground: anything that opens system UI, uses hardware or reads
     * location. Stopping, reminders and text recognition work any time.
     */
    private fun needsForeground(method: String, args: JSONObject): Boolean = when (method) {
        "location.getCurrent", "location.watch", "sensors.watch",
        "scanner.scanCode", "scanner.scanDocument", "contacts.pick", "speech.speak" -> true
        "torch.set" -> args.opt("on") == true
        else -> false
    }

    // MARK: Results

    private fun ok(value: Any = JSONObject()): JSONObject =
        JSONObject().put("status", "ok").put("value", value)

    private fun cancelled(): JSONObject = JSONObject().put("status", "cancelled")
    private fun unsupported(): JSONObject = JSONObject().put("status", "unsupported")
    private fun denied(code: String): JSONObject = JSONObject().put("status", "denied").put("code", code)
    private fun error(code: String): JSONObject = JSONObject().put("status", "error").put("code", code)

    private fun fail(code: String): Nothing = throw Failure(error(code))
    private fun refuse(code: String): Nothing = throw Failure(denied(code))

    private fun isForeground(): Boolean =
        !activity.isFinishing && activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    /**
     * One system sheet at a time: the scanners, the contact picker and the
     * consent dialog all go through here. A second call is `busy`.
     */
    private suspend fun withSheet(body: suspend () -> JSONObject): JSONObject {
        if (sheetOpen) fail("busy")
        sheetOpen = true
        try {
            return body()
        } finally {
            sheetOpen = false
        }
    }

    // MARK: Consent

    private fun consentPrefs() = activity.getSharedPreferences("miniapp_consent", 0)

    /**
     * Shows the host's own dialog before the first system prompt for this
     * mini-app and group ("location" or "reminders"). Both answers are
     * remembered: after "Don't allow" every call in the group is
     * `denied: permission_denied` with no dialog, until the person turns access
     * on in the mini-app's info screen ([setConsent]). The dialog names the app,
     * says what it will get, and adds "It can send data to: <origins>" when
     * [networkOrigins] is not empty.
     */
    private suspend fun requireConsent(group: String) {
        val prefs = consentPrefs()
        val key = "$appId.$group"
        if (prefs.contains(key)) {
            if (prefs.getBoolean(key, false)) return
            refuse("permission_denied")
        }
        if (sheetOpen) fail("busy")
        sheetOpen = true
        val allowed = try {
            presentConsentDialog(group)
        } finally {
            sheetOpen = false
        }
        prefs.edit().putBoolean(key, allowed).apply()
        if (!allowed) refuse("permission_denied")
    }

    private suspend fun presentConsentDialog(group: String): Boolean {
        // TODO host: an AlertDialog titled with appName, with Allow and Don't allow,
        // resolved through a CompletableDeferred. Strings come from strings.xml,
        // never a literal host name.
        return false
    }

    /**
     * For the mini-app's info screen: turn a group on or off at any time.
     * Turning reminders off also removes the app's pending reminders.
     */
    fun setConsent(group: String, allowed: Boolean) {
        consentPrefs().edit().putBoolean("$appId.$group", allowed).apply()
        if (!allowed && group == "reminders") {
            // TODO host: cancel this app's AlarmManager alarms and delete its saved schedules.
        }
    }

    /** Removes remembered consent and reminders when the mini-app is uninstalled. */
    fun removeAll() {
        consentPrefs().edit().remove("$appId.location").remove("$appId.reminders").apply()
        // TODO host: cancel this app's AlarmManager alarms and delete its saved schedules.
    }

    // MARK: Location

    private suspend fun getCurrent(request: CurrentLocation): JSONObject {
        requireConsent("location")
        // TODO host: request ACCESS_COARSE_LOCATION (approximate) or both
        // permissions (precise) with RequestMultiplePermissions; refused ->
        // refuse("permission_denied"). Use FusedLocationProviderClient
        // .getCurrentLocation (accept a cached fix no older than request.maxAgeMs,
        // fail("timeout") after request.timeoutMs), or LocationManager when Google
        // Play services is missing. Map the fix with locationValue(...).
        return error("unavailable")
    }

    private suspend fun startWatch(request: WatchRequest): JSONObject {
        requireConsent("location")
        stopWatch(forget = false) // one watch per app: a new call replaces the old one
        watch = request
        // TODO host: authorize as in getCurrent, then requestLocationUpdates with
        // the distance filter. Reply ok once updates start and emit("location", ...).
        // On a permission loss emit one {"error": "permission_denied"} event and
        // stopWatch(forget = true).
        return error("unavailable")
    }

    private fun stopWatch(forget: Boolean) {
        // TODO host: removeLocationUpdates
        if (forget) watch = null
    }

    // MARK: Reminders

    private suspend fun schedule(reminder: Reminder): JSONObject {
        requireConsent("reminders")
        // TODO host: POST_NOTIFICATIONS on API 33+; refused -> refuse("permission_denied").
        // Count this app's saved schedules and everyone's, check canSchedule(...), else
        // fail("limit_reached"). Save the schedule (restored by a BOOT_COMPLETED
        // receiver) and set AlarmManager.setAndAllowWhileIdle. The notification uses
        // the "Mini-app reminders" channel with appName as the subtext, and its tap
        // opens this app's activity and queues the `notification` event.
        return error("unavailable")
    }

    private suspend fun cancelReminder(id: String): JSONObject {
        // TODO host: cancel the alarm and remove the saved schedule for (appId, id).
        return error("unavailable")
    }

    private suspend fun listReminders(): JSONObject {
        // TODO host: this app's saved schedules as {"items": [{id, at, repeat}]}.
        return error("unavailable")
    }

    /** Call when a reminder for this mini-app is tapped and the app is open, after ready(). */
    fun deliverReminderTap(id: String) {
        emit("notification", JSONObject().put("id", id))
    }

    // MARK: Scanners, OCR, contacts

    private suspend fun scanCode(formats: List<String>): JSONObject {
        // TODO host: GmsBarcodeScanning.getClient(activity, options with the formats),
        // startScan(). No CAMERA permission. Success -> ok({text, format}); the person
        // closing it -> cancelled().
        return error("unavailable")
    }

    private suspend fun scanDocument(maxPages: Int): JSONObject {
        // TODO host: GmsDocumentScanning with RESULT_FORMAT_PDF, SCANNER_MODE_FULL and
        // setPageLimit(maxPages), launched with StartIntentSenderForResult. Copy the
        // PDF into the media handle store as application/pdf: ok({file, pageCount}).
        return error("unavailable")
    }

    private suspend fun recognize(file: String, languages: List<String>): JSONObject {
        // TODO host: look the handle up in the media handle store (unknown or foreign ->
        // fail("invalid_argument"), a video -> fail("wrong_media_type")), run ML Kit
        // TextRecognition with the recognizer for `languages` (Latin by default), and
        // map each block with normalizedBox(...).
        return error("unavailable")
    }

    private suspend fun pickContact(field: String): JSONObject {
        // TODO host: ACTION_PICK on ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        // or Email.CONTENT_URI. The result URI carries a row grant, so there is no
        // READ_CONTACTS permission. Query DISPLAY_NAME and NUMBER or ADDRESS:
        // ok({name, value}); backing out -> cancelled().
        return error("unavailable")
    }

    // MARK: Speech, torch, sensors

    private suspend fun speak(speech: Speech): JSONObject {
        stopSpeech() // a new speak replaces the current one (it resolves cancelled)
        // TODO host: TextToSpeech with the language and rate. Resolve ok() from
        // UtteranceProgressListener.onDone and cancelled() from onStop.
        return error("unavailable")
    }

    private fun stopSpeech() {
        // TODO host: TextToSpeech.stop(); the pending speak resolves cancelled.
    }

    private fun setTorch(torch: Torch): JSONObject {
        // TODO host: CameraManager.setTorchMode (turnOnTorchWithStrengthLevel on API 33+).
        // Reply ok({on, level}) with level 1 when strength cannot be set. The camera
        // in use by another app -> fail("unavailable").
        torchOn = torch.on
        return error("unavailable")
    }

    private fun startSensor(sensor: Sensor): JSONObject {
        sensors[sensor.type] = sensor.intervalMs
        // TODO host: SensorManager.registerListener for TYPE_ROTATION_VECTOR (heading and
        // the motion angles) and TYPE_LINEAR_ACCELERATION (motion x, y, z) at the interval.
        // emit("sensor", ...) with the shapes in docs/native-device-bridge.md.
        return error("unavailable")
    }

    private fun stopSensor(type: String, forget: Boolean) {
        // TODO host: unregister that sensor's listener.
        if (forget) sensors.remove(type)
    }

    // MARK: Lifecycle

    /**
     * Pause stops the watch, the sensors, speech and the torch. Resume restarts
     * the watch and the sensors only; speech and the torch stay off.
     */
    fun setActive(isActive: Boolean) {
        if (isActive == active) return
        active = isActive
        if (isActive) {
            // TODO host: restart the location watch with `watch` and every sensor in
            // `sensors` at its interval. Do not ask for anything new.
        } else {
            stopWatch(forget = false)
            sensors.keys.toList().forEach { stopSensor(it, forget = false) }
            stopSpeech()
            if (torchOn) {
                // TODO host: turn the torch off.
                torchOn = false
            }
        }
    }

    /** The page reloaded or the activity finished: end everything and forget the options. */
    fun close() {
        stopWatch(forget = true)
        sensors.keys.toList().forEach { stopSensor(it, forget = true) }
        stopSpeech()
        if (torchOn) {
            // TODO host: turn the torch off.
            torchOn = false
        }
    }

    // MARK: Arguments (every failure is invalid_argument; nothing is coerced)

    private class CurrentLocation(val precise: Boolean, val maxAgeMs: Int, val timeoutMs: Int)
    private class Reminder(val id: String, val title: String, val body: String, val at: Long, val repeat: String)
    private class Speech(val text: String, val language: String?, val rate: Double)
    private class Torch(val on: Boolean, val level: Double)
    private class Sensor(val type: String, val intervalMs: Int)

    /**
     * Text: trimmed, counted in UTF-16 code units (String.length), no control
     * characters. Line breaks pass only where [lineBreaks] is true (reminder
     * body, speech text).
     */
    private fun text(raw: Any?, range: IntRange, lineBreaks: Boolean = false): String {
        val trimmed = (raw as? String ?: fail("invalid_argument")).trim()
        if (trimmed.length !in range) fail("invalid_argument")
        if (trimmed.any { it.isISOControl() && !(lineBreaks && (it == '\n' || it == '\r')) }) fail("invalid_argument")
        return trimmed
    }

    private fun languageTag(raw: Any?): String {
        val tag = raw as? String ?: fail("invalid_argument")
        if (!LANGUAGE_TAG.matches(tag)) fail("invalid_argument")
        return tag
    }

    /** A JSON number. org.json hands booleans back as Boolean, which is not a Number. */
    private fun int(args: JSONObject, key: String, range: IntRange, default: Int): Int {
        if (!args.has(key)) return default
        val value = (args.opt(key) as? Number)?.toDouble() ?: fail("invalid_argument")
        if (value.isNaN() || value != Math.floor(value) || value < range.first || value > range.last) fail("invalid_argument")
        return value.toInt()
    }

    private fun double(args: JSONObject, key: String, range: ClosedFloatingPointRange<Double>, default: Double): Double {
        if (!args.has(key)) return default
        val value = (args.opt(key) as? Number)?.toDouble() ?: fail("invalid_argument")
        if (value.isNaN() || value !in range) fail("invalid_argument")
        return value
    }

    private fun precise(args: JSONObject): Boolean {
        if (!args.has("accuracy")) return false
        return when (args.opt("accuracy")) {
            "approximate" -> false
            "precise" -> true
            else -> fail("invalid_argument") // a number, a boolean, null, another word
        }
    }

    private fun location(args: JSONObject) = CurrentLocation(
        precise(args),
        int(args, "maxAgeMs", 0..600_000, 0),
        int(args, "timeoutMs", 1_000..30_000, 15_000),
    )

    private fun watchArgs(args: JSONObject) =
        WatchRequest(precise(args), double(args, "distanceFilter", 5.0..1_000.0, 10.0))

    private fun reminderId(args: JSONObject): String {
        val id = args.opt("id") as? String ?: fail("invalid_argument")
        if (!ID_PATTERN.matches(id)) fail("invalid_argument")
        return id
    }

    /** `title` 1-64 (required, no line breaks); `body` 0-240 (optional, line breaks allowed). */
    private fun reminder(args: JSONObject, nowMs: Long): Reminder {
        val id = reminderId(args)
        val title = text(args.opt("title"), 1..64)
        val body = if (args.has("body")) text(args.opt("body"), 0..240, lineBreaks = true) else ""
        val at = (args.opt("at") as? Number)?.toDouble() ?: fail("invalid_argument")
        if (at.isNaN() || at < nowMs + 60_000.0 || at > nowMs + 366.0 * 86_400_000.0) fail("invalid_argument")
        val repeat = if (args.has("repeat")) args.opt("repeat") as? String ?: fail("invalid_argument") else "none"
        if (repeat !in listOf("none", "daily", "weekly")) fail("invalid_argument")
        return Reminder(id, title, body, at.toLong(), repeat)
    }

    private fun codeFormats(args: JSONObject): List<String> {
        if (!args.has("formats")) return CODE_FORMATS
        val list = args.opt("formats") as? JSONArray ?: fail("invalid_argument")
        val formats = (0 until list.length()).map { list.opt(it) as? String ?: fail("invalid_argument") }
        if (formats.isEmpty() || !formats.all { it in CODE_FORMATS }) fail("invalid_argument")
        return formats
    }

    private fun documentPages(args: JSONObject): Int = int(args, "maxPages", 1..20, 10)

    private fun handleOf(args: JSONObject): String {
        val file = args.opt("file") as? String ?: fail("invalid_argument")
        if (file.isEmpty()) fail("invalid_argument")
        return file
    }

    private fun languages(args: JSONObject): List<String> {
        if (!args.has("languages")) return emptyList()
        val list = args.opt("languages") as? JSONArray ?: fail("invalid_argument")
        return (0 until list.length()).map { languageTag(list.opt(it)) }
    }

    /** `text` 1-4,000 (line breaks allowed); `language` a BCP-47 tag; `rate` 0.5-2. */
    private fun speech(args: JSONObject): Speech {
        val text = text(args.opt("text"), 1..4_000, lineBreaks = true)
        val language = if (args.has("language")) languageTag(args.opt("language")) else null
        return Speech(text, language, double(args, "rate", 0.5..2.0, 1.0))
    }

    private fun contactField(args: JSONObject): String {
        val field = args.opt("field") as? String ?: fail("invalid_argument")
        if (field != "phone" && field != "email") fail("invalid_argument")
        return field
    }

    private fun torch(args: JSONObject): Torch {
        val on = args.opt("on") as? Boolean ?: fail("invalid_argument")
        return Torch(on, double(args, "level", 0.1..1.0, 1.0))
    }

    private fun sensorType(args: JSONObject): String {
        val type = args.opt("type") as? String ?: fail("invalid_argument")
        if (type != "heading" && type != "motion") fail("invalid_argument")
        return type
    }

    private fun sensor(args: JSONObject) = Sensor(sensorType(args), int(args, "intervalMs", 50..1_000, 100))

    /** The Location value. Optional fields are left out when the fix has no valid value. */
    @Suppress("unused")
    private fun locationValue(
        latitude: Double,
        longitude: Double,
        accuracy: Float,
        timestampMs: Long,
        precise: Boolean,
        altitude: Double? = null,
        altitudeAccuracy: Float? = null,
        speed: Float? = null,
        course: Float? = null,
    ): JSONObject {
        val value = JSONObject()
            .put("latitude", latitude)
            .put("longitude", longitude)
            .put("accuracy", accuracy.toDouble())
            .put("timestamp", timestampMs)
            .put("precise", precise)
        if (altitude != null) value.put("altitude", altitude)
        if (altitudeAccuracy != null) value.put("altitudeAccuracy", altitudeAccuracy.toDouble())
        if (speed != null) value.put("speed", speed.toDouble())
        if (course != null) value.put("course", course.toDouble())
        return value
    }
}
