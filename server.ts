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
