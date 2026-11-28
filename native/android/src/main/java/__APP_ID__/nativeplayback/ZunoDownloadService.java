package __APP_ID__.nativeplayback;

import android.app.Notification;
import android.content.Intent;
import androidx.annotation.Nullable;
import androidx.media3.exoplayer.offline.Download;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadService;
import androidx.media3.exoplayer.scheduler.PlatformScheduler;
import androidx.media3.exoplayer.scheduler.Scheduler;
import __APP_ID__.R;
import java.util.List;

public final class ZunoDownloadService extends DownloadService {
    public static final String CHANNEL_ID = "zuno_offline_downloads";
    private static final int NOTIFICATION_ID = 2002;
    private static final int JOB_ID = 2003;

    public ZunoDownloadService() {
        super(NOTIFICATION_ID, 1000L, CHANNEL_ID, R.string.zuno_downloading, 0);
    }

    @Override
    protected DownloadManager getDownloadManager() {
        return ZunoDownloadEngine.getDownloadManager(this);
    }

    @Nullable
    @Override
    protected Scheduler getScheduler() {
        return new PlatformScheduler(this, JOB_ID);
    }

    @Override
    protected Notification getForegroundNotification(
        List<Download> downloads,
        int notMetRequirements
    ) {
        int active = 0;
        int progress = 0;
        boolean hasProgress = false;
        for (Download download : downloads) {
            if (download.state == Download.STATE_REMOVING) continue;
            active++;
            float value = download.getPercentDownloaded();
            if (value >= 0) {
                progress += Math.round(value);
                hasProgress = true;
            }
        }
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(getString(R.string.zuno_downloading))
            .setContentText(active == 1 ? "1 parça indiriliyor" : active + " parça indiriliyor")
            .setOngoing(true)
            .setShowWhen(false);
        if (active > 0) {
            builder.setProgress(Math.max(1, active * 100), progress, !hasProgress);
        }
        return builder.build();
    }
}