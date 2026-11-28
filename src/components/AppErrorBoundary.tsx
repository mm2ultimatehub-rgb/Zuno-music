import React, { type ErrorInfo, type ReactNode } from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const report = {
      time: new Date().toISOString(),
      message: String(error.message || 'Bilinmeyen arayüz hatası').slice(0, 1200),
      stack: String(error.stack || '').slice(0, 5000),
      componentStack: String(info.componentStack || '').slice(0, 5000),
    };
    try {
      localStorage.setItem('zuno-last-ui-error', JSON.stringify(report));
    } catch {
      // The diagnostic screen must also work when browser storage is unavailable.
    }
    console.error('ZUNO Music UI render failed:', error, info.componentStack);
  }

  private retry = (): void => {
    window.location.reload();
  };

  private copyReport = (): void => {
    const error = this.state.error;
    const report = [
      'ZUNO Music UI error',
      error?.message || 'Unknown error',
      error?.stack || '',
      'Version: ' + (import.meta.env.VITE_APP_VERSION || 'unknown'),
      'Platform: ' + navigator.userAgent,
    ].join('\n');
    void navigator.clipboard?.writeText(report).catch(() => undefined);
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="flex min-h-[100dvh] items-center justify-center bg-[#090b10] px-5 py-10 text-white">
          <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-[#151923] p-6 shadow-2xl">
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-red-400/10 text-red-300">
              <span aria-hidden="true" className="text-xl font-bold">!</span>
            </div>
            <h1 className="text-xl font-bold">ZUNO Music güvenli açılış ekranına geçti</h1>
            <p className="mt-2 text-sm leading-6 text-white/65">
              Bir ekran bileşeni hata verdi. Uygulama kapanmak yerine bu hata ekranını gösterdi.
              Hata raporunu kopyalayıp destek için gönderebilirsin.
            </p>
            <pre className="mt-4 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/30 p-3 text-xs text-red-200/90">
              {this.state.error.message}
            </pre>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={this.retry}
                className="rounded-xl bg-violet-300 px-4 py-3 text-sm font-bold text-[#171021]"
              >
                Yeniden başlat
              </button>
              <button
                type="button"
                onClick={this.copyReport}
                className="rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white"
              >
                Hata raporunu kopyala
              </button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
