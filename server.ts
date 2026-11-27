import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GEMINI_MODEL = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY belum tersedia. Periksa konfigurasi Secrets pada panel pengaturan.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getHttpErrorInfo(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return {
      status: 403,
      message:
        'Kunci API Gemini tidak valid atau belum memiliki izin. Periksa pengaturan Secrets Anda.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message:
        'Layanan AI sedang sibuk (batas permintaan tercapai). Tunggu sebentar lalu coba lagi.',
    };
  }
  if (lower.includes('gemini_api_key')) {
    return { status: 500, message: rawMessage };
  }
  return {
    status: 500,
    message: rawMessage || 'Terjadi gangguan saat memproses permintaan AI.',
  };
}

interface AnalyzeImageInput {
  id: string;
  base64: string;
  mimeType?: string;
}

interface AnalyzedImageResult {
  id: string;
  caption: string;
  keywords: string[];
}

interface AgentCatalogItem {
  id: string;
  aiCaption: string;
  aiKeywords: string[];
  orientation: string;
  takenAt: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.post('/api/ai/analyze-batch', async (req, res) => {
    try {
      const images = req.body?.images as AnalyzeImageInput[] | undefined;
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: 'Daftar gambar tidak boleh kosong.' });
      }
      if (images.length > 8) {
        return res.status(400).json({ error: 'Maksimal 8 foto per batch analisis.' });
      }

      const validImages = images.filter(
        (img) =>
          img &&
          typeof img.id === 'string' &&
          typeof img.base64 === 'string' &&
          img.base64.length > 20
      );

      if (validImages.length === 0) {
        return res.status(400).json({ error: 'Format gambar untuk analisis tidak valid.' });
      }

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      for (const img of validImages) {
        parts.push({ text: `Foto ID: ${img.id}` });
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.base64,
          },
        });
      }

      parts.push({
        text: 'Deskripsikan isi visual setiap foto di atas secara detail dalam Bahasa Indonesia.',
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Anda adalah analis visual arsip foto berbahasa Indonesia. Untuk setiap foto, amati hanya apa yang benar-benar terlihat di gambar: objek utama, orang (jumlah, pakaian, warna baju/rompi/helm/sepatu, ekspresi), kendaraan (misalnya kereta LRT, bus, feeder), bangunan/lokasi (jembatan, stasiun, peron, ruangan, lapangan), aktivitas, warna dominan, pencahayaan (siang/sore/malam), serta tulisan yang terlihat jelas di foto. Tulis "caption" 2-3 kalimat ringkas dan akurat dalam Bahasa Indonesia, serta "keywords" berisi 6-12 kata kunci visual Bahasa Indonesia.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: {
                  type: Type.STRING,
                  description: 'Exact Foto ID provided above the image.',
                },
                caption: {
                  type: Type.STRING,
                  description: 'Detailed Indonesian visual description of what appears in the photo.',
                },
                keywords: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Visual keywords in Indonesian describing objects, colors, actions, and setting.',
                },
              },
              required: ['id', 'caption', 'keywords'],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText) as AnalyzedImageResult[];
      return res.json({ results: Array.isArray(parsed) ? parsed : [] });
    } catch (err: unknown) {
      const info = getHttpErrorInfo(err);
      return res.status(info.status).json({ error: info.message });
    }
  });

  app.post('/api/ai/agent-search', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const catalog = req.body?.catalog as AgentCatalogItem[] | undefined;

      if (!query) {
        return res.status(400).json({ error: 'Tuliskan deskripsi foto yang ingin dicari.' });
      }
      if (!Array.isArray(catalog) || catalog.length === 0) {
        return res.status(400).json({ error: 'Belum ada foto yang siap dicari oleh AI.' });
      }

      const ai = getAiClient();
      const queryTokens = query
        .toLowerCase()
        .split(/\s+/)
        .filter((t: string) => t.length >= 2);

      let selectedCatalog = catalog;
      if (catalog.length > 500) {
        selectedCatalog = [...catalog]
          .map((item) => {
            const haystack = `${item.aiCaption} ${(item.aiKeywords || []).join(' ')}`.toLowerCase();
            let score = 0;
            for (const token of queryTokens) {
              if (haystack.includes(token)) score += 1;
            }
            return { item, score };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 500)
          .map((entry) => entry.item);
      }

      const compactCatalog = selectedCatalog.map((item) => ({
        id: item.id,
        visual: item.aiCaption,
        kataKunciVisual: item.aiKeywords,
        orientasi: item.orientation,
        tanggal: item.takenAt.slice(0, 10),
      }));

      const prompt = `Permintaan pencarian pengguna: "${query}"\n\nKatalog deskripsi visual foto:\n${JSON.stringify(compactCatalog)}`;

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Anda adalah Agen AI Pencarian Foto Visual DriveSnap yang ramah dan berbahasa Indonesia sederhana. Tugas Anda mencocokkan permintaan pengguna dengan foto berdasarkan isi visual (deskripsi visual dan kata kunci visual) — bukan nama file atau tag folder. Kembalikan hanya foto yang benar-benar relevan, urutkan dari yang paling cocok. Untuk setiap foto yang cocok, berikan "visualReason" singkat (1 kalimat Bahasa Indonesia) yang menjelaskan bagian visual mana yang sesuai. Pada "reply", tulis jawaban ringkas dan jelas dalam Bahasa Indonesia (jika tidak ada yang cocok, jelaskan dengan sopan dan sarankan deskripsi lain berdasarkan koleksi yang ada).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Concise Indonesian response summarizing the search outcome.',
              },
              matches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    photoId: { type: Type.STRING },
                    confidence: {
                      type: Type.STRING,
                      description: 'Must be "high" or "medium".',
                    },
                    visualReason: {
                      type: Type.STRING,
                      description: 'Short Indonesian explanation of what visual elements match.',
                    },
                  },
                  required: ['photoId', 'confidence', 'visualReason'],
                },
              },
            },
            required: ['reply', 'matches'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        reply?: string;
        matches?: Array<{ photoId: string; confidence: string; visualReason: string }>;
      };

      return res.json({
        reply: parsed.reply || 'Pencarian selesai.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      });
    } catch (err: unknown) {
      const info = getHttpErrorInfo(err);
      return res.status(info.status).json({ error: info.message });
    }
  });

  // Tahap 1: Memecah query menjadi syarat visual yang terukur
  app.post('/api/ai/decompose-query', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        return res.status(400).json({ error: 'Tuliskan deskripsi foto yang ingin dicari.' });
      }

      const ai = getAiClient();
      const prompt = `Tugas: ubah kueri pengguna menjadi daftar syarat visual yang HARUS terpenuhi agar sebuah foto dianggap cocok.

Aturan:
1. Pisahkan setiap objek, atribut (warna, jumlah, posisi), dan aksi/relasi menjadi syarat tersendiri.
2. Tandai syarat sebagai "wajib" jika tanpa itu foto jelas tidak sesuai kueri. Tandai "opsional" hanya jika kata itu bersifat tambahan (misalnya suasana atau waktu).
3. Jangan menambah syarat yang tidak disebut pengguna.

Contoh:
Kueri: "kereta melintasi jembatan berwarna merah"
{
  "kueri": "kereta melintasi jembatan berwarna merah",
  "syarat": [
    {"id": "s1", "deskripsi": "Ada kereta (LRT/kereta api) yang terlihat jelas", "tingkat": "wajib"},
    {"id": "s2", "deskripsi": "Ada jembatan yang terlihat jelas", "tingkat": "wajib"},
    {"id": "s3", "deskripsi": "Jembatan tersebut berwarna merah", "tingkat": "wajib"},
    {"id": "s4", "deskripsi": "Kereta berada di atas, di samping, atau sedang melewati jembatan itu", "tingkat": "wajib"}
  ]
}

Kueri pengguna: "${query}"`;

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          seed: 42,
          systemInstruction:
            'Kamu adalah pemecah kueri untuk sistem pencarian foto. Keluarkan HANYA JSON valid sesuai skema.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              kueri: { type: Type.STRING },
              syarat: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    deskripsi: { type: Type.STRING },
                    tingkat: {
                      type: Type.STRING,
                      description: 'Harus "wajib" atau "opsional".',
                    },
                  },
                  required: ['id', 'deskripsi', 'tingkat'],
                },
              },
            },
            required: ['kueri', 'syarat'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        kueri?: string;
        syarat?: Array<{ id: string; deskripsi: string; tingkat: string }>;
      };

      const syarat = (Array.isArray(parsed.syarat) ? parsed.syarat : []).map(
        (s, idx) => ({
          id: s.id || `s${idx + 1}`,
          deskripsi: s.deskripsi,
          tingkat: s.tingkat === 'opsional' ? 'opsional' : 'wajib',
        })
      );

      return res.json({
        kueri: parsed.kueri || query,
        syarat,
      });
    } catch (err: unknown) {
      const info = getHttpErrorInfo(err);
      return res.status(info.status).json({ error: info.message });
    }
  });

  // Tahap 2: Menilai setiap foto secara ketat terhadap seluruh syarat
  app.post('/api/ai/evaluate-batch', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const syarat = req.body?.syarat as
        | Array<{ id: string; deskripsi: string; tingkat: 'wajib' | 'opsional' }>
        | undefined;
      const images = req.body?.images as AnalyzeImageInput[] | undefined;

      if (!query || !Array.isArray(syarat) || syarat.length === 0) {
        return res.status(400).json({ error: 'Kueri dan daftar syarat wajib diisi.' });
      }
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: 'Daftar gambar untuk penilaian kosong.' });
      }
      if (images.length > 6) {
        return res.status(400).json({ error: 'Maksimal 6 foto per batch evaluasi.' });
      }

      const validImages = images.filter(
        (img) =>
          img &&
          typeof img.id === 'string' &&
          typeof img.base64 === 'string' &&
          img.base64.length > 20
      );
      if (validImages.length === 0) {
        return res.status(400).json({ error: 'Format gambar evaluasi tidak valid.' });
      }

      const ai = getAiClient();
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const img of validImages) {
        parts.push({ text: `Foto ID: ${img.id}` });
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.base64,
          },
        });
      }

      parts.push({
        text: `Kueri: "${query}"
Daftar syarat:
${JSON.stringify(syarat)}

Instruksi:
1. Lihat SETIAP foto di atas dengan teliti. Untuk SETIAP syarat, tentukan status:
   - "terpenuhi": terlihat jelas di foto
   - "tidak_terpenuhi": tidak ada atau bertentangan dengan foto
   - "tidak_jelas": ada kemungkinan tetapi tidak bisa dipastikan (buram, terpotong, terlalu kecil)
2. Untuk setiap syarat, tulis "bukti": satu kalimat singkat yang menyebut APA yang benar-benar terlihat di foto. Jika syarat tidak terpenuhi, tulis apa yang terlihat sebagai gantinya.
3. Jangan menebak. Jangan menyimpulkan sesuatu dari konteks yang tidak tampak. Objek yang tidak terlihat dianggap TIDAK ADA.
4. Kecocokan sebagian TIDAK cukup. Contoh: foto rel kereta tanpa jembatan merah adalah TIDAK cocok untuk "kereta melintasi jembatan berwarna merah".
5. Warna harus dicek pada objek yang dimaksud, bukan warna lain di foto (misalnya atap merah pada gedung tidak membuat jembatan menjadi merah).
6. Tulis "deskripsi_foto" (1 kalimat apa isi foto sebenarnya) dan "alasan_singkat" (1 kalimat yang menyebut syarat mana yang gagal bila tidak cocok, atau bagian visual utama yang memenuhi semua syarat).`,
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          seed: 42,
          systemInstruction:
            'Kamu adalah penilai foto yang ketat dan jujur. Kamu memeriksa APAKAH setiap foto memenuhi setiap syarat, bukan mencari alasan agar foto itu cocok. Keluarkan HANYA JSON valid.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                penilaian: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      status: {
                        type: Type.STRING,
                        description:
                          'Harus "terpenuhi", "tidak_terpenuhi", atau "tidak_jelas".',
                      },
                      bukti: { type: Type.STRING },
                    },
                    required: ['id', 'status', 'bukti'],
                  },
                },
                deskripsi_foto: { type: Type.STRING },
                alasan_singkat: { type: Type.STRING },
              },
              required: ['id', 'penilaian', 'deskripsi_foto', 'alasan_singkat'],
            },
          },
        },
      });

      const rawList = JSON.parse((response.text ?? '[]').trim()) as Array<{
        id: string;
        penilaian?: Array<{ id: string; status: string; bukti: string }>;
        deskripsi_foto?: string;
        alasan_singkat?: string;
      }>;

      const results = (Array.isArray(rawList) ? rawList : []).map((item) => {
        const evalMap = new Map(
          (Array.isArray(item.penilaian) ? item.penilaian : []).map((p) => [p.id, p])
        );

        let skor = 100;
        let hasFailedMandatory = false;
        let hasUnclearMandatory = false;

        const normalizedPenilaian = syarat.map((req) => {
          const rawEv = evalMap.get(req.id);
          const status =
            rawEv?.status === 'terpenuhi' ||
            rawEv?.status === 'tidak_jelas' ||
            rawEv?.status === 'tidak_terpenuhi'
              ? rawEv.status
              : 'tidak_terpenuhi';

          if (req.tingkat === 'wajib') {
            if (status === 'tidak_terpenuhi') {
              hasFailedMandatory = true;
            } else if (status === 'tidak_jelas') {
              hasUnclearMandatory = true;
              skor -= 30;
            }
          } else if (status !== 'terpenuhi') {
            skor -= 10;
          }

          return {
            id: req.id,
            status,
            bukti: rawEv?.bukti || 'Tidak terverifikasi pada foto.',
          };
        });

        if (hasFailedMandatory) {
          skor = 0;
        } else {
          skor = Math.max(0, skor);
        }

        const cocok = !hasFailedMandatory && !hasUnclearMandatory && skor >= 80;

        return {
          id: item.id,
          penilaian: normalizedPenilaian,
          deskripsi_foto: item.deskripsi_foto || 'Foto dokumentasi.',
          skor,
          cocok,
          hasUnclearMandatory,
          alasan_singkat:
            item.alasan_singkat ||
            (cocok ? 'Semua syarat visual terpenuhi.' : 'Syarat wajib belum terpenuhi.'),
        };
      });

      return res.json({ results });
    } catch (err: unknown) {
      const info = getHttpErrorInfo(err);
      return res.status(info.status).json({ error: info.message });
    }
  });

  // Tahap 3: Verifikasi akhir YA/TIDAK hanya untuk foto yang lolos Tahap 2
  app.post('/api/ai/verify-matches', async (req, res) => {
    try {
      const syarat = req.body?.syarat as
        | Array<{ id: string; deskripsi: string; tingkat: 'wajib' | 'opsional' }>
        | undefined;
      const images = req.body?.images as AnalyzeImageInput[] | undefined;

      if (!Array.isArray(syarat) || syarat.length === 0) {
        return res.status(400).json({ error: 'Daftar syarat wajib diisi.' });
      }
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: 'Daftar foto untuk verifikasi akhir kosong.' });
      }
      if (images.length > 6) {
        return res.status(400).json({ error: 'Maksimal 6 foto per batch verifikasi akhir.' });
      }

      const validImages = images.filter(
        (img) =>
          img &&
          typeof img.id === 'string' &&
          typeof img.base64 === 'string' &&
          img.base64.length > 20
      );
      if (validImages.length === 0) {
        return res.status(400).json({ error: 'Format foto verifikasi tidak valid.' });
      }

      const mandatoryReqs = syarat.filter((s) => s.tingkat === 'wajib');
      const questions = (mandatoryReqs.length > 0 ? mandatoryReqs : syarat).map(
        (reqItem) => `Apakah benar terlihat jelas di foto ini: ${reqItem.deskripsi}?`
      );

      const ai = getAiClient();
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const img of validImages) {
        parts.push({ text: `Foto ID: ${img.id}` });
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.base64,
          },
        });
      }

      parts.push({
        text: `Daftar pertanyaan wajib untuk SETIAP foto di atas:
${questions.map((q, idx) => `${idx + 1}. ${q}`).join('\n')}

Aturan:
- Jawab hanya "YA" atau "TIDAK" untuk setiap pertanyaan, lalu satu kalimat alasan yang menyebut bukti visual.
- Jika ragu, jawab "TIDAK".`,
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          seed: 42,
          systemInstruction:
            'Kamu pemeriksa kedua yang sangat ketat. Jawab dengan tegas berdasarkan foto saja. Keluarkan HANYA JSON valid.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                verifikasi: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pertanyaan: { type: Type.STRING },
                      jawaban: {
                        type: Type.STRING,
                        description: 'Harus "YA" atau "TIDAK".',
                      },
                      alasan: { type: Type.STRING },
                    },
                    required: ['pertanyaan', 'jawaban', 'alasan'],
                  },
                },
              },
              required: ['id', 'verifikasi'],
            },
          },
        },
      });

      const rawList = JSON.parse((response.text ?? '[]').trim()) as Array<{
        id: string;
        verifikasi?: Array<{ pertanyaan: string; jawaban: string; alasan: string }>;
      }>;

      const results = (Array.isArray(rawList) ? rawList : []).map((item) => {
        const answers = (Array.isArray(item.verifikasi) ? item.verifikasi : []).map(
          (v, idx) => ({
            pertanyaan: v.pertanyaan || questions[idx] || 'Syarat wajib',
            jawaban: v.jawaban?.toUpperCase() === 'YA' ? ('YA' as const) : ('TIDAK' as const),
            alasan: v.alasan || '',
          })
        );
        const semuaYa =
          answers.length >= questions.length &&
          answers.every((a) => a.jawaban === 'YA');

        return {
          id: item.id,
          verifikasi: answers,
          semuaYa,
        };
      });

      return res.json({ results });
    } catch (err: unknown) {
      const info = getHttpErrorInfo(err);
      return res.status(info.status).json({ error: info.message });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const serveStatic = () => {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  };

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      serveStatic();
    }
  } else {
    serveStatic();
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`DriveSnap server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
