import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Track } from '../types/music';
import { getAudioFile } from './localAudioLibrary';

export interface NativePlaybackTrack {
  id: string;
  url: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  userAgent: string;
  requestHeaders?: Record<string, string>;
}

export interface NativePlaybackQueueItem {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

export interface NativePlaybackState {
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  queue?: NativePlaybackQueueItem[];
  repeatMode?: 'off' | 'one' | 'all';
  shuffleEnabled?: boolean;
  playWhenReady?: boolean;
  isLoading?: boolean;
  isReady?: boolean;
  playbackState?: number;
  isEnded?: boolean;
  isForegroundService?: boolean;
  isServiceCreated?: boolean;
  hasPlayer?: boolean;
  currentMediaId?: string;
  currentTitle?: string;
  currentArtist?: string;
  currentAlbum?: string;
  currentArtworkUrl?: string;
  errorMessage?: string;
}

export interface NativeResolvedAudioStream {
  url: string;
  mimeType: string;
  bitrate: number;
  userAgent: string;
  requestHeaders?: Record<string, string>;
  expiresAtMs?: number;
}

export type NativeDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error';

export interface NativeDownloadSnapshot {
  id: string;
  status: NativeDownloadStatus;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  track: Track;
  errorMessage?: string;
}

interface ZunoPlaybackPlugin {
  play(track: NativePlaybackTrack): Promise<void>;
  setQueue(options: { tracks: NativePlaybackTrack[]; startIndex: number }): Promise<void>;
  setRepeatMode(options: { mode: 'off' | 'one' | 'all' }): Promise<void>;
  setShuffleMode(options: { enabled: boolean }): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  seek(options: { positionMs: number }): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  getState(): Promise<NativePlaybackState>;
  beginLocalAudioImport(options: { id: string; sizeBytes: number }): Promise<void>;
  appendLocalAudioChunk(options: { id: string; dataBase64: string; sizeBytes: number }): Promise<{ writtenBytes: number }>;
  finishLocalAudioImport(options: { id: string; sizeBytes: number }): Promise<{ uri: string; sizeBytes: number }>;
  cancelLocalAudioImport(options: { id: string }): Promise<void>;
  getLocalAudioUri(options: { id: string }): Promise<{ uri: string; sizeBytes: number }>;
  deleteLocalAudio(options: { id: string }): Promise<void>;
  resolveAudio(options: { videoId: string }): Promise<NativeResolvedAudioStream>;
  downloadTrack(options: { track: Track; stream: NativeResolvedAudioStream }): Promise<void>;
  getDownloads(): Promise<{ downloads: NativeDownloadSnapshot[] }>;
  pauseDownload(options: { id: string }): Promise<void>;
  resumeDownload(options: { id: string; track: Track; stream: NativeResolvedAudioStream }): Promise<void>;
  removeDownload(options: { id: string }): Promise<void>;
  addListener(
    eventName: 'downloadChanged',
    listenerFunc: (snapshot: NativeDownloadSnapshot) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'downloadRemoved',
    listenerFunc: (event: { id: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativePlayback = registerPlugin<ZunoPlaybackPlugin>('ZunoPlayback');

export const isAndroidNativePlayback = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const NATIVE_AUDIO_CHUNK_BYTES = 256 * 1024;
const MAX_NATIVE_AUDIO_BYTES = 512 * 1024 * 1024;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const segmentSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += segmentSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + segmentSize, bytes.length)));
  }
  return btoa(binary);
}

export async function ensureNativeLocalAudioFile(
  id: string,
  sourceBlob?: Blob,
): Promise<{ uri: string; sizeBytes: number }> {
  const existing = await NativePlayback.getLocalAudioUri({ id });
  if (existing.uri) return existing;

  const stored = sourceBlob ? null : await getAudioFile(id);
  const blob = sourceBlob || stored?.blob;
  if (!blob || blob.size <= 0) {
    throw new Error('Yerel müzik dosyası cihaz kütüphanesinde bulunamadı.');
  }
  if (blob.size > MAX_NATIVE_AUDIO_BYTES) {
    throw new Error('Arka plan oynatması için dosya boyutu 512 MB sınırını aşıyor.');
  }

  await NativePlayback.beginLocalAudioImport({ id, sizeBytes: blob.size });
  try {
    for (let offset = 0; offset < blob.size; offset += NATIVE_AUDIO_CHUNK_BYTES) {
      const chunk = blob.slice(offset, Math.min(offset + NATIVE_AUDIO_CHUNK_BYTES, blob.size));
      const encoded = arrayBufferToBase64(await chunk.arrayBuffer());
      const result = await NativePlayback.appendLocalAudioChunk({ id, dataBase64: encoded, sizeBytes: blob.size });
      if (result.writtenBytes !== chunk.size) {
        throw new Error('Yerel müzik aktarımı eksik tamamlandı.');
      }
    }
    const saved = await NativePlayback.finishLocalAudioImport({ id, sizeBytes: blob.size });
    if (!saved.uri || saved.sizeBytes !== blob.size) {
      throw new Error('Yerel müzik dosyası doğrulanamadı.');
    }
    return saved;
  } catch (error) {
    await NativePlayback.cancelLocalAudioImport({ id }).catch(() => undefined);
    throw error;
  }
}

export async function waitForNativePlaybackReady(
  mediaId: string,
  timeoutMs = 15_000,
): Promise<NativePlaybackState> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await NativePlayback.getState();
    if (state.errorMessage) throw new Error(state.errorMessage);
    if (state.currentMediaId && state.currentMediaId !== mediaId) {
      throw new Error('Oynatma isteği başka bir parçayla değiştirildi.');
    }
    if (
      state.currentMediaId === mediaId &&
      state.isReady &&
      (state.playWhenReady || state.isPlaying)
    ) {
      return state;
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
  }
  throw new Error('Android ses oynatıcısı 15 saniye içinde hazır olmadı.');
}

export const zunoNativePlayback = NativePlayback;
