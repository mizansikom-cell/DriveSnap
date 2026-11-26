import {
  DriveFolderNode,
  PhotoMetadata,
  PhotoOrientation,
  SyncProgress,
} from '../types/drivesnap';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveScopeError extends DriveAuthError {
  constructor(message: string) {
    super(message);
    this.name = 'DriveScopeError';
  }
}

/**
 * Exponential Backoff with Full Jitter for Google Drive API v3 rate-limit resilience (429 / 5xx).
 */
async function fetchWithBackoff(
  url: string,
  token: string,
  maxAttempts = 5
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (response.status === 401) {
      throw new DriveAuthError('Sesi Google Drive Anda telah berakhir. Silakan masuk kembali.');
    }

    if (
      response.ok ||
      (response.status !== 429 && response.status < 500) ||
      attempt >= maxAttempts - 1
    ) {
      if (!response.ok) {
        let detail = `Terjadi gangguan saat mengakses Google Drive (${response.status})`;
        let isInsufficientScope = false;
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) detail = errJson.error.message;
          const reason = errJson?.error?.errors?.[0]?.reason || '';
          const status = errJson?.error?.status || '';
          const detailsReason = errJson?.error?.details?.[0]?.reason || '';
          const lower = detail.toLowerCase();
          if (
            response.status === 403 &&
            (lower.includes('insufficient authentication scopes') ||
              lower.includes('insufficient permission') ||
              reason === 'insufficientPermissions' ||
              detailsReason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' ||
              status === 'PERMISSION_DENIED')
          ) {
            isInsufficientScope = true;
          }
        } catch {
          // ignore parse error
        }

        if (isInsufficientScope) {
          throw new DriveScopeError(
            'Izin baca Google Drive belum diberikan. Saat login Google, pastikan kotak izin akses Google Drive dicentang.'
          );
        }
        throw new Error(detail);
      }
      return response;
    }

    const baseDelayMs = 400 * Math.pow(2, attempt);
    const jitterMs = Math.floor(Math.random() * 350);
    await new Promise((resolve) => setTimeout(resolve, baseDelayMs + jitterMs));
    attempt += 1;
  }
}

export async function listDriveFolders(
  token: string,
  parentId = 'root'
): Promise<DriveFolderNode[]> {
  const folders: DriveFolderNode[] = [];
  let pageToken: string | undefined;

  const escapedParent = parentId.replace(/'/g, "\\'");
  const q = `'${escapedParent}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

  do {
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken, files(id, name, parents, modifiedTime)',
      orderBy: 'name',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetchWithBackoff(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
    const data = await res.json();
    if (Array.isArray(data.files)) {
      folders.push(...data.files);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return folders;
}

export async function listSharedWithMeFolders(
  token: string
): Promise<DriveFolderNode[]> {
  const folders: DriveFolderNode[] = [];
  let pageToken: string | undefined;

  const q = `sharedWithMe = true and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

  do {
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken, files(id, name, parents, modifiedTime)',
      orderBy: 'modifiedTime desc',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetchWithBackoff(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
    const data = await res.json();
    if (Array.isArray(data.files)) {
      folders.push(...data.files);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return folders;
}

export async function searchDriveFolders(
  token: string,
  query: string
): Promise<DriveFolderNode[]> {
  const clean = query.trim().replace(/'/g, "\\'");
  if (!clean) return listDriveFolders(token, 'root');

  const q = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name contains '${clean}'`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id, name, parents, modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetchWithBackoff(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

/**
 * Extracts a Google Drive folder ID from a pasted Drive URL or raw ID string.
 */
export function extractFolderIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const folderPathMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderPathMatch?.[1]) return folderPathMatch[1];

  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (queryIdMatch?.[1]) return queryIdMatch[1];

  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Fetches metadata for a specific Drive folder by URL or ID (works for shared links too).
 */
export async function getDriveFolderById(
  token: string,
  folderIdOrUrl: string
): Promise<DriveFolderNode> {
  const folderId = extractFolderIdFromInput(folderIdOrUrl);
  if (!folderId) {
    throw new Error(
      'Tautan atau ID folder tidak dikenali. Contoh: https://drive.google.com/drive/folders/...'
    );
  }

  const params = new URLSearchParams({
    fields: 'id, name, parents, modifiedTime, mimeType, trashed',
    supportsAllDrives: 'true',
  });

  let res: Response;
  try {
    res = await fetchWithBackoff(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?${params.toString()}`,
      token
    );
  } catch (err) {
    if (err instanceof DriveAuthError) throw err;
    throw new Error(
      'Folder tidak ditemukan atau belum dibagikan ke akun Google yang sedang aktif. Pastikan akses folder di Google Drive sudah dibagikan.'
    );
  }

  const data = await res.json();
  if (data.trashed) {
    throw new Error('Folder tersebut berada di Sampah Google Drive.');
  }
  if (data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('Tautan yang dimasukkan bukan sebuah folder Google Drive.');
  }

  return {
    id: data.id,
    name: data.name,
    parents: data.parents,
    modifiedTime: data.modifiedTime,
  };
}

/**
 * Generates clean system tags from folder hierarchy segments.
 * Example: "LRT_Ampera_2026" -> ["LRT", "Ampera", "2026"]
 */
export function extractSystemTags(pathSegments: string[]): string[] {
  const stopWords = new Set(['my drive', 'root', 'raw', 'jpg', 'jpeg', 'png', 'foto', 'photos', 'images']);
  const tagSet = new Set<string>();

  for (const segment of pathSegments) {
    const parts = segment
      .split(/[_\-/\s,]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2 && !stopWords.has(p.toLowerCase()));

    for (const part of parts) {
      tagSet.add(part);
    }
  }

  return Array.from(tagSet).slice(0, 12);
}

function computeOrientation(width: number | null, height: number | null): PhotoOrientation {
  if (!width || !height) return 'landscape';
  if (Math.abs(width - height) <= Math.max(width, height) * 0.04) return 'square';
  return width > height ? 'landscape' : 'portrait';
}

function normalizeExifTime(exifTime: string | undefined, fallbackIso: string): string {
  if (!exifTime) return fallbackIso;
  // Google Drive EXIF time can come as "2026:06:14 10:22:15" or ISO string
  const colonDateMatch = exifTime.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}:\d{2}:\d{2})(.*)$/);
  if (colonDateMatch) {
    const isoCandidate = `${colonDateMatch[1]}-${colonDateMatch[2]}-${colonDateMatch[3]}T${colonDateMatch[4]}${colonDateMatch[5] || 'Z'}`;
    const parsed = Date.parse(isoCandidate);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  const parsed = Date.parse(exifTime);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  return fallbackIso;
}

interface DriveRawFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  webContentLink?: string;
  thumbnailLink?: string;
  createdTime?: string;
  modifiedTime?: string;
  imageMediaMetadata?: {
    width?: number;
    height?: number;
    rotation?: number;
    time?: string;
    cameraMake?: string;
    cameraModel?: string;
    lens?: string;
    isoSpeed?: number;
    aperture?: number;
    exposureTime?: number;
    focalLength?: number;
    location?: {
      latitude?: number;
      longitude?: number;
    };
  };
}

export async function syncFolderTree(
  token: string,
  userId: string,
  rootFolder: { id: string; name: string; path: string },
  existingPhotosMap: Map<string, PhotoMetadata>,
  onProgress: (update: Partial<SyncProgress>) => void
): Promise<{
  syncedPhotos: PhotoMetadata[];
  removedIds: string[];
  updatedCount: number;
  newCount: number;
}> {
  const queue: Array<{ id: string; pathSegments: string[] }> = [
    { id: rootFolder.id, pathSegments: [rootFolder.name] },
  ];
  const visitedFolders = new Set<string>();
  const discoveredPhotos: PhotoMetadata[] = [];
  let foldersScanned = 0;
  let newCount = 0;
  let updatedCount = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedFolders.has(current.id)) continue;
    visitedFolders.add(current.id);
    foldersScanned += 1;

    const currentPathStr = current.pathSegments.join(' / ');
    onProgress({
      currentFolder: currentPathStr,
      foldersScanned,
      photosIndexed: discoveredPhotos.length,
    });

    const escapedId = current.id.replace(/'/g, "\\'");
    const q = `'${escapedId}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType contains 'image/')`;

    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q,
        fields:
          'nextPageToken, files(id, name, mimeType, size, webViewLink, webContentLink, thumbnailLink, createdTime, modifiedTime, imageMediaMetadata)',
        pageSize: '200',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await fetchWithBackoff(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
      const data = await res.json();
      const files: DriveRawFile[] = Array.isArray(data.files) ? data.files : [];

      for (const file of files) {
        if (file.mimeType === 'application/vnd.google-apps.folder') {
          queue.push({
            id: file.id,
            pathSegments: [...current.pathSegments, file.name],
          });
          continue;
        }

        if (!file.mimeType.startsWith('image/')) continue;

        const recordId = `${userId}:${file.id}`;
        const existing = existingPhotosMap.get(recordId);
        const exif = file.imageMediaMetadata;

        let width = exif?.width ?? null;
        let height = exif?.height ?? null;
        if (width && height && (exif?.rotation === 1 || exif?.rotation === 3)) {
          [width, height] = [height, width];
        }

        const createdIso = file.createdTime || new Date().toISOString();
        const modifiedIso = file.modifiedTime || createdIso;
        const takenAt = normalizeExifTime(exif?.time, createdIso);
        const systemTags = extractSystemTags(current.pathSegments);

        if (!existing) {
          newCount += 1;
        } else if (existing.modifiedTime !== modifiedIso || existing.folderPath !== currentPathStr) {
          updatedCount += 1;
        }

        discoveredPhotos.push({
          id: recordId,
          userId,
          rootFolderId: rootFolder.id,
          driveFileId: file.id,
          fileName: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.size ? Number(file.size) : null,
          width,
          height,
          orientation: computeOrientation(width, height),
          takenAt,
          createdTime: createdIso,
          modifiedTime: modifiedIso,
          cameraMake: exif?.cameraMake?.trim() || null,
          cameraModel: exif?.cameraModel?.trim() || null,
          lens: exif?.lens?.trim() || null,
          isoSpeed: exif?.isoSpeed ?? null,
          aperture: exif?.aperture ?? null,
          exposureTime: exif?.exposureTime ?? null,
          focalLength: exif?.focalLength ?? null,
          gpsLat: exif?.location?.latitude ?? null,
          gpsLng: exif?.location?.longitude ?? null,
          thumbnailUrl: file.thumbnailLink || null,
          driveViewLink:
            file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
          driveContentLink: file.webContentLink || null,
          folderPath: currentPathStr,
          systemTags,
          customTags: existing?.customTags || [],
          aiCaption: existing?.aiCaption ?? null,
          aiKeywords: existing?.aiKeywords ?? [],
          aiAnalyzedAt: existing?.aiAnalyzedAt ?? null,
          aiEmbedding: existing?.aiEmbedding,
        });
      }

      onProgress({
        photosIndexed: discoveredPhotos.length,
        photosUpdated: updatedCount,
      });

      pageToken = data.nextPageToken;
    } while (pageToken);
  }

  const discoveredIdSet = new Set(discoveredPhotos.map((p) => p.id));
  const removedIds: string[] = [];
  for (const [id, existing] of existingPhotosMap.entries()) {
    if (existing.rootFolderId === rootFolder.id && !discoveredIdSet.has(id)) {
      removedIds.push(id);
    }
  }

  return {
    syncedPhotos: discoveredPhotos,
    removedIds,
    updatedCount,
    newCount,
  };
}

const blobCache = new Map<string, string>();

export async function fetchDriveImageBlobUrl(
  token: string,
  driveFileId: string
): Promise<string> {
  const cached = blobCache.get(driveFileId);
  if (cached) return cached;

  const res = await fetchWithBackoff(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}?alt=media`,
    token,
    3
  );
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  blobCache.set(driveFileId, objectUrl);
  return objectUrl;
}

export async function downloadDriveFile(
  token: string,
  driveFileId: string,
  fileName: string
): Promise<void> {
  const res = await fetchWithBackoff(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}?alt=media`,
    token,
    3
  );
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Loads a Drive photo and downscales it in-browser to a compact JPEG base64
 * string (max 512px) for fast server-side Gemini Vision analysis.
 */
export async function fetchResizedImageBase64(
  token: string,
  driveFileId: string,
  maxDimension = 384
): Promise<string> {
  const objectUrl = await fetchDriveImageBlobUrl(token, driveFileId);
  const response = await fetch(objectUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Gagal menyiapkan kanvas pratinjau gambar.');
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    const commaIdx = dataUrl.indexOf(',');
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  } finally {
    bitmap.close();
  }
}
