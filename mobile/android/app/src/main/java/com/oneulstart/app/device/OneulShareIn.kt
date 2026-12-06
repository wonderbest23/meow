package com.oneulstart.app.device

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.IntentCompat
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URI
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * 다른 앱에서 공유 받기(공유 시트 → 오늘창업, SEND · SEND_MULTIPLE) — 받은 글 · 사진 · 파일을 앱 캐시 폴더에 잠깐 둔다.
 * 대화 화면(로그인 뒤에만 그려짐)이 takeShared 로 꺼내면 지운다. 보내지 않는다 — 네트워크 없음, 입력칸에 넣는 것까지(보내는 것은 손님).
 * 규칙 · 숫자는 lib/talk/share-in.ts SHARE_IN 한 곳 — 여기 숫자는 따라 적고 scripts/share-in.test.ts 가 같은지 본다.
 *   사진      원본 20MB 까지 읽어 긴 변 1568px JPEG(품질 85)로 줄여 둔다(heic 등도 기기가 풀면 JPEG). 못 풀면 이름 · 크기만
 *   파일      하나 5MB 까지 그대로. 넘으면 이름 · 크기만(웹이 '5MB까지' 한 줄)
 *   모두      읽어 둔 것이 6MB 를 넘는 것부터는 읽지 않고 over 표시(웹이 '모두 6MB까지' 한 줄)
 *   개수      20개까지, 넘는 수는 more 로 센다
 *   두는 시간  한 시간 — 지난 것은 꺼낼 때 · 앱을 열 때 지운다. 새로 받으면 앞의 것을 바꿔 둔다
 *   막는 것   content:// 주소만 읽는다(file:// · 우리 앱 자신의 주소는 버림 — 다른 앱이 우리 앱 안 파일을 입력칸으로 끌어내지 못하게).
 *            최근 앱 목록에서 다시 열 때 같은 공유가 다시 오는 것(FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)은 받지 않는다
 */
object OneulShareIn {
    const val HOLD_MS = 3600000L
    const val IMAGE_RAW_BYTES = 20971520L
    const val FILE_BYTES = 5242880L
    const val TOTAL_BYTES = 6291456L
    const val COUNT = 20
    const val IMAGE_EDGE = 1568
    const val JPEG_QUALITY = 85
    // 글은 입력칸 상한(2000자)보다 넉넉히 둔다 — 자르기와 '글이 길어…' 한 줄은 웹(planSharedIn)이 한 곳에서 한다
    private const val TEXT_CHARS = 20000
    private const val FILE_NAME = "share-in.json"

    /** 대화 화면이 떠 있을 때 웹에 '받았어요' 신호를 보내는 곳(OneulDevicePlugin.load 가 채움) */
    var onArrived: (() -> Unit)? = null

    fun isShare(intent: Intent?): Boolean = intent?.action in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)

    /** 지금 웹 화면이 대화 화면인가 — 그러면 다시 열지 않고(쓰던 글 그대로) 신호만 */
    fun onTalk(url: String?): Boolean {
        val path = try { URI(url ?: return false).path } catch (_: Exception) { return false }
        return path == "/plan/talk" || path == "/plan/talk/"
    }

    /**
     * 공유로 열렸으면 받은 것을 읽어 둔다(무거운 읽기는 뒤 실행 줄에서) — 다 두면 done 을 앱 화면 줄에서 부른다.
     * 공유가 아니면 false(다른 길 — 알림 · 위젯 주소)
     */
    fun receive(context: Context, intent: Intent?, done: () -> Unit): Boolean {
        if (intent == null || !isShare(intent)) return false
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return false
        val texts = texts(intent)
        val uris = uris(intent).filter { safe(context, it) }
        val app = context.applicationContext
        Thread {
            try { save(app, texts, uris, intent.type) } catch (_: Throwable) { }
            android.os.Handler(android.os.Looper.getMainLooper()).post(done)
        }.start()
        return true
    }

    /** 꺼내기 — 한 시간 안이면 받은 것(JSObject), 아니면 null. 어느 쪽이든 기기에서 지운다 */
    fun take(context: Context): JSObject? {
        val file = File(context.cacheDir, FILE_NAME)
        if (!file.exists()) return null
        val raw = try { file.readText() } catch (_: Exception) { null }
        file.delete()
        val json = try { JSObject(raw ?: return null) } catch (_: Exception) { return null }
        val at = json.optLong("at", 0L)
        if (System.currentTimeMillis() - at > HOLD_MS) return null
        return json
    }

    /** 앱을 열 때 — 한 시간 지난 것을 지운다(꺼내지 않은 채 남은 것) */
    fun sweep(context: Context) {
        val file = File(context.cacheDir, FILE_NAME)
        if (file.exists() && System.currentTimeMillis() - file.lastModified() > HOLD_MS) file.delete()
    }

    private fun texts(intent: Intent): List<String> {
        val out = mutableListOf<String>()
        intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.let { out.add(it) }
        val many = try { intent.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT) } catch (_: Exception) { null }
        if (many != null) many.forEach { out.add(it.toString()) }
        else intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.let { out.add(it) }
        return out.map { it.take(TEXT_CHARS) }.filter { it.isNotBlank() }.take(COUNT)
    }

    private fun uris(intent: Intent): List<Uri> {
        val out = mutableListOf<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.let { out.addAll(it) }
        else IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.let { out.add(it) }
        if (out.isEmpty()) intent.clipData?.let { clip -> for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { out.add(it) } }
        return out.distinct()
    }

    /** content:// 이고 우리 앱 자신의 주소가 아닌 것만 */
    private fun safe(context: Context, uri: Uri): Boolean {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
        val authority = uri.authority ?: return false
        return !authority.startsWith(context.packageName)
    }

    private fun save(context: Context, texts: List<String>, uris: List<Uri>, fallbackType: String?) {
        val resolver = context.contentResolver
        val files = JSONArray()
        var kept = 0L
        for (uri in uris.take(COUNT)) {
            val (name, known) = meta(resolver, uri)
            val type = resolver.getType(uri) ?: fallbackType ?: ""
            val entry = JSONObject().put("name", name).put("mediaType", type).put("size", if (known >= 0) known else 0L)
            val data: ByteArray? = if (type.startsWith("image/")) {
                if (known > IMAGE_RAW_BYTES) null else shrink(resolver, uri)
            } else {
                if (known > FILE_BYTES) null else read(resolver, uri, FILE_BYTES)
            }
            if (data != null && kept + data.size > TOTAL_BYTES) {
                entry.put("size", data.size.toLong()).put("over", true)
            } else if (data != null) {
                kept += data.size
                if (type.startsWith("image/")) entry.put("name", jpegName(name)).put("mediaType", "image/jpeg")
                entry.put("size", data.size.toLong()).put("data", Base64.encodeToString(data, Base64.NO_WRAP))
            } else if (known < 0 && !type.startsWith("image/")) {
                entry.put("size", FILE_BYTES + 1)
            }
            files.put(entry)
        }
        val out = JSONObject()
            .put("at", System.currentTimeMillis())
            .put("texts", JSONArray(texts))
            .put("files", files)
            .put("more", max(0, uris.size - COUNT))
        if (texts.isEmpty() && files.length() == 0) return
        // 다 쓴 뒤 이름을 바꿔 한 번에 놓는다 — 대화 화면이 쓰는 도중에 꺼내 반쪽을 읽고 지우는 일이 없게
        val temp = File(context.cacheDir, "$FILE_NAME.part")
        temp.writeText(out.toString())
        if (!temp.renameTo(File(context.cacheDir, FILE_NAME))) temp.delete()
    }

    private fun meta(resolver: ContentResolver, uri: Uri): Pair<String, Long> {
        var name = uri.lastPathSegment ?: "첨부"
        var size = -1L
        try {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameAt = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeAt = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameAt >= 0 && !cursor.isNull(nameAt)) name = cursor.getString(nameAt)
                    if (sizeAt >= 0 && !cursor.isNull(sizeAt)) size = cursor.getLong(sizeAt)
                }
            }
        } catch (_: Exception) { }
        return name.substringAfterLast('/') to size
    }

    /** 상한까지만 읽는다 — 넘으면 null(크기만 남김) */
    private fun read(resolver: ContentResolver, uri: Uri, limit: Long): ByteArray? {
        try {
            resolver.openInputStream(uri)?.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > limit) return null
                    out.write(buffer, 0, count)
                }
                return out.toByteArray()
            }
        } catch (_: Exception) { }
        return null
    }

    /** 사진 → 긴 변 1568px JPEG(85). 안드로이드 9 이상은 ImageDecoder(사진 방향 · heic 반영), 그 아래는 BitmapFactory */
    private fun shrink(resolver: ContentResolver, uri: Uri): ByteArray? = try {
        val bitmap: Bitmap? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val (w, h) = info.size.width to info.size.height
                val scale = IMAGE_EDGE.toFloat() / max(w, h)
                if (scale < 1f) decoder.setTargetSize(max(1, (w * scale).roundToInt()), max(1, (h * scale).roundToInt()))
            }
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            var sample = 1
            while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= IMAGE_EDGE) sample *= 2
            val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
            decoded?.let {
                val scale = IMAGE_EDGE.toFloat() / max(it.width, it.height)
                if (scale < 1f) Bitmap.createScaledBitmap(it, max(1, (it.width * scale).roundToInt()), max(1, (it.height * scale).roundToInt()), true) else it
            }
        }
        bitmap?.let {
            val flat = if (it.hasAlpha()) Bitmap.createBitmap(it.width, it.height, Bitmap.Config.ARGB_8888).also { canvas -> android.graphics.Canvas(canvas).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(it, 0f, 0f, null) } } else it
            ByteArrayOutputStream().use { out -> flat.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out); out.toByteArray() }
        }
    } catch (_: Throwable) { null }

    private fun jpegName(name: String): String = if (Regex("\\.[A-Za-z0-9]{2,5}$").containsMatchIn(name)) name.replace(Regex("\\.[A-Za-z0-9]{2,5}$"), ".jpg") else "$name.jpg"
}
