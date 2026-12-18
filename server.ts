/// <reference types="node" />
import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseDataUrlImage(dataUrl: string): { mimeType: string; base64Data: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  return { mimeType, base64Data: match[2] };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/app-version', (_req, res) => {
    let version = '2.5.2';
    try {
      const versionFile = fs.readFileSync(
        path.resolve(__dirname, 'src/lib/app-version.ts'),
        'utf-8',
      );
      const match = versionFile.match(/APP_BUILTIN_VERSION\s*=\s*['"]([0-9]+\.[0-9]+(?:\.[0-9]+)?)['"]/);
      if (match?.[1]) {
        version = match[1];
      }
    } catch {
      // Fallback to default version constant
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({ version, checkedAt: new Date().toISOString() });
  });

  app.post('/api/scan-payment-screenshot', async (req, res) => {
    try {
      const body = req.body as { imageDataUrl?: unknown; expectedFee?: unknown };
      if (typeof body?.imageDataUrl !== 'string') {
        res.status(400).json({ error: 'Sawir sax ah lama helin.' });
        return;
      }

      const parsed = parseDataUrlImage(body.imageDataUrl.trim());
      if (!parsed || parsed.base64Data.length > 5_500_000) {
        res.status(400).json({ error: 'Qaabka sawirku ma saxna ama aad buu u weyn yahay.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Adeegga baadhista sawirka diyaar ma aha hadda.',
          fallbackOnly: true,
        });
        return;
      }

      const feeHint =
        typeof body.expectedFee === 'number' && Number.isFinite(body.expectedFee)
          ? Math.round(body.expectedFee)
          : 4000;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction:
          'You extract SMS messages verbatim from mobile phone screenshots. ' +
          'Screenshots often show multiple Somali telecom SMS bubbles (ZAAD, eDahab, Telesom, balances, promotions). ' +
          'Extract EVERY individual SMS message visible in the image verbatim as separate array entries. ' +
          'Preserve exact spelling, punctuation, reference numbers (Tixraac), amounts (SLSH), recipient names, and phone masks (like 511XXX45). ' +
          'If a transfer confirmation SMS to Bank account / CABDIFAATAX AXMED CISMAAN is present, make sure it is included cleanly in full without truncation.',
        input: [
          {
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.base64Data,
          },
          {
            type: 'text',
            text:
              `Read all SMS messages shown in this screenshot and return every message separately. ` +
              `Also check carefully for any ZAAD/SLSH transfer message around ${feeHint} SLSH.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              messages: {
                type: 'array',
                items: { type: 'string' },
                description: 'Each individual SMS message visible in the screenshot, verbatim.',
              },
              rawText: {
                type: 'string',
                description: 'All readable text in the screenshot.',
              },
            },
            required: ['messages', 'rawText'],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim() || '{}';
      let result: { messages?: unknown; rawText?: unknown };
      try {
        result = JSON.parse(rawOutput) as { messages?: unknown; rawText?: unknown };
      } catch {
        result = { messages: [rawOutput], rawText: rawOutput };
      }

      const messages = Array.isArray(result.messages)
        ? result.messages.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : [];
      const rawText = typeof result.rawText === 'string' ? result.rawText : messages.join('\n\n');

      res.json({ messages, rawText });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Baadhista sawirku way fashilantay.';
      res.status(502).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TSP Exchange server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
