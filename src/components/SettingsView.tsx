import React, { useState } from 'react';
import { t, useTranslation } from '../utils/i18n';
import type { AppLanguage, FluidShapeId, TabIndicatorStyle, ThemeMode, ZunoSettings } from '../types/music';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  HardDrive,
  Info,
  Palette,
  Play,
  RefreshCw,
  Sparkles,
  Sliders,
  Volume2,
} from 'lucide-react';
import { ACCENT_SWATCHES } from '../data/zunoCatalog';
import { MorphingSwitch } from './fluid/MorphingSwitch';
import { LiquidSlider } from './fluid/LiquidSlider';
import { MorphingLoader } from './fluid/MorphingLoader';
import { formatFileSize } from '../utils/zunoLogic';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { checkForZunoUpdate, type ZunoReleaseCheck } from '../utils/appUpdates';

interface SettingsViewProps {
  settings: ZunoSettings;
  language: AppLanguage;
  onUpdate: (patch: Partial<ZunoSettings>) => void;
  storageUsedMb: number;
  onClearCache: () => void;
  onBack: () => void;
  darkMode: boolean;
}

const KNOB_SHAPES: { id: FluidShapeId; label: string }[] = [
  { id: 'sq', label: 'Kare' },
  { id: 'sun', label: 'Güneş' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  language,
  onUpdate,
  storageUsedMb,
  onClearCache,
  onBack,
  darkMode,
}) => {
  const tr = useTranslation();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('Yüklü sürüm: v' + (import.meta.env.VITE_APP_VERSION || '0.1.0'));
  const [updateRelease, setUpdateRelease] = useState<ZunoReleaseCheck | null>(null);

  const cardCls = darkMode
    ? 'border-white/[0.08] bg-[#11151e]'
    : 'border-slate-200 bg-white shadow-sm';

  const handleUpdateCheck = async () => {
    setCheckingUpdate(true);
    setUpdateRelease(null);
    setUpdateMsg('GitHub Releases üzerinden sürüm denetleniyor...');
    try {
      const release = await checkForZunoUpdate();
      setUpdateRelease(release);
      if (release.hasUpdate) {
        setUpdateMsg('Yeni sürüm bulundu: v' + release.latestVersion + ' (yüklü: v' + release.currentVersion + ')');
      } else {
        setUpdateMsg('ZUNO v' + release.currentVersion + ' güncel. Son yayımlanan sürüm: v' + release.latestVersion);
      }
    } catch (error) {
      setUpdateMsg(error instanceof Error ? error.message : 'Güncelleme denetimi başarısız.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const openReleaseLink = async (url: string) => {
    try {
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.location.assign(url);
    }
  };

  const groupCls = 'rounded-3xl border p-4 ' + cardCls;
  const summaryCls = 'flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl py-1 [&::-webkit-details-marker]:hidden';
  const subTextCls = 'text-xs opacity-65';

  return (
    <div className="space-y-4 pb-10">
      <header className="flex items-center gap-3">
        <button
          type="button"
          aria-label={tr('Geri dön')}
          onClick={onBack}
          className={'flex h-10 w-10 items-center justify-center rounded-full border ' + (darkMode ? 'border-white/10 hover:bg-white/10' : 'border-slate-200 hover:bg-slate-100')}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight">{t('settings', language)}</h1>
          <p className={subTextCls}>{tr('Temel görünüm ve dinleme tercihleri')}</p>
        </div>
      </header>

      <section className={groupCls + ' space-y-3'}>
        <div>
          <h2 className="font-display text-base font-semibold">{t('language', language)}</h2>
          <p className={subTextCls}>{t('languageHint', language)}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {([['tr', 'Türkçe'], ['en', 'English'], ['ru', 'Русский']] as [AppLanguage, string][]).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onUpdate({ language: value })}
              aria-pressed={language === value}
              className={'h-10 rounded-xl border text-sm font-medium transition-colors ' + (language === value ? 'border-transparent' : 'border-current/15 opacity-75')}
              style={language === value ? { backgroundColor: settings.accentColor, color: '#0b0e16' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className={groupCls + ' space-y-4'}>
        <div className="flex items-center gap-2.5">
          <Palette className="h-5 w-5" style={{ color: settings.accentColor }} />
          <h2 className="font-display text-base font-semibold">{tr('Görünüm ve Tema')}</h2>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium opacity-70">{tr('Tema modu')}</div>
          <div className={'grid grid-cols-3 gap-1 rounded-2xl p-1 ' + (darkMode ? 'bg-white/[0.05]' : 'bg-slate-100')}>
            {([
              { id: 'dark', label: tr('Koyu tema') },
              { id: 'light', label: tr('Açık tema') },
              { id: 'system', label: tr('Sistem') },
            ] as { id: ThemeMode; label: string }[]).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onUpdate({ theme: option.id })}
                className={'h-9 rounded-xl text-xs font-semibold transition-colors ' + (settings.theme === option.id ? 'shadow-sm' : 'opacity-65 hover:opacity-100')}
                style={settings.theme === option.id ? { backgroundColor: settings.accentColor, color: '#0b0e16' } : undefined}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium opacity-70">{tr('Vurgu rengi')}</div>
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_SWATCHES.map((swatch) => {
              const selected = settings.accentColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-label={swatch.label}
                  aria-pressed={selected}
                  onClick={() => onUpdate({ accentColor: swatch.hex })}
                  className={'h-8 w-8 rounded-full border-2 transition-transform ' + (selected ? 'scale-110 border-white ring-2 ring-white/30' : 'border-transparent')}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs opacity-75">
              <span>{tr('Özel')}</span>
              <input
                type="color"
                aria-label={tr('Özel vurgu rengi')}
                value={settings.accentColor}
                onChange={(event) => onUpdate({ accentColor: event.target.value })}
                className="h-8 w-9 cursor-pointer rounded-lg border border-current/15 bg-transparent p-0"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-medium opacity-70">{tr('Alt sekme göstergesi')}</div>
            <div className={'grid grid-cols-2 gap-1 rounded-2xl p-1 ' + (darkMode ? 'bg-white/[0.05]' : 'bg-slate-100')}>
              {([
                { id: 'pill', label: tr('Akan hap') },
                { id: 'line', label: tr('Dalga') },
              ] as { id: TabIndicatorStyle; label: string }[]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onUpdate({ tabStyle: option.id })}
                  className={'h-9 rounded-xl text-xs font-medium transition-colors ' + (settings.tabStyle === option.id ? 'bg-white/15 font-semibold' : 'opacity-65')}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <div className="text-xs font-medium opacity-70">{tr('Kontrol şekli')}</div>
            <div className="grid grid-cols-2 gap-1.5">
              {KNOB_SHAPES.map((shape) => (
                <button
                  key={shape.id}
                  type="button"
                  onClick={() => onUpdate({ knobShape: shape.id })}
                  aria-pressed={settings.knobShape === shape.id}
                  className={'h-9 rounded-xl border text-xs font-medium transition-colors ' + (settings.knobShape === shape.id ? 'border-transparent font-semibold text-[#0b0e16]' : 'border-current/15 opacity-70')}
                  style={settings.knobShape === shape.id ? { backgroundColor: settings.accentColor } : undefined}
                >
                  {tr(shape.label)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          className="rounded-2xl border p-3.5 transition-colors duration-300"
          style={{ borderColor: settings.accentColor + '55', background: darkMode ? 'linear-gradient(135deg, ' + settings.accentColor + '18, rgba(255,255,255,.02))' : 'linear-gradient(135deg, ' + settings.accentColor + '12, #ffffff)' }}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] opacity-55">{tr('Canlı önizleme')}</span>
            <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold" style={{ backgroundColor: settings.accentColor, color: '#0b0e16' }}>{tr(settings.theme === 'light' ? 'Açık tema' : 'Koyu tema')}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: settings.accentColor, color: '#0b0e16' }}>
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">ZUNO · Music Space</div>
              <div className="mt-0.5 truncate text-xs opacity-60">{tr('Kendi görünümün, kendi ritmin')}</div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-current/10">
                <div className="h-full w-[62%] rounded-full transition-all duration-500" style={{ backgroundColor: settings.accentColor }} />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-current/[0.07] pt-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">{tr('Dinamik oynatıcı renkleri')}</div>
            <div className={subTextCls}>{tr('Albüm kapağının renk tonunu oynatıcı arka planına uygula')}</div>
          </div>
          <MorphingSwitch
            checked={settings.dynamicPlayerColors}
            onChange={(value) => onUpdate({ dynamicPlayerColors: value })}
            accentColor={settings.accentColor}
            shapeId={settings.knobShape}
            ariaLabel="Dinamik oynatıcı renkleri"
            darkMode={darkMode}
          />
        </div>
      </section>

      <details className={groupCls}>
        <summary className={summaryCls}>
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5" style={{ color: settings.accentColor }} />
            <div>
              <h2 className="font-display text-base font-semibold">{tr('Animasyonlar')}</h2>
              <p className={subTextCls}>{tr('Hareketin hızını ve dalga etkisini ayarla')}</p>
            </div>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </summary>
        <div className="mt-4 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="opacity-75">{tr('Animasyon hızı')}</span>
              <span className="tabular-nums font-mono-num">{settings.animationSpeed.toFixed(1)}x</span>
            </div>
            <LiquidSlider
              value={Math.max(0, Math.min(1, (settings.animationSpeed - 0.5) / 1.5))}
              onChange={(value) => onUpdate({ animationSpeed: 0.5 + value * 1.5 })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              waveAmp={settings.waveAmplitude}
              speed={settings.animationSpeed}
              height={34}
              ariaLabel="Animasyon hızı"
              darkMode={darkMode}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="opacity-75">{tr('Dalga yoğunluğu')}</span>
              <span className="tabular-nums font-mono-num">{Math.round(settings.waveAmplitude * 50)}%</span>
            </div>
            <LiquidSlider
              value={Math.max(0, Math.min(1, settings.waveAmplitude / 2))}
              onChange={(value) => onUpdate({ waveAmplitude: value * 2 })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              waveAmp={settings.waveAmplitude}
              speed={settings.animationSpeed}
              height={34}
              ariaLabel="Dalga yoğunluğu"
              darkMode={darkMode}
            />
          </div>
        </div>
      </details>

      <details className={groupCls}>
        <summary className={summaryCls}>
          <div className="flex items-center gap-2.5">
            <Sliders className="h-5 w-5" style={{ color: settings.accentColor }} />
            <div>
              <h2 className="font-display text-base font-semibold">{tr('Oynatma Ayarları')}</h2>
              <p className={subTextCls}>{tr('Parça geçişleri ve dokunuş')}</p>
            </div>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </summary>
        <div className="mt-4 space-y-4">
          {([
            { key: 'gaplessPlayback', title: 'Aralıksız oynatma (Gapless)', description: 'Albüm içi şarkılar arasında boşluk bırakma' },
            { key: 'crossfadeEnabled', title: 'Yumuşak geçiş (Crossfade)', description: 'Parça değişimlerinde sesi kademeli karıştır' },
            { key: 'hapticFeedback', title: 'Dokunuş titreşimi', description: 'Kontrollere basıldığında hafif dokunsal geri bildirim' },
          ] as const).map((setting) => (
            <div key={setting.key} className="flex items-center justify-between gap-4 border-t border-current/[0.07] pt-3 first:border-0 first:pt-0">
              <div className="min-w-0">
                <div className="text-sm font-medium">{tr(setting.title)}</div>
                <div className={subTextCls}>{tr(setting.description)}</div>
              </div>
              <MorphingSwitch
                checked={settings[setting.key]}
                onChange={(value) => onUpdate({ [setting.key]: value } as Partial<ZunoSettings>)}
                accentColor={settings.accentColor}
                shapeId={settings.knobShape}
                ariaLabel={setting.title}
                darkMode={darkMode}
              />
            </div>
          ))}
        </div>
      </details>

      <details className={groupCls}>
        <summary className={summaryCls}>
          <div className="flex items-center gap-2.5">
            <Volume2 className="h-5 w-5" style={{ color: settings.accentColor }} />
            <div>
              <h2 className="font-display text-base font-semibold">{tr('Ses Ayarları')}</h2>
              <p className={subTextCls}>{tr('Ses seviyesi ve bas')}</p>
            </div>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </summary>
        <div className="mt-4 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="opacity-75">{tr('Ana ses seviyesi')}</span>
              <span className="tabular-nums font-mono-num">{Math.round(settings.volume * 100)}%</span>
            </div>
            <LiquidSlider
              value={settings.volume}
              onChange={(value) => onUpdate({ volume: value })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              waveAmp={settings.waveAmplitude}
              speed={settings.animationSpeed}
              height={34}
              ariaLabel="Ana ses seviyesi"
              darkMode={darkMode}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="opacity-75">{tr('Bas güçlendirme (EQ)')}</span>
              <span className="tabular-nums font-mono-num">{Math.round(settings.bassBoost * 100)}%</span>
            </div>
            <LiquidSlider
              value={settings.bassBoost}
              onChange={(value) => onUpdate({ bassBoost: value })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              waveAmp={settings.waveAmplitude}
              speed={settings.animationSpeed}
              height={34}
              ariaLabel="Bas güçlendirme"
              darkMode={darkMode}
            />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-current/[0.07] pt-3">
            <div className="min-w-0">
              <div className="text-sm font-medium">{tr('Ses seviyesi normalizasyonu')}</div>
              <div className={subTextCls}>{tr('Tüm şarkıları dengeli ses yüksekliğinde çal')}</div>
            </div>
            <MorphingSwitch
              checked={settings.audioNormalization}
              onChange={(value) => onUpdate({ audioNormalization: value })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              ariaLabel="Ses seviyesi normalizasyonu"
              darkMode={darkMode}
            />
          </div>
        </div>
      </details>

      <details className={groupCls}>
        <summary className={summaryCls}>
          <div className="flex items-center gap-2.5">
            <Download className="h-5 w-5" style={{ color: settings.accentColor }} />
            <div>
              <h2 className="font-display text-base font-semibold">{tr('İndirme Ayarları')}</h2>
              <p className={subTextCls}>{tr('Kalite ve mobil veri')}</p>
            </div>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </summary>
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-medium opacity-70">{tr('Ses kalitesi')}</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['192kbps', '320kbps', 'lossless'] as const).map((quality) => (
                <button
                  key={quality}
                  type="button"
                  onClick={() => onUpdate({ downloadQuality: quality })}
                  className={'h-9 rounded-xl border text-xs font-medium transition-colors ' + (settings.downloadQuality === quality ? 'border-transparent font-semibold text-[#0b0e16]' : 'border-current/15 opacity-70')}
                  style={settings.downloadQuality === quality ? { backgroundColor: settings.accentColor } : undefined}
                >
                  {quality === 'lossless' ? 'FLAC' : quality}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-current/[0.07] pt-3">
            <div className="min-w-0">
              <div className="text-sm font-medium">{tr('Yalnızca Wi-Fi ile indir')}</div>
              <div className={subTextCls}>{tr('Mobil veriyi koru')}</div>
            </div>
            <MorphingSwitch
              checked={settings.wifiOnlyDownloads}
              onChange={(value) => onUpdate({ wifiOnlyDownloads: value })}
              accentColor={settings.accentColor}
              shapeId={settings.knobShape}
              ariaLabel="Yalnızca Wi-Fi ile indir"
              darkMode={darkMode}
            />
          </div>
        </div>
      </details>

      <section className={groupCls + ' space-y-4'}>
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-5 w-5" style={{ color: settings.accentColor }} />
          <h2 className="font-display text-base font-semibold">{tr('Depolama ve Güncellemeler')}</h2>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium tabular-nums">{tr('Kullanılan alan')}: {formatFileSize(storageUsedMb)}</div>
            <div className={subTextCls}>{tr('İndirilenler ve akış önbelleği')}</div>
          </div>
          <button
            type="button"
            onClick={onClearCache}
            className="shrink-0 rounded-full border border-current/15 px-3 py-2 text-xs font-medium hover:bg-white/10"
          >
            {tr('Önbelleği Temizle')}
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-current/[0.07] pt-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {checkingUpdate ? <MorphingLoader size={28} accentColor={settings.accentColor} /> : <Info className="h-4 w-4 shrink-0 opacity-60" />}
            <span className="truncate text-xs opacity-80" role="status" aria-live="polite">{updateMsg}</span>
          </div>
          <button
            type="button"
            onClick={handleUpdateCheck}
            disabled={checkingUpdate}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-current/15 px-3 text-xs font-medium hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={'h-3.5 w-3.5 ' + (checkingUpdate ? 'animate-spin' : '')} />
            <span>{tr('Denetle')}</span>
          </button>
        </div>
        {updateRelease?.hasUpdate && (
          <div className="flex flex-wrap items-center gap-2">
            {updateRelease.platformDownloadUrl && (
              <button
                type="button"
                onClick={() => void openReleaseLink(updateRelease.platformDownloadUrl!)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                style={{ backgroundColor: settings.accentColor, color: '#0b0e16' }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{updateRelease.platformDownloadLabel || 'Güncellemeyi indir'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void openReleaseLink(updateRelease.releaseUrl)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-current/15 px-3.5 text-xs font-medium hover:bg-white/10"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{tr('Sürüm notları')}</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
