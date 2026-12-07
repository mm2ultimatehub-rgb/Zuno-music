import React, { useState } from 'react';
import { useTranslation } from '../utils/i18n';
import { ArtworkImage } from './ArtworkImage';
import { Clock, Compass, Music2, Play, Search, Sparkles, Sun, Trash2, X } from 'lucide-react';
import type {
  Album,
  Artist,
  DownloadItem,
  FluidShapeId,
  Playlist,
  SearchCategory,
  TabIndicatorStyle,
  Track,
} from '../types/music';

import { filterTracksByQueryAndCategory, formatDuration } from '../utils/zunoLogic';
import { FlowingTabs } from './fluid/FlowingTabs';
import { DownloadActionButton } from './fluid/DownloadActionButton';
import { TrackContextMenu } from './TrackContextMenu';

interface DiscoverViewProps {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  downloads: DownloadItem[];
  remoteLoading: boolean;
  remoteError: string | null;
  favoriteIds: string[];
  query: string;
  onQueryChange: (q: string) => void;
  category: SearchCategory;
  onCategoryChange: (cat: SearchCategory) => void;
  searchHistory: string[];
  onSubmitSearch: (q: string) => void;
  onClearHistory: () => void;
  activeTrackId: string;
  onPlayTrack: (track: Track, contextIds?: string[]) => void;
  onOpenAlbum: (album: Album) => void;
  onAddToQueue: (track: Track) => void;
  onToggleFavorite: (trackId: string) => void;
  onDownloadTrack: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, trackId: string) => void;
  accentColor: string;
  tabStyle: TabIndicatorStyle;
  knobShape: FluidShapeId;
  darkMode: boolean;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  tracks,
  albums,
  artists,
  playlists,
  downloads,
  remoteLoading,
  remoteError,
  favoriteIds,
  query,
  onQueryChange,
  category,
  onCategoryChange,
  searchHistory,
  onSubmitSearch,
  onClearHistory,
  activeTrackId,
  onPlayTrack,
  onOpenAlbum,
  onAddToQueue,
  onToggleFavorite,
  onDownloadTrack,
  onAddToPlaylist,
  accentColor,
  tabStyle,
  knobShape,
  darkMode,
}) => {
  const tr = useTranslation();
  const [exploreMode, setExploreMode] = useState<'discover' | 'recommended'>('discover');
  const genres = [
    { label: 'Fransız hip hop', search: 'French hip hop', accent: '#E77B4E' },
    { label: 'Country ve Amerikan müzikleri', search: 'Country and American music', accent: '#5795F0' },
    { label: 'Desi hip hop', search: 'Desi hip hop', accent: '#E77B4E' },
    { label: 'Latin', search: 'Latin music', accent: '#E9C85C' },
    { label: '2000s', search: '2000s hits', accent: '#83DCA8' },
    { label: 'Rock', search: 'Rock music', accent: '#DB8A68' },
    { label: 'Hristiyan müzikleri', search: 'Christian music', accent: '#8DCECF' },
    { label: 'Alman hip hop', search: 'German hip hop', accent: '#D9C978' },
  ];
  const categories: { id: SearchCategory; label: string }[] = [
    { id: 'all', label: tr('Tümü') },
    { id: 'songs', label: tr('Şarkılar') },
    { id: 'videos', label: tr('Videolar') },
    { id: 'albums', label: tr('Albümler') },
    { id: 'artists', label: tr('Sanatçılar') },
    { id: 'playlists', label: tr('Çalma listeleri') },
    { id: 'podcasts', label: tr('Podcastler') },
  ];
  const qLower = query.trim().toLocaleLowerCase('tr-TR');
  const playableTracks = tracks.filter((track) => Boolean(
    track.audioUrl || track.audioObjectUrl || track.provider === 'youtube-music'
  ));
  const filteredTracks = filterTracksByQueryAndCategory(playableTracks, query, category);
  const filteredAlbums = albums.filter(
    (a) =>
      !qLower ||
      a.title.toLocaleLowerCase('tr-TR').includes(qLower) ||
      a.artist.toLocaleLowerCase('tr-TR').includes(qLower)
  );
  const filteredArtists = artists.filter(
    (a) =>
      !qLower ||
      a.name.toLocaleLowerCase('tr-TR').includes(qLower) ||
      a.genre.toLocaleLowerCase('tr-TR').includes(qLower)
  );
  const filteredPlaylists = playlists.filter(
    (p) =>
      !qLower ||
      p.name.toLocaleLowerCase('tr-TR').includes(qLower) ||
      p.description.toLocaleLowerCase('tr-TR').includes(qLower)
  );

  const showTracksSection =
    Boolean(qLower) && (category === 'all' || category === 'songs' || category === 'podcasts');

  const rowCls = darkMode
    ? 'hover:bg-white/[0.04] border-white/[0.06]'
    : 'hover:bg-slate-900/[0.03] border-slate-200/80';

  return (
    <div className="space-y-6 pb-8">
      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch(query);
        }}
        className="space-y-3"
      >
        <label htmlFor="zuno-search-input" className="sr-only">
          {tr('Şarkı, sanatçı, albüm veya podcast ara')}
        </label>
        <div
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors ${
            darkMode
              ? 'border-white/10 bg-[#11151e] focus-within:border-white/25'
              : 'border-slate-200 bg-white focus-within:border-slate-400 shadow-sm'
          }`}
        >
          <Search className="h-5 w-5 shrink-0 opacity-60" />
          <input
            id="zuno-search-input"
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={tr("Şarkı, sanatçı, albüm veya podcast ara...")}
            className="w-full bg-transparent text-sm sm:text-base outline-none placeholder:opacity-50"
          />
          {query && (
            <button
              type="button"
              aria-label={tr("Aramayı temizle")}
              onClick={() => onQueryChange('')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-60 hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="submit"
            className="h-9 shrink-0 rounded-full px-4 text-xs font-semibold transition-transform active:scale-95"
            style={{ backgroundColor: accentColor, color: '#0b0e16' }}
          >
            {tr('Ara')}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-2 border-b border-current/10">
        <button
          type="button"
          onClick={() => setExploreMode('discover')}
          aria-pressed={exploreMode === 'discover'}
          className={'relative flex flex-col items-center gap-1.5 py-3 text-sm font-semibold transition-colors ' + (exploreMode === 'discover' ? 'opacity-100' : 'opacity-55 hover:opacity-85')}
          style={exploreMode === 'discover' ? { color: accentColor } : undefined}
        >
          <Compass className="h-5 w-5" />
          <span>{tr('Keşfet')}</span>
          {exploreMode === 'discover' && <span className="absolute -bottom-px h-[3px] w-20 rounded-full" style={{ backgroundColor: accentColor }} />}
        </button>
        <button
          type="button"
          onClick={() => setExploreMode('recommended')}
          aria-pressed={exploreMode === 'recommended'}
          className={'relative flex flex-col items-center gap-1.5 py-3 text-sm font-semibold transition-colors ' + (exploreMode === 'recommended' ? 'opacity-100' : 'opacity-55 hover:opacity-85')}
          style={exploreMode === 'recommended' ? { color: accentColor } : undefined}
        >
          <Sparkles className="h-5 w-5" />
          <span>{tr('Önerilenler')}</span>
          {exploreMode === 'recommended' && <span className="absolute -bottom-px h-[3px] w-20 rounded-full" style={{ backgroundColor: accentColor }} />}
        </button>
      </div>

      {(remoteLoading || remoteError) && (
        <div
          role={remoteError ? 'alert' : 'status'}
          aria-live="polite"
          className={`rounded-xl border px-3.5 py-3 text-xs ${darkMode ? 'border-white/10 bg-white/[0.04]' : 'border-slate-200 bg-white'}`}
        >
          {remoteLoading ? tr('YouTube Music kataloğu aranıyor…') : `${tr('Çevrimiçi müzik kaynağı:')} ${remoteError}`}
        </div>
      )}

      {!query.trim() && exploreMode === 'discover' && (
        <section className="space-y-4 pt-1">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] opacity-45">{tr('Keşfet')}</p>
              <h2 className="font-display text-xl font-bold tracking-tight">{tr('Ruh Hali & Türler')}</h2>
            </div>
            <Sun className="mb-1 h-5 w-5 opacity-45" style={{ color: accentColor }} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {genres.map((genre, index) => {
              const artworkTrack = playableTracks.length ? playableTracks[index % playableTracks.length] : null;
              const artworkAlbum = !artworkTrack && albums.length ? albums[index % albums.length] : null;
              const artworkArtist = !artworkTrack && !artworkAlbum && artists.length ? artists[index % artists.length] : null;
              const artworkUrl = artworkTrack?.coverUrl || artworkAlbum?.coverUrl || artworkArtist?.coverUrl;
              return (
                <button
                  key={genre.label}
                  type="button"
                  onClick={() => {
                    setExploreMode('discover');
                    onQueryChange(genre.search);
                    onSubmitSearch(genre.search);
                  }}
                  className="group relative h-[148px] overflow-hidden rounded-[23px] border p-3.5 text-left transition-transform duration-200 active:scale-[0.98]"
                  style={{
                    borderColor: genre.accent,
                    background: darkMode
                      ? 'linear-gradient(145deg, rgba(22,39,42,0.98), rgba(9,19,21,0.98))'
                      : 'linear-gradient(145deg, #ffffff, #edf4f3)',
                  }}
                >
                  <div className="relative z-10 max-w-[66%]">
                    <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.14em] opacity-45">{tr('Müzik türünü keşfet')}</p>
                    <h3 className="line-clamp-3 text-[15px] font-semibold leading-snug">{tr(genre.label)}</h3>
                  </div>
                  <div
                    className="absolute bottom-3 right-3 h-[76px] w-[76px] overflow-hidden rounded-[17px] border-2 p-[3px] shadow-lg transition-transform duration-200 group-hover:-translate-y-1 group-hover:rotate-2"
                    style={{ borderColor: genre.accent, backgroundColor: darkMode ? '#101c1d' : '#ffffff' }}
                  >
                    {artworkUrl ? (
                      <ArtworkImage
                        src={artworkUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full rounded-[12px] object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center rounded-[12px]" style={{ backgroundColor: genre.accent + '22', color: genre.accent }}>
                        <Music2 className="h-7 w-7" />
                      </div>
                    )}
                  </div>
                  <span className="absolute bottom-4 left-4 h-1.5 w-1.5 rounded-full" style={{ backgroundColor: genre.accent }} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!query.trim() && exploreMode === 'recommended' && (
        <section className="space-y-3 pt-1">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] opacity-45">{tr('ZUNO')}</p>
            <h2 className="font-display text-xl font-bold tracking-tight">{tr('Senin için seçtik')}</h2>
          </div>
          {playableTracks.length > 0 ? (
            <div className="grid grid-cols-1 gap-2">
              {playableTracks.slice(0, 10).map((track) => (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onPlayTrack(track, playableTracks.map((item) => item.id))}
                  className={'flex items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors ' + (darkMode ? 'border-white/[0.07] bg-white/[0.035] hover:bg-white/[0.07]' : 'border-slate-200 bg-white hover:bg-slate-50')}
                >
                  <ArtworkImage
                    src={track.coverUrl}
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{track.title}</span>
                    <span className="mt-0.5 block truncate text-xs opacity-60">{track.artist}</span>
                  </span>
                  <Play className="mr-1 h-4 w-4 shrink-0" style={{ color: accentColor }} />
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-current/15 px-4 py-8 text-center text-sm opacity-60">
              {tr('Öneriler katalog yüklendiğinde burada görünecek.')}
            </div>
          )}
        </section>
      )}

      {/* Search History */}
      {searchHistory.length > 0 && !query.trim() && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium opacity-60">{tr("Son aramalar")}</span>
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 text-xs font-medium opacity-65 hover:opacity-100 transition-opacity"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{tr('Geçmişi temizle')}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {searchHistory.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onQueryChange(item)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  darkMode
                    ? 'border-white/10 bg-white/[0.04] hover:bg-white/10'
                    : 'border-slate-200 bg-white hover:bg-slate-100'
                }`}
              >
                <Clock className="h-3 w-3 opacity-60" />
                <span>{item}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search filters appear only after a query is entered. */}
      {query.trim() && <div className="overflow-x-auto no-scrollbar pb-1">
        <FlowingTabs
          items={categories}
          activeId={category}
          onSelect={(id) => onCategoryChange(id as SearchCategory)}
          accentColor={accentColor}
          styleMode={tabStyle}
          shapeId={knobShape}
          compact
          darkMode={darkMode}
          ariaLabel={tr("Arama kategorileri")}
        />
      </div>}

      {/* Results: Tracks / Videos / Podcasts */}
      {showTracksSection && (
        <section className="space-y-2">
          <h2 className="font-display text-base font-semibold tracking-tight opacity-90">
            {category === 'podcasts' ? 'Podcastler' : 'Parçalar'}
          </h2>
          {filteredTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-current/15 py-10 text-center text-sm opacity-60">
              “{query}” için eşleşen parça bulunamadı.
            </div>
          ) : (
            <div className="divide-y divide-current/[0.06]">
              {filteredTracks.map((track) => {
                const dl = downloads.find((d) => d.trackId === track.id);
                const isCurrent = activeTrackId === track.id;
                const isFav = favoriteIds.includes(track.id);
                return (
                  <div
                    key={track.id}
                    className={`flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 transition-colors ${rowCls}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (query.trim()) onSubmitSearch(query);
                        onPlayTrack(
                          track,
                          filteredTracks.map((t) => t.id)
                        );
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                        <ArtworkImage
                          src={track.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-sm font-semibold"
                          style={isCurrent ? { color: accentColor } : undefined}
                        >
                          {track.title}
                        </div>
                        <div className="truncate text-xs opacity-65">
                          {track.artist} · {track.album} ·{' '}
                          <span className="tabular-nums">{formatDuration(track.durationSec)}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {track.provider === 'youtube-music' ? (
                        <span
                          title="YouTube videoları ZUNO tarafından MP3 olarak indirilemez."
                          className="max-w-[82px] text-center text-[9px] leading-tight text-slate-400"
                        >
                          Resmî oynatıcı
                        </span>
                      ) : (
                        <DownloadActionButton
                          status={dl?.status}
                          progress={dl?.progress}
                          onTrigger={() => onDownloadTrack(track)}
                          accentColor={accentColor}
                          shapeId={knobShape}
                          compact
                          ariaLabel={`${track.title} indir`}
                        />
                      )}
                      <TrackContextMenu
                        track={track}
                        isFavorite={isFav}
                        downloadItem={dl}
                        playlists={playlists}
                        onPlay={(tr) => onPlayTrack(tr, filteredTracks.map((t) => t.id))}
                        onAddToQueue={onAddToQueue}
                        onToggleFavorite={onToggleFavorite}
                        onDownload={onDownloadTrack}
                        onAddToPlaylist={onAddToPlaylist}
                        darkMode={darkMode}
                        accentColor={accentColor}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Results: Albums */}
      {query.trim() && (category === 'all' || category === 'albums' || category === 'playlists') && filteredAlbums.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold tracking-tight opacity-90" >{category === 'playlists' ? tr('Çalma listeleri') : tr('Albüm ve listeler')}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredAlbums.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenAlbum(album)}
                className={`flex flex-col rounded-2xl border p-2.5 text-left transition-transform active:scale-[0.98] ${
                  darkMode
                    ? 'border-white/[0.06] bg-[#11151e] hover:bg-[#171d29]'
                    : 'border-slate-200 bg-white hover:bg-slate-50 shadow-sm'
                }`}
              >
                <ArtworkImage
                  src={album.coverUrl}
                  alt={album.title}
                  referrerPolicy="no-referrer"
                  className="mb-2 aspect-square w-full rounded-xl object-cover"
                />
                <span className="truncate text-sm font-semibold">{album.title}</span>
                <span className="truncate text-xs opacity-65">
                  {album.artist}{album.year ? ' · ' + album.year : album.playlistId ? ' · YouTube listesi' : ''}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Results: Artists */}
      {query.trim() && (category === 'all' || category === 'artists') && filteredArtists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold tracking-tight opacity-90">Sanatçılar</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {filteredArtists.map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => onQueryChange(artist.name)}
                className={`flex flex-col items-center rounded-2xl border p-3 text-center transition-colors ${
                  darkMode
                    ? 'border-white/[0.06] bg-[#11151e] hover:bg-[#171d29]'
                    : 'border-slate-200 bg-white hover:bg-slate-50 shadow-sm'
                }`}
              >
                <ArtworkImage
                  src={artist.coverUrl}
                  alt={artist.name}
                  referrerPolicy="no-referrer"
                  className="mb-2.5 h-20 w-20 rounded-full object-cover"
                />
                <span className="truncate w-full text-sm font-semibold">{artist.name}</span>
                <span className="truncate w-full text-xs opacity-65">{artist.genre}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Results: Playlists */}
      {query.trim() && (category === 'all' || category === 'playlists') && filteredPlaylists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold tracking-tight opacity-90">
            Çalma listeleri
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredPlaylists.map((pl) => {
              const firstTrack = tracks.find((t) => t.id === pl.trackIds[0]);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => firstTrack && onPlayTrack(firstTrack, pl.trackIds)}
                  className={`flex items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors ${
                    darkMode
                      ? 'border-white/[0.06] bg-[#11151e] hover:bg-[#171d29]'
                      : 'border-slate-200 bg-white hover:bg-slate-50 shadow-sm'
                  }`}
                >
                  <ArtworkImage
                    src={pl.coverUrl}
                    alt={pl.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{pl.name}</div>
                    <div className="truncate text-xs opacity-65">
                      {pl.trackIds.length} parça · {pl.description}
                    </div>
                  </div>
                  <Play className="h-4 w-4 shrink-0 mr-2" style={{ color: accentColor }} />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
