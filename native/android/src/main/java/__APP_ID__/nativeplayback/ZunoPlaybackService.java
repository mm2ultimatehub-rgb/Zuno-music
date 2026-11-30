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

    private boolean isYouTubeContentHost(String hostValue) {
        if (hostValue == null) return false;
        String host = hostValue.toLowerCase(java.util.Locale.ROOT);
        return host.equals("youtube.com") || host.endsWith(".youtube.com")
            || host.equals("youtu.be") || host.endsWith(".youtu.be")
            || host.equals("youtube-nocookie.com") || host.endsWith(".youtube-nocookie.com")
            || host.equals("googlevideo.com") || host.endsWith(".googlevideo.com");
    }

    private boolean isAllowedMediaUri(String value) {
        if (value == null || value.trim().isEmpty()) return false;
        Uri uri = Uri.parse(value);
        if ("https".equalsIgnoreCase(uri.getScheme())) {
            String host = uri.getHost();
            return host != null && !isYouTubeContentHost(host);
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