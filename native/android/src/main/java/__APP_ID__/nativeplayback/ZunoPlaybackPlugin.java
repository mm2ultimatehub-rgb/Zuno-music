package __APP_ID__.nativeplayback;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.ContextCompat;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.offline.Download;
import androidx.media3.exoplayer.offline.DownloadCursor;
import androidx.media3.exoplayer.offline.DownloadIndex;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.offline.DownloadService;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "ZunoPlayback")
public final class ZunoPlaybackPlugin extends Plugin {
    private static final int DOWNLOAD_STOP_REASON_USER = 1;
    private static final ExecutorService DOWNLOAD_QUERY_EXECUTOR =
        Executors.newSingleThreadExecutor();

    private final DownloadManager.Listener downloadListener = new DownloadManager.Listener() {
        @Override
        public void onDownloadChanged(DownloadManager manager, Download download, Exception finalException) {
            JSObject snapshot = downloadSnapshot(download, finalException);
            if (snapshot != null) notifyListeners("downloadChanged", snapshot);
        }

        @Override
        public void onDownloadRemoved(DownloadManager manager, Download download) {
            JSObject removed = new JSObject();
            removed.put("id", download.request.id);
            notifyListeners("downloadRemoved", removed);
        }
    };

    @Override
    public void load() {
        super.load();
        ZunoDownloadEngine.getDownloadManager(getContext()).addListener(downloadListener);
    }

    @PluginMethod
    public void resolveAudio(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        if (videoId.isEmpty()) {
            call.reject("A YouTube Music video ID is required.");
            return;
        }
        ZunoYoutubeResolver.resolve(getContext(), videoId, (result, error) -> {
            if (error != null || result == null) {
                call.reject(error == null ? "Could not resolve the YouTube Music audio stream." : error);
                return;
            }
            try {
                call.resolve(new JSObject(result.toString()));
            } catch (Exception conversionError) {
                call.reject("Could not convert the resolved audio stream response: "
                    + conversionError.getMessage(), conversionError);
            }
        });
    }

    private DownloadRequest buildDownloadRequest(JSONObject track, JSONObject stream) throws Exception {
        String id = track.optString("id", "").trim();
        String url = stream.optString("url", "").trim();
        Uri uri = Uri.parse(url);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
        String provider = track.optString("provider");
        String videoId = track.optString("providerTrackId", "").trim();
        boolean googleVideoHost =
            host.equals("googlevideo.com") || host.endsWith(".googlevideo.com");
        String mimeType = stream.optString("mimeType", "").toLowerCase(java.util.Locale.ROOT);
        boolean authorizedYoutubeAudio =
            "youtube-music".equals(provider) &&
            videoId.matches("[A-Za-z0-9_-]{11}") &&
            id.equals("youtube-music-" + videoId) &&
            googleVideoHost &&
            mimeType.startsWith("audio/");
        boolean authorizedAudiusDownload =
            "audius".equals(provider) &&
            track.optBoolean("downloadable", false) &&
            (host.equals("api.audius.co") || host.equals("discoveryprovider.audius.co"));
        if (!id.matches("[A-Za-z0-9._:-]{1,180}") ||
            !(authorizedYoutubeAudio || authorizedAudiusDownload) ||
            !"https".equalsIgnoreCase(uri.getScheme())) {
            throw new IllegalArgumentException(
                "Only validated YouTube audio streams and provider-authorized Audius tracks can be saved offline."
            );
        }

        JSONObject payload = new JSONObject()
            .put("track", track)
            .put("stream", stream);
        return new DownloadRequest.Builder(id, uri)
            .setMimeType(stream.optString("mimeType", "audio/mp4"))
            .setCustomCacheKey(id)
            .setData(payload.toString().getBytes(StandardCharsets.UTF_8))
            .build();
    }

    @PluginMethod
    public void downloadTrack(PluginCall call) {
        JSONObject track = call.getData().optJSONObject("track");
        JSONObject stream = call.getData().optJSONObject("stream");
        if (track == null || stream == null) {
            call.reject("Track metadata and a freshly resolved audio stream are required.");
            return;
        }
        try {
            DownloadRequest request = buildDownloadRequest(track, stream);
            DownloadService.sendAddDownload(
                getContext(), ZunoDownloadService.class, request, Download.STOP_REASON_NONE, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not queue offline download: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void getDownloads(PluginCall call) {
        final DownloadIndex index =
            ZunoDownloadEngine.getDownloadManager(getContext()).getDownloadIndex();
        DOWNLOAD_QUERY_EXECUTOR.execute(() -> {
            DownloadCursor cursor = null;
            try {
                JSArray items = new JSArray();
                cursor = index.getDownloads(new int[0]);
                while (cursor.moveToNext()) {
                    JSObject snapshot = downloadSnapshot(cursor.getDownload(), null);
                    if (snapshot != null) items.put(snapshot);
                }
                JSObject result = new JSObject();
                result.put("downloads", items);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not read offline downloads: " + error.getMessage(), error);
            } finally {
                if (cursor != null) cursor.close();
            }
        });
    }

    @PluginMethod
    public void pauseDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        if (id.isEmpty()) {
            call.reject("A download ID is required.");
            return;
        }
        try {
            DownloadService.sendSetStopReason(
                getContext(), ZunoDownloadService.class, id, DOWNLOAD_STOP_REASON_USER, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not pause download: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void resumeDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        JSONObject track = call.getData().optJSONObject("track");
        JSONObject stream = call.getData().optJSONObject("stream");
        if (id.isEmpty() || track == null || stream == null || !id.equals(track.optString("id", ""))) {
            call.reject("A matching track and freshly resolved stream are required to resume.");
            return;
        }
        try {
            DownloadRequest request = buildDownloadRequest(track, stream);
            DownloadService.sendAddDownload(
                getContext(), ZunoDownloadService.class, request, Download.STOP_REASON_NONE, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not resume download: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void removeDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        if (id.isEmpty()) {
            call.reject("A download ID is required.");
            return;
        }
        try {
            DownloadService.sendRemoveDownload(
                getContext(), ZunoDownloadService.class, id, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not remove download: " + error.getMessage(), error);
        }
    }

    private JSObject downloadSnapshot(Download download, Exception finalException) {
        try {
            JSONObject payload = new JSONObject(
                new String(download.request.data, StandardCharsets.UTF_8)
            );
            // Older releases stored the track JSON directly; newer requests
            // store track metadata separately from the short-lived stream URL.
            JSONObject track = payload.optJSONObject("track") == null
                ? payload
                : payload.getJSONObject("track");
            JSObject result = new JSObject();
            result.put("id", download.request.id);
            String status;
            switch (download.state) {
                case Download.STATE_COMPLETED: status = "completed"; break;
                case Download.STATE_DOWNLOADING: status = "downloading"; break;
                case Download.STATE_FAILED: status = "error"; break;
                case Download.STATE_STOPPED: status = "paused"; break;
                default: status = "queued"; break;
            }
            float rawProgress = download.getPercentDownloaded();
            int progress = status.equals("completed") ? 100 :
                (rawProgress < 0 ? 0 : Math.max(0, Math.min(99, Math.round(rawProgress))));
            result.put("status", status);
            result.put("progress", progress);
            result.put("downloadedBytes", download.getBytesDownloaded());
            result.put("totalBytes", Math.max(0L, download.contentLength));
            result.put("track", new JSObject(track.toString()));
            if (finalException != null) {
                result.put("errorMessage", finalException.getMessage() == null
                    ? finalException.getClass().getSimpleName() : finalException.getMessage());
            } else if (status.equals("error")) {
                result.put("errorMessage", "Offline download failed (" + download.failureReason + ")");
            }
            return result;
        } catch (Exception ignored) {
            return null;
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("A valid HTTPS audio stream URL is required.");
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(ZunoPlaybackService.ACTION_PLAY)
            .putExtra("id", call.getString("id", ""))
            .putExtra("url", url)
            .putExtra("title", call.getString("title", "ZUNO Music"))
            .putExtra("artist", call.getString("artist", ""))
            .putExtra("album", call.getString("album", ""))
            .putExtra("artworkUrl", call.getString("artworkUrl", ""))
            .putExtra("userAgent", call.getString("userAgent", ""))
            .putExtra("requestHeaders", call.getData().optJSONObject("requestHeaders") == null
                ? "{}" : call.getData().optJSONObject("requestHeaders").toString());
        try {
            ZunoPlaybackService.clearLastPlaybackError();
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not start native playback service: " + error.getMessage());
        }
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSONArray tracks = call.getData().optJSONArray("tracks");
        if (tracks == null || tracks.length() == 0) {
            call.reject("A non-empty native playback queue is required.");
            return;
        }
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.reject("Native playback is not active.");
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(ZunoPlaybackService.ACTION_SET_QUEUE)
            .putExtra("queueJson", tracks.toString())
            .putExtra("startIndex", call.getData().optInt("startIndex", 0));
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not update native queue: " + error.getMessage());
        }
    }

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        sendStringAction(call, ZunoPlaybackService.ACTION_SET_REPEAT,
            "repeatMode", call.getString("mode", "all"));
    }

    @PluginMethod
    public void setShuffleMode(PluginCall call) {
        sendBooleanAction(call, ZunoPlaybackService.ACTION_SET_SHUFFLE,
            "enabled", call.getData().optBoolean("enabled", false));
    }

    @PluginMethod
    public void pause(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_PAUSE);
    }

    @PluginMethod
    public void resume(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_RESUME);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_STOP);
    }

    private void sendAction(PluginCall call, String action) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null) {
            call.resolve();
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class).setAction(action);
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Native playback command failed: " + error.getMessage());
        }
    }

    private void sendStringAction(PluginCall call, String action, String key, String value) {
        sendActionWithExtra(call, new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(action).putExtra(key, value));
    }

    private void sendBooleanAction(PluginCall call, String action, String key, boolean value) {
        sendActionWithExtra(call, new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(action).putExtra(key, value));
    }

    private void sendActionWithExtra(PluginCall call, Intent intent) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Native playback command failed: " + error.getMessage());
        }
    }

    @PluginMethod
    public void seek(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.reject("Native playback is not active.");
            return;
        }
        long positionMs = call.getData().optLong("positionMs", 0L);
        service.getPlayer().seekTo(Math.max(0L, positionMs));
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackRate(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        double requestedRate = call.getData().optDouble("rate", 1.0);
        float rate = (float) Math.max(0.5, Math.min(2.0, requestedRate));
        service.getPlayer().setPlaybackParameters(new PlaybackParameters(rate));
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        double requestedVolume = call.getData().optDouble("volume", 1.0);
        float volume = (float) Math.max(0.0, Math.min(1.0, requestedVolume));
        service.getPlayer().setVolume(volume);
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        ExoPlayer player = service == null ? null : service.getPlayer();
        JSObject state = new JSObject();
        state.put("isServiceCreated", service != null);
        state.put("hasPlayer", player != null);
        state.put("isPlaying", player != null && player.isPlaying());
        state.put("playWhenReady", player != null && player.getPlayWhenReady());
        state.put("isLoading", player != null && player.isLoading());
        state.put("isEnded", player != null && player.getPlaybackState() == Player.STATE_ENDED);
        state.put("isForegroundService", service != null && service.isPlaybackOngoing());
        state.put("positionMs", player == null ? 0L : player.getCurrentPosition());
        long duration = player == null ? 0L : player.getDuration();
        state.put("durationMs", duration < 0L ? 0L : duration);

        JSArray queue = new JSArray();
        if (player != null) {
            for (int index = 0; index < player.getMediaItemCount(); index++) {
                MediaItem queuedItem = player.getMediaItemAt(index);
                MediaMetadata queuedMetadata = queuedItem.mediaMetadata;
                JSObject queuedTrack = new JSObject();
                queuedTrack.put("id", queuedItem.mediaId);
                queuedTrack.put("title", queuedMetadata.title == null ? "" : queuedMetadata.title.toString());
                queuedTrack.put("artist", queuedMetadata.artist == null ? "" : queuedMetadata.artist.toString());
                queuedTrack.put("album", queuedMetadata.albumTitle == null ? "" : queuedMetadata.albumTitle.toString());
                queuedTrack.put("artworkUrl", queuedMetadata.artworkUri == null ? "" : queuedMetadata.artworkUri.toString());
                queue.put(queuedTrack);
            }
        }
        state.put("queue", queue);
        state.put("repeatMode", player == null || player.getRepeatMode() == Player.REPEAT_MODE_ALL
            ? "all"
            : (player.getRepeatMode() == Player.REPEAT_MODE_ONE ? "one" : "off"));
        state.put("shuffleEnabled", player != null && player.getShuffleModeEnabled());

        if (player != null && player.getCurrentMediaItem() != null) {
            MediaItem currentItem = player.getCurrentMediaItem();
            state.put("currentMediaId", currentItem.mediaId);
            MediaMetadata metadata = currentItem.mediaMetadata;
            state.put("currentTitle", metadata.title == null ? "" : metadata.title.toString());
            state.put("currentArtist", metadata.artist == null ? "" : metadata.artist.toString());
            state.put("currentAlbum", metadata.albumTitle == null ? "" : metadata.albumTitle.toString());
            state.put("currentArtworkUrl", metadata.artworkUri == null ? "" : metadata.artworkUri.toString());
        } else {
            state.put("currentMediaId", "");
            state.put("currentTitle", "");
            state.put("currentArtist", "");
            state.put("currentAlbum", "");
            state.put("currentArtworkUrl", "");
        }
        if (player != null && player.getPlayerError() != null) {
            state.put("errorMessage", player.getPlayerError().getMessage());
        } else {
            String startupError = ZunoPlaybackService.getLastPlaybackError();
            if (startupError != null && !startupError.isEmpty()) {
                state.put("errorMessage", startupError);
            }
        }
        call.resolve(state);
    }
}