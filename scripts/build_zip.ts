import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const ROOT = process.cwd();
const OUT_ZIP = path.resolve(ROOT, 'ResearchLens_Complete_Project.zip');

const INCLUDE_FILES = [
  'README.md',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'metadata.json',
  '.env.example',
  '.gitignore',
  'start.bat',
  'stop.bat',
  'server.ts',
];

const INCLUDE_DIRS = [
  'server',
  'src',
  'documentation',
  'tests',
];

function addDirectoryToZip(zip: JSZip, dirPath: string, zipPrefix: string): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.venv' ||
      entry.name === 'dist' ||
      entry.name === '.git' ||
      entry.name.startsWith('.env')
    ) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    const zipPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, fullPath, zipPath);
    } else if (entry.isFile()) {
      zip.file(zipPath, fs.readFileSync(fullPath));
    }
  }
}

async function buildProjectZip(): Promise<void> {
  const zip = new JSZip();
  const rootFolder = zip.folder('ResearchLens')!;

  for (const file of INCLUDE_FILES) {
    const full = path.resolve(ROOT, file);
    if (fs.existsSync(full)) {
      rootFolder.file(file, fs.readFileSync(full));
    }
  }

  for (const dir of INCLUDE_DIRS) {
    addDirectoryToZip(rootFolder, path.resolve(ROOT, dir), dir);
  }

  // Include safe sample manifest if present (exclude user uploads & runtime db)
  const manifestPath = path.resolve(ROOT, 'data', 'sample_manifest.csv');
  if (fs.existsSync(manifestPath)) {
    rootFolder.file('data/sample_manifest.csv', fs.readFileSync(manifestPath));
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  fs.writeFileSync(OUT_ZIP, buffer);

  // Verify the ZIP file opens cleanly
  const verifyZip = await JSZip.loadAsync(fs.readFileSync(OUT_ZIP));
  const keys = Object.keys(verifyZip.files);
  console.log(`Created & verified ${OUT_ZIP} (${buffer.length} bytes, ${keys.length} entries).`);
}

buildProjectZip().catch((err) => {
  console.error('Failed to build project ZIP:', err);
  process.exit(1);
});
