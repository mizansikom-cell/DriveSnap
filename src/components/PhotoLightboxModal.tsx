import React, { useEffect, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Copy,
  Check,
  Download,
  MapPin,
  Plus,
  Loader2,
  ZoomIn,
  ZoomOut,
  Sparkles,
} from 'lucide-react';
import { PhotoMetadata, PhotoOrientation } from '../types/drivesnap';
import { DriveImage } from './DriveImage';
import { downloadDriveFile, DriveAuthError } from '../lib/driveApi';

interface PhotoLightboxModalProps {
  photo: PhotoMetadata | null;
  accessToken: string | null;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onAddTag: (photoId: string, tag: string) => void;
  onRemoveTag: (photoId: string, tag: string) => void;
  onAuthExpired: () => void;
}

function formatShutterSpeed(exposureTime: number | null): string {
  if (!exposureTime) return '—';
  if (exposureTime >= 1) return `${exposureTime.toFixed(1)} detik`;
  const denom = Math.round(1 / exposureTime);
  return `1/${denom} dtk`;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatOrientationLabel(orientation: PhotoOrientation): string {
  if (orientation === 'landscape') return 'Mendatar';
  if (orientation === 'portrait') return 'Tegak';
  return 'Persegi';
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  photo,
  accessToken,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onAddTag,
  onRemoveTag,
  onAuthExpired,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setCopied(false);
    setDownloadError(null);
    setZoomed(false);
  }, [photo?.id]);

  useEffect(() => {
    if (!photo) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext) onNext();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photo, hasPrev, hasNext, onClose, onPrev, onNext]);

  if (!photo) return null;

  const handleCopyLink = async () => {
    const link = photo.driveContentLink || photo.driveViewLink;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setDownloadError('Tidak dapat menyalin tautan.');
    }
  };

  const handleDownload = async () => {
    if (!accessToken) {
      onAuthExpired();
      return;
    }
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadDriveFile(accessToken, photo.driveFileId, photo.fileName);
    } catch (err: unknown) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
      } else {
        setDownloadError(
          err instanceof Error
            ? err.message
            : 'Unduhan gagal. Coba gunakan tombol Buka di Drive.'
        );
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleTagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    onAddTag(photo.id, cleaned);
    setNewTagInput('');
  };

  const cameraLabel = [photo.cameraMake, photo.cameraModel].filter(Boolean).join(' ') || '—';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-zinc-950/95 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${photo.fileName}`}
    >
      {/* Main Media Stage */}
      <div className="relative flex-1 flex items-center justify-center min-h-[45vh] lg:h-full p-4 sm:p-8 overflow-hidden select-none">
        {/* Top Stage Controls */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-20 pointer-events-none">
          <div className="pointer-events-auto bg-zinc-900/80 backdrop-blur-sm border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 max-w-[65%] truncate">
            {photo.folderPath}
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="p-2.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-200 transition-colors"
              aria-label={zoomed ? 'Perkecil gambar' : 'Perbesar gambar'}
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-200 transition-colors lg:hidden"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Arrows */}
        {hasPrev && (
          <button
            type="button"
            onClick={onPrev}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 p-3 rounded-lg bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-white transition-colors"
            aria-label="Foto sebelumnya"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={onNext}
            className="absolute right-4 top-1/2 -translate-y-1/2 z-20 p-3 rounded-lg bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-white transition-colors"
            aria-label="Foto berikutnya"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {/* High-res Image */}
        <div
          className={`w-full h-full flex items-center justify-center transition-transform duration-200 ${
            zoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'
          }`}
          onClick={() => setZoomed((z) => !z)}
        >
          <DriveImage
            driveFileId={photo.driveFileId}
            thumbnailUrl={photo.thumbnailUrl}
            alt={photo.fileName}
            accessToken={accessToken}
            highRes
            className="max-h-full max-w-full object-contain rounded-sm shadow-2xl"
          />
        </div>
      </div>

      {/* Right Metadata & Action Inspector */}
      <aside className="w-full lg:w-[390px] bg-white text-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col max-h-[52vh] lg:max-h-full">
        {/* Inspector Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 break-words">
              {photo.fileName}
            </h2>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {formatDateTime(photo.takenAt)} · {formatBytes(photo.sizeBytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hidden lg:inline-flex p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
            aria-label="Tutup pratinjau"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Details */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Action Tools */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {downloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{downloading ? 'Mengunduh...' : 'Unduh'}</span>
              </button>

              <a
                href={photo.driveViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Buka di Drive</span>
              </a>
            </div>

            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-800 rounded-lg transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>Tautan foto tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-slate-500" />
                  <span>Salin tautan Google Drive</span>
                </>
              )}
            </button>

            {downloadError && <p className="text-xs text-red-600">{downloadError}</p>}
          </div>

          {/* AI Visual Description */}
          {photo.aiCaption && (
            <div className="border-t border-slate-100 pt-5">
              <h3 className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>Deskripsi Visual AI</span>
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed">{photo.aiCaption}</p>
              {photo.aiKeywords && photo.aiKeywords.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
                  {photo.aiKeywords.join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* EXIF Metadata Grid */}
          <div className="border-t border-slate-100 pt-5">
            <h3 className="text-xs font-semibold text-slate-900 mb-3">
              Informasi Foto &amp; Kamera
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-slate-500">Kamera</dt>
                <dd className="font-medium text-slate-900 mt-0.5 truncate" title={cameraLabel}>
                  {cameraLabel}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Lensa</dt>
                <dd
                  className="font-medium text-slate-900 mt-0.5 truncate"
                  title={photo.lens || '—'}
                >
                  {photo.lens || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Ukuran Gambar</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {photo.width && photo.height ? `${photo.width} × ${photo.height}` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Bentuk Foto</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {formatOrientationLabel(photo.orientation)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Pencahayaan</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {photo.aperture ? `f/${photo.aperture}` : '—'} ·{' '}
                  {formatShutterSpeed(photo.exposureTime)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">ISO / Jarak Fokus</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {photo.isoSpeed ? `ISO ${photo.isoSpeed}` : '—'} ·{' '}
                  {photo.focalLength ? `${photo.focalLength}mm` : '—'}
                </dd>
              </div>
            </dl>
          </div>

          {/* GPS Coordinates */}
          {photo.gpsLat !== null && photo.gpsLng !== null && (
            <div className="border-t border-slate-100 pt-5">
              <h3 className="text-xs font-semibold text-slate-900 mb-2">
                Lokasi Pemotretan
              </h3>
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono tabular-nums text-slate-600 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {photo.gpsLat.toFixed(5)}, {photo.gpsLng.toFixed(5)}
                </span>
                <a
                  href={`https://maps.google.com/?q=${photo.gpsLat},${photo.gpsLng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:underline font-medium"
                >
                  Lihat di Peta
                </a>
              </div>
            </div>
          )}

          {/* Tags Section */}
          <div className="border-t border-slate-100 pt-5 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 mb-1.5">
                Label Otomatis dari Folder
              </h3>
              {photo.systemTags.length > 0 ? (
                <p className="text-xs text-slate-600 leading-relaxed">
                  {photo.systemTags.join(' · ')}
                </p>
              ) : (
                <p className="text-xs text-slate-400">Belum ada label otomatis</p>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900 mb-2">
                Label Tambahan
              </h3>
              {photo.customTags.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {photo.customTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onRemoveTag(photo.id, tag)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-red-50 text-slate-800 hover:text-red-700 rounded-md transition-colors"
                      title={`Hapus label ${tag}`}
                    >
                      <span>{tag}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleTagSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  placeholder="Tambah label baru..."
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
