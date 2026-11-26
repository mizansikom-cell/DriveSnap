import { AiAgentSearchResult, AiSearchMatch, PhotoMetadata } from '../types/drivesnap';
import { getCachedAiSearch, saveCachedAiSearch } from './db';
import { DriveAuthError, fetchResizedImageBase64 } from './driveApi';

export interface AiAnalysisProgress {
  isAnalyzing: boolean;
  processed: number;
  total: number;
  error: string | null;
}

const BATCH_SIZE = 6;
const CONCURRENCY = 2;

// In-memory cache on top of IndexedDB so repeated searches respond synchronously/instantly
const memorySearchCache = new Map<string, AiAgentSearchResult>();

export function normalizeAiQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Computes a fast deterministic fingerprint over the analyzed photos in scope.
 * Ensures cached search results automatically stay accurate when new photos are
 * scanned or folders are removed, while staying valid across identical searches.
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
  return `${analyzedPhotos.length}-${(hash >>> 0).toString(36)}`;
}

/**
 * Analyzes ONLY photos that have not been analyzed yet (read-once guarantee).
 * Resizes images in-browser and processes up to 2 batches concurrently, persisting
 * each batch immediately to IndexedDB so progress is never lost or repeated.
 */
export async function analyzePhotosBatch(
  token: string,
  photosToAnalyze: PhotoMetadata[],
  onProgress: (processed: number, total: number) => void,
  onBatchComplete: (updated: PhotoMetadata[]) => Promise<void>,
  signal?: AbortSignal
): Promise<PhotoMetadata[]> {
  // Strictly enforce read-once: skip any photo that already has an AI visual caption
  const pendingPhotos = photosToAnalyze.filter(
    (p) => !p.aiAnalyzedAt || !p.aiCaption
  );
  const total = pendingPhotos.length;
  if (total === 0) return [];

  const batches: PhotoMetadata[][] = [];
  for (let i = 0; i < pendingPhotos.length; i += BATCH_SIZE) {
    batches.push(pendingPhotos.slice(i, i + BATCH_SIZE));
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

        const data = (await response.json()) as {
          results?: Array<{ id: string; caption: string; keywords: string[] }>;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(
            data.error || 'Gagal menganalisa isi foto menggunakan layanan AI.'
          );
        }

        const resultMap = new Map(
          (data.results || []).map((r) => [r.id, r])
        );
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

  const workers = Array.from(
    { length: Math.min(CONCURRENCY, batches.length) },
    () => worker()
  );
  await Promise.all(workers);

  return allUpdated;
}

/**
 * Runs semantic visual search through `/api/ai/agent-search` using ONLY visual
 * descriptions and keywords (never filename or folder tags). Uses memory + IndexedDB
 * cache so identical queries return instantaneously without calling AI again.
 */
export async function runVisualAgentSearch(
  userId: string,
  query: string,
  analyzedPhotos: PhotoMetadata[],
  options?: { forceRefresh?: boolean }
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
        fromCache: true,
      };
    }

    const dbHit = await getCachedAiSearch(cacheKey);
    if (dbHit) {
      const cachedResult: AiAgentSearchResult = {
        query: cleanQuery,
        reply: dbHit.reply,
        matches: dbHit.matches.filter((m) => validPhotoIds.has(m.photoId)),
        fromCache: true,
        cachedAt: dbHit.createdAt,
      };
      memorySearchCache.set(cacheKey, cachedResult);
      return cachedResult;
    }
  }

  const response = await fetch('/api/ai/agent-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: cleanQuery,
      catalog: analyzedPhotos.map((p) => ({
        id: p.id,
        aiCaption: p.aiCaption || '',
        aiKeywords: p.aiKeywords || [],
        orientation: p.orientation,
        takenAt: p.takenAt,
      })),
    }),
  });

  const data = (await response.json()) as {
    reply?: string;
    matches?: AiSearchMatch[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || 'Pencarian AI gagal dijalankan.');
  }

  const matches = (Array.isArray(data.matches) ? data.matches : []).filter((m) =>
    validPhotoIds.has(m.photoId)
  );
  const reply = data.reply || 'Pencarian visual selesai.';
  const nowIso = new Date().toISOString();

  const freshResult: AiAgentSearchResult = {
    query: cleanQuery,
    reply,
    matches,
    fromCache: false,
    cachedAt: nowIso,
  };

  memorySearchCache.set(cacheKey, freshResult);
  await saveCachedAiSearch({
    cacheKey,
    userId,
    query: cleanQuery,
    normalizedQuery,
    catalogSignature,
    reply,
    matches,
    createdAt: nowIso,
  });

  return freshResult;
}

