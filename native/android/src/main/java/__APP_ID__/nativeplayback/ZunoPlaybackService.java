package __APP_ID__.nativeplayback;

import android.content.Intent;
import java.io.File;
import android.net.Uri;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.common.PlaybackException;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.Map;

public final class ZunoPlaybackService extends MediaSessionService {
    public static final String ACTION_PLAY = "__APP_ID__.PLAY";
    public static final String ACTION_SET_QUEUE = "__APP_ID__.SET_QUEUE";
    public static final String ACTION_SET_REPEAT = "__APP_ID__.SET_REPEAT";
    public static final String ACTION_SET_SHUFFLE = "__APP_ID__.SET_SHUFFLE";
    public static final String ACTION_PAUSE = "__APP_ID__.PAUSE";
    public static final String ACTION_RESUME = "__APP_ID__.RESUME";
    public static final String ACTION_STOP = "__APP_ID__.STOP";
    private static final String FALLBACK_USER_AGENT = "ZUNO Music Android";

    private static volatile ZunoPlaybackService instance;
    private static volatile String lastPlaybackError = "";
    private ExoPlayer player;
    private MediaSession mediaSession;
    private String playerUserAgent;
    private String playerHeadersKey;
    private final Set<String> attemptedStreamRecoveries = new LinkedHashSet<>();
    private boolean streamRecoveryInProgress;
    private long streamRecoveryGeneration = 0L;
    private String lastObservedMediaId = "";

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    public static void clearLastPlaybackError() {
        lastPlaybackError = "";
    }

    public static String getLastPlaybackError() {
        return lastPlaybackError;
    }

    private void ensurePlayer(String userAgent, String requestHeadersJson) {
        String selectedUserAgent = userAgent == null || userAgent.trim().isEmpty()
            ? FALLBACK_USER_AGENT
            : userAgent.trim();
        Map<String, String> requestHeaders = parseRequestHeaders(requestHeadersJson);
        String selectedHeadersKey = new JSONObject(requestHeaders).toString();
        if (player != null && selectedUserAgent.equals(playerUserAgent)
            && selectedHeadersKey.equals(playerHeadersKey)) return;

        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }

        DataSource.Factory dataSourceFactory =
            ZunoDownloadEngine.createPlaybackDataSource(this, selectedUserAgent, requestHeaders);
        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSourceFactory))
            .build();
        player.addListener(new Player.Listener() {
            @Override
            public void onPlayerError(PlaybackException error) {
                String message = error.getErrorCodeName()
                    + (error.getMessage() == null ? "" : ": " + error.getMessage());
                lastPlaybackError = message;
                Log.e("ZunoPlaybackService", "Media3 could not play the resolved audio stream", error);
                recoverYoutubeStream(error);
            }

            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                String mediaId = mediaItem == null ? "" : mediaItem.mediaId;
                if (!mediaId.equals(lastObservedMediaId)) {
                    // A new track supersedes any in-flight recovery for the old one.
                    if (streamRecoveryInProgress) {
                        streamRecoveryGeneration++;
                        streamRecoveryInProgress = false;
                    }
                    attemptedStreamRecoveries.remove(mediaId);
                    lastObservedMediaId = mediaId;
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    lastPlaybackError = "";
                }
            }
        });
        player.setAudioAttributes(
            new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true
        );
        player.setWakeMode(C.WAKE_MODE_LOCAL);
        mediaSession = new MediaSession.Builder(this, player).build();

        // MediaSessionService observes the player state and manages its own
        // media notification and foreground-service promotion.
        playerUserAgent = selectedUserAgent;
        playerHeadersKey = selectedHeadersKey;
    }

    /**
     * Refresh a rejected YouTube URL once for the current queue item. ArchiveTune
     * uses the same recovery principle: preserve the queue and playback position,
     * invalidate stale stream data, then retry only the affected media item.
     */
    private void recoverYoutubeStream(PlaybackException error) {
        if (player == null || streamRecoveryInProgress) return;
        MediaItem failedItem = player.getCurrentMediaItem();
        if (failedItem == null) return;

        String mediaId = failedItem.mediaId;
        String prefix = "youtube-music-";
        if (mediaId == null || !mediaId.startsWith(prefix)) return;

        String videoId = mediaId.substring(prefix.length());
        if (!videoId.matches("[A-Za-z0-9_-]{11}")) return;

        String errorCode = error.getErrorCodeName();
        if (errorCode == null || !errorCode.startsWith("ERROR_CODE_IO_")) return;
        if (!attemptedStreamRecoveries.add(mediaId)) return;

        while (attemptedStreamRecoveries.size() > 24) {
            String oldest = attemptedStreamRecoveries.iterator().next();
            attemptedStreamRecoveries.remove(oldest);
        }

        if (player.getCurrentMediaItemIndex() < 0) return;
        final long resumePositionMs = Math.max(0L, player.getCurrentPosition());
        final boolean shouldResume = player.getPlayWhenReady();
        final long recoveryGeneration = ++streamRecoveryGeneration;
        streamRecoveryInProgress = true;

        Log.w("ZunoPlaybackService", "Refreshing a failed YouTube stream for " + mediaId
            + " after " + errorCode);

        ZunoYoutubeResolver.resolve(this, videoId, (payload, resolveError) -> {
            if (recoveryGeneration != streamRecoveryGeneration) return;
            streamRecoveryInProgress = false;
            if (player == null) return;
            int currentIndex = player.getCurrentMediaItemIndex();
            if (currentIndex < 0 || currentIndex >= player.getMediaItemCount()) return;
            MediaItem current = player.getCurrentMediaItem();
            if (current == null || !mediaId.equals(current.mediaId)) return;

            if (resolveError != null || payload == null) {
                lastPlaybackError = "Ses bağlantısı yenilenemedi: "
                    + (resolveError == null ? "Bilinmeyen çözümleme hatası." : resolveError);
                Log.w("ZunoPlaybackService", lastPlaybackError);
                return;
            }

            String refreshedUrl = payload.optString("url", "");
            if (!isAllowedMediaUri(refreshedUrl)) {
                lastPlaybackError = "YouTube geçerli bir yenilenmiş ses bağlantısı döndürmedi.";
                return;
            }

            MediaItem refreshedItem = new MediaItem.Builder()
                .setMediaId(mediaId)
                .setUri(Uri.parse(refreshedUrl))
                .setCustomCacheKey(mediaId + "-refresh-" + System.currentTimeMillis())
                .setMediaMetadata(current.mediaMetadata)
                .build();

            player.replaceMediaItem(currentIndex, refreshedItem);
            player.seekTo(currentIndex, resumePositionMs);
            player.prepare();
            if (shouldResume && player.getPlayWhenReady()) {
                player.play();
            }
        });
    }

    private static Map<String, String> parseRequestHeaders(String rawHeaders) {
        Map<String, String> result = new HashMap<>();
        try {
            JSONObject json = new JSONObject(rawHeaders == null ? "{}" : rawHeaders);
            Iterator<String> names = json.keys();
            while (names.hasNext()) {
                String name = names.next();
                String value = json.optString(name, "");
                String normalized = name.toLowerCase(java.util.Locale.ROOT);
                if (name.isEmpty() || value.isEmpty()
                    || name.indexOf('\r') >= 0 || name.indexOf('\n') >= 0
                    || value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0
                    || normalized.equals("user-agent") || normalized.equals("host")
                    || normalized.equals("connection") || normalized.equals("content-length")) continue;
                result.put(name, value);
            }
        } catch (Exception ignored) {
            // Invalid optional headers must not prevent playback.
        }
        return result;
    }

    private boolean isAllowedMediaUri(String value) {
        if (value == null || value.trim().isEmpty()) return false;
        Uri uri = Uri.parse(value);
        if ("https".equalsIgnoreCase(uri.getScheme())) {
            return uri.getHost() != null;
        }
        if (!"file".equalsIgnoreCase(uri.getScheme()) || uri.getPath() == null) return false;
        try {
            File directory = new File(getFilesDir(), "zuno-local-audio").getCanonicalFile();
            File file = new File(uri.getPath()).getCanonicalFile();
            return directory.equals(file.getParentFile())
                && file.getName().endsWith(".audio")
                && file.isFile()
                && file.length() > 0L;
        } catch (Exception error) {
            return false;
        }
    }

    private MediaItem createQueueItem(JSONObject data) {
        String url = data.optString("url", "");
        if (!isAllowedMediaUri(url)) return null;

        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(data.optString("title", "ZUNO Music"))
            .setArtist(data.optString("artist", ""))
            .setAlbumTitle(data.optString("album", ""))
            .setArtworkUri(parseUri(data.optString("artworkUrl", "")))
            .build();
        String mediaId = data.optString("id", url);
        return new MediaItem.Builder()
            .setMediaId(mediaId)
            .setUri(Uri.parse(url))
            .setCustomCacheKey(mediaId)
            .setMediaMetadata(metadata)
            .build();
    }

    private void setQueueFromIntent(Intent intent) {
        if (player == null) return;
        try {
            JSONArray queue = new JSONArray(intent.getStringExtra("queueJson"));
            List<MediaItem> items = new ArrayList<>();
            String currentId = player.getCurrentMediaItem() == null
                ? ""
                : player.getCurrentMediaItem().mediaId;
            int startIndex = Math.max(0, intent.getIntExtra("startIndex", 0));
            boolean currentFound = false;

            for (int index = 0; index < queue.length(); index++) {
                MediaItem item = createQueueItem(queue.getJSONObject(index));
                if (item == null) continue;
                items.add(item);
                if (!currentId.isEmpty() && currentId.equals(item.mediaId)) {
                    startIndex = items.size() - 1;
                    currentFound = true;
                }
            }

            if (items.isEmpty()) return;
            if (!currentFound) startIndex = Math.min(startIndex, items.size() - 1);
            long positionMs = currentFound && player.getPlaybackState() != Player.STATE_ENDED
                ? player.getCurrentPosition()
                : 0L;
            player.setMediaItems(items, startIndex, positionMs);
            player.prepare();
            player.play();
        } catch (Exception ignored) {
            // Keep the already-playing single item if a queue update is malformed.
        }
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        try {
            if (intent != null) {
                String action = intent.getAction();
                if (ACTION_PLAY.equals(action)) {
                    attemptedStreamRecoveries.clear();
                    streamRecoveryGeneration++;
                    streamRecoveryInProgress = false;
                    String url = intent.getStringExtra("url");
                    if (isAllowedMediaUri(url)) {
                        ensurePlayer(intent.getStringExtra("userAgent"), intent.getStringExtra("requestHeaders"));
                        MediaMetadata metadata = new MediaMetadata.Builder()
                            .setTitle(intent.getStringExtra("title"))
                            .setArtist(intent.getStringExtra("artist"))
                            .setAlbumTitle(intent.getStringExtra("album"))
                            .setArtworkUri(parseUri(intent.getStringExtra("artworkUrl")))
                            .build();
                        String mediaId = intent.getStringExtra("id");
                        if (mediaId == null || mediaId.isEmpty()) mediaId = url;
                        MediaItem item = new MediaItem.Builder()
                            .setMediaId(mediaId)
                            .setUri(Uri.parse(url))
                            .setCustomCacheKey(mediaId)
                            .setMediaMetadata(metadata)
                            .build();
                        player.setMediaItem(item);
                        player.prepare();
                        player.play();
                    } else {
                        throw new IllegalArgumentException("The audio URL is invalid or is outside ZUNO private local storage.");
                    }
                } else if (ACTION_SET_QUEUE.equals(action)) {
                    setQueueFromIntent(intent);
                } else if (ACTION_SET_REPEAT.equals(action)) {
                    if (player != null) {
                        String mode = intent.getStringExtra("repeatMode");
                        player.setRepeatMode("one".equals(mode)
                            ? Player.REPEAT_MODE_ONE
                            : ("off".equals(mode) ? Player.REPEAT_MODE_OFF : Player.REPEAT_MODE_ALL));
                    }
                } else if (ACTION_SET_SHUFFLE.equals(action)) {
                    if (player != null) player.setShuffleModeEnabled(intent.getBooleanExtra("enabled", false));
                } else if (ACTION_PAUSE.equals(action)) {
                    if (player != null) player.pause();
                } else if (ACTION_RESUME.equals(action)) {
                    if (player != null) player.play();
                } else if (ACTION_STOP.equals(action)) {
                    attemptedStreamRecoveries.clear();
                    streamRecoveryGeneration++;
                    streamRecoveryInProgress = false;
                    if (player != null) {
                        player.stop();
                        player.clearMediaItems();
                    }
                }
            }
            return super.onStartCommand(intent, flags, startId);
        } catch (RuntimeException error) {
            String message = error.getMessage();
            lastPlaybackError = error.getClass().getSimpleName()
                + (message == null || message.trim().isEmpty() ? "" : ": " + message);
            try {
                if (player != null) {
                    player.pause();
                    player.clearMediaItems();
                    player.release();
                }
            } catch (RuntimeException ignored) {
                // Preserve the original startup failure for the UI.
            }
            player = null;
            try {
                if (mediaSession != null) mediaSession.release();
            } catch (RuntimeException ignored) {
                // The session may already have been released by Media3.
            }
            mediaSession = null;
            playerUserAgent = null;
            playerHeadersKey = null;
            stopSelf(startId);
            return START_NOT_STICKY;
        }
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        // Keep audio alive when Android removes the app task from Recents.
        // isPlaying() can be false during a short rebuffer; playWhenReady stays
        // true while Media3 is still expected to continue playback.
        boolean shouldKeepPlayback =
            isPlaybackOngoing() &&
            player != null &&
            player.getMediaItemCount() > 0 &&
            player.getPlayWhenReady() &&
            player.getPlaybackState() != Player.STATE_IDLE &&
            player.getPlaybackState() != Player.STATE_ENDED;

        if (shouldKeepPlayback) {
            // MediaSessionService has already promoted itself to a media
            // foreground service while playback is ongoing. Do not call the
            // default task-removal handler, which can pause/stop idle sessions.
            return;
        }

        super.onTaskRemoved(rootIntent);
    }

    private static Uri parseUri(String value) {
        return value == null || value.isEmpty() ? null : Uri.parse(value);
    }

    public static ZunoPlaybackService getInstance() {
        return instance;
    }

    @Nullable
    public ExoPlayer getPlayer() {
        return player;
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onDestroy() {
        instance = null;
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}