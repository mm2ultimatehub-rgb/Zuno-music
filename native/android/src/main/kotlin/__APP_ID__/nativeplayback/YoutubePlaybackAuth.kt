/*
 * ArchiveTune (2026)
 * © Rukamori — github.com/rukamori
 * GPL-3.0 License | Adapted for ZUNO Music; see licenses/ARCHIVETUNE-PLAYBACK-NOTICES.txt
 * Do not remove or alter this notice. - Per GPL-3.0 Section 4 & Section 5
 */
package __APP_ID__.nativeplayback

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import moe.rukamori.archivetune.utils.potoken.BotGuardTokenGenerator
import moe.rukamori.archivetune.utils.potoken.PoTokenResult
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

/**
 * Anonymous YouTube playback authentication used by ArchiveTune's MWEB resolver.
 *
 * ArchiveTune obtains visitorData from music.youtube.com/sw.js_data, uses it as
 * the BotGuard content binding, and mints a session/player PoToken pair for
 * youtubei.js. The visitor id is cached locally; per-video PoTokens are cached
 * by the BotGuard minter itself.
 */
object YoutubePlaybackAuth {
    private const val TAG = "ZunoPlaybackAuth"
    private const val PREFS = "zuno_youtube_playback_auth"
    private const val VISITOR_DATA_KEY = "visitor_data"
    private const val VISITOR_DATA_TIME_KEY = "visitor_data_saved_at"
    private const val VISITOR_CACHE_TTL_MS = 24L * 60L * 60L * 1000L
    private const val SW_JS_DATA_URL = "https://music.youtube.com/sw.js_data"
    private const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 16; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val visitorMutex = Mutex()

    @Volatile
    private var memoryVisitorData: String? = null

    @Volatile
    private var memoryVisitorDataSavedAt = 0L

    private val visitorDataPattern = Regex("^C[A-Za-z0-9_-]{20,}$")

    fun initialize(context: Context) {
        BotGuardTokenGenerator.initialize(context.applicationContext)
    }

    /**
     * Returns ArchiveTune's anonymous visitorData session, using the exact
     * sw.js_data endpoint and JSON location used by its YouTube repository.
     */
    suspend fun visitorData(context: Context, forceRefresh: Boolean = false): String =
        visitorMutex.withLock {
            val now = System.currentTimeMillis()
            if (!forceRefresh) {
                memoryVisitorData?.takeIf { now - memoryVisitorDataSavedAt < VISITOR_CACHE_TTL_MS }?.let {
                    return@withLock it
                }
                val preferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                val saved = preferences.getString(VISITOR_DATA_KEY, null)
                val savedAt = preferences.getLong(VISITOR_DATA_TIME_KEY, 0L)
                if (!saved.isNullOrBlank() && now - savedAt < VISITOR_CACHE_TTL_MS) {
                    memoryVisitorData = saved
                    memoryVisitorDataSavedAt = savedAt
                    return@withLock saved
                }
            }

            val request = Request.Builder()
                .url(SW_JS_DATA_URL)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "*/*")
                .header("Accept-Language", "en-US,en;q=0.9")
                .header("Referer", "https://music.youtube.com/")
                .build()

            val body = withContext(Dispatchers.IO) {
                httpClient.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        throw IOException("YouTube visitorData request returned HTTP ${response.code}")
                    }
                    response.body?.string()
                        ?: throw IOException("YouTube visitorData response was empty")
                }
            }

            val value = parseVisitorData(body)
            val savedAt = System.currentTimeMillis()
            memoryVisitorData = value
            memoryVisitorDataSavedAt = savedAt
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(VISITOR_DATA_KEY, value)
                .putLong(VISITOR_DATA_TIME_KEY, savedAt)
                .apply()
            Log.d(TAG, "Obtained anonymous visitorData")
            value
        }

    suspend fun mintTokens(context: Context, videoId: String): Pair<String, PoTokenResult> {
        require(videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) { "A valid YouTube video ID is required." }
        initialize(context)
        var visitor = visitorData(context)
        return try {
            visitor to BotGuardTokenGenerator.mintRequiredToken(videoId, visitor)
        } catch (firstFailure: Exception) {
            Log.w(TAG, "First BotGuard mint failed; refreshing anonymous visitor session", firstFailure)
            BotGuardTokenGenerator.invalidateAll()
            visitor = visitorData(context, forceRefresh = true)
            visitor to BotGuardTokenGenerator.mintRequiredToken(videoId, visitor)
        }
    }

    suspend fun mintPlayerToken(context: Context, videoId: String, visitorData: String): String {
        initialize(context)
        return BotGuardTokenGenerator.mintRequiredToken(videoId, visitorData).playerToken
    }

    /**
     * Used in the resolver's cache identity so a Wi-Fi/mobile/VPN transition
     * cannot reuse a stale HTTP connection pool.
     */
    fun networkIdentity(context: Context): String {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return "unknown"
        val network = manager.activeNetwork ?: return "offline"
        val caps = manager.getNetworkCapabilities(network)
        val link = manager.getLinkProperties(network)
        val transports = listOf(
            NetworkCapabilities.TRANSPORT_WIFI to "wifi",
            NetworkCapabilities.TRANSPORT_CELLULAR to "cell",
            NetworkCapabilities.TRANSPORT_ETHERNET to "ethernet",
            NetworkCapabilities.TRANSPORT_VPN to "vpn",
            NetworkCapabilities.TRANSPORT_BLUETOOTH to "bluetooth",
        ).filter { (type, _) -> caps?.hasTransport(type) == true }
            .joinToString(",") { it.second }
        return listOf(network.toString(), transports, link?.interfaceName.orEmpty()).joinToString("|")
    }

    private fun parseVisitorData(rawBody: String): String {
        val trimmed = rawBody.trimStart('\uFEFF')
        val payload = if (trimmed.startsWith(")]}'")) {
            trimmed.removePrefix(")]}'").trimStart()
        } else {
            trimmed
        }
        val root = JSONArray(payload)

        // ArchiveTune's YouTube.visitorData() reads sw.js_data[0][2] and
        // selects the scalar that matches its visitor-data token pattern.
        val expectedLocation = root.optJSONArray(0)?.optJSONArray(2)
        expectedLocation?.let { values ->
            for (index in 0 until values.length()) {
                val candidate = values.optString(index).trim()
                if (visitorDataPattern.matches(candidate)) return candidate
            }
        }

        // Response layouts occasionally change. Walk the same parsed payload
        // for a strongly-shaped visitorData token before failing closed.
        val candidates = ArrayList<String>()
        collectVisitorCandidates(root, candidates, 0)
        return candidates.maxByOrNull(String::length)
            ?: throw IOException("ArchiveTune visitorData parser found no valid value in sw.js_data")
    }

    private fun collectVisitorCandidates(value: Any?, output: MutableList<String>, depth: Int) {
        if (depth > 12 || value == null || value === JSONObject.NULL) return
        when (value) {
            is String -> {
                val candidate = value.trim()
                if (visitorDataPattern.matches(candidate)) output.add(candidate)
            }
            is JSONArray -> for (index in 0 until value.length()) {
                collectVisitorCandidates(value.opt(index), output, depth + 1)
            }
            is JSONObject -> {
                val keys = value.keys()
                while (keys.hasNext()) collectVisitorCandidates(value.opt(keys.next()), output, depth + 1)
            }
        }
    }
}
