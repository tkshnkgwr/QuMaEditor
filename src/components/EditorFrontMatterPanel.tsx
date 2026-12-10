import React, { useState } from 'react';
import { Tag, Plus, X, ChevronDown, ChevronRight, Edit3, Sparkles, AlertCircle } from 'lucide-react';
import { EditorSettings, MarkdownDoc } from '../types';
import { triggerDocumentSummary } from '../utils/aiSummary';

interface EditorFrontMatterPanelProps {
  content: string;
  doc?: MarkdownDoc;
  settings: EditorSettings;
  isDark: boolean;
  onUpdateTags?: (newTags: string[]) => void;
  onUpdateSummary?: (summary: string, summaryType?: string) => void;
}

/**
 * エディタ上部に表示する Front Matter メタデータ・タグ・AI 要約管理パネル。
 */
export const EditorFrontMatterPanel: React.FC<EditorFrontMatterPanelProps> = ({
  content,
  doc,
  settings,
  isDark,
  onUpdateTags,
  onUpdateSummary,
}) => {
  const [isFrontMatterOpen, setIsFrontMatterOpen] = useState(true);
  const [newTagInput, setNewTagInput] = useState('');
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [editedSummaryText, setEditedSummaryText] = useState('');
  const [summaryErrorMessage, setSummaryErrorMessage] = useState<string | null>(null);

  const tags = doc?.tags || [];

  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (trimmed && !tags.includes(trimmed)) {
      const updated = [...tags, trimmed];
      onUpdateTags?.(updated);
    }
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const updated = tags.filter((t) => t !== tagToRemove);
    onUpdateTags?.(updated);
  };

  const handleGenerateSummary = async () => {
    setIsSummarizing(true);
    setSummaryErrorMessage(null);
    try {
      const res = await triggerDocumentSummary({
        content,
        title: doc?.title,
        settings,
      });
      onUpdateSummary?.(res.summary, res.summaryType);
      if (res.errorMessage) {
        setSummaryErrorMessage(res.errorMessage);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSummaryErrorMessage(msg);
    } finally {
      setIsSummarizing(false);
    }
  };

  return (
    <div className={`border-b select-none transition-colors ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
      <button
        onClick={() => setIsFrontMatterOpen(!isFrontMatterOpen)}
        className={`w-full px-4 py-1.5 flex items-center justify-between text-xs font-medium transition-colors ${
          isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <span className="flex items-center gap-1.5">
          {isFrontMatterOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <span>ドキュメント属性 (Front Matter / メタデータ)</span>
          {tags.length > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${isDark ? 'bg-slate-800 text-cyan-400' : 'bg-slate-200 text-cyan-700'}`}>
              {tags.length} tags
            </span>
          )}
        </span>
        <span className="text-[10px] opacity-60">クリックで開閉</span>
      </button>

      {isFrontMatterOpen && (
        <div className="px-4 py-2 space-y-2 text-xs font-mono">
          <div className={isDark ? 'text-slate-500' : 'text-amber-800/60 font-bold'}>---</div>
          <div className="pl-3 space-y-1.5 border-l-2 border-slate-800">
            <div className="flex items-center gap-2">
              <span className={isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}>title:</span>
              <span className={isDark ? 'text-slate-300' : 'text-slate-800'}>"{doc?.title || '無題'}"</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}>created:</span>
              <span className="text-slate-400">{doc?.createdAt ? new Date(doc.createdAt).toLocaleString('ja-JP') : '-'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}>updated:</span>
              <span className="text-slate-400">{doc?.updatedAt ? new Date(doc.updatedAt).toLocaleString('ja-JP') : '-'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}>updated_by:</span>
              <span className="text-slate-400">{doc?.updatedBy || doc?.author || settings.defaultAuthor || 'Unknown'}</span>
            </div>
            {doc?.encoding && (
              <div className="flex items-center gap-2">
                <span className={isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}>encoding:</span>
                <span className="text-slate-400">{doc.encoding}</span>
              </div>
            )}
            {doc?.filePath && (
              <div className="flex items-center gap-2">
                <span className={isDark ? 'text-emerald-400' : 'text-emerald-700 font-semibold'}>file_path:</span>
                <span className="text-emerald-400/80 truncate max-w-md" title={doc.filePath}>{doc.filePath}</span>
              </div>
            )}
            <div className="flex items-start gap-2 pt-0.5">
              <span className={`flex items-center gap-1 ${isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}`}>
                <Tag className="w-3 h-3" />
                tags:
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-sans ${
                      isDark
                        ? 'bg-slate-800 text-cyan-300 border border-slate-700'
                        : 'bg-white text-cyan-800 border border-slate-300'
                    }`}
                  >
                    <span>#{tag}</span>
                    <button
                      onClick={() => handleRemoveTag(tag)}
                      className={`hover:text-rose-400 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}

                {isAddingTag ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddTag();
                        if (e.key === 'Escape') setIsAddingTag(false);
                      }}
                      placeholder="タグ名を入力..."
                      className={`px-2 py-0.5 border rounded text-[11px] outline-none w-28 ${
                        isDark
                          ? 'bg-slate-900 border-cyan-500 text-slate-100'
                          : 'bg-white border-cyan-600 text-slate-900'
                      }`}
                    />
                    <button
                      onClick={handleAddTag}
                      className="px-2 py-0.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-[11px] font-medium"
                    >
                      追加
                    </button>
                    <button
                      onClick={() => setIsAddingTag(false)}
                      className={`p-0.5 ${isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setIsAddingTag(true)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 border border-dashed rounded text-[11px] transition-colors ${
                      isDark
                        ? 'border-slate-700 hover:border-cyan-500 text-slate-400 hover:text-cyan-300'
                        : 'border-slate-300 hover:border-cyan-600 text-slate-600 hover:text-cyan-800'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    タグを追加
                  </button>
                )}
              </div>
            </div>

            {/* summary 要約行 */}
            <div className="flex items-start gap-2 pt-1 border-t border-slate-800/60">
              <span className={`flex items-center gap-1 shrink-0 mt-0.5 ${isDark ? 'text-cyan-400' : 'text-cyan-700 font-semibold'}`}>
                <Sparkles className="w-3 h-3 text-purple-400" />
                summary:
              </span>
              <div className="flex-1 space-y-1">
                {isEditingSummary ? (
                  <div className="space-y-1">
                    <textarea
                      rows={3}
                      value={editedSummaryText}
                      onChange={(e) => setEditedSummaryText(e.target.value)}
                      placeholder="要約文を入力..."
                      className={`w-full px-2 py-1 border rounded text-[11px] font-sans outline-none leading-relaxed ${
                        isDark ? 'bg-slate-900 border-purple-500 text-slate-100' : 'bg-white border-purple-600 text-slate-900'
                      }`}
                    />
                    <div className="flex items-center gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSummary?.(editedSummaryText, doc?.summaryType || 'manual');
                          setIsEditingSummary(false);
                        }}
                        className="px-2.5 py-0.5 bg-purple-600 hover:bg-purple-500 text-white rounded text-[11px] font-medium cursor-pointer"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingSummary(false)}
                        className="px-2 py-0.5 border border-slate-700 hover:bg-slate-800 text-slate-400 rounded text-[11px] cursor-pointer"
                      >
                        キャンセル
                      </button>
                    </div>
                  </div>
                ) : doc?.summary ? (
                  <div
                    className={`p-2 rounded border text-[11px] font-sans leading-relaxed ${
                      isDark ? 'bg-slate-900/80 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <p>{doc.summary}</p>
                    <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-slate-800/40 text-[10px]">
                      {doc.summaryType && (
                        <span
                          className={`px-1.5 py-0.2 rounded font-mono ${
                            isDark
                              ? 'bg-purple-950/60 text-purple-300 border border-purple-800/50'
                              : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}
                        >
                          {doc.summaryType}
                        </span>
                      )}
                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={handleGenerateSummary}
                          disabled={isSummarizing}
                          className="text-purple-400 hover:text-purple-300 flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                          title="再要約"
                        >
                          <Sparkles className={`w-3 h-3 ${isSummarizing ? 'animate-spin' : ''}`} />
                          <span>{isSummarizing ? '生成中...' : '再生成'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditedSummaryText(doc.summary || '');
                            setIsEditingSummary(true);
                          }}
                          className="text-slate-400 hover:text-slate-200 cursor-pointer"
                          title="要約を手動編集"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSummary?.('', '')}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          title="要約を削除"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleGenerateSummary}
                      disabled={isSummarizing}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded text-[11px] font-sans font-medium shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className={`w-3 h-3 ${isSummarizing ? 'animate-spin' : ''}`} />
                      <span>{isSummarizing ? '要約生成中...' : '🪄 AI要約を自動生成'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditedSummaryText('');
                        setIsEditingSummary(true);
                      }}
                      className="text-[11px] text-slate-400 hover:text-slate-200 underline font-sans cursor-pointer"
                    >
                      手動入力
                    </button>
                  </div>
                )}

                {summaryErrorMessage && (
                  <div className="flex items-start gap-1.5 p-2 rounded bg-amber-950/40 border border-amber-800/60 text-amber-300 text-[10.5px] font-sans leading-relaxed">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                    <div className="flex-1">
                      <span className="font-semibold">AI通信エラー:</span> {summaryErrorMessage}
                      <div className="text-[10px] text-amber-400/80 mt-0.5">※ 自動的にローカル抽出要約に切り替えました。</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSummaryErrorMessage(null)}
                      className="text-amber-400/60 hover:text-amber-200 cursor-pointer"
                      title="閉じる"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className={isDark ? 'text-slate-500' : 'text-amber-800/60 font-bold'}>---</div>
          </div>
        </div>
      )}
    </div>
  );
};
