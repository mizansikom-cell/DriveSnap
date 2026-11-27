import React, { useEffect, useState } from 'react';
import { CheckCircle2, History, Loader2, RefreshCw, Search, Sparkles, Square, X, Zap } from 'lucide-react';
import { AiAgentSearchResult } from '../types/drivesnap';
import { AiAnalysisProgress } from '../lib/aiSearch';

interface AiPhotoAgentBarProps {
  totalPhotos: number;
  analyzedCount: number;
  hasAccessToken: boolean;
  aiProgress: AiAnalysisProgress;
  aiSearching: boolean;
  aiError: string | null;
  aiResult: AiAgentSearchResult | null;
  recentQueries: string[];
  showUncertain: boolean;
  onToggleUncertain: () => void;
  onAnalyzeUnanalyzed: () => void;
  onStopAnalyze: () => void;
  onRunSearch: (query: string, options?: { forceRefresh?: boolean }) => void;
  onClearResult: () => void;
  onReconnectDrive: () => void;
}

const EXAMPLE_PROMPTS = [
  'kereta melintasi jembatan berwarna merah',
  'petugas pakai helm putih dan sepatu kuning di lapangan',
  'penumpang tersenyum di peron stasiun',
  'rombongan pejabat di depan kendaraan merah',
];

export const AiPhotoAgentBar: React.FC<AiPhotoAgentBarProps> = ({
  totalPhotos,
  analyzedCount,
  hasAccessToken,
  aiProgress,
  aiSearching,
  aiError,
  aiResult,
  recentQueries,
  showUncertain,
  onToggleUncertain,
  onAnalyzeUnanalyzed,
  onStopAnalyze,
  onRunSearch,
  onClearResult,
  onReconnectDrive,
}) => {
  const [promptInput, setPromptInput] = useState(aiResult?.query || '');

  useEffect(() => {
    if (aiResult?.query) {
      setPromptInput(aiResult.query);
    }
  }, [aiResult?.query]);

  if (totalPhotos === 0) return null;

  const unanalyzedCount = Math.max(0, totalPhotos - analyzedCount);
  const isBusy = aiProgress.isAnalyzing || aiSearching;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promptInput.trim();
    if (!cleaned || isBusy) return;
    onRunSearch(cleaned);
  };

  const handleQuickQueryClick = (queryText: string) => {
    setPromptInput(queryText);
    if (!isBusy) {
      onRunSearch(queryText);
    }
  };

  return (
    <section
      aria-label="Agen AI Pencarian Foto Visual"
      className="bg-gradient-to-br from-blue-50/60 via-white to-white border border-blue-200/80 rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Agen AI Pencarian Visual Foto
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Setiap foto cukup dibaca AI satu kali saja dan hasilnya disimpan — pencarian dengan kata
              kunci yang sama berlangsung instan.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {unanalyzedCount === 0 ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Semua {totalPhotos} foto sudah dibaca</span>
            </span>
          ) : (
            <span className="text-xs text-slate-500 tabular-nums">
              {analyzedCount} / {totalPhotos} foto sudah dibaca AI
            </span>
          )}

          {aiProgress.isAnalyzing ? (
            <button
              type="button"
              onClick={onStopAnalyze}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>
                Hentikan ({aiProgress.processed}/{aiProgress.total})
              </span>
            </button>
          ) : unanalyzedCount > 0 ? (
            hasAccessToken ? (
              <button
                type="button"
                onClick={onAnalyzeUnanalyzed}
                disabled={aiSearching}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Pindai {unanalyzedCount} Foto</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onReconnectDrive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-100 text-amber-900 rounded-lg hover:bg-amber-200 transition-colors"
              >
                <span>Hubungkan Drive untuk Pindai</span>
              </button>
            )
          ) : null}
        </div>
      </div>

      {/* Natural-language visual description search form */}
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-blue-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Deskripsikan foto (mis. petugas berhelm putih dan sepatu bot kuning di lapangan)..."
            className="w-full pl-10 pr-9 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 placeholder:text-slate-400"
          />
          {promptInput && !isBusy && (
            <button
              type="button"
              onClick={() => {
                setPromptInput('');
                if (aiResult) onClearResult();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              aria-label="Hapus deskripsi pencarian AI"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={!promptInput.trim() || isBusy}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {isBusy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {aiProgress.isAnalyzing
                  ? `Membaca (${aiProgress.processed}/${aiProgress.total})...`
                  : 'Mencari...'}
              </span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Cari dengan AI</span>
            </>
          )}
        </button>
      </form>

      {/* Recent instant cached queries + quick prompt suggestions */}
      {!aiResult && !isBusy && (
        <div className="space-y-1.5">
          {recentQueries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                <History className="w-3 h-3" />
                <span>Riwayat instan:</span>
              </span>
              {recentQueries.map((recent) => (
                <button
                  key={recent}
                  type="button"
                  onClick={() => handleQuickQueryClick(recent)}
                  className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200/70 transition-colors text-left"
                >
                  {recent}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-slate-500">
            <span>Coba deskripsi:</span>
            {EXAMPLE_PROMPTS.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => handleQuickQueryClick(example)}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 transition-colors text-left"
              >
                &ldquo;{example}&rdquo;
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Error banner */}
      {(aiError || aiProgress.error) && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {aiError || aiProgress.error}
        </p>
      )}

      {/* AI Agent Reply Banner */}
      {aiResult && (
        <div className="bg-white border border-blue-200 rounded-lg px-3.5 py-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-800 leading-relaxed min-w-0 flex-1">
              <span className="font-semibold text-blue-700">Hasil Agen AI: </span>
              <span>{aiResult.reply}</span>
              {aiResult.fromCache && (
                <span className="inline-flex items-center gap-1 ml-2 text-[11px] font-medium text-emerald-700">
                  <Zap className="w-3 h-3" />
                  <span>Hasil instan (tanpa baca ulang)</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {(aiResult.uncertainMatches?.length || 0) > 0 && (
                <button
                  type="button"
                  onClick={onToggleUncertain}
                  className="text-xs font-medium text-amber-700 hover:underline whitespace-nowrap"
                >
                  {showUncertain
                    ? 'Sembunyikan Mungkin Cocok'
                    : `Lihat Mungkin Cocok (${aiResult.uncertainMatches?.length})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => onRunSearch(aiResult.query, { forceRefresh: true })}
                disabled={isBusy}
                className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Cari ulang AI</span>
              </button>
              <button
                type="button"
                onClick={onClearResult}
                className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
              >
                Tampilkan semua foto
              </button>
            </div>
          </div>

          {aiResult.syarat && aiResult.syarat.length > 0 && (
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-medium text-slate-500 mr-0.5">Syarat visual:</span>
              {aiResult.syarat.map((reqItem) => (
                <span
                  key={reqItem.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                    reqItem.tingkat === 'wajib'
                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                      : 'bg-white border-dashed border-slate-200 text-slate-500'
                  }`}
                >
                  <span
                    className={`font-semibold ${
                      reqItem.tingkat === 'wajib' ? 'text-blue-700' : 'text-slate-500'
                    }`}
                  >
                    {reqItem.tingkat === 'wajib' ? 'Wajib' : 'Opsional'}:
                  </span>
                  <span>{reqItem.deskripsi}</span>
                </span>
              ))}
            </div>
          )}

          {unanalyzedCount > 0 && !aiProgress.isAnalyzing && hasAccessToken && (
            <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Pencarian dijalankan pada {analyzedCount} foto yang sudah dibaca (tanpa membaca ulang).
              </span>
              <button
                type="button"
                onClick={onAnalyzeUnanalyzed}
                className="text-blue-600 hover:underline font-medium whitespace-nowrap"
              >
                Pindai {unanalyzedCount} foto tersisa
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

