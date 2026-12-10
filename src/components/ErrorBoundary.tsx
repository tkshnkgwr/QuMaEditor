import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * アプリケーション全体および描画領域の予期せぬ例外を捕捉し、
 * 白画面クラッシュを防止して復旧導線を提供する React ErrorBoundary。
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '予期しないエラーが発生しました。',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] レンダリング例外を捕捉しました:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  handleRecover = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-slate-950 text-slate-100 p-6">
          <div className="max-w-lg w-full rounded-xl border border-rose-800/60 bg-slate-900 p-6 shadow-2xl space-y-4">
            <h1 className="text-base font-bold text-rose-400">
              表示中に予期しないエラーが発生しました
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              LocalStorage に自動保存された編集内容は保持されています。再試行または画面の再読み込みで復旧できます。
            </p>
            <pre className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 text-rose-300 overflow-x-auto whitespace-pre-wrap break-all">
              {this.state.errorMessage}
            </pre>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={this.handleRecover}
                className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                再試行
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-medium text-white cursor-pointer"
              >
                アプリを再読み込み
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
