import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
} from '@huggingface/transformers';
import {
  AiAgentSearchResult,
  AiSearchMatch,
  FinalVerificationAnswer,
  PhotoMetadata,
  PhotoQueryEvaluationCacheEntry,
  QueryRequirement,
  RequirementEvaluation,
  RequirementStatus,
} from '../types/drivesnap';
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
  { idLabel: 'jembatan besi merah (Ampera)', enPrompt: 'a photo of a large bright red steel truss bridge over a river' },
  { idLabel: 'jembatan', enPrompt: 'a photo of a bridge or viaduct overpass' },
  { idLabel: 'stasiun / peron', enPrompt: 'a photo inside or outside a train station platform' },
  { idLabel: 'petugas berseragam', enPrompt: 'a photo of uniformed staff officers or security personnel' },
  { idLabel: 'helm keselamatan', enPrompt: 'a photo of workers wearing safety helmets or hard hats' },
  { idLabel: 'rompi keselamatan', enPrompt: 'a photo of workers wearing high visibility safety vests' },
  { idLabel: 'sepatu bot kerja', enPrompt: 'a photo showing workers wearing yellow or safety boots' },
  { idLabel: 'pekerja teknis / perawatan', enPrompt: 'a photo of technicians doing maintenance repair or climbing work' },
  { idLabel: 'penumpang', enPrompt: 'a photo of commuters or passengers waiting or riding a train' },
  { idLabel: 'rombongan / banyak orang', enPrompt: 'a photo of a group of people or crowd gathering' },
  { idLabel: 'anak-anak / pelajar', enPrompt: 'a photo of children or school students on an educational tour' },
  { idLabel: 'pejabat / tamu resmi', enPrompt: 'a photo of officials or executives in formal shirts or suits' },
  { idLabel: 'foto bersama', enPrompt: 'a group photo of people posing together smiling at the camera' },
  { idLabel: 'rapat / diskusi / sambutan', enPrompt: 'a photo of people speaking in a meeting or presentation' },
  { idLabel: 'kendaraan / bus / mobil', enPrompt: 'a photo showing a car bus van or shuttle vehicle' },
  { idLabel: 'pemandangan udara / kompleks bangunan', enPrompt: 'an aerial drone view of buildings depot tracks and trees' },
  { idLabel: 'warna merah', enPrompt: 'a photo featuring prominent red structure or red vehicle' },
  { idLabel: 'warna kuning', enPrompt: 'a photo featuring prominent yellow color' },
  { idLabel: 'warna biru', enPrompt: 'a photo featuring prominent blue color' },
  { idLabel: 'warna putih', enPrompt: 'a photo featuring prominent white clothing or surfaces' },
  { idLabel: 'luar ruangan / siang hari', enPrompt: 'an outdoor daytime photograph under open sky' },
  { idLabel: 'dalam ruangan / gedung', enPrompt: 'an indoor photograph inside a building room or station hall' },
  { idLabel: 'malam hari', enPrompt: 'a nighttime or evening photograph with artificial lights' },
  { idLabel: 'pohon / taman', enPrompt: 'a photo with green trees plants or outdoor park' },
];

const COLOR_MAP: Record<string, { en: string; id: string; altNeg: string }> = {
  merah: { en: 'bright red', id: 'merah', altNeg: 'gray concrete, white, blue, or unpainted steel' },
  kuning: { en: 'bright yellow', id: 'kuning', altNeg: 'black, white, dark brown, or blue' },
  putih: { en: 'white', id: 'putih', altNeg: 'dark black, navy blue, or red' },
  biru: { en: 'blue', id: 'biru', altNeg: 'red, yellow, or brown' },
  hijau: { en: 'green', id: 'hijau', altNeg: 'gray concrete or red' },
  hitam: { en: 'black', id: 'hitam', altNeg: 'white or bright yellow' },
  oranye: { en: 'orange', id: 'oranye', altNeg: 'white, gray, or dark blue' },
  jingga: { en: 'orange', id: 'oranye', altNeg: 'white, gray, or dark blue' },
  abu: { en: 'gray', id: 'abu-abu', altNeg: 'bright red or yellow' },
};

const OBJECT_MAP: Array<{
  pattern: RegExp;
  idLabel: string;
  deskripsi: string;
  en: string;
  neg: string[];
}> = [
  {
    pattern: /\b(kereta(?:\s+api)?|lrt|gerbong)\b/i,
    idLabel: 'kereta LRT',
    deskripsi: 'Ada kereta (LRT/kereta api) yang terlihat jelas',
    en: 'a light rail transit train or commuter passenger train',
    neg: [
      'an aerial view of empty railway tracks and buildings with no train',
      'a group of people standing indoors or outdoors with no train visible',
    ],
  },
  {
    pattern: /\bjembatan\b/i,
    idLabel: 'jembatan',
    deskripsi: 'Ada jembatan yang terlihat jelas',
    en: 'a large steel truss bridge or river crossing bridge structure',
    neg: [
      'a concrete elevated railway track viaduct with no bridge truss',
      'an aerial view of buildings, depot yard, and trees without a bridge',
      'an indoor station platform room with no bridge',
    ],
  },
  {
    pattern: /\b(stasiun|peron)\b/i,
    idLabel: 'stasiun / peron',
    deskripsi: 'Terlihat area stasiun atau peron kereta',
    en: 'a train station platform waiting area or station interior',
    neg: [
      'an outdoor construction site or bridge far from any station platform',
      'an aerial view of buildings and trees from high above',
    ],
  },
  {
    pattern: /\bpetugas\b/i,
    idLabel: 'petugas',
    deskripsi: 'Ada petugas atau pekerja berseragam yang terlihat jelas',
    en: 'uniformed transit officers workers or security staff',
    neg: [
      'an empty train or landscape with no uniformed officers visible',
      'tourists or school children without uniformed workers',
    ],
  },
  {
    pattern: /\bhelm\b/i,
    idLabel: 'helm',
    deskripsi: 'Terlihat orang memakai helm keselamatan',
    en: 'people wearing safety helmets or hard hats on their heads',
    neg: [
      'people bareheaded or wearing regular caps without safety helmets',
      'a train or empty building with no people wearing helmets',
    ],
  },
  {
    pattern: /\brompi\b/i,
    idLabel: 'rompi',
    deskripsi: 'Terlihat orang memakai rompi',
    en: 'people wearing high-visibility vests or safety vests',
    neg: ['people wearing plain shirts or suits without vests'],
  },
  {
    pattern: /\bsepatu(?:\s+bot)?\b|\bbot\b/i,
    idLabel: 'sepatu bot',
    deskripsi: 'Terlihat sepatu atau sepatu bot yang dikenakan',
    en: 'people wearing safety boots or prominent shoes visible in the frame',
    neg: [
      'close-up portraits cropped above the waist showing no shoes or boots',
      'a train or bridge scene with no footwear visible',
    ],
  },
  {
    pattern: /\bpenumpang\b/i,
    idLabel: 'penumpang',
    deskripsi: 'Ada penumpang di foto',
    en: 'commuters or passengers waiting on a platform or sitting inside a train',
    neg: ['empty station or empty tracks with no passengers'],
  },
  {
    pattern: /\b(rombongan|pejabat)\b/i,
    idLabel: 'rombongan pejabat',
    deskripsi: 'Ada rombongan orang atau pejabat berpakaian resmi',
    en: 'a group of officials executives or delegation in formal attire',
    neg: [
      'a single train exterior with no group of people visible',
      'construction workers climbing ropes with no delegation',
    ],
  },
  {
    pattern: /\b(kendaraan|mobil|bus|feeder)\b/i,
    idLabel: 'kendaraan',
    deskripsi: 'Terlihat kendaraan (bus, mobil, atau minibus feeder)',
    en: 'a motor vehicle shuttle van bus or car parked or on a road',
    neg: ['people standing indoors with no road vehicle visible'],
  },
  {
    pattern: /\b(anak(?:-anak)?|siswa|pelajar|edutrip)\b/i,
    idLabel: 'anak / pelajar',
    deskripsi: 'Terlihat anak-anak atau pelajar',
    en: 'children or school students on an educational tour group',
    neg: ['adult officers or workers only with no children or students'],
  },
  {
    pattern: /\b(rapat|diskusi|sambutan)\b/i,
    idLabel: 'rapat / sambutan',
    deskripsi: 'Terlihat suasana rapat, diskusi, atau sambutan',
    en: 'people in a meeting conference or speaking into a microphone',
    neg: ['an outdoor train crossing tracks with no meeting'],
  },
  {
    pattern: /\blapangan\b/i,
    idLabel: 'area lapangan terbuka',
    deskripsi: 'Foto diambil di area lapangan atau luar ruangan terbuka',
    en: 'an outdoor open yard field or construction site outdoors',
    neg: ['an indoor office room or enclosed station hallway'],
  },
  {
    pattern: /\btersenyum\b|\bsenyum\b/i,
    idLabel: 'tersenyum',
    deskripsi: 'Terlihat orang tersenyum di foto',
    en: 'smiling happy people facing the camera or interacting warmly',
    neg: ['empty landscape or distant workers facing away'],
  },
];

const ID_TO_EN_PHRASES: Array<[RegExp, string]> = [
  [/\blrt\b/g, 'light rail transit train'],
  [/\bkereta(?:\s+api)?\b/g, 'train railway locomotive'],
  [/\bjembatan\b/g, 'bridge viaduct'],
  [/\bampera\b/g, 'red steel truss bridge'],
  [/\bstasiun\b/g, 'train station'],
  [/\bperon\b/g, 'station platform'],
  [/\bpetugas\b/g, 'uniformed officer staff worker'],
  [/\bhelm\b/g, 'safety helmet hard hat'],
  [/\bsepatu\b|\bbot\b/g, 'safety boots shoes'],
  [/\bpenumpang\b/g, 'passengers commuters'],
  [/\bpejabat\b/g, 'officials executives formal attire'],
  [/\brombongan\b/g, 'group delegation'],
  [/\bkendaraan\b|\bfeeder\b|\bbus\b|\bmobil\b/g, 'vehicle van bus car'],
  [/\bmelintasi\b|\bmelewati\b/g, 'crossing passing over'],
  [/\bmerah\b/g, 'bright red'],
  [/\bkuning\b/g, 'bright yellow'],
  [/\bputih\b/g, 'white'],
  [/\bbiru\b/g, 'blue'],
  [/\bhijau\b/g, 'green'],
  [/\bhitam\b/g, 'black'],
  [/\blapangan\b/g, 'outdoor yard field'],
  [/\btersenyum\b/g, 'smiling happy'],
  [/\banak(?:-anak)?\b|\bedutrip\b|\bsiswa\b/g, 'children students tour group'],
  [/\bmalam\b/g, 'nighttime evening lights'],
  [/\bsiang\b|\bsore\b/g, 'daytime outdoor'],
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
  'itu',
  'tersebut',
  'secara',
  'jelas',
]);

export interface LocalRequirementSpec extends QueryRequirement {
  positivePrompts: string[];
  negativePrompts: string[];
}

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

function translateToEnglishPrompt(text: string): string {
  let normalized = text
    .toLowerCase()
    .replace(/\bberhelm\b/g, 'helm')
    .replace(/\bberrompi\b/g, 'rompi')
    .replace(/\bberseragam\b/g, 'petugas')
    .replace(/\bberwarna\b/g, 'warna');

  const chunks: string[] = [];
  for (const [pattern, en] of ID_TO_EN_PHRASES) {
    if (pattern.test(normalized)) {
      chunks.push(en);
      normalized = normalized.replace(pattern, ' ');
    }
  }
  const leftovers = normalized
    .split(/\s+/)
    .map((t) => t.replace(/[^\w-]/g, ''))
    .filter((t) => t.length >= 2 && !INDONESIAN_FILLERS.has(t));

  const joined = [...chunks, ...leftovers].join(' ').trim();
  return joined ? `a photo of ${joined}` : `a photo of ${text}`;
}

/**
 * Stage 1 (In-browser fallback): Breaks user query into strict measurable
 * visual requirements with bound object-attribute contrast prompts.
 */
export function decomposeQueryLocally(query: string): LocalRequirementSpec[] {
  const normalized = query
    .trim()
    .toLowerCase()
    .replace(/\bberhelm\b/g, 'helm')
    .replace(/\bberrompi\b/g, 'rompi')
    .replace(/\bberseragam\b/g, 'petugas')
    .replace(/\bsepatu\s+bot\b/g, 'sepatu bot');

  const reqs: LocalRequirementSpec[] = [];
  let idx = 1;
  const pushReq = (
    deskripsi: string,
    tingkat: 'wajib' | 'opsional',
    positivePrompts: string[],
    negativePrompts: string[]
  ) => {
    reqs.push({
      id: `s${idx++}`,
      deskripsi,
      tingkat,
      positivePrompts,
      negativePrompts,
    });
  };

  // 1. Detect objects explicitly present in the query
  const matchedObjects: Array<(typeof OBJECT_MAP)[number]> = [];
  for (const obj of OBJECT_MAP) {
    if (obj.pattern.test(normalized)) {
      matchedObjects.push(obj);
      pushReq(obj.deskripsi, 'wajib', [`a photo of ${obj.en}`], obj.neg);
    }
  }

  // 2. Detect bound object + color patterns (e.g., "jembatan berwarna merah", "helm putih", "sepatu kuning", "kendaraan merah")
  const colorEntries = Object.entries(COLOR_MAP);
  const handledColorWords = new Set<string>();

  for (const obj of matchedObjects) {
    for (const [colorId, colorInfo] of colorEntries) {
      const boundRegex = new RegExp(
        `${obj.pattern.source}(?:\\s+\\w+){0,2}\\s+(?:berwarna\\s+|warna\\s+)?${colorId}\\b`,
        'i'
      );
      if (boundRegex.test(normalized)) {
        handledColorWords.add(colorId);
        pushReq(
          `${obj.idLabel[0].toUpperCase()}${obj.idLabel.slice(1)} tersebut berwarna ${colorInfo.id}`,
          'wajib',
          [
            `a photo of a ${colorInfo.en} ${obj.en}`,
            `a clear close or wide view featuring ${colorInfo.en} ${obj.en}`,
          ],
          [
            `a photo of ${obj.en} that is ${colorInfo.altNeg} with no ${colorInfo.en} ${obj.idLabel}`,
            `a photo with ${colorInfo.en} color only on an unrelated roof, shirt, or sign without a ${colorInfo.en} ${obj.en}`,
            'an aerial view of gray depot buildings and empty railway tracks',
          ]
        );
      }
    }
  }

  // Unbound colors mentioned in query
  for (const [colorId, colorInfo] of colorEntries) {
    if (handledColorWords.has(colorId)) continue;
    const colorRegex = new RegExp(`\\b${colorId}\\b`, 'i');
    if (colorRegex.test(normalized)) {
      pushReq(
        `Terlihat elemen berwarna ${colorInfo.id} sesuai deskripsi`,
        'wajib',
        [`a photo prominently showing ${colorInfo.en}`],
        [`a photo dominated by ${colorInfo.altNeg} without ${colorInfo.en}`]
      );
    }
  }

  // 3. Detect explicit spatial/action relations
  if (
    /\b(melintasi|melewati|di\s+atas)\b/i.test(normalized) &&
    /\bjembatan\b/i.test(normalized) &&
    /\b(kereta|lrt)\b/i.test(normalized)
  ) {
    const hasRedBridge = /\bmerah\b/i.test(normalized);
    pushReq(
      hasRedBridge
        ? 'Kereta berada di atas, di samping, atau sedang melewati jembatan merah itu'
        : 'Kereta berada di atas atau sedang melewati jembatan itu',
      'wajib',
      [
        hasRedBridge
          ? 'a passenger train crossing next to or in front of a prominent red steel bridge'
          : 'a passenger train crossing over a bridge',
      ],
      [
        'a train on a plain gray concrete elevated viaduct with no red bridge',
        'an aerial drone photograph of depot buildings and empty train tracks',
        'an empty station or people indoors without a train and bridge together',
      ]
    );
  } else if (/\bdi\s+depan\b/i.test(normalized) && matchedObjects.length >= 2) {
    const enPhrase = translateToEnglishPrompt(query);
    pushReq(
      `Terlihat posisi objek sesuai relasi "${query.trim()}"`,
      'wajib',
      [enPhrase],
      ['objects appearing separately without the requested grouping or scene']
    );
  }

  // 4. Optional time/atmosphere requirements
  if (/\b(siang|pagi|cerah)\b/i.test(normalized)) {
    pushReq(
      'Suasana siang hari atau cerah',
      'opsional',
      ['an outdoor daytime sunny photograph'],
      ['a dark nighttime indoor photograph']
    );
  } else if (/\b(malam|gelap)\b/i.test(normalized)) {
    pushReq(
      'Suasana malam hari',
      'opsional',
      ['a nighttime photograph with lights'],
      ['a bright daytime sunny photograph']
    );
  }

  // 5. Fallback if query didn't match known object keywords
  if (reqs.length === 0) {
    const enPrompt = translateToEnglishPrompt(query);
    pushReq(
      `Terlihat jelas di foto: "${query.trim()}"`,
      'wajib',
      [enPrompt],
      [
        'an unrelated indoor office meeting with no matching subject',
        'an unrelated landscape or empty railway tracks',
      ]
    );
  }

  return reqs;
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

async function embedTextBatch(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const { tokenizer, textModel } = await getTextResources();
  const inputs = tokenizer(texts, { padding: true, truncation: true });
  const output = await textModel(inputs);
  const tensor = output.text_embeds;
  const dims = tensor?.dims as number[] | undefined;
  const data = tensor?.data as ArrayLike<number> | undefined;
  if (!data || !dims || dims.length < 2) {
    throw new Error('Gagal membuat vektor pencocokan visual di peramban.');
  }
  const dimSize = dims[1];
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += 1) {
    const start = i * dimSize;
    const slice = new Array<number>(dimSize);
    for (let j = 0; j < dimSize; j += 1) {
      slice[j] = data[start + j];
    }
    vectors.push(normalizeVector(slice));
  }
  return vectors;
}

async function getConceptEmbeddings(): Promise<
  Array<{ idLabel: string; vec: number[] }>
> {
  if (!conceptEmbeddingsPromise) {
    conceptEmbeddingsPromise = (async () => {
      const prompts = VISUAL_CONCEPT_BANK.map((c) => c.enPrompt);
      const vectors = await embedTextBatch(prompts);
      return VISUAL_CONCEPT_BANK.map((concept, idx) => ({
        idLabel: concept.idLabel,
        vec: vectors[idx],
      }));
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
      ? `Terlihat di foto: ${keywords.slice(0, 4).join(', ')}.`
      : 'Foto dokumentasi terbaca oleh AI peramban.';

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
 * Evaluates and verifies photos across Stage 2 (strict requirement scoring) and
 * Stage 3 (final binary verification) directly in-browser, returning cacheable entries.
 */
export async function evaluatePhotosThreeStageLocally(
  userId: string,
  normalizedQuery: string,
  rawQuery: string,
  specs: LocalRequirementSpec[],
  photosToEvaluate: PhotoMetadata[]
): Promise<PhotoQueryEvaluationCacheEntry[]> {
  if (photosToEvaluate.length === 0) return [];

  // Batch embed all positive/negative requirement prompts + compound Stage 3 prompt
  const allPrompts: string[] = [];
  const reqRanges: Array<{
    posStart: number;
    posLen: number;
    negStart: number;
    negLen: number;
  }> = [];

  for (const spec of specs) {
    const posStart = allPrompts.length;
    allPrompts.push(...spec.positivePrompts);
    const negStart = allPrompts.length;
    allPrompts.push(...spec.negativePrompts);
    reqRanges.push({
      posStart,
      posLen: spec.positivePrompts.length,
      negStart,
      negLen: spec.negativePrompts.length,
    });
  }

  const compoundPromptIdx = allPrompts.length;
  allPrompts.push(translateToEnglishPrompt(rawQuery));

  const distractorStart = allPrompts.length;
  const hardGeneralDistractors = [
    'an aerial drone view of buildings, depot tracks, and trees with no matching scene',
    'a train on plain gray concrete tracks without any red bridge',
    'an indoor office meeting room without outdoor elements',
  ];
  allPrompts.push(...hardGeneralDistractors);

  const [promptVecs, conceptEmbeddings] = await Promise.all([
    embedTextBatch(allPrompts),
    getConceptEmbeddings(),
  ]);

  const compoundVec = promptVecs[compoundPromptIdx];
  const generalDistractorVecs = promptVecs.slice(distractorStart);
  const nowIso = new Date().toISOString();
  const entries: PhotoQueryEvaluationCacheEntry[] = [];

  for (const photo of photosToEvaluate) {
    const imgVec = photo.aiEmbedding;
    const visualTags = (photo.aiKeywords || []).slice(0, 4);
    const deskripsiFoto =
      photo.aiCaption && !photo.aiCaption.startsWith('Cocok secara visual')
        ? photo.aiCaption
        : visualTags.length > 0
          ? `Foto menampilkan ${visualTags.join(', ')}.`
          : 'Foto dokumentasi.';

    if (!imgVec || imgVec.length === 0) {
      // Text fallback for photos analyzed on server without local embeddings
      const haystack = `${photo.aiCaption || ''} ${(photo.aiKeywords || []).join(' ')}`.toLowerCase();
      let hasFailed = false;
      let hasUnclear = false;
      let skor = 100;
      const penilaian: RequirementEvaluation[] = specs.map((spec) => {
        const keywords = spec.deskripsi
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length >= 3 && !INDONESIAN_FILLERS.has(w));
        const hits = keywords.filter((w) => haystack.includes(w)).length;
        let status: RequirementStatus = 'tidak_terpenuhi';
        if (keywords.length > 0 && hits >= Math.ceil(keywords.length * 0.5)) {
          status = 'terpenuhi';
        } else if (hits > 0) {
          status = 'tidak_jelas';
        }
        if (spec.tingkat === 'wajib') {
          if (status === 'tidak_terpenuhi') hasFailed = true;
          else if (status === 'tidak_jelas') {
            hasUnclear = true;
            skor -= 30;
          }
        } else if (status !== 'terpenuhi') {
          skor -= 10;
        }
        return {
          id: spec.id,
          status,
          bukti:
            status === 'terpenuhi'
              ? `Terverifikasi pada deskripsi visual foto (${photo.aiCaption || ''}).`
              : `Tidak terlihat pada deskripsi visual foto (${photo.aiCaption || 'tidak tersedia'}).`,
        };
      });
      if (hasFailed) skor = 0;
      else skor = Math.max(0, skor);

      const cocok = !hasFailed && !hasUnclear && skor >= 80;
      const failedReq = specs.find(
        (s, i) => s.tingkat === 'wajib' && penilaian[i]?.status !== 'terpenuhi'
      );
      const alasanSingkat = cocok
        ? `Memenuhi seluruh syarat: ${specs.map((s) => s.deskripsi).join('; ')}.`
        : `Tidak memenuhi syarat "${failedReq?.deskripsi || specs[0]?.deskripsi}".`;

      entries.push({
        evalKey: `${userId}::${normalizedQuery}::${photo.id}`,
        userId,
        normalizedQuery,
        photoId: photo.id,
        penilaian,
        deskripsiFoto,
        skor,
        cocok,
        alasanSingkat,
        hasUnclearMandatory: hasUnclear,
        passedFinalVerification: cocok,
        aiEngine: 'browser',
        createdAt: nowIso,
      });
      continue;
    }

    // Identify dominant visual concept on this photo for honest negative evidence
    const topConcepts = conceptEmbeddings
      .map((c) => ({ label: c.idLabel, sim: dotProduct(imgVec, c.vec) }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 3)
      .map((c) => c.label);

    let skor = 100;
    let hasFailedMandatory = false;
    let hasUnclearMandatory = false;
    let totalMargin = 0;

    const penilaian: RequirementEvaluation[] = specs.map((spec, sIdx) => {
      const range = reqRanges[sIdx];
      let maxPos = -1;
      for (let p = 0; p < range.posLen; p += 1) {
        maxPos = Math.max(maxPos, dotProduct(imgVec, promptVecs[range.posStart + p]));
      }
      let maxNeg = -1;
      for (let n = 0; n < range.negLen; n += 1) {
        maxNeg = Math.max(maxNeg, dotProduct(imgVec, promptVecs[range.negStart + n]));
      }

      const margin = maxPos - maxNeg;
      totalMargin += margin;
      const prob = 1 / (1 + Math.exp(-(margin * 45)));

      let status: RequirementStatus;
      if (maxPos >= 0.215 && margin >= 0.008 && prob >= 0.57) {
        status = 'terpenuhi';
      } else if (maxPos >= 0.198 && margin >= -0.006 && prob >= 0.43) {
        status = 'tidak_jelas';
      } else {
        status = 'tidak_terpenuhi';
      }

      if (spec.tingkat === 'wajib') {
        if (status === 'tidak_terpenuhi') {
          hasFailedMandatory = true;
        } else if (status === 'tidak_jelas') {
          hasUnclearMandatory = true;
          skor -= 30;
        }
      } else if (status !== 'terpenuhi') {
        skor -= 10;
      }

      const observed = topConcepts.join(', ') || 'objek lain';
      const bukti =
        status === 'terpenuhi'
          ? `Terlihat jelas unsur visual yang sesuai (${observed}).`
          : status === 'tidak_jelas'
            ? `Syarat ini kurang tegas atau tertutup pada foto (yang terlihat: ${observed}).`
            : `Syarat tidak terlihat; foto lebih menunjukkan ${observed}.`;

      return { id: spec.id, status, bukti };
    });

    if (hasFailedMandatory) {
      skor = 0;
    } else {
      // Bonus/precision differentiation within 80–100 based on visual clarity margin
      const avgMargin = totalMargin / Math.max(1, specs.length);
      const clarityAdjust = Math.min(0, Math.round((avgMargin - 0.025) * 200));
      skor = Math.max(hasUnclearMandatory ? 0 : 80, Math.min(100, skor + clarityAdjust));
    }

    const cocok = !hasFailedMandatory && !hasUnclearMandatory && skor >= 80;

    // Stage 3: Final verification against compound prompt + general distractors
    let passedFinalVerification = false;
    let verifikasiAkhir: FinalVerificationAnswer[] | undefined;

    if (cocok) {
      const compoundSim = dotProduct(imgVec, compoundVec);
      const maxDistractorSim = Math.max(
        ...generalDistractorVecs.map((d) => dotProduct(imgVec, d))
      );
      const finalMargin = compoundSim - maxDistractorSim;
      const compoundPass = compoundSim >= 0.22 && finalMargin >= 0.006;

      verifikasiAkhir = specs
        .filter((s) => s.tingkat === 'wajib')
        .map((s, idx) => {
          const ev = penilaian.find((p) => p.id === s.id);
          const ans: 'YA' | 'TIDAK' =
            ev?.status === 'terpenuhi' && compoundPass ? 'YA' : 'TIDAK';
          return {
            pertanyaan: `Apakah terlihat jelas: ${s.deskripsi}?`,
            jawaban: ans,
            alasan:
              ans === 'YA'
                ? ev?.bukti || 'Syarat visual terkonfirmasi jelas.'
                : idx === 0
                  ? `Kombinasi visual foto lebih condong ke ${topConcepts.join(', ')}.`
                  : ev?.bukti || 'Bukti visual belum cukup kuat.',
          };
        });

      passedFinalVerification =
        verifikasiAkhir.length > 0 &&
        verifikasiAkhir.every((v) => v.jawaban === 'YA');
    }

    const failedSpec = specs.find(
      (s, i) => s.tingkat === 'wajib' && penilaian[i]?.status !== 'terpenuhi'
    );
    const alasanSingkat =
      cocok && passedFinalVerification
        ? `Semua syarat terpenuhi (${topConcepts.slice(0, 3).join(', ')}).`
        : failedSpec
          ? `Gagal di syarat: ${failedSpec.deskripsi} (terlihat ${topConcepts.slice(0, 2).join(', ')}).`
          : `Tidak lolos verifikasi akhir untuk "${rawQuery}".`;

    entries.push({
      evalKey: `${userId}::${normalizedQuery}::${photo.id}`,
      userId,
      normalizedQuery,
      photoId: photo.id,
      penilaian,
      deskripsiFoto,
      skor: passedFinalVerification ? skor : cocok ? Math.min(75, skor) : skor,
      cocok: cocok && passedFinalVerification,
      alasanSingkat,
      hasUnclearMandatory,
      verifikasiAkhir,
      passedFinalVerification,
      aiEngine: 'browser',
      createdAt: nowIso,
    });
  }

  return entries;
}

/**
 * Convenience wrapper for standalone local 3-stage search.
 */
export async function searchPhotosLocally(
  userId: string,
  normalizedQuery: string,
  query: string,
  analyzedPhotos: PhotoMetadata[]
): Promise<{
  result: AiAgentSearchResult;
  evalEntries: PhotoQueryEvaluationCacheEntry[];
}> {
  const specs = decomposeQueryLocally(query);
  const evalEntries = await evaluatePhotosThreeStageLocally(
    userId,
    normalizedQuery,
    query,
    specs,
    analyzedPhotos
  );

  const buildMatch = (e: PhotoQueryEvaluationCacheEntry): AiSearchMatch => ({
    photoId: e.photoId,
    confidence: e.skor >= 90 ? 'high' : 'medium',
    visualReason: e.alasanSingkat,
    skor: e.skor,
    deskripsiFoto: e.deskripsiFoto,
    alasanSingkat: e.alasanSingkat,
    penilaian: e.penilaian,
    verifikasiAkhir: e.verifikasiAkhir,
  });

  const verifiedMatches = evalEntries
    .filter((e) => e.cocok && e.passedFinalVerification)
    .sort((a, b) => b.skor - a.skor)
    .map(buildMatch);

  const uncertainMatches = evalEntries
    .filter((e) => !e.cocok && e.hasUnclearMandatory && e.skor >= 40)
    .sort((a, b) => b.skor - a.skor)
    .slice(0, 12)
    .map(buildMatch);

  const reply =
    verifiedMatches.length > 0
      ? `Ditemukan ${verifiedMatches.length} foto yang lolos semua syarat visual dan verifikasi akhir untuk "${query}" (AI peramban).`
      : `Tidak ada foto yang memenuhi seluruh syarat wajib untuk "${query}".`;

  return {
    evalEntries,
    result: {
      query,
      reply,
      matches: verifiedMatches,
      uncertainMatches,
      syarat: specs,
      fromCache: false,
      cachedAt: new Date().toISOString(),
      aiEngine: 'browser',
    },
  };
}
