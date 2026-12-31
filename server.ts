import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { SERVER_CONFIG, ensureDirectories } from './server/config.ts';
import { closeDb, initDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { ensureSampleDatasetFiles } from './server/sampleDataset.ts';

function getLocalNetworkUrls(port: number): string[] {
  const interfaces = os.networkInterfaces();
  const urls: string[] = [];
  for (const iface of Object.values(interfaces)) {
    if (!iface) continue;
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

async function startServer(): Promise<void> {
  ensureDirectories();
  try {
    await initDb();
  } catch (err) {
    console.error(
      'Database initialization warning (will retry on incoming request):',
      err instanceof Error ? err.message : err
    );
  }
  await ensureSampleDatasetFiles();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api', createApiRouter());

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = app.listen(SERVER_CONFIG.port, '0.0.0.0', () => {
    const lanUrls = getLocalNetworkUrls(SERVER_CONFIG.port);
    console.log(`ResearchLens running locally at: http://localhost:${SERVER_CONFIG.port}`);
    if (lanUrls.length > 0) {
      console.log(`Mobile / LAN network access: ${lanUrls.join(', ')}`);
    }
  });

  const handleShutdown = () => {
    void closeDb().finally(() => {
      server.close(() => process.exit(0));
    });
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ResearchLens server:', err);
  process.exit(1);
});
