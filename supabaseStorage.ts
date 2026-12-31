import { SERVER_CONFIG } from './config.ts';

function getStorageConfig(): {
  url: string;
  secretKey: string;
  bucket: string;
} | null {
  const url = SERVER_CONFIG.supabaseUrl.replace(/\/+$/, '');
  const secretKey = SERVER_CONFIG.supabaseSecretKey;
  const bucket = SERVER_CONFIG.supabaseStorageBucket;
  if (!url || !secretKey || !bucket) return null;
  return { url, secretKey, bucket };
}

export function isSupabaseStorageConfigured(): boolean {
  return getStorageConfig() !== null;
}

function encodeObjectPath(objectPath: string): string {
  return objectPath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildHeaders(secretKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    ...extra,
  };
}

export function buildPaperObjectPath(userId: number, paperId: number): string {
  return `users/${Number(userId)}/paper_${Number(paperId)}.pdf`;
}

export async function uploadPdfToSupabase(
  objectPath: string,
  pdfBuffer: Buffer
): Promise<{ ok: boolean; objectPath: string; error?: string }> {
  const cfg = getStorageConfig();
  if (!cfg) {
    return { ok: false, objectPath, error: 'Supabase Storage is not configured.' };
  }

  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeObjectPath(objectPath)}`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(cfg.secretKey, {
        'Content-Type': 'application/pdf',
        'x-upsert': 'true',
      }),
      body: new Uint8Array(pdfBuffer),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        objectPath,
        error: `Supabase Storage upload failed (${res.status}): ${text.slice(0, 200)}`,
      };
    }

    return { ok: true, objectPath };
  } catch (err) {
    return {
      ok: false,
      objectPath,
      error: err instanceof Error ? err.message : 'Supabase Storage network error.',
    };
  }
}

export async function downloadPdfFromSupabase(objectPath: string): Promise<Buffer | null> {
  const cfg = getStorageConfig();
  if (!cfg || !objectPath) return null;

  const endpoint = `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(cfg.bucket)}/${encodeObjectPath(objectPath)}`;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(cfg.secretKey),
    });
    if (!res.ok) {
      return null;
    }
    const arr = await res.arrayBuffer();
    return arr.byteLength > 0 ? Buffer.from(arr) : null;
  } catch {
    return null;
  }
}

export async function deletePdfFromSupabase(objectPath: string): Promise<void> {
  const cfg = getStorageConfig();
  if (!cfg || !objectPath) return;

  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeObjectPath(objectPath)}`;
  try {
    await fetch(endpoint, {
      method: 'DELETE',
      headers: buildHeaders(cfg.secretKey),
    });
  } catch {
    // Non-fatal cleanup
  }
}
