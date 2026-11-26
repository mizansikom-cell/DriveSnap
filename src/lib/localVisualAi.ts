import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
} from '@huggingface/transformers';
import { AiAgentSearchResult, AiSearchMatch, PhotoMetadata } from '../types/drivesnap';
import { DriveAuthError, fetchDriveImageBlobUrl } from './driveApi';

const CLIP_MODEL_ID = 'Xenova/clip-vit-base-patch32';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  // Single-threaded WASM works everywhere without COOP/COEP headers (preserves Firebase Auth popup).
  env.backends.onnx.wasm.numThreads = 1;
}

interface VisualConcept {
  idLabel: string;
  enPrompt: string;
}

const VISUAL_CONCEPT_BANK: VisualConcept[] = [
  { idLabel: 'kereta LRT / kereta api', enPrompt: 'a photo of a light rail transit train or commuter train' },
  { idLabel: 'rel / jalur kereta layang', enPrompt: 'a photo of an elevated railway track or train rails' },
  { idLabel: 'jembatan', enPrompt: 'a photo of a large bridge or viaduct overpass' },
  { idLabel: 'stasiun / peron', enPrompt: 'a photo inside or outside a train station platform' },
  { idLabel: 'petugas berseragam', enPrompt: 'a photo of uniformed staff officers or security personnel' },
  { idLabel: 'helm keselamatan', enPrompt: 'a photo of workers wearing safety helmets or hard hats' },
  { idLabel: 'rompi keselamatan', enPrompt: 'a photo of workers wearing high visibility safety vests' },
  { idLabel: 'sepatu bot kerja', enPrompt: 'a photo showing workers wearing safety boots' },
  { idLabel: 'pekerja teknis / perawatan', enPrompt: 'a photo of technicians doing maintenance repair or climbing work' },
  { idLabel: 'penumpang', enPrompt: 'a photo of commuters or passengers waiting or riding a train' },
  { idLabel: 'rombongan / banyak orang', enPrompt: 'a photo of a group of people or crowd gathering' },
  { idLabel: 'anak-anak / pelajar', enPrompt: 'a photo of children or school students on an educational tour' },
  { idLabel: 'pejabat / tamu resmi', enPrompt: 'a photo of officials or executives in formal shirts or suits' },
  { idLabel: 'foto bersama', enPrompt: 'a group photo of people posing together smiling at the camera' },
  { idLabel: 'rapat / diskusi / sambutan', enPrompt: 'a photo of people speaking in a meeting or presentation' },
  { idLabel: 'kendaraan / bus / mobil', enPrompt: 'a photo showing a car bus van or shuttle vehicle' },
  { idLabel: 'warna merah', enPrompt: 'a photo featuring prominent red color' },
  { idLabel: 'warna kuning', enPrompt: 'a photo featuring prominent yellow color' },
  { idLabel: 'warna biru', enPrompt: 'a photo featuring prominent blue color' },
  { idLabel: 'warna putih', enPrompt: 'a photo featuring prominent white clothing or surfaces' },
  { idLabel: 'luar ruangan / siang hari', enPrompt: 'an outdoor daytime photograph under open sky' },
  { idLabel: 'dalam ruangan / gedung', enPrompt: 'an indoor photograph inside a building room or station hall' },
  { idLabel: 'malam hari', enPrompt: 'a nighttime or evening photograph with artificial lights' },
  { idLabel: 'pohon / taman', enPrompt: 'a photo with green trees plants or outdoor park' },
];

const ID_TO_EN_VISUAL_PHRASES: Array<[RegExp, string]> = [
  [/\blrt\b/g, 'light rail transit train modern commuter train'],
  [/\bkereta(?:\s+api)?\b/g, 'train railway locomotive commuter train'],
  [/\bgerbong\b/g, 'train car carriage'],
  [/\brel\b/g, 'railway track rails'],
  [/\bjembatan\b/g, 'bridge viaduct overpass'],
  [/\bampera\b/g, 'red steel river bridge'],
  [/\bstasiun\b/g, 'train station terminal'],
  [/\bperon\b/g, 'train station platform'],
  [/\beskalator\b/g, 'escalator'],
  [/\blift\b/g, 'elevator'],
  [/\btangga\b/g, 'stairs'],
  [/\bloket\b/g, 'ticket counter'],
  [/\bpintu\b/g, 'door gate entrance'],
  [/\bfeeder\b/g, 'shuttle van minibus'],
  [/\bbus\b/g, 'bus transit'],
  [/\bmobil\b/g, 'car vehicle'],
  [/\bkendaraan\b/g, 'vehicle car bus train'],
  [/\bpetugas\b/g, 'uniformed officer staff worker'],
  [/\bmasinis\b/g, 'train driver operator'],
  [/\bpejabat\b/g, 'government official executive formal attire'],
  [/\bpenumpang\b/g, 'passengers commuters'],
  [/\borang\b/g, 'person people'],
  [/\brombongan\b/g, 'group of people crowd delegation'],
  [/\banak(?:-anak)?\b/g, 'children kids'],
  [/\bsiswa\b|\bpelajar\b|\bmurid\b/g, 'school students'],
  [/\bedutrip\b/g, 'students school field trip group'],
  [/\bpekerja\b|\btekh?nisi\b/g, 'worker technician'],
  [/\bwanita\b|\bperempuan\b|\bibu\b/g, 'woman female'],
  [/\bpria\b|\blaki(?:-laki)?\b|\bbapak\b/g, 'man male'],
  [/\bhelm\b/g, 'safety helmet hard hat'],
  [/\brompi\b/g, 'safety vest high visibility vest'],
  [/\bseragam\b/g, 'uniform'],
  [/\bbaju\b|\bkemeja\b|\bpakaian\b/g, 'shirt clothes attire'],
  [/\bbatik\b/g, 'batik patterned shirt'],
  [/\bjas\b/g, 'suit jacket'],
  [/\btopi\b/g, 'hat cap'],
  [/\bsepatu\b/g, 'shoes boots'],
  [/\bbot\b/g, 'boots'],
  [/\btas\b/g, 'bag backpack'],
  [/\blapangan\b/g, 'outdoor field yard site'],
  [/\bgedung\b|\bbangunan\b/g, 'building structure'],
  [/\bruangan\b|\baula\b|\bkantor\b/g, 'indoor room hall office'],
  [/\btaman\b|\bpohon\b/g, 'park trees greenery'],
  [/\bsungai\b/g, 'river water'],
  [/\bmelintasi\b|\bmelewati\b/g, 'crossing passing over'],
  [/\bnaik\b/g, 'boarding riding'],
  [/\bberdiri\b/g, 'standing'],
  [/\bduduk\b/g, 'sitting'],
  [/\btersenyum\b|\bsenyum\b/g, 'smiling happy'],
  [/\brapat\b|\bdiskusi\b/g, 'meeting conference discussion'],
  [/\bsambutan\b|\bpidato\b|\bberbicara\b/g, 'speaking microphone speech'],
  [/\bfoto\s+bersama\b/g, 'group photo posing together'],
  [/\bbersalaman\b|\bsalaman\b/g, 'shaking hands'],
  [/\bperawatan\b|\bperbaikan\b|\bmaintenance\b/g, 'maintenance repair work'],
  [/\bmemanjat\b|\bbergelantungan\b|\btali\b/g, 'climbing rope harness height work'],
  [/\bpembangunan\b|\bkonstruksi\b/g, 'construction site'],
  [/\bmerah\b/g, 'red'],
  [/\bkuning\b/g, 'yellow'],
  [/\bbiru\b/g, 'blue'],
  [/\bputih\b/g, 'white'],
  [/\bhitam\b/g, 'black'],
  [/\bhijau\b/g, 'green'],
  [/\boranye\b/g, 'orange'],
  [/\babu(?:-abu)?\b/g, 'gray'],
  [/\bsiang\b|\bpagi\b|\bcerah\b/g, 'daytime sunny outdoor'],
  [/\bsore\b/g, 'afternoon sunset'],
  [/\bmalam\b/g, 'night evening lights'],
  [/\bbendera\b/g, 'flag'],
  [/\bspanduk\b|\bbanner\b/g, 'banner sign'],
];

const INDONESIAN_FILLERS = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'dengan',
  'berwarna',
  'warna',
  'pakai',
  'memakai',
  'berhelm',
  'sedang',
  'ada',
  'foto',
  'gambar',
  'terlihat',
  'dalam',
  'depan',
  'belakang',
  'atas',
  'bawah',
  'untuk',
]);

function normalizeVector(vec: ArrayLike<number>): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq) || 1;
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    out[i] = Number((vec[i] / norm).toFixed(5));
  }
  return out;
}

function dotProduct(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i += 1) {
    sum += a[i] * b[i];
  }
  return sum;
}

export function translateVisualQueryToEnglish(query: string): string {
  let text = query.trim().toLowerCase();
  // Normalize common Indonesian prefixes on clothes/actions
  text = text
    .replace(/\bberhelm\b/g, 'helm')
    .replace(/\bberrompi\b/g, 'rompi')
    .replace(/\bberseragam\b/g, 'seragam')
    .replace(/\bberwarna\b/g, '');

  const translatedChunks: string[] = [];
  for (const [pattern, english] of ID_TO_EN_VISUAL_PHRASES) {
    if (pattern.test(text)) {
      translatedChunks.push(english);
      text = text.replace(pattern, ' ');
    }
  }

  const leftoverTokens = text
    .split(/\s+/)
    .map((t) => t.replace(/[^\w-]/g, '').trim())
    .filter((t) => t.length >= 2 && !INDONESIAN_FILLERS.has(t));

  const combined = [...translatedChunks, ...leftoverTokens].join(' ').trim();
  if (!combined) {
    return `a photo of ${query.trim()}`;
  }
  return `a photo of ${combined}`;
}

type VisionResources = {
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
  visionModel: Awaited<ReturnType<typeof CLIPVisionModelWithProjection.from_pretrained>>;
};

type TextResources = {
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>;
  textModel: Awaited<ReturnType<typeof CLIPTextModelWithProjection.from_pretrained>>;
};

let visionPromise: Promise<VisionResources> | null = null;
let textPromise: Promise<TextResources> | null = null;
let conceptEmbeddingsPromise: Promise<Array<{ idLabel: string; vec: number[] }>> | null =
  null;

async function getVisionResources(): Promise<VisionResources> {
  if (!visionPromise) {
    visionPromise = (async () => {
      const [processor, visionModel] = await Promise.all([
        AutoProcessor.from_pretrained(CLIP_MODEL_ID),
        CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL_ID, {
          dtype: 'q8',
        }),
      ]);
      return { processor, visionModel };
    })().catch((err) => {
      visionPromise = null;
      throw err;
    });
  }
  return visionPromise;
}

async function getTextResources(): Promise<TextResources> {
  if (!textPromise) {
    textPromise = (async () => {
      const [tokenizer, textModel] = await Promise.all([
        AutoTokenizer.from_pretrained(CLIP_MODEL_ID),
        CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL_ID, {
          dtype: 'q8',
        }),
      ]);
      return { tokenizer, textModel };
    })().catch((err) => {
      textPromise = null;
      throw err;
    });
  }
  return textPromise;
}

async function embedText(text: string): Promise<number[]> {
  const { tokenizer, textModel } = await getTextResources();
  const inputs = tokenizer([text], { padding: true, truncation: true });
  const output = await textModel(inputs);
  const raw = output.text_embeds?.data as ArrayLike<number> | undefined;
  if (!raw) {
    throw new Error('Gagal membuat vektor pencarian visual di peramban.');
  }
  return normalizeVector(raw);
}

async function getConceptEmbeddings(): Promise<
  Array<{ idLabel: string; vec: number[] }>
> {
  if (!conceptEmbeddingsPromise) {
    conceptEmbeddingsPromise = (async () => {
      const { tokenizer, textModel } = await getTextResources();
      const prompts = VISUAL_CONCEPT_BANK.map((c) => c.enPrompt);
      const inputs = tokenizer(prompts, { padding: true, truncation: true });
      const output = await textModel(inputs);
      const tensor = output.text_embeds;
      const dims = tensor?.dims as number[] | undefined;
      const data = tensor?.data as ArrayLike<number> | undefined;
      if (!data || !dims || dims.length < 2) {
        return [];
      }
      const dimSize = dims[1];
      return VISUAL_CONCEPT_BANK.map((concept, idx) => {
        const start = idx * dimSize;
        const slice = new Array<number>(dimSize);
        for (let j = 0; j < dimSize; j += 1) {
          slice[j] = data[start + j];
        }
        return {
          idLabel: concept.idLabel,
          vec: normalizeVector(slice),
        };
      });
    })().catch(() => {
      conceptEmbeddingsPromise = null;
      return [];
    });
  }
  return conceptEmbeddingsPromise;
}

function buildCaptionFromConcepts(
  imageVec: number[],
  concepts: Array<{ idLabel: string; vec: number[] }>
): { caption: string; keywords: string[] } {
  const scored = concepts
    .map((c) => ({ label: c.idLabel, score: dotProduct(imageVec, c.vec) }))
    .sort((a, b) => b.score - a.score);

  const top = scored.filter((s) => s.score >= 0.21).slice(0, 6);
  const picked = (top.length > 0 ? top : scored.slice(0, 4)).map((s) => s.label);
  const keywords = Array.from(new Set(picked));
  const caption =
    keywords.length > 0
      ? `Terlihat secara visual: ${keywords.join(', ')}.`
      : 'Foto visual terbaca oleh AI peramban.';

  return { caption, keywords };
}

/**
 * Reads photos ONCE directly in the browser using CLIP Vision ONNX/WASM, storing
 * compact 512-dim visual embeddings and Indonesian visual concepts in IndexedDB.
 */
export async function analyzePhotosLocally(
  token: string,
  photosToAnalyze: PhotoMetadata[],
  onProgress: (processed: number, total: number) => void,
  onBatchComplete: (updated: PhotoMetadata[]) => Promise<void>,
  signal?: AbortSignal
): Promise<PhotoMetadata[]> {
  const pendingPhotos = photosToAnalyze.filter(
    (p) => !p.aiEmbedding || p.aiEmbedding.length === 0
  );
  const total = pendingPhotos.length;
  if (total === 0) return [];

  const [{ processor, visionModel }, conceptEmbeddings] = await Promise.all([
    getVisionResources(),
    getConceptEmbeddings(),
  ]);

  const allUpdated: PhotoMetadata[] = [];
  const LOCAL_BATCH = 4;
  let processed = 0;

  for (let i = 0; i < pendingPhotos.length; i += LOCAL_BATCH) {
    if (signal?.aborted) break;
    const batch = pendingPhotos.slice(i, i + LOCAL_BATCH);
    const updatedBatch: PhotoMetadata[] = [];
    const nowIso = new Date().toISOString();

    for (const photo of batch) {
      if (signal?.aborted) break;
      try {
        const objectUrl = await fetchDriveImageBlobUrl(token, photo.driveFileId);
        const image = await RawImage.fromURL(objectUrl);
        const inputs = await processor(image);
        const output = await visionModel(inputs);
        const rawEmbed = output.image_embeds?.data as ArrayLike<number> | undefined;
        if (rawEmbed) {
          const aiEmbedding = normalizeVector(rawEmbed);
          const { caption, keywords } = buildCaptionFromConcepts(
            aiEmbedding,
            conceptEmbeddings
          );
          updatedBatch.push({
            ...photo,
            aiEmbedding,
            aiCaption: photo.aiCaption || caption,
            aiKeywords:
              photo.aiKeywords && photo.aiKeywords.length > 0
                ? photo.aiKeywords
                : keywords,
            aiAnalyzedAt: photo.aiAnalyzedAt || nowIso,
          });
        }
      } catch (err: unknown) {
        if (err instanceof DriveAuthError) throw err;
        // Skip unreadable individual image without halting batch
      }
      processed += 1;
      onProgress(processed, total);
    }

    if (updatedBatch.length > 0) {
      await onBatchComplete(updatedBatch);
      allUpdated.push(...updatedBatch);
    }
  }

  return allUpdated;
}

/**
 * Searches analyzed photos directly in the browser using CLIP semantic visual similarity
 * (plus caption/keyword fallback for photos previously indexed on the server).
 */
export async function searchPhotosLocally(
  query: string,
  analyzedPhotos: PhotoMetadata[]
): Promise<AiAgentSearchResult> {
  const cleanQuery = query.trim();
  const englishVisualPrompt = translateVisualQueryToEnglish(cleanQuery);

  const photosWithEmbeddings = analyzedPhotos.filter(
    (p) => Array.isArray(p.aiEmbedding) && p.aiEmbedding.length > 0
  );

  const queryVec =
    photosWithEmbeddings.length > 0 ? await embedText(englishVisualPrompt) : null;

  const queryTokens = cleanQuery
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !INDONESIAN_FILLERS.has(t));

  const scored: Array<{
    photo: PhotoMetadata;
    score: number;
    viaEmbedding: boolean;
  }> = [];

  for (const photo of analyzedPhotos) {
    if (queryVec && photo.aiEmbedding && photo.aiEmbedding.length > 0) {
      const sim = dotProduct(queryVec, photo.aiEmbedding);
      scored.push({ photo, score: sim, viaEmbedding: true });
    } else {
      // Visual-caption text fallback (never filename/folder tags)
      const visualText = `${photo.aiCaption || ''} ${(photo.aiKeywords || []).join(' ')}`.toLowerCase();
      let hits = 0;
      for (const token of queryTokens) {
        if (visualText.includes(token)) hits += 1;
      }
      if (hits > 0 && queryTokens.length > 0) {
        scored.push({
          photo,
          score: 0.22 + (hits / queryTokens.length) * 0.1,
          viaEmbedding: false,
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const topScore = scored[0]?.score ?? 0;
  const minThreshold = Math.max(0.215, topScore * 0.85);
  const selected = scored
    .filter((entry) => entry.score >= minThreshold)
    .slice(0, 36);

  const matches: AiSearchMatch[] = selected.map((entry, idx) => {
    const isHigh = idx < 6 || entry.score >= Math.max(0.25, topScore * 0.92);
    const visualTags = (entry.photo.aiKeywords || []).slice(0, 3).join(', ');
    const visualReason = visualTags
      ? `Cocok secara visual dengan "${cleanQuery}" (${visualTags}).`
      : `Memiliki kemiripan visual tinggi dengan deskripsi "${cleanQuery}".`;

    return {
      photoId: entry.photo.id,
      confidence: isHigh ? 'high' : 'medium',
      visualReason,
    };
  });

  const reply =
    matches.length > 0
      ? `Ditemukan ${matches.length} foto yang cocok secara visual untuk "${cleanQuery}" (diproses langsung di peramban).`
      : `Belum ditemukan foto dengan kecocokan visual tinggi untuk "${cleanQuery}". Coba deskripsi visual lain seperti objek, warna, atau lokasi.`;

  return {
    query: cleanQuery,
    reply,
    matches,
    fromCache: false,
    cachedAt: new Date().toISOString(),
    aiEngine: 'browser',
  };
}
