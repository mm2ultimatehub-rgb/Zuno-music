package __APP_ID__.nativeplayback;

import android.content.Context;
import android.net.Uri;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheDataSink;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.NoOpCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.offline.DefaultDownloadIndex;
import androidx.media3.exoplayer.offline.DefaultDownloaderFactory;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.offline.Downloader;
import androidx.media3.exoplayer.offline.DownloaderFactory;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Persistent Media3 download cache. The UI resolves a fresh short-lived stream
 * immediately before enqueue/retry; this worker transfers it into the shared cache.
 */
public final class ZunoDownloadEngine {
    private static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newFixedThreadPool(2);
    private static volatile StandaloneDatabaseProvider databaseProvider;
    private static volatile SimpleCache downloadCache;
    private static volatile DownloadManager downloadManager;

    private ZunoDownloadEngine() {}

    public static synchronized DownloadManager getDownloadManager(Context context) {
        if (downloadManager != null) return downloadManager;
        Context app = context.getApplicationContext();
        databaseProvider = new StandaloneDatabaseProvider(app);
        downloadCache = new SimpleCache(
            new File(app.getFilesDir(), "zuno-offline-audio"),
            new NoOpCacheEvictor(),
            databaseProvider
        );
        DownloaderFactory resolvingFactory = request -> createDownloader(app, request);
        downloadManager = new DownloadManager(
            app,
            new DefaultDownloadIndex(databaseProvider, "zuno_offline_downloads"),
            resolvingFactory
        );
        downloadManager.setMaxParallelDownloads(2);
        downloadManager.setMinRetryCount(3);
        return downloadManager;
    }

    public static Cache getDownloadCache(Context context) {
        getDownloadManager(context);
        return downloadCache;
    }

    public static DataSource.Factory createPlaybackDataSource(
        Context context,
        String userAgent,
        Map<String, String> headers
    ) {
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
            .setUserAgent(userAgent == null || userAgent.isEmpty()
                ? "ZUNO Music Android" : userAgent)
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(headers == null ? new HashMap<>() : headers);
        return new CacheDataSource.Factory()
            .setCache(getDownloadCache(context))
            .setUpstreamDataSourceFactory(new DefaultDataSource.Factory(context, httpFactory))
            .setCacheWriteDataSinkFactory(null)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
    }

    private static Downloader createDownloader(Context context, DownloadRequest original) {
        try {
            JSONObject payload = new JSONObject(new String(original.data, StandardCharsets.UTF_8));
            JSONObject track = payload.optJSONObject("track");
            JSONObject resolved = payload.optJSONObject("stream");
            if (track == null || resolved == null) {
                throw new IOException("This queued download needs a fresh stream. Open ZUNO Music and retry it.");
            }
            String provider = track.optString("provider");
            if ("youtube-music".equals(provider)) {
                String videoId = track.optString("providerTrackId", "").trim();
                if (!videoId.matches("[A-Za-z0-9_-]{11}") ||
                    !original.id.equals("youtube-music-" + videoId)) {
                    throw new IOException("The queued YouTube track has an invalid video ID.");
                }

                // YouTube media URLs are short-lived. Resolve a new URL whenever
                // Media3 creates a downloader, including after process restoration.
                resolved = ZunoYoutubeResolver.resolveBlocking(context, videoId);
                payload.put("stream", resolved);
            }

            String url = resolved.optString("url", "");
            Uri uri = Uri.parse(url);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
            String mimeType = resolved.optString("mimeType", "").toLowerCase(java.util.Locale.ROOT);
            boolean googleVideoHost =
                host.equals("googlevideo.com") || host.endsWith(".googlevideo.com");
            boolean authorizedYoutubeAudio =
                "youtube-music".equals(provider) &&
                track.optString("providerTrackId", "").matches("[A-Za-z0-9_-]{11}") &&
                original.id.equals("youtube-music-" + track.optString("providerTrackId")) &&
                googleVideoHost && mimeType.startsWith("audio/");
            boolean authorizedAudiusDownload =
                "audius".equals(provider) &&
                track.optBoolean("downloadable", false) &&
                (host.equals("api.audius.co") || host.equals("discoveryprovider.audius.co"));
            if (!(authorizedYoutubeAudio || authorizedAudiusDownload) ||
                !"https".equalsIgnoreCase(uri.getScheme())) {
                throw new IOException(
                    "The offline audio URL did not pass provider and HTTPS validation."
                );
            }

            Map<String, String> requestHeaders = new HashMap<>();
            JSONObject rawHeaders = resolved.optJSONObject("requestHeaders");
            if (rawHeaders != null) {
                Iterator<String> names = rawHeaders.keys();
                while (names.hasNext()) {
                    String name = names.next();
                    String value = rawHeaders.optString(name, "");
                    String lower = name.toLowerCase(java.util.Locale.ROOT);
                    if (name.isEmpty() || value.isEmpty() ||
                        lower.equals("user-agent") || lower.equals("host") ||
                        lower.equals("connection") || lower.equals("content-length") ||
                        name.indexOf('\r') >= 0 || name.indexOf('\n') >= 0 ||
                        value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
                        continue;
                    }
                    requestHeaders.put(name, value);
                }
            }
            String userAgent = resolved.optString("userAgent", "ZUNO Music Android");
            DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(userAgent)
                .setAllowCrossProtocolRedirects(true)
                .setDefaultRequestProperties(requestHeaders);
            DataSource.Factory upstream = new DefaultDataSource.Factory(context, httpFactory);
            CacheDataSource.Factory cacheFactory = new CacheDataSource.Factory()
                .setCache(getDownloadCache(context))
                .setUpstreamDataSourceFactory(upstream)
                .setCacheWriteDataSinkFactory(
                    new CacheDataSink.Factory()
                        .setCache(getDownloadCache(context))
                        .setBufferSize(256 * 1024)
                )
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);

            DownloadRequest freshRequest = new DownloadRequest.Builder(original.id, uri)
                .setMimeType(resolved.optString("mimeType", "audio/mp4"))
                .setCustomCacheKey(original.customCacheKey == null ? original.id : original.customCacheKey)
                .setData(payload.toString().getBytes(StandardCharsets.UTF_8))
                .build();
            return new DefaultDownloaderFactory(cacheFactory, DOWNLOAD_EXECUTOR)
                .createDownloader(freshRequest);
        } catch (Exception error) {
            throw new IllegalStateException("Could not prepare the refreshed offline audio download.", error);
        }
    }
}