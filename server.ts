/// <reference types="node" />
import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/app-version', (_req, res) => {
    let version = '3.0.0';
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
