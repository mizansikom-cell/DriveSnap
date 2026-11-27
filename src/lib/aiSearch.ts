import {
  AiAgentSearchResult,
  AiSearchMatch,
  FinalVerificationAnswer,
  PhotoMetadata,
  PhotoQueryEvaluationCacheEntry,
  QueryRequirement,
  RequirementEvaluation,
} from '../types/drivesnap';
import {
  getCachedAiSearch,
  getPhotoEvaluationsForQuery,
  saveCachedAiSearch,
  savePhotoEvaluationsBatch,
} from './db';
import { DriveAuthError, fetchResizedImageBase64 } from './driveApi';
import {
  analyzePhotosLocally,
  decomposeQueryLocally,
  evaluatePhotosThreeStageLocally,
  LocalRequirementSpec,
} from './localVisualAi';

export interface AiAnalysisProgress {
  isAnalyzing: boolean;
  processed: number;
  total: number;
  error: string | null;
}

const ANALYZE_BATCH_SIZE = 6;
const STAGE2_BATCH_SIZE = 5;
const CONCURRENCY = 2;
const MAX_SERVER_CANDIDATES = 45;

// In-memory cache on top of IndexedDB so repeated searches respond synchronously/instantly
const memorySearchCache = new Map<string, AiAgentSearchResult>();

// Remembers if this deployed origin does not expose /api/ai/* (e.g. static hosting)
// so subsequent requests fall back immediately without hitting 404.
let serverAiUnavailable = false;

class BackendAiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendAiUnavailableError';
  }
}

async function parseApiJson<T>(response: Response, fallbackError: string): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  const trimmed = rawText.trim();

  const looksNonJson =
    !contentType.includes('application/json') &&
    (trimmed.startsWith('The page') ||
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.startsWith('<html') ||
      trimmed.startsWith('Cannot POST') ||
      trimmed.startsWith('Cannot GET'));

  if (response.status === 404 || response.status === 405 || looksNonJson) {
    throw new BackendAiUnavailableError(
      'Endpoint AI server tidak tersedia pada hosting statis.'
    );
  }

  let parsed: (T & { error?: string }) | null = null;
  if (trimmed) {
    try {
      parsed = JSON.parse(trimmed) as T & { error?: string };
    } catch {
      if (!response.ok) {
        throw new Error(fallbackError);
      }
      throw new BackendAiUnavailableError(
        'Respons endpoint AI bukan JSON yang valid.'
      );
    }
  }

  if (!response.ok) {
    throw new Error(parsed?.error || fallbackError);
  }

  return (parsed ?? {}) as T;
}

export function normalizeAiQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Computes a deterministic fingerprint over analyzed photos + pipeline version.
 * Ensures stale single-stage caches from earlier builds are invalidated while
 * identical 3-stage searches return instantaneously.
 */
export function computeCatalogSignature(analyzedPhotos: PhotoMetadata[]): string {
  const parts = analyzedPhotos
    .map((p) => `${p.id}@${p.aiAnalyzedAt || ''}`)
    .sort();
  let hash = 2166136261;
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 1) {
      hash ^= part.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `v3:${analyzedPhotos.length}-${(hash >>> 0).toString(36)}`;
}

/**
 * Analyzes ONLY photos that have not been analyzed yet (read-once guarantee).
 * Uses `/api/ai/analyze-batch` when available, and automatically falls back to
 * in-browser CLIP Vision when deployed on static hosting where `/api/*` returns 404.
 */
export async function analyzePhotosBatch(
  token: string,
  photosToAnalyze: PhotoMetadata[],
  onProgress: (processed: number, total: number) => void,
  onBatchComplete: (updated: PhotoMetadata[]) => Promise<void>,
  signal?: AbortSignal
): Promise<PhotoMetadata[]> {
  const pendingPhotos = photosToAnalyze.filter(
    (p) => !p.aiAnalyzedAt || !p.aiCaption
  );
  const total = pendingPhotos.length;
  if (total === 0) return [];

  if (serverAiUnavailable) {
    return analyzePhotosLocally(
      token,
      pendingPhotos,
      onProgress,
      onBatchComplete,
      signal
    );
  }

  const batches: PhotoMetadata[][] = [];
  for (let i = 0; i < pendingPhotos.length; i += ANALYZE_BATCH_SIZE) {
    batches.push(pendingPhotos.slice(i, i + ANALYZE_BATCH_SIZE));
  }

  let nextBatchIdx = 0;
  let processed = 0;
  const allUpdated: PhotoMetadata[] = [];

  const worker = async () => {
    while (true) {
      if (signal?.aborted) return;
      const batchIdx = nextBatchIdx;
      nextBatchIdx += 1;
      if (batchIdx >= batches.length) return;

      const batch = batches[batchIdx];
      const prepared = await Promise.all(
        batch.map(async (photo) => {
          try {
            const base64 = await fetchResizedImageBase64(token, photo.driveFileId, 384);
            return { photo, base64 };
          } catch (err: unknown) {
            if (err instanceof DriveAuthError) throw err;
            return null;
          }
        })
      );

      const validPrepared = prepared.filter(
        (item): item is { photo: PhotoMetadata; base64: string } => item !== null
      );

      if (validPrepared.length > 0 && !signal?.aborted) {
        const response = await fetch('/api/ai/analyze-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: validPrepared.map((item) => ({
              id: item.photo.id,
              mimeType: 'image/jpeg',
              base64: item.base64,
            })),
          }),
          signal,
        });

        const data = await parseApiJson<{
          results?: Array<{ id: string; caption: string; keywords: string[] }>;
        }>(response, 'Gagal menganalisa isi foto menggunakan layanan AI.');

        const resultMap = new Map((data.results || []).map((r) => [r.id, r]));
        const nowIso = new Date().toISOString();
        const updatedBatch: PhotoMetadata[] = [];

        for (const { photo } of validPrepared) {
          const aiResult = resultMap.get(photo.id);
          if (aiResult) {
            updatedBatch.push({
              ...photo,
              aiCaption: aiResult.caption,
              aiKeywords: Array.isArray(aiResult.keywords) ? aiResult.keywords : [],
              aiAnalyzedAt: nowIso,
            });
          }
        }

        if (updatedBatch.length > 0) {
          await onBatchComplete(updatedBatch);
          allUpdated.push(...updatedBatch);
        }
      }

      processed = Math.min(total, processed + batch.length);
      onProgress(processed, total);
    }
  };

  try {
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, batches.length) },
      () => worker()
    );
    await Promise.all(workers);
    return allUpdated;
  } catch (err: unknown) {
    if (err instanceof BackendAiUnavailableError) {
      serverAiUnavailable = true;
      const doneIds = new Set(allUpdated.map((p) => p.id));
      const remaining = pendingPhotos.filter((p) => !doneIds.has(p.id));
      if (remaining.length === 0) return allUpdated;
      const localUpdated = await analyzePhotosLocally(
        token,
        remaining,
        (localDone, localTotal) => {
          onProgress(allUpdated.length + localDone, allUpdated.length + localTotal);
        },
        onBatchComplete,
        signal
      );
      return [...allUpdated, ...localUpdated];
    }
    throw err;
  }
}

function toAiSearchMatch(entry: PhotoQueryEvaluationCacheEntry): AiSearchMatch {
  return {
    photoId: entry.photoId,
    confidence: entry.skor >= 90 ? 'high' : 'medium',
    visualReason: entry.alasanSingkat,
    skor: entry.skor,
    deskripsiFoto: entry.deskripsiFoto,
    alasanSingkat: entry.alasanSingkat,
    penilaian: entry.penilaian,
    verifikasiAkhir: entry.verifikasiAkhir,
  };
}

function selectServerCandidates(
  photos: PhotoMetadata[],
  query: string,
  syarat: QueryRequirement[]
): PhotoMetadata[] {
  if (photos.length <= MAX_SERVER_CANDIDATES) return photos;

  const tokens = Array.from(
    new Set(
      [query, ...syarat.map((s) => s.deskripsi)]
        .join(' ')
        .toLowerCase()
        .split(/\s+/)
        .map((w) => w.replace(/[^\w-]/g, ''))
        .filter((w) => w.length >= 3)
    )
  );

  return [...photos]
    .map((photo) => {
      const text = `${photo.aiCaption || ''} ${(photo.aiKeywords || []).join(' ')}`.toLowerCase();
      let overlap = 0;
      for (const token of tokens) {
        if (text.includes(token)) overlap += 1;
      }
      return { photo, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, MAX_SERVER_CANDIDATES)
    .map((entry) => entry.photo);
}

/**
 * Runs the 3-Stage Visual Verification Pipeline:
 * - Stage 1: Decompose query into mandatory & optional visual requirements
 * - Stage 2: Strictly evaluate every photo per requirement with exact scoring
 * - Stage 3: Final YA/TIDAK check on Stage 2 survivors to eliminate false positives
 * Results are persisted both per-photo/per-query (`ai_eval_cache`) and per-search
 * (`ai_search_cache`) so repeat searches are instantaneous.
 */
export async function runVisualAgentSearch(
  userId: string,
  query: string,
  analyzedPhotos: PhotoMetadata[],
  options?: { forceRefresh?: boolean; accessToken?: string | null }
): Promise<AiAgentSearchResult> {
  const cleanQuery = query.trim();
  const normalizedQuery = normalizeAiQuery(cleanQuery);
  const catalogSignature = computeCatalogSignature(analyzedPhotos);
  const cacheKey = `${userId}::${normalizedQuery}::${catalogSignature}`;
  const validPhotoIds = new Set(analyzedPhotos.map((p) => p.id));

  if (!options?.forceRefresh) {
    const memHit = memorySearchCache.get(cacheKey);
    if (memHit) {
      return {
        ...memHit,
        query: cleanQuery,
        matches: memHit.matches.filter((m) => validPhotoIds.has(m.photoId)),
        uncertainMatches: (memHit.uncertainMatches || []).filter((m) =>
          validPhotoIds.has(m.photoId)
        ),
        fromCache: true,
      };
    }

    const dbHit = await getCachedAiSearch(cacheKey);
    if (dbHit) {
      const cachedResult: AiAgentSearchResult = {
        query: cleanQuery,
        reply: dbHit.reply,
        matches: dbHit.matches.filter((m) => validPhotoIds.has(m.photoId)),
        uncertainMatches: (dbHit.uncertainMatches || []).filter((m) =>
          validPhotoIds.has(m.photoId)
        ),
        syarat: dbHit.syarat,
        fromCache: true,
        cachedAt: dbHit.createdAt,
        aiEngine: dbHit.aiEngine,
      };
      memorySearchCache.set(cacheKey, cachedResult);
      return cachedResult;
    }
  }

  // Load per-photo evaluation cache for this query (reused if new photos are added or folders changed)
  const evalMap = options?.forceRefresh
    ? new Map<string, PhotoQueryEvaluationCacheEntry>()
    : await getPhotoEvaluationsForQuery(userId, normalizedQuery);

  let useServerPipeline = !serverAiUnavailable && Boolean(options?.accessToken);
  let localSpecs: LocalRequirementSpec[] | null = null;
  let syarat: QueryRequirement[] = [];

  // Stage 1: Decompose query once
  if (useServerPipeline) {
    try {
      const stage1Res = await fetch('/api/ai/decompose-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: cleanQuery }),
      });
      const stage1Data = await parseApiJson<{
        syarat?: QueryRequirement[];
      }>(stage1Res, 'Gagal memecah syarat pencarian visual.');

      if (Array.isArray(stage1Data.syarat) && stage1Data.syarat.length > 0) {
        syarat = stage1Data.syarat;
      }
    } catch (err: unknown) {
      if (err instanceof BackendAiUnavailableError) {
        serverAiUnavailable = true;
        useServerPipeline = false;
      } else {
        throw err;
      }
    }
  }

  if (syarat.length === 0) {
    localSpecs = decomposeQueryLocally(cleanQuery);
    syarat = localSpecs.map(({ id, deskripsi, tingkat }) => ({
      id,
      deskripsi,
      tingkat,
    }));
  }

  const unevaluatedPhotos = analyzedPhotos.filter((p) => !evalMap.has(p.id));
  const newlyEvaluatedEntries: PhotoQueryEvaluationCacheEntry[] = [];
  let activeEngine: 'server' | 'browser' = useServerPipeline ? 'server' : 'browser';

  if (unevaluatedPhotos.length > 0) {
    const evaluatedIdsOnServer = new Set<string>();

    if (useServerPipeline && options?.accessToken) {
      try {
        const token = options.accessToken;
        const candidates = selectServerCandidates(unevaluatedPhotos, cleanQuery, syarat);
        const batches: PhotoMetadata[][] = [];
        for (let i = 0; i < candidates.length; i += STAGE2_BATCH_SIZE) {
          batches.push(candidates.slice(i, i + STAGE2_BATCH_SIZE));
        }

        const imageBase64Map = new Map<string, string>();
        interface Stage2ServerItem {
          id: string;
          penilaian: RequirementEvaluation[];
          deskripsi_foto: string;
          skor: number;
          cocok: boolean;
          hasUnclearMandatory: boolean;
          alasan_singkat: string;
        }
        const stage2Results = new Map<string, Stage2ServerItem>();

        let nextBatchIdx = 0;
        const stage2Worker = async () => {
          while (true) {
            const idx = nextBatchIdx;
            nextBatchIdx += 1;
            if (idx >= batches.length) return;

            const batch = batches[idx];
            const prepared = await Promise.all(
              batch.map(async (photo) => {
                try {
                  const base64 = await fetchResizedImageBase64(token, photo.driveFileId, 384);
                  return { id: photo.id, mimeType: 'image/jpeg', base64 };
                } catch (err: unknown) {
                  if (err instanceof DriveAuthError) throw err;
                  return null;
                }
              })
            );

            const validImages = prepared.filter(
              (item): item is { id: string; mimeType: string; base64: string } =>
                item !== null
            );
            if (validImages.length === 0) continue;

            for (const img of validImages) {
              imageBase64Map.set(img.id, img.base64);
            }

            const evalRes = await fetch('/api/ai/evaluate-batch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                query: cleanQuery,
                syarat,
                images: validImages,
              }),
            });
            const evalData = await parseApiJson<{ results?: Stage2ServerItem[] }>(
              evalRes,
              'Gagal menilai kecocokan visual foto.'
            );

            for (const item of evalData.results || []) {
              stage2Results.set(item.id, item);
              evaluatedIdsOnServer.add(item.id);
            }
          }
        };

        await Promise.all(
          Array.from(
            { length: Math.min(CONCURRENCY, Math.max(1, batches.length)) },
            () => stage2Worker()
          )
        );

        // Stage 3: Verify ONLY Stage 2 survivors (`cocok === true`)
        const survivors = Array.from(stage2Results.values()).filter(
          (item) => item.cocok && imageBase64Map.has(item.id)
        );

        interface Stage3ServerItem {
          id: string;
          verifikasi: FinalVerificationAnswer[];
          semuaYa: boolean;
        }
        const stage3Map = new Map<string, Stage3ServerItem>();

        for (let i = 0; i < survivors.length; i += STAGE2_BATCH_SIZE) {
          const chunk = survivors.slice(i, i + STAGE2_BATCH_SIZE);
          const verifyImages = chunk.map((s) => ({
            id: s.id,
            mimeType: 'image/jpeg',
            base64: imageBase64Map.get(s.id)!,
          }));

          const verifyRes = await fetch('/api/ai/verify-matches', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ syarat, images: verifyImages }),
          });
          const verifyData = await parseApiJson<{ results?: Stage3ServerItem[] }>(
            verifyRes,
            'Gagal melakukan verifikasi akhir kecocokan foto.'
          );

          for (const vItem of verifyData.results || []) {
            stage3Map.set(vItem.id, vItem);
          }
        }

        const nowIso = new Date().toISOString();
        for (const [photoId, s2] of stage2Results.entries()) {
          const s3 = stage3Map.get(photoId);
          const passedFinalVerification = s2.cocok ? Boolean(s3?.semuaYa) : false;
          const finalCocok = s2.cocok && passedFinalVerification;
          const failedCheckReason = s3?.verifikasi?.find(
            (v) => v.jawaban === 'TIDAK'
          )?.alasan;

          const entry: PhotoQueryEvaluationCacheEntry = {
            evalKey: `${userId}::${normalizedQuery}::${photoId}`,
            userId,
            normalizedQuery,
            photoId,
            penilaian: s2.penilaian,
            deskripsiFoto: s2.deskripsi_foto,
            skor:
              s2.cocok && !passedFinalVerification
                ? Math.min(75, s2.skor)
                : s2.skor,
            cocok: finalCocok,
            alasanSingkat:
              s2.cocok && !passedFinalVerification && failedCheckReason
                ? failedCheckReason
                : s2.alasan_singkat,
            hasUnclearMandatory: s2.hasUnclearMandatory,
            verifikasiAkhir: s3?.verifikasi,
            passedFinalVerification,
            aiEngine: 'server',
            createdAt: nowIso,
          };

          evalMap.set(photoId, entry);
          newlyEvaluatedEntries.push(entry);
        }
      } catch (err: unknown) {
        if (err instanceof BackendAiUnavailableError) {
          serverAiUnavailable = true;
          useServerPipeline = false;
          activeEngine = 'browser';
        } else {
          throw err;
        }
      }
    }

    // Fallback or remainder evaluation via local 3-stage pipeline
    const remainingLocal = unevaluatedPhotos.filter(
      (p) => !evaluatedIdsOnServer.has(p.id) && !evalMap.has(p.id)
    );
    if (remainingLocal.length > 0 && (!useServerPipeline || evaluatedIdsOnServer.size === 0)) {
      activeEngine = 'browser';
      const specs = localSpecs || decomposeQueryLocally(cleanQuery);
      syarat = specs.map(({ id, deskripsi, tingkat }) => ({
        id,
        deskripsi,
        tingkat,
      }));
      const localEntries = await evaluatePhotosThreeStageLocally(
        userId,
        normalizedQuery,
        cleanQuery,
        specs,
        remainingLocal
      );
      for (const entry of localEntries) {
        evalMap.set(entry.photoId, entry);
        newlyEvaluatedEntries.push(entry);
      }
    }

    if (newlyEvaluatedEntries.length > 0) {
      await savePhotoEvaluationsBatch(newlyEvaluatedEntries);
    }
  } else {
    // Reused 100% from per-photo evaluation cache
    const firstEntry = analyzedPhotos.map((p) => evalMap.get(p.id)).find(Boolean);
    if (firstEntry) {
      activeEngine = firstEntry.aiEngine;
    }
  }

  const allEntries = analyzedPhotos
    .map((p) => evalMap.get(p.id))
    .filter((e): e is PhotoQueryEvaluationCacheEntry => Boolean(e));

  const matches = allEntries
    .filter((e) => e.cocok && e.passedFinalVerification)
    .sort((a, b) => b.skor - a.skor)
    .map(toAiSearchMatch);

  const uncertainMatches = allEntries
    .filter((e) => !e.cocok && e.hasUnclearMandatory && e.skor >= 40)
    .sort((a, b) => b.skor - a.skor)
    .slice(0, 12)
    .map(toAiSearchMatch);

  const engineNote =
    activeEngine === 'browser' ? ' (diproses langsung di peramban)' : '';
  const reply =
    matches.length > 0
      ? `Ditemukan ${matches.length} foto yang lolos semua syarat wajib dan verifikasi akhir untuk "${cleanQuery}"${engineNote}.`
      : uncertainMatches.length > 0
        ? `Tidak ada foto yang lolos seluruh syarat wajib untuk "${cleanQuery}", namun ada ${uncertainMatches.length} foto yang mungkin cocok.`
        : `Tidak ada foto yang memenuhi seluruh syarat wajib untuk "${cleanQuery}".`;

  const nowIso = new Date().toISOString();
  const reusedPerPhotoCache =
    !options?.forceRefresh && unevaluatedPhotos.length === 0 && allEntries.length > 0;

  const freshResult: AiAgentSearchResult = {
    query: cleanQuery,
    reply,
    matches,
    uncertainMatches,
    syarat,
    fromCache: reusedPerPhotoCache,
    cachedAt: nowIso,
    aiEngine: activeEngine,
  };

  memorySearchCache.set(cacheKey, freshResult);
  await saveCachedAiSearch({
    cacheKey,
    userId,
    query: cleanQuery,
    normalizedQuery,
    catalogSignature,
    reply: freshResult.reply,
    matches: freshResult.matches,
    uncertainMatches: freshResult.uncertainMatches,
    syarat: freshResult.syarat,
    createdAt: nowIso,
    aiEngine: activeEngine,
  });

  return freshResult;
}
