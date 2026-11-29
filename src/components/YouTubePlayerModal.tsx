import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Maximize2, Minimize2, Pause, Play, SkipBack, SkipForward, X, Youtube } from 'lucide-react';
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

export const YouTubePlayerModal: React.FC<YouTubePlayerModalProps> = ({
  video,
  onStop,
  onPrevious,
  onNext,
  onPlaybackStateChange,
}) => {
  const tr = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playerError, setPlayerError] = useState<number | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const reportPlayback = useCallback((playing: boolean) => {
    setIsPlaying(playing);
    onPlaybackStateChange?.(playing);
  }, [onPlaybackStateChange]);

  const sendPlayerCommand = useCallback((func: 'playVideo' | 'pauseVideo') => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args: [] }),
      YOUTUBE_ORIGIN
    );
  }, []);

  useEffect(() => {
    if (!video) return;
    reportPlayback(false);
    setPlayerError(null);
    setAutoplayBlocked(false);
    setExpanded(true);

    const handlePlayerMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_ORIGIN || event.source !== iframeRef.current?.contentWindow) return;
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (!data || typeof data !== 'object') return;
      const message = data as {
        event?: string;
        info?: { playerState?: number };
        infoDelivery?: { playerState?: number };
        data?: number;
      };

      if (message.event === 'onError') {
        const code = typeof message.data === 'number' ? message.data : 0;
        setPlayerError(code);
        setAutoplayBlocked(false);
        reportPlayback(false);
        return;
      }
      if (message.event === 'onAutoplayBlocked') {
        setAutoplayBlocked(true);
        reportPlayback(false);
        return;
      }

      const state = message.infoDelivery?.playerState ?? message.info?.playerState ?? message.data;
      if (state === 1) {
        setPlayerError(null);
        setAutoplayBlocked(false);
        reportPlayback(true);
      } else if (state === 2 || state === 0) {
        reportPlayback(false);
      }
    };

    window.addEventListener('message', handlePlayerMessage);
    return () => window.removeEventListener('message', handlePlayerMessage);
  }, [video?.videoId, reportPlayback]);

  // YouTube's embedded player is not a background-audio service. Pause it when
  // ZUNO becomes hidden or Android reports that the app has moved to background.
  useEffect(() => {
    if (!video) return;
    let active = true;
    let removeNativeListener: (() => void) | null = null;

    const pauseWhenHidden = () => {
      if (!document.hidden) return;
      sendPlayerCommand('pauseVideo');
      reportPlayback(false);
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);

    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        sendPlayerCommand('pauseVideo');
        reportPlayback(false);
      }
    }).then((listener) => {
      if (active) removeNativeListener = () => { void listener.remove(); };
      else void listener.remove();
    }).catch(() => undefined);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      removeNativeListener?.();
    };
  }, [video?.videoId, sendPlayerCommand, reportPlayback]);

  if (!video) return null;

  const embedUrl = YOUTUBE_ORIGIN + '/embed/'
    + encodeURIComponent(video.videoId)
    + '?autoplay=1&playsinline=1&controls=1&rel=0&enablejsapi=1&fs=1&origin='
    + encodeURIComponent(window.location.origin);

  const togglePlayback = () => {
    sendPlayerCommand(isPlaying ? 'pauseVideo' : 'playVideo');
  };

  const playerFrame = (
    <div className={expanded ? 'aspect-video w-full bg-black' : 'h-[200px] w-full bg-black'}>
      <iframe
        ref={iframeRef}
        key={video.videoId}
        src={embedUrl}
        title={video.title}
        className="h-full w-full"
        style={{ minWidth: 200, minHeight: 200 }}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen={expanded}
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'listening', id: video.videoId }),
            YOUTUBE_ORIGIN
          );
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
            YOUTUBE_ORIGIN
          );
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }),
            YOUTUBE_ORIGIN
          );
        }}
      />
    </div>
  );

  if (expanded) {
    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/90 p-3 text-white backdrop-blur-xl sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={tr('YouTube oynatıcı')}
      >
        <div className="w-full max-w-3xl overflow-hidden rounded-3xl border border-white/10 bg-[#0d1119] shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src={video.thumbnailUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{video.title}</div>
                <div className="truncate text-xs text-white/55">{video.channelTitle} · YouTube</div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" aria-label={tr('Mini oynatıcıya küçült')} onClick={() => setExpanded(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
                <Minimize2 className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tr('Oynatıcıyı kapat')} onClick={onStop} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          {playerFrame}
          <div className="space-y-3 px-4 py-3 sm:px-5">
            {autoplayBlocked && (
              <p role="status" className="text-xs text-amber-300">
                {tr('YouTube otomatik oynatmayı engelledi. Video içindeki Oynat düğmesine dokun.')}
              </p>
            )}
            {playerError !== null && (
              <p role="alert" className="text-xs text-amber-300">
                {tr('YouTube oynatıcısı bu videoyu açamadı. YouTube içindeki hesabını doğrula veya videoyu YouTube Music’te aç.')}
                {playerError > 0 ? ' (' + playerError + ')' : ''}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="block text-xs text-white/55">
                  {tr('Resmî YouTube oynatıcısı · YouTube kontrolleri, reklamları ve yayın koşulları korunur.')}
                </span>
                <a
                  href={'https://music.youtube.com/watch?v=' + encodeURIComponent(video.videoId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block text-xs font-semibold text-white/80 underline underline-offset-4"
                >
                  {tr("YouTube Music'te aç")}
                </a>
              </div>
              {onPrevious && (
                <button type="button" onClick={onPrevious} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15" aria-label={tr('Önceki parça')}>
                  <SkipBack className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={togglePlayback} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold hover:bg-white/15">
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? tr('Duraklat') : tr('Oynat')}
              </button>
              {onNext && (
                <button type="button" onClick={onNext} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/15" aria-label={tr('Sonraki parça')}>
                  <SkipForward className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Keep the official player fully visible and at least 200px high when docked.
  // A tiny audio-only pill would hide the audiovisual player and is not used.
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[48] flex justify-center px-3"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 88px)' }}
      role="region"
      aria-label={tr('YouTube küçük oynatıcı')}
    >
      <div className="pointer-events-auto w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-[#0b0e15] text-white shadow-2xl ring-1 ring-inset ring-white/10">
        <div className="flex h-10 items-center gap-2 px-3">
          <Youtube className="h-4 w-4 shrink-0 text-red-500" />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold">{video.title}</span>
          <button type="button" onClick={() => setExpanded(true)} aria-label={tr('YouTube oynatıcısını büyüt')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
            <Maximize2 className="h-4 w-4" />
          </button>
          <button type="button" onClick={onStop} aria-label={tr('YouTube oynatmayı kapat')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>
        {playerFrame}
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-[10px] text-white/55">
          <span>{tr('Oynatma için YouTube video penceresi görünür kalır.')}</span>
          <a href={'https://music.youtube.com/watch?v=' + encodeURIComponent(video.videoId)} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-white/80 underline underline-offset-2">
            YouTube Music
          </a>
        </div>
      </div>
    </div>
  );
};
