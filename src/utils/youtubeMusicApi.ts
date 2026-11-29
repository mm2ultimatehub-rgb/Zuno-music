import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { invoke } from '@tauri-apps/api/core';
import { ClientType, Innertube, Platform, YTNodes } from 'youtubei.js';
import type { Album, Artist, Track } from '../types/music';

export interface YouTubeMusicSearchResults {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
}

export interface YouTubeVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  thumbnailUrl: string;
  publishedAt: string;
  durationSec: number;
}

type HttpProxyResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

type RawMusicItem = {
  id?: string;
  item_type?: string;
  name?: string;
  title?: string | { toString(): string };
  subtitle?: string | { toString(): string };
  artists?: Array<{ name?: string; channel_id?: string }>;
  authors?: Array<{ name?: string; channel_id?: string }>;
  author?: { name?: string; channel_id?: string };
  duration?: { seconds?: number; text?: string };
  duration_seconds?: number;
  thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
  thumbnail?: unknown;
  endpoint?: { payload?: { browseId?: string; videoId?: string } };
  navigationEndpoint?: unknown;
  flex_columns?: Array<{ title?: { toString(): string; runs?: Array<{ text?: string; endpoint?: unknown; navigationEndpoint?: unknown }> } }>;
  subscribers?: string;
  subscriber_count?: string;
  year?: string;
};

type MusicShelf = { contents?: unknown[] };
type MusicSearchResponse = {
  songs?: MusicShelf;
  albums?: MusicShelf;
  artists?: MusicShelf;
  playlists?: MusicShelf;
  contents?: unknown[];
  page?: unknown;
};

function iterableItems(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && Symbol.iterator in value) {
    try { return Array.from(value as Iterable<unknown>); } catch { return []; }
  }
  return [];
}

/**
 * ZUNO's native client does not rely on shelf labels alone: it also walks the parsed
 * InnerTube page and collects typed music rows. This fallback covers changed or
 * localised response layouts where youtubei.js does not populate response.songs.
 */
function collectMusicItems(root: unknown, acceptedTypes: Set<string>): RawMusicItem[] {
  // Keep the traversal stack proportional to depth, not the width of the
  // YouTube response. Pushing every child of every node can otherwise queue
  // millions of references and exhaust the Android WebView heap.
  const MAX_RESULTS = 180;
  const MAX_VISITED_NODES = 8_000;
  const MAX_CHILDREN_PER_NODE = 64;
  const MAX_DEPTH = 32;
  const results: RawMusicItem[] = [];
  const visited = new WeakSet<object>();
  const added = new WeakSet<object>();
  const page = root as {
    contents_memo?: { getType?: (...types: unknown[]) => unknown[] };
    continuation_contents_memo?: { getType?: (...types: unknown[]) => unknown[] };
  } | null;

  const addCandidate = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const item = value as RawMusicItem;
    if (added.has(item)) return;
    added.add(item);
    if (
      typeof item.item_type === 'string'
      && acceptedTypes.has(item.item_type)
      && titleOf(item)
      && results.length < MAX_RESULTS
    ) {
      results.push(item);
    }
  };

  for (const memo of [page?.contents_memo, page?.continuation_contents_memo]) {
    if (!memo?.getType || results.length >= MAX_RESULTS) continue;
    try {
      const memoItems = memo.getType(YTNodes.MusicResponsiveListItem, YTNodes.MusicTwoRowItem);
      const count = Math.min(memoItems.length, MAX_RESULTS);
      for (let index = 0; index < count; index += 1) {
        addCandidate(memoItems[index]);
        if (results.length >= MAX_RESULTS) break;
      }
    } catch {
      // Older or changed parser memo implementations are handled by the bounded walk below.
    }
  }

  type TraversalFrame = { children: unknown[]; index: number; depth: number };
  const getChildren = (value: object): unknown[] => {
    try {
      if (Array.isArray(value)) return value.slice(0, MAX_CHILDREN_PER_NODE);
      const record = value as Record<string, unknown>;
      return Object.keys(record)
        .slice(0, MAX_CHILDREN_PER_NODE)
        .map((key) => record[key]);
    } catch {
      return [];
    }
  };

  const stack: TraversalFrame[] = [{ children: [root], index: 0, depth: 0 }];
  let visitedNodes = 0;
  while (
    stack.length > 0
    && visitedNodes < MAX_VISITED_NODES
    && results.length < MAX_RESULTS
  ) {
    const frame = stack[stack.length - 1];
    if (frame.index >= frame.children.length) {
      stack.pop();
      continue;
    }

    const value = frame.children[frame.index++];
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);
    visitedNodes += 1;
    addCandidate(value);

    if (frame.depth < MAX_DEPTH && results.length < MAX_RESULTS) {
      const children = getChildren(value);
      if (children.length > 0) {
        stack.push({ children, index: 0, depth: frame.depth + 1 });
      }
    }
  }
  return results;
}

function normalizeMusicKey(value: string): string {
  return value.trim().toLocaleLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

function songOrVideoItems(items: RawMusicItem[]): RawMusicItem[] {
  const matching = items.filter((item) => item.item_type === 'song' || item.item_type === 'video');
  const songKeys = new Set(matching.filter((item) => item.item_type === 'song')
    .map((item) => normalizeMusicKey(titleOf(item)) + '::' + normalizeMusicKey(artistName(item))));
  return matching.filter((item) => item.item_type !== 'video'
    || !songKeys.has(normalizeMusicKey(titleOf(item)) + '::' + normalizeMusicKey(artistName(item))));
}

/**
 * youtubei.js 17 identifies its parsed shelves by their display heading.
 * YouTube Music localizes these headings from the session's hl setting,
 * while the library's accessors compare English strings. Prefer the typed
 * accessor, then use the shelf contents with a locale-tolerant title match.
 */
function shelfItems(response: MusicSearchResponse, key: 'songs' | 'albums' | 'artists'): unknown[] {
  const direct = iterableItems(response[key]?.contents);
  if (direct.length) return direct;

  const labels: Record<typeof key, string[]> = {
    songs: ['songs', 'song', 'şarkılar', 'şarkı'],
    albums: ['albums', 'album', 'albümler', 'albüm'],
    artists: ['artists', 'artist', 'sanatçılar', 'sanatçı'],
  };
  for (const section of iterableItems(response.contents)) {
    if (!section || typeof section !== 'object') continue;
    const record = section as { title?: unknown; contents?: unknown };
    const heading = itemText(record.title).toLocaleLowerCase('tr-TR').trim();
    if (labels[key].includes(heading)) {
      const contents = iterableItems(record.contents);
      if (contents.length) return contents;
    }
  }
  return [];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const searchCache = new Map<string, { expiresAt: number; value: YouTubeMusicSearchResults }>();
const inFlight = new Map<string, Promise<YouTubeMusicSearchResults>>();
let clientPromise: Promise<Innertube> | null = null;
const playbackClientPromises = new Map<ClientType, Promise<Innertube>>();

export interface YouTubeMusicAudioStream {
  url: string;
  mimeType: string;
  bitrate: number;
  userAgent: string;
  requestHeaders: Record<string, string>;
  expiresAtMs: number;
}

const audioStreamCache = new Map<string, { value: YouTubeMusicAudioStream; cacheUntil: number }>();
const audioStreamRequests = new Map<string, Promise<YouTubeMusicAudioStream>>();
const AUDIO_STREAM_CACHE_MS = 60_000;
const YOUTUBE_AUDIO_USER_AGENT =
  "com.google.android.youtube/21.03.36 (Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip";

export class YouTubeMusicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeMusicError';
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined'
    && Object.prototype.hasOwnProperty.call(window, '__TAURI_INTERNALS__');
}

function normalizeInput(input: RequestInfo | URL): { url: string; headers: Headers; method: string; request?: Request } {
  if (input instanceof Request) {
    return { url: input.url, headers: new Headers(input.headers), method: input.method, request: input };
  }
  return {
    url: input instanceof URL ? input.toString() : input,
    headers: new Headers(),
    method: 'GET',
  };
}

async function bodyToText(body: BodyInit | null | undefined): Promise<string | undefined> {
  if (body == null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body as ArrayBufferView);
  if (body instanceof Blob) return await body.text();
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    return await new Response(body).text();
  }
  throw new YouTubeMusicError('YouTube Music sent an unsupported request body.');
}

async function youtubeMusicFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = normalizeInput(input);
  const headers = new Headers(request.headers);
  if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  const method = (init?.method || request.method || 'GET').toUpperCase();
  const requestUrl = new URL(request.url);
  if (
    headers.get('x-youtube-client-name') === '67'
    && requestUrl.hostname === 'www.youtube.com'
    && requestUrl.pathname.startsWith('/youtubei/')
  ) {
    requestUrl.hostname = 'music.youtube.com';
  }
  const url = requestUrl.toString();
  const body = init?.body !== undefined
    ? await bodyToText(init.body)
    : request.request
      ? await request.request.clone().text()
      : undefined;
  const headerRecord: Record<string, string> = {};
  headers.forEach((value, key) => { headerRecord[key] = value; });

  if (isTauriRuntime()) {
    const response = await invoke<HttpProxyResponse>('youtube_music_http_request', {
      url,
      method,
      headers: headerRecord,
      body: body ?? null,
    });
    return new Response(response.body, {
      status: response.status,
      headers: response.headers,
    });
  }

  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({
      url,
      method,
      headers: headerRecord,
      data: body,
      responseType: 'text',
      connectTimeout: 20000,
      readTimeout: 25000,
    });
    const responseBody = typeof response.data === 'string'
      ? response.data
      : JSON.stringify(response.data ?? '');
    return new Response(responseBody, {
      status: response.status,
      headers: response.headers,
    });
  }

  // The web build can attempt the same public request. Some browsers reject InnerTube CORS;
  // the native Android and Tauri transports above are the supported app paths.
  return fetch(url, {
    ...init,
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    credentials: 'omit',
  });
}

async function refreshMusicClientMetadata(client: Innertube): Promise<void> {
  try {
    const response = await youtubeMusicFetch('https://music.youtube.com/', {
      headers: { Accept: 'text/html' },
    });
    if (!response.ok) return;

    const html = await response.text();
    const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1];
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
    if (!clientVersion) return;

    const session = client.session as unknown as {
      context: {
        client: {
          clientVersion: string;
          originalUrl?: string;
          mainAppWebInfo?: { graftUrl?: string };
        };
      };
      api_key?: string;
    };
    session.context.client.clientVersion = clientVersion;
    session.context.client.originalUrl = 'https://music.youtube.com';
    if (session.context.client.mainAppWebInfo) {
      session.context.client.mainAppWebInfo.graftUrl = 'https://music.youtube.com';
    }
    if (apiKey) session.api_key = apiKey;
  } catch {
    // A bundled youtubei.js client version remains available as a best-effort fallback.
  }
}

async function getMusicClient(): Promise<Innertube> {
  if (!clientPromise) {
    const pending = (async () => {
      const client = await Innertube.create({
        fetch: youtubeMusicFetch,
        client_type: ClientType.MUSIC,
        // youtubei.js 17 compares YT Music shelf headings to English strings.
        // Keep the API UI locale English so its songs/albums/artists accessors work.
        lang: 'en',
        location: 'AZ',
        generate_session_locally: true,
        retrieve_innertube_config: false,
        retrieve_player: false,
      });
      await refreshMusicClientMetadata(client);
      return client;
    })();
    pending.catch(() => {
      if (clientPromise === pending) clientPromise = null;
    });
    clientPromise = pending;
  }
  return clientPromise;
}

/**
 * A separate player-enabled client keeps catalog search lightweight while still
 * allowing youtubei.js to decipher short-lived audio stream URLs when playback
 * actually starts. Stream URLs are kept only in memory and refreshed frequently.
 */
/**
 * A player interpreter is required by youtubei.js to decipher YouTube's
 * short-lived signed audio URLs. It executes the public player script fetched
 * by youtubei.js; no account cookies or private session data are collected.
 */
let playerInterpreterInstalled = false;

function installYouTubePlayerInterpreter(): void {
  if (playerInterpreterInstalled) return;
  Platform.shim.eval = async (data) => new Function(data.output)();
  playerInterpreterInstalled = true;
}

type PlaybackClientCandidate = {
  clientType: ClientType;
  label: string;
};

/**
 * Use separate player sessions because YouTube may serve a different
 * availability response per client. Android Music is intentionally excluded:
 * it previously returned HTTP 400 / no playable audio for regular music videos.
 */
const PLAYBACK_CLIENTS: PlaybackClientCandidate[] = [
  { clientType: ClientType.MUSIC, label: 'WEB_REMIX' },
  { clientType: ClientType.VISIONOS, label: 'VISIONOS' },
  { clientType: ClientType.ANDROID_VR, label: 'ANDROID_VR' },
  { clientType: ClientType.WEB, label: 'WEB' },
  { clientType: ClientType.MWEB, label: 'MWEB' },
  { clientType: ClientType.WEB_CREATOR, label: 'WEB_CREATOR' },
  { clientType: ClientType.ANDROID, label: 'ANDROID' },
];

const FAILED_CLIENT_COOLDOWN_MS = 60_000;
const failedPlaybackClientsUntil = new Map<string, number>();
let lastSuccessfulPlaybackClient: ClientType | null = null;

async function getPlaybackClient(clientType: ClientType): Promise<Innertube> {
  installYouTubePlayerInterpreter();
  const cached = playbackClientPromises.get(clientType);
  if (cached) return cached;

  const pending = Innertube.create({
    fetch: youtubeMusicFetch,
    client_type: clientType,
    lang: 'en',
    location: 'AZ',
    generate_session_locally: true,
    retrieve_innertube_config: false,
    retrieve_player: true,
  });
  playbackClientPromises.set(clientType, pending);
  pending.catch(() => {
    if (playbackClientPromises.get(clientType) === pending) {
      playbackClientPromises.delete(clientType);
    }
  });
  return pending;
}

function playbackFailureKey(videoId: string, clientType: ClientType): string {
  return videoId + ':' + String(clientType);
}

function prunePlaybackFailureCache(now = Date.now()): void {
  if (failedPlaybackClientsUntil.size <= 240) return;
  for (const [key, until] of failedPlaybackClientsUntil) {
    if (until <= now) failedPlaybackClientsUntil.delete(key);
  }
  while (failedPlaybackClientsUntil.size > 240) {
    const oldestKey = failedPlaybackClientsUntil.keys().next().value;
    if (!oldestKey) break;
    failedPlaybackClientsUntil.delete(oldestKey);
  }
}

function markPlaybackClientFailed(videoId: string, clientType: ClientType): void {
  const now = Date.now();
  failedPlaybackClientsUntil.set(
    playbackFailureKey(videoId, clientType),
    now + FAILED_CLIENT_COOLDOWN_MS,
  );
  prunePlaybackFailureCache(now);
}

function orderedPlaybackClients(videoId: string): PlaybackClientCandidate[] {
  const now = Date.now();
  const available = PLAYBACK_CLIENTS.filter(({ clientType }) => {
    const until = failedPlaybackClientsUntil.get(playbackFailureKey(videoId, clientType)) || 0;
    return until <= now;
  });
  // Allow a fresh pass after the whole list has cooled down; transient service
  // failures must not permanently disable a video in this app session.
  const pool = available.length ? available : PLAYBACK_CLIENTS;
  return lastSuccessfulPlaybackClient
    ? [
        ...pool.filter(({ clientType }) => clientType === lastSuccessfulPlaybackClient),
        ...pool.filter(({ clientType }) => clientType !== lastSuccessfulPlaybackClient),
      ]
    : [...pool];
}

function shouldRefreshPlaybackClient(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || '');
  return /status code\s*(?:400|403|408|429|5\d\d)|http\s*(?:400|403|408|429|5\d\d)|decipher|signature|player.{0,24}(?:script|metadata)|timed?\s*out|network/i.test(message);
}

function playbackErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || 'unknown error');
  return message.replace(/https?:\/\/\S+/gi, '[stream endpoint]').replace(/\s+/g, ' ').trim().slice(0, 180);
}

async function resolvePlaybackWithClient(
  videoId: string,
  clientType: ClientType,
): Promise<YouTubeMusicAudioStream> {
  const resolveOnce = async () => {
    const client = await getPlaybackClient(clientType);
    const format = await client.getStreamingData(videoId, {
      type: 'audio',
      quality: 'best',
    });

    const record = format as unknown as {
      has_audio?: boolean;
      mime_type?: string;
      bitrate?: number;
      url?: string;
      signature_cipher?: string;
      cipher?: string;
    };
    if (!record.has_audio) {
      throw new YouTubeMusicError('Bu istemci oynatılabilir ses biçimi döndürmedi.');
    }

    const initialUrl = record.url ? new URL(record.url) : null;
    const needsDecipher = Boolean(record.signature_cipher || record.cipher)
      || Boolean(initialUrl?.searchParams.has('n'));
    const rawUrl = needsDecipher || !record.url
      ? await format.decipher(client.session.player)
      : record.url;

    if (!rawUrl) {
      throw new YouTubeMusicError('İstemci doğrudan ses URL’si döndürmedi.');
    }

    const streamUrl = new URL(rawUrl);
    const hostname = streamUrl.hostname.toLowerCase();
    if (
      streamUrl.protocol !== 'https:'
      || (hostname !== 'googlevideo.com' && !hostname.endsWith('.googlevideo.com'))
    ) {
      throw new YouTubeMusicError('Güvenli Google Video ses akışı doğrulanamadı.');
    }

    const expires = Number(streamUrl.searchParams.get('expire'));
    const expiresAtMs = Number.isFinite(expires) && expires > 0
      ? expires * 1000
      : Date.now() + 3 * 60 * 1000;
    if (expiresAtMs <= Date.now() + 20_000) {
      throw new YouTubeMusicError('YouTube kısa ömürlü ses bağlantısı zaten sona ermek üzere.');
    }

    const mimeType = String(record.mime_type || 'audio/mp4').split(';', 1)[0].trim().toLowerCase();
    if (!mimeType.startsWith('audio/')) {
      throw new YouTubeMusicError('YouTube video biçimi döndürdü; ses biçimi kabul edilmedi.');
    }

    const origin = clientType === ClientType.MUSIC
      ? 'https://music.youtube.com'
      : clientType === ClientType.MWEB
        ? 'https://m.youtube.com'
        : 'https://www.youtube.com';
    const userAgent = client.session.context.client.userAgent || YOUTUBE_AUDIO_USER_AGENT;

    return {
      url: streamUrl.toString(),
      mimeType,
      bitrate: Number(record.bitrate) || 0,
      userAgent,
      requestHeaders: {
        Accept: '*/*',
        Origin: origin,
        Referer: origin + '/',
        'User-Agent': userAgent,
      },
      expiresAtMs,
    };
  };

  try {
    return await resolveOnce();
  } catch (firstError) {
    if (!shouldRefreshPlaybackClient(firstError)) throw firstError;

    // Refresh at most once for this client to recover changed player scripts,
    // stale client metadata and transient server/network errors.
    playbackClientPromises.delete(clientType);
    try {
      return await resolveOnce();
    } catch (retryError) {
      throw new YouTubeMusicError(
        playbackErrorText(firstError) + ' (fresh-session retry: ' + playbackErrorText(retryError) + ')',
      );
    }
  }
}

/**
 * Resolve a short-lived direct audio stream. Native Android resolution is
 * attempted by the caller first; this independent client ladder is the
 * fallback. Signed URLs stay in memory only and are refreshed when needed.
 */
export async function resolveYouTubeMusicAudioStream(
  videoId: string,
): Promise<YouTubeMusicAudioStream> {
  const normalizedId = videoId.trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(normalizedId)) {
    throw new YouTubeMusicError('YouTube Music parçasının video kimliği geçersiz.');
  }

  const cached = audioStreamCache.get(normalizedId);
  if (cached && cached.cacheUntil > Date.now()) return cached.value;

  const activeRequest = audioStreamRequests.get(normalizedId);
  if (activeRequest) return activeRequest;

  const pending = (async () => {
    try {
      const failures: string[] = [];
      for (const candidate of orderedPlaybackClients(normalizedId)) {
        try {
          const stream = await resolvePlaybackWithClient(normalizedId, candidate.clientType);
          lastSuccessfulPlaybackClient = candidate.clientType;
          failedPlaybackClientsUntil.delete(playbackFailureKey(normalizedId, candidate.clientType));

          const value: YouTubeMusicAudioStream = {
            url: stream.url,
            mimeType: stream.mimeType,
            bitrate: Math.max(0, Number(stream.bitrate) || 0),
            userAgent: stream.userAgent,
            requestHeaders: stream.requestHeaders,
            expiresAtMs: stream.expiresAtMs,
          };
          const cacheUntil = Math.min(value.expiresAtMs - 20_000, Date.now() + AUDIO_STREAM_CACHE_MS);
          audioStreamCache.set(normalizedId, { value, cacheUntil });
          if (audioStreamCache.size > 80) {
            const firstKey = audioStreamCache.keys().next().value;
            if (firstKey) audioStreamCache.delete(firstKey);
          }
          return value;
        } catch (error) {
          markPlaybackClientFailed(normalizedId, candidate.clientType);
          failures.push(candidate.label + ': ' + playbackErrorText(error));
        }
      }

      throw new YouTubeMusicError(
        'YouTube Music ses akışı mevcut istemcilerle çözümlenemedi. ' + failures.join(' | '),
      );
    } catch (error) {
      if (error instanceof YouTubeMusicError) throw error;
      const message = error instanceof Error ? error.message : 'Bilinmeyen akış hatası';
      throw new YouTubeMusicError('YouTube Music ses akışı çözümlenemedi: ' + playbackErrorText(message));
    } finally {
      audioStreamRequests.delete(normalizedId);
    }
  })();

  audioStreamRequests.set(normalizedId, pending);
  return pending;
}

function itemText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && 'toString' in value) {
    const result = String(value).trim();
    return result === '[object Object]' ? '' : result;
  }
  return '';
}

function bestArtwork(item: RawMusicItem): string {
  const candidates: Array<{ url: string; width: number; height: number }> = [];
  const seen = new WeakSet<object>();
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    const record = value as { url?: unknown; width?: unknown; height?: unknown };
    if (typeof record.url === 'string' && /^https?:\/\//i.test(record.url)) {
      candidates.push({
        url: record.url.startsWith('//') ? 'https:' + record.url : record.url,
        width: typeof record.width === 'number' ? record.width : 0,
        height: typeof record.height === 'number' ? record.height : 0,
      });
    }
    Object.values(value).forEach(visit);
  };
  visit(item.thumbnails);
  visit(item.thumbnail);
  candidates.sort((a, b) => (b.width * b.height) - (a.width * a.height));
  return candidates[0]?.url || '';
}

function artistName(item: RawMusicItem): string {
  const artistNames = item.artists?.map((artist) => artist.name).filter((name): name is string => Boolean(name)) || [];
  const authorNames = item.authors?.map((artist) => artist.name).filter((name): name is string => Boolean(name)) || [];
  if (artistNames.length) return artistNames.join(', ');
  if (authorNames.length) return authorNames.join(', ');
  if (item.author?.name) return item.author.name;
  const subtitle = itemText(item.subtitle);
  if (subtitle) return subtitle.split(/\s*[•·|]\s*/)[0]?.trim() || subtitle;
  return 'YouTube Music';
}

function titleOf(item: RawMusicItem): string {
  return itemText(item.title) || item.name?.trim() || '';
}

function videoIdOf(item: RawMusicItem): string {
  const id = item.endpoint?.payload?.videoId || item.id || '';
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
}

function findBrowseId(value: unknown, depth = 0): string {
  if (!value || typeof value !== 'object' || depth > 6) return '';
  const record = value as { browseId?: unknown; payload?: unknown; endpoint?: unknown; navigationEndpoint?: unknown };
  if (typeof record.browseId === 'string') return record.browseId;
  return findBrowseId(record.payload, depth + 1)
    || findBrowseId(record.endpoint, depth + 1)
    || findBrowseId(record.navigationEndpoint, depth + 1);
}

function browseIdOf(item: RawMusicItem): string {
  return findBrowseId(item.endpoint) || findBrowseId(item.navigationEndpoint) || item.id || '';
}

function durationOf(item: RawMusicItem): number {
  if (typeof item.duration?.seconds === 'number') return item.duration.seconds;
  if (typeof item.duration_seconds === 'number') return item.duration_seconds;
  const text = item.duration?.text || '';
  const parts = text.split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function albumInfo(item: RawMusicItem): { title: string; id: string } {
  for (const column of item.flex_columns?.slice(1) || []) {
    const title = itemText(column.title);
    const runs = column.title?.runs || [];
    const browseId = runs
      .map((run) => findBrowseId(run.endpoint) || findBrowseId(run.navigationEndpoint))
      .find((id) => id.startsWith('MPRE')) || '';
    if (browseId && title) return { title, id: browseId };
  }
  return { title: '', id: '' };
}

function mapTrack(value: unknown): Track | null {
  const item = value as RawMusicItem;
  const videoId = videoIdOf(item);
  const title = titleOf(item);
  if (!videoId || !title) return null;
  const album = albumInfo(item);
  const artist = artistName(item);
  const artwork = bestArtwork(item) || ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg');
  return {
    id: 'youtube-music-' + videoId,
    title,
    artist,
    album: album.title || '',
    albumId: album.id || ('youtube-music-album-' + videoId),
    durationSec: durationOf(item),
    coverUrl: artwork,
    category: 'songs',
    accentColor: '#9b72ff',
    ambientColor: '#11151e',
    bpm: 0,
    rootNoteHz: 0,
    fileSizeMb: 0,
    provider: 'youtube-music',
    providerTrackId: videoId,
    downloadable: false,
  };
}

function mapAlbum(value: unknown): Album | null {
  const item = value as RawMusicItem;
  const id = browseIdOf(item);
  const title = titleOf(item);
  if (!id || !title) return null;
  return {
    id,
    title,
    artist: artistName(item),
    year: Number(item.year) || 0,
    coverUrl: bestArtwork(item) || `${import.meta.env.BASE_URL}zuno-icon.svg`,
    accentColor: '#9b72ff',
    trackIds: [],
  };
}

function mapArtist(value: unknown): Artist | null {
  const item = value as RawMusicItem;
  const rawId = browseIdOf(item);
  const id = rawId.startsWith('MPLA') ? rawId.slice(4) : rawId;
  const name = titleOf(item);
  if (!id.startsWith('UC') || !name) return null;
  return {
    id,
    name,
    genre: 'YouTube Music',
    monthlyListeners: item.subscribers || item.subscriber_count || 'YouTube Music',
    coverUrl: bestArtwork(item),
  };
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export async function searchYouTubeMusic(
  query: string,
  options: { signal?: AbortSignal; type?: 'all' | 'song' | 'video' | 'album' | 'artist' | 'playlist' } = {},
): Promise<YouTubeMusicSearchResults> {
  const normalized = query.trim();
  if (normalized.length < 2) return { tracks: [], albums: [], artists: [] };
  const searchType = options.type || 'all';
  const cacheKey = normalized.toLocaleLowerCase('tr-TR') + '::' + searchType;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const pending = (async () => {
    try {
      if (options.signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError');
      const client = await getMusicClient();
      const [mixed, artistsResponse] = await Promise.all([
        client.music.search(normalized, searchType === 'all' ? undefined : { type: searchType }),
        searchType === 'all'
          ? client.music.search(normalized, { type: 'artist' }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (options.signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError');
      const mixedResponse = mixed as unknown as MusicSearchResponse;
      const artistResponse = artistsResponse as unknown as MusicSearchResponse | null;
      const mixedItems = collectMusicItems(mixedResponse.page, new Set(['artist', 'song', 'video', 'album']));
      const artistPageItems = artistResponse
        ? collectMusicItems(artistResponse.page, new Set(['artist']))
        : [];
      const tracks = uniqueById([
        ...shelfItems(mixedResponse, 'songs'),
        ...songOrVideoItems(mixedItems),
      ].map(mapTrack).filter((item): item is Track => Boolean(item)));
      const albums = uniqueById([
        ...shelfItems(mixedResponse, 'albums'),
        ...mixedItems.filter((item) => item.item_type === 'album'),
      ].map(mapAlbum).filter((item): item is Album => Boolean(item)));
      const artists = uniqueById([
        ...shelfItems(mixedResponse, 'artists'),
        ...(artistResponse ? shelfItems(artistResponse, 'artists') : []),
        ...mixedItems.filter((item) => item.item_type === 'artist'),
        ...artistPageItems,
      ].map(mapArtist).filter((item): item is Artist => Boolean(item)));

      const value: YouTubeMusicSearchResults = { tracks, albums, artists };
      if (tracks.length === 0 && albums.length === 0 && artists.length === 0) {
        throw new YouTubeMusicError('YouTube Music bu arama için sonuç döndürmedi.');
      }
      searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value });
      return value;
    } catch (error) {
      if (error instanceof YouTubeMusicError) throw error;
      const message = error instanceof Error ? error.message : 'Bilinmeyen ağ hatası';
      throw new YouTubeMusicError(
        'YouTube Music kataloğuna bağlanılamadı: ' + message + '. İnternet bağlantını kontrol et.'
      );
    } finally {
      inFlight.delete(cacheKey);
    }
  })();
  inFlight.set(cacheKey, pending);
  return pending;
}

export interface YouTubeMusicHomeSection {
  id: string;
  title: string;
  tracks: Track[];
}

export interface YouTubeMusicHomeResults extends YouTubeMusicSearchResults {
  sections: YouTubeMusicHomeSection[];
}

const HOME_CACHE_TTL_MS = 15 * 60 * 1000;
let homeCatalogCache: { expiresAt: number; value: YouTubeMusicHomeResults } | null = null;
let homeCatalogRequest: Promise<YouTubeMusicHomeResults> | null = null;

/**
 * Loads the real YouTube Music home feed and supplements it with two public
 * song shelves when needed. This replaces the old single "popular songs"
 * search that left the Home screen nearly empty.
 */
export async function loadYouTubeMusicHome(
  options: { signal?: AbortSignal } = {},
): Promise<YouTubeMusicHomeResults> {
  const cached = homeCatalogCache;
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (homeCatalogRequest) return homeCatalogRequest;

  const pending = (async () => {
    const client = await getMusicClient();
    if (options.signal?.aborted) {
      throw new DOMException('The request was cancelled.', 'AbortError');
    }

    // Load the personalised home feed first. Extra searches are only used as a
    // fallback when the feed is empty or unusually small, avoiding three large
    // simultaneous YouTube responses on every cold app launch.
    const feedResult = await Promise.allSettled([client.music.getHomeFeed()]);
    if (options.signal?.aborted) {
      throw new DOMException('The request was cancelled.', 'AbortError');
    }

    const homeFeed = feedResult[0].status === 'fulfilled' ? feedResult[0].value : null;
    const acceptedTypes = new Set(['artist', 'song', 'video', 'album']);
    const feedPageItems = homeFeed
      ? collectMusicItems(homeFeed.page, acceptedTypes)
      : [];
    // YouTube Music places additional album/new-release shelves further down
    // the home feed. Read more than the first screenful so the app can show
    // real album and artist artwork instead of only a couple of song rows.
    const feedShelves = homeFeed
      ? iterableItems((homeFeed as unknown as { shelves?: unknown }).shelves).slice(0, 14)
      : [];
    const feedShelfItems: RawMusicItem[] = [];
    const feedSections = feedShelves
      .map((shelf, index) => {
        const shelfRecord = shelf as { title?: unknown };
        const shelfItems = collectMusicItems(shelf, acceptedTypes);
        feedShelfItems.push(...shelfItems);
        const shelfTracks = uniqueById(
          shelfItems
            .filter((item) => item.item_type === 'song' || item.item_type === 'video')
            .map(mapTrack)
            .filter((item): item is Track => Boolean(item)),
        );
        return {
          id: 'youtube-home-' + index,
          title: itemText(shelfRecord.title) || 'Müzik önerileri',
          tracks: shelfTracks.slice(0, 16),
        };
      })
      .filter((section) => section.tracks.length > 0);

    const feedItems = [...feedPageItems, ...feedShelfItems];
    const feedTracks = uniqueById(feedItems
      .filter((item) => item.item_type === 'song' || item.item_type === 'video')
      .map(mapTrack)
      .filter((item): item is Track => Boolean(item))).slice(0, 100);
    const feedAlbums = uniqueById(feedItems
      .filter((item) => item.item_type === 'album')
      .map(mapAlbum)
      .filter((item): item is Album => Boolean(item))).slice(0, 60);
    const feedArtists = uniqueById(feedItems
      .filter((item) => item.item_type === 'artist')
      .map(mapArtist)
      .filter((item): item is Artist => Boolean(item))).slice(0, 60);

    let popular: YouTubeMusicSearchResults | null = null;
    let newMusic: YouTubeMusicSearchResults | null = null;
    let albumPicks: YouTubeMusicSearchResults | null = null;
    let newAlbums: YouTubeMusicSearchResults | null = null;
    let artistPicks: YouTubeMusicSearchResults | null = null;
    let popularError: unknown = null;

    // Fill gaps by content type. The Music search endpoint supports explicit
    // album and artist filters; this avoids pretending every song thumbnail is
    // an album cover and gives the Home screen genuine catalog entities.
    const supplementTasks: Array<Promise<YouTubeMusicSearchResults | null>> = [
      ...(feedTracks.length < 28 ? [
        searchYouTubeMusic('popular songs', { signal: options.signal }),
        searchYouTubeMusic('new music', { signal: options.signal }),
      ] : []),
      ...(feedAlbums.length < 10 ? [
        searchYouTubeMusic('popular albums', { signal: options.signal, type: 'album' }),
        searchYouTubeMusic('new albums', { signal: options.signal, type: 'album' }),
      ] : []),
      ...(feedArtists.length < 8 ? [
        searchYouTubeMusic('popular music artists', { signal: options.signal, type: 'artist' }),
      ] : []),
    ];
    const supplementResults = await Promise.allSettled(supplementTasks);
    if (options.signal?.aborted) {
      throw new DOMException('The request was cancelled.', 'AbortError');
    }

    let supplementIndex = 0;
    if (feedTracks.length < 28) {
      const popularResult = supplementResults[supplementIndex++];
      const newMusicResult = supplementResults[supplementIndex++];
      if (popularResult?.status === 'fulfilled') popular = popularResult.value || null;
      else if (popularResult?.status === 'rejected') popularError = popularResult.reason;
      if (newMusicResult?.status === 'fulfilled') newMusic = newMusicResult.value || null;
    }
    if (feedAlbums.length < 10) {
      const albumsResult = supplementResults[supplementIndex++];
      const newAlbumsResult = supplementResults[supplementIndex++];
      if (albumsResult?.status === 'fulfilled') albumPicks = albumsResult.value || null;
      if (newAlbumsResult?.status === 'fulfilled') newAlbums = newAlbumsResult.value || null;
    }
    if (feedArtists.length < 8) {
      const artistsResult = supplementResults[supplementIndex++];
      if (artistsResult?.status === 'fulfilled') artistPicks = artistsResult.value || null;
    }

    const sections = [...feedSections];
    if (popular?.tracks.length) {
      sections.push({
        id: 'youtube-popular',
        title: 'Popüler parçalar',
        tracks: popular.tracks.slice(0, 20),
      });
    }
    if (newMusic?.tracks.length) {
      sections.push({
        id: 'youtube-new-music',
        title: 'Yeni müzikler',
        tracks: newMusic.tracks.slice(0, 20),
      });
    }
    if (sections.length === 0 && feedTracks.length > 0) {
      sections.push({
        id: 'youtube-home-fallback',
        title: 'YouTube Music ana sayfası',
        tracks: feedTracks.slice(0, 20),
      });
    }

    const tracks = uniqueById([
      ...feedTracks,
      ...(popular?.tracks || []),
      ...(newMusic?.tracks || []),
    ]).slice(0, 160);
    const albums = uniqueById([
      ...feedAlbums,
      ...(albumPicks?.albums || []),
      ...(newAlbums?.albums || []),
      ...(popular?.albums || []),
      ...(newMusic?.albums || []),
    ]).slice(0, 100);
    const artists = uniqueById([
      ...feedArtists,
      ...(artistPicks?.artists || []),
      ...(popular?.artists || []),
      ...(newMusic?.artists || []),
    ]).slice(0, 100);

    if (tracks.length === 0) {
      const feedError = feedResult[0].status === 'rejected' ? feedResult[0].reason : null;
      const reason = feedError || popularError;
      if (reason instanceof Error) throw new YouTubeMusicError(reason.message);
      throw new YouTubeMusicError('YouTube Music ana sayfa kataloğunda şu anda oynatılabilir parça bulunamadı.');
    }

    const value: YouTubeMusicHomeResults = { tracks, albums, artists, sections };
    homeCatalogCache = { expiresAt: Date.now() + HOME_CACHE_TTL_MS, value };
    return value;
  })();

  homeCatalogRequest = pending;
  try {
    return await pending;
  } finally {
    if (homeCatalogRequest === pending) homeCatalogRequest = null;
  }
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
