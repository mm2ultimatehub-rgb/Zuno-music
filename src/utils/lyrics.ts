export interface LyricsLine {
  timeMs: number;
  text: string;
}

export interface TrackLyrics {
  plainLyrics: string | null;
  syncedLyrics: string | null;
  instrumental: boolean;
  lines: LyricsLine[];
  source: "LRCLIB";
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LRCLIB_BASE = "https://lrclib.net";
const CLIENT_ID = "ZUNO Music/0.1.0 (https://github.com/mm2ultimatehub-rgb/Zuno-music)";
const cache = new Map<string, TrackLyrics | null>();

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function hasUsableLyrics(record: LrclibRecord): boolean {
  return Boolean(
    record.instrumental ||
    (typeof record.syncedLyrics === "string" && record.syncedLyrics.trim()) ||
    (typeof record.plainLyrics === "string" && record.plainLyrics.trim()),
  );
}

export function parseSyncedLyrics(value: string | null | undefined): LyricsLine[] {
  if (!value) return [];
  const result: LyricsLine[] = [];

  for (const rawLine of value.split(/\r?\n/)) {
    const timestamps: number[] = [];
    const matcher = /\[(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]/g;
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(rawLine)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = (match[3] || "0").padEnd(3, "0").slice(0, 3);
      if (seconds >= 60) continue;
      timestamps.push(minutes * 60_000 + seconds * 1_000 + Number(fraction));
    }

    const text = rawLine.replace(matcher, "").trim();
    if (!text) continue;
    for (const timeMs of timestamps) result.push({ timeMs, text });
  }

  return result.sort((a, b) => a.timeMs - b.timeMs);
}

function toTrackLyrics(record: LrclibRecord): TrackLyrics | null {
  if (!hasUsableLyrics(record)) return null;
  const syncedLyrics = record.syncedLyrics?.trim() || null;
  const plainLyrics = record.plainLyrics?.trim() || null;
  return {
    plainLyrics,
    syncedLyrics,
    instrumental: Boolean(record.instrumental),
    lines: parseSyncedLyrics(syncedLyrics),
    source: "LRCLIB",
  };
}

async function requestJson<T>(url: URL, signal?: AbortSignal): Promise<T | null> {
  const response = await fetch(url.toString(), {
    signal,
    headers: {
      "X-User-Agent": CLIENT_ID,
      Accept: "application/json",
    },
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? "Lyrics service rate limit reached."
        : `Lyrics service returned HTTP ${response.status}.`,
    );
  }
  return await response.json() as T;
}

function similarity(left: string, right: string): number {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const aWords = new Set(a.split(" "));
  const bWords = new Set(b.split(" "));
  const intersection = [...aWords].filter((word) => bWords.has(word)).length;
  return intersection / Math.max(aWords.size, bWords.size);
}

function chooseBestRecord(
  records: LrclibRecord[],
  track: { title: string; artist: string; album: string; durationSec: number },
): LrclibRecord | null {
  const candidates = records
    .filter(hasUsableLyrics)
    .map((record) => {
      const titleScore = similarity(track.title, record.trackName || "");
      const artistScore = similarity(track.artist, record.artistName || "");
      const albumScore = track.album ? similarity(track.album, record.albumName || "") : 0;
      const durationDifference = track.durationSec > 0 && record.duration
        ? Math.abs(track.durationSec - record.duration)
        : 0;
      const durationPenalty = track.durationSec > 0 && record.duration
        ? Math.min(durationDifference / 60, 0.6)
        : 0;
      return {
        record,
        score: titleScore * 4 + artistScore * 4 + albumScore - durationPenalty,
        valid: titleScore >= 0.75 && artistScore >= 0.5 &&
          !(track.durationSec > 0 && record.duration && durationDifference > 20),
      };
    })
    .filter((candidate) => candidate.valid)
    .sort((a, b) => b.score - a.score);

  return candidates[0]?.record || null;
}

export async function fetchTrackLyrics(
  track: { title: string; artist: string; album: string; durationSec: number },
  signal?: AbortSignal,
): Promise<TrackLyrics | null> {
  const title = track.title.trim();
  const artist = track.artist.trim();
  if (!title || !artist) return null;

  const cacheKey = [
    normalize(title),
    normalize(artist),
    normalize(track.album || ""),
    Math.round(track.durationSec || 0),
  ].join("|");
  if (cache.has(cacheKey)) return cache.get(cacheKey) || null;

  let record: LrclibRecord | null = null;
  if (track.durationSec > 0 && track.durationSec <= 3600) {
    const exactUrl = new URL("/api/get", LRCLIB_BASE);
    exactUrl.searchParams.set("track_name", title);
    exactUrl.searchParams.set("artist_name", artist);
    if (track.album.trim()) exactUrl.searchParams.set("album_name", track.album.trim());
    exactUrl.searchParams.set("duration", String(Math.round(track.durationSec)));
    record = await requestJson<LrclibRecord>(exactUrl, signal);
  }

  if (!record) {
    const searchUrl = new URL("/api/search", LRCLIB_BASE);
    searchUrl.searchParams.set("track_name", title);
    searchUrl.searchParams.set("artist_name", artist);
    if (track.album.trim()) searchUrl.searchParams.set("album_name", track.album.trim());
    const matches = await requestJson<LrclibRecord[]>(searchUrl, signal);
    record = chooseBestRecord(Array.isArray(matches) ? matches : [], track);
  }

  const lyrics = record ? toTrackLyrics(record) : null;
  cache.set(cacheKey, lyrics);
  return lyrics;
}
