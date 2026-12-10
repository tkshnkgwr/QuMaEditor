import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MarkdownDoc,
  ViewMode,
  EditorSettings,
  TextStats,
  SupportedEncoding,
  ThemeMode,
  SaveStatus,
} from './types';
import {
  saveStoredDocs,
} from './utils/storage';
import { toggleTaskInMarkdown } from './utils/markdownUtils';
import { decodeFileContent } from './utils/encodingUtils';
import { parseYamlFrontMatter } from './utils/yamlUtils';
import {
  toggleTaskNative,
  formatMarkdownNative,
} from './utils/tauriNative';
import { openNativeFileFromPath, loadFullNativeDoc, loadMoreChunkNativeDoc } from './utils/fileSystem';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { Toolbar } from './components/Toolbar';
import { Editor } from './components/Editor';
import { Preview } from './components/Preview';
import { DualPaneWorkspace } from './components/DualPaneWorkspace';
import { StatusBar } from './components/StatusBar';
import { Minimize2, Upload, Eye } from 'lucide-react';
import { FocusTimer } from './components/FocusTimer';
import { AmbientSoundControl } from './components/AmbientSoundControl';
import { ModalGroup } from './components/ModalGroup';
import { Toast, ToastMessage } from './components/Toast';
import { logger } from './utils/logger';

// リファクタリング用に分離したカスタムフック
import { useModalState } from './hooks/useModalState';
import { useDocumentManager } from './hooks/useDocumentManager';
import { useDualPane } from './hooks/useDualPane';
import { useFileOperations } from './hooks/useFileOperations';
import { useFileWatcher } from './hooks/useFileWatcher';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useWindowDragDrop } from './hooks/useWindowDragDrop';
import { useEditorToolbarActions } from './hooks/useEditorToolbarActions';
import { useAppTheme } from './hooks/useAppTheme';
import { useTextAnalysis } from './hooks/useTextAnalysis';
import { useAutoSaveManager } from './hooks/useAutoSaveManager';

export default function App() {
  // ドキュメント一覧・タブ状態の管理 (useDocumentManager)
  const {
    docs,
    setDocs,
    activeDocId,
    setActiveDocId,
    previousDocId,
    openTabIds,
    setOpenTabIds,
    currentDoc,
    handleSelectTab,
    handleSelectDoc,
    handleCloseTab,
    handleCloseOtherTabs,
    handleNewDoc,
    handleAddOpenedDoc,
    handleDeleteDoc,
    handleToggleFavorite,
    handleUpdateTitle,
    handleUpdateAuthor,
    handleUpdateUpdatedBy,
    handleUpdateTags,
    handleUpdateSummary,
  } = useDocumentManager();

  // モーダルおよび Zen モード開閉状態の管理 (useModalState)
  const {
    isZenMode,
    setIsZenMode,
    toggleZenMode,
    isTableModalOpen,
    setIsTableModalOpen,
    isTemplateModalOpen,
    setIsTemplateModalOpen,
    isSettingsModalOpen,
    setIsSettingsModalOpen,
    isAboutModalOpen,
    setIsAboutModalOpen,
    isHelpGuideModalOpen,
    setIsHelpGuideModalOpen,
    isShortcutsModalOpen,
    setIsShortcutsModalOpen,
    isDiffModalOpen,
    setIsDiffModalOpen,
    isBatchConvertModalOpen,
    setIsBatchConvertModalOpen,
    isLogModalOpen,
    setIsLogModalOpen,
    isStatsModalOpen,
    setIsStatsModalOpen,
    isRevisionHistoryOpen,
    setIsRevisionHistoryOpen,
  } = useModalState();

  // テーマ・基本設定・ウィンドウタイトルの管理 (useAppTheme)
  const {
    settings,
    setSettings,
    handleUpdateSettings,
    isDark,
    effectiveTheme,
    handleChangeTheme,
  } = useAppTheme(currentDoc);

  // 表示レイアウト＆サイドバー幅
  const [viewMode, setViewMode] = useState<ViewMode>('editor');
  const [isPrinting, setIsPrinting] = useState(false);

  // 印刷ダイアログ時のみエディタ専用モードでもプレビューをマウントする
  useEffect(() => {
    const handleBeforePrint = () => setIsPrinting(true);
    const handleAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  // 2画面比較編集・プレビュー管理 (useDualPane)
  const {
    secondaryDocId,
    secondaryDoc,
    leftDoc,
    activePane,
    isDualPane,
    handleOpenInSecondaryPane,
    handleCloseSecondaryPane,
    handleToggleDualPane,
    handleFocusPane,
    handleSelectTabWithDualPane,
    handleCloseTabWithDualPane,
  } = useDualPane(
    docs,
    activeDocId,
    setActiveDocId,
    openTabIds,
    setOpenTabIds,
    viewMode,
    setViewMode
  );

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('quma_sidebar_width');
    return saved ? parseInt(saved, 10) : 288;
  });

  const handleSidebarWidthChange = (newWidth: number) => {
    setSidebarWidth(newWidth);
    localStorage.setItem('quma_sidebar_width', newWidth.toString());
  };

  // 全文一括読み込みハンドラー
  const handleLoadFullDoc = useCallback(async () => {
    if (!currentDoc.filePath) return;
    const fullDoc = await loadFullNativeDoc(currentDoc);
    if (fullDoc) {
      setDocs((prevDocs) =>
        prevDocs.map((d) => (d.id === currentDoc.id ? fullDoc : d))
      );
      setToast({
        id: Date.now().toString(),
        message: 'ファイル全文を読み込みました。',
        type: 'info',
        duration: 3000,
      });
    }
  }, [currentDoc, setDocs]);

  // 追加チャンク読み込みハンドラー
  const handleLoadMoreChunk = useCallback(async () => {
    if (!currentDoc.filePath) return;
    const updatedDoc = await loadMoreChunkNativeDoc(currentDoc);
    if (updatedDoc) {
      setDocs((prevDocs) =>
        prevDocs.map((d) => (d.id === currentDoc.id ? updatedDoc : d))
      );
    }
  }, [currentDoc, setDocs]);

  // トースト通知 state
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // カーソル位置
  const [cursorLine, setCursorLine] = useState(1);
  const [cursorCol, setCursorCol] = useState(1);

  // 参照 (Refs)
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // 外部ファイル変更監視コールバック用の Ref（循環依存解消）
  const markLocalSavingRef = useRef<() => void>(() => {});
  const recordLocalSaveRef = useRef<(filePath: string, mtimeMs?: number) => void>(() => {});

  // 外部プロセス更新時のドキュメント自動再読み込み処理 (filePath 完全一致で安全に対象特定)
  const handleReloadExternalFile = useCallback(
    async (filePath: string) => {
      try {
        const result = await openNativeFileFromPath(filePath);
        if (result && result.doc) {
          setDocs((prevDocs) => {
            const updated = prevDocs.map((doc) =>
              doc.filePath === filePath
                ? {
                    ...doc,
                    title: result.doc.title,
                    content: result.doc.content,
                    tags: result.doc.tags,
                    author: result.doc.author,
                    updatedAt: result.doc.updatedAt || new Date().toISOString(),
                    updatedBy: result.doc.updatedBy,
                    encoding: result.doc.encoding,
                    filePath: result.filePath,
                  }
                : doc
            );
            saveStoredDocs(updated);
            return updated;
          });

          // トースト通知を表示
          setToast({
            id: Date.now().toString(),
            message: '別プロセスから更新されました。再読み込みします。',
            type: 'reload',
            duration: 4000,
          });

          logger.info(
            `[外部プロセス更新検知] "${result.doc.title}" を最新ファイルから再読み込みしました`,
            `パス: ${filePath}`
          );
        }
      } catch (err) {
        console.error('外部ファイル再読み込み失敗:', err);
      }
    },
    [setDocs]
  );

  // 自動保存・スナップショット自動記録フック (useAutoSaveManager)
  const {
    saveStatus,
    setSaveStatus,
    lastSavedTime,
    setLastSavedTime,
    handleCancelAutoSave,
    updateDocContent,
    handleRestoreContent,
  } = useAutoSaveManager({
    currentDoc,
    docs,
    setDocs,
    settings,
    markLocalSaving: () => markLocalSavingRef.current(),
    recordLocalSave: (filePath, mtimeMs) => recordLocalSaveRef.current(filePath, mtimeMs),
  });

  // 外部ファイル変更監視フック (useFileWatcher)
  const { markLocalSaving, recordLocalSave, reloadCurrentDoc } = useFileWatcher({
    currentDoc,
    onReloadFile: handleReloadExternalFile,
    saveStatus,
  });

  // Ref の同期
  markLocalSavingRef.current = markLocalSaving;
  recordLocalSaveRef.current = recordLocalSave;

  // リアルタイムテキスト統計＆日本語校正・Lint解析フック (useTextAnalysis)
  const { stats, proofreadingIssues } = useTextAnalysis(currentDoc.content);

  // 前回のドキュメント情報（差分比較用）
  const previousDoc = docs.find((d) => d.id === previousDocId);

  // Markdown 自動整形ハンドラー (Rust ネイティブ)
  const handleAutoFormat = useCallback(async () => {
    try {
      const formatted = await formatMarkdownNative(currentDoc.content);
      if (formatted !== null) {
        updateDocContent(formatted);
        setToast({
          id: Date.now().toString(),
          message: 'Markdown を自動整形しました（垂直整列・見出し空行・連続空行圧縮）',
          type: 'info',
          duration: 3000,
        });
      }
    } catch (err) {
      console.error('自動整形エラー:', err);
    }
  }, [currentDoc.content, updateDocContent]);

  // ファイル操作アクションの管理 (useFileOperations)
  const {
    handleOpenLocalFile,
    handleSaveCurrentDoc,
    handleExportMarkdown,
    handleExportHtml,
    handleExportPdfDirect,
    handlePrint,
  } = useFileOperations({
    currentDoc,
    settings,
    setDocs,
    setSaveStatus,
    setLastSavedTime,
    handleAddOpenedDoc,
    fileInputRef,
    onBeforeSave: markLocalSaving,
    onSaveSuccess: recordLocalSave,
    onCancelAutoSave: handleCancelAutoSave,
    setToast,
  });

  // プレビュー上のタスク項目チェック状態トグル (Rust ネイティブ高速置換)
  const handleToggleTaskItem = useCallback(async (taskIndex: number) => {
    try {
      const nativeUpdated = await toggleTaskNative(currentDoc.content, taskIndex);
      if (nativeUpdated !== null) {
        updateDocContent(nativeUpdated);
        return;
      }
    } catch (e) {
      console.warn('Native task toggle error:', e);
    }
    const fallbackUpdated = toggleTaskInMarkdown(currentDoc.content, taskIndex);
    updateDocContent(fallbackUpdated);
  }, [currentDoc.content]);

  // ファイル選択ダイアログからのフォールバック読み込み
  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const arrayBuffer = event.target?.result as ArrayBuffer;
      if (!arrayBuffer) return;

      const uint8Array = new Uint8Array(arrayBuffer);
      const { text, encoding } = decodeFileContent(uint8Array);
      const defaultTitle = file.name.replace(/\.[^/.]+$/, '') || '無題のドキュメント';

      const { body, metadata } = parseYamlFrontMatter(text);

      const openedDoc: MarkdownDoc = {
        id: `doc-${Date.now()}`,
        title: metadata.title || defaultTitle,
        content: body,
        encoding: (metadata.encoding as SupportedEncoding) || encoding,
        createdAt: metadata.created || new Date().toISOString(),
        updatedAt: metadata.updated || new Date().toISOString(),
        tags: metadata.tags || [],
        summary: metadata.summary,
        summaryType: metadata.summary_type,
        isFavorite: false,
      };

      handleAddOpenedDoc(openedDoc);
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // 文字コードの変更
  const handleChangeEncoding = (newEncoding: SupportedEncoding) => {
    setDocs((prevDocs) => {
      const updated = prevDocs.map((doc) =>
        doc.id === currentDoc.id
          ? { ...doc, encoding: newEncoding, updatedAt: new Date().toISOString() }
          : doc
      );
      saveStoredDocs(updated);
      return updated;
    });
    setSaveStatus('saved');
  };

  // 複製作成
  const handleDuplicateDoc = () => {
    const dupDoc: MarkdownDoc = {
      id: `doc-${Date.now()}`,
      title: `${currentDoc.title} (コピー)`,
      content: currentDoc.content,
      encoding: currentDoc.encoding || 'UTF-8',
      tags: currentDoc.tags ? [...currentDoc.tags] : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isFavorite: false,
    };
    handleAddOpenedDoc(dupDoc);
  };

  // テンプレート選択
  const handleSelectTemplate = (title: string, content: string) => {
    const tplDoc: MarkdownDoc = {
      id: `doc-${Date.now()}`,
      title,
      content,
      encoding: 'UTF-8',
      tags: ['Template'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    handleAddOpenedDoc(tplDoc);
    setIsTemplateModalOpen(false);
  };

  // キーボードショートカット管理
  useGlobalShortcuts({
    isZenMode,
    setIsZenMode,
    toggleZenMode,
    viewMode,
    setViewMode,
    handleSaveCurrentDoc,
    handleOpenLocalFile,
    handleNewDoc,
    handlePrint,
    handleAutoFormat,
    reloadCurrentDoc,
    setToast,
    setIsShortcutsModalOpen,
  });

  // 起動時のファイルオープンイベントリスナー
  useEffect(() => {
    let unlistenOpenFile: (() => void) | undefined;

    const handleIncomingFilePath = async (filePath: string) => {
      if (!filePath) return;
      const openResult = await openNativeFileFromPath(filePath);
      if (openResult && openResult.doc) {
        handleAddOpenedDoc(openResult.doc);
        try {
          const win = getCurrentWebviewWindow();
          await win.unminimize();
          await win.setFocus();
        } catch (e) {
          console.log('Window focus error:', e);
        }
      }
    };

    let cancelled = false;
    const setupListener = async () => {
      try {
        const fn = await listen<string>('open-file', async (event) => {
          if (cancelled) return;
          await handleIncomingFilePath(event.payload);
        });
        if (cancelled) {
          fn();
        } else {
          unlistenOpenFile = fn;
        }
      } catch (e) {
        console.log('Tauri listen error:', e);
      }
    };

    setupListener();
    return () => {
      cancelled = true;
      if (unlistenOpenFile) unlistenOpenFile();
    };
  }, [handleAddOpenedDoc]);

  // スクロール連動
  const handleScrollSync = useCallback(
    (scrollTopOrPercentage: number, scrollHeight?: number, clientHeight?: number) => {
      if (!settings.syncScroll || !previewScrollRef.current) return;
      const el = previewScrollRef.current;
      const maxPreviewScroll = el.scrollHeight - el.clientHeight;
      if (maxPreviewScroll <= 0) return;

      if (typeof scrollHeight === 'number' && typeof clientHeight === 'number') {
        const maxEditorScroll = scrollHeight - clientHeight;
        const percentage = maxEditorScroll > 0 ? scrollTopOrPercentage / maxEditorScroll : 0;
        el.scrollTop = maxPreviewScroll * Math.max(0, Math.min(1, percentage));
      } else {
        el.scrollTop = maxPreviewScroll * Math.max(0, Math.min(1, scrollTopOrPercentage));
      }
    },
    [settings.syncScroll]
  );

  // ツールバー各種フォーマット挿入＆見出しジャンプアクション (useEditorToolbarActions)
  const {
    handleFormat,
    handleInsertDate,
    handleInsertTable,
    handleInsertMermaidTemplate,
    handleJumpToHeading,
  } = useEditorToolbarActions({
    content: currentDoc.content,
    updateDocContent,
    editorTextareaRef,
    previewScrollRef,
    settings,
    setCursorLine,
    setCursorCol,
    setIsTableModalOpen,
  });

  // ウィンドウおよび HTML5 ドラッグ＆ドロップ処理 (useWindowDragDrop)
  const {
    isAppDraggingOver,
    handleAppDragOver,
    handleAppDragLeave,
    handleAppDrop,
    handleDroppedFiles,
    handleDroppedFile,
  } = useWindowDragDrop({
    handleAddOpenedDoc,
    handleFormat,
    defaultAuthor: settings.defaultAuthor,
  });

  return (
    <div
      className={`relative h-screen w-screen flex flex-col overflow-hidden font-sans print:h-auto print:w-full print:overflow-visible print:block print:bg-white print:text-slate-900 ${
        isDark ? 'dark bg-slate-950 text-slate-100' : 'light bg-slate-100 text-slate-900'
      }`}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}
    >
      {/* アプリ画面全体ドロップのビジュアルオーバーレイ */}
      {isAppDraggingOver && (
        <div className="fixed inset-0 z-[100] bg-cyan-950/90 border-4 border-dashed border-cyan-400 rounded-xl flex flex-col items-center justify-center text-cyan-100 backdrop-blur-md transition-all pointer-events-none">
          <div className="p-6 bg-cyan-900/80 rounded-full mb-4 shadow-2xl animate-bounce">
            <Upload className="w-12 h-12 text-cyan-300" />
          </div>
          <p className="text-2xl font-bold tracking-wide">ファイルまたは画像をアプリ上にドロップ</p>
          <p className="text-sm text-cyan-300 mt-2">📄 テキストファイル：新しいタブで開く ／ 🖼️ 画像：カーソル位置に挿入</p>
        </div>
      )}
      {/* 非表示のファイル選択インプット */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelected}
        accept=".md,.txt,.markdown"
        className="hidden"
      />

      {/* タイトルバー (Zenモード時は非表示) */}
      {!isZenMode && (
        <TitleBar
          currentDoc={currentDoc}
          onUpdateTitle={handleUpdateTitle}
          onUpdateAuthor={handleUpdateAuthor}
          onUpdateUpdatedBy={handleUpdateUpdatedBy}
          defaultAuthor={settings.defaultAuthor}
          saveStatus={saveStatus}
          lastSavedTime={lastSavedTime}
          onNewDoc={handleNewDoc}
          onOpenLocalFile={handleOpenLocalFile}
          onSaveFile={handleSaveCurrentDoc}
          onDuplicateDoc={handleDuplicateDoc}
          onExportMarkdown={handleExportMarkdown}
          onExportHtml={handleExportHtml}
          onExportPdfDirect={handleExportPdfDirect}
          onPrint={handlePrint}
          onOpenTemplates={() => setIsTemplateModalOpen(true)}
          onOpenSettings={() => setIsSettingsModalOpen(true)}
          onOpenAbout={() => setIsAboutModalOpen(true)}
          onOpenHelpGuide={() => setIsHelpGuideModalOpen(true)}
          onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
          onOpenDiffModal={() => setIsDiffModalOpen(true)}
          onOpenRevisionHistory={() => setIsRevisionHistoryOpen(true)}
          onOpenBatchConvert={() => setIsBatchConvertModalOpen(true)}
          onOpenLogModal={() => setIsLogModalOpen(true)}
          onOpenStatsModal={() => setIsStatsModalOpen(true)}
          isZenMode={isZenMode}
          onToggleZenMode={toggleZenMode}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          theme={settings.theme || 'dark'}
          onChangeTheme={handleChangeTheme}
          isDark={isDark}
          isDualPane={isDualPane}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onTimerComplete={(msg) => setToast({ id: Date.now().toString(), message: msg, type: 'info', duration: 6000 })}
        />
      )}

      {/* メインワークスペース本体 */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* サイドバー (Zenモード時は非表示) */}
        {!isZenMode && (
          <Sidebar
            isOpen={isSidebarOpen}
            onClose={() => setIsSidebarOpen(false)}
            docs={docs}
            activeDocId={activeDocId}
            currentDoc={currentDoc}
            onSelectDoc={handleSelectDoc}
            onOpenInSecondaryPane={handleOpenInSecondaryPane}
            onNewDoc={handleNewDoc}
            onDeleteDoc={handleDeleteDoc}
            onToggleFavorite={handleToggleFavorite}
            onOpenTemplates={() => setIsTemplateModalOpen(true)}
            onJumpToHeading={handleJumpToHeading}
            isDark={isDark}
            width={sidebarWidth}
            onWidthChange={handleSidebarWidthChange}
          />
        )}

        {/* コンテンツエリア (TabBar + ツールバー + 分割ビュー) */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative print:h-auto print:w-full print:overflow-visible print:block print:static">
          {/* マルチタブバー (Zenモード時は非表示) */}
          {!isZenMode && (
            <TabBar
              docs={docs}
              openTabIds={openTabIds}
              activeDocId={activeDocId}
              saveStatus={saveStatus}
              onSelectTab={(id) => handleSelectTabWithDualPane(id, handleSelectTab)}
              onCloseTab={(id) => handleCloseTabWithDualPane(id, handleCloseTab)}
              onCloseOtherTabs={handleCloseOtherTabs}
              onNewDoc={handleNewDoc}
              onOpenDiffModal={() => setIsDiffModalOpen(true)}
              isDualPane={isDualPane}
              onToggleDualPane={handleToggleDualPane}
              onOpenInSecondaryPane={handleOpenInSecondaryPane}
              isDark={isDark}
            />
          )}

          {/* 入力補助ツールバー (Zenモード時は非表示) */}
          {!isZenMode && viewMode !== 'preview' && (
            <Toolbar
              onFormat={handleFormat}
              onOpenTableModal={() => setIsTableModalOpen(true)}
              onInsertDate={handleInsertDate}
              onImageUpload={handleDroppedFile}
              onAutoFormat={handleAutoFormat}
              onInsertMermaidTemplate={handleInsertMermaidTemplate}
              isDark={isDark}
            />
          )}

          {/* Zenモード時の浮遊ツールバー */}
          {isZenMode && (
            <div className="absolute top-3 right-4 z-40 flex items-center gap-2 transition-opacity opacity-75 hover:opacity-100">
              {/* ポモドーロタイマー */}
              <FocusTimer
                isDark={isDark}
                compact
                onTimerComplete={(msg) => setToast({ id: Date.now().toString(), message: msg, type: 'info', duration: 6000 })}
              />

              {/* 環境音コントロール */}
              <AmbientSoundControl
                isDark={isDark}
                defaultType={settings.ambientSoundType}
                defaultVolume={settings.ambientSoundVolume}
                onSettingsChange={(type, vol) => handleUpdateSettings({ ambientSoundType: type, ambientSoundVolume: vol })}
              />

              {/* 現在行フォーカストグルボタン */}
              <button
                type="button"
                onClick={() => handleUpdateSettings({ currentLineFocus: !settings.currentLineFocus })}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border shadow-lg backdrop-blur-md transition-all cursor-pointer ${
                  settings.currentLineFocus
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 shadow-cyan-950'
                    : isDark
                    ? 'bg-slate-900/90 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-cyan-400'
                    : 'bg-white/90 border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-cyan-700'
                }`}
                title={`現在行フォーカス: ${settings.currentLineFocus ? '有効 (カーソル行強調・減光中)' : '無効'}`}
              >
                <Eye className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">行フォーカス</span>
              </button>

              {/* Zenモード解除ボタン */}
              <button
                onClick={() => setIsZenMode(false)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border shadow-lg backdrop-blur-md transition-all cursor-pointer ${
                  isDark
                    ? 'bg-slate-900/90 border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-amber-400'
                    : 'bg-white/90 border-slate-300 text-slate-800 hover:bg-slate-100 hover:text-amber-600'
                }`}
                title="Zen集中執筆モードを解除 (Esc または Ctrl+Shift+Z)"
              >
                <Minimize2 className="w-3.5 h-3.5 text-amber-500" />
                <span>Zen解除 (Esc)</span>
              </button>
            </div>
          )}

          {/* エディタ＆プレビュー ワークスペースコンテナ */}
          {isDualPane && secondaryDoc ? (
            <DualPaneWorkspace
              leftDoc={leftDoc}
              secondaryDoc={secondaryDoc}
              viewMode={viewMode}
              activePane={activePane}
              onFocusPane={handleFocusPane}
              onCloseSecondaryPane={handleCloseSecondaryPane}
              onUpdateContent={updateDocContent}
              settings={settings}
              isDark={isDark}
              onCursorChange={(line, col) => {
                setCursorLine(line);
                setCursorCol(col);
              }}
              onScrollSync={handleScrollSync}
              onImageDrop={handleDroppedFile}
              onDropFiles={handleDroppedFiles}
              onUpdateTags={handleUpdateTags}
              onUpdateSummary={handleUpdateSummary}
              onLeftTextareaRef={(el) => {
                if (activePane === 'left') editorTextareaRef.current = el;
              }}
              onRightTextareaRef={(el) => {
                if (activePane === 'right') editorTextareaRef.current = el;
              }}
              onLoadFullDoc={async (doc) => {
                if (!doc.filePath) return;
                const fullDoc = await loadFullNativeDoc(doc);
                if (fullDoc) {
                  setDocs((prevDocs) => prevDocs.map((d) => (d.id === doc.id ? fullDoc : d)));
                }
              }}
              onLoadMoreChunk={async (doc) => {
                if (!doc.filePath) return;
                const updatedDoc = await loadMoreChunkNativeDoc(doc);
                if (updatedDoc) {
                  setDocs((prevDocs) => prevDocs.map((d) => (d.id === doc.id ? updatedDoc : d)));
                }
              }}
              onToggleTaskItem={handleToggleTaskItem}
            />
          ) : (
            <div className={`flex-1 flex min-h-0 overflow-hidden relative print:block print:w-full print:h-auto print:overflow-visible print:static print:p-0 print:m-0 ${
              isZenMode && viewMode === 'editor' ? 'max-w-5xl mx-auto w-full px-2 sm:px-6 py-2' : ''
            }`}>
              {/* エディタパネル */}
              <div className={`flex-1 h-full flex flex-col min-w-0 print:hidden ${
                viewMode === 'preview' ? 'hidden' : ''
              } ${
                viewMode === 'split' ? (isDark ? 'border-r border-slate-800/80' : 'border-r border-slate-200') : ''
              }`}>
                <Editor
                  content={currentDoc.content}
                  onChange={updateDocContent}
                  settings={settings}
                  onCursorChange={(line, col) => {
                    setCursorLine(line);
                    setCursorCol(col);
                  }}
                  onScrollSync={handleScrollSync}
                  onImageDrop={handleDroppedFile}
                  onDropFiles={handleDroppedFiles}
                  doc={currentDoc}
                  onUpdateTags={handleUpdateTags}
                  onUpdateSummary={handleUpdateSummary}
                  onTextareaRef={(el) => { editorTextareaRef.current = el; }}
                  isDark={isDark}
                  viewMode={viewMode}
                  onLoadFullDoc={handleLoadFullDoc}
                  onLoadMoreChunk={handleLoadMoreChunk}
                />
              </div>

              {/* プレビューパネル (編集専用モード時は完全アンマウントして打鍵負荷ゼロ化、印刷時のみ一時マウント) */}
              {(viewMode !== 'editor' || isPrinting) && (
                <div className={`flex-1 h-full flex flex-col min-w-0 print:block print:w-full print:static print:p-0 print:m-0 ${
                  viewMode === 'editor' ? 'hidden print:block' : ''
                }`}>
                  <Preview
                    key={currentDoc.id}
                    content={currentDoc.content}
                    docTitle={currentDoc.title}
                    onToggleTaskItem={handleToggleTaskItem}
                    onScrollRef={(el) => {
                      previewScrollRef.current = el;
                    }}
                    isDark={isDark}
                    fontSize={settings.fontSize}
                    lineHeight={settings.lineHeight}
                    fontFamily={settings.fontFamily}
                    headingTheme={settings.headingTheme}
                    codeBlockTheme={settings.codeBlockTheme}
                    previewEngine={settings.previewEngine}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ステータスバー (Zenモード時は非表示) */}
      {!isZenMode && (
        <StatusBar
          stats={stats}
          cursorLine={cursorLine}
          cursorCol={cursorCol}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          saveStatus={saveStatus}
          lastSavedTime={lastSavedTime}
          filePath={currentDoc.filePath}
          isRemote={currentDoc.isRemote}
          updatedAt={currentDoc.updatedAt}
          encoding={currentDoc.encoding}
          onChangeEncoding={handleChangeEncoding}
          onOpenStatsModal={() => setIsStatsModalOpen(true)}
          onSaveFile={handleSaveCurrentDoc}
          proofreadingIssues={proofreadingIssues}
          isDark={isDark}
        />
      )}

      {/* モーダル群集約コンポーネント */}
      <ModalGroup
        isTableModalOpen={isTableModalOpen}
        setIsTableModalOpen={setIsTableModalOpen}
        isTemplateModalOpen={isTemplateModalOpen}
        setIsTemplateModalOpen={setIsTemplateModalOpen}
        isSettingsModalOpen={isSettingsModalOpen}
        setIsSettingsModalOpen={setIsSettingsModalOpen}
        isAboutModalOpen={isAboutModalOpen}
        setIsAboutModalOpen={setIsAboutModalOpen}
        isHelpGuideModalOpen={isHelpGuideModalOpen}
        setIsHelpGuideModalOpen={setIsHelpGuideModalOpen}
        isShortcutsModalOpen={isShortcutsModalOpen}
        setIsShortcutsModalOpen={setIsShortcutsModalOpen}
        isDiffModalOpen={isDiffModalOpen}
        setIsDiffModalOpen={setIsDiffModalOpen}
        isBatchConvertModalOpen={isBatchConvertModalOpen}
        setIsBatchConvertModalOpen={setIsBatchConvertModalOpen}
        isLogModalOpen={isLogModalOpen}
        setIsLogModalOpen={setIsLogModalOpen}
        isStatsModalOpen={isStatsModalOpen}
        setIsStatsModalOpen={setIsStatsModalOpen}
        isRevisionHistoryOpen={isRevisionHistoryOpen}
        setIsRevisionHistoryOpen={setIsRevisionHistoryOpen}
        onRestoreContent={handleRestoreContent}
        currentDoc={currentDoc}
        previousDoc={previousDoc ?? null}
        docs={docs}
        openTabIds={openTabIds}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onInsertTable={handleInsertTable}
        onSelectTemplate={handleSelectTemplate}
        stats={stats}
        isDark={isDark}
      />

      {/* フローティングトースト通知 */}
      <Toast toast={toast} onClose={() => setToast(null)} isDark={isDark} />
    </div>
  );
}
