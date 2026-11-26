import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Folder,
  FolderOpen,
  Check,
  Search,
  X,
  Loader2,
  ArrowLeft,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import { DriveFolderNode } from '../types/drivesnap';
import {
  listDriveFolders,
  listSharedWithMeFolders,
  searchDriveFolders,
  getDriveFolderById,
  DriveAuthError,
  DriveScopeError,
} from '../lib/driveApi';

interface BreadcrumbItem {
  id: string;
  name: string;
}

type DriveSourceTab = 'my_drive' | 'shared_with_me' | 'by_link';

interface FolderSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  accessToken: string | null;
  alreadyIndexedIds: Set<string>;
  onConfirmSelection: (
    selectedFolders: Array<{ id: string; name: string; path: string }>
  ) => void;
  onAuthExpired: () => void;
  onRequestDriveConsent: () => void;
  isSigningIn?: boolean;
}

export const FolderSelectorModal: React.FC<FolderSelectorModalProps> = ({
  isOpen,
  onClose,
  accessToken,
  alreadyIndexedIds,
  onConfirmSelection,
  onAuthExpired,
  onRequestDriveConsent,
  isSigningIn = false,
}) => {
  const [sourceTab, setSourceTab] = useState<DriveSourceTab>('my_drive');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', name: 'Drive Saya' },
  ]);
  const [folders, setFolders] = useState<DriveFolderNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isScopeError, setIsScopeError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [selectedMap, setSelectedMap] = useState<
    Map<string, { id: string; name: string; path: string }>
  >(new Map());

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  useEffect(() => {
    if (!isOpen) return;
    setSelectedMap(new Map());
    setSourceTab('my_drive');
    setBreadcrumbs([{ id: 'root', name: 'Drive Saya' }]);
    setSearchQuery('');
    setIsSearching(false);
    setLinkInput('');
    setLinkError(null);
    setError(null);
    setIsScopeError(false);
  }, [isOpen]);

  const handleSwitchSource = (nextSource: DriveSourceTab) => {
    setSourceTab(nextSource);
    setIsSearching(false);
    setSearchQuery('');
    setLinkError(null);
    setError(null);
    if (nextSource === 'my_drive') {
      setBreadcrumbs([{ id: 'root', name: 'Drive Saya' }]);
    } else if (nextSource === 'shared_with_me') {
      setBreadcrumbs([{ id: 'shared', name: 'Dibagikan ke Saya' }]);
    } else {
      setFolders([]);
      setBreadcrumbs([{ id: 'link', name: 'Tautan Folder' }]);
    }
  };

  useEffect(() => {
    if (!isOpen || !accessToken) return;
    if (sourceTab === 'by_link' && currentFolder.id === 'link' && !isSearching) {
      return;
    }
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      setIsScopeError(false);
      try {
        let list: DriveFolderNode[];
        if (isSearching) {
          list = await searchDriveFolders(accessToken, searchQuery);
        } else if (sourceTab === 'shared_with_me' && currentFolder.id === 'shared') {
          list = await listSharedWithMeFolders(accessToken);
        } else {
          list = await listDriveFolders(accessToken, currentFolder.id);
        }
        if (active) setFolders(list);
      } catch (err: unknown) {
        if (!active) return;
        if (err instanceof DriveScopeError) {
          setIsScopeError(true);
          setError(err.message);
        } else if (err instanceof DriveAuthError) {
          onAuthExpired();
        } else {
          setError(err instanceof Error ? err.message : 'Gagal memuat daftar folder.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [
    isOpen,
    accessToken,
    sourceTab,
    currentFolder.id,
    isSearching,
    searchQuery,
    onAuthExpired,
  ]);

  if (!isOpen) return null;

  const handleEnterFolder = (folder: DriveFolderNode) => {
    setIsSearching(false);
    setSearchQuery('');
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleBreadcrumbClick = (index: number) => {
    setIsSearching(false);
    setSearchQuery('');
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const toggleSelectFolder = (folder: DriveFolderNode) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(folder.id)) {
        next.delete(folder.id);
      } else {
        const pathPrefix = isSearching
          ? 'Drive Saya'
          : breadcrumbs.map((b) => b.name).join(' / ');
        next.set(folder.id, {
          id: folder.id,
          name: folder.name,
          path: `${pathPrefix} / ${folder.name}`,
        });
      }
      return next;
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setIsSearching(true);
    } else {
      setIsSearching(false);
    }
  };

  const handleLookupFolderLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !linkInput.trim()) return;
    setLinkLoading(true);
    setLinkError(null);
    try {
      const resolved = await getDriveFolderById(accessToken, linkInput);
      setFolders([resolved]);
      setSelectedMap((prev) => {
        const next = new Map(prev);
        next.set(resolved.id, {
          id: resolved.id,
          name: resolved.name,
          path: `Tautan Folder / ${resolved.name}`,
        });
        return next;
      });
    } catch (err: unknown) {
      if (err instanceof DriveScopeError) {
        setIsScopeError(true);
        setError(err.message);
      } else if (err instanceof DriveAuthError) {
        onAuthExpired();
      } else {
        setLinkError(
          err instanceof Error ? err.message : 'Gagal membuka folder dari tautan tersebut.'
        );
      }
    } finally {
      setLinkLoading(false);
    }
  };

  const handleIndexSelected = () => {
    if (selectedMap.size === 0) return;
    onConfirmSelection(Array.from(selectedMap.values()));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-selector-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2
              id="folder-selector-title"
              className="text-lg font-semibold text-slate-900"
            >
              Pilih Folder Google Drive
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Pilih folder dari Drive Saya atau folder yang dibagikan kepada Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Tutup jendela pemilihan folder"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Source Switch, Search & Breadcrumb Toolbar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => handleSwitchSource('my_drive')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceTab === 'my_drive'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Drive Saya
              </button>
              <button
                type="button"
                onClick={() => handleSwitchSource('shared_with_me')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceTab === 'shared_with_me'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Dibagikan ke Saya
              </button>
              <button
                type="button"
                onClick={() => handleSwitchSource('by_link')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceTab === 'by_link'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tautan Folder
              </button>
            </div>

            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setIsSearching(false);
                  }}
                  placeholder="Cari nama folder..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-1.5 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Cari
              </button>
            </form>
          </div>

          {!isSearching ? (
            <nav
              aria-label="Jalur folder"
              className="flex items-center flex-wrap gap-1 text-xs text-slate-600"
            >
              {breadcrumbs.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleBreadcrumbClick(breadcrumbs.length - 2)}
                  className="mr-1 p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200/70 transition-colors"
                  title="Kembali ke folder sebelumnya"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.id}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                    <button
                      type="button"
                      onClick={() => handleBreadcrumbClick(idx)}
                      className={`px-1.5 py-0.5 rounded transition-colors ${
                        isLast
                          ? 'font-semibold text-slate-900'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          ) : (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Hasil pencarian folder &ldquo;{searchQuery}&rdquo;</span>
              <button
                type="button"
                onClick={() => {
                  setIsSearching(false);
                  setSearchQuery('');
                }}
                className="text-blue-600 hover:underline font-medium"
              >
                Kembali ke daftar folder
              </button>
            </div>
          )}
        </div>

        {/* Direct Folder Link Panel */}
        {sourceTab === 'by_link' && currentFolder.id === 'link' && !isSearching && (
          <div className="px-6 py-4 bg-blue-50/60 border-b border-slate-200 space-y-2.5">
            <p className="text-xs text-slate-700 leading-relaxed">
              Tempel tautan folder Google Drive dari akun lain (pastikan folder sudah dibagikan ke
              email ini atau disetel{' '}
              <span className="font-medium text-slate-900">Siapa saja yang memiliki link</span>).
            </p>
            <form onSubmit={handleLookupFolderLink} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={linkLoading || !linkInput.trim()}
                className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {linkLoading ? 'Memeriksa...' : 'Cek Folder'}
              </button>
            </form>
            {linkError && <p className="text-xs text-red-600">{linkError}</p>}
          </div>
        )}

        {/* Folder List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 min-h-[280px]">
          {!accessToken ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Izin akses Google Drive belum aktif. Klik tombol di bawah lalu pastikan kotak izin
                Google Drive dicentang saat masuk.
              </p>
              <button
                type="button"
                disabled={isSigningIn}
                onClick={onRequestDriveConsent}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{isSigningIn ? 'Menghubungkan...' : 'Berikan Izin Google Drive'}</span>
              </button>
            </div>
          ) : loading || linkLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600 mb-2" />
              <span className="text-sm">Memuat daftar folder Google Drive...</span>
            </div>
          ) : error ? (
            <div className="p-8 text-center max-w-md mx-auto space-y-3">
              {isScopeError ? (
                <>
                  <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    Izin Baca Google Drive Belum Dicentang
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Saat layar izin Google muncul sebelumnya, kotak akses Google Drive belum
                    dicentang. Klik tombol di bawah, lalu centang kotak{' '}
                    <span className="font-medium text-slate-900">
                      Lihat dan download semua file Google Drive Anda
                    </span>{' '}
                    sebelum klik Lanjutkan.
                  </p>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={onRequestDriveConsent}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{isSigningIn ? 'Menghubungkan...' : 'Berikan Izin Google Drive'}</span>
                  </button>
                </>
              ) : (
                <>
                  <p className="text-sm text-red-600">{error}</p>
                  <button
                    type="button"
                    onClick={() => setBreadcrumbs([...breadcrumbs])}
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg"
                  >
                    Coba Lagi
                  </button>
                </>
              )}
            </div>
          ) : folders.length === 0 ? (
            <div className="p-12 text-center">
              <FolderOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">
                {sourceTab === 'by_link' && breadcrumbs.length === 1
                  ? 'Tempel tautan folder Google Drive di atas'
                  : sourceTab === 'shared_with_me' && breadcrumbs.length === 1
                    ? 'Belum ada folder yang dibagikan ke akun ini'
                    : 'Tidak ada sub-folder di sini'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {sourceTab === 'by_link' && breadcrumbs.length === 1
                  ? 'Folder yang ditemukan bisa langsung dicentang atau dibuka isinya.'
                  : sourceTab === 'shared_with_me' && breadcrumbs.length === 1
                    ? 'Bagikan folder dari akun Google Drive lain ke akun ini, atau gunakan tab Tautan Folder.'
                    : breadcrumbs.length > 1
                      ? 'Anda bisa kembali ke atas untuk memilih folder induknya.'
                      : 'Coba cari nama folder lewat kolom pencarian di atas.'}
              </p>
            </div>
          ) : (
            folders.map((folder) => {
              const isSelected = selectedMap.has(folder.id);
              const isAlreadyIndexed = alreadyIndexedIds.has(folder.id);
              return (
                <div
                  key={folder.id}
                  className={`flex items-center justify-between px-6 py-3 transition-colors ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelectFolder(folder)}
                      aria-label={`Pilih folder ${folder.name}`}
                      className={`w-5 h-5 rounded border flex items-center justify-center transition-colors shrink-0 ${
                        isSelected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleEnterFolder(folder)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left group py-1"
                    >
                      <Folder className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0 transition-colors" />
                      <span className="text-sm font-medium text-slate-800 group-hover:text-blue-600 truncate transition-colors">
                        {folder.name}
                      </span>
                      {isAlreadyIndexed && (
                        <span className="text-xs text-slate-500 shrink-0">
                          · Sudah dicatat
                        </span>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleEnterFolder(folder)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0 ml-2"
                  >
                    Buka
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50">
          <div className="text-xs text-slate-600 tabular-nums">
            {selectedMap.size === 0
              ? 'Centang satu atau beberapa folder untuk dicatat'
              : `${selectedMap.size} folder dipilih`}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={selectedMap.size === 0}
              onClick={handleIndexSelected}
              className="px-5 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              Catat Folder Terpilih
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
