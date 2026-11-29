import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Album, Artist, Track } from '../types/music';

export interface YouTubeMusicSearchResults {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
}

export interface YouTubeVideo {
  videoId: string;
  playlistId?: string;
  title: string;
  channelTitle: string;
  description: string;
  thumbnailUrl: string;
  publishedAt: string;
  durationSec: number;
}

type YouTubeThumbnail = { url?: string; width?: number; height?: number };
type YouTubeSnippet = {
  title?: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  publishedAt?: string;
  thumbnails?: Record<string, YouTubeThumbnail>;
};
type SearchItem = {
  id?: { videoId?: string; playlistId?: string; channelId?: string };
  snippet?: YouTubeSnippet;
};
type SearchResponse = { items?: SearchItem[] };
type VideoResource = {
  id?: string;
  snippet?: YouTubeSnippet;
  contentDetails?: { duration?: string };
  status?: { embeddable?: boolean };
};
type VideoListResponse = { items?: VideoResource[] };
type YouTubeApiErrorResponse = {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
};

const API_BASE = 'https://www.googleapis.com/youtube/v3';
const HOME_CACHE_KEY = 'zuno-youtube-data-home-v1';
const HOME_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const homeSearchCache = new Map<string, { expiresAt: number; value: YouTubeMusicHomeResults }>();
const searchCache = new Map<string, { expiresAt: number; value: YouTubeMusicSearchResults }>();

function apiKey(): string {
  const key = String(import.meta.env.VITE_YOUTUBE_API_KEY || '').trim();
  if (!key) {
    throw new YouTubeMusicError(
      'YouTube Data API anahtarı eklenmemiş. GitHub Actions secrets bölümüne VITE_YOUTUBE_API_KEY eklenmeli.',
    );
  }
  return key;
}

export class YouTubeMusicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeMusicError';
  }
}

function ensureNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('İstek iptal edildi.', 'AbortError');
}

async function youtubeApiGet<T>(
  resource: string,
  params: Record<string, string | number>,
  signal?: AbortSignal,
): Promise<T> {
  ensureNotAborted(signal);
  const url = new URL(API_BASE + '/' + resource);
  Object.entries({ ...params, key: apiKey() }).forEach(([name, value]) => {
    url.searchParams.set(name, String(value));
  });

  let status = 0;
  let payload: unknown;
  try {
    if (Capacitor.isNativePlatform()) {
      // Native HTTP avoids Android WebView CORS/preflight differences.
      const nativeResponse = await CapacitorHttp.request({
        url: url.toString(),
        method: 'GET',
        headers: { Accept: 'application/json' },
        responseType: 'text',
        connectTimeout: 20_000,
        readTimeout: 25_000,
      });
      status = nativeResponse.status;
      const raw = typeof nativeResponse.data === 'string'
        ? nativeResponse.data
        : JSON.stringify(nativeResponse.data ?? '');
      payload = JSON.parse(raw);
    } else {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal,
      });
      status = response.status;
      payload = await response.json();
    }
  } catch (error) {
    ensureNotAborted(signal);
    if (error instanceof YouTubeMusicError) throw error;
    const message = error instanceof Error ? error.message : 'Ağ bağlantısı kurulamadı.';
    throw new YouTubeMusicError('YouTube kataloğuna bağlanılamadı: ' + message);
  }
  ensureNotAborted(signal);

  if (status < 200 || status >= 300) {
    const details = payload as YouTubeApiErrorResponse;
    const reason = details.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new YouTubeMusicError('YouTube API günlük arama kotası doldu. Kota yenilendiğinde tekrar dene.');
    }
    if (status === 403 || status === 400) {
      throw new YouTubeMusicError(
        'YouTube Data API erişimi reddedildi. API anahtarını, API etkinleştirmesini ve anahtar kısıtlamalarını kontrol et.',
      );
    }
    throw new YouTubeMusicError(details.error?.message || 'YouTube API isteği başarısız oldu (HTTP ' + status + ').');
  }

  return payload as T;
}

function bestThumbnail(thumbnails?: Record<string, YouTubeThumbnail>): string {
  if (!thumbnails) return '';
  const preferred = ['maxres', 'standard', 'high', 'medium', 'default'];
  for (const key of preferred) {
    const url = thumbnails[key]?.url;
    if (url && /^https:\/\//i.test(url)) return url;
  }
  return '';
}

function durationSeconds(value?: string): number {
  if (!value) return 0;
  const match = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  return (Number(match[1]) || 0) * 3600
    + (Number(match[2]) || 0) * 60
    + (Number(match[3]) || 0);
}

function trackFromVideo(video: VideoResource): Track | null {
  const id = video.id || '';
  const snippet = video.snippet;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !snippet?.title) return null;
  if (video.status?.embeddable === false) return null;
  const channelId = snippet.channelId || '';
  const coverUrl = bestThumbnail(snippet.thumbnails)
    || 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  return {
    id: 'youtube-music-' + id,
    title: snippet.title,
    artist: snippet.channelTitle || 'YouTube kanalı',
    album: 'YouTube Music',
    albumId: 'youtube-channel-' + channelId,
    durationSec: durationSeconds(video.contentDetails?.duration),
    coverUrl,
    category: 'songs',
    accentColor: '#9b72ff',
    ambientColor: '#11151e',
    bpm: 0,
    rootNoteHz: 0,
    fileSizeMb: 0,
    provider: 'youtube-music',
    providerTrackId: id,
    providerChannelId: channelId || undefined,
    downloadable: false,
  };
}

function albumFromPlaylist(item: SearchItem): Album | null {
  const id = item.id?.playlistId || '';
  const snippet = item.snippet;
  if (!id || !snippet?.title) return null;
  return {
    id: 'youtube-playlist-' + id,
    playlistId: id,
    title: snippet.title,
    artist: snippet.channelTitle || 'YouTube',
    year: 0,
    coverUrl: bestThumbnail(snippet.thumbnails) || '',
    accentColor: '#9b72ff',
    trackIds: [],
  };
}

function artistFromChannel(item: SearchItem): Artist | null {
  const id = item.id?.channelId || '';
  const snippet = item.snippet;
  if (!id || !snippet?.title) return null;
  return {
    id,
    name: snippet.title,
    genre: 'YouTube müzik kanalı',
    monthlyListeners: 'YouTube kanalı',
    coverUrl: bestThumbnail(snippet.thumbnails),
  };
}

function artistsFromTracks(tracks: Track[]): Artist[] {
  const unique = new Map<string, Artist>();
  for (const track of tracks) {
    const id = track.providerChannelId;
    if (!id || unique.has(id)) continue;
    unique.set(id, {
      id,
      name: track.artist,
      genre: 'YouTube müzik kanalı',
      monthlyListeners: 'YouTube kanalı',
      coverUrl: track.coverUrl,
    });
    if (unique.size >= 16) break;
  }
  return [...unique.values()];
}

async function videosByIds(ids: string[], signal?: AbortSignal): Promise<Track[]> {
  const uniqueIds = [...new Set(ids)].filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
  if (!uniqueIds.length) return [];
  const result = await youtubeApiGet<VideoListResponse>('videos', {
    part: 'snippet,contentDetails,status',
    id: uniqueIds.slice(0, 50).join(','),
    maxResults: Math.min(uniqueIds.length, 50),
  }, signal);
  const byId = new Map((result.items || []).map((item) => [item.id || '', item]));
  return uniqueIds.map((id) => byId.get(id)).filter((item): item is VideoResource => Boolean(item))
    .map(trackFromVideo).filter((item): item is Track => Boolean(item));
}

async function searchVideoTracks(
  query: string,
  signal?: AbortSignal,
  order: 'relevance' | 'date' = 'relevance',
): Promise<Track[]> {
  const result = await youtubeApiGet<SearchResponse>('search', {
    part: 'snippet',
    type: 'video',
    q: query,
    videoCategoryId: '10',
    videoEmbeddable: 'true',
    order,
    regionCode: 'AZ',
    relevanceLanguage: 'tr',
    maxResults: 24,
  }, signal);
  const ids = (result.items || []).map((item) => item.id?.videoId || '').filter(Boolean);
  return videosByIds(ids, signal);
}

async function searchPlaylistAlbums(query: string, signal?: AbortSignal): Promise<Album[]> {
  const result = await youtubeApiGet<SearchResponse>('search', {
    part: 'snippet',
    type: 'playlist',
    q: query,
    regionCode: 'AZ',
    relevanceLanguage: 'tr',
    maxResults: 18,
  }, signal);
  return (result.items || []).map(albumFromPlaylist).filter((item): item is Album => Boolean(item));
}

export interface YouTubeMusicHomeSection {
  id: string;
  title: string;
  tracks: Track[];
}

export interface YouTubeMusicHomeResults extends YouTubeMusicSearchResults {
  sections: YouTubeMusicHomeSection[];
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function readHomeCache(): YouTubeMusicHomeResults | null {
  try {
    const raw = localStorage.getItem(HOME_CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as { savedAt?: number; value?: YouTubeMusicHomeResults };
    if (!entry.value || !Array.isArray(entry.value.tracks)
      || Date.now() - Number(entry.savedAt || 0) > HOME_CACHE_TTL_MS) return null;
    return entry.value;
  } catch {
    return null;
  }
}

function writeHomeCache(value: YouTubeMusicHomeResults): void {
  try {
    localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    // Storage may be disabled or full; in-memory cache still works.
  }
}

export async function loadYouTubeMusicHome(
  options: { signal?: AbortSignal } = {},
): Promise<YouTubeMusicHomeResults> {
  const cached = homeSearchCache.get('home');
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const persisted = readHomeCache();
  if (persisted) {
    homeSearchCache.set('home', { expiresAt: Date.now() + HOME_CACHE_TTL_MS, value: persisted });
    return persisted;
  }
  ensureNotAborted(options.signal);

  // Keep the home feed useful when one YouTube Data API endpoint is temporarily
  // rate-limited or returns no data. A failed playlist lookup must not hide songs.
  const [popularResult, freshResult, playlistResult] = await Promise.allSettled([
    youtubeApiGet<VideoListResponse>('videos', {
      part: 'snippet,contentDetails,status',
      chart: 'mostPopular',
      videoCategoryId: '10',
      regionCode: 'AZ',
      maxResults: 50,
    }, options.signal),
    searchVideoTracks('new music official music video', options.signal, 'date'),
    searchPlaylistAlbums('official music album full album', options.signal),
  ]);

  ensureNotAborted(options.signal);
  const popularResponse = popularResult.status === 'fulfilled' ? popularResult.value : null;
  const freshTracks = freshResult.status === 'fulfilled' ? freshResult.value : [];
  const playlistAlbums = playlistResult.status === 'fulfilled' ? playlistResult.value : [];
  const popularTracks = (popularResponse?.items || [])
    .map(trackFromVideo).filter((item): item is Track => Boolean(item));
  const popular = uniqueById(popularTracks);
  const fresh = uniqueById(freshTracks).filter((track) => !popular.some((item) => item.id === track.id));
  const tracks = uniqueById([...popular, ...fresh]).slice(0, 100);
  const albums = uniqueById(playlistAlbums).slice(0, 18);
  const artists = artistsFromTracks(tracks);
  const value: YouTubeMusicHomeResults = {
    tracks,
    albums,
    artists,
    sections: [
      { id: 'youtube-popular', title: 'Bugün popüler', tracks: popular.slice(0, 24) },
      { id: 'youtube-new-releases', title: 'Yeni çıkan müzikler', tracks: fresh.slice(0, 24) },
    ].filter((section) => section.tracks.length > 0),
  };

  if (!tracks.length && !albums.length) {
    const failures = [popularResult, freshResult, playlistResult]
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    const firstError = failures[0]?.reason;
    if (firstError instanceof Error) throw new YouTubeMusicError(firstError.message);
    throw new YouTubeMusicError('YouTube müzik kataloğu şu anda boş döndü.');
  }
  homeSearchCache.set('home', { expiresAt: Date.now() + HOME_CACHE_TTL_MS, value });
  writeHomeCache(value);
  return value;
}

export async function searchYouTubeMusic(
  query: string,
  options: { signal?: AbortSignal; kind?: 'video' | 'playlist' | 'channel' } = {},
): Promise<YouTubeMusicSearchResults> {
  const normalized = query.trim();
  if (normalized.length < 2) return { tracks: [], albums: [], artists: [] };
  const kind = options.kind || 'video';
  const cacheKey = kind + ':' + normalized.toLocaleLowerCase('tr-TR');
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  ensureNotAborted(options.signal);

  let value: YouTubeMusicSearchResults;
  if (kind === 'playlist') {
    const albums = await searchPlaylistAlbums(normalized, options.signal);
    value = { tracks: [], albums, artists: [] };
  } else if (kind === 'channel') {
    const result = await youtubeApiGet<SearchResponse>('search', {
      part: 'snippet',
      type: 'channel',
      q: normalized,
      regionCode: 'AZ',
      relevanceLanguage: 'tr',
      maxResults: 24,
    }, options.signal);
    const artists = (result.items || []).map(artistFromChannel)
      .filter((item): item is Artist => Boolean(item));
    value = { tracks: [], albums: [], artists };
  } else {
    const tracks = await searchVideoTracks(normalized, options.signal);
    value = { tracks, albums: [], artists: artistsFromTracks(tracks) };
  }

  searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, value });
  return value;
}

export function youtubeVideoFromTrack(track: Track): YouTubeVideo {
  const videoId = track.providerTrackId || '';
  return {
    videoId,
    title: track.title,
    channelTitle: track.artist,
    description: track.album || '',
    thumbnailUrl: track.coverUrl,
    publishedAt: '',
    durationSec: track.durationSec,
  };
}

export function youtubeVideoFromAlbum(album: Album): YouTubeVideo {
  return {
    videoId: '',
    playlistId: album.playlistId,
    title: album.title,
    channelTitle: album.artist,
    description: 'YouTube oynatma listesi',
    thumbnailUrl: album.coverUrl,
    publishedAt: '',
    durationSec: 0,
  };
}
