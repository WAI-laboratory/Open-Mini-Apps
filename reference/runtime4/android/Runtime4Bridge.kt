//
//  Runtime4Bridge.kt
//  Reference implementation for the Open Mini Apps Runtime 4 contract.
//
//  This file is a starting point for OpenMiniApp for Android. It is not compiled
//  in the Open-Mini-Apps repository. Adapt the entry point to the host's
//  existing bridge and keep the result shapes from docs/native-data-bridge.md.
//
//  Requirements:
//  - Construct the bridge in Activity.onCreate, before the activity is STARTED,
//    because it registers activity-result launchers.
//  - Pass the host's approved capability list and the operations the installed
//    package declared. Only the intersection is exposed to JavaScript.
//  - Add the FileProvider shown in reference/runtime4/README.md.
//  - Pass `userActivated` from the host's tap tracking (or from
//    navigator.userActivation.isActive) for the four operations that need it.
//

package com.sobabear.openminiapp.runtime4

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.view.HapticFeedbackConstants
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.util.Base64

class Runtime4Bridge(
    private val activity: ComponentActivity,
    private val appId: String,
    private val appName: String,
    private val approvedCapabilities: Set<String>,
    private val declaredCapabilities: Set<String>,
) {
    companion object {
        val ALL_CAPABILITIES = setOf(
            "files.export", "files.open", "share.compose", "haptics.play",
            "clipboard.read", "storage.local", "storage.secure",
        )

        private const val MAX_FILE_BYTES = 10 * 1024 * 1024
        private const val MAX_SHARE_FILES = 5
        private const val MAX_SHARE_FILE_BYTES = 5 * 1024 * 1024
        private const val MAX_SHARE_TOTAL_BYTES = 15 * 1024 * 1024
        private const val FILE_PROVIDER_SUFFIX = ".runtime4"

        private val ALLOWED_TYPES = mapOf(
            "text/plain" to setOf("txt"),
            "text/csv" to setOf("csv"),
            "application/json" to setOf("json"),
            "text/calendar" to setOf("ics"),
            "text/markdown" to setOf("md"),
            "application/pdf" to setOf("pdf"),
            "image/png" to setOf("png"),
            "image/jpeg" to setOf("jpg", "jpeg"),
            "image/webp" to setOf("webp"),
            "image/gif" to setOf("gif"),
        )
    }

    private val local = Runtime4LocalStorage(activity, appId)
    private val secure = Runtime4SecureStorage(activity, appId)
    private var sheetOpen = false
    private var exportContinuation: CompletableDeferred<Uri?>? = null
    private var openContinuation: CompletableDeferred<Unit>? = null

    private val exportLauncher =
        activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
            exportContinuation?.complete(uri)
            exportContinuation = null
        }

    private val openLauncher =
        activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            openContinuation?.complete(Unit)
            openContinuation = null
        }

    /** The operations to put in `window.SnapnoteMiniApp.capabilities`. */
    fun capabilities(declared: Set<String>): List<String> =
        declared.intersect(approvedCapabilities).intersect(declaredCapabilities).sorted()

    /**
     * Dispatches one Runtime 4 call. Return this JSON object to JavaScript as
     * the resolved value of the bridge Promise.
     */
    suspend fun handle(method: String, args: JSONObject, userActivated: Boolean): JSONObject {
        val permission = permissionFor(method)
        if (permission !in approvedCapabilities || permission !in declaredCapabilities) {
            return unsupported()
        }
        return when {
            method.startsWith("storage.local.") -> withContext(Dispatchers.IO) { handleLocal(method, args) }
            method.startsWith("storage.secure.") -> withContext(Dispatchers.IO) { handleSecure(method, args) }
            method == "haptics.play" -> withContext(Dispatchers.Main) { playHaptic(args) }
            method == "files.export" -> withContext(Dispatchers.Main) { exportFile(args, userActivated) }
            method == "files.open" -> withContext(Dispatchers.Main) { openFile(args, userActivated) }
            method == "share.compose" -> withContext(Dispatchers.Main) { shareCompose(args, userActivated) }
            method == "clipboard.readText" -> withContext(Dispatchers.Main) { readClipboard(userActivated) }
            else -> error("invalid_argument")
        }
    }

    private fun permissionFor(method: String): String = when {
        method.startsWith("storage.local.") -> "storage.local"
        method.startsWith("storage.secure.") -> "storage.secure"
        method == "clipboard.readText" -> "clipboard.read"
        method == "files.export" -> "files.export"
        method == "files.open" -> "files.open"
        method == "share.compose" -> "share.compose"
        method == "haptics.play" -> "haptics.play"
        else -> method
    }

    // MARK: Results

    private fun ok(value: Any = JSONObject()): JSONObject =
        JSONObject().put("status", "ok").put("value", value)

    private fun cancelled(): JSONObject = JSONObject().put("status", "cancelled")

    private fun denied(reason: String): JSONObject =
        JSONObject().put("status", "denied").put("reason", reason)

    private fun error(code: String): JSONObject =
        JSONObject().put("status", "error").put("code", code)

    private fun unsupported(): JSONObject = JSONObject().put("status", "unsupported")

    private fun isForeground(): Boolean =
        !activity.isFinishing && activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    // MARK: Files

    private data class ValidatedFile(val name: String, val mimeType: String, val bytes: ByteArray)

    private sealed class FileResult {
        data class Ok(val file: ValidatedFile) : FileResult()
        data class Failure(val code: String) : FileResult()
    }

    private fun validateFile(args: JSONObject): FileResult {
        if (!args.has("name") || !args.has("mimeType") || !args.has("data")) {
            return FileResult.Failure("invalid_argument")
        }
        val name = args.optString("name")
        val mimeType = args.optString("mimeType")
        val base64 = args.optString("data")
        if (name.length !in 1..128 || name.contains('/') || name.contains('\\') ||
            name.any { it.code < 0x20 || it.code == 0x7F }
        ) {
            return FileResult.Failure("invalid_argument")
        }
        val dot = name.lastIndexOf('.')
        if (dot <= 0) return FileResult.Failure("invalid_argument")
        val extension = name.substring(dot + 1).lowercase()
        val allowed = ALLOWED_TYPES[mimeType] ?: return FileResult.Failure("invalid_argument")
        if (extension !in allowed) return FileResult.Failure("invalid_argument")
        if (base64.length > (MAX_FILE_BYTES * 4 / 3) + 8) return FileResult.Failure("too_large")
        if (!base64.matches(Regex("^[A-Za-z0-9+/]*={0,2}$")) || base64.length % 4 != 0) {
            return FileResult.Failure("invalid_argument")
        }
        val bytes = try {
            Base64.decode(base64, Base64.NO_WRAP)
        } catch (_: IllegalArgumentException) {
            return FileResult.Failure("invalid_argument")
        }
        if (bytes.size > MAX_FILE_BYTES) return FileResult.Failure("too_large")
        return FileResult.Ok(ValidatedFile(name, mimeType, bytes))
    }

    private fun displayName(uri: Uri): String? =
        activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }

    private suspend fun exportFile(args: JSONObject, userActivated: Boolean): JSONObject {
        if (!isForeground()) return denied("foreground_required")
        if (!userActivated) return denied("user_action_required")
        if (sheetOpen) return error("busy")
        val file = when (val result = validateFile(args)) {
            is FileResult.Failure -> return error(result.code)
            is FileResult.Ok -> result.file
        }

        val deferred = CompletableDeferred<Uri?>()
        exportContinuation = deferred
        sheetOpen = true
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = file.mimeType
            putExtra(Intent.EXTRA_TITLE, file.name)
        }
        try {
            exportLauncher.launch(intent)
        } catch (_: Exception) {
            sheetOpen = false
            exportContinuation = null
            return error("unavailable")
        }
        val uri = try {
            deferred.await()
        } finally {
            sheetOpen = false
        }
        if (uri == null) return cancelled()
        return try {
            activity.contentResolver.openOutputStream(uri)?.use { it.write(file.bytes) }
                ?: return error("unavailable")
            ok(JSONObject().put("name", displayName(uri) ?: file.name))
        } catch (_: Exception) {
            error("unavailable")
        }
    }

    private suspend fun openFile(args: JSONObject, userActivated: Boolean): JSONObject {
        if (!isForeground()) return denied("foreground_required")
        if (!userActivated) return denied("user_action_required")
        if (sheetOpen) return error("busy")
        val file = when (val result = validateFile(args)) {
            is FileResult.Failure -> return error(result.code)
            is FileResult.Ok -> result.file
        }

        val directory = File(activity.cacheDir, "runtime4").apply { mkdirs() }
        val target = File(directory, "${UUID.randomUUID()}-${file.name}")
        try {
            target.writeBytes(file.bytes)
        } catch (_: Exception) {
            return error("unavailable")
        }
        val uri = try {
            FileProvider.getUriForFile(activity, "${activity.packageName}$FILE_PROVIDER_SUFFIX", target)
        } catch (_: Exception) {
            target.delete()
            return error("unavailable")
        }
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, file.mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        val deferred = CompletableDeferred<Unit>()
        openContinuation = deferred
        sheetOpen = true
        try {
            openLauncher.launch(intent)
        } catch (_: Exception) {
            sheetOpen = false
            openContinuation = null
            target.delete()
            return error("unavailable")
        }
        try {
            deferred.await()
        } finally {
            sheetOpen = false
            target.delete()
        }
        return ok()
    }

    private fun shareCompose(args: JSONObject, userActivated: Boolean): JSONObject {
        if (!isForeground()) return denied("foreground_required")
        if (!userActivated) return denied("user_action_required")
        if (sheetOpen) return error("busy")

        val text = if (args.has("text") && !args.isNull("text")) args.optString("text") else null
        val url = if (args.has("url") && !args.isNull("url")) args.optString("url") else null
        val rawFiles = args.optJSONArray("files") ?: JSONArray()
        if (text == null && url == null && rawFiles.length() == 0) {
            return error("invalid_argument")
        }
        if (text != null && text.length > 50_000) return error("too_large")
        if (url != null) {
            if (url.length > 2_048 || !url.startsWith("https://")) return error("invalid_argument")
        }
        if (rawFiles.length() > MAX_SHARE_FILES) return error("too_large")

        val files = ArrayList<ValidatedFile>()
        var total = 0
        for (index in 0 until rawFiles.length()) {
            val raw = rawFiles.optJSONObject(index) ?: return error("invalid_argument")
            val file = when (val result = validateFile(raw)) {
                is FileResult.Failure -> return error(result.code)
                is FileResult.Ok -> result.file
            }
            if (file.bytes.size > MAX_SHARE_FILE_BYTES) return error("too_large")
            total += file.bytes.size
            if (total > MAX_SHARE_TOTAL_BYTES) return error("too_large")
            files.add(file)
        }

        val directory = File(activity.cacheDir, "runtime4").apply { mkdirs() }
        val uris = ArrayList<Uri>()
        try {
            for (file in files) {
                val target = File(directory, "${UUID.randomUUID()}-${file.name}")
                target.writeBytes(file.bytes)
                uris.add(FileProvider.getUriForFile(activity, "${activity.packageName}$FILE_PROVIDER_SUFFIX", target))
            }
        } catch (_: Exception) {
            return error("unavailable")
        }

        val body = listOfNotNull(text, url).filter { it.isNotEmpty() }.joinToString("\n")
        val intent = Intent(
            if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND
        ).apply {
            type = when {
                uris.isEmpty() -> "text/plain"
                uris.size == 1 -> files[0].mimeType
                else -> "*/*"
            }
            if (body.isNotEmpty()) putExtra(Intent.EXTRA_TEXT, body)
            if (uris.size == 1) {
                putExtra(Intent.EXTRA_STREAM, uris[0])
                clipData = ClipData.newRawUri("runtime4", uris[0])
            } else if (uris.size > 1) {
                putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
                val clip = ClipData.newRawUri("runtime4", uris[0])
                for (uri in uris.drop(1)) clip.addItem(ClipData.Item(uri))
                clipData = clip
            }
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return try {
            activity.startActivity(Intent.createChooser(intent, appName))
            // Android cannot reliably tell whether the person sent or dismissed
            // the chooser. The contract's `cancelled` is used by iOS; Android
            // reports `ok` once the chooser starts.
            ok()
        } catch (_: Exception) {
            error("unavailable")
        }
    }

    // MARK: Haptics

    private fun playHaptic(args: JSONObject): JSONObject {
        val style = args.optString("style", "")
        val view = activity.window.decorView
        val constant = when (style) {
            "light" -> HapticFeedbackConstants.KEYBOARD_TAP
            "medium" -> HapticFeedbackConstants.VIRTUAL_KEY
            "heavy" -> HapticFeedbackConstants.LONG_PRESS
            "success" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.LONG_PRESS
            "warning", "error" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
            "selection" -> HapticFeedbackConstants.CLOCK_TICK
            else -> return error("invalid_argument")
        }
        view.performHapticFeedback(constant)
        return ok()
    }

    // MARK: Clipboard

    private fun readClipboard(userActivated: Boolean): JSONObject {
        if (!isForeground()) return denied("foreground_required")
        if (!userActivated) return denied("user_action_required")
        val manager = activity.getSystemService(ClipboardManager::class.java)
            ?: return error("unavailable")
        val clip = manager.primaryClip
        if (clip == null || clip.itemCount == 0) {
            return ok(JSONObject().put("text", ""))
        }
        val text = clip.getItemAt(0).coerceToText(activity)?.toString() ?: ""
        if (text.length > 50_000) return error("too_large")
        return ok(JSONObject().put("text", text))
    }

    // MARK: Storage

    private fun key(args: JSONObject): String? {
        val key = args.optString("key", "")
        return if (key.matches(Regex("^[A-Za-z0-9._-]{1,128}$"))) key else null
    }

    private fun handleLocal(method: String, args: JSONObject): JSONObject {
        return try {
            when (method) {
                "storage.local.get" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    ok(JSONObject().put("value", local.get(key) ?: JSONObject.NULL))
                }
                "storage.local.set" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    if (!args.has("value")) return error("invalid_argument")
                    local.set(key, args.optString("value"))
                    ok()
                }
                "storage.local.remove" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    local.remove(key)
                    ok()
                }
                "storage.local.keys" -> ok(JSONObject().put("keys", JSONArray(local.keys())))
                "storage.local.clear" -> {
                    local.clear()
                    ok()
                }
                else -> error("invalid_argument")
            }
        } catch (failure: Runtime4StorageException) {
            error(failure.code)
        } catch (_: Exception) {
            error("unavailable")
        }
    }

    private fun handleSecure(method: String, args: JSONObject): JSONObject {
        return try {
            when (method) {
                "storage.secure.get" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    ok(JSONObject().put("value", secure.get(key) ?: JSONObject.NULL))
                }
                "storage.secure.set" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    if (!args.has("value")) return error("invalid_argument")
                    secure.set(key, args.optString("value"))
                    ok()
                }
                "storage.secure.remove" -> {
                    val key = key(args) ?: return error("invalid_argument")
                    secure.remove(key)
                    ok()
                }
                "storage.secure.clear" -> {
                    secure.clear()
                    ok()
                }
                else -> error("invalid_argument")
            }
        } catch (failure: Runtime4StorageException) {
            error(failure.code)
        } catch (_: Exception) {
            error("unavailable")
        }
    }
}

class Runtime4StorageException(val code: String) : Exception(code)

class Runtime4LocalStorage(context: Context, appId: String) {
    companion object {
        const val MAX_KEYS = 1_024
        const val MAX_VALUE_BYTES = 64 * 1024
        const val MAX_TOTAL_BYTES = 5 * 1024 * 1024
    }

    private val prefs = context.getSharedPreferences("runtime4_local_$appId", Context.MODE_PRIVATE)

    fun get(key: String): String? = prefs.getString(key, null)

    fun set(key: String, value: String) {
        val newBytes = value.toByteArray(Charsets.UTF_8).size
        if (newBytes > MAX_VALUE_BYTES) throw Runtime4StorageException("too_large")
        if (!prefs.contains(key) && prefs.all.size >= MAX_KEYS) {
            throw Runtime4StorageException("quota_exceeded")
        }
        val oldBytes = (prefs.getString(key, null) ?: "").toByteArray(Charsets.UTF_8).size
        val total = prefs.all.values
            .filterIsInstance<String>()
            .sumOf { it.toByteArray(Charsets.UTF_8).size } - oldBytes + newBytes
        if (total > MAX_TOTAL_BYTES) throw Runtime4StorageException("quota_exceeded")
        if (!prefs.edit().putString(key, value).commit()) {
            throw Runtime4StorageException("unavailable")
        }
    }

    fun remove(key: String) {
        if (!prefs.edit().remove(key).commit()) {
            throw Runtime4StorageException("unavailable")
        }
    }

    fun keys(): List<String> = prefs.all.keys.sorted()

    fun clear() {
        if (!prefs.edit().clear().commit()) {
            throw Runtime4StorageException("unavailable")
        }
    }
}

/**
 * Secure storage for Runtime 4: Android Keystore AES-GCM keys wrapping the
 * values, ciphertext in app-private SharedPreferences. The host deletes the
 * preferences and the key when the app is uninstalled.
 */
class Runtime4SecureStorage(context: Context, appId: String) {
    companion object {
        const val MAX_ITEMS = 10
        const val MAX_VALUE_BYTES = 4 * 1024
        private const val KEY_STORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_BYTES = 12
        private const val TAG_BITS = 128
    }

    private val prefs = context.getSharedPreferences("runtime4_secure_$appId", Context.MODE_PRIVATE)
    private val alias = "runtime4_$appId"

    fun get(key: String): String? {
        val stored = prefs.getString(key, null) ?: return null
        return try {
            val packed = Base64.decode(stored, Base64.NO_WRAP)
            if (packed.size <= IV_BYTES) throw Runtime4StorageException("unavailable")
            val iv = packed.copyOfRange(0, IV_BYTES)
            val ciphertext = packed.copyOfRange(IV_BYTES, packed.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (error: Runtime4StorageException) {
            throw error
        } catch (_: Exception) {
            throw Runtime4StorageException("unavailable")
        }
    }

    fun set(key: String, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8)
        if (bytes.size > MAX_VALUE_BYTES) throw Runtime4StorageException("too_large")
        if (!prefs.contains(key) && prefs.all.size >= MAX_ITEMS) {
            throw Runtime4StorageException("quota_exceeded")
        }
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey())
            val ciphertext = cipher.doFinal(bytes)
            val packed = cipher.iv + ciphertext
            val encoded = Base64.encodeToString(packed, Base64.NO_WRAP)
            if (!prefs.edit().putString(key, encoded).commit()) {
                throw Runtime4StorageException("unavailable")
            }
        } catch (error: Runtime4StorageException) {
            throw error
        } catch (_: Exception) {
            throw Runtime4StorageException("unavailable")
        }
    }

    fun remove(key: String) {
        if (!prefs.edit().remove(key).commit()) {
            throw Runtime4StorageException("unavailable")
        }
    }

    fun clear() {
        if (!prefs.edit().clear().commit()) {
            throw Runtime4StorageException("unavailable")
        }
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEY_STORE).apply { load(null) }
        val existing = keyStore.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }
}
