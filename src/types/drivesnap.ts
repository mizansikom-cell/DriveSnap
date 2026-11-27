export type PhotoOrientation = 'landscape' | 'portrait' | 'square';

export interface IndexedFolder {
  id: string; // `${userId}:${driveFolderId}`
  userId: string;
  driveFolderId: string;
  folderName: string;
  folderPath: string;
  lastSyncedAt: string; // ISO timestamp
  photoCount: number;
}

export interface PhotoMetadata {
  id: string; // `${userId}:${driveFileId}`
  userId: string;
  rootFolderId: string; // Drive folder ID of the indexed root folder
  driveFileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  orientation: PhotoOrientation;
  takenAt: string; // ISO timestamp (DateTimeOriginal or createdTime fallback)
  createdTime: string;
  modifiedTime: string;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  isoSpeed: number | null;
  aperture: number | null;
  exposureTime: number | null;
  focalLength: number | null;
  gpsLat: number | null;
  gpsLng: number | null;
  thumbnailUrl: string | null;
  driveViewLink: string;
  driveContentLink: string | null;
  folderPath: string;
  systemTags: string[];
  customTags: string[];
  aiCaption?: string | null;
  aiKeywords?: string[];
  aiAnalyzedAt?: string | null;
  aiEmbedding?: number[];
}

export type SortOption = 'taken_desc' | 'taken_asc' | 'modified_desc' | 'name_asc';

export interface SearchFilters {
  query: string;
  dateFrom: string;
  dateTo: string;
  orientation: 'all' | PhotoOrientation;
  tag: string;
  cameraModel: string;
  hasGpsOnly: boolean;
  rootFolderId: string;
  sortBy: SortOption;
}

export interface SyncProgress {
  isSyncing: boolean;
  currentFolder: string;
  foldersScanned: number;
  photosIndexed: number;
  photosUpdated: number;
  photosRemoved: number;
  error: string | null;
}

export interface DriveFolderNode {
  id: string;
  name: string;
  parents?: string[];
  modifiedTime?: string;
}

export interface TagSummary {
  name: string;
  count: number;
  isSystem: boolean;
  isCustom: boolean;
}

export type RequirementTier = 'wajib' | 'opsional';
export type RequirementStatus = 'terpenuhi' | 'tidak_terpenuhi' | 'tidak_jelas';

export interface QueryRequirement {
  id: string;
  deskripsi: string;
  tingkat: RequirementTier;
}

export interface RequirementEvaluation {
  id: string;
  status: RequirementStatus;
  bukti: string;
}

export interface FinalVerificationAnswer {
  pertanyaan: string;
  jawaban: 'YA' | 'TIDAK';
  alasan: string;
}

export interface AiSearchMatch {
  photoId: string;
  confidence: 'high' | 'medium';
  visualReason: string;
  skor?: number;
  deskripsiFoto?: string;
  alasanSingkat?: string;
  penilaian?: RequirementEvaluation[];
  verifikasiAkhir?: FinalVerificationAnswer[];
}

export interface AiAgentSearchResult {
  query: string;
  reply: string;
  matches: AiSearchMatch[];
  uncertainMatches?: AiSearchMatch[];
  syarat?: QueryRequirement[];
  fromCache?: boolean;
  cachedAt?: string;
  aiEngine?: 'server' | 'browser';
}

export interface AiSearchCacheEntry {
  cacheKey: string; // `${userId}::${normalizedQuery}::${catalogSignature}`
  userId: string;
  query: string;
  normalizedQuery: string;
  catalogSignature: string;
  reply: string;
  matches: AiSearchMatch[];
  uncertainMatches?: AiSearchMatch[];
  syarat?: QueryRequirement[];
  createdAt: string;
  aiEngine?: 'server' | 'browser';
}

export interface PhotoQueryEvaluationCacheEntry {
  evalKey: string; // `${userId}::${normalizedQuery}::${photoId}`
  userId: string;
  normalizedQuery: string;
  photoId: string;
  penilaian: RequirementEvaluation[];
  deskripsiFoto: string;
  skor: number;
  cocok: boolean;
  alasanSingkat: string;
  hasUnclearMandatory: boolean;
  verifikasiAkhir?: FinalVerificationAnswer[];
  passedFinalVerification: boolean;
  aiEngine: 'server' | 'browser';
  createdAt: string;
}



