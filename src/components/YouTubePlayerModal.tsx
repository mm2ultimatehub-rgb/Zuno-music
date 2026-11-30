import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Maximize2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import type { YouTubeVideo } from '../utils/youtubeMusicApi';
import { useTranslation } from '../utils/i18n';

interface YouTubePlayerModalProps {
  video: YouTubeVideo | null;
  onStop: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onPlaybackStateChange?: (playing: boolean) => void;
}

const YOUTUBE_ORIGIN = 'https://www.youtube.com';

export const YouTubePlayerModal: React.FC<YouTubePlayerModalProps> = ({ video, onStop, onPrevious, onNext, onPlaybackStateChange }) => {
  const tr = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playbackStateChangeRef = useRef(onPlaybackStateChange);
  playbackStateChangeRef.current = onPlaybackStateChange;
  const [expanded, setExpanded] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playerError, setPlayerError] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [backgroundPaused, setBackgroundPaused] = useState(false);

  const sendPlayerCommand = useCallback((func: 'playVideo' | 'pauseVideo') => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args: [] }),
      YOUTUBE_ORIGIN
    );
  }, []);

  useEffect(() => {
    if (!video) return;
    setIsPlaying(false);
    playbackStateChangeRef.current?.(false);
    setPlayerError(false);
    setAutoplayBlocked(false);
    setBackgroundPaused(false);
    setExpanded(true);

    const handlePlayerMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_ORIGIN || event.source !== iframeRef.current?.contentWindow) return;
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (!data || typeof data !== 'object') return;
      const message = data as { event?: string; info?: { playerState?: number }; infoDelivery?: { playerState?: number }; data?: number };
      if (message.event === 'onError') {
        setIsPlaying(false);
        playbackStateChangeRef.current?.(false);
        setPlayerError(true);
        setAutoplayBlocked(false);
        return;
      }
      if (message.event === 'onAutoplayBlocked') {
        setIsPlaying(false);
        playbackStateChangeRef.current?.(false);
        setAutoplayBlocked(true);
        return;
      }
      const state = message.infoDelivery?.playerState ?? message.info?.playerState ?? message.data;
      if (state === 1) { setIsPlaying(true); playbackStateChangeRef.current?.(true); setAutoplayBlocked(false); }
      if (state === 2 || state === 0) { setIsPlaying(false); playbackStateChangeRef.current?.(false); }
    };

    window.addEventListener('message', handlePlayerMessage);
    return () => window.removeEventListener('message', handlePlayerMessage);
  }, [video?.videoId, video?.playlistId]);

  useEffect(() => {
    if (!video) return;

    let disposed = false;
    let appStateListener: PluginListenerHandle | null = null;
    const pauseForBackground = () => {
      sendPlayerCommand('pauseVideo');
      setIsPlaying(false);
      playbackStateChangeRef.current?.(false);
      setBackgroundPaused(true);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') pauseForBackground();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) pauseForBackground();
    }).then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        appStateListener = handle;
      }
    }).catch(() => {
      // The document visibility listener remains available on web builds.
    });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (appStateListener) void appStateListener.remove();
    };
  }, [video?.videoId, video?.playlistId, sendPlayerCommand]);

  const openInYouTubeMusic = async () => {
    if (!video) return;
    const url = video.playlistId
      ? 'https://music.youtube.com/playlist?list=' + encodeURIComponent(video.playlistId)
      : 'https://music.youtube.com/watch?v=' + encodeURIComponent(video.videoId);

    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      try {
        const result = await AppLauncher.openUrl({ url });
        if (result.completed) return;
      } catch {
        // Fall back to the normal browser link below.
      }
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (!video || (!video.videoId && !video.playlistId)) return null;

  const embedPath = video.playlistId
    ? '/embed/videoseries?list=' + encodeURIComponent(video.playlistId)
    : '/embed/' + encodeURIComponent(video.videoId);
  const embedUrl = YOUTUBE_ORIGIN + embedPath
    + (embedPath.includes('?') ? '&' : '?')
    + 'autoplay=1&playsinline=1&controls=1&rel=0&enablejsapi=1&origin='
    + encodeURIComponent(window.location.origin);

  const togglePlayback = () => {
    const next = !isPlaying;
    sendPlayerCommand(next ? 'playVideo' : 'pauseVideo');
  };

  return (
    <>


      <div className={expanded
        ? 'fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/85 p-3 backdrop-blur-xl sm:p-6'
        : 'pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom,0px)+98px)] right-3 z-[45] w-[236px] overflow-hidden rounded-2xl border border-white/15 bg-[#080a0f] text-white shadow-2xl'}
        role={expanded ? 'dialog' : undefined}
        aria-modal={expanded ? true : undefined}
        aria-label={expanded ? tr("YouTube oynatıcı") : tr("Küçük YouTube oynatıcısı")}
      >
        <div className={expanded
          ? 'w-full max-w-3xl overflow-hidden rounded-3xl border border-white/10 bg-[#0d1119] text-white shadow-2xl'
          : 'w-full overflow-hidden bg-black'}>
          {!expanded && (
            <div className="flex h-10 items-center justify-between gap-2 border-b border-white/10 px-2.5">
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{video.title}</span>
              <button type="button" onClick={() => setExpanded(true)} aria-label={tr("YouTube oynatıcısını büyüt")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10">
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={onStop} aria-label={tr("YouTube oynatmayı kapat")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {expanded && (
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <img src={video.thumbnailUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{video.title}</div>
                  <div className="truncate text-xs text-white/55">{video.channelTitle}</div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" aria-label={tr("Mini oynatıcıya küçült")} onClick={() => setExpanded(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
                  <Maximize2 className="h-4 w-4" />
                </button>
                <button type="button" aria-label={tr("Oynatıcıyı kapat")} onClick={onStop} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          <div className={expanded ? 'aspect-video min-h-[200px] w-full bg-black' : 'h-[200px] w-full bg-black'}>
            <iframe
              ref={iframeRef}
              key={video.playlistId || video.videoId}
              src={embedUrl}
              title={video.title}
              className="h-full min-h-[200px] w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen={expanded}
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => {
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: 'listening', id: video.playlistId || video.videoId }),
                  YOUTUBE_ORIGIN
                );
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
                  YOUTUBE_ORIGIN
                );
              }}
            />
          </div>
          {expanded && (
            <div className="space-y-2 px-4 py-3 sm:px-5">
              {autoplayBlocked && (
                <p role="status" className="text-xs text-amber-300">
                  {tr('YouTube otomatik oynatmayı engelledi. Oynatıcıdaki Oynat düğmesine dokun.')}
                </p>
              )}
              {playerError && (
                <p role="alert" className="text-xs text-amber-300">
                  {tr('YouTube oynatıcı bu parçayı başlatamadı. YouTube Music bağlantısını açıp dinlemeyi deneyebilirsin.')}
                </p>
              )}
              {backgroundPaused && (
                <p role="status" className="text-xs text-white/65">
                  {tr('YouTube oynatımı ZUNO arka plana geçtiği için duraklatıldı. Arka planda dinlemek için YouTube Music uygulamasını aç.')}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="block text-xs text-white/55">{tr("Resmî YouTube oynatıcısı · Reklamlar ve yayın hakları YouTube tarafından yönetilir")}</span>
                <button
                  type="button"
                  onClick={() => void openInYouTubeMusic()}
                  className="mt-1 inline-block text-xs font-semibold text-white/80 underline underline-offset-4"
                >
                  {tr("YouTube Music'te aç")}
                </button>
              </div>
              {onPrevious && (
                <button type="button" onClick={onPrevious} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15" aria-label={tr("Önceki parça")}>
                  <SkipBack className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={togglePlayback} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold hover:bg-white/15">
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? tr('Duraklat') : tr('Oynat')}
              </button>
              {onNext && (
                <button type="button" onClick={onNext} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15" aria-label={tr("Sonraki parça")}>
                  <SkipForward className="h-4 w-4" />
                </button>
              )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
