//
//  Runtime6Bridge.kt
//  Reference skeleton for the Open Mini Apps Runtime 6 contract.
//
//  This file is a starting point for OpenMiniApp for Android. It is not compiled
//  in the Open-Mini-Apps repository. It covers the six Runtime 6 permissions from
//  docs/native-input-bridge.md: launch.context, share.appLink, launch.openApp,
//  files.pick, audio.record and audio.transcribe. Runtime 2-5 operations stay in
//  their own bridges; the host routes each call to the bridge that owns its method.
//
//  It does the parts every host must get right: gating, taps, the foreground
//  rule, argument checks and limits, the one-sheet rule, consent for the
//  microphone, launch context storage, the link format, lifecycle, and the result
//  shapes. Calls into the document picker, MediaRecorder and SpeechRecognizer
//  are marked TODO and return `unavailable` until the host fills them in.
//
//  Requirements:
//  - Construct the bridge in Activity.onCreate, before the activity is STARTED.
//  - Pass the host's approved capability list, the operations the installed
//    package declared, and the app's canonical public page URL.
//  - Pass the LaunchContext from the intent that opened the app. Call
//    `deliverLaunch` from onNewIntent for a handoff while the app is open, after
//    the page has called ready().
//  - Call setActive(false) from onPause, setActive(true) from onResume, close()
//    when the page reloads or the activity finishes, and removeAll() on uninstall.
//

package com.sobabear.openminiapp.runtime6

import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import java.util.Base64
import kotlin.coroutines.cancellation.CancellationException
import org.json.JSONArray
import org.json.JSONObject

class Runtime6Bridge(
    private val activity: ComponentActivity,
    private val appId: String,
    private val appName: String,
    /** The app's canonical public page, e.g. https://sobabear.com/mini-apps/my-app. */
    private val canonicalUrl: String,
    private val approvedCapabilities: Set<String>,
    private val declaredCapabilities: Set<String>,
    /** The LaunchContext from the link, share or handoff that opened the app. */
    launchContext: JSONObject = JSONObject().put("source", "open"),
    /** Return false for an operation this device cannot run (no on-device speech recognizer). */
    private val deviceSupports: (permission: String) -> Boolean = { true },
    /** Opens the target mini-app with the validated LaunchContext; false when it cannot. */
    private val openAppHandler: ((id: String, context: JSONObject) -> Boolean)? = null,
    /** Sends a `launch` event to the page. */
    private val emit: (name: String, payload: JSONObject) -> Unit = { _, _ -> },
) {
    companion object {
        val ALL_CAPABILITIES = setOf(
            "launch.context", "share.appLink", "launch.openApp",
            "files.pick", "audio.record", "audio.transcribe",
        )

        val ALLOWED_TYPES = listOf(
            "application/pdf", "text/plain", "text/csv", "text/markdown", "application/json",
            "image/jpeg", "image/png", "image/webp", "image/heic",
            "audio/mp4", "audio/mpeg", "audio/wav",
        )

        private val APP_ID = Regex("^[a-z][a-z0-9-]{0,30}(\\.[a-z0-9][a-z0-9-]{0,30}){2,4}$")
        private val KEY = Regex("^[A-Za-z0-9_-]{1,32}$")
        private val SEGMENT = Regex("^[A-Za-z0-9._-]{1,32}$")
        private val LANGUAGE = Regex("^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$")

        /** Base64url without padding for the `launch` query parameter. */
        fun encodeBase64Url(bytes: ByteArray): String =
            Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

        fun decodeBase64Url(token: String): ByteArray =
            Base64.getUrlDecoder().decode(token)
    }

    private class Failure(val result: JSONObject) : Exception()

    private var context: JSONObject = JSONObject(launchContext.toString())
    private var sheetOpen = false
    private var active = true
    private var transcribing = false
    private var recording = false

    private data class LinkPayload(val path: String?, val params: JSONObject?)
    private data class AppHandoff(val id: String, val path: String?, val params: JSONObject?) {
        fun context(source: String): JSONObject {
            val out = JSONObject().put("source", source)
            if (path != null) out.put("path", path)
            if (params != null) out.put("params", JSONObject(params.toString()))
            return out
        }
    }
    private data class FilesPick(val types: List<String>, val limit: Int)
    private data class RecordRequest(val maxDurationMs: Int)
    private data class TranscribeRequest(val file: String, val language: String?)

    /** The operations to put in `window.SnapnoteMiniApp.capabilities`. */
    fun capabilities(): List<String> =
        ALL_CAPABILITIES
            .filter { it in approvedCapabilities && it in declaredCapabilities && deviceSupports(it) }
            .sorted()

    // MARK: Entry point

    /**
     * Dispatches one Runtime 6 call. The host routes Runtime 2-5 methods to
     * their bridges and sends this bridge the six Runtime 6 operations.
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
        if (needsForeground(method) && !isForeground()) return denied("foreground_required")
        if (needsTap(method) && !userActivated) return denied("user_action_required")
        return try {
            when (method) {
                "launch.getContext" -> ok(JSONObject(context.toString()))
                "share.appLink" -> appLink(linkPayload(args))
                "launch.openApp" -> openApp(appHandoff(args))
                "files.pick" -> withSheet { pickFiles(filesPick(args)) }
                "audio.record" -> recordAudio(recordRequest(args))
                "audio.transcribe" -> transcribe(transcribeRequest(args))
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

    private fun permissionFor(method: String): String? = when (method) {
        "launch.getContext" -> "launch.context"
        "share.appLink" -> "share.appLink"
        "launch.openApp" -> "launch.openApp"
        "files.pick" -> "files.pick"
        "audio.record" -> "audio.record"
        "audio.transcribe" -> "audio.transcribe"
        else -> null
    }

    /** Opening another app, picking files and recording need a tap. */
    private fun needsTap(method: String): Boolean =
        method == "launch.openApp" || method == "files.pick" || method == "audio.record"

    /**
     * Those three also need the app on screen. Reading the context, building a
     * link and transcribing an existing handle work any time the page runs.
     */
    private fun needsForeground(method: String): Boolean = needsTap(method)

    // MARK: Results

    private fun ok(value: Any = JSONObject()): JSONObject =
        JSONObject().put("status", "ok").put("value", value)

    private fun unsupported(): JSONObject = JSONObject().put("status", "unsupported")
    private fun denied(code: String): JSONObject = JSONObject().put("status", "denied").put("code", code)
    private fun error(code: String): JSONObject = JSONObject().put("status", "error").put("code", code)

    private fun fail(code: String): Nothing = throw Failure(error(code))
    private fun refuse(code: String): Nothing = throw Failure(denied(code))

    private fun isForeground(): Boolean =
        !activity.isFinishing && activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    /**
     * One system sheet at a time: the document picker, the recording screen and
     * the consent dialog all go through here. A second call is `busy`.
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

    // MARK: Launch context and links

    /**
     * Updates the current context for a handoff that arrived while the app is
     * open and emits `launch`. Call only after the page has called ready(), and
     * only for a payload routed to this app.
     */
    fun deliverLaunch(context: JSONObject) {
        this.context = JSONObject(context.toString())
        emit("launch", this.context)
    }

    private fun appLink(payload: LinkPayload): JSONObject {
        val path = payload.path
        val params = payload.params
        if (path == null && (params == null || params.length() == 0)) {
            return ok(JSONObject().put("url", canonicalUrl))
        }
        val body = JSONObject()
        if (path != null) body.put("path", path)
        if (params != null && params.length() > 0) body.put("params", params)
        if (body.length() == 0) return ok(JSONObject().put("url", canonicalUrl))
        val bytes = body.toString().toByteArray(Charsets.UTF_8)
        if (bytes.size > 1024) fail("invalid_argument")
        return ok(JSONObject().put("url", "$canonicalUrl?launch=${encodeBase64Url(bytes)}"))
    }

    private fun openApp(handoff: AppHandoff): JSONObject {
        val opened = openAppHandler?.invoke(handoff.id, handoff.context("app")) ?: false
        if (!opened) fail("unavailable")
        return ok()
    }

    // MARK: Consent

    private fun consentPrefs() = activity.getSharedPreferences("miniapp_consent", 0)

    /**
     * Shows the host's own dialog before the first system microphone prompt.
     * Both answers are remembered per mini-app: after "Don't allow" every call
     * is denied / permission_denied with no dialog until the mini-app's info
     * screen turns the microphone group on ([setConsent]).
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
        // TODO host: an AlertDialog titled with appName saying it will record
        // audio, with Allow and Don't allow, resolved through a CompletableDeferred.
        // No network origins line: a recording app is offline.
        return false
    }

    /**
     * For the mini-app's info screen: turn the microphone group on or off.
     * Turning it off stops an active recording (cancelled) and denies later calls.
     */
    fun setConsent(group: String, allowed: Boolean) {
        consentPrefs().edit().putBoolean("$appId.$group", allowed).apply()
        if (!allowed && group == "microphone" && recording) {
            // TODO host: stop the recording screen and resolve its call cancelled.
            recording = false
        }
    }

    /** Removes remembered consent when the mini-app is uninstalled. */
    fun removeAll() {
        consentPrefs().edit().remove("$appId.microphone").apply()
        // TODO host: delete this app's shared and recorded media handles.
    }

    // MARK: Files

    private suspend fun pickFiles(request: FilesPick): JSONObject {
        // TODO host: ACTION_OPEN_DOCUMENT with EXTRA_ALLOW_MULTIPLE when limit > 1
        // and EXTRA_MIME_TYPES = request.types. Over limit selections ->
        // fail("limit_reached"). Copy chosen content:// URIs into the media handle
        // store as temporary copies; read display name, size, image dimensions or
        // audio duration; enforce 96 MiB per file and the 12-handle / 192 MiB
        // session limits (file_too_large, session_limit). A file type not in
        // request.types -> fail("unsupported_format"). Reply ok({"files": [...]});
        // closing the picker is cancelled.
        return error("unavailable")
    }

    // MARK: Audio

    private suspend fun recordAudio(request: RecordRequest): JSONObject {
        requireConsent("microphone")
        return withSheet {
            recording = true
            try {
                // TODO host: request RECORD_AUDIO; refused -> refuse("permission_denied").
                // Present a recording screen naming the app, with elapsed time, Stop
                // and Cancel. Record AAC in MPEG-4 with MediaRecorder into the media
                // handle store; stop at request.maxDurationMs and reply
                // ok({"file": handle, "mimeType": "audio/mp4", "sizeBytes": n,
                // "durationMs": ms}). Cancel, onPause or audio focus loss -> cancelled
                // and delete the file. A stop before any audio was captured ->
                // fail("unavailable"). Never start a foreground service.
                error("unavailable")
            } finally {
                recording = false
            }
        }
    }

    private suspend fun transcribe(request: TranscribeRequest): JSONObject {
        if (transcribing) fail("busy")
        transcribing = true
        try {
            // TODO host: look the handle up in the media handle store (unknown or
            // foreign -> invalid_argument, non-audio -> wrong_media_type). Use
            // createOnDeviceSpeechRecognizer (API 31+) with EXTRA_AUDIO_SOURCE on
            // API 33+ and EXTRA_PREFER_OFFLINE; when unavailable leave
            // audio.transcribe out of capabilities. Decode the audio handle to
            // 16 kHz mono PCM, map partial/final results to ok({"text": ...,
            // "segments": [{"text": ..., "startMs": ..., "endMs": ...}]}).
            return error("unavailable")
        } finally {
            transcribing = false
        }
    }

    // MARK: Lifecycle

    /** Pause stops an active recording, which resolves cancelled. */
    fun setActive(isActive: Boolean) {
        if (isActive == active) return
        active = isActive
        if (!isActive && recording) {
            // TODO host: stop the recording screen and resolve its call cancelled.
            recording = false
        }
    }

    /** The app closed: clear the launch context; media handles end with the session. */
    fun close() {
        if (recording) {
            // TODO host: stop the recording screen and resolve its call cancelled.
            recording = false
        }
        context = JSONObject().put("source", "open")
    }

    // MARK: Arguments

    private fun invalid(): Nothing = fail("invalid_argument")

    private fun integerArg(args: JSONObject, key: String, range: IntRange, fallback: Int? = null): Int {
        if (!args.has(key)) return fallback ?: invalid()
        val raw = args.opt(key)
        val value = (raw as? Number)?.toDouble() ?: invalid()
        if (!value.isFinite() || value % 1.0 != 0.0) invalid()
        val int = value.toInt()
        if (int !in range || value != int.toDouble()) invalid()
        return int
    }

    private fun textArg(raw: Any?, range: IntRange, lineBreaks: Boolean = false): String {
        val string = raw as? String ?: invalid()
        if (string.length !in range) invalid()
        for (ch in string) {
            val control = ch.code < 0x20 || ch.code == 0x7F
            if (!control) continue
            if (lineBreaks && (ch == '\n' || ch == '\r')) continue
            invalid()
        }
        return string
    }

    private fun pathValue(raw: Any?): String {
        val path = raw as? String ?: invalid()
        if (path.length !in 1..128 || !path.startsWith("/")) invalid()
        val parts = path.substring(1).split('/')
        if (parts.size !in 1..8) invalid()
        for (part in parts) {
            if (part == "." || part == ".." || !SEGMENT.matches(part)) invalid()
        }
        return path
    }

    private fun paramsValue(raw: Any?): JSONObject {
        val source = raw as? JSONObject ?: invalid()
        if (source.length() > 16) invalid()
        val out = JSONObject()
        for (key in source.keys()) {
            if (!KEY.matches(key)) invalid()
            when (val value = source.opt(key)) {
                is String -> {
                    if (value.length > 256) invalid()
                    for (ch in value) if (ch.code < 0x20 || ch.code == 0x7F) invalid()
                    out.put(key, value)
                }
                is Boolean -> out.put(key, value)
                is Number -> {
                    val number = value.toDouble()
                    if (!number.isFinite()) invalid()
                    out.put(key, number)
                }
                else -> invalid()
            }
        }
        return out
    }

    private fun linkPayload(args: JSONObject): LinkPayload {
        val path = if (args.has("path")) pathValue(args.opt("path")) else null
        val params = if (args.has("params")) paramsValue(args.opt("params")) else null
        val body = JSONObject()
        if (path != null) body.put("path", path)
        if (params != null) body.put("params", params)
        if (body.length() > 0 && body.toString().toByteArray(Charsets.UTF_8).size > 1024) invalid()
        return LinkPayload(path, params)
    }

    private fun appHandoff(args: JSONObject): AppHandoff {
        val id = args.opt("id") as? String ?: invalid()
        if (!APP_ID.matches(id) || id == appId) invalid()
        val payload = linkPayload(args)
        return AppHandoff(id, payload.path, payload.params)
    }

    private fun filesPick(args: JSONObject): FilesPick {
        val limit = integerArg(args, "limit", 1..5, fallback = 1)
        val types = if (args.has("types")) {
            val array = args.opt("types") as? JSONArray ?: invalid()
            if (array.length() !in 1..ALLOWED_TYPES.size) invalid()
            val list = ArrayList<String>(array.length())
            for (index in 0 until array.length()) {
                val type = array.opt(index) as? String ?: invalid()
                if (type !in ALLOWED_TYPES || type in list) invalid()
                list.add(type)
            }
            list
        } else {
            ALLOWED_TYPES.sorted()
        }
        return FilesPick(types, limit)
    }

    private fun recordRequest(args: JSONObject): RecordRequest {
        val maxDurationMs = integerArg(args, "maxDurationMs", 1_000..600_000, fallback = 120_000)
        return RecordRequest(maxDurationMs)
    }

    private fun transcribeRequest(args: JSONObject): TranscribeRequest {
        if (!args.has("file")) invalid()
        val file = textArg(args.opt("file"), 1..256)
        var language: String? = null
        if (args.has("language")) {
            val tag = args.opt("language") as? String ?: invalid()
            if (tag.length !in 2..35 || !LANGUAGE.matches(tag)) invalid()
            language = tag
        }
        return TranscribeRequest(file, language)
    }
}
