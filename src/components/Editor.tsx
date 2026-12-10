import React, { useRef, useState, useMemo, useCallback, useLayoutEffect } from 'react';
import { Upload, Lock, Unlock, Layers, Download, Zap } from 'lucide-react';
import { EditorSettings, MarkdownDoc, ViewMode } from '../types';
import { handleAutoListContinuation, insertFormatting, handleTabIndent, applyTextReplacementWithUndo } from '../utils/markdownUtils';
import { handleTableKeyNavigation } from '../utils/tableUtils';
import { EditorLayoutMeasurer, EditorTypography, getTextareaContentWidth } from '../utils/editorLayout';
import { FindReplaceBar } from './FindReplaceBar';
import { EditorFrontMatterPanel } from './EditorFrontMatterPanel';

interface EditorProps {
  content: string;
  onChange: (newContent: string) => void;
  settings: EditorSettings;
  onCursorChange?: (line: number, col: number) => void;
  onScrollSync?: (scrollTop: number, scrollHeight: number, clientHeight: number) => void;
  onImageDrop?: (file: File) => void;
  onDropFiles?: (files: File[]) => void;
  doc?: MarkdownDoc;
  onUpdateTags?: (newTags: string[]) => void;
  onUpdateSummary?: (summary: string, summaryType?: string) => void;
  /** textareaRef を親コンポーネントへ公開するコールバック (フォーマット時の選択範囲取得に使用) */
  onTextareaRef?: (ref: HTMLTextAreaElement | null) => void;
  isDark?: boolean;
  isReadOnly?: boolean;
  viewMode?: ViewMode;
  onLoadFullDoc?: () => void;
  onLoadMoreChunk?: () => void;
}

// ドキュメントごとの直前カーソル位置・スクロール位置キャッシュ
const docCursorHistoryMap = new Map<string, { start: number; end: number; scrollTop: number }>();

export const Editor: React.FC<EditorProps> = ({
  content,
  onChange,
  settings,
  onCursorChange,
  onScrollSync,
  onImageDrop,
  onDropFiles,
  doc,
  onUpdateTags,
  onUpdateSummary,
  onTextareaRef,
  isDark = true,
  isReadOnly = false,
  viewMode,
  onLoadFullDoc,
  onLoadMoreChunk,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // textareaRef を親コンポーネントに公開 (useEffect でマウント/アンマウント時に通知)
  React.useEffect(() => {
    if (onTextareaRef) {
      onTextareaRef(textareaRef.current);
      return () => onTextareaRef(null);
    }
  }, [onTextareaRef]);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const focusTopRef = useRef<HTMLDivElement>(null);
  const focusBarRef = useRef<HTMLDivElement>(null);
  const focusBottomRef = useRef<HTMLDivElement>(null);
  const layoutMeasurerRef = useRef<EditorLayoutMeasurer | null>(null);
  const caretPosRef = useRef<{ top: number; height: number }>({ top: 0, height: 24 });
  const keyRepeatRafRef = useRef<number | null>(null);
  const [textareaContentWidth, setTextareaContentWidth] = useState<number>(0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isFindOpen, setIsFindOpen] = useState(false);
  const [findMode, setFindMode] = useState<'find' | 'replace'>('find');

  const getLayoutMeasurer = useCallback(() => {
    if (!layoutMeasurerRef.current) {
      layoutMeasurerRef.current = new EditorLayoutMeasurer();
    }
    return layoutMeasurerRef.current;
  }, []);

  React.useEffect(() => {
    return () => {
      layoutMeasurerRef.current?.dispose();
      layoutMeasurerRef.current = null;
      if (keyRepeatRafRef.current !== null) {
        cancelAnimationFrame(keyRepeatRafRef.current);
      }
    };
  }, []);

  // textarea の描画幅変化を ResizeObserver で監視（折り返し行番号・カーソル座標の自動再計算用）
  React.useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = getTextareaContentWidth(el);
      setTextareaContentWidth((prev) => (Math.abs(prev - w) >= 0.5 ? w : prev));
    };

    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode, settings.lineNumbers]);

  const getFontFamilyCss = (ff?: string) => {
    switch (ff) {
      case 'sans-serif':
        return '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Hiragino Sans", "Meiryo", sans-serif';
      case 'serif':
        return '"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", serif';
      case 'monospace':
      default:
        return '"JetBrains Mono", "Cascadia Code", "Consolas", "Courier New", monospace';
    }
  };

  const effectiveFontSize = settings.fontSize || 15;
  const effectiveLineHeightRatio = typeof settings.lineHeight === 'number' ? settings.lineHeight : 1.625;
  // サブピクセル丸め誤差による長文での行番号・フォーカス帯のズレを防ぐため整数 px に統一
  const effectiveLineHeightPx = Math.max(12, Math.round(effectiveFontSize * effectiveLineHeightRatio));
  const effectiveFontFamily = getFontFamilyCss(settings.fontFamily);
  const effectiveTabSize = settings.tabSize || 2;

  const typography: EditorTypography = useMemo(
    () => ({
      fontSize: effectiveFontSize,
      lineHeightPx: effectiveLineHeightPx,
      fontFamily: effectiveFontFamily,
      tabSize: effectiveTabSize,
      wordWrap: settings.wordWrap,
      contentWidth: textareaContentWidth,
    }),
    [effectiveFontSize, effectiveLineHeightPx, effectiveFontFamily, effectiveTabSize, settings.wordWrap, textareaContentWidth]
  );

  // 改行文字の高速カウント (ゼロアロケーション)
  const lineCount = useMemo(() => {
    if (!content) return 1;
    let count = 1;
    for (let i = 0; i < content.length; i++) {
      if (content.charCodeAt(i) === 10) {
        count++;
      }
    }
    return count;
  }, [content]);

  // 折り返し行を空行パディングした行番号文字列 (単一 pre による超高速描画 + 自動折り返し完全同期)
  const lineNumbersText = useMemo(() => {
    return getLayoutMeasurer().buildLineNumbersText(content, typography);
  }, [content, typography, getLayoutMeasurer]);

  // 現在行フォーカスオーバーレイを DOM へ直接反映 (React 再レンダリング無し・遅延 0ms で追従)
  const syncFocusOverlayDOM = useCallback(() => {
    if (!settings.currentLineFocus) return;
    const el = textareaRef.current;
    if (!el) return;

    const paddingTop = 12; // p-3 = 12px
    const scrollTop = el.scrollTop;
    const { top: caretTop, height: caretHeight } = caretPosRef.current;

    const barTop = caretTop + paddingTop - scrollTop;
    const topMaskHeight = Math.max(0, barTop);
    const bottomMaskTop = Math.max(0, barTop + caretHeight);

    if (focusTopRef.current) {
      focusTopRef.current.style.height = `${topMaskHeight}px`;
    }
    if (focusBarRef.current) {
      focusBarRef.current.style.top = `${barTop}px`;
      focusBarRef.current.style.height = `${caretHeight}px`;
    }
    if (focusBottomRef.current) {
      focusBottomRef.current.style.top = `${bottomMaskTop}px`;
    }
  }, [settings.currentLineFocus]);

  // カーソル復元処理中の誤保存ガードフラグ
  const isRestoringCursorRef = React.useRef(false);

  // カーソル・スクロール位置の保存 (正常表示時かつ復元中以外のみ更新)
  const saveCursorState = () => {
    if (isRestoringCursorRef.current) return;
    const el = textareaRef.current;
    if (!el || !doc?.id) return;
    // 非表示 (display: none / offsetParent === null) 時の0リセットによる上書きを防ぐ
    if (el.offsetParent !== null) {
      docCursorHistoryMap.set(doc.id, {
        start: el.selectionStart,
        end: el.selectionEnd,
        scrollTop: el.scrollTop,
      });
    }
  };

  // タイプライタースクロール処理 (カーソル視覚位置を画面中央に維持・折り返し対応)
  const applyTypewriterScroll = (caretTop: number, caretHeight: number) => {
    if (!settings.typewriterScroll || !textareaRef.current) return;
    const el = textareaRef.current;
    const targetScrollTop = Math.max(0, caretTop - el.clientHeight / 2 + caretHeight / 2);

    el.scrollTo({
      top: targetScrollTop,
      behavior: 'smooth',
    });
  };

  // カーソル位置の行・列番号および視覚座標を高速更新
  const updateCursorPos = (overrideText?: string) => {
    const el = textareaRef.current;
    if (!el) return;
    saveCursorState();
    const text = overrideText !== undefined ? overrideText : el.value;
    const pos = Math.min(el.selectionStart, text.length);
    let line = 1;
    let lastLineStart = 0;
    for (let i = 0; i < pos; i++) {
      if (text.charCodeAt(i) === 10) {
        line++;
        lastLineStart = i + 1;
      }
    }
    const col = pos - lastLineStart + 1;
    onCursorChange?.(line, col);

    if (settings.currentLineFocus || settings.typewriterScroll) {
      const liveWidth = getTextareaContentWidth(el);
      const effectiveTypography =
        liveWidth > 0 && Math.abs(liveWidth - typography.contentWidth) >= 0.5
          ? { ...typography, contentWidth: liveWidth }
          : typography;
      const visualPos = getLayoutMeasurer().measureCaretPosition(text, pos, effectiveTypography);
      caretPosRef.current = visualPos;

      if (settings.currentLineFocus) {
        syncFocusOverlayDOM();
      }
      if (settings.typewriterScroll) {
        applyTypewriterScroll(visualPos.top, visualPos.height);
      }
    }
  };

  // コンテンツ・幅・折り返し設定・フォーカス有効化の変化時にスクロールバー幅変化を検知しつつオーバーレイ位置を即時再同期
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const liveWidth = getTextareaContentWidth(el);
    if (liveWidth > 0 && Math.abs(liveWidth - textareaContentWidth) >= 0.5) {
      setTextareaContentWidth(liveWidth);
    }
    if (!settings.currentLineFocus) return;
    const pos = Math.min(el.selectionStart, content.length);
    const effectiveTypography =
      liveWidth > 0 && Math.abs(liveWidth - typography.contentWidth) >= 0.5
        ? { ...typography, contentWidth: liveWidth }
        : typography;
    caretPosRef.current = getLayoutMeasurer().measureCaretPosition(content, pos, effectiveTypography);
    syncFocusOverlayDOM();
  }, [content, typography, textareaContentWidth, settings.currentLineFocus, getLayoutMeasurer, syncFocusOverlayDOM]);

  // 行番号およびプレビュー・現在行フォーカスとのスクロール同期処理 (再レンダリング無しで 0ms 追従)
  const handleScroll = () => {
    if (textareaRef.current) {
      saveCursorState();
      const { scrollTop, scrollHeight, clientHeight } = textareaRef.current;
      if (lineNumbersRef.current) {
        lineNumbersRef.current.scrollTop = scrollTop;
      }
      if (settings.currentLineFocus) {
        syncFocusOverlayDOM();
      }
      if (onScrollSync && settings.syncScroll) {
        onScrollSync(scrollTop, scrollHeight, clientHeight);
      }
    }
  };

  // マウント時・ドキュメント切り替え・プレビュー復帰時 (viewMode変更時) のカーソル位置・フォーカス自動復元
  React.useEffect(() => {
    if (viewMode === 'preview') {
      return;
    }

    isRestoringCursorRef.current = true;

    const applyRestore = () => {
      const el = textareaRef.current;
      if (!el || !doc?.id) {
        isRestoringCursorRef.current = false;
        return;
      }

      const history = docCursorHistoryMap.get(doc.id);
      if (history) {
        const safeStart = Math.min(history.start, el.value.length);
        const safeEnd = Math.min(history.end, el.value.length);
        try {
          el.focus({ preventScroll: true });
          el.setSelectionRange(safeStart, safeEnd);
          el.scrollTop = history.scrollTop;
        } catch {
          // フォーカス例外防止
        }
      } else {
        try {
          el.focus({ preventScroll: true });
        } catch {
          // フォーカス例外防止
        }
      }

      isRestoringCursorRef.current = false;
      updateCursorPos();
    };

    // 2フレーム (requestAnimationFrame) 待機してブラウザの display: block レンダリング完了を確実に待つ
    let animId2: number;
    const animId1 = requestAnimationFrame(() => {
      animId2 = requestAnimationFrame(() => {
        applyRestore();
      });
    });

    return () => {
      cancelAnimationFrame(animId1);
      if (animId2) cancelAnimationFrame(animId2);
      isRestoringCursorRef.current = false;
    };
  }, [doc?.id, viewMode]);

  // キーバインドと特殊動作
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!textareaRef.current) return;

    const start = textareaRef.current.selectionStart;
    const end = textareaRef.current.selectionEnd;

    // Ctrl + F (インライン検索バーを開く)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setIsFindOpen(true);
      setFindMode('find');
      return;
    }

    // Ctrl + H (インライン置換バーを開く)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      setIsFindOpen(true);
      setFindMode('replace');
      return;
    }

    // Ctrl + B (太字 - ネイティブ Undo/Ctrl+Z 履歴対応)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      const res = insertFormatting(content, start, end, 'bold');
      applyTextReplacementWithUndo(
        textareaRef.current,
        res.rangeStart,
        res.rangeEnd,
        res.resultString,
        res.newCursorStart,
        res.newCursorEnd,
        onChange
      );
      updateCursorPos();
      return;
    }

    // Ctrl + I (斜体 - ネイティブ Undo/Ctrl+Z 履歴対応)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      const res = insertFormatting(content, start, end, 'italic');
      applyTextReplacementWithUndo(
        textareaRef.current,
        res.rangeStart,
        res.rangeEnd,
        res.resultString,
        res.newCursorStart,
        res.newCursorEnd,
        onChange
      );
      updateCursorPos();
      return;
    }

    // Ctrl + U (下線 - ネイティブ Undo/Ctrl+Z 履歴対応)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      const res = insertFormatting(content, start, end, 'underline');
      applyTextReplacementWithUndo(
        textareaRef.current,
        res.rangeStart,
        res.rangeEnd,
        res.resultString,
        res.newCursorStart,
        res.newCursorEnd,
        onChange
      );
      updateCursorPos();
      return;
    }

    // テーブル簡易編集支援 (Tab / Shift+Tab / Enter)
    if (e.key === 'Tab' || e.key === 'Enter') {
      const tableRes = handleTableKeyNavigation(content, start, e.key, e.shiftKey);
      if (tableRes.handled) {
        e.preventDefault();
        if (tableRes.newText !== undefined) {
          onChange(tableRes.newText);
        }
        setTimeout(() => {
          const newStart = tableRes.newCursorStart ?? start;
          const newEnd = tableRes.newCursorEnd ?? newStart;
          textareaRef.current?.setSelectionRange(newStart, newEnd);
          updateCursorPos();
        }, 0);
        return;
      }
    }

    // Tab / Shift + Tab (インデント・階層ネスト・アンインデント)
    if (e.key === 'Tab') {
      e.preventDefault();
      const tabSize = settings.tabSize || 2;
      const res = handleTabIndent(content, start, end, e.shiftKey, tabSize);
      onChange(res.newText);
      setTimeout(() => {
        textareaRef.current?.setSelectionRange(res.newCursorStart, res.newCursorEnd);
        updateCursorPos();
      }, 0);
      return;
    }

    // Enterキーでのリスト自動継続
    if (e.key === 'Enter') {
      const continuation = handleAutoListContinuation(content, start);
      if (continuation.handled) {
        e.preventDefault();
        onChange(continuation.newText);
        setTimeout(() => {
          textareaRef.current?.setSelectionRange(continuation.newCursor, continuation.newCursor);
          updateCursorPos(continuation.newText);
        }, 0);
        return;
      }
    }

    // 矢印キー押しっぱなし（キーリピート）やナビゲーションキーでも即座にカーソル位置を追従
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'PageUp' ||
      e.key === 'PageDown' ||
      e.key === 'Enter' ||
      e.key === 'Backspace' ||
      e.key === 'Delete'
    ) {
      if (keyRepeatRafRef.current !== null) {
        cancelAnimationFrame(keyRepeatRafRef.current);
      }
      keyRepeatRafRef.current = requestAnimationFrame(() => {
        keyRepeatRafRef.current = null;
        updateCursorPos();
      });
    }
  };

  // スマートペースト (テキスト選択中のURL自動Markdownリンク化)
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (settings.smartPaste === false || isReadOnly) return;
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;

    // テキストが選択されていない場合はブラウザのデフォルト貼り付けに任せる
    if (start === end) return;

    const pastedText = e.clipboardData?.getData('text');
    if (!pastedText) return;

    const trimmed = pastedText.trim();
    // 改行を含まず、http:// または https:// で始まる有効なURLかを検証
    if (!trimmed.includes('\n') && /^https?:\/\/[^\s]+$/.test(trimmed)) {
      try {
        new URL(trimmed);
        e.preventDefault();
        const selectedText = content.substring(start, end);
        const markdownLink = `[${selectedText}](${trimmed})`;
        applyTextReplacementWithUndo(
          el,
          start,
          end,
          markdownLink,
          start + markdownLink.length,
          start + markdownLink.length,
          onChange
        );
        updateCursorPos();
      } catch {
        // 不正なURL形式の場合は通常のペースト
      }
    }
  };

  // 画像のドラッグ＆ドロップ処理
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      const fileList = Array.from(files);
      if (onDropFiles) {
        onDropFiles(fileList);
      } else if (onImageDrop) {
        const firstImage = fileList.find((f) => f.type.startsWith('image/'));
        if (firstImage) {
          onImageDrop(firstImage);
        }
      }
    }
  };

  return (
    <div
      className={`relative flex-1 flex flex-col h-full overflow-hidden transition-colors print:hidden ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* ドラッグ＆ドロップ時のビジュアルオーバーレイ */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-cyan-950/90 border-2 border-dashed border-cyan-400 rounded-lg flex flex-col items-center justify-center text-cyan-200 backdrop-blur-sm transition-all pointer-events-none">
          <div className="p-4 bg-cyan-900/60 rounded-full mb-3 shadow-lg animate-bounce">
            <Upload className="w-10 h-10 text-cyan-300" />
          </div>
          <p className="text-lg font-semibold tracking-wide">ファイルや画像をここにドロップ</p>
          <p className="text-xs text-cyan-400 mt-1">📄 テキストファイル：新しいタブで開きます ／ 🖼️ 画像ファイル：カーソル位置に挿入されます</p>
        </div>
      )}

      {/* Front Matter 設定アコーディオンパネル */}
      <EditorFrontMatterPanel
        content={content}
        doc={doc}
        settings={settings}
        isDark={isDark}
        onUpdateTags={onUpdateTags}
        onUpdateSummary={onUpdateSummary}
      />

      {/* エディタ＆行番号エリア */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* エディタ内インライン検索・一括置換バー */}
        <FindReplaceBar
          content={content}
          onReplace={onChange}
          textareaRef={textareaRef}
          isOpen={isFindOpen}
          onClose={() => setIsFindOpen(false)}
          initialMode={findMode}
          isDark={isDark}
        />
        {/* 行番号カラム (単一 pre による超高速描画・自動折り返し完全同期) */}
        {settings.lineNumbers && (
          <div
            ref={lineNumbersRef}
            className={`min-w-12 px-2.5 py-3 text-right text-xs select-none overflow-hidden shrink-0 border-r pointer-events-none ${
              isDark
                ? 'bg-slate-950 text-slate-600 border-slate-800'
                : 'bg-slate-100 text-slate-400 border-slate-200'
            }`}
            style={{
              fontSize: `${effectiveFontSize}px`,
              lineHeight: `${effectiveLineHeightPx}px`,
              fontFamily: effectiveFontFamily,
            }}
          >
            <pre
              className="m-0 p-0 text-right whitespace-pre"
              style={{
                fontFamily: effectiveFontFamily,
                fontSize: `${effectiveFontSize}px`,
                lineHeight: `${effectiveLineHeightPx}px`,
                paddingBottom: settings.typewriterScroll ? '50vh' : undefined,
              }}
            >
              {lineNumbersText}
            </pre>
          </div>
        )}

        {/* メインテキストエリア＋現在行フォーカスオーバーレイ専用ラッパー */}
        <div className="relative flex-1 flex h-full overflow-hidden">
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => {
              const nextVal = e.target.value;
              onChange(nextVal);
              updateCursorPos(nextVal);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onKeyUp={() => updateCursorPos()}
            onClick={() => updateCursorPos()}
            onSelect={() => updateCursorPos()}
            onBlur={saveCursorState}
            onScroll={handleScroll}
            readOnly={isReadOnly}
            placeholder="ここからMarkdown入力を開始してください..."
            spellCheck={false}
            className={`flex-1 w-full h-full p-3 font-mono resize-none focus:outline-none transition-colors ${
              isDark
                ? 'bg-slate-950 text-slate-100 selection:bg-cyan-800 selection:text-slate-100'
                : 'bg-white text-slate-900 selection:bg-cyan-200 selection:text-slate-900'
            } ${
              isReadOnly ? 'cursor-default opacity-90' : ''
            } ${
              settings.wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'
            }`}
            style={{
              fontSize: `${effectiveFontSize}px`,
              lineHeight: `${effectiveLineHeightPx}px`,
              fontFamily: effectiveFontFamily,
              tabSize: effectiveTabSize,
              paddingBottom: settings.typewriterScroll ? '50vh' : undefined,
            }}
          />

          {/* 現在行フォーカス・ハイライト＆上下減光オーバーレイ (DOM直接同期・遅延 0ms・折り返し完全対応) */}
          {settings.currentLineFocus && (
            <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
              {/* 現在行より上の減光エリア */}
              <div
                ref={focusTopRef}
                className={`absolute left-0 right-0 top-0 ${
                  isDark ? 'bg-slate-950/65' : 'bg-slate-900/20'
                }`}
                style={{ height: '12px' }}
              />
              {/* 現在行のハイライトバー */}
              <div
                ref={focusBarRef}
                className={`absolute left-0 right-0 border-y ${
                  isDark
                    ? 'bg-cyan-500/10 border-cyan-500/30 shadow-xs shadow-cyan-950'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
                style={{
                  top: '12px',
                  height: `${effectiveLineHeightPx}px`,
                }}
              />
              {/* 現在行より下の減光エリア */}
              <div
                ref={focusBottomRef}
                className={`absolute left-0 right-0 bottom-0 ${
                  isDark ? 'bg-slate-950/65' : 'bg-slate-900/20'
                }`}
                style={{ top: `${12 + effectiveLineHeightPx}px` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* 大容量ファイルの遅延読み込み（部分表示中）アクションバー */}
      {doc?.isChunkedLoaded && (
        <div
          className={`px-4 py-2 border-t select-none flex items-center justify-between transition-colors text-xs shrink-0 ${
            isDark
              ? 'bg-slate-900/95 border-slate-800 text-slate-300'
              : 'bg-cyan-50/95 border-cyan-200 text-cyan-950 shadow-md'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono font-bold">
              <Zap className="w-3 h-3 text-cyan-400 fill-cyan-400" />
              大容量高速ロード中
            </span>
            <span className="font-medium">
              冒頭 <strong className={isDark ? 'text-white' : 'text-cyan-900'}>{lineCount.toLocaleString()}</strong> 行を表示中
              {doc.totalSizeBytes && (
                <span className="text-[11px] opacity-70 ml-1">
                  (全体: 約 {(doc.totalSizeBytes / 1024 / 1024).toFixed(1)} MB)
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {onLoadMoreChunk && (
              <button
                onClick={onLoadMoreChunk}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
                  isDark
                    ? 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700'
                    : 'bg-white hover:bg-slate-100 text-cyan-800 border border-cyan-300'
                }`}
                title="さらに約 1,500 行読み込みます"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>さらに読み込む</span>
              </button>
            )}

            {onLoadFullDoc && (
              <button
                onClick={onLoadFullDoc}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
                  isDark
                    ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
                    : 'bg-cyan-700 hover:bg-cyan-800 text-white'
                }`}
                title="ファイル全体を完全に読み込みます"
              >
                <Download className="w-3.5 h-3.5" />
                <span>全文を一括読み込み</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
