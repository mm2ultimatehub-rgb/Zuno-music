import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Track } from '../types/music';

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

export const zunoNativePlayback = NativePlayback;
