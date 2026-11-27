import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  getAccessToken,
  getCurrentUser,
  googleSignIn,
  initAuth,
  logout,
} from './lib/auth';
import {
  getFoldersForUser,
  getPhotosForUser,
  getRecentAiQueriesForUser,
  removeIndexedFolderAndPhotos,
  saveIndexedFolder,
  updatePhotosBatch,
  upsertPhotosAndPruneFolder,
} from './lib/db';
import { DriveAuthError, DriveScopeError, syncFolderTree } from './lib/driveApi';
import {
  AiAnalysisProgress,
  analyzePhotosBatch,
  runVisualAgentSearch,
} from './lib/aiSearch';
import {
  AiAgentSearchResult,
  IndexedFolder,
  PhotoMetadata,
  SyncProgress,
} from './types/drivesnap';
import { LandingView } from './components/LandingView';
import { WorkspaceView } from './components/WorkspaceView';
import { FolderSelectorModal } from './components/FolderSelectorModal';
import { PhotoLightboxModal } from './components/PhotoLightboxModal';
import { LegalPageView } from './components/LegalPageView';

const INITIAL_SYNC_STATE: SyncProgress = {
  isSyncing: false,
  currentFolder: '',
  foldersScanned: 0,
  photosIndexed: 0,
  photosUpdated: 0,
  photosRemoved: 0,
  error: null,
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthBlocked, setIsAuthBlocked] = useState(false);
  const [isScopeError, setIsScopeError] = useState(false);

  const [folders, setFolders] = useState<IndexedFolder[]>([]);
  const [photos, setPhotos] = useState<PhotoMetadata[]>([]);
  const [syncProgress, setSyncProgress] = useState<SyncProgress>(INITIAL_SYNC_STATE);

  const [aiProgress, setAiProgress] = useState<AiAnalysisProgress>({
    isAnalyzing: false,
    processed: 0,
    total: 0,
    error: null,
  });
  const [aiSearching, setAiSearching] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiAgentSearchResult | null>(null);
  const [recentAiQueries, setRecentAiQueries] = useState<string[]>([]);
  const analyzeAbortRef = useRef<AbortController | null>(null);

  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    photoId: string;
    list: PhotoMetadata[];
  } | null>(null);

  const loadUserIndex = useCallback(async (uid: string) => {
    const [storedFolders, storedPhotos, recentQueries] = await Promise.all([
      getFoldersForUser(uid),
      getPhotosForUser(uid),
      getRecentAiQueriesForUser(uid, 5),
    ]);
    setFolders(storedFolders);
    setPhotos(storedPhotos);
    setRecentAiQueries(recentQueries);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setAuthReady(true);
        loadUserIndex(signedInUser.uid);
      },
      (existingFirebaseUser) => {
        setUser(existingFirebaseUser);
        setAccessToken(null);
        setAuthReady(true);
        if (existingFirebaseUser) {
          loadUserIndex(existingFirebaseUser.uid);
        } else {
          setFolders([]);
          setPhotos([]);
        }
      }
    );
    return () => unsubscribe();
  }, [loadUserIndex]);

  const handleSignIn = async (options?: { forceConsent?: boolean }) => {
    setIsSigningIn(true);
    setAuthError(null);
    setIsAuthBlocked(false);
    setIsScopeError(false);
    try {
      const result = await googleSignIn(options);
      if (result) {
        setUser(result.user);
        setAccessToken(result.accessToken);
        setSyncProgress((prev) => ({ ...prev, error: null }));
        await loadUserIndex(result.user.uid);
      }
    } catch (err: unknown) {
      if (err instanceof DriveScopeError) {
        const signedInUser = getCurrentUser();
        if (signedInUser) {
          setUser(signedInUser);
          setAccessToken(null);
          await loadUserIndex(signedInUser.uid);
        }
        setIsScopeError(true);
        setAuthError(err.message);
      } else {
        const raw = err instanceof Error ? err.message : '';
        const isAccessDenied =
          raw.includes('access_denied') || raw.includes('403');
        const isPopupClosed =
          raw.includes('popup-closed-by-user') ||
          raw.includes('cancelled-popup-request');
        const isPopupBlocked = raw.includes('popup-blocked');
        const isUnauthorizedDomain = raw.includes('unauthorized-domain');

        setIsAuthBlocked(isAccessDenied);
        if (isPopupClosed) {
          setAuthError(null);
        } else {
          const msg = isAccessDenied
            ? 'Akses ditolak oleh Google (Error 403) karena status aplikasi di Google Cloud masih Testing dan akun ini belum terdaftar sebagai Test User.'
            : isPopupBlocked
              ? 'Peramban memblokir jendela popup Google. Izinkan popup untuk situs ini lalu coba lagi.'
              : isUnauthorizedDomain
                ? 'Domain aplikasi ini belum ditambahkan ke Authorized Domains pada Firebase Authentication.'
                : raw || 'Gagal masuk dengan akun Google. Silakan coba lagi.';
          setAuthError(msg);
        }
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRequestDriveConsent = () => {
    void handleSignIn({ forceConsent: true });
  };

  const handleClearAuthError = () => {
    setAuthError(null);
    setIsAuthBlocked(false);
    setIsScopeError(false);
  };

  const handleSignOut = async () => {
    analyzeAbortRef.current?.abort();
    await logout();
    setUser(null);
    setAccessToken(null);
    setFolders([]);
    setPhotos([]);
    setLightboxState(null);
    setAuthError(null);
    setIsAuthBlocked(false);
    setIsScopeError(false);
    setAiResult(null);
    setAiError(null);
    setRecentAiQueries([]);
  };

  const handleAuthExpired = useCallback(() => {
    setAccessToken(null);
    setSyncProgress((prev) => ({
      ...prev,
      isSyncing: false,
      error: 'Izin akses Google Drive sudah berakhir. Silakan klik Hubungkan Ulang.',
    }));
  }, []);

  const syncRoots = useCallback(
    async (roots: Array<{ id: string; name: string; path: string }>) => {
      const currentUser = user;
      const token = accessToken || (await getAccessToken());
      if (!currentUser || !token) {
        handleAuthExpired();
        return;
      }

      setSyncProgress({
        isSyncing: true,
        currentFolder: roots[0]?.name || '',
        foldersScanned: 0,
        photosIndexed: 0,
        photosUpdated: 0,
        photosRemoved: 0,
        error: null,
      });

      try {
        const existingPhotos = await getPhotosForUser(currentUser.uid);
        const existingMap = new Map(existingPhotos.map((p) => [p.id, p]));

        for (const root of roots) {
          const { syncedPhotos, removedIds } = await syncFolderTree(
            token,
            currentUser.uid,
            root,
            existingMap,
            (partial) => {
              setSyncProgress((prev) => ({ ...prev, ...partial }));
            }
          );

          await upsertPhotosAndPruneFolder(
            currentUser.uid,
            root.id,
            syncedPhotos,
            removedIds
          );

          const folderRecord: IndexedFolder = {
            id: `${currentUser.uid}:${root.id}`,
            userId: currentUser.uid,
            driveFolderId: root.id,
            folderName: root.name,
            folderPath: root.path,
            lastSyncedAt: new Date().toISOString(),
            photoCount: syncedPhotos.length,
          };
          await saveIndexedFolder(folderRecord);
        }

        await loadUserIndex(currentUser.uid);
        setSyncProgress(INITIAL_SYNC_STATE);
      } catch (err: unknown) {
        if (err instanceof DriveScopeError) {
          setAccessToken(null);
          setIsScopeError(true);
          setIsAuthBlocked(false);
          setAuthError(err.message);
          setSyncProgress((prev) => ({ ...prev, isSyncing: false, error: null }));
        } else if (err instanceof DriveAuthError) {
          handleAuthExpired();
        } else {
          setSyncProgress((prev) => ({
            ...prev,
            isSyncing: false,
            error:
              err instanceof Error
                ? err.message
                : 'Gagal memperbarui data folder Google Drive.',
          }));
        }
      }
    },
    [user, accessToken, handleAuthExpired, loadUserIndex]
  );

  const handleRemoveFolder = async (folder: IndexedFolder) => {
    if (!user) return;
    const removedPhotoIds = new Set(
      photos
        .filter((p) => p.rootFolderId === folder.driveFolderId)
        .map((p) => p.id)
    );
    await removeIndexedFolderAndPhotos(user.uid, folder.driveFolderId);
    if (lightboxState && removedPhotoIds.has(lightboxState.photoId)) {
      setLightboxState(null);
    }
    setAiResult((prev) => {
      if (!prev) return null;
      const remainingMatches = prev.matches.filter(
        (m) => !removedPhotoIds.has(m.photoId)
      );
      const remainingUncertain = (prev.uncertainMatches || []).filter(
        (m) => !removedPhotoIds.has(m.photoId)
      );
      return remainingMatches.length === 0 && remainingUncertain.length === 0
        ? null
        : {
            ...prev,
            matches: remainingMatches,
            uncertainMatches: remainingUncertain,
          };
    });
    await loadUserIndex(user.uid);
  };

  const handleAddTagToPhotos = async (photoIds: string[], tag: string) => {
    const cleanTag = tag.trim();
    if (!cleanTag) return;

    const idSet = new Set(photoIds);
    const updatedRecords: PhotoMetadata[] = [];

    setPhotos((prev) =>
      prev.map((photo) => {
        if (!idSet.has(photo.id)) return photo;
        if (photo.customTags.includes(cleanTag)) return photo;
        const nextPhoto: PhotoMetadata = {
          ...photo,
          customTags: [...photo.customTags, cleanTag],
        };
        updatedRecords.push(nextPhoto);
        return nextPhoto;
      })
    );

    if (updatedRecords.length > 0) {
      await updatePhotosBatch(updatedRecords);
    }
  };

  const handleRemoveTagFromPhoto = async (photoId: string, tag: string) => {
    let updatedPhoto: PhotoMetadata | null = null;
    setPhotos((prev) =>
      prev.map((photo) => {
        if (photo.id !== photoId) return photo;
        const nextPhoto: PhotoMetadata = {
          ...photo,
          customTags: photo.customTags.filter((t) => t !== tag),
        };
        updatedPhoto = nextPhoto;
        return nextPhoto;
      })
    );
    if (updatedPhoto) {
      await updatePhotosBatch([updatedPhoto]);
    }
  };

  const runPhotoAnalysis = useCallback(
    async (
      targetPhotos: PhotoMetadata[]
    ): Promise<{ photos: PhotoMetadata[]; error: string | null }> => {
      const token = accessToken || (await getAccessToken());
      const unanalyzed = targetPhotos.filter((p) => !p.aiAnalyzedAt || !p.aiCaption);
      if (unanalyzed.length === 0) return { photos: targetPhotos, error: null };

      if (!token) {
        const msg =
          'Hubungkan ulang Google Drive terlebih dahulu agar AI dapat membaca isi foto.';
        setAiError(msg);
        return { photos: targetPhotos, error: msg };
      }

      analyzeAbortRef.current?.abort();
      const controller = new AbortController();
      analyzeAbortRef.current = controller;

      setAiError(null);
      setAiProgress({
        isAnalyzing: true,
        processed: 0,
        total: unanalyzed.length,
        error: null,
      });

      const updatedMap = new Map<string, PhotoMetadata>();
      try {
        await analyzePhotosBatch(
          token,
          unanalyzed,
          (processed, total) => {
            setAiProgress((prev) => ({ ...prev, processed, total }));
          },
          async (updatedBatch) => {
            await updatePhotosBatch(updatedBatch);
            const batchMap = new Map(updatedBatch.map((p) => [p.id, p]));
            for (const p of updatedBatch) updatedMap.set(p.id, p);
            setPhotos((prev) => prev.map((p) => batchMap.get(p.id) || p));
          },
          controller.signal
        );
        setAiProgress({
          isAnalyzing: false,
          processed: updatedMap.size,
          total: unanalyzed.length,
          error: null,
        });
        return {
          photos: targetPhotos.map((p) => updatedMap.get(p.id) || p),
          error: null,
        };
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          setAiProgress((prev) => ({ ...prev, isAnalyzing: false }));
          return {
            photos: targetPhotos.map((p) => updatedMap.get(p.id) || p),
            error: null,
          };
        }
        if (err instanceof DriveScopeError) {
          setAccessToken(null);
          setIsScopeError(true);
          setIsAuthBlocked(false);
          setAuthError(err.message);
          setAiProgress((prev) => ({ ...prev, isAnalyzing: false, error: null }));
          return {
            photos: targetPhotos.map((p) => updatedMap.get(p.id) || p),
            error: err.message,
          };
        }
        if (err instanceof DriveAuthError) {
          handleAuthExpired();
          setAiProgress((prev) => ({ ...prev, isAnalyzing: false, error: null }));
          return {
            photos: targetPhotos.map((p) => updatedMap.get(p.id) || p),
            error: err.message,
          };
        }
        const msg =
          err instanceof Error ? err.message : 'Gagal menganalisa isi visual foto.';
        setAiProgress((prev) => ({
          ...prev,
          isAnalyzing: false,
          error: msg,
        }));
        return {
          photos: targetPhotos.map((p) => updatedMap.get(p.id) || p),
          error: msg,
        };
      } finally {
        if (analyzeAbortRef.current === controller) {
          analyzeAbortRef.current = null;
        }
      }
    },
    [accessToken, handleAuthExpired]
  );

  const handleStopAnalyze = useCallback(() => {
    analyzeAbortRef.current?.abort();
    setAiProgress((prev) => ({ ...prev, isAnalyzing: false }));
  }, []);

  const handleAiSearch = useCallback(
    async (
      query: string,
      candidatePhotos: PhotoMetadata[],
      options?: { forceRefresh?: boolean }
    ) => {
      if (!user) return;
      setAiError(null);
      setAiSearching(true);
      try {
        let workingPhotos = candidatePhotos;
        let analyzedPhotos = workingPhotos.filter(
          (p) => Boolean(p.aiAnalyzedAt && p.aiCaption)
        );

        // Read-once rule: NEVER interrupt searches to scan more photos once at least some
        // photos have already been read. Only run an initial batch if 0 photos are read yet.
        if (analyzedPhotos.length === 0 && workingPhotos.length > 0) {
          const tokenAvailable = accessToken || (await getAccessToken());
          if (tokenAvailable) {
            const analysisOutcome = await runPhotoAnalysis(workingPhotos.slice(0, 40));
            const updatedMap = new Map(analysisOutcome.photos.map((p) => [p.id, p]));
            workingPhotos = candidatePhotos.map((p) => updatedMap.get(p.id) || p);
            analyzedPhotos = workingPhotos.filter(
              (p) => Boolean(p.aiAnalyzedAt && p.aiCaption)
            );
            if (analysisOutcome.error && analyzedPhotos.length === 0) {
              setAiError(analysisOutcome.error);
              return;
            }
          }
        }

        if (analyzedPhotos.length === 0) {
          setAiError(
            'Belum ada foto yang dipindai AI. Klik "Hubungkan Drive" lalu klik "Pindai Foto" agar AI dapat melihat isi foto Anda.'
          );
          return;
        }

        const activeToken = accessToken || (await getAccessToken());
        const result = await runVisualAgentSearch(
          user.uid,
          query,
          analyzedPhotos,
          { ...options, accessToken: activeToken }
        );
        setAiResult(result);

        const recent = await getRecentAiQueriesForUser(user.uid, 5);
        setRecentAiQueries(recent);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setAiError(
          err instanceof Error ? err.message : 'Gagal menjalankan pencarian visual AI.'
        );
      } finally {
        setAiSearching(false);
      }
    },
    [user, accessToken, runPhotoAnalysis]
  );

  const alreadyIndexedIds = useMemo(
    () => new Set(folders.map((f) => f.driveFolderId)),
    [folders]
  );

  const activeLightboxPhoto = useMemo(() => {
    if (!lightboxState) return null;
    return photos.find((p) => p.id === lightboxState.photoId) || null;
  }, [lightboxState, photos]);

  const activeLightboxIndex = useMemo(() => {
    if (!lightboxState) return -1;
    return lightboxState.list.findIndex((p) => p.id === lightboxState.photoId);
  }, [lightboxState]);

  const currentPath =
    typeof window !== 'undefined' ? window.location.pathname : '/';
  if (currentPath === '/privacy' || currentPath === '/terms') {
    return (
      <LegalPageView
        type={currentPath === '/privacy' ? 'privacy' : 'terms'}
        onBack={() => {
          window.history.pushState({}, '', '/');
          window.dispatchEvent(new PopStateEvent('popstate'));
          window.location.href = '/';
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center">
        <div className="text-sm text-slate-500">Memuat DriveSnap...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingView
        onSignIn={() => void handleSignIn()}
        isSigningIn={isSigningIn}
        authError={authError}
        isAuthBlocked={isAuthBlocked}
        isScopeError={isScopeError}
        onRetryWithConsent={handleRequestDriveConsent}
        onClearAuthError={handleClearAuthError}
      />
    );
  }

  return (
    <>
      <WorkspaceView
        user={user}
        accessToken={accessToken}
        folders={folders}
        photos={photos}
        syncProgress={syncProgress}
        authError={authError}
        isAuthBlocked={isAuthBlocked}
        isScopeError={isScopeError}
        isSigningIn={isSigningIn}
        onClearAuthError={handleClearAuthError}
        onRequestDriveConsent={handleRequestDriveConsent}
        onSwitchAccount={() => void handleSignIn()}
        onReconnectDrive={handleRequestDriveConsent}
        onOpenFolderSelector={() => setIsFolderModalOpen(true)}
        onSyncAllFolders={() =>
          syncRoots(
            folders.map((f) => ({
              id: f.driveFolderId,
              name: f.folderName,
              path: f.folderPath,
            }))
          )
        }
        onSyncSingleFolder={(folder) =>
          syncRoots([
            {
              id: folder.driveFolderId,
              name: folder.folderName,
              path: folder.folderPath,
            },
          ])
        }
        onRemoveFolder={handleRemoveFolder}
        onSignOut={handleSignOut}
        onOpenLightbox={(photo, list) =>
          setLightboxState({ photoId: photo.id, list })
        }
        onBulkAddTag={handleAddTagToPhotos}
        aiProgress={aiProgress}
        aiSearching={aiSearching}
        aiError={aiError}
        aiResult={aiResult}
        recentAiQueries={recentAiQueries}
        onAnalyzePhotos={(target) => void runPhotoAnalysis(target)}
        onStopAnalyze={handleStopAnalyze}
        onAiSearch={(q, candidates, options) =>
          void handleAiSearch(q, candidates, options)
        }
        onClearAiResult={() => {
          setAiResult(null);
          setAiError(null);
        }}
      />

      <FolderSelectorModal
        isOpen={isFolderModalOpen}
        onClose={() => setIsFolderModalOpen(false)}
        accessToken={accessToken}
        alreadyIndexedIds={alreadyIndexedIds}
        onConfirmSelection={(selected) => syncRoots(selected)}
        onAuthExpired={handleAuthExpired}
        onRequestDriveConsent={handleRequestDriveConsent}
        isSigningIn={isSigningIn}
      />

      <PhotoLightboxModal
        photo={activeLightboxPhoto}
        accessToken={accessToken}
        hasPrev={activeLightboxIndex > 0}
        hasNext={
          activeLightboxIndex >= 0 &&
          activeLightboxIndex < (lightboxState?.list.length ?? 0) - 1
        }
        onPrev={() => {
          if (!lightboxState || activeLightboxIndex <= 0) return;
          const prevPhoto = lightboxState.list[activeLightboxIndex - 1];
          if (prevPhoto) {
            setLightboxState({ ...lightboxState, photoId: prevPhoto.id });
          }
        }}
        onNext={() => {
          if (!lightboxState) return;
          const nextPhoto = lightboxState.list[activeLightboxIndex + 1];
          if (nextPhoto) {
            setLightboxState({ ...lightboxState, photoId: nextPhoto.id });
          }
        }}
        onClose={() => setLightboxState(null)}
        onAddTag={(photoId, tag) => handleAddTagToPhotos([photoId], tag)}
        onRemoveTag={handleRemoveTagFromPhoto}
        onAuthExpired={handleAuthExpired}
      />
    </>
  );
}
