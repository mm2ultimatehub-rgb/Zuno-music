import React from 'react';
import { useTranslation } from '../utils/i18n';
import { ArtworkImage } from './ArtworkImage';
import { ChevronRight, Pause, Play, Sparkles, Disc3 } from 'lucide-react';
import type { Album, Track } from '../types/music';
import { formatDuration } from '../utils/zunoLogic';

interface HomeViewProps {
  tracks: Track[];
  albums: Album[];
  recentTrackIds: string[];
  activeTrack: Track;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextIds?: string[]) => void;
  onOpenAlbum: (album: Album) => void;
  onOpenDiscover: () => void;
  accentColor: string;
  darkMode: boolean;
  catalogLoading?: boolean;
  catalogError?: string | null;
  catalogSections?: Array<{ id: string; title: string; tracks: Track[] }>;
}

export const HomeView: React.FC<HomeViewProps> = ({
  tracks,
  albums,
  recentTrackIds,
  activeTrack,
  isPlaying,
  onPlayTrack,
  onOpenAlbum,
  onOpenDiscover,
  accentColor,
  darkMode,
  catalogLoading = false,
  catalogError = null,
  catalogSections = [],
}) => {
  const tr = useTranslation();
  const playableTracks = tracks.filter((track) => Boolean(
    track.audioObjectUrl || track.audioUrl || track.provider === 'youtube-music'
  ));
  const recentTracks = recentTrackIds
    .map((id) => playableTracks.find((track) => track.id === id))
    .filter((track): track is Track => Boolean(track));

  const surfaceCls = darkMode
    ? 'border-white/[0.07] bg-[#11151e] hover:bg-[#171d29]'
    : 'border-slate-200/80 bg-white shadow-sm hover:bg-slate-50';

  const renderTrackShelf = (
    title: string,
    items: Track[],
    onMore?: () => void,
  ) => {
    if (!items.length) return null;
    const contextIds = items.map((item) => item.id);
    return (
      <section className="space-y-3.5" key={title}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-tight sm:text-xl">{title}</h2>
            <p className="mt-0.5 text-[11px] opacity-55">{items.length} {tr('parça')}</p>
          </div>
          {onMore && (
            <button
              type="button"
              onClick={onMore}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium opacity-70 transition-opacity hover:opacity-100"
            >
              <span>{tr('Tümü')}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 no-scrollbar">
          {items.map((track) => {
            const isCurrent = activeTrack.id === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onPlayTrack(track, contextIds)}
                className={`group flex w-[142px] shrink-0 snap-start flex-col rounded-2xl border p-2.5 text-left transition-all duration-200 active:scale-[0.98] sm:w-[164px] ${surfaceCls}`}
              >
                <div className="relative mb-2.5 aspect-square w-full overflow-hidden rounded-xl bg-slate-900">
                  <ArtworkImage
                    src={track.coverUrl}
                    alt={track.title + ' kapak görseli'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <span
                    className={`absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full shadow-lg transition-opacity ${isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                    style={{ backgroundColor: accentColor, color: '#0b0e16' }}
                  >
                    {isCurrent && isPlaying
                      ? <Pause className="h-4 w-4 fill-current" />
                      : <Play className="ml-0.5 h-4 w-4 fill-current" />}
                  </span>
                </div>
                <span className="w-full truncate text-sm font-semibold leading-snug" style={isCurrent ? { color: accentColor } : undefined}>
                  {track.title}
                </span>
                <span className="mt-0.5 w-full truncate text-xs opacity-65">{track.artist}</span>
                {track.durationSec > 0 && (
                  <span className="mt-1 text-[10px] tabular-nums opacity-45">{formatDuration(track.durationSec)}</span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  const featured = playableTracks[0] || activeTrack;
  const hasFeatured = playableTracks.length > 0;

  return (
    <div className="space-y-7 pb-6 sm:space-y-9">
      <section
        className={`relative overflow-hidden rounded-3xl border p-4 sm:p-6 ${darkMode ? 'border-white/[0.08] bg-[#11151e]' : 'border-slate-200 bg-white shadow-sm'}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full blur-3xl opacity-25"
          style={{ backgroundColor: accentColor }}
        />
        <div className="relative flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] opacity-55">
              {tr('ZUNO MUSIC · BUGÜN')}
            </p>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {tr('Bugün ne dinlemek istersin?')}
            </h1>
            <p className="mt-1.5 max-w-xl text-xs leading-relaxed opacity-65 sm:text-sm">
              {tr('Popüler müzikleri, yeni çıkanları ve gerçek albüm listelerini keşfet.')}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => hasFeatured ? onPlayTrack(featured, playableTracks.map((track) => track.id)) : onOpenDiscover()}
                className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-transform active:scale-[0.97] sm:text-sm"
                style={{ backgroundColor: accentColor, color: '#0b0e16' }}
              >
                {hasFeatured && activeTrack.id === featured.id && isPlaying
                  ? <Pause className="h-4 w-4 fill-current" />
                  : <Play className="h-4 w-4 fill-current" />}
                <span>{tr('Müziği keşfet')}</span>
              </button>
              <button
                type="button"
                onClick={onOpenDiscover}
                className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-xs font-medium sm:text-sm ${darkMode ? 'border-white/15 bg-white/5 hover:bg-white/10' : 'border-slate-200 bg-slate-100 hover:bg-slate-200'}`}
              >
                <Sparkles className="h-4 w-4" style={{ color: accentColor }} />
                <span>{tr('Keşfet')}</span>
              </button>
            </div>
          </div>

          {hasFeatured && (
            <button
              type="button"
              onClick={() => onPlayTrack(featured, playableTracks.map((track) => track.id))}
              aria-label={featured.title + ' parçasını aç'}
              className="hidden w-32 shrink-0 flex-col items-start gap-1 rounded-2xl border border-white/10 bg-black/20 p-2.5 text-left backdrop-blur-md sm:flex md:w-40"
            >
              <ArtworkImage src={featured.coverUrl} alt="" referrerPolicy="no-referrer" className="aspect-square w-full rounded-xl object-cover" />
              <span className="mt-1 w-full truncate text-xs font-semibold">{featured.title}</span>
              <span className="w-full truncate text-[10px] opacity-55">{featured.artist}</span>
            </button>
          )}
        </div>
      </section>

      {recentTracks.length > 0 && renderTrackShelf(tr('Son dinlenenler'), recentTracks)}

      {albums.length > 0 && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight sm:text-xl">{tr('Albüm ve müzik listeleri')}</h2>
              <p className="mt-0.5 text-[11px] opacity-55">{tr('YouTube üzerinde bulunan gerçek listeler')}</p>
            </div>
            <Disc3 className="h-5 w-5 shrink-0 opacity-50" />
          </div>
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 no-scrollbar">
            {albums.slice(0, 18).map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenAlbum(album)}
                className={`group flex w-[146px] shrink-0 snap-start flex-col rounded-2xl border p-2.5 text-left transition-all active:scale-[0.98] sm:w-[166px] ${surfaceCls}`}
              >
                <div className="mb-2.5 aspect-square w-full overflow-hidden rounded-xl bg-slate-900">
                  <ArtworkImage src={album.coverUrl} alt={album.title} referrerPolicy="no-referrer" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                </div>
                <span className="w-full truncate text-sm font-semibold">{album.title}</span>
                <span className="mt-0.5 w-full truncate text-xs opacity-65">{album.artist}</span>
                <span className="mt-1 text-[10px] opacity-45">{album.playlistId ? tr('YouTube listesi') : tr('Albüm')}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {catalogSections.map((section) => {
        const sectionTracks = section.tracks.filter((track) =>
          playableTracks.some((item) => item.id === track.id)
        );
        return renderTrackShelf(section.title, sectionTracks, onOpenDiscover);
      })}

      {catalogLoading && playableTracks.length === 0 && (
        <section className={`rounded-3xl border p-5 ${darkMode ? 'border-white/10 bg-white/[0.03]' : 'border-slate-200 bg-white'}`}>
          <h2 className="font-display text-base font-semibold">{tr('Müzik kataloğu yükleniyor')}</h2>
          <p className="mt-2 text-sm opacity-60">{tr('Popüler şarkılar ve albüm listeleri hazırlanıyor.')}</p>
        </section>
      )}

      {!catalogLoading && playableTracks.length === 0 && (
        <section className={`rounded-3xl border border-dashed px-5 py-8 text-center ${darkMode ? 'border-white/10 bg-white/[0.03]' : 'border-slate-200 bg-white'}`}>
          <h2 className="font-display text-base font-semibold">{catalogError ? tr('Müzik kataloğuna ulaşılamadı') : tr('Henüz müzik yüklenmedi')}</h2>
          <p className="mx-auto mt-2 max-w-md whitespace-pre-line text-sm leading-relaxed opacity-65">
            {catalogError || tr('YouTube Music kataloğunu yüklemek için internet bağlantını kontrol et.')}
          </p>
          <button type="button" onClick={onOpenDiscover} className="mt-4 rounded-full px-4 py-2 text-sm font-semibold" style={{ backgroundColor: accentColor, color: '#0b0e16' }}>
            {tr('Müzik keşfet')}
          </button>
        </section>
      )}
    </div>
  );
};
