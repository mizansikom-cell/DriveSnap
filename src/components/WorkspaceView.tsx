import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Search,
  RefreshCw,
  FolderPlus,
  Folder,
  Trash2,
  Check,
  X,
  SlidersHorizontal,
  MapPin,
  Tag,
  Camera,
  CheckSquare,
  RotateCcw,
  Loader2,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import {
  AiAgentSearchResult,
  AiSearchMatch,
  IndexedFolder,
  PhotoMetadata,
  PhotoOrientation,
  SearchFilters,
  SortOption,
  SyncProgress,
  TagSummary,
} from '../types/drivesnap';
import { AiAnalysisProgress } from '../lib/aiSearch';
import { DriveImage } from './DriveImage';
import { GoogleSignInButton } from './GoogleSignInButton';
import { AuthAccessHelpBox } from './AuthAccessHelpBox';
import { AiPhotoAgentBar } from './AiPhotoAgentBar';

type ActiveTab = 'library' | 'folders' | 'tags';

interface WorkspaceViewProps {
  user: User;
  accessToken: string | null;
  folders: IndexedFolder[];
  photos: PhotoMetadata[];
  syncProgress: SyncProgress;
  authError: string | null;
  isAuthBlocked: boolean;
  isScopeError: boolean;
  isSigningIn: boolean;
  onClearAuthError: () => void;
  onRequestDriveConsent: () => void;
  onSwitchAccount: () => void;
  onReconnectDrive: () => void;
  onOpenFolderSelector: () => void;
  onSyncAllFolders: () => void;
  onSyncSingleFolder: (folder: IndexedFolder) => void;
  onRemoveFolder: (folder: IndexedFolder) => void;
  onSignOut: () => void;
  onOpenLightbox: (photo: PhotoMetadata, filteredList: PhotoMetadata[]) => void;
  onBulkAddTag: (photoIds: string[], tag: string) => void;
  aiProgress: AiAnalysisProgress;
  aiSearching: boolean;
  aiError: string | null;
  aiResult: AiAgentSearchResult | null;
  recentAiQueries: string[];
  onAnalyzePhotos: (targetPhotos: PhotoMetadata[]) => void;
  onStopAnalyze: () => void;
  onAiSearch: (
    query: string,
    candidatePhotos: PhotoMetadata[],
    options?: { forceRefresh?: boolean }
  ) => void;
  onClearAiResult: () => void;
}

const DEFAULT_FILTERS: SearchFilters = {
  query: '',
  dateFrom: '',
  dateTo: '',
  orientation: 'all',
  tag: '',
  cameraModel: '',
  hasGpsOnly: false,
  rootFolderId: '',
  sortBy: 'taken_desc',
};

const PAGE_SIZE = 60;

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function formatOrientationLabel(orientation: PhotoOrientation): string {
  if (orientation === 'landscape') return 'Mendatar';
  if (orientation === 'portrait') return 'Tegak';
  return 'Persegi';
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  user,
  accessToken,
  folders,
  photos,
  syncProgress,
  authError,
  isAuthBlocked,
  isScopeError,
  isSigningIn,
  onClearAuthError,
  onRequestDriveConsent,
  onSwitchAccount,
  onReconnectDrive,
  onOpenFolderSelector,
  onSyncAllFolders,
  onSyncSingleFolder,
  onRemoveFolder,
  onSignOut,
  onOpenLightbox,
  onBulkAddTag,
  aiProgress,
  aiSearching,
  aiError,
  aiResult,
  recentAiQueries,
  onAnalyzePhotos,
  onStopAnalyze,
  onAiSearch,
  onClearAiResult,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTagInput, setBulkTagInput] = useState('');

  const [folderToRemove, setFolderToRemove] = useState<IndexedFolder | null>(null);
  const [tagDirectorySearch, setTagDirectorySearch] = useState('');
  const [showUncertainSection, setShowUncertainSection] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setActiveTab('library');
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { tagSummaries, cameraModels } = useMemo(() => {
    const tagMap = new Map<string, TagSummary>();
    const cameraSet = new Set<string>();

    for (const photo of photos) {
      for (const st of photo.systemTags) {
        const existing = tagMap.get(st);
        if (existing) {
          existing.count += 1;
          existing.isSystem = true;
        } else {
          tagMap.set(st, { name: st, count: 1, isSystem: true, isCustom: false });
        }
      }
      for (const ct of photo.customTags) {
        const existing = tagMap.get(ct);
        if (existing) {
          existing.count += 1;
          existing.isCustom = true;
        } else {
          tagMap.set(ct, { name: ct, count: 1, isSystem: false, isCustom: true });
        }
      }
      if (photo.cameraModel) {
        cameraSet.add(photo.cameraModel);
      }
    }

    const sortedTags = Array.from(tagMap.values()).sort((a, b) =>
      b.count !== a.count ? b.count - a.count : a.name.localeCompare(b.name)
    );
    const sortedCameras = Array.from(cameraSet).sort((a, b) => a.localeCompare(b));
    return { tagSummaries: sortedTags, cameraModels: sortedCameras };
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    const queryTokens = filters.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const fromMs = filters.dateFrom ? Date.parse(`${filters.dateFrom}T00:00:00`) : null;
    const toMs = filters.dateTo ? Date.parse(`${filters.dateTo}T23:59:59.999`) : null;

    const matched = photos.filter((photo) => {
      if (filters.rootFolderId && photo.rootFolderId !== filters.rootFolderId) {
        return false;
      }
      if (filters.orientation !== 'all' && photo.orientation !== filters.orientation) {
        return false;
      }
      if (filters.cameraModel && photo.cameraModel !== filters.cameraModel) {
        return false;
      }
      if (filters.hasGpsOnly && (photo.gpsLat === null || photo.gpsLng === null)) {
        return false;
      }
      if (filters.tag) {
        const hasTag =
          photo.systemTags.includes(filters.tag) ||
          photo.customTags.includes(filters.tag);
        if (!hasTag) return false;
      }
      if (fromMs !== null || toMs !== null) {
        const takenMs = Date.parse(photo.takenAt);
        if (fromMs !== null && takenMs < fromMs) return false;
        if (toMs !== null && takenMs > toMs) return false;
      }
      if (queryTokens.length > 0) {
        const searchable = [
          photo.fileName,
          photo.folderPath,
          photo.cameraMake || '',
          photo.cameraModel || '',
          photo.aiCaption || '',
          ...(photo.aiKeywords || []),
          ...photo.systemTags,
          ...photo.customTags,
        ]
          .join(' ')
          .toLowerCase();

        for (const token of queryTokens) {
          if (!searchable.includes(token)) return false;
        }
      }
      return true;
    });

    matched.sort((a, b) => {
      switch (filters.sortBy) {
        case 'taken_asc':
          return a.takenAt.localeCompare(b.takenAt);
        case 'modified_desc':
          return b.modifiedTime.localeCompare(a.modifiedTime);
        case 'name_asc':
          return a.fileName.localeCompare(b.fileName);
        case 'taken_desc':
        default:
          return b.takenAt.localeCompare(a.takenAt);
      }
    });

    return matched;
  }, [photos, filters]);

  const aiMatchMap = useMemo(() => {
    const map = new Map<string, AiSearchMatch>();
    if (!aiResult) return map;
    for (const match of aiResult.matches) {
      map.set(match.photoId, match);
    }
    return map;
  }, [aiResult]);

  const uncertainMatchMap = useMemo(() => {
    const map = new Map<string, AiSearchMatch>();
    if (!aiResult?.uncertainMatches) return map;
    for (const match of aiResult.uncertainMatches) {
      map.set(match.photoId, match);
    }
    return map;
  }, [aiResult]);

  const displayedPhotos = useMemo(() => {
    if (!aiResult) return filteredPhotos;
    const byId = new Map(filteredPhotos.map((p) => [p.id, p]));
    const ordered: PhotoMetadata[] = [];
    for (const match of aiResult.matches) {
      const found = byId.get(match.photoId);
      if (found) ordered.push(found);
    }
    return ordered;
  }, [filteredPhotos, aiResult]);

  const uncertainPhotos = useMemo(() => {
    if (!aiResult?.uncertainMatches?.length) return [];
    const byId = new Map(filteredPhotos.map((p) => [p.id, p]));
    const ordered: PhotoMetadata[] = [];
    for (const match of aiResult.uncertainMatches) {
      const found = byId.get(match.photoId);
      if (found) ordered.push(found);
    }
    return ordered;
  }, [filteredPhotos, aiResult]);

  const analyzedInScopeCount = useMemo(
    () => filteredPhotos.filter((p) => Boolean(p.aiAnalyzedAt && p.aiCaption)).length,
    [filteredPhotos]
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filters, aiResult]);

  useEffect(() => {
    setShowUncertainSection(false);
  }, [aiResult]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) =>
            prev < displayedPhotos.length ? prev + PAGE_SIZE : prev
          );
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [displayedPhotos.length]);

  const visiblePhotos = displayedPhotos.slice(0, visibleCount);

  const hasActiveFilters =
    filters.query !== '' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.orientation !== 'all' ||
    filters.tag !== '' ||
    filters.cameraModel !== '' ||
    filters.hasGpsOnly ||
    filters.rootFolderId !== '';

  const resetFilters = () => setFilters(DEFAULT_FILTERS);

  const togglePhotoSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkTagApply = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = bulkTagInput.trim();
    if (!cleaned || selectedIds.size === 0) return;
    onBulkAddTag(Array.from(selectedIds), cleaned);
    setBulkTagInput('');
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const filteredTagDirectory = useMemo(() => {
    const q = tagDirectorySearch.trim().toLowerCase();
    if (!q) return tagSummaries;
    return tagSummaries.filter((t) => t.name.toLowerCase().includes(q));
  }, [tagSummaries, tagDirectorySearch]);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 w-full bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group"
          >
            <img
              src="/assets/aistudio/lrt_sumsel_5f396d11.png"
              alt="Logo LRT Sumsel"
              className="h-6 w-auto object-contain shrink-0"
            />
            <span className="h-4 w-px bg-slate-200 shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 group-hover:text-blue-700 transition-colors">
              DriveSnap
            </span>
          </button>

          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'library'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Galeri
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('folders')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'folders'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Folder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tags')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'tags'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Label
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="py-1 border-b-2 border-transparent text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Keluar
            </button>
          </nav>

          <div className="shrink-0">
            {folders.length > 0 ? (
              <button
                type="button"
                onClick={accessToken ? onSyncAllFolders : onReconnectDrive}
                disabled={syncProgress.isSyncing || (!accessToken && isSigningIn)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-4 h-4 ${syncProgress.isSyncing ? 'animate-spin' : ''}`}
                />
                <span>
                  {syncProgress.isSyncing
                    ? 'Memperbarui...'
                    : accessToken
                      ? 'Perbarui Data'
                      : isSigningIn
                        ? 'Menghubungkan...'
                        : 'Hubungkan Ulang'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={accessToken ? onOpenFolderSelector : onReconnectDrive}
                disabled={!accessToken && isSigningIn}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4" />
                <span>
                  {accessToken
                    ? 'Pilih Folder Drive'
                    : isSigningIn
                      ? 'Menghubungkan...'
                      : 'Hubungkan Ulang'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Auth Error / Multi-Account Guidance Banner */}
      {authError && (
        <div className="bg-white border-b border-amber-200">
          <div className="max-w-[1440px] mx-auto px-6 py-4">
            <AuthAccessHelpBox
              message={authError}
              isBlockedError={isAuthBlocked}
              isScopeError={isScopeError}
              disabled={isSigningIn}
              onRetryWithConsent={onRequestDriveConsent}
              onDismiss={onClearAuthError}
            />
          </div>
        </div>
      )}

      {/* Re-auth Prompt Banner */}
      {!accessToken && !authError && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-[1440px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Daftar foto yang tersimpan sudah siap dicari. Hubungkan ulang Google Drive agar
                bisa memperbarui foto baru atau mengunduh foto resolusi penuh.
              </span>
            </div>
            <GoogleSignInButton
              onClick={onReconnectDrive}
              disabled={isSigningIn}
              label={isSigningIn ? 'Menghubungkan...' : 'Hubungkan Ulang Drive'}
              className="!h-9 !text-xs !px-3.5"
            />
          </div>
        </div>
      )}

      {/* Live Sync Progress / Error Strip */}
      {(syncProgress.isSyncing || syncProgress.error) && (
        <div
          className={`border-b ${
            syncProgress.error
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-blue-50 border-blue-200 text-blue-950'
          }`}
        >
          <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex items-center justify-between gap-4 text-xs">
            {syncProgress.error ? (
              <span className="font-medium">{syncProgress.error}</span>
            ) : (
              <div className="flex items-center gap-3 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                <span className="font-medium truncate">
                  Memindai: {syncProgress.currentFolder || 'Memulai...'}
                </span>
                <span className="text-blue-700 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {syncProgress.foldersScanned} folder · {syncProgress.photosIndexed} foto
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto">
        {activeTab === 'library' && (
          <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]">
            {/* Left Sidebar */}
            <aside
              className={`${
                showMobileFilters ? 'block' : 'hidden'
              } lg:block w-full lg:w-[270px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-6 space-y-7`}
            >
              {/* Signed-In Profile */}
              <div className="flex items-center gap-3 pb-5 border-b border-slate-100">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Pengguna Google'}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 shrink-0">
                    {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {user.displayName || 'Pengguna Drive'}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={onSwitchAccount}
                    className="mt-1 text-xs font-medium text-blue-600 hover:underline disabled:opacity-50"
                  >
                    {isSigningIn ? 'Menghubungkan akun...' : 'Ganti akun Google'}
                  </button>
                </div>
              </div>

              {/* Indexed Folders Scope */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-semibold text-slate-900">Folder Terdaftar</h2>
                  <button
                    type="button"
                    onClick={accessToken ? onOpenFolderSelector : onReconnectDrive}
                    className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
                  >
                    + Tambah
                  </button>
                </div>

                {folders.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada folder yang dipilih.</p>
                ) : (
                  <ul className="space-y-1">
                    <li>
                      <button
                        type="button"
                        onClick={() => setFilters((f) => ({ ...f, rootFolderId: '' }))}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                          filters.rootFolderId === ''
                            ? 'bg-slate-900 text-white font-medium'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">Semua Folder Terdaftar</span>
                        <span className="font-mono tabular-nums opacity-80 ml-2">
                          {photos.length}
                        </span>
                      </button>
                    </li>
                    {folders.map((folder) => {
                      const active = filters.rootFolderId === folder.driveFolderId;
                      return (
                        <li key={folder.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setFilters((f) => ({
                                ...f,
                                rootFolderId: active ? '' : folder.driveFolderId,
                              }))
                            }
                            className={`flex-1 min-w-0 flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                              active
                                ? 'bg-slate-900 text-white font-medium'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Folder className="w-3.5 h-3.5 shrink-0 opacity-70" />
                              <span className="truncate" title={folder.folderName}>
                                {folder.folderName}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums opacity-80 ml-2 shrink-0">
                              {folder.photoCount}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFolderToRemove(folder)}
                            title={`Hapus folder ${folder.folderName}`}
                            aria-label={`Hapus folder ${folder.folderName}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Event & Custom Tags */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-semibold text-slate-900">
                    Label Acara &amp; Foto
                  </h2>
                  {filters.tag && (
                    <button
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, tag: '' }))}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Hapus
                    </button>
                  )}
                </div>

                {tagSummaries.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Label akan dibuat otomatis dari nama folder saat pencatatan.
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-64 overflow-y-auto pr-1">
                    {tagSummaries.slice(0, 24).map((t) => {
                      const active = filters.tag === t.name;
                      return (
                        <li key={t.name}>
                          <button
                            type="button"
                            onClick={() =>
                              setFilters((f) => ({
                                ...f,
                                tag: active ? '' : t.name,
                              }))
                            }
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                              active
                                ? 'bg-blue-600 text-white font-medium'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span className="truncate">{t.name}</span>
                            <span className="font-mono tabular-nums opacity-75 ml-2">
                              {t.count}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            {/* Right Main Gallery Area */}
            <main className="flex-1 p-6 space-y-5 min-w-0">
              {/* Filter Bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={filters.query}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, query: e.target.value }))
                      }
                      placeholder="Cari nama file, nama acara, label, atau kamera... (tekan /)"
                      className="w-full pl-10 pr-9 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-600 transition-colors"
                    />
                    {filters.query && (
                      <button
                        type="button"
                        onClick={() => setFilters((f) => ({ ...f, query: '' }))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        aria-label="Hapus kata kunci"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowMobileFilters((v) => !v)}
                      className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Folder &amp; Label</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectionMode((s) => !s);
                        setSelectedIds(new Set());
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        selectionMode
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>{selectionMode ? 'Selesai Memilih' : 'Pilih Banyak'}</span>
                    </button>
                  </div>
                </div>

                {/* Second Row: Date Range, Orientation, Camera, GPS, Sort */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="text-slate-500">Dari</span>
                    <input
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, dateFrom: e.target.value }))
                      }
                      aria-label="Tanggal mulai"
                      className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-blue-600 tabular-nums"
                    />
                    <span className="text-slate-500">sampai</span>
                    <input
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, dateTo: e.target.value }))
                      }
                      aria-label="Tanggal akhir"
                      className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-blue-600 tabular-nums"
                    />
                  </div>

                  <div
                    className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg"
                    role="group"
                    aria-label="Saring bentuk foto"
                  >
                    {(
                      [
                        { id: 'all', label: 'Semua' },
                        { id: 'landscape', label: 'Mendatar' },
                        { id: 'portrait', label: 'Tegak' },
                        { id: 'square', label: 'Persegi' },
                      ] as Array<{ id: 'all' | PhotoOrientation; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setFilters((f) => ({ ...f, orientation: opt.id }))
                        }
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          filters.orientation === opt.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={filters.cameraModel}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, cameraModel: e.target.value }))
                      }
                      aria-label="Saring berdasarkan kamera"
                      className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600 max-w-[170px]"
                    >
                      <option value="">Semua Kamera</option>
                      {cameraModels.map((cam) => (
                        <option key={cam} value={cam}>
                          {cam}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setFilters((f) => ({ ...f, hasGpsOnly: !f.hasGpsOnly }))
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      filters.hasGpsOnly
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Ada Lokasi GPS</span>
                  </button>

                  <select
                    value={filters.sortBy}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        sortBy: e.target.value as SortOption,
                      }))
                    }
                    aria-label="Urutkan foto"
                    className="ml-auto px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600"
                  >
                    <option value="taken_desc">Foto Terbaru</option>
                    <option value="taken_asc">Foto Terlama</option>
                    <option value="modified_desc">Baru Diubah</option>
                    <option value="name_asc">Nama File A–Z</option>
                  </select>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span className="tabular-nums">
                    {aiResult
                      ? `Menampilkan ${displayedPhotos.length} foto cocok secara visual (dari ${filteredPhotos.length} foto)`
                      : `Menampilkan ${filteredPhotos.length} dari ${photos.length} foto tercatat`}
                    {filters.tag ? ` · Label: ${filters.tag}` : ''}
                  </span>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset filter</span>
                    </button>
                  )}
                </div>
              </div>

              {/* AI Visual Search Agent */}
              <AiPhotoAgentBar
                totalPhotos={filteredPhotos.length}
                analyzedCount={analyzedInScopeCount}
                hasAccessToken={Boolean(accessToken)}
                aiProgress={aiProgress}
                aiSearching={aiSearching}
                aiError={aiError}
                aiResult={aiResult}
                recentQueries={recentAiQueries}
                showUncertain={showUncertainSection}
                onToggleUncertain={() => setShowUncertainSection((prev) => !prev)}
                onAnalyzeUnanalyzed={() => onAnalyzePhotos(filteredPhotos)}
                onStopAnalyze={onStopAnalyze}
                onRunSearch={(q, options) => onAiSearch(q, filteredPhotos, options)}
                onClearResult={onClearAiResult}
                onReconnectDrive={onReconnectDrive}
              />

              {/* Bulk Tagging Toolbar */}
              {selectionMode && (
                <form
                  onSubmit={handleBulkTagApply}
                  className="bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold tabular-nums">
                      {selectedIds.size} foto dipilih
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(new Set(visiblePhotos.map((p) => p.id)))
                      }
                      className="text-slate-300 hover:text-white underline"
                    >
                      Pilih semua di layar ({visiblePhotos.length})
                    </button>
                    {selectedIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="text-slate-300 hover:text-white underline"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bulkTagInput}
                      onChange={(e) => setBulkTagInput(e.target.value)}
                      placeholder="Tulis nama label (mis. RilisBerita)..."
                      className="px-3 py-1.5 text-xs bg-slate-800 border border-slate-700 text-white placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={selectedIds.size === 0 || !bulkTagInput.trim()}
                      className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-500 disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      Pasang Label
                    </button>
                  </div>
                </form>
              )}

              {/* Empty States vs Visual Grid */}
              {folders.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto mt-8">
                  <FolderPlus className="w-10 h-10 text-blue-600 mx-auto mb-3 stroke-[1.5]" />
                  <h2 className="text-lg font-semibold text-slate-900">
                    Hubungkan folder dokumentasi pertama Anda
                  </h2>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Pilih satu atau beberapa folder dari Google Drive. DriveSnap akan mencatat
                    seluruh foto acara, tanggal pemotretan, dan informasi kamera tanpa memindahkan
                    file asli.
                  </p>
                  <button
                    type="button"
                    onClick={accessToken ? onOpenFolderSelector : onReconnectDrive}
                    className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    <FolderPlus className="w-4 h-4" />
                    <span>
                      {accessToken
                        ? 'Pilih Folder Google Drive'
                        : 'Hubungkan Ulang Google Drive'}
                    </span>
                  </button>
                </div>
              ) : displayedPhotos.length === 0 && !(showUncertainSection && uncertainPhotos.length > 0) ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
                  <Search className="w-8 h-8 text-slate-300 mx-auto mb-1" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Tidak ada foto yang cocok
                  </h2>
                  <p className="text-sm text-slate-500 mt-1">
                    {aiResult
                      ? 'Tidak ada foto yang lolos seluruh syarat wajib pencarian ini.'
                      : 'Coba ubah kata kunci, rentang tanggal, bentuk foto, atau label pencarian Anda.'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {aiResult && uncertainPhotos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowUncertainSection(true)}
                        className="px-4 py-2 text-xs font-medium bg-amber-100 text-amber-900 rounded-lg hover:bg-amber-200 transition-colors"
                      >
                        Lihat {uncertainPhotos.length} Foto Mungkin Cocok
                      </button>
                    )}
                    {aiResult && (
                      <button
                        type="button"
                        onClick={onClearAiResult}
                        className="px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        Tampilkan Semua Foto
                      </button>
                    )}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
                      >
                        Reset Semua Filter
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {displayedPhotos.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                      {visiblePhotos.map((photo) => {
                        const isSelected = selectedIds.has(photo.id);
                        const aiMatch = aiMatchMap.get(photo.id);
                        const reasonText =
                          aiMatch?.alasanSingkat || aiMatch?.visualReason;
                        return (
                          <article
                            key={photo.id}
                            className={`group bg-white border rounded-xl overflow-hidden transition-all duration-150 ${
                              isSelected
                                ? 'border-blue-600 ring-2 ring-blue-600/30'
                                : aiMatch
                                  ? 'border-blue-300 hover:border-blue-400'
                                  : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (selectionMode) {
                                  togglePhotoSelection(photo.id);
                                } else {
                                  onOpenLightbox(photo, displayedPhotos);
                                }
                              }}
                              className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            >
                              <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                                <DriveImage
                                  driveFileId={photo.driveFileId}
                                  thumbnailUrl={photo.thumbnailUrl}
                                  alt={photo.fileName}
                                  accessToken={accessToken}
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                />

                                {selectionMode && (
                                  <div
                                    className={`absolute top-2.5 left-2.5 w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                                      isSelected
                                        ? 'bg-blue-600 border-blue-600 text-white'
                                        : 'bg-white/90 border-slate-300'
                                    }`}
                                  >
                                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                                  </div>
                                )}

                                {aiMatch && typeof aiMatch.skor === 'number' && (
                                  <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-slate-900/80 text-white text-[10px] font-semibold tabular-nums">
                                    Skor {aiMatch.skor}/100
                                  </div>
                                )}
                              </div>

                              <div className="p-3 space-y-1.5">
                                <p
                                  className="text-xs font-medium text-slate-900 truncate"
                                  title={photo.fileName}
                                >
                                  {photo.fileName}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                  {formatShortDate(photo.takenAt)} ·{' '}
                                  {formatOrientationLabel(photo.orientation)}
                                  {photo.cameraModel ? ` · ${photo.cameraModel}` : ''}
                                </p>
                                {aiMatch ? (
                                  <div className="space-y-1 pt-0.5">
                                    {reasonText && (
                                      <p
                                        className="text-[11px] text-blue-800 bg-blue-50/90 rounded-md px-2 py-1 line-clamp-2 flex items-start gap-1"
                                        title={reasonText}
                                      >
                                        <Sparkles className="w-3 h-3 shrink-0 mt-0.5 text-blue-600" />
                                        <span>{reasonText}</span>
                                      </p>
                                    )}
                                    {aiMatch.deskripsiFoto && (
                                      <p
                                        className="text-[11px] text-slate-600 line-clamp-2 leading-snug"
                                        title={aiMatch.deskripsiFoto}
                                      >
                                        {aiMatch.deskripsiFoto}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  (photo.customTags.length > 0 || photo.systemTags.length > 0) && (
                                    <p className="text-[11px] text-slate-400 truncate">
                                      {[...photo.customTags, ...photo.systemTags]
                                        .slice(0, 3)
                                        .join(' · ')}
                                    </p>
                                  )
                                )}
                              </div>
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {visibleCount < displayedPhotos.length && (
                    <div ref={loadMoreSentinelRef} className="py-8 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                        className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors tabular-nums"
                      >
                        Muat foto lainnya (sisa {displayedPhotos.length - visibleCount})
                      </button>
                    </div>
                  )}

                  {showUncertainSection && uncertainPhotos.length > 0 && (
                    <section className="pt-4 border-t border-slate-200 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-amber-900">
                            Mungkin Cocok ({uncertainPhotos.length})
                          </h3>
                          <p className="text-xs text-slate-500">
                            Foto di bawah memenuhi sebagian syarat, namun ada syarat wajib yang kurang jelas.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowUncertainSection(false)}
                          className="text-xs text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Tutup
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                        {uncertainPhotos.map((photo) => {
                          const matchInfo = uncertainMatchMap.get(photo.id);
                          const reasonText =
                            matchInfo?.alasanSingkat || matchInfo?.visualReason;
                          return (
                            <article
                              key={photo.id}
                              className="group bg-white border border-amber-200 hover:border-amber-300 rounded-xl overflow-hidden transition-all duration-150"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenLightbox(photo, uncertainPhotos)}
                                className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                              >
                                <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                                  <DriveImage
                                    driveFileId={photo.driveFileId}
                                    thumbnailUrl={photo.thumbnailUrl}
                                    alt={photo.fileName}
                                    accessToken={accessToken}
                                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                  />
                                  {matchInfo && typeof matchInfo.skor === 'number' && (
                                    <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-amber-900/85 text-white text-[10px] font-semibold tabular-nums">
                                      Skor {matchInfo.skor}/100
                                    </div>
                                  )}
                                </div>

                                <div className="p-3 space-y-1.5">
                                  <p
                                    className="text-xs font-medium text-slate-900 truncate"
                                    title={photo.fileName}
                                  >
                                    {photo.fileName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                    {formatShortDate(photo.takenAt)} ·{' '}
                                    {formatOrientationLabel(photo.orientation)}
                                  </p>
                                  {reasonText && (
                                    <p
                                      className="text-[11px] text-amber-900 bg-amber-50 rounded-md px-2 py-1 line-clamp-2"
                                      title={reasonText}
                                    >
                                      {reasonText}
                                    </p>
                                  )}
                                  {matchInfo?.deskripsiFoto && (
                                    <p
                                      className="text-[11px] text-slate-600 line-clamp-2 leading-snug"
                                      title={matchInfo.deskripsiFoto}
                                    >
                                      {matchInfo.deskripsiFoto}
                                    </p>
                                  )}
                                </div>
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}
            </main>
          </div>
        )}

        {/* Folders View */}
        {activeTab === 'folders' && (
          <main className="p-6 max-w-5xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Daftar Folder Google Drive
                </h1>
                <p className="text-sm text-slate-500 mt-1">
                  Kelola folder utama yang dicatat oleh DriveSnap. Menghapus catatan folder di
                  sini tidak menghapus file asli di Google Drive.
                </p>
              </div>
              <button
                type="button"
                onClick={accessToken ? onOpenFolderSelector : onReconnectDrive}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Tambah Folder Drive</span>
              </button>
            </div>

            {folders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                <Folder className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-800">
                  Belum ada folder yang dicatat
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Pilih folder dari Google Drive untuk mulai menyusun galeri foto Anda.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Nama Folder</th>
                        <th className="py-3 px-4">Lokasi Folder</th>
                        <th className="py-3 px-4 text-right">Jumlah Foto</th>
                        <th className="py-3 px-4">Terakhir Diperbarui</th>
                        <th className="py-3 px-4 text-right">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {folders.map((folder) => (
                        <tr key={folder.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <button
                              type="button"
                              onClick={() => {
                                setFilters((f) => ({
                                  ...f,
                                  rootFolderId: folder.driveFolderId,
                                }));
                                setActiveTab('library');
                              }}
                              className="hover:text-blue-600 hover:underline text-left"
                            >
                              {folder.folderName}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 max-w-xs truncate">
                            {folder.folderPath}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                            {folder.photoCount}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {formatShortDate(folder.lastSyncedAt)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  accessToken
                                    ? onSyncSingleFolder(folder)
                                    : onReconnectDrive()
                                }
                                disabled={syncProgress.isSyncing}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Perbarui</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setFolderToRemove(folder)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </main>
        )}

        {/* Tags View */}
        {activeTab === 'tags' && (
          <main className="p-6 max-w-5xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Daftar Label Foto
                </h1>
                <p className="text-sm text-slate-500 mt-1">
                  Telusuri label acara otomatis dari folder dan label tambahan Anda. Klik label
                  mana saja untuk langsung melihat daftar fotonya.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tagDirectorySearch}
                  onChange={(e) => setTagDirectorySearch(e.target.value)}
                  placeholder="Cari label..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            {filteredTagDirectory.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                <Tag className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm text-slate-600">Belum ada label tersedia.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {filteredTagDirectory.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => {
                      setFilters((f) => ({ ...f, tag: t.name }));
                      setActiveTab('library');
                    }}
                    className="flex items-center justify-between p-4 bg-white border border-slate-200 hover:border-blue-600 rounded-xl text-left transition-colors group"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-blue-600 truncate">
                        {t.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t.isCustom && t.isSystem
                          ? 'Label folder & tambahan'
                          : t.isCustom
                            ? 'Label tambahan'
                            : 'Label otomatis folder'}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-medium text-slate-600 ml-3">
                      {t.count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </main>
        )}
      </div>

      {/* Confirm Folder Index Removal Modal */}
      {folderToRemove && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Hapus &ldquo;{folderToRemove.folderName}&rdquo; dari daftar DriveSnap?
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tindakan ini hanya menghapus {folderToRemove.photoCount} catatan foto di peramban
              ini. File foto asli Anda di Google Drive tetap aman dan tidak tersentuh.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setFolderToRemove(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (filters.rootFolderId === folderToRemove.driveFolderId) {
                    setFilters((f) => ({ ...f, rootFolderId: '' }));
                  }
                  onRemoveFolder(folderToRemove);
                  setFolderToRemove(null);
                }}
                className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
              >
                Hapus Catatan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
