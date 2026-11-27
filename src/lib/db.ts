import {
  AiSearchCacheEntry,
  IndexedFolder,
  PhotoMetadata,
  PhotoQueryEvaluationCacheEntry,
} from '../types/drivesnap';

const DB_NAME = 'drivesnap_index_db';
const DB_VERSION = 3;
const STORE_FOLDERS = 'indexed_folders';
const STORE_PHOTOS = 'photo_metadata';
const STORE_AI_SEARCH_CACHE = 'ai_search_cache';
const STORE_AI_EVAL_CACHE = 'ai_eval_cache';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        const folderStore = db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        folderStore.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
        const photoStore = db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
        photoStore.createIndex('userId', 'userId', { unique: false });
        photoStore.createIndex('rootFolderId', 'rootFolderId', { unique: false });
        photoStore.createIndex('takenAt', 'takenAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AI_SEARCH_CACHE)) {
        const cacheStore = db.createObjectStore(STORE_AI_SEARCH_CACHE, {
          keyPath: 'cacheKey',
        });
        cacheStore.createIndex('userId', 'userId', { unique: false });
        cacheStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AI_EVAL_CACHE)) {
        const evalStore = db.createObjectStore(STORE_AI_EVAL_CACHE, {
          keyPath: 'evalKey',
        });
        evalStore.createIndex('userId', 'userId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getFoldersForUser(userId: string): Promise<IndexedFolder[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_FOLDERS, 'readonly');
  const store = tx.objectStore(STORE_FOLDERS);
  const index = store.index('userId');
  const result = await requestToPromise(index.getAll(userId));
  return (result as IndexedFolder[]).sort((a, b) =>
    a.folderName.localeCompare(b.folderName)
  );
}

export async function saveIndexedFolder(folder: IndexedFolder): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  tx.objectStore(STORE_FOLDERS).put(folder);
  await transactionDone(tx);
}

export async function getPhotosForUser(userId: string): Promise<PhotoMetadata[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PHOTOS, 'readonly');
  const store = tx.objectStore(STORE_PHOTOS);
  const index = store.index('userId');
  const result = await requestToPromise(index.getAll(userId));
  return result as PhotoMetadata[];
}

export async function upsertPhotosAndPruneFolder(
  userId: string,
  rootFolderId: string,
  photosToSave: PhotoMetadata[],
  photoIdsToDelete: string[]
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PHOTOS, 'readwrite');
  const store = tx.objectStore(STORE_PHOTOS);

  for (const id of photoIdsToDelete) {
    store.delete(id);
  }
  for (const photo of photosToSave) {
    if (photo.userId === userId && photo.rootFolderId === rootFolderId) {
      store.put(photo);
    }
  }
  await transactionDone(tx);
}

export async function updatePhotosBatch(photos: PhotoMetadata[]): Promise<void> {
  if (photos.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(STORE_PHOTOS, 'readwrite');
  const store = tx.objectStore(STORE_PHOTOS);
  for (const photo of photos) {
    store.put(photo);
  }
  await transactionDone(tx);
}

export async function removeIndexedFolderAndPhotos(
  userId: string,
  driveFolderId: string
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_FOLDERS, STORE_PHOTOS], 'readwrite');
  const folderStore = tx.objectStore(STORE_FOLDERS);
  const photoStore = tx.objectStore(STORE_PHOTOS);

  folderStore.delete(`${userId}:${driveFolderId}`);

  const photoIndex = photoStore.index('userId');
  const allUserPhotos = (await requestToPromise(
    photoIndex.getAll(userId)
  )) as PhotoMetadata[];
  for (const p of allUserPhotos) {
    if (p.rootFolderId === driveFolderId) {
      photoStore.delete(p.id);
    }
  }
  await transactionDone(tx);
}

export async function getCachedAiSearch(
  cacheKey: string
): Promise<AiSearchCacheEntry | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AI_SEARCH_CACHE, 'readonly');
  const store = tx.objectStore(STORE_AI_SEARCH_CACHE);
  const result = await requestToPromise(store.get(cacheKey));
  return (result as AiSearchCacheEntry | undefined) ?? null;
}

export async function saveCachedAiSearch(
  entry: AiSearchCacheEntry
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AI_SEARCH_CACHE, 'readwrite');
  tx.objectStore(STORE_AI_SEARCH_CACHE).put(entry);
  await transactionDone(tx);
}

export async function getRecentAiQueriesForUser(
  userId: string,
  limit = 5
): Promise<string[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AI_SEARCH_CACHE, 'readonly');
  const index = tx.objectStore(STORE_AI_SEARCH_CACHE).index('userId');
  const allEntries = (await requestToPromise(
    index.getAll(userId)
  )) as AiSearchCacheEntry[];

  const sorted = allEntries.sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const seen = new Set<string>();
  const recent: string[] = [];
  for (const item of sorted) {
    if (seen.has(item.normalizedQuery)) continue;
    seen.add(item.normalizedQuery);
    recent.push(item.query);
    if (recent.length >= limit) break;
  }
  return recent;
}

export async function getPhotoEvaluationsForQuery(
  userId: string,
  normalizedQuery: string
): Promise<Map<string, PhotoQueryEvaluationCacheEntry>> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AI_EVAL_CACHE, 'readonly');
  const index = tx.objectStore(STORE_AI_EVAL_CACHE).index('userId');
  const allEntries = (await requestToPromise(
    index.getAll(userId)
  )) as PhotoQueryEvaluationCacheEntry[];

  const map = new Map<string, PhotoQueryEvaluationCacheEntry>();
  for (const entry of allEntries) {
    if (entry.normalizedQuery === normalizedQuery) {
      map.set(entry.photoId, entry);
    }
  }
  return map;
}

export async function savePhotoEvaluationsBatch(
  entries: PhotoQueryEvaluationCacheEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(STORE_AI_EVAL_CACHE, 'readwrite');
  const store = tx.objectStore(STORE_AI_EVAL_CACHE);
  for (const entry of entries) {
    store.put(entry);
  }
  await transactionDone(tx);
}


