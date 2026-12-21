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
    let version = '2.9.0';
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
      const body = req.body as {
        imageDataUrl?: unknown;
        expectedFee?: unknown;
        expectedRecipient?: unknown;
        payerName?: unknown;
        payerPhone?: unknown;
        todayIso?: unknown;
      };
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
          error: 'Adeegga hubinta sawirka diyaar ma aha hadda.',
          fallbackOnly: true,
        });
        return;
      }

      const expectedFee =
        typeof body.expectedFee === 'number' && Number.isFinite(body.expectedFee)
          ? Math.round(body.expectedFee)
          : 4000;
      const expectedRecipient =
        typeof body.expectedRecipient === 'string' && body.expectedRecipient.trim()
          ? body.expectedRecipient.trim().slice(0, 24)
          : '51134045';
      const payerNameHint =
        typeof body.payerName === 'string' ? body.payerName.trim().slice(0, 100) : '';
      const payerPhoneHint =
        typeof body.payerPhone === 'string' ? body.payerPhone.trim().slice(0, 32) : '';

      // Compute reference today's date in EAT (UTC+3, Somaliland/Somalia)
      const nowEat = new Date(Date.now() + 3 * 3600 * 1000);
      const serverTodayIso = nowEat.toISOString().slice(0, 10);
      const clientTodayIso =
        typeof body.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.todayIso.trim())
          ? body.todayIso.trim()
          : serverTodayIso;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You verify Somali mobile-money payment screenshots (ZAAD, eDahab, Telesom, Somtel, Soltelco, and bank deposit SMS/receipts). ' +
          'CRITICAL MULTI-MESSAGE RULE: The screenshot may contain MULTIPLE different SMS messages in a conversation thread or inbox (for example: failed attempts, insufficient-funds notices, promotional texts, airtime top-ups, old transfers from previous days, and/or the valid transfer confirmation). ' +
          'Follow these steps strictly:\n' +
          '1. Read and list EVERY separate message bubble/block verbatim as an independent item in `messages[]` (never merge two messages into one item).\n' +
          '2. Inspect each message independently. Find the SINGLE specific message that confirms a SUCCESSFUL transfer matching the expected amount (SLSH), recipient (51134045 / 511XXX45 / CABDIFAATAX AXMED CISMAAN), and today\'s date (or the closest/most recent matching transfer if today\'s is absent).\n' +
          '3. Ignore all unrelated, promotional, failed, or older messages sitting above or below the matching message. Only set `isFailureOrInsufficient = true` if there is NO valid matching transfer message anywhere in the image.\n' +
          '4. Copy ONLY that single isolated target message verbatim into `smsBody`.\n' +
          '5. Extract `amountSlsh`, `recipientNumber`, `recipientName`, `senderName`, `senderPhone`, `txDateText`, `txDateIso` (YYYY-MM-DD), and `txRef` STRICTLY from that ONE isolated target message and its own adjacent bubble timestamp/date header. NEVER mix a recipient from one message with an amount or date from another message.\n' +
          '6. Stay strict against edited/fake text, wrong amounts, wrong recipients, failed transfers, or old dates.',
        input: [
          {
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.base64Data,
          },
          {
            type: 'text',
            text:
              `Expected payment: ${expectedFee} SLSH to recipient ${expectedRecipient} (or masked 511XXX45 / CABDIFAATAX AXMED CISMAAN). ` +
              `Sender entered: name="${payerNameHint}", phone="${payerPhoneHint}". ` +
              `Today's reference date: ${clientTodayIso} (server EAT date: ${serverTodayIso}). ` +
              `If the screenshot contains several different messages, separate them in messages[] and isolate ONLY the single matching payment confirmation message into smsBody. Return structured JSON.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              isTransferConfirmation: { type: 'boolean' },
              isFailureOrInsufficient: { type: 'boolean' },
              matchedMessageIndex: { type: 'number' },
              smsBody: { type: 'string' },
              messages: {
                type: 'array',
                items: { type: 'string' },
              },
              rawText: { type: 'string' },
              senderName: { type: 'string' },
              senderPhone: { type: 'string' },
              recipientName: { type: 'string' },
              recipientNumber: { type: 'string' },
              amountSlsh: { type: 'number' },
              txDateText: { type: 'string' },
              txDateIso: { type: 'string' },
              txRef: { type: 'string' },
            },
            required: ['isTransferConfirmation', 'isFailureOrInsufficient', 'smsBody', 'messages', 'rawText'],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim() || '{}';
      let result: Record<string, unknown> = {};
      try {
        result = JSON.parse(rawOutput) as Record<string, unknown>;
      } catch {
        result = { smsBody: rawOutput, messages: [rawOutput], rawText: rawOutput };
      }

      const messages = Array.isArray(result.messages)
        ? result.messages.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : [];
      const rawText = typeof result.rawText === 'string' ? result.rawText : messages.join('\n\n');

      // Prefer the explicitly isolated message (smsBody); if empty, fall back to the indexed message or the single best match inside messages[]
      const matchedIdx =
        typeof result.matchedMessageIndex === 'number' &&
        Number.isInteger(result.matchedMessageIndex) &&
        result.matchedMessageIndex >= 0 &&
        result.matchedMessageIndex < messages.length
          ? result.matchedMessageIndex
          : -1;

      const feeRegex = new RegExp(`(^|[^0-9])${expectedFee}(\\.00)?([^0-9]|$)`);
      const failWordRegex =
        /\b(fashil|fashilmay|khalad|khaldan|kuguma\s*filna|kugu\s*filna|ma\s*filna|lama\s*dirin|wrong\s+pin|insufficient|failed|declined|cancelled|canceled|unsuccessful)\b/i;
      const transferVerbRegex =
        /\b(ku\s+shubtay|u\s+dirtay|waad\s+dirtay|wareejisay|wareejisey|transferred|sent)\b/i;
      const recipientRegex = /511[0-9x*]{2,8}|cabdifa+ta+x\s+axmed\s+cisma+n/i;

      const smsBodyFromMessages = messages.find((m) => {
        const clean = m.replace(/,/g, '');
        return (
          !failWordRegex.test(clean) &&
          transferVerbRegex.test(clean) &&
          recipientRegex.test(clean) &&
          feeRegex.test(clean)
        );
      });

      const smsBody =
        (typeof result.smsBody === 'string' && result.smsBody.trim()) ||
        (matchedIdx >= 0 ? messages[matchedIdx] : '') ||
        smsBodyFromMessages ||
        messages.find((m) => transferVerbRegex.test(m) && !failWordRegex.test(m)) ||
        messages[0] ||
        '';

      const isTransferConfirmation = Boolean(result.isTransferConfirmation);
      const isFailureOrInsufficient = Boolean(result.isFailureOrInsufficient);
      const amountSlsh =
        typeof result.amountSlsh === 'number' && Number.isFinite(result.amountSlsh)
          ? Math.round(result.amountSlsh)
          : null;
      const recipientNumber =
        typeof result.recipientNumber === 'string' ? result.recipientNumber.trim() : '';
      const recipientName =
        typeof result.recipientName === 'string' ? result.recipientName.trim() : '';
      const senderName =
        typeof result.senderName === 'string' ? result.senderName.trim() : '';
      const senderPhone =
        typeof result.senderPhone === 'string' ? result.senderPhone.trim() : '';
      const txDateText =
        typeof result.txDateText === 'string' ? result.txDateText.trim() : '';
      const txDateIso =
        typeof result.txDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(result.txDateIso.trim())
          ? result.txDateIso.trim()
          : '';
      const txRef = typeof result.txRef === 'string' ? result.txRef.trim() : '';

      // Validate strictly against the SINGLE isolated target message + its structured fields (NEVER cross-contaminate with unrelated messages in rawText)
      const isolatedText = `${smsBody}\n${recipientNumber}\n${recipientName}`;
      const hasFailWords = failWordRegex.test(smsBody);
      const hasAmountInText = feeRegex.test(smsBody.replace(/,/g, ''));
      const amountMatches = amountSlsh === expectedFee || hasAmountInText;
      const recipientMatches = recipientRegex.test(isolatedText);

      // Verify date is today (allowing ±1 day tolerance for UTC vs EAT UTC+3 boundary)
      let dateMatchesToday = true;
      if (txDateIso) {
        const txMs = Date.parse(`${txDateIso}T00:00:00Z`);
        const todayMs = Date.parse(`${serverTodayIso}T00:00:00Z`);
        if (Number.isFinite(txMs) && Number.isFinite(todayMs)) {
          const dayDiff = Math.abs(txMs - todayMs) / (24 * 3600 * 1000);
          if (dayDiff > 1.05) {
            dateMatchesToday = false;
          }
        }
      }

      let verified = false;
      let failureReason = '';
      if (isFailureOrInsufficient || hasFailWords) {
        failureReason =
          'Sawirkani wuxuu muujinayaa lacag-diris fashilantay ama hadhaa aan ku filnayn. Fadlan soo geli sawirka fariinta guusha ah.';
      } else if (!isTransferConfirmation || !smsBody || smsBody.length < 15) {
        failureReason =
          'Sawirkan lagama helin fariin cad oo xaqiijinaysa lacag-bixinta. Fadlan soo geli sawir sax ah oo muujinaya fariinta dirista.';
      } else if (!recipientMatches) {
        failureReason =
          `Sawirkani ma muujinayo in lacagta loo diray lambarka ${expectedRecipient}. Fadlan hubi lambarka loo dirayo oo mar kale soo geli sawirka saxda ah.`;
      } else if (!amountMatches) {
        failureReason =
          `Qaddarka sawirku muujinayo ma waafaqsana ${expectedFee} SLSH. Fadlan hubi inaad dirtay lacagta saxda ah.`;
      } else if (!dateMatchesToday) {
        failureReason =
          `Taariikhda sawirku muujinayo (${txDateText || txDateIso}) ma aha maanta. Fadlan soo geli sawirka fariinta lacag-bixinta ee maanta la diray.`;
      } else {
        verified = true;
      }

      res.json({
        verified,
        smsBody: smsBody.slice(0, 600),
        txRef: txRef.slice(0, 64),
        amountSlsh,
        txDateText: txDateText.slice(0, 64),
        txDateIso,
        recipientNumber: (recipientNumber || expectedRecipient).slice(0, 32),
        recipientName: recipientName.slice(0, 120),
        senderName: senderName.slice(0, 100),
        senderPhone: senderPhone.slice(0, 32),
        failureReason,
        messages,
        rawText,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hubinta sawirku way fashilantay.';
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
