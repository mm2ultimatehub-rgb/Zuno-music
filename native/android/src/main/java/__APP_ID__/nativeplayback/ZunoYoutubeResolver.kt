package __APP_ID__.nativeplayback

import android.content.Context
import android.net.ConnectivityManager
import android.net.Uri
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiException
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiFailureKind
import __APP_ID__.nativeplayback.potoken.BotGuardTokenGenerator
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiAudioQuality
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiNetworkConfiguration
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiResolutionPriority
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiResolver
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiStreamRequest
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.Proxy
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * Single-flight native YouTube Music resolver shared by playback and downloads.
 *
 * YouTube player configuration and stream URLs are transient. This bridge does
 * not store cookies, credentials, or YouTube Premium offline tokens.
 */
object ZunoYoutubeResolver {
    private const val TAG = "ZunoYoutubeResolver"
    private const val RESOLVE_TIMEOUT_MS = 90_000L
    private const val USER_AGENT =
        "com.google.android.youtube/21.03.36 (Linux; U; Android 16; en_US; ZUNO Music) gzip"

    fun interface Callback {
        fun onResolved(result: JSONObject?, error: String?)
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val resolverLock = Any()
    private val resolveMutex = Mutex()
    private val visitorDataMutex = Mutex()
    private val visitorHttpClient = OkHttpClient.Builder()
        .callTimeout(12, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    @Volatile
    private var cachedVisitorData: String? = null

    @Volatile
    private var resolver: YoutubeiResolver? = null

    private fun getResolver(context: Context): YoutubeiResolver {
        resolver?.let { return it }
        return synchronized(resolverLock) {
            resolver ?: run {
                BotGuardTokenGenerator.initialize(context.applicationContext)
                YoutubeiResolver(
                    context = context.applicationContext,
                    diagnostics = { message -> Log.d(TAG, message) },
                    networkConfigurationProvider = {
                        YoutubeiNetworkConfiguration(
                            proxy = Proxy.NO_PROXY,
                            proxyUsername = null,
                            proxyPassword = null,
                            dns = Dns.SYSTEM,
                            interceptors = emptyList(),
                            networkIdentity = "zuno-native",
                        )
                    },
                ).also {
                    resolver = it
                    scope.launch {
                        runCatching {
                            getVisitorData(context)?.let { visitorData ->
                                BotGuardTokenGenerator.preWarm(visitorData)
                            }
                        }.onFailure { error ->
                            Log.w(TAG, "BotGuard pre-warm failed; playback will use fallback clients", error)
                        }
                    }
                }
            }
        }
    }

    private suspend fun getVisitorData(context: Context): String? =
        visitorDataMutex.withLock {
            cachedVisitorData?.let { return@withLock it }
            val value = withContext(Dispatchers.IO) {
                val request = Request.Builder()
                    .url("https://www.youtube.com/")
                    .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
                    .header("Accept-Language", "en-US,en;q=0.8")
                    .build()
                runCatching {
                    visitorHttpClient.newCall(request).execute().use { response ->
                        if (!response.isSuccessful) return@use null
                        val html = response.body?.string().orEmpty()
                        val patterns = listOf(
                            Regex(""""VISITOR_DATA"\\s*:\\s*"([^"]+)""""),
                            Regex("""\\"VISITOR_DATA\\":\\"([^\\"]+)"""),
                            Regex(""""visitorData"\\s*:\\s*"([^"]+)""""),
                        )
                        patterns.firstNotNullOfOrNull { pattern ->
                            pattern.find(html)?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.length >= 20 }
                        }
                    }
                }.getOrNull()
            }
            if (!value.isNullOrBlank()) cachedVisitorData = value
            value
        }

    private fun validateVideoId(videoId: String): String {
        val normalized = videoId.trim()
        require(normalized.matches(Regex("^[A-Za-z0-9_-]{11}$"))) {
            "YouTube Music video ID geçersiz."
        }
        return normalized
    }

    private suspend fun resolvePayload(context: Context, videoId: String): JSONObject {
        val activeResolver = getResolver(context)
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        val visitorData = getVisitorData(context)
        val poTokens = visitorData?.let { binding ->
            runCatching { BotGuardTokenGenerator.mintToken(videoId, binding) }
                .onFailure { error ->
                    Log.w(TAG, "Could not mint a playback PoToken for $videoId; trying supported fallback clients", error)
                }
                .getOrNull()
        }
        val stream = activeResolver.resolve(
            request = YoutubeiStreamRequest(
                mediaId = videoId,
                quality = YoutubeiAudioQuality.HIGHEST,
                networkMetered = connectivity?.isActiveNetworkMetered ?: false,
                authFingerprint = "zuno-anonymous",
                visitorData = visitorData,
                sessionPoToken = poTokens?.sessionToken,
                videoPoToken = poTokens?.playerToken,
                language = "tr",
                location = "AZ",
                timezone = ZoneId.systemDefault().id,
            ),
            priority = YoutubeiResolutionPriority.FOREGROUND,
        )

        val uri = Uri.parse(stream.url)
        val host = uri.host?.lowercase().orEmpty()
        if (uri.scheme != "https" ||
            (host != "googlevideo.com" && !host.endsWith(".googlevideo.com"))
        ) {
            throw IllegalStateException("YouTube güvenli bir ses akışı döndürmedi.")
        }

        val mimeType = stream.mimeType.substringBefore(';').trim().lowercase()
        if (!mimeType.startsWith("audio/")) {
            throw IllegalStateException("YouTube ses yerine desteklenmeyen bir biçim döndürdü.")
        }

        val headers = JSONObject()
        stream.requestHeaders.forEach { (name, value) -> headers.put(name, value) }
        return JSONObject()
            .put("url", stream.url)
            .put("mimeType", mimeType)
            .put("bitrate", stream.bitrate)
            .put("userAgent", USER_AGENT)
            .put("requestHeaders", headers)
            .put("expiresAtMs", stream.expiresAtMs)
            .put("contentLength", stream.contentLength)
    }

    /**
     * YouTube stream URLs and player sessions are short-lived. If a resolution
     * fails, invalidate the cached player session and make one clean foreground
     * attempt instead of surfacing a transient failure immediately.
     */
    private suspend fun resolveWithRecovery(context: Context, videoId: String): JSONObject {
        var lastFailure: Exception? = null
        repeat(2) { attempt ->
            try {
                return resolvePayload(context, videoId)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                lastFailure = failure
                if (attempt == 0) {
                    Log.w(TAG, "Stream resolution failed; refreshing YouTube resolver session for $videoId", failure)
                    if (failure is YoutubeiException && failure.kind == YoutubeiFailureKind.PO_TOKEN) {
                        runCatching { BotGuardTokenGenerator.invalidateAll() }
                            .onFailure(failure::addSuppressed)
                    }
                    try {
                        getResolver(context).invalidateSessions()
                    } catch (refreshFailure: Exception) {
                        failure.addSuppressed(refreshFailure)
                    }
                    delay(300L)
                }
            }
        }
        throw lastFailure ?: IllegalStateException("YouTube Music ses akışı çözümlenemedi.")
    }

    @JvmStatic
    fun resolve(context: Context, videoId: String, callback: Callback) {
        val normalizedId = try {
            validateVideoId(videoId)
        } catch (error: Exception) {
            callback.onResolved(null, error.message ?: "YouTube Music video ID geçersiz.")
            return
        }

        scope.launch {
            try {
                val result = withTimeout(RESOLVE_TIMEOUT_MS) {
                    resolveMutex.withLock { resolveWithRecovery(context, normalizedId) }
                }
                withContext(Dispatchers.Main) {
                    callback.onResolved(result, null)
                }
            } catch (error: Exception) {
                Log.w(TAG, "Native stream resolution failed for $normalizedId", error)
                val message = error.message?.takeIf { it.isNotBlank() }
                    ?: "YouTube Music ses akışı çözümlenemedi."
                withContext(Dispatchers.Main) {
                    callback.onResolved(null, message)
                }
            }
        }
    }

    /**
     * Resolve a fresh URL when Media3 recreates a queued downloader after
     * process death or expiry of the previously resolved Google Video URL.
     */
    @JvmStatic
    fun resolveBlocking(context: Context, videoId: String): JSONObject {
        val normalizedId = validateVideoId(videoId)
        return runBlocking(Dispatchers.IO) {
            withTimeout(RESOLVE_TIMEOUT_MS) {
                resolveMutex.withLock { resolveWithRecovery(context, normalizedId) }
            }
        }
    }
}
